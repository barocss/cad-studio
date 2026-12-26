import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { featureLabel, isSketchNode, parentsOf, prefixDoc, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { featureId, nodeIndexOf } from '@barocss/cad-model/doc';
import { partBreps, type BodyResult } from '@barocss/cad-model/engine';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { applyRemoveHistory, findBodyForFeatureNode } from '@barocss/cad-model/app';
import { refOf, type Selection } from '@barocss/cad-model/app';
import { featureOfPick } from '@barocss/cad-model/app';
import { bodyNodes, deleteFeature, deleteFeatures, featureDependents } from '@barocss/cad-model/chat/features';
import { reorderFeatureSmart } from '../app/historyReorderAndFreeze';
import { failedFeatureText } from '../app/failedFeature';
import { resolveLinearPatternGroupIndices } from '../app/mcadAxisUnconstrainedCommands';
import { emptySel } from '../app/studioConstants';
import { findLockedSelectedBodies } from '../app/multiBodyActions';
import { buildHistoryChipSummary } from '../ui/historyChipSummary';
import type { EngineClient } from '../engine/client';
let activeFeatureStepNode: number | null = null;

export function localizeHistoryReorderError(error: string, locale: StudioLocale = loadStudioLocale()): string {
  const trimmed = error.trim();
  if (trimmed === 'It is the first step already.') return studioT(locale, 'history.reorder.alreadyFirst');
  if (trimmed === 'It is the last step already.') return studioT(locale, 'history.reorder.alreadyLast');
  if (trimmed === 'It is built on the step before it: it cannot come first.') {
    return studioT(locale, 'history.reorder.builtOnPrev');
  }
  if (trimmed === 'The next step is built on it: it cannot come first.') {
    return studioT(locale, 'history.reorder.nextBuiltOnIt');
  }
  if (trimmed.startsWith('Rounded inset:')) {
    return studioT(locale, 'history.reorder.roundedInsetPinned');
  }
  return error;
}

/** Keeps the active Model Tree / History step index synchronized for keyboard Delete (#721). */
export function syncActiveFeatureStepNode(index: number | null): void {
  activeFeatureStepNode = index;
}

/** Walk primary solid lineage (`parent`, `left`, `target`) to find the base root body node of a union/modify chain (#1729). */
function findPrimaryRootNodeIndex(nodes: readonly StudioDoc['nodes'][number][], startIndex: number): number {
  let cur = startIndex;
  const seen = new Set<number>();
  while (cur >= 0 && cur < nodes.length && !seen.has(cur)) {
    seen.add(cur);
    const node = nodes[cur];
    if (!node) break;
    if ((node.kind === 'union' || node.kind === 'intersect') && typeof node.left?.node === 'number') {
      cur = node.left.node;
      continue;
    }
    if (node.kind === 'difference' && typeof node.parent?.node === 'number') {
      cur = node.parent.node;
      continue;
    }
    if ('parent' in node && node.parent && typeof node.parent === 'object' && 'node' in node.parent && typeof (node.parent as { node?: unknown }).node === 'number') {
      cur = (node.parent as { node: number }).node;
      continue;
    }
    break;
  }
  return cur;
}

/**
 * When Remove History collapses a body:
 * - If upstream chain included `defeature` or `delete-face`, replace the stale primitive label on the
 *   new `base-feature` node with the body's current bounding dimensions unless custom-named (#1415).
 * - Otherwise, preserve the primary/root body display name (e.g. `Box 80×60×30`) instead of a smaller
 *   boolean tool name like `Cylinder Ø20×12` (#1729).
 */
export function sanitizeRemovedHistoryBaseFeatureName(
  prevDoc: StudioDoc,
  nextDoc: StudioDoc,
  targetBody: BodyResult | undefined,
): StudioDoc {
  if (!targetBody?.mesh?.bounds) return nextDoc;
  const prevNodes = new Set(prevDoc.nodes);
  const baseIdx = nextDoc.nodes.findIndex(n => n.kind === 'base-feature' && !prevNodes.has(n));
  if (baseIdx < 0) return nextDoc;
  const baseNode = nextDoc.nodes[baseIdx];
  if (!baseNode || baseNode.kind !== 'base-feature') return nextDoc;

  const customName = prevDoc.bodies?.[targetBody.key]?.name?.trim();
  if (customName) {
    if (baseNode.name === customName) return nextDoc;
    const nextNodes = nextDoc.nodes.slice();
    nextNodes[baseIdx] = { ...baseNode, name: customName };
    return { ...nextDoc, nodes: nextNodes };
  }

  const nextNodeSet = new Set(nextDoc.nodes);
  const removedNodes = prevDoc.nodes.filter(n => !nextNodeSet.has(n));
  const hadFeatureRemoval = removedNodes.some(n => n.kind === 'defeature' || n.kind === 'delete-face');
  if (!hadFeatureRemoval) {
    const startIdx = targetBody.ref?.node ?? -1;
    if (startIdx >= 0 && startIdx < prevDoc.nodes.length) {
      const rootIdx = findPrimaryRootNodeIndex(prevDoc.nodes, startIdx);
      const rootNode = prevDoc.nodes[rootIdx];
      if (rootNode) {
        const rootLabel = featureLabel(rootNode, rootIdx, prevDoc.nodes).trim();
        if (rootLabel && rootLabel !== baseNode.name) {
          const nextNodes = nextDoc.nodes.slice();
          nextNodes[baseIdx] = { ...baseNode, name: rootLabel };
          return { ...nextDoc, nodes: nextNodes };
        }
      }
    }
    return nextDoc;
  }

  const { min, max } = targetBody.mesh.bounds;
  const dx = Math.abs(max[0] - min[0]);
  const dy = Math.abs(max[1] - min[1]);
  const dz = Math.abs(max[2] - min[2]);
  if (![dx, dy, dz].every(v => Number.isFinite(v) && v > 1e-4)) return nextDoc;
  const fmt = (v: number) => String(+(Math.round(v * 10) / 10));
  const dimLabel = `${fmt(dx)}×${fmt(dy)}×${fmt(dz)} mm`;

  const nextNodes = nextDoc.nodes.slice();
  nextNodes[baseIdx] = { ...baseNode, name: dimLabel };
  return { ...nextDoc, nodes: nextNodes };
}

export type DeleteSelectionTarget =
  | { readonly kind: 'node'; readonly index: number }
  | { readonly kind: 'bodies'; readonly indices: readonly number[] }
  | { readonly kind: 'sketches'; readonly indices: readonly number[] }
  | { readonly kind: 'skeletons'; readonly indices: readonly number[] }
  | { readonly kind: 'pick' }
  | null;

/**
 * Resolves what `Delete` / `Backspace` should remove in modeling mode (#721).
 * When a feature step is selected in the Model Tree / History (`editNode !== null`) and no
 * sub-entity (face, edge, sketch, or 3D skeleton) overrides it, route through `deleteNode(editNode)`
 * so the dependent-deletion confirmation dialog (`DeleteDependentsDialog`) fires identically to
 * right-click Delete instead of deleting the whole body or an unrelated upstream sketch.
 */
export function resolveDeleteSelectionTarget(input: {
  readonly doc: StudioDoc;
  readonly editNode?: number | null;
  readonly selection: Selection;
  readonly skeletonSelection?: readonly number[];
}): DeleteSelectionTarget {
  const { doc, editNode, selection, skeletonSelection } = input;
  const hasSubEntityPick = Boolean(
    selection.faces.length
    || selection.edges.length
    || selection.sketches?.length
    || skeletonSelection?.length,
  );
  if (
    editNode !== null
    && editNode !== undefined
    && Number.isInteger(editNode)
    && editNode >= 0
    && editNode < doc.nodes.length
    && !hasSubEntityPick
  ) {
    return { kind: 'node', index: editNode };
  }
  if (selection.sketches?.length === 1) {
    return { kind: 'node', index: selection.sketches[0] };
  }
  if (selection.bodies.length) {
    return { kind: 'bodies', indices: selection.bodies };
  }
  if (skeletonSelection?.length === 1 && !selection.sketches?.length && !selection.faces.length && !selection.edges.length) {
    return { kind: 'node', index: skeletonSelection[0] };
  }
  if (selection.sketches?.length) {
    return { kind: 'sketches', indices: selection.sketches };
  }
  if (skeletonSelection?.length && !selection.faces.length && !selection.edges.length) {
    return { kind: 'skeletons', indices: skeletonSelection };
  }
  if (selection.faces.length || selection.edges.length) {
    return { kind: 'pick' };
  }
  return null;
}

interface FeatureHistoryOptions {
  model: { doc: StudioDoc; marker: number | null; bodies: BodyResult[]; selection: Selection; skeletonSelection?: readonly number[]; editNode?: number | null };
  worker: { engine: EngineClient; nextRevision(): number };
  suppression: { evaluate(doc: StudioDoc): ReturnType<EngineClient['part']>; commit(doc: StudioDoc): boolean };
  changes: {
    canChangeDocument(): boolean;
    captureOwner(): () => boolean;
    commit(next: StudioDoc): boolean;
    setSelection: Dispatch<SetStateAction<Selection>>;
    setSkeletonSelection?: Dispatch<SetStateAction<number[]>>;
    setEditNode?: (value: number | null) => void;
  };
  onNotice(notice: FriendlyError & { autoDismissMs?: number }, options?: { acceptedDocument: true }): void;
}
function collectNodeAncestors(nodes: StudioDoc['nodes'], startIndex: number): number[] {
  const seen = new Set<number>();
  const stack: number[] = [];
  if (Number.isInteger(startIndex) && startIndex >= 0 && startIndex < nodes.length) {
    seen.add(startIndex);
    stack.push(startIndex);
  }
  while (stack.length > 0) {
    const idx = stack.pop()!;
    const node = nodes[idx];
    if (!node) continue;
    for (const parentIdx of parentsOf(node)) {
      if (parentIdx >= 0 && parentIdx < nodes.length && !seen.has(parentIdx)) {
        seen.add(parentIdx);
        stack.push(parentIdx);
      }
    }
  }
  return [...seen].sort((a, b) => b - a);
}

/**
 * Computes the feature node indices exclusively owned by `targetBodyIndices`, excluding any
 * ancestor nodes still required by surviving non-target bodies (#557). Prevents deleting a
 * derived child body (e.g. `Surface patch · G1`) from cascading into parent solids (`Bracket-01`).
 */
export function selectExclusiveBodyDeleteIndices(
  nodes: StudioDoc['nodes'],
  bodies: readonly BodyResult[],
  targetBodyIndices: readonly number[],
): number[] {
  const uniqueTargets = [...new Set(targetBodyIndices.filter(k => k >= 0 && k < bodies.length))];
  if (!uniqueTargets.length) return [];
  const targetSet = new Set(uniqueTargets);
  const survivingAncestors = new Set<number>();
  for (let bi = 0; bi < bodies.length; bi++) {
    if (targetSet.has(bi)) continue;
    const otherBody = bodies[bi];
    if (!otherBody) continue;
    for (const idx of collectNodeAncestors(nodes, refOf(otherBody).node)) {
      survivingAncestors.add(idx);
    }
  }
  const targetAncestors = new Set<number>();
  for (const k of uniqueTargets) {
    const targetBody = bodies[k];
    if (!targetBody) continue;
    const fromBodyNodes = bodyNodes(nodes, refOf(targetBody).node);
    const seed = fromBodyNodes.length ? fromBodyNodes : collectNodeAncestors(nodes, refOf(targetBody).node);
    for (const idx of seed) {
      if (!survivingAncestors.has(idx)) targetAncestors.add(idx);
    }
  }
  return [...targetAncestors].sort((a, b) => b - a);
}

/**
 * Deletes a strict subset of individual sheet bodies produced by a multi-body `unstitch-surface`
 * feature by replacing that unstitch chain with lossless `base-feature` sheets for only the
 * surviving sibling bodies (#1578). Returns `null` when the target is not a strict unstitch subset.
 */
export function buildUnstitchSubsetDeleteDoc(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  targetBodyIndices: readonly number[],
  locale: StudioLocale = loadStudioLocale(),
): StudioDoc | null {
  const uniqueTargets = [...new Set(targetBodyIndices.filter(k => k >= 0 && k < bodies.length))];
  if (!uniqueTargets.length) return null;
  const firstRef = bodies[uniqueTargets[0]] ? refOf(bodies[uniqueTargets[0]]) : null;
  if (!firstRef) return null;
  const unstitchIdx = firstRef.node;
  const unstitchNode = doc.nodes[unstitchIdx];
  if (!unstitchNode || unstitchNode.kind !== 'unstitch-surface') return null;
  if (!uniqueTargets.every(bi => bodies[bi] && refOf(bodies[bi]).node === unstitchIdx)) return null;

  const siblingIndices: number[] = [];
  for (let bi = 0; bi < bodies.length; bi++) {
    if (bodies[bi] && refOf(bodies[bi]).node === unstitchIdx) {
      siblingIndices.push(bi);
    }
  }
  if (siblingIndices.length <= uniqueTargets.length) return null;
  // Do not rewrite the unstitch node if downstream features depend on it.
  if (featureDependents(doc, unstitchIdx).length > 0) return null;

  const targetSet = new Set(uniqueTargets);
  const survivingSiblings = siblingIndices.filter(bi => !targetSet.has(bi));
  if (!survivingSiblings.length) return null;

  const brepList = partBreps(doc);
  if (!Array.isArray(brepList) || !brepList.length) return null;
  const brepByKey = new Map(brepList.map(entry => [entry.key, entry.brep]));

  const exclusiveIndices = selectExclusiveBodyDeleteIndices(doc.nodes, bodies, siblingIndices);
  if (!exclusiveIndices.length) return null;
  const stripped = deleteFeatures(doc, exclusiveIndices);
  if ('error' in stripped) return null;

  let nextDoc = stripped.doc;
  const nextBodiesLook: Record<string, NonNullable<StudioDoc['bodies']>[string]> = {
    ...(nextDoc.bodies ?? {}),
  };
  for (const bi of survivingSiblings) {
    const body = bodies[bi];
    const brep = body ? brepByKey.get(body.key) : undefined;
    if (!body || !brep) return null;
    const prevLook = doc.bodies?.[body.key];
    const sheetName = prevLook?.name?.trim()
      || formatStudioBodyName(doc, body, bodies, locale);
    const newNodeIdx = nextDoc.nodes.length;
    nextDoc = withNode(nextDoc, {
      kind: 'base-feature',
      name: sheetName,
      brep,
    });
    if (prevLook) {
      nextBodiesLook[`b${newNodeIdx}`] = { ...prevLook, name: sheetName };
    }
  }
  return Object.keys(nextBodiesLook).length ? { ...nextDoc, bodies: nextBodiesLook } : nextDoc;
}

function hasDownstreamRefToSplitSide(
  nodes: StudioDoc['nodes'],
  splitIdx: number,
  excludedSide: 'negative' | 'positive',
): boolean {
  for (let i = splitIdx + 1; i < nodes.length; i++) {
    const pending: unknown[] = [nodes[i]];
    const seen = new Set<unknown>();
    while (pending.length) {
      const value = pending.pop();
      if (!value || typeof value !== 'object' || ArrayBuffer.isView(value) || seen.has(value)) continue;
      seen.add(value);
      if (Array.isArray(value)) {
        for (let k = 0; k < value.length; k++) {
          const item = value[k];
          if (item && typeof item === 'object' && !ArrayBuffer.isView(item)) pending.push(item);
        }
        continue;
      }
      const rec = value as Record<string, unknown>;
      if (rec.kind === 'mesh' || rec.kind === 'point-cloud') continue;
      if (rec.node === splitIdx && rec.side === excludedSide) return true;
      for (const item of Object.values(rec)) {
        if (item && typeof item === 'object' && !ArrayBuffer.isView(item)) pending.push(item);
      }
    }
  }
  return false;
}

/**
 * Deletes a strict subset (1 of 2 halves) of a multi-output `split` feature by narrowing that
 * `split` node's `outputSide` to the surviving half and removing the deleted body's key from
 * `doc.outputs` and `doc.bodies`, keeping the parent `split` feature and opposite half intact (#1642).
 * Returns `null` when the target is not a strict split-output subset or a downstream feature
 * references the deleted half.
 */
export function buildSplitSubsetDeleteDoc(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  targetBodyIndices: readonly number[],
): StudioDoc | null {
  const uniqueTargets = [...new Set(targetBodyIndices.filter(k => k >= 0 && k < bodies.length))];
  if (!uniqueTargets.length) return null;

  const targetSet = new Set(uniqueTargets);
  const deletedSidesBySplit = new Map<number, Set<'negative' | 'positive'>>();
  const deletedBodyKeys = new Set<string>();

  for (const bi of uniqueTargets) {
    const body = bodies[bi];
    if (!body) return null;
    const ref = refOf(body);
    const node = doc.nodes[ref.node];
    if (!node || node.kind !== 'split' || node.outputSide !== undefined) return null;
    if (ref.side !== 'negative' && ref.side !== 'positive') return null;
    let sides = deletedSidesBySplit.get(ref.node);
    if (!sides) {
      sides = new Set();
      deletedSidesBySplit.set(ref.node, sides);
    }
    sides.add(ref.side);
    deletedBodyKeys.add(body.key);
  }

  if (deletedSidesBySplit.size === 0) return null;

  const nextNodes = [...doc.nodes];
  for (const [splitIdx, deletedSides] of deletedSidesBySplit) {
    // Only strict subset deletion (1 of 2 halves). Deleting both halves goes through normal feature delete.
    if (deletedSides.size !== 1) return null;
    const deletedSide = [...deletedSides][0]!;
    const survivingSide: 'negative' | 'positive' = deletedSide === 'negative' ? 'positive' : 'negative';

    // Ensure the opposite half is still alive (either directly in `bodies` or via a surviving downstream body).
    const survivingHalfAlive = bodies.some((b, bi) => {
      if (targetSet.has(bi) || !b) return false;
      const r = refOf(b);
      if (r.node === splitIdx && r.side === survivingSide) return true;
      return collectNodeAncestors(doc.nodes, r.node).includes(splitIdx);
    });
    if (!survivingHalfAlive) return null;

    if (hasDownstreamRefToSplitSide(doc.nodes, splitIdx, deletedSide)) return null;

    const splitNode = nextNodes[splitIdx];
    if (!splitNode || splitNode.kind !== 'split') return null;
    nextNodes[splitIdx] = { ...splitNode, outputSide: survivingSide };
  }

  let nextDoc: StudioDoc = { ...doc, nodes: nextNodes };
  if (doc.bodies) {
    const nextBodiesLook = { ...doc.bodies };
    for (const key of deletedBodyKeys) delete nextBodiesLook[key];
    nextDoc = Object.keys(nextBodiesLook).length
      ? { ...nextDoc, bodies: nextBodiesLook }
      : (({ bodies: _b, ...rest }) => rest as StudioDoc)(nextDoc);
  }
  return prefixDoc(nextDoc, nextDoc.nodes.length);
}

/** Feature history operations retain their original validation and central acceptance callbacks. */
export function useFeatureHistory({ model, worker, suppression, changes, onNotice: setToast }: FeatureHistoryOptions) {
  const { doc, marker, bodies, selection, skeletonSelection, editNode } = model;
  const { engine, nextRevision } = worker;
  const { canChangeDocument, captureOwner, commit, setSelection, setSkeletonSelection, setEditNode } = changes;
  // Deleting a feature (with the sketches only it used): later features, mates and drawing dimensions follow.
  const deleteNode = (index: number, opener: HTMLElement | null = null) => {
    if (!canChangeDocument()) return;
    if (marker !== null) { setToast({ title: 'Roll forward to delete', hint: 'Features are deleted from the whole history: roll forward to the end first.', detail: '' }); return; }
    const groupIndices = resolveLinearPatternGroupIndices(doc.nodes, index);
    const isGrouped = groupIndices.length > 1;
    const label = isGrouped
      ? buildHistoryChipSummary(doc, index, doc.nodes.length, loadStudioLocale()).label
      : featureLabel(doc.nodes[index], index, doc.nodes);
    const r = isGrouped ? deleteFeatures(doc, groupIndices) : deleteFeature(doc, index);
    if ('error' in r) {
      // Others build on it: offer to delete them with it, after listing them.
      const groupSet = new Set(groupIndices);
      const depSet = new Set<number>();
      for (const memberIdx of groupIndices) {
        for (const dep of featureDependents(doc, memberIdx)) {
          if (!groupSet.has(dep)) depSet.add(dep);
        }
      }
      const deps = [...depSet].sort((a, b) => a - b);
      const allToDelete = [...groupIndices, ...deps];
      const cascadeResult = deps.length ? deleteFeatures(doc, allToDelete) : null;
      if (cascadeResult && 'doc' in cascadeResult) { setCascade({ owner: doc, opener, label, deps: deps.map(k => featureLabel(doc.nodes[k], k, doc.nodes)), all: allToDelete }); return; }
      setToast({ title: `Cannot delete ${label}`, hint: cascadeResult && 'error' in cascadeResult ? cascadeResult.error : r.error, detail: '' }); return;
    }
    const owns = captureOwner();
    engine.evaluate(prefixDoc(r.doc, r.doc.nodes.length), nextRevision()).then(e => {
      if (!e || !owns()) return;
      if (!e.ok) { setToast({ ...e.error, title: `Cannot delete ${label}: ${e.error.title}` }); return; }
      if (!commit(r.doc)) return;
      syncActiveFeatureStepNode(null);
      setEditNode?.(null);
      setSelection(emptySel);
      setSkeletonSelection?.([]);
      if (r.droppedDimensions) setToast({ title: `Removed ${r.droppedDimensions} drawing dimension${r.droppedDimensions > 1 ? 's' : ''}`, hint: `They measured ${label}. Undo restores them.`, detail: '' }, { acceptedDocument: true });
    });
  };
  /** A body in several pieces made one body per piece (a Separate step), checked by evaluating first. */
  const separate = (b: BodyResult) => {
    if (!canChangeDocument()) return;
    if (marker !== null) { setToast({ title: 'Roll forward first', hint: 'New steps go at the end of the history.', detail: '' }); return; }
    const next = withNode(doc, { kind: 'separate', parent: refOf(b) });
    const owns = captureOwner();
    engine.evaluate(prefixDoc(next, next.nodes.length), nextRevision()).then(e => {
      if (!e || !owns()) return;
      if (!e.ok) { setToast({ ...e.error, title: `Cannot separate it: ${e.error.title}` }); return; }
      if (!commit(next)) return; setSelection(emptySel);
    });
  };
  /** Moves a history step one earlier or later (refused before what it is built on), checked by evaluating first. */
  const reorder = (i: number, dir: -1 | 1) => {
    if (!canChangeDocument()) return;
    const locale = loadStudioLocale();
    if (marker !== null) {
      setToast({
        title: studioT(locale, 'history.reorder.rollForwardTitle'),
        hint: studioT(locale, 'history.reorder.rollForwardHint'),
        detail: '',
      });
      return;
    }
    const rawLabel = featureLabel(doc.nodes[i], i, doc.nodes);
    const label = formatTreeFeatureLabel(rawLabel, locale);
    const r = reorderFeatureSmart(doc, i, dir);
    if ('error' in r) {
      setToast({
        title: studioT(locale, 'history.reorder.cannotMoveTitle', { label }),
        hint: localizeHistoryReorderError(r.error, locale),
        detail: '',
      });
      return;
    }
    // Open owns replacement as soon as reading starts, before docNow changes.
    const owns = captureOwner();
    engine.evaluate(prefixDoc(r.doc, r.doc.nodes.length), nextRevision()).then(e => {
      if (!e || !owns()) return;
      if (!e.ok) {
        setToast({
          ...e.error,
          title: studioT(locale, 'history.reorder.cannotMoveThereTitle', { label, reason: e.error.title }),
        });
        return;
      }
      commit(r.doc);
    });
  };
  const suppressionRequest = useRef<object | null>(null);
  /** A suppression returns to the end of History, so check all active steps before committing. */
  const toggleSuppress = async (i: number) => {
    if (!canChangeDocument()) return;
    const n = doc.nodes[i]; if (!n || isSketchNode(n)) return;
    const next = { ...doc, nodes: doc.nodes.map((x, k) => k !== i ? x : x.suppressed ? (({ suppressed: _s, ...rest }) => rest as ModelNode)(x) : { ...x, suppressed: true as const }) };
    const request = {}, owns = captureOwner();
    suppressionRequest.current = request;
    const label = featureLabel(n, i, doc.nodes);
    const title = `Cannot ${n.suppressed ? 'unsuppress' : 'suppress'} ${label}`;
    try {
      const result = await suppression.evaluate(next);
      if (suppressionRequest.current !== request || !owns()) return;
      if (!result.ok) {
        const failed = failedFeatureText(result.error.feature, next.nodes, doc.nodes);
        const failedIndex = result.error.feature ? nodeIndexOf(next.nodes, result.error.feature) : -1;
        const failedNode = next.nodes[failedIndex];
        const dependent = !n.suppressed && failed && failedIndex > i;
        let hint = dependent ? `The edit would break ${failed}. Update or suppress that feature first.` : result.error.hint;
        let reason = result.error.title;
        const isPattern = (node: ModelNode | undefined) => node?.kind === 'linear-pattern' || node?.kind === 'linear-span-pattern';
        if (dependent && isPattern(n) && failedNode?.kind === 'hole' && failedNode.parent.node === i && /@\d+$/.test(failedNode.face ?? '')) {
          hint = `Suppress ${failed} before suppressing ${label} (${featureId(doc.nodes, i)}).`;
        } else if (n.suppressed && failedIndex === i && n.kind === 'hole') {
          const match = /@(\d+)$/.exec(n.face ?? '');
          const parent = doc.nodes[n.parent.node];
          if (match && parent?.suppressed && isPattern(parent)) {
            const source = featureLabel(parent, n.parent.node, doc.nodes);
            hint = `Unsuppress ${source} (${featureId(doc.nodes, n.parent.node)}) before unsuppressing ${label} (${featureId(doc.nodes, i)}).`;
          } else if (match && parent?.kind === 'linear-pattern' && !parent.held && n.parent.side === 'solid') {
            const copy = Number(match[1]) + 1;
            if (Number.isSafeInteger(copy) && copy <= 64 && Number.isSafeInteger(parent.count) && parent.count >= 1 && copy > parent.count) {
              reason = `Pattern copy ${copy} is missing`;
              const source = featureLabel(parent, n.parent.node, doc.nodes);
              hint = `Set Count to at least ${copy} on ${source} (${featureId(doc.nodes, n.parent.node)}). Then unsuppress ${label} (${featureId(doc.nodes, i)}). Its entry face is ${n.face}.`;
            }
          }
        }
        setToast({
          ...result.error, title: `${title}: ${reason}`, hint,
        }, { acceptedDocument: true });
        return;
      }
      if (suppression.commit(next)) {
        const locale = loadStudioLocale();
        const displayLabel = formatTreeFeatureLabel(label, locale);
        setToast({
          title: studioT(locale, n.suppressed ? 'history.unsuppressedToastTitle' : 'history.suppressedToastTitle', { label: displayLabel }),
          hint: studioT(locale, n.suppressed ? 'history.unsuppressedToastHint' : 'history.suppressedToastHint'),
          detail: '',
          autoDismissMs: 3200,
        });
      }
    } catch (error) {
      if (suppressionRequest.current === request && owns()) setToast({ title, hint: 'The feature history is unchanged.', detail: String(error) }, { acceptedDocument: true });
    }
  };
  /** A delete waiting on its review: the feature, and the ones built on it that would go with it. */
  const [deleteRequest, setCascade] = useState<{ owner: StudioDoc; opener: HTMLElement | null; label: string; deps: string[]; all: number[] } | null>(null);
  const cascade = deleteRequest?.owner === doc ? deleteRequest : null;
  useEffect(() => {
    if (deleteRequest && !cascade) setCascade(null);
  }, [deleteRequest, cascade]);
  const deleteCascade = () => {
    if (!canChangeDocument()) return;
    if (!cascade) return;
    const r = deleteFeatures(doc, cascade.all), label = cascade.label; setCascade(null);
    if ('error' in r) { setToast({ title: `Cannot delete ${label}`, hint: r.error, detail: '' }); return; }
    const owns = captureOwner();
    engine.evaluate(prefixDoc(r.doc, r.doc.nodes.length), nextRevision()).then(e => {
      if (!e || !owns()) return;
      if (!e.ok) { setToast({ ...e.error, title: `Cannot delete ${label}: ${e.error.title}` }); return; }
      if (!commit(r.doc)) return;
      syncActiveFeatureStepNode(null);
      setEditNode?.(null);
      setSelection(emptySel);
      setSkeletonSelection?.([]);
    });
  };
  /** Delete one or more bodies directly (e.g. Left Model Tree row Delete button or multi-body Delete), with lock guard & Cmd+Z Undo (#154). */
  const deleteBodies = (bodyIndices: readonly number[]) => {
    if (!canChangeDocument()) return;
    if (marker !== null) { setToast({ title: 'Roll forward to delete', hint: 'Features are deleted from the whole history: roll forward to the end first.', detail: '' }); return; }
    const uniqueTargets = [...new Set(bodyIndices.filter(k => k >= 0 && k < bodies.length))];
    if (!uniqueTargets.length) return;
    const lockedBodies = findLockedSelectedBodies(doc, bodies, uniqueTargets);
    if (lockedBodies.length > 0) {
      const names = lockedBodies.map(item => item.name).join(', ');
      setToast({
        title: lockedBodies.length === 1 ? 'Body is locked' : `${lockedBodies.length} selected bodies are locked`,
        hint: `Unlock ${names} before deleting.`,
        detail: '',
      });
      return;
    }
    const nodes = doc.nodes;
    const indices = selectExclusiveBodyDeleteIndices(nodes, bodies, uniqueTargets);
    if (!indices.length) {
      // Deleting 1 of 2 output bodies produced by a `split` feature narrows `outputSide` to the
      // surviving half instead of deleting the entire parent `split` feature (#1642).
      const splitSubsetDoc = buildSplitSubsetDeleteDoc(doc, bodies, uniqueTargets);
      if (splitSubsetDoc) {
        const what = uniqueTargets.length === 1 ? 'the body' : `${uniqueTargets.length} bodies`;
        const owns = captureOwner();
        engine.evaluate(prefixDoc(splitSubsetDoc, splitSubsetDoc.nodes.length), nextRevision()).then(e => {
          if (!e || !owns()) return;
          if (!e.ok) { setToast({ ...e.error, title: `Cannot delete ${what}: ${e.error.title}` }); return; }
          if (!commit(splitSubsetDoc)) return;
          setSelection(emptySel);
        });
        return;
      }
      // Deleting a strict subset of individual sheets produced by `unstitch-surface` removes ONLY
      // the targeted sheet(s) instead of deleting the entire parent unstitch feature (#1578).
      const unstitchSubsetDoc = buildUnstitchSubsetDeleteDoc(doc, bodies, uniqueTargets);
      if (unstitchSubsetDoc) {
        const what = uniqueTargets.length === 1 ? 'the sheet body' : `${uniqueTargets.length} sheet bodies`;
        const owns = captureOwner();
        engine.evaluate(prefixDoc(unstitchSubsetDoc, unstitchSubsetDoc.nodes.length), nextRevision()).then(e => {
          if (!e || !owns()) return;
          if (!e.ok) { setToast({ ...e.error, title: `Cannot delete ${what}: ${e.error.title}` }); return; }
          if (!commit(unstitchSubsetDoc)) return;
          setSelection(emptySel);
        });
        return;
      }
      // Every node of the targeted body is a parent of another surviving body — route through
      // deleteNode so the dependent-deletion confirmation dialog warns the user explicitly (#557).
      const rootTarget = bodies[uniqueTargets[0]];
      if (rootTarget) deleteNode(refOf(rootTarget).node, null);
      return;
    }
    const indexSet = new Set(indices);
    const remainingSplitTargets = uniqueTargets.filter(bi => {
      const body = bodies[bi];
      return body && !indexSet.has(refOf(body).node);
    });
    const baseDocForDelete = remainingSplitTargets.length > 0
      ? (buildSplitSubsetDeleteDoc(doc, bodies, remainingSplitTargets) ?? doc)
      : doc;
    const what = uniqueTargets.length === 1 ? 'the body' : `${uniqueTargets.length} bodies`;
    const r = deleteFeatures(baseDocForDelete, indices);
    if ('error' in r) { setToast({ title: `Cannot delete ${what}`, hint: r.error, detail: '' }); return; }
    const owns = captureOwner();
    engine.evaluate(prefixDoc(r.doc, r.doc.nodes.length), nextRevision()).then(e => {
      if (!e || !owns()) return;
      if (!e.ok) { setToast({ ...e.error, title: `Cannot delete ${what}: ${e.error.title}` }); return; }
      if (!commit(r.doc)) return;
      setSelection(emptySel);
      if (r.droppedDimensions) setToast({ title: `Removed ${r.droppedDimensions} drawing dimension${r.droppedDimensions > 1 ? 's' : ''}`, hint: `They measured ${what}. Undo restores them.`, detail: '' }, { acceptedDocument: true });
    });
  };
  /**
   * Delete (the key): picked sketches; picked 3D skeletons; a picked face or edge of a feature added to a body (a hole, a
   * fillet …) takes that feature; picked bodies, or a face of what a body was first made as, take the body
   * with all it was built from.
   */
  const deleteSelection = () => {
    if (!canChangeDocument()) return;
    if (marker !== null) { setToast({ title: 'Roll forward to delete', hint: 'Features are deleted from the whole history: roll forward to the end first.', detail: '' }); return; }
    const effectiveEditNode = editNode !== undefined ? editNode : activeFeatureStepNode;
    const target = resolveDeleteSelectionTarget({ doc, editNode: effectiveEditNode, selection, skeletonSelection });
    if (!target) return;
    if (target.kind === 'node') {
      deleteNode(target.index, null);
      return;
    }
    if (target.kind === 'bodies') {
      deleteBodies(target.indices);
      return;
    }
    const nodes = doc.nodes;
    let indices: number[] = [], what = '';
    if (target.kind === 'sketches') { indices = [...target.indices]; what = `${indices.length} sketches`; }
    else if (target.kind === 'skeletons') {
      indices = [...target.indices];
      what = `${indices.length} 3D sketches`;
    }
    else if (target.kind === 'pick') {
      const owner = featureOfPick(selection, bodies, nodes), k = (selection.faces[0] ?? selection.edges[0]).body;
      const base = owner !== null && parentsOf(nodes[owner]).every(p => nodes[p] && isSketchNode(nodes[p]));
      if (owner === null || base) {
        deleteBodies([k]);
        return;
      } else { indices = [owner]; what = featureLabel(nodes[owner], owner, nodes); }
    }
    if (!indices.length) return;
    const r = deleteFeatures(doc, indices);
    if ('error' in r) { setToast({ title: `Cannot delete ${what}`, hint: r.error, detail: '' }); return; }
    const owns = captureOwner();
    engine.evaluate(prefixDoc(r.doc, r.doc.nodes.length), nextRevision()).then(e => {
      if (!e || !owns()) return;
      if (!e.ok) { setToast({ ...e.error, title: `Cannot delete ${what}: ${e.error.title}` }); return; }
      if (!commit(r.doc)) return;
      setSelection(emptySel);
      setSkeletonSelection?.([]);
      if (r.droppedDimensions) setToast({ title: `Removed ${r.droppedDimensions} drawing dimension${r.droppedDimensions > 1 ? 's' : ''}`, hint: `They measured ${what}. Undo restores them.`, detail: '' }, { acceptedDocument: true });
    });
  };
  /** Freeze one surviving body into a standalone base feature and collapse its body-only upstream history. */
  const removeHistory = (index: number) => {
    if (!canChangeDocument()) return;
    if (marker !== null) {
      setToast({ title: 'Roll forward to remove history', hint: 'History collapse applies to the whole document: roll forward to the end first.', detail: '' });
      return;
    }
    const target = findBodyForFeatureNode(doc, bodies, index);
    if (!target.ok) {
      setToast({ title: 'Cannot remove history', hint: target.reason, detail: '' });
      return;
    }
    const label = featureLabel(doc.nodes[index], index, doc.nodes);
    let next: StudioDoc;
    try {
      next = sanitizeRemovedHistoryBaseFeatureName(
        doc,
        applyRemoveHistory(doc, bodies, target.bodyIndex),
        bodies[target.bodyIndex],
      );
    } catch (error) {
      setToast({ title: `Cannot remove history for ${label}`, hint: error instanceof Error ? error.message : String(error), detail: '' });
      return;
    }
    const prevNodes = new Set(doc.nodes);
    const newBaseIndex = next.nodes.findIndex(n => n.kind === 'base-feature' && !prevNodes.has(n));
    const owns = captureOwner();
    engine.evaluate(prefixDoc(next, next.nodes.length), nextRevision()).then(e => {
      if (!e || !owns()) return;
      if (!e.ok) { setToast({ ...e.error, title: `Cannot remove history for ${label}: ${e.error.title}` }); return; }
      if (!commit(next)) return;
      const bodyIndex = newBaseIndex >= 0 ? e.bodies.findIndex(b => b.ref?.node === newBaseIndex) : -1;
      setSelection(bodyIndex >= 0 ? { faces: [], edges: [], bodies: [bodyIndex] } : emptySel);
      syncActiveFeatureStepNode(null);
      setEditNode?.(null);
    });
  };
  return { deleteNode, deleteBodies, separate, reorder, toggleSuppress, removeHistory, cascade, setCascade, deleteCascade, deleteSelection };
}
