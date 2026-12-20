import type { Selection } from '@barocss/cad-model/app';
import { featureLabel, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import type { Problem as RefProblem } from '@barocss/cad-model/engine/references';
import { humanizeFaceName } from './humanizeEntityIds';
import { resolveTnpCandidateViewportHit, type TnpReviewQueueItem } from './tnpReviewQueue';

export type TnpGhostTone = 'needs-review' | 'candidate-active' | 'auto-healed';

export type TnpGhostReattachAction =
  | {
      readonly kind: 'tnp-item';
      readonly item: TnpReviewQueueItem;
      readonly candidateRef: string;
    }
  | {
      readonly kind: 'ref-problem';
      readonly problemIndex: number;
      readonly nodeIndex: number;
      readonly candidateRef: string;
    };

export interface TnpGhostViewportTarget {
  readonly id: string;
  readonly nodeIndex: number;
  readonly entityKind: 'face' | 'edge';
  readonly featureLabel: string;
  readonly originalLabel: string;
  readonly candidateRef: string;
  readonly candidateLabel: string;
  readonly tone: TnpGhostTone;
  readonly isPrimary: boolean;
  readonly anchor: Vec3;
  readonly segments: readonly (readonly [Vec3, Vec3])[];
  readonly reattachAction: TnpGhostReattachAction | null;
}

const MAX_GHOST_TARGETS = 6;
const MAX_SEGMENTS_PER_TARGET = 96;

function extractEdgeSegments(mesh: DisplayMesh, edgeIndex: number): (readonly [Vec3, Vec3])[] {
  const edge = mesh.edges[edgeIndex];
  if (!edge) return [];
  const segs: (readonly [Vec3, Vec3])[] = [];
  const segCount = Math.min(
    mesh.edgeOfSegment?.length ?? 0,
    Math.floor((mesh.edgeLines?.length ?? 0) / 6),
  );
  for (let s = 0; s < segCount; s++) {
    if (Math.round(mesh.edgeOfSegment[s]) !== edgeIndex) continue;
    const base = s * 6;
    const a: Vec3 = [mesh.edgeLines[base], mesh.edgeLines[base + 1], mesh.edgeLines[base + 2]];
    const b: Vec3 = [mesh.edgeLines[base + 3], mesh.edgeLines[base + 4], mesh.edgeLines[base + 5]];
    if (a.every(Number.isFinite) && b.every(Number.isFinite)) {
      segs.push([a, b]);
      if (segs.length >= MAX_SEGMENTS_PER_TARGET) break;
    }
  }
  if (segs.length === 0 && edge.a?.every(Number.isFinite) && edge.b?.every(Number.isFinite)) {
    segs.push([
      [edge.a[0], edge.a[1], edge.a[2]],
      [edge.b[0], edge.b[1], edge.b[2]],
    ]);
  }
  return segs;
}

function midpointOfSegments(segments: readonly (readonly [Vec3, Vec3])[], fallback: Vec3): Vec3 {
  if (segments.length === 0) return fallback;
  const mid = segments[Math.floor(segments.length / 2)];
  return [
    (mid[0][0] + mid[1][0]) * 0.5,
    (mid[0][1] + mid[1][1]) * 0.5,
    (mid[0][2] + mid[1][2]) * 0.5,
  ];
}

function resolveGhostGeometry(
  bodies: readonly BodyResult[],
  kind: 'face' | 'edge',
  refName: string,
): { readonly anchor: Vec3; readonly segments: readonly (readonly [Vec3, Vec3])[] } | null {
  for (let bodyIndex = 0; bodyIndex < bodies.length; bodyIndex++) {
    const mesh = bodies[bodyIndex]?.mesh;
    if (!mesh) continue;
    if (kind === 'edge') {
      const edgeIndex = mesh.edges.findIndex(e => e.names?.includes(refName));
      if (edgeIndex < 0) continue;
      const edge = mesh.edges[edgeIndex]!;
      const segments = extractEdgeSegments(mesh, edgeIndex);
      const fallback: Vec3 = [
        (edge.a[0] + edge.b[0]) * 0.5,
        (edge.a[1] + edge.b[1]) * 0.5,
        (edge.a[2] + edge.b[2]) * 0.5,
      ];
      return { anchor: midpointOfSegments(segments, fallback), segments };
    }
    const faceIndex = mesh.faces.findIndex(f => f.name === refName);
    if (faceIndex < 0) continue;
    const face = mesh.faces[faceIndex]!;
    const segments: (readonly [Vec3, Vec3])[] = [];
    for (let eIdx = 0; eIdx < mesh.edges.length; eIdx++) {
      const edge = mesh.edges[eIdx]!;
      if (edge.faces[0] !== faceIndex && edge.faces[1] !== faceIndex) continue;
      for (const seg of extractEdgeSegments(mesh, eIdx)) {
        segments.push(seg);
        if (segments.length >= MAX_SEGMENTS_PER_TARGET) break;
      }
      if (segments.length >= MAX_SEGMENTS_PER_TARGET) break;
    }
    const anchor: Vec3 = face.centroid?.every(Number.isFinite)
      ? [face.centroid[0], face.centroid[1], face.centroid[2]]
      : midpointOfSegments(segments, [0, 0, 0]);
    return { anchor, segments };
  }
  return null;
}

function inferProblemEntityKind(node: ModelNode | undefined, refName: string): 'face' | 'edge' {
  if (node && (node.kind === 'fillet' || node.kind === 'chamfer')) return 'edge';
  if (/\.e\d+$|^e\d+$|edge|\|/i.test(refName)) return 'edge';
  return 'face';
}

export function buildTnpGhostTargets(params: {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly tnpItems: readonly TnpReviewQueueItem[];
  readonly tnpOpen: boolean;
  readonly hoveredCandidate: { readonly itemId: string; readonly candidateRef: string } | null;
  readonly refProblems?: readonly RefProblem[];
}): readonly TnpGhostViewportTarget[] {
  const { doc, bodies, tnpItems, tnpOpen, hoveredCandidate, refProblems = [] } = params;
  if (!bodies.length) return [];

  const out: TnpGhostViewportTarget[] = [];
  const coveredNodes = new Set<number>();

  for (const item of tnpItems) {
    if (out.length >= MAX_GHOST_TARGETS) break;
    const isAutoHealed = item.status === 'auto-healed' && Boolean(item.resolvedRef);
    const isHovered = hoveredCandidate?.itemId === item.id;
    if (isAutoHealed && !tnpOpen && !isHovered) continue;

    const targetRef = isHovered
      ? hoveredCandidate.candidateRef
      : isAutoHealed
        ? item.resolvedRef!
        : item.candidates[0] ?? null;
    if (!targetRef) continue;

    const geom = resolveGhostGeometry(bodies, item.kind, targetRef);
    if (!geom) continue;
    coveredNodes.add(item.node);
    const node = doc.nodes[item.node];
    const featLabel = node ? featureLabel(node, item.node, doc.nodes) : `Feature #${item.node + 1}`;
    const tone: TnpGhostTone = isHovered
      ? 'candidate-active'
      : isAutoHealed
        ? 'auto-healed'
        : 'needs-review';
    const canReattach = !isAutoHealed || (isHovered && targetRef !== item.resolvedRef);

    out.push({
      id: `tnp:${item.id}:${targetRef}`,
      nodeIndex: item.node,
      entityKind: item.kind,
      featureLabel: featLabel,
      originalLabel: humanizeFaceName(item.originalRef),
      candidateRef: targetRef,
      candidateLabel: humanizeFaceName(targetRef),
      tone,
      isPrimary: isHovered || (!hoveredCandidate && out.length === 0),
      anchor: geom.anchor,
      segments: geom.segments,
      reattachAction: canReattach
        ? { kind: 'tnp-item', item, candidateRef: targetRef }
        : null,
    });
  }

  for (const prob of refProblems) {
    if (out.length >= MAX_GHOST_TARGETS) break;
    if (prob.node === null || coveredNodes.has(prob.node) || !prob.candidates.length) continue;
    const candidateRef = prob.candidates[0]!;
    const node = doc.nodes[prob.node];
    const entityKind = inferProblemEntityKind(node, candidateRef);
    const geom = resolveGhostGeometry(bodies, entityKind, candidateRef);
    if (!geom) continue;
    coveredNodes.add(prob.node);
    const featLabel = node ? featureLabel(node, prob.node, doc.nodes) : `Feature #${prob.node + 1}`;
    out.push({
      id: `refprob:${prob.index}:${candidateRef}`,
      nodeIndex: prob.node,
      entityKind,
      featureLabel: featLabel,
      originalLabel: humanizeFaceName(prob.name),
      candidateRef,
      candidateLabel: humanizeFaceName(candidateRef),
      tone: 'needs-review',
      isPrimary: !hoveredCandidate && out.length === 0,
      anchor: geom.anchor,
      segments: geom.segments,
      reattachAction: {
        kind: 'ref-problem',
        problemIndex: prob.index,
        nodeIndex: prob.node,
        candidateRef,
      },
    });
  }

  return out;
}

/**
 * Resolves the active 3D viewport selection highlight for TNP review:
 * prefers an explicit hovered candidate, otherwise auto-highlights the first `needs-review`
 * top candidate while the TNP review popover is open so the user immediately sees the target in 3D.
 */
export function resolveActiveTnpViewportSelection(params: {
  readonly bodies: readonly BodyResult[];
  readonly tnpItems: readonly TnpReviewQueueItem[];
  readonly tnpOpen: boolean;
  readonly hoveredSelection: Selection | null;
}): Selection | null {
  const { bodies, tnpItems, tnpOpen, hoveredSelection } = params;
  if (hoveredSelection) return hoveredSelection;
  if (!tnpOpen || !bodies.length) return null;
  const primaryNeeds = tnpItems.find(
    item => item.status !== 'auto-healed' && item.candidates.length > 0,
  );
  if (!primaryNeeds) return null;
  const hit = resolveTnpCandidateViewportHit(bodies, primaryNeeds.kind, primaryNeeds.candidates[0]!);
  if (!hit) return null;
  return hit.kind === 'face'
    ? { faces: [{ body: hit.body, face: hit.face }], edges: [], bodies: [] }
    : { faces: [], edges: [{ body: hit.body, edge: hit.edge }], bodies: [] };
}
