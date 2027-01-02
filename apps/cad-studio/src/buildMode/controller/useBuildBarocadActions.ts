import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import { emptyDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { newChatBlobs, type ChatBlobs } from '../../chat/client';
import type { ViewportSnapshot } from '../../chat/viewportSnapshot';
import type { StudioLocale } from '../../i18n/studioI18n';
import {
  buildBarocadDownloadFilename,
  compileBarocad,
  extractBarocadBlock,
  updateBarocadParam,
  type BarocadCompileResult,
  type BarocadFlexPipeSpec,
  type BarocadGearInstanceSpec,
  type BarocadInstanceSpec,
  type BarocadMateSpec,
  type BarocadRenderSectionSpec,
  type BarocadStudySpec,
} from '../barocadCompiler';
import { runBarocadParamUpdate, type BarocadParamUpdateOptions } from '../paramSliderCoalescer';
import {
  applyBarocadPatchWithDiagnostics,
  extractBarocadPatchFence,
  stripBarocadAndPatchBlocks,
  summarizeBarocadPatchOperations,
} from '../barocadPatchApplier';
import {
  attachResolvedBarocadSimulation,
  cacheStudioDocEvaluation,
  decompileAndVerifyStudioDoc,
  getOrEvaluateCompiledDoc,
  getOrEvaluateStudioDoc,
  preflightAndRepairBarocadSource,
  recompileBarocadEditSource,
  registerDocGearMetadata,
  resolveTurntableActiveFromRenderSpec,
  verifyCompiledBarocad,
} from '../barocadRuntimeWiring';
import { computeBuildVerificationPills } from '../buildChatEngine';
import {
  formatBarocadPhysicsHealPrompt,
  MAX_PHYSICS_HEAL_ATTEMPTS,
  mergeRepairProseWithSummary,
  parseArchitectLoadCases,
  runBoundedCompileHealLoop,
  runBoundedPhysicsHealLoop,
} from '../buildArchitectPrompt';
import {
  evaluateFourGates,
  formatFourGateDiagnosticForAi,
  shouldAcceptDetailRefinement,
  shouldRunPhysicsSelfHeal,
  type FourGateEvaluation,
} from '../buildFourGateEvaluator';
import {
  formatBarocadPartTelemetryForAi,
  formatBarocadSelfImprovePrompt,
  streamBuildChatTurn,
  type BuildChatConnectionState,
} from '../buildChatSseBridge';
import { buildBarocadVisualCriticPrompt } from '../buildDesignCraftContract';
import {
  captureFourViewContactSheet,
  formatBarocadCriticPatchPrompt,
  parseVisualCriticResult,
  selectTopCriticDefects,
  shouldRunCriticPatchPass,
  type FourViewViewportSource,
} from '../buildFourViewCapture';
import { runThreeWayBuildPipeline } from '../buildIntentRouter';
import { buildAtomicBarocadDoc } from '../buildLookPresets';
import type {
  BuildBarocadEditResult,
  BuildBarocadPatchSummary,
  BuildChatIntentMode,
  BuildChatMessage,
  BuildFailedBarocadDraft,
  BuildImageAttachment,
  BuildLookPreset,
  BuildPin,
  BuildTab,
  BuildTranslateFn,
} from '../buildModeTypes';
import { findBuildSampleById, type BuildSampleId } from '../buildSampleCatalog';
import {
  computeSolidReplayCheckpoints,
  extractStreamingBarocadPrefix,
  LIVE_SCULPT_THROTTLE_MS,
} from './buildProgressiveReplay';
import type { RecordVersionSnapshotInput } from './useBuildVersionHistory';

export interface UseBuildBarocadActionsOptions {
  readonly fileName: string;
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly render: RenderSettings;
  readonly connection: BuildChatConnectionState;
  readonly currentBarocadSource: string | null;
  readonly setCurrentBarocadSource: Dispatch<SetStateAction<string | null>>;
  readonly lookPreset: BuildLookPreset;
  readonly setLookPreset: Dispatch<SetStateAction<BuildLookPreset>>;
  readonly setActiveTab: Dispatch<SetStateAction<BuildTab>>;
  readonly setTurntableActive: Dispatch<SetStateAction<boolean>>;
  readonly setDraftPrompt: Dispatch<SetStateAction<string>>;
  readonly activePin: BuildPin | null;
  readonly setActivePinId: Dispatch<SetStateAction<string | null>>;
  readonly messages: readonly BuildChatMessage[];
  readonly setMessages: Dispatch<SetStateAction<readonly BuildChatMessage[]>>;
  readonly compiledMates: readonly BarocadMateSpec[];
  readonly compiledStudies: readonly BarocadStudySpec[];
  readonly syncCompiledMatesAndStudies: (
    mates: readonly BarocadMateSpec[],
    studies: readonly BarocadStudySpec[],
    gears?: readonly BarocadGearInstanceSpec[],
    flexPipes?: readonly BarocadFlexPipeSpec[],
    instances?: readonly BarocadInstanceSpec[],
  ) => void;
  readonly recordVersionSnapshot: (input: RecordVersionSnapshotInput) => void;
  readonly setHistoryVersion: Dispatch<SetStateAction<number>>;
  readonly handleShowAllParts: () => void;
  readonly handlePlayGravity: () => void;
  readonly handleRunStressTest: () => void;
  readonly captureBefore: () => Promise<void>;
  readonly pendingAutoFrameRef: MutableRefObject<boolean>;
  readonly onResetViewRef: MutableRefObject<() => void>;
  readonly onCommitDoc: (nextDoc: StudioDoc) => void;
  readonly onCommitRender: (nextRender: RenderSettings) => void;
  readonly onPreviewStreamingDoc?: (previewDoc: StudioDoc | null) => void;
  readonly onApplySectionPlane?: (section: BarocadRenderSectionSpec | null) => void;
  readonly viewportRef?: MutableRefObject<FourViewViewportSource | null>;
  readonly onCaptureViewportSnapshot?: () => Promise<ViewportSnapshot | null>;
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
  readonly onExportDxf?: () => void;
  readonly onNotify: (title: string, hint: string) => void;
  readonly locale: StudioLocale;
  readonly t: BuildTranslateFn;
}

function mergeBuildPatchSummaries(
  a?: BuildBarocadPatchSummary,
  b?: BuildBarocadPatchSummary,
): BuildBarocadPatchSummary | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    appliedCount: a.appliedCount + b.appliedCount,
    addedOrUpdatedCount: a.addedOrUpdatedCount + b.addedOrUpdatedCount,
    removedCount: a.removedCount + b.removedCount,
    warningCount: a.warningCount + b.warningCount,
  };
}

export const AUTO_REFINE_DELAY_MS = 450;

export interface ShouldScheduleAutoRefineInput {
  readonly autoRefineEnabled: boolean;
  readonly isLive: boolean;
  readonly isPatch: boolean;
  readonly isSelfImprove: boolean;
  readonly hasAborted: boolean;
  readonly alreadyRefined: boolean;
}

/** Returns true iff a newly committed full live build should trigger one automatic visual self-improve pass. */
export function shouldScheduleAutoRefine(input: ShouldScheduleAutoRefineInput): boolean {
  return (
    input.autoRefineEnabled
    && input.isLive
    && !input.isPatch
    && !input.isSelfImprove
    && !input.hasAborted
    && !input.alreadyRefined
  );
}

/** Builds an honest, localized offline AI disconnect guidance card instead of a regex fallback. */
export function buildOfflineGuidanceMessage(
  t: BuildTranslateFn,
  timestamp = Date.now(),
): BuildChatMessage {
  return {
    id: `offline-guidance-${timestamp}`,
    role: 'assistant',
    text: t('buildMode.offline.guidanceBody'),
    isOfflineGuidance: true,
    timestamp,
  };
}

/** Creates an abort controller wrapper cleanly tracking user-requested stream cancellation. */
export function createBuildStreamAbortController() {
  const controller = new AbortController();
  let userAborted = false;
  return {
    signal: controller.signal,
    abortByUser() {
      userAborted = true;
      controller.abort();
    },
    isAborted() {
      return userAborted || controller.signal.aborted;
    },
  };
}

export function useBuildBarocadActions({
  fileName,
  doc,
  bodies,
  render,
  connection,
  currentBarocadSource,
  setCurrentBarocadSource,
  lookPreset,
  setLookPreset,
  setActiveTab: _setActiveTab,
  setTurntableActive,
  setDraftPrompt,
  activePin,
  setActivePinId,
  messages,
  setMessages,
  compiledMates,
  compiledStudies,
  syncCompiledMatesAndStudies,
  recordVersionSnapshot,
  setHistoryVersion,
  handleShowAllParts,
  handlePlayGravity: _handlePlayGravity,
  handleRunStressTest: _handleRunStressTest,
  captureBefore,
  pendingAutoFrameRef,
  onResetViewRef,
  onCommitDoc,
  onCommitRender: _onCommitRender,
  onPreviewStreamingDoc,
  onApplySectionPlane,
  viewportRef,
  onCaptureViewportSnapshot,
  onExportStep: _onExportStep,
  onExportThreeMf: _onExportThreeMf,
  onExportStl: _onExportStl,
  onExportDxf: _onExportDxf,
  onNotify,
  locale,
  t,
}: UseBuildBarocadActionsOptions) {
  const chatBlobsRef = useRef<ChatBlobs>(newChatBlobs());
  const chatSessionRef = useRef<string | undefined>(undefined);
  const activeAbortRef = useRef<ReturnType<typeof createBuildStreamAbortController> | null>(null);
  const activeStreamMsgIdRef = useRef<string | null>(null);
  const activeSculptorFinishRef = useRef<(() => void) | null>(null);
  const autoRefineTimerRef = useRef<number | null>(null);
  const autoRefineUsedForTurnRef = useRef(false);
  const physicsHealUsedForTurnRef = useRef(false);
  const lastFailedBarocadRef = useRef<BuildFailedBarocadDraft | null>(null);
  const handleSelfImproveRef = useRef<
    (messageId: string, sourceOverride?: string, isAutoTriggered?: boolean, originalUserPrompt?: string) => void
  >(() => {});
  const [autoRefineEnabled, setAutoRefineEnabled] = useState(true);
  const autoRefineEnabledRef = useRef(true);
  const [streaming, setStreaming] = useState(false);
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [streamingStageLabel, setStreamingStageLabel] = useState<string | null>(null);
  const [intentMode, setIntentMode] = useState<BuildChatIntentMode>('auto');
  const [streamingSculptLabel, setStreamingSculptLabel] = useState<string | null>(null);

  const clearAutoRefineTimer = useCallback(() => {
    if (autoRefineTimerRef.current !== null) {
      window.clearTimeout(autoRefineTimerRef.current);
      autoRefineTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    autoRefineEnabledRef.current = autoRefineEnabled;
  }, [autoRefineEnabled]);

  useEffect(() => clearAutoRefineTimer, [clearAutoRefineTimer]);

  const handleToggleAutoRefine = useCallback(() => {
    setAutoRefineEnabled(prev => {
      const next = !prev;
      autoRefineEnabledRef.current = next;
      if (!next) clearAutoRefineTimer();
      return next;
    });
  }, [clearAutoRefineTimer]);

  const handleStopStreaming = useCallback(() => {
    clearAutoRefineTimer();
    autoRefineUsedForTurnRef.current = true;
    const activeAbort = activeAbortRef.current;
    if (activeAbort) {
      activeAbort.abortByUser();
      activeAbortRef.current = null;
    }
    if (activeSculptorFinishRef.current) {
      activeSculptorFinishRef.current();
      activeSculptorFinishRef.current = null;
    }
    const stoppedMsgId = activeStreamMsgIdRef.current;
    activeStreamMsgIdRef.current = null;
    onPreviewStreamingDoc?.(null);
    setStreaming(false);
    setActiveToolLabel(null);
    setStreamingStageLabel(null);
    setStreamingSculptLabel(null);
    if (stoppedMsgId) {
      const stoppedNote = t('buildMode.status.stoppedNote');
      setMessages(prev =>
        prev.map(m =>
          m.id === stoppedMsgId
            ? {
                ...m,
                architectStreaming: false,
                text: m.text ? `${m.text}\n\n${stoppedNote}` : stoppedNote,
                isInterrupted: true,
              }
            : m,
        ),
      );
    }
  }, [clearAutoRefineTimer, onPreviewStreamingDoc, setMessages, t]);

  const createProgressiveStreamSculptor = useCallback(() => {
    let latestText = '';
    let lastCompiledLineCount = 0;
    let lastPreviewNodeCount = 0;
    let lastPreviewBodyCount = 0;
    let lastFlushMs = 0;
    let timerId: number | null = null;
    let disposed = false;

    const flush = () => {
      timerId = null;
      if (disposed) return;
      lastFlushMs = performance.now();
      const prefix = extractStreamingBarocadPrefix(latestText, currentBarocadSource);
      if (!prefix) return;
      const lineCount = prefix.source.split('\n').length;
      if (lineCount === lastCompiledLineCount) return;
      lastCompiledLineCount = lineCount;

      const compiled = compileBarocad(prefix.source, fileName);
      if (
        compiled.ok
        && compiled.kernelErrors.length === 0
        && compiled.evaluatedBodyCount > 0
        && (prefix.closed || compiled.doc.nodes.length > lastPreviewNodeCount)
      ) {
        if (compiled.evalResult) {
          getOrEvaluateCompiledDoc(compiled);
        }
        lastPreviewNodeCount = compiled.doc.nodes.length;
        const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, render, compiled.render);
        if (compiled.evaluatedBodyCount > lastPreviewBodyCount) {
          lastPreviewBodyCount = compiled.evaluatedBodyCount;
          pendingAutoFrameRef.current = true;
        }
        onPreviewStreamingDoc?.(nextDoc);
        const featureCount =
          computeSolidReplayCheckpoints(nextDoc, locale).length || compiled.doc.nodes.length;
        setStreamingSculptLabel(
          t('buildMode.status.liveSculpting', {
            count: featureCount,
            line: prefix.latestFeatureLine || 'barocad',
          }),
        );
      }
    };

    return {
      onDelta(fullText: string) {
        if (disposed) return;
        latestText = fullText;
        const elapsed = performance.now() - lastFlushMs;
        if (elapsed >= LIVE_SCULPT_THROTTLE_MS) {
          if (timerId !== null) {
            window.clearTimeout(timerId);
            timerId = null;
          }
          flush();
        } else if (timerId === null) {
          timerId = window.setTimeout(flush, Math.max(16, LIVE_SCULPT_THROTTLE_MS - elapsed));
        }
      },
      pauseStatus() {
        setStreamingSculptLabel(null);
      },
      finish() {
        disposed = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        setStreamingSculptLabel(null);
      },
    };
  }, [currentBarocadSource, fileName, locale, onPreviewStreamingDoc, pendingAutoFrameRef, render, t]);

  const commitBarocadResultToMessage = useCallback(
    (
      streamMsgId: string,
      code: string,
      compiled: Extract<BarocadCompileResult, { readonly ok: true }>,
      verifiedBodies: readonly BodyResult[],
      proseText: string,
      versionLabel?: string,
      extraWarnings?: readonly string[],
      patchSummary?: BuildBarocadPatchSummary,
      fourGates?: FourGateEvaluation,
    ) => {
      const { nextDoc: atomicDoc, nextLookPreset } = buildAtomicBarocadDoc(
        compiled.doc,
        render,
        compiled.render,
      );
      const nextDoc = attachResolvedBarocadSimulation(atomicDoc, verifiedBodies, compiled.studies);
      cacheStudioDocEvaluation(nextDoc, getOrEvaluateCompiledDoc(compiled));
      registerDocGearMetadata(nextDoc, compiled.gears);
      pendingAutoFrameRef.current = true;
      onCommitDoc(nextDoc);
      onPreviewStreamingDoc?.(null);
      const effectiveLook = nextLookPreset ?? lookPreset;
      if (nextLookPreset) setLookPreset(nextLookPreset);
      if (compiled.render?.section) onApplySectionPlane?.(compiled.render.section);
      setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(compiled.render, prev));
      syncCompiledMatesAndStudies(
        compiled.mates,
        compiled.studies,
        compiled.gears,
        compiled.flexPipes,
        compiled.instances,
      );
      setCurrentBarocadSource(code);
      lastFailedBarocadRef.current = null;
      recordVersionSnapshot({
        label: versionLabel || proseText.split('\n')[0] || fileName,
        doc: nextDoc,
        render: nextDoc.render ?? render,
        bodyCount: verifiedBodies.length,
        barocadSource: code,
        lookPreset: effectiveLook,
        mates: compiled.mates,
        studies: compiled.studies,
        gears: compiled.gears,
        flexPipes: compiled.flexPipes,
        instances: compiled.instances,
      });
      const pills = computeBuildVerificationPills(verifiedBodies, t);
      const effectiveGates =
        fourGates
        ?? evaluateFourGates({
          compiled,
          source: code,
          bodies: verifiedBodies,
          doc: nextDoc,
          mates: compiled.mates,
          studies: compiled.studies,
          gears: compiled.gears,
          flexPipes: compiled.flexPipes,
          stressIsStale: false,
          hasStressResult: false,
          loadCaseCount: compiled.studies.length,
        });
      const mergedWarnings = [
        ...compiled.warnings,
        ...(extraWarnings ?? []).filter(w => !compiled.warnings.includes(w)),
      ];
      setMessages(prev =>
        prev.map(m =>
          m.id === streamMsgId
            ? {
                ...m,
                architectStreaming: false,
                text: proseText || t('buildMode.reply.createdPart', { name: fileName }),
                verificationPills: pills,
                fourGates: effectiveGates,
                barocad: {
                  source: code,
                  params: compiled.params,
                  parts: compiled.parts,
                  checks: compiled.checks,
                  nodeCount: compiled.nodeCount,
                  ...(mergedWarnings.length > 0 ? { warnings: mergedWarnings } : {}),
                  ...(patchSummary ? { patchSummary } : {}),
                },
              }
            : m,
        ),
      );
    },
    [
      fileName,
      lookPreset,
      onApplySectionPlane,
      onCommitDoc,
      onPreviewStreamingDoc,
      pendingAutoFrameRef,
      recordVersionSnapshot,
      render,
      setCurrentBarocadSource,
      setLookPreset,
      setMessages,
      setTurntableActive,
      syncCompiledMatesAndStudies,
      t,
    ],
  );

  const healBarocadIfNeeded = useCallback(
    async (
      initialCode: string,
      initialText: string,
      streamMsgId: string,
      priorTurns: readonly string[],
      session: string | undefined,
      initialPatchWarnings: readonly string[] = [],
      initialPatchFailed = false,
      signal?: AbortSignal,
      architectSpec?: string | null,
    ): Promise<{
      readonly code: string;
      readonly text: string;
      readonly verified: ReturnType<typeof verifyCompiledBarocad>;
      readonly patchWarnings: readonly string[];
      readonly patchSummary?: BuildBarocadPatchSummary;
      readonly aborted?: boolean;
    }> => {
      const initialPreflight =
        initialPatchFailed && initialPatchWarnings.length > 0
          ? null
          : preflightAndRepairBarocadSource(initialCode, true);
      const effectiveInitialCode = initialPreflight?.changed ? initialPreflight.source : initialCode;
      if (initialPreflight?.changed && initialPreflight.fixes.length > 0) {
        onNotify(
          t('buildMode.code.title'),
          t('buildMode.code.autoFixedToast', { count: initialPreflight.fixes.length }),
        );
      }
      const initialVerified: ReturnType<typeof verifyCompiledBarocad> =
        initialPatchFailed && initialPatchWarnings.length > 0
          ? { ok: false, errors: initialPatchWarnings }
          : verifyCompiledBarocad(compileBarocad(effectiveInitialCode, fileName));

      let healPatchSummary: BuildBarocadPatchSummary | undefined;
      const loopRes = await runBoundedCompileHealLoop({
        initialCode: effectiveInitialCode,
        initialText,
        initialVerified,
        initialPatchWarnings,
        architectSpec,
        signal,
        onAttemptStart: (attempt, maxAttempts) => {
          setActiveToolLabel(`${t('buildMode.barocad.healing')} (${attempt}/${maxAttempts})`);
        },
        runRepairTurn: async repairPrompt => {
          const healed = await streamBuildChatTurn({
            prompt: repairPrompt,
            doc,
            turns: priorTurns,
            codeFirst: true,
            session: session ?? chatSessionRef.current,
            blobs: chatBlobsRef.current,
            signal,
            onTextDelta: fullText => {
              setMessages(prev =>
                prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)),
              );
            },
            onToolStep: () => {},
          });
          if (healed.session) chatSessionRef.current = healed.session;
          return healed;
        },
        applyRepairResponse: (currentCode, responseText) => {
          const patchHealed = extractBarocadPatchFence(responseText);
          if (patchHealed) {
            const healedDiag = applyBarocadPatchWithDiagnostics(currentCode, patchHealed);
            healPatchSummary = mergeBuildPatchSummaries(
              healPatchSummary,
              summarizeBarocadPatchOperations(patchHealed, healedDiag),
            );
            if (healedDiag.appliedCount === 0 && healedDiag.warnings.length > 0) {
              return {
                code: currentCode,
                patchWarnings: healedDiag.warnings,
                verified: { ok: false, errors: healedDiag.warnings },
              };
            }
            const preflightNext = preflightAndRepairBarocadSource(healedDiag.source, true);
            const nextCode = preflightNext.changed ? preflightNext.source : healedDiag.source;
            return {
              code: nextCode,
              patchWarnings: healedDiag.warnings,
              verified: verifyCompiledBarocad(compileBarocad(nextCode, fileName)),
            };
          }
          const fullHealed = extractBarocadBlock(responseText);
          if (fullHealed) {
            const preflightFull = preflightAndRepairBarocadSource(fullHealed, true);
            const nextFull = preflightFull.changed ? preflightFull.source : fullHealed;
            return {
              code: nextFull,
              patchWarnings: [],
              verified: verifyCompiledBarocad(compileBarocad(nextFull, fileName)),
            };
          }
          return null;
        },
        stripFences: stripBarocadAndPatchBlocks,
      });

      return {
        code: loopRes.code,
        text: loopRes.text,
        verified: loopRes.verified,
        patchWarnings: loopRes.patchWarnings,
        ...(healPatchSummary ? { patchSummary: healPatchSummary } : {}),
        ...(loopRes.aborted ? { aborted: true } : {}),
      };
    },
    [doc, fileName, onNotify, setMessages, t],
  );

  const handleSendPrompt = useCallback(
    (rawText: string, attachments: readonly BuildImageAttachment[] = []) => {
      const hasImages = attachments.length > 0;
      const trimmed = rawText.trim() || (hasImages ? t('buildMode.chat.defaultImagePrompt') : '');
      if (!trimmed || streaming) return;
      const pinForTurn = activePin;
      const userMsg: BuildChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
        ...(hasImages
          ? {
              imageAttachments: attachments.map(({ id, name, mediaType, previewUrl }) => ({
                id,
                name,
                mediaType,
                previewUrl,
              })),
            }
          : {}),
        pinRef: pinForTurn ?? undefined,
        timestamp: Date.now(),
      };
      setDraftPrompt('');
      if (pinForTurn) setActivePinId(null);

      const useLiveServer = connection.mode === 'gemini-live';
      if (!useLiveServer) {
        // Always-AI honest offline UX: never disguise free-form prompts behind regex fallbacks.
        setMessages(prev => [...prev, userMsg, buildOfflineGuidanceMessage(t)]);
        return;
      }

      clearAutoRefineTimer();
      autoRefineUsedForTurnRef.current = false;
      physicsHealUsedForTurnRef.current = false;
      const streamMsgId = `stream-${Date.now()}`;
      const priorTurns = [...messages.filter(m => m.role === 'user').map(m => m.text), trimmed];
      setMessages(prev => [
        ...prev,
        userMsg,
        { id: streamMsgId, role: 'assistant', text: '', toolSteps: [], timestamp: Date.now() },
      ]);
      setStreaming(true);
      setActiveToolLabel(null);
      setStreamingStageLabel(null);
      setStreamingSculptLabel(null);
      let committedLiveDoc: StudioDoc | undefined;
      const sculptor = createProgressiveStreamSculptor();
      const abortHandle = createBuildStreamAbortController();
      activeAbortRef.current = abortHandle;
      activeStreamMsgIdRef.current = streamMsgId;
      activeSculptorFinishRef.current = sculptor.finish;

      const turnImages = hasImages
        ? attachments.map(a => ({ media_type: a.mediaType, data: a.base64Data }))
        : undefined;

      void (async () => {
        const lastBarocadChecks = [...messages]
          .reverse()
          .find(m => m.barocad?.checks)?.barocad?.checks;
        let resolvedIntentForTurn: 'new_model' | 'edit_model' | 'chat_qa' | null = null;
        const routed = await runThreeWayBuildPipeline({
          intentMode,
          prompt: trimmed,
          currentSource: currentBarocadSource,
          fileName,
          pin: pinForTurn,
          referenceImageCount: attachments.length,
          bodies,
          checks: lastBarocadChecks,
          doc,
          failedBarocad: lastFailedBarocadRef.current,
          signal: abortHandle.signal,
          onClassifying: () => {
            if (abortHandle.isAborted()) return;
            setStreamingStageLabel(t('buildMode.intent.classifying'));
          },
          onIntentResolved: resolved => {
            if (abortHandle.isAborted()) return;
            resolvedIntentForTurn = resolved.intent;
            setMessages(prev =>
              prev.map(m =>
                m.id === streamMsgId ? { ...m, resolvedIntent: resolved.intent } : m,
              ),
            );
          },
          onStageChange: stage => {
            if (abortHandle.isAborted()) return;
            setStreamingStageLabel(
              stage === 'architect'
                ? t('buildMode.architect.stagePlanning')
                : stage === 'qa'
                  ? t('buildMode.intent.stageAnswering')
                  : t('buildMode.architect.stageBuilding'),
            );
          },
          onArchitectComplete: spec => {
            if (abortHandle.isAborted()) return;
            setMessages(prev =>
              prev.map(m =>
                m.id === streamMsgId
                  ? { ...m, architectSpec: spec, architectStreaming: false }
                  : m,
              ),
            );
          },
          onArchitectFallback: () => {
            if (abortHandle.isAborted()) return;
            setMessages(prev =>
              prev.map(m =>
                m.id === streamMsgId ? { ...m, architectStreaming: false } : m,
              ),
            );
          },
          runClassifierTurn: classifierPrompt =>
            streamBuildChatTurn({
              prompt: classifierPrompt,
              doc: emptyDoc(),
              turns: [classifierPrompt],
              codeFirst: true,
              session: undefined,
              blobs: newChatBlobs(),
              signal: abortHandle.signal,
              onTextDelta: () => {},
              onToolStep: () => {},
            }),
          runQaTurn: qaPrompt =>
            streamBuildChatTurn({
              prompt: qaPrompt,
              doc: emptyDoc(),
              turns: priorTurns,
              activePin: pinForTurn,
              codeFirst: true,
              images: turnImages,
              session: undefined,
              blobs: newChatBlobs(),
              signal: abortHandle.signal,
              onTextDelta: fullText => {
                if (abortHandle.isAborted()) return;
                setMessages(prev =>
                  prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)),
                );
              },
              onToolStep: () => {},
            }),
          runArchitectTurn: architectPrompt =>
            streamBuildChatTurn({
              prompt: architectPrompt,
              doc,
              turns: resolvedIntentForTurn === 'new_model' ? [trimmed] : priorTurns,
              activePin: pinForTurn,
              codeFirst: true,
              images: turnImages,
              session: resolvedIntentForTurn === 'new_model' ? undefined : chatSessionRef.current,
              blobs: chatBlobsRef.current,
              signal: abortHandle.signal,
              onTextDelta: fullText => {
                if (abortHandle.isAborted()) return;
                setMessages(prev =>
                  prev.map(m =>
                    m.id === streamMsgId
                      ? { ...m, architectSpec: fullText, architectStreaming: true }
                      : m,
                  ),
                );
              },
              onToolStep: () => {},
            }),
          runBuilderTurn: (builderPrompt, _architectSpec, architectSession) =>
            streamBuildChatTurn({
              prompt: builderPrompt,
              doc,
              turns: resolvedIntentForTurn === 'new_model' ? [trimmed] : priorTurns,
              activePin: pinForTurn,
              codeFirst: true,
              images: turnImages,
              session:
                architectSession
                ?? (resolvedIntentForTurn === 'new_model' ? undefined : chatSessionRef.current),
              blobs: chatBlobsRef.current,
              captureViewportSnapshot: onCaptureViewportSnapshot,
              signal: abortHandle.signal,
              onTextDelta: fullText => {
                if (abortHandle.isAborted()) return;
                sculptor.onDelta(fullText);
                setMessages(prev =>
                  prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)),
                );
              },
              onToolStep: (toolName, summary, isError) => {
                if (abortHandle.isAborted()) return;
                setActiveToolLabel(toolName);
                setMessages(prev =>
                  prev.map(m =>
                    m.id === streamMsgId
                      ? {
                          ...m,
                          toolSteps: [
                            ...(m.toolSteps ?? []),
                            { name: toolName, summary, ...(isError ? { isError: true } : {}) },
                          ],
                        }
                      : m,
                  ),
                );
              },
              onDocUpdate: liveDoc => {
                if (abortHandle.isAborted()) return;
                committedLiveDoc = liveDoc;
                pendingAutoFrameRef.current = true;
                onCommitDoc(liveDoc);
                setHistoryVersion(v => v + 1);
              },
            }),
        });

        if (routed.aborted || abortHandle.isAborted()) {
          return;
        }

        if (routed.resolvedIntent === 'chat_qa') {
          activeAbortRef.current = null;
          activeStreamMsgIdRef.current = null;
          activeSculptorFinishRef.current = null;
          sculptor.finish();
          setStreaming(false);
          setActiveToolLabel(null);
          setStreamingStageLabel(null);
          const qaRes = routed.qaResult;
          if (!qaRes.ok) {
            const errorDetail = qaRes.error?.trim() || t('buildMode.reply.serverErrorUnknown');
            const errorText = t('buildMode.reply.serverError', { error: errorDetail });
            setMessages(prev =>
              prev.map(m =>
                m.id === streamMsgId
                  ? {
                      ...m,
                      resolvedIntent: 'chat_qa',
                      text: m.text ? `${m.text}\n\n${errorText}` : errorText,
                      isError: true,
                    }
                  : m,
              ),
            );
            return;
          }
          setMessages(prev =>
            prev.map(m =>
              m.id === streamMsgId
                ? {
                    ...m,
                    resolvedIntent: 'chat_qa',
                    text: qaRes.text.trim() || t('buildMode.intent.qaEmptyFallback'),
                  }
                : m,
            ),
          );
          return;
        }

        const { pipeline, effectiveSource } = routed;
        const result = pipeline.builderResult;
        if (pipeline.aborted || abortHandle.isAborted()) {
          return;
        }
        if (result.session) chatSessionRef.current = result.session;
        if (!result.ok) {
          activeAbortRef.current = null;
          activeStreamMsgIdRef.current = null;
          activeSculptorFinishRef.current = null;
          sculptor.finish();
          onPreviewStreamingDoc?.(null);
          setStreaming(false);
          setActiveToolLabel(null);
          setStreamingStageLabel(null);
          const errorDetail = result.error?.trim() || t('buildMode.reply.serverErrorUnknown');
          const errorText = t('buildMode.reply.serverError', { error: errorDetail });
          setMessages(prev =>
            prev.map(m =>
              m.id === streamMsgId
                ? {
                    ...m,
                    architectStreaming: false,
                    text: m.text ? `${m.text}\n\n${errorText}` : errorText,
                    isError: true,
                  }
                : m,
            ),
          );
          return;
        }

        const fullBlock = extractBarocadBlock(result.text);
        const patchBlock =
          !fullBlock && effectiveSource ? extractBarocadPatchFence(result.text) : null;
        const patchDiag =
          patchBlock && effectiveSource
            ? applyBarocadPatchWithDiagnostics(effectiveSource, patchBlock)
            : null;
        const patchSummary =
          patchBlock && patchDiag
            ? summarizeBarocadPatchOperations(patchBlock, patchDiag)
            : undefined;
        const initialCode = fullBlock ?? (patchDiag ? patchDiag.source : null);
        if (initialCode) {
          sculptor.pauseStatus();
          const {
            code,
            text,
            verified,
            patchWarnings,
            patchSummary: compileHealPatchSummary,
            aborted,
          } = await healBarocadIfNeeded(
            initialCode,
            result.text,
            streamMsgId,
            priorTurns,
            result.session,
            patchDiag?.warnings ?? [],
            Boolean(patchDiag && patchDiag.appliedCount === 0 && patchDiag.warnings.length > 0),
            abortHandle.signal,
            pipeline.architectSpec,
          );
          if (aborted || abortHandle.isAborted()) {
            return;
          }
          activeAbortRef.current = null;
          activeStreamMsgIdRef.current = null;
          activeSculptorFinishRef.current = null;
          sculptor.finish();
          setStreaming(false);
          setActiveToolLabel(null);
          setStreamingStageLabel(null);

          if (verified.ok) {
            let finalCode = code;
            let finalText = text;
            let finalCompiled = verified.compiled;
            let finalBodies = verified.verifiedBodies;
            let effectivePatchSummary = mergeBuildPatchSummaries(
              patchSummary,
              compileHealPatchSummary,
            );
            const loadCaseCount = parseArchitectLoadCases(pipeline.architectSpec).length;
            let finalGates = evaluateFourGates({
              compiled: finalCompiled,
              source: finalCode,
              bodies: finalBodies,
              doc: finalCompiled.doc,
              mates: finalCompiled.mates,
              studies: finalCompiled.studies,
              gears: finalCompiled.gears,
              flexPipes: finalCompiled.flexPipes,
              stressIsStale: false,
              hasStressResult: false,
              loadCaseCount,
            });

            if (
              shouldRunPhysicsSelfHeal({
                hasAborted: abortHandle.isAborted(),
                alreadyPhysicsHealed: physicsHealUsedForTurnRef.current,
                isPatch: Boolean(patchBlock),
                evalResult: finalGates,
              })
            ) {
              physicsHealUsedForTurnRef.current = true;
              const physLoopRes = await runBoundedPhysicsHealLoop({
                maxAttempts: MAX_PHYSICS_HEAL_ATTEMPTS,
                signal: abortHandle.signal,
                initialState: {
                  code: finalCode,
                  text: finalText,
                  compiled: finalCompiled,
                  bodies: finalBodies,
                  gates: finalGates,
                  patchSummary: effectivePatchSummary,
                },
                getCounts: s => ({
                  gate2Passed:
                    s.gates.gate2StaticInterference.passed
                    && (s.gates.qualityAudit?.unusedParams.length ?? 0) === 0
                    && (s.gates.qualityAudit?.floatingBodies.length ?? 0) === 0
                    && (s.gates.qualityAudit?.disconnectedIslands?.length ?? 0) === 0,
                  gate3Passed: s.gates.gate3KinematicStroke.passed,
                  failureCount:
                    s.gates.gate2StaticInterference.overlappingPairs.length
                    + s.gates.gate3KinematicStroke.failingMates.length
                    + (s.gates.qualityAudit?.unusedParams.length ?? 0)
                    + (s.gates.qualityAudit?.floatingBodies.length ?? 0)
                    + (s.gates.qualityAudit?.disconnectedIslands?.length ?? 0),
                }),
                formatDiagnostic: s => formatFourGateDiagnosticForAi(s.gates),
                onAttemptStart: (attempt, maxAttempts) => {
                  setStreaming(true);
                  setStreamingStageLabel(
                    `${t('buildMode.gates.physicsHealing')} (${attempt}/${maxAttempts})`,
                  );
                  activeAbortRef.current = abortHandle;
                  activeStreamMsgIdRef.current = streamMsgId;
                },
                runRepairAttempt: async (curr, diagnostic) => {
                  const physPrompt = formatBarocadPhysicsHealPrompt(
                    curr.code,
                    diagnostic,
                    pipeline.architectSpec,
                  );
                  const physRes = await streamBuildChatTurn({
                    prompt: physPrompt,
                    doc,
                    turns: priorTurns,
                    codeFirst: true,
                    session: result.session ?? chatSessionRef.current,
                    blobs: chatBlobsRef.current,
                    signal: abortHandle.signal,
                    onTextDelta: () => {},
                    onToolStep: () => {},
                  });
                  if (abortHandle.isAborted()) {
                    return null;
                  }
                  if (physRes.session) chatSessionRef.current = physRes.session;
                  if (!physRes.ok) return null;
                  const physPatch = extractBarocadPatchFence(physRes.text);
                  const physDiag = physPatch
                    ? applyBarocadPatchWithDiagnostics(curr.code, physPatch)
                    : null;
                  const rawPhysCode =
                    physDiag && physDiag.appliedCount > 0
                      ? physDiag.source
                      : extractBarocadBlock(physRes.text);
                  if (!rawPhysCode) return null;
                  const physPreflight = preflightAndRepairBarocadSource(rawPhysCode, true);
                  const physCode = physPreflight.changed ? physPreflight.source : rawPhysCode;
                  const physVerified = verifyCompiledBarocad(compileBarocad(physCode, fileName));
                  if (!physVerified.ok) return null;
                  const nextPatchSummary =
                    physPatch && physDiag && physDiag.appliedCount > 0
                      ? mergeBuildPatchSummaries(
                          curr.patchSummary,
                          summarizeBarocadPatchOperations(physPatch, physDiag),
                        )
                      : curr.patchSummary;
                  const nextGates = evaluateFourGates({
                    compiled: physVerified.compiled,
                    source: physCode,
                    bodies: physVerified.verifiedBodies,
                    doc: physVerified.compiled.doc,
                    mates: physVerified.compiled.mates,
                    studies: physVerified.compiled.studies,
                    gears: physVerified.compiled.gears,
                    flexPipes: physVerified.compiled.flexPipes,
                    stressIsStale: false,
                    hasStressResult: false,
                    loadCaseCount,
                  });
                  return {
                    code: physCode,
                    text: mergeRepairProseWithSummary(
                      stripBarocadAndPatchBlocks(curr.text),
                      stripBarocadAndPatchBlocks(physRes.text),
                    ),
                    compiled: physVerified.compiled,
                    bodies: physVerified.verifiedBodies,
                    gates: nextGates,
                    patchSummary: nextPatchSummary,
                  };
                },
              });
              if (physLoopRes.aborted || abortHandle.isAborted()) {
                return;
              }
              activeAbortRef.current = null;
              activeStreamMsgIdRef.current = null;
              setStreaming(false);
              setStreamingStageLabel(null);
              finalCode = physLoopRes.state.code;
              finalText = physLoopRes.state.text;
              finalCompiled = physLoopRes.state.compiled;
              finalBodies = physLoopRes.state.bodies;
              finalGates = physLoopRes.state.gates;
              effectivePatchSummary = physLoopRes.state.patchSummary;
            }

            commitBarocadResultToMessage(
              streamMsgId,
              finalCode,
              finalCompiled,
              finalBodies,
              stripBarocadAndPatchBlocks(finalText),
              trimmed,
              patchWarnings,
              effectivePatchSummary,
              finalGates,
            );
            if (
              shouldScheduleAutoRefine({
                autoRefineEnabled: autoRefineEnabledRef.current,
                isLive: connection.mode === 'gemini-live',
                isPatch: Boolean(patchBlock),
                isSelfImprove: false,
                hasAborted: abortHandle.isAborted(),
                alreadyRefined: autoRefineUsedForTurnRef.current,
              })
            ) {
              autoRefineUsedForTurnRef.current = true;
              onNotify(t('buildMode.autoRefine.label'), t('buildMode.autoRefine.scheduledToast'));
              clearAutoRefineTimer();
              autoRefineTimerRef.current = window.setTimeout(() => {
                autoRefineTimerRef.current = null;
                handleSelfImproveRef.current(streamMsgId, finalCode, true, trimmed);
              }, AUTO_REFINE_DELAY_MS);
            }
            return;
          }

          onPreviewStreamingDoc?.(null);
          const rawErr = verified.errors[0] ?? 'Invalid BaroCAD';
          const failedDraft: BuildFailedBarocadDraft = { source: code, error: rawErr };
          lastFailedBarocadRef.current = failedDraft;
          const compileErrText = t('buildMode.barocad.compileError', { error: rawErr });
          setMessages(prev =>
            prev.map(m =>
              m.id === streamMsgId
                ? {
                    ...m,
                    architectStreaming: false,
                    text: `${stripBarocadAndPatchBlocks(text)}\n\n${compileErrText}`.trim(),
                    failedBarocad: failedDraft,
                    isError: true,
                  }
                : m,
            ),
          );
          return;
        }

        activeAbortRef.current = null;
        activeStreamMsgIdRef.current = null;
        activeSculptorFinishRef.current = null;
        sculptor.finish();
        setStreaming(false);
        setActiveToolLabel(null);
        setStreamingStageLabel(null);
        let verifiedBodies = bodies;
        const finalDoc = result.nextDoc ?? committedLiveDoc;
        if (result.nextDoc && result.nextDoc !== committedLiveDoc) {
          pendingAutoFrameRef.current = true;
          onCommitDoc(result.nextDoc);
        }
        onPreviewStreamingDoc?.(null);
        if (finalDoc) {
          const evalRes = getOrEvaluateStudioDoc(finalDoc);
          if (evalRes.ok) verifiedBodies = evalRes.bodies;
          recordVersionSnapshot({
            label: trimmed,
            doc: finalDoc,
            render: finalDoc.render ?? render,
            bodyCount: verifiedBodies.length,
            barocadSource: currentBarocadSource,
            lookPreset,
            mates: compiledMates,
            studies: compiledStudies,
          });
        }
        const pills = finalDoc ? computeBuildVerificationPills(verifiedBodies, t) : undefined;
        setMessages(prev =>
          prev.map(m =>
            m.id === streamMsgId
              ? {
                  ...m,
                  text: result.text || t('buildMode.reply.createdPart', { name: fileName }),
                  verificationPills: pills,
                }
              : m,
          ),
        );
      })();
    },
    [
      activePin,
      bodies,
      clearAutoRefineTimer,
      commitBarocadResultToMessage,
      compiledMates,
      compiledStudies,
      connection.mode,
      createProgressiveStreamSculptor,
      currentBarocadSource,
      doc,
      fileName,
      healBarocadIfNeeded,
      intentMode,
      lookPreset,
      messages,
      onCaptureViewportSnapshot,
      onCommitDoc,
      onNotify,
      onPreviewStreamingDoc,
      pendingAutoFrameRef,
      recordVersionSnapshot,
      render,
      setActivePinId,
      setDraftPrompt,
      setHistoryVersion,
      setMessages,
      streaming,
      t,
    ],
  );

  const handleSelfImproveBarocad = useCallback(
    (
      messageId: string,
      sourceOverride?: string,
      isAutoTriggered = false,
      originalUserPrompt?: string,
    ) => {
      if (streaming) return;
      if (connection.mode !== 'gemini-live') {
        if (!isAutoTriggered) {
          onNotify(t('buildMode.barocad.selfImprove'), t('buildMode.barocad.selfImproveNeedLive'));
        }
        return;
      }
      const targetMsg = messages.find(m => m.id === messageId);
      const baseSource = sourceOverride ?? targetMsg?.barocad?.source ?? currentBarocadSource;
      if (!baseSource) return;

      const pills = computeBuildVerificationPills(bodies, t);
      const telemetrySummary = pills
        .map(p => `- ${p.label}: ${p.value} (${p.ok ? 'OK' : 'WARN'})`)
        .join('\n');
      const partTelemetry = formatBarocadPartTelemetryForAi(
        bodies,
        targetMsg?.barocad?.checks,
        doc,
      );
      const baseCompiled = verifyCompiledBarocad(compileBarocad(baseSource, fileName));
      const beforeGates: FourGateEvaluation | null = baseCompiled.ok
        ? evaluateFourGates({
            compiled: baseCompiled.compiled,
            source: baseSource,
            bodies: baseCompiled.verifiedBodies,
            doc: baseCompiled.compiled.doc,
            mates: baseCompiled.compiled.mates,
            studies: baseCompiled.compiled.studies,
            gears: baseCompiled.compiled.gears,
            flexPipes: baseCompiled.compiled.flexPipes,
            stressIsStale: false,
            hasStressResult: false,
            loadCaseCount: baseCompiled.compiled.studies.length,
          })
        : bodies.length > 0
          ? evaluateFourGates({
              source: baseSource,
              bodies,
              doc,
              mates: compiledMates,
              studies: compiledStudies,
              stressIsStale: false,
              hasStressResult: false,
              loadCaseCount: compiledStudies.length,
            })
          : null;
      const effectiveUserRequest =
        originalUserPrompt?.trim()
        || [...messages].reverse().find(m => m.role === 'user')?.text?.trim()
        || fileName;
      const userLabel = t('buildMode.barocad.selfImproveUserLabel');
      const userMsg: BuildChatMessage = {
        id: `user-improve-${Date.now()}`,
        role: 'user',
        text: userLabel,
        timestamp: Date.now(),
      };
      const streamMsgId = `stream-improve-${Date.now()}`;
      const priorTurns = [...messages.filter(m => m.role === 'user').map(m => m.text), userLabel];
      setMessages(prev => [
        ...prev,
        userMsg,
        {
          id: streamMsgId,
          role: 'assistant',
          text: '',
          toolSteps: [],
          visualPass: isAutoTriggered
            ? { phase: 'reviewing', viewMode: 'four-view', defects: [] }
            : undefined,
          timestamp: Date.now(),
        },
      ]);
      setStreaming(true);
      setActiveToolLabel(
        isAutoTriggered ? t('buildMode.visualPass.step2Active') : t('buildMode.barocad.improving'),
      );
      setStreamingSculptLabel(null);
      const sculptor = createProgressiveStreamSculptor();
      const abortHandle = createBuildStreamAbortController();
      activeAbortRef.current = abortHandle;
      activeStreamMsgIdRef.current = streamMsgId;
      activeSculptorFinishRef.current = sculptor.finish;

      void (async () => {
        // Wait 1 paint frame so WebGPU/WebGL has rendered Pass 1 before capturing Before/After + 4-view sheet
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
        }
        await captureBefore();
        if (abortHandle.isAborted()) return;

        let improvePrompt = formatBarocadSelfImprovePrompt(
          baseSource,
          telemetrySummary,
          partTelemetry,
        );
        let capturedSheetSnapshot: ViewportSnapshot | null = null;
        let visualViewMode: 'four-view' | 'single-view' = 'four-view';
        let visualScore: number | undefined;
        let visualDefects: ReturnType<typeof selectTopCriticDefects> = [];
        let visualContactSheetUrl: string | undefined;

        if (isAutoTriggered) {
          capturedSheetSnapshot = await captureFourViewContactSheet(viewportRef?.current, {
            width: 1024,
            height: 768,
            settleFrames: 2,
          });
          if (!capturedSheetSnapshot && onCaptureViewportSnapshot) {
            visualViewMode = 'single-view';
            capturedSheetSnapshot = await onCaptureViewportSnapshot();
          }
          if (abortHandle.isAborted()) return;

          if (capturedSheetSnapshot) {
            visualContactSheetUrl = `data:${capturedSheetSnapshot.media_type};base64,${capturedSheetSnapshot.data}`;
            const gateDiagText = beforeGates ? formatFourGateDiagnosticForAi(beforeGates).trim() : '';
            const metricsSummary = [
              telemetrySummary,
              beforeGates
                ? `gates: manifold=${beforeGates.gate1Manifold.passed}, interference=${beforeGates.gate2StaticInterference.passed}, strokePct=${beforeGates.gate3KinematicStroke.minStrokePct}%, stressOk=${beforeGates.gate4StressCoherence.passed}`
                : '',
              gateDiagText,
            ]
              .filter(Boolean)
              .join('\n');
            const criticPrompt = buildBarocadVisualCriticPrompt(effectiveUserRequest, metricsSummary);
            const criticTurn = await streamBuildChatTurn({
              prompt: criticPrompt,
              doc,
              turns: priorTurns,
              codeFirst: true,
              includeViewportSnapshot: false,
              images: [{ media_type: capturedSheetSnapshot.media_type, data: capturedSheetSnapshot.data }],
              session: chatSessionRef.current,
              blobs: chatBlobsRef.current,
              signal: abortHandle.signal,
              onTextDelta: () => {},
              onToolStep: () => {},
            });
            if (abortHandle.isAborted()) return;
            if (criticTurn.session) chatSessionRef.current = criticTurn.session;

            const criticParsed = criticTurn.ok ? parseVisualCriticResult(criticTurn.text) : null;
            if (criticParsed) {
              visualScore = criticParsed.score;
              if (!shouldRunCriticPatchPass(criticParsed)) {
                activeAbortRef.current = null;
                activeStreamMsgIdRef.current = null;
                activeSculptorFinishRef.current = null;
                sculptor.finish();
                onPreviewStreamingDoc?.(null);
                setStreaming(false);
                setActiveToolLabel(null);
                setMessages(prev =>
                  prev.map(m =>
                    m.id === streamMsgId
                      ? {
                          ...m,
                          text: t('buildMode.visualPass.step3Passed'),
                          visualPass: {
                            phase: 'passed',
                            viewMode: visualViewMode,
                            score: criticParsed.score,
                            defects: selectTopCriticDefects(criticParsed, 3),
                            contactSheetUrl: visualContactSheetUrl,
                          },
                          ...(beforeGates ? { fourGates: beforeGates } : {}),
                        }
                      : m,
                  ),
                );
                return;
              }
              visualDefects = selectTopCriticDefects(criticParsed, 3);
              improvePrompt = formatBarocadCriticPatchPrompt(
                baseSource,
                effectiveUserRequest,
                visualDefects,
                metricsSummary,
                partTelemetry,
              );
              setActiveToolLabel(t('buildMode.visualPass.step3Active'));
              setMessages(prev =>
                prev.map(m =>
                  m.id === streamMsgId
                    ? {
                        ...m,
                        visualPass: {
                          phase: 'patching',
                          viewMode: visualViewMode,
                          score: visualScore,
                          defects: visualDefects,
                          contactSheetUrl: visualContactSheetUrl,
                        },
                      }
                    : m,
                ),
              );
            }
          }
        }

        const result = await streamBuildChatTurn({
          prompt: improvePrompt,
          doc,
          turns: priorTurns,
          codeFirst: true,
          includeViewportSnapshot: !capturedSheetSnapshot,
          images: capturedSheetSnapshot
            ? [{ media_type: capturedSheetSnapshot.media_type, data: capturedSheetSnapshot.data }]
            : undefined,
          session: chatSessionRef.current,
          blobs: chatBlobsRef.current,
          captureViewportSnapshot: capturedSheetSnapshot ? undefined : onCaptureViewportSnapshot,
          signal: abortHandle.signal,
          onTextDelta: fullText => {
            if (abortHandle.isAborted()) return;
            sculptor.onDelta(fullText);
            setMessages(prev =>
              prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)),
            );
          },
          onToolStep: () => {},
        });

        if (abortHandle.isAborted()) return;
        if (result.session) chatSessionRef.current = result.session;
        if (!result.ok) {
          activeAbortRef.current = null;
          activeStreamMsgIdRef.current = null;
          activeSculptorFinishRef.current = null;
          sculptor.finish();
          onPreviewStreamingDoc?.(null);
          setStreaming(false);
          setActiveToolLabel(null);
          const errorDetail = result.error?.trim() || t('buildMode.reply.serverErrorUnknown');
          const errorText = t('buildMode.reply.serverError', { error: errorDetail });
          setMessages(prev =>
            prev.map(m =>
              m.id === streamMsgId
                ? { ...m, text: m.text ? `${m.text}\n\n${errorText}` : errorText, isError: true }
                : m,
            ),
          );
          return;
        }

        // Strongly prefer compact barocad-patch detail enrichment, falling back to full barocad block
        const patchImproveBlock = extractBarocadPatchFence(result.text);
        const fullImproveBlock = !patchImproveBlock ? extractBarocadBlock(result.text) : null;
        const patchImproveDiag = patchImproveBlock
          ? applyBarocadPatchWithDiagnostics(baseSource, patchImproveBlock)
          : null;
        const patchImproveSummary =
          patchImproveBlock && patchImproveDiag
            ? summarizeBarocadPatchOperations(patchImproveBlock, patchImproveDiag)
            : undefined;
        const initialCode =
          patchImproveDiag && patchImproveDiag.appliedCount > 0
            ? patchImproveDiag.source
            : fullImproveBlock
              ?? (patchImproveDiag && patchImproveDiag.warnings.length > 0 ? baseSource : null);
        if (!initialCode) {
          activeAbortRef.current = null;
          activeStreamMsgIdRef.current = null;
          activeSculptorFinishRef.current = null;
          sculptor.finish();
          onPreviewStreamingDoc?.(null);
          setStreaming(false);
          setActiveToolLabel(null);
          setMessages(prev =>
            prev.map(m =>
              m.id === streamMsgId
                ? { ...m, text: result.text || t('buildMode.reply.serverErrorUnknown') }
                : m,
            ),
          );
          return;
        }

        sculptor.pauseStatus();
        const {
          code,
          text,
          verified,
          patchWarnings,
          patchSummary: healPatchSummary,
          aborted,
        } = await healBarocadIfNeeded(
          initialCode,
          result.text,
          streamMsgId,
          priorTurns,
          result.session,
          patchImproveDiag?.warnings ?? [],
          Boolean(
            patchImproveDiag
              && patchImproveDiag.appliedCount === 0
              && patchImproveDiag.warnings.length > 0,
          ),
          abortHandle.signal,
        );
        if (aborted || abortHandle.isAborted()) return;
        activeAbortRef.current = null;
        activeStreamMsgIdRef.current = null;
        activeSculptorFinishRef.current = null;
        sculptor.finish();
        setStreaming(false);
        setActiveToolLabel(null);

        if (verified.ok) {
          const afterGates = evaluateFourGates({
            compiled: verified.compiled,
            source: code,
            bodies: verified.verifiedBodies,
            doc: verified.compiled.doc,
            mates: verified.compiled.mates,
            studies: verified.compiled.studies,
            gears: verified.compiled.gears,
            flexPipes: verified.compiled.flexPipes,
            stressIsStale: false,
            hasStressResult: false,
            loadCaseCount: verified.compiled.studies.length,
          });
          if (!shouldAcceptDetailRefinement(beforeGates, afterGates)) {
            onPreviewStreamingDoc?.(null);
            onNotify(t('buildMode.barocad.selfImprove'), t('buildMode.barocad.detailRevertedToast'));
            setMessages(prev =>
              prev.map(m =>
                m.id === streamMsgId
                  ? {
                      ...m,
                      text: `${stripBarocadAndPatchBlocks(text)}\n\n${t('buildMode.barocad.detailRevertedToast')}`.trim(),
                      ...(isAutoTriggered
                        ? {
                            visualPass: {
                              phase: 'reverted' as const,
                              viewMode: visualViewMode,
                              score: visualScore,
                              defects: visualDefects,
                              contactSheetUrl: visualContactSheetUrl,
                            },
                          }
                        : {}),
                      ...(beforeGates ? { fourGates: beforeGates } : {}),
                    }
                  : m,
              ),
            );
            return;
          }
          const mergedPatchSummary = mergeBuildPatchSummaries(patchImproveSummary, healPatchSummary);
          commitBarocadResultToMessage(
            streamMsgId,
            code,
            verified.compiled,
            verified.verifiedBodies,
            stripBarocadAndPatchBlocks(text),
            undefined,
            patchWarnings,
            mergedPatchSummary,
            afterGates,
          );
          if (isAutoTriggered) {
            setMessages(prev =>
              prev.map(m =>
                m.id === streamMsgId
                  ? {
                      ...m,
                      visualPass: {
                        phase: 'patched' as const,
                        viewMode: visualViewMode,
                        score: visualScore,
                        defects: visualDefects,
                        contactSheetUrl: visualContactSheetUrl,
                        patchAppliedCount: mergedPatchSummary?.appliedCount,
                      },
                    }
                  : m,
              ),
            );
          }
          return;
        }

        onPreviewStreamingDoc?.(null);
        onNotify(t('buildMode.barocad.selfImprove'), t('buildMode.barocad.detailRevertedToast'));

        const compileErrText = t('buildMode.barocad.compileError', {
          error: verified.errors[0] ?? 'Invalid BaroCAD',
        });
        setMessages(prev =>
          prev.map(m =>
            m.id === streamMsgId
              ? {
                  ...m,
                  text: `${stripBarocadAndPatchBlocks(text)}\n\n${t('buildMode.barocad.detailRevertedToast')}\n${compileErrText}`.trim(),
                  ...(isAutoTriggered
                    ? {
                        visualPass: {
                          phase: 'reverted' as const,
                          viewMode: visualViewMode,
                          score: visualScore,
                          defects: visualDefects,
                          contactSheetUrl: visualContactSheetUrl,
                        },
                      }
                    : {}),
                  isError: true,
                }
              : m,
          ),
        );
      })();
    },
    [
      bodies,
      captureBefore,
      commitBarocadResultToMessage,
      compiledMates,
      compiledStudies.length,
      connection.mode,
      createProgressiveStreamSculptor,
      currentBarocadSource,
      doc,
      fileName,
      onCaptureViewportSnapshot,
      onNotify,
      onPreviewStreamingDoc,
      setMessages,
      streaming,
      t,
      viewportRef,
    ],
  );

  const handleUpdateBarocadParam = useCallback(
    (messageId: string, paramName: string, newValue: number, options?: BarocadParamUpdateOptions) => {
      const targetMsg = messages.find(m => m.id === messageId);
      const baseSource = targetMsg?.barocad?.source ?? currentBarocadSource;
      if (!baseSource || !Number.isFinite(newValue)) return;
      runBarocadParamUpdate({
        baseSource,
        paramName,
        newValue,
        preview: options?.preview === true,
        updateParam: updateBarocadParam,
        compile: nextSource => compileBarocad(nextSource, fileName),
        evaluatePreview: compiled => getOrEvaluateCompiledDoc(compiled),
        verify: compiled => verifyCompiledBarocad(compiled),
        onPreviewCommit: (nextSource, compiled, evalRes) => {
          const { nextDoc: atomicDoc, nextLookPreset } = buildAtomicBarocadDoc(
            compiled.doc,
            render,
            compiled.render,
          );
          const nextDoc = attachResolvedBarocadSimulation(
            atomicDoc,
            evalRes.bodies,
            compiled.studies,
          );
          cacheStudioDocEvaluation(nextDoc, evalRes);
          registerDocGearMetadata(nextDoc, compiled.gears);
          startTransition(() => {
            onCommitDoc(nextDoc);
            if (nextLookPreset) setLookPreset(nextLookPreset);
            if (compiled.render?.section) onApplySectionPlane?.(compiled.render.section);
            setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(compiled.render, prev));
            syncCompiledMatesAndStudies(
              compiled.mates,
              compiled.studies,
              compiled.gears,
              compiled.flexPipes,
              compiled.instances,
            );
            setCurrentBarocadSource(nextSource);
          });
        },
        onFullCommit: (nextSource, compiled, verifiedBodies) => {
          const { nextDoc: atomicDoc, nextLookPreset } = buildAtomicBarocadDoc(
            compiled.doc,
            render,
            compiled.render,
          );
          const nextDoc = attachResolvedBarocadSimulation(
            atomicDoc,
            verifiedBodies,
            compiled.studies,
          );
          cacheStudioDocEvaluation(nextDoc, getOrEvaluateCompiledDoc(compiled));
          registerDocGearMetadata(nextDoc, compiled.gears);
          onCommitDoc(nextDoc);
          if (nextLookPreset) setLookPreset(nextLookPreset);
          if (compiled.render?.section) onApplySectionPlane?.(compiled.render.section);
          setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(compiled.render, prev));
          syncCompiledMatesAndStudies(
            compiled.mates,
            compiled.studies,
            compiled.gears,
            compiled.flexPipes,
            compiled.instances,
          );
          setCurrentBarocadSource(nextSource);
          recordVersionSnapshot({
            label: t('buildMode.version.paramUpdate', { param: paramName, value: newValue }),
            doc: nextDoc,
            render: nextDoc.render ?? render,
            bodyCount: verifiedBodies.length,
            barocadSource: nextSource,
            lookPreset: nextLookPreset ?? lookPreset,
            mates: compiled.mates,
            studies: compiled.studies,
            gears: compiled.gears,
            flexPipes: compiled.flexPipes,
            instances: compiled.instances,
          });
          const pills = computeBuildVerificationPills(verifiedBodies, t);
          setMessages(prev =>
            prev.map(m =>
              m.id === messageId && m.barocad
                ? {
                    ...m,
                    verificationPills: pills,
                    barocad: {
                      source: nextSource,
                      params: compiled.params,
                      parts: compiled.parts,
                      checks: compiled.checks,
                      nodeCount: compiled.nodeCount,
                      ...(compiled.warnings.length > 0
                        ? { warnings: compiled.warnings }
                        : {}),
                    },
                  }
                : m,
            ),
          );
        },
        onInvalid: errors => {
          onNotify(
            paramName,
            t('buildMode.barocad.paramInvalid', {
              param: paramName,
              value: newValue,
              error: errors[0] ?? 'Invalid value',
            }),
          );
        },
      });
    },
    [
      currentBarocadSource,
      fileName,
      lookPreset,
      messages,
      onApplySectionPlane,
      onCommitDoc,
      onNotify,
      recordVersionSnapshot,
      render,
      setLookPreset,
      setMessages,
      setTurntableActive,
      syncCompiledMatesAndStudies,
      t,
    ],
  );

  const handleEditBarocadSource = useCallback(
    (messageId: string, nextSource: string): BuildBarocadEditResult => {
      const res = recompileBarocadEditSource(nextSource, fileName, render);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      pendingAutoFrameRef.current = true;
      onCommitDoc(res.nextDoc);
      if (res.nextLookPreset) setLookPreset(res.nextLookPreset);
      if (res.compiled.render?.section) onApplySectionPlane?.(res.compiled.render.section);
      if (res.nextTurntableActive !== undefined) setTurntableActive(res.nextTurntableActive);
      syncCompiledMatesAndStudies(
        res.compiled.mates,
        res.compiled.studies,
        res.compiled.gears,
        res.compiled.flexPipes,
        res.compiled.instances,
      );
      setCurrentBarocadSource(nextSource);
      lastFailedBarocadRef.current = null;
      recordVersionSnapshot({
        label: t('buildMode.version.codeEdit'),
        doc: res.nextDoc,
        render: res.nextDoc.render ?? render,
        bodyCount: res.verifiedBodies.length,
        barocadSource: nextSource,
        lookPreset: res.nextLookPreset ?? lookPreset,
        mates: res.compiled.mates,
        studies: res.compiled.studies,
        gears: res.compiled.gears,
        flexPipes: res.compiled.flexPipes,
        instances: res.compiled.instances,
      });
      const pills = computeBuildVerificationPills(res.verifiedBodies, t);
      setMessages(prev =>
        prev.map(m =>
          m.id === messageId && m.barocad
            ? {
                ...m,
                verificationPills: pills,
                barocad: {
                  source: nextSource,
                  params: res.compiled.params,
                  parts: res.compiled.parts,
                  checks: res.compiled.checks,
                  nodeCount: res.compiled.nodeCount,
                  ...(res.compiled.warnings.length > 0 ? { warnings: res.compiled.warnings } : {}),
                },
              }
            : m,
        ),
      );
      return { ok: true };
    },
    [
      fileName,
      lookPreset,
      onApplySectionPlane,
      onCommitDoc,
      onPreviewStreamingDoc,
      pendingAutoFrameRef,
      recordVersionSnapshot,
      render,
      setCurrentBarocadSource,
      setLookPreset,
      setMessages,
      setTurntableActive,
      syncCompiledMatesAndStudies,
      t,
    ],
  );

  const handleDecompileCurrentDoc = useCallback(() => {
    if (doc.nodes.length === 0) {
      onNotify(t('buildMode.barocad.decompileBtn'), t('buildMode.barocad.decompileEmpty'));
      return;
    }
    const decompiled = decompileAndVerifyStudioDoc(doc, fileName);

    if (decompiled.ok) {
      const { source, compiled, verifiedBodies } = decompiled;
      setCurrentBarocadSource(source);
      registerDocGearMetadata(doc, compiled.gears);
      if (compiled.render?.section) onApplySectionPlane?.(compiled.render.section);
      setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(compiled.render, prev));
      syncCompiledMatesAndStudies(
        compiled.mates,
        compiled.studies,
        compiled.gears,
        compiled.flexPipes,
        compiled.instances,
      );
      const effectiveBodies = verifiedBodies.length > 0 ? verifiedBodies : bodies;
      recordVersionSnapshot({
        label: `${fileName} (.barocad)`,
        doc,
        render,
        bodyCount: effectiveBodies.length,
        barocadSource: source,
        lookPreset,
        mates: compiled.mates,
        studies: compiled.studies,
        gears: compiled.gears,
        flexPipes: compiled.flexPipes,
        instances: compiled.instances,
      });
      const pills = computeBuildVerificationPills(effectiveBodies, t);
      setMessages(prev => [
        ...prev,
        {
          id: `decompile-barocad-${Date.now()}`,
          role: 'assistant',
          text: t('buildMode.barocad.decompiled', {
            name: fileName,
            parts: compiled.parts.length,
          }),
          verificationPills: pills,
          barocad: {
            source,
            params: compiled.params,
            parts: compiled.parts,
            checks: compiled.checks,
            nodeCount: compiled.nodeCount,
            ...(compiled.warnings.length > 0 ? { warnings: compiled.warnings } : {}),
          },
          timestamp: Date.now(),
        },
      ]);
      return;
    }

    setMessages(prev => [
      ...prev,
      {
        id: `decompile-barocad-${Date.now()}`,
        role: 'assistant',
        text: t('buildMode.barocad.decompilePartial', {
          error: decompiled.errors[0] ?? 'Check syntax',
        }),
        barocad: {
          source: decompiled.source,
          params: [],
          parts: [],
          checks: [],
          nodeCount: doc.nodes.length,
          warnings: decompiled.errors,
        },
        timestamp: Date.now(),
      },
    ]);
  }, [
    bodies,
    doc,
    fileName,
    lookPreset,
    onApplySectionPlane,
    onNotify,
    recordVersionSnapshot,
    render,
    setCurrentBarocadSource,
    setMessages,
    setTurntableActive,
    syncCompiledMatesAndStudies,
    t,
  ]);

  const handleDownloadBarocad = useCallback(
    (sourceOverride?: string) => {
      let source = sourceOverride ?? currentBarocadSource;
      if (!source && doc.nodes.length > 0) {
        const decompiled = decompileAndVerifyStudioDoc(doc, fileName);
        source = decompiled.source;
        if (decompiled.ok) {
          setCurrentBarocadSource(decompiled.source);
        }
      }
      if (!source) return;
      const blob = new Blob([source], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildBarocadDownloadFilename(fileName);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
    [currentBarocadSource, doc, fileName, setCurrentBarocadSource],
  );

  const handleImportBarocadFile = useCallback(
    (file: File) => {
      void file.text().then(rawText => {
        const preflight = preflightAndRepairBarocadSource(rawText, true);
        const text = preflight.changed ? preflight.source : rawText;
        const compiled = compileBarocad(text, file.name);
        const verified = verifyCompiledBarocad(compiled);
        if (!verified.ok) {
          onNotify(
            file.name,
            t('buildMode.barocad.importFailed', {
              name: file.name,
              error: verified.errors[0] ?? 'Invalid BaroCAD',
            }),
          );
          return;
        }
        if (preflight.changed && preflight.fixes.length > 0) {
          onNotify(
            file.name,
            t('buildMode.code.autoFixedToast', { count: preflight.fixes.length }),
          );
        }
        const { nextDoc: atomicDoc, nextLookPreset } = buildAtomicBarocadDoc(
          verified.compiled.doc,
          render,
          verified.compiled.render,
        );
        const nextDoc = attachResolvedBarocadSimulation(
          atomicDoc,
          verified.verifiedBodies,
          verified.compiled.studies,
        );
        cacheStudioDocEvaluation(nextDoc, getOrEvaluateCompiledDoc(verified.compiled));
        registerDocGearMetadata(nextDoc, verified.compiled.gears);
        pendingAutoFrameRef.current = true;
        onCommitDoc(nextDoc);
        if (nextLookPreset) setLookPreset(nextLookPreset);
        if (verified.compiled.render?.section) onApplySectionPlane?.(verified.compiled.render.section);
        setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(verified.compiled.render, prev));
        syncCompiledMatesAndStudies(
          verified.compiled.mates,
          verified.compiled.studies,
          verified.compiled.gears,
          verified.compiled.flexPipes,
          verified.compiled.instances,
        );
        setCurrentBarocadSource(text);
        recordVersionSnapshot({
          label: file.name,
          doc: nextDoc,
          render: nextDoc.render ?? render,
          bodyCount: verified.verifiedBodies.length,
          barocadSource: text,
          lookPreset: nextLookPreset ?? lookPreset,
          mates: verified.compiled.mates,
          studies: verified.compiled.studies,
          gears: verified.compiled.gears,
          flexPipes: verified.compiled.flexPipes,
          instances: verified.compiled.instances,
        });
        const pills = computeBuildVerificationPills(verified.verifiedBodies, t);
        setMessages(prev => [
          ...prev,
          {
            id: `import-barocad-${Date.now()}`,
            role: 'assistant',
            text: t('buildMode.barocad.imported', {
              name: file.name,
              parts: verified.compiled.parts.length,
            }),
            verificationPills: pills,
            barocad: {
              source: text,
              params: verified.compiled.params,
              parts: verified.compiled.parts,
              checks: verified.compiled.checks,
              nodeCount: verified.compiled.nodeCount,
              ...(verified.compiled.warnings.length > 0
                ? { warnings: verified.compiled.warnings }
                : {}),
            },
            timestamp: Date.now(),
          },
        ]);
      });
    },
    [
      lookPreset,
      onApplySectionPlane,
      onCommitDoc,
      onNotify,
      pendingAutoFrameRef,
      recordVersionSnapshot,
      render,
      setLookPreset,
      setMessages,
      setTurntableActive,
      syncCompiledMatesAndStudies,
      t,
    ],
  );

  const handleLoadBarocadSample = useCallback(
    (sampleId: BuildSampleId) => {
      if (streaming) return;
      const sample = findBuildSampleById(sampleId);
      if (!sample) return;
      const sampleTitle = t(sample.titleKey);
      const compiled = compileBarocad(sample.barocadSource, sampleTitle);
      const verified = verifyCompiledBarocad(compiled);
      if (!verified.ok) {
        onNotify(
          sampleTitle,
          t('buildMode.barocad.importFailed', {
            name: sampleTitle,
            error: verified.errors[0] ?? 'Invalid BaroCAD',
          }),
        );
        return;
      }

      const { nextDoc: atomicDoc, nextLookPreset } = buildAtomicBarocadDoc(
        verified.compiled.doc,
        render,
        verified.compiled.render,
      );
      const nextDoc = attachResolvedBarocadSimulation(
        atomicDoc,
        verified.verifiedBodies,
        verified.compiled.studies,
      );
      cacheStudioDocEvaluation(nextDoc, getOrEvaluateCompiledDoc(verified.compiled));
      registerDocGearMetadata(nextDoc, verified.compiled.gears);
      pendingAutoFrameRef.current = true;
      onCommitDoc(nextDoc);
      onPreviewStreamingDoc?.(null);
      const effectiveLook = nextLookPreset ?? lookPreset;
      if (nextLookPreset) setLookPreset(nextLookPreset);
      onApplySectionPlane?.(verified.compiled.render?.section ?? null);
      setTurntableActive(resolveTurntableActiveFromRenderSpec(verified.compiled.render, false));
      syncCompiledMatesAndStudies(
        verified.compiled.mates,
        verified.compiled.studies,
        verified.compiled.gears,
        verified.compiled.flexPipes,
        verified.compiled.instances,
      );
      handleShowAllParts();
      setCurrentBarocadSource(sample.barocadSource);
      lastFailedBarocadRef.current = null;
      recordVersionSnapshot({
        label: sampleTitle,
        doc: nextDoc,
        render: nextDoc.render ?? render,
        bodyCount: verified.verifiedBodies.length,
        barocadSource: sample.barocadSource,
        lookPreset: effectiveLook,
        mates: verified.compiled.mates,
        studies: verified.compiled.studies,
        gears: verified.compiled.gears,
        flexPipes: verified.compiled.flexPipes,
        instances: verified.compiled.instances,
      });
      const pills = computeBuildVerificationPills(verified.verifiedBodies, t);
      setMessages(prev => [
        ...prev,
        {
          id: `sample-barocad-${sample.id}-${Date.now()}`,
          role: 'assistant',
          text: t('buildMode.samples.loadedReply', {
            title: sampleTitle,
            parts: verified.compiled.parts.length,
            params: verified.compiled.params.length,
          }),
          verificationPills: pills,
          barocad: {
            source: sample.barocadSource,
            params: verified.compiled.params,
            parts: verified.compiled.parts,
            checks: verified.compiled.checks,
            nodeCount: verified.compiled.nodeCount,
            ...(verified.compiled.warnings.length > 0
              ? { warnings: verified.compiled.warnings }
              : {}),
          },
          timestamp: Date.now(),
        },
      ]);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          onResetViewRef.current();
        });
      });
    },
    [
      handleShowAllParts,
      lookPreset,
      onApplySectionPlane,
      onCommitDoc,
      onNotify,
      onResetViewRef,
      pendingAutoFrameRef,
      recordVersionSnapshot,
      render,
      setLookPreset,
      setMessages,
      setTurntableActive,
      streaming,
      syncCompiledMatesAndStudies,
      t,
    ],
  );

  useEffect(() => {
    handleSelfImproveRef.current = handleSelfImproveBarocad;
  }, [handleSelfImproveBarocad]);

  const resetBarocadSession = useCallback(() => {
    clearAutoRefineTimer();
    autoRefineUsedForTurnRef.current = false;
    physicsHealUsedForTurnRef.current = false;
    if (activeAbortRef.current) {
      activeAbortRef.current.abortByUser();
      activeAbortRef.current = null;
    }
    if (activeSculptorFinishRef.current) {
      activeSculptorFinishRef.current();
      activeSculptorFinishRef.current = null;
    }
    activeStreamMsgIdRef.current = null;
    setStreaming(false);
    setActiveToolLabel(null);
    setStreamingStageLabel(null);
    setIntentMode('auto');
    setCurrentBarocadSource(null);
    lastFailedBarocadRef.current = null;
    setStreamingSculptLabel(null);
    onPreviewStreamingDoc?.(null);
    chatSessionRef.current = undefined;
  }, [clearAutoRefineTimer, onPreviewStreamingDoc, setCurrentBarocadSource]);

  return {
    streaming,
    activeToolLabel,
    streamingStageLabel,
    intentMode,
    setIntentMode,
    streamingSculptLabel,
    autoRefineEnabled,
    handleToggleAutoRefine,
    handleSendPrompt,
    handleStopStreaming,
    handleSelfImproveBarocad,
    handleUpdateBarocadParam,
    handleEditBarocadSource,
    handleDecompileCurrentDoc,
    handleDownloadBarocad,
    handleImportBarocadFile,
    handleLoadBarocadSample,
    resetBarocadSession,
  };
}
