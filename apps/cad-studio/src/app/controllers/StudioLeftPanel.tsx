import { DockTab, DockTabs } from '@/components/ui/inspector';
import { Button } from '@/components/ui/button';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lookKey } from '@barocss/cad-model/app';
import { patternDeleteRefusal } from '@barocss/cad-model/assembly';
import { nextInstanceId } from '@barocss/cad-model/assembly/takenIds';
import { firstProblem } from '@barocss/cad-model/engine';
import { checkPartDelete } from '@barocss/cad-model/frames/skeleton';
import type { PartInstance } from '@barocss/cad-model/doc';
import type { SketchState } from '@barocss/cad-model/sketch';
import { linkSource } from '../../storage/linked';
import { getSketchShapes } from '../../sketch/sketch2dTransform';
import { shouldKeepProfilesVisibleForActiveCommand } from '../commandFirstProfile';
import { resolveLeftPanelTreeModel } from '../studioLiveTreeModel';
import { NARROW_VIEWPORT_BREAKPOINT } from '../../layout/useLayout';
import { LeftNavigationPanel, type WorkbenchRailProps } from '../../ui/LeftNavigationPanel';
import { isSkeletonVisibleInTopLevelTree } from '../../skeleton/skeletonBounds';
import { ModelBrowser } from '../../ui/ModelBrowser';
import { lazyNamed, SilentLazyBoundary } from '../resilientLazy';
import { LocalVersionSnapshotsCard } from '../../storage/LocalVersionSnapshotsCard';
import { migrateLocalSnapshotsScope } from '../../storage/localVersionSnapshots';
const loadSketchLayersPanel = () => import('../../ui/SketchLayersPanel');
const SketchLayersPanel = lazyNamed(loadSketchLayersPanel, 'SketchLayersPanel');
import { useStudioT } from '../../i18n/StudioLocaleContext';
import { countRenderedInstanceBodies, resolveBrowserBodyReadout } from '../../ui/studioBodyReadout';
import { syncActiveFeatureStepNode } from '../../state/useFeatureHistory';
import type { StudioSessionController } from './useStudioSessionController';

const ParametersPanel = lazyNamed(() => import('../../ui/ParametersPanel'), 'ParametersPanel');
const DesignTablePanel = lazyNamed(() => import('../../ui/DesignTablePanel'), 'DesignTablePanel');
const DerivedPartPanel = lazyNamed(() => import('../../ui/DerivedPartPanel'), 'DerivedPartPanel');
const StudioBrowserPanels = lazyNamed(() => import('../../ui/StudioBrowserPanels'), 'StudioBrowserPanels');
const VersionsPanel = lazyNamed(() => import('../../storage/VersionsPanel'), 'VersionsPanel');

const VERSIONS_SUSPENSE_TIMEOUT_MS = 4000;

function VersionsSuspenseFallback({
  doc,
  scopeKey,
  onOpen,
}: {
  readonly doc: StudioSessionController['doc'];
  readonly scopeKey: string;
  readonly onOpen: (next: StudioSessionController['doc']) => void;
}) {
  const t = useStudioT();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), VERSIONS_SUSPENSE_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, []);

  if (timedOut) {
    return (
      <div style={{ padding: 8 }}>
        <LocalVersionSnapshotsCard doc={doc} scopeKey={scopeKey} onOpen={onOpen} fallbackNotice />
      </div>
    );
  }

  return (
    <div className="muted small" style={{ padding: 12 }} data-versions-loading="true">
      {t('versions.loading')}
    </div>
  );
}

export interface StudioLeftPanelSketchLayersProps {
  readonly selectedShapeIndices: readonly number[];
  readonly hoveredShapeIndex: number | null;
  readonly onChangeSelectedShapes: (indices: readonly number[]) => void;
  readonly onHoverShape: (index: number | null) => void;
  readonly onRequestPathEdit: (index: number) => void;
  readonly onUpdateSketch: (updater: (prev: SketchState | null) => SketchState | null, opts?: { readonly transient?: boolean }) => void;
  readonly onSelectSketchTool?: (tool: 'select') => void;
  readonly onNotify?: (title: string, hint?: string) => void;
}

/**
 * Controller-bound Left Navigation Panel (#934, #126):
 * Composes Tree (ModelBrowser + 2D Sketch Elements when sketching), Specs (Parameters + Brief/Requirements/References),
 * and Versions (Project/Branches/History) in a collapsible 260px left column.
 */
export function StudioLeftPanel({
  c,
  inspectRailMode = false,
  onChangeInspectRailMode,
  pointerSelectMode = false,
  onChangePointerSelectMode,
  sketchLayers,
  hiddenConstructionPlanes,
  onToggleConstructionPlaneHidden,
}: {
  c: StudioSessionController;
  inspectRailMode?: boolean;
  onChangeInspectRailMode?: (active: boolean) => void;
  pointerSelectMode?: boolean;
  onChangePointerSelectMode?: (active: boolean) => void;
  sketchLayers?: StudioLeftPanelSketchLayersProps;
  hiddenConstructionPlanes?: ReadonlySet<number>;
  onToggleConstructionPlaneHidden?: (index: number) => void;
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

  const autoExpandedInitialBodyRef = useRef(false);
  const prevBodyLookToKeyRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (bodies.length === 0) {
      prevBodyLookToKeyRef.current = new Map();
      return;
    }
    const prevMap = prevBodyLookToKeyRef.current;
    const nextMap = new Map<string, string>();
    const migratedPairs: Array<[string, string]> = [];
    for (const b of bodies) {
      const root = lookKey(evaluated.nodes, b);
      nextMap.set(root, b.key);
      const prevKey = prevMap.get(root);
      if (prevKey && prevKey !== b.key) {
        migratedPairs.push([prevKey, b.key]);
      }
    }
    prevBodyLookToKeyRef.current = nextMap;

    if (!autoExpandedInitialBodyRef.current && bodies.length === 1) {
      const key = bodies[0]?.key;
      if (key) {
        autoExpandedInitialBodyRef.current = true;
        setExpanded(prev => (prev.includes(key) ? prev : [...prev, key]));
        return;
      }
    }
    if (migratedPairs.length > 0) {
      setExpanded(prev => {
        let changed = false;
        const nextSet = new Set(prev);
        for (const [oldKey, newKey] of migratedPairs) {
          if (nextSet.has(oldKey)) {
            nextSet.delete(oldKey);
            nextSet.add(newKey);
            changed = true;
          }
        }
        return changed ? [...nextSet] : prev;
      });
    }
  }, [bodies, evaluated.nodes, setExpanded]);

  useEffect(() => {
    syncActiveFeatureStepNode(editNode);
    return () => syncActiveFeatureStepNode(null);
  }, [editNode]);

  // Preload SketchLayersPanel on idle so clicking the left Sketch tab after a live deploy never hits a stale chunk (#1433).
  useEffect(() => {
    const preload = () => {
      void loadSketchLayersPanel().catch(() => {});
    };
    const win = window as unknown as { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(preload);
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(preload, 700);
    return () => window.clearTimeout(timer);
  }, []);

  // Keep local snapshots attached to the active document across renames even when Versions tab is closed (#1861).
  const prevDocScopeRef = useRef<string>(c.fileName?.trim() || 'local-session');
  const currentDocScope = c.fileName?.trim() || 'local-session';
  if (prevDocScopeRef.current !== currentDocScope) {
    migrateLocalSnapshotsScope(prevDocScopeRef.current, currentDocScope);
    prevDocScopeRef.current = currentDocScope;
  }

  // Hybrid 2+3 Phase 3 (<1280px responsive mini-pill): auto-collapse when viewport enters <1280px
  // and auto-expand when returning >=1280px, while respecting manual user expand/collapse within each band.
  const prevNarrowRef = useRef<boolean | null>(null);
  useEffect(() => {
    const isNarrow = layout.windowWidth > 0 && layout.windowWidth < NARROW_VIEWPORT_BREAKPOINT;
    if (prevNarrowRef.current === isNarrow) return;
    const wasInitial = prevNarrowRef.current === null;
    prevNarrowRef.current = isNarrow;
    if (isNarrow && c.browserOpen) {
      c.setBrowserOpen(false);
    } else if (!isNarrow && !wasInitial && !c.browserOpen) {
      c.setBrowserOpen(true);
    }
  }, [layout.windowWidth, c.browserOpen, c.setBrowserOpen]);

  const workbenchRail = useMemo<WorkbenchRailProps>(() => ({
    activeWorkspace: c.workspace,
    sketching: Boolean(sketch),
    hasActiveCommand: Boolean(active),
    pointerSelectMode,
    inspecting: Boolean(inspectRailMode || c.measurementReadouts?.hasActiveMeasurement || c.section),
    rememberFocus: workspaceModeExit.rememberFocus,
    onSelectPointerMode: () => {
      onChangeInspectRailMode?.(false);
      onChangePointerSelectMode?.(true);
      if (sketch) {
        sketchSession.finishSketch();
      } else if (active || c.measurementReadouts?.hasActiveMeasurement) {
        c.cancel();
      } else if (c.workspace !== 'Design') {
        c.requestWorkspace('Design');
      }
    },
    onRequestWorkspace: (mode, event) => {
      onChangeInspectRailMode?.(false);
      onChangePointerSelectMode?.(false);
      if (sketch && mode === 'Design') {
        sketchSession.finishSketch();
        return;
      }
      c.requestWorkspace(mode, event);
    },
    onRequestSketch: event => {
      onChangeInspectRailMode?.(false);
      onChangePointerSelectMode?.(false);
      c.requestSketchWorkspace(event);
    },
    onFinishSketch: sketchSession.finishSketch,
    onRequestInspect: () => {
      onChangePointerSelectMode?.(false);
      if (sketch) {
        sketchSession.finishSketch();
      }
      if (c.workspace !== 'Design' && c.workspace !== 'Assemble') {
        const hasAssembly = (c.docNow.current.instances?.length ?? 0) > 0;
        c.requestWorkspace(hasAssembly ? 'Assemble' : 'Design');
        onChangeInspectRailMode?.(true);
        return;
      }
      onChangeInspectRailMode?.(!inspectRailMode);
    },
    onOpenPreferences: () => c.openPreferencesDialog('navigation'),
    onOpenHelp: () => c.setHelp(true),
  }), [
    c.workspace,
    sketch,
    active,
    pointerSelectMode,
    c.measurementReadouts?.hasActiveMeasurement,
    c.section,
    inspectRailMode,
    onChangeInspectRailMode,
    onChangePointerSelectMode,
    workspaceModeExit.rememberFocus,
    c.cancel,
    c.requestWorkspace,
    c.requestSketchWorkspace,
    sketchSession.finishSketch,
    c.start,
    c.openPreferencesDialog,
    c.setHelp,
  ]);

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
  // When returning to 3D with sketches/skeletons but 0 solid bodies yet, show the committed
  // sketch/path count so the Browser header/pill never flashes `브라우저 (0)` (#2013).
  const committedSketchCount =
    !sketch && browserReadout.mode === 'part' && browserReadout.count === 0
      ? treeModel.doc.nodes.filter(
          n =>
            !n.suppressed
            && (n.kind === 'sketch' || n.kind === 'driven-sketch' || n.kind === 'rounded-rectangle-inset' || n.kind === 'skeleton'),
        ).length
      : 0;
  const badges = useMemo(
    () => ({
      tree: sketch
        ? sketchElementCount
        : browserReadout.count > 0
          ? browserReadout.count
          : browserReadout.busy
            ? '…'
            : committedSketchCount,
      specs: paramCount || null,
    }),
    [browserReadout.busy, browserReadout.count, committedSketchCount, paramCount, sketch, sketchElementCount],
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

  const [instanceMenu, setInstanceMenu] = useState<{ at: { x: number; y: number }; inst: PartInstance } | null>(null);
  useEffect(() => {
    if (!instanceMenu) return;
    const close = () => setInstanceMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [instanceMenu]);

  return (
    <>
    <LeftNavigationPanel
      open={browserOpen}
      tab={leftPanelTab}
      hidden={leftPanelHidden}
      width={c.leftPanelEffectiveWidth}
      maxWidth={c.leftPanelMaxWidth}
      onWidth={layout.setLeftPanelWidth}
      onResetWidth={layout.resetLeftPanelWidth}
      badges={badges}
      workbenchRail={workbenchRail}
      onToggle={toggleBrowser}
      onSelectTab={setLeftPanelTab}
      onCollapse={clearReferencePreview}
      treeContent={panelVisible && leftPanelTab === 'tree' ? (
        <div className="flex h-full min-h-0 flex-col">
          {sketch && sketchLayers && (
            <div className="border-b border-border/60 px-2 py-1.5" data-sketch-left-switcher="true">
              <DockTabs aria-label="Sketch navigator view">
                <DockTab
                  active={sketchLeftMode === 'elements'}
                  badge={sketchElementCount}
                  data-sketch-left-tab="elements"
                  onClick={() => setSketchLeftMode('elements')}
                >
                  {t('sketch.layers.tabElements')}
                </DockTab>
                <DockTab
                  active={sketchLeftMode === 'model'}
                  data-sketch-left-tab="model"
                  onClick={() => setSketchLeftMode('model')}
                >
                  {t('sketch.layers.tabTree')}
                </DockTab>
              </DockTabs>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-hidden">
            {showSketchElements && sketch && sketchLayers ? (
              <Suspense fallback={null}>
              <SketchLayersPanel
                sketch={sketch}
                parameters={treeModel.doc.parameters}
                selectedShapeIndices={sketchLayers.selectedShapeIndices}
                hoveredShapeIndex={sketchLayers.hoveredShapeIndex}
                referenceImages={sketchRefImages}
                onChangeSelectedShapes={sketchLayers.onChangeSelectedShapes}
                onHoverShape={sketchLayers.onHoverShape}
                onRequestPathEdit={sketchLayers.onRequestPathEdit}
                onUpdateSketch={sketchLayers.onUpdateSketch}
                onSelectSketchTool={sketchLayers.onSelectSketchTool}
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
          pinnedMeasures={c.measurementReadouts ? {
            items: c.measurementReadouts.pinnedMeasureDimensions,
            onInspect: c.measurementReadouts.inspectPinnedMeasureById,
            onToggleHidden: c.measurementReadouts.togglePinnedMeasureVisibilityById,
            onDelete: c.measurementReadouts.removePinnedMeasureById,
          } : undefined}
          state={{
            open: browserOpen,
            toggle: toggleBrowser,
            blocked: browserActions.revealBlocked,
            onCollapse: clearReferencePreview,
            selectedOriginPlane: c.selectedOriginPlane,
            hiddenOriginPlanes: c.hiddenOriginPlanes,
            onToggleOriginPlaneVisibility: c.onToggleOriginPlaneVisibility,
            onSelectOriginPlane: plane => {
              c.setSelectedOriginPlane(plane);
              if (plane) {
                setEditNode(null);
                setSelection({ bodies: [], faces: [], edges: [], vertices: [], sketches: [] });
              }
            },
          }}
          geometry={{
            bodies: {
              selection,
              rows: { expanded, setExpanded, renaming, setRenaming, editNode, setRowHover, highlightedNodes: highlightedReaders?.nodeIndices, multiPickActive: Boolean(c.toast?.inputPickMulti) },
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
                openStepMenu: (event, nodeIndex) => {
                  const opener = event.currentTarget instanceof HTMLButtonElement
                    ? event.currentTarget
                    : event.currentTarget.querySelector<HTMLButtonElement>('button.ol') ?? (event.currentTarget as unknown as HTMLButtonElement);
                  setHistoryMenu({ at: { x: event.clientX, y: event.clientY }, index: nodeIndex, focus: null, opener });
                },
                openBodyMenu: (event, bodyIndices, title) => setMenu({ at: { x: event.clientX, y: event.clientY }, selection: { faces: [], edges: [], bodies: [...bodyIndices] }, title }),
              },
            },
            planes: {
              hidden: hiddenConstructionPlanes,
              onToggleHidden: onToggleConstructionPlaneHidden,
            },
            sketches: {
              indices: freeSketches,
              selected: selection.sketches,
              highlightedIndices: highlightedReaders?.nodeIndices,
              onPick: pickProfile,
              onSelectRange: indices => {
                setEditNode(null);
                setDirectSel([]);
                setInstanceSel([]);
                setSelection({ faces: [], edges: [], bodies: [], sketches: [...indices] });
              },
              onEdit: index => sketchSession.sketchActions.editSketch(index),
              onToggleSuppress: index => { void toggleSuppress(index); },
              onContextMenu: (event, index) => {
                const opener = event.currentTarget instanceof HTMLButtonElement
                  ? event.currentTarget
                  : event.currentTarget.querySelector<HTMLButtonElement>('button.ol') ?? (event.currentTarget as unknown as HTMLButtonElement);
                setHistoryMenu({ at: { x: event.clientX, y: event.clientY }, index, focus: null, opener });
              },
              onDelete: (index, opener) => deleteNode(index, opener),
            },
            skeletons: {
              // Keep standalone AND shared 3D paths (e.g. referenced by Surface patch + Sweep) visible
              // in the top-level 3D Paths folder so users can always re-select & re-edit them (#296, #1678).
              items: skeletonItems.filter(item => isSkeletonVisibleInTopLevelTree(doc, item.index)),
              selected: skeletonSel,
              onPick: pickSkeleton,
              onToggleHidden: toggleSkeletonHidden,
              onEdit: openSkeletonEditor,
              onContextMenu: (event, index) => {
                const opener = event.currentTarget instanceof HTMLButtonElement
                  ? event.currentTarget
                  : event.currentTarget.querySelector<HTMLButtonElement>('button.ol') ?? (event.currentTarget as unknown as HTMLButtonElement);
                setHistoryMenu({ at: { x: event.clientX, y: event.clientY }, index, focus: null, opener });
              },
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
              onContextMenu: (event, inst) => {
                pickInstanceRow(inst.id, false);
                setInstanceMenu({ at: { x: event.clientX, y: event.clientY }, inst });
              },
            },
            mates: {
              items: c.assembly.mates,
              selected: c.assembly.selected,
              problems: c.assembly.problems,
              onSelect: c.assembly.select,
              onDelete: c.assembly.remove,
            },
            cuts: { editing: cutDraft?.editing ?? null, onEdit: cutEditor.open, onDelete: deleteCut },
            direct: { selected: directSel, actions: { retarget: retargetActiveSweep, commit: commitDirect, selectGeometry: setDirectSel, selectModel: setSelection } },
            locked: (!!active && !shouldKeepProfilesVisibleForActiveCommand(active.cmd.id)) || !!sketch || rendering || drawing || treeModel.livePreviewActive,
          }}
        />
            )}
          </div>
        </div>
      ) : null}
      specsContent={panelVisible && leftPanelTab === 'specs' && browserPanelsProps ? (
        <Suspense fallback={<div className="muted small" style={{ padding: 12 }}>{t('specs.loading')}</div>}>
          <ParametersPanel
            doc={doc}
            activeSketch={sketch}
            bodies={bodies}
            busy={busy}
            resetScopeKey={docGeneration}
            showEditDiff={editChangeDiff.enabled}
            onToggleEditDiff={editChangeDiff.setEnabled}
            onSliderDragStart={() => editChangeDiff.beginGesture(doc, 'parameter')}
            onSliderDragEnd={editChangeDiff.endGesture}
            drivenValues={drivenState.values}
            drivenStale={busy}
            promotedVariables={c.promotedVariables}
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
            modelUnavailable={c.modelUnavailable}
            resetScopeKey={docGeneration}
            onApplyDoc={commit}
            onNotice={setToast}
          />
          <DerivedPartPanel
            doc={doc}
            busy={busy}
            workspacePartTabs={c.tabSessionBridgeRef.current?.listWorkspacePartTabs?.(doc)}
            onCreateDerivedTab={(derivedDoc, title) =>
              Boolean(c.tabSessionBridgeRef.current?.createPartTabWithDoc?.(derivedDoc, title))
            }
            onApplyDoc={commit}
            onNotice={setToast}
          />
          <StudioBrowserPanels section="specs" {...browserPanelsProps} />
        </Suspense>
      ) : null}
      versionsContent={panelVisible && leftPanelTab === 'versions' && browserPanelsProps ? (
        <SilentLazyBoundary
          fallback={
            <div style={{ padding: 8 }}>
              <LocalVersionSnapshotsCard
                doc={doc}
                scopeKey={c.fileName || 'local-session'}
                onOpen={versionActions.openVersion}
                onSaved={(snap, totalCount) => setToast({
                  title: t('versions.snapshotSavedTitle', { name: snap.name }),
                  hint: t('versions.snapshotSavedHint', { count: totalCount }),
                  detail: '',
                  autoDismissMs: 4000,
                })}
                fallbackNotice
              />
            </div>
          }
        >
        <Suspense
          fallback={
            <VersionsSuspenseFallback
              doc={doc}
              scopeKey={c.fileName || 'local-session'}
              onOpen={versionActions.openVersion}
            />
          }
        >
          {versionsVisible && (
            <VersionsPanel
              project={project}
              projectOpenFocus={{ remember: workspaceModeExit.rememberFocus, take: workspaceModeExit.takeFocus }}
              doc={doc}
              fileName={c.fileName}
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
              onNotice={setToast}
            />
          )}
          <StudioBrowserPanels section="history" {...browserPanelsProps} />
        </Suspense>
        </SilentLazyBoundary>
      ) : null}
    />
    {instanceMenu && (() => {
      const liveInst = doc.instances?.find(i => i.id === instanceMenu.inst.id) ?? instanceMenu.inst;
      return (
        <div
          role="menu"
          data-instance-context-menu="true"
          data-instance-context-id={liveInst.id}
          onPointerDown={e => e.stopPropagation()}
          onContextMenu={e => e.preventDefault()}
          className="fixed z-50 min-w-[168px] rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          style={{
            left: Math.min(instanceMenu.at.x, typeof window !== 'undefined' ? window.innerWidth - 184 : instanceMenu.at.x),
            top: Math.min(instanceMenu.at.y, typeof window !== 'undefined' ? window.innerHeight - 160 : instanceMenu.at.y),
          }}
        >
          <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground truncate">
            {liveInst.name}
          </div>
          {!liveInst.pattern && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              data-instance-ctx-action="ground"
              className="w-full justify-start px-2 text-[12px]"
              onClick={() => {
                const why = c.assembly.ground(liveInst.id, !liveInst.grounded);
                if (why) c.setToast({ title: t('toast.mateRefused'), hint: why, detail: '' });
                setInstanceMenu(null);
              }}
            >
              {liveInst.grounded ? t('tree.ctx.unground') : t('tree.ctx.ground')}
            </Button>
          )}
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            data-instance-ctx-action="show-mates"
            className="w-full justify-start px-2 text-[12px]"
            onClick={() => {
              pickInstanceRow(liveInst.id, false);
              const mate = c.assembly.mates.find(m => m.b.part.split('/')[0] === liveInst.id || m.a.part.split('/')[0] === liveInst.id);
              if (mate) c.assembly.select(mate.id);
              else c.assembly.start();
              setInstanceMenu(null);
            }}
          >
            {t('tree.ctx.showMates')}
          </Button>
          {!liveInst.pattern && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              data-instance-ctx-action="toggle-hidden"
              className="w-full justify-start px-2 text-[12px]"
              onClick={() => {
                toggleHidden(liveInst);
                setInstanceMenu(null);
              }}
            >
              {liveInst.hidden ? t('tree.ctx.show') : t('tree.ctx.hide')}
            </Button>
          )}
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            data-instance-ctx-action="explode-move"
            className="w-full justify-start px-2 text-[12px]"
            onClick={() => {
              pickInstanceRow(liveInst.id, false);
              if (c.robotMotion.explodeStore.get() <= 0) c.robotMotion.explodeStore.set(1);
              c.robotMotion.setManualExplodeGizmoActive(true);
              c.openSteps();
              setInstanceMenu(null);
            }}
          >
            {t('tree.ctx.explodeMove')}
          </Button>
          <div className="my-1 h-px bg-border" role="separator" />
          <Button
            type="button"
            role="menuitem"
            variant="ghost"
            size="xs"
            data-instance-ctx-action="duplicate"
            className="w-full justify-start px-2 text-[12px]"
            onClick={() => {
              const list = doc.instances ?? [];
              const newId = nextInstanceId(doc, 'inst');
              const copy: PartInstance = liveInst.pattern ? { ...liveInst, pattern: undefined, grounded: undefined } : liveInst;
              c.commitInstances([
                ...list,
                {
                  ...copy,
                  id: newId,
                  name: `${liveInst.name} copy`,
                  position: [liveInst.position[0] + 20, liveInst.position[1] + 20, liveInst.position[2]],
                },
              ], [newId]);
              setInstanceMenu(null);
            }}
          >
            {t('tree.ctx.duplicate')}
          </Button>
          {!liveInst.pattern && (
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              data-instance-ctx-action="delete"
              className="w-full justify-start px-2 text-[12px] text-destructive hover:text-destructive"
              onClick={() => {
                const list = doc.instances ?? [];
                const held = patternDeleteRefusal(doc, liveInst.id);
                if (held) {
                  c.setToast({ title: t('toast.cannotRemovePart'), hint: held.message, detail: '' });
                  setInstanceMenu(null);
                  return;
                }
                const followed = firstProblem(checkPartDelete(doc, liveInst.id));
                if (followed) {
                  c.setToast({ title: t('toast.cannotRemovePart'), hint: followed, detail: '' });
                  setInstanceMenu(null);
                  return;
                }
                if (c.commitAssembly(list.filter(i => i.id !== liveInst.id), c.assembly.without(liveInst.id))) {
                  c.setInstanceSel(prev => prev.filter(id => id !== liveInst.id && !id.startsWith(liveInst.id + '/')));
                }
                setInstanceMenu(null);
              }}
            >
              {t('tree.ctx.delete')}
            </Button>
          )}
        </div>
      );
    })()}
    </>
  );
}
