import {
  commands,
  extrudeProfile,
  revolveCommand,
  selectedBodies,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import { CadNumericPolicy } from '@barocss/cad';
import { ribAttachment } from '@barocss/cad-model/app/attachedRibCommand';
import { refOf } from '@barocss/cad-model/app/bodyRef';
import { withNode } from '@barocss/cad-model/doc/graph';
import { refusal } from '@barocss/cad-model/engine/refusal';
import { isCombineCommandId, wrapCombineCommand } from './combineCommand';
import type { SketchNode } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';

const EPS = 1e-4;
const TWO_PI = Math.PI * 2;
const CARDINAL_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2] as const;

function curvedFaceRefusal(locale: StudioLocale = loadStudioLocale()): string {
  return studioT(locale, 'revolve.err.curvedFace');
}

function needProfileOrFaceRefusal(locale: StudioLocale = loadStudioLocale()): string {
  return studioT(locale, 'revolve.err.needProfileOrFace');
}

function revolveOpWithIntersect(locale: StudioLocale = loadStudioLocale()): readonly { value: string; label: string }[] {
  return [
    { value: 'join', label: studioT(locale, 'revolve.op.join') },
    { value: 'new', label: studioT(locale, 'revolve.op.new') },
    { value: 'cut', label: studioT(locale, 'revolve.op.cut') },
    { value: 'intersect', label: studioT(locale, 'revolve.op.intersect') },
  ];
}

type LoopSeg = NonNullable<Extract<SketchNode, { profile: 'loop' }>['segments']>[number];

interface LoopBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

function normAngle(theta: number): number {
  const m = theta % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

function angleOnArc(theta: number, startAngle: number, endAngle: number, ccw: boolean): boolean {
  const s = normAngle(startAngle);
  const e = normAngle(endAngle);
  const t = normAngle(theta);
  if (ccw) {
    const sweep = e >= s ? e - s : TWO_PI - (s - e);
    const delta = t >= s ? t - s : TWO_PI - (s - t);
    return delta > 1e-9 && delta < sweep - 1e-9;
  }
  const sweep = s >= e ? s - e : TWO_PI - (e - s);
  const delta = s >= t ? s - t : TWO_PI - (t - s);
  return delta > 1e-9 && delta < sweep - 1e-9;
}

function num(v: unknown): number {
  return typeof v === 'number' ? v : Number(v);
}

function analyticLoopBounds(segments: readonly LoopSeg[]): LoopBounds | null {
  if (!segments.length) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const next = segments[(i + 1) % segments.length];
    const sx = num(seg.start[0]);
    const sy = num(seg.start[1]);
    const nx = num(next.start[0]);
    const ny = num(next.start[1]);
    include(sx, sy);
    include(nx, ny);
    if (seg.kind === 'arc') {
      const cx = num(seg.center[0]);
      const cy = num(seg.center[1]);
      const r = Math.hypot(sx - cx, sy - cy);
      if (r <= 1e-9) continue;
      const fullCircle = segments.length === 1 || Math.hypot(nx - sx, ny - sy) <= 1e-6;
      if (fullCircle) {
        include(cx - r, cy);
        include(cx + r, cy);
        include(cx, cy - r);
        include(cx, cy + r);
      } else {
        const a0 = Math.atan2(sy - cy, sx - cx);
        const a1 = Math.atan2(ny - cy, nx - cx);
        const ccw = seg.direction !== 'cw';
        for (const cardinal of CARDINAL_ANGLES) {
          if (angleOnArc(cardinal, a0, a1, ccw)) {
            include(cx + r * Math.cos(cardinal), cy + r * Math.sin(cardinal));
          }
        }
      }
    } else if ('cp1' in seg && 'cp2' in seg && Array.isArray(seg.cp1) && Array.isArray(seg.cp2)) {
      include(num(seg.cp1[0]), num(seg.cp1[1]));
      include(num(seg.cp2[0]), num(seg.cp2[1]));
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { minX, maxX, minY, maxY };
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * Compute a safe non-self-intersecting default revolution axis for an extracted planar face profile:
 * - Prefers the longest straight outer boundary edge lying strictly on an extreme bound
 *   (`x = minX`, `x = maxX`, `y = minY`, or `y = maxY`) so the entire face sits in one half-plane
 *   and hinges cleanly without pinching or self-intersection.
 * - Falls back to a strictly exterior offset Y-axis (`minX - pad`) for circular / fully curved caps.
 */
export function safeFaceRevolveAxis(node: SketchNode): Values {
  if (node.profile === 'loop' && Array.isArray(node.segments) && node.segments.length > 0) {
    const segments = node.segments;
    const bounds = analyticLoopBounds(segments);
    if (bounds) {
      let best: { ox: number; oy: number; dx: number; dy: number; len: number; priority: number } | null = null;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (seg.kind !== 'line') continue;
        const ax = num(seg.start[0]);
        const ay = num(seg.start[1]);
        const bx = num(segments[(i + 1) % segments.length].start[0]);
        const by = num(segments[(i + 1) % segments.length].start[1]);
        const dx = bx - ax;
        const dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len <= EPS) continue;
        const onMinX = Math.abs(ax - bounds.minX) <= EPS && Math.abs(bx - bounds.minX) <= EPS;
        const onMaxX = Math.abs(ax - bounds.maxX) <= EPS && Math.abs(bx - bounds.maxX) <= EPS;
        const onMinY = Math.abs(ay - bounds.minY) <= EPS && Math.abs(by - bounds.minY) <= EPS;
        const onMaxY = Math.abs(ay - bounds.maxY) <= EPS && Math.abs(by - bounds.maxY) <= EPS;
        if (!onMinX && !onMaxX && !onMinY && !onMaxY) continue;
        const priority = onMinX || onMaxX ? 2 : 1;
        if (!best || len > best.len + EPS || (Math.abs(len - best.len) <= EPS && priority > best.priority)) {
          best = { ox: round6(ax), oy: round6(ay), dx: round6(dx), dy: round6(dy), len, priority };
        }
      }
      if (best) {
        return {
          axis: 'edge',
          ox: best.ox,
          oy: best.oy,
          dx: best.dx,
          dy: best.dy,
          edgeName: studioT(loadStudioLocale(), 'revolve.step.faceBoundary'),
          axisOffset: 0,
          direction: 'one-side',
          deg: 90,
          deg2: 90,
          op: 'join',
        };
      }
      const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
      const pad = Math.max(1, Math.round(span * 0.1 * 10) / 10);
      return {
        axis: 'y',
        axisOffset: round6(bounds.minX - pad),
        direction: 'one-side',
        deg: 90,
        deg2: 90,
        op: 'join',
      };
    }
  }
  return {
    axis: 'y',
    axisOffset: -10,
    direction: 'one-side',
    deg: 90,
    deg2: 90,
    op: 'join',
  };
}

function isSingleFaceSelection(ctx: Ctx): boolean {
  const { faces, edges, bodies, sketches } = ctx.selection;
  return faces.length === 1 && !edges.length && !bodies.length && !sketches?.length;
}

function resolveFaceProfile(ctx: Ctx): { index: number; node: SketchNode } | null {
  if (!isSingleFaceSelection(ctx)) return null;
  const p = extrudeProfile(ctx);
  if (!p || !p.fresh) return null;
  return { index: p.index, node: p.node };
}

function syntheticFaceCtx(ctx: Ctx, faceProfile: { index: number; node: SketchNode }): Ctx {
  return {
    ...ctx,
    doc: {
      ...ctx.doc,
      nodes: [...ctx.doc.nodes, faceProfile.node],
    },
    selection: {
      faces: [],
      edges: [],
      bodies: [],
      sketches: [faceProfile.index],
    },
  };
}

function withIntersectOpField(fields: readonly Field[]): Field[] {
  const options = revolveOpWithIntersect();
  return fields.map(field => {
    if (field.key !== 'op' || field.kind !== 'choice') return field;
    return { ...field, options: [...options] };
  });
}

const BASE_REVOLVE: Command = commands.find(c => c.id === 'revolve') ?? revolveCommand;

/**
 * Studio-enhanced `revolve` command (#172):
 * Supports selecting a single planar face on any 3D solid (extracting its exact `faceProfile`
 * with holes and defaulting to a safe non-intersecting outer boundary edge-axis at 90° Join)
 * alongside finished closed sketches, while keeping full compatibility with upstream `@barocss/cad-model`.
 */
export const STUDIO_REVOLVE_COMMAND: Command = {
  ...BASE_REVOLVE,
  hint: 'Turn a flat face or finished closed sketch about an axis (one side, symmetric, or two-sided): a face boundary, sketch axis, or straight edge you click',
  available(ctx) {
    if (isSingleFaceSelection(ctx)) {
      const sel = ctx.selection.faces[0];
      const mf = ctx.bodies[sel.body]?.mesh.faces[sel.face];
      if (!mf) return { ok: false, reason: needProfileOrFaceRefusal() };
      if (mf.kind !== 'plane') return { ok: false, reason: curvedFaceRefusal() };
      const faceProfile = resolveFaceProfile(ctx);
      if (!faceProfile) return { ok: false, reason: curvedFaceRefusal() };
      return { ok: true };
    }
    const base = BASE_REVOLVE.available(ctx);
    if (base.ok) return base;
    if (/sketch|profile/i.test(base.reason) && !/open|text/i.test(base.reason)) {
      return { ok: false, reason: needProfileOrFaceRefusal() };
    }
    return base;
  },
  fields(ctx, values) {
    const faceProfile = resolveFaceProfile(ctx);
    const baseFields = faceProfile
      ? BASE_REVOLVE.fields?.(syntheticFaceCtx(ctx, faceProfile), values) ?? []
      : BASE_REVOLVE.fields?.(ctx, values) ?? [];
    return withIntersectOpField(baseFields);
  },
  defaults(ctx) {
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) return safeFaceRevolveAxis(faceProfile.node);
    return BASE_REVOLVE.defaults ? BASE_REVOLVE.defaults(ctx) : {};
  },
  derive(ctx, values, changed) {
    const faceProfile = resolveFaceProfile(ctx);
    if (!BASE_REVOLVE.derive) return values;
    return faceProfile
      ? BASE_REVOLVE.derive(syntheticFaceCtx(ctx, faceProfile), values, changed)
      : BASE_REVOLVE.derive(ctx, values, changed);
  },
  steps(ctx, values) {
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) {
      const locale = loadStudioLocale();
      const faceSel = ctx.selection.faces[0];
      const rawEdgeName = String(values.edgeName || '');
      const edgeName = !rawEdgeName || rawEdgeName === 'Face boundary'
        ? studioT(locale, 'revolve.step.faceBoundary')
        : rawEdgeName;
      const axisText = values.axis === 'edge'
        ? studioT(locale, values.sourceFeature ? 'revolve.step.edgeAxisLinked' : 'revolve.step.edgeAxisBoundary', { name: edgeName })
        : studioT(locale, 'revolve.step.faceAxisHint', { axis: String(values.axis ?? 'y').toUpperCase() });
      return [
        { label: studioT(locale, 'revolve.step.profile'), text: studioT(locale, 'revolve.step.faceN', { index: faceSel.face + 1 }), done: true },
        { label: studioT(locale, 'revolve.step.axis'), text: axisText, done: true },
      ];
    }
    return BASE_REVOLVE.steps ? BASE_REVOLVE.steps(ctx, values) : [];
  },
  onPick(ctx, values, hit) {
    const faceProfile = resolveFaceProfile(ctx);
    if (!BASE_REVOLVE.onPick) return null;
    return faceProfile
      ? BASE_REVOLVE.onPick(syntheticFaceCtx(ctx, faceProfile), values, hit)
      : BASE_REVOLVE.onPick(ctx, values, hit);
  },
  build(ctx, values) {
    if (!BASE_REVOLVE.build) return ctx.doc;
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) {
      return BASE_REVOLVE.build(syntheticFaceCtx(ctx, faceProfile), values);
    }
    return BASE_REVOLVE.build(ctx, values);
  },
  handles(ctx, values) {
    if (!BASE_REVOLVE.handles) return [];
    const faceProfile = resolveFaceProfile(ctx);
    if (faceProfile) {
      return BASE_REVOLVE.handles(syntheticFaceCtx(ctx, faceProfile), values);
    }
    return BASE_REVOLVE.handles(ctx, values);
  },
};

const COMBINE_WRAPPED = new WeakMap<Command, Command>();
const SOLID_FACE_WRAPPED = new WeakMap<Command, Command>();
const SUBD_CONVERT_WRAPPED = new WeakMap<Command, Command>();
const PLANAR_RIB_WRAPPED = new WeakMap<Command, Command>();

function isSelectedBodyAlreadySubd(ctx: Ctx): boolean {
  const picked = selectedBodies(ctx.selection);
  const targets = picked.length > 0 ? picked : (ctx.bodies.length === 1 ? [0] : []);
  if (targets.length === 0) return false;
  return targets.every(bi => {
    const body = ctx.bodies[bi];
    if (!body) return false;
    const node = ctx.doc.nodes[refOf(body).node];
    return node?.kind === 'subd';
  });
}

function wrapSubdFromBodyCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      if (isSelectedBodyAlreadySubd(ctx)) {
        return { ok: false, reason: studioT(loadStudioLocale(), 'prereq.alreadySubd') };
      }
      return base.available(ctx);
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        if (isSelectedBodyAlreadySubd(ctx)) {
          throw new Error(studioT(loadStudioLocale(), 'prereq.alreadySubd'));
        }
        return base.build!(ctx, values);
      },
    } : {}),
  };
}

const SOLID_FACE_ONLY_COMMAND_IDS: ReadonlySet<string> = new Set([
  'vent',
  'mounting-boss',
  'lip-groove',
  'snap-fit',
  'snap-groove',
  'crush-rib',
  'keyhole-slot',
  'captive-nut-slot',
  'panel-cutout',
  'cable-grommet',
  'plastic-rest',
  'living-hinge',
  'face-dome',
]);

function hasPickedOpenSheetFace(ctx: Ctx): boolean {
  return ctx.selection.faces.some(f => {
    const body = ctx.bodies[f.body];
    return Boolean(body && (body.topology?.kind === 'sheet' || (body.topology?.openShells ?? 0) > 0));
  });
}

function wrapSolidFaceOnlyCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      if (hasPickedOpenSheetFace(ctx)) {
        return { ok: false, reason: studioT(loadStudioLocale(), 'prereq.solidFaceRequired') };
      }
      return base.available(ctx);
    },
    ...(base.build ? {
      build(ctx: Ctx, values: Values) {
        if (hasPickedOpenSheetFace(ctx)) {
          throw new Error(studioT(loadStudioLocale(), 'prereq.solidFaceRequired'));
        }
        return base.build!(ctx, values);
      },
    } : {}),
  };
}

/** Resolve Studio command wrappers (`revolve` direct face, `union`/`difference`/`intersect` Combine HUD, and solid-face open-sheet guards). */
export function resolveStudioCommand(cmd: Command): Command {
  if (cmd.id === 'revolve') return STUDIO_REVOLVE_COMMAND;
  if (isCombineCommandId(cmd.id)) {
    let wrapped = COMBINE_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapCombineCommand(cmd);
      COMBINE_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'subd-from-body') {
    let wrapped = SUBD_CONVERT_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSubdFromBodyCommand(cmd);
      SUBD_CONVERT_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (cmd.id === 'rib') {
    let wrapped = PLANAR_RIB_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapPlanarRibCommand(cmd);
      PLANAR_RIB_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  if (SOLID_FACE_ONLY_COMMAND_IDS.has(cmd.id)) {
    let wrapped = SOLID_FACE_WRAPPED.get(cmd);
    if (!wrapped) {
      wrapped = wrapSolidFaceOnlyCommand(cmd);
      SOLID_FACE_WRAPPED.set(cmd, wrapped);
    }
    return wrapped;
  }
  return cmd;
}

const RIB_ENGAGEMENT = 1;

interface PlanarRibTarget {
  readonly parent: ReturnType<typeof refOf>;
  readonly faceName: string;
  readonly sign: 1 | -1;
  readonly center: readonly [number, number, number];
}

function planarRibTarget(ctx: Ctx): PlanarRibTarget | null {
  if (
    ctx.selection.faces.length !== 1
    || ctx.selection.edges.length > 0
    || ctx.selection.bodies.length > 0
    || ctx.selection.sketches?.length
    || ctx.selection.vertices?.length
    || ctx.direct?.length
  ) {
    return null;
  }
  const picked = ctx.selection.faces[0];
  const body = ctx.bodies[picked.body];
  const face = body?.mesh.faces[picked.face];
  if (!body || !face || face.kind !== 'plane') return null;
  if (body.topology?.kind !== 'solid' || body.topology.bodyCount !== 1 || (body.topology.openShells ?? 0) > 0) {
    return null;
  }
  const nz = face.normal[2];
  if (Math.abs(nz) < 1 - 1e-6) return null;
  const sign: 1 | -1 = nz > 0 ? 1 : -1;
  const faceName = face.name.split('+')[0] || (sign > 0 ? 'top' : 'bottom');
  const anchor = ctx.pick ?? face.centroid;
  const z = face.nativeAxisPlane?.axis === 'z' ? face.nativeAxisPlane.at : face.centroid[2];
  return { parent: refOf(body), faceName, sign, center: [anchor[0], anchor[1], z] };
}

function wrapPlanarRibCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      if (hasPickedOpenSheetFace(ctx)) {
        return { ok: false, reason: studioT(loadStudioLocale(), 'prereq.solidFaceRequired') };
      }
      if (ribAttachment(ctx)) return base.available(ctx);
      if (planarRibTarget(ctx)) return { ok: true };
      return base.available(ctx);
    },
    defaults(ctx: Ctx) {
      if (ribAttachment(ctx)) return base.defaults?.(ctx) ?? {};
      const target = planarRibTarget(ctx);
      if (!target) return base.defaults?.(ctx) ?? {};
      return {
        length: 20,
        width: 2,
        height: 5,
        x: Math.round(target.center[0] * 2) / 2,
        y: Math.round(target.center[1] * 2) / 2,
      };
    },
    steps(ctx: Ctx, values: Values) {
      if (ribAttachment(ctx)) return base.steps?.(ctx, values) ?? [];
      const target = planarRibTarget(ctx);
      if (!target) return base.steps?.(ctx, values) ?? [];
      return [{
        label: 'Attachment',
        text: `${target.sign > 0 ? 'Top · +Z' : 'Bottom · −Z'} · ${target.faceName}`,
        done: true,
      }];
    },
    handles(ctx: Ctx, values: Values) {
      if (ribAttachment(ctx)) return base.handles?.(ctx, values) ?? [];
      const target = planarRibTarget(ctx);
      if (!target) return [];
      const [length, height, x, y] = [values.length, values.height, values.x, values.y].map(Number);
      if (![length, height, x, y].every(Number.isFinite)) return [];
      const z = target.center[2];
      const s = target.sign;
      return [
        { key: 'x', at: [x, y, z], dir: [1, 0, 0], pair: { key: 'y', dir: [0, 1, 0] } },
        { key: 'height', at: [x, y, z + s * height], dir: [0, 0, s], min: 0.1 },
        { key: 'length', at: [x + length / 2, y, z + s * (height / 2)], dir: [1, 0, 0], min: 0.5, scale: 2 },
      ];
    },
    build(ctx: Ctx, values: Values) {
      if (hasPickedOpenSheetFace(ctx)) {
        throw new Error(studioT(loadStudioLocale(), 'prereq.solidFaceRequired'));
      }
      if (ribAttachment(ctx)) return base.build!(ctx, values);
      const target = planarRibTarget(ctx);
      if (!target) return base.build!(ctx, values);
      const [length, width, height, x, y] = [values.length, values.width, values.height, values.x, values.y].map(Number);
      if (
        ![length, width, height].every(v => Number.isFinite(v) && v > CadNumericPolicy.linearTolerance)
        || !Number.isFinite(x)
        || !Number.isFinite(y)
      ) {
        throw refusal('VALUE', 'Enter a positive length, width and protrusion, and a finite centre.');
      }
      const z = target.center[2];
      const min: [number, number, number] = [x - length / 2, y - width / 2, z - (target.sign > 0 ? RIB_ENGAGEMENT : height)];
      const max: [number, number, number] = [x + length / 2, y + width / 2, z + (target.sign > 0 ? height : RIB_ENGAGEMENT)];
      if (![...min, ...max].every(v => Math.abs(v) <= CadNumericPolicy.coordinateAbs)) {
        throw refusal('VALUE', 'The rib must fit within the model coordinate range.');
      }
      return withNode(ctx.doc, { kind: 'rib', parent: target.parent, min, max });
    },
  };
}

/** Resolve any command list so `'revolve'` uses `STUDIO_REVOLVE_COMMAND`. */
export function withStudioCommands(list: readonly Command[]): Command[] {
  return list.map(resolveStudioCommand);
}
