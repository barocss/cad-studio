import { roundFaceAxis, type Ctx } from '@barocss/cad-model/app';
import type { DocPlane, ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { cross, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';

export type HoleNode = Extract<ModelNode, { kind: 'hole' }>;
export type ShaftNode = Extract<ModelNode, { kind: 'shaft' }>;

export interface CylindricalHoleAngleInfo {
  readonly angleDeg: number;
  readonly axisCenter: Vec3;
  readonly axisDir: Vec3;
  readonly radialOffset: number;
  readonly axialPos: number;
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly xAxis: Vec3;
}

function normalize3(v: readonly [number, number, number]): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-9) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function r6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function rotateAroundAxis(v: Vec3, axis: Vec3, rad: number): Vec3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const kDotV = dot3(axis, v);
  const kCrossV = cross(axis, v);
  return [
    v[0] * c + kCrossV[0] * s + axis[0] * kDotV * (1 - c),
    v[1] * c + kCrossV[1] * s + axis[1] * kDotV * (1 - c),
    v[2] * c + kCrossV[2] * s + axis[2] * kDotV * (1 - c),
  ];
}

function canonicalPerpBasis(axisDir: Vec3): readonly [Vec3, Vec3] {
  // For Z-aligned cylinders (the common case), align 0° with +X and +90° with +Y.
  if (Math.abs(axisDir[2]) > 0.999) {
    return [[1, 0, 0], [0, 1, 0]];
  }
  const ref: Vec3 = Math.abs(axisDir[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = normalize3(cross(axisDir, ref)) ?? [1, 0, 0];
  const v = normalize3(cross(axisDir, u)) ?? [0, 1, 0];
  return [u, v];
}

/**
 * Extracts circumferential rotation info for a radial cylindrical side hole (`hole.plane` defined)
 * so timeline re-edit can preserve the `Angle (°)` input and 3D rotation arc gizmo (#1585).
 */
export function extractCylindricalHoleAngle(
  hole: ModelNode | undefined,
  doc?: StudioDoc,
  bodies?: readonly BodyResult[],
): CylindricalHoleAngleInfo | null {
  if (!hole || hole.kind !== 'hole' || !hole.plane) return null;
  const { origin, normal: rawNormal, xAxis: rawX } = hole.plane;
  if (!origin || !rawNormal || !rawX) return null;
  const normal = normalize3(rawNormal);
  const xAxis = normalize3(rawX);
  if (!normal || !xAxis) return null;

  // Determine the cylinder axis = cross(normal, xAxis) (canonicalized so dominant component is positive).
  const rawAxis = normalize3(cross(normal, xAxis));
  if (!rawAxis) return null;
  const absA = [Math.abs(rawAxis[0]), Math.abs(rawAxis[1]), Math.abs(rawAxis[2])];
  const dom = absA[2] >= absA[1] && absA[2] >= absA[0] ? 2 : absA[1] >= absA[0] ? 1 : 0;
  const axisDir: Vec3 = rawAxis[dom] < 0 ? [-rawAxis[0], -rawAxis[1], -rawAxis[2]] : rawAxis;

  // Check if this hole's parent or geometry is radial around a cylinder/axis rather than a flat top/bottom cap.
  // A cylindrical side hole has `hole.plane` with `normal` perpendicular to the cylinder axis (typically |nz| < 0.05).
  // Also allow editing any non-cardinal `hole.plane` when `doc` parent is a cylinder/revolve/extrude with curved walls.
  const parentNode = doc && hole.parent && typeof hole.parent.node === 'number'
    ? doc.nodes[hole.parent.node]
    : undefined;
  const parentIsCylinder =
    parentNode?.kind === 'extrude'
      && typeof parentNode.sketch === 'number'
      && doc?.nodes[parentNode.sketch]?.kind === 'sketch'
      && (doc.nodes[parentNode.sketch] as { profile?: string }).profile === 'circle';
  const parentMadeCylinder = Boolean(
    parentNode && 'made' in parentNode && parentNode.made?.command === 'cylinder',
  );
  const isSideRadial = Math.abs(normal[2]) < 0.05 && Math.hypot(normal[0], normal[1]) > 0.95;
  if (!parentIsCylinder && !parentMadeCylinder && !isSideRadial) {
    return null;
  }

  // Resolve cylinder axis center from parent body bounds or parent cylinder sketch center.
  let axisCenter: Vec3 = [0, 0, origin[2]];
  let foundCenter = false;
  if (parentIsCylinder && parentNode && parentNode.kind === 'extrude' && doc) {
    const sk = doc.nodes[parentNode.sketch];
    if (sk?.kind === 'sketch' && 'center' in sk && Array.isArray(sk.center) && sk.center.length >= 2) {
      const cx = Number(sk.center[0]);
      const cy = Number(sk.center[1]);
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        axisCenter = [cx, cy, origin[2]];
        foundCenter = true;
      }
    }
  }
  if (!foundCenter && bodies?.length) {
    const body = bodies.find(b => b.mesh?.bounds) ?? bodies[0];
    if (body?.mesh?.bounds) {
      const { min, max } = body.mesh.bounds;
      axisCenter = [
        (min[0] + max[0]) / 2,
        (min[1] + max[1]) / 2,
        (min[2] + max[2]) / 2,
      ];
      foundCenter = true;
    }
  }

  const rel: Vec3 = [
    origin[0] - axisCenter[0],
    origin[1] - axisCenter[1],
    origin[2] - axisCenter[2],
  ];
  const axialPos = dot3(rel, axisDir);
  const radialOffset = dot3(rel, normal);
  const [refU, refV] = canonicalPerpBasis(axisDir);
  const angleRad = Math.atan2(dot3(normal, refV), dot3(normal, refU));
  let angleDeg = r2((angleRad * 180) / Math.PI);
  if (Object.is(angleDeg, -0)) angleDeg = 0;

  return {
    angleDeg,
    axisCenter,
    axisDir,
    radialOffset,
    axialPos,
    origin: [origin[0], origin[1], origin[2]],
    normal,
    xAxis,
  };
}

/**
 * Rotates a radial cylindrical side hole's `plane` (`origin`, `normal`, `xAxis`)
 * to the requested circumferential `nextAngleDeg` about the cylinder axis (#1585).
 */
export function applyCylindricalHoleAngle(
  hole: HoleNode,
  nextAngleDeg: number,
  info: CylindricalHoleAngleInfo,
): HoleNode {
  if (!Number.isFinite(nextAngleDeg) || !hole.plane) return hole;
  const deltaRad = ((nextAngleDeg - info.angleDeg) * Math.PI) / 180;
  if (Math.abs(deltaRad) < 1e-9) return hole;

  const nextNormal = normalize3(rotateAroundAxis(info.normal, info.axisDir, deltaRad)) ?? info.normal;
  const nextXAxis = normalize3(rotateAroundAxis(info.xAxis, info.axisDir, deltaRad)) ?? info.xAxis;
  const relOrigin: Vec3 = [
    info.origin[0] - info.axisCenter[0],
    info.origin[1] - info.axisCenter[1],
    info.origin[2] - info.axisCenter[2],
  ];
  const rotRel = rotateAroundAxis(relOrigin, info.axisDir, deltaRad);
  const nextOrigin: Vec3 = [
    r6(info.axisCenter[0] + rotRel[0]),
    r6(info.axisCenter[1] + rotRel[1]),
    r6(info.axisCenter[2] + rotRel[2]),
  ];

  const nextPlane: DocPlane = {
    origin: nextOrigin,
    normal: [r6(nextNormal[0]), r6(nextNormal[1]), r6(nextNormal[2])],
    xAxis: [r6(nextXAxis[0]), r6(nextXAxis[1]), r6(nextXAxis[2])],
  };
  return { ...hole, plane: nextPlane };
}

/**
 * Rotates a planar hole's normal & xAxis by `(tiltXDeg, tiltYDeg)` around its local `(xAxis, yAxis)`
 * for oblique/tilted planar hole drilling (#1585).
 */
export function applyPlanarHoleTilt(
  plane: DocPlane,
  tiltXDeg: number,
  tiltYDeg: number,
): DocPlane {
  const tx = Number.isFinite(tiltXDeg) ? tiltXDeg : 0;
  const ty = Number.isFinite(tiltYDeg) ? tiltYDeg : 0;
  if (Math.abs(tx) < 1e-6 && Math.abs(ty) < 1e-6) return plane;
  let normal = normalize3(plane.normal);
  let xAxis = normalize3(plane.xAxis);
  if (!normal || !xAxis) return plane;
  let yAxis = normalize3(cross(normal, xAxis));
  if (!yAxis) return plane;

  if (Math.abs(tx) >= 1e-6) {
    const radX = (tx * Math.PI) / 180;
    normal = normalize3(rotateAroundAxis(normal, xAxis, radX)) ?? normal;
    yAxis = normalize3(cross(normal, xAxis)) ?? yAxis;
  }
  if (Math.abs(ty) >= 1e-6) {
    const radY = (ty * Math.PI) / 180;
    normal = normalize3(rotateAroundAxis(normal, yAxis, radY)) ?? normal;
    xAxis = normalize3(rotateAroundAxis(xAxis, yAxis, radY)) ?? xAxis;
  }
  return {
    origin: plane.origin,
    normal: [r6(normal[0]), r6(normal[1]), r6(normal[2])],
    xAxis: [r6(xAxis[0]), r6(xAxis[1]), r6(xAxis[2])],
  };
}

export interface CoaxialHoleSnapResult {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly diameter?: number;
  readonly label: string;
}

/**
 * Resolves exact coaxial center `(x, y)` and top seat height `z` when clicking
 * a cylindrical hole face or circular edge during Fastener / Shaft placement (#1564).
 */
export function resolveCoaxialHoleSnap(
  ctx: Pick<Ctx, 'bodies' | 'selection'>,
  hit?: { readonly edge?: { readonly body: number; readonly edge: number } | null; readonly face?: { readonly body: number; readonly face: number } | null },
): CoaxialHoleSnapResult | null {
  const edgePick = hit?.edge ?? ctx.selection.edges[0];
  if (edgePick) {
    const edge = ctx.bodies[edgePick.body]?.mesh.edges[edgePick.edge];
    if (edge?.nativeCircle) {
      const c = edge.nativeCircle.centre;
      const dia = r2(edge.nativeCircle.radius * 2);
      return {
        x: r2(c[0]),
        y: r2(c[1]),
        z: r2(c[2]),
        diameter: dia,
        label: `Ø${dia} circular edge`,
      };
    }
  }

  const facePick = hit?.face ?? ctx.selection.faces[0];
  if (facePick) {
    const body = ctx.bodies[facePick.body];
    const mesh = body?.mesh;
    const face = mesh?.faces[facePick.face];
    if (mesh && face && face.kind === 'curved') {
      const ax = roundFaceAxis(mesh, facePick.face);
      const P = mesh.positions;
      const fv = mesh.faceOfVertex;
      let maxZ = -Infinity;
      for (let i = 0; i < fv.length; i++) {
        if (fv[i] !== facePick.face) continue;
        const z = P[3 * i + 2];
        if (Number.isFinite(z) && z > maxZ) maxZ = z;
      }
      const seatZ = Number.isFinite(maxZ) ? r2(maxZ) : r2(face.centroid[2]);
      const cx = ax ? r2(ax.point[0]) : r2(face.centroid[0]);
      const cy = ax ? r2(ax.point[1]) : r2(face.centroid[1]);
      const dia = typeof face.radius === 'number' && Number.isFinite(face.radius) ? r2(face.radius * 2) : undefined;
      return {
        x: cx,
        y: cy,
        z: seatZ,
        ...(dia ? { diameter: dia } : {}),
        label: dia ? `Ø${dia} cylindrical hole` : face.name,
      };
    }
  }
  return null;
}
