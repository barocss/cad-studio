import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd, ShortcutKeys } from './atoms';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  clampCursorBarPosition,
  filterSKeyActions,
  resolveSKeyActionShortcut,
  type SKeyActionItem,
  type SKeyContextMode,
} from '../app/sKeyShortcutBar';
import type {
  DisplayStatePreset,
  DisplayStateRenderMode,
  NamedSelectionSet,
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

const DISPLAY_MODES: readonly DisplayStateRenderMode[] = Object.freeze([
  'shaded-edges',
  'shaded',
  'wireframe',
  'xray',
]);

const SKEY_CONTEXT_I18N_KEYS: Readonly<Record<SKeyContextMode, StudioI18nKey>> = Object.freeze({
  sketch: 'skeyBar.context.sketch',
  face: 'skeyBar.context.face',
  edge: 'skeyBar.context.edge',
  body: 'skeyBar.context.body',
  assembly: 'skeyBar.context.assembly',
  empty: 'skeyBar.context.empty',
});

const SKEY_ACTION_I18N_KEYS: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  'sk-line': 'skeyBar.action.skLine',
  'sk-rect': 'skeyBar.action.skRect',
  'sk-circle': 'skeyBar.action.skCircle',
  'sk-arc': 'skeyBar.action.skArc',
  'sk-dim': 'skeyBar.action.skDim',
  'sk-offset': 'skeyBar.action.skOffset',
  'sk-trim': 'skeyBar.action.skTrim',
  'sk-mirror': 'skeyBar.action.skMirror',
  'sk-finish': 'skeyBar.action.skFinish',
  'face-sketch': 'skeyBar.action.faceSketch',
  'face-extrude': 'cmd.extrude',
  'face-shell': 'cmd.shell',
  'face-hole': 'cmd.hole',
  'face-offset': 'skeyBar.action.faceOffset',
  'face-draft': 'cmd.draft',
  'face-mirror': 'cmd.mirror',
  'face-measure': 'cmd.measure',
  'edge-fillet': 'cmd.fillet',
  'edge-chamfer': 'cmd.chamfer',
  'edge-measure': 'skeyBar.action.edgeMeasure',
  'edge-split': 'cmd.split',
  'edge-sweep': 'cmd.sweep',
  'edge-sketch': 'skeyBar.action.newSketch',
  'body-move': 'skeyBar.action.bodyMove',
  'body-pattern': 'cmd.pattern',
  'body-mirror': 'skeyBar.action.bodyMirror',
  'body-boolean': 'cmd.boolean',
  'body-shell': 'cmd.shell',
  'body-split': 'skeyBar.action.bodySplit',
  'body-section': 'cmd.section',
  'body-measure': 'skeyBar.action.bodyMeasure',
  'asm-mate': 'skeyBar.action.asmMate',
  'asm-isolate': 'skeyBar.action.asmIsolate',
  'asm-explode': 'cmd.explode',
  'asm-pattern': 'skeyBar.action.asmPattern',
  'asm-interference': 'cmd.interference',
  'asm-measure': 'skeyBar.action.asmMeasure',
  'empty-sketch': 'skeyBar.action.newSketch',
  'empty-extrude': 'cmd.extrude',
  'empty-revolve': 'cmd.revolve',
  'empty-box': 'skeyBar.action.boxPrimitive',
  'empty-cylinder': 'skeyBar.action.cylinderPrimitive',
  'empty-fillet': 'cmd.fillet',
  'empty-shell': 'cmd.shell',
  'empty-measure': 'cmd.measure',
});

const DISPLAY_MODE_I18N_KEYS: Readonly<Record<DisplayStateRenderMode, StudioI18nKey>> = Object.freeze({
  shaded: 'skeyBar.displayMode.shaded',
  'shaded-edges': 'skeyBar.displayMode.shaded-edges',
  wireframe: 'skeyBar.displayMode.wireframe',
  'hidden-removed': 'skeyBar.displayMode.hidden-removed',
  xray: 'skeyBar.displayMode.xray',
});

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
  const t = useStudioT();
  const activeKeymap = useActiveKeymap();
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<SKeyBarTab>('commands');
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [newSetName, setNewSetName] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newDisplayMode, setNewDisplayMode] = useState<DisplayStateRenderMode>('shaded-edges');

  const actionLabel = (item: SKeyActionItem) => {
    const key = SKEY_ACTION_I18N_KEYS[item.id];
    return key ? t(key) : item.label;
  };

  const actions = useMemo(
    () => filterSKeyActions(contextMode, query, 10, (item) => {
      const key = SKEY_ACTION_I18N_KEYS[item.id];
      return key ? t(key) : item.label;
    }),
    [contextMode, query, t],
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

  const formatSelectionSetSummary = (set: NamedSelectionSet): string => {
    const parts: string[] = [];
    if (set.edges.length > 0) {
      parts.push(t(set.edges.length === 1 ? 'skeyBar.summary.edge' : 'skeyBar.summary.edges', { count: set.edges.length }));
    }
    if (set.faces.length > 0) {
      parts.push(t(set.faces.length === 1 ? 'skeyBar.summary.face' : 'skeyBar.summary.faces', { count: set.faces.length }));
    }
    if (set.bodies.length > 0) {
      parts.push(t(set.bodies.length === 1 ? 'skeyBar.summary.body' : 'skeyBar.summary.bodies', { count: set.bodies.length }));
    }
    if (set.instances.length > 0) {
      parts.push(t(set.instances.length === 1 ? 'skeyBar.summary.instance' : 'skeyBar.summary.instances', { count: set.instances.length }));
    }
    return parts.length > 0 ? parts.join(' · ') : t('skeyBar.summary.empty');
  };

  const formatDisplayStateSummary = (state: DisplayStatePreset): string => {
    const parts: string[] = [t(DISPLAY_MODE_I18N_KEYS[state.renderMode])];
    const hiddenCount = state.bodyOverrides.filter((b) => b.hidden).length;
    const ghostCount = state.bodyOverrides.filter((b) => b.ghost).length;
    const coloredCount = state.bodyOverrides.filter((b) => Boolean(b.color)).length;
    if (state.isolatedBodyKeys.length > 0) {
      parts.push(t('skeyBar.summary.isolated', { count: state.isolatedBodyKeys.length }));
    }
    if (hiddenCount > 0) parts.push(t('skeyBar.summary.hidden', { count: hiddenCount }));
    if (ghostCount > 0) parts.push(t('skeyBar.summary.ghost', { count: ghostCount }));
    if (coloredCount > 0) parts.push(t('skeyBar.summary.colored', { count: coloredCount }));
    return parts.join(' · ');
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label={t('skeyBar.dialogAria')}
      data-testid="skey-shortcut-bar"
      data-skey-context={contextMode}
      className="fixed z-[75] w-[336px] max-w-[calc(100vw-24px)] rounded-lg border border-border bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <Kbd>S</Kbd>
          <span className="text-[12px] font-semibold text-foreground" data-skey-context-label="true">
            {t(SKEY_CONTEXT_I18N_KEYS[contextMode])}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={tab === 'commands' ? 'secondary' : 'ghost'}
            size="xs"
            data-skey-tab="commands"
            onClick={() => setTab('commands')}
          >
            {t('skeyBar.tabTools')}
          </Button>
          <Button
            type="button"
            variant={tab === 'selection-sets' ? 'secondary' : 'ghost'}
            size="xs"
            data-skey-tab="selection-sets"
            onClick={() => setTab('selection-sets')}
          >
            {t('skeyBar.tabSets', { count: selectionSets.length })}
          </Button>
          <Button
            type="button"
            variant={tab === 'display-states' ? 'secondary' : 'ghost'}
            size="xs"
            data-skey-tab="display-states"
            onClick={() => setTab('display-states')}
          >
            {t('skeyBar.tabDisplay', { count: displayStates.length })}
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
            placeholder={t('skeyBar.searchPlaceholder')}
            aria-label={t('skeyBar.searchAria')}
            className="h-7 text-xs"
          />
          {actions.length === 0 ? (
            <div className="py-3 text-center text-xs text-muted-foreground">
              {t('skeyBar.noMatchingCommands')}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1">
              {actions.map((action, idx) => {
                const shortcutLabel = resolveSKeyActionShortcut(action, activeKeymap);
                return (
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
                    <span className="truncate text-xs">{actionLabel(action)}</span>
                    {shortcutLabel && <ShortcutKeys keys={shortcutLabel} />}
                  </Button>
                );
              })}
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
              placeholder={hasActiveSelection ? t('skeyBar.setPlaceholderActive') : t('skeyBar.setPlaceholderEmpty')}
              aria-label={t('skeyBar.newSetNameAria')}
              className="h-7 text-xs"
            />
            <Button
              type="button"
              variant="default"
              size="xs"
              disabled={!hasActiveSelection}
              onClick={handleCreateSelectionSet}
            >
              {t('skeyBar.save')}
            </Button>
          </div>
          {selectionSets.length === 0 ? (
            <div className="py-3 text-center text-[12px] text-muted-foreground">
              {t('skeyBar.noSelectionSets')}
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
                      <span className="block text-[11px] text-muted-foreground">
                        {formatSelectionSetSummary(set)}
                      </span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={t('skeyBar.deleteSetAria', { name: set.name })}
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
              placeholder={t('skeyBar.displayPlaceholder')}
              aria-label={t('skeyBar.newDisplayNameAria')}
              className="h-7 text-xs"
            />
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={handleCreateDisplayState}
            >
              {t('skeyBar.save')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-1">
            {DISPLAY_MODES.map((mode) => (
              <Button
                key={mode}
                type="button"
                variant={newDisplayMode === mode ? 'secondary' : 'outline'}
                size="xs"
                data-skey-display-mode={mode}
                onClick={() => setNewDisplayMode(mode)}
              >
                {t(DISPLAY_MODE_I18N_KEYS[mode])}
              </Button>
            ))}
          </div>
          {displayStates.length === 0 ? (
            <div className="py-2 text-center text-[12px] text-muted-foreground">
              {t('skeyBar.noDisplayStates')}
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
                        ? 'flex items-center justify-between gap-1 rounded border border-primary bg-primary/15 px-2 py-1'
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
                        <span className="block text-[11px] text-muted-foreground">
                          {formatDisplayStateSummary(state)}
                        </span>
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={t('skeyBar.deleteDisplayAria', { name: state.name })}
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
