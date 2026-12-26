import type { Command, Ctx, Values } from '@barocss/cad-model/app';
import { selectedBodies } from '@barocss/cad-model/app';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';

export const HOLE_TANGENT_TOLERANCE_MM = 0.08;
export const HOLE_TANGENT_SAFE_CLEARANCE_MM = 0.25;

interface Segment2D {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

function dot3(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: readonly number[], b: readonly number[]): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/**
 * Resolves all active cutting radii (mm) for a Hole command or history-edited Hole / Blind-drill-hole.
 * Returns an empty array if the command/handle is not a Hole 2D centre puck.
 */
export function resolveHoleCuttingRadii(
  cmd: Pick<Command, 'id'>,
  key1: string,
  key2: string,
  values: Values,
): number[] {
  const radii: number[] = [];
  if (cmd.id === 'hole' && key1 === 'x' && key2 === 'y') {
    const d = Number(values.d);
    if (Number.isFinite(d) && d > 0) radii.push(d / 2);
    if (values.type === 'counterbore') {
      const cd = Number(values.cd);
      if (Number.isFinite(cd) && cd > 0) radii.push(cd / 2);
    } else if (values.type === 'countersink') {
      const csd = Number(values.csd);
      if (Number.isFinite(csd) && csd > 0) radii.push(csd / 2);
    }
    return radii;
  }
  if (cmd.id.startsWith('edit') && key1 === 'c0' && key2 === 'c1' && values.dia !== undefined) {
    const dia = Number(values.dia);
    if (Number.isFinite(dia) && dia > 0) radii.push(dia / 2);
    if (values.csk !== undefined) {
      const csk = Number(values.csk);
      if (Number.isFinite(csk) && csk > 0) radii.push(csk / 2);
    }
    return radii;
  }
  return radii;
}

function resolveTargetHoleBody(ctx: Ctx): BodyResult | undefined {
  const facePick = ctx.selection.faces[0];
  if (facePick && ctx.bodies[facePick.body]) return ctx.bodies[facePick.body];
  const edgePick = ctx.selection.edges[0];
  if (edgePick && ctx.bodies[edgePick.body]) return ctx.bodies[edgePick.body];
  const pickedBodies = selectedBodies(ctx.selection);
  if (pickedBodies.length === 1 && ctx.bodies[pickedBodies[0]]) return ctx.bodies[pickedBodies[0]];
  if (ctx.bodies.length === 1) return ctx.bodies[0];
  return undefined;
}

function collectPlanarBoundarySegments2D(
  body: BodyResult,
  dir1: readonly number[],
  dir2: readonly number[],
): Segment2D[] {
  const segments: Segment2D[] = [];
  const seen = new Set<string>();
  const addSeg = (ax: number, ay: number, bx: number, by: number) => {
    if (Math.hypot(bx - ax, by - ay) < 1e-4) return;
    const p1 = `${Math.round(ax * 1e3)},${Math.round(ay * 1e3)}`;
    const p2 = `${Math.round(bx * 1e3)},${Math.round(by * 1e3)}`;
    const key = p1 < p2 ? `${p1}:${p2}` : `${p2}:${p1}`;
    if (seen.has(key)) return;
    seen.add(key);
    segments.push({ ax, ay, bx, by });
  };

  const normal = cross3(dir1, dir2);
  for (const edge of body.mesh.edges) {
    if (!edge.straight) continue;
    const dx = edge.b[0] - edge.a[0];
    const dy = edge.b[1] - edge.a[1];
    const dz = edge.b[2] - edge.a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) continue;
    // Keep straight edges lying parallel to the hole's entry plane.
    if (Math.abs(dot3([dx / len, dy / len, dz / len], normal)) > 1e-3) continue;
    addSeg(dot3(edge.a, dir1), dot3(edge.a, dir2), dot3(edge.b, dir1), dot3(edge.b, dir2));
  }

  // Always include the outer projected AABB boundary of the solid as a reliable fallback
  // (e.g., if an earlier edit split or notched an edge).
  const { min, max } = body.mesh.bounds;
  if (
    min.length >= 3 &&
    max.length >= 3 &&
    Number.isFinite(min[0]) &&
    Number.isFinite(max[0])
  ) {
    const corners: Vec3[] = [
      [min[0], min[1], min[2]],
      [max[0], min[1], min[2]],
      [min[0], max[1], min[2]],
      [max[0], max[1], min[2]],
      [min[0], min[1], max[2]],
      [max[0], min[1], max[2]],
      [min[0], max[1], max[2]],
      [max[0], max[1], max[2]],
    ];
    let uMin = Infinity;
    let uMax = -Infinity;
    let vMin = Infinity;
    let vMax = -Infinity;
    for (const c of corners) {
      const u = dot3(c, dir1);
      const v = dot3(c, dir2);
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    if (uMax > uMin && vMax > vMin) {
      addSeg(uMin, vMin, uMax, vMin);
      addSeg(uMax, vMin, uMax, vMax);
      addSeg(uMax, vMax, uMin, vMax);
      addSeg(uMin, vMax, uMin, vMin);
    }
  }

  return segments;
}

function closestPointOnSegment2D(
  px: number,
  py: number,
  seg: Segment2D,
): { cx: number; cy: number; dist: number; t: number } {
  const vx = seg.bx - seg.ax;
  const vy = seg.by - seg.ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((px - seg.ax) * vx + (py - seg.ay) * vy) / lenSq)) : 0;
  const cx = seg.ax + t * vx;
  const cy = seg.ay + t * vy;
  return { cx, cy, dist: Math.hypot(px - cx, py - cy), t };
}

interface SharedCorner2D {
  readonly vx: number;
  readonly vy: number;
  readonly segA: Segment2D;
  readonly segB: Segment2D;
}

function collectSharedCorners2D(segments: readonly Segment2D[]): SharedCorner2D[] {
  const corners: SharedCorner2D[] = [];
  const matchPt = (x1: number, y1: number, x2: number, y2: number) => Math.hypot(x1 - x2, y1 - y2) <= 1e-3;
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i];
    const aDirX = a.bx - a.ax;
    const aDirY = a.by - a.ay;
    const aLen = Math.hypot(aDirX, aDirY);
    if (aLen < 1e-4) continue;
    for (let j = i + 1; j < segments.length; j++) {
      const b = segments[j];
      const bDirX = b.bx - b.ax;
      const bDirY = b.by - b.ay;
      const bLen = Math.hypot(bDirX, bDirY);
      if (bLen < 1e-4) continue;
      // Ignore collinear segment pairs.
      const crossAbs = Math.abs((aDirX / aLen) * (bDirY / bLen) - (aDirY / aLen) * (bDirX / bLen));
      if (crossAbs < 0.15) continue;
      let shared: [number, number] | null = null;
      if (matchPt(a.ax, a.ay, b.ax, b.ay) || matchPt(a.ax, a.ay, b.bx, b.by)) {
        shared = [a.ax, a.ay];
      } else if (matchPt(a.bx, a.by, b.ax, b.ay) || matchPt(a.bx, a.by, b.bx, b.by)) {
        shared = [a.bx, a.by];
      }
      if (shared) {
        corners.push({ vx: shared[0], vy: shared[1], segA: a, segB: b });
      }
    }
  }
  return corners;
}

function unit3(v: readonly number[]): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-9) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Prevents 2D Hole centre puck dragging from landing on:
 * 1. An exact zero-thickness tangent wall (`|distToFaceEdge - holeRadius| < HOLE_TANGENT_TOLERANCE_MM`), OR
 * 2. A corner-severing deadzone (`distSegA < r` AND `distSegB < r` while `distCorner >= r`, e.g. `(3, 3)` with `Ø8`
 *    on a `[0, 64]×[0, 32]` plate where `3 < 4 < √18 ≈ 4.24`, which severs a `0.35 mm` triangular corner island
 *    and fails with `[HOLE_SIZE] the hole splits the solid into 2 disconnected pieces`).
 *
 * Nudges the coordinate away from the topological singularity so the solid either keeps a clean `0.25 mm`
 * manifold wall or cuts cleanly across the boundary/corner as a single-piece notch.
 */
export function avoidHoleTangentWallOnDrag(opts: {
  readonly cmd: Pick<Command, 'id'>;
  readonly ctx: Ctx;
  readonly values: Values;
  readonly key1: string;
  readonly key2: string;
  readonly dir1: readonly number[];
  readonly dir2: readonly number[];
  readonly prevU: number;
  readonly prevV: number;
  readonly nextU: number;
  readonly nextV: number;
}): { u: number; v: number; nudged: boolean } {
  const { cmd, ctx, values, key1, key2, dir1, dir2, prevU, prevV } = opts;
  let u = opts.nextU;
  let v = opts.nextV;
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return { u, v, nudged: false };
  }
  const radii = resolveHoleCuttingRadii(cmd, key1, key2, values);
  if (radii.length === 0) return { u, v, nudged: false };
  const body = resolveTargetHoleBody(ctx);
  if (!body) return { u, v, nudged: false };

  const segments = collectPlanarBoundarySegments2D(body, dir1, dir2);
  if (segments.length === 0) return { u, v, nudged: false };
  const corners = collectSharedCorners2D(segments);

  let nudged = false;
  // Two passes cleanly resolve simultaneous X + Y corner tangency & corner-sliver deadzones.
  for (let pass = 0; pass < 2; pass++) {
    for (const radius of radii) {
      // Pass A: Guard corner-severing deadzones (`distA < r && distB < r && cornerDist >= r`).
      for (const corner of corners) {
        const hitA = closestPointOnSegment2D(u, v, corner.segA);
        const hitB = closestPointOnSegment2D(u, v, corner.segB);
        const cornerDist = Math.hypot(u - corner.vx, v - corner.vy);
        if (
          hitA.dist < radius - HOLE_TANGENT_TOLERANCE_MM &&
          hitB.dist < radius - HOLE_TANGENT_TOLERANCE_MM &&
          hitA.t > 0.01 &&
          hitA.t < 0.99 &&
          hitB.t > 0.01 &&
          hitB.t < 0.99 &&
          cornerDist >= radius - HOLE_TANGENT_TOLERANCE_MM
        ) {
          const prevCornerDist = Math.hypot(prevU - corner.vx, prevV - corner.vy);
          if (Number.isFinite(prevCornerDist) && prevCornerDist < radius - HOLE_TANGENT_TOLERANCE_MM) {
            // Dragging outward from an already-swallowed corner notch: keep the corner swallowed.
            if (cornerDist > 1e-6) {
              const targetCorner = Math.max(0.1, radius - HOLE_TANGENT_SAFE_CLEARANCE_MM);
              const scale = targetCorner / cornerDist;
              u = Math.round((corner.vx + (u - corner.vx) * scale) * 1e4) / 1e4;
              v = Math.round((corner.vy + (v - corner.vy) * scale) * 1e4) / 1e4;
              nudged = true;
            }
          } else {
            // Dragging from interior toward the corner: hold the newly-crossed wall at `radius + 0.25 mm`
            // so at most 1 edge is notched and the corner never splits into an orphan island.
            const prevA = closestPointOnSegment2D(prevU, prevV, corner.segA);
            const prevB = closestPointOnSegment2D(prevU, prevV, corner.segB);
            const pushA = prevA.dist >= prevB.dist;
            const targetHit = pushA ? hitA : hitB;
            let nx = u - targetHit.cx;
            let ny = v - targetHit.cy;
            const nLen = Math.hypot(nx, ny);
            if (nLen > 1e-6) {
              nx /= nLen;
              ny /= nLen;
              const shift = radius + HOLE_TANGENT_SAFE_CLEARANCE_MM - targetHit.dist;
              u = Math.round((u + nx * shift) * 1e4) / 1e4;
              v = Math.round((v + ny * shift) * 1e4) / 1e4;
              nudged = true;
            }
          }
        }
      }

      // Pass B: Guard single-wall exact zero-thickness tangency (`|dist - r| < tol`).
      for (const seg of segments) {
        const hit = closestPointOnSegment2D(u, v, seg);
        if (Math.abs(hit.dist - radius) >= HOLE_TANGENT_TOLERANCE_MM) continue;
        let nx = u - hit.cx;
        let ny = v - hit.cy;
        const nLen = Math.hypot(nx, ny);
        if (nLen < 1e-6) continue;
        nx /= nLen;
        ny /= nLen;

        const prevHit = closestPointOnSegment2D(prevU, prevV, seg);
        const targetDist =
          Number.isFinite(prevHit.dist) && prevHit.dist < radius - HOLE_TANGENT_TOLERANCE_MM
            ? Math.max(0, radius - HOLE_TANGENT_SAFE_CLEARANCE_MM)
            : radius + HOLE_TANGENT_SAFE_CLEARANCE_MM;
        const shift = targetDist - hit.dist;
        u = Math.round((u + nx * shift) * 1e4) / 1e4;
        v = Math.round((v + ny * shift) * 1e4) / 1e4;
        nudged = true;
      }
    }
  }

  return { u, v, nudged };
}

/**
 * Resolves a deterministic 1-click safe Hole diameter when a manually typed diameter lands on either:
 * - A corner-severing deadzone (`[HOLE_SIZE] the hole splits the solid into 2 disconnected pieces`), OR
 * - An exact zero-thickness wall tangency (`|dist - r| < HOLE_TANGENT_TOLERANCE_MM`).
 */
export function resolveNearestSafeHoleDiameter(
  cmd: Pick<Command, 'id' | 'handles'>,
  ctx: Ctx,
  values: Values,
): { readonly fieldKey: string; readonly value: number } | null {
  const fieldKey = cmd.id === 'hole' ? 'd' : values.dia !== undefined ? 'dia' : null;
  if (!fieldKey) return null;
  const curD = Number(values[fieldKey]);
  if (!Number.isFinite(curD) || curD <= 0) return null;
  const radius = curD / 2;

  const body = resolveTargetHoleBody(ctx);
  if (!body) return null;
  const rawHandles = cmd.handles?.(ctx, values) ?? [];
  const puck = rawHandles.find(item => Boolean(item.pair));
  if (!puck?.pair) return null;

  const dir1 = puck.dir;
  const dir2 = puck.pair.dir;
  const u = dot3(puck.at, dir1);
  const v = dot3(puck.at, dir2);
  const segments = collectPlanarBoundarySegments2D(body, dir1, dir2);
  if (segments.length === 0) return null;
  const corners = collectSharedCorners2D(segments);
  const minBoundaryDist = Math.min(...segments.map(seg => closestPointOnSegment2D(u, v, seg).dist));
  const inscribedSafeD = Math.floor(2 * (minBoundaryDist - HOLE_TANGENT_SAFE_CLEARANCE_MM) * 10) / 10;

  for (const corner of corners) {
    const hitA = closestPointOnSegment2D(u, v, corner.segA);
    const hitB = closestPointOnSegment2D(u, v, corner.segB);
    const cornerDist = Math.hypot(u - corner.vx, v - corner.vy);
    if (
      hitA.dist < radius + HOLE_TANGENT_TOLERANCE_MM &&
      hitB.dist < radius + HOLE_TANGENT_TOLERANCE_MM &&
      cornerDist >= radius - HOLE_TANGENT_TOLERANCE_MM
    ) {
      const swallowD = Math.ceil((2 * (cornerDist + HOLE_TANGENT_SAFE_CLEARANCE_MM)) * 10) / 10;
      const swallowR = swallowD / 2;
      // Swallowing a corner (`swallowD > curD`) is only valid for a localized single-corner notch
      // (e.g. (3, 3) Ø8 on 64×32 -> Ø9). Never propose `swallowD >= curD` when swallowing would
      // reach any other corner or cross any non-incident boundary edge (e.g. Ø50 on 40×40 box, #2028).
      const canSwallowSingleCorner =
        corners.every(other => other === corner || Math.hypot(u - other.vx, v - other.vy) > swallowR + HOLE_TANGENT_SAFE_CLEARANCE_MM) &&
        segments.every(seg => seg === corner.segA || seg === corner.segB || closestPointOnSegment2D(u, v, seg).dist > swallowR + HOLE_TANGENT_SAFE_CLEARANCE_MM);
      const keepWallR = Math.min(minBoundaryDist, Math.max(hitA.dist, hitB.dist)) - HOLE_TANGENT_SAFE_CLEARANCE_MM;
      const keepWallD = Math.floor(2 * keepWallR * 10) / 10;
      if (!canSwallowSingleCorner) {
        if (keepWallD >= 0.5 && keepWallD < curD) {
          return { fieldKey, value: keepWallD };
        }
        continue;
      }
      if (keepWallD >= 0.5 && Math.abs(curD - keepWallD) < Math.abs(swallowD - curD)) {
        return { fieldKey, value: keepWallD };
      }
      return { fieldKey, value: swallowD };
    }
  }

  for (const seg of segments) {
    const hit = closestPointOnSegment2D(u, v, seg);
    if (Math.abs(hit.dist - radius) < HOLE_TANGENT_TOLERANCE_MM) {
      const safeR = Math.max(0.25, Math.min(minBoundaryDist, hit.dist) - HOLE_TANGENT_SAFE_CLEARANCE_MM);
      return { fieldKey, value: Math.round(safeR * 2 * 100) / 100 };
    }
  }

  // Oversize hole that exceeds the entry face's inscribed diameter or removes the entire solid (#2028):
  // always propose an inscribed single-solid safe maximum strictly smaller than the rejected diameter.
  if (radius >= minBoundaryDist - HOLE_TANGENT_TOLERANCE_MM && inscribedSafeD >= 0.5 && inscribedSafeD < curD) {
    return { fieldKey, value: inscribedSafeD };
  }
  return null;
}

/**
 * Collects exact inward cut depths (mm > 0.1) from a single picked planar face on a solid body
 * where the advancing planar cut would become tangent (`0.00 mm` generator-line contact) to a
 * cylindrical face whose axis is parallel to the cut plane (e.g. `starterDoc()` `+X` face at
 * `X = 64` cutting inward `28 mm` to `X = 36`, hitting the `Ø8` hole centered at `(32, 16)` with `R = 4`).
 */
export function collectPlanarCutCylinderTangentDepths(ctx: Ctx): number[] {
  if (ctx.selection.faces.length !== 1 || (ctx.selection.sketches?.length ?? 0) > 0) {
    return [];
  }
  const pick = ctx.selection.faces[0];
  const body = ctx.bodies[pick.body];
  const face = body?.mesh.faces[pick.face];
  if (!body || !face) return [];
  const exactPlane = face.exact?.kind === 'plane' ? face.exact : null;
  if (!exactPlane && face.kind !== 'plane') return [];

  const nOut = unit3(exactPlane ? exactPlane.n : face.normal);
  if (!nOut) return [];
  const origin: readonly number[] = exactPlane ? exactPlane.o : face.centroid;
  const inward: Vec3 = [-nOut[0], -nOut[1], -nOut[2]];

  const positions = body.mesh.positions;
  const faceOfVertex = body.mesh.faceOfVertex;
  const vertCount = Math.min(faceOfVertex.length, Math.floor(positions.length / 3));

  const depths: number[] = [];
  const addDepth = (d: number) => {
    if (!Number.isFinite(d) || d <= 0.1) return;
    const rounded = Math.round(d * 1e4) / 1e4;
    if (depths.some(existing => Math.abs(existing - rounded) < 1e-3)) return;
    depths.push(rounded);
  };

  for (const cf of body.mesh.faces) {
    if (cf.exact?.kind !== 'cylinder') continue;
    const r = cf.exact.r;
    if (!Number.isFinite(r) || r <= 0) continue;
    const axis = unit3(cf.exact.a);
    if (!axis) continue;
    // Cylinder generators are parallel to the advancing cut plane iff `axis ⟂ inward`.
    if (Math.abs(dot3(axis, inward)) > 1e-3) continue;

    let faceDMin = Infinity;
    let faceDMax = -Infinity;
    for (let vi = 0; vi < vertCount; vi++) {
      if (faceOfVertex[vi] !== cf.index) continue;
      const px = positions[vi * 3] - origin[0];
      const py = positions[vi * 3 + 1] - origin[1];
      const pz = positions[vi * 3 + 2] - origin[2];
      const d = px * inward[0] + py * inward[1] + pz * inward[2];
      if (d < faceDMin) faceDMin = d;
      if (d > faceDMax) faceDMax = d;
    }
    const hasExtent = faceDMax >= faceDMin;
    const extentSlack = Math.max(0.15, 0.3 * r);

    const relAxis: Vec3 = [
      cf.exact.c[0] - origin[0],
      cf.exact.c[1] - origin[1],
      cf.exact.c[2] - origin[2],
    ];
    const dAxis = dot3(relAxis, inward);
    for (const candidate of [dAxis - r, dAxis + r]) {
      if (hasExtent && (candidate < faceDMin - extentSlack || candidate > faceDMax + extentSlack)) {
        continue;
      }
      addDepth(candidate);
    }
  }

  depths.sort((a, b) => a - b);
  return depths;
}

/**
 * Prevents interactive Reverse `Extrude` (`op = 'cut'`) drags/sliders/steppers on a picked planar
 * face from landing on an exact zero-thickness cylinder-tangent wall (`|depth - d_tan| < 0.08 mm`),
 * nudging by `±0.25 mm` according to drag direction (`prevDepth -> nextDepth`).
 */
export function avoidPlanarCutCylinderTangencyOnDrag(opts: {
  readonly cmd: Pick<Command, 'id'>;
  readonly ctx: Ctx;
  readonly prevDepth: number;
  readonly nextDepth: number;
}): { depth: number; nudged: boolean } {
  const { cmd, ctx, prevDepth, nextDepth } = opts;
  if (cmd.id !== 'extrude' || !Number.isFinite(nextDepth) || nextDepth <= 0) {
    return { depth: nextDepth, nudged: false };
  }
  const tangentDepths = collectPlanarCutCylinderTangentDepths(ctx);
  if (tangentDepths.length === 0) {
    return { depth: nextDepth, nudged: false };
  }
  for (const dTan of tangentDepths) {
    if (Math.abs(nextDepth - dTan) >= HOLE_TANGENT_TOLERANCE_MM) continue;
    // Dragging backward from deeper notch (`prevDepth > dTan + tol`) stays notched (`dTan + 0.25`);
    // dragging inward from shallower wall (`prevDepth <= dTan + tol`) keeps a solid `0.25 mm` wall (`dTan - 0.25`).
    const target =
      Number.isFinite(prevDepth) && prevDepth > dTan + HOLE_TANGENT_TOLERANCE_MM
        ? dTan + HOLE_TANGENT_SAFE_CLEARANCE_MM
        : Math.max(0.1, dTan - HOLE_TANGENT_SAFE_CLEARANCE_MM);
    return { depth: Math.round(target * 1e4) / 1e4, nudged: true };
  }
  return { depth: nextDepth, nudged: false };
}

/**
 * Resolves a deterministic 1-click safe planar-cut depth when a manually typed `Extrude` (`op = 'cut'`)
 * distance lands on exact cylinder tangency (e.g. `28 mm -> 28.25 mm`).
 */
export function resolveNearestSafePlanarCutDepth(ctx: Ctx, depth: number): number | null {
  if (!Number.isFinite(depth) || depth <= 0) return null;
  const tangentDepths = collectPlanarCutCylinderTangentDepths(ctx);
  for (const dTan of tangentDepths) {
    if (Math.abs(depth - dTan) < HOLE_TANGENT_TOLERANCE_MM) {
      return Math.round((dTan + HOLE_TANGENT_SAFE_CLEARANCE_MM) * 1e4) / 1e4;
    }
  }
  return null;
}
