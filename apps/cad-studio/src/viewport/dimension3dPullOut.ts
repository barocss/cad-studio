import { cross, dot, len, norm, sub, type Vec3 } from '@barocss/cad-model/engine';
import type {
  MeasureDiameterOverlay,
  MeasureDistanceOverlay,
  MeasureEdgeLengthOverlay,
} from './measureOverlayModel';

export type ScreenXY = readonly [number, number];

export const MEASURE_3D_PULLOUT_DEADZONE_PX = 3.5;
const MAX_PULL_MM = 5000;

export interface Measure3dPullOutInput {
  readonly a: Vec3;
  readonly b: Vec3;
  readonly defaultOffsetDir?: Vec3;
  readonly startClient: ScreenXY;
  readonly currentClient: ScreenXY;
  readonly initialOffsetVec?: Vec3;
  readonly project: (p: Vec3) => readonly number[];
  readonly deadzonePx?: number;
}

export interface Measure3dPullOutResult {
  readonly moved: boolean;
  readonly offsetVec: Vec3;
  readonly liftMm: number;
}

export interface Projected3dPulledGeometry {
  readonly edgeA: ScreenXY;
  readonly edgeB: ScreenXY;
  readonly dimA: ScreenXY;
  readonly dimB: ScreenXY;
  readonly extA: readonly [number, number, number, number];
  readonly extB: readonly [number, number, number, number];
  readonly arrowA: string;
  readonly arrowB: string;
  readonly pillX: number;
  readonly pillY: number;
  readonly lengthPx: number;
}

export type Direct3dPullOutOverlay =
  | MeasureEdgeLengthOverlay
  | MeasureDiameterOverlay
  | MeasureDistanceOverlay;

export interface Direct3dPullOutDraft<TSession = unknown> {
  readonly pointerId: number;
  readonly overlay: Direct3dPullOutOverlay;
  readonly startClient: ScreenXY;
  readonly moved: boolean;
  readonly offsetVec: Vec3;
  readonly session: TSession;
}

export type Direct3dPullOutOutcome<TSession = unknown> =
  | {
      readonly kind: 'commit';
      readonly overlay: Direct3dPullOutOverlay;
      readonly offsetVec: Vec3;
      readonly session: TSession;
    }
  | { readonly kind: 'click' };

/** Begin a pending direct 3D edge/target pull-out gesture on `pointerdown` (zero drift until deadzone crossed). */
export function beginDirect3dPullOut<TSession>(input: {
  readonly pointerId: number;
  readonly overlay: Direct3dPullOutOverlay;
  readonly startClient: ScreenXY;
  readonly session: TSession;
}): Direct3dPullOutDraft<TSession> {
  return {
    pointerId: input.pointerId,
    overlay: input.overlay,
    startClient: [input.startClient[0], input.startClient[1]],
    moved: false,
    offsetVec: [0, 0, 0],
    session: input.session,
  };
}

/** Advance a direct 3D pull-out gesture on `pointermove`, enforcing the 3.5px CSS pixel deadzone. */
export function stepDirect3dPullOut<TSession>(
  draft: Direct3dPullOutDraft<TSession>,
  currentClient: ScreenXY,
  project: (p: Vec3) => readonly number[],
  deadzonePx = MEASURE_3D_PULLOUT_DEADZONE_PX,
): Direct3dPullOutDraft<TSession> {
  const res = computeMeasure3dPullOutOffset({
    a: draft.overlay.a,
    b: draft.overlay.b,
    defaultOffsetDir: draft.overlay.kind === 'edge-length' ? draft.overlay.offsetDir : undefined,
    startClient: draft.startClient,
    currentClient,
    project,
    deadzonePx: draft.moved ? 0 : deadzonePx,
  });
  if (!res.moved && !draft.moved) return draft;
  return {
    ...draft,
    moved: true,
    offsetVec: res.offsetVec,
  };
}

/** Finalize a direct 3D pull-out gesture on `pointerup`: dragged gestures commit+pin; clean clicks fall through to normal pick. */
export function finishDirect3dPullOut<TSession>(
  draft: Direct3dPullOutDraft<TSession>,
): Direct3dPullOutOutcome<TSession> {
  if (!draft.moved) return { kind: 'click' };
  return {
    kind: 'commit',
    overlay: draft.overlay,
    offsetVec: draft.offsetVec,
    session: draft.session,
  };
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function safeUnit3(v: Vec3): Vec3 | null {
  const m = len(v);
  if (!Number.isFinite(m) || m < 1e-9) return null;
  return norm(v);
}

function clampCoord(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function trianglePoints(tipX: number, tipY: number, dirX: number, dirY: number, length = 8, halfWidth = 3.5): string {
  const baseX = tipX + dirX * length;
  const baseY = tipY + dirY * length;
  const px = -dirY * halfWidth;
  const py = dirX * halfWidth;
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + px).toFixed(1)},${(baseY + py).toFixed(1)} ${(baseX - px).toFixed(1)},${(baseY - py).toFixed(1)}`;
}

/**
 * Computes a world-space 3D pull-out offset vector (`offsetVec`) perpendicular to segment `a -> b`
 * by projecting pointer delta `(currentClient - startClient)` onto an orthonormal basis spanning
 * the perpendicular plane of `a -> b` (with a 3.5px CSS pixel deadzone so clean clicks never drift).
 */
export function computeMeasure3dPullOutOffset(input: Measure3dPullOutInput): Measure3dPullOutResult {
  const deadzone = input.deadzonePx ?? MEASURE_3D_PULLOUT_DEADZONE_PX;
  const initial: Vec3 = input.initialOffsetVec
    ? [input.initialOffsetVec[0], input.initialOffsetVec[1], input.initialOffsetVec[2]]
    : [0, 0, 0];

  const dx = input.currentClient[0] - input.startClient[0];
  const dy = input.currentClient[1] - input.startClient[1];
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < deadzone) {
    return {
      moved: false,
      offsetVec: initial,
      liftMm: len(initial),
    };
  }

  const mid: Vec3 = [
    (input.a[0] + input.b[0]) * 0.5,
    (input.a[1] + input.b[1]) * 0.5,
    (input.a[2] + input.b[2]) * 0.5,
  ];
  const segAxis = safeUnit3(sub(input.b, input.a)) ?? [1, 0, 0];

  // Build an orthonormal pair (u1, u2) perpendicular to segAxis.
  let u1: Vec3 | null = null;
  if (input.defaultOffsetDir) {
    const d = input.defaultOffsetDir;
    const proj = dot(d, segAxis);
    u1 = safeUnit3([d[0] - segAxis[0] * proj, d[1] - segAxis[1] * proj, d[2] - segAxis[2] * proj]);
  }
  if (!u1) {
    const ref: Vec3 = Math.abs(segAxis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    u1 = safeUnit3(cross(segAxis, ref)) ?? [0, 1, 0];
  }
  const u2 = safeUnit3(cross(segAxis, u1)) ?? [0, 0, 1];

  // Probe screen-space derivatives of u1 and u2 at `mid` (1 mm step) to invert screen delta -> 3D world offset.
  const baseMid = add3(mid, initial);
  const p0 = input.project(baseMid);
  const p1 = input.project(add3(baseMid, u1));
  const p2 = input.project(add3(baseMid, u2));

  const s1x = p1[0] - p0[0];
  const s1y = p1[1] - p0[1];
  const s2x = p2[0] - p0[0];
  const s2y = p2[1] - p0[1];
  const len1Sq = s1x * s1x + s1y * s1y;
  const len2Sq = s2x * s2x + s2y * s2y;

  // Choose the better-conditioned axis (or solve 2x2 least squares when both are visible in perspective).
  const det = s1x * s2y - s1y * s2x;
  let k1 = 0;
  let k2 = 0;

  if (Math.abs(det) > 1e-4 && len1Sq > 1e-4 && len2Sq > 1e-4) {
    // Exact 2x2 solve for [s1, s2] * [k1, k2]^T = [dx, dy]^T, clamped to prevent grazing-angle blowup.
    const rawK1 = (dx * s2y - dy * s2x) / det;
    const rawK2 = (s1x * dy - s1y * dx) / det;
    const maxScale = Math.hypot(dx, dy) / Math.sqrt(Math.max(len1Sq, len2Sq)) * 4;
    const mag = Math.hypot(rawK1, rawK2);
    if (mag > maxScale && mag > 1e-6) {
      const ratio = maxScale / mag;
      k1 = rawK1 * ratio;
      k2 = rawK2 * ratio;
    } else {
      k1 = rawK1;
      k2 = rawK2;
    }
  } else if (len1Sq >= len2Sq && len1Sq > 1e-6) {
    k1 = (dx * s1x + dy * s1y) / len1Sq;
  } else if (len2Sq > 1e-6) {
    k2 = (dx * s2x + dy * s2y) / len2Sq;
  }

  let nextVec: Vec3 = [
    initial[0] + u1[0] * k1 + u2[0] * k2,
    initial[1] + u1[1] * k1 + u2[1] * k2,
    initial[2] + u1[2] * k1 + u2[2] * k2,
  ];

  // Clamp to prevent extreme off-screen blowups
  const mag = len(nextVec);
  if (!Number.isFinite(mag)) {
    nextVec = initial;
  } else if (mag > MAX_PULL_MM) {
    nextVec = scale3(nextVec, MAX_PULL_MM / mag);
  }

  return {
    moved: true,
    offsetVec: nextVec,
    liftMm: len(nextVec),
  };
}

/**
 * Pure 2D screen-space geometry for a 3D pulled-out dimension where `dimA` and `dimB`
 * are the projected 3D endpoints `a + offsetVec` and `b + offsetVec`.
 */
export function projectMeasure3dPulledGeometry(
  edgeA2: ScreenXY,
  edgeB2: ScreenXY,
  dimA2: ScreenXY,
  dimB2: ScreenXY,
  viewportW: number,
  viewportH: number,
): Projected3dPulledGeometry | null {
  const [ax, ay] = edgeA2;
  const [bx, by] = edgeB2;
  const [dax, day] = dimA2;
  const [dbx, dby] = dimB2;
  if (![ax, ay, bx, by, dax, day, dbx, dby, viewportW, viewportH].every(Number.isFinite)) return null;

  const dx = dbx - dax;
  const dy = dby - day;
  const lengthPx = Math.hypot(dx, dy);
  const ux = lengthPx > 1e-3 ? dx / lengthPx : 1;
  const uy = lengthPx > 1e-3 ? dy / lengthPx : 0;

  // Witness/extension vectors from edge endpoints to pulled dimension endpoints
  const exAx = dax - ax;
  const exAy = day - ay;
  const exALen = Math.hypot(exAx, exAy);
  const eAux = exALen > 1e-3 ? exAx / exALen : 0;
  const eAuy = exALen > 1e-3 ? exAy / exALen : -1;

  const exBx = dbx - bx;
  const exBy = dby - by;
  const exBLen = Math.hypot(exBx, exBy);
  const eBux = exBLen > 1e-3 ? exBx / exBLen : 0;
  const eBuy = exBLen > 1e-3 ? exBy / exBLen : -1;

  const startGapA = Math.min(exALen, 4);
  const startGapB = Math.min(exBLen, 4);
  const overshoot = 6;

  const extA: readonly [number, number, number, number] = [
    ax + eAux * startGapA,
    ay + eAuy * startGapA,
    dax + eAux * overshoot,
    day + eAuy * overshoot,
  ];
  const extB: readonly [number, number, number, number] = [
    bx + eBux * startGapB,
    by + eBuy * startGapB,
    dbx + eBux * overshoot,
    dby + eBuy * overshoot,
  ];

  const arrowDirA = lengthPx >= 24 ? [ux, uy] : [-ux, -uy];
  const arrowDirB = lengthPx >= 24 ? [-ux, -uy] : [ux, uy];
  const arrowA = trianglePoints(dax, day, arrowDirA[0], arrowDirA[1]);
  const arrowB = trianglePoints(dbx, dby, arrowDirB[0], arrowDirB[1]);

  const pillX = clampCoord((dax + dbx) * 0.5, 56, Math.max(56, viewportW - 56));
  const pillY = clampCoord((day + dby) * 0.5, 24, Math.max(24, viewportH - 24));

  return {
    edgeA: [ax, ay],
    edgeB: [bx, by],
    dimA: [dax, day],
    dimB: [dbx, dby],
    extA,
    extB,
    arrowA,
    arrowB,
    pillX,
    pillY,
    lengthPx,
  };
}
