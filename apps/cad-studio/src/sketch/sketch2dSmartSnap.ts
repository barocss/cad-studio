import { type P2, type SketchShape } from '@barocss/cad-model/sketch';
import {
  MIN_DIM_MM,
  makeBounds,
  type Bounds2D,
  type TransformHandleId,
  type ModelPointSnapResult,
  type ModelSnapTarget2D,
  type ModelSnapTargetKind,
  type SmartAlignmentGuide,
  type SmartAlignmentSnapResult,
  round2,
} from './sketch2dTransformCore';
import { computeSelectionBounds, computeShapeBounds } from './sketch2dBoundsHitTest';

const MODEL_SNAP_KIND_PRIORITY: Readonly<Record<ModelSnapTargetKind, number>> = Object.freeze({
  centre: 0,
  end: 1,
  mid: 2,
  crossing: 3,
  quadrant: 4,
  origin: 5,
  calculated: 6,
});

const MODEL_SNAP_KIND_LABEL: Readonly<Record<ModelSnapTargetKind, string>> = Object.freeze({
  centre: '3D Center',
  end: '3D Corner',
  mid: '3D Midpoint',
  crossing: '3D Crossing',
  quadrant: '3D Quadrant',
  origin: 'Origin',
  calculated: '3D Point',
});

function dedupeModelTargets(raw: readonly ModelSnapTarget2D[] | undefined): ModelSnapTarget2D[] {
  if (!raw || raw.length === 0) return [];
  const sorted = [...raw].sort(
    (a, b) => (MODEL_SNAP_KIND_PRIORITY[a.kind] ?? 9) - (MODEL_SNAP_KIND_PRIORITY[b.kind] ?? 9),
  );
  const out: ModelSnapTarget2D[] = [];
  for (const item of sorted) {
    if (!Number.isFinite(item.point[0]) || !Number.isFinite(item.point[1])) continue;
    const dup = out.some(
      existing =>
        Math.abs(existing.point[0] - item.point[0]) <= 1e-3 &&
        Math.abs(existing.point[1] - item.point[1]) <= 1e-3,
    );
    if (!dup) out.push(item);
  }
  return out;
}

/**
 * Compute Inter-shape + Projected 3D Model Smart Alignment Snap Guides during Move or Resize
 * (`Select V`, #108, #149). Snaps Left / Center-X / Right and Top / Center-Y / Bottom against
 * all non-selected 2D shapes, projected 3D model vertices/hole centers/midpoints/edges, and
 * sketch origin (`X = 0`, `Y = 0`) within `tolMm`. Holding `⌘` (`suppress: true`) disables snap.
 */
export function computeSmartAlignmentSnap(
  movingBox: Bounds2D,
  otherBoxes: readonly Bounds2D[],
  tolMm: number,
  opts: {
    readonly suppress?: boolean;
    readonly includeOrigin?: boolean;
    readonly mode?: 'move' | 'scale';
    readonly handle?: TransformHandleId;
    readonly modelTargets?: readonly ModelSnapTarget2D[];
  } = {},
): SmartAlignmentSnapResult {
  if (opts.suppress || tolMm <= 0) {
    return { dx: 0, dy: 0, snappedBox: movingBox, guides: [], lockedPoints: [] };
  }
  const mode = opts.mode ?? 'move';
  const handle = opts.handle;
  interface SnapAxisTarget {
    readonly x: number;
    readonly y: number;
    readonly minY: number;
    readonly maxY: number;
    readonly minX: number;
    readonly maxX: number;
    readonly label: string;
    readonly priority: number;
    readonly modelTarget?: ModelSnapTarget2D;
  }
  const targets: SnapAxisTarget[] = [];
  if (opts.includeOrigin !== false) {
    targets.push({ x: 0, y: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, label: 'Origin', priority: 5 });
  }
  for (const ob of otherBoxes) {
    targets.push({ x: ob.minX, y: ob.minY, minX: ob.minX, maxX: ob.maxX, minY: ob.minY, maxY: ob.maxY, label: 'Edge', priority: 2 });
    targets.push({ x: ob.cx, y: ob.cy, minX: ob.minX, maxX: ob.maxX, minY: ob.minY, maxY: ob.maxY, label: 'Center', priority: 1 });
    targets.push({ x: ob.maxX, y: ob.maxY, minX: ob.minX, maxX: ob.maxX, minY: ob.minY, maxY: ob.maxY, label: 'Edge', priority: 2 });
  }
  const uniqueModelTargets = dedupeModelTargets(opts.modelTargets);
  for (const mt of uniqueModelTargets) {
    targets.push({
      x: mt.point[0],
      y: mt.point[1],
      minX: mt.point[0],
      maxX: mt.point[0],
      minY: mt.point[1],
      maxY: mt.point[1],
      label: MODEL_SNAP_KIND_LABEL[mt.kind] ?? '3D Point',
      priority: MODEL_SNAP_KIND_PRIORITY[mt.kind] ?? 6,
      modelTarget: mt,
    });
  }

  const xSources: { readonly val: number; readonly edge: 'minX' | 'cx' | 'maxX' }[] =
    mode === 'scale' && handle
      ? [
          ...(handle.includes('w') ? [{ val: movingBox.minX, edge: 'minX' as const }] : []),
          ...(handle.includes('e') ? [{ val: movingBox.maxX, edge: 'maxX' as const }] : []),
        ]
      : [
          { val: movingBox.minX, edge: 'minX' },
          { val: movingBox.cx, edge: 'cx' },
          { val: movingBox.maxX, edge: 'maxX' },
        ];

  const ySources: { readonly val: number; readonly edge: 'minY' | 'cy' | 'maxY' }[] =
    mode === 'scale' && handle
      ? [
          ...(handle.includes('s') ? [{ val: movingBox.minY, edge: 'minY' as const }] : []),
          ...(handle.includes('n') ? [{ val: movingBox.maxY, edge: 'maxY' as const }] : []),
        ]
      : [
          { val: movingBox.minY, edge: 'minY' },
          { val: movingBox.cy, edge: 'cy' },
          { val: movingBox.maxY, edge: 'maxY' },
        ];

  let bestX: {
    delta: number;
    targetX: number;
    minY: number;
    maxY: number;
    label: string;
    edge: 'minX' | 'cx' | 'maxX';
    priority: number;
    modelTarget?: ModelSnapTarget2D;
  } | null = null;
  for (const src of xSources) {
    for (const t of targets) {
      const delta = t.x - src.val;
      const absDelta = Math.abs(delta);
      if (
        absDelta <= tolMm &&
        (!bestX ||
          absDelta < Math.abs(bestX.delta) - 1e-4 ||
          (Math.abs(absDelta - Math.abs(bestX.delta)) <= 1e-4 && t.priority < bestX.priority))
      ) {
        bestX = {
          delta,
          targetX: t.x,
          minY: Math.min(movingBox.minY, t.minY),
          maxY: Math.max(movingBox.maxY, t.maxY),
          label: t.label,
          edge: src.edge,
          priority: t.priority,
          modelTarget: t.modelTarget,
        };
      }
    }
  }

  let bestY: {
    delta: number;
    targetY: number;
    minX: number;
    maxX: number;
    label: string;
    edge: 'minY' | 'cy' | 'maxY';
    priority: number;
    modelTarget?: ModelSnapTarget2D;
  } | null = null;
  for (const src of ySources) {
    for (const t of targets) {
      const delta = t.y - src.val;
      const absDelta = Math.abs(delta);
      if (
        absDelta <= tolMm &&
        (!bestY ||
          absDelta < Math.abs(bestY.delta) - 1e-4 ||
          (Math.abs(absDelta - Math.abs(bestY.delta)) <= 1e-4 && t.priority < bestY.priority))
      ) {
        bestY = {
          delta,
          targetY: t.y,
          minX: Math.min(movingBox.minX, t.minX),
          maxX: Math.max(movingBox.maxX, t.maxX),
          label: t.label,
          edge: src.edge,
          priority: t.priority,
          modelTarget: t.modelTarget,
        };
      }
    }
  }

  const dx = bestX ? round2(bestX.delta) : 0;
  const dy = bestY ? round2(bestY.delta) : 0;

  let snappedBox: Bounds2D;
  if (mode === 'scale') {
    const nextMinX = bestX && bestX.edge === 'minX' ? Math.min(bestX.targetX, movingBox.maxX - MIN_DIM_MM) : movingBox.minX;
    const nextMaxX = bestX && bestX.edge === 'maxX' ? Math.max(bestX.targetX, movingBox.minX + MIN_DIM_MM) : movingBox.maxX;
    const nextMinY = bestY && bestY.edge === 'minY' ? Math.min(bestY.targetY, movingBox.maxY - MIN_DIM_MM) : movingBox.minY;
    const nextMaxY = bestY && bestY.edge === 'maxY' ? Math.max(bestY.targetY, movingBox.minY + MIN_DIM_MM) : movingBox.maxY;
    snappedBox = makeBounds(nextMinX, nextMinY, nextMaxX, nextMaxY);
  } else {
    snappedBox = makeBounds(
      movingBox.minX + dx,
      movingBox.minY + dy,
      movingBox.maxX + dx,
      movingBox.maxY + dy,
    );
  }

  const guides: SmartAlignmentGuide[] = [];
  const lockedPoints: ModelSnapTarget2D[] = [];
  const pushLocked = (mt: ModelSnapTarget2D | undefined) => {
    if (!mt) return;
    const exists = lockedPoints.some(
      p => Math.abs(p.point[0] - mt.point[0]) <= 1e-3 && Math.abs(p.point[1] - mt.point[1]) <= 1e-3,
    );
    if (!exists) lockedPoints.push(mt);
  };

  if (bestX) {
    const loY = Math.min(snappedBox.minY, bestX.minY) - 6;
    const hiY = Math.max(snappedBox.maxY, bestX.maxY) + 6;
    guides.push({
      axis: 'x',
      value: round2(bestX.targetX),
      from: [round2(bestX.targetX), round2(loY)],
      to: [round2(bestX.targetX), round2(hiY)],
      label: bestX.label,
      ...(bestX.modelTarget ? { anchorPoint: bestX.modelTarget.point, sourceKind: bestX.modelTarget.kind } : {}),
    });
    pushLocked(bestX.modelTarget);
  }
  if (bestY) {
    const loX = Math.min(snappedBox.minX, bestY.minX) - 6;
    const hiX = Math.max(snappedBox.maxX, bestY.maxX) + 6;
    guides.push({
      axis: 'y',
      value: round2(bestY.targetY),
      from: [round2(loX), round2(bestY.targetY)],
      to: [round2(hiX), round2(bestY.targetY)],
      label: bestY.label,
      ...(bestY.modelTarget ? { anchorPoint: bestY.modelTarget.point, sourceKind: bestY.modelTarget.kind } : {}),
    });
    pushLocked(bestY.modelTarget);
  }
  return { dx, dy, snappedBox, guides, lockedPoints };
}

/**
 * Snap a 2D point (Pen placement, Path Edit vertex drag, Circle center, Slot endpoint) directly
 * to projected 3D model targets (#149):
 * 1. Direct 2D point-to-point magnet within `pointTolMm` (~6 CSS px), prioritizing 3D centers & corners.
 * 2. Otherwise independent X/Y alignment guides from projected 3D vertices & hole centers within `axisTolMm`.
 * Holding `⌘` (`suppress: true`) disables snapping cleanly.
 */
export function snapPointToModelTargets(
  rawPoint: P2,
  modelTargets: readonly ModelSnapTarget2D[] | undefined,
  pointTolMm: number,
  axisTolMm: number = pointTolMm * 0.85,
  suppress = false,
): ModelPointSnapResult {
  if (suppress || !modelTargets || modelTargets.length === 0 || !(pointTolMm > 0)) {
    return { point: rawPoint, snapped: false, guides: [], lockedPoints: [] };
  }
  const unique = dedupeModelTargets(modelTargets);

  // 1. Direct 2D point-to-point magnet
  let bestPt: { target: ModelSnapTarget2D; dist: number; priority: number } | null = null;
  for (const mt of unique) {
    const dist = Math.hypot(mt.point[0] - rawPoint[0], mt.point[1] - rawPoint[1]);
    const priority = MODEL_SNAP_KIND_PRIORITY[mt.kind] ?? 6;
    if (
      dist <= pointTolMm &&
      (!bestPt ||
        dist < bestPt.dist - 1e-4 ||
        (Math.abs(dist - bestPt.dist) <= 1e-4 && priority < bestPt.priority))
    ) {
      bestPt = { target: mt, dist, priority };
    }
  }
  if (bestPt) {
    const p: P2 = [round2(bestPt.target.point[0]), round2(bestPt.target.point[1])];
    const label = MODEL_SNAP_KIND_LABEL[bestPt.target.kind] ?? '3D Point';
    return {
      point: p,
      snapped: true,
      lockedPoints: [bestPt.target],
      guides: [
        {
          axis: 'x',
          value: p[0],
          from: [p[0], round2(p[1] - 8)],
          to: [p[0], round2(p[1] + 8)],
          label,
          anchorPoint: p,
          sourceKind: bestPt.target.kind,
        },
        {
          axis: 'y',
          value: p[1],
          from: [round2(p[0] - 8), p[1]],
          to: [round2(p[0] + 8), p[1]],
          label,
          anchorPoint: p,
          sourceKind: bestPt.target.kind,
        },
      ],
    };
  }

  // 2. X / Y alignment guides to projected 3D model vertices & centers
  let bestX: { target: ModelSnapTarget2D; dist: number; priority: number } | null = null;
  let bestY: { target: ModelSnapTarget2D; dist: number; priority: number } | null = null;
  for (const mt of unique) {
    const priority = MODEL_SNAP_KIND_PRIORITY[mt.kind] ?? 6;
    const dx = Math.abs(mt.point[0] - rawPoint[0]);
    if (
      dx <= axisTolMm &&
      (!bestX || dx < bestX.dist - 1e-4 || (Math.abs(dx - bestX.dist) <= 1e-4 && priority < bestX.priority))
    ) {
      bestX = { target: mt, dist: dx, priority };
    }
    const dy = Math.abs(mt.point[1] - rawPoint[1]);
    if (
      dy <= axisTolMm &&
      (!bestY || dy < bestY.dist - 1e-4 || (Math.abs(dy - bestY.dist) <= 1e-4 && priority < bestY.priority))
    ) {
      bestY = { target: mt, dist: dy, priority };
    }
  }

  if (!bestX && !bestY) {
    return { point: rawPoint, snapped: false, guides: [], lockedPoints: [] };
  }

  const outX = bestX ? round2(bestX.target.point[0]) : rawPoint[0];
  const outY = bestY ? round2(bestY.target.point[1]) : rawPoint[1];
  const guides: SmartAlignmentGuide[] = [];
  const lockedPoints: ModelSnapTarget2D[] = [];
  if (bestX) {
    guides.push({
      axis: 'x',
      value: outX,
      from: [outX, round2(Math.min(outY, bestX.target.point[1]) - 4)],
      to: [outX, round2(Math.max(outY, bestX.target.point[1]) + 4)],
      label: MODEL_SNAP_KIND_LABEL[bestX.target.kind] ?? '3D Point',
      anchorPoint: bestX.target.point,
      sourceKind: bestX.target.kind,
    });
    lockedPoints.push(bestX.target);
  }
  if (bestY) {
    guides.push({
      axis: 'y',
      value: outY,
      from: [round2(Math.min(outX, bestY.target.point[0]) - 4), outY],
      to: [round2(Math.max(outX, bestY.target.point[0]) + 4), outY],
      label: MODEL_SNAP_KIND_LABEL[bestY.target.kind] ?? '3D Point',
      anchorPoint: bestY.target.point,
      sourceKind: bestY.target.kind,
    });
    if (
      !lockedPoints.some(
        p =>
          Math.abs(p.point[0] - bestY.target.point[0]) <= 1e-3 &&
          Math.abs(p.point[1] - bestY.target.point[1]) <= 1e-3,
      )
    ) {
      lockedPoints.push(bestY.target);
    }
  }

  return { point: [outX, outY], snapped: true, guides, lockedPoints };
}

function formatBadgeDimMm(v: number): string {
  const abs = Math.abs(v);
  if (abs < 1) return String(Math.round(v * 1000) / 1000);
  if (abs < 10 && Math.abs(v * 10 - Math.round(v * 10)) > 1e-4) {
    return String(Math.round(v * 100) / 100);
  }
  return v.toFixed(1);
}

/** Crisp cobalt dimension badge label (`Ø 32.0 mm`, `W × H mm`, or `∠ 45.0°`). */
export function formatSelectionDimensionLabel(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  box: Bounds2D,
  activeRotationDeg: number | null = null,
): string {
  if (activeRotationDeg !== null) {
    return `∠ ${activeRotationDeg.toFixed(1)}°`;
  }
  if (selectedIndices.length === 1) {
    const single = shapes[selectedIndices[0]];
    if (single?.kind === 'circle') {
      return `Ø ${formatBadgeDimMm(single.r * 2)} mm`;
    }
  }
  return `${formatBadgeDimMm(box.width)} × ${formatBadgeDimMm(box.height)} mm`;
}

export const MIN_REGULAR_POLYGON_SIDES = 3;
export const MAX_REGULAR_POLYGON_SIDES = 64;
export const DEFAULT_REGULAR_POLYGON_SIDES = 6;

/** Clamps a regular-polygon side count into `[3, 64]` (default `6`) (#639). */
export function clampRegularPolygonSides(sides: number): number {
  if (!Number.isFinite(sides)) return DEFAULT_REGULAR_POLYGON_SIDES;
  return Math.max(MIN_REGULAR_POLYGON_SIDES, Math.min(MAX_REGULAR_POLYGON_SIDES, Math.round(sides)));
}

/**
 * Creates a closed CCW 2D regular N-gon (`sides` in `3..64`, default `6`) centered at `center` with
 * circumradius `radiusMm` and optional starting vertex angle `startAngleRad` (#1356, #639).
 */
export function createRegularPolygonShape(
  center: readonly [number, number] = [0, 0],
  radiusMm = 20,
  sides = DEFAULT_REGULAR_POLYGON_SIDES,
  startAngleRad = 0,
): Extract<SketchShape, { kind: 'polygon' }> {
  const n = clampRegularPolygonSides(sides);
  const r = Number.isFinite(radiusMm) && radiusMm > 1e-3 ? radiusMm : 20;
  const cx = Number.isFinite(center[0]) ? center[0] : 0;
  const cy = Number.isFinite(center[1]) ? center[1] : 0;
  const baseAngle = Number.isFinite(startAngleRad) ? startAngleRad : 0;
  const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
  const points: P2[] = [];
  for (let i = 0; i < n; i++) {
    const theta = baseAngle + (Math.PI * 2 * i) / n;
    points.push([round4(cx + Math.cos(theta) * r), round4(cy + Math.sin(theta) * r)]);
  }
  return {
    kind: 'polygon',
    points,
    closed: true,
    bulges: new Array(n).fill(0),
  };
}
