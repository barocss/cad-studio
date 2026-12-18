import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type QuickFitLocale = StudioLocale;

export interface QuickFitPanelState {
  open: boolean;
  panelError: string | null;
  sessionPreserved: true;
  sessionEditCount: number;
}

export function createQuickFitPanelState(sessionEditCount: number): QuickFitPanelState {
  if (!Number.isInteger(sessionEditCount) || sessionEditCount < 0) {
    throw new RangeError('sessionEditCount must be a non-negative integer.');
  }
  return {
    open: false,
    panelError: null,
    sessionPreserved: true,
    sessionEditCount,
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
    panelError: studioT(locale, 'quickFit.panelError'),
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
