export interface DrawingSheetLayers {
  showSectionAA: boolean;
  bomEnabled: boolean;
  dimensionIds: readonly string[];
  sectionViewIds: readonly string[];
}

export interface PreservedSheetViewState {
  visibleSectionIds: string[];
  visibleDimensionIds: string[];
  showBomTable: boolean;
  shouldToastAutoDimSuccess: boolean;
}

export function resolveDrawingSheetLayers(
  state: DrawingSheetLayers,
  toggleBom?: boolean,
): PreservedSheetViewState {
  const nextBom = typeof toggleBom === 'boolean' ? toggleBom : state.bomEnabled;
  const visibleSectionIds = state.showSectionAA ? [...state.sectionViewIds] : [];
  const visibleDimensionIds = [...state.dimensionIds];

  return {
    visibleSectionIds,
    visibleDimensionIds,
    showBomTable: nextBom,
    shouldToastAutoDimSuccess: visibleDimensionIds.length > 0,
  };
}

export function getAutoDimToastVerdict(
  reportedCount: number,
  renderedCount: number,
): 'success' | 'warning-not-rendered' | 'none' {
  if (reportedCount <= 0) return 'none';
  if (renderedCount <= 0) return 'warning-not-rendered';
  return 'success';
}
