/**
 * OPFS Streaming Binary Geometry Cache (#49, #2381).
 *
 * Stores evaluated binary mesh / STEP tessellation payloads directly in the
 * browser Origin Private File System (OPFS) for <30 ms reload of 100+ MB
 * workspaces, with content-addressed chunk splitting, cross-document chunk
 * deduplication, per-document + global L1 LRU memory caps, and a deterministic
 * in-memory fallback for non-OPFS runtimes.
 */

export interface OpfsCacheEntryMeta {
  readonly key: string;
  readonly byteLength: number;
  readonly storedAtMs: number;
  readonly format: 'brep-bin' | 'mesh-bin' | 'step-bin';
}

export interface OpfsChunkDescriptor {
  readonly hash: string;
  readonly byteLength: number;
}

export interface OpfsChunkedDocumentManifest {
  readonly version: 1;
  readonly docId: string;
  readonly manifestKey: string;
  readonly contentFingerprint: string;
  readonly format: OpfsCacheEntryMeta['format'];
  readonly totalBytes: number;
  readonly chunkBytes: number;
  readonly chunks: readonly OpfsChunkDescriptor[];
  readonly storedAtMs: number;
}

export interface OpfsChunkedPutOptions {
  readonly format?: OpfsCacheEntryMeta['format'];
  readonly chunkBytes?: number;
}

export interface OpfsCacheStats {
  readonly backend: 'opfs' | 'memory';
  readonly entryCount: number;
  readonly totalBytes: number;
  readonly maxMemoryBytes: number;
  readonly maxDocMemoryBytes: number;
  readonly maxEntries: number;
  readonly chunkBytes: number;
  readonly chunkCount: number;
  readonly documentCount: number;
  readonly deduplicatedChunkWrites: number;
  readonly evictions: number;
  readonly lastReadMs: number | null;
  readonly hits: number;
  readonly misses: number;
}

export interface OpfsBinaryGeometryCacheOptions {
  /** Maximum total payload bytes retained in the in-memory L1 LRU cache (default: 64 MiB). */
  readonly maxMemoryBytes?: number;
  /** Maximum number of monolithic entries retained in the in-memory L1 LRU cache (default: 64). */
  readonly maxEntries?: number;
  /** Maximum L1 memory bytes retained per document across its chunked manifests (default: 32 MiB). */
  readonly maxDocMemoryBytes?: number;
  /** Default chunk size in bytes for content-addressed chunk splitting (default: 2 MiB). */
  readonly chunkBytes?: number;
}

const CACHE_DIR_NAME = 'barocss-geometry-cache-v1';
const MAGIC_HEADER = Object.freeze([0x42, 0x43, 0x41, 0x44, 0x31, 0x00, 0x00, 0x00] as const);
export const DEFAULT_OPFS_MAX_MEMORY_BYTES = 64 * 1024 * 1024;
export const DEFAULT_OPFS_MAX_ENTRIES = 64;
export const DEFAULT_CACHE_CHUNK_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_DOC_MEMORY_BYTES = 32 * 1024 * 1024;

function sanitizeCacheKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'default';
}

function fnv1a32Hex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function manifestFileName(manifestKey: string): string {
  const safe = sanitizeCacheKey(manifestKey);
  if (safe.length <= 96) return `manifest__${safe}.bcadm`;
  return `manifest__${safe.slice(0, 84)}_${fnv1a32Hex(manifestKey)}.bcadm`;
}

function chunkFileName(hash: string): string {
  return `chunk__${sanitizeCacheKey(hash)}.bcadchk`;
}

function fnv128ChunkDigest(payload: Uint8Array): string {
  let h0 = 0x811c9dc5;
  let h1 = 0x9e3779b9;
  let h2 = 0x85ebca6b;
  let h3 = 0xc2b2ae35;
  for (let i = 0; i < payload.byteLength; i++) {
    const b = payload[i];
    h0 = Math.imul(h0 ^ b, 0x01000193) >>> 0;
    h1 = Math.imul(h1 ^ ((b + i) & 0xff), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((b ^ 0xa5) & 0xff), 0x01000193) >>> 0;
    h3 = Math.imul(h3 ^ (((b << 1) | (b >>> 7)) & 0xff), 0x01000193) >>> 0;
  }
  return `fnv128-${h0.toString(16).padStart(8, '0')}${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}${h3.toString(16).padStart(8, '0')}`;
}

async function computeChunkDigest(payload: Uint8Array): Promise<string> {
  const subtle = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto.subtle : undefined;
  if (subtle && typeof subtle.digest === 'function') {
    try {
      const normalized = payload.buffer instanceof ArrayBuffer && payload.byteOffset === 0 && payload.byteLength === payload.buffer.byteLength
        ? (payload as Uint8Array<ArrayBuffer>)
        : new Uint8Array(payload);
      const digestBuf = await subtle.digest('SHA-256', normalized);
      const bytes = new Uint8Array(digestBuf);
      let hex = '';
      for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }
      return `sha256-${hex}`;
    } catch {
      // Fall through to deterministic 128-bit FNV-1a digest
    }
  }
  return fnv128ChunkDigest(payload);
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

function isValidManifest(value: unknown): value is OpfsChunkedDocumentManifest {
  if (!value || typeof value !== 'object') return false;
  const m = value as Partial<OpfsChunkedDocumentManifest>;
  if (m.version !== 1 || typeof m.docId !== 'string' || typeof m.manifestKey !== 'string') return false;
  if (typeof m.contentFingerprint !== 'string') return false;
  if (m.format !== 'brep-bin' && m.format !== 'mesh-bin' && m.format !== 'step-bin') return false;
  if (typeof m.totalBytes !== 'number' || !Number.isInteger(m.totalBytes) || m.totalBytes < 0) return false;
  if (typeof m.chunkBytes !== 'number' || !Number.isInteger(m.chunkBytes) || m.chunkBytes <= 0) return false;
  if (!Array.isArray(m.chunks)) return false;
  let sum = 0;
  for (const c of m.chunks) {
    if (!c || typeof c !== 'object' || typeof c.hash !== 'string' || c.hash.length === 0) return false;
    if (typeof c.byteLength !== 'number' || !Number.isInteger(c.byteLength) || c.byteLength <= 0) return false;
    sum += c.byteLength;
  }
  return sum === m.totalBytes;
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
  private readonly chunkMemoryStore = new Map<string, { payload: Uint8Array; byteLength: number }>();
  private readonly docManifests = new Map<string, OpfsChunkedDocumentManifest>();
  private readonly docIdToManifestKeys = new Map<string, Set<string>>();
  private readonly chunkRefManifests = new Map<string, Set<string>>();
  private readonly chunkPersistedInOpfs = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly maxMemoryBytes: number;
  private readonly maxEntries: number;
  private readonly maxDocMemoryBytes: number;
  private readonly defaultChunkBytes: number;
  private opfsHandlesPromise: Promise<ResolvedOpfsHandles | null> | null = null;
  private backend: 'opfs' | 'memory' = 'memory';
  private memoryBytes = 0;
  private chunkPayloadBytes = 0;
  private deduplicatedChunkWrites = 0;
  private evictions = 0;
  private lastReadMs: number | null = null;
  private hits = 0;
  private misses = 0;

  constructor(options?: OpfsBinaryGeometryCacheOptions) {
    const maxBytes = options?.maxMemoryBytes;
    const maxCount = options?.maxEntries;
    const maxDocBytes = options?.maxDocMemoryBytes;
    const chunkBytes = options?.chunkBytes;
    this.maxMemoryBytes = typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 0
      ? Math.floor(maxBytes)
      : DEFAULT_OPFS_MAX_MEMORY_BYTES;
    this.maxEntries = typeof maxCount === 'number' && Number.isFinite(maxCount) && maxCount >= 0
      ? Math.floor(maxCount)
      : DEFAULT_OPFS_MAX_ENTRIES;
    const resolvedDocBytes = typeof maxDocBytes === 'number' && Number.isFinite(maxDocBytes) && maxDocBytes >= 0
      ? Math.floor(maxDocBytes)
      : DEFAULT_MAX_DOC_MEMORY_BYTES;
    this.maxDocMemoryBytes = Math.min(resolvedDocBytes, this.maxMemoryBytes);
    this.defaultChunkBytes = typeof chunkBytes === 'number' && Number.isFinite(chunkBytes) && chunkBytes >= 1
      ? Math.floor(chunkBytes)
      : DEFAULT_CACHE_CHUNK_BYTES;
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
      (this.memoryStore.size > 0 || this.chunkMemoryStore.size > 0)
      && (this.memoryBytes + this.chunkPayloadBytes > this.maxMemoryBytes || this.memoryStore.size > this.maxEntries)
    ) {
      if (this.memoryStore.size > this.maxEntries || this.chunkMemoryStore.size === 0) {
        const oldestKey = this.memoryStore.keys().next().value;
        if (oldestKey === undefined) break;
        // In pure memory fallback mode, retain the just-written entry if it alone exceeds budget,
        // while still evicting all older entries so heap stays bounded to at most 1 oversized item.
        if (oldestKey === keepKey && this.memoryStore.size === 1 && this.chunkMemoryStore.size === 0) break;
        this.deleteMemoryEntry(oldestKey);
        this.evictions += 1;
      } else {
        const oldestChunk = this.chunkMemoryStore.keys().next().value;
        if (oldestChunk === undefined) break;
        this.deleteChunkFromMemory(oldestChunk);
        this.evictions += 1;
      }
    }
  }

  private deleteChunkFromMemory(hash: string): boolean {
    const existing = this.chunkMemoryStore.get(hash);
    if (!existing) return false;
    this.chunkMemoryStore.delete(hash);
    this.chunkPayloadBytes = Math.max(0, this.chunkPayloadBytes - existing.byteLength);
    return true;
  }

  private touchChunkInMemory(hash: string, entry: { payload: Uint8Array; byteLength: number }): void {
    this.chunkMemoryStore.delete(hash);
    this.chunkMemoryStore.set(hash, entry);
  }

  private setChunkInMemory(hash: string, payload: Uint8Array, persistedToOpfs: boolean): void {
    const existing = this.chunkMemoryStore.get(hash);
    if (existing) {
      this.touchChunkInMemory(hash, existing);
      return;
    }
    if (this.maxMemoryBytes === 0 || this.maxDocMemoryBytes === 0) return;
    if (persistedToOpfs && payload.byteLength > Math.min(this.maxMemoryBytes, this.maxDocMemoryBytes)) {
      return;
    }
    const copy = new Uint8Array(payload);
    this.chunkMemoryStore.set(hash, { payload: copy, byteLength: copy.byteLength });
    this.chunkPayloadBytes += copy.byteLength;
  }

  private registerManifestInMemory(manifest: OpfsChunkedDocumentManifest): void {
    const prev = this.docManifests.get(manifest.manifestKey);
    if (prev) {
      this.detachManifestRefs(prev);
    }
    this.docManifests.delete(manifest.manifestKey);
    this.docManifests.set(manifest.manifestKey, manifest);

    let keys = this.docIdToManifestKeys.get(manifest.docId);
    if (!keys) {
      keys = new Set<string>();
      this.docIdToManifestKeys.set(manifest.docId, keys);
    }
    keys.delete(manifest.manifestKey);
    keys.add(manifest.manifestKey);

    for (const desc of manifest.chunks) {
      let refs = this.chunkRefManifests.get(desc.hash);
      if (!refs) {
        refs = new Set<string>();
        this.chunkRefManifests.set(desc.hash, refs);
      }
      refs.add(manifest.manifestKey);
    }
  }

  private detachManifestRefs(manifest: OpfsChunkedDocumentManifest): string[] {
    const orphaned: string[] = [];
    this.docManifests.delete(manifest.manifestKey);
    const docKeys = this.docIdToManifestKeys.get(manifest.docId);
    if (docKeys) {
      docKeys.delete(manifest.manifestKey);
      if (docKeys.size === 0) {
        this.docIdToManifestKeys.delete(manifest.docId);
      }
    }
    for (const desc of manifest.chunks) {
      const refs = this.chunkRefManifests.get(desc.hash);
      if (!refs) continue;
      refs.delete(manifest.manifestKey);
      if (refs.size === 0) {
        this.chunkRefManifests.delete(desc.hash);
        orphaned.push(desc.hash);
      }
    }
    return orphaned;
  }

  /** Returns the total resident L1 chunk bytes currently retained in memory for `docId`. */
  getDocumentMemoryBytes(docId: string): number {
    const safeDocId = sanitizeCacheKey(docId);
    const manifestKeys = this.docIdToManifestKeys.get(safeDocId);
    if (!manifestKeys || manifestKeys.size === 0) return 0;
    const seen = new Set<string>();
    let total = 0;
    for (const mk of manifestKeys) {
      const manifest = this.docManifests.get(mk);
      if (!manifest) continue;
      for (const desc of manifest.chunks) {
        if (seen.has(desc.hash)) continue;
        seen.add(desc.hash);
        const entry = this.chunkMemoryStore.get(desc.hash);
        if (entry) total += entry.byteLength;
      }
    }
    return total;
  }

  private enforceChunkBudgets(safeDocId: string, newestManifestKey?: string): void {
    // 1. Enforce per-document L1 memory budget via deterministic LRU across that document's manifests & chunks.
    while (this.getDocumentMemoryBytes(safeDocId) > this.maxDocMemoryBytes) {
      const docKeys = this.docIdToManifestKeys.get(safeDocId);
      let evicted = false;

      if (docKeys && docKeys.size > 1) {
        for (const mk of docKeys) {
          if (mk === newestManifestKey) continue;
          const oldManifest = this.docManifests.get(mk);
          if (!oldManifest) {
            docKeys.delete(mk);
            continue;
          }
          const orphaned = this.detachManifestRefs(oldManifest);
          for (const hash of orphaned) {
            if (this.deleteChunkFromMemory(hash)) {
              this.evictions += 1;
              evicted = true;
            }
          }
          if (evicted) break;
        }
      }

      if (!evicted) {
        // Collect chunks owned by this document and evict the oldest (LRU) chunk from L1 memory.
        const docChunkSet = new Set<string>();
        const currentKeys = this.docIdToManifestKeys.get(safeDocId);
        if (currentKeys) {
          for (const mk of currentKeys) {
            const m = this.docManifests.get(mk);
            if (!m) continue;
            for (const desc of m.chunks) docChunkSet.add(desc.hash);
          }
        }
        for (const hash of this.chunkMemoryStore.keys()) {
          if (!docChunkSet.has(hash)) continue;
          if (this.deleteChunkFromMemory(hash)) {
            this.evictions += 1;
            evicted = true;
            break;
          }
        }
      }

      if (!evicted) break;
    }

    // 2. Enforce global L1 memory cap via deterministic LRU across chunks and monolithic entries.
    while (
      this.memoryBytes + this.chunkPayloadBytes > this.maxMemoryBytes
      && (this.chunkMemoryStore.size > 0 || this.memoryStore.size > 0)
    ) {
      if (this.chunkMemoryStore.size > 0) {
        const oldestChunk = this.chunkMemoryStore.keys().next().value;
        if (oldestChunk === undefined) break;
        this.deleteChunkFromMemory(oldestChunk);
        this.evictions += 1;
      } else {
        const oldestKey = this.memoryStore.keys().next().value;
        if (oldestKey === undefined) break;
        this.deleteMemoryEntry(oldestKey);
        this.evictions += 1;
      }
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

  /**
   * Splits a document payload into bounded content-addressed chunks (deduplicated by SHA-256/FNV digest),
   * persists chunks and a lightweight manifest to OPFS, and enforces per-document & global L1 LRU budgets.
   */
  async putChunkedDocument(
    docId: string,
    contentFingerprint: string,
    payload: Uint8Array,
    options?: OpfsChunkedPutOptions,
  ): Promise<OpfsChunkedDocumentManifest> {
    const safeDocId = sanitizeCacheKey(docId);
    const format = options?.format ?? 'mesh-bin';
    const rawChunkBytes = options?.chunkBytes ?? this.defaultChunkBytes;
    const chunkBytes = typeof rawChunkBytes === 'number' && Number.isFinite(rawChunkBytes) && rawChunkBytes >= 1
      ? Math.floor(rawChunkBytes)
      : this.defaultChunkBytes;
    const manifestKey = computeGeometryCacheKey(safeDocId, contentFingerprint, format);

    const handles = await this.getOpfsHandles();
    const chunks: OpfsChunkDescriptor[] = [];

    for (let offset = 0; offset < payload.byteLength; offset += chunkBytes) {
      const end = Math.min(payload.byteLength, offset + chunkBytes);
      const slice = payload.subarray(offset, end);
      const hash = await computeChunkDigest(slice);
      const fileName = chunkFileName(hash);

      let alreadyPresent = this.chunkMemoryStore.has(hash) || this.chunkPersistedInOpfs.has(hash);
      if (!alreadyPresent && handles) {
        try {
          await handles.dir.getFileHandle(fileName, { create: false });
          this.chunkPersistedInOpfs.add(hash);
          alreadyPresent = true;
        } catch {
          // Chunk not yet persisted in OPFS
        }
      }

      let persistedToOpfs = this.chunkPersistedInOpfs.has(hash);
      if (alreadyPresent) {
        this.deduplicatedChunkWrites += 1;
        const inMem = this.chunkMemoryStore.get(hash);
        if (inMem) {
          this.touchChunkInMemory(hash, inMem);
        } else {
          this.setChunkInMemory(hash, slice, persistedToOpfs);
        }
      } else {
        if (handles) {
          try {
            const fh = await handles.dir.getFileHandle(fileName, { create: true });
            const writable = await fh.createWritable();
            await writable.write(packBinaryEnvelope(slice));
            await writable.close();
            this.backend = 'opfs';
            this.chunkPersistedInOpfs.add(hash);
            persistedToOpfs = true;
          } catch {
            // Fall through to memory store
          }
        }
        this.setChunkInMemory(hash, slice, persistedToOpfs);
      }

      chunks.push({ hash, byteLength: slice.byteLength });
    }

    const manifest: OpfsChunkedDocumentManifest = {
      version: 1,
      docId: safeDocId,
      manifestKey,
      contentFingerprint,
      format,
      totalBytes: payload.byteLength,
      chunkBytes,
      chunks,
      storedAtMs: Date.now(),
    };

    if (handles) {
      try {
        const encoded = new TextEncoder().encode(JSON.stringify(manifest));
        const fh = await handles.dir.getFileHandle(manifestFileName(manifestKey), { create: true });
        const writable = await fh.createWritable();
        await writable.write(packBinaryEnvelope(encoded));
        await writable.close();
        this.backend = 'opfs';
      } catch {
        // Fall through to memory manifest index
      }
    }

    this.registerManifestInMemory(manifest);
    this.enforceChunkBudgets(safeDocId, manifestKey);
    this.emit();
    return manifest;
  }

  /**
   * Reassembles a content-addressed chunked document payload, verifying every chunk's length and digest.
   * Recovers cleanly (evicting corrupt chunks/manifests and returning `null`) if any chunk is missing or corrupt.
   */
  async getChunkedDocument(
    docId: string,
    contentFingerprint: string,
    format: OpfsCacheEntryMeta['format'] = 'mesh-bin',
  ): Promise<Uint8Array | null> {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const safeDocId = sanitizeCacheKey(docId);
    const manifestKey = computeGeometryCacheKey(safeDocId, contentFingerprint, format);
    const handles = await this.getOpfsHandles();

    let manifest = this.docManifests.get(manifestKey) ?? null;
    if (manifest) {
      // Touch manifest LRU recency
      this.docManifests.delete(manifestKey);
      this.docManifests.set(manifestKey, manifest);
      const docKeys = this.docIdToManifestKeys.get(safeDocId);
      if (docKeys) {
        docKeys.delete(manifestKey);
        docKeys.add(manifestKey);
      }
    } else if (handles) {
      try {
        const fh = await handles.dir.getFileHandle(manifestFileName(manifestKey), { create: false });
        const file = await fh.getFile();
        const raw = new Uint8Array(await file.arrayBuffer());
        const unpacked = unpackBinaryEnvelope(raw);
        if (!unpacked) {
          try { await handles.dir.removeEntry(manifestFileName(manifestKey)); } catch { /* ignore */ }
          this.misses += 1;
          this.emit();
          return null;
        }
        const parsed: unknown = JSON.parse(new TextDecoder().decode(unpacked));
        if (!isValidManifest(parsed) || parsed.manifestKey !== manifestKey) {
          try { await handles.dir.removeEntry(manifestFileName(manifestKey)); } catch { /* ignore */ }
          this.misses += 1;
          this.emit();
          return null;
        }
        this.backend = 'opfs';
        manifest = parsed;
        this.registerManifestInMemory(manifest);
      } catch {
        this.misses += 1;
        this.emit();
        return null;
      }
    }

    if (!manifest) {
      this.misses += 1;
      this.emit();
      return null;
    }

    const assembled = new Uint8Array(manifest.totalBytes);
    let offset = 0;

    for (const desc of manifest.chunks) {
      let chunkData: Uint8Array | null = null;
      const inMem = this.chunkMemoryStore.get(desc.hash);
      if (inMem) {
        const digest = await computeChunkDigest(inMem.payload);
        if (inMem.byteLength === desc.byteLength && digest === desc.hash) {
          this.touchChunkInMemory(desc.hash, inMem);
          chunkData = inMem.payload;
        } else {
          this.deleteChunkFromMemory(desc.hash);
        }
      }

      if (!chunkData && handles) {
        const fileName = chunkFileName(desc.hash);
        try {
          const fh = await handles.dir.getFileHandle(fileName, { create: false });
          const file = await fh.getFile();
          const raw = new Uint8Array(await file.arrayBuffer());
          const unpacked = unpackBinaryEnvelope(raw);
          if (!unpacked || unpacked.byteLength !== desc.byteLength) {
            this.chunkPersistedInOpfs.delete(desc.hash);
            try { await handles.dir.removeEntry(fileName); } catch { /* ignore */ }
          } else {
            const digest = await computeChunkDigest(unpacked);
            if (digest !== desc.hash) {
              this.chunkPersistedInOpfs.delete(desc.hash);
              try { await handles.dir.removeEntry(fileName); } catch { /* ignore */ }
            } else {
              this.backend = 'opfs';
              this.chunkPersistedInOpfs.add(desc.hash);
              chunkData = unpacked;
              this.setChunkInMemory(desc.hash, unpacked, true);
              this.enforceChunkBudgets(safeDocId, manifestKey);
            }
          }
        } catch {
          this.chunkPersistedInOpfs.delete(desc.hash);
        }
      }

      if (!chunkData || offset + chunkData.byteLength > assembled.byteLength) {
        // Recover cleanly: detach broken manifest so subsequent writes/reads rebuild cleanly.
        const orphaned = this.detachManifestRefs(manifest);
        for (const h of orphaned) this.deleteChunkFromMemory(h);
        if (handles) {
          try { await handles.dir.removeEntry(manifestFileName(manifestKey)); } catch { /* ignore */ }
        }
        this.misses += 1;
        this.emit();
        return null;
      }

      assembled.set(chunkData, offset);
      offset += chunkData.byteLength;
    }

    if (offset !== manifest.totalBytes) {
      this.detachManifestRefs(manifest);
      this.misses += 1;
      this.emit();
      return null;
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastReadMs = Number(Math.max(0.05, t1 - t0).toFixed(2));
    this.hits += 1;
    this.emit();
    return assembled;
  }

  /**
   * Evicts all chunked manifests owned by `docId` and garbage-collects any chunks no longer referenced
   * by other documents from both L1 memory and OPFS. Returns the number of evicted manifests.
   */
  async evictDocumentCache(docId: string): Promise<number> {
    const safeDocId = sanitizeCacheKey(docId);
    const manifestKeys = this.docIdToManifestKeys.get(safeDocId);
    if (!manifestKeys || manifestKeys.size === 0) return 0;

    const toEvict = [...manifestKeys];
    const handles = await this.getOpfsHandles();
    const orphanedChunks = new Set<string>();
    let evictedManifests = 0;

    for (const mk of toEvict) {
      const manifest = this.docManifests.get(mk);
      if (!manifest) continue;
      evictedManifests += 1;
      for (const hash of this.detachManifestRefs(manifest)) {
        orphanedChunks.add(hash);
      }
      if (handles) {
        try {
          await handles.dir.removeEntry(manifestFileName(mk));
        } catch {
          // Ignore missing manifest file
        }
      }
    }

    for (const hash of orphanedChunks) {
      if (this.deleteChunkFromMemory(hash)) {
        this.evictions += 1;
      }
      this.chunkPersistedInOpfs.delete(hash);
      if (handles) {
        try {
          await handles.dir.removeEntry(chunkFileName(hash));
        } catch {
          // Ignore missing chunk file
        }
      }
    }

    this.emit();
    return evictedManifests;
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
    for (const mk of this.docManifests.keys()) knownKeys.add(manifestFileName(mk));
    for (const hash of this.chunkPersistedInOpfs) knownKeys.add(chunkFileName(hash));
    for (const hash of this.chunkMemoryStore.keys()) knownKeys.add(chunkFileName(hash));

    this.memoryStore.clear();
    this.chunkMemoryStore.clear();
    this.docManifests.clear();
    this.docIdToManifestKeys.clear();
    this.chunkRefManifests.clear();
    this.chunkPersistedInOpfs.clear();
    this.memoryBytes = 0;
    this.chunkPayloadBytes = 0;
    this.deduplicatedChunkWrites = 0;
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
    let totalBytes = this.chunkPayloadBytes;
    for (const entry of this.memoryStore.values()) {
      totalBytes += entry.meta.byteLength;
    }
    return {
      backend: this.backend,
      entryCount: this.memoryStore.size + this.docManifests.size,
      totalBytes,
      maxMemoryBytes: this.maxMemoryBytes,
      maxDocMemoryBytes: this.maxDocMemoryBytes,
      maxEntries: this.maxEntries,
      chunkBytes: this.defaultChunkBytes,
      chunkCount: this.chunkMemoryStore.size,
      documentCount: this.docIdToManifestKeys.size,
      deduplicatedChunkWrites: this.deduplicatedChunkWrites,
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
