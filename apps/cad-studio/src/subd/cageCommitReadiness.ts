import type { StudioLocale } from '../i18n/studioI18n';
import { designDomainT } from '../i18n/designDomainErrorsI18n';

/** Exact evaluation evidence belongs to one immutable session and document pair. */
export type CageBuildReceipt<S extends object, D extends object> = {
  readonly session: S;
  readonly doc: D;
  readonly status: 'pending' | 'success' | 'error';
  readonly reason?: string;
};

interface CageLike {
  readonly positions: readonly number[];
  readonly faces: readonly (readonly number[])[];
}

interface TriRec {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

const INTERSECT_EPS = 1e-6;

function segmentIntersectsTriangleInterior(
  p0x: number, p0y: number, p0z: number,
  p1x: number, p1y: number, p1z: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): boolean {
  const dx = p1x - p0x, dy = p1y - p0y, dz = p1z - p0z;
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const hx = dy * e2z - dz * e2y;
  const hy = dz * e2x - dx * e2z;
  const hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-12) return false;
  const invDet = 1 / det;
  const sx = p0x - ax, sy = p0y - ay, sz = p0z - az;
  const u = (sx * hx + sy * hy + sz * hz) * invDet;
  if (u < -INTERSECT_EPS || u > 1 + INTERSECT_EPS) return false;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < -INTERSECT_EPS || u + v > 1 + INTERSECT_EPS) return false;
  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > INTERSECT_EPS && t < 1 - INTERSECT_EPS;
}

/**
 * Counts non-adjacent triangle pairs in a SubD control cage whose edges strictly pierce
 * another face's interior (e.g. dragging a top vertex to Z = -30 mm through the bottom face, #1399).
 */
export function detectCageSelfIntersections(cage: CageLike): number {
  const pos = cage.positions;
  const nv = Math.floor(pos.length / 3);
  if (nv < 4 || cage.faces.length < 2) return 0;
  const tris: TriRec[] = [];
  for (const face of cage.faces) {
    if (!face || face.length < 3) continue;
    const v0 = face[0];
    if (v0 < 0 || v0 >= nv) continue;
    for (let i = 1; i + 1 < face.length; i++) {
      const v1 = face[i], v2 = face[i + 1];
      if (v1 < 0 || v1 >= nv || v2 < 0 || v2 >= nv) continue;
      const x0 = pos[3 * v0], y0 = pos[3 * v0 + 1], z0 = pos[3 * v0 + 2];
      const x1 = pos[3 * v1], y1 = pos[3 * v1 + 1], z1 = pos[3 * v1 + 2];
      const x2 = pos[3 * v2], y2 = pos[3 * v2 + 1], z2 = pos[3 * v2 + 2];
      tris.push({
        a: v0, b: v1, c: v2,
        minX: Math.min(x0, x1, x2), minY: Math.min(y0, y1, y2), minZ: Math.min(z0, z1, z2),
        maxX: Math.max(x0, x1, x2), maxY: Math.max(y0, y1, y2), maxZ: Math.max(z0, z1, z2),
      });
    }
  }
  // Guard against extreme subdivided cages (> 2500 tris) to keep interactive edits instantaneous.
  if (tris.length > 2500) return 0;
  let crossings = 0;
  for (let i = 0; i < tris.length; i++) {
    const t1 = tris[i];
    for (let j = i + 1; j < tris.length; j++) {
      const t2 = tris[j];
      // Skip adjacent triangles sharing any vertex.
      if (
        t1.a === t2.a || t1.a === t2.b || t1.a === t2.c
        || t1.b === t2.a || t1.b === t2.b || t1.b === t2.c
        || t1.c === t2.a || t1.c === t2.b || t1.c === t2.c
      ) continue;
      // Fast AABB rejection.
      if (
        t1.maxX < t2.minX - INTERSECT_EPS || t2.maxX < t1.minX - INTERSECT_EPS
        || t1.maxY < t2.minY - INTERSECT_EPS || t2.maxY < t1.minY - INTERSECT_EPS
        || t1.maxZ < t2.minZ - INTERSECT_EPS || t2.maxZ < t1.minZ - INTERSECT_EPS
      ) continue;
      const a1x = pos[3 * t1.a], a1y = pos[3 * t1.a + 1], a1z = pos[3 * t1.a + 2];
      const b1x = pos[3 * t1.b], b1y = pos[3 * t1.b + 1], b1z = pos[3 * t1.b + 2];
      const c1x = pos[3 * t1.c], c1y = pos[3 * t1.c + 1], c1z = pos[3 * t1.c + 2];
      const a2x = pos[3 * t2.a], a2y = pos[3 * t2.a + 1], a2z = pos[3 * t2.a + 2];
      const b2x = pos[3 * t2.b], b2y = pos[3 * t2.b + 1], b2z = pos[3 * t2.b + 2];
      const c2x = pos[3 * t2.c], c2y = pos[3 * t2.c + 1], c2z = pos[3 * t2.c + 2];
      if (
        segmentIntersectsTriangleInterior(a1x, a1y, a1z, b1x, b1y, b1z, a2x, a2y, a2z, b2x, b2y, b2z, c2x, c2y, c2z)
        || segmentIntersectsTriangleInterior(b1x, b1y, b1z, c1x, c1y, c1z, a2x, a2y, a2z, b2x, b2y, b2z, c2x, c2y, c2z)
        || segmentIntersectsTriangleInterior(c1x, c1y, c1z, a1x, a1y, a1z, a2x, a2y, a2z, b2x, b2y, b2z, c2x, c2y, c2z)
        || segmentIntersectsTriangleInterior(a2x, a2y, a2z, b2x, b2y, b2z, a1x, a1y, a1z, b1x, b1y, b1z, c1x, c1y, c1z)
        || segmentIntersectsTriangleInterior(b2x, b2y, b2z, c2x, c2y, c2z, a1x, a1y, a1z, b1x, b1y, b1z, c1x, c1y, c1z)
        || segmentIntersectsTriangleInterior(c2x, c2y, c2z, a2x, a2y, a2z, a1x, a1y, a1z, b1x, b1y, b1z, c1x, c1y, c1z)
      ) {
        crossings++;
      }
    }
  }
  return crossings;
}

/** Commit gate only: native topology/evaluation checks remain with their existing owners. */
export function cageDoneReadiness<S extends object, D extends object>(
  session: S | null,
  doc: D,
  dragging: boolean,
  receipt: CageBuildReceipt<S, D> | null,
  locale: StudioLocale = 'en',
): { ok: boolean; reason: string } {
  if (!session) return { ok: false, reason: designDomainT(locale, 'cage.readiness.notEditing') };
  if (dragging) return { ok: false, reason: designDomainT(locale, 'cage.readiness.gizmoDragging') };
  if (!receipt || receipt.session !== session || receipt.doc !== doc || receipt.status === 'pending') {
    return { ok: false, reason: designDomainT(locale, 'cage.readiness.pendingEval') };
  }
  if (receipt.status === 'error') {
    return receipt.reason
      ? { ok: false, reason: receipt.reason }
      : { ok: false, reason: designDomainT(locale, 'cage.readiness.evalErrorFallback') };
  }
  return { ok: true, reason: designDomainT(locale, 'cage.readiness.ready') };
}
