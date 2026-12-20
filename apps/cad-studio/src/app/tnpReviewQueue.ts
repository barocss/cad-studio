import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { rematchNames, type BodyResult, type EvalResult, type TnpRematchReviewItem } from '@barocss/cad-model/engine';

export const MAX_TNP_REVIEW_CANDIDATES = 3;

export interface TnpReviewQueueItem extends TnpRematchReviewItem {
  readonly id: string;
  readonly candidates: readonly string[];
}

export interface TnpRematchCheckResult {
  readonly doc: StudioDoc;
  readonly autoHealedCount: number;
  readonly autoHealedItems: readonly TnpReviewQueueItem[];
  readonly reviewItems: readonly TnpReviewQueueItem[];
  readonly allItems: readonly TnpReviewQueueItem[];
  readonly error?: string;
}

function itemIdOf(item: Pick<TnpRematchReviewItem, 'node' | 'kind' | 'originalRef'>): string {
  return `${item.node}:${item.kind}:${item.originalRef}`;
}

/** Filters `rematchNames` receipts down to actionable `needs-review` / `unrecoverable` items with top-3 candidates. */
export function collectNeedsReviewItems(
  queue?: readonly TnpRematchReviewItem[],
): readonly TnpReviewQueueItem[] {
  if (!queue?.length) return [];
  const seen = new Set<string>();
  const out: TnpReviewQueueItem[] = [];
  for (const item of queue) {
    if (item.status !== 'needs-review' && item.status !== 'unrecoverable') continue;
    const id = itemIdOf(item);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      ...item,
      id,
      candidates: item.candidates.slice(0, MAX_TNP_REVIEW_CANDIDATES),
    });
  }
  return out;
}

/** Filters `rematchNames` receipts down to `auto-healed` items for per-item review/accept/revert (#199). */
export function collectAutoHealedItems(
  queue?: readonly TnpRematchReviewItem[],
): readonly TnpReviewQueueItem[] {
  if (!queue?.length) return [];
  const seen = new Set<string>();
  const out: TnpReviewQueueItem[] = [];
  for (const item of queue) {
    if (item.status !== 'auto-healed' || !item.resolvedRef) continue;
    const id = itemIdOf(item);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      ...item,
      id,
      candidates: item.candidates.slice(0, MAX_TNP_REVIEW_CANDIDATES),
    });
  }
  return out;
}

/** Combines actionable `needs-review`/`unrecoverable` items first, followed by `auto-healed` items (#199). */
export function collectAllTnpReviewItems(
  queue?: readonly TnpRematchReviewItem[],
): readonly TnpReviewQueueItem[] {
  const needs = collectNeedsReviewItems(queue);
  const autoHealed = collectAutoHealedItems(queue);
  if (!needs.length) return autoHealed;
  if (!autoHealed.length) return needs;
  const seen = new Set(needs.map(item => item.id));
  return [...needs, ...autoHealed.filter(item => !seen.has(item.id))];
}

function guessRefKind(node: ModelNode | undefined, refName: string): 'face' | 'edge' {
  if (node && (node.kind === 'fillet' || node.kind === 'chamfer')) return 'edge';
  if (/\.e\d+$|^e\d+$|edge/i.test(refName)) return 'edge';
  return 'face';
}

/**
 * Ensures every auto-healed item preserves its pre-accept `{ [resolvedRef]: originalRef }` entry
 * inside `doc.nodes[node].rematched` so re-evaluations keep the revertible receipt intact (#199).
 */
export function preserveAutoHealedRematchReceipts(
  doc: StudioDoc,
  autoHealedItems: readonly TnpReviewQueueItem[],
): StudioDoc {
  if (!autoHealedItems.length) return doc;
  let mutated = false;
  const nextNodes = doc.nodes.slice();
  for (const item of autoHealedItems) {
    if (item.status !== 'auto-healed' || !item.resolvedRef || item.resolvedRef === item.originalRef) continue;
    const existing = nextNodes[item.node];
    if (!existing) continue;
    if (existing.rematched?.[item.resolvedRef] === item.originalRef) continue;
    nextNodes[item.node] = {
      ...existing,
      rematched: {
        ...(existing.rematched ?? {}),
        [item.resolvedRef]: item.originalRef,
      },
    } as ModelNode;
    mutated = true;
  }
  return mutated ? { ...doc, nodes: nextNodes } : doc;
}

/**
 * Reconstructs pending (unaccepted) `auto-healed` items from `doc.nodes[*].rematched`
 * so pre-accept state survives re-evaluations and can always be inspected or reverted (#199).
 */
export function extractPendingAutoHealedItemsFromDoc(
  doc: StudioDoc,
): readonly TnpReviewQueueItem[] {
  const out: TnpReviewQueueItem[] = [];
  const seen = new Set<string>();
  for (let nodeIndex = 0; nodeIndex < doc.nodes.length; nodeIndex++) {
    const node = doc.nodes[nodeIndex];
    const map = node?.rematched;
    if (!map) continue;
    for (const [resolvedRef, originalRef] of Object.entries(map)) {
      if (!resolvedRef || !originalRef || resolvedRef === originalRef) continue;
      const kind = guessRefKind(node, resolvedRef);
      const id = `${nodeIndex}:${kind}:${originalRef}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        node: nodeIndex,
        kind,
        originalRef,
        status: 'auto-healed',
        resolvedRef,
        layer: 'L3-topokey-v2',
        confidence: 1,
        margin: 1,
        candidates: [resolvedRef],
        reason: 'Preserved from document rematch receipt',
      });
    }
  }
  return out;
}

/** Runs `TopoKey v2` `rematchNames` and partitions auto-healed edits vs 1-click review items (#183, #199). */
export async function runTnpRematchCheck(
  prevDoc: StudioDoc,
  nextDoc: StudioDoc,
  evaluatePrefix: (doc: StudioDoc) => Promise<EvalResult | null>,
): Promise<TnpRematchCheckResult> {
  const res = await rematchNames(prevDoc, nextDoc, evaluatePrefix);
  const reviewItems = collectNeedsReviewItems(res.tnpReviewQueue);
  if ('error' in res) {
    return {
      doc: nextDoc,
      autoHealedCount: 0,
      autoHealedItems: [],
      reviewItems,
      allItems: reviewItems,
      error: res.error,
    };
  }
  const fromQueue = collectAutoHealedItems(res.tnpReviewQueue);
  const seenAuto = new Set(fromQueue.map(item => `${item.node}:${item.originalRef}`));
  const synthesized: TnpReviewQueueItem[] = [...fromQueue];
  for (const ch of res.changes) {
    const key = `${ch.node}:${ch.from}`;
    if (seenAuto.has(key) || !ch.to || ch.to === ch.from) continue;
    seenAuto.add(key);
    const kind = guessRefKind(res.doc.nodes[ch.node], ch.to);
    synthesized.push({
      id: `${ch.node}:${kind}:${ch.from}`,
      node: ch.node,
      kind,
      originalRef: ch.from,
      status: 'auto-healed',
      resolvedRef: ch.to,
      layer: 'legacy-sig',
      confidence: 1,
      margin: 1,
      candidates: [ch.to],
      reason: 'Signature rematch',
    });
  }
  const preservedDoc = preserveAutoHealedRematchReceipts(res.doc, synthesized);
  const allItems = [...reviewItems, ...synthesized];
  return {
    doc: preservedDoc,
    autoHealedCount: synthesized.length || res.changes.length,
    autoHealedItems: synthesized,
    reviewItems,
    allItems,
  };
}

const STRING_REF_FIELDS = new Set([
  'face', 'edge', 'referenceFace', 'targetFace', 'neutral', 'pullFace',
  'planeFace', 'capFace', 'sourceFace', 'endFace', 'fromFace', 'toFace',
  'startFace', 'axisFace', 'tname', 'sname', 'onFace',
]);

const ARRAY_REF_FIELDS = new Set([
  'faces', 'edges', 'openFaces', 'open', 'remove', 'keep', 'targetFaces',
]);

function replaceRefInRecord(
  obj: Record<string, unknown>,
  from: string,
  to: string,
): { next: Record<string, unknown>; changed: boolean } {
  let changed = false;
  const copy: Record<string, unknown> = { ...obj };
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v === from && STRING_REF_FIELDS.has(k)) {
      copy[k] = to;
      changed = true;
    } else if (Array.isArray(v) && ARRAY_REF_FIELDS.has(k)) {
      let arrChanged = false;
      const mapped = v.map(entry => {
        if (entry === from) {
          arrChanged = true;
          return to;
        }
        return entry;
      });
      if (arrChanged) {
        copy[k] = mapped;
        changed = true;
      }
    } else if (k === 'radii' && v && typeof v === 'object' && !Array.isArray(v) && from in (v as Record<string, unknown>)) {
      const radii = { ...(v as Record<string, unknown>) };
      radii[to] = radii[from];
      delete radii[from];
      copy[k] = radii;
      changed = true;
    } else if (v && typeof v === 'object' && !Array.isArray(v) && k !== 'rematched') {
      // Handle nested face/edge descriptors such as `{ face: 'f3', ... }` or `{ name: 'e1' }`
      const nested = v as Record<string, unknown>;
      if (nested.face === from || nested.edge === from || nested.name === from) {
        const nextNested = { ...nested };
        if (nextNested.face === from) nextNested.face = to;
        if (nextNested.edge === from) nextNested.edge = to;
        if (nextNested.name === from) nextNested.name = to;
        copy[k] = nextNested;
        changed = true;
      }
    }
  }
  return { next: changed ? copy : obj, changed };
}

function withoutRematchedEntry(
  existing: ModelNode,
  resolvedRef: string | null | undefined,
): Record<string, string> | undefined {
  if (!existing.rematched || !resolvedRef || !(resolvedRef in existing.rematched)) {
    return existing.rematched;
  }
  const copy = { ...existing.rematched };
  delete copy[resolvedRef];
  return Object.keys(copy).length > 0 ? copy : undefined;
}

/**
 * Immutably rebinds a TNP reference onto `candidateRef` on `doc.nodes[item.node]`.
 * Works for both `needs-review` (from `originalRef`) and `auto-healed` re-pick (from `resolvedRef`),
 * clearing any `held` flag (#183, #199).
 *
 * By default (`clearPendingReceipt = true`, #279), an explicit user rebind/re-pick clears any
 * pending `node.rematched` receipt so `extractPendingAutoHealedItemsFromDoc` does not immediately
 * re-open the popover as an unaccepted `auto-healed` item and a single `⌘Z` cleanly reverts it.
 */
export function applyTnpCandidateRebind(
  doc: StudioDoc,
  item: Pick<TnpRematchReviewItem, 'node' | 'originalRef'> & Partial<Pick<TnpRematchReviewItem, 'status' | 'resolvedRef'>>,
  candidateRef: string,
  options?: { readonly clearPendingReceipt?: boolean },
): StudioDoc {
  const existing = doc.nodes[item.node];
  if (!existing || !candidateRef) return doc;
  const currentRef = item.status === 'auto-healed' && item.resolvedRef ? item.resolvedRef : item.originalRef;
  if (candidateRef === currentRef) return doc;
  const raw = existing as unknown as Record<string, unknown>;
  const primary = replaceRefInRecord(raw, currentRef, candidateRef);
  const fallback = !primary.changed && currentRef !== item.originalRef
    ? replaceRefInRecord(raw, item.originalRef, candidateRef)
    : primary;
  if (!fallback.changed) return doc;

  const clearPendingReceipt = options?.clearPendingReceipt !== false;
  const baseRematched = withoutRematchedEntry(existing, item.resolvedRef);
  const updated: Record<string, unknown> = { ...fallback.next };
  if (clearPendingReceipt) {
    if (baseRematched) updated.rematched = baseRematched;
    else delete updated.rematched;
  } else {
    updated.rematched = {
      ...(baseRematched ?? {}),
      [candidateRef]: item.originalRef,
    };
  }
  if (existing.held) {
    delete updated.held;
    delete updated.suppressed;
  }

  const nextNodes = doc.nodes.map((node, index) =>
    index === item.node ? (updated as unknown as ModelNode) : node,
  );
  return { ...doc, nodes: nextNodes };
}

/**
 * Accepts an `auto-healed` binding by clearing its pending receipt in `node.rematched`
 * while keeping the auto-healed `resolvedRef` on the feature (#199).
 */
export function acceptAutoHealedItem(
  doc: StudioDoc,
  item: Pick<TnpRematchReviewItem, 'node' | 'originalRef' | 'resolvedRef'>,
): StudioDoc {
  const existing = doc.nodes[item.node];
  if (!existing || !item.resolvedRef || !existing.rematched || !(item.resolvedRef in existing.rematched)) {
    return doc;
  }
  const nextRematched = withoutRematchedEntry(existing, item.resolvedRef);
  const updated: Record<string, unknown> = { ...(existing as unknown as Record<string, unknown>) };
  if (nextRematched) updated.rematched = nextRematched;
  else delete updated.rematched;

  const nextNodes = doc.nodes.map((node, index) =>
    index === item.node ? (updated as unknown as ModelNode) : node,
  );
  return { ...doc, nodes: nextNodes };
}

/**
 * Reverts an `auto-healed` binding back to `item.originalRef` on `doc.nodes[item.node]`
 * and removes the pending receipt from `node.rematched` (#199).
 */
export function revertAutoHealedItem(
  doc: StudioDoc,
  item: Pick<TnpRematchReviewItem, 'node' | 'originalRef' | 'resolvedRef'>,
): StudioDoc {
  const existing = doc.nodes[item.node];
  if (!existing || !item.resolvedRef || item.resolvedRef === item.originalRef) return doc;
  const raw = existing as unknown as Record<string, unknown>;
  const { next, changed } = replaceRefInRecord(raw, item.resolvedRef, item.originalRef);
  if (!changed) return doc;

  const nextRematched = withoutRematchedEntry(existing, item.resolvedRef);
  const updated: Record<string, unknown> = { ...next };
  if (nextRematched) updated.rematched = nextRematched;
  else delete updated.rematched;

  const nextNodes = doc.nodes.map((node, index) =>
    index === item.node ? (updated as unknown as ModelNode) : node,
  );
  return { ...doc, nodes: nextNodes };
}

/**
 * Batch-rebinds every `needs-review` / `unrecoverable` item that has at least one candidate
 * onto its top-ranked nearest candidate (`candidates[0]`) in a single immutable document pass (#1122).
 */
export function rebindAllNeedsReviewItems(
  doc: StudioDoc,
  items: readonly TnpReviewQueueItem[],
): { readonly doc: StudioDoc; readonly reboundIds: readonly string[] } {
  let nextDoc = doc;
  const reboundIds: string[] = [];
  for (const item of items) {
    if (item.status === 'auto-healed' || item.candidates.length === 0) continue;
    const topCandidate = item.candidates[0]!;
    const updated = applyTnpCandidateRebind(nextDoc, item, topCandidate);
    if (updated !== nextDoc) {
      nextDoc = updated;
      reboundIds.push(item.id);
    }
  }
  return { doc: nextDoc, reboundIds };
}

/** Resolves a candidate face/edge ref name against evaluated `bodies` so hover highlights on the 3D viewport. */
export function resolveTnpCandidateViewportHit(
  bodies: readonly BodyResult[],
  kind: 'face' | 'edge',
  refName: string,
): { readonly kind: 'face'; readonly body: number; readonly face: number; readonly name: string }
 | { readonly kind: 'edge'; readonly body: number; readonly edge: number; readonly name: string }
 | null {
  for (let bodyIndex = 0; bodyIndex < bodies.length; bodyIndex++) {
    const mesh = bodies[bodyIndex]?.mesh;
    if (!mesh) continue;
    if (kind === 'face') {
      const faceIndex = mesh.faces.findIndex(f => f.name === refName);
      if (faceIndex >= 0) return { kind: 'face', body: bodyIndex, face: faceIndex, name: refName };
    } else {
      const edgeIndex = mesh.edges.findIndex(e => e.names?.includes(refName));
      if (edgeIndex >= 0) return { kind: 'edge', body: bodyIndex, edge: edgeIndex, name: refName };
    }
  }
  return null;
}
