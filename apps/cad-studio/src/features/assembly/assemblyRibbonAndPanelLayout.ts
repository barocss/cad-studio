export type AssemblyLayoutLocale = 'en' | 'ko';

export interface AssemblyRibbonButtonSpec {
  id: string;
  label: string;
  tooltip: string;
  priority: 'primary' | 'secondary';
  widthPx: number;
}

const RIBBON_LABELS: Record<AssemblyLayoutLocale, Record<'bom' | 'joints' | 'mates', { label: string; tooltip: string }>> = {
  en: {
    bom: { label: 'BOM', tooltip: 'Open Bill of Materials summary and part table' },
    joints: { label: 'Joints', tooltip: 'Inspect kinematic joints and link masses' },
    mates: { label: 'Mates', tooltip: 'Add or edit assembly mate constraints' },
  },
  ko: {
    bom: { label: 'BOM', tooltip: '자재 명세서(BOM) 요약 및 부품 목록 열기' },
    joints: { label: '조인트', tooltip: '기구학 조인트 및 링크 질량 확인' },
    mates: { label: '메이트', tooltip: '어셈블리 메이트 구속 조건 추가/편집' },
  },
};

function resolveLocale(locale?: string): AssemblyLayoutLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function getAssemblyRibbonCoreItems(localeInput?: string): AssemblyRibbonButtonSpec[] {
  const dict = RIBBON_LABELS[resolveLocale(localeInput)];
  return [
    { id: 'mates', ...dict.mates, priority: 'primary', widthPx: 72 },
    { id: 'bom', ...dict.bom, priority: 'primary', widthPx: 64 },
    { id: 'joints', ...dict.joints, priority: 'primary', widthPx: 72 },
  ];
}

export function computeAssemblyRibbonCompactMode(
  viewportWidthPx: number,
  requiredPrimaryWidthPx: number,
): { mode: 'full' | 'compact'; primaryClipped: false; horizontalGapPx: number } {
  if (viewportWidthPx >= 1440 && viewportWidthPx >= requiredPrimaryWidthPx + 120) {
    return { mode: 'full', primaryClipped: false, horizontalGapPx: 8 };
  }
  return { mode: 'compact', primaryClipped: false, horizontalGapPx: 4 };
}

export const ASSEMBLY_PANEL_TEXT_STYLE = {
  wordBreak: 'keep-all' as const,
  overflowWrap: 'break-word' as const,
  bomPartColumnMinWidthPx: 148,
  jointMassColumnMinWidthPx: 88,
};
