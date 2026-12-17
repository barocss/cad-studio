import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { guardSketchOffsetCommit } from '../src/sketch/sketchOffsetSafetyGuard.ts';
import { normalizeArcsForPersistence } from '../src/sketch/arcPersistenceSanitizer.ts';
import { computeCamStockPreviewState } from '../src/cam/camStockPreviewState.ts';
import { buildCanonicalCostSnapshot } from '../src/manufacturing/costQuoteSingleSource.ts';
import {
  ELLIPSE_TOOL_ENTRY,
  matchesEllipseCommandQuery,
  resolveSketchToolByShortcut,
} from '../src/sketch/ellipseToolRegistration.ts';

describe('QA P0/P1 batch (#565, #584, #578, #568, #567)', () => {
  it('rolls back invalid or exploding sketch offsets instead of crashing viewport (#565)', () => {
    assert.deepEqual(
      guardSketchOffsetCommit({
        sourceLoopCount: 1,
        offsetDistanceMm: 2,
        resultVertexCount: 40,
        hasNonFiniteCoordinate: false,
        snapshotId: 'snap-1',
      }),
      { ok: true, commitAtomically: true, vertexCount: 40 },
    );

    assert.deepEqual(
      guardSketchOffsetCommit({
        sourceLoopCount: 1,
        offsetDistanceMm: 2,
        resultVertexCount: 10,
        hasNonFiniteCoordinate: true,
        snapshotId: 'snap-1',
      }),
      { ok: false, code: 'INVALID_OFFSET_GEOMETRY', rollbackSnapshotId: 'snap-1' },
    );
  });

  it('preserves valid 3-point arcs across finish and re-edit serialization (#584)', () => {
    const normalized = normalizeArcsForPersistence([
      {
        id: 'arc-1',
        kind: 'arc-3pt',
        start: { x: 0, y: 0 },
        mid: { x: 5, y: 5 },
        end: { x: 10, y: 0 },
        radius: 5,
      },
      {
        id: 'arc-degenerate',
        kind: 'arc-3pt',
        start: { x: 0, y: 0 },
        mid: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
      },
    ]);
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].id, 'arc-1');
    assert.equal(normalized[0].radius, 5);
  });

  it('clears missing-stock banner and computes CPU overlay move count (#578)', () => {
    const applied = computeCamStockPreviewState({
      stock: { widthMm: 74, depthMm: 42, heightMm: 22 },
      totalMoves: 865,
      progressPct: 65,
      rendererMode: 'cpu',
    });
    assert.equal(applied.hasConfiguredStock, true);
    assert.equal(applied.showMissingStockBanner, false);
    assert.equal(applied.visibleMoveCount, 562);
    assert.equal(applied.shouldRenderCpuOverlay, true);
  });

  it('derives summary, unit, and comparison CNC prices from one quote source (#568)', () => {
    const snapshot = buildCanonicalCostSnapshot([
      { processId: 'cnc', totalUsd: 248, quantity: 1 },
      { processId: 'sheet-metal', totalUsd: 360.1, quantity: 1 },
    ]);
    assert.equal(snapshot.cncTotalUsd, 248);
    assert.equal(snapshot.cncUnitUsd, 248);
    assert.equal(snapshot.comparisonCncUsd, 248);
    assert.equal(snapshot.formattedCncTotal, '$248.00');
  });

  it('exposes Ellipse tool on shortcut I and EN/KO command palette search (#567)', () => {
    assert.equal(ELLIPSE_TOOL_ENTRY.id, 'ellipse');
    assert.equal(resolveSketchToolByShortcut('i'), 'ellipse');
    assert.equal(resolveSketchToolByShortcut('I'), 'ellipse');
    assert.equal(matchesEllipseCommandQuery('타원'), true);
    assert.equal(matchesEllipseCommandQuery('ellipse'), true);
  });
});
