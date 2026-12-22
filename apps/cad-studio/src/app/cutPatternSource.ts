import { refOf, resolveFaceSourceFeature, selectedBodies, type Ctx } from '@barocss/cad-model/app';
import {
  featureId,
  featureLabel,
  isFeaturePatternTargetKind,
  leafBodies,
  nodeIndexOf,
  rectangularFeaturePatternSourceProblem,
  type BodyRef,
  type ModelNode,
} from '@barocss/cad-model/doc';

const PLACING_KINDS = new Set<ModelNode['kind']>([
  'translate',
  'rotate',
  'scale',
  'mirror',
  'linear-pattern',
  'linear-span-pattern',
  'circular-pattern',
  'curve-body-pattern',
]);

export function isCutPattern(kind: string): boolean {
  return (
    kind === 'linear-feature-pattern'
    || kind === 'rectangular-feature-pattern'
    || kind === 'circular-feature-pattern'
    || kind === 'fill-feature-pattern'
    || kind === 'curve-feature-pattern'
  );
}

export function isStudioPatternTargetKind(kind: string | undefined): boolean {
  return Boolean(kind && (isFeaturePatternTargetKind(kind) || kind === 'profile-relief'));
}

export function isRaisedBossPatternNode(node: ModelNode | undefined): boolean {
  if (!node || node.suppressed || node.held !== undefined) return false;
  switch (node.kind) {
    case 'union':
    case 'mounting-boss':
    case 'rib':
    case 'snap-fit':
    case 'web':
    case 'plastic-rest':
      return true;
    case 'profile-relief':
      return node.mode === 'emboss';
    case 'rectangular-relief': {
      const rec = node as unknown as Record<string, unknown>;
      return rec.mode !== 'engrave' && rec.cut !== true;
    }
    default:
      return false;
  }
}

function nextUnplacedSolidParent(cur: ModelNode | undefined): BodyRef | undefined {
  if (!cur || cur.suppressed || cur.held !== undefined || PLACING_KINDS.has(cur.kind)) return undefined;
  if (cur.kind === 'union') {
    return cur.left && cur.left.side === 'solid' ? cur.left : undefined;
  }
  if ('parent' in cur && cur.parent && typeof cur.parent === 'object' && 'node' in cur.parent && cur.parent.side === 'solid') {
    return cur.parent;
  }
  return undefined;
}

function reachesUnplacedSolidAncestor(startIdx: number, ancestorIdx: number, nodes: readonly ModelNode[]): boolean {
  const visited = new Set<number>();
  let idx = startIdx;
  while (idx >= ancestorIdx) {
    if (idx === ancestorIdx) return true;
    if (visited.has(idx)) return false;
    visited.add(idx);
    const parentRef = nextUnplacedSolidParent(nodes[idx]);
    if (!parentRef || parentRef.node < 0 || parentRef.node >= idx) return false;
    idx = parentRef.node;
  }
  return false;
}

/** True when `source` is an earlier unsuppressed hole or raised-boss feature on `parent`'s unplaced solid lineage (including across `union.left`). */
export function isEarlierHoleOrBossPatternSource(source: BodyRef, parent: BodyRef, nodes: readonly ModelNode[]): boolean {
  if (source.side !== 'solid' || parent.side !== 'solid') return false;
  if (!Number.isSafeInteger(source.node) || source.node < 0 || source.node >= parent.node) return false;
  const parentNode = nodes[parent.node];
  if (!parentNode || parentNode.suppressed || parentNode.held !== undefined) return false;
  if (!leafBodies(nodes).some(r => r.node === parent.node && r.side === 'solid')) return false;
  const srcNode = nodes[source.node];
  if (!srcNode || srcNode.suppressed || srcNode.held !== undefined) return false;
  const isHole = srcNode.kind === 'hole' || srcNode.kind === 'blind-drill-hole';
  const isBoss = isRaisedBossPatternNode(srcNode);
  if (!isHole && !isBoss) return false;
  if (srcNode.kind === 'union') {
    if (srcNode.left.side !== 'solid' || srcNode.right.side !== 'solid') return false;
    const base = nodes[srcNode.left.node];
    const tool = nodes[srcNode.right.node];
    if (!base || base.suppressed || base.held !== undefined || !tool || tool.suppressed || tool.held !== undefined) return false;
  }
  return reachesUnplacedSolidAncestor(parent.node, source.node, nodes);
}

/**
 * Map a picked face/edge owner node or History feature index (such as a boss tool `extrude` feeding `union.right`)
 * to its consuming raised-boss `union` index along `parent`'s unplaced solid lineage.
 */
export function resolveBossSourceNodeIndex(candidateIndex: number, parent: BodyRef, nodes: readonly ModelNode[]): number | null {
  if (!Number.isSafeInteger(candidateIndex) || candidateIndex < 0 || candidateIndex > parent.node) return null;
  if (candidateIndex < parent.node && isEarlierHoleOrBossPatternSource({ node: candidateIndex, side: 'solid' }, parent, nodes)) {
    return candidateIndex;
  }
  const visited = new Set<number>();
  let idx = parent.node;
  while (idx >= 0 && !visited.has(idx)) {
    visited.add(idx);
    const cur = nodes[idx];
    if (!cur || cur.suppressed || cur.held !== undefined || PLACING_KINDS.has(cur.kind)) break;
    if (cur.kind === 'union' && cur.right.side === 'solid') {
      const toolNode = nodes[cur.right.node];
      if (toolNode && !toolNode.suppressed && toolNode.held === undefined && reachesUnplacedSolidAncestor(cur.right.node, candidateIndex, nodes)) {
        return idx;
      }
    }
    const parentRef = nextUnplacedSolidParent(cur);
    if (!parentRef || parentRef.node < 0 || parentRef.node >= idx) break;
    idx = parentRef.node;
  }
  return null;
}

/** Resolve an earlier hole or raised-boss `BodyRef` from a single picked 3D face or edge on the active body. */
export function resolvePickedEarlierFeaturePatternSource(ctx: Ctx, parent: BodyRef): BodyRef | undefined {
  const sel = ctx.selection;
  let owner = -1;
  if (sel.faces.length === 1 && !sel.edges.length && !sel.bodies.length) {
    const resolved = resolveFaceSourceFeature(sel.faces[0], ctx.bodies, ctx.doc);
    if (resolved) owner = resolved.nodeIndex;
  } else if (sel.edges.length === 1 && !sel.faces.length && !sel.bodies.length) {
    const edge = ctx.bodies[sel.edges[0].body]?.mesh.edges[sel.edges[0].edge];
    const owners = (edge ? edge.names.flatMap(n => n.split('|')) : []).flatMap(n => {
      const m = /^(n\d+)\./.exec(n);
      const idx = m ? nodeIndexOf(ctx.doc.nodes, m[1]) : -1;
      return idx >= 0 ? [idx] : [];
    });
    if (owners.length) owner = Math.max(...owners);
  }
  if (owner < 0) return undefined;
  const mapped = resolveBossSourceNodeIndex(owner, parent, ctx.doc.nodes);
  const candidateIdx = mapped ?? owner;
  if (candidateIdx >= parent.node) return undefined;
  const candidate: BodyRef = { node: candidateIdx, side: 'solid' };
  return isEarlierHoleOrBossPatternSource(candidate, parent, ctx.doc.nodes) ? candidate : undefined;
}

export function selectedCutPatternSource(ctx: Ctx): number | null {
  const indices = selectedBodies(ctx.selection);
  if (indices.length !== 1 || !ctx.bodies[indices[0]]) return null;
  const bodyIdx = indices[0];
  const ref = refOf(ctx.bodies[bodyIdx]);
  if (ref.side !== 'solid') return null;
  const pickedEarlier = resolvePickedEarlierFeaturePatternSource(ctx, ref);
  if (pickedEarlier) return pickedEarlier.node;
  const leafKind = ctx.doc.nodes[ref.node]?.kind;
  if (isStudioPatternTargetKind(leafKind)) return ref.node;
  return null;
}

/** Preserve the explicit earlier source while the selected body stays the current target. */
export function earlierRectangularCutSource(ctx: Ctx, command: string, index: number): BodyRef | undefined {
  if (!isCutPattern(command)) return;
  const indices = selectedBodies(ctx.selection);
  if (indices.length !== 1 || !ctx.bodies[indices[0]]) return;
  const ref = refOf(ctx.bodies[indices[0]]);
  if (ref.side !== 'solid') return;
  const parent: BodyRef = { node: ref.node, side: 'solid' };
  const mapped = resolveBossSourceNodeIndex(index, parent, ctx.doc.nodes);
  const resolvedIndex = mapped ?? index;
  if (parent.node === resolvedIndex) return;
  const source: BodyRef = { node: resolvedIndex, side: 'solid' };
  if (ctx.doc.nodes[parent.node]?.kind === 'difference' && !rectangularFeaturePatternSourceProblem(source, parent, ctx.doc.nodes)) {
    return source;
  }
  if (
    (command === 'linear-feature-pattern' || command === 'rectangular-feature-pattern' || command === 'circular-feature-pattern')
    && isEarlierHoleOrBossPatternSource(source, parent, ctx.doc.nodes)
  ) {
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
  if (!target || !isStudioPatternTargetKind(target.kind)) return null;
  if (target.kind === 'difference') {
    const ordinal = nodes.slice(0, index + 1).filter(node => node.kind === 'difference').length;
    return `Subtract ${ordinal} (${featureId(nodes, index)})`;
  }
  return `${featureLabel(target, index, nodes)} (${featureId(nodes, index)})`;
}
