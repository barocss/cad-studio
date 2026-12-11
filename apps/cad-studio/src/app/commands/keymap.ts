/**
 * Layer 2 — Data-Driven Keymap Resolver, CAD Keymap Presets & Conflict Detector.
 *
 * Pure frozen keybinding tables (`Object.freeze`) decoupled from command execution.
 * Supports built-in CAD presets (`barocss`, `fusion360`, `solidworks`, `blender`),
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

export const KEYMAP_STORAGE_KEY = 'studio.keymap.v1';

export type KeymapPresetId = 'barocss' | 'fusion360' | 'solidworks' | 'blender';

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

/** Canonical BaroCSS default keybindings (100% compatible with existing Studio shortcuts). */
const BAROCSS_DEFAULT_BINDINGS: Readonly<Partial<Record<StudioCommandId, readonly string[]>>> = Object.freeze({
  'general.undo': Object.freeze(['Mod+Z']),
  'general.redo': Object.freeze(['Shift+Mod+Z']),
  'general.save': Object.freeze(['Mod+S']),
  'general.openPalette': Object.freeze(['Space', 'Shift+Mod+K']),
  'general.openHelp': Object.freeze(['?']),
  'general.toggleAi': Object.freeze(['Mod+L']),
  'general.repeatLast': Object.freeze(['Shift+R']),
  'general.cancel': Object.freeze(['Escape']),
  'general.apply': Object.freeze(['Enter']),

  'view.fit': Object.freeze(['F']),

  'model.deleteSelection': Object.freeze(['Delete', 'Backspace']),
  'model.duplicate': Object.freeze(['Mod+D']),
  'model.copy': Object.freeze(['Mod+C']),
  'model.paste': Object.freeze(['Mod+V']),
  'model.printFace': Object.freeze(['Mod+B']),
  'feature.sketch': Object.freeze(['S']),
  'feature.extrude': Object.freeze(['E']),
  'feature.box': Object.freeze(['B']),
  'feature.cylinder': Object.freeze(['Y']),
  'feature.hole': Object.freeze(['H']),
  'feature.chamfer': Object.freeze(['C']),
  'feature.fillet': Object.freeze(['Shift+F']),
  'feature.move': Object.freeze(['G']),
  'feature.rotate': Object.freeze(['R']),
  'feature.align': Object.freeze(['A']),
  'feature.mirror': Object.freeze(['M']),
  'feature.linearPattern': Object.freeze(['P']),
  'feature.placeOnFace': Object.freeze(['Shift+P']),
  'feature.union': Object.freeze(['U']),
  'feature.difference': Object.freeze(['D']),
  'feature.intersect': Object.freeze(['I']),
  'inspect.measure': Object.freeze(['Shift+M']),
  'select.edgeLoop': Object.freeze(['L']),
  'select.boundaryEdges': Object.freeze(['Shift+B']),
  'select.sharpEdges': Object.freeze(['Shift+S']),
  'select.invert': Object.freeze(['Shift+I']),

  'sketch.deleteDimension': Object.freeze(['Delete', 'Backspace']),
  'sketch.deleteConstraint': Object.freeze(['Delete', 'Backspace']),
  'sketch.deleteSelection': Object.freeze(['Delete', 'Backspace']),
  'sketch.toggleConstruction': Object.freeze(['X']),
  'sketch.finish': Object.freeze(['Enter']),
  'sketch.tool.rectangle': Object.freeze(['R']),
  'sketch.tool.circle': Object.freeze(['C']),
  'sketch.tool.line': Object.freeze(['L']),
  'sketch.tool.arc': Object.freeze(['A']),
  'sketch.tool.centreArc': Object.freeze(['Q']),
  'sketch.tool.ellipse': Object.freeze(['I']),
  'sketch.tool.slot': Object.freeze(['O']),
  'sketch.tool.spline': Object.freeze(['P']),
  'sketch.tool.bezier': Object.freeze(['B']),
  'sketch.tool.equationCurve': Object.freeze(['U']),
  'sketch.tool.text': Object.freeze(['G']),
  'sketch.tool.band': Object.freeze(['M']),
  'sketch.tool.trim': Object.freeze(['T']),
  'sketch.tool.extend': Object.freeze(['E']),
  'sketch.tool.split': Object.freeze(['K']),
  'sketch.tool.select': Object.freeze(['S']),
  'sketch.tool.dimension': Object.freeze(['D']),

  'drawing.deleteSelection': Object.freeze(['Delete', 'Backspace']),
  'drawing.cancel': Object.freeze(['Escape']),

  'subd.delete': Object.freeze(['Delete', 'Backspace']),
  'subd.extrude': Object.freeze(['E']),
  'subd.insertLoop': Object.freeze(['L']),
  'subd.bridge': Object.freeze(['B']),
  'subd.fill': Object.freeze(['F']),
  'subd.weld': Object.freeze(['W']),
  'subd.crease': Object.freeze(['C']),
  'subd.toggleSmooth': Object.freeze(['Tab']),
  'subd.mode.vertex': Object.freeze(['1']),
  'subd.mode.edge': Object.freeze(['2']),
  'subd.mode.face': Object.freeze(['3']),

  'skeleton.deleteSelection': Object.freeze(['Delete', 'Backspace']),
  'skeleton.tool.draw': Object.freeze(['L']),
  'skeleton.tool.select': Object.freeze(['S']),
  'skeleton.cyclePlane': Object.freeze(['Tab']),
});

function mergeBindings(
  overrides: Readonly<Partial<Record<StudioCommandId, readonly string[]>>>,
): Readonly<Partial<Record<StudioCommandId, readonly string[]>>> {
  return Object.freeze({
    ...BAROCSS_DEFAULT_BINDINGS,
    ...overrides,
  });
}

export const KEYMAP_PRESETS: readonly KeymapPresetDefinition[] = Object.freeze([
  Object.freeze({
    id: 'barocss',
    label: 'BaroCSS Default',
    summary: 'F Fit, E Extrude, Shift+F Fillet, G Move, S Sketch / Select, R/C/L Sketch Draw',
    bindings: BAROCSS_DEFAULT_BINDINGS,
  }),
  Object.freeze({
    id: 'fusion360',
    label: 'Fusion 360',
    summary: 'F Fillet, M Move, Q Offset, H Hole, F6 Fit, S Command Search, D Sketch Dimension',
    bindings: mergeBindings({
      'view.fit': Object.freeze(['F6']),
      'feature.fillet': Object.freeze(['F']),
      'feature.move': Object.freeze(['M']),
      'feature.offset': Object.freeze(['Q']),
      'feature.mirror': Object.freeze(['Shift+M']),
      'inspect.measure': Object.freeze(['I']),
      'feature.intersect': Object.freeze(['Shift+I']),
      'select.invert': Object.freeze(['Shift+Alt+I']),
      'select.sharpEdges': Object.freeze(['Shift+Alt+S']),
      'general.openPalette': Object.freeze(['S', 'Space', 'Shift+Mod+K']),
      'feature.sketch': Object.freeze(['Shift+S']),
    }),
  }),
  Object.freeze({
    id: 'solidworks',
    label: 'SolidWorks',
    summary: 'F Zoom to Fit, S Command Search, L Line, R Rectangle, C Circle, D Dimension, E Extrude',
    bindings: mergeBindings({
      'view.fit': Object.freeze(['F']),
      'general.openPalette': Object.freeze(['S', 'Space', 'Shift+Mod+K']),
      'feature.sketch': Object.freeze(['Shift+S']),
      'select.sharpEdges': Object.freeze(['Shift+Alt+S']),
      'feature.fillet': Object.freeze(['Shift+F']),
      'feature.move': Object.freeze(['M']),
      'feature.mirror': Object.freeze(['Shift+M']),
      'inspect.measure': Object.freeze(['Alt+Shift+M']),
    }),
  }),
  Object.freeze({
    id: 'blender',
    label: 'Blender',
    summary: 'G Move, R Rotate, E Extrude, X/Del Delete (Model & SubD), Ctrl+B Chamfer, Home/F Fit',
    bindings: mergeBindings({
      'view.fit': Object.freeze(['Home', 'F']),
      'model.deleteSelection': Object.freeze(['Delete', 'Backspace', 'X']),
      'model.duplicate': Object.freeze(['Shift+D', 'Mod+D']),
      'model.printFace': Object.freeze(['Shift+Mod+B']),
      'feature.chamfer': Object.freeze(['Ctrl+B', 'C']),
      'feature.move': Object.freeze(['G']),
      'feature.rotate': Object.freeze(['R']),
      'subd.delete': Object.freeze(['Delete', 'Backspace', 'X']),
      'subd.toggleSmooth': Object.freeze(['Tab']),
    }),
  }),
] as const);

const PRESET_BY_ID: ReadonlyMap<KeymapPresetId, KeymapPresetDefinition> = new Map(
  KEYMAP_PRESETS.map(p => [p.id, p]),
);

export const DEFAULT_KEYMAP_PREFERENCES: KeymapPreferences = Object.freeze({
  preset: 'barocss',
  overrides: Object.freeze({}),
});

export function keymapPresetDefinitionOf(id: KeymapPresetId): KeymapPresetDefinition {
  return PRESET_BY_ID.get(id) ?? KEYMAP_PRESETS[0];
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

/** Formats a chord concisely for Kbd pills & tooltips (e.g. `⇧F`, `⌘Z`, `Del`, `F6`). */
export function formatKeyChordLabel(spec: string): string {
  const parsed = parseKeyChord(spec);
  if (!parsed) return spec;
  let prefix = '';
  if (parsed.mod) prefix += '⌘';
  if (parsed.ctrl) prefix += '⌃';
  if (parsed.alt) prefix += '⌥';
  if (parsed.shift) prefix += '⇧';
  if (parsed.meta) prefix += '⌘';
  const keyLabel = SPECIAL_KEY_LABELS[parsed.key] ?? parsed.key;
  return `${prefix}${keyLabel}`;
}

export function matchesKeyChord(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
  spec: string,
): boolean {
  const parsed = parseKeyChord(spec);
  if (!parsed) return false;

  if (parsed.key === '?') {
    return event.key === '?' && !event.ctrlKey && !event.altKey && !event.metaKey;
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
  const preset: KeymapPresetId =
    typeof obj.preset === 'string' && PRESET_BY_ID.has(obj.preset as KeymapPresetId)
      ? (obj.preset as KeymapPresetId)
      : 'barocss';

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

/** Dynamically resolves the shortcut label for a `@barocss/cad-model` modeling command ID. */
export function getModelCommandShortcutLabel(
  modelCommandId: string,
  fallbackShortcut: string | undefined,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): string | undefined {
  const studioId = studioCommandIdForModelCommand(modelCommandId);
  if (!studioId) return fallbackShortcut;
  const label = getShortcutLabel(studioId, prefs);
  return label ?? fallbackShortcut;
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
