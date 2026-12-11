import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  STUDIO_COMMANDS,
  type StudioCommandCategory,
  type StudioCommandId,
} from '../app/commands/commandRegistry';
import {
  captureKeyChordFromEvent,
  detectKeybindingConflicts,
  formatKeyChordLabel,
  getEffectiveChordsForCommand,
  KEYMAP_PRESETS,
  keymapPresetDefinitionOf,
  type KeybindingConflict,
} from '../app/commands/keymap';
import type { KeymapPreferencesState } from '../app/commands/useKeymapPreferences';
import { Kbd } from './atoms';

const CATEGORY_OPTIONS: readonly { readonly value: '' | StudioCommandCategory; readonly label: string }[] = Object.freeze([
  Object.freeze({ value: '', label: 'All modes' }),
  Object.freeze({ value: 'sketch', label: 'Sketch' }),
  Object.freeze({ value: 'modeling', label: 'Modeling' }),
  Object.freeze({ value: 'view', label: 'View' }),
  Object.freeze({ value: 'subd', label: 'SubD' }),
  Object.freeze({ value: 'drawing', label: 'Drawing' }),
  Object.freeze({ value: 'skeleton', label: '3D Sketch' }),
  Object.freeze({ value: 'general', label: 'General' }),
] as const);

const CATEGORY_BADGE: Readonly<Record<StudioCommandCategory, string>> = Object.freeze({
  general: 'General',
  modeling: 'Model',
  sketch: 'Sketch',
  view: 'View',
  drawing: 'Draw',
  subd: 'SubD',
  skeleton: '3D Sketch',
});

export interface KeymapPreferencesPanelProps {
  readonly keymap: KeymapPreferencesState;
}

export function KeymapPreferencesPanel({ keymap }: KeymapPreferencesPanelProps) {
  const { preferences } = keymap;
  const [categoryFilter, setCategoryFilter] = useState<'' | StudioCommandCategory>('');
  const [query, setQuery] = useState('');
  const [capturingId, setCapturingId] = useState<StudioCommandId | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    readonly commandId: StudioCommandId;
    readonly chord: string;
    readonly conflicts: readonly KeybindingConflict[];
  } | null>(null);

  const presetDef = keymapPresetDefinitionOf(preferences.preset);
  const customCount = Object.keys(preferences.overrides).length;

  useEffect(() => {
    if (!capturingId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setCapturingId(null);
        return;
      }
      const captured = captureKeyChordFromEvent(event);
      if (!captured) return;
      const conflicts = detectKeybindingConflicts(capturingId, captured, preferences);
      if (conflicts.length > 0) {
        setPendingConflict({ commandId: capturingId, chord: captured, conflicts });
      } else {
        setPendingConflict(null);
        keymap.setCommandBinding(capturingId, captured);
      }
      setCapturingId(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturingId, keymap, preferences]);

  const rows = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    return STUDIO_COMMANDS.filter(cmd => {
      if (!cmd.rebindable) return false;
      if (categoryFilter && cmd.category !== categoryFilter) return false;
      if (!cleanQuery) return true;
      const chords = getEffectiveChordsForCommand(cmd.id, preferences).join(' ').toLowerCase();
      return (
        cmd.label.toLowerCase().includes(cleanQuery)
        || cmd.id.toLowerCase().includes(cleanQuery)
        || cmd.category.toLowerCase().includes(cleanQuery)
        || chords.includes(cleanQuery)
      );
    });
  }, [categoryFilter, preferences, query]);

  return (
    <div className="nav-prefs-body" data-keymap-panel="active" data-keymap-preset={preferences.preset}>
      <section className="nav-prefs-section" aria-label="CAD keymap presets">
        <div className="nav-prefs-head">
          <h4>CAD Keymap Preset</h4>
          <span className="muted small">
            {presetDef.label}{customCount > 0 ? ` (${customCount} custom)` : ''}
          </span>
        </div>
        <div className="nav-preset-grid" role="radiogroup" aria-label="Keymap presets">
          {KEYMAP_PRESETS.map(preset => {
            const active = preferences.preset === preset.id;
            return (
              <Button
                key={preset.id}
                type="button"
                variant={active ? 'secondary' : 'outline'}
                size="sm"
                role="radio"
                aria-checked={active}
                data-keymap-preset-card={preset.id}
                className={`h-auto flex-col items-start gap-0.5 p-2.5 text-left whitespace-normal ${active ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : ''}`}
                onClick={() => {
                  setPendingConflict(null);
                  setCapturingId(null);
                  keymap.setPreset(preset.id);
                }}
              >
                <span className="text-xs font-semibold">{preset.label}</span>
                <span className="text-[10px] font-normal leading-snug text-muted-foreground">{preset.summary}</span>
              </Button>
            );
          })}
        </div>
      </section>

      {pendingConflict && (
        <div
          className="space-y-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-xs"
          role="alert"
          aria-label="Keybinding conflict warning"
          data-keymap-conflict="true"
        >
          <div className="font-medium text-amber-300">
            Shortcut conflict for <Kbd>{formatKeyChordLabel(pendingConflict.chord)}</Kbd>
          </div>
          <div className="text-[11px] text-muted-foreground">
            Already bound in {pendingConflict.conflicts[0].sharedModes.join(', ')} to{' '}
            <b>{pendingConflict.conflicts.map(c => c.label).join(', ')}</b>.
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="default"
              size="xs"
              aria-label="Assign shortcut anyway"
              onClick={() => {
                keymap.setCommandBinding(pendingConflict.commandId, pendingConflict.chord);
                setPendingConflict(null);
              }}
            >
              Assign anyway
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setPendingConflict(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      <section className="nav-prefs-section" aria-label="Command keybindings">
        <div className="flex flex-wrap items-center gap-2">
          <TextInput
            aria-label="Filter commands"
            placeholder="Search commands or keys (e.g. Delete, Fillet, Sketch)…"
            className="h-8 min-w-[180px] flex-1 text-xs"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <NativeSelect
            aria-label="Filter by mode"
            className="h-8 w-[124px] px-2 text-xs"
            value={categoryFilter}
            onChange={event => setCategoryFilter(event.target.value as '' | StudioCommandCategory)}
          >
            {CATEGORY_OPTIONS.map(opt => (
              <option key={opt.value || 'all'} value={opt.value}>{opt.label}</option>
            ))}
          </NativeSelect>
          {customCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Reset all custom keybindings"
              onClick={() => {
                setPendingConflict(null);
                keymap.resetAll();
              }}
            >
              Reset all ({customCount})
            </Button>
          )}
        </div>

        <div className="max-h-[260px] space-y-1 overflow-y-auto pr-1" role="list" aria-label="Rebindable commands">
          {rows.map(cmd => {
            const chords = getEffectiveChordsForCommand(cmd.id, preferences);
            const isCustom = Boolean(preferences.overrides[cmd.id]?.length);
            const isCapturing = capturingId === cmd.id;
            return (
              <div
                key={cmd.id}
                role="listitem"
                data-command-row={cmd.id}
                className={`flex items-center justify-between gap-2 rounded border px-2 py-1.5 text-xs ${isCapturing ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--line)] bg-[var(--panel-2)]/40'}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium">{cmd.label}</span>
                    <span className="shrink-0 rounded border border-[var(--line)] px-1 text-[9px] uppercase tracking-wide text-muted-foreground">
                      {CATEGORY_BADGE[cmd.category]}
                    </span>
                    {isCustom && (
                      <span className="shrink-0 text-[9px] font-semibold uppercase text-[var(--accent-text,var(--accent))]">
                        Custom
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="flex items-center gap-1">
                    {isCapturing ? (
                      <span className="text-[11px] font-medium text-[var(--accent-text,var(--accent))]">
                        Press key… (Esc cancels)
                      </span>
                    ) : chords.length > 0 ? (
                      chords.map(chord => <Kbd key={chord}>{formatKeyChordLabel(chord)}</Kbd>)
                    ) : (
                      <span className="text-[10px] text-muted-foreground">Unbound</span>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant={isCapturing ? 'default' : 'ghost'}
                    size="xs"
                    aria-label={`Rebind ${cmd.label}`}
                    onClick={() => {
                      setPendingConflict(null);
                      setCapturingId(isCapturing ? null : cmd.id);
                    }}
                  >
                    {isCapturing ? 'Cancel' : 'Rebind'}
                  </Button>
                  {isCustom && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={`Reset ${cmd.label}`}
                      onClick={() => {
                        setPendingConflict(null);
                        keymap.resetCommandBinding(cmd.id);
                      }}
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {rows.length === 0 && (
            <div className="py-4 text-center text-xs text-muted-foreground">No matching commands.</div>
          )}
        </div>
        {!keymap.persistent && (
          <p className="muted small">Browser storage blocked; keymap overrides apply for this session only.</p>
        )}
      </section>
    </div>
  );
}
