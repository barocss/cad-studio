import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  TS_SDK_TEMPLATES,
  evaluateTsSdkScript,
  getSdkCompletionsAtCursor,
  mutateAstNumericLiteral,
  resolveAstCallForSelection,
  type TsSdkAstCallNode,
  type TsSdkCompletionItem,
} from '../code/tsSdkSplitIde';

export interface TsSdkSplitIdePanelProps {
  selectedFaceIndex: number | null;
  selectedEdgeIndex: number | null;
  selectedNodeIndex?: number | null;
  onHighlightFeatureNode?: (nodeIndex: number | null) => void;
  onApplyScriptNotice?: (summary: string) => void;
}

export const TsSdkSplitIdePanel = memo(function TsSdkSplitIdePanel({
  selectedFaceIndex,
  selectedEdgeIndex,
  selectedNodeIndex = null,
  onHighlightFeatureNode,
  onApplyScriptNotice,
}: TsSdkSplitIdePanelProps) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<string>(TS_SDK_TEMPLATES[0].source);
  const [cursorOffset, setCursorOffset] = useState<number>(0);
  const [pinnedCallId, setPinnedCallId] = useState<string | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const evalResult = useMemo(() => evaluateTsSdkScript(source), [source]);

  const syncedCall = useMemo(() => {
    if (selectedFaceIndex !== null || selectedEdgeIndex !== null || selectedNodeIndex !== null) {
      return resolveAstCallForSelection(evalResult.calls, {
        faceIndex: selectedFaceIndex,
        edgeIndex: selectedEdgeIndex,
        nodeIndex: selectedNodeIndex,
      });
    }
    if (pinnedCallId) {
      return evalResult.calls.find((c) => c.id === pinnedCallId) ?? null;
    }
    return evalResult.calls.find((c) => c.numericArgs.length > 0) ?? evalResult.calls[0] ?? null;
  }, [evalResult.calls, pinnedCallId, selectedEdgeIndex, selectedFaceIndex, selectedNodeIndex]);

  const completions = useMemo(
    () => getSdkCompletionsAtCursor(source, cursorOffset),
    [cursorOffset, source],
  );

  const handleSelectCall = useCallback((call: TsSdkAstCallNode) => {
    setPinnedCallId(call.id);
    onHighlightFeatureNode?.(call.nodeIndex);
    const el = editorRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(call.startOffset, call.endOffset);
      setCursorOffset(call.endOffset);
    }
  }, [onHighlightFeatureNode]);

  const handleInsertCompletion = useCallback((item: TsSdkCompletionItem) => {
    const before = source.slice(0, cursorOffset);
    const dotIdx = before.lastIndexOf('.');
    const replaceStart = dotIdx >= 0 ? dotIdx + 1 : cursorOffset;
    const nextSource = source.slice(0, replaceStart) + item.insertText + source.slice(cursorOffset);
    const nextCursor = replaceStart + item.insertText.length;
    setSource(nextSource);
    setCursorOffset(nextCursor);
    const el = editorRef.current;
    if (el) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      });
    }
  }, [cursorOffset, source]);

  const handleGizmoStep = useCallback((call: TsSdkAstCallNode, argIndex: number, nextValue: number) => {
    const clamped = Math.max(0.5, Number(nextValue.toFixed(2)));
    const result = mutateAstNumericLiteral(source, call.id, argIndex, clamped);
    if (result.mutated) {
      setSource(result.source);
      setPinnedCallId(call.id);
    }
  }, [source]);

  const handleRunSync = useCallback(() => {
    const [bx, by, bz] = evalResult.summary.boundingBoxMm;
    onApplyScriptNotice?.(
      evalResult.ok
        ? `TS SDK synced (${evalResult.elapsedMs}ms · ${evalResult.summary.operationCount} ops · ${bx}×${by}×${bz} mm)`
        : `TS SDK has ${evalResult.diagnostics.length} diagnostic(s)`,
    );
  }, [evalResult, onApplyScriptNotice]);

  return (
    <div
      className="pointer-events-auto fixed bottom-12 right-3 z-30 flex flex-col items-end gap-1.5"
      data-ts-sdk-split-ide
    >
      {open && (
        <section
          className="flex w-[420px] max-w-[92vw] flex-col gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--studio-surface)]/95 p-3 text-xs shadow-xl backdrop-blur-md"
          aria-label="TypeScript SDK Split-IDE"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-[var(--fg)]">@barocss/cad TS IDE</span>
              <Badge variant={evalResult.ok ? 'secondary' : 'destructive'} className="text-[10px]">
                {evalResult.ok ? `${evalResult.elapsedMs}ms` : 'Error'}
              </Badge>
            </div>
            <div className="flex items-center gap-1">
              <Button size="xs" variant="secondary" onClick={handleRunSync}>
                Sync 3D
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setOpen(false)}>
                Close
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="SDK templates">
            {TS_SDK_TEMPLATES.map((tpl) => (
              <Button
                key={tpl.id}
                size="xs"
                variant="outline"
                className="h-6 px-2 text-[10px]"
                onClick={() => {
                  setSource(tpl.source);
                  setPinnedCallId(null);
                }}
              >
                {tpl.label}
              </Button>
            ))}
          </div>

          <Textarea
            ref={editorRef}
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setCursorOffset(e.target.selectionStart ?? e.target.value.length);
            }}
            onSelect={(e) => {
              const el = e.currentTarget;
              setCursorOffset(el.selectionStart ?? 0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleRunSync();
              }
            }}
            rows={8}
            spellCheck={false}
            className="font-mono text-[11px] leading-relaxed"
            aria-label="TypeScript CAD SDK source editor"
          />

          {completions.length > 0 && (
            <div
              className="flex flex-col gap-1 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-soft)] p-1.5"
              role="listbox"
              aria-label="SDK IntelliSense completions"
            >
              <span className="text-[10px] font-medium text-[var(--muted)]">IntelliSense (.d.ts)</span>
              <div className="flex flex-wrap gap-1">
                {completions.slice(0, 6).map((item) => (
                  <Button
                    key={item.label}
                    size="xs"
                    variant="ghost"
                    className="h-6 px-2 font-mono text-[10px]"
                    title={`${item.signature} — ${item.detail}`}
                    onClick={() => handleInsertCompletion(item)}
                  >
                    .{item.label}()
                  </Button>
                ))}
              </div>
            </div>
          )}

          {evalResult.diagnostics.length > 0 && (
            <div className="flex flex-col gap-1 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-[11px]" role="alert">
              {evalResult.diagnostics.map((d, idx) => (
                <div key={`${d.line}-${idx}`}>
                  L{d.line}:{d.column} · {d.message}
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--line-soft)] bg-[var(--bg-soft)] p-2">
            <div className="flex items-center justify-between text-[10px] text-[var(--muted)]">
              <span>AST Source-Map ↔ 3D Sync</span>
              <span>
                {evalResult.summary.estimatedFaces}F / {evalResult.summary.estimatedEdges}E ·{' '}
                {evalResult.summary.boundingBoxMm.join('×')} mm
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {evalResult.calls.map((call) => {
                const isActive = syncedCall?.id === call.id;
                return (
                  <Button
                    key={call.id}
                    size="xs"
                    variant={isActive ? 'secondary' : 'outline'}
                    className="h-6 px-2 font-mono text-[10px]"
                    onClick={() => handleSelectCall(call)}
                  >
                    L{call.line} .{call.method}
                  </Button>
                );
              })}
            </div>

            {syncedCall && syncedCall.numericArgs.length > 0 && (
              <div className="mt-1 flex flex-col gap-1 border-t border-[var(--line-soft)] pt-1.5">
                <span className="text-[10px] font-medium text-[var(--fg)]">
                  Live 3D Gizmo → AST Literal ({syncedCall.rawCall})
                </span>
                {syncedCall.numericArgs.map((arg) => (
                  <div key={`${syncedCall.id}-${arg.argIndex}`} className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      {arg.paramName}: <strong className="text-[var(--fg)]">{arg.value}</strong>
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        size="xs"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => handleGizmoStep(syncedCall, arg.argIndex, arg.value - 1)}
                      >
                        -1
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => handleGizmoStep(syncedCall, arg.argIndex, arg.value + 1)}
                      >
                        +1
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => handleGizmoStep(syncedCall, arg.argIndex, arg.value + 5)}
                      >
                        +5
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <Button
        size="xs"
        variant={open ? 'secondary' : 'outline'}
        className="h-7 rounded-full px-3 text-[11px] shadow-md"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        TS SDK IDE {evalResult.ok ? `· ${evalResult.summary.operationCount}` : '· !'}
      </Button>
    </div>
  );
});
