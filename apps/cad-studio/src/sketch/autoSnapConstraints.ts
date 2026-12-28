import type { P2, Polygon, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  getSketchGeometricConstraints,
  getSketchShapes,
  isShapeFixed,
  withSketchGeometricConstraints,
  type PersistedGeometricConstraint,
} from './sketch2dTransform';

const AXIS_TOL = 1e-4;
const COINCIDENT_TOL = 1e-3;
const MIN_SEG_LEN = 1e-4;

function ptDist(a: P2, b: P2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export interface LinePointAutoConstraintOptions {
  /** Active object-snap kind at click time (`origin`, `end`, `mid`, `centre`, etc.). */
  readonly snapKind?: string | null;
  /** When true (e.g. Shift held), skip auto-creating persistent constraints. */
  readonly suppressAutoConstraints?: boolean;
  /** True when placing an arc segment rather than a straight line segment. */
  readonly isArc?: boolean;
  /** True when this click closes the open chain back onto its first vertex. */
  readonly closing?: boolean;
}

/**
 * Applies persistent GCS constraints (`Origin` → `fix` at `[0, 0]`, `H` → `hv.h`, `V` → `hv.v`)
 * when placing a vertex in the Line / Polyline tool, while preserving all existing `hv`, `rules`,
 * `lengths`, `radii`, `expressions`, and `dimHints` on the open chain (#1589).
 */
export function applyLinePointAutoConstraints(
  open: Polygon | null,
  newPoint: P2,
  options: LinePointAutoConstraintOptions = {},
): Polygon {
  const { snapKind, suppressAutoConstraints = false, isArc = false, closing = false } = options;
  const prevPts = open ? open.points : [];
  const prevBulges = open?.bulges ?? prevPts.map(() => 0);

  // Refuse zero-length duplicate vertex pushes (e.g. double-click at same coordinate, #1538).
  if (
    !closing &&
    open &&
    prevPts.length > 0 &&
    Math.hypot(prevPts[prevPts.length - 1][0] - newPoint[0], prevPts[prevPts.length - 1][1] - newPoint[1]) < 1e-4
  ) {
    return open;
  }

  const nextPoints: P2[] = closing ? [...prevPts] : [...prevPts, [newPoint[0], newPoint[1]]];
  const nextBulges: number[] = closing ? [...prevBulges] : [...prevBulges, 0];

  const existingH = new Set<number>(open?.hv?.h ?? []);
  const existingV = new Set<number>(open?.hv?.v ?? []);
  const nextRules: NonNullable<Polygon['rules']>[number][] = open?.rules ? [...open.rules] : [];

  if (!suppressAutoConstraints) {
    // 1. Origin snap → persistent Fix constraint at (0, 0) on the placed vertex
    const newVertexIdx = closing ? 0 : prevPts.length;
    if (
      snapKind === 'origin'
      && Math.hypot(newPoint[0], newPoint[1]) <= COINCIDENT_TOL
      && !nextRules.some(r => r.kind === 'fix' && r.point === newVertexIdx)
    ) {
      nextRules.push({ kind: 'fix', point: newVertexIdx, at: [0, 0] });
    }

    // 2. Horizontal / Vertical auto-constraint on the newly completed straight segment
    if (!isArc && prevPts.length >= 1) {
      const segIdx = prevPts.length - 1;
      const a = prevPts[segIdx]!;
      const b = closing ? prevPts[0]! : newPoint;
      const dx = Math.abs(b[0] - a[0]);
      const dy = Math.abs(b[1] - a[1]);
      if (dy <= AXIS_TOL && dx > MIN_SEG_LEN) {
        existingH.add(segIdx);
        existingV.delete(segIdx);
      } else if (dx <= AXIS_TOL && dy > MIN_SEG_LEN) {
        existingV.add(segIdx);
        existingH.delete(segIdx);
      }
    }
  }

  const hasHv = existingH.size > 0 || existingV.size > 0;
  const base: Polygon = open
    ? { ...open, points: nextPoints, closed: closing, bulges: nextBulges, pending: isArc }
    : { kind: 'polygon', points: nextPoints, closed: closing, bulges: nextBulges, pending: isArc };

  return {
    ...base,
    ...(hasHv ? { hv: { h: [...existingH].sort((a, b) => a - b), v: [...existingV].sort((a, b) => a - b) } } : {}),
    ...(nextRules.length > 0 ? { rules: nextRules } : {}),
  };
}

function collectShapeEndpoints(shape: SketchShape): P2[] {
  if (shape.kind === 'polygon') return shape.points.map(p => [p[0], p[1]] as P2);
  if (shape.kind === 'rectangle') {
    const [x0, y0] = shape.a;
    const [x1, y1] = shape.b;
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }
  if (shape.kind === 'slot') return [[shape.a[0], shape.a[1]], [shape.b[0], shape.b[1]]];
  if (shape.kind === 'circle') return [[shape.c[0], shape.c[1]]];
  return [];
}

function collectShapeMidpoints(shape: SketchShape): P2[] {
  const mids: P2[] = [];
  if (shape.kind === 'polygon' && shape.points.length >= 2) {
    const n = shape.points.length;
    const segCount = shape.closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      if (Math.abs(shape.bulges?.[i] ?? 0) > 1e-6) continue;
      const a = shape.points[i]!;
      const b = shape.points[(i + 1) % n]!;
      mids.push([(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]);
    }
  } else if (shape.kind === 'rectangle') {
    const [x0, y0] = shape.a;
    const [x1, y1] = shape.b;
    mids.push([(x0 + x1) * 0.5, y0], [x1, (y0 + y1) * 0.5], [(x0 + x1) * 0.5, y1], [x0, (y0 + y1) * 0.5]);
  }
  return mids;
}

/**
 * Attaches persistent cross-shape `coincident` (End snap) or `midpoint` (Middle snap) GCS
 * constraints onto `sketch` when a newly placed vertex snaps onto another shape's endpoint
 * or segment midpoint (#1589).
 */
export function attachAutoSnapGeometricConstraints(
  sketch: SketchState,
  targetShape: SketchShape,
  snappedPoint: P2,
  snapKind: string | null | undefined,
  suppressAutoConstraints = false,
): SketchState {
  if (suppressAutoConstraints || (snapKind !== 'end' && snapKind !== 'mid')) {
    return sketch;
  }
  const allShapes = getSketchShapes(sketch);
  const targetIdx = allShapes.indexOf(targetShape);
  if (targetIdx < 0) return sketch;

  const existing = getSketchGeometricConstraints(sketch);
  const kind = snapKind === 'end' ? 'coincident' : 'midpoint';
  const added: PersistedGeometricConstraint[] = [];

  for (let i = 0; i < allShapes.length; i++) {
    if (i === targetIdx) continue;
    const other = allShapes[i]!;
    const pts = snapKind === 'end' ? collectShapeEndpoints(other) : collectShapeMidpoints(other);
    const matched = pts.some(p => ptDist(p, snappedPoint) <= COINCIDENT_TOL);
    if (!matched) continue;
    const pair: readonly number[] = i < targetIdx ? [i, targetIdx] : [targetIdx, i];
    const alreadyExists = existing.some(
      c => c.kind === kind && c.shapeIndices.length === 2 && c.shapeIndices[0] === pair[0] && c.shapeIndices[1] === pair[1],
    );
    if (alreadyExists) continue;
    added.push(
      Object.freeze({
        id: `auto-${kind}-${pair[0]}-${pair[1]}-${existing.length + added.length}`,
        kind,
        shapeIndices: Object.freeze([...pair]),
      }),
    );
  }

  if (added.length === 0) return sketch;
  return withSketchGeometricConstraints(sketch, [...existing, ...added]);
}

/**
 * Propagates a vertex drag from `oldPoint` to `newPoint` on `draggedShapeIndex` to any
 * sibling shape linked by a persistent `coincident` constraint whose vertex coincides with
 * `oldPoint`, so dragging a shared endpoint moves both connected lines together (#1589).
 */
export function propagateCoincidentEndpointDrag(
  shapes: readonly SketchShape[],
  draggedShapeIndex: number,
  oldPoint: P2,
  newPoint: P2,
  constraints: readonly PersistedGeometricConstraint[],
): SketchShape[] {
  if (ptDist(oldPoint, newPoint) < 1e-9 || constraints.length === 0) {
    return [...shapes];
  }
  const linkedIndices = new Set<number>();
  for (const c of constraints) {
    if (c.kind !== 'coincident') continue;
    if (!c.shapeIndices.includes(draggedShapeIndex)) continue;
    for (const idx of c.shapeIndices) {
      if (idx !== draggedShapeIndex && idx >= 0 && idx < shapes.length) {
        linkedIndices.add(idx);
      }
    }
  }
  if (linkedIndices.size === 0) return [...shapes];

  return shapes.map((sh, idx) => {
    if (!linkedIndices.has(idx) || isShapeFixed(sh)) return sh;
    if (sh.kind !== 'polygon' || sh.points.length < 2) return sh;
    let changed = false;
    const movedIndices = new Set<number>();
    const nextPts: P2[] = sh.points.map((p, ptIdx) => {
      if (ptDist(p, oldPoint) <= COINCIDENT_TOL) {
        const isPtFixed = Boolean(sh.rules?.some(r => r.kind === 'fix' && r.point === ptIdx));
        if (!isPtFixed) {
          changed = true;
          movedIndices.add(ptIdx);
          return [newPoint[0], newPoint[1]] as P2;
        }
      }
      return [p[0], p[1]] as P2;
    });
    if (!changed) return sh;
    // Preserve cubic Bézier control handles anchored to moved shared vertices (#1670).
    let nextBeziers = sh.beziers;
    if (sh.beziers?.some(Boolean)) {
      const n = sh.points.length;
      const dx = newPoint[0] - oldPoint[0];
      const dy = newPoint[1] - oldPoint[1];
      nextBeziers = sh.beziers.map((bez, edgeIdx) => {
        if (!bez) return bez;
        const endIdx = sh.closed ? (edgeIdx + 1) % n : edgeIdx + 1;
        const moveStart = movedIndices.has(edgeIdx);
        const moveEnd = endIdx < n && movedIndices.has(endIdx);
        if (!moveStart && !moveEnd) return bez;
        return {
          ...bez,
          cp1: moveStart ? [bez.cp1[0] + dx, bez.cp1[1] + dy] : bez.cp1,
          cp2: moveEnd ? [bez.cp2[0] + dx, bez.cp2[1] + dy] : bez.cp2,
        };
      });
    }
    return { ...sh, points: nextPts, ...(nextBeziers ? { beziers: nextBeziers } : {}) };
  });
}
