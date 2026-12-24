import { cross, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { HandleSpec, Values } from '@barocss/cad-model/app';
import {
  isFiniteVec3,
  normalizeVec3,
  parseOptionalNumber,
  targetBodyOf,
  type GizmoActiveInput,
  type RotationalArcGizmoSpec,
} from './shared';

/**
 * Computes the 3D rotational direction arc gizmo for `hole` on curved faces (`angleDeg` in `[-360°, +360°]`)
 * about the curved surface's axial direction (`pair.dir` of the `x`/`y` center handle), or countersink angle (`csa` in `[30°, 150°]`) on flat faces.
 */
export function resolveHoleAngleGizmoSpec(
  cmdHandles: readonly HandleSpec[],
  values: Values,
): (RotationalArcGizmoSpec & { readonly key: 'angleDeg' | 'csa'; readonly snapDeg: number }) | null {
  const centerHandle = cmdHandles.find(h => h.key === 'x' || h.key === 'c0');
  if (!centerHandle || !isFiniteVec3(centerHandle.at)) return null;
  const uAxis = normalizeVec3(centerHandle.dir);
  const vAxis = centerHandle.pair ? normalizeVec3(centerHandle.pair.dir) : null;
  if (!uAxis || !vAxis) return null;

  if (values.angleDeg !== undefined && values.angleDeg !== '') {
    const angleDeg = Number(values.angleDeg);
    if (!Number.isFinite(angleDeg)) return null;
    const normal = normalizeVec3(cross(uAxis, vAxis)) ?? uAxis;
    return {
      key: 'angleDeg',
      origin: centerHandle.at,
      axis: vAxis,
      radial: normal,
      value: angleDeg,
      min: -360,
      max: 360,
      snapDeg: 5,
    };
  }

  if (values.type === 'countersink' && values.csa !== undefined && values.csa !== '') {
    const csa = Number(values.csa);
    if (!Number.isFinite(csa)) return null;
    return {
      key: 'csa',
      origin: centerHandle.at,
      axis: vAxis,
      radial: uAxis,
      value: csa,
      min: 30,
      max: 150,
      snapDeg: 1,
    };
  }
  return null;
}

/**
 * Aligns a history-edit `shell` thickness handle with creation mode (`resolveShellThicknessHandleSpec`):
 * pointing inward into the cavity (e.g. `-Z` from the open top face) rather than outward from the
 * inner floor (`+Z`), while keeping positive drag direction = thicker wall (#1314).
 */
export function normalizeShellEditHandleSpec(
  handle: HandleSpec,
  body: BodyResult | undefined,
  thickness: number,
): HandleSpec {
  const m = normalizeVec3(handle.dir);
  if (!m) return handle;
  const inward: Vec3 = [-m[0] || 0, -m[1] || 0, -m[2] || 0];
  const bounds = body?.mesh?.bounds;
  if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
    const cx = (bounds.min[0] + bounds.max[0]) / 2;
    const cy = (bounds.min[1] + bounds.max[1]) / 2;
    const cz = (bounds.min[2] + bounds.max[2]) / 2;
    const halfX = Math.max(0, (bounds.max[0] - bounds.min[0]) / 2);
    const halfY = Math.max(0, (bounds.max[1] - bounds.min[1]) / 2);
    const halfZ = Math.max(0, (bounds.max[2] - bounds.min[2]) / 2);
    const extentAlongM = Math.abs(m[0]) * halfX + Math.abs(m[1]) * halfY + Math.abs(m[2]) * halfZ;
    const inset = Math.min(Math.max(0, Number.isFinite(thickness) ? thickness : 0), extentAlongM * 0.9);
    return {
      ...handle,
      at: [
        cx + m[0] * (extentAlongM - inset),
        cy + m[1] * (extentAlongM - inset),
        cz + m[2] * (extentAlongM - inset),
      ],
      dir: inward,
    };
  }
  return { ...handle, dir: inward };
}

/**
 * Computes the thickness drag arrow for `shell` on both open (planar or curved) faces and closed bodies.
 */
export function resolveShellThicknessHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec | null {
  if (!active || active.cmd.id !== 'shell') return null;
  const values = active.values;
  if (values.wallMode === 'per-face') return null;
  const key = values.thickness !== undefined && values.t === undefined ? 'thickness' : 't';
  const thickness = parseOptionalNumber(values[key]) ?? 2;

  const facePick = active.ctx?.selection?.faces?.[0];
  const pickedFace = facePick ? bodies[facePick.body]?.mesh.faces[facePick.face] : undefined;
  if (pickedFace && isFiniteVec3(pickedFace.centroid)) {
    const normal = normalizeVec3(pickedFace.normal) ?? [0, 0, 1];
    const inward: Vec3 = [-normal[0], -normal[1], -normal[2]];
    return {
      key,
      at: [
        pickedFace.centroid[0] + inward[0] * thickness,
        pickedFace.centroid[1] + inward[1] * thickness,
        pickedFace.centroid[2] + inward[2] * thickness,
      ],
      dir: inward,
      min: 0.2,
      max: 50,
      step: 0.25,
    };
  }

  const body = targetBodyOf(active, bodies);
  const bounds = body?.mesh?.bounds;
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const cx = (bounds.min[0] + bounds.max[0]) / 2;
  const cy = (bounds.min[1] + bounds.max[1]) / 2;
  const spanZ = Math.max(0, bounds.max[2] - bounds.min[2]);
  const inset = Math.min(Math.max(0, thickness), spanZ * 0.45);
  return {
    key,
    at: [cx, cy, bounds.max[2] - inset],
    dir: [0, 0, -1],
    min: 0.2,
    max: 50,
    step: 0.25,
  };
}

/**
 * Computes individual per-face thickness drag arrows when `shell` is in `wallMode === 'per-face'` (#1322).
 * Each wall key (`bottomWall`, `topWall`, `frontWall`, `backWall`, `leftWall`, `rightWall`, or `wallN`)
 * gets its own inward-pointing arrow anchored on the corresponding face.
 */
export function resolveShellPerFaceHandleSpecs(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec[] {
  if (!active || active.cmd.id !== 'shell' || active.values.wallMode !== 'per-face') return [];
  const body = targetBodyOf(active, bodies);
  const bounds = body?.mesh?.bounds;
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return [];
  const { min, max } = bounds;
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const cz = (min[2] + max[2]) / 2;

  const boxWallMap: Readonly<Record<string, { readonly origin: Vec3; readonly inward: Vec3; readonly span: number }>> = {
    bottomWall: { origin: [cx, cy, min[2]], inward: [0, 0, 1], span: Math.max(0, max[2] - min[2]) },
    topWall: { origin: [cx, cy, max[2]], inward: [0, 0, -1], span: Math.max(0, max[2] - min[2]) },
    frontWall: { origin: [cx, min[1], cz], inward: [0, 1, 0], span: Math.max(0, max[1] - min[1]) },
    backWall: { origin: [cx, max[1], cz], inward: [0, -1, 0], span: Math.max(0, max[1] - min[1]) },
    leftWall: { origin: [min[0], cy, cz], inward: [1, 0, 0], span: Math.max(0, max[0] - min[0]) },
    rightWall: { origin: [max[0], cy, cz], inward: [-1, 0, 0], span: Math.max(0, max[0] - min[0]) },
  };

  const out: HandleSpec[] = [];
  for (const [key, rawVal] of Object.entries(active.values)) {
    const wallMeta = boxWallMap[key];
    if (wallMeta) {
      const tVal = Math.max(0.1, parseOptionalNumber(rawVal) ?? 2);
      const inset = Math.min(tVal, wallMeta.span * 0.45);
      out.push({
        key,
        at: [
          wallMeta.origin[0] + wallMeta.inward[0] * inset,
          wallMeta.origin[1] + wallMeta.inward[1] * inset,
          wallMeta.origin[2] + wallMeta.inward[2] * inset,
        ],
        dir: wallMeta.inward,
        min: 0.1,
        max: 50,
        step: 0.25,
      });
      continue;
    }
    const wallIdxMatch = /^wall(\d+)$/.exec(key);
    if (wallIdxMatch) {
      const fi = Number(wallIdxMatch[1]);
      const face = body?.mesh.faces[fi];
      if (face && isFiniteVec3(face.centroid)) {
        const n = normalizeVec3(face.normal) ?? [0, 0, 1];
        const inward: Vec3 = [-n[0], -n[1], -n[2]];
        const tVal = Math.max(0.1, parseOptionalNumber(rawVal) ?? 2);
        out.push({
          key,
          at: [
            face.centroid[0] + inward[0] * tVal,
            face.centroid[1] + inward[1] * tVal,
            face.centroid[2] + inward[2] * tVal,
          ],
          dir: inward,
          min: 0.1,
          max: 50,
          step: 0.25,
        });
      }
    }
  }
  return out;
}
