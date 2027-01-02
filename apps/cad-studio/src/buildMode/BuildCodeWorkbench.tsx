import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  compileBarocad,
  type BarocadCompileResult,
} from './barocadCompiler';
import {
  formatBarocadSourceSafe,
  getOrEvaluateCompiledDoc,
  lintBarocadSourceSafe,
  preflightAndRepairBarocadSource,
  repairBarocadSourceSafe,
  verifyCompiledBarocad,
  type AppliedRepair,
  type LintIssue,
} from './barocadRuntimeWiring';
import { BarocadCodeEditor } from './BarocadCodeEditor';
import { extractBarocadErrorLines } from './barocadSyntaxTokenizer';
import { buildAtomicBarocadDoc } from './buildLookPresets';
import type { BuildBarocadEditResult } from './buildModeTypes';

export interface BuildCodeLiveStats {
  readonly lineCount: number;
  readonly bodyCount: number | null;
  readonly manifoldOk: boolean | null;
  readonly compileMs: number | null;
  readonly error: string | null;
  readonly ok: boolean;
  readonly lintIssues: readonly LintIssue[];
  readonly repairableFixes: readonly AppliedRepair[];
}

export function evaluateBuildCodeDraft(
  source: string,
  fileName: string,
): {
  readonly stats: BuildCodeLiveStats;
  readonly compiled: Extract<BarocadCompileResult, { readonly ok: true }> | null;
} {
  const lineCount = source.length === 0 ? 0 : source.split(/\r?\n/).length;
  if (!source.trim()) {
    return {
      stats: {
        lineCount,
        bodyCount: null,
        manifoldOk: null,
        compileMs: null,
        error: null,
        ok: true,
        lintIssues: [],
        repairableFixes: [],
      },
      compiled: null,
    };
  }
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const lintRes = lintBarocadSourceSafe(source);
  const preflightRes = lintRes.ok ? null : preflightAndRepairBarocadSource(source, true);
  const repairableFixes = preflightRes?.changed ? preflightRes.fixes : [];
  const compiled = compileBarocad(source, fileName);
  const verified = verifyCompiledBarocad(compiled);
  const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const compileMs = Math.max(0, Math.round(finishedAt - startedAt));

  if (!verified.ok) {
    return {
      stats: {
        lineCount,
        bodyCount: null,
        manifoldOk: false,
        compileMs,
        error: verified.errors[0] ?? 'Invalid BaroCAD',
        ok: false,
        lintIssues: lintRes.issues,
        repairableFixes,
      },
      compiled: null,
    };
  }

  const manifoldOk = verified.verifiedBodies.every(body => {
    const topo = body.topology;
    if (!topo) return true;
    return (topo.openShells ?? 0) === 0 && topo.kind !== 'sheet';
  });

  return {
    stats: {
      lineCount,
      bodyCount: verified.verifiedBodies.length,
      manifoldOk,
      compileMs,
      error: null,
      ok: true,
      lintIssues: lintRes.issues,
      repairableFixes,
    },
    compiled: verified.compiled,
  };
}

export interface BuildCodeWorkbenchProps {
  readonly fileName: string;
  readonly currentBarocadSource: string | null;
  readonly hasDocNodes: boolean;
  readonly render: RenderSettings;
  readonly liveAiConnected: boolean;
  readonly streaming: boolean;
  readonly onApplySource: (nextSource: string) => BuildBarocadEditResult;
  readonly onPreviewDoc?: (previewDoc: StudioDoc | null) => void;
  readonly onDecompileCurrentDoc?: () => void;
  readonly onDownloadBarocad?: (source: string) => void;
  readonly onImportBarocadFile?: (file: File) => void;
  readonly onOpenSamples?: () => void;
  readonly onFixWithAi?: (source: string, errorMessage: string) => void;
  readonly onNotify?: (title: string, hint: string) => void;
}

const CODE_WIDTH_STORAGE_KEY = 'barocss.buildCodeWidthPx';
const CODE_WRAP_STORAGE_KEY = 'barocss.buildCodeSoftWrap';
const DEFAULT_CODE_WIDTH_PX = 460;
const MIN_CODE_WIDTH_PX = 340;
const MAX_CODE_WIDTH_PX = 760;

function readInitialCodeWidthPx(): number {
  if (typeof window === 'undefined') return DEFAULT_CODE_WIDTH_PX;
  const raw = Number(window.localStorage.getItem(CODE_WIDTH_STORAGE_KEY));
  if (!Number.isFinite(raw)) return DEFAULT_CODE_WIDTH_PX;
  return Math.max(MIN_CODE_WIDTH_PX, Math.min(MAX_CODE_WIDTH_PX, Math.round(raw)));
}

function readInitialSoftWrap(): boolean {
  if (typeof window === 'undefined') return true;
  const raw = window.localStorage.getItem(CODE_WRAP_STORAGE_KEY);
  return raw === null ? true : raw === '1';
}

export function BuildCodeWorkbench({
  fileName,
  currentBarocadSource,
  hasDocNodes,
  render,
  liveAiConnected,
  streaming,
  onApplySource,
  onPreviewDoc,
  onDecompileCurrentDoc,
  onDownloadBarocad,
  onImportBarocadFile,
  onOpenSamples,
  onFixWithAi,
  onNotify,
}: BuildCodeWorkbenchProps) {
  const t = useStudioT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastCommittedRef = useRef<string>(currentBarocadSource ?? '');
  const justAppliedRef = useRef(false);
  const [draftSource, setDraftSource] = useState<string>(currentBarocadSource ?? '');
  const draftHistoryRef = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const [compiling, setCompiling] = useState(false);
  const [stats, setStats] = useState<BuildCodeLiveStats>(() =>
    evaluateBuildCodeDraft(currentBarocadSource ?? '', fileName).stats,
  );

  const commitDraftChange = useCallback((nextSource: string) => {
    setDraftSource(prev => {
      if (nextSource === prev) return prev;
      const past = draftHistoryRef.current.past;
      past.push(prev);
      if (past.length > 100) past.shift();
      draftHistoryRef.current.future = [];
      return nextSource;
    });
  }, []);

  const handleDraftUndo = useCallback(() => {
    const hist = draftHistoryRef.current;
    if (hist.past.length === 0) return;
    setDraftSource(prev => {
      const previous = hist.past.pop();
      if (previous === undefined) return prev;
      hist.future.push(prev);
      return previous;
    });
  }, []);

  const handleDraftRedo = useCallback(() => {
    const hist = draftHistoryRef.current;
    if (hist.future.length === 0) return;
    setDraftSource(prev => {
      const next = hist.future.pop();
      if (next === undefined) return prev;
      hist.past.push(prev);
      return next;
    });
  }, []);

  // Sync editor when external actions (AI generation, sample load, decompile, undo/restore) update source
  useEffect(() => {
    const incoming = currentBarocadSource ?? '';
    if (incoming !== lastCommittedRef.current) {
      lastCommittedRef.current = incoming;
      draftHistoryRef.current = { past: [], future: [] };
      setDraftSource(incoming);
      setStats(evaluateBuildCodeDraft(incoming, fileName).stats);
      setCompiling(false);
      onPreviewDoc?.(null);
    }
  }, [currentBarocadSource, fileName, onPreviewDoc]);

  const isDirty = draftSource !== (currentBarocadSource ?? '');

  // Debounced live recompile (350 ms) updating diagnostics and live viewport preview without spamming Undo stack
  useEffect(() => {
    if (!isDirty) {
      setCompiling(false);
      if (justAppliedRef.current) {
        justAppliedRef.current = false;
        return;
      }
      onPreviewDoc?.(null);
      return;
    }
    justAppliedRef.current = false;
    setCompiling(true);
    const timerId = window.setTimeout(() => {
      const result = evaluateBuildCodeDraft(draftSource, fileName);
      setStats(result.stats);
      setCompiling(false);
      if (result.compiled) {
        if (result.compiled.evalResult) {
          getOrEvaluateCompiledDoc(result.compiled);
        }
        const { nextDoc } = buildAtomicBarocadDoc(result.compiled.doc, render, result.compiled.render);
        onPreviewDoc?.(nextDoc);
      } else {
        onPreviewDoc?.(null);
      }
    }, 350);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [draftSource, fileName, isDirty, onPreviewDoc, render]);

  // Clear transient preview when workbench unmounts (e.g. switching away from Code tab)
  useEffect(() => {
    return () => {
      onPreviewDoc?.(null);
    };
  }, [onPreviewDoc]);

  const handleFormat = useCallback(() => {
    if (!draftSource.trim() || streaming) return;
    const formatted = formatBarocadSourceSafe(draftSource);
    if (!formatted.ok) {
      onNotify?.(
        t('buildMode.code.title'),
        t('buildMode.code.formatFailedToast', { error: formatted.error }),
      );
      return;
    }
    if (!formatted.changed) {
      onNotify?.(t('buildMode.code.title'), t('buildMode.code.alreadyFormattedToast'));
      return;
    }
    commitDraftChange(formatted.source);
    onNotify?.(t('buildMode.code.title'), t('buildMode.code.formattedToast'));
  }, [commitDraftChange, draftSource, onNotify, streaming, t]);

  const handleAutoFix = useCallback(() => {
    if (!draftSource.trim() || streaming) return;
    const repaired = repairBarocadSourceSafe(draftSource);
    if (!repaired.changed || repaired.fixes.length === 0) {
      onNotify?.(t('buildMode.code.title'), t('buildMode.code.noAutoFixToast'));
      return;
    }
    commitDraftChange(repaired.source);
    const evaluated = evaluateBuildCodeDraft(repaired.source, fileName);
    setStats(evaluated.stats);
    if (evaluated.compiled) {
      if (evaluated.compiled.evalResult) {
        getOrEvaluateCompiledDoc(evaluated.compiled);
      }
      const { nextDoc } = buildAtomicBarocadDoc(evaluated.compiled.doc, render, evaluated.compiled.render);
      onPreviewDoc?.(nextDoc);
    }
    onNotify?.(
      t('buildMode.code.title'),
      t('buildMode.code.autoFixedToast', { count: repaired.fixes.length }),
    );
  }, [commitDraftChange, draftSource, fileName, onNotify, onPreviewDoc, render, streaming, t]);

  const handleApply = useCallback(() => {
    if (!draftSource.trim() || streaming) return;
    const result = onApplySource(draftSource);
    if (result.ok) {
      justAppliedRef.current = true;
      lastCommittedRef.current = draftSource;
      const evaluated = evaluateBuildCodeDraft(draftSource, fileName);
      setStats(evaluated.stats);
      onNotify?.(t('buildMode.code.title'), t('buildMode.code.appliedToast'));
    } else {
      setStats(prev => ({
        ...prev,
        ok: false,
        manifoldOk: false,
        error: result.error,
      }));
    }
  }, [draftSource, fileName, onApplySource, onNotify, streaming, t]);

  const liveLineCount = useMemo(
    () => (draftSource.length === 0 ? 0 : draftSource.split(/\r?\n/).length),
    [draftSource],
  );
  const errorLines = useMemo(() => {
    const merged = stats.error ? new Set(extractBarocadErrorLines([stats.error])) : new Set<number>();
    for (const issue of stats.lintIssues) {
      if (Number.isInteger(issue.line) && issue.line >= 1) {
        merged.add(issue.line);
      }
    }
    return merged;
  }, [stats.error, stats.lintIssues]);
  const [panelWidthPx, setPanelWidthPx] = useState<number>(readInitialCodeWidthPx);
  const [softWrap, setSoftWrap] = useState<boolean>(readInitialSoftWrap);
  const [resizing, setResizing] = useState(false);
  const dragResizeRef = useRef<{ startX: number; startW: number } | null>(null);

  const toggleSoftWrap = useCallback(() => {
    setSoftWrap(prev => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        try { window.localStorage.setItem(CODE_WRAP_STORAGE_KEY, next ? '1' : '0'); } catch { /* ignore */ }
      }
      return next;
    });
  }, []);

  const handleResizePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragResizeRef.current = { startX: event.clientX, startW: panelWidthPx };
    setResizing(true);
  }, [panelWidthPx]);

  const handleResizePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragResizeRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const next = Math.max(MIN_CODE_WIDTH_PX, Math.min(MAX_CODE_WIDTH_PX, Math.round(drag.startW + dx)));
    setPanelWidthPx(next);
  }, []);

  const handleResizePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragResizeRef.current) return;
    dragResizeRef.current = null;
    setResizing(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (typeof window !== 'undefined') {
      try { window.localStorage.setItem(CODE_WIDTH_STORAGE_KEY, String(panelWidthPx)); } catch { /* ignore */ }
    }
  }, [panelWidthPx]);

  const showEmptyState = !currentBarocadSource && !draftSource.trim();

  return (
    <div
      style={{ width: `min(${panelWidthPx}px, 54%)` }}
      className="relative z-20 flex h-full min-h-0 min-w-[320px] shrink-0 flex-col overflow-hidden border-r border-[#232836] bg-[#141821]"
      data-build-code-workbench="true"
      data-build-code-width={panelWidthPx}
    >
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232836] bg-[#151a27] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/20 text-[#7db4ff]">
            <Icon name="code" small />
          </span>
          <span className="truncate text-[13px] font-semibold text-[#f1f5f9]">
            {t('buildMode.code.title')}
          </span>
          {isDirty && (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-300">
              {t('buildMode.code.unsavedBadge')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={streaming || !draftSource.trim()}
            title={t('buildMode.code.formatTip')}
            onClick={handleFormat}
            data-build-code-format="true"
            className="h-7 gap-1 border-[#2a3142] bg-[#1a2030] px-2 text-[12px] text-[#cbd5e1] hover:border-primary/60 hover:text-white disabled:opacity-40"
          >
            <Icon name="format_line_spacing" small />
            <span>{t('buildMode.code.format')}</span>
          </Button>
          {stats.repairableFixes.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={streaming}
              title={t('buildMode.code.autoFixTip')}
              onClick={handleAutoFix}
              data-build-code-auto-fix="true"
              className="h-7 gap-1 border-emerald-400/60 bg-emerald-500/20 px-2 text-[12px] font-semibold text-emerald-200 hover:bg-emerald-500/30 hover:text-white disabled:opacity-40"
            >
              <Icon name="build" small />
              <span>{t('buildMode.code.autoFixCount', { count: stats.repairableFixes.length })}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-pressed={softWrap}
            title={t('buildMode.code.wrapTip')}
            onClick={toggleSoftWrap}
            data-build-code-wrap-toggle="true"
            className={
              softWrap
                ? 'h-7 gap-1 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-[#7db4ff] hover:bg-primary/25 hover:text-white'
                : 'h-7 gap-1 border-[#2a3142] bg-[#1a2030] px-2 text-[12px] text-[#cbd5e1] hover:border-primary/60 hover:text-white'
            }
          >
            <Icon name="wrap_text" small />
            <span>{t('buildMode.code.wrap')}</span>
          </Button>
          {onDecompileCurrentDoc && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={streaming || !hasDocNodes}
              onClick={onDecompileCurrentDoc}
              data-build-code-decompile="true"
              className="h-7 gap-1 border-[#2a3142] bg-[#1a2030] px-2 text-[12px] text-[#cbd5e1] hover:border-primary/60 hover:text-white disabled:opacity-40"
            >
              <Icon name="wrap_text" small />
              <span>{t('buildMode.code.decompile')}</span>
            </Button>
          )}
          {onImportBarocadFile && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={streaming}
              onClick={() => fileInputRef.current?.click()}
              data-build-code-import="true"
              className="h-7 gap-1 border-[#2a3142] bg-[#1a2030] px-2 text-[12px] text-[#cbd5e1] hover:border-primary/60 hover:text-white disabled:opacity-40"
            >
              <Icon name="file_open" small />
              <span>{t('buildMode.code.import')}</span>
            </Button>
          )}
          {onDownloadBarocad && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!draftSource.trim()}
              onClick={() => onDownloadBarocad(draftSource)}
              data-build-code-download="true"
              className="h-7 gap-1 border-[#2a3142] bg-[#1a2030] px-2 text-[12px] text-[#cbd5e1] hover:border-primary/60 hover:text-white disabled:opacity-40"
            >
              <Icon name="download" small />
              <span>{t('buildMode.code.download')}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={streaming || !draftSource.trim()}
            onClick={handleApply}
            data-build-code-apply="true"
            className="h-7 bg-primary px-2.5 text-[12px] font-semibold text-white hover:bg-primary/90 disabled:opacity-40"
          >
            <span>{t('buildMode.code.applyShortcut')}</span>
          </Button>
        </div>
      </div>

      {/* Live Diagnostics Status Bar */}
      <div
        className="flex flex-wrap items-center gap-2 border-b border-[#232836] bg-[#10141f] px-3 py-1.5 font-mono text-[11px] text-[#94a3b8]"
        data-build-code-status="true"
      >
        <span>{t('buildMode.code.linesCount', { count: liveLineCount })}</span>
        {stats.bodyCount !== null && (
          <span className="text-[#cbd5e1]">
            {t('buildMode.code.bodiesCount', { count: stats.bodyCount })}
          </span>
        )}
        {stats.manifoldOk !== null && !stats.error && (
          <span
            className={
              stats.manifoldOk
                ? 'rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300'
                : 'rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-amber-300'
            }
          >
            {stats.manifoldOk ? t('buildMode.code.manifoldOk') : t('buildMode.code.manifoldWarn')}
          </span>
        )}
        {draftSource.trim().length > 0 && (
          stats.lintIssues.length === 0 ? (
            <span
              data-build-code-lint-status="ok"
              className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300"
            >
              {t('buildMode.code.lintOk')}
            </span>
          ) : (
            <span
              data-build-code-lint-status="issues"
              className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-amber-200"
            >
              {t('buildMode.code.lintIssuesCount', { count: stats.lintIssues.length })}
            </span>
          )
        )}
        {compiling ? (
          <span className="text-[#7db4ff]">{t('buildMode.code.compiling')}</span>
        ) : (
          stats.compileMs !== null && (
            <span className="ml-auto text-[#94a3b8]">
              {t('buildMode.code.compileMs', { ms: stats.compileMs })}
            </span>
          )
        )}
      </div>

      {/* Body: Empty State or Editor */}
      {showEmptyState ? (
        <div
          className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
          data-build-code-empty="true"
        >
          <h3 className="text-[14px] font-semibold text-[#f1f5f9]">
            {t('buildMode.code.emptyTitle')}
          </h3>
          <p className="max-w-xs break-keep text-[12px] leading-relaxed text-[#94a3b8]">
            {t('buildMode.code.emptyBody')}
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            {hasDocNodes && onDecompileCurrentDoc && (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={onDecompileCurrentDoc}
                data-build-code-empty-decompile="true"
                className="h-8 gap-1.5 bg-primary px-3 text-[12px] font-semibold text-white"
              >
                <Icon name="wrap_text" small />
                <span>{t('buildMode.code.decompile')}</span>
              </Button>
            )}
            {onOpenSamples && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenSamples}
                data-build-code-empty-samples="true"
                className="h-8 gap-1.5 border-[#2a3142] bg-[#1a2030] px-3 text-[12px] text-[#7db4ff] hover:border-primary/60 hover:text-white"
              >
                <Icon name="lightbulb" small />
                <span>{t('buildMode.offline.openSamples')}</span>
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setDraftSource('param size = 40 [10..120]\nbox main size=[size, size, size]\n')}
            className="text-[12px] text-[#94a3b8] hover:text-white"
          >
            {t('buildMode.code.placeholder')}
          </Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <BarocadCodeEditor
            value={draftSource}
            onChange={commitDraftChange}
            onCommit={handleApply}
            onUndo={handleDraftUndo}
            onRedo={handleDraftRedo}
            onFormat={handleFormat}
            errorLines={errorLines}
            placeholder={t('buildMode.code.placeholder')}
            ariaLabel={t('buildMode.code.title')}
            editorRole="workbench"
            softWrap={softWrap}
            className="rounded-none border-0"
          />
        </div>
      )}

      {/* Inline Preflight / Lint Diagnostics (Zero-LLM Auto-Fix) */}
      {!stats.error && stats.lintIssues.length > 0 && (
        <div
          role="status"
          data-build-code-lint-banner="true"
          className="mx-2.5 mb-2.5 flex flex-col gap-2 rounded-lg border border-amber-500/45 bg-amber-500/10 p-2.5 text-[12px] text-amber-100"
        >
          <p className="whitespace-pre-wrap break-words font-mono text-[11px] leading-snug">
            {stats.lintIssues
              .slice(0, 3)
              .map(issue => `L${issue.line}: ${issue.message}`)
              .join('\n')}
          </p>
          {stats.repairableFixes.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[11px] text-emerald-200">
                {stats.repairableFixes
                  .slice(0, 2)
                  .map(fix => `${fix.from} → ${fix.to}`)
                  .join(' · ')}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={streaming}
                onClick={handleAutoFix}
                data-build-code-lint-auto-fix="true"
                className="h-7 shrink-0 gap-1 border-emerald-400/60 bg-emerald-500/20 px-2.5 text-[12px] font-semibold text-white hover:bg-emerald-500/30 disabled:opacity-40"
              >
                <Icon name="build" small />
                <span>{t('buildMode.code.autoFixCount', { count: stats.repairableFixes.length })}</span>
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Inline Compile Error Diagnostics + 1-Click Auto-Fix (Zero-LLM) & Fix with AI */}
      {stats.error && (
        <div
          role="alert"
          data-build-code-error="true"
          className="mx-2.5 mb-2.5 flex flex-col gap-2 rounded-lg border border-rose-500/45 bg-rose-500/10 p-2.5 text-[12px] text-rose-200"
        >
          <p className="whitespace-pre-wrap break-words font-mono text-[11px] leading-snug">
            {stats.error}
          </p>
          {(stats.repairableFixes.length > 0 || (liveAiConnected && onFixWithAi)) && (
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {stats.repairableFixes.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={streaming}
                  onClick={handleAutoFix}
                  data-build-code-error-auto-fix="true"
                  className="h-7 gap-1 border-emerald-400/60 bg-emerald-500/20 px-2.5 text-[12px] font-semibold text-white hover:bg-emerald-500/30 disabled:opacity-40"
                >
                  <Icon name="build" small />
                  <span>{t('buildMode.code.autoFixCount', { count: stats.repairableFixes.length })}</span>
                </Button>
              )}
              {liveAiConnected && onFixWithAi && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={streaming}
                  onClick={() => onFixWithAi(draftSource, stats.error ?? '')}
                  data-build-code-fix-ai="true"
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

      <Input
        ref={fileInputRef}
        type="file"
        hidden
        accept=".barocad,.bcad,.txt"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file && onImportBarocadFile) {
            onImportBarocadFile(file);
          }
          event.target.value = '';
        }}
      />

      {/* Resizable Right-Edge Grip Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('buildMode.code.resizeAria')}
        aria-valuemin={MIN_CODE_WIDTH_PX}
        aria-valuemax={MAX_CODE_WIDTH_PX}
        aria-valuenow={panelWidthPx}
        data-build-code-resize-handle="true"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        onDoubleClick={() => {
          setPanelWidthPx(DEFAULT_CODE_WIDTH_PX);
          if (typeof window !== 'undefined') {
            try { window.localStorage.setItem(CODE_WIDTH_STORAGE_KEY, String(DEFAULT_CODE_WIDTH_PX)); } catch { /* ignore */ }
          }
        }}
        className={`group absolute bottom-0 right-0 top-0 z-40 flex w-2.5 cursor-col-resize items-center justify-center transition-colors ${
          resizing ? 'bg-primary/25' : 'hover:bg-primary/15'
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-8 w-[3px] rounded-full transition-colors ${
            resizing ? 'bg-primary shadow-[0_0_8px_rgba(37,99,235,0.85)]' : 'bg-[#3e4758]/80 group-hover:bg-primary'
          }`}
        />
      </div>
    </div>
  );
}
