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
  readonly reviewItems: readonly TnpReviewQueueItem[];
  readonly error?: string;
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
    const id = `${item.node}:${item.kind}:${item.originalRef}`;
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

/** Runs `TopoKey v2` `rematchNames` and partitions auto-healed edits vs 1-click review items. */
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
      reviewItems,
      error: res.error,
    };
  }
  return {
    doc: res.doc,
    autoHealedCount: res.changes.length,
    reviewItems,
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

/**
 * Immutably rebinds a single `needs-review` TNP reference (`item.originalRef` → `candidateRef`)
 * on `doc.nodes[item.node]`, recording the rematch receipt and clearing any `held` flag.
 */
export function applyTnpCandidateRebind(
  doc: StudioDoc,
  item: Pick<TnpRematchReviewItem, 'node' | 'originalRef'>,
  candidateRef: string,
): StudioDoc {
  const existing = doc.nodes[item.node];
  if (!existing || !candidateRef || candidateRef === item.originalRef) return doc;
  const raw = existing as unknown as Record<string, unknown>;
  const { next, changed } = replaceRefInRecord(raw, item.originalRef, candidateRef);
  if (!changed) return doc;

  const updated: Record<string, unknown> = {
    ...next,
    rematched: {
      ...(existing.rematched ?? {}),
      [candidateRef]: item.originalRef,
    },
  };
  if (existing.held) {
    delete updated.held;
    delete updated.suppressed;
  }

  const nextNodes = doc.nodes.map((node, index) =>
    index === item.node ? (updated as unknown as ModelNode) : node,
  );
  return { ...doc, nodes: nextNodes };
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
