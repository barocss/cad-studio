export interface DialogRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

export interface DialogClampOptions {
  readonly margin?: number;
  readonly centerIfClipped?: boolean;
}

export interface ClampedDialogPosition {
  readonly left: number;
  readonly top: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly wasClamped: boolean;
  readonly wasCentered: boolean;
}

export interface DialogOverflowReport {
  readonly overflowLeft: number;
  readonly overflowTop: number;
  readonly overflowRight: number;
  readonly overflowBottom: number;
  readonly isClipped: boolean;
}

const DEFAULT_VIEWPORT_MARGIN = 16;

function normalizePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeFinite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function detectDialogOverflow(
  dialog: DialogRect,
  viewport: ViewportSize,
  margin = DEFAULT_VIEWPORT_MARGIN,
): DialogOverflowReport {
  const safeMargin = Math.max(0, normalizeFinite(margin, DEFAULT_VIEWPORT_MARGIN));
  const vw = normalizePositive(viewport.width, 1280);
  const vh = normalizePositive(viewport.height, 720);
  const left = normalizeFinite(dialog.left, 0);
  const top = normalizeFinite(dialog.top, 0);
  const width = normalizePositive(dialog.width, 0);
  const height = normalizePositive(dialog.height, 0);

  const overflowLeft = Math.max(0, safeMargin - left);
  const overflowTop = Math.max(0, safeMargin - top);
  const overflowRight = Math.max(0, left + width - (vw - safeMargin));
  const overflowBottom = Math.max(0, top + height - (vh - safeMargin));

  return {
    overflowLeft,
    overflowTop,
    overflowRight,
    overflowBottom,
    isClipped: overflowLeft > 0 || overflowTop > 0 || overflowRight > 0 || overflowBottom > 0,
  };
}

export function clampDialogToViewport(
  dialog: DialogRect,
  viewport: ViewportSize,
  options: DialogClampOptions = {},
): ClampedDialogPosition {
  const margin = Math.max(0, normalizeFinite(options.margin ?? DEFAULT_VIEWPORT_MARGIN, DEFAULT_VIEWPORT_MARGIN));
  const centerIfClipped = options.centerIfClipped ?? true;

  const vw = normalizePositive(viewport.width, 1280);
  const vh = normalizePositive(viewport.height, 720);
  const maxWidth = Math.max(120, vw - margin * 2);
  const maxHeight = Math.max(120, vh - margin * 2);

  const effectiveWidth = Math.min(normalizePositive(dialog.width, 0), maxWidth);
  const effectiveHeight = Math.min(normalizePositive(dialog.height, 0), maxHeight);
  const rawLeft = normalizeFinite(dialog.left, 0);
  const rawTop = normalizeFinite(dialog.top, 0);

  const overflow = detectDialogOverflow(
    { left: rawLeft, top: rawTop, width: effectiveWidth, height: effectiveHeight },
    { width: vw, height: vh },
    margin,
  );

  if (overflow.isClipped && centerIfClipped) {
    const centeredLeft = Math.round((vw - effectiveWidth) / 2);
    const centeredTop = Math.round((vh - effectiveHeight) / 2);
    return {
      left: Math.max(margin, centeredLeft),
      top: Math.max(margin, centeredTop),
      maxWidth,
      maxHeight,
      wasClamped: true,
      wasCentered: true,
    };
  }

  const maxLeft = Math.max(margin, vw - margin - effectiveWidth);
  const maxTop = Math.max(margin, vh - margin - effectiveHeight);
  const clampedLeft = Math.min(Math.max(rawLeft, margin), maxLeft);
  const clampedTop = Math.min(Math.max(rawTop, margin), maxTop);

  return {
    left: Math.round(clampedLeft),
    top: Math.round(clampedTop),
    maxWidth,
    maxHeight,
    wasClamped: clampedLeft !== rawLeft || clampedTop !== rawTop,
    wasCentered: false,
  };
}

export function buildCenteredDialogStyle(
  dialogWidth: number,
  dialogHeight: number,
  viewport: ViewportSize,
  margin = DEFAULT_VIEWPORT_MARGIN,
): {
  readonly position: 'fixed';
  readonly left: string;
  readonly top: string;
  readonly maxWidth: string;
  readonly maxHeight: string;
  readonly overflow: 'auto';
} {
  const clamped = clampDialogToViewport(
    {
      left: (viewport.width - dialogWidth) / 2,
      top: (viewport.height - dialogHeight) / 2,
      width: dialogWidth,
      height: dialogHeight,
    },
    viewport,
    { margin, centerIfClipped: true },
  );

  return {
    position: 'fixed',
    left: `${clamped.left}px`,
    top: `${clamped.top}px`,
    maxWidth: `${clamped.maxWidth}px`,
    maxHeight: `${clamped.maxHeight}px`,
    overflow: 'auto',
  };
}
