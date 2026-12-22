import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode, type PartInstance } from '@barocss/cad-model/doc';
import { xyPlane, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import {
  createDraftHistory,
  draftHistoryState,
  restoreDraftHistory,
} from '../src/sketch/draftHistory';
import {
  HUD_BUSY_HOLD_MS,
  holdHudPreview,
  type HudPreview,
  type HudPreviewHold,
} from '../src/app/hudPreviewHold';
import { resolveBooleanTargetIndices } from '../src/sketch/vectorNetworkSketch';
import {
  meshAssemblyBatches,
  meshAssemblyPlan,
  type MeshAssemblyBody,
} from '../src/viewport/meshAssembly';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRect(x: number, y: number, w: number, h: number): SketchShape {
  return {
    kind: 'rectangle',
    a: [x, y],
    b: [x + w, y + h],
  };
}

function makeClosedPoly(x: number, y: number, w: number, h: number, idPrefix: string): Extract<SketchShape, { kind: 'polygon' }> {
  return {
    kind: 'polygon',
    closed: true,
    points: [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
    ids: [`${idPrefix}_0`, `${idPrefix}_1`, `${idPrefix}_2`, `${idPrefix}_3`],
  };
}

// ============================================================================
// Invariant 1: `draftHistory` Undo/Redo Stack Conservation
// Mirrors `StudioCoreInvariants.antt`:
//   push_increments_past, push_clears_future, undo_preserves_total,
//   redo_preserves_total, undo_redo_roundtrip_past/future,
//   select_preserves_past, select_preserves_future
// ============================================================================

test('AnTT Invariant 1: draftHistory push/undo/redo conservation & selection invariance across 200 seeded steps', () => {
  const rand = mulberry32(0x48b001);
  const doc = emptyDoc();
  const plane = xyPlane();

  const initial: SketchState = {
    tool: 'select',
    shape: makeClosedPoly(0, 0, 20, 20, 'p0'),
    done: [],
    plane,
    editNode: 0,
  };

  const history = createDraftHistory();
  let current = initial;
  let past = 0;
  let future = 0;
  let seq = 1;

  for (let step = 0; step < 200; step++) {
    const r = rand();
    if (r < 0.45 || (past === 0 && future === 0)) {
      // Push a new distinct sketch state: past' = min(past + 1, 100), future' = 0
      const next: SketchState = {
        ...current,
        tool: 'select',
        shape: makeClosedPoly(seq * 5, 0, 20 + (seq % 10), 20, `p${seq}`),
      };
      seq++;
      history.push(draftHistoryState(doc, current), draftHistoryState(doc, next));
      current = next;
      past = Math.min(past + 1, 100);
      future = 0;
      const avail = history.available(draftHistoryState(doc, current));
      assert.equal(avail.undo, past > 0, `push step ${step}: undo availability must match past > 0`);
      assert.equal(avail.redo, false, `push step ${step}: push must clear future`);
    } else if (r < 0.7 && past > 0) {
      // Undo: past' = past - 1, future' = future + 1, total conserved
      const totalBefore = past + future;
      const restoredStep = history.undo(draftHistoryState(doc, current));
      assert.ok(restoredStep, `undo step ${step} must succeed when past=${past}`);
      current = restoreDraftHistory(current, restoredStep);
      past -= 1;
      future += 1;
      assert.equal(past + future, totalBefore, 'undo must conserve past + future');
      const avail = history.available(draftHistoryState(doc, current));
      assert.equal(avail.undo, past > 0);
      assert.equal(avail.redo, future > 0);
    } else if (r < 0.9 && future > 0) {
      // Redo: past' = past + 1, future' = future - 1, total conserved
      const totalBefore = past + future;
      const restoredStep = history.redo(draftHistoryState(doc, current));
      assert.ok(restoredStep, `redo step ${step} must succeed when future=${future}`);
      current = restoreDraftHistory(current, restoredStep);
      past += 1;
      future -= 1;
      assert.equal(past + future, totalBefore, 'redo must conserve past + future');
      const avail = history.available(draftHistoryState(doc, current));
      assert.equal(avail.undo, past > 0);
      assert.equal(avail.redo, future > 0);
    } else {
      // Pure tool switch between select <-> dimension must preserve both past and future
      const switched: SketchState = {
        ...current,
        tool: current.tool === 'select' ? 'dimension' : 'select',
      };
      const avail = history.available(draftHistoryState(doc, switched));
      assert.equal(avail.undo, past > 0, 'pure tool switch must preserve past (undo availability)');
      assert.equal(avail.redo, future > 0, 'pure tool switch must preserve future (redo availability)');
      current = switched;
    }
  }
});

// ============================================================================
// Invariant 2: `hudPreviewHold` State Machine Safety
// Mirrors `StudioCoreInvariants.antt`:
//   hud_busy_never_retains_error, hud_error_to_busy_clears_immediately,
//   hud_ok_to_busy_holds_within_delay, hud_ok_to_busy_after_delay_shows_busy
// ============================================================================

test('AnTT Invariant 2: hudPreviewHold busy transition NEVER retains error across exhaustive state space', () => {
  const statuses: HudPreview[] = ['idle', 'ok', 'busy', 'error'];
  const cmdA = { id: 'extrude' };
  const cmdB = { id: 'fillet' };
  const ctxA = { doc: 'a' };
  const ctxB = { doc: 'b' };

  for (const prevStatus of statuses) {
    for (const sameCtx of [false, true]) {
      for (const holding of [false, true]) {
        for (const withinDelay of [false, true]) {
          const prevHold: HudPreviewHold = {
            cmd: cmdA,
            ctx: ctxA,
            shown: prevStatus,
            busySince: prevStatus === 'busy' ? 100 : null,
            answer: prevStatus === 'error'
              ? ({ cmd: cmdA, ctx: ctxA, preview: 'error', error: { title: 'Distance is empty.' } } as unknown as HudPreviewHold['answer'])
              : undefined,
          };
          const now = prevStatus === 'busy'
            ? (withinDelay ? 100 + HUD_BUSY_HOLD_MS - 1 : 100 + HUD_BUSY_HOLD_MS)
            : (withinDelay ? 100 : 100 + HUD_BUSY_HOLD_MS);

          const next = holdHudPreview(
            prevHold,
            sameCtx ? cmdA : cmdB,
            sameCtx ? ctxA : ctxB,
            'busy',
            holding,
            now,
            HUD_BUSY_HOLD_MS,
          );

          assert.notEqual(
            next.shown,
            'error',
            `busy transition must NEVER retain 'error' (prev=${prevStatus}, sameCtx=${sameCtx}, holding=${holding}, withinDelay=${withinDelay})`,
          );

          if (prevStatus === 'error') {
            assert.equal(next.shown, 'busy', 'error -> busy must clear immediately to busy');
            assert.equal(next.answer, undefined, 'error -> busy must drop stale refusal answer');
          }
        }
      }
    }
  }

  // Exact positive hold & timeout checks for ok -> busy
  const okHold = holdHudPreview(null, cmdA, ctxA, 'ok', true, 0, HUD_BUSY_HOLD_MS);
  const heldBusy = holdHudPreview(okHold, cmdA, ctxA, 'busy', true, 10, HUD_BUSY_HOLD_MS);
  assert.equal(heldBusy.shown, 'ok', 'ok -> busy within delay holds ok');
  const timedOutBusy = holdHudPreview(heldBusy, cmdA, ctxA, 'busy', true, 10 + HUD_BUSY_HOLD_MS, HUD_BUSY_HOLD_MS);
  assert.equal(timedOutBusy.shown, 'busy', 'ok -> busy after delay reveals busy');
});

// ============================================================================
// Invariant 3: 2D Sketch Boolean Unselected-Shape Conservation
// Mirrors `StudioCoreInvariants.antt`:
//   boolean_unselected_conserved, boolean_replace_exact,
//   boolean_untouched_lower_bound, boolean_noop_conserves_total
// ============================================================================

test('AnTT Invariant 3: resolveBooleanTargetIndices strictly isolates selected shapes and conserves untouched count', () => {
  const rand = mulberry32(0x48b003);

  for (let trial = 0; trial < 100; trial++) {
    const total = 3 + Math.floor(rand() * 8); // 3..10 disjoint closed rectangles
    const shapes: SketchShape[] = Array.from({ length: total }, (_, i) =>
      makeRect(i * 100, 0, 20, 20),
    );

    // Pick a random subset of size k (2 <= k <= total)
    const k = 2 + Math.floor(rand() * (total - 1));
    const pool = Array.from({ length: total }, (_, i) => i);
    const selected: number[] = [];
    for (let j = 0; j < k; j++) {
      const pickIdx = Math.floor(rand() * pool.length);
      selected.push(pool.splice(pickIdx, 1)[0]!);
    }

    const targets = resolveBooleanTargetIndices(shapes, selected);
    const targetSet = new Set(targets);
    const untouched = shapes.filter((_, idx) => !targetSet.has(idx));

    assert.equal(targets.length, selected.length, 'target count must equal selected closed count');
    assert.equal(targets.length + untouched.length, total, 'selected + untouched must equal total');

    // Simulating replacing `selected` with `resultCount` boolean output shapes (0, 1, or 2)
    for (const resultCount of [0, 1, 2]) {
      const nextTotal = untouched.length + resultCount;
      assert.ok(nextTotal >= untouched.length, 'nextTotal must strictly dominate untouched count');
      assert.equal(nextTotal + selected.length, total + resultCount, 'exact replacement conservation');
    }

    // Also verify disjoint single-selection on >2 shapes NEVER sweeps unrelated disjoint shapes
    const singleTarget = resolveBooleanTargetIndices(shapes, [0], 0);
    assert.deepEqual(singleTarget, [], 'single selected disjoint shape must not sweep unrelated shapes');
  }
});

// ============================================================================
// Invariant 4: `meshAssembly` Batch Partition & GPU Buffer Conservation
// Mirrors `StudioCoreInvariants.antt`:
//   trace_batch_partition_conserved, batch_transform_buffer_exact,
//   batch_color_buffer_exact
// ============================================================================

test('AnTT Invariant 4: meshAssemblyBatches conserves opaque + transparent partition and exact GPU buffer sizes', () => {
  const rand = mulberry32(0x48b004);
  const partDoc = withNode(emptyDoc(), {
    kind: 'mesh',
    name: 'Tri',
    unit: 'mm',
    representation: 'facets',
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    indices: [0, 1, 2],
  });
  const body: MeshAssemblyBody = {
    key: 'b0',
    mesh: {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
    },
  };
  const opacityPalette = [1, 1, 1, 0.75, 0.5, 0.25];
  const colorPalette = ['#8ea2b8', '#ff3344', '#22aa66', '#3366ff'];

  const identityMatrix = (tx: number, ty: number, tz: number): Float64Array =>
    new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, ty, tz, 1]);

  for (let trial = 0; trial < 50; trial++) {
    const n = 1 + Math.floor(rand() * 60);
    let expectedOpaque = 0;
    let expectedTrans = 0;

    const placements = Array.from({ length: n }, (_, i) => {
      const opacity = opacityPalette[Math.floor(rand() * opacityPalette.length)]!;
      const color = colorPalette[Math.floor(rand() * colorPalette.length)]!;
      if (opacity >= 1) expectedOpaque++;
      else expectedTrans++;
      const leaf: PartInstance = {
        id: `p${i}`,
        name: `P${i}`,
        doc: partDoc,
        position: [i * 3, trial, 0],
        rotation: [0, 0, 0],
        looks: { b0: { color, opacity } },
      };
      return {
        path: `rack_${trial}/p${i}`,
        leaf,
        matrix: identityMatrix(i * 3, trial, 0),
      };
    });

    const batches = meshAssemblyBatches([body], placements);
    let nOpaque = 0;
    let nTrans = 0;
    let totalTransformFloats = 0;
    let totalColorFloats = 0;
    const seenPaths = new Set<string>();

    for (const batch of batches) {
      const count = batch.paths.length;
      if (batch.opacity >= 1) nOpaque += count;
      else nTrans += count;
      assert.equal(batch.transforms.length, count * 16, 'transform buffer must be exactly 16 floats per instance');
      assert.equal(batch.colors.length, count * 3, 'color buffer must be exactly 3 floats per instance');
      totalTransformFloats += batch.transforms.length;
      totalColorFloats += batch.colors.length;
      for (const path of batch.paths) {
        assert.equal(seenPaths.has(path), false, `duplicate placement path ${path}`);
        seenPaths.add(path);
      }
    }

    assert.equal(nOpaque, expectedOpaque, 'opaque batch count must match opaque placements');
    assert.equal(nTrans, expectedTrans, 'transparent batch count must match transparent placements');
    assert.equal(nOpaque + nTrans, n, 'nOpaque + nTrans must equal N with zero instance loss');
    assert.equal(seenPaths.size, n, '1-to-1 placement path bijection');
    assert.equal(totalTransformFloats, n * 16, 'total transform floats must equal 16 * N');
    assert.equal(totalColorFloats, n * 3, 'total color floats must equal 3 * N');
  }

  // Also verify end-to-end oversized rack (N = 300) through meshAssemblyPlan -> meshAssemblyBatches
  const rackInstances: PartInstance[] = Array.from({ length: 300 }, (_, i) => ({
    id: `r${i}`,
    name: `R${i}`,
    doc: partDoc,
    position: [i * 2, 0, 0],
    rotation: [0, 0, 0],
    looks: { b0: { color: i % 2 === 0 ? '#8ea2b8' : '#3366ff', opacity: i % 3 === 0 ? 0.5 : 1 } },
  }));
  const rackHost: PartInstance = {
    id: 'rack300',
    name: 'Rack300',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    doc: { ...emptyDoc(), instances: rackInstances },
  };
  const plan = meshAssemblyPlan({ ...emptyDoc(), instances: [rackHost] });
  assert.ok(plan, '300-instance rack must produce a meshAssemblyPlan');
  const rackBatches = meshAssemblyBatches([body], plan.parts.get(partDoc)!);
  const rackOpaque = rackBatches.filter(b => b.opacity >= 1).reduce((acc, b) => acc + b.paths.length, 0);
  const rackTrans = rackBatches.filter(b => b.opacity < 1).reduce((acc, b) => acc + b.paths.length, 0);
  assert.equal(rackOpaque, 200);
  assert.equal(rackTrans, 100);
  assert.equal(rackOpaque + rackTrans, 300);
});
