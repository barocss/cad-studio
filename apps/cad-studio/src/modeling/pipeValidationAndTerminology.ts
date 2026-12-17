export type PipeLocale = 'en' | 'ko';

export interface PipeApplyOutcome {
  applied: boolean;
  recordUndo: boolean;
  toast: string;
  diameterMm: number;
}

const PIPE_COPY: Record<
  PipeLocale,
  {
    invalidDiameter: string;
    updated: string;
    unchanged: string;
    panelTitle: string;
    applyButton: string;
  }
> = {
  en: {
    invalidDiameter: 'Pipe diameter must be greater than 0 mm.',
    updated: 'Pipe properties updated.',
    unchanged: 'Pipe diameter unchanged.',
    panelTitle: 'Pipe Properties',
    applyButton: 'Apply Pipe',
  },
  ko: {
    invalidDiameter: '파이프 지름은 0 mm보다 커야 합니다.',
    updated: '파이프 속성이 업데이트되었습니다.',
    unchanged: '파이프 지름 변경 사항이 없습니다.',
    panelTitle: '파이프 속성',
    applyButton: '파이프 적용',
  },
};

export function getPipeCopy(locale: PipeLocale) {
  return PIPE_COPY[locale];
}

export function evaluatePipeDiameterApply(
  currentDiameterMm: number,
  requestedDiameterMm: number,
  locale: PipeLocale,
): PipeApplyOutcome {
  const copy = PIPE_COPY[locale];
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
