export type FlatPatternLocale = 'en' | 'ko';

export interface FlatPatternCopy {
  loading: string;
  outlineLabel: string;
  downloadDxf: string;
  downloadSvg: string;
  close: string;
  facePrefix: string;
  bendPrefix: string;
  down: string;
  up: string;
  bendWord: string;
  includedWord: string;
}

const FLAT_PATTERN_COPY: Record<FlatPatternLocale, FlatPatternCopy> = {
  en: {
    loading: 'Loading flat pattern...',
    outlineLabel: 'Default (OUTLINE)',
    downloadDxf: 'DXF',
    downloadSvg: 'SVG',
    close: 'Close',
    facePrefix: 'Face',
    bendPrefix: 'Bend',
    down: 'DOWN',
    up: 'UP',
    bendWord: 'Bend',
    includedWord: 'Included',
  },
  ko: {
    loading: '전개도를 불러오는 중...',
    outlineLabel: '기본 (외곽선)',
    downloadDxf: 'DXF',
    downloadSvg: 'SVG',
    close: '닫기',
    facePrefix: '면',
    bendPrefix: '굽힘',
    down: '하향',
    up: '상향',
    bendWord: '굽힘',
    includedWord: '내각',
  },
};

export function getFlatPatternCopy(locale: FlatPatternLocale): FlatPatternCopy {
  return FLAT_PATTERN_COPY[locale];
}

export function formatFlatPatternPartLabel(
  rawId: string,
  index: number,
  locale: FlatPatternLocale,
): string {
  const copy = FLAT_PATTERN_COPY[locale];
  const displayIndex = Math.max(1, index + 1);
  if (/bend/i.test(rawId)) {
    return `${copy.bendPrefix} ${displayIndex}`;
  }
  return `${copy.facePrefix} ${displayIndex}`;
}

export function formatBendDetailSummary(options: {
  direction: 'DOWN' | 'UP';
  bendAngleDeg: number;
  includedAngleDeg: number;
  locale: FlatPatternLocale;
}): string {
  const copy = FLAT_PATTERN_COPY[options.locale];
  const dirLabel = options.direction === 'DOWN' ? copy.down : copy.up;
  return `${dirLabel} · ${copy.bendWord} ${options.bendAngleDeg}° · ${copy.includedWord} ${options.includedAngleDeg}°`;
}

export function getFlatPatternModalFooterLayout(): {
  position: 'sticky';
  bottom: 0;
  shrink: 0;
} {
  return {
    position: 'sticky',
    bottom: 0,
    shrink: 0,
  };
}
