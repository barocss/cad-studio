export type FlatPatternLocale = 'en' | 'ko';

export const FLAT_PATTERN_I18N_KEYS = {
  loading: 'flatPattern.loading',
  outlineLabel: 'flatPattern.profile.default',
  downloadDxf: 'flatPattern.downloadDxf',
  downloadSvg: 'flatPattern.downloadSvg',
  close: 'common.close',
  facePrefix: 'flatPattern.facePrefix',
  bendPrefix: 'flatPattern.bendPrefix',
  down: 'flatPattern.direction.down',
  up: 'flatPattern.direction.up',
  bendWord: 'flatPattern.bendWord',
  includedWord: 'flatPattern.includedWord',
  dialogAria: 'flatPattern.dialogAria',
  drawingAria: 'flatPattern.drawingAria',
} as const;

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

/**
 * Formats a sheet-metal flat-pattern blank dimension (mm) with consistent 3-decimal rounding
 * across both the Selection Inspector summary and the Flat Pattern modal (#1782), avoiding
 * 2-decimal truncation mismatch (e.g. `114.19` vs `114.195 mm`) and `-0` artifacts.
 */
export function formatFlatPatternDimensionMm(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function formatFlatPatternPartLabel(
  rawId: string,
  index: number,
  locale: FlatPatternLocale,
): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError('Part label index must be a non-negative integer.');
  }
  const copy = FLAT_PATTERN_COPY[locale];
  const displayIndex = index + 1;
  if (/bend/i.test(rawId)) {
    return `${copy.bendPrefix} ${displayIndex}`;
  }
  return `${copy.facePrefix} ${displayIndex}`;
}

export function formatBendDetailSummary(options: {
  direction: 'DOWN' | 'UP';
  bendAngleDeg: number;
  includedAngleDeg: number | null;
  locale: FlatPatternLocale;
}): string {
  if (!Number.isFinite(options.bendAngleDeg)) {
    throw new RangeError('Bend angle must be a finite number.');
  }
  if (options.includedAngleDeg !== null && !Number.isFinite(options.includedAngleDeg)) {
    throw new RangeError('Included angle must be a finite number or null.');
  }
  const copy = FLAT_PATTERN_COPY[options.locale];
  const dirLabel = options.direction === 'DOWN' ? copy.down : copy.up;
  const bendDeg = Number(options.bendAngleDeg.toFixed(2));
  if (options.includedAngleDeg === null) {
    return `${dirLabel} · ${copy.bendWord} ${bendDeg}°`;
  }
  const includedDeg = Number(options.includedAngleDeg.toFixed(2));
  return `${dirLabel} · ${copy.bendWord} ${bendDeg}° · ${copy.includedWord} ${includedDeg}°`;
}

export function getFlatPatternModalFooterLayout(): {
  position: 'sticky';
  bottom: 0;
  shrink: 0;
  flexShrink: 0;
} {
  return {
    position: 'sticky',
    bottom: 0,
    shrink: 0,
    flexShrink: 0,
  };
}
