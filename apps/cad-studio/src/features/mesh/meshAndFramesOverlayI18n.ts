export type MeshOverlayLocale = 'en' | 'ko';

export interface MeshRepairStrings {
  titlePrefix: string;
  closedAndCleanSummary: (triangleCount: number) => string;
  checkRepair: string;
  applyRepair: string;
  cancel: string;
}

export const MESH_REPAIR_I18N: Record<MeshOverlayLocale, MeshRepairStrings> = {
  en: {
    titlePrefix: 'Repair of',
    closedAndCleanSummary: (triangleCount: number) =>
      `${triangleCount} triangles. Closed and clean.`,
    checkRepair: 'Check the repair',
    applyRepair: 'Apply the repair',
    cancel: 'Cancel',
  },
  ko: {
    titlePrefix: '메시 복구:',
    closedAndCleanSummary: (triangleCount: number) =>
      `삼각형 ${triangleCount}개. 닫혀 있으며 정상 상태입니다.`,
    checkRepair: '복구 결과 확인',
    applyRepair: '복구 적용',
    cancel: '취소',
  },
};

export interface SplitBedStrings {
  printer: string;
  connector: string;
  pinDiameter: string;
  pinLength: string;
  perCut: string;
  alreadyFitsBed: string;
}

export const SPLIT_BED_I18N: Record<MeshOverlayLocale, SplitBedStrings> = {
  en: {
    printer: 'Printer',
    connector: 'Connector',
    pinDiameter: 'Pin Ø',
    pinLength: 'Pin length',
    perCut: 'Per cut',
    alreadyFitsBed: 'Part already fits the printer bed',
  },
  ko: {
    printer: '프린터',
    connector: '연결 방식',
    pinDiameter: '핀 지름(Ø)',
    pinLength: '핀 길이',
    perCut: '분할당',
    alreadyFitsBed: '파트가 이미 프린터 베드 크기 안에 들어갑니다',
  },
};

export interface SubdCageExtraStrings {
  cageDetails: string;
  symmetryHint: string;
}

export const SUBD_CAGE_EXTRA_I18N: Record<MeshOverlayLocale, SubdCageExtraStrings> = {
  en: {
    cageDetails: 'Cage details',
    symmetryHint: 'Changes mirror across the active symmetry plane.',
  },
  ko: {
    cageDetails: '케이지 상세',
    symmetryHint: '변경 사항이 활성 대칭 평면에 대칭으로 반영됩니다.',
  },
};

export interface OverlayBox2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

function resolveLocale(locale?: string): MeshOverlayLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function getMeshRepairStrings(localeInput?: string): MeshRepairStrings {
  return MESH_REPAIR_I18N[resolveLocale(localeInput)];
}

export function getSplitBedStrings(localeInput?: string): SplitBedStrings {
  return SPLIT_BED_I18N[resolveLocale(localeInput)];
}

export function getSubdCageExtraStrings(localeInput?: string): SubdCageExtraStrings {
  return SUBD_CAGE_EXTRA_I18N[resolveLocale(localeInput)];
}

function overlaps(a: OverlayBox2D, b: OverlayBox2D, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

export function resolveFloatingInputClearOfViewCube(
  inputBox: OverlayBox2D,
  viewCubeBox: OverlayBox2D,
  gapPx = 16,
): { box: OverlayBox2D; adjusted: boolean } {
  const gap = Number.isFinite(gapPx) && gapPx >= 0 ? gapPx : 16;
  if (!overlaps(inputBox, viewCubeBox, gap)) {
    return { box: inputBox, adjusted: false };
  }
  return {
    box: {
      ...inputBox,
      x: Math.max(0, viewCubeBox.x - inputBox.width - gap),
    },
    adjusted: true,
  };
}

export function resolveFloatingInputClearOfBadge(
  inputBox: OverlayBox2D,
  badgeBox: OverlayBox2D,
  gapPx = 12,
): { box: OverlayBox2D; adjusted: boolean } {
  const gap = Number.isFinite(gapPx) && gapPx >= 0 ? gapPx : 12;
  if (!overlaps(inputBox, badgeBox, gap)) {
    return { box: inputBox, adjusted: false };
  }
  return {
    box: {
      ...inputBox,
      y: badgeBox.y + badgeBox.height + gap,
    },
    adjusted: true,
  };
}
