import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Command, Values } from '@barocss/cad-model/app';
import type { ModelNode, RenderCamera, StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError, ProjectedCurveResult, Vec3 } from '@barocss/cad-model/engine';
import { EngineClient, type ProposalOverlay } from '../../../engine/client';
import { useLayout } from '../../../layout/useLayout';
import { createConstraintInspection } from '../../../sketch/constraintInspection';
import { capturePreSketchCamera, planSketchExitCamera } from '../../../sketch/sketchCameraLifecycle';
import { useInsetRelink } from '../../../sketch/useInsetRelink';
import { useMidpointSketch } from '../../../sketch/useMidpointSketch';
import type { OpenScope } from '../../../state/openOwnership';
import { adoptStudioDocument, canChangeStudioDocument } from '../../../state/studioDocumentAdoption';
import { useHistoryEditorSession } from '../../../state/useHistoryEditorSession';
import { useRouteBundleEditor } from '../../../state/useRouteBundleEditor';
import { useStudioCommandSession } from '../../../state/useStudioCommandSession';
import { useStudioDomainSlices } from '../../../state/store/useStudioSliceAdapters';
import { useWorkspaceModeExit } from '../../../ui/useWorkspaceModeExit';
import { useStudioLocale } from '../../../i18n/StudioLocaleContext';
import type { ViewportHandle } from '../../../viewport/Viewport';
import { withMasses } from '../../bodyResults';
import type { PlaneKind } from '@barocss/cad-model/sketch';
import { retireDocumentOpenNotice, retireStudioNotice, type StudioNotice } from '../../studioNotice';

export interface StudioCoreBootstrapParams {
}

/**
 * Core Studio session bootstrap: domain slices, engine client, viewport/sketch refs, document ownership, route editor, and layout.
 */
export function useStudioCoreBootstrap({  }: StudioCoreBootstrapParams) {

  const studioLocale = useStudioLocale();
  const { store, docState, selState, viewState, cmdState, aiState, actions, setSketch: setSketchRaw } = useStudioDomainSlices();
  const tokens = store.document.tokens;
  const cmdRefs = store.command.refs;
  const viewRefs = store.viewport.refs;
  const aiRefs = store.ai.refs;

  const {
    doc, fileName, dirty, docGeneration, marker, undo, redo, bodies, bodiesFor, busy,
    lastMs, workerSession, importWorkerRecovery, workerFailure, inPlace, askDiscard,
    parameterEdit, candidateReview, checkpointReview, instanceBodies,
  } = docState;
  const { selection, pick, instanceSel, directSel, skeletonSel, renaming, expanded } = selState;
  const {
    workspace, leftPanelTab, manufactureTab, domainPackOverrides, invokedDomainPacks, quickFitMode, quickFitPreset,
    rendering, drawing, time, playing, ortho, fov, ao, viewBackend, previewMode,
    clearanceNear, camOptions, pmiEnabled, isolatedInstances, isolatedBodyKeys, hiddenSkeletonKeys, isolationContextMode, peekHiddenActive, analysis, surfaceAnalysisSettings, mapKind,
    mouldResult, mouldSpread, inertiaAt, showBox, menu, benchCloud,
    paramsOpen, libraryOpen, bomOpen, rebuildOpen, variantsOpen, versionsOpen,
    cutListView, help, palette, historyOpen, failingOnly, decidedShown,
  } = viewState;
  const { sketch, previewBodies, bodyDrag, cutDraft, restart, historyMenu, objectSnapKinds, notice } = cmdState;
  const [projectedCurves, setProjectedCurves] = useState<ProjectedCurveResult[]>([]);
  const [previewProjectedCurves, setPreviewProjectedCurves] = useState<ProjectedCurveResult[] | null>(null);
  const [previewNodes, setPreviewNodes] = useState<readonly ModelNode[] | null>(null);
  const [selectedOriginPlane, setSelectedOriginPlane] = useState<PlaneKind | null>(null);
  const [dragOverlay, setDragOverlay] = useState<ProposalOverlay | null>(null);
  const { chatRunning, chatOutbox, reopenedTaskRun, decidedTaskRun } = aiState;

  const {
    setDocStateRaw, setFileName, setDirty, setDocGeneration, setMarker, setUndo, setRedo,
    setBodies, setBodiesFor, setBusy, setLastMs, setWorkerSession, setImportWorkerRecovery,
    setWorkerFailure, setInPlace, setAskDiscard, setParameterEdit, setCandidateReview,
    setCheckpointReview, setInstanceBodies, bumpWorkCompletionVersion,
    refs: { docNow, fileNameNow, dirtyNow, markerNow, undoNow: undoStackNow, redoNow: redoStackNow, bodiesRef, inPlaceNow, workerSessionNow, parameterEditNow },
    setSelection, setPick, setInstanceSel, setDirectSel, setSkeletonSel, setRenaming, setExpanded,
    setWorkspace, setLeftPanelTab, setManufactureTab, setDomainPackOverrides, setInvokedDomainPacks,
    setQuickFitMode, setQuickFitPreset,
    setRendering, setDrawing, setTime, setPlaying, setOrtho, setFov, setAo, setViewBackend,
    setPreviewMode, setClearanceNear, setCamOptions, setPmiEnabled, setIsolatedInstances, setIsolatedBodyKeys, setHiddenSkeletonKeys, setIsolationContextMode, setPeekHiddenActive,
    setAnalysis, setSurfaceAnalysisSettings, setMapKind, setMouldResult, setMouldSpread, setInertiaAt, setShowBox,
    setMenu, setBenchCloud, setParamsOpen, setLibraryOpen, setBomOpen, setRebuildOpen,
    setVariantsOpen, setVersionsOpen, setCutListView, setHelp, setPalette, setHistoryOpen,
    setFailingOnly, setDecidedShown,
    setPreviewBodies, setBodyDrag, setCutDraft, setRestart, setHistoryMenu, setObjectSnapKinds, setToast,
    setChatRunning, setChatOutbox, setReopenedTaskRun, setDecidedTaskRun,
  } = actions;

  const {
    saveDocumentToken, openIntent, workOwnership, replacement, workCompletion, shownVariant,
    undoFor, clipboard, referenceProblems, claimBodies, routeAcceptedHandoff, parameterRequest,
    revision, lastEvalMs, recoveryOff, evaluationEvidence,
  } = tokens;
  const { sketchGeneration, projectionRequest, previewFor, cutSourceIntent, footprintState, commandPickScope } = cmdRefs;
  const { turnFrom, halvesShownRef } = viewRefs;
  const { chatRowFiles, chatSelection } = aiRefs;

  const engine = useMemo(() => new EngineClient(), []);
  const [pendingSketchLaunch, setPendingSketchLaunch] = useState<{
    cmd: Command;
    initial?: Values;
    empty: boolean;
    expectedDoc: StudioDoc;
    sketchIndex?: number;
  } | null>(null);
  const [pendingBlankSketchDoc, setPendingBlankSketchDoc] = useState<StudioDoc | null>(null);
  const pendingAfterSketchCommandRef = useRef<Command | null>(null);
  const autoBodyPickFilterRef = useRef(false);
  const workerFailureHandler = useRef<((error: FriendlyError) => void) | null>(null);
  useEffect(() => {
    const unsubscribe = engine.onFailure(error => workerFailureHandler.current?.(error));
    return () => { unsubscribe(); engine.dispose(); };
  }, [engine]);

  const viewport = useRef<ViewportHandle>(null);
  const preSketchCameraRef = useRef<RenderCamera | null>(null);
  const sketchNowRef = useRef(sketch);
  sketchNowRef.current = sketch;
  const autoLookAtSketchRef = useRef(false);
  const setSketch = useCallback<typeof setSketchRaw>(update => {
    setSketchRaw(prev => {
      const next = typeof update === 'function' ? update(prev) : update;
      if (!prev && next) {
        preSketchCameraRef.current = capturePreSketchCamera(viewport.current?.getCamera());
      } else if (prev && !next) {
        const restore = planSketchExitCamera(preSketchCameraRef.current, autoLookAtSketchRef.current);
        preSketchCameraRef.current = null;
        if (restore) {
          queueMicrotask(() => {
            if (!sketchNowRef.current) viewport.current?.setCamera(restore);
          });
        }
      }
      sketchNowRef.current = next;
      return next;
    });
  }, [setSketchRaw]);
  const localCandidateView = useRef<(occurrence?: string) => boolean>(() => false);
  const midpointSketch = useMidpointSketch();
  const insetRelink = useInsetRelink();
  const cancelNativeReview = useCallback((restoreInsetFocus = false) => {
    const midpoint = midpointSketch.cancel();
    return insetRelink.cancel(restoreInsetFocus) || midpoint;
  }, [midpointSketch.cancel, insetRelink.cancel]);
  const discardDirectCandidateRef = useRef<() => void>(() => {});
  const cancelStepExportRef = useRef<() => void>(() => {});
  const cancelStlExportRef = useRef<() => void>(() => {});
  const beginOpenIntent = useCallback((): OpenScope => {
    cancelNativeReview();
    discardDirectCandidateRef.current();
    cancelStepExportRef.current();
    const scope = {};
    openIntent.current = scope;
    return scope;
  }, [cancelNativeReview, openIntent]);
  const currentOpenScope = useCallback(() => openIntent.current, [openIntent]);
  const isOpenCurrent = useCallback((scope: OpenScope) => openIntent.current === scope, [openIntent]);
  useEffect(() => () => { openIntent.current = {}; }, [openIntent]);

  const saveAcceptanceScope = saveDocumentToken.current;
  const setDocState = useCallback((update: StudioDoc | ((previous: StudioDoc) => StudioDoc)) => {
    cancelNativeReview();
    saveDocumentToken.current = {};
    openIntent.current = {};
    cancelStepExportRef.current();
    setCandidateReview(null);
    setDocStateRaw(update);
  }, [cancelNativeReview, openIntent, saveDocumentToken, setCandidateReview, setDocStateRaw]);

  const discardRouteRef = useRef<() => void>(() => {});
  const acceptanceScope = workOwnership.current.scope;
  const clearBodyClipboard = useCallback(() => {
    clipboard.current = null;
    setToast(current => (current?.bodyCopy ? null : current));
  }, [clipboard, setToast]);
  const clearDocumentOpenNotice = useCallback(() => {
    setToast(retireDocumentOpenNotice);
  }, [setToast]);
  const clearOwnedNotice = useCallback((owned: FriendlyError) => setToast(current => retireStudioNotice(current, owned)), [setToast]);

  const documentOwner = {
    doc, docNow, acceptanceScope, replacement, workOwnership, workCompletion, undoFor,
    setToast: (next: StudioNotice) => setToast(next),
  };
  const canChangeDocument = () => canChangeStudioDocument(documentOwner);
  const setDoc = (next: StudioDoc, whole = false) => adoptStudioDocument(documentOwner, {
    edit: { shownVariant, discardRoute: discardRouteRef, routeAcceptedHandoff },
    history: { clipboard, clearBodyClipboard, setUndo, setRedo },
    install: { referenceProblems, setDocState },
  }, next, whole);

  const { active, activeStore, setActive, commandApply, fontUpload, hudValues,
    filletPickedEdgeRequest, setFilletPickedEdgeRequest } = useStudioCommandSession();
  const [constraintInspection] = useState(createConstraintInspection);
  const { editNode, editNodeNow, setEditNode, nodeEditorDraft, hasNodeEditorDraft, canRedoNodeEditorDraft, reportNodeEditorDraft, openFromHistory,
    closeHistoryEditor, restoreEditorFocusAfterClose } = useHistoryEditorSession(doc, openIntent, activeStore.get);
  const commandDraft = () => activeStore.get()?.ctx ?? null;
  const workspaceModeExit = useWorkspaceModeExit(
    sketch,
    sketchGeneration,
    docNow,
    () => commandDraft() ?? (nodeEditorDraft.current?.dirty !== false ? nodeEditorDraft.current : null),
  );
  const sketchModeButton = useRef<HTMLButtonElement>(null);

  const routeContext = useRef({ blocked: true });
  const commitRef = useRef<(next: StudioDoc, capture?: boolean, whole?: boolean, authored?: boolean) => boolean>(() => false);
  const sweepEditSeqRef = useRef(0);
  const routeEditor = useRouteBundleEditor({
    owner: { docNow, blocked: routeContext, commandActive: () => !!activeStore.get() },
    worker: { engine, nextRevision: () => revision.current++ },
    onNotice: n => setToast(n),
    acceptValidated: ready => {
      const candidate = ready.candidate;
      if (!canChangeDocument()) return false;
      discardRouteRef.current();
      routeAcceptedHandoff.current = { doc: candidate, identity: ready.identity, evaluatedIdentity: ready.evaluatedIdentity, revision: ready.result.revision, result: ready.result };
      return commitRef.current(candidate, false, false);
    },
  });
  const { routePanelOpen, setRoutePanelOpen, routeCreate, setRouteCreate, routeMove, routeSelected, routePhase, setRoutePhase, routeError, routeViewDoc, routeVisualDoc, routePreviewBodies,
    discardRoute, selectRouteBundle, createRoute, previewRoute, changeRouteMove, applyRoute, detachRoute } = routeEditor;
  discardRouteRef.current = discardRoute;

  useEffect(() => engine.onMasses(masses => {
    const got = new Map(masses.map(m => [m.ref, m.fields]));
    evaluationEvidence.patchMasses(got);
    routeEditor.patchMasses(got);
    if (routeAcceptedHandoff.current) routeAcceptedHandoff.current.result.bodies = withMasses(routeAcceptedHandoff.current.result.bodies, got);
    setBodies(bs => withMasses(bs, got));
    setInstanceBodies(map => {
      let next: typeof map | null = null;
      for (const [id, e] of map) {
        const bs = withMasses(e.bodies, got);
        if (bs !== e.bodies) (next ??= new Map(map)).set(id, { ...e, bodies: bs });
      }
      return next ?? map;
    });
  }), [engine]);
  const massReady = useMemo(() => !bodies.some(b => b.massRef !== undefined) && ![...instanceBodies.values()].some(e => e.bodies.some(b => b.massRef !== undefined)), [bodies, instanceBodies]);

  const layout = useLayout(), chat = layout.chatOpen, setChat = layout.setChatOpen;
  const cursorSink = useRef<((p: Vec3 | null) => void) | null>(null);
  const onCursor = useCallback((p: Vec3 | null) => cursorSink.current?.(p), []);

  return {
    referenceProblems, doc, fileNameNow, dirtyNow, beginOpenIntent, currentOpenScope, isOpenCurrent, engine, revision, inPlaceNow, setFileName, setDirty, workspaceModeExit, viewport, setToast, inPlace, undo, redo, undoStackNow, redoStackNow, fileName, recoveryOff, docNow, workspace, dirty, studioLocale, previewMode, analysis, mapKind, setPreviewMode, setAnalysis, setMapKind, bodies, surfaceAnalysisSettings, viewBackend, docGeneration, workerSession, commitRef, rendering, drawing, sketch, active, hiddenSkeletonKeys, skeletonSel, instanceSel, editNode, ao, shownVariant, marker, notice, sketchGeneration, bodiesRef, workOwnership, workCompletion, acceptanceScope, bumpWorkCompletionVersion, parameterEdit, parameterEditNow, parameterRequest, setParameterEdit, importWorkerRecovery, evaluationEvidence, routeAcceptedHandoff, claimBodies, setBusy, setLastMs, lastEvalMs, setBodies, setProjectedCurves, setBodiesFor, chatSelection, setSelection, commandApply, setRestart, setPick, setMenu, bodiesFor, busy, selection, instanceBodies, projectedCurves, pick, directSel, cutSourceIntent, workerSessionNow, markerNow, setEditNode, discardDirectCandidateRef, undoFor, replacement, canChangeDocument, setDoc, setMarker, openIntent, massReady, workerFailure, activeStore, setDirectSel, setInstanceSel, setInstanceBodies, cutDraft, isolatedInstances, setCutDraft, setDocState, routeVisualDoc, routePanelOpen, bomOpen, libraryOpen, paramsOpen, variantsOpen, rebuildOpen, time, setTime, playing, setPlaying, turnFrom, setFov, restoreEditorFocusAfterClose, pendingAfterSketchCommandRef, discardRouteRef, setActive, setPreviewBodies, setPreviewNodes, setPreviewProjectedCurves, setSketch, routeEditor, setDragOverlay, previewFor, previewBodies, fontUpload, hudValues, setInvokedDomainPacks, setDomainPackOverrides, domainPackOverrides, invokedDomainPacks, setPalette, selectedOriginPlane, projectionRequest, cancelNativeReview, setRoutePanelOpen, setRendering, setDrawing, setWorkspace, setLibraryOpen, autoBodyPickFilterRef, footprintState, midpointSketch, autoLookAtSketchRef, setSelectedOriginPlane, setBomOpen, setRebuildOpen, setVariantsOpen, setParamsOpen, setCutListView, chat, setChat, layout, commandDraft, nodeEditorDraft, hasNodeEditorDraft, canRedoNodeEditorDraft, manufactureTab, openFromHistory, editNodeNow, restart, constraintInspection, setPendingSketchLaunch, sketchNowRef, commandPickScope, setFilletPickedEdgeRequest, bodyDrag, routePreviewBodies, clearOwnedNotice, halvesShownRef, setSkeletonSel, setHiddenSkeletonKeys, setWorkerSession, workerFailureHandler, setWorkerFailure, setImportWorkerRecovery, setCandidateReview, cancelStepExportRef, setCheckpointReview, clearBodyClipboard, clearDocumentOpenNotice, cancelStlExportRef, setDocGeneration, setUndo, setRedo, setIsolatedInstances, setIsolatedBodyKeys, setPeekHiddenActive, setInPlace, askDiscard, setAskDiscard, chatRunning, setVersionsOpen, saveAcceptanceScope, saveDocumentToken, localCandidateView, setReopenedTaskRun, setDecidedTaskRun, setLeftPanelTab, chatRowFiles, candidateReview, routeContext, setChatOutbox, setManufactureTab, sketchModeButton, pmiEnabled, help, palette, setHelp, clipboard, previewNodes, isolatedBodyKeys, mouldResult, setMouldResult, mouldSpread, setBenchCloud, filletPickedEdgeRequest, previewProjectedCurves, setBodyDrag, decidedShown, routeViewDoc, routePhase, routeMove, clearanceNear, camOptions, setCamOptions, setMouldSpread, peekHiddenActive, insetRelink, renaming, cutListView, setExpanded, sweepEditSeqRef, docState, pendingSketchLaunch, pendingBlankSketchDoc, setPendingBlankSketchDoc, versionsOpen, store, leftPanelTab, setQuickFitPreset, setQuickFitMode, quickFitPreset, quickFitMode, lastMs, setRenaming, expanded, ortho, setOrtho, fov, setAo, setViewBackend, setClearanceNear, setPmiEnabled, isolationContextMode, setIsolationContextMode, setSurfaceAnalysisSettings, inertiaAt, setInertiaAt, showBox, setShowBox, menu, benchCloud, historyOpen, setHistoryOpen, failingOnly, setFailingOnly, setDecidedShown, historyMenu, setHistoryMenu, objectSnapKinds, setObjectSnapKinds, reportNodeEditorDraft, closeHistoryEditor, checkpointReview, routeCreate, setRouteCreate, routeSelected, routeError, discardRoute, setRoutePhase, changeRouteMove, selectRouteBundle, createRoute, previewRoute, applyRoute, detachRoute, cursorSink, onCursor, dragOverlay, setChatRunning, chatOutbox, reopenedTaskRun, decidedTaskRun,
  };
}

export type StudioCoreBootstrap = ReturnType<typeof useStudioCoreBootstrap>;
