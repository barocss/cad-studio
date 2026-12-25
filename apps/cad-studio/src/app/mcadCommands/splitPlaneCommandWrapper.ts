import { oneBody, refOf, type Command, type Ctx, type Field, type Values } from '@barocss/cad-model/app';
import type { Axis, ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { evaluateConstructionPlaneNode, refusal } from '@barocss/cad-model/engine';
import { brepsForDoc } from '../../viewport/constructionPlaneGeometry';
import { classifyCardinalAxis, normalizeVec3, r2 } from './axisMathHelpers';
import { listAssociativeConstructionPlanes } from './mirrorPlaneCommandWrapper';

const CONSTRUCTION_PLANE_KINDS = new Set<ModelNode['kind']>([
  'offset-plane',
  'midplane',
  'plane-at-angle',
  'three-point-plane',
  'tangent-plane',
  'plane-along-path',
]);

export type SplitPlaneSpec =
  | { readonly kind: 'cardinal'; readonly axis: Axis; readonly at: number }
  | { readonly kind: 'oblique'; readonly normal: readonly [number, number, number]; readonly at: number };

type SplitNodeWithMade = Extract<ModelNode, { kind: 'split' }> & {
  made?: {
    command: string;
    values: Values;
    nodes?: number;
  };
};

/** Returns the referenced upstream Construction Plane node index if `node` is a plane-linked `split` node. */
export function getSplitLinkedPlaneRef(node: ModelNode | undefined): number | null {
  if (!node || node.kind !== 'split') return null;
  const made = (node as SplitNodeWithMade).made;
  if (!made || made.command !== 'split' || !made.values) return null;
  const raw = made.values.planeRef;
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) return raw;
  if (typeof raw === 'string' && raw.startsWith('planeRef:')) {
    const parsed = Number(raw.slice('planeRef:'.length));
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

/** Evaluates a construction plane node at `planeIdx` into a Split plane specification (`axis+at` or `normal+at`). */
export function resolveSplitPlaneSpecFromConstructionPlane(
  doc: StudioDoc,
  planeIdx: number,
): SplitPlaneSpec | null {
  if (!Number.isInteger(planeIdx) || planeIdx < 0 || planeIdx >= doc.nodes.length) return null;
  const planeNode = doc.nodes[planeIdx];
  if (!planeNode || planeNode.suppressed || !CONSTRUCTION_PLANE_KINDS.has(planeNode.kind)) return null;
  try {
    const evaluated = evaluateConstructionPlaneNode(doc, planeIdx, undefined, brepsForDoc(doc));
    if (!evaluated) return null;
    const origin = evaluated.plane.origin;
    const normal = normalizeVec3(evaluated.plane.normal);
    if (!normal) return null;
    const cardinal = classifyCardinalAxis(normal);
    if (cardinal) {
      const coordIdx = cardinal.axis === 'x' ? 0 : cardinal.axis === 'y' ? 1 : 2;
      return { kind: 'cardinal', axis: cardinal.axis, at: r2(origin[coordIdx]) };
    }
    const at = r2(normal[0] * origin[0] + normal[1] * origin[1] + normal[2] * origin[2]);
    return { kind: 'oblique', normal, at };
  } catch {
    return null;
  }
}

function applySplitPlaneSpec(
  node: Extract<ModelNode, { kind: 'split' }>,
  spec: SplitPlaneSpec,
  planeIdx: number,
): ModelNode {
  const prevMade = (node as SplitNodeWithMade).made;
  const nextMade = {
    command: 'split',
    values: {
      ...(prevMade?.values ?? {}),
      planeRef: planeIdx,
    },
  };
  if (spec.kind === 'cardinal') {
    const next: Record<string, unknown> = {
      ...node,
      axis: spec.axis,
      at: spec.at,
      made: nextMade,
    };
    delete next.normal;
    delete next.toolKind;
    delete next.toolSketch;
    delete next.toolSurface;
    return next as unknown as ModelNode;
  }
  const next: Record<string, unknown> = {
    ...node,
    axis: 'x',
    normal: [...spec.normal],
    at: spec.at,
    made: nextMade,
  };
  delete next.toolKind;
  delete next.toolSketch;
  delete next.toolSurface;
  return next as unknown as ModelNode;
}

/**
 * Synchronizes downstream `split` nodes that reference an upstream Construction Plane (`offset-plane`,
 * `midplane`, `plane-at-angle`, etc.) whenever that plane (or an upstream node feeding it) changes,
 * so both live preview and Apply parametrically update the split bodies and downstream features (#1682).
 */
export function syncSplitPlanesFromConstructionPlanes(
  doc: Pick<StudioDoc, 'format' | 'schema' | 'nextId' | 'units' | 'parameters'>,
  beforeNodes: readonly ModelNode[],
  afterNodes: readonly ModelNode[],
): ModelNode[] {
  const out = [...afterNodes];
  let changed = false;

  for (let splitIdx = 0; splitIdx < out.length; splitIdx++) {
    const node = out[splitIdx];
    if (!node || node.kind !== 'split' || node.suppressed) continue;
    const planeIdx = getSplitLinkedPlaneRef(node) ?? getSplitLinkedPlaneRef(beforeNodes[splitIdx]);
    if (planeIdx === null || planeIdx >= splitIdx) continue;

    // Check if the linked construction plane or anything before it changed.
    let upstreamChanged = beforeNodes.length !== afterNodes.length;
    if (!upstreamChanged) {
      for (let k = 0; k <= planeIdx; k++) {
        if (beforeNodes[k] !== out[k]) {
          upstreamChanged = true;
          break;
        }
      }
    }
    if (!upstreamChanged) continue;

    const prefixDoc: StudioDoc = {
      format: doc.format,
      schema: doc.schema,
      nextId: doc.nextId,
      units: doc.units,
      parameters: doc.parameters,
      nodes: out.slice(0, splitIdx),
    } as StudioDoc;
    const spec = resolveSplitPlaneSpecFromConstructionPlane(prefixDoc, planeIdx);
    if (!spec) continue;

    const sameCardinal =
      spec.kind === 'cardinal'
      && !node.normal
      && node.axis === spec.axis
      && Math.abs(Number(node.at) - spec.at) < 1e-6;
    const sameOblique =
      spec.kind === 'oblique'
      && Array.isArray(node.normal)
      && node.normal.length === 3
      && Math.abs(node.normal[0] - spec.normal[0]) < 1e-6
      && Math.abs(node.normal[1] - spec.normal[1]) < 1e-6
      && Math.abs(node.normal[2] - spec.normal[2]) < 1e-6
      && Math.abs(Number(node.at) - spec.at) < 1e-6;
    if (sameCardinal || sameOblique) continue;

    out[splitIdx] = applySplitPlaneSpec(node, spec, planeIdx);
    changed = true;
  }

  return changed ? out : [...afterNodes];
}

function splitOutputSide(raw: unknown): 'negative' | 'positive' | undefined {
  return raw === 'negative' || raw === 'positive' ? raw : undefined;
}

/**
 * Wraps `split` to allow selecting any document Construction Plane (`offset-plane`, `midplane`,
 * `plane-at-angle`, etc.) as an associative cutting plane (`planeRef:N`) so editing the upstream
 * plane's distance/angle parametrically updates the split bodies and downstream features (#1682).
 */
export function wrapSplitCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? base.fields(ctx, values) : [];
      const planes = listAssociativeConstructionPlanes(ctx.doc);
      if (planes.length === 0) return baseFields;
      return baseFields.map(field => {
        if (field.key === 'axis' && field.kind === 'choice' && field.options) {
          return {
            ...field,
            options: [
              ...field.options,
              ...planes.map(p => ({ value: p.value, label: p.label })),
            ],
          };
        }
        if (field.key === 'at' || field.key === 'nx' || field.key === 'ny' || field.key === 'nz') {
          const baseWhen = field.when;
          return {
            ...field,
            when: (v: Values) => {
              if (String(v.axis ?? '').startsWith('planeRef:')) return false;
              return baseWhen ? baseWhen(v) : true;
            },
          };
        }
        return field;
      });
    },
    derive(ctx: Ctx, values: Values, changed: readonly string[]): Values {
      if ((values.toolKind === undefined || values.toolKind === 'plane') && String(values.axis ?? '').startsWith('planeRef:')) {
        const planeIdx = Number(String(values.axis).slice('planeRef:'.length));
        const spec = resolveSplitPlaneSpecFromConstructionPlane(ctx.doc, planeIdx);
        return {
          ...values,
          planeFace: '',
          ...(spec ? { at: spec.at } : {}),
        };
      }
      return base.derive ? base.derive(ctx, values, changed) : values;
    },
    handles(ctx: Ctx, values: Values) {
      if ((values.toolKind === undefined || values.toolKind === 'plane') && String(values.axis ?? '').startsWith('planeRef:')) {
        return [];
      }
      return base.handles ? base.handles(ctx, values) : [];
    },
    steps(ctx: Ctx, values: Values) {
      if ((values.toolKind === undefined || values.toolKind === 'plane') && String(values.axis ?? '').startsWith('planeRef:')) {
        const planeIdx = Number(String(values.axis).slice('planeRef:'.length));
        const match = listAssociativeConstructionPlanes(ctx.doc).find(p => p.nodeIndex === planeIdx);
        const baseSteps = base.steps ? base.steps(ctx, values) : [];
        const outputSteps = baseSteps.filter(s => s.label === 'Output side');
        return [
          {
            label: 'Associative plane',
            text: match
              ? `Linked to ${match.label} — updates when the plane moves`
              : `Linked to Construction Plane #${planeIdx + 1}`,
            done: true,
          },
          ...outputSteps,
        ];
      }
      return base.steps ? base.steps(ctx, values) : [];
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const toolKind = values.toolKind === 'sketch' || values.toolKind === 'surface' ? values.toolKind : 'plane';
      const axisRaw = String(values.axis ?? 'x');
      if (toolKind === 'plane' && axisRaw.startsWith('planeRef:')) {
        const body = oneBody(ctx);
        if (!body || body.topology?.kind === 'sheet') {
          throw refusal('ONE_BODY', 'Select a solid or mesh body to split: use Trim for open surfaces.');
        }
        const planeIdx = Number(axisRaw.slice('planeRef:'.length));
        const spec = resolveSplitPlaneSpecFromConstructionPlane(ctx.doc, planeIdx);
        if (!spec) {
          throw refusal('BAD_REFERENCE', `Construction Plane #${planeIdx + 1} could not be resolved.`);
        }
        const side = splitOutputSide(values.outputSide);
        const splitNode: Record<string, unknown> = {
          kind: 'split',
          parent: refOf(body),
          ...(spec.kind === 'cardinal'
            ? { axis: spec.axis, at: spec.at }
            : { axis: 'x', normal: [...spec.normal], at: spec.at }),
          ...(side ? { outputSide: side } : {}),
          made: {
            command: 'split',
            values: {
              planeRef: planeIdx,
              ...(side ? { outputSide: side } : {}),
            },
          },
        };
        return {
          ...ctx.doc,
          nodes: [...ctx.doc.nodes, splitNode as unknown as ModelNode],
        };
      }
      return base.build!(ctx, values);
    },
  };
}
