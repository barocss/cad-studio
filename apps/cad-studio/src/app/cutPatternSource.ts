import { refOf, resolveFaceSourceFeature, selectedBodies, type Ctx } from '@barocss/cad-model/app';
import {
  featureId,
  featureLabel,
  isEarlierHoleFeaturePatternSource,
  isFeaturePatternTargetKind,
  rectangularFeaturePatternSourceProblem,
  type BodyRef,
  type ModelNode,
} from '@barocss/cad-model/doc';

export function isCutPattern(kind: string): boolean {
  return kind === 'linear-feature-pattern' || kind === 'rectangular-feature-pattern' || kind === 'circular-feature-pattern' || kind === 'fill-feature-pattern' || kind === 'curve-feature-pattern';
}

export function selectedCutPatternSource(ctx: Ctx): number | null {
  const indices = selectedBodies(ctx.selection);
  if (indices.length !== 1 || !ctx.bodies[indices[0]]) return null;
  const bodyIdx = indices[0];
  const ref = refOf(ctx.bodies[bodyIdx]);
  if (ref.side !== 'solid') return null;
  const leafKind = ctx.doc.nodes[ref.node]?.kind;
  if (leafKind && isFeaturePatternTargetKind(leafKind)) return ref.node;
  if (ctx.selection.faces.length === 1 && !ctx.selection.edges.length && !ctx.selection.bodies.length) {
    const resolved = resolveFaceSourceFeature(ctx.selection.faces[0], ctx.bodies, ctx.doc);
    if (resolved && isEarlierHoleFeaturePatternSource({ node: resolved.nodeIndex, side: 'solid' }, ref, ctx.doc.nodes)) {
      return resolved.nodeIndex;
    }
  }
  return null;
}

/** Preserve the explicit earlier source while the selected body stays the current target. */
export function earlierRectangularCutSource(ctx: Ctx, command: string, index: number): BodyRef | undefined {
  if (!isCutPattern(command)) return;
  const indices = selectedBodies(ctx.selection);
  if (indices.length !== 1 || !ctx.bodies[indices[0]]) return;
  const ref = refOf(ctx.bodies[indices[0]]);
  if (ref.side !== 'solid') return;
  const parent: BodyRef = { node: ref.node, side: 'solid' }, source: BodyRef = { node: index, side: 'solid' };
  if (parent.node === source.node) return;
  if (ctx.doc.nodes[parent.node]?.kind === 'difference' && !rectangularFeaturePatternSourceProblem(source, parent, ctx.doc.nodes)) {
    return source;
  }
  if ((command === 'linear-feature-pattern' || command === 'rectangular-feature-pattern' || command === 'circular-feature-pattern')
    && isEarlierHoleFeaturePatternSource(source, parent, ctx.doc.nodes)) {
    return source;
  }
}

export function savedCutPatternSource(node: ModelNode, nodes: readonly ModelNode[]): string | null {
  switch (node.kind) {
    case 'linear-feature-pattern':
    case 'rectangular-feature-pattern':
    case 'circular-feature-pattern':
    case 'fill-feature-pattern':
    case 'curve-feature-pattern':
      return cutPatternSourceLabel(nodes, (node.source ?? node.parent).node);
    default:
      return null;
  }
}

export function cutPatternSourceLabel(nodes: readonly ModelNode[], index: number | null): string | null {
  if (index === null) return null;
  const target = nodes[index];
  if (!target || !isFeaturePatternTargetKind(target.kind)) return null;
  if (target.kind === 'difference') {
    const ordinal = nodes.slice(0, index + 1).filter(node => node.kind === 'difference').length;
    return `Subtract ${ordinal} (${featureId(nodes, index)})`;
  }
  return `${featureLabel(target, index, nodes)} (${featureId(nodes, index)})`;
}
