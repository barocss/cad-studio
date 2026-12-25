import {
  commands,
  roundFaceAxis,
  type Ctx,
  type MeasurePick,
  type MeasureResult,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  cross,
  dot,
  evaluateDoc,
  len,
  norm,
  sub,
  type BodyResult,
  type DisplayFace,
  type DisplayMesh,
  type Vec3,
} from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { resolveStudioDirectEditInverse } from '../app/directEditInverseBridge';
import { mmToDisplayUnit, normalizeLengthUnit } from '../app/lengthUnitFormat';
import type { MeasureTarget } from '../app/measureTargets';
import { measureQuantityText } from '../ui/quantityText';

function formatOverlayLength(valueMm: number, units?: 'mm' | 'inch', prefix = ''): string {
  const displayUnit = normalizeLengthUnit(units);
  if (displayUnit === 'in') {
    const inchVal = mmToDisplayUnit(valueMm, 'in');
    const rounded = Math.round(inchVal * 1000) / 1000;
    const text = Object.is(rounded, -0) ? '0' : String(rounded);
    return `${prefix}${text} in`;
  }
  return `${prefix}${measureQuantityText(valueMm, 2)} mm`;
}

export interface PrimaryMeasuredDistance {
  readonly value: number;
  readonly kind: 'normal' | 'distance';
}

/**
 * Resolve the primary displayed distance for a two-target measurement.
 * - Parallel separated faces (`normalDistance > 1e-4`): use `normalDistance` (`kind: 'normal'`).
 * - Coplanar separated faces (`normalDistance <= 1e-4` while `distance > 1e-3`): use `distance`
 *   (`kind: 'distance'`) so hero readouts and 3D canvas pills match the drawn arrow instead of
 *   displaying `0 mm`.
 */
export function resolvePrimaryMeasuredDistance(
  measured: Pick<MeasureResult, 'distance' | 'normalDistance'>,
): PrimaryMeasuredDistance {
  if (measured.normalDistance !== undefined && measured.normalDistance > 1e-4) {
    return { value: measured.normalDistance, kind: 'normal' };
  }
  if (measured.normalDistance !== undefined && measured.normalDistance <= 1e-4 && measured.distance > 1e-3) {
    return { value: measured.distance, kind: 'distance' };
  }
  return {
    value: measured.normalDistance !== undefined ? measured.normalDistance : measured.distance,
    kind: measured.normalDistance !== undefined ? 'normal' : 'distance',
  };
}

export interface MeasureDistanceOverlay {
  readonly kind: 'distance';
  readonly a: Vec3;
  readonly b: Vec3;
  readonly valueMm: number;
  readonly label: string;
  readonly secondaryAngle?: MeasureAngleOverlay;
  readonly drivable?: {
    readonly currentMm: number;
    readonly mode: 'body-translate' | 'parallel-face';
  };
}

export interface MeasureAngleOverlay {
  readonly kind: 'angle';
  readonly vertex: Vec3;
  readonly dirA: Vec3;
  readonly dirB: Vec3;
  readonly armLen: number;
  readonly angleDeg: number;
  readonly label: string;
}

export interface MeasureDiameterOverlay {
  readonly kind: 'diameter';
  readonly a: Vec3;
  readonly b: Vec3;
  readonly center: Vec3;
  readonly diameterMm: number;
  readonly label: string;
}

export interface MeasureEdgeLengthOverlay {
  readonly kind: 'edge-length';
  readonly a: Vec3;
  readonly b: Vec3;
  readonly offsetDir: Vec3;
  readonly lengthMm: number;
  readonly label: string;
}

export type MeasureOverlay =
  | MeasureDistanceOverlay
  | MeasureAngleOverlay
  | MeasureDiameterOverlay
  | MeasureEdgeLengthOverlay;

export interface ParallelFaceDriveTarget {
  readonly body: number;
  readonly face: number;
  readonly sign: 1 | -1;
}

export interface ParallelFaceDrivePlan {
  readonly currentMm: number;
  readonly primary: ParallelFaceDriveTarget;
  readonly fallback: ParallelFaceDriveTarget;
}

export interface MeasureOverlayItem {
  readonly pick: MeasurePick;
  readonly mesh: DisplayMesh;
  readonly instance?: string;
}

export interface BuildMeasureOverlayInput {
  readonly targets: readonly MeasureTarget[] | null;
  readonly items: readonly (MeasureOverlayItem | null)[] | undefined;
  readonly measured: MeasureResult | null;
  readonly approximate: boolean;
  readonly canDriveParallel?: boolean;
  readonly canDriveDistance?: boolean;
  readonly units?: 'mm' | 'inch';
}

function addVec(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scaleVec(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function safeUnit(v: Vec3): Vec3 | null {
  const m = len(v);
  if (!Number.isFinite(m) || m < 1e-9) return null;
  return norm(v);
}

function faceOutwardNormal(face: DisplayFace): Vec3 | null {
  if (face.exact?.kind === 'plane') return safeUnit(face.exact.n);
  return safeUnit(face.normal);
}

function anyPerpendicularUnit(axis: Vec3): Vec3 {
  const ref: Vec3 = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  return safeUnit(cross(axis, ref)) ?? [1, 0, 0];
}

/** Resolve signed outward-normal Offset Face candidates for a parallel planar face pair. */
export function resolveParallelFaceDrivePlan(
  targets: readonly MeasureTarget[] | null,
  items: readonly (MeasureOverlayItem | null)[] | undefined,
  measured: MeasureResult | null,
): ParallelFaceDrivePlan | null {
  if (!targets || targets.length !== 2 || !items || items.length !== 2 || !measured) return null;
  const [itemA, itemB] = items;
  if (!itemA || !itemB || itemA.instance || itemB.instance) return null;
  if (targets[0]?.occurrence || targets[1]?.occurrence) return null;
  if (itemA.pick.face === undefined || itemB.pick.face === undefined) return null;
  if (measured.normalDistance === undefined || !(measured.normalDistance > 1e-6)) return null;
  if (measured.angle !== undefined && measured.angle > 0.25) return null;

  const faceA = itemA.mesh.faces[itemA.pick.face];
  const faceB = itemB.mesh.faces[itemB.pick.face];
  if (!faceA || !faceB || faceA.kind !== 'plane' || faceB.kind !== 'plane') return null;

  const nA = faceOutwardNormal(faceA);
  const nB = faceOutwardNormal(faceB);
  if (!nA || !nB) return null;

  // Direction pointing from reference face A toward movable face B.
  const uAB = safeUnit(sub(measured.b, measured.a));
  if (!uAB) return null;

  // Moving face B outward (+nB) increases distance iff dot(uAB, nB) > 0.
  const signB: 1 | -1 = dot(uAB, nB) >= 0 ? 1 : -1;
  // Moving face A outward (+nA) increases distance iff dot(-uAB, nA) > 0.
  const signA: 1 | -1 = dot(scaleVec(uAB, -1), nA) >= 0 ? 1 : -1;

  return Object.freeze({
    currentMm: measured.normalDistance,
    primary: Object.freeze({ body: itemB.pick.body, face: itemB.pick.face, sign: signB }),
    fallback: Object.freeze({ body: itemA.pick.body, face: itemA.pick.face, sign: signA }),
  });
}

function cylinderRimCenter(
  mesh: DisplayMesh,
  faceIndex: number,
  axisOrigin: Vec3,
  axis: Vec3,
  fallbackCentroid: Vec3,
): Vec3 {
  // Place the diameter arrow on the exposed upper/outer rim of the cylinder (e.g. top opening of a vertical hole)
  // rather than buried mid-depth inside the solid.
  const { positions, faceOfVertex } = mesh;
  if (positions && faceOfVertex) {
    let tMin = Infinity;
    let tMax = -Infinity;
    for (let v = 0; v < faceOfVertex.length; v++) {
      if (faceOfVertex[v] !== faceIndex) continue;
      const vi = v * 3;
      const dx = positions[vi] - axisOrigin[0];
      const dy = positions[vi + 1] - axisOrigin[1];
      const dz = positions[vi + 2] - axisOrigin[2];
      const t = dx * axis[0] + dy * axis[1] + dz * axis[2];
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
    }
    if (Number.isFinite(tMin) && Number.isFinite(tMax)) {
      // Pick the rim endpoint with higher Z (or tMax when horizontal) so it sits cleanly on the visible face opening.
      const pMin = addVec(axisOrigin, scaleVec(axis, tMin));
      const pMax = addVec(axisOrigin, scaleVec(axis, tMax));
      return pMax[2] >= pMin[2] - 1e-4 ? pMax : pMin;
    }
  }
  const toCentroid = sub(fallbackCentroid, axisOrigin);
  return addVec(axisOrigin, scaleVec(axis, dot(toCentroid, axis)));
}

function buildDiameterOverlay(item: MeasureOverlayItem, units?: 'mm' | 'inch'): MeasureDiameterOverlay | null {
  if (item.pick.face !== undefined) {
    const face = item.mesh.faces[item.pick.face];
    if (!face) return null;
    if (face.exact?.kind === 'cylinder' && face.exact.r > 1e-6) {
      const axis = safeUnit(face.exact.a);
      if (!axis) return null;
      const center = cylinderRimCenter(item.mesh, item.pick.face, face.exact.c, axis, face.centroid);
      const radial = anyPerpendicularUnit(axis);
      const r = face.exact.r;
      const diameterMm = face.nativeBoreDiameter ?? r * 2;
      return Object.freeze({
        kind: 'diameter' as const,
        a: addVec(center, scaleVec(radial, -r)),
        b: addVec(center, scaleVec(radial, r)),
        center,
        diameterMm,
        label: formatOverlayLength(diameterMm, units, 'Ø '),
      });
    }
    if (face.radius !== undefined && face.radius > 1e-6) {
      const r = face.radius;
      const axisInfo = roundFaceAxis(item.mesh, item.pick.face);
      const axis = axisInfo ? safeUnit(axisInfo.dir) : null;
      let center: Vec3;
      let radial: Vec3;
      if (axisInfo && axis) {
        center = cylinderRimCenter(item.mesh, item.pick.face, axisInfo.point, axis, face.centroid);
        radial = anyPerpendicularUnit(axis);
      } else {
        const n = safeUnit(face.normal) ?? [1, 0, 0];
        center = face.centroid;
        radial = anyPerpendicularUnit(n);
      }
      const diameterMm = face.nativeBoreDiameter ?? r * 2;
      return Object.freeze({
        kind: 'diameter' as const,
        a: addVec(center, scaleVec(radial, -r)),
        b: addVec(center, scaleVec(radial, r)),
        center,
        diameterMm,
        label: formatOverlayLength(diameterMm, units, 'Ø '),
      });
    }
    return null;
  }

  if (item.pick.edge !== undefined) {
    const edge = item.mesh.edges[item.pick.edge];
    if (!edge) return null;
    const circle = edge.nativeCircle;
    if (circle && circle.radius > 1e-6) {
      const axis = safeUnit(circle.normal) ?? [0, 0, 1];
      const radial = safeUnit(sub(edge.a, circle.centre)) ?? anyPerpendicularUnit(axis);
      const r = circle.radius;
      const diameterMm = r * 2;
      return Object.freeze({
        kind: 'diameter' as const,
        a: addVec(circle.centre, scaleVec(radial, -r)),
        b: addVec(circle.centre, scaleVec(radial, r)),
        center: circle.centre,
        diameterMm,
        label: formatOverlayLength(diameterMm, units, 'Ø '),
      });
    }
    // Fallback: curved cylinder rim edge without `nativeCircle` — inspect adjacent cylindrical faces.
    if (!edge.straight && Array.isArray(edge.faces)) {
      for (const fi of edge.faces) {
        const face = item.mesh.faces[fi];
        if (!face) continue;
        if (face.exact?.kind === 'cylinder' && face.exact.r > 1e-6) {
          const axis = safeUnit(face.exact.a);
          if (!axis) continue;
          const t = dot(sub(edge.a, face.exact.c), axis);
          const center = addVec(face.exact.c, scaleVec(axis, t));
          const radial = safeUnit(sub(edge.a, center)) ?? anyPerpendicularUnit(axis);
          const r = face.exact.r;
          const diameterMm = face.nativeBoreDiameter ?? r * 2;
          return Object.freeze({
            kind: 'diameter' as const,
            a: addVec(center, scaleVec(radial, -r)),
            b: addVec(center, scaleVec(radial, r)),
            center,
            diameterMm,
            label: formatOverlayLength(diameterMm, units, 'Ø '),
          });
        }
        if (face.radius !== undefined && face.radius > 1e-6) {
          const r = face.radius;
          const axisInfo = roundFaceAxis(item.mesh, fi);
          const axis = axisInfo ? safeUnit(axisInfo.dir) : null;
          let center: Vec3;
          let radial: Vec3;
          if (axisInfo && axis) {
            const t = dot(sub(edge.a, axisInfo.point), axis);
            center = addVec(axisInfo.point, scaleVec(axis, t));
            radial = safeUnit(sub(edge.a, center)) ?? anyPerpendicularUnit(axis);
          } else {
            const n = safeUnit(face.normal) ?? [1, 0, 0];
            center = face.centroid;
            radial = anyPerpendicularUnit(n);
          }
          const diameterMm = face.nativeBoreDiameter ?? r * 2;
          return Object.freeze({
            kind: 'diameter' as const,
            a: addVec(center, scaleVec(radial, -r)),
            b: addVec(center, scaleVec(radial, r)),
            center,
            diameterMm,
            label: formatOverlayLength(diameterMm, units, 'Ø '),
          });
        }
      }
    }
    return null;
  }

  return null;
}

function buildEdgeLengthOverlay(item: MeasureOverlayItem, units?: 'mm' | 'inch'): MeasureEdgeLengthOverlay | null {
  if (item.pick.edge === undefined) return null;
  const edge = item.mesh.edges[item.pick.edge];
  if (!edge) return null;
  const delta = sub(edge.b, edge.a);
  const lengthMm = len(delta);
  if (!(lengthMm > 1e-6)) return null;
  const edgeDir = safeUnit(delta);
  if (!edgeDir) return null;

  let sumN: Vec3 = [0, 0, 0];
  if (Array.isArray(edge.faces)) {
    for (const fi of edge.faces) {
      const face = item.mesh.faces[fi];
      const fn = face ? faceOutwardNormal(face) : null;
      if (fn) sumN = addVec(sumN, fn);
    }
  }
  const perp = sub(sumN, scaleVec(edgeDir, dot(sumN, edgeDir)));
  const offsetDir = safeUnit(perp) ?? anyPerpendicularUnit(edgeDir);

  return Object.freeze({
    kind: 'edge-length' as const,
    a: edge.a,
    b: edge.b,
    offsetDir,
    lengthMm,
    label: formatOverlayLength(lengthMm, units, 'L '),
  });
}

/** Single-source-of-truth builder for single-entity 3D dimension overlays (`Ø` diameter or `L` edge length). */
export function buildSingleEntityMeasureOverlay(
  item: MeasureOverlayItem,
  units?: 'mm' | 'inch',
): MeasureDiameterOverlay | MeasureEdgeLengthOverlay | null {
  return buildDiameterOverlay(item, units) ?? buildEdgeLengthOverlay(item, units);
}

function buildAngleOverlay(
  items: readonly (MeasureOverlayItem | null)[],
  measured: MeasureResult,
): MeasureAngleOverlay | null {
  if (measured.angle === undefined || !(measured.angle > 1e-3)) return null;
  const [itemA, itemB] = items;
  if (!itemA || !itemB) return null;

  const vertex: Vec3 = [
    (measured.a[0] + measured.b[0]) * 0.5,
    (measured.a[1] + measured.b[1]) * 0.5,
    (measured.a[2] + measured.b[2]) * 0.5,
  ];

  // Case 1: Two planar faces meeting along a shared crease.
  if (itemA.pick.face !== undefined && itemB.pick.face !== undefined) {
    const faceA = itemA.mesh.faces[itemA.pick.face];
    const faceB = itemB.mesh.faces[itemB.pick.face];
    if (faceA && faceB) {
      const nA = faceOutwardNormal(faceA);
      const nB = faceOutwardNormal(faceB);
      const crease = nA && nB ? safeUnit(cross(nA, nB)) : null;
      if (nA && nB && crease) {
        let dirA = safeUnit(cross(crease, nA));
        let dirB = safeUnit(cross(crease, nB));
        if (dirA && dirB) {
          const toA = sub(faceA.centroid, vertex);
          const toB = sub(faceB.centroid, vertex);
          if (dot(dirA, toA) < 0) dirA = scaleVec(dirA, -1);
          if (dot(dirB, toB) < 0) dirB = scaleVec(dirB, -1);
          const span = Math.min(len(toA), len(toB));
          const armLen = Math.max(4, Math.min(40, Number.isFinite(span) && span > 1e-3 ? span * 0.65 : 15));
          return Object.freeze({
            kind: 'angle' as const,
            vertex,
            dirA,
            dirB,
            armLen,
            angleDeg: measured.angle,
            label: `∠ ${measureQuantityText(measured.angle, 2)}°`,
          });
        }
      }
    }
  }

  // Case 2: Two straight edges meeting at a vertex.
  if (itemA.pick.edge !== undefined && itemB.pick.edge !== undefined) {
    const edgeA = itemA.mesh.edges[itemA.pick.edge];
    const edgeB = itemB.mesh.edges[itemB.pick.edge];
    if (edgeA && edgeB) {
      const farA = len(sub(edgeA.a, vertex)) >= len(sub(edgeA.b, vertex)) ? edgeA.a : edgeA.b;
      const farB = len(sub(edgeB.a, vertex)) >= len(sub(edgeB.b, vertex)) ? edgeB.a : edgeB.b;
      const dirA = safeUnit(sub(farA, vertex));
      const dirB = safeUnit(sub(farB, vertex));
      if (dirA && dirB) {
        const span = Math.min(len(sub(farA, vertex)), len(sub(farB, vertex)));
        const armLen = Math.max(4, Math.min(40, Number.isFinite(span) && span > 1e-3 ? span * 0.65 : 15));
        return Object.freeze({
          kind: 'angle' as const,
          vertex,
          dirA,
          dirB,
          armLen,
          angleDeg: measured.angle,
          label: `∠ ${measureQuantityText(measured.angle, 2)}°`,
        });
      }
    }
  }

  return null;
}

interface CylinderFaceGeometry {
  readonly origin: Vec3;
  readonly axis: Vec3;
  readonly radius: number;
  readonly tMin: number;
  readonly tMax: number;
}

function extractCylinderFaceGeometry(item: MeasureOverlayItem): CylinderFaceGeometry | null {
  if (item.pick.face === undefined) return null;
  const face = item.mesh.faces[item.pick.face];
  if (!face) return null;
  let origin: Vec3 | null = null;
  let rawAxis: Vec3 | null = null;
  let radius = 0;
  if (face.exact?.kind === 'cylinder' && face.exact.r > 1e-6) {
    origin = face.exact.c;
    rawAxis = face.exact.a;
    radius = face.exact.r;
  } else if (face.radius !== undefined && face.radius > 1e-6) {
    const axisInfo = roundFaceAxis(item.mesh, item.pick.face);
    if (axisInfo) {
      origin = axisInfo.point;
      rawAxis = axisInfo.dir;
      radius = face.radius;
    }
  }
  if (!origin || !rawAxis || !(radius > 1e-6)) return null;
  const axis = safeUnit(rawAxis);
  if (!axis) return null;

  let tMin = Infinity;
  let tMax = -Infinity;
  const { positions, faceOfVertex } = item.mesh;
  if (positions && faceOfVertex) {
    for (let v = 0; v < faceOfVertex.length; v++) {
      if (faceOfVertex[v] !== item.pick.face) continue;
      const vi = v * 3;
      const t = (positions[vi]! - origin[0]) * axis[0]
        + (positions[vi + 1]! - origin[1]) * axis[1]
        + (positions[vi + 2]! - origin[2]) * axis[2];
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
    }
  }
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) {
    const t = dot(sub(face.centroid, origin), axis);
    tMin = t;
    tMax = t;
  }
  return { origin, axis, radius, tMin, tMax };
}

/**
 * Computes exact analytic 3D witness anchor points `(a, b)` on two cylindrical walls along
 * the shortest line connecting their axes so 3D dimension lines never drift to bounding-box
 * corners or arbitrary mesh seam vertices (#1755).
 */
export function resolveCylinderPairWitnessPoints(
  itemA: MeasureOverlayItem | null | undefined,
  itemB: MeasureOverlayItem | null | undefined,
): { readonly a: Vec3; readonly b: Vec3; readonly distanceMm: number } | null {
  if (!itemA || !itemB) return null;
  const cylA = extractCylinderFaceGeometry(itemA);
  const cylB = extractCylinderFaceGeometry(itemB);
  if (!cylA || !cylB) return null;

  const uA = cylA.axis;
  const alignSign = dot(uA, cylB.axis) >= 0 ? 1 : -1;
  const uB = scaleVec(cylB.axis, alignSign);
  const parallelDot = Math.abs(dot(uA, uB));

  if (parallelDot > 1 - 1e-4) {
    // Parallel cylindrical axes (e.g. two through-holes on a plate).
    const w = sub(cylB.origin, cylA.origin);
    const wAxial = dot(w, uA);
    const perp = sub(w, scaleVec(uA, wAxial));
    const axisDist = len(perp);

    // Express B's axial span in A's parameter coordinate `s` along `uA`.
    const bTMin = alignSign > 0 ? cylB.tMin : -cylB.tMax;
    const bTMax = alignSign > 0 ? cylB.tMax : -cylB.tMin;
    const bInAMin = wAxial + bTMin;
    const bInAMax = wAxial + bTMax;
    const ovMin = Math.max(cylA.tMin, bInAMin);
    const ovMax = Math.min(cylA.tMax, bInAMax);

    let sA: number;
    let sB: number;
    if (ovMax >= ovMin - 1e-5) {
      // Overlapping axial heights: place anchors on the exposed upper rim (higher Z) so the
      // 3D dimension arrow sits cleanly across the hole openings rather than buried inside.
      const pMin = addVec(cylA.origin, scaleVec(uA, ovMin));
      const pMax = addVec(cylA.origin, scaleVec(uA, ovMax));
      sA = pMax[2] >= pMin[2] - 1e-4 ? ovMax : ovMin;
      sB = sA;
    } else if (cylA.tMax < bInAMin) {
      sA = cylA.tMax;
      sB = bInAMin;
    } else {
      sA = cylA.tMin;
      sB = bInAMax;
    }

    const pAxisA = addVec(cylA.origin, scaleVec(uA, sA));
    const pAxisB = addVec(addVec(cylA.origin, scaleVec(uA, sB)), perp);

    if (axisDist > cylA.radius + cylB.radius + 1e-6) {
      const dir = safeUnit(perp);
      if (!dir) return null;
      const a = addVec(pAxisA, scaleVec(dir, cylA.radius));
      const b = addVec(pAxisB, scaleVec(dir, -cylB.radius));
      return { a, b, distanceMm: len(sub(b, a)) };
    }
    if (axisDist < 1e-4 && Math.abs(cylA.radius - cylB.radius) > 1e-6) {
      // Coaxial nested cylinders (e.g. concentric bore & boss).
      const dir = anyPerpendicularUnit(uA);
      const a = addVec(pAxisA, scaleVec(dir, cylA.radius));
      const b = addVec(pAxisB, scaleVec(dir, cylB.radius));
      return { a, b, distanceMm: len(sub(b, a)) };
    }
    return null;
  }

  // Non-parallel (skew / intersecting) cylindrical axes: closest points between axis segments.
  const w0 = sub(cylA.origin, cylB.origin);
  const bDot = dot(uA, uB);
  const denom = 1 - bDot * bDot;
  if (!(denom > 1e-8)) return null;
  const d0 = dot(uA, w0);
  const e0 = dot(uB, w0);
  const sRaw = (bDot * e0 - d0) / denom;
  const tRaw = (e0 - bDot * d0) / denom;
  const s = Math.max(cylA.tMin, Math.min(cylA.tMax, sRaw));
  const bMin = alignSign > 0 ? cylB.tMin : -cylB.tMax;
  const bMax = alignSign > 0 ? cylB.tMax : -cylB.tMin;
  const t = Math.max(bMin, Math.min(bMax, tRaw));
  const pAxisA = addVec(cylA.origin, scaleVec(uA, s));
  const pAxisB = addVec(cylB.origin, scaleVec(uB, t));
  const diff = sub(pAxisB, pAxisA);
  const radialA = safeUnit(sub(diff, scaleVec(uA, dot(diff, uA))));
  const radialB = safeUnit(sub(scaleVec(diff, -1), scaleVec(uB, dot(scaleVec(diff, -1), uB))));
  if (!radialA || !radialB) return null;
  const a = addVec(pAxisA, scaleVec(radialA, cylA.radius));
  const b = addVec(pAxisB, scaleVec(radialB, cylB.radius));
  const distanceMm = len(sub(b, a));
  if (!(distanceMm > 1e-6)) return null;
  return { a, b, distanceMm };
}

/** Build the structured 3D viewport dimension overlay (distance, angle, or diameter). */
export function buildMeasureOverlay({
  targets,
  items,
  measured,
  approximate,
  canDriveParallel = false,
  canDriveDistance = false,
  units,
}: BuildMeasureOverlayInput): MeasureOverlay | null {
  // Single-pick cylindrical/arc measurement -> diameter arrow (`Ø X mm`), or straight edge -> `L X mm`.
  if (items && items.length === 1 && items[0]) {
    return buildSingleEntityMeasureOverlay(items[0], units);
  }

  if (!measured) return null;

  // Two touching entities with non-zero angle (`Distance ≈ 0` & `angle > 0`) -> angle arc (`∠ 90°`).
  if (measured.distance <= 1e-3 && measured.angle !== undefined && measured.angle > 1e-3 && items) {
    const angleOverlay = buildAngleOverlay(items, measured);
    if (angleOverlay) return angleOverlay;
  }

  // Distance arrow (`◀── X mm ──▶`) with direct click-to-edit affordance for body-translate or parallel-face driving.
  if (measured.distance > 1e-6) {
    const cylWitness = items && items.length === 2
      ? resolveCylinderPairWitnessPoints(items[0], items[1])
      : null;
    const anchorA = cylWitness ? cylWitness.a : measured.a;
    const anchorB = cylWitness ? cylWitness.b : measured.b;
    const valueMm = cylWitness ? cylWitness.distanceMm : resolvePrimaryMeasuredDistance(measured).value;
    const drivePlan = canDriveParallel ? resolveParallelFaceDrivePlan(targets, items, measured) : null;
    const drivable = canDriveDistance
      ? Object.freeze({ currentMm: valueMm, mode: 'body-translate' as const })
      : drivePlan
        ? Object.freeze({ currentMm: drivePlan.currentMm, mode: 'parallel-face' as const })
        : undefined;
    const secondaryAngle =
      measured.angle !== undefined && measured.angle > 0.25 && items
        ? (buildAngleOverlay(items, measured) ?? undefined)
        : undefined;
    return Object.freeze({
      kind: 'distance' as const,
      a: anchorA,
      b: anchorB,
      valueMm,
      label: formatOverlayLength(valueMm, units, !cylWitness && approximate ? '≈' : ''),
      ...(secondaryAngle ? { secondaryAngle } : {}),
      drivable,
    });
  }

  return null;
}

export type ParallelFaceDriveResult =
  | { readonly ok: true; readonly doc: StudioDoc; readonly unchanged?: true; readonly delta: number; readonly mode: 'parametric' | 'direct-offset' | 'none' }
  | { readonly ok: false; readonly error: string };

/**
 * Drive two parallel planar faces to a new target distance `targetMm` by applying a signed
 * Offset Face (preferring Class 1 parametric inverse `+0` nodes, falling back to direct `offset-face`).
 */
export function applyParallelFaceDriveOffset(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  plan: ParallelFaceDrivePlan,
  targetMm: number,
): ParallelFaceDriveResult {
  if (!Number.isFinite(targetMm) || targetMm <= 1e-3) {
    return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorPositive') };
  }
  const deltaMag = targetMm - plan.currentMm;
  if (Math.abs(deltaMag) < 1e-6) {
    return { ok: true, doc, unchanged: true, delta: 0, mode: 'none' };
  }

  const offsetCmd = commands.find(c => c.id === 'offset-face');
  const candidates: readonly ParallelFaceDriveTarget[] = [plan.primary, plan.fallback];
  let lastError = studioT(loadStudioLocale(), 'measure.driveErrorFailed');

  for (const candidate of candidates) {
    const body = bodies[candidate.body];
    if (!body || !body.mesh.faces[candidate.face]) continue;
    const signedDelta = candidate.sign * deltaMag;
    const ctx: Ctx = {
      doc,
      bodies: [...bodies],
      selection: { faces: [{ body: candidate.body, face: candidate.face }], edges: [], bodies: [] },
    };

    // 1) Prefer Class 1 parametric inverse (+0 nodes) when available.
    try {
      const inverse = resolveStudioDirectEditInverse('offset-face', ctx, { d: signedDelta });
      if (inverse) {
        const evalRes = evaluateDoc(inverse.doc, 1);
        if (evalRes.ok) {
          return { ok: true, doc: inverse.doc, delta: signedDelta, mode: inverse.activeMode };
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    // 2) Fallback to direct `offset-face` feature (+1 node).
    if (offsetCmd?.build) {
      try {
        const nextDoc = offsetCmd.build(ctx, { d: signedDelta });
        const evalRes = evaluateDoc(nextDoc, 1);
        if (evalRes.ok) {
          return { ok: true, doc: nextDoc, delta: signedDelta, mode: 'direct-offset' };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message.replace(/^\[\w+\] /, '') : String(err);
      }
    }
  }

  return { ok: false, error: lastError };
}

/**
 * Drive a single cylindrical face (or circular rim edge) to a target diameter `targetDiameterMm`
 * via Class 1 parametric inverse (`+0` nodes) with `offset-face` fallback.
 */
export function applyCircleDiameterDrive(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  item: MeasureOverlayItem,
  targetDiameterMm: number,
): ParallelFaceDriveResult {
  if (!Number.isFinite(targetDiameterMm) || targetDiameterMm <= 1e-3) {
    return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorPositive') };
  }
  const bodyIndex = item.pick.body;
  const body = bodies[bodyIndex];
  if (!body) return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };

  let faceIndex: number | null = null;
  if (item.pick.face !== undefined) {
    const f = body.mesh.faces[item.pick.face];
    if (f && (f.exact?.kind === 'cylinder' || (typeof f.radius === 'number' && f.radius > 1e-6))) {
      faceIndex = item.pick.face;
    }
  } else if (item.pick.edge !== undefined) {
    const edge = body.mesh.edges[item.pick.edge];
    if (edge && Array.isArray(edge.faces)) {
      for (const fi of edge.faces) {
        const f = body.mesh.faces[fi];
        if (f && (f.exact?.kind === 'cylinder' || (typeof f.radius === 'number' && f.radius > 1e-6))) {
          faceIndex = fi;
          break;
        }
      }
    }
  }
  if (faceIndex === null) {
    return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
  }
  const face = body.mesh.faces[faceIndex];
  const currentRadius = face.exact?.kind === 'cylinder' ? face.exact.r : face.radius;
  if (typeof currentRadius !== 'number' || !Number.isFinite(currentRadius) || currentRadius <= 1e-6) {
    return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
  }
  const targetRadius = targetDiameterMm / 2;
  const deltaR = targetRadius - currentRadius;
  if (Math.abs(deltaR) < 1e-6) {
    return { ok: true, doc, unchanged: true, delta: 0, mode: 'none' };
  }

  const isHole = face.exact?.kind === 'cylinder' && face.exact.out === -1;
  const signedCandidates = isHole ? [-deltaR, deltaR] : [deltaR, -deltaR];
  const offsetCmd = commands.find(c => c.id === 'offset-face');
  let lastError = studioT(loadStudioLocale(), 'measure.driveErrorFailed');

  for (const signedDelta of signedCandidates) {
    const ctx: Ctx = {
      doc,
      bodies: [...bodies],
      selection: { faces: [{ body: bodyIndex, face: faceIndex }], edges: [], bodies: [] },
    };
    try {
      const inverse = resolveStudioDirectEditInverse('offset-face', ctx, { d: signedDelta });
      if (inverse) {
        const evalRes = evaluateDoc(inverse.doc, 1);
        if (evalRes.ok) {
          return { ok: true, doc: inverse.doc, delta: signedDelta, mode: inverse.activeMode };
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (offsetCmd?.build) {
      try {
        const nextDoc = offsetCmd.build(ctx, { d: signedDelta });
        const evalRes = evaluateDoc(nextDoc, 1);
        if (evalRes.ok) {
          return { ok: true, doc: nextDoc, delta: signedDelta, mode: 'direct-offset' };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message.replace(/^\[\w+\] /, '') : String(err);
      }
    }
  }
  return { ok: false, error: lastError };
}

/**
 * Drive a straight edge's length to `targetLengthMm` by offsetting a perpendicular planar end face
 * via Class 1 parametric inverse (`+0` nodes) with `offset-face` fallback.
 */
export function applyEdgeLengthDrive(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  item: MeasureOverlayItem,
  targetLengthMm: number,
): ParallelFaceDriveResult {
  if (!Number.isFinite(targetLengthMm) || targetLengthMm <= 1e-3) {
    return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorPositive') };
  }
  if (item.pick.edge === undefined) {
    return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
  }
  const bodyIndex = item.pick.body;
  const body = bodies[bodyIndex];
  const edge = body?.mesh.edges[item.pick.edge];
  if (!body || !edge) return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };

  const currentLen = len(sub(edge.b, edge.a));
  if (!(currentLen > 1e-6)) return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
  const delta = targetLengthMm - currentLen;
  if (Math.abs(delta) < 1e-6) {
    return { ok: true, doc, unchanged: true, delta: 0, mode: 'none' };
  }
  const edgeDir = safeUnit(sub(edge.b, edge.a));
  if (!edgeDir) return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };

  const endFaces: number[] = [];
  for (let fi = 0; fi < body.mesh.faces.length; fi++) {
    const f = body.mesh.faces[fi];
    if (!f || (f.kind !== 'plane' && f.exact?.kind !== 'plane')) continue;
    const n = faceOutwardNormal(f);
    if (!n || Math.abs(dot(n, edgeDir)) < 0.99) continue;
    const dB = Math.abs(dot(sub(edge.b, f.centroid), n));
    const dA = Math.abs(dot(sub(edge.a, f.centroid), n));
    if (dB < 0.1 || dA < 0.1) endFaces.push(fi);
  }
  if (!endFaces.length) {
    return { ok: false, error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
  }

  const offsetCmd = commands.find(c => c.id === 'offset-face');
  let lastError = studioT(loadStudioLocale(), 'measure.driveErrorFailed');
  for (const faceIndex of endFaces) {
    const ctx: Ctx = {
      doc,
      bodies: [...bodies],
      selection: { faces: [{ body: bodyIndex, face: faceIndex }], edges: [], bodies: [] },
    };
    try {
      const inverse = resolveStudioDirectEditInverse('offset-face', ctx, { d: delta });
      if (inverse) {
        const evalRes = evaluateDoc(inverse.doc, 1);
        if (evalRes.ok) {
          return { ok: true, doc: inverse.doc, delta, mode: inverse.activeMode };
        }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (offsetCmd?.build) {
      try {
        const nextDoc = offsetCmd.build(ctx, { d: delta });
        const evalRes = evaluateDoc(nextDoc, 1);
        if (evalRes.ok) {
          return { ok: true, doc: nextDoc, delta, mode: 'direct-offset' };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message.replace(/^\[\w+\] /, '') : String(err);
      }
    }
  }
  return { ok: false, error: lastError };
}

export interface ProjectedDistanceGeometry {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly lengthPx: number;
  readonly pillX: number;
  readonly pillY: number;
  readonly tickA: readonly [number, number, number, number];
  readonly tickB: readonly [number, number, number, number];
  readonly arrowA: string;
  readonly arrowB: string;
}

function clampCoord(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function trianglePoints(tipX: number, tipY: number, dirX: number, dirY: number, length = 8, halfWidth = 3.5): string {
  // dir points FROM tip INTO the shaft (away from tip)
  const baseX = tipX + dirX * length;
  const baseY = tipY + dirY * length;
  const px = -dirY * halfWidth;
  const py = dirX * halfWidth;
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + px).toFixed(1)},${(baseY + py).toFixed(1)} ${(baseX - px).toFixed(1)},${(baseY - py).toFixed(1)}`;
}

/** Pure 2D screen-space geometry for distance & diameter dimension arrows with witness ticks and pill anchor. */
export function projectMeasureDistanceGeometry(
  a: readonly [number, number],
  b: readonly [number, number],
  viewportW: number,
  viewportH: number,
): ProjectedDistanceGeometry | null {
  const [ax, ay] = a;
  const [bx, by] = b;
  if (![ax, ay, bx, by].every(Number.isFinite)) return null;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthPx = Math.hypot(dx, dy);
  const ux = lengthPx > 1e-3 ? dx / lengthPx : 1;
  const uy = lengthPx > 1e-3 ? dy / lengthPx : 0;
  // Perpendicular unit vector pointing upward in screen coords (negative Y when horizontal).
  let px = -uy;
  let py = ux;
  if (py > 0) {
    px = -px;
    py = -py;
  }

  const tickHalf = 7;
  const tickA: readonly [number, number, number, number] = [
    ax - px * tickHalf,
    ay - py * tickHalf,
    ax + px * tickHalf,
    ay + py * tickHalf,
  ];
  const tickB: readonly [number, number, number, number] = [
    bx - px * tickHalf,
    by - py * tickHalf,
    bx + px * tickHalf,
    by + py * tickHalf,
  ];

  // Outward arrows when shaft is wide enough; inward arrows when segment is compact.
  const arrowDirA = lengthPx >= 24 ? [ux, uy] : [-ux, -uy];
  const arrowDirB = lengthPx >= 24 ? [-ux, -uy] : [ux, uy];
  const arrowA = trianglePoints(ax, ay, arrowDirA[0], arrowDirA[1]);
  const arrowB = trianglePoints(bx, by, arrowDirB[0], arrowDirB[1]);

  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const pillOffset = 18;
  const pillX = clampCoord(mx + px * pillOffset, 56, Math.max(56, viewportW - 56));
  const pillY = clampCoord(my + py * pillOffset, 24, Math.max(24, viewportH - 24));

  return { ax, ay, bx, by, lengthPx, pillX, pillY, tickA, tickB, arrowA, arrowB };
}

export interface ProjectedEdgeLengthGeometry {
  readonly edgeA: readonly [number, number];
  readonly edgeB: readonly [number, number];
  readonly dimA: readonly [number, number];
  readonly dimB: readonly [number, number];
  readonly extA: readonly [number, number, number, number];
  readonly extB: readonly [number, number, number, number];
  readonly arrowA: string;
  readonly arrowB: string;
  readonly pillX: number;
  readonly pillY: number;
  readonly lengthPx: number;
}

/** Pure 2D screen-space geometry for single-edge extension-line dimension callout (`L XX mm`). */
export function projectMeasureEdgeLengthGeometry(
  edgeA2: readonly [number, number],
  edgeB2: readonly [number, number],
  offsetHint2: readonly [number, number] | null,
  viewportW: number,
  viewportH: number,
): ProjectedEdgeLengthGeometry | null {
  const [ax, ay] = edgeA2;
  const [bx, by] = edgeB2;
  if (![ax, ay, bx, by].every(Number.isFinite)) return null;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthPx = Math.hypot(dx, dy);
  const ux = lengthPx > 1e-3 ? dx / lengthPx : 1;
  const uy = lengthPx > 1e-3 ? dy / lengthPx : 0;

  let px = -uy;
  let py = ux;
  const midX = (ax + bx) * 0.5;
  const midY = (ay + by) * 0.5;
  if (offsetHint2 && Number.isFinite(offsetHint2[0]) && Number.isFinite(offsetHint2[1])) {
    const hx = offsetHint2[0] - midX;
    const hy = offsetHint2[1] - midY;
    const proj = hx * px + hy * py;
    if (Math.abs(proj) > 1e-3) {
      if (proj < 0) {
        px = -px;
        py = -py;
      }
    } else if (py > 0) {
      px = -px;
      py = -py;
    }
  } else if (py > 0) {
    px = -px;
    py = -py;
  }

  const offsetPx = 26;
  const dimA: readonly [number, number] = [ax + px * offsetPx, ay + py * offsetPx];
  const dimB: readonly [number, number] = [bx + px * offsetPx, by + py * offsetPx];
  const extA: readonly [number, number, number, number] = [
    ax + px * 4,
    ay + py * 4,
    dimA[0] + px * 6,
    dimA[1] + py * 6,
  ];
  const extB: readonly [number, number, number, number] = [
    bx + px * 4,
    by + py * 4,
    dimB[0] + px * 6,
    dimB[1] + py * 6,
  ];

  const arrowDirA = lengthPx >= 24 ? [ux, uy] : [-ux, -uy];
  const arrowDirB = lengthPx >= 24 ? [-ux, -uy] : [ux, uy];
  const arrowA = trianglePoints(dimA[0], dimA[1], arrowDirA[0], arrowDirA[1]);
  const arrowB = trianglePoints(dimB[0], dimB[1], arrowDirB[0], arrowDirB[1]);

  const dimMidX = (dimA[0] + dimB[0]) * 0.5;
  const dimMidY = (dimA[1] + dimB[1]) * 0.5;
  const pillX = clampCoord(dimMidX + px * 16, 56, Math.max(56, viewportW - 56));
  const pillY = clampCoord(dimMidY + py * 16, 24, Math.max(24, viewportH - 24));

  return {
    edgeA: [ax, ay],
    edgeB: [bx, by],
    dimA,
    dimB,
    extA,
    extB,
    arrowA,
    arrowB,
    pillX,
    pillY,
    lengthPx,
  };
}

export interface ProjectedAngleGeometry {
  readonly vx: number;
  readonly vy: number;
  readonly rayAEnd: readonly [number, number];
  readonly rayBEnd: readonly [number, number];
  readonly arcPath: string;
  readonly arrowA: string;
  readonly arrowB: string;
  readonly pillX: number;
  readonly pillY: number;
}

/** Pure 2D screen-space geometry for angle arc, extension rays, arrowheads, and floating pill. */
export function projectMeasureAngleGeometry(
  vertex: readonly [number, number],
  endA: readonly [number, number],
  endB: readonly [number, number],
  viewportW: number,
  viewportH: number,
): ProjectedAngleGeometry | null {
  const [vx, vy] = vertex;
  if (![vx, vy, endA[0], endA[1], endB[0], endB[1]].every(Number.isFinite)) return null;
  const dAx = endA[0] - vx;
  const dAy = endA[1] - vy;
  const dBx = endB[0] - vx;
  const dBy = endB[1] - vy;
  const lenA = Math.hypot(dAx, dAy);
  const lenB = Math.hypot(dBx, dBy);
  if (lenA < 1e-3 || lenB < 1e-3) return null;

  const uAx = dAx / lenA;
  const uAy = dAy / lenA;
  const uBx = dBx / lenB;
  const uBy = dBy / lenB;

  const radius = 38;
  const rayLen = radius + 12;
  const rayAEnd: readonly [number, number] = [vx + uAx * rayLen, vy + uAy * rayLen];
  const rayBEnd: readonly [number, number] = [vx + uBx * rayLen, vy + uBy * rayLen];

  const startX = vx + uAx * radius;
  const startY = vy + uAy * radius;
  const endX = vx + uBx * radius;
  const endY = vy + uBy * radius;

  // Shortest sweep between uA and uB in screen space.
  const cross2 = uAx * uBy - uAy * uBx;
  const sweepFlag = cross2 >= 0 ? 1 : 0;
  const arcPath = `M ${startX.toFixed(1)} ${startY.toFixed(1)} A ${radius} ${radius} 0 0 ${sweepFlag} ${endX.toFixed(1)} ${endY.toFixed(1)}`;

  // Exact inward tangents along the arc from each endpoint toward the arc interior.
  const tanSign = sweepFlag === 1 ? 1 : -1;
  const tanAx = -uAy * tanSign;
  const tanAy = uAx * tanSign;
  const inBx = uBy * tanSign;
  const inBy = -uBx * tanSign;

  const arrowA = trianglePoints(startX, startY, tanAx, tanAy, 7, 3);
  const arrowB = trianglePoints(endX, endY, inBx, inBy, 7, 3);

  // Bisector for floating angle pill.
  let bisX = uAx + uBx;
  let bisY = uAy + uBy;
  const bisLen = Math.hypot(bisX, bisY);
  if (bisLen > 1e-3) {
    bisX /= bisLen;
    bisY /= bisLen;
  } else {
    bisX = -uAy;
    bisY = uAx;
  }
  const pillDist = radius + 24;
  const pillX = clampCoord(vx + bisX * pillDist, 48, Math.max(48, viewportW - 48));
  const pillY = clampCoord(vy + bisY * pillDist, 22, Math.max(22, viewportH - 22));

  return { vx, vy, rayAEnd, rayBEnd, arcPath, arrowA, arrowB, pillX, pillY };
}
