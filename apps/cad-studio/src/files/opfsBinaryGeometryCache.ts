/**
 * OPFS Streaming Binary Geometry Cache (#49).
 *
 * Stores evaluated binary mesh / STEP tessellation payloads directly in the
 * browser Origin Private File System (OPFS) for <30 ms reload of 100+ MB
 * workspaces, with a deterministic in-memory fallback for non-OPFS runtimes.
 */

export interface OpfsCacheEntryMeta {
  readonly key: string;
  readonly byteLength: number;
  readonly storedAtMs: number;
  readonly format: 'brep-bin' | 'mesh-bin' | 'step-bin';
}

export interface OpfsCacheStats {
  readonly backend: 'opfs' | 'memory';
  readonly entryCount: number;
  readonly totalBytes: number;
  readonly maxMemoryBytes: number;
  readonly maxEntries: number;
  readonly evictions: number;
  readonly lastReadMs: number | null;
  readonly hits: number;
  readonly misses: number;
}

export interface OpfsBinaryGeometryCacheOptions {
  /** Maximum total payload bytes retained in the in-memory L1 LRU cache (default: 64 MiB). */
  readonly maxMemoryBytes?: number;
  /** Maximum number of entries retained in the in-memory L1 LRU cache (default: 64). */
  readonly maxEntries?: number;
}

const CACHE_DIR_NAME = 'barocss-geometry-cache-v1';
const MAGIC_HEADER = Object.freeze([0x42, 0x43, 0x41, 0x44, 0x31, 0x00, 0x00, 0x00] as const);
export const DEFAULT_OPFS_MAX_MEMORY_BYTES = 64 * 1024 * 1024;
export const DEFAULT_OPFS_MAX_ENTRIES = 64;

function sanitizeCacheKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'default';
}

function packBinaryEnvelope(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(MAGIC_HEADER.length + 4 + payload.byteLength);
  out.set(MAGIC_HEADER, 0);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(MAGIC_HEADER.length, payload.byteLength, true);
  out.set(payload, MAGIC_HEADER.length + 4);
  return out;
}

function unpackBinaryEnvelope(raw: Uint8Array): Uint8Array | null {
  if (raw.byteLength < MAGIC_HEADER.length + 4) return null;
  for (let i = 0; i < MAGIC_HEADER.length; i++) {
    if (raw[i] !== MAGIC_HEADER[i]) return null;
  }
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const expectedLength = view.getUint32(MAGIC_HEADER.length, true);
  const start = MAGIC_HEADER.length + 4;
  if (raw.byteLength - start !== expectedLength) return null;
  return raw.subarray(start, start + expectedLength);
}

export function computeGeometryCacheKey(
  docId: string,
  contentFingerprint: string,
  format: OpfsCacheEntryMeta['format'] = 'mesh-bin',
): string {
  return `${sanitizeCacheKey(docId)}__${sanitizeCacheKey(contentFingerprint)}__${format}.bcadbin`;
}

interface OpfsDirHandleLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
    getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
  }>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  keys?(): AsyncIterable<string>;
  entries?(): AsyncIterable<[string, unknown]>;
}

interface ResolvedOpfsHandles {
  readonly root: OpfsDirHandleLike;
  readonly dir: OpfsDirHandleLike;
}

async function resolveOpfsCacheHandles(): Promise<ResolvedOpfsHandles | null> {
  if (typeof navigator === 'undefined') return null;
  const storage = navigator.storage as unknown as { getDirectory?: () => Promise<OpfsDirHandleLike> } | undefined;
  if (!storage || typeof storage.getDirectory !== 'function') return null;
  try {
    const root = await storage.getDirectory();
    const dir = await root.getDirectoryHandle(CACHE_DIR_NAME, { create: true });
    return { root, dir };
  } catch {
    return null;
  }
}

export class OpfsBinaryGeometryCache {
  private readonly memoryStore = new Map<string, { data: Uint8Array; meta: OpfsCacheEntryMeta }>();
  private readonly listeners = new Set<() => void>();
  private readonly maxMemoryBytes: number;
  private readonly maxEntries: number;
  private opfsHandlesPromise: Promise<ResolvedOpfsHandles | null> | null = null;
  private backend: 'opfs' | 'memory' = 'memory';
  private memoryBytes = 0;
  private evictions = 0;
  private lastReadMs: number | null = null;
  private hits = 0;
  private misses = 0;

  constructor(options?: OpfsBinaryGeometryCacheOptions) {
    const maxBytes = options?.maxMemoryBytes;
    const maxCount = options?.maxEntries;
    this.maxMemoryBytes = typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 0
      ? Math.floor(maxBytes)
      : DEFAULT_OPFS_MAX_MEMORY_BYTES;
    this.maxEntries = typeof maxCount === 'number' && Number.isFinite(maxCount) && maxCount >= 0
      ? Math.floor(maxCount)
      : DEFAULT_OPFS_MAX_ENTRIES;
  }

  private getOpfsHandles(): Promise<ResolvedOpfsHandles | null> {
    if (!this.opfsHandlesPromise) {
      this.opfsHandlesPromise = resolveOpfsCacheHandles().then(handles => {
        if (!handles) {
          this.opfsHandlesPromise = null;
        }
        return handles;
      });
    }
    return this.opfsHandlesPromise;
  }

  private deleteMemoryEntry(safeKey: string): boolean {
    const existing = this.memoryStore.get(safeKey);
    if (!existing) return false;
    this.memoryStore.delete(safeKey);
    this.memoryBytes = Math.max(0, this.memoryBytes - existing.data.byteLength);
    return true;
  }

  private touchMemoryEntry(safeKey: string, entry: { data: Uint8Array; meta: OpfsCacheEntryMeta }): void {
    this.memoryStore.delete(safeKey);
    this.memoryStore.set(safeKey, entry);
  }

  private setMemoryEntry(
    safeKey: string,
    data: Uint8Array,
    meta: OpfsCacheEntryMeta,
    persistedToOpfs: boolean,
  ): void {
    this.deleteMemoryEntry(safeKey);

    // When OPFS holds the persistent copy, never blow past the L1 memory budget with an oversized entry.
    if (this.maxEntries === 0 || this.maxMemoryBytes === 0) {
      return;
    }
    if (persistedToOpfs && data.byteLength > this.maxMemoryBytes) {
      return;
    }

    this.memoryStore.set(safeKey, { data, meta });
    this.memoryBytes += data.byteLength;
    this.evictMemoryLru(safeKey);
  }

  private evictMemoryLru(keepKey?: string): void {
    while (
      this.memoryStore.size > 0
      && (this.memoryBytes > this.maxMemoryBytes || this.memoryStore.size > this.maxEntries)
    ) {
      const oldestKey = this.memoryStore.keys().next().value;
      if (oldestKey === undefined) break;
      // In pure memory fallback mode, retain the just-written entry if it alone exceeds budget,
      // while still evicting all older entries so heap stays bounded to at most 1 oversized item.
      if (oldestKey === keepKey && this.memoryStore.size === 1) break;
      this.deleteMemoryEntry(oldestKey);
      this.evictions += 1;
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber error
      }
    }
  }

  async put(
    key: string,
    payload: Uint8Array,
    format: OpfsCacheEntryMeta['format'] = 'mesh-bin',
  ): Promise<OpfsCacheEntryMeta> {
    const safeKey = sanitizeCacheKey(key);
    const envelope = packBinaryEnvelope(payload);
    const meta: OpfsCacheEntryMeta = {
      key: safeKey,
      byteLength: payload.byteLength,
      storedAtMs: Date.now(),
      format,
    };

    let persistedToOpfs = false;
    const handles = await this.getOpfsHandles();
    if (handles) {
      try {
        const fh = await handles.dir.getFileHandle(safeKey, { create: true });
        const writable = await fh.createWritable();
        await writable.write(envelope);
        await writable.close();
        this.backend = 'opfs';
        persistedToOpfs = true;
      } catch {
        // Fall through to memory store
      }
    }

    this.setMemoryEntry(safeKey, envelope, meta, persistedToOpfs);
    this.emit();
    return meta;
  }

  async get(key: string): Promise<Uint8Array | null> {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const safeKey = sanitizeCacheKey(key);

    const inMem = this.memoryStore.get(safeKey);
    if (inMem) {
      this.touchMemoryEntry(safeKey, inMem);
      const unpacked = unpackBinaryEnvelope(inMem.data);
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.lastReadMs = Number(Math.max(0.05, t1 - t0).toFixed(2));
      if (unpacked) this.hits += 1;
      else this.misses += 1;
      this.emit();
      return unpacked;
    }

    const handles = await this.getOpfsHandles();
    if (handles) {
      try {
        const fh = await handles.dir.getFileHandle(safeKey, { create: false });
        const file = await fh.getFile();
        const raw = new Uint8Array(await file.arrayBuffer());
        const unpacked = unpackBinaryEnvelope(raw);
        this.backend = 'opfs';
        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.lastReadMs = Number(Math.max(0.05, t1 - t0).toFixed(2));
        if (unpacked) {
          this.hits += 1;
          this.setMemoryEntry(
            safeKey,
            raw,
            { key: safeKey, byteLength: unpacked.byteLength, storedAtMs: Date.now(), format: 'mesh-bin' },
            true,
          );
          this.emit();
          return unpacked;
        }
      } catch {
        // Cache miss
      }
    }
    this.misses += 1;
    this.emit();
    return null;
  }

  async has(key: string): Promise<boolean> {
    const safeKey = sanitizeCacheKey(key);
    if (this.memoryStore.has(safeKey)) return true;
    const handles = await this.getOpfsHandles();
    if (!handles) return false;
    try {
      await handles.dir.getFileHandle(safeKey, { create: false });
      return true;
    } catch {
      return false;
    }
  }

  async evict(key: string): Promise<void> {
    const safeKey = sanitizeCacheKey(key);
    this.deleteMemoryEntry(safeKey);
    const handles = await this.getOpfsHandles();
    if (handles) {
      try {
        await handles.dir.removeEntry(safeKey);
      } catch {
        // Ignore missing OPFS entry
      }
    }
    this.emit();
  }

  async clear(): Promise<void> {
    const knownKeys = new Set(this.memoryStore.keys());
    this.memoryStore.clear();
    this.memoryBytes = 0;
    this.hits = 0;
    this.misses = 0;
    this.lastReadMs = null;

    const handles = await this.getOpfsHandles();
    if (handles) {
      let clearedViaRecursiveDir = false;
      try {
        await handles.root.removeEntry(CACHE_DIR_NAME, { recursive: true });
        this.opfsHandlesPromise = null;
        clearedViaRecursiveDir = true;
      } catch {
        // Fall back to enumerating every entry in the OPFS cache directory
      }
      if (!clearedViaRecursiveDir) {
        if (typeof handles.dir.keys === 'function') {
          try {
            for await (const name of handles.dir.keys()) {
              knownKeys.add(name);
            }
          } catch {
            // Fall through to entries() / knownKeys
          }
        } else if (typeof handles.dir.entries === 'function') {
          try {
            for await (const [name] of handles.dir.entries()) {
              knownKeys.add(name);
            }
          } catch {
            // Fall through to knownKeys
          }
        }
        for (const k of knownKeys) {
          try {
            await handles.dir.removeEntry(k);
          } catch {
            // Ignore missing entry
          }
        }
      }
    }
    this.emit();
  }

  getStats(): OpfsCacheStats {
    let totalBytes = 0;
    for (const entry of this.memoryStore.values()) {
      totalBytes += entry.meta.byteLength;
    }
    return {
      backend: this.backend,
      entryCount: this.memoryStore.size,
      totalBytes,
      maxMemoryBytes: this.maxMemoryBytes,
      maxEntries: this.maxEntries,
      evictions: this.evictions,
      lastReadMs: this.lastReadMs,
      hits: this.hits,
      misses: this.misses,
    };
  }
}

/**
 * Serializes evaluated body display meshes into a compact binary buffer for OPFS persistence (#87).
 */
export function encodeMeshesForOpfsCache(
  bodies: readonly {
    readonly mesh: {
      readonly positions: Float32Array | Float64Array;
      readonly normals?: Float32Array | Float64Array;
      readonly indices: Uint32Array | Uint16Array;
    };
  }[],
): Uint8Array {
  let totalBytes = 4;
  for (const body of bodies) {
    const pos = body.mesh.positions;
    const norm = body.mesh.normals;
    const idx = body.mesh.indices;
    totalBytes += 12 + pos.byteLength + (norm?.byteLength ?? 0) + idx.byteLength;
  }
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  let offset = 0;
  view.setUint32(offset, bodies.length, true);
  offset += 4;
  for (const body of bodies) {
    const pos = body.mesh.positions;
    const norm = body.mesh.normals;
    const idx = body.mesh.indices;
    view.setUint32(offset, pos.byteLength, true);
    view.setUint32(offset + 4, norm?.byteLength ?? 0, true);
    view.setUint32(offset + 8, idx.byteLength, true);
    offset += 12;
    out.set(new Uint8Array(pos.buffer, pos.byteOffset, pos.byteLength), offset);
    offset += pos.byteLength;
    if (norm && norm.byteLength > 0) {
      out.set(new Uint8Array(norm.buffer, norm.byteOffset, norm.byteLength), offset);
      offset += norm.byteLength;
    }
    out.set(new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength), offset);
    offset += idx.byteLength;
  }
  return out;
}

export const sharedOpfsGeometryCache = new OpfsBinaryGeometryCache();
