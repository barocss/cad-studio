export type DrawingSheetModeLocale = 'en' | 'ko';

export type DrawingSheetSize = 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'LETTER' | 'TABLOID';

export type DrawingSheetMode = 'standard' | 'iso128-production';

export interface DrawingModeTransitionPlan {
  readonly nextMode: DrawingSheetMode;
  readonly sheetSize: DrawingSheetSize;
  readonly requiresConfirmation: boolean;
  readonly preservesExistingAnnotations: boolean;
  readonly notice: string | null;
}

export interface DetailSegment2D {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface DetailViewProjectionResult {
  readonly hasGeometry: boolean;
  readonly magnification: number;
  readonly radius: number;
  readonly label: string;
  readonly segments: readonly DetailSegment2D[];
  readonly emptyReason: string | null;
}

export const DRAWING_DEFAULT_SHEET_SIZE: DrawingSheetSize = 'A4';

export const DRAWING_MODE_LABELS: Record<
  DrawingSheetModeLocale,
  {
    readonly modeSwitchNotice: string;
    readonly emptyDetailNotice: string;
    readonly detailLabelPrefix: string;
  }
> = {
  en: {
    modeSwitchNotice: 'Switching to ISO 128 sheet keeps existing dimensions and sections visible.',
    emptyDetailNotice: 'No geometry intersects the selected detail circle.',
    detailLabelPrefix: 'DETAIL',
  },
  ko: {
    modeSwitchNotice: 'ISO 128 시트로 전환해도 기존 치수와 단면이 유지됩니다.',
    emptyDetailNotice: '선택한 상세 원 영역 안에 투영 형상이 없습니다.',
    detailLabelPrefix: '상세',
  },
};

export function syncVectorExportSheetSize(
  activeSheetSize: DrawingSheetSize | null | undefined,
  vectorExportSheetSize?: DrawingSheetSize | null,
): DrawingSheetSize {
  if (activeSheetSize) {
    return activeSheetSize;
  }
  return vectorExportSheetSize ?? DRAWING_DEFAULT_SHEET_SIZE;
}

export function planDrawingModeTransition(
  currentMode: DrawingSheetMode,
  requestedAction: 'add-detail-view' | 'switch-to-standard' | 'switch-to-iso128',
  activeSheetSize: DrawingSheetSize = DRAWING_DEFAULT_SHEET_SIZE,
  locale: DrawingSheetModeLocale = 'en',
): DrawingModeTransitionPlan {
  const labels = DRAWING_MODE_LABELS[locale];
  if (requestedAction === 'add-detail-view') {
    return {
      nextMode: currentMode,
      sheetSize: activeSheetSize,
      requiresConfirmation: false,
      preservesExistingAnnotations: true,
      notice: null,
    };
  }
  if (requestedAction === 'switch-to-standard') {
    return {
      nextMode: 'standard',
      sheetSize: activeSheetSize,
      requiresConfirmation: false,
      preservesExistingAnnotations: true,
      notice: null,
    };
  }
  return {
    nextMode: 'iso128-production',
    sheetSize: activeSheetSize,
    requiresConfirmation: currentMode !== 'iso128-production',
    preservesExistingAnnotations: true,
    notice: currentMode !== 'iso128-production' ? labels.modeSwitchNotice : null,
  };
}

export function computeDetailViewProjection(
  sourceSegments: readonly DetailSegment2D[],
  center: readonly [number, number],
  sourceRadius: number,
  magnification: number,
  detailLetter = 'A',
  locale: DrawingSheetModeLocale = 'en',
): DetailViewProjectionResult {
  const safeRadius = Number.isFinite(sourceRadius) && sourceRadius > 0 ? sourceRadius : 1;
  const safeMag = Number.isFinite(magnification) && magnification > 0 ? magnification : 2;
  const [cx, cy] = center;
  const targetRadius = safeRadius * safeMag;
  const labelPrefix = DRAWING_MODE_LABELS[locale].detailLabelPrefix;
  const label = `${labelPrefix} ${detailLetter} · ${safeMag}:1`;

  const projected: DetailSegment2D[] = [];
  for (const seg of sourceSegments) {
    const dx1 = seg.x1 - cx;
    const dy1 = seg.y1 - cy;
    const dx2 = seg.x2 - cx;
    const dy2 = seg.y2 - cy;
    const d1 = Math.hypot(dx1, dy1);
    const d2 = Math.hypot(dx2, dy2);

    const mx = (dx1 + dx2) * 0.5;
    const my = (dy1 + dy2) * 0.5;
    const dm = Math.hypot(mx, my);

    if (d1 <= safeRadius || d2 <= safeRadius || dm <= safeRadius) {
      projected.push({
        x1: dx1 * safeMag,
        y1: dy1 * safeMag,
        x2: dx2 * safeMag,
        y2: dy2 * safeMag,
      });
    }
  }

  return {
    hasGeometry: projected.length > 0,
    magnification: safeMag,
    radius: targetRadius,
    label,
    segments: projected,
    emptyReason: projected.length > 0 ? null : DRAWING_MODE_LABELS[locale].emptyDetailNotice,
  };
}
