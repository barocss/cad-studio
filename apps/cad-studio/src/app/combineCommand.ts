import {
  bodyName,
  refOf,
  selectedBodies,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import { withNode, type ModelNode } from '@barocss/cad-model/doc';

export type CombineOperation = 'union' | 'difference' | 'intersect';

const COMBINE_IDS: ReadonlySet<string> = new Set<CombineOperation>(['union', 'difference', 'intersect']);

export function isCombineCommandId(id: string | null | undefined): id is CombineOperation {
  return typeof id === 'string' && COMBINE_IDS.has(id);
}

const COMBINE_OP_OPTIONS: readonly { value: CombineOperation; label: string }[] = [
  { value: 'union', label: 'Union (Join)' },
  { value: 'difference', label: 'Subtract (Cut)' },
  { value: 'intersect', label: 'Intersect (Overlap)' },
];

function parseBodyIndex(raw: unknown, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(n) && n >= 0 && n < max ? n : -1;
}

function resolveDefaultPair(ctx: Ctx): [number, number] {
  const picked = selectedBodies(ctx.selection).filter(i => i >= 0 && i < ctx.bodies.length);
  const target = picked[0] ?? 0;
  const tool = picked[1] ?? ctx.bodies.findIndex((_, i) => i !== target);
  return [target, tool >= 0 ? tool : target];
}

function bodyChoiceOptions(ctx: Ctx): { value: string; label: string }[] {
  return ctx.bodies.map((body, index) => ({
    value: String(index),
    label: bodyName(ctx.doc, body) || `Body ${index + 1}`,
  }));
}

/** Swap Target and Tool body indices cleanly inside a Combine HUD's Values bag. */
export function swapCombineTargetAndTool(values: Values): Values {
  return {
    ...values,
    target: values.tool,
    tool: values.target,
  };
}

/**
 * Interactive Studio Combine HUD wrapper around `@barocss/cad-model`'s `union` / `difference` / `intersect`
 * commands (Overhaul #5):
 * - Opens immediately whenever `bodies.length >= 2` (both selection-first and command-first).
 * - Exposes live Operation selector (`Union` / `Subtract` / `Intersect`), Target Body, Tool Body,
 *   viewport click-to-pick, and 1-click Target/Tool swap before committing with full ⌘Z Undo/Redo.
 */
export function wrapCombineCommand(base: Command): Command {
  const defaultOp: CombineOperation = isCombineCommandId(base.id) ? base.id : 'union';
  return {
    ...base,
    available(ctx: Ctx) {
      return ctx.bodies.length >= 2
        ? { ok: true }
        : { ok: false, reason: 'Create or keep at least two solid bodies to combine.' };
    },
    fields(ctx: Ctx): Field[] {
      const choices = bodyChoiceOptions(ctx);
      return [
        { key: 'op', label: 'Operation', kind: 'choice', options: [...COMBINE_OP_OPTIONS] },
        { key: 'target', label: 'Target body', kind: 'choice', options: choices },
        { key: 'tool', label: 'Tool body', kind: 'choice', options: choices },
      ];
    },
    defaults(ctx: Ctx): Values {
      const [target, tool] = resolveDefaultPair(ctx);
      return {
        op: defaultOp,
        target: String(target),
        tool: String(tool),
      };
    },
    steps(ctx: Ctx, values: Values) {
      const targetIdx = parseBodyIndex(values.target, ctx.bodies.length);
      const toolIdx = parseBodyIndex(values.tool, ctx.bodies.length);
      const same = targetIdx >= 0 && targetIdx === toolIdx;
      const targetName = targetIdx >= 0 ? bodyName(ctx.doc, ctx.bodies[targetIdx]) : 'Click target body';
      const toolName = toolIdx >= 0 ? bodyName(ctx.doc, ctx.bodies[toolIdx]) : 'Click tool body';
      return [
        { label: 'Target', text: targetName, done: targetIdx >= 0 },
        { label: 'Tool', text: same ? `${toolName} (pick a different body)` : toolName, done: toolIdx >= 0 && !same },
      ];
    },
    onPick(ctx: Ctx, values: Values, hit) {
      const bodyIdx = hit.face?.body ?? hit.edge?.body ?? hit.vertex?.body;
      if (bodyIdx === undefined || bodyIdx < 0 || bodyIdx >= ctx.bodies.length) return null;
      const curTarget = parseBodyIndex(values.target, ctx.bodies.length);
      const curTool = parseBodyIndex(values.tool, ctx.bodies.length);
      // Shift+click retargets Target; plain click updates Tool (or swaps if clicking current Target).
      if (hit.additive) {
        if (bodyIdx === curTool) return swapCombineTargetAndTool(values);
        return { ...values, target: String(bodyIdx) };
      }
      if (bodyIdx === curTarget) return swapCombineTargetAndTool(values);
      return { ...values, tool: String(bodyIdx) };
    },
    build(ctx: Ctx, values: Values) {
      const targetIdx = parseBodyIndex(values.target, ctx.bodies.length);
      const toolIdx = parseBodyIndex(values.tool, ctx.bodies.length);
      if (targetIdx < 0 || toolIdx < 0) {
        throw new Error('Select two valid bodies to combine.');
      }
      if (targetIdx === toolIdx) {
        throw new Error('Target body and Tool body must be two different bodies.');
      }
      const op: CombineOperation = isCombineCommandId(String(values.op)) ? (values.op as CombineOperation) : defaultOp;
      const a = refOf(ctx.bodies[targetIdx]);
      const b = refOf(ctx.bodies[toolIdx]);
      const node: ModelNode = op === 'difference'
        ? { kind: 'difference', parent: a, tool: b }
        : { kind: op, left: a, right: b };
      return withNode(ctx.doc, node);
    },
  };
}
