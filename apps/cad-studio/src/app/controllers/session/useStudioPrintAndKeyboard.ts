import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Selection, bodyName } from '@barocss/cad-model/app';
import { allPrinterProfiles, assessDocumentPrintBedPlacement, assessDocumentPrintFacePlacement, bodyPrintFace, formatPrintMm, isPlanarPrintFaceCandidate, printerProfile, resetPrintFace, setBodyPrintFace, type CustomPrinterInput, type PrinterProfile } from '@barocss/cad-model/mfg';
import type { PrintPrinterControls } from '../../../viewport/PrintPanel';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { finishActiveOpenSketchChain } from '../../../sketch/sketchUxV2';
import { buildPointAttachment, buildSelectionAttachments, clearChatAttachments, removeChatAttachment, upsertChatAttachments, type ChatContextAttachment } from '../../../chat/viewportHandoff';
import { clearConstraintInspection } from '../../../sketch/constraintInspection';
import type { Active } from '../../commandState';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { getShortcutLabel, loadKeymapPreferences } from '../../commands/keymap';
import { mapKeyToQuickDrawTool } from '../../../sketch/modelessQuickDraw';
import { emptySel } from '../../studioConstants';
import { useStudioKeyboard } from '../../useStudioKeyboard';
import { useSpatialPinPrompt } from '../../useSpatialPinPrompt';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';
import type { StudioSketchAndGestures } from './useStudioSketchAndGestures';
import type { StudioPickingAndDocuments } from './useStudioPickingAndDocuments';
import type { StudioWorkspaceAndExport } from './useStudioWorkspaceAndExport';

export interface StudioPrintAndKeyboardParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly sketchAndGestures: StudioSketchAndGestures;
  readonly pickingAndDocuments: StudioPickingAndDocuments;
  readonly workspaceAndExport: StudioWorkspaceAndExport;
}

/**
 * Chat viewport attachments, spatial pin prompt, 3D print bed/face placement & printer controls, and global Studio keyboard shortcuts.
 */
export function useStudioPrintAndKeyboard({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments, workspaceAndExport }: StudioPrintAndKeyboardParams) {
  const {
    docGeneration, setChat, selection, doc, bodies, pick, drawing, rendering, active, sketch, viewport, setChatOutbox, canChangeDocument, setToast, setDoc, setDirty, inPlace, setWorkspace, setManufactureTab, setPreviewMode, busy, help, workspaceModeExit, palette, setPalette, setHelp, cancelNativeReview, constraintInspection, bodiesFor, marker, clipboard, chatSelection, directSel, setSelection, setInstanceSel, setDirectSel, setSkeletonSel, activeStore, commandApply, setSketch, sketchNowRef, layout, parameterEditNow, discardDirectCandidateRef, routePanelOpen, discardRouteRef, projectionRequest, cutDraft, setCutDraft, libraryOpen, setLibraryOpen, bomOpen, setBomOpen, previewMode, notice,
  } = core;
  const {
    chatAttachmentsRef, pendingRestoredAttachmentsRef,
  } = lifecycle;
  const {
    fresh, pushUndo, customPrinters, addCustomPrinter, evaluated, commit, commitDirect, cancel, cageInputActive, cageEd, sketch3dInputActive, skel, stepKeyboardActions, measure, pinnedFaces, setMeasurementFocus, setMeasure, assembly, stepsShown, stepsPanel, interference, choosePreview, cancelSectionFacePick, setPickFilter,
  } = evalAndCommits;
  const {
    start, apply,
  } = tnpAndCommands;
  const {
    navPrefsOpen, navigationPreferences, spaceHeldRef, spaceUsedRef, spaceDownAtRef, setSpacePanActive, keymapPreferences, repeatShortcutPref, repeatLastCommand, selectSketchTool, toggleSketchConstruction, lookAtSketchPlane, sketchSession, canStartQuickDraw, startQuickDrawOnFace, quickDrawSession, quickDrawHasClosedProfile, cancelQuickDraw, commitQuickDrawSolid,
  } = sketchAndGestures;
  const {
    stage, cascade, heldDraftFace, shellFaceEditor, finishEdgeEditor, evaluatedSkeletonSel, deleteSelection, save, sectionVertexActions, freeSketches,
  } = pickingAndDocuments;
  const {
    modelExports, stepAsk, clearStepAsk, historyControls, armedPickNoticeRef,
  } = workspaceAndExport;

  const [chatAttachments, setChatAttachments] = useState<readonly ChatContextAttachment[]>(() => clearChatAttachments());
  chatAttachmentsRef.current = chatAttachments;
  const [chatComposerFocusToken, setChatComposerFocusToken] = useState(0);
  useEffect(() => {
    const restored = pendingRestoredAttachmentsRef.current;
    pendingRestoredAttachmentsRef.current = null;
    setChatAttachments(restored ? [...restored] : clearChatAttachments());
  }, [docGeneration]);

  const attachChatAttachments = useCallback((incoming: readonly ChatContextAttachment[]) => {
    if (!incoming.length) return;
    setChatAttachments(prev => upsertChatAttachments(prev, incoming));
    setChat(true);
    setChatComposerFocusToken(n => n + 1);
  }, [setChat]);

  const removeChatAttachmentById = useCallback((id: string) => {
    setChatAttachments(prev => removeChatAttachment(prev, id));
  }, []);

  const clearAllChatAttachments = useCallback(() => {
    setChatAttachments(clearChatAttachments());
  }, []);

  const activeMeasurementAttachmentRef = useRef<ChatContextAttachment | null>(null);

  const attachSelectionToAi = useCallback((overrideSelection?: Selection, clickedPoint?: Vec3 | null) => {
    const targetSel = overrideSelection ?? selection;
    const selectionAttachments = fresh ? buildSelectionAttachments(targetSel, doc, bodies) : [];
    if (selectionAttachments.length) {
      attachChatAttachments(selectionAttachments);
      return;
    }
    const pointTarget = clickedPoint ?? pick;
    if (pointTarget) {
      attachChatAttachments([buildPointAttachment({ point: pointTarget })]);
      return;
    }
    if (activeMeasurementAttachmentRef.current) {
      attachChatAttachments([activeMeasurementAttachmentRef.current]);
      return;
    }
    setChat(true);
    setChatComposerFocusToken(n => n + 1);
  }, [attachChatAttachments, bodies, doc, fresh, pick, selection, setChat]);

  const spatialPinPrompt = useSpatialPinPrompt({
    bodies,
    fresh,
    selection,
    pick,
    docGeneration,
    disabled: drawing || rendering || Boolean(active) || Boolean(sketch),
    projectPoint: point => {
      const canvas = document.querySelector<HTMLCanvasElement>('.vp-canvas');
      const stage = document.querySelector<HTMLElement>('.stage');
      const camera = viewport.current?.camera;
      if (!canvas || !stage || !camera) return null;
      const cRect = canvas.getBoundingClientRect();
      const sRect = stage.getBoundingClientRect();
      const [x, y] = camera.project(point, cRect.width, cRect.height);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return { x: cRect.left - sRect.left + x, y: cRect.top - sRect.top + y };
    },
    onOpenChat: () => setChat(true),
    onSendOutbox: setChatOutbox,
    onAttachToComposer: attachChatAttachments,
  });

  const placeOnFaceKeyRef = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const viewActionsRef = useRef<{
    restoreHiddenUnderCursor(): void;
    peekFromKeyboard(on: boolean): void;
    togglePeekHidden(): void;
    toggleIsolateSelection(): void;
  }>({
    restoreHiddenUnderCursor: () => {},
    peekFromKeyboard: () => {},
    togglePeekHidden: () => {},
    toggleIsolateSelection: () => {},
  });
  const applyPrintFace = useCallback((body: BodyResult, faceIndex: number): boolean => {
    if (!canChangeDocument()) return false;
    const face = body.mesh.faces[faceIndex];
    if (!face) {
      const locale = loadStudioLocale();
      const printFaceShortcut = getShortcutLabel('model.printFace', loadKeymapPreferences()) ?? '⌘B';
      setToast({ title: studioT(locale, 'sessionToast.printFaceTitle'), hint: studioT(locale, 'sessionToast.printFaceSelectPlanarHint', { shortcut: printFaceShortcut }), detail: '' });
      return false;
    }
    const result = setBodyPrintFace(doc, body, face);
    if ('error' in result) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.printFaceRequiresPlanarTitle'), hint: result.error, detail: '' });
      return false;
    }
    pushUndo();
    if (!setDoc(result.doc)) return false;
    setDirty(true);
    if (!active && !sketch && !drawing && !rendering && !inPlace) {
      setWorkspace('Manufacture');
      setManufactureTab('print');
      setPreviewMode('print');
    }
    const placement = assessDocumentPrintFacePlacement(result.doc, bodies, { objects: modelExports.threeMfObjectsMode });
    if (placement.status === 'obstructed') {
      const gap = formatPrintMm(placement.clearanceGapMm);
      const blockerText = placement.obstructions
        .map(o => `${o.selfObstruction ? `${o.bodyName} (self)` : o.bodyName} (+${formatPrintMm(o.protrusionMm)} mm)`)
        .join(', ');
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceObstructedTitle', { body: bodyName(result.doc, body) }),
        hint: studioT(locale, 'sessionToast.printFaceObstructedHint', { face: face.name, gap, blockers: blockerText }),
        detail: placement.message ?? '',
      });
    } else if (placement.status === 'conflict') {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceConflictTitle', { body: bodyName(result.doc, body) }),
        hint: studioT(locale, 'sessionToast.printFaceConflictHint'),
        detail: placement.message ?? '',
      });
    } else if (placement.status === 'invalid') {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceWarningTitle', { body: bodyName(result.doc, body) }),
        hint: placement.message ?? studioT(locale, 'sessionToast.printFaceWarningHint'),
        detail: '',
      });
    } else {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.printFaceSetTitle', { body: bodyName(result.doc, body) }),
        hint: studioT(locale, 'sessionToast.printFaceSetHint', { face: face.name }),
        detail: '',
      });
    }
    return true;
  }, [active, bodies, canChangeDocument, doc, drawing, inPlace, modelExports.threeMfObjectsMode, pushUndo, rendering, setDirty, setDoc, setManufactureTab, setPreviewMode, setToast, setWorkspace, sketch]);

  const applyPrintFaceSelection = useCallback((): boolean => {
    const picked = selection.faces[0];
    const body = picked ? bodies[picked.body] : undefined;
    if (!picked || !body) {
      const locale = loadStudioLocale();
      const printFaceShortcut = getShortcutLabel('model.printFace', loadKeymapPreferences()) ?? '⌘B';
      setToast({ title: studioT(locale, 'sessionToast.printFaceShortcutTitle', { shortcut: printFaceShortcut }), hint: studioT(locale, 'sessionToast.printFacePickPlanarHint'), detail: '' });
      return false;
    }
    return applyPrintFace(body, picked.face);
  }, [applyPrintFace, bodies, selection.faces, setToast]);

  const resetBodyPrintFace = useCallback((body?: BodyResult): boolean => {
    if (!canChangeDocument()) return false;
    const next = resetPrintFace(doc, body);
    pushUndo();
    if (!setDoc(next)) return false;
    setDirty(true);
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'sessionToast.printFaceResetTitle'),
      hint: body ? studioT(locale, 'sessionToast.printFaceResetBodyHint', { body: bodyName(doc, body) }) : studioT(locale, 'sessionToast.printFaceResetDefaultHint'),
      detail: '',
    });
    return true;
  }, [canChangeDocument, doc, pushUndo, setDirty, setDoc, setToast]);

  const selectPrinter = useCallback((printerId: string | null): boolean => {
    if (!canChangeDocument()) return false;
    const next: StudioDoc = { ...doc };
    if (printerId) {
      const profile = printerProfile(printerId, customPrinters);
      next.printer = printerId;
      if (profile?.process) next.process = profile.process;
    } else {
      delete next.printer;
    }
    pushUndo();
    if (!setDoc(next)) return false;
    setDirty(true);
    return true;
  }, [canChangeDocument, customPrinters, doc, pushUndo, setDirty, setDoc]);

  const addAndSelectPrinter = useCallback((input: CustomPrinterInput): PrinterProfile => {
    const created = addCustomPrinter(input);
    if (canChangeDocument()) {
      const next: StudioDoc = { ...doc, printer: created.id, process: created.process };
      pushUndo();
      if (setDoc(next)) setDirty(true);
    }
    return created;
  }, [addCustomPrinter, canChangeDocument, doc, pushUndo, setDirty, setDoc]);

  const printPlacement = useMemo(
    () => assessDocumentPrintBedPlacement(doc, bodies, {
      objects: modelExports.threeMfObjectsMode,
      printers: customPrinters,
      fresh,
      busy,
    }),
    [bodies, busy, customPrinters, doc, fresh, modelExports.threeMfObjectsMode],
  );
  const allPrinters = useMemo(() => allPrinterProfiles(customPrinters), [customPrinters]);
  const printPrinterControls = useMemo<PrintPrinterControls>(() => ({
    process: doc.process,
    printerId: doc.printer,
    printers: allPrinters,
    objectsMode: modelExports.threeMfObjectsMode,
    onSelectPrinter: id => { void selectPrinter(id); },
    onAddPrinter: addAndSelectPrinter,
    onObjectsMode: modelExports.setThreeMfObjectsMode,
  }), [addAndSelectPrinter, allPrinters, doc.printer, doc.process, modelExports.setThreeMfObjectsMode, modelExports.threeMfObjectsMode, selectPrinter]);

  const printFaceControls = useMemo(() => {
    const facePlacement = printPlacement.facePlacement;
    const activeFaces = bodies.flatMap(b => {
      const pf = bodyPrintFace(doc, b);
      if (!pf) return [];
      const entry = facePlacement?.faces.find(f => f.bodyKey === b.key);
      return [{
        bodyKey: b.key,
        bodyName: bodyName(doc, b),
        face: pf.face,
        normal: pf.normal,
        ...(entry ? {
          seated: entry.seated,
          faceBedZ: entry.faceBedZ,
          obstructedBy: entry.obstructions.map(o => `${o.selfObstruction ? `${o.bodyName} (self)` : o.bodyName} (+${formatPrintMm(o.protrusionMm)} mm)`),
        } : {}),
      }];
    });
    const picked = selection.faces[0];
    const pickedBody = picked ? bodies[picked.body] : undefined;
    const pickedFace = pickedBody && picked ? pickedBody.mesh.faces[picked.face] : undefined;
    return {
      activeFaces,
      placementStatus: printPlacement.validity === 'pending' ? ('pending' as const) : (facePlacement?.status ?? 'none'),
      placementMessage: facePlacement?.message,
      canApplySelection: Boolean(fresh && !busy && pickedBody && pickedFace && isPlanarPrintFaceCandidate(pickedFace)),
      selectedFaceLabel: pickedFace?.name,
      onApplySelection: () => { void applyPrintFaceSelection(); },
      onReset: (bodyKey?: string) => {
        const target = bodyKey ? bodies.find(b => b.key === bodyKey) : undefined;
        void resetBodyPrintFace(target);
      },
    };
  }, [applyPrintFaceSelection, bodies, busy, doc, fresh, printPlacement, resetBodyPrintFace, selection.faces]);

  const finishAndExtrudeRef = useRef<(() => void) | null>(null);
  const applyHudRef = useRef<((owner: Active) => void) | null>(null);

  useStudioKeyboard({
    dialog: {
      blocked: help || navPrefsOpen || workspaceModeExit.pending || !!cascade, paletteOpen: palette,
      openPalette: () => setPalette(true), closePalette: () => setPalette(false), openHelp: () => setHelp(true),
      dismissInspection: () => {
        if (help || navPrefsOpen || palette || stepAsk || workspaceModeExit.pending) return false;
        if (cancelNativeReview(true) || clearConstraintInspection(constraintInspection, sketch)) return true;
        if (core.editNode !== null && !active && !sketch) {
          core.setEditNode(null);
          return true;
        }
        return false;
      },
      heldDraftFace: heldDraftFace.view ? heldDraftFace.cancel : undefined,
      heldShellFace: shellFaceEditor.current ? shellFaceEditor.cancel : undefined,
      finishEdge: finishEdgeEditor.current ? finishEdgeEditor.cancel : undefined,
      stepExport: stepAsk ? clearStepAsk : undefined,
    },
    spatialPin: !drawing && !rendering ? {
      open: spatialPinPrompt.open,
      openPrompt: spatialPinPrompt.openFromKeyboard,
      closePrompt: spatialPinPrompt.close,
    } : undefined,
    spacePan: {
      enabled: navigationPreferences.preferences.spaceToPan,
      heldRef: spaceHeldRef,
      usedRef: spaceUsedRef,
      downAtRef: spaceDownAtRef,
      onHoldChange: setSpacePanActive,
    },
    toggleAiCopilot: () => setChat(v => !v),
    attachSelectionToAi: () => attachSelectionToAi(),
    keymap: keymapPreferences.preferences,
    model: {
      doc, evaluated, bodiesFor, bodies, marker, clipboard, chatSelection, selection, directSelection: directSel, skeletonSelection: evaluatedSkeletonSel,
      editingNode: core.editNode !== null,
      canChange: canChangeDocument, commit, commitDirect, deleteSelection,
      clearSelection: () => { setSelection(emptySel); setInstanceSel([]); setDirectSel([]); setSkeletonSel([]); },
      selectAll: () => {
        if (freeSketches.length > 0 && ((selection.sketches?.length ?? 0) > 0 || bodies.length === 0)) {
          core.setEditNode(null);
          setDirectSel([]);
          setInstanceSel([]);
          setSkeletonSel([]);
          setSelection({ ...emptySel, sketches: [...freeSketches] });
          return true;
        }
        return false;
      },
      fit: bounds => viewport.current?.fit(bounds), notice: setToast,
    },
    drawing, save, replayHistory: historyControls.replay,
    command: {
      active,
      start,
      apply: () => {
        const cur = activeStore.get();
        if (cur && applyHudRef.current) {
          applyHudRef.current(cur);
          return;
        }
        apply();
      },
      cancel,
      repeat: commandApply.requestRepeat,
    },
    repeatCommand: { shortcut: repeatShortcutPref.shortcut, run: repeatLastCommand },
    sketch: {
      current: sketch, update: setSketch, switchTool: selectSketchTool, toggleConstruct: toggleSketchConstruction, lookAtPlane: lookAtSketchPlane, deleteSelection: sketchSession.deleteSketchSelection, hasInspectedConstraint: sketchSession.hasInspectedConstraint, finish: sketchSession.finishSketch,
      finishAndExtrude: () => finishAndExtrudeRef.current?.(),
      finishOpenChain: () => {
        const current = sketch;
        const next = finishActiveOpenSketchChain(current);
        if (!current || !next) return false;
        sketchSession.recordSketchDraft(current, next);
        setSketch(next);
        return true;
      },
      cancelAction: repeat => !!(sketchSession.circleChord.escape(repeat) || sketchSession.overlaidLines.close() || sketchSession.openEnds.hide() || sketchSession.twoPointSnap.cancel() || sketchSession.arcExtensionSnap.cancel() || sketchSession.pathGap.cancel()),
      applyAction: () => !!(sketchSession.circleChord.input.read(sketch) || sketchSession.twoPointSnap.input.read() || sketchSession.arcExtensionSnap.input.read(sketch) || sketchSession.pathGap.input.read(sketch)),
    },
    cageKey: cageInputActive ? event => cageEd.onKey(event, keymapPreferences.preferences) : undefined,
    skeletonKey: sketch3dInputActive ? event => skel.onKey(event, (readFeature, close) => workspaceModeExit.switchWhenReady(close, { readFeature }), keymapPreferences.preferences) : undefined,
    hasSkeletonTypedLength: sketch3dInputActive ? skel.hasTypedLength : undefined,
    quickDrawKey: canStartQuickDraw ? event => {
      const tool = mapKeyToQuickDrawTool(event.code, event.key);
      if (!tool) return false;
      event.preventDefault();
      return startQuickDrawOnFace(tool);
    } : undefined,
    quickDraw: quickDrawSession ? {
      active: true,
      hasClosedProfile: quickDrawHasClosedProfile,
      cancel: cancelQuickDraw,
      commitDefaultSolid: () => commitQuickDrawSolid({
        kind: 'extrude',
        op: sketchNowRef.current?.base ? 'join' : 'new',
        height: quickDrawSession.heightMm,
      }),
    } : undefined,
    placeOnFaceKey: event => placeOnFaceKeyRef.current?.(event) ?? false,
    hiddenUnderCursor: {
      peek: on => viewActionsRef.current.peekFromKeyboard(on),
      restore: () => viewActionsRef.current.restoreHiddenUnderCursor(),
    },
    assemblySteps: {
      ...stepKeyboardActions,
      active: stepKeyboardActions.active && !cageEd.session && !skel.session && !skel.tool,
    },
    printFace: () => { void applyPrintFaceSelection(); },
    measurement: {
      active: !!measure, canFocus: !rendering && !drawing && !sketch && !active && !!(measure || pinnedFaces.pair),
      focus: () => { layout.setDockSheet(true); setMeasurementFocus(true); }, clear: () => setMeasure(null),
    },
    escape: {
      hasDirectCandidate: () => parameterEditNow.current?.kind === 'direct',
      discardDirectCandidate: () => discardDirectCandidateRef.current(),
      discardRoute: routePanelOpen && !active && !sketch && !assembly.draft && !measure && !cageEd.session && !skel.session ? () => discardRouteRef.current() : undefined,
      invalidateProjection: () => { projectionRequest.current++; },
      cancelAssembly: (
        assembly.draft
          ? assembly.cancel
          : cutDraft
            ? () => setCutDraft(null)
            : libraryOpen
              ? () => setLibraryOpen(false)
              : bomOpen
                ? () => setBomOpen(false)
                : stepsShown
                  ? () => stepsPanel.onClose()
                  : interference.result
                    ? interference.close
                    : previewMode === 'clearance'
                      ? () => choosePreview('none')
                      : undefined
      ),
      cancelSectionFacePick: repeat => sectionVertexActions.current.escape(repeat) || cancelSectionFacePick(repeat),
      cancelArmedCommand: () => {
        if (!notice?.inputPick) return false;
        armedPickNoticeRef.current = null;
        setToast(null);
        setPickFilter('all');
        return true;
      },
      dismissNotice: () => {
        if (!notice) return false;
        armedPickNoticeRef.current = null;
        setToast(null);
        setPickFilter('all');
        return true;
      },
    },
  });

  return {
    placeOnFaceKeyRef, attachChatAttachments, activeMeasurementAttachmentRef, viewActionsRef, setChatAttachments, applyHudRef, applyPrintFace, applyPrintFaceSelection, resetBodyPrintFace, printFaceControls, printPlacement, printPrinterControls, chatAttachments, chatComposerFocusToken, attachSelectionToAi, removeChatAttachmentById, clearAllChatAttachments, spatialPinPrompt, finishAndExtrudeRef,
  };
}

export type StudioPrintAndKeyboard = ReturnType<typeof useStudioPrintAndKeyboard>;
