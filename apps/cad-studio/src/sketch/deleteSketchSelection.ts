import {
  constraintDimensionKey,
  constraintEntries,
  derivedPatternCircles,
  isSettled,
  patternsWithoutCircle,
  removeConstraint,
  removeLinearPattern,
  removeReferenceDimension,
  rulesWithoutCircle,
  samePick,
  sampleSegment,
  type Polygon,
  type SketchPick,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { detachSketchLink } from '../app/sketchControls';
import { getSketchProjectedRefs, pruneProjectedRefsForShapes, withSketchProjectedRefs } from './associativeProjection';
import { syncSketchAssociativePatterns } from './sketchPattern2d';

export interface DeleteSketchSelectionOptions {
  readonly inspectedConstraintId?: string | null;
  readonly selectedShapeIndices?: readonly number[];
}

export interface DeleteSketchSelectionResult {
  readonly changed: boolean;
  readonly next: SketchState;
}

export interface ScreenBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

type Project2D = (u: number, v: number) => readonly number[];

const CIRCLE_BOX_SAMPLES = 24;
const DEFAULT_POINT_PICK_PX = 9;
const DEFAULT_EDGE_PICK_PX = 7;

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pointInBox(p: readonly number[], box: ScreenBox): boolean {
  return p[0] >= box.left && p[0] <= box.right && p[1] >= box.top && p[1] <= box.bottom;
}

/** Exact Liang-Barsky segment-vs-AABB intersection check. */
function segmentIntersectsBox(a: readonly number[], b: readonly number[], box: ScreenBox): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const checks: readonly (readonly [number, number])[] = [
    [-dx, a[0] - box.left],
    [dx, box.right - a[0]],
    [-dy, a[1] - box.top],
    [dy, box.bottom - a[1]],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) <= 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function polylineMatchesBox(pts: readonly (readonly number[])[], box: ScreenBox, crossing: boolean): boolean {
  if (pts.length === 0) return false;
  if (!crossing) {
    return pts.every(p => pointInBox(p, box));
  }
  if (pts.some(p => pointInBox(p, box))) return true;
  for (let i = 0; i + 1 < pts.length; i++) {
    if (segmentIntersectsBox(pts[i], pts[i + 1], box)) return true;
  }
  return false;
}

function projectCircleRing(c: readonly [number, number], r: number, project: Project2D): (readonly number[])[] {
  const pts: (readonly number[])[] = [];
  for (let k = 0; k <= CIRCLE_BOX_SAMPLES; k++) {
    const theta = (k * Math.PI * 2) / CIRCLE_BOX_SAMPLES;
    pts.push(project(c[0] + r * Math.cos(theta), c[1] + r * Math.sin(theta)));
  }
  return pts;
}

/** Pick the nearest vertex or segment of an open polyline/arc (`!shape.closed`). */
export function pickOpenPolygon(
  shape: Polygon,
  project: Project2D,
  x: number,
  y: number,
  pointPx = DEFAULT_POINT_PICK_PX,
  edgePx = DEFAULT_EDGE_PICK_PX,
  outlinePath?: (index: number) => readonly (readonly number[])[],
): SketchPick | null {
  if (shape.closed || shape.points.length < 2) return null;
  let best: SketchPick | null = null;
  let bestD = pointPx;
  for (let i = 0; i < shape.points.length; i++) {
    const q = project(shape.points[i][0], shape.points[i][1]);
    const d = Math.hypot(q[0] - x, q[1] - y);
    if (d <= bestD) {
      bestD = d;
      best = { kind: 'point', i };
    }
  }
  if (best) return best;

  bestD = edgePx;
  for (let i = 0; i < shape.points.length - 1; i++) {
    const a = shape.points[i];
    const b = shape.points[i + 1];
    const pts = outlinePath
      ? outlinePath(i)
      : [...sampleSegment(a, b, shape.bulges?.[i] ?? 0, 16), b].map(p => project(p[0], p[1]));
    for (let k = 0; k + 1 < pts.length; k++) {
      const d = pointToSegmentDistance(x, y, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
      if (d <= bestD) {
        bestD = d;
        best = { kind: 'edge', i };
      }
    }
  }
  return best;
}

/**
 * Collects sketch picks inside (left→right window) or crossing (right→left) a screen-space marquee box.
 */
export function collectSketchBoxPicks(
  sketch: SketchState,
  shape: SketchShape | null,
  project: Project2D,
  box: ScreenBox,
  crossing: boolean,
  outlinePath?: (index: number) => readonly (readonly number[])[],
): SketchPick[] {
  const picks: SketchPick[] = [];
  const pushUnique = (pick: SketchPick) => {
    if (!picks.some(existing => samePick(existing, pick))) picks.push(pick);
  };

  if (shape?.kind === 'polygon' && shape.points.length >= 2) {
    const n = shape.points.length;
    const edgeCount = shape.closed ? n : n - 1;
    for (let i = 0; i < edgeCount; i++) {
      const a = shape.points[i];
      const b = shape.points[(i + 1) % n];
      const pts = outlinePath
        ? outlinePath(i)
        : [...sampleSegment(a, b, shape.bulges?.[i] ?? 0, 16), b].map(p => project(p[0], p[1]));
      if (polylineMatchesBox(pts, box, crossing)) {
        pushUnique({ kind: 'edge', i });
      }
    }
    if (isSettled(shape)) {
      (shape.circles ?? []).forEach((circle, i) => {
        if (circle.r > 0 && polylineMatchesBox(projectCircleRing(circle.c, circle.r, project), box, crossing)) {
          pushUnique({ kind: 'circle', i });
        }
      });
      derivedPatternCircles(shape).forEach(dc => {
        if (dc.r > 0 && polylineMatchesBox(projectCircleRing(dc.c, dc.r, project), box, crossing)) {
          pushUnique({ kind: 'pattern-circle', pattern: dc.patternId, i: dc.ordinal });
        }
      });
    }
  }

  (sketch.done ?? []).forEach((item, i) => {
    if (item.kind === 'circle' && item.r > 0) {
      if (polylineMatchesBox(projectCircleRing(item.c, item.r, project), box, crossing)) {
        pushUnique({ kind: 'circle', i, done: true });
      }
    }
  });

  return picks;
}

function pruneCircleExpressions(
  expressions: Readonly<Record<string, string>> | undefined,
  removedCircleIndex: number,
): Record<string, string> | undefined {
  if (!expressions) return undefined;
  const next: Record<string, string> = {};
  let kept = 0;
  for (const [key, value] of Object.entries(expressions)) {
    const circleMatch = key.match(/^(?:cdist|cdx|cdy|ec|ecg|cc|radc|diac)_?(\d+)(?:_(\d+))?$/);
    if (circleMatch) {
      const a = Number(circleMatch[1]);
      const b = circleMatch[2] !== undefined ? Number(circleMatch[2]) : null;
      if (a === removedCircleIndex || b === removedCircleIndex) continue;
    }
    next[key] = value;
    kept++;
  }
  return kept > 0 ? next : undefined;
}

function buildSurvivingChains(shape: Polygon, removedEdges: ReadonlySet<number>): Polygon[] {
  const n = shape.points.length;
  const edgeCount = shape.closed ? n : Math.max(0, n - 1);
  if (edgeCount === 0) return [];

  const runs: number[][] = [];
  if (shape.closed) {
    let firstRemoved = -1;
    for (let i = 0; i < edgeCount; i++) {
      if (removedEdges.has(i)) {
        firstRemoved = i;
        break;
      }
    }
    if (firstRemoved < 0) return [shape];
    let current: number[] = [];
    for (let step = 1; step <= edgeCount; step++) {
      const idx = (firstRemoved + step) % edgeCount;
      if (removedEdges.has(idx)) {
        if (current.length > 0) {
          runs.push(current);
          current = [];
        }
      } else {
        current.push(idx);
      }
    }
    if (current.length > 0) runs.push(current);
  } else {
    let current: number[] = [];
    for (let idx = 0; idx < edgeCount; idx++) {
      if (removedEdges.has(idx)) {
        if (current.length > 0) {
          runs.push(current);
          current = [];
        }
      } else {
        current.push(idx);
      }
    }
    if (current.length > 0) runs.push(current);
  }

  return runs.map(run => {
    const points: [number, number][] = run.map(e => [shape.points[e][0], shape.points[e][1]]);
    const endPoint = shape.points[(run[run.length - 1] + 1) % n];
    points.push([endPoint[0], endPoint[1]]);
    const bulges = run.map(e => shape.bulges?.[e] ?? 0);
    const hasBulge = bulges.some(b => Math.abs(b) > 1e-12);
    const beziers = run.map(e => {
      const seg = shape.beziers?.[e];
      return seg
        ? {
            cp1: [seg.cp1[0], seg.cp1[1]] as [number, number],
            cp2: [seg.cp2[0], seg.cp2[1]] as [number, number],
          }
        : null;
    });
    const hasBezier = beziers.some(Boolean);
    return {
      kind: 'polygon',
      points,
      closed: false,
      pending: false,
      ...(hasBulge ? { bulges } : {}),
      ...(hasBezier ? { beziers } : {}),
      ...(shape.construction ? { construction: true as const } : {}),
    };
  });
}

function extractStandaloneCircles(shape: Polygon): SketchShape[] {
  return (shape.circles ?? []).map((circle, idx) => {
    const id = shape.circleIds?.[idx];
    return {
      kind: 'circle',
      c: [circle.c[0], circle.c[1]],
      r: circle.r,
      ...(id ? { ids: [id] } : {}),
      ...(shape.construction ? { construction: true as const } : {}),
    };
  });
}

function findRemovableConstraintForDim(shape: Polygon, editDim: string): string | null {
  for (const entry of constraintEntries(shape)) {
    if (entry.removable && constraintDimensionKey(shape, entry.id) === editDim) {
      return entry.id;
    }
  }
  return null;
}

/** Whether pressing Delete/Backspace has a valid sketch target to remove. */
export function canDeleteSketchSelection(
  sketch: SketchState | null,
  inspectedConstraintId?: string | null,
  selectedShapeIndices?: readonly number[],
): boolean {
  if (!sketch || sketch.band) return false;
  if (inspectedConstraintId && isSettled(sketch.shape)) {
    if (constraintEntries(sketch.shape).some(e => e.id === inspectedConstraintId && e.removable)) {
      return true;
    }
  }
  if (sketch.editDim && !(sketch.picked?.length) && isSettled(sketch.shape)) {
    if (findRemovableConstraintForDim(sketch.shape, sketch.editDim)) return true;
    if (sketch.shape.references?.some(r => r.id === sketch.editDim)) return true;
  }
  if (sketch.picked?.length) return true;
  if (selectedShapeIndices && selectedShapeIndices.length > 0) return true;
  if (sketch.shape?.kind === 'polygon' && (sketch.shape.ellipse || sketch.shape.fromEllipse)) return true;
  if (sketch.shape && (!isSettled(sketch.shape) || sketch.tool !== 'select')) return true;
  return false;
}

/**
 * Deletes the currently selected sketch constraint, driving/reference dimension,
 * picked sketch entities (edges, points, attached/standalone circles, linear pattern copies),
 * or active non-settled shape. Cleans dangling constraints/dimensions and clears selection.
 */
export function deleteSketchSelection(
  sketch: SketchState,
  options: DeleteSketchSelectionOptions = {},
): DeleteSketchSelectionResult {
  if (sketch.band) return { changed: false, next: sketch };

  const inspectedId = options.inspectedConstraintId ?? null;
  if (inspectedId && isSettled(sketch.shape)) {
    const target = constraintEntries(sketch.shape).find(e => e.id === inspectedId && e.removable);
    if (target) {
      const nextShape = removeConstraint(sketch.shape, inspectedId);
      const removedKey = constraintDimensionKey(sketch.shape, inspectedId);
      const clearEditDim = Boolean(removedKey && sketch.editDim === removedKey);
      return {
        changed: true,
        next: {
          ...detachSketchLink(sketch),
          shape: nextShape,
          ...(clearEditDim ? { editDim: null } : {}),
        },
      };
    }
  }

  const picked = sketch.picked ?? [];

  // Active dimension deletion (when not typing in an editor and no entities are picked).
  if (sketch.editDim && picked.length === 0 && isSettled(sketch.shape)) {
    const constraintId = findRemovableConstraintForDim(sketch.shape, sketch.editDim);
    if (constraintId) {
      return {
        changed: true,
        next: {
          ...detachSketchLink(sketch),
          shape: removeConstraint(sketch.shape, constraintId),
          editDim: null,
        },
      };
    }
    if (sketch.shape.references?.some(r => r.id === sketch.editDim)) {
      return {
        changed: true,
        next: {
          ...detachSketchLink(sketch),
          shape: removeReferenceDimension(sketch.shape, sketch.editDim),
          editDim: null,
        },
      };
    }
  }

  // Selected entities deletion (multi-selection aware).
  if (picked.length > 0) {
    let nextShape: SketchShape | null = sketch.shape;
    let nextDone: SketchShape[] = [...(sketch.done ?? [])];
    let nextActiveIndex = sketch.activeOutlineIndex;
    let changed = false;

    // 1. Remove any picked pattern copies' linear pattern atomically.
    const patternIds = new Set<string>();
    for (const p of picked) {
      if (p.kind === 'pattern-circle' && p.pattern) patternIds.add(p.pattern);
    }
    if (patternIds.size > 0 && isSettled(nextShape)) {
      let poly: Polygon = nextShape;
      for (const patternId of patternIds) {
        const res = removeLinearPattern(poly, patternId, { dropReferencedConstraints: true });
        if (res.ok) {
          poly = res.shape;
          changed = true;
        }
      }
      nextShape = poly;
    }

    // 2. Remove any picked standalone shapes/lines/ellipses/circles in `done` (#680, #681).
    const doneRemoveIndices = new Set<number>();
    for (const p of picked) {
      if (p.done && Number.isInteger(p.i) && p.i >= 0 && p.i < nextDone.length) {
        doneRemoveIndices.add(p.i);
      }
    }
    if (doneRemoveIndices.size > 0) {
      nextDone = nextDone.filter((_, idx) => !doneRemoveIndices.has(idx));
      changed = true;
    }

    // 3. Remove any picked attached circles on `shape`.
    if (nextShape?.kind === 'polygon' && nextShape.circles?.length) {
      const circleCount = nextShape.circles.length;
      const attachedIndices = [...new Set(
        picked
          .filter(p => p.kind === 'circle' && !p.done && Number.isInteger(p.i) && p.i >= 0 && p.i < circleCount)
          .map(p => p.i),
      )].sort((a, b) => b - a);

      if (attachedIndices.length > 0) {
        let circles = [...nextShape.circles];
        let circleIds = nextShape.circleIds ? [...nextShape.circleIds] : undefined;
        let rules = nextShape.rules ? [...nextShape.rules] : undefined;
        let patterns = nextShape.patterns ? [...nextShape.patterns] : undefined;
        let expressions = nextShape.expressions;

        for (const j of attachedIndices) {
          circles = circles.filter((_, idx) => idx !== j);
          if (circleIds) circleIds = circleIds.filter((_, idx) => idx !== j);
          if (rules) rules = rulesWithoutCircle(rules, j);
          if (patterns) patterns = patternsWithoutCircle(patterns, j);
          expressions = pruneCircleExpressions(expressions, j);
        }

        const updated: Polygon = { ...nextShape };
        if (circles.length > 0) updated.circles = circles;
        else delete updated.circles;
        if (circleIds && circleIds.length === circles.length && circleIds.length > 0) updated.circleIds = circleIds;
        else delete updated.circleIds;
        if (rules && rules.length > 0) updated.rules = rules;
        else delete updated.rules;
        if (patterns && patterns.length > 0) updated.patterns = patterns;
        else delete updated.patterns;
        if (expressions) updated.expressions = expressions;
        else delete updated.expressions;

        nextShape = updated;
        changed = true;
      }
    }

    // 4. Remove picked outline edges and/or vertices (incident edges) on `shape`.
    if (nextShape?.kind === 'polygon' && nextShape.points.length >= 2) {
      const n = nextShape.points.length;
      const edgeCount = nextShape.closed ? n : n - 1;
      const removedEdges = new Set<number>();
      for (const p of picked) {
        if (p.done) continue;
        if (p.kind === 'edge' && Number.isInteger(p.i) && p.i >= 0 && p.i < edgeCount) {
          removedEdges.add(p.i);
        } else if (p.kind === 'point' && Number.isInteger(p.i) && p.i >= 0 && p.i < n) {
          if (nextShape.closed) {
            removedEdges.add((p.i - 1 + n) % n);
            removedEdges.add(p.i);
          } else {
            if (p.i > 0) removedEdges.add(p.i - 1);
            if (p.i < n - 1) removedEdges.add(p.i);
          }
        }
      }

      if (removedEdges.size > 0) {
        const survivingCircles = extractStandaloneCircles(nextShape);
        const chains = buildSurvivingChains(nextShape, removedEdges);
        if (survivingCircles.length > 0) {
          nextDone.push(...survivingCircles);
        }
        if (chains.length === 0) {
          nextShape = null;
          nextActiveIndex = undefined;
        } else {
          nextShape = chains[0];
          if (chains.length > 1) {
            nextDone.push(...chains.slice(1));
          }
          nextActiveIndex = undefined;
        }
        changed = true;
      }
    }

    if (!changed) return { changed: false, next: sketch };
    const remainingAfterPicked: SketchShape[] = [...nextDone, ...(nextShape ? [nextShape] : [])];
    const nextAfterPicked = withSketchProjectedRefs(
      {
        ...detachSketchLink(sketch),
        shape: nextShape,
        done: nextDone,
        activeOutlineIndex: nextActiveIndex,
        picked: [],
        editDim: null,
        selectedRegionIds: undefined,
      },
      pruneProjectedRefsForShapes(getSketchProjectedRefs(sketch), remainingAfterPicked),
    );
    return {
      changed: true,
      next: syncSketchAssociativePatterns(nextAfterPicked),
    };
  }

  // Object-mode selected shapes in Select tool (e.g. selected straight line or ellipse — #680, #681).
  const selectedIndices = options.selectedShapeIndices ?? [];
  if (selectedIndices.length > 0) {
    const doneCount = sketch.done?.length ?? 0;
    const canonical: SketchShape[] = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])];
    const activeCanonIdx = sketch.shape ? doneCount : -1;
    const valid = new Set(selectedIndices.filter(i => Number.isInteger(i) && i >= 0 && i < canonical.length));
    if (valid.size > 0) {
      const remaining = canonical.filter((_, idx) => !valid.has(idx));
      const nextShape = remaining.length > 0 ? remaining[remaining.length - 1] : null;
      const nextDone = remaining.length > 1 ? remaining.slice(0, -1) : [];
      const activeRemoved = activeCanonIdx >= 0 && valid.has(activeCanonIdx);
      const nextAfterSel = withSketchProjectedRefs(
        {
          ...detachSketchLink(sketch),
          shape: nextShape,
          done: nextDone,
          activeOutlineIndex: activeRemoved ? undefined : sketch.activeOutlineIndex,
          picked: [],
          editDim: null,
          selectedRegionIds: undefined,
        },
        pruneProjectedRefsForShapes(getSketchProjectedRefs(sketch), remaining),
      );
      return {
        changed: true,
        next: syncSketchAssociativePatterns(nextAfterSel),
      };
    }
  }

  // Active non-settled shape (rectangle, circle, slot, bezier, text, equation-curve, open polyline),
  // active ellipse (#680), or active shape immediately after drawing (non-select tool).
  const isActiveEllipse = sketch.shape?.kind === 'polygon' && Boolean(sketch.shape.ellipse || sketch.shape.fromEllipse);
  if (sketch.shape && (!isSettled(sketch.shape) || isActiveEllipse || sketch.tool !== 'select')) {
    const remainingAfterActive: SketchShape[] = [...(sketch.done ?? [])];
    const nextAfterActive = withSketchProjectedRefs(
      {
        ...detachSketchLink(sketch),
        shape: null,
        activeOutlineIndex: undefined,
        picked: [],
        editDim: null,
        selectedRegionIds: undefined,
      },
      pruneProjectedRefsForShapes(getSketchProjectedRefs(sketch), remainingAfterActive),
    );
    return {
      changed: true,
      next: syncSketchAssociativePatterns(nextAfterActive),
    };
  }

  return { changed: false, next: sketch };
}
