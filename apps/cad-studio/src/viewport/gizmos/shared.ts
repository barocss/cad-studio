import { collectEdgeSegments3D } from '../../app/filletTangentAndBottleneck';
import { dimNumber, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import { cross, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import { selectedBodies, type Selection, type Values } from '@barocss/cad-model/app';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../../i18n/studioI18n';
import { translateHudFieldLabel } from '../../i18n/fieldsRibbonI18n';
import { HUD_FIELD_LABEL_I18N } from '../../ui/hudLabelMaps';
import type { FeatureHandle } from '../gizmo';

export const ALL_GIZMO_AXES: (0 | 1 | 2)[] = [0, 1, 2];
export const EMPTY_HANDLES: FeatureHandle[] = [];
export const EMPTY_FIELDS: readonly never[] = [];
export const EMPTY_VALUES: Values = {};

export type GizmoActiveInput = {
  readonly cmd: { readonly id: string; readonly icon?: string };
  readonly ctx?: { readonly selection?: Selection; readonly doc?: StudioDoc };
  readonly values: Readonly<Record<string, unknown>>;
  readonly fillet?: { readonly radiusMode?: string };
} | null | undefined;

export interface RotationalArcGizmoSpec {
  readonly origin: Vec3;
  readonly axis: Vec3;
  readonly radial: Vec3;
  readonly value: number;
  readonly min: number;
  readonly max: number;
}

export interface DraftPullArrowSpec {
  readonly direction: Vec3;
  readonly label: string;
}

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

/** Suppresses floating handle readouts when a field is blank/empty or holds an uncommitted expression draft (#720). */
export function isHandleValueSuppressed(rawValue: unknown, hasExprDraft: boolean): boolean {
  if (hasExprDraft) return true;
  if (rawValue === '' || rawValue === null || rawValue === undefined) return true;
  if (typeof rawValue === 'string' && rawValue.trim() === '') return true;
  return !Number.isFinite(Number(rawValue));
}

export function isFiniteVec3(v: readonly number[] | null | undefined): v is readonly [number, number, number] {
  return Boolean(v && v.length >= 3 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]));
}

export function normalizeVec3(v: Vec3 | null | undefined): Vec3 | null {
  if (!v || !isFiniteVec3(v)) return null;
  const m = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(m) || m <= 1e-9) return null;
  return [v[0] / m, v[1] / m, v[2] / m];
}

export function clampGizmoAngle(raw: number, min: number, max: number, step = 1): number {
  const safe = Number.isFinite(raw) ? raw : 0;
  const snapped = Math.round(safe / step) * step;
  const clamped = Math.min(max, Math.max(min, snapped));
  return Math.round(clamped * 1e4) / 1e4 || 0;
}

/**
 * Computes two orthonormal tangent axes `(u, v)` perpendicular to `normal` (`u × v = normal`).
 */
export function orthonormalTangentAxes(normal: Vec3): readonly [Vec3, Vec3] {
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

export function firstSelectedEdgeDirection(selection: Selection, bodies: readonly BodyResult[]): Vec3 | null {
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

export function parseOptionalVec3(raw: unknown): Vec3 | null {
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

export function parseOptionalNumber(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function targetBodyOf(active: GizmoActiveInput, bodies: readonly BodyResult[]): BodyResult | null {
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

export function bodyBoundsCenter(body: BodyResult | null | undefined): Vec3 {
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

export function sketchCenter2D(node: SketchNode, params?: Readonly<Record<string, number>>): [number, number] {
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
