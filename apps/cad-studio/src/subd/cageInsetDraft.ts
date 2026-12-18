import { bevelCageSelection, flattenCageSelection, insetCageSelection, thickenCageSession, type CageSession, type FlattenAxis, type FlattenCageMode, type ThickenCageDirection } from '@barocss/cad-model/subd/cageEdit';
import type { StudioLocale } from '../i18n/studioI18n';
import { formatDesignDomainError } from '../i18n/designDomainErrorsI18n';

export function previewCageInset(base: CageSession, value: string, locale: StudioLocale = 'en'): { session: CageSession; error: string | null } {
  try {
    const distance = value.trim() === '' ? NaN : Number(value);
    return { session: insetCageSelection(base, distance), error: null };
  } catch (error) {
    return { session: base, error: formatDesignDomainError(locale, 'subd.error.insetFailed', error) };
  }
}

export function previewCageBevel(base: CageSession, value: string, locale: StudioLocale = 'en'): { session: CageSession; error: string | null } {
  try {
    const ratio = value.trim() === '' ? NaN : Number(value);
    return { session: bevelCageSelection(base, ratio), error: null };
  } catch (error) {
    return { session: base, error: formatDesignDomainError(locale, 'subd.error.bevelFailed', error) };
  }
}

export interface CageThickenInput {
  readonly thickness: string;
  readonly direction: ThickenCageDirection;
  readonly creaseRim: boolean;
}

export function previewCageThicken(base: CageSession, input: CageThickenInput, locale: StudioLocale = 'en'): { session: CageSession; error: string | null } {
  try {
    const thickness = input.thickness.trim() === '' ? NaN : Number(input.thickness);
    return { session: thickenCageSession(base, thickness, input.direction, input.creaseRim), error: null };
  } catch (error) {
    return { session: base, error: formatDesignDomainError(locale, 'subd.error.thickenFailed', error) };
  }
}

export interface CageFlattenInput {
  readonly axis: FlattenAxis;
  readonly mode: FlattenCageMode;
  readonly coordinate: string;
}

export function previewCageFlatten(base: CageSession, input: CageFlattenInput, locale: StudioLocale = 'en'): { session: CageSession; error: string | null } {
  try {
    const coordinate = input.mode === 'custom'
      ? (input.coordinate.trim() === '' ? NaN : Number(input.coordinate))
      : undefined;
    return { session: flattenCageSelection(base, input.axis, input.mode, coordinate), error: null };
  } catch (error) {
    return { session: base, error: formatDesignDomainError(locale, 'subd.error.flattenFailed', error) };
  }
}
