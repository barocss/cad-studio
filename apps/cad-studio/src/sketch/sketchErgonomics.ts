/**
 * 2D Sketch Keyboard & Touch Ergonomics (#203)
 *
 * Pure, framework-free helpers for:
 * - Canonical 2D Sketch shortcut catalog (IME-safe `event.code` + `event.key` resolution)
 * - Precision Arrow-Key Nudge (`1 mm` / `Shift: 10 mm` / `Alt/Option: 0.1 mm`) for both
 *   Object Mode (selected shapes) and Path Edit Mode (selected vector-network vertices)
 * - Constraint-lock detection (refuses nudging fixed vertices/shapes with clear feedback)
 * - Touch ergonomics: expanded touch hit tolerance (`>= 24 px` equivalent while keeping
 *   the `3–4 px` deadzone invariant), long-press timing, and offset magnifier loupe layout
 */
import type { P2, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { getSketchShapes, translateSelectedShapes } from './sketch2dTransform';
import type { CanvasVectorNetwork } from './canvasVectorNetwork';

export interface CanonicalSketchShortcutEntry {
  readonly id: string;
  readonly keys: string;
  readonly labelKey: string;
  readonly category: 'draw' | 'modify' | 'edit';
}

export const CANONICAL_SKETCH_SHORTCUTS: readonly CanonicalSketchShortcutEntry[] = Object.freeze([
  Object.freeze({ id: 'select', keys: 'V', labelKey: 'help.sketch.select', category: 'draw' }),
  Object.freeze({ id: 'pen', keys: 'P', labelKey: 'help.sketch.pen', category: 'draw' }),
  Object.freeze({ id: 'line', keys: 'L', labelKey: 'help.sketch.line', category: 'draw' }),
  Object.freeze({ id: 'arc', keys: 'A', labelKey: 'help.sketch.arc', category: 'draw' }),
  Object.freeze({ id: 'circle', keys: 'C', labelKey: 'help.sketch.circle', category: 'draw' }),
  Object.freeze({ id: 'rectangle', keys: 'R', labelKey: 'help.sketch.rectangle', category: 'draw' }),
  Object.freeze({ id: 'dimension', keys: 'D', labelKey: 'help.sketch.dimension', category: 'modify' }),
  Object.freeze({ id: 'fillet', keys: 'F', labelKey: 'sketch.modify.fillet', category: 'modify' }),
  Object.freeze({ id: 'offset', keys: 'O', labelKey: 'sketch.modify.offset', category: 'modify' }),
  Object.freeze({ id: 'trim', keys: 'T', labelKey: 'help.sketch.trim', category: 'modify' }),
  Object.freeze({ id: 'extend', keys: 'Shift+E', labelKey: 'help.sketch.extend', category: 'modify' }),
  Object.freeze({ id: 'mirror', keys: 'M', labelKey: 'help.sketch.mirror', category: 'modify' }),
  Object.freeze({ id: 'construction', keys: 'X', labelKey: 'help.sketch.construction', category: 'modify' }),
  Object.freeze({ id: 'nudge', keys: '↑ ↓ ← →', labelKey: 'help.sketch.nudge', category: 'edit' }),
  Object.freeze({ id: 'nudgeCoarse', keys: 'Shift+↑', labelKey: 'help.sketch.nudgeCoarse', category: 'edit' }),
  Object.freeze({ id: 'nudgeFine', keys: 'Alt+↑', labelKey: 'help.sketch.nudgeFine', category: 'edit' }),
  Object.freeze({ id: 'join', keys: 'Mod+J', labelKey: 'help.sketch.join', category: 'edit' }),
  Object.freeze({ id: 'finishSketch', keys: 'Mod+Enter', labelKey: 'topbar.finish', category: 'edit' }),
  Object.freeze({ id: 'finishAndExtrude', keys: 'E', labelKey: 'help.sketch.finishAndExtrude', category: 'edit' }),
  Object.freeze({ id: 'extrudePreview', keys: 'Shift+Mod+E', labelKey: 'help.sketch.extrudePreview', category: 'edit' }),
  Object.freeze({ id: 'undo', keys: 'Mod+Z', labelKey: 'help.sketch.undo', category: 'edit' }),
  Object.freeze({ id: 'redo', keys: 'Shift+Mod+Z', labelKey: 'help.sketch.redo', category: 'edit' }),
  Object.freeze({ id: 'delete', keys: 'Delete', labelKey: 'help.sketch.delete', category: 'edit' }),
  Object.freeze({ id: 'help', keys: '?', labelKey: 'help.sketch.help', category: 'edit' }),
]);

export const TOUCH_ERGONOMICS_CONSTANTS = Object.freeze({
  minHitTargetPx: 44,
  minTouchHitRadiusPx: 24,
  longPressMs: 450,
  longPressMoveTolPx: 6,
  loupeRadiusPx: 52,
  loupeOffsetYPx: 78,
  loupeEdgeMarginPx: 14,
  fineNudgeMm: 0.1,
  coarseNudgeMm: 10,
  defaultNudgeMm: 1,
});

export interface KeyboardEventLike {
  readonly key: string;
  readonly code?: string;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
  readonly target?: EventTarget | null;
}

export type SketchPhysicalKeyAction =
  | { readonly kind: 'mode'; readonly mode: 'select' | 'pen' | 'pencil' | 'paint-bucket' | 'scale' | 'fillet' }
  | { readonly kind: 'modify'; readonly action: 'offset' | 'mirror' | 'pattern' | 'project-3d' | 'blend' | 'outline-stroke' }
  | { readonly kind: 'tool'; readonly tool: 'polygon' | 'arc' | 'carc' | 'circle' | 'ellipse' | 'rectangle' | 'spline' | 'equation-curve' | 'text' | 'dimension' | 'trim' | 'extend' | 'band' }
  | { readonly kind: 'construction' }
  | { readonly kind: 'join'; readonly smooth: boolean }
  | { readonly kind: 'outline-stroke' }
  | { readonly kind: 'slice' }
  | { readonly kind: 'finish-sketch' }
  | { readonly kind: 'finish-and-extrude' }
  | { readonly kind: 'extrude-preview' }
  | { readonly kind: 'copy' }
  | { readonly kind: 'paste' }
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'select-all' }
  | { readonly kind: 'flip'; readonly axis: 'horizontal' | 'vertical' }
  | { readonly kind: 'nudge'; readonly direction: 'up' | 'down' | 'left' | 'right'; readonly shiftKey: boolean; readonly altKey: boolean }
  | { readonly kind: 'delete'; readonly shiftKey: boolean }
  | { readonly kind: 'enter' }
  | { readonly kind: 'escape' };

const ARROW_CODE_TO_DIR: Readonly<Record<string, 'up' | 'down' | 'left' | 'right'>> = Object.freeze({
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
});

const CODE_TO_LETTER: Readonly<Record<string, string>> = Object.freeze({
  KeyA: 'a',
  KeyB: 'b',
  KeyC: 'c',
  KeyD: 'd',
  KeyE: 'e',
  KeyF: 'f',
  KeyG: 'g',
  KeyH: 'h',
  KeyI: 'i',
  KeyJ: 'j',
  KeyK: 'k',
  KeyL: 'l',
  KeyM: 'm',
  KeyN: 'n',
  KeyO: 'o',
  KeyP: 'p',
  KeyQ: 'q',
  KeyR: 'r',
  KeyS: 's',
  KeyT: 't',
  KeyU: 'u',
  KeyV: 'v',
  KeyW: 'w',
  KeyX: 'x',
  KeyY: 'y',
  KeyZ: 'z',
});

import { isSketchNumberBoxTarget } from './sketchInputGuards';

export function isEditableKeyboardTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

/**
 * Extracts a normalized ASCII letter (`a`–`z`) preferring physical `event.code` (`Key*`)
 * when available so Korean/Japanese/non-Latin IME layouts match identically to English.
 */
export function resolveNormalizedKeyLetter(event: Pick<KeyboardEventLike, 'key' | 'code'>): string | null {
  if (event.code && event.code in CODE_TO_LETTER) {
    return CODE_TO_LETTER[event.code];
  }
  const lower = event.key.toLowerCase();
  if (/^[a-z]$/.test(lower)) return lower;
  return null;
}

/**
 * Resolves a 2D Sketch keyboard event into a canonical action, IME-safely using `event.code`
 * alongside `event.key`, while strictly ignoring text inputs and active IME composition.
 */
export function resolveSketchPhysicalKeyAction(event: KeyboardEventLike): SketchPhysicalKeyAction | null {
  if (event.isComposing || event.keyCode === 229) return null;

  const mod = Boolean(event.metaKey || event.ctrlKey);
  const shift = Boolean(event.shiftKey);
  const alt = Boolean(event.altKey);
  const letter = resolveNormalizedKeyLetter(event);

  if (isEditableKeyboardTarget(event.target)) {
    const canPassthroughFromNumberBox =
      !mod && !shift && !alt && letter !== null && isSketchNumberBoxTarget(event.target);
    if (!canPassthroughFromNumberBox) return null;
  }

  // Let `?` pass through to global ShortcutHelp handler cleanly (both EN & IME Shift+Slash).
  if (!mod && !alt && (event.key === '?' || (shift && event.code === 'Slash'))) {
    return null;
  }

  // Arrow-key nudge supports plain (1mm/snapStep), Shift (10mm), and Alt/Option (0.1mm)
  const arrowDir = ARROW_CODE_TO_DIR[event.key] ?? (event.code ? ARROW_CODE_TO_DIR[event.code] : undefined);
  if (arrowDir && !mod) {
    return { kind: 'nudge', direction: arrowDir, shiftKey: shift, altKey: alt };
  }

  // Mod chords (⌘/Ctrl)
  if (mod && !alt) {
    if (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter') {
      return { kind: 'finish-sketch' };
    }
    if (letter === 'j') return { kind: 'join', smooth: shift };
    if (shift && letter === 'e') return { kind: 'extrude-preview' };
    if (shift && letter === 'o') return { kind: 'outline-stroke' };
    if (shift && letter === 'x') return { kind: 'slice' };
    if (!shift && letter === 'a') return { kind: 'select-all' };
    if (!shift && letter === 'c') return { kind: 'copy' };
    if (!shift && letter === 'v') return { kind: 'paste' };
    if (!shift && letter === 'd') return { kind: 'duplicate' };
    return null;
  }

  if (mod || alt) return null;

  if (event.key === 'Escape' || event.code === 'Escape') return { kind: 'escape' };
  if (event.key === 'Enter' || event.code === 'Enter') return { kind: 'enter' };
  if (event.key === 'Delete' || event.key === 'Backspace' || event.code === 'Delete' || event.code === 'Backspace') {
    return { kind: 'delete', shiftKey: shift };
  }

  // Shift + letter
  if (shift) {
    if (letter === 'e') return { kind: 'tool', tool: 'extend' };
    if (letter === 'p') return { kind: 'mode', mode: 'pencil' };
    if (letter === 's') return { kind: 'tool', tool: 'spline' };
    if (letter === 'm') return { kind: 'tool', tool: 'band' };
    if (letter === 'g') return { kind: 'modify', action: 'pattern' };
    if (letter === 'u') return { kind: 'modify', action: 'project-3d' };
    if (letter === 'b') return { kind: 'modify', action: 'blend' };
    if (letter === 'h') return { kind: 'flip', axis: 'horizontal' };
    if (letter === 'v') return { kind: 'flip', axis: 'vertical' };
    return null;
  }

  // Single-key canonical 2D Sketch shortcuts (IME-safe via event.code)
  switch (letter) {
    case 'v': return { kind: 'mode', mode: 'select' };
    case 'p': return { kind: 'mode', mode: 'pen' };
    case 'b': return { kind: 'mode', mode: 'paint-bucket' };
    case 'k': return { kind: 'mode', mode: 'scale' };
    case 'f': return { kind: 'mode', mode: 'fillet' };
    case 'o': return { kind: 'modify', action: 'offset' };
    case 'm': return { kind: 'modify', action: 'mirror' };
    case 'l': return { kind: 'tool', tool: 'polygon' };
    case 'a': return { kind: 'tool', tool: 'arc' };
    case 'q': return { kind: 'tool', tool: 'carc' };
    case 'c': return { kind: 'tool', tool: 'circle' };
    case 'i': return { kind: 'tool', tool: 'ellipse' };
    case 'r': return { kind: 'tool', tool: 'rectangle' };
    case 'u': return { kind: 'tool', tool: 'equation-curve' };
    case 'g': return { kind: 'tool', tool: 'text' };
    case 'd': return { kind: 'tool', tool: 'dimension' };
    case 't': return { kind: 'tool', tool: 'trim' };
    case 'e': return { kind: 'finish-and-extrude' };
    case 'x': return { kind: 'construction' };
    default: return null;
  }
}

export function computeArrowNudgeStep(options: {
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly snapStep?: number;
}): number {
  if (options.altKey) return TOUCH_ERGONOMICS_CONSTANTS.fineNudgeMm;
  if (options.shiftKey) return TOUCH_ERGONOMICS_CONSTANTS.coarseNudgeMm;
  const base = Number.isFinite(options.snapStep) && (options.snapStep ?? 0) > 0
    ? Number(options.snapStep)
    : TOUCH_ERGONOMICS_CONSTANTS.defaultNudgeMm;
  return Math.max(TOUCH_ERGONOMICS_CONSTANTS.defaultNudgeMm, base);
}

export function computeArrowNudgeDelta(
  direction: 'up' | 'down' | 'left' | 'right',
  stepMm: number,
): readonly [number, number] {
  switch (direction) {
    case 'right': return [stepMm, 0];
    case 'left': return [-stepMm, 0];
    case 'up': return [0, stepMm];
    case 'down': return [0, -stepMm];
  }
}

export function formatNudgeReadout(dx: number, dy: number): string {
  const parts: string[] = [];
  if (Math.abs(dx) > 1e-6) {
    parts.push(`${dx > 0 ? '+' : ''}${dx.toFixed(1)} mm X`);
  }
  if (Math.abs(dy) > 1e-6) {
    parts.push(`${dy > 0 ? '+' : ''}${dy.toFixed(1)} mm Y`);
  }
  return parts.join(' · ') || '0.0 mm';
}

export interface ConstrainedNudgeCheck {
  readonly blocked: boolean;
  readonly constraintKind?: string;
}

/**
 * Maps selected `CanvasVectorNetwork` vertex IDs back to 0-based polygon point indices
 * on the target shape(s) so Path Edit arrow-key nudge only blocks vertices that actually
 * carry a `fix` constraint (#276).
 */
export function resolveSelectedPolygonPointIndices(
  sketch: SketchState,
  net: CanvasVectorNetwork,
  selectedVertexIds: readonly string[],
  targetShapeIndices: readonly number[],
  tolMm = 0.1,
): readonly number[] {
  if (selectedVertexIds.length === 0) return [];
  const ordered = getSketchShapes(sketch);
  if (ordered.length === 0) return [];

  const indices = targetShapeIndices.length > 0
    ? targetShapeIndices
    : sketch.shape
      ? [sketch.activeOutlineIndex ?? (sketch.done?.length ?? 0)]
      : [];

  const vertById = new Map(net.vertices.map(v => [v.id, v]));
  const matched = new Set<number>();

  for (const vid of selectedVertexIds) {
    const v = vertById.get(vid);
    if (!v) continue;
    for (const shapeIdx of indices) {
      const shape = ordered[shapeIdx];
      if (!shape || shape.kind !== 'polygon') continue;
      let bestIdx = -1;
      let bestDist = tolMm;
      for (let pi = 0; pi < shape.points.length; pi++) {
        const pt = shape.points[pi];
        if (!pt) continue;
        const d = Math.hypot(pt[0] - v.x, pt[1] - v.y);
        if (d <= bestDist) {
          bestDist = d;
          bestIdx = pi;
        }
      }
      if (bestIdx >= 0) matched.add(bestIdx);
    }
  }
  return [...matched].sort((a, b) => a - b);
}

/**
 * Checks whether the current selection is locked by a `fix` rule on any selected polygon
 * so Arrow-Key Nudge refuses to silently override pinned geometry and gives explicit feedback.
 */
export function checkConstrainedNudgeLock(
  sketch: SketchState,
  selection: {
    readonly isPathEditing: boolean;
    readonly selectedShapeIndices: readonly number[];
    readonly selectedPointIndices?: readonly number[];
  },
): ConstrainedNudgeCheck {
  const ordered = getSketchShapes(sketch);
  if (ordered.length === 0) return { blocked: false };

  const targetIndices = selection.selectedShapeIndices.length > 0
    ? selection.selectedShapeIndices
    : sketch.shape
      ? [sketch.activeOutlineIndex ?? (sketch.done?.length ?? 0)]
      : [];

  for (const idx of targetIndices) {
    const shape = ordered[idx];
    if (!shape || shape.kind !== 'polygon' || !shape.rules?.length) continue;
    for (const rule of shape.rules) {
      if (rule.kind === 'fix') {
        if (!selection.isPathEditing) {
          return { blocked: true, constraintKind: 'fix' };
        }
        if (!selection.selectedPointIndices || selection.selectedPointIndices.length === 0) {
          return { blocked: true, constraintKind: 'fix' };
        }
        if (selection.selectedPointIndices.includes(rule.point)) {
          return { blocked: true, constraintKind: 'fix' };
        }
      }
    }
  }
  return { blocked: false };
}

export interface VertexNudgeResult {
  readonly ok: boolean;
  readonly next: CanvasVectorNetwork;
  readonly movedCount: number;
}

/**
 * Analytically translates selected vertices in a `CanvasVectorNetwork` by `(dx, dy)` mm.
 * Relative Bézier tangent handles (`tangentStart`/`tangentEnd`) and dimensionless arc `bulge`
 * remain exact without any polyline conversion.
 */
export function nudgeVectorNetworkVertices(
  net: CanvasVectorNetwork,
  vertexIds: readonly string[],
  dx: number,
  dy: number,
): VertexNudgeResult {
  if (vertexIds.length === 0 || (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9)) {
    return { ok: false, next: net, movedCount: 0 };
  }
  const idSet = new Set(vertexIds);
  let movedCount = 0;
  const vertices = net.vertices.map(v => {
    if (!idSet.has(v.id)) return v;
    movedCount += 1;
    return { ...v, x: v.x + dx, y: v.y + dy };
  });
  if (movedCount === 0) return { ok: false, next: net, movedCount: 0 };
  return {
    ok: true,
    next: { ...net, vertices },
    movedCount,
  };
}

/**
 * Convenience helper for Object-Mode Arrow-Key Nudge returning translated shapes + formatted readout
 * while respecting fixed constraints.
 */
export function nudgeSketchShapes(
  sketch: SketchState,
  selectedIndices: readonly number[],
  dx: number,
  dy: number,
): {
  readonly ok: boolean;
  readonly blockedByConstraint?: string;
  readonly shapes?: readonly SketchShape[];
  readonly readout: string;
} {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    return { ok: false, readout: formatNudgeReadout(0, 0) };
  }
  const readout = formatNudgeReadout(dx, dy);
  if (selectedIndices.length === 0) return { ok: false, readout };
  const lock = checkConstrainedNudgeLock(sketch, {
    isPathEditing: false,
    selectedShapeIndices: selectedIndices,
  });
  if (lock.blocked) {
    return { ok: false, blockedByConstraint: lock.constraintKind ?? 'fixed', readout };
  }
  const shapes = getSketchShapes(sketch);
  const translated = translateSelectedShapes(shapes, selectedIndices, dx, dy);
  return { ok: true, shapes: translated, readout };
}

/**
 * Computes pointer-type-aware hit tolerance in sketch-plane millimeters.
 * On `touch` pointers, expands hit radius to at least `24 px` equivalent (while keeping
 * mouse/pen crisp) so vertices and thin curves are effortless to pick with a finger.
 */
export function computeTouchHitToleranceMm(options: {
  readonly pointerType?: string;
  readonly baseTolMm: number;
  readonly pxPerMm: number;
}): number {
  const base = Number.isFinite(options.baseTolMm) && options.baseTolMm > 0 ? options.baseTolMm : 2.5;
  if (options.pointerType !== 'touch') return base;
  const safePxPerMm = Number.isFinite(options.pxPerMm) && options.pxPerMm > 0.05 ? options.pxPerMm : 1;
  const touchMm = TOUCH_ERGONOMICS_CONSTANTS.minTouchHitRadiusPx / safePxPerMm;
  return Math.max(base, Math.min(42, touchMm));
}

export interface TouchLoupeState {
  readonly visible: boolean;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly pointerScreen: readonly [number, number];
  readonly worldPt: P2;
  readonly coordLabel: string;
  readonly snapped: boolean;
}

/**
 * Computes the viewport-clamped position of the offset magnifier loupe during touch/pen
 * vertex drags so the user's finger or stylus never occludes the active vertex.
 */
export function computeTouchLoupeState(options: {
  readonly pointerType?: string;
  readonly pointerScreen: readonly [number, number];
  readonly worldPt: P2;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly snapped?: boolean;
}): TouchLoupeState | null {
  if (options.pointerType !== 'touch' && options.pointerType !== 'pen') return null;
  const r = TOUCH_ERGONOMICS_CONSTANTS.loupeRadiusPx;
  const margin = TOUCH_ERGONOMICS_CONSTANTS.loupeEdgeMarginPx;
  const offsetY = TOUCH_ERGONOMICS_CONSTANTS.loupeOffsetYPx;
  const [sx, sy] = options.pointerScreen;
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;

  const vw = Math.max(r * 2 + margin * 2, options.viewportWidth || 390);
  const vh = Math.max(r * 2 + margin * 2, options.viewportHeight || 600);

  // Prefer above the finger (`sy - offsetY`); flip below only when near the top edge.
  let cy = sy - offsetY;
  if (cy - r < margin) {
    cy = Math.min(vh - r - margin, sy + offsetY);
  }
  const cx = Math.max(r + margin, Math.min(vw - r - margin, sx));

  const wx = options.worldPt[0];
  const wy = options.worldPt[1];
  const coordLabel = `X ${wx.toFixed(1)} · Y ${wy.toFixed(1)} mm`;

  return {
    visible: true,
    cx,
    cy,
    radius: r,
    pointerScreen: [sx, sy],
    worldPt: [wx, wy],
    coordLabel,
    snapped: Boolean(options.snapped),
  };
}
