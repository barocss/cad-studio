import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { patchCommandFromConstructionPlane, type ConstructionPlaneVisual } from '../../../viewport/constructionPlanes';
import { prepareSketchLaunch } from '../../../sketch/sketchLaunch';
import { type Command, type Selection, resolveFaceSourceFeature } from '@barocss/cad-model/app';
import type { SelectOtherCandidate } from '../../../viewport/selectOther';
import type { SelectOtherMenuState } from '../../../ui/SelectOtherMenu';
import { blobStats, evictBlobs, prefixDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { patternDeleteRefusal } from '@barocss/cad-model/assembly';
import { firstProblem, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import { checkPartDelete } from '@barocss/cad-model/frames/skeleton';
import { resolveShopRows } from '@barocss/cad-model/engine/shopRows';
import { retiresTaskRunReview } from '../../../chat/taskRunOffer';
import { useStudioDocumentFiles } from '../../../files/useStudioDocumentFiles';
import { listSkeletonItems, skeletonBoundsOf } from '../../../skeleton/skeletonBounds';
import { heldDraftFacePreviewClear, heldDraftFaceWorkCurrent } from '../../../state/heldDraftFaceSession';
import { useDocumentHistoryActions } from '../../../state/useDocumentHistoryActions';
import { useFeatureHistory } from '../../../state/useFeatureHistory';
import { useFilletEndpointDisplay } from '../../../state/useFilletEndpointDisplay';
import { useHeldDraftFace } from '../../../state/useHeldDraftFace';
import { useModelChecks } from '../../../state/useModelChecks';
import { useProposalPreview } from '../../../state/useProposalPreview';
import { useSpecificationActions } from '../../../state/useSpecificationActions';
import { useStudioWorkerRecovery } from '../../../state/useStudioWorkerRecovery';
import { workEditRefusal, type WorkHistory } from '../../../state/workOwnership';
import { sanitizeSelectionForBodies } from '../../tabSwitchSafety';
import type { SectionPick } from '../../../viewport/useSectionSelection';
import { useStudioSectionVertex } from '../../../viewport/useStudioSectionViewport';
import { useViewportPicking } from '../../../viewport/useViewportPicking';
import { createCommandReferencePicking } from '../../commandReferencePicking';
import type { Active } from '../../commandState';
import { createDocumentReplacement } from '../../documentReplacement';
import { openAccepted } from '../../editInPlace';
import { editInPlaceActions } from '../../editInPlaceActions';
import type { PlacedMeasureSource } from '../../measureTargets';
import { hasRecoverableContent, writeRecovery } from '../../recovery';
import { sectionSketchAction } from '../../sectionSketch';
import { swapCombineTargetAndTool } from '../../combineCommand';
import type { PlaneKind } from '@barocss/cad-model/sketch';
import { emptySel } from '../../studioConstants';
import { createStudioFilletPicking } from '../../studioFilletPicking';
import { useHistoryReferenceActions } from '../../useHistoryReferenceActions';
import { useStudioHeldReferences } from '../../useStudioHeldReferences';
import { useStudioProfilePresentation } from '../../useStudioProfilePresentation';
import { useStudioSheetPatterns } from '../../useStudioSheetPatterns';
import { buildUnfoldedSheet3DBody } from '../../../sheet/sheetUnfold3d';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import type { StudioSessionOptions, StudioLateBridgeRef } from './studioSessionTypes';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';
import type { StudioSketchAndGestures } from './useStudioSketchAndGestures';

export interface StudioPickingAndDocumentsParams {
  readonly options?: StudioSessionOptions;
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly sketchAndGestures: StudioSketchAndGestures;
  readonly lateRefs: StudioLateBridgeRef;
}

/**
 * Viewport picking, fillet/shell/edge editors, Select Other, worker recovery, undo/redo, feature history, in-place editing, sheet unfold/flat pattern, document open/save/import, and proposals.
 */
export function useStudioPickingAndDocuments({ options, core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, lateRefs }: StudioPickingAndDocumentsParams) {
  const {
    doc, docNow, activeStore, commandPickScope, previewFor, commandApply, setSelection, setDirectSel, setToast, editNode, marker, busy, bodies, openIntent, markerNow, shownVariant, canChangeDocument, nodeEditorDraft, engine, revision, setEditNode, setActive, workerSession, instanceSel, inPlace, active, workerSessionNow, setFilletPickedEdgeRequest, referenceProblems, sketch, rendering, drawing, directSel, previewBodies, workerFailure, bodyDrag, routePanelOpen, routePreviewBodies, parameterEdit, previewMode, editNodeNow, bodiesRef, inPlaceNow, parameterEditNow, clearOwnedNotice, halvesShownRef, setMenu, notice, layout, setSketch, setPreviewBodies, autoLookAtSketchRef, viewport, pendingAfterSketchCommandRef, footprintState, setInstanceSel, setPick, selection, skeletonSel, setSkeletonSel, setHiddenSkeletonKeys, setBusy, workOwnership, undoFor, workCompletion, evaluationEvidence, parameterRequest, setParameterEdit, setWorkerSession, workerFailureHandler, setWorkerFailure, setImportWorkerRecovery, setCandidateReview, routeAcceptedHandoff, claimBodies, setBodiesFor, discardRouteRef, setInstanceBodies, beginOpenIntent, cancelStepExportRef, setCheckpointReview, clearBodyClipboard, clearDocumentOpenNotice, cancelStlExportRef, setDocGeneration, setFileName, setDirty, undo, redo, undoStackNow, redoStackNow, setUndo, setRedo, setDocState, setMarker, cancelNativeReview, replacement, setBodies, setProjectedCurves, setCutDraft, setIsolatedInstances, setIsolatedBodyKeys, setPeekHiddenActive, workspace, instanceBodies, setInPlace, askDiscard, setAskDiscard, dirty, chatRunning, setVersionsOpen, setBomOpen, setLibraryOpen, setWorkspace, workspaceModeExit, docGeneration, fileName, isOpenCurrent, fileNameNow, saveAcceptanceScope, saveDocumentToken, currentOpenScope, localCandidateView, setReopenedTaskRun, setChat, setDecidedTaskRun, setLeftPanelTab, dirtyNow, chatRowFiles, candidateReview, routeContext, routeEditor, setChatOutbox, setAnalysis, setMapKind, setMouldResult, setMouldSpread,
  } = core;
  const {
    refProblems, project, currentDocumentIdentity, setLabsDemoOrigin, labsDemoOriginNow, restoreFromLabsDemoRef, resetVersionChatSession, recovery, tabSessionBridgeRef, persistLocalRecovery, embedConfig,
  } = lifecycle;
  const {
    commandDoc, evaluatedRef, evaluated, ownsEvaluatedSource, commandPreview, fresh, ctx, bearingEditScope, variants, section, measure, assembly, cageEd, skel, instDrag, exploded, shownDocNow, sectionRef, commit, commitAssembly, explodeStore, setPendingSketchPlanePick, pendingSketchPlanePick, meshCirclePick, modelUnavailable, nativeVertexReady, sectionFacePickRef, setSection, setSectionFacePick, activeRef, setMeasure, measureNativeReady, pickFilterRef, shownDoc, hiddenSkeletonKeySet, pickSkeletonRef, evalAbortRef, clearEvalProgress, noticeExpired, resetDocumentDraft, resetDocumentSection, clearPinnedFaces, setCompareBase, cancel, sectionLive, sectionExact, sectionExactShown, excludedSectionInstances, cageEdRef, instanceSources, stepsShown, stepsPanel, requestNativeOpen, setBrowserOpen, commitDirect, beginPlacedOpen, inspectionCameraClaimedGen, docGenerationNow, lanes, D, workingComparison, compareOverlay,
  } = evalAndCommits;
  const {
    discardFeatureDraft, openHistoryFeatureAt, dockDockedRef, sheetRuleSource, editRepairRef, start,
  } = tnpAndCommands;
  const {
    navigationPreferences,
  } = sketchAndGestures;

  const viewBodiesRef = useRef<BodyResult[]>(null!);
  const sectionPickRef = useRef<SectionPick>(() => ({ face: null, edge: null, cap: false }));
  const sectionVertexActions = useRef<Pick<ReturnType<typeof useStudioSectionVertex>, 'pick' | 'escape'>>({ pick: () => false, escape: () => false });
  const { pickCommandReferenceFace, pickTransformFace, pickRevolveAxis, retargetActiveSweep } = createCommandReferencePicking({
    model: { doc, commandDoc, isCurrent: () => docNow.current === doc && evaluatedRef.current === evaluated, ownsEvaluatedSource },
    command: { activeStore, scope: commandPickScope, previewFor, retire: commandPreview.retire, clearQueuedApply: commandApply.clear },
    selection: { setSelection, setDirectSel }, onNotice: setToast,
  });
  const { readAlignHistoryTargets, replaceRevolveAxis, startRevolveAxisReplacement, editPivotFace } = useHistoryReferenceActions({
    model: { doc, commandDoc, editNode, marker, fresh, busy, bodies, ctx },
    owner: { scope: bearingEditScope, openIntent, markerNow, shownVariant, ownsEvaluatedSource, canChangeDocument, hasDraft: () => !!activeStore.get() || !!nodeEditorDraft.current },
    worker: { engine, revision },
    command: { discardDraft: discardFeatureDraft, closeEditor: () => setEditNode(null), activate: setActive },
    notice: setToast,
  });
  const { historyEndpointLocations, filletEndpointLocations, publishFilletStations } = useFilletEndpointDisplay({
    model: { doc, evaluated, commandDoc, editNode, workerSession, marker, variantShown: variants.showing, fresh, busy, instanceSel, inPlace, active },
    owner: { docNow, evaluatedRef, workerSessionNow, markerNow, shownVariant, ownsEvaluatedSource },
    worker: { engine, nextRevision: () => revision.current++ },
  });
  const sectionBoxRef = useRef<{ min: Vec3; max: Vec3 }>(null!);
  const { changeFillet, pickFillet, removeFilletEdge, selectAllBodyEdges, toggleTangentPropagation, locateFilletEdge } = createStudioFilletPicking({
    doc, evaluated, context: ctx, sourceIsCurrent: () => docNow.current === doc && evaluatedRef.current === evaluated,
    ownsEvaluatedSource, shownBodies: () => viewBodiesRef.current, current: activeStore.get,
    retire: commandPreview.retire, clearApply: commandApply.clearApply, set: setActive,
    select: setSelection, notice: setToast, setRequest: setFilletPickedEdgeRequest,
  });
  const { finishEdgeEditor, shellFaceEditor, edgeReplacement, shellFaceReplacement } = useStudioHeldReferences({
    model: { doc, index: editNode, problems: refProblems, bodies },
    owner: {
      open: openIntent, problemsByDoc: referenceProblems,
      enabled: fresh && !busy && marker === null && !shownVariant.current && !inPlace && !active && !section &&
        !sketch && !rendering && !drawing && !measure && !directSel.length && !instanceSel.length &&
        !previewBodies && !assembly.draft && !cageEd.session && !skel.session,
      shellEnabled: !workerFailure && !bodyDrag && !instDrag && !exploded && !routePanelOpen &&
        !routePreviewBodies && !parameterEdit && previewMode === 'none',
      current: () => ownsEvaluatedSource() && shownDocNow.current === doc && editNodeNow.current === editNode && bodiesRef.current === bodies,
      shellCurrent: () => !shownVariant.current && !inPlaceNow.current && !activeStore.get() && !sectionRef.current
        && !nodeEditorDraft.current && !parameterEditNow.current && !project.opening(),
    },
    worker: { engine, nextRevision: () => revision.current++ },
    changes: { commit: next => commit(next, false, false, true), notice: setToast, retireNotice: clearOwnedNotice },
  });
  const replacementEndpointLocations = finishEdgeEditor.current?.endpoints;
  const displayedFilletEndpoints = replacementEndpointLocations ?? filletEndpointLocations;
  const measureInstances = useRef<ReadonlyMap<string, PlacedMeasureSource>>(new Map());
  const placedMeasureContext = !rendering && !drawing && !sketch && !assembly.draft && !active && !routePanelOpen
    && marker === null && !inPlace && !cageEd.session && !skel.session && previewMode === 'none';
  const placedMeasureContextReady = () => placedMeasureContext && docNow.current === doc
    && workerSessionNow.current === workerSession && explodeStore.get() === 0 && !sectionRef.current
    && !activeStore.get() && !halvesShownRef.current;
  const [selectOther, setSelectOther] = useState<SelectOtherMenuState | null>(null);
  const [selectOtherHover, setSelectOtherHover] = useState<SelectOtherCandidate | null>(null);
  useEffect(() => { setSelectOther(null); setSelectOtherHover(null); }, [doc, marker]);
  const openSelectOther = useCallback((at: { x: number; y: number }, candidates: SelectOtherCandidate[], additive = false) => {
    setMenu(null);
    setSelectOtherHover(null);
    setSelectOther({ at, candidates, additive });
  }, [setMenu]);

  const startInPlaceRef = useRef<(owner: string) => void>(() => undefined);
  const startInPlace = useCallback((owner: string) => startInPlaceRef.current(owner), []);
  const doubleClickFaceEdit = (face: { body: number; face: number }) => {
    if (variants.showing || inPlace || notice?.inputPick) return;
    const resolved = resolveFaceSourceFeature(face, bodies, doc, marker ?? undefined);
    if (!resolved) return;
    openHistoryFeatureAt(resolved.nodeIndex);
    if (!dockDockedRef.current) layout.setDockSheet(true);
  };
  const confirmSketchPlanePick = useCallback((datumPlane: PlaneKind) => {
    setPendingSketchPlanePick(false);
    const launch = prepareSketchLaunch({
      command: 'sketch',
      doc: docNow.current,
      ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: emptySel },
      hasPlacedSelection: false,
      datumPlane,
    });
    if (!launch.ok) {
      setToast(launch.notice);
      return;
    }
    discardFeatureDraft();
    setSketch(launch.sketch);
    setPreviewBodies(null);
    if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
  }, [discardFeatureDraft, setSketch, setPreviewBodies, setToast]);
  const confirmSketchConstructionPlanePick = useCallback((constructionPlaneRef: number) => {
    setPendingSketchPlanePick(false);
    const launch = prepareSketchLaunch({
      command: 'sketch',
      doc: docNow.current,
      ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: emptySel },
      hasPlacedSelection: false,
      constructionPlaneRef,
    });
    if (!launch.ok) {
      setToast(launch.notice);
      return;
    }
    discardFeatureDraft();
    setSketch(launch.sketch);
    setPreviewBodies(null);
    if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
  }, [discardFeatureDraft, setSketch, setPreviewBodies, setToast]);
  const pickConstructionPlane = useCallback((plane: ConstructionPlaneVisual): boolean => {
    if (pendingSketchPlanePick) {
      confirmSketchConstructionPlanePick(plane.index);
      return true;
    }
    const current = activeStore.get();
    if (current && (current.cmd.id === 'split' || current.cmd.id === 'mirror')) {
      const patched = patchCommandFromConstructionPlane(current.cmd.id, current.values, plane);
      if (patched) {
        setToast(notice => notice?.inputPick === current.cmd ? null : notice);
        setActive({ ...current, values: patched, preview: 'busy', error: undefined });
        return true;
      }
      return false;
    }
    if (current || sketch || drawing || rendering) return false;
    core.setSelectedOriginPlane(null);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setEditNode(plane.index);
    return true;
  }, [activeStore, confirmSketchConstructionPlanePick, drawing, pendingSketchPlanePick, rendering, setActive, setEditNode, setSelection, setToast, sketch]);

  const doubleClickConstructionPlane = useCallback((plane: ConstructionPlaneVisual) => {
    if (sketch || drawing || rendering) return;
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setEditNode(plane.index);
  }, [drawing, rendering, setEditNode, setSelection, sketch]);

  const cancelSketchPlanePick = useCallback(() => {
    pendingAfterSketchCommandRef.current = null;
    setPendingSketchPlanePick(false);
  }, []);
  const pickSketchPlaneFace = useCallback((face: { body: number; face: number }) => {
    if (!pendingSketchPlanePick) return false;
    const launch = prepareSketchLaunch({
      command: 'sketch',
      doc: docNow.current,
      ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: { ...emptySel, faces: [face] } },
      hasPlacedSelection: false,
    });
    if (!launch.ok) {
      setToast(launch.notice);
      return true;
    }
    setPendingSketchPlanePick(false);
    discardFeatureDraft();
    setSketch(launch.sketch);
    setPreviewBodies(null);
    if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
    return true;
  }, [pendingSketchPlanePick, discardFeatureDraft, setSketch, setPreviewBodies, setToast]);
  const swapCombineBodies = useCallback((owner: Active) => {
    const current = activeStore.get();
    if (!current || current.cmd !== owner.cmd || current.ctx !== owner.ctx) return;
    commandApply.clearApply();
    commandPreview.retire();
    const nextValues = swapCombineTargetAndTool(current.values);
    setActive({ ...current, values: nextValues, preview: 'busy', error: undefined });
  }, [activeStore, commandApply, commandPreview, setActive]);
  const removeShellOpenFace = useCallback((owner: Active, faceListIndex: number) => {
    const current = activeStore.get();
    if (!current || current.cmd !== owner.cmd || current.ctx !== owner.ctx || current.cmd.id !== 'shell') return;
    const prevFaces = current.ctx.selection.faces;
    if (faceListIndex < 0 || faceListIndex >= prevFaces.length) return;
    const nextFaces = prevFaces.filter((_, i) => i !== faceListIndex);
    const bodyIdx = current.ctx.selection.bodies[0] ?? prevFaces[0]?.body;
    const nextSelection: Selection = {
      ...current.ctx.selection,
      faces: nextFaces,
      bodies: nextFaces.length > 0 ? [] : (bodyIdx !== undefined ? [bodyIdx] : current.ctx.selection.bodies),
    };
    const nextCtx = { ...current.ctx, selection: nextSelection };
    const nextDefaults = current.cmd.defaults ? current.cmd.defaults(nextCtx) : {};
    const nextValues = { ...nextDefaults, ...current.values };
    commandApply.clearApply();
    commandPreview.retire();
    setSelection(nextSelection);
    setActive({ ...current, ctx: nextCtx, values: nextValues, preview: 'busy', error: undefined });
  }, [activeStore, commandApply, commandPreview, setActive, setSelection]);
  const pendingInputPickIdRef = useRef<string | null>(null);
  const pendingInputPickMultiRef = useRef<boolean>(false);
  pendingInputPickIdRef.current = notice?.inputPick?.id ?? null;
  pendingInputPickMultiRef.current = Boolean(notice?.inputPickMulti);
  const { onPick, picking } = useViewportPicking({
    meshCirclePick, doc, modelUnavailable, nativeVertexReady, nativePlanePickState: footprintState, sectionPickRef, sectionVertexPick: sectionVertexActions, activeStore, pendingInputPickIdRef, pendingInputPickMultiRef, setActive, onFilletPick: pickFillet, onReferenceFacePick: pickCommandReferenceFace, onRevolveAxisPick: pickRevolveAxis, onTransformFacePick: pickTransformFace, onPickSketchPlaneFace: pickSketchPlaneFace,
    onDoubleClickInstance: (id, bodyIndex) => {
      if (rendering && bodyIndex !== undefined) {
        setInstanceSel([`${id}#${bodyIndex}`]);
        setSelection(prev => sanitizeSelectionForBodies(prev, []));
        setDirectSel([]);
        return;
      }
      startInPlace(id);
    },
    onDoubleClickFaceEdit: doubleClickFaceEdit, retargetSweep: retargetActiveSweep, measure, assembly, sectionRef, sectionFacePickRef, viewBodiesRef,
    sectionBoxRef, setSection, setSectionFacePick, setToast, activeRef, halvesShownRef, setPick, setInstanceSel, setSelection, directSel, setDirectSel, setMeasure, measureNativeReady, measureInstances, placedMeasureContextReady, pickFilterRef,
    scene: { active, section, sketch: !!sketch, rendering, bodies, commandDoc, selection, instanceSelection: instanceSel, setMenu, openSelectOther },
  });
  const finishEdgePick = finishEdgeEditor.current ? finishEdgeEditor.pick : undefined;
  const pickProfile = picking.onPickProfile;
  const { freeSketches, innerSteps, profiles } = useStudioProfilePresentation(doc.nodes, evaluated, shownDoc.parameters, active?.ctx.selection ?? selection, sketch);
  const skeletonItems = useMemo(() => listSkeletonItems(evaluated, hiddenSkeletonKeySet), [evaluated, hiddenSkeletonKeySet]);
  const skeletonBounds = useMemo(() => skeletonBoundsOf(evaluated, { hiddenKeys: hiddenSkeletonKeySet }), [evaluated, hiddenSkeletonKeySet]);
  const evaluatedSkeletonSel = useMemo(
    () => skeletonSel.filter(i => { const n = evaluated.nodes[i]; return n?.kind === 'skeleton' && !n.suppressed; }),
    [skeletonSel, evaluated.nodes],
  );
  const pickSkeleton = useCallback((index: number, additive: boolean) => {
    setDirectSel([]);
    setInstanceSel([]);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setSkeletonSel(prev => additive
      ? (prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index])
      : [index]);
  }, [setDirectSel, setInstanceSel, setSelection, setSkeletonSel]);
  pickSkeletonRef.current = pickSkeleton;
  const toggleSkeletonHidden = useCallback((key: string) => {
    setHiddenSkeletonKeys(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  }, [setHiddenSkeletonKeys]);
  const hasOtherSelection = selection.bodies.length > 0
    || selection.faces.length > 0
    || selection.edges.length > 0
    || (selection.sketches?.length ?? 0) > 0
    || (selection.vertices?.length ?? 0) > 0
    || instanceSel.length > 0
    || directSel.length > 0;
  useEffect(() => {
    if (hasOtherSelection && skeletonSel.length > 0) setSkeletonSel([]);
  }, [hasOtherSelection, skeletonSel.length, setSkeletonSel]);

  const { slow, invalidateDocumentWork, retryWorker, stopImport, stopDocumentWork } = useStudioWorkerRecovery({
    busy, setBusy, work: { ownership: workOwnership, undoFor, completion: workCompletion, evidence: evaluationEvidence },
    parameters: { request: parameterRequest, edit: parameterEditNow, setEdit: setParameterEdit },
    worker: { engine, session: workerSessionNow, setSession: setWorkerSession, failureHandler: workerFailureHandler, setFailure: setWorkerFailure, setImportRecovery: setImportWorkerRecovery },
    view: { setCandidateReview, routeHandoff: routeAcceptedHandoff, claimBodies, setBodiesFor, discardRoute: discardRouteRef, clearInstances: () => setInstanceBodies(new Map()), setPreviewBodies },
    beginOpenIntent, cancelStepExport: cancelStepExportRef, setNotice: setToast,
    evalAbort: evalAbortRef, clearProgress: clearEvalProgress,
  });
  const activeNotice = noticeExpired ? null : notice;
  const toast = workerFailure ? { ...workerFailure, action: { label: 'Retry engine', run: retryWorker } } : activeNotice;

  const clearHistoryBoundaryDraft = useCallback(() => {
    setCheckpointReview(null); clearBodyClipboard(); clearDocumentOpenNotice(); resetDocumentDraft();
  }, [clearBodyClipboard, clearDocumentOpenNotice, resetDocumentDraft, setCheckpointReview]);
  const resetHistoryBoundaryView = useCallback(() => {
    cancelStlExportRef.current(); resetDocumentSection(); clearPinnedFaces();
    setAnalysis(null); setMapKind(null); setMouldResult(null); setMouldSpread(0);
  }, [clearPinnedFaces, resetDocumentSection, setAnalysis, setMapKind, setMouldResult, setMouldSpread]);
  const restoreHistoryIdentity = useCallback((identity: NonNullable<WorkHistory<StudioDoc>['documentIdentity']>) => {
    setCompareBase(null); setDocGeneration(generation => generation + 1); setFileName(identity.fileName); setDirty(identity.dirty);
  }, [setCompareBase, setDirty, setDocGeneration, setFileName]);
  const [unfoldedSheetKeys, setUnfoldedSheetKeys] = useState<ReadonlySet<string>>(() => new Set());
  const unfoldedSheetKeysRef = useRef(unfoldedSheetKeys);
  unfoldedSheetKeysRef.current = unfoldedSheetKeys;
  useEffect(() => {
    setUnfoldedSheetKeys(prev => (prev.size === 0 ? prev : new Set()));
  }, [docGeneration]);
  const { doUndo: rawDoUndo, doRedo, cancelWork } = useDocumentHistoryActions({
    history: { undo, redo, currentUndo: undoStackNow, currentRedo: redoStackNow, setUndo, setRedo },
    document: { doc, current: docNow, marker, currentMarker: markerNow, setDoc: setDocState, setMarker, setSelection },
    boundary: { clearDraft: clearHistoryBoundaryDraft, resetView: resetHistoryBoundaryView, identity: currentDocumentIdentity,
      captureBinding: project.documentBinding, restoreBinding: project.restoreDocument, restoreIdentity: restoreHistoryIdentity },
    stop: { evaluated: evaluatedRef, take: stopDocumentWork, markDirty: () => setDirty(true), notice: setToast },
    invalidateWork: invalidateDocumentWork, cancelReview: cancelNativeReview, cancel,
    onReplayNotice: notice => setToast(prev => (prev?.documentOpen ? prev : notice)),
  });
  // While 3D Unfold preview is active, Ctrl+Z restores the folded 3D view first instead of
  // silently undoing the previous modeling feature behind the unfolded preview (#1651).
  const doUndo = useCallback(() => {
    if (unfoldedSheetKeysRef.current.size > 0) {
      setUnfoldedSheetKeys(new Set());
      return;
    }
    if ((undoStackNow.current?.length ?? 0) === 0 && labsDemoOriginNow.current) {
      if (restoreFromLabsDemoRef.current()) {
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'history.undoneTitle', { action: studioT(locale, 'history.action.loadLabsDemo') }),
          hint: '',
          detail: '',
          autoDismissMs: 3200,
        });
      }
      return;
    }
    rawDoUndo();
  }, [labsDemoOriginNow, rawDoUndo, restoreFromLabsDemoRef, setToast, undoStackNow]);
  const undoNow = useRef(doUndo); undoNow.current = doUndo;

  const featureHistory = useFeatureHistory({
    model: { doc, marker, bodies, selection, skeletonSelection: skeletonSel }, worker: { engine, nextRevision: () => revision.current++ },
    suppression: {
      commit: next => commit(next, false),
      evaluate: next => {
        const candidate = inPlace ? resolveShopRows(next, inPlace.assembly).doc : next;
        return engine.part(prefixDoc(candidate, candidate.nodes.length), revision.current++, 'read');
      },
    },
    changes: {
      canChangeDocument, commit, setSelection, setSkeletonSelection: setSkeletonSel, setEditNode, captureOwner: () => {
        const open = openIntent.current;
        return () => openIntent.current === open && ownsEvaluatedSource() && shownDocNow.current === shownDoc;
      },
    },
    onNotice: (message, options) => setToast(options?.acceptedDocument ? { ...message, documentSource: { doc: docNow.current } } : message),
  });
  const { deleteNode, deleteBodies, separate, reorder, toggleSuppress, removeHistory, cascade, setCascade, deleteCascade, deleteSelection: deleteFeatureSelection } = featureHistory;
  const deleteSelection = () => {
    const topInstanceIds = instanceSel.filter(id => !id.includes('/'));
    if (topInstanceIds.length > 0) {
      if (!canChangeDocument()) return;
      const list = doc.instances ?? [];
      const toRemove = new Set<string>();
      for (const id of topInstanceIds) {
        const inst = list.find(i => i.id === id);
        if (!inst || inst.pattern) continue;
        const held = patternDeleteRefusal(doc, inst.id);
        if (held) {
          setToast({ title: studioT(loadStudioLocale(), 'toast.cannotRemovePart'), hint: held.message, detail: '' });
          return;
        }
        const followed = firstProblem(checkPartDelete(doc, inst.id));
        if (followed) {
          setToast({ title: studioT(loadStudioLocale(), 'toast.cannotRemovePart'), hint: followed, detail: '' });
          return;
        }
        toRemove.add(inst.id);
      }
      if (toRemove.size > 0) {
        const nextInstances = list.filter(i => !toRemove.has(i.id));
        let nextMates = assembly.mates;
        for (const id of toRemove) {
          nextMates = nextMates.filter(m => m.a.part.split('/')[0] !== id && m.b.part.split('/')[0] !== id);
        }
        if (commitAssembly(nextInstances, nextMates)) {
          setInstanceSel([]);
        }
        return;
      }
    }
    deleteFeatureSelection();
  };
  const sketchSection = sectionSketchAction({
    section: { current: sectionRef, live: sectionLive, value: section, exact: sectionExact, exactShown: sectionExactShown, hasExclusions: !!excludedSectionInstances.length },
    model: { doc, evaluated, bodies, ready: fresh && !busy, ownsEvaluation: ownsEvaluatedSource, canChangeDocument },
    opening: { intent: openIntent, pending: () => project.opening() },
    view: {
      viewport,
      autoLookAtSketch: navigationPreferences.preferences.autoLookAtSketch,
      setNotice: setToast,
      setSection,
      clearSelection: () => setSelection(emptySel),
      setSketch,
    },
  });
  const replaceDoc = createDocumentReplacement({
    intent: replacement, currentScope: () => workOwnership.current.scope, documentIdentity: currentDocumentIdentity, project,
    invalidateDocumentWork, commit: next => commit(next, false, true),
    cancelStepExport: () => cancelStepExportRef.current(),
    clearAcceptedDrafts: () => { cageEdRef.current?.cancel(); cancelStlExportRef.current(); resetDocumentSection(); clearBodyClipboard(); clearDocumentOpenNotice(); resetDocumentDraft(); },
    clearCheckpointReview: () => setCheckpointReview(null), clearCompareBase: () => setCompareBase(null), setFileName,
    resetAcceptedView: () => {
      setBodies([]);
      setProjectedCurves([]);
      setBodiesFor(null);
      setInstanceBodies(new Map());
      cancel(); setCutDraft(null); setToast(null); setDocGeneration(g => g + 1); setSelection(emptySel); setPick(null); setInstanceSel([]);
      setIsolatedInstances(undefined); setIsolatedBodyKeys(undefined); setHiddenSkeletonKeys([]); setPeekHiddenActive(false); setDirectSel([]); setSkeletonSel([]); setMeasure(null); clearPinnedFaces(); setEditNode(null);
      setAnalysis(null); setMapKind(null); setMouldResult(null); setMouldSpread(0);
    },
    resetChatOnFileBoundary: () => { setLabsDemoOrigin(null); resetVersionChatSession(); },
    onNotice: setToast,
  });
  const inPlacePrevWorkspaceRef = useRef<typeof workspace | null>(null);
  const { sessionBlocked, startInPlace: startInPlaceNow, finishInPlaceSession, cancelInPlaceSession } = editInPlaceActions({
    model: { doc, bodies, instanceBodies, instanceSources: shownDoc === doc ? instanceSources : undefined, fresh },
    document: { read: () => docNow.current, beginOpen: beginOpenIntent, replace: next => replaceDoc(next, 'in-place') },
    session: { current: inPlace, read: () => inPlaceNow.current, set: setInPlace, askDiscard, setAskDiscard },
    history: { current: { undo, redo, marker, dirty }, setStacks: stacks => { setUndo(stacks.undo); setRedo(stacks.redo); }, setStatus: (m, d) => { setMarker(m); setDirty(d); } },
    work: {
      busy,
      toolOpen: () => !!active || !!sketch || rendering || drawing || !!measure || !!assembly.draft || !!cageEd.session || !!skel.session || !!parameterEdit || !!shownVariant.current || !!ghost,
      elsewhere: () => ({ chat: chatRunning, importing: stage !== null || !!meshAsk || !!repairAsk, projectOpening: project.opening() }),
    },
    ui: {
      notice: setToast,
      entered: () => {
        inPlacePrevWorkspaceRef.current = workspace;
        setCompareBase(null);
        setVersionsOpen(false);
        setBomOpen(false);
        setLibraryOpen(false);
        if (stepsShown) stepsPanel.onClose();
        if (workspace !== 'Design') setWorkspace('Design');
        setTimeout(() => viewport.current?.fit(), 300);
      },
      returned: owner => {
        const prevWs = inPlacePrevWorkspaceRef.current;
        inPlacePrevWorkspaceRef.current = null;
        if (prevWs && prevWs !== 'Design') setWorkspace(prevWs);
        setInstanceSel([owner]);
      },
      workspaceExit: workspaceModeExit,
    },
  });
  startInPlaceRef.current = startInPlaceNow;
  const toggleSheetUnfold3D = useCallback((bodyKey: string) => {
    if (unfoldedSheetKeysRef.current.has(bodyKey)) {
      setUnfoldedSheetKeys(prev => {
        if (!prev.has(bodyKey)) return prev;
        const next = new Set(prev);
        next.delete(bodyKey);
        return next;
      });
      // Clear stale face/edge selection on refold so no idle arrow gizmo ghost lingers (#1981).
      setSelection(emptySel);
      return;
    }
    // Verify the 3D unfolded mesh can actually be built before flipping UI state to "Refold" (#1550, #1546, #1536).
    const targetBody = bodiesRef.current.find(b => b.key === bodyKey);
    if (targetBody?.flat && (targetBody.flat.bends?.length ?? 0) === 0) {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sheet.unfold3d.noBendsTitle'),
        hint: studioT(locale, 'sheet.unfold3d.noBendsHint'),
        detail: '',
      });
      return;
    }
    if (!targetBody || !buildUnfoldedSheet3DBody(targetBody)) {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sheet.unfold3d.unavailableTitle'),
        hint: studioT(locale, targetBody?.flat ? 'sheet.unfold3d.buildFailedHint' : 'sheet.unfold3d.noSheetHint'),
        detail: '',
      });
      return;
    }
    setUnfoldedSheetKeys(prev => {
      if (prev.has(bodyKey)) return prev;
      const next = new Set(prev);
      next.add(bodyKey);
      return next;
    });
  }, [bodiesRef, setSelection, setToast]);
  const { flatPatternOpen, setFlatView, loadBendTable, dialog: flatPattern } = useStudioSheetPatterns({
    source: sheetRuleSource,
    previewBodies,
    readCurrent: source => ({
      ...source, doc: docNow.current, evaluated: evaluatedRef.current, bodies: bodiesRef.current,
      open: openIntent.current, worker: workerSessionNow.current, generation: workOwnership.current.generation,
      available: source.available && !project.opening() && markerNow.current === null && !shownVariant.current && !inPlaceNow.current && !activeStore.get(),
    }),
    fileName, engine, nextRevision: () => revision.current++, canChangeDocument, ownsEvaluatedSource, isOpenCurrent,
    openHistory: (index, owns, onOpen) => openHistoryFeatureAt(index, undefined, owns, onOpen),
    commit, onNotice: setToast,
  });

  const { open, save, makeVersion, saveShared, exportTaskRun, startTaskRun, stopTaskRun, refreshTaskRun, rebuildTaskRun, observeTaskRunStatus, openTaskRunCheckpoint, openTaskRunBaseline, readTaskRunApproval, checkWorkingApproval, prepareWorkingRepair, prepareTaskReplacement, reviewTaskRun, decideTaskRunCandidate, cancelLocalCandidateReview, meshImport, editRepair, dxfAsk, setDxfAsk, confirmDxfImport } = useStudioDocumentFiles({
    document: { doc, docNow, fileName, fileNameNow, recoveryDoc: recovery?.doc ?? null, project },
    ownership: {
      saveAcceptanceScope, saveDocumentToken, beginOpenIntent, currentOpenScope, isOpenCurrent, sessionBlocked,
      canOpenImport: () => openAccepted(inPlaceNow.current),
      requestNativeOpen: (accept, focus) => requestNativeOpen.current(accept, focus),
      canReviewLocalCandidate: occurrence => localCandidateView.current(occurrence),
    },
    worker: { engine, workerSessionNow, nextRevision: () => revision.current++, stopImport },
    changes: {
      replaceDoc: (next: StudioDoc) => {
        const ok = replaceDoc(next);
        // Opening a robot/assembly document from Design (e.g. SCARA, Gantry, 6R samples)
        // must automatically switch to the Assemble workspace so the 3D model and Joints panel appear immediately (#1875, #1881).
        if (ok && (next.instances?.length ?? 0) > 0 && next.robot) {
          setWorkspace('Assemble');
        }
        return ok;
      },
      setDocState, setFileName, setDirty,
      onTaskRunReopened: run => { setReopenedTaskRun(run); setChat(true); },
      onTaskRunDecided: setDecidedTaskRun,
      onCheckpointOpened: review => { setCheckpointReview(review); setVersionsOpen(true); setLeftPanelTab('versions'); setBrowserOpen(true); if (review.localRun) layout.setDockSheet(true); },
      onCandidateOpened: review => { setCandidateReview({ review, shown: !!review.localRun }); setVersionsOpen(true); setLeftPanelTab('versions'); setBrowserOpen(true); if (review.localRun) layout.setDockSheet(true); },
      onLocalCandidateReviewIntent: () => setCandidateReview(value => (value?.review.localRun ? null : value)),
      onTaskRunStatus: status => setCandidateReview(value => {
        return [value?.review.localRun, value?.review.companion?.localRun].some(local =>
          local && retiresTaskRunReview(status, local.request, local.revision)) ? null : value;
      }),
      rememberRefProblems: (source, problems) => { referenceProblems.current.set(source, problems); lateRefs.current.clearReferenceChoices(); },
      commit, commitDirect,
    },
    validateSave: () => {
      if (fresh && !busy && markerNow.current === null && shownDocNow.current === doc) return;
      return engine.part(prefixDoc(doc, doc.nodes.length), revision.current++, 'read');
    },
    getCachedBodies: () => (
      (fresh && !busy && markerNow.current === null && shownDocNow.current === doc)
      || (bodiesRef.current.length > 0 && shownDocNow.current === doc)
        ? bodiesRef.current
        : undefined
    ),
    getInstanceBodies: () => instanceBodies,
    beginPlacedOpen,
    fit: () => { if (inspectionCameraClaimedGen.current !== docGenerationNow.current) viewport.current?.fit(); },
    getUnappliedSaveHint: () => (cageEdRef.current?.session ? 'The cage draft is not included. Use Done, then save to include it.' : null),
    resolveSaveIdentity: rootName =>
      tabSessionBridgeRef.current?.getActiveIdentity(rootName) ?? {
        slotId: 'root',
        isRootSlot: true,
        effectiveSaveName: rootName,
        displayLabel: rootName,
      },
    onDocumentOpened: (openedDoc, openedName) => {
      tabSessionBridgeRef.current?.onDocumentOpened?.(openedDoc, openedName);
    },
    buildSaveRecoveryMeta: (rootName, savedDoc) =>
      tabSessionBridgeRef.current?.buildRecoveryMeta(rootName, savedDoc),
    onSlotSaveCompleted: (identity, savedDoc) => {
      const otherDirty = tabSessionBridgeRef.current?.onActiveSlotSaved(
        identity,
        fileNameNow.current,
        savedDoc,
        project.documentBinding(),
      ) ?? null;
      if (!otherDirty || !hasRecoverableContent(otherDirty.doc)) return false;
      writeRecovery(otherDirty.fileName, otherDirty.doc, otherDirty.meta);
      persistLocalRecovery(otherDirty.fileName, otherDirty.doc, () => true, otherDirty.meta);
      return true;
    },
    onUnconfirmedSave: () => {
      if (!dirtyNow.current || inPlaceNow.current || embedConfig.embed || project.view.part) return;
      const targetDoc = docNow.current;
      persistLocalRecovery(fileNameNow.current, targetDoc, () => docNow.current === targetDoc && dirtyNow.current && !inPlaceNow.current);
    },
    onNotice: setToast,
  });
  editRepairRef.current = editRepair;
  const { meshAsk, setMeshAsk, stage, stageProgress, repairAsk, setRepairAsk, stopStage } = meshImport;

  useEffect(() => {
    if (repairAsk) return;
    const t = setTimeout(() => {
      const s = evictBlobs([doc, ...undo.map(u => u.doc), ...redo.map(r => r.doc), ...(evaluatedRef.current ? [evaluatedRef.current] : []), ...(inPlace ? [inPlace.assembly, ...inPlace.saved.undo.map(u => u.doc), ...inPlace.saved.redo.map(r => r.doc)] : [])]);
      if (s && import.meta.env.DEV) (window as unknown as { __studioBlobs: unknown }).__studioBlobs = { ...blobStats, kept: s.kept, graced: s.graced.length };
    }, 2000);
    return () => clearTimeout(t);
  }, [doc, undo, redo, repairAsk, inPlace]);

  const { refLocal, refErrors, refPending, keepoutBodies, keepoutVerdicts, spec, specRunning, specStale } = useModelChecks({
    model: { doc, evaluated, bodies, fresh, busy, active, sketch, previewBodies },
    worker: { engine, nextRevision: () => revision.current++ }, onNotice: setToast,
  });
  const proposals = useProposalPreview({
    model: { doc, bodies, instances: instanceBodies, marker, active: !!active, sketch: !!sketch },
    worker: { engine, lanes, session: workerSession, currentSession: () => workerSessionNow.current, nextRevision: () => revision.current++ },
    changes: { commit: next => commit(next, false, false, true), currentDoc: () => docNow.current, undo, setPreviewBodies },
    chatRowFiles, displayDirect: D?.directDisplay, onNotice: setToast,
  });
  const { ghost, proposalOverlay, proposalBusy, isStale, partEval, acceptIt, rejectIt } = proposals;
  const heldDraftPreviewClear = heldDraftFacePreviewClear({ proposal: ghost, proposalBusy, comparison: workingComparison, comparisonOverlay: compareOverlay, candidateShown: candidateReview?.shown });
  const heldDraftOpen = openIntent.current;
  const heldDraftWork = { scope: workOwnership.current.scope, generation: workOwnership.current.generation };
  const heldDraftFace = useHeldDraftFace({
    doc, evaluated, index: editNode, problems: refProblems, bodies, worker: workerSession, open: heldDraftOpen, work: heldDraftWork,
    enabled: doc.nodes[editNode ?? -1]?.kind === 'draft' && fresh && !busy && !workerFailure && marker === null
      && !shownVariant.current && !inPlace && !active && !section && !sketch && !rendering && !drawing && !measure
      && !directSel.length && !instanceSel.length && !previewBodies && !assembly.draft && !cageEd.session && !skel.session
      && heldDraftPreviewClear && !routePanelOpen && !routePreviewBodies && !bodyDrag && !instDrag && !exploded
      && !parameterEdit && previewMode === 'none',
    ownsSource: () => heldDraftPreviewClear && heldDraftFaceWorkCurrent(heldDraftWork, workOwnership.current) && heldDraftOpen === openIntent.current && ownsEvaluatedSource() && shownDocNow.current === doc
      && editNodeNow.current === editNode && bodiesRef.current === bodies && referenceProblems.current.get(doc) === refProblems
      && !shownVariant.current && !inPlaceNow.current && !activeStore.get() && !sectionRef.current
      && !nodeEditorDraft.current && !parameterEditNow.current && !project.opening()
      && !workEditRefusal(workOwnership.current, heldDraftWork.scope),
    revision: () => revision.current++,
    evaluate: (next, rev) => engine.part(next, rev, 'refs'),
    accept: (next, problem) => {
      if (!commit(next, false, false, true)) return false;
      referenceProblems.current.set(next, refProblems.filter(value => value !== problem));
      return true;
    },
  });
  const proposalReviewRecovery = proposals.reviewBlocked
    ? active ? `Apply or cancel ${active.cmd.label} to review the proposal.`
      : sketch ? 'Finish or cancel the sketch to review the proposal.'
        : 'Move the rollback bar to the end to review the proposal.'
    : undefined;
  routeContext.current = { blocked: busy || !fresh || !!parameterEdit || marker !== null || !!shownVariant.current || !!active || !!sketch || rendering || drawing || !!measure || !!assembly.draft || !!cageEd.session || !!skel.session || !!ghost };
  const footprintReady = nativeVertexReady && !routeContext.current.blocked && !routePanelOpen && !bodyDrag;
  useEffect(() => routeEditor.discardBlocked(), [busy, fresh, parameterEdit, marker, active, sketch, rendering, drawing, measure, assembly.draft, cageEd.session, skel.session, ghost, doc]);

  const { setRequirement, answerQuestions, acceptAll, refTool, addDrawingFile, addReferenceFile, placeRef, removeRef, confirmBrief } =
    useSpecificationActions({ doc, bodies, commit, engine, revision, setToast, setChat, setChatOutbox });
  const startRef = useRef(start); startRef.current = start;
  const startTool = useCallback((c: Command) => startRef.current(c), []);
  activeRef.current = active;

  return {
    evaluatedSkeletonSel, startRef, ghost, heldDraftFace, footprintReady, meshAsk, repairAsk, cascade, stage, setCascade, setMeshAsk, setRepairAsk, doRedo, doUndo, shellFaceEditor, finishEdgeEditor, deleteSelection, save, sectionVertexActions, proposalOverlay, onPick, placedMeasureContext, measureInstances, refLocal, keepoutBodies, placedMeasureContextReady, viewBodiesRef, sectionPickRef, toast, spec, sectionBoxRef, startInPlace, reviewTaskRun, selectOtherHover, picking, finishEdgePick, setSelectOther, setSelectOtherHover, pendingInputPickIdRef, pickProfile, flatPatternOpen, freeSketches, replaceDoc, specRunning, specStale, undoNow, sessionBlocked, cancelLocalCandidateReview, open, slow, skeletonItems, skeletonBounds, pickSkeleton, toggleSkeletonHidden, selectOther, openSelectOther, startTool, changeFillet, removeFilletEdge, selectAllBodyEdges, toggleTangentPropagation, locateFilletEdge, filletEndpointLocations, displayedFilletEndpoints, replacementEndpointLocations, historyEndpointLocations, publishFilletStations, deleteNode, deleteBodies, separate, reorder, toggleSuppress, removeHistory, deleteCascade, decideTaskRunCandidate, makeVersion, saveShared, exportTaskRun, startTaskRun, stopTaskRun, refreshTaskRun, rebuildTaskRun, observeTaskRunStatus, openTaskRunCheckpoint, openTaskRunBaseline, readTaskRunApproval, checkWorkingApproval, prepareWorkingRepair, prepareTaskReplacement, meshImport, editRepair, dxfAsk, setDxfAsk, confirmDxfImport, stageProgress, stopStage, cancelWork, finishInPlaceSession, cancelInPlaceSession, flatPattern, loadBendTable, setFlatView, unfoldedSheetKeys, toggleSheetUnfold3D, retargetActiveSweep, replaceRevolveAxis, startRevolveAxisReplacement, editPivotFace, readAlignHistoryTargets, shellFaceReplacement, edgeReplacement, sketchSection, profiles, confirmSketchPlanePick, confirmSketchConstructionPlanePick, cancelSketchPlanePick, swapCombineBodies, removeShellOpenFace, pickConstructionPlane, doubleClickConstructionPlane, innerSteps, refErrors, refPending, keepoutVerdicts, setRequirement, answerQuestions, acceptAll, refTool, addDrawingFile, addReferenceFile, placeRef, removeRef, confirmBrief, proposals, proposalBusy, isStale, partEval, acceptIt, rejectIt, proposalReviewRecovery,
  };
}

export type StudioPickingAndDocuments = ReturnType<typeof useStudioPickingAndDocuments>;
