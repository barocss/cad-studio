import { Suspense, lazy } from 'react';
import { switchTool } from '../../sketchControls';
import type { StudioSessionController } from '../useStudioSessionController';

const ContextMenu = lazy(() => import('../../../ui/ContextMenu').then(m => ({ default: m.ContextMenu })));
const FeatureDependencyInspector = lazy(() => import('../../../ui/FeatureDependencyInspector').then(m => ({ default: m.FeatureDependencyInspector })));
const FeatureHistoryMenu = lazy(() => import('../../../ui/FeatureHistoryMenu').then(m => ({ default: m.FeatureHistoryMenu })));
const SelectOtherMenu = lazy(() => import('../../../ui/SelectOtherMenu').then(m => ({ default: m.SelectOtherMenu })));
const ViewContextMenu = lazy(() => import('../../../ui/ViewContextMenu').then(m => ({ default: m.ViewContextMenu })));

export interface StageContextMenusAndInspectorProps {
  readonly c: StudioSessionController & { hudInInspector?: boolean };
  readonly dependencyNode: number | null;
  readonly onSetDependencyNode: (index: number | null) => void;
  readonly onDependencyHover: (nodeIndex: number | null) => void;
}

export function StageContextMenusAndInspector({
  c,
  dependencyNode,
  onSetDependencyNode,
  onDependencyHover,
}: StageContextMenusAndInspectorProps) {
  const {
    doc, bodies, modelUnavailable,
    marker, setMarker, drawing, rendering, sketch, setSketch, activeStore, setSelection,
    setInstanceSel, setDirectSel, setEditNode, setMeasure, setToast, commit,
    viewport, setHistoryMenu, workspaceModeExit,
    inPlace, startInPlace,
    isolatedInstances, isolationSelection, isolatedBodyKeys, isolationBodySelection,
    toggleIsolateSelection, restoreHiddenUnderCursor,
    sketchSession, section, ctx, start,
    historyMenu, readFeatureTransitionDraft, exportSketchDxf, explodeTextNode, cancel, skel,
    toggleSuppress, reorder, deleteNode, removeHistory,
    placedMeasureContext, liveMeasurement, placedMeasureContextReady, nativeVertexReady,
    shownDoc, previewMode, measure, ownsEvaluatedSource, menu, setMenu, deleteSelection, applyPrintFaceSelection,
    selectOther, setSelectOther, setSelectOtherHover, openSelectOther, pickSelectOtherCandidate,
    modelExports, spatialPinPrompt, attachSelectionToAi,
  } = c;

  return (
    <>
      {historyMenu && (
        <Suspense fallback={null}>
          <FeatureHistoryMenu
            key={`${historyMenu.index}:${historyMenu.at.x}:${historyMenu.at.y}`}
            doc={doc}
            ctx={ctx}
            marker={marker}
            historyMenu={historyMenu}
            close={() => setHistoryMenu(null)}
            beforeEdit={action => workspaceModeExit.switchWhenReady(action, { originFocus: historyMenu?.focus, readFeature: readFeatureTransitionDraft })}
            editors={{
              setEditNode: index => {
                if (index === null) setEditNode(null);
                else c.openFeatureEditor(index);
              },
              setInstanceSel,
              setDirectSel,
              editSketch: sketchSession.sketchActions.editSketch,
              exportSketchDxf,
              explodeText: explodeTextNode,
              cancel,
              beginSkeleton: skel.begin,
              setSelection,
            }}
            history={{
              toggleSuppress,
              reorder,
              setMarker,
              deleteNode,
              removeHistory,
              commit,
              onNotify: notice => setToast({ title: notice.title, hint: notice.hint ?? '', detail: '' }),
              inspectDependencies: index => onSetDependencyNode(index),
            }}
          />
        </Suspense>
      )}
      {dependencyNode !== null && (
        <Suspense fallback={null}>
          <FeatureDependencyInspector
            doc={doc}
            nodeIndex={dependencyNode}
            onClose={() => onSetDependencyNode(null)}
            onSelectNode={index => onSetDependencyNode(index)}
            onHoverNode={onDependencyHover}
            onEditNode={index => {
              c.openFeatureEditor(index);
            }}
            onDeleteNode={index => deleteNode(index, null)}
          />
        </Suspense>
      )}
      {sketch && sketchSession.sketchMenu && (
        <Suspense fallback={null}>
        <ContextMenu
          at={sketchSession.sketchMenu.at}
          title="SKETCH"
          ctx={ctx}
          commands={false}
          onClose={() => sketchSession.setSketchMenu(null)}
          onRun={() => {}}
          actions={[
            ...((sketch.shape?.kind === 'text' || (sketch.done ?? []).some(item => item.kind === 'text')) ? [{
              label: 'Explode text',
              icon: 'cad-explode-text',
              run: () => {
                sketchSession.setSketchMenu(null);
                sketchSession.sketchActions.explodeSketchText();
              },
            }] : []),
            ...(sketchSession.sketchMenu.point ? [{
              label: 'Place text here',
              icon: 'cad-sk-text',
              run: () => {
                const pt = sketchSession.sketchMenu!.point!;
                sketchSession.setSketchMenu(null);
                sketchSession.placeTextAt(pt);
              },
            }] : []),
            ...(sketchSession.canDeleteSelection() ? [{
              label: 'Delete selected',
              icon: 'delete',
              shortcut: 'Del',
              run: () => {
                sketchSession.setSketchMenu(null);
                sketchSession.deleteSketchSelection();
              },
            }] : []),
            {
              label: 'Select',
              icon: 'cad-sk-select',
              shortcut: 'S',
              run: () => {
                sketchSession.setSketchMenu(null);
                setSketch(current => (current ? switchTool(current, 'select') : current));
              },
            },
            {
              label: 'Finish sketch',
              icon: 'check',
              shortcut: 'Enter',
              run: () => {
                sketchSession.setSketchMenu(null);
                sketchSession.finishSketch();
              },
            },
          ]}
        />
        </Suspense>
      )}
      {!modelUnavailable && menu && (
        <Suspense fallback={null}>
          <ViewContextMenu
            model={{
              doc,
              bodies,
              ctx,
              placed: placedMeasureContext ? liveMeasurement.placedSources : undefined,
              placedMeasureContextReady,
              canRotateAtEdge: () => nativeVertexReady && shownDoc === doc && previewMode === 'none' && !section && !measure &&
                !rendering && !drawing && !sketch && !activeStore.get() && ownsEvaluatedSource(),
            }}
            menu={menu}
            setMenu={setMenu}
            viewport={viewport}
            onAskAi={spatialPinPrompt.openFromContextMenu}
            onAttachSelectionToAi={current => attachSelectionToAi(current.selection)}
            onShowHiddenUnderCursor={restoreHiddenUnderCursor}
            onOpenSelectOther={(at, candidates) => openSelectOther(at, candidates, false)}
            onEditInPlace={!inPlace ? startInPlace : undefined}
            onRenameBody={bodyKey => c.setRenaming(bodyKey)}
            onPrintFace={() => { void applyPrintFaceSelection(); }}
            isolation={{
              canIsolate: !!(isolationSelection?.length || isolationBodySelection?.length),
              active: !!(isolatedInstances?.length || isolatedBodyKeys?.length),
              toggle: toggleIsolateSelection,
            }}
            changes={{
              commit,
              start,
              deleteSelection,
              toggleSuppress,
              exportSelectedStep: indices => { void modelExports.exportSelectedBodiesStep(indices); },
              exportSelectedStl: () => modelExports.askSelectedStlExport(),
              setSelection,
              setMeasure,
              setEditNode: index => {
                if (index === null) setEditNode(null);
                else c.openFeatureEditor(index);
              },
            }}
          />
        </Suspense>
      )}
      {!modelUnavailable && selectOther && (
        <Suspense fallback={null}>
          <SelectOtherMenu
            menu={selectOther}
            onPick={pickSelectOtherCandidate}
            onHover={setSelectOtherHover}
            onClose={() => { setSelectOther(null); setSelectOtherHover(null); }}
          />
        </Suspense>
      )}
    </>
  );
}
