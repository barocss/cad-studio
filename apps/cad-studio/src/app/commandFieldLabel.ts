import type { Active } from './commandState';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

/** Presentation only: the command field and its handle keep the same key and value. */
export function commandFieldLabel(
  commandId: string,
  fillet: Active['fillet'] | undefined,
  key: string,
  label: string,
  locale: StudioLocale = loadStudioLocale(),
): string {
  return commandId === 'fillet' && fillet?.type === 'edge' && fillet.radiusMode === 'varying' && key === 'radius'
    ? studioT(locale, 'fillet.field.startRadius')
    : label;
}
