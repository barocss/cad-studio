import { commands, type Command, type Ctx, type Values } from '@barocss/cad-model/app';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';

const OK = { ok: true } as const;

type RevolveWithMade = Extract<ModelNode, { kind: 'revolve' }> & {
  made?: {
    command: string;
    values: Values;
    nodes?: number;
  };
};

/** Returns `true` when `node` is a parametric Torus solid carrying saved `made.command === 'torus'` metadata. */
export function isParametricTorusNode(node: ModelNode | undefined): node is RevolveWithMade {
  if (!node || node.kind !== 'revolve') return false;
  const made = (node as RevolveWithMade).made;
  return Boolean(made && made.command === 'torus' && made.values && typeof made.values === 'object');
}

/**
 * Stamps parametric `made: { command: 'torus', values }` metadata onto the `revolve` node
 * produced by the `torus` primitive command so timeline re-edit preserves the dedicated
 * Torus schema (Ring radius / Tube radius) instead of collapsing into generic Revolve (#1682).
 */
export function stampTorusMade(
  builtDoc: StudioDoc,
  startIndex: number,
  values: Values,
): StudioDoc {
  const added = builtDoc.nodes.length - startIndex;
  if (added <= 0) return builtDoc;
  const lastIndex = builtDoc.nodes.length - 1;
  const last = builtDoc.nodes[lastIndex];
  if (!last || last.kind !== 'revolve') return builtDoc;
  const stamped: RevolveWithMade = {
    ...last,
    made: {
      command: 'torus',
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
 * Builds the in-place parametric re-edit command for a committed Torus feature (#1682),
 * restoring Ring radius (`R`), Tube radius (`r`), and placement (`x`, `y`, `z`) with
 * the exact same 3D gizmos (puck + ring/tube radius arrows) as creation.
 */
export function torusHistoryEditCommand(
  index: number,
  nodes: readonly ModelNode[],
): Command | null {
  const node = nodes[index];
  if (!isParametricTorusNode(node)) return null;
  const made = node.made!;
  const torusCmd = commands.find(c => c.id === 'torus');
  if (!torusCmd?.build) return null;
  const count = typeof made.nodes === 'number' && Number.isInteger(made.nodes) && made.nodes > 0 ? made.nodes : 2;
  const start = index - count + 1;
  if (start < 0) return null;
  if (count === 2 && (node.sketch !== index - 1 || nodes[index - 1]?.kind !== 'sketch')) {
    return null;
  }
  const initialValues: Values = { ...made.values };

  return {
    ...torusCmd,
    id: 'edit',
    label: 'Edit Torus',
    icon: 'cad-torus',
    group: 'modify',
    available: () => OK,
    defaults: () => ({ ...initialValues }),
    place: undefined,
    build(ctx: Ctx, values: Values): StudioDoc {
      const prefixDoc: StudioDoc = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, start) };
      const rebuilt = torusCmd.build!({ ...ctx, doc: prefixDoc }, values);
      const stamped = stampTorusMade(rebuilt, start, values);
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
