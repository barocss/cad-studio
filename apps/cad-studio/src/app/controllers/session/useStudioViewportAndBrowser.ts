import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { coilHistoryEditCommand, isParametricCoilNode } from '../../coilHistoryEdit';
import { isParametricRevolvePrimitiveNode, revolvePrimitiveHistoryEditCommand } from '../../torusHistoryEdit';
import { createPatternHistoryEditCommand } from '../../mcadAxisUnconstrainedCommands';
import { editCommand, fastenerHistoryEdit, DRAFT_EDIT, isExtrudeToFace, isReferencePlaneEdit, refOf, selectedBodies, bodyName } from '@barocss/cad-model/app';
import {
  createHollowHistoryEditCommand,
  withBandSurfaceEditCommand,
  withCylindricalWrapEditHandles,
  withExtendSurfaceEditHandles,
  withFitMeshSectionEditHandles,
  withNetworkSurfaceEditHandles,
  withOffsetPlaneEditHandles,
  withOffsetSurfaceEditHandles,
  withRuledSurfaceEditHandles,
  withSurfaceEmbossEditHandles,
  withSurfaceExtrudeEditHandles,
  withSurfacePatchEditHandles,
  withTextReliefEditHandles,
  withTrimSurfaceEditCommand,
} from '../../../viewport/gizmos/historyEditGizmo';
import { detectHollowDrainHole } from '../../../features/mesh/meshConversionAndHollowGuards';
import { shouldAutoFitLoadedDocument } from '../../projectOpenFit';
import { shouldAllowOpenSketchForCommand } from '../../../sketch/openPathSweepBridge';
import { planHiddenTargetRestore } from '../../hiddenTargetRestore';
import { createMirrorHistoryEditCommand, isMirrorHistoryNode } from '../../mirrorHistoryEditEnhance';
import { resolveSheetCornerReliefSnappedCtx } from '../../directFaceRevolve';
import type { HiddenCursorCandidateInstance, HiddenCursorHit } from '../../../viewport/hiddenUnderCursor';
import type { SelectOtherCandidate } from '../../../viewport/selectOther';
import { isEarlierFeaturePatternSource, type StudioDoc } from '@barocss/cad-model/doc';
import { type ParameterReader, type ParameterUsageReport, evaluateDrivenDimensionsFromBodies, type ParameterUsage, type BodyResult } from '@barocss/cad-model/engine';
import { resolveSketchDims } from '@barocss/cad-model/sketch';
import { hostsOf, viewportInstanceSelection } from '../../../assembly/nestedSelection';
import { createInsetSourceReview } from '../../../sketch/insetSourceReview';
import { createValueStore } from '../../../state/valueStore';
import { sanitizeSelectionForBodies } from '../../tabSwitchSafety';
import { HISTORY_LEFT_RAIL } from '../../../ui/useBottomRow';
import { useFeatureHistoryLayout } from '../../../ui/useFeatureHistoryLayout';
import { sceneSelection } from '../../../viewport/sceneSelection';
import { buildUserJointMetricValues, evaluatePlaybackMetrics, type PlaybackMetricSourceCatalog } from '../../../viewport/playbackMetricOverlay';
import { useSceneDisplayMode } from '../../../viewport/useSceneDisplayMode';
import { useViewportHoleRegions } from '../../../viewport/useViewportHoleRegions';
import { useClearancePreview, useManufacturingPreviews, usePmiPreview } from '../../../viewport/useWorkspacePreviews';
import { snapshotInstanceIsolation } from '../../../viewport/Viewport';
import { shownSelection as litSelection } from '../../assemblySteps';
import { sameMeshes } from '../../bodyResults';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { BROWSER_PLACEMENT, emptySel } from '../../studioConstants';
import { createStudioParameterActions } from '../../studioParameterActions';
import { useBrowserActions } from '../../useBrowserActions';
import { useDirectCurveCurvature } from '../../useDirectCurveCurvature';
import { useNativeEdgeInspection } from '../../useNativeEdgeInspection';
import { restoreMultiRegionSelectionForNode } from '../../commandFirstProfile';
import { resolvePreviewModeForWorkspace, shouldAutoExpandDockForInspect, shouldAutoExpandDockForWorkspace, type StudioWorkspace } from '../../workspaceIa';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';
import type { StudioSketchAndGestures } from './useStudioSketchAndGestures';
import type { StudioPickingAndDocuments } from './useStudioPickingAndDocuments';
import type { StudioWorkspaceAndExport } from './useStudioWorkspaceAndExport';
import type { StudioPrintAndKeyboard } from './useStudioPrintAndKeyboard';
import type { StudioSimulationAndHandles } from './useStudioSimulationAndHandles';

export interface StudioViewportAndBrowserParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly sketchAndGestures: StudioSketchAndGestures;
  readonly pickingAndDocuments: StudioPickingAndDocuments;
  readonly workspaceAndExport: StudioWorkspaceAndExport;
  readonly printAndKeyboard: StudioPrintAndKeyboard;
  readonly simulationAndHandles: StudioSimulationAndHandles;
}

/**
 * Auto-fit, model selection, edge inspection, clearance/print/PMI previews, display mode, isolation & peek-hidden restoration, Select Other picking, dock auto-expand, feature editor, browser & parameter actions.
 */
export function useStudioViewportAndBrowser({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments, workspaceAndExport, printAndKeyboard, simulationAndHandles }: StudioViewportAndBrowserParams) {
  const {
    docGeneration, bodies, doc, busy, sketch, rendering, drawing, previewMode, viewport, active, inPlace, bodyDrag, instanceSel, instanceBodies, setSkeletonSel, selection, editNode, routeEditor, routePanelOpen, routeVisualDoc, routeViewDoc, routePhase, routeMove, marker, workerSession, workerFailure, halvesShownRef, directSel, isolatedInstances, engine, openIntent, previewBodies, clearanceNear, camOptions, setCamOptions, fileName, pmiEnabled, setInstanceSel, setDirectSel, setSelection, setAnalysis, setMapKind, setMouldSpread, setPreviewMode, isolatedBodyKeys, setIsolatedInstances, setIsolatedBodyKeys, peekHiddenActive, docNow, setToast, setPeekHiddenActive, setPick, bodiesRef, layout, workspace, midpointSketch, insetRelink, bomOpen, libraryOpen, paramsOpen, projectionRequest, cancelNativeReview, setBomOpen, setLibraryOpen, setParamsOpen, setRebuildOpen, setVariantsOpen, setMarker, setChat, setActive, setWorkspace, manufactureTab, setEditNode, setPreviewBodies, setRestart, workspaceModeExit, cutSourceIntent, renaming, parameterEdit, cutDraft, askDiscard, palette, cutListView, activeStore, shownVariant, workerSessionNow, workOwnership, footprintState, revision, canChangeDocument, massReady, acceptanceScope, parameterRequest, setParameterEdit, evaluationEvidence, setExpanded, setPalette, setPendingSketchLaunch,
  } = core;
  const {
    project, refProblems,
  } = lifecycle;
  const {
    fresh, placedBusy, inspectionCameraClaimedGen, docGenerationNow, modelUnavailable, section, measure, assembly, cageEd, skel, compareOverlay, stepsDisp, cageInputActive, stepConnVisuals, pickFilter, D, underlaysShown, evaluated, shownDoc, workingComparison, printEnabled, camEnabled, shownDocNow, ownsEvaluatedSource, poleEditor, instanceSources, viewAnalysis, directShown, instancePreview, assembledInstancePoseMap, instDrag, instancesPlaced, clearanceEnabled, printing, commitInstances, namesDoc, interference, browserOpen, setBrowserOpen, instanceEdit, variants, sectionDragFrom, evaluatedRef, expandBrowserAncestorsRef, ctx, commit, recordEditDiffRef, jointTree, evaluatePlaybackMetricsRef, playbackMetricBindings, poseStore,
  } = evalAndCommits;
  const {
    readFeatureTransitionDraft, dragCmd, autoFinishSketchForLaunchRef,
  } = tnpAndCommands;
  const {
    sketchSession,
  } = sketchAndGestures;
  const {
    ghost, onPick, selectOtherHover, picking, heldDraftFace, shellFaceEditor, finishEdgePick, proposalOverlay, setSelectOther, setSelectOtherHover, viewBodiesRef, pendingInputPickIdRef, pickProfile, cascade, flatPatternOpen, freeSketches,
  } = pickingAndDocuments;
  const {
    historyPreviewBodies, mateFaces, shownPreviewBodies, stepAsk, stlAsk,
  } = workspaceAndExport;
  const {
    viewActionsRef,
  } = printAndKeyboard;
  const {
    viewportInstances, viewBodies, drawnBodies, animatedOffsets, viewportInstanceSel, feaMapActive, setFeaProbePoint, bridge, viewportSelection, liveMeasurement, placedProposal, rowHoverStore, viewportDirect, scalarMaps, mouldShown, dragTransforms, shownBodies, refShown, sectionClip, hasInstances, setMapHover, setSimulationOverlayEnabled, hiddenBodies, docGhostBodies, instanceLooks, dockHidden, dockDocked, measurementReadouts,
  } = simulationAndHandles;

  const prevDocGenForAutoFitRef = useRef(docGeneration);
  const pendingAutoFitGenRef = useRef<number | null>(null);
  if (prevDocGenForAutoFitRef.current !== docGeneration) {
    prevDocGenForAutoFitRef.current = docGeneration;
    pendingAutoFitGenRef.current = docGeneration;
  }
  useEffect(() => {
    const hasGeometry = bodies.length > 0
      || viewportInstances.length > 0
      || doc.nodes.some(node => node.kind === 'sketch' || node.kind === 'driven-sketch' || node.kind === 'skeleton');
    if (pendingAutoFitGenRef.current === docGeneration && fresh && !busy && !placedBusy && !hasGeometry) {
      pendingAutoFitGenRef.current = null;
      return;
    }
    if (!shouldAutoFitLoadedDocument({
      pendingGeneration: pendingAutoFitGenRef.current,
      currentGeneration: docGeneration,
      fresh,
      busy,
      placedBusy,
      hasGeometry,
      cameraClaimedByInspection: inspectionCameraClaimedGen.current === docGeneration,
      suppressedByMode: !!sketch || rendering || drawing || previewMode === 'print' || previewMode === 'cnc',
    })) {
      return;
    }
    const targetGen = docGeneration;
    const raf = window.requestAnimationFrame(() => {
      if (pendingAutoFitGenRef.current !== targetGen || docGenerationNow.current !== targetGen) return;
      pendingAutoFitGenRef.current = null;
      if (inspectionCameraClaimedGen.current === targetGen) return;
      viewport.current?.fit();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [docGeneration, fresh, busy, placedBusy, bodies, viewportInstances, doc, sketch, rendering, drawing, previewMode, viewport]);

  const meshBoxCrossing = !modelUnavailable && viewBodies === drawnBodies && viewportInstances.length === 0 && previewMode === 'none'
    && !active && !sketch && !drawing && !section && !measure && !inPlace && !assembly.draft
    && !cageEd.session && !skel.session && !ghost && !compareOverlay && !bodyDrag && !animatedOffsets?.size;
  const steppedSelection = useMemo<string[]>(() => {
    if (!stepsDisp) return viewportInstanceSel;
    const filtered = litSelection(instanceSel, stepsDisp.hidden, stepsDisp.hiddenNested);
    const own = viewportInstanceSelection(filtered, host => instanceBodies.get(host));
    const lit = stepsDisp.highlight.length
      ? viewportInstanceSelection(stepsDisp.highlight, host => instanceBodies.get(host))
      : [];
    return lit.length ? [...new Set([...own, ...lit])] : [...own];
  }, [stepsDisp, instanceSel, viewportInstanceSel, instanceBodies]);
  const routeModelPick = useCallback<typeof onPick>((hit, additive) => {
    if (hit === null && !additive) setSkeletonSel([]);
    if (feaMapActive && hit?.point) {
      setFeaProbePoint([hit.point[0], hit.point[1], hit.point[2]]);
    }
    const autoAdditiveFaceFillet = Boolean(
      !additive
      && active?.fillet?.type === 'face'
      && hit?.face
      && active.ctx.selection.faces.length === 1
      && !active.ctx.selection.faces.some(f => f.body === hit.face!.body && f.face === hit.face!.face),
    );
    bridge.rememberPick(hit, additive || autoAdditiveFaceFillet);
    onPick(hit, additive || autoAdditiveFaceFillet);
  }, [setSkeletonSel, feaMapActive, bridge, onPick, active]);
  const cornerReliefMatchedSelection = useMemo(() => {
    const base = viewportSelection.selection;
    if (!active || active.cmd.id !== 'sheet-corner-relief' || active.ctx.selection.edges.length !== 1) return base;
    const snappedCtx = resolveSheetCornerReliefSnappedCtx(active.ctx);
    const snappedRef = snappedCtx.selection.edges[0];
    if (!snappedRef) return base;
    const sourceEdge = snappedCtx.bodies[snappedRef.body]?.mesh.edges[snappedRef.edge];
    if (!sourceEdge) return { ...base, edges: [snappedRef] };
    const displayedBody = shownBodies[snappedRef.body] ?? bodies[snappedRef.body];
    if (!displayedBody) return { ...base, edges: [snappedRef] };
    const dist = (p: readonly [number, number, number], q: readonly [number, number, number]) =>
      Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    let bestIdx = -1;
    let bestErr = Infinity;
    for (let i = 0; i < displayedBody.mesh.edges.length; i++) {
      const cand = displayedBody.mesh.edges[i];
      if (!cand) continue;
      const dDirect = dist(cand.a, sourceEdge.a) + dist(cand.b, sourceEdge.b);
      const dFlip = dist(cand.a, sourceEdge.b) + dist(cand.b, sourceEdge.a);
      const err = Math.min(dDirect, dFlip);
      if (err < bestErr) {
        bestErr = err;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0 && bestErr <= 0.25) {
      return { ...base, edges: [{ body: snappedRef.body, edge: bestIdx }] };
    }
    return { ...base, edges: [] };
  }, [active, viewportSelection.selection, shownBodies, bodies]);
  const modelSelection = useMemo(() => sceneSelection({
    display: {
      selection: cageInputActive ? emptySel : cornerReliefMatchedSelection,
      pickedVertices: modelUnavailable || historyPreviewBodies ? undefined : selection.vertices,
      hoverBody: null,
      instanceSelection: assembly.draft ? assembly.highlight.instances : steppedSelection,
      instanceFaces: mateFaces ? assembly.highlight.instanceFaces : stepConnVisuals?.instanceFaces.length ? stepConnVisuals.instanceFaces : liveMeasurement.instanceFaces,
      selectOtherPreview: shownPreviewBodies || modelUnavailable ? null : selectOtherHover,
    },
    actions: { ...picking, onPick: routeModelPick },
    historyPreview: !!historyPreviewBodies,
    draftFace: !heldDraftFace.view ? null : heldDraftFace.view.kind === 'ready' ? { kind: 'ready' } : { kind: 'picking', pick: heldDraftFace.pick },
    shellFace: shellFaceEditor.current ? shellFaceEditor.pick : undefined,
    finishEdge: finishEdgePick, proposedInstances: placedProposal,
    filter: assembly.draft ? 'face' : pickFilter, command: { active: !!active, edgeFillet: active?.fillet?.type === 'edge', chamfer: active?.cmd.id === 'chamfer', facePick: active?.cmd.id === 'draft' || active?.cmd.id === DRAFT_EDIT || active?.fillet?.type === 'face' || active?.fillet?.type === 'full-round' || (active ? (isReferencePlaneEdit(active.cmd.id, active.values) || isExtrudeToFace(active.cmd.id, active.values)) : false) },
    bandRailsAvailable: !section && !measure && !assembly.draft, meshBoxCrossing,
  }), [
    cageInputActive, viewportSelection.selection, modelUnavailable, historyPreviewBodies, selection.vertices,
    assembly.draft, assembly.highlight.instances, assembly.highlight.instanceFaces, steppedSelection,
    mateFaces, stepConnVisuals, liveMeasurement.instanceFaces, shownPreviewBodies, selectOtherHover,
    picking, routeModelPick, heldDraftFace.view, heldDraftFace.pick, shellFaceEditor.current, shellFaceEditor.pick,
    finishEdgePick, placedProposal, pickFilter, active, section, measure, meshBoxCrossing,
  ]);
  const hoverBodyStore = shownPreviewBodies ? null : rowHoverStore;

  const regions = useViewportHoleRegions({ active, editNode, nodes: doc.nodes, bodies, selectedBodies: selection.bodies, rendering, drawing, sketch });
  const routeGizmo = routeEditor.makeGizmo();
  const routeGuideUnderlays = useMemo(() => routeEditor.makeGuides(D, underlaysShown), [routePanelOpen, routeVisualDoc, routeViewDoc, routePhase, routeMove, doc, D, underlaysShown, busy, fresh, marker, active, sketch, rendering, drawing, measure, assembly.draft, cageEd.session, skel.session, ghost]);
  const viewportUnderlays = useMemo(() => (routeGuideUnderlays.length ? [...underlaysShown, ...routeGuideUnderlays] : underlaysShown), [underlaysShown, routeGuideUnderlays]);
  const selBodies = useMemo(() => selectedBodies(selection).map(i => bodies[i]).filter(Boolean), [selection, bodies]);

  const edgeInspection = useNativeEdgeInspection({
    source: { doc, evaluated, docGeneration, workerSession, bodies, selection },
    enabled: fresh && !busy && shownDoc === doc && marker === null && !workerFailure
      && !drawing && !rendering && !section && !inPlace && !active && !bodyDrag && !ghost && !workingComparison
      && !routePanelOpen && !halvesShownRef.current && viewBodies === drawnBodies && sameMeshes(drawnBodies, bodies),
    overlaysEnabled: !printEnabled && !camEnabled && !measure && !directSel.length && !instanceSel.length && !isolatedInstances && !stepsDisp?.opaque
      && !assembly.draft && !sketch && !cageEd.session && !skel.session && !inPlace && editNode === null,
    engine, openIntent, shownDocNow, ownsEvaluatedSource,
  });
  const directCurveId = poleEditor.objectId;
  const directCurveVisible = !!directCurveId && !workerFailure && !printEnabled && !camEnabled &&
    !drawing && !rendering && !section && !inPlace && !active && !ghost && !workingComparison &&
    !routePanelOpen && !routeVisualDoc && !measure && !instanceSel.length && !isolatedInstances && !stepsDisp?.opaque &&
    !assembly.draft && !sketch && !cageEd.session && !skel.session && marker === null && shownDoc === doc && !poleEditor.dragging &&
    viewportDirect.some(item => item.id === directCurveId && item.kind === 'curve');
  const directCurvature = useDirectCurveCurvature(docGeneration, directCurveId, directCurveVisible, doc.direct, D?.measureDirectCurveCurvature);

  const { clearanceReason, clearanceDisplay, clearanceLabels, clearanceDoc, clearanceMotions, clearanceStampedResult } = useClearancePreview({
    model: { doc, bodies, marker, fresh, instanceBodies, instanceSources }, editing: { rendering, drawing, sketch, active, previewBodies, ghost, assembly, cageEd, skel },
    display: { viewAnalysis, scalarMaps, mouldShown, directShown, section, instancePreview },
    pose: { instancePoseMap: assembledInstancePoseMap, instDrag, dragTransforms, animatedOffsets, shownBodies, instancesPlaced }, settings: { clearanceEnabled, clearanceNear, isolatedInstances },
  });
  const { printOptions, printReason, printWarnings, printScopeHint, printState, printDisplay, camReason, camState, camDisplay, patchCam } = useManufacturingPreviews({
    model: { doc, bodies, fresh, refShown }, editing: { rendering, drawing, sketch, active, previewBodies, ghost, assembly, cageEd, skel, bodyDrag },
    display: { viewAnalysis, scalarMaps, mouldShown, directShown, section }, print: { printEnabled, printing }, cam: { camEnabled, camOptions, setCamOptions },
  });
  const { pmiReason, pmiActive, pmiDoc, pmiSheet, setPmiSheet, pmiItems, pmiSelected, pickAnnotation } = usePmiPreview({
    model: { doc, evaluated, bodies, engine, fileName, generation: docGeneration },
    editing: { rendering, drawing, sketch, active, cageEd, skel }, settings: { printEnabled, camEnabled, pmiEnabled },
    selection: { setInstanceSel, setDirectSel, setSelection },
  });
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __studioCam: () => unknown }).__studioCam = () => ({ reason: camReason, stage: camState.stage, error: camState.error, display: camDisplay }); }, [camReason, camState.stage, camState.error, camDisplay]);

  const viewDisplay = useSceneDisplayMode({
    draggingInstance: !!instancePreview, assemblyEdit: !!assembly.draft, outsideModel: rendering || drawing,
    analysisOverlay: !!(viewAnalysis || scalarMaps?.length || mouldShown),
    directOverlay: !!(viewportDirect.length || (ghost && proposalOverlay)),
    editorActive: !!(sketch || cageInputActive || skel.tool || active || regions.length),
    sectionClipped: !!sectionClip, hasInstances,
  });
  const clearAnalysisOverlayForDisplayMode = useCallback(() => {
    setAnalysis(null);
    setMapKind(null);
    setMapHover(null);
    setMouldSpread(0);
    setSimulationOverlayEnabled(false);
    setPreviewMode(current => (current === 'analysis' ? 'none' : current));
  }, [setAnalysis, setMapKind, setMapHover, setMouldSpread, setPreviewMode]);
  const { displayScopeReason, effectiveDisplayMode } = viewDisplay.controls;
  const isolationSelection = snapshotInstanceIsolation(hostsOf(instanceSel), instancesPlaced);
  const isolationBodySelection = useMemo(() => {
    if (displayScopeReason) return undefined;
    const keys = [...new Set(
      selectedBodies(selection)
        .filter(i => shownBodies[i] && !hiddenBodies.has(i) && !docGhostBodies.has(i))
        .map(i => shownBodies[i].key),
    )];
    return keys.length ? keys : undefined;
  }, [displayScopeReason, selection, shownBodies, hiddenBodies, docGhostBodies]);
  const isolationReason = displayScopeReason ? 'Isolate selection is available with ordinary solids in Model view.'
    : !isolationSelection && !isolationBodySelection ? 'Select a visible body or placed instance to isolate.' : undefined;

  const toggleIsolateSelection = useCallback(() => {
    if (isolatedInstances?.length || isolatedBodyKeys?.length) {
      setIsolatedInstances(undefined);
      setIsolatedBodyKeys(undefined);
      return;
    }
    if (displayScopeReason || (!isolationSelection?.length && !isolationBodySelection?.length)) return;
    setIsolatedInstances(isolationSelection);
    setIsolatedBodyKeys(isolationBodySelection);
  }, [isolatedInstances, isolatedBodyKeys, displayScopeReason, isolationSelection, isolationBodySelection, setIsolatedInstances, setIsolatedBodyKeys]);

  const lastHiddenInstBodiesRef = useRef(new Map<string, BodyResult[]>());
  useEffect(() => {
    for (const [id, entry] of instanceBodies) {
      if (entry.bodies.length) lastHiddenInstBodiesRef.current.set(id, entry.bodies);
    }
  }, [instanceBodies]);

  const hiddenCursorInstances = useMemo<HiddenCursorCandidateInstance[]>(() => {
    const out: HiddenCursorCandidateInstance[] = [];
    for (const inst of doc.instances ?? []) {
      const effectiveLooks = instanceLooks.get(inst.id);
      const anyRawLookHiddenOrGhost = Object.values(inst.looks ?? {}).some(l => l.hidden || l.ghost);
      const anyEffectiveLookHiddenOrGhost = effectiveLooks
        ? Array.from(effectiveLooks.values()).some(l => l.hidden || l.ghost)
        : false;
      if (!inst.hidden && !inst.ghost && !anyRawLookHiddenOrGhost && !anyEffectiveLookHiddenOrGhost) continue;
      const candidateBodies = instanceBodies.get(inst.id)?.bodies ?? lastHiddenInstBodiesRef.current.get(inst.id);
      if (!candidateBodies?.length) continue;
      out.push({
        id: inst.id,
        name: inst.name,
        bodies: candidateBodies,
        looks: effectiveLooks,
        hidden: inst.hidden,
        ghost: inst.ghost,
      });
    }
    return out;
  }, [doc.instances, instanceBodies, instanceLooks]);

  const peekHitStore = useMemo(() => createValueStore<HiddenCursorHit | null>(null), []);
  const setPeekHit = peekHitStore.set;
  useEffect(() => { setPeekHit(null); }, [doc, marker, setPeekHit]);
  useEffect(() => { if (!peekHiddenActive) setPeekHit(null); }, [peekHiddenActive, setPeekHit]);

  const restoreHiddenTarget = useCallback((hit: HiddenCursorHit) => {
    const current = docNow.current;
    const candidateInstanceBodies = hit.kind === 'instance-body'
      ? (instanceBodies.get(hit.instanceId)?.bodies ?? lastHiddenInstBodiesRef.current.get(hit.instanceId))
      : undefined;
    const plan = planHiddenTargetRestore({
      doc: current,
      hit,
      shownBodies,
      candidateInstanceBodies,
    });
    if (plan.kind === 'unavailable') {
      setToast({ title: plan.title, hint: plan.hint, detail: '' });
      setPeekHit(null);
      return;
    }
    if (plan.kind === 'body') {
      if (sketchSession.commitBodyVisibility(plan.doc)) {
        setToast({ title: plan.title, hint: plan.hint, detail: '' });
      }
      setPeekHit(null);
      return;
    }
    if (commitInstances(plan.doc.instances ?? [])) {
      setToast({ title: plan.title, hint: plan.hint, detail: '' });
    }
    setPeekHit(null);
  }, [docNow, shownBodies, instanceBodies, sketchSession, commitInstances, setToast, setPeekHit]);

  const restoreHiddenUnderCursor = useCallback(() => {
    const hit = viewport.current?.findHiddenUnderCursor() ?? null;
    if (!hit) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sessionToast.noHiddenUnderCursorTitle'), hint: studioT(locale, 'sessionToast.noHiddenUnderCursorHint'), detail: '' });
      return;
    }
    restoreHiddenTarget(hit);
  }, [restoreHiddenTarget, setToast]);

  const togglePeekHidden = useCallback(() => {
    setPeekHiddenActive(prev => {
      const next = !prev;
      setPeekHit(next ? (viewport.current?.findHiddenUnderCursor() ?? null) : null);
      return next;
    });
  }, [setPeekHiddenActive]);

  const keyboardPeekHeldRef = useRef(false);
  const peekFromKeyboard = useCallback((on: boolean) => {
    if (on) {
      keyboardPeekHeldRef.current = true;
      setPeekHiddenActive(true);
      setPeekHit(viewport.current?.findHiddenUnderCursor() ?? null);
    } else if (keyboardPeekHeldRef.current) {
      keyboardPeekHeldRef.current = false;
      setPeekHiddenActive(false);
      setPeekHit(null);
    }
  }, [setPeekHiddenActive]);

  viewActionsRef.current = { restoreHiddenUnderCursor, peekFromKeyboard, togglePeekHidden, toggleIsolateSelection };

  const bodyNames = useMemo(
    () => (cageInputActive ? cageEd.shown(shownBodies) : viewBodies).map(b => bodyName(namesDoc, b)),
    [cageInputActive, cageEd, shownBodies, viewBodies, namesDoc],
  );

  const pickSelectOtherCandidate = useCallback((candidate: SelectOtherCandidate, additive: boolean) => {
    setSelectOther(null);
    setSelectOtherHover(null);
    if (candidate.hidden && candidate.bodyIndex !== undefined && candidate.bodyKey) {
      restoreHiddenTarget(
        candidate.kind === 'instance-face' && candidate.instanceId
          ? {
              kind: 'instance-body',
              instanceId: candidate.instanceId,
              bodyIndex: candidate.bodyIndex,
              bodyKey: candidate.bodyKey,
              state: 'hidden',
              distance: candidate.depth,
              point: candidate.worldPoint,
              name: candidate.instanceName,
            }
          : {
              kind: 'body',
              bodyIndex: candidate.bodyIndex,
              bodyKey: candidate.bodyKey,
              state: 'hidden',
              distance: candidate.depth,
              point: candidate.worldPoint,
            },
      );
    }
    if (candidate.kind === 'body' && candidate.bodyIndex !== undefined) {
      setDirectSel([]);
      setInstanceSel([]);
      setPick(candidate.worldPoint);
      setSelection(prev => {
        const bi = candidate.bodyIndex!;
        if (!additive) return { faces: [], edges: [], bodies: [bi] };
        const list = selectedBodies(prev);
        return { faces: [], edges: [], bodies: list.includes(bi) ? list.filter(x => x !== bi) : [...list, bi] };
      });
      return;
    }
    if (candidate.kind === 'face' && candidate.bodyIndex !== undefined && candidate.faceIndex !== undefined) {
      const body = viewBodiesRef.current[candidate.bodyIndex] ?? bodiesRef.current[candidate.bodyIndex];
      if (candidate.hidden) {
        setDirectSel([]);
        setInstanceSel([]);
        setPick(candidate.worldPoint);
        setSelection(prev => {
          const hit = { body: candidate.bodyIndex!, face: candidate.faceIndex! };
          if (!additive) return { faces: [hit], edges: [], bodies: [] };
          const has = prev.faces.some(f => f.body === hit.body && f.face === hit.face);
          return { ...emptySel, faces: has ? prev.faces.filter(f => f.body !== hit.body || f.face !== hit.face) : [...prev.faces, hit], edges: prev.edges };
        });
      } else {
        onPick({ face: { body: candidate.bodyIndex, face: candidate.faceIndex }, edge: null, faceMesh: body?.mesh, point: candidate.worldPoint }, additive);
      }
      return;
    }
    if (candidate.kind === 'edge' && candidate.bodyIndex !== undefined && candidate.edgeIndex !== undefined) {
      const body = viewBodiesRef.current[candidate.bodyIndex] ?? bodiesRef.current[candidate.bodyIndex];
      if (candidate.hidden) {
        setDirectSel([]);
        setInstanceSel([]);
        setPick(candidate.worldPoint);
        setSelection(prev => {
          const hit = { body: candidate.bodyIndex!, edge: candidate.edgeIndex! };
          if (!additive) return { faces: [], edges: [hit], bodies: [] };
          const has = prev.edges.some(e => e.body === hit.body && e.edge === hit.edge);
          return { ...emptySel, faces: prev.faces, edges: has ? prev.edges.filter(e => e.body !== hit.body || e.edge !== hit.edge) : [...prev.edges, hit] };
        });
      } else {
        onPick({ face: null, edge: { body: candidate.bodyIndex, edge: candidate.edgeIndex }, edgeMesh: body?.mesh, point: candidate.worldPoint }, additive);
      }
      return;
    }
    if (candidate.kind === 'vertex' && candidate.bodyIndex !== undefined && candidate.vertexAt) {
      onPick({ face: null, edge: null, vertex: { body: candidate.bodyIndex, at: candidate.vertexAt }, point: candidate.worldPoint }, additive);
      return;
    }
    if (candidate.kind === 'instance-face' && candidate.instanceId && candidate.bodyIndex !== undefined && candidate.faceIndex !== undefined) {
      const inst = viewportInstances.find(it => it.id === candidate.instanceId) ?? hiddenCursorInstances.find(it => it.id === candidate.instanceId);
      onPick({
        face: null,
        edge: null,
        point: candidate.worldPoint,
        instance: candidate.instanceId,
        instanceFace: { body: candidate.bodyIndex, face: candidate.faceIndex },
        instanceMesh: inst?.bodies[candidate.bodyIndex]?.mesh,
      }, additive);
    }
  }, [bodiesRef, hiddenCursorInstances, onPick, restoreHiddenTarget, setDirectSel, setInstanceSel, setPick, setSelection, viewBodiesRef, viewportInstances]);

  const browserPlacement = BROWSER_PLACEMENT;
  const dockEdge = dockHidden || dockDocked ? 0 : (layout.dockSheet ? layout.dockWidth : 0);
  const historyLeft = HISTORY_LEFT_RAIL;
  const historyLayout = useFeatureHistoryLayout({
    nodes: doc.nodes, marker, sketching: !!sketch, commandActive: !!active, rendering: rendering || drawing,
    hidden: workspace === 'Assemble' || workspace === 'Draw',
    left: historyLeft, strip: dockEdge,
  });
  const midpointReview = midpointSketch.currentReview();
  const insetReview = insetRelink.currentReview();
  useEffect(() => {
    if (!(bomOpen || libraryOpen || paramsOpen || routePanelOpen || stepAsk || midpointReview || insetReview)) return;
    if (!dockDocked) layout.setDockSheet(true);
    else if (layout.dockCollapsed) layout.setDockCollapsed(false);
  }, [dockDocked, bomOpen, libraryOpen, paramsOpen, routePanelOpen, stepAsk, midpointReview, insetReview, layout.setDockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const prevWorkspaceForDockRef = useRef<StudioWorkspace>(workspace);
  const dockBeforeDedicatedWorkspaceRef = useRef<{ collapsed: boolean; sheet: boolean } | null>(null);
  useEffect(() => {
    const prev = prevWorkspaceForDockRef.current;
    prevWorkspaceForDockRef.current = workspace;
    if (prev === workspace) return;
    const prevIsDedicated = prev === 'Render' || prev === 'Manufacture' || prev === 'Simulate';
    const nextIsDedicated = shouldAutoExpandDockForWorkspace(prev, workspace);
    if (nextIsDedicated) {
      if (!prevIsDedicated) {
        dockBeforeDedicatedWorkspaceRef.current = {
          collapsed: layout.dockCollapsed,
          sheet: layout.dockSheet,
        };
      }
      if (!dockDocked) layout.setDockSheet(true);
      else if (layout.dockCollapsed) layout.setDockCollapsed(false);
      return;
    }
    if (prevIsDedicated && (workspace === 'Design' || workspace === 'Assemble') && dockBeforeDedicatedWorkspaceRef.current) {
      const saved = dockBeforeDedicatedWorkspaceRef.current;
      dockBeforeDedicatedWorkspaceRef.current = null;
      if (!dockDocked) layout.setDockSheet(saved.sheet);
      else layout.setDockCollapsed(saved.collapsed);
    }
  }, [workspace, dockDocked, layout.setDockSheet, layout.dockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const inspectActive = measure !== null || interference.result !== null;
  const prevInspectForDockRef = useRef<boolean>(inspectActive);
  useEffect(() => {
    const prev = prevInspectForDockRef.current;
    prevInspectForDockRef.current = inspectActive;
    if (!shouldAutoExpandDockForInspect(prev, inspectActive)) return;
    if (!dockDocked) layout.setDockSheet(true);
    else if (layout.dockCollapsed) layout.setDockCollapsed(false);
  }, [inspectActive, dockDocked, layout.setDockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const cageActive = cageEd.session !== null;
  const prevCageForDockRef = useRef<boolean>(cageActive);
  useEffect(() => {
    const prev = prevCageForDockRef.current;
    prevCageForDockRef.current = cageActive;
    if (!shouldAutoExpandDockForInspect(prev, cageActive)) return;
    if (!dockDocked) layout.setDockSheet(true);
    else if (layout.dockCollapsed) layout.setDockCollapsed(false);
  }, [cageActive, dockDocked, layout.setDockSheet, layout.dockCollapsed, layout.setDockCollapsed]);

  const openFeatureEditor = useCallback((index: number) => {
    // Unified feature-edit preparation shared by Left Tree click, right-click Context Menu "Edit",
    // and Dependency Inspector (#511, #551): clears conflicting overlays/panels, ensures Design workspace,
    // selects the owning body if none is selected, and opens HistoryFeatureEditor in the right dock.
    projectionRequest.current++;
    cancelNativeReview();
    core.setSelectedOriginPlane(null);
    setInstanceSel([]);
    setDirectSel([]);
    assembly.cancel();
    setBomOpen(false);
    setLibraryOpen(false);
    setParamsOpen(false);
    setRebuildOpen(false);
    setVariantsOpen(false);
    setMarker(null);
    setChat(false);
    setActive(null);
    if (workspace !== 'Design') {
      setWorkspace('Design');
      setPreviewMode(current => resolvePreviewModeForWorkspace(current, 'Design', manufactureTab));
    }
    const directOwnerIdx = bodiesRef.current.findIndex(b => refOf(b).node === index);
    const ownerBodyIdx = directOwnerIdx >= 0
      ? directOwnerIdx
      : bodiesRef.current.findIndex(b => {
          const ref = refOf(b);
          return ref.side === 'solid' && isEarlierFeaturePatternSource({ node: index, side: 'solid' }, ref, docNow.current.nodes);
        });
    const targetNode = docNow.current.nodes[index];
    if (isParametricCoilNode(targetNode)) {
      const coilCmd = coilHistoryEditCommand(index, docNow.current.nodes);
      if (coilCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(coilCmd);
        return;
      }
    }
    if (isParametricRevolvePrimitiveNode(targetNode)) {
      const primitiveCmd = revolvePrimitiveHistoryEditCommand(index, docNow.current.nodes);
      if (primitiveCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(primitiveCmd);
        return;
      }
    }
    if (
      targetNode?.kind === 'linear-pattern'
      || targetNode?.kind === 'circular-pattern'
      || (targetNode?.kind === 'union' && targetNode.made?.command === 'linear-pattern')
    ) {
      const patternCmd = createPatternHistoryEditCommand(index, docNow.current);
      if (patternCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(patternCmd);
        return;
      }
    }
    if (detectHollowDrainHole(docNow.current.nodes, index)) {
      const hollowCmd = createHollowHistoryEditCommand(index, docNow.current);
      if (hollowCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(hollowCmd);
        return;
      }
    }
    if (
      targetNode?.kind === 'surface-emboss'
      || targetNode?.kind === 'offset-plane'
      || targetNode?.kind === 'offset-surface'
      || targetNode?.kind === 'extend-surface'
      || targetNode?.kind === 'fit-mesh-section'
      || targetNode?.kind === 'surface-extrude'
      || targetNode?.kind === 'trim-surface'
      || targetNode?.kind === 'band-surface'
      || targetNode?.kind === 'blend-surface'
      || targetNode?.kind === 'network-surface'
      || targetNode?.kind === 'ruled-surface'
      || targetNode?.kind === 'surface-patch'
      || targetNode?.kind === 'text'
      || targetNode?.kind === 'text-relief'
      || targetNode?.kind === 'cylindrical-wrap'
      || targetNode?.kind === 'project-curve'
    ) {
      const rawCmd = editCommand(index, docNow.current.nodes, docNow.current);
      if (rawCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        const wrapped = targetNode.kind === 'surface-emboss'
          ? withSurfaceEmbossEditHandles(rawCmd, index, docNow.current.nodes)
          : targetNode.kind === 'offset-plane'
            ? withOffsetPlaneEditHandles(rawCmd, index, docNow.current.nodes)
            : targetNode.kind === 'offset-surface'
              ? withOffsetSurfaceEditHandles(rawCmd, index, docNow.current.nodes)
              : targetNode.kind === 'extend-surface'
                ? withExtendSurfaceEditHandles(rawCmd, index, docNow.current.nodes)
                : targetNode.kind === 'fit-mesh-section'
                ? withFitMeshSectionEditHandles(rawCmd, index, docNow.current.nodes)
                : targetNode.kind === 'surface-extrude'
                  ? withSurfaceExtrudeEditHandles(rawCmd, index, docNow.current.nodes)
                  : targetNode.kind === 'trim-surface'
                    ? withTrimSurfaceEditCommand(rawCmd, index, docNow.current.nodes)
                    : targetNode.kind === 'band-surface'
                      ? withBandSurfaceEditCommand(rawCmd, index, docNow.current.nodes)
                      : targetNode.kind === 'network-surface'
                        ? withNetworkSurfaceEditHandles(rawCmd, index, docNow.current.nodes)
                        : targetNode.kind === 'ruled-surface'
                          ? withRuledSurfaceEditHandles(rawCmd, index, docNow.current.nodes)
                          : targetNode.kind === 'surface-patch'
                            ? withSurfacePatchEditHandles(rawCmd, index, docNow.current.nodes)
                            : targetNode.kind === 'text-relief'
                              ? withTextReliefEditHandles(rawCmd, index, docNow.current.nodes)
                              : targetNode.kind === 'cylindrical-wrap'
                                ? withCylindricalWrapEditHandles(rawCmd, index, docNow.current.nodes)
                                : rawCmd;
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(wrapped);
        return;
      }
    }
    if (isMirrorHistoryNode(docNow.current, index)) {
      const mirrorCmd = createMirrorHistoryEditCommand(docNow.current, index);
      if (mirrorCmd) {
        setMarker(null);
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDocked) layout.setDockSheet(true);
        setRestart(mirrorCmd);
        return;
      }
    }
    // Launch saved Fastener re-edit directly (skipping the 2-step `Edit Fastener` wrapper)
    // so the 3D placement gizmo mounts immediately on re-edit (#1774).
    const fastenerEdit = fastenerHistoryEdit(index, docNow.current.nodes, docNow.current);
    if (fastenerEdit?.command) {
      setMarker(null);
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      if (layout.dockCollapsed) layout.setDockCollapsed(false);
      if (!dockDocked) layout.setDockSheet(true);
      setRestart(fastenerEdit.command);
      return;
    }
    const restoredRegions = restoreMultiRegionSelectionForNode(targetNode, ownerBodyIdx);
    if (restoredRegions) {
      setSelection(restoredRegions);
    } else if (ownerBodyIdx >= 0) {
      setSelection(sel => (sel.bodies.length > 0 ? { ...sel, sketches: targetNode?.kind === 'sketch' ? sel.sketches : [] } : { faces: [], edges: [], bodies: [ownerBodyIdx] }));
    } else if (targetNode?.kind !== 'sketch') {
      setSelection(sel => ((sel.sketches?.length ?? 0) > 0 ? { ...sel, sketches: [] } : sel));
    }
    if (layout.dockCollapsed) layout.setDockCollapsed(false);
    if (!dockDocked) layout.setDockSheet(true);
    setEditNode(index);
    if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-history-feature-editor="${index}"]`);
        el?.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
      });
    }
  }, [assembly, bodiesRef, cancelNativeReview, dockDocked, layout, manufactureTab, setActive, setBomOpen, setDirectSel, setEditNode, setInstanceSel, setLibraryOpen, setParamsOpen, setPreviewMode, setRebuildOpen, setSelection, setVariantsOpen, setWorkspace, workspace]);

  const bodyRevealOpenIntent = openIntent.current;
  const browserActions = useBrowserActions({
    model: { doc, evaluated, bodies, generation: docGeneration, workerSession, openIntent: bodyRevealOpenIntent },
    instances: { entries: instanceBodies, sources: instanceSources },
    selection: {
      model: selection,
      instances: instanceSel,
      direct: directSel,
      selectBodies: indices => { setDirectSel([]); setInstanceSel([]); setSelection({ faces: [], edges: [], bodies: indices }); },
      pendingInputPickIdRef,
      onPickProfile: pickProfile,
    },
    browser: { open: browserOpen, setOpen: setBrowserOpen },
    history: {
      switchWhenReady: workspaceModeExit.switchWhenReady,
      readFeatureDraft: readFeatureTransitionDraft,
      cutIntent: cutSourceIntent,
      select: setSelection,
      openEditor: openFeatureEditor,
    },
    conditions: {
      currentModel: fresh && !busy && !workerFailure && shownDoc === doc && marker === null,
      editing: !!(active || sketch || editNode !== null || instanceEdit || renaming || parameterEdit || assembly.draft || cutDraft),
      editingRevealOnly: !!(cageEd.session || skel.session),
      limitedModelView: !!(inPlace || section || measure || previewMode !== 'none' || pmiEnabled || routePanelOpen || stepsDisp || ghost || workingComparison),
      limitedRevealView: !!(rendering || drawing || printEnabled || camEnabled || isolatedInstances),
      limitedIsolationView: !!displayScopeReason, showingVariant: !!variants.showing,
      dragging: !!(bodyDrag || instDrag || poleEditor.dragging || sectionDragFrom || dragCmd.current),
      dialogPending: () => !!(project.opening() || workspaceModeExit.pending || askDiscard || palette || cascade || flatPatternOpen || cutListView || stepAsk || stlAsk),
    },
    isolation: {
      ids: isolatedInstances, setIds: setIsolatedInstances, hasActiveMode: () => !!(activeStore.get() || shownVariant.current),
      onInputBlocked: () => {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'sessionToast.isolationUnchangedTitle'), hint: studioT(locale, 'sessionToast.isolationUnchangedHint'), detail: '' });
      },
    },
    isCurrent: () => docNow.current === doc && evaluatedRef.current === evaluated && openIntent.current === bodyRevealOpenIntent &&
      workerSessionNow.current === workerSession && !project.opening() && !dragCmd.current,
  });
  expandBrowserAncestorsRef.current = browserActions.reveal.openAncestors;

  const insetSource = createInsetSourceReview({
    model: { doc, evaluated, ctx, editNode },
    owner: { doc: docNow, evaluated: evaluatedRef, open: openIntent, worker: workerSessionNow, work: workOwnership, footprint: footprintState, commandRunning: () => !!activeStore.get() },
    preview: { engine, nextRevision: () => revision.current++, start: insetRelink.start, cancelNativeReview },
    changes: { canChangeDocument, commit: next => commit(next, false, false, true), onNotice: setToast, focusHistory: historyLayout.focusStep },
  });
  const parameterActions = createStudioParameterActions({
    model: { doc, evaluated, bodies, fresh, massReady, hasReferenceProblems: refProblems.length > 0 },
    owner: { scope: acceptanceScope, document: () => docNow.current, work: () => workOwnership.current, showingVariant: () => !!shownVariant.current },
    edit: { current: parameterEdit, nextRequest: () => ++parameterRequest.current, stage: setParameterEdit },
    evidence: evaluationEvidence, canChangeDocument, commit: next => { const prevDoc = docNow.current; const ok = commit(next, false); if (ok) recordEditDiffRef.current(prevDoc, next, 'parameter'); }, notice: setToast,
  });
  const drivenState = useMemo(() => evaluateDrivenDimensionsFromBodies(doc, bodies, resolveSketchDims), [doc, bodies]);
  const effectiveParameters = useMemo(() => Object.keys(drivenState.values).length ? { ...doc.parameters, ...drivenState.values } : doc.parameters, [doc.parameters, drivenState.values]);
  const playbackMetricMeasurements = useMemo(() => {
    const out: Record<string, number> = {};
    for (const item of measurementReadouts.pinnedMeasureDimensions) {
      if (Number.isFinite(item.valueMm)) {
        out[item.id] = item.valueMm;
      }
    }
    return out;
  }, [measurementReadouts.pinnedMeasureDimensions]);
  const playbackMetricSources = useMemo<PlaybackMetricSourceCatalog>(() => ({
    parameters: Object.keys(effectiveParameters).map(name => ({
      name,
      label: name,
      unit: 'mm',
    })),
    joints: (jointTree?.joints ?? [])
      .filter(j => j.type !== 'fixed')
      .map(j => ({
        jointId: j.key,
        label: j.key,
        unit: j.type === 'prismatic' ? 'mm' : '°',
        min: j.limit?.lower !== undefined ? (j.type === 'prismatic' ? j.limit.lower : j.limit.lower * (180 / Math.PI)) : undefined,
        max: j.limit?.upper !== undefined ? (j.type === 'prismatic' ? j.limit.upper : j.limit.upper * (180 / Math.PI)) : undefined,
      })),
    measurements: measurementReadouts.pinnedMeasureDimensions.map(m => ({
      measurementId: m.id,
      label: m.label || m.id,
      unit: 'mm',
    })),
  }), [effectiveParameters, jointTree, measurementReadouts.pinnedMeasureDimensions]);
  evaluatePlaybackMetricsRef.current = () =>
    evaluatePlaybackMetrics(playbackMetricBindings, {
      parameters: effectiveParameters,
      jointValues: buildUserJointMetricValues(jointTree, poseStore.get()),
      measurements: playbackMetricMeasurements,
    });
  const [highlightedUsage, setHighlightedUsage] = useState<{ parameter: string; nodeIndex: number } | null>(null);
  const [highlightedReaders, setHighlightedReaders] = useState<{
    parameter: string;
    nodeIndices: readonly number[];
    instanceIds: readonly string[];
    bodyKeys: readonly string[];
  } | null>(null);
  const submitDriven = useCallback((next: Pick<StudioDoc, 'drivenDimensions' | 'nodes'>) => {
    if (!canChangeDocument()) return;
    const nextDoc: StudioDoc = { ...doc, nodes: next.nodes };
    if (next.drivenDimensions && Object.keys(next.drivenDimensions).length) nextDoc.drivenDimensions = next.drivenDimensions;
    else delete nextDoc.drivenDimensions;
    commit(nextDoc, false);
  }, [doc, canChangeDocument, commit]);
  const selectParameterUsage = useCallback((usage: ParameterUsage | ParameterReader, parameterName: string) => {
    const readerNodeIndex = usage.nodeIndex;
    const bodyKeys = 'affectedBodyKeys' in usage && usage.affectedBodyKeys?.length
      ? usage.affectedBodyKeys
      : (usage.bodyKey ? [usage.bodyKey] : []);
    const bodyIndices = bodyKeys
      .map(key => bodies.findIndex(b => b.key === key))
      .filter(i => i >= 0);
    const instIds = 'affectedInstanceIds' in usage && usage.affectedInstanceIds?.length
      ? usage.affectedInstanceIds
      : ('instanceId' in usage && usage.instanceId ? [usage.instanceId] : []);

    setHighlightedUsage(readerNodeIndex !== undefined ? { parameter: parameterName, nodeIndex: readerNodeIndex } : null);
    setHighlightedReaders({
      parameter: parameterName,
      nodeIndices: readerNodeIndex !== undefined ? [readerNodeIndex] : [],
      instanceIds: instIds,
      bodyKeys,
    });
    if (bodyKeys.length) {
      setExpanded(prev => [...new Set([...prev, ...bodyKeys])]);
    }
    const isFreeSketch = readerNodeIndex !== undefined
      && (doc.nodes[readerNodeIndex]?.kind === 'sketch' || doc.nodes[readerNodeIndex]?.kind === 'driven-sketch')
      && !bodyIndices.length;

    if (bodyIndices.length || isFreeSketch) {
      setDirectSel([]);
      setInstanceSel([...instIds]);
      setSelection({
        ...emptySel,
        bodies: bodyIndices,
        ...(isFreeSketch && readerNodeIndex !== undefined ? { sketches: [readerNodeIndex] } : {}),
      });
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.paramUsedByTitle', { param: parameterName, label: usage.label }),
        hint: studioT(locale, usage.fields.length > 1 ? 'sessionToast.paramFieldsMany' : 'sessionToast.paramFieldsOne', { fields: usage.fields.join(', ') }),
        detail: '',
      });
      return;
    }
    if (instIds.length) {
      setDirectSel([]);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setInstanceSel([...instIds]);
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.paramUsedByTitle', { param: parameterName, label: usage.label }),
        hint: studioT(locale, usage.fields.length > 1 ? 'sessionToast.paramFieldsMany' : 'sessionToast.paramFieldsOne', { fields: usage.fields.join(', ') }),
        detail: '',
      });
      return;
    }
    if (readerNodeIndex !== undefined) {
      setEditNode(readerNodeIndex);
    } else {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.paramUsedByTitle', { param: parameterName, label: usage.label }),
        hint: studioT(locale, usage.fields.length > 1 ? 'sessionToast.paramFieldsMany' : 'sessionToast.paramFieldsOne', { fields: usage.fields.join(', ') }),
        detail: '',
      });
    }
  }, [bodies, doc.nodes, setDirectSel, setEditNode, setExpanded, setInstanceSel, setSelection, setToast]);
  const selectAllParameterUsages = useCallback((report: ParameterUsageReport) => {
    const bodyIndices = report.affectedBodyKeys
      .map(key => bodies.findIndex(b => b.key === key))
      .filter(i => i >= 0);
    const freeSketchIndices = report.affectedSketchIndices.filter(idx => freeSketches.includes(idx));
    setHighlightedUsage(report.affectedNodeIndices.length ? { parameter: report.parameter, nodeIndex: report.affectedNodeIndices[0] } : null);
    setHighlightedReaders({
      parameter: report.parameter,
      nodeIndices: report.affectedNodeIndices,
      instanceIds: report.affectedInstanceIds,
      bodyKeys: report.affectedBodyKeys,
    });
    if (report.affectedBodyKeys.length) {
      setExpanded(prev => [...new Set([...prev, ...report.affectedBodyKeys])]);
    }
    setDirectSel([]);
    setInstanceSel([...report.affectedInstanceIds]);
    setSelection({
      ...emptySel,
      bodies: bodyIndices,
      sketches: freeSketchIndices,
    });
    const summaryParts = [
      bodyIndices.length ? `${bodyIndices.length} bod${bodyIndices.length === 1 ? 'y' : 'ies'}` : '',
      freeSketchIndices.length ? `${freeSketchIndices.length} sketch${freeSketchIndices.length === 1 ? '' : 'es'}` : '',
      report.affectedInstanceIds.length ? `${report.affectedInstanceIds.length} instance${report.affectedInstanceIds.length === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, report.all.length === 1 ? 'sessionToast.paramReadersOne' : 'sessionToast.paramReadersMany', { param: report.parameter, count: report.all.length }),
      hint: summaryParts.join(', ') || studioT(locale, report.affectedNodeIndices.length === 1 ? 'sessionToast.featuresHighlightedOne' : 'sessionToast.featuresHighlightedMany', { count: report.affectedNodeIndices.length }),
      detail: '',
    });
  }, [bodies, freeSketches, setDirectSel, setExpanded, setInstanceSel, setSelection, setToast]);

  autoFinishSketchForLaunchRef.current = (cmd, initial) => {
    if (!sketch) return false;
    if (cmd.id === 'sketch' || cmd.action === 'sketch' || cmd.id === 'sketch3d' || cmd.id === 'sketch-at-midpoint' || cmd.id === 'project-to-sketch') {
      return false;
    }
    setPalette(false);
    sketchSession.finishSketch({
      allowOpen: shouldAllowOpenSketchForCommand(cmd.id),
      ...(cmd.id === 'extrude' || cmd.id === 'revolve' ? { filterToSelectedRegions: true } : {}),
      onFinished: outcome => {
        setPendingSketchLaunch({
          cmd,
          initial,
          empty: outcome.empty,
          expectedDoc: outcome.nextDoc,
          sketchIndex: outcome.sketchIndex,
        });
      },
    });
    return true;
  };

  return {
    effectiveDisplayMode, printWarnings, parameterActions, hoverBodyStore, printReason, camReason, effectiveParameters, selBodies, isolationBodySelection, peekHitStore, setPeekHit, hiddenCursorInstances, restoreHiddenTarget, restoreHiddenUnderCursor, togglePeekHidden, toggleIsolateSelection, pickSelectOtherCandidate, bodyNames, openFeatureEditor, historyLayout, drivenState, highlightedUsage, highlightedReaders, selectParameterUsage, selectAllParameterUsages, submitDriven, playbackMetricMeasurements, playbackMetricSources, routeGizmo, directCurveVisible, directCurvature, viewportUnderlays, edgeInspection, insetSource, insetReview, midpointReview, viewDisplay, clearAnalysisOverlayForDisplayMode, displayScopeReason, isolationSelection, isolationReason, modelSelection, regions, clearanceReason, clearanceDisplay, clearanceLabels, clearanceDoc, clearanceMotions, clearanceStampedResult, printOptions, printScopeHint, printState, printDisplay, camState, camDisplay, patchCam, pmiReason, pmiActive, pmiDoc, pmiSheet, setPmiSheet, pmiItems, pmiSelected, pickAnnotation, browserPlacement, browserActions, dockEdge, historyLeft,
  };
}

export type StudioViewportAndBrowser = ReturnType<typeof useStudioViewportAndBrowser>;
