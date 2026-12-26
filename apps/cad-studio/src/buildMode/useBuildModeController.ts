import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emptyDoc, featureLabel, type RenderSettings, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { newChatBlobs, type ChatBlobs } from '../chat/client';
import type { ViewportSnapshot } from '../chat/viewportSnapshot';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { tryApplyIncrementalDocModification } from '../chat/localParametricTransport';
import type { StudioSimulationOutcome } from '../viewport/simulationFea';
import {
  applyBuildLookPreset,
  applyCritiqueItemsToRender,
  buildAtomicBarocadDoc,
} from './buildLookPresets';
import {
  buildBarocadDownloadFilename,
  compileBarocad,
  decompileStudioDocToBarocad,
  extractBarocadBlock,
  formatKernelEvalError,
  stripBarocadBlock,
  updateBarocadParam,
  type BarocadCompileResult,
  type BarocadMateSpec,
  type BarocadRenderSectionSpec,
  type BarocadStudySpec,
} from './barocadCompiler';
import {
  buildMateBodyTransforms,
  getArticulatedMates,
  getMateInitialValue,
  getMateLimits,
  recompileBarocadEditSource,
  resolveTurntableActiveFromRenderSpec,
} from './barocadRuntimeWiring';
import {
  formatBarocadCodeFirstPrompt,
  formatBarocadSelfImprovePrompt,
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
import {
  findBuildPrinterBedPreset,
  type BuildBarocadEditResult,
  type BuildCameraPreset,
  type BuildChatMessage,
  type BuildCritiqueItem,
  type BuildImageAttachment,
  type BuildLookPreset,
  type BuildPin,
  type BuildPrinterBedPresetId,
  type BuildTab,
  type BuildVariantCard,
  type BuildVersionSnapshot,
} from './buildModeTypes';
import {
  appendVersionSnapshot,
  buildPartSummaryItems,
  createInitialVersionSnapshot,
  findVersionSnapshotById,
  togglePartHiddenKey,
  togglePartIsolatedKey,
} from './BuildPartsAndVersionsPopover';
import { findBuildSampleById, type BuildSampleId } from './buildSampleCatalog';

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
  readonly onApplySectionPlane?: (section: BarocadRenderSectionSpec | null) => void;
  readonly onApplyBodyTransforms?: (transforms: Map<number, Float64Array> | null) => void;
  readonly onRunFea: (study?: BarocadStudySpec) => void;
  readonly onExportStep: () => void;
  readonly onExportThreeMf: () => void;
  readonly onExportStl: () => void;
  readonly onExportDxf?: () => void;
  readonly hiddenBodyKeys?: ReadonlySet<string>;
  readonly isolatedBodyKeys?: ReadonlySet<string>;
  readonly onChangePartFilters?: (next: {
    readonly hiddenKeys: ReadonlySet<string>;
    readonly isolatedKeys: ReadonlySet<string>;
  }) => void;
  readonly onClearMeasure?: () => void;
  readonly onClearBedPreview?: () => void;
  readonly onResetView: () => void;
  readonly onSetCameraView?: (preset: BuildCameraPreset) => void;
  readonly onTurntableChange?: (active: boolean) => void;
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
    onApplySectionPlane,
    onApplyBodyTransforms,
    onRunFea,
    onExportStep,
    onExportThreeMf,
    onExportStl,
    onExportDxf,
    hiddenBodyKeys,
    isolatedBodyKeys,
    onChangePartFilters,
    onClearMeasure,
    onClearBedPreview,
    onResetView,
    onSetCameraView,
    onTurntableChange,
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
  const [compiledMates, setCompiledMates] = useState<readonly BarocadMateSpec[]>([]);
  const [mateValues, setMateValues] = useState<Readonly<Record<string, number>>>({});
  const [matePlaying, setMatePlaying] = useState(false);
  const [compiledStudies, setCompiledStudies] = useState<readonly BarocadStudySpec[]>([]);
  const [turntableActive, setTurntableActive] = useState(false);
  const [activeCameraPreset, setActiveCameraPreset] = useState<BuildCameraPreset | null>('iso');
  const [printerBedPreset, setPrinterBedPreset] = useState<BuildPrinterBedPresetId>('standard-256');
  const [localHiddenBodyKeys, setLocalHiddenBodyKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [localIsolatedBodyKeys, setLocalIsolatedBodyKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [versionSnapshots, setVersionSnapshots] = useState<readonly BuildVersionSnapshot[]>(() => [
    createInitialVersionSnapshot({
      doc,
      render,
      bodyCount: bodies.length,
      label: t('buildMode.version.initial'),
      lookPreset: 'dark-rim',
    }),
  ]);
  const [activeVersionId, setActiveVersionId] = useState<string>('');
  const pinCounterRef = useRef(0);

  const onApplyBodyTransformsRef = useRef(onApplyBodyTransforms);
  onApplyBodyTransformsRef.current = onApplyBodyTransforms;
  const onTurntableChangeRef = useRef(onTurntableChange);
  onTurntableChangeRef.current = onTurntableChange;

  useEffect(() => {
    onTurntableChangeRef.current?.(turntableActive);
  }, [turntableActive]);

  useEffect(() => () => {
    onTurntableChangeRef.current?.(false);
  }, []);

  const articulatedMates = useMemo(() => getArticulatedMates(compiledMates), [compiledMates]);

  const syncCompiledMatesAndStudies = useCallback((
    mates: readonly BarocadMateSpec[],
    studies: readonly BarocadStudySpec[],
  ) => {
    setCompiledMates(mates);
    setCompiledStudies(studies);
    const nextArticulated = getArticulatedMates(mates);
    if (nextArticulated.length === 0) {
      setMatePlaying(false);
      setMateValues({});
      onApplyBodyTransformsRef.current?.(null);
      return;
    }
    setMateValues(prev => {
      const next: Record<string, number> = {};
      for (const m of nextArticulated) {
        const [min, max] = getMateLimits(m);
        const existing = prev[m.id];
        next[m.id] = existing !== undefined && Number.isFinite(existing)
          ? Math.max(min, Math.min(max, existing))
          : getMateInitialValue(m);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const transforms = buildMateBodyTransforms(compiledMates, mateValues, bodies, doc);
    onApplyBodyTransformsRef.current?.(transforms);
  }, [bodies, compiledMates, doc, mateValues]);

  useEffect(() => () => {
    onApplyBodyTransformsRef.current?.(null);
  }, []);

  useEffect(() => {
    if (!matePlaying || articulatedMates.length === 0) return;
    let rafId = 0;
    const startMs = performance.now();
    const tick = (nowMs: number) => {
      const elapsedSec = (nowMs - startMs) / 1000;
      const phase = 0.5 - 0.5 * Math.cos(elapsedSec * 1.6);
      const next: Record<string, number> = {};
      for (const mate of articulatedMates) {
        const [min, max] = getMateLimits(mate);
        next[mate.id] = min + phase * (max - min);
      }
      setMateValues(next);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [articulatedMates, matePlaying]);

  const bodiesSignature = useMemo(() => {
    if (bodies.length === 0) return '0';
    const first = bodies[0];
    const last = bodies[bodies.length - 1];
    const fMin = first.mesh.bounds.min;
    const fMax = first.mesh.bounds.max;
    const lMin = last.mesh.bounds.min;
    const lMax = last.mesh.bounds.max;
    return [
      bodies.length,
      first.key,
      last.key,
      fMin[0].toFixed(2), fMin[1].toFixed(2), fMin[2].toFixed(2),
      fMax[0].toFixed(2), fMax[1].toFixed(2), fMax[2].toFixed(2),
      lMin[0].toFixed(2), lMin[1].toFixed(2), lMin[2].toFixed(2),
      lMax[0].toFixed(2), lMax[1].toFixed(2), lMax[2].toFixed(2),
    ].join('|');
  }, [bodies]);

  const pendingAutoFrameRef = useRef(false);
  const prevBodiesSigRef = useRef(bodiesSignature);
  const onResetViewRef = useRef(onResetView);
  onResetViewRef.current = onResetView;
  const autoFrameRafRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (autoFrameRafRef.current != null) {
      window.cancelAnimationFrame(autoFrameRafRef.current);
      autoFrameRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (prevBodiesSigRef.current === bodiesSignature) return;
    prevBodiesSigRef.current = bodiesSignature;
    if (!pendingAutoFrameRef.current || bodies.length === 0) return;
    pendingAutoFrameRef.current = false;
    if (autoFrameRafRef.current != null) {
      window.cancelAnimationFrame(autoFrameRafRef.current);
    }
    // Wait two animation frames so useViewportSceneSync has uploaded the new B-Rep
    // body meshes before fit() computes scene bounds, and keep the scheduled frame
    // alive across unrelated streaming/message re-renders.
    autoFrameRafRef.current = window.requestAnimationFrame(() => {
      autoFrameRafRef.current = window.requestAnimationFrame(() => {
        autoFrameRafRef.current = null;
        onResetViewRef.current();
      });
    });
  }, [bodies.length, bodiesSignature]);

  const activePin = useMemo(() => pins.find(p => p.id === activePinId) ?? null, [pins, activePinId]);
  const stability = useMemo(() => computeStabilitySummary(bodies), [bodies]);
  const buildPlate = useMemo(
    () => computeBuildPlateSummary(bodies, findBuildPrinterBedPreset(printerBedPreset).dims),
    [bodies, printerBedPreset],
  );
  const effectiveHiddenBodyKeys = hiddenBodyKeys ?? localHiddenBodyKeys;
  const effectiveIsolatedBodyKeys = isolatedBodyKeys ?? localIsolatedBodyKeys;
  const partItems = useMemo(
    () =>
      buildPartSummaryItems(
        bodies,
        doc,
        effectiveHiddenBodyKeys,
        effectiveIsolatedBodyKeys,
        index => t('buildMode.parts.fallbackName', { index }),
      ),
    [bodies, doc, effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, t],
  );
  const hasActivePartFilter = effectiveHiddenBodyKeys.size > 0 || effectiveIsolatedBodyKeys.size > 0;

  const updatePartFilters = useCallback(
    (next: { readonly hiddenKeys: ReadonlySet<string>; readonly isolatedKeys: ReadonlySet<string> }) => {
      setLocalHiddenBodyKeys(next.hiddenKeys);
      setLocalIsolatedBodyKeys(next.isolatedKeys);
      onChangePartFilters?.(next);
    },
    [onChangePartFilters],
  );

  const handleTogglePartHidden = useCallback(
    (bodyKey: string) => {
      updatePartFilters(togglePartHiddenKey(effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, bodyKey));
    },
    [effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, updatePartFilters],
  );

  const handleTogglePartIsolate = useCallback(
    (bodyKey: string) => {
      updatePartFilters(togglePartIsolatedKey(effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, bodyKey));
    },
    [effectiveHiddenBodyKeys, effectiveIsolatedBodyKeys, updatePartFilters],
  );

  const handleShowAllParts = useCallback(() => {
    updatePartFilters({ hiddenKeys: new Set(), isolatedKeys: new Set() });
  }, [updatePartFilters]);

  useEffect(() => {
    if (
      bodies.length > 0
      && versionSnapshots.length === 1
      && versionSnapshots[0]?.versionNumber === 1
      && versionSnapshots[0]?.bodyCount === 0
    ) {
      setVersionSnapshots(prev =>
        prev.length === 1 && prev[0]?.versionNumber === 1 && prev[0]?.bodyCount === 0
          ? [{ ...prev[0], doc, render, bodyCount: bodies.length }]
          : prev,
      );
    }
  }, [bodies.length, doc, render, versionSnapshots]);

  const activeSnapshot = useMemo(
    () =>
      (activeVersionId ? findVersionSnapshotById(versionSnapshots, activeVersionId) : null)
      ?? versionSnapshots[versionSnapshots.length - 1]
      ?? null,
    [activeVersionId, versionSnapshots],
  );
  const effectiveActiveVersionId = activeSnapshot?.id ?? null;
  const activeVersionNumber = activeSnapshot?.versionNumber ?? Math.max(1, historyVersion);

  const recordVersionSnapshot = useCallback(
    (input: {
      readonly label: string;
      readonly doc: StudioDoc;
      readonly render: RenderSettings;
      readonly bodyCount: number;
      readonly barocadSource?: string | null;
      readonly lookPreset?: BuildLookPreset;
      readonly mates?: readonly BarocadMateSpec[];
      readonly studies?: readonly BarocadStudySpec[];
    }) => {
      setVersionSnapshots(prev => {
        const next = appendVersionSnapshot(prev, input);
        const newest = next[next.length - 1];
        if (newest) setActiveVersionId(newest.id);
        return next;
      });
      setHistoryVersion(v => v + 1);
    },
    [],
  );

  const handleRestoreVersion = useCallback(
    (snapshotId: string) => {
      const snap = findVersionSnapshotById(versionSnapshots, snapshotId);
      if (!snap) return;
      setActiveVersionId(snap.id);
      pendingAutoFrameRef.current = true;
      const restoredDoc: StudioDoc = { ...snap.doc, render: snap.render };
      onCommitDoc(restoredDoc);
      onCommitRender(snap.render);
      if (snap.lookPreset) setLookPreset(snap.lookPreset);
      setCurrentBarocadSource(snap.barocadSource);
      syncCompiledMatesAndStudies(snap.mates ?? [], snap.studies ?? []);
      handleShowAllParts();
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          onResetViewRef.current();
        });
      });
      onNotify(
        t('buildMode.versionPill', { version: snap.versionNumber }),
        t('buildMode.version.restoredToast', { version: snap.versionNumber, label: snap.label }),
      );
    },
    [handleShowAllParts, onCommitDoc, onCommitRender, onNotify, syncCompiledMatesAndStudies, t, versionSnapshots],
  );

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
    onRunFea(compiledStudies[0]);
    window.setTimeout(() => setFeaRunning(false), 320);
  }, [bodies.length, compiledStudies, onNotify, onRunFea, t]);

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
    setMatePlaying(false);
    if (articulatedMates.length > 0) {
      const resetVals: Record<string, number> = {};
      for (const m of articulatedMates) {
        resetVals[m.id] = getMateInitialValue(m);
      }
      setMateValues(resetVals);
    }
    onApplyBodyTransformsRef.current?.(null);
    setTryStatusNote(null);
    onResetView();
  }, [articulatedMates, onResetView]);

  const handleSetMateValue = useCallback((mateId: string, value: number) => {
    setMatePlaying(false);
    setMateValues(prev => ({ ...prev, [mateId]: value }));
  }, []);

  const handleToggleMatePlaying = useCallback(() => {
    setMatePlaying(prev => !prev);
  }, []);

  const handleApplyReinforceFillet = useCallback(() => {
    const result = tryApplyIncrementalDocModification(doc, bodies, 'fillet 1.5mm');
    if (!result) {
      onNotify(t('buildMode.tab.stress'), t('buildMode.reply.modifyFailed', { op: 'fillet' }));
      return;
    }
    onCommitDoc(result.doc);
    const evalNext = evaluateDoc(result.doc, 1);
    const nextBodies = evalNext.ok ? evalNext.bodies : bodies;
    recordVersionSnapshot({
      label: `fillet ${result.valueMm} mm`,
      doc: result.doc,
      render,
      bodyCount: nextBodies.length,
      barocadSource: currentBarocadSource,
      lookPreset,
      mates: compiledMates,
      studies: compiledStudies,
    });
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
    const committedDoc = res.nextDoc ?? doc;
    const committedRender = res.nextRender ?? render;
    const committedLook = res.nextLookPreset ?? lookPreset;
    if (res.nextDoc && res.nextRender) {
      pendingAutoFrameRef.current = true;
      const mergedDoc = { ...res.nextDoc, render: res.nextRender };
      onCommitDoc(mergedDoc);
      const ev = evaluateDoc(mergedDoc, 1);
      recordVersionSnapshot({
        label: trimmed,
        doc: mergedDoc,
        render: res.nextRender,
        bodyCount: ev.ok ? ev.bodies.length : bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset: committedLook,
        mates: compiledMates,
        studies: compiledStudies,
      });
    } else if (res.nextDoc) {
      pendingAutoFrameRef.current = true;
      onCommitDoc(res.nextDoc);
      const ev = evaluateDoc(res.nextDoc, 1);
      recordVersionSnapshot({
        label: trimmed,
        doc: res.nextDoc,
        render: committedRender,
        bodyCount: ev.ok ? ev.bodies.length : bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset: committedLook,
        mates: compiledMates,
        studies: compiledStudies,
      });
    } else if (res.nextRender) {
      onCommitRender(res.nextRender);
      recordVersionSnapshot({
        label: trimmed,
        doc: committedDoc,
        render: res.nextRender,
        bodyCount: bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset: committedLook,
        mates: compiledMates,
        studies: compiledStudies,
      });
    }
    if (res.nextLookPreset) setLookPreset(res.nextLookPreset);
    if (res.nextTab) setActiveTab(res.nextTab);
    if (res.triggerAction === 'play-gravity') handlePlayGravity();
    else if (res.triggerAction === 'run-fea') handleRunStressTest();
    else if (res.triggerAction === 'export-step') onExportStep();
    else if (res.triggerAction === 'export-3mf') onExportThreeMf();
    else if (res.triggerAction === 'export-stl') onExportStl();
    else if (res.triggerAction === 'export-dxf') onExportDxf?.();

    setMessages(prev =>
      replaceMsgId ? prev.map(m => (m.id === replaceMsgId ? res.assistantMessage : m)) : [...prev, res.assistantMessage],
    );
  }, [
    bodies, captureBefore, compiledMates, compiledStudies, currentBarocadSource, doc,
    handlePlayGravity, handleRunStressTest, lookPreset, onCommitDoc, onCommitRender,
    onExportDxf, onExportStep, onExportStl, onExportThreeMf, recordVersionSnapshot, render, t,
  ]);

  const verifyCompiledBarocad = useCallback((compiled: BarocadCompileResult): {
    readonly ok: true;
    readonly compiled: Extract<BarocadCompileResult, { readonly ok: true }>;
    readonly verifiedBodies: readonly BodyResult[];
  } | {
    readonly ok: false;
    readonly errors: readonly string[];
  } => {
    if (!compiled.ok) {
      const merged = [...compiled.errors, ...compiled.kernelErrors.filter(e => !compiled.errors.includes(e))];
      return { ok: false, errors: merged };
    }
    const evalRes = evaluateDoc(compiled.doc, 1);
    if (!evalRes.ok || evalRes.bodies.length === 0) {
      const kernelErr = !evalRes.ok ? formatKernelEvalError(evalRes.error) : 'Script evaluated to 0 solid bodies';
      return { ok: false, errors: [...compiled.kernelErrors, kernelErr] };
    }
    if (compiled.kernelErrors.length > 0) {
      return { ok: false, errors: compiled.kernelErrors };
    }
    return { ok: true, compiled, verifiedBodies: evalRes.bodies };
  }, []);

  const commitBarocadResultToMessage = useCallback((
    streamMsgId: string,
    code: string,
    compiled: Extract<BarocadCompileResult, { readonly ok: true }>,
    verifiedBodies: readonly BodyResult[],
    proseText: string,
    versionLabel?: string,
  ) => {
    const { nextDoc, nextLookPreset } = buildAtomicBarocadDoc(compiled.doc, render, compiled.render);
    pendingAutoFrameRef.current = true;
    onCommitDoc(nextDoc);
    const effectiveLook = nextLookPreset ?? lookPreset;
    if (nextLookPreset) setLookPreset(nextLookPreset);
    if (compiled.render?.section) onApplySectionPlane?.(compiled.render.section);
    setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(compiled.render, prev));
    syncCompiledMatesAndStudies(compiled.mates, compiled.studies);
    setCurrentBarocadSource(code);
    recordVersionSnapshot({
      label: versionLabel || proseText.split('\n')[0] || fileName,
      doc: nextDoc,
      render: nextDoc.render ?? render,
      bodyCount: verifiedBodies.length,
      barocadSource: code,
      lookPreset: effectiveLook,
      mates: compiled.mates,
      studies: compiled.studies,
    });
    const pills = computeBuildVerificationPills(verifiedBodies, t);
    setMessages(prev => prev.map(m => (
      m.id === streamMsgId
        ? {
            ...m,
            text: proseText || t('buildMode.reply.createdPart', { name: fileName }),
            verificationPills: pills,
            barocad: {
              source: code,
              params: compiled.params,
              parts: compiled.parts,
              checks: compiled.checks,
              nodeCount: compiled.nodeCount,
              ...(compiled.warnings.length > 0 ? { warnings: compiled.warnings } : {}),
            },
          }
        : m
    )));
  }, [fileName, lookPreset, onApplySectionPlane, onCommitDoc, recordVersionSnapshot, render, syncCompiledMatesAndStudies, t]);

  const healBarocadIfNeeded = useCallback(async (
    initialCode: string,
    initialText: string,
    streamMsgId: string,
    priorTurns: readonly string[],
    session: string | undefined,
  ): Promise<{
    readonly code: string;
    readonly text: string;
    readonly verified: ReturnType<typeof verifyCompiledBarocad>;
  }> => {
    let code = initialCode;
    let text = initialText;
    let verified = verifyCompiledBarocad(compileBarocad(code, fileName));
    if (!verified.ok) {
      setActiveToolLabel(t('buildMode.barocad.healing'));
      const healPrompt = [
        'The previous BaroCAD script failed B-Rep compilation/evaluation with these exact errors:',
        verified.errors.map(e => `- ${e}`).join('\n'),
        'Please fix the geometry/syntax errors (keep torus r < R*0.45 and fillet radii safely small) and output ONE corrected ```barocad ... ``` block.',
      ].join('\n\n');
      const healed = await streamBuildChatTurn({
        prompt: healPrompt,
        doc,
        turns: [...priorTurns, healPrompt],
        codeFirst: true,
        session: session ?? chatSessionRef.current,
        blobs: chatBlobsRef.current,
        onTextDelta: fullText => {
          setMessages(prev => prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)));
        },
        onToolStep: () => {},
      });
      if (healed.session) chatSessionRef.current = healed.session;
      if (healed.ok) {
        text = healed.text;
        const healedCode = extractBarocadBlock(healed.text);
        if (healedCode) {
          code = healedCode;
          verified = verifyCompiledBarocad(compileBarocad(healedCode, fileName));
        }
      }
    }
    return { code, text, verified };
  }, [doc, fileName, t, verifyCompiledBarocad]);

  const handleSendPrompt = useCallback((
    rawText: string,
    attachments: readonly BuildImageAttachment[] = [],
  ) => {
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

    // Chat always talks to AI when the live Antigravity/Gemini server is connected.
    // Deterministic local fallback only runs when offline.
    const useLiveServer = connection.mode === 'gemini-live';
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

    const codeFirstPrompt = formatBarocadCodeFirstPrompt(
      trimmed,
      currentBarocadSource,
      pinForTurn,
      attachments.length,
    );
    const turnImages = hasImages
      ? attachments.map(a => ({ media_type: a.mediaType, data: a.base64Data }))
      : undefined;

    void (async () => {
      const result = await streamBuildChatTurn({
        prompt: codeFirstPrompt,
        doc,
        turns: priorTurns,
        activePin: pinForTurn,
        codeFirst: true,
        images: turnImages,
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
          pendingAutoFrameRef.current = true;
          onCommitDoc(liveDoc);
          setHistoryVersion(v => v + 1);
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

      const initialCode = extractBarocadBlock(result.text);
      if (initialCode) {
        const { code, text, verified } = await healBarocadIfNeeded(
          initialCode,
          result.text,
          streamMsgId,
          priorTurns,
          result.session,
        );
        setStreaming(false);
        setActiveToolLabel(null);

        if (verified.ok) {
          commitBarocadResultToMessage(
            streamMsgId,
            code,
            verified.compiled,
            verified.verifiedBodies,
            stripBarocadBlock(text),
            trimmed,
          );
          return;
        }

        const compileErrText = t('buildMode.barocad.compileError', { error: verified.errors[0] ?? 'Invalid BaroCAD' });
        setMessages(prev => prev.map(m => (
          m.id === streamMsgId
            ? { ...m, text: `${stripBarocadBlock(text)}\n\n${compileErrText}`.trim(), isError: true }
            : m
        )));
        return;
      }

      setStreaming(false);
      setActiveToolLabel(null);
      let verifiedBodies = bodies;
      const finalDoc = result.nextDoc ?? committedLiveDoc;
      if (result.nextDoc && result.nextDoc !== committedLiveDoc) {
        pendingAutoFrameRef.current = true;
        onCommitDoc(result.nextDoc);
      }
      if (finalDoc) {
        const evalRes = evaluateDoc(finalDoc, 1);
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
      setMessages(prev => prev.map(m => (
        m.id === streamMsgId
          ? { ...m, text: result.text || t('buildMode.reply.createdPart', { name: fileName }), verificationPills: pills }
          : m
      )));
    })();
  }, [
    activePin, applyDeterministicResult, bodies, commitBarocadResultToMessage, compiledMates,
    compiledStudies, connection.mode, currentBarocadSource, doc, fileName, healBarocadIfNeeded,
    lookPreset, messages, onCaptureViewportSnapshot, onCommitDoc, recordVersionSnapshot, render,
    streaming, t,
  ]);

  const handleSelfImproveBarocad = useCallback((messageId: string) => {
    if (streaming) return;
    if (connection.mode !== 'gemini-live') {
      onNotify(t('buildMode.barocad.selfImprove'), t('buildMode.barocad.selfImproveNeedLive'));
      return;
    }
    const targetMsg = messages.find(m => m.id === messageId);
    const baseSource = targetMsg?.barocad?.source ?? currentBarocadSource;
    if (!baseSource) return;

    void captureBefore();
    const pills = computeBuildVerificationPills(bodies, t);
    const telemetrySummary = pills.map(p => `- ${p.label}: ${p.value} (${p.ok ? 'OK' : 'WARN'})`).join('\n');
    const improvePrompt = formatBarocadSelfImprovePrompt(baseSource, telemetrySummary);
    const userLabel = t('buildMode.barocad.selfImproveUserLabel');
    const userMsg: BuildChatMessage = {
      id: `user-improve-${Date.now()}`,
      role: 'user',
      text: userLabel,
      timestamp: Date.now(),
    };
    const streamMsgId = `stream-improve-${Date.now()}`;
    const priorTurns = [...messages.filter(m => m.role === 'user').map(m => m.text), userLabel];
    setMessages(prev => [...prev, userMsg, { id: streamMsgId, role: 'assistant', text: '', toolSteps: [], timestamp: Date.now() }]);
    setStreaming(true);
    setActiveToolLabel(t('buildMode.barocad.improving'));

    void (async () => {
      const result = await streamBuildChatTurn({
        prompt: improvePrompt,
        doc,
        turns: priorTurns,
        codeFirst: true,
        includeViewportSnapshot: true,
        session: chatSessionRef.current,
        blobs: chatBlobsRef.current,
        captureViewportSnapshot: onCaptureViewportSnapshot,
        onTextDelta: fullText => {
          setMessages(prev => prev.map(m => (m.id === streamMsgId ? { ...m, text: fullText } : m)));
        },
        onToolStep: () => {},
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

      const initialCode = extractBarocadBlock(result.text);
      if (!initialCode) {
        setStreaming(false);
        setActiveToolLabel(null);
        setMessages(prev => prev.map(m => (
          m.id === streamMsgId ? { ...m, text: result.text || t('buildMode.reply.serverErrorUnknown') } : m
        )));
        return;
      }

      const { code, text, verified } = await healBarocadIfNeeded(
        initialCode,
        result.text,
        streamMsgId,
        priorTurns,
        result.session,
      );
      setStreaming(false);
      setActiveToolLabel(null);

      if (verified.ok) {
        commitBarocadResultToMessage(streamMsgId, code, verified.compiled, verified.verifiedBodies, stripBarocadBlock(text));
        return;
      }

      const compileErrText = t('buildMode.barocad.compileError', { error: verified.errors[0] ?? 'Invalid BaroCAD' });
      setMessages(prev => prev.map(m => (
        m.id === streamMsgId
          ? { ...m, text: `${stripBarocadBlock(text)}\n\n${compileErrText}`.trim(), isError: true }
          : m
      )));
    })();
  }, [
    bodies, captureBefore, commitBarocadResultToMessage, connection.mode, currentBarocadSource,
    doc, healBarocadIfNeeded, messages, onCaptureViewportSnapshot, onNotify, streaming, t,
  ]);

  const handleUpdateBarocadParam = useCallback((messageId: string, paramName: string, newValue: number) => {
    const targetMsg = messages.find(m => m.id === messageId);
    const baseSource = targetMsg?.barocad?.source ?? currentBarocadSource;
    if (!baseSource || !Number.isFinite(newValue)) return;
    const nextSource = updateBarocadParam(baseSource, paramName, newValue);
    const compiled = compileBarocad(nextSource, fileName);
    const verified = verifyCompiledBarocad(compiled);
    if (!verified.ok) {
      onNotify(
        paramName,
        t('buildMode.barocad.paramInvalid', {
          param: paramName,
          value: newValue,
          error: verified.errors[0] ?? 'Invalid value',
        }),
      );
      return;
    }
    const { nextDoc, nextLookPreset } = buildAtomicBarocadDoc(verified.compiled.doc, render, verified.compiled.render);
    onCommitDoc(nextDoc);
    if (nextLookPreset) setLookPreset(nextLookPreset);
    if (verified.compiled.render?.section) onApplySectionPlane?.(verified.compiled.render.section);
    setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(verified.compiled.render, prev));
    syncCompiledMatesAndStudies(verified.compiled.mates, verified.compiled.studies);
    setCurrentBarocadSource(nextSource);
    recordVersionSnapshot({
      label: t('buildMode.version.paramUpdate', { param: paramName, value: newValue }),
      doc: nextDoc,
      render: nextDoc.render ?? render,
      bodyCount: verified.verifiedBodies.length,
      barocadSource: nextSource,
      lookPreset: nextLookPreset ?? lookPreset,
      mates: verified.compiled.mates,
      studies: verified.compiled.studies,
    });
    const pills = computeBuildVerificationPills(verified.verifiedBodies, t);
    setMessages(prev => prev.map(m => (
      m.id === messageId && m.barocad
        ? {
            ...m,
            verificationPills: pills,
            barocad: {
              source: nextSource,
              params: verified.compiled.params,
              parts: verified.compiled.parts,
              checks: verified.compiled.checks,
              nodeCount: verified.compiled.nodeCount,
              ...(verified.compiled.warnings.length > 0 ? { warnings: verified.compiled.warnings } : {}),
            },
          }
        : m
    )));
  }, [currentBarocadSource, fileName, lookPreset, messages, onApplySectionPlane, onCommitDoc, onNotify, recordVersionSnapshot, render, syncCompiledMatesAndStudies, t, verifyCompiledBarocad]);

  const handleEditBarocadSource = useCallback((messageId: string, nextSource: string): BuildBarocadEditResult => {
    const res = recompileBarocadEditSource(nextSource, fileName, render);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    pendingAutoFrameRef.current = true;
    onCommitDoc(res.nextDoc);
    if (res.nextLookPreset) setLookPreset(res.nextLookPreset);
    if (res.compiled.render?.section) onApplySectionPlane?.(res.compiled.render.section);
    if (res.nextTurntableActive !== undefined) setTurntableActive(res.nextTurntableActive);
    syncCompiledMatesAndStudies(res.compiled.mates, res.compiled.studies);
    setCurrentBarocadSource(nextSource);
    recordVersionSnapshot({
      label: t('buildMode.version.codeEdit'),
      doc: res.nextDoc,
      render: res.nextDoc.render ?? render,
      bodyCount: res.verifiedBodies.length,
      barocadSource: nextSource,
      lookPreset: res.nextLookPreset ?? lookPreset,
      mates: res.compiled.mates,
      studies: res.compiled.studies,
    });
    const pills = computeBuildVerificationPills(res.verifiedBodies, t);
    setMessages(prev => prev.map(m => (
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
        : m
    )));
    return { ok: true };
  }, [fileName, lookPreset, onApplySectionPlane, onCommitDoc, recordVersionSnapshot, render, syncCompiledMatesAndStudies, t]);

  const handleToggleTurntable = useCallback(() => {
    setTurntableActive(prev => !prev);
  }, []);

  const handleSetCameraView = useCallback((preset: BuildCameraPreset) => {
    setActiveCameraPreset(preset);
    onSetCameraView?.(preset);
  }, [onSetCameraView]);

  const handleDecompileCurrentDoc = useCallback(() => {
    if (doc.nodes.length === 0) {
      onNotify(t('buildMode.barocad.decompileBtn'), t('buildMode.barocad.decompileEmpty'));
      return;
    }
    const source = decompileStudioDocToBarocad(doc);
    const compiled = compileBarocad(source, fileName);
    setCurrentBarocadSource(source);

    if (compiled.ok) {
      if (compiled.render?.section) onApplySectionPlane?.(compiled.render.section);
      setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(compiled.render, prev));
      syncCompiledMatesAndStudies(compiled.mates, compiled.studies);
      const evalRes = evaluateDoc(compiled.doc, 1);
      const verifiedBodies = evalRes.ok && evalRes.bodies.length > 0 ? evalRes.bodies : bodies;
      recordVersionSnapshot({
        label: `${fileName} (.barocad)`,
        doc,
        render,
        bodyCount: verifiedBodies.length,
        barocadSource: source,
        lookPreset,
        mates: compiled.mates,
        studies: compiled.studies,
      });
      const pills = computeBuildVerificationPills(verifiedBodies, t);
      setMessages(prev => [
        ...prev,
        {
          id: `decompile-barocad-${Date.now()}`,
          role: 'assistant',
          text: t('buildMode.barocad.decompiled', { name: fileName, parts: compiled.parts.length }),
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
        text: t('buildMode.barocad.decompilePartial', { error: compiled.errors[0] ?? 'Check syntax' }),
        barocad: {
          source,
          params: [],
          parts: [],
          checks: [],
          nodeCount: doc.nodes.length,
          warnings: compiled.errors,
        },
        timestamp: Date.now(),
      },
    ]);
  }, [bodies, doc, fileName, lookPreset, onApplySectionPlane, onNotify, recordVersionSnapshot, render, syncCompiledMatesAndStudies, t]);

  const handleDownloadBarocad = useCallback((sourceOverride?: string) => {
    let source = sourceOverride ?? currentBarocadSource;
    if (!source && doc.nodes.length > 0) {
      source = decompileStudioDocToBarocad(doc);
      setCurrentBarocadSource(source);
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
  }, [currentBarocadSource, doc, fileName]);

  const handleImportBarocadFile = useCallback((file: File) => {
    void file.text().then(text => {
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
      const { nextDoc, nextLookPreset } = buildAtomicBarocadDoc(verified.compiled.doc, render, verified.compiled.render);
      pendingAutoFrameRef.current = true;
      onCommitDoc(nextDoc);
      if (nextLookPreset) setLookPreset(nextLookPreset);
      if (verified.compiled.render?.section) onApplySectionPlane?.(verified.compiled.render.section);
      setTurntableActive(prev => resolveTurntableActiveFromRenderSpec(verified.compiled.render, prev));
      syncCompiledMatesAndStudies(verified.compiled.mates, verified.compiled.studies);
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
      });
      const pills = computeBuildVerificationPills(verified.verifiedBodies, t);
      setMessages(prev => [
        ...prev,
        {
          id: `import-barocad-${Date.now()}`,
          role: 'assistant',
          text: t('buildMode.barocad.imported', { name: file.name, parts: verified.compiled.parts.length }),
          verificationPills: pills,
          barocad: {
            source: text,
            params: verified.compiled.params,
            parts: verified.compiled.parts,
            checks: verified.compiled.checks,
            nodeCount: verified.compiled.nodeCount,
            ...(verified.compiled.warnings.length > 0 ? { warnings: verified.compiled.warnings } : {}),
          },
          timestamp: Date.now(),
        },
      ]);
    });
  }, [lookPreset, onApplySectionPlane, onCommitDoc, onNotify, recordVersionSnapshot, render, syncCompiledMatesAndStudies, t, verifyCompiledBarocad]);

  const handleLoadBarocadSample = useCallback((sampleId: BuildSampleId) => {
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

    const { nextDoc, nextLookPreset } = buildAtomicBarocadDoc(
      verified.compiled.doc,
      render,
      verified.compiled.render,
    );
    pendingAutoFrameRef.current = true;
    onCommitDoc(nextDoc);
    const effectiveLook = nextLookPreset ?? lookPreset;
    if (nextLookPreset) setLookPreset(nextLookPreset);
    onApplySectionPlane?.(verified.compiled.render?.section ?? null);
    setTurntableActive(resolveTurntableActiveFromRenderSpec(verified.compiled.render, false));
    syncCompiledMatesAndStudies(verified.compiled.mates, verified.compiled.studies);
    handleShowAllParts();
    setCurrentBarocadSource(sample.barocadSource);
    recordVersionSnapshot({
      label: sampleTitle,
      doc: nextDoc,
      render: nextDoc.render ?? render,
      bodyCount: verified.verifiedBodies.length,
      barocadSource: sample.barocadSource,
      lookPreset: effectiveLook,
      mates: verified.compiled.mates,
      studies: verified.compiled.studies,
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
          ...(verified.compiled.warnings.length > 0 ? { warnings: verified.compiled.warnings } : {}),
        },
        timestamp: Date.now(),
      },
    ]);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        onResetViewRef.current();
      });
    });
  }, [
    handleShowAllParts, lookPreset, onApplySectionPlane, onCommitDoc, onNotify,
    recordVersionSnapshot, render, streaming, syncCompiledMatesAndStudies, t, verifyCompiledBarocad,
  ]);

  const handleSelectLookPreset = useCallback((preset: BuildLookPreset) => {
    void captureBefore();
    const { nextRender } = applyBuildLookPreset(render, preset);
    setLookPreset(preset);
    onCommitRender(nextRender);
    const lookLabelKey =
      preset === 'dark-rim'
        ? 'buildMode.look.darkRim'
        : preset === 'studio-white'
          ? 'buildMode.look.studioWhite'
          : preset === 'matte-black'
            ? 'buildMode.look.matteBlack'
            : 'buildMode.look.cadClay';
    recordVersionSnapshot({
      label: t('buildMode.version.lookUpdate', { look: t(lookLabelKey) }),
      doc,
      render: nextRender,
      bodyCount: bodies.length,
      barocadSource: currentBarocadSource,
      lookPreset: preset,
      mates: compiledMates,
      studies: compiledStudies,
    });
  }, [bodies.length, captureBefore, compiledMates, compiledStudies, currentBarocadSource, doc, onCommitRender, recordVersionSnapshot, render, t]);

  const handleSelectVariant = useCallback((messageId: string, variant: BuildVariantCard) => {
    void captureBefore();
    const { nextRender } = applyBuildLookPreset(render, variant.lookPreset, variant.materialId);
    setLookPreset(variant.lookPreset);
    onCommitRender(nextRender);
    recordVersionSnapshot({
      label: variant.title,
      doc,
      render: nextRender,
      bodyCount: bodies.length,
      barocadSource: currentBarocadSource,
      lookPreset: variant.lookPreset,
      mates: compiledMates,
      studies: compiledStudies,
    });
    setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, activeVariantId: variant.id } : m)));
  }, [bodies.length, captureBefore, compiledMates, compiledStudies, currentBarocadSource, doc, onCommitRender, recordVersionSnapshot, render]);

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
    recordVersionSnapshot({
      label: t('buildMode.chat.critiqueTitle'),
      doc,
      render: nextRender,
      bodyCount: bodies.length,
      barocadSource: currentBarocadSource,
      lookPreset,
      mates: compiledMates,
      studies: compiledStudies,
    });
    setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, critiqueApplied: true, specDiffs: diffs } : m)));
  }, [bodies.length, captureBefore, compiledMates, compiledStudies, currentBarocadSource, doc, lookPreset, onCommitRender, recordVersionSnapshot, render, t]);

  const handlePlacePin = useCallback((screenX: number, screenY: number) => {
    pinCounterRef.current += 1;
    const nextNumber = pinCounterRef.current;
    const nextPin: BuildPin = {
      id: `pin-${Date.now()}-${nextNumber}`,
      number: nextNumber,
      label: screenY < 0.38 ? 'Top Edge' : screenY > 0.65 ? 'Base Face' : 'Side Surface',
      screenX,
      screenY,
      worldHint: `${Math.round(screenX * 100)}%, ${Math.round(screenY * 100)}%`,
      createdAt: Date.now(),
    };
    setPins(prev => [...prev, nextPin]);
    setActivePinId(nextPin.id);
    setPinDropArmed(false);
  }, []);

  const handleToggleSplitCompare = useCallback(() => {
    if (splitCompareOpen) { setSplitCompareOpen(false); return; }
    if (beforeSnapshotUrl) { setSplitCompareOpen(true); return; }
    void onCaptureViewportPng().then(url => {
      if (url) { setBeforeSnapshotUrl(url); setSplitCompareOpen(true); }
    });
  }, [beforeSnapshotUrl, onCaptureViewportPng, splitCompareOpen]);

  const handleNewBuild = useCallback(() => {
    pendingAutoFrameRef.current = false;
    onNewBuild();
    handleShowAllParts();
    onClearMeasure?.();
    onClearBedPreview?.();
    setMessages([]);
    setPins([]);
    pinCounterRef.current = 0;
    setActivePinId(null);
    setSplitCompareOpen(false);
    setTurntableActive(false);
    setActiveCameraPreset('iso');
    setExplodePct(0);
    onExplodeFactor(0);
    setTryStatusNote(null);
    setHistoryVersion(1);
    const seed = createInitialVersionSnapshot({
      doc: emptyDoc(),
      render,
      bodyCount: 0,
      label: t('buildMode.version.initial'),
      lookPreset: 'dark-rim',
    });
    setVersionSnapshots([seed]);
    setActiveVersionId(seed.id);
    setCurrentBarocadSource(null);
    setCompiledMates([]);
    setMateValues({});
    setMatePlaying(false);
    setCompiledStudies([]);
    onApplyBodyTransformsRef.current?.(null);
    chatSessionRef.current = undefined;
  }, [handleShowAllParts, onClearBedPreview, onClearMeasure, onExplodeFactor, onNewBuild, render, t]);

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
    turntableActive, activeCameraPreset,
    printerBedPreset, setPrinterBedPreset,
    partItems, hasActivePartFilter, handleTogglePartHidden, handleTogglePartIsolate, handleShowAllParts,
    versionSnapshots, activeVersionId: effectiveActiveVersionId, activeVersionNumber, handleRestoreVersion,
    draftPrompt, messages, tryStatusNote, feaRunning, historyVersion, currentBarocadSource,
    compiledMates, mateValues, matePlaying, compiledStudies,
    stability, buildPlate, assemblySteps,
    setDraftPrompt, setActivePinId, setPinDropArmed, setExplodePct,
    handleChangeTab, handleSendPrompt, handleNewBuild, handleSelectLookPreset,
    handleSelectVariant, handleToggleCritiqueItem, handleApplyCritique,
    handlePlacePin, handleToggleSplitCompare, handleToggleTurntable, handleSetCameraView,
    handlePlayGravity, handlePushTest,
    handleResetPhysics, handleSetMateValue, handleToggleMatePlaying,
    handleRunStressTest, handleApplyReinforceFillet,
    handleUpdateBarocadParam, handleEditBarocadSource, handleSelfImproveBarocad, handleDecompileCurrentDoc,
    handleDownloadBarocad, handleImportBarocadFile, handleLoadBarocadSample,
  };
}
