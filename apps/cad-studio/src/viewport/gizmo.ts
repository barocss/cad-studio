// Direct manipulation in the viewport, as CAD tools draw it: a transform gizmo of a fixed size on screen
// (an arrow per axis, a square per plane to move in two axes at once, a quarter arc per axis facing the
// camera to turn about it) and feature handles (an arrow that drags one dimension). Pure geometry: what to
// draw in screen space for a camera, which handle a point hits, and what a drag means in mm or degrees.
// The viewport draws and dispatches; callers apply the values.
import type { Vec3 } from '@barocss/cad-model/engine';
import { segmentDistance as segDist, insideRing as insidePolygon } from '@barocss/cad-model/engine/geom2';
import { cross } from '@barocss/cad-model/engine';

export type { Axis3 } from '@barocss/cad-model/engine';
import type { Axis3 } from '@barocss/cad-model/engine';
type XY = [number, number];
export type GizmoCancelReason = 'pointercancel' | 'lostpointercapture' | 'session-change' | 'unmount' | 'escape' | 'invalid-projection';
export type SplitGizmoAxis = 'x' | 'y' | 'z' | 'n';
export type MirrorGizmoPlane = 'yz' | 'xz' | 'xy';
export interface MirrorGizmoPlaneBar {
  readonly activePlane: MirrorGizmoPlane | null;
  onSelectPlane(plane: MirrorGizmoPlane): void;
}
export interface TurnRingSpec {
  readonly id: string;
  /** Unit axis of rotation in world coordinates. */
  readonly axis: Vec3;
  /** Unit in-plane radial direction (perpendicular to axis) used as 0° reference for the arc. */
  readonly radial: Vec3;
  /** Short display label (e.g. 'Tilt U', 'Tilt V'). */
  readonly label: string;
  /** Optional idle stroke color. */
  readonly color?: string;
  /** Optional snap increment in degrees (default 5; Shift: 1). */
  readonly snapDeg?: number;
  /** Current angle value in degrees (e.g. Extrude draft angle), used to position a drag knob along the arc. */
  readonly valueDeg?: number;
  /** Optional compact radius scale relative to `P.size` (default 0.82). */
  readonly radiusScale?: number;
  /** Optional angle range `[min, max]` in degrees for mapping `valueDeg` along the arc. */
  readonly rangeDeg?: readonly [number, number];
  /** Render as a compact draft/taper arc with a circular drag knob and angle pill. */
  readonly style?: 'draft-knob';
}
export interface SplitGizmoAxisBar {
  readonly activeAxis: SplitGizmoAxis;
  onSelectAxis(axis: SplitGizmoAxis): void;
}
export interface TransformGizmo {
  /** Where the handles sit (world, mm). */
  origin: Vec3;
  /** Changes only when the document or consumer session is replaced; stable through onStart and draft renders. */
  sessionKey?: string | number | object;
  /** Axes it moves along (with a plane square for each pair of them) and turns about (world X, Y, Z). */
  move?: readonly Axis3[];
  /** One signed translation along a unit direction in world coordinates (with optional accent color & click handler, e.g. Draft pull flip). */
  moveAlong?: { direction: Vec3; label: string; color?: string; onClick?: () => void };
  turn?: readonly Axis3[];
  /** One rotation about a unit world direction, with an in-plane unit radial to draw its arc. */
  turnAlong?: { direction: Vec3; radial: Vec3; label: string };
  /** Custom world-space rotation rings (e.g. 2 orthogonal tilt arcs for Split Any Direction). */
  turnRings?: readonly TurnRingSpec[];
  /** Optional live 0ms cutting/reference plane quad anchored at `origin` so split plane tracks drag without worker lag. */
  previewPlane?: { readonly u: Vec3; readonly v: Vec3; readonly halfU: number; readonly halfV: number; readonly color?: string };
  /** Optional 0ms circular pattern visual guide (rotation axis rod, full orbit circle, active span arc, radial spokes & copy dots). */
  patternGuide?: { readonly axis: Vec3; readonly radial: Vec3; readonly radius: number; readonly spanDeg: number; readonly count: number; readonly color?: string };
  /** Optional 0ms linear pattern visual guide (direction rail, copy station dots & live spacing/count pill). */
  linearPatternGuide?: {
    readonly dir: Vec3;
    readonly spacing: number;
    readonly count: number;
    readonly dir2?: Vec3;
    readonly spacing2?: number;
    readonly count2?: number;
    readonly color?: string;
  };
  /** Optional 0ms curve pattern visual guide (3D sampled guide polyline, copy station dots & length/count pill). */
  curvePatternGuide?: { readonly pathPoints: readonly Vec3[]; readonly stationPoints: readonly Vec3[]; readonly totalLengthMm: number; readonly count: number; readonly color?: string };
  /** Optional on-gizmo floating axis switcher pill (used by Split). */
  axisBar?: SplitGizmoAxisBar;
  /** Optional on-gizmo floating YZ/XZ/XY plane switcher pill (used by Mirror). */
  mirrorPlaneBar?: MirrorGizmoPlaneBar;
  /** Degrees a turn snaps to (default 15; Shift: 1), per axis when one axis is held to steps (90). */
  turnSnap?: (axis: Axis3) => number;
  /** The pointer and modifier state at the start of this drag. */
  onStart?(pointerId: number, shiftKey: boolean): void;
  /** Escape drops this drag and leaves its editor open. */
  cancelOnEscape?: true;
  /** Cancels this pointer's drag without committing its draft. */
  onCancel?(pointerId: number, reason: GizmoCancelReason): void;
  /** The whole move from the drag's start (mm, snapped to 1 mm; Shift: 0.1), live and once more at the end. May return the applied delta when clamped (e.g. Contact Stop). */
  onMove?(delta: Vec3, done: boolean, pointerId?: number): Vec3 | void;
  /** The whole turn from the drag's start (degrees, right-handed about the axis). */
  onTurn?(axis: Axis3, degrees: number, done: boolean, pointerId?: number): void;
  onTurnAlong?(degrees: number, done: boolean, pointerId?: number): void;
  onTurnRing?(index: number, degrees: number, done: boolean, pointerId?: number): void;
  /** Scale cubes: a cube at the centre and one along each axis; `onScale` gets the factor from the drag's start (×, 0.05 steps; Shift: 0.01) and the dragged axis (`null` for centre). */
  scale?: boolean;
  scaleMode?: 'uniform' | 'non-uniform';
  onScale?(factor: number, done: boolean, pointerId?: number, axis?: Axis3 | null): void;
}
export interface ScalarHandleDraft {
  remember(values: object, wall?: object): void;
  cancel(): void;
}

/** One dimension dragged along a direction: `value` at the start, `toValue` maps the mm moved to the new value. */
export interface FeatureHandle {
  id: string; at: Vec3; dir: Vec3; label: string; value: number;
  screenOffset?: number;
  /** The source that owns the pointer-down scalar conversion. */
  scalarDragSession?: object;
  /** Own a transient edit from pointer-down through normal release or cancellation. */
  captureScalarDraft?(): ScalarHandleDraft | undefined;
  /** A scoped History radius handle still awaiting original-edge proof. */
  historyFilletProofPending?: true | 'circular' | 'pair' | 'group';
  /**
   * An angle instead (degrees): an arc about `axis` through `centre`, from `from` (a point on it) as far
   * as the value; dragging it round sweeps the angle, `toValue` getting the degrees swept.
   */
  arc?: { centre: Vec3; axis: Vec3; from: Vec3; worldPlane?: true };
  /**
   * Two values at once (a hole's centre on its face): a puck at `at` dragged in the plane of `dir` and
   * `dir2`; mm along `dir` go to `toValue`, along `dir2` to `toValue2` from `value2`.
   */
  plane?: { dir2: Vec3; value2: number; toValue2(start: number, mm: number): number };
  toValue(start: number, mm: number): number;
  format(value: number): string;
  onDrag(value: number, done: boolean, value2?: number, draft?: ScalarHandleDraft | 'click-open', shiftKey?: boolean): void;
  /** Unified Smart Direct Manipulator handle (Face Push/Pull, Cylinder Resize, Edge Fillet/Chamfer/Slide). */
  smartDirect?: true;
  /** Accent color family for Smart Direct Manipulator handles. */
  accent?: 'direct' | 'fillet' | 'slide';
  /** Short hover tooltip describing drag & Shift-drag behavior. */
  hint?: string;
  /** Cancel callback invoked when Escape or pointer-cancel aborts a Smart Direct drag. */
  onCancelDrag?(): void;
  /**
   * Roadmap 20 ④ ⑥: the value's unit ('mm', '°' or a count's own), the command it belongs to (`owner`, compared by identity),
   * and while that command runs (`editing`) a typed value for it.
   */
  unit?: string; owner?: unknown; editing?: boolean;
  /** A Shift click can select geometry below this idle feature handle. */
  shiftPick?: true;
  onType?(value: number): void;
}
export type GizmoHit = { kind: 'move' | 'turn'; axis: Axis3 } | { kind: 'move-along' } | { kind: 'turn-along' } | { kind: 'turn-ring'; index: number } | { kind: 'plane'; axes: [Axis3, Axis3] } | { kind: 'handle'; index: number } | { kind: 'scale'; axis: Axis3 | null };
/** Screen projection, the camera's forward direction, and `size`: world mm that make the gizmo's full size on screen there. */
export interface Projector { project(p: Vec3): XY; forward: Vec3; size: number }

export const AXIS_COLORS = ['#e5534b', '#57b26b', '#4f8ff7'] as const;
export const GIZMO_PX = 84;
const unitAxis = (k: Axis3): Vec3 => { const a: Vec3 = [0, 0, 0]; a[k] = 1; return a; };
const at = (o: Vec3, terms: [Vec3, number][]): Vec3 => [0, 1, 2].map(k => terms.reduce((s, [d, t]) => s + d[k] * t, o[k])) as Vec3;
/** +1 or −1: which way along an axis faces the camera (handles sit on the near side). */
const toward = (P: Projector, k: Axis3) => P.forward[k] > 0 ? -1 : 1;
const PAIRS: [Axis3, Axis3][] = [[0, 1], [1, 2], [0, 2]];

function localTurnArc(g: TransformGizmo, P: Projector, origin: XY) {
  if (!g.turnAlong) return null;
  const { direction, radial, label } = g.turnAlong, v = cross(direction, radial), r = 0.82 * P.size;
  const project = (angle: number) => P.project(at(g.origin, [[radial, r * Math.cos(angle)], [v, r * Math.sin(angle)]]));
  const a = project(0), b = project(Math.PI / 2);
  const ax = a[0] - origin[0], ay = a[1] - origin[1], bx = b[0] - origin[0], by = b[1] - origin[1];
  // Hide an arc whose projected plane is too narrow to pick the angle reliably.
  const width = Math.abs(ax * by - ay * bx) / Math.max(Math.hypot(ax, ay), Math.hypot(bx, by));
  if (!Number.isFinite(width) || width < 12) return null;
  const points = Array.from({ length: 19 }, (_, i) => project((0.06 + 0.88 * i / 18) * Math.PI / 2));
  return points.every(point => point.every(Number.isFinite)) ? { points, label } : null;
}

/** The gizmo in screen space: arrows (shaft start and tip), plane squares and turn arcs (polylines). */
export function layout(g: TransformGizmo, P: Projector) {
  const o = P.project(g.origin), s = P.size, move = g.move ?? [];
  // An arrow pointing at the camera shrinks to a dot: it is left out (no reliable drag along it).
  const arrow = (direction: Vec3) => ({ from: P.project(at(g.origin, [[direction, 0.2 * s]])), to: P.project(at(g.origin, [[direction, s]])) });
  const dragVisible = ({ to }: { to: XY }) => Math.hypot(to[0] - o[0], to[1] - o[1]) >= 0.3 * GIZMO_PX;
  const arrows = move.map(axis => ({ axis, ...arrow(unitAxis(axis)) })).filter(dragVisible);
  const directionArrow = g.moveAlong ? { ...arrow(g.moveAlong.direction), label: g.moveAlong.label, color: g.moveAlong.color } : null;
  const along = directionArrow && dragVisible(directionArrow) ? directionArrow : null;
  const planes = PAIRS.filter(([a, b]) => move.includes(a) && move.includes(b)).map(axes => {
    // Between the two arrows (positive axes), as CAD tools place them.
    const [a, b] = axes, ua = unitAxis(a), ub = unitAxis(b);
    const corner = (i: number, j: number) => P.project(at(g.origin, [[ua, s * i], [ub, s * j]]));
    return { axes, points: [corner(0.26, 0.26), corner(0.5, 0.26), corner(0.5, 0.5), corner(0.26, 0.5)] };
  });
  const arcs = (g.turn ?? []).map(axis => {
    const [u, v] = [((axis + 1) % 3) as Axis3, ((axis + 2) % 3) as Axis3], su = toward(P, u), sv = toward(P, v), r = 0.82 * s; // past the plane squares' corners (0.71)
    const points = Array.from({ length: 19 }, (_, i) => { const a = (0.06 + 0.88 * i / 18) * Math.PI / 2; return P.project(at(g.origin, [[unitAxis(u), su * r * Math.cos(a)], [unitAxis(v), sv * r * Math.sin(a)]])); });
    return { axis, points };
  });
  const customArcs = (g.turnRings ?? []).flatMap((ring, index) => {
    const kLen = Math.hypot(ring.axis[0], ring.axis[1], ring.axis[2]);
    const uLen = Math.hypot(ring.radial[0], ring.radial[1], ring.radial[2]);
    if (!Number.isFinite(kLen) || kLen < 1e-6 || !Number.isFinite(uLen) || uLen < 1e-6) return [];
    const k: Vec3 = [ring.axis[0] / kLen, ring.axis[1] / kLen, ring.axis[2] / kLen];
    const u: Vec3 = [ring.radial[0] / uLen, ring.radial[1] / uLen, ring.radial[2] / uLen];
    const v: Vec3 = cross(k, u);
    const vLen = Math.hypot(v[0], v[1], v[2]);
    if (!Number.isFinite(vLen) || vLen < 1e-6) return [];
    const ev: Vec3 = [v[0] / vLen, v[1] / vLen, v[2] / vLen];
    const dotFU = P.forward[0] * u[0] + P.forward[1] * u[1] + P.forward[2] * u[2];
    const dotFV = P.forward[0] * ev[0] + P.forward[1] * ev[1] + P.forward[2] * ev[2];
    let su = dotFU > 0 ? -1 : 1;
    let sv = dotFV > 0 ? -1 : 1;
    const r = (ring.radiusScale ?? 0.82) * s;
    if (ring.style === 'draft-knob') {
      // Open the draft-knob radial arc toward the left side in screen space so it stays
      // opposite the right-anchored inline Distance input box (`거리 [ 8 ] mm`).
      const candidates: ReadonlyArray<readonly [number, number]> = [
        [su, sv],
        [-su, sv],
        [su, -sv],
        [-su, -sv],
      ];
      let best: readonly [number, number] = [su, sv];
      let bestX = Infinity;
      for (const [cu, cv] of candidates) {
        const midPt = P.project(at(g.origin, [[u, cu * r * Math.SQRT1_2], [ev, cv * r * Math.SQRT1_2]]));
        if (midPt.every(Number.isFinite) && midPt[0] < bestX) {
          bestX = midPt[0];
          best = [cu, cv];
        }
      }
      [su, sv] = best;
    }
    const points = Array.from({ length: 19 }, (_, i) => {
      const a = (0.06 + 0.88 * i / 18) * Math.PI / 2;
      return P.project(at(g.origin, [[u, su * r * Math.cos(a)], [ev, sv * r * Math.sin(a)]]));
    });
    if (!points.every(pt => pt.every(Number.isFinite))) return [];
    let knob: XY | undefined;
    if (ring.style === 'draft-knob') {
      const [minDeg, maxDeg] = ring.rangeDeg ?? [-45, 45];
      const span = maxDeg - minDeg;
      const rawT = span > 1e-6 && ring.valueDeg !== undefined && Number.isFinite(ring.valueDeg)
        ? (ring.valueDeg - minDeg) / span
        : 0.5;
      const clampedT = Math.max(0, Math.min(1, rawT));
      const effT = su * sv < 0 ? 1 - clampedT : clampedT;
      const a = (0.06 + 0.88 * effT) * Math.PI / 2;
      const projectedKnob = P.project(at(g.origin, [[u, su * r * Math.cos(a)], [ev, sv * r * Math.sin(a)]]));
      knob = projectedKnob.every(Number.isFinite) ? projectedKnob : points[Math.floor(points.length / 2)];
    }
    return [{
      index,
      id: ring.id,
      label: ring.label,
      color: ring.color,
      points,
      windingSign: su * sv,
      valueDeg: ring.valueDeg,
      style: ring.style,
      knob,
    }];
  });
  // Optional 0ms live preview plane quad (e.g. Split cutting plane locked to gizmo origin during drag).
  const previewPlane = (() => {
    const pp = g.previewPlane;
    if (!pp || !Number.isFinite(pp.halfU) || !Number.isFinite(pp.halfV) || pp.halfU <= 0 || pp.halfV <= 0) return undefined;
    const corners: XY[] = [
      P.project(at(g.origin, [[pp.u, -pp.halfU], [pp.v, -pp.halfV]])),
      P.project(at(g.origin, [[pp.u, pp.halfU], [pp.v, -pp.halfV]])),
      P.project(at(g.origin, [[pp.u, pp.halfU], [pp.v, pp.halfV]])),
      P.project(at(g.origin, [[pp.u, -pp.halfU], [pp.v, pp.halfV]])),
    ];
    if (!corners.every(pt => pt.every(Number.isFinite))) return undefined;
    return { points: corners, color: pp.color ?? '#38bdf8' };
  })();
  // Optional 0ms circular pattern guide (axis line, 360° orbit circle, active sweep arc, radial spokes & copy markers).
  const patternGuide = (() => {
    const pg = g.patternGuide;
    if (!pg || !Number.isFinite(pg.radius) || pg.radius <= 0) return undefined;
    const kLen = Math.hypot(pg.axis[0], pg.axis[1], pg.axis[2]);
    const uLen = Math.hypot(pg.radial[0], pg.radial[1], pg.radial[2]);
    if (kLen < 1e-6 || uLen < 1e-6) return undefined;
    const k: Vec3 = [pg.axis[0] / kLen, pg.axis[1] / kLen, pg.axis[2] / kLen];
    const u: Vec3 = [pg.radial[0] / uLen, pg.radial[1] / uLen, pg.radial[2] / uLen];
    const vRaw = cross(k, u);
    const vLen = Math.hypot(vRaw[0], vRaw[1], vRaw[2]);
    if (vLen < 1e-6) return undefined;
    const v: Vec3 = [vRaw[0] / vLen, vRaw[1] / vLen, vRaw[2] / vLen];
    const r = Math.max(pg.radius, 0.75 * s);
    const axisHalf = Math.max(0.95 * s, r * 0.45);
    const axisA = P.project(at(g.origin, [[k, -axisHalf]]));
    const axisB = P.project(at(g.origin, [[k, axisHalf]]));
    const fullCircle: XY[] = Array.from({ length: 49 }, (_, i) => {
      const a = (i / 48) * Math.PI * 2;
      return P.project(at(g.origin, [[u, r * Math.cos(a)], [v, r * Math.sin(a)]]));
    });
    const clampedSpan = Math.max(1, Math.min(360, pg.spanDeg));
    const sweepSteps = Math.max(12, Math.ceil(clampedSpan / 6));
    const sweepArc: XY[] = Array.from({ length: sweepSteps + 1 }, (_, i) => {
      const a = ((i / sweepSteps) * clampedSpan * Math.PI) / 180;
      return P.project(at(g.origin, [[u, r * Math.cos(a)], [v, r * Math.sin(a)]]));
    });
    const count = Math.max(2, Math.min(64, Math.round(pg.count)));
    const stepDeg = clampedSpan >= 359.5 ? 360 / count : clampedSpan / (count - 1);
    const copyPoints: XY[] = Array.from({ length: count }, (_, i) => {
      const a = (i * stepDeg * Math.PI) / 180;
      return P.project(at(g.origin, [[u, r * Math.cos(a)], [v, r * Math.sin(a)]]));
    });
    if (
      !axisA.every(Number.isFinite) || !axisB.every(Number.isFinite)
      || !fullCircle.every(pt => pt.every(Number.isFinite))
      || !sweepArc.every(pt => pt.every(Number.isFinite))
      || !copyPoints.every(pt => pt.every(Number.isFinite))
    ) {
      return undefined;
    }
    return {
      axisLine: [axisA, axisB] as readonly [XY, XY],
      fullCircle,
      sweepArc,
      copyPoints,
      spanDeg: Math.round(clampedSpan),
      count,
      color: pg.color ?? '#38bdf8',
    };
  })();
  // Optional 0ms linear pattern guide (direction 1 & optional direction 2 rails, copy station dots & spacing/count pill).
  const linearPatternGuide = (() => {
    const lg = g.linearPatternGuide;
    if (!lg || !Number.isFinite(lg.spacing) || Math.abs(lg.spacing) < 1e-6) return undefined;
    const dLen = Math.hypot(lg.dir[0], lg.dir[1], lg.dir[2]);
    if (dLen < 1e-6) return undefined;
    const d: Vec3 = [lg.dir[0] / dLen, lg.dir[1] / dLen, lg.dir[2] / dLen];
    const count = Math.max(2, Math.min(64, Math.round(lg.count)));
    const copyPoints: XY[] = Array.from({ length: count }, (_, i) =>
      P.project(at(g.origin, [[d, i * lg.spacing]])),
    );
    if (!copyPoints.every(pt => pt.every(Number.isFinite))) return undefined;
    let copyPoints2: XY[] | undefined;
    let count2: number | undefined;
    let spacing2: number | undefined;
    if (lg.dir2 && lg.count2 && lg.count2 > 1 && lg.spacing2 !== undefined && Number.isFinite(lg.spacing2) && Math.abs(lg.spacing2) >= 1e-6) {
      const d2Len = Math.hypot(lg.dir2[0], lg.dir2[1], lg.dir2[2]);
      if (d2Len >= 1e-6) {
        const d2: Vec3 = [lg.dir2[0] / d2Len, lg.dir2[1] / d2Len, lg.dir2[2] / d2Len];
        const c2 = Math.max(2, Math.min(64, Math.round(lg.count2)));
        const pts2 = Array.from({ length: c2 }, (_, j) => P.project(at(g.origin, [[d2, j * lg.spacing2!]])));
        if (pts2.every(pt => pt.every(Number.isFinite))) {
          copyPoints2 = pts2;
          count2 = c2;
          spacing2 = Math.round(lg.spacing2 * 10) / 10;
        }
      }
    }
    return {
      copyPoints,
      spacing: Math.round(lg.spacing * 10) / 10,
      count,
      ...(copyPoints2 ? { copyPoints2, count2, spacing2 } : {}),
      color: lg.color ?? '#38bdf8',
    };
  })();
  // Optional 0ms curve pattern guide (3D sampled guide polyline, copy station dots & length/count pill).
  const curvePatternGuide = (() => {
    const cg = g.curvePatternGuide;
    if (!cg || cg.pathPoints.length < 2) return undefined;
    const pathPoints: XY[] = cg.pathPoints.map(pt => P.project(pt));
    const stationPoints: XY[] = cg.stationPoints.map(pt => P.project(pt));
    if (!pathPoints.every(pt => pt.every(Number.isFinite)) || !stationPoints.every(pt => pt.every(Number.isFinite))) {
      return undefined;
    }
    return {
      pathPoints,
      stationPoints,
      totalLengthMm: Math.round(cg.totalLengthMm * 10) / 10,
      count: cg.count,
      color: cg.color ?? '#38bdf8',
    };
  })();
  // Scale cubes: one at the centre, one along each axis (all uniform).
  const cubes = g.scale ? [{ axis: null as Axis3 | null, at: o }, ...([0, 1, 2] as Axis3[]).map(axis => ({ axis: axis as Axis3 | null, at: P.project(at(g.origin, [[unitAxis(axis), 0.8 * s]])) }))] : [];
  return { origin: o, arrows, along, planes, arcs, customArcs, localArc: localTurnArc(g, P, o), cubes, previewPlane, patternGuide, linearPatternGuide, curvePatternGuide };
}
/** Rodrigues: v turned by `a` radians about the unit axis k. */
function turn(v: Vec3, k: Vec3, a: number): Vec3 {
  const c = Math.cos(a), s = Math.sin(a), d = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
  return [0, 1, 2].map(i => v[i] * c + (k[(i + 1) % 3] * v[(i + 2) % 3] - k[(i + 2) % 3] * v[(i + 1) % 3]) * s + k[i] * d * (1 - c)) as Vec3;
}
/** A handle in screen space: an arrow (from, to), or an arc's points ending at its tip. */
export function handleLayout(h: FeatureHandle, P: Projector): { from: XY; to: XY; points?: XY[] } {
  if (h.plane) { const o = P.project(h.at); return { from: o, to: o }; }
  if (h.arc) {
    const { centre: c, axis: k0, from: f } = h.arc, l = Math.hypot(...k0) || 1, k: Vec3 = [k0[0] / l, k0[1] / l, k0[2] / l], r0: Vec3 = [f[0] - c[0], f[1] - c[1], f[2] - c[2]];
    if (Math.abs(h.value) < 1) {
      // Draw a visible ±30° curved rotational guide arc centered on 0° so 0°-default angle handles never collapse to a single dot.
      const guideSpan = 30 * Math.PI / 180;
      const points = Array.from({ length: 7 }, (_, i) => P.project(at(c, [[turn(r0, k, ((i / 6) * 2 - 1) * guideSpan), 1]])));
      return { from: points[0], to: P.project(f), points };
    }
    const n = Math.max(2, Math.ceil(Math.abs(h.value) / 6)), points = Array.from({ length: n + 1 }, (_, i) => P.project(at(c, [[turn(r0, k, h.value * Math.PI / 180 * i / n), 1]])));
    return { from: points[0], to: points[points.length - 1], points };
  }
  const from = P.project(h.at);
  let to = P.project(at(h.at, [[h.dir, 0.62 * P.size]]));
  const rawDx = to[0] - from[0], rawDy = to[1] - from[1], rawLen = Math.hypot(rawDx, rawDy);
  // Keep foreshortened linear arrows long enough to see and grab without disturbing end-on handles (< 4 px).
  if (rawLen >= 4 && rawLen < 34) {
    const ext = 34 / rawLen;
    to = [from[0] + rawDx * ext, from[1] + rawDy * ext];
  }
  if (!h.screenOffset) return { from, to };
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const scale = h.screenOffset / (Math.hypot(dx, dy) || 1);
  return { from: [from[0] - dy * scale, from[1] + dx * scale], to: [to[0] - dy * scale, to[1] + dx * scale] };
}

const polyDist = (p: XY, pts: XY[]) => pts.slice(1).reduce((m, q, i) => Math.min(m, segDist(p, pts[i], q)), Infinity);

/** The handle under a screen point: plane squares, then the nearest arrow, arc or feature handle within a few px. */
export function hitTest(p: XY, g: TransformGizmo | null, handles: readonly FeatureHandle[], P: Projector): GizmoHit | null {
  let best: GizmoHit | null = null, bestD = Infinity;
  const consider = (hit: GizmoHit, d: number, within: number) => { if (d <= within && d < bestD) { best = hit; bestD = d; } };
  if (g) {
    const L = layout(g, P);
    const arrowDistance = ({ from, to }: { from: XY; to: XY }) => {
      const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy) || 1;
      // Cover the entire cone tip (+2 px past `to`) and adjacent axis label (+12 px past `to`).
      const tip: XY = [to[0] + (dx / len) * 14, to[1] + (dy / len) * 14];
      return Math.min(segDist(p, from, tip), Math.hypot(p[0] - to[0], p[1] - to[1]) - 6);
    };
    for (const q of L.planes) if (insidePolygon(p, q.points)) consider({ kind: 'plane', axes: q.axes }, 0, 1);
    for (const a of L.arrows) consider({ kind: 'move', axis: a.axis }, arrowDistance(a), 15);
    if (L.along) consider({ kind: 'move-along' }, arrowDistance(L.along), 15);
    for (const r of L.arcs) consider({ kind: 'turn', axis: r.axis }, polyDist(p, r.points) + 0.5, 14);
    for (const r of L.customArcs) {
      const arcDist = polyDist(p, r.points) + 0.5;
      const knobDist = r.knob ? Math.hypot(p[0] - r.knob[0], p[1] - r.knob[1]) - 4 : Infinity;
      consider({ kind: 'turn-ring', index: r.index }, Math.min(arcDist, knobDist), r.knob ? 15 : 14);
    }
    if (L.localArc) consider({ kind: 'turn-along' }, polyDist(p, L.localArc.points) + 0.5, 14);
    for (const c of L.cubes) consider({ kind: 'scale', axis: c.axis }, Math.max(Math.abs(p[0] - c.at[0]), Math.abs(p[1] - c.at[1])) - (c.axis === null ? 2 : 0), 12);
  }
  handles.forEach((h, index) => {
    const l = handleLayout(h, P);
    if (h.plane) {
      consider({ kind: 'handle', index }, Math.hypot(p[0] - l.to[0], p[1] - l.to[1]) - 9, 16);
      return;
    }
    consider({ kind: 'handle', index }, Math.min(l.points ? polyDist(p, l.points) : segDist(p, l.from, l.to), Math.hypot(p[0] - l.to[0], p[1] - l.to[1]) - 4), 15);
  });
  return best;
}

/** mm moved along a world direction for a screen drag (its screen image measures it). */
export function dragAlong(from: XY, to: XY, origin: Vec3, dir: Vec3, P: Projector): number {
  const a = P.project(origin), b = P.project(at(origin, [[dir, P.size]])), sx = b[0] - a[0], sy = b[1] - a[1], sl = Math.hypot(sx, sy);
  if (sl < 4) return 0; // pointing at the camera: no reliable drag along it
  return ((to[0] - from[0]) * sx + (to[1] - from[1]) * sy) / sl / sl * P.size;
}
/** mm moved along two world axes for a screen drag on their plane square (the drag split between their images). */
export function dragPlane(from: XY, to: XY, origin: Vec3, axes: [Axis3, Axis3], P: Projector): [number, number] {
  return dragIn(from, to, origin, unitAxis(axes[0]), unitAxis(axes[1]), P);
}
/** mm moved along two world directions (a plane through `origin`) for a screen drag. */
export function dragIn(from: XY, to: XY, origin: Vec3, u: Vec3, v: Vec3, P: Projector): [number, number] {
  const o = P.project(origin), ea = P.project(at(origin, [[u, P.size]])), eb = P.project(at(origin, [[v, P.size]]));
  const ax = ea[0] - o[0], ay = ea[1] - o[1], bx = eb[0] - o[0], by = eb[1] - o[1], det = ax * by - ay * bx, dx = to[0] - from[0], dy = to[1] - from[1];
  if (Math.abs(det) < 16) return [0, 0]; // the plane seen edge-on
  return [(dx * by - dy * bx) / det * P.size, (ax * dy - ay * dx) / det * P.size];
}
/**
 * Degrees turned about a world axis through `centre` for a screen drag.
 * Uses the exact projected screen winding of the right-handed `(u, v)` plane basis for face-on/oblique
 * views, and seamlessly projects onto the visible quarter-arc's 3D tangent when viewing nearly edge-on
 * (`|P.forward[axis]| < 0.25`) so dragging along the visible ring never flips direction across `forward[axis] = 0`.
 */
export function dragTurn(from: XY, to: XY, centre: Vec3, axis: Axis3, P: Projector): number {
  const c = P.project(centre);
  const u = ((axis + 1) % 3) as Axis3, v = ((axis + 2) % 3) as Axis3;
  const eu = unitAxis(u), ev = unitAxis(v);
  const pu = P.project(at(centre, [[eu, P.size]])), pv = P.project(at(centre, [[ev, P.size]]));
  const ux = pu[0] - c[0], uy = pu[1] - c[1], vx = pv[0] - c[0], vy = pv[1] - c[1];
  const det = ux * vy - uy * vx;
  const areaRef = Math.hypot(ux, uy) * Math.hypot(vx, vy);

  if (Math.abs(P.forward[axis]) < 0.25 || (areaRef > 1e-6 && Math.abs(det) < 0.15 * areaRef)) {
    // Near edge-on: project the drag onto the screen tangent of the visible quarter-arc midpoint for a +θ right-handed turn.
    const su = toward(P, u), sv = toward(P, v), r = 0.82 * P.size;
    const mid3 = at(centre, [[eu, su * r * Math.SQRT1_2], [ev, sv * r * Math.SQRT1_2]]);
    const t3 = at([0, 0, 0], [[eu, -sv * Math.SQRT1_2], [ev, su * Math.SQRT1_2]]);
    const pMid = P.project(mid3), pTip = P.project(at(mid3, [[t3, r]]));
    const tx = pTip[0] - pMid[0], ty = pTip[1] - pMid[1], tLen = Math.hypot(tx, ty);
    if (tLen >= 1e-3) {
      const proj = ((to[0] - from[0]) * tx + (to[1] - from[1]) * ty) / tLen;
      return (proj / Math.max(tLen, 0.35 * GIZMO_PX)) * (180 / Math.PI);
    }
  }

  const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]), a1 = Math.atan2(to[1] - c[1], to[0] - c[0]);
  let d = (a1 - a0) * 180 / Math.PI; d = ((d + 540) % 360) - 180;
  // `det = cross2D(P(u), P(v))` is the exact signed screen winding of a right-handed +θ sweep (eu → ev).
  if (Math.abs(det) > 1e-6) return det >= 0 ? d : -d;
  return -P.forward[axis] >= 0 ? -d : d;
}
/** Pixels of screen drag along an axis (or center diagonal) that produce +1.0× scale change (#1333). */
const SCALE_DRAG_PX = 120;
/**
 * A scale factor for a screen drag on a scale cube: along an axis cube, projected screen pixels
 * along the axis divided by a consistent screen span (~120 px per +1.0×) so foreshortened axes
 * never jump wildly; at the centre, the drag up and right over the same span.
 */
export function dragScale(from: XY, to: XY, origin: Vec3, axis: Axis3 | null, P: Projector): number {
  const o = P.project(origin);
  if (axis === null) return Math.max(0.01, 1 + ((to[0] - from[0]) - (to[1] - from[1])) / SCALE_DRAG_PX);
  const c = P.project(at(origin, [[unitAxis(axis), 0.8 * P.size]])), dx = c[0] - o[0], dy = c[1] - o[1], l = Math.hypot(dx, dy);
  if (l < 8) return 1;
  const projPx = ((to[0] - from[0]) * dx + (to[1] - from[1]) * dy) / l;
  return Math.max(0.01, 1 + projPx / Math.max(SCALE_DRAG_PX, l));
}
/** Degrees turned about any axis through `centre` for a screen drag (as dragTurn, for a direction not along X, Y or Z). */
export function dragAbout(from: XY, to: XY, centre: Vec3, axis: Vec3, P: Projector): number {
  const len = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const k: Vec3 = [axis[0] / len, axis[1] / len, axis[2] / len];
  const ref: Vec3 = Math.abs(k[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const rawU = cross(ref, k);
  const uLen = Math.hypot(rawU[0], rawU[1], rawU[2]) || 1;
  const eu: Vec3 = [rawU[0] / uLen, rawU[1] / uLen, rawU[2] / uLen];
  const ev: Vec3 = cross(k, eu); // eu × ev = k (right-handed)

  const c = P.project(centre);
  const pu = P.project(at(centre, [[eu, P.size]])), pv = P.project(at(centre, [[ev, P.size]]));
  const ux = pu[0] - c[0], uy = pu[1] - c[1], vx = pv[0] - c[0], vy = pv[1] - c[1];
  const det = ux * vy - uy * vx;
  const areaRef = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  const dotF = k[0] * P.forward[0] + k[1] * P.forward[1] + k[2] * P.forward[2];

  if (Math.abs(dotF) < 0.25 || (areaRef > 1e-6 && Math.abs(det) < 0.15 * areaRef)) {
    const fu = -(P.forward[0] * eu[0] + P.forward[1] * eu[1] + P.forward[2] * eu[2]);
    const fv = -(P.forward[0] * ev[0] + P.forward[1] * ev[1] + P.forward[2] * ev[2]);
    const fLen = Math.hypot(fu, fv) || 1;
    const ru = fu / fLen, rv = fv / fLen, r = 0.82 * P.size;
    const mid3 = at(centre, [[eu, ru * r], [ev, rv * r]]);
    const t3 = at([0, 0, 0], [[eu, -rv], [ev, ru]]);
    const pMid = P.project(mid3), pTip = P.project(at(mid3, [[t3, r]]));
    const tx = pTip[0] - pMid[0], ty = pTip[1] - pMid[1], tLen = Math.hypot(tx, ty);
    if (tLen >= 1e-3) {
      const proj = ((to[0] - from[0]) * tx + (to[1] - from[1]) * ty) / tLen;
      return (proj / Math.max(tLen, 0.35 * GIZMO_PX)) * (180 / Math.PI);
    }
  }

  const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]), a1 = Math.atan2(to[1] - c[1], to[0] - c[0]);
  let d = (a1 - a0) * 180 / Math.PI; d = ((d + 540) % 360) - 180;
  if (Math.abs(det) > 1e-6) return det >= 0 ? d : -d;
  return -dotF >= 0 ? -d : d;
}
export const snapTo = (v: number, step: number) => Math.round(v / step) * step || 0;
