export type SketchDragDrawTool = 'rectangle' | 'circle' | 'slot';

export interface SketchDragDrawState {
  tool: SketchDragDrawTool;
  start: [number, number];
  started: boolean;
}

export const SKETCH_DRAG_DRAW_THRESHOLD_PX = 6;

export function isSketchDragDrawTool(tool: string | undefined): tool is SketchDragDrawTool {
  return tool === 'rectangle' || tool === 'circle' || tool === 'slot';
}

/** Proportional default slot radius (25% of center-to-center length; supports sub-millimeter zoomed-in slots down to 0.01 mm). */
export function defaultSlotRadius(a: readonly number[], b: readonly number[]): number {
  const len = Math.hypot((b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0));
  if (len > 0 && len < 8) {
    return Math.max(0.01, Math.round(len * 0.25 * 10000) / 10000);
  }
  return Math.max(2, Math.min(20, Math.round(len * 0.25 * 2) / 2));
}

/**
 * Computes a strictly positive slot radius from a cursor point relative to slot centerline `a -> b`.
 * Never returns `0` even when the cursor snaps collinearly onto the centerline (#683).
 */
export function computeSlotRadiusFromPoint(
  a: readonly number[],
  b: readonly number[],
  point: readonly number[],
  snapped: boolean,
  step = 1,
): number {
  const x = (b[0] ?? 0) - (a[0] ?? 0);
  const y = (b[1] ?? 0) - (a[1] ?? 0);
  const length = Math.hypot(x, y) || 1;
  const offset = Math.abs(((point[0] ?? 0) - (a[0] ?? 0)) * y - ((point[1] ?? 0) - (a[1] ?? 0)) * x) / length;
  const halfStep = step > 0 ? Math.min(0.5, step * 0.5) : 0.001;
  const minR = Math.max(0.01, halfStep);
  if (snapped) {
    return offset >= 0.01 ? offset : defaultSlotRadius(a, b);
  }
  return Math.max(minR, Math.round(Math.round(offset / halfStep) * halfStep * 10000) / 10000);
}

/** Resolves a non-zero preview radius while dragging stage 1 of a slot so inspector/labels never show width `0` (#683). */
export function resolveSlotPreviewRadius(
  a: readonly number[],
  b: readonly number[],
  currentRadius: number,
): number {
  if (Number.isFinite(currentRadius) && currentRadius > 1e-4) return currentRadius;
  const len = Math.hypot((b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0));
  return len > 1e-4 ? defaultSlotRadius(a, b) : 0;
}

export function shouldBeginSketchDragDraw(
  state: SketchDragDrawState | undefined,
  tool: string | undefined,
  drafting: boolean,
  buttons: number,
  x0: number | undefined,
  y0: number | undefined,
  x: number,
  y: number,
): boolean {
  if (!state || state.started || drafting || buttons !== 1 || state.tool !== tool) return false;
  if (x0 === undefined || y0 === undefined) return false;
  return Math.hypot(x - x0, y - y0) > SKETCH_DRAG_DRAW_THRESHOLD_PX;
}
