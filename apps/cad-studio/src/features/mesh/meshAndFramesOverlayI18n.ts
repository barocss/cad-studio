import { t as studioT, type StudioLocale } from '../../i18n/studioI18n';

export type MeshOverlayLocale = StudioLocale;

export interface MeshRepairStrings {
  titlePrefix: string;
  closedAndCleanSummary: (triangleCount: number) => string;
  checkRepair: string;
  applyRepair: string;
  cancel: string;
}

export interface SplitBedStrings {
  printer: string;
  connector: string;
  pinDiameter: string;
  pinLength: string;
  perCut: string;
  alreadyFitsBed: string;
}

export interface SubdCageExtraStrings {
  cageDetails: string;
  symmetryHint: string;
}

export interface OverlayBox2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

function resolveLocale(locale?: string): MeshOverlayLocale {
  return locale === 'en' ? 'en' : 'ko';
}

function assertNonNegativeFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number >= 0, received ${String(value)}`);
  }
  return value;
}

function assertValidBox(box: OverlayBox2D, name: string): OverlayBox2D {
  if (
    !Number.isFinite(box.x) ||
    !Number.isFinite(box.y) ||
    !Number.isFinite(box.width) ||
    !Number.isFinite(box.height)
  ) {
    throw new RangeError(`${name} coordinates and dimensions must be finite numbers.`);
  }
  if (box.width < 0 || box.height < 0) {
    throw new RangeError(`${name} width and height must be >= 0.`);
  }
  return box;
}

export function getMeshRepairStrings(localeInput?: string): MeshRepairStrings {
  const locale = resolveLocale(localeInput);
  return {
    titlePrefix: studioT(locale, 'mesh.repair.titlePrefix'),
    closedAndCleanSummary: (triangleCount: number) => {
      if (!Number.isInteger(triangleCount) || triangleCount < 0) {
        throw new RangeError(`triangleCount must be a non-negative integer, received ${String(triangleCount)}`);
      }
      return studioT(locale, 'mesh.repair.closedAndClean', { count: triangleCount });
    },
    checkRepair: studioT(locale, 'mesh.repair.checkRepair'),
    applyRepair: studioT(locale, 'mesh.repair.applyRepair'),
    cancel: studioT(locale, 'mesh.repair.cancel'),
  };
}

export function getSplitBedStrings(localeInput?: string): SplitBedStrings {
  const locale = resolveLocale(localeInput);
  return {
    printer: studioT(locale, 'mesh.splitBed.printer'),
    connector: studioT(locale, 'mesh.splitBed.connector'),
    pinDiameter: studioT(locale, 'mesh.splitBed.pinDiameter'),
    pinLength: studioT(locale, 'mesh.splitBed.pinLength'),
    perCut: studioT(locale, 'mesh.splitBed.perCut'),
    alreadyFitsBed: studioT(locale, 'mesh.splitBed.alreadyFitsBed'),
  };
}

export function getSubdCageExtraStrings(localeInput?: string): SubdCageExtraStrings {
  const locale = resolveLocale(localeInput);
  return {
    cageDetails: studioT(locale, 'cage.details.summary'),
    symmetryHint: studioT(locale, 'cage.symmetry.hint'),
  };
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
  assertValidBox(inputBox, 'inputBox');
  assertValidBox(viewCubeBox, 'viewCubeBox');
  const gap = assertNonNegativeFinite(gapPx, 'gapPx');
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
  assertValidBox(inputBox, 'inputBox');
  assertValidBox(badgeBox, 'badgeBox');
  const gap = assertNonNegativeFinite(gapPx, 'gapPx');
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
