import {
  refOf,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import {
  dimNumber,
  withNode,
  type Axis,
  type DocPlane,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  evaluateDoc,
  refusal,
  type Vec3,
} from '@barocss/cad-model/engine';
import {
  EPS,
  OK,
  dot3,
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
