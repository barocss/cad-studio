import { loadStudioLocale, t as studioT, type StudioMessageKey } from '../i18n/studioI18n';

/** Localized reason/diagnostic helper for 2D sketch modules (#1036). */
export function srT(key: StudioMessageKey, vars?: Record<string, string | number>): string {
  return studioT(loadStudioLocale(), key, vars);
}
