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

export type ParametricRevolvePrimitiveId = 'torus' | 'sphere' | 'cone';

const REVOLVE_PRIMITIVE_EDIT_META: Readonly<Record<ParametricRevolvePrimitiveId, { readonly label: string; readonly icon: string }>> = Object.freeze({
  torus: { label: 'Edit Torus', icon: 'cad-torus' },
  sphere: { label: 'Edit Sphere', icon: 'cad-sphere' },
  cone: { label: 'Edit Cone', icon: 'cad-cone' },
});

/** Returns `true` when `node` is a parametric revolve-based primitive (`torus`, `sphere`, or `cone`) carrying saved `made` metadata (#1682, #1906). */
export function isParametricRevolvePrimitiveNode(node: ModelNode | undefined): node is RevolveWithMade {
  if (!node || node.kind !== 'revolve') return false;
  const made = (node as RevolveWithMade).made;
  return Boolean(
    made
    && (made.command === 'torus' || made.command === 'sphere' || made.command === 'cone')
    && made.values
    && typeof made.values === 'object',
  );
}

/** Returns `true` when `node` is a parametric Torus solid carrying saved `made.command === 'torus'` metadata. */
export function isParametricTorusNode(node: ModelNode | undefined): node is RevolveWithMade {
  return isParametricRevolvePrimitiveNode(node) && node.made?.command === 'torus';
}

/**
 * Stamps parametric `made: { command, values }` metadata onto the `revolve` node produced by a
 * revolve-based primitive command (`torus`, `sphere`, `cone`) so timeline re-edit preserves the
 * dedicated primitive schema instead of collapsing into generic Revolve (#1682, #1906).
 */
export function stampRevolvePrimitiveMade(
  commandId: ParametricRevolvePrimitiveId,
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
      command: commandId,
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
 * Stamps parametric `made: { command: 'torus', values }` metadata onto the `revolve` node
 * produced by the `torus` primitive command (#1682).
 */
export function stampTorusMade(
  builtDoc: StudioDoc,
  startIndex: number,
  values: Values,
): StudioDoc {
  return stampRevolvePrimitiveMade('torus', builtDoc, startIndex, values);
}

/**
 * Builds the in-place parametric re-edit command for a committed revolve-based primitive
 * (`torus`, `sphere`, or `cone`), restoring its native fields and 3D gizmos instead of
 * falling back to generic Revolve (#1682, #1906).
 */
export function revolvePrimitiveHistoryEditCommand(
  index: number,
  nodes: readonly ModelNode[],
): Command | null {
  const node = nodes[index];
  if (!isParametricRevolvePrimitiveNode(node)) return null;
  const made = node.made!;
  const commandId = made.command as ParametricRevolvePrimitiveId;
  const primitiveCmd = commands.find(c => c.id === commandId);
  if (!primitiveCmd?.build) return null;
  const count = typeof made.nodes === 'number' && Number.isInteger(made.nodes) && made.nodes > 0 ? made.nodes : 2;
  const start = index - count + 1;
  if (start < 0) return null;
  if (count === 2 && (node.sketch !== index - 1 || nodes[index - 1]?.kind !== 'sketch')) {
    return null;
  }
  const initialValues: Values = { ...made.values };
  const meta = REVOLVE_PRIMITIVE_EDIT_META[commandId];

  return {
    ...primitiveCmd,
    id: 'edit',
    label: meta.label,
    icon: meta.icon,
    group: 'modify',
    available: () => OK,
    defaults: () => ({ ...initialValues }),
    place: undefined,
    build(ctx: Ctx, values: Values): StudioDoc {
      const prefixDoc: StudioDoc = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, start) };
      const rebuilt = primitiveCmd.build!({ ...ctx, doc: prefixDoc }, values);
      const stamped = stampRevolvePrimitiveMade(commandId, rebuilt, start, values);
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

/**
 * Builds the in-place parametric re-edit command for a committed Torus feature (#1682).
 */
export function torusHistoryEditCommand(
  index: number,
  nodes: readonly ModelNode[],
): Command | null {
  const node = nodes[index];
  if (!isParametricTorusNode(node)) return null;
  return revolvePrimitiveHistoryEditCommand(index, nodes);
}
