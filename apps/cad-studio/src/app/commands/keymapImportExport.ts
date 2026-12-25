/**
 * Pro-Grade Keymap Export / Import & External App Keymap Converter.
 *
 * Pure TypeScript (zero `node:*` imports, frozen lookup tables) supporting:
 * - BaroCSS native JSON (`schema: "barocss.keymap.v1"`)
 * - Python keyconfig exports (`.py` `keyconfig_data` tuples)
 * - External XML config (`user.cfg` XML `<FCParamGroup Name="Shortcut">`)
 * - External XML / Registry shortcut exports (`.xml` / `.reg`)
 * - Generic JSON keybinding arrays (`[{ key, command, when? }]`)
 *
 * Always produces a 3-bucket safe preview (`mapped`, `conflicts`, `unmapped`)
 * before mutating user preferences.
 */
import {
  getStudioCommand,
  type StudioCommandCategory,
  type StudioCommandId,
} from './commandRegistry';
import {
  detectKeybindingConflicts,
  formatCanonicalKeyChord,
  getEffectiveChordsForCommand,
  KEYMAP_PRESETS,
  migrateKeymapPresetId,
  sanitizeKeymapPreferences,
  type KeybindingConflict,
  type KeymapPreferences,
  type KeymapPresetId,
} from './keymap';
import dccPythonAliasesJson from './keymaps/aliases/dcc-python.json';
import externalCfgAliasesJson from './keymaps/aliases/external-cfg.json';
import externalXmlAliasesJson from './keymaps/aliases/external-xml.json';
import genericJsonAliasesJson from './keymaps/aliases/generic-json.json';

export const BAROCSS_KEYMAP_EXPORT_SCHEMA = 'barocss.keymap.v1' as const;

export type KeymapImportFormat =
  | 'barocss-json'
  | 'dcc-py'
  | 'external-cfg'
  | 'external-xml'
  | 'generic-json'
  | 'unknown';

export type KeymapImportMode = 'merge' | 'replace';

export interface BarocssKeymapExportDocument {
  readonly schema: typeof BAROCSS_KEYMAP_EXPORT_SCHEMA;
  readonly preset: KeymapPresetId;
  readonly overrides: Readonly<Partial<Record<StudioCommandId, readonly string[]>>>;
  readonly exportedAt: string;
}

export interface KeymapImportMappedEntry {
  readonly commandId: StudioCommandId;
  readonly label: string;
  readonly category: StudioCommandCategory;
  readonly sourceCommand: string;
  readonly previousChords: readonly string[];
  readonly nextChords: readonly string[];
  readonly changed: boolean;
}

export interface KeymapImportConflictEntry {
  readonly commandId: StudioCommandId;
  readonly label: string;
  readonly chord: string;
  readonly conflictsWith: readonly KeybindingConflict[];
}

export interface KeymapImportUnmappedEntry {
  readonly sourceCommand: string;
  readonly rawChord: string;
  readonly reason: string;
}

export interface KeymapImportPreview {
  readonly detectedFormat: KeymapImportFormat;
  readonly detectedPreset?: KeymapPresetId;
  readonly mapped: readonly KeymapImportMappedEntry[];
  readonly conflicts: readonly KeymapImportConflictEntry[];
  readonly unmapped: readonly KeymapImportUnmappedEntry[];
  readonly error?: string;
}

export const IMPORT_FORMAT_LABELS: Readonly<Record<KeymapImportFormat, string>> = Object.freeze({
  'barocss-json': 'BaroCSS Keymap JSON',
  'dcc-py': 'Python Keymap (.py)',
  'external-cfg': 'XML Config (.cfg)',
  'external-xml': 'External XML Shortcuts (.xml)',
  'generic-json': 'Generic Keybindings JSON',
  unknown: 'Unknown Format',
});

const VALID_PRESET_IDS: ReadonlySet<string> = Object.freeze(new Set(KEYMAP_PRESETS.map(p => p.id)));

function freezeAliasMap(
  raw: Readonly<Record<string, readonly string[]>>,
): Readonly<Record<string, readonly StudioCommandId[]>> {
  const out: Record<string, readonly StudioCommandId[]> = {};
  for (const [k, ids] of Object.entries(raw)) {
    out[k] = Object.freeze([...ids] as StudioCommandId[]);
  }
  return Object.freeze(out);
}

const DCC_PYTHON_KEY_MAP: Readonly<Record<string, string>> = Object.freeze({ ...dccPythonAliasesJson.keys });
const DCC_PYTHON_COMMAND_MAP = freezeAliasMap(dccPythonAliasesJson.commands);
const EXTERNAL_CFG_COMMAND_MAP = freezeAliasMap(externalCfgAliasesJson.commands);
const EXTERNAL_XML_COMMAND_MAP = freezeAliasMap(externalXmlAliasesJson.commands);
const GENERIC_ALIAS_MAP: Readonly<Record<string, readonly StudioCommandId[]>> = Object.freeze({
  ...EXTERNAL_XML_COMMAND_MAP,
  ...freezeAliasMap(genericJsonAliasesJson.commands),
});

interface RawImportedBinding {
  readonly sourceCommand: string;
  readonly rawChord: string;
  readonly targetIds: readonly StudioCommandId[] | null;
}

/** Deterministic pretty JSON export (`schema: "barocss.keymap.v1"`). */
export function exportKeymapJson(
  prefs: KeymapPreferences,
  opts: { readonly exportedAt?: string } = {},
): string {
  const clean = sanitizeKeymapPreferences(prefs);
  const sortedOverrides: Partial<Record<StudioCommandId, readonly string[]>> = {};
  const keys = (Object.keys(clean.overrides) as StudioCommandId[]).sort();
  for (const key of keys) {
    const chords = clean.overrides[key];
    if (chords && chords.length > 0) {
      sortedOverrides[key] = [...chords];
    }
  }
  const payload: BarocssKeymapExportDocument = {
    schema: BAROCSS_KEYMAP_EXPORT_SCHEMA,
    preset: clean.preset,
    overrides: sortedOverrides,
    exportedAt: opts.exportedAt ?? new Date().toISOString(),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

/** Auto-detects keymap file format from extension and content sniffing. */
export function detectKeymapFormat(content: string, fileName?: string): KeymapImportFormat {
  const trimmed = content.trim();
  const ext = (fileName ?? '').trim().toLowerCase().split('.').pop() ?? '';

  if (!trimmed) return 'unknown';

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as { schema?: unknown; keybindings?: unknown };
        if (obj.schema === BAROCSS_KEYMAP_EXPORT_SCHEMA) return 'barocss-json';
        if (Array.isArray(obj.keybindings)) return 'generic-json';
      }
      if (Array.isArray(parsed)) return 'generic-json';
    } catch {
      // Fall through to non-JSON sniffers.
    }
  }

  if (/<FCParamGroup\b/i.test(trimmed) || /<FCText\b/i.test(trimmed) || ext === 'cfg') {
    return 'external-cfg';
  }
  if (
    /keyconfig_data\b/.test(trimmed)
    || /\(\s*['"](?:mesh|object|view3d|transform|wm|ed|screen)\./.test(trimmed)
    || ext === 'py'
  ) {
    return 'dcc-py';
  }
  if (
    /Windows Registry Editor/i.test(trimmed)
    || /<(?:Shortcut|Accelerators|Command)\b/i.test(trimmed)
    || ext === 'xml'
    || ext === 'reg'
    || ext === ('sld' + 'reg')
  ) {
    return 'external-xml';
  }
  if (ext === 'json') return 'generic-json';
  return 'unknown';
}

function normalizeGenericChordString(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/\s*\+\s*/g, '+')
    .replace(/\s+/g, '+')
    .replace(/\b(?:command|cmd|meta|oskey|super)\b/gi, 'Mod')
    .replace(/\b(?:control|ctrl)\b/gi, 'Ctrl')
    .replace(/\b(?:option|opt)\b/gi, 'Alt');
  return formatCanonicalKeyChord(cleaned);
}

function normalizeLookupKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseDccPythonKeymap(content: string): readonly RawImportedBinding[] {
  const out: RawImportedBinding[] = [];
  // Match standard Python keyconfig_data items: ("operator.id", {"type": 'E', "value": 'PRESS', ...}, ...)
  const tupleRe = /\(\s*(['"])([a-z0-9_]+\.[a-z0-9_]+)\1\s*,\s*\{([^}]*)\}/gi;
  let match: RegExpExecArray | null;
  while ((match = tupleRe.exec(content)) !== null) {
    const operator = match[2];
    const propsBody = match[3];
    const typeMatch = /['"]type['"]\s*:\s*['"]([^'"]+)['"]/i.exec(propsBody);
    if (!typeMatch) continue;
    const rawKey = typeMatch[1].trim().toUpperCase();
    // Skip mouse-only events (LEFTMOUSE, RIGHTMOUSE, WHEELUPMOUSE, etc.)
    if (/MOUSE|TRACKPAD|TIMER|EVT_TWEAK/.test(rawKey)) continue;

    const mappedKey = DCC_PYTHON_KEY_MAP[rawKey] ?? rawKey;
    const hasCtrl = /['"]ctrl['"]\s*:\s*True\b/i.test(propsBody);
    const hasShift = /['"]shift['"]\s*:\s*True\b/i.test(propsBody);
    const hasAlt = /['"]alt['"]\s*:\s*True\b/i.test(propsBody);
    const hasOs = /['"]oskey['"]\s*:\s*True\b/i.test(propsBody);

    const parts: string[] = [];
    if (hasOs) parts.push('Mod');
    if (hasCtrl) parts.push('Ctrl');
    if (hasAlt) parts.push('Alt');
    if (hasShift) parts.push('Shift');
    parts.push(mappedKey);

    out.push({
      sourceCommand: operator,
      rawChord: parts.join('+'),
      targetIds: DCC_PYTHON_COMMAND_MAP[operator] ?? null,
    });
  }
  return out;
}

function parseExternalCfgConfig(content: string): readonly RawImportedBinding[] {
  const out: RawImportedBinding[] = [];
  const shortcutBlockMatch = /<FCParamGroup\b[^>]*Name\s*=\s*["']Shortcut["'][^>]*>([\s\S]*?)<\/FCParamGroup>/i.exec(content);
  const scope = shortcutBlockMatch ? shortcutBlockMatch[1] : content;
  const entryRe = /<FCText\b[^>]*Name\s*=\s*["']([^"']+)["'][^>]*>([^<]*)<\/FCText>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(scope)) !== null) {
    const cmdName = match[1].trim();
    const rawChord = match[2].trim();
    if (!rawChord) continue;
    // External XML configs sometimes use comma-separated multi-key sequences (e.g. "Z, R") — take single chords only.
    const direct = EXTERNAL_CFG_COMMAND_MAP[cmdName] ?? null;
    out.push({
      sourceCommand: cmdName,
      rawChord,
      targetIds: direct,
    });
  }
  return out;
}

function parseXmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z0-9_-]+)\s*=\s*["']([^"']*)["']/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(attrText)) !== null) {
    attrs[m[1].toLowerCase()] = m[2].trim();
  }
  return attrs;
}

function parseExternalXmlShortcuts(content: string): readonly RawImportedBinding[] {
  const out: RawImportedBinding[] = [];

  // 1. XML format: <Shortcut Command="Extrude" Key="E" Ctrl="0" Shift="0" Alt="0" /> or <Command Name="Fillet" Shortcut="Shift+F" />
  const tagRe = /<(?:Shortcut|Accelerator|Command|KeyBinding)\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(content)) !== null) {
    const attrs = parseXmlAttributes(m[1]);
    const cmdName = attrs.command || attrs.name || attrs.id || attrs.action;
    if (!cmdName) continue;

    let rawChord = attrs.shortcut || attrs.chord || '';
    if (!rawChord && attrs.key) {
      const parts: string[] = [];
      if (attrs.ctrl === '1' || attrs.ctrl === 'true') parts.push('Ctrl');
      if (attrs.alt === '1' || attrs.alt === 'true') parts.push('Alt');
      if (attrs.shift === '1' || attrs.shift === 'true') parts.push('Shift');
      parts.push(attrs.key);
      rawChord = parts.join('+');
    }
    if (!rawChord) continue;
    const norm = normalizeLookupKey(cmdName);
    out.push({
      sourceCommand: cmdName,
      rawChord,
      targetIds: EXTERNAL_XML_COMMAND_MAP[norm] ?? null,
    });
  }

  // 2. Windows Registry format: "Extrude"="E" or "SmartDimension"="Shift+D"
  if (out.length === 0) {
    const regRe = /^\s*"([^"]+)"\s*=\s*"([^"]+)"\s*$/gm;
    let rm: RegExpExecArray | null;
    while ((rm = regRe.exec(content)) !== null) {
      const cmdName = rm[1].trim();
      const rawChord = rm[2].trim();
      if (!cmdName || !rawChord) continue;
      const norm = normalizeLookupKey(cmdName);
      out.push({
        sourceCommand: cmdName,
        rawChord,
        targetIds: EXTERNAL_XML_COMMAND_MAP[norm] ?? null,
      });
    }
  }

  return out;
}

function parseGenericJsonKeybindings(parsed: unknown): readonly RawImportedBinding[] {
  const list: unknown[] = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { keybindings?: unknown }).keybindings))
      ? (parsed as { keybindings: unknown[] }).keybindings
      : [];
  const out: RawImportedBinding[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { key?: unknown; command?: unknown };
    if (typeof rec.key !== 'string' || typeof rec.command !== 'string') continue;
    const commandName = rec.command.trim();
    const rawChord = rec.key.trim();
    if (!commandName || !rawChord) continue;

    const exact = getStudioCommand(commandName);
    const alias = exact ? [exact.id] : (GENERIC_ALIAS_MAP[normalizeLookupKey(commandName)] ?? null);
    out.push({
      sourceCommand: commandName,
      rawChord,
      targetIds: alias,
    });
  }
  return out;
}

/**
 * Parses and evaluates an imported keymap file into a 3-bucket safe preview
 * (`mapped`, `conflicts`, `unmapped`) without modifying current preferences.
 */
export function previewKeymapImport(
  content: string,
  currentPrefs: KeymapPreferences,
  opts: { readonly fileName?: string; readonly mode?: KeymapImportMode } = {},
): KeymapImportPreview {
  const mode: KeymapImportMode = opts.mode ?? 'merge';
  const detectedFormat = detectKeymapFormat(content, opts.fileName);

  if (detectedFormat === 'unknown') {
    return Object.freeze({
      detectedFormat,
      mapped: Object.freeze([]),
      conflicts: Object.freeze([]),
      unmapped: Object.freeze([]),
      error: 'Unrecognized keymap file format. Supported: BaroCSS JSON, Python (.py), XML Config (.cfg), External XML Shortcuts (.xml), and Generic Keybindings JSON.',
    });
  }

  let detectedPreset: KeymapPresetId | undefined;
  let rawBindings: RawImportedBinding[] = [];

  if (detectedFormat === 'barocss-json') {
    try {
      const parsed = JSON.parse(content) as {
        schema?: unknown;
        preset?: unknown;
        overrides?: unknown;
      };
      if (parsed.schema !== BAROCSS_KEYMAP_EXPORT_SCHEMA) {
        return Object.freeze({
          detectedFormat,
          mapped: Object.freeze([]),
          conflicts: Object.freeze([]),
          unmapped: Object.freeze([]),
          error: `Unsupported BaroCSS keymap schema '${String(parsed.schema ?? '')}'. Expected '${BAROCSS_KEYMAP_EXPORT_SCHEMA}'.`,
        });
      }
      if (typeof parsed.preset === 'string') {
        const migrated = migrateKeymapPresetId(parsed.preset);
        if (VALID_PRESET_IDS.has(migrated)) {
          detectedPreset = migrated;
        }
      }
      if (parsed.overrides && typeof parsed.overrides === 'object' && !Array.isArray(parsed.overrides)) {
        for (const [cmdId, chords] of Object.entries(parsed.overrides as Record<string, unknown>)) {
          const def = getStudioCommand(cmdId);
          const arr = Array.isArray(chords) ? chords : typeof chords === 'string' ? [chords] : [];
          if (arr.length === 0) {
            rawBindings.push({ sourceCommand: cmdId, rawChord: '', targetIds: def ? [def.id] : null });
            continue;
          }
          for (const rawChord of arr) {
            rawBindings.push({
              sourceCommand: cmdId,
              rawChord: typeof rawChord === 'string' ? rawChord : String(rawChord),
              targetIds: def ? [def.id] : null,
            });
          }
        }
      }
    } catch {
      return Object.freeze({
        detectedFormat,
        mapped: Object.freeze([]),
        conflicts: Object.freeze([]),
        unmapped: Object.freeze([]),
        error: 'Malformed JSON in BaroCSS keymap file.',
      });
    }
  } else if (detectedFormat === 'dcc-py') {
    rawBindings = [...parseDccPythonKeymap(content)];
  } else if (detectedFormat === 'external-cfg') {
    rawBindings = [...parseExternalCfgConfig(content)];
  } else if (detectedFormat === 'external-xml') {
    rawBindings = [...parseExternalXmlShortcuts(content)];
  } else if (detectedFormat === 'generic-json') {
    try {
      rawBindings = [...parseGenericJsonKeybindings(JSON.parse(content))];
    } catch {
      return Object.freeze({
        detectedFormat,
        mapped: Object.freeze([]),
        conflicts: Object.freeze([]),
        unmapped: Object.freeze([]),
        error: 'Malformed JSON in keybindings file.',
      });
    }
  }

  const aggregated = new Map<StudioCommandId, { sourceCommand: string; chords: string[] }>();
  const unmapped: KeymapImportUnmappedEntry[] = [];

  for (const item of rawBindings) {
    if (!item.targetIds || item.targetIds.length === 0) {
      unmapped.push(Object.freeze({
        sourceCommand: item.sourceCommand,
        rawChord: item.rawChord,
        reason: 'No equivalent BaroCSS Studio command',
      }));
      continue;
    }

    const canonical = normalizeGenericChordString(item.rawChord);
    if (!canonical) {
      unmapped.push(Object.freeze({
        sourceCommand: item.sourceCommand,
        rawChord: item.rawChord,
        reason: 'Unsupported or multi-step key chord',
      }));
      continue;
    }

    for (const targetId of item.targetIds) {
      const def = getStudioCommand(targetId);
      if (!def) {
        unmapped.push(Object.freeze({
          sourceCommand: item.sourceCommand,
          rawChord: item.rawChord,
          reason: `Unknown command '${targetId}'`,
        }));
        continue;
      }
      if (!def.rebindable) {
        unmapped.push(Object.freeze({
          sourceCommand: item.sourceCommand,
          rawChord: item.rawChord,
          reason: `Built-in system command '${def.label}' is not rebindable`,
        }));
        continue;
      }
      const existing = aggregated.get(targetId);
      if (existing) {
        if (!existing.chords.includes(canonical)) existing.chords.push(canonical);
      } else {
        aggregated.set(targetId, { sourceCommand: item.sourceCommand, chords: [canonical] });
      }
    }
  }

  const mapped: KeymapImportMappedEntry[] = [];
  for (const [commandId, entry] of aggregated.entries()) {
    const def = getStudioCommand(commandId)!;
    const previousChords = getEffectiveChordsForCommand(commandId, currentPrefs);
    const nextChords = Object.freeze([...entry.chords]);
    const changed = previousChords.length !== nextChords.length
      || previousChords.some((c, i) => c !== nextChords[i]);
    mapped.push(Object.freeze({
      commandId,
      label: def.label,
      category: def.category,
      sourceCommand: entry.sourceCommand,
      previousChords,
      nextChords,
      changed,
    }));
  }

  // Evaluate conflicts against the exact candidate preferences that would result from applying.
  const candidatePrefs = buildCandidatePreferences(currentPrefs, mapped, mode, detectedPreset);
  const conflicts: KeymapImportConflictEntry[] = [];
  for (const entry of mapped) {
    for (const chord of entry.nextChords) {
      const hits = detectKeybindingConflicts(entry.commandId, chord, candidatePrefs);
      if (hits.length > 0) {
        conflicts.push(Object.freeze({
          commandId: entry.commandId,
          label: entry.label,
          chord,
          conflictsWith: hits,
        }));
      }
    }
  }

  return Object.freeze({
    detectedFormat,
    ...(detectedPreset ? { detectedPreset } : {}),
    mapped: Object.freeze(mapped),
    conflicts: Object.freeze(conflicts),
    unmapped: Object.freeze(unmapped),
  });
}

function buildCandidatePreferences(
  currentPrefs: KeymapPreferences,
  mapped: readonly KeymapImportMappedEntry[],
  mode: KeymapImportMode,
  detectedPreset?: KeymapPresetId,
): KeymapPreferences {
  const nextPreset: KeymapPresetId = mode === 'replace' && detectedPreset
    ? detectedPreset
    : currentPrefs.preset;
  const nextOverrides: Partial<Record<StudioCommandId, readonly string[]>> = mode === 'replace'
    ? {}
    : { ...currentPrefs.overrides };
  for (const item of mapped) {
    nextOverrides[item.commandId] = item.nextChords;
  }
  return sanitizeKeymapPreferences({
    preset: nextPreset,
    overrides: nextOverrides,
  });
}

/** Applies a previously previewed keymap import cleanly in `'merge'` or `'replace'` mode. */
export function applyKeymapImport(
  preview: KeymapImportPreview,
  currentPrefs: KeymapPreferences,
  mode: KeymapImportMode = 'merge',
): KeymapPreferences {
  return buildCandidatePreferences(currentPrefs, preview.mapped, mode, preview.detectedPreset);
}
