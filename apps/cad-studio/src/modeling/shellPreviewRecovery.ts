import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type ShellLocale = StudioLocale;

export interface ShellPreviewState {
  status: 'idle' | 'calculating' | 'ready' | 'rejected';
  latestRequestId: number;
  thicknessMm: number | null;
  message: string | null;
}

export function validateShellThicknessInput(
  thicknessMm: number,
  maxSafeThicknessMm: number,
  locale: ShellLocale,
): { valid: boolean; reason: string | null } {
  if (!Number.isFinite(thicknessMm) || thicknessMm <= 0) {
    return { valid: false, reason: studioT(locale, 'shell.rejectNonPositive') };
  }
  if (Number.isFinite(maxSafeThicknessMm) && maxSafeThicknessMm > 0 && thicknessMm >= maxSafeThicknessMm) {
    return { valid: false, reason: studioT(locale, 'shell.rejectExceedsWall') };
  }
  return { valid: true, reason: null };
}

export function startShellPreviewRequest(
  state: ShellPreviewState,
  thicknessMm: number,
  maxSafeThicknessMm: number,
  locale: ShellLocale,
): ShellPreviewState {
  const nextId = state.latestRequestId + 1;
  const check = validateShellThicknessInput(thicknessMm, maxSafeThicknessMm, locale);
  if (!check.valid) {
    return {
      status: 'rejected',
      latestRequestId: nextId,
      thicknessMm,
      message: check.reason,
    };
  }
  return {
    status: 'calculating',
    latestRequestId: nextId,
    thicknessMm,
    message: null,
  };
}

export function settleShellPreviewResponse(
  state: ShellPreviewState,
  response: { requestId: number; ok: boolean; errorMessage?: string },
): ShellPreviewState {
  if (response.requestId !== state.latestRequestId) {
    return state;
  }
  if (!response.ok) {
    return {
      ...state,
      status: 'rejected',
      message: response.errorMessage ?? null,
    };
  }
  return {
    ...state,
    status: 'ready',
    message: null,
  };
}
