import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Icon } from '../ui/atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  compileBarocad,
  type BarocadCompileResult,
} from './barocadCompiler';
import {
  getOrEvaluateCompiledDoc,
  verifyCompiledBarocad,
} from './barocadRuntimeWiring';
import { buildAtomicBarocadDoc } from './buildLookPresets';
import type { BuildBarocadEditResult } from './buildModeTypes';

export interface BuildCodeLiveStats {
  readonly lineCount: number;
  readonly bodyCount: number | null;
  readonly manifoldOk: boolean | null;
  readonly compileMs: number | null;
  readonly error: string | null;
  readonly ok: boolean;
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
      },
      compiled: null,
    };
  }
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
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
  const [draftSource, setDraftSource] = useState<string>(currentBarocadSource ?? '');
  const [compiling, setCompiling] = useState(false);
  const [stats, setStats] = useState<BuildCodeLiveStats>(() =>
    evaluateBuildCodeDraft(currentBarocadSource ?? '', fileName).stats,
  );

  // Sync editor when external actions (AI generation, sample load, decompile, undo/restore) update source
  useEffect(() => {
    const incoming = currentBarocadSource ?? '';
    if (incoming !== lastCommittedRef.current) {
      lastCommittedRef.current = incoming;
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
      onPreviewDoc?.(null);
      return;
    }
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

  const handleApply = useCallback(() => {
    if (!draftSource.trim() || streaming) return;
    const result = onApplySource(draftSource);
    if (result.ok) {
      lastCommittedRef.current = draftSource;
      const evaluated = evaluateBuildCodeDraft(draftSource, fileName);
      setStats(evaluated.stats);
      onPreviewDoc?.(null);
      onNotify?.(t('buildMode.code.title'), t('buildMode.code.appliedToast'));
    } else {
      setStats(prev => ({
        ...prev,
        ok: false,
        manifoldOk: false,
        error: result.error,
      }));
    }
  }, [draftSource, fileName, onApplySource, onNotify, onPreviewDoc, streaming, t]);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if ((event.metaKey || event.ctrlKey) && (event.code === 'KeyS' || event.key.toLowerCase() === 's')) {
      event.preventDefault();
      event.stopPropagation();
      handleApply();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      handleApply();
    }
  };

  const liveLineCount = useMemo(
    () => (draftSource.length === 0 ? 0 : draftSource.split(/\r?\n/).length),
    [draftSource],
  );
  const showEmptyState = !currentBarocadSource && !draftSource.trim();

  return (
    <div
      className="pointer-events-auto absolute bottom-3 left-3 top-14 z-30 flex w-[min(560px,calc(100%-24px))] flex-col overflow-hidden rounded-2xl border border-[#2a3142] bg-[#121622]/96 shadow-2xl backdrop-blur-md"
      data-build-code-workbench="true"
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
              <Icon name="upload" small />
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
          <p className="max-w-xs text-[12px] leading-relaxed text-[#94a3b8]">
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
        <div className="flex min-h-0 flex-1 flex-col p-2.5">
          <Textarea
            value={draftSource}
            onChange={event => setDraftSource(event.target.value)}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            placeholder={t('buildMode.code.placeholder')}
            aria-label={t('buildMode.code.title')}
            data-build-code-editor="true"
            className="min-h-0 w-full flex-1 resize-none rounded-lg border-[#232836] bg-[#090c13] p-3 font-mono text-[12px] leading-relaxed text-[#e2e8f0] focus-visible:ring-1 focus-visible:ring-primary"
          />
        </div>
      )}

      {/* Inline Compile Error Diagnostics + 1-Click Fix with AI */}
      {stats.error && (
        <div
          role="alert"
          data-build-code-error="true"
          className="mx-2.5 mb-2.5 flex flex-col gap-2 rounded-lg border border-rose-500/45 bg-rose-500/10 p-2.5 text-[12px] text-rose-200"
        >
          <p className="whitespace-pre-wrap break-words font-mono text-[11px] leading-snug">
            {stats.error}
          </p>
          {liveAiConnected && onFixWithAi && (
            <div className="flex justify-end">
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
    </div>
  );
}
