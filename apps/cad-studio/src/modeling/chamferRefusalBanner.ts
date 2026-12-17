export type RefusalLocale = 'en' | 'ko';

export interface ChamferRefusalBanner {
  title: string;
  detail: string;
  shouldWrapText: true;
}

const CHAMFER_TOO_LARGE_COPY: Record<RefusalLocale, { title: string; detail: (measured: number, safeMax: number) => string }> = {
  en: {
    title: 'Chamfer distance is too large',
    detail: (measured, safeMax) =>
      `Entered ${measured} mm; maximum safe distance is ${safeMax} mm.`,
  },
  ko: {
    title: '모따기 거리가 너무 큽니다',
    detail: (measured, safeMax) =>
      `입력값 ${measured} mm — 안전 최대 거리는 ${safeMax} mm입니다.`,
  },
};

export function formatChamferRefusalBanner(
  measuredMm: number,
  safeMaxMm: number,
  locale: RefusalLocale = 'en',
): ChamferRefusalBanner {
  const copy = CHAMFER_TOO_LARGE_COPY[locale];
  return {
    title: copy.title,
    detail: copy.detail(measuredMm, safeMaxMm),
    shouldWrapText: true,
  };
}
