import type { BodyRef, SketchNode, SketchProjectedRef, SketchProjectedTarget, StudioDoc } from '@barocss/cad-model/doc';
import {
  breakSketchProjectionLink,
  inspectSketchProjections,
  type AssociativeProjectionStatus,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';

/** Extended runtime sketch state carrying optional associative 3D-to-2D projection links (#1195). */
export type SketchStateWithProjectedRefs = SketchState & {
  projectedRefs?: readonly SketchProjectedRef[];
};

/** Optional runtime tag attached to a projected `SketchShape` so deleting it prunes its exact link (#1369). */
export type SketchShapeWithProjectedRefId = SketchShape & {
  projectedRefId?: string;
};

const PRESERVE_ALL_PROJECTED_REFS_SENTINEL = '__preserve_all_projected_refs__';

export function tagShapeWithProjectedRefId<T extends SketchShape>(shape: T, refId: string): T {
  return { ...(shape as SketchShapeWithProjectedRefId), projectedRefId: refId } as unknown as T;
}

export function getShapeProjectedRefId(shape: SketchShape | null | undefined): string | undefined {
  if (!shape) return undefined;
  const id = (shape as SketchShapeWithProjectedRefId).projectedRefId;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

function shapeCompatibleWithProjectedTarget(shape: SketchShape, target: SketchProjectedTarget): boolean {
  if (target.kind === 'circle') {
    return shape.kind === 'circle' || (shape.kind === 'polygon' && Boolean(shape.closed));
  }
  if (target.kind === 'rectangle') {
    return shape.kind === 'rectangle' || (shape.kind === 'polygon' && Boolean(shape.closed));
  }
  if (target.kind === 'loop') {
    return shape.kind === 'rectangle' || shape.kind === 'circle' || (shape.kind === 'polygon' && Boolean(shape.closed));
  }
  // target.kind === 'segment'
  if (target.loop === 'open') {
    return shape.kind === 'polygon' && !shape.closed;
  }
  return shape.kind === 'polygon' || shape.kind === 'rectangle';
}

/**
 * Prunes orphan `projectedRefs` whenever projected sketch entities are deleted or cleared (#1369).
 * - When `shapes` is empty, ALL projected refs are removed.
 * - When a shape carries `projectedRefId`, its ref is kept iff a shape with that tag still exists.
 * - For untagged shapes (e.g. reopened committed sketches), a ref is kept iff at least one
 *   target-compatible shape remains in `shapes`.
 */
export function pruneProjectedRefsForShapes(
  refs: readonly SketchProjectedRef[] | undefined,
  shapes: readonly SketchShape[],
): readonly SketchProjectedRef[] | undefined {
  if (!refs?.length || shapes.length === 0) return undefined;
  const taggedIds = new Set<string>();
  for (const sh of shapes) {
    const id = getShapeProjectedRefId(sh);
    if (id) taggedIds.add(id);
  }
  const hasAnyTags = taggedIds.size > 0;
  const remaining = refs.filter(ref => {
    if (hasAnyTags) {
      if (taggedIds.has(ref.id)) return true;
      // Only fall back to compatibility when this ref was never tagged on any shape AND shapes still exist
      return false;
    }
    return shapes.some(sh => shapeCompatibleWithProjectedTarget(sh, ref.target));
  });
  return remaining.length > 0 ? remaining : undefined;
}

/**
 * Re-projects a committed `SketchNode`'s `projectedRefs` against live upstream B-Rep geometry
 * while preserving all `projectedRefs` bindings (#1369).
 * Used by both `freeSketchProfile` (3D viewport display) and `editSketch` (reopen into 2D sketcher)
 * so upstream solid edits immediately update projected 2D curves.
 */
export function resolveSketchNodeWithProjectedRefs(
  doc: StudioDoc,
  sketchIndex: number,
  baseNode: SketchNode,
): SketchNode {
  if (!baseNode.projectedRefs?.length) return baseNode;
  const candidateDoc: StudioDoc =
    doc.nodes[sketchIndex] === baseNode
      ? doc
      : {
          ...doc,
          nodes: doc.nodes.map((n, idx) => (idx === sketchIndex ? baseNode : n)),
        };
  try {
    const resolvedDoc = breakSketchProjectionLink(
      candidateDoc,
      sketchIndex,
      PRESERVE_ALL_PROJECTED_REFS_SENTINEL,
    );
    const resolvedNode = resolvedDoc.nodes[sketchIndex];
    if (resolvedNode?.kind === 'sketch') {
      return resolvedNode;
    }
  } catch {
    // Keep last-known static coordinates when upstream prefix cannot be evaluated
  }
  return baseNode;
}

export interface CommittedSketchProjectionHealth {
  readonly total: number;
  readonly brokenCount: number;
  readonly statuses: readonly AssociativeProjectionStatus[];
}

/** Read persistent associative 3D-to-2D projection links from a live sketch draft. */
export function getSketchProjectedRefs(
  sketch: SketchState | null | undefined,
): readonly SketchProjectedRef[] {
  if (!sketch) return [];
  const refs = (sketch as SketchStateWithProjectedRefs).projectedRefs;
  return Array.isArray(refs) ? refs : [];
}

/** Return a copy of `sketch` with updated `projectedRefs` (deleting the field when empty). */
export function withSketchProjectedRefs(
  sketch: SketchState,
  projectedRefs: readonly SketchProjectedRef[] | undefined,
): SketchState {
  const next: SketchStateWithProjectedRefs = { ...sketch };
  if (projectedRefs && projectedRefs.length > 0) {
    next.projectedRefs = projectedRefs;
  } else {
    delete next.projectedRefs;
  }
  return next;
}

/** Deduplicate and merge incoming `SketchProjectedRef` bindings into existing sketch refs. */
export function mergeProjectedRefs(
  existing: readonly SketchProjectedRef[] | undefined,
  incoming: readonly SketchProjectedRef[],
): readonly SketchProjectedRef[] {
  const out: SketchProjectedRef[] = [...(existing ?? [])];
  const seenKey = new Set<string>(
    out.map(r => `${r.mode}|${r.sourceBody.node}|${r.sourceBody.side ?? ''}|${r.entityKind}|${r.entityName}`),
  );
  const seenIds = new Set<string>(out.map(r => r.id));

  for (const ref of incoming) {
    const key = `${ref.mode}|${ref.sourceBody.node}|${ref.sourceBody.side ?? ''}|${ref.entityKind}|${ref.entityName}`;
    if (seenKey.has(key)) continue;
    let id = ref.id;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${ref.id}_${suffix++}`;
    }
    seenKey.add(key);
    seenIds.add(id);
    out.push(id === ref.id ? ref : { ...ref, id });
  }
  return out;
}

/** Remove one `refId` (or all projected refs when `refId` is omitted). */
export function removeProjectedRef(
  existing: readonly SketchProjectedRef[] | undefined,
  refId?: string,
): readonly SketchProjectedRef[] | undefined {
  if (!existing?.length) return undefined;
  if (refId === undefined) return undefined;
  const remaining = existing.filter(r => r.id !== refId);
  return remaining.length > 0 ? remaining : undefined;
}

/** Build a deterministic `SketchProjectedRef` for a projected 3D edge or face. */
export function buildSketchProjectedRef(input: {
  readonly mode: 'project' | 'intersect';
  readonly sourceBody: BodyRef;
  readonly entityName: string;
  readonly entityKind: 'edge' | 'face';
  readonly shape: SketchShape;
  readonly segmentIndex?: number;
}): SketchProjectedRef {
  const { mode, sourceBody, entityName, entityKind, shape, segmentIndex = 0 } = input;
  const target: SketchProjectedTarget =
    shape.kind === 'circle'
      ? { kind: 'circle' }
      : shape.kind === 'rectangle'
        ? { kind: 'rectangle' }
        : shape.kind === 'polygon' && !shape.closed
          ? { kind: 'segment', loop: 'open', segmentIndex }
          : { kind: 'loop', loop: 'outer' };

  const sideTag = sourceBody.side ? `_${sourceBody.side}` : '';
  const id = `proj:${mode}:n${sourceBody.node}${sideTag}:${entityKind}:${entityName}`;
  return {
    id,
    mode,
    sourceBody: { ...sourceBody },
    entityName,
    entityKind,
    target,
  };
}

/**
 * Reconcile `projectedRefs` targets against the committed `SketchNode` profile type
 * so `evaluateDoc` / `resolveAssociativeSketchProjections` always binds cleanly.
 */
export function reconcileProjectedRefsForSketchNode(
  refs: readonly SketchProjectedRef[] | undefined,
  node: SketchNode,
): readonly SketchProjectedRef[] | undefined {
  if (!refs?.length) return undefined;
  return refs.map(ref => {
    const { target } = ref;
    if (node.profile === 'circle') {
      if (target.kind === 'circle') return ref;
      return { ...ref, target: { kind: 'circle' } };
    }
    if (node.profile === 'rectangle') {
      if (target.kind === 'rectangle') return ref;
      return { ...ref, target: { kind: 'rectangle' } };
    }
    if (node.profile === 'polygon') {
      if (target.kind === 'rectangle') {
        return { ...ref, target: { kind: 'loop', loop: 'outer' } };
      }
      if (target.kind === 'loop' && target.loop !== 'outer') {
        return { ...ref, target: { kind: 'loop', loop: 'outer' } };
      }
      if (target.kind === 'segment' && target.loop !== 'outer' && target.loop !== 'open') {
        return { ...ref, target: { kind: 'segment', loop: node.closed === false ? 'open' : 'outer', segmentIndex: target.segmentIndex } };
      }
      return ref;
    }
    if (node.profile === 'loop') {
      if (target.kind === 'rectangle') {
        return { ...ref, target: { kind: 'loop', loop: 'outer' } };
      }
      if (target.kind === 'circle' && !(node.segments.length === 2 && node.segments.every(s => s.kind === 'arc'))) {
        return { ...ref, target: { kind: 'loop', loop: 'outer' } };
      }
      return ref;
    }
    return ref;
  });
}

function buildProbeSketchNode(sketch: SketchState, refs: readonly SketchProjectedRef[]): SketchNode {
  const first = refs[0];
  const plane = {
    origin: [...sketch.plane.origin] as [number, number, number],
    normal: [...sketch.plane.normal] as [number, number, number],
    xAxis: [...sketch.plane.xAxis] as [number, number, number],
  };
  if (first?.target.kind === 'circle') {
    return {
      kind: 'sketch',
      profile: 'circle',
      center: [0, 0],
      radius: 1,
      plane,
      projectedRefs: refs,
    } as SketchNode;
  }
  if (first?.target.kind === 'rectangle') {
    return {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [1, 1],
      plane,
      projectedRefs: refs,
    } as SketchNode;
  }
  if (first?.target.kind === 'segment') {
    const isOpen = first.target.loop === 'open';
    return {
      kind: 'sketch',
      profile: 'polygon',
      points: isOpen ? [[0, 0], [1, 0]] : [[0, 0], [1, 0], [1, 1], [0, 1]],
      ...(isOpen ? { closed: false } : {}),
      plane,
      projectedRefs: refs,
    } as SketchNode;
  }
  return {
    kind: 'sketch',
    profile: 'polygon',
    points: [[0, 0], [1, 0], [1, 1], [0, 1]],
    plane,
    projectedRefs: refs,
  } as SketchNode;
}

/**
 * Inspect live associative 3D-to-2D projection link health for the active 2D sketch draft.
 * Supports both reopened sketches (`sketch.editNode !== undefined`) and brand-new drafts.
 */
export function inspectActiveSketchProjections(
  doc: StudioDoc,
  sketch: SketchState,
): readonly AssociativeProjectionStatus[] {
  const draftRefs = getSketchProjectedRefs(sketch);
  if (draftRefs.length === 0) return [];
  const hasAnyShapes = Boolean(sketch.shape) || (sketch.done?.length ?? 0) > 0;
  if (!hasAnyShapes) return [];
  if (sketch.editNode !== undefined) {
    const stored = doc.nodes[sketch.editNode];
    if (stored?.kind !== 'sketch') return [];
    const candidateNode: SketchNode = {
      ...stored,
      projectedRefs: reconcileProjectedRefsForSketchNode(draftRefs, stored) ?? draftRefs,
    };
    const candidateDoc: StudioDoc = {
      ...doc,
      nodes: doc.nodes.map((n, idx) => (idx === sketch.editNode ? candidateNode : n)),
    };
    return inspectSketchProjections(candidateDoc, sketch.editNode);
  }
  const probeNode = buildProbeSketchNode(sketch, draftRefs);
  const probeDoc: StudioDoc = {
    ...doc,
    nodes: [...doc.nodes, probeNode],
  };
  return inspectSketchProjections(probeDoc, doc.nodes.length);
}

/** Inspect committed sketch node projection link health (zero-cost fast path when unlinked). */
export function inspectCommittedSketchProjectionHealth(
  doc: StudioDoc,
  sketchIndex: number,
): CommittedSketchProjectionHealth {
  const node = doc.nodes[sketchIndex];
  if (node?.kind !== 'sketch' || !node.projectedRefs?.length) {
    return { total: 0, brokenCount: 0, statuses: [] };
  }
  const statuses = inspectSketchProjections(doc, sketchIndex);
  let brokenCount = 0;
  for (const s of statuses) {
    if (s.status === 'broken') brokenCount += 1;
  }
  return { total: statuses.length, brokenCount, statuses };
}

/**
 * Detach one (`refId`) or all associative projection links from an active 2D sketch draft,
 * baking coordinates via SDK `breakSketchProjectionLink` when editing a committed sketch.
 */
export function breakActiveSketchProjectionLink(
  doc: StudioDoc,
  sketch: SketchState,
  refId?: string,
): { readonly nextSketch: SketchState; readonly nextDoc: StudioDoc } {
  const currentRefs = getSketchProjectedRefs(sketch);
  const remaining = removeProjectedRef(currentRefs, refId);
  const nextSketch = withSketchProjectedRefs(sketch, remaining);
  const nextDoc =
    sketch.editNode !== undefined
      ? breakSketchProjectionLink(doc, sketch.editNode, refId)
      : doc;
  return { nextSketch, nextDoc };
}
