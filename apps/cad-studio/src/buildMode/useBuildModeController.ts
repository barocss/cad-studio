import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { featureLabel, type RenderSettings, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { newChatBlobs, type ChatBlobs } from '../chat/client';
import type { ViewportSnapshot } from '../chat/viewportSnapshot';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { tryApplyIncrementalDocModification } from '../chat/localParametricTransport';
import type { StudioSimulationOutcome } from '../viewport/simulationFea';
import { applyBuildLookPreset, applyCritiqueItemsToRender } from './buildLookPresets';
import {
  compileBarocad,
  extractBarocadBlock,
  stripBarocadBlock,
  updateBarocadParam,
} from './barocadCompiler';
import {
  formatBarocadCodeFirstPrompt,
  isLocalInstantShortcutPrompt,
  probeBuildChatConnection,
  streamBuildChatTurn,
  type BuildChatConnectionState,
} from './buildChatSseBridge';
import {
  computeBuildPlateSummary,
  computeBuildVerificationPills,
  computeStabilitySummary,
  runBuildChatPrompt,
} from './buildChatEngine';
import type {
  BuildChatMessage,
  BuildCritiqueItem,
  BuildLookPreset,
  BuildPin,
  BuildTab,
  BuildVariantCard,
} from './buildModeTypes';

export interface UseBuildModeControllerOptions {
  readonly fileName: string;
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly render: RenderSettings;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly simulationOutcome: StudioSimulationOutcome | null;
  readonly onCommitDoc: (nextDoc: StudioDoc) => void;
  readonly onCommitRender: (nextRender: RenderSettings) => void;
  readonly onNewBuild: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onExplodeFactor: (factor: number) => void;
  readonly onRunFea: () => void;
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
  readonly onResetView: () => void;
  readonly onCaptureViewportPng: () => Promise<string | null>;
  readonly onCaptureViewportSnapshot?: () => Promise<ViewportSnapshot | null>;
  readonly onNotify: (title: string, hint: string) => void;
}

export function useBuildModeController(opts: UseBuildModeControllerOptions) {
  const {
    fileName,
    doc,
    bodies,
    render,
    canUndo,
    canRedo,
    simulationOutcome,
    onCommitDoc,
    onCommitRender,
    onNewBuild,
    onUndo,
    onRedo,
    onExplodeFactor,
    onRunFea,
    onExportStep,
    onExportThreeMf,
    onExportStl,
    onResetView,
    onCaptureViewportPng,
    onCaptureViewportSnapshot,
    onNotify,
  } = opts;

  const t = useStudioT();
  const locale = useStudioLocale();
  const chatBlobsRef = useRef<ChatBlobs>(newChatBlobs());
  const chatSessionRef = useRef<string | undefined>(undefined);
  const [connection, setConnection] = useState<BuildChatConnectionState>({ mode: 'local-instant' });
  const [streaming, setStreaming] = useState(false);
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BuildTab>('view');
  const [lookPreset, setLookPreset] = useState<BuildLookPreset>('dark-rim');
  const [explodePct, setExplodePct] = useState(0);
  const [pinDropArmed, setPinDropArmed] = useState(false);
  const [pins, setPins] = useState<readonly BuildPin[]>([]);
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [beforeSnapshotUrl, setBeforeSnapshotUrl] = useState<string | null>(null);
  const [splitCompareOpen, setSplitCompareOpen] = useState(false);
  const [draftPrompt, setDraftPrompt] = useState('');
  const [messages, setMessages] = useState<readonly BuildChatMessage[]>([]);
  const [tryStatusNote, setTryStatusNote] = useState<string | null>(null);
  const [feaRunning, setFeaRunning] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(1);
  const [currentBarocadSource, setCurrentBarocadSource] = useState<string | null>(null);

  const activePin = useMemo(() => pins.find(p => p.id === activePinId) ?? null, [pins, activePinId]);
  const stability = useMemo(() => computeStabilitySummary(bodies), [bodies]);
  const buildPlate = useMemo(() => computeBuildPlateSummary(bodies), [bodies]);
  const assemblySteps = useMemo(
    () => doc.nodes.map((node, idx) => formatTreeFeatureLabel(featureLabel(node, idx, doc.nodes), locale)),
    [doc.nodes, locale],
  );

  useEffect(() => {
    let alive = true;
    void probeBuildChatConnection().then(state => {
      if (alive) setConnection(state);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    return () => {
      if (beforeSnapshotUrl && beforeSnapshotUrl.startsWith('blob:')) {
        URL.revokeObjectURL(beforeSnapshotUrl);
      }
    };
  }, [beforeSnapshotUrl]);

  const captureBefore = useCallback(async () => {
    const url = await onCaptureViewportPng();
    if (url) setBeforeSnapshotUrl(url);
  }, [onCaptureViewportPng]);

  const handleRunStressTest = useCallback(() => {
    if (bodies.length === 0) {
      onNotify(t('buildMode.tab.stress'), t('buildMode.stress.noBody'));
      return;
    }
    setFeaRunning(true);
    onRunFea();
    window.setTimeout(() => setFeaRunning(false), 320);
  }, [bodies.length, onNotify, onRunFea, t]);

  const handleChangeTab = useCallback((nextTab: BuildTab) => {
    setActiveTab(nextTab);
    setPinDropArmed(false);
    if (nextTab === 'stress' && !simulationOutcome && bodies.length > 0) {
      handleRunStressTest();
    }
  }, [bodies.length, handleRunStressTest, simulationOutcome]);

  const handlePlayGravity = useCallback(() => {
    onResetView();
    setTryStatusNote(
      stability.hasBodies
        ? t('buildMode.try.gravitySettled', { margin: stability.baseMarginPct })
        : t('buildMode.try.empty'),
    );
  }, [onResetView, stability, t]);

  const handlePushTest = useCallback(() => {
    if (!stability.hasBodies) {
      setTryStatusNote(t('buildMode.try.empty'));
      return;
    }
    setTryStatusNote(
      stability.stable
        ? t('buildMode.try.pushPassed', { margin: stability.baseMarginPct })
        : t('buildMode.try.pushTipped', { margin: stability.baseMarginPct }),
    );
  }, [stability, t]);

  const handleResetPhysics = useCallback(() => {
    setTryStatusNote(null);
    onResetView();
  }, [onResetView]);

  const handleApplyReinforceFillet = useCallback(() => {
    const result = tryApplyIncrementalDocModification(doc, bodies, 'fillet 1.5mm');
    if (!result) {
      onNotify(t('buildMode.tab.stress'), t('buildMode.reply.modifyFailed', { op: 'fillet' }));
      return;
    }
    onCommitDoc(result.doc);
    setHistoryVersion(v => v + 1);
    onNotify(t('buildMode.tab.stress'), t('buildMode.stress.applied'));
    setMessages(prev => [
      ...prev,
      {
        id: `reinforce-${Date.now()}`,
        role: 'assistant',
        text: t('buildMode.stress.applied'),
        specDiffs: [{ param: 'fillet', from: '0', to: String(result.valueMm), unit: 'mm' }],
        verificationPills: computeBuildVerificationPills(bodies, t),
        timestamp: Date.now(),
      },
    ]);
  }, [bodies, doc, onCommitDoc, onNotify, t]);

  const applyDeterministicResult = useCallback((trimmed: string, pinForTurn: BuildPin | null, replaceMsgId?: string) => {
    const res = runBuildChatPrompt({ prompt: trimmed, doc, bodies, render, activePin: pinForTurn, t });
    if (res.captureBeforeSnapshot) void captureBefore();
    if (res.nextDoc) {
      onCommitDoc(res.nextDoc);
      setHistoryVersion(v => v + 1);
      window.setTimeout(() => onResetView(), 120);
    }
    if (res.nextRender) {
      onCommitRender(res.nextRender);
      setHistoryVersion(v => v + 1);
    }
    if (res.nextLookPreset) setLookPreset(res.nextLookPreset);
    if (res.nextTab) setActiveTab(res.nextTab);
    if (res.triggerAction === 'play-gravity') handlePlayGravity();
    else if (res.triggerAction === 'run-fea') handleRunStressTest();
    else if (res.triggerAction === 'export-step') onExportStep();
    else if (res.triggerAction === 'export-3mf') onExportThreeMf();
    else if (res.triggerAction === 'export-stl') onExportStl();

    setMessages(prev =>
      replaceMsgId ? prev.map(m => (m.id === replaceMsgId ? res.assistantMessage : m)) : [...prev, res.assistantMessage],
    );
  }, [
    bodies, captureBefore, doc, handlePlayGravity, handleRunStressTest,
    onCommitDoc, onCommitRender, onExportStep, onExportStl, onExportThreeMf, onResetView, render, t,
  ]);

  const handleSendPrompt = useCallback((rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || streaming) return;
    const pinForTurn = activePin;
    const userMsg: BuildChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      pinRef: pinForTurn ?? undefined,
      timestamp: Date.now(),
    };
    setDraftPrompt('');

    const useLiveServer = connection.mode === 'gemini-live' && !isLocalInstantShortcutPrompt(trimmed);
    if (!useLiveServer) {
      setMessages(prev => [...prev, userMsg]);
      applyDeterministicResult(trimmed, pinForTurn);
      return;
    }

    const streamMsgId = `stream-${Date.now()}`;
    const priorTurns = [...messages.filter(m => m.role === 'user').map(m => m.text), trimmed];
    setMessages(prev => [...prev, userMsg, { id: streamMsgId, role: 'assistant', text: '', toolSteps: [], timestamp: Date.now() }]);
    setStreaming(true);
    setActiveToolLabel(null);
    let committedLiveDoc: StudioDoc | undefined;

    const codeFirstPrompt = formatBarocadCodeFirstPrompt(trimmed, currentBarocadSource, pinForTurn);

    void (async () => {
      let result = await streamBuildChatTurn({
        prompt: codeFirstPrompt,
        doc,
        turns: priorTurns,
        activePin: pinForTurn,
        codeFirst: true,
        session: chatSessionRef.current,
        blobs: chatBlobsRef.current,
        captureViewportSnapshot: onCaptureViewportSnapshot,
        onTextDelta: fullText => {
          setMessages(prev => prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)));
        },
        onToolStep: (toolName, summary, isError) => {
          setActiveToolLabel(toolName);
          setMessages(prev => prev.map(m => (
            m.id === streamMsgId
              ? { ...m, toolSteps: [...(m.toolSteps ?? []), { name: toolName, summary, ...(isError ? { isError: true } : {}) }] }
              : m
          )));
        },
        onDocUpdate: liveDoc => {
          committedLiveDoc = liveDoc;
          onCommitDoc(liveDoc);
          setHistoryVersion(v => v + 1);
          window.setTimeout(() => onResetView(), 120);
        },
      });

      if (result.session) chatSessionRef.current = result.session;
      if (!result.ok) {
        setStreaming(false);
        setActiveToolLabel(null);
        const errorDetail = result.error?.trim() || t('buildMode.reply.serverErrorUnknown');
        const errorText = t('buildMode.reply.serverError', { error: errorDetail });
        setMessages(prev => prev.map(m => (
          m.id === streamMsgId
            ? { ...m, text: m.text ? `${m.text}\n\n${errorText}` : errorText, isError: true }
            : m
        )));
        return;
      }

      let code = extractBarocadBlock(result.text);
      if (code) {
        let compiled = compileBarocad(code, fileName);
        if (!compiled.ok) {
          setActiveToolLabel(t('buildMode.barocad.healing'));
          const healPrompt = [
            'The previous BaroCAD script failed to compile with these errors:',
            compiled.errors.map(e => `- ${e}`).join('\n'),
            'Please fix the errors and output ONE corrected ```barocad ... ``` block.',
          ].join('\n\n');
          const healed = await streamBuildChatTurn({
            prompt: healPrompt,
            doc,
            turns: [...priorTurns, healPrompt],
            codeFirst: true,
            session: result.session ?? chatSessionRef.current,
            blobs: chatBlobsRef.current,
            onTextDelta: fullText => {
              setMessages(prev => prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)));
            },
            onToolStep: () => {},
          });
          if (healed.session) chatSessionRef.current = healed.session;
          if (healed.ok) {
            result = healed;
            const healedCode = extractBarocadBlock(healed.text);
            if (healedCode) {
              code = healedCode;
              compiled = compileBarocad(healedCode, fileName);
            }
          }
        }

        setStreaming(false);
        setActiveToolLabel(null);

        if (compiled.ok) {
          onCommitDoc(compiled.doc);
          setCurrentBarocadSource(code);
          setHistoryVersion(v => v + 1);
          window.setTimeout(() => onResetView(), 120);
          const evalRes = evaluateDoc(compiled.doc, 1);
          const verifiedBodies = evalRes.ok ? evalRes.bodies : bodies;
          const pills = computeBuildVerificationPills(verifiedBodies, t);
          const prose = stripBarocadBlock(result.text);
          setMessages(prev => prev.map(m => (
            m.id === streamMsgId
              ? {
                  ...m,
                  text: prose || t('buildMode.reply.createdPart', { name: fileName }),
                  verificationPills: pills,
                  barocad: {
                    source: code!,
                    params: compiled.params,
                    parts: compiled.parts,
                    checks: compiled.checks,
                    nodeCount: compiled.nodeCount,
                    ...(compiled.warnings.length > 0 ? { warnings: compiled.warnings } : {}),
                  },
                }
              : m
          )));
          return;
        }

        const compileErrText = t('buildMode.barocad.compileError', { error: compiled.errors[0] ?? 'Invalid BaroCAD' });
        setMessages(prev => prev.map(m => (
          m.id === streamMsgId
            ? { ...m, text: `${stripBarocadBlock(result.text)}\n\n${compileErrText}`.trim(), isError: true }
            : m
        )));
        return;
      }

      setStreaming(false);
      setActiveToolLabel(null);
      let verifiedBodies = bodies;
      const finalDoc = result.nextDoc ?? committedLiveDoc;
      if (result.nextDoc && result.nextDoc !== committedLiveDoc) {
        onCommitDoc(result.nextDoc);
        setHistoryVersion(v => v + 1);
        window.setTimeout(() => onResetView(), 120);
      }
      if (finalDoc) {
        const evalRes = evaluateDoc(finalDoc, 1);
        if (evalRes.ok) verifiedBodies = evalRes.bodies;
      }
      const pills = finalDoc ? computeBuildVerificationPills(verifiedBodies, t) : undefined;
      setMessages(prev => prev.map(m => (
        m.id === streamMsgId
          ? { ...m, text: result.text || t('buildMode.reply.createdPart', { name: fileName }), verificationPills: pills }
          : m
      )));
    })();
  }, [
    activePin, applyDeterministicResult, bodies, connection.mode, currentBarocadSource, doc, fileName,
    messages, onCaptureViewportSnapshot, onCommitDoc, onResetView, streaming, t,
  ]);

  const handleUpdateBarocadParam = useCallback((messageId: string, paramName: string, newValue: number) => {
    const targetMsg = messages.find(m => m.id === messageId);
    const baseSource = targetMsg?.barocad?.source ?? currentBarocadSource;
    if (!baseSource || !Number.isFinite(newValue)) return;
    const nextSource = updateBarocadParam(baseSource, paramName, newValue);
    const compiled = compileBarocad(nextSource, fileName);
    if (!compiled.ok) return;
    onCommitDoc(compiled.doc);
    setCurrentBarocadSource(nextSource);
    setHistoryVersion(v => v + 1);
    const evalRes = evaluateDoc(compiled.doc, 1);
    const pills = computeBuildVerificationPills(evalRes.ok ? evalRes.bodies : bodies, t);
    setMessages(prev => prev.map(m => (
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
              ...(compiled.warnings.length > 0 ? { warnings: compiled.warnings } : {}),
            },
          }
        : m
    )));
  }, [bodies, currentBarocadSource, fileName, messages, onCommitDoc, t]);

  const handleSelectLookPreset = useCallback((preset: BuildLookPreset) => {
    void captureBefore();
    const { nextRender } = applyBuildLookPreset(render, preset);
    setLookPreset(preset);
    onCommitRender(nextRender);
    setHistoryVersion(v => v + 1);
  }, [captureBefore, onCommitRender, render]);

  const handleSelectVariant = useCallback((messageId: string, variant: BuildVariantCard) => {
    void captureBefore();
    const { nextRender } = applyBuildLookPreset(render, variant.lookPreset, variant.materialId);
    setLookPreset(variant.lookPreset);
    onCommitRender(nextRender);
    setHistoryVersion(v => v + 1);
    setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, activeVariantId: variant.id } : m)));
  }, [captureBefore, onCommitRender, render]);

  const handleToggleCritiqueItem = useCallback((messageId: string, itemId: string) => {
    setMessages(prev => prev.map(m => (
      m.id !== messageId || !m.critiqueItems
        ? m
        : { ...m, critiqueItems: m.critiqueItems.map(i => (i.id === itemId ? { ...i, checked: !i.checked } : i)) }
    )));
  }, []);

  const handleApplyCritique = useCallback((messageId: string, items: readonly BuildCritiqueItem[]) => {
    void captureBefore();
    const { nextRender, diffs } = applyCritiqueItemsToRender(render, items);
    onCommitRender(nextRender);
    setHistoryVersion(v => v + 1);
    setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, critiqueApplied: true, specDiffs: diffs } : m)));
  }, [captureBefore, onCommitRender, render]);

  const handlePlacePin = useCallback((screenX: number, screenY: number) => {
    const nextPin: BuildPin = {
      id: `pin-${Date.now()}`,
      number: pins.length + 1,
      label: screenY < 0.38 ? 'Top Edge' : screenY > 0.65 ? 'Base Face' : 'Side Surface',
      screenX,
      screenY,
      worldHint: `${Math.round(screenX * 100)}%, ${Math.round(screenY * 100)}%`,
      createdAt: Date.now(),
    };
    setPins(prev => [...prev, nextPin]);
    setActivePinId(nextPin.id);
    setPinDropArmed(false);
  }, [pins.length]);

  const handleToggleSplitCompare = useCallback(() => {
    if (splitCompareOpen) { setSplitCompareOpen(false); return; }
    if (beforeSnapshotUrl) { setSplitCompareOpen(true); return; }
    void onCaptureViewportPng().then(url => {
      if (url) { setBeforeSnapshotUrl(url); setSplitCompareOpen(true); }
    });
  }, [beforeSnapshotUrl, onCaptureViewportPng, splitCompareOpen]);

  const handleNewBuild = useCallback(() => {
    onNewBuild();
    setMessages([]);
    setPins([]);
    setActivePinId(null);
    setSplitCompareOpen(false);
    setExplodePct(0);
    onExplodeFactor(0);
    setTryStatusNote(null);
    setHistoryVersion(1);
    setCurrentBarocadSource(null);
    chatSessionRef.current = undefined;
  }, [onExplodeFactor, onNewBuild]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape' || event.key === 'Escape') {
        if (pinDropArmed) { event.preventDefault(); setPinDropArmed(false); }
        else if (splitCompareOpen) { event.preventDefault(); setSplitCompareOpen(false); }
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const isZ = event.code === 'KeyZ' || event.key.toLowerCase() === 'z';
      const isY = event.code === 'KeyY' || event.key.toLowerCase() === 'y';
      if (isZ && !event.shiftKey && canUndo) { event.preventDefault(); onUndo(); }
      else if (((isZ && event.shiftKey) || isY) && canRedo) { event.preventDefault(); onRedo(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canRedo, canUndo, onRedo, onUndo, pinDropArmed, splitCompareOpen]);

  return {
    connection, streaming, activeToolLabel, activeTab, lookPreset, explodePct,
    pinDropArmed, pins, activePin, activePinId, beforeSnapshotUrl, splitCompareOpen,
    draftPrompt, messages, tryStatusNote, feaRunning, historyVersion,
    stability, buildPlate, assemblySteps,
    setDraftPrompt, setActivePinId, setPinDropArmed, setExplodePct,
    handleChangeTab, handleSendPrompt, handleNewBuild, handleSelectLookPreset,
    handleSelectVariant, handleToggleCritiqueItem, handleApplyCritique,
    handlePlacePin, handleToggleSplitCompare, handlePlayGravity, handlePushTest,
    handleResetPhysics, handleRunStressTest, handleApplyReinforceFillet,
    handleUpdateBarocadParam,
  };
}
