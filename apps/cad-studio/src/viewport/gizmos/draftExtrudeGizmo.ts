import { cross, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { HandleSpec, Values } from '@barocss/cad-model/app';
import {
  bodyBoundsCenter,
  isFiniteVec3,
  normalizeVec3,
  orthonormalTangentAxes,
  parseOptionalNumber,
  targetBodyOf,
  type DraftPullArrowSpec,
  type GizmoActiveInput,
  type RotationalArcGizmoSpec,
} from './shared';

export function parseDraftPullDirection(rawPull: unknown): Vec3 {
  if (rawPull === 'x') return [1, 0, 0];
  if (rawPull === '-x') return [-1, 0, 0];
  if (rawPull === 'y') return [0, 1, 0];
  if (rawPull === '-y') return [0, -1, 0];
  if (rawPull === '-z') return [0, 0, -1];
  if (typeof rawPull === 'string' && rawPull.includes(',')) {
    const parts = rawPull.split(',').map(Number);
    if (parts.length >= 3) {
      const n = normalizeVec3([parts[0], parts[1], parts[2]]);
      if (n) return n;
    }
  }
  return [0, 0, 1];
}

/**
 * Computes the 3D rotational draft/taper arc gizmo for `extrude` near the extruded top face edge.
 * Dragging adjusts `draft` in `[-45°, +45°]`.
 */
export function resolveExtrudeDraftGizmoSpec(
  primaryHandle: { readonly at: Vec3; readonly dir: Vec3 } | null | undefined,
  values: Values,
): RotationalArcGizmoSpec | null {
  if (!primaryHandle || !isFiniteVec3(primaryHandle.at)) return null;
  if (values.depth === 'to-face') return null;
  if (values.draft === undefined || values.draft === '') return null;
  const draft = Number(values.draft);
  if (!Number.isFinite(draft)) return null;
  const dir = normalizeVec3(primaryHandle.dir);
  if (!dir) return null;
  const [u] = orthonormalTangentAxes(dir);
  return {
    origin: primaryHandle.at,
    axis: u,
    radial: dir,
    value: draft,
    min: -44,
    max: 44,
  };
}

/**
 * Computes the live 3D pull-direction arrow vector and label (`+Z` / `-Z` / `+X` / `-X` / `+Y` / `-Y`)
 * for an active `draft` command so clicking `⇄` (or clicking the arrow in-canvas) flips the visual
 * arrow immediately in sync with the 3D draft preview (#1343).
 */
export function resolveDraftPullArrowSpec(values: Values): DraftPullArrowSpec {
  const direction = parseDraftPullDirection(values.pull);
  const raw = String(values.pull ?? 'z').trim();
  let label = '+Z';
  if (/^-?[xyz]$/i.test(raw)) {
    const upper = raw.toUpperCase();
    label = upper.startsWith('-') ? upper : `+${upper}`;
  } else {
    label = 'Pull';
  }
  return { direction, label };
}

/**
 * Synthesizes a side-face handle anchor for `DRAFT_EDIT` (history re-edit) when the saved command
 * does not emit a face handle, restoring the 3D draft tilt arc(s) and neutral arrow (#1330).
 */
export function resolveDraftEditFallbackHandle(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): { readonly at: Vec3; readonly dir: Vec3 } | null {
  if (!active) return null;
  const body = targetBodyOf(active, bodies) ?? bodies.find(b => b?.mesh?.bounds && isFiniteVec3(b.mesh.bounds.min) && isFiniteVec3(b.mesh.bounds.max));
  const bounds = body?.mesh?.bounds;
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const pullDir = parseDraftPullDirection(active.values.pull);
  const [tangentU] = orthonormalTangentAxes(pullDir);
  const cx = (bounds.min[0] + bounds.max[0]) / 2;
  const cy = (bounds.min[1] + bounds.max[1]) / 2;
  const cz = (bounds.min[2] + bounds.max[2]) / 2;
  const halfX = Math.max(0, (bounds.max[0] - bounds.min[0]) / 2);
  const halfY = Math.max(0, (bounds.max[1] - bounds.min[1]) / 2);
  const halfZ = Math.max(0, (bounds.max[2] - bounds.min[2]) / 2);
  const sideOffset = Math.abs(tangentU[0]) * halfX + Math.abs(tangentU[1]) * halfY + Math.abs(tangentU[2]) * halfZ;
  return {
    at: [
      cx + tangentU[0] * sideOffset,
      cy + tangentU[1] * sideOffset,
      cz + tangentU[2] * sideOffset,
    ],
    dir: tangentU,
  };
}

/**
 * Computes the true 3D rotational tilt arc gizmo for `draft` about the face hinge axis
 * (`normalize(cross(faceNormal, pullDir))`), adjusting `deg` in `[-44°, +44°]` (matching
 * `planar-group-draft.ts` where `+deg` tilts `+pullDir` inward toward `-faceNormal`).
 */
export function resolveDraftTiltGizmoSpec(
  faceHandle: { readonly at: Vec3; readonly dir: Vec3 } | null | undefined,
  values: Values,
): RotationalArcGizmoSpec | null {
  if (!faceHandle || !isFiniteVec3(faceHandle.at)) return null;
  const deg = Number(values.deg);
  if (!Number.isFinite(deg)) return null;
  const faceNormal = normalizeVec3(faceHandle.dir);
  if (!faceNormal) return null;
  const pullDir = parseDraftPullDirection(values.pull);
  const hingeAxis = normalizeVec3(cross(faceNormal, pullDir)) ?? orthonormalTangentAxes(faceNormal)[0];
  return {
    origin: faceHandle.at,
    axis: hingeAxis,
    radial: faceNormal,
    value: deg,
    min: -44,
    max: 44,
  };
}

/**
 * Fallback 3D drag arrow for `offset-face` so the orange normal distance handle stays visible
 * in the viewport whenever the Offset Face property panel is open (#1358).
 */
export function resolveOffsetFaceHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec | null {
  if (!active || active.cmd.id !== 'offset-face') return null;
  if (active.values.offsetMode === 'to-plane') return null;
  const facePick = active.ctx?.selection?.faces?.[0];
  const pickedFace = facePick ? bodies[facePick.body]?.mesh.faces[facePick.face] : undefined;
  if (!pickedFace || !isFiniteVec3(pickedFace.centroid)) return null;
  const dir = normalizeVec3(pickedFace.normal) ?? [0, 0, 1];
  return {
    key: 'd',
    at: [pickedFace.centroid[0], pickedFace.centroid[1], pickedFace.centroid[2]],
    dir,
    min: -10000,
    max: 10000,
    step: 0.5,
  };
}

/**
 * Computes the secondary wall-thickness drag arrow perpendicular to the extrusion direction for `thin-extrude`.
 */
export function resolveThinExtrudeThicknessHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
  primaryHandle?: { readonly at: Vec3; readonly dir: Vec3 } | null,
): HandleSpec | null {
  if (!active || active.cmd.id !== 'thin-extrude') return null;
  const values = active.values;
  const key = values.wallThickness !== undefined
    ? 'wallThickness'
    : values.thickness !== undefined
      ? 'thickness'
      : 'wallThickness';
  const thickness = Math.max(0.05, parseOptionalNumber(values[key]) ?? 2);
  const extrudeDir = normalizeVec3(primaryHandle?.dir) ?? [0, 0, 1];
  const [tangent] = orthonormalTangentAxes(extrudeDir);
  const inward = values.wallSide === 'inside' || values.wallSide === 'in';
  const radialDir: Vec3 = inward ? [-tangent[0], -tangent[1], -tangent[2]] : tangent;

  if (primaryHandle && isFiniteVec3(primaryHandle.at)) {
    return {
      key,
      at: [
        primaryHandle.at[0] + radialDir[0] * thickness,
        primaryHandle.at[1] + radialDir[1] * thickness,
        primaryHandle.at[2] + radialDir[2] * thickness,
      ],
      dir: radialDir,
      min: 0.05,
      max: 100,
      step: 0.25,
    };
  }

  const body = targetBodyOf(active, bodies);
  const bounds = body?.mesh?.bounds;
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const cx = (bounds.min[0] + bounds.max[0]) / 2;
  const cy = (bounds.min[1] + bounds.max[1]) / 2;
  const halfX = (bounds.max[0] - bounds.min[0]) / 2;
  const halfY = (bounds.max[1] - bounds.min[1]) / 2;
  const edgeOffset = Math.hypot(halfX * radialDir[0], halfY * radialDir[1]) || thickness;
  return {
    key,
    at: [
      cx + radialDir[0] * edgeOffset,
      cy + radialDir[1] * edgeOffset,
      bounds.max[2],
    ],
    dir: radialDir,
    min: 0.05,
    max: 100,
    step: 0.25,
  };
}

/**
 * Computes the perpendicular width/thickness drag arrow at the midpoint of a `rib` feature.
 */
export function resolveRibWidthHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
  existingHandles?: readonly HandleSpec[],
): HandleSpec | null {
  if (!active || active.cmd.id !== 'rib') return null;
  const values = active.values;
  const key = values.width !== undefined
    ? 'width'
    : values.thickness !== undefined
      ? 'thickness'
      : 'width';
  const rawWidth = Math.max(0.1, parseOptionalNumber(values[key]) ?? 2);
  const body = targetBodyOf(active, bodies);
  const bodyBounds = body?.mesh?.bounds;
  const maxVisualWidth = bodyBounds ? Math.max(0.5, bodyBounds.max[1] - bodyBounds.min[1]) : Infinity;
  const width = Math.min(rawWidth, maxVisualWidth);
  const maxVisualHeight = bodyBounds
    ? Math.max(1, bodyBounds.max[0] - bodyBounds.min[0], bodyBounds.max[1] - bodyBounds.min[1], bodyBounds.max[2] - bodyBounds.min[2])
    : Infinity;
  const rawHeight = Math.max(0.1, parseOptionalNumber(values.height) ?? 5);
  const height = Math.min(rawHeight, maxVisualHeight);

  const centerHandle = existingHandles?.find(h => h.key === 'x');
  const lengthHandle = existingHandles?.find(h => h.key === 'length');
  const heightHandle = existingHandles?.find(h => h.key === 'height');
  if (centerHandle && isFiniteVec3(centerHandle.at)) {
    const lenDir = normalizeVec3(lengthHandle?.dir) ?? [1, 0, 0];
    const hDir = normalizeVec3(heightHandle?.dir) ?? [0, 0, 1];
    const widthDir = normalizeVec3(cross(hDir, lenDir)) ?? orthonormalTangentAxes(lenDir)[0];
    return {
      key,
      at: [
        centerHandle.at[0] + widthDir[0] * (width / 2) + hDir[0] * (height / 2),
        centerHandle.at[1] + widthDir[1] * (width / 2) + hDir[1] * (height / 2),
        centerHandle.at[2] + widthDir[2] * (width / 2) + hDir[2] * (height / 2),
      ],
      dir: widthDir,
      min: 0.1,
      step: 0.25,
      scale: 2,
    };
  }

  const bounds = body?.mesh?.bounds;
  const center = bodyBoundsCenter(body);
  const rx = parseOptionalNumber(values.x) ?? center[0];
  const ry = parseOptionalNumber(values.y) ?? center[1];
  const rz = bounds && isFiniteVec3(bounds.max) ? bounds.max[2] : center[2];
  return {
    key,
    at: [rx, ry + width / 2, rz + height / 2],
    dir: [0, 1, 0],
    min: 0.1,
    step: 0.25,
    scale: 2,
  };
}
