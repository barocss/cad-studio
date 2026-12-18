import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guardSketchOffsetCommit } from '../src/sketch/sketchOffsetSafetyGuard.ts';
import { normalizeArcsForPersistence } from '../src/sketch/arcPersistenceSanitizer.ts';
import { computeCamStockPreviewState } from '../src/cam/camStockPreviewState.ts';
import { buildCanonicalCostSnapshot } from '../src/manufacturing/costQuoteSingleSource.ts';
import {
  ELLIPSE_TOOL_ENTRY,
  matchesEllipseCommandQuery,
  resolveSketchToolByKeyboardEvent,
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

    assert.deepEqual(
      guardSketchOffsetCommit({
        sourceLoopCount: 1,
        offsetDistanceMm: 2,
        resultVertexCount: 3000,
        hasNonFiniteCoordinate: false,
        snapshotId: 'snap-2',
      }),
      { ok: false, code: 'OFFSET_COMPLEXITY_LIMIT', rollbackSnapshotId: 'snap-2' },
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

  it('clears missing-stock banner, computes CPU overlay moves, and rejects invalid preview input (#578)', () => {
    const applied = computeCamStockPreviewState({
      stock: { widthMm: 74, depthMm: 42, heightMm: 22 },
      totalMoves: 865,
      progressPct: 65,
      rendererMode: 'cpu',
    });
    assert.equal(applied.hasConfiguredStock, true);
    assert.equal(applied.showMissingStockBanner, false);
    assert.equal(applied.validInput, true);
    assert.equal(applied.errorCode, null);
    assert.equal(applied.visibleMoveCount, 562);
    assert.equal(applied.shouldRenderCpuOverlay, true);

    const invalid = computeCamStockPreviewState({
      stock: { widthMm: 74, depthMm: 42, heightMm: 22 },
      totalMoves: 865,
      progressPct: 120,
      rendererMode: 'cpu',
    });
    assert.equal(invalid.validInput, false);
    assert.equal(invalid.errorCode, 'INVALID_PREVIEW_INPUT');
    assert.equal(invalid.visibleMoveCount, 0);
    assert.equal(invalid.shouldRenderCpuOverlay, false);
  });

  it('derives summary, unit, and comparison CNC prices from one quote source and rejects invalid values (#568)', () => {
    const snapshot = buildCanonicalCostSnapshot([
      { processId: 'cnc', totalUsd: 248, quantity: 1 },
      { processId: 'sheet-metal', totalUsd: 360.1, quantity: 1 },
    ]);
    assert.equal(snapshot.cncTotalUsd, 248);
    assert.equal(snapshot.cncUnitUsd, 248);
    assert.equal(snapshot.comparisonCncUsd, 248);
    assert.equal(snapshot.formattedCncTotal, '$248.00');

    assert.throws(
      () => buildCanonicalCostSnapshot([{ processId: 'cnc', totalUsd: -10, quantity: 1 }]),
      RangeError,
    );
    assert.throws(
      () => buildCanonicalCostSnapshot([{ processId: 'cnc', totalUsd: 100, quantity: 0 }]),
      RangeError,
    );
  });

  it('exposes Ellipse tool with IME-safe event.code (KeyI) and EN/KO command palette search (#567)', () => {
    assert.equal(ELLIPSE_TOOL_ENTRY.id, 'ellipse');
    assert.equal(ELLIPSE_TOOL_ENTRY.shortcutCode, 'KeyI');
    assert.equal(ELLIPSE_TOOL_ENTRY.labelKey, 'sketch.shape.ellipse');
    assert.equal(resolveSketchToolByKeyboardEvent({ code: 'KeyI', key: 'ㅑ' }), 'ellipse');
    assert.equal(resolveSketchToolByKeyboardEvent({ code: 'KeyI', key: 'i', isComposing: true }), null);
    assert.equal(resolveSketchToolByKeyboardEvent({ code: 'KeyI', key: 'i', ctrlKey: true }), null);
    assert.equal(resolveSketchToolByShortcut('i'), 'ellipse');
    assert.equal(resolveSketchToolByShortcut('I'), 'ellipse');
    assert.equal(matchesEllipseCommandQuery('타원'), true);
    assert.equal(matchesEllipseCommandQuery('ellipse'), true);
  });

  it('wires all five P0/P1 helpers into live Studio sketch, CAM, cost, and palette paths with EN/KO i18n parity', () => {
    const sketchActionsSrc = readFileSync(new URL('../src/sketch/useSketchActions.ts', import.meta.url), 'utf8');
    const dockModelSrc = readFileSync(new URL('../src/sketch/sketchToolDockModel.ts', import.meta.url), 'utf8');
    const paletteListSrc = readFileSync(new URL('../src/ui/paletteList.ts', import.meta.url), 'utf8');
    const camOverlaySrc = readFileSync(new URL('../src/viewport/camOverlayGeometry.ts', import.meta.url), 'utf8');
    const costPanelSrc = readFileSync(new URL('../src/ui/ManufactureCostDfmPanel.tsx', import.meta.url), 'utf8');
    const enSketchTools = JSON.parse(
      readFileSync(new URL('../src/i18n/locales/en/sketch-tools.json', import.meta.url), 'utf8'),
    ) as Record<string, string>;
    const koSketchTools = JSON.parse(
      readFileSync(new URL('../src/i18n/locales/ko/sketch-tools.json', import.meta.url), 'utf8'),
    ) as Record<string, string>;

    assert.match(sketchActionsSrc, /guardSketchOffsetCommit/);
    assert.match(sketchActionsSrc, /normalizeArcsForPersistence/);
    assert.match(dockModelSrc, /ELLIPSE_TOOL_ENTRY/);
    assert.match(paletteListSrc, /matchesEllipseCommandQuery/);
    assert.match(camOverlaySrc, /computeCamStockPreviewState/);
    assert.match(costPanelSrc, /buildCanonicalCostSnapshot/);
    assert.match(costPanelSrc, /data-canonical-cnc-cost="true"/);
    assert.ok(enSketchTools['sketch.offset.invalidGeometry']);
    assert.ok(koSketchTools['sketch.offset.invalidGeometry']);
    assert.ok(enSketchTools['sketch.offset.complexityLimit']);
    assert.ok(koSketchTools['sketch.offset.complexityLimit']);
    assert.deepEqual(Object.keys(enSketchTools).sort(), Object.keys(koSketchTools).sort());
  });
});
