import { resolvePartsErrorCardLayout } from '../features/parts/partsOverlayAndDropdownGuards';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { humanizeFaceName, humanizeHudStepText } from '../app/humanizeEntityIds';
import type { FeatureFailure } from '../app/failedFeature';
import {
  formatDiagnosticValue,
  diagnosticMetricLabels,
  resolveFeatureDiagnostic,
  type ResolvedDiagnosticEntity,
  type ResolvedFeatureDiagnostic,
  type SafeLimitRepair,
} from '../app/featureDiagnostic';
import {
  formatTextReliefTargetDisplay,
  translateTextReliefKernelRefusal,
} from '../features/plastic/textReliefDiagnosticsAndI18n';
import { formatSafeRepairLabel } from '../modeling/draftRefusalAndI18n';
import { isImeSafeShortcutEvent } from './floatingOverlaySafety';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { t as studioT, type StudioI18nKey, type StudioLocale } from '../i18n/studioI18n';
import { Button } from '@/components/ui/button';
import { Icon } from './atoms';

const VALIDATION_FIELD_KEYS: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  radius: 'diagnostic.field.radius',
  'end radius': 'diagnostic.field.endRadius',
  distance: 'diagnostic.field.distance',
  'distance 2': 'diagnostic.field.distance2',
  diameter: 'diagnostic.field.diameter',
  length: 'diagnostic.field.length',
  thickness: 'diagnostic.field.thickness',
  'wall thickness': 'diagnostic.field.wallThickness',
  angle: 'diagnostic.field.angle',
  depth: 'diagnostic.field.depth',
  width: 'diagnostic.field.width',
  height: 'diagnostic.field.height',
  pitch: 'diagnostic.field.pitch',
  'scale factor': 'diagnostic.field.scaleFactor',
  factor: 'diagnostic.field.factor',
  offset: 'diagnostic.field.offset',
  count: 'diagnostic.field.count',
  clearance: 'diagnostic.field.clearance',
  'draft angle': 'diagnostic.field.draftAngle',
  'bend radius': 'diagnostic.field.bendRadius',
  'leg size': 'diagnostic.field.legSize',
  'hole diameter': 'diagnostic.field.holeDiameter',
  'drill depth': 'diagnostic.field.drillDepth',
});

function isTextReliefFeature(failedFeature: string | undefined): boolean {
  const feat = (failedFeature ?? '').toLowerCase();
  return (
    feat.includes('text-relief') ||
    feat.includes('text relief') ||
    feat.includes('profile-relief') ||
    feat.includes('profile relief') ||
    feat.includes('텍스트 양각') ||
    feat.includes('텍스트 음각')
  );
}


export function localizeValidationFieldLabel(field: string, locale: StudioLocale): string {
  const trimmed = field.trim();
  const key = VALIDATION_FIELD_KEYS[trimmed.toLowerCase()];
  return key ? studioT(locale, key) : trimmed;
}

export function localizeFailureBadge(code: string | undefined, locale: StudioLocale): string | undefined {
  if (!code) return code;
  const upper = code.toUpperCase();
  if (upper === 'SELECTION') return studioT(locale, 'diagnostic.badge.selection');
  if (upper === 'GEOMETRY') return studioT(locale, 'diagnostic.badge.geometry');
  if (upper === 'CAPABILITY' || upper === 'UNSUPPORTED') return studioT(locale, 'diagnostic.badge.capability');
  return code;
}

/** Provide actionable, localized remediation hints when a feature fails with a generic kernel error (#673). */
export function localizeFeatureSpecificGenericHint(
  failedFeature: string | undefined,
  codeUpper: string,
  locale: StudioLocale,
): string | null {
  const feat = (failedFeature ?? '').toLowerCase();
  if (isTextReliefFeature(failedFeature)) {
    return studioT(locale, 'diagnostic.hint.textRelief');
  }
  if (feat.includes('louver') || feat.includes('루버')) {
    return studioT(locale, 'diagnostic.hint.louver');
  }
  if (codeUpper === 'CAPABILITY') {
    return studioT(locale, 'diagnostic.hint.capabilityGeneric');
  }
  return null;
}

export function localizeExtraValidationTitle(title: string, locale: StudioLocale): string | null {
  const trimmed = title.trim();
  const unknownParam = /^Unknown parameter:?\s*["']?([^"'.]+)["']?\.?$/i.exec(trimmed);
  if (unknownParam) return studioT(locale, 'diagnostic.validation.unknownParameter', { name: unknownParam[1].trim() });
  if (/^The hole misses the body\.?$/i.test(trimmed) || /^Hole\b.*\bmisses the body\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.holeMissesBody');
  }
  if (/^(?:Pick|Select)\s+a\s+face\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.pickFace');
  }
  if (/zero-thickness tangent wall/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.zeroThicknessTangent.title');
  }
  if (/^Louver footprint exceeds sheet face\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.louverExceedsFace.title');
  }
  return null;
}

export function localizeExtraValidationHint(hint: string, locale: StudioLocale): string | null {
  const trimmed = hint.trim();
  const unknownParam = /^Unknown parameter:?\s*["']?([^"'.]+)["']?\.?$/i.exec(trimmed);
  if (unknownParam) return studioT(locale, 'diagnostic.validation.unknownParameter', { name: unknownParam[1].trim() });
  const holeAt = /^Hole\s+(\d+)\s+of\s+(\d+)\s+at\s+(.+?)\s*\(([^)]+)\)\s+misses the body\b/i.exec(trimmed);
  if (holeAt) {
    const rawAxis = holeAt[4].trim();
    const axis = studioT(locale, 'diagnostic.validation.axisDirection', {
      axis: rawAxis.replace(/^along\s+/i, '').trim(),
    });
    return studioT(locale, 'diagnostic.validation.holeMissesBodyAt', {
      index: holeAt[1],
      total: holeAt[2],
      coords: holeAt[3].trim(),
      axis,
    });
  }
  if (/^(?:Move|Place)\s+the\s+hole\b.*\b(?:face|body)\.?$/i.test(trimmed) || /^The hole misses the body\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.holeMoveOntoFace');
  }
  if (/^(?:Enter a finite number|Value must be finite)\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.validation.enterFiniteNumber');
  }
  if (/^Reduce louver length\/width\/count, or offset center X\/Y away from cutouts and edges\.?$/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.louverExceedsFace.hint');
  }
  if (/grazes a face of the other at a zero-thickness contact/i.test(trimmed)) {
    return studioT(locale, 'diagnostic.zeroThicknessTangent.hint');
  }
  return null;
}

export interface FeatureFailureNoticeProps {
  error: FeatureFailure;
  id?: string;
  /** Optional pre-resolved 3D diagnostic (computed automatically from `error` if omitted). */
  diagnostic?: ResolvedFeatureDiagnostic | null;
  /** Optional document for humanizing kernel entity IDs on diagnostic chips. */
  doc?: StudioDoc;
  /** 1-click deterministic safe-limit repair handler (zero LLM tokens). */
  onApplySafeRepair?(repair: SafeLimitRepair, resolved: ResolvedFeatureDiagnostic): void;
  /** 1-click Face Overflow (`Strict -> Auto consume`) switch when Fillet/Chamfer exceeds an adjacent wall. */
  onApplyOverflowRepair?(repair: { readonly fieldKey: string; readonly value: string }, resolved: ResolvedFeatureDiagnostic): void;
  /** 1-click AI Chat repair handoff with structured `KernelDiagnostic` context (#908). */
  onAskAi?(resolved: ResolvedFeatureDiagnostic): void;
  /** Focus/select an offending entity chip in the 3D viewport. */
  onFocusEntity?(entity: ResolvedDiagnosticEntity, resolved: ResolvedFeatureDiagnostic): void;
}

export function FeatureFailureNotice({
  error,
  id,
  diagnostic,
  doc,
  onApplySafeRepair,
  onApplyOverflowRepair,
  onAskAi,
  onFocusEntity,
}: FeatureFailureNoticeProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const resolved = diagnostic ?? resolveFeatureDiagnostic({ error, bodies: [] });
  const { diagnostic: kd, safeRepair, overflowRepair, entities } = resolved;
  const unit = kd.unit ?? (resolved.family === 'draft' ? 'deg' : 'mm');
  const rawMetricLabels = diagnosticMetricLabels(kd, 'Measured');
  const metricLabels = {
    measured: rawMetricLabels.measured === 'Measured' ? t('diagnostic.metric.measured') : rawMetricLabels.measured,
    limit: rawMetricLabels.limit === 'Safe max' ? t('diagnostic.metric.safeMax') : rawMetricLabels.limit,
  };
  const hasActions = Boolean((safeRepair && onApplySafeRepair) || (overflowRepair && onApplyOverflowRepair) || onAskAi);

  const codeUpper = (kd.diagnosticCode ?? '').toUpperCase();
  const localizedCodeMap: Record<string, { titleKey?: StudioI18nKey; hintKey?: StudioI18nKey; badgeKey: StudioI18nKey }> = {
    BEAD_TOO_NARROW: { titleKey: 'diagnostic.beadTooNarrow.title', hintKey: 'diagnostic.beadTooNarrow.hint', badgeKey: 'diagnostic.beadTooNarrow.badge' },
    BEAD_TOO_DEEP: { titleKey: 'diagnostic.beadTooDeep.title', hintKey: 'diagnostic.beadTooDeep.hint', badgeKey: 'diagnostic.beadTooDeep.badge' },
    SHELL_NO_HOLLOW: { titleKey: 'diagnostic.shellNoHollow.title', hintKey: 'diagnostic.shellNoHollow.hint', badgeKey: 'diagnostic.shellNoHollow.badge' },
    SHELL_REGIONS_SHARP: { titleKey: 'diagnostic.shellRegionsSharp.title', hintKey: 'diagnostic.shellRegionsSharp.hint', badgeKey: 'diagnostic.shellRegionsSharp.badge' },
    SHELL_NOT_CLOSED: { titleKey: 'diagnostic.shellNotClosed.title', hintKey: 'diagnostic.shellNotClosed.hint', badgeKey: 'diagnostic.shellNotClosed.badge' },
    HOLE_SIZE: { titleKey: 'diagnostic.holeSize.title', hintKey: 'diagnostic.holeSize.hint', badgeKey: 'diagnostic.holeSize.badge' },
    GENERIC_REFUSAL: { badgeKey: 'diagnostic.genericRefusal.badge' },
    PARAMETER: { badgeKey: 'diagnostic.parameter.badge' },
    BAD_VALUE: { badgeKey: 'diagnostic.parameter.badge' },
    INPUT: { badgeKey: 'diagnostic.genericRefusal.badge' },
    DRAFT_REFUSAL: {
      titleKey: 'diagnostic.draftRefusal.title',
      hintKey: 'diagnostic.draftRefusal.hint',
      badgeKey: 'diagnostic.draftRefusal.badge',
    },
    RADIUS_EXCEEDS_FACE: {
      titleKey: 'diagnostic.radiusExceedsFace.title',
      hintKey: 'diagnostic.radiusExceedsFace.hint',
      badgeKey: 'diagnostic.radiusExceedsFace.badge',
    },
  };
  const mappedCode = localizedCodeMap[codeUpper];
  const rawTitle = error.title.trim();
  const rawHint = error.hint.trim();
  const rawCombined = `${rawTitle}\n${rawHint}\n${error.detail ?? ''}`;
  const isTextReliefRefusal =
    isTextReliefFeature(error.failedFeature) ||
    /profile relief requires|line-only upright slab/i.test(rawCombined);
  const textReliefRefusal = isTextReliefRefusal
    ? translateTextReliefKernelRefusal(rawCombined, locale)
    : null;
  const isGenericBuildFailure = /^The kernel could not build this$/i.test(rawTitle);
  const isGenericHint = /^Undo the last change, or adjust the values and try again\.?$/i.test(rawHint);

  const localizeValidationTitle = (title: string): string | null => {
    if (/^Enter a value$/i.test(title)) return t('diagnostic.validation.enterValue');
    if (/^The value is out of range$/i.test(title)) return t('diagnostic.validation.outOfRange');
    const validMatch = /^Enter a valid (.+)$/i.exec(title);
    if (validMatch) {
      return t('diagnostic.validation.enterValid', {
        field: localizeValidationFieldLabel(validMatch[1], locale),
      });
    }
    return localizeExtraValidationTitle(title, locale);
  };
  const localizeValidationHint = (hint: string): string | null => {
    if (/^Greater than 0 mm\.?$/i.test(hint)) return t('diagnostic.validation.gtZeroMm');
    if (/^Any number except 0 mm\.?$/i.test(hint)) return t('diagnostic.validation.nonZeroMm');
    const emptyMatch = /^(.+) is empty\.?$/i.exec(hint);
    if (emptyMatch) {
      return t('diagnostic.validation.fieldEmpty', {
        field: localizeValidationFieldLabel(emptyMatch[1], locale),
      });
    }
    const limitMatch = /^Lengths are limited to ±?([0-9.,]+)\s*mm\.?$/i.exec(hint);
    if (limitMatch) return t('diagnostic.validation.lengthLimit', { limit: limitMatch[1] });
    return localizeExtraValidationHint(hint, locale);
  };

  const isOpeningShellLimit = codeUpper === 'SHELL_REGIONS_SHARP' && /^This opening reaches a Shell limit$/i.test(rawTitle);
  const isRawSharpRegionsFailure = codeUpper === 'SHELL_REGIONS_SHARP' && !isOpeningShellLimit
    && (isGenericBuildFailure
      || /SHELL_REGIONS_SHARP/i.test(rawTitle)
      || /SHELL_REGIONS_SHARP/i.test(rawHint)
      || /sharp edge|sharp regions/i.test(rawTitle)
      || /sharp regions/i.test(rawHint));
  const isShellNotClosedDefault = codeUpper === 'SHELL_NOT_CLOSED'
    && (isGenericBuildFailure || /SHELL_NOT_CLOSED/i.test(rawTitle) || /SHELL_NOT_CLOSED/i.test(rawHint) || /not closed|could not close/i.test(rawTitle));
  const isRadiusExceedsFace = codeUpper === 'RADIUS_EXCEEDS_FACE'
    && (isGenericBuildFailure || /chamfer or fillet is too large|RADIUS_EXCEEDS_FACE|too large/i.test(rawTitle));

  const displayTitle = isOpeningShellLimit
    ? t('diagnostic.shellOpeningLimit.title')
    : isRawSharpRegionsFailure
      ? t('diagnostic.shellRegionsSharp.title')
      : isShellNotClosedDefault
        ? t('diagnostic.shellNotClosed.title')
        : isRadiusExceedsFace
          ? t('diagnostic.radiusExceedsFace.title')
          : mappedCode?.titleKey && isGenericBuildFailure
            ? t(mappedCode.titleKey)
          : isGenericBuildFailure
            ? t('diagnostic.genericBuildFailed.title')
            : localizeValidationTitle(rawTitle) ?? humanizeHudStepText(error.title, doc);
  const displayHint = textReliefRefusal && textReliefRefusal.code !== 'GENERIC_REFUSAL'
    ? textReliefRefusal.message
    : isOpeningShellLimit
      ? t('diagnostic.shellOpeningLimit.hint')
      : isRawSharpRegionsFailure
        ? t('diagnostic.shellRegionsSharp.hint')
        : isShellNotClosedDefault
          ? t('diagnostic.shellNotClosed.hint')
          : isRadiusExceedsFace && (isGenericHint || /chamfer|fillet|smaller|radius/i.test(rawHint))
            ? t('diagnostic.radiusExceedsFace.hint')
            : mappedCode?.hintKey && isGenericHint
              ? t(mappedCode.hintKey)
              : isGenericHint
                ? (localizeFeatureSpecificGenericHint(error.failedFeature, codeUpper, locale) ?? t('diagnostic.genericBuildFailed.hint'))
                : localizeValidationHint(rawHint) ?? humanizeHudStepText(error.hint, doc);
  const displayBadge = mappedCode ? t(mappedCode.badgeKey) : localizeFailureBadge(kd.diagnosticCode, locale);
  const rawDisplayFailedFeature = error.failedFeature && !/no matching history step/i.test(error.failedFeature)
    ? humanizeHudStepText(error.failedFeature, doc)
    : undefined;
  const displayFailedFeature = rawDisplayFailedFeature && isTextReliefRefusal
    ? formatTextReliefTargetDisplay(rawDisplayFailedFeature, locale)
    : rawDisplayFailedFeature;
  const viewportH = typeof window !== 'undefined' && window.innerHeight > 320 ? window.innerHeight : 760;
  const errorCardLayout = resolvePartsErrorCardLayout(viewportH, 52, 168);
  const showKernelDetails = Boolean(error.detail && (!textReliefRefusal || textReliefRefusal.requiresKernelDetails));

  return (
    <div id={id} className="hud-error" data-severity="danger" role="status" data-diagnostic-code={kd.diagnosticCode}>
      <div className="hud-error-head">
        <div className="hud-error-title">
          <Icon name="warning" small />
          <span>{displayTitle}</span>
        </div>
        {displayBadge && (
          <span className="hud-error-code mono">{displayBadge}</span>
        )}
      </div>
      <div className="hud-error-hint">{displayHint}</div>
      {displayFailedFeature && <div className="hud-error-feature">{t('hud.failedFeature', { name: displayFailedFeature })}</div>}

      {(kd.measured !== undefined || kd.limit !== undefined || entities.length > 0) && (
        <div className="hud-error-meta mono">
          {kd.measured !== undefined && (
            <span>{metricLabels.measured}: {formatDiagnosticValue(kd.measured, unit)}</span>
          )}
          {kd.limit !== undefined && (
            <span>{metricLabels.limit}: {formatDiagnosticValue(kd.limit, unit)}</span>
          )}
          {entities.slice(0, 3).map(entity => (
            <button
              key={entity.id}
              type="button"
              className="error-diag-entity-chip mono"
              title={entity.id}
              onClick={() => onFocusEntity?.(entity, resolved)}
              disabled={!onFocusEntity}
            >
              {humanizeFaceName(entity.id, doc)}
            </button>
          ))}
        </div>
      )}

      {hasActions && (
        <div className="hud-error-actions">
          {safeRepair && onApplySafeRepair && (
            <Button
              type="button"
              variant="default"
              size="xs"
              className="error-diag-apply"
              data-action="apply-safe-limit"
              onKeyDown={event => {
                if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
              }}
              onClick={() => onApplySafeRepair(safeRepair, resolved)}
            >
              {formatSafeRepairLabel(safeRepair.label, locale)}
            </Button>
          )}
          {overflowRepair && onApplyOverflowRepair && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="error-diag-overflow"
              data-action="apply-auto-consume"
              onKeyDown={event => {
                if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
              }}
              onClick={() => onApplyOverflowRepair(overflowRepair, resolved)}
            >
              {t('hud.diagnostic.autoConsumeBtn')}
            </Button>
          )}
          {onAskAi && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              className="error-diag-ai"
              data-action="ask-ai-fix"
              onKeyDown={event => {
                if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
              }}
              onClick={() => onAskAi(resolved)}
            >
              <Icon name="chat" small />
              {t('hud.askAiToFix')}
            </Button>
          )}
        </div>
      )}

      {showKernelDetails && (
        <details>
          <summary
            onKeyDown={event => {
              if (isImeSafeShortcutEvent(event, ['Enter', 'Space'])) event.stopPropagation();
            }}
          >
            {t('hud.kernelDetail')}
          </summary>
          <code>{error.detail}</code>
        </details>
      )}
    </div>
  );
}
