import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

/** UI preflight only; the engine remains authoritative for Extend admission. */
export function directExtendGuidance(object: { trims?: unknown }, locale: StudioLocale = 'en') {
  // Match direct.ts requireWholeSurface, including malformed trim metadata.
  const blocked = object.trims !== undefined && (!Array.isArray(object.trims) || object.trims.length > 0);
  return {
    blocked,
    text: studioT(locale, 'surface.guidance.extendTrimmedBlocked'),
  };
}
