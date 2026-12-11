/**
 * Pro-Grade Keymap Export / Import & External App Keymap Converter.
 *
 * Pure TypeScript (zero `node:*` imports, frozen lookup tables) supporting:
 * - BaroCSS native JSON (`schema: "barocss.keymap.v1"`)
 * - Blender keymap exports (`.py` `keyconfig_data` tuples)
 * - FreeCAD config (`user.cfg` XML `<FCParamGroup Name="Shortcut">`)
 * - SolidWorks shortcut exports (`.xml` / `.sldreg`)
 * - VS Code / generic JSON keybinding arrays (`[{ key, command, when? }]`)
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
  sanitizeKeymapPreferences,
  type KeybindingConflict,
  type KeymapPreferences,
  type KeymapPresetId,
} from './keymap';

export const BAROCSS_KEYMAP_EXPORT_SCHEMA = 'barocss.keymap.v1' as const;

export type KeymapImportFormat =
  | 'barocss-json'
  | 'blender-py'
  | 'freecad-cfg'
  | 'solidworks-xml'
  | 'vscode-json'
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
  'blender-py': 'Blender Keymap (.py)',
  'freecad-cfg': 'FreeCAD Config (user.cfg)',
  'solidworks-xml': 'SolidWorks Shortcuts (.xml / .sldreg)',
  'vscode-json': 'VS Code / Generic JSON',
  unknown: 'Unknown Format',
});

const VALID_PRESET_IDS: ReadonlySet<string> = Object.freeze(new Set(KEYMAP_PRESETS.map(p => p.id)));

const BLENDER_KEY_MAP: Readonly<Record<string, string>> = Object.freeze({
  RET: 'Enter',
  NUMPAD_ENTER: 'Enter',
  DEL: 'Delete',
  BACK_SPACE: 'Backspace',
  SPACE: 'Space',
  ESC: 'Escape',
  TAB: 'Tab',
  HOME: 'Home',
  END: 'End',
  PAGE_UP: 'PageUp',
  PAGE_DOWN: 'PageDown',
  UP_ARROW: 'ArrowUp',
  DOWN_ARROW: 'ArrowDown',
  LEFT_ARROW: 'ArrowLeft',
  RIGHT_ARROW: 'ArrowRight',
  ZERO: '0',
  ONE: '1',
  TWO: '2',
  THREE: '3',
  FOUR: '4',
  FIVE: '5',
  SIX: '6',
  SEVEN: '7',
  EIGHT: '8',
  NINE: '9',
  QUESTION_MARK: '?',
});

const BLENDER_COMMAND_MAP: Readonly<Record<string, readonly StudioCommandId[]>> = Object.freeze({
  'mesh.extrude_region_move': Object.freeze(['feature.extrude', 'subd.extrude'] as const),
  'mesh.extrude_region': Object.freeze(['feature.extrude', 'subd.extrude'] as const),
  'mesh.extrude_context': Object.freeze(['feature.extrude', 'subd.extrude'] as const),
  'mesh.bevel': Object.freeze(['feature.chamfer'] as const),
  'object.delete': Object.freeze(['model.deleteSelection'] as const),
  'mesh.delete': Object.freeze(['subd.delete'] as const),
  'view3d.view_selected': Object.freeze(['view.fit'] as const),
  'view3d.view_all': Object.freeze(['view.fit'] as const),
  'transform.translate': Object.freeze(['feature.move'] as const),
  'transform.rotate': Object.freeze(['feature.rotate'] as const),
  'transform.mirror': Object.freeze(['feature.mirror'] as const),
  'object.duplicate_move': Object.freeze(['model.duplicate'] as const),
  'mesh.loopcut_slide': Object.freeze(['subd.insertLoop'] as const),
  'mesh.edge_face_add': Object.freeze(['subd.fill'] as const),
  'mesh.fill': Object.freeze(['subd.fill'] as const),
  'mesh.bridge_edge_loops': Object.freeze(['subd.bridge'] as const),
  'mesh.merge': Object.freeze(['subd.weld'] as const),
  'transform.edge_crease': Object.freeze(['subd.crease'] as const),
  'object.editmode_toggle': Object.freeze(['subd.toggleSmooth'] as const),
  'mesh.loop_multi_select': Object.freeze(['select.edgeLoop'] as const),
  'mesh.select_loop': Object.freeze(['select.edgeLoop'] as const),
  'mesh.select_all': Object.freeze(['select.invert'] as const),
  'wm.search_menu': Object.freeze(['general.openPalette'] as const),
  'screen.repeat_last': Object.freeze(['general.repeatLast'] as const),
  'ed.undo': Object.freeze(['general.undo'] as const),
  'ed.redo': Object.freeze(['general.redo'] as const),
  'wm.save_mainfile': Object.freeze(['general.save'] as const),
});

const FREECAD_COMMAND_MAP: Readonly<Record<string, readonly StudioCommandId[]>> = Object.freeze({
  PartDesign_NewSketch: Object.freeze(['feature.sketch'] as const),
  Sketcher_NewSketch: Object.freeze(['feature.sketch'] as const),
  PartDesign_Pad: Object.freeze(['feature.extrude'] as const),
  PartDesign_Revolution: Object.freeze(['feature.revolve'] as const),
  PartDesign_AdditiveLoft: Object.freeze(['feature.loft'] as const),
  PartDesign_AdditivePipe: Object.freeze(['feature.sweep'] as const),
  PartDesign_Hole: Object.freeze(['feature.hole'] as const),
  PartDesign_Fillet: Object.freeze(['feature.fillet'] as const),
  PartDesign_Chamfer: Object.freeze(['feature.chamfer'] as const),
  PartDesign_Thickness: Object.freeze(['feature.shell'] as const),
  PartDesign_Draft: Object.freeze(['feature.draft'] as const),
  PartDesign_Mirrored: Object.freeze(['feature.mirror'] as const),
  PartDesign_LinearPattern: Object.freeze(['feature.linearPattern'] as const),
  Part_Box: Object.freeze(['feature.box'] as const),
  Part_Cylinder: Object.freeze(['feature.cylinder'] as const),
  Part_Fuse: Object.freeze(['feature.union'] as const),
  Part_Cut: Object.freeze(['feature.difference'] as const),
  Part_Common: Object.freeze(['feature.intersect'] as const),
  Part_Offset: Object.freeze(['feature.offset'] as const),
  Part_SliceApart: Object.freeze(['feature.split'] as const),
  Sketcher_CreateRectangle: Object.freeze(['sketch.tool.rectangle'] as const),
  Sketcher_CreateCircle: Object.freeze(['sketch.tool.circle'] as const),
  Sketcher_CreateLine: Object.freeze(['sketch.tool.line'] as const),
  Sketcher_CreatePolyline: Object.freeze(['sketch.tool.line'] as const),
  Sketcher_CreateArc: Object.freeze(['sketch.tool.arc'] as const),
  Sketcher_CreateEllipseByCenter: Object.freeze(['sketch.tool.ellipse'] as const),
  Sketcher_CreateSlot: Object.freeze(['sketch.tool.slot'] as const),
  Sketcher_CreateBSpline: Object.freeze(['sketch.tool.spline'] as const),
  Sketcher_Trimming: Object.freeze(['sketch.tool.trim'] as const),
  Sketcher_Extend: Object.freeze(['sketch.tool.extend'] as const),
  Sketcher_Split: Object.freeze(['sketch.tool.split'] as const),
  Sketcher_ConstrainDistance: Object.freeze(['sketch.tool.dimension'] as const),
  Sketcher_ToggleConstruction: Object.freeze(['sketch.toggleConstruction'] as const),
  Std_ViewFitAll: Object.freeze(['view.fit'] as const),
  Std_ViewFitSelection: Object.freeze(['view.fit'] as const),
  Std_Delete: Object.freeze(['model.deleteSelection', 'sketch.deleteSelection'] as const),
  Std_DuplicateSelection: Object.freeze(['model.duplicate'] as const),
  Std_MeasureDistance: Object.freeze(['inspect.measure'] as const),
  Std_Undo: Object.freeze(['general.undo'] as const),
  Std_Redo: Object.freeze(['general.redo'] as const),
  Std_Save: Object.freeze(['general.save'] as const),
});

const SOLIDWORKS_COMMAND_MAP: Readonly<Record<string, readonly StudioCommandId[]>> = Object.freeze({
  sketch: Object.freeze(['feature.sketch'] as const),
  insertsketch: Object.freeze(['feature.sketch'] as const),
  extrude: Object.freeze(['feature.extrude'] as const),
  bossextrude: Object.freeze(['feature.extrude'] as const),
  extrudedboss: Object.freeze(['feature.extrude'] as const),
  revolve: Object.freeze(['feature.revolve'] as const),
  loft: Object.freeze(['feature.loft'] as const),
  sweep: Object.freeze(['feature.sweep'] as const),
  hole: Object.freeze(['feature.hole'] as const),
  holewizard: Object.freeze(['feature.hole'] as const),
  fillet: Object.freeze(['feature.fillet'] as const),
  chamfer: Object.freeze(['feature.chamfer'] as const),
  shell: Object.freeze(['feature.shell'] as const),
  draft: Object.freeze(['feature.draft'] as const),
  split: Object.freeze(['feature.split'] as const),
  mirror: Object.freeze(['feature.mirror'] as const),
  linearpattern: Object.freeze(['feature.linearPattern'] as const),
  move: Object.freeze(['feature.move'] as const),
  movecopybody: Object.freeze(['feature.move'] as const),
  rotate: Object.freeze(['feature.rotate'] as const),
  align: Object.freeze(['feature.align'] as const),
  offsetface: Object.freeze(['feature.offset'] as const),
  measure: Object.freeze(['inspect.measure'] as const),
  zoomtofit: Object.freeze(['view.fit'] as const),
  fit: Object.freeze(['view.fit'] as const),
  line: Object.freeze(['sketch.tool.line'] as const),
  rectangle: Object.freeze(['sketch.tool.rectangle'] as const),
  cornerrectangle: Object.freeze(['sketch.tool.rectangle'] as const),
  circle: Object.freeze(['sketch.tool.circle'] as const),
  arc: Object.freeze(['sketch.tool.arc'] as const),
  threepointarc: Object.freeze(['sketch.tool.arc'] as const),
  centerpointarc: Object.freeze(['sketch.tool.centreArc'] as const),
  ellipse: Object.freeze(['sketch.tool.ellipse'] as const),
  slot: Object.freeze(['sketch.tool.slot'] as const),
  spline: Object.freeze(['sketch.tool.spline'] as const),
  trim: Object.freeze(['sketch.tool.trim'] as const),
  trimentities: Object.freeze(['sketch.tool.trim'] as const),
  extend: Object.freeze(['sketch.tool.extend'] as const),
  extendentities: Object.freeze(['sketch.tool.extend'] as const),
  splitentities: Object.freeze(['sketch.tool.split'] as const),
  smartdimension: Object.freeze(['sketch.tool.dimension'] as const),
  dimension: Object.freeze(['sketch.tool.dimension'] as const),
  constructiongeometry: Object.freeze(['sketch.toggleConstruction'] as const),
  select: Object.freeze(['sketch.tool.select'] as const),
  delete: Object.freeze(['model.deleteSelection', 'sketch.deleteSelection'] as const),
  shortcutbar: Object.freeze(['general.openPalette'] as const),
  commandsearch: Object.freeze(['general.openPalette'] as const),
  repeatlastcommand: Object.freeze(['general.repeatLast'] as const),
  undo: Object.freeze(['general.undo'] as const),
  redo: Object.freeze(['general.redo'] as const),
  save: Object.freeze(['general.save'] as const),
});

const GENERIC_ALIAS_MAP: Readonly<Record<string, readonly StudioCommandId[]>> = Object.freeze({
  ...SOLIDWORKS_COMMAND_MAP,
  box: Object.freeze(['feature.box'] as const),
  cylinder: Object.freeze(['feature.cylinder'] as const),
  union: Object.freeze(['feature.union'] as const),
  subtract: Object.freeze(['feature.difference'] as const),
  difference: Object.freeze(['feature.difference'] as const),
  intersect: Object.freeze(['feature.intersect'] as const),
  duplicate: Object.freeze(['model.duplicate'] as const),
  printface: Object.freeze(['model.printFace'] as const),
  palette: Object.freeze(['general.openPalette'] as const),
  help: Object.freeze(['general.openHelp'] as const),
  selectedgeloop: Object.freeze(['select.edgeLoop'] as const),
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
        if (Array.isArray(obj.keybindings)) return 'vscode-json';
      }
      if (Array.isArray(parsed)) return 'vscode-json';
    } catch {
      // Fall through to non-JSON sniffers.
    }
  }

  if (/<FCParamGroup\b/i.test(trimmed) || /<FCText\b/i.test(trimmed) || ext === 'cfg') {
    return 'freecad-cfg';
  }
  if (
    /keyconfig_data\b/.test(trimmed)
    || /\(\s*['"](?:mesh|object|view3d|transform|wm|ed|screen)\./.test(trimmed)
    || ext === 'py'
  ) {
    return 'blender-py';
  }
  if (
    /Windows Registry Editor|Software\\SolidWorks/i.test(trimmed)
    || /<(?:Shortcut|Accelerators|SolidWorks|Command)\b/i.test(trimmed)
    || ext === 'xml'
    || ext === 'sldreg'
  ) {
    return 'solidworks-xml';
  }
  if (ext === 'json') return 'vscode-json';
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

function parseBlenderKeymap(content: string): readonly RawImportedBinding[] {
  const out: RawImportedBinding[] = [];
  // Match standard Blender keyconfig_data items: ("operator.id", {"type": 'E', "value": 'PRESS', ...}, ...)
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

    const mappedKey = BLENDER_KEY_MAP[rawKey] ?? rawKey;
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
      targetIds: BLENDER_COMMAND_MAP[operator] ?? null,
    });
  }
  return out;
}

function parseFreeCadConfig(content: string): readonly RawImportedBinding[] {
  const out: RawImportedBinding[] = [];
  const shortcutBlockMatch = /<FCParamGroup\b[^>]*Name\s*=\s*["']Shortcut["'][^>]*>([\s\S]*?)<\/FCParamGroup>/i.exec(content);
  const scope = shortcutBlockMatch ? shortcutBlockMatch[1] : content;
  const entryRe = /<FCText\b[^>]*Name\s*=\s*["']([^"']+)["'][^>]*>([^<]*)<\/FCText>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(scope)) !== null) {
    const cmdName = match[1].trim();
    const rawChord = match[2].trim();
    if (!rawChord) continue;
    // FreeCAD sometimes uses comma-separated multi-key sequences (e.g. "Z, R") — take single chords only.
    const direct = FREECAD_COMMAND_MAP[cmdName] ?? null;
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

function parseSolidWorksShortcuts(content: string): readonly RawImportedBinding[] {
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
      targetIds: SOLIDWORKS_COMMAND_MAP[norm] ?? null,
    });
  }

  // 2. .sldreg Windows Registry format: "Extrude"="E" or "SmartDimension"="Shift+D"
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
        targetIds: SOLIDWORKS_COMMAND_MAP[norm] ?? null,
      });
    }
  }

  return out;
}

function parseVsCodeJson(parsed: unknown): readonly RawImportedBinding[] {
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
      error: 'Unrecognized keymap file format. Supported: BaroCSS JSON, Blender (.py), FreeCAD (user.cfg), SolidWorks (.xml / .sldreg), and VS Code JSON.',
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
      if (typeof parsed.preset === 'string' && VALID_PRESET_IDS.has(parsed.preset)) {
        detectedPreset = parsed.preset as KeymapPresetId;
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
  } else if (detectedFormat === 'blender-py') {
    rawBindings = [...parseBlenderKeymap(content)];
  } else if (detectedFormat === 'freecad-cfg') {
    rawBindings = [...parseFreeCadConfig(content)];
  } else if (detectedFormat === 'solidworks-xml') {
    rawBindings = [...parseSolidWorksShortcuts(content)];
  } else if (detectedFormat === 'vscode-json') {
    try {
      rawBindings = [...parseVsCodeJson(JSON.parse(content))];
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
