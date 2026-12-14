import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type TnpRematchReviewItem } from '@barocss/cad-model/engine';
import {
  acceptAutoHealedItem,
  applyTnpCandidateRebind,
  collectAllTnpReviewItems,
  collectAutoHealedItems,
  extractPendingAutoHealedItemsFromDoc,
  preserveAutoHealedRematchReceipts,
  revertAutoHealedItem,
  runTnpRematchCheck,
} from '../src/app/tnpReviewQueue';

const APP_ROOT = process.cwd();

function buildPlateWithFilletDoc(): { prevDoc: StudioDoc; nextDoc: StudioDoc; filletNodeIndex: number; origEdge: string } {
  const base = starterDoc();
  // Base starterDoc is a 64x32x8 plate with a center hole; find a real top edge on the starter solid.
  const evalBase = evaluateDoc(base, 1);
  assert.equal(evalBase.ok, true);
  if (!evalBase.ok) throw new Error('starterDoc failed to evaluate');
  const firstBody = evalBase.bodies[0];
  assert.ok(firstBody);
  const edgeEntry = firstBody.mesh.edges.find(e => e.names && e.names.length > 0);
  assert.ok(edgeEntry?.names?.[0], 'starterDoc must have a named edge');
  const origEdge = edgeEntry.names[0];

  const prevDoc: StudioDoc = {
    ...base,
    nodes: [
      ...base.nodes,
      {
        kind: 'fillet',
        parent: firstBody.ref ?? { node: 1 },
        edges: [origEdge],
        radius: 1.5,
      } as unknown as StudioDoc['nodes'][number],
    ],
  };

  // Modify the upstream sketch node (index 0) slightly (resize width) so rematchNames runs on a real edit.
  const sketch0 = base.nodes[0];
  assert.equal(sketch0.kind, 'sketch');
  const resizedSketch = JSON.parse(JSON.stringify(sketch0));
  if (resizedSketch.shapes?.[0]?.b) {
    resizedSketch.shapes[0].b = [resizedSketch.shapes[0].b[0] + 8, resizedSketch.shapes[0].b[1]];
  }
  const nextDoc: StudioDoc = {
    ...prevDoc,
    nodes: prevDoc.nodes.map((n, idx) => (idx === 0 ? resizedSketch : n)),
  };
  return { prevDoc, nextDoc, filletNodeIndex: prevDoc.nodes.length - 1, origEdge };
}

test('#199 collectAutoHealedItems & collectAllTnpReviewItems surface auto-healed alongside needs-review', () => {
  const queue: TnpRematchReviewItem[] = [
    {
      node: 2,
      kind: 'face',
      originalRef: 'f1.wall.1',
      status: 'auto-healed',
      resolvedRef: 'f1.wall.3',
      layer: 'L3-topokey-v2',
      confidence: 0.91,
      margin: 0.34,
      candidates: ['f1.wall.3', 'f1.wall.4', 'f1.wall.5'],
      reason: 'TopoKey v2 semantic match',
    },
    {
      node: 3,
      kind: 'edge',
      originalRef: 'f1.e2',
      status: 'needs-review',
      resolvedRef: null,
      layer: 'L3-topokey-v2',
      confidence: 0.61,
      margin: 0.04,
      candidates: ['f1.e5', 'f1.e6'],
      reason: 'Close candidates',
    },
  ];

  const autoItems = collectAutoHealedItems(queue);
  assert.equal(autoItems.length, 1);
  assert.equal(autoItems[0].status, 'auto-healed');
  assert.equal(autoItems[0].resolvedRef, 'f1.wall.3');
  assert.equal(autoItems[0].margin, 0.34);

  const combined = collectAllTnpReviewItems(queue);
  assert.equal(combined.length, 2);
  assert.equal(combined[0].status, 'needs-review', 'Actionable needs-review items should sort first');
  assert.equal(combined[1].status, 'auto-healed');
});

test('#199 auto-heal preserves rematched receipt across re-evaluation, and supports 1-click Revert, Accept, and Re-pick', async () => {
  const { prevDoc, nextDoc, filletNodeIndex, origEdge } = buildPlateWithFilletDoc();
  const rematchedEdge = `${origEdge}.renamed`;

  // Simulate an auto-healed document with rematched receipt preserved in doc.nodes[filletNodeIndex].rematched
  const autoItem = {
    id: `${filletNodeIndex}:edge:${origEdge}`,
    node: filletNodeIndex,
    kind: 'edge' as const,
    originalRef: origEdge,
    status: 'auto-healed' as const,
    resolvedRef: rematchedEdge,
    layer: 'L3-topokey-v2' as const,
    confidence: 0.92,
    margin: 0.38,
    candidates: [rematchedEdge, `${origEdge}.alt1`, `${origEdge}.alt2`],
    reason: 'TopoKey v2 auto-healed',
  };

  const healedDocBase: StudioDoc = {
    ...nextDoc,
    nodes: nextDoc.nodes.map((n, idx) =>
      idx === filletNodeIndex
        ? ({ ...n, edges: [rematchedEdge] } as unknown as StudioDoc['nodes'][number])
        : n,
    ),
  };

  // 1. Preserve pre-accept state in doc.nodes[*].rematched
  const healedDoc = preserveAutoHealedRematchReceipts(healedDocBase, [autoItem]);
  assert.equal(healedDoc.nodes[filletNodeIndex].rematched?.[rematchedEdge], origEdge);

  // 2. Survives re-evaluation inspection via extractPendingAutoHealedItemsFromDoc
  const extracted = extractPendingAutoHealedItemsFromDoc(healedDoc);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].originalRef, origEdge);
  assert.equal(extracted[0].resolvedRef, rematchedEdge);
  assert.equal(extracted[0].status, 'auto-healed');

  // 3. 1-click Revert restores originalRef and clears rematched receipt
  const reverted = revertAutoHealedItem(healedDoc, autoItem);
  const revertedNode = reverted.nodes[filletNodeIndex] as unknown as { edges: string[]; rematched?: Record<string, string> };
  assert.deepEqual(revertedNode.edges, [origEdge], 'Revert must restore original reference');
  assert.equal(revertedNode.rematched, undefined, 'Revert must clear pending rematched receipt');

  // 4. 1-click Accept keeps resolvedRef and clears pending rematched receipt
  const accepted = acceptAutoHealedItem(healedDoc, autoItem);
  const acceptedNode = accepted.nodes[filletNodeIndex] as unknown as { edges: string[]; rematched?: Record<string, string> };
  assert.deepEqual(acceptedNode.edges, [rematchedEdge], 'Accept must keep auto-healed reference');
  assert.equal(acceptedNode.rematched, undefined, 'Accept must clear pending rematched receipt');

  // 5. 1-click Re-pick switches from resolvedRef to alt candidate and clears pending rematched receipt (#279)
  const altRef = `${origEdge}.alt1`;
  const repicked = applyTnpCandidateRebind(healedDoc, autoItem, altRef);
  const repickedNode = repicked.nodes[filletNodeIndex] as unknown as { edges: string[]; rematched?: Record<string, string> };
  assert.deepEqual(repickedNode.edges, [altRef], 'Re-pick must rebind from resolvedRef to chosen alt candidate');
  assert.equal(repickedNode.rematched, undefined, 'Explicit manual Re-pick must clear pending rematched receipt (#279)');
  assert.deepEqual(
    extractPendingAutoHealedItemsFromDoc(repicked),
    [],
    'Manual Re-pick must not re-surface as pending auto-healed item (#279)',
  );

  // Opt-in { clearPendingReceipt: false } preserves originalRef in rematched map when needed
  const repickedWithReceipt = applyTnpCandidateRebind(healedDoc, autoItem, altRef, { clearPendingReceipt: false });
  const repickedWithReceiptNode = repickedWithReceipt.nodes[filletNodeIndex] as unknown as { rematched?: Record<string, string> };
  assert.equal(repickedWithReceiptNode.rematched?.[altRef], origEdge);
  assert.equal(repickedWithReceiptNode.rematched?.[rematchedEdge], undefined);

  // 6. Real runTnpRematchCheck returns structured autoHealedItems & allItems cleanly on real kernel eval
  const liveCheck = await runTnpRematchCheck(prevDoc, nextDoc, async prefix => evaluateDoc(prefix, 2));
  assert.ok(Array.isArray(liveCheck.autoHealedItems));
  assert.ok(Array.isArray(liveCheck.allItems));
});

test('#199 TnpReviewPopover UI markers, dark-mode token safety, and 100% EN/KO i18n parity', () => {
  const popover = readFileSync(resolve(APP_ROOT, 'src/ui/TnpReviewPopover.tsx'), 'utf8');
  for (const marker of [
    'data-tnp-status',
    'data-tnp-mapping',
    'data-tnp-accept="true"',
    'data-tnp-revert="true"',
    'data-tnp-repick="true"',
  ]) {
    assert.ok(popover.includes(marker), `TnpReviewPopover must render ${marker}`);
  }
  assert.equal(/\b(?:text|border|fill|stroke)-accent\b/.test(popover), false, 'Never use dark hover token *-accent');
  assert.equal(/(?<!dark:)text-amber-(?:300|400)\b/.test(popover), false, '#278: Never use unprefixed light-unfriendly text-amber-300/400');
  assert.equal(/<button\b/.test(popover), false, 'Use shadcn Button instead of raw <button>');

  const en = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/en.json'), 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/ko.json'), 'utf8')) as Record<string, string>;
  for (const key of [
    'tnpReview.autoHealedSubtitle',
    'tnpReview.reviewAutoHealedAction',
    'tnpReview.statusAutoHealed',
    'tnpReview.statusNeedsReview',
    'tnpReview.confidenceMargin',
    'tnpReview.acceptBtn',
    'tnpReview.acceptAll',
    'tnpReview.revertBtn',
    'tnpReview.repickBtn',
    'tnpReview.editFeatureBtn',
    'tnpReview.acceptedToast',
    'tnpReview.acceptedAllToast',
    'tnpReview.revertedToast',
    'tnpReview.revertedHint',
  ]) {
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en.json missing ${key}`);
    assert.ok(typeof ko[key] === 'string' && ko[key].length > 0, `ko.json missing ${key}`);
  }
});
