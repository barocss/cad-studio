import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  arcOf,
  xyPlane,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import {
  applyInlineArcRadiusDimension,
  computeAnalyticBulgeForRadius,
  importSketchToVectorNetwork,
  mergeExportedNetworkIntoCanonicalOrder,
} from '../src/sketch/canvasVectorNetwork';
import {
  applyInlineArcRadiusDimensionToShapes,
  applyInlineSegmentDimensionToShapes,
} from '../src/sketch/inlineSegmentDimension';
import {
  applyNumericBoxTransform,
  applyShapesToSketch,
  applyUnifiedConstructionToggle,
  getSketchShapes,
  isConstructionActiveForSelection,
  isShapeFixed,
} from '../src/sketch/sketch2dTransform';
import {
  applyAdaptiveConstraintWithConflictCheck,
  evaluateAdaptiveConstraintsForSelection,
  pickSubEntityForArmedConstraint,
} from '../src/sketch/constraintContextBar';
import {
  isCrossShapeDimKey,
  resolveCrossShapeAnchor,
  stepCrossShapeDimensionClick,
} from '../src/viewport/crossShapeDimension';

function makeSketch(shapes: readonly SketchShape[], overrides: Partial<SketchState> = {}): SketchState {
  const base: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    done: [],
    shape: null,
    picked: [],
    editDim: null,
    ...overrides,
  };
  return shapes.length > 0 ? applyShapesToSketch(base, shapes, shapes.length - 1) : base;
}

const RECT_A: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
const CIRCLE_B: SketchShape = { kind: 'circle', c: [80, 10], r: 12 };
const CONSTRUCTION_LINE: SketchShape = {
  kind: 'polygon',
  points: [[0, -20], [100, -20]],
  closed: false,
  construction: true,
};
const POLY_C: Polygon = {
  kind: 'polygon',
  points: [[10, 40], [50, 40], [50, 70], [10, 70]],
  closed: true,
};
const SLOT_D: SketchShape = { kind: 'slot', a: [0, 90], b: [30, 110], r: 8 };
const OPEN_ARC_1: Polygon = {
  kind: 'polygon',
  points: [[0, 0], [20, 0]],
  bulges: [0.5, 0],
  closed: false,
};
const OPEN_ARC_2: Polygon = {
  kind: 'polygon',
  points: [[40, 10], [60, 10]],
  bulges: [0.25, 0],
  closed: false,
};

// ---------------------------------------------------------------------------
// P0.1 — Canonical Shape Order Preservation in commitNetworkToSketch
// ---------------------------------------------------------------------------
test('P0.1 mergeExportedNetworkIntoCanonicalOrder preserves exact index order of construction, native, and polygon shapes', () => {
  const initialShapes: SketchShape[] = [CIRCLE_B, POLY_C, CONSTRUCTION_LINE, SLOT_D, RECT_A];
  const sketch = makeSketch(initialShapes);
  const net = importSketchToVectorNetwork(sketch);
  const merged = mergeExportedNetworkIntoCanonicalOrder(initialShapes, net);

  assert.equal(merged.length, 5);
  assert.equal(merged[0]!.kind, 'circle');
  assert.equal(merged[1]!.kind, 'polygon');
  assert.equal(Boolean(merged[2]!.construction), true);
  assert.equal(merged[3]!.kind, 'slot');
  assert.equal(merged[4]!.kind, 'polygon'); // rectangle exported as 4-pt polygon stays at slot 4
});

// ---------------------------------------------------------------------------
// P0.2 — Multi-Shape Selection & No Duplicate Slot Inspector
// ---------------------------------------------------------------------------
test('P0.2 SketchPanel guards Slot inspector with !hasTransformPanel and hides polygon points on multi-select', () => {
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/ui/SketchPanel.tsx'),
    'utf8',
  );
  assert.match(panelSrc, /\{!hasTransformPanel && s\?\.kind === 'slot' &&/);
  assert.match(panelSrc, /\{selectedShapeIndices\.length <= 1 && s\?\.kind === 'polygon' && !ell &&/);

  const transformSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/ui/SketchTransformPanel.tsx'),
    'utf8',
  );
  // Every transform/align/distribute/flip/scale call passes preferredActiveIdx
  assert.match(transformSrc, /applyShapesToSketch\(prev, next, preferredActiveIdx\)/);
  assert.match(transformSrc, /data-sketch-transform-construction="true"/);
  assert.match(transformSrc, /data-sketch-transform-edit-path="true"/);
  assert.match(transformSrc, /data-sketch-transform-delete="true"/);
});

// ---------------------------------------------------------------------------
// P0.3 — Unified Construction Toggle & Amber Styling
// ---------------------------------------------------------------------------
test('P0.3 unified construction toggle handles selected shapes and empty selection consistently', () => {
  const sketch = makeSketch([RECT_A, CIRCLE_B]);

  // Empty selection -> toggles draw-mode sketch.construct
  assert.equal(isConstructionActiveForSelection(sketch, []), false);
  const drawToggleOn = applyUnifiedConstructionToggle(sketch, []);
  assert.equal(drawToggleOn.scope, 'draw-mode');
  assert.equal(drawToggleOn.markedConstruction, true);
  assert.equal(Boolean(drawToggleOn.next.construct), true);
  assert.equal(isConstructionActiveForSelection(drawToggleOn.next, []), true);

  // Selected shape -> toggles shape.construction without altering sketch.construct
  const selToggleOn = applyUnifiedConstructionToggle(sketch, [0]);
  assert.equal(selToggleOn.scope, 'selection');
  assert.equal(selToggleOn.markedConstruction, true);
  assert.equal(Boolean(getSketchShapes(selToggleOn.next)[0]!.construction), true);
  assert.equal(Boolean(getSketchShapes(selToggleOn.next)[1]!.construction), false);
  assert.equal(isConstructionActiveForSelection(selToggleOn.next, [0]), true);
  assert.equal(isConstructionActiveForSelection(selToggleOn.next, [0, 1]), false); // mixed -> clicking turns all construction

  const mixedToggle = applyUnifiedConstructionToggle(selToggleOn.next, [0, 1]);
  assert.equal(mixedToggle.markedConstruction, true);
  assert.equal(isConstructionActiveForSelection(mixedToggle.next, [0, 1]), true);

  const allOff = applyUnifiedConstructionToggle(mixedToggle.next, [0, 1]);
  assert.equal(allOff.markedConstruction, false);
  assert.equal(isConstructionActiveForSelection(allOff.next, [0, 1]), false);

  // Crisp amber construction styling exists in styles.css
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles.css'), 'utf8');
  assert.match(css, /\.vp-overlay \.sk-shape\.construction\s*\{[^}]*#f59e0b/i);
});

// ---------------------------------------------------------------------------
// P0.4 — Analytic Arc Radius R, Native Rectangle Dimension, & 2-Entity Picking
// ---------------------------------------------------------------------------
test('P0.4 analytic arc radius R dimension updates exact bulge for both minor and major arcs', () => {
  const a: [number, number] = [0, 0];
  const b: [number, number] = [20, 0];

  // Minor arc: target R = 25 mm
  const minorRes = computeAnalyticBulgeForRadius(a, b, 0.3, 25);
  assert.equal(minorRes.ok, true);
  if (minorRes.ok) {
    const arc = arcOf(a, b, minorRes.bulge);
    assert.ok(Math.abs(arc.radius - 25) < 1e-4, `expected R=25, got ${arc.radius}`);
    assert.ok(Math.abs(minorRes.bulge) <= 1, 'minor arc stays minor');
  }

  // Major arc: target R = 25 mm
  const majorRes = computeAnalyticBulgeForRadius(a, b, 1.8, 25);
  assert.equal(majorRes.ok, true);
  if (majorRes.ok) {
    const arc = arcOf(a, b, majorRes.bulge);
    assert.ok(Math.abs(arc.radius - 25) < 1e-4, `expected major R=25, got ${arc.radius}`);
    assert.ok(Math.abs(majorRes.bulge) > 1, 'major arc stays major');
  }

  // Reject radius smaller than half-chord (10 mm)
  const tooSmall = computeAnalyticBulgeForRadius(a, b, 0.3, 5);
  assert.equal(tooSmall.ok, false);

  // End-to-end on sketch polygon + VN
  const sketch = makeSketch([OPEN_ARC_1]);
  const net = importSketchToVectorNetwork(sketch);
  const arcSeg = net.segments.find(s => s.kind === 'arc');
  assert.ok(arcSeg, 'arc segment imported into vector network');

  const shapeRes = applyInlineArcRadiusDimensionToShapes(getSketchShapes(sketch), net, arcSeg.id, 30);
  assert.equal(shapeRes.handled, true);
  assert.equal(shapeRes.ok, true);
  if (shapeRes.handled && shapeRes.ok) {
    const updatedPoly = shapeRes.nextShapes[0] as Polygon;
    const verified = arcOf(updatedPoly.points[0]!, updatedPoly.points[1]!, updatedPoly.bulges![0]!);
    assert.ok(Math.abs(verified.radius - 30) < 1e-4);
  }

  const netRes = applyInlineArcRadiusDimension(net, arcSeg.id, 30);
  assert.equal(netRes.ok, true);
});

test('P0.4 inline segment dimension on native Rectangle preserves kind="rectangle" without polygon conversion', () => {
  const sketch = makeSketch([RECT_A, CIRCLE_B]);
  const net = importSketchToVectorNetwork(sketch);
  // Horizontal edge of RECT_A: y === 0
  const horizSeg = net.segments.find(s => {
    if (s.sourceShapeIndex !== 0) return false;
    const va = net.vertices.find(v => v.id === s.startVertexId);
    const vb = net.vertices.find(v => v.id === s.endVertexId);
    return va && vb && Math.abs(va.y - vb.y) < 1e-4;
  });
  assert.ok(horizSeg, 'found horizontal rectangle edge');

  const res = applyInlineSegmentDimensionToShapes(getSketchShapes(sketch), net, horizSeg.id, 65);
  assert.equal(res.handled, true);
  assert.equal(res.ok, true);
  if (res.handled && res.ok) {
    const updated = res.nextShapes[0]!;
    assert.equal(updated.kind, 'rectangle', 'native rectangle MUST stay kind="rectangle"');
    if (updated.kind === 'rectangle') {
      assert.equal(Math.abs(updated.b[0] - updated.a[0]), 65);
      assert.equal(Math.abs(updated.b[1] - updated.a[1]), 20);
    }
  }
});

test('P0.4 2-entity dimension picking resolves vertex-to-vertex, edge-to-edge, and cross-shape pairs', () => {
  const sketch = makeSketch([POLY_C, CIRCLE_B], { tool: 'dimension' });
  const v0 = resolveCrossShapeAnchor(sketch, 0, 'vertex', 0);
  const v2 = resolveCrossShapeAnchor(sketch, 0, 'vertex', 2);
  const e0 = resolveCrossShapeAnchor(sketch, 0, 'edge', 0);
  const e1 = resolveCrossShapeAnchor(sketch, 0, 'edge', 1);
  const c0 = resolveCrossShapeAnchor(sketch, 1, 'center', 0);
  assert.ok(v0 && v2 && e0 && e1 && c0);

  // Vertex -> Vertex on same polygon -> distance key
  const armV = stepCrossShapeDimensionClick({ sketch, firstAnchor: null, clickedAnchor: v0 });
  assert.equal(armV.kind, 'arm');
  const finishVV = stepCrossShapeDimensionClick({ sketch, firstAnchor: v0, clickedAnchor: v2 });
  assert.equal(finishVV.kind, 'open-single-dim');

  // Edge -> Edge on same polygon -> angle key
  const finishEE = stepCrossShapeDimensionClick({ sketch, firstAnchor: e0, clickedAnchor: e1 });
  assert.equal(finishEE.kind, 'open-single-dim');

  // Edge -> Circle Center across shapes -> cross-shape xdim key
  const finishCross = stepCrossShapeDimensionClick({ sketch, firstAnchor: e0, clickedAnchor: c0 });
  assert.equal(finishCross.kind, 'open-cross-dim');
  if (finishCross.kind === 'open-cross-dim') {
    assert.equal(isCrossShapeDimKey(finishCross.dimKey), true);
  }

  // Vertex hit targets are rendered in Dimension mode in CanvasVnSegmentsAndVerticesSvg
  const svgSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/ui/CanvasVnSegmentsAndVerticesSvg.tsx'),
    'utf8',
  );
  assert.match(svgSrc, /data-vn-dim-vertex=\{v\.id\}/);
});

// ---------------------------------------------------------------------------
// P1.1 — Truthful Constraints: Zero Duplication, Zero Fake No-Ops, 1:1 Parity
// ---------------------------------------------------------------------------
test('P1.1 applying a constraint to a shape in sketch.done NEVER duplicates shapes', () => {
  // Tilted polygon at index 0 (in sketch.done), CIRCLE_B at index 1 (sketch.shape)
  const tiltedPoly: Polygon = {
    kind: 'polygon',
    points: [[10, 40], [50, 44], [52, 72], [10, 70]],
    closed: true,
  };
  const sketch = makeSketch([tiltedPoly, CIRCLE_B]);
  assert.equal(getSketchShapes(sketch).length, 2);

  const res = applyAdaptiveConstraintWithConflictCheck(
    { ...sketch, picked: [{ kind: 'edge', i: 0 }] },
    'horizontal',
    { selectedShapeIndices: [0] },
  );
  assert.equal(res.ok, true, !res.ok ? res.reason : '');
  if (res.ok) {
    const afterShapes = getSketchShapes(res.next);
    assert.equal(afterShapes.length, 2, 'shape count must remain 2 with zero duplication');
    assert.equal(afterShapes[0]!.kind, 'polygon');
    assert.equal(afterShapes[1]!.kind, 'circle');
  }
});

test('P1.1 Fix on Circle/Slot persists fixed=true and blocks numeric transform, Dim on Circle sets editDim, Distance opens cross-shape dim', () => {
  const sketch = makeSketch([CIRCLE_B, SLOT_D]);

  // 1. Fix on Circle persists fixed=true and blocks applyNumericBoxTransform
  const fixCircle = applyAdaptiveConstraintWithConflictCheck(sketch, 'fix', { selectedShapeIndices: [0] });
  assert.equal(fixCircle.ok, true);
  if (fixCircle.ok) {
    const fixedCircle = getSketchShapes(fixCircle.next)[0]!;
    assert.equal(isShapeFixed(fixedCircle), true);
    const moved = applyNumericBoxTransform(getSketchShapes(fixCircle.next), [0], { cx: 200, cy: 200 });
    assert.deepEqual((moved[0] as Extract<SketchShape, { kind: 'circle' }>).c, CIRCLE_B.c, 'fixed circle must not move');
  }

  // 2. Dim on Circle mutates expressions.diameter and opens editDim='diameter'
  const dimCircle = applyAdaptiveConstraintWithConflictCheck(sketch, 'dimension', { selectedShapeIndices: [0] });
  assert.equal(dimCircle.ok, true);
  if (dimCircle.ok) {
    assert.equal(dimCircle.next.editDim, 'diameter');
    const c = getSketchShapes(dimCircle.next)[0] as Extract<SketchShape, { kind: 'circle' }>;
    assert.equal(c.expressions?.diameter, '24');
  }

  // 3. Distance on 2 shapes opens a real cross-shape xdim key (no fake empty-Map no-op)
  const distRes = applyAdaptiveConstraintWithConflictCheck(sketch, 'distance', { selectedShapeIndices: [0, 1] });
  assert.equal(distRes.ok, true);
  if (distRes.ok) {
    assert.equal(isCrossShapeDimKey(distRes.next.editDim), true);
  }
});

test('P1.1 1:1 parity between evaluateAdaptiveConstraintsForSelection and applyAdaptiveConstraintWithConflictCheck', () => {
  // Slot H/V
  const slotSketch = makeSketch([SLOT_D]);
  const slotEval = evaluateAdaptiveConstraintsForSelection(slotSketch, { selectedShapeIndices: [0] });
  for (const item of slotEval.enabledItems) {
    const applied = applyAdaptiveConstraintWithConflictCheck(slotSketch, item.id, { selectedShapeIndices: [0] });
    assert.equal(applied.ok, true, `Enabled constraint "${item.id}" on Slot must succeed, got: ${!applied.ok ? applied.reason : ''}`);
  }

  // Arc + Arc (Equal, Coincident, Tangent, Distance)
  const arcSketch = makeSketch([OPEN_ARC_1, OPEN_ARC_2]);
  const arcEval = evaluateAdaptiveConstraintsForSelection(arcSketch, { selectedShapeIndices: [0, 1] });
  for (const item of arcEval.enabledItems) {
    const applied = applyAdaptiveConstraintWithConflictCheck(arcSketch, item.id, { selectedShapeIndices: [0, 1] });
    assert.equal(applied.ok, true, `Enabled constraint "${item.id}" on Arc+Arc must succeed, got: ${!applied.ok ? applied.reason : ''}`);
  }

  // Rect + Rect: parallel/perpendicular/symmetric/coincident must be DISABLED; equal & distance ENABLED and succeed
  const rect2: SketchShape = { kind: 'rectangle', a: [60, 0], b: [90, 30] };
  const rectPairSketch = makeSketch([RECT_A, rect2]);
  const rectPairEval = evaluateAdaptiveConstraintsForSelection(rectPairSketch, { selectedShapeIndices: [0, 1] });
  const enabledIds = new Set(rectPairEval.enabledItems.map(i => i.id));
  assert.equal(enabledIds.has('parallel'), false, 'Rect+Rect should not enable unsupported parallel');
  assert.equal(enabledIds.has('perpendicular'), false, 'Rect+Rect should not enable unsupported perpendicular');
  assert.equal(enabledIds.has('coincident'), false, 'Rect+Rect should not enable unsupported coincident');
  assert.equal(enabledIds.has('symmetric'), false, 'Rect+Rect should not enable unsupported symmetric');
  assert.equal(enabledIds.has('equal'), true);
  for (const item of rectPairEval.enabledItems) {
    const applied = applyAdaptiveConstraintWithConflictCheck(rectPairSketch, item.id, { selectedShapeIndices: [0, 1] });
    assert.equal(applied.ok, true, `Enabled constraint "${item.id}" on Rect+Rect must succeed`);
  }

  // Armed sub-entity picker hits edges and vertices accurately
  const edgeHit = pickSubEntityForArmedConstraint([POLY_C], [30, 40.5], 2, 'horizontal');
  assert.ok(edgeHit && edgeHit.pick.kind === 'edge' && edgeHit.pick.i === 0);
  const vertHit = pickSubEntityForArmedConstraint([POLY_C], [10.3, 40.2], 2, 'fix');
  assert.ok(vertHit && vertHit.pick.kind === 'point' && vertHit.pick.i === 0);
});
