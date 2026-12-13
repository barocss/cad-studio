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
  readonly lastReadMs: number | null;
}

const CACHE_DIR_NAME = 'barocss-geometry-cache-v1';
const MAGIC_HEADER = [0x42, 0x43, 0x41, 0x44, 0x31, 0x00, 0x00, 0x00] as const;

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
  removeEntry(name: string): Promise<void>;
}

async function resolveOpfsCacheDir(): Promise<OpfsDirHandleLike | null> {
  if (typeof navigator === 'undefined') return null;
  const storage = navigator.storage as unknown as { getDirectory?: () => Promise<OpfsDirHandleLike> } | undefined;
  if (!storage || typeof storage.getDirectory !== 'function') return null;
  try {
    const root = await storage.getDirectory();
    return await root.getDirectoryHandle(CACHE_DIR_NAME, { create: true });
  } catch {
    return null;
  }
}

export class OpfsBinaryGeometryCache {
  private readonly memoryStore = new Map<string, { data: Uint8Array; meta: OpfsCacheEntryMeta }>();
  private backend: 'opfs' | 'memory' = 'memory';
  private lastReadMs: number | null = null;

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

    const opfsDir = await resolveOpfsCacheDir();
    if (opfsDir) {
      try {
        const fh = await opfsDir.getFileHandle(safeKey, { create: true });
        const writable = await fh.createWritable();
        await writable.write(envelope);
        await writable.close();
        this.backend = 'opfs';
      } catch {
        // Fall through to memory store
      }
    }

    this.memoryStore.set(safeKey, { data: envelope, meta });
    return meta;
  }

  async get(key: string): Promise<Uint8Array | null> {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const safeKey = sanitizeCacheKey(key);

    const inMem = this.memoryStore.get(safeKey);
    if (inMem) {
      const unpacked = unpackBinaryEnvelope(inMem.data);
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.lastReadMs = Number(Math.max(0.05, t1 - t0).toFixed(2));
      return unpacked;
    }

    const opfsDir = await resolveOpfsCacheDir();
    if (opfsDir) {
      try {
        const fh = await opfsDir.getFileHandle(safeKey, { create: false });
        const file = await fh.getFile();
        const raw = new Uint8Array(await file.arrayBuffer());
        const unpacked = unpackBinaryEnvelope(raw);
        this.backend = 'opfs';
        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.lastReadMs = Number(Math.max(0.05, t1 - t0).toFixed(2));
        if (unpacked) {
          this.memoryStore.set(safeKey, {
            data: raw,
            meta: { key: safeKey, byteLength: unpacked.byteLength, storedAtMs: Date.now(), format: 'mesh-bin' },
          });
        }
        return unpacked;
      } catch {
        return null;
      }
    }
    return null;
  }

  async has(key: string): Promise<boolean> {
    const safeKey = sanitizeCacheKey(key);
    if (this.memoryStore.has(safeKey)) return true;
    const hit = await this.get(safeKey);
    return hit !== null;
  }

  async evict(key: string): Promise<void> {
    const safeKey = sanitizeCacheKey(key);
    this.memoryStore.delete(safeKey);
    const opfsDir = await resolveOpfsCacheDir();
    if (opfsDir) {
      try {
        await opfsDir.removeEntry(safeKey);
      } catch {
        // Ignore missing OPFS entry
      }
    }
  }

  async clear(): Promise<void> {
    const keys = [...this.memoryStore.keys()];
    this.memoryStore.clear();
    const opfsDir = await resolveOpfsCacheDir();
    if (opfsDir) {
      for (const k of keys) {
        try {
          await opfsDir.removeEntry(k);
        } catch {
          // Ignore
        }
      }
    }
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
      lastReadMs: this.lastReadMs,
    };
  }
}

export const sharedOpfsGeometryCache = new OpfsBinaryGeometryCache();
