export type ThreadStandard = 'ISO_METRIC' | 'UN' | 'PIPE';
export type ThreadHand = 'RH' | 'LH';
export type ThreadDisplayMode = 'cosmetic' | 'modeled';
export type ThreadKind = 'internal' | 'external';
export type ThreadLocale = 'en' | 'ko';

export interface CosmeticThreadRecord {
  id: string;
  standard: ThreadStandard;
  nominalDiameterMm: number;
  pitchMm: number;
  threadClass: string;
  effectiveDepthMm: number;
  hand: ThreadHand;
  kind: ThreadKind;
  displayMode: ThreadDisplayMode;
}

export interface Iso6410AxialProjection {
  view: 'axial';
  solidCircleDiameterMm: number;
  arcDiameterMm: number;
  arcSweepDeg: 270;
  lineStyle: 'thin';
  hidden: boolean;
}

export interface Iso6410SideProjection {
  view: 'side';
  majorDiameterMm: number;
  minorDiameterMm: number;
  effectiveLengthMm: number;
  endBoundaryLine: true;
  lineStyle: 'thin';
  hidden: boolean;
}

const ISO_METRIC_DRILL_MM: Record<string, number> = {
  '3x0.5': 2.5,
  '4x0.7': 3.3,
  '5x0.8': 4.2,
  '6x1': 5.0,
  '8x1.25': 6.8,
  '10x1.5': 8.5,
  '12x1.75': 10.2,
};

const THREAD_MODE_LABELS: Record<ThreadLocale, Record<ThreadDisplayMode, string>> = {
  en: {
    cosmetic: 'Cosmetic (Lightweight)',
    modeled: 'Modeled (3D Print)',
  },
  ko: {
    cosmetic: '코스메틱 (경량)',
    modeled: '모델링 (3D 출력용)',
  },
};

export function getThreadModeLabel(locale: ThreadLocale, mode: ThreadDisplayMode): string {
  return THREAD_MODE_LABELS[locale][mode];
}

export function resolveMinorDiameterMm(record: CosmeticThreadRecord): number {
  const key = `${record.nominalDiameterMm}x${record.pitchMm}`;
  if (record.standard === 'ISO_METRIC' && ISO_METRIC_DRILL_MM[key] !== undefined) {
    return ISO_METRIC_DRILL_MM[key];
  }
  const computed = record.nominalDiameterMm - 1.0825 * record.pitchMm;
  return Number(Math.max(0.1, computed).toFixed(6));
}

export function toggleThreadDisplayMode(
  record: CosmeticThreadRecord,
  mode: ThreadDisplayMode,
): CosmeticThreadRecord {
  return {
    ...record,
    displayMode: mode,
  };
}

export function projectIso6410Axial(
  record: CosmeticThreadRecord,
  options?: { hidden?: boolean },
): Iso6410AxialProjection {
  const minor = resolveMinorDiameterMm(record);
  const solidCircleDiameterMm = record.kind === 'internal' ? minor : record.nominalDiameterMm;
  const arcDiameterMm = record.kind === 'internal' ? record.nominalDiameterMm : minor;
  return {
    view: 'axial',
    solidCircleDiameterMm,
    arcDiameterMm,
    arcSweepDeg: 270,
    lineStyle: 'thin',
    hidden: Boolean(options?.hidden),
  };
}

export function projectIso6410Side(
  record: CosmeticThreadRecord,
  options?: { hidden?: boolean },
): Iso6410SideProjection {
  return {
    view: 'side',
    majorDiameterMm: Number(record.nominalDiameterMm.toFixed(6)),
    minorDiameterMm: Number(resolveMinorDiameterMm(record).toFixed(6)),
    effectiveLengthMm: Number(record.effectiveDepthMm.toFixed(6)),
    endBoundaryLine: true,
    lineStyle: 'thin',
    hidden: Boolean(options?.hidden),
  };
}

export function formatHoleThreadCallout(record: CosmeticThreadRecord): string {
  const prefix = record.standard === 'ISO_METRIC' ? 'M' : record.standard === 'UN' ? 'UN ' : 'G ';
  const handSuffix = record.hand === 'LH' ? ' LH' : '';
  return `${prefix}${record.nominalDiameterMm}x${record.pitchMm} - ${record.threadClass}${handSuffix}`;
}
