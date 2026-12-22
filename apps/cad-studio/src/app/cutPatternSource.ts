import { refOf, resolveFaceSourceFeature, selectedBodies, type Ctx } from '@barocss/cad-model/app';
import {
  featureId,
  featureLabel,
  isEarlierFeaturePatternSource,
  isFeaturePatternTargetKind,
  rectangularFeaturePatternSourceProblem,
  resolveFeaturePatternSourceFromNames,
  resolvePickedFeaturePatternSource,
  type BodyRef,
  type ModelNode,
} from '@barocss/cad-model/doc';

export function isCutPattern(kind: string): boolean {
  return kind === 'linear-feature-pattern' || kind === 'rectangular-feature-pattern' || kind === 'circular-feature-pattern' || kind === 'fill-feature-pattern' || kind === 'curve-feature-pattern';
}

function resolvePickedFeatureSourceIndex(ctx: Ctx, ref: BodyRef): number | null {
  const { faces, edges, bodies } = ctx.selection;
  if (bodies.length) return null;
  if (faces.length === 1 && !edges.length) {
    const face = ctx.bodies[faces[0].body]?.mesh.faces[faces[0].face];
    if (face?.name) {
      const byName = resolveFeaturePatternSourceFromNames(face.name.split('+'), ref, ctx.doc.nodes);
      if (byName) return byName.node;
    }
    const resolved = resolveFaceSourceFeature(faces[0], ctx.bodies, ctx.doc);
    if (resolved) {
      const byOwner = resolvePickedFeaturePatternSource(resolved.nodeIndex, ref, ctx.doc.nodes);
      if (byOwner) return byOwner.node;
    }
    return null;
  }
  if (edges.length === 1 && !faces.length) {
    const edge = ctx.bodies[edges[0].body]?.mesh.edges[edges[0].edge];
    if (edge?.names?.length) {
      const byName = resolveFeaturePatternSourceFromNames(edge.names.flatMap(n => n.split('|')), ref, ctx.doc.nodes);
      if (byName) return byName.node;
    }
  }
  return null;
}

export function selectedCutPatternSource(ctx: Ctx): number | null {
  const indices = selectedBodies(ctx.selection);
  if (indices.length !== 1 || !ctx.bodies[indices[0]]) return null;
  const bodyIdx = indices[0];
  const ref = refOf(ctx.bodies[bodyIdx]);
  if (ref.side !== 'solid') return null;
  const picked = resolvePickedFeatureSourceIndex(ctx, ref);
  if (picked !== null) return picked;
  const leafKind = ctx.doc.nodes[ref.node]?.kind;
  if (leafKind && isFeaturePatternTargetKind(leafKind)) return ref.node;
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
  if (command === 'linear-feature-pattern' || command === 'rectangular-feature-pattern' || command === 'circular-feature-pattern') {
    if (isEarlierFeaturePatternSource(source, parent, ctx.doc.nodes)) {
      return source;
    }
    return resolvePickedFeaturePatternSource(index, parent, ctx.doc.nodes);
  }
}

export function savedCutPatternSourceIndex(node: ModelNode): number | null {
  switch (node.kind) {
    case 'linear-feature-pattern':
    case 'rectangular-feature-pattern':
    case 'circular-feature-pattern':
    case 'fill-feature-pattern':
    case 'curve-feature-pattern':
      return (node.source ?? node.parent).node;
    default:
      return null;
  }
}

export function savedCutPatternSource(node: ModelNode, nodes: readonly ModelNode[]): string | null {
  return cutPatternSourceLabel(nodes, savedCutPatternSourceIndex(node));
}

export function featurePatternSourceFieldKey(
  nodes: readonly ModelNode[],
  index: number | null,
  surface: 'hud' | 'nodeEditor',
): 'hud.cutSource' | 'hud.featureSource' | 'nodeEditor.cutSource' | 'nodeEditor.featureSource' {
  const isCut = index !== null && nodes[index]?.kind === 'difference';
  if (surface === 'hud') return isCut ? 'hud.cutSource' : 'hud.featureSource';
  return isCut ? 'nodeEditor.cutSource' : 'nodeEditor.featureSource';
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
