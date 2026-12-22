// Compact 6-group left tool rail with keyboard-accessible flyout menus for DrawingWorkspace.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Icon, Kbd } from '../atoms';
import { useStudioT, type StudioTranslateFn } from '../../i18n/StudioLocaleContext';
import type { Tool } from './workspaceTypes';
import {
  DRAWING_TOOL_GROUPS,
  activeToolForGroup,
  defaultLastToolByGroup,
  drawingToolById,
  isFlyoutGroup,
  nextOpenFlyout,
  rememberGroupTool,
  type DrawingToolGroupId,
} from './drawingToolGroups';

export interface DrawingToolRailProps {
  tool: Tool;
  onSelectTool(tool: Tool): void;
  onOpenShortcutHelp(): void;
  shortcutButtonRef?: RefObject<HTMLButtonElement | null>;
  onFitSheet(): void;
  onOpenStandaloneFrame?(): void;
  /** Controlled flyout group id (optional; defaults to internal state). */
  openGroup?: DrawingToolGroupId | null;
  onOpenGroupChange?(group: DrawingToolGroupId | null): void;
  lastByGroup?: Partial<Record<DrawingToolGroupId, Tool>>;
}

export interface DrawingToolRailViewProps {
  tool: Tool;
  openGroup: DrawingToolGroupId | null;
  lastByGroup: Partial<Record<DrawingToolGroupId, Tool>>;
  onOpenGroupChange(group: DrawingToolGroupId | null): void;
  onSelectTool(tool: Tool): void;
  onOpenShortcutHelp(): void;
  onFitSheet(): void;
  onOpenStandaloneFrame?(): void;
  railRef?: RefObject<HTMLElement | null>;
  shortcutButtonRef?: RefObject<HTMLButtonElement | null>;
  setTriggerRef?(groupId: DrawingToolGroupId, el: HTMLButtonElement | null): void;
  focusTrigger?(groupId: DrawingToolGroupId): void;
  t?: StudioTranslateFn;
}

export function DrawingToolRailView({
  tool,
  openGroup,
  lastByGroup,
  onOpenGroupChange,
  onSelectTool,
  onOpenShortcutHelp,
  onFitSheet,
  onOpenStandaloneFrame,
  railRef,
  shortcutButtonRef,
  setTriggerRef,
  focusTrigger,
  t,
}: DrawingToolRailViewProps) {
  const trGroupLabel = (groupId: DrawingToolGroupId, fallback: string) => {
    if (!t) return fallback;
    const key = `drawing.rail.group.${groupId}` as Parameters<StudioTranslateFn>[0];
    const val = t(key);
    return val && val !== key ? val : fallback;
  };
  const trToolLabel = (toolId: Tool, fallback: string) => {
    if (!t) return fallback;
    const key = `drawing.tool.${toolId}.label` as Parameters<StudioTranslateFn>[0];
    const val = t(key);
    return val && val !== key ? val : fallback;
  };
  const trToolHint = (toolId: Tool, fallback: string) => {
    if (!t) return fallback;
    const key = `drawing.tool.${toolId}.hint` as Parameters<StudioTranslateFn>[0];
    const val = t(key);
    return val && val !== key ? val : fallback;
  };
  const railAria = (t && t('drawing.rail.aria')) || 'Drawing tools';
  const fcfLabel = (t && t('drawing.rail.featureControlFrame')) || 'Feature control frame';
  const fcfDesc = (t && t('drawing.rail.featureControlFrameDesc')) || 'Place a standalone geometric control frame on the sheet';
  const shortcutsTip = (t && t('drawing.rail.shortcuts')) || 'Drawing keyboard shortcuts';
  const fitSheetTip = (t && t('drawing.rail.fitSheet')) || 'Fit the sheet';
  const handleMenuKeyDown = (groupId: DrawingToolGroupId, event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onOpenGroupChange(null);
      focusTrigger?.(groupId);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]'));
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowDown'
            ? (index + 1 + items.length) % items.length
            : (index - 1 + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  return (
    <nav ref={railRef} className="card dw-tools" aria-label={railAria}>
      {DRAWING_TOOL_GROUPS.map(group => {
        const flyout = isFlyoutGroup(group);
        const groupActive = group.tools.includes(tool);
        const displayTool = activeToolForGroup(group, tool, lastByGroup);
        const isOpen = flyout && openGroup === group.id;

        const localizedGroup = trGroupLabel(group.id, group.label);
        const localizedDisplayLabel = trToolLabel(displayTool.tool, displayTool.label);
        const localizedDisplayHint = trToolHint(displayTool.tool, displayTool.hint);
        const directTitle = localizedDisplayHint
          ? `${localizedDisplayLabel} (${displayTool.key}) — ${localizedDisplayHint}`
          : `${localizedDisplayLabel} (${displayTool.key})`;
        const flyoutTitle = localizedDisplayHint
          ? `${localizedGroup} · ${localizedDisplayLabel} (${displayTool.key}) — ${localizedDisplayHint}`
          : `${localizedGroup} · ${localizedDisplayLabel} (${displayTool.key})`;

        if (!flyout) {
          return (
            <button
              key={group.id}
              type="button"
              className={'tool' + (groupActive ? ' on' : '')}
              data-tool-group={group.id}
              data-active-tool={displayTool.tool}
              aria-label={localizedDisplayLabel}
              title={directTitle}
              aria-pressed={groupActive}
              data-tip={localizedDisplayLabel}
              data-tip-key={displayTool.key}
              data-tip-desc={localizedDisplayHint}
              data-tip-focus
              onClick={() => {
                onOpenGroupChange(null);
                onSelectTool(displayTool.tool);
              }}
            >
              <Icon name={displayTool.icon} />
            </button>
          );
        }

        const menuId = `dw-flyout-${group.id}`;
        return (
          <div key={group.id} className="dw-tool-group" data-tool-group={group.id}>
            <button
              ref={el => {
                setTriggerRef?.(group.id, el);
              }}
              type="button"
              className={'tool dw-flyout-trigger' + (groupActive ? ' on' : '') + (isOpen ? ' open' : '')}
              data-tool-group={group.id}
              data-active-tool={displayTool.tool}
              aria-label={localizedGroup}
              title={flyoutTitle}
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-controls={menuId}
              aria-pressed={groupActive}
              data-tip={`${localizedGroup} · ${localizedDisplayLabel}`}
              data-tip-key={displayTool.key}
              data-tip-desc={localizedDisplayHint}
              data-tip-focus
              onClick={() => onOpenGroupChange(nextOpenFlyout(openGroup, group.id))}
              onKeyDown={event => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                  event.preventDefault();
                  onOpenGroupChange(group.id);
                } else if (event.key === 'Escape' && isOpen) {
                  event.preventDefault();
                  event.stopPropagation();
                  onOpenGroupChange(null);
                }
              }}
            >
              <Icon name={displayTool.icon} />
              <span className="dw-flyout-caret" aria-hidden="true" />
            </button>
            {isOpen && (
              <div
                id={menuId}
                className="card dw-flyout"
                role="menu"
                aria-label={localizedGroup}
                onKeyDown={event => handleMenuKeyDown(group.id, event)}
              >
                <div className="dw-flyout-title">{localizedGroup}</div>
                {group.tools.map(memberId => {
                  const member = drawingToolById(memberId);
                  const memberActive = tool === member.tool;
                  const memberLabel = trToolLabel(member.tool, member.label);
                  const memberHint = trToolHint(member.tool, member.hint);
                  return (
                    <button
                      key={member.tool}
                      type="button"
                      role="menuitemradio"
                      aria-label={memberLabel}
                      title={memberHint ? `${memberLabel} — ${memberHint}` : memberLabel}
                      aria-checked={memberActive}
                      className={'dw-flyout-item' + (memberActive ? ' on' : '')}
                      data-tool={member.tool}
                      data-tip={memberLabel}
                      data-tip-key={member.key}
                      data-tip-desc={memberHint}
                      onClick={() => {
                        onSelectTool(member.tool);
                        onOpenGroupChange(null);
                      }}
                    >
                      <Icon name={member.icon} small />
                      <span className="dw-flyout-label">{memberLabel}</span>
                      <Kbd>{member.key}</Kbd>
                    </button>
                  );
                })}
                {group.id === 'gdt' && (
                  <button
                    type="button"
                    role="menuitem"
                    className="dw-flyout-item"
                    data-action="add-standalone-frame"
                    aria-label={fcfLabel}
                    title={fcfDesc ? `${fcfLabel} — ${fcfDesc}` : fcfLabel}
                    data-tip={fcfLabel}
                    data-tip-desc={fcfDesc}
                    onClick={() => {
                      onOpenGroupChange(null);
                      if (onOpenStandaloneFrame) {
                        onOpenStandaloneFrame();
                        return;
                      }
                      const openStandaloneControls = (remainingAttempts: number) => {
                        const details = document.querySelector<HTMLDetailsElement>('details[aria-label="Standalone geometric controls"]');
                        if (details) {
                          details.open = true;
                          details.scrollIntoView({ block: 'nearest' });
                          const addBtn = Array.from(details.querySelectorAll<HTMLButtonElement>('button')).find(
                            btn => btn.textContent?.includes('Add standalone frame'),
                          );
                          if (addBtn && !addBtn.disabled) addBtn.click();
                          else addBtn?.focus();
                          return;
                        }
                        if (remainingAttempts <= 0 || typeof window === 'undefined') return;
                        window.requestAnimationFrame(() => openStandaloneControls(remainingAttempts - 1));
                      };
                      if (!document.querySelector<HTMLDetailsElement>('details[aria-label="Standalone geometric controls"]')) {
                        const checksTab = document.querySelector<HTMLButtonElement>('button[data-inspector-tab="checks"], #dw-tab-checks');
                        checksTab?.click();
                      }
                      openStandaloneControls(6);
                    }}
                  >
                    <Icon name="format_shapes" small />
                    <span className="dw-flyout-label">{fcfLabel}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="sep" />
      <button
        ref={shortcutButtonRef}
        type="button"
        className="tool"
        aria-label={shortcutsTip}
        title={`${shortcutsTip} (?)`}
        data-tip={shortcutsTip}
        data-tip-key="?"
        data-tip-focus
        onClick={() => {
          onOpenGroupChange(null);
          onOpenShortcutHelp();
        }}
      >
        ?
      </button>
      <button
        type="button"
        className="tool"
        aria-label={fitSheetTip}
        title={fitSheetTip}
        onClick={() => {
          onOpenGroupChange(null);
          onFitSheet();
        }}
      >
        <Icon name="fit_screen" />
      </button>
    </nav>
  );
}

export function DrawingToolRail({
  tool,
  onSelectTool,
  onOpenShortcutHelp,
  shortcutButtonRef,
  onFitSheet,
  onOpenStandaloneFrame,
  openGroup: controlledOpenGroup,
  onOpenGroupChange,
  lastByGroup: initialLastByGroup,
}: DrawingToolRailProps) {
  const t = useStudioT();
  const [internalOpenGroup, setInternalOpenGroup] = useState<DrawingToolGroupId | null>(null);
  const openGroup = controlledOpenGroup !== undefined ? controlledOpenGroup : internalOpenGroup;
  const setOpenGroup = useCallback(
    (next: DrawingToolGroupId | null) => {
      if (controlledOpenGroup === undefined) setInternalOpenGroup(next);
      onOpenGroupChange?.(next);
    },
    [controlledOpenGroup, onOpenGroupChange],
  );

  const [lastByGroup, setLastByGroup] = useState<Record<DrawingToolGroupId, Tool>>(() => ({
    ...defaultLastToolByGroup(),
    ...initialLastByGroup,
  }));

  const railRef = useRef<HTMLElement>(null);
  const triggerRefs = useRef<Partial<Record<DrawingToolGroupId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    setLastByGroup(prev => rememberGroupTool(prev, tool));
  }, [tool]);

  // Dismiss any open flyout on outside pointer down or Escape.
  useEffect(() => {
    if (!openGroup) return;
    const onPointerDown = (event: PointerEvent) => {
      if (railRef.current && !railRef.current.contains(event.target as Node)) {
        setOpenGroup(null);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      const returnTrigger = triggerRefs.current[openGroup];
      setOpenGroup(null);
      returnTrigger?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openGroup, setOpenGroup]);

  return (
    <DrawingToolRailView
      tool={tool}
      openGroup={openGroup}
      lastByGroup={{ ...lastByGroup, ...initialLastByGroup }}
      onOpenGroupChange={setOpenGroup}
      onSelectTool={next => {
        setLastByGroup(prev => rememberGroupTool(prev, next));
        onSelectTool(next);
      }}
      onOpenShortcutHelp={onOpenShortcutHelp}
      onFitSheet={onFitSheet}
      onOpenStandaloneFrame={onOpenStandaloneFrame}
      railRef={railRef}
      shortcutButtonRef={shortcutButtonRef}
      setTriggerRef={(groupId, el) => {
        triggerRefs.current[groupId] = el;
      }}
      focusTrigger={groupId => {
        triggerRefs.current[groupId]?.focus();
      }}
      t={t}
    />
  );
}
