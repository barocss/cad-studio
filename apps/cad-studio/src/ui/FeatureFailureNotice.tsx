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
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { Icon } from './atoms';

export interface FeatureFailureNoticeProps {
  error: FeatureFailure;
  id?: string;
  /** Optional pre-resolved 3D diagnostic (computed automatically from `error` if omitted). */
  diagnostic?: ResolvedFeatureDiagnostic | null;
  /** Optional document for humanizing kernel entity IDs on diagnostic chips. */
  doc?: StudioDoc;
  /** 1-click deterministic safe-limit repair handler (zero LLM tokens). */
  onApplySafeRepair?(repair: SafeLimitRepair, resolved: ResolvedFeatureDiagnostic): void;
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
  onAskAi,
  onFocusEntity,
}: FeatureFailureNoticeProps) {
  const t = useStudioT();
  const resolved = diagnostic ?? resolveFeatureDiagnostic({ error, bodies: [] });
  const { diagnostic: kd, safeRepair, entities } = resolved;
  const unit = kd.unit ?? (resolved.family === 'draft' ? 'deg' : 'mm');
  const metricLabels = diagnosticMetricLabels(kd, 'Measured');
  const hasActions = Boolean((safeRepair && onApplySafeRepair) || onAskAi);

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
  };
  const mappedCode = localizedCodeMap[codeUpper];
  const rawTitle = error.title.trim();
  const rawHint = error.hint.trim();
  const isGenericBuildFailure = /^The kernel could not build this$/i.test(rawTitle);
  const isGenericHint = /^Undo the last change, or adjust the values and try again\.?$/i.test(rawHint);

  const localizeValidationTitle = (title: string): string | null => {
    if (/^Enter a value$/i.test(title)) return t('diagnostic.validation.enterValue');
    if (/^The value is out of range$/i.test(title)) return t('diagnostic.validation.outOfRange');
    const validMatch = /^Enter a valid (.+)$/i.exec(title);
    if (validMatch) return t('diagnostic.validation.enterValid', { field: validMatch[1] });
    return null;
  };
  const localizeValidationHint = (hint: string): string | null => {
    if (/^Greater than 0 mm\.?$/i.test(hint)) return t('diagnostic.validation.gtZeroMm');
    if (/^Any number except 0 mm\.?$/i.test(hint)) return t('diagnostic.validation.nonZeroMm');
    const emptyMatch = /^(.+) is empty\.?$/i.exec(hint);
    if (emptyMatch) return t('diagnostic.validation.fieldEmpty', { field: emptyMatch[1] });
    const limitMatch = /^Lengths are limited to ±?([0-9.,]+)\s*mm\.?$/i.exec(hint);
    if (limitMatch) return t('diagnostic.validation.lengthLimit', { limit: limitMatch[1] });
    return null;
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

  const displayTitle = isOpeningShellLimit
    ? t('diagnostic.shellOpeningLimit.title')
    : isRawSharpRegionsFailure
      ? t('diagnostic.shellRegionsSharp.title')
      : isShellNotClosedDefault
        ? t('diagnostic.shellNotClosed.title')
        : mappedCode?.titleKey && isGenericBuildFailure
          ? t(mappedCode.titleKey)
          : isGenericBuildFailure
            ? t('diagnostic.genericBuildFailed.title')
            : localizeValidationTitle(rawTitle) ?? humanizeHudStepText(error.title, doc);
  const displayHint = isOpeningShellLimit
    ? t('diagnostic.shellOpeningLimit.hint')
    : isRawSharpRegionsFailure
      ? t('diagnostic.shellRegionsSharp.hint')
      : isShellNotClosedDefault
        ? t('diagnostic.shellNotClosed.hint')
        : mappedCode?.hintKey && isGenericHint
          ? t(mappedCode.hintKey)
          : isGenericHint
            ? t('diagnostic.genericBuildFailed.hint')
            : localizeValidationHint(rawHint) ?? humanizeHudStepText(error.hint, doc);
  const displayBadge = mappedCode ? t(mappedCode.badgeKey) : kd.diagnosticCode;
  const displayFailedFeature = error.failedFeature && !/no matching history step/i.test(error.failedFeature)
    ? humanizeHudStepText(error.failedFeature, doc)
    : undefined;

  return (
    <div id={id} className="hud-error" role="status" data-diagnostic-code={kd.diagnosticCode}>
      <div className="hud-error-head">
        <div className="hud-error-title">{displayTitle}</div>
        {displayBadge && (
          <span className="hud-error-code mono">{displayBadge}</span>
        )}
      </div>
      <div>{displayHint}</div>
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
            <button
              type="button"
              className="primary small error-diag-apply"
              data-action="apply-safe-limit"
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={() => onApplySafeRepair(safeRepair, resolved)}
            >
              {safeRepair.label}
            </button>
          )}
          {onAskAi && (
            <button
              type="button"
              className="ghost small error-diag-ai"
              data-action="ask-ai-fix"
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={() => onAskAi(resolved)}
            >
              <Icon name="chat" small />
              {t('hud.askAiToFix')}
            </button>
          )}
        </div>
      )}

      {error.detail && (
        <details>
          <summary onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
            {t('hud.kernelDetail')}
          </summary>
          <code>{error.detail}</code>
        </details>
      )}
    </div>
  );
}
