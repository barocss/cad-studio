import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  closeOtherDocumentTabs,
  isDocumentTabClosable,
  type DocumentTab,
  type DocumentTabKind,
  type DocumentTabWorkspaceState,
} from '../app/documentTabs';
import { t, type StudioLocale } from '../i18n/studioI18n';
import { Icon } from './atoms';

export interface DocumentTabStripProps {
  state: DocumentTabWorkspaceState;
  locale: StudioLocale;
  onSelectTab: (tab: DocumentTab) => void;
  onAddTab: (kind: DocumentTabKind) => void;
  onRenameTab: (tabId: string, nextTitle: string) => void;
  onDuplicateTab: (tabId: string) => void;
  onReorderTab: (fromIndex: number, toIndex: number) => void;
  onDeleteTab: (tabId: string) => void;
  onCloseOtherTabs?: (keepTabId: string) => void;
  onChangeLocale: (next: StudioLocale) => void;
}

const TAB_KIND_BADGE: Record<DocumentTabKind, string> = {
  part: 'P',
  assembly: 'A',
  drawing: 'D',
  bom: 'B',
};

const ADD_TAB_KINDS: readonly { kind: DocumentTabKind; key: 'tabs.part' | 'tabs.assembly' | 'tabs.drawing' | 'tabs.bom' }[] = [
  { kind: 'part', key: 'tabs.part' },
  { kind: 'assembly', key: 'tabs.assembly' },
  { kind: 'drawing', key: 'tabs.drawing' },
  { kind: 'bom', key: 'tabs.bom' },
];

export function formatDocumentTabTitle(tab: Pick<DocumentTab, 'title'>, locale: StudioLocale): string {
  const copyMatch = /^(.*)\s+(Copy|사본)$/.exec(tab.title);
  if (copyMatch) {
    const baseTitle = formatDocumentTabTitle({ title: copyMatch[1]! }, locale);
    return `${baseTitle} ${t(locale, 'tabs.copySuffix')}`;
  }
  const partMatch = /^Part Studio\s+(\d+)$/.exec(tab.title);
  const asmMatch = /^Assembly\s+(\d+)$/.exec(tab.title);
  const dwgMatch = /^Drawing\s+(\d+)$/.exec(tab.title);
  const bomMatch = /^Variables & BOM(?:\s+(\d+))?$/.exec(tab.title);
  if (partMatch) return t(locale, 'tabs.default.partStudio', { n: partMatch[1]! });
  if (asmMatch) return t(locale, 'tabs.default.assembly', { n: asmMatch[1]! });
  if (dwgMatch) return t(locale, 'tabs.default.drawing', { n: dwgMatch[1]! });
  if (bomMatch) {
    const base = t(locale, 'tabs.default.variablesBom');
    return bomMatch[1] ? `${base} ${bomMatch[1]}` : base;
  }
  return tab.title;
}

function computeMenuPosition(
  trigger: HTMLElement | null,
  menuWidth: number,
  alignRight = false,
): { left: number; top?: number; bottom?: number; maxHeight: number } | null {
  if (!trigger || typeof window === 'undefined') return null;
  const rect = trigger.getBoundingClientRect();
  const margin = 8;
  const rawLeft = alignRight ? rect.right - menuWidth : rect.left;
  const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - menuWidth - margin));
  const openDownward = rect.top < 140;
  if (openDownward) {
    const top = Math.round(rect.bottom + 4);
    const maxHeight = Math.max(120, Math.min(320, window.innerHeight - top - margin));
    return { left, top, maxHeight };
  }
  const spaceAbove = Math.max(0, rect.top - margin);
  const bottom = Math.max(margin, window.innerHeight - rect.top + 4);
  const maxHeight = Math.max(120, Math.min(320, spaceAbove - 4));
  return { left, bottom, maxHeight };
}

export function DocumentTabStrip({
  state,
  locale,
  onSelectTab,
  onAddTab,
  onRenameTab,
  onDuplicateTab,
  onReorderTab,
  onDeleteTab,
  onCloseOtherTabs,
  onChangeLocale,
}: DocumentTabStripProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [overflowMenuPos, setOverflowMenuPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const overflowButtonRef = useRef<HTMLButtonElement | null>(null);
  const overflowMenuRef = useRef<HTMLDivElement | null>(null);
  const [overflowStats, setOverflowStats] = useState<{ hasOverflow: boolean; hiddenCount: number }>({
    hasOverflow: false,
    hiddenCount: 0,
  });
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [contextMenu, setContextMenu] = useState<{ tabId: string; left: number; top: number } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const tabScrollRef = useRef<HTMLDivElement | null>(null);

  const measureTabOverflow = useCallback(() => {
    const container = tabScrollRef.current;
    if (!container) return;
    const { scrollWidth, clientWidth, scrollLeft } = container;
    const hasOverflow = scrollWidth > clientWidth + 2;
    const buttons = container.querySelectorAll<HTMLElement>('[data-doc-tab-id]');
    if (!hasOverflow) {
      for (const btn of buttons) {
        btn.removeAttribute('data-doc-tab-clipped');
        btn.removeAttribute('aria-hidden');
      }
      setOverflowStats(prev => (prev.hasOverflow || prev.hiddenCount !== 0 ? { hasOverflow: false, hiddenCount: 0 } : prev));
      return;
    }
    const containerRect = typeof container.getBoundingClientRect === 'function'
      ? container.getBoundingClientRect()
      : null;
    const useRect = Boolean(containerRect && containerRect.width > 0);
    let hiddenCount = 0;
    for (const btn of buttons) {
      let clipped: boolean;
      if (useRect && containerRect && typeof btn.getBoundingClientRect === 'function') {
        const r = btn.getBoundingClientRect();
        clipped = r.width > 0 && (r.left < containerRect.left - 0.5 || r.right > containerRect.right + 0.5);
      } else {
        const left = btn.offsetLeft;
        const right = left + btn.offsetWidth;
        clipped = left < scrollLeft - 2 || right > scrollLeft + clientWidth + 2;
      }
      if (clipped) {
        hiddenCount += 1;
        btn.setAttribute('data-doc-tab-clipped', 'true');
        btn.setAttribute('aria-hidden', 'true');
      } else {
        btn.removeAttribute('data-doc-tab-clipped');
        btn.removeAttribute('aria-hidden');
      }
    }
    setOverflowStats(prev =>
      prev.hasOverflow === true && prev.hiddenCount === hiddenCount
        ? prev
        : { hasOverflow: true, hiddenCount },
    );
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    const rafId = window.requestAnimationFrame(() => measureTabOverflow());
    return () => window.cancelAnimationFrame(rafId);
  }, [overflowStats.hasOverflow, measureTabOverflow]);

  useEffect(() => {
    const container = tabScrollRef.current;
    if (!container || typeof container.querySelector !== 'function') return;
    const activeBtn = container.querySelector<HTMLElement>(`[data-doc-tab-id="${CSS.escape(state.activeTabId)}"]`);
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    measureTabOverflow();
  }, [state.activeTabId, state.tabs.length, measureTabOverflow]);

  useLayoutEffect(() => {
    measureTabOverflow();
    const container = tabScrollRef.current;
    if (!container) return;
    const onScroll = () => measureTabOverflow();
    container.addEventListener('scroll', onScroll, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => measureTabOverflow());
      observer.observe(container);
    }
    window.addEventListener('resize', measureTabOverflow);
    return () => {
      container.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      window.removeEventListener('resize', measureTabOverflow);
    };
  }, [measureTabOverflow, state.tabs.length]);

  const updateAddMenuPosition = useCallback(() => {
    setAddMenuPos(computeMenuPosition(addButtonRef.current, 176, false));
  }, []);

  const updateOverflowMenuPosition = useCallback(() => {
    setOverflowMenuPos(computeMenuPosition(overflowButtonRef.current, 224, true));
  }, []);

  useLayoutEffect(() => {
    if (!addMenuOpen) {
      setAddMenuPos(null);
      return;
    }
    updateAddMenuPosition();
  }, [addMenuOpen, updateAddMenuPosition]);

  useLayoutEffect(() => {
    if (!overflowMenuOpen) {
      setOverflowMenuPos(null);
      return;
    }
    updateOverflowMenuPosition();
  }, [overflowMenuOpen, updateOverflowMenuPosition]);

  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (addMenuRef.current?.contains(target) || addButtonRef.current?.contains(target))) {
        return;
      }
      setAddMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setAddMenuOpen(false);
        addButtonRef.current?.focus();
      }
    };
    const onResize = () => updateAddMenuPosition();
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [addMenuOpen, updateAddMenuPosition]);

  useEffect(() => {
    if (!overflowMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (overflowMenuRef.current?.contains(target) || overflowButtonRef.current?.contains(target))) {
        return;
      }
      setOverflowMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOverflowMenuOpen(false);
        overflowButtonRef.current?.focus();
      }
    };
    const onResize = () => updateOverflowMenuPosition();
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [overflowMenuOpen, updateOverflowMenuPosition]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && contextMenuRef.current?.contains(target)) return;
      setContextMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setContextMenu(null);
      }
    };
    const onDismiss = () => setContextMenu(null);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
    };
  }, [contextMenu]);

  const openTabContextMenu = useCallback((event: React.MouseEvent, tabId: string) => {
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 184;
    const menuHeight = 148;
    const margin = 8;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const left = Math.max(margin, Math.min(event.clientX, vw - menuWidth - margin));
    const top = Math.max(margin, Math.min(event.clientY, vh - menuHeight - margin));
    setAddMenuOpen(false);
    setOverflowMenuOpen(false);
    setContextMenu({ tabId, left, top });
  }, []);

  const activeIndex = state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const activeTab = activeIndex >= 0 ? state.tabs[activeIndex] : state.tabs[0];

  const beginRename = (tab: DocumentTab) => {
    setEditingTabId(tab.id);
    setEditingTitle(formatDocumentTabTitle(tab, locale));
  };

  const commitRename = () => {
    if (editingTabId && editingTitle.trim()) {
      onRenameTab(editingTabId, editingTitle);
    }
    setEditingTabId(null);
    setEditingTitle('');
  };

  const topbarSlot = typeof document !== 'undefined' ? document.getElementById('studio-topbar-doctabs-slot') : null;
  const stripNode = (
    <nav
      aria-label={t(locale, 'tabs.ariaLabel')}
      data-testid="document-tab-strip"
      data-studio-locale={locale}
      className="document-tab-strip overflow-hidden min-w-0"
    >
      <div className="relative shrink-0" data-doc-tabs-add="true">
        <Button
          ref={addButtonRef}
          type="button"
          variant="ghost"
          size="xs"
          aria-label={t(locale, 'tabs.add')}
          aria-haspopup="menu"
          aria-expanded={addMenuOpen}
          onClick={() => setAddMenuOpen((open) => !open)}
        >
          +
        </Button>
        {addMenuOpen && addMenuPos && typeof document !== 'undefined' && createPortal(
          <div
            ref={addMenuRef}
            role="menu"
            data-testid="document-tab-add-menu"
            className="fixed z-50 w-44 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-xl space-y-0.5"
            style={{
              left: `${addMenuPos.left}px`,
              ...(addMenuPos.top !== undefined ? { top: `${addMenuPos.top}px` } : { bottom: `${addMenuPos.bottom ?? 8}px` }),
              maxHeight: `${addMenuPos.maxHeight}px`,
            }}
          >
            {ADD_TAB_KINDS.map((item) => (
              <Button
                key={item.kind}
                type="button"
                role="menuitem"
                variant="ghost"
                size="xs"
                className="w-full justify-start gap-2 text-xs"
                onClick={() => {
                  onAddTab(item.kind);
                  setAddMenuOpen(false);
                }}
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-muted text-[10px] font-semibold text-foreground">
                  {TAB_KIND_BADGE[item.kind]}
                </span>
                <span>{t(locale, item.key)}</span>
              </Button>
            ))}
          </div>,
          document.body,
        )}
      </div>

      {overflowStats.hasOverflow && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-doc-tabs-scroll="left"
          className="h-6 shrink-0 px-1 text-[11px]"
          aria-label={t(locale, 'tabs.scrollLeftAria')}
          title={t(locale, 'tabs.scrollLeftAria')}
          onClick={() => tabScrollRef.current?.scrollBy?.({ left: -140, behavior: 'smooth' })}
        >
          <Icon name="chevron_left" small className="h-3.5 w-3.5" />
        </Button>
      )}
      <div
        ref={tabScrollRef}
        data-doc-tabs-scroll-strip="true"
        className="flex flex-1 min-w-0 h-full items-center gap-0.5 overflow-x-auto overflow-y-hidden scroll-px-2"
      >
        {state.tabs.map((tab) => {
          const isActive = tab.id === state.activeTabId;
          if (editingTabId === tab.id) {
            return (
              <Input
                key={tab.id}
                value={editingTitle}
                autoFocus
                aria-label={t(locale, 'tabs.rename')}
                className="h-6 w-32 px-1.5 text-xs"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setEditingTitle(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingTabId(null);
                  }
                }}
              />
            );
          }

          const displayTitle = formatDocumentTabTitle(tab, locale);
          const closable = isDocumentTabClosable(state, tab.id);

          return (
            <div
              key={tab.id}
              data-doc-tab-id={tab.id}
              className={`group inline-flex h-6 shrink-0 items-center rounded-md transition-colors ${isActive ? 'bg-secondary text-secondary-foreground' : 'hover:bg-muted/70'}`}
              onContextMenu={(e) => openTabContextMenu(e, tab.id)}
            >
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className={`h-6 min-w-fit gap-1 text-[12px] whitespace-nowrap shrink-0 hover:bg-transparent ${closable ? 'pl-2 pr-1.5' : 'px-2'}`}
                onClick={() => onSelectTab(tab)}
                onDoubleClick={() => beginRename(tab)}
              >
                <span className="doc-tab-kind-badge inline-flex h-3.5 w-3.5 items-center justify-center rounded bg-primary/15 text-[9px] font-bold text-[var(--studio-accent-text)]">
                  {TAB_KIND_BADGE[tab.kind]}
                </span>
                <span>{displayTitle}</span>
              </Button>
              {closable && (
                <button
                  type="button"
                  data-doc-tab-close={tab.id}
                  aria-label={`${t(locale, 'tabs.closeTab')}: ${displayTitle}`}
                  title={t(locale, 'tabs.closeTab')}
                  className="inline-flex h-4 w-4 ml-0.5 mr-1 shrink-0 self-center cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-70 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteTab(tab.id);
                  }}
                >
                  <Icon name="close" small className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {overflowStats.hasOverflow && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-doc-tabs-scroll="right"
          className="h-6 shrink-0 px-1 text-[11px]"
          aria-label={t(locale, 'tabs.scrollRightAria')}
          title={t(locale, 'tabs.scrollRightAria')}
          onClick={() => tabScrollRef.current?.scrollBy?.({ left: 140, behavior: 'smooth' })}
        >
          <Icon name="chevron_right" small className="h-3.5 w-3.5" />
        </Button>
      )}
      {overflowStats.hasOverflow && (
        <div className="relative shrink-0" data-doc-tabs-overflow-wrap="true">
          <Button
            ref={overflowButtonRef}
            type="button"
            variant={overflowMenuOpen ? 'secondary' : 'ghost'}
            size="xs"
            data-testid="document-tab-overflow-btn"
            data-doc-tabs-overflow="true"
            className="h-6 min-w-fit shrink-0 gap-0.5 whitespace-nowrap px-2 text-[12px] font-medium"
            aria-label={
              overflowStats.hiddenCount > 0
                ? t(locale, 'tabs.overflowMoreAria', { count: state.tabs.length, hidden: overflowStats.hiddenCount })
                : t(locale, 'tabs.allTabs', { count: state.tabs.length })
            }
            aria-haspopup="menu"
            aria-expanded={overflowMenuOpen}
            title={t(locale, 'tabs.allTabs', { count: state.tabs.length })}
            onClick={() => setOverflowMenuOpen((open) => !open)}
          >
            <Icon name="expand_more" small className="h-3.5 w-3.5" />
            {overflowStats.hiddenCount > 0 && (
              <span className="text-[11px] font-semibold tabular-nums text-[var(--studio-accent-text)]">
                +{overflowStats.hiddenCount}
              </span>
            )}
          </Button>
          {overflowMenuOpen && overflowMenuPos && typeof document !== 'undefined' && createPortal(
            <div
              ref={overflowMenuRef}
              role="menu"
              aria-label={t(locale, 'tabs.overflowMenuAria')}
              data-testid="document-tab-overflow-menu"
              className="fixed z-50 w-56 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-xl space-y-0.5"
              style={{
                left: `${overflowMenuPos.left}px`,
                ...(overflowMenuPos.top !== undefined ? { top: `${overflowMenuPos.top}px` } : { bottom: `${overflowMenuPos.bottom ?? 8}px` }),
                maxHeight: `${overflowMenuPos.maxHeight}px`,
              }}
            >
              {state.tabs.map((tab) => {
                const isActive = tab.id === state.activeTabId;
                const displayTitle = formatDocumentTabTitle(tab, locale);
                const closable = isDocumentTabClosable(state, tab.id);
                return (
                  <div
                    key={tab.id}
                    className={`flex items-center gap-1 rounded-md ${isActive ? 'border border-primary/50 bg-primary/15' : 'hover:bg-muted/70'}`}
                    onContextMenu={(e) => openTabContextMenu(e, tab.id)}
                  >
                    <Button
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      variant="ghost"
                      size="xs"
                      className={`flex-1 min-w-0 justify-start gap-2 text-xs hover:bg-transparent ${isActive ? 'font-semibold text-foreground' : ''}`}
                      onClick={() => {
                        onSelectTab(tab);
                        setOverflowMenuOpen(false);
                      }}
                    >
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-primary/15 text-[10px] font-bold text-[var(--studio-accent-text)]">
                        {TAB_KIND_BADGE[tab.kind]}
                      </span>
                      <span className="truncate">{displayTitle}</span>
                    </Button>
                    {closable && (
                      <button
                        type="button"
                        data-doc-tab-overflow-close={tab.id}
                        aria-label={`${t(locale, 'tabs.closeTab')}: ${displayTitle}`}
                        title={t(locale, 'tabs.closeTab')}
                        className="inline-flex h-5 w-5 mr-0.5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteTab(tab.id);
                        }}
                      >
                        <Icon name="close" small className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>,
            document.body,
          )}
        </div>
      )}

      {activeTab && (
        <div className="flex shrink-0 items-center gap-0.5 border-l border-border/70 pl-1" data-doc-tabs-actions="true">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-[11px]"
            aria-label={t(locale, 'tabs.moveLeft')}
            title={activeIndex <= 0 ? t(locale, 'tabs.moveLeftDisabled') : t(locale, 'tabs.moveLeft')}
            disabled={activeIndex <= 0}
            onClick={() => onReorderTab(activeIndex, activeIndex - 1)}
          >
            <Icon name="arrow_back" small className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-[11px]"
            aria-label={t(locale, 'tabs.moveRight')}
            title={activeIndex < 0 || activeIndex >= state.tabs.length - 1 ? t(locale, 'tabs.moveRightDisabled') : t(locale, 'tabs.moveRight')}
            disabled={activeIndex < 0 || activeIndex >= state.tabs.length - 1}
            onClick={() => onReorderTab(activeIndex, activeIndex + 1)}
          >
            <Icon name="arrow_forward" small className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-[11px]"
            aria-label={t(locale, 'tabs.duplicate')}
            title={t(locale, 'tabs.duplicate')}
            onClick={() => onDuplicateTab(activeTab.id)}
          >
            <Icon name="file_copy" small className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-[11px]"
            aria-label={t(locale, 'tabs.delete')}
            title={state.tabs.length <= 1 ? t(locale, 'tabs.deleteDisabled') : t(locale, 'tabs.delete')}
            disabled={state.tabs.length <= 1}
            onClick={() => onDeleteTab(activeTab.id)}
          >
            <Icon name="close" small className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {!topbarSlot && (
        <div className="flex shrink-0 items-center border-l border-border/70 pl-1" data-doc-tabs-locale="true">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 px-2 text-[11px] font-medium"
            aria-label={t(locale, 'common.language')}
            data-locale-toggle="true"
            onClick={() => onChangeLocale(locale === 'en' ? 'ko' : 'en')}
          >
            {t(locale, 'common.localeShort')}
          </Button>
        </div>
      )}
      {contextMenu && typeof document !== 'undefined' && (() => {
        const ctxTab = state.tabs.find((item) => item.id === contextMenu.tabId);
        if (!ctxTab) return null;
        const canCloseThis = isDocumentTabClosable(state, ctxTab.id);
        const canCloseOthers = closeOtherDocumentTabs(state, ctxTab.id).tabs.length < state.tabs.length;
        return createPortal(
          <div
            ref={contextMenuRef}
            role="menu"
            data-testid="document-tab-context-menu"
            className="fixed z-50 w-44 rounded-md border border-border bg-popover p-1 shadow-xl space-y-0.5"
            style={{ left: `${contextMenu.left}px`, top: `${contextMenu.top}px` }}
          >
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              className="w-full justify-start text-xs"
              onClick={() => {
                setContextMenu(null);
                beginRename(ctxTab);
              }}
            >
              {t(locale, 'tabs.rename')}
            </Button>
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              className="w-full justify-start text-xs"
              onClick={() => {
                setContextMenu(null);
                onDuplicateTab(ctxTab.id);
              }}
            >
              {t(locale, 'tabs.duplicate')}
            </Button>
            <div className="my-0.5 border-t border-border/70" />
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              disabled={!canCloseThis}
              className="w-full justify-start text-xs"
              onClick={() => {
                setContextMenu(null);
                onDeleteTab(ctxTab.id);
              }}
            >
              {t(locale, 'tabs.closeTab')}
            </Button>
            <Button
              type="button"
              role="menuitem"
              variant="ghost"
              size="xs"
              disabled={!canCloseOthers}
              className="w-full justify-start text-xs"
              onClick={() => {
                setContextMenu(null);
                if (onCloseOtherTabs) {
                  onCloseOtherTabs(ctxTab.id);
                } else {
                  const kept = closeOtherDocumentTabs(state, ctxTab.id);
                  for (const item of state.tabs) {
                    if (!kept.tabs.some((k) => k.id === item.id)) {
                      onDeleteTab(item.id);
                    }
                  }
                }
              }}
            >
              {t(locale, 'tabs.closeOtherTabs')}
            </Button>
          </div>,
          document.body,
        );
      })()}
    </nav>
  );
  return topbarSlot ? createPortal(stripNode, topbarSlot) : stripNode;
}
