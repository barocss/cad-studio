import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CadOperationProgress } from '@barocss/cad';
import { resolveOccurrence } from '@barocss/cad-model/assembly';
import { selectedBodies, type Ctx } from '@barocss/cad-model/app';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import { directNow, loadDirect } from '@barocss/cad-model/engine/directModule';
import { prefixDoc, type InspectionView, type PartInstance, type RenderCamera, type StudioDoc, withSectionViews, type SectionView, defaultRender, type RenderSettings } from '@barocss/cad-model/doc';
import { earlierRectangularCutSource } from '../../cutPatternSource';
import { withInspectionViews, evaluationKey, type Vec3 } from '@barocss/cad-model/engine';
import { contentKey } from '@barocss/cad-model/engine/evalMemo';
import { resolveShopRows } from '@barocss/cad-model/engine/shopRows';
import { loadUserLibraries, setLibraryStore } from '@barocss/cad-model/library/libraries';
import { processProfile } from '@barocss/cad-model/mfg';
import { pickPlacedPart } from '../../../assembly/groundSelection';
import { singleTop } from '../../../assembly/nestedSelection';
import { useAssembly } from '../../../assembly/useAssembly';
import { useInstanceGizmo } from '../../../assembly/useInstanceGizmo';
import { useContactStopController } from '../../../viewport/useContactStopController';
import { Lanes } from '../../../engine/lanes';
import type { PreviewMode } from '../../../layout/PreviewSection';
import { useSkeletonEditor } from '../../../skeleton/useSkeletonEditor';
import { commitStudioModel } from '../../../state/studioModelCommit';
import { useCommandPreview } from '../../../state/useCommandPreview';
import { useDirectPoleEditor } from '../../../state/useDirectPoleEditor';
import { useFitTableCommit } from '../../../state/useFitTableCommit';
import { useInterferenceCheck } from '../../../state/useInterferenceCheck';
import { useRenderShots } from '../../../state/useRenderShots';
import { useScenePoses } from '../../../state/useScenePoses';
import type { PendingAddedBodyPostApply } from '../../../state/useStudioCommandApply';
import { useStudioDirectCommit } from '../../../state/useStudioDirectCommit';
import { useStudioEvaluatedSource, useStudioModelEvaluation } from '../../../state/useStudioModelEvaluation';
import { useVariants } from '../../../state/useVariants';
import { finishWork, settleWorkReservation } from '../../../state/workOwnership';
import { useWorkingVersionComparison } from '../../../storage/useWorkingVersionComparison';
import { sanitizeSelectionForBodies } from '../../tabSwitchSafety';
import { syncParametricMadeValues } from '../../studioParameterActions';
import { useEditChangeDiff, type EditChangeDiffSource } from '../../useEditChangeDiff';
import { useCageEditor } from '../../../subd/useCageEditor';
import { bomHasLinkedHousing } from '../../../ui/bomLinkedHousing';
import { browserStore } from '../../../ui/browserStore';
import { rebuildStoreOf } from '../../../ui/RebuildPanel';
import type { Analysis } from '../../../viewport/analysis';
import { withPrintPreviewSettings, type PrintPreviewPatch } from '../../../viewport/printSettings';
import { applyCameraPoseToRenderCamera, createDefaultAssemblyTimeline, readAssemblyTimelineFromDoc, writeAssemblyTimelineToDoc, type AnimationTimeline, type AssemblyTimelineSample } from '../../../viewport/assemblyTimelineController';
import { axisSection } from '../../../viewport/sectionView';
import { useRenderPlayback } from '../../../viewport/useRenderPlayback';
import type { EvaluatedPlaybackMetric, PlaybackMetricBinding } from '../../../viewport/playbackMetricOverlay';
import { useSectionEvaluation } from '../../../viewport/useSectionEvaluation';
import { useSectionExclusion } from '../../../viewport/useSectionExclusion';
import { useSectionState } from '../../../viewport/useSectionState';
import type { SmartEdgePrimaryMode, SmartFacePrimaryMode } from '../../../viewport/smartDirectManipulator';
import { currentSolidMoveVertices, currentSolidVertexPick } from '../../../viewport/vertexPick';
import { stepConnectionVisuals } from '../../stepConnectionHighlight';
import { bearingFaceInput } from '../../bearingEdit';
import type { Active } from '../../commandState';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { curvePatternInputKey, directCommandDocument } from '../../directCurveCandidate';
import { moveRenderAppearance } from '../../moveRenderAppearance';
import { hasRecoverableContent, writeRecovery } from '../../recovery';
import { createRoundedInsetHistoryEdit } from '../../roundedInsetCommand';
import { createStudioAssemblyCommits, createStudioAssemblyFeatureActions } from '../../studioAssemblyChanges';
import { emptySel } from '../../studioConstants';
import { useStudioPartInsertion } from '../../studioPartInsertion';
import { useAssemblyCutEditor } from '../../useAssemblyCutEditor';
import { useAssemblyStepReview } from '../../useAssemblyStepReview';
import { usePlacedBearingEditor } from '../../usePlacedBearingEditor';
import { usePlacedBodyEvaluation } from '../../usePlacedBodyEvaluation';
import { useStudioCommandEntry } from '../../useStudioCommandEntry';
import { useStudioMeasurementSession } from '../../useStudioMeasurementReadouts';
import { useStudioPreferences } from '../../useStudioPreferences';
import { useStudioRobotMotion } from '../useStudioRobotMotion';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';

export interface StudioEvaluationAndCommitsParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
}

/**
 * Model evaluation, workspace preview modes, section/measurement/cage/skeleton/bearing editors, commit helpers, assembly timeline, render playback, and command preview.
 */
const SHEET_METAL_BASE_COMMAND_IDS: ReadonlySet<string> = new Set([
  'sheet-plate',
  'sheet-base',
  'sheet-profile',
  'sheet-contour',
  'sheet-convert',
]);

const SHEET_METAL_METALLIC_MATERIAL_IDS: ReadonlySet<string> = new Set([
  'steel',
  'al6061',
  'ss304',
  'brass',
  'ti64',
  'zamak3',
  'a380',
  'az91d',
  'a356',
  'grey-iron',
]);

/**
 * Ensures newly created or converted sheet-metal parts default to an engineering metal
 * (`steel` / `al6061`) rather than inheriting a polymer material such as `abs` (1.04 g/cm³) (#1981, #1978).
 */
export function ensureSheetMetalDefaultMaterial(
  doc: StudioDoc,
  commandId: string,
  preferredMaterialId?: string,
): StudioDoc {
  if (!SHEET_METAL_BASE_COMMAND_IDS.has(commandId)) return doc;
  let sheetNodeIdx = -1;
  for (let i = doc.nodes.length - 1; i >= 0; i--) {
    const k = doc.nodes[i]?.kind;
    if (k === 'sheet-base' || k === 'sheet-contour' || k === 'sheet-convert') {
      sheetNodeIdx = i;
      break;
    }
  }
  if (sheetNodeIdx < 0) return doc;
  const bodyKey = `b${sheetNodeIdx}`;
  const existingLook = doc.bodies?.[bodyKey];
  const existingMat = existingLook?.material;
  if (existingMat && SHEET_METAL_METALLIC_MATERIAL_IDS.has(existingMat)) {
    return doc;
  }
  const targetMaterial = preferredMaterialId && SHEET_METAL_METALLIC_MATERIAL_IDS.has(preferredMaterialId)
    ? preferredMaterialId
    : 'steel';
  return {
    ...doc,
    bodies: {
      ...(doc.bodies ?? {}),
      [bodyKey]: {
        ...(existingLook ?? {}),
        material: targetMaterial,
      },
    },
  };
}

export function useStudioEvaluationAndCommits({ core, lifecycle }: StudioEvaluationAndCommitsParams) {
  const {
    previewMode, workspace, viewport, analysis, mapKind, setPreviewMode, setAnalysis, setMapKind, doc, bodies, surfaceAnalysisSettings, viewBackend, docGeneration, workerSession, engine, revision, commitRef, setToast, rendering, drawing, sketch, active, hiddenSkeletonKeys, skeletonSel, instanceSel, editNode, workspaceModeExit, ao, inPlace, shownVariant, marker, notice, sketchGeneration, fileName, docNow, bodiesRef, workOwnership, workCompletion, acceptanceScope, bumpWorkCompletionVersion, parameterEdit, parameterEditNow, parameterRequest, setParameterEdit, importWorkerRecovery, evaluationEvidence, routeAcceptedHandoff, claimBodies, setBusy, setLastMs, lastEvalMs, setBodies, setProjectedCurves, setBodiesFor, chatSelection, setSelection, commandApply, setRestart, setPick, setMenu, bodiesFor, busy, selection, instanceBodies, projectedCurves, pick, directSel, cutSourceIntent, workerSessionNow, markerNow, setEditNode, discardDirectCandidateRef, undoFor, replacement, canChangeDocument, setDoc, setMarker, setDirty, openIntent, inPlaceNow, fileNameNow, massReady, workerFailure, activeStore, referenceProblems, setDirectSel, setInstanceSel, setInstanceBodies, cutDraft, isolatedInstances, setCutDraft, setDocState, routeVisualDoc, routePanelOpen, bomOpen, libraryOpen, paramsOpen, variantsOpen, rebuildOpen, time, setTime, playing, setPlaying, turnFrom, setFov, restoreEditorFocusAfterClose, pendingAfterSketchCommandRef, discardRouteRef, setActive, setPreviewBodies, setPreviewNodes, setPreviewProjectedCurves, setSketch, routeEditor, setDragOverlay, previewFor,
  } = core;
  const {
    project, embedConfig, tabSessionBridgeRef,
  } = lifecycle;

  const clearanceEnabled = previewMode === 'clearance';
  const printEnabled = previewMode === 'print';
  const camEnabled = previewMode === 'cnc';
  const {
    theme, setTheme,
    pickFilter, setPickFilter, pickFilterRef, cyclePickFilter,
    dragSelectMode, setDragSelectMode,
    sharpEdgeAngle, setSharpEdgeAngle,
    snapStep, cycleSnapStep, browserOpen,
    setBrowserOpen, toggleBrowser, material, setMaterial,
    showDeveloperLabs, setShowDeveloperLabs,
    quickstartHiddenOnStartup, setQuickstartHiddenOnStartup,
    customPrinters, addCustomPrinter,
  } = useStudioPreferences(viewport);
  useEffect(() => { if (analysis || mapKind) setPreviewMode('analysis'); else setPreviewMode(m => (m === 'analysis' ? 'none' : m)); }, [analysis, mapKind, setPreviewMode]);
  useEffect(() => { if (previewMode !== 'analysis') { setAnalysis(null); setMapKind(null); } }, [previewMode, setAnalysis, setMapKind]);
  const clearMeasureOnPreviewRef = useRef<(() => void) | null>(null);
  const choosePreview = useCallback((m: PreviewMode) => { if (m !== 'none') clearMeasureOnPreviewRef.current?.(); setPreviewMode(m); if (m === 'analysis' && !mapKind) setAnalysis(a => a ?? 'zebra'); }, [setPreviewMode, setAnalysis, mapKind]);
  const lanes = useMemo(() => new Lanes(), []);
  const rebuildStore = useMemo(rebuildStoreOf, []);
  const printing = processProfile(doc.process)?.additive ? processProfile(doc.process)! : null;
  const viewAnalysis: Analysis | null = analysis === 'overhang'
    ? (printing ? { kind: 'overhang', sinLimit: Math.sin(printing.thresholds.maxOverhangDeg.value * Math.PI / 180), bedZ: bodies.reduce((m, b) => (b?.mesh?.bounds ? Math.min(m, b.mesh.bounds.min[2]) : m), Infinity) } : null)
    : analysis === 'zebra'
    ? { kind: 'zebra', axis: surfaceAnalysisSettings.zebraAxis, stripeCount: surfaceAnalysisSettings.zebraStripes }
    : analysis === 'draft'
    ? { kind: 'draft', pullAxis: surfaceAnalysisSettings.draftPullAxis, draftAngle: surfaceAnalysisSettings.draftAngle }
    : analysis === 'curvature'
    ? { kind: 'curvature', curvatureScale: surfaceAnalysisSettings.curvatureScale, curvatureMetric: surfaceAnalysisSettings.curvatureMetric }
    : null;
  useEffect(() => { setLibraryStore(browserStore()); loadUserLibraries(); }, []);
  const sectionState = useSectionState(viewBackend);
  const { sectionDragFrom, sectionDebug, sectionLive, section, setSection, dragSection, sectionFacePick, setSectionFacePick,
    sectionFacePickRef, cancelSectionFacePick, sectionExact, setSectionExact, sectionRef } = sectionState;
  const resetDocumentSection = useCallback(() => {
    lanes.cancel('section');
    setSection(null);
    setSectionFacePick(null);
  }, [lanes, setSection, setSectionFacePick]);
  const activeRef = useRef<Active | null>(null);
  const measurementSession = useStudioMeasurementSession(docGeneration, workerSession, project.view.store);
  const { measure, setMeasure, meshCirclePick, measurementFocus, setMeasurementFocus,
    measureNativeReady, pinnedFaces, clearPinnedFaces } = measurementSession;
  clearMeasureOnPreviewRef.current = () => setMeasure(null);
  const cageEdRef = useRef<ReturnType<typeof useCageEditor>>(null!);
  const cageEd = useCageEditor(doc, useCallback((d: StudioDoc) => engine.preview(d, revision.current++), [engine]), useCallback((next: StudioDoc) => commitRef.current(next), []), useCallback((title: string, hint: string, autoDismissMs?: number) => setToast({ title, hint, detail: '', ...(autoDismissMs !== undefined ? { autoDismissMs } : {}) }), [setToast]));
  const modelEditorInput = !rendering && !drawing && !sketch && !active;
  const cageInputActive = modelEditorInput && !!cageEd.session;
  const sketch3dInputActive = modelEditorInput && !cageInputActive;
  const hiddenSkeletonKeySet = useMemo(() => new Set(hiddenSkeletonKeys), [hiddenSkeletonKeys]);
  const validSkeletonSel = useMemo(
    () => skeletonSel.filter(i => { const n = doc.nodes[i]; return n?.kind === 'skeleton' && !n.suppressed; }),
    [skeletonSel, doc.nodes],
  );
  const pickSkeletonRef = useRef<(index: number, additive: boolean) => void>(() => {});
  const onPickSkeletonStable = useCallback((index: number, additive: boolean) => {
    pickSkeletonRef.current(index, additive);
  }, []);
  const skel = useSkeletonEditor(doc, useCallback((next: StudioDoc) => commitRef.current(next), []), useCallback((title: string, hint: string) => setToast({ title, hint, detail: '' }), [setToast]), snapStep, sketch3dInputActive, { hiddenKeys: hiddenSkeletonKeySet, selectedIndices: validSkeletonSel, onPickSkeleton: onPickSkeletonStable });

  const { compareBase, setCompareBase, workingComparison, compareOverlay } = useWorkingVersionComparison(doc, project.view, engine, lanes, revision);
  const editChangeDiff = useEditChangeDiff({
    doc,
    docGeneration,
    engine,
    lanes,
    revision,
    suppressed: Boolean(sketch || drawing || rendering || active || workingComparison),
  });
  const recordEditDiffRef = useRef<(beforeDoc: StudioDoc, afterDoc: StudioDoc, source: EditChangeDiffSource) => void>(() => {});
  recordEditDiffRef.current = editChangeDiff.record;
  const bearingEditor = usePlacedBearingEditor({ doc, instanceSel, editNode, engine, lanes, revision, onNotice: setToast });
  const { instanceEdit, setInstanceEdit, scope: bearingEditScope } = bearingEditor;
  const evaluateVersion = useCallback((input: StudioDoc) => engine.part(input, revision.current++, 'read'), [engine]);
  const requestNativeOpen = useRef<(accept: () => void, focus: HTMLElement | null) => void>(() => {});
  requestNativeOpen.current = (accept, focus) => workspaceModeExit.switchWhenReady(accept, { originFocus: focus });
  useEffect(() => { viewport.current?.setAo(ao); }, [ao]);

  const evalDoc = useMemo(() => (inPlace ? resolveShopRows(doc, inPlace.assembly).doc : doc), [doc, inPlace?.assembly]);
  const variants = useVariants(evalDoc), shownDoc = variants.shown; shownVariant.current = variants.showing;
  const { resetDocumentDraft } = variants;
  const shownDocNow = useRef(shownDoc); shownDocNow.current = shownDoc;
  const followsParts = shownDoc.nodes.some(n => n.kind === 'frame' && !!n.follows && 'part' in n.follows);
  const rootContextKey = useMemo(() => { try { return contentKey(shownDoc); } catch { return shownDoc; } }, [shownDoc]);
  const curvePathKey = useMemo(() => { try { return curvePatternInputKey(shownDoc, marker ?? shownDoc.nodes.length); } catch { return shownDoc; } }, [shownDoc.nodes, shownDoc.direct, marker]);
  const evaluated = useMemo(() => prefixDoc(shownDoc, marker ?? shownDoc.nodes.length), [shownDoc.nodes, shownDoc.parameters, shownDoc.drivenDimensions, shownDoc.frames?.sections, rootContextKey, curvePathKey, followsParts ? shownDoc.instances : null, marker]);

  const noticeSource = notice?.documentSource, placedNotice = noticeSource?.placed;
  const sketchNoticeExpired = notice?.sketchGeneration !== undefined && (!sketch || sketchGeneration.current !== notice.sketchGeneration);
  const noticeExpired = sketchNoticeExpired || (!!noticeSource && (noticeSource.doc !== doc
    || (noticeSource.name !== undefined && noticeSource.name !== fileName)
    || (noticeSource.evaluated !== undefined && noticeSource.evaluated !== evaluated)
    || (!!placedNotice && (placedNotice.view !== shownDoc || placedNotice.workerSession !== workerSession))));
  useEffect(() => { if (noticeExpired) setToast(current => (current === notice ? null : current)); }, [noticeExpired, notice, setToast]);
  useEffect(() => {
    const delay = notice?.autoDismissMs;
    if (!notice || !delay || delay <= 0) return;
    const timer = window.setTimeout(() => {
      setToast(current => (current === notice ? null : current));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [notice, setToast]);
  useEffect(() => {
    if (editNode !== null) {
      setToast(current => (current?.autoDismissMs ? null : current));
    }
  }, [editNode, setToast]);

  const commandDoc = useMemo(() => directCommandDocument(evaluated, shownDoc), [evaluated, shownDoc.direct]);
  const { gpuSection, sectionExactShown, sectionBodies } = useSectionEvaluation({ section, sectionDragFrom, sectionDebug, sectionExact,
    setSectionExact, doc, evaluated, bodies, viewport, engine, revision, lanes });
  const render = useMemo(() => doc.render ?? defaultRender(), [doc.render]);

  const [evalProgress, setEvalProgressState] = useState<CadOperationProgress | null>(null);
  const evalAbortRef = useRef<AbortController | null>(null);
  const pendingAddedBodyRef = useRef<PendingAddedBodyPostApply | null>(null);
  const setEvalProgress = useCallback((next: CadOperationProgress | null) => {
    setEvalProgressState(prev => {
      if (next === null) return prev === null ? prev : null;
      if (prev && prev.stage === next.stage && prev.completed === next.completed && prev.total === next.total && prev.detail === next.detail) return prev;
      return next;
    });
  }, []);
  const clearEvalProgress = useCallback(() => setEvalProgressState(null), []);

  useStudioModelEvaluation({
    model: { doc, evaluated, marker, variantShown: !!variants.showing },
    owner: { docNow, readEvaluated: () => evaluatedRef.current, readBodies: () => bodiesRef.current, shownVariant },
    work: { workOwnership, workCompletion, acceptanceScope, workFinished: bumpWorkCompletionVersion },
    params: { parameterEdit, parameterEditNow, parameterRequest, setParameterEdit },
    worker: { engine, revision, importWorkerRecovery, abortRef: evalAbortRef },
    evidence: { evaluationEvidence, routeAcceptedHandoff, claimBodies },
    install: {
      setBusy, onProgress: setEvalProgress, reportDuration: ms => setLastMs(lastEvalMs.current = ms), rebuildStore, setBodies, setProjectedCurves, setBodiesFor, chatSelection, pendingAddedBodyRef, onFitAddedBody: () => viewport.current?.fit(), onFitAddedBodyIfOffscreen: box => { viewport.current?.fitIfOffscreen?.(box); }, setSelection,
      repeatCommand: () => { const repeat = commandApply.takeRepeat(); if (repeat) setRestart(repeat); },
      clearFailedInspection: () => { setSelection(emptySel); setPick(null); setMeasure(null); setMenu(null); },
      setToast,
    },
  });
  const evaluatedKey = useMemo(() => {
    try { return evaluationKey(evaluated); } catch { return ''; }
  }, [evaluated]);
  const hasReadyHandoff = !variants.showing && marker === null && evaluatedKey !== '' && evaluationEvidence.matchesHandoff(doc, evaluatedKey);
  const fresh = bodiesFor === evaluated || hasReadyHandoff;
  const modelUnavailable = !fresh && !busy;
  const sectionExclusionControls = useSectionExclusion(doc, section, {
    selected: instanceSel, ready: fresh && !busy, onNotice: setToast,
    isCurrent: () => docNow.current === doc && sectionRef.current === section,
  });
  const excludedSectionInstances = sectionExclusionControls.ids;
  useEffect(() => { evaluationEvidence.settle(doc, evaluated, bodiesFor, bodies); }, [doc, evaluated, bodiesFor, bodies]);
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __studioFresh: boolean }).__studioFresh = fresh && !busy; }, [fresh, busy]);
  const namesDoc = fresh || !bodiesFor ? doc : bodiesFor;

  const nativeVertexReady = fresh && !busy && marker === null && !inPlace && !doc.instances?.length &&
    !active && !rendering && !drawing && !section && previewMode === 'none';
  const nativePicks = nativeVertexReady && shownDoc === doc ? selection.vertices : undefined;
  const solidVertex = currentSolidVertexPick(doc, bodies, nativePicks);
  const solidVertexPair = currentSolidMoveVertices(doc, bodies, nativePicks);
  const ctxInstanceBodies = useMemo(
    () => new Map(Array.from(instanceBodies, ([id, entry]) => [id, entry.bodies] as const)),
    [instanceBodies],
  );
  const selectedPlaceInstanceId = singleTop(instanceSel);
  const selectedPlaceInstance = selectedPlaceInstanceId
    ? (() => {
      const inst = doc.instances?.find(item => item.id === selectedPlaceInstanceId && !item.hidden);
      const entry = instanceBodies.get(selectedPlaceInstanceId);
      return inst && entry?.bodies.length ? { id: inst.id, name: inst.name, bodies: entry.bodies } : undefined;
    })()
    : undefined;
  const placedInstanceTargets = (doc.instances ?? [])
    .filter(item => !item.hidden)
    .flatMap(item => {
      const entry = instanceBodies.get(item.id);
      return entry?.bodies.length ? [{ id: item.id, bodies: entry.bodies }] : [];
    });
  const baseCtx: Ctx = { doc: commandDoc, placedPartCount: doc.instances?.length ?? 0, bodies, projectedCurves, selection, instanceSelection: instanceSel, instanceBodies: ctxInstanceBodies, pick: pick ?? undefined, direct: directSel, printers: customPrinters,
    rotateVertex: solidVertex, moveVertices: solidVertexPair, bearingAssembly: { root: doc, owner: 'base' },
    ...(skeletonSel.length ? { skeletonSelection: skeletonSel } : {}),
    ...(selectedPlaceInstance ? { selectedInstance: selectedPlaceInstance } : {}),
    ...(placedInstanceTargets.length ? { placedInstances: placedInstanceTargets } : {}) } as Ctx;
  const activeCutIntent = cutSourceIntent.current;
  const intentFeatureSource = activeCutIntent
    && activeCutIntent.doc === doc
    && activeCutIntent.selection === selection
    && marker === null
    && !inPlace
    && fresh
    && !busy
    ? earlierRectangularCutSource(baseCtx, 'linear-feature-pattern', activeCutIntent.index)
    : undefined;
  const ctx: Ctx = intentFeatureSource
    ? { ...baseCtx, rectangularCutSource: intentFeatureSource }
    : baseCtx;
  const { evaluatedRef, source: evaluatedSource, ownsEvaluatedSource } = useStudioEvaluatedSource(
    { doc, evaluated, workerSession, marker }, { docNow, workOwnership, workerSessionNow, markerNow });
  const interference = useInterferenceCheck(evaluatedSource, ownsEvaluatedSource, engine,
    { ready: fresh && !busy, selection, bodies, setEditNode, setToast });
  const checkInterference = interference.checkSelection;
  discardDirectCandidateRef.current = () => {
    const pending = parameterEditNow.current;
    if (pending?.kind !== 'direct') return;
    parameterRequest.current++; parameterEditNow.current = null;
    evaluationEvidence.restoreAccepted(docNow.current, bodiesRef.current);
    evaluationEvidence.discardUninstalled();
    const run = workOwnership.current.run;
    if (run?.candidate) workOwnership.current = finishWork(workOwnership.current, run.token);
    setParameterEdit(null); setBusy(false);
  };

  const [keepLaterOnRollback, setKeepLaterOnRollback] = useState(true);
  const pushUndo = () => { undoFor.current = { entry: { doc: docNow.current, marker: markerNow.current }, scope: replacement.current?.scope ?? acceptanceScope, base: doc, beforeInput: evaluatedRef.current }; };
  const commit = useCallback((next: StudioDoc, capture = true, whole = false, authored = false) => {
    const prevDoc = doc;
    const syncedNext = syncParametricMadeValues(next);
    const ok = commitStudioModel({
      next: syncedNext, mode: { capture, whole, authored, keepLater: keepLaterOnRollback },
      source: { doc, marker, bodies, evaluated: () => evaluatedRef.current },
      changes: { canChangeDocument, pushUndo, setDoc, setMarker, setDirty, setEditNode, setSelection, setToast,
        retireBodies: () => { setBodies([]); claimBodies.current = true; } },
    });
    // Clear any parallel History/HandleValueBox edit command (`cmd.id === 'edit'`) opened while
    // editing this feature so its orange arrow gizmo never lingers after Apply (#1711).
    if (ok && editNode !== null && activeStore.get()?.cmd.id === 'edit') {
      commandApply.clear();
      setActive(null);
      setPreviewBodies(null);
    }
    // Metadata-only commits (e.g. Design Table row add/rename/edit where geometry nodes, parameters,
    // and instances are unchanged) do not trigger a geometry worker evaluation; settle the work
    // reservation synchronously so an immediate follow-up Apply click is never blocked or merged (#1707).
    if (ok && !whole && next.nodes === prevDoc.nodes && next.parameters === prevDoc.parameters && next.instances === prevDoc.instances) {
      workOwnership.current = settleWorkReservation(workOwnership.current, docNow.current, evaluatedRef.current);
    }
    return ok;
  }, [doc, marker, bodies, editNode, acceptanceScope, keepLaterOnRollback, activeStore, commandApply, setActive, setPreviewBodies]);
  commitRef.current = commit; cageEdRef.current = cageEd;
  const commitFitTables = useFitTableCommit({
    model: { doc, evaluated, workerSession, assembly: inPlace?.assembly },
    current: { doc: docNow, evaluated: evaluatedRef, workerSession: workerSessionNow, workOwnership, openIntent, variant: shownVariant },
    worker: { engine, revision }, opening: project.opening, canChangeDocument, commit, setToast,
  });
  const commitRender = useCallback((next: RenderSettings) => {
    if (!canChangeDocument()) return;
    pushUndo();
    const updatedDoc: StudioDoc = { ...docNow.current, render: next };
    if (!setDoc(updatedDoc)) return;
    // Render-only commits do not trigger a geometry worker evaluation; settle the reservation immediately
    // so rapid back-to-back material + lighting clicks (#633) are never blocked as pending.
    workOwnership.current = settleWorkReservation(workOwnership.current, updatedDoc, evaluatedRef.current);
    setDirty(true);
    // Immediately flush synchronous localStorage recovery on Render edits so crashes/reloads within < 800ms never lose materials/lighting/animation (#1118).
    if (!project.view.part && !inPlaceNow.current && !embedConfig.embed && hasRecoverableContent(updatedDoc)) {
      const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, updatedDoc);
      writeRecovery(fileNameNow.current, updatedDoc, meta);
    }
  }, [doc, marker, acceptanceScope, project.view.part, embedConfig.embed]);
  const commitPrintPreview = useCallback((patch: PrintPreviewPatch) => {
    if (!canChangeDocument()) return;
    try { const next = withPrintPreviewSettings(doc, patch); pushUndo(); if (!setDoc(next)) return; setDirty(true); }
    catch (error) { setToast({ title: studioT(loadStudioLocale(), 'sessionToast.printSettingsUnchanged'), hint: error instanceof Error ? error.message : String(error), detail: '' }); }
  }, [doc, marker, acceptanceScope]);
  const commitInspectionViews = useCallback((nextViews: readonly InspectionView[]): boolean => {
    if (!canChangeDocument()) return false;
    try {
      const next = withInspectionViews(doc, nextViews);
      pushUndo();
      if (!setDoc(next)) return false;
      setDirty(true);
      return true;
    } catch (error) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.inspectionViewsUnchanged'), hint: error instanceof Error ? error.message : String(error), detail: '' });
      return false;
    }
  }, [doc, marker, acceptanceScope]);
  const commitSectionViews = useCallback((nextViews: readonly SectionView[]): boolean => {
    if (!canChangeDocument()) return false;
    try {
      const next = withSectionViews(doc, nextViews);
      pushUndo();
      if (!setDoc(next)) return false;
      setDirty(true);
      return true;
    } catch (error) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sectionViewsUnchanged'), hint: error instanceof Error ? error.message : String(error), detail: '' });
      return false;
    }
  }, [doc, marker, acceptanceScope]);
  const inspectionCameraClaimedGen = useRef(-1);
  const docGenerationNow = useRef(docGeneration);
  docGenerationNow.current = docGeneration;
  const commitPrintDirection = useCallback((direction: Vec3 | undefined) => {
    if (!canChangeDocument()) return;
    const next = { ...doc }; if (direction) next.print = { direction }; else delete next.print;
    pushUndo(); if (!setDoc(next)) return; setDirty(true);
  }, [doc, marker, acceptanceScope]);
  const commitDrawing = useCallback((next: DrawingSettings): boolean => {
    if (!canChangeDocument()) return false;
    pushUndo();
    const updatedDoc: StudioDoc = { ...doc, drawing: next };
    if (!setDoc(updatedDoc)) return false;
    setDirty(true);
    // Flush synchronous recovery on Drawing edits so workspace switches or reloads within < 800ms keep drawing dimensions (#621).
    if (!project.view.part && !inPlaceNow.current && !embedConfig.embed && hasRecoverableContent(updatedDoc)) {
      const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, updatedDoc);
      writeRecovery(fileNameNow.current, updatedDoc, meta);
    }
    return true;
  }, [doc, marker, acceptanceScope, project.view.part, embedConfig.embed]);

  const { stageFeatureCandidate, commitDirect: commitDirectRaw } = useStudioDirectCommit({
    model: { doc, marker, acceptanceScope, bodiesFor, fresh, busy, massReady, workerFailure },
    current: { doc: docNow, evaluated: evaluatedRef, shown: shownDocNow, marker: markerNow, variant: shownVariant,
      inPlace: inPlaceNow, active: activeStore.get, opening: project.opening, ownsEvaluatedSource, referenceProblems: referenceProblems.current },
    work: { ownership: workOwnership, request: parameterRequest, edit: parameterEditNow, setEdit: setParameterEdit, setBusy },
    changes: { canChangeDocument, commit, pushUndo, setDoc, setDirty, setDirectSel, setToast },
  });
  const commitDirect = useCallback((next: Parameters<typeof commitDirectRaw>[0], opts?: Parameters<typeof commitDirectRaw>[1]) => {
    const prevDoc = docNow.current;
    const ok = commitDirectRaw(next, opts);
    if (ok && next) {
      recordEditDiffRef.current(prevDoc, { ...prevDoc, direct: next }, 'gizmo');
    }
    return ok;
  }, [commitDirectRaw]);
  const applyRoundedInsetEdit = createRoundedInsetHistoryEdit({
    doc, index: editNode, canChangeDocument, ready: () => markerNow.current === null && !shownVariant.current && fresh && !busy,
    stage: stageFeatureCandidate, notice: setToast,
  });
  const [directReady, setDirectReady] = useState(() => !!directNow());
  useEffect(() => { if (doc.direct?.objects.length && !directReady) void loadDirect().then(() => setDirectReady(true)); }, [doc.direct, directReady]);
  const D = directReady ? directNow() : null;
  const { commitInstances, commitParts, commitAssembly } = useMemo(() => createStudioAssemblyCommits(doc, {
    canChangeDocument, pushUndo, setDoc, markDirty: () => setDirty(true), selectInstances: setInstanceSel,
  }), [doc, marker, acceptanceScope]);
  const { patternEdit, deleteCut } = createStudioAssemblyFeatureActions(doc, commit, setToast);
  const { meshAssembly, instanceSources, sceneInstanceBodies, renderGeometryReady, placedBusy, beginPlacedOpen, cancelOpenFit } = usePlacedBodyEvaluation({
    model: { doc, shown: shownDoc, current: docNow, currentShown: shownDocNow },
    worker: { client: engine, lanes, revision, session: workerSession, currentSession: workerSessionNow },
    accepted: { bodies: instanceBodies, update: setInstanceBodies },
    draft: cutDraft, rendering, meshDisplay: viewBackend === 'webgpu' && !section && !rendering && !drawing && !cutDraft && !isolatedInstances && !sketch, onNotice: setToast,
  });
  const cutEditor = useAssemblyCutEditor({
    doc, draft: cutDraft, setDraft: setCutDraft, instanceSelection: instanceSel, instanceBodies,
    setInstanceEdit, commit, onNotice: setToast,
  });
  const { open: openCut } = cutEditor;
  const readLinkedFaces = useCallback(async (owner: string, input: StudioDoc) => {
    const result = await engine.part(bearingFaceInput(doc, owner, input), revision.current++, 'read');
    return result.ok ? result.faceTable ?? null : null;
  }, [doc, engine]);
  const assembly = useAssembly({ doc, evaluated, bodies, instanceBodies, setDoc: setDocState, commit: commitAssembly, variantPreview: variants.showing !== null, readFaces: bomHasLinkedHousing(doc) ? readLinkedFaces : undefined, documentKey: docGeneration });
  const poleEditor = useDirectPoleEditor({
    doc, generation: docGeneration, selectedObjects: directSel, tools: D, routePreview: routeVisualDoc,
    enabled: !routePanelOpen && !active && !sketch && !rendering && !drawing && !measure && !assembly.draft,
    currentDocument: () => docNow.current, currentWorker: () => workerSessionNow.current === workerSession,
    commit: commitDirect, onNotice: setToast,
  });
  const directShown = poleEditor.shown;

  const posesInApp = clearanceEnabled || (!!section && !sketch && !gpuSection);
  const robotMotion = useStudioRobotMotion({
    doc, docGeneration, bodies, instanceBodies, instanceSources, fresh, busy, massReady, assembly,
    fileName, posesInApp, engine, lanes, onNotice: setToast,
  });
  const { jointTree, joints, poseStore, jointFk, motion, underlaysShown, workspaceCloud, explodeStore, explode, exploded } = robotMotion;

  const pickInstanceRow = useCallback((id: string, additive = false) => {
    setSelection(prev => sanitizeSelectionForBodies(prev, [])); setDirectSel([]);
    setInstanceSel(previous => pickPlacedPart(
      previous.filter(value => value.includes('/') ? !!resolveOccurrence(doc, value) : doc.instances?.some(i => i.id === value)),
      id, additive,
    ));
    setInstanceEdit(null);
  }, [doc, setDirectSel, setInstanceEdit, setInstanceSel, setSelection]);

  const expandBrowserAncestorsRef = useRef<(path: string) => void>(() => {});
  const { shown: stepsShown, openPanel: openSteps, display: stepsDisp, connections: stepConnections, onUserCameraInteract: onStepCameraInteract, keyboardActions: stepKeyboardActions, panelProps: stepsPanel } = useAssemblyStepReview({
    doc, docGeneration, viewport, explodeStore, commit, onNotice: setToast,
    assembly: { problems: assembly.problems, tables: assembly.tables, tableFor: assembly.tableFor },
    selection: {
      selectedParts: instanceSel,
      bodies,
      selectedBodyIndices: selectedBodies(selection),
      editor: instanceEdit,
      editorPending: bearingEditor.pending,
      pickPart: pickInstanceRow,
      onConvertedInstancesSelected: ids => {
        setSelection(prev => sanitizeSelectionForBodies(prev, []));
        setDirectSel([]);
        setInstanceSel([...ids]);
      },
      revealPart: path => expandBrowserAncestorsRef.current(path),
    },
    source: { docNow, openIntent, workerSessionNow, workerSession, opening: () => project.opening() },
    available: workspace === 'Assemble' && !bomOpen && !libraryOpen && !paramsOpen && !variantsOpen && !rebuildOpen && !rendering && !drawing && !sketch && !active,
  });
  const contactStop = useContactStopController();
  const selectedTopId = singleTop(instanceSel);
  const instanceGizmoSession = useMemo(() => ({}), [docGeneration, workerSession]);
  const instanceGizmoOpen = openIntent.current;
  const { instDrag, instancePreview: dragPreview, coupledTransforms: coupledInstanceTransforms, gizmo: instGizmo, directInstanceDrag } = useInstanceGizmo({
    doc, selectedId: selectedTopId, bodies, instanceBodies, freedom: assembly.freedom, freedomAxes: assembly.freedomAxes, tableFor: assembly.tableFor,
    enabled: !active && !sketch && !rendering && !drawing && !measure && !assembly.draft && !exploded
      && (!selectedTopId || !stepsDisp?.hidden.has(selectedTopId)),
    documentSession: instanceGizmoSession, open: instanceGizmoOpen,
    sourceCurrent: () => docNow.current === doc && openIntent.current === instanceGizmoOpen
      && workerSessionNow.current === workerSession && !project.opening(),
    commit: commitInstances,
    commitAssembly,
    onSelectInstance: id => pickInstanceRow(id, false),
    contactStop,
  });
  const [previewInstances, setPreviewInstances] = useState<readonly PartInstance[] | null>(null);
  const { instancesPlaced, instancePoseMap, assembledInstancePoseMap, cpuInstanceSection, instancesShown } = useScenePoses(doc, sceneInstanceBodies, bodies, jointFk, explode, section, sketch, gpuSection, instDrag, excludedSectionInstances, previewInstances, instanceSources);
  const instancePreview = cpuInstanceSection ? null : dragPreview;
  const stepConnVisuals = useMemo(() => {
    if (!stepsDisp || !stepConnections.length || sketch || section || rendering || drawing) return null;
    return stepConnectionVisuals(stepConnections, doc, bodies, instanceBodies, assembly.tableFor, instancePoseMap);
  }, [stepsDisp, stepConnections, sketch, section, rendering, drawing, doc, bodies, instanceBodies, assembly.tableFor, instancePoseMap]);
  const insertPart = useStudioPartInsertion({
    doc, owner: { docNow, openIntent, workerSessionNow, inPlaceNow }, bodies, instanceBodies, commitInstances, setNotice: setToast,
    clearSelection: () => { setSelection(emptySel); setDirectSel([]); }, fit: () => viewport.current?.fit(),
  });
  const [playbackMetricBindings, setPlaybackMetricBindings] = useState<PlaybackMetricBinding[]>([]);
  const evaluatePlaybackMetricsRef = useRef<() => readonly EvaluatedPlaybackMetric[]>(() => []);
  const evaluateRenderPlaybackMetrics = useCallback(() => evaluatePlaybackMetricsRef.current(), []);
  const assemblyTimeline = useMemo(
    () => readAssemblyTimelineFromDoc(doc) ?? createDefaultAssemblyTimeline(render.animation.duration),
    [doc, render.animation.duration],
  );
  const commitAssemblyTimeline = useCallback((next: AnimationTimeline) => {
    commit(writeAssemblyTimelineToDoc(docNow.current, next));
  }, [commit, docNow]);
  const assemblyTimelineCameraBaseRef = useRef<RenderCamera | null>(null);
  const applyAssemblyTimelineSample = useCallback((sample: AssemblyTimelineSample) => {
    if (sample.hasExplodeTrack) {
      explodeStore.set(sample.explodeFactor);
    }
    const mateEntries = Object.entries(sample.mateValues);
    if (mateEntries.length > 0) {
      const prev = poseStore.get();
      const nextPose: Record<string, number> = { ...prev };
      for (const [k, v] of mateEntries) nextPose[k] = v;
      poseStore.set(nextPose);
    }
    if (sample.cameraPose && viewport.current) {
      if (!assemblyTimelineCameraBaseRef.current) {
        assemblyTimelineCameraBaseRef.current = viewport.current.getCamera();
      }
      viewport.current.setCamera(
        applyCameraPoseToRenderCamera(assemblyTimelineCameraBaseRef.current, sample.cameraPose),
      );
    } else if (!sample.cameraPose) {
      assemblyTimelineCameraBaseRef.current = null;
    }
    if (sample.sectionOffset !== null) {
      const targetOffset = sample.sectionOffset;
      setSection(prev => {
        if (!prev || prev.planes.length === 0) {
          return axisSection({ axis: 'z', at: targetOffset, keep: 'negative' });
        }
        const [first, ...rest] = prev.planes;
        return {
          ...prev,
          planes: [{ ...first, offset: targetOffset }, ...rest],
        };
      });
    }
  }, [explodeStore, poseStore, setSection, viewport]);
  const {
    play,
    animatedAt,
    videoBusy,
    recordVideo,
    exportRenderVideo,
    exportImage,
    timeScale: renderTimeScale,
    setTimeScale: setRenderTimeScale,
    includeTimeScaleOverlay: includeRenderTimeScaleOverlay,
    setIncludeTimeScaleOverlay: setIncludeRenderTimeScaleOverlay,
  } = useRenderPlayback({
    render,
    rendering,
    state: { time, setTime, playing, setPlaying, turnFrom },
    viewport,
    fileName,
    onNotice: setToast,
    evaluateMetrics: evaluateRenderPlaybackMetrics,
    assemblyTimeline,
    onAssemblyTimelineSample: applyAssemblyTimelineSample,
  });
  const renderShots = useRenderShots({ docGeneration, rendering, render, viewport, fileName, setFov, onNotice: setToast });
  const { rememberOpener, restoreOpener, holeCloseFocus } = useStudioCommandEntry(openIntent, activeStore.get, restoreEditorFocusAfterClose);

  const [smartEdgeMode, setSmartEdgeMode] = useState<SmartEdgePrimaryMode>('fillet');
  const [smartFaceMode, setSmartFaceMode] = useState<SmartFacePrimaryMode>('extrude');
  const [pendingSketchPlanePick, setPendingSketchPlanePick] = useState(false);
  const smartAutoCommitRef = useRef<{
    cmdId: string;
    valueKey: string;
    value: number;
    initialValue: number;
    allowWallClamp?: boolean;
  } | null>(null);

  const clearSweepDraftRef = useRef<() => void>(() => {});
  const cancel = useCallback(() => {
    smartAutoCommitRef.current = null;
    pendingAfterSketchCommandRef.current = null;
    setPendingSketchPlanePick(false);
    clearSweepDraftRef.current();
    const running = activeStore.get();
    const command = running?.cmd;
    if (running?.independentExtrude) commandApply.clear();
    restoreOpener(running);
    if (command) setToast(current => (current?.inputPick ? null : current));
    discardDirectCandidateRef.current(); discardRouteRef.current(); setActive(null); setPreviewBodies(null); setPreviewNodes(null); setPreviewProjectedCurves(null); setPreviewInstances(null); setSketch(null);
    if (command?.id === 'lip-groove') {
      setToast(current => (current?.title ? null : current));
    }
    setSelection(prev => sanitizeSelectionForBodies(prev, bodiesRef.current));
  }, [activeStore, bodiesRef, commandApply, restoreOpener, setActive, setPreviewBodies, setPreviewInstances, setPreviewNodes, setPreviewProjectedCurves, setSelection, setSketch, setToast]);
  const openRoute = () => { cancel(); poleEditor.clear(); routeEditor.open(directSel); };
  useEffect(() => routeEditor.cancelIfChanged(doc), [doc]);
  useEffect(() => () => routeEditor.dispose(), []);

  const bearingRootCurrent = active?.cmd.id !== 'bearing' || active.ctx.bearingAssembly?.root === doc;
  const joinViewAvailable = fresh && !busy && !workerFailure && !project.opening() && marker === null
    && shownDoc === doc && !inPlace && !isolatedInstances && !section && !rendering && !drawing
    && !exploded && !stepsDisp && previewMode === 'none';
  const joinView = useMemo(() => (joinViewAvailable ? {} : null), [joinViewAvailable, doc, evaluated, bodies, workerSession]);
  const joinViewNow = useRef(joinView); joinViewNow.current = joinView;
  const commandPreview = useCommandPreview({
    command: { activeStore, bearingRootCurrent },
    worker: { engine, nextRevision: () => revision.current++, currentBearingDoc: () => bearingEditScope.current.doc, wholeMs: () => lastEvalMs.current },
    result: { setPreviewBodies, setPreviewNodes, setDragOverlay, setPreviewInstances, setPreviewProjectedCurves, previewFor },
  });
  const { handleDrag, lastTyped } = commandPreview;
  const activeJoinView = active?.independentExtrude ? joinView : undefined;
  const activeJoinSource = active?.independentExtrude ? doc : undefined;
  useEffect(() => commandPreview.watch(), [active?.cmd, engine, bearingRootCurrent, activeStore, activeJoinView, activeJoinSource]);

  const commitApply = useCallback((id: string, next: StudioDoc) => {
    const prevDoc = docNow.current;
    // Detect Place on Face targeting a mate-constrained assembly instance so it never silently snaps back (#1625).
    if (id === 'place-on-face' && prevDoc.mates?.length && prevDoc.instances?.length && next.instances?.length) {
      const movedConstrained = next.instances.find((inst, idx) => {
        const prev = prevDoc.instances?.[idx];
        if (!prev || prev.id !== inst.id) return false;
        const moved = prev.position.some((v, k) => Math.abs(v - inst.position[k]!) > 1e-6)
          || prev.rotation.some((v, k) => Math.abs(v - inst.rotation[k]!) > 1e-6);
        if (!moved) return false;
        return (prevDoc.mates ?? []).some(m => m.b.part.split('/')[0] === inst.id || (inst.grounded && m.a.part.split('/')[0] === inst.id));
      });
      if (movedConstrained) {
        const blockingMates = (prevDoc.mates ?? [])
          .filter(m => m.b.part.split('/')[0] === movedConstrained.id)
          .map(m => m.kind)
          .join(', ');
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'mate.placeOnFaceConstrainedTitle'),
          hint: studioT(locale, 'mate.placeOnFaceConstrainedHint', {
            part: movedConstrained.name,
            mates: blockingMates || 'mate',
          }),
          detail: '',
        });
      }
    }
    const movedDoc = id === 'move' || id === 'align' || id === 'distribute' || id === 'center-between-faces' || id === 'snap-move'
      ? moveRenderAppearance(doc, next)
      : next;
    const finalDoc = ensureSheetMetalDefaultMaterial(movedDoc, id, material);
    const ok = commit(finalDoc);
    if (ok) {
      recordEditDiffRef.current(prevDoc, finalDoc, 'gizmo');
      if (id === 'sheet-flange') {
        setSelection(emptySel);
      }
      if (id.startsWith('sheet-') && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('barocss:switch-design-domain', { detail: { domain: 'sheet' } }));
      }
    }
    return ok;
  }, [commit, doc, material, setSelection, setToast]);

  return {
    commit, bearingRootCurrent, commandDoc, evaluated, evaluatedRef, fresh, commitApply, stageFeatureCandidate, commandPreview, setPreviewInstances, holeCloseFocus, pendingAddedBodyRef, jointTree, ctx, validSkeletonSel, modelUnavailable, nativeVertexReady, variants, sharpEdgeAngle, setPendingSketchPlanePick, cancel, setPickFilter, cageEdRef, skel, interference, openSteps, setMeasure, assembly, stepsShown, stepsPanel, choosePreview, openCut, checkInterference, measureNativeReady, pickFilterRef, shownDoc, snapStep, rememberOpener, joinViewNow, ownsEvaluatedSource, shownDocNow, solidVertex, measure, solidVertexPair, setInstanceEdit, printing, printEnabled, camEnabled, commitDirect, section, bearingEditScope, cageEd, instDrag, exploded, sectionRef, explodeStore, pendingSketchPlanePick, meshCirclePick, sectionFacePickRef, setSection, setSectionFacePick, activeRef, hiddenSkeletonKeySet, pickSkeletonRef, evalAbortRef, clearEvalProgress, noticeExpired, resetDocumentDraft, resetDocumentSection, clearPinnedFaces, setCompareBase, sectionLive, sectionExact, sectionExactShown, excludedSectionInstances, instanceSources, requestNativeOpen, setBrowserOpen, beginPlacedOpen, inspectionCameraClaimedGen, docGenerationNow, lanes, D, workingComparison, compareOverlay, stepsDisp, directShown, viewAnalysis, animatedAt, commitInspectionViews, pushUndo, customPrinters, cageInputActive, sketch3dInputActive, addCustomPrinter, stepKeyboardActions, pinnedFaces, setMeasurementFocus, cancelSectionFacePick, editChangeDiff, sectionBodies, gpuSection, instancesPlaced, dragSection, renderGeometryReady, commitSectionViews, sectionState, jointFk, stepConnVisuals, directReady, sectionFacePick, handleDrag, contactStop, measurementSession, pickFilter, material, smartEdgeMode, smartFaceMode, smartAutoCommitRef, coupledInstanceTransforms, evaluateVersion, meshAssembly, commitInstances, instancesShown, cpuInstanceSection, poseStore, joints, motion, browserOpen, measurementFocus, placedBusy, underlaysShown, poleEditor, instancePreview, instancePoseMap, assembledInstancePoseMap, clearanceEnabled, namesDoc, instanceEdit, sectionDragFrom, expandBrowserAncestorsRef, recordEditDiffRef, evaluatePlaybackMetricsRef, playbackMetricBindings, clearSweepDraftRef, lastTyped, quickstartHiddenOnStartup, rebuildStore, toggleBrowser, cancelOpenFit, onStepCameraInteract, keepLaterOnRollback, setKeepLaterOnRollback, theme, setTheme, cyclePickFilter, dragSelectMode, setDragSelectMode, setSharpEdgeAngle, cycleSnapStep, setMaterial, commitRender, commitPrintPreview, commitPrintDirection, commitDrawing, commitFitTables, commitParts, commitAssembly, applyRoundedInsetEdit, setSmartEdgeMode, setSmartFaceMode, compareBase, evalProgress, sceneInstanceBodies, bearingEditor, cutEditor, deleteCut, patternEdit, insertPart, pickInstanceRow, instGizmo, directInstanceDrag, robotMotion, workspaceCloud, render, renderShots, play, videoBusy, recordVideo, exportRenderVideo, exportImage, renderTimeScale, setRenderTimeScale, includeRenderTimeScaleOverlay, setIncludeRenderTimeScaleOverlay, assemblyTimeline, commitAssemblyTimeline, setPlaybackMetricBindings, openRoute, sectionExclusionControls, showDeveloperLabs, setShowDeveloperLabs, setQuickstartHiddenOnStartup,
  };
}

export type StudioEvaluationAndCommits = ReturnType<typeof useStudioEvaluationAndCommits>;
