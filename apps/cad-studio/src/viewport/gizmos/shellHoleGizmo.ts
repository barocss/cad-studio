import { cross, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import { roundFaceAxis, type HandleSpec, type Values } from '@barocss/cad-model/app';
import {
  isFiniteVec3,
  normalizeVec3,
  orthonormalTangentAxes,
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

  const targetBody = targetBodyOf(active, bodies);
  const targetBodyIdx = targetBody ? bodies.indexOf(targetBody) : -1;
  const facePick = active.ctx?.selection?.faces?.find(f => targetBodyIdx < 0 || f.body === targetBodyIdx);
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

  const body = targetBody;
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

/**
 * Anchors the length drag arrow for `face-thread` and `face-knurl` directly on the selected
 * cylindrical face's start rim / generatrix, canonicalizing the cylinder axis so `end: '+'`
 * always starts at the + end and points inward along the shaft instead of plunging into a
 * base block corner when `len === 0` (#1378).
 */
export function resolveCylinderFaceLengthHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec | null {
  if (!active || (active.cmd.id !== 'face-thread' && active.cmd.id !== 'face-knurl')) return null;
  const pick = active.ctx?.selection?.faces?.[0];
  if (!pick) return null;
  const body = bodies[pick.body];
  const mesh = body?.mesh;
  const face = mesh?.faces[pick.face];
  if (!mesh || !face) return null;

  const P = mesh.positions;
  const fv = mesh.faceOfVertex;
  let vCount = 0;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let sumX = 0, sumY = 0, sumZ = 0;
  for (let i = 0; i < fv.length; i++) {
    if (fv[i] !== pick.face) continue;
    const x = P[3 * i];
    const y = P[3 * i + 1];
    const z = P[3 * i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    sumX += x;
    sumY += y;
    sumZ += z;
    vCount++;
  }
  if (vCount < 3) return null;

  const ax = roundFaceAxis(mesh, pick.face);
  let rawDir: Vec3 | null = ax ? normalizeVec3(ax.dir) : null;
  let axisPoint: Vec3;
  if (ax && rawDir && isFiniteVec3(ax.point)) {
    axisPoint = [ax.point[0], ax.point[1], ax.point[2]];
  } else {
    const sx = maxX - minX;
    const sy = maxY - minY;
    const sz = maxZ - minZ;
    rawDir = sz >= sx && sz >= sy ? [0, 0, 1] : sy >= sx ? [0, 1, 0] : [1, 0, 0];
    axisPoint = [sumX / vCount, sumY / vCount, sumZ / vCount];
  }

  // Canonicalize axis direction so dominant coordinate is positive (+Z, then +Y, then +X).
  const axAbs = [Math.abs(rawDir[0]), Math.abs(rawDir[1]), Math.abs(rawDir[2])];
  const dom = axAbs[2] >= axAbs[1] && axAbs[2] >= axAbs[0] ? 2 : axAbs[1] >= axAbs[0] ? 1 : 0;
  const axis: Vec3 = rawDir[dom] < 0 ? [-rawDir[0], -rawDir[1], -rawDir[2]] : rawDir;

  let tMin = Infinity;
  let tMax = -Infinity;
  let maxRadial = 0;
  for (let i = 0; i < fv.length; i++) {
    if (fv[i] !== pick.face) continue;
    const dx = P[3 * i] - axisPoint[0];
    const dy = P[3 * i + 1] - axisPoint[1];
    const dz = P[3 * i + 2] - axisPoint[2];
    const s = dx * axis[0] + dy * axis[1] + dz * axis[2];
    if (s < tMin) tMin = s;
    if (s > tMax) tMax = s;
    const rx = dx - s * axis[0];
    const ry = dy - s * axis[1];
    const rz = dz - s * axis[2];
    const rad = Math.hypot(rx, ry, rz);
    if (rad > maxRadial) maxRadial = rad;
  }
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) return null;

  const faceSpan = Math.max(0, tMax - tMin);
  const fromPlus = active.values.end !== '-';
  const defaultStartOff = active.cmd.id === 'face-knurl' ? 1 : 0;
  const rawStartOff = Math.max(0, parseOptionalNumber(active.values.startOffset) ?? defaultStartOff);
  const startOff = Math.min(rawStartOff, faceSpan * 0.45);
  const rawLen = parseOptionalNumber(active.values.len) ?? 0;

  let sAt: number;
  if (rawLen > 0) {
    const avail = Math.max(0, faceSpan - startOff);
    const shownLen = Math.min(rawLen, avail);
    sAt = fromPlus ? tMax - startOff - shownLen : tMin + startOff + shownLen;
  } else {
    // When len === 0 (whole face / auto), anchor at the start rim pointing along the cylinder.
    sAt = fromPlus ? tMax - startOff : tMin + startOff;
  }
  sAt = Math.min(tMax, Math.max(tMin, sAt));

  const dir: Vec3 = fromPlus ? [-axis[0], -axis[1], -axis[2]] : axis;
  const ref: Vec3 = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const radialRaw = cross(ref, axis);
  const radialDir = normalizeVec3(radialRaw) ?? orthonormalTangentAxes(axis)[0];
  const radius = typeof face.radius === 'number' && Number.isFinite(face.radius) && face.radius > 1e-4
    ? face.radius
    : maxRadial;

  const at: Vec3 = [
    axisPoint[0] + axis[0] * sAt + radialDir[0] * radius,
    axisPoint[1] + axis[1] * sAt + radialDir[1] * radius,
    axisPoint[2] + axis[2] * sAt + radialDir[2] * radius,
  ];
  return {
    key: 'len',
    at,
    dir,
    min: 0,
    max: faceSpan > 0 ? Math.round(faceSpan * 10) / 10 : undefined,
    step: 0.5,
  };
}
