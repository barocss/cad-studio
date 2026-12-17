export type QuickFitLocale = 'en' | 'ko';

export interface QuickFitPanelState {
  open: boolean;
  panelError: string | null;
  sessionPreserved: true;
  sessionEditCount: number;
}

const QUICK_FIT_ERROR_MESSAGES: Record<QuickFitLocale, string> = {
  en: 'Quick-Fit panel encountered an error. Your workspace edits are preserved.',
  ko: 'Quick-Fit 패널에서 오류가 발생했습니다. 현재 작업 내용은 보존되었습니다.',
};

export function createQuickFitPanelState(sessionEditCount: number): QuickFitPanelState {
  return {
    open: false,
    panelError: null,
    sessionPreserved: true,
    sessionEditCount: Math.max(0, sessionEditCount),
  };
}

export function openQuickFitPanel(state: QuickFitPanelState): QuickFitPanelState {
  return {
    ...state,
    open: true,
    panelError: null,
    sessionPreserved: true,
  };
}

export function isolateQuickFitPanelError(
  state: QuickFitPanelState,
  locale: QuickFitLocale,
): QuickFitPanelState {
  return {
    ...state,
    open: true,
    panelError: QUICK_FIT_ERROR_MESSAGES[locale],
    sessionPreserved: true,
  };
}

export function retryQuickFitPanel(state: QuickFitPanelState): QuickFitPanelState {
  return {
    ...state,
    open: true,
    panelError: null,
    sessionPreserved: true,
  };
}
