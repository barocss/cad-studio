import type { SketchTool } from '@barocss/cad-model/sketch';
import type { StudioCommandId } from './commands/commandRegistry';
import { getShortcutLabel, type KeymapPreferences } from './commands/keymap';

export type SKeyContextMode =
  | 'sketch'
  | 'face'
  | 'edge'
  | 'body'
  | 'assembly'
  | 'empty';

export const SKEY_STUDIO_SPECIAL_COMMAND_IDS = Object.freeze([
  'finish-sketch',
  'sketch-offset',
  'sketch-mirror',
  'isolate',
  'section',
  'mate',
  'explode',
  'interference',
] as const);

export type SKeySpecialCommandId = (typeof SKEY_STUDIO_SPECIAL_COMMAND_IDS)[number];

export interface SKeyActionItem {
  id: string;
  label: string;
  commandId?: string;
  sketchTool?: SketchTool;
  studioCommandId?: StudioCommandId;
  shortcut?: string;
  group: 'create' | 'modify' | 'sketch' | 'assembly' | 'inspect';
  keywords: readonly string[];
}

export interface SKeySelectionSummary {
  sketching: boolean;
  faceCount: number;
  edgeCount: number;
  bodyCount: number;
  instanceCount: number;
}

export const SKEY_CONTEXT_LABELS: Record<SKeyContextMode, string> = {
  sketch: '2D Sketch',
  face: 'Face',
  edge: 'Edge',
  body: 'Solid Body',
  assembly: 'Assembly',
  empty: 'Model',
};

export const SKEY_CONTEXT_PALETTES: Record<SKeyContextMode, readonly SKeyActionItem[]> = {
  sketch: [
    { id: 'sk-line', label: 'Line / Polygon', sketchTool: 'polygon', studioCommandId: 'sketch.tool.line', shortcut: 'L', group: 'sketch', keywords: ['segment', 'polyline', 'polygon', 'draw', '다각형'] },
    { id: 'sk-rect', label: 'Rectangle', sketchTool: 'rectangle', studioCommandId: 'sketch.tool.rectangle', shortcut: 'R', group: 'sketch', keywords: ['box', 'square', 'profile'] },
    { id: 'sk-circle', label: 'Circle', sketchTool: 'circle', studioCommandId: 'sketch.tool.circle', shortcut: 'C', group: 'sketch', keywords: ['round', 'diameter', 'arc'] },
    { id: 'sk-arc', label: 'Arc', sketchTool: 'arc', studioCommandId: 'sketch.tool.arc', shortcut: 'A', group: 'sketch', keywords: ['curve', 'radius', 'tangent'] },
    { id: 'sk-dim', label: 'Smart Dimension', sketchTool: 'dimension', studioCommandId: 'sketch.tool.dimension', shortcut: 'D', group: 'sketch', keywords: ['constrain', 'length', 'distance', 'size'] },
    { id: 'sk-offset', label: 'Offset Entities', commandId: 'sketch-offset', shortcut: 'O', group: 'sketch', keywords: ['wall', 'parallel', 'shell'] },
    { id: 'sk-trim', label: 'Trim', sketchTool: 'trim', studioCommandId: 'sketch.tool.trim', shortcut: 'T', group: 'sketch', keywords: ['cut', 'split', 'remove'] },
    { id: 'sk-mirror', label: 'Mirror Entities', commandId: 'sketch-mirror', shortcut: 'M', group: 'sketch', keywords: ['symmetry', 'flip'] },
    { id: 'sk-finish', label: 'Finish Sketch', commandId: 'finish-sketch', studioCommandId: 'sketch.finish', shortcut: 'Mod+Enter', group: 'sketch', keywords: ['done', 'exit', 'complete'] },
  ],
  face: [
    { id: 'face-sketch', label: 'Sketch on Face', commandId: 'sketch', studioCommandId: 'feature.sketch', shortcut: 'S', group: 'create', keywords: ['2d', 'draw', 'plane'] },
    { id: 'face-extrude', label: 'Extrude', commandId: 'extrude', studioCommandId: 'feature.extrude', shortcut: 'E', group: 'create', keywords: ['boss', 'cut', 'push', 'pull'] },
    { id: 'face-shell', label: 'Shell', commandId: 'shell', studioCommandId: 'feature.shell', group: 'modify', keywords: ['hollow', 'thin', 'wall'] },
    { id: 'face-hole', label: 'Hole', commandId: 'hole', studioCommandId: 'feature.hole', shortcut: 'H', group: 'create', keywords: ['drill', 'counterbore', 'tap'] },
    { id: 'face-offset', label: 'Offset Face', commandId: 'offset-face', studioCommandId: 'feature.offset', group: 'modify', keywords: ['push', 'pull', 'move'] },
    { id: 'face-draft', label: 'Draft', commandId: 'draft', studioCommandId: 'feature.draft', group: 'modify', keywords: ['taper', 'mold', 'angle'] },
    { id: 'face-mirror', label: 'Mirror', commandId: 'mirror', studioCommandId: 'feature.mirror', shortcut: 'M', group: 'modify', keywords: ['symmetry', 'reflect'] },
    { id: 'face-measure', label: 'Measure', commandId: 'measure', studioCommandId: 'inspect.measure', shortcut: 'Shift+M', group: 'inspect', keywords: ['area', 'distance', 'inspect'] },
  ],
  edge: [
    { id: 'edge-fillet', label: 'Fillet', commandId: 'fillet', studioCommandId: 'feature.fillet', shortcut: 'Shift+F', group: 'modify', keywords: ['round', 'radius', 'blend'] },
    { id: 'edge-chamfer', label: 'Chamfer', commandId: 'chamfer', studioCommandId: 'feature.chamfer', shortcut: 'C', group: 'modify', keywords: ['bevel', 'angle', 'deburr'] },
    { id: 'edge-measure', label: 'Measure Edge', commandId: 'measure', studioCommandId: 'inspect.measure', shortcut: 'Shift+M', group: 'inspect', keywords: ['length', 'radius', 'diameter'] },
    { id: 'edge-split', label: 'Split', commandId: 'split', studioCommandId: 'feature.split', group: 'modify', keywords: ['slice', 'divide', 'cut'] },
    { id: 'edge-sweep', label: 'Sweep', commandId: 'sweep-curve', studioCommandId: 'feature.sweep', group: 'create', keywords: ['path', 'pipe', 'tube'] },
    { id: 'edge-sketch', label: 'New Sketch', commandId: 'sketch', studioCommandId: 'feature.sketch', shortcut: 'S', group: 'create', keywords: ['2d', 'plane'] },
  ],
  body: [
    { id: 'body-move', label: 'Move / Copy', commandId: 'move', studioCommandId: 'feature.move', shortcut: 'G', group: 'modify', keywords: ['transform', 'translate', 'rotate'] },
    { id: 'body-pattern', label: 'Pattern', commandId: 'linear-pattern', studioCommandId: 'feature.linearPattern', shortcut: 'P', group: 'modify', keywords: ['linear', 'circular', 'array'] },
    { id: 'body-mirror', label: 'Mirror Body', commandId: 'mirror', studioCommandId: 'feature.mirror', shortcut: 'M', group: 'modify', keywords: ['symmetry', 'flip'] },
    { id: 'body-boolean', label: 'Combine / Boolean', commandId: 'union', studioCommandId: 'feature.union', shortcut: 'U', group: 'modify', keywords: ['union', 'subtract', 'intersect'] },
    { id: 'body-shell', label: 'Shell', commandId: 'shell', studioCommandId: 'feature.shell', group: 'modify', keywords: ['hollow', 'wall'] },
    { id: 'body-split', label: 'Split Body', commandId: 'split', studioCommandId: 'feature.split', group: 'modify', keywords: ['section', 'slice'] },
    { id: 'body-section', label: 'Section View', commandId: 'section', group: 'inspect', keywords: ['cutaway', 'interior'] },
    { id: 'body-measure', label: 'Mass & Measure', commandId: 'measure', studioCommandId: 'inspect.measure', shortcut: 'Shift+M', group: 'inspect', keywords: ['volume', 'weight', 'bbox'] },
  ],
  assembly: [
    { id: 'asm-mate', label: 'Add Mate', commandId: 'mate', group: 'assembly', keywords: ['constrain', 'joint', 'fasten', 'revolute'] },
    { id: 'asm-isolate', label: 'Isolate Selection', commandId: 'isolate', group: 'assembly', keywords: ['focus', 'hide others'] },
    { id: 'asm-explode', label: 'Exploded View', commandId: 'explode', group: 'assembly', keywords: ['disassemble', 'spread'] },
    { id: 'asm-pattern', label: 'Component Pattern', commandId: 'linear-pattern', studioCommandId: 'feature.linearPattern', shortcut: 'P', group: 'assembly', keywords: ['array', 'repeat'] },
    { id: 'asm-interference', label: 'Interference Check', commandId: 'interference', group: 'inspect', keywords: ['collision', 'clash', 'clearance'] },
    { id: 'asm-measure', label: 'Measure Clearance', commandId: 'measure', studioCommandId: 'inspect.measure', shortcut: 'Shift+M', group: 'inspect', keywords: ['gap', 'distance'] },
  ],
  empty: [
    { id: 'empty-sketch', label: 'New Sketch', commandId: 'sketch', studioCommandId: 'feature.sketch', shortcut: 'S', group: 'create', keywords: ['2d', 'draw', 'profile'] },
    { id: 'empty-extrude', label: 'Extrude', commandId: 'extrude', studioCommandId: 'feature.extrude', shortcut: 'E', group: 'create', keywords: ['boss', 'pad', 'solid'] },
    { id: 'empty-revolve', label: 'Revolve', commandId: 'revolve', studioCommandId: 'feature.revolve', group: 'create', keywords: ['lathe', 'axis'] },
    { id: 'empty-box', label: 'Box Primitive', commandId: 'box', studioCommandId: 'feature.box', shortcut: 'B', group: 'create', keywords: ['cube', 'block', 'solid'] },
    { id: 'empty-cylinder', label: 'Cylinder Primitive', commandId: 'cylinder', studioCommandId: 'feature.cylinder', shortcut: 'Y', group: 'create', keywords: ['shaft', 'rod', 'tube'] },
    { id: 'empty-fillet', label: 'Fillet', commandId: 'fillet', studioCommandId: 'feature.fillet', shortcut: 'Shift+F', group: 'modify', keywords: ['round', 'edge'] },
    { id: 'empty-shell', label: 'Shell', commandId: 'shell', studioCommandId: 'feature.shell', group: 'modify', keywords: ['hollow', 'thin'] },
    { id: 'empty-measure', label: 'Measure', commandId: 'measure', studioCommandId: 'inspect.measure', shortcut: 'Shift+M', group: 'inspect', keywords: ['distance', 'angle'] },
  ],
};

export interface SKeyTriggerEventLike {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
  readonly target?: EventTarget | null;
}

export interface SKeyTriggerGuardState {
  readonly help: boolean;
  readonly palette: boolean;
  readonly drawing: boolean;
  readonly rendering: boolean;
}

/**
 * Pure, IME-safe predicate deciding whether pressing `S` (`KeyS`) should toggle `SKeyShortcutBar`
 * in capture phase without being preempted by bubble-phase `useStudioKeyboard` listeners (#1166).
 */
export function shouldToggleSKeyShortcutBar(
  event: SKeyTriggerEventLike,
  state: SKeyTriggerGuardState,
): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.code !== 'KeyS' && event.key.toLowerCase() !== 's') return false;
  const target = event.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  const tag = typeof target?.tagName === 'string' ? target.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable)) {
    return false;
  }
  if (state.help || state.palette || state.drawing || state.rendering) return false;
  return true;
}

/** Resolve the live shortcut badge for an SKeyShortcutBar action from the active keymap (#1166). */
export function resolveSKeyActionShortcut(
  action: SKeyActionItem,
  keymap?: KeymapPreferences,
): string | undefined {
  if (action.studioCommandId && keymap) {
    const live = getShortcutLabel(action.studioCommandId, keymap);
    if (live) return live;
  }
  return action.shortcut;
}

export function resolveSKeyContextMode(summary: SKeySelectionSummary): SKeyContextMode {
  if (summary.sketching) return 'sketch';
  if (summary.instanceCount > 0) return 'assembly';
  if (summary.edgeCount > 0 && summary.faceCount === 0) return 'edge';
  if (summary.faceCount > 0) return 'face';
  if (summary.bodyCount > 0) return 'body';
  return 'empty';
}

function scoreActionMatch(
  item: SKeyActionItem,
  q: string,
  isPrimaryMode: boolean,
  localizedLabel?: string,
): number {
  const label = item.label.toLowerCase();
  const local = (localizedLabel ?? '').toLowerCase();
  const id = item.id.toLowerCase();
  const cmd = (item.commandId ?? item.sketchTool ?? '').toLowerCase();
  const bonus = isPrimaryMode ? 20 : 0;

  if (label === q || (local && local === q) || cmd === q) return 100 + bonus;
  if (label.startsWith(q) || (local && local.startsWith(q)) || cmd.startsWith(q)) return 80 + bonus;
  if (label.includes(q) || (local && local.includes(q)) || id.includes(q) || cmd.includes(q)) return 60 + bonus;
  if (item.keywords.some((kw) => kw.toLowerCase().startsWith(q))) return 45 + bonus;
  if (item.keywords.some((kw) => kw.toLowerCase().includes(q))) return 30 + bonus;
  if (item.shortcut && item.shortcut.toLowerCase() === q) return 50 + bonus;
  return 0;
}

export function filterSKeyActions(
  mode: SKeyContextMode,
  query: string,
  maxResults = 10,
  labelOf?: (item: SKeyActionItem) => string,
): SKeyActionItem[] {
  const trimmed = query.trim().toLowerCase();
  const primary = SKEY_CONTEXT_PALETTES[mode];
  if (!trimmed) {
    return primary.slice(0, maxResults);
  }

  const seen = new Set<string>();
  const scored: { item: SKeyActionItem; score: number }[] = [];

  for (const item of primary) {
    const key = `${item.commandId ?? ''}:${item.sketchTool ?? ''}:${item.label.toLowerCase()}`;
    seen.add(key);
    const score = scoreActionMatch(item, trimmed, true, labelOf?.(item));
    if (score > 0) scored.push({ item, score });
  }

  for (const [otherMode, items] of Object.entries(SKEY_CONTEXT_PALETTES)) {
    if (otherMode === mode) continue;
    for (const item of items) {
      const key = `${item.commandId ?? ''}:${item.sketchTool ?? ''}:${item.label.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const score = scoreActionMatch(item, trimmed, false, labelOf?.(item));
      if (score > 0) scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
  return scored.slice(0, maxResults).map((entry) => entry.item);
}

export function clampCursorBarPosition(
  cursor: { x: number; y: number },
  viewport: { width: number; height: number },
  barSize: { width: number; height: number },
  margin = 12,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewport.width - barSize.width - margin);
  const maxTop = Math.max(margin, viewport.height - barSize.height - margin);
  const left = Math.min(Math.max(cursor.x + 12, margin), maxLeft);
  const top = Math.min(Math.max(cursor.y + 12, margin), maxTop);
  return { left: Math.round(left), top: Math.round(top) };
}
