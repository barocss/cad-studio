export type FontScaleToken = 'caption' | 'ui' | 'body' | 'title';

export const INTEGER_FONT_SCALE_PX: Readonly<Record<FontScaleToken, number>> = {
  caption: 11,
  ui: 12,
  body: 13,
  title: 14,
};

export type ZLayerToken = 'canvas' | 'hud' | 'panel' | 'popover' | 'modal' | 'toast';

export const SEMANTIC_Z_INDEX: Readonly<Record<ZLayerToken, number>> = {
  canvas: 0,
  hud: 10,
  panel: 20,
  popover: 30,
  modal: 40,
  toast: 50,
};

export interface FontSizeNormalizationResult {
  readonly originalPx: number;
  readonly normalizedPx: number;
  readonly token: FontScaleToken;
  readonly wasAdjusted: boolean;
}

export interface DialogPrimitiveProps {
  readonly role: 'dialog';
  readonly 'aria-modal': true;
  readonly 'aria-label': string;
  readonly tabIndex: -1;
}

export function normalizeFontSizePx(rawPx: number): FontSizeNormalizationResult {
  const safeValue = Number.isFinite(rawPx) ? rawPx : INTEGER_FONT_SCALE_PX.ui;
  const rounded = Math.round(safeValue);
  const clamped = Math.min(Math.max(rounded, INTEGER_FONT_SCALE_PX.caption), INTEGER_FONT_SCALE_PX.title);

  let token: FontScaleToken = 'ui';
  if (clamped <= INTEGER_FONT_SCALE_PX.caption) {
    token = 'caption';
  } else if (clamped === INTEGER_FONT_SCALE_PX.ui) {
    token = 'ui';
  } else if (clamped === INTEGER_FONT_SCALE_PX.body) {
    token = 'body';
  } else {
    token = 'title';
  }

  return {
    originalPx: rawPx,
    normalizedPx: clamped,
    token,
    wasAdjusted: rawPx !== clamped,
  };
}

export function mapLegacyZIndexToLayer(rawZIndex: number): ZLayerToken {
  if (!Number.isFinite(rawZIndex) || rawZIndex <= 0) return 'canvas';
  if (rawZIndex <= SEMANTIC_Z_INDEX.hud) return 'hud';
  if (rawZIndex <= SEMANTIC_Z_INDEX.panel) return 'panel';
  if (rawZIndex <= SEMANTIC_Z_INDEX.popover) return 'popover';
  if (rawZIndex <= SEMANTIC_Z_INDEX.modal) return 'modal';
  return 'toast';
}

export function getSemanticZIndex(layer: ZLayerToken): number {
  return SEMANTIC_Z_INDEX[layer];
}

export function createDialogPrimitiveProps(label: string): DialogPrimitiveProps {
  return {
    role: 'dialog',
    'aria-modal': true,
    'aria-label': label,
    tabIndex: -1,
  };
}

export function handleDialogPrimitiveEscape(key: string, onClose: () => void): boolean {
  if (key === 'Escape') {
    onClose();
    return true;
  }
  return false;
}
