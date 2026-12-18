export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloatingInputClampInput {
  preferredX: number;
  preferredY: number;
  inputWidth: number;
  inputHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  topLeftToolbarRect: Rect2D;
  rightDialogRect?: Rect2D | null;
  marginPx?: number;
}

export function clampFloatingInputPosition(
  input: FloatingInputClampInput,
): { x: number; y: number } {
  if (!Number.isFinite(input.preferredX) || !Number.isFinite(input.preferredY)) {
    throw new RangeError('floatingInput.invalidBounds: preferred position must be finite numbers');
  }
  if (
    !Number.isFinite(input.inputWidth) || input.inputWidth <= 0 ||
    !Number.isFinite(input.inputHeight) || input.inputHeight <= 0 ||
    !Number.isFinite(input.viewportWidth) || input.viewportWidth <= 0 ||
    !Number.isFinite(input.viewportHeight) || input.viewportHeight <= 0
  ) {
    throw new RangeError('floatingInput.invalidBounds: dimensions and viewport bounds must be positive finite numbers');
  }
  const margin = input.marginPx ?? 12;
  if (!Number.isFinite(margin) || margin < 0) {
    throw new RangeError('floatingInput.invalidMargin: marginPx must be a non-negative finite number');
  }

  let x = input.preferredX;
  let y = input.preferredY;

  const maxRight = input.rightDialogRect
    ? Math.max(margin, input.rightDialogRect.x - margin - input.inputWidth)
    : Math.max(margin, input.viewportWidth - margin - input.inputWidth);

  x = Math.min(Math.max(margin, x), maxRight);
  y = Math.min(
    Math.max(margin, y),
    Math.max(margin, input.viewportHeight - margin - input.inputHeight),
  );

  const overlapsTopLeft =
    x < input.topLeftToolbarRect.x + input.topLeftToolbarRect.width + margin &&
    x + input.inputWidth > input.topLeftToolbarRect.x - margin &&
    y < input.topLeftToolbarRect.y + input.topLeftToolbarRect.height + margin &&
    y + input.inputHeight > input.topLeftToolbarRect.y - margin;

  if (overlapsTopLeft) {
    y = input.topLeftToolbarRect.y + input.topLeftToolbarRect.height + margin;
  }

  return { x, y };
}
