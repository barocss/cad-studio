export type SketchToolHotkeyTarget = 'line' | 'circle' | 'inspect';

export interface RectCheckResult {
  readonly valid: boolean;
  readonly width: number;
  readonly height: number;
  readonly reason?: 'DEGENERATE_ZERO_AREA';
}

export const DEFAULT_MIN_RECT_SPAN_MM = 0.01;

/**
 * Rejects zero-width or zero-height degenerate sketch rectangles (such as 11x0 or 0x0)
 * before they enter the sketch document or undo history.
 */
export function validateSketchRectangle(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minSpanMm: number = DEFAULT_MIN_RECT_SPAN_MM,
): RectCheckResult {
  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < minSpanMm ||
    height < minSpanMm
  ) {
    return { valid: false, width, height, reason: 'DEGENERATE_ZERO_AREA' };
  }
  return { valid: true, width, height };
}

/**
 * Maps sketch hotkeys (L, C, I) consistently even when focus moves to the model tree.
 */
export function resolveSketchToolHotkey(key: string): SketchToolHotkeyTarget | null {
  const lower = key.trim().toLowerCase();
  if (lower === 'l') return 'line';
  if (lower === 'c') return 'circle';
  if (lower === 'i') return 'inspect';
  return null;
}
