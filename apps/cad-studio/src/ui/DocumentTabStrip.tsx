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

function formatTabTitle(tab: DocumentTab, locale: StudioLocale): string {
  const partMatch = /^Part Studio\s+(\d+)$/.exec(tab.title);
  const asmMatch = /^Assembly\s+(\d+)$/.exec(tab.title);
  const dwgMatch = /^Drawing\s+(\d+)$/.exec(tab.title);
  if (partMatch) return t(locale, 'tabs.default.partStudio', { n: partMatch[1]! });
  if (asmMatch) return t(locale, 'tabs.default.assembly', { n: asmMatch[1]! });
  if (dwgMatch) return t(locale, 'tabs.default.drawing', { n: dwgMatch[1]! });
  if (tab.title === 'Variables & BOM') return t(locale, 'tabs.default.variablesBom');
  return tab.title;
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
  onChangeLocale,
}: DocumentTabStripProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [allTabsOpen, setAllTabsOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState<{ left: number; bottom: number; maxHeight: number } | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const updateAddMenuPosition = useCallback(() => {
    const trigger = addButtonRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const margin = 8;
    const menuWidth = 176;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - menuWidth - margin));
    const spaceAbove = Math.max(0, rect.top - margin);
    const bottom = Math.max(margin, window.innerHeight - rect.top + 4);
    const maxHeight = Math.max(120, Math.min(280, spaceAbove - 4));
    setAddMenuPos({ left, bottom, maxHeight });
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

  const closeMenus = () => {
    setAddMenuOpen(false);
    setAllTabsOpen(false);
    setActionsMenuOpen(false);
  };

  return (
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
          onClick={() => {
            const next = !addMenuOpen;
            closeMenus();
            setAddMenuOpen(next);
          }}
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
              bottom: `${addMenuPos.bottom}px`,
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

      <div className="document-tab-track flex flex-1 min-w-0 items-center gap-0.5 overflow-x-auto overflow-y-hidden">
        {state.tabs.map((tab) => {
          const isActive = tab.id === state.activeTabId;
          if (editingTabId === tab.id) {
            return (
              <Input
                key={tab.id}
                value={editingTitle}
                autoFocus
                aria-label={t(locale, 'tabs.rename')}
                className="h-6 w-32 px-1.5 text-xs shrink-0"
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

          const displayTitle = formatTabTitle(tab, locale);

          return (
            <Button
              key={tab.id}
              type="button"
              variant={isActive ? 'secondary' : 'ghost'}
              size="xs"
              className="h-6 gap-1 px-1.5 text-[11.5px] leading-none whitespace-nowrap shrink-0"
              onClick={() => onSelectTab(tab)}
              onDoubleClick={() => beginRename(tab)}
            >
              <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded bg-primary/15 text-[9px] font-bold text-foreground">
                {TAB_KIND_BADGE[tab.kind]}
              </span>
              <span>{displayTitle}</span>
            </Button>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 border-l border-border/70 pl-1">
        {state.tabs.length > 4 && (
          <div className="relative">
            <Button
              type="button"
              variant={allTabsOpen ? 'secondary' : 'ghost'}
              size="xs"
              className="h-6 px-1.5 text-[11px] leading-none tabular-nums"
              data-testid="document-tab-overflow-trigger"
              aria-label={t(locale, 'tabs.allTabs', { count: state.tabs.length })}
              aria-expanded={allTabsOpen}
              onClick={() => {
                const next = !allTabsOpen;
                closeMenus();
                setAllTabsOpen(next);
              }}
            >
              ≡ {state.tabs.length}
            </Button>
            {allTabsOpen && (
              <div
                className="absolute bottom-8 right-0 z-50 max-h-64 w-52 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-xl space-y-0.5"
                role="menu"
                aria-label={t(locale, 'tabs.allTabs', { count: state.tabs.length })}
              >
                {state.tabs.map((tab) => {
                  const isActive = tab.id === state.activeTabId;
                  return (
                    <Button
                      key={tab.id}
                      type="button"
                      role="menuitem"
                      variant={isActive ? 'secondary' : 'ghost'}
                      size="xs"
                      className="w-full justify-start gap-2 text-xs"
                      onClick={() => {
                        onSelectTab(tab);
                        setAllTabsOpen(false);
                      }}
                    >
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-semibold text-foreground">
                        {TAB_KIND_BADGE[tab.kind]}
                      </span>
                      <span className="truncate">{formatTabTitle(tab, locale)}</span>
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <Button
            type="button"
            variant={actionsMenuOpen ? 'secondary' : 'ghost'}
            size="xs"
            className="h-6 px-1.5 text-[11px] leading-none"
            data-testid="document-tab-actions-trigger"
            aria-label={t(locale, 'tabs.actions')}
            aria-expanded={actionsMenuOpen}
            onClick={() => {
              const next = !actionsMenuOpen;
              closeMenus();
              setActionsMenuOpen(next);
            }}
          >
            ⋯
          </Button>
          {actionsMenuOpen && (
            <div
              className="absolute bottom-8 right-0 z-50 w-44 rounded-md border border-border bg-popover p-1 shadow-xl space-y-0.5"
              role="menu"
              aria-label={t(locale, 'tabs.actions')}
            >
              {activeTab && (
                <>
                  <Button
                    type="button"
                    role="menuitem"
                    variant="ghost"
                    size="xs"
                    className="w-full justify-start gap-2 text-xs"
                    aria-label={t(locale, 'tabs.moveLeft')}
                    disabled={activeIndex <= 0}
                    onClick={() => {
                      onReorderTab(activeIndex, activeIndex - 1);
                      setActionsMenuOpen(false);
                    }}
                  >
                    <span aria-hidden="true">←</span>
                    <span>{t(locale, 'tabs.moveLeft')}</span>
                  </Button>
                  <Button
                    type="button"
                    role="menuitem"
                    variant="ghost"
                    size="xs"
                    className="w-full justify-start gap-2 text-xs"
                    aria-label={t(locale, 'tabs.moveRight')}
                    disabled={activeIndex < 0 || activeIndex >= state.tabs.length - 1}
                    onClick={() => {
                      onReorderTab(activeIndex, activeIndex + 1);
                      setActionsMenuOpen(false);
                    }}
                  >
                    <span aria-hidden="true">→</span>
                    <span>{t(locale, 'tabs.moveRight')}</span>
                  </Button>
                  <Button
                    type="button"
                    role="menuitem"
                    variant="ghost"
                    size="xs"
                    className="w-full justify-start gap-2 text-xs"
                    aria-label={t(locale, 'tabs.duplicate')}
                    onClick={() => {
                      onDuplicateTab(activeTab.id);
                      setActionsMenuOpen(false);
                    }}
                  >
                    <span aria-hidden="true">⧉</span>
                    <span>{t(locale, 'tabs.duplicate')}</span>
                  </Button>
                  <Button
                    type="button"
                    role="menuitem"
                    variant="ghost"
                    size="xs"
                    className="w-full justify-start gap-2 text-xs"
                    aria-label={t(locale, 'tabs.delete')}
                    disabled={state.tabs.length <= 1}
                    onClick={() => {
                      onDeleteTab(activeTab.id);
                      setActionsMenuOpen(false);
                    }}
                  >
                    <span aria-hidden="true">✕</span>
                    <span>{t(locale, 'tabs.delete')}</span>
                  </Button>
                </>
              )}
              <Button
                type="button"
                role="menuitem"
                variant="outline"
                size="xs"
                className="w-full justify-between text-xs mt-1"
                aria-label={t(locale, 'common.language')}
                data-locale-toggle="true"
                onClick={() => {
                  onChangeLocale(locale === 'en' ? 'ko' : 'en');
                  setActionsMenuOpen(false);
                }}
              >
                <span>{t(locale, 'common.language')}</span>
                <span className="font-semibold">{locale === 'en' ? 'EN' : '한국어'}</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
