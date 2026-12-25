import { t as studioT, type StudioI18nKey, type StudioLocale } from '../../i18n/studioI18n';

export type MeshDiagnosticsLocale = StudioLocale;

export type RawDesignErrorCode =
  | 'NOT_NEEDED'
  | 'PRIMITIVE_SIZE'
  | 'CAP_END'
  | 'BEAD_SEAM_NOT_PLANAR'
  | 'GUSSET_FIT'
  | 'BEAD_KIND';

const CODE_I18N_KEYS: Readonly<Record<RawDesignErrorCode, StudioI18nKey>> = {
  NOT_NEEDED: 'mesh.error.notNeeded',
  PRIMITIVE_SIZE: 'mesh.error.primitiveSize',
  CAP_END: 'mesh.error.capEnd',
  BEAD_SEAM_NOT_PLANAR: 'mesh.error.beadSeamNotPlanar',
  GUSSET_FIT: 'mesh.error.gussetFit',
  BEAD_KIND: 'mesh.error.beadKind',
};

const KNOWN_CODES: ReadonlySet<RawDesignErrorCode> = new Set<RawDesignErrorCode>([
  'NOT_NEEDED',
  'PRIMITIVE_SIZE',
  'CAP_END',
  'BEAD_SEAM_NOT_PLANAR',
  'GUSSET_FIT',
  'BEAD_KIND',
]);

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
  const label = replacementName?.trim() || studioT(locale, 'mesh.error.selectedBody');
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

  for (const code of KNOWN_CODES) {
    if (upper === code || upper.includes(code)) {
      return {
        code,
        message: sanitizeInternalBodyIds(studioT(locale, CODE_I18N_KEYS[code]), locale, replacementName),
        rawCodeHidden: true,
      };
    }
  }

  if (!raw) {
    return {
      code: 'UNKNOWN',
      message: studioT(locale, 'mesh.error.fallback'),
      rawCodeHidden: true,
    };
  }

  return {
    code: 'UNKNOWN',
    message: sanitizeInternalBodyIds(raw, locale, replacementName),
    rawCodeHidden: true,
  };
}
