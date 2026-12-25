import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import type { CopilotFeatureGraph } from '@barocss/cad';
import {
  COPILOT_PROMPT_PRESETS,
  compileCopilotGraphToStudioDoc,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Message } from '@/components/ai/message';
import { Reasoning } from '@/components/ai/reasoning';
import { Tool } from '@/components/ai/tool';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Icon } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  createLocalParametricTransport,
  type LocalCopilotMessage,
  type LocalCopilotTurnPayload,
} from '../chat/localParametricTransport';

export interface LocalParametricCopilotPaneProps {
  /** Active Studio document so modification intents append features non-destructively (#1457). */
  doc?: StudioDoc;
  /** Evaluated bodies for the active Studio document. */
  bodies?: readonly BodyResult[];
  /** Current autonomy level (1..4) for Auto-Build Safe destructive guards. */
  autonomy?: number;
  /** Live top-level document parameters from Studio so external Specs slider edits stay in bidirectional sync. */
  docParameters?: Readonly<Record<string, number>>;
  developerMode?: boolean;
  onCommit(doc: StudioDoc): void;
}

function visibleGraphParams(graph: CopilotFeatureGraph) {
  const isCircular = graph.features.some(f => f.kind === 'sketch' && f.params.profile === 'circle');
  return graph.parameters.filter(p => !(isCircular && p.name === 'D'));
}

function followUpSuggestionsFor(graph: CopilotFeatureGraph): readonly string[] {
  const names = new Set(graph.parameters.map(p => p.name));
  const out: string[] = [];
  if (names.has('H')) out.push('높이 +5mm');
  if (names.has('W')) out.push('전체 +10%');
  if (names.has('HOLE_DIA')) out.push('M8 볼트로 변경');
  if (names.has('WALL')) out.push('벽두께 3mm');
  if (names.has('BORE_DIA')) out.push('보어 28mm로 수정');
  return out.slice(0, 4);
}

function formatToolJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Unified AI SDK (`useChat` + `@shadcn/helpers/ai-sdk`) Local Parametric CAD Chat (#1847):
 * - Runs on Vercel AI SDK `useChat` with `createLocalParametricTransport` (0 ms offline streaming)
 * - Renders `Message`, `Reasoning`, and `Tool` using the exact same shared shadcn AI components as Agent Chat
 * - Supports EN/KO incremental follow-ups, per-turn Restore / Undo, collapsible Feature DAG, and bidirectional Specs sync
 */
export function LocalParametricCopilotPane({ doc, bodies, autonomy = 3, docParameters, developerMode = false, onCommit }: LocalParametricCopilotPaneProps) {
  const t = useStudioT();
  const [startersExpanded, setStartersExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [activeTurn, setActiveTurn] = useState<LocalCopilotTurnPayload | null>(null);
  const [undoStack, setUndoStack] = useState<readonly LocalCopilotTurnPayload[]>([]);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [resolvedConfirmTurns, setResolvedConfirmTurns] = useState<Record<number, 'approved' | 'cancelled'>>({});

  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const docRef = useRef(doc);
  docRef.current = doc;
  const bodiesRef = useRef(bodies);
  bodiesRef.current = bodies;
  const autonomyRef = useRef(autonomy);
  autonomyRef.current = autonomy;
  const activeTurnRef = useRef<LocalCopilotTurnPayload | null>(null);
  activeTurnRef.current = activeTurn;
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const controller = useMemo(
    () =>
      createLocalParametricTransport({
        getActiveDoc: () => docRef.current,
        getActiveBodies: () => bodiesRef.current,
        getAutonomyLevel: () => autonomyRef.current,
        onTurnCommitted(payload, nextDoc) {
          const prev = activeTurnRef.current;
          if (prev) {
            setUndoStack(stack => [...stack.slice(-9), prev]);
          }
          setActiveTurn(payload);
          setPresetsOpen(false);
          onCommitRef.current(nextDoc);
        },
      }),
    [],
  );

  const { messages, sendMessage, setMessages, status } = useChat<LocalCopilotMessage>({
    transport: controller.transport,
  });

  const busy = status === 'submitted' || status === 'streaming';

  // Auto-scroll conversation log whenever new AI SDK messages or parts arrive.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, activeTurn?.turnId]);

  // Bidirectional sync: when user edits left Specs sliders, update active graph so follow-up chat builds on top of it.
  useEffect(() => {
    if (!docParameters || !activeTurn?.graph) return;
    let changed = false;
    const nextParams = activeTurn.graph.parameters.map(p => {
      const ext = docParameters[p.name];
      if (typeof ext === 'number' && Number.isFinite(ext) && ext !== p.valueMM) {
        changed = true;
        return { ...p, valueMM: ext };
      }
      return p;
    });
    if (!changed) return;
    const nextGraph: CopilotFeatureGraph = { ...activeTurn.graph, parameters: nextParams };
    controller.setActiveGraph(nextGraph);
    setActiveTurn(prev => (prev && prev.turnId === activeTurn.turnId ? { ...prev, graph: nextGraph } : prev));
  }, [docParameters, activeTurn, controller]);

  const submitPrompt = (rawPrompt: string, options?: { forceFresh?: boolean; action?: 'repair-dfm' }) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed || busy) return;
    setInput('');
    void sendMessage({
      text: trimmed,
      metadata: {
        ...(options?.forceFresh ? { forceFresh: true } : {}),
        ...(options?.action ? { action: options.action } : {}),
      },
    });
  };

  const restoreTurn = (turn: LocalCopilotTurnPayload) => {
    if (!turn.graph) return;
    if (activeTurn && activeTurn.turnId !== turn.turnId) {
      setUndoStack(stack => [...stack.slice(-9), activeTurn]);
    }
    const compiled = compileCopilotGraphToStudioDoc(turn.graph, {
      highlightedParam: turn.highlightedParam,
    });
    controller.setActiveGraph(turn.graph);
    setActiveTurn(turn);
    onCommitRef.current(compiled.doc);
  };

  const undoLastCopilotChange = () => {
    if (!undoStack.length) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(stack => stack.slice(0, -1));
    if (previous.graph) {
      const compiled = compileCopilotGraphToStudioDoc(previous.graph, {
        highlightedParam: previous.highlightedParam,
      });
      controller.setActiveGraph(previous.graph);
      setActiveTurn(previous);
      onCommitRef.current(compiled.doc);
    }
  };

  const approveDestructiveReplace = (turn: LocalCopilotTurnPayload) => {
    const pending = turn.pendingDestructiveConfirmation;
    if (!pending) return;
    setResolvedConfirmTurns(prev => ({ ...prev, [turn.turnId]: 'approved' }));
    const approvedPayload: LocalCopilotTurnPayload = {
      turnId: turn.turnId,
      mode: 'generate',
      graph: pending.graph,
      violations: pending.violations,
      appliedFixes: [],
      dagSvg: pending.dagSvg,
      validBrep: pending.validBrep,
      volumeCM3: pending.volumeCM3,
      holeCount: pending.holeCount,
      highlightedParam: pending.highlightedParam,
    };
    controller.setActiveGraph(pending.graph);
    setActiveTurn(approvedPayload);
    onCommitRef.current(pending.doc);
  };

  const cancelDestructiveReplace = (turnId: number) => {
    setResolvedConfirmTurns(prev => ({ ...prev, [turnId]: 'cancelled' }));
  };

  const startNewChat = () => {
    setMessages([]);
    setActiveTurn(null);
    setUndoStack([]);
    setResolvedConfirmTurns({});
    controller.setActiveGraph(null);
    setPresetsOpen(false);
    inputRef.current?.focus();
  };

  const latestAssistantId = [...messages].reverse().find(m => m.role === 'assistant')?.id ?? null;
  const suggestions = activeTurn?.graph ? followUpSuggestionsFor(activeTurn.graph) : [];

  return (
    <div className="instant-chat-root" data-local-parametric-copilot="true" data-ai-sdk-chat="true">
      {/* Scrollable AI SDK conversation transcript */}
      <div className="instant-chat-log chat-log" ref={logRef} aria-live="polite" aria-label="Instant CAD conversation">
        {messages.length === 0 ? (
          <div className="instant-chat-empty">
            <div className="instant-chat-empty-title">{t('chat.instantCopilotTitle')}</div>
            <p className="instant-chat-empty-desc">{t('chat.instantCopilotDesc')}</p>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-starter-parts-toggle="true"
              aria-expanded={startersExpanded}
              onClick={() => setStartersExpanded(v => !v)}
            >
              {t('chat.starterPartsToggle', { count: COPILOT_PROMPT_PRESETS.length })}
            </Button>
            {startersExpanded && (
              <div className="instant-starter-grid" aria-label={t('chat.starterParts')}>
                {COPILOT_PROMPT_PRESETS.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    className="instant-starter-card"
                    title={p.prompt}
                    onClick={() => submitPrompt(p.prompt, { forceFresh: true })}
                  >
                    <span className="instant-starter-card-title">{p.label}</span>
                    <span className="instant-starter-card-prompt">{p.prompt}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map(m => {
            if (m.role === 'user') {
              const userText = m.parts
                .filter((p): p is Extract<LocalCopilotMessage['parts'][number], { type: 'text' }> => p.type === 'text')
                .map(p => p.text)
                .join('');
              return (
                <Message key={m.id} from="user" className="instant-user-bubble">
                  {userText}
                </Message>
              );
            }
            const isLatestMessage = m.id === latestAssistantId;
            return (
              <div key={m.id} className="instant-assistant-group">
                {m.parts.map((part, idx) => {
                  if (part.type === 'reasoning') {
                    return part.text ? <Reasoning key={idx} text={part.text} /> : null;
                  }
                  if (part.type === 'dynamic-tool') {
                    const failed = part.state === 'output-error';
                    const running = part.state === 'input-streaming' || part.state === 'input-available';
                    const outObj =
                      part.state === 'output-available' && part.output && typeof part.output === 'object'
                        ? (part.output as { summary?: string })
                        : undefined;
                    const summary = failed ? part.errorText ?? 'Failed' : outObj?.summary ?? '';
                    return (
                      <Tool
                        key={idx}
                        failed={failed}
                        running={running}
                        label={part.toolName}
                        summary={summary}
                        icon={<Icon name={failed ? 'error' : 'build'} small />}
                      >
                        <code>{formatToolJson(part.input)}</code>
                      </Tool>
                    );
                  }
                  if (part.type === 'text') {
                    return part.text ? (
                      <Message key={idx} from="assistant">
                        {part.text}
                      </Message>
                    ) : null;
                  }
                  if (part.type === 'data-cadTurn') {
                    const turn = part.data;
                    const isActive = activeTurn?.turnId === turn.turnId;
                    const displayGraph = (isActive && activeTurn?.graph) ? activeTurn.graph : turn.graph;
                    const params = displayGraph ? visibleGraphParams(displayGraph) : [];
                    const svgUri = turn.dagSvg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(turn.dagSvg)}` : '';
                    const confirmState = resolvedConfirmTurns[turn.turnId];
                    if (turn.mode === 'blocked-destructive' && turn.pendingDestructiveConfirmation) {
                      const pending = turn.pendingDestructiveConfirmation;
                      return (
                        <Fragment key={idx}>
                          <div className="instant-assistant-card" data-copilot-turn={turn.turnId} data-destructive-guard="true">
                            <div className="instant-dfm-row warn">
                              <span>
                                {t('chat.copilot.destructiveBlocked', { count: pending.deletedCount })}
                              </span>
                            </div>
                            {confirmState === 'approved' ? (
                              <div className="instant-dfm-row ok">{t('chat.copilot.destructiveApproved')}</div>
                            ) : confirmState === 'cancelled' ? (
                              <div className="muted small">{t('chat.copilot.destructiveCancelled')}</div>
                            ) : (
                              <div className="mt-1.5 flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="destructive"
                                  data-copilot-approve-replace="true"
                                  onClick={() => approveDestructiveReplace(turn)}
                                >
                                  {t('chat.copilot.approveReplace')}
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  data-copilot-cancel-replace="true"
                                  onClick={() => cancelDestructiveReplace(turn.turnId)}
                                >
                                  {t('common.cancel')}
                                </Button>
                              </div>
                            )}
                          </div>
                        </Fragment>
                      );
                    }
                    return (
                      <Fragment key={idx}>
                        <div className={`instant-assistant-card${isActive ? ' active' : ''}`} data-copilot-turn={turn.turnId}>
                          <div className="instant-assistant-head">
                            <span className="instant-assistant-spec">
                              {displayGraph ? (
                                <>
                                  <strong>{displayGraph.family.toUpperCase()}</strong>
                                  {' · '}
                                  {displayGraph.process.toUpperCase()}
                                  {' · '}
                                  {displayGraph.material.toUpperCase()}
                                  {displayGraph.standardLibraryRef ? ` · ${displayGraph.standardLibraryRef}` : ''}
                                </>
                              ) : turn.modifiedFeature ? (
                                <>
                                  <strong>{turn.modifiedFeature.kind.toUpperCase()}</strong>
                                  {' · '}
                                  {turn.modifiedFeature.valueMm} mm
                                </>
                              ) : null}
                            </span>
                            {isActive ? (
                              <span className="instant-active-pill">{t('chat.copilot.active')}</span>
                            ) : displayGraph ? (
                              <button
                                type="button"
                                className="instant-restore-btn"
                                aria-label={t('a11y.copilot.restoreTurn')}
                                onClick={() => restoreTurn(turn)}
                              >
                                {t('chat.copilot.restore')}
                              </button>
                            ) : null}
                          </div>

                          {turn.changes && turn.changes.length > 0 && (
                            <div className="instant-diff-line" data-copilot-followup-summary="true">
                              {t('chat.copilot.updated')}{' '}
                              {turn.changes.map(c => `${c.name} ${c.from} → ${c.to} mm`).join(' · ')}
                            </div>
                          )}

                          <div className={`instant-status-line ${turn.validBrep ? 'ok' : 'err'}`}>
                            {turn.validBrep ? t('chat.copilot.brepValid') : t('chat.copilot.brepInvalid')}
                            {' · '}
                            {turn.volumeCM3} cm³
                            {' · '}
                            {t('chat.copilot.holeCount', { count: turn.holeCount })}
                          </div>

                          {turn.violations.length > 0 ? (
                            <div className="instant-dfm-row warn">
                              <span>
                                {t('chat.copilot.dfmAlerts', { count: turn.violations.length })}{' '}
                                {turn.violations
                                  .map(v => `${v.rule} (${v.measured.toFixed(1)} < ${v.limit.toFixed(1)})`)
                                  .join(' · ')}
                              </span>
                              {isActive && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="default"
                                  onClick={() =>
                                    submitPrompt(`Auto-Repair DFM (${turn.violations.length})`, {
                                      action: 'repair-dfm',
                                    })
                                  }
                                >
                                  {t('chat.copilot.autoRepairDfm', { count: turn.violations.length })}
                                </Button>
                              )}
                            </div>
                          ) : (
                            <div className="instant-dfm-row ok">
                              {t('chat.copilot.dfmPass')}
                              {turn.appliedFixes.length > 0
                                ? ` (${t('chat.copilot.autoRepairedCount', { count: turn.appliedFixes.length })})`
                                : ''}
                            </div>
                          )}

                          {params.length > 0 && (
                            <div className="instant-param-pills" aria-label={t('chat.copilot.turnParamsAria')}>
                              {params.map(p => (
                                <span key={p.name} className="instant-param-pill">
                                  <span className="instant-param-key">{p.name}</span>
                                  <span className="instant-param-val">{p.valueMM} mm</span>
                                </span>
                              ))}
                            </div>
                          )}

                          {displayGraph && svgUri && (
                            <details className="instant-dag-details" open={false}>
                              <summary>{t('chat.copilot.featureDag', { count: displayGraph.features.length })}</summary>
                              <div className="instant-dag-frame">
                                <img src={svgUri} alt={t('chat.copilot.featureDagAlt')} />
                              </div>
                            </details>
                          )}

                          {isLatestMessage && isActive && suggestions.length > 0 && (
                            <div className="instant-suggestions" aria-label={t('chat.copilot.quickFollowUpsAria')}>
                              {suggestions.map(s => (
                                <button
                                  key={s}
                                  type="button"
                                  className="instant-suggestion-chip"
                                  aria-label={t('a11y.copilot.applySuggestion', { suggestion: s })}
                                  title={s}
                                  onClick={() => submitPrompt(s)}
                                >
                                  {s}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </Fragment>
                    );
                  }
                  return null;
                })}
              </div>
            );
          })
        )}
      </div>

      {/* Collapsible preset drawer when user wants a fresh part mid-conversation */}
      {presetsOpen && messages.length > 0 && (
        <div className="instant-presets-drawer" aria-label="Quick part presets">
          {COPILOT_PROMPT_PRESETS.map(p => (
            <Button
              key={p.id}
              type="button"
              size="xs"
              variant="outline"
              onClick={() => submitPrompt(p.prompt, { forceFresh: true })}
            >
              {p.label}
            </Button>
          ))}
        </div>
      )}

      {/* Bottom-pinned Claude / Antigravity-style chat composer */}
      <div className="instant-composer-wrap">
        {messages.length > 0 && (
          <div className="instant-composer-meta">
            <button
              type="button"
              className={`instant-meta-btn rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-[12px] hover:bg-muted${presetsOpen ? ' active' : ''}`}
              aria-label={t('a11y.copilot.toggleNewPart')}
              aria-expanded={presetsOpen}
              onClick={() => setPresetsOpen(o => !o)}
            >
              {t('chat.copilot.newPart')}
            </button>
            {undoStack.length > 0 && (
              <button
                type="button"
                className="instant-meta-btn rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-[12px] hover:bg-muted"
                aria-label={t('chat.copilot.undoAria')}
                onClick={undoLastCopilotChange}
              >
                {t('common.undo')}
              </button>
            )}
            <span className="instant-meta-spacer" />
            <button
              type="button"
              className="instant-meta-btn rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-[12px] hover:bg-muted"
              aria-label={t('chat.copilot.clearChatAria')}
              onClick={startNewChat}
            >
              {t('chat.copilot.clearChat')}
            </button>
          </div>
        )}
        <form
          className="instant-composer chat-composer-card"
          onSubmit={e => {
            e.preventDefault();
            submitPrompt(input);
          }}
        >
          <Textarea
            ref={inputRef}
            aria-label="Parametric CAD prompt"
            rows={2}
            className="min-h-0 border-0 bg-transparent p-0 focus-visible:ring-0"
            value={input}
            disabled={busy}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitPrompt(input);
              }
            }}
            placeholder={
              activeTurn
                ? t('chat.composerPlaceholderEdit')
                : t('chat.composerPlaceholderNew')
            }
          />
          <div className="chat-composer-bar">
            <span className="chat-composer-hint" aria-hidden="true">
              {developerMode ? t('chat.composerHintLocal') : t('chat.composerHint')}
            </span>
            <Button
              type="submit"
              size="xs"
              variant="default"
              className="instant-send-btn chat-send-btn h-7 px-3 text-[12px]"
              disabled={busy || !input.trim()}
              aria-label={t('chat.send')}
            >
              {t('chat.send')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
