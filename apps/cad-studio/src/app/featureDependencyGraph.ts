import { featureLabel, parentsOf, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { featureId } from '@barocss/cad-model/doc';
import { featureDependents } from '@barocss/cad-model/chat/features';

export type DependencyRelation =
  | 'sketch'
  | 'plane'
  | 'solid'
  | 'face/edge'
  | 'profile'
  | 'reference';

export interface FeatureDependencyEntry {
  readonly index: number;
  readonly featureId: string;
  readonly label: string;
  readonly kind: string;
  readonly direct: boolean;
  readonly suppressed: boolean;
  readonly relation: DependencyRelation;
}

export interface ImpactedMateEntry {
  readonly id: string;
  readonly kind: string;
}

export interface FeatureDependencyReport {
  readonly target: {
    readonly index: number;
    readonly featureId: string;
    readonly label: string;
    readonly kind: string;
    readonly suppressed: boolean;
  };
  readonly parents: readonly FeatureDependencyEntry[];
  readonly children: readonly FeatureDependencyEntry[];
  readonly impactedMates: readonly ImpactedMateEntry[];
  readonly impactedDrawingCount: number;
  readonly affectedNodeIndices: readonly number[];
}

function safeFeatureLabel(node: ModelNode, index: number, nodes: readonly ModelNode[]): string {
  try {
    return featureLabel(node, index, nodes);
  } catch {
    const named = (node as { name?: unknown }).name;
    return typeof named === 'string' && named.trim() ? named.trim() : node.kind;
  }
}

function classifyRelation(child: ModelNode | undefined, parent: ModelNode | undefined, parentIndex: number): DependencyRelation {
  if (!parent) return 'reference';
  if (parent.kind === 'sketch' || parent.kind === 'driven-sketch') {
    if (child && 'sketch' in child && child.sketch === parentIndex) return 'sketch';
    return 'profile';
  }
  const parentKind: string = parent.kind;
  if (
    parentKind.includes('plane') ||
    parentKind.includes('axis') ||
    parentKind.includes('point') ||
    parentKind.includes('csys') ||
    parentKind.includes('datum')
  ) {
    return 'plane';
  }
  if (
    child &&
    (child.kind === 'fillet' ||
      child.kind === 'chamfer' ||
      child.kind === 'shell' ||
      child.kind === 'draft' ||
      child.kind === 'hole' ||
      child.kind === 'offset-face')
  ) {
    return 'face/edge';
  }
  return 'solid';
}

function directParentIndicesOf(doc: StudioDoc, index: number): number[] {
  const node = doc.nodes[index];
  if (!node) return [];
  const seen = new Set<number>();
  for (const p of parentsOf(node)) {
    if (typeof p === 'number' && p >= 0 && p < doc.nodes.length && p !== index) {
      seen.add(p);
    }
  }
  // Catch explicit sketch references if not already yielded by parentsOf
  if ('sketch' in node && typeof node.sketch === 'number' && node.sketch >= 0 && node.sketch < doc.nodes.length && node.sketch !== index) {
    seen.add(node.sketch);
  }
  return [...seen].sort((a, b) => a - b);
}

function objectReferencesAnyNode(value: unknown, nodeIndices: ReadonlySet<number>, featureIds: ReadonlySet<string>): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return featureIds.has(value);
  if (typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some(item => objectReferencesAnyNode(item, nodeIndices, featureIds));
  }
  const rec = value as Record<string, unknown>;
  if (typeof rec.node === 'number' && nodeIndices.has(rec.node)) return true;
  if (typeof rec.featureId === 'string' && featureIds.has(rec.featureId)) return true;
  for (const v of Object.values(rec)) {
    if (objectReferencesAnyNode(v, nodeIndices, featureIds)) return true;
  }
  return false;
}

/**
 * Computes the complete upstream parent and downstream child dependency graph for a feature node,
 * including direct vs. transitive links and cross-workspace impacts on assembly mates and 2D drawings.
 */
export function analyzeFeatureDependencies(doc: StudioDoc, nodeIndex: number): FeatureDependencyReport | null {
  const targetNode = doc.nodes[nodeIndex];
  if (!targetNode) return null;

  // 1. Upstream parents (BFS from target)
  const directParents = new Set(directParentIndicesOf(doc, nodeIndex));
  const ancestorOrder: number[] = [];
  const visitedAncestors = new Set<number>();
  const queue: number[] = [...directParents];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visitedAncestors.has(current)) continue;
    visitedAncestors.add(current);
    ancestorOrder.push(current);
    for (const nextParent of directParentIndicesOf(doc, current)) {
      if (!visitedAncestors.has(nextParent)) queue.push(nextParent);
    }
  }
  ancestorOrder.sort((a, b) => a - b);

  const parents: FeatureDependencyEntry[] = ancestorOrder.map(idx => {
    const n = doc.nodes[idx];
    return {
      index: idx,
      featureId: featureId(doc.nodes, idx),
      label: safeFeatureLabel(n, idx, doc.nodes),
      kind: n.kind,
      direct: directParents.has(idx),
      suppressed: Boolean(n.suppressed),
      relation: classifyRelation(targetNode, n, idx),
    };
  });

  // 2. Downstream children (direct + transitive via cad-model featureDependents)
  const downstreamIndices = [...new Set(featureDependents(doc, nodeIndex))]
    .filter(idx => idx >= 0 && idx < doc.nodes.length && idx !== nodeIndex)
    .sort((a, b) => a - b);

  // Collapse internal helper nodes of a 3-node Mirror recipe (`translate(-at) -> mirror -> translate(+at, made: mirror)`)
  // in the user-facing children list while preserving all indices in `affectedNodeIndices` (#1361).
  const downstreamSet = new Set(downstreamIndices);
  const hiddenMirrorHelpers = new Set<number>();
  const mirrorOwnerLabelOverride = new Map<number, string>();
  for (const idx of downstreamIndices) {
    const post = doc.nodes[idx];
    const mid = doc.nodes[idx - 1];
    const pre = doc.nodes[idx - 2];
    if (
      post?.kind === 'translate'
      && post.made?.command === 'mirror'
      && post.made.nodes === 3
      && mid?.kind === 'mirror'
      && pre?.kind === 'translate'
    ) {
      if (downstreamSet.has(idx - 1)) hiddenMirrorHelpers.add(idx - 1);
      if (downstreamSet.has(idx - 2)) hiddenMirrorHelpers.add(idx - 2);
      mirrorOwnerLabelOverride.set(idx, safeFeatureLabel(mid, idx - 1, doc.nodes));
    }
  }

  const children: FeatureDependencyEntry[] = downstreamIndices
    .filter(idx => !hiddenMirrorHelpers.has(idx))
    .map(idx => {
      const n = doc.nodes[idx];
      const isDirect = directParentIndicesOf(doc, idx).includes(nodeIndex)
        || (mirrorOwnerLabelOverride.has(idx) && directParentIndicesOf(doc, idx - 2).includes(nodeIndex));
      return {
        index: idx,
        featureId: featureId(doc.nodes, idx),
        label: mirrorOwnerLabelOverride.get(idx) ?? safeFeatureLabel(n, idx, doc.nodes),
        kind: mirrorOwnerLabelOverride.has(idx) ? 'mirror' : n.kind,
        direct: isDirect,
        suppressed: Boolean(n.suppressed),
        relation: classifyRelation(n, targetNode, nodeIndex),
      };
    });

  // 3. Cross-workspace impact: assembly mates & drawing annotations
  const affectedIndices = new Set<number>([nodeIndex, ...downstreamIndices]);
  const affectedIds = new Set<string>([...affectedIndices].map(idx => featureId(doc.nodes, idx)));

  const impactedMates: ImpactedMateEntry[] = [];
  for (const mate of doc.mates ?? []) {
    if (objectReferencesAnyNode(mate, affectedIndices, affectedIds)) {
      const m = mate as { id?: string; kind?: string };
      impactedMates.push({
        id: typeof m.id === 'string' ? m.id : `mate-${impactedMates.length + 1}`,
        kind: typeof m.kind === 'string' ? m.kind : 'mate',
      });
    }
  }

  let impactedDrawingCount = 0;
  const drawingRec = doc.drawing as Record<string, unknown> | undefined;
  if (drawingRec) {
    const dimLists = [drawingRec.dimensions, drawingRec.annotations, drawingRec.frames, drawingRec.datumTargets];
    for (const list of dimLists) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (objectReferencesAnyNode(item, affectedIndices, affectedIds)) {
          impactedDrawingCount++;
        }
      }
    }
  }

  return {
    target: {
      index: nodeIndex,
      featureId: featureId(doc.nodes, nodeIndex),
      label: safeFeatureLabel(targetNode, nodeIndex, doc.nodes),
      kind: targetNode.kind,
      suppressed: Boolean(targetNode.suppressed),
    },
    parents,
    children,
    impactedMates,
    impactedDrawingCount,
    affectedNodeIndices: [nodeIndex, ...downstreamIndices],
  };
}
