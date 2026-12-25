import {
  memo,
  Profiler,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { ToolIconButton } from '@/components/ui/tool-button';
import { LEFT_PANEL_TABS, type LeftPanelTab, type LegacyWorkspaceMode, type StudioWorkspace } from '../app/workspaceIa';
import { onBlockRender } from '../devRenders';
import { LEFT_PANEL_MAX, LEFT_PANEL_MIN, LEFT_PANEL_WIDTH, LEFT_RAIL_WIDTH, LEFT_STRIP } from '../layout/useLayout';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { Icon } from './atoms';

const LEFT_TAB_I18N_KEY: Readonly<Record<LeftPanelTab, StudioI18nKey>> = Object.freeze({
  tree: 'nav.tree',
  specs: 'nav.specs',
  versions: 'nav.versions',
});

export type WorkbenchRailModeId =
  | 'Select'
  | 'Design'
  | 'Sketch'
  | 'Assemble'
  | 'Inspect'
  | 'Draw'
  | 'Manufacture'
  | 'Simulate'
  | 'Render';

export interface WorkbenchRailProps {
  readonly activeWorkspace: StudioWorkspace;
  readonly sketching: boolean;
  readonly hasActiveCommand: boolean;
  readonly pointerSelectMode?: boolean;
  readonly inspecting: boolean;
  readonly rememberFocus?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  readonly onSelectPointerMode: () => void;
  readonly onRequestWorkspace: (mode: LegacyWorkspaceMode, event: ReactMouseEvent<HTMLButtonElement>) => void;
  readonly onRequestSketch: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  readonly onFinishSketch: () => void;
  readonly onRequestInspect: () => void;
  readonly onOpenPreferences: () => void;
  readonly onOpenHelp: () => void;
}

export interface LeftNavigationPanelProps {
  ref?: Ref<HTMLElement>;
  open: boolean;
  tab: LeftPanelTab;
  hidden?: boolean;
  width?: number;
  maxWidth?: number;
  onWidth?(width: number): void;
  onResetWidth?(): void;
  badges?: Partial<Record<LeftPanelTab, number | string | null>>;
  workbenchRail?: WorkbenchRailProps;
  onToggle(): void;
  onSelectTab(tab: LeftPanelTab): void;
  onCollapse?(): void;
  treeContent: ReactNode;
  specsContent: ReactNode;
  versionsContent: ReactNode;
}

interface RailItemDef {
  readonly id: WorkbenchRailModeId;
  readonly icon: string;
  readonly labelKey: StudioI18nKey;
  readonly tipKey: StudioI18nKey;
}

const RAIL_ITEMS: readonly RailItemDef[] = Object.freeze([
  { id: 'Select', icon: 'arrow_selector_tool', labelKey: 'rail.select', tipKey: 'rail.selectTip' },
  { id: 'Design', icon: 'cad-body-cube', labelKey: 'workspace.design', tipKey: 'workspace.design' },
  { id: 'Sketch', icon: 'cad-sketch', labelKey: 'rail.sketch', tipKey: 'rail.sketchTip' },
  { id: 'Assemble', icon: 'widgets', labelKey: 'rail.assemble', tipKey: 'workspace.assemble' },
  { id: 'Draw', icon: 'architecture', labelKey: 'workspace.draw', tipKey: 'workspace.tip.draw' },
  { id: 'Manufacture', icon: 'precision_manufacturing', labelKey: 'rail.manufacture', tipKey: 'workspace.tip.manufacture' },
  { id: 'Simulate', icon: 'analytics', labelKey: 'rail.simulate', tipKey: 'workspace.tip.simulate' },
  { id: 'Inspect', icon: 'cad-measure', labelKey: 'rail.inspect', tipKey: 'rail.inspectTip' },
  { id: 'Render', icon: 'photo_camera', labelKey: 'workspace.render', tipKey: 'workspace.render' },
]);

function isRailItemActive(id: WorkbenchRailModeId, rail: WorkbenchRailProps): boolean {
  if (rail.sketching) return id === 'Sketch';
  if (rail.inspecting && (rail.activeWorkspace === 'Design' || rail.activeWorkspace === 'Assemble')) {
    return id === 'Inspect';
  }
  if (rail.activeWorkspace === 'Design') {
    if (rail.pointerSelectMode && !rail.hasActiveCommand) return id === 'Select';
    return id === 'Design';
  }
  return rail.activeWorkspace === id;
}

/**
 * Hybrid 2+3 Phase 3 Left Sidebar:
 * - 52px Slim Vertical Workbench Icon Rail (real wired workbench modes + Preferences & Help)
 * - 240px Floating/Collapsible Browser Tree Card (Tree / Specs / Versions)
 * - 32px Responsive Mini-Pill when collapsed or <1280px
 */
export const LeftNavigationPanel = memo(function LeftNavigationPanel({
  ref,
  open,
  tab,
  hidden = false,
  width = LEFT_PANEL_WIDTH,
  maxWidth = LEFT_PANEL_MAX,
  onWidth,
  onResetWidth,
  badges,
  workbenchRail,
  onToggle,
  onSelectTab,
  onCollapse,
  treeContent,
  specsContent,
  versionsContent,
}: LeftNavigationPanelProps) {
  const t = useStudioT();
  const [resizing, setResizing] = useState(false);

  const railNode = workbenchRail ? (
    <nav
      className="workbench-icon-rail"
      style={{ width: LEFT_RAIL_WIDTH }}
      aria-label="Workbench modes"
      data-workbench-rail="true"
      data-workspace-mode={workbenchRail.activeWorkspace}
    >
      <div className="workbench-rail-modes">
        {RAIL_ITEMS.map(item => {
          const active = isRailItemActive(item.id, workbenchRail);
          const label = t(item.labelKey);
          const tip = t(item.tipKey);
          return (
            <ToolIconButton
              key={item.id}
              className={'workbench-rail-btn' + (active ? ' on' : '')}
              state={active ? 'on' : 'idle'}
              aria-label={item.id === 'Assemble' ? tip : label}
              aria-pressed={active}
              data-rail-mode={item.id}
              data-rail-active={active ? 'true' : undefined}
              data-workspace-btn={
                item.id === 'Design' || item.id === 'Assemble' || item.id === 'Draw' || item.id === 'Simulate' || item.id === 'Render'
                  ? item.id
                  : undefined
              }
              data-tip={label}
              data-tip-desc={tip !== label ? tip : undefined}
              onPointerDown={workbenchRail.rememberFocus}
              onClick={event => {
                if (item.id === 'Select') {
                  workbenchRail.onSelectPointerMode();
                } else if (item.id === 'Sketch') {
                  if (workbenchRail.sketching) workbenchRail.onFinishSketch();
                  else workbenchRail.onRequestSketch(event);
                } else if (item.id === 'Inspect') {
                  workbenchRail.onRequestInspect();
                } else {
                  workbenchRail.onRequestWorkspace(item.id, event);
                }
              }}
            >
              <Icon name={item.icon} />
              <span className="workbench-rail-label">{label}</span>
            </ToolIconButton>
          );
        })}
      </div>
      <div className="workbench-rail-footer">
        <ToolIconButton
          size="tiny"
          className="workbench-rail-util"
          aria-label={t('rail.settings')}
          data-tip={t('rail.settings')}
          onClick={workbenchRail.onOpenPreferences}
        >
          <Icon name="settings" small />
        </ToolIconButton>
        <ToolIconButton
          size="tiny"
          className="workbench-rail-util"
          aria-label={t('rail.help')}
          data-tip={t('rail.help')}
          onClick={workbenchRail.onOpenHelp}
        >
          <Icon name="help" small />
        </ToolIconButton>
      </div>
    </nav>
  ) : null;

  if (hidden) {
    return railNode;
  }

  const treeCount = badges?.tree;
  const miniPillTitle =
    treeCount !== null && treeCount !== undefined && treeCount !== ''
      ? `${t('leftNav.browserMiniPill')} (${treeCount})`
      : t('leftNav.browserMiniPill');

  if (!open) {
    return (
      <>
        {railNode}
        <aside
          ref={ref}
          className="left-nav-strip"
          style={{ width: LEFT_STRIP }}
          aria-label="Left panel"
          data-left-panel="collapsed"
          data-browser-mini-pill="true"
        >
          <ToolIconButton
            size="tiny"
            className="browser-mini-pill-trigger h-auto min-h-[118px] w-[26px] flex-col justify-start gap-1.5 px-0.5 py-1.5 overflow-visible"
            aria-label={t('leftNav.expandBrowserAria')}
            title={t('leftNav.expandBrowserAria')}
            data-browser-mini-expand="true"
            data-tip={miniPillTitle}
            onClick={() => {
              onSelectTab('tree');
              onToggle();
            }}
          >
            <Icon name="chevron_right" small />
            <span className="browser-mini-pill-label">{miniPillTitle}</span>
          </ToolIconButton>
          <div className="browser-mini-pill-tabs">
            {LEFT_PANEL_TABS.map(item => (
              <ToolIconButton
                key={item.id}
                size="tiny"
                state={tab === item.id ? 'on' : 'idle'}
                aria-label={`Open ${t(LEFT_TAB_I18N_KEY[item.id])}`}
                data-tip={t(LEFT_TAB_I18N_KEY[item.id])}
                onClick={() => {
                  onSelectTab(item.id);
                  onToggle();
                }}
              >
                <Icon name={item.icon} small />
              </ToolIconButton>
            ))}
          </div>
        </aside>
      </>
    );
  }

  const clampToAllowed = (raw: number) => Math.max(LEFT_PANEL_MIN, Math.min(maxWidth, Math.round(raw)));

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!onWidth || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const x0 = e.clientX;
    const w0 = width;
    setResizing(true);
    try { handle.setPointerCapture(e.pointerId); } catch { /* synthetic tests */ }
    const onMove = (m: PointerEvent) => {
      onWidth(clampToAllowed(w0 + (m.clientX - x0)));
    };
    const cleanup = () => {
      setResizing(false);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', cleanup);
      handle.removeEventListener('pointercancel', cleanup);
      handle.removeEventListener('lostpointercapture', cleanup);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', cleanup);
    handle.addEventListener('pointercancel', cleanup);
    handle.addEventListener('lostpointercapture', cleanup);
  };

  const handleResizeKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!onWidth) return;
    const step = e.shiftKey ? 48 : 16;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onWidth(clampToAllowed(width + step));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onWidth(clampToAllowed(width - step));
    } else if (e.key === 'Home' && onResetWidth) {
      e.preventDefault();
      onResetWidth();
    }
  };

  const browserHeaderTitle =
    treeCount !== null && treeCount !== undefined && treeCount !== ''
      ? `${t('leftNav.browserTitle')} (${treeCount})`
      : t('leftNav.browserTitle');

  return (
    <Profiler id="left-nav" onRender={onBlockRender}>
      {railNode}
      <aside
        ref={ref}
        className="left-nav overflow-x-hidden min-w-0"
        style={{ width }}
        aria-label="Workspace navigator"
        data-left-panel="open"
        data-left-tab={tab}
        data-focus-scope={tab === 'tree' ? 'model-tree' : tab === 'versions' ? 'versions' : 'inspector'}
      >
        <div className="left-nav-head">
          <span className="left-nav-card-title" title={browserHeaderTitle}>{browserHeaderTitle}</span>
          <div className="left-nav-tabs" role="tablist" aria-label="Navigator tabs">
            {LEFT_PANEL_TABS.map(item => {
              const active = tab === item.id;
              const badge = item.id === 'specs' ? badges?.[item.id] : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={t(LEFT_TAB_I18N_KEY[item.id])}
                  title={t(LEFT_TAB_I18N_KEY[item.id])}
                  className={'left-nav-tab relative' + (active ? ' on' : '')}
                  onClick={() => onSelectTab(item.id)}
                >
                  <Icon name={item.icon} small />
                  <span className="left-nav-tab-text sr-only">{t(LEFT_TAB_I18N_KEY[item.id])}</span>
                  {badge !== null && badge !== undefined && badge !== 0 && badge !== '' && (
                    <span
                      className="left-nav-tab-badge pointer-events-none absolute -right-1 -top-1 inline-flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9px] font-semibold leading-none text-primary-foreground"
                      data-left-tab-badge={item.id}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <ToolIconButton
            size="tiny"
            data-reference-return
            aria-label={t('leftNav.collapsePanelAria')}
            title={t('leftNav.collapsePanelAria')}
            data-tip={t('leftNav.collapsePanelTip')}
            onClick={() => {
              onCollapse?.();
              onToggle();
            }}
          >
            <Icon name="chevron_left" small />
          </ToolIconButton>
        </div>

        <div className="left-nav-scroll" role="tabpanel" aria-label={LEFT_PANEL_TABS.find(item => item.id === tab)?.label}>
          {tab === 'tree' && treeContent}
          {tab === 'specs' && specsContent}
          {tab === 'versions' && versionsContent}
        </div>

        {onWidth && (
          <div
            className="left-nav-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label={t('layout.resizeLeftPanel')}
            aria-valuenow={Math.round(width)}
            aria-valuemin={LEFT_PANEL_MIN}
            aria-valuemax={maxWidth}
            title={t('layout.resizeLeftPanelTip')}
            tabIndex={0}
            data-left-nav-resize="true"
            data-resizing={resizing ? 'true' : undefined}
            onPointerDown={handleResizePointerDown}
            onDoubleClick={() => onResetWidth?.()}
            onKeyDown={handleResizeKeyDown}
          />
        )}
      </aside>
    </Profiler>
  );
});
