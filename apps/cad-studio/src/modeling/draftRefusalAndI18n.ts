import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type DraftLocale = StudioLocale;

export interface DraftPanelLabels {
  neutral: string;
  sides: string;
  pull: string;
  neutralPlane: string;
  bodyEnd: string;
  angle: string;
}

export function getDraftPanelLabels(locale: DraftLocale): DraftPanelLabels {
  return {
    neutral: studioT(locale, 'draft.panel.neutral'),
    sides: studioT(locale, 'draft.panel.sides'),
    pull: studioT(locale, 'draft.panel.pull'),
    neutralPlane: studioT(locale, 'draft.panel.neutralPlane'),
    bodyEnd: studioT(locale, 'draft.panel.bodyEnd'),
    angle: studioT(locale, 'draft.panel.angle'),
  };
}

export function formatDraftErrorMessage(rawCode: string, locale: DraftLocale): string {
  const code = rawCode.trim().toUpperCase();
  if (code === 'DRAFT_REFUSAL') {
    return studioT(locale, 'diagnostic.draftRefusal.hint');
  }
  if (code === 'RADIUS_EXCEEDS_FACE') {
    return studioT(locale, 'diagnostic.radiusExceedsFace.hint');
  }
  return rawCode;
}

export function assertValidDraftSafeAngleDeg(valueDeg: number): number {
  if (!Number.isFinite(valueDeg) || Math.abs(valueDeg) >= 90) {
    throw new RangeError(
      `Draft safe angle must be a finite value strictly between -90 and 90 degrees (received ${String(valueDeg)}).`,
    );
  }
  return Number(valueDeg.toFixed(1));
}

export function formatApplySafeValueLabel(locale: DraftLocale, valueDeg: number): string {
  const safeVal = assertValidDraftSafeAngleDeg(valueDeg);
  return studioT(locale, 'diagnostic.applySafeValue', { value: safeVal });
}

export function formatSafeRepairLabel(rawLabel: string, locale: DraftLocale): string {
  const match = /^Apply safe value \(([^)]+)\)$/i.exec(rawLabel.trim());
  if (!match) return rawLabel;
  return studioT(locale, 'diagnostic.applySafeValueUnit', { value: match[1].trim() });
}
