import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type FilletLocale = StudioLocale;

export interface FilletFeatureNode {
  id: string;
  radiusMm: number;
  label: string;
}

export function formatFilletErrorMessage(rawCode: string, locale: FilletLocale): string {
  if (rawCode === 'RADIUS_EXCEEDS_FACE') {
    return studioT(locale, 'diag.filletRadiusExceedsFace');
  }
  if (rawCode === 'INVALID_RADIUS') {
    return studioT(locale, 'diag.filletInvalidRadius');
  }
  return rawCode;
}

export function formatFilletTreeLabel(radiusMm: number): string {
  if (!Number.isFinite(radiusMm) || radiusMm <= 0) {
    throw new RangeError('radiusMm must be a positive finite number.');
  }
  const normalized = Number(radiusMm.toFixed(3));
  return `Fillet R${normalized}`;
}

export function applySafeFilletRadius(
  node: FilletFeatureNode,
  safeRadiusMm: number,
): FilletFeatureNode {
  if (!Number.isFinite(safeRadiusMm) || safeRadiusMm <= 0) {
    throw new RangeError('safeRadiusMm must be a positive finite number.');
  }
  return {
    ...node,
    radiusMm: safeRadiusMm,
    label: formatFilletTreeLabel(safeRadiusMm),
  };
}
