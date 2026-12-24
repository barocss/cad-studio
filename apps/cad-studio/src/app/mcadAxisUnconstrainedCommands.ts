/**
 * Commercial MCAD Axis-Alignment Constraint Unlocks (#1173):
 *   1. `hole` — accepts any oblique/tilted planar face (`face.kind === 'plane'`), unlocks
 *      `blind-drill` on all faces (not just +Z), and supports concentric edge/cylinder snap via `onPick`.
 *   2. `circular-pattern` — removes the X/Y 90° step restriction (full count 2..64, span 1..360°,
 *      pivot offset on X/Y/Z) and supports arbitrary 3D straight-edge / circular-edge / cylindrical-face
 *      axis picking via exact analytic ZYZ rotation decomposition.
 *   3. `linear-pattern` — preserves 2D grid (`count2`, `axis2`, `spacing2`) and adds arbitrary 3D
 *      straight-edge direction vector picking via exact `translate` + optional `union`.
 *   4. `mirror` — accepts oblique planar faces and associative Construction Plane nodes (`planeRef:N`,
 *      including `plane-at-angle`, `midplane`, `offset-plane`, `three-point-plane`, `tangent-plane`,
 *      `plane-along-path`) via exact analytic reflection (`translate → rotate → mirror('xy') → invRotate → invTranslate`).
 */
import {
  editCommand,
  refOf,
  selectedBodies,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';

type CommandHandle = ReturnType<NonNullable<Command['handles']>>[number];
import {
  dimNumber,
  isConstructionPlaneNode,
  withNode,
  type Axis,
  type BodyRef,
  type DocPlane,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  evaluateConstructionPlaneNode,
  evaluateDoc,
  refusal,
  type BodyResult,
  type DisplayFace,
  type Vec3,
} from '@barocss/cad-model/engine';
import { duplicateBody } from '@barocss/cad-model/chat/features';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { brepsForDoc } from '../viewport/constructionPlaneGeometry';

const OK = { ok: true as const };
const RAD2DEG = 180 / Math.PI;
const EPS = 1e-6;

const r1 = (v: number): number => Math.round(v * 10) / 10;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

function normalizeVec3(v: readonly [number, number, number]): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < EPS) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: readonly [number, number, number], b: readonly [number, number, number]): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function parseVec3Value(raw: unknown): Vec3 | null {
  if (typeof raw === 'string' && raw.trim()) {
    const parts = raw.split(',').map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return [parts[0], parts[1], parts[2]];
    }
  }
  return null;
}

function formatVec3Value(v: readonly [number, number, number]): string {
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

function oneSelectedBody(ctx: Ctx): BodyResult | undefined {
  const ids = selectedBodies(ctx.selection);
  return ids.length === 1 ? ctx.bodies[ids[0]] : undefined;
}

const HOLE_TYPE_ALL_OPTIONS = [
  { value: 'through', label: 'Through' },
  { value: 'blind', label: 'Blind' },
  { value: 'blind-drill', label: 'Blind with drill point' },
  { value: 'counterbore', label: 'Counterbore' },
  { value: 'countersink', label: 'Countersink' },
  { value: 'tapped', label: 'Tapped' },
];

const HOLE_TEND_OPTIONS = [
  { value: 'through', label: 'Through' },
  { value: 'blind', label: 'Blind' },
];

const HOLE_PAT_OPTIONS = [
  { value: 'one', label: 'Single' },
  { value: 'row', label: 'Row' },
  { value: 'circle', label: 'Bolt circle' },
];

const HOLE_CARDINAL_AXES: Record<Axis, readonly [number, number]> = {
  x: [1, 2],
  y: [0, 2],
  z: [0, 1],
};

function drillPointHeight(radius: number, pointAngleDeg: number): number {
  const halfRad = (pointAngleDeg * Math.PI) / 360;
  return radius / Math.tan(halfRad);
}

/**
 * Wraps the base `hole` command to support:
 *   - Any oblique/tilted planar face (`face.kind === 'plane'`) via local `(origin, normal, xAxis)` `DocPlane`
 *   - `Blind with drill point` on all faces (`±X`, `±Y`, `±Z`, and oblique)
 *   - Concentric snapping via `onPick` when clicking a circular edge or cylindrical face
 */
export function wrapHoleCommand(base: Command): Command {
  return {
    ...base,
    hint: 'A round hole into any flat, tilted, or curved face: through, blind, drill point, counterbore, countersink or tapped (click circular edge for concentric snap)',
    available(ctx: Ctx) {
      if (ctx.selection.faces.length !== 1) return base.available(ctx);
      const f = ctx.selection.faces[0];
      const body = ctx.bodies[f.body];
      const face = body?.mesh.faces[f.face];
      if (!body || !face) return base.available(ctx);
      if (body.topology?.kind === 'sheet') return base.available(ctx);
      if (face.kind !== 'plane') return base.available(ctx);
      const frame = resolveHolePlaneFrame(face);
      if (!frame) return base.available(ctx);
      return frame.cardinal ? base.available(ctx) : OK;
    },
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.fields) {
        return base.fields(ctx, values);
      }
      const frame = face ? resolveHolePlaneFrame(face) : null;
      if (frame?.cardinal && base.fields) {
        return base.fields(ctx, values).map(field =>
          field.key === 'type' ? { ...field, options: HOLE_TYPE_ALL_OPTIONS } : field,
        );
      }
      return [
        { key: 'type', label: 'Type', kind: 'choice', options: HOLE_TYPE_ALL_OPTIONS },
        { key: 'd', label: 'Diameter', kind: 'mm', min: 0.5 },
        { key: 'tend', label: 'Ends', kind: 'choice', options: HOLE_TEND_OPTIONS, when: v => v.type === 'tapped' || v.type === 'counterbore' || v.type === 'countersink' },
        { key: 'depth', label: 'Depth', kind: 'mm', min: 0.5, when: v => v.type === 'blind' || ((v.type === 'tapped' || v.type === 'counterbore' || v.type === 'countersink') && v.tend === 'blind') },
        { key: 'drillDepth', label: 'Cylindrical depth', kind: 'mm', min: 0.5, when: v => v.type === 'blind-drill' },
        { key: 'pointAngle', label: 'Drill point angle', kind: 'deg', min: 60, max: 170, step: 1, when: v => v.type === 'blind-drill' },
        { key: 'csd', label: 'Countersink Ø', kind: 'mm', min: 1, when: v => v.type === 'countersink' },
        { key: 'csa', label: 'Countersink angle', kind: 'deg', min: 30, max: 150, step: 1, when: v => v.type === 'countersink' },
        { key: 'pat', label: 'Copies', kind: 'choice', options: HOLE_PAT_OPTIONS, when: v => v.type !== 'blind-drill' },
        { key: 'pn', label: 'Count', kind: 'count', min: 2, max: 64, when: v => v.type !== 'blind-drill' && v.pat !== 'one' && v.pat !== undefined },
        { key: 'pa', label: 'Step U', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'row' },
        { key: 'pb', label: 'Step V', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'row' },
        { key: 'qa', label: 'Circle centre U', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'circle' },
        { key: 'qb', label: 'Circle centre V', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'circle' },
        { key: 'cd', label: 'Counterbore Ø', kind: 'mm', min: 1, when: v => v.type === 'counterbore' },
        { key: 'ch', label: 'Counterbore depth', kind: 'mm', min: 0.5, when: v => v.type === 'counterbore' },
        { key: 'x', label: 'Centre U', kind: 'mm' },
        { key: 'y', label: 'Centre V', kind: 'mm' },
      ];
    },
    defaults(ctx: Ctx): Values {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.defaults) return base.defaults(ctx);
      const frame = face ? resolveHolePlaneFrame(face) : null;
      if (frame?.cardinal && base.defaults) return base.defaults(ctx);
      let u = 0;
      let v = 0;
      if (frame && ctx.pick) {
        const rel: Vec3 = [ctx.pick[0] - frame.origin[0], ctx.pick[1] - frame.origin[1], ctx.pick[2] - frame.origin[2]];
        u = r1(dot3(rel, frame.xAxis));
        v = r1(dot3(rel, frame.yAxis));
      }
      return {
        type: 'through',
        d: 8,
        depth: 6,
        drillDepth: 6,
        pointAngle: 118,
        cd: 14,
        ch: 4,
        csd: 16,
        csa: 90,
        thread: 'M6',
        tend: 'through',
        x: u,
        y: v,
        pat: 'one',
        pn: 4,
        pa: 10,
        pb: 0,
        qa: 0,
        qb: 0,
      };
    },
    steps(ctx: Ctx, values: Values) {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.steps) {
        return base.steps(ctx, values);
      }
      const frame = face ? resolveHolePlaneFrame(face) : null;
      const baseSteps = frame?.cardinal && base.steps
        ? base.steps(ctx, values)
        : [{ label: 'Entry face', text: face ? `${face.name.split('+')[0]} (oblique plane)` : 'Planar face', done: true }];
      if (values.concentricLabel) {
        return [...baseSteps, { label: 'Concentric', text: String(values.concentricLabel), done: true }];
      }
      return baseSteps;
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      const f = ctx.selection.faces[0];
      const targetFace = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      const frame = targetFace ? resolveHolePlaneFrame(targetFace) : null;
      if (!frame) return null;

      let center3D: Vec3 | null = null;
      let label = '';
      if (hit.edge) {
        const edge = ctx.bodies[hit.edge.body]?.mesh.edges[hit.edge.edge];
        if (edge?.nativeCircle) {
          center3D = edge.nativeCircle.centre;
          label = `Ø${r1(edge.nativeCircle.radius * 2)} circular edge`;
        }
      }
      if (!center3D && hit.face) {
        const pickedFace = ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face];
        if (pickedFace && pickedFace.kind === 'curved') {
          center3D = pickedFace.centroid;
          label = pickedFace.radius ? `Ø${r1(pickedFace.radius * 2)} cylinder` : pickedFace.name;
        }
      }
      if (!center3D) return null;

      if (frame.cardinal) {
        const [a, b] = HOLE_CARDINAL_AXES[frame.cardinal.axis];
        return { ...values, x: r2(center3D[a]), y: r2(center3D[b]), concentricLabel: label };
      }
      const rel: Vec3 = [
        center3D[0] - frame.origin[0],
        center3D[1] - frame.origin[1],
        center3D[2] - frame.origin[2],
      ];
      return {
        ...values,
        x: r2(dot3(rel, frame.xAxis)),
        y: r2(dot3(rel, frame.yAxis)),
        concentricLabel: label,
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.handles) {
        return base.handles(ctx, values);
      }
      const frame = face ? resolveHolePlaneFrame(face) : null;
      if (!frame) return [];
      if (frame.cardinal && base.handles) return base.handles(ctx, values);

      const u = Number(values.x ?? 0);
      const v = Number(values.y ?? 0);
      const d = Number(values.d ?? 8);
      const centre: Vec3 = [
        frame.origin[0] + frame.xAxis[0] * u + frame.yAxis[0] * v,
        frame.origin[1] + frame.xAxis[1] * u + frame.yAxis[1] * v,
        frame.origin[2] + frame.xAxis[2] * u + frame.yAxis[2] * v,
      ];
      const rim: Vec3 = [
        centre[0] + frame.xAxis[0] * (d / 2),
        centre[1] + frame.xAxis[1] * (d / 2),
        centre[2] + frame.xAxis[2] * (d / 2),
      ];
      const down: Vec3 = [-frame.normal[0], -frame.normal[1], -frame.normal[2]];
      const out: CommandHandle[] = [
        { key: 'x', at: centre, dir: frame.xAxis, pair: { key: 'y', dir: frame.yAxis } },
        { key: 'd', at: rim, dir: frame.xAxis, scale: 2, min: 0.5, step: 0.5 },
      ];
      const addDepth = (key: string, by: number) => {
        out.push({
          key,
          at: [centre[0] + down[0] * by, centre[1] + down[1] * by, centre[2] + down[2] * by],
          dir: down,
          min: 0.5,
          step: 0.5,
        });
      };
      if (values.type === 'blind' || ((values.type === 'tapped' || values.type === 'counterbore' || values.type === 'countersink') && values.tend === 'blind')) {
        addDepth('depth', Number(values.depth ?? 6));
      }
      if (values.type === 'blind-drill') {
        addDepth('drillDepth', Number(values.drillDepth ?? 6));
      }
      return out;
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const f = ctx.selection.faces[0];
      const body = ctx.bodies[f.body];
      const face = body.mesh.faces[f.face];
      if (face.kind !== 'plane' && base.build) {
        return base.build(ctx, values);
      }
      const frame = resolveHolePlaneFrame(face);
      if (!frame) throw refusal('VALUE', 'Select a planar face for the hole.');

      // Guard counterbore depth against body thickness and blind hole depth on ALL planar faces
      // (both cardinal ±X/±Y/±Z and tilted faces) so oversized depths never pass silently (#1355).
      if (values.type === 'counterbore') {
        const dCheck = Number(values.d);
        const cbDia = Number(values.cd);
        const cbDepth = Number(values.ch);
        if (!Number.isFinite(cbDia) || (Number.isFinite(dCheck) && cbDia <= dCheck + 1e-6)) {
          throw refusal('VALUE', 'Counterbore diameter must be greater than the hole diameter.');
        }
        if (!Number.isFinite(cbDepth) || cbDepth <= 0) {
          throw refusal('VALUE', 'Counterbore depth must be positive.');
        }
        if (values.tend === 'blind') {
          const blindDepth = Number(values.depth);
          if (Number.isFinite(blindDepth) && blindDepth > 0 && cbDepth >= blindDepth - 1e-6) {
            const safeMax = Math.max(0.5, Math.floor((blindDepth - 0.5) * 10) / 10);
            throw refusal(
              'VALUE',
              `Counterbore depth (${cbDepth} mm) must be less than the hole depth (${blindDepth} mm). Safe max: ${safeMax} mm.`,
            );
          }
        }
        const bounds = body.mesh.bounds;
        if (bounds) {
          const spanX = bounds.max[0] - bounds.min[0];
          const spanY = bounds.max[1] - bounds.min[1];
          const spanZ = bounds.max[2] - bounds.min[2];
          const n = frame.normal;
          const bodyThickness =
            Math.abs(n[0]) * spanX + Math.abs(n[1]) * spanY + Math.abs(n[2]) * spanZ;
          if (Number.isFinite(bodyThickness) && bodyThickness > 1e-3 && cbDepth >= bodyThickness - 1e-6) {
            const safeMax = Math.max(0.5, Math.floor((bodyThickness - 0.5) * 10) / 10);
            throw refusal(
              'VALUE',
              `Counterbore depth (${cbDepth} mm) exceeds the body thickness (${Math.round(bodyThickness * 100) / 100} mm). Safe max: ${safeMax} mm.`,
            );
          }
        }
      }

      const isLegacyTopDrill = frame.cardinal?.axis === 'z' && frame.cardinal.side === 'max';
      if (frame.cardinal && (values.type !== 'blind-drill' || isLegacyTopDrill) && base.build) {
        return base.build(ctx, values);
      }

      const d = Number(values.d);
      if (!Number.isFinite(d) || d <= 0) {
        throw refusal('VALUE', 'Hole diameter must be a positive number.');
      }
      const radius = d / 2;
      const x = Number(values.x ?? 0);
      const y = Number(values.y ?? 0);
      const plane: DocPlane = {
        origin: frame.origin,
        normal: frame.normal,
        xAxis: frame.xAxis,
      };

      let center: [number, number] = [x, y];
      if (frame.cardinal) {
        // Map cardinal world coordinates (e.g. [y, z] for X face) into local (u, v) on `plane`
        const [a, b] = HOLE_CARDINAL_AXES[frame.cardinal.axis];
        const pt: Vec3 = [frame.origin[0], frame.origin[1], frame.origin[2]];
        pt[a] = x;
        pt[b] = y;
        const rel: Vec3 = [pt[0] - frame.origin[0], pt[1] - frame.origin[1], pt[2] - frame.origin[2]];
        center = [r6(dot3(rel, frame.xAxis)), r6(dot3(rel, frame.yAxis))];
      }

      let depth: number | undefined;
      if (values.type === 'blind' || ((values.type === 'tapped' || values.type === 'counterbore' || values.type === 'countersink') && values.tend === 'blind')) {
        depth = Number(values.depth);
        if (!Number.isFinite(depth) || depth <= 0) throw refusal('VALUE', 'Hole depth must be positive.');
      } else if (values.type === 'blind-drill') {
        const drillDepth = Number(values.drillDepth);
        const pointAngle = values.pointAngle === undefined ? 118 : Number(values.pointAngle);
        if (!Number.isFinite(drillDepth) || drillDepth <= 0) throw refusal('VALUE', 'Cylindrical depth must be positive.');
        if (!Number.isFinite(pointAngle) || pointAngle < 60 || pointAngle > 170) {
          throw refusal('VALUE', 'Drill point angle must be between 60° and 170°.');
        }
        depth = r6(drillDepth + drillPointHeight(radius, pointAngle));
      }

      let counterbore: { diameter: number; depth: number } | undefined;
      if (values.type === 'counterbore') {
        const cbDia = Number(values.cd);
        const cbDepth = Number(values.ch);
        if (!Number.isFinite(cbDia) || cbDia <= radius * 2 + 1e-6) {
          throw refusal('VALUE', 'Counterbore diameter must be greater than the hole diameter.');
        }
        if (!Number.isFinite(cbDepth) || cbDepth <= 0) {
          throw refusal('VALUE', 'Counterbore depth must be positive.');
        }
        if (depth !== undefined && cbDepth >= depth - 1e-6) {
          const safeMax = Math.max(0.5, Math.floor((depth - 0.5) * 10) / 10);
          throw refusal(
            'VALUE',
            `Counterbore depth (${cbDepth} mm) must be less than the hole depth (${depth} mm). Safe max: ${safeMax} mm.`,
          );
        }
        const bounds = body.mesh.bounds;
        if (bounds) {
          const spanX = bounds.max[0] - bounds.min[0];
          const spanY = bounds.max[1] - bounds.min[1];
          const spanZ = bounds.max[2] - bounds.min[2];
          const n = plane.normal;
          const bodyThickness =
            Math.abs(n[0]) * spanX + Math.abs(n[1]) * spanY + Math.abs(n[2]) * spanZ;
          if (Number.isFinite(bodyThickness) && bodyThickness > 1e-3 && cbDepth >= bodyThickness - 1e-6) {
            const safeMax = Math.max(0.5, Math.floor((bodyThickness - 0.5) * 10) / 10);
            throw refusal(
              'VALUE',
              `Counterbore depth (${cbDepth} mm) exceeds the body thickness (${Math.round(bodyThickness * 100) / 100} mm). Safe max: ${safeMax} mm.`,
            );
          }
        }
        counterbore = { diameter: cbDia, depth: cbDepth };
      }
      const countersink = values.type === 'countersink' ? Number(values.csd) : undefined;
      const countersinkAngle = values.type === 'countersink'
        ? (values.csa === undefined ? 90 : Number(values.csa))
        : undefined;

      const pattern = values.type !== 'blind-drill' && values.pat === 'row'
        ? { count: Number(values.pn ?? 2), step: [Number(values.pa ?? 10), Number(values.pb ?? 0)] as [number, number] }
        : values.type !== 'blind-drill' && values.pat === 'circle'
          ? { count: Number(values.pn ?? 4), about: [Number(values.qa ?? 0), Number(values.qb ?? 0)] as [number, number] }
          : undefined;

      const node: ModelNode = {
        kind: 'hole',
        parent: refOf(body),
        center,
        radius,
        plane,
        ...(depth !== undefined ? { depth } : {}),
        ...(counterbore ? { counterbore } : {}),
        ...(countersink !== undefined ? { countersink, countersinkAngle } : {}),
        ...(values.type === 'tapped' && values.thread ? { thread: String(values.thread) } : {}),
        ...(pattern ? { pattern } : {}),
      };
      const nextDoc = withNode(ctx.doc, node);
      const holeNodeIndex = nextDoc.nodes.length - 1;
      const evaluated = evaluateDoc(nextDoc, 0);
      if (evaluated.ok) {
        const hit = evaluated.bodies.find(b => refOf(b).node === holeNodeIndex);
        if (!hit || (typeof hit.volume === 'number' && !(hit.volume > 1e-9))) {
          throw refusal('HOLE_SIZE', 'The hole removes the entire solid body: reduce the hole diameter so solid material remains.');
        }
      }
      return nextDoc;
    },
  };
}

/** Classifies a unit 3D direction vector to a concise axis tag ('X' | 'Y' | 'Z' | '3D') for localized UI labels (#1470). */
export function formatPickedDirectionTag(dir: Vec3): string {
  const ax = Math.abs(dir[0]), ay = Math.abs(dir[1]), az = Math.abs(dir[2]);
  if (ax > 0.999) return 'X';
  if (ay > 0.999) return 'Y';
  if (az > 0.999) return 'Z';
  return '3D';
}

/**
 * Parses 1-based comma/space-separated instance indices to skip in a linear pattern (e.g. `"2, 5"`).
 * Instance `1` is the original seed body and is never skipped; indices outside `[2..totalCount]` are ignored (#1470).
 */
export function parsePatternSkipIndices(raw: unknown, totalCount: number): number[] {
  if (typeof raw !== 'string' && !Array.isArray(raw)) return [];
  const tokens = Array.isArray(raw)
    ? raw.map(v => String(v))
    : raw.split(/[\s,;]+/);
  const out = new Set<number>();
  for (const tok of tokens) {
    const trimmed = tok.trim();
    if (!trimmed) continue;
    const n = Number(trimmed);
    if (Number.isInteger(n) && n >= 2 && n <= totalCount) {
      out.add(n);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Detects whether `nodes[index]` is part of a consecutive 2-direction linear pattern pair (`primary` -> `secondary`) (#1470). */
export function detect2DLinearPatternPair(
  nodes: readonly ModelNode[],
  index: number,
): { readonly primary: number; readonly secondary: number } | null {
  const cur = nodes[index];
  if (!cur || cur.kind !== 'linear-pattern') return null;
  if (index > 0) {
    const prev = nodes[index - 1];
    if (prev?.kind === 'linear-pattern' && cur.parent.side === 'solid' && cur.parent.node === index - 1) {
      return { primary: index - 1, secondary: index };
    }
  }
  if (index + 1 < nodes.length) {
    const next = nodes[index + 1];
    if (next?.kind === 'linear-pattern' && next.parent.side === 'solid' && next.parent.node === index) {
      return { primary: index, secondary: index + 1 };
    }
  }
  return null;
}

function axisUnitVec(axis: Axis): Vec3 {
  return axis === 'y' ? [0, 1, 0] : axis === 'z' ? [0, 0, 1] : [1, 0, 0];
}

function dominantAxisOf(dir: Vec3): Axis {
  const ax = Math.abs(dir[0]), ay = Math.abs(dir[1]), az = Math.abs(dir[2]);
  if (ax >= ay && ax >= az) return 'x';
  if (ay >= az) return 'y';
  return 'z';
}

function buildSkippedLinearPatternDoc(
  baseDoc: StudioDoc,
  bodyRef: BodyRef,
  params: {
    dir1: Vec3;
    axis1: Axis;
    spacing1: number;
    count1: number;
    dir2: Vec3;
    axis2: Axis;
    spacing2: number;
    count2: number;
    skipSet: ReadonlySet<number>;
    separate: boolean;
    valuesSnapshot: Values;
  },
): StudioDoc {
  const { dir1, spacing1, count1, dir2, spacing2, count2, skipSet, separate, valuesSnapshot } = params;
  const startLen = baseDoc.nodes.length;
  let doc = baseDoc;
  let mergedRef: BodyRef = bodyRef;
  let instanceIdx = 0;
  for (let j = 0; j < count2; j++) {
    for (let i = 0; i < count1; i++) {
      instanceIdx++;
      if (i === 0 && j === 0) continue;
      if (skipSet.has(instanceIdx)) continue;
      const offset: [number, number, number] = [
        dir1[0] * spacing1 * i + dir2[0] * spacing2 * j,
        dir1[1] * spacing1 * i + dir2[1] * spacing2 * j,
        dir1[2] * spacing1 * i + dir2[2] * spacing2 * j,
      ];
      const dup = duplicateBody(doc, bodyRef, offset);
      doc = dup.doc;
      if (!separate) {
        doc = withNode(doc, { kind: 'union', left: mergedRef, right: { node: dup.top, side: 'solid' } });
        mergedRef = { node: doc.nodes.length - 1, side: 'solid' };
      }
    }
  }
  const addedNodes = doc.nodes.length - startLen;
  if (!separate && addedNodes > 0) {
    const lastIdx = doc.nodes.length - 1;
    const lastNode = doc.nodes[lastIdx];
    if (lastNode?.kind === 'union') {
      const nextNodes = doc.nodes.slice();
      nextNodes[lastIdx] = {
        ...lastNode,
        made: {
          command: 'linear-pattern',
          nodes: addedNodes,
          values: { ...valuesSnapshot },
        },
      };
      doc = { ...doc, nodes: nextNodes };
    }
  }
  return doc;
}

/**
 * Wraps `circular-pattern` to unlock:
 *   - Arbitrary count (2..64), arbitrary span (1°..360°), and axis pivot on X, Y, and Z
 *   - Picking any 3D straight edge, circular edge, or cylindrical face as the rotation axis via `onPick`
 *   - Serializes as a SINGLE parametric `circular-pattern` node (never macro-exploding into +13 nodes, #1470)
 */
export function wrapCircularPatternCommand(base: Command): Command {
  return {
    ...base,
    hint: 'Copies of a body round X, Y, Z, or any picked edge/cylinder axis with arbitrary count and span',
    fields(_ctx: Ctx, values: Values): Field[] {
      const hasPicked = Boolean(parseVec3Value(values?.axisDir));
      const axisOptions = [
        { value: 'z', label: 'Z' },
        { value: 'x', label: 'X' },
        { value: 'y', label: 'Y' },
        ...(hasPicked ? [{ value: 'picked', label: String(values?.axisLabel || 'Picked axis') }] : []),
      ];
      return [
        { key: 'axis', label: 'Axis', kind: 'choice', options: axisOptions },
        { key: 'count', label: 'Count', kind: 'count', min: 2, max: 64 },
        { key: 'span', label: 'Spread over', kind: 'deg', min: 1, max: 360, step: 5 },
        { key: 'px', label: 'Axis at X', kind: 'mm', when: v => v.axis === 'z' || v.axis === 'y' },
        { key: 'py', label: 'Axis at Y', kind: 'mm', when: v => v.axis === 'z' || v.axis === 'x' },
        { key: 'pz', label: 'Axis at Z', kind: 'mm', when: v => v.axis === 'x' || v.axis === 'y' },
        { key: 'result', label: 'Result', kind: 'choice', options: [{ value: 'one', label: 'One body' }, { value: 'separate', label: 'Separate bodies' }] },
      ];
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        axis: 'z',
        count: 4,
        span: 360,
        px: 0,
        py: 0,
        pz: 0,
        result: 'one',
        ...baseDefaults,
      };
    },
    steps(_ctx: Ctx, values: Values) {
      if (values.axis === 'picked' && parseVec3Value(values.axisDir)) {
        return [{ label: 'Rotation axis', text: String(values.axisLabel || 'Picked 3D axis'), done: true }];
      }
      return [{ label: 'Rotation axis', text: `World ${String(values.axis || 'z').toUpperCase()} — or click any straight edge / cylinder to pick a custom axis`, done: true }];
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      const locale = loadStudioLocale();
      if (hit.edge) {
        const edge = ctx.bodies[hit.edge.body]?.mesh.edges[hit.edge.edge];
        if (edge?.nativeCircle) {
          const dir = normalizeVec3(edge.nativeCircle.normal);
          if (dir) {
            return {
              ...values,
              axis: 'picked',
              axisOrigin: formatVec3Value(edge.nativeCircle.centre),
              axisDir: formatVec3Value(dir),
              axisLabel: studioT(locale, 'pattern.axis.circularEdge', { dia: r1(edge.nativeCircle.radius * 2) }),
            };
          }
        }
        if (edge?.straight) {
          const dir = normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
          if (dir) {
            return {
              ...values,
              axis: 'picked',
              axisOrigin: formatVec3Value(edge.a),
              axisDir: formatVec3Value(dir),
              axisLabel: studioT(locale, 'pattern.axis.pickedEdge', { dir: formatPickedDirectionTag(dir) }),
            };
          }
        }
      }
      if (hit.face) {
        const face = ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face];
        if (face?.kind === 'curved') {
          const dir = normalizeVec3(face.normal);
          if (dir) {
            return {
              ...values,
              axis: 'picked',
              axisOrigin: formatVec3Value(face.centroid),
              axisDir: formatVec3Value(dir),
              axisLabel: face.radius
                ? studioT(locale, 'pattern.axis.cylinderFace', { dia: r1(face.radius * 2) })
                : studioT(locale, 'pattern.axis.pickedFace', { dir: formatPickedDirectionTag(dir) }),
            };
          }
        }
      }
      return { error: 'Pick a straight edge, circular edge, or cylindrical face to set the rotation axis.' };
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const axisStr = String(values.axis ?? 'z');
      const n = Number(values.count);
      if (!Number.isInteger(n) || n < 2 || n > 64) {
        throw refusal('VALUE', 'Circular pattern Count must be a whole number from 2 to 64.');
      }
      const span = Number(values.span ?? 360);
      if (!Number.isFinite(span) || span <= 0 || span > 360) {
        throw refusal('VALUE', 'Circular pattern Spread over must be between 1° and 360°.');
      }

      if (axisStr === 'z' && base.build) {
        return base.build(ctx, values);
      }

      const selected = oneSelectedBody(ctx);
      if (!selected) throw refusal('VALUE', 'Select one body to pattern.');
      const bodyRef = refOf(selected);
      const step = span >= 360 ? 360 / n : span / (n - 1);
      const normalizedSpan = span >= 360 ? 360 : span;
      const separate = values.result === 'separate';

      if (axisStr === 'x' || axisStr === 'y') {
        const px = Number(values.px ?? 0);
        const py = Number(values.py ?? 0);
        const pz = Number(values.pz ?? 0);
        const pivot: [number, number, number] = axisStr === 'x' ? [0, py, pz] : [px, 0, pz];
        const hasPivot = Math.hypot(pivot[0], pivot[1], pivot[2]) > EPS;
        if (!separate) {
          return withNode(ctx.doc, {
            kind: 'circular-pattern',
            parent: bodyRef,
            axis: axisStr,
            angle: step,
            count: n,
            span: normalizedSpan,
            ...(hasPivot ? { pivot } : {}),
          });
        }
        let doc = ctx.doc;
        for (let c = 1; c < n; c++) {
          const dup = duplicateBody(doc, bodyRef, copy => ({
            kind: 'rotate',
            parent: copy,
            axis: axisStr,
            angle: step * c,
            ...(hasPivot ? { pivot } : {}),
          }));
          doc = dup.doc;
        }
        return doc;
      }

      if (axisStr === 'picked') {
        const origin = parseVec3Value(values.axisOrigin);
        const dir = parseVec3Value(values.axisDir);
        if (!origin || !dir) {
          throw refusal('VALUE', 'Pick a valid straight edge or cylindrical face for the custom rotation axis.');
        }
        const hasOrigin = Math.hypot(origin[0], origin[1], origin[2]) > EPS;
        if (!separate) {
          return withNode(ctx.doc, {
            kind: 'circular-pattern',
            parent: bodyRef,
            axis: dominantAxisOf(dir),
            axisVector: dir,
            angle: step,
            count: n,
            span: normalizedSpan,
            ...(hasOrigin ? { pivot: origin } : {}),
          });
        }
        let doc = ctx.doc;
        for (let c = 1; c < n; c++) {
          const dup = duplicateBody(doc, bodyRef, [0, 0, 0]);
          const rotated = appendArbitraryAxisRotation(dup.doc, { node: dup.top, side: 'solid' }, origin, dir, step * c);
          doc = rotated.doc;
        }
        return doc;
      }

      return base.build!(ctx, values);
    },
  };
}

/**
 * Wraps `linear-pattern` to preserve 2D grid (`count2`, `axis2`, `spacing2`), add arbitrary 3D
 * straight-edge direction picking via `onPick`, and support optional `skipIndices` (#1470).
 */
export function wrapLinearPatternCommand(base: Command): Command {
  return {
    ...base,
    hint: 'Copies of a body in a row, 2D grid, or along any picked 3D straight edge',
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? base.fields(ctx, values) : [];
      const hasPicked = Boolean(parseVec3Value(values?.dirVec));
      const mapped = hasPicked
        ? baseFields.map(field => {
            if (field.key === 'axis' && field.kind === 'choice' && field.options) {
              return {
                ...field,
                options: [...field.options, { value: 'picked', label: String(values?.dirLabel || 'Picked edge') }],
              };
            }
            return field;
          })
        : [...baseFields];
      if (!mapped.some(f => f.key === 'skipIndices')) {
        const resultIdx = mapped.findIndex(f => f.key === 'result');
        const skipField: Field = {
          key: 'skipIndices',
          label: 'Skip instances',
          kind: 'text',
          maxLength: 64,
          optional: true,
          when: v => v.result !== 'join-plate' && v.distanceMode !== 'span',
        };
        if (resultIdx >= 0) mapped.splice(resultIdx, 0, skipField);
        else mapped.push(skipField);
      }
      return mapped;
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        skipIndices: '',
        reverseDir: 'no',
        ...baseDefaults,
      };
    },
    steps(_ctx: Ctx, values: Values) {
      if (values.axis === 'picked' && parseVec3Value(values.dirVec)) {
        return [{ label: 'Direction', text: String(values.dirLabel || 'Picked 3D edge direction'), done: true }];
      }
      return [];
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      if (!hit.edge) return null;
      const edge = ctx.bodies[hit.edge.body]?.mesh.edges[hit.edge.edge];
      if (!edge?.straight) {
        return { error: 'Pick a straight 3D edge to set the linear pattern direction.' };
      }
      const dir = normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
      if (!dir) return { error: 'Picked edge has zero length.' };
      const locale = loadStudioLocale();
      return {
        ...values,
        axis: 'picked',
        dirVec: formatVec3Value(dir),
        dirLabel: studioT(locale, 'pattern.dir.pickedEdge', { dir: formatPickedDirectionTag(dir) }),
        distanceMode: 'spacing',
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      const reversed = values.reverseDir === 'yes';
      if (values.axis !== 'picked') {
        const baseHandles = base.handles ? base.handles(ctx, { ...values, spacing: Math.abs(Number(values.spacing ?? 20)) }) : [];
        if (!reversed) return baseHandles;
        const b = oneSelectedBody(ctx);
        const c: Vec3 | null = b
          ? [
              (b.mesh.bounds.min[0] + b.mesh.bounds.max[0]) / 2,
              (b.mesh.bounds.min[1] + b.mesh.bounds.max[1]) / 2,
              (b.mesh.bounds.min[2] + b.mesh.bounds.max[2]) / 2,
            ]
          : null;
        return baseHandles.map(h => {
          if (h.key !== 'spacing') return h;
          const dir: Vec3 = [h.dir[0] === 0 ? 0 : -h.dir[0], h.dir[1] === 0 ? 0 : -h.dir[1], h.dir[2] === 0 ? 0 : -h.dir[2]];
          const s = Math.abs(Number(values.spacing ?? 20));
          return {
            ...h,
            dir,
            ...(c ? { at: [c[0] + dir[0] * s, c[1] + dir[1] * s, h.at[2]] as Vec3 } : {}),
          };
        });
      }
      const b = oneSelectedBody(ctx);
      const rawDir = parseVec3Value(values.dirVec);
      if (!b || !rawDir) return [];
      const dir: Vec3 = reversed ? [-rawDir[0], -rawDir[1], -rawDir[2]] : rawDir;
      const s = Math.abs(Number(values.spacing ?? 20));
      const c: Vec3 = [
        (b.mesh.bounds.min[0] + b.mesh.bounds.max[0]) / 2,
        (b.mesh.bounds.min[1] + b.mesh.bounds.max[1]) / 2,
        (b.mesh.bounds.min[2] + b.mesh.bounds.max[2]) / 2,
      ];
      return [{
        key: 'spacing',
        at: [c[0] + dir[0] * s, c[1] + dir[1] * s, c[2] + dir[2] * s],
        dir,
      }];
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const n = Number(values.count);
      const n2 = Math.max(1, Math.round(Number(values.count2 ?? 1)));
      const skipList = parsePatternSkipIndices(values.skipIndices, Math.max(1, n) * n2);

      if (skipList.length > 0 && values.result !== 'join-plate' && values.distanceMode !== 'span') {
        const selected = oneSelectedBody(ctx);
        if (!selected) throw refusal('VALUE', 'Select one body to pattern.');
        const s = Number(values.spacing);
        if (!Number.isInteger(n) || n < 2 || n > 24) {
          throw refusal('VALUE', 'Linear pattern Count must be a whole number from 2 to 24.');
        }
        if (!Number.isFinite(s) || s === 0) {
          throw refusal('VALUE', 'Linear pattern Spacing must be a finite nonzero distance.');
        }
        if (n2 > 1 && (!Number.isInteger(n2) || n2 > 20)) {
          throw refusal('VALUE', 'Linear pattern Count 2 must be a whole number from 1 to 20.');
        }
        const s2 = Number(values.spacing2 ?? 20);
        if (n2 > 1 && (!Number.isFinite(s2) || s2 === 0)) {
          throw refusal('VALUE', 'Linear pattern Spacing 2 must be a finite nonzero distance.');
        }
        const dir1: Vec3 = values.axis === 'picked'
          ? (parseVec3Value(values.dirVec) ?? [1, 0, 0])
          : axisUnitVec((values.axis === 'y' || values.axis === 'z' ? values.axis : 'x') as Axis);
        const axis2 = (values.axis2 === 'x' || values.axis2 === 'z' ? values.axis2 : 'y') as Axis;
        const dir2: Vec3 = axisUnitVec(axis2);
        return buildSkippedLinearPatternDoc(ctx.doc, refOf(selected), {
          dir1,
          axis1: dominantAxisOf(dir1),
          spacing1: s,
          count1: n,
          dir2,
          axis2,
          spacing2: s2,
          count2: n2,
          skipSet: new Set(skipList),
          separate: values.result === 'separate',
          valuesSnapshot: {
            axis: String(values.axis ?? 'x'),
            ...(values.dirVec ? { dirVec: String(values.dirVec) } : {}),
            spacing: s,
            count: n,
            count2: n2,
            axis2,
            spacing2: s2,
            skipIndices: skipList.join(', '),
            result: String(values.result ?? 'one'),
          },
        });
      }

      if (values.axis !== 'picked') {
        const rawSpacing = Number(values.spacing);
        const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawSpacing) && rawSpacing < 0);
        const normalizedValues = Number.isFinite(rawSpacing) && rawSpacing < 0
          ? { ...values, spacing: Math.abs(rawSpacing) }
          : values;
        const built = base.build!(ctx, normalizedValues);
        if (!reversed) return built;
        const signDir: Vec3 = values.axis === 'y' ? [0, -1, 0] : values.axis === 'z' ? [0, 0, -1] : [-1, 0, 0];
        const firstNewIdx = ctx.doc.nodes.length;
        const firstNode = built.nodes[firstNewIdx];
        if (firstNode?.kind === 'linear-pattern') {
          const nextNodes = built.nodes.slice();
          nextNodes[firstNewIdx] = { ...firstNode, direction: signDir };
          return { ...built, nodes: nextNodes };
        }
        return built;
      }
      const selected = oneSelectedBody(ctx);
      if (!selected) throw refusal('VALUE', 'Select one body to pattern.');
      const rawDir = parseVec3Value(values.dirVec);
      if (!rawDir) throw refusal('VALUE', 'Pick a straight 3D edge for the custom pattern direction.');
      const rawS = Number(values.spacing);
      const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawS) && rawS < 0);
      const dir: Vec3 = reversed ? [-rawDir[0], -rawDir[1], -rawDir[2]] : rawDir;
      const s = Math.abs(rawS);
      if (!Number.isInteger(n) || n < 2 || n > 24) {
        throw refusal('VALUE', 'Linear pattern Count must be a whole number from 2 to 24.');
      }
      if (!Number.isFinite(s) || s === 0) {
        throw refusal('VALUE', 'Linear pattern Spacing must be a finite nonzero distance.');
      }
      const separate = values.result === 'separate';
      const bodyRef = refOf(selected);
      let doc = withNode(ctx.doc, {
        kind: 'linear-pattern',
        parent: bodyRef,
        axis: dominantAxisOf(dir),
        direction: dir,
        spacing: s,
        count: n,
        ...(separate ? { result: 'separate' as const } : {}),
      });
      if (n2 > 1) {
        const axis2 = (values.axis2 === 'x' || values.axis2 === 'z' ? values.axis2 : 'y') as Axis;
        const s2 = Number(values.spacing2 ?? 20);
        if (!Number.isFinite(s2) || s2 === 0) {
          throw refusal('VALUE', 'Linear pattern Spacing 2 must be a finite nonzero distance.');
        }
        doc = withNode(doc, {
          kind: 'linear-pattern',
          parent: { node: doc.nodes.length - 1, side: 'solid' },
          axis: axis2,
          spacing: s2,
          count: n2,
          ...(separate ? { result: 'separate' as const } : {}),
        });
      }
      return doc;
    },
  };
}

/** Returns true when `nodes[index]` is a linear/circular pattern or a skipped-instance linear pattern group root (#1509). */
export function isPatternHistoryEditTarget(nodes: readonly ModelNode[], index: number): boolean {
  const node = nodes[index];
  if (!node) return false;
  return (
    node.kind === 'linear-pattern'
    || node.kind === 'circular-pattern'
    || (node.kind === 'union' && node.made?.command === 'linear-pattern')
  );
}

/**
 * Resolves all contiguous document node indices belonging to a grouped linear pattern feature
 * (either a 2D `linear-pattern` pair or a skipped-instance `union` macro with `made.command === 'linear-pattern'`).
 * Deleting the grouped timeline chip must remove every returned index atomically (#1509).
 */
export function resolveLinearPatternGroupIndices(nodes: readonly ModelNode[], index: number): number[] {
  const node = nodes[index];
  if (!node) return [];
  const pair = detect2DLinearPatternPair(nodes, index);
  if (pair) {
    return [pair.primary, pair.secondary];
  }
  if (node.kind === 'union' && node.made?.command === 'linear-pattern' && typeof node.made.nodes === 'number' && node.made.nodes > 1) {
    const startIdx = Math.max(0, index - (node.made.nodes - 1));
    const indices: number[] = [];
    for (let k = startIdx; k <= index; k++) indices.push(k);
    return indices;
  }
  return [index];
}

/**
 * Wraps `linear-feature-pattern` so `Flip direction (⇄)` reverses the direction sign (`reverseDir`)
 * while keeping `spacing > 0` (preventing the self-contradictory `"Spacing must be positive"` error #1498).
 */
export function wrapLinearFeaturePatternCommand(base: Command): Command {
  return {
    ...base,
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        reverseDir: 'no',
        ...baseDefaults,
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      const rawSpacing = Number(values.spacing ?? 20);
      const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawSpacing) && rawSpacing < 0);
      const absSpacing = Number.isFinite(rawSpacing) ? Math.abs(rawSpacing) : 20;
      const baseHandles = base.handles ? base.handles(ctx, { ...values, spacing: absSpacing }) : [];
      if (!reversed) return baseHandles;
      const b = oneSelectedBody(ctx);
      const c: Vec3 | null = b
        ? [
            (b.mesh.bounds.min[0] + b.mesh.bounds.max[0]) / 2,
            (b.mesh.bounds.min[1] + b.mesh.bounds.max[1]) / 2,
            b.mesh.bounds.max[2],
          ]
        : null;
      return baseHandles.map(h => {
        if (h.key !== 'spacing') return h;
        const dir: Vec3 = [h.dir[0] === 0 ? 0 : -h.dir[0], h.dir[1] === 0 ? 0 : -h.dir[1], h.dir[2] === 0 ? 0 : -h.dir[2]];
        return {
          ...h,
          dir,
          min: 1,
          ...(c ? { at: [c[0] + dir[0] * absSpacing, c[1] + dir[1] * absSpacing, c[2] + dir[2] * absSpacing] as Vec3 } : {}),
        };
      });
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const rawSpacing = Number(values.spacing);
      const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawSpacing) && rawSpacing < 0);
      const absSpacing = Math.abs(rawSpacing);
      if (!Number.isFinite(rawSpacing) || absSpacing === 0 || absSpacing > 10000) {
        throw refusal('VALUE', 'Spacing must be positive and at most 10000 mm.');
      }
      const built = base.build!(ctx, { ...values, spacing: absSpacing });
      if (!reversed) return built;
      const lastIdx = built.nodes.length - 1;
      const lastNode = built.nodes[lastIdx];
      if (lastNode?.kind === 'linear-feature-pattern') {
        const nextNodes = built.nodes.slice();
        nextNodes[lastIdx] = { ...lastNode, spacing: -absSpacing };
        return { ...built, nodes: nextNodes };
      }
      return built;
    },
  };
}

/**
 * Builds an interactive HUD + 3D Gizmo re-edit command for `linear-pattern` (1D, 2D pair, or
 * skipped-instance `union` with `made.command === 'linear-pattern'`) and `circular-pattern` (#1470, #1509).
 */
export function createPatternHistoryEditCommand(index: number, doc: StudioDoc): Command | null {
  const node = doc.nodes[index];
  if (!node) return null;

  if (node.kind === 'circular-pattern') {
    const raw = editCommand(index, doc.nodes, doc);
    if (!raw) return null;
    const pivot = node.pivot;
    const px = pivot ? dimNumber(pivot[0], doc.parameters) : undefined;
    const py = pivot ? dimNumber(pivot[1], doc.parameters) : undefined;
    const pz = pivot ? dimNumber(pivot[2], doc.parameters) : undefined;
    return {
      ...raw,
      icon: 'cad-pattern-circular',
      defaults: ctx => ({
        ...(raw.defaults ? raw.defaults(ctx) : {}),
        axis: node.axis,
        ...(node.axisVector ? { axisVector: formatVec3Value(node.axisVector) } : {}),
        ...(px !== undefined && Number.isFinite(px) ? { pivotX: px } : {}),
        ...(py !== undefined && Number.isFinite(py) ? { pivotY: py } : {}),
        ...(pz !== undefined && Number.isFinite(pz) ? { pivotZ: pz } : {}),
      }),
    };
  }

  const pair = detect2DLinearPatternPair(doc.nodes, index);
  const madeLinear = node.kind === 'union' && node.made?.command === 'linear-pattern' && node.made.nodes ? node.made : null;
  if (node.kind !== 'linear-pattern' && !madeLinear) return null;

  const is2DOrSkipped = Boolean(pair || madeLinear);
  if (!is2DOrSkipped && node.kind === 'linear-pattern') {
    const raw = editCommand(index, doc.nodes, doc);
    if (!raw) return null;
    const baseAxis = node.axis;
    const baseSpacing = dimNumber(node.spacing, doc.parameters);
    const baseCount = node.count;
    return {
      ...raw,
      icon: 'cad-pattern-linear',
      fields: (_ctx, v) => {
        const baseFields = raw.fields ? [...raw.fields(_ctx, v)] : [];
        if (!baseFields.some(f => f.key === 'count2')) {
          const resultIdx = baseFields.findIndex(f => f.key === 'result');
          const extra: Field[] = [
            { key: 'count2', label: 'Count 2 (1: single row)', kind: 'count', min: 1, max: 20 },
            {
              key: 'axis2',
              label: 'Direction 2',
              kind: 'choice',
              options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }].filter(o => o.value !== String(v?.axis ?? baseAxis)),
              when: vals => Number(vals.count2 ?? 1) > 1,
            },
            { key: 'spacing2', label: 'Spacing 2', kind: 'mm', when: vals => Number(vals.count2 ?? 1) > 1 },
            { key: 'skipIndices', label: 'Skip instances', kind: 'text', maxLength: 64, optional: true },
          ];
          if (resultIdx >= 0) baseFields.splice(resultIdx, 0, ...extra);
          else baseFields.push(...extra);
        }
        return baseFields;
      },
      defaults: ctx => ({
        ...(raw.defaults ? raw.defaults(ctx) : { axis: baseAxis, spacing: baseSpacing, count: baseCount, result: node.result ?? 'one' }),
        count2: 1,
        axis2: baseAxis === 'y' ? 'x' : 'y',
        spacing2: baseSpacing,
        skipIndices: '',
      }),
      handles: (ctx, v) => {
        const body = oneSelectedBody(ctx) ?? ctx.bodies.find(b => refOf(b).node === index) ?? ctx.bodies[0];
        if (!body) return [];
        const c: Vec3 = [
          (body.mesh.bounds.min[0] + body.mesh.bounds.max[0]) / 2,
          (body.mesh.bounds.min[1] + body.mesh.bounds.max[1]) / 2,
          (body.mesh.bounds.min[2] + body.mesh.bounds.max[2]) / 2,
        ];
        const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
        const dir1 = axisUnitVec(axis1);
        const s1 = Number(v.spacing ?? baseSpacing);
        const out: CommandHandle[] = [{ key: 'spacing', at: [c[0] + dir1[0] * s1, c[1] + dir1[1] * s1, c[2] + dir1[2] * s1], dir: dir1 }];
        const n2 = Number(v.count2 ?? 1);
        if (n2 > 1) {
          const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
          const dir2 = axisUnitVec(axis2);
          const s2 = Number(v.spacing2 ?? s1);
          out.push({ key: 'spacing2', at: [c[0] + dir2[0] * s2, c[1] + dir2[1] * s2, c[2] + dir2[2] * s2], dir: dir2 });
        }
        return out;
      },
      build: (ctx, v) => {
        const n1 = Number(v.count);
        const n2 = Math.max(1, Math.round(Number(v.count2 ?? 1)));
        const skipList = parsePatternSkipIndices(v.skipIndices, Math.max(1, n1) * n2);
        if (n2 <= 1 && skipList.length === 0 && raw.build) {
          return raw.build(ctx, v);
        }
        const s1 = Number(v.spacing);
        const s2 = Number(v.spacing2 ?? s1);
        const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
        const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
        const prefix = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, index) };
        const suffix = ctx.doc.nodes.slice(index + 1);
        if (suffix.length > 0) {
          // Only expand in-place safely when at tail; otherwise update primary in place.
          return raw.build ? raw.build(ctx, v) : ctx.doc;
        }
        if (skipList.length > 0) {
          return buildSkippedLinearPatternDoc(prefix, node.parent, {
            dir1: axisUnitVec(axis1),
            axis1,
            spacing1: s1,
            count1: n1,
            dir2: axisUnitVec(axis2),
            axis2,
            spacing2: s2,
            count2: n2,
            skipSet: new Set(skipList),
            separate: v.result === 'separate',
            valuesSnapshot: { ...v, skipIndices: skipList.join(', ') },
          });
        }
        const d1 = withNode(prefix, {
          kind: 'linear-pattern',
          parent: node.parent,
          axis: axis1,
          spacing: s1,
          count: n1,
          ...(v.result === 'separate' ? { result: 'separate' as const } : {}),
        });
        return withNode(d1, {
          kind: 'linear-pattern',
          parent: { node: d1.nodes.length - 1, side: 'solid' },
          axis: axis2,
          spacing: s2,
          count: n2,
          ...(v.result === 'separate' ? { result: 'separate' as const } : {}),
        });
      },
    };
  }

  // Unified 2D Linear Pattern pair OR skipped-instance Linear Pattern editor
  const startIdx = pair ? pair.primary : index - (madeLinear!.nodes! - 1);
  const endIdx = pair ? pair.secondary : index;
  const primaryNode = pair ? (doc.nodes[pair.primary] as Extract<ModelNode, { kind: 'linear-pattern' }>) : null;
  const secondaryNode = pair ? (doc.nodes[pair.secondary] as Extract<ModelNode, { kind: 'linear-pattern' }>) : null;
  const seedRef: BodyRef = primaryNode
    ? primaryNode.parent
    : (() => {
        const firstAdded = doc.nodes[startIdx];
        if (firstAdded && 'parent' in firstAdded && firstAdded.parent) return firstAdded.parent as BodyRef;
        return { node: Math.max(0, startIdx - 1), side: 'solid' };
      })();

  const initAxis1: Axis = primaryNode
    ? primaryNode.axis
    : ((madeLinear?.values?.axis === 'y' || madeLinear?.values?.axis === 'z' ? madeLinear.values.axis : 'x') as Axis);
  const initSpacing1 = primaryNode
    ? dimNumber(primaryNode.spacing, doc.parameters)
    : Number(madeLinear?.values?.spacing ?? 20);
  const initCount1 = primaryNode
    ? primaryNode.count
    : Number(madeLinear?.values?.count ?? 3);
  const initAxis2: Axis = secondaryNode
    ? secondaryNode.axis
    : ((madeLinear?.values?.axis2 === 'x' || madeLinear?.values?.axis2 === 'z' ? madeLinear.values.axis2 : 'y') as Axis);
  const initSpacing2 = secondaryNode
    ? dimNumber(secondaryNode.spacing, doc.parameters)
    : Number(madeLinear?.values?.spacing2 ?? 20);
  const initCount2 = secondaryNode
    ? secondaryNode.count
    : Number(madeLinear?.values?.count2 ?? 1);
  const initSkip = String(madeLinear?.values?.skipIndices ?? '');
  const initResult = String(secondaryNode?.result ?? primaryNode?.result ?? madeLinear?.values?.result ?? 'one');

  return {
    id: 'edit',
    label: 'Linear pattern',
    icon: 'cad-pattern-linear',
    group: 'pattern',
    hint: 'Edit 2D linear pattern directions, counts, spacing, and skipped instances',
    available: () => OK,
    fields: (_ctx, v) => [
      { key: 'axis', label: 'Direction', kind: 'choice', options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }] },
      { key: 'spacing', label: 'Spacing', kind: 'mm' },
      { key: 'count', label: 'Count', kind: 'count', min: 2, max: 24 },
      { key: 'count2', label: 'Count 2 (1: single row)', kind: 'count', min: 1, max: 20 },
      {
        key: 'axis2',
        label: 'Direction 2',
        kind: 'choice',
        options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }].filter(o => o.value !== String(v?.axis ?? initAxis1)),
        when: vals => Number(vals.count2 ?? 1) > 1,
      },
      { key: 'spacing2', label: 'Spacing 2', kind: 'mm', when: vals => Number(vals.count2 ?? 1) > 1 },
      { key: 'skipIndices', label: 'Skip instances', kind: 'text', maxLength: 64, optional: true },
      { key: 'result', label: 'Result', kind: 'choice', options: [{ value: 'one', label: 'One body' }, { value: 'separate', label: 'Separate bodies' }] },
    ],
    defaults: () => ({
      axis: initAxis1,
      spacing: initSpacing1,
      count: initCount1,
      count2: initCount2,
      axis2: initAxis2,
      spacing2: initSpacing2,
      skipIndices: initSkip,
      result: initResult,
    }),
    handles: (ctx, v) => {
      const body = ctx.bodies.find(b => refOf(b).node === endIdx) ?? oneSelectedBody(ctx) ?? ctx.bodies[0];
      if (!body) return [];
      const c: Vec3 = [
        (body.mesh.bounds.min[0] + body.mesh.bounds.max[0]) / 2,
        (body.mesh.bounds.min[1] + body.mesh.bounds.max[1]) / 2,
        (body.mesh.bounds.min[2] + body.mesh.bounds.max[2]) / 2,
      ];
      const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
      const dir1 = axisUnitVec(axis1);
      const s1 = Number(v.spacing ?? initSpacing1);
      const out: CommandHandle[] = [{ key: 'spacing', at: [c[0] + dir1[0] * s1, c[1] + dir1[1] * s1, c[2] + dir1[2] * s1], dir: dir1 }];
      const n2 = Number(v.count2 ?? 1);
      if (n2 > 1) {
        const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
        const dir2 = axisUnitVec(axis2);
        const s2 = Number(v.spacing2 ?? initSpacing2);
        out.push({ key: 'spacing2', at: [c[0] + dir2[0] * s2, c[1] + dir2[1] * s2, c[2] + dir2[2] * s2], dir: dir2 });
      }
      return out;
    },
    build: (ctx, v) => {
      const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
      const s1 = Number(v.spacing);
      const n1 = Number(v.count);
      const n2 = Math.max(1, Math.round(Number(v.count2 ?? 1)));
      const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
      const s2 = Number(v.spacing2 ?? s1);
      if (!Number.isInteger(n1) || n1 < 2 || n1 > 24) {
        throw refusal('VALUE', 'Linear pattern Count must be a whole number from 2 to 24.');
      }
      if (!Number.isFinite(s1) || s1 === 0) {
        throw refusal('VALUE', 'Linear pattern Spacing must be a finite nonzero distance.');
      }
      if (n2 > 1 && (!Number.isInteger(n2) || n2 > 20)) {
        throw refusal('VALUE', 'Linear pattern Count 2 must be a whole number from 1 to 20.');
      }
      if (n2 > 1 && (!Number.isFinite(s2) || s2 === 0)) {
        throw refusal('VALUE', 'Linear pattern Spacing 2 must be a finite nonzero distance.');
      }
      if (n2 > 1 && axis1 === axis2) {
        throw refusal('VALUE', 'Linear pattern Direction 2 must be a different axis from Direction 1.');
      }
      const separate = v.result === 'separate';
      const skipList = parsePatternSkipIndices(v.skipIndices, n1 * n2);
      const hasTail = endIdx < ctx.doc.nodes.length - 1;
      if (hasTail && pair && skipList.length === 0 && n2 > 1) {
        // In-place update preserving downstream node indices
        const nextNodes = ctx.doc.nodes.slice();
        nextNodes[pair.primary] = {
          ...(nextNodes[pair.primary] as Extract<ModelNode, { kind: 'linear-pattern' }>),
          axis: axis1,
          spacing: s1,
          count: n1,
          ...(separate ? { result: 'separate' as const } : { result: undefined }),
        };
        nextNodes[pair.secondary] = {
          ...(nextNodes[pair.secondary] as Extract<ModelNode, { kind: 'linear-pattern' }>),
          axis: axis2,
          spacing: s2,
          count: n2,
          ...(separate ? { result: 'separate' as const } : { result: undefined }),
        };
        return { ...ctx.doc, nodes: nextNodes };
      }
      const prefix: StudioDoc = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, startIdx) };
      if (skipList.length > 0) {
        return buildSkippedLinearPatternDoc(prefix, seedRef, {
          dir1: axisUnitVec(axis1),
          axis1,
          spacing1: s1,
          count1: n1,
          dir2: axisUnitVec(axis2),
          axis2,
          spacing2: s2,
          count2: n2,
          skipSet: new Set(skipList),
          separate,
          valuesSnapshot: { axis: axis1, spacing: s1, count: n1, count2: n2, axis2, spacing2: s2, skipIndices: skipList.join(', '), result: separate ? 'separate' : 'one' },
        });
      }
      const d1 = withNode(prefix, {
        kind: 'linear-pattern',
        parent: seedRef,
        axis: axis1,
        spacing: s1,
        count: n1,
        ...(separate ? { result: 'separate' as const } : {}),
      });
      if (n2 <= 1) return d1;
      return withNode(d1, {
        kind: 'linear-pattern',
        parent: { node: d1.nodes.length - 1, side: 'solid' },
        axis: axis2,
        spacing: s2,
        count: n2,
        ...(separate ? { result: 'separate' as const } : {}),
      });
    },
  };
}

export interface AssociativeConstructionPlaneOption {
  readonly nodeIndex: number;
  readonly value: string;
  readonly label: string;
  readonly origin: Vec3;
  readonly normal: Vec3;
}

/** Lists all evaluated Construction Planes in `doc` for associative Mirror selection (#1173). */
export function listAssociativeConstructionPlanes(doc: StudioDoc): AssociativeConstructionPlaneOption[] {
  const out: AssociativeConstructionPlaneOption[] = [];
  const brepMap = brepsForDoc(doc);
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!isConstructionPlaneNode(node)) continue;
    let evaluated;
    try {
      evaluated = evaluateConstructionPlaneNode(doc, i, undefined, brepMap);
    } catch {
      continue;
    }
    if (!evaluated) continue;
    const normal = normalizeVec3(evaluated.plane.normal);
    if (!normal) continue;
    const kindLabel = node.kind.replace(/-/g, ' ');
    const title = kindLabel[0].toUpperCase() + kindLabel.slice(1);
    out.push({
      nodeIndex: i,
      value: `planeRef:${i}`,
      label: `${title} #${i + 1}`,
      origin: [evaluated.plane.origin[0], evaluated.plane.origin[1], evaluated.plane.origin[2]],
      normal,
    });
  }
  return out;
}

/**
 * Wraps `mirror` to unlock:
 *   - Associative Construction Plane selection (`planeRef:N` for `plane-at-angle`, `midplane`, `offset-plane`, etc.)
 *   - Oblique / tilted planar face picking via `onPick` (no longer restricted to ±X/±Y/±Z)
 *   - Exact analytic reflection across any arbitrary 3D plane `(origin, normal)`
 */
export function wrapMirrorCommand(base: Command): Command {
  return {
    ...base,
    hint: 'A mirrored copy across a world plane, any flat or tilted face, or an associative Construction Plane',
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? base.fields(ctx, values) : [];
      const planes = listAssociativeConstructionPlanes(ctx.doc);
      const hasCustom = Boolean(parseVec3Value(values?.planeNormal));
      return baseFields.map(field => {
        if (field.key === 'plane' && field.kind === 'choice' && field.options) {
          return {
            ...field,
            options: [
              ...field.options,
              ...planes.map(p => ({ value: p.value, label: p.label })),
              ...(hasCustom ? [{ value: 'custom', label: String(values?.planeFace || 'Picked oblique plane') }] : []),
            ],
          };
        }
        if (field.key === 'at') {
          return {
            ...field,
            when: v => {
              const p = String(v.plane ?? 'yz');
              return p === 'yz' || p === 'xz' || p === 'xy';
            },
          };
        }
        return field;
      });
    },
    steps(ctx: Ctx, values: Values) {
      const p = String(values.plane ?? 'yz');
      if (p.startsWith('planeRef:')) {
        const idx = Number(p.slice('planeRef:'.length));
        const match = listAssociativeConstructionPlanes(ctx.doc).find(item => item.nodeIndex === idx);
        return [{
          label: 'Associative plane',
          text: match ? `Linked to ${match.label} — updates with upstream geometry` : `Linked to Construction Plane #${idx + 1}`,
          done: true,
        }];
      }
      if (p === 'custom' && values.planeFace) {
        return [{
          label: 'Associative plane',
          text: `Linked to oblique face ${String(values.planeFace)}`,
          done: true,
        }];
      }
      if (values.planeFace && values.associative === 'face') {
        return [{
          label: 'Associative plane',
          text: `Linked to face ${String(values.planeFace)}`,
          done: true,
        }];
      }
      return base.steps ? base.steps(ctx, values) : [];
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      const face = hit.face ? ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face] : undefined;
      if (!face || face.kind !== 'plane') {
        return { error: 'Pick any flat or tilted planar face to set the mirror plane.' };
      }
      const normal = normalizeVec3(face.normal);
      if (!normal) return { error: 'Picked face has an invalid normal.' };
      const cardinal = classifyCardinalAxis(normal);
      const faceName = face.nativePlaneName ?? face.name;
      if (cardinal) {
        const planeMap: Record<Axis, 'yz' | 'xz' | 'xy'> = { x: 'yz', y: 'xz', z: 'xy' };
        const coordIdx = cardinal.axis === 'x' ? 0 : cardinal.axis === 'y' ? 1 : 2;
        const at = face.nativeAxisPlane ? face.nativeAxisPlane.at : r2(face.centroid[coordIdx]);
        return {
          ...values,
          plane: planeMap[cardinal.axis],
          at,
          planeFace: faceName,
          associative: 'face',
        };
      }
      return {
        ...values,
        plane: 'custom',
        planeOrigin: formatVec3Value(face.centroid),
        planeNormal: formatVec3Value(normal),
        planeFace: faceName,
        associative: 'face',
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      const p = String(values.plane ?? 'yz');
      if (p === 'yz' || p === 'xz' || p === 'xy') {
        return base.handles ? base.handles(ctx, values) : [];
      }
      return [];
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const p = String(values.plane ?? 'yz');
      if (p === 'yz' || p === 'xz' || p === 'xy') {
        if (String(values.result ?? 'combined') === 'separate') {
          const selected = oneSelectedBody(ctx);
          if (!selected) throw refusal('VALUE', 'Select one body to mirror.');
          if (selected.sheet) throw refusal('SHEET_PICK', 'Select a non-sheet body for Separate bodies.');
          const atNum = Number(values.at ?? 0);
          if (!Number.isFinite(atNum)) {
            throw refusal('VALUE', 'Mirror requires an XY, XZ or YZ plane and a finite Plane at coordinate.');
          }
          const axis = p === 'yz' ? 0 : p === 'xz' ? 1 : 2;
          const origin: Vec3 = [0, 0, 0];
          const normal: Vec3 = [0, 0, 0];
          origin[axis] = atNum;
          normal[axis] = 1;
          const startLen = ctx.doc.nodes.length;
          const dup = duplicateBody(ctx.doc, refOf(selected), copy => ({
            kind: 'mirror',
            parent: copy,
            plane: atNum === 0 ? p : { origin, normal },
            keep: false,
          })).doc;
          const addedCount = dup.nodes.length - startLen;
          return {
            ...dup,
            nodes: dup.nodes.map((node, i) =>
              i === dup.nodes.length - 1
                ? {
                    ...node,
                    made: {
                      command: 'mirror',
                      values: { plane: p, at: atNum, result: 'separate' },
                      nodes: addedCount,
                    },
                  }
                : node,
            ),
          };
        }
        return base.build!(ctx, values);
      }

      let origin: Vec3 | null = null;
      let normal: Vec3 | null = null;
      if (p.startsWith('planeRef:')) {
        const idx = Number(p.slice('planeRef:'.length));
        const evaluated = Number.isInteger(idx) ? evaluateConstructionPlaneNode(ctx.doc, idx, undefined, brepsForDoc(ctx.doc)) : null;
        if (!evaluated) {
          throw refusal('VALUE', `Construction Plane #${idx + 1} could not be resolved.`);
        }
        origin = [evaluated.plane.origin[0], evaluated.plane.origin[1], evaluated.plane.origin[2]];
        normal = normalizeVec3(evaluated.plane.normal);
      } else if (p === 'custom') {
        origin = parseVec3Value(values.planeOrigin);
        normal = parseVec3Value(values.planeNormal);
      }
      if (!origin || !normal) {
        throw refusal('VALUE', 'Select a valid Construction Plane or planar face for Mirror.');
      }

      const cardinal = classifyCardinalAxis(normal);
      if (cardinal && base.build) {
        const planeMap: Record<Axis, 'yz' | 'xz' | 'xy'> = { x: 'yz', y: 'xz', z: 'xy' };
        const coordIdx = cardinal.axis === 'x' ? 0 : cardinal.axis === 'y' ? 1 : 2;
        return base.build(ctx, { ...values, plane: planeMap[cardinal.axis], at: origin[coordIdx] });
      }

      const selected = oneSelectedBody(ctx);
      if (!selected) throw refusal('VALUE', 'Select one body to mirror.');
      const bodyRef = refOf(selected);
      const result = String(values.result ?? 'combined');

      if (result === 'reflected') {
        return appendArbitraryPlaneReflection(ctx.doc, bodyRef, origin, normal).doc;
      }
      const dup = duplicateBody(ctx.doc, bodyRef, [0, 0, 0]);
      const reflected = appendArbitraryPlaneReflection(dup.doc, { node: dup.top, side: 'solid' }, origin, normal);
      if (result === 'separate') {
        return reflected.doc;
      }
      return withNode(reflected.doc, { kind: 'union', left: bodyRef, right: reflected.top });
    },
  };
}
