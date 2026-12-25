import { featureLabel, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { changesOf, type DocChanges } from '@barocss/cad-model/versions';

export interface SnapshotFeatureFieldDiff {
  readonly fieldKey: string;
  readonly before: string;
  readonly after: string;
  readonly unit?: 'mm' | '°';
}

export interface SnapshotFeatureChange {
  readonly kind: 'added' | 'removed' | 'modified';
  readonly nodeIndex: number;
  readonly featureLabel: string;
  readonly nodeKind: string;
  readonly fields: readonly SnapshotFeatureFieldDiff[];
}

export interface SnapshotParamDiff {
  readonly name: string;
  readonly before: number | undefined;
  readonly after: number | undefined;
}

export interface LocalSnapshotDiffDetails {
  readonly features: readonly SnapshotFeatureChange[];
  readonly parameters: readonly SnapshotParamDiff[];
  readonly fieldChangesCount: number;
}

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
  const normalized = (scopeKey || 'default').trim().toLowerCase().replace(/[^\p{L}\p{N}._-]+/gu, '-');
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

/**
 * Migrates local snapshots when a document is renamed so existing snapshots are never orphaned
 * (e.g. `Untitled` -> `브래킷_테스트` keeping snapshot count `1 -> 1`, #1861).
 */
export function migrateLocalSnapshotsScope(
  fromScopeKey: string,
  toScopeKey: string,
  storage?: SnapshotStorageLike,
): LocalVersionSnapshot[] {
  const fromKey = storageKey(fromScopeKey);
  const toKey = storageKey(toScopeKey);
  if (fromKey === toKey) return loadLocalSnapshots(toScopeKey, storage);
  const store = resolveStorage(storage);
  const fromList = loadLocalSnapshots(fromScopeKey, store);
  if (fromList.length === 0) return loadLocalSnapshots(toScopeKey, store);
  const toList = loadLocalSnapshots(toScopeKey, store);
  const seen = new Set(toList.map((s) => s.id));
  const merged = [...toList, ...fromList.filter((s) => !seen.has(s.id))]
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : 0))
    .slice(0, MAX_LOCAL_SNAPSHOTS);
  try {
    store.setItem(toKey, JSON.stringify(merged));
    store.setItem(fromKey, JSON.stringify([]));
  } catch {
    memoryFallback.set(toKey, JSON.stringify(merged));
    memoryFallback.set(fromKey, JSON.stringify([]));
  }
  return merged;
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

const IGNORED_NODE_DIFF_KEYS = new Set([
  'id',
  'made',
  'rematched',
  'held',
  'version',
]);

const MM_FIELD_KEYS = new Set([
  'diameter',
  'radius',
  'depth',
  'distance',
  'width',
  'height',
  'length',
  'thickness',
  'offset',
  'pitch',
  'spacing',
  'size',
  'gap',
  'clearance',
  'wall',
  'leg',
  'leg1',
  'leg2',
  'clip',
  'counterboreDiameter',
  'counterboreDepth',
  'countersinkDiameter',
  'majorDiameter',
  'minorDiameter',
]);

const DEG_FIELD_KEYS = new Set(['angle', 'draft', 'roll', 'taper', 'sweepAngle', 'twist']);

function formatDiffScalar(val: unknown): string {
  if (val === undefined) return '—';
  if (val === null) return 'null';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return String(val);
    const rounded = Math.round(val * 1000) / 1000;
    return String(Object.is(rounded, -0) ? 0 : rounded);
  }
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && 'param' in val && typeof (val as { param: unknown }).param === 'string') {
    return `=${(val as { param: string }).param}`;
  }
  if (Array.isArray(val)) {
    if (val.length <= 4 && val.every((x) => typeof x === 'number' || typeof x === 'string')) {
      return `[${val.map(formatDiffScalar).join(', ')}]`;
    }
    return `(${val.length})`;
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function safeNodeLabel(node: ModelNode, index: number, nodes: readonly ModelNode[]): string {
  try {
    return featureLabel(node, index, nodes);
  } catch {
    return node.kind;
  }
}

function diffNodeFields(beforeNode: ModelNode, afterNode: ModelNode): SnapshotFeatureFieldDiff[] {
  const a = beforeNode as unknown as Record<string, unknown>;
  const b = afterNode as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: SnapshotFeatureFieldDiff[] = [];

  for (const key of keys) {
    if (IGNORED_NODE_DIFF_KEYS.has(key) || key === 'kind') continue;
    const va = a[key];
    const vb = b[key];
    if (Object.is(va, vb)) continue;
    const sa = JSON.stringify(va);
    const sb = JSON.stringify(vb);
    if (sa === sb) continue;

    // Expand 3-element numeric `size: [W, D, H]` or `dimensions` into readable values
    const unit: 'mm' | '°' | undefined =
      MM_FIELD_KEYS.has(key) && (typeof va === 'number' || typeof vb === 'number')
        ? 'mm'
        : DEG_FIELD_KEYS.has(key) && (typeof va === 'number' || typeof vb === 'number')
          ? '°'
          : undefined;

    out.push({
      fieldKey: key,
      before: formatDiffScalar(va),
      after: formatDiffScalar(vb),
      ...(unit ? { unit } : {}),
    });
  }
  return out;
}

/**
 * Extracts per-feature field-level before/after diffs and parameter diffs between a saved
 * local snapshot and the active document so the Versions Compare card shows concrete
 * dimension changes (e.g. `#4 Hole · diameter: 10 → 16 mm`) (#1527).
 */
export function diffLocalSnapshotDetails(
  snapshotDoc: StudioDoc,
  currentDoc: StudioDoc,
): LocalSnapshotDiffDetails {
  const features: SnapshotFeatureChange[] = [];
  let fieldChangesCount = 0;

  const snapNodes = snapshotDoc.nodes ?? [];
  const currNodes = currentDoc.nodes ?? [];

  const snapById = new Map<string, { node: ModelNode; index: number }>();
  snapNodes.forEach((node, index) => {
    const key = node.id ?? `__idx_${index}`;
    snapById.set(key, { node, index });
  });

  const matchedSnapKeys = new Set<string>();

  currNodes.forEach((currNode, currIndex) => {
    const key = currNode.id ?? `__idx_${currIndex}`;
    const prev = snapById.get(key);
    if (!prev) {
      features.push({
        kind: 'added',
        nodeIndex: currIndex,
        featureLabel: safeNodeLabel(currNode, currIndex, currNodes),
        nodeKind: currNode.kind,
        fields: [],
      });
      return;
    }
    matchedSnapKeys.add(key);
    const fields = diffNodeFields(prev.node, currNode);
    if (fields.length > 0 || prev.node.kind !== currNode.kind) {
      fieldChangesCount += fields.length;
      features.push({
        kind: 'modified',
        nodeIndex: currIndex,
        featureLabel: safeNodeLabel(currNode, currIndex, currNodes),
        nodeKind: currNode.kind,
        fields,
      });
    }
  });

  snapNodes.forEach((snapNode, snapIndex) => {
    const key = snapNode.id ?? `__idx_${snapIndex}`;
    if (matchedSnapKeys.has(key)) return;
    features.push({
      kind: 'removed',
      nodeIndex: snapIndex,
      featureLabel: safeNodeLabel(snapNode, snapIndex, snapNodes),
      nodeKind: snapNode.kind,
      fields: [],
    });
  });

  const parameters: SnapshotParamDiff[] = [];
  const prevParams = snapshotDoc.parameters ?? {};
  const currParams = currentDoc.parameters ?? {};
  const paramKeys = new Set([...Object.keys(prevParams), ...Object.keys(currParams)]);
  for (const name of [...paramKeys].sort()) {
    const before = prevParams[name];
    const after = currParams[name];
    if (!Object.is(before, after)) {
      parameters.push({ name, before, after });
    }
  }

  return { features, parameters, fieldChangesCount };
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
