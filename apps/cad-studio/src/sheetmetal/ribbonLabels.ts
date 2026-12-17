export type SheetMetalRibbonToolId = 'plate' | 'bend' | 'flange' | 'hem' | 'louver' | 'bead';

export interface SheetMetalRibbonLabelEntry {
  readonly id: SheetMetalRibbonToolId;
  readonly en: string;
  readonly ko: string;
  readonly showLabelUnderIcon: true;
}

export const SHEET_METAL_RIBBON_LABELS: Readonly<Record<SheetMetalRibbonToolId, SheetMetalRibbonLabelEntry>> = {
  plate: { id: 'plate', en: 'Sheet Plate', ko: '판금 플레이트', showLabelUnderIcon: true },
  bend: { id: 'bend', en: 'Bend', ko: '굽힘', showLabelUnderIcon: true },
  flange: { id: 'flange', en: 'Flange', ko: '플랜지', showLabelUnderIcon: true },
  hem: { id: 'hem', en: 'Hem', ko: '헴', showLabelUnderIcon: true },
  louver: { id: 'louver', en: 'Louver', ko: '루버', showLabelUnderIcon: true },
  bead: { id: 'bead', en: 'Bead', ko: '비드', showLabelUnderIcon: true },
};

/**
 * Returns the visible caption rendered beneath a sheet-metal ribbon tool icon.
 */
export function getSheetMetalRibbonLabel(toolId: SheetMetalRibbonToolId, locale: 'en' | 'ko'): string {
  const entry = SHEET_METAL_RIBBON_LABELS[toolId];
  return locale === 'ko' ? entry.ko : entry.en;
}
