import {
  diagnoseSketchWithGcs,
  isSettled,
  solveShape,
  type GcsSketchDiagnostics,
  type GcsVertexFreedom,
  type SketchPick,
  type SketchShape,
  type SketchState,
  type SolveResult,
} from '@barocss/cad-model/sketch';
import { ellipseMatches } from '@barocss/cad-model/sketch/ellipse';

import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { computeLargePolygonDecomposedDof } from './flipSafeDimension';
import { classifyOpenEndBoundaryContact } from './openEnds';
import {
  getSketchGeometricConstraints,
  getSketchShapes,
  isShapeFixed,
} from './sketch2dTransform';

function formatDofSummaryLabel(status: SketchDofStatus, dof: number, redundantCount = 0): string {
  const locale = loadStudioLocale();
  if (status === 'over-constrained') {
    return redundantCount > 0
      ? studioT(locale, 'sketch.dof.overConstrainedCount', { count: redundantCount })
      : studioT(locale, 'sketch.dof.overConstrained');
  }
  if (status === 'fully-constrained' || dof === 0) {
    return studioT(locale, 'sketch.dof.fullyDefined');
  }
  return studioT(locale, 'sketch.dof.underDefined', { count: dof });
}

export type SketchDofStatus = 'fully-constrained' | 'under-constrained' | 'over-constrained';

export interface SketchMobilitySnapshot {
  readonly points: readonly number[];
  readonly edges: readonly number[];
  readonly directions: readonly { readonly point: number; readonly motion: SketchPointMotionLike | null }[];
  readonly circleDirections?: readonly { readonly circle: number; readonly motion: SketchPointMotionLike | null }[];
}

export type SketchPointMotionLike =
  | { readonly dimension: 0 }
  | { readonly dimension: 1; readonly direction: readonly [number, number] }
  | { readonly dimension: 2 };

export type SketchZoomBounds2D = readonly [readonly [number, number], readonly [number, number]];

export interface SketchDofItem {
  readonly id: string;
  readonly kind: 'point' | 'edge' | 'circle' | 'conflict';
  readonly label: string;
  readonly detail: string;
  readonly pick?: SketchPick;
  readonly constraintId?: string;
  readonly bounds?: SketchZoomBounds2D;
}

export interface SketchDofReport {
  readonly status: SketchDofStatus;
  readonly dof: number;
  readonly redundantCount: number;
  readonly summaryLabel: string;
  readonly items: readonly SketchDofItem[];
  readonly conflictIds: readonly string[];
}

export interface BuildSketchDofReportInput {
  readonly shape: SketchShape | null;
  readonly solved: SolveResult | null;
  readonly gcsDiagnostics?: GcsSketchDiagnostics | null;
  readonly mobility?: SketchMobilitySnapshot | null;
  readonly conflictIds?: readonly string[];
}

const DEFAULT_MIN_ZOOM_SPAN_MM = 24;
const EDGE_ZOOM_PADDING_FACTOR = 1.8;
const CIRCLE_ZOOM_PADDING_FACTOR = 1.6;
const AXIS_ALIGNMENT_TOL = 0.15;

const EMPTY_ITEMS: readonly SketchDofItem[] = Object.freeze([]);
const EMPTY_STRINGS: readonly string[] = Object.freeze([]);

function formatDirectionVec(dx: number, dy: number): string {
  const locale = loadStudioLocale();
  if (Math.abs(dy) < AXIS_ALIGNMENT_TOL) return studioT(locale, 'sketch.dof.slidesAlongX');
  if (Math.abs(dx) < AXIS_ALIGNMENT_TOL) return studioT(locale, 'sketch.dof.slidesAlongY');
  const deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
  return studioT(locale, 'sketch.dof.slidesAlongDeg', { deg });
}

export function formatVertexFreedomDetail(vertex: GcsVertexFreedom): string {
  const locale = loadStudioLocale();
  if (vertex.freeDof >= 2) return studioT(locale, 'sketch.dof.freeXY');
  if (vertex.freeDof === 1 && vertex.freeDirections.length > 0) {
    const [dx, dy] = vertex.freeDirections[0];
    return studioT(locale, 'sketch.dof.oneDofDir', { dir: formatDirectionVec(dx, dy) });
  }
  return studioT(locale, 'sketch.dof.oneDof');
}

function formatMotionDetail(motion: SketchPointMotionLike | null | undefined): string {
  const locale = loadStudioLocale();
  if (!motion || motion.dimension === 0) return studioT(locale, 'sketch.dof.movable');
  if (motion.dimension === 2) return studioT(locale, 'sketch.dof.freeXY');
  const [dx, dy] = motion.direction;
  return studioT(locale, 'sketch.dof.oneDofDir', { dir: formatDirectionVec(dx, dy) });
}

function expandZoomBox(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  minSpanMm: number,
  paddingFactor: number,
): SketchZoomBounds2D | null {
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rawW = Math.max(0, maxX - minX);
  const rawH = Math.max(0, maxY - minY);
  const halfW = Math.max(minSpanMm / 2, (rawW * paddingFactor) / 2);
  const halfH = Math.max(minSpanMm / 2, (rawH * paddingFactor) / 2);
  return Object.freeze([
    Object.freeze([cx - halfW, cy - halfH] as const),
    Object.freeze([cx + halfW, cy + halfH] as const),
  ] as const);
}

/** Compute a padded 2D sketch-plane zoom box around a sketch pick (point, edge, or circle). */
export function sketchEntityZoomBounds(
  shape: SketchShape | null,
  pick: SketchPick,
  minSpanMm = DEFAULT_MIN_ZOOM_SPAN_MM,
): SketchZoomBounds2D | null {
  if (!shape) return null;
  if (shape.kind === 'polygon') {
    const pts = shape.points;
    if (pick.kind === 'point') {
      const p = pts[pick.i];
      if (!p) return null;
      return expandZoomBox(p[0], p[1], p[0], p[1], minSpanMm, 1);
    }
    if (pick.kind === 'edge') {
      const a = pts[pick.i];
      const b = pts[(pick.i + 1) % pts.length];
      if (!a || !b) return null;
      return expandZoomBox(
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
        minSpanMm,
        EDGE_ZOOM_PADDING_FACTOR,
      );
    }
    if (pick.kind === 'circle') {
      const circle = shape.circles?.[pick.i];
      if (!circle) return null;
      return expandZoomBox(
        circle.c[0] - circle.r,
        circle.c[1] - circle.r,
        circle.c[0] + circle.r,
        circle.c[1] + circle.r,
        minSpanMm,
        CIRCLE_ZOOM_PADDING_FACTOR,
      );
    }
    return null;
  }
  if (shape.kind === 'rectangle') {
    if (!shape.a || !shape.b) return null;
    const x0 = Math.min(shape.a[0], shape.b[0]);
    const x1 = Math.max(shape.a[0], shape.b[0]);
    const y0 = Math.min(shape.a[1], shape.b[1]);
    const y1 = Math.max(shape.a[1], shape.b[1]);
    const corners: readonly (readonly [number, number])[] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
    if (pick.kind === 'point') {
      const p = corners[pick.i];
      if (!p) return expandZoomBox(x0, y0, x1, y1, minSpanMm, CIRCLE_ZOOM_PADDING_FACTOR);
      return expandZoomBox(p[0], p[1], p[0], p[1], minSpanMm, 1);
    }
    if (pick.kind === 'edge') {
      const a = corners[pick.i % 4];
      const b = corners[(pick.i + 1) % 4];
      return expandZoomBox(
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
        minSpanMm,
        EDGE_ZOOM_PADDING_FACTOR,
      );
    }
    return expandZoomBox(x0, y0, x1, y1, minSpanMm, CIRCLE_ZOOM_PADDING_FACTOR);
  }
  if (shape.kind === 'circle') {
    if (!shape.c || !Number.isFinite(shape.r)) return null;
    return expandZoomBox(
      shape.c[0] - shape.r,
      shape.c[1] - shape.r,
      shape.c[0] + shape.r,
      shape.c[1] + shape.r,
      minSpanMm,
      CIRCLE_ZOOM_PADDING_FACTOR,
    );
  }
  if (shape.kind === 'slot') {
    if (!shape.a || !shape.b || !Number.isFinite(shape.r)) return null;
    return expandZoomBox(
      Math.min(shape.a[0], shape.b[0]) - shape.r,
      Math.min(shape.a[1], shape.b[1]) - shape.r,
      Math.max(shape.a[0], shape.b[0]) + shape.r,
      Math.max(shape.a[1], shape.b[1]) + shape.r,
      minSpanMm,
      CIRCLE_ZOOM_PADDING_FACTOR,
    );
  }
  return null;
}

/** Build a clickable Sketch Constraint / DOF diagnostic report for the active sketch shape. */
export function buildSketchDofReport({
  shape,
  solved,
  gcsDiagnostics,
  mobility,
  conflictIds,
}: BuildSketchDofReportInput): SketchDofReport | null {
  if (!shape) return null;

  const mergedConflictIds = Array.from(new Set([
    ...(conflictIds ?? EMPTY_STRINGS),
    ...(gcsDiagnostics?.minimalConflictingIds ?? EMPTY_STRINGS),
  ]));

  if (!solved) {
    // A dimHint like `"60"` or `"width"` represents a driving dimension; `"(60)"` is a read-only driven reference (#1463).
    const hasDrivingDimHint = (hint: string | undefined): boolean => {
      if (typeof hint !== 'string') return false;
      const trimmed = hint.trim();
      return trimmed.length > 0 && !(trimmed.startsWith('(') && trimmed.endsWith(')'));
    };
    // Non-settled primitive shapes (rectangle / circle / slot) still expose clickable geometry bounds for framing.
    if (shape.kind === 'rectangle') {
      const fixed = isShapeFixed(shape);
      const hasW = Boolean(shape.expressions?.width) || hasDrivingDimHint(shape.dimHints?.width);
      const hasH = Boolean(shape.expressions?.height) || hasDrivingDimHint(shape.dimHints?.height);
      const rectDof = Math.max(0, 4 - (fixed ? 2 : 0) - (hasW ? 1 : 0) - (hasH ? 1 : 0));
      const items: SketchDofItem[] = [];
      const locale = loadStudioLocale();
      if (!fixed) {
        items.push(Object.freeze({
          id: 'point:0',
          kind: 'point',
          label: studioT(locale, 'sketch.dof.corner1'),
          detail: studioT(locale, 'sketch.dof.freePositionXY'),
          pick: { kind: 'point', i: 0 } as SketchPick,
          bounds: sketchEntityZoomBounds(shape, { kind: 'point', i: 0 }) ?? undefined,
        }));
      }
      if (!hasW) {
        items.push(Object.freeze({
          id: 'edge:0',
          kind: 'edge',
          label: studioT(locale, 'sketch.dof.widthEdge'),
          detail: studioT(locale, 'sketch.dof.setWidthDim'),
          pick: { kind: 'edge', i: 0 } as SketchPick,
          bounds: sketchEntityZoomBounds(shape, { kind: 'edge', i: 0 }) ?? undefined,
        }));
      }
      if (!hasH) {
        items.push(Object.freeze({
          id: 'edge:1',
          kind: 'edge',
          label: studioT(locale, 'sketch.dof.heightEdge'),
          detail: studioT(locale, 'sketch.dof.setHeightDim'),
          pick: { kind: 'edge', i: 1 } as SketchPick,
          bounds: sketchEntityZoomBounds(shape, { kind: 'edge', i: 1 }) ?? undefined,
        }));
      }
      return Object.freeze({
        status: rectDof === 0 ? 'fully-constrained' : 'under-constrained',
        dof: rectDof,
        redundantCount: 0,
        summaryLabel: formatDofSummaryLabel(rectDof === 0 ? 'fully-constrained' : 'under-constrained', rectDof),
        items: Object.freeze(items),
        conflictIds: EMPTY_STRINGS,
      });
    }
    if (shape.kind === 'circle') {
      const locale = loadStudioLocale();
      const fixed = isShapeFixed(shape);
      const hasDiam = Boolean(shape.expressions?.diameter) || hasDrivingDimHint(shape.dimHints?.diameter);
      const circleDof = Math.max(0, 3 - (fixed ? 2 : 0) - (hasDiam ? 1 : 0));
      const bounds = sketchEntityZoomBounds(shape, { kind: 'circle', i: 0 }) ?? undefined;
      return Object.freeze({
        status: circleDof === 0 ? 'fully-constrained' : 'under-constrained',
        dof: circleDof,
        redundantCount: 0,
        summaryLabel: formatDofSummaryLabel(circleDof === 0 ? 'fully-constrained' : 'under-constrained', circleDof),
        items: circleDof === 0
          ? EMPTY_ITEMS
          : Object.freeze([
              Object.freeze({
                id: 'circle:0',
                kind: 'circle',
                label: studioT(locale, 'sketch.dof.circleLabel', { index: 1 }),
                detail: studioT(locale, 'sketch.dof.circleDetail'),
                pick: { kind: 'circle', i: 0 } as SketchPick,
                bounds,
              }),
            ]),
        conflictIds: EMPTY_STRINGS,
      });
    }
    if (shape.kind === 'slot') {
      const locale = loadStudioLocale();
      const fixed = isShapeFixed(shape);
      const hasLen = Boolean(shape.expressions?.length) || hasDrivingDimHint(shape.dimHints?.length);
      const hasWidth = Boolean(shape.expressions?.width) || hasDrivingDimHint(shape.dimHints?.width);
      const slotDof = Math.max(0, 4 - (fixed ? 2 : 0) - (hasLen ? 1 : 0) - (hasWidth ? 1 : 0));
      const bounds = sketchEntityZoomBounds(shape, { kind: 'edge', i: 0 }) ?? undefined;
      return Object.freeze({
        status: slotDof === 0 ? 'fully-constrained' : 'under-constrained',
        dof: slotDof,
        redundantCount: 0,
        summaryLabel: formatDofSummaryLabel(slotDof === 0 ? 'fully-constrained' : 'under-constrained', slotDof),
        items: slotDof === 0
          ? EMPTY_ITEMS
          : Object.freeze([
              Object.freeze({
                id: 'edge:0',
                kind: 'edge',
                label: studioT(locale, 'sketch.dof.slotLabel'),
                detail: studioT(locale, 'sketch.dof.slotDetail'),
                pick: { kind: 'edge', i: 0 } as SketchPick,
                bounds,
              }),
            ]),
        conflictIds: EMPTY_STRINGS,
      });
    }
    // Open contours (open polyline / cubic Bézier): return a unified DOF report
    // subtracting explicit constraints (Fix, H/V, Lengths, Radii, Rules) so applying constraints
    // truthfully reduces DOF instead of staying stuck at `count * 2` (#93, #2D-7).
    if (shape.kind === 'bezier' || (shape.kind === 'polygon' && (!shape.closed || shape.pending))) {
      const count = shape.kind === 'bezier' ? shape.poles.length : Math.max(1, shape.points.length);
      let openDof = count * 2;
      if (isShapeFixed(shape)) {
        openDof = 0;
      } else if (shape.kind === 'polygon') {
        const hvCount = (shape.hv?.h?.length ?? 0) + (shape.hv?.v?.length ?? 0);
        const lenCount = Object.keys(shape.lengths ?? {}).length;
        const radCount = Object.keys(shape.radii ?? {}).length;
        const ruleDof = (shape.rules ?? []).reduce(
          (sum, rule) => sum + (rule.kind === 'fix' ? 2 : 1),
          0,
        );
        openDof = Math.max(0, openDof - hvCount - lenCount - radCount - ruleDof);
      }
      return Object.freeze({
        status: openDof === 0 ? 'fully-constrained' : 'under-constrained',
        dof: openDof,
        redundantCount: 0,
        summaryLabel: formatDofSummaryLabel(openDof === 0 ? 'fully-constrained' : 'under-constrained', openDof),
        items: EMPTY_ITEMS,
        conflictIds: EMPTY_STRINGS,
      });
    }
    return null;
  }

  if (!solved.ok) {
    const locale = loadStudioLocale();
    const items: SketchDofItem[] = mergedConflictIds.map(cid => Object.freeze({
      id: `conflict:${cid}`,
      kind: 'conflict' as const,
      label: studioT(locale, 'sketch.dof.conflictItem', { id: cid }),
      detail: studioT(locale, 'sketch.dof.conflictDetail'),
      constraintId: cid,
    }));
    return Object.freeze({
      status: 'over-constrained',
      dof: 0,
      redundantCount: Math.max(1, mergedConflictIds.length),
      summaryLabel: formatDofSummaryLabel('over-constrained', 0, mergedConflictIds.length),
      items: Object.freeze(items),
      conflictIds: Object.freeze(mergedConflictIds),
    });
  }

  const redundantCount = solved.diagnostics?.redundantRows
    ?? (solved.rows !== undefined ? Math.max(0, solved.rows - solved.rank) : 0);
  const dof = Math.max(0, solved.dof);

  const items: SketchDofItem[] = [];
  const seen = new Set<string>();

  for (const cid of mergedConflictIds) {
    const id = `conflict:${cid}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push(Object.freeze({
      id,
      kind: 'conflict',
      label: `Conflict ${cid}`,
      detail: 'Redundant or conflicting constraint',
      constraintId: cid,
    }));
  }

  // 1. Nullspace vertex freedoms from GCS solver diagnostics (most precise per-point DOF)
  if (gcsDiagnostics) {
    for (const v of gcsDiagnostics.vertexFreedoms) {
      if (v.status !== 'under-constrained') continue;
      const id = `point:${v.pointIndex}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const pick: SketchPick = { kind: 'point', i: v.pointIndex };
      items.push(Object.freeze({
        id,
        kind: 'point',
        label: studioT(loadStudioLocale(), 'sketch.dof.pointLabel', { index: v.pointIndex + 1 }),
        detail: formatVertexFreedomDetail(v),
        pick,
        bounds: sketchEntityZoomBounds(shape, pick) ?? undefined,
      }));
    }
  }

  // 2. First-order mobility points, edges, and inner circles (adds movable curves/edges + fallback points)
  if (mobility) {
    for (const pointIdx of mobility.points) {
      const id = `point:${pointIdx}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const pick: SketchPick = { kind: 'point', i: pointIdx };
      const motion = mobility.directions.find(d => d.point === pointIdx)?.motion;
      items.push(Object.freeze({
        id,
        kind: 'point',
        label: studioT(loadStudioLocale(), 'sketch.dof.pointLabel', { index: pointIdx + 1 }),
        detail: formatMotionDetail(motion),
        pick,
        bounds: sketchEntityZoomBounds(shape, pick) ?? undefined,
      }));
    }
    for (const edgeIdx of mobility.edges) {
      const id = `edge:${edgeIdx}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const pick: SketchPick = { kind: 'edge', i: edgeIdx };
      const isArc = shape.kind === 'polygon' && Boolean(shape.bulges?.[edgeIdx]);
      items.push(Object.freeze({
        id,
        kind: 'edge',
        label: isArc ? `Arc ${edgeIdx + 1}` : `Edge ${edgeIdx + 1}`,
        detail: isArc ? 'under-constrained arc' : 'under-constrained segment',
        pick,
        bounds: sketchEntityZoomBounds(shape, pick) ?? undefined,
      }));
    }
    for (const circleEntry of mobility.circleDirections ?? []) {
      const id = `circle:${circleEntry.circle}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const pick: SketchPick = { kind: 'circle', i: circleEntry.circle };
      items.push(Object.freeze({
        id,
        kind: 'circle',
        label: `Circle ${circleEntry.circle + 1}`,
        detail: formatMotionDetail(circleEntry.motion),
        pick,
        bounds: sketchEntityZoomBounds(shape, pick) ?? undefined,
      }));
    }
  }

  // Fallback: if DOF > 0 on a polygon but GCS & mobility produced no items, expose polygon edges so user can still click-zoom.
  if (dof > 0 && items.length === 0 && shape.kind === 'polygon') {
    const locale = loadStudioLocale();
    const edgeCount = shape.closed ? shape.points.length : Math.max(0, shape.points.length - 1);
    for (let i = 0; i < edgeCount; i++) {
      const hasDim = shape.bulges?.[i] ? shape.radii?.[i] !== undefined : shape.lengths?.[i] !== undefined;
      if (hasDim) continue;
      const pick: SketchPick = { kind: 'edge', i };
      items.push(Object.freeze({
        id: `edge:${i}`,
        kind: 'edge',
        label: shape.bulges?.[i]
          ? studioT(locale, 'sketch.dof.arcLabel', { index: i + 1 })
          : studioT(locale, 'sketch.dof.edgeLabel', { index: i + 1 }),
        detail: studioT(locale, 'sketch.dof.unconstrainedCurve'),
        pick,
        bounds: sketchEntityZoomBounds(shape, pick) ?? undefined,
      }));
    }
  }

  const status: SketchDofStatus = redundantCount > 0 || mergedConflictIds.length > 0
    ? 'over-constrained'
    : dof === 0
      ? 'fully-constrained'
      : 'under-constrained';

  const summaryLabel = formatDofSummaryLabel(status, dof, Math.max(redundantCount, mergedConflictIds.length));

  return Object.freeze({
    status,
    dof,
    redundantCount,
    summaryLabel,
    items: items.length > 0 ? Object.freeze(items) : EMPTY_ITEMS,
    conflictIds: mergedConflictIds.length > 0 ? Object.freeze(mergedConflictIds) : EMPTY_STRINGS,
  });
}

/**
 * Single canonical DOF computation shared by both Top Bar (`sketchRibbonDof.ts`)
 * and Right Dock (`SketchPanel.tsx`) so both readouts never disagree (#90).
 */
function computeSingleShapeDofReport(
  sketch: SketchState,
  targetShape: SketchShape,
  conflictIds?: readonly string[],
  mobility?: SketchMobilitySnapshot | null,
): SketchDofReport | null {
  // Parametric Ellipses are tessellated into tangent arcs for profile evaluation; skip the
  // generic polygon GCS solver so a single ellipse never raises a segment complexity warning (#538),
  // while reporting truthful Ellipse DOF (5 DOF unconstrained: center X/Y, Rx, Ry, angle; 0 when fixed, #1588).
  if (targetShape.kind === 'polygon' && Boolean(targetShape.ellipse) && !targetShape.pending && ellipseMatches(targetShape)) {
    const fixed = isShapeFixed(targetShape);
    const exprs = (targetShape.expressions ?? {}) as Record<string, string | undefined>;
    const hints = (targetShape.dimHints ?? {}) as Record<string, string | undefined>;
    const hasDriving = (key: string): boolean => {
      if (exprs[key]) return true;
      const h = hints[key]?.trim();
      return Boolean(h && !(h.startsWith('(') && h.endsWith(')')));
    };
    const ellipseDof = fixed
      ? 0
      : Math.max(0, 5 - (hasDriving('rx') ? 1 : 0) - (hasDriving('ry') ? 1 : 0) - (hasDriving('angle') ? 1 : 0));
    const el = targetShape.ellipse!;
    const maxR = Math.max(el.rx, el.ry);
    const bounds = expandZoomBox(
      el.center[0] - maxR,
      el.center[1] - maxR,
      el.center[0] + maxR,
      el.center[1] + maxR,
      DEFAULT_MIN_ZOOM_SPAN_MM,
      CIRCLE_ZOOM_PADDING_FACTOR,
    ) ?? undefined;
    const status: SketchDofStatus = ellipseDof === 0 ? 'fully-constrained' : 'under-constrained';
    const locale = loadStudioLocale();
    return Object.freeze({
      status,
      dof: ellipseDof,
      redundantCount: 0,
      summaryLabel: formatDofSummaryLabel(status, ellipseDof),
      items: ellipseDof === 0
        ? EMPTY_ITEMS
        : Object.freeze([
            Object.freeze({
              id: 'ellipse:0',
              kind: 'circle' as const,
              label: studioT(locale, 'sketch.summary.ellipse'),
              detail: studioT(locale, 'sketch.dof.ellipseDetail', { dof: ellipseDof }),
              bounds,
            }),
          ]),
      conflictIds: EMPTY_STRINGS,
    });
  }
  const settled = isSettled(targetShape);
  const solved = settled ? solveShape(targetShape) : null;
  if (
    targetShape.kind === 'polygon'
    && solved
    && !solved.ok
    && typeof solved.reason === 'string'
    && solved.reason.includes('Too many points')
  ) {
    return computeLargePolygonDecomposedDof(targetShape, conflictIds);
  }
  let gcsDiagnostics: GcsSketchDiagnostics | null = null;
  if (settled) {
    try {
      gcsDiagnostics = diagnoseSketchWithGcs(targetShape);
    } catch {
      gcsDiagnostics = null;
    }
  }
  const baseReport = buildSketchDofReport({
    shape: targetShape,
    solved,
    gcsDiagnostics,
    mobility: mobility ?? null,
    conflictIds,
  });
  if (!baseReport || baseReport.status === 'over-constrained' || baseReport.dof <= 0) {
    return baseReport;
  }
  const allShapes = getSketchShapes(sketch);
  const activeIdx = allShapes.indexOf(targetShape);
  const geoConstraints = getSketchGeometricConstraints(sketch);
  const relevant = activeIdx >= 0 ? geoConstraints.filter(c => c.shapeIndices.includes(activeIdx)) : [];

  const isOpenPoly = targetShape.kind === 'polygon' && (!targetShape.closed || Boolean(targetShape.pending));
  const openHasHv = isOpenPoly && ((targetShape.hv?.h?.length ?? 0) + (targetShape.hv?.v?.length ?? 0) > 0);
  const openHasLenOrRad = isOpenPoly && (Object.keys(targetShape.lengths ?? {}).length > 0 || Object.keys(targetShape.radii ?? {}).length > 0);
  let extraReduction = 0;
  for (const c of relevant) {
    if (c.kind === 'parallel' || c.kind === 'perpendicular') {
      if (!openHasHv) extraReduction += 1;
    } else if (c.kind === 'equal') {
      if (!openHasLenOrRad) extraReduction += 1;
    } else if (c.kind === 'coincident' || c.kind === 'symmetric') {
      extraReduction += 2;
    }
  }
  // Open chain endpoints resting on another material shape's boundary (e.g. after `Extend (E)`)
  // remove 1 DOF (point-on-edge) or 2 DOF (point-on-vertex) immediately (#1817).
  if (isOpenPoly && targetShape.points.length >= 2 && allShapes.length > 1) {
    const first = targetShape.points[0]!;
    const last = targetShape.points[targetShape.points.length - 1]!;
    for (const endPt of [first, last]) {
      const contact = classifyOpenEndBoundaryContact(endPt, targetShape, allShapes);
      if (contact === 'vertex') extraReduction += 2;
      else if (contact === 'edge') extraReduction += 1;
    }
  } else if (targetShape.kind === 'bezier' && targetShape.poles.length >= 2 && allShapes.length > 1) {
    const first = targetShape.poles[0]!;
    const last = targetShape.poles[targetShape.poles.length - 1]!;
    for (const endPt of [first, last]) {
      const contact = classifyOpenEndBoundaryContact(endPt, targetShape, allShapes);
      if (contact === 'vertex') extraReduction += 2;
      else if (contact === 'edge') extraReduction += 1;
    }
  }
  if (extraReduction <= 0) return baseReport;
  const adjustedDof = Math.max(0, baseReport.dof - extraReduction);
  const adjustedStatus: SketchDofStatus = adjustedDof === 0 ? 'fully-constrained' : 'under-constrained';
  const adjustedSummary = formatDofSummaryLabel(adjustedStatus, adjustedDof);
  return Object.freeze({
    ...baseReport,
    status: adjustedStatus,
    dof: adjustedDof,
    summaryLabel: adjustedSummary,
  });
}

export function computeSketchDofReport(
  sketch: SketchState | null,
  conflictIds?: readonly string[],
  mobility?: SketchMobilitySnapshot | null,
): SketchDofReport | null {
  if (!sketch) return null;
  const activeShape =
    sketch.shape ??
    [...(sketch.done ?? [])].reverse().find(sh => !sh.construction) ??
    null;
  if (!activeShape) return null;
  const primaryReport = computeSingleShapeDofReport(sketch, activeShape, conflictIds, mobility);
  if (!primaryReport) return null;

  // Aggregate DOF across all non-construction shapes so adding a second profile (e.g. via Offset)
  // immediately updates the sketch DOF readout instead of staying pinned to one shape (#1862).
  const nonConstructionShapes = getSketchShapes(sketch).filter(sh => !sh.construction && sh.kind !== 'text');
  if (nonConstructionShapes.length <= 1) {
    return primaryReport;
  }
  let totalDof = primaryReport.dof;
  let totalRedundant = primaryReport.redundantCount;
  let anyOverConstrained = primaryReport.status === 'over-constrained';
  const mergedItems: SketchDofItem[] = [...primaryReport.items];
  const mergedConflicts = new Set<string>(primaryReport.conflictIds);
  const allShapesForGeo = getSketchShapes(sketch);
  const activeShapeIdx = allShapesForGeo.indexOf(activeShape);
  const seenGeoIds = new Set<string>();
  for (const gc of getSketchGeometricConstraints(sketch)) {
    if (activeShapeIdx >= 0 && gc.shapeIndices.includes(activeShapeIdx)) seenGeoIds.add(gc.id);
  }
  for (let i = 0; i < nonConstructionShapes.length; i++) {
    const sh = nonConstructionShapes[i]!;
    if (sh === activeShape) continue;
    const subSketch = seenGeoIds.size > 0
      ? { ...sketch, geometricConstraints: getSketchGeometricConstraints(sketch).filter(c => !seenGeoIds.has(c.id)) } as SketchState
      : sketch;
    const sub = computeSingleShapeDofReport(subSketch, sh);
    const shIdx = allShapesForGeo.indexOf(sh);
    for (const gc of getSketchGeometricConstraints(sketch)) {
      if (shIdx >= 0 && gc.shapeIndices.includes(shIdx)) seenGeoIds.add(gc.id);
    }
    if (!sub) continue;
    totalDof += sub.dof;
    totalRedundant += sub.redundantCount;
    if (sub.status === 'over-constrained') anyOverConstrained = true;
    for (const cid of sub.conflictIds) mergedConflicts.add(cid);
    for (const item of sub.items) {
      mergedItems.push(Object.freeze({ ...item, id: `s${i}:${item.id}` }));
    }
  }
  const finalStatus: SketchDofStatus = anyOverConstrained || totalRedundant > 0 || mergedConflicts.size > 0
    ? 'over-constrained'
    : totalDof === 0
      ? 'fully-constrained'
      : 'under-constrained';
  const finalSummary = formatDofSummaryLabel(finalStatus, totalDof, Math.max(totalRedundant, mergedConflicts.size));
  return Object.freeze({
    status: finalStatus,
    dof: totalDof,
    redundantCount: totalRedundant,
    summaryLabel: finalSummary,
    items: Object.freeze(mergedItems),
    conflictIds: Object.freeze([...mergedConflicts]),
  });
}
