import type { OpenPathSweepMeta } from '../sketch/openPathSweepBridge';
import { PLANE_AXES, type WorkPlane } from './skeletonTool';

export type Axis3 = 'x' | 'y' | 'z';
export type V3 = [number, number, number];

const UNIT_3D: Readonly<Record<Axis3, V3>> = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

export const TRIAD_AXIS_COLOR: Readonly<Record<Axis3, string>> = {
  x: '#e5534b',
  y: '#57b26b',
  z: '#4f8ff7',
};

export const WORKPLANE_TINT: Readonly<Record<WorkPlane, string>> = {
  xy: '#4f8ff7',
  xz: '#57b26b',
  yz: '#e5534b',
};

export interface Segment3DReadout {
  readonly lengthMm: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly lockedLength: number | null;
  readonly label: string;
}

function fmtMm(v: number): string {
  const rounded = Math.round(v * 10) / 10;
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded;
  return Number.isInteger(clean) ? `${clean.toFixed(1)}` : `${clean.toFixed(1)}`;
}

/** Parse a typed positive 3D segment length draft in mm (`null` if empty or invalid). */
export function parseTypedLength3D(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 1e-4 ? n : null;
}

/**
 * Pure IME-safe key reducer for inline numeric length typing while drawing a 3D Path segment
 * (Overhaul #7). Keeps `1/2/3` available as numeric digits while `chainFrom !== null`.
 */
export function reduceSkeletonTypedLengthKey(
  current: string,
  event: { readonly key: string; readonly code?: string; readonly isComposing?: boolean; readonly keyCode?: number },
): { readonly handled: boolean; readonly next: string; readonly commit?: boolean; readonly cleared?: boolean } {
  if (event.isComposing || event.keyCode === 229) {
    return { handled: false, next: current };
  }
  const { key } = event;
  if (/^[0-9]$/.test(key)) {
    if (current.length >= 10) return { handled: true, next: current };
    return { handled: true, next: current + key };
  }
  if (key === '.' && !current.includes('.')) {
    return { handled: true, next: current ? `${current}.` : '0.' };
  }
  if (key === 'Backspace' && current.length > 0) {
    return { handled: true, next: current.slice(0, -1) };
  }
  if (key === 'Escape' && current.length > 0) {
    return { handled: true, next: '', cleared: true };
  }
  if ((key === 'Enter' || event.code === 'NumpadEnter') && current.length > 0) {
    return { handled: true, next: current, commit: true };
  }
  return { handled: false, next: current };
}

/**
 * Resolve the exact 3D endpoint at distance `lengthMm` from `from` along the locked axis (if set)
 * or along the cursor ray direction `(cursor - from)` (falling back to the active workplane's primary axis).
 */
export function resolveTypedLengthTarget3D({
  from,
  cursor,
  lengthMm,
  plane,
  axis,
}: {
  readonly from: V3;
  readonly cursor: V3 | null;
  readonly lengthMm: number;
  readonly plane: WorkPlane;
  readonly axis: Axis3 | null;
}): V3 {
  let dir: V3;
  if (axis) {
    const u = UNIT_3D[axis];
    const dotSign = cursor
      ? (cursor[0] - from[0]) * u[0] + (cursor[1] - from[1]) * u[1] + (cursor[2] - from[2]) * u[2]
      : 1;
    const sign = dotSign < -1e-6 ? -1 : 1;
    dir = [u[0] * sign, u[1] * sign, u[2] * sign];
  } else if (cursor) {
    const dx = cursor[0] - from[0];
    const dy = cursor[1] - from[1];
    const dz = cursor[2] - from[2];
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-6) {
      dir = [dx / len, dy / len, dz / len];
    } else {
      dir = [...UNIT_3D[PLANE_AXES[plane][0]]] as V3;
    }
  } else {
    dir = [...UNIT_3D[PLANE_AXES[plane][0]]] as V3;
  }
  return [
    Math.round((from[0] + dir[0] * lengthMm) * 1e4) / 1e4,
    Math.round((from[1] + dir[1] * lengthMm) * 1e4) / 1e4,
    Math.round((from[2] + dir[2] * lengthMm) * 1e4) / 1e4,
  ];
}

/** Format live 3D rubber-band segment length (`L`), `Δ(X, Y, Z)`, active plane/axis, and typed length lock. */
export function computeSegment3DReadout({
  from,
  to,
  plane,
  axis,
  typedLength = '',
}: {
  readonly from: V3;
  readonly to: V3;
  readonly plane: WorkPlane;
  readonly axis: Axis3 | null;
  readonly typedLength?: string;
}): Segment3DReadout {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const lengthMm = Math.hypot(dx, dy, dz);
  const lockedLength = parseTypedLength3D(typedLength);
  const tag = axis ? axis.toUpperCase() : plane.toUpperCase();
  const prefix = typedLength.trim()
    ? `L ${typedLength.trim()} mm`
    : `L ${fmtMm(lengthMm)} mm`;
  const label = `${prefix} · Δ(${fmtMm(dx)}, ${fmtMm(dy)}, ${fmtMm(dz)}) · ${tag}`;
  return { lengthMm, dx, dy, dz, lockedLength, label };
}

export interface TriadAxisArm2D {
  readonly axis: Axis3;
  readonly color: string;
  readonly x2: number;
  readonly y2: number;
  readonly labelX: number;
  readonly labelY: number;
}

export interface TriadPlaneFlap2D {
  readonly plane: WorkPlane;
  readonly active: boolean;
  readonly color: string;
  readonly points: string;
}

export interface TriadOverlay2D {
  readonly origin: readonly [number, number];
  readonly arms: readonly TriadAxisArm2D[];
  readonly flaps: readonly TriadPlaneFlap2D[];
}

/**
 * Project a compact, screen-constant RGB 3D Axis Triad (`X`, `Y`, `Z`) + 3 clickable plane flaps
 * (`XY`, `XZ`, `YZ`) centered at the active 3D anchor point.
 */
export function computeTriadOverlay2D(
  anchor: V3,
  project: (p: V3) => readonly number[],
  activePlane: WorkPlane,
  armPx = 36,
): TriadOverlay2D | null {
  const o = project(anchor);
  if (!Number.isFinite(o[0]) || !Number.isFinite(o[1])) return null;

  const axisVecs: Record<Axis3, [number, number]> = { x: [armPx, 0], y: [0, -armPx], z: [0, -armPx] };
  const arms: TriadAxisArm2D[] = [];
  for (const ax of ['x', 'y', 'z'] as const) {
    const u = UNIT_3D[ax];
    const tip = project([anchor[0] + u[0], anchor[1] + u[1], anchor[2] + u[2]]);
    if (!Number.isFinite(tip[0]) || !Number.isFinite(tip[1])) continue;
    const vx = tip[0] - o[0];
    const vy = tip[1] - o[1];
    const len = Math.hypot(vx, vy);
    const dx = len > 1e-4 ? (vx / len) * armPx : 0;
    const dy = len > 1e-4 ? (vy / len) * armPx : 0;
    axisVecs[ax] = [dx, dy];
    if (len > 1e-4) {
      arms.push({
        axis: ax,
        color: TRIAD_AXIS_COLOR[ax],
        x2: o[0] + dx,
        y2: o[1] + dy,
        labelX: o[0] + dx * 1.24,
        labelY: o[1] + dy * 1.24,
      });
    }
  }

  const flapScale = 0.42;
  const flaps: TriadPlaneFlap2D[] = (['xy', 'xz', 'yz'] as const).map(pl => {
    const [a1, a2] = PLANE_AXES[pl];
    const v1 = axisVecs[a1];
    const v2 = axisVecs[a2];
    const p0: [number, number] = [o[0], o[1]];
    const p1: [number, number] = [o[0] + v1[0] * flapScale, o[1] + v1[1] * flapScale];
    const p2: [number, number] = [o[0] + (v1[0] + v2[0]) * flapScale, o[1] + (v1[1] + v2[1]) * flapScale];
    const p3: [number, number] = [o[0] + v2[0] * flapScale, o[1] + v2[1] * flapScale];
    return {
      plane: pl,
      active: pl === activePlane,
      color: WORKPLANE_TINT[pl],
      points: [p0, p1, p2, p3].map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
    };
  });

  return {
    origin: [o[0], o[1]],
    arms,
    flaps,
  };
}

/** Produce a compact profile badge (`Ø8`, `8×6`, etc.) when editing an existing Pipe/Sweep's 3D Path. */
export function describeLinkedSweepProfileBadge(
  sweeps: readonly { readonly sweepIndex: number; readonly meta: OpenPathSweepMeta }[],
): string | null {
  if (sweeps.length === 0) return null;
  const first = sweeps[0].meta;
  if (first.profileKind === 'circle') {
    const d = Math.round(first.diameterMm * 10) / 10;
    return sweeps.length > 1 ? `Ø${d} (+${sweeps.length - 1})` : `Ø${d}`;
  }
  if (first.profileKind === 'rectangle') {
    const w = Math.round(first.widthMm * 10) / 10;
    const h = Math.round(first.heightMm * 10) / 10;
    return sweeps.length > 1 ? `${w}×${h} (+${sweeps.length - 1})` : `${w}×${h}`;
  }
  return sweeps.length > 1 ? `${sweeps.length}` : null;
}
