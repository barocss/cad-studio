import { tessellateBrep } from '@barocss/cad';
import type { Brep, BrepFace } from '@barocss/cad';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { cachedSnapshotOf } from '../ui/cachedDocSnapshot';

export interface CamDocBounds {
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
  readonly widthMM: number;
  readonly lengthMM: number;
  readonly heightMM: number;
}

export interface CamDocHoleFeature {
  readonly id: string;
  /** World X center (mm). */
  readonly x: number;
  /** World Y center (mm). */
  readonly y: number;
  /** X center relative to solid minX (mm). */
  readonly relX: number;
  /** Y center relative to solid minY (mm). */
  readonly relY: number;
  readonly diameterMM: number;
  readonly topZMM: number;
  readonly bottomZMM: number;
  readonly depthMM: number;
}

export interface CamDocFeaturesResult {
  readonly hasSolid: boolean;
  readonly bounds: CamDocBounds | null;
  readonly holes: readonly CamDocHoleFeature[];
  /**
   * Samples the top surface height `z` (in `[0, bounds.heightMM]`, where `0` is `minZ`
   * and `bounds.heightMM` is `maxZ`) at `(relX, relY)` in `[0, bounds.widthMM] × [0, bounds.lengthMM]`.
   */
  readonly sampleSurfaceZ: ((relX: number, relY: number) => number) | null;
}

function collectFaceVertexPoints(brep: Brep, face: BrepFace): readonly (readonly [number, number, number])[] {
  const loopMap = new Map(brep.loops.map((l) => [l.id, l]));
  const coedgeMap = new Map(brep.coedges.map((c) => [c.id, c]));
  const edgeMap = new Map(brep.edges.map((e) => [e.id, e]));
  const vertexMap = new Map(brep.vertices.map((v) => [v.id, v]));

  const pts: [number, number, number][] = [];
  const seen = new Set<string>();
  for (const loopId of face.loops) {
    const loop = loopMap.get(loopId);
    if (!loop) continue;
    for (const ceId of loop.coedges) {
      const ce = coedgeMap.get(ceId);
      if (!ce) continue;
      const edge = edgeMap.get(ce.edge);
      if (!edge) continue;
      for (const vid of edge.vertices) {
        if (seen.has(vid)) continue;
        seen.add(vid);
        const v = vertexMap.get(vid);
        if (v && Number.isFinite(v.point[0]) && Number.isFinite(v.point[1]) && Number.isFinite(v.point[2])) {
          pts.push([v.point[0], v.point[1], v.point[2]]);
        }
      }
    }
  }
  return pts;
}

function extractBoresFromBrep(
  brep: Brep,
  minX: number,
  minY: number,
  minZ: number,
  maxZ: number,
): CamDocHoleFeature[] {
  const raw: {
    x: number;
    y: number;
    diameterMM: number;
    topZMM: number;
    bottomZMM: number;
  }[] = [];

  for (const face of brep.faces) {
    const analytic = face.analytic;
    if (analytic && analytic.kind === 'cylinder' && analytic.outward !== 1) {
      // Only consider vertical Z-axis bores for 3-axis vertical milling/drilling
      if (Math.abs(analytic.axis[2]) < 0.85) continue;
      const dia = analytic.radius * 2;
      if (!Number.isFinite(dia) || dia < 0.5 || dia > 200) continue;

      const pts = collectFaceVertexPoints(brep, face);
      let faceMinZ = Infinity;
      let faceMaxZ = -Infinity;
      for (const p of pts) {
        if (p[2] < faceMinZ) faceMinZ = p[2];
        if (p[2] > faceMaxZ) faceMaxZ = p[2];
      }
      const topZMM = Number.isFinite(faceMaxZ) ? faceMaxZ : maxZ;
      const bottomZMM = Number.isFinite(faceMinZ) ? faceMinZ : minZ;
      raw.push({
        x: analytic.origin[0],
        y: analytic.origin[1],
        diameterMM: dia,
        topZMM,
        bottomZMM,
      });
    }
  }

  // Fallback: inspect inner loops on top horizontal planar faces if no analytic cylinder bore matched
  const loopMap = new Map(brep.loops.map((l) => [l.id, l]));
  const coedgeMap = new Map(brep.coedges.map((c) => [c.id, c]));
  const edgeMap = new Map(brep.edges.map((e) => [e.id, e]));
  const vertexMap = new Map(brep.vertices.map((v) => [v.id, v]));

  for (const face of brep.faces) {
    if (face.analytic?.kind === 'plane' && Math.abs(face.analytic.normal[2]) < 0.85) continue;
    for (const loopId of face.loops) {
      const loop = loopMap.get(loopId);
      if (!loop || loop.kind !== 'inner') continue;
      const pts: [number, number, number][] = [];
      const seenVerts = new Set<string>();
      for (const ceId of loop.coedges) {
        const ce = coedgeMap.get(ceId);
        if (!ce) continue;
        const edge = edgeMap.get(ce.edge);
        if (!edge) continue;
        for (const vid of edge.vertices) {
          if (seenVerts.has(vid)) continue;
          seenVerts.add(vid);
          const v = vertexMap.get(vid);
          if (v && Number.isFinite(v.point[0]) && Number.isFinite(v.point[1]) && Number.isFinite(v.point[2])) {
            pts.push([v.point[0], v.point[1], v.point[2]]);
          }
        }
      }
      if (pts.length < 2) continue;
      let lpMinX = Infinity;
      let lpMaxX = -Infinity;
      let lpMinY = Infinity;
      let lpMaxY = -Infinity;
      let lpMaxZ = -Infinity;
      for (const p of pts) {
        if (p[0] < lpMinX) lpMinX = p[0];
        if (p[0] > lpMaxX) lpMaxX = p[0];
        if (p[1] < lpMinY) lpMinY = p[1];
        if (p[1] > lpMaxY) lpMaxY = p[1];
        if (p[2] > lpMaxZ) lpMaxZ = p[2];
      }
      const cx = (lpMinX + lpMaxX) * 0.5;
      const cy = (lpMinY + lpMaxY) * 0.5;
      const cz = lpMaxZ;
      // Only consider loops near the top face or any horizontal plane
      if (cz < minZ - 1e-3) continue;
      let maxR = 0;
      for (const p of pts) {
        const r = Math.hypot(p[0] - cx, p[1] - cy);
        if (r > maxR) maxR = r;
      }
      const dia = maxR * 2;
      if (!Number.isFinite(dia) || dia < 0.5 || dia > 200) continue;
      raw.push({
        x: cx,
        y: cy,
        diameterMM: dia,
        topZMM: cz,
        bottomZMM: minZ,
      });
    }
  }

  // Deduplicate coaxial / split cylindrical bore faces by XY center (within 0.5 mm)
  const merged: CamDocHoleFeature[] = [];
  for (const item of raw) {
    const existingIdx = merged.findIndex(
      (h) => Math.hypot(h.x - item.x, h.y - item.y) <= 0.5,
    );
    if (existingIdx >= 0) {
      const prev = merged[existingIdx];
      const topZMM = Math.max(prev.topZMM, item.topZMM);
      const bottomZMM = Math.min(prev.bottomZMM, item.bottomZMM);
      const depthMM = Math.max(1, topZMM - bottomZMM);
      merged[existingIdx] = {
        ...prev,
        diameterMM: Math.max(prev.diameterMM, item.diameterMM),
        topZMM,
        bottomZMM,
        depthMM,
      };
    } else {
      const depthMM = Math.max(1, item.topZMM - item.bottomZMM);
      merged.push({
        id: `hole-${merged.length + 1}`,
        x: +item.x.toFixed(3),
        y: +item.y.toFixed(3),
        relX: +(item.x - minX).toFixed(3),
        relY: +(item.y - minY).toFixed(3),
        diameterMM: +item.diameterMM.toFixed(2),
        topZMM: +item.topZMM.toFixed(3),
        bottomZMM: +item.bottomZMM.toFixed(3),
        depthMM: +depthMM.toFixed(2),
      });
    }
  }

  return merged;
}

function buildTriangleHeightfield(
  meshes: readonly { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }[],
  bounds: CamDocBounds,
): (relX: number, relY: number) => number {
  const nx = 44;
  const ny = 32;
  const grid = new Float64Array(nx * ny).fill(0);
  const dx = bounds.widthMM / (nx - 1);
  const dy = bounds.lengthMM / (ny - 1);

  for (const mesh of meshes) {
    const pos = mesh.positions;
    const idx = mesh.indices;
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const i0 = idx[t] * 3;
      const i1 = idx[t + 1] * 3;
      const i2 = idx[t + 2] * 3;
      const x0 = pos[i0] - bounds.minX;
      const y0 = pos[i0 + 1] - bounds.minY;
      const z0 = pos[i0 + 2] - bounds.minZ;
      const x1 = pos[i1] - bounds.minX;
      const y1 = pos[i1 + 1] - bounds.minY;
      const z1 = pos[i1 + 2] - bounds.minZ;
      const x2 = pos[i2] - bounds.minX;
      const y2 = pos[i2 + 1] - bounds.minY;
      const z2 = pos[i2 + 2] - bounds.minZ;

      const tMinX = Math.min(x0, x1, x2);
      const tMaxX = Math.max(x0, x1, x2);
      const tMinY = Math.min(y0, y1, y2);
      const tMaxY = Math.max(y0, y1, y2);

      const ix0 = Math.max(0, Math.floor(tMinX / dx));
      const ix1 = Math.min(nx - 1, Math.ceil(tMaxX / dx));
      const iy0 = Math.max(0, Math.floor(tMinY / dy));
      const iy1 = Math.min(ny - 1, Math.ceil(tMaxY / dy));

      const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(denom) < 1e-10) continue;
      const invDenom = 1 / denom;

      for (let iy = iy0; iy <= iy1; iy++) {
        const py = iy * dy;
        for (let ix = ix0; ix <= ix1; ix++) {
          const px = ix * dx;
          const w0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) * invDenom;
          const w1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) * invDenom;
          const w2 = 1 - w0 - w1;
          if (w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4) {
            const z = w0 * z0 + w1 * z1 + w2 * z2;
            const cell = iy * nx + ix;
            if (z > grid[cell]) grid[cell] = z;
          }
        }
      }
    }
  }

  return (relX: number, relY: number) => {
    const fx = Math.max(0, Math.min(nx - 1, relX / dx));
    const fy = Math.max(0, Math.min(ny - 1, relY / dy));
    const ix0 = Math.floor(fx);
    const iy0 = Math.floor(fy);
    const ix1 = Math.min(nx - 1, ix0 + 1);
    const iy1 = Math.min(ny - 1, iy0 + 1);
    const tx = fx - ix0;
    const ty = fy - iy0;
    const z00 = grid[iy0 * nx + ix0];
    const z10 = grid[iy0 * nx + ix1];
    const z01 = grid[iy1 * nx + ix0];
    const z11 = grid[iy1 * nx + ix1];
    const z0 = z00 + (z10 - z00) * tx;
    const z1 = z01 + (z11 - z01) * tx;
    return Math.max(0, Math.min(bounds.heightMM, z0 + (z1 - z0) * ty));
  };
}

/**
 * Extracts real B-Rep bounding box, cylindrical bore features, and a rasterized top-surface
 * heightfield from the active Studio document so 2.5D milling, 3D surface lace, and peck
 * drilling operate directly on the user's modeled 3D part (#1423).
 */
export function extractCamDocFeatures(doc: StudioDoc | undefined | null): CamDocFeaturesResult {
  if (!doc) {
    return { hasSolid: false, bounds: null, holes: [], sampleSurfaceZ: null };
  }
  try {
    const snap = cachedSnapshotOf(doc);
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    const breps: Brep[] = [];
    const meshes: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }[] = [];

    for (const out of Object.values(snap.outputs)) {
      if (!out.brep || out.brep.faces.length === 0) continue;
      breps.push(out.brep);
      const tess = tessellateBrep(out.brep, { segmentsPerQuarter: 8 });
      meshes.push(tess);
      for (let i = 0; i < tess.positions.length; i += 3) {
        const x = tess.positions[i];
        const y = tess.positions[i + 1];
        const z = tess.positions[i + 2];
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }
    }

    if (breps.length === 0 || !Number.isFinite(minX)) {
      return { hasSolid: false, bounds: null, holes: [], sampleSurfaceZ: null };
    }

    const bounds: CamDocBounds = {
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      widthMM: Math.max(2, maxX - minX),
      lengthMM: Math.max(2, maxY - minY),
      heightMM: Math.max(1, maxZ - minZ),
    };

    const allHoles: CamDocHoleFeature[] = [];
    for (const brep of breps) {
      const found = extractBoresFromBrep(brep, minX, minY, minZ, maxZ);
      for (const h of found) {
        if (!allHoles.some((e) => Math.hypot(e.x - h.x, e.y - h.y) <= 0.5)) {
          allHoles.push({ ...h, id: `hole-${allHoles.length + 1}` });
        }
      }
    }

    const sampleSurfaceZ = buildTriangleHeightfield(meshes, bounds);
    return {
      hasSolid: true,
      bounds,
      holes: allHoles,
      sampleSurfaceZ,
    };
  } catch {
    return { hasSolid: false, bounds: null, holes: [], sampleSurfaceZ: null };
  }
}
