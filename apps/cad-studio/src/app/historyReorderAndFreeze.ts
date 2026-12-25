import { featureLabel, parentsOf, prefixDoc, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { partBreps } from '@barocss/cad-model/engine';
import { moveFeature } from '@barocss/cad-model/chat/features';

/**
 * Node kinds that modify a single solid body in place and can safely be tested for
 * commutative reordering against an adjacent single-body modifier when their TNP face/edge
 * references do not reference geometry created by the earlier modifier (#1574).
 */
const COMMUTATIVE_SINGLE_BODY_MODIFIERS = new Set<string>([
  'fillet',
  'chamfer',
  'hole',
  'blind-drill-hole',
  'draft',
  'shell',
  'offset-face',
  'face-dome',
  'face-thread',
  'rib',
  'mounting-boss',
  'snap-fit',
  'vent',
  'full-round',
  'face-fillet',
  'crush-rib',
  'knurl',
  'text-relief',
  'profile-relief',
  'rectangular-relief',
  'linear-feature-pattern',
  'circular-feature-pattern',
  'rectangular-feature-pattern',
  'curve-feature-pattern',
  'fill-feature-pattern',
]);

function collectStringValues(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStringValues(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStringValues(v, out);
    }
  }
}

function nodeReferencesFeatureOutput(node: ModelNode, targetIdx: number, targetNode: ModelNode): boolean {
  const strings: string[] = [];
  collectStringValues(node, strings);
  const autoPrefix = `n${targetIdx}.`;
  const idPrefix = targetNode.id ? `${targetNode.id}.` : null;
  for (const s of strings) {
    if (s.includes(autoPrefix)) return true;
    if (idPrefix && s.includes(idPrefix)) return true;
  }
  return false;
}

function remapNodeParentRef(node: ModelNode, fromIdx: number, toIdx: number): ModelNode {
  const parent = 'parent' in node && node.parent && typeof node.parent === 'object' && 'node' in node.parent
    ? (node.parent as { node: number; side: string })
    : null;
  if (!parent || parent.node !== fromIdx) return node;
  return {
    ...node,
    parent: { ...parent, node: toIdx },
  } as ModelNode;
}

function trySingleBodyCommutativeSwap(
  doc: StudioDoc,
  index: number,
  dir: -1 | 1,
): { doc: StudioDoc } | null {
  const earlyIdx = dir < 0 ? index - 1 : index;
  const lateIdx = dir < 0 ? index : index + 1;
  if (earlyIdx < 0 || lateIdx >= doc.nodes.length) return null;

  const earlyNode = doc.nodes[earlyIdx];
  const lateNode = doc.nodes[lateIdx];
  if (!earlyNode || !lateNode) return null;
  if (!COMMUTATIVE_SINGLE_BODY_MODIFIERS.has(earlyNode.kind) || !COMMUTATIVE_SINGLE_BODY_MODIFIERS.has(lateNode.kind)) {
    return null;
  }

  const earlyParent = 'parent' in earlyNode && earlyNode.parent && typeof earlyNode.parent === 'object' && 'node' in earlyNode.parent
    ? (earlyNode.parent as { node: number; side: string })
    : null;
  const lateParent = 'parent' in lateNode && lateNode.parent && typeof lateNode.parent === 'object' && 'node' in lateNode.parent
    ? (lateNode.parent as { node: number; side: string })
    : null;
  if (!earlyParent || !lateParent) return null;
  // Both must sit sequentially on the same single-body linear chain.
  if (lateParent.node !== earlyIdx) return null;
  // Ensure `lateNode` has no other direct parent inside `earlyIdx` (e.g., sketch created at earlyIdx).
  const lateDirectParents = parentsOf(lateNode).filter(p => p !== lateParent.node);
  if (lateDirectParents.includes(earlyIdx)) return null;
  // Reject if `lateNode` explicitly references a face/edge created by `earlyNode` (TNP origin check).
  if (nodeReferencesFeatureOutput(lateNode, earlyIdx, earlyNode)) return null;

  const swappedLate = {
    ...lateNode,
    parent: { ...earlyParent },
  } as ModelNode;
  const swappedEarly = {
    ...earlyNode,
    parent: { node: earlyIdx, side: lateParent.side },
  } as ModelNode;

  const nextNodes = doc.nodes.slice();
  nextNodes[earlyIdx] = swappedLate;
  nextNodes[lateIdx] = swappedEarly;

  // Any downstream node pointing directly to `earlyIdx` (rare) should follow `swappedEarly` at `lateIdx`.
  // Downstream nodes pointing to `lateIdx` remain valid because `lateIdx` is still the chain tip.
  for (let k = lateIdx + 1; k < nextNodes.length; k++) {
    nextNodes[k] = remapNodeParentRef(nextNodes[k]!, earlyIdx, lateIdx);
  }

  return { doc: prefixDoc({ ...doc, nodes: nextNodes }, nextNodes.length) };
}

/**
 * Reorders a history feature step earlier or later, falling back to a TNP-aware single-body
 * commutative swap when SDK `moveFeature` blocks solely due to linear parent-body chaining (#1574).
 */
export function reorderFeatureSmart(
  doc: StudioDoc,
  index: number,
  dir: -1 | 1,
): { doc: StudioDoc } | { error: string } {
  const direct = moveFeature(doc, index, dir);
  if ('doc' in direct) return direct;
  if (
    direct.error === 'It is built on the step before it: it cannot come first.'
    || direct.error === 'The next step is built on it: it cannot come first.'
  ) {
    const swapped = trySingleBodyCommutativeSwap(doc, index, dir);
    if (swapped) return swapped;
  }
  return direct;
}

/** Returns true when moving feature `index` in `dir` is structurally permitted. */
export function canReorderFeatureSmart(doc: StudioDoc, index: number, dir: -1 | 1): boolean {
  return 'doc' in reorderFeatureSmart(doc, index, dir);
}

// ---------------------------------------------------------------------------
// Reversible Partial History Freeze / Unfreeze (#1574)
// ---------------------------------------------------------------------------

export const FROZEN_HISTORY_ID_PREFIX = 'freeze_';

interface FrozenHistoryCheckpoint {
  readonly frozenNodes: readonly ModelNode[];
  readonly origEndIndex: number;
}

const frozenHistoryCheckpoints = new Map<string, FrozenHistoryCheckpoint>();
let freezeIdCounter = 0;

export function isFrozenHistoryBaseNode(node: ModelNode | undefined): boolean {
  return Boolean(
    node
    && node.kind === 'base-feature'
    && typeof node.id === 'string'
    && node.id.startsWith(FROZEN_HISTORY_ID_PREFIX),
  );
}

export function canUnfreezeHistoryNode(doc: StudioDoc, nodeIndex: number): boolean {
  const node = doc.nodes[nodeIndex];
  if (!isFrozenHistoryBaseNode(node) || !node?.id) return false;
  return frozenHistoryCheckpoints.has(node.id);
}

function remapIndicesInNode(node: ModelNode, remap: (oldIdx: number) => number): ModelNode {
  const clone = structuredClone(node) as Record<string, unknown>;
  const visit = (obj: unknown): void => {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      for (const item of obj) visit(item);
      return;
    }
    const rec = obj as Record<string, unknown>;
    if (typeof rec.node === 'number' && typeof rec.side === 'string') {
      rec.node = remap(rec.node);
    }
    if (typeof rec.sketch === 'number') {
      rec.sketch = remap(rec.sketch);
    }
    if (typeof rec.frame === 'number') {
      rec.frame = remap(rec.frame);
    }
    for (const [k, v] of Object.entries(rec)) {
      if (k === 'brep') continue;
      if (v && typeof v === 'object') visit(v);
    }
  };
  visit(clone);
  return clone as unknown as ModelNode;
}

/**
 * Freezes history from node `0..freezeAtIndex` into a single lossless `base-feature` checkpoint
 * while keeping all downstream features `freezeAtIndex+1..end` live and editable, and records
 * a reversible checkpoint so the user can Unfreeze (`동결 해제`) at any time (#1574).
 */
export function freezeHistoryAtNode(
  doc: StudioDoc,
  freezeAtIndex: number,
): { readonly doc: StudioDoc; readonly frozenCount: number; readonly checkpointId: string } | { readonly error: string } {
  if (!Number.isInteger(freezeAtIndex) || freezeAtIndex < 0 || freezeAtIndex >= doc.nodes.length) {
    return { error: 'Invalid feature index for history freeze.' };
  }
  const targetNode = doc.nodes[freezeAtIndex];
  if (!targetNode || targetNode.kind === 'base-feature') {
    return { error: 'This step is already a base feature.' };
  }

  const prefix = prefixDoc(doc, freezeAtIndex + 1);
  const breps = partBreps(prefix);
  if (!Array.isArray(breps) || breps.length === 0) {
    return { error: 'Could not evaluate a B-Rep checkpoint at this feature.' };
  }
  // Pick the B-Rep produced by `freezeAtIndex` (or the last surviving body at that checkpoint).
  const targetBrepEntry = breps.find(b => b.key === `b${freezeAtIndex}` || b.key.startsWith(`b${freezeAtIndex}_`))
    ?? breps[breps.length - 1];
  if (!targetBrepEntry?.brep) {
    return { error: 'No solid or sheet B-Rep available at this feature.' };
  }

  // Ensure downstream nodes do not reference any intermediate frozen node other than `freezeAtIndex`.
  const downstream = doc.nodes.slice(freezeAtIndex + 1);
  for (const dn of downstream) {
    const pRefs = parentsOf(dn);
    if (pRefs.some(p => p >= 0 && p < freezeAtIndex)) {
      return { error: 'A later feature directly references an earlier sketch or body inside the frozen range.' };
    }
  }

  const checkpointId = `${FROZEN_HISTORY_ID_PREFIX}${++freezeIdCounter}_${Date.now()}`;
  const label = featureLabel(targetNode, freezeAtIndex, doc.nodes);
  const frozenBaseNode: ModelNode = {
    id: checkpointId,
    kind: 'base-feature',
    name: `Frozen (${label})`,
    brep: targetBrepEntry.brep,
  };

  const remappedDownstream = downstream.map(dn =>
    remapIndicesInNode(dn, oldIdx => (oldIdx === freezeAtIndex ? 0 : oldIdx - freezeAtIndex)),
  );
  const nextNodes: ModelNode[] = [frozenBaseNode, ...remappedDownstream];

  frozenHistoryCheckpoints.set(checkpointId, {
    frozenNodes: structuredClone(doc.nodes.slice(0, freezeAtIndex + 1)),
    origEndIndex: freezeAtIndex,
  });

  return {
    doc: { ...doc, nodes: nextNodes },
    frozenCount: freezeAtIndex + 1,
    checkpointId,
  };
}

/**
 * Restores a previously frozen `base-feature` checkpoint back to its original parametric nodes
 * while preserving any downstream features (and edits made to them while frozen) (#1574).
 */
export function unfreezeHistoryNode(
  doc: StudioDoc,
  baseIndex: number,
): { readonly doc: StudioDoc; readonly restoredCount: number } | { readonly error: string } {
  const baseNode = doc.nodes[baseIndex];
  if (!isFrozenHistoryBaseNode(baseNode) || !baseNode?.id) {
    return { error: 'Selected feature is not a frozen history checkpoint.' };
  }
  const checkpoint = frozenHistoryCheckpoints.get(baseNode.id);
  if (!checkpoint) {
    return { error: 'Original parametric history is no longer available for this frozen node.' };
  }

  const shift = checkpoint.origEndIndex - baseIndex;
  const before = doc.nodes.slice(0, baseIndex);
  const after = doc.nodes.slice(baseIndex + 1).map(dn =>
    remapIndicesInNode(dn, oldIdx => (oldIdx === baseIndex ? checkpoint.origEndIndex : oldIdx > baseIndex ? oldIdx + shift : oldIdx)),
  );

  const nextNodes: ModelNode[] = [
    ...before,
    ...structuredClone(checkpoint.frozenNodes),
    ...after,
  ];
  return {
    doc: { ...doc, nodes: nextNodes },
    restoredCount: checkpoint.frozenNodes.length,
  };
}
