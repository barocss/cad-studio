import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { shouldAllowOpenSketchForCommand } from '../../../sketch/openPathSweepBridge';
import { commands, type Command } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { SketchState, SketchTool } from '@barocss/cad-model/sketch';
import { useReferenceCanvases } from '../../../state/useReferenceCanvases';
import { sanitizeSelectionForBodies } from '../../tabSwitchSafety';
import { modelWheelZoomAvailable, useWheelZoomPreference } from '../../../viewport/wheelZoomPreference';
import { useNavigationPreferences } from '../../../viewport/navigationPreferences';
import { useMouseGesturePreferences, type GestureActionId } from '../../../viewport/mouseGestureRing';
import type { PreferencesDialogTab } from '../../../ui/NavigationPreferencesDialog';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { localizedCommandTooltipLabel } from '../../../ui/commandI18n';
import { analyzeQuickDrawRegions, buildAtomicQuickDrawSolidDoc, canQuickDrawOnSelection, launchModelessQuickDraw, promoteQuickDrawToFullSketch, type QuickDrawSolidAction, type QuickDrawTool } from '../../../sketch/modelessQuickDraw';
import { filletLaunchAvailability, filletType } from '../../filletFamily';
import { isTrackableSketchTool, useRepeatShortcutPreference, type RepeatableTarget } from '../../repeatCommand';
import { useKeymapPreferences } from '../../commands/useKeymapPreferences';
import { TOOLS, switchTool } from '../../sketchControls';
import { studioCommandAvailability } from '../../starterCatalogs';
import { PALETTE_EXTRA } from '../../studioConstants';
import { createTransientPreviewGate } from '../../transientPreviewGate';
import { useQuickMeasurementPreference } from '../../quickMeasurementPreference';
import { useStudioSketchSession } from '../useStudioSketchSession';
import type { StudioSessionOptions, StudioLateBridgeRef } from './studioSessionTypes';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';

export interface StudioSketchAndGesturesParams {
  readonly options?: StudioSessionOptions;
  readonly core: StudioCoreBootstrap;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly lateRefs: StudioLateBridgeRef;
}

/**
 * Navigation/gesture/keymap preferences, space-pan, 2D sketch session, modeless QuickDraw, repeat-last-command, gesture ring dispatch, and reference canvases.
 */
export function useStudioSketchAndGestures({ options, core, evalAndCommits, tnpAndCommands, lateRefs }: StudioSketchAndGesturesParams) {
  const {
    rendering, autoLookAtSketchRef, sketch, doc, docNow, busy, bodies, selection, marker, setSketch, sketchGeneration, acceptanceScope, constraintInspection, referenceProblems, engine, revision, viewport, canChangeDocument, setSelection, setEditNode, setActive, setPreviewBodies, setToast, pendingAfterSketchCommandRef, setPendingSketchLaunch, sketchNowRef, workspace, active, drawing, bodiesRef, commitRef,
  } = core;
  const {
    printing, printEnabled, camEnabled, evaluated, fresh, commit, commitDirect, section, ctx, modelUnavailable,
  } = evalAndCommits;
  const {
    discardFeatureDraft, setLastSketchAction, repeatFeedbackTimerRef, setRepeatFeedback, lastSketchAction, lastModelCommand, start, repeatLastCommandRef,
  } = tnpAndCommands;

  const wheelZoom = useWheelZoomPreference();
  const modelWheelZoom = modelWheelZoomAvailable(rendering, !!printing, printEnabled, camEnabled) ? wheelZoom : undefined;
  const navigationPreferences = useNavigationPreferences();
  autoLookAtSketchRef.current = navigationPreferences.preferences.autoLookAtSketch;
  const mouseGesturePreferences = useMouseGesturePreferences();
  const repeatShortcutPref = useRepeatShortcutPreference();
  const keymapPreferences = useKeymapPreferences();
  const [navPrefsOpen, setNavPrefsOpen] = useState(false);
  const [navPrefsTab, setNavPrefsTab] = useState<PreferencesDialogTab>('navigation');
  const openPreferencesDialog = useCallback((tab: PreferencesDialogTab = 'navigation') => {
    setNavPrefsTab(tab);
    setNavPrefsOpen(true);
  }, []);
  const [spacePanActive, setSpacePanActive] = useState(false);
  const spaceHeldRef = useRef(false);
  const spaceUsedRef = useRef(false);
  const spaceDownAtRef = useRef(0);
  useEffect(() => {
    if (!navigationPreferences.preferences.spaceToPan || navPrefsOpen) {
      spaceHeldRef.current = false;
      spaceUsedRef.current = false;
      setSpacePanActive(false);
    }
  }, [navigationPreferences.preferences.spaceToPan, navPrefsOpen]);
  const quickMeasurement = useQuickMeasurementPreference();
  const [pendingAutoPathEditTarget, setPendingAutoPathEditTarget] = useState<number | null>(null);
  const consumeAutoPathEditTarget = useCallback(() => setPendingAutoPathEditTarget(null), []);
  const [embeddedSweepSession, setEmbeddedSweepSession] = useState<
    | { readonly kind: 'create'; readonly defaultProfileKind: 'circle' | 'rectangle'; readonly existingProfileSketchIndex?: number }
    | { readonly kind: 'edit'; readonly sweepIndex: number }
    | null
  >(null);
  const embeddedSweepSessionRef = useRef(embeddedSweepSession);
  embeddedSweepSessionRef.current = embeddedSweepSession;
  const finishEmbeddedSweepRef = useRef<((activeSketch: SketchState) => boolean) | null>(null);
  useEffect(() => {
    if (!sketch) setEmbeddedSweepSession(null);
  }, [sketch]);
  const sketchSession = useStudioSketchSession({
    doc, docNow, evaluated, fresh, busy, bodies, selection, marker,
    sketch, setSketch, sketchGeneration, acceptanceScope, constraintInspection, referenceProblems,
    engine, nextRevision: () => revision.current++, viewport,
    autoLookAtSketch: navigationPreferences.preferences.autoLookAtSketch,
    canChangeDocument, commit, commitDirect, setSelection, setEditNode, setActive, setPreviewBodies, setToast,
    onAutoEnterPathEdit: setPendingAutoPathEditTarget,
    onActivateShapeIndex: options?.onActivateSketchShapeIndex,
    selectedShapeIndices: options?.selectedSketchShapeIndices,
    onClearSelectedShapes: options?.onClearSelectedSketchShapes,
    onFinishEmbeddedSweep: activeSketch => finishEmbeddedSweepRef.current?.(activeSketch) ?? false,
    transformFinishOptions: options => {
      if (options?.onFinished) {
        pendingAfterSketchCommandRef.current = null;
        return options;
      }
      const resumeCmd = pendingAfterSketchCommandRef.current;
      if (!resumeCmd) return options;
      return {
        ...options,
        ...(options?.allowOpen === undefined ? { allowOpen: shouldAllowOpenSketchForCommand(resumeCmd.id) } : {}),
        onFinished: outcome => {
          pendingAfterSketchCommandRef.current = null;
          if (!outcome.empty) {
            setPendingSketchLaunch({
              cmd: resumeCmd,
              empty: false,
              expectedDoc: outcome.nextDoc,
              sketchIndex: outcome.sketchIndex,
            });
          }
        },
      };
    },
  });
  const lookAtSketchPlane = useCallback(() => {
    if (!sketchNowRef.current) return;
    sketchSession.sketchActions.fitActiveSketch();
  }, [sketchSession.sketchActions]);

  // Wave 4 S3 (#186): Modeless On-Plane Ephemeral Sketch state + live 3D extrusion preview + 1-step Undo commit
  const [quickDrawSession, setQuickDrawSession] = useState<{
    readonly faceLabel: string;
    readonly heightMm: number;
  } | null>(null);
  useEffect(() => {
    if (!sketch && quickDrawSession) {
      setQuickDrawSession(null);
      setPreviewBodies(null);
    }
  }, [sketch, quickDrawSession]);
  const quickDrawRegionSummary = useMemo(
    () => (quickDrawSession && sketch ? analyzeQuickDrawRegions(sketch) : null),
    [quickDrawSession, sketch],
  );
  const quickDrawHasClosedProfile = Boolean(quickDrawRegionSummary?.hasClosedProfile);
  const canStartQuickDraw = useMemo(
    () => workspace === 'Design' && !sketch && !active && !rendering && !drawing && !section && fresh && !busy && canQuickDrawOnSelection(ctx),
    [workspace, sketch, active, rendering, drawing, section, fresh, busy, ctx],
  );
  const previewGateRef = useRef<ReturnType<typeof createTransientPreviewGate> | null>(null);
  if (!previewGateRef.current) {
    previewGateRef.current = createTransientPreviewGate();
  }

  const clearPreviewBodies = useCallback(() => {
    previewGateRef.current?.invalidate();
    setPreviewBodies(null);
  }, [setPreviewBodies]);

  const previewTransientDoc = useCallback((nextDoc: StudioDoc) => {
    const gate = previewGateRef.current;
    if (!gate) return;
    const seq = gate.nextSeq();
    const rev = revision.current++;
    void engine.preview(nextDoc, rev).then(reply => {
      if (!gate.isCurrent(seq) || !reply?.ok) return;
      setPreviewBodies(reply.bodies);
    }).catch(() => {});
  }, [engine, setPreviewBodies]);

  const quickDrawPreviewActiveRef = useRef(false);

  const startQuickDrawOnFace = useCallback((tool: QuickDrawTool = 'rectangle'): boolean => {
    if (!canStartQuickDraw) return false;
    const launched = launchModelessQuickDraw(docNow.current, ctx, tool);
    if (!launched.ok) {
      setToast({
        title: studioT(loadStudioLocale(), 'quickDraw.unavailableTitle'),
        hint: launched.reason,
        detail: '',
      });
      return false;
    }
    discardFeatureDraft();
    setEditNode(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    // Deliberately keep 3D perspective camera (no forced frameSketch); user can press N to snap normal-to-plane.
    setSketch(launched.sketch);
    setQuickDrawSession({ faceLabel: launched.faceLabel, heightMm: 10 });
    return true;
  }, [canStartQuickDraw, clearPreviewBodies, ctx, discardFeatureDraft, setEditNode, setSketch, setToast]);

  // Live 3D translucent extrusion preview while a closed profile is ready in Modeless Quick Draw (#275)
  useEffect(() => {
    if (!quickDrawSession || !sketch || !quickDrawHasClosedProfile) {
      if (quickDrawPreviewActiveRef.current) {
        quickDrawPreviewActiveRef.current = false;
        clearPreviewBodies();
      }
      return;
    }
    let cancelled = false;
    const built = buildAtomicQuickDrawSolidDoc(docNow.current, bodiesRef.current, sketch, {
      kind: 'extrude',
      op: sketch.base ? 'join' : 'new',
      height: quickDrawSession.heightMm,
    });
    if (!built.ok) {
      if (quickDrawPreviewActiveRef.current) {
        quickDrawPreviewActiveRef.current = false;
        clearPreviewBodies();
      }
      return;
    }
    const gate = previewGateRef.current;
    if (!gate) return;
    quickDrawPreviewActiveRef.current = true;
    const seq = gate.nextSeq();
    const rev = revision.current++;
    void engine.preview(built.doc, rev).then(reply => {
      if (cancelled || !gate.isCurrent(seq) || !reply?.ok) return;
      setPreviewBodies(reply.bodies);
    }).catch(() => {});
    return () => {
      cancelled = true;
      gate.invalidate();
    };
  }, [quickDrawSession, sketch, quickDrawHasClosedProfile, engine, clearPreviewBodies]);

  const commitQuickDrawSolid = useCallback((action: QuickDrawSolidAction): boolean => {
    const activeSketch = sketchNowRef.current;
    if (!activeSketch || !canChangeDocument()) return false;
    const built = buildAtomicQuickDrawSolidDoc(docNow.current, bodiesRef.current, activeSketch, action);
    if (!built.ok) {
      setToast({
        title: studioT(loadStudioLocale(), 'quickDraw.solidFailedTitle'),
        hint: built.error,
        detail: '',
      });
      return false;
    }
    commitRef.current(built.doc);
    setSketch(null);
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    return true;
  }, [canChangeDocument, clearPreviewBodies, setSelection, setSketch, setToast]);

  const launchQuickDrawDragHandle = useCallback(() => {
    const extrudeCmd = commands.find(cmd => cmd.id === 'extrude');
    if (!extrudeCmd) return;
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    sketchSession.sketchActions.finishSketch({
      onFinished: outcome => {
        if (!outcome.empty && outcome.sketchIndex !== undefined) {
          setPendingSketchLaunch({
            cmd: extrudeCmd,
            empty: false,
            expectedDoc: outcome.nextDoc,
            sketchIndex: outcome.sketchIndex,
          });
        }
      },
    });
  }, [clearPreviewBodies, sketchSession.sketchActions]);

  const promoteQuickDrawToFull2D = useCallback(() => {
    const activeSketch = sketchNowRef.current;
    if (!activeSketch) return;
    const promoted = promoteQuickDrawToFullSketch(activeSketch);
    setSketch(promoted.sketch);
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
    lookAtSketchPlane();
    const locale = loadStudioLocale();
    setToast({
      title: studioT(locale, 'quickDraw.promotedToastTitle'),
      hint: studioT(locale, 'quickDraw.promotedToastHint', { count: String(promoted.shapeCount) }),
      detail: '',
    });
  }, [clearPreviewBodies, lookAtSketchPlane, setSketch, setToast]);

  const cancelQuickDraw = useCallback(() => {
    pendingAfterSketchCommandRef.current = null;
    setSketch(null);
    setQuickDrawSession(null);
    quickDrawPreviewActiveRef.current = false;
    clearPreviewBodies();
  }, [clearPreviewBodies, setSketch]);

  const selectSketchTool = useCallback((tool: SketchTool) => {
    setSketch(s => (s ? switchTool(s, tool) : s));
    if (isTrackableSketchTool(tool)) {
      const meta = TOOLS.find(item => item.tool === tool);
      if (meta) {
        setLastSketchAction({
          kind: 'sketch-tool',
          tool,
          label: meta.label,
          icon: meta.icon,
        });
      }
    }
  }, [setSketch]);

  const toggleSketchConstruction = useCallback(() => {
    setSketch(s => (s ? { ...s, construct: !s.construct } : s));
    setLastSketchAction({
      kind: 'sketch-construct',
      label: 'Construction',
      icon: 'cad-sk-construction',
    });
  }, [setSketch]);

  const findStudioCommandById = useCallback((id: string): Command | undefined => (
    commands.find(candidate => candidate.id === id)
    ?? PALETTE_EXTRA.find(candidate => candidate.id === id)
  ), []);

  const showRepeatFeedback = useCallback((label: string, empty = false) => {
    if (repeatFeedbackTimerRef.current) clearTimeout(repeatFeedbackTimerRef.current);
    setRepeatFeedback({ id: Date.now(), label, shortcut: repeatShortcutPref.shortcut, empty });
    repeatFeedbackTimerRef.current = setTimeout(() => {
      setRepeatFeedback(null);
      repeatFeedbackTimerRef.current = null;
    }, 1800);
  }, [repeatShortcutPref.shortcut]);

  const repeatLastCommand = useCallback((): boolean => {
    const locale = loadStudioLocale();
    const tr = (k: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT(locale, k, vars);
    if (sketch) {
      if (!lastSketchAction) {
        showRepeatFeedback(tr('statusBar.repeatNoSketchCmd'), true);
        return false;
      }
      if (lastSketchAction.kind === 'sketch-tool') {
        selectSketchTool(lastSketchAction.tool);
        const toolKey = `ribbon.sketchTool.${lastSketchAction.tool === 'equation-curve' ? 'equationCurve' : lastSketchAction.tool}` as Parameters<typeof studioT>[1];
        const localizedTool = studioT(locale, toolKey);
        showRepeatFeedback(localizedTool && localizedTool !== toolKey ? localizedTool : lastSketchAction.label);
        return true;
      }
      toggleSketchConstruction();
      showRepeatFeedback(tr('ribbon.sketchTool.const'));
      return true;
    }
    if (!lastModelCommand) {
      showRepeatFeedback(tr('statusBar.repeatNoCmd'), true);
      return false;
    }
    const cmd = findStudioCommandById(lastModelCommand.commandId);
    if (!cmd) {
      showRepeatFeedback(tr('statusBar.repeatUnavailable'), true);
      return false;
    }
    const launched = start(cmd);
    if (launched) showRepeatFeedback(localizedCommandTooltipLabel(cmd, tr));
    return launched;
  }, [sketch, lastSketchAction, lastModelCommand, selectSketchTool, toggleSketchConstruction, findStudioCommandById, start, showRepeatFeedback]);
  repeatLastCommandRef.current = repeatLastCommand;

  const lastRepeatableTarget: RepeatableTarget | null = sketch ? lastSketchAction : lastModelCommand;

  const invokeGestureCommand = useCallback((actionId: GestureActionId) => {
    switch (actionId) {
      case 'repeat-last-command':
        repeatLastCommand();
        return;
      case 'view-fit':
        viewport.current?.fit();
        return;
      case 'view-iso':
        viewport.current?.setView('iso');
        return;
      case 'view-top':
        viewport.current?.setView('top');
        return;
      case 'view-front':
        viewport.current?.setView('front');
        return;
      case 'view-right':
        viewport.current?.setView('right');
        return;
      case 'sketch-fit':
        sketchSession.sketchActions.fitActiveSketch();
        return;
      case 'sketch-finish':
        sketchSession.finishSketch();
        return;
      case 'sketch-construction':
        toggleSketchConstruction();
        return;
      case 'sketch-line':
        selectSketchTool('polygon');
        return;
      case 'sketch-rectangle':
        selectSketchTool('rectangle');
        return;
      case 'sketch-circle':
        selectSketchTool('circle');
        return;
      case 'sketch-arc':
        selectSketchTool('arc');
        return;
      case 'sketch-carc':
        selectSketchTool('carc');
        return;
      case 'sketch-slot':
        selectSketchTool('slot');
        return;
      case 'sketch-ellipse':
        selectSketchTool('ellipse');
        return;
      case 'sketch-spline':
        selectSketchTool('spline');
        return;
      case 'sketch-bezier':
        selectSketchTool('bezier');
        return;
      case 'sketch-dimension':
        selectSketchTool('dimension');
        return;
      case 'sketch-trim':
        selectSketchTool('trim');
        return;
      case 'sketch-extend':
        selectSketchTool('extend');
        return;
      case 'sketch-split':
        selectSketchTool('split');
        return;
      case 'sketch-select':
        selectSketchTool('select');
        return;
      default: {
        const cmd = findStudioCommandById(actionId);
        if (cmd) start(cmd);
      }
    }
  }, [repeatLastCommand, viewport, sketchSession, toggleSketchConstruction, selectSketchTool, findStudioCommandById, start]);

  const gestureSlotAvailability = useCallback((actionId: GestureActionId): { ok: boolean; reason?: string } => {
    if (actionId === 'repeat-last-command') {
      return lastRepeatableTarget ? { ok: true } : { ok: false, reason: 'No previous command' };
    }
    if (
      actionId.startsWith('view-')
      || actionId.startsWith('sketch-')
    ) {
      return { ok: true };
    }
    if (sketch && actionId === 'extrude') return { ok: true };
    const cmd = findStudioCommandById(actionId);
    if (!cmd) return { ok: true };
    if (modelUnavailable) return { ok: false, reason: 'Model unavailable' };
    const family = filletType(cmd.id);
    return family ? filletLaunchAvailability(ctx, family) : studioCommandAvailability(cmd, ctx);
  }, [lastRepeatableTarget, findStudioCommandById, modelUnavailable, ctx, sketch]);

  const referenceCanvases = useReferenceCanvases({
    doc,
    docNow,
    bodies,
    selection,
    sketch,
    setSketch,
    recordSketchDraft: sketchSession.recordSketchDraft,
    openExistingSketch: sketchSession.sketchActions.editSketch,
    canChangeDocument,
    commit,
    setSelection,
    setEditNode,
    setToast,
    dismissQuickstart: () => lateRefs.current.setQuickstartDismissed(true),
    onCalibrated: bounds => {
      window.requestAnimationFrame(() => viewport.current?.fit(bounds));
    },
  });

  return {
    navigationPreferences, sketchSession, navPrefsOpen, spaceHeldRef, spaceUsedRef, spaceDownAtRef, setSpacePanActive, keymapPreferences, repeatShortcutPref, repeatLastCommand, selectSketchTool, toggleSketchConstruction, lookAtSketchPlane, canStartQuickDraw, startQuickDrawOnFace, quickDrawSession, quickDrawHasClosedProfile, cancelQuickDraw, commitQuickDrawSolid, setEmbeddedSweepSession, setPendingAutoPathEditTarget, embeddedSweepSessionRef, finishEmbeddedSweepRef, referenceCanvases, clearPreviewBodies, previewTransientDoc, quickDrawRegionSummary, setQuickDrawSession, promoteQuickDrawToFull2D, launchQuickDrawDragHandle, modelWheelZoom, quickMeasurement, mouseGesturePreferences, setNavPrefsOpen, navPrefsTab, setNavPrefsTab, openPreferencesDialog, spacePanActive, lastRepeatableTarget, invokeGestureCommand, gestureSlotAvailability, embeddedSweepSession, pendingAutoPathEditTarget, consumeAutoPathEditTarget,
  };
}

export type StudioSketchAndGestures = ReturnType<typeof useStudioSketchAndGestures>;
