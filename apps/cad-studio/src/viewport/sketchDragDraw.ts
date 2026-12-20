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
