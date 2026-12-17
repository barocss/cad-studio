import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDisplayStateImmediate,
  planReplicatedFasteners,
} from '../src/assembly/replicateFastenerPlan.ts';
import {
  buildPackAndGoManifest,
  rankPerformanceBottlenecks,
  selectAssemblyLodTier,
} from '../src/assembly/performanceLodPackGo.ts';
import {
  isManualExportReady,
  parseAssemblyDslSnapshot,
  serializeAssemblyDslSnapshot,
} from '../src/assembly/assemblyDslManualBridge.ts';
import {
  CANONICAL_QA_VIDEO_SCENARIOS,
  evaluateFrameContinuity,
} from '../src/qa/renderVideoQaLoop.ts';

describe('Assembly & QA batch (#751, #752, #753, #770)', () => {
  it('replicates fasteners across a 4-hole pattern and applies display states immediately (#751)', () => {
    const placements = planReplicatedFasteners('m6-bolt', [
      { holeId: 'h1', position: [0, 0, 0] },
      { holeId: 'h2', position: [20, 0, 0] },
      { holeId: 'h3', position: [20, 20, 0] },
      { holeId: 'h4', position: [0, 20, 0] },
    ]);
    assert.equal(placements.length, 4);
    assert.equal(
      applyDisplayStateImmediate([{ id: 'shaded' }, { id: 'wireframe' }], 'shaded')?.id,
      'shaded',
    );
  });

  it('selects LOD tier, ranks bottlenecks, and builds Pack & Go manifest (#752)', () => {
    assert.equal(selectAssemblyLodTier(50), 0);
    assert.equal(selectAssemblyLodTier(150), 1);
    assert.equal(selectAssemblyLodTier(1000), 2);
    assert.deepEqual(
      rankPerformanceBottlenecks([
        { partId: 'bolt', frameCostMs: 1.2 },
        { partId: 'housing', frameCostMs: 8.5 },
        { partId: 'gear', frameCostMs: 4.1 },
      ]).map((m) => m.partId),
      ['housing', 'gear', 'bolt'],
    );
    assert.deepEqual(buildPackAndGoManifest('asm.bcad', ['partA.bcad', 'asm.bcad']), [
      'asm.bcad',
      'partA.bcad',
    ]);
  });

  it('round-trips declarative assembly DSL snapshots and gates manual export (#753)', () => {
    const raw = serializeAssemblyDslSnapshot({
      name: 'Gripper',
      partIds: ['base', 'jaw1', 'jaw2'],
      mateCount: 2,
    });
    assert.deepEqual(parseAssemblyDslSnapshot(raw), {
      name: 'Gripper',
      partIds: ['base', 'jaw1', 'jaw2'],
      mateCount: 2,
    });
    assert.equal(isManualExportReady(3), true);
    assert.equal(isManualExportReady(0), false);
  });

  it('defines 3 canonical video QA scenarios and flags abrupt frame jumps (#770)', () => {
    assert.equal(CANONICAL_QA_VIDEO_SCENARIOS.length, 3);
    assert.deepEqual(evaluateFrameContinuity([0, 1, 2, 15, 16], 5), {
      passed: false,
      maxDelta: 13,
      jumpIndices: [3],
    });
  });
});
