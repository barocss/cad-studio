import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { resetSimulateAdvancedResults, useSimulatePanelSession } from '../../workspacePanelSession';
import { commands, featureOfPick, patchValues, type Ctx, type Values, lookOf, inputFreshnessOf } from '@barocss/cad-model/app';
import { placeReference, readReferences } from '@barocss/cad-model/chat/references';
import { type DrivenDimensionSpec, type StudioDoc, nextSerial, type SimulationStudyDoc } from '@barocss/cad-model/doc';
import type { Vec3 } from '@barocss/cad-model/engine';
import { viewportInstanceSelection } from '../../../assembly/nestedSelection';
import { buildDistanceMateHandle, distanceMatePreviewTransforms } from '../../../assembly/distanceMateHandle';
import { computeMateDraftPreviewTransforms } from '../../../assembly/mateUx';
import { avoidPlanarCutCylinderTangencyOnDrag } from '../../../viewport/holeDragTangentGuard';
import { patternAutoFrameBounds } from '../../../viewport/patternAutoFrame';
import { columnShown } from '../../../layout/ChatColumn';
import { computeEffectiveLeftPanelWidth, computeMaxLeftPanelWidth, LEFT_STRIP } from '../../../layout/useLayout';
import { useInstanceLooks } from '../../../state/useInstanceLooks';
import { useLiveMeasurement } from '../../../state/useLiveMeasurement';
import { useViewportBodyDetails } from '../../../state/useViewportBodyDetails';
import { workEditRefusal } from '../../../state/workOwnership';
import { createValueStore } from '../../../state/valueStore';
import { mapSourceScope } from '../../../viewport/mapSourceScope';
import { acceptedPlacedSketchSnaps } from '../../../viewport/placedSketchSnaps';
import { sewPreviewDirect } from '../../../viewport/sewPreviewDirect';
import { useAnalysisMaps } from '../../../viewport/useAnalysisMaps';
import { stampStudioFeaResult } from '../../resultFreshnessUi';
import type { StudioSimulationOutcome } from '../../../viewport/simulationFea';
import { applyScalarMapDeformationAndLegend, type LegendRange } from '../../../fea/resultProbe';
import type { buildDigitalTwinReplaySession } from '../../../viewport/simulationDigitalTwin';
import type { ScalarMap } from '../../../viewport/scalarMaps';
import { useModelAppearance } from '../../../viewport/useModelAppearance';
import { useOwnedScalarHoverStore } from '../../../viewport/useOwnedScalarHoverStore';
import { usePlacedCandidatePreview } from '../../../viewport/usePlacedCandidatePreview';
import { useStudioHistoryHandles } from '../../../viewport/useStudioHistoryHandles';
import { formatSmartDirectDragLabel, V02_DIRECT_MANIPULATION_DRIVER, type SmartDirectHandleSpec } from '../../../viewport/smartDirectManipulator';
import { snapHandleValue } from '../../../viewport/useCommandGizmos';
import type { FeatureHandle } from '../../../viewport/gizmo';
import { useStudioSectionDisplay, useStudioSectionVertex } from '../../../viewport/useStudioSectionViewport';
import { useStudioSectionOverlayDevHooks, useStudioViewportDevHooks } from '../../../viewport/useStudioViewportDevHooks';
import { useViewportSelectionPresentation } from '../../../viewport/useViewportSelectionPresentation';
import { sameMeshes } from '../../bodyResults';
import { probeClass1ParametricInverse } from '../../directEditInverseBridge';
import { buildTnpGhostTargets, resolveActiveTnpViewportSelection, type TnpGhostReattachAction } from '../../tnpGhostOverlay';
import { formatMapLegendValue } from '../../../ui/MapLegend';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { readFilletPickedEdgeHighlight } from '../../filletPickedEdgeHighlight';
import { diagnoseFilletBottleneck, shouldDiagnoseFilletBottleneck } from '../../filletTangentAndBottleneck';
import { promoteMeasuredVariable, reconcileMeasuredVariables, type PromotedMeasuredVariable } from '../../measuredVariablePromotion';
import { emptySel } from '../../studioConstants';
import { useBridgeCurve } from '../../useBridgeCurve';
import { useNamedSectionViews } from '../../../state/useNamedSectionViews';
import { useDirectFill } from '../../useDirectFill';
import { useStudioMeasurementReadouts } from '../../useStudioMeasurementReadouts';
import { useStudioNestedPartInspector } from '../../useStudioNestedPartInspector';
import { usePlaceOnFaceController } from '../../usePlaceOnFaceController';
import type { StudioLateBridgeRef } from './studioSessionTypes';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';
import type { StudioPickingAndDocuments } from './useStudioPickingAndDocuments';
import type { StudioWorkspaceAndExport } from './useStudioWorkspaceAndExport';
import type { StudioPrintAndKeyboard } from './useStudioPrintAndKeyboard';

type DigitalTwinReplaySession = ReturnType<typeof buildDigitalTwinReplaySession>;

export interface StudioSimulationAndHandlesParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly pickingAndDocuments: StudioPickingAndDocuments;
  readonly workspaceAndExport: StudioWorkspaceAndExport;
  readonly printAndKeyboard: StudioPrintAndKeyboard;
  readonly lateRefs: StudioLateBridgeRef;
}

/**
 * Model appearance, analysis maps, FEA/Dynamics/Digital Twin simulation, section display, TNP ghosts, viewport selection/direct draft, history/measurement/smart-direct handles, and candidate preview.
 */
export function useStudioSimulationAndHandles({ core, lifecycle, evalAndCommits, tnpAndCommands, pickingAndDocuments, workspaceAndExport, printAndKeyboard, lateRefs }: StudioSimulationAndHandlesParams) {
  const {
    doc, bodies, active, previewNodes, routePreviewBodies, bodyDrag, sketch, isolatedBodyKeys, activeStore, isolatedInstances, bodiesFor, massReady, viewport, selection, setSelection, setInstanceSel, setDirectSel, mapKind, rendering, previewBodies, engine, revision, mouldResult, setMouldResult, mouldSpread, halvesShownRef, viewBackend, docGeneration, workspace, docNow, setDocState, drawing, instanceBodies, openIntent, busy, workerFailure, cutDraft, markerNow, shownVariant, inPlaceNow, marker, inPlace, editNode, setBenchCloud, filletPickedEdgeRequest, previewMode, candidateReview, routePanelOpen, commandPickScope, instanceSel, parameterEditNow, directSel, previewProjectedCurves, projectedCurves, workerSession, workerSessionNow, workOwnership, parameterEdit, editNodeNow, nodeEditorDraft, canChangeDocument, bodiesRef, referenceProblems, setActive, previewFor, setBodyDrag, commandApply, setToast, studioLocale, notice, chatRunning, setChat, chat, decidedShown, layout, variantsOpen, bomOpen, libraryOpen, paramsOpen, setCandidateReview, localCandidateView,
  } = core;
  const {
    project, refProblems, approvalAttachmentsEnabled,
  } = lifecycle;
  const {
    compareOverlay, editChangeDiff, evaluated, section, sectionBodies, sectionExactShown, sectionExact, animatedAt, measure, cageEdRef, lanes, commit, gpuSection, instancesPlaced, sectionLive, dragSection, excludedSectionInstances, fresh, renderGeometryReady, instDrag, stepsDisp, assembly, ownsEvaluatedSource, shownDocNow, explodeStore, setSection, setSectionFacePick, commitSectionViews, variants, sectionState, commandDoc, exploded, jointTree, cageEd, workingComparison, shownDoc, jointFk, instanceSources, modelUnavailable, stepConnVisuals, commitDirect, directReady, directShown, sectionFacePick, evaluatedRef, sectionRef, nativeVertexReady, skel, snapStep, ctx, handleDrag, contactStop, commandPreview, measurementSession, pickFilter, material, smartEdgeMode, smartFaceMode, smartAutoCommitRef, cancel, coupledInstanceTransforms, evaluateVersion, meshAssembly, commitInstances, instancesShown, cpuInstanceSection, poseStore, joints, motion, browserOpen, measurementFocus, setMeasurementFocus,
  } = evalAndCommits;
  const {
    tnpReviewState, tnpHoverSelection, tnpHoveredCandidate, rebindTnpCandidate, start, dockDockedRef,
  } = tnpAndCommands;
  const {
    ghost, proposalOverlay, onPick, placedMeasureContext, measureInstances, finishEdgeEditor, shellFaceEditor, refLocal, keepoutBodies, placedMeasureContextReady, viewBodiesRef, sectionPickRef, sectionVertexActions, toast, spec, sectionBoxRef, startInPlace, reviewTaskRun, unfoldedSheetKeys,
  } = pickingAndDocuments;
  const {
    shownPreviewBodies, inspection, alignPreviewBodies, settleRef, mateFaces, stepAsk,
  } = workspaceAndExport;
  const {
    placeOnFaceKeyRef, attachChatAttachments, activeMeasurementAttachmentRef,
  } = printAndKeyboard;

  const effectiveCompareOverlay = compareOverlay ?? (ghost ? null : editChangeDiff.overlay);
  const liveMoveTransformActive = Boolean(
    (active?.cmd.id === 'move' || active?.cmd.id === 'rotate')
    && !bodyDrag
    && (() => {
      const settled = Boolean(shownPreviewBodies) && active.preview === 'ok' && previewFor.current === JSON.stringify(active.values);
      if (settled) return false;
      if (active.cmd.id === 'rotate') {
        const angle = Number(active.values.angle ?? active.values.deg ?? 0);
        return Number.isFinite(angle) && Math.abs(angle) > 1e-9;
      }
      const dx = Number(active.values.x ?? 0);
      const dy = Number(active.values.y ?? 0);
      const dz = Number(active.values.z ?? 0);
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) return false;
      return Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9 || Math.abs(dz) > 1e-9;
    })(),
  );
  const appearance = useModelAppearance({
    model: { doc, evaluated, bodies }, preview: { active, previewBodies: shownPreviewBodies, previewNodes, routePreviewBodies, ghost, proposalOverlay, compareOverlay: effectiveCompareOverlay },
    display: { inspectionVisibleKeys: inspection.visibleKeys, bodyDrag: !!bodyDrag || liveMoveTransformActive, section: !!section, sketch: !!sketch, sectionBodies, sectionExactShown, sectionExact, animatedAt },
  });
  const { drawnBodies, shownBodies, animatedOffsets, bodyColors, bodyMaterials, bodyLookKeys, hiddenBodies, docGhostBodies, bodyOpacities, faceColors, proposalTint, placeSkip } = appearance;
  const isolatedBodies = useMemo(() => {
    if (!isolatedBodyKeys?.length) return undefined;
    const keys = new Set(isolatedBodyKeys);
    const out = new Set<number>();
    shownBodies.forEach((b, i) => { if (keys.has(b.key)) out.add(i); });
    return out.size ? out : undefined;
  }, [isolatedBodyKeys, shownBodies]);
  const placeOnFace = usePlaceOnFaceController({ activeStore, bodies, hiddenBodies, docGhostBodies, isolatedBodies, isolatedInstances, shownBodies });
  placeOnFaceKeyRef.current = placeOnFace.handleKey;
  useStudioViewportDevHooks({
    model: { doc, bodies, fresh: bodiesFor === evaluated, massReady },
    view: { bodies: shownBodies, colors: bodyColors, viewport },
    input: { selection, active: active?.cmd.id ?? null, sketch: !!sketch, measure: !!measure, setSelection, setInstanceSel, setDirectSel, onPick },
    cage: cageEdRef,
  });

  const { scalarMaps: analysisScalarMaps, isoclines, mouldShown, mapLegend: analysisMapLegend, mapUnavailableReason, mapNote, dfmSummary } = useAnalysisMaps({ doc, evaluated, shownBodies, mapKind, rendering, sketch,
    previewBodies, viewport, engine, revision, lanes, mouldResult, setMouldResult, mouldSpread, halvesShownRef, viewBackend });

  const [simulationMode, setSimulationMode] = useState<'fea' | 'dynamics' | 'forming' | 'twin'>('fea');
  const [dynamicsTransforms, setDynamicsTransforms] = useState<Map<number, Float64Array> | null>(null);
  const [simulationOutcome, setSimulationOutcome] = useState<StudioSimulationOutcome | null>(null);
  const [simulationOverlayEnabled, setSimulationOverlayEnabled] = useState(true);
  const [feaDeformScale, setFeaDeformScale] = useState<number>(10);
  const [feaCustomLegendRange, setFeaCustomLegendRange] = useState<LegendRange | null>(null);
  const [feaProbePoint, setFeaProbePoint] = useState<readonly [number, number, number] | null>(null);
  const [twinReplayIndex, setTwinReplayIndex] = useState(12);
  useEffect(() => {
    setSimulationOutcome(null);
    setDynamicsTransforms(null);
    setFeaProbePoint(null);
    setFeaCustomLegendRange(null);
    resetSimulateAdvancedResults(docGeneration);
  }, [docGeneration]);
  useEffect(() => {
    if (workspace !== 'Simulate' || (simulationMode !== 'dynamics' && simulationMode !== 'forming')) {
      setDynamicsTransforms(null);
    }
  }, [workspace, simulationMode]);
  // When Undo/Redo removes FEA supports or loads (e.g. undoing Auto-Setup & Solve, #1812),
  // clear stale simulation outcome and viewport overlay so the UI reverts cleanly.
  useEffect(() => {
    const sim = doc.simulation;
    if (!sim || sim.fixedFaces.length === 0 || sim.loads.length === 0) {
      setSimulationOutcome(prev => (prev ? null : prev));
      setFeaProbePoint(prev => (prev ? null : prev));
    }
  }, [doc.simulation]);
  const commitSimulationStudy = useCallback((nextStudy: SimulationStudyDoc) => {
    const current = docNow.current;
    const prevStudy = current.simulation;
    // Display-field-only toggles (Von Mises / Displacement / Safety Factor) should not pollute the
    // CAD geometry Undo/Redo stack (#1511).
    const displayOnlyChange = Boolean(
      prevStudy
      && prevStudy.material === nextStudy.material
      && prevStudy.gravity === nextStudy.gravity
      && prevStudy.meshDivisions === nextStudy.meshDivisions
      && prevStudy.targetSafetyFactor === nextStudy.targetSafetyFactor
      && prevStudy.fixedFaces === nextStudy.fixedFaces
      && prevStudy.loads === nextStudy.loads
      && prevStudy.telemetryBindings === nextStudy.telemetryBindings
      && prevStudy.displayField !== nextStudy.displayField,
    );
    if (displayOnlyChange) {
      const updatedDoc: StudioDoc = { ...current, simulation: nextStudy };
      docNow.current = updatedDoc;
      setDocState(updatedDoc);
      return;
    }
    commit({ ...current, simulation: nextStudy }, false, false, true);
  }, [commit, docNow, setDocState]);
  const runSimulationSolve = useCallback((studyOverride?: SimulationStudyDoc) => {
    const currentDoc = docNow.current;
    const study = studyOverride ?? currentDoc.simulation;
    if (!study) {
      const errOutcome = {
        ok: false as const,
        message: 'Configure at least one Fixed Support and Force Load first.',
        errorKey: 'simulate.error.configureFirst' as const,
      };
      setSimulationOutcome(errOutcome);
      setToast({
        title: studioT(studioLocale, 'simulate.solveFea'),
        hint: studioT(studioLocale, errOutcome.errorKey),
        detail: '',
      });
      return;
    }
    if (study.loads.some(l => !Number.isFinite(l.magnitudeN) || l.magnitudeN <= 0)) {
      const errOutcome = {
        ok: false as const,
        message: 'Force magnitude must be a positive number (> 0 N).',
        errorKey: 'simulate.error.invalidForce' as const,
      };
      setSimulationOutcome(errOutcome);
      setToast({
        title: studioT(studioLocale, 'simulate.solveFea'),
        hint: studioT(studioLocale, errOutcome.errorKey),
        detail: '',
      });
      return;
    }
    const solvedDoc = studyOverride ? { ...currentDoc, simulation: studyOverride } : currentDoc;
    void import('../../../viewport/simulationFea').then(({ solveStudioSimulation }) => {
      const result = solveStudioSimulation(shownBodies, study);
      if (result.ok) {
        const stampedResult = stampStudioFeaResult(solvedDoc, {
          passesTargetSf: result.passesTargetSf,
          maxVonMisesMPa: result.fea.maxVonMisesMPa,
          minSafetyFactor: result.fea.minSafetyFactor,
        });
        setSimulationOutcome({ ...result, stampedResult });
        setSimulationOverlayEnabled(true);
        setToast({
          title: studioT(studioLocale, 'simulate.toast.solveCompleteTitle'),
          hint: studioT(studioLocale, 'simulate.toast.solveCompleteHint', {
            stress: result.fea.maxVonMisesMPa >= 100
              ? result.fea.maxVonMisesMPa.toFixed(1)
              : result.fea.maxVonMisesMPa.toFixed(2),
            sf: result.fea.minSafetyFactor.toFixed(2),
            disp: formatMapLegendValue(result.fea.maxDisplacementMM, 'mm'),
          }),
          detail: '',
          autoDismissMs: 4200,
        });
      } else {
        setSimulationOutcome(result);
        setToast({
          title: studioT(studioLocale, 'simulate.solveFea'),
          hint: result.errorKey ? studioT(studioLocale, result.errorKey) : result.message,
          detail: '',
        });
      }
    });
  }, [docNow, setToast, shownBodies, studioLocale]);
  const clearSimulationResults = useCallback(() => {
    setSimulationOutcome(null);
  }, []);

  const [digitalTwinSession, setDigitalTwinSession] = useState<DigitalTwinReplaySession | null>(null);
  const [digitalTwinScalarMaps, setDigitalTwinScalarMaps] = useState<ScalarMap[] | null>(null);
  useEffect(() => {
    if (workspace !== 'Simulate' || simulationMode !== 'twin') {
      setDigitalTwinSession(null);
      setDigitalTwinScalarMaps(null);
      return;
    }
    let cancelled = false;
    void import('../../../viewport/simulationDigitalTwin').then(
      ({ buildDigitalTwinReplaySession, buildDigitalTwinThermalScalarMap }) => {
        if (cancelled) return;
        const session = buildDigitalTwinReplaySession(shownBodies, doc.simulation?.telemetryBindings ?? []);
        setDigitalTwinSession(session);
        setDigitalTwinScalarMaps(
          session && simulationOverlayEnabled
            ? [buildDigitalTwinThermalScalarMap(session, twinReplayIndex)]
            : null,
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspace, simulationMode, shownBodies, doc.simulation?.telemetryBindings, simulationOverlayEnabled, twinReplayIndex]);

  const activeDisplayField = doc.simulation?.displayField ?? 'vonMises';
  const activeFeaScalarMaps = useMemo(() => {
    if (!simulationOutcome?.ok) return null;
    const baseMaps = simulationOutcome.scalarMapsByField?.[activeDisplayField] ?? simulationOutcome.scalarMaps;
    return applyScalarMapDeformationAndLegend(
      baseMaps,
      simulationOutcome.refinedDisplacements,
      feaDeformScale,
      feaCustomLegendRange,
    );
  }, [simulationOutcome, activeDisplayField, feaDeformScale, feaCustomLegendRange]);
  const [simulateSession] = useSimulatePanelSession();
  const feaOutcomeFresh = simulationOutcome?.ok && simulationOutcome.stampedResult
    ? (() => {
        const freshness = inputFreshnessOf(simulationOutcome.stampedResult, doc);
        if (freshness.state === 'current') return true;
        // Treat display-field-only changes or an in-flight auto-setup commit whose geometry/material
        // still matches the active doc as current so initial Von Mises legend mounts immediately (#1697).
        const geomChanged = freshness.changed.some(c => c === 'model' || c === 'material');
        if (geomChanged) return false;
        return Boolean(
          freshness.changed.length === 1
          && freshness.changed[0] === 'simulation'
          && simulationOutcome.resolvedFaces.fixed.length > 0
          && (doc.simulation?.fixedFaces.length ?? 0) === simulationOutcome.resolvedFaces.fixed.length,
        );
      })()
    : true;
  const advancedMapActive =
    workspace === 'Simulate'
    && simulationMode === 'fea'
    && simulationOverlayEnabled
    && simulateSession.advancedStudy !== 'static'
    && !!simulateSession.advancedScalarMap
    && !rendering
    && !drawing
    && !sketch;
  const feaMapActive =
    (workspace === 'Simulate' && simulationMode === 'fea' && simulationOverlayEnabled && !!simulationOutcome?.ok && feaOutcomeFresh && !rendering && !drawing && !sketch)
    || advancedMapActive;
  const twinMapActive = workspace === 'Simulate' && simulationMode === 'twin' && simulationOverlayEnabled && !!digitalTwinScalarMaps?.length && !rendering && !drawing && !sketch;
  const simulationMapActive = feaMapActive || twinMapActive;
  const scalarMaps = twinMapActive && digitalTwinScalarMaps
    ? digitalTwinScalarMaps
    : advancedMapActive && simulateSession.advancedScalarMap
      ? [simulateSession.advancedScalarMap]
      : feaMapActive && activeFeaScalarMaps
        ? activeFeaScalarMaps
        : analysisScalarMaps;
  const mapLegend = twinMapActive && digitalTwinScalarMaps && (viewBackend === 'webgpu' || viewBackend === 'cpu')
    ? digitalTwinScalarMaps[0] ?? null
    : advancedMapActive && simulateSession.advancedScalarMap && (viewBackend === 'webgpu' || viewBackend === 'cpu')
      ? simulateSession.advancedScalarMap
      : feaMapActive && activeFeaScalarMaps && (viewBackend === 'webgpu' || viewBackend === 'cpu')
        ? activeFeaScalarMaps[0] ?? null
        : analysisMapLegend;
  const mapScope = mapSourceScope({ shownBodies, sectionBodies, sectionExactShown, gpuSection });
  const instanceLooks = useInstanceLooks(doc, instanceBodies);
  const sectionDisplay = useStudioSectionDisplay({
    bodies, instancesPlaced, section, sketch, gpuSection, shownBodies, sectionBodies, sectionExactShown, sectionLive, active, dragSection,
    excludedInstances: excludedSectionInstances,
    units: doc.drawing?.units,
    hiddenBodies,
    isolatedBodies,
    isolatedInstances,
    instanceLooks,
    placed: {
      isolated: isolatedInstances, looks: instanceLooks, open: openIntent, currentModel: fresh && !busy && !workerFailure,
      ready: () => renderGeometryReady && !rendering && !drawing && !cutDraft && !instDrag && !stepsDisp && !assembly.draft,
      ownsModel: () => ownsEvaluatedSource() && shownDocNow.current === doc && markerNow.current === null
        && !shownVariant.current && !inPlaceNow.current && !project.opening() && !explodeStore.get(),
    },
  });
  const { sectionBox, sectionHatchOn, setSectionHatchOn, sectionOutlineOn, setSectionOutlineOn, sectionOutlineColor, setSectionOutlineColor, sectionOutlineWidth, setSectionOutlineWidth, hatchStep, sectionClip, sectionLiveView, sectionHatchLines, sectionDrag } = sectionDisplay;
  const sectionViews = useNamedSectionViews({
    doc,
    docGeneration,
    section,
    sectionHatchOn,
    sectionBox,
    setSection,
    setSectionHatchOn,
    setSectionFacePick,
    commitViews: commitSectionViews,
    disabledReason: (!fresh || busy || marker !== null || variants.showing || rendering || drawing || sketch || inPlace)
      ? 'Wait until active edits or preview finish before editing section views.'
      : undefined,
  });
  useStudioSectionOverlayDevHooks({
    section: { state: sectionState, display: sectionDisplay, gpu: gpuSection, exactShown: sectionExactShown, bodies: sectionBodies, excludedInstances: excludedSectionInstances },
    view: { viewport, shownBodies, alignPreviewBodies, editNode, offsets: animatedOffsets },
    overlays: { proposal: proposalOverlay, comparison: compareOverlay, tint: !!proposalTint }, setBenchCloud,
  });

  const filletPickedEdgeHighlight = readFilletPickedEdgeHighlight(filletPickedEdgeRequest, {
    active, doc, evaluated, commandDoc, bodies,
    available: fresh && !busy && ownsEvaluatedSource() && marker === null && !shownVariant.current && !inPlace
      && !section && !sketch && !ghost && !rendering && !drawing && !bodyDrag && !exploded && !jointTree && !instDrag
      && !cageEd.session && !routePreviewBodies && previewMode === 'none' && !workingComparison && !candidateReview?.shown
      && (shownBodies === drawnBodies || shownBodies === previewBodies)
      && !!filletPickedEdgeRequest && !!bodies[filletPickedEdgeRequest.edge.body] && !lookOf(doc, bodies[filletPickedEdgeRequest.edge.body]).hidden,
  });
  const filletBottleneckHighlight = useMemo(() => {
    if (!active || active.preview !== 'error' || !active.ctx.selection.edges.length) return null;
    if (active.fillet?.type !== 'edge' && active.cmd.id !== 'chamfer') return null;
    if (!shouldDiagnoseFilletBottleneck(active.error)) return null;
    const fieldKey = active.cmd.id === 'chamfer' ? 'distance' : 'radius';
    const requested = Number(active.values[fieldKey]);
    if (!Number.isFinite(requested) || requested <= 0) return null;
    const diag = diagnoseFilletBottleneck(active.ctx.bodies, active.ctx.selection.edges, requested);
    return diag && diag.segments.length > 0 ? diag.segments : null;
  }, [active]);
  const liveMeasurement = useLiveMeasurement({
    doc, bodies, targets: measure, current: fresh && !busy,
    placed: {
      available: (measure !== null || placedMeasureContext) && fresh && !busy && shownDoc === doc
        && !section && !exploded && !jointFk && !instDrag && !cutDraft && !stepsDisp && !isolatedInstances
        && !ghost && !candidateReview?.shown && !workingComparison && !previewBodies && !routePreviewBodies,
      evaluated: instanceBodies, sources: instanceSources, looks: instanceLooks,
    },
  });
  const activeTnpViewportSelection = useMemo(
    () =>
      resolveActiveTnpViewportSelection({
        bodies,
        tnpItems: tnpReviewState.items,
        tnpOpen: tnpReviewState.open,
        hoveredSelection: tnpHoverSelection,
      }),
    [bodies, tnpReviewState.items, tnpReviewState.open, tnpHoverSelection],
  );
  const tnpGhostTargets = useMemo(
    () =>
      buildTnpGhostTargets({
        doc: tnpReviewState.baseDoc ?? doc,
        bodies,
        tnpItems: tnpReviewState.items,
        tnpOpen: tnpReviewState.open,
        hoveredCandidate: tnpHoveredCandidate,
        refProblems,
      }),
    [tnpReviewState.baseDoc, doc, bodies, tnpReviewState.items, tnpReviewState.open, tnpHoveredCandidate, refProblems],
  );
  const rebindTnpGhost = useCallback(
    (action: TnpGhostReattachAction) => {
      if (action.kind === 'tnp-item') {
        rebindTnpCandidate(action.item, action.candidateRef);
      } else {
        void settleRef(action.problemIndex, action.candidateRef);
      }
    },
    [rebindTnpCandidate, settleRef],
  );

  measureInstances.current = liveMeasurement.placedSources;
  const viewportSelection = useViewportSelectionPresentation({
    scene: { current: fresh && !busy, unavailable: modelUnavailable, shown: shownBodies, drawn: drawnBodies, preview: previewBodies, hidden: hiddenBodies },
    command: { active, doc: commandDoc, canPick: !section && !sketch && !inPlace && !cageEd.session && !routePreviewBodies && !ghost && !rendering && !drawing && !bodyDrag && previewMode === 'none' },
    section: { doc, section, cutFrom: nextSerial(evaluated), sourceBodies: bodies, sourceKeys: sectionExact?.from, exactView: sectionExactShown && shownBodies === sectionBodies, showSelection: !!(section && sectionBodies && !sketch && !previewBodies), sourceEdges: liveMeasurement.picks ?? selection.edges },
    highlights: {
      replacement: finishEdgeEditor.previewEdges,
      hideSource: !!(routePreviewBodies || routePanelOpen || shownPreviewBodies || sketch),
      mateFaces: mateFaces ? assembly.highlight.faces : !active && !measure && !sketch && !section && stepConnVisuals?.baseFaces.length ? stepConnVisuals.baseFaces : null,
      source: activeTnpViewportSelection ?? shellFaceEditor.previewSelection ?? liveMeasurement.selection ?? selection,
    },
  });
  commandPickScope.current = viewportSelection.commandScope;

  const refShown = useMemo(() => { const set = readReferences(doc.references); return [...set.references.flatMap(r => placeReference(refLocal.get(r.id) ?? [], r.at)), ...keepoutBodies]; }, [doc.references, refLocal, keepoutBodies]);
  const ghostExtra = useMemo(() => (inPlace ? [...refShown, ...inPlace.context] : refShown), [refShown, inPlace?.context]);
  const viewBodies = useMemo(() => (ghostExtra.length ? [...shownBodies, ...ghostExtra] : shownBodies), [shownBodies, ghostExtra]);
  const sewCandidateShown = !!previewBodies?.length && shownBodies === previewBodies && !cageEd.session;
  const directDraftReady = placedMeasureContext && !section && !measure && !bodyDrag && !exploded && !jointTree && editNode === null
    && !instanceSel.length && !workingComparison && !candidateReview?.shown
    && !ghost && !previewBodies && !variants.showing && shownDoc === doc && fresh && !busy && !workerFailure
    && viewBodies === drawnBodies && sameMeshes(drawnBodies, bodies);
  const ownsDirectDraft = () => placedMeasureContextReady() && ownsEvaluatedSource() && !parameterEditNow.current && !project.opening();
  const bridge = useBridgeCurve({ model: { doc, evaluated, bodies, selection, directSelection: directSel, ready: directDraftReady }, engine, current: ownsDirectDraft, commit: (next, id) => { if (!commitDirect(next, [id])) return false; setSelection(emptySel); return true; } });
  const directFill = useDirectFill({ doc, selected: directSel, ready: directDraftReady && directReady, current: ownsDirectDraft, commit: (next, id) => commitDirect(next, [id]) });
  const viewportDirect = useMemo(() => {
    const items = sewPreviewDirect(directShown, active?.cmd.id, active?.ctx, sewCandidateShown);
    const projected = (previewProjectedCurves ?? projectedCurves).flatMap(c => c.display);
    return projected.length || bridge.preview.length || directFill.preview.length
      ? [...items, ...projected, ...bridge.preview, ...directFill.preview]
      : items;
  }, [directShown, projectedCurves, previewProjectedCurves, active?.cmd.id, active?.ctx, sewCandidateShown, bridge.preview, directFill.preview]);
  viewBodiesRef.current = viewBodies;
  sectionPickRef.current = viewportSelection.sectionPick;

  const sectionVertex = useStudioSectionVertex({
    model: { doc, evaluated, worker: workerSession }, state: sectionState, selection: viewportSelection, open: openIntent,
    view: { exactShown: sectionExactShown, shownBodies, sectionBodies, backend: viewBackend },
    available: () => fresh && !busy && !modelUnavailable && !workerFailure && !active && !measure && sectionFacePick === null && !sketch && !rendering && !drawing
      && marker === null && shownDoc === doc && !variants.showing && !inPlace && !doc.instances?.length && !doc.direct
      && !ghost && !workingComparison && !bodyDrag && !exploded && !cageEd.session && !routePreviewBodies,
    box: sectionBox, engine, nextRevision: () => revision.current++, projectOpening: () => project.opening(),
    live: owner => docNow.current === owner.doc && evaluatedRef.current === owner.evaluated && ownsEvaluatedSource()
      && sectionRef.current === owner.section && !sectionLive.get() && !activeStore.get() && !project.opening()
      && openIntent.current === owner.open && workerSessionNow.current === owner.worker,
  });
  sectionVertexActions.current = sectionVertex;

  const pinView = !rendering && !drawing && !sketch;
  const massPinView = pinView && previewMode === 'none';
  const pinReady = pinView && nativeVertexReady && shownDoc === doc && !workerFailure
    && !bodyDrag && !ghost && !workingComparison && !cageEd.session && !skel.session
    && !routePanelOpen && !previewBodies && !routePreviewBodies && !halvesShownRef.current
    && viewBodies === drawnBodies && sameMeshes(drawnBodies, bodies);
  const massPinIdle = !active && !measure && !directSel.length && !instanceSel.length;
  const [promotedVariables, setPromotedVariables] = useState<Record<string, PromotedMeasuredVariable>>({});
  useEffect(() => {
    setPromotedVariables(prev => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      const reconciled = reconcileMeasuredVariables({ doc, records: prev });
      const nextKeys = Object.keys(reconciled.records);
      if (
        nextKeys.length === keys.length &&
        nextKeys.every(k => prev[k]?.status === reconciled.records[k]?.status && prev[k]?.value === reconciled.records[k]?.value && prev[k]?.docRevision === reconciled.records[k]?.docRevision)
      ) {
        return prev;
      }
      return reconciled.records;
    });
  }, [doc]);

  const visibleSelection = useMemo(() => {
    if (!hiddenBodies.size && selection.bodies.every(b => b >= 0 && b < bodies.length)) {
      return selection;
    }
    const isVisibleBody = (bi: number) => bi >= 0 && bi < bodies.length && !hiddenBodies.has(bi);
    return {
      ...selection,
      bodies: selection.bodies.filter(isVisibleBody),
      faces: selection.faces.filter(f => isVisibleBody(f.body)),
      edges: selection.edges.filter(e => isVisibleBody(e.body)),
      ...(selection.vertices ? { vertices: selection.vertices.filter(v => isVisibleBody(v.body)) } : {}),
    };
  }, [selection, hiddenBodies, bodies.length]);

  const historyHandleOpen = openIntent.current, historyScope = workOwnership.current.scope;
  const currentHistorySource = () => docNow.current === doc && evaluatedRef.current === evaluated && ownsEvaluatedSource()
    && workerSessionNow.current === workerSession && openIntent.current === historyHandleOpen
    && markerNow.current === null && !shownVariant.current && !inPlaceNow.current;
  const liveEditDoc: StudioDoc = editNode !== null && previewNodes ? { ...doc, nodes: [...previewNodes] } : doc;
  const liveEditEvaluated: StudioDoc = editNode !== null && previewNodes ? { ...evaluated, nodes: [...previewNodes] } : evaluated;
  const { gizmo, handles: baseHandles, dragTransforms } = useStudioHistoryHandles({
    model: { doc: liveEditDoc, evaluated: liveEditEvaluated, bodies: shownPreviewBodies ?? bodies, selection: visibleSelection, marker, editNode },
    source: { commandDoc, engine, worker: workerSession, open: historyHandleOpen, scope: historyScope, variant: variants.showing, fresh, busy, instances: !!doc.instances?.length || !!instanceSel.length, inPlace: !!inPlace, nextRevision: () => revision.current++ },
    context: {
      sketch,
      rendering,
      drawing,
      measure,
      assemblyDraft: assembly.draft,
      instanceCount: instanceSel.length,
      snapStep,
      idleEditDisabled: workspace === 'Simulate' || workspace === 'Manufacture' || Boolean(toast?.inputPick) || unfoldedSheetKeys.size > 0,
    },
    enabled: {
      viewport: !cageEd.session && !skel.session && !section && previewMode === 'none',
      fillet: fresh && !busy && !workerFailure && marker === null && !variants.showing && !inPlace && !doc.instances?.length
        && !instanceSel.length && !directSel.length && !bodyDrag && !exploded && !ghost && !workingComparison
        && !candidateReview?.shown && !parameterEdit && !routePanelOpen && !routePreviewBodies,
    },
    ownership: {
      split: currentHistorySource, editor: () => editNodeNow.current === editNode && !nodeEditorDraft.current,
      idle: () => !activeStore.get() && !nodeEditorDraft.current, canChangeDocument,
      fillet: () => currentHistorySource() && shownDocNow.current === doc && bodiesRef.current === bodies
        && workOwnership.current.scope === historyScope && !workEditRefusal(workOwnership.current, historyScope)
        && editNodeNow.current === editNode && !sectionRef.current && !nodeEditorDraft.current
        && !parameterEditNow.current && !project.opening() && !referenceProblems.current.get(doc)?.length,
    },
    command: { active, ctx, setActive, handleDrag, previewFor, readActive: activeStore.get },
    drag: { bodyDrag, setBodyDrag },
    contactStop,
    lifecycle: { previewBodies, previewFor: previewFor.current, retirePreview: commandPreview.retire, clearApply: commandApply.clearApply },
  });

  // Clear active transform gizmo when Undo or Hide makes its target body hidden/removed (#1887).
  useEffect(() => {
    if (!active) return;
    if (active.cmd.id !== 'move' && active.cmd.id !== 'rotate' && active.cmd.id !== 'scale') return;
    const targetBodies = active.ctx.selection.bodies;
    if (targetBodies.length > 0 && targetBodies.every(bi => hiddenBodies.has(bi) || bi < 0 || bi >= bodies.length)) {
      commandPreview.retire();
      commandApply.clearApply();
      setActive(cur => (cur === active ? null : cur));
    }
  }, [active, hiddenBodies, bodies.length, commandPreview, commandApply, setActive]);

  const measurementReadouts = useStudioMeasurementReadouts({
    session: measurementSession,
    model: {
      doc,
      bodies,
      liveBodies: shownBodies,
      dragTransforms,
      isCurrent: () => docNow.current === doc && workerSessionNow.current === workerSession,
    },
    live: liveMeasurement,
    view: { showActive: !rendering && !sketch && (fresh || (measurementSession.measure !== null && measurementSession.measure.length === 0)), showPin: pinView, nativeReady: pinReady, meshCircleReady: pinReady && !exploded && !assembly.draft && !stepsDisp && !isolatedInstances, pickFilter },
    mass: { show: massPinView, idle: massPinIdle, material, selected: selection.bodies, current: fresh && shownDoc === doc && marker === null && !inPlace && !doc.instances?.length && !workerFailure, canPin: massPinView && massPinIdle && !busy && !selection.faces.length && !selection.edges.length && !selection.vertices?.length },
    onSaveDrivenDimension: (name, spec: DrivenDimensionSpec) => {
      if (!canChangeDocument()) return;
      const nextDoc: StudioDoc = { ...doc, drivenDimensions: { ...(doc.drivenDimensions ?? {}), [name]: spec } };
      if (commit(nextDoc, false)) {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'sessionToast.drivenDimSavedTitle', { name }), hint: studioT(locale, 'sessionToast.drivenDimSavedHint'), detail: '' });
      }
    },
    onPromoteMeasuredVariable: (rawName, value, label) => {
      if (!canChangeDocument()) {
        return { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
      const res = promoteMeasuredVariable(doc, {
        name: rawName,
        value,
        source: { kind: 'measurement', label },
      });
      if (!res.ok) return { error: res.error };
      if (!commit(res.doc, false)) {
        return { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
      setPromotedVariables(prev => ({ ...prev, [res.record.name]: res.record }));
      lateRefs.current.showLeftTab('specs');
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.measuredPromotedTitle', { name: res.record.name, value: String(res.record.value) }),
        hint: studioT(locale, 'sessionToast.measuredPromotedHint'),
        detail: '',
      });
      return { ok: true };
    },
    onSendMeasurementToAi: attachment => attachChatAttachments([attachment]),
    onDriveParallelFace: (nextDoc, targetMm) => {
      if (!canChangeDocument()) return false;
      const ok = commit(nextDoc, false);
      if (ok) {
        const rounded = Math.round(targetMm * 1000) / 1000;
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'measure.driveToastTitle', { value: String(rounded) }),
          hint: studioT(locale, 'measure.driveToastHint'),
          detail: '',
        });
      }
      return ok;
    },
    onApplyDrivingDistance: (nextDoc, targetMm, bodyLabel) => {
      if (!canChangeDocument()) return false;
      const ok = commit(nextDoc, false);
      if (ok) {
        const rounded = Math.round(targetMm * 1000) / 1000;
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'dim3d.appliedToastTitle', { body: bodyLabel || 'Body', value: String(rounded) }),
          hint: studioT(locale, 'dim3d.appliedToastHint'),
          detail: '',
        });
      }
      return ok;
    },
  });
  activeMeasurementAttachmentRef.current = measurementReadouts.activeMeasurementAttachment;
  const sketchTool = sketch?.tool;
  const usesNativeCrossings = sketchTool === 'rectangle' || sketchTool === 'polygon' || sketchTool === 'arc' || sketchTool === 'circle' || sketchTool === 'carc';
  const crossingEligible = usesNativeCrossings && fresh && !busy && shownDoc === doc && marker === null && !doc.instances?.length
    && !active && !rendering && !drawing && !section && previewMode === 'none' && !cageEd.session && !skel.session
    && !bodyDrag && !ghost && !workingComparison && shownBodies === drawnBodies;
  const crossingBodies = useMemo(() => {
    if (!crossingEligible) return undefined;
    if (!inPlace) return drawnBodies;
    // Include ghosted parent assembly bodies at their viewBodies offsets as sketch crossing/snap references during Edit in Place.
    return [...drawnBodies, ...refShown.map(() => undefined), ...inPlace.context];
  }, [crossingEligible, inPlace, drawnBodies, refShown]);
  // Keep active 3D solids crisp and opaque during sketching (only ghost extra in-place/reference context bodies).
  const sketchGhost = useMemo(() => new Set(ghostExtra.map((_, i) => shownBodies.length + i)), [shownBodies.length, ghostExtra]);
  const viewportGhost = useMemo(() => {
    if (!docGhostBodies.size) return sketchGhost;
    const next = new Set(sketchGhost);
    for (const i of docGhostBodies) next.add(i);
    return next;
  }, [sketchGhost, docGhostBodies]);

  const [mateDistancePreview, setMateDistancePreview] = useState<{ id: string; distance: number; transforms: ReadonlyMap<string, Float64Array> | null } | null>(null);
  useEffect(() => { setMateDistancePreview(null); }, [doc, assembly.selected]);
  const distanceMateHandle = useMemo(() => {
    if (
      active || sketch || section || rendering || drawing || assembly.draft || instDrag
      || baseHandles.length || !assembly.selected || previewMode !== 'none'
      || cageEd.session || skel.session || inPlace
    ) return null;
    return buildDistanceMateHandle({
      doc,
      mateId: assembly.selected,
      tableFor: assembly.tableFor,
      previewDistance: mateDistancePreview?.id === assembly.selected ? mateDistancePreview.distance : null,
      onDrag: (id, value, done) => {
        if (!done) {
          const transforms = distanceMatePreviewTransforms(doc, id, value, assembly.tableFor);
          setMateDistancePreview({ id, distance: value, transforms });
          return;
        }
        setMateDistancePreview(null);
        const why = assembly.edit(id, { distance: value });
        if (why) setToast({ title: studioT(loadStudioLocale(), 'toast.mateRefused'), hint: why, detail: '' });
      },
      onType: (id, value) => {
        setMateDistancePreview(null);
        const why = assembly.edit(id, { distance: value });
        if (why) setToast({ title: studioT(loadStudioLocale(), 'toast.mateRefused'), hint: why, detail: '' });
      },
    });
  }, [
    active, sketch, section, rendering, drawing, assembly, instDrag,
    baseHandles.length, previewMode, cageEd.session, skel.session, inPlace,
    doc, mateDistancePreview, setToast,
  ]);
  const smartDirectSpecs: readonly SmartDirectHandleSpec[] = useMemo(() => {
    void studioLocale;
    if (
      active || sketch || section || rendering || drawing || assembly.draft || instDrag
      || previewMode !== 'none' || cageEd.session || skel.session || inPlace
      || !fresh || busy || editNode !== null || workspace !== 'Design'
      || marker !== null || variants.showing || measure
      || Boolean(notice?.inputPick) || unfoldedSheetKeys.size > 0
    ) {
      return [];
    }
    // When clicking an existing Hole's face, yield to `idleEdit` (`holeHandles`) so the Hole's real
    // 2D center move puck (`c0+c1`) and diameter arrow (`dia`) appear instead of a sideways face-offset arrow.
    if (visibleSelection.faces.length === 1 && !visibleSelection.edges.length) {
      const pickedFeatureIdx = featureOfPick(visibleSelection, bodies, evaluated.nodes);
      if (pickedFeatureIdx !== null && evaluated.nodes[pickedFeatureIdx]?.kind === 'hole') {
        return [];
      }
    }
    if (!visibleSelection.bodies.length && !visibleSelection.faces.length && !visibleSelection.edges.length && !visibleSelection.vertices?.length) {
      return [];
    }
    const visibleCtx = visibleSelection === selection ? ctx : { ...ctx, selection: visibleSelection };
    return V02_DIRECT_MANIPULATION_DRIVER.resolveHandles(visibleCtx, smartEdgeMode, smartFaceMode);
  }, [
    active, sketch, section, rendering, drawing, assembly.draft, instDrag,
    previewMode, cageEd.session, skel.session, inPlace, fresh, busy, editNode,
    workspace, marker, variants.showing, measure, notice?.inputPick, unfoldedSheetKeys.size, ctx, selection, visibleSelection, smartEdgeMode, smartFaceMode, studioLocale,
  ]);

  const smartDirectHandles: FeatureHandle[] = useMemo(() => {
    if (!smartDirectSpecs.length) return [];
    const stepBase = snapStep > 0 ? Math.min(0.5, snapStep) : 0.5;
    return smartDirectSpecs.flatMap<FeatureHandle>(spec => {
      const baseCmd = commands.find(item => item.id === spec.commandId);
      if (!baseCmd) return [];
      const baseTargetCtx: Ctx = { ...ctx, selection: spec.targetSelection };
      const inverseQualified = spec.commandId === 'offset-face' && Boolean(probeClass1ParametricInverse(baseTargetCtx));
      if (!baseCmd.available(baseTargetCtx).ok && !inverseQualified) return [];
      const handleStep = spec.step || stepBase;
      const toValue = (start: number, mm: number) => snapHandleValue(
        start,
        mm,
        handleStep,
        spec.scale ?? 1,
        spec.min ?? -Infinity,
        spec.max ?? Infinity,
      );
      return [{
        id: spec.id,
        at: spec.at,
        dir: spec.dir,
        label: spec.label,
        value: spec.initialValue,
        unit: spec.unit,
        owner: baseCmd,
        editing: false,
        smartDirect: true,
        accent: spec.accent,
        hint: spec.hint,
        toValue,
        format: (v: number) => formatSmartDirectDragLabel(spec, v, studioLocale),
        onCancelDrag: () => {
          smartAutoCommitRef.current = null;
          cancel();
        },
        onDrag: (v: number, done: boolean, _v2?: number, draftMode?: unknown, shiftKey?: boolean) => {
          const resolved = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(spec, v, { shiftKey, done });
          const cmd = commands.find(item => item.id === resolved.commandId);
          if (!cmd) return;
          const targetCtx: Ctx = { ...ctx, selection: resolved.targetSelection };
          const canRunInverse = cmd.id === 'offset-face' && Boolean(probeClass1ParametricInverse(targetCtx));
          if (!cmd.available(targetCtx).ok && !canRunInverse) return;

          if (resolved.isNoOp) {
            commandPreview.retire();
            smartAutoCommitRef.current = null;
            if (done) {
              setActive(null);
            } else if (draftMode === 'click-open') {
              const defaults = cmd.defaults?.(targetCtx) ?? {};
              const clickPatch: Values = Object.fromEntries(
                Object.entries(resolved.valuesPatch).map(([k, val]) => [
                  k,
                  typeof val === 'boolean' ? (val ? 'yes' : 'no') : val,
                ]),
              );
              setActive({
                cmd,
                ctx: targetCtx,
                values: patchValues(cmd, targetCtx, defaults, { ...clickPatch, [resolved.valueKey]: resolved.value }),
                preview: 'input',
                error: undefined,
                clampedPreview: undefined,
              });
            } else {
              setActive(a =>
                a && a.cmd.id === cmd.id
                  ? {
                      ...a,
                      values: patchValues(a.cmd, a.ctx, a.values, { [resolved.valueKey]: resolved.value }),
                      preview: 'input',
                      error: undefined,
                      clampedPreview: undefined,
                    }
                  : null,
              );
            }
            return;
          }

          const defaults = cmd.defaults?.(targetCtx) ?? {};
          const patch: Values = Object.fromEntries(
            Object.entries(resolved.valuesPatch).map(([k, val]) => [
              k,
              typeof val === 'boolean' ? (val ? 'yes' : 'no') : val,
            ]),
          );
          let committedVal = resolved.value;
          const curActive = activeStore.get();

          if (cmd.id === 'extrude' && patch.op === 'cut' && Number.isFinite(Number(patch.h))) {
            const prevDepth =
              curActive && curActive.cmd.id === 'extrude' && curActive.values.op === 'cut'
                ? Number(curActive.values.h)
                : 0;
            const safe = avoidPlanarCutCylinderTangencyOnDrag({
              cmd,
              ctx: targetCtx,
              prevDepth,
              nextDepth: Number(patch.h),
            });
            patch.h = safe.depth;
            if (resolved.valueKey === 'h') {
              committedVal = safe.depth;
            }
          }

          // Keep the Active Command HUD open on Smart Direct drag release (no surprise auto-commit on mouse-up
          // and no silent drag wall) so the user can adjust Draft (`기울기`), Join/Cut/New body, or exact values
          // and confirm explicitly with Enter / Apply.
          setActive(prev => {
            if (prev && prev.cmd.id === cmd.id) {
              const unchanged = Object.entries(patch).every(([k, val]) => prev.values[k] === val);
              if (unchanged) return prev;
              return { ...prev, values: patchValues(prev.cmd, prev.ctx, prev.values, patch), preview: 'busy' };
            }
            return {
              cmd,
              ctx: targetCtx,
              values: patchValues(cmd, targetCtx, defaults, patch),
              preview: 'busy',
            };
          });
          smartAutoCommitRef.current = null;
        },
      }];
    });
  }, [smartDirectSpecs, snapStep, ctx, cancel, setActive, studioLocale]);

  const handles = useMemo(
    () => (smartDirectHandles.length
      ? smartDirectHandles
      : baseHandles.length
        ? baseHandles
        : distanceMateHandle
          ? [distanceMateHandle]
          : baseHandles),
    [smartDirectHandles, baseHandles, distanceMateHandle],
  );
  const mateDraftPreviewTransforms = useMemo(
    () => computeMateDraftPreviewTransforms(doc.instances, assembly.draft?.preview?.instances),
    [doc.instances, assembly.draft?.preview?.instances],
  );
  const effectiveCoupledTransforms = useMemo(() => {
    const mateTransforms = mateDistancePreview?.transforms ?? null;
    const layers = [coupledInstanceTransforms, mateTransforms, mateDraftPreviewTransforms].filter(
      (m): m is ReadonlyMap<string, Float64Array> => Boolean(m && m.size > 0),
    );
    if (layers.length === 0) return null;
    if (layers.length === 1) return layers[0]!;
    const merged = new Map<string, Float64Array>();
    for (const layer of layers) {
      for (const [k, v] of layer) merged.set(k, v);
    }
    return merged;
  }, [coupledInstanceTransforms, mateDistancePreview, mateDraftPreviewTransforms]);
  sectionBoxRef.current = sectionBox;
  const framedPatternSession = useRef<object | null>(null);
  const savedCameraBeforeAutoFrame = useRef<{ camera: ReturnType<NonNullable<typeof viewport.current>['getCamera']>; doc: StudioDoc } | null>(null);
  useEffect(() => {
    if (!active) {
      framedPatternSession.current = null;
      const saved = savedCameraBeforeAutoFrame.current;
      if (saved) {
        savedCameraBeforeAutoFrame.current = null;
        if (saved.doc === doc) {
          viewport.current?.setCamera(saved.camera);
        }
      }
      return;
    }
    const isDynamicScale = active.cmd.id === 'scale';
    if ((!isDynamicScale && framedPatternSession.current === active.ctx) || !previewBodies?.length) return;
    const box = patternAutoFrameBounds(
      active.cmd.id,
      bodies.flatMap(b => (b?.mesh?.bounds ? [b.mesh.bounds] : [])),
      previewBodies.flatMap(b => (b?.mesh?.bounds ? [b.mesh.bounds] : [])),
      handles.map(h => h.at),
    );
    if (!box) return;
    if (!savedCameraBeforeAutoFrame.current) {
      const currentCamera = viewport.current?.getCamera();
      if (currentCamera) savedCameraBeforeAutoFrame.current = { camera: currentCamera, doc };
    }
    framedPatternSession.current = active.ctx;
    if (isDynamicScale) {
      viewport.current?.fitIfOffscreen?.(box);
    } else {
      viewport.current?.fit(box);
    }
  }, [active, bodies, previewBodies, handles, doc]);
  const cameraEye = (): Vec3 | null => {
    const c = viewport.current?.getCamera(); if (!c) return null;
    const cp = Math.cos(c.pitch);
    return [c.target[0] + c.distance * cp * Math.cos(c.yaw), c.target[1] + c.distance * cp * Math.sin(c.yaw), c.target[2] + c.distance * Math.sin(c.pitch)];
  };
  const mapHoverOwner = useMemo(() => (fresh && (previewMode === 'analysis' || simulationMapActive) && mapLegend && scalarMaps?.length ? {} : null),
    [doc, evaluated, fresh, previewMode, simulationMapActive, mapKind, scalarMaps, mapLegend, shownBodies, hiddenBodies, viewBackend, animatedOffsets, dragTransforms, sectionClip, mapScope]);
  const { store: mapHoverStore, setHover: setMapHover } = useOwnedScalarHoverStore(mapHoverOwner);
  const rowHoverStore = useMemo(() => createValueStore<number | null>(null), []);
  const setRowHover = rowHoverStore.set;

  const groupMoveBlocked = !fresh || busy || !renderGeometryReady || project.opening()
    || (doc.instances ?? []).some(i => !assembly.tableFor(i.id)) || assembly.problems.length
    ? 'Wait for the current assembly evaluation and resolve its mate errors.'
    : shownDoc !== doc || marker !== null || inPlace || jointTree || exploded || stepsDisp || cutDraft || workingComparison
      || section || previewMode !== 'none' || routePanelOpen || isolatedInstances
      ? 'Return to the current master Model without a pose, section, isolation or step preview to move parts.' : null;
  const { panel: nestedPartPanel, diagnosis: faceDiagnosis } = useStudioNestedPartInspector({
    model: { doc, shown: shownDoc, evaluate: evaluateVersion, workerSession },
    instances: { selection: instanceSel, bodies: instanceBodies, sources: instanceSources },
    view: { rendering, drawing, sketching: !!sketch, measuring: !!measure, cutting: !!cutDraft },
    approval: { enabled: approvalAttachmentsEnabled, working: marker === null, chatRunning, project: project.view.store, owner: () => (project.opening() ? undefined : openIntent.current), openChat: () => setChat(true) },
    placementEdit: meshAssembly.plan && shownDoc === doc && marker === null && !inPlace && !workingComparison
      ? { hosts: meshAssembly.plan.hosts, commit: commitInstances } : undefined,
    onEditHostInPlace: !inPlace ? startInPlace : undefined,
  });
  const viewportInstanceSel = useMemo(() => meshAssembly.plan
    ? [...viewportInstanceSelection(instanceSel.filter(id => !meshAssembly.plan?.hosts.has(id.split('/')[0])), host => instanceBodies.get(host)),
      ...instanceSel.filter(id => meshAssembly.plan?.hosts.has(id.split('/')[0]))]
    : viewportInstanceSelection(instanceSel, host => instanceBodies.get(host)), [instanceSel, instanceBodies, meshAssembly.plan]) as string[];
  const { threads, instancesStepped, hasInstances } = useViewportBodyDetails({
    doc, nodes: evaluated.nodes, bodies, instances: instancesShown, instanceBodies, looks: instanceLooks,
    display: { rendering, previewBodies, steps: stepsDisp },
    section: { view: section, cpu: cpuInstanceSection, showHatch: sectionHatchOn, spacing: hatchStep, excludedInstances: excludedSectionInstances },
  });

  const distanceMatePreview = ghost?.placed?.kind === 'ready' && !!ghost.placed.distanceMate;
  const jointPosePreview = useSyncExternalStore(poseStore.subscribe, () => distanceMatePreview && Object.values(poseStore.get()).some(value => value !== 0));
  const placedPreviewEnabled = !section && !rendering && !drawing && !cutDraft && !instDrag && !assembly.draft && !stepsDisp && !cageEd.session && !sketch && !active
    && (!distanceMatePreview || (!exploded && !jointPosePreview && !joints.jointPlaying && !motion));
  const versionsVisible = !inPlace && !rendering && !drawing && !sketch && !active;
  const openProposals = doc.proposals?.filter(p => p.status === 'open').length ?? 0, decidedProposals = (doc.proposals?.length ?? 0) - openProposals;
  const chatColumnShown = columnShown(chat, openProposals, decidedProposals, decidedShown);
  const chatShownWidth = chatColumnShown ? layout.chatShown : 0;
  const leftPanelHidden = drawing;
  const leftPanelMaxWidth = computeMaxLeftPanelWidth({ windowWidth: layout.windowWidth, chatShownWidth });
  const leftPanelEffectiveWidth = computeEffectiveLeftPanelWidth({
    desiredWidth: layout.leftPanelWidth,
    windowWidth: layout.windowWidth,
    chatShownWidth,
  });
  const leftPanelWidth = leftPanelHidden ? 0 : (browserOpen ? leftPanelEffectiveWidth : LEFT_STRIP);
  const dockHidden = drawing && !stepAsk && !routePanelOpen;
  const dockDocked = !dockHidden && layout.dockDocked(chatShownWidth, leftPanelWidth);
  dockDockedRef.current = dockDocked;
  useEffect(() => {
    if (!measurementFocus) return;
    const panel = document.querySelector<HTMLElement>('aside[aria-label="Measurement"], aside[aria-label="Pinned measurement"]');
    const target = panel?.querySelector<HTMLElement>('[data-measure-focus]') ?? panel;
    target?.focus(); target?.scrollIntoView({ block: 'nearest' });
    setMeasurementFocus(false);
  }, [measurementFocus, layout.dockSheet, setMeasurementFocus]);

  const candidateView = placedPreviewEnabled && fresh && marker === null && !ghost && !workingComparison;
  const reviewView = candidateView && !inPlace && !variantsOpen && !bomOpen && !libraryOpen && !paramsOpen && !stepAsk && !routePanelOpen;
  const { candidateAvailable, hideCandidatePreview, toggleCandidatePreview, placedProposal, viewportInstances, viewportPlacements } = usePlacedCandidatePreview({
    candidate: candidateReview, setCandidate: setCandidateReview, reviewView, showInVersions: versionsVisible && candidateView,
    dockVisible: (dockDocked && !layout.dockCollapsed) || layout.dockSheet, localCandidateView,
    instances: instancesStepped, placements: instancesPlaced, isolatedInstances,
    proposal: placedPreviewEnabled && ghost?.after && ghost.placed?.kind === 'ready' ? ghost.placed : undefined,
    reviewTaskRun, setToast,
  });
  const placedSnapsEligible = sketch?.tool === 'rectangle' && sketch.editNode === undefined && !sketch.base
    && fresh && !busy && shownDoc === doc && marker === null && !inPlace && !active && !rendering && !drawing
    && !section && previewMode === 'none' && !cageEd.session && !skel.session && !bodyDrag && !ghost && !workingComparison
    && !cutDraft && !doc.assemblyCuts?.length && !assembly.draft && !instDrag && !stepsDisp && !isolatedInstances && !placedProposal;
  const placedSketchSnaps = useMemo(() => (placedSnapsEligible && viewportInstances.length ? {
    sources: acceptedPlacedSketchSnaps(doc, instanceBodies, instanceSources, viewportInstances),
    current: () => docNow.current === doc && workerSessionNow.current === workerSession,
  } : undefined), [placedSnapsEligible, viewportInstances, doc, instanceBodies, instanceSources, workerSession]);

  return {
    viewportInstances, viewBodies, drawnBodies, animatedOffsets, viewportInstanceSel, feaMapActive, setFeaProbePoint, bridge, viewportSelection, liveMeasurement, placedProposal, rowHoverStore, viewportDirect, scalarMaps, mouldShown, dragTransforms, shownBodies, refShown, sectionClip, hasInstances, setMapHover, setSimulationOverlayEnabled, hiddenBodies, docGhostBodies, instanceLooks, dockHidden, dockDocked, measurementReadouts, setRowHover, leftPanelWidth, leftPanelEffectiveWidth, leftPanelMaxWidth, leftPanelHidden, isolatedBodies, bodyOpacities, viewportGhost, smartDirectSpecs, filletPickedEdgeHighlight, filletBottleneckHighlight, placeOnFace, usesNativeCrossings, crossingBodies, placedSketchSnaps, sketchGhost, versionsVisible, candidateAvailable, hideCandidatePreview, toggleCandidatePreview, promotedVariables, nestedPartPanel, faceDiagnosis, groupMoveBlocked, effectiveCoupledTransforms, directFill, tnpGhostTargets, rebindTnpGhost, bodyColors, bodyMaterials, bodyLookKeys, faceColors, placeSkip, isoclines, mapLegend, mapUnavailableReason, mapNote, dfmSummary, mapScope, mapHoverOwner, mapHoverStore, simulationMode, setSimulationMode, advancedStudy: simulateSession.advancedStudy, simulationOutcome, simulationOverlayEnabled, feaDeformScale, setFeaDeformScale, feaCustomLegendRange, setFeaCustomLegendRange, feaProbePoint, dynamicsTransforms, setDynamicsTransforms, digitalTwinSession, twinReplayIndex, setTwinReplayIndex, commitSimulationStudy, runSimulationSolve, clearSimulationResults, sectionViews, sectionHatchOn, setSectionHatchOn, sectionOutlineOn, setSectionOutlineOn, sectionOutlineColor, setSectionOutlineColor, sectionOutlineWidth, setSectionOutlineWidth, sectionBox, sectionLiveView, sectionHatchLines, sectionDrag, cameraEye, sectionVertex, threads, gizmo, handles, viewportPlacements, distanceMatePreview, placedPreviewEnabled, openProposals, decidedProposals, chatColumnShown, reviewView,
  };
}

export type StudioSimulationAndHandles = ReturnType<typeof useStudioSimulationAndHandles>;
