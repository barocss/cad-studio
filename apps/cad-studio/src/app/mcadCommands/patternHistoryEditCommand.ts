import {
  editCommand,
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
  type BodyRef,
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
  appendArbitraryAxisRotation,
  dot3,
  formatVec3Value,
  normalizeVec3,
  oneSelectedBody,
  parseVec3Value,
  r1,
  r2,
  r6,
  type CommandHandle,
} from './axisMathHelpers';
import {
  axisUnitVec,
  buildSkippedLinearPatternDoc,
  detect2DLinearPatternPair,
  dominantAxisOf,
  formatPickedDirectionTag,
  parsePatternSkipIndices,
  resolveLinearPatternGroupIndices,
} from './patternCommandWrappers';

/**
 * Builds an interactive HUD + 3D Gizmo re-edit command for `linear-pattern` (1D, 2D pair, or
 * skipped-instance `union` with `made.command === 'linear-pattern'`) and `circular-pattern` (#1470, #1509).
 */
export function createPatternHistoryEditCommand(index: number, doc: StudioDoc): Command | null {
  const node = doc.nodes[index];
  if (!node) return null;

  if (node.kind === 'circular-pattern') {
    const raw = editCommand(index, doc.nodes, doc);
    if (!raw) return null;
    const pivot = node.pivot;
    const px = pivot ? dimNumber(pivot[0], doc.parameters) : undefined;
    const py = pivot ? dimNumber(pivot[1], doc.parameters) : undefined;
    const pz = pivot ? dimNumber(pivot[2], doc.parameters) : undefined;
    return {
      ...raw,
      icon: 'cad-pattern-circular',
      fields: (_ctx, v) => {
        const baseFields = (raw.fields ? [...raw.fields(_ctx, v)] : []).map(f => {
          if (f.key === 'count') {
            return { ...f, kind: 'count' as const, min: 2, max: 64, step: 1 };
          }
          if (f.key === 'span' || f.key === 'step' || f.key === 'spacing' || f.key === 'angle') {
            return { ...f, kind: 'deg' as const, min: 1, max: 360, step: 5 };
          }
          return f;
        });
        if (!baseFields.some(f => f.key === 'axis' || f.key === 'patternAxis')) {
          baseFields.unshift({
            key: 'axis',
            label: 'Axis',
            kind: 'choice' as const,
            options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }],
          });
        }
        if (!baseFields.some(f => f.key === 'result')) {
          baseFields.push({
            key: 'result',
            label: 'Result',
            kind: 'choice' as const,
            options: [
              { value: 'single', label: 'Single body' },
              { value: 'separate', label: 'Separate bodies' },
            ],
          });
        }
        return baseFields;
      },
      defaults: ctx => ({
        ...(raw.defaults ? raw.defaults(ctx) : {}),
        axis: node.axis,
        result: 'single',
        ...(node.axisVector ? { axisVector: formatVec3Value(node.axisVector) } : {}),
        ...(px !== undefined && Number.isFinite(px) ? { pivotX: px } : {}),
        ...(py !== undefined && Number.isFinite(py) ? { pivotY: py } : {}),
        ...(pz !== undefined && Number.isFinite(pz) ? { pivotZ: pz } : {}),
      }),
      build: (ctx, v) => {
        if (!raw.build) return ctx.doc;
        const built = raw.build(ctx, v);
        const target = built.nodes[index];
        if (!target || target.kind !== 'circular-pattern') return built;
        const nextAxis = (v.axis === 'x' || v.axis === 'y' || v.axis === 'z') ? (v.axis as Axis) : target.axis;
        const count = Math.max(2, Math.round(Number(v.count ?? target.count)));
        const span = typeof target.span === 'number' && Number.isFinite(target.span)
          ? target.span
          : (Number.isFinite(Number(v.span)) ? Number(v.span) : 360);
        // Full 360° circle uses equal angular division `360 / count` (never `360 / (count - 1)`, #1898).
        const stepDeg = Math.round((span >= 360 ? 360 / count : span / Math.max(1, count - 1)) * 1e6) / 1e6;
        if (v.result === 'separate' && index === built.nodes.length - 1) {
          const baseNodes = built.nodes.slice(0, index);
          const pivotVec = target.pivot;
          const nextNodes: ModelNode[] = [...baseNodes];
          for (let c = 1; c < count; c++) {
            nextNodes.push({
              kind: 'rotate',
              parent: target.parent,
              axis: nextAxis,
              angle: Math.round(stepDeg * c * 1e6) / 1e6,
              ...(pivotVec ? { pivot: pivotVec } : {}),
            });
          }
          return { ...built, nodes: nextNodes };
        }
        const updated: ModelNode = {
          ...target,
          axis: nextAxis,
          count,
          angle: stepDeg,
          ...(nextAxis !== node.axis ? { axisVector: undefined } : {}),
        };
        return { ...built, nodes: built.nodes.map((n, i) => (i === index ? updated : n)) };
      },
    };
  }

  const pair = detect2DLinearPatternPair(doc.nodes, index);
  const madeLinear = node.kind === 'union' && node.made?.command === 'linear-pattern' && node.made.nodes ? node.made : null;
  if (node.kind !== 'linear-pattern' && !madeLinear) return null;

  const is2DOrSkipped = Boolean(pair || madeLinear);
  if (!is2DOrSkipped && node.kind === 'linear-pattern') {
    const raw = editCommand(index, doc.nodes, doc);
    if (!raw) return null;
    const baseAxis = node.axis;
    const baseSpacing = dimNumber(node.spacing, doc.parameters);
    const baseCount = node.count;
    return {
      ...raw,
      icon: 'cad-pattern-linear',
      fields: (_ctx, v) => {
        const baseFields = (raw.fields ? [...raw.fields(_ctx, v)] : []).map(f =>
          f.key === 'count' ? { ...f, kind: 'count' as const, min: 2, max: 24, step: 1 } : f,
        );
        if (!baseFields.some(f => f.key === 'count2')) {
          const resultIdx = baseFields.findIndex(f => f.key === 'result');
          const extra: Field[] = [
            { key: 'count2', label: 'Count 2 (1: single row)', kind: 'count', min: 1, max: 20 },
            {
              key: 'axis2',
              label: 'Direction 2',
              kind: 'choice',
              options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }].filter(o => o.value !== String(v?.axis ?? baseAxis)),
              when: vals => Number(vals.count2 ?? 1) > 1,
            },
            { key: 'spacing2', label: 'Spacing 2', kind: 'mm', when: vals => Number(vals.count2 ?? 1) > 1 },
            { key: 'skipIndices', label: 'Skip instances', kind: 'text', maxLength: 64, optional: true },
          ];
          if (resultIdx >= 0) baseFields.splice(resultIdx, 0, ...extra);
          else baseFields.push(...extra);
        }
        return baseFields;
      },
      defaults: ctx => ({
        ...(raw.defaults ? raw.defaults(ctx) : { axis: baseAxis, spacing: baseSpacing, count: baseCount, result: node.result ?? 'one' }),
        count2: 1,
        axis2: baseAxis === 'y' ? 'x' : 'y',
        spacing2: baseSpacing,
        skipIndices: '',
      }),
      handles: (ctx, v) => {
        const body = oneSelectedBody(ctx) ?? ctx.bodies.find(b => refOf(b).node === index) ?? ctx.bodies[0];
        if (!body) return [];
        const c: Vec3 = [
          (body.mesh.bounds.min[0] + body.mesh.bounds.max[0]) / 2,
          (body.mesh.bounds.min[1] + body.mesh.bounds.max[1]) / 2,
          (body.mesh.bounds.min[2] + body.mesh.bounds.max[2]) / 2,
        ];
        const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
        const dir1 = axisUnitVec(axis1);
        const s1 = Number(v.spacing ?? baseSpacing);
        const n1 = Math.max(2, Math.round(Number(v.count ?? baseCount)));
        const out: CommandHandle[] = [
          { key: 'spacing', at: [c[0] + dir1[0] * s1, c[1] + dir1[1] * s1, c[2] + dir1[2] * s1], dir: dir1 },
          { key: 'count', at: [c[0] + dir1[0] * s1 * (n1 - 1), c[1] + dir1[1] * s1 * (n1 - 1), body.mesh.bounds.max[2] + 6], dir: dir1, min: 2, max: 24, step: 1, unit: '' },
        ];
        const n2 = Number(v.count2 ?? 1);
        if (n2 > 1) {
          const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
          const dir2 = axisUnitVec(axis2);
          const s2 = Number(v.spacing2 ?? s1);
          out.push({ key: 'spacing2', at: [c[0] + dir2[0] * s2, c[1] + dir2[1] * s2, c[2] + dir2[2] * s2], dir: dir2 });
        }
        return out;
      },
      build: (ctx, v) => {
        const n1 = Number(v.count);
        const n2 = Math.max(1, Math.round(Number(v.count2 ?? 1)));
        const skipList = parsePatternSkipIndices(v.skipIndices, Math.max(1, n1) * n2);
        if (n2 <= 1 && skipList.length === 0 && raw.build) {
          return raw.build(ctx, v);
        }
        const s1 = Number(v.spacing);
        const s2 = Number(v.spacing2 ?? s1);
        const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
        const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
        const prefix = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, index) };
        const suffix = ctx.doc.nodes.slice(index + 1);
        if (suffix.length > 0) {
          // Only expand in-place safely when at tail; otherwise update primary in place.
          return raw.build ? raw.build(ctx, v) : ctx.doc;
        }
        if (skipList.length > 0) {
          return buildSkippedLinearPatternDoc(prefix, node.parent, {
            dir1: axisUnitVec(axis1),
            axis1,
            spacing1: s1,
            count1: n1,
            dir2: axisUnitVec(axis2),
            axis2,
            spacing2: s2,
            count2: n2,
            skipSet: new Set(skipList),
            separate: v.result === 'separate',
            valuesSnapshot: { ...v, skipIndices: skipList.join(', ') },
          });
        }
        const d1 = withNode(prefix, {
          kind: 'linear-pattern',
          parent: node.parent,
          axis: axis1,
          spacing: s1,
          count: n1,
          ...(v.result === 'separate' ? { result: 'separate' as const } : {}),
        });
        return withNode(d1, {
          kind: 'linear-pattern',
          parent: { node: d1.nodes.length - 1, side: 'solid' },
          axis: axis2,
          spacing: s2,
          count: n2,
          ...(v.result === 'separate' ? { result: 'separate' as const } : {}),
        });
      },
    };
  }

  // Unified 2D Linear Pattern pair OR skipped-instance Linear Pattern editor
  const startIdx = pair ? pair.primary : index - (madeLinear!.nodes! - 1);
  const endIdx = pair ? pair.secondary : index;
  const primaryNode = pair ? (doc.nodes[pair.primary] as Extract<ModelNode, { kind: 'linear-pattern' }>) : null;
  const secondaryNode = pair ? (doc.nodes[pair.secondary] as Extract<ModelNode, { kind: 'linear-pattern' }>) : null;
  const seedRef: BodyRef = primaryNode
    ? primaryNode.parent
    : (() => {
        const firstAdded = doc.nodes[startIdx];
        if (firstAdded && 'parent' in firstAdded && firstAdded.parent) return firstAdded.parent as BodyRef;
        return { node: Math.max(0, startIdx - 1), side: 'solid' };
      })();

  const initAxis1: Axis = primaryNode
    ? primaryNode.axis
    : ((madeLinear?.values?.axis === 'y' || madeLinear?.values?.axis === 'z' ? madeLinear.values.axis : 'x') as Axis);
  const initSpacing1 = primaryNode
    ? dimNumber(primaryNode.spacing, doc.parameters)
    : Number(madeLinear?.values?.spacing ?? 20);
  const initCount1 = primaryNode
    ? primaryNode.count
    : Number(madeLinear?.values?.count ?? 3);
  const initAxis2: Axis = secondaryNode
    ? secondaryNode.axis
    : ((madeLinear?.values?.axis2 === 'x' || madeLinear?.values?.axis2 === 'z' ? madeLinear.values.axis2 : 'y') as Axis);
  const initSpacing2 = secondaryNode
    ? dimNumber(secondaryNode.spacing, doc.parameters)
    : Number(madeLinear?.values?.spacing2 ?? 20);
  const initCount2 = secondaryNode
    ? secondaryNode.count
    : Number(madeLinear?.values?.count2 ?? 1);
  const initSkip = String(madeLinear?.values?.skipIndices ?? '');
  const initResult = String(secondaryNode?.result ?? primaryNode?.result ?? madeLinear?.values?.result ?? 'one');

  return {
    id: 'edit',
    label: 'Linear pattern',
    icon: 'cad-pattern-linear',
    group: 'pattern',
    hint: 'Edit 2D linear pattern directions, counts, spacing, and skipped instances',
    available: () => OK,
    fields: (_ctx, v) => [
      { key: 'axis', label: 'Direction', kind: 'choice', options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }] },
      { key: 'spacing', label: 'Spacing', kind: 'mm' },
      { key: 'count', label: 'Count', kind: 'count', min: 2, max: 24 },
      { key: 'count2', label: 'Count 2 (1: single row)', kind: 'count', min: 1, max: 20 },
      {
        key: 'axis2',
        label: 'Direction 2',
        kind: 'choice',
        options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }].filter(o => o.value !== String(v?.axis ?? initAxis1)),
        when: vals => Number(vals.count2 ?? 1) > 1,
      },
      { key: 'spacing2', label: 'Spacing 2', kind: 'mm', when: vals => Number(vals.count2 ?? 1) > 1 },
      { key: 'skipIndices', label: 'Skip instances', kind: 'text', maxLength: 64, optional: true },
      { key: 'result', label: 'Result', kind: 'choice', options: [{ value: 'one', label: 'One body' }, { value: 'separate', label: 'Separate bodies' }] },
    ],
    defaults: () => ({
      axis: initAxis1,
      spacing: initSpacing1,
      count: initCount1,
      count2: initCount2,
      axis2: initAxis2,
      spacing2: initSpacing2,
      skipIndices: initSkip,
      result: initResult,
    }),
    handles: (ctx, v) => {
      const body = ctx.bodies.find(b => refOf(b).node === endIdx) ?? oneSelectedBody(ctx) ?? ctx.bodies[0];
      if (!body) return [];
      const c: Vec3 = [
        (body.mesh.bounds.min[0] + body.mesh.bounds.max[0]) / 2,
        (body.mesh.bounds.min[1] + body.mesh.bounds.max[1]) / 2,
        (body.mesh.bounds.min[2] + body.mesh.bounds.max[2]) / 2,
      ];
      const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
      const dir1 = axisUnitVec(axis1);
      const s1 = Number(v.spacing ?? initSpacing1);
      const n1 = Math.max(2, Math.round(Number(v.count ?? initCount1)));
      const out: CommandHandle[] = [
        { key: 'spacing', at: [c[0] + dir1[0] * s1, c[1] + dir1[1] * s1, c[2] + dir1[2] * s1], dir: dir1 },
        { key: 'count', at: [c[0] + dir1[0] * s1 * (n1 - 1), c[1] + dir1[1] * s1 * (n1 - 1), body.mesh.bounds.max[2] + 6], dir: dir1, min: 2, max: 24, step: 1, unit: '' },
      ];
      const n2 = Number(v.count2 ?? 1);
      if (n2 > 1) {
        const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
        const dir2 = axisUnitVec(axis2);
        const s2 = Number(v.spacing2 ?? initSpacing2);
        out.push({ key: 'spacing2', at: [c[0] + dir2[0] * s2, c[1] + dir2[1] * s2, c[2] + dir2[2] * s2], dir: dir2 });
      }
      return out;
    },
    build: (ctx, v) => {
      const axis1 = (v.axis === 'y' || v.axis === 'z' ? v.axis : 'x') as Axis;
      const s1 = Number(v.spacing);
      const n1 = Number(v.count);
      const n2 = Math.max(1, Math.round(Number(v.count2 ?? 1)));
      const axis2 = (v.axis2 === 'x' || v.axis2 === 'z' ? v.axis2 : 'y') as Axis;
      const s2 = Number(v.spacing2 ?? s1);
      if (!Number.isInteger(n1) || n1 < 2 || n1 > 24) {
        throw refusal('VALUE', 'Linear pattern Count must be a whole number from 2 to 24.');
      }
      if (!Number.isFinite(s1) || s1 === 0) {
        throw refusal('VALUE', 'Linear pattern Spacing must be a finite nonzero distance.');
      }
      if (n2 > 1 && (!Number.isInteger(n2) || n2 > 20)) {
        throw refusal('VALUE', 'Linear pattern Count 2 must be a whole number from 1 to 20.');
      }
      if (n2 > 1 && (!Number.isFinite(s2) || s2 === 0)) {
        throw refusal('VALUE', 'Linear pattern Spacing 2 must be a finite nonzero distance.');
      }
      if (n2 > 1 && axis1 === axis2) {
        throw refusal('VALUE', 'Linear pattern Direction 2 must be a different axis from Direction 1.');
      }
      const separate = v.result === 'separate';
      const skipList = parsePatternSkipIndices(v.skipIndices, n1 * n2);
      const hasTail = endIdx < ctx.doc.nodes.length - 1;
      if (hasTail && pair && skipList.length === 0 && n2 > 1) {
        // In-place update preserving downstream node indices
        const nextNodes = ctx.doc.nodes.slice();
        nextNodes[pair.primary] = {
          ...(nextNodes[pair.primary] as Extract<ModelNode, { kind: 'linear-pattern' }>),
          axis: axis1,
          spacing: s1,
          count: n1,
          ...(separate ? { result: 'separate' as const } : { result: undefined }),
        };
        nextNodes[pair.secondary] = {
          ...(nextNodes[pair.secondary] as Extract<ModelNode, { kind: 'linear-pattern' }>),
          axis: axis2,
          spacing: s2,
          count: n2,
          ...(separate ? { result: 'separate' as const } : { result: undefined }),
        };
        return { ...ctx.doc, nodes: nextNodes };
      }
      const prefix: StudioDoc = { ...ctx.doc, nodes: ctx.doc.nodes.slice(0, startIdx) };
      if (skipList.length > 0) {
        return buildSkippedLinearPatternDoc(prefix, seedRef, {
          dir1: axisUnitVec(axis1),
          axis1,
          spacing1: s1,
          count1: n1,
          dir2: axisUnitVec(axis2),
          axis2,
          spacing2: s2,
          count2: n2,
          skipSet: new Set(skipList),
          separate,
          valuesSnapshot: { axis: axis1, spacing: s1, count: n1, count2: n2, axis2, spacing2: s2, skipIndices: skipList.join(', '), result: separate ? 'separate' : 'one' },
        });
      }
      const d1 = withNode(prefix, {
        kind: 'linear-pattern',
        parent: seedRef,
        axis: axis1,
        spacing: s1,
        count: n1,
        ...(separate ? { result: 'separate' as const } : {}),
      });
      if (n2 <= 1) return d1;
      return withNode(d1, {
        kind: 'linear-pattern',
        parent: { node: d1.nodes.length - 1, side: 'solid' },
        axis: axis2,
        spacing: s2,
        count: n2,
        ...(separate ? { result: 'separate' as const } : {}),
      });
    },
  };
}
