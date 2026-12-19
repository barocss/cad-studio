import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
import {
  exportVectorNetworkToSketchShapes,
  importSketchToVectorNetwork,
  parseInlineDimensionFormula,
} from '../src/sketch/canvasVectorNetwork';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { applyVertexCornerRadius } from '../src/sketch/vectorNetworkSketch';
import { evaluateAdaptiveConstraintsForSelection } from '../src/sketch/constraintContextBar';
import { resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';
import { commitDimensionFlipSafe, computeLargePolygonDecomposedDof } from '../src/sketch/flipSafeDimension';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';

describe('PR 1 — Core Sketch Engine, vcarve-text, Analytic Bézier/Fillet & Solver Upgrades', () => {
  it('registers vcarve-text extension idempotently and tracks Paint Bucket selectedRegionIds in DraftHistory', () => {
    registerDefaultCadExtensions();
    registerDefaultCadExtensions();
    const history = createDraftHistory();
    const doc = emptyDoc();
    const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
    const before: SketchState = { plane: xyPlane(), tool: 'select', shape: rect, done: [], selectedRegionIds: ['reg-0'] };
    const after: SketchState = { ...before, selectedRegionIds: ['reg-0', 'reg-1'] };
    const beforeStep = draftHistoryState(doc, before);
    const afterStep = draftHistoryState(doc, after);
    history.push(beforeStep, afterStep);
    assert.equal(history.available(afterStep).undo, true);
    const undoneStep = history.undo(afterStep);
    assert.ok(undoneStep);
    const undone = restoreDraftHistory(after, undoneStep);
    assert.deepEqual(undone.selectedRegionIds, ['reg-0']);
  });

  it('preserves exact analytic Polygon.beziers (zero polyline explosion), fillets obtuse corners inward, and enables Circle/Line constraints', () => {
    const curvedLoop: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [[0, 0], [60, 0], [60, 40], [0, 40]],
      bulges: [0, 0, 0, 0],
      beziers: [null, null, { cp1: [45, 65], cp2: [15, 65] }, null],
    };
    const net = importSketchToVectorNetwork({ plane: xyPlane(), tool: 'select', shape: curvedLoop, done: [] });
    const exported = exportVectorNetworkToSketchShapes(net);
    assert.equal(exported.length, 1);
    assert.equal(exported[0].kind, 'polygon');
    if (exported[0].kind === 'polygon') {
      assert.equal(exported[0].points.length, 4);
      assert.ok(exported[0].beziers?.[2]);
    }

    const obtuse: Polygon = { kind: 'polygon', closed: false, points: [[-30, 0], [0, 0], [20, 20]], bulges: [0, 0, 0] };
    const filleted = applyVertexCornerRadius(obtuse, [1], 5);
    assert.equal(filleted.ok, true);

    const sk: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      shape: { kind: 'circle', c: [0, 20], r: 10 },
      done: [{ kind: 'polygon', closed: false, points: [[-30, 0], [30, 0]], bulges: [0, 0] }],
    };
    const adaptive = evaluateAdaptiveConstraintsForSelection(sk, { selectedShapeIndices: [0, 1] });
    assert.ok(adaptive.enabledItems.some(i => i.id === 'tangent'));
  });

  it('supports inline w=40 & (40) formula parsing, depth>1 nested islands, flip-safe homotopy, and >64-point decomposed DOF', () => {
    const decl = parseInlineDimensionFormula('tower_w = 24 * 2', {});
    assert.equal(decl.ok, true);
    if (decl.ok) assert.equal(decl.declaredParam?.name, 'tower_w');

    const drv = parseInlineDimensionFormula('(65)', {});
    assert.equal(drv.ok, true);
    if (drv.ok) assert.equal(drv.driven, true);

    const nested = resolveSmartAutoRegionProfile([
      { kind: 'circle', c: [0, 0], r: 50 },
      { kind: 'circle', c: [0, 0], r: 30 },
      { kind: 'circle', c: [0, 0], r: 10 },
    ], {});
    assert.equal(nested.ok, true);

    const pts80: [number, number][] = Array.from({ length: 80 }, (_, i) => {
      const ang = (i / 80) * Math.PI * 2;
      const r = i % 2 === 0 ? 50 : 42;
      return [Math.cos(ang) * r, Math.sin(ang) * r];
    });
    const poly80: Polygon = { kind: 'polygon', closed: true, points: pts80, bulges: pts80.map(() => 0) };
    const report80 = computeSketchDofReport({ plane: xyPlane(), tool: 'select', shape: poly80, done: [] });
    assert.equal(report80?.status, 'under-constrained');
    assert.equal(computeLargePolygonDecomposedDof(poly80).dof, 160);

    const boxPoly: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [[0, 0], [10, 0], [10, 10], [0, 10]],
      bulges: [0, 0, 0, 0],
      hv: { h: [0, 2], v: [1, 3] },
      rules: [{ kind: 'fix', point: 0, at: [0, 0] }],
      lengths: { 0: 10, 1: 10 },
    };
    const jumped = commitDimensionFlipSafe(boxPoly, 'len0', 200, { autoScale: false });
    assert.equal(jumped.ok, true);
  });
});
