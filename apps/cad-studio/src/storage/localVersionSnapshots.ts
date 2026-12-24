import type { StudioDoc } from '@barocss/cad-model/doc';
import { changesOf, type DocChanges } from '@barocss/cad-model/versions';

export interface LocalVersionSnapshot {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly doc: StudioDoc;
}

export interface SnapshotStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_PREFIX = 'barocss.studio.localSnapshots.v1:';
const MAX_LOCAL_SNAPSHOTS = 25;
const memoryFallback = new Map<string, string>();

function resolveStorage(explicit?: SnapshotStorageLike): SnapshotStorageLike {
  if (explicit) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted browsing context — fall back to in-memory map.
  }
  return {
    getItem: (key: string) => memoryFallback.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memoryFallback.set(key, value);
    },
  };
}

function storageKey(scopeKey: string): string {
  const normalized = (scopeKey || 'default').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  return `${STORAGE_PREFIX}${normalized || 'default'}`;
}

function cloneDoc(doc: StudioDoc): StudioDoc {
  return JSON.parse(JSON.stringify(doc)) as StudioDoc;
}

/** Loads persisted local snapshots for a document scope; never throws (#1445). */
export function loadLocalSnapshots(
  scopeKey: string,
  storage?: SnapshotStorageLike,
): LocalVersionSnapshot[] {
  const store = resolveStorage(storage);
  try {
    const raw = store.getItem(storageKey(scopeKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalVersionSnapshot =>
        Boolean(
          item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.createdAt === 'string' &&
          item.doc &&
          typeof item.doc === 'object',
        ),
    );
  } catch {
    return [];
  }
}

/** Saves a new local snapshot of `doc` and returns the updated newest-first list (#1445). */
export function saveLocalSnapshot(
  scopeKey: string,
  doc: StudioDoc,
  name?: string,
  storage?: SnapshotStorageLike,
): LocalVersionSnapshot[] {
  const store = resolveStorage(storage);
  const existing = loadLocalSnapshots(scopeKey, store);
  const nowIso = new Date().toISOString();
  const nextIndex = existing.length + 1;
  const entry: LocalVersionSnapshot = {
    id: `local-v${nextIndex}-${Date.now().toString(36)}`,
    name: name?.trim() || `v${nextIndex}`,
    createdAt: nowIso,
    doc: cloneDoc(doc),
  };
  const next = [entry, ...existing].slice(0, MAX_LOCAL_SNAPSHOTS);
  try {
    store.setItem(storageKey(scopeKey), JSON.stringify(next));
  } catch {
    // If quota is exceeded, keep the newest snapshots in memory fallback.
    memoryFallback.set(storageKey(scopeKey), JSON.stringify(next));
  }
  return next;
}

/** Deletes a saved local snapshot by ID and returns the remaining list (#1445). */
export function deleteLocalSnapshot(
  scopeKey: string,
  id: string,
  storage?: SnapshotStorageLike,
): LocalVersionSnapshot[] {
  const store = resolveStorage(storage);
  const next = loadLocalSnapshots(scopeKey, store).filter((item) => item.id !== id);
  try {
    store.setItem(storageKey(scopeKey), JSON.stringify(next));
  } catch {
    memoryFallback.set(storageKey(scopeKey), JSON.stringify(next));
  }
  return next;
}

/** Computes structural document changes between a saved local snapshot and the active document (#1445). */
export function compareLocalSnapshot(
  snapshotDoc: StudioDoc,
  currentDoc: StudioDoc,
): DocChanges {
  return changesOf(snapshotDoc, currentDoc);
}

/** Races an async version fetch against a bounded timeout so version panels never hang forever (#1445). */
export async function withVersionsLoadTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 4000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Version loading timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
