import type { SketchProjectedRef } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayEdge, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import {
  convertEntitiesIntoSketch,
  project3DEdgeToSketch,
  project3DFaceToSketch,
  toLocal,
  type P2,
  type ProjectableEdge3D,
  type ProjectableFace3D,
  type SketchPlane,
  type SketchShape,
} from '@barocss/cad-model/sketch';
import { buildSketchProjectedRef, mergeProjectedRefs, tagShapeWithProjectedRefId } from './associativeProjection';

export type Project3DMode = 'edges' | 'face-loop' | 'intersect';

export interface Selected3DRefs {
  readonly faces: readonly { readonly body: number; readonly face: number }[];
  readonly edges: readonly { readonly body: number; readonly edge: number }[];
  readonly bodies: readonly number[];
}

export interface Project3DExecutionResult {
  readonly ok: boolean;
  readonly shapes: SketchShape[];
  readonly addedIndices: readonly number[];
  readonly projectedShapes: readonly SketchShape[];
  readonly projectedRefs: readonly SketchProjectedRef[];
  readonly reason?: string;
}

const DEDUP_TOL_MM = 0.02;

function dist2(a: P2, b: P2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function dist3(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function pointToSegmentDist2D(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return dist2(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

function pointInPolygon2D(pt: P2, ring: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function extractEdgePolyline3D(mesh: DisplayMesh, edgeIndex: number, fallbackEdge: DisplayEdge): ProjectableEdge3D {
  if (fallbackEdge.nativeCircle) {
    const nc = fallbackEdge.nativeCircle;
    return {
      kind: 'circle',
      center: [nc.centre[0], nc.centre[1], nc.centre[2]],
      normal: [nc.normal[0], nc.normal[1], nc.normal[2]],
      radius: nc.radius,
    };
  }
  if (fallbackEdge.straight) {
    return {
      kind: 'segment',
      start: [fallbackEdge.a[0], fallbackEdge.a[1], fallbackEdge.a[2]],
      end: [fallbackEdge.b[0], fallbackEdge.b[1], fallbackEdge.b[2]],
    };
  }
  const segs: [Vec3, Vec3][] = [];
  const lines = mesh.edgeLines;
  const owners = mesh.edgeOfSegment;
  const segCount = Math.min(owners.length, Math.floor(lines.length / 6));
  for (let s = 0; s < segCount; s++) {
    if (owners[s] !== edgeIndex) continue;
    const o = s * 6;
    segs.push([
      [lines[o], lines[o + 1], lines[o + 2]],
      [lines[o + 3], lines[o + 4], lines[o + 5]],
    ]);
  }
  if (segs.length === 0) {
    return {
      kind: 'segment',
      start: [fallbackEdge.a[0], fallbackEdge.a[1], fallbackEdge.a[2]],
      end: [fallbackEdge.b[0], fallbackEdge.b[1], fallbackEdge.b[2]],
    };
  }
  const chain: Vec3[] = [segs[0][0], segs[0][1]];
  const used = new Uint8Array(segs.length);
  used[0] = 1;
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      const [a, b] = segs[i];
      const head = chain[0];
      const tail = chain[chain.length - 1];
      if (dist3(tail, a) <= 1e-3) {
        chain.push(b);
        used[i] = 1;
        grew = true;
      } else if (dist3(tail, b) <= 1e-3) {
        chain.push(a);
        used[i] = 1;
        grew = true;
      } else if (dist3(head, b) <= 1e-3) {
        chain.unshift(a);
        used[i] = 1;
        grew = true;
      } else if (dist3(head, a) <= 1e-3) {
        chain.unshift(b);
        used[i] = 1;
        grew = true;
      }
    }
  }
  const closed = chain.length >= 4 && dist3(chain[0], chain[chain.length - 1]) <= 1e-3;
  if (closed) chain.pop();
  return { kind: 'polyline', points: chain, closed };
}

function shapeCornersIfRect(shape: SketchShape): P2[] | null {
  if (shape.kind === 'rectangle') {
    const x0 = Math.min(shape.a[0], shape.b[0]);
    const x1 = Math.max(shape.a[0], shape.b[0]);
    const y0 = Math.min(shape.a[1], shape.b[1]);
    const y1 = Math.max(shape.a[1], shape.b[1]);
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }
  if (shape.kind === 'polygon' && shape.closed && shape.points.length === 4) {
    const hasArc = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-4));
    if (!hasArc) return shape.points.map(p => [p[0], p[1]] as P2);
  }
  return null;
}

function areProjectedShapesEquivalent(a: SketchShape, b: SketchShape, tolMm = DEDUP_TOL_MM): boolean {
  if (a.kind === 'circle' && b.kind === 'circle') {
    return dist2(a.c, b.c) <= tolMm && Math.abs(a.r - b.r) <= tolMm;
  }
  const rectA = shapeCornersIfRect(a);
  const rectB = shapeCornersIfRect(b);
  if (rectA && rectB) {
    return rectA.every(p => rectB.some(q => dist2(p, q) <= tolMm))
      && rectB.every(q => rectA.some(p => dist2(p, q) <= tolMm));
  }
  if (a.kind !== b.kind) return false;
  if (a.kind === 'polygon' && b.kind === 'polygon') {
    if (Boolean(a.closed) !== Boolean(b.closed)) return false;
    if (a.points.length !== b.points.length || a.points.length === 0) return false;
    const ptsA = a.points;
    const ptsB = b.points;
    const n = ptsA.length;
    if (!a.closed) {
      const fwd = ptsA.every((p, i) => dist2(p, ptsB[i]) <= tolMm);
      const rev = ptsA.every((p, i) => dist2(p, ptsB[n - 1 - i]) <= tolMm);
      return fwd || rev;
    }
    // Closed polygon: match any cyclic shift forward or backward
    for (let shift = 0; shift < n; shift++) {
      let fwd = true;
      let rev = true;
      for (let i = 0; i < n; i++) {
        if (fwd && dist2(ptsA[i], ptsB[(i + shift) % n]) > tolMm) fwd = false;
        if (rev && dist2(ptsA[i], ptsB[(shift - i + n) % n]) > tolMm) rev = false;
        if (!fwd && !rev) break;
      }
      if (fwd || rev) return true;
    }
    return false;
  }
  return false;
}

function planeDistanceOfLoop(loop3d: ProjectableFace3D, plane: SketchPlane): number {
  const sample = loop3d.outerLoop[0];
  if (!sample) return Infinity;
  return Math.abs(
    (sample[0] - plane.origin[0]) * plane.normal[0] +
    (sample[1] - plane.origin[1]) * plane.normal[1] +
    (sample[2] - plane.origin[2]) * plane.normal[2],
  );
}

function quantKey3(p: Vec3): string {
  return `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)},${Math.round(p[2] * 1000)}`;
}

/**
 * Extracts ordered 3D boundary loops (outer loop + inner hole loops) for a `DisplayFace`
 * from its mesh triangles (`indices` + `faceOfVertex`).
 */
export function extractFaceBoundaryLoops3D(mesh: DisplayMesh, faceIndex: number): ProjectableFace3D | null {
  const P = mesh.positions;
  const I = mesh.indices;
  const F = mesh.faceOfVertex;
  const directed = new Map<string, { readonly from: Vec3; readonly to: Vec3; readonly fromKey: string; readonly toKey: string }>();

  for (let t = 0; t + 2 < I.length; t += 3) {
    const v0 = I[t], v1 = I[t + 1], v2 = I[t + 2];
    if (F[v0] !== faceIndex || F[v1] !== faceIndex || F[v2] !== faceIndex) continue;
    const tri: readonly [Vec3, Vec3, Vec3] = [
      [P[v0 * 3], P[v0 * 3 + 1], P[v0 * 3 + 2]],
      [P[v1 * 3], P[v1 * 3 + 1], P[v1 * 3 + 2]],
      [P[v2 * 3], P[v2 * 3 + 1], P[v2 * 3 + 2]],
    ];
    for (let e = 0; e < 3; e++) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      const ka = quantKey3(a);
      const kb = quantKey3(b);
      if (ka === kb) continue;
      const revKey = `${kb}->${ka}`;
      if (directed.has(revKey)) {
        directed.delete(revKey);
      } else {
        directed.set(`${ka}->${kb}`, { from: a, to: b, fromKey: ka, toKey: kb });
      }
    }
  }

  if (directed.size < 3) return null;
  const outgoing = new Map<string, { readonly from: Vec3; readonly to: Vec3; readonly fromKey: string; readonly toKey: string }[]>();
  for (const edge of directed.values()) {
    const list = outgoing.get(edge.fromKey);
    if (list) list.push(edge);
    else outgoing.set(edge.fromKey, [edge]);
  }

  const loops: Vec3[][] = [];
  const visited = new Set<string>();
  for (const [edgeKey, startEdge] of directed.entries()) {
    if (visited.has(edgeKey)) continue;
    const loop: Vec3[] = [startEdge.from];
    visited.add(edgeKey);
    let cur = startEdge;
    let guard = 0;
    while (guard++ < directed.size + 4) {
      if (cur.toKey === startEdge.fromKey) break;
      loop.push(cur.to);
      const candidates = outgoing.get(cur.toKey) ?? [];
      const next = candidates.find(c => !visited.has(`${c.fromKey}->${c.toKey}`));
      if (!next) break;
      visited.add(`${next.fromKey}->${next.toKey}`);
      cur = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }

  if (loops.length === 0) return null;
  const perimeterOf = (pts: readonly Vec3[]) => {
    let sum = 0;
    for (let i = 0; i < pts.length; i++) sum += dist3(pts[i], pts[(i + 1) % pts.length]);
    return sum;
  };
  loops.sort((a, b) => perimeterOf(b) - perimeterOf(a));
  const faceMeta = mesh.faces[faceIndex];
  return {
    outerLoop: loops[0],
    ...(loops.length > 1 ? { innerLoops: loops.slice(1) } : {}),
    ...(faceMeta?.normal ? { normal: [faceMeta.normal[0], faceMeta.normal[1], faceMeta.normal[2]] as Vec3 } : {}),
  };
}

/**
 * Slices all visible `DisplayMesh` triangles against `plane` (`dot(p - origin, normal) = 0`)
 * and stitches the resulting intersection segments into closed 2D polygon rings & open polylines!
 */
export function intersectBodiesWithSketchPlane(
  bodies: readonly BodyResult[],
  plane: SketchPlane,
  options?: { readonly hiddenBodies?: ReadonlySet<number>; readonly construction?: boolean },
): SketchShape[] {
  const [ox, oy, oz] = plane.origin;
  const [nx, ny, nz] = plane.normal;
  const rawSegs2D: [P2, P2][] = [];

  bodies.forEach((body, bi) => {
    if (options?.hiddenBodies?.has(bi)) return;
    const P = body.mesh.positions;
    const I = body.mesh.indices;
    for (let t = 0; t + 2 < I.length; t += 3) {
      const i0 = I[t] * 3, i1 = I[t + 1] * 3, i2 = I[t + 2] * 3;
      const p0: Vec3 = [P[i0], P[i0 + 1], P[i0 + 2]];
      const p1: Vec3 = [P[i1], P[i1 + 1], P[i1 + 2]];
      const p2: Vec3 = [P[i2], P[i2 + 1], P[i2 + 2]];
      const d0 = (p0[0] - ox) * nx + (p0[1] - oy) * ny + (p0[2] - oz) * nz;
      const d1 = (p1[0] - ox) * nx + (p1[1] - oy) * ny + (p1[2] - oz) * nz;
      const d2 = (p2[0] - ox) * nx + (p2[1] - oy) * ny + (p2[2] - oz) * nz;
      if ((d0 > 1e-6 && d1 > 1e-6 && d2 > 1e-6) || (d0 < -1e-6 && d1 < -1e-6 && d2 < -1e-6)) continue;

      const hits: Vec3[] = [];
      const triPts: readonly [Vec3, Vec3, Vec3] = [p0, p1, p2];
      const triD: readonly [number, number, number] = [d0, d1, d2];
      for (let e = 0; e < 3; e++) {
        const a = triPts[e], b = triPts[(e + 1) % 3];
        const da = triD[e], db = triD[(e + 1) % 3];
        if (Math.abs(da) <= 1e-6 && Math.abs(db) <= 1e-6) continue;
        if (Math.abs(da) <= 1e-6) {
          if (!hits.some(h => dist3(h, a) <= 1e-4)) hits.push(a);
        } else if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
          const u = da / (da - db);
          const hit: Vec3 = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
          if (!hits.some(h => dist3(h, hit) <= 1e-4)) hits.push(hit);
        }
      }
      if (hits.length === 2) {
        const a2 = toLocal(plane, hits[0]);
        const b2 = toLocal(plane, hits[1]);
        if (dist2(a2, b2) > DEDUP_TOL_MM) {
          rawSegs2D.push([[a2[0], a2[1]], [b2[0], b2[1]]]);
        }
      }
    }
  });

  if (rawSegs2D.length === 0) return [];

  // Deduplicate identical 2D segments from double-sided / shared coplanar triangles
  const uniqueSegs: [P2, P2][] = [];
  for (const [a, b] of rawSegs2D) {
    const dup = uniqueSegs.some(
      ([ua, ub]) =>
        (dist2(a, ua) <= DEDUP_TOL_MM && dist2(b, ub) <= DEDUP_TOL_MM) ||
        (dist2(a, ub) <= DEDUP_TOL_MM && dist2(b, ua) <= DEDUP_TOL_MM),
    );
    if (!dup) uniqueSegs.push([a, b]);
  }

  // Stitch 2D segments into maximal chains / closed loops
  const used = new Uint8Array(uniqueSegs.length);
  const shapes: SketchShape[] = [];
  for (let startIdx = 0; startIdx < uniqueSegs.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;
    const chain: P2[] = [uniqueSegs[startIdx][0], uniqueSegs[startIdx][1]];
    let extended = true;
    while (extended) {
      extended = false;
      for (let i = 0; i < uniqueSegs.length; i++) {
        if (used[i]) continue;
        const [a, b] = uniqueSegs[i];
        const head = chain[0];
        const tail = chain[chain.length - 1];
        if (dist2(tail, a) <= DEDUP_TOL_MM * 2) {
          chain.push(b);
          used[i] = 1;
          extended = true;
        } else if (dist2(tail, b) <= DEDUP_TOL_MM * 2) {
          chain.push(a);
          used[i] = 1;
          extended = true;
        } else if (dist2(head, b) <= DEDUP_TOL_MM * 2) {
          chain.unshift(a);
          used[i] = 1;
          extended = true;
        } else if (dist2(head, a) <= DEDUP_TOL_MM * 2) {
          chain.unshift(b);
          used[i] = 1;
          extended = true;
        }
      }
    }

    const closed = chain.length >= 4 && dist2(chain[0], chain[chain.length - 1]) <= DEDUP_TOL_MM * 2.5;
    if (closed) chain.pop();

    // Simplify collinear consecutive vertices on straight planar faces so sliced boxes stay crisp 4-point rectangles!
    const simplified: P2[] = [];
    for (let i = 0; i < chain.length; i++) {
      const prev = simplified.length > 0 ? simplified[simplified.length - 1] : closed ? chain[chain.length - 1] : null;
      const cur = chain[i];
      const next = closed ? chain[(i + 1) % chain.length] : chain[i + 1] ?? null;
      if (prev && next) {
        const ux = cur[0] - prev[0], uy = cur[1] - prev[1];
        const vx = next[0] - cur[0], vy = next[1] - cur[1];
        const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
        if (lu > 1e-5 && lv > 1e-5) {
          const cross = Math.abs(ux * vy - uy * vx) / (lu * lv);
          const dot = (ux * vx + uy * vy) / (lu * lv);
          if (cross < 1e-3 && dot > 0.999) continue;
        }
      }
      simplified.push([Math.round(cur[0] * 1e4) / 1e4, Math.round(cur[1] * 1e4) / 1e4]);
    }

    if ((closed && simplified.length >= 3) || (!closed && simplified.length >= 2)) {
      shapes.push({
        kind: 'polygon',
        points: simplified.map(p => [p[0], p[1]] as [number, number]),
        bulges: simplified.map(() => 0),
        closed,
        ...(options?.construction ? { construction: true } : {}),
      });
    }
  }

  return shapes;
}

function collectIntersectProjectedRefs(
  bodies: readonly BodyResult[],
  plane: SketchPlane,
  slicedShapes: readonly SketchShape[],
  hiddenBodies?: ReadonlySet<number>,
): SketchProjectedRef[] {
  if (slicedShapes.length === 0) return [];
  const [ox, oy, oz] = plane.origin;
  const [nx, ny, nz] = plane.normal;
  const refs: SketchProjectedRef[] = [];
  const repShape = slicedShapes[0];

  bodies.forEach((body, bi) => {
    if (hiddenBodies?.has(bi) || !body.ref) return;
    const P = body.mesh.positions;
    const I = body.mesh.indices;
    const F = body.mesh.faceOfVertex;
    const hitFaces = new Set<number>();
    for (let t = 0; t + 2 < I.length; t += 3) {
      const v0 = I[t], v1 = I[t + 1], v2 = I[t + 2];
      const i0 = v0 * 3, i1 = v1 * 3, i2 = v2 * 3;
      const d0 = (P[i0] - ox) * nx + (P[i0 + 1] - oy) * ny + (P[i0 + 2] - oz) * nz;
      const d1 = (P[i1] - ox) * nx + (P[i1 + 1] - oy) * ny + (P[i1 + 2] - oz) * nz;
      const d2 = (P[i2] - ox) * nx + (P[i2 + 1] - oy) * ny + (P[i2 + 2] - oz) * nz;
      if ((d0 > 1e-6 && d1 > 1e-6 && d2 > 1e-6) || (d0 < -1e-6 && d1 < -1e-6 && d2 < -1e-6)) continue;
      if (F[v0] === F[v1] && F[v1] === F[v2] && F[v0] >= 0) {
        hitFaces.add(F[v0]);
      }
    }
    for (const faceIdx of hitFaces) {
      const face = body.mesh.faces[faceIdx];
      const entityName = face?.name ?? face?.nativePlaneName;
      if (!entityName) continue;
      refs.push(
        buildSketchProjectedRef({
          mode: 'intersect',
          sourceBody: body.ref,
          entityName,
          entityKind: 'face',
          shape: repShape,
        }),
      );
    }
  });
  return [...mergeProjectedRefs(undefined, refs)];
}

/**
 * Picks the closest projected 3D edge or 3D face boundary loop on `plane` near 2D cursor `pt`
 * so users can hover & click 3D model edges/faces directly while in 2D Sketch `Project / Intersect` mode!
 */
export function pick3DEntityOnSketchPlane(
  bodies: readonly BodyResult[],
  plane: SketchPlane,
  pt: P2,
  tolMm: number,
  mode: 'edges' | 'face-loop',
  options?: { readonly hiddenBodies?: ReadonlySet<number>; readonly construction?: boolean },
): { readonly shapes: SketchShape[]; readonly label: string; readonly projectedRefs: readonly SketchProjectedRef[] } | null {
  if (mode === 'edges') {
    let bestDist = tolMm;
    let bestShape: SketchShape | null = null;
    let bestLabel = '';
    let bestRef: SketchProjectedRef | null = null;
    bodies.forEach((body, bi) => {
      if (options?.hiddenBodies?.has(bi)) return;
      body.mesh.edges.forEach((edge, ei) => {
        const projectable = extractEdgePolyline3D(body.mesh, ei, edge);
        const projected = project3DEdgeToSketch(projectable, plane, { construction: options?.construction });
        if (!projected) return;
        let d = Infinity;
        if (projected.kind === 'circle') {
          d = Math.abs(Math.hypot(pt[0] - projected.c[0], pt[1] - projected.c[1]) - projected.r);
        } else if (projected.kind === 'polygon') {
          const pts = projected.points;
          const count = projected.closed ? pts.length : pts.length - 1;
          for (let i = 0; i < count; i++) {
            d = Math.min(d, pointToSegmentDist2D(pt, pts[i], pts[(i + 1) % pts.length]));
          }
        }
        if (d < bestDist) {
          bestDist = d;
          bestShape = projected;
          bestLabel = `Edge #${ei + 1}`;
          const entityName = edge.names?.[0];
          bestRef = body.ref && entityName
            ? buildSketchProjectedRef({
                mode: 'project',
                sourceBody: body.ref,
                entityName,
                entityKind: 'edge',
                shape: projected,
              })
            : null;
        }
      });
    });
    return bestShape ? { shapes: [bestShape], label: bestLabel, projectedRefs: bestRef ? [bestRef] : [] } : null;
  }

  // Face-loop picking: find face whose projected outer loop contains `pt` (smallest area wins for inner bosses/pockets) or nearest boundary within tolMm
  let bestContaining: { shapes: SketchShape[]; area: number; label: string; ref: SketchProjectedRef | null } | null = null;
  let bestBoundary: { shapes: SketchShape[]; dist: number; label: string; ref: SketchProjectedRef | null } | null = null;

  bodies.forEach((body, bi) => {
    if (options?.hiddenBodies?.has(bi)) return;
    body.mesh.faces.forEach((face, fi) => {
      const faceIdx = face.index ?? fi;
      const loop3d = extractFaceBoundaryLoops3D(body.mesh, faceIdx);
      if (!loop3d) return;
      const res = project3DFaceToSketch(loop3d, plane, { construction: options?.construction });
      if (res.shapes.length === 0) return;
      const outer = res.shapes[0];
      const faceEntityName = face.name || face.nativePlaneName;
      const faceRef = body.ref && faceEntityName
        ? buildSketchProjectedRef({
            mode: 'project',
            sourceBody: body.ref,
            entityName: faceEntityName,
            entityKind: 'face',
            shape: outer,
          })
        : null;
      if (outer.kind === 'polygon' && outer.points.length >= 3) {
        if (pointInPolygon2D(pt, outer.points)) {
          let area = 0;
          for (let i = 0; i < outer.points.length; i++) {
            const a = outer.points[i], b = outer.points[(i + 1) % outer.points.length];
            area += a[0] * b[1] - b[0] * a[1];
          }
          area = Math.abs(area) * 0.5;
          if (area > 1e-3 && (!bestContaining || area < bestContaining.area)) {
            bestContaining = { shapes: res.shapes, area, label: face.name || `Face #${faceIdx + 1}`, ref: faceRef };
          }
        }
        for (let i = 0; i < outer.points.length; i++) {
          const d = pointToSegmentDist2D(pt, outer.points[i], outer.points[(i + 1) % outer.points.length]);
          if (d < tolMm && (!bestBoundary || d < bestBoundary.dist)) {
            bestBoundary = { shapes: res.shapes, dist: d, label: face.name || `Face #${faceIdx + 1}`, ref: faceRef };
          }
        }
      } else if (outer.kind === 'circle') {
        const distCenter = Math.hypot(pt[0] - outer.c[0], pt[1] - outer.c[1]);
        if (distCenter <= outer.r) {
          const area = Math.PI * outer.r * outer.r;
          if (!bestContaining || area < bestContaining.area) {
            bestContaining = { shapes: res.shapes, area, label: face.name || `Face #${faceIdx + 1}`, ref: faceRef };
          }
        }
      }
    });
  });

  if (bestContaining) {
    const hit = bestContaining as { shapes: SketchShape[]; label: string; ref: SketchProjectedRef | null };
    return { shapes: hit.shapes, label: hit.label, projectedRefs: hit.ref ? [hit.ref] : [] };
  }
  if (bestBoundary) {
    const hit = bestBoundary as { shapes: SketchShape[]; label: string; ref: SketchProjectedRef | null };
    return { shapes: hit.shapes, label: hit.label, projectedRefs: hit.ref ? [hit.ref] : [] };
  }
  return null;
}

/**
 * Executes batch or selection-based 3D-to-2D projection (`edges`, `face-loop`, or `intersect`)
 * and merges into `existingShapes` with fresh non-colliding IDs via `convertEntitiesIntoSketch`.
 */
export function executeProject3DToSketch(input: {
  readonly existingShapes: readonly SketchShape[];
  readonly bodies: readonly BodyResult[];
  readonly plane: SketchPlane;
  readonly mode: Project3DMode;
  readonly construction?: boolean;
  readonly hiddenBodies?: ReadonlySet<number>;
  readonly selection3D?: Selected3DRefs;
  readonly pickedShapes?: readonly SketchShape[];
  readonly pickedProjectedRefs?: readonly SketchProjectedRef[];
}): Project3DExecutionResult {
  const { existingShapes, bodies, plane, mode, construction = false, hiddenBodies, selection3D, pickedShapes, pickedProjectedRefs } = input;
  if (bodies.length === 0) {
    return { ok: false, shapes: [...existingShapes], addedIndices: [], projectedShapes: [], projectedRefs: [], reason: 'no-bodies' };
  }

  const projected: SketchShape[] = [];
  const projectedRefs: SketchProjectedRef[] = [];
  const appendUniqueShape = (sh: SketchShape, ref: SketchProjectedRef | null): boolean => {
    if (existingShapes.some(existing => areProjectedShapesEquivalent(existing, sh))) return false;
    if (projected.some(existing => areProjectedShapesEquivalent(existing, sh))) return false;
    projected.push(sh);
    if (ref) projectedRefs.push(ref);
    return true;
  };
  if (pickedShapes && pickedShapes.length > 0) {
    pickedShapes.forEach((sh, idx) => {
      const ref = pickedProjectedRefs?.[idx] ?? (pickedProjectedRefs?.length === 1 ? pickedProjectedRefs[0] : null);
      appendUniqueShape(sh, ref);
    });
  } else if (mode === 'intersect') {
    const sliced = intersectBodiesWithSketchPlane(bodies, plane, { hiddenBodies, construction });
    const slicedRefs = collectIntersectProjectedRefs(bodies, plane, sliced, hiddenBodies);
    sliced.forEach((sh, idx) => {
      const ref = slicedRefs[idx] ?? (slicedRefs.length === 1 ? slicedRefs[0] : null);
      appendUniqueShape(sh, ref);
    });
  } else if (mode === 'edges') {
    const selEdges = selection3D?.edges ?? [];
    if (selEdges.length > 0) {
      for (const ref of selEdges) {
        if (hiddenBodies?.has(ref.body)) continue;
        const body = bodies[ref.body];
        const edge = body?.mesh.edges[ref.edge];
        if (!body || !edge) continue;
        const sh = project3DEdgeToSketch(extractEdgePolyline3D(body.mesh, ref.edge, edge), plane, { construction });
        if (!sh) continue;
        const entityName = edge.names?.[0];
        const projRef = body.ref && entityName
          ? buildSketchProjectedRef({ mode: 'project', sourceBody: body.ref, entityName, entityKind: 'edge', shape: sh })
          : null;
        appendUniqueShape(sh, projRef);
      }
    } else {
      // Project all sharp/boundary edges of selected 3D bodies (or all visible bodies if none selected)
      const targetBodies = (selection3D?.bodies?.length ?? 0) > 0 ? new Set(selection3D!.bodies) : null;
      bodies.forEach((body, bi) => {
        if (hiddenBodies?.has(bi)) return;
        if (targetBodies && !targetBodies.has(bi)) return;
        body.mesh.edges.forEach((edge, ei) => {
          const sh = project3DEdgeToSketch(extractEdgePolyline3D(body.mesh, ei, edge), plane, { construction });
          if (!sh) return;
          const entityName = edge.names?.[0];
          const projRef = body.ref && entityName
            ? buildSketchProjectedRef({ mode: 'project', sourceBody: body.ref, entityName, entityKind: 'edge', shape: sh })
            : null;
          appendUniqueShape(sh, projRef);
        });
      });
    }
  } else if (mode === 'face-loop') {
    const selFaces = selection3D?.faces ?? [];
    if (selFaces.length > 0) {
      for (const ref of selFaces) {
        if (hiddenBodies?.has(ref.body)) continue;
        const body = bodies[ref.body];
        if (!body) continue;
        const loop3d = extractFaceBoundaryLoops3D(body.mesh, ref.face);
        if (!loop3d) continue;
        const res = project3DFaceToSketch(loop3d, plane, { construction });
        if (res.shapes.length === 0) continue;
        const faceMeta = body.mesh.faces[ref.face];
        const entityName = faceMeta?.name || faceMeta?.nativePlaneName;
        const projRef = body.ref && entityName && res.shapes[0]
          ? buildSketchProjectedRef({ mode: 'project', sourceBody: body.ref, entityName, entityKind: 'face', shape: res.shapes[0] })
          : null;
        let addedAny = false;
        for (const sh of res.shapes) {
          if (appendUniqueShape(sh, null)) addedAny = true;
        }
        if (addedAny && projRef) projectedRefs.push(projRef);
      }
    } else {
      // Project faces parallel to `sketch.plane` (`|dot(face.normal, plane.normal)| >= 0.98`),
      // preferring faces closest to the sketch plane and deduplicating identical 2D loops
      // so opposite parallel faces (e.g. box top & bottom) never emit duplicate rectangles.
      const candidates: {
        readonly planeDist: number;
        readonly shapes: SketchShape[];
        readonly ref: SketchProjectedRef | null;
      }[] = [];
      bodies.forEach((body, bi) => {
        if (hiddenBodies?.has(bi)) return;
        body.mesh.faces.forEach((face, fi) => {
          const dot = Math.abs(
            face.normal[0] * plane.normal[0] + face.normal[1] * plane.normal[1] + face.normal[2] * plane.normal[2],
          );
          if (dot < 0.98) return;
          const loop3d = extractFaceBoundaryLoops3D(body.mesh, face.index ?? fi);
          if (!loop3d) return;
          const res = project3DFaceToSketch(loop3d, plane, { construction });
          if (res.shapes.length === 0) return;
          const entityName = face.name || face.nativePlaneName;
          const ref = body.ref && entityName && res.shapes[0]
            ? buildSketchProjectedRef({ mode: 'project', sourceBody: body.ref, entityName, entityKind: 'face', shape: res.shapes[0] })
            : null;
          candidates.push({
            planeDist: planeDistanceOfLoop(loop3d, plane),
            shapes: res.shapes,
            ref,
          });
        });
      });
      candidates.sort((a, b) => a.planeDist - b.planeDist);
      for (const cand of candidates) {
        let addedAny = false;
        for (const sh of cand.shapes) {
          if (appendUniqueShape(sh, null)) addedAny = true;
        }
        if (addedAny && cand.ref) {
          projectedRefs.push(cand.ref);
        }
      }
    }
  }

  if (projected.length === 0) {
    return { ok: false, shapes: [...existingShapes], addedIndices: [], projectedShapes: [], projectedRefs: [], reason: 'no-projection' };
  }

  const startIdx = existingShapes.length;
  const merged = convertEntitiesIntoSketch(existingShapes, projected);
  const mergedProjectedRefs = [...mergeProjectedRefs(undefined, projectedRefs)];
  const addedIndices: number[] = [];
  for (let i = startIdx; i < merged.length; i++) {
    addedIndices.push(i);
    const refForShape = mergedProjectedRefs[i - startIdx] ?? (mergedProjectedRefs.length === 1 ? mergedProjectedRefs[0] : undefined);
    if (refForShape) {
      merged[i] = tagShapeWithProjectedRefId(merged[i], refForShape.id);
    }
  }
  return {
    ok: true,
    shapes: merged,
    addedIndices,
    projectedShapes: projected,
    projectedRefs: mergedProjectedRefs,
  };
}
