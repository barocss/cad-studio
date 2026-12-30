import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findDependentOpenPathSweeps, isOpenPathSketchNode, type OpenPathSweepOptions } from '../../../sketch/openPathSweepBridge';
import { prepareSketchLaunch, resolveActiveConstructionPlaneRef } from '../../../sketch/sketchLaunch';
import { resolveDirect3DSweepLaunchTarget } from '../../../skeleton/skeletonCurveBridge';
import { commands, lookOf, refOf, selectedBodies, subdNodeOf, withLook, type Command, type Ctx, type Selection, type Values, bodyName } from '@barocss/cad-model/app';
import { nextUniqueMeshBodyName } from '../../../ui/meshToBrepFlowModel';
import { isEarlierFeaturePatternSource, isFeaturePatternTargetKind, withNode, type ModelNode, type StudioDoc, featureLabel } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { createSkeletonSurfacePatchCommand, extractClosed3DSkeletonLoopCurves } from '../../../skeleton/skeletonPlanarLoop';
import { useBoxDimensionEntry } from '../../../state/useBoxDimensionEntry';
import { createHistoryFeatureNavigation } from '../../../state/useHistoryEditorSession';
import { useStudioCommandApply } from '../../../state/useStudioCommandApply';
import { useVertexExtrudeEntry } from '../../../state/useVertexExtrudeEntry';
import { sanitizeSelectionForBodies } from '../../tabSwitchSafety';
import { selectSolidToMeshTarget, validateRenderMeshBuffer } from '../../../mesh/solidToMeshCommitGuard';
import { commandIconName } from '../../../ui/commandIcons';
import type { StudioDirectInverseState } from '../../directEditInverseBridge';
import { localizeInverseTargetLabel } from '../../../ui/DirectInverseHudChip';
import { acceptAutoHealedItem, applyTnpCandidateRebind, extractPendingAutoHealedItemsFromDoc, rebindAllNeedsReviewItems, resolveTnpCandidateViewportHit, revertAutoHealedItem, type TnpReviewQueueItem } from '../../tnpReviewQueue';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../../../i18n/fieldsRibbonI18n';
import { localizedCommandTooltipLabel } from '../../../ui/commandI18n';
import { REPEAT_LAST_COMMAND_ID, isTrackableModelCommandId, type RepeatFeedback, type RepeatableModelCommand, type RepeatableSketchAction } from '../../repeatCommand';
import { domainForCommandId, type DesignRibbonDomainId } from '../../designRibbonDomains';
import { launchStudioCommand } from '../../studioCommandLaunch';
import { loadStarterCatalogKind, localizedStarterCatalogLabel } from '../../starterCatalogs';
import { emptySel } from '../../studioConstants';
import { useStudioShapePlacement } from '../../useStudioShapePlacement';
import { domainPackForCommand, resolveActiveDomainPacks, resolvePreviewModeForWorkspace, type DomainPackId } from '../../workspaceIa';
import type { StudioLateBridgeRef } from './studioSessionTypes';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';

export interface StudioTnpAndCommandsParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly lateRefs: StudioLateBridgeRef;
}

/**
 * TNP review queue & rebind actions, command apply/launch (`start`), domain packs, history feature navigation, vertex extrude, box dimension entry, and shape placement.
 */
export function useStudioTnpAndCommands({ core, lifecycle, evalAndCommits, lateRefs }: StudioTnpAndCommandsParams) {
  const {
    doc, docNow, bodiesRef, setToast, commitRef, activeStore, active, commandApply, markerNow, acceptanceScope, busy, massReady, canChangeDocument, bodies, previewBodies, claimBodies, setBodies, setPreviewBodies, setSelection, setDirectSel, setSketch, viewport, fontUpload, hudValues, setRestart, setInvokedDomainPacks, setDomainPackOverrides, domainPackOverrides, invokedDomainPacks, selection, sketch, setPalette, cutSourceIntent, editNode, instanceSel, selectedOriginPlane, projectionRequest, cancelNativeReview, marker, inPlaceNow, discardRouteRef, setRoutePanelOpen, setCutDraft, setRendering, setPlaying, setDrawing, setEditNode, pendingAfterSketchCommandRef, setWorkspace, setLibraryOpen, autoBodyPickFilterRef, footprintState, openIntent, workerSessionNow, workOwnership, sketchGeneration, midpointSketch, engine, autoLookAtSketchRef, workspaceModeExit, setSelectedOriginPlane, setBomOpen, setRebuildOpen, setVariantsOpen, setParamsOpen, setCutListView, previewMode, chat, setChat, workspace, setInstanceSel, layout, revision, directSel, setActive, workerSession, inPlace, rendering, drawing, commandDraft, nodeEditorDraft, setPreviewMode, manufactureTab, setMarker, openFromHistory, editNodeNow, restart,
  } = core;
  const {
    project,
  } = lifecycle;
  const {
    commit, bearingRootCurrent, commandDoc, evaluated, evaluatedRef, fresh, commitApply, stageFeatureCandidate, commandPreview, setPreviewInstances, holeCloseFocus, pendingAddedBodyRef, jointTree, ctx, validSkeletonSel, modelUnavailable, nativeVertexReady, variants, sharpEdgeAngle, setPendingSketchPlanePick, cancel, setPickFilter, cageEdRef, skel, interference, openSteps, setMeasure, assembly, stepsShown, stepsPanel, choosePreview, openCut, checkInterference, measureNativeReady, pickFilterRef, shownDoc, snapStep, rememberOpener, joinViewNow, ownsEvaluatedSource, shownDocNow, solidVertex, measure, solidVertexPair, setInstanceEdit,
  } = evalAndCommits;

  const [tnpReviewState, setTnpReviewState] = useState<{
    readonly items: readonly TnpReviewQueueItem[];
    readonly baseDoc: StudioDoc | null;
    readonly open: boolean;
  }>({ items: [], baseDoc: null, open: false });
  const [tnpHoverSelection, setTnpHoverSelection] = useState<Selection | null>(null);
  const [tnpHoveredCandidate, setTnpHoveredCandidate] = useState<{
    readonly itemId: string;
    readonly candidateRef: string;
  } | null>(null);
  // Reconcile pending unaccepted `node.rematched` receipts in `doc` so auto-healed items remain
  // inspectable/revertible across re-evaluations, Undo/Redo, and saved `.bcad` reopen (#199).
  useEffect(() => {
    const fromDoc = extractPendingAutoHealedItemsFromDoc(doc);
    setTnpReviewState(prev => {
      const needsItems = prev.items.filter(item => item.status !== 'auto-healed');
      if (fromDoc.length === 0) {
        if (prev.items.length === needsItems.length) return prev;
        return {
          items: needsItems,
          baseDoc: needsItems.length ? prev.baseDoc : null,
          open: needsItems.length > 0 ? prev.open : false,
        };
      }
      const existingById = new Map(prev.items.map(item => [item.id, item]));
      const mergedAuto = fromDoc.map(docItem => {
        const cached = existingById.get(docItem.id);
        return cached && cached.resolvedRef === docItem.resolvedRef ? cached : docItem;
      });
      const nextItems = [...needsItems, ...mergedAuto];
      const same =
        nextItems.length === prev.items.length
        && nextItems.every((item, i) => item.id === prev.items[i]?.id && item.resolvedRef === prev.items[i]?.resolvedRef);
      if (same) return prev;
      return {
        items: nextItems,
        baseDoc: doc,
        open: prev.open || (prev.items.length === 0 && mergedAuto.length > 0),
      };
    });
  }, [doc]);
  const setTnpReviewFromRematch = useCallback((
    items: readonly TnpReviewQueueItem[],
    candidateDoc: StudioDoc,
    opts?: { readonly openPopover?: boolean },
  ) => {
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    setTnpReviewState({
      items,
      baseDoc: candidateDoc,
      open: opts?.openPopover ?? items.length > 0,
    });
  }, []);
  const reopenTnpReview = useCallback(() => {
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    setTnpReviewState(prev => {
      if (prev.items.length > 0) {
        return { ...prev, open: true };
      }
      const fromDoc = extractPendingAutoHealedItemsFromDoc(docNow.current);
      if (fromDoc.length > 0) {
        return { items: fromDoc, baseDoc: docNow.current, open: true };
      }
      return prev;
    });
  }, []);
  const dismissTnpReview = useCallback(() => {
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    setTnpReviewState(prev => ({
      // Keep unaccepted auto-healed and needs-review items in memory so the top pill & 3D ghost highlight remain accessible (#199, #1122).
      items: prev.items,
      baseDoc: prev.items.length > 0 ? prev.baseDoc : null,
      open: false,
    }));
  }, []);
  const hoverTnpCandidate = useCallback((item: TnpReviewQueueItem, candidateRef: string | null) => {
    if (!candidateRef) {
      setTnpHoverSelection(null);
      setTnpHoveredCandidate(null);
      return;
    }
    setTnpHoveredCandidate({ itemId: item.id, candidateRef });
    const hit = resolveTnpCandidateViewportHit(bodiesRef.current, item.kind, candidateRef);
    if (!hit) {
      setTnpHoverSelection(null);
      return;
    }
    setTnpHoverSelection(
      hit.kind === 'face'
        ? { ...emptySel, faces: [{ body: hit.body, face: hit.face }] }
        : { ...emptySel, edges: [{ body: hit.body, edge: hit.edge }] },
    );
  }, []);
  const rebindTnpCandidate = useCallback((item: TnpReviewQueueItem, candidateRef: string) => {
    const sourceDoc = item.status === 'auto-healed'
      ? docNow.current
      : (tnpReviewState.baseDoc ?? docNow.current);
    const rebound = applyTnpCandidateRebind(sourceDoc, item, candidateRef);
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    if (rebound === sourceDoc) return;
    if (!commit(rebound)) return;
    const remaining = tnpReviewState.items.filter(entry => entry.id !== item.id);
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? rebound : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    const node = rebound.nodes[item.node];
    const featName = node ? featureLabel(node, item.node, rebound.nodes) : `Feature #${item.node + 1}`;
    setToast({
      title: studioT(locale, 'tnpReview.reboundToast', { feature: featName, ref: candidateRef }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const autoReattachAllTnpNeedsReview = useCallback(() => {
    const sourceDoc = tnpReviewState.baseDoc ?? docNow.current;
    const { doc: reboundDoc, reboundIds } = rebindAllNeedsReviewItems(sourceDoc, tnpReviewState.items);
    setTnpHoverSelection(null);
    setTnpHoveredCandidate(null);
    if (!reboundIds.length || reboundDoc === sourceDoc) return;
    if (!commit(reboundDoc)) return;
    const reboundSet = new Set(reboundIds);
    const remaining = tnpReviewState.items.filter(entry => !reboundSet.has(entry.id));
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? reboundDoc : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'tnpReview.autoReattachedAllToast', { count: reboundIds.length }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const acceptTnpAutoHealed = useCallback((item: TnpReviewQueueItem) => {
    const sourceDoc = docNow.current;
    const accepted = acceptAutoHealedItem(sourceDoc, item);
    setTnpHoverSelection(null);
    if (accepted !== sourceDoc) {
      commit(accepted);
    }
    const remaining = tnpReviewState.items.filter(entry => entry.id !== item.id);
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? accepted : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    const node = accepted.nodes[item.node];
    const featName = node ? featureLabel(node, item.node, accepted.nodes) : `Feature #${item.node + 1}`;
    setToast({
      title: studioT(locale, 'tnpReview.acceptedToast', { feature: featName, ref: item.resolvedRef ?? item.originalRef }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const acceptAllTnpAutoHealed = useCallback(() => {
    const autoItems = tnpReviewState.items.filter(entry => entry.status === 'auto-healed');
    if (!autoItems.length) return;
    let nextDoc = docNow.current;
    for (const item of autoItems) {
      nextDoc = acceptAutoHealedItem(nextDoc, item);
    }
    setTnpHoverSelection(null);
    if (nextDoc !== docNow.current) {
      commit(nextDoc);
    }
    const remaining = tnpReviewState.items.filter(entry => entry.status !== 'auto-healed');
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? nextDoc : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'tnpReview.acceptedAllToast', { count: autoItems.length }),
      hint: studioT(locale, 'tnpReview.reboundHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const revertTnpAutoHealed = useCallback((item: TnpReviewQueueItem) => {
    const sourceDoc = docNow.current;
    const reverted = revertAutoHealedItem(sourceDoc, item);
    setTnpHoverSelection(null);
    if (reverted === sourceDoc) return;
    if (!commit(reverted)) return;
    const remaining = tnpReviewState.items.filter(entry => entry.id !== item.id);
    setTnpReviewState({
      items: remaining,
      baseDoc: remaining.length ? reverted : null,
      open: remaining.length > 0,
    });
    const locale = loadStudioLocale();
    const node = reverted.nodes[item.node];
    const featName = node ? featureLabel(node, item.node, reverted.nodes) : `Feature #${item.node + 1}`;
    setToast({
      title: studioT(locale, 'tnpReview.revertedToast', { feature: featName, ref: item.originalRef }),
      hint: studioT(locale, 'tnpReview.revertedHint'),
      detail: '',
    });
  }, [commit, setToast, tnpReviewState]);
  const onDirectInverseApplied = useCallback((inverse: StudioDirectInverseState) => {
    if (inverse.activeMode !== 'parametric') return;
    const locale = loadStudioLocale();
    const directAlt = inverse.directCandidate;
    const localizedTarget = localizeInverseTargetLabel(inverse.targetLabel, (k, vars) => studioT(locale, k, vars));
    setToast({
      title: studioT(locale, 'directEdit.inverse.badgeParametric', { target: localizedTarget }),
      hint: studioT(locale, 'directEdit.inverse.toastHint'),
      detail: '',
      ...(directAlt ? {
        action: {
          label: studioT(locale, 'directEdit.inverse.switchToDirect'),
          run: () => {
            setToast(null);
            commitRef.current(directAlt.doc);
          },
        },
      } : {}),
    });
  }, [setToast]);
  const { discardFeatureDraft, apply, uploadFont } = useStudioCommandApply({
    command: { activeStore, activeCommand: active?.cmd, commandApply, bearingRootCurrent, commandDoc },
    model: { doc, evaluated, docNow, evaluatedRef, markerNow, acceptanceScope, fresh, busy, massReady, canChangeDocument, commitApply, onDirectInverseApplied, stageFeatureCandidate },
    view: { commandPreview, bodies, previewBodies, claimBodies, setBodies, setPreviewBodies, setPreviewInstances, setSelection, setDirectSel, setSketch, setToast, holeCloseFocus, onFirstBodyCreated: () => viewport.current?.fit(), onFitBodyIfOffscreen: box => { viewport.current?.fitIfOffscreen?.(box); }, pendingAddedBodyRef },
    draft: { fontUpload, hudValues, setRestart },
  });

  const activateDomainPack = useCallback((id: DomainPackId) => {
    setInvokedDomainPacks(prev => (prev.includes(id) ? prev : [...prev, id]));
    setDomainPackOverrides(prev => (prev[id] === false ? { ...prev, [id]: true } : prev));
  }, [setDomainPackOverrides, setInvokedDomainPacks]);

  const toggleDomainPack = useCallback((id: DomainPackId) => {
    const currentlyActive = resolveActiveDomainPacks(docNow.current, {
      hasJointTree: !!jointTree,
      manualOverrides: domainPackOverrides,
      invokedPacks: invokedDomainPacks,
    }).has(id);
    setDomainPackOverrides(prev => ({ ...prev, [id]: !currentlyActive }));
  }, [docNow, domainPackOverrides, invokedDomainPacks, jointTree, setDomainPackOverrides]);

  const activeDomainPacks = useMemo(
    () => resolveActiveDomainPacks(doc, { hasJointTree: !!jointTree, manualOverrides: domainPackOverrides, invokedPacks: invokedDomainPacks }),
    [doc, jointTree, domainPackOverrides, invokedDomainPacks],
  );

  const autoFinishSketchForLaunchRef = useRef<((cmd: Command, initial?: Values) => boolean) | null>(null);
  const startStandaloneSweepPathEditorRef = useRef<((defaultProfileKind: 'circle' | 'rectangle') => boolean) | null>(null);
  const createOpenPathSweepFromDocSketchRef = useRef<((pathSketchIndex: number, opts: OpenPathSweepOptions) => boolean) | null>(null);
  const createSweepFrom3DSkeletonRef = useRef<((skeletonIndex: number, opts: OpenPathSweepOptions) => boolean) | null>(null);
  const createSweepFromSelectedEdgesRef = useRef<((opts: OpenPathSweepOptions) => boolean) | null>(null);
  const [lastModelCommand, setLastModelCommand] = useState<RepeatableModelCommand | null>(null);
  const [lastSketchAction, setLastSketchAction] = useState<RepeatableSketchAction | null>(null);
  const [repeatFeedback, setRepeatFeedback] = useState<RepeatFeedback | null>(null);
  const repeatFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (repeatFeedbackTimerRef.current) clearTimeout(repeatFeedbackTimerRef.current);
  }, []);
  // Clear domain-scoped Repeat Last Command state (e.g. Mesh `단순화 ⇧R`, Parts `스프링 ⇧R`, SubD `박스 ⇧R`)
  // immediately when switching to `← 솔리드` or another ribbon domain (#1994, #1995, #1996).
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onDomainChanged = (event: Event) => {
      const nextDomain = (event as CustomEvent<{ domain?: DesignRibbonDomainId }>).detail?.domain;
      if (!nextDomain) return;
      setLastModelCommand(prev => {
        if (!prev) return prev;
        const owner = domainForCommandId(prev.commandId);
        if (owner !== null && owner !== nextDomain) return null;
        return prev;
      });
    };
    window.addEventListener('barocss:design-domain-changed', onDomainChanged);
    window.addEventListener('barocss:switch-design-domain', onDomainChanged);
    return () => {
      window.removeEventListener('barocss:design-domain-changed', onDomainChanged);
      window.removeEventListener('barocss:switch-design-domain', onDomainChanged);
    };
  }, []);
  const repeatLastCommandRef = useRef<() => boolean>(() => false);
  const openHistoryFeatureAtRef = useRef<((index: number) => void) | null>(null);
  const editRepairRef = useRef<((index: number, evaluatedMesh?: { positions: ArrayLike<number>; indices: ArrayLike<number>; sourceNodeIndex?: number }) => Promise<void>) | null>(null);

  const start = useCallback((cmd: Command, initial?: Values, selectionOverride?: Selection): boolean => {
    const activeSelection = selectionOverride ?? selection;
    const activeCtx: Ctx = selectionOverride ? { ...ctx, selection: selectionOverride } : ctx;
    if (cmd.id === REPEAT_LAST_COMMAND_ID) {
      return repeatLastCommandRef.current();
    }
    const ownerPack = domainPackForCommand(cmd.id);
    if (ownerPack) activateDomainPack(ownerPack);
    if (sketch && cmd.id === 'explode-text') {
      setPalette(false);
      return lateRefs.current.explodeSketchText();
    }
    if (autoFinishSketchForLaunchRef.current?.(cmd, initial)) return true;
    // Scope 1 (#153) & Wave A (#174) & #1687: Direct Ribbon `Sweep` / `Pipe` works on selected 3D skeleton,
    // custom 2D closed section + 3D skeleton path, 3D edge(s), open sketch, or empty doc!
    if (!sketch && (cmd.id === 'sweep-curve' || cmd.id === 'pipe')) {
      const evaluatedSkeletonSelNow = lateRefs.current.getEvaluatedSkeletonSel();
      const liveDoc = docNow.current;
      const direct3DSweep = resolveDirect3DSweepLaunchTarget(liveDoc, activeSelection, evaluatedSkeletonSelNow, cmd.id);
      if (direct3DSweep) {
        setToast(null);
        setPalette(false);
        return createSweepFrom3DSkeletonRef.current?.(direct3DSweep.skeletonIndex, {
          profileKind: direct3DSweep.profileKind,
          ...(direct3DSweep.existingProfileSketchIndex !== undefined
            ? { existingProfileSketchIndex: direct3DSweep.existingProfileSketchIndex }
            : {}),
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 6,
        }) ?? false;
      }
      if (selection.edges.length > 0 && !selection.faces.length && !selection.bodies.length) {
        setToast(null);
        setPalette(false);
        return createSweepFromSelectedEdgesRef.current?.({
          profileKind: cmd.id === 'pipe' ? 'circle' : 'rectangle',
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 6,
        }) ?? false;
      }
      const pickedSketches = selection.sketches ?? [];
      const pickedOpenSketch = pickedSketches.find(idx => isOpenPathSketchNode(liveDoc.nodes[idx]))
        ?? (selection.sketchEdges && isOpenPathSketchNode(liveDoc.nodes[selection.sketchEdges.sketch])
          ? selection.sketchEdges.sketch
          : undefined);
      const pickedClosedSketch = pickedSketches.find(
        idx => idx !== pickedOpenSketch && liveDoc.nodes[idx]?.kind === 'sketch' && !liveDoc.nodes[idx]?.suppressed && !isOpenPathSketchNode(liveDoc.nodes[idx]),
      );
      const singleSketchIdx = pickedOpenSketch ?? (() => {
        const freeOpen = liveDoc.nodes.flatMap((node, idx) =>
          isOpenPathSketchNode(node) && findDependentOpenPathSweeps(liveDoc, idx).length === 0 ? [idx] : [],
        );
        return freeOpen.length === 1 ? freeOpen[0] : undefined;
      })();
      if (singleSketchIdx !== undefined && isOpenPathSketchNode(liveDoc.nodes[singleSketchIdx])) {
        setToast(null);
        setPalette(false);
        return createOpenPathSweepFromDocSketchRef.current?.(singleSketchIdx, {
          profileKind: pickedClosedSketch !== undefined ? 'existing-sketch' : cmd.id === 'pipe' ? 'circle' : 'rectangle',
          ...(pickedClosedSketch !== undefined ? { existingProfileSketchIndex: pickedClosedSketch } : {}),
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 6,
        }) ?? false;
      }
      if (!cmd.available(ctx).ok) {
        setToast(null);
        setPalette(false);
        return startStandaloneSweepPathEditorRef.current?.(cmd.id === 'pipe' ? 'circle' : 'rectangle') ?? false;
      }
    }
    let effectiveCmd = cmd;
    // #1587: When a Hole / cut feature is selected in the timeline or tree, auto-route
    // Ribbon Linear/Circular Pattern to Linear/Circular Feature Pattern instead of duplicating the whole solid body.
    if (
      (cmd.id === 'circular-pattern' || cmd.id === 'linear-pattern')
      && (cutSourceIntent.current !== null || (editNode !== null && isFeaturePatternTargetKind(doc.nodes[editNode]?.kind)))
    ) {
      const featurePatternId = cmd.id === 'circular-pattern' ? 'circular-feature-pattern' : 'linear-feature-pattern';
      const featurePatternCmd = commands.find(item => item.id === featurePatternId);
      if (featurePatternCmd) {
        if (!cutSourceIntent.current && editNode !== null && isFeaturePatternTargetKind(doc.nodes[editNode]?.kind)) {
          cutSourceIntent.current = { doc, selection: activeSelection, index: editNode };
        }
        effectiveCmd = featurePatternCmd;
      }
    }
    if (cmd.id === 'surface-patch' && validSkeletonSel.length > 0 && activeSelection.edges.length === 0) {
      const skelIdx = validSkeletonSel[0]!;
      const loopCurves = extractClosed3DSkeletonLoopCurves(doc.nodes[skelIdx], doc.parameters);
      if (loopCurves) {
        effectiveCmd = createSkeletonSurfacePatchCommand(cmd, loopCurves, skelIdx);
      }
    }
    // #1531: Standalone `keyway` requires a hub bore (inner hole face). When a cylindrical outer face
    // or body of a `shaft` is selected instead, route directly to that shaft's Keyseat editor with a toast.
    if (effectiveCmd.id === 'keyway' && !effectiveCmd.available(activeCtx).ok) {
      const pickedBodies = new Set<number>();
      for (const b of activeSelection.bodies) pickedBodies.add(b);
      for (const f of activeSelection.faces) pickedBodies.add(f.body);
      if (pickedBodies.size === 1) {
        const bIdx = [...pickedBodies][0]!;
        const ref = bodies[bIdx]?.ref;
        const targetNode = ref ? doc.nodes[ref.node] : undefined;
        if (ref && targetNode?.kind === 'shaft' && ref.side === 'solid') {
          setPalette(false);
          if (layout.dockCollapsed) layout.setDockCollapsed(false);
          if (!dockDockedRef.current) layout.setDockSheet(true);
          openHistoryFeatureAtRef.current?.(ref.node);
          const locale = loadStudioLocale();
          setToast({
            title: studioT(locale, 'keyway.routedToShaftTitle'),
            hint: studioT(locale, 'keyway.routedToShaftHint'),
            detail: '',
            autoDismissMs: 4200,
          });
          return true;
        }
      }
    }
    const launched = launchStudioCommand(effectiveCmd, initial, {
      model: {
        doc, evaluated, ctx: activeCtx, selection: activeSelection, bodies, unavailable: modelUnavailable, fresh, busy, nativeVertexReady,
        hasPlacedSelection: instanceSel.length > 0,
        activeConstructionPlane: resolveActiveConstructionPlaneRef(doc, editNodeNow.current ?? editNode, activeStore.get()?.cmd),
        activeDatumPlane: selectedOriginPlane,
        variant: variants.showing,
      },
      owner: {
        begin: () => { const request = ++projectionRequest.current; cancelNativeReview(); return request; },
        canChangeDocument, cutIntent: () => cutSourceIntent.current,
        canUseEarlierCut: () => marker === null && !inPlaceNow.current && fresh && !busy,
        canStartLinkedInset: () => markerNow.current === null && !inPlaceNow.current && fresh && !busy,
      },
      view: {
        closePalette: () => setPalette(false), notice: setToast,
        sharpEdgeAngle,
        closeWorkspaceDrafts: c => {
          setPendingSketchPlanePick(false);
          setToast(current => (current?.documentOpen ? current : null));
          discardRouteRef.current(); setRoutePanelOpen(false);
          if (c.action !== 'assembly-cut') setCutDraft(null);
          setPalette(false); setRendering(false); setPlaying(false); setDrawing(false);
        },
        clearInputNotice: () => setToast(null),
        clearActiveCommand: () => {
          cancel();
          setEditNode(null);
        },
        onStartSketch: resumeCommand => {
          pendingAfterSketchCommandRef.current = resumeCommand ?? null;
          setToast(null);
          setEditNode(null);
          setActive(null);
          setPalette(false);
          setPreviewMode('none');
          setPickFilter('all');
          setWorkspace('Design');
          setRendering(false);
          setDrawing(false);
          void import('../../../ui/CanvasVectorNetworkOverlay');
          const sketchCmd = commands.find(command => command.id === 'sketch');
          if (sketchCmd) lateRefs.current.start(sketchCmd);
        },
        onOpenLibrary: () => {
          setToast(null);
          setLibraryOpen(true);
        },
        onLoadStarterCatalog: (kind, retryCommand) => {
          const res = loadStarterCatalogKind(docNow.current, kind);
          const locale = loadStudioLocale();
          if ('error' in res) {
            setToast({ title: studioT(locale, 'sessionToast.starterRowsFailed'), hint: res.error, detail: '' });
            return;
          }
          commit(res.doc);
          setToast({
            title: studioT(locale, 'sessionToast.starterLoadedTitle', { label: localizedStarterCatalogLabel(kind, locale) }),
            hint: studioT(locale, 'sessionToast.starterLoadedHint', {
              cmd: localizedCommandTooltipLabel(retryCommand, (k, vars) => studioT(locale, k, vars)),
            }),
            detail: '',
            inputPick: retryCommand,
            autoDismissMs: 3200,
          });
          if (kind === 'drives' && (retryCommand.id === 'sprocket' || retryCommand.id === 'pulley')) {
            window.setTimeout(() => {
              lateRefs.current.start(retryCommand);
            }, 0);
          }
        },
        onStartCommandId: commandId => {
          setToast(null);
          const nextCmd = commands.find(command => command.id === commandId);
          if (nextCmd) lateRefs.current.start(nextCmd);
        },
        onSelectPickFilter: filter => {
          autoBodyPickFilterRef.current = filter === 'body';
          setPickFilter(filter);
        },
      },
      entry: {
        derived: request => ({
          readOwner: () => ({
            doc: docNow.current, evaluated: evaluatedRef.current, selection: footprintState.current.selection,
            open: openIntent.current, worker: workerSessionNow.current, scope: workOwnership.current.scope,
            generation: workOwnership.current.generation, sketchRevision: sketchGeneration.current, commandActive: !!activeStore.get(),
          }),
          projection: { request, currentRequest: () => projectionRequest.current, ready: () => footprintState.current.ready },
          midpoint: { ready: () => footprintState.current.midpointReady, review: midpointSketch.start },
          engine, canChangeDocument, notice: setToast, clearNotice: () => setToast(null),
          editor: {
            discardFeatureDraft, setSketch, clearPreview: () => setPreviewBodies(null),
            clearHistoryEditor: () => setEditNode(null),
            frame: (min, max, plane) => {
              if (autoLookAtSketchRef.current) viewport.current?.frameSketch(min, max, plane);
            },
          },
        }),
        switchHeldCage: () => {
          const editor = cageEdRef.current;
          if (!editor.session) return false;
          const owner = docNow.current, n = subdNodeOf(ctx);
          if (n === null) return true;
          const target = owner.nodes[n];
          setPalette(false);
          if (editor.session.node === n) editor.begin(n);
          else workspaceModeExit.switchWhenReady(() => {
            if (docNow.current !== owner || docNow.current.nodes[n] !== target) return;
            if (!cageEdRef.current.begin(n, true)) return;
            discardRouteRef.current(); setRoutePanelOpen(false); setCutDraft(null);
            setRendering(false); setPlaying(false); setDrawing(false);
            setSelection(prev => sanitizeSelectionForBodies(prev, [])); setEditNode(null);
          }, { readFeature: () => cageEdRef.current.session, title: 'Discard cage draft and edit another cage?' });
          return true;
        },
        sketch: next => {
          setPendingSketchPlanePick(false);
          setSelectedOriginPlane(null);
          discardFeatureDraft();
          setSketch(next.sketch);
          setPreviewBodies(null);
          if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...next.bounds, next.sketch.plane);
        },
        pickSketchPlane: () => {
          setPendingSketchPlanePick(false);
          const launch = prepareSketchLaunch({
            command: 'sketch',
            doc: docNow.current,
            ctx: { doc: docNow.current, bodies: bodiesRef.current, selection: emptySel },
            hasPlacedSelection: false,
            datumPlane: 'xy',
          });
          if (!launch.ok) {
            setToast(launch.notice);
            return;
          }
          discardFeatureDraft();
          setSketch(launch.sketch);
          setPreviewBodies(null);
          if (autoLookAtSketchRef.current) viewport.current?.frameSketch(...launch.bounds, launch.sketch.plane);
        },
        sketch3D: () => { cancel(); skel.begin(null); setSelection(emptySel); setEditNode(null); },
        steps: () => { cancel(); interference.close(); setBomOpen(false); setRebuildOpen(false); setVariantsOpen(false); setLibraryOpen(false); setParamsOpen(false); openSteps(); },
        showHiddenUnderCursor: () => lateRefs.current.viewActions.restoreHiddenUnderCursor(),
        peekHiddenUnderCursor: () => lateRefs.current.viewActions.togglePeekHidden(),
        isolateSelection: () => lateRefs.current.viewActions.toggleIsolateSelection(),
        openFlatPattern: () => {
          const isVisible = (b: BodyResult | undefined): b is BodyResult => Boolean(b?.flat && !doc.bodies?.[b.key]?.hidden);
          const pickedSheet = selectedBodies(selection).map(idx => bodies[idx]).find(isVisible)
            ?? selectedBodies(selection).map(idx => bodies[idx]).find(b => Boolean(b?.flat));
          const target = pickedSheet ?? bodies.find(isVisible) ?? bodies.find(b => Boolean(b.flat));
          if (target) lateRefs.current.setFlatView(target.key);
        },
        toggleSheetUnfold3D: () => {
          const liveDoc = docNow.current;
          const liveBodies = bodiesRef.current;
          const isVisible = (b: BodyResult | undefined): b is BodyResult => Boolean(b?.flat && !liveDoc.bodies?.[b.key]?.hidden);
          const pickedSheet = selectedBodies(activeSelection).map(idx => liveBodies[idx]).find(isVisible)
            ?? selectedBodies(activeSelection).map(idx => liveBodies[idx]).find(b => Boolean(b?.flat));
          const target = pickedSheet ?? liveBodies.find(isVisible) ?? liveBodies.find(b => Boolean(b.flat));
          if (target) {
            lateRefs.current.toggleSheetUnfold3D(target.key);
          } else {
            const locale = loadStudioLocale();
            setToast({
              title: studioT(locale, 'sheet.unfold3d.unavailableTitle'),
              hint: studioT(locale, 'sheet.unfold3d.unavailableHint'),
              detail: '',
            });
          }
        },
        openCutList: () => {
          setEditNode(null);
          setCutListView(true);
        },
        convertSolidToMesh: () => {
          const liveDoc = docNow.current;
          const liveBodies = bodiesRef.current;
          const target = selectSolidToMeshTarget(liveDoc.bodies, liveBodies, selectedBodies(activeSelection));
          if (!target) return;
          const locale = loadStudioLocale();
          if (!validateRenderMeshBuffer(target.mesh)) {
            setToast({
              title: studioT(locale, 'toast.solidToMeshTitle'),
              hint: studioT(locale, 'toast.solidToMeshInvalid'),
              detail: '',
            });
            return;
          }
          const meshName = nextUniqueMeshBodyName(liveDoc, bodyName(liveDoc, target));
          const hiddenOriginDoc = withLook(liveDoc, target, { hidden: true });
          const nextDoc: StudioDoc = withNode(hiddenOriginDoc, {
            kind: 'mesh',
            name: meshName,
            unit: 'mm',
            positions: Array.from(target.mesh.positions),
            indices: Array.from(target.mesh.indices),
            representation: 'facets',
          });
          if (pendingAddedBodyRef) {
            pendingAddedBodyRef.current = {
              doc: nextDoc,
              prevKeys: new Set(liveBodies.map(b => b.key)),
              selectAdded: true,
              fitAdded: false,
              fitIfOffscreen: false,
            };
          }
          commit(nextDoc);
          // Clear selection rather than selecting out-of-bounds `bodies.length` before async evaluation finishes (#576).
          setSelection(prev => sanitizeSelectionForBodies(prev, []));
          setToast({
            title: studioT(locale, 'toast.solidToMeshTitle'),
            hint: studioT(locale, 'toast.solidToMeshHint', {
              name: meshName,
              triangles: String(Math.floor(target.mesh.indices.length / 3)),
            }),
            detail: '',
            autoDismissMs: 3600,
          });
        },
        repairMesh: () => {
          cancel();
          const liveDoc = docNow.current;
          const liveBodies = bodiesRef.current;
          const pickedMesh = selectedBodies(activeSelection)
            .map(idx => liveBodies[idx])
            .find(b => Boolean(b && b.family === 'faceted'))
            ?? liveBodies.find(b => b.family === 'faceted' && !lookOf(liveDoc, b).hidden)
            ?? liveBodies.find(b => b.family === 'faceted');
          const selectedNodeIdx = pickedMesh ? refOf(pickedMesh).node : -1;
          let nodeIdx = selectedNodeIdx;
          if (nodeIdx >= 0 && liveDoc.nodes[nodeIdx]?.kind !== 'mesh') {
            // Walk up parent links if a derived mesh feature (e.g. decimate) is selected.
            const visited = new Set<number>();
            let cur: number | undefined = nodeIdx;
            while (cur !== undefined && !visited.has(cur)) {
              visited.add(cur);
              const node: ModelNode | undefined = liveDoc.nodes[cur];
              if (node?.kind === 'mesh') { nodeIdx = cur; break; }
              const parentRef: unknown = node && 'parent' in node && node.parent && typeof node.parent === 'object' && 'node' in node.parent
                ? (node.parent as { node?: number }).node
                : undefined;
              cur = typeof parentRef === 'number' ? parentRef : undefined;
            }
          }
          if (nodeIdx < 0 || liveDoc.nodes[nodeIdx]?.kind !== 'mesh') {
            for (let i = liveDoc.nodes.length - 1; i >= 0; i--) {
              if (liveDoc.nodes[i]?.kind === 'mesh') { nodeIdx = i; break; }
            }
          }
          if (nodeIdx >= 0) {
            const evaluatedMesh = pickedMesh && pickedMesh.mesh.positions.length > 0 && pickedMesh.mesh.indices.length > 0
              ? {
                  positions: pickedMesh.mesh.positions,
                  indices: pickedMesh.mesh.indices,
                  sourceNodeIndex: selectedNodeIdx >= 0 ? selectedNodeIdx : undefined,
                }
              : undefined;
            void editRepairRef.current?.(nodeIdx, evaluatedMesh);
            return;
          }
          const locale = loadStudioLocale();
          setToast({
            title: studioT(locale, 'mesh.repair.noMeshTargetTitle'),
            hint: studioT(locale, 'mesh.repair.noMeshTargetHint'),
            detail: '',
          });
        },
        openConvergentMesh: () => {
          cancel();
          setPalette(false);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('barocss:open-design-plugin', { detail: { tab: 'convergent' } }));
          }
        },
        openMoldSplit: () => {
          cancel();
          setPalette(false);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('barocss:open-design-plugin', { detail: { tab: 'mold' } }));
          }
        },
        convertSubdToNurbs: () => {
          cancel();
          setPalette(false);
          if (cageEdRef.current.session) {
            const committed = cageEdRef.current.done({ allowPendingPreview: true });
            if (!committed) return;
          }
          const liveDoc = docNow.current;
          const liveBodies = bodiesRef.current;
          const subdBodyIdx = liveBodies.findIndex(b => liveDoc.nodes[refOf(b).node]?.kind === 'subd');
          const locale = loadStudioLocale();
          if (subdBodyIdx >= 0) {
            setSelection({ faces: [], edges: [], bodies: [subdBodyIdx] });
            setToast({
              title: studioT(locale, 'subd.nurbsReadyTitle'),
              hint: studioT(locale, 'subd.nurbsReadyHint', {
                name: formatTreeFeatureLabel(bodyName(liveDoc, liveBodies[subdBodyIdx]), locale),
              }),
              detail: '',
            });
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('barocss:switch-design-domain', { detail: { domain: 'solid' } }));
            if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
              document.activeElement.blur();
            }
          }
        },
        cut: () => {
          cancel();
          interference.close();
          setBomOpen(false);
          setRebuildOpen(false);
          setVariantsOpen(false);
          setLibraryOpen(false);
          setMeasure(null);
          if (assembly.draft) assembly.cancel();
          if (stepsShown) stepsPanel.onClose();
          if (previewMode === 'clearance') choosePreview('none');
          setToast(null);
          openCut(null);
        },
        interference: () => {
          const pickedBaseBodies = selectedBodies(selection);
          const hasPlacedInstances = (doc.instances?.length ?? 0) > 0;
          setBomOpen(false);
          setRebuildOpen(false);
          setVariantsOpen(false);
          setLibraryOpen(false);
          setMeasure(null);
          setCutDraft(null);
          if (chat) setChat(false);
          if (assembly.draft) assembly.cancel();
          if (assembly.selected) assembly.select(null);
          if (stepsShown) stepsPanel.onClose();
          if (previewMode === 'clearance') choosePreview('none');
          setToast(null);
          if (hasPlacedInstances && pickedBaseBodies.length < 2 && (bodies.length < 2 || workspace === 'Assemble')) {
            interference.close();
            if (instanceSel.length > 0) setInstanceSel([]);
            setSelection(emptySel);
            setEditNode(null);
            setDomainPackOverrides(prev => (prev.robotics === false ? prev : { ...prev, robotics: false }));
            if (workspace !== 'Assemble') setWorkspace('Assemble');
            layout.setDockCollapsed(false);
            if (!dockDockedRef.current) layout.setDockSheet(true);
            return;
          }
          checkInterference();
        },
        cage: n => { if (cageEdRef.current.begin(n)) { setSelection(emptySel); setEditNode(null); } },
        measureReady: () => measureNativeReady.current,
        measure: targets => {
          interference.close();
          setBomOpen(false);
          setRebuildOpen(false);
          setVariantsOpen(false);
          setLibraryOpen(false);
          setCutDraft(null);
          if (chat) setChat(false);
          if (assembly.draft) assembly.cancel();
          if (stepsShown) stepsPanel.onClose();
          if (previewMode === 'clearance') choosePreview('none');
          setToast(null);
          if (pickFilterRef.current !== 'all') setPickFilter('all');
          setMeasure(targets);
          setSelection(prev => sanitizeSelectionForBodies(prev, []));
          setEditNode(null);
          layout.setDockCollapsed(false);
          if (!dockDockedRef.current) layout.setDockSheet(true);
        },
        immediate: candidate => {
          const open = openIntent.current, ownerDoc = docNow.current;
          const prevNodes = new Set(ownerDoc.nodes);
          const newBaseIdx = candidate.nodes.findIndex(n => n.kind === 'base-feature' && !prevNodes.has(n));
          engine.evaluate(candidate, revision.current++).then(result => {
            if (!result || openIntent.current !== open || docNow.current !== ownerDoc) return;
            if (result.ok) {
              if (!commit(candidate)) return;
              if (newBaseIdx >= 0) {
                const bodyIdx = result.bodies.findIndex(b => b.ref?.node === newBaseIdx);
                setSelection(bodyIdx >= 0 ? { faces: [], edges: [], bodies: [bodyIdx] } : emptySel);
                setEditNode(null);
              }
            } else setToast(result.error);
          });
        },
        feature: ({ command, cutSource }) => ({
          launch: { command, ctx: activeCtx, doc, shownDoc, selection: activeSelection, cutSource, hasDirectSelection: directSel.length > 0, nativePlaneReady: footprintState.current.midpointReady || footprintState.current.insetReady, snapStep },
          evaluated, viewport, rememberOpener,
          prepareFillet: () => { commandPreview.retire(); commandApply.clearApply(); },
          join: {
            available: marker === null && shownDoc === doc, readScope: () => joinViewNow.current,
            captureOwner: () => {
              const open = openIntent.current;
              return () => openIntent.current === open && !project.opening() && ownsEvaluatedSource()
                && shownDocNow.current === doc && bodiesRef.current === bodies;
            },
          },
        }),
        select: (nextSelection, nextInstances) => { setSelection(nextSelection); if (nextInstances !== undefined) setInstanceSel(nextInstances); },
        activate: setActive,
      },
    });
    if (launched && effectiveCmd.fields) {
      // #1532: Auto-expand collapsed right inspector when launching a creation/feature command
      // from the ribbon or palette so the form is immediately visible.
      if (layout.dockCollapsed) layout.setDockCollapsed(false);
      if (!dockDockedRef.current) layout.setDockSheet(true);
      // Soft-frame placed previews (`x`/`y`/`z`, e.g. `beside(ctx, gap)` pushing gear/spring/bolt/pillow-block
      // into X = 78..135 mm) so the preview body and 3D gizmos stay clear of the open right inspector dock.
      const launchedActive = activeStore.get();
      if (launchedActive && launchedActive.cmd.id === effectiveCmd.id) {
        const vx = Number(launchedActive.values.x);
        const vy = Number(launchedActive.values.y);
        const vz = Number(launchedActive.values.z ?? 0);
        if (Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vz)) {
          const half = Math.max(16, Number(launchedActive.values.m ?? 0) * Number(launchedActive.values.teeth ?? 0) * 0.5 || 20);
          const box = {
            min: [vx - half, vy - half, vz - half] as [number, number, number],
            max: [vx + half, vy + half, vz + half] as [number, number, number],
          };
          requestAnimationFrame(() => {
            viewport.current?.fitIfOffscreen?.(box, { rightInsetPx: dockDockedRef.current ? 340 : 0 });
          });
        }
      }
    }
    if (launched && isTrackableModelCommandId(cmd.id)) {
      setLastModelCommand({
        kind: 'command',
        commandId: cmd.id,
        label: cmd.label,
        icon: commandIconName(cmd.id, cmd.icon),
      });
    }
    return launched;
  }, [activateDomainPack, ctx, doc, selection, instanceSel, bodies, engine, commit, evaluated, shownDoc, variants.showing, setSketch, acceptanceScope, openCut, commandApply, commandPreview.retire, discardFeatureDraft, fresh, busy, modelUnavailable, nativeVertexReady, checkInterference, midpointSketch.start, cancelNativeReview, snapStep, sharpEdgeAngle, directSel, marker, ownsEvaluatedSource, project.opening, openSteps, rememberOpener, editNode, selectedOriginPlane]);

  const sheetRuleSource = {
    doc, evaluated, bodies, open: openIntent.current, worker: workerSession,
    generation: workOwnership.current.generation,
    available: fresh && !busy && marker === null && !variants.showing && !inPlace && !project.opening()
      && !rendering && !drawing && !sketch && !previewBodies && !active && !assembly.draft,
  };
  const readFeatureTransitionDraft = () => assembly.currentDraft() ?? commandDraft() ?? nodeEditorDraft.current;
  const dockDockedRef = useRef(true);
  const { openHistoryFeature, openHistoryFeatureAt } = createHistoryFeatureNavigation({
    doc, editNode, hasEditorDraft: () => !!nodeEditorDraft.current, readFeatureTransitionDraft,
    switchWhenReady: workspaceModeExit.switchWhenReady,
    changes: {
      prepare: (index, node) => {
        projectionRequest.current++; cancelNativeReview();
        setSelectedOriginPlane(null);
        setInstanceSel([]); setDirectSel([]); assembly.cancel();
        setBomOpen(false);
        setLibraryOpen(false);
        setParamsOpen(false);
        setRebuildOpen(false);
        setVariantsOpen(false);
        setCutListView(false);
        setActive(null);
        if (workspace !== 'Design') {
          setWorkspace('Design');
          setPreviewMode(current => resolvePreviewModeForWorkspace(current, 'Design', manufactureTab));
        }
        if (layout.dockCollapsed) layout.setDockCollapsed(false);
        if (!dockDockedRef.current) layout.setDockSheet(true);
        let nextSelection = selection;
        if (node.kind !== 'sketch' && (selection.sketches?.length ?? 0) > 0) {
          nextSelection = { ...selection, sketches: [] };
          setSelection(nextSelection);
        }
        if (isFeaturePatternTargetKind(node.kind) && !selectedBodies(nextSelection).length) {
          const ownerIdx = bodiesRef.current.findIndex(b => {
            const ref = refOf(b);
            return ref.side === 'solid' && (ref.node === index || isEarlierFeaturePatternSource({ node: index, side: 'solid' }, ref, doc.nodes));
          });
          if (ownerIdx >= 0) {
            nextSelection = { faces: [], edges: [], bodies: [ownerIdx] };
            setSelection(nextSelection);
          }
        }
        cutSourceIntent.current = isFeaturePatternTargetKind(node.kind) ? { doc, selection: nextSelection, index } : null;
      },
      openCommand: command => { setMarker(null); setEditNode(null); setActive(null); setPreviewBodies(null); setRestart(command); },
      openFromHistory, setEditNode,
    },
  });
  const vertexExtrude = useVertexExtrudeEntry({ doc, bodies, vertex: solidVertex, editNode, open: openHistoryFeatureAt,
    canOpen: () => ownsEvaluatedSource() && !project.opening() && editNodeNow.current === null });
  const matchBoxDimensions = useBoxDimensionEntry({ doc, bodies, start,
    picks: editNode === null && !sketch && !measure && !variants.showing && !assembly.draft ? solidVertexPair : undefined,
    canOpen: () => ownsEvaluatedSource() && !project.opening() && editNodeNow.current === null && !activeStore.get() });
  openHistoryFeatureAtRef.current = openHistoryFeatureAt;
  useEffect(() => { if (restart && !active) { setRestart(null); start(commands.find(c => c.id === restart.id) ?? restart); } }, [restart, active, start, setRestart]);

  const { dragCmd, toolDragStart, toolDragEnd, onSpot } = useStudioShapePlacement(ctx, setActive, setPreviewBodies);
  const editInstanceRow = useCallback((id: string, index: number) => {
    setBomOpen(false); setLibraryOpen(false); setParamsOpen(false); setSelection(emptySel); setDirectSel([]); setEditNode(null); setInstanceSel([id]); setInstanceEdit({ owner: id, index });
  }, [setBomOpen, setDirectSel, setEditNode, setInstanceEdit, setInstanceSel, setLibraryOpen, setParamsOpen, setSelection]);

  return {
    discardFeatureDraft, setLastSketchAction, repeatFeedbackTimerRef, setRepeatFeedback, lastSketchAction, lastModelCommand, start, repeatLastCommandRef, openHistoryFeatureAt, dockDockedRef, sheetRuleSource, editRepairRef, activateDomainPack, apply, tnpReviewState, tnpHoverSelection, tnpHoveredCandidate, rebindTnpCandidate, readFeatureTransitionDraft, dragCmd, autoFinishSketchForLaunchRef, createSweepFromSelectedEdgesRef, createSweepFrom3DSkeletonRef, startStandaloneSweepPathEditorRef, createOpenPathSweepFromDocSketchRef, activeDomainPacks, toggleDomainPack, uploadFont, toolDragStart, toolDragEnd, onSpot, openHistoryFeature, editInstanceRow, vertexExtrude, matchBoxDimensions, setTnpReviewFromRematch, reopenTnpReview, hoverTnpCandidate, autoReattachAllTnpNeedsReview, acceptTnpAutoHealed, acceptAllTnpAutoHealed, revertTnpAutoHealed, dismissTnpReview, repeatFeedback,
  };
}

export type StudioTnpAndCommands = ReturnType<typeof useStudioTnpAndCommands>;
