import { avoidHoleTangentWallOnDrag, avoidPlanarCutCylinderTangencyOnDrag } from './holeDragTangentGuard';
import { PATTERN_MAX_SAFE_COUNT, resolveDraftMaxSafeDeg, resolveExtrudeMaxSafeDraftDeg, resolveProactiveFieldMax } from '../app/gizmoSafeLimits';
import { collectEdgeSegments3D } from '../app/filletTangentAndBottleneck';
import { resolveCurvePatternGuideSpec, type CurvePatternGuideSpec } from './curvePatternGuide';
import { resolveSketchNodePlane } from '../app/splitToolPicker';
import { toWorld } from '@barocss/cad-model/sketch';
import { ownedHistoryFilletHandle, historyFilletCanPatch, type HistoryFilletReceipt } from '../state/historyFilletRadiusReceipt';
import { commandFieldLabel } from '../app/commandFieldLabel';
import { computeScaleGizmoDrag } from './scaleGizmoTransform';
import { captureScalarDraft as captureCommandScalarDraft } from './filletScalarDraft';
import { useMemo, useRef, type Dispatch, type SetStateAction, type RefObject } from 'react';
import { dimNumber, fmt, type ModelNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { cross, type Vec3 } from '@barocss/cad-model/engine';
import { patchValues, refOf, selectedBodies, type Command, type Ctx, type HandleSpec, type Selection, type Values } from '@barocss/cad-model/app';
import { editCommand, featureOfPick, DRAFT_EDIT, OFFSET_FACE_EDIT } from '@barocss/cad-model/app';
import { moveBodyIndex, moveVertexPair } from '@barocss/cad-model/app/moveCommand';
import { rotateBodyIndex } from '@barocss/cad-model/app/rotateCommand';
import type { Active } from '../app/commandState';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { translateHudFieldLabel } from '../i18n/fieldsRibbonI18n';
import { HUD_FIELD_LABEL_I18N } from '../ui/hudLabelMaps';
import type { FeatureHandle, MirrorGizmoPlane, ScalarHandleDraft, SplitGizmoAxis, TransformGizmo } from './gizmo';
import type { ContactStopController } from './useContactStopController';
import { alignMove, previewMatrix } from '@barocss/cad-model/assembly';
type BodyDrag = { matrix: Float64Array; settling: boolean } | null;
interface CommandGizmoOptions {
  model: { doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[]; selection: Selection; marker: number | null; editNode: number | null };
  command: { active: Active | null; readActive?():Active|null; ctx: Ctx; setActive: Dispatch<SetStateAction<Active | null>>; handleDrag: RefObject<{ key: string; lastOk: number; hasOk?: boolean; wall: number; bad: number | null; want: number; step: number; dragging: boolean } | null>; previewFor: RefObject<string | null> };
  context: { sketch: object | null; rendering: boolean; drawing: boolean; measure: readonly unknown[] | null; assemblyDraft: object | null; instanceCount: number; snapStep: number; idleEditDisabled?: boolean };
  historyFillet?: { receipt?: HistoryFilletReceipt; eligible: boolean; pending?: Exclude<FeatureHandle['historyFilletProofPending'], true> };
  splitSource?: { evidence: Ctx['splitSourceBounds']; canStart(evidence: Ctx['splitSourceBounds']): boolean };
  drag: { bodyDrag: BodyDrag; setBodyDrag: Dispatch<SetStateAction<BodyDrag>> };
  contactStop?: ContactStopController;
  retireScalarDraft(): void;
}
/** Command gizmos and dimension handles share the original drag refs and central command store. */
/** Snap a 3D handle drag delta to its step and strip IEEE-754 float drift (e.g. 48 * 0.2 -> 9.6). */
export function snapHandleValue(
  start: number,
  mm: number,
  step: number,
  scale = 1,
  min = -Infinity,
  max = Infinity,
): number {
  const raw = Math.round((start + mm * scale) / step) * step;
  const clamped = Math.min(max, Math.max(min, raw));
  return Math.round(clamped * 1e6) / 1e6 || 0;
}

const ALL_GIZMO_AXES: (0 | 1 | 2)[] = [0, 1, 2];
const EMPTY_HANDLES: FeatureHandle[] = [];
const EMPTY_FIELDS: readonly never[] = [];
const EMPTY_VALUES: Values = {};

/** Suppresses floating handle readouts when a field is blank/empty or holds an uncommitted expression draft (#720). */
export function isHandleValueSuppressed(rawValue: unknown, hasExprDraft: boolean): boolean {
  if (hasExprDraft) return true;
  if (rawValue === '' || rawValue === null || rawValue === undefined) return true;
  if (typeof rawValue === 'string' && rawValue.trim() === '') return true;
  return !Number.isFinite(Number(rawValue));
}

function isFiniteVec3(v: readonly number[] | null | undefined): v is readonly [number, number, number] {
  return Boolean(v && v.length >= 3 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]));
}

/**
 * Computes the world-space move gizmo origin anchored to the selected body's bounding-box center
 * (or explicit vertex anchor), guarding against non-finite offsets or bounds collapsing to `[0, 0, 0]`.
 */
export function resolveBodyGizmoOrigin(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  offset: readonly [number, number, number],
  vertexAnchor?: readonly [number, number, number] | null,
): Vec3 {
  const dx = Number.isFinite(offset[0]) ? offset[0] : 0;
  const dy = Number.isFinite(offset[1]) ? offset[1] : 0;
  const dz = Number.isFinite(offset[2]) ? offset[2] : 0;
  if (isFiniteVec3(vertexAnchor)) {
    return [vertexAnchor[0] + dx, vertexAnchor[1] + dy, vertexAnchor[2] + dz];
  }
  if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
    return [
      (bounds.min[0] + bounds.max[0]) / 2 + dx,
      (bounds.min[1] + bounds.max[1]) / 2 + dy,
      (bounds.min[2] + bounds.max[2]) / 2 + dz,
    ];
  }
  return [dx, dy, dz];
}

/**
 * Resolves a rotate/scale pivot origin, falling back to the selected body's bounding-box center
 * whenever raw pivot fields are missing or non-finite.
 */
export function resolveBodyPivotOrigin(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  rawPivot: readonly [unknown, unknown, unknown],
): Vec3 {
  const px = Number(rawPivot[0]);
  const py = Number(rawPivot[1]);
  const pz = Number(rawPivot[2]);
  if (Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)) {
    return [px, py, pz];
  }
  return resolveBodyGizmoOrigin(bounds, [0, 0, 0]);
}

export const SPLIT_GIZMO_SOFT_MARGIN_MM = 0.25;

/**
 * Soft-clamps a dragged Split plane offset inside `[minProj + margin, maxProj - margin]`
 * so mouse-dragging never triggers empty-split boundary errors.
 */
export function clampSplitPlaneOffset(
  rawAt: number,
  minProj: number,
  maxProj: number,
  margin = SPLIT_GIZMO_SOFT_MARGIN_MM,
): number {
  const lo = minProj + margin;
  const hi = maxProj - margin;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return Math.round((Number.isFinite(rawAt) ? rawAt : 0) * 100) / 100 || 0;
  }
  if (lo >= hi) {
    return Math.round(((minProj + maxProj) / 2) * 100) / 100 || 0;
  }
  const safeRaw = Number.isFinite(rawAt) ? rawAt : (minProj + maxProj) / 2;
  const clamped = Math.min(hi, Math.max(lo, safeRaw));
  return Math.round(clamped * 100) / 100 || 0;
}

export interface SplitPlaneGizmoSpec {
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly axisIndex: 0 | 1 | 2 | null;
  readonly minProj: number;
  readonly maxProj: number;
  readonly at: number;
}

/**
 * Computes the 3D normal-axis drag arrow gizmo geometry for the `split` command,
 * positioned at the split plane center on the target body and oriented along `X`/`Y`/`Z` or custom normal.
 */
export function resolveSplitPlaneGizmoSpec(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  values: Values,
): SplitPlaneGizmoSpec | null {
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const { min, max } = bounds;
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const cz = (min[2] + max[2]) / 2;
  if (values.axis === 'n') {
    const nx = Number(values.nx);
    const ny = Number(values.ny);
    const nz = Number(values.nz);
    const len = Math.hypot(nx, ny, nz);
    if (!Number.isFinite(len) || len <= 1e-6) return null;
    const normal: Vec3 = [nx / len, ny / len, nz / len];
    let minProj = Infinity;
    let maxProj = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const p = x * normal[0] + y * normal[1] + z * normal[2];
          if (p < minProj) minProj = p;
          if (p > maxProj) maxProj = p;
        }
      }
    }
    const centerProj = cx * normal[0] + cy * normal[1] + cz * normal[2];
    const rawAt = Number(values.at);
    const at = Number.isFinite(rawAt) ? rawAt : centerProj;
    const shift = at - centerProj;
    return {
      origin: [cx + normal[0] * shift, cy + normal[1] * shift, cz + normal[2] * shift],
      normal,
      axisIndex: null,
      minProj,
      maxProj,
      at,
    };
  }
  const axisIndex: 0 | 1 | 2 = values.axis === 'y' ? 1 : values.axis === 'z' ? 2 : 0;
  const normal: Vec3 = [0, 0, 0];
  normal[axisIndex] = 1;
  const minProj = min[axisIndex];
  const maxProj = max[axisIndex];
  const rawAt = Number(values.at);
  const at = Number.isFinite(rawAt) ? rawAt : (minProj + maxProj) / 2;
  const origin: Vec3 = [cx, cy, cz];
  origin[axisIndex] = at;
  return { origin, normal, axisIndex, minProj, maxProj, at };
}

/**
 * Computes two orthonormal tangent axes `(u, v)` perpendicular to `normal` (`u × v = normal`).
 */
export function splitPlaneTangentAxes(normal: Vec3): readonly [Vec3, Vec3] {
  const len = Math.hypot(normal[0], normal[1], normal[2]);
  const n: Vec3 = Number.isFinite(len) && len > 1e-9 ? [normal[0] / len, normal[1] / len, normal[2] / len] : [1, 0, 0];
  const ref: Vec3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const rawU = cross(ref, n);
  const uLen = Math.hypot(rawU[0], rawU[1], rawU[2]) || 1;
  const u: Vec3 = [rawU[0] / uLen, rawU[1] / uLen, rawU[2] / uLen];
  const rawV = cross(n, u);
  const vLen = Math.hypot(rawV[0], rawV[1], rawV[2]) || 1;
  const v: Vec3 = [rawV[0] / vLen, rawV[1] / vLen, rawV[2] / vLen];
  return [u, v] as const;
}

export interface RotatedSplitPlane {
  readonly normal: Vec3;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly at: number;
  readonly minProj: number;
  readonly maxProj: number;
}

/**
 * Rotates a Split plane normal by `angleDeg` around `axis` (exact Rodrigues formula),
 * normalizes to unit length, preserves the plane through `pivot` (`dot(pivot, nextNormal)`),
 * and soft-clamps `at` inside `bodyBounds` when provided.
 */
export function rotateSplitPlaneNormal(
  normal: Vec3,
  axis: Vec3,
  angleDeg: number,
  pivot: Vec3,
  bodyBounds?: { readonly min: readonly number[]; readonly max: readonly number[] } | null,
): RotatedSplitPlane {
  const nLen = Math.hypot(normal[0], normal[1], normal[2]);
  const kLen = Math.hypot(axis[0], axis[1], axis[2]);
  const n0: Vec3 = Number.isFinite(nLen) && nLen > 1e-9 ? [normal[0] / nLen, normal[1] / nLen, normal[2] / nLen] : [1, 0, 0];
  const k: Vec3 = Number.isFinite(kLen) && kLen > 1e-9 ? [axis[0] / kLen, axis[1] / kLen, axis[2] / kLen] : [0, 0, 1];
  const rad = (Number.isFinite(angleDeg) ? angleDeg : 0) * Math.PI / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const d = n0[0] * k[0] + n0[1] * k[1] + n0[2] * k[2];
  const rx = n0[0] * c + (k[1] * n0[2] - k[2] * n0[1]) * s + k[0] * d * (1 - c);
  const ry = n0[1] * c + (k[2] * n0[0] - k[0] * n0[2]) * s + k[1] * d * (1 - c);
  const rz = n0[2] * c + (k[0] * n0[1] - k[1] * n0[0]) * s + k[2] * d * (1 - c);
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const unitNormal: Vec3 = [rx / rLen, ry / rLen, rz / rLen];
  const round4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;

  let minProj = -Infinity;
  let maxProj = Infinity;
  if (bodyBounds && isFiniteVec3(bodyBounds.min) && isFiniteVec3(bodyBounds.max)) {
    const { min, max } = bodyBounds;
    minProj = Infinity;
    maxProj = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const p = x * unitNormal[0] + y * unitNormal[1] + z * unitNormal[2];
          if (p < minProj) minProj = p;
          if (p > maxProj) maxProj = p;
        }
      }
    }
  }
  const rawAt = pivot[0] * unitNormal[0] + pivot[1] * unitNormal[1] + pivot[2] * unitNormal[2];
  const at = Number.isFinite(minProj) && Number.isFinite(maxProj)
    ? clampSplitPlaneOffset(rawAt, minProj, maxProj)
    : Math.round(rawAt * 100) / 100 || 0;

  return {
    normal: unitNormal,
    nx: round4(unitNormal[0]),
    ny: round4(unitNormal[1]),
    nz: round4(unitNormal[2]),
    at,
    minProj,
    maxProj,
  };
}

/**
 * Computes a clean Split command values patch when switching between `X`, `Y`, `Z`, and `Any` (`n`).
 * Initializes `(nx, ny, nz)` from the previous normal when switching to `'n'`, and centers `at`
 * cleanly inside the target body bounds so the split plane immediately lands inside the solid.
 */
export function switchSplitPlaneAxis(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  prevValues: Values,
  nextAxis: SplitGizmoAxis,
): Values {
  const prevNormal: Vec3 = (() => {
    if (prevValues.axis === 'n') {
      const nx = Number(prevValues.nx);
      const ny = Number(prevValues.ny);
      const nz = Number(prevValues.nz);
      const len = Math.hypot(nx, ny, nz);
      if (Number.isFinite(len) && len > 1e-6) {
        return [nx / len, ny / len, nz / len];
      }
      return [1, 0, 0];
    }
    if (prevValues.axis === 'y') return [0, 1, 0];
    if (prevValues.axis === 'z') return [0, 0, 1];
    return [1, 0, 0];
  })();

  const round4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;
  let normal: Vec3;
  const patch: Values = { axis: nextAxis };
  if (nextAxis === 'n') {
    normal = prevNormal;
    patch.nx = round4(normal[0]);
    patch.ny = round4(normal[1]);
    patch.nz = round4(normal[2]);
  } else {
    const k = nextAxis === 'y' ? 1 : nextAxis === 'z' ? 2 : 0;
    normal = [0, 0, 0];
    normal[k] = 1;
  }

  if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
    const { min, max } = bounds;
    const cx = (min[0] + max[0]) / 2;
    const cy = (min[1] + max[1]) / 2;
    const cz = (min[2] + max[2]) / 2;
    let minProj = Infinity;
    let maxProj = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const p = x * normal[0] + y * normal[1] + z * normal[2];
          if (p < minProj) minProj = p;
          if (p > maxProj) maxProj = p;
        }
      }
    }
    const centerProj = cx * normal[0] + cy * normal[1] + cz * normal[2];
    patch.at = clampSplitPlaneOffset(centerProj, minProj, maxProj);
  }
  return patch;
}

export function clampGizmoAngle(raw: number, min: number, max: number, step = 1): number {
  const safe = Number.isFinite(raw) ? raw : 0;
  const snapped = Math.round(safe / step) * step;
  const clamped = Math.min(max, Math.max(min, snapped));
  return Math.round(clamped * 1e4) / 1e4 || 0;
}

function normalizeVec3(v: Vec3 | null | undefined): Vec3 | null {
  if (!v || !isFiniteVec3(v)) return null;
  const m = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(m) || m <= 1e-9) return null;
  return [v[0] / m, v[1] / m, v[2] / m];
}

export interface RotationalArcGizmoSpec {
  readonly origin: Vec3;
  readonly axis: Vec3;
  readonly radial: Vec3;
  readonly value: number;
  readonly min: number;
  readonly max: number;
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
  const [u] = splitPlaneTangentAxes(dir);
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
  const adjDir = (eDir ? normalizeVec3(cross(dir, eDir)) : null) ?? splitPlaneTangentAxes(dir)[0];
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
  const axis = normalizeVec3(edgeDir) ?? splitPlaneTangentAxes(dir)[0];
  return {
    origin: primaryHandle.at,
    axis,
    radial: dir,
    value: angle,
    min: 5,
    max: 85,
  };
}

function parseDraftPullDirection(rawPull: unknown): Vec3 {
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

export interface DraftPullArrowSpec {
  readonly direction: Vec3;
  readonly label: string;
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
 * Anchors the primary Fillet/Chamfer gizmo handle directly at the true 3D midpoint of the active
 * selected edge (using polyline arc-length midpoint from `collectEdgeSegments3D`, falling back to
 * `(edge.a + edge.b) / 2`) so the gizmo arrow and inline value badge never drift into empty space
 * on back edges or oversized radii (#1344).
 */
export function resolveSelectedEdgeAnchorFrame(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
  rawFrame: { readonly at: Vec3; readonly dir: Vec3 },
): { readonly at: Vec3; readonly dir: Vec3 } {
  if (!active || (active.cmd.id !== 'fillet' && active.cmd.id !== 'chamfer')) return rawFrame;
  const edges = active.ctx?.selection?.edges;
  if (!edges || edges.length === 0) return rawFrame;
  const pick = edges[edges.length - 1]!;
  const mesh = bodies[pick.body]?.mesh;
  const edge = mesh?.edges[pick.edge];
  if (!mesh || !edge) return rawFrame;

  let mid: Vec3 | null = null;
  const segs = collectEdgeSegments3D(mesh, pick.edge);
  if (segs.length > 0) {
    let totalLen = 0;
    const lengths: number[] = [];
    for (const [a, b] of segs) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      lengths.push(len);
      totalLen += len;
    }
    if (totalLen > 1e-9) {
      let acc = 0;
      const half = totalLen * 0.5;
      for (let i = 0; i < segs.length; i++) {
        const len = lengths[i]!;
        if (acc + len >= half || i === segs.length - 1) {
          const t = len > 1e-9 ? Math.max(0, Math.min(1, (half - acc) / len)) : 0.5;
          const [a, b] = segs[i]!;
          mid = [
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t,
          ];
          break;
        }
        acc += len;
      }
    }
  }
  if (!mid && edge.a && edge.b) {
    const candidate: Vec3 = [
      (edge.a[0] + edge.b[0]) * 0.5,
      (edge.a[1] + edge.b[1]) * 0.5,
      (edge.a[2] + edge.b[2]) * 0.5,
    ];
    if (isFiniteVec3(candidate)) mid = candidate;
  }
  if (!mid || !isFiniteVec3(mid)) return rawFrame;

  let dir: Vec3 = rawFrame.dir;
  const normals = edge.faces
    .map(fi => mesh.faces[fi]?.normal)
    .filter((n): n is Vec3 => Boolean(n && isFiniteVec3(n)));
  if (normals.length === 2) {
    const bisector = normalizeVec3([
      normals[0]![0] + normals[1]![0],
      normals[0]![1] + normals[1]![1],
      normals[0]![2] + normals[1]![2],
    ]);
    if (bisector) dir = bisector;
  }
  return { at: mid, dir };
}

/**
 * Translates a 3D handle field label (`Radius`, `Distance`, `Wall`, etc.) using the shared
 * HUD i18n dictionary so creation and history re-edit dim-chips stay localized identically (#1314).
 */
export function localizeHandleLabel(rawLabel: string, locale: StudioLocale = loadStudioLocale()): string {
  const key = HUD_FIELD_LABEL_I18N[rawLabel];
  return key ? studioT(locale, key) : translateHudFieldLabel(locale, rawLabel);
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
  const [tangentU] = splitPlaneTangentAxes(pullDir);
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
  const hingeAxis = normalizeVec3(cross(faceNormal, pullDir)) ?? splitPlaneTangentAxes(faceNormal)[0];
  return {
    origin: faceHandle.at,
    axis: hingeAxis,
    radial: faceNormal,
    value: deg,
    min: -44,
    max: 44,
  };
}

function firstSelectedEdgeDirection(selection: Selection, bodies: readonly BodyResult[]): Vec3 | null {
  const pick = selection.edges[0];
  if (pick) {
    const edge = bodies[pick.body]?.mesh.edges[pick.edge];
    if (edge?.a && edge?.b) {
      return normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
    }
  }
  const facePick = selection.faces[0];
  if (facePick) {
    const mesh = bodies[facePick.body]?.mesh;
    const edge = mesh?.edges.find(e => !e.boundary && (e.faces[0] === facePick.face || e.faces[1] === facePick.face) && e.a && e.b);
    if (edge?.a && edge?.b) {
      return normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
    }
  }
  return null;
}

type GizmoActiveInput = {
  readonly cmd: { readonly id: string };
  readonly ctx?: { readonly selection?: Selection; readonly doc?: StudioDoc };
  readonly values: Readonly<Record<string, unknown>>;
  readonly fillet?: { readonly radiusMode?: string };
} | null | undefined;

function parseOptionalVec3(raw: unknown): Vec3 | null {
  if (Array.isArray(raw) && raw.length >= 3) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    const z = Number(raw[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) return [x, y, z];
    return null;
  }
  if (typeof raw === 'string' && raw.includes(',')) {
    const parts = raw.split(',').map(s => Number(s.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      return [parts[0], parts[1], parts[2]];
    }
  }
  return null;
}

function parseOptionalNumber(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function targetBodyOf(active: GizmoActiveInput, bodies: readonly BodyResult[]): BodyResult | null {
  const sel = active?.ctx?.selection;
  if (sel) {
    const picked = selectedBodies(sel);
    if (picked.length > 0 && bodies[picked[0]]?.mesh) return bodies[picked[0]];
    const faceBody = sel.faces[0]?.body;
    if (faceBody !== undefined && bodies[faceBody]?.mesh) return bodies[faceBody];
    const edgeBody = sel.edges[0]?.body;
    if (edgeBody !== undefined && bodies[edgeBody]?.mesh) return bodies[edgeBody];
  }
  return bodies[0]?.mesh ? bodies[0] : null;
}

function bodyBoundsCenter(body: BodyResult | null | undefined): Vec3 {
  const bounds = body?.mesh?.bounds;
  if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
    return [
      (bounds.min[0] + bounds.max[0]) / 2,
      (bounds.min[1] + bounds.max[1]) / 2,
      (bounds.min[2] + bounds.max[2]) / 2,
    ];
  }
  return [0, 0, 0];
}

/**
 * Computes the 3D rotational span ring gizmo for `circular-pattern` and `circular-feature-pattern`,
 * supporting world `x`, `y`, `z`, and arbitrary custom `axisVector` / `axisDir` axes around `(pivotX/px, pivotY/py, pivotZ/pz)`.
 */
export function resolveCircularPatternRingSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): (RotationalArcGizmoSpec & { readonly orbitRadius: number; readonly count: number }) | null {
  if (!active || (active.cmd.id !== 'circular-pattern' && active.cmd.id !== 'circular-feature-pattern')) return null;
  const values = active.values;
  const customVec =
    parseOptionalVec3(values.axisVector)
    ?? (values.axis === 'picked' || values.axis === 'custom' ? parseOptionalVec3(values.axisDir) : null);
  const axis: Vec3 | null = customVec
    ? normalizeVec3(customVec)
    : values.axis === 'x'
      ? [1, 0, 0]
      : values.axis === 'y'
        ? [0, 1, 0]
        : [0, 0, 1];
  if (!axis) return null;

  const body = targetBodyOf(active, bodies);
  const center = bodyBoundsCenter(body);
  const customOrigin = values.axis === 'picked' || values.axis === 'custom' ? parseOptionalVec3(values.axisOrigin) : null;
  const origin: Vec3 = customOrigin ?? [
    parseOptionalNumber(values.pivotX) ?? parseOptionalNumber(values.px) ?? center[0],
    parseOptionalNumber(values.pivotY) ?? parseOptionalNumber(values.py) ?? center[1],
    parseOptionalNumber(values.pivotZ) ?? parseOptionalNumber(values.pz) ?? center[2],
  ];

  // Project body center relative to pivot onto the plane orthogonal to axis for a natural radial reference.
  const dx = center[0] - origin[0];
  const dy = center[1] - origin[1];
  const dz = center[2] - origin[2];
  const axial = dx * axis[0] + dy * axis[1] + dz * axis[2];
  const projected: Vec3 = [dx - axial * axis[0], dy - axial * axis[1], dz - axial * axis[2]];
  const orbitRadius = Math.hypot(projected[0], projected[1], projected[2]);
  const radial = normalizeVec3(projected) ?? splitPlaneTangentAxes(axis)[0];

  const rawCount = parseOptionalNumber(values.count);
  if (rawCount !== null && (!Number.isInteger(rawCount) || rawCount < 2 || rawCount > PATTERN_MAX_SAFE_COUNT)) {
    return null;
  }
  const rawSpan = parseOptionalNumber(values.span);
  const value = clampGizmoAngle(rawSpan ?? 360, 1, 360, 1);
  const count = Math.max(2, Math.min(PATTERN_MAX_SAFE_COUNT, Math.round(rawCount ?? 4)));
  return {
    origin,
    axis,
    radial,
    value,
    min: 1,
    max: 360,
    orbitRadius,
    count,
  };
}

/**
 * Computes the linear offset drag arrow perpendicular to the active `mirror` plane (`yz`, `xz`, `xy`, or custom plane).
 */
export function resolveMirrorOffsetHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec | null {
  if (!active || active.cmd.id !== 'mirror') return null;
  const values = active.values;
  const plane = String(values.plane ?? 'yz');
  const body = targetBodyOf(active, bodies);
  const center = bodyBoundsCenter(body);
  const key = values.offset !== undefined && values.offset !== '' ? 'offset' : 'at';
  const rawOffset = parseOptionalNumber(values[key]);

  if (plane === 'yz' || plane === 'xz' || plane === 'xy') {
    const axisIndex: 0 | 1 | 2 = plane === 'yz' ? 0 : plane === 'xz' ? 1 : 2;
    const dir: Vec3 = [0, 0, 0];
    dir[axisIndex] = 1;
    const anchor: Vec3 = [...center];
    if (rawOffset !== null) {
      anchor[axisIndex] = rawOffset;
    } else if (body?.mesh?.bounds && isFiniteVec3(body.mesh.bounds.max)) {
      anchor[axisIndex] = body.mesh.bounds.max[axisIndex];
    }
    return { key, at: anchor, dir, step: 0.5 };
  }

  const customNormal = normalizeVec3(parseOptionalVec3(values.planeNormal));
  if (!customNormal) return null;
  const baseOrigin = parseOptionalVec3(values.planeOrigin) ?? center;
  const shift = rawOffset ?? 0;
  const anchor: Vec3 = [
    baseOrigin[0] + customNormal[0] * shift,
    baseOrigin[1] + customNormal[1] * shift,
    baseOrigin[2] + customNormal[2] * shift,
  ];
  return { key, at: anchor, dir: customNormal, step: 0.5 };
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
 * Interactive 3D viewport instance count handle for Linear and Circular Pattern commands (#1358).
 */
export function resolvePatternCountHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec | null {
  if (!active) return null;
  const id = active.cmd.id;
  const isLinear = id === 'linear-pattern' || id === 'linear-feature-pattern';
  const isCircular = id === 'circular-pattern' || id === 'circular-feature-pattern';
  if (!isLinear && !isCircular) return null;
  const body = targetBodyOf(active, bodies);
  const bounds = body?.mesh?.bounds;
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const center = bodyBoundsCenter(body);
  const spanX = Math.max(10, bounds.max[0] - bounds.min[0]);
  const spanY = Math.max(10, bounds.max[1] - bounds.min[1]);
  const spanZ = Math.max(10, bounds.max[2] - bounds.min[2]);
  if (isLinear) {
    const axisRaw = String(active.values.axis ?? 'x');
    const dir: Vec3 = axisRaw === 'y' ? [0, 1, 0] : axisRaw === 'z' ? [0, 0, 1] : [1, 0, 0];
    const spacing = parseOptionalNumber(active.values.step ?? active.values.spacing) ?? 20;
    const rawCount = parseOptionalNumber(active.values.count);
    const count = Math.max(2, Math.min(PATTERN_MAX_SAFE_COUNT, Math.round(rawCount ?? 3)));
    const tipDist = Number.isFinite(spacing) ? spacing * (count - 1) : spanX;
    const perp: Vec3 = axisRaw === 'z' ? [1, 0, 0] : [0, 0, 1];
    const perpOffset = (axisRaw === 'z' ? spanX : spanZ) * 0.55 + 8;
    return {
      key: 'count',
      at: [
        center[0] + dir[0] * tipDist + perp[0] * perpOffset,
        center[1] + dir[1] * tipDist + perp[1] * perpOffset,
        center[2] + dir[2] * tipDist + perp[2] * perpOffset,
      ],
      dir,
      scale: 0.1,
      min: 2,
      max: PATTERN_MAX_SAFE_COUNT,
      step: 1,
      unit: '',
    };
  }
  const axisRaw = String(active.values.axis ?? 'z');
  const dir: Vec3 = axisRaw === 'x' ? [1, 0, 0] : axisRaw === 'y' ? [0, 1, 0] : [0, 0, 1];
  const radius = Math.max(spanX, spanY, spanZ) * 0.6 + 8;
  return {
    key: 'count',
    at: [
      center[0] + dir[0] * radius,
      center[1] + dir[1] * radius,
      center[2] + dir[2] * radius,
    ],
    dir,
    scale: 0.1,
    min: 2,
    max: PATTERN_MAX_SAFE_COUNT,
    step: 1,
    unit: '',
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
  const [tangent] = splitPlaneTangentAxes(extrudeDir);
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
  const height = Math.max(0.1, parseOptionalNumber(values.height) ?? 5);

  const centerHandle = existingHandles?.find(h => h.key === 'x');
  const lengthHandle = existingHandles?.find(h => h.key === 'length');
  const heightHandle = existingHandles?.find(h => h.key === 'height');
  if (centerHandle && isFiniteVec3(centerHandle.at)) {
    const lenDir = normalizeVec3(lengthHandle?.dir) ?? [1, 0, 0];
    const hDir = normalizeVec3(heightHandle?.dir) ?? [0, 0, 1];
    const widthDir = normalizeVec3(cross(hDir, lenDir)) ?? splitPlaneTangentAxes(lenDir)[0];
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

function sketchCenter2D(node: SketchNode, params?: Readonly<Record<string, number>>): [number, number] {
  if (node.profile === 'rectangle') {
    const x0 = dimNumber(node.min[0], params);
    const y0 = dimNumber(node.min[1], params);
    const x1 = dimNumber(node.max[0], params);
    const y1 = dimNumber(node.max[1], params);
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  }
  if (node.profile === 'circle') {
    return [dimNumber(node.center[0], params), dimNumber(node.center[1], params)];
  }
  if (node.profile === 'polygon' && node.points.length > 0) {
    let sx = 0, sy = 0;
    for (const p of node.points) {
      sx += dimNumber(p[0], params);
      sy += dimNumber(p[1], params);
    }
    return [sx / node.points.length, sy / node.points.length];
  }
  if (node.profile === 'loop' && node.segments.length > 0) {
    let sx = 0, sy = 0;
    for (const seg of node.segments) {
      sx += dimNumber(seg.start[0], params);
      sy += dimNumber(seg.start[1], params);
    }
    return [sx / node.segments.length, sy / node.segments.length];
  }
  return [0, 0];
}

/**
 * Computes start & end tangent magnitude 3D drag handles for `loft` anchored at the first and last
 * selected sketch/face section centroids along their section normals (#1322).
 */
export function resolveLoftHandleSpecs(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec[] {
  if (!active || active.cmd.id !== 'loft') return [];
  const sel = active.ctx?.selection;
  const doc = active.ctx?.doc;
  const frames: { centroid: Vec3; normal: Vec3 }[] = [];

  for (const skIdx of sel?.sketches ?? []) {
    const node = doc?.nodes[skIdx];
    if (!node || node.kind !== 'sketch') continue;
    try {
      const plane = resolveSketchNodePlane(doc!, skIdx);
      const mid = sketchCenter2D(node, doc!.parameters);
      const centroid = toWorld(plane, mid) as Vec3;
      const normal = normalizeVec3(plane.normal) ?? [0, 0, 1];
      if (isFiniteVec3(centroid)) frames.push({ centroid, normal });
    } catch {
      // Skip unresolvable sketch plane
    }
  }
  for (const fp of sel?.faces ?? []) {
    const face = bodies[fp.body]?.mesh.faces[fp.face];
    if (face && isFiniteVec3(face.centroid)) {
      frames.push({ centroid: face.centroid, normal: normalizeVec3(face.normal) ?? [0, 0, 1] });
    }
  }
  if (frames.length < 2) return [];
  const start = frames[0]!;
  const end = frames[frames.length - 1]!;
  const spanVec: Vec3 = [end.centroid[0] - start.centroid[0], end.centroid[1] - start.centroid[1], end.centroid[2] - start.centroid[2]];
  const spanDir = normalizeVec3(spanVec) ?? start.normal;
  const startSign = (start.normal[0] * spanDir[0] + start.normal[1] * spanDir[1] + start.normal[2] * spanDir[2]) >= 0 ? 1 : -1;
  const endSign = (end.normal[0] * spanDir[0] + end.normal[1] * spanDir[1] + end.normal[2] * spanDir[2]) <= 0 ? 1 : -1;
  const startDir: Vec3 = [start.normal[0] * startSign, start.normal[1] * startSign, start.normal[2] * startSign];
  const endDir: Vec3 = [end.normal[0] * endSign, end.normal[1] * endSign, end.normal[2] * endSign];
  return [
    { key: 'startMagnitude', at: start.centroid, dir: startDir, min: 0, max: 5, step: 0.1, unit: '×', scale: 0.05 },
    { key: 'endMagnitude', at: end.centroid, dir: endDir, min: 0, max: 5, step: 0.1, unit: '×', scale: 0.05 },
  ];
}

export interface SweepCurveGizmoSpecs {
  readonly twistRing: RotationalArcGizmoSpec;
  readonly scaleHandle: HandleSpec;
}

/**
 * Computes end-of-path 3D `sweepTwist` rotational arc and `sweepScale` radial drag handle for `sweep-curve` (#1322, #1318).
 */
export function resolveSweepCurveGizmoSpecs(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): SweepCurveGizmoSpecs | null {
  if (!active || active.cmd.id !== 'sweep-curve') return null;
  const sel = active.ctx?.selection;
  const doc = active.ctx?.doc;
  let endOrigin: Vec3 | null = null;
  let endTangent: Vec3 | null = null;

  const edgePick = sel?.edges?.[0];
  if (edgePick) {
    const edge = bodies[edgePick.body]?.mesh.edges[edgePick.edge];
    if (edge && isFiniteVec3(edge.a) && isFiniteVec3(edge.b)) {
      endOrigin = [edge.b[0], edge.b[1], edge.b[2]];
      endTangent = normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
    }
  }
  if (!endOrigin && doc) {
    const skelIdx = doc.nodes.findIndex(n => n.kind === 'skeleton' && Array.isArray(n.points) && n.points.length >= 2);
    if (skelIdx >= 0) {
      const skel = doc.nodes[skelIdx];
      if (skel.kind === 'skeleton' && Array.isArray(skel.points) && skel.points.length >= 2) {
        const lastRaw = skel.points[skel.points.length - 1];
        const prevRaw = skel.points[skel.points.length - 2];
        const last: Vec3 = [dimNumber(lastRaw[0], doc.parameters), dimNumber(lastRaw[1], doc.parameters), dimNumber(lastRaw[2], doc.parameters)];
        const prev: Vec3 = [dimNumber(prevRaw[0], doc.parameters), dimNumber(prevRaw[1], doc.parameters), dimNumber(prevRaw[2], doc.parameters)];
        if (isFiniteVec3(last) && isFiniteVec3(prev)) {
          endOrigin = last;
          endTangent = normalizeVec3([last[0] - prev[0], last[1] - prev[1], last[2] - prev[2]]);
        }
      }
    }
  }
  if (!endOrigin && doc && (sel?.sketches?.length ?? 0) >= 1) {
    const lastSkIdx = sel!.sketches![sel!.sketches!.length - 1]!;
    const skNode = doc.nodes[lastSkIdx];
    if (skNode?.kind === 'sketch') {
      try {
        const plane = resolveSketchNodePlane(doc, lastSkIdx);
        const mid = sketchCenter2D(skNode, doc.parameters);
        endOrigin = toWorld(plane, mid) as Vec3;
        endTangent = normalizeVec3(plane.normal);
      } catch {
        // Fallback below
      }
    }
  }
  if (!endOrigin) {
    const body = targetBodyOf(active, bodies);
    const bounds = body?.mesh?.bounds;
    if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
      endOrigin = [bounds.max[0], (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2];
      endTangent = [1, 0, 0];
    } else {
      return null;
    }
  }
  const axis = endTangent ?? [1, 0, 0];
  const [radial] = splitPlaneTangentAxes(axis);
  const twistVal = clampGizmoAngle(parseOptionalNumber(active.values.sweepTwist) ?? 0, -180, 180, 1);
  return {
    twistRing: {
      origin: endOrigin,
      axis,
      radial,
      value: twistVal,
      min: -180,
      max: 180,
    },
    scaleHandle: {
      key: 'sweepScale',
      at: endOrigin,
      dir: radial,
      min: 0.1,
      max: 5,
      step: 0.05,
      unit: '×',
      scale: 0.05,
    },
  };
}

/**
 * Computes interactive 3D drag handles (`spacing`, `count`, `startOffset`) along the active
 * `curve-body-pattern` guide curve (#1322).
 */
export function resolveCurvePatternHandleSpecs(
  active: GizmoActiveInput,
  guideSpec: CurvePatternGuideSpec | null,
): HandleSpec[] {
  if (!active || active.cmd.id !== 'curve-body-pattern' || !guideSpec || guideSpec.pathPoints.length < 2) return [];
  const pts = guideSpec.pathPoints;
  const stations = guideSpec.stationPoints;
  const startPt = stations[0] ?? pts[0]!;
  const startTan = normalizeVec3([pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1], pts[1]![2] - pts[0]![2]]) ?? [1, 0, 0];
  const lastIdx = pts.length - 1;
  const endTan = normalizeVec3([pts[lastIdx]![0] - pts[lastIdx - 1]![0], pts[lastIdx]![1] - pts[lastIdx - 1]![1], pts[lastIdx]![2] - pts[lastIdx - 1]![2]]) ?? startTan;
  const spacingMode = String(active.values.spacingMode ?? 'count');
  const out: HandleSpec[] = [];

  if (spacingMode === 'spacing') {
    const secondPt = stations[1] ?? pts[Math.min(1, lastIdx)]!;
    const dir = normalizeVec3([secondPt[0] - startPt[0], secondPt[1] - startPt[1], secondPt[2] - startPt[2]]) ?? startTan;
    out.push({ key: 'spacing', at: secondPt, dir, min: 0.5, step: 0.5 });
  } else if (spacingMode === 'count') {
    const endStation = stations[stations.length - 1] ?? pts[lastIdx]!;
    out.push({ key: 'count', at: endStation, dir: endTan, min: 2, max: PATTERN_MAX_SAFE_COUNT, step: 1, unit: '×', scale: 0.2 });
  }
  out.push({ key: 'startOffset', at: startPt, dir: startTan, min: 0, max: Math.max(0, guideSpec.totalLengthMm - 0.5), step: 0.5 });
  return out;
}

/**
 * Computes a perpendicular wall-thickness drag arrow (`wall`) for the `pipe` command (#1318).
 */
export function resolvePipeWallHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
  existingHandles?: readonly HandleSpec[],
): HandleSpec | null {
  if (!active || active.cmd.id !== 'pipe') return null;
  const runHandle = existingHandles?.find(h => h.key === 'h');
  if (runHandle && isFiniteVec3(runHandle.at)) {
    const axis = normalizeVec3(runHandle.dir) ?? [0, 0, 1];
    const [radial] = splitPlaneTangentAxes(axis);
    return {
      key: 'wall',
      at: runHandle.at,
      dir: radial,
      min: 0,
      max: 50,
      step: 0.25,
    };
  }
  const body = targetBodyOf(active, bodies);
  const center = bodyBoundsCenter(body);
  return {
    key: 'wall',
    at: center,
    dir: [1, 0, 0],
    min: 0,
    max: 50,
    step: 0.25,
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
  if (!active || active.cmd.id !== 'fillet') return null;
  const values = active.values;
  const endR = parseOptionalNumber(values.endRadius);
  const isVariable =
    values.variable === true
    || values.variable === 'true'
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
  const dir = normalizeVec3(primaryHandle?.dir) ?? (edgeDir ? splitPlaneTangentAxes(edgeDir)[0] : [0, 0, 1]);
  return {
    key: 'endRadius',
    at: endPt,
    dir,
    min: 0.1,
    step: 0.25,
  };
}

export function useCommandGizmos({ model, command, context, drag, splitSource, historyFillet, contactStop, retireScalarDraft }: CommandGizmoOptions) {
  const { doc, evaluated, bodies, selection, marker, editNode } = model;
  const { active, readActive, ctx, setActive, handleDrag, previewFor } = command;
  const { sketch, rendering, drawing, measure, assemblyDraft, instanceCount, snapStep, idleEditDisabled } = context;
  const { bodyDrag, setBodyDrag } = drag;
  // Move and Rotate gizmos on the selected body: while dragged it follows at once (a renderer transform
  // of the evaluated body); let go, the kernel preview of the values runs.
  const dragFrom = useRef<Values | null>(null);
  const splitTiltStart = useRef<{ normal: Vec3; axes: readonly [Vec3, Vec3]; pivot: Vec3 } | null>(null);
  const flipStart = useRef<{ key: string; flip: NonNullable<HandleSpec['flipOnZero']> } | null>(null);
  const scaleBodies = active?.cmd.id === 'scale' ? selectedBodies(active.ctx.selection) : [];
  const splitBodies = active?.cmd.id === 'split' ? selectedBodies(active.ctx.selection) : [];
  const splitBody = splitBodies.length === 1 ? splitBodies[0] : undefined;
  const cmdBody = active?.cmd.id === 'move' ? moveBodyIndex(active.ctx) : active?.cmd.id === 'rotate' ? rotateBodyIndex(active.ctx)
    : scaleBodies.length === 1 ? scaleBodies[0] : undefined;
  const splitGizmo: TransformGizmo | null = active?.cmd.id === 'split' && (!active.values.toolKind || active.values.toolKind === 'plane') && splitBody !== undefined && bodies[splitBody]?.mesh ? (() => {
    const bodyBounds = bodies[splitBody].mesh.bounds;
    const spec = resolveSplitPlaneGizmoSpec(bodyBounds, active.values);
    if (!spec) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    const cancelSplitDrag = () => {
      const from = dragFrom.current;
      dragFrom.current = null;
      splitTiltStart.current = null;
      if (from) {
        setActive(a => a && { ...a, values: from, preview: 'busy' });
      }
    };
    const activeAxis: SplitGizmoAxis =
      active.values.axis === 'y' || active.values.axis === 'z' || active.values.axis === 'n'
        ? active.values.axis
        : 'x';
    const planeTangents = splitPlaneTangentAxes(spec.normal);
    const tangentAxes = spec.axisIndex === null ? planeTangents : null;
    const bx = Math.max(1, (bodyBounds.max[0] - bodyBounds.min[0]) / 2);
    const by = Math.max(1, (bodyBounds.max[1] - bodyBounds.min[1]) / 2);
    const bz = Math.max(1, (bodyBounds.max[2] - bodyBounds.min[2]) / 2);
    const halfU = (Math.abs(planeTangents[0][0]) * bx + Math.abs(planeTangents[0][1]) * by + Math.abs(planeTangents[0][2]) * bz) * 1.15;
    const halfV = (Math.abs(planeTangents[1][0]) * bx + Math.abs(planeTangents[1][1]) * by + Math.abs(planeTangents[1][2]) * bz) * 1.15;
    const locale = loadStudioLocale();
    return {
      origin: spec.origin,
      previewPlane: { u: planeTangents[0], v: planeTangents[1], halfU, halfV, color: '#38bdf8' },
      ...(spec.axisIndex !== null
        ? { move: [spec.axisIndex] as const }
        : {
            moveAlong: { direction: spec.normal, label: 'N' },
            turnRings: [
              { id: 'u', axis: tangentAxes![0], radial: spec.normal, label: studioT(locale, 'viewport.splitGizmo.tiltU'), color: '#38bdf8', snapDeg: 5 },
              { id: 'v', axis: tangentAxes![1], radial: spec.normal, label: studioT(locale, 'viewport.splitGizmo.tiltV'), color: '#a78bfa', snapDeg: 5 },
            ],
            onTurnRing: (ringIndex, degrees, done) => {
              begin();
              const start = splitTiltStart.current ?? (splitTiltStart.current = {
                normal: spec.normal,
                axes: tangentAxes!,
                pivot: spec.origin,
              });
              const rotAxis = start.axes[ringIndex] ?? start.axes[0];
              const rotated = rotateSplitPlaneNormal(start.normal, rotAxis, degrees, start.pivot, bodyBounds);
              setActive(a => {
                if (!a) return a;
                if (
                  !done &&
                  Math.abs(Number(a.values.nx) - rotated.nx) < 1e-6 &&
                  Math.abs(Number(a.values.ny) - rotated.ny) < 1e-6 &&
                  Math.abs(Number(a.values.nz) - rotated.nz) < 1e-6 &&
                  Math.abs(Number(a.values.at) - rotated.at) < 1e-6
                ) {
                  return a;
                }
                return {
                  ...a,
                  values: patchValues(a.cmd, a.ctx, a.values, {
                    axis: 'n',
                    nx: rotated.nx,
                    ny: rotated.ny,
                    nz: rotated.nz,
                    at: rotated.at,
                  }),
                  preview: 'busy',
                };
              });
              if (done) {
                dragFrom.current = null;
                splitTiltStart.current = null;
              }
            },
          }),
      axisBar: {
        activeAxis,
        onSelectAxis: (nextAxis: SplitGizmoAxis) => {
          dragFrom.current = null;
          splitTiltStart.current = null;
          const patch = switchSplitPlaneAxis(bodyBounds, active.values, nextAxis);
          setActive(a => a && { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' });
        },
      },
      cancelOnEscape: true,
      onCancel: cancelSplitDrag,
      onMove: (delta, done) => {
        const from = begin();
        const startAt = Number.isFinite(Number(from.at)) ? Number(from.at) : spec.at;
        const deltaAlong = delta[0] * spec.normal[0] + delta[1] * spec.normal[1] + delta[2] * spec.normal[2];
        const nextAt = clampSplitPlaneOffset(startAt + deltaAlong, spec.minProj, spec.maxProj);
        setActive(a => {
          if (!a) return a;
          if (!done && Math.abs(Number(a.values.at) - nextAt) < 1e-6) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { at: nextAt }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
        const applied = nextAt - startAt;
        return [spec.normal[0] * applied, spec.normal[1] * applied, spec.normal[2] * applied];
      },
    };
  })() : null;
  const gizmo: TransformGizmo | null = splitGizmo ?? (active && cmdBody !== undefined && bodies[cmdBody]?.mesh ? (() => {
    const { min, max } = bodies[cmdBody].mesh.bounds, values = active.values;
    const begin = () => dragFrom.current ?? (dragFrom.current = values);
    const show = (next: Values, matrix: Float64Array, done: boolean) => {
      setBodyDrag({ matrix, settling: done });
      setActive(a => a && { ...a, values: patchValues(a.cmd, a.ctx, a.values, next), preview: 'busy' });
      if (done) dragFrom.current = null;
    };
    const cancelTransformDrag = () => {
      const from = dragFrom.current;
      dragFrom.current = null;
      setBodyDrag(null);
      contactStop?.clearFeedback();
      if (from) {
        setActive(a => a && { ...a, values: from, preview: 'busy' });
      }
    };
    if (active.cmd.id === 'move') {
      const v: Vec3 = [Number(values.x), Number(values.y), Number(values.z)];
      const vertexAnchor = moveVertexPair(active.ctx)?.[0].at ?? null;
      return { origin: resolveBodyGizmoOrigin({ min, max }, v, vertexAnchor), move: ALL_GIZMO_AXES,
        cancelOnEscape: true,
        onCancel: cancelTransformDrag,
        onMove: (delta, done) => {
          const from = begin();
          const startOffset: Vec3 = [Number(from.x), Number(from.y), Number(from.z)];
          const raw: Vec3 = [startOffset[0] + delta[0], startOffset[1] + delta[1], startOffset[2] + delta[2]];
          // Lined up with the other bodies' sides and middles when it comes close (2 % of its size, at least 1 mm).
          const size = Math.max(...ALL_GIZMO_AXES.map(k => max[k] - min[k]));
          const otherBodies = bodies.filter((_, i) => i !== cmdBody);
          const others = otherBodies.map(b => b.mesh.bounds);
          const aligned = alignMove({ min, max }, others, raw, delta.map(v => v !== 0), Math.max(1, size * 0.02)).move;
          const next = contactStop
            ? contactStop.resolveMove({ moving: bodies[cmdBody], obstacles: otherBodies, startOffset, targetOffset: aligned })
            : aligned;
          show({ x: next[0], y: next[1], z: next[2] }, previewMatrix({ kind: 'move', delta: next }), done);
          return [next[0] - startOffset[0], next[1] - startOffset[1], next[2] - startOffset[2]];
        } };
    }
    if (active.cmd.id === 'scale') {
      // Scale: cubes grow or shrink the body about the pivot (uniformly or per axis X/Y/Z in non-uniform mode).
      const pivot: Vec3 = resolveBodyPivotOrigin({ min, max }, [values.px, values.py, values.pz]);
      const scaleMode = values.mode === 'non-uniform' ? 'non-uniform' : 'uniform';
      return { origin: pivot, scale: true, scaleMode,
        cancelOnEscape: true,
        onCancel: cancelTransformDrag,
        onScale: (factor, done, _pointerId, axis = null) => {
          const from = begin();
          const { patch, matrix } = computeScaleGizmoDrag({
            mode: scaleMode,
            from,
            relativeFactor: factor,
            axis,
            pivot,
          });
          show(patch, matrix, done);
        } };
    }
    // Rotate: about the pivot, in 5° steps (Shift: 1°).
    const pivot: Vec3 = resolveBodyPivotOrigin({ min, max }, [values.px, values.py, values.pz]);
    return { origin: pivot, turn: ALL_GIZMO_AXES,
      turnSnap: () => 5,
      cancelOnEscape: true,
      onCancel: cancelTransformDrag,
      onTurn: (axis, degrees, done) => {
        const from = begin(), name = 'xyz'[axis], angle = from.axis === name ? Number(from.angle) + degrees : degrees;
        show({ axis: name, angle }, previewMatrix({ kind: 'turn', axis, degrees: angle, centre: pivot }), done);
      } };
  })() : null);
  // The active command's dimension handles: dragging one sets that value (the preview follows).
  // With nothing running, the selected body's feature (or the one open in the feature editor) offers its
  // dimensions as handles: dragging one starts editing that feature.
  const idleEdit = useMemo(() => {
    if (active || sketch || rendering || drawing || measure || assemblyDraft || instanceCount || idleEditDisabled) return null;
    // The feature open in the editor, else the one the picked face or edge comes from, else the body's last.
    const one = selectedBodies(selection), index = editNode ?? featureOfPick(selection, bodies, evaluated.nodes) ?? (one.length === 1 && bodies[one[0]] ? refOf(bodies[one[0]]).node : null);
    if (index === null || (marker !== null && index >= marker)) return null;
    // Sync idle handle placement immediately with committed `doc.nodes` for Hole re-edits so the
    // selection gizmo never lags behind at the previous hole position (#1312).
    const nodesForEdit =
      doc.nodes[index]?.kind === 'hole' && evaluated.nodes[index]?.kind === 'hole'
        ? doc.nodes
        : evaluated.nodes;
    const baseEdit = editCommand(index, nodesForEdit, doc);
    const targetNode = nodesForEdit[index];
    if (!baseEdit && targetNode?.kind === 'rib') {
      const RIB_ENGAGEMENT = 1;
      const min = targetNode.min.map(Number) as [number, number, number];
      const max = targetNode.max.map(Number) as [number, number, number];
      if (![...min, ...max].every(Number.isFinite)) return null;
      const sigEntry = 'sigs' in targetNode && targetNode.sigs && typeof targetNode.sigs === 'object'
        ? Object.values(targetNode.sigs as Record<string, { p?: readonly number[]; d?: readonly number[] }>)[0]
        : undefined;
      const sign: 1 | -1 = sigEntry?.d && typeof sigEntry.d[2] === 'number' && sigEntry.d[2] < 0 ? -1 : 1;
      const z = sigEntry?.p && typeof sigEntry.p[2] === 'number' && Number.isFinite(sigEntry.p[2])
        ? sigEntry.p[2]
        : (sign > 0 ? min[2] + RIB_ENGAGEMENT : max[2] - RIB_ENGAGEMENT);
      const length0 = Math.max(0.1, Math.round((max[0] - min[0]) * 1e4) / 1e4);
      const width0 = Math.max(0.1, Math.round((max[1] - min[1]) * 1e4) / 1e4);
      const height0 = Math.max(0.1, Math.round((sign > 0 ? max[2] - z : z - min[2]) * 1e4) / 1e4);
      const x0 = Math.round(((min[0] + max[0]) / 2) * 1e4) / 1e4;
      const y0 = Math.round(((min[1] + max[1]) / 2) * 1e4) / 1e4;
      const ribEditCmd: Command = {
        id: 'edit',
        label: 'Edit Rib',
        icon: 'cad-extrude',
        group: 'modify',
        available: () => ({ ok: true }),
        defaults: () => ({ length: length0, width: width0, height: height0, x: x0, y: y0 }),
        fields: () => [
          { key: 'length', label: 'Length', kind: 'mm', min: 0.1 },
          { key: 'width', label: 'Width', kind: 'mm', min: 0.1 },
          { key: 'height', label: 'Protrusion', kind: 'mm', min: 0.1 },
          { key: 'x', label: 'Centre X', kind: 'mm' },
          { key: 'y', label: 'Centre Y', kind: 'mm' },
        ],
        handles: (_c, v) => {
          const l = Math.max(0.1, Number(v.length ?? length0));
          const w = Math.max(0.1, Number(v.width ?? width0));
          const h = Math.max(0.1, Number(v.height ?? height0));
          const rx = Number(v.x ?? x0);
          const ry = Number(v.y ?? y0);
          if (![l, w, h, rx, ry].every(Number.isFinite)) return [];
          return [
            { key: 'x', at: [rx, ry, z], dir: [1, 0, 0], pair: { key: 'y', dir: [0, 1, 0] } },
            { key: 'height', at: [rx, ry, z + sign * h], dir: [0, 0, sign], min: 0.1 },
            { key: 'length', at: [rx + l / 2, ry, z + sign * (h / 2)], dir: [1, 0, 0], min: 0.5, scale: 2 },
            { key: 'width', at: [rx, ry + w / 2, z + sign * (h / 2)], dir: [0, 1, 0], min: 0.1, step: 0.25, scale: 2 },
          ];
        },
        build: (c, v) => {
          const l = Math.max(0.1, Number(v.length ?? length0));
          const w = Math.max(0.1, Number(v.width ?? width0));
          const h = Math.max(0.1, Number(v.height ?? height0));
          const rx = Number(v.x ?? x0);
          const ry = Number(v.y ?? y0);
          const nextMin: [number, number, number] = [
            Math.round((rx - l / 2) * 1e4) / 1e4,
            Math.round((ry - w / 2) * 1e4) / 1e4,
            Math.round((z - (sign > 0 ? RIB_ENGAGEMENT : h)) * 1e4) / 1e4,
          ];
          const nextMax: [number, number, number] = [
            Math.round((rx + l / 2) * 1e4) / 1e4,
            Math.round((ry + w / 2) * 1e4) / 1e4,
            Math.round((z + (sign > 0 ? h : RIB_ENGAGEMENT)) * 1e4) / 1e4,
          ];
          return {
            ...c.doc,
            nodes: c.doc.nodes.map((item, k) => (k === index && item.kind === 'rib' ? { ...item, min: nextMin, max: nextMax } : item)),
          };
        },
      };
      return ribEditCmd;
    }
    if (baseEdit && (targetNode?.kind === 'face-dome' || targetNode?.kind === 'face-thread' || targetNode?.kind === 'thicken')) {
      return {
        ...baseEdit,
        handles: (c, v) => {
          const existing = baseEdit.handles?.(c, v) ?? [];
          if (existing.length > 0) return existing;
          const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
          if (!ownerBody) return [];
          const { min, max } = ownerBody.mesh.bounds;
          const cx = (min[0] + max[0]) / 2;
          const cy = (min[1] + max[1]) / 2;
          const cz = (min[2] + max[2]) / 2;
          if (targetNode.kind === 'face-dome') {
            const sign = v.direction === 'concave' ? -1 : 1;
            const at: Vec3 = sign > 0 ? [cx, cy, max[2]] : [cx, cy, min[2]];
            return [{ key: 'height', at, dir: [0, 0, sign], min: 0.2, step: 0.5 }];
          }
          if (targetNode.kind === 'face-thread') {
            const fromPlus = v.end !== '-';
            const dir: Vec3 = fromPlus ? [0, 0, -1] : [0, 0, 1];
            const span = Math.max(0.5, max[2] - min[2]);
            const rawLen = Number(v.len ?? 0);
            const shownLen = Number.isFinite(rawLen) && rawLen > 0 ? Math.min(rawLen, span) : span;
            const zAt = fromPlus ? max[2] - shownLen : min[2] + shownLen;
            return [{ key: 'len', at: [max[0], cy, zAt], dir, min: 0, max: span, step: 0.5 }];
          }
          if (targetNode.kind === 'thicken') {
            const primaryFace = ownerBody.mesh.faces.reduce<typeof ownerBody.mesh.faces[number] | undefined>(
              (best, f) => (!best || f.area > best.area ? f : best),
              undefined,
            );
            const cPt: Vec3 = primaryFace ? [primaryFace.centroid[0], primaryFace.centroid[1], primaryFace.centroid[2]] : [cx, cy, cz];
            const rawN = primaryFace?.normal ?? [0, 0, 1];
            const nl = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
            const sign = v.side === 'reverse' ? -1 : 1;
            const dir: Vec3 = [(rawN[0] / nl) * sign, (rawN[1] / nl) * sign, (rawN[2] / nl) * sign];
            return [{ key: 't', at: cPt, dir, min: 0.1, step: 0.25 }];
          }
          return [];
        },
      };
    }
    return baseEdit;
  }, [active, sketch, rendering, drawing, measure, assemblyDraft, instanceCount, idleEditDisabled, selection, editNode, bodies, evaluated.nodes, doc, marker]);
  const idleCtx = splitSource?.evidence ? { ...ctx, splitSourceBounds: splitSource.evidence } : ctx;
  const handleCmd = active?.cmd ?? idleEdit, handleValues = active ? active.values : idleEdit?.defaults?.(idleCtx) ?? EMPTY_VALUES, handleCtx = active?.ctx ?? idleCtx;
  const evidence = handleCtx.splitSourceBounds;
  const canUseHandle = () => evidence ? evidence.isCurrent() && !!splitSource?.canStart(evidence)
    : active ? active.ownsSource?.() !== false : true;
  const rawCommandHandles: HandleSpec[] = handleCmd?.handles && canUseHandle() && !sketch && !active?.placing
    ? handleCmd.handles(handleCtx, handleValues)
    : [];
  const primaryCmdHandle = rawCommandHandles[0];
  const chamferEdgeDir = active?.cmd.id === 'chamfer' ? firstSelectedEdgeDirection(active.ctx.selection, bodies) : null;
  const activeLocale = loadStudioLocale();

  const extrudeDraftGizmo: TransformGizmo | null = active?.cmd.id === 'extrude' && !active.placing && !sketch ? (() => {
    const spec = resolveExtrudeDraftGizmoSpec(primaryCmdHandle, active.values);
    if (!spec) return null;
    const safeMax = Math.min(spec.max, resolveExtrudeMaxSafeDraftDeg(active) ?? spec.max);
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    return {
      origin: spec.origin,
      turnRings: [{
        id: 'extrude-draft',
        axis: spec.axis,
        radial: spec.radial,
        label: studioT(activeLocale, 'viewport.gizmo.extrudeDraft'),
        color: '#f59e0b',
        snapDeg: 1,
        valueDeg: spec.value,
        radiusScale: 0.56,
        rangeDeg: [spec.min, safeMax],
        style: 'draft-knob',
      }],
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (_ringIndex, degrees, done) => {
        const from = begin();
        const startDraft = Number.isFinite(Number(from.draft)) ? Number(from.draft) : spec.value;
        const nextDraft = clampGizmoAngle(startDraft + degrees, spec.min, safeMax, 1);
        setActive(a => {
          if (!a) return a;
          if (Number(a.values.draft) === nextDraft) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { draft: nextDraft }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
      },
    };
  })() : null;

  const chamferAngleGizmo: TransformGizmo | null = active?.cmd.id === 'chamfer' && !active.placing && !sketch ? (() => {
    const spec = resolveChamferAngleGizmoSpec(primaryCmdHandle, chamferEdgeDir, active.values);
    if (!spec) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    return {
      origin: spec.origin,
      turnRings: [{
        id: 'chamfer-angle',
        axis: spec.axis,
        radial: spec.radial,
        label: studioT(activeLocale, 'viewport.gizmo.chamferAngle'),
        color: '#38bdf8',
        snapDeg: 1,
        valueDeg: spec.value,
        rangeDeg: [spec.min, spec.max],
      }],
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (_ringIndex, degrees, done) => {
        const from = begin();
        const startAngle = Number.isFinite(Number(from.angle)) ? Number(from.angle) : spec.value;
        const nextAngle = clampGizmoAngle(startAngle + degrees, spec.min, spec.max, 1);
        setActive(a => {
          if (!a) return a;
          if (Number(a.values.angle) === nextAngle) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { angle: nextAngle }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
      },
    };
  })() : null;

  const isDraftCmd = active?.cmd.id === 'draft' || active?.cmd.id === DRAFT_EDIT;
  const draftTiltGizmo: TransformGizmo | null = isDraftCmd && !active?.placing && !sketch ? (() => {
    const faceHandle = primaryCmdHandle ?? (active.cmd.id === DRAFT_EDIT ? resolveDraftEditFallbackHandle(active, bodies) : null);
    const spec = resolveDraftTiltGizmoSpec(faceHandle, active.values);
    if (!spec) return null;
    const safeMaxDeg = Math.min(spec.max, resolveDraftMaxSafeDeg(active, bodies, 'deg') ?? spec.max);
    const safeMaxDeg2 = Math.min(spec.max, resolveDraftMaxSafeDeg(active, bodies, 'deg2') ?? spec.max);
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    const isTwoSided = active.values.sides === 'two';
    const deg2Val = Number.isFinite(Number(active.values.deg2)) ? Number(active.values.deg2) : 5;
    const turnRings: NonNullable<TransformGizmo['turnRings']>[number][] = [{
      id: 'draft-tilt',
      axis: spec.axis,
      radial: spec.radial,
      label: studioT(activeLocale, 'viewport.gizmo.draftTilt'),
      color: '#f59e0b',
      snapDeg: 1,
      valueDeg: spec.value,
      rangeDeg: [spec.min, safeMaxDeg],
    }];
    if (isTwoSided) {
      turnRings.push({
        id: 'draft-tilt-2',
        axis: spec.axis,
        radial: [-spec.radial[0], -spec.radial[1], -spec.radial[2]],
        label: studioT(activeLocale, 'hud.field.angle2'),
        color: '#38bdf8',
        snapDeg: 1,
        radiusScale: 1.35,
        valueDeg: deg2Val,
        rangeDeg: [spec.min, safeMaxDeg2],
      });
    }
    const pullArrow = resolveDraftPullArrowSpec(active.values);
    const flipDraftPull = () => {
      setActive(a => {
        if (!a || a.cmd.id !== 'draft') return a;
        const cur = String(a.values.pull ?? 'z');
        if (!/^-?[xyz]$/i.test(cur)) return a;
        const nextPull = cur.startsWith('-') ? cur.slice(1) : `-${cur}`;
        return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { pull: nextPull }), preview: 'busy' };
      });
    };
    return {
      origin: spec.origin,
      moveAlong: {
        direction: pullArrow.direction,
        label: pullArrow.label,
        color: '#f59e0b',
        onClick: flipDraftPull,
      },
      onMove: (delta, done) => {
        if (!done) return;
        const proj = delta[0] * pullArrow.direction[0] + delta[1] * pullArrow.direction[1] + delta[2] * pullArrow.direction[2];
        if (proj < -2) flipDraftPull();
      },
      turnRings,
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (ringIndex, degrees, done) => {
        const from = begin();
        const key = ringIndex === 1 && isTwoSided ? 'deg2' : 'deg';
        const ringSafeMax = key === 'deg2' ? safeMaxDeg2 : safeMaxDeg;
        const fallbackVal = key === 'deg2' ? deg2Val : spec.value;
        const startDeg = Number.isFinite(Number(from[key])) ? Number(from[key]) : fallbackVal;
        let nextDeg = clampGizmoAngle(startDeg + degrees, spec.min, ringSafeMax, 1);
        if (nextDeg === 0) nextDeg = degrees >= 0 ? 1 : -1;
        setActive(a => {
          if (!a) return a;
          if (Number(a.values[key]) === nextDeg) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [key]: nextDeg }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
      },
    };
  })() : null;

  const circularPatternGizmo: TransformGizmo | null =
    (active?.cmd.id === 'circular-pattern' || active?.cmd.id === 'circular-feature-pattern') && !active.placing && !sketch
      ? (() => {
          const spec = resolveCircularPatternRingSpec(active, bodies);
          if (!spec) return null;
          const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
          return {
            origin: spec.origin,
            patternGuide: {
              axis: spec.axis,
              radial: spec.radial,
              radius: spec.orbitRadius,
              spanDeg: spec.value,
              count: spec.count,
              color: '#38bdf8',
            },
            turnRings: [{
              id: 'circular-pattern-span',
              axis: spec.axis,
              radial: spec.radial,
              label: studioT(activeLocale, 'viewport.gizmo.circularSpan'),
              color: '#38bdf8',
              snapDeg: 5,
              radiusScale: 1.25,
              valueDeg: spec.value,
              rangeDeg: [spec.min, spec.max],
            }],
            cancelOnEscape: true,
            onCancel: () => {
              const from = dragFrom.current;
              dragFrom.current = null;
              if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
            },
            onTurnRing: (_ringIndex, degrees, done) => {
              const from = begin();
              const startSpan = Number.isFinite(Number(from.span)) ? Number(from.span) : spec.value;
              const nextSpan = clampGizmoAngle(startSpan + degrees, spec.min, spec.max, 1);
              setActive(a => {
                if (!a) return a;
                if (Number(a.values.span) === nextSpan) return a;
                return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { span: nextSpan }), preview: 'busy' };
              });
              if (done) dragFrom.current = null;
            },
          };
        })()
      : null;

  const mirrorOffsetHandleSpec = active?.cmd.id === 'mirror' && !active.placing && !sketch
    ? resolveMirrorOffsetHandleSpec(active, bodies)
    : null;

  const mirrorGizmo: TransformGizmo | null = active?.cmd.id === 'mirror' && !active.placing && !sketch ? (() => {
    const body = targetBodyOf(active, bodies);
    const origin = mirrorOffsetHandleSpec?.at ?? bodyBoundsCenter(body);
    const rawPlane = String(active.values.plane ?? 'yz');
    const activePlane: MirrorGizmoPlane | null =
      rawPlane === 'yz' || rawPlane === 'xz' || rawPlane === 'xy' ? rawPlane : null;
    const planeNormal: Vec3 = activePlane === 'yz' ? [1, 0, 0] : activePlane === 'xz' ? [0, 1, 0] : [0, 0, 1];
    const [pu, pv] = splitPlaneTangentAxes(planeNormal);
    const bMin = body?.mesh?.bounds?.min ?? [-15, -15, -15];
    const bMax = body?.mesh?.bounds?.max ?? [15, 15, 15];
    const bx = Math.max(8, (bMax[0] - bMin[0]) / 2);
    const by = Math.max(8, (bMax[1] - bMin[1]) / 2);
    const bz = Math.max(8, (bMax[2] - bMin[2]) / 2);
    const halfU = (Math.abs(pu[0]) * bx + Math.abs(pu[1]) * by + Math.abs(pu[2]) * bz) * 1.2;
    const halfV = (Math.abs(pv[0]) * bx + Math.abs(pv[1]) * by + Math.abs(pv[2]) * bz) * 1.2;
    return {
      origin,
      previewPlane: activePlane ? { u: pu, v: pv, halfU, halfV, color: '#818cf8' } : undefined,
      mirrorPlaneBar: {
        activePlane,
        onSelectPlane: (nextPlane: MirrorGizmoPlane) => {
          dragFrom.current = null;
          const axisIdx = nextPlane === 'yz' ? 0 : nextPlane === 'xz' ? 1 : 2;
          const nextAt = body?.mesh?.bounds && isFiniteVec3(body.mesh.bounds.max)
            ? Math.round(body.mesh.bounds.max[axisIdx] * 10) / 10
            : Number(active.values.at ?? 0);
          setActive(a => a && {
            ...a,
            values: patchValues(a.cmd, a.ctx, a.values, { plane: nextPlane, at: nextAt }),
            preview: 'busy',
          });
        },
      },
    };
  })() : null;

  const holeAngleGizmo: TransformGizmo | null = (active?.cmd.id === 'hole' || active?.cmd.id === 'edit') && !active.placing && !sketch ? (() => {
    const spec = resolveHoleAngleGizmoSpec(rawCommandHandles, active.values);
    if (!spec) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    return {
      origin: spec.origin,
      turnRings: [{
        id: spec.key === 'angleDeg' ? 'hole-angle' : 'hole-csa',
        axis: spec.axis,
        radial: spec.radial,
        label: studioT(activeLocale, spec.key === 'angleDeg' ? 'viewport.gizmo.holeAngle' : 'viewport.gizmo.holeCsa'),
        color: '#38bdf8',
        snapDeg: spec.snapDeg,
        radiusScale: 1.2,
        valueDeg: spec.value,
        rangeDeg: [spec.min, spec.max],
      }],
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (_ringIndex, degrees, done) => {
        const from = begin();
        const startVal = Number.isFinite(Number(from[spec.key])) ? Number(from[spec.key]) : spec.value;
        const nextVal = clampGizmoAngle(startVal + degrees, spec.min, spec.max, 1);
        setActive(a => {
          if (!a) return a;
          if (Number(a.values[spec.key]) === nextVal) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [spec.key]: nextVal }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
      },
    };
  })() : null;

  const linearPatternGizmo: TransformGizmo | null =
    (active?.cmd.id === 'linear-pattern' || active?.cmd.id === 'linear-feature-pattern') && !active.placing && !sketch
      ? (() => {
          const body = targetBodyOf(active, bodies);
          const origin = bodyBoundsCenter(body);
          const axisRaw = String(active.values.axis ?? 'x');
          const dir: Vec3 = axisRaw === 'y' ? [0, 1, 0] : axisRaw === 'z' ? [0, 0, 1] : [1, 0, 0];
          const spacing = parseOptionalNumber(active.values.step ?? active.values.spacing) ?? 20;
          const rawCount = parseOptionalNumber(active.values.count);
          if (rawCount !== null && (!Number.isInteger(rawCount) || rawCount < 2 || rawCount > PATTERN_MAX_SAFE_COUNT)) {
            return null;
          }
          const count = Math.max(2, Math.min(PATTERN_MAX_SAFE_COUNT, Math.round(rawCount ?? 3)));
          if (!Number.isFinite(spacing) || Math.abs(spacing) < 1e-4) return null;
          return {
            origin,
            linearPatternGuide: { dir, spacing, count, color: '#38bdf8' },
          };
        })()
      : null;

  const curvePatternGuideSpec: CurvePatternGuideSpec | null =
    active?.cmd.id === 'curve-body-pattern' && !active.placing && !sketch
      ? resolveCurvePatternGuideSpec(active.ctx.doc, bodies, active.values)
      : null;

  const curvePatternGizmo: TransformGizmo | null = curvePatternGuideSpec
    ? {
        origin: curvePatternGuideSpec.stationPoints[0] ?? curvePatternGuideSpec.pathPoints[0]!,
        curvePatternGuide: curvePatternGuideSpec,
      }
    : null;

  const sweepCurveSpecs = active?.cmd.id === 'sweep-curve' && !active.placing && !sketch
    ? resolveSweepCurveGizmoSpecs(active, bodies)
    : null;

  const sweepTwistGizmo: TransformGizmo | null = sweepCurveSpecs
    ? (() => {
        const spec = sweepCurveSpecs.twistRing;
        const begin = () => dragFrom.current ?? (dragFrom.current = active!.values);
        return {
          origin: spec.origin,
          turnRings: [{
            id: 'sweep-twist',
            axis: spec.axis,
            radial: spec.radial,
            label: studioT(activeLocale, 'viewport.gizmo.sweepTwist'),
            color: '#38bdf8',
            snapDeg: 5,
            radiusScale: 1.1,
            valueDeg: spec.value,
            rangeDeg: [spec.min, spec.max],
          }],
          cancelOnEscape: true,
          onCancel: () => {
            const from = dragFrom.current;
            dragFrom.current = null;
            if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
          },
          onTurnRing: (_ringIndex, degrees, done) => {
            const from = begin();
            const startTwist = Number.isFinite(Number(from.sweepTwist)) ? Number(from.sweepTwist) : spec.value;
            const nextTwist = clampGizmoAngle(startTwist + degrees, spec.min, spec.max, 1);
            setActive(a => {
              if (!a) return a;
              if (Number(a.values.sweepTwist) === nextTwist) return a;
              return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { sweepTwist: nextTwist }), preview: 'busy' };
            });
            if (done) dragFrom.current = null;
          },
        };
      })()
    : null;

  // History re-edit 3D gizmos for split, translate (move), rotate, and scale (#1314)
  const historyEditGizmo: TransformGizmo | null = (() => {
    if (active || !idleEdit || editNode === null || sketch || rendering || drawing || measure || assemblyDraft || instanceCount || idleEditDisabled) {
      return null;
    }
    const targetNode = evaluated.nodes[editNode];
    if (!targetNode) return null;
    const editBody = bodies.find(b => refOf(b).node === editNode) ?? (bodies.length === 1 ? bodies[0] : undefined);
    if (!editBody?.mesh?.bounds || !isFiniteVec3(editBody.mesh.bounds.min) || !isFiniteVec3(editBody.mesh.bounds.max)) return null;
    const { min, max } = editBody.mesh.bounds;
    const idleDefaults = idleEdit.defaults?.(idleCtx) ?? EMPTY_VALUES;
    const startHistoryEdit = (patch: Values) => {
      setActive(a => {
        if (a) return { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' };
        return {
          cmd: idleEdit,
          ctx: { ...idleCtx },
          values: patchValues(idleEdit, idleCtx, idleDefaults, patch),
          preview: 'busy',
          ...(evidence ? { ownsSource: evidence.isCurrent } : {}),
        };
      });
    };

    if (targetNode.kind === 'split') {
      const splitValues: Values = {
        ...idleDefaults,
        axis: targetNode.normal ? 'n' : (targetNode.axis ?? 'x'),
        ...(targetNode.normal ? { nx: targetNode.normal[0], ny: targetNode.normal[1], nz: targetNode.normal[2] } : {}),
      };
      const spec = resolveSplitPlaneGizmoSpec({ min, max }, splitValues);
      if (!spec) return null;
      const planeTangents = splitPlaneTangentAxes(spec.normal);
      const bx = Math.max(1, (max[0] - min[0]) / 2);
      const by = Math.max(1, (max[1] - min[1]) / 2);
      const bz = Math.max(1, (max[2] - min[2]) / 2);
      const halfU = (Math.abs(planeTangents[0][0]) * bx + Math.abs(planeTangents[0][1]) * by + Math.abs(planeTangents[0][2]) * bz) * 1.15;
      const halfV = (Math.abs(planeTangents[1][0]) * bx + Math.abs(planeTangents[1][1]) * by + Math.abs(planeTangents[1][2]) * bz) * 1.15;
      const activeAxis: SplitGizmoAxis =
        splitValues.axis === 'y' || splitValues.axis === 'z' || splitValues.axis === 'n'
          ? splitValues.axis
          : 'x';
      return {
        origin: spec.origin,
        previewPlane: { u: planeTangents[0], v: planeTangents[1], halfU, halfV, color: '#38bdf8' },
        ...(spec.axisIndex !== null
          ? { move: [spec.axisIndex] as const }
          : { moveAlong: { direction: spec.normal, label: 'N' } }),
        axisBar: {
          activeAxis,
          onSelectAxis: (nextAxis: SplitGizmoAxis) => {
            const patch = switchSplitPlaneAxis({ min, max }, splitValues, nextAxis);
            startHistoryEdit(patch);
          },
        },
        onMove: (delta, done) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          const startAt = Number.isFinite(Number(from.at)) ? Number(from.at) : spec.at;
          const deltaAlong = delta[0] * spec.normal[0] + delta[1] * spec.normal[1] + delta[2] * spec.normal[2];
          const nextAt = clampSplitPlaneOffset(startAt + deltaAlong, spec.minProj, spec.maxProj);
          startHistoryEdit({ at: nextAt });
          if (done) dragFrom.current = null;
          const applied = nextAt - startAt;
          return [spec.normal[0] * applied, spec.normal[1] * applied, spec.normal[2] * applied];
        },
      };
    }

    if (targetNode.kind === 'translate') {
      const origin = bodyBoundsCenter(editBody);
      return {
        origin,
        move: ALL_GIZMO_AXES,
        onMove: (delta, done) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          const next: Vec3 = [
            (Number(from.x) || 0) + delta[0],
            (Number(from.y) || 0) + delta[1],
            (Number(from.z) || 0) + delta[2],
          ];
          startHistoryEdit({ x: Math.round(next[0] * 1000) / 1000, y: Math.round(next[1] * 1000) / 1000, z: Math.round(next[2] * 1000) / 1000 });
          if (done) dragFrom.current = null;
          return delta;
        },
      };
    }

    if (targetNode.kind === 'rotate') {
      const pivot = resolveBodyPivotOrigin({ min, max }, [idleDefaults.px, idleDefaults.py, idleDefaults.pz]);
      return {
        origin: pivot,
        turn: ALL_GIZMO_AXES,
        turnSnap: () => 5,
        onTurn: (axis, degrees, done) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          const name = 'xyz'[axis];
          const angle = from.axis === name ? (Number(from.angle) || 0) + degrees : degrees;
          startHistoryEdit({ axis: name, angle: Math.round(angle * 100) / 100 });
          if (done) dragFrom.current = null;
        },
      };
    }

    if (targetNode.kind === 'scale') {
      const pivot = resolveBodyPivotOrigin({ min, max }, [idleDefaults.px, idleDefaults.py, idleDefaults.pz]);
      const isNonUniform = targetNode.scaleX !== undefined || targetNode.scaleY !== undefined || targetNode.scaleZ !== undefined;
      return {
        origin: pivot,
        scale: true,
        scaleMode: isNonUniform ? 'non-uniform' : 'uniform',
        onScale: (factor, done, _pointerId, axis = null) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          if (isNonUniform && axis !== null) {
            const key = axis === 0 ? 'kx' : axis === 1 ? 'ky' : 'kz';
            const baseVal = Number(from[key] ?? from.k ?? 1) || 1;
            const nextVal = Math.max(0.01, Math.round(baseVal * factor * 1000) / 1000);
            startHistoryEdit({ [key]: nextVal });
          } else {
            const baseK = Number(from.k ?? 1) || 1;
            const nextK = Math.max(0.01, Math.round(baseK * factor * 1000) / 1000);
            startHistoryEdit({ k: nextK });
          }
          if (done) dragFrom.current = null;
        },
      };
    }

    return null;
  })();

  const effectiveGizmo: TransformGizmo | null =
    gizmo ?? historyEditGizmo ?? extrudeDraftGizmo ?? chamferAngleGizmo ?? draftTiltGizmo ?? holeAngleGizmo ?? circularPatternGizmo ?? linearPatternGizmo ?? curvePatternGizmo ?? sweepTwistGizmo ?? mirrorGizmo;

  const augmentedHandles: HandleSpec[] = (() => {
    if (draftTiltGizmo && isDraftCmd && active) {
      const nonDeg = rawCommandHandles.filter(h => h.key !== 'deg');
      const hasNeutralField =
        active.values.neutralMode === 'fixed'
        || active.values.sides === 'symmetric'
        || active.values.sides === 'two';
      if (hasNeutralField && !nonDeg.some(h => h.key === 'neutral')) {
        const neutralVal = Number(active.values.neutral);
        const body = targetBodyOf(active, bodies) ?? bodies.find(b => b?.mesh?.bounds);
        if (Number.isFinite(neutralVal) && body) {
          const pullDir = parseDraftPullDirection(active.values.pull);
          const center = bodyBoundsCenter(body);
          const pullRaw = String(active.values.pull ?? 'z').toLowerCase();
          const axisIdx = pullRaw.endsWith('x') ? 0 : pullRaw.endsWith('y') ? 1 : 2;
          const isNegPull = pullRaw.startsWith('-');
          const at: Vec3 = [center[0], center[1], center[2]];
          at[axisIdx] = neutralVal;
          const minCoord = body.mesh.bounds.min[axisIdx];
          const maxCoord = body.mesh.bounds.max[axisIdx];
          nonDeg.push({
            key: 'neutral',
            at,
            dir: pullDir,
            scale: isNegPull ? -1 : 1,
            min: Number.isFinite(minCoord) ? minCoord : -10000,
            max: Number.isFinite(maxCoord) ? maxCoord : 10000,
            step: 0.5,
          });
        }
      }
      return nonDeg;
    }
    if (draftTiltGizmo) return [];
    if (handleCmd?.id === 'edit' && rawCommandHandles.length > 0) {
      const editedNode = editNode !== null ? evaluated.nodes[editNode] : undefined;
      if (editedNode?.kind === 'shell' || editedNode?.kind === 'shell-corner') {
        const shellBody = bodies.find(b => refOf(b).node === editNode) ?? (bodies.length === 1 ? bodies[0] : undefined);
        const thickness = Number(handleValues.t ?? editedNode.thickness ?? 2);
        return rawCommandHandles.map(h => (h.key === 't' ? normalizeShellEditHandleSpec(h, shellBody, thickness) : h));
      }
    }
    if (circularPatternGizmo) {
      const filtered = rawCommandHandles.filter(h => h.key !== 'span');
      const countSpec = active ? resolvePatternCountHandleSpec(active, bodies) : null;
      if (countSpec && !filtered.some(h => h.key === 'count')) {
        return [...filtered, countSpec];
      }
      return filtered;
    }
    if (linearPatternGizmo && active) {
      const countSpec = resolvePatternCountHandleSpec(active, bodies);
      if (countSpec && !rawCommandHandles.some(h => h.key === 'count')) {
        return [...rawCommandHandles, countSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'offset-face' && rawCommandHandles.length === 0) {
      const offsetSpec = resolveOffsetFaceHandleSpec(active, bodies);
      return offsetSpec ? [offsetSpec] : rawCommandHandles;
    }
    if (active?.cmd.id === 'loft') {
      const loftSpecs = resolveLoftHandleSpecs(active, bodies);
      return loftSpecs.length > 0 ? [...rawCommandHandles, ...loftSpecs] : rawCommandHandles;
    }
    if (active?.cmd.id === 'sweep-curve' && sweepCurveSpecs) {
      if (!rawCommandHandles.some(h => h.key === 'sweepScale')) {
        return [...rawCommandHandles, sweepCurveSpecs.scaleHandle];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'pipe') {
      const wallSpec = resolvePipeWallHandleSpec(active, bodies, rawCommandHandles);
      if (wallSpec && !rawCommandHandles.some(h => h.key === 'wall')) {
        return [...rawCommandHandles, wallSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'curve-body-pattern' && curvePatternGuideSpec) {
      const curveHandles = resolveCurvePatternHandleSpecs(active, curvePatternGuideSpec);
      return curveHandles.length > 0 ? [...rawCommandHandles, ...curveHandles] : rawCommandHandles;
    }
    if (active?.cmd.id === 'mirror' && mirrorOffsetHandleSpec) {
      if (!rawCommandHandles.some(h => h.key === mirrorOffsetHandleSpec.key)) {
        return [...rawCommandHandles, mirrorOffsetHandleSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'shell' && rawCommandHandles.length === 0) {
      if (active.values.wallMode === 'per-face') {
        return resolveShellPerFaceHandleSpecs(active, bodies);
      }
      const shellSpec = resolveShellThicknessHandleSpec(active, bodies);
      return shellSpec ? [shellSpec] : rawCommandHandles;
    }
    if (active?.cmd.id === 'thin-extrude') {
      const thinSpec = resolveThinExtrudeThicknessHandleSpec(active, bodies, primaryCmdHandle);
      if (thinSpec && !rawCommandHandles.some(h => h.key === thinSpec.key)) {
        return [...rawCommandHandles, thinSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'rib') {
      const ribSpec = resolveRibWidthHandleSpec(active, bodies, rawCommandHandles);
      if (ribSpec && !rawCommandHandles.some(h => h.key === ribSpec.key)) {
        return [...rawCommandHandles, ribSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'fillet') {
      const endRadiusSpec = resolveFilletEndRadiusHandleSpec(active, bodies, primaryCmdHandle);
      if (endRadiusSpec && !rawCommandHandles.some(h => h.key === 'endRadius')) {
        return [...rawCommandHandles, endRadiusSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'chamfer' && rawCommandHandles.length > 0) {
      const secondary = resolveChamferSecondaryHandleSpec(primaryCmdHandle, chamferEdgeDir, active.values);
      if (secondary && !rawCommandHandles.some(h => h.key === 'distance2')) {
        return [...rawCommandHandles, secondary];
      }
    }
    return rawCommandHandles;
  })();

  const fallbackHandleMeta = (key: string): { label: string; defaultValue: number } | null => {
    switch (key) {
      case 'startMagnitude':
        return { label: studioT(activeLocale, 'viewport.gizmo.loftStartTangent'), defaultValue: 1 };
      case 'endMagnitude':
        return { label: studioT(activeLocale, 'viewport.gizmo.loftEndTangent'), defaultValue: 1 };
      case 'sweepScale':
        return { label: studioT(activeLocale, 'viewport.gizmo.sweepScale'), defaultValue: 1 };
      case 'wall':
        return { label: studioT(activeLocale, 'viewport.gizmo.pipeWall'), defaultValue: 0 };
      case 'spacing':
        return { label: studioT(activeLocale, 'viewport.gizmo.curveSpacing'), defaultValue: 15 };
      case 'count':
        return { label: studioT(activeLocale, 'viewport.gizmo.curveCount'), defaultValue: 5 };
      case 'startOffset':
        return { label: studioT(activeLocale, 'viewport.gizmo.curveStartOffset'), defaultValue: 0 };
      default:
        return null;
    }
  };

  // (None while a new shape is still being placed, or when a 3D TransformGizmo already owns split/scale.)
  const handles: FeatureHandle[] = augmentedHandles.length > 0 && handleCmd && !((active?.cmd.id === 'scale' || (editNode !== null && evaluated.nodes[editNode]?.kind === 'scale')) && effectiveGizmo?.scale) && !((active?.cmd.id === 'split' || (editNode !== null && evaluated.nodes[editNode]?.kind === 'split')) && effectiveGizmo) ? augmentedHandles.flatMap(h => {
    const fields = handleCmd.fields?.(handleCtx, handleValues) ?? EMPTY_FIELDS, field = fields.find(f => f.key === h.key);
    const fallbackMeta = !field ? fallbackHandleMeta(h.key) : null;
    const rawValue = handleValues[h.key] !== undefined ? handleValues[h.key] : fallbackMeta?.defaultValue;
    if ((!field && !fallbackMeta) || isHandleValueSuppressed(rawValue, Boolean(active?.exprDrafts?.[h.key]))) return EMPTY_HANDLES;
    const value = Number(rawValue);
    // (Lengths follow the grid step: half of it for half-step arrows; angles and counts keep their own.)
    const isFineHandle =
      h.step === undefined &&
      (['fillet', 'face-fillet', 'chamfer', 'shell', 'rib', 'web', 'thicken', 'draft', 'offset-surface'].includes(handleCmd.id) ||
        ['r', 'radius', 'endRadius', 't', 'thickness', 'wallThickness', 'wall', 'inset', 'clearance'].includes(h.key));
    const defaultHandleStep = isFineHandle
      ? (h.arc || h.unit === '°' ? 0.5 : Number.isFinite(value) && Math.abs(value) < 3 ? 0.1 : 0.25)
      : 1;
    const step = h.arc || h.unit !== undefined
      ? h.step ?? defaultHandleStep
      : Math.max(0.001, (h.step ?? defaultHandleStep) * (isFineHandle ? Math.min(1, snapStep || 0.01) : snapStep || 0.01));
    const allowNegativeExtrudeH =
      handleCmd.id === 'extrude'
      && h.key === 'h'
      && !h.flipOnZero
      && (!handleValues.direction || handleValues.direction === 'one-side')
      && handleValues.op !== 'cut';
    const effectiveMin = allowNegativeExtrudeH ? Math.min(h.min ?? -10000, -10000) : (h.min ?? -Infinity);
    const proactiveMax = active ? resolveProactiveFieldMax(active, h.key, bodies) : null;
    const effectiveMax = proactiveMax !== null ? Math.min(h.max ?? Infinity, proactiveMax) : (h.max ?? Infinity);
    // When Extrude is reversed to a negative distance (`h < 0`), flip the visual arrow direction AND
    // drag sign together so the orange arrow points in the extrusion direction and dragging matches mouse motion (#1312, #1317).
    const flipNegativeExtrudeArrow = allowNegativeExtrudeH && Number.isFinite(value) && value < 0;
    const effectiveScale = flipNegativeExtrudeArrow ? -(h.scale ?? 1) : (h.scale ?? 1);
    const snap = (start: number, mm: number) => snapHandleValue(start, mm, step, effectiveScale, effectiveMin, effectiveMax);
    const pair = h.pair, rawValue2 = pair ? handleValues[pair.key] : undefined;
    if (pair && isHandleValueSuppressed(rawValue2, Boolean(active?.exprDrafts?.[pair.key]))) return EMPTY_HANDLES;
    const value2 = pair ? Number(rawValue2) : NaN;
    const label = field
      ? localizeHandleLabel(commandFieldLabel(handleCmd.id, active?.fillet, field.key, field.label), activeLocale)
      : fallbackMeta!.label;
    const savedOffset = handleCmd.id === OFFSET_FACE_EDIT;
    if (savedOffset && (!active?.historyOffsetDistance || !readActive)) return EMPTY_HANDLES;
    const history = readActive ? ownedHistoryFilletHandle(historyFillet?.receipt, handleCmd, handleCtx, h, active) : undefined;
    if (active?.historyFilletRadius && !history) return EMPTY_HANDLES;
    const newFilletRadius = active && handleCmd.id === 'fillet' && h.key === 'radius' && !h.arc && !pair;
    const worldAngle = !!h.arc?.worldPlane && !!active && !!readActive;
    const waitForHistoryProof = !active && historyFillet?.eligible && !history && handleCmd.id==='edit' && h.key==='r' && !h.arc && !h.pair;
    const canPatch = (now: Active | null) => {
      if (history) return historyFilletCanPatch(history, handleCmd, handleCtx, now, active);
      if (savedOffset) return now?.cmd === handleCmd && now.ctx === handleCtx && now.historyOffsetDistance === true &&
        now.ownsSource === active?.ownsSource && now.ownsSource?.() === true && now.values.offsetMode !== 'to-plane';
      if (worldAngle) return now?.cmd === handleCmd && now.ctx === handleCtx && now.ownsSource?.() !== false;
      return true;
    };
    const canWrite = () => canUseHandle() && (!(history || savedOffset || worldAngle) || (!!readActive && canPatch(readActive())));
    if (pair && !Number.isFinite(value2)) return EMPTY_HANDLES;
    const rawFrame = history?.frame ?? h;
    // Adjust visual handle anchor & orientation for boundary/negative states (#1317, #1344):
    // 1. Extrude negative distance: flip arrow direction along -normal so it points outward along the extrusion.
    // 2. Offset Face: translate anchor by `dir * d` so the arrow stays attached to the offset face (e.g. +500 mm).
    // 3. Fillet/Chamfer: anchor directly on the active selected edge's 3D midpoint so the arrow and inline
    //    badge never float in empty space on back edges or oversized radii (#1344).
    const anchoredEdgeFrame =
      !history && active && (handleCmd.id === 'fillet' || handleCmd.id === 'chamfer') && (h.key === 'radius' || h.key === 'distance')
        ? resolveSelectedEdgeAnchorFrame(active, bodies, rawFrame)
        : rawFrame;
    const frameDir: Vec3 = flipNegativeExtrudeArrow
      ? [-anchoredEdgeFrame.dir[0], -anchoredEdgeFrame.dir[1], -anchoredEdgeFrame.dir[2]]
      : anchoredEdgeFrame.dir;
    let frameAt: Vec3 = anchoredEdgeFrame.at;
    if (handleCmd.id === 'offset-face' && h.key === 'd' && Number.isFinite(value) && active?.preview !== 'error') {
      frameAt = [
        rawFrame.at[0] + rawFrame.dir[0] * value,
        rawFrame.at[1] + rawFrame.dir[1] * value,
        rawFrame.at[2] + rawFrame.dir[2] * value,
      ];
    }
    const frame = { at: frameAt, dir: frameDir };
    const captureScalarDraft = (history || newFilletRadius || worldAngle) && readActive ? () => {
      if (!canWrite()) return;
      return captureCommandScalarDraft({
        before: readActive(), read: readActive, readWall: () => handleDrag.current, retire: retireScalarDraft,
        owns: current => canPatch(current) && current.cmd === handleCmd && current.ctx === handleCtx,
        restore: (current, next) => setActive(running => running === current ? next : running),
      });
    } : undefined;
    const effectiveDir: Vec3 = flipNegativeExtrudeArrow
      ? [-frame.dir[0], -frame.dir[1], -frame.dir[2]]
      : frame.dir;
    return [{ id: pair ? `${h.key}+${pair.key}` : h.key, at: frame.at, dir: effectiveDir, label: pair ? label.replace(/ \w$/, '') : label, value, screenOffset: h.screenOffset, ...(h.arc ? { arc: h.arc } : {}),
      ...(pair ? { plane: { dir2: pair.dir, value2, toValue2: snap } } : {}),
      ...(history ? { scalarDragSession: history } :
        active && (savedOffset || newFilletRadius || worldAngle) ? { scalarDragSession: active.ctx } : {}),
      ...(captureScalarDraft ? { captureScalarDraft } : {}),
      ...(waitForHistoryProof ? { historyFilletProofPending: historyFillet?.pending ?? true as const } : {}),
      toValue: snap,
      format: (v: number) => {
        const activeFlip = flipStart.current?.key === h.key ? flipStart.current.flip : h.flipOnZero;
        if (activeFlip && v < 0) {
          const mag = Math.max(activeFlip.minAbs ?? 0.1, Math.abs(v));
          const label = activeFlip.flipped === 'cut' ? 'Cut' : activeFlip.flipped === 'join' ? 'Join' : activeFlip.flipped;
          return `${label} ${fmt(mag)} mm`;
        }
        return h.arc ? `${fmt(v)}°` : h.unit !== undefined ? `${fmt(v)}${h.unit ? ' ' + h.unit : ''}` : `${fmt(v)} mm`;
      },
      unit: h.arc ? '°' : h.unit ?? 'mm', owner: handleCmd, editing: !!active, ...(!active ? { shiftPick: true as const } : {}),
      // (A typed value, as the HUD's: no drag bound, the preview follows.)
      onType: (v: number) => { if (!canWrite()) return; handleDrag.current = null; flipStart.current = null;
        const patch = h.flipOnZero && v < 0
          ? { [h.key]: Math.max(h.flipOnZero.minAbs ?? 0.1, Math.abs(v)), [h.flipOnZero.key]: h.flipOnZero.flipped }
          : { [h.key]: h.flipOnZero ? Math.max(h.flipOnZero.minAbs ?? 0.1, v) : v };
        setActive(a => a && canPatch(a)
          ? { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' } : a);
      },
      onDrag: (v: number, done: boolean, v2?: number, draft?: ScalarHandleDraft) => {
        if (!canWrite()) return;
        if (worldAngle) {
          handleDrag.current = null;
          setActive(a => {
            if (!a || !canPatch(a) || a.values[h.key] === v) return a;
            const values = patchValues(a.cmd, a.ctx, a.values, { [h.key]: v });
            if (!done && typeof draft === 'object') draft?.remember(values);
            return { ...a, values, preview: 'busy' };
          });
          return;
        }
        if (pair) {
          // (Both coordinates at once; guard Hole 2D centre puck drags against exact zero-thickness wall tangency.)
          handleDrag.current = null;
          const rawV2 = v2 ?? value2;
          const curValues = active ? active.values : handleValues;
          const curCtx = active ? active.ctx : handleCtx;
          const curCmd = active ? active.cmd : handleCmd;
          const prevU = Number(curValues[h.key]);
          const prevV = Number(curValues[pair.key]);
          const safe = avoidHoleTangentWallOnDrag({
            cmd: curCmd,
            ctx: curCtx,
            values: curValues,
            key1: h.key,
            key2: pair.key,
            dir1: frame.dir,
            dir2: pair.dir,
            prevU: Number.isFinite(prevU) ? prevU : value,
            prevV: Number.isFinite(prevV) ? prevV : value2,
            nextU: v,
            nextV: rawV2,
          });
          const patch = { [h.key]: safe.u, [pair.key]: safe.v };
          setActive(a => a ? (a.values[h.key] === patch[h.key] && a.values[pair.key] === patch[pair.key] ? a : { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' }) : { cmd: handleCmd, values: patchValues(handleCmd, handleCtx, handleValues, patch), preview: 'busy', ctx: { ...handleCtx }, ...(evidence ? { ownsSource: evidence.isCurrent } : {}) });
          return;
        }
        if (h.flipOnZero || flipStart.current?.key === h.key) {
          const flip = flipStart.current?.key === h.key
            ? flipStart.current.flip
            : (flipStart.current = { key: h.key, flip: h.flipOnZero! }).flip;
          const minAbs = flip.minAbs ?? 0.1;
          const nextOp = v < 0 ? flip.flipped : flip.normal;
          let mag = Math.max(minAbs, Math.abs(v));
          const curValues = active ? active.values : handleValues;
          const curCtx = active ? active.ctx : handleCtx;
          if (handleCmd.id === 'extrude' && nextOp === 'cut' && h.key === 'h') {
            const prevDepth = curValues[flip.key] === 'cut' ? Number(curValues[h.key]) : 0;
            mag = avoidPlanarCutCylinderTangencyOnDrag({
              cmd: handleCmd,
              ctx: curCtx,
              prevDepth,
              nextDepth: mag,
            }).depth;
          }
          handleDrag.current = null;
          if (done) flipStart.current = null;
          const patch = { [h.key]: mag, [flip.key]: nextOp };
          setActive(a => {
            if (!canPatch(a)) return a;
            if (!a) return { cmd: handleCmd, values: patchValues(handleCmd, handleCtx, handleValues, patch), preview: 'busy', ctx: { ...handleCtx } };
            if (a.values[h.key] === mag && a.values[flip.key] === nextOp) return a;
            return { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' };
          });
          return;
        }
        if (handleCmd.id === 'extrude' && h.key === 'h') {
          const curValues = active ? active.values : handleValues;
          const curCtx = active ? active.ctx : handleCtx;
          if (curValues.op === 'cut') {
            v = avoidPlanarCutCylinderTangencyOnDrag({
              cmd: handleCmd,
              ctx: curCtx,
              prevDepth: Number(curValues.h),
              nextDepth: v,
            }).depth;
          } else if (Math.abs(v) < 1e-6) {
            const prevH = Number(curValues.h);
            const minStep = Math.max(0.1, step);
            v = Number.isFinite(prevH) && prevH > 0 ? -minStep : minStep;
          }
        }
        let hd = handleDrag.current;
        if (!hd || hd.key !== h.key || !hd.dragging) {
          hd = handleDrag.current = {
            key: h.key,
            lastOk: value,
            hasOk: active ? active.preview === 'ok' : true,
            wall: 0,
            bad: null,
            want: v,
            step,
            dragging: true,
          };
        }
        hd.want = v;
        // Let dragged values follow the pointer directly up to and past any geometry limit so
        // the user immediately sees where and why a refusal occurs (no silent mid-drag wall).
        if (done) hd.dragging = false;
        // An idle handle opens its feature's edit as the drag starts.
        setActive(a => {
          if (!canPatch(a)) return a;
          const next: Active = a ? (a.values[h.key] !== v ? { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [h.key]: v }), preview: 'busy' } : a)
            : { cmd: handleCmd, values: patchValues(handleCmd, handleCtx, handleValues, { [h.key]: v }), preview: 'busy',
              ctx: history ? handleCtx : { ...handleCtx }, ...(history ? {historyFilletRadius:true as const,ownsSource:history.isCurrent} : evidence ? { ownsSource: evidence.isCurrent } : {}) };
          if (next.values !== a?.values && !done && typeof draft === 'object') draft?.remember(next.values, hd);
          return next;
        });
      } }];
  }) : [];
  const settleDrag = () => { if (bodyDrag?.settling && active && previewFor.current === JSON.stringify(active.values)) setBodyDrag(null); };
  const resetDrag = () => { setBodyDrag(null); dragFrom.current = null; splitTiltStart.current = null; handleDrag.current = null; flipStart.current = null; contactStop?.clearFeedback(); };
  return { gizmo: effectiveGizmo, handles, cmdBody, settleDrag, resetDrag };
}
