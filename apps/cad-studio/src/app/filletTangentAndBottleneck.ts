import { edgeChain } from '@barocss/cad-model/app/edgeChain';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { isSharpFilletableEdge } from './bodySharpEdges';

export interface FilletEdgeRef {
  readonly body: number;
  readonly edge: number;
}

export interface FilletBottleneckDiagnostic {
  readonly limitingEdge: FilletEdgeRef;
  readonly bottleneckEdges: readonly FilletEdgeRef[];
  readonly maxSafeRadiusMm: number;
  readonly requestedRadiusMm: number;
  readonly edgeName: string;
  readonly segments: readonly [Vec3, Vec3][];
}

const DEFAULT_TANGENT_TOL_DEG = 15;
const MIN_REPORTABLE_RADIUS_MM = 0.05;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function dist3(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Extracts 3D polyline segments for a single edge index on a DisplayMesh,
 * falling back to `[edge.a, edge.b]` when `edgeLines`/`edgeOfSegment` are absent.
 */
export function collectEdgeSegments3D(
  mesh: BodyResult['mesh'] | undefined,
  edgeIndex: number,
): [Vec3, Vec3][] {
  if (!mesh) return [];
  const edge = mesh.edges[edgeIndex];
  if (!edge) return [];
  const out: [Vec3, Vec3][] = [];
  if (
    mesh.edgeLines &&
    mesh.edgeOfSegment &&
    mesh.edgeLines.length % 6 === 0 &&
    mesh.edgeOfSegment.length === mesh.edgeLines.length / 3
  ) {
    for (let v = 0; v < mesh.edgeOfSegment.length; v += 2) {
      if (mesh.edgeOfSegment[v] !== edgeIndex || mesh.edgeOfSegment[v + 1] !== edgeIndex) continue;
      const o = v * 3;
      const a: Vec3 = [mesh.edgeLines[o], mesh.edgeLines[o + 1], mesh.edgeLines[o + 2]];
      const b: Vec3 = [mesh.edgeLines[o + 3], mesh.edgeLines[o + 4], mesh.edgeLines[o + 5]];
      if ([...a, ...b].every(Number.isFinite) && dist3(a, b) > 1e-9) {
        out.push([a, b]);
      }
    }
  }
  if (out.length > 0) return out;
  if ([...edge.a, ...edge.b].every(Number.isFinite) && dist3(edge.a, edge.b) > 1e-9) {
    out.push([[edge.a[0], edge.a[1], edge.a[2]], [edge.b[0], edge.b[1], edge.b[2]]]);
  }
  return out;
}

function edgeGeometricLengthMm(mesh: BodyResult['mesh'], edgeIndex: number): number {
  const edge = mesh.edges[edgeIndex];
  if (!edge) return Infinity;
  if (typeof edge.nativeLength === 'number' && Number.isFinite(edge.nativeLength) && edge.nativeLength > 1e-6) {
    return edge.nativeLength;
  }
  const segs = collectEdgeSegments3D(mesh, edgeIndex);
  if (segs.length > 0) {
    let total = 0;
    for (const [a, b] of segs) total += dist3(a, b);
    if (total > 1e-6) return total;
  }
  const chord = dist3(edge.a, edge.b);
  return chord > 1e-6 ? chord : Infinity;
}

/**
 * Expands a clicked edge on `body` to its G1-continuous tangent edge chain (#1192).
 * Always includes `seedEdgeIndex`; filters propagated edges to sharp/filletable B-Rep edges
 * so cylindrical seam edges are never pulled into the fillet/chamfer selection.
 */
export function expandTangentEdgeChain(
  body: BodyResult | undefined,
  bodyIndex: number,
  seedEdgeIndex: number,
  maxAngleDeg = DEFAULT_TANGENT_TOL_DEG,
): readonly FilletEdgeRef[] {
  const mesh = body?.mesh;
  if (!body || !mesh || !mesh.edges[seedEdgeIndex]) return [];
  let chain: number[];
  try {
    chain = edgeChain(mesh, seedEdgeIndex, maxAngleDeg);
  } catch {
    chain = [seedEdgeIndex];
  }
  const seen = new Set<number>();
  const out: FilletEdgeRef[] = [];
  const ordered = chain.includes(seedEdgeIndex) ? chain : [seedEdgeIndex, ...chain];
  for (const edgeIdx of ordered) {
    if (seen.has(edgeIdx) || !mesh.edges[edgeIdx]) continue;
    if (edgeIdx !== seedEdgeIndex && !isSharpFilletableEdge(body, edgeIdx)) continue;
    seen.add(edgeIdx);
    out.push({ body: bodyIndex, edge: edgeIdx });
  }
  return out.length > 0 ? out : [{ body: bodyIndex, edge: seedEdgeIndex }];
}

function estimateSingleEdgeMaxRadiusMm(mesh: BodyResult['mesh'], edgeIndex: number, singleEdge = false): number {
  const edge = mesh.edges[edgeIndex];
  if (!edge) return Infinity;

  let bound = Infinity;
  const selfLen = edgeGeometricLengthMm(mesh, edgeIndex);
  if (Number.isFinite(selfLen)) {
    // A fillet radius along an edge cannot exceed ~42% of the edge's own extent without collapsing corners.
    bound = Math.min(bound, selfLen * 0.42);
  }

  // Circular rim / hole edge: radius must stay strictly below the circle's radius.
  if (edge.nativeCircle && Number.isFinite(edge.nativeCircle.radius) && edge.nativeCircle.radius > 0) {
    bound = Math.min(bound, edge.nativeCircle.radius * 0.85);
  }

  // Shortest edge sharing either endpoint vertex (fillet setback eats into connected edges).
  const tol = 1e-3 * Math.max(
    1,
    ...(mesh.bounds ? [...mesh.bounds.min.map(Math.abs), ...mesh.bounds.max.map(Math.abs)] : [1]),
  );
  const endpoints: Vec3[] = [
    [edge.a[0], edge.a[1], edge.a[2]],
    [edge.b[0], edge.b[1], edge.b[2]],
  ];
  for (let i = 0; i < mesh.edges.length; i++) {
    if (i === edgeIndex) continue;
    const other = mesh.edges[i];
    if (!other) continue;
    const sharesVertex = endpoints.some(
      pt => dist3(pt, other.a) <= tol || dist3(pt, other.b) <= tol,
    );
    if (!sharesVertex) continue;
    const otherLen = edgeGeometricLengthMm(mesh, i);
    if (Number.isFinite(otherLen)) {
      bound = Math.min(bound, otherLen * (singleEdge ? 0.95 : 0.48));
    }
  }

  // Adjacent face width proxy: distance from edge midpoint to adjacent face centroids.
  const mid: Vec3 = [
    (edge.a[0] + edge.b[0]) * 0.5,
    (edge.a[1] + edge.b[1]) * 0.5,
    (edge.a[2] + edge.b[2]) * 0.5,
  ];
  for (const fi of edge.faces) {
    const face = mesh.faces[fi];
    if (!face?.centroid) continue;
    const dCenter = dist3(mid, face.centroid);
    if (Number.isFinite(dCenter) && dCenter > 1e-4) {
      // Distance from boundary edge to face centroid is ~half the face width; a single edge can
      // consume almost the full face width, whereas multiple edges share opposing faces (#1682).
      bound = Math.min(bound, dCenter * (singleEdge ? 1.9 : 0.9));
    }
  }

  if (mesh.bounds) {
    const minExtent = Math.min(
      Math.abs(mesh.bounds.max[0] - mesh.bounds.min[0]),
      Math.abs(mesh.bounds.max[1] - mesh.bounds.min[1]),
      Math.abs(mesh.bounds.max[2] - mesh.bounds.min[2]),
    );
    if (Number.isFinite(minExtent) && minExtent > 1e-4) {
      bound = Math.min(bound, minExtent * (singleEdge ? 0.95 : 0.48));
    }
  }

  return bound;
}

/**
 * Returns true only when a fillet/chamfer error is a real geometric radius/distance failure
 * (never when a numeric field is transiently empty/invalid mid-typing or when the refusal is a smooth tangent seam).
 */
export function shouldDiagnoseFilletBottleneck(
  error: { readonly title?: string; readonly hint?: string; readonly detail?: string; readonly code?: string } | undefined,
  hasEmptyOrInvalidInput = false,
): boolean {
  if (hasEmptyOrInvalidInput || !error) return false;
  const title = error.title ?? '';
  if (/^Enter a value$/i.test(title) || /^Enter a valid /i.test(title)) return false;
  const code = (error.code ?? '').toUpperCase();
  if (code === 'FILLET_CHAIN' || code === 'TANGENT_FACES' || code === 'VERTEX_BLEND_UNSUPPORTED') return false;
  const combined = `${title} ${error.hint ?? ''} ${error.detail ?? ''}`;
  if (/is empty\.?$/i.test(error.hint ?? '')) return false;
  if (/tangent|smooth|매끄럽게|접선|closed perimeter|닫힌 둘레|open chain|열린 구간/i.test(combined)) return false;
  return true;
}

/**
 * Identifies the limiting bottleneck edge(s) among `selectedEdges` when a fillet or chamfer
 * preview/commit fails due to radius/distance overflow (#1192).
 */
export function diagnoseFilletBottleneck(
  bodies: readonly (BodyResult | undefined)[],
  selectedEdges: readonly FilletEdgeRef[],
  requestedRadiusMm: number,
): FilletBottleneckDiagnostic | null {
  if (!selectedEdges.length || !Number.isFinite(requestedRadiusMm) || requestedRadiusMm <= 0) {
    return null;
  }

  const singleEdge = selectedEdges.length === 1;
  const scored: { ref: FilletEdgeRef; bound: number; name: string; mesh: BodyResult['mesh'] }[] = [];
  for (const ref of selectedEdges) {
    const body = bodies[ref.body];
    const mesh = body?.mesh;
    const edge = mesh?.edges[ref.edge];
    if (!mesh || !edge) continue;
    const bound = estimateSingleEdgeMaxRadiusMm(mesh, ref.edge, singleEdge);
    if (!Number.isFinite(bound) || bound <= 0) continue;
    const name = edge.names?.[0] || `Edge #${ref.edge + 1}`;
    scored.push({ ref, bound, name, mesh });
  }

  if (!scored.length) return null;
  scored.sort((a, b) => a.bound - b.bound);
  const tightest = scored[0];
  const geomSafe = round2(tightest.bound * (singleEdge ? 0.95 : 0.9));
  if (!(geomSafe > 0) || geomSafe >= requestedRadiusMm) return null;
  const maxSafeRadiusMm = Math.max(MIN_REPORTABLE_RADIUS_MM, geomSafe);
  const threshold = tightest.bound * 1.15;
  const bottleneckItems = scored.filter(item => item.bound <= threshold);
  const segments: [Vec3, Vec3][] = [];
  for (const item of bottleneckItems) {
    segments.push(...collectEdgeSegments3D(item.mesh, item.ref.edge));
  }

  return {
    limitingEdge: tightest.ref,
    bottleneckEdges: bottleneckItems.map(item => item.ref),
    maxSafeRadiusMm,
    requestedRadiusMm: round2(requestedRadiusMm),
    edgeName: tightest.name,
    segments,
  };
}
