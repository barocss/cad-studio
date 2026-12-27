import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChatCollapsibleSection } from '@/components/ui/chat';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { BarocadParam } from './barocadCompiler';
import { BarocadCodeEditor, BarocadHighlightedCode } from './BarocadCodeEditor';
import { extractBarocadErrorLines } from './barocadSyntaxTokenizer';
import { createBarocadSliderCoalescer, type BarocadParamUpdateHandler } from './paramSliderCoalescer';
import {
  resolveBarocadParamDisplayMeta,
  type BarocadParamDisplayMeta,
  type BuildBarocadCardData,
  type BuildBarocadEditResult,
  type BuildChatMessage,
  type BuildCritiqueItem,
  type BuildVariantCard,
  type BuildVisualPassReport,
} from './buildModeTypes';

function formatParamValue(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function BarocadParamInput({
  param,
  meta,
  onCommit,
}: {
  readonly param: BarocadParam;
  readonly meta: BarocadParamDisplayMeta;
  readonly onCommit: (value: number) => void;
}) {
  const formatted = formatParamValue(param.value);
  const [draft, setDraft] = useState(formatted);
  const cancelledRef = useRef(false);

  useEffect(() => {
    setDraft(formatParamValue(param.value));
  }, [param.value]);

  const commit = () => {
    const trimmed = draft.trim();
    const nextVal = Number(trimmed);
    if (
      !trimmed
      || !Number.isFinite(nextVal)
      || (!meta.allowZeroOrNegative && nextVal <= 0)
    ) {
      setDraft(formatParamValue(param.value));
      return;
    }
    const normalizedVal = meta.dimensionType === 'count' ? Math.round(nextVal) : nextVal;
    if (Math.abs(normalizedVal - param.value) > 1e-6) {
      onCommit(normalizedVal);
    } else {
      setDraft(formatParamValue(param.value));
    }
  };

  return (
    <Input
      type="number"
      value={draft}
      min={param.min}
      max={param.max}
      step={meta.inputStep}
      aria-label={meta.primaryLabel}
      data-build-barocad-param={param.name}
      className="h-6 w-16 border-[#2c3448] bg-[#0f131d] px-1.5 py-0 text-right font-mono text-[11px] text-[#f1f5f9]"
      onChange={event => {
        cancelledRef.current = false;
        setDraft(event.target.value);
      }}
      onBlur={() => {
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        commit();
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          cancelledRef.current = false;
          commit();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          cancelledRef.current = true;
          setDraft(formatParamValue(param.value));
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function BuildVisualPassCard({ report }: { readonly report: BuildVisualPassReport }) {
  const t = useStudioT();
  const [sheetOpen, setSheetOpen] = useState(false);
  const { phase, score, defects, contactSheetUrl } = report;
  const isReviewing = phase === 'reviewing';
  const isPatching = phase === 'patching';
  const isPassed = phase === 'passed';
  const isPatched = phase === 'patched';
  const isReverted = phase === 'reverted';

  const step2Label = isReviewing
    ? t('buildMode.visualPass.step2Active')
    : t('buildMode.visualPass.step2Done');
  const step3Label = isPatching
    ? t('buildMode.visualPass.step3Active')
    : isPatched
      ? t('buildMode.visualPass.step3Done')
      : isPassed
        ? t('buildMode.visualPass.step3Passed')
        : isReverted
          ? t('buildMode.visualPass.step3Reverted')
          : null;

  return (
    <div
      className="flex flex-col gap-1.5 rounded-lg border border-primary/35 bg-[#111827] px-2.5 py-2"
      data-build-visual-pass="true"
      data-build-visual-pass-phase={phase}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1 text-[11px] font-medium">
          <span className="rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-emerald-200">
            {t('buildMode.visualPass.step1')} ✓
          </span>
          <span className="text-[#64748b]" aria-hidden="true">→</span>
          <span
            className={
              isReviewing
                ? 'animate-pulse rounded border border-primary/60 bg-primary/20 px-1.5 py-0.5 text-[var(--studio-accent-text)]'
                : 'rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-emerald-200'
            }
          >
            {step2Label}{!isReviewing && phase !== 'pass1-done' ? ' ✓' : ''}
          </span>
          {step3Label && (
            <>
              <span className="text-[#64748b]" aria-hidden="true">→</span>
              <span
                className={
                  isPatching
                    ? 'animate-pulse rounded border border-primary/60 bg-primary/20 px-1.5 py-0.5 text-[var(--studio-accent-text)]'
                    : isReverted
                      ? 'rounded border border-amber-500/45 bg-amber-500/12 px-1.5 py-0.5 text-amber-200'
                      : 'rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-emerald-200'
                }
              >
                {step3Label}{isPatched || isPassed ? ' ✓' : ''}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {typeof score === 'number' && (
            <span
              className={
                score >= 80
                  ? 'rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-200'
                  : 'rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-200'
              }
              data-build-visual-pass-score={score}
            >
              {t('buildMode.visualPass.score', { score })}
            </span>
          )}
          {contactSheetUrl && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-5 border-[#2c364d] bg-[#161c29] px-1.5 text-[11px] text-[#cbd5e1] hover:border-primary/60 hover:text-white"
              onClick={() => setSheetOpen(prev => !prev)}
              data-build-visual-pass-sheet-toggle="true"
            >
              {t('buildMode.visualPass.sheetToggle')}
            </Button>
          )}
        </div>
      </div>

      {sheetOpen && contactSheetUrl && (
        <div className="overflow-hidden rounded border border-[#2a344a] bg-[#090d16]">
          <img
            src={contactSheetUrl}
            alt="ISO / FRONT / RIGHT / TOP"
            className="block h-auto w-full"
            data-build-visual-pass-sheet-img="true"
          />
        </div>
      )}

      {defects.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-[#232c40] pt-1.5" data-build-visual-pass-defects="true">
          <span className="text-[11px] font-medium text-[#94a3b8]">
            {t('buildMode.visualPass.defectsHeader', { count: defects.length })}
          </span>
          {defects.map((defect, idx) => (
            <div
              key={`${defect.view}-${defect.severity}-${idx}`}
              className="rounded border border-[#263046] bg-[#0f1420] px-2 py-1 text-[11px] leading-snug"
            >
              <span
                className={
                  defect.severity === 'critical'
                    ? 'mr-1.5 font-mono font-semibold text-rose-300'
                    : defect.severity === 'major'
                      ? 'mr-1.5 font-mono font-semibold text-amber-300'
                      : 'mr-1.5 font-mono font-medium text-[#94a3b8]'
                }
              >
                [{defect.view.toUpperCase()} · {defect.severity}]
              </span>
              <span className="text-[#e2e8f0]">{defect.issue}</span>
              <span className="mt-0.5 block text-[var(--studio-accent-text)]">→ {defect.fixHint}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BarocadCodeCard({
  messageId,
  barocad,
  streaming,
  canReplay,
  onReplay,
  onUpdateParam,
  onEditSource,
  onSelfImprove,
  onDownload,
}: {
  readonly messageId: string;
  readonly barocad: BuildBarocadCardData;
  readonly streaming?: boolean;
  readonly canReplay?: boolean;
  readonly onReplay?: () => void;
  readonly onUpdateParam?: BarocadParamUpdateHandler;
  readonly onEditSource?: (messageId: string, nextSource: string) => BuildBarocadEditResult;
  readonly onSelfImprove?: (messageId: string) => void;
  readonly onDownload?: (source: string) => void;
}) {
  const t = useStudioT();
  const [codeExpanded, setCodeExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftSource, setDraftSource] = useState(barocad.source);
  const [editError, setEditError] = useState<string | null>(null);
  const [sliderDrafts, setSliderDrafts] = useState<Record<string, number>>({});
  const sliderDraftsRef = useRef<Record<string, number>>({});
  const dirtySlidersRef = useRef<Set<string>>(new Set());
  const onUpdateParamRef = useRef(onUpdateParam);
  onUpdateParamRef.current = onUpdateParam;
  const sliderCoalescerRef = useRef<ReturnType<typeof createBarocadSliderCoalescer> | null>(null);
  if (!sliderCoalescerRef.current) {
    sliderCoalescerRef.current = createBarocadSliderCoalescer((msgId, paramName, value, options) => {
      onUpdateParamRef.current?.(msgId, paramName, value, options);
    });
  }
  const passedCount = barocad.checks.filter(c => c.passed).length;

  useEffect(() => {
    return () => {
      sliderCoalescerRef.current?.cancelAll();
    };
  }, []);

  useEffect(() => {
    if (!editing) {
      setDraftSource(barocad.source);
    }
  }, [barocad.source, editing]);

  useEffect(() => {
    // Clear optimistic slider values once committed params arrive for idle sliders.
    setSliderDrafts(prev => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const [name, val] of Object.entries(prev)) {
        if (dirtySlidersRef.current.has(name)) {
          next[name] = val;
        } else {
          changed = true;
        }
      }
      if (!changed) return prev;
      sliderDraftsRef.current = next;
      return next;
    });
  }, [barocad.params]);

  const handleSliderPreview = (paramName: string, nextVal: number) => {
    dirtySlidersRef.current.add(paramName);
    sliderDraftsRef.current = { ...sliderDraftsRef.current, [paramName]: nextVal };
    setSliderDrafts(sliderDraftsRef.current);
    sliderCoalescerRef.current?.schedulePreview(messageId, paramName, nextVal);
  };

  const handleSliderCommit = (paramName: string) => {
    if (!dirtySlidersRef.current.has(paramName)) return;
    dirtySlidersRef.current.delete(paramName);
    const nextVal = sliderDraftsRef.current[paramName];
    if (nextVal === undefined) return;
    const nextDrafts = { ...sliderDraftsRef.current };
    delete nextDrafts[paramName];
    sliderDraftsRef.current = nextDrafts;
    setSliderDrafts(nextDrafts);
    sliderCoalescerRef.current?.commit(messageId, paramName, nextVal);
  };

  const handleInputCommit = (paramName: string, nextVal: number) => {
    dirtySlidersRef.current.delete(paramName);
    const nextDrafts = { ...sliderDraftsRef.current };
    delete nextDrafts[paramName];
    sliderDraftsRef.current = nextDrafts;
    setSliderDrafts(nextDrafts);
    sliderCoalescerRef.current?.commit(messageId, paramName, nextVal);
  };

  const handleStartEdit = () => {
    setDraftSource(barocad.source);
    setEditError(null);
    setEditing(true);
    setCodeExpanded(true);
  };

  const handleCancelEdit = () => {
    setEditing(false);
    setEditError(null);
    setDraftSource(barocad.source);
  };

  const handleApplyEdit = () => {
    if (!onEditSource) return;
    const res = onEditSource(messageId, draftSource);
    if (res.ok) {
      setEditing(false);
      setEditError(null);
    } else {
      setEditError(res.error);
    }
  };

  const cardErrorLines = useMemo(
    () => (editError ? extractBarocadErrorLines([editError]) : new Set<number>()),
    [editError],
  );

  return (
    <div
      className="min-w-0 max-w-full space-y-2 overflow-hidden rounded-xl border border-[#2a3142] bg-[#121622] p-2.5"
      data-build-barocad-card="true"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-md border border-[#3b82f6]/40 bg-[#3b82f6]/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#7db4ff]">
            {t('buildMode.barocad.title')}
          </span>
          {barocad.parts.length > 0 && (
            <span className="rounded-md border border-[#2a3142] bg-[#1a2030] px-1.5 py-0.5 font-mono text-[11px] text-[#cbd5e1]">
              {t('buildMode.barocad.partsCount', { count: barocad.parts.length })}
            </span>
          )}
          {barocad.params.length > 0 && (
            <span className="rounded-md border border-[#2a3142] bg-[#1a2030] px-1.5 py-0.5 font-mono text-[11px] text-[#cbd5e1]">
              {t('buildMode.barocad.paramsCount', { count: barocad.params.length })}
            </span>
          )}
          {barocad.checks.length > 0 && (
            <span
              className={
                passedCount === barocad.checks.length
                  ? 'rounded-md border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] text-emerald-300'
                  : 'rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-300'
              }
            >
              {t('buildMode.barocad.checksPassed', { passed: passedCount, total: barocad.checks.length })}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {onReplay && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={streaming || canReplay === false}
              className="h-6 border-primary/45 bg-primary/15 px-2 text-[11px] font-medium text-[#7db4ff] hover:bg-primary/25 hover:text-white disabled:opacity-40"
              onClick={onReplay}
              data-build-card-replay="true"
            >
              {t('buildMode.replay.cardBtn')}
            </Button>
          )}
          {onSelfImprove && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={streaming}
              className="h-6 border-[#3b82f6]/40 bg-[#3b82f6]/15 px-2 text-[11px] font-medium text-[#7db4ff] hover:bg-[#3b82f6]/25 hover:text-white disabled:opacity-40"
              onClick={() => onSelfImprove(messageId)}
              data-build-barocad-improve="true"
            >
              {t('buildMode.barocad.selfImprove')}
            </Button>
          )}
          {onDownload && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-6 border-[#2a3142] bg-[#1a2030] px-2 text-[11px] font-medium text-[#cbd5e1] hover:border-[#3b82f6]/50 hover:text-white"
              onClick={() => onDownload(barocad.source)}
              data-build-barocad-download="true"
            >
              {t('buildMode.barocad.download')}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-[11px] font-medium text-[#7db4ff] hover:bg-[#1e2638] hover:text-white"
            onClick={() => setCodeExpanded(v => !v)}
            data-build-barocad-toggle="true"
          >
            {codeExpanded ? t('buildMode.barocad.hideCode') : t('buildMode.barocad.showCode')}
          </Button>
        </div>
      </div>

      {barocad.patchSummary && barocad.patchSummary.appliedCount > 0 && (
        <div className="flex flex-wrap items-center gap-1" data-build-barocad-patch-summary="true">
          <span className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#7db4ff]">
            {barocad.patchSummary.removedCount > 0 || barocad.patchSummary.addedOrUpdatedCount > 0
              ? t('buildMode.patch.summaryDetail', {
                  updated: barocad.patchSummary.addedOrUpdatedCount,
                  removed: barocad.patchSummary.removedCount,
                })
              : t('buildMode.patch.summaryBadge', { applied: barocad.patchSummary.appliedCount })}
            {barocad.patchSummary.warningCount > 0
              ? t('buildMode.patch.summaryWarnings', { count: barocad.patchSummary.warningCount })
              : ''}
          </span>
        </div>
      )}

      {barocad.params.length > 0 && (
        <div className="grid min-w-0 max-w-full grid-cols-2 gap-1.5" data-build-barocad-params="true">
          {barocad.params.map(p => {
            const meta = resolveBarocadParamDisplayMeta(p);
            const liveValue = Object.prototype.hasOwnProperty.call(sliderDrafts, p.name)
              ? sliderDrafts[p.name]
              : p.value;
            const liveParam = liveValue === p.value ? p : { ...p, value: liveValue };
            const unitText =
              meta.unitBadge === 'count'
                ? t('buildMode.barocad.unitCount')
                : meta.unitBadge === 'ratio'
                  ? t('buildMode.barocad.unitRatio')
                  : meta.unitBadge;
            return (
              <div
                key={p.name}
                className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-[#23293a] bg-[#171c29] px-2.5 py-2"
                data-build-barocad-param-tile={p.name}
              >
                {meta.codeNameBadge ? (
                  <>
                    <div className="min-w-0" title={meta.tooltip}>
                      <span
                        className="block break-words text-xs font-medium leading-snug text-[#e2e8f0]"
                        data-build-barocad-param-label={p.name}
                      >
                        {meta.primaryLabel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className="min-w-0 truncate font-mono text-[11px] text-[#94a3b8]"
                        title={meta.codeNameBadge}
                        data-build-barocad-param-code={p.name}
                      >
                        {meta.codeNameBadge}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <BarocadParamInput
                          param={liveParam}
                          meta={meta}
                          onCommit={nextVal => handleInputCommit(p.name, nextVal)}
                        />
                        {unitText && (
                          <span
                            className="rounded border border-[#2c3448] bg-[#101521] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#7db4ff]"
                            data-build-barocad-param-unit={p.name}
                            data-build-barocad-param-unit-code={meta.unitBadge ?? undefined}
                          >
                            {unitText}
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="min-w-0 flex-1" title={meta.tooltip}>
                      <span
                        className="block truncate font-mono text-xs text-[#cbd5e1]"
                        data-build-barocad-param-label={p.name}
                      >
                        {meta.primaryLabel}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <BarocadParamInput
                        param={liveParam}
                        meta={meta}
                        onCommit={nextVal => handleInputCommit(p.name, nextVal)}
                      />
                      {unitText && (
                        <span
                          className="rounded border border-[#2c3448] bg-[#101521] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#7db4ff]"
                          data-build-barocad-param-unit={p.name}
                          data-build-barocad-param-unit-code={meta.unitBadge ?? undefined}
                        >
                          {unitText}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                {meta.hasBounds && (
                  <Slider
                    min={meta.min!}
                    max={meta.max!}
                    step={meta.sliderStep}
                    value={Math.max(meta.min!, Math.min(meta.max!, liveValue))}
                    disabled={streaming}
                    aria-label={meta.primaryLabel}
                    onValueChange={nextVal => handleSliderPreview(p.name, nextVal)}
                    onPointerUp={() => handleSliderCommit(p.name)}
                    onPointerCancel={() => handleSliderCommit(p.name)}
                    onKeyUp={() => handleSliderCommit(p.name)}
                    onBlur={() => handleSliderCommit(p.name)}
                    className="w-full"
                    data-build-barocad-param-slider={p.name}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {barocad.checks.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {barocad.checks.map((c, idx) => (
            <span
              key={`${c.expr}-${idx}`}
              className={
                c.passed
                  ? 'inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300'
                  : 'inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300'
              }
            >
              <span>{c.passed ? '✓' : '!'}</span>
              <span>{c.expr}</span>
            </span>
          ))}
        </div>
      )}

      {codeExpanded && (
        <div className="min-w-0 max-w-full space-y-1.5" data-build-barocad-drawer="true">
          {!editing ? (
            <div className="relative min-w-0 max-w-full">
              {onEditSource && (
                <div className="mb-1.5 flex items-center justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={streaming}
                    className="h-6 border-[#2a3142] bg-[#1a2030] px-2 text-[11px] font-medium text-[#cbd5e1] hover:border-[#3b82f6]/50 hover:text-white disabled:opacity-40"
                    onClick={handleStartEdit}
                    data-build-barocad-edit="true"
                  >
                    {t('buildMode.barocad.editCode')}
                  </Button>
                </div>
              )}
              <BarocadHighlightedCode
                source={barocad.source}
                className="max-h-56 w-full max-w-full overflow-auto rounded-lg border border-[#23293a] bg-[#0c0f17] p-2 font-mono text-[11px] leading-relaxed"
              />
            </div>
          ) : (
            <div className="min-w-0 max-w-full space-y-1.5 rounded-lg border border-[#3b82f6]/45 bg-[#0c0f17] p-2">
              <BarocadCodeEditor
                value={draftSource}
                onChange={setDraftSource}
                onCommit={handleApplyEdit}
                onEscape={handleCancelEdit}
                errorLines={cardErrorLines}
                placeholder={t('buildMode.barocad.editPlaceholder')}
                ariaLabel={t('buildMode.barocad.title')}
                editorRole="card"
                className="h-44 max-h-72 min-h-[140px]"
              />
              {editError && (
                <div
                  role="alert"
                  className="whitespace-pre-wrap rounded-md border border-rose-500/45 bg-rose-500/10 px-2 py-1.5 font-mono text-[11px] leading-snug text-rose-200"
                  data-build-barocad-edit-error="true"
                >
                  {editError}
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#94a3b8]">
                  {t('buildMode.barocad.editHint')}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-6 border-[#2a3142] bg-[#1a2030] px-2 text-[11px] font-medium text-[#cbd5e1] hover:text-white"
                    onClick={handleCancelEdit}
                    data-build-barocad-cancel="true"
                  >
                    {t('buildMode.barocad.cancelEdit')}
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="xs"
                    disabled={streaming || !draftSource.trim()}
                    className="h-6 bg-[#3b82f6] px-2.5 text-[11px] font-semibold text-white hover:bg-[#2563eb] disabled:opacity-40"
                    onClick={handleApplyEdit}
                    data-build-barocad-apply="true"
                  >
                    {t('buildMode.barocad.applyCode')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface BuildArchitectSpecCardProps {
  readonly spec: string;
  readonly streaming?: boolean;
  readonly defaultExpanded?: boolean;
}

/** Expandable/collapsible card displaying Stage 1 AI Architect engineering planning output. */
export function BuildArchitectSpecCard({
  spec,
  streaming = false,
  defaultExpanded = false,
}: BuildArchitectSpecCardProps) {
  const t = useStudioT();
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null);
  const expanded = expandedOverride ?? (streaming || defaultExpanded);

  return (
    <ChatCollapsibleSection
      open={expanded}
      onOpenChange={nextOpen => setExpandedOverride(nextOpen)}
      icon={<Icon name="lightbulb" small />}
      title={t('buildMode.architect.cardTitle')}
      badgeText={
        streaming
          ? t('buildMode.architect.planningBadge')
          : t('buildMode.architect.completedBadge')
      }
      badgePulse={streaming}
      badgeTestId={streaming ? 'data-build-architect-streaming' : undefined}
      tone="info"
      toggleAriaLabel={t('buildMode.architect.toggleAria')}
      cardDataAttr={{ 'data-build-architect-card': 'true' }}
      triggerDataAttr={{ 'data-build-architect-toggle': 'true' }}
      contentDataAttr={{ 'data-build-architect-spec': 'true' }}
      contentClassName="max-h-56 overflow-y-auto bg-[#0f1320]/80"
    >
      <p className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[#cbd5e1]">
        {spec}
      </p>
    </ChatCollapsibleSection>
  );
}

export interface BuildChatCardsProps {
  readonly message: BuildChatMessage;
  readonly isPillsCollapsed: boolean;
  readonly canUndo: boolean;
  readonly streaming?: boolean;
  readonly reconnecting?: boolean;
  readonly onReconnectChat?: () => void;
  readonly onOpenSamples?: () => void;
  readonly onOpenCodeTab?: () => void;
  readonly onFixFailedBarocad?: (source: string, error: string) => void;
  readonly onCopyServerCmd?: () => void;
  readonly onTogglePills: () => void;
  readonly onUndo: () => void;
  readonly onSelectVariant: (messageId: string, variant: BuildVariantCard) => void;
  readonly onRefineVariant: (variant: BuildVariantCard) => void;
  readonly onToggleCritiqueItem: (messageId: string, itemId: string) => void;
  readonly onApplyCritique: (messageId: string, items: readonly BuildCritiqueItem[]) => void;
  readonly onUpdateBarocadParam?: BarocadParamUpdateHandler;
  readonly onEditBarocadSource?: (messageId: string, nextSource: string) => BuildBarocadEditResult;
  readonly onSelfImproveBarocad?: (messageId: string) => void;
  readonly onDownloadBarocad?: (source: string) => void;
  readonly canReplay?: boolean;
  readonly onReplayBarocad?: () => void;
}

export function BuildChatCards({
  message,
  isPillsCollapsed,
  canUndo,
  streaming,
  reconnecting,
  onReconnectChat,
  onOpenSamples,
  onOpenCodeTab,
  onFixFailedBarocad,
  onCopyServerCmd,
  onTogglePills,
  onUndo,
  onSelectVariant,
  onRefineVariant,
  onToggleCritiqueItem,
  onApplyCritique,
  onUpdateBarocadParam,
  onEditBarocadSource,
  onSelfImproveBarocad,
  onDownloadBarocad,
  canReplay,
  onReplayBarocad,
}: BuildChatCardsProps) {
  const t = useStudioT();
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [failedCodeOpen, setFailedCodeOpen] = useState(false);
  const failedErrorLines = useMemo(
    () => (message.failedBarocad ? extractBarocadErrorLines([message.failedBarocad.error]) : new Set<number>()),
    [message.failedBarocad],
  );

  const handleCopyCmd = () => {
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1800);
    if (onCopyServerCmd) {
      onCopyServerCmd();
      return;
    }
    try {
      void navigator.clipboard?.writeText('pnpm chat');
    } catch {
      // Clipboard may be unavailable in non-secure contexts
    }
  };

  return (
    <>
      {message.isOfflineGuidance && (
        <div
          className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[#f1f5f9]"
          data-build-offline-card="true"
        >
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-amber-200">
            <Icon name="warning" small />
            <span>{t('buildMode.offline.title')}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2a3142] bg-[#0c0f17] px-2.5 py-1.5 font-mono text-[11.5px]">
            <span className="text-[#94a3b8]">
              {t('buildMode.offline.copyCmdLabel')}{' '}
              <code className="font-semibold text-[#7db4ff]">pnpm chat</code>
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-6 border-[#2a3142] bg-[#1a2030] px-2 text-[11px] font-medium text-[#cbd5e1] hover:border-primary/60 hover:text-white"
              onClick={handleCopyCmd}
              data-build-offline-copy-cmd="true"
            >
              {copiedCmd ? t('buildMode.offline.copied') : t('buildMode.offline.copyBtn')}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onReconnectChat && (
              <Button
                type="button"
                variant="default"
                size="xs"
                disabled={reconnecting}
                className="h-7 gap-1 bg-primary px-2.5 text-[12px] font-semibold text-white hover:bg-primary/90 disabled:opacity-50"
                onClick={onReconnectChat}
                data-build-offline-reconnect="true"
              >
                <Icon name="refresh" small />
                <span>
                  {reconnecting ? t('buildMode.offline.reconnecting') : t('buildMode.offline.reconnect')}
                </span>
              </Button>
            )}
            {onOpenSamples && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-7 gap-1 border-[#2a3142] bg-[#1a2030] px-2.5 text-[12px] font-medium text-[#cbd5e1] hover:border-primary/60 hover:text-white"
                onClick={onOpenSamples}
                data-build-offline-open-samples="true"
              >
                <Icon name="lightbulb" small />
                <span>{t('buildMode.offline.openSamples')}</span>
              </Button>
            )}
            {onOpenCodeTab && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-7 gap-1 border-[#2a3142] bg-[#1a2030] px-2.5 text-[12px] font-medium text-[#7db4ff] hover:border-primary/60 hover:text-white"
                onClick={onOpenCodeTab}
                data-build-offline-open-code="true"
              >
                <Icon name="code" small />
                <span>{t('buildMode.offline.openCode')}</span>
              </Button>
            )}
          </div>
        </div>
      )}
      {message.isInterrupted && (
        <div
          className="inline-flex items-center gap-1.5 rounded-md border border-[#333c52] bg-[#121622] px-2 py-0.5 text-[11px] font-medium text-[#94a3b8]"
          data-build-interrupted-badge="true"
        >
          <span>■</span>
          <span>{t('buildMode.status.interruptedBadge')}</span>
        </div>
      )}
      {message.failedBarocad && (
        <div className="min-w-0 max-w-full space-y-2" data-build-failed-barocad-card="true">
          <ChatCollapsibleSection
            open={failedCodeOpen}
            onOpenChange={setFailedCodeOpen}
            icon={<Icon name="code" small />}
            title={t('buildMode.barocad.showFailedCode')}
            badgeText={t('buildMode.barocad.failedBadge')}
            tone="neutral"
            cardDataAttr={{ 'data-build-failed-barocad-drawer': 'true' }}
            triggerDataAttr={{ 'data-build-failed-barocad-toggle': 'true' }}
            contentDataAttr={{ 'data-build-failed-barocad-code': 'true' }}
            contentClassName="p-2"
          >
            <BarocadHighlightedCode
              source={message.failedBarocad.source}
              errorLines={failedErrorLines}
              className="max-h-56 w-full max-w-full overflow-auto rounded-lg border border-rose-500/35 bg-[#0c0f17] p-2 font-mono text-[11px] leading-relaxed"
            />
          </ChatCollapsibleSection>
          {(onFixFailedBarocad || onOpenCodeTab) && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {onOpenCodeTab && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={onOpenCodeTab}
                  data-build-failed-barocad-open-code="true"
                  className="h-7 gap-1 px-2.5 text-[12px] font-medium"
                >
                  <Icon name="code" small />
                  <span>{t('buildMode.tab.code')}</span>
                </Button>
              )}
              {onFixFailedBarocad && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={streaming}
                  onClick={() => onFixFailedBarocad(message.failedBarocad!.source, message.failedBarocad!.error)}
                  data-build-failed-barocad-fix="true"
                  className="h-7 gap-1 border-rose-400/50 bg-rose-500/20 px-2.5 text-[12px] font-medium text-white hover:bg-rose-500/30 disabled:opacity-40"
                >
                  <Icon name="build" small />
                  <span>{t('buildMode.code.fixWithAi')}</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {message.barocad && (
        <BarocadCodeCard
          messageId={message.id}
          barocad={message.barocad}
          streaming={streaming}
          canReplay={canReplay}
          onReplay={onReplayBarocad}
          onUpdateParam={onUpdateBarocadParam}
          onEditSource={onEditBarocadSource}
          onSelfImprove={onSelfImproveBarocad}
          onDownload={onDownloadBarocad}
        />
      )}
      {message.fourGates && (
        <div
          className="space-y-1.5 rounded-lg border border-[#2a3142] bg-[#121722] p-2"
          data-build-four-gates-strip="true"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
            <span className="mr-0.5 text-[#94a3b8]">{t('buildMode.gates.header')}</span>
            <span
              data-build-gate="1"
              className={
                message.fourGates.gate1Manifold.passed
                  ? 'rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300'
                  : 'rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 text-rose-200'
              }
            >
              {t('buildMode.gates.manifold')} {message.fourGates.gate1Manifold.passed ? '✓' : '✕'}
            </span>
            <span
              data-build-gate="2"
              className={
                message.fourGates.gate2StaticInterference.passed
                  ? 'rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300'
                  : 'rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 text-rose-200'
              }
            >
              {t('buildMode.gates.interference')} {message.fourGates.gate2StaticInterference.passed ? '✓' : '✕'}
            </span>
            <span
              data-build-gate="3"
              className={
                message.fourGates.gate3KinematicStroke.passed
                  ? 'rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300'
                  : 'rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-amber-200'
              }
            >
              {t('buildMode.gates.stroke', { pct: message.fourGates.gate3KinematicStroke.minStrokePct })}{' '}
              {message.fourGates.gate3KinematicStroke.passed ? '✓' : '✕'}
            </span>
            <span
              data-build-gate="4"
              className={
                message.fourGates.gate4StressCoherence.passed
                  ? 'rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300'
                  : 'rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-amber-200'
              }
            >
              {t('buildMode.gates.stress')} {message.fourGates.gate4StressCoherence.passed ? '✓' : '!'}
            </span>
          </div>
          {message.fourGates.gate3KinematicStroke.failingMates.map(fm => (
            <p
              key={fm.mateId}
              className="font-mono text-[10.5px] leading-snug text-amber-200"
              data-build-gate-blocker={fm.mateId}
            >
              {t('buildMode.gates.mateBlockedDetail', {
                mate: fm.mateId,
                value: fm.blockedAtValue ?? fm.minLimit,
                pct: fm.achievedPct,
                blocker: fm.blockerBodyId ?? fm.partA,
              })}
            </p>
          ))}
          {message.fourGates.gate2StaticInterference.overlappingPairs.slice(0, 3).map(op => (
            <p
              key={`${op.bodyAKey}-${op.bodyBKey}`}
              className="font-mono text-[10.5px] leading-snug text-rose-200"
              data-build-gate-overlap={`${op.bodyAName}-${op.bodyBName}`}
            >
              {t('buildMode.gates.overlapDetail', { a: op.bodyAName, b: op.bodyBName })}
            </p>
          ))}
          {message.fourGates.qualityAudit && message.fourGates.qualityAudit.unusedParams.length > 0 && (
            <p
              className="font-mono text-[10.5px] leading-snug text-amber-200"
              data-build-audit-unused-params="true"
            >
              {t('buildMode.gates.unusedParams', {
                names: message.fourGates.qualityAudit.unusedParams.slice(0, 6).join(', '),
              })}
            </p>
          )}
          {message.fourGates.qualityAudit && message.fourGates.qualityAudit.floatingBodies.slice(0, 3).map(fb => (
            <p
              key={fb.bodyId}
              className="font-mono text-[10.5px] leading-snug text-amber-200"
              data-build-audit-floating={fb.bodyId}
            >
              {t('buildMode.gates.floatingBody', {
                body: fb.bodyId,
                nearest: fb.nearestBodyId,
                gap: fb.gapMm,
              })}
            </p>
          ))}
          {message.fourGates.qualityAudit?.disconnectedIslands?.slice(0, 3).map(island => (
            <p
              key={island.bodyIds.join(',')}
              className="font-mono text-[10.5px] leading-snug text-amber-200"
              data-build-audit-island={island.bodyIds[0]}
            >
              {t('buildMode.gates.disconnectedIsland', {
                bodies: island.bodyIds.slice(0, 3).join(', '),
                nearest: island.nearestMainBodyId,
                gap: island.gapMm,
              })}
            </p>
          ))}
          {message.fourGates.qualityAudit?.studyMaterialWarning && (
            <p
              className="font-mono text-[10.5px] leading-snug text-amber-200"
              data-build-audit-study-material="true"
            >
              {t('buildMode.gates.studyMaterialMismatch', {
                detail: message.fourGates.qualityAudit.studyMaterialWarning,
              })}
            </p>
          )}
        </div>
      )}
      {message.visualPass && (
        <BuildVisualPassCard report={message.visualPass} />
      )}
      {message.verificationPills && message.verificationPills.length > 0 && (
        <ChatCollapsibleSection
          open={!isPillsCollapsed}
          onOpenChange={() => onTogglePills()}
          icon={<Icon name="check" small />}
          title={t('buildMode.chat.verifiedHeader', { count: message.verificationPills.length })}
          tone="success"
          cardDataAttr={{ 'data-build-verification-card': 'true' }}
        >
          <div className="flex flex-wrap gap-1.5">
            {message.verificationPills.map(pill => (
              <span
                key={pill.id}
                className={
                  pill.ok
                    ? 'inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-[#121a19] px-2 py-0.5 font-mono text-[11px] text-emerald-300'
                    : 'inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-300'
                }
              >
                <span className="text-[#94a3b8]">{pill.label}:</span>
                <span>{pill.value}</span>
              </span>
            ))}
          </div>
        </ChatCollapsibleSection>
      )}

      {message.specDiffs && message.specDiffs.length > 0 && (
        <div
          className="rounded-lg border border-[#2a3142] bg-[#131722] p-2.5"
          data-build-delta-card="true"
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
              {t('buildMode.chat.deltaTitle')}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-auto px-1 py-0 text-[12px] font-medium text-[#7db4ff] hover:bg-transparent hover:underline disabled:opacity-40"
              disabled={!canUndo}
              onClick={onUndo}
            >
              {t('buildMode.undo')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {message.specDiffs.map((diff, idx) => (
              <span
                key={`${diff.param}-${idx}`}
                className="inline-flex items-center gap-1 rounded-md border border-[#2c3448] bg-[#1a2030] px-2 py-0.5 font-mono text-[11px] text-[#e2e8f0]"
              >
                <span className="text-[#94a3b8]">{diff.param}:</span>
                <span className="text-[#94a3b8] line-through">{diff.from}</span>
                <span className="text-[#7db4ff]">→</span>
                <span className="font-semibold text-white">
                  {diff.to}
                  {diff.unit ? ` ${diff.unit}` : ''}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {message.variants && message.variants.length > 0 && (
        <div className="space-y-2" data-build-variants-card="true">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
            {t('buildMode.chat.variantsTitle')}
          </div>
          <div className="grid grid-cols-1 gap-2">
            {message.variants.map(variant => {
              const isActive = message.activeVariantId === variant.id;
              return (
                <div
                  key={variant.id}
                  className={
                    isActive
                      ? 'flex items-center gap-2.5 rounded-xl border-2 border-[#3b82f6] bg-[#1a2236] p-2.5 transition-colors'
                      : 'flex items-center gap-2.5 rounded-xl border border-[#2a3142] bg-[#131722] p-2.5 transition-colors hover:border-[#3b82f6]/50'
                  }
                >
                  <Button
                    type="button"
                    variant="ghost"
                    className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2.5 p-0 text-left hover:bg-transparent"
                    onClick={() => onSelectVariant(message.id, variant)}
                    data-build-variant-card={variant.key}
                  >
                    <span
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/15 font-mono text-[12px] font-bold text-white shadow-inner"
                      style={{ background: variant.swatchGradient }}
                    >
                      {variant.key}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-semibold text-[#f1f5f9]">
                        {variant.title}
                      </span>
                      <span className="block truncate text-[11px] text-[#94a3b8]">
                        {variant.subtitle}
                      </span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 shrink-0 border-[#3b82f6]/40 bg-[#3b82f6]/15 px-2 text-[11px] font-medium text-[#7db4ff] hover:bg-[#3b82f6]/25 hover:text-white"
                    onClick={() => onRefineVariant(variant)}
                  >
                    {t('buildMode.chat.refineThis')}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {message.critiqueItems && message.critiqueItems.length > 0 && (
        <div
          className="space-y-2 rounded-xl border border-[#2a3142] bg-[#131722] p-3"
          data-build-critique-card="true"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#f1f5f9]">
              {t('buildMode.chat.critiqueTitle')}
            </span>
            <div className="flex items-center gap-1.5">
              {message.critiqueApplied && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-6 border-[#2a3142] bg-transparent px-2 text-[11px] font-medium text-[#cbd5e1] hover:border-[#3b82f6]/50"
                  disabled={!canUndo}
                  onClick={onUndo}
                >
                  {t('buildMode.undo')}
                </Button>
              )}
              <Button
                type="button"
                variant="default"
                size="xs"
                className="h-7 bg-[#3b82f6] px-2.5 text-[12px] font-medium text-white hover:bg-[#2563eb] disabled:opacity-40"
                disabled={!message.critiqueItems.some(i => i.checked)}
                onClick={() => onApplyCritique(message.id, message.critiqueItems ?? [])}
                data-build-critique-apply="true"
              >
                {message.critiqueApplied ? t('buildMode.chat.applied') : t('buildMode.chat.applyAll')}
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            {message.critiqueItems.map(item => (
              <label
                key={item.id}
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#232836] bg-[#181d2a] p-2 hover:border-[#3b82f6]/40"
              >
                <Checkbox
                  className="mt-0.5"
                  checked={item.checked}
                  onCheckedChange={() => onToggleCritiqueItem(message.id, item.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-medium text-[#e2e8f0]">
                    {item.title}
                  </span>
                  <span className="block text-[11px] text-[#94a3b8]">
                    {item.detail}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
