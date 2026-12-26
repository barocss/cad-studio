import { commands, refOf, type Command, type Ctx, type Field, type Values } from '@barocss/cad-model/app';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

const OK = { ok: true } as const;

type SweepCurveWithMade = Extract<ModelNode, { kind: 'sweep-curve' }> & {
  made?: {
    command: string;
    values: Values;
    nodes?: number;
  };
};

type CoilOp = 'new' | 'union' | 'cut';

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function resolveCoilHeight(values: Values): number {
  const revs = Math.max(0.5, Number(values.revs ?? 4) || 4);
  if (String(values.inputMode ?? 'height') === 'pitch') {
    const pitch = Number(values.pitch ?? 5);
    if (Number.isFinite(pitch) && pitch > 0) return round3(pitch * revs);
  }
  const h = Number(values.h ?? 20);
  return Number.isFinite(h) && h > 0 ? h : 20;
}

function buildCoilFields(baseFields: readonly Field[], locale = loadStudioLocale()): Field[] {
  const extra: Field[] = [
    {
      key: 'inputMode',
      label: studioT(locale, 'coil.field.inputMode'),
      kind: 'choice',
      options: [
        { value: 'height', label: studioT(locale, 'coil.mode.height') },
        { value: 'pitch', label: studioT(locale, 'coil.mode.pitch') },
      ],
    },
    {
      key: 'pitch',
      label: studioT(locale, 'coil.field.pitch'),
      kind: 'mm',
      min: 0.5,
      step: 0.5,
    },
    {
      key: 'op',
      label: studioT(locale, 'coil.field.operation'),
      kind: 'choice',
      options: [
        { value: 'new', label: studioT(locale, 'coil.op.new') },
        { value: 'union', label: studioT(locale, 'coil.op.union') },
        { value: 'cut', label: studioT(locale, 'coil.op.cut') },
      ],
    },
  ];
  const merged: Field[] = [];
  for (const field of baseFields) {
    merged.push(field);
    if (field.key === 'h') {
      merged.push(extra[0]!, extra[1]!);
    }
  }
  if (!merged.some(f => f.key === 'inputMode')) merged.push(extra[0]!, extra[1]!);
  merged.push(extra[2]!);
  return merged;
}

function findSolidTargetForCoil(ctx: Ctx): { node: number; side: 'solid' } | null {
  const selBodies = ctx.selection?.bodies ?? [];
  for (const bIdx of selBodies) {
    const body = ctx.bodies[bIdx];
    if (body && !body.sheet) {
      const r = refOf(body);
      if (r.side === 'solid') return { node: r.node, side: 'solid' };
    }
  }
  const firstSolid = ctx.bodies.find(b => !b.sheet);
  if (firstSolid) {
    const r = refOf(firstSolid);
    if (r.side === 'solid') return { node: r.node, side: 'solid' };
  }
  return null;
}

/**
 * Wraps the `coil` command with Pitch height mode (`height = pitch * revolutions`)
 * and Boolean operation mode (`New body` / `Join` / `Cut`) (#1749).
 */
export function wrapCoilCommand(coilCmd: Command): Command {
  if (!coilCmd.build) return coilCmd;
  const baseDefaults = coilCmd.defaults;
  const baseFields = coilCmd.fields;
  const baseBuild = coilCmd.build;
  return {
    ...coilCmd,
    defaults: (ctx: Ctx): Values => {
      const d = baseDefaults?.(ctx) ?? {};
      const h = Number(d.h ?? 20) || 20;
      const revs = Math.max(0.5, Number(d.revs ?? 4) || 4);
      return {
        ...d,
        inputMode: d.inputMode ?? 'height',
        pitch: d.pitch ?? round3(h / revs),
        op: d.op ?? 'new',
      };
    },
    fields: (ctx: Ctx, values: Values): readonly Field[] => {
      const raw = typeof baseFields === 'function' ? baseFields(ctx, values) : (baseFields ?? []);
      const locale = loadStudioLocale();
      const inputMode = String(values.inputMode ?? 'height');
      return buildCoilFields(raw, locale).filter(f => (inputMode === 'pitch' ? f.key !== 'h' : f.key !== 'pitch'));
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const effectiveH = resolveCoilHeight(values);
      const effectiveRevs = Math.max(0.5, Number(values.revs ?? 4) || 4);
      const normalizedValues: Values = {
        ...values,
        h: effectiveH,
        pitch: round3(effectiveH / effectiveRevs),
      };
      const op = String(values.op ?? 'new') as CoilOp;
      const solidTarget = (op === 'union' || op === 'cut') ? findSolidTargetForCoil(ctx) : null;
      const start = ctx.doc.nodes.length;
      const built = baseBuild(ctx, normalizedValues);
      if (!solidTarget) {
        return stampCoilMade(built, start, normalizedValues);
      }
      const coilNodeIdx = built.nodes.length - 1;
      const boolNode: ModelNode = op === 'cut'
        ? {
            kind: 'difference',
            parent: solidTarget,
            tool: { node: coilNodeIdx, side: 'solid' },
            made: { command: 'coil', values: { ...normalizedValues }, nodes: built.nodes.length - start + 1 },
          }
        : {
            kind: 'union',
            left: solidTarget,
            right: { node: coilNodeIdx, side: 'solid' },
            made: { command: 'coil', values: { ...normalizedValues }, nodes: built.nodes.length - start + 1 },
          };
      return {
        ...built,
        nodes: [...built.nodes, boolNode],
      };
    },
  };
}

/** Returns `true` when `node` is a parametric Coil solid carrying saved `made.command === 'coil'` metadata. */
export function isParametricCoilNode(node: ModelNode | undefined): node is SweepCurveWithMade {
  if (!node || node.kind !== 'sweep-curve') return false;
  const made = (node as SweepCurveWithMade).made;
  return Boolean(made && made.command === 'coil' && made.values && typeof made.values === 'object');
}

/**
 * Stamps parametric `made: { command: 'coil', values }` metadata onto the `sweep-curve` node
 * produced by the `coil` primitive command so it stays a parametric Coil in the tree/timeline
 * instead of flattening into a static `Sweep along coil` (#1389).
 */
export function stampCoilMade(
  builtDoc: StudioDoc,
  startIndex: number,
  values: Values,
): StudioDoc {
  const added = builtDoc.nodes.length - startIndex;
  if (added <= 0) return builtDoc;
  const lastIndex = builtDoc.nodes.length - 1;
  const last = builtDoc.nodes[lastIndex];
  if (!last || last.kind !== 'sweep-curve') return builtDoc;
  const stamped: SweepCurveWithMade = {
    ...last,
    made: {
      command: 'coil',
      values: { ...values },
      ...(added !== 2 ? { nodes: added } : {}),
    },
  };
  return {
    ...builtDoc,
    nodes: [
      ...builtDoc.nodes.slice(0, lastIndex),
      stamped as unknown as ModelNode,
    ],
  };
}

/**
 * Builds the in-place parametric re-edit command for a committed Coil feature (#1389),
 * restoring all 6 coil parameters (section, diameter, revolutions, height/pitch, section size,
 * taper angle, handedness, center X/Y/Z) and the exact same 3D gizmos (puck + diameter/height arrows).
 */
export function coilHistoryEditCommand(
  index: number,
  nodes: readonly ModelNode[],
): Command | null {
  const node = nodes[index];
  if (!isParametricCoilNode(node)) return null;
  const made = node.made!;
  const coilCmd = commands.find(c => c.id === 'coil');
  if (!coilCmd?.build) return null;
  const count = typeof made.nodes === 'number' && Number.isInteger(made.nodes) && made.nodes > 0 ? made.nodes : 2;
  const start = index - count + 1;
  if (start < 0) return null;
  if (count === 2 && (node.sketch !== index - 1 || nodes[index - 1]?.kind !== 'sketch')) {
    return null;
  }
  const h = Number(made.values.h ?? 20) || 20;
  const revs = Math.max(0.5, Number(made.values.revs ?? 4) || 4);
  const initialValues: Values = {
    ...made.values,
    inputMode: made.values.inputMode ?? 'height',
    pitch: made.values.pitch ?? round3(h / revs),
    op: made.values.op ?? 'new',
  };
  const wrapped = wrapCoilCommand(coilCmd);

  return {
    ...wrapped,
    id: 'edit',
    label: studioT(loadStudioLocale(), 'coil.editTitle'),
    icon: 'cad-coil',
    group: 'modify',
    available: () => OK,
    defaults: () => ({ ...initialValues }),
    place: undefined,
    build(ctx: Ctx, values: Values): StudioDoc {
      const effectiveH = resolveCoilHeight(values);
      const effectiveRevs = Math.max(0.5, Number(values.revs ?? 4) || 4);
      const normalizedValues: Values = { ...values, h: effectiveH, pitch: round3(effectiveH / effectiveRevs) };
      const prefixDoc: StudioDoc = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, start) };
      const rebuilt = coilCmd.build!({ ...ctx, doc: prefixDoc }, normalizedValues);
      const stamped = stampCoilMade(rebuilt, start, normalizedValues);
      const segment = stamped.nodes.slice(start);
      return {
        ...ctx.doc,
        nodes: [
          ...ctx.doc.nodes.slice(0, start),
          ...segment,
          ...ctx.doc.nodes.slice(start + count),
        ],
      };
    },
  };
}
