import {
  assessDocumentPrintFacePlacement,
  bodyPrintFace,
  formatPrintMm,
  isPlanarPrintFaceCandidate,
  type PrintFaceGroupAssessment,
} from '@barocss/cad-model/mfg';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface PrintFaceUiStatus {
  readonly seated: boolean;
  readonly conflict: boolean;
  readonly badgeText: string;
  readonly buttonText: string;
  readonly bodySummary: string;
  readonly warningDetail?: string;
}

export const MASS_BADGE_I18N: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  UPDATING: 'massBadge.UPDATING',
  STALE: 'massBadge.STALE',
  PENDING: 'massBadge.PENDING',
  PARTIAL: 'massBadge.PARTIAL',
  INCOMPLETE: 'massBadge.INCOMPLETE',
  UNAVAILABLE: 'massBadge.UNAVAILABLE',
  'NO SOLIDS': 'massBadge.NO SOLIDS',
});
export function formatMassBadgeLabel(label: string, t: ReturnType<typeof useStudioT>): string {
  const key = MASS_BADGE_I18N[label];
  return key ? t(key) : label;
}

export function describePrintFaceStatus(
  placement: PrintFaceGroupAssessment | null,
  bodyKey: string,
  faceName: string,
  pending = false,
  t?: ReturnType<typeof useStudioT>,
): PrintFaceUiStatus {
  const tr = (key: Parameters<ReturnType<typeof useStudioT>>[0], fallback: string, params?: Record<string, string | number>) =>
    (t ? t(key, params) : fallback);
  if (pending) {
    const pendingText = tr('inspector.printFace.pending', 'Pending…');
    return {
      seated: false,
      conflict: false,
      badgeText: pendingText,
      buttonText: pendingText,
      bodySummary: tr('inspector.printFace.summaryPending', `${faceName} (pending recalculation)`, { face: faceName }),
    };
  }
  if (!placement || placement.status === 'seated' || placement.status === 'none') {
    return {
      seated: true,
      conflict: false,
      badgeText: tr('inspector.printFace.badgeZ0Bed', 'Z=0 bed'),
      buttonText: tr('inspector.printFace.bedZ0', 'Bed Z=0'),
      bodySummary: `${faceName} (Z=0)`,
    };
  }
  const entry = placement.faces.find(f => f.bodyKey === bodyKey);
  if (placement.status === 'conflict') {
    return {
      seated: false,
      conflict: true,
      badgeText: tr('inspector.printFace.groupConflict', 'Group conflict'),
      buttonText: tr('inspector.printFace.conflict', 'Conflict'),
      bodySummary: tr('inspector.printFace.summaryConflict', `${faceName} (conflict — not seated)`, { face: faceName }),
      warningDetail: placement.message,
    };
  }
  if (placement.status === 'invalid') {
    const invalidText = tr('inspector.printFace.invalid', 'Invalid');
    return {
      seated: false,
      conflict: false,
      badgeText: invalidText,
      buttonText: invalidText,
      bodySummary: tr('inspector.printFace.summaryInvalid', `${faceName} (invalid — not seated)`, { face: faceName }),
      warningDetail: placement.message,
    };
  }
  if (entry && !entry.seated) {
    const gap = formatPrintMm(entry.faceBedZ);
    const blockers = entry.obstructions
      .map(o => `${o.selfObstruction ? tr('inspector.printFace.selfObstruction', `${o.bodyName} (self)`, { body: o.bodyName }) : o.bodyName} (${formatPrintMm(o.protrusionMm)} mm)`)
      .join(', ');
    return {
      seated: false,
      conflict: false,
      badgeText: tr('inspector.printFace.obstructedGap', `Obstructed (+${gap} mm)`, { gap }),
      buttonText: tr('inspector.printFace.obstructed', 'Obstructed'),
      bodySummary: tr('inspector.printFace.summaryObstructed', `${faceName} (group dir only; +${gap} mm above Z=0)`, { face: faceName, gap }),
      warningDetail: tr(
        'inspector.printFace.warningObstructed',
        `Group oriented, but ${faceName} cannot contact Z=0 bed: obstructed by ${blockers}.`,
        { face: faceName, blockers },
      ),
    };
  }
  return {
    seated: true,
    conflict: false,
    badgeText: tr('inspector.printFace.badgeZ0Bed', 'Z=0 bed'),
    buttonText: tr('inspector.printFace.bedZ0', 'Bed Z=0'),
    bodySummary: `${faceName} (Z=0)`,
  };
}

/** Properties of the accepted selection; document adoption and feature editing stay in App. */
