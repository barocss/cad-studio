import type { Vec3 } from '@barocss/cad-model/engine';
import type { OrbitCamera } from '../camera';
import { isBodyIsolatedOut, type SectionClip, type ViewState } from '../viewportSceneShared';
import {
  isBodyVisible,
  isPointClippedBySection,
  matrixOfBody,
  sub,
  unit,
  type CpuInstancePoseState,
  type DirectCurve,
  type DrawBody,
} from './cpuCurvatureAndSection';

export interface CpuRayHit {
  d: DrawBody;
  face: number;
  dist: number;
  point: Vec3;
}

/** Fast slab test against a padded world AABB (handles 0-thickness planar open surfaces cleanly, #479). */
export function rayHitsAabb(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
  maxDist: number,
): boolean {
  const pad = 1e-3;
  const loX = minX - pad, hiX = maxX + pad;
  const loY = minY - pad, hiY = maxY + pad;
  const loZ = minZ - pad, hiZ = maxZ + pad;
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-12) {
    if (ox < loX || ox > hiX) return false;
  } else {
    const inv = 1 / dx;
    let t0 = (loX - ox) * inv, t1 = (hiX - ox) * inv;
    if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < loY || oy > hiY) return false;
  } else {
    const inv = 1 / dy;
    let t0 = (loY - oy) * inv, t1 = (hiY - oy) * inv;
    if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }
  if (Math.abs(dz) < 1e-12) {
    if (oz < loZ || oz > hiZ) return false;
  } else {
    const inv = 1 / dz;
    let t0 = (loZ - oz) * inv, t1 = (hiZ - oz) * inv;
    if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }
  return tMax >= 0;
}

export function pickDirectCurve(
  directCurves: readonly DirectCurve[],
  x: number,
  y: number,
  cssW: number,
  cssH: number,
  cam: OrbitCamera,
): string | null {
  if (directCurves.length === 0) return null;
  let bestId: string | null = null;
  let bestD2 = 64; // 8px tolerance
  for (const curve of directCurves) {
    if (curve.preview) continue;
    const seg = curve.segments;
    for (let s = 0; s + 5 < seg.length; s += 6) {
      const a = cam.project([seg[s], seg[s + 1], seg[s + 2]], cssW, cssH);
      const b = cam.project([seg[s + 3], seg[s + 4], seg[s + 5]], cssW, cssH);
      if (!Number.isFinite(a[0]) || !Number.isFinite(b[0]) || a[2] <= 0 || b[2] <= 0) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
      const px = a[0] + t * dx - x, py = a[1] + t * dy - y;
      const d2 = px * px + py * py;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = curve.id;
      }
    }
  }
  return bestId;
}

export function rayHitBodies(
  drawBodies: readonly DrawBody[],
  instancePose: CpuInstancePoseState,
  clip: SectionClip | null,
  x: number,
  y: number,
  cssW: number,
  cssH: number,
  camera: OrbitCamera,
  view: ViewState,
  instancesOnly: boolean,
): CpuRayHit | null {
  camera.aspect = cssW / cssH;
  const { origin, dir } = camera.ray((x / cssW) * 2 - 1, 1 - (y / cssH) * 2);
  const ox = origin[0], oy = origin[1], oz = origin[2];
  const dx = dir[0], dy = dir[1], dz = dir[2];
  let bestD: DrawBody | null = null;
  let bestFace = 0;
  let bestDist = Infinity;
  for (const d of drawBodies) {
    if (instancesOnly !== (d.index < 0)) continue;
    if (!isBodyVisible(d, view)) continue;
    if (d.index >= 0 && (view.ghostBodies.has(d.index) || isBodyIsolatedOut(view, d.index))) continue;
    const mesh = d.body.mesh;
    const m = matrixOfBody(d, view, instancePose);
    const o = d.index >= 0 ? view.offsets.get(d.index) : undefined;
    const offX = o ? o[0] : 0, offY = o ? o[1] : 0, offZ = o ? o[2] : 0;

    // O(1) world-AABB pre-cull skips entire high-tessellation bodies missed by the ray (#479).
    const bMin = mesh.bounds.min, bMax = mesh.bounds.max;
    let minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number;
    if (!m) {
      minX = bMin[0] + offX; minY = bMin[1] + offY; minZ = bMin[2] + offZ;
      maxX = bMax[0] + offX; maxY = bMax[1] + offY; maxZ = bMax[2] + offZ;
    } else {
      minX = Infinity; minY = Infinity; minZ = Infinity;
      maxX = -Infinity; maxY = -Infinity; maxZ = -Infinity;
      const xs = [bMin[0], bMax[0]], ys = [bMin[1], bMax[1]], zs = [bMin[2], bMax[2]];
      for (let ix = 0; ix < 2; ix++) {
        for (let iy = 0; iy < 2; iy++) {
          for (let iz = 0; iz < 2; iz++) {
            const cx = xs[ix], cy = ys[iy], cz = zs[iz];
            const wx = m[0] * cx + m[4] * cy + m[8] * cz + m[12] + offX;
            const wy = m[1] * cx + m[5] * cy + m[9] * cz + m[13] + offY;
            const wz = m[2] * cx + m[6] * cy + m[10] * cz + m[14] + offZ;
            if (wx < minX) minX = wx;
            if (wy < minY) minY = wy;
            if (wz < minZ) minZ = wz;
            if (wx > maxX) maxX = wx;
            if (wy > maxY) maxY = wy;
            if (wz > maxZ) maxZ = wz;
          }
        }
      }
    }
    if (!rayHitsAabb(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ, bestDist)) continue;

    const pos = mesh.positions, idx = mesh.indices, faceOf = mesh.faceOfVertex;
    const m0 = m ? m[0] : 0, m1 = m ? m[1] : 0, m2 = m ? m[2] : 0;
    const m4 = m ? m[4] : 0, m5 = m ? m[5] : 0, m6 = m ? m[6] : 0;
    const m8 = m ? m[8] : 0, m9 = m ? m[9] : 0, m10 = m ? m[10] : 0;
    const m12 = m ? m[12] : 0, m13 = m ? m[13] : 0, m14 = m ? m[14] : 0;

    // Zero-allocation scalar Möller–Trumbore intersection (#479).
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      const p0 = i0 * 3, p1 = i1 * 3, p2 = i2 * 3;
      let ax: number, ay: number, az: number;
      let bx: number, by: number, bz: number;
      let cx: number, cy: number, cz: number;
      if (!m) {
        ax = pos[p0] + offX; ay = pos[p0 + 1] + offY; az = pos[p0 + 2] + offZ;
        bx = pos[p1] + offX; by = pos[p1 + 1] + offY; bz = pos[p1 + 2] + offZ;
        cx = pos[p2] + offX; cy = pos[p2 + 1] + offY; cz = pos[p2 + 2] + offZ;
      } else {
        const x0 = pos[p0], y0 = pos[p0 + 1], z0 = pos[p0 + 2];
        ax = m0 * x0 + m4 * y0 + m8 * z0 + m12 + offX;
        ay = m1 * x0 + m5 * y0 + m9 * z0 + m13 + offY;
        az = m2 * x0 + m6 * y0 + m10 * z0 + m14 + offZ;
        const x1 = pos[p1], y1 = pos[p1 + 1], z1 = pos[p1 + 2];
        bx = m0 * x1 + m4 * y1 + m8 * z1 + m12 + offX;
        by = m1 * x1 + m5 * y1 + m9 * z1 + m13 + offY;
        bz = m2 * x1 + m6 * y1 + m10 * z1 + m14 + offZ;
        const x2 = pos[p2], y2 = pos[p2 + 1], z2 = pos[p2 + 2];
        cx = m0 * x2 + m4 * y2 + m8 * z2 + m12 + offX;
        cy = m1 * x2 + m5 * y2 + m9 * z2 + m13 + offY;
        cz = m2 * x2 + m6 * y2 + m10 * z2 + m14 + offZ;
      }
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const px = dy * e2z - dz * e2y;
      const py = dz * e2x - dx * e2z;
      const pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      // Closed solids wind triangles CCW outward (det > 0 faces the camera). Back-face cull
      // opposite interior cavity walls on closed solids so picking a shell exterior never hits
      // the far inner wall (#1698). Keep two-sided picking for open sheets and clipped sections.
      const isSheet = d.body.topology?.kind === 'sheet' || (d.body.topology?.openShells ?? 0) > 0;
      if (!isSheet && !clip ? det <= 1e-12 : (det > -1e-12 && det < 1e-12)) continue;
      const inv = 1 / det;
      const tvx = ox - ax, tvy = oy - ay, tvz = oz - az;
      const u = (tvx * px + tvy * py + tvz * pz) * inv;
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      const qx = tvy * e1z - tvz * e1y;
      const qy = tvz * e1x - tvx * e1z;
      const qz = tvx * e1y - tvy * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < -1e-9 || u + v > 1 + 1e-9) continue;
      const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (dist <= 0 || dist >= bestDist) continue;
      if (clip && isPointClippedBySection(clip, ox + dx * dist, oy + dy * dist, oz + dz * dist, instancesOnly, d.instanceId)) {
        continue;
      }
      bestD = d;
      bestFace = Math.round(faceOf[i0] ?? 0);
      bestDist = dist;
    }
  }
  if (!bestD) return null;
  return {
    d: bestD,
    face: bestFace,
    dist: bestDist,
    point: [ox + dx * bestDist, oy + dy * bestDist, oz + dz * bestDist],
  };
}

export function pickEdgeInBodies(
  drawBodies: readonly DrawBody[],
  instancePose: CpuInstancePoseState,
  clip: SectionClip | null,
  x: number,
  y: number,
  cssW: number,
  cssH: number,
  camera: OrbitCamera,
  view: ViewState,
  radius: number,
  instancesOnly: boolean,
  occlude = false,
): { d: DrawBody; edge: number; dist: number } | null {
  camera.aspect = cssW / cssH;
  const eye = camera.eye();
  const forward = unit(sub(camera.target, eye));
  const eyeX = eye[0], eyeY = eye[1], eyeZ = eye[2];
  const fwdX = forward[0], fwdY = forward[1], fwdZ = forward[2];

  // Deduplicate candidate segments per (body, edge) BEFORE occlusion raycasts so high-tessellation
  // curved/filleted edges run at most 1 analytic raycast per edge candidate instead of per segment (#479).
  type Candidate = { d: DrawBody; edge: number; dist: number; depth: number; px: number; py: number };
  const candidates = new Map<string, Candidate>();
  const r2 = radius * radius;
  const tmpA: Vec3 = [0, 0, 0];
  const tmpB: Vec3 = [0, 0, 0];

  for (const d of drawBodies) {
    if (instancesOnly !== (d.index < 0)) continue;
    if (!isBodyVisible(d, view)) continue;
    if (d.index >= 0 && (view.ghostBodies.has(d.index) || isBodyIsolatedOut(view, d.index))) continue;
    const mesh = d.body.mesh;
    const lines = mesh.edgeLines, edgeOf = mesh.edgeOfSegment;
    const segCount = Math.floor(lines.length / 6);
    const edgeStride = edgeOf.length === segCount * 2 ? 2 : 1;
    const m = matrixOfBody(d, view, instancePose);
    const o = d.index >= 0 ? view.offsets.get(d.index) : undefined;
    const offX = o ? o[0] : 0, offY = o ? o[1] : 0, offZ = o ? o[2] : 0;
    const bodyPrefix = d.index >= 0 ? `${d.index}:` : `i:${d.instanceId ?? ''}:${d.instanceBody ?? 0}:`;

    for (let s = 0; s + 5 < lines.length; s += 6) {
      let ax = lines[s], ay = lines[s + 1], az = lines[s + 2];
      let bx = lines[s + 3], by = lines[s + 4], bz = lines[s + 5];
      if (m) {
        const nax = m[0] * ax + m[4] * ay + m[8] * az + m[12];
        const nay = m[1] * ax + m[5] * ay + m[9] * az + m[13];
        const naz = m[2] * ax + m[6] * ay + m[10] * az + m[14];
        ax = nax; ay = nay; az = naz;
        const nbx = m[0] * bx + m[4] * by + m[8] * bz + m[12];
        const nby = m[1] * bx + m[5] * by + m[9] * bz + m[13];
        const nbz = m[2] * bx + m[6] * by + m[10] * bz + m[14];
        bx = nbx; by = nby; bz = nbz;
      }
      ax += offX; ay += offY; az += offZ;
      bx += offX; by += offY; bz += offZ;
      if (clip && isPointClippedBySection(clip, (ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5, instancesOnly, d.instanceId)) {
        continue;
      }

      const za = (ax - eyeX) * fwdX + (ay - eyeY) * fwdY + (az - eyeZ) * fwdZ;
      const zb = (bx - eyeX) * fwdX + (by - eyeY) * fwdY + (bz - eyeZ) * fwdZ;
      if (!camera.ortho && (za <= 0 || zb <= 0)) continue;
      tmpA[0] = ax; tmpA[1] = ay; tmpA[2] = az;
      tmpB[0] = bx; tmpB[1] = by; tmpB[2] = bz;
      const a = camera.project(tmpA, cssW, cssH), b = camera.project(tmpB, cssW, cssH);
      const abx = b[0] - a[0], aby = b[1] - a[1];
      const len2 = abx * abx + aby * aby;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby) / len2)) : 0;
      const px = a[0] + abx * t;
      const py = a[1] + aby * t;
      const ddx = x - px, ddy = y - py;
      const dist2 = ddx * ddx + ddy * ddy;
      if (dist2 > r2) continue;
      const dist = Math.sqrt(dist2);
      // Perspective-correct depth interpolation along screen-space t (#496):
      // linear `za + (zb - za) * t` strictly overestimates depth on oblique edges
      // (Jensen's inequality), causing visible front/boundary edges to self-occlude.
      const depth = camera.ortho
        ? za + (zb - za) * t
        : (za * zb) / ((1 - t) * zb + t * za);
      const edgeIdx = Math.round(edgeOf[(s / 6) * edgeStride]);
      const key = `${bodyPrefix}${edgeIdx}`;
      const prev = candidates.get(key);
      if (!prev || dist < prev.dist - 0.5 || (dist <= prev.dist + 0.5 && depth < prev.depth)) {
        candidates.set(key, { d, edge: edgeIdx, dist, depth, px, py });
      }
    }
  }

  if (candidates.size === 0) return null;
  const ordered = [...candidates.values()].sort((a, b) => {
    if (Math.abs(a.dist - b.dist) > 1) return a.dist - b.dist;
    return a.depth - b.depth;
  });

  if (!occlude) {
    const top = ordered[0];
    return { d: top.d, edge: top.edge, dist: top.dist };
  }

  for (const c of ordered) {
    const tol = Math.max(0.25, c.depth * 0.01);
    // Confirm occlusion analytically via exact CPU raycast so hidden rear edges behind
    // solid faces never steal picks while visible front/silhouette/boundary edges stay crisp (#411, #496).
    const hit = rayHitBodies(drawBodies, instancePose, clip, c.px, c.py, cssW, cssH, camera, view, instancesOnly);
    if (hit) {
      const edgeFaces = c.d.body.mesh.edges[c.edge]?.faces;
      const hitOwnEdgeFace = hit.d === c.d && edgeFaces !== undefined
        && (hit.face === edgeFaces[0] || hit.face === edgeFaces[1]);
      if (!hitOwnEdgeFace) {
        const hitDepth = (hit.point[0] - eyeX) * fwdX + (hit.point[1] - eyeY) * fwdY + (hit.point[2] - eyeZ) * fwdZ;
        if (c.depth > hitDepth + tol) continue;
      }
    }
    return { d: c.d, edge: c.edge, dist: c.dist };
  }
  return null;
}
