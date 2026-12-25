// Inline floating AI Drawing Copilot bar at the top of .dw-canvas: Auto-Dim, Fix Issues, AI GD&T & Review.
import { Icon } from '../atoms';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import { loadStudioLocale, t as studioT, type StudioMessageKey } from '../../i18n/studioI18n';

type TranslateFn = (key: StudioMessageKey, params?: Record<string, string | number>) => string;

export interface DrawingAiContext {
  sheetName: string;
  dimensionCount: number;
  issueCodes: readonly string[];
  issueMessages?: readonly string[];
  scopeKind?: 'part' | 'assembly';
}

function summarizeDrawingContext(ctx: DrawingAiContext): string {
  const uniqueCodes = [...new Set(ctx.issueCodes)];
  const issuesSummary = uniqueCodes.length > 0 ? uniqueCodes.join(', ') : 'none';
  const dimWord = ctx.dimensionCount === 1 ? 'dimension' : 'dimensions';
  const scopeNote = ctx.scopeKind === 'assembly' ? ' (assembly scope)' : '';
  return `Sheet: ${ctx.sheetName}${scopeNote} · ${ctx.dimensionCount} ${dimWord} · Open issue codes: ${issuesSummary}`;
}

export function buildDrawingAutoDimPrompt(ctx: DrawingAiContext): string {
  return [
    `Lay out and auto-dimension this drawing (${summarizeDrawingContext(ctx)}).`,
    'Ensure overall sizes, key steps, hole positions, and callouts are cleanly placed without overlaps, keeping existing authored controls.',
  ].join('\n');
}

export function buildDrawingFixIssuesPrompt(ctx: DrawingAiContext): string {
  const details = ctx.issueMessages?.length
    ? `\nOpen issues:\n${ctx.issueMessages.slice(0, 6).map(m => `- ${m}`).join('\n')}`
    : '';
  return [
    `Fix the open drawing issues (${summarizeDrawingContext(ctx)}).${details}`,
    'Resolve overlaps, missing dimensions, lost references, and datum/tolerance warnings while preserving intentional controls.',
  ].join('\n');
}

export function buildDrawingGdtReviewPrompt(ctx: DrawingAiContext): string {
  return [
    `Review this engineering drawing for GD&T, datums, and manufacturing completeness (${summarizeDrawingContext(ctx)}).`,
    'Suggest datum scheme (A/B/C), critical geometric tolerances (flatness, perpendicularity, position, concentricity), and any missing inspection callouts.',
  ].join('\n');
}

export interface DrawingAiCopilotBarProps {
  context: DrawingAiContext;
  canAutoDimension: boolean;
  canFixIssues: boolean;
  issueCount: number;
  busy?: boolean;
  onAutoDimension(): void;
  onFixIssues(): void;
  onAskDrawingAi?(prompt: string): void;
  t?: TranslateFn;
}

export function DrawingAiCopilotBarView({
  context,
  canAutoDimension,
  canFixIssues,
  issueCount,
  busy = false,
  onAutoDimension,
  onFixIssues,
  onAskDrawingAi,
  t: tProp,
}: DrawingAiCopilotBarProps) {
  const fallbackLocale = loadStudioLocale();
  const t: TranslateFn = tProp ?? ((key, params) => studioT(fallbackLocale, key, params));
  const clean = issueCount === 0;
  const issueWord = issueCount === 1 ? t('drawing.aiBar.issueSingular') : t('drawing.aiBar.issuePlural');

  return (
    <div className="card dw-ai-bar" role="toolbar" aria-label={t('drawWs.aiBar.ariaToolbar')}>
      <div className="dw-ai-group" data-ai-group="primary">
        <button
          type="button"
          className="dw-ai-btn font-semibold"
          data-ai-action="auto-dim"
          data-ai-tier="primary"
          disabled={busy || !canAutoDimension}
          aria-label={t('drawing.aiBar.autoDim')}
          title={
            canAutoDimension
              ? t('drawing.aiBar.autoDimDesc')
              : context.scopeKind === 'assembly'
                ? t('drawDims.assemblyNotice')
                : t('drawing.aiBar.autoDimDisabledDesc')
          }
          data-tip={t('drawing.aiBar.autoDim')}
          data-tip-desc={
            canAutoDimension
              ? t('drawing.aiBar.autoDimDesc')
              : context.scopeKind === 'assembly'
                ? t('drawDims.assemblyNotice')
                : t('drawing.aiBar.autoDimDisabledDesc')
          }
          onClick={() => {
            if (canAutoDimension) onAutoDimension();
          }}
        >
          <Icon name="straighten" small />
          <span>{t('drawing.aiBar.autoDim')}</span>
        </button>
        {onAskDrawingAi && (
          <button
            type="button"
            className="dw-ai-btn dw-ai-sub opacity-80 hover:opacity-100"
            data-ai-action="auto-dim-ai"
            data-ai-tier="secondary"
            disabled={busy}
            aria-label={t('drawing.aiBar.askAiLayoutTip')}
            data-tip={t('drawing.aiBar.askAiLayoutTip')}
            data-tip-desc={t('drawing.aiBar.askAiLayoutDesc')}
            onClick={() => onAskDrawingAi(buildDrawingAutoDimPrompt(context))}
          >
            <Icon name="lightbulb" small />
            <span>AI</span>
          </button>
        )}
      </div>

      <span className="dw-ai-sep" aria-hidden="true" />

      <div className="dw-ai-group">
        {clean ? (
          <button
            type="button"
            className="dw-ai-btn clean"
            data-ai-action="fix-issues"
            disabled
            aria-label={t('drawing.aiBar.zeroIssues')}
            data-tip={t('drawing.aiBar.noIssuesTip')}
          >
            <Icon name="check_circle" small />
            <span>{t('drawing.aiBar.zeroIssues')}</span>
          </button>
        ) : canFixIssues ? (
          <>
            <button
              type="button"
              className="dw-ai-btn warn font-semibold"
              data-ai-action="fix-issues"
              data-ai-tier="primary"
              disabled={busy}
              aria-label={t('drawWs.aiBar.ariaFixCount', { count: issueCount, word: issueWord })}
              data-tip={`${t('drawing.aiBar.fixVerb')} ${issueCount} ${issueWord}`}
              data-tip-desc={t('drawing.aiBar.fixIssuesDesc')}
              onClick={onFixIssues}
            >
              <Icon name="healing" small />
              <span>{t('drawing.aiBar.fixVerb')}</span>
              <span className="dw-ai-badge">{issueCount}</span>
              <span>{issueWord}</span>
            </button>
            {onAskDrawingAi && (
              <button
                type="button"
                className="dw-ai-btn dw-ai-sub opacity-80 hover:opacity-100"
                data-ai-action="ask-ai-fix"
                data-ai-tier="secondary"
                disabled={busy}
                aria-label={t('drawing.aiBar.askAiToFix')}
                data-tip={t('drawing.aiBar.askAiToFix')}
                data-tip-desc={t('drawing.aiBar.askAiFixDesc')}
                onClick={() => onAskDrawingAi(buildDrawingFixIssuesPrompt(context))}
              >
                <Icon name="chat" small />
                <span>{t('drawing.aiBar.askAiShort')}</span>
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className="dw-ai-btn warn"
            data-ai-action="ask-ai-fix"
            disabled={busy || !onAskDrawingAi}
            aria-label={t('drawWs.aiBar.ariaAskAiFixCount', { count: issueCount, word: issueWord })}
            data-tip={t('drawing.aiBar.askAiToFix')}
            data-tip-desc={t('drawing.aiBar.manualFixDesc')}
            onClick={() => onAskDrawingAi?.(buildDrawingFixIssuesPrompt(context))}
          >
            <Icon name="warning" small />
            <span>{t('drawing.aiBar.askAiToFix')}</span>
            <span className="dw-ai-badge">{issueCount}</span>
          </button>
        )}
      </div>

      <span className="dw-ai-sep" aria-hidden="true" />

      <button
        type="button"
        className="dw-ai-btn dw-ai-sub opacity-85 hover:opacity-100"
        data-ai-action="gdt-review"
        data-ai-tier="secondary"
        disabled={busy || !onAskDrawingAi}
        aria-label={t('drawWs.aiBar.ariaGdtReview')}
        data-tip={t('drawing.aiBar.gdtReview')}
        data-tip-desc={t('drawing.aiBar.gdtReviewDesc')}
        onClick={() => onAskDrawingAi?.(buildDrawingGdtReviewPrompt(context))}
      >
        <Icon name="chat" small />
        <span>{t('drawing.aiBar.gdtReview')}</span>
      </button>
    </div>
  );
}

export function DrawingAiCopilotBar(props: DrawingAiCopilotBarProps) {
  const t = useStudioT();
  return <DrawingAiCopilotBarView {...props} t={t} />;
}
