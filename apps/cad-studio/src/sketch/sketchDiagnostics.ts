/**
 * Explainable 2D Sketch Diagnostics & 1-Click Repair Engine (#99)
 *
 * Pure, framework-free analytic geometry diagnostics & repair actions:
 * - Open Endpoints & Micro-Gaps (<= 2.0 mm): orange ring markers + dashed guide + distance readout
 *   -> 1-Click Repair: Connect / Merge endpoints (closes same chain or joins 2 open chains cleanly)
 * - Self-Intersections / Crossing Segments: exact analytic line-line, line-arc, arc-arc & Bézier
 *   crossings -> red/amber × markers -> 1-Click Repair: Split at Intersection (analytic bulge & De Casteljau)
 * - Duplicate Overlapping Segments / Shapes: exact endpoint + bulge / circle / rect duplicate check
 *   -> purple/violet highlight -> 1-Click Repair: Remove Duplicate
 * - Solver Constraint Conflicts: surfaces over-constrained conflicts -> 1-Click Remove / Convert to Driven
 *
 * Every repair returns a new `SketchState` ready to commit through `updateSketchWithHistory`
 * (full ⌘Z Undo & ⌘⇧Z Redo + immediate diagnostic & region refresh).
 */
import {
  arcOf,
  detectSketchRegions,
  type P2,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { computeSketchDofReport, type SketchDofReport, type SketchZoomBounds2D } from './sketchDofReport';
import {
  applyConstraintConflictAlternative,
  removeConstraintGlyphFromSketch,
} from './constraintContextBar';
import { applyShapesToSketch, getSketchShapes } from './sketch2dTransform';
import {
  exportVectorNetworkToSketchShapes,
  importSketchToVectorNetwork,
  type CanvasVectorNetwork,
} from './canvasVectorNetwork';
import { insertMidPathVertexOnSegment } from './sketchVectorWaveA';
import { expandSketchShapesForRegions, hasAutoExtrudableRegion } from './sketchUxV2';
import { classifyOpenEndBoundaryContact } from './openEnds';
import { loadStudioLocale, t as studioT, type StudioMessageKey } from '../i18n/studioI18n';

export const SKETCH_DIAGNOSTICS_CONSTANTS = Object.freeze({
  microGapMaxMm: 2.0,
  coincidentTolMm: 1e-4,
  duplicateTolMm: 0.05,
  bulgeTol: 1e-3,
  endpointGuardT: 0.015,
  intersectionWeldTolMm: 0.05,
  defaultZoomHalfSpanMm: 14,
});

export type SketchDiagnosticKind =
  | 'micro-gap'
  | 'open-endpoint'
  | 'self-intersection'
  | 'duplicate-segment'
  | 'solver-conflict';

export type SketchDiagnosticRepairAction =
  | {
      readonly kind: 'merge-gap';
      readonly shapeIndexA: number;
      readonly endA: 'start' | 'end';
      readonly shapeIndexB: number;
      readonly endB: 'start' | 'end';
      readonly midpoint: P2;
      readonly distanceMm: number;
    }
  | {
      readonly kind: 'close-chain';
      readonly shapeIndex: number;
    }
  | {
      readonly kind: 'split-intersection';
      readonly point: P2;
      readonly segAStart: P2;
      readonly segAEnd: P2;
      readonly segBStart: P2;
      readonly segBEnd: P2;
      readonly tA: number;
      readonly tB: number;
    }
  | {
      readonly kind: 'remove-duplicate';
      readonly duplicateShapeIndex: number;
      readonly primaryShapeIndex: number;
      readonly segmentStart?: P2;
      readonly segmentEnd?: P2;
      readonly segmentBulge?: number;
      readonly removeWholeShape: boolean;
    }
  | {
      readonly kind: 'remove-conflict-constraint';
      readonly constraintId: string;
    }
  | {
      readonly kind: 'convert-conflict-driven';
      readonly constraintId: string;
    };

export interface SketchDiagnosticIssue {
  readonly id: string;
  readonly kind: SketchDiagnosticKind;
  readonly severity: 'error' | 'warning';
  readonly point: P2;
  readonly pointB?: P2;
  readonly bulge?: number;
  readonly distanceMm?: number;
  readonly labelKey: string;
  readonly labelVars?: Readonly<Record<string, string | number>>;
  readonly detailText: string;
  readonly bounds: SketchZoomBounds2D;
  readonly primaryRepair?: SketchDiagnosticRepairAction;
  readonly secondaryRepair?: SketchDiagnosticRepairAction;
  readonly repairLabelKey?: string;
  readonly secondaryRepairLabelKey?: string;
}

export interface SketchDiagnosticsReport {
  readonly issues: readonly SketchDiagnosticIssue[];
  readonly microGaps: readonly SketchDiagnosticIssue[];
  readonly openEndpoints: readonly SketchDiagnosticIssue[];
  readonly selfIntersections: readonly SketchDiagnosticIssue[];
  readonly duplicateSegments: readonly SketchDiagnosticIssue[];
  readonly solverConflicts: readonly SketchDiagnosticIssue[];
  readonly totalIssueCount: number;
  readonly openEndCount: number;
  readonly regionCount: number;
  readonly canExtrude: boolean;
}

export type SketchDiagnosticRepairResult =
  | {
      readonly ok: true;
      readonly next: SketchState;
      readonly summaryKey: string;
      readonly summaryVars?: Readonly<Record<string, string | number>>;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

export const EMPTY_SKETCH_DIAGNOSTICS: SketchDiagnosticsReport = Object.freeze({
  issues: Object.freeze([]),
  microGaps: Object.freeze([]),
  openEndpoints: Object.freeze([]),
  selfIntersections: Object.freeze([]),
  duplicateSegments: Object.freeze([]),
  solverConflicts: Object.freeze([]),
  totalIssueCount: 0,
  openEndCount: 0,
  regionCount: 0,
  canExtrude: false,
});

export interface AnalyzeSketchDiagnosticsOptions {
  readonly dofReport?: SketchDofReport | null;
  readonly regions?: readonly ReturnType<typeof detectSketchRegions>[number][];
}

interface ExtractedSegment {
  readonly id: string;
  readonly shapeIndex: number;
  readonly segIndex: number;
  readonly kind: 'line' | 'arc' | 'bezier';
  readonly a: P2;
  readonly b: P2;
  readonly bulge: number;
  readonly poles?: readonly P2[];
}

interface SegmentAabb {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

interface SampledSegmentPoint {
  readonly pt: P2;
  readonly t: number;
}

const ARC_CARDINAL_ANGLES: readonly number[] = Object.freeze([
  0,
  Math.PI * 0.5,
  Math.PI,
  -Math.PI * 0.5,
]);

function computeSegmentAabb(seg: ExtractedSegment): SegmentAabb {
  if (seg.kind === 'bezier' && seg.poles && seg.poles.length >= 3) {
    let minX = seg.poles[0]![0];
    let maxX = minX;
    let minY = seg.poles[0]![1];
    let maxY = minY;
    for (let i = 1; i < seg.poles.length; i++) {
      const p = seg.poles[i]!;
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    return { minX, minY, maxX, maxY };
  }
  let minX = Math.min(seg.a[0], seg.b[0]);
  let maxX = Math.max(seg.a[0], seg.b[0]);
  let minY = Math.min(seg.a[1], seg.b[1]);
  let maxY = Math.max(seg.a[1], seg.b[1]);
  if (seg.kind === 'arc') {
    const arc = arcOf(seg.a, seg.b, seg.bulge);
    if (Number.isFinite(arc.radius) && arc.radius > 1e-6 && Math.abs(arc.sweep) > 1e-6) {
      for (const ang of ARC_CARDINAL_ANGLES) {
        if (normalizeAngleDiff(ang, arc.start, arc.sweep) !== null) {
          const px = arc.center[0] + Math.cos(ang) * arc.radius;
          const py = arc.center[1] + Math.sin(ang) * arc.radius;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

function aabbOverlaps(a: SegmentAabb, b: SegmentAabb, pad = 0): boolean {
  return (
    a.minX <= b.maxX + pad
    && a.maxX + pad >= b.minX
    && a.minY <= b.maxY + pad
    && a.maxY + pad >= b.minY
  );
}

function dist2(a: P2, b: P2): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function zoomBoxForPoint(pt: P2, halfSpan: number = SKETCH_DIAGNOSTICS_CONSTANTS.defaultZoomHalfSpanMm): SketchZoomBounds2D {
  return Object.freeze([
    Object.freeze([pt[0] - halfSpan, pt[1] - halfSpan] as const),
    Object.freeze([pt[0] + halfSpan, pt[1] + halfSpan] as const),
  ] as const);
}

function zoomBoxForPair(a: P2, b: P2): SketchZoomBounds2D {
  const minX = Math.min(a[0], b[0]);
  const maxX = Math.max(a[0], b[0]);
  const minY = Math.min(a[1], b[1]);
  const maxY = Math.max(a[1], b[1]);
  const pad = Math.max(SKETCH_DIAGNOSTICS_CONSTANTS.defaultZoomHalfSpanMm, dist2(a, b) * 0.6);
  return Object.freeze([
    Object.freeze([minX - pad, minY - pad] as const),
    Object.freeze([maxX + pad, maxY + pad] as const),
  ] as const);
}

function isFiniteP2(p: readonly [number, number] | undefined | null): p is P2 {
  return Boolean(p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
}

function extractMaterialSegments(shapes: readonly SketchShape[]): ExtractedSegment[] {
  const out: ExtractedSegment[] = [];
  for (let si = 0; si < shapes.length; si++) {
    const sh = shapes[si];
    if (!sh || sh.construction || sh.kind === 'text' || sh.kind === 'equation-curve') continue;

    if (sh.kind === 'rectangle') {
      if (!isFiniteP2(sh.a) || !isFiniteP2(sh.b)) continue;
      const x0 = sh.a[0];
      const y0 = sh.a[1];
      const x1 = sh.b[0];
      const y1 = sh.b[1];
      const corners: P2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      for (let i = 0; i < 4; i++) {
        const a = corners[i]!;
        const b = corners[(i + 1) % 4]!;
        if (dist2(a, b) > 1e-6) {
          out.push({ id: `s${si}:e${i}`, shapeIndex: si, segIndex: i, kind: 'line', a, b, bulge: 0 });
        }
      }
    } else if (sh.kind === 'polygon' && sh.points.length >= 2) {
      const n = sh.points.length;
      const segCount = sh.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const a = sh.points[i];
        const b = sh.points[(i + 1) % n];
        if (!isFiniteP2(a) || !isFiniteP2(b)) continue;
        const bez = sh.beziers?.[i] ?? null;
        if (bez && isFiniteP2(bez.cp1) && isFiniteP2(bez.cp2)) {
          out.push({
            id: `s${si}:e${i}`,
            shapeIndex: si,
            segIndex: i,
            kind: 'bezier',
            a: [a[0], a[1]],
            b: [b[0], b[1]],
            bulge: 0,
            poles: [
              [a[0], a[1]],
              [bez.cp1[0], bez.cp1[1]],
              [bez.cp2[0], bez.cp2[1]],
              [b[0], b[1]],
            ],
          });
          continue;
        }
        const bulge = sh.bulges?.[i] ?? 0;
        if (!Number.isFinite(bulge)) continue;
        if (dist2(a, b) <= 1e-6 && Math.abs(bulge) <= 1e-6) continue;
        out.push({
          id: `s${si}:e${i}`,
          shapeIndex: si,
          segIndex: i,
          kind: Math.abs(bulge) > 1e-5 ? 'arc' : 'line',
          a: [a[0], a[1]],
          b: [b[0], b[1]],
          bulge,
        });
      }
    } else if (sh.kind === 'bezier' && sh.poles.length >= 3) {
      if (sh.poles.some(p => !isFiniteP2(p))) continue;
      const a = sh.poles[0]!;
      const b = sh.poles[sh.poles.length - 1]!;
      out.push({
        id: `s${si}:b0`,
        shapeIndex: si,
        segIndex: 0,
        kind: 'bezier',
        a: [a[0], a[1]],
        b: [b[0], b[1]],
        bulge: 0,
        poles: sh.poles.map(p => [p[0], p[1]] as P2),
      });
    } else if (sh.kind === 'slot' && Number.isFinite(sh.r) && sh.r > 1e-5 && isFiniteP2(sh.a) && isFiniteP2(sh.b)) {
      const dx = sh.b[0] - sh.a[0];
      const dy = sh.b[1] - sh.a[1];
      const len = Math.hypot(dx, dy);
      if (len > 1e-5) {
        const nx = (-dy / len) * sh.r;
        const ny = (dx / len) * sh.r;
        const p0: P2 = [sh.a[0] + nx, sh.a[1] + ny];
        const p1: P2 = [sh.b[0] + nx, sh.b[1] + ny];
        const p2: P2 = [sh.b[0] - nx, sh.b[1] - ny];
        const p3: P2 = [sh.a[0] - nx, sh.a[1] - ny];
        out.push({ id: `s${si}:e0`, shapeIndex: si, segIndex: 0, kind: 'line', a: p0, b: p1, bulge: 0 });
        out.push({ id: `s${si}:e1`, shapeIndex: si, segIndex: 1, kind: 'arc', a: p1, b: p2, bulge: -1 });
        out.push({ id: `s${si}:e2`, shapeIndex: si, segIndex: 2, kind: 'line', a: p2, b: p3, bulge: 0 });
        out.push({ id: `s${si}:e3`, shapeIndex: si, segIndex: 3, kind: 'arc', a: p3, b: p0, bulge: -1 });
      }
    }
  }
  return out;
}

function lineLineIntersection(a1: P2, a2: P2, b1: P2, b2: P2): { readonly point: P2; readonly tA: number; readonly tB: number } | null {
  const dax = a2[0] - a1[0];
  const day = a2[1] - a1[1];
  const dbx = b2[0] - b1[0];
  const dby = b2[1] - b1[1];
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-8) return null;
  const rx = b1[0] - a1[0];
  const ry = b1[1] - a1[1];
  const tA = (rx * dby - ry * dbx) / denom;
  const tB = (rx * day - ry * dax) / denom;
  const guard = SKETCH_DIAGNOSTICS_CONSTANTS.endpointGuardT;
  if (tA <= guard || tA >= 1 - guard || tB <= guard || tB >= 1 - guard) return null;
  const point: P2 = [a1[0] + tA * dax, a1[1] + tA * day];
  // Exclude shared endpoints that may numerically drift slightly inside guard on short edges
  if (
    dist2(point, a1) < 0.02 || dist2(point, a2) < 0.02
    || dist2(point, b1) < 0.02 || dist2(point, b2) < 0.02
  ) {
    return null;
  }
  return { point, tA, tB };
}

function normalizeAngleDiff(angle: number, start: number, sweep: number): number | null {
  let delta = angle - start;
  if (sweep >= 0) {
    while (delta < -1e-9) delta += Math.PI * 2;
    while (delta >= Math.PI * 2 - 1e-9) delta -= Math.PI * 2;
    if (delta <= sweep + 1e-7) return delta / sweep;
  } else {
    while (delta > 1e-9) delta -= Math.PI * 2;
    while (delta <= -Math.PI * 2 + 1e-9) delta += Math.PI * 2;
    if (delta >= sweep - 1e-7) return delta / sweep;
  }
  return null;
}

function lineArcIntersections(
  lineA: P2,
  lineB: P2,
  arcA: P2,
  arcB: P2,
  bulge: number,
): readonly { readonly point: P2; readonly tLine: number; readonly tArc: number }[] {
  const arc = arcOf(arcA, arcB, bulge);
  if (!Number.isFinite(arc.radius) || arc.radius < 1e-5 || Math.abs(arc.sweep) < 1e-5) return [];
  const dx = lineB[0] - lineA[0];
  const dy = lineB[1] - lineA[1];
  const fx = lineA[0] - arc.center[0];
  const fy = lineA[1] - arc.center[1];
  const qa = dx * dx + dy * dy;
  if (qa < 1e-10) return [];
  const qb = 2 * (fx * dx + fy * dy);
  const qc = fx * fx + fy * fy - arc.radius * arc.radius;
  const disc = qb * qb - 4 * qa * qc;
  if (disc < 0) return [];
  const sqrtD = Math.sqrt(Math.max(0, disc));
  const guard = SKETCH_DIAGNOSTICS_CONSTANTS.endpointGuardT;
  const hits: { point: P2; tLine: number; tArc: number }[] = [];
  for (const tLine of [(-qb - sqrtD) / (2 * qa), (-qb + sqrtD) / (2 * qa)]) {
    if (tLine <= guard || tLine >= 1 - guard) continue;
    const pt: P2 = [lineA[0] + tLine * dx, lineA[1] + tLine * dy];
    const ang = Math.atan2(pt[1] - arc.center[1], pt[0] - arc.center[0]);
    const tArc = normalizeAngleDiff(ang, arc.start, arc.sweep);
    if (tArc === null || tArc <= guard || tArc >= 1 - guard) continue;
    if (
      dist2(pt, lineA) < 0.02 || dist2(pt, lineB) < 0.02
      || dist2(pt, arcA) < 0.02 || dist2(pt, arcB) < 0.02
    ) {
      continue;
    }
    if (!hits.some(h => dist2(h.point, pt) < 0.05)) {
      hits.push({ point: pt, tLine, tArc });
    }
  }
  return hits;
}

function arcArcIntersections(
  a1: P2,
  a2: P2,
  bulgeA: number,
  b1: P2,
  b2: P2,
  bulgeB: number,
): readonly { readonly point: P2; readonly tA: number; readonly tB: number }[] {
  const arcA = arcOf(a1, a2, bulgeA);
  const arcB = arcOf(b1, b2, bulgeB);
  if (!Number.isFinite(arcA.radius) || !Number.isFinite(arcB.radius)) return [];
  const d = dist2(arcA.center, arcB.center);
  if (d < 1e-6 || d > arcA.radius + arcB.radius || d < Math.abs(arcA.radius - arcB.radius)) return [];
  const aDist = (arcA.radius * arcA.radius - arcB.radius * arcB.radius + d * d) / (2 * d);
  const hSq = arcA.radius * arcA.radius - aDist * aDist;
  if (hSq < 0) return [];
  const h = Math.sqrt(Math.max(0, hSq));
  const ux = (arcB.center[0] - arcA.center[0]) / d;
  const uy = (arcB.center[1] - arcA.center[1]) / d;
  const px = arcA.center[0] + aDist * ux;
  const py = arcA.center[1] + aDist * uy;
  const guard = SKETCH_DIAGNOSTICS_CONSTANTS.endpointGuardT;
  const candidates: P2[] = h < 1e-6
    ? [[px, py]]
    : [[px - h * uy, py + h * ux], [px + h * uy, py - h * ux]];
  const hits: { point: P2; tA: number; tB: number }[] = [];
  for (const pt of candidates) {
    const tA = normalizeAngleDiff(Math.atan2(pt[1] - arcA.center[1], pt[0] - arcA.center[0]), arcA.start, arcA.sweep);
    const tB = normalizeAngleDiff(Math.atan2(pt[1] - arcB.center[1], pt[0] - arcB.center[0]), arcB.start, arcB.sweep);
    if (tA === null || tB === null || tA <= guard || tA >= 1 - guard || tB <= guard || tB >= 1 - guard) continue;
    if (dist2(pt, a1) < 0.02 || dist2(pt, a2) < 0.02 || dist2(pt, b1) < 0.02 || dist2(pt, b2) < 0.02) continue;
    hits.push({ point: pt, tA, tB });
  }
  return hits;
}

function evalBezier(poles: readonly P2[], t: number): P2 {
  const u = 1 - t;
  if (poles.length === 3) {
    return [
      u * u * poles[0]![0] + 2 * u * t * poles[1]![0] + t * t * poles[2]![0],
      u * u * poles[0]![1] + 2 * u * t * poles[1]![1] + t * t * poles[2]![1],
    ];
  }
  return [
    u * u * u * poles[0]![0] + 3 * u * u * t * poles[1]![0] + 3 * u * t * t * poles[2]![0] + t * t * t * poles[3]![0],
    u * u * u * poles[0]![1] + 3 * u * u * t * poles[1]![1] + 3 * u * t * t * poles[2]![1] + t * t * t * poles[3]![1],
  ];
}

function sampleSegmentPolyline(seg: ExtractedSegment, steps = 20): readonly SampledSegmentPoint[] {
  const pts: SampledSegmentPoint[] = [];
  if (seg.kind === 'line') {
    return [{ pt: seg.a, t: 0 }, { pt: seg.b, t: 1 }];
  }
  if (seg.kind === 'arc') {
    const arc = arcOf(seg.a, seg.b, seg.bulge);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = arc.start + arc.sweep * t;
      pts.push({ pt: [arc.center[0] + Math.cos(ang) * arc.radius, arc.center[1] + Math.sin(ang) * arc.radius], t });
    }
    return pts;
  }
  if (seg.poles && seg.poles.length >= 3) {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push({ pt: evalBezier(seg.poles, t), t });
    }
    return pts;
  }
  return [{ pt: seg.a, t: 0 }, { pt: seg.b, t: 1 }];
}

function findSegmentPairIntersections(
  segA: ExtractedSegment,
  segB: ExtractedSegment,
  precomputedPolyA?: readonly SampledSegmentPoint[],
  precomputedPolyB?: readonly SampledSegmentPoint[],
): readonly { readonly point: P2; readonly tA: number; readonly tB: number }[] {
  if (segA.kind === 'line' && segB.kind === 'line') {
    const hit = lineLineIntersection(segA.a, segA.b, segB.a, segB.b);
    return hit ? [hit] : [];
  }
  if (segA.kind === 'line' && segB.kind === 'arc') {
    return lineArcIntersections(segA.a, segA.b, segB.a, segB.b, segB.bulge).map(h => ({
      point: h.point,
      tA: h.tLine,
      tB: h.tArc,
    }));
  }
  if (segA.kind === 'arc' && segB.kind === 'line') {
    return lineArcIntersections(segB.a, segB.b, segA.a, segA.b, segA.bulge).map(h => ({
      point: h.point,
      tA: h.tArc,
      tB: h.tLine,
    }));
  }
  if (segA.kind === 'arc' && segB.kind === 'arc') {
    return arcArcIntersections(segA.a, segA.b, segA.bulge, segB.a, segB.b, segB.bulge);
  }
  // Bézier fallback via fine chord intersection with exact parameter interpolation.
  // Check endpoint guards against the full segment endpoints (not intermediate chord vertices)
  // so crossings landing exactly on a sample vertex (e.g. t = 0.5) are never dropped.
  const polyA = precomputedPolyA ?? sampleSegmentPolyline(segA, 24);
  const polyB = precomputedPolyB ?? sampleSegmentPolyline(segB, 24);
  const guard = SKETCH_DIAGNOSTICS_CONSTANTS.endpointGuardT;
  const hits: { point: P2; tA: number; tB: number }[] = [];
  for (let i = 0; i < polyA.length - 1; i++) {
    const a1 = polyA[i]!.pt;
    const a2 = polyA[i + 1]!.pt;
    const dax = a2[0] - a1[0];
    const day = a2[1] - a1[1];
    for (let j = 0; j < polyB.length - 1; j++) {
      const b1 = polyB[j]!.pt;
      const b2 = polyB[j + 1]!.pt;
      const dbx = b2[0] - b1[0];
      const dby = b2[1] - b1[1];
      const denom = dax * dby - day * dbx;
      if (Math.abs(denom) < 1e-8) continue;
      const rx = b1[0] - a1[0];
      const ry = b1[1] - a1[1];
      const u = (rx * dby - ry * dbx) / denom;
      const v = (rx * day - ry * dax) / denom;
      if (u < -1e-6 || u > 1 + 1e-6 || v < -1e-6 || v > 1 + 1e-6) continue;
      const uClamped = Math.max(0, Math.min(1, u));
      const vClamped = Math.max(0, Math.min(1, v));
      const tA = polyA[i]!.t + (polyA[i + 1]!.t - polyA[i]!.t) * uClamped;
      const tB = polyB[j]!.t + (polyB[j + 1]!.t - polyB[j]!.t) * vClamped;
      if (tA <= guard || tA >= 1 - guard || tB <= guard || tB >= 1 - guard) continue;
      const point: P2 = [a1[0] + uClamped * dax, a1[1] + uClamped * day];
      if (
        dist2(point, segA.a) < 0.02 || dist2(point, segA.b) < 0.02
        || dist2(point, segB.a) < 0.02 || dist2(point, segB.b) < 0.02
      ) {
        continue;
      }
      if (!hits.some(h => dist2(h.point, point) < 0.1)) {
        hits.push({ point, tA, tB });
      }
    }
  }
  return hits;
}

function segmentsAreDuplicate(segA: ExtractedSegment, segB: ExtractedSegment): boolean {
  const tol = SKETCH_DIAGNOSTICS_CONSTANTS.duplicateTolMm;
  const bTol = SKETCH_DIAGNOSTICS_CONSTANTS.bulgeTol;
  if (segA.kind !== segB.kind) return false;
  if (segA.kind === 'bezier' && segA.poles && segB.poles) {
    if (segA.poles.length !== segB.poles.length) return false;
    const fwd = segA.poles.every((p, idx) => dist2(p, segB.poles![idx]!) <= tol);
    const rev = segA.poles.every((p, idx) => dist2(p, segB.poles![segB.poles!.length - 1 - idx]!) <= tol);
    return fwd || rev;
  }
  const sameFwd = dist2(segA.a, segB.a) <= tol && dist2(segA.b, segB.b) <= tol && Math.abs(segA.bulge - segB.bulge) <= bTol;
  const sameRev = dist2(segA.a, segB.b) <= tol && dist2(segA.b, segB.a) <= tol && Math.abs(segA.bulge + segB.bulge) <= bTol;
  return sameFwd || sameRev;
}

function shapesAreIdenticalPrimitive(a: SketchShape, b: SketchShape): boolean {
  const tol = SKETCH_DIAGNOSTICS_CONSTANTS.duplicateTolMm;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'circle' && b.kind === 'circle') {
    return dist2(a.c, b.c) <= tol && Math.abs(a.r - b.r) <= tol;
  }
  if (a.kind === 'rectangle' && b.kind === 'rectangle') {
    const aMinX = Math.min(a.a[0], a.b[0]);
    const aMaxX = Math.max(a.a[0], a.b[0]);
    const aMinY = Math.min(a.a[1], a.b[1]);
    const aMaxY = Math.max(a.a[1], a.b[1]);
    const bMinX = Math.min(b.a[0], b.b[0]);
    const bMaxX = Math.max(b.a[0], b.b[0]);
    const bMinY = Math.min(b.a[1], b.b[1]);
    const bMaxY = Math.max(b.a[1], b.b[1]);
    return (
      Math.abs(aMinX - bMinX) <= tol
      && Math.abs(aMaxX - bMaxX) <= tol
      && Math.abs(aMinY - bMinY) <= tol
      && Math.abs(aMaxY - bMaxY) <= tol
    );
  }
  if (a.kind === 'slot' && b.kind === 'slot') {
    const fwd = dist2(a.a, b.a) <= tol && dist2(a.b, b.b) <= tol;
    const rev = dist2(a.a, b.b) <= tol && dist2(a.b, b.a) <= tol;
    return (fwd || rev) && Math.abs(a.r - b.r) <= tol;
  }
  return false;
}

interface OpenChainEnd {
  readonly shapeIndex: number;
  readonly end: 'start' | 'end';
  readonly point: P2;
  readonly otherPoint: P2;
  readonly pointCount: number;
  readonly hasBulge: boolean;
}

/**
 * Analyzes a 2D Sketch for explainable geometric & constraint diagnostics:
 * 1. Micro-gaps (<= 2.0 mm) & Open Endpoints
 * 2. Self-Intersections / Crossing Segments
 * 3. Duplicate Overlapping Segments / Shapes
 * 4. Solver Constraint Conflicts
 */
export function analyzeSketchDiagnostics(
  sketch: SketchState | null,
  precomputed?: AnalyzeSketchDiagnosticsOptions,
): SketchDiagnosticsReport {
  if (!sketch) return EMPTY_SKETCH_DIAGNOSTICS;
  const shapes = getSketchShapes(sketch);
  if (shapes.length === 0) return EMPTY_SKETCH_DIAGNOSTICS;

  const microGaps: SketchDiagnosticIssue[] = [];
  const openEndpoints: SketchDiagnosticIssue[] = [];
  const selfIntersections: SketchDiagnosticIssue[] = [];
  const duplicateSegments: SketchDiagnosticIssue[] = [];
  const solverConflicts: SketchDiagnosticIssue[] = [];

  // 1. Collect all unclosed material chains (polygons & open Béziers)
  const openEnds: OpenChainEnd[] = [];
  for (let i = 0; i < shapes.length; i++) {
    const sh = shapes[i];
    if (!sh || sh.construction) continue;
    if (sh.kind === 'polygon' && !sh.closed && sh.points.length >= 2) {
      const first = sh.points[0];
      const last = sh.points[sh.points.length - 1];
      if (!isFiniteP2(first) || !isFiniteP2(last)) continue;
      const start: P2 = [first[0], first[1]];
      const end: P2 = [last[0], last[1]];
      const hasBulge = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-5) || sh.beziers?.some(Boolean));
      openEnds.push({ shapeIndex: i, end: 'start', point: start, otherPoint: end, pointCount: sh.points.length, hasBulge });
      openEnds.push({ shapeIndex: i, end: 'end', point: end, otherPoint: start, pointCount: sh.points.length, hasBulge });
    } else if (sh.kind === 'bezier' && sh.poles.length >= 2) {
      const first = sh.poles[0];
      const last = sh.poles[sh.poles.length - 1];
      if (!isFiniteP2(first) || !isFiniteP2(last)) continue;
      const start: P2 = [first[0], first[1]];
      const end: P2 = [last[0], last[1]];
      if (dist2(start, end) > SKETCH_DIAGNOSTICS_CONSTANTS.coincidentTolMm) {
        openEnds.push({ shapeIndex: i, end: 'start', point: start, otherPoint: end, pointCount: sh.poles.length, hasBulge: true });
        openEnds.push({ shapeIndex: i, end: 'end', point: end, otherPoint: start, pointCount: sh.poles.length, hasBulge: true });
      }
    }
  }

  // Filter out endpoints that already touch another open chain within coincident tolerance (they auto-join cleanly)
  // or already touch another material shape's boundary edge/vertex (e.g. after Extend, #1817).
  const trulyOpenEnds: OpenChainEnd[] = [];
  for (let i = 0; i < openEnds.length; i++) {
    const cur = openEnds[i]!;
    let touchesOther = false;
    for (let j = 0; j < openEnds.length; j++) {
      if (i === j) continue;
      const other = openEnds[j]!;
      if (cur.shapeIndex === other.shapeIndex && cur.pointCount <= 2 && !cur.hasBulge) continue;
      if (dist2(cur.point, other.point) <= SKETCH_DIAGNOSTICS_CONSTANTS.coincidentTolMm) {
        touchesOther = true;
        break;
      }
    }
    if (!touchesOther) {
      const ownerShape = shapes[cur.shapeIndex];
      if (ownerShape && classifyOpenEndBoundaryContact(cur.point, ownerShape, shapes) !== 'none') {
        touchesOther = true;
      }
    }
    if (!touchesOther) trulyOpenEnds.push(cur);
  }

  // Pair nearest open endpoints within microGapMaxMm (<= 2.0 mm)
  const pairedIndices = new Set<number>();
  for (let i = 0; i < trulyOpenEnds.length; i++) {
    if (pairedIndices.has(i)) continue;
    const a = trulyOpenEnds[i]!;
    let bestJ = -1;
    let bestDist = SKETCH_DIAGNOSTICS_CONSTANTS.microGapMaxMm + 1e-9;
    for (let j = i + 1; j < trulyOpenEnds.length; j++) {
      if (pairedIndices.has(j)) continue;
      const b = trulyOpenEnds[j]!;
      // A single straight 2-point segment cannot be merged to itself into a closed loop
      if (a.shapeIndex === b.shapeIndex && a.pointCount < 3 && !a.hasBulge) continue;
      const d = dist2(a.point, b.point);
      if (d > SKETCH_DIAGNOSTICS_CONSTANTS.coincidentTolMm && d <= bestDist) {
        bestDist = d;
        bestJ = j;
      }
    }
    if (bestJ >= 0) {
      pairedIndices.add(i);
      pairedIndices.add(bestJ);
      const b = trulyOpenEnds[bestJ]!;
      const midpoint: P2 = [(a.point[0] + b.point[0]) * 0.5, (a.point[1] + b.point[1]) * 0.5];
      const gapRounded = Math.round(bestDist * 100) / 100;
      microGaps.push({
        id: `micro-gap:${a.shapeIndex}:${a.end}-${b.shapeIndex}:${b.end}`,
        kind: 'micro-gap',
        severity: 'warning',
        point: a.point,
        pointB: b.point,
        distanceMm: gapRounded,
        labelKey: 'sketch.diag.microGapLabel',
        labelVars: { gap: gapRounded.toFixed(2) },
        detailText: `${gapRounded.toFixed(2)} mm`,
        bounds: zoomBoxForPair(a.point, b.point),
        primaryRepair: {
          kind: 'merge-gap',
          shapeIndexA: a.shapeIndex,
          endA: a.end,
          shapeIndexB: b.shapeIndex,
          endB: b.end,
          midpoint,
          distanceMm: gapRounded,
        },
        repairLabelKey: 'sketch.diag.repairMerge',
      });
    }
  }

  // Remaining open endpoints (grouped by chain so we offer clean 1-click Close Loop / Connect)
  const reportedOpenChain = new Set<number>();
  for (let i = 0; i < trulyOpenEnds.length; i++) {
    if (pairedIndices.has(i)) continue;
    const endInfo = trulyOpenEnds[i]!;
    if (reportedOpenChain.has(endInfo.shapeIndex)) continue;
    reportedOpenChain.add(endInfo.shapeIndex);
    const gapMm = Math.round(dist2(endInfo.point, endInfo.otherPoint) * 100) / 100;

    // Check if there's another unpaired open chain we can connect to if this chain has only 2 points
    let pairOther: OpenChainEnd | null = null;
    if (endInfo.pointCount < 3 && !endInfo.hasBulge) {
      let bestD = Infinity;
      for (let j = i + 1; j < trulyOpenEnds.length; j++) {
        if (pairedIndices.has(j)) continue;
        const cand = trulyOpenEnds[j]!;
        if (cand.shapeIndex === endInfo.shapeIndex) continue;
        const d = dist2(endInfo.point, cand.point);
        if (d < bestD) {
          bestD = d;
          pairOther = cand;
        }
      }
    }

    const canCloseSelf = endInfo.pointCount >= 3 || endInfo.hasBulge;
    const repair: SketchDiagnosticRepairAction | undefined = canCloseSelf
      ? { kind: 'close-chain', shapeIndex: endInfo.shapeIndex }
      : pairOther
        ? {
            kind: 'merge-gap',
            shapeIndexA: endInfo.shapeIndex,
            endA: endInfo.end,
            shapeIndexB: pairOther.shapeIndex,
            endB: pairOther.end,
            midpoint: [(endInfo.point[0] + pairOther.point[0]) * 0.5, (endInfo.point[1] + pairOther.point[1]) * 0.5],
            distanceMm: Math.round(dist2(endInfo.point, pairOther.point) * 100) / 100,
          }
        : undefined;

    openEndpoints.push({
      id: `open-end:${endInfo.shapeIndex}`,
      kind: 'open-endpoint',
      severity: 'warning',
      point: endInfo.point,
      pointB: endInfo.otherPoint,
      distanceMm: gapMm,
      labelKey: 'sketch.diag.openEndpointLabel',
      labelVars: { gap: gapMm.toFixed(1) },
      detailText: `${gapMm.toFixed(1)} mm`,
      bounds: zoomBoxForPair(endInfo.point, endInfo.otherPoint),
      ...(repair
        ? {
            primaryRepair: repair,
            repairLabelKey: canCloseSelf ? 'sketch.diag.repairClose' : 'sketch.diag.repairMerge',
          }
        : {}),
    });
  }

  // 2. Duplicate Overlapping Primitives (Circles / Rectangles / Slots) & Segments
  const dupShapeReported = new Set<number>();
  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i];
    if (!a || a.construction) continue;
    for (let j = i + 1; j < shapes.length; j++) {
      if (dupShapeReported.has(j)) continue;
      const b = shapes[j];
      if (!b || b.construction) continue;
      if (shapesAreIdenticalPrimitive(a, b)) {
        dupShapeReported.add(j);
        const pt: P2 = b.kind === 'circle' ? [b.c[0], b.c[1]] : b.kind === 'rectangle' ? [(b.a[0] + b.b[0]) * 0.5, (b.a[1] + b.b[1]) * 0.5] : b.kind === 'slot' ? [b.a[0], b.a[1]] : [0, 0];
        const ptB: P2 = b.kind === 'circle' ? [b.c[0] + b.r, b.c[1]] : b.kind === 'rectangle' ? [b.b[0], b.b[1]] : b.kind === 'slot' ? [b.b[0], b.b[1]] : pt;
        const primitiveKey: StudioMessageKey | null =
          b.kind === 'circle'
            ? 'sketch.diag.primitive.circle'
            : b.kind === 'rectangle'
              ? 'sketch.diag.primitive.rectangle'
              : b.kind === 'slot'
                ? 'sketch.diag.primitive.slot'
                : null;
        duplicateSegments.push({
          id: `dup-shape:${i}-${j}`,
          kind: 'duplicate-segment',
          severity: 'warning',
          point: pt,
          pointB: ptB,
          labelKey: 'sketch.diag.duplicateLabel',
          detailText: primitiveKey ? studioT(loadStudioLocale(), primitiveKey) : `${b.kind}`,
          bounds: zoomBoxForPair(pt, ptB),
          primaryRepair: {
            kind: 'remove-duplicate',
            duplicateShapeIndex: j,
            primaryShapeIndex: i,
            removeWholeShape: true,
          },
          repairLabelKey: 'sketch.diag.repairRemoveDuplicate',
        });
      }
    }
  }

  const segments = extractMaterialSegments(shapes);
  const segmentAabbs: readonly SegmentAabb[] = segments.map(computeSegmentAabb);
  const segCountByShape = new Map<number, number>();
  for (const seg of segments) {
    segCountByShape.set(seg.shapeIndex, (segCountByShape.get(seg.shapeIndex) ?? 0) + 1);
  }

  const dupPad = SKETCH_DIAGNOSTICS_CONSTANTS.duplicateTolMm + 1e-4;
  const reportedDupSegIds = new Set<string>();
  for (let i = 0; i < segments.length; i++) {
    const segA = segments[i]!;
    if (dupShapeReported.has(segA.shapeIndex)) continue;
    const aabbA = segmentAabbs[i]!;
    for (let j = i + 1; j < segments.length; j++) {
      const segB = segments[j]!;
      if (dupShapeReported.has(segB.shapeIndex) || reportedDupSegIds.has(segB.id)) continue;
      if (!aabbOverlaps(aabbA, segmentAabbs[j]!, dupPad)) continue;
      if (segmentsAreDuplicate(segA, segB)) {
        reportedDupSegIds.add(segB.id);
        const segBTotal = segCountByShape.get(segB.shapeIndex) ?? 1;
        const removeWhole = segA.shapeIndex !== segB.shapeIndex && segBTotal === 1;
        duplicateSegments.push({
          id: `dup-seg:${segA.id}-${segB.id}`,
          kind: 'duplicate-segment',
          severity: 'warning',
          point: segB.a,
          pointB: segB.b,
          bulge: segB.bulge,
          labelKey: 'sketch.diag.duplicateLabel',
          detailText: `${dist2(segB.a, segB.b).toFixed(1)} mm`,
          bounds: zoomBoxForPair(segB.a, segB.b),
          primaryRepair: {
            kind: 'remove-duplicate',
            duplicateShapeIndex: segB.shapeIndex,
            primaryShapeIndex: segA.shapeIndex,
            segmentStart: segB.a,
            segmentEnd: segB.b,
            segmentBulge: segB.bulge,
            removeWholeShape: removeWhole,
          },
          repairLabelKey: 'sketch.diag.repairRemoveDuplicate',
        });
      }
    }
  }

  // 3. Exact Analytic Self-Intersections / Crossing Segments
  // Precompute AABB pruning in O(1) per pair and cache polyline samples at most once per segment O(S) (#242)
  const hitPad = SKETCH_DIAGNOSTICS_CONSTANTS.intersectionWeldTolMm;
  const sampledPolylines: (readonly SampledSegmentPoint[] | undefined)[] = new Array(segments.length);
  const seenCrossings: P2[] = [];
  for (let i = 0; i < segments.length; i++) {
    const segA = segments[i]!;
    if (reportedDupSegIds.has(segA.id) || dupShapeReported.has(segA.shapeIndex)) continue;
    const aabbA = segmentAabbs[i]!;
    for (let j = i + 1; j < segments.length; j++) {
      const segB = segments[j]!;
      if (reportedDupSegIds.has(segB.id) || dupShapeReported.has(segB.shapeIndex)) continue;
      if (!aabbOverlaps(aabbA, segmentAabbs[j]!, hitPad)) continue;
      const needsPoly = segA.kind === 'bezier' || segB.kind === 'bezier';
      const polyA = needsPoly ? (sampledPolylines[i] ??= sampleSegmentPolyline(segA, 24)) : undefined;
      const polyB = needsPoly ? (sampledPolylines[j] ??= sampleSegmentPolyline(segB, 24)) : undefined;
      const hits = findSegmentPairIntersections(segA, segB, polyA, polyB);
      for (const hit of hits) {
        if (seenCrossings.some(p => dist2(p, hit.point) < 0.08)) continue;
        seenCrossings.push(hit.point);
        selfIntersections.push({
          id: `crossing:${segA.id}-${segB.id}:${seenCrossings.length}`,
          kind: 'self-intersection',
          severity: 'error',
          point: hit.point,
          labelKey: 'sketch.diag.selfIntersectionLabel',
          detailText: `(${hit.point[0].toFixed(1)}, ${hit.point[1].toFixed(1)})`,
          bounds: zoomBoxForPoint(hit.point, 12),
          primaryRepair: {
            kind: 'split-intersection',
            point: hit.point,
            segAStart: segA.a,
            segAEnd: segA.b,
            segBStart: segB.a,
            segBEnd: segB.b,
            tA: hit.tA,
            tB: hit.tB,
          },
          repairLabelKey: 'sketch.diag.repairSplit',
        });
      }
    }
  }

  // 4. Solver Constraint Conflicts (reusing #202 DOF report)
  const dofReport = precomputed && 'dofReport' in precomputed
    ? (precomputed.dofReport ?? null)
    : computeSketchDofReport(sketch);
  if (dofReport) {
    for (const item of dofReport.items) {
      if (item.kind !== 'conflict') continue;
      const b = item.bounds ?? zoomBoxForPoint([0, 0]);
      const cx = (b[0][0] + b[1][0]) * 0.5;
      const cy = (b[0][1] + b[1][1]) * 0.5;
      solverConflicts.push({
        id: `conflict:${item.id}`,
        kind: 'solver-conflict',
        severity: 'error',
        point: [cx, cy],
        labelKey: 'sketch.diag.solverConflictLabel',
        labelVars: { name: item.label },
        detailText: item.detail,
        bounds: b,
        primaryRepair: {
          kind: 'remove-conflict-constraint',
          constraintId: item.id,
        },
        secondaryRepair: {
          kind: 'convert-conflict-driven',
          constraintId: item.id,
        },
        repairLabelKey: 'sketch.diag.repairRemoveConstraint',
        secondaryRepairLabelKey: 'sketch.diag.repairConvertDriven',
      });
    }
  }

  const regions = precomputed?.regions !== undefined
    ? precomputed.regions
    : (() => {
        const eligible = expandSketchShapesForRegions(shapes);
        return eligible.length > 0 ? detectSketchRegions(eligible).filter(r => Math.abs(r.area) >= 0.05) : [];
      })();
  const canExtrude = regions.length > 0 || hasAutoExtrudableRegion(shapes, sketch.selectedRegionIds);

  const issues: SketchDiagnosticIssue[] = [
    ...solverConflicts,
    ...selfIntersections,
    ...microGaps,
    ...openEndpoints,
    ...duplicateSegments,
  ];

  return {
    issues,
    microGaps,
    openEndpoints,
    selfIntersections,
    duplicateSegments,
    solverConflicts,
    totalIssueCount: issues.length,
    openEndCount: trulyOpenEnds.length,
    regionCount: regions.length,
    canExtrude,
  };
}

/**
 * Produces an explainable, actionable diagnostic summary replacing vague `"profile not closed"` copy.
 */
export function formatExplainableDiagnosticSummary(
  report: SketchDiagnosticsReport,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (report.microGaps.length > 0) {
    const first = report.microGaps[0]!;
    return t('sketch.diag.summaryMicroGap', {
      ends: Math.max(2, report.openEndCount),
      gap: (first.distanceMm ?? 0).toFixed(2),
    });
  }
  if (report.selfIntersections.length > 0) {
    return t('sketch.diag.summarySelfIntersection', { count: report.selfIntersections.length });
  }
  if (report.solverConflicts.length > 0) {
    return t('sketch.diag.summarySolverConflict', { count: report.solverConflicts.length });
  }
  if (report.duplicateSegments.length > 0) {
    return t('sketch.diag.summaryDuplicate', { count: report.duplicateSegments.length });
  }
  if (report.openEndpoints.length > 0) {
    const first = report.openEndpoints[0]!;
    return t('sketch.diag.summaryOpenEndpoints', {
      ends: Math.max(2, report.openEndCount),
      gap: (first.distanceMm ?? 0).toFixed(1),
    });
  }
  return t('sketch.diag.summaryHealthy');
}

function reversePolygonChain(poly: Polygon): { points: P2[]; bulges: number[] } {
  const n = poly.points.length;
  const pts: P2[] = [];
  for (let i = n - 1; i >= 0; i--) {
    pts.push([poly.points[i]![0], poly.points[i]![1]]);
  }
  const bulges: number[] = [];
  for (let i = n - 2; i >= 0; i--) {
    bulges.push(-(poly.bulges?.[i] ?? 0));
  }
  return { points: pts, bulges };
}

function normalizeBulges(bulges: readonly number[]): number[] | undefined {
  return bulges.some(b => Math.abs(b) > 1e-6) ? [...bulges] : undefined;
}

function findMatchingNetworkSegment(
  net: CanvasVectorNetwork,
  start: P2,
  end: P2,
): { readonly segId: string; readonly reversed: boolean } | null {
  const vMap = new Map(net.vertices.map(v => [v.id, v] as const));
  let best: { segId: string; reversed: boolean; err: number } | null = null;
  for (const seg of net.segments) {
    const va = vMap.get(seg.startVertexId);
    const vb = vMap.get(seg.endVertexId);
    if (!va || !vb) continue;
    const pa: P2 = [va.x, va.y];
    const pb: P2 = [vb.x, vb.y];
    const errFwd = dist2(pa, start) + dist2(pb, end);
    const errRev = dist2(pa, end) + dist2(pb, start);
    const err = Math.min(errFwd, errRev);
    if (err <= 0.25 && (!best || err < best.err)) {
      best = { segId: seg.id, reversed: errRev < errFwd, err };
    }
  }
  return best ? { segId: best.segId, reversed: best.reversed } : null;
}

function weldTwoNetworkVertices(
  net: CanvasVectorNetwork,
  keepId: string,
  dropId: string,
  targetPoint: P2,
): CanvasVectorNetwork {
  if (keepId === dropId) {
    return {
      ...net,
      vertices: net.vertices.map(v => (v.id === keepId ? { ...v, x: targetPoint[0], y: targetPoint[1] } : v)),
    };
  }
  const vertices = net.vertices
    .filter(v => v.id !== dropId)
    .map(v => (v.id === keepId ? { ...v, x: targetPoint[0], y: targetPoint[1] } : v));
  const segments = net.segments
    .map(s => ({
      ...s,
      startVertexId: s.startVertexId === dropId ? keepId : s.startVertexId,
      endVertexId: s.endVertexId === dropId ? keepId : s.endVertexId,
    }))
    .filter(s => s.startVertexId !== s.endVertexId);
  return { ...net, vertices, segments };
}

/**
 * Executes a 1-Click Diagnostic Repair cleanly on `sketch`, returning a fresh `SketchState`
 * suitable for `updateSketchWithHistory` (1-step ⌘Z Undo & ⌘⇧Z Redo).
 */
export function applySketchDiagnosticRepair(
  sketch: SketchState,
  repair: SketchDiagnosticRepairAction,
): SketchDiagnosticRepairResult {
  const errReason = (key: StudioMessageKey) => studioT(loadStudioLocale(), key);
  const shapes = getSketchShapes(sketch);

  if (repair.kind === 'merge-gap') {
    const shA = shapes[repair.shapeIndexA];
    const shB = shapes[repair.shapeIndexB];
    if (!shA || shA.kind !== 'polygon' || !shB || shB.kind !== 'polygon') {
      return { ok: false, reason: errReason('sketch.diag.err.openEndpointMissing') };
    }

    // Same chain: snap start & end together to midpoint and close the loop cleanly!
    if (repair.shapeIndexA === repair.shapeIndexB) {
      const pts = shA.points.map(p => [p[0], p[1]] as P2);
      const rawBulges = shA.bulges ? [...shA.bulges] : Array(pts.length).fill(0);
      const hasBulge = rawBulges.some(b => Math.abs(b) > 1e-5);
      if (pts.length < 3 && !hasBulge) {
        return { ok: false, reason: errReason('sketch.diag.err.lineNeedsThreeVertices') };
      }
      // Collapse last vertex onto first at exact midpoint when >= 3 points, closing the micro-gap
      let nextPts: P2[];
      let nextBulges: number[];
      if (pts.length >= 4 && dist2(pts[0]!, pts[pts.length - 1]!) <= SKETCH_DIAGNOSTICS_CONSTANTS.microGapMaxMm + 0.1) {
        nextPts = [repair.midpoint, ...pts.slice(1, pts.length - 1)];
        nextBulges = rawBulges.slice(0, nextPts.length);
      } else {
        // 3-point open chain or 2-vertex curved loop -> set closed: true directly
        nextPts = pts;
        nextBulges = rawBulges.slice(0, nextPts.length);
        while (nextBulges.length < nextPts.length) nextBulges.push(0);
      }
      const closedPoly: Polygon = {
        ...shA,
        points: nextPts,
        bulges: normalizeBulges(nextBulges),
        closed: true,
        pending: false,
      };
      const updatedShapes = shapes.map((s, idx) => (idx === repair.shapeIndexA ? closedPoly : s));
      return {
        ok: true,
        next: applyShapesToSketch(sketch, updatedShapes, repair.shapeIndexA, { preserveRegions: false }),
        summaryKey: 'sketch.diag.repairedMergedClosed',
        summaryVars: { gap: repair.distanceMm.toFixed(2) },
      };
    }

    // Two distinct open chains: orient A so its `endA` is at the tail, orient B so its `endB` is at the head, merge at midpoint!
    const normA = repair.endA === 'end'
      ? { points: shA.points.map(p => [p[0], p[1]] as P2), bulges: Array.from({ length: Math.max(0, shA.points.length - 1) }, (_, i) => shA.bulges?.[i] ?? 0) }
      : reversePolygonChain(shA);
    const normB = repair.endB === 'start'
      ? { points: shB.points.map(p => [p[0], p[1]] as P2), bulges: Array.from({ length: Math.max(0, shB.points.length - 1) }, (_, i) => shB.bulges?.[i] ?? 0) }
      : reversePolygonChain(shB);

    const mergedPts: P2[] = [
      ...normA.points.slice(0, -1),
      [repair.midpoint[0], repair.midpoint[1]],
      ...normB.points.slice(1),
    ];
    const mergedBulges: number[] = [...normA.bulges, ...normB.bulges];

    // Check if the two outer ends now also meet within microGapMaxMm -> close cleanly into a closed loop!
    let closed = false;
    const outerGap = mergedPts.length >= 3 ? dist2(mergedPts[0]!, mergedPts[mergedPts.length - 1]!) : Infinity;
    let finalPts = mergedPts;
    let finalBulges = mergedBulges;
    if (outerGap <= SKETCH_DIAGNOSTICS_CONSTANTS.duplicateTolMm && mergedPts.length >= 4) {
      const outerMid: P2 = [
        (mergedPts[0]![0] + mergedPts[mergedPts.length - 1]![0]) * 0.5,
        (mergedPts[0]![1] + mergedPts[mergedPts.length - 1]![1]) * 0.5,
      ];
      finalPts = [outerMid, ...mergedPts.slice(1, -1)];
      finalBulges = mergedBulges.slice(0, finalPts.length);
      closed = true;
    } else if (outerGap <= SKETCH_DIAGNOSTICS_CONSTANTS.duplicateTolMm && mergedPts.length === 3) {
      finalPts = [mergedPts[0]!, mergedPts[1]!];
      finalBulges = [mergedBulges[0] ?? 0, mergedBulges[1] ?? 0];
      closed = finalBulges.some(b => Math.abs(b) > 1e-5);
    }

    const joinedPoly: Polygon = {
      ...shA,
      points: finalPts,
      bulges: normalizeBulges(finalBulges),
      closed,
      pending: false,
    };
    const keepIdx = Math.min(repair.shapeIndexA, repair.shapeIndexB);
    const dropIdx = Math.max(repair.shapeIndexA, repair.shapeIndexB);
    const updatedShapes = shapes
      .map((s, idx) => (idx === keepIdx ? joinedPoly : s))
      .filter((_, idx) => idx !== dropIdx);

    return {
      ok: true,
      next: applyShapesToSketch(sketch, updatedShapes, keepIdx, { preserveRegions: false }),
      summaryKey: closed ? 'sketch.diag.repairedMergedClosed' : 'sketch.diag.repairedMergedOpen',
      summaryVars: { gap: repair.distanceMm.toFixed(2) },
    };
  }

  if (repair.kind === 'close-chain') {
    const sh = shapes[repair.shapeIndex];
    if (!sh || sh.kind !== 'polygon' || sh.closed) {
      return { ok: false, reason: errReason('sketch.diag.err.chainClosedOrMissing') };
    }
    const hasBulge = Boolean(sh.bulges?.some(b => Math.abs(b) > 1e-5));
    if (sh.points.length < 3 && !hasBulge) {
      return { ok: false, reason: errReason('sketch.diag.err.addPointBeforeClose') };
    }
    const bulges = sh.bulges ? [...sh.bulges] : undefined;
    if (bulges) {
      while (bulges.length < sh.points.length) bulges.push(0);
    }
    const closedPoly: Polygon = {
      ...sh,
      bulges,
      closed: true,
      pending: false,
    };
    const updatedShapes = shapes.map((s, idx) => (idx === repair.shapeIndex ? closedPoly : s));
    return {
      ok: true,
      next: applyShapesToSketch(sketch, updatedShapes, repair.shapeIndex, { preserveRegions: false }),
      summaryKey: 'sketch.diag.repairedClosedChain',
    };
  }

  if (repair.kind === 'split-intersection') {
    let net = importSketchToVectorNetwork(sketch);
    const matchA = findMatchingNetworkSegment(net, repair.segAStart, repair.segAEnd);
    const matchB = findMatchingNetworkSegment(net, repair.segBStart, repair.segBEnd);
    if (!matchA || !matchB) {
      return { ok: false, reason: errReason('sketch.diag.err.intersectingSegmentsNotFound') };
    }
    const tA = matchA.reversed ? 1 - repair.tA : repair.tA;
    const splitA = insertMidPathVertexOnSegment(net, matchA.segId, tA);
    if (!splitA.ok) {
      return { ok: false, reason: errReason('sketch.diag.err.splitFirstFailed') };
    }
    net = splitA.next;
    const matchBAfter = findMatchingNetworkSegment(net, repair.segBStart, repair.segBEnd);
    if (!matchBAfter) {
      return { ok: false, reason: errReason('sketch.diag.err.locateSecondAfterSplitFailed') };
    }
    const tB = matchBAfter.reversed ? 1 - repair.tB : repair.tB;
    const splitB = insertMidPathVertexOnSegment(net, matchBAfter.segId, tB);
    if (!splitB.ok) {
      return { ok: false, reason: errReason('sketch.diag.err.splitSecondFailed') };
    }
    net = weldTwoNetworkVertices(splitB.next, splitA.insertedVertexId, splitB.insertedVertexId, repair.point);
    const exported = exportVectorNetworkToSketchShapes(net);
    return {
      ok: true,
      next: applyShapesToSketch(sketch, exported, undefined, { preserveRegions: false }),
      summaryKey: 'sketch.diag.repairedSplitIntersection',
    };
  }

  if (repair.kind === 'remove-duplicate') {
    if (repair.removeWholeShape) {
      if (repair.duplicateShapeIndex < 0 || repair.duplicateShapeIndex >= shapes.length) {
        return { ok: false, reason: errReason('sketch.diag.err.duplicateShapeMissing') };
      }
      const remaining = shapes.filter((_, idx) => idx !== repair.duplicateShapeIndex);
      return {
        ok: true,
        next: applyShapesToSketch(sketch, remaining, undefined, { preserveRegions: false }),
        summaryKey: 'sketch.diag.repairedRemovedDuplicate',
      };
    }
    // Remove single overlapping segment from vector network cleanly
    if (repair.segmentStart && repair.segmentEnd) {
      const net = importSketchToVectorNetwork(sketch);
      const vMap = new Map(net.vertices.map(v => [v.id, v] as const));
      const matchingIds: string[] = [];
      for (const seg of net.segments) {
        const va = vMap.get(seg.startVertexId);
        const vb = vMap.get(seg.endVertexId);
        if (!va || !vb) continue;
        const pa: P2 = [va.x, va.y];
        const pb: P2 = [vb.x, vb.y];
        const tol = SKETCH_DIAGNOSTICS_CONSTANTS.duplicateTolMm;
        const fwd = dist2(pa, repair.segmentStart) <= tol && dist2(pb, repair.segmentEnd) <= tol;
        const rev = dist2(pa, repair.segmentEnd) <= tol && dist2(pb, repair.segmentStart) <= tol;
        if (fwd || rev) matchingIds.push(seg.id);
      }
      if (matchingIds.length >= 2) {
        const dropId = matchingIds[matchingIds.length - 1]!;
        const nextNet: CanvasVectorNetwork = {
          ...net,
          segments: net.segments.filter(s => s.id !== dropId),
        };
        const exported = exportVectorNetworkToSketchShapes(nextNet);
        return {
          ok: true,
          next: applyShapesToSketch(sketch, exported, undefined, { preserveRegions: false }),
          summaryKey: 'sketch.diag.repairedRemovedDuplicate',
        };
      }
    }
    return { ok: false, reason: errReason('sketch.diag.err.duplicateSegmentNotFound') };
  }

  if (repair.kind === 'remove-conflict-constraint') {
    const removed = removeConstraintGlyphFromSketch(sketch, repair.constraintId);
    if (!removed.ok) {
      return { ok: false, reason: errReason('sketch.diag.err.conflictConstraintNotFound') };
    }
    return {
      ok: true,
      next: removed.next,
      summaryKey: 'sketch.diag.repairedRemovedConstraint',
      summaryVars: { label: removed.removedLabel },
    };
  }

  if (repair.kind === 'convert-conflict-driven') {
    const alt = applyConstraintConflictAlternative(sketch, {
      kind: 'add-driven-dimension',
      labelKey: 'sketch.constraint.altAddDrivenDim',
    });
    if (alt.ok) {
      return {
        ok: true,
        next: alt.next,
        summaryKey: 'sketch.diag.repairedConvertedDriven',
      };
    }
    // Fallback: remove conflicting constraint if no active picked edge for driven dim
    const removed = removeConstraintGlyphFromSketch(sketch, repair.constraintId);
    if (removed.ok) {
      return {
        ok: true,
        next: removed.next,
        summaryKey: 'sketch.diag.repairedRemovedConstraint',
        summaryVars: { label: removed.removedLabel },
      };
    }
    return { ok: false, reason: alt.reason };
  }

  return { ok: false, reason: errReason('sketch.diag.err.unsupportedRepair') };
}
