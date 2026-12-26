/**
 * Machine-element command wrappers, 3D gizmos, re-edit field augmentation, and Safe Limit guards (#1548):
 * 1. `wrapGearMeshCommand`: exposes `Centre distance` (`a`) and `Phase` (`ph`) in initial create panel,
 *    adds centre-distance 3D gizmo handle, and enforces Safe Limit tooth-interference / contact-ratio checks.
 * 2. `wrapGearRackCommand`: exposes `Slide` (`ph`) in meshed create panel, robustly resolves picked spur gear
 *    for meshed 3D gizmo handles (`h`, `dir`, `ph`), and enforces Safe Limit checks.
 * 3. `withRackEditHandles`: provides 3D gizmo handles (`h`, `b`, `dir`, `ph` or `x`/`y`) during rack re-edit.
 * 4. `wrapCamCommand`: blocks `Roller radius >= Base circle radius`, validates segment angles `<= 360°`,
 *    and adds optional `Create follower body` toggle (`withFollower`) to generate the follower envelope solid.
 * 5. `augmentCamEditFields`: restores full cam re-edit fields (Follower, Motion, Offset/Pivot/Arm/FaceOffset,
 *    Rise/Dwell/Return angles, and Rise/Return motion laws) in `NodeEditor`.
 * 6. `wrapBeltDriveCommand`: assigns steel (`7.85 g/cm³`) to chains and polymer/elastomer (`pa12`, charcoal)
 *    to belts (`v-belt`, `flat-belt`, `timing-belt`) instead of default Aluminium 6061.
 * 7. `inspectMachineElementSafeLimit`: real-time Safe Limit verifier for `NodeEditor` (`gear`, `rack`, `cam`).
 */
import type { Command, Ctx, EditField, Field, HandleSpec, Values } from '@barocss/cad-model/app';
import { bodyKey, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import {
  checkSpurGearPair,
  checkSpurGearRack,
  spurGearCenterDistance,
  type SpurGearSpec,
  type SpurRackSpec,
} from '@barocss/cad-parts';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';

const Z_AXIS: [number, number, number] = [0, 0, 1];

type GearNodeLike = Extract<ModelNode, { kind: 'gear' }>;
type RackNodeLike = Extract<ModelNode, { kind: 'rack' }>;
type CamNodeLike = Extract<ModelNode, { kind: 'cam' }>;

export interface MachineElementSafeLimit {
  readonly severity: 'block' | 'warning';
  readonly code:
    | 'GEAR_INTERFERENCE'
    | 'GEAR_LOW_CONTACT_RATIO'
    | 'GEAR_INCOMPATIBLE'
    | 'RACK_INTERFERENCE'
    | 'RACK_LOW_CONTACT_RATIO'
    | 'RACK_INCOMPATIBLE'
    | 'CAM_ROLLER_TOO_LARGE'
    | 'CAM_ANGLES_EXCEED_360';
  readonly message: string;
}

const CAM_LAW_OPTIONS: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'cycloidal', label: 'Cycloidal' },
  { value: 'harmonic', label: 'Harmonic' },
  { value: 'polynomial-345', label: '3-4-5 polynomial' },
  { value: 'modified-trapezoid', label: 'Modified trapezoid' },
  { value: 'uniform', label: 'Uniform' },
];

function numVal(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round3(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

function resolveDimNumber(raw: unknown, parameters: Readonly<Record<string, number>> = {}): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed in parameters) return parameters[trimmed]!;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return NaN;
}

function makeRefusal(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

/** Find a picked spur gear node from body, face, or edge selection. */
export function findPickedSpurGear(ctx: Ctx): { readonly index: number; readonly node: GearNodeLike } | null {
  const pickedBodyIndices = new Set<number>();
  for (const b of ctx.selection.bodies ?? []) pickedBodyIndices.add(b);
  for (const f of ctx.selection.faces ?? []) pickedBodyIndices.add(f.body);
  for (const e of ctx.selection.edges ?? []) pickedBodyIndices.add(e.body);
  if (pickedBodyIndices.size !== 1) return null;
  const bodyIdx = [...pickedBodyIndices][0]!;
  const body = ctx.bodies[bodyIdx];
  const nodeIdx = body?.ref?.node;
  if (typeof nodeIdx !== 'number') return null;
  const node = ctx.doc.nodes[nodeIdx];
  if (node?.kind === 'gear') return { index: nodeIdx, node };
  return null;
}

function spurGearSpecOf(
  node: GearNodeLike,
  parameters: Readonly<Record<string, number>> = {},
): SpurGearSpec | null {
  const m = resolveDimNumber(node.module, parameters);
  const z = Math.round(numVal(node.teeth, NaN));
  const b = resolveDimNumber(node.faceWidth, parameters);
  if (!(m > 0 && Number.isInteger(z) && z >= 4 && b > 0)) return null;
  const ds = resolveDimNumber(node.thicknessReduction ?? 0, parameters);
  const x = numVal(node.profileShift ?? 0, 0);
  const beta = numVal(node.helixAngle ?? 0, 0);
  return {
    module: m,
    teeth: z,
    faceWidth: b,
    ...(x ? { profileShift: x } : {}),
    ...(ds > 0 ? { thicknessReduction: ds } : {}),
    ...(beta ? { helixAngle: beta, hand: node.hand ?? 'right' } : {}),
  };
}

function spurRackSpecOf(
  rack: RackNodeLike,
  parentGear: GearNodeLike | undefined,
  parameters: Readonly<Record<string, number>> = {},
): SpurRackSpec | null {
  const m = resolveDimNumber(parentGear ? parentGear.module : rack.module, parameters);
  const z = Math.round(numVal(rack.teeth, NaN));
  const b = resolveDimNumber(rack.faceWidth, parameters);
  const h = resolveDimNumber(rack.height, parameters);
  if (!(m > 0 && Number.isInteger(z) && z >= 2 && b > 0 && h > 0)) return null;
  const ds = resolveDimNumber(rack.thicknessReduction ?? 0, parameters);
  const beta = parentGear ? numVal(parentGear.helixAngle ?? 0, 0) : 0;
  return {
    module: m,
    teeth: z,
    faceWidth: b,
    height: h,
    ...(ds > 0 ? { thicknessReduction: ds } : {}),
    ...(beta ? { helixAngle: beta, hand: parentGear?.hand === 'left' ? 'right' : 'left' } : {}),
  };
}

function nominalSpurCenterDistance(spec1: SpurGearSpec, spec2: SpurGearSpec): number {
  try {
    return spurGearCenterDistance(spec1, spec2);
  } catch {
    return ((spec1.module ?? 2) * (spec1.teeth + spec2.teeth)) / 2;
  }
}

/**
 * Inspect a `gear` (meshed), `rack` (meshed), or `cam` node draft for Safe Limit violations (#1548).
 * Returns `null` when valid/safe, or a blocking/warning `MachineElementSafeLimit` with localized message.
 */
export function inspectMachineElementSafeLimit(
  doc: Pick<StudioDoc, 'parameters'> | undefined,
  nodes: readonly ModelNode[],
  index: number,
): MachineElementSafeLimit | null {
  const node = nodes[index];
  if (!node) return null;
  const params = doc?.parameters ?? {};
  const locale = loadStudioLocale();

  if (node.kind === 'gear' && node.mesh) {
    const parent = nodes[node.mesh.gear];
    if (parent?.kind !== 'gear') return null;
    const spec1 = spurGearSpecOf(parent, params);
    const spec2 = spurGearSpecOf(node, params);
    if (!spec1 || !spec2) return null;
    const nominal = nominalSpurCenterDistance(spec1, spec2);
    const rawA = node.mesh.centerDistance !== undefined
      ? resolveDimNumber(node.mesh.centerDistance, params)
      : nominal;
    const a = Number.isFinite(rawA) ? rawA : nominal;
    const phase = numVal(node.mesh.phase ?? 0, 0);
    try {
      const check = checkSpurGearPair(spec1, spec2, {
        centerDistance: a,
        relativePhase: phase,
        mode: 'verdict',
      });
      if (check.sweep.interference) {
        return {
          severity: 'block',
          code: 'GEAR_INTERFERENCE',
          message: studioT(locale, 'machine.safeLimit.gearInterference', {
            at: check.sweep.at.toFixed(1),
            a: round3(a).toString(),
            phase: round3(phase).toString(),
            nominal: round3(nominal).toString(),
          }),
        };
      }
      if (check.usableContactRatio < 1) {
        return {
          severity: 'block',
          code: 'GEAR_LOW_CONTACT_RATIO',
          message: studioT(locale, 'machine.safeLimit.gearLowContact', {
            cr: check.usableContactRatio.toFixed(2),
            nominal: round3(nominal).toString(),
          }),
        };
      }
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message.replace(/^gear:\s*/i, '') : String(cause);
      return {
        severity: 'block',
        code: 'GEAR_INCOMPATIBLE',
        message: studioT(locale, 'machine.safeLimit.gearIncompatible', {
          detail,
          nominal: round3(nominal).toString(),
        }),
      };
    }
    return null;
  }

  if (node.kind === 'rack' && node.mesh) {
    const parent = nodes[node.mesh.gear];
    if (parent?.kind !== 'gear') return null;
    const gSpec = spurGearSpecOf(parent, params);
    const rSpec = spurRackSpecOf(node, parent, params);
    if (!gSpec || !rSpec) return null;
    const slide = resolveDimNumber(node.mesh.phase ?? 0, params);
    const rackPhase = Number.isFinite(slide) ? slide : 0;
    try {
      const check = checkSpurGearRack(gSpec, rSpec, {
        rackPhase,
        mode: 'verdict',
      });
      if (check.sweep.interference) {
        return {
          severity: 'block',
          code: 'RACK_INTERFERENCE',
          message: studioT(locale, 'machine.safeLimit.rackInterference', {
            at: check.sweep.at.toFixed(1),
            slide: round3(rackPhase).toString(),
          }),
        };
      }
      if (check.usableContactRatio < 1) {
        return {
          severity: 'block',
          code: 'RACK_LOW_CONTACT_RATIO',
          message: studioT(locale, 'machine.safeLimit.rackLowContact', {
            cr: check.usableContactRatio.toFixed(2),
          }),
        };
      }
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message.replace(/^gear:\s*/i, '') : String(cause);
      return {
        severity: 'block',
        code: 'RACK_INCOMPATIBLE',
        message: studioT(locale, 'machine.safeLimit.rackIncompatible', { detail }),
      };
    }
    return null;
  }

  if (node.kind === 'cam') {
    const base = numVal(node.base, 0);
    const roller = numVal(node.roller ?? 0, 0);
    if (node.follower === 'roller' && roller >= base && base > 0) {
      return {
        severity: 'block',
        code: 'CAM_ROLLER_TOO_LARGE',
        message: studioT(locale, 'machine.safeLimit.camRollerTooLarge', {
          roller: round3(roller).toString(),
          base: round3(base).toString(),
        }),
      };
    }
    const segs = node.segments ?? [];
    const activeTotal = segs.slice(0, 3).reduce((acc, s) => acc + Math.max(0, numVal(s.angle, 0)), 0);
    if (activeTotal > 360 + 1e-6) {
      return {
        severity: 'block',
        code: 'CAM_ANGLES_EXCEED_360',
        message: studioT(locale, 'machine.safeLimit.camAnglesExceed', {
          total: round3(activeTotal).toString(),
        }),
      };
    }
  }

  return null;
}

/**
 * Wrap `gear-mesh` so initial creation exposes `Centre distance` (`a`) and `Phase` (`ph`),
 * renders a centre-distance 3D gizmo handle, and blocks tooth interference / disengagement (#1548).
 */
export function wrapGearMeshCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields?.(ctx, values) ?? [];
      const picked = findPickedSpurGear(ctx);
      if (!picked) return baseFields;
      const out = [...baseFields];
      if (!out.some(f => f.key === 'a')) {
        out.push({ key: 'a', label: 'Centre distance', kind: 'mm', min: 1 });
      }
      if (!out.some(f => f.key === 'ph')) {
        out.push({ key: 'ph', label: 'Phase', kind: 'deg', min: -360, max: 360 });
      }
      return out;
    },
    defaults(ctx: Ctx): Values {
      const d = { ...(base.defaults?.(ctx) ?? {}) };
      const picked = findPickedSpurGear(ctx);
      if (picked) {
        const m = resolveDimNumber(picked.node.module, ctx.doc.parameters) || 2;
        const z1 = Math.round(numVal(picked.node.teeth, 20));
        const z2 = Math.round(numVal(d.teeth, z1 * 2));
        const spec1 = spurGearSpecOf(picked.node, ctx.doc.parameters);
        const spec2: SpurGearSpec = {
          module: m,
          teeth: z2,
          faceWidth: resolveDimNumber(picked.node.faceWidth, ctx.doc.parameters) || 10,
          ...(numVal(d.shift, 0) ? { profileShift: numVal(d.shift, 0) } : {}),
        };
        const nominal = spec1 ? nominalSpurCenterDistance(spec1, spec2) : (m * (z1 + z2)) / 2;
        d.a = round3(nominal);
        d.ph = 0;
      }
      return d;
    },
    derive(ctx: Ctx, values: Values, changed: readonly string[]): Values {
      const next = base.derive ? { ...base.derive(ctx, values, changed) } : { ...values };
      const picked = findPickedSpurGear(ctx);
      if (picked && (changed.includes('teeth') || changed.includes('shift')) && !changed.includes('a')) {
        const m = resolveDimNumber(picked.node.module, ctx.doc.parameters) || 2;
        const z1 = Math.round(numVal(picked.node.teeth, 20));
        const z2 = Math.round(numVal(next.teeth, z1 * 2));
        const spec1 = spurGearSpecOf(picked.node, ctx.doc.parameters);
        const spec2: SpurGearSpec = {
          module: m,
          teeth: z2,
          faceWidth: resolveDimNumber(picked.node.faceWidth, ctx.doc.parameters) || 10,
          ...(numVal(next.shift, 0) ? { profileShift: numVal(next.shift, 0) } : {}),
        };
        const nominal = spec1 ? nominalSpurCenterDistance(spec1, spec2) : (m * (z1 + z2)) / 2;
        next.a = round3(nominal);
      }
      return next;
    },
    handles(ctx: Ctx, values: Values): HandleSpec[] {
      const baseHandles = base.handles ? [...base.handles(ctx, values)] : [];
      const picked = findPickedSpurGear(ctx);
      if (!picked) return baseHandles;
      const [cx, cy] = picked.node.center ?? [0, 0];
      const cz = (resolveDimNumber(picked.node.from ?? 0, ctx.doc.parameters) || 0)
        + (resolveDimNumber(picked.node.faceWidth ?? 10, ctx.doc.parameters) || 10) / 2;
      const m = resolveDimNumber(picked.node.module, ctx.doc.parameters) || 2;
      const z1 = Math.round(numVal(picked.node.teeth, 20));
      const z2 = Math.round(numVal(values.teeth, z1 * 2));
      const dist = Math.max(10, numVal(values.a, (m * (z1 + z2)) / 2));
      const rad = (numVal(values.dir, 0) * Math.PI) / 180;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      if (!baseHandles.some(h => h.key === 'a')) {
        baseHandles.push({
          key: 'a',
          at: [cx + dx * dist, cy + dy * dist, cz],
          dir: [dx, dy, 0],
          min: Math.max(4, m * 4),
          step: 0.5,
        });
      }
      return baseHandles;
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      let nextDoc = base.build ? base.build(ctx, values) : ctx.doc;
      const picked = findPickedSpurGear(ctx);
      if (!picked) return nextDoc;
      const builtIdx = nextDoc.nodes.length - 1;
      const built = nextDoc.nodes[builtIdx];
      if (built?.kind !== 'gear' || !built.mesh) return nextDoc;

      const spec1 = spurGearSpecOf(picked.node, nextDoc.parameters);
      const spec2 = spurGearSpecOf(built, nextDoc.parameters);
      const nominal = spec1 && spec2 ? nominalSpurCenterDistance(spec1, spec2) : NaN;
      const a = numVal(values.a, nominal);
      const ph = numVal(values.ph, 0);

      const nextMesh = {
        ...built.mesh,
        ...(Number.isFinite(a) && Number.isFinite(nominal) && Math.abs(a - nominal) > 1e-6 ? { centerDistance: a } : {}),
        ...(Math.abs(ph) > 1e-6 ? { phase: ph } : {}),
      };
      const updatedNodes = nextDoc.nodes.map((n, i) => (i === builtIdx ? { ...built, mesh: nextMesh } : n));
      const safeLimit = inspectMachineElementSafeLimit(nextDoc, updatedNodes, builtIdx);
      if (safeLimit?.severity === 'block') {
        throw makeRefusal(safeLimit.code, safeLimit.message);
      }
      nextDoc = { ...nextDoc, nodes: updatedNodes };
      return nextDoc;
    },
  };
}

/**
 * Wrap `gear-rack` so meshed rack creation exposes `Slide` (`ph`), reliably displays 3D gizmo handles
 * (`h`, `dir`, `ph`) when a spur gear is selected, and enforces Safe Limit tooth-interference checks (#1548).
 */
export function wrapGearRackCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields?.(ctx, values) ?? [];
      const picked = findPickedSpurGear(ctx);
      if (!picked) return baseFields;
      const out = [...baseFields];
      if (!out.some(f => f.key === 'ph')) {
        out.push({ key: 'ph', label: 'Slide', kind: 'mm', min: -500, max: 500 });
      }
      return out;
    },
    defaults(ctx: Ctx): Values {
      const d = { ...(base.defaults?.(ctx) ?? {}) };
      if (findPickedSpurGear(ctx)) {
        d.ph = 0;
      }
      return d;
    },
    handles(ctx: Ctx, values: Values): HandleSpec[] {
      const picked = findPickedSpurGear(ctx);
      if (picked) {
        const [cx, cy] = picked.node.center ?? [0, 0];
        const cz = (resolveDimNumber(picked.node.from ?? 0, ctx.doc.parameters) || 0)
          + (resolveDimNumber(picked.node.faceWidth ?? 10, ctx.doc.parameters) || 10) / 2;
        const m = resolveDimNumber(picked.node.module, ctx.doc.parameters) || 2;
        const z = Math.round(numVal(picked.node.teeth, 20));
        const h = Math.max(0.5, numVal(values.h, 4 * m));
        const r = Math.max(12, (m * z) / 2 + h);
        const rad = (numVal(values.dir, -90) * Math.PI) / 180;
        const dx = Math.cos(rad);
        const dy = Math.sin(rad);
        const tx = -dy;
        const ty = dx;
        const slide = numVal(values.ph, 0);
        return [
          { key: 'h', at: [cx + dx * r, cy + dy * r, cz], dir: [dx, dy, 0], min: 0.5, step: 0.5 },
          {
            key: 'dir',
            at: [cx + dx * (r + 8), cy + dy * (r + 8), cz],
            dir: [tx, ty, 0],
            min: -360,
            max: 360,
            step: 5,
            arc: { centre: [cx, cy, cz], axis: Z_AXIS, from: [cx + r + 8, cy, cz] },
          },
          {
            key: 'ph',
            at: [cx + dx * (r - h * 0.5) + tx * slide, cy + dy * (r - h * 0.5) + ty * slide, cz],
            dir: [tx, ty, 0],
            step: 0.5,
          },
        ];
      }
      return base.handles ? [...base.handles(ctx, values)] : [];
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      let nextDoc = base.build ? base.build(ctx, values) : ctx.doc;
      const picked = findPickedSpurGear(ctx);
      if (!picked) return nextDoc;
      const builtIdx = nextDoc.nodes.length - 1;
      const built = nextDoc.nodes[builtIdx];
      if (built?.kind !== 'rack' || !built.mesh) return nextDoc;
      const slide = numVal(values.ph, 0);
      const updatedNodes = Math.abs(slide) > 1e-6
        ? nextDoc.nodes.map((n, i) => (i === builtIdx ? { ...built, mesh: { ...built.mesh!, phase: slide } } : n))
        : nextDoc.nodes;
      const safeLimit = inspectMachineElementSafeLimit(nextDoc, updatedNodes, builtIdx);
      if (safeLimit?.severity === 'block') {
        throw makeRefusal(safeLimit.code, safeLimit.message);
      }
      nextDoc = { ...nextDoc, nodes: updatedNodes };
      return nextDoc;
    },
  };
}

/**
 * Attach 3D gizmo handles (`h`, `b`, and `dir`/`ph` when meshed or `x`/`y` when free) to rack history edit command (#1548).
 */
export function withRackEditHandles(rawCmd: Command, index: number, nodes: readonly ModelNode[]): Command {
  const node = nodes[index];
  if (node?.kind !== 'rack') return rawCmd;
  return {
    ...rawCmd,
    handles(ctx: Ctx, values: Values): HandleSpec[] {
      const existing = rawCmd.handles ? [...rawCmd.handles(ctx, values)] : [];
      if (existing.length > 0) return existing;
      const cur = ctx.doc.nodes[index];
      if (cur?.kind !== 'rack') return [];
      const b = Math.max(0.5, numVal(values.b, resolveDimNumber(cur.faceWidth, ctx.doc.parameters) || 10));
      const h = Math.max(0.5, numVal(values.h, resolveDimNumber(cur.height, ctx.doc.parameters) || 8));
      if (cur.mesh) {
        const parent = ctx.doc.nodes[cur.mesh.gear];
        if (parent?.kind === 'gear') {
          const [cx, cy] = parent.center ?? [0, 0];
          const cz = (resolveDimNumber(parent.from ?? 0, ctx.doc.parameters) || 0) + b / 2;
          const m = resolveDimNumber(parent.module, ctx.doc.parameters) || 2;
          const z = Math.round(numVal(parent.teeth, 20));
          const r = Math.max(12, (m * z) / 2 + h);
          const rad = (numVal(values.dir, cur.mesh.direction ?? -90) * Math.PI) / 180;
          const dx = Math.cos(rad);
          const dy = Math.sin(rad);
          const tx = -dy;
          const ty = dx;
          const slide = numVal(values.ph, resolveDimNumber(cur.mesh.phase ?? 0, ctx.doc.parameters) || 0);
          return [
            { key: 'h', at: [cx + dx * r, cy + dy * r, cz], dir: [dx, dy, 0], min: 0.5, step: 0.5 },
            {
              key: 'dir',
              at: [cx + dx * (r + 8), cy + dy * (r + 8), cz],
              dir: [tx, ty, 0],
              min: -360,
              max: 360,
              step: 5,
              arc: { centre: [cx, cy, cz], axis: Z_AXIS, from: [cx + r + 8, cy, cz] },
            },
            {
              key: 'ph',
              at: [cx + dx * (r - h * 0.5) + tx * slide, cy + dy * (r - h * 0.5) + ty * slide, cz],
              dir: [tx, ty, 0],
              step: 0.5,
            },
          ];
        }
      }
      const [ox, oy] = cur.origin ?? [0, 0];
      const oz = resolveDimNumber(cur.from ?? 0, ctx.doc.parameters) || 0;
      return [
        { key: 'b', at: [ox, oy, oz + b], dir: [0, 0, 1], min: 0.5, step: 0.5 },
        { key: 'h', at: [ox, oy - h, oz + b / 2], dir: [0, -1, 0], min: 0.5, step: 0.5 },
      ];
    },
  };
}

/**
 * Attach 3D gizmo length handle (`L`) to worm history edit command (#1823).
 */
export function withWormEditHandles(rawCmd: Command, index: number, nodes: readonly ModelNode[]): Command {
  const node = nodes[index];
  if (node?.kind !== 'worm') return rawCmd;
  return {
    ...rawCmd,
    handles(ctx: Ctx, values: Values): HandleSpec[] {
      const existing = rawCmd.handles ? [...rawCmd.handles(ctx, values)] : [];
      if (existing.length > 0) return existing;
      const cur = ctx.doc.nodes[index];
      if (cur?.kind !== 'worm') return [];
      const wheel = cur.mesh ? ctx.doc.nodes[cur.mesh.gear] : undefined;
      const wormLen = Math.max(2, numVal(values.L, resolveDimNumber(cur.length, ctx.doc.parameters) || 40));
      const rad = ((numVal(values.dir, cur.mesh?.direction ?? 0)) * Math.PI) / 180;
      const tx = -Math.sin(rad);
      const ty = Math.cos(rad);
      const wormBody = ctx.bodies.find(b => b.ref?.node === index);
      if (wormBody?.mesh?.bounds) {
        const { min, max } = wormBody.mesh.bounds;
        const cx = (min[0] + max[0]) / 2;
        const cy = (min[1] + max[1]) / 2;
        const cz = (min[2] + max[2]) / 2;
        return [
          {
            key: 'L',
            at: [cx + tx * (wormLen / 2), cy + ty * (wormLen / 2), cz],
            dir: [tx, ty, 0],
            scale: 2,
            min: 2,
            step: 1,
          },
        ];
      }
      if (wheel && (wheel.kind === 'worm-wheel' || wheel.kind === 'gear')) {
        const [wx, wy] = wheel.center ?? [0, 0];
        const wb = resolveDimNumber(wheel.faceWidth, ctx.doc.parameters) || 20;
        const wz = (resolveDimNumber(wheel.from ?? 0, ctx.doc.parameters) || 0) + wb / 2;
        const dx = Math.cos(rad);
        const dy = Math.sin(rad);
        const offsetR = Math.max(20, (resolveDimNumber(wheel.module, ctx.doc.parameters) || 3) * (wheel.teeth || 30) * 0.5 + 22);
        return [
          {
            key: 'L',
            at: [wx + dx * offsetR + tx * (wormLen / 2), wy + dy * offsetR + ty * (wormLen / 2), wz],
            dir: [tx, ty, 0],
            scale: 2,
            min: 2,
            step: 1,
          },
        ];
      }
      return [];
    },
  };
}

/**
 * Wrap `cam` create command to:
 * 1. Block `Roller radius >= Base circle radius` and segment angles > 360° with a clear Safe Limit refusal.
 * 2. Offer an optional `Create follower body` toggle (`withFollower`) that appends a positioned follower envelope solid (#1548).
 */
export function wrapCamCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = [...(base.fields?.(ctx, values) ?? [])];
      const locale = loadStudioLocale();
      if (!baseFields.some(f => f.key === 'withFollower')) {
        baseFields.push({
          key: 'withFollower',
          label: studioT(locale, 'machine.cam.withFollower'),
          kind: 'choice',
          options: [
            { value: 'no', label: studioT(locale, 'machine.cam.withFollower.no') },
            { value: 'yes', label: studioT(locale, 'machine.cam.withFollower.yes') },
          ],
        });
      }
      return baseFields;
    },
    defaults(ctx: Ctx): Values {
      return {
        ...(base.defaults?.(ctx) ?? {}),
        withFollower: 'no',
      };
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const locale = loadStudioLocale();
      const follower = String(values.follower ?? 'roller');
      const rb = numVal(values.rb, 20);
      const rr = numVal(values.rr, 5);
      if (follower === 'roller' && rr >= rb && rb > 0) {
        throw makeRefusal(
          'CAM_ROLLER_TOO_LARGE',
          studioT(locale, 'machine.safeLimit.camRollerTooLarge', {
            roller: round3(rr).toString(),
            base: round3(rb).toString(),
          }),
        );
      }
      const totalAngle = Math.max(0, numVal(values.br, 120))
        + Math.max(0, numVal(values.d1, 60))
        + Math.max(0, numVal(values.bf, 120));
      if (totalAngle > 360 + 1e-6) {
        throw makeRefusal(
          'CAM_ANGLES_EXCEED_360',
          studioT(locale, 'machine.safeLimit.camAnglesExceed', { total: round3(totalAngle).toString() }),
        );
      }

      let nextDoc = base.build ? base.build(ctx, values) : ctx.doc;
      if (values.withFollower === 'yes') {
        const cx = numVal(values.x, 0);
        const cy = numVal(values.y, 16);
        const cz = numVal(values.z, 0);
        const thickness = Math.max(1, numVal(values.t, 10));
        const offset = numVal(values.e, 0);
        if (follower === 'roller') {
          const rFol = Math.max(1, rr);
          const contactY = cy + rb + rFol;
          const skDoc = withNode(nextDoc, {
            kind: 'sketch',
            profile: 'circle',
            center: [cx + offset, contactY],
            radius: rFol,
          });
          nextDoc = withNode(skDoc, {
            kind: 'extrude',
            sketch: skDoc.nodes.length - 1,
            height: thickness,
            ...(cz ? { from: cz } : {}),
          });
        } else {
          const padW = Math.max(8, rb * 0.9);
          const padH = Math.max(3, thickness * 0.4);
          const skDoc = withNode(nextDoc, {
            kind: 'sketch',
            profile: 'rectangle',
            min: [cx + offset - padW / 2, cy + rb],
            max: [cx + offset + padW / 2, cy + rb + padH],
          });
          nextDoc = withNode(skDoc, {
            kind: 'extrude',
            sketch: skDoc.nodes.length - 1,
            height: thickness,
            ...(cz ? { from: cz } : {}),
          });
        }
      }
      return nextDoc;
    },
  };
}

function readCamSchedule(node: CamNodeLike): {
  lift: number;
  riseAngle: number;
  riseLaw: string;
  dwellAngle: number;
  returnAngle: number;
  returnLaw: string;
} {
  const segs = node.segments ?? [];
  const riseSeg = segs[0];
  const dwellSeg = segs[1];
  const retSeg = segs[2];
  const lift = Math.max(0, ...segs.map(s => numVal(s.to, 0)));
  return {
    lift,
    riseAngle: numVal(riseSeg?.angle, 120),
    riseLaw: typeof riseSeg?.law === 'string' ? riseSeg.law : 'cycloidal',
    dwellAngle: numVal(dwellSeg?.angle, 60),
    returnAngle: numVal(retSeg?.angle, 120),
    returnLaw: typeof retSeg?.law === 'string' ? retSeg.law : 'cycloidal',
  };
}

function buildCamSegments(
  lift: number,
  riseAngle: number,
  riseLaw: string,
  dwellAngle: number,
  returnAngle: number,
  returnLaw: string,
): CamNodeLike['segments'] {
  const br = Math.max(1, riseAngle);
  const d1 = Math.max(0, dwellAngle);
  const bf = Math.max(1, returnAngle);
  const d2 = Math.max(0, 360 - br - d1 - bf);
  const segs: { angle: number; to?: number; law?: string }[] = [
    { angle: br, to: lift, law: riseLaw },
  ];
  if (d1 > 0) segs.push({ angle: d1 });
  segs.push({ angle: bf, to: 0, law: returnLaw });
  if (d2 > 0) segs.push({ angle: d2 });
  return segs as CamNodeLike['segments'];
}

/**
 * Restore full Cam re-edit fields (Follower, Motion, Offset/Pivot/Arm/FaceOffset, Rise/Dwell/Return angles & laws)
 * on top of `@barocss/cad-model`'s minimal 6-field cam editor (#1548).
 */
export function augmentCamEditFields(
  nodes: readonly ModelNode[],
  index: number,
  baseFields: readonly EditField[],
): EditField[] {
  const node = nodes[index];
  if (node?.kind !== 'cam') return [...baseFields];

  const replaceCam = (ns: readonly ModelNode[], updater: (cur: CamNodeLike) => CamNodeLike): ModelNode[] =>
    ns.map((n, k) => (k === index && n.kind === 'cam' ? updater(n) : n));

  const isOsc = node.motion === 'oscillating';
  const isRoller = node.follower === 'roller';

  const out: EditField[] = [
    {
      kind: 'choice',
      key: 'follower',
      label: 'Follower',
      options: [
        { value: 'roller', label: 'Roller' },
        { value: 'flat', label: 'Flat-faced' },
      ],
      get: ns => (ns[index]?.kind === 'cam' ? ns[index].follower : 'roller'),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const next: CamNodeLike = { ...cur, follower: v === 'flat' ? 'flat' : 'roller' };
          if (next.follower === 'roller') {
            next.roller = cur.roller ?? Math.min(5, Math.max(1, cur.base * 0.25));
            delete (next as { faceOffset?: number }).faceOffset;
          } else {
            delete (next as { roller?: number }).roller;
            delete (next as { armLength?: number }).armLength;
          }
          return next;
        }),
    },
    {
      kind: 'choice',
      key: 'motion',
      label: 'Motion',
      options: [
        { value: 'translating', label: 'Translating' },
        { value: 'oscillating', label: 'Oscillating' },
      ],
      get: ns => (ns[index]?.kind === 'cam' ? (ns[index].motion ?? 'translating') : 'translating'),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const oscillating = v === 'oscillating';
          const next: CamNodeLike = { ...cur };
          if (oscillating) {
            next.motion = 'oscillating';
            next.pivotDistance = cur.pivotDistance ?? Math.max(cur.base * 2.5, 50);
            if (cur.follower === 'roller') next.armLength = cur.armLength ?? Math.max(cur.base * 2, 40);
            delete (next as { offset?: number }).offset;
          } else {
            delete (next as { motion?: string }).motion;
            delete (next as { pivotDistance?: number }).pivotDistance;
            delete (next as { armLength?: number }).armLength;
            delete (next as { faceOffset?: number }).faceOffset;
          }
          return next;
        }),
    },
  ];

  // Keep base circle radius & roller radius from baseFields
  for (const f of baseFields) {
    if (f.key === 'rb' || f.key === 'rr') out.push(f);
  }

  // Geometry offset / oscillating arm parameters
  if (!isOsc) {
    out.push({
      kind: 'number',
      key: 'e',
      label: 'Offset',
      unit: 'mm',
      get: ns => (ns[index]?.kind === 'cam' ? numVal(ns[index].offset, 0) : 0),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const next = { ...cur };
          if (Math.abs(v) > 1e-9) next.offset = v;
          else delete (next as { offset?: number }).offset;
          return next;
        }),
    });
  } else {
    out.push({
      kind: 'number',
      key: 'a',
      label: 'Pivot distance',
      unit: 'mm',
      get: ns => (ns[index]?.kind === 'cam' ? numVal(ns[index].pivotDistance, 50) : 50),
      set: (ns, v) => replaceCam(ns, cur => ({ ...cur, pivotDistance: v })),
    });
    if (isRoller) {
      out.push({
        kind: 'number',
        key: 'l',
        label: 'Arm length',
        unit: 'mm',
        get: ns => (ns[index]?.kind === 'cam' ? numVal(ns[index].armLength, 40) : 40),
        set: (ns, v) => replaceCam(ns, cur => ({ ...cur, armLength: v })),
      });
    } else {
      out.push({
        kind: 'number',
        key: 'c',
        label: 'Face offset from the pivot',
        unit: 'mm',
        get: ns => (ns[index]?.kind === 'cam' ? numVal(ns[index].faceOffset, 0) : 0),
        set: (ns, v) =>
          replaceCam(ns, cur => {
            const next = { ...cur };
            if (Math.abs(v) > 1e-9) next.faceOffset = v;
            else delete (next as { faceOffset?: number }).faceOffset;
            return next;
          }),
      });
    }
  }

  // Lift / Swing + segment angles & motion laws
  const liftField = baseFields.find(f => f.key === 'h');
  if (liftField) out.push(liftField);

  out.push(
    {
      kind: 'number',
      key: 'br',
      label: 'Rise angle',
      unit: '°',
      get: ns => (ns[index]?.kind === 'cam' ? readCamSchedule(ns[index]).riseAngle : 120),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const s = readCamSchedule(cur);
          return { ...cur, segments: buildCamSegments(s.lift, v, s.riseLaw, s.dwellAngle, s.returnAngle, s.returnLaw) };
        }),
    },
    {
      kind: 'choice',
      key: 'lr',
      label: 'Rise law',
      options: CAM_LAW_OPTIONS,
      get: ns => (ns[index]?.kind === 'cam' ? readCamSchedule(ns[index]).riseLaw : 'cycloidal'),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const s = readCamSchedule(cur);
          return { ...cur, segments: buildCamSegments(s.lift, s.riseAngle, v, s.dwellAngle, s.returnAngle, s.returnLaw) };
        }),
    },
    {
      kind: 'number',
      key: 'd1',
      label: 'Dwell after the rise',
      unit: '°',
      get: ns => (ns[index]?.kind === 'cam' ? readCamSchedule(ns[index]).dwellAngle : 60),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const s = readCamSchedule(cur);
          return { ...cur, segments: buildCamSegments(s.lift, s.riseAngle, s.riseLaw, v, s.returnAngle, s.returnLaw) };
        }),
    },
    {
      kind: 'number',
      key: 'bf',
      label: 'Return angle',
      unit: '°',
      get: ns => (ns[index]?.kind === 'cam' ? readCamSchedule(ns[index]).returnAngle : 120),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const s = readCamSchedule(cur);
          return { ...cur, segments: buildCamSegments(s.lift, s.riseAngle, s.riseLaw, s.dwellAngle, v, s.returnLaw) };
        }),
    },
    {
      kind: 'choice',
      key: 'lf',
      label: 'Return law',
      options: CAM_LAW_OPTIONS,
      get: ns => (ns[index]?.kind === 'cam' ? readCamSchedule(ns[index]).returnLaw : 'cycloidal'),
      set: (ns, v) =>
        replaceCam(ns, cur => {
          const s = readCamSchedule(cur);
          return { ...cur, segments: buildCamSegments(s.lift, s.riseAngle, s.riseLaw, s.dwellAngle, s.returnAngle, v) };
        }),
    },
  );

  // Append remaining base fields (`t`, `bore`, `rot`)
  for (const f of baseFields) {
    if (f.key !== 'rb' && f.key !== 'rr' && f.key !== 'h' && !out.some(e => e.key === f.key)) {
      out.push(f);
    }
  }

  // Expose `Create follower body` toggle (`withFollower`) during Cam re-edit as well as creation (#1795).
  if (!out.some(f => f.key === 'withFollower')) {
    const findFollowerPair = (ns: readonly ModelNode[]): { sketchIdx: number; extrudeIdx: number } | null => {
      const camNode = ns[index];
      if (camNode?.kind !== 'cam') return null;
      for (let i = index + 1; i + 1 < ns.length; i++) {
        const sk = ns[i];
        const ex = ns[i + 1];
        if (sk?.kind === 'sketch' && ex?.kind === 'extrude' && ex.sketch === i) {
          if (
            (sk as { name?: string }).name === 'Cam follower'
            || (ex as { name?: string }).name === 'Cam follower'
            || (i === index + 1 && (sk.profile === 'circle' || sk.profile === 'rectangle'))
          ) {
            return { sketchIdx: i, extrudeIdx: i + 1 };
          }
        }
      }
      return null;
    };
    const locale = loadStudioLocale();
    out.push({
      kind: 'choice',
      key: 'withFollower',
      label: studioT(locale, 'machine.cam.withFollower'),
      options: [
        { value: 'no', label: studioT(locale, 'machine.cam.withFollower.no') },
        { value: 'yes', label: studioT(locale, 'machine.cam.withFollower.yes') },
      ],
      get: ns => (findFollowerPair(ns) ? 'yes' : 'no'),
      set: (ns, v) => {
        const camNode = ns[index];
        if (camNode?.kind !== 'cam') return [...ns];
        const existing = findFollowerPair(ns);
        if (v === 'yes') {
          if (existing) return [...ns];
          const [cx, cy] = camNode.center ?? [0, 0];
          const cz = numVal(camNode.from ?? 0, 0);
          const rb = Math.max(1, numVal(camNode.base, 20));
          const rr = Math.max(1, numVal(camNode.roller ?? 5, 5));
          const thickness = Math.max(1, numVal(camNode.thickness ?? 10, 10));
          const offset = numVal(camNode.offset ?? 0, 0);
          const sketchIdx = ns.length;
          const skNode: ModelNode = camNode.follower === 'roller'
            ? { kind: 'sketch', name: 'Cam follower', profile: 'circle', center: [cx + offset, cy + rb + rr], radius: rr } as ModelNode
            : { kind: 'sketch', name: 'Cam follower', profile: 'rectangle', min: [cx + offset - Math.max(8, rb * 0.9) / 2, cy + rb], max: [cx + offset + Math.max(8, rb * 0.9) / 2, cy + rb + Math.max(3, thickness * 0.4)] } as ModelNode;
          const exNode: ModelNode = { kind: 'extrude', name: 'Cam follower', sketch: sketchIdx, height: thickness, ...(cz ? { from: cz } : {}) } as ModelNode;
          return [...ns, skNode, exNode];
        }
        if (!existing) return [...ns];
        // Suppress the follower extrude+sketch pair without shifting node indices of any downstream features.
        return ns.map((n, k) => (k === existing.sketchIdx || k === existing.extrudeIdx ? { ...n, suppressed: true } : n));
      },
    });
  }

  return out;
}

/**
 * Augment `pulley` re-edit fields so users can change the belt specification row (`spz`, `spa`, etc.)
 * just like during creation (#1795).
 */
export function augmentPulleyEditFields(
  nodes: readonly ModelNode[],
  index: number,
  baseFields: readonly EditField[],
  doc?: StudioDoc,
): EditField[] {
  const node = nodes[index];
  if (node?.kind !== 'pulley') return [...baseFields];
  if (baseFields.some(f => f.key === 'row')) return [...baseFields];
  const beltRows = (doc?.drives?.rows ?? []).filter(
    r => r.kind === 'timing-belt' || r.kind === 'v-belt' || r.kind === 'flat-belt',
  );
  if (beltRows.length === 0) return [...baseFields];
  const locale = loadStudioLocale();
  const rowField: EditField = {
    kind: 'choice',
    key: 'row',
    label: studioT(locale, 'parts.field.beltRow'),
    options: beltRows.map(r => {
      const rowLabel = 'label' in r && typeof r.label === 'string' && r.label ? r.label : r.id;
      return {
        value: r.id,
        label: `${rowLabel} · ${r.kind.replace('-belt', '')}`,
      };
    }),
    get: ns => (ns[index]?.kind === 'pulley' ? ns[index].row : beltRows[0]!.id),
    set: (ns, v) =>
      ns.map((n, k) => (k === index && n.kind === 'pulley' ? { ...n, row: v } : n)),
  };
  return [rowField, ...baseFields];
}

/**
 * Wrap `belt-drive` so:
 * 1) Creation HUD always exposes informative belt/chain drive parameters (never a blank panel, #1813),
 * 2) Created chains default to `steel` (`7.85 g/cm³`) and belts (`v-belt`, `flat-belt`,
 *    `timing-belt`) default to polymer/elastomer (`pa12`, matte dark charcoal) instead of Aluminium 6061 (#1548).
 */
export function wrapBeltDriveCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? base.fields(ctx, values) : [];
      if (baseFields.length > 0) return baseFields;
      return [
        {
          key: 'beltProfile',
          label: 'Belt layout',
          kind: 'choice',
          options: [
            { value: 'open', label: 'Open belt (standard)' },
          ],
        },
      ];
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        beltProfile: 'open',
        ...baseDefaults,
      };
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const nextDoc = base.build ? base.build(ctx, values) : ctx.doc;
      const beltIdx = nextDoc.nodes.length - 1;
      const beltNode = nextDoc.nodes[beltIdx];
      if (beltNode?.kind !== 'belt') return nextDoc;
      const row = nextDoc.drives?.rows.find(r => r.id === beltNode.row);
      const key = bodyKey({ node: beltIdx, side: 'solid' }, nextDoc.nodes);
      const look = row?.kind === 'chain'
        ? { material: 'steel' }
        : { material: 'pa12', color: '#2b2f36' };
      return {
        ...nextDoc,
        bodies: {
          ...nextDoc.bodies,
          [key]: {
            ...(nextDoc.bodies?.[key] ?? {}),
            ...look,
          },
        },
      };
    },
  };
}

/**
 * Exact spherical pitch cone angle δ (degrees) for a bevel gear pair:
 * tan δ = sin Σ / (z_mate / z + cos Σ).
 */
export function bevelPitchConeAngleDeg(
  teeth: number,
  mateTeeth: number,
  shaftAngleDeg = 90,
): number {
  const z = Math.max(5, Number.isFinite(teeth) ? teeth : 20);
  const zm = Math.max(5, Number.isFinite(mateTeeth) ? mateTeeth : 40);
  const sigma = Math.max(1, Math.min(179, Number.isFinite(shaftAngleDeg) ? shaftAngleDeg : 90));
  const rad = (sigma * Math.PI) / 180;
  const deltaRad = Math.atan2(Math.sin(rad), zm / z + Math.cos(rad));
  return Number(((deltaRad * 180) / Math.PI).toFixed(2));
}

/**
 * Inverse pitch cone angle helper: given `(teeth, pitchConeAngleDeg, shaftAngleDeg)`,
 * returns the integer `mateTeeth` (clamped `[5, 200]`) whose pitch cone best matches `δ`.
 */
export function bevelMateTeethForPitchConeAngle(
  teeth: number,
  pitchConeAngleDeg: number,
  shaftAngleDeg = 90,
): number {
  const z = Math.max(5, Number.isFinite(teeth) ? teeth : 20);
  const sigma = Math.max(1, Math.min(179, Number.isFinite(shaftAngleDeg) ? shaftAngleDeg : 90));
  const delta = Math.max(5, Math.min(sigma - 5, Number.isFinite(pitchConeAngleDeg) ? pitchConeAngleDeg : 45));
  const sRad = (sigma * Math.PI) / 180;
  const dRad = (delta * Math.PI) / 180;
  const tanD = Math.tan(dRad);
  if (!(tanD > 1e-6)) return 200;
  const ratio = Math.sin(sRad) / tanD - Math.cos(sRad);
  return Math.max(5, Math.min(200, Math.round(z * ratio)));
}

/**
 * Wrap `bevel-gear` so the creation HUD exposes standard Pressure angle α (20° ISO) and
 * Pitch cone angle δ (°) inputs (#1814). Editing `coneAngle` analytically updates `mate` teeth
 * to match the requested pitch cone geometry.
 */
export function wrapBevelGearCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? [...base.fields(ctx, values)] : [];
      const extraFields: Field[] = [
        {
          key: 'pressureAngle',
          label: 'Pressure angle α',
          kind: 'choice',
          options: [
            { value: '20', label: '20° (ISO standard)' },
          ],
        },
        {
          key: 'coneAngle',
          label: 'Pitch cone angle δ',
          kind: 'deg',
          min: 5,
          max: 85,
          step: 0.5,
        },
      ];
      const sigmaIdx = baseFields.findIndex(f => f.key === 'sigma');
      if (sigmaIdx >= 0) {
        baseFields.splice(sigmaIdx + 1, 0, ...extraFields);
        return baseFields;
      }
      return [...baseFields, ...extraFields];
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      const teeth = Number(baseDefaults.teeth ?? 20);
      const mate = Number(baseDefaults.mate ?? 40);
      const sigma = Number(baseDefaults.sigma ?? 90);
      return {
        ...baseDefaults,
        pressureAngle: '20',
        coneAngle: bevelPitchConeAngleDeg(teeth, mate, sigma),
      };
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const teeth = Number(values.teeth ?? 20);
      const mate = Number(values.mate ?? 40);
      const sigma = Number(values.sigma ?? 90);
      const expectedCone = bevelPitchConeAngleDeg(teeth, mate, sigma);
      const rawCone = Number(values.coneAngle);
      const effectiveMate =
        Number.isFinite(rawCone) && Math.abs(rawCone - expectedCone) > 0.25
          ? bevelMateTeethForPitchConeAngle(teeth, rawCone, sigma)
          : mate;
      return base.build ? base.build(ctx, { ...values, mate: effectiveMate }) : ctx.doc;
    },
  };
}

/**
 * Wrap `bearing` so newly created rolling bearings default to Steel (`7.85 g/cm³`, ~155.4 g for 6204)
 * instead of Aluminium 6061 (`2.7 g/cm³`), consistent with steel fasteners and chains (#1810).
 */
export function wrapBearingCommand(base: Command): Command {
  return {
    ...base,
    build(ctx: Ctx, values: Values): StudioDoc {
      const nextDoc = base.build ? base.build(ctx, values) : ctx.doc;
      const bearingIdx = nextDoc.nodes.length - 1;
      const bearingNode = nextDoc.nodes[bearingIdx];
      if (bearingNode?.kind !== 'bearing') return nextDoc;
      const key = bodyKey({ node: bearingIdx, side: 'solid' }, nextDoc.nodes);
      return {
        ...nextDoc,
        bodies: {
          ...nextDoc.bodies,
          [key]: {
            ...(nextDoc.bodies?.[key] ?? {}),
            material: 'steel',
          },
        },
      };
    },
  };
}

const SPUR_GEAR_ROOT_CREATE_OPTIONS: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'spur-gear@1', label: 'Cut by the rack' },
  { value: 'spur-gear@0', label: 'Schematic' },
];

/**
 * Wraps `gear` creation command to expose `Root` (`spur-gear@1` vs `spur-gear@0`),
 * `Tool tip radius` (`rho`), and `Rotation` (`rot`) symmetrically with timeline re-edit (#1531).
 * Note: `pressureAngle` is intentionally NOT exposed here against `@barocss/cad-model` v0.5.118
 * because `partFeatureMechanical.ts` drops `node.pressureAngle` when lowering `kind: 'gear'`.
 */
export function wrapGearCommand(base: Command): Command {
  return {
    ...base,
    fields: base.fields
      ? (ctx: Ctx, values: Values): Field[] => {
          const baseFields = [...base.fields!(ctx, values)];
          if (!baseFields.some(f => f.key === 'root')) {
            baseFields.push(
              { key: 'root', label: 'Root', kind: 'choice', options: SPUR_GEAR_ROOT_CREATE_OPTIONS },
              { key: 'rho', label: 'Tool tip radius', kind: 'mm', min: 0, when: v => (v.root ?? 'spur-gear@1') === 'spur-gear@1' },
            );
          }
          if (!baseFields.some(f => f.key === 'rot')) {
            baseFields.push({ key: 'rot', label: 'Rotation', kind: 'deg' });
          }
          return baseFields;
        }
      : undefined,
    defaults: base.defaults
      ? (ctx: Ctx): Values => ({
          ...base.defaults!(ctx),
          root: 'spur-gear@1',
          rho: 0,
          rot: 0,
        })
      : undefined,
    build(ctx: Ctx, values: Values): StudioDoc {
      const nextDoc = base.build ? base.build(ctx, values) : ctx.doc;
      const idx = nextDoc.nodes.length - 1;
      const gearNode = nextDoc.nodes[idx];
      if (gearNode?.kind !== 'gear') return nextDoc;
      const rootGen = values.root === 'spur-gear@0' ? 'spur-gear@0' : 'spur-gear@1';
      const rawRho = numVal(values.rho, 0);
      const rawRot = numVal(values.rot, 0);
      const patched: Record<string, unknown> = {
        ...gearNode,
        generator: rootGen,
      };
      if (rootGen === 'spur-gear@1' && rawRho > 0) {
        patched.toolTipRadius = rawRho;
      } else {
        delete patched.toolTipRadius;
      }
      if (rawRot !== 0) {
        patched.rotation = rawRot;
      } else {
        delete patched.rotation;
      }
      const nextNodes = [...nextDoc.nodes];
      nextNodes[idx] = patched as ModelNode;
      return { ...nextDoc, nodes: nextNodes };
    },
  };
}

/**
 * Attach mean coil diameter (`D`) 3D gizmo arrow handle to `spring` timeline re-edit,
 * matching creation-time gizmo parity (#1531).
 */
export function withSpringEditHandles(rawCmd: Command, index: number, nodes: readonly ModelNode[]): Command {
  const node = nodes[index];
  if (node?.kind !== 'spring') return rawCmd;
  return {
    ...rawCmd,
    handles(ctx: Ctx, values: Values): HandleSpec[] {
      const existing = rawCmd.handles ? [...rawCmd.handles(ctx, values)] : [];
      if (existing.some(h => h.key === 'D')) return existing;
      const cur = ctx.doc.nodes[index];
      if (cur?.kind !== 'spring') return existing;
      const D = Math.max(0.5, numVal(values.D, resolveDimNumber(cur.diameter, ctx.doc.parameters) || 20));
      const [x, y] = cur.center ?? [0, 0];
      const z = resolveDimNumber(cur.from ?? 0, ctx.doc.parameters) || 0;
      return [
        ...existing,
        {
          key: 'D',
          at: [x + D / 2, y, z],
          dir: [1, 0, 0],
          scale: 2,
          min: 0.5,
          step: 0.5,
        },
      ];
    },
  };
}

/**
 * Attach depth (`t2`) radial arrow and angular placement (`angle`) arc 3D gizmo handles to
 * `keyway` timeline re-edit, matching creation-time gizmo parity (#1531).
 */
export function withKeywayEditHandles(rawCmd: Command, index: number, nodes: readonly ModelNode[]): Command {
  const node = nodes[index];
  if (node?.kind !== 'keyway') return rawCmd;
  return {
    ...rawCmd,
    handles(ctx: Ctx, values: Values): HandleSpec[] {
      const existing = rawCmd.handles ? [...rawCmd.handles(ctx, values)] : [];
      if (existing.some(h => h.key === 't2' || h.key === 'depth')) return existing;
      const cur = ctx.doc.nodes[index];
      if (cur?.kind !== 'keyway') return existing;
      const parentBody = ctx.bodies.find(b => b.ref?.node === cur.parent.node && b.ref?.side === cur.parent.side);
      const faceBase = cur.face.split('+')[0]!.split('#')[0]!;
      const boreFace = parentBody?.mesh.faces.find(f =>
        f.exact?.kind === 'cylinder' && (f.name === cur.face || f.name.split('+')[0]!.split('#')[0] === faceBase),
      );
      if (!boreFace || boreFace.exact?.kind !== 'cylinder') return existing;
      const e = boreFace.exact;
      const d = [
        boreFace.centroid[0] - e.c[0],
        boreFace.centroid[1] - e.c[1],
        boreFace.centroid[2] - e.c[2],
      ];
      const along = d[0]! * e.a[0] + d[1]! * e.a[1] + d[2]! * e.a[2];
      const midC: [number, number, number] = [
        e.c[0] + e.a[0] * along,
        e.c[1] + e.a[1] * along,
        e.c[2] + e.a[2] * along,
      ];
      const axLen = Math.hypot(e.a[0], e.a[1], e.a[2]) || 1;
      const ax: [number, number, number] = [e.a[0] / axLen, e.a[1] / axLen, e.a[2] / axLen];
      const ref: [number, number, number] = Math.abs(ax[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      const ux = ax[1] * ref[2] - ax[2] * ref[1];
      const uy = ax[2] * ref[0] - ax[0] * ref[2];
      const uz = ax[0] * ref[1] - ax[1] * ref[0];
      const uLen = Math.hypot(ux, uy, uz) || 1;
      const u: [number, number, number] = [ux / uLen, uy / uLen, uz / uLen];
      const w: [number, number, number] = [
        ax[1] * u[2] - ax[2] * u[1],
        ax[2] * u[0] - ax[0] * u[2],
        ax[0] * u[1] - ax[1] * u[0],
      ];
      const rad = (numVal(values.angle, cur.angle ?? 0) * Math.PI) / 180;
      const cs = Math.cos(rad);
      const sn = Math.sin(rad);
      const dir: [number, number, number] = [u[0] * cs + w[0] * sn, u[1] * cs + w[1] * sn, u[2] * cs + w[2] * sn];
      const tan: [number, number, number] = [-u[0] * sn + w[0] * cs, -u[1] * sn + w[1] * cs, -u[2] * sn + w[2] * cs];
      const t2 = Math.max(0.1, numVal(values.depth ?? values.t2, resolveDimNumber(cur.depth, ctx.doc.parameters) || 2.8));
      const arcR = Math.max(e.r + 6, 12);
      const arcFrom: [number, number, number] = [midC[0] + u[0] * arcR, midC[1] + u[1] * arcR, midC[2] + u[2] * arcR];
      const depthKey = values.depth !== undefined ? 'depth' : 't2';
      return [
        ...existing,
        {
          key: depthKey,
          at: [midC[0] + dir[0] * (e.r + t2), midC[1] + dir[1] * (e.r + t2), midC[2] + dir[2] * (e.r + t2)],
          dir,
          min: 0.1,
          step: 0.2,
        },
        {
          key: 'angle',
          at: [midC[0] + dir[0] * arcR, midC[1] + dir[1] * arcR, midC[2] + dir[2] * arcR],
          dir: tan,
          min: -360,
          max: 360,
          step: 5,
          arc: { centre: midC, axis: ax, from: arcFrom },
        },
      ];
    },
  };
}
