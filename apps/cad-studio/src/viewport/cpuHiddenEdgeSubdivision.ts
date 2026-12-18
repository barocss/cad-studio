export interface ScreenPointDepth {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface VisibleEdgeSubsegment {
  readonly start: ScreenPointDepth;
  readonly end: ScreenPointDepth;
}

export const DEFAULT_EDGE_STEP_PX = 6;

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
  start: ScreenPointDepth,
  end: ScreenPointDepth,
  sampleDepth: (x: number, y: number) => number,
  stepPx: number = DEFAULT_EDGE_STEP_PX,
): VisibleEdgeSubsegment[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthPx = Math.hypot(dx, dy);
  const safeStep = Math.max(2, Number.isFinite(stepPx) ? stepPx : DEFAULT_EDGE_STEP_PX);
  const count = Math.max(1, Math.ceil(lengthPx / safeStep));
  const visible: VisibleEdgeSubsegment[] = [];

  for (let i = 0; i < count; i += 1) {
    const t0 = i / count;
    const t1 = (i + 1) / count;
    const tm = (t0 + t1) * 0.5;
    const mx = start.x + dx * tm;
    const my = start.y + dy * tm;
    const mz = start.z + (end.z - start.z) * tm;
    const bufferZ = sampleDepth(mx, my);
    const tol = computeHiddenEdgeDepthTolerance(mz);
    if (!Number.isFinite(bufferZ) || mz <= bufferZ + tol) {
      visible.push({
        start: { x: start.x + dx * t0, y: start.y + dy * t0, z: start.z + (end.z - start.z) * t0 },
        end: { x: start.x + dx * t1, y: start.y + dy * t1, z: start.z + (end.z - start.z) * t1 },
      });
    }
  }
  return visible;
}
