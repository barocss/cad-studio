import type { Ctx, Selection } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';

export interface SharpEdgeRef {
  readonly body: number;
  readonly edge: number;
}

export interface BodyWideEdgeResolution {
  readonly bodyIndex: number;
  readonly body: BodyResult;
  readonly edges: readonly SharpEdgeRef[];
}

const PLANAR_TANGENT_COS_THRESHOLD = 0.996; // ~5.1 deg
const MIN_SAFE_RADIUS_MM = 0.5;
const MICRO_PART_MIN_RADIUS_MM = 0.2;

function unit3(x: number, y: number, z: number): readonly [number, number, number] | null {
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len <= 1e-9) return null;
  return [x / len, y / len, z / len];
}

type ExtendedExactSurface =
  | NonNullable<BodyResult['mesh']['faces'][number]['exact']>
  | { readonly kind: 'sphere'; readonly c: readonly [number, number, number]; readonly r?: number; readonly out?: 1 | -1 }
  | {
      readonly kind: 'cone';
      readonly apex?: readonly [number, number, number];
      readonly c?: readonly [number, number, number];
      readonly a?: readonly [number, number, number];
      readonly axis?: readonly [number, number, number];
      readonly half?: number;
      readonly halfAngle?: number;
      readonly out?: 1 | -1;
    }
  | {
      readonly kind: 'torus';
      readonly c: readonly [number, number, number];
      readonly a: readonly [number, number, number];
      readonly R: number;
      readonly r?: number;
      readonly out?: 1 | -1;
    };

function analyticFaceNormalAt(
  face: BodyResult['mesh']['faces'][number],
  point: readonly [number, number, number],
): readonly [number, number, number] | null {
  const exact = face.exact as ExtendedExactSurface | undefined;
  if (exact?.kind === 'plane') {
    return unit3(exact.n[0], exact.n[1], exact.n[2]);
  }
  if (exact?.kind === 'cylinder') {
    const { c, a, out = 1 } = exact;
    const dx = point[0] - c[0];
    const dy = point[1] - c[1];
    const dz = point[2] - c[2];
    const proj = dx * a[0] + dy * a[1] + dz * a[2];
    const rx = (dx - proj * a[0]) * out;
    const ry = (dy - proj * a[1]) * out;
    const rz = (dz - proj * a[2]) * out;
    return unit3(rx, ry, rz);
  }
  if (exact?.kind === 'sphere') {
    const { c, out = 1 } = exact;
    return unit3((point[0] - c[0]) * out, (point[1] - c[1]) * out, (point[2] - c[2]) * out);
  }
  if (exact?.kind === 'cone') {
    const apex = exact.apex ?? exact.c;
    const rawAxis = exact.a ?? exact.axis;
    const half = exact.half ?? exact.halfAngle;
    if (apex && rawAxis && typeof half === 'number' && Number.isFinite(half)) {
      const aHat = unit3(rawAxis[0], rawAxis[1], rawAxis[2]);
      if (aHat) {
        const dx = point[0] - apex[0];
        const dy = point[1] - apex[1];
        const dz = point[2] - apex[2];
        const proj = dx * aHat[0] + dy * aHat[1] + dz * aHat[2];
        const rHat = unit3(dx - proj * aHat[0], dy - proj * aHat[1], dz - proj * aHat[2]);
        if (rHat) {
          const out = exact.out ?? 1;
          const sign = proj >= 0 ? 1 : -1;
          const ch = Math.cos(half);
          const sh = Math.sin(half) * sign;
          return unit3(
            (rHat[0] * ch - aHat[0] * sh) * out,
            (rHat[1] * ch - aHat[1] * sh) * out,
            (rHat[2] * ch - aHat[2] * sh) * out,
          );
        }
      }
    }
  }
  if (exact?.kind === 'torus') {
    const { c, a, R, out = 1 } = exact;
    const aHat = unit3(a[0], a[1], a[2]);
    if (aHat && Number.isFinite(R)) {
      const dx = point[0] - c[0];
      const dy = point[1] - c[1];
      const dz = point[2] - c[2];
      const proj = dx * aHat[0] + dy * aHat[1] + dz * aHat[2];
      const rHat = unit3(dx - proj * aHat[0], dy - proj * aHat[1], dz - proj * aHat[2]);
      if (rHat) {
        const qx = c[0] + rHat[0] * R;
        const qy = c[1] + rHat[1] * R;
        const qz = c[2] + rHat[2] * R;
        return unit3((point[0] - qx) * out, (point[1] - qy) * out, (point[2] - qz) * out);
      }
    }
  }
  if (face.kind === 'plane' && face.normal) {
    return unit3(face.normal[0], face.normal[1], face.normal[2]);
  }
  return null;
}

/**
 * Samples a representative point directly on the tessellated edge polyline (`mesh.edgeLines` /
 * `mesh.edgeOfSegment`) rather than the straight chord midpoint `(edge.a + edge.b) * 0.5`.
 * For curved edges (e.g. 180° semicircular or 360° circular torus/fillet seams), the chord midpoint
 * can lie far off the curve in empty space, causing `meshFaceNormalNearPoint` to miss all vertices.
 */
function sampleEdgePolylinePoint(
  mesh: BodyResult['mesh'],
  edgeIndex: number,
  edge: BodyResult['mesh']['edges'][number],
): { readonly point: readonly [number, number, number]; readonly tol: number } {
  const lines = mesh.edgeLines;
  const edgeOf = mesh.edgeOfSegment;
  const edgeSpan = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]);
  if (lines?.length >= 6 && edgeOf?.length > 0) {
    const segCount = Math.floor(lines.length / 6);
    const stride = edgeOf.length === segCount * 2 ? 2 : 1;
    const matching: number[] = [];
    for (let s = 0; s < segCount; s++) {
      const ei = edgeOf[s * stride];
      if (ei === edgeIndex || Math.round(ei) === edgeIndex) {
        matching.push(s);
      }
    }
    if (matching.length >= 2) {
      const segIdx = matching[Math.floor(matching.length / 2)];
      const o = segIdx * 6;
      const p0: readonly [number, number, number] = [lines[o], lines[o + 1], lines[o + 2]];
      const segLen = Math.hypot(lines[o + 3] - p0[0], lines[o + 4] - p0[1], lines[o + 5] - p0[2]);
      return { point: p0, tol: Math.max(0.25, segLen * 0.6) };
    }
    if (matching.length === 1) {
      const o = matching[0] * 6;
      const p0x = lines[o], p0y = lines[o + 1], p0z = lines[o + 2];
      const p1x = lines[o + 3], p1y = lines[o + 4], p1z = lines[o + 5];
      const segLen = Math.hypot(p1x - p0x, p1y - p0y, p1z - p0z);
      return {
        point: [(p0x + p1x) * 0.5, (p0y + p1y) * 0.5, (p0z + p1z) * 0.5],
        tol: Math.max(0.25, segLen * 0.6, edgeSpan * 0.15),
      };
    }
  }
  return {
    point: [
      (edge.a[0] + edge.b[0]) * 0.5,
      (edge.a[1] + edge.b[1]) * 0.5,
      (edge.a[2] + edge.b[2]) * 0.5,
    ],
    tol: Math.max(0.25, edgeSpan * 0.15),
  };
}

function meshFaceNormalNearPoint(
  mesh: BodyResult['mesh'],
  faceIndex: number,
  point: readonly [number, number, number],
  tol: number,
): readonly [number, number, number] | null {
  const { positions, normals, faceOfVertex } = mesh;
  if (!positions?.length || !normals?.length || !faceOfVertex?.length) return null;
  const vertexCount = Math.min(faceOfVertex.length, Math.floor(positions.length / 3), Math.floor(normals.length / 3));
  let sx = 0, sy = 0, sz = 0, hits = 0;
  const tolSq = tol * tol;
  for (let v = 0; v < vertexCount; v++) {
    if (faceOfVertex[v] !== faceIndex) continue;
    const o = v * 3;
    const dx = positions[o] - point[0];
    const dy = positions[o + 1] - point[1];
    const dz = positions[o + 2] - point[2];
    if (dx * dx + dy * dy + dz * dz > tolSq) continue;
    sx += normals[o];
    sy += normals[o + 1];
    sz += normals[o + 2];
    hits++;
  }
  if (hits === 0) return null;
  return unit3(sx, sy, sz);
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function isFilletableSolidBody(body: BodyResult | undefined): body is BodyResult {
  return Boolean(body && body.family !== 'faceted' && !body.band && body.role !== 'infill' && body.mesh.edges.length > 0);
}

/**
 * Returns true when `body.mesh.edges[edgeIndex]` is a sharp/filletable B-Rep edge
 * (excluding cylindrical/revolved seam edges where `faces[0] === faces[1]`, nameless display edges,
 * and smooth G1-tangent seam edges — including fillet-to-plane/cylinder seams — whose face normals
 * at the edge midpoint differ by < ~5°).
 */
export function isSharpFilletableEdge(body: BodyResult, edgeIndex: number): boolean {
  const edge = body.mesh.edges[edgeIndex];
  if (!edge || !edge.names?.length) return false;
  const [f0Idx, f1Idx] = edge.faces;
  // Seam edge on a cylinder/cone/revolved surface shares the exact same face on both sides!
  if (f0Idx === f1Idx) return false;
  const f0 = body.mesh.faces[f0Idx];
  const f1 = body.mesh.faces[f1Idx];
  if (!f0 || !f1) return false;
  const { point: samplePt, tol: meshTol } = sampleEdgePolylinePoint(body.mesh, edgeIndex, edge);
  const n0 = analyticFaceNormalAt(f0, samplePt) ?? meshFaceNormalNearPoint(body.mesh, f0Idx, samplePt, meshTol);
  const n1 = analyticFaceNormalAt(f1, samplePt) ?? meshFaceNormalNearPoint(body.mesh, f1Idx, samplePt, meshTol);
  if (n0 && n1) {
    const dot = n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2];
    if (dot > PLANAR_TANGENT_COS_THRESHOLD) return false;
  }
  return true;
}

/** Collect all sharp/filletable edges of a solid body (e.g. 12 on a Box, 2 circular rims on a Cylinder excluding seam). */
export function collectSharpBodyEdges(body: BodyResult, bodyIndex: number): readonly SharpEdgeRef[] {
  if (!isFilletableSolidBody(body)) return [];
  const out: SharpEdgeRef[] = [];
  for (let i = 0; i < body.mesh.edges.length; i++) {
    if (isSharpFilletableEdge(body, i)) {
      out.push({ body: bodyIndex, edge: i });
    }
  }
  return out;
}

function edgeLengthMm(body: BodyResult, edgeIndex: number): number {
  const edge = body.mesh.edges[edgeIndex];
  if (!edge) return Infinity;
  if (typeof edge.nativeLength === 'number' && Number.isFinite(edge.nativeLength) && edge.nativeLength > 0) {
    return edge.nativeLength;
  }
  const d = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]);
  return d > 1e-4 ? d : Infinity;
}

/**
 * Clamp initial body-wide Fillet radius / Chamfer distance safely against both the shortest targeted
 * edge length (`minEdgeLen * 0.25`) and shortest body bounding extent (`minExtent * 0.25`) so
 * body-wide preview never fails on small boxes or thin brackets (#163).
 */
export function computeSafeBodyEdgeRadius(
  body: BodyResult,
  edgeRefs: readonly SharpEdgeRef[],
  defaultRadiusMm: number,
): number {
  let minEdgeLen = Infinity;
  for (const ref of edgeRefs) {
    const len = edgeLengthMm(body, ref.edge);
    if (len < minEdgeLen) minEdgeLen = len;
  }
  const b = body.mesh.bounds;
  const minExtent = b
    ? Math.min(
        Math.abs(b.max[0] - b.min[0]),
        Math.abs(b.max[1] - b.min[1]),
        Math.abs(b.max[2] - b.min[2]),
      )
    : Infinity;

  const limit = Math.min(
    Number.isFinite(minEdgeLen) ? minEdgeLen * 0.25 : defaultRadiusMm,
    Number.isFinite(minExtent) && minExtent > 0 ? minExtent * 0.25 : defaultRadiusMm,
  );
  const floor = limit >= MIN_SAFE_RADIUS_MM ? MIN_SAFE_RADIUS_MM : MICRO_PART_MIN_RADIUS_MM;
  const clamped = Math.max(floor, Math.min(defaultRadiusMm, round2(limit)));
  return round2(clamped);
}

/**
 * Resolve single-body selection into all sharp/filletable edges of that body (#163)
 * when no individual edges or faces are currently selected.
 */
export function resolveBodyWideEdgeSelection(ctx: Pick<Ctx, 'bodies' | 'selection'>): BodyWideEdgeResolution | null {
  const { selection, bodies } = ctx;
  if (selection.edges.length > 0 || selection.faces.length > 0) return null;
  if (selection.bodies.length !== 1) return null;
  const bodyIndex = selection.bodies[0];
  const body = bodies[bodyIndex];
  if (!isFilletableSolidBody(body)) return null;
  const edges = collectSharpBodyEdges(body, bodyIndex);
  if (edges.length === 0) return null;
  return { bodyIndex, body, edges };
}

/** Determine the active target body index for HUD "All edges" expansion. */
export function resolveActiveTargetBodyIndex(
  bodies: readonly BodyResult[],
  selection: Selection,
): number | null {
  const fromEdge = selection.edges[0]?.body;
  if (fromEdge !== undefined && isFilletableSolidBody(bodies[fromEdge])) return fromEdge;
  const fromFace = selection.faces[0]?.body;
  if (fromFace !== undefined && isFilletableSolidBody(bodies[fromFace])) return fromFace;
  if (selection.bodies.length === 1 && isFilletableSolidBody(bodies[selection.bodies[0]])) {
    return selection.bodies[0];
  }
  if (bodies.length === 1 && isFilletableSolidBody(bodies[0])) return 0;
  return null;
}
