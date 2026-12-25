import { readSessionControllerSource } from './helpers/readSessionControllerSource';
/**
 * Regression tests for Desktop Studio UX Batch (#275, #276, #278, #279):
 * - #275: Modeless Quick Draw clears ghost 3D preview when closed profile disappears/fails,
 *         plus EN/KO i18n for Inspector dock hover tooltips and Quick Draw error toasts.
 * - #276: 2D Sketch Path Edit arrow-key nudge only blocks vertices that actually have a `fix`
 *         constraint, allowing non-fixed vertices on the same polygon to nudge freely.
 * - #278: TnpReviewPopover uses light+dark WCAG AA amber contrast pairs (zero unprefixed text-amber-300/400).
 * - #279: Manual TNP candidate rebind/re-pick clears pending rematched receipts so popover stays
 *         closed and 1-step Undo cleanly restores the pre-rebind document.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { standardPlane, type SketchState } from '@barocss/cad-model/sketch';
import {
  applyTnpCandidateRebind,
  extractPendingAutoHealedItemsFromDoc,
  preserveAutoHealedRematchReceipts,
} from '../src/app/tnpReviewQueue';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import { importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import {
  checkConstrainedNudgeLock,
  nudgeVectorNetworkVertices,
  resolveSelectedPolygonPointIndices,
} from '../src/sketch/sketchErgonomics';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('#275: Modeless Quick Draw clears ghost 3D preview & localizes Inspector tooltips and Quick Draw error toasts', () => {
  const controllerSrc = readSessionControllerSource();
  const topbarSrc = readFileSync(path.join(STUDIO_SRC, 'ui/StudioTopBar.tsx'), 'utf8');

  assert.match(controllerSrc, /quickDrawPreviewActiveRef\s*=\s*useRef\(false\)/);
  assert.match(
    controllerSrc,
    /if\s*\(!quickDrawSession \|\| !sketch \|\| !quickDrawHasClosedProfile\)\s*\{\s*if\s*\(quickDrawPreviewActiveRef\.current\)\s*\{\s*quickDrawPreviewActiveRef\.current = false;\s*clearPreviewBodies\(\);/,
    'Quick Draw preview effect must clear preview bodies when closed profile disappears',
  );
  assert.match(
    controllerSrc,
    /if\s*\(!built\.ok\)\s*\{\s*if\s*\(quickDrawPreviewActiveRef\.current\)\s*\{\s*quickDrawPreviewActiveRef\.current = false;\s*clearPreviewBodies\(\);/,
    'Quick Draw preview effect must clear preview bodies when buildAtomicQuickDrawSolidDoc fails',
  );
  assert.doesNotMatch(controllerSrc, /title:\s*'Quick Draw unavailable'/);
  assert.doesNotMatch(controllerSrc, /title:\s*'Could not build 3D solid'/);
  assert.match(controllerSrc, /studioT\(loadStudioLocale\(\),\s*'quickDraw\.unavailableTitle'\)/);
  assert.match(controllerSrc, /studioT\(loadStudioLocale\(\),\s*'quickDraw\.solidFailedTitle'\)/);

  assert.doesNotMatch(topbarSrc, /data-tip="Inspector"/);
  assert.doesNotMatch(topbarSrc, /data-tip-desc="Show or hide the right Inspector & Properties dock"/);
  assert.match(topbarSrc, /data-tip=\{t\('dock\.inspectorTip'\)\}/);
  assert.match(topbarSrc, /data-tip-desc=\{t\('dock\.inspectorTipDesc'\)\}/);

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.equal(translate('en', 'dock.inspectorTip'), 'Inspector');
  assert.equal(translate('ko', 'dock.inspectorTip'), '인스펙터');
  assert.equal(translate('ko', 'quickDraw.unavailableTitle'), '빠른 드로잉 사용 불가');
  assert.equal(translate('ko', 'quickDraw.solidFailedTitle'), '3D 솔리드를 생성할 수 없습니다');
});

test('#276: Path Edit arrow-key nudge allows free vertices on a partially fix-constrained polygon while blocking fixed vertices', () => {
  const sketch: SketchState = {
    plane: standardPlane('xy'),
    tool: 'select',
    done: [],
    shape: {
      kind: 'polygon',
      points: [
        [0, 0],
        [20, 0],
        [20, 10],
        [0, 10],
      ],
      closed: true,
      rules: [{ kind: 'fix', point: 0 }],
    },
  };

  const net = importSketchToVectorNetwork(sketch);
  assert.equal(net.vertices.length, 4);
  const v0 = net.vertices.find(v => Math.hypot(v.x - 0, v.y - 0) < 0.05)!;
  const v1 = net.vertices.find(v => Math.hypot(v.x - 20, v.y - 0) < 0.05)!;
  const v2 = net.vertices.find(v => Math.hypot(v.x - 20, v.y - 10) < 0.05)!;
  assert.ok(v0 && v1 && v2);

  // Selecting ONLY free vertex 1 -> resolves to [1] -> NOT blocked!
  const freePts = resolveSelectedPolygonPointIndices(sketch, net, [v1.id], [0]);
  assert.deepEqual(freePts, [1]);
  assert.deepEqual(
    checkConstrainedNudgeLock(sketch, {
      isPathEditing: true,
      selectedShapeIndices: [0],
      selectedPointIndices: freePts,
    }),
    { blocked: false },
  );

  // Nudging vertex 1 moves vertex 1 by +1 mm while vertex 0 stays pinned at [0, 0]
  const moved = nudgeVectorNetworkVertices(net, [v1.id], 1, 0);
  assert.equal(moved.ok, true);
  assert.equal(moved.movedCount, 1);
  const movedV0 = moved.next.vertices.find(v => v.id === v0.id)!;
  const movedV1 = moved.next.vertices.find(v => v.id === v1.id)!;
  assert.deepEqual([movedV0.x, movedV0.y], [0, 0]);
  assert.deepEqual([movedV1.x, movedV1.y], [21, 0]);

  // Selecting free vertices [1, 2] -> NOT blocked
  const twoFreePts = resolveSelectedPolygonPointIndices(sketch, net, [v1.id, v2.id], [0]);
  assert.deepEqual(twoFreePts, [1, 2]);
  assert.equal(
    checkConstrainedNudgeLock(sketch, {
      isPathEditing: true,
      selectedShapeIndices: [0],
      selectedPointIndices: twoFreePts,
    }).blocked,
    false,
  );

  // Selecting fixed vertex 0 alone or with vertex 1 -> BLOCKED with constraintKind: 'fix'
  const fixedOnly = resolveSelectedPolygonPointIndices(sketch, net, [v0.id], [0]);
  assert.deepEqual(fixedOnly, [0]);
  assert.deepEqual(
    checkConstrainedNudgeLock(sketch, {
      isPathEditing: true,
      selectedShapeIndices: [0],
      selectedPointIndices: fixedOnly,
    }),
    { blocked: true, constraintKind: 'fix' },
  );

  const mixedSelection = resolveSelectedPolygonPointIndices(sketch, net, [v0.id, v1.id], [0]);
  assert.deepEqual(mixedSelection, [0, 1]);
  assert.deepEqual(
    checkConstrainedNudgeLock(sketch, {
      isPathEditing: true,
      selectedShapeIndices: [0],
      selectedPointIndices: mixedSelection,
    }),
    { blocked: true, constraintKind: 'fix' },
  );

  // Object mode (whole polygon move) remains blocked when any vertex is fixed
  assert.deepEqual(
    checkConstrainedNudgeLock(sketch, {
      isPathEditing: false,
      selectedShapeIndices: [0],
    }),
    { blocked: true, constraintKind: 'fix' },
  );

  // Verify CanvasVectorNetworkOverlay passes selectedPointIndices in Path Edit nudge branch
  const overlaySrc = readFileSync(path.join(STUDIO_SRC, 'ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(overlaySrc, /resolveSelectedPolygonPointIndices\(/);
  assert.match(overlaySrc, /selectedPointIndices,\s*\}\);/);
});

test('#278: TnpReviewPopover uses WCAG AA light+dark amber classes (zero unprefixed text-amber-300/400)', () => {
  const src = readFileSync(path.join(STUDIO_SRC, 'ui/TnpReviewPopover.tsx'), 'utf8');
  assert.equal(/(?<!dark:)text-amber-(?:300|400)\b/.test(src), false, 'Must not use unprefixed text-amber-300/400');
  assert.equal(/(?<!dark:)border-amber-400\b/.test(src), false, 'Must not use unprefixed border-amber-400');
  assert.match(src, /text-amber-600 dark:text-amber-400/);
  assert.match(src, /border-amber-600\/40 dark:border-amber-400\/60/);
  assert.match(src, /text-amber-700 dark:text-amber-300/);
  assert.match(src, /text-amber-700 dark:text-amber-400/);
});

test('#279: Manual TNP rebind/re-pick clears pending rematched receipts and reverts cleanly in 1 Undo step', () => {
  const base = starterDoc();
  const filletIdx = base.nodes.length;
  const docWithNeedsReview: StudioDoc = {
    ...base,
    nodes: [
      ...base.nodes,
      {
        kind: 'fillet',
        parent: { node: 1 },
        edges: ['e_old'],
        radius: 1.5,
        held: true,
        suppressed: true,
      } as unknown as StudioDoc['nodes'][number],
    ],
  };

  // Single-commit Undo stack mirroring Studio commit()
  const undoStack: StudioDoc[] = [docWithNeedsReview];
  const rebound = applyTnpCandidateRebind(
    docWithNeedsReview,
    { node: filletIdx, originalRef: 'e_old', status: 'needs-review', resolvedRef: null },
    'e_new',
  );
  undoStack.push(rebound);

  // Rebind succeeded, cleared held/suppressed, and left ZERO pending auto-healed receipts
  const reboundNode = rebound.nodes[filletIdx] as unknown as {
    edges: string[];
    rematched?: Record<string, string>;
    held?: boolean;
    suppressed?: boolean;
  };
  assert.deepEqual(reboundNode.edges, ['e_new']);
  assert.equal(reboundNode.rematched, undefined);
  assert.equal(reboundNode.held, undefined);
  assert.equal(reboundNode.suppressed, undefined);
  assert.deepEqual(
    extractPendingAutoHealedItemsFromDoc(rebound),
    [],
    'extractPendingAutoHealedItemsFromDoc must return [] after explicit manual rebind so popover stays closed',
  );

  // 1-step Undo immediately restores original pre-rebind document
  undoStack.pop();
  const afterSingleUndo = undoStack[undoStack.length - 1]!;
  assert.deepEqual((afterSingleUndo.nodes[filletIdx] as unknown as { edges: string[] }).edges, ['e_old']);

  // Also verify auto-healed -> manual Re-pick clears the previous auto-healed receipt
  const autoHealedDoc = preserveAutoHealedRematchReceipts(
    {
      ...base,
      nodes: [
        ...base.nodes,
        { kind: 'fillet', parent: { node: 1 }, edges: ['e_auto'], radius: 1.5 } as unknown as StudioDoc['nodes'][number],
      ],
    },
    [
      {
        id: `${filletIdx}:edge:e_old`,
        node: filletIdx,
        kind: 'edge',
        originalRef: 'e_old',
        status: 'auto-healed',
        resolvedRef: 'e_auto',
        layer: 'L3-topokey-v2',
        confidence: 0.9,
        margin: 0.3,
        candidates: ['e_auto', 'e_manual'],
        reason: 'auto',
      },
    ],
  );
  assert.equal(extractPendingAutoHealedItemsFromDoc(autoHealedDoc).length, 1);

  const repicked = applyTnpCandidateRebind(
    autoHealedDoc,
    { node: filletIdx, originalRef: 'e_old', status: 'auto-healed', resolvedRef: 'e_auto' },
    'e_manual',
  );
  assert.deepEqual((repicked.nodes[filletIdx] as unknown as { edges: string[] }).edges, ['e_manual']);
  assert.deepEqual(extractPendingAutoHealedItemsFromDoc(repicked), []);
});
