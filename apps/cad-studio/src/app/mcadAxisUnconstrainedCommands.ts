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
  refOf,
  selectedBodies,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';

type CommandHandle = ReturnType<NonNullable<Command['handles']>>[number];
import {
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
import {
  evaluateCurvedHoleFrame,
  projectPointToCurvedHoleValues,
  resolveCurvedFaceHoleSupport,
} from './curvedFaceHole';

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

const DEFAULT_METRIC_FASTENER_ROWS: Readonly<Record<string, { readonly pitch: number; readonly tap: number }>> = {
  M2: { pitch: 0.4, tap: 1.6 },
  'M2.5': { pitch: 0.45, tap: 2.05 },
  M3: { pitch: 0.5, tap: 2.5 },
  M4: { pitch: 0.7, tap: 3.3 },
  M5: { pitch: 0.8, tap: 4.2 },
  M6: { pitch: 1, tap: 5 },
  M8: { pitch: 1.25, tap: 6.8 },
  M10: { pitch: 1.5, tap: 8.5 },
  M12: { pitch: 1.75, tap: 10.2 },
  M16: { pitch: 2, tap: 14 },
  M20: { pitch: 2.5, tap: 17.5 },
};

function resolvedFastenerRows(doc: StudioDoc): Readonly<Record<string, { readonly pitch: number; readonly tap: number }>> {
  const rows = doc.fastenerSizes?.rows;
  if (Array.isArray(rows) && rows.length > 0) {
    const out: Record<string, { readonly pitch: number; readonly tap: number }> = {};
    for (const row of rows) {
      const rec = row as unknown as { readonly size?: string; readonly pitch?: number; readonly tap?: number; readonly tapDrill?: number };
      const tapVal = typeof rec.tap === 'number' ? rec.tap : rec.tapDrill;
      if (typeof rec.size === 'string' && typeof rec.pitch === 'number' && typeof tapVal === 'number') {
        out[rec.size] = { pitch: rec.pitch, tap: tapVal };
      }
    }
    if (Object.keys(out).length > 0) return out;
  }
  return DEFAULT_METRIC_FASTENER_ROWS;
}

function threadOptionsForDoc(doc: StudioDoc): readonly { readonly value: string; readonly label: string }[] {
  return Object.entries(resolvedFastenerRows(doc)).map(([m, s]) => ({
    value: m,
    label: `${m} × ${s.pitch} (drill Ø${s.tap})`,
  }));
}

/**
 * Wraps the base `hole` command to support:
 *   - Direct 1-step placement on cylindrical, conical, and spherical faces via auto-tangent plane (#1193)
 *   - Any oblique/tilted planar face (`face.kind === 'plane'`) via local `(origin, normal, xAxis)` `DocPlane`
 *   - `Blind with drill point` on all faces (`±X`, `±Y`, `±Z`, oblique, and curved)
 *   - Concentric snapping on planar faces & 3D surface re-picking on curved faces via `onPick`
 */
export function wrapHoleCommand(base: Command): Command {
  return {
    ...base,
    hint: 'A round hole into any flat, tilted, cylindrical, conical, or spherical face: through, blind, drill point, counterbore, countersink or tapped',
    available(ctx: Ctx) {
      if (ctx.selection.faces.length !== 1) return base.available(ctx);
      const f = ctx.selection.faces[0];
      const body = ctx.bodies[f.body];
      const face = body?.mesh.faces[f.face];
      if (!body || !face) return base.available(ctx);
      if (body.topology?.kind === 'sheet') return base.available(ctx);
      if (face.kind !== 'plane') {
        return resolveCurvedFaceHoleSupport(ctx) ? OK : base.available(ctx);
      }
      const frame = resolveHolePlaneFrame(face);
      if (!frame) return base.available(ctx);
      return frame.cardinal ? base.available(ctx) : OK;
    },
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane') {
        const curved = resolveCurvedFaceHoleSupport(ctx);
        const cKind = curved?.carrier.kind ?? 'cylinder';
        const angleLabel = cKind === 'sphere' ? 'Azimuth' : 'Angular position';
        const xLabel = cKind === 'sphere' ? 'Offset U' : 'Tangential offset';
        const yLabel = cKind === 'cylinder' ? 'Axial offset' : cKind === 'cone' ? 'Slant offset' : 'Offset V';
        return [
          { key: 'type', label: 'Type', kind: 'choice', options: HOLE_TYPE_ALL_OPTIONS },
          { key: 'd', label: 'Diameter', kind: 'mm', min: 0.5 },
          { key: 'thread', label: 'Thread', kind: 'choice', options: threadOptionsForDoc(ctx.doc), when: v => v.type === 'tapped' },
          { key: 'tend', label: 'Ends', kind: 'choice', options: HOLE_TEND_OPTIONS, when: v => v.type === 'tapped' || v.type === 'counterbore' || v.type === 'countersink' },
          { key: 'depth', label: 'Depth', kind: 'mm', min: 0.5, when: v => v.type === 'blind' || ((v.type === 'tapped' || v.type === 'counterbore' || v.type === 'countersink') && v.tend === 'blind') },
          { key: 'drillDepth', label: 'Cylindrical depth', kind: 'mm', min: 0.5, when: v => v.type === 'blind-drill' },
          { key: 'pointAngle', label: 'Drill point angle', kind: 'deg', min: 60, max: 170, step: 1, when: v => v.type === 'blind-drill' },
          { key: 'csd', label: 'Countersink Ø', kind: 'mm', min: 1, when: v => v.type === 'countersink' },
          { key: 'csa', label: 'Countersink angle', kind: 'deg', min: 30, max: 150, step: 1, when: v => v.type === 'countersink' },
          { key: 'cd', label: 'Counterbore Ø', kind: 'mm', min: 1, when: v => v.type === 'counterbore' },
          { key: 'ch', label: 'Counterbore depth', kind: 'mm', min: 0.5, when: v => v.type === 'counterbore' },
          { key: 'pat', label: 'Copies', kind: 'choice', options: HOLE_PAT_OPTIONS, when: v => v.type !== 'blind-drill' },
          { key: 'pn', label: 'Count', kind: 'count', min: 2, max: 64, when: v => v.type !== 'blind-drill' && v.pat !== 'one' && v.pat !== undefined },
          { key: 'pa', label: 'Step U', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'row' },
          { key: 'pb', label: 'Step V', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'row' },
          { key: 'qa', label: 'Circle centre U', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'circle' },
          { key: 'qb', label: 'Circle centre V', kind: 'mm', when: v => v.type !== 'blind-drill' && v.pat === 'circle' },
          { key: 'angleDeg', label: angleLabel, kind: 'deg', min: -360, max: 360, step: 5 },
          ...(cKind === 'sphere'
            ? [{ key: 'elevationDeg', label: 'Elevation', kind: 'deg' as const, min: -90, max: 90, step: 5 }]
            : []),
          { key: 'y', label: yLabel, kind: 'mm' },
          { key: 'x', label: xLabel, kind: 'mm' },
        ];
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
        { key: 'thread', label: 'Thread', kind: 'choice', options: threadOptionsForDoc(ctx.doc), when: v => v.type === 'tapped' },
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
      if (face && face.kind !== 'plane') {
        const curved = resolveCurvedFaceHoleSupport(ctx);
        const refR = curved
          ? (curved.carrier.kind === 'cone'
              ? Math.max(2, curved.carrier.radius + curved.carrier.sMid * Math.tan(curved.carrier.halfAngle))
              : curved.carrier.radius)
          : 10;
        const d = refR >= 10 ? 8 : Math.max(1, Math.min(8, r1(refR * 0.75)));
        const depth = refR >= 8 ? 6 : Math.max(1, Math.min(6, r1(refR * 0.85)));
        const cd = d === 8 ? 14 : Math.max(d + 2, r1(d * 1.6));
        const csd = d === 8 ? 16 : Math.max(d + 2, r1(d * 1.8));
        const ch = depth >= 6 ? 4 : Math.max(0.5, r1(depth * 0.45));
        return {
          type: 'through',
          d,
          depth,
          drillDepth: depth,
          pointAngle: 118,
          cd,
          ch,
          csd,
          csa: 90,
          thread: 'M6',
          tend: 'through',
          angleDeg: curved?.initial.angleDeg ?? 0,
          elevationDeg: curved?.initial.elevationDeg ?? 0,
          x: curved?.initial.x ?? 0,
          y: curved?.initial.y ?? 0,
          pat: 'one',
          pn: 4,
          pa: 10,
          pb: 0,
          qa: 0,
          qb: 0,
        };
      }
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
    derive(ctx: Ctx, values: Values, changed: readonly string[]): Values {
      const next = base.derive ? base.derive(ctx, values, changed) : values;
      if ((changed.includes('type') || changed.includes('thread')) && next.type === 'tapped') {
        const row = resolvedFastenerRows(ctx.doc)[String(next.thread)];
        if (row && next.d !== row.tap) {
          return { ...next, d: row.tap };
        }
      }
      return next;
    },
    steps(ctx: Ctx, values: Values) {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane') {
        const curved = resolveCurvedFaceHoleSupport(ctx);
        const entryText = curved
          ? `${face.name.split('+')[0]} (auto-tangent plane on ${curved.carrier.kind})`
          : face.name.split('+')[0];
        return [{ label: 'Entry face', text: entryText, done: true }];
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
      if (targetFace && targetFace.kind !== 'plane') {
        const curved = resolveCurvedFaceHoleSupport(ctx);
        if (!curved) return null;
        const rawPoint = (hit as { readonly point?: Vec3 | null }).point;
        let pt: Vec3 | null = null;
        if (Array.isArray(rawPoint) && rawPoint.length === 3 && rawPoint.every(Number.isFinite)) {
          pt = [rawPoint[0], rawPoint[1], rawPoint[2]];
        } else if (hit.vertex) {
          pt = [hit.vertex.at[0], hit.vertex.at[1], hit.vertex.at[2]];
        } else if (hit.edge) {
          const edge = ctx.bodies[hit.edge.body]?.mesh.edges[hit.edge.edge];
          if (edge) {
            pt = edge.nativeCircle
              ? [...edge.nativeCircle.centre]
              : [0.5 * (edge.a[0] + edge.b[0]), 0.5 * (edge.a[1] + edge.b[1]), 0.5 * (edge.a[2] + edge.b[2])];
          }
        } else if (hit.face) {
          const pf = ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face];
          if (pf) pt = [pf.centroid[0], pf.centroid[1], pf.centroid[2]];
        }
        if (!pt) return null;
        const snap =
          typeof ctx.holeSnapStep === 'number' && Number.isFinite(ctx.holeSnapStep) && ctx.holeSnapStep >= 0
            ? ctx.holeSnapStep
            : 0;
        const projected = projectPointToCurvedHoleValues(curved.carrier, pt, curved.face.normal, snap);
        return {
          ...values,
          angleDeg: projected.angleDeg,
          elevationDeg: projected.elevationDeg,
          x: projected.x,
          y: projected.y,
        };
      }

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
      if (face && face.kind !== 'plane') {
        const curved = resolveCurvedFaceHoleSupport(ctx);
        if (!curved) return [];
        const frame = evaluateCurvedHoleFrame(curved, values);
        const u = Number(values.x ?? 0);
        const w = Number(values.y ?? 0);
        const d = Number(values.d ?? 8);
        const centre: Vec3 = [
          frame.origin[0] + frame.uAxis[0] * u + frame.vAxis[0] * w,
          frame.origin[1] + frame.uAxis[1] * u + frame.vAxis[1] * w,
          frame.origin[2] + frame.uAxis[2] * u + frame.vAxis[2] * w,
        ];
        const rim: Vec3 = [
          centre[0] + frame.uAxis[0] * (d / 2),
          centre[1] + frame.uAxis[1] * (d / 2),
          centre[2] + frame.uAxis[2] * (d / 2),
        ];
        const down: Vec3 = [-frame.normal[0], -frame.normal[1], -frame.normal[2]];
        const negU: Vec3 = [-frame.uAxis[0], -frame.uAxis[1], -frame.uAxis[2]];
        const out: CommandHandle[] = [
          { key: 'x', at: centre, dir: [...frame.uAxis], pair: { key: 'y', dir: [...frame.vAxis] } },
          { key: 'd', at: rim, dir: [...frame.uAxis], scale: 2, min: 0.5, step: 0.5 },
        ];
        const addDeep = (key: string, by: number, off = 0) => {
          out.push({
            key,
            at: [
              centre[0] + down[0] * by + frame.uAxis[0] * off,
              centre[1] + down[1] * by + frame.uAxis[1] * off,
              centre[2] + down[2] * by + frame.uAxis[2] * off,
            ],
            dir: [...down],
            min: 0.5,
            step: 0.5,
          });
        };
        if (values.type === 'blind' || ((values.type === 'tapped' || values.type === 'counterbore' || values.type === 'countersink') && values.tend === 'blind')) {
          addDeep('depth', Number(values.depth ?? 6));
        }
        if (values.type === 'blind-drill') {
          addDeep('drillDepth', Number(values.drillDepth ?? 6));
        }
        if (values.type === 'countersink') {
          const csd = Number(values.csd ?? 16);
          out.push({
            key: 'csd',
            at: [
              centre[0] - frame.uAxis[0] * (csd / 2),
              centre[1] - frame.uAxis[1] * (csd / 2),
              centre[2] - frame.uAxis[2] * (csd / 2),
            ],
            dir: negU,
            scale: 2,
            min: 1,
            step: 0.5,
          });
        }
        if (values.type === 'counterbore') {
          const cd = Number(values.cd ?? 14);
          out.push({
            key: 'cd',
            at: [
              centre[0] - frame.uAxis[0] * (cd / 2),
              centre[1] - frame.uAxis[1] * (cd / 2),
              centre[2] - frame.uAxis[2] * (cd / 2),
            ],
            dir: negU,
            scale: 2,
            min: 1,
            step: 0.5,
          });
          addDeep('ch', Number(values.ch ?? 4), -(cd + d) / 4);
        }
        if (curved.carrier.kind === 'cylinder' || curved.carrier.kind === 'cone') {
          const zeroFrame = evaluateCurvedHoleFrame(curved, { ...values, angleDeg: 0 });
          const ax: Vec3 = [curved.carrier.axis[0], curved.carrier.axis[1], curved.carrier.axis[2]];
          const axisCentre: Vec3 = [
            curved.carrier.origin[0] + ax[0] * curved.carrier.sMid,
            curved.carrier.origin[1] + ax[1] * curved.carrier.sMid,
            curved.carrier.origin[2] + ax[2] * curved.carrier.sMid,
          ];
          const rArc = Math.max(
            12,
            Math.hypot(
              zeroFrame.origin[0] - axisCentre[0],
              zeroFrame.origin[1] - axisCentre[1],
              zeroFrame.origin[2] - axisCentre[2],
            ) + 4,
          );
          const radDir: Vec3 =
            curved.carrier.outward === -1
              ? [-zeroFrame.normal[0], -zeroFrame.normal[1], -zeroFrame.normal[2]]
              : [zeroFrame.normal[0], zeroFrame.normal[1], zeroFrame.normal[2]];
          const rLen = Math.hypot(radDir[0], radDir[1], radDir[2]) || 1;
          const from: Vec3 = [
            axisCentre[0] + (radDir[0] / rLen) * rArc,
            axisCentre[1] + (radDir[1] / rLen) * rArc,
            axisCentre[2] + (radDir[2] / rLen) * rArc,
          ];
          out.push({
            key: 'angleDeg',
            at: from,
            dir: ax,
            min: -360,
            max: 360,
            step: 5,
            arc: { centre: axisCentre, axis: ax, from, worldPlane: true },
          });
        }
        return out;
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

      if (face.kind !== 'plane') {
        const curved = resolveCurvedFaceHoleSupport(ctx);
        if (!curved) {
          throw refusal('VALUE', 'Select a flat, cylindrical, conical, or spherical face for the hole.');
        }
        const dia = Number(values.d);
        if (!Number.isFinite(dia) || dia <= 0) {
          throw refusal('VALUE', 'Hole diameter must be greater than 0 mm.');
        }
        const radius = dia / 2;
        if (values.type === 'counterbore' && !(Number(values.cd) > dia)) {
          throw refusal('HOLE_SIZE', 'The counterbore must be wider than the hole.');
        }
        if (values.type === 'countersink' && !(Number(values.csd) > dia)) {
          throw refusal('HOLE_SIZE', 'The countersink must be wider than the hole.');
        }
        const csa = values.csa === undefined ? 90 : Number(values.csa);
        if (values.type === 'countersink' && !(Number.isFinite(csa) && csa > 0 && csa < 180)) {
          throw refusal('HOLE_SIZE', 'The countersink angle must be strictly between 0° and 180°.');
        }
        const cskDepth = values.type === 'countersink' ? (Number(values.csd) - dia) / (2 * Math.tan((csa * Math.PI) / 360)) : 0;
        const blind =
          values.type === 'blind' ||
          ((values.type === 'tapped' || values.type === 'counterbore' || values.type === 'countersink') && values.tend === 'blind');
        if (values.type === 'counterbore') {
          const ch = Number(values.ch);
          if (!Number.isFinite(ch) || ch <= 0) throw refusal('VALUE', 'Counterbore depth must be greater than 0 mm.');
          if (blind && !(Number(values.depth) > ch)) {
            throw refusal('HOLE_SIZE', 'The hole depth must be greater than the counterbore depth.');
          }
        }
        if (values.type === 'countersink' && blind && !(Number(values.depth) > cskDepth)) {
          throw refusal('HOLE_SIZE', `The hole depth must be greater than the ${csa}° countersink depth.`);
        }

        let holeDepth: number | undefined;
        if (values.type === 'blind-drill') {
          if (values.pat !== undefined && values.pat !== 'one') {
            throw refusal('VALUE', 'A blind drill point supports one hole.');
          }
          const drillDepth = Number(values.drillDepth);
          if (!Number.isFinite(drillDepth) || drillDepth <= 0) {
            throw refusal('VALUE', 'Cylindrical depth must be greater than 0 mm.');
          }
          const pointAngle = values.pointAngle === undefined ? 118 : Number(values.pointAngle);
          if (!Number.isFinite(pointAngle) || pointAngle < 60 || pointAngle > 170) {
            throw refusal('VALUE', 'Drill point angle must be between 60° and 170°.');
          }
          holeDepth = r6(drillDepth + drillPointHeight(radius, pointAngle));
        } else if (blind) {
          const dVal = Number(values.depth);
          if (!Number.isFinite(dVal) || dVal <= 0) throw refusal('VALUE', 'Hole depth must be greater than 0 mm.');
          holeDepth = dVal;
        }

        const count = Number(values.pn);
        if (
          values.type !== 'blind-drill' &&
          values.pat !== 'one' &&
          values.pat !== undefined &&
          !(Number.isInteger(count) && count >= 2 && count <= 64)
        ) {
          throw refusal('HOLE_PATTERN', 'Count must be a whole number from 2 to 64. Choose Single for one hole.');
        }
        const rowStep: [number, number] | null =
          values.type !== 'blind-drill' && values.pat === 'row'
            ? [Number(values.pa ?? 10), Number(values.pb ?? 0)]
            : null;
        const circleAbout: [number, number] | null =
          values.type !== 'blind-drill' && values.pat === 'circle'
            ? [Number(values.qa ?? 0), Number(values.qb ?? 0)]
            : null;
        if (rowStep && !(Math.hypot(rowStep[0], rowStep[1]) > dia)) {
          throw refusal('HOLE_PATTERN', 'Row spacing must be longer than the hole diameter.');
        }
        const center: [number, number] = [Number(values.x ?? 0), Number(values.y ?? 0)];
        if (circleAbout && !(Math.hypot(center[0] - circleAbout[0], center[1] - circleAbout[1]) > dia / 2)) {
          throw refusal('HOLE_PATTERN', 'Bolt circle centre must be further than the hole radius from the hole.');
        }
        const pattern = rowStep
          ? { count, step: rowStep }
          : circleAbout
            ? { count, about: circleAbout }
            : undefined;

        const tappedRow = values.type === 'tapped' ? resolvedFastenerRows(ctx.doc)[String(values.thread)] : undefined;
        const threadText =
          values.type === 'tapped' && values.thread
            ? (tappedRow ? `${values.thread}×${tappedRow.pitch}` : String(values.thread))
            : undefined;
        const counterbore =
          values.type === 'counterbore' ? { diameter: Number(values.cd), depth: Number(values.ch) } : undefined;
        const countersink = values.type === 'countersink' ? Number(values.csd) : undefined;

        const frame = evaluateCurvedHoleFrame(curved, values);
        let baseDoc = ctx.doc;
        let tpIdx: number | undefined;
        if (curved.associativeReady && body.ref && curved.faceNames.length > 0) {
          baseDoc = withNode(baseDoc, {
            kind: 'tangent-plane',
            source: { parent: refOf(body), faces: [...curved.faceNames] },
            angleDeg: frame.angleDeg,
            ...(curved.carrier.kind === 'sphere' && Math.abs(frame.elevationDeg) > 1e-9
              ? { elevationDeg: frame.elevationDeg }
              : {}),
          });
          tpIdx = baseDoc.nodes.length - 1;
        }

        const buildHoleWithFromObject = (
          fromObject: { readonly planeRef: number } | { readonly plane: DocPlane },
          depthAdjust = 0,
        ): StudioDoc =>
          withNode(baseDoc, {
            kind: 'hole',
            parent: refOf(body),
            center,
            radius,
            ...(tpIdx !== undefined ? { planeRef: tpIdx } : { plane: frame.plane }),
            fromObject,
            ...(holeDepth !== undefined ? { depth: r6(holeDepth + depthAdjust) } : {}),
            ...(counterbore
              ? {
                  counterbore: {
                    diameter: counterbore.diameter,
                    depth: r6(counterbore.depth + depthAdjust),
                  },
                }
              : {}),
            ...(countersink !== undefined
              ? { countersink, ...(csa !== 90 ? { countersinkAngle: csa } : {}) }
              : {}),
            ...(threadText ? { thread: threadText } : {}),
            ...(pattern ? { pattern } : {}),
          });

        let holeDoc = buildHoleWithFromObject(
          tpIdx !== undefined ? { planeRef: tpIdx } : { plane: frame.plane },
        );

        const isPreview = Boolean((ctx as { readonly preview?: boolean }).preview);
        if (!isPreview) {
          let evaluated = evaluateDoc(holeDoc, 0);
          // Concave inner-bore compatibility shim for pinned SDKs prior to concave sagitta lead-in (#5031):
          if (!evaluated.ok && curved.carrier.outward === -1) {
            const outerCutR = Math.max(
              radius,
              counterbore ? counterbore.diameter / 2 : 0,
              countersink !== undefined ? countersink / 2 : 0,
            );
            const rCarrier =
              curved.carrier.kind === 'cone'
                ? Math.max(2, curved.carrier.radius + curved.carrier.sMid * Math.tan(curved.carrier.halfAngle))
                : curved.carrier.radius;
            const sagitta =
              rCarrier > outerCutR
                ? rCarrier - Math.sqrt(rCarrier * rCarrier - outerCutR * outerCutR)
                : outerCutR;
            const shift = r6(Math.max(0.5, sagitta + 0.35));
            const shiftedPlane: DocPlane = {
              origin: [
                frame.origin[0] + frame.normal[0] * shift,
                frame.origin[1] + frame.normal[1] * shift,
                frame.origin[2] + frame.normal[2] * shift,
              ],
              normal: frame.normal,
              xAxis: frame.uAxis,
            };
            holeDoc = buildHoleWithFromObject({ plane: shiftedPlane }, shift);
            evaluated = evaluateDoc(holeDoc, 0);
          }

          if (!evaluated.ok && evaluated.error.code === 'HOLE_SIZE') {
            throw refusal('HOLE_SIZE', evaluated.error.detail.replace(/^\[HOLE_SIZE\]\s*/, '') || evaluated.error.title);
          }
          if (evaluated.ok) {
            const holeNodeIndex = holeDoc.nodes.length - 1;
            const hit = evaluated.bodies.find(b => refOf(b).node === holeNodeIndex);
            if (!hit || (typeof hit.volume === 'number' && !(hit.volume > 1e-9))) {
              throw refusal('HOLE_SIZE', 'The hole removes the entire solid body: reduce the hole diameter so solid material remains.');
            }
            const sourcePieces = body.pieces ?? 1;
            if ((hit.pieces ?? 1) > sourcePieces) {
              throw refusal('HOLE_SIZE', `The hole diameter splits the solid into ${hit.pieces} disconnected pieces: reduce the diameter or use Split / Extrude Cut to create separate bodies.`);
            }
          }
        }
        return holeDoc;
      }

      const frame = resolveHolePlaneFrame(face);
      if (!frame) throw refusal('VALUE', 'Select a planar or curved face for the hole.');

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

      const counterbore = values.type === 'counterbore'
        ? { diameter: Number(values.cd), depth: Number(values.ch) }
        : undefined;
      const countersink = values.type === 'countersink' ? Number(values.csd) : undefined;
      const countersinkAngle = values.type === 'countersink'
        ? (values.csa === undefined ? 90 : Number(values.csa))
        : undefined;

      const pattern = values.type !== 'blind-drill' && values.pat === 'row'
        ? { count: Number(values.pn ?? 2), step: [Number(values.pa ?? 10), Number(values.pb ?? 0)] as [number, number] }
        : values.type !== 'blind-drill' && values.pat === 'circle'
          ? { count: Number(values.pn ?? 4), about: [Number(values.qa ?? 0), Number(values.qb ?? 0)] as [number, number] }
          : undefined;
      const tappedRow = values.type === 'tapped' ? resolvedFastenerRows(ctx.doc)[String(values.thread)] : undefined;
      const threadText =
        values.type === 'tapped' && values.thread
          ? (tappedRow ? `${values.thread}×${tappedRow.pitch}` : String(values.thread))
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
        ...(threadText ? { thread: threadText } : {}),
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

/**
 * Wraps `circular-pattern` to unlock:
 *   - Arbitrary count (2..64), arbitrary span (1°..360°), and axis pivot on X, Y, and Z
 *   - Picking any 3D straight edge, circular edge, or cylindrical face as the rotation axis via `onPick`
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
              axisLabel: `Circular axis (Ø${r1(edge.nativeCircle.radius * 2)})`,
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
              axisLabel: edge.names[0] ? `Edge ${edge.names[0]}` : 'Picked edge axis',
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
              axisLabel: face.radius ? `Cylinder axis (Ø${r1(face.radius * 2)})` : `Axis (${face.name})`,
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
      const separate = values.result === 'separate';

      if (axisStr === 'x' || axisStr === 'y') {
        const px = Number(values.px ?? 0);
        const py = Number(values.py ?? 0);
        const pz = Number(values.pz ?? 0);
        const pivot: [number, number, number] = axisStr === 'x' ? [0, py, pz] : [px, 0, pz];
        const hasPivot = Math.hypot(pivot[0], pivot[1], pivot[2]) > EPS;
        let doc = ctx.doc;
        let mergedRef: BodyRef = bodyRef;
        for (let c = 1; c < n; c++) {
          const dup = duplicateBody(doc, bodyRef, copy => ({
            kind: 'rotate',
            parent: copy,
            axis: axisStr,
            angle: step * c,
            ...(hasPivot ? { pivot } : {}),
          }));
          doc = dup.doc;
          if (!separate) {
            doc = withNode(doc, { kind: 'union', left: mergedRef, right: { node: dup.top, side: 'solid' } });
            mergedRef = { node: doc.nodes.length - 1, side: 'solid' };
          }
        }
        return doc;
      }

      if (axisStr === 'picked') {
        const origin = parseVec3Value(values.axisOrigin);
        const dir = parseVec3Value(values.axisDir);
        if (!origin || !dir) {
          throw refusal('VALUE', 'Pick a valid straight edge or cylindrical face for the custom rotation axis.');
        }
        let doc = ctx.doc;
        let mergedRef: BodyRef = bodyRef;
        for (let c = 1; c < n; c++) {
          const dup = duplicateBody(doc, bodyRef, [0, 0, 0]);
          const rotated = appendArbitraryAxisRotation(dup.doc, { node: dup.top, side: 'solid' }, origin, dir, step * c);
          doc = rotated.doc;
          if (!separate) {
            doc = withNode(doc, { kind: 'union', left: mergedRef, right: rotated.top });
            mergedRef = { node: doc.nodes.length - 1, side: 'solid' };
          }
        }
        return doc;
      }

      return base.build!(ctx, values);
    },
  };
}

/**
 * Wraps `linear-pattern` to preserve 2D grid (`count2`, `axis2`, `spacing2`) AND add arbitrary 3D
 * straight-edge direction picking via `onPick`.
 */
export function wrapLinearPatternCommand(base: Command): Command {
  return {
    ...base,
    hint: 'Copies of a body in a row, 2D grid, or along any picked 3D straight edge',
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? base.fields(ctx, values) : [];
      const hasPicked = Boolean(parseVec3Value(values?.dirVec));
      if (!hasPicked) return baseFields;
      return baseFields.map(field => {
        if (field.key === 'axis' && field.kind === 'choice' && field.options) {
          return {
            ...field,
            options: [...field.options, { value: 'picked', label: String(values?.dirLabel || 'Picked edge') }],
          };
        }
        return field;
      });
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
      return {
        ...values,
        axis: 'picked',
        dirVec: formatVec3Value(dir),
        dirLabel: edge.names[0] ? `Edge ${edge.names[0]}` : 'Picked edge',
        distanceMode: 'spacing',
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      if (values.axis !== 'picked') return base.handles ? base.handles(ctx, values) : [];
      const b = oneSelectedBody(ctx);
      const dir = parseVec3Value(values.dirVec);
      if (!b || !dir) return [];
      const s = Number(values.spacing ?? 20);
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
      if (values.axis !== 'picked') {
        return base.build!(ctx, values);
      }
      const selected = oneSelectedBody(ctx);
      if (!selected) throw refusal('VALUE', 'Select one body to pattern.');
      const dir = parseVec3Value(values.dirVec);
      if (!dir) throw refusal('VALUE', 'Pick a straight 3D edge for the custom pattern direction.');
      const n = Number(values.count);
      const s = Number(values.spacing);
      if (!Number.isInteger(n) || n < 2 || n > 24) {
        throw refusal('VALUE', 'Linear pattern Count must be a whole number from 2 to 24.');
      }
      if (!Number.isFinite(s) || s === 0) {
        throw refusal('VALUE', 'Linear pattern Spacing must be a finite nonzero distance.');
      }
      const separate = values.result === 'separate';
      const bodyRef = refOf(selected);
      let doc = ctx.doc;
      let mergedRef: BodyRef = bodyRef;
      for (let c = 1; c < n; c++) {
        const offset: [number, number, number] = [dir[0] * s * c, dir[1] * s * c, dir[2] * s * c];
        const dup = duplicateBody(doc, bodyRef, offset);
        doc = dup.doc;
        if (!separate) {
          doc = withNode(doc, { kind: 'union', left: mergedRef, right: { node: dup.top, side: 'solid' } });
          mergedRef = { node: doc.nodes.length - 1, side: 'solid' };
        }
      }
      const n2 = Number(values.count2 ?? 1);
      if (n2 > 1) {
        const axis2 = String(values.axis2 ?? 'y') as Axis;
        const s2 = Number(values.spacing2 ?? 20);
        if (!Number.isFinite(s2) || s2 === 0) {
          throw refusal('VALUE', 'Linear pattern Spacing 2 must be a finite nonzero distance.');
        }
        if (!separate) {
          doc = withNode(doc, {
            kind: 'linear-pattern',
            parent: mergedRef,
            axis: axis2,
            spacing: s2,
            count: n2,
          });
        }
      }
      return doc;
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
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!isConstructionPlaneNode(node)) continue;
    const evaluated = evaluateConstructionPlaneNode(doc, i);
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
        return base.build!(ctx, values);
      }

      let origin: Vec3 | null = null;
      let normal: Vec3 | null = null;
      if (p.startsWith('planeRef:')) {
        const idx = Number(p.slice('planeRef:'.length));
        const evaluated = Number.isInteger(idx) ? evaluateConstructionPlaneNode(ctx.doc, idx) : null;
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
