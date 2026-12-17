export type WorkspaceDomain = 'manufacture' | 'simulate' | 'render' | 'draw';
export type ErrorLocale = 'en' | 'ko';

const FALLBACK_MESSAGES: Record<ErrorLocale, Record<WorkspaceDomain, string>> = {
  en: {
    manufacture: 'Unable to complete the CAM calculation. Check toolpath parameters and try again.',
    simulate: 'Unable to complete the simulation. Check mesh and load inputs and try again.',
    render: 'Unable to complete the render operation. Try again after resetting the scene.',
    draw: 'Unable to update the drawing sheet. Verify the selected view and retry.',
  },
  ko: {
    manufacture: 'CAM 계산을 완료할 수 없습니다. 툴패스 파라미터를 확인한 뒤 다시 시도하세요.',
    simulate: '해석을 완료할 수 없습니다. 메시 및 하중 입력을 확인한 뒤 다시 시도하세요.',
    render: '렌더링 작업을 완료할 수 없습니다. 장면을 확인한 뒤 다시 시도하세요.',
    draw: '도면 시트를 업데이트할 수 없습니다. 선택한 뷰를 확인한 뒤 다시 시도하세요.',
  },
};

const KNOWN_SENTINEL_CODES: Record<ErrorLocale, Record<string, string>> = {
  en: {
    CAM_ERR: 'CAM toolpath generation failed.',
    MESH_EMPTY: 'No valid mesh geometry was found.',
  },
  ko: {
    CAM_ERR: 'CAM 툴패스 생성에 실패했습니다.',
    MESH_EMPTY: '유효한 메시 형상을 찾을 수 없습니다.',
  },
};

export function formatWorkspaceCatchError(
  domain: WorkspaceDomain,
  cause: unknown,
  locale: ErrorLocale,
): string {
  const raw = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  const trimmed = raw.trim();
  if (trimmed.length > 0) {
    const mapped = KNOWN_SENTINEL_CODES[locale][trimmed];
    if (mapped) {
      return mapped;
    }
  }
  return FALLBACK_MESSAGES[locale][domain];
}

export function sanitizeProgramName(rawName: string, locale: ErrorLocale): string {
  if (rawName.trim() === 'CAM_ERR' || rawName.trim().length === 0) {
    return locale === 'en' ? 'Untitled Program' : '이름 없는 프로그램';
  }
  return rawName.trim();
}
