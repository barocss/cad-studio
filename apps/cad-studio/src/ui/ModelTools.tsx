import { memo, useCallback, useEffect, useRef, useState, type Dispatch, type DragEvent, type MouseEvent, type PointerEvent, type ReactNode, type SetStateAction, type WheelEvent } from 'react';
import { commands, type Command, type Ctx } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import { SKETCH_CONSTRAINT_PRESETS, type SketchConstraintPreset } from '../sketch/sketchRibbonDof';
import type { CanvasVectorTool } from '../sketch/canvasVectorNetwork';
import type { SurfaceAnalysis } from '../viewport/AnalysisPanel';
import { classifyCommandPrereq } from '../app/commandPrereq';
import { studioCommandAvailability } from '../app/starterCatalogs';
import { extrudeRailHelp } from '../app/extrudeRailHelp';
import { FILLET_LAUNCHER } from '../app/filletFamily';
import { resolveStudioCommand } from '../app/directFaceRevolve';
import { BOOLEAN_COMMANDS, CONSTRUCTION_PLANE_COMMANDS } from '../app/modelRail';
import { DOMAIN_RIBBON_GROUPS, PARTS_HARDWARE_SPLITS, PARTS_MECHANISM_SPLITS, PARTS_SPLITS, SOLID_CREATE_DIRECT_IDS, SOLID_RIB_SPLIT, SOLID_EXTRUDE_SPLIT, SOLID_FACE_SPLIT, SOLID_FILLET_SPLIT, SOLID_LOFT_SPLIT, SOLID_SWEEP_SPLIT, SOLID_MODIFY_DIRECT_IDS, SOLID_PRIMITIVE_IDS, SOLID_SKETCH_SPLIT, SOLID_THREAD_ID, SOLID_DOME_ID, SOLID_KNURL_ID, SOLID_TRANSFORM_SPLIT, resolveCommandsById, partitionDesignDomains, type DesignRibbonDomainId, type DomainRibbonItem, type RibbonSplitSpec } from '../app/designRibbonDomains';
import { SKETCH_TOOL_GROUPS, switchTool, TOOLS } from '../app/sketchControls';
import { getShortcutLabel, getSketchToolShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { GROUP_COMMANDS, TOOL_GROUPS } from '../app/studioConstants';
import { useExclusivePopover } from '../app/popoverBus';
import { PillDivider } from '@/components/ui/toolbar-pill';
import type { DomainPackId, ManufactureTab, StudioWorkspace } from '../app/workspaceIa';
import { useSimulatePanelSession } from '../app/workspacePanelSession';
import type { SketchState, SketchTool } from '../viewport/Viewport';
import type { DesignPluginTab } from './designPluginsModel';
import { Icon, ShortcutKeys } from './atoms';
import { commandIconName } from './commandIcons';
import { CommandButtons, ToolButton, commandStates } from './ToolButton';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { localizedCommandTooltipLabel, localizedRibbonLabel } from './commandI18n';
import {
  DOMAIN_I18N_KEY,
  DOMAIN_DESC_I18N_KEY,
  RIBBON_GROUP_I18N_KEY,
  SPLIT_SECTION_TITLE_I18N_KEY,
  SKETCH_LAUNCH_FEATURE_IDS,
  RIBBON_EXTRA_COMMANDS,
  SKETCH_LAUNCH_FEATURES,
  SKETCH_TOOL_SHORT_LABEL,
  SKETCH_CREATE_SHORT_LABEL,
  RIBBON_SCROLL_STEP_PX,
  RIBBON_OVERFLOW_TOLERANCE_PX,
  INITIAL_RIBBON_SCROLL_STATE,
  RibbonFlyoutPortal,
} from './modelToolsRibbonPortal';

interface ModelToolsProps {
  workspace?: StudioWorkspace;
  inspectMode?: boolean;
  initialDomain?: DesignRibbonDomainId;
  sketch: SketchState | null;
  setSketch: Dispatch<SetStateAction<SketchState | null>>;
  canvasVectorMode?: CanvasVectorTool | null;
  onClearCanvasVectorMode?(): void;
  onSelectSketchTool?(tool: SketchTool): void;
  onToggleConstruction?(): void;
  clearSketchProfile(): void;
  onFinishSketch?(): void;
  finishSketchDisabled?: boolean;
  sketchWorkspace: {
    request(event: MouseEvent<HTMLButtonElement>): void;
    rememberFocus(event: PointerEvent<HTMLButtonElement>): void;
  };
  command: {
    ctx: Ctx; current: boolean; activeId: string | null; startTool(command: Command): void;
    toolDragStart(command: Command, event: DragEvent): void; toolDragEnd(command: Command, event: DragEvent): void;
    onClearPickNotice?(): void;
    sheetUnfolded3D?: boolean;
  };
  panels: {
    bomOpen: boolean; setBomOpen: Dispatch<SetStateAction<boolean>>;
    rebuildOpen: boolean; setRebuildOpen: Dispatch<SetStateAction<boolean>>;
    variantsOpen: boolean; setVariantsOpen: Dispatch<SetStateAction<boolean>>;
    parametersOpen?: boolean; onToggleParameters?(): void;
  };
  domainPacks?: {
    active: ReadonlySet<DomainPackId>;
    toggle(id: DomainPackId): void;
  };
  openPalette?(): void;
  assembleActions?: {
    insertPartActive?: boolean;
    openInsertPart?(): void;
    mateActive?: boolean;
    openMate?(): void;
    stepsActive?: boolean;
    openSteps(): void;
    toggleClearance(): void;
    clearanceActive: boolean;
  };
  referenceCanvases?: {
    count: number;
    hasSelection: boolean;
    addFromFile(file: File): void;
  };
  variantsLauncher?: {
    open: boolean;
    visible: boolean;
    disabled?: boolean;
    onOpen(): void;
  };
  surfaceAnalysis?: {
    active: SurfaceAnalysis | null;
    onSelect(mode: SurfaceAnalysis | null): void;
  };
  sectionAnalysis?: {
    readonly active: boolean;
    readonly available?: boolean;
    readonly onToggle: () => void;
  };
  carveAction?: {
    active: boolean;
    onOpen(): void;
  };
  tpmsLatticeAction?: {
    active: boolean;
    onOpen(): void;
  };
  designPluginsAction?: {
    readonly activeTab: DesignPluginTab | null;
    readonly onOpen: (tab: DesignPluginTab) => void;
  };
  manufactureControls?: {
    readonly tab: ManufactureTab;
    readonly onTab?: (tab: ManufactureTab) => void;
    readonly onExport3mf?: () => void;
    readonly onExportStl?: () => void;
  };
  simulateControls?: {
    readonly mode?: 'fea' | 'dynamics' | 'forming' | 'twin';
    readonly onMode?: (mode: 'fea' | 'dynamics' | 'forming' | 'twin') => void;
    readonly onSolve?: () => void;
  };
}

const GROUP_BY_NAME: Record<(typeof TOOL_GROUPS)[number], readonly Command[]> = {
  create: GROUP_COMMANDS[0] ?? [],
  modify: GROUP_COMMANDS[1] ?? [],
  pattern: GROUP_COMMANDS[2] ?? [],
  combine: GROUP_COMMANDS[3] ?? [],
  inspect: GROUP_COMMANDS[4] ?? [],
};

const BOOLEAN_ID_SET = new Set<string>(BOOLEAN_COMMANDS.map(c => c.id));

const findCmd = (id: string) => {
  if (id === 'fillet') return FILLET_LAUNCHER;
  const raw = commands.find(c => c.id === id) ?? RIBBON_EXTRA_COMMANDS.find(c => c.id === id);
  return raw ? resolveStudioCommand(raw) : undefined;
};

const SKETCH_CMD = findCmd('sketch')!;
const SOLID_CREATE_DIRECT_CMDS = resolveCommandsById(SOLID_CREATE_DIRECT_IDS);
const SOLID_PRIMITIVE_CMDS = resolveCommandsById(SOLID_PRIMITIVE_IDS);
const SOLID_MODIFY_DIRECT_CMDS = resolveCommandsById(SOLID_MODIFY_DIRECT_IDS);
const SOLID_THREAD_CMD = findCmd(SOLID_THREAD_ID);
const SOLID_DOME_CMD = findCmd(SOLID_DOME_ID);
const SOLID_KNURL_CMD = findCmd(SOLID_KNURL_ID);


function resolveSplitCommands(spec: RibbonSplitSpec): { primary: Command | undefined; items: Command[] } {
  const primary = findCmd(spec.primaryId);
  const items = spec.menuIds
    .map(findCmd)
    .filter((c): c is Command => Boolean(c));
  return { primary, items };
}

interface SplitToolButtonProps {
  spec: RibbonSplitSpec;
  ctx: Ctx;
  current: boolean;
  activeId: string | null;
  openMenu: string | null;
  showPrimaryLabel?: boolean;
  unlocked?: boolean;
  onToggleMenu(id: string): void;
  onStartPrimary(cmd: Command, event: MouseEvent<HTMLButtonElement>): void;
  onPrimaryPointerDown?(event: PointerEvent<HTMLButtonElement>): void;
  onStartFromMenu(cmd: Command, event: MouseEvent<HTMLButtonElement>): void;
  toolDragStart(command: Command, event: DragEvent): void;
  toolDragEnd(command: Command, event: DragEvent): void;
}

function SplitToolButton({
  spec,
  ctx,
  current,
  activeId,
  openMenu,
  showPrimaryLabel = false,
  stacked = false,
  unlocked = false,
  onToggleMenu,
  onStartPrimary,
  onPrimaryPointerDown,
  onStartFromMenu,
  toolDragStart,
  toolDragEnd,
}: SplitToolButtonProps & { stacked?: boolean }) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const t = useStudioT();
  const { primary, items } = resolveSplitCommands(spec);
  if (!primary) return null;
  const isOpen = openMenu === spec.id;
  const activeMenuItem = items.find(item => item.id === activeId);
  const displayedCmd = activeMenuItem ?? primary;
  const help = displayedCmd.id === 'extrude' ? extrudeRailHelp(ctx, current) : undefined;
  const available = help ?? studioCommandAvailability(displayedCmd, ctx);
  const menuHandlers = { onStart: onStartFromMenu, onDragStart: toolDragStart, onDragEnd: toolDragEnd };

  return (
    <div ref={anchorRef} className={'rail-flyout-anchor ribbon-split-group' + (stacked ? ' ribbon-split-tile' : '')} data-split-id={spec.id}>
      <ToolButton
        c={displayedCmd}
        ok={available.ok}
        reason={available.ok ? '' : available.reason}
        prereq={available.ok || !('prereq' in available) ? undefined : available.prereq}
        on={activeId === displayedCmd.id}
        showLabel={showPrimaryLabel}
        stacked={stacked}
        unlocked={unlocked}
        displayLabel={stacked ? localizedRibbonLabel(displayedCmd, t) : undefined}
        focusHelp={!!help}
        helpText={help?.description}
        onStart={onStartPrimary}
        onPointerDown={onPrimaryPointerDown}
        onDragStart={toolDragStart}
        onDragEnd={toolDragEnd}
      />
      {items.length > 1 && (
        <ToolIconButton
          state={isOpen ? 'on' : 'idle'}
          className="ribbon-split-caret"
          aria-expanded={isOpen}
          aria-label={t('ribbon.splitOptionsTip', { label: localizedRibbonLabel(displayedCmd, t) })}
          data-tip={t('ribbon.splitOptionsTip', { label: localizedRibbonLabel(displayedCmd, t) })}
          data-tip-desc={t('ribbon.splitOptionsTip', { label: localizedRibbonLabel(displayedCmd, t) })}
          data-tip-no-diagram="true"
          onMouseDown={e => e.preventDefault()}
          onClick={() => onToggleMenu(spec.id)}
        >
          <Icon name="expand_more" small />
        </ToolIconButton>
      )}
      <RibbonFlyoutPortal
        open={isOpen && items.length > 0}
        anchorRef={anchorRef}
        className="rail-sublist ribbon-dropdown"
        ariaLabel={t('ribbon.splitMenuAria', { label: localizedRibbonLabel(primary, t) })}
      >
        <div className="ribbon-menu-section">{SPLIT_SECTION_TITLE_I18N_KEY[spec.id] ? t(SPLIT_SECTION_TITLE_I18N_KEY[spec.id]) : spec.sectionTitle}</div>
        <CommandButtons list={items} {...commandStates(items, ctx)} activeId={activeId} showLabel showShortcut {...menuHandlers} />
      </RibbonFlyoutPortal>
    </div>
  );
}

function InspectButtons({ bomOpen, setBomOpen, rebuildOpen, setRebuildOpen, variantsOpen, setVariantsOpen, parametersOpen, onToggleParameters, showDev }: ModelToolsProps['panels'] & { showDev: boolean }) {
  const t = useStudioT();
  return <>
    {onToggleParameters && <ToolIconButton state={parametersOpen ? 'on' : 'idle'} className="model-command justify-start px-1.5" aria-label={t('mt.parametersAria')} data-inspect-parameters="true" data-tip={t('ribbon.parametersTip')} data-tip-desc={t('ribbon.parametersDesc')}
      onClick={onToggleParameters}><Icon name="tune" small /><span>{t('ribbon.parametersTip')}</span></ToolIconButton>}
    <ToolIconButton state={bomOpen ? 'on' : 'idle'} className="model-command justify-start px-1.5" aria-label={t('mt.bomAria')} data-tip={t('ribbon.bomTip')} data-tip-desc={t('ribbon.bomDesc')}
      onClick={() => setBomOpen(v => !v)}><Icon name="cad-bom" small /><span>BOM</span></ToolIconButton>
    {showDev && <ToolIconButton state={rebuildOpen ? 'on' : 'idle'} className="model-command justify-start px-1.5" aria-label={t('mt.rebuildAria')} data-tip={t('ribbon.rebuildTip')} data-tip-desc={t('ribbon.rebuildDesc')}
      onClick={() => { setBomOpen(false); setRebuildOpen(v => !v); }}><Icon name="cad-rebuild" small /><span>{t('ribbon.rebuildTip')}</span></ToolIconButton>}
    <ToolIconButton state={variantsOpen ? 'on' : 'idle'} className="model-command justify-start px-1.5" aria-label={t('mt.variantsAria')} data-tip={t('ribbon.variantsTip')} data-tip-desc={t('ribbon.variantsDesc')}
      onClick={() => setVariantsOpen(v => !v)}><Icon name="tune" small /><span>{t('ribbon.variantsTip')}</span></ToolIconButton>
  </>;
}

const preloadPaletteChunk = () => { void import('./Palette'); };

function RibbonVariantsButton({ variantsLauncher }: Pick<ModelToolsProps, 'variantsLauncher'>) {
  const t = useStudioT();
  if (!variantsLauncher?.visible) return null;
  const disabled = Boolean(variantsLauncher.disabled);
  return (
    <ToolIconButton
      state={variantsLauncher.open ? 'on' : 'idle'}
      className={'model-group-trigger ribbon-variants-btn' + (disabled ? ' opacity-45' : '')}
      disabled={disabled}
      aria-label={t('ribbon.variantsTip')}
      aria-pressed={variantsLauncher.open}
      data-tip={t('ribbon.variantsTip')}
      data-tip-key="Alt+V"
      data-tip-desc={t('ribbon.variantsExploreDesc')}
      onClick={variantsLauncher.onOpen}
    >
      <Icon name="hub" small />
      <span>{t('ribbon.variantsTip')}</span>
      <ShortcutKeys keys="Alt+V" />
    </ToolIconButton>
  );
}

const SIMULATE_RAIL_CMD_IDS = ['measure', 'interference'] as const;
const ASSEMBLE_PLACEMENT_CMD_IDS = ['place-on-face', 'align', 'snap-move', 'center-between-faces', 'distribute', 'assembly-cut'] as const;
const ASSEMBLE_INSPECT_CMD_IDS = ['interference', 'measure'] as const;
const MANUFACTURE_RAIL_BY_TAB: Readonly<Record<ManufactureTab, readonly string[]>> = Object.freeze({
  print: ['hollow', 'lattice', 'split-bed', 'measure'],
  sheet: ['sheet-plate', 'sheet-profile', 'sheet-convert', 'sheet-flange', 'sheet-bend', 'measure'],
  frame: ['frame', 'frame-member', 'frame-miter', 'gusset', 'end-cap', 'weld-bead', 'measure'],
  mould: ['draft', 'split', 'measure'],
  cam: ['hole', 'chamfer', 'fillet', 'measure'],
  cost: ['measure', 'interference'],
});

function syncClippedRibbonItems(rowEl: HTMLElement | null): void {
  if (!rowEl || typeof rowEl.getBoundingClientRect !== 'function') return;
  const rowRect = rowEl.getBoundingClientRect();
  if (rowRect.width <= 0) return;
  const parent = rowEl.parentElement;
  const leftBtn = parent?.querySelector<HTMLElement>('.ribbon-scroll-left');
  const rightBtn = parent?.querySelector<HTMLElement>('.ribbon-scroll-right');
  const returnSolidGroup = parent?.querySelector<HTMLElement>('.ribbon-return-solid-group');
  const leftBtnRect = leftBtn?.getBoundingClientRect();
  const rightBtnRect = rightBtn?.getBoundingClientRect();
  const returnGroupRect = returnSolidGroup?.getBoundingClientRect();
  const safeLeft = Math.max(
    rowRect.left,
    leftBtnRect && leftBtnRect.width > 0 ? leftBtnRect.right : rowRect.left,
    returnGroupRect && returnGroupRect.width > 0 ? returnGroupRect.right : rowRect.left,
  );
  const safeRight = rightBtnRect && rightBtnRect.width > 0
    ? Math.min(rowRect.right, rightBtnRect.left)
    : rowRect.right;

  const items = rowEl.querySelectorAll<HTMLElement>(
    ':scope > .ribbon-group > .ribbon-group-items > *, :scope > .sketch-tool-group > .sketch-tool-grid > *, :scope > button, :scope > .rail-flyout-anchor',
  );
  for (const item of items) {
    const r = item.getBoundingClientRect();
    if (r.width <= 0) continue;
    const isClipped = r.left < safeLeft - 0.5 || r.right > safeRight + 0.5;
    if (isClipped) {
      item.setAttribute('data-ribbon-clipped', 'true');
      item.setAttribute('aria-hidden', 'true');
    } else {
      item.removeAttribute('data-ribbon-clipped');
      item.removeAttribute('aria-hidden');
    }
  }

  const groups = rowEl.querySelectorAll<HTMLElement>(':scope > .ribbon-group, :scope > .sketch-tool-group');
  for (const group of groups) {
    const groupItems = group.querySelectorAll<HTMLElement>(':scope > .ribbon-group-items > *, :scope > .sketch-tool-grid > *');
    let visibleCount = 0;
    let totalLaidOut = 0;
    for (const child of groupItems) {
      if (child.getBoundingClientRect().width <= 0) continue;
      totalLaidOut++;
      if (child.getAttribute('data-ribbon-clipped') !== 'true') visibleCount++;
    }
    if (totalLaidOut > 0 && visibleCount === 0) {
      group.setAttribute('data-ribbon-clipped', 'true');
    } else {
      group.removeAttribute('data-ribbon-clipped');
    }
  }
}

function WorkspaceCommandScrollStrip({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  const t = useStudioT();
  const rowRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState<{ readonly canLeft: boolean; readonly canRight: boolean }>(INITIAL_RIBBON_SCROLL_STATE);
  const syncScroll = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setScrollState(prev => (prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }));
    syncClippedRibbonItems(el);
  }, []);
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    syncClippedRibbonItems(el);
    const rafId = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(() => syncClippedRibbonItems(rowRef.current))
      : null;
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [scrollState.canLeft, scrollState.canRight]);
  useEffect(() => {
    syncScroll();
    const el = rowRef.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncScroll) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncScroll);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncScroll);
    };
  }, [syncScroll]);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
  }, []);
  const scrollByStep = (delta: number) => {
    const el = rowRef.current;
    if (!el) return;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
    syncScroll();
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(syncScroll);
    }
    if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(syncScroll, 220);
  };
  return (
    <div
      className="ribbon-command-viewport workspace-ribbon-viewport"
      data-overflow-left={scrollState.canLeft ? '1' : '0'}
      data-overflow-right={scrollState.canRight ? '1' : '0'}
    >
      {scrollState.canLeft && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ribbon-scroll-btn ribbon-scroll-left h-full rounded-none"
          aria-label={`Scroll ${label.toLowerCase()} left`}
          data-tip={t('ribbon.scrollLeftTip')}
          onClick={() => scrollByStep(-RIBBON_SCROLL_STEP_PX)}
        >
          <Icon name="chevron_left" small />
        </Button>
      )}
      <div
        ref={rowRef}
        className="model-commands"
        role="group"
        aria-label={label}
        onScroll={syncScroll}
        onWheel={e => {
          const el = rowRef.current;
          if (!el || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
          if (el.scrollWidth <= el.clientWidth + 2) return;
          el.scrollLeft += e.deltaY;
        }}
      >
        {children}
      </div>
      {scrollState.canRight && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ribbon-scroll-btn ribbon-scroll-right h-full rounded-none"
          aria-label={`Scroll ${label.toLowerCase()} right`}
          data-tip={t('ribbon.scrollRightTip')}
          onClick={() => scrollByStep(RIBBON_SCROLL_STEP_PX)}
        >
          <Icon name="chevron_right" small />
        </Button>
      )}
    </div>
  );
}

const PRIMARY_SKETCH_PILL_TOOLS = new Set<SketchTool>(['polygon', 'rectangle', 'circle', 'arc', 'slot', 'trim', 'dimension']);
const PRIMARY_PATTERN_ORDER = ['linear-pattern', 'circular-pattern', 'curve-body-pattern', 'mirror', 'duplicate'] as const;
const CUT_PATTERN_ID_SET = new Set<string>([
  'linear-feature-pattern',
  'rectangular-feature-pattern',
  'circular-feature-pattern',
  'curve-feature-pattern',
  'fill-feature-pattern',
]);
const CUT_PATTERN_ORDER = [
  'linear-feature-pattern',
  'rectangular-feature-pattern',
  'circular-feature-pattern',
  'curve-feature-pattern',
  'fill-feature-pattern',
] as const;

function InspectCommandRail({ command, surfaceAnalysis, sectionAnalysis }: Pick<ModelToolsProps, 'command' | 'surfaceAnalysis' | 'sectionAnalysis'>) {
  const t = useStudioT();
  const { ctx, activeId, startTool, toolDragStart, toolDragEnd } = command;
  const handlers = { onStart: startTool, onDragStart: toolDragStart, onDragEnd: toolDragEnd };
  const measureCmd = findCmd('measure');
  const interferenceCmd = findCmd('interference');
  const analysisModes: readonly { id: SurfaceAnalysis; icon: string; key: 'inspect.draftAnalysis' | 'inspect.curvature' | 'inspect.zebra' }[] = [
    { id: 'draft', icon: 'architecture', key: 'inspect.draftAnalysis' },
    { id: 'curvature', icon: 'timeline', key: 'inspect.curvature' },
    { id: 'zebra', icon: 'texture', key: 'inspect.zebra' },
  ];
  const canSection = sectionAnalysis?.available ?? (ctx.bodies.length > 0 || (ctx.doc.instances?.length ?? 0) > 0);
  return (
    <div className="model-command-rail" data-rail-workspace="Inspect">
      <WorkspaceCommandScrollStrip label={t('inspect.commandsAria')}>
        {measureCmd && (() => {
          const available = measureCmd.available(ctx);
          return <ToolButton key={measureCmd.id} c={measureCmd} ok={available.ok} reason={available.ok ? '' : available.reason}
            on={activeId === measureCmd.id} showLabel {...handlers} />;
        })()}
        {sectionAnalysis && (
          <ToolIconButton
            state={sectionAnalysis.active ? 'on' : canSection ? 'idle' : 'off'}
            disabled={!sectionAnalysis.active && !canSection}
            className="model-command justify-start"
            aria-label={t('inspect.sectionView')}
            aria-pressed={sectionAnalysis.active}
            data-command-id="section-view"
            data-tip={t('inspect.sectionView')}
            data-tip-desc={t('viewport.sectionViewDesc')}
            onClick={() => sectionAnalysis.onToggle()}
          >
            <Icon name="cad-split" small />
            <span>{t('inspect.sectionView')}</span>
          </ToolIconButton>
        )}
        {interferenceCmd && (() => {
          const available = interferenceCmd.available(ctx);
          return <ToolButton key={interferenceCmd.id} c={interferenceCmd} ok={available.ok} reason={available.ok ? '' : available.reason}
            on={activeId === interferenceCmd.id} showLabel {...handlers} />;
        })()}
        {surfaceAnalysis && analysisModes.map(m => {
          const on = surfaceAnalysis.active === m.id;
          return (
            <ToolIconButton
              key={m.id}
              state={on ? 'on' : 'idle'}
              className="model-command justify-start"
              aria-label={t(m.key)}
              aria-pressed={on}
              data-tip={t(m.key)}
              onClick={() => surfaceAnalysis.onSelect(on ? null : m.id)}
            >
              <Icon name={m.icon} small />
              <span>{t(m.key)}</span>
            </ToolIconButton>
          );
        })}
      </WorkspaceCommandScrollStrip>
    </div>
  );
}

function SimulateCommandRail({ command, simulateControls, openPalette, variantsLauncher }: Pick<ModelToolsProps, 'command' | 'simulateControls' | 'openPalette' | 'variantsLauncher'>) {
  const t = useStudioT();
  const [simulateSession, patchSimulateSession] = useSimulatePanelSession();
  const { ctx, activeId, startTool, toolDragStart, toolDragEnd } = command;
  const handlers = { onStart: startTool, onDragStart: toolDragStart, onDragEnd: toolDragEnd };
  const railCommands = SIMULATE_RAIL_CMD_IDS.map(findCmd).filter((c): c is Command => !!c);
  const simMode = simulateControls?.mode ?? 'fea';
  const selectStudy = (study: 'static' | 'modal' | 'buckling') => {
    simulateControls?.onMode?.('fea');
    patchSimulateSession({ advancedStudy: study });
    if (study !== 'static' && typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>('[data-simulate-advanced-section="true"]');
        el?.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
      });
    }
  };
  return (
    <div className="model-command-rail" data-rail-workspace="Simulate">
      <WorkspaceCommandScrollStrip label={t('simulate.commandsAria')}>
        <ToolIconButton
          state={!activeId && simMode === 'fea' && simulateSession.advancedStudy === 'static' ? 'on' : 'idle'}
          className="model-command justify-start"
          data-simulate-study="static"
          aria-pressed={!activeId && simMode === 'fea' && simulateSession.advancedStudy === 'static'}
          aria-label={t('simulate.rail.static')}
          data-tip={t('simulate.rail.static')}
          onClick={() => selectStudy('static')}
        >
          <Icon name="analytics" small /><span>{t('simulate.rail.static')}</span>
        </ToolIconButton>
        <ToolIconButton
          state={!activeId && simMode === 'fea' && simulateSession.advancedStudy === 'modal' ? 'on' : 'idle'}
          className="model-command justify-start"
          data-simulate-study="modal"
          aria-pressed={!activeId && simMode === 'fea' && simulateSession.advancedStudy === 'modal'}
          aria-label={t('simulate.rail.modal')}
          data-tip={t('simulate.rail.modal')}
          onClick={() => selectStudy('modal')}
        >
          <Icon name="graphic_eq" small /><span>{t('simulate.rail.modal')}</span>
        </ToolIconButton>
        <ToolIconButton
          state={!activeId && simMode === 'fea' && simulateSession.advancedStudy === 'buckling' ? 'on' : 'idle'}
          className="model-command justify-start"
          data-simulate-study="buckling"
          aria-pressed={!activeId && simMode === 'fea' && simulateSession.advancedStudy === 'buckling'}
          aria-label={t('simulate.rail.buckling')}
          data-tip={t('simulate.rail.buckling')}
          onClick={() => selectStudy('buckling')}
        >
          <Icon name="compress" small /><span>{t('simulate.rail.buckling')}</span>
        </ToolIconButton>
        {simulateControls?.onMode && (
          <ToolIconButton
            state={!activeId && simMode === 'dynamics' ? 'on' : 'idle'}
            className="model-command justify-start"
            data-simulate-study="dynamics"
            aria-pressed={!activeId && simMode === 'dynamics'}
            aria-label={t('simulate.rail.dynamics')}
            data-tip={t('simulate.rail.dynamics')}
            onClick={() => simulateControls.onMode!('dynamics')}
          >
            <Icon name="conversion_path" small /><span>{t('simulate.rail.dynamics')}</span>
          </ToolIconButton>
        )}
        {simulateControls?.onMode && (
          <ToolIconButton
            state={!activeId && simMode === 'forming' ? 'on' : 'idle'}
            className="model-command justify-start"
            data-simulate-study="forming"
            aria-pressed={!activeId && simMode === 'forming'}
            aria-label={t('simulate.rail.forming')}
            data-tip={t('simulate.rail.forming')}
            onClick={() => simulateControls.onMode!('forming')}
          >
            <Icon name="sheet_forming" small /><span>{t('simulate.rail.forming')}</span>
          </ToolIconButton>
        )}
        {simulateControls?.onMode && (
          <ToolIconButton
            state={!activeId && simMode === 'twin' ? 'on' : 'idle'}
            className="model-command justify-start"
            data-simulate-study="twin"
            aria-pressed={!activeId && simMode === 'twin'}
            aria-label={t('simulate.rail.twin')}
            data-tip={t('simulate.rail.twin')}
            onClick={() => simulateControls.onMode!('twin')}
          >
            <Icon name="sensors" small /><span>{t('simulate.rail.twin')}</span>
          </ToolIconButton>
        )}
        {simulateControls?.onSolve && (
          <ToolIconButton
            state="idle"
            className="model-command justify-start font-semibold text-[var(--studio-accent-text)]"
            data-simulate-rail-solve="true"
            aria-label={t('simulate.rail.runStudy')}
            data-tip={t('simulate.rail.runStudy')}
            onClick={() => {
              if (simMode === 'fea' && simulateSession.advancedStudy !== 'static') {
                patchSimulateSession({ advancedSolveNonce: simulateSession.advancedSolveNonce + 1 });
                return;
              }
              simulateControls.onSolve?.();
            }}
          >
            <Icon name="play_arrow" small /><span>{t('simulate.rail.runStudy')}</span>
          </ToolIconButton>
        )}
        <PillDivider />
        {railCommands.map(c => {
          const available = c.available(ctx);
          return <ToolButton key={c.id} c={c} ok={available.ok} reason={available.ok ? '' : available.reason}
            on={activeId === c.id} showLabel {...handlers} />;
        })}
      </WorkspaceCommandScrollStrip>
      <div className="ribbon-spacer" />
      <div className="model-command-groups">
        <RibbonVariantsButton variantsLauncher={variantsLauncher} />
        {openPalette && (
          <ToolIconButton
            className="model-group-trigger justify-between px-1.5"
            onPointerEnter={preloadPaletteChunk}
            onFocus={preloadPaletteChunk}
            onClick={openPalette}
            aria-label={t('palette.title')}
            data-tip={t('ribbon.paletteTip')}
            data-tip-key="Shift+Mod+K"
            data-tip-desc={t('ribbon.paletteDesc')}
          >
            <span>{t('ribbon.allTools')}</span><ShortcutKeys keys="Shift+Mod+K" />
          </ToolIconButton>
        )}
      </div>
    </div>
  );
}

function AssembleCommandRail({ command, panels, assembleActions, domainPacks, openPalette, variantsLauncher }: Pick<ModelToolsProps, 'command' | 'panels' | 'assembleActions' | 'domainPacks' | 'openPalette' | 'variantsLauncher'>) {
  const t = useStudioT();
  const { ctx, activeId, startTool, toolDragStart, toolDragEnd } = command;
  const [placementOpen, setPlacementOpen] = useState(false);
  const placementAnchorRef = useRef<HTMLDivElement>(null);
  useExclusivePopover('assemble-placement', placementOpen, () => setPlacementOpen(false));
  const startAssembleCommand = useCallback((cmd: Command) => {
    setPlacementOpen(false);
    if (panels.bomOpen) panels.setBomOpen(false);
    startTool(cmd);
  }, [panels, startTool]);
  const handlers = { onStart: startAssembleCommand, onDragStart: toolDragStart, onDragEnd: toolDragEnd };
  const placementCommands = ASSEMBLE_PLACEMENT_CMD_IDS.map(findCmd).filter((c): c is Command => !!c);
  const inspectCommands = ASSEMBLE_INSPECT_CMD_IDS.map(findCmd).filter((c): c is Command => !!c);
  const activePlacementCmd = placementCommands.find(c => c.id === activeId);
  const jointsActive = !!domainPacks?.active.has('robotics');
  const hasForegroundTask = Boolean(
    activeId ||
    assembleActions?.mateActive ||
    assembleActions?.insertPartActive ||
    assembleActions?.stepsActive ||
    assembleActions?.clearanceActive,
  );
  const bomHighlighted = Boolean(
    panels.bomOpen &&
    !activeId &&
    !assembleActions?.mateActive &&
    !assembleActions?.insertPartActive,
  );
  const jointsHighlighted = Boolean(jointsActive && !panels.bomOpen && !hasForegroundTask);
  return (
    <div className="model-command-rail" data-rail-workspace="Assemble">
      <WorkspaceCommandScrollStrip label={t('ribbon.groupAria.assembleCommands')}>
        {assembleActions?.openInsertPart && (
          <ToolIconButton
            state={assembleActions.insertPartActive && !activeId ? 'on' : 'idle'}
            aria-pressed={Boolean(assembleActions.insertPartActive && !activeId)}
            className="model-command justify-start font-semibold"
            data-assemble-cta="insert-part"
            aria-label={t('assemble.toolbar.insertPart')}
            title={t('assemble.toolbar.insertPartTip')}
            data-tip={t('assemble.toolbar.insertPartTip')}
            data-tip-desc={t('assemble.toolbar.insertPartDesc')}
            onClick={assembleActions.openInsertPart}
          >
            <Icon name="add_box" small /><span>{t('assemble.toolbar.insertPart')}</span>
          </ToolIconButton>
        )}
        {assembleActions?.openMate && (
          <ToolIconButton
            state={assembleActions.mateActive && !activeId ? 'on' : 'idle'}
            aria-pressed={Boolean(assembleActions.mateActive && !activeId)}
            className="model-command justify-start font-semibold"
            data-assemble-cta="mate"
            aria-label={t('assemble.toolbar.mate')}
            title={t('assemble.toolbar.mateTip')}
            data-tip={t('assemble.toolbar.mateTip')}
            data-tip-desc={t('assemble.toolbar.mateDesc')}
            onClick={assembleActions.openMate}
          >
            <Icon name="link" small /><span>{t('assemble.toolbar.mate')}</span>
          </ToolIconButton>
        )}
        {(assembleActions?.openInsertPart || assembleActions?.openMate) && <PillDivider />}
        <div ref={placementAnchorRef} className="rail-flyout-anchor">
          <ToolIconButton
            state={placementOpen || Boolean(activePlacementCmd) ? 'on' : 'idle'}
            aria-expanded={placementOpen}
            aria-haspopup="menu"
            className="model-command justify-start whitespace-nowrap flex-nowrap"
            data-assemble-flyout="placement"
            aria-label={t('assemble.toolbar.placement')}
            title={t('assemble.toolbar.placementTip')}
            data-tip={t('assemble.toolbar.placementTip')}
            data-tip-desc={t('assemble.toolbar.placementDesc')}
            onClick={() => setPlacementOpen(v => !v)}
          >
            <Icon name={activePlacementCmd ? commandIconName(activePlacementCmd.id, activePlacementCmd.icon) : 'open_with'} small />
            <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
              <span className="whitespace-nowrap">{activePlacementCmd ? localizedCommandTooltipLabel(activePlacementCmd, t) : t('assemble.toolbar.placement')}</span>
              <Icon name="expand_more" small />
            </span>
          </ToolIconButton>
          <RibbonFlyoutPortal
            open={placementOpen && placementCommands.length > 0}
            anchorRef={placementAnchorRef}
            className="rail-sublist ribbon-dropdown"
            ariaLabel={t('assemble.toolbar.placementTip')}
          >
            <div className="ribbon-menu-section">{t('assemble.toolbar.placementSection')}</div>
            <CommandButtons list={placementCommands} {...commandStates(placementCommands, ctx)} activeId={activeId} showLabel showShortcut {...handlers} />
          </RibbonFlyoutPortal>
        </div>
        <PillDivider />
        {inspectCommands.map(c => {
          const available = c.available(ctx);
          return <ToolButton key={c.id} c={c} ok={available.ok} reason={available.ok ? '' : available.reason}
            on={activeId === c.id} showLabel {...handlers} />;
        })}
        <PillDivider />
        {assembleActions && (
          <>
            <ToolIconButton
              state={assembleActions.stepsActive && !activeId ? 'on' : 'idle'}
              aria-pressed={Boolean(assembleActions.stepsActive && !activeId)}
              className="model-command justify-start"
              aria-label={t('assemble.toolbar.steps')}
              title={t('ribbon.stepsTip')}
              data-tip={t('ribbon.stepsTip')}
              data-tip-desc={t('ribbon.stepsDesc')}
              onClick={assembleActions.openSteps}
            >
              <Icon name="list" small /><span>{t('assemble.toolbar.steps')}</span>
            </ToolIconButton>
            <ToolIconButton
              state={assembleActions.clearanceActive && !activeId ? 'on' : 'idle'}
              aria-pressed={Boolean(assembleActions.clearanceActive && !activeId)}
              className="model-command justify-start"
              aria-label={t('assemble.toolbar.clearance')}
              title={t('ribbon.clearanceTip')}
              data-tip={t('ribbon.clearanceTip')}
              data-tip-desc={t('ribbon.clearanceDesc')}
              onClick={assembleActions.toggleClearance}
            >
              <Icon name="straighten" small /><span>{t('assemble.toolbar.clearance')}</span>
            </ToolIconButton>
          </>
        )}
        <ToolIconButton
          state={bomHighlighted ? 'on' : 'idle'}
          aria-pressed={bomHighlighted}
          className="model-command justify-start"
          aria-label={t('assemble.toolbar.bom')}
          title={t('ribbon.bomTip')}
          data-tip={t('ribbon.bomTip')}
          data-tip-desc={t('ribbon.bomFullDesc')}
          onClick={() => panels.setBomOpen(v => !v)}
        >
          <Icon name="cad-bom" small /><span>{t('assemble.toolbar.bom')}</span>
        </ToolIconButton>
        {domainPacks && (
          <ToolIconButton
            state={jointsHighlighted ? 'on' : 'idle'}
            aria-pressed={jointsHighlighted}
            className="model-command justify-start"
            aria-label={t('assemble.toolbar.joints')}
            title={t('ribbon.jointsTip')}
            data-tip={t('ribbon.jointsTip')}
            data-tip-desc={t('ribbon.jointsDesc')}
            onClick={() => {
              if (panels.bomOpen) {
                panels.setBomOpen(false);
                if (!jointsActive) domainPacks.toggle('robotics');
              } else {
                domainPacks.toggle('robotics');
              }
            }}
          >
            <Icon name="settings" small /><span>{t('assemble.toolbar.joints')}</span>
          </ToolIconButton>
        )}
      </WorkspaceCommandScrollStrip>
      <div className="ribbon-spacer" />
      <div className="model-command-groups">
        <RibbonVariantsButton variantsLauncher={variantsLauncher} />
        {openPalette && (
          <ToolIconButton
            className="model-group-trigger justify-between px-1.5"
            onPointerEnter={preloadPaletteChunk}
            onFocus={preloadPaletteChunk}
            onClick={openPalette}
            aria-label={t('palette.title')}
            title={t('ribbon.paletteTip')}
            data-tip={t('ribbon.paletteTip')}
            data-tip-key="Shift+Mod+K"
            data-tip-desc={t('ribbon.paletteDesc')}
          >
            <span>{t('ribbon.allTools')}</span><ShortcutKeys keys="Shift+Mod+K" />
          </ToolIconButton>
        )}
      </div>
    </div>
  );
}

const MFG_RAIL_TAB_I18N: Readonly<Record<ManufactureTab, Parameters<ReturnType<typeof useStudioT>>[0]>> = Object.freeze({
  print: 'mfg.tab.print',
  sheet: 'mfg.tab.sheet',
  frame: 'mfg.tab.frame',
  mould: 'mfg.tab.mould',
  cam: 'mfg.tab.cam',
  cost: 'mfg.tab.cost',
});

function ManufactureCommandRail({ command, manufactureControls, openPalette, variantsLauncher }: Pick<ModelToolsProps, 'command' | 'manufactureControls' | 'openPalette' | 'variantsLauncher'>) {
  const t = useStudioT();
  const { ctx, activeId, startTool, toolDragStart, toolDragEnd } = command;
  const handlers = { onStart: startTool, onDragStart: toolDragStart, onDragEnd: toolDragEnd };
  const activeTab: ManufactureTab = manufactureControls?.tab ?? 'print';
  const railCommands = (MANUFACTURE_RAIL_BY_TAB[activeTab] ?? MANUFACTURE_RAIL_BY_TAB.print)
    .map(findCmd)
    .filter((c): c is Command => !!c);
  return (
    <div className="model-command-rail" data-rail-workspace="Manufacture" data-mfg-rail-tab={activeTab}>
      <WorkspaceCommandScrollStrip label={t('ribbon.groupAria.manufactureCommands')}>
        <span
          className="inline-flex h-7 shrink-0 items-center rounded-md border border-primary/35 bg-primary/10 px-2 text-[11.5px] font-semibold text-[var(--studio-accent-text)]"
          data-mfg-rail-active-discipline={activeTab}
        >
          {t(MFG_RAIL_TAB_I18N[activeTab])}
        </span>
        <PillDivider />
        {railCommands.map(c => {
          const available = c.available(ctx);
          return <ToolButton key={c.id} c={c} ok={available.ok} reason={available.ok ? '' : available.reason}
            on={activeId === c.id} showLabel {...handlers} />;
        })}
        {activeTab === 'print' && (manufactureControls?.onExport3mf || manufactureControls?.onExportStl) && (
          <>
            <PillDivider />
            {manufactureControls.onExport3mf && (
              <ToolIconButton
                state="idle"
                className="model-command justify-start"
                data-mfg-rail-export="3mf"
                aria-label={t('mfg.print.export3mf')}
                data-tip={t('mfg.print.export3mf')}
                onClick={manufactureControls.onExport3mf}
              >
                <Icon name="download" small /><span>{t('mfg.print.export3mf')}</span>
              </ToolIconButton>
            )}
            {manufactureControls.onExportStl && (
              <ToolIconButton
                state="idle"
                className="model-command justify-start"
                data-mfg-rail-export="stl"
                aria-label={t('mt.stlAria')}
                data-tip="STL"
                onClick={manufactureControls.onExportStl}
              >
                <Icon name="download" small /><span>STL</span>
              </ToolIconButton>
            )}
          </>
        )}
      </WorkspaceCommandScrollStrip>
      <div className="ribbon-spacer" />
      <div className="model-command-groups">
        <RibbonVariantsButton variantsLauncher={variantsLauncher} />
        {openPalette && (
          <ToolIconButton
            className="model-group-trigger justify-between px-1.5"
            onPointerEnter={preloadPaletteChunk}
            onFocus={preloadPaletteChunk}
            onClick={openPalette}
            aria-label={t('palette.title')}
            data-tip={t('ribbon.paletteTip')}
            data-tip-key="Shift+Mod+K"
            data-tip-desc={t('ribbon.paletteDesc')}
          >
            <span>{t('ribbon.allTools')}</span><ShortcutKeys keys="Shift+Mod+K" />
          </ToolIconButton>
        )}
      </div>
    </div>
  );
}

function DesignCommandRail({ initialDomain = 'solid', activeDomain: controlledDomain, onDomainChange, command, panels, sketchWorkspace, domainPacks, openPalette, referenceCanvases, variantsLauncher, surfaceAnalysis, carveAction, tpmsLatticeAction, designPluginsAction }: Pick<ModelToolsProps, 'initialDomain' | 'command' | 'panels' | 'sketchWorkspace' | 'domainPacks' | 'openPalette' | 'referenceCanvases' | 'variantsLauncher' | 'surfaceAnalysis' | 'carveAction' | 'tpmsLatticeAction' | 'designPluginsAction'> & { activeDomain?: DesignRibbonDomainId; onDomainChange?: (domain: DesignRibbonDomainId) => void }) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [uncontrolledDomain, setUncontrolledDomain] = useState<DesignRibbonDomainId>(initialDomain);
  const activeDomain = controlledDomain ?? uncontrolledDomain;
  const setActiveDomain = (next: DesignRibbonDomainId) => {
    setUncontrolledDomain(next);
    onDomainChange?.(next);
  };
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  useExclusivePopover('ribbon-menu', openMenu !== null, () => setOpenMenu(null));
  const [scrollState, setScrollState] = useState<{ readonly canLeft: boolean; readonly canRight: boolean }>(INITIAL_RIBBON_SCROLL_STATE);
  const railRef = useRef<HTMLDivElement>(null);
  const commandRowRef = useRef<HTMLDivElement>(null);
  const primitivesAnchorRef = useRef<HTMLDivElement>(null);
  const patternAnchorRef = useRef<HTMLDivElement>(null);
  const booleanAnchorRef = useRef<HTMLDivElement>(null);
  const constructAnchorRef = useRef<HTMLDivElement>(null);
  const inspectAnchorRef = useRef<HTMLDivElement>(null);
  const canvasInputRef = useRef<HTMLInputElement>(null);
  const domainMoreAnchorRef = useRef<HTMLDivElement | null>(null);

  const [invokedDomains, setInvokedDomains] = useState<ReadonlySet<DesignRibbonDomainId>>(() => (
    activeDomain && activeDomain !== 'solid'
      ? new Set<DesignRibbonDomainId>([activeDomain])
      : new Set()
  ));
  useEffect(() => {
    if (activeDomain && activeDomain !== 'solid') {
      setInvokedDomains(prev => (prev.has(activeDomain) ? prev : new Set([...prev, activeDomain])));
    }
  }, [activeDomain]);
  const { primary: domains, overflow: overflowDomains } = partitionDesignDomains({
    activePacks: domainPacks?.active,
    doc: command.ctx.doc,
    invokedDomains,
  });
  const effectiveDomain: DesignRibbonDomainId =
    domains.some(d => d.id === activeDomain) || overflowDomains.some(d => d.id === activeDomain)
      ? activeDomain
      : 'solid';

  const toggleMenu = (id: string) => setOpenMenu(prev => (prev === id ? null : id));

  const updateScrollState = useCallback(() => {
    const el = commandRowRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > RIBBON_OVERFLOW_TOLERANCE_PX;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - RIBBON_OVERFLOW_TOLERANCE_PX;
    setScrollState(prev => (prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }));
    syncClippedRibbonItems(el);
  }, []);

  useEffect(() => {
    const el = commandRowRef.current;
    if (!el) return;
    syncClippedRibbonItems(el);
    const rafId = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(() => syncClippedRibbonItems(commandRowRef.current))
      : null;
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [scrollState.canLeft, scrollState.canRight, effectiveDomain]);

  useEffect(() => {
    const el = commandRowRef.current;
    if (!el) return;
    el.scrollLeft = 0;
    updateScrollState();
    const rafId = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(updateScrollState)
      : null;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateScrollState);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [effectiveDomain, updateScrollState]);

  const ribbonPointerScrollLockRef = useRef<{ scrollLeft: number; at: number } | null>(null);

  const handleRibbonMouseDownCapture = () => {
    const el = commandRowRef.current;
    if (!el) return;
    ribbonPointerScrollLockRef.current = {
      scrollLeft: el.scrollLeft,
      at: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    };
  };

  const handleRibbonFocusCapture = () => {
    const el = commandRowRef.current;
    const lock = ribbonPointerScrollLockRef.current;
    if (!el || !lock) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // Prevent native focus-into-view horizontal shift from sliding placeable ribbon buttons
    // (which intentionally allow mousedown for HTML5 drag-to-place) away before mouseup (#1996).
    if (now - lock.at < 350 && Math.abs(el.scrollLeft - lock.scrollLeft) > 0.5) {
      el.scrollLeft = lock.scrollLeft;
    }
  };

  const handleRibbonScroll = () => {
    const el = commandRowRef.current;
    const lock = ribbonPointerScrollLockRef.current;
    if (el && lock) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lock.at < 150 && Math.abs(el.scrollLeft - lock.scrollLeft) > 0.5) {
        el.scrollLeft = lock.scrollLeft;
        return;
      }
    }
    updateScrollState();
    if (openMenu) setOpenMenu(null);
  };

  const handleRibbonWheel = (event: WheelEvent<HTMLDivElement>) => {
    const el = commandRowRef.current;
    if (!el) return;
    if (el.scrollWidth <= el.clientWidth + RIBBON_OVERFLOW_TOLERANCE_PX) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && event.deltaY !== 0) {
      el.scrollLeft += event.deltaY;
      updateScrollState();
      if (openMenu) setOpenMenu(null);
    }
  };

  const ribbonScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (ribbonScrollTimerRef.current !== null) clearTimeout(ribbonScrollTimerRef.current);
  }, []);

  const scrollRibbonBy = (delta: number) => {
    const el = commandRowRef.current;
    if (!el) return;
    // Clear any pointer scroll lock so clicking < / > always scrolls freely and updates left/right buttons (#1993).
    ribbonPointerScrollLockRef.current = null;
    if (openMenu) setOpenMenu(null);
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
    updateScrollState();
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(updateScrollState);
    }
    if (ribbonScrollTimerRef.current !== null) clearTimeout(ribbonScrollTimerRef.current);
    ribbonScrollTimerRef.current = setTimeout(updateScrollState, 220);
  };

  useEffect(() => {
    if (commandRowRef.current) {
      commandRowRef.current.scrollLeft = 0;
    }
    updateScrollState();
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('barocss:design-domain-changed', { detail: { domain: effectiveDomain } }));
    }
  }, [effectiveDomain, updateScrollState]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (railRef.current?.contains(target)) return;
      if (target.closest('[data-ribbon-portal="true"]')) return;
      setOpenMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    const onResize = () => setOpenMenu(null);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [openMenu]);

  const { ctx, current, activeId, startTool, toolDragStart, toolDragEnd } = command;
  const startFromMenu = (cmd: Command) => {
    setOpenMenu(null);
    startTool(cmd);
  };
  const handlers = { onStart: startTool, onDragStart: toolDragStart, onDragEnd: toolDragEnd };
  const menuHandlers = { onStart: startFromMenu, onDragStart: toolDragStart, onDragEnd: toolDragEnd };

  const patternCmds = GROUP_BY_NAME.pattern;
  const extraCombineCmds = GROUP_BY_NAME.combine.filter(c => !BOOLEAN_ID_SET.has(c.id));
  const assemblyCutCmd = findCmd('assembly-cut');
  const booleanAllCmds = [
    ...BOOLEAN_COMMANDS,
    ...extraCombineCmds,
    ...(assemblyCutCmd ? [assemblyCutCmd] : []),
  ];
  const inspectCmds = GROUP_BY_NAME.inspect;

  const booleanAvail = studioCommandAvailability(BOOLEAN_COMMANDS[0], ctx);
  const booleanOpen = openMenu === 'boolean';
  const isBoolActive = booleanAllCmds.some(c => c.id === activeId);
  const isPlaneActive = CONSTRUCTION_PLANE_COMMANDS.some(pc => pc.id === activeId);
  const isPrimitiveActive = SOLID_PRIMITIVE_CMDS.some(c => c.id === activeId);
  const isPatternActive = patternCmds.some(c => c.id === activeId);
  const isInspectActive = inspectCmds.some(c => c.id === activeId) || panels.bomOpen || panels.variantsOpen || panels.rebuildOpen;

  const booleanPrereq = !booleanAvail.ok ? classifyCommandPrereq(booleanAvail.prereq ?? booleanAvail.reason, locale) : null;

  const sharedRibbonCommands: Command[] = [
    findCmd(SOLID_TRANSFORM_SPLIT.primaryId),
    BOOLEAN_COMMANDS[0],
  ].filter((c): c is Command => Boolean(c));

  const domainTileCommands: Command[] = [
    ...(effectiveDomain === 'solid'
      ? [
          SKETCH_CMD,
          findCmd(SOLID_EXTRUDE_SPLIT.primaryId),
          findCmd(SOLID_LOFT_SPLIT.primaryId),
          ...SOLID_CREATE_DIRECT_CMDS,
          findCmd(SOLID_FILLET_SPLIT.primaryId),
          ...SOLID_MODIFY_DIRECT_CMDS,
          findCmd(SOLID_FACE_SPLIT.primaryId),
          SOLID_THREAD_CMD,
          SOLID_DOME_CMD,
          SOLID_KNURL_CMD,
        ].filter((c): c is Command => Boolean(c))
      : effectiveDomain === 'parts'
        ? [
            ...PARTS_SPLITS.map(spec => findCmd(spec.primaryId)),
            ...PARTS_HARDWARE_SPLITS.map(spec => findCmd(spec.primaryId)),
            ...PARTS_MECHANISM_SPLITS.map(spec => findCmd(spec.primaryId)),
          ].filter((c): c is Command => Boolean(c))
        : DOMAIN_RIBBON_GROUPS[effectiveDomain].flatMap(group => {
            if (!group.items) return resolveCommandsById(group.ids, RIBBON_EXTRA_COMMANDS);
            const tileIds = group.items.map(item => (typeof item === 'string' ? item : item.primaryId));
            return resolveCommandsById(tileIds, RIBBON_EXTRA_COMMANDS);
          })),
    ...sharedRibbonCommands,
  ];

  const unlockedIds = useRef<ReadonlySet<string>>(new Set()).current;

  const renderStackedTile = (c: Command) => {
    const available = studioCommandAvailability(c, ctx);
    const isUnfold3DActive = c.id === 'sheet-unfold-3d' && Boolean(command.sheetUnfolded3D);
    return (
      <span key={c.id} className="pill-primary-slot">
        <ToolButton
          c={c}
          ok={available.ok}
          reason={available.ok ? '' : available.reason}
          prereq={available.ok ? undefined : available.prereq}
          on={activeId === c.id || isUnfold3DActive}
          stacked
          unlocked={unlockedIds.has(c.id)}
          displayLabel={isUnfold3DActive ? t('inspector.body.refold3dBtn') : localizedRibbonLabel(c, t)}
          {...handlers}
        />
      </span>
    );
  };

  const renderDomainItem = (item: DomainRibbonItem) => {
    if (typeof item === 'string') {
      const cmd = findCmd(item);
      return cmd ? renderStackedTile(cmd) : null;
    }
    return (
      <SplitToolButton
        key={item.id}
        spec={item}
        ctx={ctx}
        current={current}
        activeId={activeId}
        openMenu={openMenu}
        stacked
        unlocked={unlockedIds.has(item.primaryId)}
        onToggleMenu={toggleMenu}
        onStartPrimary={startTool}
        onStartFromMenu={startFromMenu}
        toolDragStart={toolDragStart}
        toolDragEnd={toolDragEnd}
      />
    );
  };

  return <div
    ref={railRef}
    className="model-command-rail ribbon-2tier"
    data-rail-workspace="Design"
    data-design-domain={effectiveDomain}
    onKeyDown={event => {
      if (event.key === 'Escape' && openMenu) {
        event.stopPropagation();
        setOpenMenu(null);
        return;
      }
      // Enter activates the focused rail button. The workspace handler applies a draft from the canvas.
      if (event.key === 'Enter' && event.target instanceof Element && event.target.closest('button')) event.stopPropagation();
    }}
  >
    {/* Row 1: SolidCraft-style Domain Tab Strip + Right Utilities (Packs · Variants · Search) */}
    <div className="ribbon-tab-row">
      <div className="ribbon-domain-tabs" role="tablist" aria-label={t('mt.domainsAria')}>
        {domains.map(tab => {
          const selected = tab.id === effectiveDomain;
          const domainKey = DOMAIN_I18N_KEY[tab.id];
          const domainDescKey = DOMAIN_DESC_I18N_KEY[tab.id];
          const domainLabel = domainKey ? t(domainKey) : tab.label;
          const domainDesc = domainDescKey ? t(domainDescKey) : tab.hint;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-label={domainLabel}
              aria-selected={selected}
              data-domain-tab={tab.id}
              className={'ribbon-domain-tab' + (selected ? ' active' : '')}
              data-tip={domainLabel}
              data-tip-desc={domainDesc}
              onClick={() => {
                setActiveDomain(tab.id);
                setOpenMenu(null);
                command.onClearPickNotice?.();
              }}
            >
              {domainLabel}
            </button>
          );
        })}
        {(domains.length + overflowDomains.length) > 0 && (
          <div ref={domainMoreAnchorRef} className="relative inline-flex items-center">
            <button
              type="button"
              data-domain-more-trigger="true"
              aria-label={t('ribbon.domains.moreTitle')}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'design-domains-more'}
              className={'ribbon-domain-tab' + (openMenu === 'design-domains-more' ? ' active' : '')}
              data-tip={t('ribbon.domains.more')}
              data-tip-desc={t('ribbon.domains.moreTitle')}
              onClick={() => toggleMenu('design-domains-more')}
            >
              <span className="more-domain-label">{t('ribbon.domains.more')}</span><Icon name="expand_more" small />
            </button>
            <RibbonFlyoutPortal
              open={openMenu === 'design-domains-more'}
              anchorRef={domainMoreAnchorRef}
              align="right"
              className="rail-sublist ribbon-dropdown"
              ariaLabel={t('ribbon.domains.moreTitle')}
              onClose={() => setOpenMenu(null)}
            >
              <div
                role="menu"
                data-domain-more-menu="true"
                aria-label={t('ribbon.domains.moreTitle')}
                className="flex min-w-[244px] flex-col"
              >
                {(() => {
                  const allDomains = [...domains, ...overflowDomains.filter(o => !domains.some(d => d.id === o.id))];
                  const coreDomains = allDomains.filter(tab => tab.tier === 'core');
                  const labsDomains = allDomains.filter(tab => tab.tier !== 'core');
                  const renderDomainItem = (tab: (typeof allDomains)[number]) => {
                    const domainKey = DOMAIN_I18N_KEY[tab.id];
                    const domainLabel = domainKey ? t(domainKey) : tab.label;
                    const isDomainActive = tab.id === effectiveDomain;
                    const isLabs = tab.tier === 'labs';
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="menuitem"
                        aria-label={domainLabel}
                        data-domain-overflow-item={tab.id}
                        data-domain-tier={tab.tier}
                        data-active={isDomainActive ? 'true' : undefined}
                        className={
                          'domain-more-menuitem flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[7px] border-0 px-2.5 text-left text-[12.5px] transition-colors '
                          + (isDomainActive
                            ? 'bg-[var(--studio-accent-soft)] font-semibold text-[var(--studio-accent-text)]'
                            : 'bg-transparent font-medium text-popover-foreground hover:bg-muted')
                        }
                        onClick={() => {
                          setInvokedDomains(prev => {
                            const next = new Set(prev);
                            next.add(tab.id);
                            return next;
                          });
                          if (tab.pack && !domainPacks?.active.has(tab.pack)) domainPacks?.toggle(tab.pack);
                          setActiveDomain(tab.id);
                          setOpenMenu(null);
                          command.onClearPickNotice?.();
                        }}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate">{domainLabel}</span>
                          {isLabs && (
                            <span
                              className="shrink-0 rounded border border-border/80 bg-muted/60 px-1.5 py-0.2 text-[10px] font-semibold tracking-wide text-muted-foreground"
                              data-domain-labs-badge="true"
                            >
                              {t('ribbon.domains.labsBadge')}
                            </span>
                          )}
                        </span>
                        {isDomainActive && <Icon name="check" small />}
                      </button>
                    );
                  };
                  return (
                    <>
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {t('ribbon.domains.coreSection')}
                      </div>
                      {coreDomains.map(renderDomainItem)}
                      {labsDomains.length > 0 && (
                        <>
                          <div className="my-1 h-px bg-border/60" role="separator" />
                          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {t('ribbon.domains.labsSection')}
                          </div>
                          {labsDomains.map(renderDomainItem)}
                        </>
                      )}
                    </>
                  );
                })()}
              </div>
            </RibbonFlyoutPortal>
          </div>
        )}
      </div>

      <div className="ribbon-spacer" />

      <div className="model-command-groups ribbon-end">
        <RibbonVariantsButton variantsLauncher={variantsLauncher} />
        {openPalette && (
          <ToolIconButton
            className="model-group-trigger justify-between px-1.5"
            onPointerEnter={preloadPaletteChunk}
            onFocus={preloadPaletteChunk}
            onClick={openPalette}
            aria-label={t('palette.title')}
          >
            <span>{t('ribbon.search')}</span>
            <ShortcutKeys keys="Shift+Mod+K" />
          </ToolIconButton>
        )}
      </div>
    </div>

    {/* Row 2: Full-width Stacked Icon + Label Command Ribbon with Semantic Group Footers & Overflow Scroll */}
    <div
      className="ribbon-command-viewport"
      data-overflow-left={scrollState.canLeft ? '1' : '0'}
      data-overflow-right={scrollState.canRight ? '1' : '0'}
    >
      {effectiveDomain !== 'solid' && (
        <div
          className="ribbon-group ribbon-return-solid-group z-[var(--z-panel)] shrink-0 border-r border-border/60 bg-[var(--panel-solid)] px-2 py-[5px]"
          role="group"
          aria-label={t('ribbon.returnSolid')}
        >
          <div className="ribbon-group-items">
            <ToolIconButton
              state="on"
              className="ribbon-tile shrink-0"
              data-return-solid-domain="true"
              aria-label={t('ribbon.returnSolid')}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                setActiveDomain('solid');
                setOpenMenu(null);
                command.onClearPickNotice?.();
              }}
            >
              <Icon name="cad-box" />
              <span className="tool-btn-label">{t('ribbon.returnSolid')}</span>
            </ToolIconButton>
          </div>
        </div>
      )}
      {scrollState.canLeft && (
        <button
          type="button"
          className="ribbon-scroll-btn ribbon-scroll-left"
          aria-label={t('ribbon.scrollLeftAria')}
          title={t('ribbon.scrollLeftTip')}
          data-tip={t('ribbon.scrollLeftTip')}
          onClick={() => scrollRibbonBy(-RIBBON_SCROLL_STEP_PX)}
        >
          <Icon name="chevron_left" small />
        </button>
      )}
      <div
        ref={commandRowRef}
        className="ribbon-command-row"
        onMouseDownCapture={handleRibbonMouseDownCapture}
        onFocusCapture={handleRibbonFocusCapture}
        onScroll={handleRibbonScroll}
        onWheel={handleRibbonWheel}
      >
      {(() => {
        const renderTransformPatternBooleanGroup = () => (
          <div className="ribbon-group" role="group" aria-label={t('ribbon.groupAria.transformBool')} data-ribbon-shared="true">
            <div className="ribbon-group-items">
              <SplitToolButton
                spec={SOLID_TRANSFORM_SPLIT}
                ctx={ctx}
                current={current}
                activeId={activeId}
                openMenu={openMenu}
                stacked
                unlocked={unlockedIds.has(SOLID_TRANSFORM_SPLIT.primaryId)}
                onToggleMenu={toggleMenu}
                onStartPrimary={startTool}
                onStartFromMenu={startFromMenu}
                toolDragStart={toolDragStart}
                toolDragEnd={toolDragEnd}
              />
              {patternCmds.length > 0 && (() => {
                const byId = new Map(patternCmds.map(c => [c.id, c] as const));
                const primaryPatterns = [
                  ...PRIMARY_PATTERN_ORDER.map(id => byId.get(id)).filter((c): c is Command => Boolean(c)),
                  ...patternCmds.filter(c => !PRIMARY_PATTERN_ORDER.includes(c.id as (typeof PRIMARY_PATTERN_ORDER)[number]) && !CUT_PATTERN_ID_SET.has(c.id)),
                ];
                const cutPatterns = CUT_PATTERN_ORDER.map(id => byId.get(id)).filter((c): c is Command => Boolean(c));
                return (
                <div ref={patternAnchorRef} className="rail-flyout-anchor">
                  <ToolIconButton
                    state={isPatternActive || openMenu === 'pattern' ? 'on' : 'idle'}
                    className="model-group-trigger ribbon-tile ribbon-menu-tile"
                    aria-expanded={openMenu === 'pattern'}
                    aria-label={t('ribbon.patternAria')}
                    data-tip={t('ribbon.patternTip')}
                    data-tip-desc={t('ribbon.patternDesc')}
                    onClick={() => toggleMenu('pattern')}
                  >
                    <Icon name="cad-pattern-linear" />
                    <span className="tool-btn-label">{t('cmd.pattern')} <Icon name="expand_more" small className="ribbon-tile-caret" /></span>
                  </ToolIconButton>
                  <RibbonFlyoutPortal
                    open={openMenu === 'pattern'}
                    anchorRef={patternAnchorRef}
                    className="rail-sublist ribbon-dropdown"
                    ariaLabel="Pattern tools menu"
                  >
                    <div className="ribbon-menu-section">{t('ribbon.patternTip')}</div>
                    <CommandButtons list={primaryPatterns} {...commandStates(primaryPatterns, ctx)} activeId={activeId} showLabel showShortcut {...menuHandlers} />
                    {cutPatterns.length > 0 && (
                      <>
                        <div className="my-1 border-t border-border/60" />
                        <div className="ribbon-menu-section">{t('ribbon.cutPatternsSection')}</div>
                        <CommandButtons list={cutPatterns} {...commandStates(cutPatterns, ctx)} activeId={activeId} showLabel showShortcut {...menuHandlers} />
                      </>
                    )}
                  </RibbonFlyoutPortal>
                </div>
                );
              })()}
              <div ref={booleanAnchorRef} className="rail-flyout-anchor">
                <ToolIconButton
                  state={isBoolActive || booleanOpen ? 'on' : booleanAvail.ok ? 'idle' : 'off'}
                  className={'model-group-trigger ribbon-tile ribbon-menu-tile' + (unlockedIds.has(BOOLEAN_COMMANDS[0].id) ? ' ribbon-tile-unlocked' : '')}
                  aria-expanded={booleanOpen}
                  aria-label={t('ribbon.booleanAria')}
                  data-tip={t('ribbon.booleanTip')}
                  data-tip-desc={t('ribbon.booleanDesc')}
                  data-tip-off={booleanPrereq ? booleanPrereq.reason : ''}
                  data-tip-prereq={booleanPrereq ? booleanPrereq.pill : undefined}
                  data-tip-ready={booleanAvail.ok ? '1' : undefined}
                  data-tip-cta={booleanPrereq ? t('ribbon.booleanCta') : undefined}
                  onClick={() => toggleMenu('boolean')}
                >
                  <Icon name="cad-union" />
                  <span className="tool-btn-label">{t('ribbon.combine')} <Icon name="expand_more" small className="ribbon-tile-caret" /></span>
                  {booleanPrereq && <span className="ribbon-prereq-badge" aria-hidden="true">{booleanPrereq.badge}</span>}
                </ToolIconButton>
                <RibbonFlyoutPortal
                  open={booleanOpen}
                  anchorRef={booleanAnchorRef}
                  className="rail-sublist ribbon-dropdown"
                  ariaLabel="Boolean operations"
                >
                  <div className="ribbon-menu-section">{t('ribbon.combineSection')}</div>
                  <CommandButtons list={booleanAllCmds} {...commandStates(booleanAllCmds, ctx)} activeId={activeId} showLabel showShortcut {...menuHandlers} />
                  {carveAction && (
                    <>
                      <div className="my-1 border-t border-border/60" />
                      <ToolIconButton
                        state={carveAction.active ? 'on' : 'idle'}
                        className="model-command justify-start px-2"
                        aria-label={t('cmd.carve')}
                        onClick={() => {
                          setOpenMenu(null);
                          carveAction.onOpen();
                        }}
                      >
                        <Icon name="cad-intersect" small />
                        <span className="tool-btn-label">{t('cmd.carve')}</span>
                      </ToolIconButton>
                    </>
                  )}
                </RibbonFlyoutPortal>
              </div>
            </div>
            <div className="ribbon-group-footer">{t('ribbon.group.transformBool')}</div>
          </div>
        );

        return (
          <>
            {effectiveDomain === 'solid' && (
              <>
                <div className="ribbon-group" role="group" aria-label={t('ribbon.groupAria.createCommands')}>
                  <div className="ribbon-group-items">
                    <SplitToolButton
                      spec={SOLID_SKETCH_SPLIT}
                      ctx={ctx}
                      current={current}
                      activeId={activeId}
                      openMenu={openMenu}
                      stacked
                      unlocked={unlockedIds.has(SOLID_SKETCH_SPLIT.primaryId)}
                      onToggleMenu={toggleMenu}
                      onStartPrimary={(_, event) => sketchWorkspace.request(event)}
                      onPrimaryPointerDown={sketchWorkspace.rememberFocus}
                      onStartFromMenu={(cmd, event) => {
                        setOpenMenu(null);
                        if (cmd.id === 'sketch') {
                          sketchWorkspace.request(event);
                          return;
                        }
                        startTool(cmd);
                      }}
                      toolDragStart={toolDragStart}
                      toolDragEnd={toolDragEnd}
                    />
                    <SplitToolButton
                      spec={SOLID_EXTRUDE_SPLIT}
                      ctx={ctx}
                      current={current}
                      activeId={activeId}
                      openMenu={openMenu}
                      stacked
                      unlocked={unlockedIds.has(SOLID_EXTRUDE_SPLIT.primaryId)}
                      onToggleMenu={toggleMenu}
                      onStartPrimary={startTool}
                      onStartFromMenu={startFromMenu}
                      toolDragStart={toolDragStart}
                      toolDragEnd={toolDragEnd}
                    />
                    {SOLID_CREATE_DIRECT_CMDS.filter(c => c.id === 'revolve').map(renderStackedTile)}
                    {SOLID_CREATE_DIRECT_CMDS.filter(c => c.id === 'hole').map(renderStackedTile)}
                    <div ref={primitivesAnchorRef} className="rail-flyout-anchor">
                      <ToolIconButton
                        state={isPrimitiveActive || openMenu === 'primitives' ? 'on' : 'idle'}
                        className="model-group-trigger ribbon-tile ribbon-menu-tile"
                        aria-expanded={openMenu === 'primitives'}
                        aria-label={t('ribbon.primitivesAria')}
                        data-tip={t('ribbon.primitivesTip')}
                        data-tip-desc={t('ribbon.primitivesDesc')}
                        onClick={() => toggleMenu('primitives')}
                      >
                        <Icon name="cad-box" />
                        <span className="tool-btn-label">{t('ribbon.shapes')} <Icon name="expand_more" small className="ribbon-tile-caret" /></span>
                      </ToolIconButton>
                      <RibbonFlyoutPortal
                        open={openMenu === 'primitives'}
                        anchorRef={primitivesAnchorRef}
                        className="rail-sublist ribbon-dropdown ribbon-dropdown-grid"
                        ariaLabel="Primitives menu"
                      >
                        <div className="ribbon-menu-section">{t('ribbon.primitivesSection')}</div>
                        <div className="ribbon-menu-grid">
                          <CommandButtons list={SOLID_PRIMITIVE_CMDS} {...commandStates(SOLID_PRIMITIVE_CMDS, ctx)} activeId={activeId} showLabel showShortcut {...menuHandlers} />
                        </div>
                      </RibbonFlyoutPortal>
                    </div>
                  </div>
                  <div className="ribbon-group-footer">{t('ribbon.group.create')}</div>
                </div>

                <div className="ribbon-group" role="group" aria-label={t('ribbon.groupAria.modifyCommands')}>
                  <div className="ribbon-group-items">
                    <SplitToolButton
                      spec={SOLID_FILLET_SPLIT}
                      ctx={ctx}
                      current={current}
                      activeId={activeId}
                      openMenu={openMenu}
                      stacked
                      unlocked={unlockedIds.has(SOLID_FILLET_SPLIT.primaryId)}
                      onToggleMenu={toggleMenu}
                      onStartPrimary={startTool}
                      onStartFromMenu={startFromMenu}
                      toolDragStart={toolDragStart}
                      toolDragEnd={toolDragEnd}
                    />
                    {SOLID_MODIFY_DIRECT_CMDS.filter(c => c.id === 'chamfer' || c.id === 'shell').map(renderStackedTile)}
                  </div>
                  <div className="ribbon-group-footer">{t('ribbon.group.modify')}</div>
                </div>

                {renderTransformPatternBooleanGroup()}

                <div className="ribbon-group" role="group" aria-label={t('ribbon.groupAria.advancedSolidCommands')}>
                  <div className="ribbon-group-items">
                    <SplitToolButton
                      spec={SOLID_LOFT_SPLIT}
                      ctx={ctx}
                      current={current}
                      activeId={activeId}
                      openMenu={openMenu}
                      stacked
                      unlocked={unlockedIds.has(SOLID_LOFT_SPLIT.primaryId)}
                      onToggleMenu={toggleMenu}
                      onStartPrimary={startTool}
                      onStartFromMenu={startFromMenu}
                      toolDragStart={toolDragStart}
                      toolDragEnd={toolDragEnd}
                    />
                    <SplitToolButton
                      spec={SOLID_SWEEP_SPLIT}
                      ctx={ctx}
                      current={current}
                      activeId={activeId}
                      openMenu={openMenu}
                      stacked
                      unlocked={unlockedIds.has(SOLID_SWEEP_SPLIT.primaryId)}
                      onToggleMenu={toggleMenu}
                      onStartPrimary={startTool}
                      onStartFromMenu={startFromMenu}
                      toolDragStart={toolDragStart}
                      toolDragEnd={toolDragEnd}
                    />
                    <SplitToolButton
                      spec={SOLID_RIB_SPLIT}
                      ctx={ctx}
                      current={current}
                      activeId={activeId}
                      openMenu={openMenu}
                      stacked
                      unlocked={unlockedIds.has(SOLID_RIB_SPLIT.primaryId)}
                      onToggleMenu={toggleMenu}
                      onStartPrimary={startTool}
                      onStartFromMenu={startFromMenu}
                      toolDragStart={toolDragStart}
                      toolDragEnd={toolDragEnd}
                    />
                    <SplitToolButton
                      spec={SOLID_FACE_SPLIT}
                      ctx={ctx}
                      current={current}
                      activeId={activeId}
                      openMenu={openMenu}
                      stacked
                      unlocked={unlockedIds.has(SOLID_FACE_SPLIT.primaryId)}
                      onToggleMenu={toggleMenu}
                      onStartPrimary={startTool}
                      onStartFromMenu={startFromMenu}
                      toolDragStart={toolDragStart}
                      toolDragEnd={toolDragEnd}
                    />
                    {SOLID_MODIFY_DIRECT_CMDS.filter(c => c.id === 'draft' || c.id === 'split').map(renderStackedTile)}
                    {SOLID_THREAD_CMD && renderStackedTile(SOLID_THREAD_CMD)}
                    {SOLID_DOME_CMD && renderStackedTile(SOLID_DOME_CMD)}
                    {SOLID_KNURL_CMD && renderStackedTile(SOLID_KNURL_CMD)}
                    {carveAction && (
                      <ToolIconButton
                        state={carveAction.active ? 'on' : 'idle'}
                        className="ribbon-tile"
                        data-ribbon-carve="true"
                        aria-label={t('cmd.carve')}
                        aria-pressed={carveAction.active}
                        data-tip={t('cmd.carve')}
                        data-tip-desc={t('tooltip.carve')}
                        onClick={carveAction.onOpen}
                      >
                        <Icon name="cad-intersect" />
                        <span className="tool-btn-label">{t('cmd.carve')}</span>
                      </ToolIconButton>
                    )}
                  </div>
                  <div className="ribbon-group-footer">{t('ribbon.group.detail')}</div>
                </div>
              </>
            )}

            {effectiveDomain === 'parts' && (
              <>
                <div className="ribbon-group" role="group" aria-label={t('ribbon.groupAria.transmissionCommands')}>
                  <div className="ribbon-group-items">
                    {PARTS_SPLITS.map(spec => (
                      <SplitToolButton
                        key={spec.id}
                        spec={spec}
                        ctx={ctx}
                        current={current}
                        activeId={activeId}
                        openMenu={openMenu}
                        stacked
                        unlocked={unlockedIds.has(spec.primaryId)}
                        onToggleMenu={toggleMenu}
                        onStartPrimary={startTool}
                        onStartFromMenu={startFromMenu}
                        toolDragStart={toolDragStart}
                        toolDragEnd={toolDragEnd}
                      />
                    ))}
                  </div>
                  <div className="ribbon-group-footer">{t('ribbon.group.transmission')}</div>
                </div>

                <div className="ribbon-group" role="group" aria-label={t('ribbon.group.hardware')}>
                  <div className="ribbon-group-items">
                    {PARTS_HARDWARE_SPLITS.map(renderDomainItem)}
                  </div>
                  <div className="ribbon-group-footer">{t('ribbon.group.hardware')}</div>
                </div>

                <div className="ribbon-group" role="group" aria-label={t('ribbon.group.mechanisms')}>
                  <div className="ribbon-group-items">
                    {PARTS_MECHANISM_SPLITS.map(renderDomainItem)}
                  </div>
                  <div className="ribbon-group-footer">{t('ribbon.group.mechanisms')}</div>
                </div>
              </>
            )}

            {effectiveDomain !== 'solid' && effectiveDomain !== 'parts' && (
              <>
                {DOMAIN_RIBBON_GROUPS[effectiveDomain].map(group => {
                  const groupKey = RIBBON_GROUP_I18N_KEY[group.label];
                  const groupLabel = groupKey ? t(groupKey) : group.label;
                  const domainLabelForAria = DOMAIN_I18N_KEY[effectiveDomain] ? t(DOMAIN_I18N_KEY[effectiveDomain]) : effectiveDomain;
                  return (
                    <div
                      key={group.label}
                      className="ribbon-group"
                      role="group"
                      aria-label={t('ribbon.groupAria.domainGroup', { domain: domainLabelForAria, group: groupLabel })}
                    >
                      <div className="ribbon-group-items">
                        {group.items
                          ? group.items.map(renderDomainItem)
                          : resolveCommandsById(group.ids, RIBBON_EXTRA_COMMANDS).map(renderStackedTile)}
                        {effectiveDomain === 'mesh' && group.label === 'Reverse' && designPluginsAction && (
                          <ToolIconButton
                            state={designPluginsAction.activeTab === 'convergent' ? 'on' : 'idle'}
                            className="ribbon-tile"
                            data-ribbon-convergent-mesh="true"
                            aria-label={t('designPlugins.ribbon.convergentLabel')}
                            aria-pressed={designPluginsAction.activeTab === 'convergent'}
                            data-tip={t('designPlugins.ribbon.convergentLabel')}
                            data-tip-desc={t('designPlugins.ribbon.convergentDesc')}
                            onClick={() => designPluginsAction.onOpen('convergent')}
                          >
                            <Icon name="cad-solid" />
                            <span className="tool-btn-label">{t('designPlugins.ribbon.convergentLabel')}</span>
                          </ToolIconButton>
                        )}
                        {effectiveDomain === 'plastic' && group.label === 'Enclosure' && designPluginsAction && (
                          <ToolIconButton
                            state={designPluginsAction.activeTab === 'mold' ? 'on' : 'idle'}
                            className="ribbon-tile"
                            data-ribbon-mold-plastics="true"
                            aria-label={t('designPlugins.ribbon.moldLabel')}
                            aria-pressed={designPluginsAction.activeTab === 'mold'}
                            data-tip={t('designPlugins.ribbon.moldLabel')}
                            data-tip-desc={t('designPlugins.ribbon.moldDesc')}
                            onClick={() => designPluginsAction.onOpen('mold')}
                          >
                            <Icon name="cad-split" />
                            <span className="tool-btn-label">{t('designPlugins.ribbon.moldLabel')}</span>
                          </ToolIconButton>
                        )}
                        {effectiveDomain === 'plastic' && group.label === 'Detail' && designPluginsAction && (
                          <ToolIconButton
                            state={designPluginsAction.activeTab === 'vcarve' ? 'on' : 'idle'}
                            className="ribbon-tile"
                            data-ribbon-vcarve-text="true"
                            aria-label={t('designPlugins.ribbon.vcarveLabel')}
                            aria-pressed={designPluginsAction.activeTab === 'vcarve'}
                            data-tip={t('designPlugins.ribbon.vcarveLabel')}
                            data-tip-desc={t('designPlugins.ribbon.vcarveDesc')}
                            onClick={() => designPluginsAction.onOpen('vcarve')}
                          >
                            <Icon name="cad-text-relief" />
                            <span className="tool-btn-label">{t('designPlugins.ribbon.vcarveLabel')}</span>
                          </ToolIconButton>
                        )}
                        {effectiveDomain === 'mesh' && group.label === 'Print Prep' && tpmsLatticeAction && (
                          <ToolIconButton
                            state={tpmsLatticeAction.active ? 'on' : 'idle'}
                            className="ribbon-tile"
                            data-ribbon-tpms-lattice="true"
                            aria-label={t('tpmsLattice.ribbonLabel')}
                            aria-pressed={tpmsLatticeAction.active}
                            data-tip={t('tpmsLattice.ribbonLabel')}
                            data-tip-desc={t('tpmsLattice.ribbonDesc')}
                            onClick={tpmsLatticeAction.onOpen}
                          >
                            <Icon name="cad-lattice" />
                            <span className="tool-btn-label">{t('tpmsLattice.ribbonLabel')}</span>
                          </ToolIconButton>
                        )}
                      </div>
                      <div className="ribbon-group-footer">{groupLabel}</div>
                    </div>
                  );
                })}
              </>
            )}

            {effectiveDomain !== 'solid' && renderTransformPatternBooleanGroup()}
          </>
        );
      })()}

      <div className="ribbon-group" role="group" aria-label={t('ribbon.groupAria.constructInspect')} data-ribbon-shared="true">
        <div className="ribbon-group-items">
          {referenceCanvases && (
            <input
              ref={canvasInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
              className="sr-only"
              aria-label={t('refCanvas.importAria')}
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) referenceCanvases.addFromFile(file);
              }}
            />
          )}
          <div ref={constructAnchorRef} className="rail-flyout-anchor">
            <ToolIconButton
              className="model-group-trigger ribbon-tile ribbon-menu-tile"
              state={isPlaneActive || openMenu === 'construct' ? 'on' : 'idle'}
              aria-expanded={openMenu === 'construct'}
              aria-label={t('ribbon.constructionPlaneAria')}
              data-tip={t('ribbon.constructTip')}
              data-tip-desc={t('ribbon.constructDesc')}
              onClick={() => toggleMenu('construct')}
            >
              <Icon name="cad-plane" />
              <span className="tool-btn-label">{t('ribbon.planes')} <Icon name="expand_more" small className="ribbon-tile-caret" /></span>
            </ToolIconButton>
            <RibbonFlyoutPortal
              open={openMenu === 'construct'}
              anchorRef={constructAnchorRef}
              align="right"
              className="rail-sublist ribbon-dropdown"
              ariaLabel="Construction planes"
            >
              <div className="ribbon-menu-section">{t('ribbon.planesSection')}</div>
              <CommandButtons list={CONSTRUCTION_PLANE_COMMANDS} {...commandStates(CONSTRUCTION_PLANE_COMMANDS, ctx)} activeId={activeId} showLabel showShortcut {...menuHandlers} />
              {referenceCanvases && (
                <>
                  <div className="ribbon-menu-section">{t('ribbon.referenceSection')}</div>
                  <ToolIconButton
                    className="model-command justify-start px-1.5"
                    state={referenceCanvases.hasSelection ? 'on' : 'idle'}
                    aria-label={t('mt.refCanvasAria')}
                    data-tip={t('ribbon.refCanvasTip')}
                    data-tip-desc={t('ribbon.refCanvasDesc')}
                    onClick={() => {
                      setOpenMenu(null);
                      canvasInputRef.current?.click();
                    }}
                  >
                    <Icon name="image" small />
                    <span className="tool-btn-label">{t('ribbon.refCanvasTip')}{referenceCanvases.count > 0 ? ` (${referenceCanvases.count})` : ''}</span>
                  </ToolIconButton>
                </>
              )}
            </RibbonFlyoutPortal>
          </div>

          <div ref={inspectAnchorRef} className="rail-flyout-anchor">
            <ToolIconButton
              className="model-group-trigger ribbon-tile ribbon-menu-tile"
              state={isInspectActive || openMenu === 'inspect' ? 'on' : 'idle'}
              aria-expanded={openMenu === 'inspect'}
              aria-label={t('ribbon.inspectToolsAria')}
              data-tip={t('ribbon.inspectTip')}
              data-tip-desc={t('ribbon.inspectDesc')}
              onClick={() => toggleMenu('inspect')}
            >
              <Icon name="cad-measure" />
              <span className="tool-btn-label">{t('ribbon.inspect')} <Icon name="expand_more" small className="ribbon-tile-caret" /></span>
            </ToolIconButton>
            <RibbonFlyoutPortal
              open={openMenu === 'inspect'}
              anchorRef={inspectAnchorRef}
              align="right"
              className="rail-sublist ribbon-dropdown"
              ariaLabel="Inspect tools menu"
            >
              {inspectCmds.length > 0 && (
                <>
                  <div className="ribbon-menu-section">{t('ribbon.measureSection')}</div>
                  <CommandButtons list={inspectCmds} {...commandStates(inspectCmds, ctx)} activeId={activeId} showLabel showShortcut {...menuHandlers} />
                </>
              )}
              {surfaceAnalysis && (
                <>
                  <div className="ribbon-menu-section">{t('ribbon.surfaceAnalysisSection')}</div>
                  {([
                    ['zebra', t('ribbon.surfaceZebra'), t('ribbon.surfaceZebraDesc')],
                    ['curvature', t('ribbon.surfaceCurvature'), t('ribbon.surfaceCurvatureDesc')],
                    ['draft', t('ribbon.surfaceDraft'), t('ribbon.surfaceDraftDesc')],
                  ] as const).map(([mode, label, desc]) => (
                    <ToolIconButton
                      key={mode}
                      className="model-command justify-start px-1.5"
                      state={surfaceAnalysis.active === mode ? 'on' : 'idle'}
                      aria-label={`Inspect ${label}`}
                      data-inspect-surface-mode={mode}
                      data-tip={label}
                      data-tip-desc={desc}
                      onClick={() => {
                        setOpenMenu(null);
                        surfaceAnalysis.onSelect(surfaceAnalysis.active === mode ? null : mode);
                      }}
                    >
                      <Icon name="visibility" small />
                      <span className="tool-btn-label">{label}</span>
                    </ToolIconButton>
                  ))}
                </>
              )}
              <div className="ribbon-menu-section">{t('ribbon.partPanelsSection')}</div>
              <InspectButtons
                bomOpen={panels.bomOpen}
                setBomOpen={v => { setOpenMenu(null); panels.setBomOpen(v); }}
                rebuildOpen={panels.rebuildOpen}
                setRebuildOpen={v => { setOpenMenu(null); panels.setRebuildOpen(v); }}
                variantsOpen={panels.variantsOpen}
                setVariantsOpen={v => { setOpenMenu(null); panels.setVariantsOpen(v); }}
                parametersOpen={panels.parametersOpen}
                onToggleParameters={panels.onToggleParameters ? () => { setOpenMenu(null); panels.onToggleParameters?.(); } : undefined}
                showDev
              />
            </RibbonFlyoutPortal>
          </div>
        </div>
        <div className="ribbon-group-footer">{t('ribbon.group.construct')}</div>
      </div>
      </div>
      {scrollState.canRight && (
        <button
          type="button"
          className="ribbon-scroll-btn ribbon-scroll-right"
          aria-label={t('ribbon.scrollRightAria')}
          title={t('ribbon.scrollRightTip')}
          data-tip={t('ribbon.scrollRightTip')}
          onClick={() => scrollRibbonBy(RIBBON_SCROLL_STEP_PX)}
        >
          <Icon name="chevron_right" small />
        </button>
      )}
    </div>
  </div>;
}

const SKETCH_CURVE_FLYOUT_TOOLS: readonly SketchTool[] = Object.freeze([
  'ellipse',
  'spline',
  'bezier',
  'equation-curve',
  'text',
  'band',
]);

export const ModelTools = memo(function ModelTools({ workspace = 'Design', inspectMode = false, initialDomain, sketch, setSketch, canvasVectorMode = null, onClearCanvasVectorMode, onSelectSketchTool, onToggleConstruction, clearSketchProfile, onFinishSketch, finishSketchDisabled, command, panels, sketchWorkspace, domainPacks, openPalette, assembleActions, referenceCanvases, variantsLauncher, surfaceAnalysis, sectionAnalysis, carveAction, tpmsLatticeAction, designPluginsAction, manufactureControls, simulateControls }: ModelToolsProps) {
  const activeKeymap = useActiveKeymap();
  const [designDomain, setDesignDomain] = useState<DesignRibbonDomainId>(initialDomain ?? 'solid');
  useEffect(() => {
    const onSwitchDomain = (event: Event) => {
      const next = (event as CustomEvent<{ domain?: DesignRibbonDomainId }>).detail?.domain;
      if (next) setDesignDomain(next);
    };
    window.addEventListener('barocss:switch-design-domain', onSwitchDomain);
    return () => window.removeEventListener('barocss:switch-design-domain', onSwitchDomain);
  }, []);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('barocss:design-domain-changed', { detail: { domain: designDomain } }));
  }, [designDomain]);
  const [activeConstraint, setActiveConstraint] = useState<SketchConstraintPreset['id'] | null>(null);
  const translate = useStudioT();
  const [curvesMenuOpen, setCurvesMenuOpen] = useState(false);
  const curvesAnchorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (canvasVectorMode) {
      setActiveConstraint(null);
      setCurvesMenuOpen(false);
    }
  }, [canvasVectorMode]);
  useEffect(() => {
    if (!curvesMenuOpen) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node | null;
      if (curvesAnchorRef.current && target && curvesAnchorRef.current.contains(target)) return;
      const el = target instanceof Element ? target : null;
      if (el?.closest('.ribbon-dropdown')) return;
      setCurvesMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCurvesMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [curvesMenuOpen]);
  if (!sketch) {
    if (inspectMode && (workspace === 'Design' || workspace === 'Assemble')) {
      return <InspectCommandRail command={command} surfaceAnalysis={surfaceAnalysis} sectionAnalysis={sectionAnalysis} />;
    }
    if (workspace === 'Assemble') {
      return <AssembleCommandRail command={command} panels={panels} assembleActions={assembleActions} domainPacks={domainPacks} openPalette={openPalette} variantsLauncher={variantsLauncher} />;
    }
    if (workspace === 'Manufacture') {
      return <ManufactureCommandRail command={command} manufactureControls={manufactureControls} openPalette={openPalette} variantsLauncher={variantsLauncher} />;
    }
    if (workspace === 'Simulate') {
      return <SimulateCommandRail command={command} simulateControls={simulateControls} openPalette={openPalette} variantsLauncher={variantsLauncher} />;
    }
    return <DesignCommandRail initialDomain={initialDomain} activeDomain={designDomain} onDomainChange={setDesignDomain} command={command} panels={panels} sketchWorkspace={sketchWorkspace} domainPacks={domainPacks} openPalette={openPalette} referenceCanvases={referenceCanvases} variantsLauncher={variantsLauncher} surfaceAnalysis={surfaceAnalysis} carveAction={carveAction} tpmsLatticeAction={tpmsLatticeAction} designPluginsAction={designPluginsAction} />;
  }
  const toolById = new Map(TOOLS.map(t => [t.tool, t]));
  const sketchToolKey = (tool: SketchTool) => (tool === 'equation-curve' ? 'equationCurve' : tool);
  const localizedSketchToolLabel = (tool: SketchTool) =>
    translate(`ribbon.sketchToolLabel.${sketchToolKey(tool)}` as Parameters<typeof translate>[0]);
  const localizedSketchToolHint = (tool: SketchTool) =>
    translate(`ribbon.sketchToolHint.${sketchToolKey(tool)}` as Parameters<typeof translate>[0]);
  const renderSketchTool = (toolId: SketchTool) => {
    const t = toolById.get(toolId);
    if (!t) return null;
    const isPressed = !canvasVectorMode && !activeConstraint && sketch.tool === t.tool;
    const toolLabel = localizedSketchToolLabel(t.tool);
    return (
      <ToolIconButton
        key={t.tool}
        className={"sketch-ribbon-tile" + (!PRIMARY_SKETCH_PILL_TOOLS.has(t.tool) && !isPressed ? " pill-secondary-slot" : "")}
        state={isPressed ? 'on' : 'idle'}
        data-tip={toolLabel}
        data-tip-key={getSketchToolShortcutLabel(t.tool, t.key, activeKeymap)}
        data-tip-desc={localizedSketchToolHint(t.tool)}
        data-tip-focus
        aria-label={toolLabel}
        aria-pressed={isPressed}
        onClick={() => {
          onClearCanvasVectorMode?.();
          setActiveConstraint(null);
          if (onSelectSketchTool) onSelectSketchTool(t.tool);
          else setSketch(s => s && switchTool(s, t.tool));
        }}
      >
        <Icon name={t.icon} />
        <span className="tool-btn-label">{translate(`ribbon.sketchTool.${sketchToolKey(t.tool)}` as Parameters<typeof translate>[0])}</span>
      </ToolIconButton>
    );
  };
  const activeCurveTool = !canvasVectorMode && !activeConstraint
    ? SKETCH_CURVE_FLYOUT_TOOLS.find(id => id === sketch.tool)
    : undefined;
  const activeCurveSpec = toolById.get(activeCurveTool ?? 'spline');
  return (
    <div className="sketch-pill-shell">
    <SketchScrollablePalette>
      {SKETCH_TOOL_GROUPS.map(group => {
        const isCurvesGroup = group.id === 'curves';
        const directTools = isCurvesGroup
          ? group.tools.filter(t => !SKETCH_CURVE_FLYOUT_TOOLS.includes(t))
          : group.tools;
        const flyoutTools = isCurvesGroup
          ? group.tools.filter(t => SKETCH_CURVE_FLYOUT_TOOLS.includes(t))
          : [];
        const groupLabel = translate(`ribbon.sketchGroup.${group.id}` as Parameters<typeof translate>[0]);
        return (
        <div key={group.id} className="sketch-tool-group" role="group" aria-label={groupLabel}>
          <div className="sketch-tool-grid">
            {directTools.map(renderSketchTool)}
            {isCurvesGroup && flyoutTools.length > 0 && (
              <div ref={curvesAnchorRef} className="rail-flyout-anchor">
                <ToolIconButton
                  className="sketch-ribbon-tile ribbon-menu-tile"
                  state={activeCurveTool || curvesMenuOpen ? 'on' : 'idle'}
                  aria-label={translate('ribbon.moreCurvesTip')}
                  aria-expanded={curvesMenuOpen}
                  data-sketch-curves-flyout="true"
                  data-tip={translate('ribbon.moreCurvesTip')}
                  data-tip-desc={translate('ribbon.moreCurvesDesc')}
                  onClick={() => setCurvesMenuOpen(o => !o)}
                >
                  <Icon name={activeCurveSpec ? activeCurveSpec.icon : 'gesture'} />
                  <span className="tool-btn-label">
                    {activeCurveTool ? translate(`ribbon.sketchTool.${sketchToolKey(activeCurveTool)}` as Parameters<typeof translate>[0]) : translate('ribbon.sketchTool.curves')}{' '}
                    <Icon name="expand_more" small className="ribbon-tile-caret" />
                  </span>
                </ToolIconButton>
                <RibbonFlyoutPortal
                  open={curvesMenuOpen}
                  anchorRef={curvesAnchorRef}
                  className="rail-sublist ribbon-dropdown"
                  ariaLabel={translate('ribbon.sketchCurveToolsAria')}
                >
                  <div className="ribbon-menu-section">{translate('ribbon.advancedCurvesSection')}</div>
                  {flyoutTools.map(toolId => {
                    const t = toolById.get(toolId);
                    if (!t) return null;
                    const toolLabel = localizedSketchToolLabel(t.tool);
                    return (
                      <ToolIconButton
                        key={t.tool}
                        className="model-command justify-start px-1.5"
                        state={sketch.tool === t.tool ? 'on' : 'idle'}
                        aria-label={toolLabel}
                        data-tip={toolLabel}
                        data-tip-key={getSketchToolShortcutLabel(t.tool, t.key, activeKeymap)}
                        data-tip-desc={localizedSketchToolHint(t.tool)}
                        onClick={() => {
                          setCurvesMenuOpen(false);
                          onClearCanvasVectorMode?.();
                          setActiveConstraint(null);
                          if (onSelectSketchTool) onSelectSketchTool(t.tool);
                          else setSketch(s => s && switchTool(s, t.tool));
                        }}
                      >
                        <Icon name={t.icon} small />
                        <span className="tool-btn-label">{toolLabel}</span>
                      </ToolIconButton>
                    );
                  })}
                </RibbonFlyoutPortal>
              </div>
            )}
            {group.id === 'modify' && (
              <>
                <ToolIconButton
                  className="sketch-ribbon-tile"
                  state={sketch.construct ? 'on' : 'idle'}
                  data-tip={translate('ribbon.constructionTip')}
                  data-tip-focus
                  aria-pressed={!!sketch.construct}
                  data-tip-key={getShortcutLabel('sketch.toggleConstruction', activeKeymap) ?? 'X'}
                  data-tip-desc={translate('ribbon.constructionDesc')}
                  aria-label={translate('ribbon.constructionTip')}
                  onClick={() => (onToggleConstruction ? onToggleConstruction() : setSketch(s => s && { ...s, construct: !s.construct }))}
                >
                  <Icon name="cad-sk-construction" />
                  <span className="tool-btn-label">{translate('ribbon.sketchTool.const')}</span>
                </ToolIconButton>
                {(sketch.done ?? []).some(d => d.construction) && (
                  <ToolIconButton
                    className="sketch-ribbon-tile"
                    state={sketch.hideConstruction ? 'on' : 'idle'}
                    data-tip={sketch.hideConstruction ? translate('ribbon.showConstruction') : translate('ribbon.hideConstruction')}
                    data-tip-desc={translate('ribbon.hideConstructionDesc')}
                    aria-label={sketch.hideConstruction ? translate('ribbon.showConstruction') : translate('ribbon.hideConstruction')}
                    aria-pressed={!!sketch.hideConstruction}
                    title={sketch.hideConstruction ? translate('ribbon.showConstruction') : translate('ribbon.hideConstruction')}
                    onClick={() => setSketch(s => s && { ...s, hideConstruction: !s.hideConstruction })}
                  >
                    <Icon name={sketch.hideConstruction ? 'visibility_off' : 'visibility'} />
                    <span className="tool-btn-label">{sketch.hideConstruction ? translate('tree.row.show') : translate('tree.row.hide')}</span>
                  </ToolIconButton>
                )}
                <ToolIconButton
                  className="sketch-ribbon-tile"
                  data-tip={translate('ribbon.clearProfileTip')}
                  data-tip-desc={translate('ribbon.clearProfileDesc')}
                  aria-label={translate('ribbon.clearProfileTip')}
                  onClick={clearSketchProfile}
                >
                  <Icon name="ink_eraser" />
                  <span className="tool-btn-label">{translate('ribbon.sketchTool.clear')}</span>
                </ToolIconButton>
              </>
            )}
          </div>
          <div className="sketch-tool-group-label">{groupLabel}</div>
        </div>
        );
      })}
      <div className="sketch-tool-group pill-secondary-slot" role="group" aria-label={translate('ribbon.sketchGroup.constraints')} data-sketch-constraints-group="true">
        <div className="sketch-tool-grid sketch-constraints-grid">
          {SKETCH_CONSTRAINT_PRESETS.map(preset => {
            const constraintLabel = translate(`ribbon.constraintLabel.${preset.id}` as Parameters<typeof translate>[0]);
            const constraintHint = translate(`ribbon.constraintHint.${preset.id}` as Parameters<typeof translate>[0]);
            return (
              <ToolIconButton
                key={preset.id}
                className="sketch-ribbon-tile sketch-constraint-tile"
                state={!canvasVectorMode && activeConstraint === preset.id ? 'on' : 'idle'}
                aria-label={translate('ribbon.constraintAria', { label: constraintLabel })}
                aria-pressed={!canvasVectorMode && activeConstraint === preset.id}
                data-sketch-constraint={preset.id}
                data-tip={constraintLabel}
                data-tip-desc={constraintHint}
                onClick={() => {
                  onClearCanvasVectorMode?.();
                  setActiveConstraint(prev => (prev === preset.id ? null : preset.id));
                  if (sketch.tool !== 'select') {
                    if (onSelectSketchTool) onSelectSketchTool('select');
                    else setSketch(s => s && switchTool(s, 'select'));
                  }
                }}
              >
                <span className="sketch-constraint-glyph" aria-hidden="true">{preset.glyph}</span>
                <span className="tool-btn-label">{translate(`ribbon.constraint.${preset.id}` as Parameters<typeof translate>[0])}</span>
              </ToolIconButton>
            );
          })}
        </div>
        <div className="sketch-tool-group-label">{translate('ribbon.sketchGroup.constraints')}</div>
      </div>
      <div className="sketch-tool-group pill-secondary-slot" role="group" aria-label={translate('ribbon.sketchGroup.create3dAria')}>
        <div className="sketch-tool-grid">
          {SKETCH_LAUNCH_FEATURES.map(cmd => {
            const cmdLabel = localizedRibbonLabel(cmd, translate);
            return (
              <ToolIconButton
                key={cmd.id}
                className="sketch-ribbon-tile"
                data-tip={translate('ribbon.finishSketchAndStart', { label: cmdLabel })}
                data-tip-desc={translate('ribbon.finishSketchAndStartDesc')}
                aria-label={cmdLabel}
                onClick={() => command.startTool(cmd)}
              >
                <Icon name={commandIconName(cmd.id, cmd.icon)} />
                <span className="tool-btn-label">{cmdLabel}</span>
              </ToolIconButton>
            );
          })}
        </div>
        <div className="sketch-tool-group-label">{translate('ribbon.group.create')}</div>
      </div>
    </SketchScrollablePalette>
      {onFinishSketch && (
        <div className="sketch-finish-pill-slot">
          <Button
            type="button"
            variant="default"
            size="sm"
            className="floating-finish-sketch-btn"
            data-floating-finish-sketch="true"
            disabled={finishSketchDisabled}
            onClick={onFinishSketch}
          >
            <Icon name="check" small />
            <span>{translate('topbar.finish')}</span>
          </Button>
        </div>
      )}
    </div>
  );
});

function SketchScrollablePalette({ children }: { children: ReactNode }) {
  const t = useStudioT();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [scrollState, setScrollState] = useState({ canLeft: false, canRight: false });
  const syncScroll = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setScrollState(prev => (prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }));
    syncClippedRibbonItems(el);
  }, []);
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    syncClippedRibbonItems(el);
    const rafId = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(() => syncClippedRibbonItems(rowRef.current))
      : null;
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [scrollState.canLeft, scrollState.canRight]);
  useEffect(() => {
    syncScroll();
    const el = rowRef.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncScroll) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncScroll);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncScroll);
    };
  }, [syncScroll]);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
  }, []);
  const scrollByStep = (delta: number) => {
    const el = rowRef.current;
    if (!el) return;
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      el.scrollLeft += delta;
    }
    syncScroll();
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(syncScroll);
    }
    if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(syncScroll, 220);
  };
  return (
    <div
      className="ribbon-command-viewport sketch-ribbon-viewport"
      data-overflow-left={scrollState.canLeft ? '1' : '0'}
      data-overflow-right={scrollState.canRight ? '1' : '0'}
    >
      {scrollState.canLeft && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ribbon-scroll-btn ribbon-scroll-left h-full rounded-none"
          aria-label={t('ribbon.sketchScrollLeftAria')}
          onClick={() => scrollByStep(-RIBBON_SCROLL_STEP_PX)}
        >
          <Icon name="chevron_left" small />
        </Button>
      )}
      <div
        ref={rowRef}
        className="sketch-tool-palette"
        data-sketch-palette="categorized"
        onScroll={syncScroll}
        onWheel={e => {
          const el = rowRef.current;
          if (!el || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
          if (el.scrollWidth <= el.clientWidth + 2) return;
          el.scrollLeft += e.deltaY;
        }}
      >
        {children}
      </div>
      {scrollState.canRight && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ribbon-scroll-btn ribbon-scroll-right h-full rounded-none"
          aria-label={t('ribbon.sketchScrollRightAria')}
          onClick={() => scrollByStep(RIBBON_SCROLL_STEP_PX)}
        >
          <Icon name="chevron_right" small />
        </Button>
      )}
    </div>
  );
}
