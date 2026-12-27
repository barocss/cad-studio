import {
  refOf,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import {
  dimNumber,
  isConstructionPlaneNode,
  withNode,
  type Axis,
  type DocPlane,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  cross,
  evaluateConstructionPlaneNode,
  evaluateDoc,
  refusal,
  type BodyResult,
  type Vec3,
} from '@barocss/cad-model/engine';
import { brepsForDoc } from '../../viewport/constructionPlaneGeometry';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import { applyPlanarHoleTilt } from '../holePlaneAngleEdit';
import {
  EPS,
  OK,
  dot3,
  normalizeVec3,
  r1,
  r2,
  r6,
  resolveHolePlaneFrame,
  type CommandHandle,
} from './axisMathHelpers';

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

interface ConstructionPlaneHoleOption {
  readonly nodeIndex: number;
  readonly value: string;
  readonly label: string;
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly xAxis: Vec3;
  readonly yAxis: Vec3;
}

function listHoleConstructionPlanes(doc: StudioDoc): ConstructionPlaneHoleOption[] {
  const out: ConstructionPlaneHoleOption[] = [];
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
    const xAxis = normalizeVec3(evaluated.plane.xAxis);
    if (!normal || !xAxis) continue;
    const yAxis = normalizeVec3(cross(normal, xAxis));
    if (!yAxis) continue;
    const kindLabel = node.kind.replace(/-/g, ' ');
    const title = kindLabel[0].toUpperCase() + kindLabel.slice(1);
    out.push({
      nodeIndex: i,
      value: `planeRef:${i}`,
      label: `${title} #${i + 1}`,
      origin: [evaluated.plane.origin[0], evaluated.plane.origin[1], evaluated.plane.origin[2]],
      normal,
      xAxis,
      yAxis,
    });
  }
  return out;
}

function resolveHoleTargetBody(ctx: Ctx): BodyResult | undefined {
  if (ctx.selection.faces.length === 1) {
    return ctx.bodies[ctx.selection.faces[0].body];
  }
  if (ctx.selection.bodies.length === 1) {
    const b = ctx.bodies[ctx.selection.bodies[0]];
    if (b && b.topology?.kind !== 'sheet') return b;
  }
  return ctx.bodies.find(b => b.topology?.kind !== 'sheet');
}

function resolveConstructionPlaneOption(
  doc: StudioDoc,
  values?: Values,
): ConstructionPlaneHoleOption | null {
  const planes = listHoleConstructionPlanes(doc);
  if (planes.length === 0) return null;
  const refVal = typeof values?.planeRef === 'string' ? values.planeRef : '';
  return planes.find(p => p.value === refVal) ?? planes[planes.length - 1] ?? null;
}

function assertHoleLeavesSolidMaterial(
  nextDoc: StudioDoc,
  holeNodeIndex: number,
  body: BodyResult,
  normal: Vec3,
): void {
  const evaluated = evaluateDoc(nextDoc, 0);
  if (!evaluated.ok) return;
  const hit = evaluated.bodies.find(b => refOf(b).node === holeNodeIndex);
  if (!hit || (typeof hit.volume === 'number' && !(hit.volume > 1e-9))) {
    let safeHint = '';
    const bounds = body.mesh.bounds;
    if (bounds) {
      const spanX = bounds.max[0] - bounds.min[0];
      const spanY = bounds.max[1] - bounds.min[1];
      const spanZ = bounds.max[2] - bounds.min[2];
      const ax = Math.abs(normal[0]);
      const ay = Math.abs(normal[1]);
      const az = Math.abs(normal[2]);
      const transverseMin =
        az >= ax && az >= ay
          ? Math.min(spanX, spanY)
          : ax >= ay && ax >= az
            ? Math.min(spanY, spanZ)
            : Math.min(spanX, spanZ);
      if (Number.isFinite(transverseMin) && transverseMin > 1) {
        const safeMax = Math.max(0.5, Math.floor((transverseMin - 1) * 10) / 10);
        safeHint = ` Safe max: ${safeMax} mm.`;
      }
    }
    throw refusal(
      'HOLE_SIZE',
      `The hole removes the entire solid body: reduce the hole diameter so solid material remains.${safeHint}`,
    );
  }
}

/**
 * Wraps the base `hole` command to support:
 *   - Any oblique/tilted planar face (`face.kind === 'plane'`) via local `(origin, normal, xAxis)` `DocPlane`
 *   - Construction planes (`plane-at-angle`, `offset-plane`, `midplane`) as direct entry planes (#1585)
 *   - Planar hole axis tilt (`tiltX`, `tiltY`) and counterbore/countersink/pattern 3D handles (#1585)
 *   - `Blind with drill point` on all faces (`±X`, `±Y`, `±Z`, and oblique)
 *   - Concentric snapping via `onPick` when clicking a circular edge or cylindrical face
 */
export function wrapHoleCommand(base: Command): Command {
  return {
    ...base,
    hint: 'A round hole into any planar face, cylindrical side face, or construction plane: through, blind, drill point, counterbore, countersink, or tapped (supports tilt and concentric snap)',
    available(ctx: Ctx) {
      if (ctx.selection.faces.length === 1) {
        const f = ctx.selection.faces[0];
        const body = ctx.bodies[f.body];
        const face = body?.mesh.faces[f.face];
        if (!body || !face) return base.available(ctx);
        if (body.topology?.kind === 'sheet') return base.available(ctx);
        if (face.kind !== 'plane') return base.available(ctx);
        const frame = resolveHolePlaneFrame(face);
        if (!frame) return base.available(ctx);
        return frame.cardinal ? base.available(ctx) : OK;
      }
      // Allow direct entry on a Construction Plane (e.g. Plane at Angle 45°) when a solid body exists (#1585).
      const targetBody = resolveHoleTargetBody(ctx);
      if (targetBody && listHoleConstructionPlanes(ctx.doc).length > 0) {
        return OK;
      }
      const res = base.available(ctx);
      if (!res.ok) {
        return {
          ok: false,
          reason: 'Select a planar face, cylindrical face, or construction plane where the hole goes in.',
        };
      }
      return res;
    },
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.fields) {
        return base.fields(ctx, values);
      }
      const frame = face ? resolveHolePlaneFrame(face) : null;
      const tiltFields: readonly Field[] = [
        { key: 'tiltX', label: 'Tilt X', kind: 'deg', min: -60, max: 60, step: 1 },
        { key: 'tiltY', label: 'Tilt Y', kind: 'deg', min: -60, max: 60, step: 1 },
      ];
      if (frame?.cardinal && base.fields) {
        const baseFields = base.fields(ctx, values).map(field =>
          field.key === 'type' ? { ...field, options: HOLE_TYPE_ALL_OPTIONS } : field,
        );
        const missingTilt = tiltFields.filter(tf => !baseFields.some(f => f.key === tf.key));
        return [...baseFields, ...missingTilt];
      }
      const constructionPlanes = !face ? listHoleConstructionPlanes(ctx.doc) : [];
      const planeChoiceField: readonly Field[] = constructionPlanes.length > 0
        ? [{
            key: 'planeRef',
            label: 'Reference plane',
            kind: 'choice',
            options: constructionPlanes.map(p => ({ value: p.value, label: p.label })),
          }]
        : [];
      return [
        ...planeChoiceField,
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
        ...tiltFields,
      ];
    },
    defaults(ctx: Ctx): Values {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.defaults) return base.defaults(ctx);
      const frame = face ? resolveHolePlaneFrame(face) : null;
      if (frame?.cardinal && base.defaults) {
        return { ...base.defaults(ctx), tiltX: 0, tiltY: 0 };
      }
      const cp = !face ? resolveConstructionPlaneOption(ctx.doc) : null;
      const activeFrame = frame ?? cp;
      let u = 0;
      let v = 0;
      if (activeFrame && ctx.pick) {
        const rel: Vec3 = [ctx.pick[0] - activeFrame.origin[0], ctx.pick[1] - activeFrame.origin[1], ctx.pick[2] - activeFrame.origin[2]];
        u = r1(dot3(rel, activeFrame.xAxis));
        v = r1(dot3(rel, activeFrame.yAxis));
      } else if (cp) {
        const targetBody = resolveHoleTargetBody(ctx);
        if (targetBody?.mesh.bounds) {
          const { min, max } = targetBody.mesh.bounds;
          const bc: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
          const rel: Vec3 = [bc[0] - cp.origin[0], bc[1] - cp.origin[1], bc[2] - cp.origin[2]];
          u = r1(dot3(rel, cp.xAxis));
          v = r1(dot3(rel, cp.yAxis));
        }
      }
      return {
        ...(cp ? { planeRef: cp.value } : {}),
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
        tiltX: 0,
        tiltY: 0,
      };
    },
    steps(ctx: Ctx, values: Values) {
      const f = ctx.selection.faces[0];
      const face = f ? ctx.bodies[f.body]?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.steps) {
        return base.steps(ctx, values);
      }
      const frame = face ? resolveHolePlaneFrame(face) : null;
      const cp = !face ? resolveConstructionPlaneOption(ctx.doc, values) : null;
      const baseSteps = frame?.cardinal && base.steps
        ? base.steps(ctx, values)
        : cp
          ? [{ label: 'Entry plane', text: cp.label, done: true }]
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
      const faceFrame = face ? resolveHolePlaneFrame(face) : null;
      const cp = !face ? resolveConstructionPlaneOption(ctx.doc, values) : null;
      const activeFrame = faceFrame ?? cp;
      if (!activeFrame) return [];

      const out: CommandHandle[] = faceFrame?.cardinal && base.handles
        ? [...base.handles(ctx, values)]
        : [];
      const u = Number(values.x ?? 0);
      const v = Number(values.y ?? 0);
      const d = Number(values.d ?? 8);
      const centre: Vec3 = faceFrame?.cardinal
        ? (() => {
            const [a, b] = HOLE_CARDINAL_AXES[faceFrame.cardinal.axis];
            const pt: Vec3 = [faceFrame.origin[0], faceFrame.origin[1], faceFrame.origin[2]];
            pt[a] = u;
            pt[b] = v;
            return pt;
          })()
        : [
            activeFrame.origin[0] + activeFrame.xAxis[0] * u + activeFrame.yAxis[0] * v,
            activeFrame.origin[1] + activeFrame.xAxis[1] * u + activeFrame.yAxis[1] * v,
            activeFrame.origin[2] + activeFrame.xAxis[2] * u + activeFrame.yAxis[2] * v,
          ];
      const down: Vec3 = [-activeFrame.normal[0], -activeFrame.normal[1], -activeFrame.normal[2]];

      if (out.length === 0) {
        const rim: Vec3 = [
          centre[0] + activeFrame.xAxis[0] * (d / 2),
          centre[1] + activeFrame.xAxis[1] * (d / 2),
          centre[2] + activeFrame.xAxis[2] * (d / 2),
        ];
        out.push(
          { key: 'x', at: centre, dir: activeFrame.xAxis, pair: { key: 'y', dir: activeFrame.yAxis } },
          { key: 'd', at: rim, dir: activeFrame.xAxis, scale: 2, min: 0.5, step: 0.5 },
        );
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
      }

      // Add Counterbore / Countersink / Pattern 3D handles (#1585).
      if (values.type === 'counterbore') {
        const cd = Number(values.cd ?? d + 4);
        const ch = Number(values.ch ?? 3);
        if (Number.isFinite(cd) && !out.some(h => h.key === 'cd')) {
          out.push({
            key: 'cd',
            at: [
              centre[0] + activeFrame.yAxis[0] * (cd / 2),
              centre[1] + activeFrame.yAxis[1] * (cd / 2),
              centre[2] + activeFrame.yAxis[2] * (cd / 2),
            ],
            dir: activeFrame.yAxis,
            scale: 2,
            min: 1,
            step: 0.5,
          });
        }
        if (Number.isFinite(ch) && !out.some(h => h.key === 'ch')) {
          out.push({
            key: 'ch',
            at: [
              centre[0] + activeFrame.yAxis[0] * (cd / 2) + down[0] * ch,
              centre[1] + activeFrame.yAxis[1] * (cd / 2) + down[1] * ch,
              centre[2] + activeFrame.yAxis[2] * (cd / 2) + down[2] * ch,
            ],
            dir: down,
            min: 0.5,
            step: 0.5,
          });
        }
      }
      if (values.type === 'countersink') {
        const csd = Number(values.csd ?? d + 4);
        if (Number.isFinite(csd) && !out.some(h => h.key === 'csd')) {
          out.push({
            key: 'csd',
            at: [
              centre[0] + activeFrame.yAxis[0] * (csd / 2),
              centre[1] + activeFrame.yAxis[1] * (csd / 2),
              centre[2] + activeFrame.yAxis[2] * (csd / 2),
            ],
            dir: activeFrame.yAxis,
            scale: 2,
            min: 1,
            step: 0.5,
          });
        }
      }
      if (values.type !== 'blind-drill' && values.pat === 'row') {
        const pa = Number(values.pa ?? 10);
        const pb = Number(values.pb ?? 0);
        if (!out.some(h => h.key === 'pa')) {
          out.push({
            key: 'pa',
            at: [
              centre[0] + activeFrame.xAxis[0] * pa + activeFrame.yAxis[0] * pb,
              centre[1] + activeFrame.xAxis[1] * pa + activeFrame.yAxis[1] * pb,
              centre[2] + activeFrame.xAxis[2] * pa + activeFrame.yAxis[2] * pb,
            ],
            dir: activeFrame.xAxis,
            pair: { key: 'pb', dir: activeFrame.yAxis },
          });
        }
      }
      if (values.type !== 'blind-drill' && values.pat === 'circle') {
        const qa = Number(values.qa ?? 0);
        const qb = Number(values.qb ?? 0);
        if (!out.some(h => h.key === 'qa')) {
          const boltCenter: Vec3 = faceFrame?.cardinal
            ? (() => {
                const [a, b] = HOLE_CARDINAL_AXES[faceFrame.cardinal.axis];
                const pt: Vec3 = [faceFrame.origin[0], faceFrame.origin[1], faceFrame.origin[2]];
                pt[a] = qa;
                pt[b] = qb;
                return pt;
              })()
            : [
                activeFrame.origin[0] + activeFrame.xAxis[0] * qa + activeFrame.yAxis[0] * qb,
                activeFrame.origin[1] + activeFrame.xAxis[1] * qa + activeFrame.yAxis[1] * qb,
                activeFrame.origin[2] + activeFrame.xAxis[2] * qa + activeFrame.yAxis[2] * qb,
              ];
          out.push({
            key: 'qa',
            at: boltCenter,
            dir: activeFrame.xAxis,
            pair: { key: 'qb', dir: activeFrame.yAxis },
          });
        }
      }
      return out;
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const f = ctx.selection.faces[0];
      const body = f ? ctx.bodies[f.body] : resolveHoleTargetBody(ctx);
      const face = f ? body?.mesh.faces[f.face] : undefined;
      if (face && face.kind !== 'plane' && base.build) {
        return base.build(ctx, values);
      }
      if (!body) throw refusal('VALUE', 'Select a planar face, cylindrical face, or construction plane on a solid body.');
      const faceFrame = face ? resolveHolePlaneFrame(face) : null;
      const cp = !face ? resolveConstructionPlaneOption(ctx.doc, values) : null;
      const activeFrame = faceFrame ?? cp;
      if (!activeFrame) throw refusal('VALUE', 'Select a planar face, cylindrical face, or construction plane for the hole.');

      // Guard counterbore depth against body thickness and blind hole depth on ALL planar faces
      // (both cardinal ±X/±Y/±Z and tilted faces) so oversized depths never pass silently (#1355).
      if (values.type === 'counterbore') {
        const dCheck = Number(values.d);
        const cbDia = Number(values.cd);
        const cbDepth = Number(values.ch);
        if (!Number.isFinite(cbDia) || (Number.isFinite(dCheck) && cbDia <= dCheck + 1e-6)) {
          throw refusal('VALUE', studioT(loadStudioLocale(), 'hud.hole.validation.counterboreWider'));
        }
        if (!Number.isFinite(cbDepth) || cbDepth <= 0) {
          throw refusal('VALUE', studioT(loadStudioLocale(), 'hud.hole.validation.counterboreDepthPositive'));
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
          const n = activeFrame.normal;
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

      const tiltX = Number(values.tiltX ?? 0);
      const tiltY = Number(values.tiltY ?? 0);
      const hasTilt = (Number.isFinite(tiltX) && Math.abs(tiltX) >= 1e-6) || (Number.isFinite(tiltY) && Math.abs(tiltY) >= 1e-6);
      const isLegacyTopDrill = faceFrame?.cardinal?.axis === 'z' && faceFrame.cardinal.side === 'max';
      if (faceFrame?.cardinal && !hasTilt && (values.type !== 'blind-drill' || isLegacyTopDrill) && base.build) {
        const nextDoc = base.build(ctx, values);
        const holeNodeIndex = nextDoc.nodes.length - 1;
        if (holeNodeIndex >= 0 && nextDoc.nodes[holeNodeIndex]?.kind === 'hole') {
          assertHoleLeavesSolidMaterial(nextDoc, holeNodeIndex, body, activeFrame.normal);
        }
        return nextDoc;
      }

      const d = Number(values.d);
      if (!Number.isFinite(d) || d <= 0) {
        throw refusal('VALUE', 'Hole diameter must be a positive number.');
      }
      const radius = d / 2;
      const x = Number(values.x ?? 0);
      const y = Number(values.y ?? 0);
      let plane: DocPlane = {
        origin: activeFrame.origin,
        normal: activeFrame.normal,
        xAxis: activeFrame.xAxis,
      };

      let center: [number, number] = [x, y];
      if (faceFrame?.cardinal) {
        // Map cardinal world coordinates (e.g. [y, z] for X face) into local (u, v) on `plane`
        const [a, b] = HOLE_CARDINAL_AXES[faceFrame.cardinal.axis];
        const pt: Vec3 = [faceFrame.origin[0], faceFrame.origin[1], faceFrame.origin[2]];
        pt[a] = x;
        pt[b] = y;
        const rel: Vec3 = [pt[0] - faceFrame.origin[0], pt[1] - faceFrame.origin[1], pt[2] - faceFrame.origin[2]];
        center = [r6(dot3(rel, faceFrame.xAxis)), r6(dot3(rel, faceFrame.yAxis))];
      }

      if (hasTilt) {
        // Anchor the tilted plane at the hole center so the entry point stays fixed while the drill axis tilts (#1585).
        const yAx = activeFrame.yAxis;
        const holeOrigin: Vec3 = [
          r6(activeFrame.origin[0] + activeFrame.xAxis[0] * center[0] + yAx[0] * center[1]),
          r6(activeFrame.origin[1] + activeFrame.xAxis[1] * center[0] + yAx[1] * center[1]),
          r6(activeFrame.origin[2] + activeFrame.xAxis[2] * center[0] + yAx[2] * center[1]),
        ];
        plane = applyPlanarHoleTilt({ origin: holeOrigin, normal: plane.normal, xAxis: plane.xAxis }, tiltX, tiltY);
        center = [0, 0];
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
          throw refusal('VALUE', studioT(loadStudioLocale(), 'hud.hole.validation.counterboreWider'));
        }
        if (!Number.isFinite(cbDepth) || cbDepth <= 0) {
          throw refusal('VALUE', studioT(loadStudioLocale(), 'hud.hole.validation.counterboreDepthPositive'));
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
      assertHoleLeavesSolidMaterial(nextDoc, holeNodeIndex, body, plane.normal);
      return nextDoc;
    },
  };
}
