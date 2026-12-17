export type ShellLocale = 'en' | 'ko';

export interface ShellPreviewState {
  status: 'idle' | 'calculating' | 'ready' | 'rejected';
  latestRequestId: number;
  thicknessMm: number | null;
  message: string | null;
}

const SHELL_MESSAGES: Record<ShellLocale, { nonPositive: string; exceedsWall: string }> = {
  en: {
    nonPositive: 'Shell thickness must be greater than 0 mm.',
    exceedsWall: 'Shell thickness exceeds the available wall thickness for this solid.',
  },
  ko: {
    nonPositive: '쉘 두께는 0 mm보다 커야 합니다.',
    exceedsWall: '입력한 쉘 두께가 현재 솔리드의 허용 벽 두께를 초과합니다.',
  },
};

export function validateShellThicknessInput(
  thicknessMm: number,
  maxSafeThicknessMm: number,
  locale: ShellLocale,
): { valid: boolean; reason: string | null } {
  if (!Number.isFinite(thicknessMm) || thicknessMm <= 0) {
    return { valid: false, reason: SHELL_MESSAGES[locale].nonPositive };
  }
  if (Number.isFinite(maxSafeThicknessMm) && maxSafeThicknessMm > 0 && thicknessMm >= maxSafeThicknessMm) {
    return { valid: false, reason: SHELL_MESSAGES[locale].exceedsWall };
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
