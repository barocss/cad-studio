import {
  memo,
  Profiler,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { ToolIconButton } from '@/components/ui/tool-button';
import { LEFT_PANEL_TABS, type LeftPanelTab } from '../app/workspaceIa';
import { onBlockRender } from '../devRenders';
import { LEFT_PANEL_MAX, LEFT_PANEL_MIN, LEFT_PANEL_WIDTH, LEFT_STRIP } from '../layout/useLayout';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  getWorkspaceTreeRoleLabel,
  type StudioWorkspaceId,
} from '../utils/workspaceViewportLayout';
import { Icon } from './atoms';

const LEFT_TAB_I18N_KEY: Readonly<Record<LeftPanelTab, StudioI18nKey>> = Object.freeze({
  tree: 'nav.tree',
  specs: 'nav.specs',
  versions: 'nav.versions',
});

export interface LeftNavigationPanelProps {
  ref?: Ref<HTMLElement>;
  open: boolean;
  tab: LeftPanelTab;
  workspace?: StudioWorkspaceId;
  hidden?: boolean;
  width?: number;
  maxWidth?: number;
  onWidth?(width: number): void;
  onResetWidth?(): void;
  badges?: Partial<Record<LeftPanelTab, number | string | null>>;
  onToggle(): void;
  onSelectTab(tab: LeftPanelTab): void;
  onCollapse?(): void;
  treeContent: ReactNode;
  specsContent: ReactNode;
  versionsContent: ReactNode;
}

/**
 * Collapsible & drag-resizable Left Navigation Panel (default 260px, range 200-440px):
 * Replaces the single scrolling right dock's stacked Browser/Specs/Versions pile
 * with 3 clean tabs: Tree, Specs, and Versions.
 */
export const LeftNavigationPanel = memo(function LeftNavigationPanel({
  ref,
  open,
  tab,
  workspace = 'model',
  hidden = false,
  width = LEFT_PANEL_WIDTH,
  maxWidth = LEFT_PANEL_MAX,
  onWidth,
  onResetWidth,
  badges,
  onToggle,
  onSelectTab,
  onCollapse,
  treeContent,
  specsContent,
  versionsContent,
}: LeftNavigationPanelProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [resizing, setResizing] = useState(false);
  const treeRoleLabel = getWorkspaceTreeRoleLabel(workspace, locale);

  if (hidden) return null;

  if (!open) {
    return (
      <aside
        ref={ref}
        className="left-nav-strip"
        style={{ width: LEFT_STRIP }}
        aria-label="Left panel"
        data-left-panel="collapsed"
      >
        {LEFT_PANEL_TABS.map(item => (
          <ToolIconButton
            key={item.id}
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
      </aside>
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
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    const code = e.code;
    const step = e.shiftKey ? 48 : 16;
    if (code === 'ArrowRight' || (!code && e.key === 'ArrowRight')) {
      e.preventDefault();
      onWidth(clampToAllowed(width + step));
    } else if (code === 'ArrowLeft' || (!code && e.key === 'ArrowLeft')) {
      e.preventDefault();
      onWidth(clampToAllowed(width - step));
    } else if ((code === 'Home' || (!code && e.key === 'Home')) && onResetWidth) {
      e.preventDefault();
      onResetWidth();
    }
  };

  return (
    <Profiler id="left-nav" onRender={onBlockRender}>
      <aside
        ref={ref}
        className="left-nav overflow-x-hidden min-w-0"
        style={{ width }}
        aria-label={tab === 'tree' ? treeRoleLabel : 'Workspace navigator'}
        data-left-panel="open"
        data-left-tab={tab}
        data-left-tree-role={treeRoleLabel}
        data-focus-scope={tab === 'tree' ? 'model-tree' : tab === 'versions' ? 'versions' : 'inspector'}
      >
        <div className="left-nav-head">
          <div className="left-nav-tabs" role="tablist" aria-label="Navigator tabs">
            {LEFT_PANEL_TABS.map(item => {
              const active = tab === item.id;
              const badge = badges?.[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={'left-nav-tab' + (active ? ' on' : '')}
                  onClick={() => onSelectTab(item.id)}
                >
                  <Icon name={item.icon} small />
                  <span>{t(LEFT_TAB_I18N_KEY[item.id])}</span>
                  {badge !== null && badge !== undefined && badge !== 0 && badge !== '' && (
                    <span className="left-nav-badge">{badge}</span>
                  )}
                </button>
              );
            })}
          </div>
          <ToolIconButton
            size="tiny"
            data-reference-return
            aria-label="Collapse left panel"
            data-tip={t('leftNav.collapsePanelTip')}
            onClick={() => {
              onCollapse?.();
              onToggle();
            }}
          >
            <Icon name="left_panel_close" small />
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
