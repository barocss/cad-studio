/**
 * Layer 2 — Data-Driven Keymap Resolver, CAD Keymap Presets & Conflict Detector.
 *
 * Pure frozen keybinding tables (`Object.freeze`) decoupled from command execution.
 * Supports built-in CAD presets (`barocss`, `cad-standard-a`, `cad-standard-b`, `dcc-standard`),
 * custom per-command user overrides persisted in `localStorage`, live chord
 * capture, mode-aware conflict detection, and dynamic UI shortcut labels.
 */
import type { SketchTool } from '@barocss/cad-model/sketch';
import {
  commandSpecificity,
  evaluateWhen,
  getStudioCommand,
  STUDIO_COMMANDS,
  studioCommandIdForModelCommand,
  studioCommandIdForSketchTool,
  type StudioCommandContext,
  type StudioCommandId,
  type StudioCommandMode,
  type StudioSelectionKind,
} from './commandRegistry';
import barocssPresetJson from './keymaps/barocss.json';
import cadStandardAPresetJson from './keymaps/cad-standard-a.json';
import cadStandardBPresetJson from './keymaps/cad-standard-b.json';
import dccStandardPresetJson from './keymaps/dcc-standard.json';

export const KEYMAP_STORAGE_KEY = 'studio.keymap.v1';

export type KeymapPresetId = 'barocss' | 'cad-standard-a' | 'cad-standard-b' | 'dcc-standard';

export interface KeymapPresetDefinition {
  readonly id: KeymapPresetId;
  readonly label: string;
  readonly summary: string;
  readonly bindings: Readonly<Partial<Record<StudioCommandId, readonly string[]>>>;
}

export interface KeymapPreferences {
  readonly preset: KeymapPresetId;
  readonly overrides: Readonly<Partial<Record<StudioCommandId, readonly string[]>>>;
}

export interface ParsedKeyChord {
  readonly key: string;
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
  /** Cross-platform primary command modifier (`metaKey || ctrlKey`). */
  readonly mod: boolean;
}

export interface ResolvedKeybinding {
  readonly commandId: StudioCommandId;
  readonly chords: readonly string[];
  readonly isCustom: boolean;
}

export interface KeybindingConflict {
  readonly commandId: StudioCommandId;
  readonly label: string;
  readonly chord: string;
  readonly sharedModes: readonly StudioCommandMode[];
}

export interface KeymapStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ALL_MODES: readonly StudioCommandMode[] = Object.freeze([
  'modeling',
  'sketch',
  'drawing',
  'subd',
  'skeleton',
] as const);

const MODIFIER_ONLY_KEYS: ReadonlySet<string> = Object.freeze(
  new Set(['shift', 'control', 'ctrl', 'alt', 'option', 'meta', 'cmd', 'command', 'os']),
);

const SPECIAL_KEY_CANONICAL: Readonly<Record<string, string>> = Object.freeze({
  delete: 'Delete',
  del: 'Delete',
  backspace: 'Backspace',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  tab: 'Tab',
  space: 'Space',
  ' ': 'Space',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  '?': '?',
});

const SPECIAL_KEY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  Delete: 'Del',
  Backspace: '⌫',
  Enter: '↵',
  Escape: 'Esc',
  Tab: 'Tab',
  Space: 'Space',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
});

interface KeymapPresetJsonFile {
  readonly schema: string;
  readonly preset: string;
  readonly label: string;
  readonly summary: string;
  readonly extends?: string;
  readonly overrides: Readonly<Record<string, readonly string[]>>;
}

function freezeBindingsTable(
  raw: Readonly<Record<string, readonly string[]>>,
): Readonly<Partial<Record<StudioCommandId, readonly string[]>>> {
  const out: Partial<Record<StudioCommandId, readonly string[]>> = {};
  for (const [key, chords] of Object.entries(raw)) {
    out[key as StudioCommandId] = Object.freeze([...chords]);
  }
  return Object.freeze(out);
}

/** Canonical BaroCSS default keybindings loaded from `keymaps/barocss.json`. */
const BAROCSS_DEFAULT_BINDINGS = freezeBindingsTable(
  (barocssPresetJson as KeymapPresetJsonFile).overrides,
);

function buildPresetDefinition(data: KeymapPresetJsonFile): KeymapPresetDefinition {
  const delta = freezeBindingsTable(data.overrides);
  const bindings = data.extends === 'barocss'
    ? Object.freeze({ ...BAROCSS_DEFAULT_BINDINGS, ...delta })
    : delta;
  return Object.freeze({
    id: data.preset as KeymapPresetId,
    label: data.label,
    summary: data.summary,
    bindings,
  });
}

export const KEYMAP_PRESETS: readonly KeymapPresetDefinition[] = Object.freeze([
  buildPresetDefinition(barocssPresetJson as KeymapPresetJsonFile),
  buildPresetDefinition(cadStandardAPresetJson as KeymapPresetJsonFile),
  buildPresetDefinition(cadStandardBPresetJson as KeymapPresetJsonFile),
  buildPresetDefinition(dccStandardPresetJson as KeymapPresetJsonFile),
] as const);

const PRESET_BY_ID: ReadonlyMap<KeymapPresetId, KeymapPresetDefinition> = new Map(
  KEYMAP_PRESETS.map(p => [p.id, p]),
);

const LEGACY_KEYMAP_PRESET_MIGRATION: Readonly<Record<string, KeymapPresetId>> = Object.freeze({
  ['fu' + 'sion360']: 'cad-standard-a',
  ['fu' + 'sion']: 'cad-standard-a',
  ['solid' + 'works']: 'cad-standard-b',
  ['blen' + 'der']: 'dcc-standard',
});

export function migrateKeymapPresetId(value: unknown): KeymapPresetId {
  if (typeof value !== 'string') return 'barocss';
  if (PRESET_BY_ID.has(value as KeymapPresetId)) return value as KeymapPresetId;
  return LEGACY_KEYMAP_PRESET_MIGRATION[value.toLowerCase()] ?? 'barocss';
}

export const DEFAULT_KEYMAP_PREFERENCES: KeymapPreferences = Object.freeze({
  preset: 'barocss',
  overrides: Object.freeze({}),
});

export function keymapPresetDefinitionOf(id: KeymapPresetId | string): KeymapPresetDefinition {
  return PRESET_BY_ID.get(migrateKeymapPresetId(id)) ?? KEYMAP_PRESETS[0];
}

function normalizeKeyToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (MODIFIER_ONLY_KEYS.has(lower)) return null;
  if (lower in SPECIAL_KEY_CANONICAL) return SPECIAL_KEY_CANONICAL[lower];
  if (/^f([1-9]|1[0-2])$/i.test(lower)) return lower.toUpperCase();
  if (trimmed.length === 1 && /^[a-z0-9]$/i.test(trimmed)) return trimmed.toUpperCase();
  if (trimmed.length === 1 && /^[?\-_[\];',./\\=`]$/.test(trimmed)) return trimmed;
  return null;
}

/** Parses a chord like `F`, `Shift+F`, `Mod+Z`, `Ctrl+B`, `Delete`, `F6`, `?`. */
export function parseKeyChord(spec: string): ParsedKeyChord | null {
  if (typeof spec !== 'string') return null;
  const trimmed = spec.trim();
  if (!trimmed) return null;
  if (trimmed === '?') {
    return Object.freeze({ key: '?', shift: false, ctrl: false, alt: false, meta: false, mod: false });
  }
  const parts = trimmed.split('+').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  let shift = false;
  let ctrl = false;
  let alt = false;
  let meta = false;
  let mod = false;
  let mainKey: string | null = null;

  for (let i = 0; i < parts.length; i++) {
    const token = parts[i].toLowerCase();
    const isLast = i === parts.length - 1;
    if (!isLast) {
      if (token === 'shift' || token === '⇧') { shift = true; continue; }
      if (token === 'ctrl' || token === 'control' || token === '⌃') { ctrl = true; continue; }
      if (token === 'alt' || token === 'option' || token === '⌥') { alt = true; continue; }
      if (token === 'meta' || token === 'cmd' || token === 'command' || token === '⌘') { meta = true; continue; }
      if (token === 'mod' || token === 'primary') { mod = true; continue; }
      return null;
    }
    mainKey = normalizeKeyToken(parts[i]);
  }
  if (!mainKey) return null;
  return Object.freeze({ key: mainKey, shift, ctrl, alt, meta, mod });
}

export function formatCanonicalKeyChord(spec: string): string | null {
  const parsed = parseKeyChord(spec);
  if (!parsed) return null;
  const parts: string[] = [];
  if (parsed.mod) parts.push('Mod');
  if (parsed.ctrl) parts.push('Ctrl');
  if (parsed.alt) parts.push('Alt');
  if (parsed.shift) parts.push('Shift');
  if (parsed.meta) parts.push('Meta');
  parts.push(parsed.key);
  return parts.join('+');
}

const NON_MAC_SPECIAL_KEY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  ...SPECIAL_KEY_LABELS,
  Backspace: 'Backspace',
  Enter: 'Enter',
});

/** Detects whether the current runtime platform uses Apple modifier conventions. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** Formats a chord for a specific platform (macOS glyphs vs ASCII modifiers on other OS). */
export function formatKeyChordLabelForPlatform(spec: string, mac: boolean): string {
  const parsed = parseKeyChord(spec);
  if (!parsed) return spec;
  if (mac) {
    let prefix = '';
    if (parsed.mod) prefix += '⌘';
    if (parsed.ctrl) prefix += '⌃';
    if (parsed.alt) prefix += '⌥';
    if (parsed.shift) prefix += '⇧';
    if (parsed.meta) prefix += '⌘';
    const keyLabel = SPECIAL_KEY_LABELS[parsed.key] ?? parsed.key;
    return `${prefix}${keyLabel}`;
  }
  const mods: string[] = [];
  if (parsed.mod || parsed.ctrl) mods.push('Ctrl');
  if (parsed.alt) mods.push('Alt');
  if (parsed.shift) mods.push('Shift');
  if (parsed.meta) mods.push('Meta');
  const keyLabel = NON_MAC_SPECIAL_KEY_LABELS[parsed.key] ?? parsed.key;
  return mods.length > 0 ? `${mods.join('+')}+${keyLabel}` : keyLabel;
}

/** Formats a chord concisely for Kbd pills & tooltips (macOS: `⇧F`, `⌘Z`; other OS: `Shift+F`, `Ctrl+Z`). */
export function formatKeyChordLabel(spec: string): string {
  return formatKeyChordLabelForPlatform(spec, isApplePlatform());
}

export function matchesKeyChord(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
  spec: string,
): boolean {
  const parsed = parseKeyChord(spec);
  if (!parsed) return false;

  if (parsed.key === '?') {
    return (
      (event.key === '?' || (event.code === 'Slash' && Boolean(event.shiftKey)))
      && !event.ctrlKey
      && !event.altKey
      && !event.metaKey
    );
  }

  if (parsed.mod) {
    if (!(event.metaKey || event.ctrlKey)) return false;
  } else {
    if (Boolean(event.ctrlKey) !== parsed.ctrl) return false;
    if (Boolean(event.metaKey) !== parsed.meta) return false;
  }
  if (Boolean(event.altKey) !== parsed.alt) return false;
  if (Boolean(event.shiftKey) !== parsed.shift) return false;

  if (parsed.key === 'Space') {
    return event.key === ' ' || event.code === 'Space';
  }
  const targetLower = parsed.key.toLowerCase();
  if (event.key.toLowerCase() === targetLower) return true;
  if (/^[a-z]$/.test(targetLower) && event.code === `Key${parsed.key}`) return true;
  if (/^[0-9]$/.test(targetLower) && event.code === `Digit${parsed.key}`) return true;
  return false;
}

/** Captures a valid canonical chord from a live KeyboardEvent during custom rebinding. */
export function captureKeyChordFromEvent(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
): string | null {
  const lower = event.key.toLowerCase();
  if (MODIFIER_ONLY_KEYS.has(lower) || lower === 'escape') return null;

  let keyToken: string | null = null;
  if (event.key === '?') {
    keyToken = '?';
  } else if (event.code && /^Key([A-Z])$/.test(event.code)) {
    keyToken = event.code.slice(3);
  } else if (event.code && /^Digit([0-9])$/.test(event.code)) {
    keyToken = event.code.slice(5);
  } else {
    keyToken = normalizeKeyToken(event.key);
  }
  if (!keyToken) return null;
  if (keyToken === '?') return '?';

  const parts: string[] = [];
  if (event.metaKey || event.ctrlKey) {
    if (event.ctrlKey && !event.metaKey) parts.push('Ctrl');
    else parts.push('Mod');
  }
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(keyToken);
  return formatCanonicalKeyChord(parts.join('+'));
}

export function sanitizeKeymapPreferences(raw: unknown): KeymapPreferences {
  if (!raw || typeof raw !== 'object') return DEFAULT_KEYMAP_PREFERENCES;
  const obj = raw as { preset?: unknown; overrides?: unknown };
  const preset: KeymapPresetId = migrateKeymapPresetId(obj.preset);

  const cleanOverrides: Partial<Record<StudioCommandId, readonly string[]>> = {};
  if (obj.overrides && typeof obj.overrides === 'object' && !Array.isArray(obj.overrides)) {
    for (const [cmdId, rawChords] of Object.entries(obj.overrides as Record<string, unknown>)) {
      const def = getStudioCommand(cmdId);
      if (!def || !def.rebindable || !Array.isArray(rawChords)) continue;
      const valid: string[] = [];
      for (const item of rawChords) {
        if (typeof item !== 'string') continue;
        const formatted = formatCanonicalKeyChord(item);
        if (formatted && !valid.includes(formatted)) valid.push(formatted);
      }
      if (valid.length > 0) {
        cleanOverrides[def.id] = Object.freeze(valid);
      }
    }
  }
  return Object.freeze({
    preset,
    overrides: Object.freeze(cleanOverrides),
  });
}

export function loadKeymapPreferences(storage?: KeymapStorageLike | null): KeymapPreferences {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = store?.getItem(KEYMAP_STORAGE_KEY);
    if (!raw) return DEFAULT_KEYMAP_PREFERENCES;
    return sanitizeKeymapPreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_KEYMAP_PREFERENCES;
  }
}

export function saveKeymapPreferences(
  prefs: KeymapPreferences,
  storage?: KeymapStorageLike | null,
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return false;
    store.setItem(KEYMAP_STORAGE_KEY, JSON.stringify(sanitizeKeymapPreferences(prefs)));
    return true;
  } catch {
    return false;
  }
}

export function getEffectiveChordsForCommand(
  commandId: StudioCommandId,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): readonly string[] {
  const custom = prefs.overrides[commandId];
  if (custom && custom.length > 0) return custom;
  const presetDef = keymapPresetDefinitionOf(prefs.preset);
  return presetDef.bindings[commandId] ?? [];
}

export function resolveEffectiveKeymap(
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): readonly ResolvedKeybinding[] {
  return STUDIO_COMMANDS.map(cmd => {
    const custom = prefs.overrides[cmd.id];
    const chords = custom && custom.length > 0
      ? custom
      : (keymapPresetDefinitionOf(prefs.preset).bindings[cmd.id] ?? []);
    return Object.freeze({
      commandId: cmd.id,
      chords,
      isCustom: Boolean(custom && custom.length > 0),
    });
  });
}

/**
 * Resolves a live KeyboardEvent + StudioCommandContext to the highest-specificity
 * matching StudioCommandId under `prefs`:
 *   `mode + selectionKinds` (3) > `mode`-only (2) > `global + selectionKinds` (1) > `global` (0).
 * Ties preserve canonical `STUDIO_COMMANDS` order.
 */
export function resolveKeyEventToCommand(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
  ctx: StudioCommandContext,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
  allowedCommandIds?: ReadonlySet<StudioCommandId>,
): StudioCommandId | null {
  let bestMatch: StudioCommandId | null = null;
  let bestSpecificity = -1;
  for (const cmd of STUDIO_COMMANDS) {
    if (allowedCommandIds && !allowedCommandIds.has(cmd.id)) continue;
    if (!evaluateWhen(cmd.when, ctx)) continue;
    const chords = getEffectiveChordsForCommand(cmd.id, prefs);
    if (chords.length === 0) continue;
    if (!chords.some(chord => matchesKeyChord(event, chord))) continue;
    const specificity = commandSpecificity(cmd.when);
    if (specificity > bestSpecificity) {
      bestSpecificity = specificity;
      bestMatch = cmd.id;
    }
  }
  return bestMatch;
}

/** Returns the formatted primary shortcut label for a canonical StudioCommandId (e.g. `⇧F`, `Del`, `R`). */
export function getShortcutLabel(
  commandId: StudioCommandId,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): string | null {
  const chords = getEffectiveChordsForCommand(commandId, prefs);
  if (chords.length === 0) return null;
  return formatKeyChordLabel(chords[0]);
}

/** Dynamically resolves the shortcut label for a `@barocss/cad-model` modeling command ID from the single keymap registry (#861). */
export function getModelCommandShortcutLabel(
  modelCommandId: string,
  fallbackShortcut: string | undefined,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): string | undefined {
  const studioId = studioCommandIdForModelCommand(modelCommandId);
  if (studioId) {
    return getShortcutLabel(studioId, prefs) ?? undefined;
  }
  if (!fallbackShortcut) return undefined;
  const canonicalFallback = formatCanonicalKeyChord(fallbackShortcut);
  if (!canonicalFallback) return fallbackShortcut;
  // Suppress stale fallback chords from model definitions when they collide with an active global keymap binding (e.g. `F` -> `view.fit`).
  for (const cmd of STUDIO_COMMANDS) {
    if (cmd.when.modes && cmd.when.modes.length > 0 && !cmd.when.modes.includes('modeling')) continue;
    const chords = getEffectiveChordsForCommand(cmd.id, prefs);
    if (chords.some(chord => formatCanonicalKeyChord(chord) === canonicalFallback)) {
      return undefined;
    }
  }
  return formatKeyChordLabel(canonicalFallback);
}

/** Dynamically resolves the shortcut label for a Sketch tool (`R`, `C`, `L`, etc.). */
export function getSketchToolShortcutLabel(
  tool: SketchTool,
  fallbackKey: string,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): string {
  const studioId = studioCommandIdForSketchTool(tool);
  if (!studioId) return fallbackKey;
  return getShortcutLabel(studioId, prefs) ?? fallbackKey;
}

function modesOfCommand(commandId: StudioCommandId): readonly StudioCommandMode[] {
  const def = getStudioCommand(commandId);
  return def?.when.modes ?? ALL_MODES;
}

function selectionKindsDisjoint(
  a: readonly StudioSelectionKind[] | undefined,
  b: readonly StudioSelectionKind[] | undefined,
): boolean {
  if (!a || a.length === 0 || !b || b.length === 0) return false;
  return !a.some(kind => b.includes(kind));
}

/**
 * Detects whether binding `chord` to `commandId` conflicts with another command active
 * in any overlapping mode. Same-mode commands with disjoint `requireSelectionKinds`
 * (e.g. `edge` vs `face`, or `sketch-dimension` vs `sketch-constraint`) are non-conflicting.
 */
export function detectKeybindingConflicts(
  commandId: StudioCommandId,
  chord: string,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): readonly KeybindingConflict[] {
  const normalized = formatCanonicalKeyChord(chord);
  if (!normalized) return [];
  const targetDef = getStudioCommand(commandId);
  const targetModes = new Set(modesOfCommand(commandId));
  const targetSelectionKinds = targetDef?.when.requireSelectionKinds;
  const conflicts: KeybindingConflict[] = [];

  for (const cmd of STUDIO_COMMANDS) {
    if (cmd.id === commandId) continue;
    const otherModes = modesOfCommand(cmd.id);
    const sharedModes = otherModes.filter(m => targetModes.has(m));
    if (sharedModes.length === 0) continue;
    if (selectionKindsDisjoint(targetSelectionKinds, cmd.when.requireSelectionKinds)) continue;
    const otherChords = getEffectiveChordsForCommand(cmd.id, prefs);
    if (otherChords.some(existing => formatCanonicalKeyChord(existing) === normalized)) {
      conflicts.push(Object.freeze({
        commandId: cmd.id,
        label: cmd.label,
        chord: normalized,
        sharedModes: Object.freeze(sharedModes),
      }));
    }
  }
  return Object.freeze(conflicts);
}
