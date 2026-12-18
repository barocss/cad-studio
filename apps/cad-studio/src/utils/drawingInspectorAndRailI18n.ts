export type DrawingUiLocale = 'en' | 'ko';

export type DrawingToolRailId =
  | 'select'
  | 'fit-sheet'
  | 'linear-dim'
  | 'radial-dim'
  | 'leader-note'
  | 'section-line'
  | 'detail-circle'
  | 'surface-roughness';

export type DrawingInspectorSectionId =
  | 'sheet-setup'
  | 'views-and-details'
  | 'annotations'
  | 'export';

export type DrawingControlGroupKey = 'detail' | 'break' | 'check' | 'export' | 'sheet';

export interface DrawingToolRailItem {
  readonly id: DrawingToolRailId;
  readonly title: string;
  readonly ariaLabel: string;
}

export interface DrawingInspectorSectionState {
  readonly id: DrawingInspectorSectionId;
  readonly expanded: boolean;
}

export interface RecoveryBannerLayout {
  readonly avoidsAutoDimension: boolean;
  readonly topOffsetPx: number;
  readonly rightOffsetPx: number;
}

export interface DrawingTransientOverlayState {
  readonly activeTool: DrawingToolRailId;
  readonly snapMarker: readonly [number, number] | null;
}

export const DRAWING_TOOL_RAIL_LABELS: Record<
  DrawingUiLocale,
  Record<DrawingToolRailId, string>
> = {
  en: {
    select: 'Select',
    'fit-sheet': 'Fit sheet',
    'linear-dim': 'Linear dimension',
    'radial-dim': 'Radial dimension',
    'leader-note': 'Leader note',
    'section-line': 'Section line',
    'detail-circle': 'Detail view',
    'surface-roughness': 'Surface roughness',
  },
  ko: {
    select: '선택',
    'fit-sheet': '시트 맞춤',
    'linear-dim': '선형 치수',
    'radial-dim': '반지름 치수',
    'leader-note': '지시선 메모',
    'section-line': '단면선',
    'detail-circle': '상세도',
    'surface-roughness': '표면 거칠기',
  },
};

export const DRAWING_INSPECTION_CSV_DISABLED_REASON: Record<DrawingUiLocale, string> = {
  en: 'Add at least one inspection dimension to export CSV.',
  ko: '검사 CSV를 내보내려면 검사 치수를 1개 이상 추가하세요.',
};

export const DRAWING_DEDUPED_CONTROL_MAP: Record<DrawingControlGroupKey, string> = {
  detail: 'views-and-details.detail-view',
  break: 'views-and-details.break-view',
  check: 'header.drawing-check',
  export: 'export.primary-export',
  sheet: 'footer.sheet-switcher',
};

export const DEFAULT_DRAWING_INSPECTOR_SECTIONS: readonly DrawingInspectorSectionState[] = [
  { id: 'sheet-setup', expanded: true },
  { id: 'views-and-details', expanded: false },
  { id: 'annotations', expanded: false },
  { id: 'export', expanded: false },
];

export function getDrawingToolRailItems(locale: DrawingUiLocale): readonly DrawingToolRailItem[] {
  const dict = DRAWING_TOOL_RAIL_LABELS[locale];
  const order: readonly DrawingToolRailId[] = [
    'select',
    'fit-sheet',
    'linear-dim',
    'radial-dim',
    'leader-note',
    'section-line',
    'detail-circle',
    'surface-roughness',
  ];
  return order.map((id) => ({
    id,
    title: dict[id],
    ariaLabel: dict[id],
  }));
}

export function getInspectionCsvDisabledTooltip(
  inspectionDimensionCount: number,
  locale: DrawingUiLocale,
): string | null {
  if (inspectionDimensionCount > 0) {
    return null;
  }
  return DRAWING_INSPECTION_CSV_DISABLED_REASON[locale];
}

export function toggleInspectorSection(
  sections: readonly DrawingInspectorSectionState[],
  targetId: DrawingInspectorSectionId,
): readonly DrawingInspectorSectionState[] {
  return sections.map((section) =>
    section.id === targetId ? { ...section, expanded: !section.expanded } : section,
  );
}

export function resolveRecoveryBannerLayout(
  aiChatOpen: boolean,
  aiChatWidthPx = 360,
): RecoveryBannerLayout {
  if (!aiChatOpen) {
    return {
      avoidsAutoDimension: true,
      topOffsetPx: 12,
      rightOffsetPx: 12,
    };
  }
  return {
    avoidsAutoDimension: true,
    topOffsetPx: 56,
    rightOffsetPx: Math.max(12, Math.round(aiChatWidthPx) + 12),
  };
}

export function handleDrawingEscapeKey(
  state: DrawingTransientOverlayState,
): DrawingTransientOverlayState {
  return {
    ...state,
    activeTool: 'select',
    snapMarker: null,
  };
}
