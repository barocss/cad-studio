import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveExtrudeJoinFaceRef } from '../src/modeling/pocketFloorFaceRef.ts';
import {
  planWorkspaceTransition,
  shouldSuppressPostSwitchRecoveryPrompt,
} from '../src/app/workspaceTransitionGuard.ts';
import { filterBodiesForDrawingScope } from '../src/drawing/drawingPartScopeFilter.ts';
import { aggregatePartMassProperties } from '../src/modeling/partMassPropertiesAggregate.ts';

describe('QA P1 batch (#649, #621, #618, #617)', () => {
  it('falls back to planar face reference when pocket floor native token is missing (#649)', () => {
    const nativeRes = resolveExtrudeJoinFaceRef(
      {
        id: 'face-pocket-floor',
        nativeToken: 'tok-123',
        isPlanar: true,
        normal: [0, 0, 2],
        origin: [10, 10, 4],
        areaMm2: 120,
      },
      true,
    );
    assert.equal(nativeRes.ok, true);
    if (nativeRes.ok) {
      assert.equal(nativeRes.mode, 'native-token');
      assert.deepEqual(nativeRes.plane.normal, [0, 0, 1]);
    }

    const fallbackRes = resolveExtrudeJoinFaceRef(
      {
        id: 'face-pocket-floor',
        nativeToken: null,
        isPlanar: true,
        isAmbiguous: true,
        normal: [0, 0, 1],
        origin: [10, 10, 4],
        areaMm2: 120,
      },
      false,
    );
    assert.equal(fallbackRes.ok, true);
    if (fallbackRes.ok) {
      assert.equal(fallbackRes.mode, 'planar-fallback');
      assert.equal(fallbackRes.nativeToken, null);
    }

    const missingRes = resolveExtrudeJoinFaceRef(null, false);
    assert.deepEqual(missingRes, { ok: false, code: 'BAD_REFERENCE', reason: 'missing' });

    const nonPlanarRes = resolveExtrudeJoinFaceRef(
      {
        id: 'face-curved',
        isPlanar: false,
        normal: [0, 0, 1],
        origin: [0, 0, 0],
        areaMm2: 50,
      },
      true,
    );
    assert.deepEqual(nonPlanarRes, { ok: false, code: 'BAD_REFERENCE', reason: 'non-planar' });
  });

  it('flushes pending undo history and blocks spurious reload on workspace switch (#621)', () => {
    const plan = planWorkspaceTransition({
      fromWorkspace: 'drawing',
      toWorkspace: 'manufacturing',
      hasPendingUndoCommit: true,
      hasInMemoryDocument: true,
      documentRevision: 5,
      lastSavedRevision: 3,
    });
    assert.equal(plan.shouldFlushHistoryBeforeSwitch, true);
    assert.equal(plan.shouldAllowPageReload, false);
    assert.equal(plan.shouldShowRecoveryDialog, false);
    assert.equal(plan.transitionToken, 'drawing->manufacturing@r5');
    assert.equal(shouldSuppressPostSwitchRecoveryPrompt(true, true), true);
    assert.equal(shouldSuppressPostSwitchRecoveryPrompt(false, true), false);
  });

  it('filters out secondary bodies when drawing scope is part (#618)', () => {
    const bodies = [
      { id: 'b-solid', partId: 'part-1', kind: 'solid' as const, visible: true },
      { id: 'b-subd', partId: 'part-2', kind: 'subd' as const, visible: true },
      { id: 'b-hidden', partId: 'part-1', kind: 'solid' as const, visible: false },
    ];

    const partScope = filterBodiesForDrawingScope(bodies, 'part', null);
    assert.deepEqual(partScope.bodies.map((b) => b.id), ['b-solid']);
    assert.equal(partScope.excludedCount, 2);

    const asmScope = filterBodiesForDrawingScope(bodies, 'assembly', 'part-1');
    assert.deepEqual(asmScope.bodies.map((b) => b.id), ['b-solid', 'b-subd']);
    assert.equal(asmScope.excludedCount, 1);
  });

  it('sums volume, mass, and surface area across multiple unique bodies (#617)', () => {
    const totals = aggregatePartMassProperties([
      { id: 'b-extrude', volumeMm3: 23973, massG: 37, surfaceAreaMm2: 5000 },
      { id: 'b-subd', volumeMm3: 32611, massG: 51, surfaceAreaMm2: 6200 },
      { id: 'b-subd', volumeMm3: 32611, massG: 51, surfaceAreaMm2: 6200 },
      { id: 'b-bad', volumeMm3: Number.NaN, massG: -1, surfaceAreaMm2: undefined },
    ]);
    assert.equal(totals.bodyCount, 3);
    assert.equal(totals.totalVolumeMm3, 56584);
    assert.equal(totals.totalMassG, 88);
    assert.equal(totals.totalSurfaceAreaMm2, 11200);
  });
});
