export type BarocadSyntaxTokenKind =
  | 'plain'
  | 'comment'
  | 'declaration'
  | 'geometry'
  | 'keyword'
  | 'attr'
  | 'string'
  | 'number'
  | 'punctuation';

export interface BarocadSyntaxToken {
  readonly kind: BarocadSyntaxTokenKind;
  readonly text: string;
  readonly hexColor?: string;
}

/** Accessible dark-mode Tailwind token classes (zero `*-accent` usage). */
export const BAROCAD_TOKEN_CLASS: Readonly<Record<BarocadSyntaxTokenKind, string>> = {
  plain: 'text-[#e2e8f0]',
  comment: 'text-slate-500 italic',
  declaration: 'text-purple-300 font-medium',
  geometry: 'text-emerald-300',
  keyword: 'text-indigo-300',
  attr: 'text-sky-300',
  string: 'text-amber-300',
  number: 'text-orange-300',
  punctuation: 'text-slate-400',
};

const DECLARATION_KEYWORDS = new Set([
  'param',
  'let',
  'fn',
  'material',
  'render',
  'part',
  'subassembly',
  'place',
  'repeat',
  'mate',
  'study',
  'check',
  'delete',
]);

const GEOMETRY_KEYWORDS = new Set([
  'sketch',
  'rect',
  'circle',
  'slot',
  'ellipse',
  'polygon',
  'spline',
  'path',
  'extrude',
  'revolve',
  'loft',
  'sweep',
  'box',
  'cylinder',
  'sphere',
  'cone',
  'torus',
  'dome',
  'strut',
  'pipe',
  'flex_pipe',
  'bellows',
  'hollow_fill',
  'helix',
  'gear',
  'bevel_gear',
  'worm',
  'worm_wheel',
  'rack',
  'shaft',
  'bearing',
  'bolt',
  'nut',
  'cam',
  'surface_extrude',
  'surface_revolve',
  'surface_loft',
  'surface_sweep',
  'surface_patch',
  'thicken',
  'cap',
  'subd_box',
  'frame',
  'gusset',
  'end_cap',
  'sheet',
  'sheet_convert',
  'flange',
  'hem',
  'louver',
  'corner_relief',
  'rib',
  'boss',
  'snap_fit',
  'lip_groove',
  'vent',
  'fillet',
  'chamfer',
  'shell',
  'draft',
  'hole',
  'thread',
  'emboss',
  'engrave',
  'scale_ticks',
  'mirror',
  'pattern',
  'union',
  'subtract',
  'intersect',
  'transform',
  // Wave 6B: drivetrain & springs
  'sprocket',
  'pulley',
  'belt',
  'coupling',
  'keyway',
  'spring',
  // Wave 6C: linkages, sealing & direct edits
  'clevis_fork',
  'rod_end',
  'bellcrank',
  'turnbuckle',
  'oring_gland',
  'split',
  'offset_face',
  'delete_face',
  // Wave 6D/6E: frame accessories, welds & Class-A surfaces
  'frame_base_plate',
  'frame_corner_bracket',
  'weld_bead',
  'sew',
  'offset_surface',
  'trim_surface',
  'blend_surface',
  'network_surface',
  'split_face',
  'paint_face',
  // Wave 7A: Class-A surface & direct forming
  'ruled_surface',
  'extend_surface',
  'replace_face',
  'untrim_surface',
  'unstitch_surface',
  'reverse_surface',
  'boundary_fill',
  'face_dome',
  'face_fillet',
  'full_round',
  'transform_face',
  'thin_extrude',
  'rail_revolve',
  'cylindrical_wrap',
  // Wave 7B: mechanical, robotics & power transmission hardware
  'internal_gear',
  'ratchet_wheel',
  'geneva_wheel',
  'pillow_block',
  'shaft_collar',
  'retaining_ring',
  'oring',
  'pin',
  'eye_bolt',
  'wing_nut',
  't_slot_nut',
  'handwheel',
  'lobed_knob',
  'pipe_flange',
  // Wave 7C: enclosures, joinery, sheet metal, T-slot & frames
  'cable_grommet',
  'connector_body',
  'connector_opening',
  'panel_cutout',
  'keyhole_slot',
  'captive_nut_slot',
  'tslot',
  'dogbone',
  'finger_joint',
  'tab_and_slot',
  'living_hinge',
  'crush_rib',
  'sheet_jog',
  'sheet_dimple',
  'sheet_bead',
  'sheet_gusset',
  'sheet_extruded_hole',
  'sheet_knockout',
  'sheet_lance_tab',
  'sheet_bridge_lance',
  'sheet_perforate',
  'sheet_lofted_flange',
  'sheet_path_flange',
  'frame_clamp',
  'frame_lug',
  'frame_splice',
  // Wave 7D: feature patterns, construction planes & surface detail
  'curve_body_pattern',
  'linear_feature_pattern',
  'circular_feature_pattern',
  'fill_feature_pattern',
  'curve_feature_pattern',
  'offset_plane',
  'plane_along_path',
  'plane_at_angle',
  'three_point_plane',
  'tangent_plane',
  'face_knurl',
  'face_thread',
  'surface_emboss',
]);

const OTHER_KEYWORDS = new Set([
  'from',
  'to',
  'as',
  'on',
  'across',
  'look',
  'exposure',
  'rim',
  'roughness',
  'camera',
  'section',
  'turntable',
  'output',
  'fix',
  'load',
  'linear',
  'circular',
  'true',
  'false',
  'PI',
  'sin',
  'cos',
  'tan',
  'sqrt',
  'abs',
  'min',
  'max',
  'floor',
  'ceil',
  'round',
]);

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const NUMBER_RE = /^\d+(?:\.\d+)?(?:mm|cm|in|deg|rad|m)?(?![A-Za-z0-9_])/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*/;
const WHITESPACE_RE = /^\s+/;
const ERROR_LINE_RE = /(?:^|[^\dA-Za-z_])(?:line\s+|줄\s*)(\d+)\b/gi;

function isPunctuationStart(ch: string): boolean {
  return (
    ch === '['
    || ch === ']'
    || ch === '('
    || ch === ')'
    || ch === ','
    || ch === ':'
    || ch === '='
    || ch === '+'
    || ch === '-'
    || ch === '*'
    || ch === '/'
    || ch === '<'
    || ch === '>'
    || ch === '!'
    || ch === '.'
  );
}

/**
 * Tokenizes a single `.barocad` source line while strictly preserving exact input text
 * (`tokens.map(t => t.text).join('') === line`) for pixel-exact overlay caret alignment.
 */
export function tokenizeBarocadLine(line: string): readonly BarocadSyntaxToken[] {
  if (!line) return [];
  const tokens: BarocadSyntaxToken[] = [];
  let i = 0;

  while (i < line.length) {
    const rest = line.slice(i);
    const ch = line[i]!;

    // 1. Whitespace (preserve verbatim)
    const wsMatch = WHITESPACE_RE.exec(rest);
    if (wsMatch) {
      tokens.push({ kind: 'plain', text: wsMatch[0] });
      i += wsMatch[0].length;
      continue;
    }

    // 2. Line comment outside quotes
    if (ch === '#') {
      tokens.push({ kind: 'comment', text: rest });
      break;
    }

    // 3. String literal ("..." or '...') with optional #RRGGBB hexColor metadata
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < line.length) {
        const c = line[j]!;
        if (c === '\\' && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (c === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      const raw = line.slice(i, j);
      const inner = raw.length >= 2 && raw.endsWith(quote) ? raw.slice(1, -1) : raw.slice(1);
      tokens.push(
        HEX_COLOR_RE.test(inner)
          ? { kind: 'string', text: raw, hexColor: inner }
          : { kind: 'string', text: raw },
      );
      i = j;
      continue;
    }

    // 4. Number literal with optional unit suffix (stops cleanly before `..` range operator)
    const numMatch = NUMBER_RE.exec(rest);
    if (numMatch) {
      tokens.push({ kind: 'number', text: numMatch[0] });
      i += numMatch[0].length;
      continue;
    }

    // 5. Identifier: attribute (`name=`), declaration, geometry, keyword, or plain identifier
    const identMatch = IDENT_RE.exec(rest);
    if (identMatch) {
      const word = identMatch[0];
      const afterIdx = i + word.length;
      const isAttr = line[afterIdx] === '=' && line[afterIdx + 1] !== '=';
      let kind: BarocadSyntaxTokenKind = 'plain';
      if (isAttr) {
        kind = 'attr';
      } else if (DECLARATION_KEYWORDS.has(word)) {
        kind = 'declaration';
      } else if (GEOMETRY_KEYWORDS.has(word)) {
        kind = 'geometry';
      } else if (OTHER_KEYWORDS.has(word)) {
        kind = 'keyword';
      }
      tokens.push({ kind, text: word });
      i = afterIdx;
      continue;
    }

    // 6. Multi-char & single-char punctuation / operators
    if (
      rest.startsWith('..')
      || rest.startsWith('==')
      || rest.startsWith('!=')
      || rest.startsWith('<=')
      || rest.startsWith('>=')
    ) {
      tokens.push({ kind: 'punctuation', text: rest.slice(0, 2) });
      i += 2;
      continue;
    }
    if (isPunctuationStart(ch)) {
      tokens.push({ kind: 'punctuation', text: ch });
      i += 1;
      continue;
    }

    // 7. Fallback single character (unicode text, unknown symbol, etc.)
    tokens.push({ kind: 'plain', text: ch });
    i += 1;
  }

  return tokens;
}

/** Extracts 1-based line numbers referenced by `.barocad` compiler/kernel diagnostics. */
export function extractBarocadErrorLines(errors: readonly string[]): ReadonlySet<number> {
  const lines = new Set<number>();
  for (const error of errors) {
    if (!error) continue;
    ERROR_LINE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ERROR_LINE_RE.exec(error)) !== null) {
      const parsed = Number.parseInt(match[1] ?? '', 10);
      if (Number.isInteger(parsed) && parsed >= 1) {
        lines.add(parsed);
      }
    }
  }
  return lines;
}
