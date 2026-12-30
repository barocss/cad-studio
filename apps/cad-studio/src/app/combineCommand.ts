import {
  bodyName,
  commandById,
  refOf,
  selectedBodies,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import { withNode, type ModelNode } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { formatStudioBodyName } from './humanizeEntityIds';

export type CombineOperation = 'union' | 'difference' | 'intersect';

const COMBINE_IDS: ReadonlySet<string> = new Set<CombineOperation>(['union', 'difference', 'intersect']);

export function isCombineCommandId(id: string | null | undefined): id is CombineOperation {
  return typeof id === 'string' && COMBINE_IDS.has(id);
}

/** True for all Combine/Boolean HUD commands, including `subtract-keep-tool` (#1362). */
export function isCombineHudCommandId(id: string | null | undefined): id is CombineOperation | 'subtract-keep-tool' {
  return isCombineCommandId(id) || id === 'subtract-keep-tool';
}

export type CombineTitleKey = 'hud.choice.union' | 'hud.choice.subtract' | 'hud.choice.intersect';

/**
 * Returns the localized operation title key for Combine/Boolean HUD dialogs
 * so the header updates dynamically when switching between Union, Subtract, and Intersect.
 */
export function resolveCombineOperationTitleKey(
  cmdId: string | null | undefined,
  opValue: unknown,
): CombineTitleKey | null {
  if (!isCombineHudCommandId(cmdId)) return null;
  if (opValue === 'difference') return 'hud.choice.subtract';
  if (opValue === 'intersect') return 'hud.choice.intersect';
  if (opValue === 'union') return 'hud.choice.union';
  return cmdId === 'difference' || cmdId === 'subtract-keep-tool'
    ? 'hud.choice.subtract'
    : cmdId === 'intersect'
      ? 'hud.choice.intersect'
      : 'hud.choice.union';
}

function boundsOverlapOrTouch3D(
  a: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] },
  b: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] },
  strictOverlap: boolean,
): boolean {
  const eps = strictOverlap ? 1e-6 : -1e-4;
  for (let k = 0; k < 3; k++) {
    if (strictOverlap) {
      if (a.max[k] <= b.min[k] + eps || b.max[k] <= a.min[k] + eps) return false;
    } else {
      if (a.max[k] < b.min[k] + eps || b.max[k] < a.min[k] + eps) return false;
    }
  }
  return true;
}

function combineOpOptions(): { value: CombineOperation; label: string }[] {
  const locale = loadStudioLocale();
  return [
    { value: 'union', label: studioT(locale, 'combine.op.union') },
    { value: 'difference', label: studioT(locale, 'combine.op.difference') },
    { value: 'intersect', label: studioT(locale, 'combine.op.intersect') },
  ];
}

function parseBodyIndex(raw: unknown, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(n) && n >= 0 && n < max ? n : -1;
}

function resolveDefaultPair(ctx: Ctx): [number, number] {
  const isVisible = (i: number) => {
    const b = ctx.bodies[i];
    if (!b) return false;
    return !ctx.doc.bodies?.[b.key]?.hidden;
  };
  const picked = selectedBodies(ctx.selection).filter(i => i >= 0 && i < ctx.bodies.length);
  const pickedVisible = picked.filter(isVisible);
  const visibleIndices = ctx.bodies.map((_, i) => i).filter(isVisible);
  const target = pickedVisible[0] ?? visibleIndices[0] ?? picked[0] ?? 0;
  const tool = pickedVisible[1]
    ?? visibleIndices.find(i => i !== target)
    ?? picked.find(i => i !== target)
    ?? ctx.bodies.findIndex((_, i) => i !== target && isVisible(i));
  return [target, tool >= 0 ? tool : target];
}

const TRANSFORM_ORIGIN_LABEL_KEYS: Readonly<Record<string, 'cmd.move' | 'cmd.rotate' | 'cmd.scale' | 'cmd.mirror' | 'cmd.linearPattern' | 'cmd.circularPattern' | 'cmd.curvePattern'>> = Object.freeze({
  move: 'cmd.move',
  rotate: 'cmd.rotate',
  scale: 'cmd.scale',
  mirror: 'cmd.mirror',
  'linear-pattern': 'cmd.linearPattern',
  'circular-pattern': 'cmd.circularPattern',
  'curve-body-pattern': 'cmd.curvePattern',
});

/**
 * Produces unique, human-readable labels for Combine Target/Tool dropdowns and steps so two
 * bodies sharing the same base name (e.g. an extruded solid and its moved/mirrored copy) are
 * never indistinguishable (#1373).
 */
export function disambiguateCombineBodyLabels(
  doc: Ctx['doc'],
  bodies: Ctx['bodies'],
  locale = loadStudioLocale(),
): string[] {
  const baseLabels = bodies.map((body, index) => {
    const raw = formatStudioBodyName(doc, body, bodies, locale) || `Body ${index + 1}`;
    return formatTreeFeatureLabel(raw, locale);
  });
  const counts = new Map<string, number>();
  for (const label of baseLabels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return bodies.map((body, index) => {
    const base = baseLabels[index];
    if ((counts.get(base) ?? 0) <= 1) return base;
    const nodeIdx = body.ref?.node;
    const node = nodeIdx !== undefined ? doc.nodes[nodeIdx] : undefined;
    const kindKey = node ? TRANSFORM_ORIGIN_LABEL_KEYS[node.kind] : undefined;
    const kindTag = kindKey ? studioT(locale, kindKey) : '';
    const suffix = kindTag && !base.includes(kindTag) ? ` · ${kindTag} (#${index + 1})` : ` (#${index + 1})`;
    return `${base}${suffix}`;
  });
}

function bodyChoiceOptions(ctx: Ctx): { value: string; label: string }[] {
  const labels = disambiguateCombineBodyLabels(ctx.doc, ctx.bodies, loadStudioLocale());
  return ctx.bodies.map((_, index) => ({
    value: String(index),
    label: labels[index],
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
  const defaultOp: CombineOperation = base.id === 'subtract-keep-tool'
    ? 'difference'
    : isCombineCommandId(base.id)
      ? base.id
      : 'union';
  const defaultKeepTool = base.id === 'subtract-keep-tool' ? 'yes' : 'no';
  return {
    ...base,
    available(ctx: Ctx) {
      return ctx.bodies.length >= 2
        ? { ok: true }
        : { ok: false, code: 'COMBINE_TWO_BODIES', reason: studioT(loadStudioLocale(), 'combine.err.needTwoBodies') };
    },
    fields(ctx: Ctx): Field[] {
      const locale = loadStudioLocale();
      const choices = bodyChoiceOptions(ctx);
      return [
        { key: 'op', label: studioT(locale, 'combine.field.op'), kind: 'choice', options: combineOpOptions() },
        { key: 'target', label: studioT(locale, 'combine.field.target'), kind: 'choice', options: choices },
        { key: 'tool', label: studioT(locale, 'combine.field.tool'), kind: 'choice', options: choices },
        {
          key: 'keepTool',
          label: studioT(locale, 'combine.field.keepTool'),
          kind: 'choice',
          options: [
            { value: 'no', label: studioT(locale, 'combine.keepTool.no') },
            { value: 'yes', label: studioT(locale, 'combine.keepTool.yes') },
          ],
          when: v => v.op === 'difference' || v.op === 'intersect',
        },
        {
          key: 'offset',
          label: studioT(locale, 'combine.field.clearanceOffset'),
          kind: 'mm',
          min: 0,
          step: 0.1,
          when: v => v.op === 'difference',
        },
      ];
    },
    defaults(ctx: Ctx): Values {
      const [target, tool] = resolveDefaultPair(ctx);
      return {
        op: defaultOp,
        target: String(target),
        tool: String(tool),
        keepTool: defaultKeepTool,
        offset: 0,
      };
    },
    steps(ctx: Ctx, values: Values) {
      const locale = loadStudioLocale();
      const targetIdx = parseBodyIndex(values.target, ctx.bodies.length);
      const toolIdx = parseBodyIndex(values.tool, ctx.bodies.length);
      const same = targetIdx >= 0 && targetIdx === toolIdx;
      const targetBody = targetIdx >= 0 ? ctx.bodies[targetIdx] : undefined;
      const toolBody = toolIdx >= 0 ? ctx.bodies[toolIdx] : undefined;
      const disambiguated = disambiguateCombineBodyLabels(ctx.doc, ctx.bodies, locale);
      const targetName = targetIdx >= 0 ? disambiguated[targetIdx] : studioT(locale, 'combine.field.target');
      const toolName = toolIdx >= 0 ? disambiguated[toolIdx] : studioT(locale, 'combine.field.tool');
      const op: CombineOperation = isCombineCommandId(String(values.op)) ? (values.op as CombineOperation) : defaultOp;
      const hasSheet = targetBody?.topology?.kind === 'sheet' || toolBody?.topology?.kind === 'sheet';
      const rawOffset = values.offset === undefined || values.offset === '' ? 0 : Number(values.offset);
      const offsetPad = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
      const paddedToolBounds = toolBody && offsetPad > 0
        ? {
            min: [toolBody.mesh.bounds.min[0] - offsetPad, toolBody.mesh.bounds.min[1] - offsetPad, toolBody.mesh.bounds.min[2] - offsetPad] as const,
            max: [toolBody.mesh.bounds.max[0] + offsetPad, toolBody.mesh.bounds.max[1] + offsetPad, toolBody.mesh.bounds.max[2] + offsetPad] as const,
          }
        : toolBody?.mesh.bounds;
      const disjointUnion = !same && !hasSheet && op === 'union' && targetBody && toolBody
        && !boundsOverlapOrTouch3D(targetBody.mesh.bounds, toolBody.mesh.bounds, false);
      const disjointIntersect = !same && !hasSheet && op === 'intersect' && targetBody && toolBody
        && !boundsOverlapOrTouch3D(targetBody.mesh.bounds, toolBody.mesh.bounds, true);
      const disjointDifference = !same && !hasSheet && op === 'difference' && targetBody && paddedToolBounds
        && !boundsOverlapOrTouch3D(targetBody.mesh.bounds, paddedToolBounds, true);
      return [
        { label: studioT(locale, 'combine.step.target'), text: targetName, done: targetIdx >= 0 && targetBody?.topology?.kind !== 'sheet' },
        {
          label: studioT(locale, 'combine.step.tool'),
          text: same
            ? studioT(locale, 'combine.step.pickDifferent', { name: toolName })
            : hasSheet
              ? studioT(locale, 'combine.err.sheetNotSupported')
              : disjointUnion
                ? studioT(locale, 'combine.err.disjointUnion')
                : disjointIntersect
                  ? studioT(locale, 'combine.err.disjointIntersect')
                  : disjointDifference
                    ? studioT(locale, 'combine.err.disjointDifference')
                    : toolName,
          done: toolIdx >= 0 && !same && !hasSheet && !disjointUnion && !disjointIntersect && !disjointDifference,
        },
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
      const locale = loadStudioLocale();
      if (targetIdx < 0 || toolIdx < 0) {
        throw new Error(studioT(locale, 'combine.err.selectTwoValid'));
      }
      if (targetIdx === toolIdx) {
        throw new Error(studioT(locale, 'combine.err.mustBeDifferent'));
      }
      const targetBody = ctx.bodies[targetIdx];
      const toolBody = ctx.bodies[toolIdx];
      if (targetBody?.topology?.kind === 'sheet' || toolBody?.topology?.kind === 'sheet') {
        throw new Error(studioT(locale, 'combine.err.sheetNotSupported'));
      }
      const op: CombineOperation = isCombineCommandId(String(values.op)) ? (values.op as CombineOperation) : defaultOp;
      const keepTool = String(values.keepTool ?? '') === 'yes';
      const rawOffset = values.offset === undefined || values.offset === '' ? 0 : Number(values.offset);
      const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
      // Enforce @barocss/cad-model's disjoint-union (#523 / cad#4163), empty/disjoint-intersect (#518 / cad#4169),
      // and disjoint-difference (#531) guards before mutating the document.
      if (op === 'difference' && targetBody && toolBody) {
        const paddedTool = offset > 0
          ? {
              min: [toolBody.mesh.bounds.min[0] - offset, toolBody.mesh.bounds.min[1] - offset, toolBody.mesh.bounds.min[2] - offset] as const,
              max: [toolBody.mesh.bounds.max[0] + offset, toolBody.mesh.bounds.max[1] + offset, toolBody.mesh.bounds.max[2] + offset] as const,
            }
          : toolBody.mesh.bounds;
        if (!boundsOverlapOrTouch3D(targetBody.mesh.bounds, paddedTool, true)) {
          throw new Error(studioT(locale, 'combine.err.disjointDifference'));
        }
        if (offset === 0 && !keepTool) {
          const canonical = commandById('difference');
          if (canonical?.build) {
            const pairCtx: Ctx = {
              ...ctx,
              selection: { faces: [], edges: [], bodies: [targetIdx, toolIdx] },
            };
            return canonical.build(pairCtx, values);
          }
        }
      }
      if (op === 'union' || op === 'intersect') {
        if (op === 'union' && targetBody && toolBody && !boundsOverlapOrTouch3D(targetBody.mesh.bounds, toolBody.mesh.bounds, false)) {
          throw new Error(studioT(locale, 'combine.err.disjointUnion'));
        }
        if (op === 'intersect' && targetBody && toolBody && !boundsOverlapOrTouch3D(targetBody.mesh.bounds, toolBody.mesh.bounds, true)) {
          throw new Error(studioT(locale, 'combine.err.disjointIntersect'));
        }
        const canonical = commandById(op);
        if (canonical?.build) {
          const pairCtx: Ctx = {
            ...ctx,
            selection: { faces: [], edges: [], bodies: [targetIdx, toolIdx] },
          };
          return canonical.build(pairCtx, values);
        }
      }
      const a = refOf(targetBody);
      const b = refOf(toolBody);
      const node: ModelNode = op === 'difference'
        ? { kind: 'difference', parent: a, tool: b, ...(keepTool ? { keepTool: true } : {}), ...(offset > 0 ? { offset } : {}) }
        : op === 'intersect'
          ? { kind: 'intersect', left: a, right: b, ...(keepTool ? { keepTool: true } : {}) }
          : { kind: op, left: a, right: b };
      return withNode(ctx.doc, node);
    },
  };
}
