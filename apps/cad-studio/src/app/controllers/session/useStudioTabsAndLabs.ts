import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { type PcbEnclosureFitSpec, pcbPopulationManifestProblem, type PcbStepManifest } from '@barocss/cad-model/assembly';
import { usePcbRevisionController } from '../usePcbRevisionController';
import type { Selection } from '@barocss/cad-model/app';
import type { StagedDimensionPromotion } from '../../expressionReferenceBridge';
import { applyModelSketchDimensionEdit, extractModelSketchDimensions, type ModelSketchDimCallout } from '../../../viewport/modelSketchDimensions';
import { loadDirect } from '@barocss/cad-model/engine/directModule';
import { emptyDoc, type StudioDoc, loadRecoveryBlobs } from '@barocss/cad-model/doc';
import { withParameters } from '@barocss/cad-model/engine';
import { isCadOpenableFile } from '../../../files/importedFilePredicates';
import { invalidateWork, workEditRefusal } from '../../../state/workOwnership';
import {
  canonicalDocumentUri,
  isolateDocumentUndoStacks,
} from '../../../state/documentHistoryIsolation';
import { sanitizeSelectionForBodies } from '../../tabSwitchSafety';
import { downloadBytes } from '../../../ui/files';
import type { Active } from '../../commandState';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { settleRecovery } from '../../recovery';
import { clearSeamlessReloadHandoff, peekSeamlessReloadHandoff } from '../../seamlessReloadHandoff';
import type { DocumentTabDocTransition } from '../../documentTabDocs';
import { createStudioRecoveryActions } from '../../studioRecoveryActions';
import { isInitialStarterWorkspace, nema17BracketDoc, sensorEnclosureDoc, type QuickstartCardId } from '../../quickstartTemplates';
import { applyQuickFitOverrides, buildQuickFitShareUrl, parseQuickFitUrl, quickFitPresetById, type QuickFitPresetId } from '../../quickFitMode';
import type { LeftPanelTab } from '../../workspaceIa';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioSketchAndGestures } from './useStudioSketchAndGestures';
import type { StudioPickingAndDocuments } from './useStudioPickingAndDocuments';
import type { StudioViewportAndBrowser } from './useStudioViewportAndBrowser';
import type { StudioVersionAndHud } from './useStudioVersionAndHud';

export interface StudioTabsAndLabsParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly sketchAndGestures: StudioSketchAndGestures;
  readonly pickingAndDocuments: StudioPickingAndDocuments;
  readonly viewportAndBrowser: StudioViewportAndBrowser;
  readonly versionAndHud: StudioVersionAndHud;
}

/**
 * Left panel tabs, QuickFit mode, Quickstart templates & drop handlers, multi-tab slot switching, Labs commit/restore, recovery actions, IGES export, model sketch dimensions, and PCB revision.
 */
export function useStudioTabsAndLabs({ core, lifecycle, evalAndCommits, sketchAndGestures, pickingAndDocuments, viewportAndBrowser, versionAndHud }: StudioTabsAndLabsParams) {
  const {
    leftPanelTab, setLeftPanelTab, setQuickFitPreset, setFileName, setWorkspace, setQuickFitMode, docNow, quickFitPreset, setToast, selection, instanceSel, directSel, skeletonSel, quickFitMode, workspace, doc, sketch, drawing, rendering, active, palette, help, chat, setChat, setChatOutbox, setPendingBlankSketchDoc, activeStore, bodies, setActive, dirty, undo, redo, dirtyNow, undoFor, setSelection, setDirectSel, setInstanceSel, setPick, setBomOpen, workOwnership, setDirty, setUndo, setRedo, fileNameNow, viewport, beginOpenIntent, currentOpenScope, isOpenCurrent, fileName, openIntent, busy, workerFailure, marker, inPlace, chatRunning, previewBodies, inPlaceNow, shownVariant, nodeEditorDraft, parameterEditNow, acceptanceScope, workCompletion, workspaceModeExit, setSkeletonSel, setEditNode, pendingSketchLaunch, editNode, docGeneration, instanceBodies, engine, setPreviewMode, setAnalysis, setSurfaceAnalysisSettings, layout,
  } = core;
  const {
    embedConfig, project, undoStackNowRef, redoStackNowRef, labsDemoOriginNow, restoreFromLabsDemoRef, activeSlotTitleOverride, setLabsDemoOrigin, setActiveSlotTitleOverride, recovery, recoveryRequest, tabSessionBridgeRef, dismissRecovery,
  } = lifecycle;
  const {
    browserOpen, toggleBrowser, setBrowserOpen, skel, cageEd, fresh, commandDoc, setMeasure, assembly, commit, D, shownDoc, section, workingComparison, ownsEvaluatedSource, sectionRef, cageEdRef, cancel, printEnabled, camEnabled, cageInputActive, measure, modelUnavailable, variants, evaluated, placedBusy, cancelOpenFit, onStepCameraInteract,
  } = evalAndCommits;
  const {
    referenceCanvases, spaceHeldRef, spaceUsedRef,
  } = sketchAndGestures;
  const {
    replaceDoc, open, sessionBlocked, ghost, spec,
  } = pickingAndDocuments;
  const {
    parameterActions, hoverBodyStore, printReason, camReason, effectiveParameters,
  } = viewportAndBrowser;
  const {
    setQuickstartDismissed, documentEntry, setSurfacedParams, quickstartDismissed, surfacedParams,
  } = versionAndHud;

  const openLeftTab = useCallback((nextTab: LeftPanelTab) => {
    if (browserOpen && leftPanelTab === nextTab) {
      toggleBrowser();
      return;
    }
    setLeftPanelTab(nextTab);
    if (!browserOpen) setBrowserOpen(true);
  }, [browserOpen, leftPanelTab, setBrowserOpen, setLeftPanelTab, toggleBrowser]);

  const showLeftTab = useCallback((nextTab: LeftPanelTab) => {
    setLeftPanelTab(nextTab);
    if (!browserOpen) setBrowserOpen(true);
  }, [browserOpen, setBrowserOpen, setLeftPanelTab]);

  const selectQuickFitPreset = useCallback((presetId: Exclude<QuickFitPresetId, 'current'>, overrides?: Readonly<Record<string, number>>) => {
    const preset = quickFitPresetById(presetId);
    const built = overrides ? applyQuickFitOverrides(preset.build(), overrides) : preset.build();
    setQuickstartDismissed(true);
    setQuickFitPreset(presetId);
    documentEntry.chooseTemplate(built, null);
    setFileName(preset.fileName);
    setSurfacedParams(Object.keys(built.parameters));
  }, [documentEntry, setFileName, setQuickFitPreset]);

  const enterQuickFit = useCallback((presetId?: Exclude<QuickFitPresetId, 'current'>) => {
    setQuickstartDismissed(true);
    setWorkspace('Design');
    setQuickFitMode(true);
    if (presetId) {
      selectQuickFitPreset(presetId);
      return;
    }
    if (isInitialStarterWorkspace(docNow.current) || !Object.keys(docNow.current.parameters).length) {
      selectQuickFitPreset('enclosure');
    } else {
      setQuickFitPreset('current');
    }
  }, [docNow, selectQuickFitPreset, setQuickFitMode, setQuickFitPreset, setWorkspace]);

  const exitQuickFit = useCallback(() => {
    setQuickFitMode(false);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('mode')) {
        url.searchParams.delete('mode');
        url.searchParams.delete('preset');
        for (const key of [...url.searchParams.keys()]) {
          if (key.startsWith('p.')) url.searchParams.delete(key);
        }
        window.history.replaceState({}, '', url.toString());
      }
    } catch { /* ignore history restrictions */ }
  }, [setQuickFitMode]);

  const resetQuickFit = useCallback(() => {
    if (quickFitPreset && quickFitPreset !== 'current') {
      selectQuickFitPreset(quickFitPreset);
    }
  }, [quickFitPreset, selectQuickFitPreset]);

  const copyQuickFitShareLink = useCallback((): boolean => {
    const shareUrl = buildQuickFitShareUrl(window.location.href, quickFitPreset, docNow.current.parameters);
    if (!shareUrl) {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.shareUnavailableTitle'),
        hint: studioT(locale, 'sessionToast.shareUnavailableHint'),
        detail: '',
      });
      return false;
    }
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(shareUrl).then(() => {
        const locale = loadStudioLocale();
        setToast({ title: studioT(locale, 'sessionToast.shareCopiedTitle'), hint: studioT(locale, 'sessionToast.shareCopiedHint'), detail: '' });
      }).catch(() => {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.quickFitUrlTitle'), hint: shareUrl, detail: '' });
      });
    } else {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.quickFitUrlTitle'), hint: shareUrl, detail: '' });
    }
    return true;
  }, [docNow, quickFitPreset, setToast]);

  const quickFitBooted = useRef(false);
  useEffect(() => {
    if (quickFitBooted.current) return;
    quickFitBooted.current = true;
    const parsed = parseQuickFitUrl(window.location.search);
    if (!parsed.active && !embedConfig.embed) return;
    setQuickstartDismissed(true);
    setQuickFitMode(true);
    const chosen = parsed.preset ?? (embedConfig.embed ? 'nema17' : 'enclosure');
    selectQuickFitPreset(chosen, parsed.paramOverrides);
  }, [embedConfig.embed, selectQuickFitPreset, setQuickFitMode]);

  const hasViewportSelection =
    selection.bodies.length > 0
    || selection.faces.length > 0
    || selection.edges.length > 0
    || (selection.vertices?.length ?? 0) > 0
    || (selection.sketches?.length ?? 0) > 0
    || instanceSel.length > 0
    || directSel.length > 0
    || skeletonSel.length > 0;
  const showQuickstart = !quickFitMode && !quickstartDismissed && workspace === 'Design' && isInitialStarterWorkspace(doc)
    && !hasViewportSelection
    && !sketch && !skel.session && !cageEd.session && !drawing && !rendering && !active && !palette && !help && !chat && !project.opening();
  const handleQuickstartPrompt = (prompt: string) => {
    setQuickstartDismissed(true);
    setChat(true);
    setChatOutbox({ id: Date.now(), text: prompt });
  };
  const handleQuickstartCard = (cardId: QuickstartCardId) => {
    setQuickstartDismissed(true);
    if (cardId === 'nema17') {
      const next = nema17BracketDoc();
      documentEntry.chooseTemplate(next, null);
      setFileName('NEMA-17 Bracket');
      setSurfacedParams(Object.keys(next.parameters));
      showLeftTab('specs');
      return;
    }
    if (cardId === 'enclosure') {
      const next = sensorEnclosureDoc();
      documentEntry.chooseTemplate(next, null);
      setFileName('Sensor Enclosure');
      setSurfacedParams(Object.keys(next.parameters));
      showLeftTab('specs');
      return;
    }
    if (cardId === 'blank-sketch') {
      const next = emptyDoc();
      if (replaceDoc(next, 'new-part')) {
        setSurfacedParams([]);
        setToast(null);
        setPendingBlankSketchDoc(next);
      }
    }
  };
  const handleQuickstartDrop = (files: FileList) => {
    const file = files[0];
    if (!file) return;
    setQuickstartDismissed(true);
    if (file.type.startsWith('image/') || /\.(png|jpe?g|svg)$/i.test(file.name)) {
      referenceCanvases.dropFilesOnViewport([file]);
      return;
    }
    void open(file);
  };
  const handleViewportDropFiles = (files: readonly File[]) => {
    const cadFile = files.find(file => isCadOpenableFile(file.name));
    if (cadFile) {
      setQuickstartDismissed(true);
      void open(cadFile);
      return;
    }
    referenceCanvases.dropFilesOnViewport(files);
  };
  const activeSurfacedParams = surfacedParams.filter(name => name in doc.parameters);
  const handleQuickParameterChange = (name: string, value: number) => {
    if (doc.parameters[name] === value) return;
    parameterActions.submit({
      parameters: withParameters(doc, { [name]: value }).parameters,
      nodes: doc.nodes,
      configurations: doc.configurations,
    });
  };
  const restoredTabActiveRef = useRef<{ readonly doc: StudioDoc; readonly cmd: Active['cmd'] } | null>(null);
  useEffect(() => {
    const pending = restoredTabActiveRef.current;
    if (!pending) return;
    if (doc !== pending.doc || !fresh) return;
    restoredTabActiveRef.current = null;
    const cur = activeStore.get();
    if (!cur || cur.cmd !== pending.cmd) return;
    if (cur.ctx.doc === commandDoc && cur.ctx.bodies === bodies) return;
    setActive({
      ...cur,
      ctx: {
        ...cur.ctx,
        doc: commandDoc,
        bodies,
      },
      preview: 'busy',
    });
  }, [activeStore, bodies, commandDoc, doc, fresh, setActive]);

  const switchDocumentTabSlot = useCallback((
    transition: DocumentTabDocTransition,
    outgoingMetaSaver: (
      dirty: boolean,
      binding: ReturnType<typeof project.documentBinding>,
      undoStack: readonly (typeof undo)[number][],
      redoStack: readonly (typeof redo)[number][],
      savedActive: Active | null,
      savedSelection: Selection | null,
      savedActiveDoc?: StudioDoc | null,
    ) => void,
    incomingMetaReader: () => {
      readonly dirty: boolean;
      readonly projectBinding: ReturnType<typeof project.documentBinding>;
      readonly undoStack?: readonly (typeof undo)[number][];
      readonly redoStack?: readonly (typeof redo)[number][];
      readonly savedActive?: Active | null;
      readonly savedActiveDoc?: StudioDoc | null;
      readonly savedSelection?: Selection | null;
    },
  ) => {
    if (!transition.changed || !transition.nextDoc) return true;
    const prevDoc = docNow.current;
    const prevBinding = project.documentBinding();
    const prevDirty = dirtyNow.current;
    const prevUndo = undoStackNowRef.current;
    const prevRedo = redoStackNowRef.current;
    const prevActive = activeStore.get();
    const prevSavedSelection = prevActive ? prevActive.ctx.selection : null;
    const incoming = incomingMetaReader();
    undoFor.current = null;
    restoredTabActiveRef.current = null;
    // Issue #1187 / #1366: Atomically clear stale tab-scoped selection, active command, measure,
    // BOM, and assembly draft/selection/solve-seed state before replacing the document so no
    // component indexes stale body ordinals or edits same-named mates in the incoming tab.
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setDirectSel([]);
    setInstanceSel([]);
    setPick(null);
    setMeasure(null);
    setActive(null);
    setBomOpen(false);
    hoverBodyStore?.set(null);
    const { discardedDraft } = assembly.resetSession();
    project.restoreDocument(incoming.projectBinding);
    if (!replaceDoc(transition.nextDoc, 'in-place')) {
      project.restoreDocument(prevBinding);
      return false;
    }
    undoFor.current = null;
    // Ensure workOwnership never retains a cross-tab reservation pointing back at the previous tab's doc (#1335).
    workOwnership.current = invalidateWork(workOwnership.current);
    const prevUri = canonicalDocumentUri(prevBinding, fileNameNow.current);
    const outgoingIsolated = isolateDocumentUndoStacks(prevUri, prevUndo, prevRedo);
    outgoingMetaSaver(prevDirty, prevBinding, outgoingIsolated.undo, outgoingIsolated.redo, prevActive, prevSavedSelection, prevDoc);
    setDirty(incoming.dirty);
    const incomingUri = canonicalDocumentUri(incoming.projectBinding, fileNameNow.current);
    const incomingIsolated = isolateDocumentUndoStacks(
      incomingUri,
      incoming.undoStack ?? [],
      incoming.redoStack ?? [],
    );
    setUndo(incomingIsolated.undo);
    setRedo(incomingIsolated.redo);
    // #1479 / #1521: Restore in-progress command draft state when returning to a tab whose doc matches
    // the saved tab doc (`savedActiveDoc` handles `ctx.doc === evaluated !== docNow.current`).
    const restoredActive = incoming.savedActive
      && (incoming.savedActiveDoc === transition.nextDoc || incoming.savedActive.ctx.doc === transition.nextDoc)
      ? incoming.savedActive
      : null;
    if (restoredActive) {
      restoredTabActiveRef.current = { doc: transition.nextDoc, cmd: restoredActive.cmd };
      setSelection(incoming.savedSelection ?? restoredActive.ctx.selection);
      setActive({ ...restoredActive, preview: 'busy' });
    }
    if (discardedDraft) {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'assemble.toast.draftDiscardedTitle'),
        hint: studioT(locale, 'assemble.toast.draftDiscardedHint'),
        detail: '',
      });
    }
    return true;
  }, [activeStore, assembly, dirtyNow, docNow, project, replaceDoc, setActive, setToast]);

  const commitFromLabs = useCallback((next: StudioDoc, reset = false): boolean => {
    if (!reset) return commit(next);
    const existingOrigin = labsDemoOriginNow.current;
    const capturedOrigin = existingOrigin ?? {
      fileName: fileNameNow.current,
      doc: docNow.current,
      dirty: dirtyNow.current,
      projectBinding: project.documentBinding(),
      undo: undoStackNowRef.current,
      redo: redoStackNowRef.current,
      activeSlotTitleOverride,
      originSnapshotJson: JSON.stringify(docNow.current),
    };
    undoFor.current = null;
    project.detach();
    if (!replaceDoc(next, 'in-place')) {
      if (!existingOrigin) {
        project.restoreDocument(capturedOrigin.projectBinding);
      }
      return false;
    }
    undoFor.current = null;
    setLabsDemoOrigin(capturedOrigin);
    setActiveSlotTitleOverride(null);
    setFileName('Labs Demo');
    setDirty(false);
    setUndo([]);
    setRedo([]);
    return true;
  }, [activeSlotTitleOverride, commit, dirtyNow, docNow, fileNameNow, project, replaceDoc]);

  const restoreFromLabsDemo = useCallback((): boolean => {
    const origin = labsDemoOriginNow.current;
    if (!origin) return false;
    undoFor.current = null;
    project.restoreDocument(origin.projectBinding);
    if (!replaceDoc(origin.doc, 'in-place')) return false;
    undoFor.current = null;
    setLabsDemoOrigin(null);
    setFileName(origin.fileName);
    setActiveSlotTitleOverride(origin.activeSlotTitleOverride);
    setDirty(origin.dirty);
    setUndo([...origin.undo]);
    setRedo([...origin.redo]);
    viewport.current?.fit();
    return true;
  }, [project, replaceDoc]);
  restoreFromLabsDemoRef.current = restoreFromLabsDemo;

  const isLabsDemoOriginIntact = useCallback((): boolean => {
    const origin = labsDemoOriginNow.current;
    if (!origin) return false;
    if (!origin.originSnapshotJson) return true;
    return JSON.stringify(origin.doc) === origin.originSnapshotJson;
  }, [labsDemoOriginNow]);

  const recoveryActions = createStudioRecoveryActions({
    offer: recovery, pending: recoveryRequest, owner: { onOpenIntent: beginOpenIntent, currentOpenScope, isOpenCurrent },
    blocked: sessionBlocked, replace: (next, restoredOffer) => {
      if (!(replaceDoc(next, 'project') && docNow.current === next)) return false;
      setFileName(restoredOffer.fileName);
      tabSessionBridgeRef.current?.restoreFromRecovery(restoredOffer);
      // #658: Crash-recovery restore must never leave the boot starter doc (Bracket-01) on the Undo stack.
      setUndo([]);
      setRedo([]);
      return true;
    },
    dirtyDocument: () => (dirtyNow.current ? docNow.current : null), dismiss: dismissRecovery,
    setFileName, fit: () => viewport.current?.fit(), notice: setToast,
  });

  const replaceDocRef = useRef(replaceDoc);
  replaceDocRef.current = replaceDoc;
  const dismissRecoveryRef = useRef(dismissRecovery);
  dismissRecoveryRef.current = dismissRecovery;
  const seamlessReloadHandledRef = useRef(false);
  useEffect(() => {
    if (seamlessReloadHandledRef.current || embedConfig.embed) return;
    const handoff = peekSeamlessReloadHandoff();
    if (!handoff) {
      seamlessReloadHandledRef.current = true;
      return;
    }
    if (!(replaceDocRef.current(handoff.doc, 'project') && docNow.current === handoff.doc)) {
      return;
    }
    seamlessReloadHandledRef.current = true;
    clearSeamlessReloadHandoff();
    const restoredUndo = [...(handoff.undoStack ?? [])];
    const restoredRedo = [...(handoff.redoStack ?? [])];
    setFileName(handoff.fileName);
    setDirty(handoff.dirty);
    setWorkspace(handoff.workspace);
    tabSessionBridgeRef.current?.restoreFromRecovery(handoff, {
      preserveWorkspace: true,
      undoStack: restoredUndo,
      redoStack: restoredRedo,
    });
    setUndo(restoredUndo);
    setRedo(restoredRedo);
    if (handoff.surfaceAnalysisSettings) {
      setSurfaceAnalysisSettings(handoff.surfaceAnalysisSettings);
    }
    if (handoff.analysis !== undefined) {
      if (handoff.analysis !== null) {
        setPreviewMode('analysis');
      }
      setAnalysis(handoff.analysis);
    }
    if (typeof handoff.dockCollapsed === 'boolean') {
      layout.setDockCollapsed(handoff.dockCollapsed);
    }
    if (typeof handoff.dockSheet === 'boolean') {
      layout.setDockSheet(handoff.dockSheet);
    }
    settleRecovery();
    dismissRecoveryRef.current();
    if (handoff.designDomain && handoff.designDomain !== 'solid' && typeof window !== 'undefined') {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('barocss:switch-design-domain', { detail: { domain: handoff.designDomain } }));
      }, 0);
    }
    const locale = loadStudioLocale();
    const rawDisplay = (handoff.displayLabel || handoff.tabTitle || handoff.fileName).trim();
    const partM = /^Part Studio\s+(\d+)$/.exec(rawDisplay);
    const asmM = /^Assembly\s+(\d+)$/.exec(rawDisplay);
    const dwgM = /^Drawing\s+(\d+)$/.exec(rawDisplay);
    const localizedReloadDocName = partM
      ? studioT(locale, 'tabs.default.partStudio', { n: partM[1]! })
      : asmM
        ? studioT(locale, 'tabs.default.assembly', { n: asmM[1]! })
        : dwgM
          ? studioT(locale, 'tabs.default.drawing', { n: dwgM[1]! })
          : rawDisplay === 'Untitled' || !rawDisplay
            ? studioT(locale, 'file.untitled')
            : rawDisplay;
    setToast({
      title: studioT(locale, 'sessionToast.seamlessReloadTitle'),
      hint: studioT(locale, 'sessionToast.seamlessReloadHint', { name: localizedReloadDocName }),
      detail: '',
    });
    void loadRecoveryBlobs(handoff.doc).catch(() => []);
  }, [embedConfig.embed, docNow, setFileName, setDirty, setWorkspace, setUndo, setRedo, setToast, setPreviewMode, setAnalysis, setSurfaceAnalysisSettings, layout]);
  const canExportIges = !!doc.direct?.objects.some(object => !object.hidden);
  const exportIges = async () => {
    try {
      const { iges, report } = (await loadDirect()).directIGESReport(doc.direct!, fileName);
      downloadBytes(new TextEncoder().encode(iges), `${fileName}.igs`, 'model/iges');
      const curves = report.objects.filter(object => object.entity === 126).length;
      const surfaces = report.objects.filter(object => object.entity === 128).length;
      const truncated = report.objects.filter(object => object.directoryLabel !== object.id).length;
      const hints = [
        `${curves} curve${curves === 1 ? '' : 's'} (126) and ${surfaces} surface${surfaces === 1 ? '' : 's'} (128) in ${report.lengthUnit} (embedded in IGES 5.3).`,
        `Scope: ${report.geometryLossScope}.`,
        truncated ? `${truncated} object ID${truncated === 1 ? '' : 's'} truncated to 8-character IGES directory labels.` : null,
        `Unsupported / omitted: ${report.unsupported.join(', ')}, feature history and B-rep solids.`,
      ];
      const locale = loadStudioLocale();
      setToast({
        title: report.objects.length === 1
          ? studioT(locale, 'sessionToast.igesWrittenOne')
          : studioT(locale, 'sessionToast.igesWrittenMany', { count: report.objects.length }),
        hint: hints.filter(Boolean).join(' '),
        detail: '',
      });
    }
    catch (e) { setToast({ title: studioT(loadStudioLocale(), 'sessionToast.igesFailedTitle'), hint: e instanceof Error ? e.message : String(e), detail: '' }); }
  };
  const routeAvailable = !!doc.routeBundles?.length || (doc.direct?.objects.filter(object => {
    try { return !!D && D.geometryOf(doc.direct!, object).kind === 'curve'; } catch { return false; }
  }).length ?? 0) >= 2;
  const browserSummaryOpen = openIntent.current;
  const browserSummaryReady = fresh && !busy && !workerFailure && marker === null && shownDoc === doc
    && !inPlace && !doc.instances?.length && !doc.direct && !sketch && !active && !section && !chatRunning
    && !previewBodies && !workingComparison && !ghost && !project.opening();
  const browserProposalIdle = () => openIntent.current === browserSummaryOpen && ownsEvaluatedSource() &&
    !project.opening() && !inPlaceNow.current && !shownVariant.current && !nodeEditorDraft.current &&
    !activeStore.get() && !sectionRef.current && !parameterEditNow.current && !cageEdRef.current?.session &&
    !workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current);

  const openSkeletonEditor = useCallback((index: number) => {
    workspaceModeExit.switchWhenReady(() => {
      cancel();
      skel.begin(index);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setInstanceSel([]);
      setDirectSel([]);
      setSkeletonSel([]);
      setEditNode(null);
    });
  }, [workspaceModeExit, cancel, skel, setSelection, setInstanceSel, setDirectSel, setSkeletonSel, setEditNode]);

  const [editingModelDim, setEditingModelDim] = useState<{ sketchIndex: number; key: string; error?: string | null } | null>(null);
  const modelDims = useMemo(() => {
    if (sketch || active || pendingSketchLaunch || drawing || rendering || (printEnabled && !printReason) || (camEnabled && !camReason)
      || cageInputActive || section || measure || skel.tool || modelUnavailable || variants.showing || inPlace) {
      return [] as ModelSketchDimCallout[];
    }
    return extractModelSketchDimensions(shownDoc, bodies, selection, editNode, marker, evaluated.nodes);
  }, [sketch, active, pendingSketchLaunch, drawing, rendering, printEnabled, printReason, camEnabled, camReason, cageInputActive, section, measure, skel.tool, modelUnavailable, variants.showing, inPlace, shownDoc, bodies, selection, editNode, marker, evaluated.nodes]);
  useEffect(() => {
    if (!editingModelDim) return;
    if (!modelDims.some(d => d.sketchIndex === editingModelDim.sketchIndex && d.key === editingModelDim.key)) {
      setEditingModelDim(null);
    }
  }, [editingModelDim, modelDims]);
  const openModelDim = useCallback((callout: ModelSketchDimCallout) => {
    setEditingModelDim({ sketchIndex: callout.sketchIndex, key: callout.key, error: null });
  }, []);
  const cancelModelDim = useCallback(() => {
    setEditingModelDim(null);
  }, []);
  const commitModelDim = useCallback((
    callout: ModelSketchDimCallout,
    raw: string,
    promotions?: readonly StagedDimensionPromotion[],
  ) => {
    const res = applyModelSketchDimensionEdit({
      doc,
      bodies,
      sketchIndex: callout.sketchIndex,
      dimKey: callout.key,
      rawInput: raw,
      extraParameters: effectiveParameters,
      promotions,
    });
    if (!res.ok) {
      setEditingModelDim({ sketchIndex: callout.sketchIndex, key: callout.key, error: res.error });
      return false;
    }
    commit(res.doc);
    setEditingModelDim(null);
    return true;
  }, [doc, bodies, effectiveParameters, commit]);

  const [pcbStepManifestState, setPcbStepManifestState] = useState<{ gen: number; manifest: PcbStepManifest | null }>({
    gen: docGeneration,
    manifest: null,
  });
  const [pcbFitSpecState, setPcbFitSpecState] = useState<{ gen: number; spec: PcbEnclosureFitSpec | null }>({
    gen: docGeneration,
    spec: null,
  });
  const [pcbFitOverlayEnabled, setPcbFitOverlayEnabled] = useState(true);
  const pcbStepManifest = doc.pcbFitBinding ? doc.pcbFitBinding.manifest : pcbStepManifestState.gen === docGeneration ? pcbStepManifestState.manifest : null;
  const pcbFitSpec = pcbFitSpecState.gen === docGeneration ? pcbFitSpecState.spec : null;
  const setPcbStepManifest = useCallback(
    (manifest: PcbStepManifest | null) => {
      if (docNow.current !== doc) throw new Error('The board changed while reading its manifest. Select the file again.');
      const binding = doc.pcbFitBinding;
      if (!binding) {
        setPcbStepManifestState({ gen: docGeneration, manifest });
        return;
      }
      const error = manifest && pcbPopulationManifestProblem(manifest, binding.revision, binding.boardProduct, binding.previousManifestId);
      if (error) throw new Error(error);
      if (!commit({ ...doc, pcbFitBinding: { ...binding, manifest } }, false, true, true)) {
        throw new Error('The current board cannot be edited.');
      }
    },
    [doc, docNow, docGeneration, commit],
  );
  const setPcbFitSpec = useCallback(
    (spec: PcbEnclosureFitSpec | null) => setPcbFitSpecState({ gen: docGeneration, spec }),
    [docGeneration],
  );
  const pcbRevision = usePcbRevisionController({
    doc,
    docGeneration,
    bodies,
    instanceBodies,
    placedBusy,
    manifest: pcbStepManifest,
    fitSpec: pcbFitSpec,
    engine,
    commit,
    onNotice: setToast,
  });

  const hud = null as ReactNode; // Constructed in App.tsx shell and passed into overlays/dock.

  const handleStepCameraInteract = useCallback(() => {
    cancelOpenFit();
    onStepCameraInteract();
  }, [cancelOpenFit, onStepCameraInteract]);
  const spacePanProps = useMemo(() => ({ heldRef: spaceHeldRef, usedRef: spaceUsedRef }), []);

  return {
    openSkeletonEditor, openLeftTab, showLeftTab, enterQuickFit, exitQuickFit, selectQuickFitPreset, resetQuickFit, copyQuickFitShareLink, canExportIges, exportIges, recoveryActions, switchDocumentTabSlot, commitFromLabs, restoreFromLabsDemo, isLabsDemoOriginIntact, handleStepCameraInteract, routeAvailable, modelDims, editingModelDim, openModelDim, commitModelDim, cancelModelDim, spacePanProps, browserSummaryOpen, browserSummaryReady, browserProposalIdle, showQuickstart, handleQuickstartPrompt, handleQuickstartCard, handleQuickstartDrop, handleViewportDropFiles, activeSurfacedParams, handleQuickParameterChange, pcbStepManifest, setPcbStepManifest, pcbFitSpec, setPcbFitSpec, pcbFitOverlayEnabled, setPcbFitOverlayEnabled, pcbRevision, hud,
  };
}

export type StudioTabsAndLabs = ReturnType<typeof useStudioTabsAndLabs>;
