import { cross, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { HandleSpec, Values } from '@barocss/cad-model/app';
import {
  isFiniteVec3,
  normalizeVec3,
  orthonormalTangentAxes,
  parseOptionalNumber,
  type GizmoActiveInput,
  type RotationalArcGizmoSpec,
} from './shared';

/**
 * Computes the 2nd 3D linear drag handle (`distance2`) for `chamfer` in `two-distance` mode,
 * oriented along the adjacent face direction perpendicular to both the primary handle and edge tangent.
 */
export function resolveChamferSecondaryHandleSpec(
  primaryHandle: { readonly at: Vec3; readonly dir: Vec3 } | null | undefined,
  edgeDir: Vec3 | null | undefined,
  values: Values,
): HandleSpec | null {
  if ((values.profile !== 'two-distance' && values.profile !== 'two-distances') || !primaryHandle || !isFiniteVec3(primaryHandle.at)) return null;
  const dir = normalizeVec3(primaryHandle.dir);
  if (!dir) return null;
  const eDir = normalizeVec3(edgeDir);
  const adjDir = (eDir ? normalizeVec3(cross(dir, eDir)) : null) ?? orthonormalTangentAxes(dir)[0];
  return {
    key: 'distance2',
    at: primaryHandle.at,
    dir: adjDir,
    min: 0.1,
    step: 0.25,
  };
}

/**
 * Computes the 3D rotational angle arc gizmo (`angle` in `[5°, 85°]`) for `chamfer` in `distance-angle` mode.
 */
export function resolveChamferAngleGizmoSpec(
  primaryHandle: { readonly at: Vec3; readonly dir: Vec3 } | null | undefined,
  edgeDir: Vec3 | null | undefined,
  values: Values,
): RotationalArcGizmoSpec | null {
  if (values.profile !== 'distance-angle' || !primaryHandle || !isFiniteVec3(primaryHandle.at)) return null;
  const angle = Number(values.angle);
  if (!Number.isFinite(angle)) return null;
  const dir = normalizeVec3(primaryHandle.dir);
  if (!dir) return null;
  const axis = normalizeVec3(edgeDir) ?? orthonormalTangentAxes(dir)[0];
  return {
    origin: primaryHandle.at,
    axis,
    radial: dir,
    value: angle,
    min: 5,
    max: 85,
  };
}

/**
 * Computes the second radius drag arrow (`endRadius`) at the opposite endpoint of the primary picked edge
 * when `fillet` is in variable-radius mode (`variable === true`, `fillet.radiusMode === 'varying'`, or `endRadius > 0`).
 */
export function resolveFilletEndRadiusHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
  primaryHandle?: { readonly at: Vec3; readonly dir: Vec3 } | null,
): HandleSpec | null {
  if (!active || (active.cmd.id !== 'fillet' && !active.fillet)) return null;
  const values = active.values;
  const endR = parseOptionalNumber(values.endRadius);
  const isVariable =
    values.variable === true
    || values.variable === 'true'
    || values.variable === 'yes'
    || values.radiusMode === 'variable'
    || values.radiusMode === 'varying'
    || active.fillet?.radiusMode === 'varying'
    || (endR !== null && endR > 0);
  if (!isVariable) return null;

  const pick = active.ctx?.selection?.edges?.[0];
  let edge = pick ? bodies[pick.body]?.mesh.edges[pick.edge] : undefined;
  if (!edge) {
    const facePick = active.ctx?.selection?.faces?.[0];
    const mesh = facePick ? bodies[facePick.body]?.mesh : undefined;
    edge = mesh?.edges.find(e => !e.boundary && (e.faces[0] === facePick!.face || e.faces[1] === facePick!.face));
  }
  if (!edge || !isFiniteVec3(edge.a) || !isFiniteVec3(edge.b)) return null;

  let endPt: Vec3 = [edge.b[0], edge.b[1], edge.b[2]];
  if (primaryHandle && isFiniteVec3(primaryHandle.at)) {
    const distA = Math.hypot(primaryHandle.at[0] - edge.a[0], primaryHandle.at[1] - edge.a[1], primaryHandle.at[2] - edge.a[2]);
    const distB = Math.hypot(primaryHandle.at[0] - edge.b[0], primaryHandle.at[1] - edge.b[1], primaryHandle.at[2] - edge.b[2]);
    if (distB < distA) {
      endPt = [edge.a[0], edge.a[1], edge.a[2]];
    }
  }

  const edgeDir = normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
  const dir = normalizeVec3(primaryHandle?.dir) ?? (edgeDir ? orthonormalTangentAxes(edgeDir)[0] : [0, 0, 1]);
  return {
    key: 'endRadius',
    at: endPt,
    dir,
    min: 0.1,
    step: 0.25,
  };
}

/**
 * Restores the second 3D radius drag handle (`r1`) on timeline re-edit of a variable-radius fillet
 * (`radii` with start & end stations) so both Start and End drag arrows appear (#1498).
 */
export function resolveHistoryFilletEndRadiusHandleSpec(
  radii: readonly { readonly at: readonly [number, number, number]; readonly radius: unknown; readonly atEnd?: boolean; readonly fraction?: number }[] | undefined,
  primaryHandle?: { readonly at: Vec3; readonly dir: Vec3 } | null,
): HandleSpec | null {
  if (!radii || radii.length < 2) return null;
  const startPt = radii[0]?.at;
  const lastPt = radii[radii.length - 1]?.at;
  if (!startPt || !lastPt || !isFiniteVec3(startPt) || !isFiniteVec3(lastPt)) return null;
  let endPt: Vec3 = [lastPt[0], lastPt[1], lastPt[2]];
  if (primaryHandle && isFiniteVec3(primaryHandle.at)) {
    const distStart = Math.hypot(
      primaryHandle.at[0] - startPt[0],
      primaryHandle.at[1] - startPt[1],
      primaryHandle.at[2] - startPt[2],
    );
    const distLast = Math.hypot(
      primaryHandle.at[0] - lastPt[0],
      primaryHandle.at[1] - lastPt[1],
      primaryHandle.at[2] - lastPt[2],
    );
    if (distLast < distStart) {
      endPt = [startPt[0], startPt[1], startPt[2]];
    }
  }
  const edgeDir = normalizeVec3([lastPt[0] - startPt[0], lastPt[1] - startPt[1], lastPt[2] - startPt[2]]);
  const dir = normalizeVec3(primaryHandle?.dir) ?? (edgeDir ? orthonormalTangentAxes(edgeDir)[0] : [0, 0, 1]);
  return {
    key: 'r1',
    at: endPt,
    dir,
    min: 0.1,
    step: 0.25,
  };
}

/**
 * Synchronizes the Fillet/Chamfer gizmo handle offset with the clamped preview radius when an
 * oversized value (e.g. 50 mm -> clamped 8 mm) is rejected, preventing the arrow and badge from
 * floating out in empty space past the clamped geometry (#1380).
 */
export function resolveClampedFilletHandleFrame(
  rawFrame: { readonly at: Vec3; readonly dir: Vec3 },
  rawValue: number,
  clampedLimit: number | null | undefined,
): { readonly at: Vec3; readonly dir: Vec3 } {
  if (!Number.isFinite(rawValue) || !clampedLimit || !Number.isFinite(clampedLimit) || clampedLimit <= 0) {
    return rawFrame;
  }
  if (rawValue <= clampedLimit + 1e-6) return rawFrame;
  const dir = normalizeVec3(rawFrame.dir);
  if (!dir || !isFiniteVec3(rawFrame.at)) return rawFrame;
  const excess = rawValue - clampedLimit;
  return {
    at: [
      rawFrame.at[0] - dir[0] * excess,
      rawFrame.at[1] - dir[1] * excess,
      rawFrame.at[2] - dir[2] * excess,
    ],
    dir: rawFrame.dir,
  };
}
