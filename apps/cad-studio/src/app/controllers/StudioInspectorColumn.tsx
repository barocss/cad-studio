import { Profiler, Suspense, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { featureLabel, fmt } from '@barocss/cad-model/doc';
import { pointsBounds } from '../../skeleton/skeletonBounds';
import { extractClosed3DSkeletonLoopCurves } from '../../skeleton/skeletonPlanarLoop';
import { SKETCH3D_COMMAND } from '../../skeleton/useSkeletonEditor';
import { defaultPbrForMaterial } from '../../viewport/renderAppearanceResolve';
import { lookKey, lookKeyChain, lookOf, ownLookKey, refOf } from '@barocss/cad-model/app';
import {
  readDocCamCustomTools,
  readDocCamOperations,
  withDocCamSetup,
  withDocCamStock,
} from '../../cam/camDocSetup';
import { extractCamDocFeatures } from '../../cam/camDocFeatures';
import { evaluateConstructionPlaneNode } from '@barocss/cad-model/engine';
import { brepsForDoc } from '../../viewport/constructionPlaneGeometry';
import { hasImportedStepAssembly } from '@barocss/cad-model/assembly';
import {
  classifySketchPlanePreset,
  repositionSketchPlaneInDoc,
  resolveSketchNodePlane,
  type SketchPlanePreset,
} from '../splitToolPicker';
import { rotateSketchInDoc, scaleSketchInDoc } from '../sketchSpatialTransform';
import { Input } from '@/components/ui/input';
import type { Appearance, SketchNode } from '@barocss/cad-model/doc';
import { sketchShapes, type SketchState } from '@barocss/cad-model/sketch';
import type { CanvasVectorTool } from '../../sketch/canvasVectorNetwork';
import { getSketchShapes } from '../../sketch/sketch2dTransform';
import { commands, selectedBodies } from '@barocss/cad-model/app';
import { convertBodiesToInstances } from '../../assembly/convertBodiesToInstances';
import { useSyncSolvedAssemblyStore } from '../../assembly/useSolvedAssemblyState';
import { renderKeysOf, singleTop } from '../../assembly/nestedSelection';
import { selectedInstanceActions } from '../../assembly/selectedInstanceActions';
import { onBlockRender } from '../../devRenders';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../../i18n/fieldsRibbonI18n';
import { ToolIconButton } from '@/components/ui/tool-button';
import { Icon } from '../../ui/atoms';
import { SilentLazyBoundary, lazyNamed } from '../resilientLazy';
const loadNamedSectionViews = () => import('../../ui/NamedSectionViews');
const loadReferenceCanvasPanel = () => import('../../ui/ReferenceCanvasPanel');
const loadStepAssemblyCheckPanel = () => import('../../ui/StepAssemblyCheckPanel');
const loadCotsPhysicalOverrideControls = () => import('../../ui/CotsPhysicalOverrideControls');
import { InterferenceInspector } from '../../ui/MeasurementInspector';
const NamedSectionViews = lazyNamed(loadNamedSectionViews, 'NamedSectionViews');
import { RebuildPanel } from '../../ui/RebuildPanel';
import { SelectionInspector } from '../../ui/SelectionInspector';
import { dispatchHeroContextAction, type ContextPrimaryActionId } from '../../ui/featureHeroModel';
import {
  findDependentOpenPathSweeps,
  findDependentOpenPathSweepsBySkeleton,
  hasOpenPathInSketchState,
  hasSweepableShapeInSketchState,
  isClosedProfileSketchNode,
  isSweepPathClosed,
  listClosedProfileSketchOptions,
  readOpenPathSweepMeta,
  resolveOriginatingOpenPathSweep,
  resolveSelectedOpenPathSweepTarget,
} from '../../sketch/openPathSweepBridge';
import { supportsPlacedBoxSnapRotation } from '../../viewport/placedBoxSnap';
import { buildMakerStarterDoc } from '../quickstartTemplates';
import { NO_INSTANCES, PALETTE_EXTRA } from '../studioConstants';
import { resolveInspectorSurface } from '../workspaceIa';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import { RobotXmlPasteImport } from '../../robot/RobotXmlPasteImport';
import { useStoreValue } from '../../state/valueStore';
import type { InterferenceBox3D } from '../../assembly/liveJointInterference';
import type { StudioSessionController } from './useStudioSessionController';

import { Button } from '@/components/ui/button';
const loadHistoryFeatureEditor = () => import('../../ui/HistoryFeatureEditor');
const loadOpenPathSweepCard = () => import('../../ui/OpenPathSweepCard');
const loadStudioSketchInspector = () => import('../../ui/StudioSketchInspector');
const loadSketchTransformPanel = () => import('../../ui/SketchTransformPanel');
const loadInstanceInspector = () => import('../../ui/InstanceInspector');
const loadSelectedInstancesPanel = () => import('../../ui/SelectedInstancesPanel');
const loadAssemblyStepsPanel = () => import('../../ui/AssemblyStepsPanel');
const loadMatePanel = () => import('../../ui/MatePanel');
const BomPanel = lazyNamed(() => import('../../ui/BomPanel'), 'BomPanel');
const HistoryFeatureEditor = lazyNamed(loadHistoryFeatureEditor, 'HistoryFeatureEditor');
const InstanceInspector = lazyNamed(loadInstanceInspector, 'InstanceInspector');
const SelectedInstancesPanel = lazyNamed(loadSelectedInstancesPanel, 'SelectedInstancesPanel');
const OpenPathSweepCard = lazyNamed(loadOpenPathSweepCard, 'OpenPathSweepCard');
const ClearancePanel = lazyNamed(() => import('../../viewport/ClearancePanel'), 'ClearancePanel');
const loadRobotInspector = () => import('../../robot/RobotInspector');
const loadGravityExperimentPanel = () => import('../../ui/GravityExperimentPanel');
const RobotInspector = lazyNamed(loadRobotInspector, 'RobotInspector');
const AssemblyCutHud = lazyNamed(() => import('../../ui/AssemblyCutHud'), 'AssemblyCutHud');
const AssemblyStepsPanel = lazyNamed(loadAssemblyStepsPanel, 'AssemblyStepsPanel');
const BridgeCurvePanel = lazyNamed(() => import('../../ui/BridgeCurvePanel'), 'BridgeCurvePanel');
const CagePanel = lazyNamed(() => import('../../ui/CagePanel'), 'CagePanel');
const DirectFillPanel = lazyNamed(() => import('../../ui/DirectFillPanel'), 'DirectFillPanel');
const DirectInspector = lazyNamed(() => import('../../ui/DirectInspector'), 'DirectInspector');
const GravityExperimentPanel = lazyNamed(loadGravityExperimentPanel, 'GravityExperimentPanel');
const InsetSourceReview = lazyNamed(() => import('../../ui/InsetSourceReview'), 'InsetSourceReview');
const KicadPcbPanel = lazyNamed(() => import('../../ui/KicadPcbPanel'), 'KicadPcbPanel');
const loadLibraryPanel = () => import('../../ui/LibraryPanel');
const loadManufactureWorkspacePanel = () => import('../../ui/ManufactureWorkspacePanel');
const LibraryPanel = lazyNamed(loadLibraryPanel, 'LibraryPanel');
const ManufactureWorkspacePanel = lazyNamed(loadManufactureWorkspacePanel, 'ManufactureWorkspacePanel');
const SimulateWorkspacePanel = lazyNamed(() => import('../../ui/SimulateWorkspacePanel'), 'SimulateWorkspacePanel');
const MatePanel = lazyNamed(loadMatePanel, 'MatePanel');
const MidpointSketchReview = lazyNamed(() => import('../../ui/MidpointSketchReview'), 'MidpointSketchReview');
const ReferenceCanvasPanel = lazyNamed(loadReferenceCanvasPanel, 'ReferenceCanvasPanel');
const StepAssemblyCheckPanel = lazyNamed(loadStepAssemblyCheckPanel, 'StepAssemblyCheckPanel');
const SkeletonPanel = lazyNamed(() => import('../../ui/SkeletonPanel'), 'SkeletonPanel');
const StudioSketchInspector = lazyNamed(loadStudioSketchInspector, 'StudioSketchInspector');
const SketchTransformPanel = lazyNamed(loadSketchTransformPanel, 'SketchTransformPanel');
const VariantsPanel = lazyNamed(() => import('../../ui/VariantsPanel'), 'VariantsPanel');
const RenderPanel = lazyNamed(() => import('../../ui/RenderPanel'), 'RenderPanel');
const loadAssemblySdkInspectorSection = () => import('../../ui/AssemblySdkInspectorSection');
const AssemblySdkInspectorSection = lazyNamed(loadAssemblySdkInspectorSection, 'AssemblySdkInspectorSection');

/**
 * Single-purpose Right Contextual Inspector (#934):
 * Uses `resolveInspectorSurface` so only the active selection editor, workspace panel,
 * or command HUD renders at a time — eliminating stacked vertical scroll walls.
 */
/** Local-draft numeric input for 3D sketch origin X/Y/Z (mm) that commits on Enter/Blur rather than per-keystroke (#1794). */
function SketchOriginAxisInput({
  axisName,
  value,
  onCommit,
}: {
  readonly axisName: 'X' | 'Y' | 'Z';
  readonly value: number;
  readonly onCommit: (nextValue: number) => void;
}) {
  const rounded = Math.round(value * 100) / 100;
  const [draft, setDraft] = useState<string>(String(rounded));
  const [focused, setFocused] = useState(false);
  const committedRef = useRef<number>(rounded);
  useEffect(() => {
    committedRef.current = rounded;
    if (!focused) setDraft(String(rounded));
  }, [rounded, focused]);
  const commitDraft = () => {
    const parsed = Number(draft.trim());
    if (!Number.isFinite(parsed)) {
      setDraft(String(committedRef.current));
      return;
    }
    const clean = Math.round(parsed * 100) / 100;
    if (Math.abs(clean - committedRef.current) > 1e-6) {
      committedRef.current = clean;
      onCommit(clean);
    }
    setDraft(String(clean));
  };
  return (
    <Input
      type="number"
      step={1}
      className="h-7 px-1.5 text-[12px]"
      aria-label={`${axisName} (mm)`}
      data-sketch-origin-axis={axisName.toLowerCase()}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={e => setDraft(e.currentTarget.value)}
      onBlur={() => {
        setFocused(false);
        commitDraft();
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commitDraft();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setDraft(String(committedRef.current));
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function StudioInspectorColumn({
  c,
  showSecondaryTools = true,
  selectedSketchShapeIndices = [],
  onChangeSelectedSketchShapes,
  onUpdateSketchTransform,
  onSketchTransformNotify,
  onRequestSketchPathEdit,
  canvasVectorMode,
  onChangeCanvasVectorMode,
  sketchParametricProfile,
  selectedClearancePairKey,
  onSelectClearancePair,
  robotComOverlay,
  onHighlightInterference,
}: {
  c: StudioSessionController & { hud?: ReactNode; hudInInspector?: boolean };
  showSecondaryTools?: boolean;
  selectedSketchShapeIndices?: readonly number[];
  onChangeSelectedSketchShapes?: (indices: readonly number[]) => void;
  onUpdateSketchTransform?: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
  onSketchTransformNotify?: (title: string, hint?: string) => void;
  onRequestSketchPathEdit?: (index: number) => void;
  canvasVectorMode?: CanvasVectorTool | null;
  onChangeCanvasVectorMode?: (mode: CanvasVectorTool | null) => void;
  sketchParametricProfile?: ComponentProps<typeof StudioSketchInspector>['parametricProfile'];
  selectedClearancePairKey?: string | null;
  onSelectClearancePair?: (pairKey: string | null) => void;
  robotComOverlay?: { enabled: boolean; onToggle(): void };
  onHighlightInterference?: (boxes: readonly InterferenceBox3D[] | null) => void;
}) {
  const t = useStudioT();
  const {
    doc, docNow, evaluated, evaluatedRef, bodies, bodiesRef, fresh, busy, massReady,
    fileName, effectiveTopBarFileName, docGeneration, workerSession, workerSessionNow, markerNow, inPlaceNow, shownVariant,
    openIntent, engine, revision, viewport, selection, instanceSel, directSel,
    workspace, drawing, sketch, active, editNode,
    bomOpen, setBomOpen, rebuildOpen, setRebuildOpen, variantsOpen, setVariantsOpen,
    libraryOpen, setLibraryOpen, paramsOpen,
    stepsShown, stepsPanel,
    render, renderGeometryReady, renderShots, commitRender, exportImage, fov, setFov,
    measurementReadouts, cutDraft, cutEditor, nestedPartPanel, groupMoveBlocked,
    canChangeDocument, commit, commitInstances, commitParts, commitAssembly, commitDirect,
    commitFitTables, pushUndo, clearRedo, setDoc, setDirty, setSelection, setInstanceSel, setDirectSel,
    setEditNode, setActive, setToast, variants, rebuildStore, effectiveDisplayMode, viewDisplay,
    modelExports, assembly, bearingEditor, setInstanceEdit, instDrag,
    instanceBodies, placedBusy, pickInstanceRow, patternEdit, startInPlace, robotMotion, videoBusy, recordVideo,
    playbackMetricBindings, setPlaybackMetricBindings, playbackMetricMeasurements, playbackMetricSources,
    bridge, directFill, poleEditor, directCurveVisible, directCurvature, start,
    interference, cageInputActive, cageEd, sketch3dInputActive, skel,
    skeletonItems, skeletonSel, toggleSkeletonHidden, openSkeletonEditor,
    material, setMaterial, showBox, setShowBox, inertiaAt, setInertiaAt,
    sketchSession, loadBendTable, setFlatView, unfoldedSheetKeys, toggleSheetUnfold3D, setCutListView, separate,
    vertexExtrude, matchBoxDimensions, edgeInspection,
    commandDoc, ctx, effectiveParameters, discardFeatureDraft, replaceRevolveAxis, startRevolveAxisReplacement,
    editPivotFace, parameterEdit, applyRoundedInsetEdit, insetSource, insetRelink,
    insetReview, midpointReview, midpointSketch, cancelNativeReview,
    stageFeatureCandidate, publishFilletStations, replacementEndpointLocations,
    historyEndpointLocations, historyAlign, nodeEditorPreview, oppositeRadiusPreview, readAlignHistoryTargets,
    heldDraftFace, shellFaceEditor, shellFaceReplacement, finishEdgeEditor, edgeReplacement,
    reportNodeEditorDraft, deleteNode, toggleSuppress, deleteSelection, closeHistoryEditor, discardDirectCandidateRef,
    nodeEditorDraft, bearingEditScope, ownsEvaluatedSource,
    constraintInspection, sketchGeneration, objectSnapKinds, setObjectSnapKinds,
    usesNativeCrossings, placedSketchSnaps, setSketch, featureDiagnostic,
    activeDomainPacks, toggleDomainPack, manufactureTab, selectManufactureTab,
    printOptions, commitPrintPreview, commitPrintDirection, printState, printReason, printWarnings, printScopeHint,
    applyPrintFace, resetBodyPrintFace, printFaceControls, printPlacement, printPrinterControls, customPrinters,
    camOptions, patchCam, camState, camReason,
    askStlExport, exportThreeMf, mapKind, setMapKind, setMapHover, setMouldSpread,
    simulationMode, setSimulationMode, simulationOutcome, simulationOverlayEnabled, setSimulationOverlayEnabled,
    feaDeformScale, setFeaDeformScale, setFeaCustomLegendRange, feaProbePoint, setFeaProbePoint,
    setDynamicsTransforms,
    digitalTwinSession, twinReplayIndex, setTwinReplayIndex,
    commitSimulationStudy, runSimulationSolve, clearSimulationResults,
    previewMode, clearanceNear, setClearanceNear, clearanceDisplay, clearanceReason, clearanceLabels,
    clearanceDoc, clearanceMotions, clearanceStampedResult,
    stepAsk, routePanelOpen, sectionViews, referenceCanvases,
    pcbStepManifest, setPcbStepManifest, pcbFitSpec, setPcbFitSpec,
    pcbFitOverlayEnabled, setPcbFitOverlayEnabled, pcbEnclosureFitReport,
    pcbFitValidity, pcbRevisionCandidate, pcbRevisionBusy, pcbRevisionError,
    pcbRevisionResolution, pcbRevisionDiff, loadPcbRevisionFile, loadPcbRevisionManifest,
    clearPcbRevisionCandidate, setPcbRevisionTarget, confirmPcbRevisionOriginOffset,
    setPcbRevisionComponentIdentity, clearPcbRevisionResolution, applyPcbRevision,
    rerunPcbFitInspection,
  } = c;
  const manualExplodeOffsets = useStoreValue(robotMotion.manualExplodeStore);

  // Scroll the right inspector panel back to top whenever entering feature re-edit (#1794).
  useEffect(() => {
    if (editNode === null) return;
    const scroller = document.querySelector<HTMLElement>('[data-inspector-scroll="true"], .studio-inspector-scroll, .insp-scroll');
    if (scroller) scroller.scrollTop = 0;
  }, [editNode]);

  const hasAbsorbedHud = Boolean(c.hudInInspector && active && c.hud);
  const surface = resolveInspectorSurface({
    workspace,
    hasActiveCommand: hasAbsorbedHud,
    stepAsk: !!stepAsk,
    routePanelOpen,
    hasInsetReview: !!insetReview,
    hasMidpointReview: !!midpointReview,
    sketching: Boolean(sketch && !c.quickDraw.session),
    bomOpen,
    rebuildOpen,
    variantsOpen,
    libraryOpen,
    hasMeasurement: measurementReadouts.hasActiveMeasurement || Boolean(c.measure),
    hasCutDraft: !!cutDraft,
    cageActive: !!(cageInputActive && cageEd.session && doc.nodes[cageEd.session.node]),
    skeletonActive: !!(sketch3dInputActive && skel.session),
    hasBridgeActive: !!bridge.shown,
    hasDirectFillActive: !!directFill.shown,
    hasDirectSelection: directSel.length > 0 && !!doc.direct,
    hasInterference: !!(interference.result && fresh),
    stepsShown,
    hasNestedPart: !!nestedPartPanel,
    instanceSelectionCount: instanceSel.length,
    hasAssemblyDraft: !!assembly.draft,
    roboticsPackActive: activeDomainPacks.has('robotics'),
    hasJointTree: !!robotMotion.jointTree,
    clearanceActive: previewMode === 'clearance',
  });

  const activeDocumentDisplayName = effectiveTopBarFileName || fileName;

  useSyncSolvedAssemblyStore({
    doc,
    bodies,
    name: activeDocumentDisplayName,
    jointFk: robotMotion.jointFk,
    defaultMaterialId: c.material,
    enabled:
      workspace === 'Assemble'
      || surface === 'bom'
      || surface === 'robot'
      || surface === 'interference'
      || (doc.instances?.length ?? 0) > 0,
  });

  const selectedFlatBody = surface === 'manufacture'
    ? selectedBodies(selection).map(i => bodies[i]).find(b => b?.flat)
    : undefined;
  const firstSheetBody = surface === 'manufacture'
    ? (selectedFlatBody ?? bodies.find(b => b.flat))
    : undefined;
  const hasFrameBody = surface === 'manufacture' && doc.nodes.some(n => n.kind === 'frame' || n.kind === 'frame-member');

  // Preload frequently used lazy inspector panels on idle so entering Sketch, Assemble Library,
  // or switching from Drawing Undo into Manufacture never flashes "Loading workspace…" or hits stale chunks (#168, #474, #621).
  useEffect(() => {
    const preload = () => {
      void loadStudioSketchInspector().catch(() => {});
      void loadSketchTransformPanel().catch(() => {});
      void loadOpenPathSweepCard().catch(() => {});
      void loadHistoryFeatureEditor().catch(() => {});
      void loadManufactureWorkspacePanel().catch(() => {});
      void loadLibraryPanel().catch(() => {});
      void loadRobotInspector().catch(() => {});
      void loadGravityExperimentPanel().catch(() => {});
      void loadNamedSectionViews().catch(() => {});
      void loadReferenceCanvasPanel().catch(() => {});
      void loadStepAssemblyCheckPanel().catch(() => {});
      void loadCotsPhysicalOverrideControls().catch(() => {});
      void loadAssemblySdkInspectorSection().catch(() => {});
      void loadMatePanel().catch(() => {});
      void loadInstanceInspector().catch(() => {});
      void loadSelectedInstancesPanel().catch(() => {});
      void loadAssemblyStepsPanel().catch(() => {});
    };
    const win = window as unknown as { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(preload);
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(preload, 600);
    return () => window.clearTimeout(timer);
  }, []);

  const [recoveryResetCount, setRecoveryResetCount] = useState(0);

  return (
    <Profiler id="right-col" onRender={onBlockRender}>
      <div className="right-col" data-inspector-surface={surface}>
        <SilentLazyBoundary
          key={`${surface}:${recoveryResetCount}`}
          onError={(error, info) => {
            try {
              console.error('[StudioInspectorColumn] panel render error:', error, info);
            } catch {
              // Ignore console failures in restricted environments.
            }
          }}
          fallback={
            <div className="insp-body part-summary" data-inspector-recovery-card="true">
              <div className="insp-row-head">
                <span className="insp-group-title">{t('inspector.panelErrorTitle')}</span>
              </div>
              <p className="text-[12px] leading-snug text-muted-foreground">{t('inspector.panelErrorDesc')}</p>
              <div className="pt-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  className="w-full"
                  onClick={() => {
                    setRecoveryResetCount(count => count + 1);
                    c.requestWorkspace('Design');
                  }}
                >
                  {t('inspector.returnToDesignCta')}
                </Button>
              </div>
            </div>
          }
        >
        <Suspense fallback={surface === 'sketch' || surface === 'command-hud' ? null : <div className="muted small" style={{ padding: 12 }}>{t('inspector.loadingWorkspace')}</div>}>
        {surface === 'command-hud' && c.hud}

        {surface === 'inset-review' && insetReview && (
          <InsetSourceReview review={insetReview} cancel={() => insetRelink.cancel(true)} apply={insetRelink.apply} />
        )}

        {surface === 'midpoint-review' && midpointReview && (
          <MidpointSketchReview review={midpointReview} cancel={cancelNativeReview} adopt={midpointSketch.adopt} />
        )}

        {surface === 'sketch' && sketch && (
          <>
          {selectedSketchShapeIndices.length > 0 && onChangeSelectedSketchShapes && (
            <Suspense fallback={null}>
              <SketchTransformPanel
                sketch={sketch}
                selectedShapeIndices={selectedSketchShapeIndices}
                onUpdateSketch={onUpdateSketchTransform ?? setSketch}
                onChangeSelection={onChangeSelectedSketchShapes}
                onRequestPathEdit={onRequestSketchPathEdit}
                onNotify={onSketchTransformNotify}
              />
            </Suspense>
          )}
          {c.embeddedSweepSession && (
            <div
              className="mb-2 rounded-lg border border-primary/45 bg-primary/12 px-2.5 py-2 text-[12.5px] font-medium text-[var(--studio-accent-text)]"
              data-embedded-sweep-banner={c.embeddedSweepSession.kind}
            >
              {c.embeddedSweepSession.kind === 'create'
                ? t('sketch.sweepBridge.drawPathBanner')
                : t('sketch.sweepBridge.editPathBanner')}
            </div>
          )}
          {(() => {
            if (c.embeddedSweepSession) {
              const editMeta =
                c.embeddedSweepSession.kind === 'edit'
                  ? readOpenPathSweepMeta(doc.nodes[c.embeddedSweepSession.sweepIndex])
                  : null;
              if (hasSweepableShapeInSketchState(sketch)) {
                return (
                  <Suspense fallback={null}>
                    <OpenPathSweepCard
                      key={
                        c.embeddedSweepSession.kind === 'edit'
                          ? `embedded-edit-${c.embeddedSweepSession.sweepIndex}`
                          : `embedded-create-${c.embeddedSweepSession.defaultProfileKind}`
                      }
                      mode="sketch-draft"
                      defaultProfileKind={c.embeddedSweepSession.kind === 'create' ? c.embeddedSweepSession.defaultProfileKind : 'circle'}
                      initialMeta={editMeta}
                      onCreateSweep={c.launchOpenPathSweepFromSketch}
                    />
                  </Suspense>
                );
              }
              return null;
            }
            const linkedSweep =
              sketch.editNode !== undefined
                ? findDependentOpenPathSweeps(doc, sketch.editNode)[0]
                : undefined;
            if (linkedSweep && hasSweepableShapeInSketchState(sketch)) {
              return (
                <Suspense fallback={null}>
                  <OpenPathSweepCard
                    key={`draft-linked-sweep-${linkedSweep.sweepIndex}`}
                    mode="sketch-draft"
                    initialMeta={linkedSweep.meta}
                    onCreateSweep={c.launchOpenPathSweepFromSketch}
                  />
                </Suspense>
              );
            }
            const openPathTarget = (() => {
              if (!hasOpenPathInSketchState(sketch)) return false;
              const isOpen = (sh: typeof sketch.shape) =>
                Boolean(
                  sh &&
                    !sh.construction &&
                    ((sh.kind === 'polygon' && !sh.closed && sh.points.length >= 2) ||
                      sh.kind === 'bezier' ||
                      sh.kind === 'equation-curve'),
                );
              if (selectedSketchShapeIndices.length > 0) {
                const allShapes = getSketchShapes(sketch);
                return selectedSketchShapeIndices.some(idx => isOpen(allShapes[idx] ?? null));
              }
              return isOpen(sketch.shape);
            })();
            if (openPathTarget) {
              return (
                <Suspense fallback={null}>
                  <OpenPathSweepCard
                    mode="sketch-draft"
                    onCreateSweep={c.launchOpenPathSweepFromSketch}
                  />
                </Suspense>
              );
            }
            return null;
          })()}
          <StudioSketchInspector
            sketch={sketch}
            drawPromptOverride={c.embeddedSweepSession ? t('sketch.sweepBridge.drawPathPrompt') : undefined}
            canvasVectorMode={canvasVectorMode}
            onChangeCanvasVectorMode={onChangeCanvasVectorMode}
            hasTransformPanel={selectedSketchShapeIndices.length > 0}
            selectedShapeIndices={selectedSketchShapeIndices}
            autoLookAt={{
              enabled: c.navigationPreferences.preferences.autoLookAtSketch,
              onChange: c.navigationPreferences.setAutoLookAtSketch,
            }}
            onReplaceSketch={next => (onUpdateSketchTransform ?? setSketch)(() => next)}
            parametricProfile={sketchParametricProfile}
            document={{ shown: doc, live: docNow }}
            constraints={constraintInspection}
            draft={{
              coordinateFeedback: sketchSession.coordinateFeedback,
              sketchIssue: sketchSession.sketchIssue,
              renderedSketch: sketchSession.renderedSketch,
              liveShape: sketchSession.liveShape,
              updateShape: sketchSession.updateShape,
              setActiveOutline: sketchSession.setActiveOutline,
              setSketch,
              generation: sketchGeneration,
              pickerGeneration: sketchSession.bezierPickerOwner.generation,
              finishError: sketchSession.sketchActions.finishError,
            }}
            tools={{
              twoPoint: sketchSession.twoPointSnap,
              circle: sketchSession.circleChord,
              extension: sketchSession.arcExtensionSnap,
              objectKinds: objectSnapKinds,
              setObjectKinds: setObjectSnapKinds,
              alignmentGuides: sketchSession.sketchAlignmentGuides,
              crossingToolSupported: usesNativeCrossings,
              placedRotationLimited: placedSketchSnaps?.sources.some(({ instance }) => !supportsPlacedBoxSnapRotation(instance.rotation)),
              closeDimension: () => sketchSession.sketchViewportActions.onDimEdit?.(null),
              gap: sketchSession.pathGap,
              scan: sketchSession.overlaidLines,
              openEnds: sketchSession.openEnds,
              textAnchorHint: sketchSession.textAnchor,
            }}
            edit={{
              place: sketchSession.sketchActions.placeSketch,
              recoverDimension: sketchSession.sketchViewportActions.recoverPanelDimension,
              recoverCoordinate: sketchSession.sketchViewportActions.recoverPanelCoordinate,
              onOffset: sketchSession.sketchActions.offsetSketch,
              onEditOffset: sketchSession.sketchActions.editSketchOffset,
              onRemoveOffset: sketchSession.sketchActions.removeSketchOffsetRelation,
              onLinkedInset: sketchSession.sketchActions.linkSketchInset,
              onToCurves: sketchSession.sketchActions.sketchToCurves,
              onExplodeText: sketchSession.sketchActions.explodeSketchText,
              onAddAnotherText: sketchSession.addAnotherText,
              onUseOutline: sketchSession.sketchActions.useFaceOutline,
              onFinishOpenPath: () => sketchSession.finishSketch({ allowOpen: true }),
              onExtrudeEdges: c.extrudePickedSketchEdges,
              onFocusSketchEntity: item => {
                if (!sketch) return;
                if (item.pick) {
                  setSketch(current => current ? {
                    ...current,
                    tool: 'select',
                    picked: [item.pick!],
                  } : current);
                }
                if (item.bounds) {
                  viewport.current?.frameActiveSketch(
                    [item.bounds[0][0], item.bounds[0][1]],
                    [item.bounds[1][0], item.bounds[1][1]],
                    sketch.plane,
                  );
                }
              },
              band: {
                make: sketchSession.sketchActions.makeSketchBand,
                edit: sketchSession.sketchActions.editSketchBand,
                remove: sketchSession.sketchActions.removeSketchBand,
              },
            }}
          />
          {referenceCanvases.canvases.length > 0 ? (
            <ReferenceCanvasPanel controller={referenceCanvases} inSketch />
          ) : (
            <aside className="card props" aria-label="Trace reference image" data-sketch-trace-image-cta="true">
              <div className="card-title">{t('sketch.ref.title')}</div>
              <p className="muted small">{t('sketch.ref.emptyHint')}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                data-sketch-inspector-trace-btn="true"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('barocss:sketch-trace-image'));
                  }
                }}
              >
                {t('sketch.ref.traceBtn')}
              </Button>
            </aside>
          )}
          </>
        )}

        {surface === 'render' && (() => {
          const instanceRender = renderKeysOf(instanceSel, id => instanceBodies.get(id));
          // Per-face material assignment in Render workspace (#1458):
          // When individual faces are selected (without whole-body selection), target `face:<bodyKey>:<faceName>`
          // instead of collapsing the face click to the parent body.
          const faceKeys = selection.bodies.length === 0 && selection.faces.length > 0
            ? selection.faces
              .map(f => {
                const b = bodies[f.body];
                const face = b?.mesh.faces[f.face];
                if (!b || !face?.name) return undefined;
                const bKey = render.appearances[b.key] ? b.key : ownLookKey(doc.nodes, b);
                return `face:${bKey}:${face.name}`;
              })
              .filter((k): k is string => !!k)
            : [];
          const baseKeys = faceKeys.length > 0
            ? faceKeys
            : selectedBodies(selection).map(i => {
                const b = bodies[i];
                if (!b) return undefined;
                return render.appearances[b.key] ? b.key : ownLookKey(doc.nodes, b);
              }).filter((k): k is string => !!k);
          const allSelectedKeys = [...baseKeys, ...instanceRender.keys];
          const firstKey = allSelectedKeys[0];
          let inheritedAppearance: Appearance | undefined;
          if (firstKey && !render.appearances[firstKey]) {
            if (firstKey.startsWith('inst:')) {
              const rest = firstKey.slice(5);
              const sep = rest.indexOf(':');
              if (sep > 0) {
                const instId = rest.slice(0, sep), bodyKey = rest.slice(sep + 1);
                const inst = doc.instances?.find(i => i.id === instId);
                const instBody = instanceBodies.get(instId)?.bodies.find(b => b.key === bodyKey);
                const instLookKey = inst && instBody ? lookKey(inst.doc.nodes, instBody) : undefined;
                const instRender = inst?.doc.render?.appearances?.[bodyKey]
                  ?? (instLookKey ? inst?.doc.render?.appearances?.[instLookKey] : undefined);
                if (instRender) {
                  inheritedAppearance = instRender;
                } else {
                  const baseLook = inst && instBody ? lookOf(inst.doc, instBody) : inst?.doc.bodies?.[bodyKey];
                  const rawColor = inst?.looks?.[bodyKey]?.color ?? baseLook?.color;
                  const matPbr = defaultPbrForMaterial(inst?.looks?.[bodyKey]?.material ?? baseLook?.material);
                  if ((typeof rawColor === 'string' && rawColor.startsWith('#')) || matPbr) {
                    inheritedAppearance = {
                      ...render.defaultAppearance,
                      ...(matPbr ?? {}),
                      ...(typeof rawColor === 'string' && rawColor.startsWith('#') ? { color: rawColor as `#${string}` } : {}),
                    };
                  }
                }
              }
            } else {
              const parentKey = firstKey.startsWith('face:') ? firstKey.slice(5).split(':')[0] : firstKey;
              const body = bodies.find(b => b.key === parentKey || ownLookKey(doc.nodes, b) === parentKey || lookKey(doc.nodes, b) === parentKey);
              const ancestorRender = body
                ? lookKeyChain(doc.nodes, body).map(k => render.appearances[k]).find((a): a is Appearance => !!a)
                : undefined;
              if (ancestorRender) {
                inheritedAppearance = ancestorRender;
              } else {
                const look = body ? lookOf(doc, body) : doc.bodies?.[parentKey];
                const rawColor = look?.color;
                const matPbr = defaultPbrForMaterial(look?.material);
                if ((typeof rawColor === 'string' && rawColor.startsWith('#')) || matPbr) {
                  inheritedAppearance = {
                    ...render.defaultAppearance,
                    ...(matPbr ?? {}),
                    ...(typeof rawColor === 'string' && rawColor.startsWith('#') ? { color: rawColor as `#${string}` } : {}),
                  };
                }
              }
            }
          }
          return (
            <RenderPanel
              key={docGeneration}
              render={render}
              lookDisabled={instanceRender.mode === 'disabled' && !selectedBodies(selection).length && !faceKeys.length}
              note={instanceRender.nested ? 'A part inside a sub-assembly is styled through its sub-assembly: select the sub-assembly.' : undefined}
              onError={m => {
                if (docNow.current === doc) setToast({ title: studioT(loadStudioLocale(), 'toast.cannotUseImage'), hint: m, detail: '', documentSource: { doc } });
              }}
              available={viewport.current?.backend === 'webgpu'}
              geometryReady={renderGeometryReady}
              selectedKeys={allSelectedKeys}
              inheritedAppearance={inheritedAppearance}
              onChange={commitRender}
              onExport={exportImage}
              shots={{
                count: renderShots.shots.length,
                max: renderShots.maxShots,
                capturing: renderShots.capturing,
                compareActive: renderShots.compare.active,
                onCapture: () => { void renderShots.captureLiveShot(); },
                onRecordShot: (blob, options) => renderShots.recordRenderedShot(blob, options),
                onToggleCompare: () => renderShots.toggleCompare(),
              }}
              fov={fov}
              onPickFocus={done => viewport.current?.pickRenderFocus(done)}
              onCreatePathTrace={options => viewport.current?.createRenderPathTrace(options) ?? Promise.reject(new Error('The viewport is not ready.'))}
              onSyncPathTraceCamera={session => viewport.current?.syncRenderPathTraceCamera?.(session)}
              imageName={`${fileName}.png`}
              onFov={deg => { const cam = viewport.current?.getCamera(); if (cam) { viewport.current?.setCamera({ ...cam, fovY: deg * Math.PI / 180 }); setFov(deg); } }}
              onSaveCamera={() => { const cam = viewport.current?.getCamera(); if (cam) commitRender({ ...render, camera: { ...cam, distance: Math.round(cam.distance * 10) / 10 } }); }}
              onUseCamera={() => { if (render.camera) { viewport.current?.setCamera(render.camera); setFov(Math.round(render.camera.fovY * 180 / Math.PI)); } }}
            />
          );
        })()}

        {surface === 'manufacture' && (
          <ManufactureWorkspacePanel
            tab={manufactureTab}
            onTab={selectManufactureTab}
            doc={doc}
            bodies={bodies}
            ctx={ctx}
            onStartCommand={start}
            onOpenDesign={() => c.requestWorkspace('Design')}
            onOpenAssemble={() => c.requestWorkspace('Assemble')}
            print={{
              resetKey: doc,
              options: printOptions,
              onOptions: commitPrintPreview,
              onDirection: commitPrintDirection,
              state: printState,
              reason: printReason,
              warnings: printWarnings,
              scopeHint: printScopeHint,
              printFace: printFaceControls,
              placement: printPlacement,
              printerControls: printPrinterControls,
              packageExport: {
                busy: modelExports.printPackageBusy,
                onExport: mode => {
                  const selectedPrinter = printPrinterControls.printers.find(p => p.id === printPrinterControls.printerId);
                  void modelExports.exportPrintPackage({
                    toleranceMode: mode,
                    supportsEnabled: printOptions.supports,
                    printerLabel: selectedPrinter?.label,
                  });
                },
              },
              starterTemplates: {
                onLoadTemplate: templateId => {
                  const built = buildMakerStarterDoc(templateId);
                  setMaterial('pla');
                  commit(built.doc);
                  const currentLocale = loadStudioLocale();
                  const modeKey = built.recommendedMode === 'precision-fit'
                    ? 'mfg.print.tolerance.precisionLabel'
                    : built.recommendedMode === 'kid-safe-durability'
                      ? 'mfg.print.tolerance.durabilityLabel'
                      : 'mfg.print.tolerance.standardLabel';
                  setToast({
                    title: studioT(currentLocale, 'mfg.print.starter.loadedTitle', { name: built.fileName }),
                    hint: studioT(currentLocale, 'mfg.print.starter.loadedHint', { mode: studioT(currentLocale, modeKey) }),
                    detail: '',
                  });
                },
              },
            }}
            cam={{
              options: camOptions,
              onOptions: patchCam,
              state: camState,
              reason: camReason,
              operations: readDocCamOperations(doc),
              onOperationsChange: (nextOps) => {
                commit(withDocCamSetup(doc, { operations: nextOps }));
              },
              customTools: readDocCamCustomTools(doc),
              onCustomToolsChange: (nextTools) => {
                commit(withDocCamSetup(doc, { customTools: nextTools }));
              },
              onSaveCustomToolAndAssign: (nextTools, nextOps) => {
                commit(withDocCamSetup(doc, { customTools: nextTools, operations: nextOps }));
              },
              detectedHoleDiametersMm: extractCamDocFeatures(doc).holes.map(h => h.diameterMM),
              hasGeneratedGcode: bodies.some(b => (b?.mesh?.indices?.length ?? 0) > 0),
              stock: (() => {
                const visible = bodies.filter(b => (b?.mesh?.indices?.length ?? 0) > 0 && !lookOf(doc, b).hidden);
                const partSize: [number, number, number] | null = visible.length > 0
                  ? (() => {
                    let minX = Infinity, minY = Infinity, minZ = Infinity;
                    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
                    for (const b of visible) {
                      const bb = b.mesh.bounds;
                      if (bb.min[0] < minX) minX = bb.min[0];
                      if (bb.min[1] < minY) minY = bb.min[1];
                      if (bb.min[2] < minZ) minZ = bb.min[2];
                      if (bb.max[0] > maxX) maxX = bb.max[0];
                      if (bb.max[1] > maxY) maxY = bb.max[1];
                      if (bb.max[2] > maxZ) maxZ = bb.max[2];
                    }
                    return Number.isFinite(minX)
                      ? [Math.max(1, maxX - minX), Math.max(1, maxY - minY), Math.max(1, maxZ - minZ)]
                      : null;
                  })()
                  : null;
                return {
                  rows: doc.machining?.stock ?? [],
                  allowance: doc.machining?.allowance,
                  partSize,
                  onAutoSet: (paddingMm = 5) => {
                    if (!partSize) return;
                    const xyPad = paddingMm * 2;
                    const zPad = Math.max(4, Math.round(paddingMm * 1.2));
                    const size: [number, number, number] = [
                      Math.ceil(partSize[0] + xyPad),
                      Math.ceil(partSize[1] + xyPad),
                      Math.ceil(partSize[2] + zPad),
                    ];
                    commit(
                      withDocCamStock(doc, {
                        allowance: 2,
                        stock: [{ id: 'studio-auto-block', kind: 'block', size, source: 'Studio Auto Stock' }],
                      }),
                    );
                  },
                  onSetBlock: (size, allowanceMm = 2) => {
                    commit(
                      withDocCamStock(doc, {
                        allowance: allowanceMm,
                        stock: [{ id: 'studio-custom-block', kind: 'block', size, source: 'Studio Block Stock' }],
                      }),
                    );
                  },
                  onClear: () => {
                    commit(withDocCamStock(doc, null));
                  },
                };
              })(),
            }}
            exports={{
              threeMf: () => void exportThreeMf(),
              stl: askStlExport,
              threeMfObjectsMode: modelExports.threeMfObjectsMode,
              onThreeMfObjectsMode: modelExports.setThreeMfObjectsMode,
              threeMfEmbedThumbnail: modelExports.threeMfEmbedThumbnail,
              onThreeMfEmbedThumbnail: modelExports.setThreeMfEmbedThumbnail,
              slicer: {
                config: modelExports.slicerConfig,
                busy: modelExports.slicerBusy,
                lastHandoff: modelExports.lastSlicerHandoff,
                fileName: (() => {
                  const rawSlicerName = (effectiveTopBarFileName || fileName).trim() || 'Untitled';
                  return rawSlicerName === 'Untitled'
                    ? studioT(loadStudioLocale(), 'file.untitled')
                    : rawSlicerName;
                })(),
                onConfig: modelExports.updateSlicerConfig,
                onSend: () => { void modelExports.sendToSlicer(); },
              },
            }}
            sheet={{
              hasSheetBody: !!firstSheetBody,
              openFlatPattern: () => { if (firstSheetBody) setFlatView(firstSheetBody.key); },
            }}
            frame={{
              hasFrameBody,
              openCutList: () => setCutListView(true),
            }}
            mould={{
              mapKind,
              hasPull: !!doc.mould?.pull,
              pull: doc.mould?.pull ?? null,
              onSetPull: pull => {
                const nextMould = { version: 1 as const, ...doc.mould, ...(pull ? { pull } : {}) };
                if (!pull) delete nextMould.pull;
                const nextDoc = { ...doc };
                if (nextMould.pull || nextMould.finish) nextDoc.mould = nextMould;
                else delete nextDoc.mould;
                commit(nextDoc);
              },
              onMapKind: kind => { setMapHover(null); setMouldSpread(0); setMapKind(kind); },
            }}
            onFocusFinding={(sel, bounds) => {
              setSelection(sel);
              if (bounds) viewport.current?.fit(bounds);
            }}
            onCommitCam25d={nextCam25d => {
              commit(withDocCamSetup(doc, { cam25d: nextCam25d }));
            }}
            onCommitCostQuote={nextQuote => {
              commit(withDocCamSetup(doc, { costQuote: nextQuote }));
            }}
          />
        )}

        {surface === 'simulate' && (() => {
          const assemblyBodies = (doc.instances ?? [])
            .filter(inst => !inst.hidden)
            .flatMap(inst => instanceBodies.get(inst.id)?.bodies ?? []);
          return (
            <SimulateWorkspacePanel
              doc={doc}
              docGeneration={docGeneration}
              bodies={bodies}
              assemblyBodies={assemblyBodies}
              selectedFaces={selection.faces}
              mode={simulationMode}
              onMode={setSimulationMode}
              outcome={simulationOutcome}
              digitalTwinSession={digitalTwinSession}
              twinReplayIndex={twinReplayIndex}
              onTwinReplayIndex={setTwinReplayIndex}
              overlayEnabled={simulationOverlayEnabled}
              onOverlayEnabled={setSimulationOverlayEnabled}
              onCommitStudy={commitSimulationStudy}
              onSolve={runSimulationSolve}
              onClearResults={clearSimulationResults}
              onDynamicsTransformsChange={setDynamicsTransforms}
              onCommitDoc={next => commit(next)}
              deformScale={feaDeformScale}
              onDeformScaleChange={setFeaDeformScale}
              onCustomLegendRangeChange={setFeaCustomLegendRange}
              probePoint={feaProbePoint}
              onProbePointChange={setFeaProbePoint}
              onFocusBody={bodyIndex => {
                if (bodies[bodyIndex]) {
                  setSelection({ faces: [], edges: [], bodies: [bodyIndex] });
                }
                const bounds = bodies[bodyIndex]?.mesh?.bounds ?? assemblyBodies[bodyIndex]?.mesh?.bounds;
                if (bounds) viewport.current?.fit(bounds);
              }}
            />
          );
        })()}

        {surface === 'library' && (
          <LibraryPanel
            doc={doc}
            documentSession={docGeneration}
            customPrinters={customPrinters}
            workspace={c.workspace}
            activePartName={activeDocumentDisplayName}
            workspacePartTabs={c.tabSessionBridgeRef.current?.listWorkspacePartTabs?.(doc)}
            onCommit={next => {
              const prevCount = doc.instances?.length ?? 0;
              const nextCount = next.instances?.length ?? 0;
              commit(next);
              if (nextCount > prevCount) {
                window.setTimeout(() => { viewport.current?.fit(); }, 450);
              }
            }}
            onFitTableCommit={next => { void commitFitTables(next); }}
            onClose={() => setLibraryOpen(false)}
            onError={(title, hint) => setToast({ title, hint, detail: '' })}
            onQuote={() => { void modelExports.exportQuote(); }}
            onInsertPartFile={file => { void c.insertPart(file); }}
            onOpenMate={() => {
              setLibraryOpen(false);
              c.assembly.start();
            }}
          />
        )}

        {surface === 'bom' && (
          <>
            <BomPanel
              doc={doc}
              name={activeDocumentDisplayName}
              bodies={bodies}
              material={c.material}
              evaluate={d => (
                d === doc && bodies.length > 0 && fresh && !busy && bodies.every(b => b.mass !== null)
                  ? Promise.resolve({ ok: true as const, revision: revision.current++, wallTime: 0, bodies })
                  : engine.part(d, revision.current++, 'read')
              )}
              onCommit={next => commit(next, false)}
              onClose={() => setBomOpen(false)}
              onOpenCutList={() => setCutListView(true)}
              onError={(title, hint) => setToast({ title, hint, detail: '', documentSource: { doc, name: activeDocumentDisplayName } })}
            />
            <Suspense fallback={null}>
              <AssemblySdkInspectorSection
                doc={doc}
                bodies={bodies}
                name={activeDocumentDisplayName}
                defaultMaterialId={c.material}
                hideBomTable
                explodeStore={robotMotion.explodeStore}
                manualExplodeOffsets={manualExplodeOffsets}
                jointFk={robotMotion.jointFk}
                clearanceDisplayMinGapMm={clearanceDisplay?.pairs.length ? Math.min(...clearanceDisplay.pairs.map(p => Number.isFinite(p.minGap) ? p.minGap : Infinity)) : undefined}
                onSelectBodies={setSelection}
                onSelectInstance={id => pickInstanceRow(id, false)}
                onHighlightInterference={onHighlightInterference}
              />
            </Suspense>
          </>
        )}

        {surface === 'rebuild' && (
          <RebuildPanel
            store={rebuildStore}
            evaluated={evaluated}
            busy={busy}
            problems={assembly.problems}
            mode={effectiveDisplayMode}
            viewport={viewport}
            onClose={() => setRebuildOpen(false)}
          />
        )}

        {surface === 'variants' && (
          <VariantsPanel
            doc={doc}
            variants={variants}
            onCommit={next => commit(next, false)}
            onError={hint => setToast({ title: studioT(loadStudioLocale(), 'toast.variantsRefused'), hint, detail: '' })}
            onClose={() => setVariantsOpen(false)}
          />
        )}

        {surface === 'measurement' && (
          <>
            {measurementReadouts.panel}
            {measurementReadouts.pinnedPanel}
          </>
        )}

        {surface === 'assembly-cut' && cutDraft && (
          <AssemblyCutHud
            draft={cutDraft}
            instances={doc.instances ?? NO_INSTANCES}
            problem={cutEditor.problem()}
            onChange={cutEditor.change}
            onAddSelected={cutEditor.addSelected}
            onApply={cutEditor.apply}
            onCancel={cutEditor.cancel}
            onHelp={() => c.setHelp(true)}
          />
        )}

        {surface === 'cage' && cageEd.session && doc.nodes[cageEd.session.node] && (
          <CagePanel editor={cageEd} name={featureLabel(doc.nodes[cageEd.session.node], cageEd.session.node, doc.nodes)} />
        )}

        {surface === 'skeleton' && skel.session && (
          <SkeletonPanel editor={skel} name={skel.session.node === null ? t('sketch3d.newSkeleton') : formatTreeFeatureLabel(featureLabel(doc.nodes[skel.session.node], skel.session.node, doc.nodes), loadStudioLocale())} />
        )}

        {surface === 'bridge-curve' && <BridgeCurvePanel bridge={bridge} />}

        {surface === 'direct-fill' && <DirectFillPanel tool={directFill} />}

        {surface === 'direct' && doc.direct && (
          <>
            <BridgeCurvePanel bridge={bridge} />
            <DirectFillPanel tool={directFill} />
            <DirectInspector
              doc={doc}
              directSel={directSel}
              onSelect={setDirectSel}
              poleControls={poleEditor.controls}
              curveCurvature={directCurveVisible ? directCurvature : undefined}
              changes={{ commitDirect }}
              onThicken={(id, t, side) => {
                if (directSel.length === 1 && directSel[0] === id) start(commands.find(cmd => cmd.id === 'thicken')!, { t, side });
              }}
              onSew={(ids, tol) => {
                if (ids.length === directSel.length && ids.every((id, i) => id === directSel[i])) start(commands.find(cmd => cmd.id === 'sew')!, { tol });
              }}
              onNotice={setToast}
            />
          </>
        )}

        {surface === 'interference' && interference.result && (
          <InterferenceInspector
            doc={doc}
            bodies={bodies}
            clashes={interference.result}
            setClashes={interference.close}
            setSelection={next => { if (interference.ownsResult()) setSelection(next); }}
            onHighlightInterference={onHighlightInterference}
          />
        )}

        {surface === 'assembly-steps' && (
          <AssemblyStepsPanel
            {...stepsPanel}
            assemblyVideo={{
              bodies,
              instanceBodies,
              onTransformsChange: setDynamicsTransforms,
              onInstanceOffsetsChange: offsets => {
                if (!offsets || offsets.size === 0) {
                  robotMotion.manualExplodeStore.set(new Map());
                  robotMotion.explodeStore.set(0);
                  return;
                }
                robotMotion.explodeStore.set(1);
                robotMotion.manualExplodeStore.set(offsets);
              },
              getCamera: () => viewport.current?.getCamera() ?? null,
              setCamera: cam => viewport.current?.setCamera(cam),
              recordVideo: (seconds, draw, name) => recordVideo(seconds, draw, name),
              busy: videoBusy,
            }}
            manualExplode={{
              offsets: manualExplodeOffsets,
              onSetOffset: (id, offset) => {
                if (offset && robotMotion.explodeStore.get() <= 0) robotMotion.explodeStore.set(1);
                robotMotion.setManualExplodeOffset(id, offset);
              },
              gizmoActive: robotMotion.manualExplodeGizmoActive,
              onToggleGizmo: () => {
                const next = !robotMotion.manualExplodeGizmoActive;
                if (next && robotMotion.explodeStore.get() <= 0) robotMotion.explodeStore.set(1);
                robotMotion.setManualExplodeGizmoActive(next);
              },
            }}
          />
        )}

        {surface === 'nested-part' && nestedPartPanel}

        {surface === 'mate' && !!doc.instances?.length && (
          <MatePanel
            assembly={assembly}
            instances={doc.instances}
            instance={singleTop(instanceSel)}
            onRefused={why => setToast({ title: studioT(loadStudioLocale(), 'toast.mateRefused'), hint: why, detail: '' })}
          />
        )}

        {surface === 'selected-instances' && instanceSel.every(id => !id.includes('/') && doc.instances?.some(i => i.id === id)) && (
          <>
          <SelectedInstancesPanel
            doc={doc}
            moveBlocked={groupMoveBlocked}
            instances={doc.instances!.filter(i => instanceSel.includes(i.id))}
            onAlign={() => { const cmd = commands.find(item => item.id === 'align'); if (cmd) start(cmd); }}
            onDistribute={() => { const cmd = commands.find(item => item.id === 'distribute'); if (cmd) start(cmd); }}
            {...selectedInstanceActions({
              doc,
              selected: instanceSel,
              moveBlocked: groupMoveBlocked,
              canChangeDocument,
              commitInstances,
              groundMany: assembly.groundMany,
              notice: setToast,
            })}
          />
          <NamedSectionViews sectionViews={sectionViews} />
          </>
        )}

        {surface === 'instance' && instanceSel.length === 1 && (
          <>
            <InstanceInspector
              model={{ doc, selectedId: instanceSel[0], entry: instanceBodies.get(instanceSel[0]), liveDrag: instDrag }}
              bearing={{
                selected: bearingEditor.selected,
                blocked: bomOpen || libraryOpen || paramsOpen || drawing || !!active,
                pending: bearingEditor.pending,
                close: () => setInstanceEdit(null),
                apply: (session, nodes) => bearingEditor.apply(session, nodes, commitInstances),
              }}
              assembly={assembly}
              changes={{ commitInstances, commitParts, commitAssembly, patternEdit, startInPlace, clearSelection: () => setInstanceSel([]) }}
              onNotice={setToast}
            />
            {!!doc.instances?.length && !!singleTop(instanceSel) && (
              <MatePanel
                assembly={assembly}
                instances={doc.instances}
                instance={singleTop(instanceSel)}
                onRefused={why => setToast({ title: studioT(loadStudioLocale(), 'toast.mateRefused'), hint: why, detail: '' })}
              />
            )}
            <NamedSectionViews sectionViews={sectionViews} />
          </>
        )}

        {surface === 'clearance' && (
          <aside className="card props" aria-label={t('clearance.title')}>
            <div className="card-title">{t('clearance.title')}</div>
            <ClearancePanel
              resetKey={doc}
              near={clearanceNear}
              onNear={setClearanceNear}
              display={clearanceDisplay}
              reason={clearanceReason}
              labels={clearanceLabels}
              doc={clearanceDoc}
              stampedResult={clearanceStampedResult}
              poseOverride={clearanceMotions}
              selectedPairKey={selectedClearancePairKey}
              onSelectPair={onSelectClearancePair}
            />
          </aside>
        )}

        {surface === 'robot' && (robotMotion.jointTree ? (
          <>
            <RobotInspector
              controller={robotMotion.robotExports}
              motion={robotMotion.joints}
              loopMotionContext={robotMotion.loopMotionContext}
              chosenMotion={robotMotion.chosenMotion}
              video={{ busy: videoBusy, record: recordVideo }}
              changes={{ canChangeDocument, pushUndo, setDoc, setDirty, clearRedo }}
              engine={engine}
              metricOverlays={{
                bindings: playbackMetricBindings,
                onChange: setPlaybackMetricBindings,
                sources: playbackMetricSources,
                parameters: effectiveParameters,
                measurements: playbackMetricMeasurements,
              }}
              comOverlay={robotComOverlay}
              onEditMate={assembly.edit}
              contactStop={c.contactStop ? { enabled: c.contactStop.enabled, toggle: c.contactStop.toggle } : undefined}
              onHighlightInterference={onHighlightInterference}
              onImportRobotFile={c.open}
            />
            <GravityExperimentPanel doc={robotMotion.robotExports.effectiveRobotDoc} joints={robotMotion.jointTree.joints} />
          </>
        ) : (
          <aside className="card props" aria-label={t('joints.title')}>
            <div className="card-title">
              {t('joints.title')}
              <ToolIconButton size="tiny" aria-label={t('joints.closeAria')} onClick={() => toggleDomainPack('robotics')}>
                <Icon name="close" small />
              </ToolIconButton>
            </div>
            {(doc.instances?.length ?? 0) > 0 ? (
              <MatePanel
                assembly={assembly}
                instances={doc.instances!}
                instance={singleTop(instanceSel) ?? doc.instances![0]?.id}
                onRefused={why => setToast({ title: studioT(loadStudioLocale(), 'toast.mateRefused'), hint: why, detail: '' })}
              />
            ) : (
              <div className="space-y-2 p-2">
                <div className="empty !p-0">
                  {t('joints.emptyGuide')}
                </div>
                {bodies.length >= 1 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    className="w-full"
                    data-joints-convert-bodies="true"
                    onClick={() => {
                      if (!canChangeDocument()) return;
                      const created = convertBodiesToInstances(doc, bodies);
                      commit({ ...doc, nodes: [], instances: created }, true, false, true);
                      setInstanceSel(created.length > 1 ? [created[1]!.id] : [created[0]!.id]);
                      setToast({
                        title: t('joints.convertedTitle', { count: created.length }),
                        hint: t('joints.convertedHint'),
                        detail: '',
                      });
                    }}
                  >
                    {t('joints.convertBodiesBtn', { count: bodies.length })}
                  </Button>
                )}
                <RobotXmlPasteImport onImportFile={c.open} />
              </div>
            )}
          </aside>
        ))}

        {surface === 'selection' && (
          <>
          {workspace === 'Assemble' && (
            <SilentLazyBoundary key="assembly-sdk-inspector">
              <Suspense fallback={null}>
                <AssemblySdkInspectorSection
                  doc={doc}
                  bodies={bodies}
                  name={activeDocumentDisplayName}
                  defaultMaterialId={c.material}
                  explodeStore={robotMotion.explodeStore}
                  manualExplodeOffsets={manualExplodeOffsets}
                  jointFk={robotMotion.jointFk}
                  clearanceDisplayMinGapMm={clearanceDisplay?.pairs.length ? Math.min(...clearanceDisplay.pairs.map(p => Number.isFinite(p.minGap) ? p.minGap : Infinity)) : undefined}
                  onSelectBodies={setSelection}
                  onSelectInstance={id => pickInstanceRow(id, false)}
                  onHighlightInterference={onHighlightInterference}
                />
              </Suspense>
            </SilentLazyBoundary>
          )}
          {referenceCanvases.selected && (
            <SilentLazyBoundary key="reference-canvas-panel">
              <Suspense fallback={null}>
                <ReferenceCanvasPanel controller={referenceCanvases} />
              </Suspense>
            </SilentLazyBoundary>
          )}
          {(doc.pcb || doc.instances?.some(i => !!i.doc.pcb)) && (
            <SilentLazyBoundary key="kicad-pcb-panel">
              <Suspense fallback={null}>
                <KicadPcbPanel
                  doc={doc}
                  selectedInstanceIds={instanceSel}
                  onVisualChange={next => {
                    if (!canChangeDocument()) return;
                    pushUndo();
                    if (setDoc(next)) setDirty(true);
                  }}
                  onModelCommit={next => commit(next, true, false, true)}
                  onNotice={setToast}
                />
              </Suspense>
            </SilentLazyBoundary>
          )}
          {!doc.pcb
            && !doc.instances?.some(i => !!i.doc.pcb)
            && (hasImportedStepAssembly(doc)
              || pcbStepManifest !== null
              || pcbFitSpec !== null
              || pcbRevisionCandidate !== null
              || pcbRevisionDiff !== null
              || pcbRevisionBusy
              || pcbRevisionError !== null) && (
            <SilentLazyBoundary key="step-assembly-check-panel">
              <Suspense fallback={null}>
                <StepAssemblyCheckPanel
                  doc={doc}
                  rootBodies={bodies}
                  instanceBodies={instanceBodies}
                  placedBusy={placedBusy}
                  manifest={pcbStepManifest}
                  onManifestChange={setPcbStepManifest}
                  fitSpec={pcbFitSpec}
                  onFitSpecChange={setPcbFitSpec}
                  fitReport={pcbEnclosureFitReport}
                  fitValidity={pcbFitValidity}
                  onRerunFitCheck={rerunPcbFitInspection}
                  fitOverlayEnabled={pcbFitOverlayEnabled}
                  onFitOverlayToggle={setPcbFitOverlayEnabled}
                  revisionCandidate={pcbRevisionCandidate}
                  revisionBusy={pcbRevisionBusy}
                  revisionError={pcbRevisionError}
                  revisionResolution={pcbRevisionResolution}
                  revisionDiff={pcbRevisionDiff}
                  onLoadRevisionFile={loadPcbRevisionFile}
                  onLoadRevisionManifest={loadPcbRevisionManifest}
                  onClearRevision={clearPcbRevisionCandidate}
                  onSelectRevisionTarget={setPcbRevisionTarget}
                  onConfirmRevisionOriginOffset={confirmPcbRevisionOriginOffset}
                  onSetRevisionComponentIdentity={setPcbRevisionComponentIdentity}
                  onClearRevisionResolution={clearPcbRevisionResolution}
                  onApplyRevision={applyPcbRevision}
                  onSelectInstance={id => pickInstanceRow(id, false)}
                  onNotice={setToast}
                />
              </Suspense>
            </SilentLazyBoundary>
          )}
          {(() => {
            const openPathSweepTarget = resolveSelectedOpenPathSweepTarget({ doc, bodies, editNode, selection });
            const handleHeroContextAction = (actionId: ContextPrimaryActionId) => {
              dispatchHeroContextAction(actionId, {
                commands,
                start,
                createSweepFromSelectedEdges: opts => c.createSweepFromSelectedEdges(opts),
                onError: err => {
                  setToast({
                    title: t('hud.commandLaunchFailedTitle'),
                    hint: err instanceof Error ? err.message : String(err),
                    detail: '',
                  });
                },
              });
            };
            return (
              <>
                {openPathSweepTarget?.kind === 'live-edit' && (() => {
                  const { sweepIndex, meta } = openPathSweepTarget;
                  const closedOpts = listClosedProfileSketchOptions(doc, meta.pathSketch ?? undefined).filter(
                    opt =>
                      opt.index < sweepIndex
                      && opt.index !== meta.internalSectionSketch
                      && (meta.profileKind === 'existing-sketch' || opt.index !== meta.sectionSketch),
                  );
                  return (
                    <div className="px-2.5 pt-2">
                      <SilentLazyBoundary key={`live-sweep-boundary-${sweepIndex}`}>
                        <Suspense fallback={null}>
                          <OpenPathSweepCard
                            key={`live-sweep-${sweepIndex}`}
                            mode="live-edit"
                            initialMeta={meta}
                            isPathClosed={isSweepPathClosed(doc, meta)}
                            closedProfileOptions={closedOpts}
                            onUpdateSection={patch => { c.editOpenPathSweepSection(sweepIndex, patch); }}
                            onEditPathSketch={() => {
                              setToast(null);
                              c.openEmbeddedSweepPathEditor(sweepIndex);
                            }}
                            onEditSectionSketch={() => {
                              setToast(null);
                              sketchSession.sketchActions.editSketch(meta.sectionSketch, doc, { enterPathEdit: false });
                            }}
                            onDetachPath={
                              meta.pathSketch !== null
                                ? () => {
                                    setToast(null);
                                    c.detachOpenPathSweep(sweepIndex);
                                  }
                                : undefined
                            }
                            onLiftTo3DPath={
                              meta.pathSkeleton === null || meta.pathSkeleton === undefined
                                ? () => {
                                    setToast(null);
                                    c.liftSweepPathTo3D(sweepIndex);
                                  }
                                : undefined
                            }
                          />
                        </Suspense>
                      </SilentLazyBoundary>
                    </div>
                  );
                })()}
                {openPathSweepTarget?.kind === 'sketch-node' && (
                  <div className="px-2.5 pt-2">
                    <SilentLazyBoundary key={`open-sketch-boundary-${openPathSweepTarget.sketchIndex}`}>
                      <Suspense fallback={null}>
                        <OpenPathSweepCard
                          key={`open-sketch-${openPathSweepTarget.sketchIndex}`}
                          mode="sketch-node"
                          closedProfileOptions={listClosedProfileSketchOptions(doc, openPathSweepTarget.sketchIndex)}
                          onCreateSweep={opts => { c.createOpenPathSweepFromDocSketch(openPathSweepTarget.sketchIndex, opts); }}
                          onEditPathSketch={() =>
                            sketchSession.sketchActions.editSketch(openPathSweepTarget.sketchIndex, doc, { enterPathEdit: true })
                          }
                        />
                      </Suspense>
                    </SilentLazyBoundary>
                  </div>
                )}
                {editNode !== null && (
                  <div className="px-2.5 pt-2" data-history-feature-editor={editNode}>
                    <SilentLazyBoundary key={`history-editor-boundary-${editNode}`}>
                      <Suspense fallback={null}>
                        <HistoryFeatureEditor
                      model={{ doc, evaluated, commandDoc, editNode, fresh, busy, workerSession, effectiveParameters }}
                      owner={{
                        document: () => docNow.current,
                        evaluated: () => evaluatedRef.current,
                        marker: () => markerNow.current,
                        variant: () => shownVariant.current,
                        worker: () => workerSessionNow.current,
                        hasDraft: () => !!nodeEditorDraft.current,
                        bodies: () => bodiesRef.current,
                        open: () => openIntent.current,
                        scope: () => bearingEditScope.current,
                        ownsEvaluatedSource,
                      }}
                      commands={{
                        ctx,
                        discardFeatureDraft,
                        closeForCommand: () => setEditNode(null),
                        setActive,
                        editSketch: sketchSession.sketchActions.editSketch,
                        replaceAxis: replaceRevolveAxis ? () => void startRevolveAxisReplacement() : undefined,
                        editPivotFace: editPivotFace ? () => void editPivotFace() : undefined,
                        editGuideSketch: sketchIdx => {
                          setEditNode(null);
                          sketchSession.sketchActions.editSketch(sketchIdx, doc, { enterPathEdit: true });
                        },
                        editGuideSkeleton: c.openSkeletonEditor
                          ? skeletonIdx => {
                              setEditNode(null);
                              c.openSkeletonEditor(skeletonIdx);
                            }
                          : undefined,
                        createGuideSketch: () => {
                          setEditNode(null);
                          const sketchCmd = commands.find(item => item.id === 'sketch');
                          if (sketchCmd) start(sketchCmd);
                        },
                        create3DGuideSketch: () => {
                          setEditNode(null);
                          const sketch3dCmd = commands.find(item => item.id === 'sketch3d') ?? SKETCH3D_COMMAND;
                          start(sketch3dCmd);
                        },
                      }}
                      inset={{
                        roundedPending: !!parameterEdit?.roundedInset,
                        detach: applyRoundedInsetEdit,
                        problem: insetSource.problem,
                        relink: insetSource.start ? { start: insetSource.start, cancel: insetRelink.cancel, reviewing: !!insetReview } : undefined,
                      }}
                      worker={{ engine, nextRevision: () => revision.current++ }}
                      onNotice={setToast}
                      changes={{
                        canChangeDocument,
                        commit,
                        stageFeatureCandidate,
                        onTnpReviewItems: c.tnpReview.setFromRematch,
                        onOpenTnpReview: c.tnpReview.reopen,
                        onNotice: n => { if (!inPlaceNow.current) setToast(n); },
                      }}
                      editor={{
                        onFilletStations: publishFilletStations,
                        filletEndpoints: replacementEndpointLocations ?? historyEndpointLocations,
                        alignPreview: historyAlign,
                        nodeEditorPreview,
                        oppositeRadiusPreview,
                        readAlignTargets: readAlignHistoryTargets,
                        draftFaceReplacement: heldDraftFace.available ? heldDraftFace : undefined,
                        shellFaceReplacement,
                        edgeReplacement,
                        onDraft: reportNodeEditorDraft,
                        onAskAiRepair: resolved => featureDiagnostic.askAi(resolved),
                        pending: parameterEdit?.kind === 'direct',
                        onDelete: opener => deleteNode(editNode, opener),
                        onToggleSuppress: () => { void toggleSuppress(editNode); },
                        onClose: () => closeHistoryEditor(() => {
                          heldDraftFace.cancel();
                          shellFaceEditor.cancel();
                          finishEdgeEditor.cancel();
                          discardDirectCandidateRef.current();
                        }),
                      }}
                    />
                      </Suspense>
                    </SilentLazyBoundary>
                  </div>
                )}
                <SelectionInspector
                  model={{ doc, evaluated, bodies, fresh, busy, massReady }}
                  selection={selection}
                  materialSettings={{ material, setMaterial }}
                  display={{
                    showBox,
                    setShowBox,
                    inertiaAt,
                    setInertiaAt,
                    showMeshWireframe: viewDisplay.controls.showMeshWireframe,
                    onToggleMeshWireframe: () => viewDisplay.controls.setShowMeshWireframe(prev => !prev),
                  }}
                  printObjectsMode={modelExports.threeMfObjectsMode}
                  workspace={workspace}
                  assemblyActions={{
                    onInsertPart: () => {
                      interference.close();
                      if (c.chat) c.setChat(false);
                      c.layout.setDockCollapsed(false);
                      if (!c.dockDocked) c.layout.setDockSheet(true);
                      setLibraryOpen(true);
                    },
                    onAddMate: () => {
                      interference.close();
                      if (c.chat) c.setChat(false);
                      c.layout.setDockCollapsed(false);
                      if (!c.dockDocked) c.layout.setDockSheet(true);
                      assembly.start();
                    },
                    onOpenDesign: () => {
                      c.requestWorkspace('Design');
                    },
                  }}
                  heroProps={{
                    editNode,
                    hasOpenPathSweepCard: Boolean(openPathSweepTarget),
                    onOpenFeature: idx => { c.openFeatureEditor(idx); },
                    onEditSketch: skIdx => {
                      setToast(null);
                      sketchSession.sketchActions.editSketch(skIdx, doc, { enterPathEdit: false });
                    },
                    onTriggerAction: handleHeroContextAction,
                    onNotify: notice => { setToast({ title: notice.title, detail: '', hint: notice.hint ?? '' }); },
                  }}
                  changes={{
              commit,
              setSelection,
              edgesToCurves: sketchSession.sketchActions.edgesToCurves,
              edgePipe: () => { c.createSweepFromSelectedEdges({ profileKind: 'circle', diameterMm: 8, wallMm: 0 }); },
              edgeSweep: () => { c.createSweepFromSelectedEdges({ profileKind: 'rectangle', widthMm: 8, heightMm: 6 }); },
              edgeMove: () => {
                const moveEdgeCmd = commands.find(item => item.id === 'direct-move-edge');
                if (moveEdgeCmd) start(moveEdgeCmd);
              },
              edgeRuledSurface: () => {
                const ruledCmd = commands.find(item => item.id === 'ruled-surface');
                if (ruledCmd) start(ruledCmd);
              },
              editEdgeSourceSketch: c.edgeSourceSketch ? () => { c.editSelectedEdgeSourceSketch(); } : undefined,
              vertexStart3DSketch: () => { c.start3DSketchAtSelectedVertex(); },
              vertexHole: c.vertexPlanarFace ? () => { c.startHoleAtSelectedVertex(); } : undefined,
              vertex3DLine: () => { c.create3DLineFromSelectedVertices(); },
              vertex3DPipe: () => { c.create3DPipeFromSelectedVertices(); },
              vertexThreePointPlaneSketch: () => { c.createThreePointPlaneAndSketch(); },
              onStartSketch: () => {
                const sketchCmd = commands.find(item => item.id === 'sketch');
                if (sketchCmd) start(sketchCmd);
              },
              loadBendTable,
              setFlatView,
              unfoldedSheetKeys,
              toggleSheetUnfold3D,
              setCutListView,
              separate,
              printFace: {
                apply: (body, faceIndex) => { void applyPrintFace(body, faceIndex); },
                reset: body => { void resetBodyPrintFace(body); },
              },
              fitBounds: bounds => viewport.current?.fit(bounds),
              vertexExtrude,
              matchBoxDimensions,
              deleteSelection,
              exportSelectedStep: indices => { void modelExports.exportSelectedBodiesStep(indices); },
              exportSelectedStl: () => modelExports.askSelectedStlExport(),
              onRunMeshCommand: (cmdId, targetBody) => {
                if (cmdId === 'mesh-repair') {
                  setActive(null);
                  const liveDoc = docNow.current;
                  let nodeIdx = targetBody ? refOf(targetBody).node : -1;
                  const sourceNodeIndex = nodeIdx >= 0 ? nodeIdx : undefined;
                  if (nodeIdx >= 0 && liveDoc.nodes[nodeIdx]?.kind !== 'mesh') {
                    const visited = new Set<number>();
                    let cur: number | undefined = nodeIdx;
                    while (cur !== undefined && !visited.has(cur)) {
                      visited.add(cur);
                      const curNode: (typeof liveDoc.nodes)[number] | undefined = liveDoc.nodes[cur];
                      if (curNode?.kind === 'mesh') { nodeIdx = cur; break; }
                      const parentRef: unknown = curNode && 'parent' in curNode && curNode.parent && typeof curNode.parent === 'object' && 'node' in curNode.parent
                        ? (curNode.parent as { node?: number }).node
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
                    const evaluatedMesh = targetBody && targetBody.mesh.positions.length > 0 && targetBody.mesh.indices.length > 0
                      ? { positions: targetBody.mesh.positions, indices: targetBody.mesh.indices, sourceNodeIndex }
                      : undefined;
                    void c.editRepair(nodeIdx, evaluatedMesh);
                    return;
                  }
                  const locale = loadStudioLocale();
                  setToast({
                    title: studioT(locale, 'mesh.repair.noMeshTargetTitle'),
                    hint: studioT(locale, 'mesh.repair.noMeshTargetHint'),
                    detail: '',
                  });
                  return;
                }
                const cmd = commands.find(item => item.id === cmdId) ?? PALETTE_EXTRA.find(item => item.id === cmdId);
                if (!cmd) return;
                if (targetBody) {
                  const bodyIdx = bodies.findIndex(item => item.key === targetBody.key);
                  if (bodyIdx >= 0) {
                    const nextSel = { faces: [], edges: [], bodies: [bodyIdx] };
                    setSelection(nextSel);
                    start(cmd, undefined, nextSel);
                    return;
                  }
                }
                start(cmd);
              },
            }}
          >
            {selection.sketches?.length === 1 && !selection.faces.length && !selection.edges.length && !selection.bodies.length && !selection.vertices?.length && !skeletonSel.length && editNode === null && (() => {
              const skIdx = selection.sketches[0];
              const skNode = doc.nodes[skIdx];
              if (!skNode || skNode.kind !== 'sketch' || skNode.suppressed) return null;
              const closed = isClosedProfileSketchNode(skNode);
              let shapeCount = 0;
              try {
                const shapes = sketchShapes(skNode as SketchNode, doc.parameters);
                shapeCount = (shapes.shape ? 1 : 0) + shapes.done.length;
              } catch {
                shapeCount = (skNode.regions?.length ?? 0) + (skNode.holes?.length ?? 0) + 1;
              }
              const label = formatTreeFeatureLabel(featureLabel(skNode, skIdx, doc.nodes), loadStudioLocale());
              const refPlaneNode = skNode.planeRef !== undefined ? doc.nodes[skNode.planeRef] : undefined;
              let effectivePlane = skNode.plane;
              if (!effectivePlane && skNode.planeRef !== undefined) {
                try { effectivePlane = evaluateConstructionPlaneNode(doc, skNode.planeRef, undefined, brepsForDoc(doc)).plane; } catch { /* fallback */ }
              }
              const planeLabel = refPlaneNode && skNode.planeRef !== undefined
                ? formatTreeFeatureLabel(featureLabel(refPlaneNode, skNode.planeRef, doc.nodes), loadStudioLocale())
                : !effectivePlane || Math.abs(effectivePlane.normal[2]) > 0.99
                  ? (effectivePlane && Math.abs(effectivePlane.origin[2]) > 1e-4 ? `XY (Z=${fmt(effectivePlane.origin[2])} mm)` : 'XY')
                  : Math.abs(effectivePlane.normal[1]) > 0.99
                    ? (Math.abs(effectivePlane.origin[1]) > 1e-4 ? `XZ (Y=${fmt(effectivePlane.origin[1])} mm)` : 'XZ')
                    : Math.abs(effectivePlane.normal[0]) > 0.99
                      ? (Math.abs(effectivePlane.origin[0]) > 1e-4 ? `YZ (X=${fmt(effectivePlane.origin[0])} mm)` : 'YZ')
                      : '3D';
              const extrudeCmd = commands.find(item => item.id === 'extrude');
              const revolveCmd = commands.find(item => item.id === 'revolve');
              return (
                <div className="insp-body part-summary" data-selected-sketch-card="true">
                  <div className="insp-row-head">
                    <span className="insp-group-title truncate">{label}</span>
                    <span className="insp-pill">{closed ? t('inspector.sketch.closed') : t('inspector.sketch.open')}</span>
                  </div>
                  <div className="insp-metrics">
                    <div className="insp-metric">
                      <span className="insp-metric-label">{t('inspector.sketch.plane')}</span>
                      <b className="insp-metric-val">{planeLabel}</b>
                    </div>
                    <div className="insp-metric">
                      <span className="insp-metric-label">{t('inspector.sketch.shapes')}</span>
                      <b className="insp-metric-val">{Math.max(1, shapeCount)}</b>
                    </div>
                  </div>
                  {(() => {
                    const resolvedPlane = resolveSketchNodePlane(doc, skIdx);
                    const activePreset = classifySketchPlanePreset(resolvedPlane);
                    const origin = resolvedPlane.origin;
                    const applyOriginAxis = (axisIndex: 0 | 1 | 2, nextVal: number) => {
                      if (!Number.isFinite(nextVal)) return;
                      const nextOrigin: [number, number, number] = [origin[0], origin[1], origin[2]];
                      nextOrigin[axisIndex] = nextVal;
                      commit(repositionSketchPlaneInDoc(doc, skIdx, { origin: nextOrigin }));
                    };
                    return (
                      <div className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-background/40 p-2" data-sketch-plane-mover="true">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-medium text-muted-foreground">{t('inspector.sketch.move3d')}</span>
                          <div className="inline-flex items-center gap-1" role="group" aria-label={t('inspector.sketch.planePreset')}>
                            {(['xy', 'xz', 'yz'] as const satisfies readonly SketchPlanePreset[]).map(preset => {
                              const isActive = activePreset === preset;
                              return (
                                <Button
                                  key={preset}
                                  type="button"
                                  size="xs"
                                  variant={isActive ? 'secondary' : 'outline'}
                                  className={isActive ? 'h-6 border-primary bg-primary/15 px-2 text-[12px] font-semibold text-[var(--studio-accent-text)]' : 'h-6 px-2 text-[12px]'}
                                  aria-pressed={isActive}
                                  data-sketch-plane-preset={preset}
                                  onClick={() => commit(repositionSketchPlaneInDoc(doc, skIdx, { preset }))}
                                >
                                  {preset.toUpperCase()}
                                </Button>
                              );
                            })}
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['X', 'Y', 'Z'] as const).map((axisName, axisIndex) => (
                            <label key={axisName} className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
                              <span>{axisName} (mm)</span>
                              <SketchOriginAxisInput
                                axisName={axisName}
                                value={origin[axisIndex]!}
                                onCommit={val => applyOriginAxis(axisIndex as 0 | 1 | 2, val)}
                              />
                            </label>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 pt-1">
                          <span className="text-[11px] font-medium text-muted-foreground">{t('inspector.sketch.rotate3d')}</span>
                          <div className="inline-flex items-center gap-1">
                            {([['X', 0], ['Y', 1], ['Z', 2]] as const).map(([labelAxis, axisIdx]) => (
                              <Button
                                key={labelAxis}
                                type="button"
                                size="xs"
                                variant="outline"
                                className="h-6 px-1.5 text-[11px]"
                                data-sketch-rotate-axis={labelAxis.toLowerCase()}
                                onClick={() => commit(rotateSketchInDoc(doc, skIdx, axisIdx, 15))}
                              >
                                {labelAxis} +15°
                              </Button>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[11px] font-medium text-muted-foreground">{t('inspector.sketch.scale3d')}</span>
                          <div className="inline-flex items-center gap-1">
                            {([0.5, 1.5, 2] as const).map(f => (
                              <Button
                                key={f}
                                type="button"
                                size="xs"
                                variant="outline"
                                className="h-6 px-1.5 text-[11px]"
                                data-sketch-scale-factor={String(f)}
                                onClick={() => {
                                  const nextDoc = scaleSketchInDoc(doc, skIdx, f);
                                  if (nextDoc !== doc) commit(nextDoc);
                                }}
                              >
                                {f}×
                              </Button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <Button
                      type="button"
                      variant="default"
                      size="xs"
                      className="col-span-2"
                      data-sketch-card-edit="true"
                      onClick={() => sketchSession.sketchActions.editSketch(skIdx, doc, { enterPathEdit: !closed })}
                    >
                      {t('inspector.sketch.edit')}
                    </Button>
                    {closed && extrudeCmd && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        data-sketch-card-extrude="true"
                        onClick={() => start(extrudeCmd)}
                      >
                        {t('inspector.sketch.extrude')}
                      </Button>
                    )}
                    {closed && revolveCmd && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        data-sketch-card-revolve="true"
                        onClick={() => start(revolveCmd)}
                      >
                        {t('inspector.sketch.revolve')}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => viewport.current?.fit()}
                    >
                      {t('inspector.sketch.fit')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={e => deleteNode(skIdx, e.currentTarget)}
                    >
                      {t('inspector.sketch.delete')}
                    </Button>
                  </div>
                </div>
              );
            })()}
            {(selection.sketches?.length ?? 0) >= 2 && !selection.faces.length && !selection.edges.length && !selection.bodies.length && !selection.vertices?.length && !skeletonSel.length && editNode === null && (() => {
              const skIndices = selection.sketches ?? [];
              const labels = skIndices
                .map(i => (doc.nodes[i]?.kind === 'sketch' ? formatTreeFeatureLabel(featureLabel(doc.nodes[i], i, doc.nodes), loadStudioLocale()) : null))
                .filter((x): x is string => x !== null);
              if (labels.length < 2) return null;
              const surfaceLoftCmd = commands.find(item => item.id === 'surface-loft');
              const loftCmd = commands.find(item => item.id === 'loft');
              return (
                <div className="insp-body part-summary" data-selected-sketches-card="true">
                  <div className="insp-row-head">
                    <span className="insp-group-title truncate" data-selected-sketches-status="true">
                      {t('inspector.sketch.selectedMany', { count: labels.length })}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-muted-foreground">{t('inspector.sketch.multiHint')}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {labels.map((name, idx) => (
                      <span key={`${name}-${idx}`} className="insp-pill">{name}</span>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1.5">
                    {surfaceLoftCmd && (
                      <Button
                        type="button"
                        variant="default"
                        size="xs"
                        data-sketches-card-surface-loft="true"
                        onClick={() => start(surfaceLoftCmd)}
                      >
                        {t('cmd.surfaceLoft')}
                      </Button>
                    )}
                    {loftCmd && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        data-sketches-card-loft="true"
                        onClick={() => start(loftCmd)}
                      >
                        {t('cmd.loft')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })()}
            {skeletonSel.length > 0 && !selection.faces.length && !selection.edges.length && !selection.bodies.length && !selection.vertices?.length && (() => {
              const picked = skeletonItems.filter(item => skeletonSel.includes(item.index));
              if (!picked.length) return null;
              const single = picked.length === 1 ? picked[0] : null;
              const singleHasClosedLoop = single ? extractClosed3DSkeletonLoopCurves(doc.nodes[single.index], doc.parameters) !== null : false;
              const box = pointsBounds(picked.flatMap(item => item.points));
              const ownedSweeps = single ? findDependentOpenPathSweepsBySkeleton(doc, single.index) : [];
              const primaryOwnerSweep = ownedSweeps[0]?.sweepIndex;
              const primaryOwnerName =
                primaryOwnerSweep !== undefined && doc.nodes[primaryOwnerSweep]
                  ? formatTreeFeatureLabel(featureLabel(doc.nodes[primaryOwnerSweep], primaryOwnerSweep, doc.nodes), loadStudioLocale())
                  : null;
              return (
                <div className="insp-body part-summary" data-skeleton-inspector-card="true">
                  <div className="insp-row-head">
                    <span className="insp-group-title truncate">
                      {single ? formatTreeFeatureLabel(single.name, loadStudioLocale()) : t('inspector.skeleton.selectedMany', { count: picked.length })}
                    </span>
                    <span className="insp-pill">{t('inspector.skeleton.badge')}</span>
                  </div>
                  <div className="insp-metrics">
                    {single && (
                      <>
                        <div className="insp-metric">
                          <span className="insp-metric-label">{t('inspector.skeleton.points')}</span>
                          <b className="insp-metric-val">{single.points.length}</b>
                        </div>
                        <div className="insp-metric">
                          <span className="insp-metric-label">{t('inspector.skeleton.segments')}</span>
                          <b className="insp-metric-val">{single.segments.length}</b>
                        </div>
                      </>
                    )}
                    {box && (
                      <div className="insp-metric insp-metric-wide">
                        <span className="insp-metric-label">{t('inspector.skeleton.bounds')}</span>
                        <b className="insp-metric-val">{[0, 1, 2].map(k => fmt(Math.round((box.max[k] - box.min[k]) * 100) / 100)).join(' × ')} mm</b>
                      </div>
                    )}
                  </div>
                  {primaryOwnerName && primaryOwnerSweep !== undefined && (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-secondary/40 px-2.5 py-1.5 text-xs">
                      <span className="truncate text-muted-foreground">
                        {t('inspector.skeleton.ownedByLabel', { name: primaryOwnerName })}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-6 shrink-0 px-2 text-primary hover:text-primary"
                        data-skeleton-select-owner="true"
                        onClick={() => {
                          const ownerBodyIdx = bodies.findIndex(
                            b => resolveOriginatingOpenPathSweep(doc, refOf(b).node)?.sweepIndex === primaryOwnerSweep,
                          );
                          if (ownerBodyIdx >= 0) {
                            setSelection({ faces: [], edges: [], bodies: [ownerBodyIdx] });
                            setEditNode(null);
                          } else {
                            setEditNode(primaryOwnerSweep);
                          }
                        }}
                      >
                        {t('inspector.skeleton.selectOwner', { name: primaryOwnerName })}
                      </Button>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {single && (
                      <Button
                        type="button"
                        variant={primaryOwnerSweep !== undefined ? 'default' : 'outline'}
                        size="xs"
                        className={primaryOwnerSweep !== undefined ? 'col-span-2' : undefined}
                        data-skeleton-edit-path="true"
                        onClick={() => openSkeletonEditor(single.index)}
                      >
                        {t('inspector.skeleton.edit3DSketch')}
                      </Button>
                    )}
                    {single && singleHasClosedLoop && (
                      <Button
                        type="button"
                        variant="default"
                        size="xs"
                        data-skeleton-surface-patch="true"
                        onClick={() => {
                          const patchCmd = commands.find(c => c.id === 'surface-patch');
                          if (patchCmd) start(patchCmd);
                        }}
                      >
                        {t('cmd.surfacePatch')}
                      </Button>
                    )}
                    <Button type="button" variant="outline" size="xs" onClick={() => viewport.current?.fit(box ?? undefined)}>
                      {t('inspector.skeleton.fit')}
                    </Button>
                    {single && (
                      <Button type="button" variant="outline" size="xs" onClick={() => toggleSkeletonHidden(single.key)}>
                        {single.hidden ? t('inspector.skeleton.show') : t('inspector.skeleton.hide')}
                      </Button>
                    )}
                    {single && primaryOwnerSweep === undefined && (
                      <>
                        <Button
                          type="button"
                          variant="default"
                          size="xs"
                          data-skeleton-quick-pipe="true"
                          onClick={() => c.createSweepFrom3DSkeleton(single.index, { profileKind: 'circle', diameterMm: 8, wallMm: 0, cornerRadiusMm: 0 })}
                        >
                          {t('inspector.skeleton.pipe')}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          data-skeleton-quick-hollow-pipe="true"
                          title={t('inspector.skeleton.hollowPipeTip')}
                          onClick={() => c.createSweepFrom3DSkeleton(single.index, { profileKind: 'circle', diameterMm: 8, wallMm: 1.5, cornerRadiusMm: 4.4 })}
                        >
                          {t('inspector.skeleton.hollowPipe')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          data-skeleton-quick-sweep="true"
                          onClick={() => c.createSweepFrom3DSkeleton(single.index, { profileKind: 'rectangle', widthMm: 8, heightMm: 6 })}
                        >
                          {t('inspector.skeleton.sweep')}
                        </Button>
                      </>
                    )}
                  </div>
                  {single && primaryOwnerSweep === undefined && (
                    <div className="mt-2">
                      <SilentLazyBoundary key={`skel-sweep-card-${single.index}`}>
                        <Suspense fallback={null}>
                          <OpenPathSweepCard
                            key={`skel-sweep-card-${single.index}`}
                            mode="sketch-node"
                            defaultProfileKind="circle"
                            onCreateSweep={opts => c.createSweepFrom3DSkeleton(single.index, opts)}
                          />
                        </Suspense>
                      </SilentLazyBoundary>
                    </div>
                  )}
                </div>
              );
            })()}
            {edgeInspection.panel}
            {edgeInspection.combControls}
                </SelectionInspector>
              </>
            );
          })()}
          {showSecondaryTools && measurementReadouts.pinnedPanel}
          {showSecondaryTools && (
            <SilentLazyBoundary key="named-section-views">
              <Suspense fallback={null}>
                <NamedSectionViews sectionViews={sectionViews} />
              </Suspense>
            </SilentLazyBoundary>
          )}
          </>
        )}
        </Suspense>
        </SilentLazyBoundary>
      </div>
    </Profiler>
  );
}
