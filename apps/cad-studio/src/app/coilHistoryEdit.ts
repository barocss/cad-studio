import { commands, type Command, type Ctx, type Values } from '@barocss/cad-model/app';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';

const OK = { ok: true } as const;

type SweepCurveWithMade = Extract<ModelNode, { kind: 'sweep-curve' }> & {
  made?: {
    command: string;
    values: Values;
    nodes?: number;
  };
};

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
 * restoring all 6 coil parameters (section, diameter, revolutions, height, section size,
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
  const initialValues: Values = { ...made.values };

  return {
    ...coilCmd,
    id: 'edit',
    label: 'Edit Coil',
    icon: 'cad-coil',
    group: 'modify',
    available: () => OK,
    defaults: () => ({ ...initialValues }),
    place: undefined,
    build(ctx: Ctx, values: Values): StudioDoc {
      const prefixDoc: StudioDoc = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, start) };
      const rebuilt = coilCmd.build!({ ...ctx, doc: prefixDoc }, values);
      const stamped = stampCoilMade(rebuilt, start, values);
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
