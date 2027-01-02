import { arcOf, type P2, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { sketchFinishInputs } from '../app/sketchControls';
import { unfinishedMaterialChains } from '../app/sketchOpenGuidance';

export type OpenEndRole = 'start' | 'end';

export interface SketchOpenEnd {
  chainIndex: number;
  role: OpenEndRole;
  label: string;
  point: P2;
  pending: boolean;
}

export interface SketchOpenEndChain {
  chainIndex: number;
  start: P2;
  end: P2;
  pending: boolean;
}

export interface SketchOpenEndsReport {
  chains: readonly SketchOpenEndChain[];
  ends: readonly SketchOpenEnd[];
}

export interface ScreenOffset {
  dx: number;
  dy: number;
}

export const EMPTY_OPEN_ENDS_REPORT: SketchOpenEndsReport = { chains: [], ends: [] };

const finitePoint = (point: readonly number[] | undefined): point is P2 =>
  Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);

function pointToSegmentDistance(pt: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(pt[0] - a[0], pt[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq));
  return Math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy));
}

function pointOnArcSegment(pt: P2, a: P2, b: P2, bulge: number, tol: number): boolean {
  const arc = arcOf(a, b, bulge);
  if (!arc || !Number.isFinite(arc.radius) || arc.radius <= 1e-6) return pointToSegmentDistance(pt, a, b) <= tol;
  const distToCenter = Math.hypot(pt[0] - arc.center[0], pt[1] - arc.center[1]);
  if (Math.abs(distToCenter - arc.radius) > tol) return false;
  const ang = Math.atan2(pt[1] - arc.center[1], pt[0] - arc.center[0]);
  const twoPi = Math.PI * 2;
  const angularTol = Math.min(0.1, tol / Math.max(arc.radius, 1e-3) + 1e-4);
  if (arc.sweep >= 0) {
    let delta = (ang - arc.start) % twoPi;
    if (delta < 0) delta += twoPi;
    return delta <= arc.sweep + angularTol || delta >= twoPi - angularTol;
  }
  let delta = (arc.start - ang) % twoPi;
  if (delta < 0) delta += twoPi;
  return delta <= -arc.sweep + angularTol || delta >= twoPi - angularTol;
}

/**
 * Classifies whether an open-chain endpoint already touches another material shape's
 * corner vertex (`'vertex'`) or boundary edge/curve (`'edge'`), e.g. after `Extend (E)`
 * extends a line onto a rectangle edge (#1817).
 */
export function classifyOpenEndBoundaryContact(
  pt: P2,
  ownerShape: SketchShape,
  shapes: readonly SketchShape[],
  tol = 1e-2,
): 'none' | 'edge' | 'vertex' {
  let contact: 'none' | 'edge' | 'vertex' = 'none';
  for (const other of shapes) {
    if (!other || other === ownerShape || other.construction || other.kind === 'text') continue;
    if (other.kind === 'rectangle') {
      const minX = Math.min(other.a[0], other.b[0]);
      const maxX = Math.max(other.a[0], other.b[0]);
      const minY = Math.min(other.a[1], other.b[1]);
      const maxY = Math.max(other.a[1], other.b[1]);
      const corners: readonly P2[] = [
        [minX, minY],
        [maxX, minY],
        [maxX, maxY],
        [minX, maxY],
      ];
      for (const c of corners) {
        if (Math.hypot(pt[0] - c[0], pt[1] - c[1]) <= tol) return 'vertex';
      }
      for (let i = 0; i < 4; i++) {
        if (pointToSegmentDistance(pt, corners[i]!, corners[(i + 1) % 4]!) <= tol) {
          contact = 'edge';
        }
      }
      continue;
    }
    if (other.kind === 'circle') {
      if (Math.abs(Math.hypot(pt[0] - other.c[0], pt[1] - other.c[1]) - other.r) <= tol) {
        contact = 'edge';
      }
      continue;
    }
    if (other.kind === 'slot') {
      const d = pointToSegmentDistance(pt, other.a, other.b);
      if (Math.abs(d - other.r) <= tol) {
        contact = 'edge';
      }
      continue;
    }
    if (other.kind === 'polygon' && other.points.length >= 2) {
      const n = other.points.length;
      for (let i = 0; i < n; i++) {
        const v = other.points[i];
        if (finitePoint(v) && Math.hypot(pt[0] - v[0], pt[1] - v[1]) <= tol) return 'vertex';
      }
      const segCount = other.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const a = other.points[i];
        const b = other.points[(i + 1) % n];
        if (!finitePoint(a) || !finitePoint(b)) continue;
        const bulge = other.bulges?.[i] ?? 0;
        if (Math.abs(bulge) > 1e-6) {
          if (pointOnArcSegment(pt, a, b, bulge, tol)) contact = 'edge';
        } else if (pointToSegmentDistance(pt, a, b) <= tol) {
          contact = 'edge';
        }
      }
    }
  }
  return contact;
}

/**
 * Find the open endpoints of unclosed material Line/Arc chains using the exact same join and
 * eligibility rules that Finish applies. Closed outlines (including self-intersecting ones),
 * construction geometry, endpoints already joined into a closed loop, and endpoints extended
 * cleanly onto another material boundary produce zero markers for the met end (#1817).
 */
export function findSketchOpenEnds(sketch: SketchState): SketchOpenEndsReport {
  if (sketch.band) return EMPTY_OPEN_ENDS_REPORT;
  const { joined } = sketchFinishInputs(sketch);
  const openChains = unfinishedMaterialChains(joined);
  const openBeziers = joined.filter(
    (s): s is Extract<typeof s, { kind: 'bezier' }> =>
      s.kind === 'bezier'
      && !s.construction
      && s.poles.length >= 2
      && finitePoint(s.poles[0])
      && finitePoint(s.poles[s.poles.length - 1])
      && Math.hypot(
        s.poles[s.poles.length - 1]![0] - s.poles[0]![0],
        s.poles[s.poles.length - 1]![1] - s.poles[0]![1],
      ) > 1e-4,
  );
  const totalOpen = openChains.length + openBeziers.length;
  if (!totalOpen) return EMPTY_OPEN_ENDS_REPORT;

  const chains: SketchOpenEndChain[] = [];
  const ends: SketchOpenEnd[] = [];
  const multi = totalOpen > 1;

  for (const [chainIndex, shape] of openChains.entries()) {
    const first = shape.points[0];
    const last = shape.points[shape.points.length - 1];
    if (!finitePoint(first) || !finitePoint(last)) continue;
    const start: P2 = [first[0], first[1]];
    const end: P2 = [last[0], last[1]];
    const startMet = classifyOpenEndBoundaryContact(start, shape, joined) !== 'none';
    const endMet = classifyOpenEndBoundaryContact(end, shape, joined) !== 'none';
    if (startMet && endMet) continue;
    const pending = !!shape.pending;
    const prefix = multi ? `Open ${chainIndex + 1}` : 'Open ';
    chains.push({ chainIndex, start, end, pending });
    if (!startMet) ends.push({ chainIndex, role: 'start', label: `${prefix}A`, point: start, pending });
    if (!endMet) ends.push({ chainIndex, role: 'end', label: `${prefix}B`, point: end, pending });
  }
  for (const [bIdx, shape] of openBeziers.entries()) {
    const chainIndex = openChains.length + bIdx;
    const first = shape.poles[0]!;
    const last = shape.poles[shape.poles.length - 1]!;
    const start: P2 = [first[0], first[1]];
    const end: P2 = [last[0], last[1]];
    const startMet = classifyOpenEndBoundaryContact(start, shape, joined) !== 'none';
    const endMet = classifyOpenEndBoundaryContact(end, shape, joined) !== 'none';
    if (startMet && endMet) continue;
    const prefix = multi ? `Open ${chainIndex + 1}` : 'Open ';
    chains.push({ chainIndex, start, end, pending: false });
    if (!startMet) ends.push({ chainIndex, role: 'start', label: `${prefix}A`, point: start, pending: false });
    if (!endMet) ends.push({ chainIndex, role: 'end', label: `${prefix}B`, point: end, pending: false });
  }
  return { chains, ends };
}

/**
 * Compute per-marker badge offsets in screen pixels so two close endpoints (e.g. a small gap or
 * zoomed-out view) push their badges to opposite sides and remain readable.
 */
export function openEndLabelOffsets(screenPoints: readonly (readonly [number, number])[]): ScreenOffset[] {
  const base: ScreenOffset = { dx: 14, dy: -16 };
  const offsets: ScreenOffset[] = screenPoints.map(() => ({ ...base }));
  for (let i = 0; i < screenPoints.length; i++) {
    for (let j = i + 1; j < screenPoints.length; j++) {
      const dx = screenPoints[j][0] - screenPoints[i][0];
      const dy = screenPoints[j][1] - screenPoints[i][1];
      const dist = Math.hypot(dx, dy);
      if (dist > 64) continue;
      if (dist < 1e-3) {
        offsets[i] = { dx: -54, dy: -18 };
        offsets[j] = { dx: 14, dy: 16 };
      } else {
        const ux = dx / dist, uy = dy / dist;
        offsets[i] = { dx: ux > 0 ? -58 : 14, dy: uy >= 0 ? -18 : 16 };
        offsets[j] = { dx: ux > 0 ? 14 : -58, dy: uy >= 0 ? 16 : -18 };
      }
    }
  }
  return offsets;
}
