export type DesignRibbonTab = 'solid' | 'surface' | 'sheet-metal' | 'mesh' | 'subd' | 'frames';

export function resolveSketchReturnTab(
  originTab: DesignRibbonTab | null | undefined,
  fallbackTab: DesignRibbonTab = 'solid',
): DesignRibbonTab {
  if (!originTab) return fallbackTab;
  return originTab;
}
