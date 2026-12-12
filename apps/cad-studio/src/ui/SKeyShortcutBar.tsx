import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from './atoms';
import {
  clampCursorBarPosition,
  filterSKeyActions,
  SKEY_CONTEXT_LABELS,
  type SKeyActionItem,
  type SKeyContextMode,
} from '../app/sKeyShortcutBar';
import {
  DISPLAY_STATE_MODE_LABELS,
  summarizeDisplayState,
  summarizeSelectionSet,
  type DisplayStatePreset,
  type DisplayStateRenderMode,
  type NamedSelectionSet,
} from '../app/selectionSetsAndDisplayStates';

export type SKeyBarTab = 'commands' | 'selection-sets' | 'display-states';

export interface SKeyShortcutBarProps {
  open: boolean;
  cursor: { x: number; y: number };
  contextMode: SKeyContextMode;
  hasActiveSelection: boolean;
  selectionSets: readonly NamedSelectionSet[];
  displayStates: readonly DisplayStatePreset[];
  activeDisplayStateId: string | null;
  onRunAction: (action: SKeyActionItem) => void;
  onSaveSelectionSet: (name: string) => void;
  onRecallSelectionSet: (set: NamedSelectionSet) => void;
  onDeleteSelectionSet: (id: string) => void;
  onSaveDisplayState: (name: string, renderMode: DisplayStateRenderMode) => void;
  onApplyDisplayState: (state: DisplayStatePreset) => void;
  onDeleteDisplayState: (id: string) => void;
  onClose: () => void;
}

const DISPLAY_MODES: readonly DisplayStateRenderMode[] = [
  'shaded-edges',
  'shaded',
  'wireframe',
  'xray',
];

export function SKeyShortcutBar({
  open,
  cursor,
  contextMode,
  hasActiveSelection,
  selectionSets,
  displayStates,
  activeDisplayStateId,
  onRunAction,
  onSaveSelectionSet,
  onRecallSelectionSet,
  onDeleteSelectionSet,
  onSaveDisplayState,
  onApplyDisplayState,
  onDeleteDisplayState,
  onClose,
}: SKeyShortcutBarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<SKeyBarTab>('commands');
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [newSetName, setNewSetName] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newDisplayMode, setNewDisplayMode] = useState<DisplayStateRenderMode>('shaded-edges');

  const actions = useMemo(
    () => filterSKeyActions(contextMode, query, 10),
    [contextMode, query],
  );

  useEffect(() => {
    if (!open) return;
    setTab('commands');
    setQuery('');
    setHighlightIdx(0);
    const frame = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query, contextMode]);

  useLayoutEffect(() => {
    if (!open || !containerRef.current) return;
    const el = containerRef.current;
    const rect = el.getBoundingClientRect();
    const pos = clampCursorBarPosition(
      cursor,
      { width: window.innerWidth, height: window.innerHeight },
      { width: rect.width || 332, height: rect.height || 300 },
    );
    el.style.left = `${pos.left}px`;
    el.style.top = `${pos.top}px`;
  }, [open, cursor, tab, actions.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightIdx((idx) => (actions.length > 0 ? (idx + 1) % actions.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightIdx((idx) => (actions.length > 0 ? (idx - 1 + actions.length) % actions.length : 0));
    } else if (event.key === 'Enter' && actions[highlightIdx]) {
      event.preventDefault();
      onRunAction(actions[highlightIdx]);
      onClose();
    }
  };

  const handleCreateSelectionSet = () => {
    if (!hasActiveSelection) return;
    onSaveSelectionSet(newSetName);
    setNewSetName('');
  };

  const handleCreateDisplayState = () => {
    onSaveDisplayState(newDisplayName, newDisplayMode);
    setNewDisplayName('');
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label="Context Shortcut Bar"
      data-testid="skey-shortcut-bar"
      data-skey-context={contextMode}
      className="fixed z-[75] w-[336px] max-w-[calc(100vw-24px)] rounded-lg border border-border bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <Kbd>S</Kbd>
          <span className="text-[11px] font-semibold text-foreground">
            {SKEY_CONTEXT_LABELS[contextMode]}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={tab === 'commands' ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setTab('commands')}
          >
            Tools
          </Button>
          <Button
            type="button"
            variant={tab === 'selection-sets' ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setTab('selection-sets')}
          >
            Sets ({selectionSets.length})
          </Button>
          <Button
            type="button"
            variant={tab === 'display-states' ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setTab('display-states')}
          >
            Display ({displayStates.length})
          </Button>
        </div>
      </div>

      {tab === 'commands' && (
        <div className="p-2 space-y-2">
          <Input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Type to search commands…"
            aria-label="Search context commands"
            className="h-7 text-xs"
          />
          {actions.length === 0 ? (
            <div className="py-3 text-center text-xs text-muted-foreground">
              No matching commands
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1">
              {actions.map((action, idx) => (
                <Button
                  key={action.id}
                  type="button"
                  variant={idx === highlightIdx ? 'secondary' : 'ghost'}
                  size="xs"
                  className="justify-between px-2 py-1 h-7 text-left font-normal"
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => {
                    onRunAction(action);
                    onClose();
                  }}
                >
                  <span className="truncate text-xs">{action.label}</span>
                  {action.shortcut && <Kbd>{action.shortcut}</Kbd>}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'selection-sets' && (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center gap-1.5">
            <Input
              value={newSetName}
              onChange={(e) => setNewSetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') handleCreateSelectionSet();
              }}
              placeholder={hasActiveSelection ? 'e.g. Top Cover 24x M3 Edges' : 'Select faces, edges, or bodies first'}
              aria-label="New selection set name"
              className="h-7 text-xs"
            />
            <Button
              type="button"
              variant="default"
              size="xs"
              disabled={!hasActiveSelection}
              onClick={handleCreateSelectionSet}
            >
              Save
            </Button>
          </div>
          {selectionSets.length === 0 ? (
            <div className="py-3 text-center text-[11px] text-muted-foreground">
              No saved selection sets yet. Pick geometry and click Save.
            </div>
          ) : (
            <ul className="space-y-1 max-h-48 overflow-y-auto">
              {selectionSets.map((set) => (
                <li
                  key={set.id}
                  className="flex items-center justify-between gap-1 rounded border border-border/60 bg-muted/25 px-2 py-1"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="flex-1 justify-start h-auto py-0.5 px-1 text-left"
                    onClick={() => {
                      onRecallSelectionSet(set);
                      onClose();
                    }}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-foreground">
                        {set.name}
                      </span>
                      <span className="block text-[10px] text-muted-foreground">
                        {summarizeSelectionSet(set)}
                      </span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={`Delete selection set ${set.name}`}
                    onClick={() => onDeleteSelectionSet(set.id)}
                  >
                    ✕
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'display-states' && (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center gap-1.5">
            <Input
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') handleCreateDisplayState();
              }}
              placeholder="e.g. Housing Ghost + PCB"
              aria-label="New display state name"
              className="h-7 text-xs"
            />
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={handleCreateDisplayState}
            >
              Save
            </Button>
          </div>
          <div className="flex flex-wrap gap-1">
            {DISPLAY_MODES.map((mode) => (
              <Button
                key={mode}
                type="button"
                variant={newDisplayMode === mode ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setNewDisplayMode(mode)}
              >
                {DISPLAY_STATE_MODE_LABELS[mode]}
              </Button>
            ))}
          </div>
          {displayStates.length === 0 ? (
            <div className="py-2 text-center text-[11px] text-muted-foreground">
              Save independent visibility, wireframe &amp; color presets.
            </div>
          ) : (
            <ul className="space-y-1 max-h-44 overflow-y-auto">
              {displayStates.map((state) => {
                const isActive = state.id === activeDisplayStateId;
                return (
                  <li
                    key={state.id}
                    className={
                      isActive
                        ? 'flex items-center justify-between gap-1 rounded border border-accent bg-accent/10 px-2 py-1'
                        : 'flex items-center justify-between gap-1 rounded border border-border/60 bg-muted/25 px-2 py-1'
                    }
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="flex-1 justify-start h-auto py-0.5 px-1 text-left"
                      onClick={() => {
                        onApplyDisplayState(state);
                        onClose();
                      }}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-foreground">
                          {state.name}
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          {summarizeDisplayState(state)}
                        </span>
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={`Delete display state ${state.name}`}
                      onClick={() => onDeleteDisplayState(state.id)}
                    >
                      ✕
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
