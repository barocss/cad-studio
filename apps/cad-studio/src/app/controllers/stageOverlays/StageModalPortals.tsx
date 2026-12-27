import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { commands, lookOf, withLook } from '@barocss/cad-model/app';
import { readDrawing } from '@barocss/cad-model/drawing';
import { switchTool } from '../../sketchControls';
import { describeActiveGestureTrigger } from '../../../viewport/mouseGestureRing';
import { createRepeatLastCommandEntry } from '../../repeatCommand';
import {
  createSketchModePaletteCommands,
  parametricProfileKindForCommandId,
  SKETCH_EQUATION_CURVE_COMMAND_ID,
  SKETCH_OFFSET_COMMAND_ID,
  SKETCH_OPEN_MODIFY_PILL_EVENT,
  SKETCH_OPEN_PARAMETRIC_PROFILE_EVENT,
  SKETCH_PATTERN_2D_COMMAND_ID,
  SKETCH_TRIM_COMMAND_ID,
} from '../../sketchPaletteCommands';
import {
  createFluentSelectorPaletteCommands,
  createSelectionFilterPaletteCommands,
  isFluentSelectorCommandId,
  resolveFluentTopologySelection,
  selectionFilterForCommandId,
} from '../../fluentTopologySelectors';
import {
  ADD_ASSEMBLY_MATE_COMMAND,
  DERIVED_PART_COMMAND,
  emptySel,
  FRAME_CUT_LIST_COMMAND,
  OPEN_VERIFICATION_LABS_COMMAND,
  PALETTE_EXTRA,
  TOGGLE_DOC_UNITS_COMMAND,
  TOGGLE_SECTION_VIEW_COMMAND,
} from '../../studioConstants';
import { middlePlane } from '../../../viewport/sectionView';
import { resolveSKeyContextMode, shouldToggleSKeyShortcutBar, type SKeyActionItem } from '../../sKeyShortcutBar';
import {
  createDisplayState,
  createNamedSelectionSet,
  deleteDisplayState,
  deleteNamedSelectionSet,
  loadDisplayStates,
  loadSelectionSets,
  saveDisplayStates,
  saveSelectionSets,
  type DisplayStatePreset,
  type DisplayStateRenderMode,
  type NamedSelectionSet,
} from '../../selectionSetsAndDisplayStates';
import {
  evaluateGuidedTutorialProgress,
  type GuidedTutorialStepId,
} from '../../guidedTutorial';
import { t as studioT, type StudioLocale } from '../../../i18n/studioI18n';
import type { DisplayMode } from '../../../viewport/viewportSceneShared';
import type { StudioSessionController } from '../useStudioSessionController';
import { SilentLazyBoundary, lazyNamed } from '../../resilientLazy';
import { Button } from '@/components/ui/button';
import { ShortcutHelp } from '../../../ui/ShortcutHelp';

import { CutListModal } from '../../../ui/CutListDialog';
const loadFlatPatternDialog = () => import('../../../ui/FlatPatternDialog');
const FlatPatternDialog = lazyNamed(loadFlatPatternDialog, 'FlatPatternDialog');
export const loadMeshFileDialogs = () => import('../../../files/MeshFileDialogs');
const MeshFileDialogs = lazyNamed(loadMeshFileDialogs, 'MeshFileDialogs');
const DxfImportDialog = lazyNamed(() => import('../../../files/DxfImportDialog'), 'DxfImportDialog');
const ModelExportDialogs = lazyNamed(() => import('../../../files/ModelExportDialogs'), 'ModelExportDialogs');
const NavigationPreferencesDialog = lazyNamed(() => import('../../../ui/NavigationPreferencesDialog'), 'NavigationPreferencesDialog');
export const loadPalette = () => import('../../../ui/Palette');
const Palette = lazyNamed(loadPalette, 'Palette');
const SKeyShortcutBar = lazyNamed(() => import('../../../ui/SKeyShortcutBar'), 'SKeyShortcutBar');
const GuidedTutorialOverlay = lazyNamed(() => import('../../../ui/GuidedTutorialOverlay'), 'GuidedTutorialOverlay');

export interface StageModalPortalsProps {
  readonly c: StudioSessionController & { hudInInspector?: boolean };
  readonly activeDocName?: string;
  readonly studioLocale: StudioLocale;
  readonly guidedTutorialOpen: boolean;
  readonly onOpenGuidedTutorial: () => void;
  readonly onDismissGuidedTutorial: (remember: boolean) => void;
  readonly onOpenAgentMcpSetup?: () => void;
  readonly onOpenVerificationLabs?: () => void;
}

export function StageModalPortals({
  c,
  activeDocName,
  studioLocale,
  guidedTutorialOpen,
  onOpenGuidedTutorial,
  onDismissGuidedTutorial,
  onOpenAgentMcpSetup,
  onOpenVerificationLabs,
}: StageModalPortalsProps) {
  const {
    doc, bodies, fresh, busy, workerFailure,
    fileName, variants, drawing, rendering, sketch, setSketch,
    selection, setSelection, instanceSel, setInstanceSel, setToast, commit,
    viewDisplay, clearAnalysisOverlayForDisplayMode,
    isolatedBodyKeys, setIsolatedBodyKeys, toggleIsolateSelection,
    modelWheelZoom, sketchSession,
    section, setSection, sectionBox, setSectionFacePick,
    setPickFilter, robotMotion,
    palette, setPalette, ctx, start, help, setHelp,
    navigationPreferences, mouseGesturePreferences, repeatShortcutPref, keymapPreferences,
    navPrefsOpen, setNavPrefsOpen, navPrefsTab, openPreferencesDialog,
    lastRepeatableTarget,
    cutListView, setCutListView, material, flatPattern, meshImport, modelExports,
    meshAsk, repairAsk, dxfAsk, setDxfAsk, confirmDxfImport, stlAsk,
    workspace, activeDomainPacks, activateDomainPack,
  } = c;

  const [sKeyBarOpen, setSKeyBarOpen] = useState(false);
  const [sKeyCursor, setSKeyCursor] = useState({ x: 360, y: 240 });
  const pointerPosRef = useRef({ x: 360, y: 240 });
  const docStorageKey = fileName || 'untitled';
  const [selectionSets, setSelectionSets] = useState<NamedSelectionSet[]>(() => loadSelectionSets(docStorageKey));
  const [displayStates, setDisplayStates] = useState<DisplayStatePreset[]>(() => loadDisplayStates(docStorageKey));
  const [activeDisplayStateId, setActiveDisplayStateId] = useState<string | null>(null);

  useEffect(() => {
    setSelectionSets(loadSelectionSets(docStorageKey));
    setDisplayStates(loadDisplayStates(docStorageKey));
    setActiveDisplayStateId(null);
  }, [docStorageKey]);

  // Idle-preload Palette so clicking top `명령 검색... Ctrl K` or pressing Ctrl+K opens instantaneously
  // with zero cold/stale chunk risk (#2001).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const trigger = () => { void loadPalette().catch(() => {}); };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(trigger, { timeout: 1500 });
      return () => { win.cancelIdleCallback?.(idleId); };
    }
    const timerId = window.setTimeout(trigger, 300);
    return () => { window.clearTimeout(timerId); };
  }, []);

  // Idle-preload MeshFileDialogs whenever the Mesh domain pack is active or document contains a mesh node
  // so Ribbon `복구` (`mesh-repair`) never encounters a cold or stale chunk (#1964).
  const hasMeshInDoc = useMemo(() => doc.nodes.some(n => n.kind === 'mesh'), [doc.nodes]);
  useEffect(() => {
    if (!activeDomainPacks.has('mesh') && !hasMeshInDoc) return;
    void loadMeshFileDialogs().catch(() => {});
  }, [activeDomainPacks, hasMeshInDoc]);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      pointerPosRef.current = { x: event.clientX, y: event.clientY };
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!shouldToggleSKeyShortcutBar(event, { help, palette, drawing, rendering })) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setSKeyCursor({ ...pointerPosRef.current });
      setSKeyBarOpen((open) => !open);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [drawing, help, palette, rendering]);

  const sKeyContextMode = useMemo(
    () => resolveSKeyContextMode({
      sketching: Boolean(sketch),
      faceCount: selection.faces.length,
      edgeCount: selection.edges.length,
      bodyCount: selection.bodies.length,
      instanceCount: instanceSel.length,
    }),
    [instanceSel.length, selection.bodies.length, selection.edges.length, selection.faces.length, sketch],
  );

  const hasAnySelection = selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0 || instanceSel.length > 0;

  const handleRunSKeyAction = useCallback((action: SKeyActionItem) => {
    if (action.sketchTool && sketch) {
      setSketch((current) => (current ? switchTool(current, action.sketchTool!) : current));
      return;
    }
    if (action.commandId === 'finish-sketch' && sketch) {
      sketchSession.finishSketch();
      return;
    }
    if ((action.commandId === 'sketch-offset' || action.commandId === 'sketch-mirror') && sketch && typeof window !== 'undefined') {
      const key = action.commandId === 'sketch-offset' ? 'o' : 'm';
      const code = action.commandId === 'sketch-offset' ? 'KeyO' : 'KeyM';
      window.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
      return;
    }
    if (action.commandId === 'isolate') {
      toggleIsolateSelection();
      return;
    }
    if (action.commandId === 'section') {
      if (section) {
        setSectionFacePick(null);
        setSection(null);
      } else {
        const plane = middlePlane('y', sectionBox);
        if (plane) {
          setSelection(emptySel);
          setSectionFacePick(null);
          setSection({ mode: 'plane', planes: [plane] });
        }
      }
      return;
    }
    if (action.commandId === 'mate') {
      c.setWorkspace('Assemble');
      if ((doc.instances?.length ?? 0) > 0) {
        c.assembly.start();
      } else {
        c.activateDomainPack('robotics');
      }
      return;
    }
    if (action.commandId === 'explode') {
      const currentFactor = robotMotion.explodeStore.get();
      robotMotion.explodeStore.set(currentFactor > 0.01 ? 0 : 0.45);
      return;
    }
    if (action.commandId === 'interference') {
      const cmd = commands.find((item) => item.id === 'interference');
      if (cmd) {
        start(cmd);
      } else {
        c.interference.checkSelection();
      }
      return;
    }
    if (action.commandId) {
      const cmd = commands.find((item) => item.id === action.commandId);
      if (cmd) start(cmd);
    }
  }, [c, doc.instances?.length, robotMotion.explodeStore, section, sectionBox, setSection, setSectionFacePick, setSelection, setSketch, sketch, sketchSession, start, toggleIsolateSelection]);

  const handleSaveSelectionSet = useCallback((name: string) => {
    const nextSet = createNamedSelectionSet(name, {
      faces: selection.faces.map((f) => ({ body: f.body, face: f.face })),
      edges: selection.edges.map((e) => ({ body: e.body, edge: e.edge })),
      bodies: [...selection.bodies],
      instances: [...instanceSel],
    });
    setSelectionSets((prev) => {
      const next = [nextSet, ...prev];
      saveSelectionSets(docStorageKey, next);
      return next;
    });
  }, [docStorageKey, instanceSel, selection.bodies, selection.edges, selection.faces]);

  const handleRecallSelectionSet = useCallback((set: NamedSelectionSet) => {
    setSelection({
      ...emptySel,
      faces: set.faces.map((f) => ({ body: f.body, face: f.face })) as typeof selection.faces,
      edges: set.edges.map((e) => ({ body: e.body, edge: e.edge })) as typeof selection.edges,
      bodies: [...set.bodies],
    });
    setInstanceSel([...set.instances]);
  }, [setInstanceSel, setSelection]);

  const handleDeleteSelectionSet = useCallback((id: string) => {
    setSelectionSets((prev) => {
      const next = deleteNamedSelectionSet(prev, id);
      saveSelectionSets(docStorageKey, next);
      return next;
    });
  }, [docStorageKey]);

  const handleSaveDisplayState = useCallback((name: string, renderMode: DisplayStateRenderMode) => {
    const overrides = bodies.map((b) => {
      const look = lookOf(doc, b);
      return {
        bodyKey: b.key,
        hidden: look.hidden || undefined,
        ghost: look.ghost || undefined,
        color: typeof look.color === 'string' ? look.color : undefined,
      };
    }).filter((ov) => ov.hidden || ov.ghost || ov.color);
    const nextState = createDisplayState({
      name,
      renderMode,
      showEdges: renderMode !== 'shaded',
      isolatedBodyKeys: isolatedBodyKeys ?? [],
      bodyOverrides: overrides,
    });
    setDisplayStates((prev) => {
      const next = [nextState, ...prev];
      saveDisplayStates(docStorageKey, next);
      return next;
    });
    setActiveDisplayStateId(nextState.id);
  }, [bodies, doc, docStorageKey, isolatedBodyKeys]);

  const handleApplyDisplayState = useCallback((state: DisplayStatePreset) => {
    const modeMap: Record<DisplayStateRenderMode, DisplayMode> = {
      shaded: 'matcap-clay',
      'shaded-edges': 'shaded-with-edges',
      wireframe: 'wireframe',
      'hidden-removed': 'hidden-lines-removed',
      xray: 'x-ray',
    };
    if (viewDisplay.controls.onlyAnalysisOverlayBlocked) {
      clearAnalysisOverlayForDisplayMode();
    }
    viewDisplay.controls.setDisplayMode(modeMap[state.renderMode]);
    const overrideMap = new Map(state.bodyOverrides.map((ov) => [ov.bodyKey, ov]));
    const nextDoc = bodies.reduce((acc, b) => {
      const ov = overrideMap.get(b.key);
      const ghost = state.renderMode === 'xray' ? true : Boolean(ov?.ghost);
      return withLook(acc, b, {
        hidden: Boolean(ov?.hidden),
        ghost,
        ...(ov?.color ? { color: ov.color } : {}),
      });
    }, doc);
    commit(nextDoc);
    setIsolatedBodyKeys([...state.isolatedBodyKeys]);
    setActiveDisplayStateId(state.id);
  }, [bodies, clearAnalysisOverlayForDisplayMode, commit, doc, setIsolatedBodyKeys, viewDisplay]);

  const handleDeleteDisplayState = useCallback((id: string) => {
    setDisplayStates((prev) => {
      const next = deleteDisplayState(prev, id);
      saveDisplayStates(docStorageKey, next);
      return next;
    });
    setActiveDisplayStateId((cur) => (cur === id ? null : cur));
  }, [docStorageKey]);

  const [selectedTutorialStep, setSelectedTutorialStep] = useState<GuidedTutorialStepId | null>(null);
  const [manualTutorialSteps, setManualTutorialSteps] = useState<ReadonlySet<GuidedTutorialStepId>>(() => new Set());
  const [tutorialExportCount, setTutorialExportCount] = useState(0);

  const toggleManualTutorialStep = useCallback((stepId: GuidedTutorialStepId) => {
    setManualTutorialSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  }, []);

  const resetGuidedTutorial = useCallback(() => {
    setManualTutorialSteps(new Set());
    setSelectedTutorialStep(null);
    setTutorialExportCount(0);
  }, []);

  const guidedTutorialProgress = useMemo(() => {
    const sketchRecord = sketch as unknown as { done?: unknown[]; shape?: unknown; constraints?: unknown[]; dimensions?: unknown[] } | null;
    const sketchEntityCount =
      (sketchRecord?.done?.length ?? 0) +
      (sketchRecord?.shape ? 1 : 0);
    const sketchConstraintCount =
      (sketchRecord?.constraints?.length ?? 0) +
      (sketchRecord?.dimensions?.length ?? 0);
    return evaluateGuidedTutorialProgress(
      {
        sketchEntityCount,
        sketchConstraintCount,
        sketchActive: Boolean(sketch),
        featureKinds: doc.nodes.map((node) => node.kind),
        exportCount: tutorialExportCount,
      },
      manualTutorialSteps,
      selectedTutorialStep,
    );
  }, [doc.nodes, manualTutorialSteps, selectedTutorialStep, sketch, tutorialExportCount]);

  const runGuidedTutorialStepAction = useCallback((stepId: GuidedTutorialStepId) => {
    if (stepId === 'sketch' || (stepId === 'constrain' && !sketch)) {
      const sketchCmd = commands.find((item) => item.id === 'sketch');
      if (sketchCmd) start(sketchCmd);
      return;
    }
    if (stepId === 'constrain') {
      return;
    }
    if (stepId === 'extrude' || stepId === 'fillet' || stepId === 'shell') {
      const cmd = commands.find((item) => item.id === stepId);
      if (cmd) start(cmd);
      return;
    }
    if (stepId === 'export') {
      if (bodies.length > 0) {
        setTutorialExportCount((count) => count + 1);
        void modelExports.exportSelectedBodiesStep(bodies.map((_, idx) => idx));
      } else {
        setPalette(true);
      }
    }
  }, [bodies, modelExports, setPalette, sketch, start]);

  const hasSheetFlatBody = bodies.some(b => Boolean(b.flat));
  useEffect(() => {
    if (!hasSheetFlatBody) return;
    void loadFlatPatternDialog().catch(() => {});
  }, [hasSheetFlatBody]);

  const paletteExtra = useMemo(
    () => [
      ...createSketchModePaletteCommands(studioLocale, Boolean(sketch)),
      ...PALETTE_EXTRA,
      ...createFluentSelectorPaletteCommands(),
      ...createSelectionFilterPaletteCommands(studioLocale),
      createRepeatLastCommandEntry(lastRepeatableTarget, repeatShortcutPref.shortcut),
    ],
    [lastRepeatableTarget, repeatShortcutPref.shortcut, sketch, studioLocale],
  );
  const gestureTriggerSummary = useMemo(
    () => describeActiveGestureTrigger(mouseGesturePreferences.preferences, navigationPreferences.preferences),
    [mouseGesturePreferences.preferences, navigationPreferences.preferences],
  );

  return (
    <>
      {palette && (
        <SilentLazyBoundary
          fallback={(
            <div className="toast card recovery" role="alert" data-palette-recovery-card="true">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="toast-title">{studioT(studioLocale, 'inspector.panelErrorTitle')}</div>
                <div className="toast-hint">{studioT(studioLocale, 'inspector.panelErrorDesc')}</div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => setPalette(false)}>
                {studioT(studioLocale, 'stepExport.close')}
              </Button>
            </div>
          )}
        >
        <Suspense
          fallback={(
            <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 pt-[18vh]" role="dialog" aria-label={studioT(studioLocale, 'palette.title')}>
              <div className="card palette px-4 py-3 text-xs text-muted-foreground">{studioT(studioLocale, 'palette.title')}…</div>
            </div>
          )}
        >
          <Palette
            ctx={ctx}
            execution={{ showingVariant: variants.showing, fresh, busy }}
            onRun={cmd => {
              if (cmd.id === SKETCH_PATTERN_2D_COMMAND_ID) {
                setPalette(false);
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent(SKETCH_OPEN_MODIFY_PILL_EVENT, { detail: 'pattern' }));
                }
                return;
              }
              if (cmd.id === SKETCH_OFFSET_COMMAND_ID) {
                setPalette(false);
                if (sketch && typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent(SKETCH_OPEN_MODIFY_PILL_EVENT, { detail: 'offset' }));
                }
                return;
              }
              if (cmd.id === SKETCH_EQUATION_CURVE_COMMAND_ID) {
                setPalette(false);
                if (sketch) c.selectSketchTool('equation-curve');
                return;
              }
              if (cmd.id === SKETCH_TRIM_COMMAND_ID) {
                setPalette(false);
                if (sketch) c.selectSketchTool('trim');
                return;
              }
              const parametricKind = parametricProfileKindForCommandId(cmd.id);
              if (parametricKind) {
                setPalette(false);
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent(SKETCH_OPEN_PARAMETRIC_PROFILE_EVENT, { detail: parametricKind }));
                }
                return;
              }
              if (cmd.id === DERIVED_PART_COMMAND.id) {
                setPalette(false);
                c.setLeftPanelTab('specs');
                if (typeof document !== 'undefined') {
                  window.requestAnimationFrame(() => {
                    const panel = document.querySelector<HTMLElement>('[data-cad-panel="derived-part"]');
                    if (panel) {
                      const toggle = panel.querySelector<HTMLButtonElement>('[data-cad-toggle="derived-part"][aria-expanded="false"]');
                      toggle?.click();
                      panel.scrollIntoView({ block: 'nearest' });
                    }
                  });
                }
                return;
              }
              if (cmd.id === OPEN_VERIFICATION_LABS_COMMAND.id) {
                setPalette(false);
                onOpenVerificationLabs?.();
                return;
              }
              if (cmd.id === FRAME_CUT_LIST_COMMAND.id) {
                setPalette(false);
                c.setEditNode(null);
                setCutListView(true);
                return;
              }
              if (cmd.id === TOGGLE_SECTION_VIEW_COMMAND.id) {
                setPalette(false);
                if (section) {
                  setSectionFacePick(null);
                  setSection(null);
                  return;
                }
                const plane = middlePlane('y', sectionBox);
                if (!plane) return;
                setSelection(emptySel);
                setSectionFacePick(null);
                setSection({ mode: 'plane', planes: [plane] });
                return;
              }
              if (cmd.id === TOGGLE_DOC_UNITS_COMMAND.id) {
                setPalette(false);
                const nextUnits = doc.drawing?.units === 'inch' ? 'mm' : 'inch';
                commit({ ...doc, drawing: { ...readDrawing(doc.drawing), units: nextUnits } }, true, false, true);
                setToast({
                  title: studioT(studioLocale, 'units.switchedTitle', { unit: nextUnits === 'inch' ? 'in' : 'mm' }),
                  hint: studioT(studioLocale, 'units.switchedHint'),
                  detail: '',
                });
                return;
              }
              if (cmd.id === ADD_ASSEMBLY_MATE_COMMAND.id) {
                setPalette(false);
                c.setWorkspace('Assemble');
                if ((doc.instances?.length ?? 0) > 0) {
                  c.assembly.start();
                } else {
                  c.activateDomainPack('robotics');
                }
                return;
              }
              const targetFilter = selectionFilterForCommandId(cmd.id);
              if (targetFilter) {
                setPalette(false);
                setPickFilter(targetFilter);
                const filterLabelKey = ({
                  all: 'selectMenu.filter.all',
                  face: 'selectMenu.filter.faces',
                  edge: 'selectMenu.filter.edges',
                  vertex: 'selectMenu.filter.vertices',
                  body: 'selectMenu.filter.bodies',
                } as const)[targetFilter];
                const filterLabel = studioT(studioLocale, filterLabelKey);
                setToast({
                  title: studioT(studioLocale, 'selectFilter.switchedTitle', { filter: filterLabel }),
                  hint: targetFilter === 'vertex'
                    ? studioT(studioLocale, 'selectFilter.switchedVerticesHint')
                    : studioT(studioLocale, 'selectFilter.switchedGenericHint', { filter: filterLabel }),
                  detail: '',
                });
                return;
              }
              if (isFluentSelectorCommandId(cmd.id)) {
                setPalette(false);
                const res = resolveFluentTopologySelection(cmd.id, doc, bodies, selection);
                if (res.count > 0) {
                  setSelection(res.selection);
                } else {
                  setToast({
                    title: `${res.label}: no matches`,
                    hint: 'No matching topology entities were found on the active solid.',
                    detail: '',
                  });
                }
                return;
              }
              setPalette(false);
              start(cmd);
            }}
            onClose={() => setPalette(false)}
            extra={paletteExtra}
            activeDomainPacks={activeDomainPacks}
            onActivateDomainPack={activateDomainPack}
            autoFinishSketch={sketch ? {
              hasGeometry: Boolean(sketch.shape || sketch.done?.length),
              hasText: sketch.shape?.kind === 'text' || Boolean(sketch.done?.some(item => item.kind === 'text')),
            } : undefined}
            workspace={workspace}
            inspecting={Boolean(section) || Boolean(c.measure)}
            keymap={keymapPreferences.preferences}
          />
        </Suspense>
        </SilentLazyBoundary>
      )}
      {help && (
        <Suspense fallback={null}>
          <ShortcutHelp
            onClose={() => setHelp(false)}
            repeatShortcut={repeatShortcutPref.shortcut}
            gestureTriggerLabel={gestureTriggerSummary.activeLabel}
            keymap={keymapPreferences.preferences}
            onCustomizeKeymap={() => {
              setHelp(false);
              openPreferencesDialog('keymap');
            }}
            onOpenGuidedTutorial={onOpenGuidedTutorial}
            onOpenAgentMcpSetup={onOpenAgentMcpSetup ? () => {
              setHelp(false);
              onOpenAgentMcpSetup();
            } : undefined}
          />
        </Suspense>
      )}
      {navPrefsOpen && (
        <Suspense fallback={null}>
          <NavigationPreferencesDialog
            open={navPrefsOpen}
            onClose={() => setNavPrefsOpen(false)}
            navigation={navigationPreferences}
            reverseWheelZoom={modelWheelZoom?.enabled}
            onReverseWheelZoomChange={modelWheelZoom ? (next => modelWheelZoom.set(next)) : undefined}
            mouseGestures={mouseGesturePreferences}
            repeatShortcut={repeatShortcutPref}
            keymap={keymapPreferences}
            initialTab={navPrefsTab}
          />
        </Suspense>
      )}
      {cutListView && (() => {
        const rawCutListTitle = activeDocName?.trim() || c.effectiveTopBarFileName?.trim() || fileName;
        const partMatch = /^Part Studio\s+(\d+)$/.exec(rawCutListTitle);
        const asmMatch = /^Assembly\s+(\d+)$/.exec(rawCutListTitle);
        const dwgMatch = /^Drawing\s+(\d+)$/.exec(rawCutListTitle);
        const localizedCutListTitle = partMatch
          ? studioT(studioLocale, 'tabs.default.partStudio', { n: partMatch[1]! })
          : asmMatch
            ? studioT(studioLocale, 'tabs.default.assembly', { n: asmMatch[1]! })
            : dwgMatch
              ? studioT(studioLocale, 'tabs.default.drawing', { n: dwgMatch[1]! })
              : rawCutListTitle === 'Untitled'
                ? studioT(studioLocale, 'file.untitled')
                : rawCutListTitle;
        const cutListOverlay = (
          <>
            <div className="cut-list-backdrop" onClick={() => setCutListView(false)} aria-hidden="true" />
            <Suspense fallback={<div className="toast card recovery cut-list muted small" role="status">{studioT(studioLocale, 'cmd.frameCutList')}…</div>}>
              <CutListModal doc={doc} bodies={bodies} material={material} name={localizedCutListTitle} onClose={() => setCutListView(false)} />
            </Suspense>
          </>
        );
        return typeof document !== 'undefined' && document.body
          ? createPortal(cutListOverlay, document.body)
          : cutListOverlay;
      })()}
      {flatPattern && (() => {
        const rootPrefix = `${fileName.replace(/[^\w.-]+/g, '_')}-`;
        const resolvedActivePrefix = `${(activeDocName?.trim() || fileName).replace(/[^\w.-]+/g, '_')}-`;
        const resolvedFlatName = activeDocName?.trim() && flatPattern.name.startsWith(rootPrefix)
          ? `${resolvedActivePrefix}${flatPattern.name.slice(rootPrefix.length)}`
          : flatPattern.name;
        const resolvedFlatPattern = resolvedFlatName === flatPattern.name
          ? flatPattern
          : { ...flatPattern, name: resolvedFlatName };
        const flatPatternOverlay = (
          <SilentLazyBoundary
            key={resolvedFlatPattern.name}
            fallback={
              <div className="toast card recovery flat-pattern" role="alert" data-flat-pattern-recovery-card="true">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="toast-title">{studioT(studioLocale, 'inspector.panelErrorTitle')}</div>
                  <div className="toast-hint">{studioT(studioLocale, 'inspector.panelErrorDesc')}</div>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={resolvedFlatPattern.onClose}>
                  {studioT(studioLocale, 'stepExport.close')}
                </Button>
              </div>
            }
          >
            <Suspense fallback={<div className="toast card recovery flat-pattern muted small" role="status">{studioT(studioLocale, 'flatPattern.loading')}</div>}>
              <FlatPatternDialog {...resolvedFlatPattern} />
            </Suspense>
          </SilentLazyBoundary>
        );
        return typeof document !== 'undefined' && document.body
          ? createPortal(flatPatternOverlay, document.body)
          : flatPatternOverlay;
      })()}
      {!workerFailure && dxfAsk && (
        <Suspense fallback={null}>
          <DxfImportDialog
            ask={dxfAsk}
            onConfirm={confirmDxfImport}
            onCancel={() => setDxfAsk(null)}
          />
        </Suspense>
      )}
      {!workerFailure && (meshAsk || repairAsk || stlAsk || modelExports.dxfAsk) && (
        <SilentLazyBoundary
          fallback={
            <div className="toast card recovery" role="alert" data-mesh-dialogs-recovery-card="true">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="toast-title">{studioT(studioLocale, 'inspector.panelErrorTitle')}</div>
                <div className="toast-hint">{studioT(studioLocale, 'inspector.panelErrorDesc')}</div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  meshImport.setMeshAsk(null);
                  meshImport.setRepairAsk(null);
                }}
              >
                {studioT(studioLocale, 'stepExport.close')}
              </Button>
            </div>
          }
        >
          <Suspense fallback={null}>
            <MeshFileDialogs controller={meshImport}>
              {stlAsk || modelExports.dxfAsk ? (
                <Suspense fallback={null}>
                  <ModelExportDialogs controller={modelExports} />
                </Suspense>
              ) : null}
            </MeshFileDialogs>
          </Suspense>
        </SilentLazyBoundary>
      )}
      {sKeyBarOpen && (
        <Suspense fallback={null}>
          <SKeyShortcutBar
            open={sKeyBarOpen}
            cursor={sKeyCursor}
            contextMode={sKeyContextMode}
            hasActiveSelection={hasAnySelection}
            selectionSets={selectionSets}
            displayStates={displayStates}
            activeDisplayStateId={activeDisplayStateId}
            onRunAction={handleRunSKeyAction}
            onSaveSelectionSet={handleSaveSelectionSet}
            onRecallSelectionSet={handleRecallSelectionSet}
            onDeleteSelectionSet={handleDeleteSelectionSet}
            onSaveDisplayState={handleSaveDisplayState}
            onApplyDisplayState={handleApplyDisplayState}
            onDeleteDisplayState={handleDeleteDisplayState}
            onClose={() => setSKeyBarOpen(false)}
          />
        </Suspense>
      )}
      {guidedTutorialOpen && (
        <Suspense fallback={null}>
          <GuidedTutorialOverlay
            open={guidedTutorialOpen}
            progress={guidedTutorialProgress}
            onSelectStep={setSelectedTutorialStep}
            onToggleManualComplete={toggleManualTutorialStep}
            onRunStepAction={runGuidedTutorialStepAction}
            onReset={resetGuidedTutorial}
            onDismiss={onDismissGuidedTutorial}
          />
        </Suspense>
      )}
    </>
  );
}
