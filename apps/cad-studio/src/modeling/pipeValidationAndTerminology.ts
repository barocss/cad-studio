import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type PipeLocale = StudioLocale;

export interface PipeCopy {
  invalidDiameter: string;
  updated: string;
  unchanged: string;
  panelTitle: string;
  applyButton: string;
}

export interface PipeApplyOutcome {
  applied: boolean;
  recordUndo: boolean;
  toast: string;
  diameterMm: number;
}

export function getPipeCopy(locale: PipeLocale): PipeCopy {
  return {
    invalidDiameter: studioT(locale, 'pipe.validation.invalidDiameter'),
    updated: studioT(locale, 'pipe.toast.updated'),
    unchanged: studioT(locale, 'pipe.toast.unchanged'),
    panelTitle: studioT(locale, 'pipe.panel.title'),
    applyButton: studioT(locale, 'pipe.action.apply'),
  };
}

export function assertValidPipeDiameterMm(diameterMm: number): number {
  if (!Number.isFinite(diameterMm) || diameterMm <= 0) {
    throw new RangeError(
      `Pipe diameter must be a finite number greater than 0 mm (received ${String(diameterMm)}).`,
    );
  }
  return diameterMm;
}

export function evaluatePipeDiameterApply(
  currentDiameterMm: number,
  requestedDiameterMm: number,
  locale: PipeLocale,
): PipeApplyOutcome {
  const copy = getPipeCopy(locale);
  if (!Number.isFinite(requestedDiameterMm) || requestedDiameterMm <= 0) {
    return {
      applied: false,
      recordUndo: false,
      toast: copy.invalidDiameter,
      diameterMm: currentDiameterMm,
    };
  }
  if (requestedDiameterMm === currentDiameterMm) {
    return {
      applied: false,
      recordUndo: false,
      toast: copy.unchanged,
      diameterMm: currentDiameterMm,
    };
  }
  return {
    applied: true,
    recordUndo: true,
    toast: copy.updated,
    diameterMm: requestedDiameterMm,
  };
}
