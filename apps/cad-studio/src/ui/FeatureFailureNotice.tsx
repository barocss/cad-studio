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
  const localizedCodeMap: Record<string, { titleKey: StudioI18nKey; hintKey: StudioI18nKey; badgeKey: StudioI18nKey }> = {
    BEAD_TOO_NARROW: { titleKey: 'diagnostic.beadTooNarrow.title', hintKey: 'diagnostic.beadTooNarrow.hint', badgeKey: 'diagnostic.beadTooNarrow.badge' },
    BEAD_TOO_DEEP: { titleKey: 'diagnostic.beadTooDeep.title', hintKey: 'diagnostic.beadTooDeep.hint', badgeKey: 'diagnostic.beadTooDeep.badge' },
    SHELL_NO_HOLLOW: { titleKey: 'diagnostic.shellNoHollow.title', hintKey: 'diagnostic.shellNoHollow.hint', badgeKey: 'diagnostic.shellNoHollow.badge' },
    HOLE_SIZE: { titleKey: 'diagnostic.holeSize.title', hintKey: 'diagnostic.holeSize.hint', badgeKey: 'diagnostic.holeSize.badge' },
  };
  const mappedCode = localizedCodeMap[codeUpper];
  const isGenericBuildFailure = /^The kernel could not build this$/i.test(error.title.trim());
  const isGenericHint = /^Undo the last change, or adjust the values and try again\.?$/i.test(error.hint.trim());

  const displayTitle = mappedCode && isGenericBuildFailure
    ? t(mappedCode.titleKey)
    : isGenericBuildFailure
      ? t('diagnostic.genericBuildFailed.title')
      : humanizeHudStepText(error.title, doc);
  const displayHint = mappedCode && isGenericHint
    ? t(mappedCode.hintKey)
    : isGenericHint
      ? t('diagnostic.genericBuildFailed.hint')
      : humanizeHudStepText(error.hint, doc);
  const displayBadge = mappedCode ? t(mappedCode.badgeKey) : kd.diagnosticCode;
  const displayFailedFeature = error.failedFeature ? humanizeHudStepText(error.failedFeature, doc) : undefined;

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
