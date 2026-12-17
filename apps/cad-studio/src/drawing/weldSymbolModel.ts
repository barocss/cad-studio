export type WeldStandard = 'ISO_2553_A' | 'ISO_2553_B' | 'AWS_A2_4';
export type WeldKind = 'fillet' | 'v-groove' | 'bevel' | 'u-groove' | 'j-groove' | 'butt' | 'plug-slot' | 'spot';
export type WeldContour = 'none' | 'flat' | 'convex' | 'concave';
export type WeldLocale = 'en' | 'ko';

export interface WeldSideSpec {
  kind: WeldKind;
  sizeMm?: number;
  lengthMm?: number;
  pitchMm?: number;
  count?: number;
  contour?: WeldContour;
  finishMark?: string;
}

export interface WeldSymbolRecord {
  id: string;
  standard: WeldStandard;
  arrowSide?: WeldSideSpec;
  otherSide?: WeldSideSpec;
  allAround: boolean;
  fieldWeld: boolean;
  tailNote?: string;
}

export interface EdgeWeldSource {
  id: string;
  kind: WeldKind;
  legSizeMm: number;
  lengthMm: number;
  closedLoop: boolean;
}

const WELD_LABELS: Record<WeldLocale, Record<WeldKind, string>> = {
  en: {
    fillet: 'Fillet',
    'v-groove': 'V-Groove',
    bevel: 'Bevel',
    'u-groove': 'U-Groove',
    'j-groove': 'J-Groove',
    butt: 'Butt',
    'plug-slot': 'Plug/Slot',
    spot: 'Spot',
  },
  ko: {
    fillet: '필렛',
    'v-groove': 'V홈',
    bevel: '베벨',
    'u-groove': 'U홈',
    'j-groove': 'J홈',
    butt: '맞대기',
    'plug-slot': '플러그/슬롯',
    spot: '점용접',
  },
};

export function getWeldKindLabel(locale: WeldLocale, kind: WeldKind): string {
  return WELD_LABELS[locale][kind];
}

function validateSide(side: WeldSideSpec | undefined, label: string, errors: string[]): void {
  if (!side) {
    return;
  }
  if (side.sizeMm !== undefined && (!Number.isFinite(side.sizeMm) || side.sizeMm <= 0)) {
    errors.push(`${label}.sizeMm must be positive`);
  }
  if (side.lengthMm !== undefined && (!Number.isFinite(side.lengthMm) || side.lengthMm <= 0)) {
    errors.push(`${label}.lengthMm must be positive`);
  }
  if (side.pitchMm !== undefined && (!Number.isFinite(side.pitchMm) || side.pitchMm <= 0)) {
    errors.push(`${label}.pitchMm must be positive`);
  }
  if (side.count !== undefined && (!Number.isInteger(side.count) || side.count <= 0)) {
    errors.push(`${label}.count must be a positive integer`);
  }
}

export function validateWeldSymbol(record: WeldSymbolRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!record.arrowSide && !record.otherSide) {
    errors.push('At least one of arrowSide or otherSide is required');
  }
  validateSide(record.arrowSide, 'arrowSide', errors);
  validateSide(record.otherSide, 'otherSide', errors);
  if (record.tailNote !== undefined && record.tailNote.trim().length === 0) {
    errors.push('tailNote must not be blank when provided');
  }
  return { valid: errors.length === 0, errors };
}

export function buildWeldSymbolFromEdgeWeld(
  id: string,
  standard: WeldStandard,
  edge: EdgeWeldSource,
): WeldSymbolRecord {
  return {
    id,
    standard,
    arrowSide: {
      kind: edge.kind,
      sizeMm: edge.legSizeMm,
      lengthMm: edge.lengthMm,
    },
    allAround: edge.closedLoop,
    fieldWeld: false,
  };
}

export function computeTotalWeldLengthMm(symbols: WeldSymbolRecord[]): number {
  let total = 0;
  for (const symbol of symbols) {
    for (const side of [symbol.arrowSide, symbol.otherSide]) {
      if (!side || side.lengthMm === undefined || side.lengthMm <= 0) {
        continue;
      }
      const multiplier = side.count && side.count > 0 ? side.count : 1;
      total += side.lengthMm * multiplier;
    }
  }
  return Number(total.toFixed(6));
}
