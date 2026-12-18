export type MeshDiagnosticsLocale = 'en' | 'ko';

export type RawDesignErrorCode =
  | 'NOT_NEEDED'
  | 'PRIMITIVE_SIZE'
  | 'CAP_END'
  | 'BEAD_SEAM_NOT_PLANAR';

const KNOWN_CODES: ReadonlySet<string> = new Set<RawDesignErrorCode>([
  'NOT_NEEDED',
  'PRIMITIVE_SIZE',
  'CAP_END',
  'BEAD_SEAM_NOT_PLANAR',
]);

const ERROR_MESSAGES: Record<MeshDiagnosticsLocale, Record<RawDesignErrorCode, string>> = {
  en: {
    NOT_NEEDED: 'This body already fits within the printer bed, so no split is needed.',
    PRIMITIVE_SIZE: 'Enter a positive primitive radius greater than 0 mm.',
    CAP_END: 'End cap could not be created for the selected member end.',
    BEAD_SEAM_NOT_PLANAR:
      'Weld bead requires a planar seam. Select a square-cut or planar member joint.',
  },
  ko: {
    NOT_NEEDED: '선택한 바디가 이미 프린터 베드 크기 안에 들어가 분할이 필요하지 않습니다.',
    PRIMITIVE_SIZE: '기본 형상 반지름은 0 mm보다 큰 양수로 입력하세요.',
    CAP_END: '선택한 프레임 끝단에 엔드 캡을 생성할 수 없습니다.',
    BEAD_SEAM_NOT_PLANAR:
      '용접 비드는 평면 접합부에만 적용할 수 있습니다. 직각 또는 평면 끝단을 선택하세요.',
  },
};

const DEFAULT_FALLBACK_MESSAGE: Record<MeshDiagnosticsLocale, string> = {
  en: 'The operation could not be completed for the selected geometry.',
  ko: '선택한 형상에 대해 작업을 완료할 수 없습니다.',
};

const DEFAULT_BODY_LABEL: Record<MeshDiagnosticsLocale, string> = {
  en: 'selected body',
  ko: '선택된 바디',
};

function resolveLocale(locale?: string): MeshDiagnosticsLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export interface SanitizedDesignError {
  code: RawDesignErrorCode | 'UNKNOWN';
  message: string;
  rawCodeHidden: boolean;
}

export function sanitizeInternalBodyIds(
  text: string,
  localeInput?: string,
  replacementName?: string,
): string {
  const locale = resolveLocale(localeInput);
  const label = replacementName?.trim() || DEFAULT_BODY_LABEL[locale];
  return text
    .replace(/\s*\(b\d+(?:_[a-z]+\d+)?\)\s*/gi, ' ')
    .replace(/\bb\d+_part\d+\b/gi, label)
    .replace(/\bb\d+\b/gi, label)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatMeshSubdFramesError(
  rawCodeOrMessage: string | null | undefined,
  localeInput?: string,
  replacementName?: string,
): SanitizedDesignError {
  const locale = resolveLocale(localeInput);
  const raw = (rawCodeOrMessage ?? '').trim();
  const upper = raw.toUpperCase();

  for (const candidate of KNOWN_CODES) {
    if (upper === candidate || upper.includes(candidate)) {
      const code = candidate as RawDesignErrorCode;
      return {
        code,
        message: sanitizeInternalBodyIds(ERROR_MESSAGES[locale][code], locale, replacementName),
        rawCodeHidden: true,
      };
    }
  }

  if (!raw) {
    return {
      code: 'UNKNOWN',
      message: DEFAULT_FALLBACK_MESSAGE[locale],
      rawCodeHidden: true,
    };
  }

  return {
    code: 'UNKNOWN',
    message: sanitizeInternalBodyIds(raw, locale, replacementName),
    rawCodeHidden: true,
  };
}
