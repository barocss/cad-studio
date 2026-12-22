import assert from 'node:assert/strict';
import test from 'node:test';
import type { BrepProjection } from '@barocss/cad';
import { emptyDoc, rectanglePart, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import {
  layoutSheet,
  toSheet,
  type DrawingDimension,
  type DrawingSettings,
  type DrawingViews,
} from '@barocss/cad-model/drawing';
import { evaluateDoc, type EvalResult } from '@barocss/cad-model/engine';
import { MeshSender } from '@barocss/cad-model/engine/meshWire';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { EngineClient } from '../src/engine/client';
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
import { applyAdaptiveConstraintWithConflictCheck } from '../src/sketch/constraintContextBar';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';
import { resolveBooleanTargetIndices } from '../src/sketch/vectorNetworkSketch';
import { capAndClampAutoDimensions } from '../src/ui/drawing/drawingAutoDimFit';
import {
  BOTTOM_ROW_STACK_HYSTERESIS_PX,
  computeBottomRowLayout,
} from '../src/ui/useBottomRow';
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

// ============================================================================
// Invariant 5 (Area #4A): `EngineClient` Bounded LRU Evaluation Cache
// Mirrors `StudioCacheDofAndDrawing.antt`:
//   lru_init_bounded, lru_hit_preserves_size, lru_hit_bounded,
//   lru_insert_bounded, lru_insert_grows_below_cap, lru_insert_evicts_at_cap,
//   lru_retire_empties, lru_retire_bounded
// ============================================================================

const LRU_SAMPLE_EVAL = evaluateDoc(rectanglePart(10, 10, 10), 1);
assert.ok(LRU_SAMPLE_EVAL.ok && LRU_SAMPLE_EVAL.bodies.length > 0);
const LRU_SAMPLE_BODY = LRU_SAMPLE_EVAL.bodies[0]!;

class FakeLruEvalWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault(): void }) => unknown) | null = null;
  onmessageerror: ((event: object) => unknown) | null = null;
  sent: Array<Record<string, unknown>> = [];
  terminated = 0;
  private sender = new MeshSender();

  postMessage(message: Record<string, unknown>) {
    this.sent.push(message);
  }

  terminate() {
    this.terminated++;
  }

  replyEvaluate(reqId: number, revision: number, bodyKey: string) {
    const raw: EvalResult = {
      ok: true,
      revision,
      wallTime: 0.25,
      bodies: [{ ...LRU_SAMPLE_BODY, key: bodyKey }],
    };
    const packed = this.sender.pack('evaluate', raw);
    this.onmessage?.({ data: { id: reqId, result: packed.result, nativeMass: [] } });
  }
}

test('AnTT Invariant 5: EngineClient LRU cache maintains bounded occupancy, hit invariance, eviction, and retire clear', async () => {
  const cap = 3;
  const workers: FakeLruEvalWorker[] = [];
  const client = new EngineClient({
    evalCacheSize: cap,
    createWorker: () => {
      const w = new FakeLruEvalWorker();
      workers.push(w);
      return w as unknown as Worker;
    },
  });

  try {
    const docs: StudioDoc[] = Array.from({ length: 6 }, (_, i) => rectanglePart(10 + i * 5, 10, 10));
    const countCached = (): number => docs.filter((d, idx) => client.tryCachedEvaluate(d, 1000 + idx) !== null).length;

    // 1. lru_init_bounded: empty cache has 0 <= cap
    assert.equal(countCached(), 0);

    let rev = 1;
    const evalMiss = async (docIdx: number) => {
      const wBefore = workers.at(-1)?.sent.length ?? 0;
      const p = client.evaluate(docs[docIdx]!, rev);
      const w = workers.at(-1)!;
      assert.equal(w.sent.length, wBefore + 1, `doc ${docIdx} must miss cache and invoke worker`);
      w.replyEvaluate(w.sent.at(-1)!.id as number, rev, `body-${docIdx}`);
      const res = await p;
      assert.ok(res && res.ok);
      rev++;
    };

    // 2. lru_insert_grows_below_cap: 0 -> 1 -> 2 -> 3
    await evalMiss(0);
    assert.equal(countCached(), 1);
    await evalMiss(1);
    assert.equal(countCached(), 2);
    await evalMiss(2);
    assert.equal(countCached(), 3);

    // 3. lru_hit_preserves_size & lru_hit_bounded: hitting doc 0 promotes it to MRU with 0 worker msgs
    //    (Note: do not probe all keys via countCached before evalMiss(3), as tryCachedEvaluate promotes hits.)
    const sentBeforeHit = workers[0]!.sent.length;
    const hit0 = await client.evaluate(docs[0]!, rev++);
    assert.ok(hit0 && hit0.ok && hit0.bodies[0]?.key === 'body-0');
    assert.equal(workers[0]!.sent.length, sentBeforeHit, 'cache hit must not invoke worker');

    // 4. lru_insert_evicts_at_cap & lru_insert_bounded: inserting docs 3, 4, 5 always keeps size == cap
    //    (doc 1 was LRU after touching doc 0, so inserting doc 3 evicts doc 1)
    await evalMiss(3);
    assert.equal(client.tryCachedEvaluate(docs[1]!, 2001), null, 'LRU entry (doc 1) must be evicted');
    assert.equal(countCached(), cap, 'eviction at capacity must keep occupancy == cap');
    await evalMiss(4);
    assert.equal(countCached(), cap, 'occupancy must remain bounded by cap');
    await evalMiss(5);
    assert.equal(countCached(), cap, 'occupancy must remain bounded by cap');

    // 5. lru_retire_empties & lru_retire_bounded: restart() retires worker and clears cache to 0
    assert.equal(client.restart(), true);
    assert.equal(countCached(), 0, 'retire() via restart() must empty LRU cache');
  } finally {
    client.dispose();
  }
});

// ============================================================================
// Invariant 6 (Area #4B): History Bar Stacking Hysteresis Anti-Oscillation
// Mirrors `StudioCacheDofAndDrawing.antt`:
//   hysteresis_deadband_preserves_state, hysteresis_below_threshold_stacks,
//   hysteresis_above_unstack_unstacks
// ============================================================================

test('AnTT Invariant 6: computeBottomRowLayout deadband preserves stacked state and prevents oscillation', () => {
  const strip = 0;
  const left = 72;
  const cornerWidth = 400;
  const gaps = 36;
  const natural = 320; // T = max(HISTORY_MIN=280, 320) = 320
  const T = natural;
  const H = BOTTOM_ROW_STACK_HYSTERESIS_PX; // 24

  // Helper: convert desired available width `W` into `stage` width
  const stageForAvailable = (w: number) => w + strip + left + cornerWidth + gaps;

  // 1. Deadband [T, T + H - 1]: preserves both stacked=true and stacked=false
  for (let w = T; w < T + H; w++) {
    const fromStacked = computeBottomRowLayout(true, stageForAvailable(w), strip, left, cornerWidth, natural);
    const fromUnstacked = computeBottomRowLayout(false, stageForAvailable(w), strip, left, cornerWidth, natural);
    assert.equal(fromStacked.stacked, true, `deadband W=${w} must keep stacked=true`);
    assert.equal(fromUnstacked.stacked, false, `deadband W=${w} must keep stacked=false`);
  }

  // 2. Below threshold (W < T): always stacks regardless of prevStacked
  for (let w = T - 40; w < T; w++) {
    assert.equal(
      computeBottomRowLayout(true, stageForAvailable(w), strip, left, cornerWidth, natural).stacked,
      true,
      `below threshold W=${w} must stack from stacked`,
    );
    assert.equal(
      computeBottomRowLayout(false, stageForAvailable(w), strip, left, cornerWidth, natural).stacked,
      true,
      `below threshold W=${w} must stack from unstacked`,
    );
  }

  // 3. At or above unstack threshold (W >= T + H): always unstacks regardless of prevStacked
  for (let w = T + H; w <= T + H + 40; w++) {
    assert.equal(
      computeBottomRowLayout(true, stageForAvailable(w), strip, left, cornerWidth, natural).stacked,
      false,
      `above unstack W=${w} must unstack from stacked`,
    );
    assert.equal(
      computeBottomRowLayout(false, stageForAvailable(w), strip, left, cornerWidth, natural).stacked,
      false,
      `above unstack W=${w} must unstack from unstacked`,
    );
  }
});

// ============================================================================
// Invariant 7 (Area #5A): 2D Sketch DOF Non-Increasing Monotonicity
// Mirrors `StudioCacheDofAndDrawing.antt`:
//   dof_constraint_non_increasing, dof_constraint_saturates_zero,
//   dof_constraint_strict_decrease, dof_constraint_exact_conservation
// ============================================================================

test('AnTT Invariant 7: computeSketchDofReport decreases monotonically without underflow on H / V / Fix constraints', () => {
  const plane = xyPlane();

  // Case A: Open diagonal line (4 DOF) -> Horizontal (H) -> Fix (0 DOF)
  const openLineSketch: SketchState = {
    plane,
    tool: 'select',
    shape: { kind: 'polygon', points: [[0, 0], [34.64, 20]], closed: false },
    base: null,
    picked: [],
  };

  const dofLine0 = computeSketchDofReport(openLineSketch);
  assert.ok(dofLine0 && dofLine0.dof > 0, `open line must start under-constrained, got ${dofLine0?.dof}`);

  const afterH = applyAdaptiveConstraintWithConflictCheck(openLineSketch, 'horizontal', { selectedShapeIndices: [0] });
  assert.equal(afterH.ok, true, `openLine H failed: ${!afterH.ok ? JSON.stringify(afterH) : ''}`);
  assert.ok(afterH.ok);
  const dofLineH = computeSketchDofReport(afterH.next);
  assert.ok(dofLineH !== null);
  assert.ok(dofLineH.dof >= 0, 'DOF must never underflow below 0');
  assert.ok(dofLineH.dof <= dofLine0.dof, `H constraint must not increase DOF (${dofLineH.dof} <= ${dofLine0.dof})`);
  assert.ok(dofLineH.dof < dofLine0.dof, `H constraint on free line must strictly reduce DOF (${dofLineH.dof} < ${dofLine0.dof})`);

  const afterFixLine = applyAdaptiveConstraintWithConflictCheck(afterH.next, 'fix', { selectedShapeIndices: [0] });
  assert.equal(afterFixLine.ok, true, `openLine Fix failed: ${!afterFixLine.ok ? JSON.stringify(afterFixLine) : ''}`);
  assert.ok(afterFixLine.ok);
  const dofLineFix = computeSketchDofReport(afterFixLine.next);
  assert.ok(dofLineFix !== null);
  assert.ok(dofLineFix.dof >= 0, 'DOF must never underflow below 0');
  assert.ok(dofLineFix.dof <= dofLineH.dof, `Fix constraint must not increase DOF (${dofLineFix.dof} <= ${dofLineH.dof})`);
  assert.equal(dofLineFix.dof, 0, 'Fixing both endpoints of a line must saturate DOF to 0');

  // Case B: Closed tilted quad -> H on edge 0 -> V on edge 1 -> Fix vertex 0
  const quadPoly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [40, 2], [42, 24], [1, 23]],
    closed: true,
  };
  let quadSketch: SketchState = {
    plane,
    tool: 'select',
    shape: quadPoly,
    base: null,
    picked: [{ kind: 'edge', i: 0 }],
  };
  const dofQuad0 = computeSketchDofReport(quadSketch)!;
  assert.ok(dofQuad0.dof > 0);

  const qAfterH = applyAdaptiveConstraintWithConflictCheck(quadSketch, 'horizontal');
  assert.equal(qAfterH.ok, true, `quad H failed: ${!qAfterH.ok ? JSON.stringify(qAfterH) : ''}`);
  assert.ok(qAfterH.ok);
  const dofQuadH = computeSketchDofReport(qAfterH.next)!;
  assert.ok(dofQuadH.dof >= 0 && dofQuadH.dof <= dofQuad0.dof, 'quad H must be non-increasing');

  quadSketch = { ...qAfterH.next, picked: [{ kind: 'edge', i: 1 }] };
  const qAfterV = applyAdaptiveConstraintWithConflictCheck(quadSketch, 'vertical');
  assert.equal(qAfterV.ok, true, `quad V failed: ${!qAfterV.ok ? JSON.stringify(qAfterV) : ''}`);
  assert.ok(qAfterV.ok);
  const dofQuadV = computeSketchDofReport(qAfterV.next)!;
  assert.ok(dofQuadV.dof >= 0 && dofQuadV.dof <= dofQuadH.dof, 'quad V must be non-increasing');

  quadSketch = { ...qAfterV.next, picked: [{ kind: 'point', i: 2 }] };
  const qAfterFix = applyAdaptiveConstraintWithConflictCheck(quadSketch, 'fix');
  assert.equal(qAfterFix.ok, true, `quad Fix failed: ${!qAfterFix.ok ? JSON.stringify(qAfterFix) : ''}`);
  assert.ok(qAfterFix.ok);
  const dofQuadFix = computeSketchDofReport(qAfterFix.next)!;
  assert.ok(dofQuadFix.dof >= 0 && dofQuadFix.dof <= dofQuadV.dof, 'quad Fix must be non-increasing');
  assert.ok(dofQuadFix.dof < dofQuad0.dof, 'cumulative H + V + Fix must strictly reduce quad DOF');
});

// ============================================================================
// Invariant 8 (Area #5B): 2D Drawing Auto-Dim Row Cap & Sheet Border Clamping
// Mirrors `StudioCacheDofAndDrawing.antt`:
//   auto_dim_cap_le_max, auto_dim_cap_le_raw, auto_dim_cap_preserves_within_limit,
//   sheet_clamp_ge_lo, sheet_clamp_le_hi, sheet_clamp_preserves_in_bounds
// ============================================================================

function makeDrawingProjection(w: number, h: number): BrepProjection {
  return {
    view: 'front',
    min: [0, 0],
    max: [w, h],
    edges: [],
    curves: [],
    faces: [],
  } as unknown as BrepProjection;
}

function makeDrawingViews(lengthX: number, heightY: number, depthZ: number): DrawingViews {
  return {
    front: makeDrawingProjection(lengthX, heightY),
    top: makeDrawingProjection(lengthX, depthZ),
    right: makeDrawingProjection(depthZ, heightY),
    iso: makeDrawingProjection(Math.max(lengthX, depthZ), Math.max(heightY, depthZ)),
  } as unknown as DrawingViews;
}

function makeAutoLinearDim(
  id: string,
  view: 'front' | 'top' | 'right',
  orient: 'horizontal' | 'vertical',
  a: [number, number],
  b: [number, number],
  place: [number, number],
): DrawingDimension {
  return {
    id,
    kind: 'linear',
    view,
    orient,
    a: { kind: 'point', at: a },
    b: { kind: 'point', at: b },
    place,
    auto: true,
  } as unknown as DrawingDimension;
}

test('AnTT Invariant 8: capAndClampAutoDimensions enforces row cap <= 4 and printable border clamping across raw counts', () => {
  const views = makeDrawingViews(180, 40, 30);

  for (const rawCount of [1, 3, 4, 8, 15]) {
    const dims: DrawingDimension[] = [];
    for (let i = 0; i < rawCount; i++) {
      // Deliberately place anchors far outside the sheet border to exercise border clamping
      dims.push(
        makeAutoLinearDim(
          `auto-h-${i}`,
          'front',
          'horizontal',
          [i * 4, 40],
          [180 - i * 3, 40],
          [90 + (i % 2 === 0 ? 400 : -400), 40 + (12 + i * 18) * 3],
        ),
      );
    }
    const settings: DrawingSettings = {
      sheet: 'A4',
      projection: 'third',
      scale: 0.5,
      dimensions: dims,
    } as DrawingSettings;

    const result = capAndClampAutoDimensions(settings, views, []);
    const surviving = result.settings.dimensions.filter(d => d.auto);

    // Row cap invariants: surviving <= 4 and surviving <= rawCount
    assert.ok(surviving.length <= 4, `raw=${rawCount}: surviving ${surviving.length} must be <= 4`);
    assert.ok(surviving.length <= rawCount, `raw=${rawCount}: surviving ${surviving.length} must be <= rawCount`);

    // Border clamping invariants: lo <= clamped <= hi on both axes
    const layout = layoutSheet(views, result.settings);
    const [fx0, fy0, fx1, fy1] = layout.frame;
    for (const dim of surviving) {
      if ('place' in dim && Array.isArray(dim.place)) {
        const [sx, sy] = toSheet(layout.views.front, dim.place);
        assert.ok(sx >= fx0 && sx <= fx1, `raw=${rawCount}: sx=${sx} must stay in [${fx0}, ${fx1}]`);
        assert.ok(sy >= fy0 && sy <= fy1, `raw=${rawCount}: sy=${sy} must stay in [${fy0}, ${fy1}]`);
      }
    }
  }
});
