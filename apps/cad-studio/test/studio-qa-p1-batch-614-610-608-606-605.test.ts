import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planSurfaceSewBatches } from '../src/surface/sewBatchPlanner.ts';
import { evaluateRevolvePreflight } from '../src/modeling/revolvePreflight.ts';
import { classifyProjectToSketchOutcome } from '../src/sketch/projectToSketchOutcome.ts';
import { resolvePostDraftReference } from '../src/modeling/postDraftReferenceResolver.ts';

describe('QA P1 batch (#614, #610, #608, #606, #605)', () => {
  it('chunks 76 unstitched open surface bodies into multi-pass sew batches (#614)', () => {
    const bodyIds = Array.from({ length: 76 }, (_, i) => `surf-${i + 1}`);
    const plan = planSurfaceSewBatches(bodyIds);
    assert.equal(plan.canSew, true);
    assert.equal(plan.batches.length, 2);
    assert.equal(plan.batches[0].length, 64);
    assert.equal(plan.batches[1].length, 12);
    assert.equal(plan.passCount, 3);

    const single = planSurfaceSewBatches(['surf-1']);
    assert.equal(single.canSew, false);
    assert.equal(single.reason, 'too-few-bodies');
  });

  it('reports explicit blockers or enables Apply for valid revolve inputs (#610)', () => {
    const valid = evaluateRevolvePreflight({
      hasProfile: true,
      profileClosed: true,
      hasAxis: true,
      axisDegenerate: false,
      axisCrossesProfile: false,
      angleDeg: 360,
    });
    assert.deepEqual(valid, {
      canApply: true,
      blockers: [],
      primaryHintKey: null,
    });

    const blocked = evaluateRevolvePreflight({
      hasProfile: true,
      profileClosed: true,
      hasAxis: true,
      axisDegenerate: false,
      axisCrossesProfile: true,
      angleDeg: 180,
    });
    assert.equal(blocked.canApply, false);
    assert.deepEqual(blocked.blockers, ['axis-intersects-profile']);
    assert.equal(blocked.primaryHintKey, 'revolve.blocker.axis-intersects-profile');
  });

  it('classifies created projected sketch as success even when legacy error text is present (#608, #605)', () => {
    assert.deepEqual(
      classifyProjectToSketchOutcome({
        createdSketchId: 'sketch-proj-1',
        projectedRegionCount: 4,
        selectedSolidCount: 1,
        inSketchMode: false,
        errorMessage: '투영 스케치를 시작할 수 없습니다',
      }),
      {
        kind: 'success',
        sketchId: 'sketch-proj-1',
        regionCount: 4,
        suppressRepeatNotice: true,
      },
    );

    assert.deepEqual(
      classifyProjectToSketchOutcome({
        createdSketchId: null,
        projectedRegionCount: 0,
        selectedSolidCount: 0,
        inSketchMode: false,
      }),
      { kind: 'warning', reason: 'select-one-solid' },
    );

    assert.deepEqual(
      classifyProjectToSketchOutcome({
        createdSketchId: null,
        projectedRegionCount: 0,
        selectedSolidCount: 1,
        inSketchMode: true,
      }),
      { kind: 'warning', reason: 'exit-sketch-first' },
    );
  });

  it('rebinds stale post-draft body and face references via topology lineage (#606)', () => {
    const rebound = resolvePostDraftReference(
      { bodyId: 'body-1', faceId: 'face-top', sourceRevision: 2 },
      new Set(['body-1-draft']),
      [
        {
          previousBodyId: 'body-1',
          nextBodyId: 'body-1-draft',
          revision: 3,
          faceMap: { 'face-top': 'face-top-drafted' },
        },
      ],
    );
    assert.deepEqual(rebound, {
      ok: true,
      rebound: true,
      ref: { bodyId: 'body-1-draft', faceId: 'face-top-drafted', sourceRevision: 3 },
    });

    const missing = resolvePostDraftReference(
      { bodyId: 'body-gone', sourceRevision: 1 },
      new Set(['body-other']),
      [],
    );
    assert.deepEqual(missing, {
      ok: false,
      code: 'REFERENCE_MOVED',
      missingBodyId: 'body-gone',
    });
  });
});
