import assert from 'node:assert/strict';
import test from 'node:test';
import type { BrepProjection } from '@barocss/cad';
import { emptyDoc, offsetsAt, rectanglePart, withNode, type PartInstance, type RenderAnimation, type StudioDoc } from '@barocss/cad-model/doc';
import {
  layoutSheet,
  toSheet,
  type DrawingDimension,
  type DrawingSettings,
  type DrawingViews,
} from '@barocss/cad-model/drawing';
import {
  dot,
  evaluateDoc,
  len,
  norm,
  sub,
  type EvalResult,
  type Vec3,
} from '@barocss/cad-model/engine';
import { measureBetween } from '@barocss/cad-model/app';
import { MeshSender } from '@barocss/cad-model/engine/meshWire';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { EngineClient } from '../src/engine/client';
import {
  buildCamPlaybackTelemetrySchedule,
  computeCamRemainingTime,
  evaluateCamLoadStatus,
  evaluateCamTelemetryAtProgress,
} from '../src/cam/camPlaybackTelemetry';
import {
  addCamOperation,
  createDefaultCamOperations,
  runCamOperationPipeline,
  toggleCamOperation,
} from '../src/ui/camOperationsModel';
import {
  clampSeesawStroke,
  computeSeesawRockerAngles,
  computeSeesawUnloadedAngle,
  solveSeesawBendingCycle,
} from '../src/ui/seesawBendingModel';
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
import {
  applyMultiVertexCornerRadius,
  computeVertexCornerHandles,
  extractSketchOuterBoundary,
  resolveBooleanTargetIndices,
  resolveCornerDragTargetIndices,
} from '../src/sketch/vectorNetworkSketch';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';
import { shouldShowSketchDimensionChip } from '../src/viewport/sketchOverlay';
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
import {
  hasCrossedPullOutDeadzone,
  resolveSketchPullOutOrientation,
  SKETCH_PULLOUT_DEADZONE_PX,
} from '../src/viewport/sketchDimensionPullOut';
import {
  computeMeasure3dPullOutOffset,
  MEASURE_3D_PULLOUT_DEADZONE_PX,
} from '../src/viewport/dimension3dPullOut';
import {
  addPinnedMeasureDimension,
  updatePinnedMeasureOffset,
} from '../src/app/pinnedMeasureDimensions';
import { captureMeasureTarget } from '../src/app/measureTargets';
import {
  deriveFeaPersistenceSnapshot,
  getSimulatePanelSession,
  patchSimulatePanelSession,
  resetSimulateAdvancedResults,
  resetSimulatePanelSession,
  resolveScopedAdvancedResults,
  stepFeaDocReset,
  stepFeaSetupMutation,
  stepFeaWorkspaceRoundtrip,
} from '../src/app/workspacePanelSession';
import {
  advanceSimulationTime,
  PLAYBACK_TIME_SCALES,
  shouldShowTimeScaleBadge,
} from '../src/viewport/playbackTimeScale';
import {
  classifyMetricRangeStatus,
  evaluatePlaybackMetrics,
} from '../src/viewport/playbackMetricOverlay';
import {
  addTrackKeyframe,
  clampExplodeFactor,
  clampTimelineTime,
  createDefaultAssemblyTimeline,
  deserializeAssemblyTimeline,
  sampleAssemblyTimelineAt,
  serializeAssemblyTimeline,
} from '../src/viewport/assemblyTimelineController';
import {
  evaluateReferenceClearance,
  filterDesignBodiesForBomAndExport,
  guardGhostReferenceMutation,
  isLockedGhostReference,
  pinImportedAsGhostReference,
  unpinGhostReference,
} from '../src/assembly/ghostReferenceWorkflow';
import {
  clampDynamicsCursor,
  isContactActiveAtTime,
  jumpToDynamicsEvent,
  runAssemblyDynamicsSimulation,
} from '../src/ui/dynamicsPlaybackModel';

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

// ============================================================================
// Invariant 9 (Area #6A): Pointer Deadzone Zero-Drift Guarantee
// Mirrors `StudioPullOutDimensions.antt`:
//   deadzone_zero_dist_stays_click, deadzone_below_threshold_stays_click,
//   deadzone_at_or_above_threshold_drags, deadzone_monotonic
// ============================================================================

test('AnTT Invariant 9: hasCrossedPullOutDeadzone enforces zero-drift click threshold and monotonicity', () => {
  const rand = mulberry32(0x59b001);
  const deadzones = [1, 3, SKETCH_PULLOUT_DEADZONE_PX, 4, 8];

  for (const dz of deadzones) {
    // 1. deadzone_zero_dist_stays_click: (0, 0) displacement never drags
    assert.equal(hasCrossedPullOutDeadzone([120, 240], [120, 240], dz), false, `zero displacement must stay click for dz=${dz}`);

    // 2. deadzone_below_threshold_stays_click & deadzone_at_or_above_threshold_drags
    assert.equal(hasCrossedPullOutDeadzone([0, 0], [dz - 1e-4, 0], dz), false, `below dz=${dz} must stay click`);
    assert.equal(hasCrossedPullOutDeadzone([0, 0], [dz, 0], dz), true, `at dz=${dz} must activate drag`);
    assert.equal(hasCrossedPullOutDeadzone([0, 0], [0, dz + 1], dz), true, `above dz=${dz} must activate drag`);

    // 3. deadzone_monotonic: increasing radial distance along random angles never flips true -> false
    for (let trial = 0; trial < 30; trial++) {
      const sx = rand() * 500;
      const sy = rand() * 500;
      const angle = rand() * Math.PI * 2;
      let prev = false;
      for (const frac of [0, 0.25, 0.5, 0.99, 1.0, 1.01, 2.0, 10.0]) {
        const r = dz * frac;
        const crossed = hasCrossedPullOutDeadzone(
          [sx, sy],
          [sx + Math.cos(angle) * r, sy + Math.sin(angle) * r],
          dz,
        );
        if (prev) {
          assert.equal(crossed, true, `deadzone must be monotonic (dz=${dz}, frac=${frac})`);
        }
        prev = crossed;
      }
    }
  }

  // Non-finite pointer coordinates must safely stay click
  assert.equal(hasCrossedPullOutDeadzone([0, 0], [Number.NaN, 10]), false);
  assert.equal(hasCrossedPullOutDeadzone([0, 0], [10, Number.POSITIVE_INFINITY]), false);
});

// ============================================================================
// Invariant 10 (Area #6B): 2D Diagonal Pull-Out Orientation Classification
// Mirrors `StudioPullOutDimensions.antt`:
//   orient_disabled_switch_stays_aligned, orient_horizontal_edge_stays_aligned,
//   orient_vertical_edge_stays_aligned, orient_diagonal_dominant_x_is_vertical,
//   orient_diagonal_dominant_y_is_horizontal, orient_diagonal_band_is_aligned
// ============================================================================

test('AnTT Invariant 10: resolveSketchPullOutOrientation deterministically classifies horizontal, vertical, and diagonal edges', () => {
  const rand = mulberry32(0x59b002);

  for (let trial = 0; trial < 40; trial++) {
    const x0 = Math.round(rand() * 100);
    const y0 = Math.round(rand() * 100);
    const w = 10 + Math.round(rand() * 80);
    const h = 10 + Math.round(rand() * 80);
    const x1 = x0 + w;
    const y1 = y0 + h;
    const midX = (x0 + x1) * 0.5;
    const midY = (y0 + y1) * 0.5;

    // 1. orient_horizontal_edge_stays_aligned
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y0], [midX, y0 + 25], true), 'aligned');
    // 2. orient_vertical_edge_stays_aligned
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x0, y1], [x0 + 25, midY], true), 'aligned');
    // 3. orient_disabled_switch_stays_aligned
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [midX, y1 + 30], false), 'aligned');
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [x1 + 30, midY], false), 'aligned');
    // 4. orient_diagonal_dominant_y_is_horizontal (insideX && !insideY -> 'x')
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [midX, y1 + 20], true), 'x');
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [midX, y0 - 20], true), 'x');
    // 5. orient_diagonal_dominant_x_is_vertical (insideY && !insideX -> 'y')
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [x1 + 20, midY], true), 'y');
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [x0 - 20, midY], true), 'y');
    // 6. orient_diagonal_band_is_aligned (both inside or both outside -> 'aligned')
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [midX, midY], true), 'aligned');
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [x1 + 20, y1 + 20], true), 'aligned');
    assert.equal(resolveSketchPullOutOrientation([x0, y0], [x1, y1], [x0 - 20, y0 - 20], true), 'aligned');
  }
});

// ============================================================================
// Invariant 11 (Area #6C): 3D Pull-Out Orthonormal Offset & Pinned Pin Identity
// Mirrors `StudioPullOutDimensions.antt`:
//   pullout_3d_offset_clamped_within_cap, pullout_3d_zero_drag_zero_offset,
//   pullout_3d_offset_preserves_within_cap, driving_dim_target_positive,
//   pinned_offset_roundtrip_preserves_id, pinned_offset_update_preserves_count
// ============================================================================

test('AnTT Invariant 11: computeMeasure3dPullOutOffset clamps offset <= 5000mm with zero-drag invariance and updatePinnedMeasureOffset preserves pin identity & count', () => {
  const a: Vec3 = [0, 0, 0];
  const b: Vec3 = [50, 0, 0];
  const project = (p: Vec3): [number, number] => [300 + p[0] * 4 + p[2] * 2, 300 - p[1] * 4 - p[2] * 2];

  // 1. pullout_3d_zero_drag_zero_offset: zero drag stays unmoved with 0 offset
  const zeroDrag = computeMeasure3dPullOutOffset({
    a,
    b,
    defaultOffsetDir: [0, 1, 0],
    startClient: [300, 300],
    currentClient: [300, 300],
    project,
    deadzonePx: MEASURE_3D_PULLOUT_DEADZONE_PX,
  });
  assert.equal(zeroDrag.moved, false);
  assert.equal(zeroDrag.liftMm, 0);
  assert.deepEqual(zeroDrag.offsetVec, [0, 0, 0]);

  // 2. pullout_3d_offset_clamped_within_cap: extreme screen drag is clamped to MAX_PULL_MM (5000 mm)
  const extremeDrag = computeMeasure3dPullOutOffset({
    a,
    b,
    defaultOffsetDir: [0, 1, 0],
    startClient: [300, 300],
    currentClient: [300, -1e6],
    project,
  });
  assert.equal(extremeDrag.moved, true);
  assert.ok(extremeDrag.liftMm <= 5000 + 1e-6, `liftMm ${extremeDrag.liftMm} must be <= 5000`);
  const segUnit = norm(sub(b, a));
  assert.ok(Math.abs(dot(extremeDrag.offsetVec, segUnit)) < 1e-6, 'clamped offsetVec must remain perpendicular to segment');

  // 3. pinned_offset_roundtrip_preserves_id & pinned_offset_update_preserves_count
  let doc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] }),
    { kind: 'extrude', sketch: 0, height: 20 },
  );
  doc = withNode(
    withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [50, 0], max: [70, 20] }),
    { kind: 'extrude', sketch: 2, height: 20 },
  );
  const evalRes = evaluateDoc(doc, 1);
  assert.ok(evalRes.ok && evalRes.bodies.length === 2);
  const t0 = captureMeasureTarget({ body: 0, face: 0 }, doc, evalRes.bodies[0]!)!;
  const t1 = captureMeasureTarget({ body: 1, face: 0 }, doc, evalRes.bodies[1]!)!;
  const t2 = captureMeasureTarget({ body: 1, face: 1 }, doc, evalRes.bodies[1]!)!;
  const measured01 = measureBetween(evalRes.bodies[0]!.mesh, t0.pick, evalRes.bodies[1]!.mesh, t1.pick);
  const measured02 = measureBetween(evalRes.bodies[0]!.mesh, t0.pick, evalRes.bodies[1]!.mesh, t2.pick);

  const initialPinned = addPinnedMeasureDimension(
    addPinnedMeasureDimension([], { targets: [t0, t1], measured: measured01, offsetVec: [0, 10, 0] }),
    { targets: [t0, t2], measured: measured02, offsetVec: [0, -10, 0] },
  );
  assert.equal(initialPinned.length, 2);
  assert.ok(initialPinned[0]!.valueMm > 0, 'measured driving dimension target must be strictly positive');

  const targetId = initialPinned[0]!.id;
  const newOffset: Vec3 = [0, 24, 8];
  const updated = updatePinnedMeasureOffset(initialPinned, targetId, newOffset);
  assert.equal(updated.length, initialPinned.length, 'updatePinnedMeasureOffset must preserve pin count');
  assert.equal(updated[0]!.id, targetId, 'updatePinnedMeasureOffset must preserve pin id');
  assert.deepEqual(updated[0]!.offsetVec, newOffset, 'updatePinnedMeasureOffset must apply new offsetVec');
  assert.equal(updated[1]!.id, initialPinned[1]!.id, 'sibling pin id must remain unchanged');
  assert.deepEqual(updated[1]!.offsetVec, initialPinned[1]!.offsetVec, 'sibling pin offsetVec must remain unchanged');
  assert.ok(len(updated[0]!.offsetVec!) > 0);
});

// ============================================================================
// Invariant 12 (Area #7A–7C): Wave 61B Dimension Visibility, BFS Monotonicity
// & Outer Boundary Construction-Guide Preservation
// Mirrors `StudioSketchUxInvariants.antt`:
//   dim_driven_always_visible, dim_uncommitted_idle_hidden,
//   dim_uncommitted_drawing_visible, dim_uncommitted_tool_visible,
//   bfs_component_at_least_anchor, bfs_component_bounded_by_total,
//   bfs_expansion_monotonic, outer_extract_preserves_construction,
//   outer_extract_produces_solid, outer_extract_increases_total
// ============================================================================

test('AnTT Invariant 12: Wave 61B dimension visibility predicate, BFS monotonicity, and outer boundary construction preservation', () => {
  // 7A. Exhaustive truth-table verification of `shouldShowSketchDimensionChip`
  for (const isEditing of [false, true]) {
    for (const isDimTool of [false, true]) {
      assert.equal(
        shouldShowSketchDimensionChip(true, isDimTool, isEditing),
        true,
        'dim_driven_always_visible: committed driving dims must always render',
      );
    }
  }
  assert.equal(
    shouldShowSketchDimensionChip(false, false, false),
    false,
    'dim_uncommitted_idle_hidden: uncommitted chips must stay hidden when idle',
  );
  assert.equal(
    shouldShowSketchDimensionChip(false, false, true),
    true,
    'dim_uncommitted_drawing_visible: active inline edit must stay visible',
  );
  assert.equal(
    shouldShowSketchDimensionChip(false, true, false),
    true,
    'dim_uncommitted_tool_visible: Dimension tool (D) must reveal clickable dims',
  );
  assert.equal(
    shouldShowSketchDimensionChip(false, true, true),
    true,
    'dim_uncommitted_tool_visible: Dimension tool + edit must stay visible',
  );

  // 7B. Connected-component BFS cardinality bounds & monotonicity across growing chains
  const disjointD = makeRect(200, 0, 20, 20);
  let prevSize = 0;
  for (let chainLen = 2; chainLen <= 6; chainLen++) {
    const chain: SketchShape[] = Array.from({ length: chainLen }, (_, i) =>
      makeRect(i * 15, 0, 20, 20),
    );
    const allShapes: SketchShape[] = [...chain, disjointD];
    const targets = resolveBooleanTargetIndices(allShapes, [0], 0);
    assert.ok(targets.length >= 1, 'bfs_component_at_least_anchor');
    assert.ok(targets.length <= allShapes.length, 'bfs_component_bounded_by_total');
    assert.equal(targets.length, chainLen, `chain of length ${chainLen} must be discovered in 1 BFS pass`);
    assert.ok(!targets.includes(allShapes.length - 1), 'disjoint rectangle D must remain untouched');
    assert.ok(targets.length >= prevSize, 'bfs_expansion_monotonic');
    prevSize = targets.length;
  }

  // 7C. Outer boundary extraction preserves all construction guides and appends >= 1 solid
  const plane = xyPlane();
  for (let nGuides = 1; nGuides <= 4; nGuides++) {
    const guides: SketchShape[] = Array.from({ length: nGuides }, (_, i) => ({
      kind: 'rectangle' as const,
      a: [i * 15, 0] as [number, number],
      b: [i * 15 + 20, 20] as [number, number],
      construction: true as const,
    }));
    const sketch: SketchState = {
      plane,
      tool: 'select',
      shape: guides[guides.length - 1]!,
      done: guides.slice(0, -1),
      picked: [],
      editDim: null,
    };
    const res = extractSketchOuterBoundary(sketch);
    assert.equal(res.ok, true, `extract from ${nGuides} overlapping construction guides must succeed`);
    if (!res.ok) continue;
    const afterShapes = getSketchShapes(res.next);
    const constructionAfter = afterShapes.filter(sh => Boolean(sh.construction)).length;
    const solidAfter = afterShapes.filter(sh => !sh.construction).length;
    assert.equal(
      constructionAfter,
      nGuides,
      'outer_extract_preserves_construction: all construction guides must remain intact',
    );
    assert.ok(solidAfter >= 1, 'outer_extract_produces_solid: at least 1 solid silhouette must be appended');
    assert.ok(
      afterShapes.length >= nGuides + 1,
      'outer_extract_increases_total: total shape count must grow by at least 1',
    );
  }
});

// ============================================================================
// Invariant 13 (Area #7D): Wave 62B Corner-Radius Clamping & Multi-Corner Target
// Mirrors `StudioSketchUxInvariants.antt`:
//   corner_radius_clamped_le_max, corner_target_alt_is_single,
//   corner_target_empty_sel_is_all, corner_target_multi_sel_is_sel
// ============================================================================

test('AnTT Invariant 13: Wave 62B corner radius clamping & multi-corner target resolution invariants', () => {
  // 1. corner_target_alt_is_single / corner_target_empty_sel_is_all / corner_target_multi_sel_is_sel
  const allHandles = [0, 1, 2, 3, 4, 5];
  for (const dragged of allHandles) {
    assert.deepEqual(
      resolveCornerDragTargetIndices(allHandles, dragged, [], true),
      [dragged],
      'corner_target_alt_is_single: altHeld with empty selection must target only dragged corner',
    );
    assert.deepEqual(
      resolveCornerDragTargetIndices(allHandles, dragged, [0, 1, 2], true),
      [dragged],
      'corner_target_alt_is_single: altHeld with multi selection must target only dragged corner',
    );

    const emptyTargets = resolveCornerDragTargetIndices(allHandles, dragged, [], false);
    assert.equal(
      emptyTargets.length,
      allHandles.length,
      'corner_target_empty_sel_is_all: empty selection without Alt must target all corners',
    );

    for (let selCount = 1; selCount <= allHandles.length; selCount++) {
      const sel = allHandles.slice(0, selCount);
      const draggedInSel = sel[0]!;
      const multiTargets = resolveCornerDragTargetIndices(allHandles, draggedInSel, sel, false);
      assert.equal(
        multiTargets.length,
        selCount,
        `corner_target_multi_sel_is_sel: selCount=${selCount} must target exactly ${selCount} corners`,
      );
    }
  }

  // 2. corner_radius_clamped_le_max: applied corner radius never exceeds geometric maxRadius
  const square = makeClosedPoly(0, 0, 20, 20, 'sq');
  const handles = computeVertexCornerHandles(square, [0, 1, 2, 3], 7);
  assert.equal(handles.length, 4);
  const maxCornerR = handles[0]!.maxRadius;
  for (const reqR of [1, 4, 9, 15, 50]) {
    const res = applyMultiVertexCornerRadius(square, [0, 1, 2, 3], reqR);
    assert.equal(res.ok, true, `applyMultiVertexCornerRadius(reqR=${reqR}) must succeed`);
    if (!res.ok) continue;
    assert.ok(
      res.appliedRadius <= maxCornerR + 1e-2,
      `corner_radius_clamped_le_max: appliedRadius=${res.appliedRadius} must be <= maxCornerR=${maxCornerR}`,
    );
    assert.equal(res.appliedCount, 4, 'all 4 square corners must be filleted simultaneously');
  }
});

// ============================================================================
// Invariant 8: FEA Workspace-Switch Persistence & Staleness (`StudioFeaPersistence.antt`)
// Mirrors:
//   roundtrip_preserves_modal_buckling, mutation_marks_stale_not_silent_wipe,
//   mutation_modal_only_marks_stale, mutation_buckling_only_marks_stale,
//   doc_reset_clears_all_results
// ============================================================================

test('AnTT Invariant 8: FEA workspace round-trip persistence, setup-mutation staleness, and doc-reset isolation', () => {
  // 1. Exhaustive boolean truth table over (hasStatic, hasModal, hasBuckling)
  for (const hasStatic of [false, true]) {
    for (const hasModal of [false, true]) {
      for (const hasBuckling of [false, true]) {
        const fresh = deriveFeaPersistenceSnapshot({
          docGen: 1,
          solvedRev: 4,
          currentRev: 4,
          hasStatic,
          hasModal,
          hasBuckling,
        });
        assert.equal(fresh.stale, false);
        assert.equal(fresh.showStaleNotice, false);

        // roundtrip_preserves_modal_buckling
        const afterRoundtrip = stepFeaWorkspaceRoundtrip(fresh);
        assert.deepEqual(afterRoundtrip, fresh);

        // mutation_marks_stale_not_silent_wipe / modal_only / buckling_only
        const afterMutation = stepFeaSetupMutation(fresh);
        const expectedStale = hasStatic || hasModal || hasBuckling;
        assert.equal(afterMutation.hasStatic, hasStatic);
        assert.equal(afterMutation.hasModal, hasModal);
        assert.equal(afterMutation.hasBuckling, hasBuckling);
        assert.equal(afterMutation.stale, expectedStale);
        assert.equal(afterMutation.showStaleNotice, expectedStale);

        // doc_reset_clears_all_results
        const afterReset = stepFeaDocReset(afterMutation);
        assert.equal(afterReset.docGen, fresh.docGen + 1);
        assert.equal(afterReset.hasStatic, false);
        assert.equal(afterReset.hasModal, false);
        assert.equal(afterReset.hasBuckling, false);
        assert.equal(afterReset.stale, false);
        assert.equal(afterReset.showStaleNotice, false);
      }
    }
  }

  // 2. Real workspacePanelSession store scoping across docGeneration boundaries
  resetSimulatePanelSession();
  patchSimulatePanelSession({
    resultsDocGeneration: 3,
    modalResult: {
      modes: [{ modeIndex: 1, frequencyHz: 1660.0, eigenvalue: 1, normalizedDisplacements: new Float64Array(0) }],
      totalMassGrams: 120.5,
      converged: true,
    } as never,
    modalSolvedSig: 'sig-doc-3',
    bucklingResult: {
      criticalLoadFactor: 60.6,
      staticMaxVonMisesMPa: 12.4,
      modes: [],
    } as never,
    bucklingSolvedSig: 'sig-doc-3-buckling',
  });
  const sameDoc = resolveScopedAdvancedResults(getSimulatePanelSession(), 3);
  assert.ok(sameDoc.modalResult !== null);
  assert.ok(sameDoc.bucklingResult !== null);

  const nextDoc = resolveScopedAdvancedResults(getSimulatePanelSession(), 4);
  assert.equal(nextDoc.modalResult, null);
  assert.equal(nextDoc.bucklingResult, null);

  resetSimulateAdvancedResults(4);
  assert.equal(getSimulatePanelSession().modalResult, null);
  assert.equal(getSimulatePanelSession().bucklingResult, null);
  assert.equal(getSimulatePanelSession().resultsDocGeneration, 4);
  resetSimulatePanelSession();
});

// ============================================================================
// Invariant 9: Simulation & Render Playback Time-Scale (`StudioPlaybackTimeScale.antt`)
// Mirrors:
//   timescale_unit_identity, timescale_slowmo_shows_badge,
//   timescale_slowmo_strictly_slower, timescale_fast_shows_badge,
//   timescale_fast_strictly_faster, timescale_pose_invariance
// ============================================================================

test('AnTT Invariant 9: playback time-scale identity, badge visibility, monotonicity, and pose invariance', () => {
  const wallDeltas = [0.01, 0.05, 0.25, 1.0];

  // 9A: timescale_unit_identity
  assert.equal(shouldShowTimeScaleBadge(1), false);
  for (const dt of wallDeltas) {
    assert.ok(Math.abs(advanceSimulationTime(0, dt, 1) - dt) < 1e-12);
  }

  // 9B: timescale_slowmo_shows_badge & timescale_slowmo_strictly_slower
  for (const slowScale of [0.1, 0.25, 0.5] as const) {
    assert.equal(shouldShowTimeScaleBadge(slowScale), true);
    for (const dt of wallDeltas) {
      const simDt = advanceSimulationTime(0, dt, slowScale);
      assert.ok(simDt > 0 && simDt < dt, `expected 0 < ${simDt} < ${dt} for scale ${slowScale}`);
    }
  }

  // 9C: timescale_fast_shows_badge & timescale_fast_strictly_faster
  assert.equal(shouldShowTimeScaleBadge(2), true);
  for (const dt of wallDeltas) {
    const simDt = advanceSimulationTime(0, dt, 2);
    assert.ok(simDt > dt, `expected ${simDt} > ${dt} for scale 2`);
  }

  // 9D: timescale_pose_invariance — reaching the same simTime under any timeScale evaluates identical pose
  const anim: RenderAnimation = {
    duration: 4,
    turntable: false,
    tracks: {
      arm: [
        { t: 0, offset: [0, 0, 0] },
        { t: 2, offset: [20, 10, -5] },
        { t: 4, offset: [40, 0, 10] },
      ],
    },
  };
  const targetSimTime = 1.5;
  const referencePose = offsetsAt(anim, targetSimTime).get('arm');
  assert.ok(referencePose);
  for (const scale of PLAYBACK_TIME_SCALES) {
    const wallToReachTarget = targetSimTime / scale;
    const reachedSimTime = advanceSimulationTime(0, wallToReachTarget, scale);
    assert.ok(Math.abs(reachedSimTime - targetSimTime) < 1e-12);
    const poseAtScale = offsetsAt(anim, reachedSimTime).get('arm');
    assert.deepEqual(poseAtScale, referencePose);
  }
});

// ============================================================================
// Invariant 9E: Playback Derived Metric Safe-Range Status (`StudioPlaybackTimeScale.antt`)
// Mirrors:
//   metric_in_range_is_ok, metric_below_min_is_warning, metric_above_max_is_warning
// ============================================================================

test('AnTT Invariant 9E: playback metric range classification matches AnTT theorems across boundaries', () => {
  const ranges: readonly [number, number][] = [
    [-90, 90],
    [0, 100],
    [10, 10],
    [-45.5, 120.25],
  ];

  for (const [lo, hi] of ranges) {
    // metric_in_range_is_ok: lo <= v <= hi -> ok
    assert.equal(classifyMetricRangeStatus(lo, lo, hi), 'ok');
    assert.equal(classifyMetricRangeStatus(hi, lo, hi), 'ok');
    assert.equal(classifyMetricRangeStatus((lo + hi) / 2, lo, hi), 'ok');

    // metric_below_min_is_warning: v < lo -> warning
    assert.equal(classifyMetricRangeStatus(lo - 1e-6, lo, hi), 'warning');
    assert.equal(classifyMetricRangeStatus(lo - 10, lo, hi), 'warning');

    // metric_above_max_is_warning: v > hi -> warning
    assert.equal(classifyMetricRangeStatus(hi + 1e-6, lo, hi), 'warning');
    assert.equal(classifyMetricRangeStatus(hi + 10, lo, hi), 'warning');

    // End-to-end evaluatePlaybackMetrics parity (non-halting)
    const [belowEval] = evaluatePlaybackMetrics(
      [{ id: 'm1', label: 'Elbow', source: { kind: 'joint', jointId: 'j1' }, unit: '°', decimals: 1, min: lo, max: hi, enabled: true }],
      { jointValues: { j1: lo - 1 } },
    );
    assert.equal(belowEval?.status, 'warning');

    const [okEval] = evaluatePlaybackMetrics(
      [{ id: 'm1', label: 'Elbow', source: { kind: 'joint', jointId: 'j1' }, unit: '°', decimals: 1, min: lo, max: hi, enabled: true }],
      { jointValues: { j1: lo } },
    );
    assert.equal(okEval?.status, 'ok');

    const [aboveEval] = evaluatePlaybackMetrics(
      [{ id: 'm1', label: 'Elbow', source: { kind: 'joint', jointId: 'j1' }, unit: '°', decimals: 1, min: lo, max: hi, enabled: true }],
      { jointValues: { j1: hi + 1 } },
    );
    assert.equal(aboveEval?.status, 'warning');
  }
});

// ============================================================================
// Invariant 9F: CAM Playback Telemetry (`StudioPlaybackTimeScale.antt`, #1073)
// Mirrors:
//   cam_time_conservation, cam_rapid_zero_load, cam_overload_triggers_warning
// ============================================================================

test('AnTT Invariant 9F: CAM playback telemetry time conservation, rapid zero load, and overload warning', () => {
  // 1. cam_time_conservation: elapsed + remaining === total for 0 <= elapsed <= total
  const totals = [0, 12.5, 60, 184.75];
  for (const total of totals) {
    for (const frac of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
      const elapsed = total * frac;
      const remaining = computeCamRemainingTime(total, elapsed);
      assert.ok(Math.abs(elapsed + remaining - total) < 1e-12);
    }
  }

  // 2. cam_rapid_zero_load & cam_overload_triggers_warning on a realistic schedule
  const schedule = buildCamPlaybackTelemetrySchedule(
    [
      { kind: 'rapid', a: [0, 0, 25], b: [50, 0, 25] },
      { kind: 'plunge', a: [50, 0, 25], b: [50, 0, 15], axialDepthMM: 12, feedRate: 3000 },
      { kind: 'feed', a: [50, 0, 15], b: [150, 0, 15], axialDepthMM: 10, radialEngagementMM: 6, feedRate: 6000 },
    ],
    {
      material: 'steel-1045',
      toolDiameterMM: 6,
      toolOverhangMM: 45,
      maxPowerKw: 1.5,
      maxDeflectionMm: 0.02,
    },
  );

  // Rapid move (progress in [0, 1/3)) -> strictly zero load and no warning
  const rapidSample = evaluateCamTelemetryAtProgress(schedule, 0.15);
  assert.equal(rapidSample.currentMoveKind, 'rapid');
  assert.equal(rapidSample.cuttingForceN, 0);
  assert.equal(rapidSample.cuttingPowerKw, 0);
  assert.equal(rapidSample.toolDeflectionMm, 0);
  assert.equal(rapidSample.powerWarning, false);
  assert.equal(rapidSample.deflectionWarning, false);
  assert.equal(rapidSample.warning, false);
  assert.ok(Math.abs(rapidSample.elapsedTimeS + rapidSample.remainingTimeS - schedule.totalEstimatedTimeS) < 1e-12);

  // Heavy cut move (progress in [2/3, 1]) -> overload triggers warning
  const heavySample = evaluateCamTelemetryAtProgress(schedule, 0.85);
  assert.equal(heavySample.currentMoveKind, 'cut');
  assert.equal(heavySample.warning, true);
  assert.equal(heavySample.powerWarning || heavySample.deflectionWarning, true);
  assert.ok(Math.abs(heavySample.elapsedTimeS + heavySample.remainingTimeS - schedule.totalEstimatedTimeS) < 1e-12);

  // Direct evaluateCamLoadStatus parity for rapid / power overload / deflection overload
  assert.deepEqual(evaluateCamLoadStatus('rapid', 99, 1, 99, 0.01), {
    powerWarning: false,
    deflectionWarning: false,
    warning: false,
  });
  assert.equal(evaluateCamLoadStatus('cut', 8.1, 7.5, 0.01, 0.03).warning, true);
  assert.equal(evaluateCamLoadStatus('plunge', 1.0, 7.5, 0.05, 0.03).warning, true);
  assert.equal(evaluateCamLoadStatus('cut', 2.0, 7.5, 0.01, 0.03).warning, false);
});

// ============================================================================
// Invariant 9G: Assembly Animation Timeline Clamping & Persistence
// (`StudioPlaybackTimeScale.antt`, #1080)
// Mirrors:
//   timeline_scrub_clamped_bounds, timeline_roundtrip_preserves_tracks,
//   timeline_explode_unit_bounds
// ============================================================================

test('AnTT Invariant 9G: assembly timeline scrub clamping, roundtrip persistence, and explode unit bounds', () => {
  const rng = mulberry32(0x1080);

  // 1. timeline_scrub_clamped_bounds: scrubbing t always clamps into [0, duration]
  for (let i = 0; i < 64; i++) {
    const duration = 0.5 + rng() * 20;
    const rawTime = (rng() - 0.3) * 40;
    const clamped = clampTimelineTime(rawTime, duration);
    assert.ok(clamped >= 0 && clamped <= duration + 1e-4, `clamped ${clamped} out of [0, ${duration}]`);
  }
  assert.equal(clampTimelineTime(Number.NaN, 5), 0);
  assert.equal(clampTimelineTime(Number.POSITIVE_INFINITY, 5), 0);
  assert.equal(clampTimelineTime(-3, 5), 0);
  assert.equal(clampTimelineTime(12, 5), 5);

  // 2. timeline_explode_unit_bounds: explode factor always stays within [0, 1]
  for (let i = 0; i < 64; i++) {
    const rawExplode = (rng() - 0.5) * 4;
    const clamped = clampExplodeFactor(rawExplode);
    assert.ok(clamped >= 0 && clamped <= 1, `explode ${clamped} out of [0, 1]`);
  }
  assert.equal(clampExplodeFactor(Number.NaN), 0);
  assert.equal(clampExplodeFactor(-0.5), 0);
  assert.equal(clampExplodeFactor(2.5), 1);

  // 3. timeline_roundtrip_preserves_tracks: serialize -> deserialize preserves track & keyframe counts
  let timeline = createDefaultAssemblyTimeline(8, 30, 'antt-9g');
  timeline = addTrackKeyframe(timeline, 'explode', 0, -0.4, 'linear');
  timeline = addTrackKeyframe(timeline, 'explode', 8, 1.8, 'ease-in-out');
  timeline = addTrackKeyframe(timeline, 'camera', 0, 0, 'linear');
  timeline = addTrackKeyframe(timeline, 'camera', 4, 90, 'ease-out');
  timeline = addTrackKeyframe(timeline, 'mate', 0, 0, 'linear', 'hinge-1');
  timeline = addTrackKeyframe(timeline, 'mate', 8, 120, 'ease-in', 'hinge-1');
  timeline = addTrackKeyframe(timeline, 'section', 0, -10, 'linear');
  timeline = addTrackKeyframe(timeline, 'section', 8, 25, 'linear');

  const serialized = serializeAssemblyTimeline(timeline);
  const restored = deserializeAssemblyTimeline(JSON.parse(JSON.stringify(serialized)));
  assert.equal(restored.tracks.length, timeline.tracks.length);
  const origKfCount = timeline.tracks.reduce((acc, tr) => acc + tr.keyframes.length, 0);
  const restoredKfCount = restored.tracks.reduce((acc, tr) => acc + tr.keyframes.length, 0);
  assert.equal(restoredKfCount, origKfCount);

  // Sampled explode factor remains clamped in [0, 1] and scrubbed time stays in [0, duration]
  const sNeg = sampleAssemblyTimelineAt(restored, -2);
  const sOver = sampleAssemblyTimelineAt(restored, 99);
  assert.equal(sNeg.timeS, 0);
  assert.equal(sOver.timeS, restored.durationS);
  assert.ok(sNeg.explodeFactor >= 0 && sNeg.explodeFactor <= 1);
  assert.ok(sOver.explodeFactor >= 0 && sOver.explodeFactor <= 1);
});

// ============================================================================
// Invariant 9H: Locked Ghost Reference & Live Clearance
// (`StudioPlaybackTimeScale.antt`, #1100)
// Mirrors:
//   ghost_ref_excluded_from_bom_export,
//   ghost_ref_protected_from_accidental_edit,
//   clearance_below_target_warns
// ============================================================================

test('AnTT Invariant 9H: locked ghost reference BOM/export exclusion, mutation protection, and clearance warning', () => {
  const rng = mulberry32(0x1100);
  const baseDoc = rectanglePart(40, 20, 10);
  const importedEnvelope = rectanglePart(60, 40, 20);
  const { doc: withGhost, instance: ghostInst } = pinImportedAsGhostReference(
    baseDoc,
    importedEnvelope,
    'Imported Housing Envelope',
  );

  // 1. ghost_ref_excluded_from_bom_export: locked ghost reference has inBom = false & inExport = false
  assert.equal(isLockedGhostReference(ghostInst), true);
  assert.equal(ghostInst.excludeFromBom, true);
  assert.equal(ghostInst.excludeFromExport, true);
  const regularInst: PartInstance = {
    id: 'design-bracket-1',
    name: 'Replacement Bracket',
    doc: rectanglePart(20, 10, 5),
    position: [0, 0, 0],
    rotation: [0, 0, 0],
  };
  const filtered = filterDesignBodiesForBomAndExport([ghostInst, regularInst]);
  assert.deepEqual(
    filtered.map(i => i.id),
    ['design-bracket-1'],
  );

  // 2. ghost_ref_protected_from_accidental_edit: locked ghost reference blocks move/delete/mate
  for (const action of ['move', 'delete', 'mate'] as const) {
    const blocked = guardGhostReferenceMutation(ghostInst, action);
    assert.equal(blocked.allowed, false);
    const allowedRegular = guardGhostReferenceMutation(regularInst, action);
    assert.equal(allowedRegular.allowed, true);
  }
  const unpinnedDoc = unpinGhostReference(withGhost, ghostInst.id);
  const unpinnedInst = unpinnedDoc.instances!.find(i => i.id === ghostInst.id)!;
  assert.equal(isLockedGhostReference(unpinnedInst), false);
  assert.equal(guardGhostReferenceMutation(unpinnedInst, 'move').allowed, true);

  // 3. clearance_below_target_warns: clearance < target always yields status != 'ok'
  const refBox = { min: [0, 0, 0] as const, max: [10, 10, 10] as const };
  for (let i = 0; i < 64; i++) {
    const target = 0.2 + rng() * 5;
    const gapBelow = rng() * (target - 1e-4);
    const designBelow = {
      min: [10 + gapBelow, 0, 0] as const,
      max: [20 + gapBelow, 10, 10] as const,
    };
    const resBelow = evaluateReferenceClearance(designBelow, refBox, target);
    assert.notEqual(resBelow.status, 'ok');
    assert.equal(resBelow.status, 'below-target');

    const penetration = 0.01 + rng() * 3;
    const designOverlap = {
      min: [10 - penetration, 0, 0] as const,
      max: [20 - penetration, 10, 10] as const,
    };
    const resOverlap = evaluateReferenceClearance(designOverlap, refBox, target);
    assert.notEqual(resOverlap.status, 'ok');
    assert.equal(resOverlap.status, 'interference');
    assert.ok(resOverlap.interferenceMm > 0);
  }
});

// ============================================================================
// Invariant 9I: Dynamics Simulation Playback, Contact & Event Jump
// (`StudioPlaybackTimeScale.antt`, #961)
// Mirrors:
//   dynamics_cursor_clamped,
//   dynamics_contact_interval_containment,
//   dynamics_event_jump_valid,
//   dynamics_event_jump_exact_time
// ============================================================================

test('AnTT Invariant 9I: dynamics playback cursor clamp, contact interval containment, and event jump validity', () => {
  const rng = mulberry32(0x961);

  // 1. dynamics_cursor_clamped: cursor always stays within [0, duration]
  for (let i = 0; i < 64; i++) {
    const dur = 0.2 + rng() * 5;
    const raw = (rng() - 0.3) * dur * 2.2;
    const clamped = clampDynamicsCursor(raw, dur);
    assert.ok(clamped >= 0 && clamped <= dur, `clamped=${clamped} must be in [0, ${dur}]`);
  }
  assert.equal(clampDynamicsCursor(-5, 1.5), 0);
  assert.equal(clampDynamicsCursor(Number.NaN, 1.5), 0);
  assert.equal(clampDynamicsCursor(99, 1.5), 1.5);

  // 2. dynamics_contact_interval_containment: active iff start <= t <= end
  for (let i = 0; i < 64; i++) {
    const start = rng() * 2;
    const end = start + rng() * 2;
    const inside = start + rng() * (end - start);
    assert.equal(isContactActiveAtTime({ startTimeS: start, endTimeS: end }, inside), true);
    assert.equal(isContactActiveAtTime({ startTimeS: start, endTimeS: end }, start - 0.01), false);
    assert.equal(isContactActiveAtTime({ startTimeS: start, endTimeS: end }, end + 0.01), false);
  }

  // 3 & 4. dynamics_event_jump_valid + dynamics_event_jump_exact_time
  const doc = rectanglePart(60, 30, 15);
  const evaluated = evaluateDoc(doc, 1, 8, false);
  assert.ok(evaluated.ok);
  const sim = runAssemblyDynamicsSimulation(doc, evaluated.bodies, {
    durationS: 1.2,
    gravityMPerS2: 9.81,
    torqueLimitNm: 2.0,
  });
  assert.equal(sim.ok, true);
  if (sim.ok) {
    assert.ok(sim.events.length > 0, 'Expected contact or torque exceedance events');
    for (const evt of sim.events) {
      const jump = jumpToDynamicsEvent(sim, evt.id);
      assert.ok(jump !== null);
      assert.equal(jump.time, evt.timeS);
      assert.ok(jump.time >= 0 && jump.time <= sim.durationS);
      assert.ok(jump.focusBodyIds.length >= 1);
      assert.ok(jump.focusBodyIndices.length >= 1);
    }
  }
});

// ============================================================================
// Invariant 9J: CAM Multi-Operation Pipeline & In-Process Stock
// (`StudioPlaybackTimeScale.antt`, #815)
// Mirrors:
//   cam_op_segment_bounds,
//   cam_stock_monotonic_after_op,
//   cam_disabled_op_zero_removal
// ============================================================================

test('AnTT Invariant 9J: CAM operation timeline segment bounds, monotonic stock, and disabled-op zero removal', () => {
  let ops = createDefaultCamOperations();
  ops = addCamOperation(ops, 'pocket');
  ops = addCamOperation(ops, 'contour');
  // Disable the second op (Drill) to verify disabled-op zero removal alongside active ops
  const disabledId = ops[1].id;
  ops = toggleCamOperation(ops, disabledId);

  const result = runCamOperationPipeline(ops, { widthMm: 80, lengthMm: 48, heightMm: 16 });
  assert.ok(result.totalMoves > 0);
  assert.ok(result.segments.length >= 4);

  // 1. cam_op_segment_bounds: 0 <= start <= end <= totalMoves for every enabled segment
  for (const seg of result.segments) {
    assert.ok(seg.startMoveIndex >= 0);
    assert.ok(seg.startMoveIndex <= seg.endMoveIndex);
    assert.ok(seg.endMoveIndex <= result.totalMoves);
    assert.ok(seg.startFraction >= 0 && seg.startFraction <= seg.endFraction && seg.endFraction <= 1);
  }

  // 2 & 3. cam_stock_monotonic_after_op + cam_disabled_op_zero_removal
  let prevStock = result.initialStockVolumeMm3;
  for (const evalOp of result.operations) {
    assert.equal(evalOp.stockVolumeBeforeMm3, prevStock);
    assert.ok(evalOp.stockVolumeAfterMm3 >= 0);
    assert.ok(evalOp.stockVolumeAfterMm3 <= evalOp.stockVolumeBeforeMm3);
    if (!evalOp.op.enabled) {
      assert.equal(evalOp.removedVolumeMm3, 0);
      assert.equal(evalOp.stockVolumeAfterMm3, evalOp.stockVolumeBeforeMm3);
      assert.equal(evalOp.segment, null);
    }
    prevStock = evalOp.stockVolumeAfterMm3;
  }
  assert.equal(result.finalStockVolumeMm3, prevStock);
});

// ============================================================================
// Invariant 9K: Seesaw Bending Die Kinematic & Springback Invariants
// (`StudioPlaybackTimeScale.antt`, #1265)
// Mirrors:
//   seesaw_stroke_clamped,
//   seesaw_rocker_symmetry,
//   seesaw_springback_reduces_angle
// ============================================================================

test('AnTT Invariant 9K: seesaw bending stroke clamping, rocker symmetry, and springback angle reduction', () => {
  const rng = mulberry32(0x1265);

  // 1. seesaw_stroke_clamped: normalized stroke u always clamped to [0, 1]
  for (let i = 0; i < 64; i++) {
    const raw = (rng() - 0.35) * 2.5;
    const clamped = clampSeesawStroke(raw);
    assert.ok(clamped >= 0 && clamped <= 1, `clamped=${clamped} must stay in [0, 1]`);
  }
  assert.equal(clampSeesawStroke(-1), 0);
  assert.equal(clampSeesawStroke(Number.NaN), 0);
  assert.equal(clampSeesawStroke(2.5), 1);

  // 2. seesaw_rocker_symmetry: left and right rockers stay symmetric and bounded by maxSwing
  for (let i = 0; i < 64; i++) {
    const progress = (rng() - 0.2) * 1.5;
    const maxSwing = 25 + rng() * 50;
    const rockers = computeSeesawRockerAngles(progress, maxSwing);
    assert.equal(Math.abs(rockers.leftDeg + rockers.rightDeg), 0);
    assert.ok(rockers.absDeg >= 0 && rockers.absDeg <= maxSwing + 1e-9);
  }

  // 3. seesaw_springback_reduces_angle: unloaded final curl angle <= loadedPeakAngle
  const cycle = solveSeesawBendingCycle({
    materialId: 'ss304-stainless',
    thicknessMm: 1.5,
    pinRadiusMm: 8,
    stripWidthMm: 32,
    targetCurlAngleDeg: 360,
  });
  assert.ok(cycle.springback.springbackAngleDeg >= 0);
  assert.ok(cycle.springback.unloadedCurlAngleDeg <= cycle.springback.loadedPeakAngleDeg);
  const lastFrame = cycle.frames[cycle.frames.length - 1]!;
  assert.ok(lastFrame.curlAngleDeg <= cycle.params.targetCurlAngleDeg + 1e-6);
  for (let i = 0; i < 32; i++) {
    const peak = 30 + rng() * 330;
    const sb = rng() * 60;
    const unloaded = computeSeesawUnloadedAngle(peak, sb);
    assert.ok(unloaded >= 0 && unloaded <= peak);
  }
});
