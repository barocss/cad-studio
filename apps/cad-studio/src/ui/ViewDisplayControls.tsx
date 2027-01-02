import type { useStudioInspectionViews } from '../app/useStudioInspectionViews';
import { Profiler, Suspense, useEffect, useState, type ComponentProps, type Dispatch, type KeyboardEvent, type RefObject, type SetStateAction } from 'react';
import { lazyNamed } from '../app/resilientLazy';
const NamedInspectionViews = lazyNamed(() => import('./NamedInspectionViews'), 'NamedInspectionViews');
import { Button } from '@/components/ui/button';
import { DockTab, DockTabs } from '@/components/ui/inspector';
import { Input } from '@/components/ui/input';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import {
  activateNamedDisplayStateOnDoc,
  clearActiveDisplayStateIdOnly,
  isDisplayStateActiveForMode,
  listDocumentDisplayStates,
  readDisplayModeFromState,
  removeNamedDisplayStateOnDoc,
  saveNamedDisplayStateOnDoc,
} from '../app/v0524DocumentStates';
import type { Selection, Command, Ctx, Values } from '@barocss/cad-model/app';
import { commandById } from '@barocss/cad-model/app';
import { readDrawing } from '@barocss/cad-model/drawing';
import { CAD_DISPLAY_MODES, emptySel } from '../app/studioConstants';
import { formatGridStepInUnit } from '../app/lengthUnitFormat';
import type { DragSelectMode, PickFilter } from '../app/useStudioPreferences';
import { onBlockRender } from '../devRenders';
import type { ViewportHandle } from '../viewport/Viewport';
import {
  REAL_SCALE_REFERENCE_PRESETS,
  type RealScaleReferenceId,
  type RealScaleReferencePreset,
} from '../viewport/realScaleOverlayModel';
import { lineDisplayMode, type DisplayMode } from '../viewport/renderer';
import { isCpuDisplayModeSupported } from '../viewport/viewportSceneShared';
import { middlePlane, type Section } from '../viewport/sectionView';
import { SECTION_SPAN_UNAVAILABLE } from '../viewport/sectionSpan';
import type { MapSourceScope } from '../viewport/mapSourceScope';
import type { MapKind, ScalarMap } from '../viewport/scalarMaps';
import type { ValueStore } from '../state/valueStore';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { getShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { Icon } from './atoms';
import { InfoTip } from './InfoTip';
import { ExplodeButton } from './ExplodeButton';
import { ContactStopToolbarChip } from './ContactStopControl';
import type { ContactStopController } from '../viewport/useContactStopController';
import { useExclusivePopover } from '../app/popoverBus';
import { SectionBar } from './SectionBar';
import { MapLegend, MouldLegend, ThicknessUnavailableLegend } from './MapLegend';
import { SelectMenu } from './SelectMenu';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type StateSetter<T> = Dispatch<SetStateAction<T>>;
type SectionProps = ComponentProps<typeof SectionBar>;
type AnalysisMode = 'zebra' | 'draft' | 'curvature' | 'overhang' | null;
type AnalysisMap = MapKind | 'parting' | 'halves' | null;

const DISPLAY_MODE_I18N: Readonly<Record<DisplayMode, StudioMessageKey>> = Object.freeze({
  'shaded-with-edges': 'viewport.display.mode.shaded-with-edges',
  technical: 'viewport.display.mode.technical',
  'x-ray': 'viewport.display.mode.x-ray',
  'hidden-lines-removed': 'viewport.display.mode.hidden-lines-removed',
  'hidden-lines-dashed': 'viewport.display.mode.hidden-lines-dashed',
  wireframe: 'viewport.display.mode.wireframe',
  'matcap-clay': 'viewport.display.mode.matcap-clay',
  'matcap-steel': 'viewport.display.mode.matcap-steel',
  'matcap-ceramic': 'viewport.display.mode.matcap-ceramic',
  'matcap-anodized': 'viewport.display.mode.matcap-anodized',
});

const SHADING_STYLE_TILES: readonly { readonly value: DisplayMode; readonly shortKey: StudioMessageKey; readonly labelKey: StudioMessageKey }[] = [
  { value: 'shaded-with-edges', shortKey: 'viewport.display.tile.shaded-with-edges', labelKey: 'viewport.display.mode.shaded-with-edges' },
  { value: 'technical', shortKey: 'viewport.display.tile.technical', labelKey: 'viewport.display.mode.technical' },
  { value: 'x-ray', shortKey: 'viewport.display.tile.x-ray', labelKey: 'viewport.display.mode.x-ray' },
  { value: 'hidden-lines-removed', shortKey: 'viewport.display.tile.hidden-lines-removed', labelKey: 'viewport.display.mode.hidden-lines-removed' },
  { value: 'hidden-lines-dashed', shortKey: 'viewport.display.tile.hidden-lines-dashed', labelKey: 'viewport.display.mode.hidden-lines-dashed' },
  { value: 'wireframe', shortKey: 'viewport.display.tile.wireframe', labelKey: 'viewport.display.mode.wireframe' },
];

const MATCAP_SWATCHES: readonly {
  readonly value: DisplayMode;
  readonly shortKey: StudioMessageKey;
  readonly labelKey: StudioMessageKey;
  readonly swatchClass: string;
}[] = [
  { value: 'matcap-clay', shortKey: 'viewport.display.matcap.clay', labelKey: 'viewport.display.mode.matcap-clay', swatchClass: 'matcap-swatch-clay' },
  { value: 'matcap-steel', shortKey: 'viewport.display.matcap.steel', labelKey: 'viewport.display.mode.matcap-steel', swatchClass: 'matcap-swatch-steel' },
  { value: 'matcap-ceramic', shortKey: 'viewport.display.matcap.ceramic', labelKey: 'viewport.display.mode.matcap-ceramic', swatchClass: 'matcap-swatch-ceramic' },
  { value: 'matcap-anodized', shortKey: 'viewport.display.matcap.anodized', labelKey: 'viewport.display.mode.matcap-anodized', swatchClass: 'matcap-swatch-anodized' },
];

function ShadingModeGlyph({ mode }: { readonly mode: DisplayMode }) {
  switch (mode) {
    case 'shaded-with-edges':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <polygon points="10,2.5 17,6.2 10,10 3,6.2" fill="currentColor" fillOpacity="0.48" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="3,6.2 10,10 10,17.5 3,13.8" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="17,6.2 10,10 10,17.5 17,13.8" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );
    case 'hidden-lines-removed':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <polygon points="10,2.5 17,6.2 10,10 3,6.2" fill="var(--bg)" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
          <polygon points="3,6.2 10,10 10,17.5 3,13.8" fill="var(--bg)" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
          <polygon points="17,6.2 10,10 10,17.5 17,13.8" fill="var(--bg)" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
        </svg>
      );
    case 'technical':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <polygon points="10,2.5 17,6.2 10,10 3,6.2" fill="#e6b86a" fillOpacity="0.55" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="3,6.2 10,10 10,17.5 3,13.8" fill="#5b8ce6" fillOpacity="0.48" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="17,6.2 10,10 10,17.5 17,13.8" fill="#2d4c8a" fillOpacity="0.55" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );
    case 'x-ray':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <polygon points="10,2.5 17,6.2 17,13.8 10,17.5 3,13.8 3,6.2" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" />
          <path d="M10,2.5 V10 M10,10 L17,13.8 M10,10 L3,13.8" stroke="currentColor" strokeWidth="1" strokeDasharray="2 1.8" opacity="0.65" />
          <path d="M3,6.2 L10,10 L17,6.2 M10,10 V17.5" stroke="currentColor" strokeWidth="1.15" opacity="0.9" />
        </svg>
      );
    case 'hidden-lines-dashed':
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <polygon points="10,2.5 17,6.2 17,13.8 10,17.5 3,13.8 3,6.2" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M3,6.2 L10,10 L17,6.2 M10,10 V17.5" stroke="currentColor" strokeWidth="1.15" />
          <path d="M10,2.5 V10 M3,13.8 L10,10 L17,13.8" stroke="currentColor" strokeWidth="1" strokeDasharray="1.8 1.8" opacity="0.55" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <polygon points="10,2.5 17,6.2 17,13.8 10,17.5 3,13.8 3,6.2" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M3,6.2 L10,10 L17,6.2 M10,10 V17.5" stroke="currentColor" strokeWidth="1.15" />
        </svg>
      );
  }
}

function keepViewToggleKeys(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
}

export interface ViewDisplayState {
  displayOpen: boolean;
  setDisplayOpen: StateSetter<boolean>;
  displayMode: DisplayMode;
  setDisplayMode: StateSetter<DisplayMode>;
  effectiveDisplayMode: DisplayMode;
  displayScopeReason?: string;
  displayModeReason?: string;
  onlyAnalysisOverlayBlocked?: boolean;
  onClearAnalysisOverlay?(): void;
  displayModeNotice?: string;
  clearDisplayModeFailure(): void;
  isolatedInstances: readonly string[] | undefined;
  setIsolatedInstances: StateSetter<readonly string[] | undefined>;
  isolationReason?: string;
  isolationSelection: readonly string[] | undefined;
  isolatedBodyKeys?: readonly string[] | undefined;
  setIsolatedBodyKeys?: StateSetter<readonly string[] | undefined>;
  isolationBodySelection?: readonly string[] | undefined;
  isolationContextMode?: 'hide' | 'ghost' | 'wireframe';
  setIsolationContextMode?: StateSetter<'hide' | 'ghost' | 'wireframe'>;
  peekHiddenActive?: boolean;
  onTogglePeekHidden?(): void;
  showMeshWireframe?: boolean;
  setShowMeshWireframe?: StateSetter<boolean>;
  showGrid?: boolean;
  setShowGrid?: StateSetter<boolean>;
  showRealScaleOverlay?: boolean;
  setShowRealScaleOverlay?: StateSetter<boolean>;
  realScaleReference?: RealScaleReferenceId;
  setRealScaleReference?: StateSetter<RealScaleReferenceId>;
}

export interface ViewCameraControls {
  ortho: boolean;
  sketching: boolean;
  wheelZoom?: { enabled: boolean; persistent: boolean; set(enabled: boolean): void };
  sketchReopenCamera?: { enabled: boolean; persistent: boolean; set(enabled: boolean): void };
  autoScaleSketchOnFirstDimension?: { enabled: boolean; persistent: boolean; set(enabled: boolean): void };
  sketchAlignmentGuides?: { enabled: boolean; persistent: boolean; set(enabled: boolean): void };
  quickMeasurement?: { enabled: boolean; persistent: boolean; set(enabled: boolean): void };
  navigationPreferences?: { presetLabel: string; open(): void };
  mouseGesturePreferences?: { label: string; open(): void };
  developerLabs?: { enabled: boolean; set(enabled: boolean): void };
  quickstartOnStartup?: { enabled: boolean; set(enabled: boolean): void };
  fitActiveSketch?(): void;
  ao: boolean;
  setAo: StateSetter<boolean>;
  theme: 'dark' | 'light';
  setTheme: StateSetter<'dark' | 'light'>;
  rendering: boolean;
  printing: boolean;
  viewBackend: 'webgpu' | 'webgl2' | 'cpu' | null;
}

export interface ViewSectionControls {
  sectionExclusion?: SectionProps['sectionExclusion'];
  vertexMove?: SectionProps['vertexMove'];
  section: Section | null;
  documentSession: number;
  setSection: StateSetter<Section | null>;
  sectionHatchOn: boolean;
  setSectionHatchOn: SectionProps['setHatch'];
  sectionOutlineOn?: boolean;
  setSectionOutlineOn?: SectionProps['setOutline'];
  sectionOutlineColor?: string;
  setSectionOutlineColor?: SectionProps['setOutlineColor'];
  sectionOutlineWidth?: number;
  setSectionOutlineWidth?: SectionProps['setOutlineWidth'];
  sectionBox: SectionProps['box'];
  sectionFacePick: number | null;
  setSectionFacePick: SectionProps['setFacePick'];
  sketchSection: SectionProps['onSketch'];
  cameraEye: SectionProps['eye'];
}

export interface ViewAnalysisControls {
  analysis: AnalysisMode;
  setAnalysis: StateSetter<AnalysisMode>;
  mapKind: AnalysisMap;
  setMapKind: StateSetter<AnalysisMap>;
  mapLegend: ScalarMap | null;
  mapUnavailableReason?: string | null;
  mapNote?: string | null;
  mapScope: MapSourceScope;
  mapHover?: number | null;
  mapHoverStore?: ValueStore<number | null>;
  setMapHover: StateSetter<number | null>;
  mouldResult: ComponentProps<typeof MouldLegend>['result'];
  mouldSpread: number;
  setMouldSpread: StateSetter<number>;
}

export interface ViewPickingControls {
  pickFilter: PickFilter;
  setPickFilter?(filter: PickFilter): void;
  cyclePickFilter(): void;
  dragSelectMode?: DragSelectMode;
  setDragSelectMode?(mode: DragSelectMode): void;
  sharpEdgeAngle?: number;
  setSharpEdgeAngle?(angle: number): void;
  selectionCtx?: Ctx;
  hasSelection?: boolean;
  onRunCommand?(command: Command, initial?: Values): void;
  snapStep: number;
  cycleSnapStep(): void;
  setSelection(selection: Selection): void;
  contactStop?: ContactStopController;
}

export interface ViewDisplayControlsProps {
  inspection?: ReturnType<typeof useStudioInspectionViews>;
  doc: StudioDoc;
  onCommitDoc?: (next: StudioDoc) => void;
  viewport: RefObject<ViewportHandle | null>;
  cornerRight: RefObject<HTMLDivElement | null>;
  display: ViewDisplayState;
  view: ViewCameraControls;
  section: ViewSectionControls;
  analysis: ViewAnalysisControls;
  picking: ViewPickingControls;
  explodeStore: ValueStore<number>;
}

/** The existing corner view/display controls; all state and viewport ownership remain in App. */
export function ViewDisplayControls({ inspection, doc, onCommitDoc, viewport, cornerRight, display, view, section: sectionState, analysis: analysisState, picking, explodeStore }: ViewDisplayControlsProps) {
  const t = useStudioT();
  const activeKeymap = useActiveKeymap();
  const fitShortcutLabel = getShortcutLabel('view.fit', activeKeymap) ?? 'F';
  const frameAllTitle = t('viewport.frameAllTip').replace(/\([^)]+\)\s*$/, `(${fitShortcutLabel})`);
  const { displayOpen, setDisplayOpen, displayMode, setDisplayMode, effectiveDisplayMode, displayScopeReason,
    displayModeReason, onlyAnalysisOverlayBlocked, onClearAnalysisOverlay, displayModeNotice, clearDisplayModeFailure, isolatedInstances, setIsolatedInstances, isolationReason, isolationSelection,
    isolatedBodyKeys, setIsolatedBodyKeys, isolationBodySelection, isolationContextMode = 'ghost', setIsolationContextMode, peekHiddenActive, onTogglePeekHidden,
    showMeshWireframe = true, setShowMeshWireframe,
    showGrid = true, setShowGrid,
    showRealScaleOverlay = false, setShowRealScaleOverlay,
    realScaleReference = 'none', setRealScaleReference } = display;
  const realScalePresetCopy: Readonly<Record<RealScaleReferencePreset, { readonly labelKey: StudioMessageKey; readonly tipKey: StudioMessageKey }>> = {
    'credit-card': { labelKey: 'viewport.realScale.ref.creditCard', tipKey: 'viewport.realScale.ref.creditCardTip' },
    ruler: { labelKey: 'viewport.realScale.ref.ruler', tipKey: 'viewport.realScale.ref.rulerTip' },
    'aa-battery': { labelKey: 'viewport.realScale.ref.aaBattery', tipKey: 'viewport.realScale.ref.aaBatteryTip' },
  };
  const canAutoClearOverlay = Boolean(onlyAnalysisOverlayBlocked && onClearAnalysisOverlay);
  const shadingControlsDisabled = Boolean(displayScopeReason) && !canAutoClearOverlay;
  const selectDisplayMode = (
    nextMode: DisplayMode,
    options?: { readonly preserveActiveDisplayState?: boolean },
  ) => {
    if (canAutoClearOverlay) {
      onClearAnalysisOverlay?.();
    }
    clearDisplayModeFailure();
    setDisplayMode(nextMode);
    if (!options?.preserveActiveDisplayState && onCommitDoc && doc.activeDisplayStateId) {
      const activeState = (doc.displayStates ?? []).find(s => s.id === doc.activeDisplayStateId);
      const savedMode = readDisplayModeFromState(activeState);
      if (savedMode && savedMode !== nextMode) {
        const cleared = clearActiveDisplayStateIdOnly(doc);
        if (cleared !== doc) onCommitDoc(cleared);
      }
    }
  };
  const isIsolated = !!(isolatedInstances?.length || isolatedBodyKeys?.length);
  const toggleIsolation = () => {
    if (isIsolated) {
      setIsolatedInstances(() => undefined);
      setIsolatedBodyKeys?.(() => undefined);
    } else {
      setIsolatedInstances(() => isolationSelection);
      setIsolatedBodyKeys?.(() => isolationBodySelection);
    }
  };
  const { ortho, sketching, ao, setAo, theme, setTheme, rendering, printing, viewBackend, wheelZoom, sketchReopenCamera, autoScaleSketchOnFirstDimension, sketchAlignmentGuides, quickMeasurement, navigationPreferences, mouseGesturePreferences, developerLabs, quickstartOnStartup, fitActiveSketch } = view;
  const isCpuBackend = viewBackend === 'cpu';
  const modeUnsupportedOnBackend = (mode: DisplayMode): boolean => isCpuBackend && !isCpuDisplayModeSupported(mode);
  const aoAvailable = !lineDisplayMode(effectiveDisplayMode), aoActive = aoAvailable && ao;
  const { section, documentSession, setSection, sectionHatchOn, setSectionHatchOn, sectionOutlineOn, setSectionOutlineOn, sectionOutlineColor, setSectionOutlineColor, sectionOutlineWidth, setSectionOutlineWidth, sectionBox, sectionFacePick, setSectionFacePick, sketchSection, cameraEye, sectionExclusion, vertexMove } = sectionState;
  const { analysis, setAnalysis, mapKind, setMapKind, mapLegend, mapUnavailableReason, mapNote, mapScope, mapHover = null, mapHoverStore, setMapHover, mouldResult, mouldSpread, setMouldSpread } = analysisState;
  const {
    pickFilter, setPickFilter, cyclePickFilter,
    dragSelectMode = 'box', setDragSelectMode,
    sharpEdgeAngle = 30, setSharpEdgeAngle,
    selectionCtx, hasSelection = false, onRunCommand,
    snapStep, cycleSnapStep, setSelection, contactStop,
  } = picking;
  const [selectOpen, setSelectOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [displayTab, setDisplayTab] = useState<'viewport' | 'preferences'>('viewport');
  const [displayStateDraft, setDisplayStateDraft] = useState('');
  const [productPbr, setProductPbr] = useState(false);
  const docDisplayStates = listDocumentDisplayStates(doc);
  useExclusivePopover('display', displayOpen, () => setDisplayOpen(false));
  useExclusivePopover('select', selectOpen, () => setSelectOpen(false));
  useExclusivePopover('tools', toolsOpen, () => setToolsOpen(false));
  useEffect(() => {
    if (!displayOpen && !toolsOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // #1302: Hierarchical Escape — if a nested Select dropdown / listbox is open inside the Display popover,
      // let Radix close the dropdown first without dismissing the outer Display popover.
      if (event.defaultPrevented) return;
      if (
        typeof document !== 'undefined'
        && document.querySelector('[data-slot="select-content"][data-state="open"], [role="listbox"]')
      ) {
        return;
      }
      setDisplayOpen(false);
      setToolsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayOpen, toolsOpen, setDisplayOpen]);
  const sharpCommand = commandById('select-sharp-edges');
  const selectMenuCommands = (['select-edge-loop', 'select-boundary-edges', 'invert-selection'] as const)
    .map(id => commandById(id))
    .filter((c): c is Command => !!c);
  const sharpAvail = sharpCommand && selectionCtx ? sharpCommand.available(selectionCtx) : { ok: false as const, reason: 'Unavailable' };
  const [sketchCameraProblem, setSketchCameraProblem] = useState<{ doc: StudioDoc; message: string } | null>(null);
  const sketchCameraAction = (action: () => void) => {
    if (document.activeElement?.matches('input, textarea, select') || document.activeElement?.closest('[contenteditable="true"], [role="textbox"]')) {
      setSketchCameraProblem({ doc, message: 'Finish or cancel the current input before changing the sketch camera. Your input has not been applied.' }); return;
    }
    setSketchCameraProblem(null); action();
  };
  const [sectionProblem, setSectionProblem] = useState<{ doc: StudioDoc; reason: string } | null>(null);
  const reportSectionProblem = (reason: string | null) => setSectionProblem(reason ? { doc, reason } : null);
  const toggleSection = () => {
    reportSectionProblem(null);
    if (section) { setSectionFacePick(null); setSection(null); return; }
    const plane = middlePlane('y', sectionBox);
    if (!plane) { reportSectionProblem(t('sectionBar.spanUnavailable')); return; }
    setDisplayOpen(false);
    setSelectOpen(false);
    setToolsOpen(false);
    setSelection(emptySel);
    setSectionFacePick(null);
    setSection({ mode: 'plane', planes: [plane] });
  };
  return <Profiler id="corner-right" onRender={onBlockRender}><div className="corner-right" ref={cornerRight}>
        {/* (What stands above the row, stacked so nothing overlaps: the maps' legends, the previews and display
            toggles, then the section bar nearest the row. None of it covers the history bar or the timeline.) */}
        <div className="corner-stack">
    <Suspense fallback={null}>
    {mapLegend ? (
      <MapLegend map={mapLegend} hover={mapHover} hoverStore={mapHoverStore} scope={mapScope} note={mapNote} />
    ) : mapKind === 'thickness' && mapUnavailableReason ? (
      <ThicknessUnavailableLegend scope={mapScope} reason={mapUnavailableReason} />
    ) : null}
    {(mapKind === 'parting' || mapKind === 'halves') && <MouldLegend kind={mapKind} result={mouldResult} pull={!!doc.mould?.pull} spread={mouldSpread} onSpread={setMouldSpread} />}
        {selectOpen && selectionCtx && setDragSelectMode && setPickFilter && setSharpEdgeAngle && onRunCommand && (
          <SelectMenu
            open={selectOpen}
            onClose={() => setSelectOpen(false)}
            dragSelectMode={dragSelectMode}
            onChangeDragSelectMode={setDragSelectMode}
            pickFilter={pickFilter}
            onChangePickFilter={setPickFilter}
            sharpEdgeAngle={sharpEdgeAngle}
            onChangeSharpEdgeAngle={setSharpEdgeAngle}
            onSelectSharpEdges={thresholdDeg => {
              if (sharpCommand) onRunCommand(sharpCommand, { thresholdDeg });
            }}
            sharpEdgesAvailable={sharpAvail.ok}
            sharpEdgesReason={sharpAvail.ok ? undefined : sharpAvail.reason}
            selectionCommands={selectMenuCommands}
            ctx={selectionCtx}
            onRunSelectCommand={cmd => onRunCommand(cmd)}
            hasSelection={hasSelection}
            onClearSelection={sel => { setSelection(sel); setSelectOpen(false); }}
          />
        )}
    </Suspense>
        {/* (The previews' toggles stacked above the row, at its right: never over the history bar or the timeline.) */}
        {displayOpen && <div className="previews" role="group" aria-label={t('viewport.previewsGroup')}>
        {/* (G21's display mode and isolate, in the column too: the Views row stays as narrow as the history bar assumes.) */}
        <div className="card views display display-popover flex flex-col flex-nowrap items-stretch gap-2.5 p-2.5" role="group" aria-label={t('viewport.display')}>
          <div className="display-popover-tabs shrink-0 grid grid-cols-2 gap-0.5 rounded-[8px] border border-border/70 bg-[var(--studio-field)] p-0.5" role="tablist" aria-label={t('viewport.displaySections')}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              role="tab"
              aria-selected={displayTab === 'viewport'}
              className={`display-popover-tab h-[26px] w-full rounded-[6px] border-0 text-[12px] shadow-none ${
                displayTab === 'viewport'
                  ? 'active bg-[var(--studio-surface-active)] text-foreground hover:bg-[var(--studio-surface-active)] font-semibold shadow-2xs'
                  : 'bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground font-medium'
              }`}
              onClick={() => setDisplayTab('viewport')}
            >
              {t('viewport.display.tabViewport')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              role="tab"
              aria-selected={displayTab === 'preferences'}
              className={`display-popover-tab h-[26px] w-full rounded-[6px] border-0 text-[12px] shadow-none ${
                displayTab === 'preferences'
                  ? 'active bg-[var(--studio-surface-active)] text-foreground hover:bg-[var(--studio-surface-active)] font-semibold shadow-2xs'
                  : 'bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground font-medium'
              }`}
              onClick={() => setDisplayTab('preferences')}
            >
              {t('viewport.display.tabPreferences')}
            </Button>
          </div>
          <div className="display-popover-body" role="tabpanel" aria-label={displayTab === 'viewport' ? t('viewport.display.ariaViewport') : t('viewport.display.ariaPreferences')}>
            {displayTab === 'viewport' ? (
              <>
                {canAutoClearOverlay && (
                  <div
                    id="cad-display-mode-status"
                    role="status"
                    data-analysis-overlay-banner="true"
                    className="flex items-center justify-between gap-2 rounded-md border border-primary/50 bg-primary/10 px-2 py-1.5 text-[12px] leading-snug text-foreground"
                  >
                    <span className="min-w-0 text-foreground/90">{t('viewport.analysisOverlayActiveNotice')}</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-clear-analysis-overlay="true"
                      className="h-6 shrink-0 border-primary/60 bg-background/80 px-2 text-[11.5px] font-medium text-[var(--studio-accent-text)] hover:bg-primary/15"
                      onClick={() => onClearAnalysisOverlay?.()}
                    >
                      {t('viewport.exitAnalysisOverlayBtn')}
                    </Button>
                  </div>
                )}
                <div className="display-section">
                  <div className="display-section-head">
                    <span className="display-section-title">{t('viewport.display.shadingStyle')}</span>
                    {isCpuBackend && (
                      <span
                        className="display-section-badge border-primary/50! bg-primary/15! text-[var(--studio-accent-text)]!"
                        data-display-renderer-badge="cpu"
                        title={t('viewport.cpu.badgeTip')}
                      >
                        {t('viewport.cpu.activeBadge')}
                      </span>
                    )}
                    <div className="cad-display-control cad-display-control-compact"><span className="sr">{t('viewport.display.cadModeAria')}</span>
                      <Select
                        value={effectiveDisplayMode}
                        disabled={shadingControlsDisabled}
                        onValueChange={val => selectDisplayMode(val as DisplayMode)}
                      >
                        <SelectTrigger
                          size="sm"
                          aria-label={t('viewport.display.cadModeAria')}
                          aria-describedby={displayModeNotice ? 'cad-display-mode-status' : undefined}
                          data-display-mode-requested={displayMode}
                          data-display-mode-effective={effectiveDisplayMode}
                          data-display-mode-supported={!displayModeReason || canAutoClearOverlay}
                          className="h-7 min-w-[128px] max-w-[164px] text-[11.5px]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="min-w-[210px] [word-break:keep-all]">
                          {CAD_DISPLAY_MODES.filter(mode => !mode.value.startsWith('matcap-') || mode.value === effectiveDisplayMode).map(mode => {
                            const unsupported = modeUnsupportedOnBackend(mode.value);
                            const label = DISPLAY_MODE_I18N[mode.value] ? t(DISPLAY_MODE_I18N[mode.value]) : mode.label;
                            return (
                              <SelectItem key={mode.value} value={mode.value} disabled={unsupported} className="whitespace-nowrap">
                                {unsupported ? `${label} (WebGPU)` : label}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="display-shading-grid" role="group" aria-label={t('viewport.display.shadingStylesAria')}>
                    {SHADING_STYLE_TILES.map(tile => {
                      const active = effectiveDisplayMode === tile.value;
                      const unsupported = modeUnsupportedOnBackend(tile.value);
                      return (
                        <button
                          key={tile.value}
                          type="button"
                          className={`display-shading-tile${active ? ' active' : ''}${unsupported ? ' opacity-45 cursor-not-allowed' : ''}`}
                          aria-pressed={active}
                          disabled={shadingControlsDisabled || unsupported}
                          data-display-mode-unsupported={unsupported ? 'cpu' : undefined}
                          title={unsupported ? t('viewport.cpu.displayModeFallback') : t(tile.labelKey)}
                          onClick={() => selectDisplayMode(tile.value)}
                        >
                          <ShadingModeGlyph mode={tile.value} />
                          <span>{t(tile.shortKey)}</span>
                          {unsupported && (
                            <span className="text-[9px] font-medium leading-none text-muted-foreground" data-display-tile-reason="webgpu">
                              WebGPU
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="display-section">
                  <div className="display-section-head">
                    <span className="display-section-title">{t('viewport.display.matcapStudio')}</span>
                    <span className="display-section-badge">{isCpuBackend ? t('viewport.cpu.webgpuOnlyBadge') : 'WebGPU'}</span>
                  </div>
                  <div className="display-matcap-grid" data-matcap-compact={isCpuBackend ? 'cpu' : undefined} role="group" aria-label={t('viewport.display.matcapAria')}>
                    {MATCAP_SWATCHES.map(swatch => {
                      const active = effectiveDisplayMode === swatch.value;
                      const unsupported = modeUnsupportedOnBackend(swatch.value);
                      return (
                        <button
                          key={swatch.value}
                          type="button"
                          className={`display-matcap-tile${active ? ' active' : ''}${unsupported ? ' opacity-45 cursor-not-allowed' : ''}`}
                          aria-pressed={active}
                          disabled={shadingControlsDisabled || unsupported}
                          data-display-mode-unsupported={unsupported ? 'cpu' : undefined}
                          title={unsupported ? t('viewport.cpu.displayModeFallback') : t(swatch.labelKey)}
                          onClick={() => selectDisplayMode(swatch.value)}
                        >
                          <span className={`display-matcap-sphere ${swatch.swatchClass}`} aria-hidden="true" />
                          <span>{t(swatch.shortKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                  {/* (Why a mode cannot apply, said where the mode is chosen: never over the panels.) */}
                  {displayModeNotice && !canAutoClearOverlay && <span id="cad-display-mode-status" className="cad-display-status" role="status">{t('viewport.display.fallbackActive', { reason: displayModeNotice })}</span>}
                  {viewBackend === 'webgpu' && (
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/50 pt-2">
                      <span className="text-[11.5px] font-medium text-muted-foreground">{t('viewport.renderStyle.rowLabel')}</span>
                      <div className="flex items-center gap-1" role="group" aria-label={t('viewport.renderStyle.aria')}>
                        <Button
                          type="button"
                          size="xs"
                          variant={!productPbr ? 'default' : 'outline'}
                          className={!productPbr ? 'border-primary bg-primary/15 text-foreground hover:bg-primary/25' : ''}
                          aria-pressed={!productPbr}
                          disabled={!aoAvailable}
                          data-viewport-render-style-cad="true"
                          onClick={() => {
                            setProductPbr(false);
                            viewport.current?.setRenderStyle?.('cad');
                          }}
                        >
                          {t('viewport.renderStyle.cadLabel')}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant={productPbr ? 'default' : 'outline'}
                          className={productPbr ? 'border-primary bg-primary/15 text-foreground hover:bg-primary/25' : ''}
                          aria-pressed={productPbr}
                          disabled={!aoAvailable}
                          data-viewport-render-style-toggle="true"
                          title={aoAvailable ? t('viewport.renderStyle.tip') : t('viewport.aoRequiresShaded')}
                          onClick={() => {
                            setProductPbr(true);
                            viewport.current?.setRenderStyle?.('product');
                          }}
                        >
                          {t('viewport.renderStyle.label')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="display-section display-section-divider">
                  <div className="display-section-head">
                    <span className="display-section-title">{t('viewport.display.isolationTitle')}</span>
                    {setIsolationContextMode && (
                      <div className="cad-display-control cad-display-control-compact"><span className="sr">{t('viewport.display.isolateContextAria')}</span>
                        <Select
                          value={isolationContextMode}
                          disabled={!!displayScopeReason}
                          onValueChange={val => setIsolationContextMode(val as 'hide' | 'ghost' | 'wireframe')}
                        >
                          <SelectTrigger
                            size="sm"
                            aria-label={t('viewport.display.isolateContextAria')}
                            title={t('viewport.display.isolateContextAria')}
                            className="h-7 min-w-[120px] max-w-[156px] text-[11.5px]"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ghost">{t('viewport.display.contextGhost')}</SelectItem>
                            <SelectItem value="wireframe">{t('viewport.display.contextWireframe')}</SelectItem>
                            <SelectItem value="hide">{t('viewport.display.contextHide')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                  <div className="display-action-row">
                    <Button size="sm" variant="outline" aria-label={isIsolated ? t('viewport.display.restoreView') : t('viewport.display.isolateSelection')} aria-pressed={isIsolated} className={`display-action-btn${isIsolated ? ' on border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : ''}`}
                      disabled={!isIsolated && !!isolationReason} title={isIsolated ? t('viewport.display.restoreView') : isolationReason ?? t('viewport.display.isolateSelection')}
                      onClick={toggleIsolation}>{isIsolated ? t('viewport.display.restoreView') : t('viewport.display.isolateShort')}</Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t('inspect.sectionView')}
                      aria-pressed={Boolean(section)}
                      data-display-section-toggle="true"
                      className={`display-action-btn${section ? ' on border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : ''}`}
                      title={t('viewport.sectionViewDesc')}
                      onClick={toggleSection}
                    >
                      <Icon name="cad-split" small />
                      <span>{t('inspect.sectionView')}</span>
                    </Button>
                    {onTogglePeekHidden && (
                      <Button size="sm" variant="outline" aria-label={t('viewport.display.peekHiddenAria')} aria-pressed={!!peekHiddenActive}
                        className={`display-action-btn${peekHiddenActive ? ' on border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : ''}`} title={t('viewport.display.peekHiddenAria')}
                        onClick={onTogglePeekHidden}>{t('viewport.display.peekHidden')}</Button>
                    )}
                    {setShowMeshWireframe && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t('mesh.overlay.displayToggle')}
                        aria-pressed={showMeshWireframe}
                        data-display-mesh-wireframe="true"
                        className={`display-action-btn${showMeshWireframe ? ' on border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : ''}`}
                        title={t('mesh.overlay.displayToggleTip')}
                        onClick={() => setShowMeshWireframe(prev => !prev)}
                      >
                        {t('mesh.overlay.displayToggle')}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={t('viewport.display.projectionTip')}
                      aria-pressed={ortho}
                      data-display-projection-toggle="true"
                      className={`display-action-btn${ortho ? ' on border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : ''}`}
                      title={t('viewport.display.projectionTip')}
                      onKeyDown={keepViewToggleKeys}
                      onClick={() => viewport.current?.toggleOrtho()}
                    >
                      {ortho ? t('viewport.ortho') : t('viewport.persp')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={t('viewport.display.fitToView')}
                      data-display-fit-view="true"
                      className="display-action-btn"
                      title={frameAllTitle}
                      onClick={() => viewport.current?.fit()}
                    >
                      <Icon name="fit_screen" small />
                      <span>{t('viewport.display.fitToView')}</span>
                    </Button>
                    {setShowGrid && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t('viewport.display.globalGrid')}
                        aria-pressed={showGrid}
                        data-display-grid-toggle="true"
                        className={`display-action-btn${showGrid ? ' on border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : ''}`}
                        title={t('viewport.display.globalGridTip')}
                        onClick={() => setShowGrid(prev => !prev)}
                      >
                        {t('viewport.display.globalGrid')}
                      </Button>
                    )}
                  </div>
                </div>
                {setShowRealScaleOverlay && (
                  <div className="display-section display-section-divider" data-display-real-scale-section="true">
                    <div className="display-section-head">
                      <span className="display-section-title">{t('viewport.realScale.sectionTitle')}</span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        aria-label={t('viewport.realScale.toggle')}
                        aria-pressed={showRealScaleOverlay}
                        data-display-real-scale-toggle="true"
                        className={
                          showRealScaleOverlay
                            ? 'h-6 gap-1 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
                            : 'h-6 gap-1 border-border bg-transparent px-2 text-[12px] font-medium text-muted-foreground hover:text-foreground'
                        }
                        title={t('viewport.realScale.toggleTip')}
                        onClick={() => setShowRealScaleOverlay(prev => !prev)}
                      >
                        <Icon name="straighten" small className="size-[16px]" />
                        <span>{t('viewport.realScale.toggle')}</span>
                      </Button>
                    </div>
                    {setRealScaleReference && (
                      <div
                        className="flex flex-wrap items-center gap-1"
                        role="group"
                        aria-label={t('viewport.realScale.silhouetteGroupAria')}
                        data-display-real-scale-silhouettes="true"
                      >
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          aria-pressed={showRealScaleOverlay && realScaleReference === 'none'}
                          data-display-real-scale-ref="none"
                          className={
                            showRealScaleOverlay && realScaleReference === 'none'
                              ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
                              : 'h-7 border-border bg-transparent px-2 text-[12px] font-medium text-muted-foreground hover:text-foreground'
                          }
                          onClick={() => {
                            setShowRealScaleOverlay(true);
                            setRealScaleReference('none');
                          }}
                        >
                          {t('viewport.realScale.ref.none')}
                        </Button>
                        {REAL_SCALE_REFERENCE_PRESETS.map(preset => {
                          const active = showRealScaleOverlay && realScaleReference === preset.id;
                          const copy = realScalePresetCopy[preset.id];
                          return (
                            <Button
                              key={preset.id}
                              type="button"
                              size="xs"
                              variant="outline"
                              aria-pressed={active}
                              data-display-real-scale-ref={preset.id}
                              title={t(copy.tipKey)}
                              className={
                                active
                                  ? 'h-7 border-primary bg-primary/20 px-2 text-[12px] font-semibold text-[var(--studio-accent-text)] hover:bg-primary/25'
                                  : 'h-7 border-border bg-transparent px-2 text-[12px] font-medium text-muted-foreground hover:text-foreground'
                              }
                              onClick={() => {
                                if (active) {
                                  setRealScaleReference('none');
                                } else {
                                  setShowRealScaleOverlay(true);
                                  setRealScaleReference(preset.id);
                                }
                              }}
                            >
                              {t(copy.labelKey)}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
                {inspection && (
                  <div className="display-section display-section-divider">
                    <Suspense fallback={null}><NamedInspectionViews inspection={inspection} selectedKeys={inspection.selectedKeys} /></Suspense>
                  </div>
                )}
                {onCommitDoc && (
                  <div className="display-section display-section-divider" data-doc-display-states="true">
                    <div className="display-section-head">
                      <span className="display-section-title">{t('v0524.displayStates.title')}</span>
                      {(docDisplayStates.activeId !== null || docDisplayStates.states.length > 0 || displayMode !== 'shaded-with-edges') && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-display-state-reset="true"
                          disabled={docDisplayStates.activeId === null && displayMode === 'shaded-with-edges'}
                          className="h-6 shrink-0 px-1.5 text-[11.5px] text-muted-foreground hover:text-foreground disabled:opacity-45"
                          onClick={() => {
                            if (docDisplayStates.activeId !== null) {
                              onCommitDoc(activateNamedDisplayStateOnDoc(doc, null).doc);
                            }
                            if (displayMode !== 'shaded-with-edges') {
                              selectDisplayMode('shaded-with-edges');
                            }
                          }}
                        >
                          {t('v0524.displayStates.resetDefault')}
                        </Button>
                      )}
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Input
                        type="text"
                        value={displayStateDraft}
                        placeholder={t('v0524.displayStates.namePlaceholder')}
                        aria-label={t('v0524.displayStates.namePlaceholder')}
                        data-display-state-input="true"
                        className="h-7 min-w-0 flex-1 px-2 text-[12px]"
                        onKeyDown={event => {
                          event.stopPropagation();
                          if (event.key === 'Enter' && displayStateDraft.trim()) {
                            const saved = saveNamedDisplayStateOnDoc(doc, displayStateDraft, { displayMode });
                            onCommitDoc(saved.doc);
                            setDisplayStateDraft('');
                          }
                        }}
                        onChange={event => setDisplayStateDraft(event.target.value)}
                      />
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-display-state-save="true"
                        className="h-7 shrink-0 whitespace-nowrap px-2.5 text-[11.5px]"
                        onClick={() => {
                          const saved = saveNamedDisplayStateOnDoc(doc, displayStateDraft, { displayMode });
                          onCommitDoc(saved.doc);
                          setDisplayStateDraft('');
                        }}
                      >
                        {t('v0524.displayStates.saveCurrent')}
                      </Button>
                    </div>
                    {docDisplayStates.states.length === 0 ? (
                      <p className="text-[11.5px] text-muted-foreground" data-display-state-empty="true">
                        {t('v0524.displayStates.empty')}
                      </p>
                    ) : (
                      <div className="flex flex-col gap-1" role="list" aria-label={t('v0524.displayStates.title')}>
                        {docDisplayStates.states.map(state => {
                          const stateMode = readDisplayModeFromState(state);
                          const isActive = isDisplayStateActiveForMode(docDisplayStates.activeId, state, effectiveDisplayMode);
                          const modeLabel = stateMode
                            ? t(
                              SHADING_STYLE_TILES.find(m => m.value === stateMode)?.shortKey
                                ?? MATCAP_SWATCHES.find(m => m.value === stateMode)?.shortKey
                                ?? DISPLAY_MODE_I18N[stateMode],
                            )
                            : null;
                          return (
                            <div
                              key={state.id}
                              role="listitem"
                              className="flex items-center justify-between gap-1.5 rounded-md border border-border/60 bg-background/60 px-1.5 py-1"
                              data-display-state-row={state.id}
                              data-display-state-mode={stateMode ?? undefined}
                            >
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                aria-pressed={isActive}
                                data-display-state-activate={state.id}
                                className={`h-6 flex-1 justify-start gap-1.5 truncate px-1.5 text-[12px] ${
                                  isActive
                                    ? 'border border-primary/70 bg-primary/20 font-semibold text-[var(--studio-accent-text)]'
                                    : 'text-foreground hover:bg-secondary/70'
                                }`}
                                onClick={() => {
                                  // Always restore the clicked display state and its saved shading mode on 1st click (#644, #754).
                                  const next = activateNamedDisplayStateOnDoc(doc, state.id);
                                  const targetMode = next.displayMode ?? stateMode;
                                  if (targetMode) {
                                    selectDisplayMode(targetMode, { preserveActiveDisplayState: true });
                                  }
                                  onCommitDoc(next.doc);
                                }}
                              >
                                <span className="truncate">{state.name}</span>
                                {modeLabel && (
                                  <span className="shrink-0 rounded bg-muted/70 px-1 py-0.5 text-[10px] font-normal text-muted-foreground">
                                    {modeLabel}
                                  </span>
                                )}
                                {isActive && (
                                  <span className="ml-auto shrink-0 text-[10.5px] opacity-90">
                                    {t('v0524.displayStates.active')}
                                  </span>
                                )}
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                aria-label={t('v0524.displayStates.delete')}
                                title={t('v0524.displayStates.delete')}
                                data-display-state-delete={state.id}
                                className="h-6 w-6 shrink-0 p-0 text-muted-foreground hover:text-destructive"
                                onClick={() => onCommitDoc(removeNamedDisplayStateOnDoc(doc, state.id))}
                              >
                                <Icon name="close" small />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="display-section">
                  <div className="display-section-title">{t('viewport.display.cameraInput')}</div>
                  <div className="display-section-grid">
                    {wheelZoom && <Button size="sm" variant={wheelZoom.enabled ? 'outline' : 'ghost'} className={wheelZoom.enabled ? 'border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : undefined} aria-label={t('viewport.display.reverseWheelZoom')} aria-pressed={wheelZoom.enabled}
                      title={t('vdc.tip.reverseWheel')}
                      onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys}
                      onClick={() => sketchCameraAction(() => wheelZoom.set(!wheelZoom.enabled))}>{t('viewport.display.reverseWheelZoom')}</Button>}
                    {wheelZoom && !wheelZoom.persistent && <span className="cad-scope-row muted small" role="status" aria-label={t('vdc.aria.wheelZoomPref')}>{t('viewport.display.sessionOnly')} <InfoTip title={t('viewport.display.sessionOnly')} desc={t('vdc.desc.sessionOnly')} auditId="wheel-zoom-session-only" /></span>}
                    {navigationPreferences && <Button size="sm" variant="ghost" aria-label={t('vdc.aria.navigationPrefs')}
                      title={t('vdc.tip.navigation')}
                      onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys}
                      onClick={() => navigationPreferences.open()}>{t('viewport.display.navigationLabel', { label: navigationPreferences.presetLabel })}</Button>}
                    {mouseGesturePreferences && <Button size="sm" variant="ghost" aria-label={t('vdc.aria.mouseGesturePrefs')}
                      title={t('vdc.tip.mouseGestures')}
                      onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys}
                      onClick={() => mouseGesturePreferences.open()}>{t('viewport.display.mouseGesturesLabel', { label: mouseGesturePreferences.label })}</Button>}
                    {quickMeasurement && <Button size="sm" variant={quickMeasurement.enabled ? 'outline' : 'ghost'} className={quickMeasurement.enabled ? 'border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : undefined} aria-label={t('viewport.display.quickMeasurement')} aria-pressed={quickMeasurement.enabled}
                      title={t('vdc.tip.quickMeasure')}
                      onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys}
                      onClick={() => quickMeasurement.set(!quickMeasurement.enabled)}>{t('viewport.display.quickMeasurement')}</Button>}
                    {quickMeasurement && !quickMeasurement.persistent && <span className="cad-scope-row muted small" role="status" aria-label={t('vdc.aria.quickMeasurePref')}>{t('viewport.display.sessionOnly')} <InfoTip title={t('viewport.display.sessionOnly')} desc={t('vdc.desc.sessionOnly')} auditId="quick-measurement-session-only" /></span>}
                  </div>
                </div>
                {(sketchReopenCamera || autoScaleSketchOnFirstDimension || sketchAlignmentGuides) && (
                  <details className="display-section display-sketch-details" open={sketching}>
                    <summary className="display-section-title" aria-label={t('viewport.display.sketchSection')}>{sketching ? t('viewport.display.sketchActive') : t('viewport.display.sketchSection')}</summary>
                    <div className="display-section-grid">
                      {sketchReopenCamera && <Button size="sm" variant={sketchReopenCamera.enabled ? 'outline' : 'ghost'} className={sketchReopenCamera.enabled ? 'border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : undefined} aria-label={t('viewport.display.autoFrameSketches')} aria-pressed={sketchReopenCamera.enabled}
                        title={t('vdc.tip.autoFrameSketches')}
                        onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys}
                        onClick={() => sketchCameraAction(() => sketchReopenCamera.set(!sketchReopenCamera.enabled))}>{t('viewport.display.autoFrameSketches')}</Button>}
                      {sketchReopenCamera && !sketchReopenCamera.persistent && <span className="cad-scope-row muted small" role="status" aria-label={t('vdc.aria.sketchCameraPref')}>{t('viewport.display.sessionOnly')} <InfoTip title={t('viewport.display.sessionOnly')} desc={t('vdc.desc.sessionOnly')} auditId="sketch-camera-session-only" /></span>}
                      {autoScaleSketchOnFirstDimension && <Button size="sm" variant={autoScaleSketchOnFirstDimension.enabled ? 'outline' : 'ghost'} className={autoScaleSketchOnFirstDimension.enabled ? 'border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : undefined} aria-label={t('viewport.display.autoScaleFirstDim')} aria-pressed={autoScaleSketchOnFirstDimension.enabled}
                        title={t('vdc.tip.autoScaleFirstDim')}
                        onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys}
                        onClick={() => autoScaleSketchOnFirstDimension.set(!autoScaleSketchOnFirstDimension.enabled)}>{t('viewport.display.autoScaleFirstDim')}</Button>}
                      {autoScaleSketchOnFirstDimension && !autoScaleSketchOnFirstDimension.persistent && <span className="cad-scope-row muted small" role="status" aria-label={t('vdc.aria.sketchFirstDimPref')}>{t('viewport.display.sessionOnly')} <InfoTip title={t('viewport.display.sessionOnly')} desc={t('vdc.desc.sessionOnly')} auditId="sketch-first-dim-autoscale-session-only" /></span>}
                      {sketchAlignmentGuides && <Button size="sm" variant={sketchAlignmentGuides.enabled ? 'outline' : 'ghost'} className={sketchAlignmentGuides.enabled ? 'border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : undefined} aria-label={t('viewport.display.alignmentGuides')} aria-pressed={sketchAlignmentGuides.enabled}
                        title={t('vdc.tip.alignmentGuides')}
                        onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys}
                        onClick={() => sketchAlignmentGuides.set(!sketchAlignmentGuides.enabled)}>{t('viewport.display.alignmentGuides')}</Button>}
                      {sketchAlignmentGuides && !sketchAlignmentGuides.persistent && <span className="cad-scope-row muted small" role="status" aria-label={t('vdc.aria.sketchAlignPref')}>{t('viewport.display.sessionOnly')} <InfoTip title={t('viewport.display.sessionOnly')} desc={t('vdc.desc.sessionOnly')} auditId="sketch-alignment-guides-session-only" /></span>}
                    </div>
                  </details>
                )}
                {(developerLabs || quickstartOnStartup) && (
                  <div className="display-section">
                    <div className="display-section-title">{t('viewport.display.workspaceSection')}</div>
                    <div className="display-section-grid">
                      {quickstartOnStartup && (
                        <Button
                          size="sm"
                          variant={quickstartOnStartup.enabled ? 'outline' : 'ghost'}
                          className={quickstartOnStartup.enabled ? 'border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : undefined}
                          aria-label={t('viewport.display.quickstartStartup')}
                          aria-pressed={quickstartOnStartup.enabled}
                          title={t('viewport.display.quickstartStartupTip')}
                          onPointerDown={event => event.preventDefault()}
                          onKeyDown={keepViewToggleKeys}
                          onClick={() => quickstartOnStartup.set(!quickstartOnStartup.enabled)}
                        >
                          {t('viewport.display.quickstartStartup')}
                        </Button>
                      )}
                      {developerLabs && (
                        <Button
                          size="sm"
                          variant={developerLabs.enabled ? 'outline' : 'ghost'}
                          className={developerLabs.enabled ? 'border-primary/60 bg-primary/15 font-semibold text-foreground hover:bg-primary/20' : undefined}
                          aria-label={t('viewport.display.developerLabs')}
                          aria-pressed={developerLabs.enabled}
                          title={t('viewport.display.developerLabsTip')}
                          onPointerDown={event => event.preventDefault()}
                          onKeyDown={keepViewToggleKeys}
                          onClick={() => developerLabs.set(!developerLabs.enabled)}
                        >
                          {t('viewport.display.developerLabs')}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        </div>}
    {section && !rendering && <SectionBar vertexMove={vertexMove} sectionExclusion={sectionExclusion} section={section} documentSession={documentSession} setSection={setSection} hatch={sectionHatchOn} setHatch={setSectionHatchOn} outline={sectionOutlineOn} setOutline={setSectionOutlineOn} outlineColor={sectionOutlineColor} setOutlineColor={setSectionOutlineColor} outlineWidth={sectionOutlineWidth} setOutlineWidth={setSectionOutlineWidth} box={sectionBox} facePick={sectionFacePick} setFacePick={setSectionFacePick} onSketch={sketchSection} eye={cameraEye} onProblem={reportSectionProblem} units={doc.drawing?.units} />}
    {toolsOpen && (
      <div className="card viewport-tools-popover" role="dialog" aria-label={t('vdc.aria.toolsPopover')}>
        <div className="viewport-tools-row">
          <span className="viewport-tools-label">{t('viewport.tools.snapUnits')}</span>
          <Button size="sm" variant="secondary" className="chip snap min-w-[92px] justify-center whitespace-nowrap" aria-label={t('viewport.gridSnap.aria')} data-tip={t('view.gridSnapTip')} data-tip-desc={t('view.gridSnapDesc')}
            onClick={cycleSnapStep}>
            <Icon name="adjust" small />{snapStep ? t('viewport.gridSnap.on', { step: formatGridStepInUnit(snapStep, doc.drawing?.units) }) : t('viewport.gridSnap.off')}
          </Button>
          {contactStop && <ContactStopToolbarChip controller={contactStop} doc={doc} onCommitDoc={onCommitDoc} />}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="chip mono"
            data-doc-unit-toggle="true"
            aria-label={t('viewport.tools.unitToggleAria')}
            data-tip={t('viewport.tools.unitToggleTip')}
            data-tip-desc={t('viewport.tools.unitToggleDesc')}
            onClick={() => {
              const nextUnit = doc.drawing?.units === 'inch' ? 'mm' : 'inch';
              onCommitDoc?.({ ...doc, drawing: { ...readDrawing(doc.drawing), units: nextUnit } });
            }}
          >
            {doc.drawing?.units === 'inch' ? 'in' : 'mm'}
          </Button>
        </div>
        {!rendering && (
          <div className="viewport-tools-row">
            <span className="viewport-tools-label">{t('ribbon.inspectTip')}</span>
            <Button size="sm" variant={analysis === 'zebra' ? 'default' : 'ghost'} aria-label={t('vdc.aria.zebra')} className={analysis === 'zebra' ? 'on' : ''} data-tip={t('view.zebraTip')}
              data-tip-desc={t('view.zebraDesc')}
              onClick={() => { setMapHover(null); setMouldSpread(0); setAnalysis(a => a === 'zebra' ? null : 'zebra'); }}>
              {t('viewport.tools.zebra')}
            </Button>
            <Button size="sm" variant={analysis === 'curvature' ? 'default' : 'ghost'} aria-label={t('vdc.aria.curvature')} className={analysis === 'curvature' ? 'on' : ''} data-tip={t('view.curvatureTip')}
              data-tip-desc={t('view.curvatureDesc')}
              onClick={() => { setMapHover(null); setMouldSpread(0); setAnalysis(a => a === 'curvature' ? null : 'curvature'); }}>
              {t('viewport.tools.curv')}
            </Button>
            <Button size="sm" variant={analysis === 'draft' || analysis === 'overhang' ? 'default' : 'ghost'} aria-label={t('vdc.aria.surfaceAnalysis')} className={analysis === 'draft' || analysis === 'overhang' ? 'on' : ''} data-tip={analysis === 'draft' ? t('view.draftTip') : analysis === 'overhang' ? t('view.overhangTip') : t('view.draftOverhangTip')}
              data-tip-desc={t('view.draftOverhangDesc')}
              onClick={() => { setMapHover(null); setMouldSpread(0); setAnalysis(a => a === 'draft' ? (printing ? 'overhang' : null) : a === 'overhang' ? null : 'draft'); }}>
              {analysis === 'overhang' ? t('viewport.tools.overhang') : t('viewport.tools.draft')}
            </Button>
            {viewBackend === 'webgl2' ? (
              <Button size="sm" variant="ghost" aria-label={t('vdc.aria.analysisMap')} disabled data-tip={t('view.analysisMapTip')} data-tip-desc={t('view.analysisMapWebglDesc')}>{t('viewport.tools.maps')}</Button>
            ) : (
              <Button size="sm" variant={mapKind ? 'default' : 'ghost'} aria-label={t('vdc.aria.analysisMap')} className={mapKind ? 'on' : ''} data-tip={t('view.analysisMapTip')} data-tip-desc={t('view.analysisMapCycleDesc')}
                onClick={() => { setMapHover(null); setMouldSpread(0); const pull = !!doc.mould?.pull; setMapKind(k => k === null ? 'thickness' : k === 'thickness' ? (pull ? 'draft' : 'access') : k === 'draft' ? 'access' : k === 'access' ? (pull ? 'parting' : null) : k === 'parting' ? 'halves' : null); }}>
                {mapKind === 'thickness' ? t('viewport.tools.thickness') : mapKind === 'draft' ? t('viewport.tools.draft') : mapKind === 'access' ? t('viewport.tools.access') : mapKind === 'parting' ? t('viewport.tools.parting') : mapKind === 'halves' ? t('viewport.tools.halves') : t('viewport.tools.maps')}
              </Button>
            )}
          </div>
        )}
      </div>
    )}
    {sketchCameraProblem?.doc === doc && <span className="muted small" role="status" aria-label={t('vdc.aria.sketchCameraInput')}>{sketchCameraProblem.message}</span>}
    {sectionProblem?.doc === doc && (
      <div className="card section-problem-toast" data-section-problem-toast="true" role="status">
        {sectionProblem.reason === SECTION_SPAN_UNAVAILABLE ? t('sectionBar.spanUnavailable') : sectionProblem.reason}
      </div>
    )}
        </div>
        <div className="corner-right-strip" data-corner-right-strip="true">
        <div className="card views [&>button]:h-[32px] [&>button]:text-[12.5px] [&>button]:px-2" role="group" aria-label={t('viewport.viewsGroup')}>
          <Button size="sm" variant={displayOpen || isIsolated || peekHiddenActive || showRealScaleOverlay || displayMode !== 'shaded-with-edges' ? 'default' : 'ghost'} aria-label={t('viewport.displayAndPreviews')} aria-expanded={displayOpen} className={displayOpen || isIsolated || peekHiddenActive || showRealScaleOverlay || displayMode !== 'shaded-with-edges' ? 'on' : ''}
            title={t('viewport.displayTip')} onClick={() => setDisplayOpen(o => { if (!o) { setSelectOpen(false); setToolsOpen(false); } return !o; })}>{t('viewport.display')}</Button>
          {([
            ['iso', 'viewport.viewIso'],
            ['top', 'viewport.viewTop'],
            ['front', 'viewport.viewFront'],
            ['right', 'viewport.viewRight'],
          ] as const).map(([v, labelKey]) => (
            <Button size="sm" variant="ghost" key={v} onClick={() => viewport.current?.setView(v)}>{t(labelKey)}</Button>
          ))}
          {sketching && <Button size="sm" variant="ghost" aria-label={t('viewport.normalToSketch')} title={t('viewport.normalToSketch')}
            onClick={() => viewport.current?.faceActiveSketch()}><Icon name="filter_center_focus" small /></Button>}
          {sketching && fitActiveSketch && <Button size="sm" variant="ghost" aria-label={t('viewport.lookAtAndFitSketch')} title={t('viewport.lookAtAndFitSketchTip')}
            onPointerDown={event => event.preventDefault()} onKeyDown={keepViewToggleKeys} onClick={() => sketchCameraAction(fitActiveSketch)}><Icon name="my_location" small /></Button>}
          <Button size="sm" variant="ghost" onClick={() => viewport.current?.fit()} title={frameAllTitle}><Icon name="fit_screen" small /></Button>
          <Button size="sm" variant={section ? 'default' : 'ghost'} className={section ? 'on' : ''} aria-label={t('viewport.sectionView')} data-tip={t('viewport.sectionView')} data-tip-desc={t('viewport.sectionViewDesc')}
            onClick={toggleSection}>
            <Icon name="cad-split" small /></Button>

          <Button size="sm" variant={ortho ? 'default' : 'ghost'} aria-pressed={ortho} className={ortho ? 'on' : ''}
            onKeyDown={keepViewToggleKeys} onClick={() => viewport.current?.toggleOrtho()}>{t('viewport.ortho')}</Button>
          {(!rendering || viewBackend === 'webgl2') && <Button size="sm" variant={aoActive ? 'default' : 'ghost'}
            aria-pressed={aoActive} disabled={!aoAvailable} className={aoActive ? 'on' : ''}
            title={aoAvailable ? t('viewport.aoTip') : t('viewport.aoRequiresShaded')}
            onKeyDown={keepViewToggleKeys} onClick={() => setAo(v => !v)}>AO</Button>}
          <Button size="sm" variant="ghost" onClick={() => setTheme(v => v === 'dark' ? 'light' : 'dark')} title={t('viewport.toggleThemeTip')} aria-label={t('viewport.toggleThemeAria')}><Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} small /></Button>
        </div>
        {(doc.instances?.length ?? 0) > 0 && <ExplodeButton store={explodeStore} />}
        {!sketching && (
          <Button size="sm" variant="secondary" className="chip snap" aria-label={t('viewport.selectionFilter')} data-tip={t('viewport.selectionFilter')} data-tip-desc={t('viewport.selectionFilterDesc')}
            onClick={cyclePickFilter}>
            <Icon name="ads_click" small />{t(({ all: 'viewport.pickAll', face: 'viewport.pickFaces', edge: 'viewport.pickEdges', vertex: 'viewport.pickVertices', body: 'viewport.pickBodies' } as const)[pickFilter])}</Button>
        )}
        {!sketching && setDragSelectMode && selectionCtx && (
          <Button
            size="sm"
            variant={selectOpen || dragSelectMode === 'lasso' ? 'default' : 'secondary'}
            className={`chip snap${selectOpen || dragSelectMode === 'lasso' ? ' on' : ''}`}
            data-select-menu-trigger="true"
            aria-label={t('viewport.selectMenu')}
            aria-expanded={selectOpen}
            data-tip={t('viewport.selectMenu')}
            data-tip-desc={t('viewport.selectMenuDesc')}
            onClick={() => setSelectOpen(o => { if (!o) { setDisplayOpen(false); setToolsOpen(false); } return !o; })}
          >
            <Icon name={dragSelectMode === 'lasso' ? 'lasso_select' : 'select_box'} small />
            {dragSelectMode === 'lasso' ? t('viewport.lasso') : t('viewport.select')}
          </Button>
        )}
        <Button
          size="sm"
          variant={toolsOpen || !!analysis || !!mapKind || !!contactStop?.enabled || !!doc.contactSets?.enabled ? 'default' : 'secondary'}
          className={`chip snap${toolsOpen || !!analysis || !!mapKind || !!contactStop?.enabled || !!doc.contactSets?.enabled ? ' on' : ''}`}
          data-viewport-tools-trigger="true"
          aria-label={t('viewport.snapInspectAria')}
          aria-expanded={toolsOpen}
          data-tip={t('viewport.snapInspect')}
          data-tip-desc={t('viewport.snapInspectDesc')}
          onClick={() => setToolsOpen(o => { if (!o) { setDisplayOpen(false); setSelectOpen(false); } return !o; })}
        >
          <Icon name="adjust" small />
          {analysis ? (analysis === 'zebra' ? t('viewport.tools.zebra') : analysis === 'draft' ? t('viewport.tools.draft') : analysis === 'curvature' ? t('viewport.tools.curv') : t('viewport.tools.overhang'))
            : mapKind ? (mapKind === 'thickness' ? t('viewport.tools.thickness') : mapKind === 'draft' ? t('viewport.tools.draft') : mapKind === 'access' ? t('viewport.tools.access') : mapKind === 'parting' ? t('viewport.tools.parting') : mapKind === 'halves' ? t('viewport.tools.halves') : t('viewport.tools.maps'))
            : snapStep ? formatGridStepInUnit(snapStep, doc.drawing?.units) : t('viewport.gridSnap.off')}
        </Button>
        </div>
      </div></Profiler>;
}
