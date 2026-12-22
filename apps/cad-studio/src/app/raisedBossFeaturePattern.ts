import { refOf, selectedBodies, type Command, type Ctx, type Field, type Values } from '@barocss/cad-model/app';
import { duplicateBody } from './mcadAxisUnconstrainedCommands';
import { withNode, type Axis, type BodyRef, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, refusal } from '@barocss/cad-model/engine';
import {
  isEarlierHoleOrBossPatternSource,
  resolveBossSourceNodeIndex,
  resolvePickedEarlierFeaturePatternSource,
} from './cutPatternSource';

const OK = { ok: true as const };

function activeParentBodyRef(ctx: Ctx): BodyRef | null {
  if (ctx.direct?.length) return null;
  const ids = selectedBodies(ctx.selection);
  if (ids.length !== 1 || !ctx.bodies[ids[0]]) return null;
  const ref = refOf(ctx.bodies[ids[0]]);
  return ref.side === 'solid' ? ref : null;
}

function resolveEarlierBossOrHoleSource(ctx: Ctx, parent: BodyRef): BodyRef | undefined {
  if (ctx.rectangularCutSource && ctx.rectangularCutSource.side === 'solid') {
    const mapped = resolveBossSourceNodeIndex(ctx.rectangularCutSource.node, parent, ctx.doc.nodes);
    const idx = mapped ?? ctx.rectangularCutSource.node;
    if (idx < parent.node) {
      const candidate: BodyRef = { node: idx, side: 'solid' };
      if (isEarlierHoleOrBossPatternSource(candidate, parent, ctx.doc.nodes)) return candidate;
    }
  }
  return resolvePickedEarlierFeaturePatternSource(ctx, parent);
}

function axisOffset(axis: Axis, delta: number): [number, number, number] {
  return axis === 'x' ? [delta, 0, 0] : axis === 'y' ? [0, delta, 0] : [0, 0, delta];
}

function fallbackUnionBossPattern(
  cmdId: string,
  doc: StudioDoc,
  parent: BodyRef,
  unionSource: BodyRef,
  values: Values,
): StudioDoc | null {
  const srcNode = doc.nodes[unionSource.node];
  if (!srcNode || srcNode.kind !== 'union') return null;
  const toolRef = srcNode.right;
  let curDoc = doc;
  let mergedRef: BodyRef = parent;

  if (cmdId === 'linear-feature-pattern') {
    const axis = values.axis;
    if (axis !== 'x' && axis !== 'y' && axis !== 'z') throw refusal('VALUE', 'Direction must be X, Y or Z.');
    const spacing = Number(values.spacing);
    if (!Number.isFinite(spacing) || spacing === 0 || Math.abs(spacing) > 10000) {
      throw refusal('VALUE', 'Spacing must be nonzero with magnitude at most 10000 mm.');
    }
    const count = Number(values.count);
    if (!Number.isInteger(count) || count < 2 || count > 64) {
      throw refusal('VALUE', 'Count must be a whole number from 2 to 64.');
    }
    for (let i = 1; i < count; i++) {
      const dup = duplicateBody(curDoc, toolRef, axisOffset(axis, spacing * i));
      curDoc = withNode(dup.doc, { kind: 'union', left: mergedRef, right: { node: dup.top, side: 'solid' } });
      mergedRef = { node: curDoc.nodes.length - 1, side: 'solid' };
    }
    return curDoc;
  }

  if (cmdId === 'rectangular-feature-pattern') {
    const axis = values.axis;
    const axis2 = values.axis2;
    if ((axis !== 'x' && axis !== 'y' && axis !== 'z') || (axis2 !== 'x' && axis2 !== 'y' && axis2 !== 'z') || axis === axis2) {
      throw refusal('VALUE', 'Rectangular feature pattern needs two different global directions X, Y or Z.');
    }
    const spacing = Number(values.spacing);
    const spacing2 = Number(values.spacing2);
    if (!Number.isFinite(spacing) || spacing <= 0 || spacing > 10000 || !Number.isFinite(spacing2) || spacing2 <= 0 || spacing2 > 10000) {
      throw refusal('VALUE', 'Spacing must be positive and at most 10000 mm.');
    }
    const count = Number(values.count);
    const count2 = Number(values.count2);
    if (!Number.isInteger(count) || !Number.isInteger(count2) || count < 1 || count2 < 1 || count > 64 || count2 > 64 || count * count2 > 64) {
      throw refusal('VALUE', 'Counts must be whole numbers from 1 to 64, with product at most 64.');
    }
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < count2; j++) {
        if (i === 0 && j === 0) continue;
        const off1 = axisOffset(axis, spacing * i);
        const off2 = axisOffset(axis2, spacing2 * j);
        const dup = duplicateBody(curDoc, toolRef, [off1[0] + off2[0], off1[1] + off2[1], off1[2] + off2[2]]);
        curDoc = withNode(dup.doc, { kind: 'union', left: mergedRef, right: { node: dup.top, side: 'solid' } });
        mergedRef = { node: curDoc.nodes.length - 1, side: 'solid' };
      }
    }
    return curDoc;
  }

  if (cmdId === 'circular-feature-pattern') {
    const axis = values.axis;
    if (axis !== 'x' && axis !== 'y' && axis !== 'z') throw refusal('VALUE', 'Axis must be X, Y or Z.');
    const count = Number(values.count);
    if (!Number.isInteger(count) || count < 2 || count > 64) {
      throw refusal('VALUE', 'Count must be a whole number from 2 to 64.');
    }
    const span = values.span === undefined ? 360 : Number(values.span);
    if (!Number.isFinite(span) || span <= 0 || span > 360) {
      throw refusal('VALUE', 'Span must be between 1° and 360°.');
    }
    const px = Number(values.px ?? 0);
    const py = Number(values.py ?? 0);
    const pz = Number(values.pz ?? 0);
    const hasPivot = Math.hypot(px, py, pz) > 1e-9;
    const isFull = span >= 360;
    for (let i = 1; i < count; i++) {
      const angle = isFull ? (360 * i) / count : (span * i) / (count - 1);
      const dup = duplicateBody(curDoc, toolRef, copy => ({
        kind: 'rotate',
        parent: copy,
        axis,
        angle,
        ...(hasPivot ? { pivot: [px, py, pz] as [number, number, number] } : {}),
      }));
      curDoc = withNode(dup.doc, { kind: 'union', left: mergedRef, right: { node: dup.top, side: 'solid' } });
      mergedRef = { node: curDoc.nodes.length - 1, side: 'solid' };
    }
    return curDoc;
  }

  return null;
}

/**
 * Wraps `linear-feature-pattern`, `rectangular-feature-pattern`, and `circular-feature-pattern` so
 * 3D raised-boss face/edge picking and earlier-boss History selection work seamlessly across X/Y/Z.
 */
export function wrapRaisedBossFeaturePatternCommand(base: Command): Command {
  return {
    ...base,
    available(ctx: Ctx) {
      const baseAvail = base.available(ctx);
      if (baseAvail.ok) return baseAvail;
      const parent = activeParentBodyRef(ctx);
      if (!parent) return baseAvail;
      const earlier = resolveEarlierBossOrHoleSource(ctx, parent);
      return earlier ? OK : baseAvail;
    },
    ...(base.fields
      ? {
          fields(ctx: Ctx, values: Values): readonly Field[] {
            const parent = activeParentBodyRef(ctx);
            const earlier = parent ? resolveEarlierBossOrHoleSource(ctx, parent) : undefined;
            const ctxWithSource = earlier ? { ...ctx, rectangularCutSource: earlier } : ctx;
            const raw = base.fields!(ctxWithSource, values);
            if (!earlier) return raw;
            return raw.map(field => {
              if ((field.key === 'axis' || field.key === 'axis2') && field.kind === 'choice') {
                const hasZ = field.options.some(o => o.value === 'z');
                return hasZ ? field : { ...field, options: [...field.options, { value: 'z', label: 'Z' }] };
              }
              if (base.id === 'linear-feature-pattern' && field.key === 'spacing' && field.kind === 'mm') {
                return { ...field, min: -10000 };
              }
              return field;
            });
          },
        }
      : {}),
    ...(base.build
      ? {
          build(ctx: Ctx, values: Values): StudioDoc {
            const parent = activeParentBodyRef(ctx);
            const earlier = parent ? resolveEarlierBossOrHoleSource(ctx, parent) : undefined;
            const ctxWithSource = earlier ? { ...ctx, rectangularCutSource: earlier } : ctx;
            if (!earlier) {
              return base.build!(ctx, values);
            }
            try {
              const nativeCandidate = base.build!(ctxWithSource, values);
              const ev = evaluateDoc(nativeCandidate, 0);
              if (ev.ok) return nativeCandidate;
            } catch {
              // Fall back when running against an older pinned SDK before native earlier-boss source admission.
            }
            if (parent) {
              const fallback = fallbackUnionBossPattern(base.id, ctx.doc, parent, earlier, values);
              if (fallback) {
                const ev = evaluateDoc(fallback, 0);
                if (!ev.ok) throw refusal('VALUE', ev.error.detail || 'Failed to evaluate raised-boss feature pattern.');
                return fallback;
              }
            }
            return base.build!(ctxWithSource, values);
          },
        }
      : {}),
  };
}
