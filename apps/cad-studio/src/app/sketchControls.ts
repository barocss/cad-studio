import type { SketchState, SketchTool } from '../viewport/Viewport';
import type { BodyResult } from '@barocss/cad-model/engine';
import { boxOnPlane, type SketchPlane } from '@barocss/cad-model/sketch';
import { shapeNode } from '@barocss/cad-model/sketch';
import { reopenedOrder } from '@barocss/cad-model/sketch';
import { joinOpen } from '@barocss/cad-model/sketch';
import { rectangleOutline, startPicking } from '@barocss/cad-model/sketch';
import { isSettled } from '@barocss/cad-model/sketch';
import { bezierError, wellFormedBezier } from '@barocss/cad-model/sketch';
import { evaluateEquationCurveShape, wellFormedEquationCurve } from '@barocss/cad-model/sketch';
import type { SketchShape } from '@barocss/cad-model/sketch';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

export function draftShapeOrder(sketch: SketchState): SketchShape[] {
  const shapes = [...(sketch.done ?? [])];
  if (sketch.shape) shapes.splice(sketch.activeOutlineIndex ?? shapes.length, 0, sketch.shape);
  return shapes;
}

export function canActivateDraftOutline(shape: SketchShape | undefined): shape is Extract<SketchShape, { kind: 'rectangle' | 'polygon' }> {
  return !!shape && !shape.construction && (shape.kind === 'rectangle' || isSettled(shape));
}

/** Activate a closed outline without changing its position in the draft. */
export function activateDraftOutline(sketch: SketchState, index: number): SketchState | null {
  const ordered = draftShapeOrder(sketch), source = ordered[index];
  if (!canActivateDraftOutline(source)) return null;
  if (source === sketch.shape) return sketch;
  const shape = source.kind === 'rectangle' ? rectangleOutline(source) : source;
  if (!shape) return null;
  ordered.splice(index, 1);
  return { ...sketch, shape, done: ordered, activeOutlineIndex: index, picked: [], editDim: null };
}

/** Explicit saved-reference selection only. No coordinate/side-ID matching or geometry conversion. */
export function activateDraftBezier(sketch: SketchState, source: SketchShape): SketchState | null {
  return activateDraftSavedCurve(sketch, source);
}

/** Explicit saved-reference selection for Bézier or Equation Curves. No coordinate/side-ID matching. */
export function activateDraftSavedCurve(sketch: SketchState, source: SketchShape): SketchState | null {
  if (sketch.editNode === undefined || (sketch.tool !== 'select' && sketch.tool !== 'dimension')
    || sketch.band || source.construction) return null;
  if (source.kind === 'bezier') {
    if (!wellFormedBezier(source) || bezierError(source.poles)) return null;
  } else if (source.kind === 'equation-curve') {
    if (!wellFormedEquationCurve(source)) return null;
  } else return null;
  const ordered = draftShapeOrder(sketch), index = ordered.indexOf(source);
  if (index < 0 || ordered.lastIndexOf(source) !== index) return null;
  if (source === sketch.shape) return sketch;
  ordered.splice(index, 1);
  return { ...sketch, shape: source, done: ordered, activeOutlineIndex: index, picked: [], editDim: null };
}

/** Keep hidden construction in its draft position while Trim excludes it from picking and crossings. */
export function sketchCutInputs(sketch: SketchState) {
  const shapes = sketch.editNode === undefined ? draftShapeOrder(sketch)
    : sketch.activeOutlineIndex === undefined ? reopenedOrder(sketch.shape, sketch.done ?? [], sketch.mainIds)
      : reopenedOrder(null, draftShapeOrder(sketch), sketch.mainIds);
  const protectedShapes = sketch.hideConstruction ? new Set(shapes.filter(shape => shape !== sketch.shape && shape.construction)) : undefined;
  return { shapes, protectedShapes };
}
/** The outline order and joined open chains that Finish will assign side IDs to. */
export function sketchFinishInputs(sketch: SketchState) {
  const { shapes: authored, protectedShapes } = sketchCutInputs(sketch);
  const ready = authored.map(shape => shape.kind === 'polygon' && !shape.closed && !protectedShapes?.has(shape)
    ? { ...shape, pending: false } : shape);
  return { authored, protectedShapes, joined: joinOpen(ready, undefined, protectedShapes) };
}
/** A Bézier shape about to be shown (tool click or panel edit): refused with the reason when it makes no curve, else without `construction` (a Bézier is never one, D354). */
export function bezierEdit(shape: Extract<SketchShape, { kind: 'bezier' }>): { shape: SketchShape } | { error: string } {
  const why = bezierError(shape.poles); if (why) return { error: why };
  if (!shape.construction) return { shape };
  return { shape: (({ construction: _c, ...rest }) => rest as SketchShape)(shape) };
}
export function localizeEquationCurveError(error: string, locale: StudioLocale = loadStudioLocale()): string {
  const trimmed = error.trim();
  if (/^Enter finite bounds and non-empty formulas for the equation curve\.?$/i.test(trimmed)) {
    return studioT(locale, 'sketch.equationCurve.finiteBounds');
  }
  const unknownId = /^Unknown (?:identifier|variable|parameter|symbol):?\s*["']?([^"'.]+)["']?\.?$/i.exec(trimmed);
  if (unknownId) return studioT(locale, 'sketch.equationCurve.unknownIdentifier', { name: unknownId[1].trim() });
  if (/unexpected end of (?:expression|input)/i.test(trimmed)) return studioT(locale, 'sketch.equationCurve.unexpectedEnd');
  if (/unclosed|missing closing paren/i.test(trimmed)) return studioT(locale, 'sketch.equationCurve.unclosedParen');
  if (/start.*less than.*end|bounds? must/i.test(trimmed)) return studioT(locale, 'sketch.equationCurve.invalidBounds');
  if (/non-finite|NaN|Infinity/i.test(trimmed)) return studioT(locale, 'sketch.equationCurve.nonFiniteResult');
  return trimmed;
}

/** Validate an Equation Curve draft before accepting it in the sketcher. */
export function equationCurveEdit(
  shape: Extract<SketchShape, { kind: 'equation-curve' }>,
  parameters: Readonly<Record<string, number>> = {},
  locale: StudioLocale = loadStudioLocale(),
): { shape: SketchShape } | { error: string } {
  if (!wellFormedEquationCurve(shape)) {
    return { error: localizeEquationCurveError('Enter finite bounds and non-empty formulas for the equation curve.', locale) };
  }
  const ev = evaluateEquationCurveShape(shape, parameters);
  if (!ev.ok) return { error: localizeEquationCurveError(ev.error, locale) };
  return { shape };
}
export const TOOLS: { tool: SketchTool; key: string; label: string; icon: string; hint: string }[] = [
  { tool: 'rectangle', key: 'R', label: 'Rectangle', icon: 'cad-sk-rect', hint: 'Click two corners' },
  { tool: 'circle', key: 'C', label: 'Circle', icon: 'cad-sk-circle', hint: 'Click centre, then radius' },
  { tool: 'polygon', key: 'L', label: 'Line', icon: 'cad-sk-line', hint: 'Click points, click the first point to close · A switches to arcs' },
  { tool: 'arc', key: 'A', label: 'Arc', icon: 'cad-sk-arc', hint: 'Click the arc end, move to bend it, click to place · L back to lines' },
  { tool: 'carc', key: 'Q', label: 'Centre arc', icon: 'cad-sk-carc', hint: 'Click the centre, then the start (the radius), then turn to the end and click · it joins lines that meet its ends' },
  { tool: 'ellipse', key: 'I', label: 'Ellipse', icon: 'cad-sk-ellipse', hint: 'Click the centre, the end of the first axis, then a point that sets the other semi-axis · kept as tangent arcs; Make curves keeps it exact' },
  { tool: 'slot', key: 'Shift+O', label: 'Slot', icon: 'cad-sk-slot', hint: 'Click both centres, then the width' },
  { tool: 'spline', key: 'Shift+S', label: 'Spline', icon: 'cad-sk-spline', hint: 'Click points the curve runs smoothly through · click the first point to close it · it is kept as tangent arcs' },
  { tool: 'bezier', key: 'Shift+B', label: 'Bézier', icon: 'cad-sk-bezier', hint: 'Click control points: three make a quadratic, a fourth a cubic; Pen (P) also draws live Bézier curves' },
  { tool: 'equation-curve', key: 'U', label: 'Equation curve', icon: 'cad-sk-equation', hint: 'Parametric x(t), y(t) or explicit y = f(x) equations in the Sketch panel · supports trig, hyperbolic functions, and parameters' },
  { tool: 'text', key: 'G', label: 'Text', icon: 'cad-sk-text', hint: 'Click an anchor point, configure text & font in the panel, then Explode text into editable curves' },
  { tool: 'band', key: 'Shift+M', label: 'Band', icon: 'cad-sk-band', hint: 'Click closed shapes (construction circles, slots, polygons) to pick them, then Make band · one outline wraps them all; it follows when they move' },
  { tool: 'trim', key: 'T', label: 'Trim', icon: 'cad-sk-trim', hint: 'Click to trim one piece, or drag across up to three straight lines' },
  { tool: 'extend', key: 'Shift+E', label: 'Extend', icon: 'cad-sk-extend', hint: 'Click near the open end of a line or arc to run it on to the next piece it meets' },
  { tool: 'split', key: 'Shift+K', label: 'Split', icon: 'cad-sk-split', hint: 'Click a line, arc or circle to split it in two there (a new point to constrain or trim to)' },
  { tool: 'select', key: 'V', label: 'Select', icon: 'cad-sk-select', hint: 'Click points and edges (Shift adds), then constrain them in the panel' },
  { tool: 'dimension', key: 'D', label: 'Dimension', icon: 'cad-sk-dim', hint: 'Click an edge, an arc or two points, type the value, Enter · double-click to edit' },
];

export interface SketchToolGroup {
  readonly id: 'draw' | 'curves' | 'modify';
  readonly label: string;
  readonly tools: readonly SketchTool[];
}

export const SKETCH_TOOL_GROUPS: readonly SketchToolGroup[] = [
  { id: 'draw', label: 'Draw', tools: ['rectangle', 'circle', 'polygon', 'arc', 'carc', 'slot'] },
  { id: 'curves', label: 'Curves', tools: ['ellipse', 'spline', 'bezier', 'equation-curve', 'text', 'band'] },
  { id: 'modify', label: 'Modify', tools: ['trim', 'extend', 'split', 'select', 'dimension'] },
];
/**
 * What the sketch camera frames: the bodies' XY extent (at least 60 mm, so the 1 mm snap stays usable),
 * or a 120 × 80 mm working area with the origin near the lower left when the part is empty.
 */
const DEFAULT_SKETCH_REGION: [[number, number], [number, number]] = [[-20, -20], [100, 60]];

/** The bodies' extent seen on a sketch plane (plane coordinates), at least 60 mm across. */
export function sketchRegion(bodies: BodyResult[], plane: SketchPlane): [[number, number], [number, number]] {
  if (!bodies.length) return DEFAULT_SKETCH_REGION;
  const min: [number, number] = [Infinity, Infinity], max: [number, number] = [-Infinity, -Infinity];
  for (const b of bodies) { const [lo, hi] = boxOnPlane(plane, b.mesh.bounds.min, b.mesh.bounds.max); for (const k of [0, 1]) { min[k] = Math.min(min[k], lo[k]); max[k] = Math.max(max[k], hi[k]); } }
  for (const k of [0, 1]) { const c = (min[k] + max[k]) / 2, half = Math.max(30, (max[k] - min[k]) / 2); min[k] = c - half; max[k] = c + half; }
  return [min, max];
}
/**
 * Switch to `'select'` or `'dimension'` WITHOUT destructively converting native `rectangle`
 * primitives into `polygon`s and WITHOUT reordering `draftShapeOrder(s)` (`getSketchShapes(s)`) (#1175).
 */
export function switchToPickingTool(s: SketchState, tool: 'select' | 'dimension'): SketchState {
  const rawOrdered = draftShapeOrder(s);
  const activeIdx = s.shape
    ? (s.activeOutlineIndex !== undefined
        ? Math.max(0, Math.min(rawOrdered.length - 1, s.activeOutlineIndex))
        : rawOrdered.length - 1)
    : -1;
  const ordered = rawOrdered.map((sh, idx) =>
    idx === activeIdx && sh.kind === 'polygon' && sh.pending
      ? { ...sh, pending: false }
      : sh,
  );
  if (ordered.length === 0) {
    return { ...s, tool, picked: [], editDim: null, shape: null, done: [], activeOutlineIndex: undefined };
  }

  const currentShape = activeIdx >= 0 ? ordered[activeIdx] : null;
  const keepCurrent =
    currentShape !== null &&
    currentShape.kind !== 'bezier' &&
    currentShape.kind !== 'equation-curve' &&
    currentShape.kind !== 'text';

  let nextActiveIdx = keepCurrent ? activeIdx : -1;
  if (nextActiveIdx < 0) {
    for (let i = ordered.length - 1; i >= 0; i--) {
      const cand = ordered[i]!;
      if (cand.construction) continue;
      if (cand.kind === 'rectangle' || isSettled(cand) || cand.kind === 'circle' || cand.kind === 'slot') {
        nextActiveIdx = i;
        break;
      }
    }
  }

  if (nextActiveIdx < 0) {
    return {
      ...s,
      tool,
      picked: [],
      editDim: null,
      shape: null,
      done: ordered,
      activeOutlineIndex: undefined,
    };
  }

  const nextShape = ordered[nextActiveIdx]!;
  const nextDone = ordered.filter((_, i) => i !== nextActiveIdx);
  return {
    ...s,
    tool,
    picked: [],
    editDim: null,
    shape: nextShape,
    done: nextDone,
    activeOutlineIndex: nextActiveIdx === ordered.length - 1 ? undefined : nextActiveIdx,
  };
}

/** Line and arc tools share one open chain; switching between them keeps it. */
export const switchTool = (s: SketchState, tool: SketchTool): SketchState => {
  if (tool === 'select' || tool === 'dimension') return switchToPickingTool(s, tool);
  s = { ...s, picked: [], editDim: null };
  if (tool !== 'band' && s.bandPicks) { s = { ...s }; delete s.bandPicks; } // (Picks belong to the Band tool.)
  const chain = s.shape?.kind === 'polygon' && !s.shape.closed && (tool === 'polygon' || tool === 'arc') && (s.tool === 'polygon' || s.tool === 'arc');
  // A completed Line/Arc chain keeps its exact history owner across tool changes.
  // An unfinished bend still follows the existing implicit-settle policy.
  if (chain && s.shape?.kind === 'polygon') return { ...s, tool, shape: s.shape.pending ? { ...s.shape, pending: false } : s.shape };
  // A closed shape stays in the sketch beside the next one; so does a construction line (open or not).
  // (So do open lines and arcs: pieces meeting end to end join into an outline, and Trim works on them.)
  const nonDegenerateRect = s.shape?.kind !== 'rectangle'
    || (Math.abs(s.shape.b[0] - s.shape.a[0]) >= 1e-4 && Math.abs(s.shape.b[1] - s.shape.a[1]) >= 1e-4);
  const keep = s.shape && nonDegenerateRect && (shapeNode(s.shape) || ((s.shape.construction || s.shape.kind === 'bezier' || s.shape.kind === 'equation-curve' || s.shape.kind === 'text' || s.shape.kind === 'polygon') && (s.shape.kind !== 'polygon' || s.shape.points.length > 1)));
  if (!keep) return { ...s, tool, shape: null, activeOutlineIndex: undefined };
  const protectedShapes = s.hideConstruction && (tool === 'trim' || tool === 'extend' || tool === 'split')
    ? new Set((s.done ?? []).filter(shape => shape.construction)) : undefined;
  const active = (s.shape!.kind === 'rectangle' || s.shape!.kind === 'circle' || s.shape!.kind === 'slot' || s.shape!.kind === 'equation-curve' || s.shape!.kind === 'text') ? s.shape! : { ...s.shape!, ...(s.shape!.kind === 'polygon' ? { pending: false } : {}) };
  const done = joinOpen(draftShapeOrder({ ...s, shape: active }), undefined, protectedShapes);
  return { ...s, tool, shape: null, done, activeOutlineIndex: undefined };
};

export const detachSketchLink = (s: SketchState): SketchState => s.association ? { ...s, association: undefined, associationDetached: true } : s;
