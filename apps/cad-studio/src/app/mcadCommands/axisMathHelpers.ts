import {
  selectedBodies,
  type Command,
  type Ctx,
} from '@barocss/cad-model/app';
import {
  withNode,
  type Axis,
  type BodyRef,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  type BodyResult,
  type DisplayFace,
  type Vec3,
} from '@barocss/cad-model/engine';

export type CommandHandle = ReturnType<NonNullable<Command['handles']>>[number];

export const OK = { ok: true as const };
export const RAD2DEG = 180 / Math.PI;
export const EPS = 1e-6;

export const r1 = (v: number): number => Math.round(v * 10) / 10;
export const r2 = (v: number): number => Math.round(v * 100) / 100;
export const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

export function normalizeVec3(v: readonly [number, number, number]): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < EPS) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: readonly [number, number, number], b: readonly [number, number, number]): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function parseVec3Value(raw: unknown): Vec3 | null {
  if (typeof raw === 'string' && raw.trim()) {
    const parts = raw.split(',').map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return [parts[0], parts[1], parts[2]];
    }
  }
  return null;
}

export function formatVec3Value(v: readonly [number, number, number]): string {
  return `${r6(v[0])},${r6(v[1])},${r6(v[2])}`;
}

/** Classify whether a unit normal is aligned to ±X, ±Y, or ±Z within `1e-5`. */
export function classifyCardinalAxis(normal: readonly [number, number, number]): { axis: Axis; side: 'min' | 'max' } | null {
  const n = normalizeVec3(normal);
  if (!n) return null;
  const ax = Math.abs(n[0]);
  const ay = Math.abs(n[1]);
  const az = Math.abs(n[2]);
  if (ax > 1 - 1e-5 && ay < 1e-4 && az < 1e-4) return { axis: 'x', side: n[0] >= 0 ? 'max' : 'min' };
  if (ay > 1 - 1e-5 && ax < 1e-4 && az < 1e-4) return { axis: 'y', side: n[1] >= 0 ? 'max' : 'min' };
  if (az > 1 - 1e-5 && ax < 1e-4 && ay < 1e-4) return { axis: 'z', side: n[2] >= 0 ? 'max' : 'min' };
  return null;
}

export interface HolePlaneFrame {
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly xAxis: Vec3;
  readonly yAxis: Vec3;
  readonly cardinal: { axis: Axis; side: 'min' | 'max' } | null;
}

/** Computes an orthonormal local frame `(origin, normal, xAxis, yAxis)` for any planar face. */
export function resolveHolePlaneFrame(face: DisplayFace): HolePlaneFrame | null {
  if (face.kind !== 'plane') return null;
  const normal = normalizeVec3(face.normal);
  if (!normal) return null;
  const cardinal = classifyCardinalAxis(normal);
  let xAxis: Vec3;
  if (Math.abs(normal[2]) > 1 - 1e-5) {
    xAxis = [1, 0, 0];
  } else {
    const rawX = cross3([0, 0, 1], normal);
    xAxis = normalizeVec3(rawX) ?? [1, 0, 0];
  }
  const yAxis = normalizeVec3(cross3(normal, xAxis)) ?? [0, 1, 0];
  return {
    origin: [face.centroid[0], face.centroid[1], face.centroid[2]],
    normal,
    xAxis,
    yAxis,
    cardinal,
  };
}

/**
 * Computes exact Euler angles `(yawDeg, pitchDeg)` such that:
 * `Ry(-pitchDeg) * Rz(-yawDeg) * dir === [0, 0, 1]`.
 */
export function computeAxisToZAngles(dir: Vec3): { readonly yawDeg: number; readonly pitchDeg: number } {
  const n = normalizeVec3(dir) ?? [0, 0, 1];
  const r = Math.hypot(n[0], n[1]);
  const yawDeg = r > EPS ? Math.atan2(n[1], n[0]) * RAD2DEG : 0;
  const pitchDeg = Math.atan2(r, n[2]) * RAD2DEG;
  return { yawDeg, pitchDeg };
}

/** Appends exact analytic rotation nodes around an arbitrary 3D axis `(origin, dir)` by `angleDeg`. */
export function appendArbitraryAxisRotation(
  doc: StudioDoc,
  parent: BodyRef,
  origin: Vec3,
  dir: Vec3,
  angleDeg: number,
): { doc: StudioDoc; top: BodyRef } {
  let curDoc = doc;
  let curRef = parent;
  const push = (node: ModelNode) => {
    curDoc = withNode(curDoc, node);
    curRef = { node: curDoc.nodes.length - 1, side: 'solid' };
  };
  const hasOrigin = Math.hypot(origin[0], origin[1], origin[2]) > EPS;
  const { yawDeg, pitchDeg } = computeAxisToZAngles(dir);
  if (hasOrigin) {
    push({ kind: 'translate', parent: curRef, offset: [-origin[0], -origin[1], -origin[2]] });
  }
  if (Math.abs(yawDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'z', angle: -yawDeg });
  }
  if (Math.abs(pitchDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'y', angle: -pitchDeg });
  }
  push({ kind: 'rotate', parent: curRef, axis: 'z', angle: angleDeg });
  if (Math.abs(pitchDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'y', angle: pitchDeg });
  }
  if (Math.abs(yawDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'z', angle: yawDeg });
  }
  if (hasOrigin) {
    push({ kind: 'translate', parent: curRef, offset: [origin[0], origin[1], origin[2]] });
  }
  return { doc: curDoc, top: curRef };
}

/** Appends exact analytic reflection nodes across an arbitrary 3D plane `(origin, normal)`. */
export function appendArbitraryPlaneReflection(
  doc: StudioDoc,
  parent: BodyRef,
  origin: Vec3,
  normal: Vec3,
): { doc: StudioDoc; top: BodyRef } {
  let curDoc = doc;
  let curRef = parent;
  const push = (node: ModelNode) => {
    curDoc = withNode(curDoc, node);
    curRef = { node: curDoc.nodes.length - 1, side: 'solid' };
  };
  const hasOrigin = Math.hypot(origin[0], origin[1], origin[2]) > EPS;
  const { yawDeg, pitchDeg } = computeAxisToZAngles(normal);
  if (hasOrigin) {
    push({ kind: 'translate', parent: curRef, offset: [-origin[0], -origin[1], -origin[2]] });
  }
  if (Math.abs(yawDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'z', angle: -yawDeg });
  }
  if (Math.abs(pitchDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'y', angle: -pitchDeg });
  }
  push({ kind: 'mirror', parent: curRef, plane: 'xy', keep: false });
  if (Math.abs(pitchDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'y', angle: pitchDeg });
  }
  if (Math.abs(yawDeg) > EPS) {
    push({ kind: 'rotate', parent: curRef, axis: 'z', angle: yawDeg });
  }
  if (hasOrigin) {
    push({ kind: 'translate', parent: curRef, offset: [origin[0], origin[1], origin[2]] });
  }
  return { doc: curDoc, top: curRef };
}


export function oneSelectedBody(ctx: Ctx): BodyResult | undefined {
  const ids = selectedBodies(ctx.selection);
  return ids.length === 1 ? ctx.bodies[ids[0]] : undefined;
}


