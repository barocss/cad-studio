export interface ScreenPointDepth {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface VisibleEdgeSubsegment {
  readonly start: ScreenPointDepth;
  readonly end: ScreenPointDepth;
}

export interface ScreenClipBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export const DEFAULT_EDGE_STEP_PX = 6;
export const MAX_EDGE_SUBDIVISIONS = 1024;

/**
 * Clips a 3D world-space segment `[p0, p1]` against the camera near plane
 * `(p - eye) · forward >= nearZ` so perspective division never explodes (`z -> 0+`)
 * into gigapixel screen coordinates and V8 OOM array allocations (#1118).
 */
export function clipSegmentToNearPlane3D(
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  z0: number,
  z1: number,
  nearZ: number,
): { readonly a: [number, number, number]; readonly b: [number, number, number]; readonly za: number; readonly zb: number } | null {
  if (!Number.isFinite(z0) || !Number.isFinite(z1) || !Number.isFinite(nearZ)) return null;
  if (z0 < nearZ && z1 < nearZ) return null;
  let a: [number, number, number] = [p0[0], p0[1], p0[2]];
  let b: [number, number, number] = [p1[0], p1[1], p1[2]];
  let za = z0;
  let zb = z1;
  if (z0 < nearZ) {
    const t = (nearZ - z0) / (z1 - z0);
    a = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
    za = nearZ;
  } else if (z1 < nearZ) {
    const t = (nearZ - z0) / (z1 - z0);
    b = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
    zb = nearZ;
  }
  return { a, b, za, zb };
}

/**
 * 2D Liang–Barsky screen-bounds clipper with perspective-correct `1/z` interpolation
 * (or linear `z` interpolation when `ortho` is true, #1887).
 */
export function clipScreenSegmentToBounds(
  start: ScreenPointDepth,
  end: ScreenPointDepth,
  bounds: ScreenClipBounds,
  ortho = false,
): { readonly start: ScreenPointDepth; readonly end: ScreenPointDepth } | null {
  if (
    !Number.isFinite(start.x) || !Number.isFinite(start.y) || !Number.isFinite(start.z) || (!ortho && start.z <= 0) ||
    !Number.isFinite(end.x) || !Number.isFinite(end.y) || !Number.isFinite(end.z) || (!ortho && end.z <= 0)
  ) {
    return null;
  }
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  let t0 = 0;
  let t1 = 1;
  const clipTest = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    !clipTest(-dx, start.x - bounds.minX) ||
    !clipTest(dx, bounds.maxX - start.x) ||
    !clipTest(-dy, start.y - bounds.minY) ||
    !clipTest(dy, bounds.maxY - start.y)
  ) {
    return null;
  }
  const invZ0 = ortho ? 0 : 1 / start.z;
  const invZ1 = ortho ? 0 : 1 / end.z;
  const evalAt = (t: number): ScreenPointDepth => ({
    x: start.x + dx * t,
    y: start.y + dy * t,
    z: ortho ? start.z + (end.z - start.z) * t : 1 / (invZ0 + (invZ1 - invZ0) * t),
  });
  return {
    start: t0 > 0 ? evalAt(t0) : start,
    end: t1 < 1 ? evalAt(t1) : end,
  };
}

/**
 * Computes a tighter depth tolerance than the legacy 1% heuristic so thin overlapping
 * parts do not let hidden rear edges bleed through foreground faces.
 */
export function computeHiddenEdgeDepthTolerance(midZ: number): number {
  return Math.max(0.15, Math.abs(midZ) * 0.003);
}

/**
 * Subdivides a screen-space edge segment into small intervals and keeps only the
 * visible sub-segments whose midpoints pass the depth buffer test.
 */
export function clipHiddenEdgeSegment(
  rawStart: ScreenPointDepth,
  rawEnd: ScreenPointDepth,
  sampleDepth: (x: number, y: number) => number,
  stepPx: number = DEFAULT_EDGE_STEP_PX,
  bounds?: ScreenClipBounds,
  ortho = false,
): VisibleEdgeSubsegment[] {
  if (
    !Number.isFinite(rawStart.x) || !Number.isFinite(rawStart.y) || !Number.isFinite(rawStart.z) || (!ortho && rawStart.z <= 0) ||
    !Number.isFinite(rawEnd.x) || !Number.isFinite(rawEnd.y) || !Number.isFinite(rawEnd.z) || (!ortho && rawEnd.z <= 0)
  ) {
    return [];
  }
  const clipped = bounds ? clipScreenSegmentToBounds(rawStart, rawEnd, bounds, ortho) : { start: rawStart, end: rawEnd };
  if (!clipped) return [];
  const { start, end } = clipped;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthPx = Math.hypot(dx, dy);
  if (!Number.isFinite(lengthPx)) return [];
  const safeStep = Math.max(2, Number.isFinite(stepPx) ? stepPx : DEFAULT_EDGE_STEP_PX);
  const count = Math.min(MAX_EDGE_SUBDIVISIONS, Math.max(1, Math.ceil(lengthPx / safeStep)));
  const invZ0 = ortho ? 0 : 1 / start.z;
  const invZ1 = ortho ? 0 : 1 / end.z;
  const zAt = (t: number) => (ortho ? start.z + (end.z - start.z) * t : 1 / (invZ0 + (invZ1 - invZ0) * t));
  const visible: VisibleEdgeSubsegment[] = [];
  let openT0: number | null = null;

  for (let i = 0; i < count; i += 1) {
    const t0 = i / count;
    const t1 = (i + 1) / count;
    const tm = (t0 + t1) * 0.5;
    const mx = start.x + dx * tm;
    const my = start.y + dy * tm;
    const mz = zAt(tm);
    const bufferZ = sampleDepth(mx, my);
    const tol = computeHiddenEdgeDepthTolerance(mz);
    const isVis = !Number.isFinite(bufferZ) || mz <= bufferZ + tol;
    if (isVis) {
      if (openT0 === null) openT0 = t0;
    } else if (openT0 !== null) {
      visible.push({
        start: { x: start.x + dx * openT0, y: start.y + dy * openT0, z: zAt(openT0) },
        end: { x: start.x + dx * t0, y: start.y + dy * t0, z: zAt(t0) },
      });
      openT0 = null;
    }
  }
  if (openT0 !== null) {
    visible.push({
      start: { x: start.x + dx * openT0, y: start.y + dy * openT0, z: zAt(openT0) },
      end: { x: end.x, y: end.y, z: end.z },
    });
  }
  return visible;
}
