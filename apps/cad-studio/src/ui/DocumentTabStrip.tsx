import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
  DocumentTab,
  DocumentTabKind,
  DocumentTabWorkspaceState,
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

export function DocumentTabStrip({
  state,
  locale,
  onSelectTab,
  onAddTab,
  onRenameTab,
  onDuplicateTab,
  onReorderTab,
  onDeleteTab,
  onChangeLocale,
}: DocumentTabStripProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const tabScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = tabScrollRef.current;
    if (!container || typeof container.querySelector !== 'function') return;
    const activeBtn = container.querySelector<HTMLElement>(`[data-doc-tab-id="${CSS.escape(state.activeTabId)}"]`);
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [state.activeTabId, state.tabs.length]);

  const updateAddMenuPosition = useCallback(() => {
    const trigger = addButtonRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const margin = 8;
    const menuWidth = 176;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - menuWidth - margin));
    const openDownward = rect.top < 140;
    if (openDownward) {
      const top = Math.round(rect.bottom + 4);
      const maxHeight = Math.max(120, Math.min(280, window.innerHeight - top - margin));
      setAddMenuPos({ left, top, maxHeight });
    } else {
      const spaceAbove = Math.max(0, rect.top - margin);
      const bottom = Math.max(margin, window.innerHeight - rect.top + 4);
      const maxHeight = Math.max(120, Math.min(280, spaceAbove - 4));
      setAddMenuPos({ left, bottom, maxHeight });
    }
  }, []);

  useLayoutEffect(() => {
    if (!addMenuOpen) {
      setAddMenuPos(null);
      return;
    }
    updateAddMenuPosition();
  }, [addMenuOpen, updateAddMenuPosition]);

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

  const activeIndex = state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const activeTab = activeIndex >= 0 ? state.tabs[activeIndex] : state.tabs[0];

  const beginRename = (tab: DocumentTab) => {
    setEditingTabId(tab.id);
    setEditingTitle(tab.title);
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
      <div className="relative shrink-0">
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

      <div ref={tabScrollRef} className="flex flex-1 min-w-0 items-center gap-0.5 overflow-x-auto">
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

          const partMatch = /^Part Studio\s+(\d+)$/.exec(tab.title);
          const asmMatch = /^Assembly\s+(\d+)$/.exec(tab.title);
          const dwgMatch = /^Drawing\s+(\d+)$/.exec(tab.title);
          const displayTitle = partMatch
            ? t(locale, 'tabs.default.partStudio', { n: partMatch[1]! })
            : asmMatch
              ? t(locale, 'tabs.default.assembly', { n: asmMatch[1]! })
              : dwgMatch
                ? t(locale, 'tabs.default.drawing', { n: dwgMatch[1]! })
                : tab.title === 'Variables & BOM'
                  ? t(locale, 'tabs.default.variablesBom')
                  : tab.title;

          return (
            <Button
              key={tab.id}
              type="button"
              data-doc-tab-id={tab.id}
              variant={isActive ? 'secondary' : 'ghost'}
              size="xs"
              className="h-6 gap-1 px-1.5 text-[11.5px] whitespace-nowrap shrink-0"
              onClick={() => onSelectTab(tab)}
              onDoubleClick={() => beginRename(tab)}
            >
              <span className="doc-tab-kind-badge inline-flex h-3.5 w-3.5 items-center justify-center rounded bg-primary/15 text-[9px] font-bold text-[var(--studio-accent-text)]">
                {TAB_KIND_BADGE[tab.kind]}
              </span>
              <span>{displayTitle}</span>
            </Button>
          );
        })}
      </div>

      {activeTab && (
        <div className="flex shrink-0 items-center gap-0.5 border-l border-border/70 pl-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-[11px]"
            aria-label={t(locale, 'tabs.moveLeft')}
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
            disabled={state.tabs.length <= 1}
            onClick={() => onDeleteTab(activeTab.id)}
          >
            <Icon name="close" small className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {!topbarSlot && (
        <div className="flex shrink-0 items-center border-l border-border/70 pl-1">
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
    </nav>
  );
  return topbarSlot ? createPortal(stripNode, topbarSlot) : stripNode;
}
