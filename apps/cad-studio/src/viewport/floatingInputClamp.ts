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
  const margin = Math.max(8, Number.isFinite(input.marginPx) ? input.marginPx! : 12);
  let x = Number.isFinite(input.preferredX) ? input.preferredX : margin;
  let y = Number.isFinite(input.preferredY) ? input.preferredY : margin;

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
