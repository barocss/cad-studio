import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type { PartInstance } from '@barocss/cad-model/doc';
import type { SketchState } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { linkSource } from '../../storage/linked';
import { getSketchShapes } from '../../sketch/sketch2dTransform';
import { resolveLeftPanelTreeModel } from '../studioLiveTreeModel';
import { LeftNavigationPanel } from '../../ui/LeftNavigationPanel';
import { findDependentOpenPathSweepsBySkeleton } from '../../sketch/openPathSweepBridge';
import { ModelBrowser } from '../../ui/ModelBrowser';
const SketchLayersPanel = lazy(() => import('../../ui/SketchLayersPanel').then(m => ({ default: m.SketchLayersPanel })));
import { useStudioT } from '../../i18n/StudioLocaleContext';
import { countRenderedInstanceBodies, resolveBrowserBodyReadout } from '../../ui/studioBodyReadout';
import { syncActiveFeatureStepNode } from '../../state/useFeatureHistory';
import {
  registerPromotedVariableCommitter,
  useReconciledPromotedVariables,
} from '../../state/promotedMeasuredVariablesStore';
import type { StudioSessionController } from './useStudioSessionController';

const ParametersPanel = lazy(() => import('../../ui/ParametersPanel').then(m => ({ default: m.ParametersPanel })));
const DesignTablePanel = lazy(() => import('../../ui/DesignTablePanel').then(m => ({ default: m.DesignTablePanel })));
const DerivedPartPanel = lazy(() => import('../../ui/DerivedPartPanel').then(m => ({ default: m.DerivedPartPanel })));
const StudioBrowserPanels = lazy(() => import('../../ui/StudioBrowserPanels').then(m => ({ default: m.StudioBrowserPanels })));
const VersionsPanel = lazy(() => import('../../storage/VersionsPanel').then(m => ({ default: m.VersionsPanel })));

export interface StudioLeftPanelSketchLayersProps {
  readonly selectedShapeIndices: readonly number[];
  readonly hoveredShapeIndex: number | null;
  readonly onChangeSelectedShapes: (indices: readonly number[]) => void;
  readonly onHoverShape: (index: number | null) => void;
  readonly onRequestPathEdit: (index: number) => void;
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
  readonly onNotify?: (title: string, hint?: string) => void;
}

/**
 * Controller-bound Left Navigation Panel (#934, #126):
 * Composes Tree (ModelBrowser + 2D Sketch Elements when sketching), Specs (Parameters + Brief/Requirements/References),
 * and Versions (Project/Branches/History) in a collapsible 260px left column.
 */
export function StudioLeftPanel({
  c,
  sketchLayers,
}: {
  c: StudioSessionController;
  sketchLayers?: StudioLeftPanelSketchLayersProps;
}) {
  const t = useStudioT();
  const [sketchLeftMode, setSketchLeftMode] = useState<'elements' | 'model'>('elements');
  const {
    doc, evaluated, namesDoc, bodies, fresh, busy, docGeneration, viewportInstances, placedBusy, sectionViews, referenceCanvases,
    chatRunning, previewBodies, chatPreviewDoc,
    selection, setSelection, instanceSel, setInstanceSel, directSel, setDirectSel, setMenu,
    expanded, setExpanded, renaming, setRenaming, editNode, setEditNode, setRowHover,
    active, sketch, rendering, drawing,
    leftPanelTab, setLeftPanelTab, leftPanelHidden, layout,
    referenceBrowser, browserActions, browserOpen, toggleBrowser, clearReferencePreview,
    commit, editRepair, freeSketches, pickProfile, skeletonItems, skeletonSel, pickSkeleton, toggleSkeletonHidden, openSkeletonEditor, sketchSession, workspaceModeExit,
    instanceEdit, pickInstanceRow, editInstanceRow, commitInstances, cutDraft, cutEditor, deleteCut, startInPlace, inPlace,
    retargetActiveSweep, commitDirect,
    answerQuestions, acceptAll, confirmBrief, addDrawingFile, setToast,
    refLocal, refErrors, refPending, keepoutVerdicts, addReferenceFile, placeRef, removeRef, refTool,
    spec, specRunning, specStale, failingOnly, setFailingOnly, setRequirement,
    historyOpen, setHistoryOpen, saveShared, referenceLabels, refMarks, refProblems, refChoices,
    previewReference, settleRef, showRefChoices,
    parameterActions, drivenState, highlightedUsage, highlightedReaders, selectParameterUsage, selectAllParameterUsages, submitDriven, editChangeDiff,
    versionsVisible, project, makeVersion, compareBase, setCompareBase,
    evaluateVersion, checkpointReview, versionActions, cancelLocalCandidateReview, hideCandidatePreview,
    candidateReview, candidateAvailable, toggleCandidatePreview, decideTaskRunCandidate, insertPart, modelExports, deleteNode, deleteBodies, deleteSelection, toggleSuppress, setHistoryMenu,
  } = c;

  useEffect(() => {
    syncActiveFeatureStepNode(editNode);
    return () => syncActiveFeatureStepNode(null);
  }, [editNode]);

  useEffect(() => registerPromotedVariableCommitter(commit), [commit]);
  const promotedVariables = useReconciledPromotedVariables(doc);

  const instances = doc.instances;
  const toggleHidden = useCallback((inst: PartInstance) => {
    commitInstances((instances ?? []).map(i => i.id === inst.id ? { ...i, hidden: !i.hidden } : i));
  }, [instances, commitInstances]);
  const toggleGhost = useCallback((inst: PartInstance) => {
    commitInstances((instances ?? []).map(i => i.id === inst.id ? { ...i, ghost: i.ghost ? undefined : true } : i));
  }, [instances, commitInstances]);

  const panelVisible = browserOpen && !leftPanelHidden;
  const needBrowserPanels = panelVisible && (leftPanelTab === 'specs' || leftPanelTab === 'versions');
  const browserPanelsProps = needBrowserPanels ? {
    doc,
    bodies,
    specification: { onAnswer: answerQuestions, onAcceptAll: acceptAll, confirmBrief },
    drafts: { addDrawing: addDrawingFile, commit, notice: setToast },
    references: {
      local: refLocal,
      errors: refErrors,
      pending: refPending,
      verdicts: keepoutVerdicts,
      onAddFile: addReferenceFile,
      onPlace: placeRef,
      onRemove: removeRef,
      onDatum: (reference: string, face: string, kind: 'plane' | 'axis') => void refTool('add_datum', { reference, face, kind }),
      onEnvelope: (reference: string, offset: number, clearance: number) => void refTool('add_keepout', { around: reference, offset, shape: 'box', clearance }),
    },
    requirements: { spec, specRunning, specStale, failingOnly, setFailingOnly, setSelection, setRequirement },
    history: { historyOpen, setHistoryOpen, saveShared },
    decisions: !sketch && !active && !rendering && (refMarks.length > 0 || refProblems.length > 0)
      ? { referenceLabels, refMarks, refProblems, refChoices, previewReference, settleRef, showRefChoices }
      : null,
  } : null;

  const treeModel = resolveLeftPanelTreeModel({
    doc,
    evaluated,
    namesDoc,
    bodies,
    fresh,
    chatRunning,
    previewBodies,
    chatPreviewDoc,
  });

  const paramCount = Object.keys(doc.parameters).length + drivenState.entries.length;
  const renderedInstanceBodyCount = countRenderedInstanceBodies(viewportInstances) + c.meshAssembly.bodyCount;
  const browserReadout = resolveBrowserBodyReadout({
    rootBodyCount: treeModel.bodies.length,
    instanceCount: treeModel.doc.instances?.length ?? 0,
    renderedInstanceBodyCount,
    fresh: treeModel.fresh,
    busy: treeModel.livePreviewActive ? false : busy,
    instancesBusy: placedBusy,
  });
  const sketchElementCount = sketch ? getSketchShapes(sketch).length + referenceCanvases.canvases.length : 0;
  const badges = useMemo(
    () => ({ tree: sketch ? sketchElementCount : browserReadout.count, specs: paramCount || null }),
    [browserReadout.count, paramCount, sketch, sketchElementCount],
  );
  const showSketchElements = Boolean(sketch && sketchLayers && sketchLeftMode === 'elements');
  const sketchRefImages = useMemo(
    () =>
      referenceCanvases.canvases.map(item => ({
        id: item.id,
        name: item.name,
        visible: !item.hidden,
        opacity: item.opacity,
      })),
    [referenceCanvases.canvases],
  );

  return (
    <LeftNavigationPanel
      open={browserOpen}
      tab={leftPanelTab}
      hidden={leftPanelHidden}
      width={c.leftPanelEffectiveWidth}
      maxWidth={c.leftPanelMaxWidth}
      onWidth={layout.setLeftPanelWidth}
      onResetWidth={layout.resetLeftPanelWidth}
      badges={badges}
      onToggle={toggleBrowser}
      onSelectTab={setLeftPanelTab}
      onCollapse={clearReferencePreview}
      treeContent={panelVisible && leftPanelTab === 'tree' ? (
        <div className="flex h-full min-h-0 flex-col">
          {sketch && sketchLayers && (
            <div className="grid grid-cols-2 gap-1 border-b border-border/60 p-1.5" role="tablist" aria-label="Sketch navigator view" data-sketch-left-switcher="true">
              <Button
                type="button"
                size="xs"
                variant={sketchLeftMode === 'elements' ? 'secondary' : 'ghost'}
                className="h-[30px] rounded-md text-[12px] font-medium"
                aria-selected={sketchLeftMode === 'elements'}
                data-sketch-left-tab="elements"
                onClick={() => setSketchLeftMode('elements')}
              >
                {t('sketch.layers.title')} ({sketchElementCount})
              </Button>
              <Button
                type="button"
                size="xs"
                variant={sketchLeftMode === 'model' ? 'secondary' : 'ghost'}
                className="h-[30px] rounded-md text-[12px] font-medium"
                aria-selected={sketchLeftMode === 'model'}
                data-sketch-left-tab="model"
                onClick={() => setSketchLeftMode('model')}
              >
                {t('sketch.layers.modelTree')}
              </Button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-hidden">
            {showSketchElements && sketch && sketchLayers ? (
              <Suspense fallback={null}>
              <SketchLayersPanel
                sketch={sketch}
                selectedShapeIndices={sketchLayers.selectedShapeIndices}
                hoveredShapeIndex={sketchLayers.hoveredShapeIndex}
                referenceImages={sketchRefImages}
                onChangeSelectedShapes={sketchLayers.onChangeSelectedShapes}
                onHoverShape={sketchLayers.onHoverShape}
                onRequestPathEdit={sketchLayers.onRequestPathEdit}
                onUpdateSketch={sketchLayers.onUpdateSketch}
                onNotify={sketchLayers.onNotify}
              />
              </Suspense>
            ) : (
        <ModelBrowser
          ref={referenceBrowser}
          embedded
          model={{
            doc: treeModel.doc,
            evaluated: treeModel.evaluated,
            namesDoc: treeModel.namesDoc,
            bodies: treeModel.bodies,
            generation: docGeneration,
            fresh: treeModel.fresh,
            busy: treeModel.livePreviewActive ? false : busy,
            renderedInstanceBodyCount,
            instancesBusy: placedBusy,
          }}
          actions={browserActions}
          sectionViews={sectionViews}
          referenceCanvases={referenceCanvases}
          state={{ open: browserOpen, toggle: toggleBrowser, blocked: browserActions.revealBlocked, onCollapse: clearReferencePreview }}
          geometry={{
            bodies: {
              selection,
              rows: { expanded, setExpanded, renaming, setRenaming, editNode, setRowHover, highlightedNodes: highlightedReaders?.nodeIndices },
              changes: {
                commit,
                commitVisibility: sketchSession.commitBodyVisibility,
                setSelection,
                setDirectSel,
                setInstanceSel,
                clearEditNode: () => setEditNode(null),
                rememberFocus: workspaceModeExit.rememberFocus,
                editRepair,
                editFeature: browserActions.editFeature,
                deleteSelection,
                deleteBody: bodyIndex => deleteBodies([bodyIndex]),
                toggleSuppress: nodeIndex => { void toggleSuppress(nodeIndex); },
                openStepMenu: (event, nodeIndex) => setHistoryMenu({ at: { x: event.clientX, y: event.clientY }, index: nodeIndex, focus: null, opener: event.currentTarget }),
                openBodyMenu: (event, bodyIndices, title) => setMenu({ at: { x: event.clientX, y: event.clientY }, selection: { faces: [], edges: [], bodies: [...bodyIndices] }, title }),
              },
            },
            sketches: {
              indices: freeSketches,
              selected: selection.sketches,
              highlightedIndices: highlightedReaders?.nodeIndices,
              onPick: pickProfile,
              onDelete: (index, opener) => deleteNode(index, opener),
            },
            skeletons: {
              // Owned 3D paths linked as `pathSkeleton` of a Pipe/Sweep body stay nested under their owning body
              // instead of duplicating in a separate top-level SKELETONS section (#296 / #805).
              items: skeletonItems.filter(item => findDependentOpenPathSweepsBySkeleton(doc, item.index).length === 0),
              selected: skeletonSel,
              onPick: pickSkeleton,
              onToggleHidden: toggleSkeletonHidden,
              onEdit: openSkeletonEditor,
              onDelete: (index, opener) => deleteNode(index, opener),
            },
            instances: {
              selection: instanceSel,
              edit: instanceEdit,
              dofFreedom: c.assembly.freedom,
              dofProblems: c.assembly.problems,
              dofMates: c.assembly.mates,
              onPick: pickInstanceRow,
              onEdit: editInstanceRow,
              onEditInPlace: !inPlace ? startInPlace : undefined,
              onToggleHidden: toggleHidden,
              onToggleGhost: toggleGhost,
            },
            cuts: { editing: cutDraft?.editing ?? null, onEdit: cutEditor.open, onDelete: deleteCut },
            direct: { selected: directSel, actions: { retarget: retargetActiveSweep, commit: commitDirect, selectGeometry: setDirectSel, selectModel: setSelection } },
            locked: !!active || !!sketch || rendering || drawing || treeModel.livePreviewActive,
          }}
        />
            )}
          </div>
        </div>
      ) : null}
      specsContent={panelVisible && leftPanelTab === 'specs' && browserPanelsProps ? (
        <Suspense fallback={<div className="muted small" style={{ padding: 12 }}>Loading specs…</div>}>
          <ParametersPanel
            doc={doc}
            bodies={bodies}
            busy={busy}
            resetScopeKey={docGeneration}
            showEditDiff={editChangeDiff.enabled}
            onToggleEditDiff={editChangeDiff.setEnabled}
            drivenValues={drivenState.values}
            drivenStale={busy}
            promotedVariables={promotedVariables}
            highlightedUsage={highlightedUsage}
            highlightedReaders={highlightedReaders}
            onSelectUsage={selectParameterUsage}
            onSelectAllUsages={selectAllParameterUsages}
            onDrivenChange={submitDriven}
            onChange={parameterActions.submit}
            onError={parameterActions.invalidInput}
            onClose={() => setLeftPanelTab('tree')}
          />
          <DesignTablePanel
            doc={doc}
            busy={busy}
            resetScopeKey={docGeneration}
            onApplyDoc={commit}
            onNotice={setToast}
          />
          <DerivedPartPanel
            doc={doc}
            busy={busy}
            onApplyDoc={commit}
            onNotice={setToast}
          />
          <StudioBrowserPanels section="specs" {...browserPanelsProps} />
        </Suspense>
      ) : null}
      versionsContent={panelVisible && leftPanelTab === 'versions' && browserPanelsProps ? (
        <Suspense fallback={<div className="muted small" style={{ padding: 12 }}>Loading versions…</div>}>
          {versionsVisible && (
            <VersionsPanel
              project={project}
              projectOpenFocus={{ remember: workspaceModeExit.rememberFocus, take: workspaceModeExit.takeFocus }}
              doc={doc}
              onMakeVersion={makeVersion}
              comparing={compareBase}
              onCompare={setCompareBase}
              evaluate={evaluateVersion}
              checkpointReview={checkpointReview}
              onPrepareFaceRepair={versionActions.prepareFaceRepair}
              onAttachApprovalEvidence={versionActions.attachApprovalEvidence}
              onCollapse={() => { cancelLocalCandidateReview(); hideCandidatePreview(); }}
              candidate={candidateReview ? {
                ...candidateReview,
                available: candidateAvailable,
                toggle: toggleCandidatePreview,
                decide: candidateReview.review.localRun ? decision => decideTaskRunCandidate(candidateReview.review, decision) : undefined,
              } : undefined}
              onInsert={path => void project.fileOf(path).then(f => { if (f) void insertPart(f, linkSource(path)); })}
              onOpen={versionActions.openVersion}
              onExportReleaseBundle={modelExports.exportReleaseBundle}
            />
          )}
          <StudioBrowserPanels section="history" {...browserPanelsProps} />
        </Suspense>
      ) : null}
    />
  );
}
