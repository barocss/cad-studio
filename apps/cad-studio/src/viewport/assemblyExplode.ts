import { explodeOffsets } from '@barocss/cad-model/assembly';
import { boundsOf, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { Motion } from '@barocss/cad-model/robot/fk';
import type { FeatureHandle } from './gizmo';

export type ExplodeMode = 'radial' | 'axis-x' | 'axis-y' | 'axis-z';

let currentExplodeMode: ExplodeMode = 'radial';
const explodeModeListeners = new Set<() => void>();

export function getExplodeMode(): ExplodeMode {
  return currentExplodeMode;
}

export function setExplodeMode(mode: ExplodeMode): void {
  if (currentExplodeMode === mode) return;
  currentExplodeMode = mode;
  for (const listener of explodeModeListeners) listener();
}

export function subscribeExplodeMode(listener: () => void): () => void {
  explodeModeListeners.add(listener);
  return () => { explodeModeListeners.delete(listener); };
}

export interface ExplodePlacedInstance {
  readonly id: string;
  readonly bodies: readonly BodyResult[];
}

export interface ExplodeTrailSegment {
  readonly instanceId: string;
  readonly from: Vec3;
  readonly to: Vec3;
  readonly lengthMM: number;
}

const GOLDEN_ANGLE_RAD = 2.399963229728653;

function boundsCentre(bodies: readonly BodyResult[]): Vec3 | null {
  const valid = bodies.filter(b => b?.mesh?.bounds);
  if (!valid.length) return null;
  const { min, max } = boundsOf(valid);
  if (![...min, ...max].every(Number.isFinite)) return null;
  return [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5];
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Computes per-instance explode offsets with deterministic radial/axial separation fallback (#1188).
 * Guarantees that coincident-centroid or near-center instances (e.g. Pan-tilt camera head)
 * visibly separate at explode > 0 instead of collapsing to zero relative separation.
 */
export function computeSafeExplodeOffsets(
  part: readonly BodyResult[],
  instances: readonly ExplodePlacedInstance[],
  explode: number,
  manualOffsets?: ReadonlyMap<string, Vec3> | null,
  options?: { readonly mode?: ExplodeMode; readonly groundZ?: boolean },
): Map<string, Vec3> {
  const out = new Map<string, Vec3>();
  if (!(explode > 0) || !instances.length) return out;
  const mode = options?.mode ?? currentExplodeMode;
  const groundZ = options?.groundZ ?? true;

  const validPart = part.filter(b => b?.mesh?.bounds);
  const validInstances = instances.filter(i => i.bodies.some(b => b?.mesh?.bounds));
  if (!validInstances.length) return out;

  const all = [...validPart, ...validInstances.flatMap(i => i.bodies.filter(b => b?.mesh?.bounds))];
  if (!all.length) return out;

  const { min: lo, max: hi } = boundsOf(all);
  const center: Vec3 = [(lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, (lo[2] + hi[2]) * 0.5];
  const size = Math.max(10, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const minSpread = Math.max(size * 0.38, 18) * explode;
  const minPairSeparation = size * 0.22 * explode;

  const baseOffsets = explodeOffsets(validPart, validInstances, explode);
  const placedExplodedCenters: Vec3[] = [];
  const basePartCenter = validPart.length ? boundsCentre(validPart) : null;
  if (basePartCenter) placedExplodedCenters.push(basePartCenter);

  validInstances.forEach((inst, idx) => {
    const instCenter = boundsCentre(inst.bodies) ?? center;
    const manual = manualOffsets?.get(inst.id);
    if (manual && manual.every(Number.isFinite)) {
      const scaled: Vec3 = [manual[0] * explode, manual[1] * explode, manual[2] * explode];
      placedExplodedCenters.push([instCenter[0] + scaled[0], instCenter[1] + scaled[1], instCenter[2] + scaled[2]]);
      out.set(inst.id, scaled);
      return;
    }
    const raw = baseOffsets.get(inst.id);
    let dx = raw ? raw[0] : (instCenter[0] - center[0]) * explode;
    let dy = raw ? raw[1] : (instCenter[1] - center[1]) * explode;
    let dz = raw ? raw[2] : (instCenter[2] - center[2]) * explode;

    const radialDx = instCenter[0] - center[0];
    const radialDy = instCenter[1] - center[1];
    const radialDz = instCenter[2] - center[2];
    const radialLen = Math.hypot(radialDx, radialDy, radialDz);
    const curLen = Math.hypot(dx, dy, dz);

    if (radialLen <= 1e-3 * size) {
      // Coincident centroid with assembly center: use deterministic golden-angle radial + axial index spacing.
      const angle = idx * GOLDEN_ANGLE_RAD;
      dx = Math.cos(angle) * minSpread * 0.65;
      dy = Math.sin(angle) * minSpread * 0.65;
      dz = minSpread * (0.55 + 0.35 * idx);
    } else if (curLen < minSpread) {
      // Near-center instance (e.g. pan stage in pan-tilt): amplify along radial direction + slight axial lift.
      const targetLen = minSpread * (1 + 0.16 * idx);
      const scale = targetLen / radialLen;
      dx = radialDx * scale;
      dy = radialDy * scale;
      dz = radialDz * scale;
    }

    // Ensure no two exploded instances overlap at the same target center.
    let targetCenter: Vec3 = [instCenter[0] + dx, instCenter[1] + dy, instCenter[2] + dz];
    let guard = 0;
    while (
      guard < 8 &&
      placedExplodedCenters.some(prev => dist3(prev, targetCenter) < minPairSeparation)
    ) {
      const angle = (idx + guard) * GOLDEN_ANGLE_RAD;
      const step = minPairSeparation * 0.85;
      dx += Math.cos(angle) * step;
      dy += Math.sin(angle) * step;
      dz += step * 0.55;
      targetCenter = [instCenter[0] + dx, instCenter[1] + dy, instCenter[2] + dz];
      guard++;
    }

    placedExplodedCenters.push(targetCenter);
    if (mode !== 'radial') {
      const axisIdx = mode === 'axis-x' ? 0 : mode === 'axis-y' ? 1 : 2;
      const rawCoord = instCenter[axisIdx] - center[axisIdx];
      const sign = Math.abs(rawCoord) > 1e-4 ? Math.sign(rawCoord) : (idx % 2 === 0 ? 1 : -1);
      const mag = Math.max(Math.abs(axisIdx === 0 ? dx : axisIdx === 1 ? dy : dz), minSpread * (0.65 + 0.35 * idx));
      dx = axisIdx === 0 ? sign * mag : 0;
      dy = axisIdx === 1 ? sign * mag : 0;
      dz = axisIdx === 2 ? sign * mag : 0;
    }
    if (groundZ && instCenter[2] + dz < lo[2]) {
      dz = Math.max(0, lo[2] - instCenter[2]);
    }
    out.set(inst.id, [dx, dy, dz]);
  });

  return out;
}

/**
 * Generates 3D explode guide/trail segments from each exploded instance's assembled origin
 * to its exploded center (#1188).
 */
export function computeExplodeTrails(
  instances: readonly ExplodePlacedInstance[],
  offsets: ReadonlyMap<string, Vec3>,
): readonly ExplodeTrailSegment[] {
  const trails: ExplodeTrailSegment[] = [];
  for (const inst of instances) {
    const offset = offsets.get(inst.id);
    if (!offset) continue;
    const lengthMM = Math.hypot(offset[0], offset[1], offset[2]);
    if (!(lengthMM > 1e-4)) continue;
    const from = boundsCentre(inst.bodies);
    if (!from) continue;
    const to: Vec3 = [from[0] + offset[0], from[1] + offset[1], from[2] + offset[2]];
    trails.push({ instanceId: inst.id, from, to, lengthMM });
  }
  return trails;
}

/**
 * Generates 3D explode guide/trail segments for multi-body solid parts (#1188).
 */
export function computeBodyExplodeTrails(
  bodies: readonly BodyResult[],
  offsets: ReadonlyMap<number, Vec3> | undefined,
): readonly ExplodeTrailSegment[] {
  if (!offsets?.size) return [];
  const trails: ExplodeTrailSegment[] = [];
  for (const [bodyIdx, offset] of offsets) {
    const body = bodies[bodyIdx];
    if (!body?.mesh?.bounds) continue;
    const lengthMM = Math.hypot(offset[0], offset[1], offset[2]);
    if (!(lengthMM > 1e-4)) continue;
    const { min, max } = body.mesh.bounds;
    const from: Vec3 = [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5];
    const to: Vec3 = [from[0] + offset[0], from[1] + offset[1], from[2] + offset[2]];
    trails.push({ instanceId: `body:${bodyIdx}`, from, to, lengthMM });
  }
  return trails;
}

/**
 * Computes the union bounding box of the exploded assembly (including root bodies with
 * `bodyOffsets` and instances transformed by `poseMap`) with a comfortable margin for camera auto-fit (#1188).
 */
export function computeExplodedBounds(
  part: readonly BodyResult[],
  instances: readonly ExplodePlacedInstance[],
  poseMap: ReadonlyMap<string, Float64Array>,
  bodyOffsets?: ReadonlyMap<number, Vec3>,
  marginRatio = 0.08,
): { min: Vec3; max: Vec3 } | null {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let any = false;

  const growPoint = (x: number, y: number, z: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    any = true;
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
  };

  const growBox = (bMin: readonly number[], bMax: readonly number[], offset?: Vec3) => {
    const ox = offset?.[0] ?? 0;
    const oy = offset?.[1] ?? 0;
    const oz = offset?.[2] ?? 0;
    growPoint(bMin[0] + ox, bMin[1] + oy, bMin[2] + oz);
    growPoint(bMax[0] + ox, bMax[1] + oy, bMax[2] + oz);
  };

  const growTransformedBox = (bMin: readonly number[], bMax: readonly number[], M: ArrayLike<number>) => {
    const xs = [bMin[0], bMax[0]];
    const ys = [bMin[1], bMax[1]];
    const zs = [bMin[2], bMax[2]];
    for (const x of xs) {
      for (const y of ys) {
        for (const z of zs) {
          growPoint(
            M[0] * x + M[4] * y + M[8] * z + M[12],
            M[1] * x + M[5] * y + M[9] * z + M[13],
            M[2] * x + M[6] * y + M[10] * z + M[14],
          );
        }
      }
    }
  };

  for (let i = 0; i < part.length; i++) {
    const b = part[i]?.mesh?.bounds;
    if (!b) continue;
    growBox(b.min, b.max, bodyOffsets?.get(i));
  }

  for (const inst of instances) {
    const M = poseMap.get(inst.id);
    for (const body of inst.bodies) {
      const b = body?.mesh?.bounds;
      if (!b) continue;
      if (M) growTransformedBox(b.min, b.max, M);
      else growBox(b.min, b.max);
    }
  }

  if (!any) return null;
  const padX = Math.max(2, (max[0] - min[0]) * marginRatio);
  const padY = Math.max(2, (max[1] - min[1]) * marginRatio);
  const padZ = Math.max(2, (max[2] - min[2]) * marginRatio);
  return {
    min: [min[0] - padX, min[1] - padY, min[2] - padZ],
    max: [max[0] + padX, max[1] + padY, max[2] + padZ],
  };
}

/**
 * Builds interactive 3D drag-handle arrow gizmos along the active explode direction (`Radial` / `Axis X|Y|Z`).
 * Dragging the handle scales the live explode factor in `[0, 1]` and commits Undo on release.
 */
export function computeExplodeDragHandles(
  bounds: { readonly min: Vec3; readonly max: Vec3 } | null,
  explode: number,
  mode: ExplodeMode,
  onChange: (nextFactor: number, done: boolean) => void,
): FeatureHandle[] {
  if (!bounds || !(explode > 0)) return [];
  const spanX = Math.max(10, bounds.max[0] - bounds.min[0]);
  const spanY = Math.max(10, bounds.max[1] - bounds.min[1]);
  const spanZ = Math.max(10, bounds.max[2] - bounds.min[2]);
  const span = Math.max(spanX, spanY, spanZ);
  const cx = (bounds.min[0] + bounds.max[0]) * 0.5;
  const cy = (bounds.min[1] + bounds.max[1]) * 0.5;
  const cz = (bounds.min[2] + bounds.max[2]) * 0.5;
  const axes: readonly { id: string; label: string; dir: Vec3; at: Vec3; scaleMM: number }[] =
    mode === 'axis-x'
      ? [{ id: 'explode-axis-x', label: 'Explode X', dir: [1, 0, 0], at: [bounds.max[0], cy, cz], scaleMM: Math.max(40, spanX * 0.8) }]
      : mode === 'axis-y'
        ? [{ id: 'explode-axis-y', label: 'Explode Y', dir: [0, 1, 0], at: [cx, bounds.max[1], cz], scaleMM: Math.max(40, spanY * 0.8) }]
        : mode === 'axis-z'
          ? [{ id: 'explode-axis-z', label: 'Explode Z', dir: [0, 0, 1], at: [cx, cy, bounds.max[2]], scaleMM: Math.max(40, spanZ * 0.8) }]
          : [
              { id: 'explode-axis-x', label: 'Explode X', dir: [1, 0, 0], at: [bounds.max[0], cy, cz], scaleMM: Math.max(40, span * 0.8) },
              { id: 'explode-axis-y', label: 'Explode Y', dir: [0, 1, 0], at: [cx, bounds.max[1], cz], scaleMM: Math.max(40, span * 0.8) },
              { id: 'explode-axis-z', label: 'Explode Z', dir: [0, 0, 1], at: [cx, cy, bounds.max[2]], scaleMM: Math.max(40, span * 0.8) },
            ];
  return axes.map(axis => ({
    id: axis.id,
    at: axis.at,
    dir: axis.dir,
    label: axis.label,
    value: Math.round(Math.min(100, Math.max(0, explode * 100))),
    toValue: (start, mm) => Math.max(0, Math.min(100, Math.round(start + (mm / axis.scaleMM) * 100))),
    format: v => `${Math.round(v)}%`,
    onDrag: (pct, done) => onChange(Math.max(0, Math.min(1, pct / 100)), done),
  }));
}

export type { Motion };
