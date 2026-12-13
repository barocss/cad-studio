import { memo, Profiler, type ReactNode, type Ref } from 'react';
import { ToolIconButton } from '@/components/ui/tool-button';
import { LEFT_PANEL_TABS, type LeftPanelTab } from '../app/workspaceIa';
import { onBlockRender } from '../devRenders';
import { LEFT_PANEL_WIDTH, LEFT_STRIP } from '../layout/useLayout';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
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
  hidden?: boolean;
  badges?: Partial<Record<LeftPanelTab, number | string | null>>;
  onToggle(): void;
  onSelectTab(tab: LeftPanelTab): void;
  onCollapse?(): void;
  treeContent: ReactNode;
  specsContent: ReactNode;
  versionsContent: ReactNode;
}

/**
 * Collapsible 260px Left Navigation Panel (#934):
 * Replaces the single scrolling right dock's stacked Browser/Specs/Versions pile
 * with 3 clean tabs: Tree, Specs, and Versions.
 */
export const LeftNavigationPanel = memo(function LeftNavigationPanel({
  ref,
  open,
  tab,
  hidden = false,
  badges,
  onToggle,
  onSelectTab,
  onCollapse,
  treeContent,
  specsContent,
  versionsContent,
}: LeftNavigationPanelProps) {
  const t = useStudioT();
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

  return (
    <Profiler id="left-nav" onRender={onBlockRender}>
      <aside
        ref={ref}
        className="left-nav"
        style={{ width: LEFT_PANEL_WIDTH }}
        aria-label="Workspace navigator"
        data-left-panel="open"
        data-left-tab={tab}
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
            data-tip="Collapse panel"
            onClick={() => {
              onCollapse?.();
              onToggle();
            }}
          >
            <Icon name="left_panel_close" small />
          </ToolIconButton>
        </div>

        <div className="left-nav-scroll" role="tabpanel" aria-label={LEFT_PANEL_TABS.find(t => t.id === tab)?.label}>
          {tab === 'tree' && treeContent}
          {tab === 'specs' && specsContent}
          {tab === 'versions' && versionsContent}
        </div>
      </aside>
    </Profiler>
  );
});
