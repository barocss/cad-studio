import { useCallback, useEffect, useRef } from 'react';
import { WORKSPACE_PALETTE_COMMAND_EVENT, type WorkspacePaletteTarget } from '../../workspacePaletteCommands';
import {
  buildAutoEnclosureDocForPcb,
  buildAutoEnclosureFromPcb,
  runPcbEnclosureFitCheckForDoc,
  summarizeFitReportClearanceMM,
} from '../../pcbEnclosureActions';
import { classifyCommandPrereq } from '../../commandPrereq';
import { preferredPickFilterForPrereq } from '../../studioCommandLaunch';
import { commands, selectedBodies, type Selection, explodeTextNodeInDoc } from '@barocss/cad-model/app';
import { isRefusal } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { sketchDxf } from '@barocss/cad-model/sketch/dxf';
import { singleTop } from '../../../assembly/nestedSelection';
import { useModelExports } from '../../../files/useModelExports';
import { CHAT_DEFAULT, shouldAutoCloseChatOnWorkspaceChange } from '../../../layout/useLayout';
import { extractClosed3DSkeletonLoopCurves } from '../../../skeleton/skeletonPlanarLoop';
import { clearConstraintInspection } from '../../../sketch/constraintInspection';
import { createStudioHistoryControls } from '../../../state/studioHistoryControls';
import { useInspectionHistory } from '../../../state/inspectionHistory';
import { downloadBytes } from '../../../ui/files';
import { createWorkspaceNavigation } from '../../../ui/useWorkspaceModeExit';
import { samePlacement } from '../../bodyResults';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { filletLaunchAvailability, filletType } from '../../filletFamily';
import { sketchRegion } from '../../sketchControls';
import { studioCommandAvailability } from '../../starterCatalogs';
import { emptySel } from '../../studioConstants';
import type { StudioNotice } from '../../studioNotice';
import { useStudioHistoryPreviews } from '../../useStudioHistoryPreviews';
import { useStudioInspectionViews } from '../../useStudioInspectionViews';
import { useStudioReferenceReview } from '../../useStudioReferenceReview';
import { resolvePreviewModeForWorkspace, type ManufactureTab, type StudioWorkspace } from '../../workspaceIa';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';
import type { StudioSketchAndGestures } from './useStudioSketchAndGestures';
import type { StudioPickingAndDocuments } from './useStudioPickingAndDocuments';

export interface StudioWorkspaceAndExportParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly sketchAndGestures: StudioSketchAndGestures;
  readonly pickingAndDocuments: StudioPickingAndDocuments;
}

/**
 * Workspace navigation, palette command dispatch, history previews, inspection, reference browser, DXF/model exports, and history controls.
 */
export function useStudioWorkspaceAndExport({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments }: StudioWorkspaceAndExportParams) {
  const {
    notice, autoBodyPickFilterRef, selection, active, sketch, busy, doc, setToast, setManufactureTab, setPreviewMode, docNow, setMapKind, manufactureTab, setBomOpen, setLibraryOpen, setSelection, layout, chat, setChat, drawing, viewport, workspaceModeExit, commandDraft, nodeEditorDraft, hasNodeEditorDraft, canRedoNodeEditorDraft, sketchModeButton, setSketch, setEditNode, setPlaying, setWorkspace, setRendering, setDrawing, setDomainPackOverrides, commitRef, marker, rendering, routePanelOpen, inPlace, bodyDrag, previewMode, editNode, workerSession, engine, revision, workerSessionNow, openIntent, markerNow, shownVariant, previewBodies, bodies, docGeneration, viewBackend, workerFailure, routePreviewBodies, candidateReview, parameterEdit, isolatedInstances, mapKind, routeVisualDoc, instanceSel, bodiesRef, pmiEnabled, saveDocumentToken, canChangeDocument, setDoc, referenceProblems, setDirty, setInstanceSel, setDirectSel, fileName, massReady, instanceBodies, cancelStepExportRef, cancelStlExportRef, footprintState, undo, redo, undoStackNow, redoStackNow, constraintInspection, autoLookAtSketchRef, analysis, setAnalysis, surfaceAnalysisSettings, setSurfaceAnalysisSettings,
  } = core;
  const {
    project, refProblems, dismissRecovery, effectiveTopBarFileName, labsDemoOrigin,
  } = lifecycle;
  const {
    setPickFilter, pickFilterRef, fresh, modelUnavailable, variants, ctx, explodeStore, setMeasure, section, setSection, compareOverlay, measure, cageEd, skel, assembly, exploded, evaluated, evaluatedRef, shownDoc, workingComparison, stepsShown, stepsPanel, stepsDisp, instDrag, directShown, viewAnalysis, animatedAt, commitInspectionViews, inspectionCameraClaimedGen, docGenerationNow, ownsEvaluatedSource, shownDocNow, pushUndo, setBrowserOpen, commit, instanceSources, customPrinters, cageInputActive, sketch3dInputActive, joints,
  } = evalAndCommits;
  const {
    dockDockedRef, discardFeatureDraft, activateDomainPack,
  } = tnpAndCommands;
  const {
    sketchSession,
  } = sketchAndGestures;
  const {
    evaluatedSkeletonSel, startRef, ghost, heldDraftFace, footprintReady, meshAsk, repairAsk, cascade, stage, setCascade, setMeshAsk, setRepairAsk, doRedo, doUndo,
  } = pickingAndDocuments;

  const armedPickNoticeRef = useRef<{ notice: StudioNotice; selection: Selection } | null>(null);
  useEffect(() => {
    const pending = notice?.inputPick;
    if (!pending) {
      armedPickNoticeRef.current = null;
      if (autoBodyPickFilterRef.current) {
        autoBodyPickFilterRef.current = false;
        setPickFilter('all');
      }
      return;
    }
    if (armedPickNoticeRef.current?.notice !== notice) {
      armedPickNoticeRef.current = { notice, selection };
      return;
    }
    if (selection === armedPickNoticeRef.current.selection) {
      // Allow picking a closed 3D Skeleton loop (in tree or viewport) to satisfy pending Surface Patch (#1477).
      if (
        pending.id === 'surface-patch'
        && evaluatedSkeletonSel.length > 0
        && !active && !sketch && !busy && fresh && !modelUnavailable && !variants.showing
        && extractClosed3DSkeletonLoopCurves(doc.nodes[evaluatedSkeletonSel[0]!], doc.parameters)
      ) {
        armedPickNoticeRef.current = null;
        if (autoBodyPickFilterRef.current) {
          autoBodyPickFilterRef.current = false;
          setPickFilter('all');
        }
        startRef.current(pending);
      }
      return;
    }
    if (active || sketch || busy || !fresh || modelUnavailable || variants.showing) return;
    const family = filletType(pending.id);
    const avail = family ? filletLaunchAvailability(ctx, family) : studioCommandAvailability(pending, ctx);
    if (!avail.ok) {
      const hasPick = selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0 || (selection.sketches?.length ?? 0) > 0 || (selection.vertices?.length ?? 0) > 0;
      if (hasPick) {
        const locale = loadStudioLocale();
        const prereq = classifyCommandPrereq(avail.prereq ?? avail.reason, locale);
        // Update dual face+edge pick filter (e.g. Pivot Face #1572) as soon as step 1 (face or edge) is picked.
        const nextAutoFilter = preferredPickFilterForPrereq(prereq, avail.reason, selection);
        if (nextAutoFilter && nextAutoFilter !== pickFilterRef.current) {
          autoBodyPickFilterRef.current = true;
          setPickFilter(nextAutoFilter);
        }
        const nextHint = pending.id === 'delete-face' && selection.faces.length > 0
          ? studioT(locale, 'prereq.reason.deleteFaceUnsupported')
          : `${prereq.reason} ${studioT(locale, 'prereq.hint.pick')}`;
        armedPickNoticeRef.current = { notice, selection };
        if (nextHint !== notice.hint) {
          setToast(current => (current === notice ? { ...current, hint: nextHint } : current));
        }
      }
      return;
    }
    armedPickNoticeRef.current = null;
    if (autoBodyPickFilterRef.current) {
      autoBodyPickFilterRef.current = false;
      setPickFilter('all');
    }
    startRef.current(pending);
  }, [notice, selection, evaluatedSkeletonSel, doc, ctx, active, sketch, busy, fresh, modelUnavailable, variants.showing, setToast]);
  const selectManufactureTab = useCallback((nextTab: ManufactureTab) => {
    setManufactureTab(nextTab);
    if (nextTab === 'print') setPreviewMode('print');
    else if (nextTab === 'cam') setPreviewMode('cnc');
    else if (nextTab === 'mould') {
      if (docNow.current.mould?.pull) {
        setMapKind('draft');
        setPreviewMode('analysis');
      } else {
        setPreviewMode('none');
      }
    } else {
      setPreviewMode('none');
    }
  }, [docNow, setManufactureTab, setMapKind, setPreviewMode]);

  const stashedDesignSelectionRef = useRef<{ doc: StudioDoc; selection: Selection } | null>(null);
  const handleWorkspaceChanged = useCallback((nextWorkspace: StudioWorkspace) => {
    setToast(null);
    setPreviewMode(current => resolvePreviewModeForWorkspace(current, nextWorkspace, manufactureTab));
    if (nextWorkspace !== 'Assemble') {
      setBomOpen(false);
      setLibraryOpen(false);
      // #1963: Close Assembly Steps floating panel when leaving Assemble so it never covers Design editors.
      if (stepsShown) stepsPanel.onClose();
    }
    // #1786: Leaving Inspect/Design for Render or Draw must dismiss Section View so its bar never occludes Render Timeline or keeps Inspect active.
    if (nextWorkspace === 'Render' || nextWorkspace === 'Draw') setSection(null);
    // #1022: Prevent Design planar-face/edge/vertex inspector from leaking into Assemble, and restore on Design return.
    if (nextWorkspace === 'Assemble') {
      setSelection(prev => {
        const hasSubEntity =
          prev.faces.length > 0 || prev.edges.length > 0 || (prev.vertices?.length ?? 0) > 0;
        if (!hasSubEntity) return prev;
        stashedDesignSelectionRef.current = { doc: docNow.current, selection: prev };
        return { ...emptySel, bodies: prev.bodies };
      });
    } else if (nextWorkspace === 'Design') {
      const stashed = stashedDesignSelectionRef.current;
      if (stashed && stashed.doc === docNow.current) {
        stashedDesignSelectionRef.current = null;
        setSelection(prev => {
          const isEmpty =
            prev.faces.length === 0 &&
            prev.edges.length === 0 &&
            prev.bodies.length === 0 &&
            (prev.vertices?.length ?? 0) === 0 &&
            (prev.sketches?.length ?? 0) === 0;
          return isEmpty ? stashed.selection : prev;
        });
      }
    }
    // #672: Returning to Design clears Assemble's exploded preview so bodies stay assembled for modeling.
    if (nextWorkspace === 'Design' && explodeStore.get() !== 0) explodeStore.set(0);
    if (nextWorkspace === 'Simulate') setPickFilter('face');
    const openProposalCount = docNow.current.proposals?.filter(p => p.status === 'open').length ?? 0;
    if (shouldAutoCloseChatOnWorkspaceChange(nextWorkspace, layout.windowWidth, openProposalCount)) {
      if (chat) {
        setChat(false);
        if (nextWorkspace !== 'Draw') {
          layout.setDockCollapsed(false);
          if (!dockDockedRef.current) layout.setDockSheet(true);
        }
      }
    }
    if (drawing && nextWorkspace !== 'Draw') {
      requestAnimationFrame(() => viewport.current?.fit());
    }
  }, [chat, docNow, drawing, explodeStore, layout, manufactureTab, setBomOpen, setChat, setLibraryOpen, setPickFilter, setPreviewMode, setSection, setSelection, setToast, stepsPanel, stepsShown]);

  const { showWorkspace, requestWorkspace, requestSketchWorkspace } = createWorkspaceNavigation({
    switchWhenReady: workspaceModeExit.switchWhenReady, readCommandDraft: commandDraft,
    hasEditorDraft: () => !!nodeEditorDraft.current, hasSketch: !!sketch, sketchButton: sketchModeButton,
    showSketch: () => startRef.current(commands.find(command => command.id === 'sketch')!),
    changes: { clearSketch: () => setSketch(null), discardFeatureDraft, clearMeasurement: () => setMeasure(null),
      closeFeatureEditor: () => setEditNode(null), stopPlayback: () => setPlaying(false), setWorkspace, setRendering, setDrawing, onWorkspaceChanged: handleWorkspaceChanged },
  });

  useEffect(() => {
    const onWorkspacePaletteCmd = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePaletteTarget>).detail;
      if (!detail) return;
      if (detail.subAction === 'assembly-bom') {
        showWorkspace('Assemble');
        setBomOpen(true);
      } else if (
        detail.subAction === 'assembly-motion'
        || detail.subAction === 'robot-tcp-ik'
        || detail.subAction === 'robot-export-urdf'
        || detail.subAction === 'robot-workspace'
        || detail.subAction === 'robot-sensor-frames'
        || detail.subAction === 'robot-actuator-inertia'
      ) {
        showWorkspace('Assemble');
        setBomOpen(false);
        setLibraryOpen(false);
        setPreviewMode(current => (current === 'clearance' ? 'none' : current));
        if (stepsShown) stepsPanel.onClose();
        if (assembly.draft) assembly.cancel();
        setInstanceSel([]);
        setSelection(emptySel);
        activateDomainPack('robotics');
        setDomainPackOverrides(prev => ({ ...prev, robotics: true }));
        layout.setDockCollapsed(false);
        if (!dockDockedRef.current) layout.setDockSheet(true);
        if (detail.subAction === 'robot-tcp-ik' || detail.subAction === 'robot-sensor-frames') {
          const locale = loadStudioLocale();
          const curDoc = docNow.current;
          const hasMates = (curDoc.mates?.length ?? 0) > 0 && (curDoc.instances?.length ?? 0) > 0;
          if (!hasMates) {
            setToast({
              title: studioT(locale, detail.subAction === 'robot-tcp-ik' ? 'robot.ik.needJointTitle' : 'robot.frames.needJointTitle'),
              hint: studioT(locale, 'robot.frames.needJointHint'),
              detail: '',
              autoDismissMs: 4500,
            });
          } else {
            const targetAttr = detail.subAction === 'robot-tcp-ik' ? '[data-robot-ik-toggle="true"]' : '[data-robot-frames-toggle="true"]';
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                const btn = typeof document !== 'undefined' ? document.querySelector<HTMLButtonElement>(targetAttr) : null;
                if (btn) {
                  if (btn.getAttribute('aria-expanded') === 'false') btn.click();
                  btn.scrollIntoView({ block: 'nearest' });
                  btn.focus?.();
                }
              });
            });
          }
        }
        if (detail.subAction === 'robot-export-urdf') {
          const locale = loadStudioLocale();
          const curDoc = docNow.current;
          const hasMates = (curDoc.mates?.length ?? 0) > 0 && (curDoc.instances?.length ?? 0) > 0;
          if (!hasMates) {
            setToast({
              title: studioT(locale, 'robot.export.needJointTitle'),
              hint: studioT(locale, 'robot.export.needJointHint'),
              detail: '',
            });
          } else {
            setToast({
              title: studioT(locale, 'robot.export.readyTitle'),
              hint: studioT(locale, 'robot.export.readyHint'),
              detail: '',
              autoDismissMs: 4000,
            });
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                const exportBtn = typeof document !== 'undefined'
                  ? document.querySelector<HTMLButtonElement>('[aria-label="Export URDF"]')
                  : null;
                exportBtn?.scrollIntoView({ block: 'nearest' });
                exportBtn?.focus?.();
              });
            });
          }
        }
      } else if (detail.subAction === 'manufacture-toolpath') {
        showWorkspace('Manufacture');
        selectManufactureTab('cam');
      } else if (detail.subAction === 'manufacture-mould-split') {
        showWorkspace('Manufacture');
        activateDomainPack('mould');
        setDomainPackOverrides(prev => ({ ...prev, mould: true }));
        selectManufactureTab('mould');
        const curDoc = docNow.current;
        if (!curDoc.mould?.pull) {
          commit({ ...curDoc, mould: { version: 1 as const, ...curDoc.mould, pull: [0, 0, 1] } });
        }
        setMapKind('halves');
      } else if (detail.subAction === 'ecad-auto-enclosure' || detail.subAction === 'ecad-fit-check') {
        const curDoc = docNow.current;
        const pcbInst = !curDoc.pcb ? (curDoc.instances ?? []).find(i => !!i.doc.pcb) : undefined;
        const targetDoc = pcbInst ? pcbInst.doc : curDoc;
        const targetPcb = targetDoc.pcb;
        const locale = loadStudioLocale();
        if (!targetPcb) {
          setToast({
            title: studioT(locale, detail.subAction === 'ecad-auto-enclosure' ? 'ecad.enclosure.noPcbTitle' : 'ecad.fitCheck.noPcbTitle'),
            hint: studioT(locale, 'ecad.noPcbHint'),
            detail: '',
          });
          return;
        }
        try {
          if (detail.subAction === 'ecad-auto-enclosure') {
            const draft = buildAutoEnclosureDocForPcb(targetDoc);
            const report = runPcbEnclosureFitCheckForDoc(draft.doc, draft.fitSpec);
            const minClr = summarizeFitReportClearanceMM(report);
            const nextDoc: StudioDoc = pcbInst
              ? {
                  ...curDoc,
                  instances: (curDoc.instances ?? []).map(i =>
                    i.id === pcbInst.id ? { ...i, doc: draft.doc } : i,
                  ),
                }
              : draft.doc;
            // Commit authored parametric solid enclosure in a single atomic Undo/Redo transaction (#1525, #1718, #1742).
            if (!commitRef.current(nextDoc, true, false, true)) return;
            const clrText = minClr !== null ? ` · min ${minClr.toFixed(2)} mm` : '';
            setToast({
              title: studioT(locale, 'ecad.enclosure.generatedTitle'),
              hint: studioT(locale, 'ecad.enclosure.generatedHint', {
                standoffs: draft.standoffs.length,
                cutouts: draft.cutouts.length,
                status: `${report.fitStatus.toUpperCase()}${clrText}`,
              }),
              detail: '',
            });
          } else {
            const fitSpec = buildAutoEnclosureFromPcb(targetPcb).fitSpec;
            const report = runPcbEnclosureFitCheckForDoc(targetDoc, fitSpec);
            const minClr = summarizeFitReportClearanceMM(report);
            const clrText = minClr !== null ? ` · min ${minClr.toFixed(2)} mm` : '';
            setToast({
              title: studioT(locale, 'ecad.fitCheck.title'),
              hint: studioT(locale, 'ecad.fitCheck.summaryHint', {
                status: `${report.fitStatus.toUpperCase()}${clrText}`,
                holes: report.mountingHoles.length,
                ports: report.connectorPorts.length,
              }),
              detail: '',
            });
          }
        } catch (err) {
          setToast({
            title: studioT(locale, detail.subAction === 'ecad-auto-enclosure' ? 'ecad.enclosure.failedTitle' : 'ecad.fitCheck.failedTitle'),
            hint: err instanceof Error ? err.message : String(err),
            detail: '',
          });
        }
      }
    };
    window.addEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspacePaletteCmd);
    return () => window.removeEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspacePaletteCmd);
  }, [activateDomainPack, selectManufactureTab, setBomOpen, setDomainPackOverrides, showWorkspace]);

  const historyPreviewEnabled = fresh && !busy && marker === null
    && !variants.showing && !active && !sketch && !section && !ghost && !compareOverlay && !rendering && !drawing
    && !measure && !routePanelOpen && !inPlace && !cageEd.session && !skel.session && !assembly.draft && !exploded && !bodyDrag
    && previewMode === 'none';
  const { historyAlign, nodeEditorPreview, oppositeRadiusPreview, historyPreviewBodies, alignPreviewBodies } = useStudioHistoryPreviews({
    model: { doc, evaluated, index: editNode, workerSession }, worker: { engine, revision },
    live: { doc: docNow, evaluated: evaluatedRef, workerSession: workerSessionNow, open: openIntent, marker: markerNow, variant: shownVariant },
    enabled: historyPreviewEnabled, heldBodies: heldDraftFace.view?.kind === 'ready' ? heldDraftFace.view.bodies : null,
  });
  const shownPreviewBodies = previewBodies ?? historyPreviewBodies;
  const inspection = useStudioInspectionViews({
    model: { doc, evaluated, bodies, selected: selection.bodies },
    session: { generation: docGeneration, worker: workerSession, project: project.view.store },
    availability: {
      pending: !!(!viewBackend || !fresh || busy || workerFailure || shownDoc !== doc),
      blocked: !!(rendering || drawing || sketch || active || measure || section || marker !== null || variants.showing
        || previewMode !== 'none' || shownPreviewBodies || routePreviewBodies || ghost || compareOverlay
        || workingComparison || candidateReview?.shown || parameterEdit || stepsDisp
        || inPlace || cageEd.session || skel.session || assembly.draft || exploded || bodyDrag || instDrag
        || isolatedInstances || directShown.length || viewAnalysis || mapKind || editNode !== null || routePanelOpen || routeVisualDoc || animatedAt),
    },
    live: { doc: docNow, worker: workerSessionNow, open: openIntent, opening: () => project.opening() },
    getCamera: () => viewport.current?.getCamera() ?? null,
    commitViews: commitInspectionViews,
    onClaimCamera: () => { inspectionCameraClaimedGen.current = docGenerationNow.current; },
  });
  const mateFaces = !!assembly.draft || (!!assembly.selected && !!singleTop(instanceSel));
  const { referenceBrowser, refMarks, refChoices, referenceLabels, previewReference, settleRef, showRefChoices,
    referencePreview, clearReferencePreview, clearReferenceChoices, receiveReferenceLabels } = useStudioReferenceReview({
    source: {
      doc, evaluated, bodies, problems: refProblems, ready: fresh && !busy, drawing,
      edgeBlocked: () => !!(section || previewBodies || sketch || mateFaces),
      faceReady: () => ownsEvaluatedSource() && shownDocNow.current === doc && bodiesRef.current === bodies && marker === null
        && !active && !sketch && !section && !previewBodies && !mateFaces && !ghost && !workingComparison && !bodyDrag && !instDrag
        && !assembly.draft && !cageEd.session && !skel.session && !inPlace && !measure && !workerFailure
        && !routePanelOpen && !routePreviewBodies && !candidateReview?.shown && !inspection.visibleKeys && !pmiEnabled
        && previewMode === 'none',
    },
    owner: { document: docNow, open: openIntent, dispatch: saveDocumentToken, canSettle: () => ownsEvaluatedSource() && canChangeDocument() },
    confirmation: { pushUndo, setDoc, remember: (next, problems) => referenceProblems.current.set(next, problems), setDirty },
    navigation: {
      switchDrawing: ready => workspaceModeExit.switchWhenReady(ready, { readFeature: commandDraft }),
      showDrawing: () => { showWorkspace('Drawing'); setBrowserOpen(true); },
      showModel: (edges, faces = []) => { setDrawing(false); setRendering(false); setMeasure(null); setInstanceSel([]); setDirectSel([]); setSelection({ faces, edges, bodies: [] }); },
    },
    readPart: source => engine.part(source, revision.current++, 'refs'), onNotice: setToast,
  });

  const exportSketchDxf = (index: number) => {
    const n = doc.nodes[index];
    if (n?.kind === 'driven-sketch') {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sessionToast.dxfFailedTitle'), hint: studioT(locale, 'sessionToast.dxfUnbindHint'), detail: '' });
      return;
    }
    if (n?.kind !== 'sketch') return;
    try { downloadBytes(sketchDxf(n, doc.parameters).bytes, `${fileName}-sketch-${index + 1}.dxf`, 'image/vnd.dxf'); }
    catch (e) { setToast({ title: studioT(loadStudioLocale(), 'sessionToast.dxfFailedTitle'), hint: e instanceof Error ? e.message : String(e), detail: '' }); }
  };
  const explodeTextNode = (index: number) => {
    if (!canChangeDocument()) return;
    try {
      const result = explodeTextNodeInDoc(doc, index);
      if (!commit(result.doc)) return;
      setSelection({ ...emptySel, sketches: [result.sketchIndex] });
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.textExplodedTitle'),
        hint: result.explodedShapesCount === 1
          ? studioT(locale, 'sessionToast.textExplodedHintOne')
          : studioT(locale, 'sessionToast.textExplodedHintMany', { count: result.explodedShapesCount }),
        detail: '',
      });
    } catch (e) {
      setToast({
        title: studioT(loadStudioLocale(), 'sketchToast.cannotExplodeText'),
        hint: isRefusal(e) ? e.message : e instanceof Error ? e.message : String(e),
        detail: '',
      });
    }
  };
  const effectiveExportFileName =
    effectiveTopBarFileName === 'Untitled'
      ? studioT(loadStudioLocale(), 'file.untitled')
      : effectiveTopBarFileName;
  const effectiveExportFileNameNow = useRef(effectiveExportFileName);
  effectiveExportFileNameNow.current = effectiveExportFileName;
  const modelExports = useModelExports({
    model: { doc, evaluated, shown: shownDoc, bodies, fresh, busy, massReady, instanceBodies, instancesFresh: (shownDoc.instances ?? []).filter(i => !i.hidden).every(i => { const source = instanceSources.get(i.id), have = instanceBodies.get(i.id); return source?.ok && have?.sourceKey === source.key && samePlacement(have.inst, i); }) },
    engine, fileName: inPlace ? inPlace.name : effectiveExportFileName, current: { doc: docNow, evaluated: evaluatedRef, shown: shownDocNow, name: inPlace ? undefined : effectiveExportFileNameNow }, onNotice: setToast, customPrinters,
    selectedBodyIndices: selectedBodies(selection),
    captureThumbnail: async () => {
      try {
        const blob = await viewport.current?.capture?.();
        if (!blob) return null;
        return new Uint8Array(await blob.arrayBuffer());
      } catch {
        return null;
      }
    },
  });
  cancelStepExportRef.current = modelExports.clearStepAsk;
  cancelStlExportRef.current = modelExports.cancelStlExport;
  const { stepAsk, stlAsk, askStlExport, exportStepFile, exportQuote, exportThreeMf, clearStepAsk } = modelExports;
  const nativePlaneReady = footprintReady && !workingComparison && !instanceSel.length && !previewBodies && !routePreviewBodies
    && !stepAsk && !stlAsk && !meshAsk && !repairAsk && !cascade && !workerFailure && stage === null;
  footprintState.current = {
    ready: footprintReady && editNode === null, selection, editor: editNode,
    midpointReady: nativePlaneReady && editNode === null, insetReady: nativePlaneReady && editNode !== null,
  };

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __studioLayoutReset: () => void }).__studioLayoutReset = () => {
      layout.setChatOpen(false); layout.setChatWidth(CHAT_DEFAULT); layout.setDockSheet(false);
      setToast(null); dismissRecovery(); setCascade(null); setMeshAsk(null); setRepairAsk(null); clearStepAsk();
    };
  }, [layout.setChatOpen, layout.setChatWidth, layout.setDockSheet, dismissRecovery, clearStepAsk, setCascade, setMeshAsk, setRepairAsk, setToast]);

  const inspectionHistory = useInspectionHistory({
    snapshot: {
      section,
      sectionHatchOn: true,
      analysis,
      surfaceAnalysisSettings,
    },
    applySnapshot: snap => {
      setSection(snap.section);
      setAnalysis(snap.analysis);
      setSurfaceAnalysisSettings(snap.surfaceAnalysisSettings);
    },
    onUndone: () => {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'history.undoneTitle', { action: studioT(locale, 'history.action.inspectionView') }),
        hint: '',
        detail: '',
      });
    },
    onRedone: () => {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'history.redoneTitle', { action: studioT(locale, 'history.action.inspectionView') }),
        hint: '',
        detail: '',
      });
    },
    onBlocked: direction => {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, direction === 'redo' ? 'history.inspection.nothingToRedo' : 'history.inspection.nothingToUndo'),
        hint: studioT(locale, direction === 'redo' ? 'history.inspection.redoBlocked' : 'history.inspection.undoBlocked'),
        detail: '',
      });
    },
  });

  const historyControls = createStudioHistoryControls({
    document: {
      current: doc,
      undo,
      redo,
      currentUndo: undoStackNow,
      currentRedo: redoStackNow,
      replay: (forward, event) =>
        workspaceModeExit.switchWhenReady(() => {
          core.reportNodeEditorDraft(null);
          setEditNode(null);
          if (forward) doRedo();
          else doUndo();
        }, { event }),
    },
    sketch: {
      editing: !!sketch, availability: sketchSession.sketchHistoryAvailable, replay: forward => sketchSession.replaySketchHistory(forward, () => {
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, forward ? 'topbar.redo' : 'topbar.undo'),
          hint: '',
          detail: '',
        });
        clearConstraintInspection(constraintInspection, sketch);
        sketchSession.twoPointSnap.cancel();
        sketchSession.arcExtensionSnap.cancel();
        sketchSession.pathGap.cancel();
        sketchSession.circleChord.cancel();
      }, plane => {
        if (!autoLookAtSketchRef.current) return;
        const [min, max] = sketchRegion(bodies, plane);
        viewport.current?.frameSketch(min, max, plane);
      }),
    },
    cage: cageInputActive && cageEd.session ? { availability: { undo: cageEd.loopDraft?.kind !== 'slide' && cageEd.session.undo.length > 0, redo: cageEd.loopDraft?.kind !== 'slide' && cageEd.session.redo.length > 0 }, undo: cageEd.undo, redo: cageEd.redo } : null,
    skeleton: sketch3dInputActive && skel.session ? { availability: skel.historyAvailable, undo: skel.undo, redo: skel.redo } : null,
    jointPose: joints.poseHistory,
    explodeView: evalAndCommits.robotMotion.explodeHistory,
    inspection: inspectionHistory,
    labsSandboxActive: Boolean(labsDemoOrigin),
    featureDraft: editNode !== null
      ? {
          dirty: hasNodeEditorDraft,
          canRedo: canRedoNodeEditorDraft,
          isolated: true,
          undo: () => nodeEditorDraft.current?.reset?.(),
          redo: () => nodeEditorDraft.current?.redo?.(),
          onIsolatedBoundary: () => {
            const locale = loadStudioLocale();
            setToast({
              title: studioT(locale, 'nodeEditor.draftUndoIsolatedTitle'),
              hint: studioT(locale, 'nodeEditor.draftUndoIsolatedHint'),
              detail: '',
              autoDismissMs: 3200,
            });
          },
        }
      : null,
  });

  return {
    modelExports, stepAsk, clearStepAsk, historyControls, armedPickNoticeRef, shownPreviewBodies, inspection, alignPreviewBodies, settleRef, mateFaces, historyPreviewBodies, stlAsk, selectManufactureTab, requestWorkspace, requestSketchWorkspace, askStlExport, exportStepFile, exportQuote, exportThreeMf, exportSketchDxf, explodeTextNode, historyAlign, nodeEditorPreview, oppositeRadiusPreview, referenceBrowser, refMarks, refChoices, referenceLabels, previewReference, showRefChoices, referencePreview, clearReferencePreview, receiveReferenceLabels, clearReferenceChoices,
  };
}

export type StudioWorkspaceAndExport = ReturnType<typeof useStudioWorkspaceAndExport>;
