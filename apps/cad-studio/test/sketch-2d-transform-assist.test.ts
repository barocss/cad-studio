import test from 'node:test';
import assert from 'node:assert/strict';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import {
  alignSelectedShapes,
  applyCircleDiameterDimension,
  applyNumericBoxTransform,
  applySlotLengthDimension,
  applySlotRadiusDimension,
  clampRegularPolygonSides,
  cloneSelectedShapes,
  computeAltRedlineGuides,
  computeScaledBox,
  computeSelectionBounds,
  computeShapeBounds,
  isDegenerateSketchShape,
  createRegularPolygonShape,
  deleteSelectedShapes,
  distributeSelectedShapes,
  duplicateStepRepeatShapes,
  flipSelectedShapes,
  formatSelectionDimensionLabel,
  getSketchGeometricConstraints,
  hitTestSketchShape,
  mirrorCopyShapesAcrossLine,
  resolveMirrorAxisForMode,
  rotateSelectedShapes,
  scaleSelectedShapes,
  selectShapesInMarquee,
  snapRotationAngleDeg,
  translateSelectedShapes,
  validatePositiveSketchDimension,
} from '../src/sketch/sketch2dTransform';
import {
  applyPrecisionCommitToSlot,
  constrainSlotWidthByPrecision,
  createPrecisionDrawState,
  parsePrecisionExpression,
} from '../src/sketch/precisionDrawInput';
import { applyAdaptiveConstraintWithConflictCheck } from '../src/sketch/constraintContextBar';
import {
  rotateShapeAround,
  scaleShapeFromBox,
  translateShape,
} from '../src/sketch/sketch2dTransformOps';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';
import {
  createEmptyCanvasVectorNetwork,
  penEndChain,
  penPlaceVertexWithSymmetry,
  toggleVertexSmoothSharp,
} from '../src/sketch/canvasVectorNetwork';

const circleShape = (cx: number, cy: number, r: number): SketchShape => ({
  kind: 'circle',
  c: [cx, cy],
  r,
});

const rectShape = (x0: number, y0: number, x1: number, y1: number): SketchShape => ({
  kind: 'rectangle',
  a: [x0, y0],
  b: [x1, y1],
});

test('#103 Circle hit-test (fill & stroke), drag-move, and 8-handle scale preserve exact analytic Circle radius', () => {
  const shapes: SketchShape[] = [circleShape(20, 15, 10)];

  // Click fill center and stroke rim
  assert.equal(hitTestSketchShape(shapes, [20, 15], 2), 0);
  assert.equal(hitTestSketchShape(shapes, [30, 15], 2), 0);
  assert.equal(hitTestSketchShape(shapes, [60, 60], 2), null);

  // Drag-move by (+12, -5)
  const moved = translateSelectedShapes(shapes, [0], 12, -5);
  assert.equal(moved[0].kind, 'circle');
  if (moved[0].kind === 'circle') {
    assert.deepEqual(moved[0].c, [32, 10]);
    assert.equal(moved[0].r, 10);
  }

  // 8-handle scale dragging East handle from x=42 to x=52 -> diameter 20 -> 30, r=15 (still analytic circle!)
  const baseBox = computeSelectionBounds(moved, [0])!;
  assert.equal(baseBox.width, 20);
  assert.equal(formatSelectionDimensionLabel(moved, [0], baseBox), 'Ø 20.0 mm');

  const nextBox = computeScaledBox(baseBox, 'e', [52, 10], { lockAspect: false, fromCenter: false });
  const scaled = scaleSelectedShapes(moved, [0], baseBox, nextBox);
  assert.equal(scaled[0].kind, 'circle');
  if (scaled[0].kind === 'circle') {
    assert.equal(scaled[0].r, 15);
    assert.equal(scaled[0].c[0], 37);
    assert.equal(scaled[0].c[1], 10);
  }

  // Symmetric Alt+corner scale from center
  const centerBox = computeScaledBox(baseBox, 'ne', [47, 25], { lockAspect: true, fromCenter: true });
  assert.equal(centerBox.cx, baseBox.cx);
  assert.equal(centerBox.cy, baseBox.cy);
  assert.equal(centerBox.width, 30);
  assert.equal(centerBox.height, 30);
});

test('#103 multi-shape bounding box scale, rotate, and 15° Shift snap', () => {
  const shapes: SketchShape[] = [rectShape(0, 0, 20, 10), circleShape(40, 5, 5)];
  const groupBox = computeSelectionBounds(shapes, [0, 1])!;
  assert.equal(groupBox.minX, 0);
  assert.equal(groupBox.maxX, 45);
  assert.equal(groupBox.width, 45);
  assert.equal(groupBox.height, 10);

  // Shift rotation snaps to 15°
  assert.equal(snapRotationAngleDeg(41.2, true), 45);
  assert.equal(snapRotationAngleDeg(-13.8, true), -15);
  assert.equal(snapRotationAngleDeg(41.25, false), 41.25);

  // Rotate Rect + Circle by 45° around group center -> Rect becomes 4-point closed Polygon, Circle stays Circle
  const rotated = rotateSelectedShapes(shapes, [0, 1], [groupBox.cx, groupBox.cy], 45);
  assert.equal(rotated[0].kind, 'polygon');
  if (rotated[0].kind === 'polygon') {
    assert.equal(rotated[0].closed, true);
    assert.equal(rotated[0].points.length, 4);
  }
  assert.equal(rotated[1].kind, 'circle');
  assert.equal(formatSelectionDimensionLabel(shapes, [0, 1], groupBox, 45), '∠ 45.0°');
});

test('#103 marquee multi-select, Alt+Drag clone, Cmd+D step-and-repeat, Arrow nudge, Flip H/V & numeric transform', () => {
  const shapes: SketchShape[] = [
    circleShape(10, 10, 5),
    rectShape(30, 5, 50, 15),
    circleShape(90, 90, 5),
  ];

  // Marquee intersects shapes 0 and 1, excluding shape 2
  const hit = selectShapesInMarquee(shapes, [0, 0], [55, 25]);
  assert.deepEqual(hit, [0, 1]);

  // Alt+Drag duplicate
  const altCloned = cloneSelectedShapes(shapes, [0], 15, 0);
  assert.equal(altCloned.shapes.length, 4);
  assert.deepEqual(altCloned.newIndices, [3]);
  assert.equal(altCloned.shapes[3].kind, 'circle');
  if (altCloned.shapes[3].kind === 'circle') {
    assert.deepEqual(altCloned.shapes[3].c, [25, 10]);
  }

  // Cmd+D Step-and-Repeat move delta
  const stepDup = duplicateStepRepeatShapes(shapes, [0], { kind: 'move', dx: 20, dy: 0 });
  assert.equal(stepDup.shapes.length, 4);
  if (stepDup.shapes[3].kind === 'circle') {
    assert.deepEqual(stepDup.shapes[3].c, [30, 10]);
  }

  // Arrow nudge (1 mm & Shift 10 mm)
  const nudged1 = translateSelectedShapes(shapes, [0], 1, 0);
  const nudged10 = translateSelectedShapes(nudged1, [0], 0, 10);
  if (nudged10[0].kind === 'circle') {
    assert.deepEqual(nudged10[0].c, [11, 20]);
  }

  // Flip H / Flip V across selection center (and arc bulge inversion on polygon)
  const polyWithArc: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [20, 0], [20, 10]],
    closed: true,
    bulges: [0.5, 0, 0],
  };
  const flipped = flipSelectedShapes([polyWithArc], [0], 'horizontal');
  assert.equal(flipped[0].kind, 'polygon');
  if (flipped[0].kind === 'polygon') {
    assert.equal(flipped[0].bulges?.[0], -0.5);
    assert.deepEqual(flipped[0].points[0], [20, 0]);
    assert.deepEqual(flipped[0].points[1], [0, 0]);
  }

  // Numeric Transform Inspector edit
  const resized = applyNumericBoxTransform(shapes, [0], { cx: 50, cy: 25, width: 30, height: 30 });
  if (resized[0].kind === 'circle') {
    assert.deepEqual(resized[0].c, [50, 25]);
    assert.equal(resized[0].r, 15);
  }

  // Delete selected
  const afterDel = deleteSelectedShapes(shapes, [0, 2]);
  assert.equal(afterDel.length, 1);
  assert.equal(afterDel[0].kind, 'rectangle');
});

test('#103 Align (all 6 modes) and Distribute (Horizontal & Vertical equal gap)', () => {
  const shapes: SketchShape[] = [
    rectShape(0, 0, 10, 10),
    rectShape(20, 30, 40, 40),
    rectShape(80, 10, 100, 30),
  ];

  const alignLeft = alignSelectedShapes(shapes, [0, 1, 2], 'left');
  assert.equal(computeShapeBounds(alignLeft[0])!.minX, 0);
  assert.equal(computeShapeBounds(alignLeft[1])!.minX, 0);
  assert.equal(computeShapeBounds(alignLeft[2])!.minX, 0);

  const alignRight = alignSelectedShapes(shapes, [0, 1, 2], 'right');
  assert.equal(computeShapeBounds(alignRight[0])!.maxX, 100);
  assert.equal(computeShapeBounds(alignRight[1])!.maxX, 100);

  const alignCenterH = alignSelectedShapes(shapes, [0, 1, 2], 'center-h');
  assert.equal(computeShapeBounds(alignCenterH[0])!.cx, 50);
  assert.equal(computeShapeBounds(alignCenterH[1])!.cx, 50);

  const alignTop = alignSelectedShapes(shapes, [0, 1, 2], 'top');
  assert.equal(computeShapeBounds(alignTop[0])!.maxY, 40);
  assert.equal(computeShapeBounds(alignTop[2])!.maxY, 40);

  const alignBottom = alignSelectedShapes(shapes, [0, 1, 2], 'bottom');
  assert.equal(computeShapeBounds(alignBottom[1])!.minY, 0);
  assert.equal(computeShapeBounds(alignBottom[2])!.minY, 0);

  const alignCenterV = alignSelectedShapes(shapes, [0, 1, 2], 'center-v');
  assert.equal(computeShapeBounds(alignCenterV[0])!.cy, 20);
  assert.equal(computeShapeBounds(alignCenterV[1])!.cy, 20);

  // Distribute H: widths are 10, 20, 20 over span 0..100 -> total free gap = 50 -> 25mm each!
  const distH = distributeSelectedShapes(shapes, [0, 1, 2], 'horizontal');
  const b0 = computeShapeBounds(distH[0])!;
  const b1 = computeShapeBounds(distH[1])!;
  const b2 = computeShapeBounds(distH[2])!;
  assert.equal(b1.minX - b0.maxX, 25);
  assert.equal(b2.minX - b1.maxX, 25);

  // Distribute V: heights are 10 (y=0..10), 20 (y=10..30), 10 (y=30..40) -> 0mm gap
  const vShapes: SketchShape[] = [
    rectShape(0, 0, 10, 10),
    rectShape(0, 12, 10, 22),
    rectShape(0, 60, 10, 70),
  ];
  const distV = distributeSelectedShapes(vShapes, [0, 1, 2], 'vertical');
  const vb0 = computeShapeBounds(distV[0])!;
  const vb1 = computeShapeBounds(distV[1])!;
  const vb2 = computeShapeBounds(distV[2])!;
  assert.equal(vb1.minY - vb0.maxY, 20);
  assert.equal(vb2.minY - vb1.maxY, 20);
});

test('#103 Alt-hover Red-Line distance guides compute exact horizontal/vertical gaps', () => {
  const selBox = computeShapeBounds(rectShape(0, 0, 20, 20))!;
  const otherBox = computeShapeBounds(rectShape(35, 30, 55, 50))!;
  const guides = computeAltRedlineGuides(selBox, otherBox);
  const gapX = guides.find(g => g.kind === 'gap-x');
  const gapY = guides.find(g => g.kind === 'gap-y');
  assert.ok(gapX);
  assert.ok(gapY);
  assert.equal(gapX.distanceMm, 15);
  assert.equal(gapX.label, '15 mm');
  assert.equal(gapY.distanceMm, 10);
  assert.equal(gapY.label, '10 mm');
});

test('#103 Tiger polish: Sym Y second open whisker stroke tracks independent mirrored chain with zero stray line', () => {
  let net = createEmptyCanvasVectorNetwork('pen');
  // Draw 1st closed symmetric diamond touching Y axis at top & bottom
  net = penPlaceVertexWithSymmetry(net, [0, 30], 'y', null, {}, 2.0).next;
  net = penPlaceVertexWithSymmetry(net, [25, 10], 'y', null, {}, 2.0).next;
  net = penPlaceVertexWithSymmetry(net, [0, -20], 'y', null, {}, 2.0).next;
  // End chain (Escape) and draw a 2nd independent open whisker stroke off-axis!
  net = penEndChain(net);
  assert.equal(net.activeVertexId, null);
  assert.equal(net.mirroredActiveVertexId, null);

  const beforeSegCount = net.segments.length;
  net = penPlaceVertexWithSymmetry(net, [32, 0], 'y', null, {}, 2.0).next;
  net = penPlaceVertexWithSymmetry(net, [58, -5], 'y', null, {}, 2.0).next;
  // Exactly 2 new segments created: primary whisker (32,0)->(58,-5) and mirrored (-32,0)->(-58,-5)
  assert.equal(net.segments.length, beforeSegCount + 2);
  const newSegs = net.segments.slice(beforeSegCount);
  const vertById = new Map(net.vertices.map(v => [v.id, v]));
  for (const s of newSegs) {
    const a = vertById.get(s.startVertexId)!;
    const b = vertById.get(s.endVertexId)!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    assert.ok(Math.abs(len - Math.hypot(26, -5)) < 0.2, `Unexpected stray mirrored segment length: ${len}`);
  }
});

test('#103 Tiger polish: double-click vertex Smooth <-> Sharp toggle works bidirectionally even on independent Bézier handles', () => {
  let net = createEmptyCanvasVectorNetwork('select');
  net = {
    ...net,
    vertices: [
      { id: 'v1', x: 0, y: 0, tangentSymmetry: 'independent' },
      { id: 'v2', x: 20, y: 20, tangentSymmetry: 'independent' },
      { id: 'v3', x: 40, y: 0, tangentSymmetry: 'independent' },
    ],
    segments: [
      { id: 's1', startVertexId: 'v1', endVertexId: 'v2', kind: 'line' },
      { id: 's2', startVertexId: 'v2', endVertexId: 'v3', kind: 'line' },
    ],
  };

  // Sharp -> Smooth
  const smooth = toggleVertexSmoothSharp(net, 'v2');
  assert.equal(smooth.mode, 'smooth');
  assert.equal(smooth.next.segments[0].kind, 'cubic-bezier');
  assert.equal(smooth.next.segments[1].kind, 'cubic-bezier');

  // Simulate re-imported vertex where tangentSymmetry became 'independent' while handles remain non-zero
  const importedSmooth = {
    ...smooth.next,
    vertices: smooth.next.vertices.map(v =>
      v.id === 'v2' ? { ...v, tangentSymmetry: 'independent' as const } : v,
    ),
  };
  const backToSharp = toggleVertexSmoothSharp(importedSmooth, 'v2');
  assert.equal(backToSharp.mode, 'sharp');
  const s1After = backToSharp.next.segments.find(s => s.id === 's1')!;
  const s2After = backToSharp.next.segments.find(s => s.id === 's2')!;
  if (s1After.kind === 'cubic-bezier') {
    assert.deepEqual(s1After.tangentEnd, [0, 0]);
  }
  if (s2After.kind === 'cubic-bezier') {
    assert.deepEqual(s2After.tangentStart, [0, 0]);
  }
});

test('#639 regular polygon supports 3..64 sides, center/radius/angle placement, and clamping', () => {
  assert.equal(clampRegularPolygonSides(2), 3);
  assert.equal(clampRegularPolygonSides(6), 6);
  assert.equal(clampRegularPolygonSides(64), 64);
  assert.equal(clampRegularPolygonSides(99), 64);
  assert.equal(clampRegularPolygonSides(Number.NaN), 6);

  const oct = createRegularPolygonShape([10, 20], 30, 8, Math.PI / 4);
  assert.equal(oct.kind, 'polygon');
  assert.equal(oct.closed, true);
  assert.equal(oct.points.length, 8);
  assert.equal(oct.bulges?.length, 8);
  // First vertex sits at angle pi/4 on circle of radius 30 centered at (10, 20)
  const expectedX = 10 + Math.cos(Math.PI / 4) * 30;
  const expectedY = 20 + Math.sin(Math.PI / 4) * 30;
  assert.ok(Math.abs(oct.points[0]![0] - expectedX) < 1e-3);
  assert.ok(Math.abs(oct.points[0]![1] - expectedY) < 1e-3);

  const poly64 = createRegularPolygonShape([0, 0], 15, 64);
  assert.equal(poly64.points.length, 64);
  assert.equal(poly64.closed, true);
});

test('#629 cross-shape parallel and equal constraints persist and decrement DOF truthfully', () => {
  const lineA: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [30, 15]],
    closed: false,
    bulges: [0, 0],
  };
  const lineB: SketchShape = {
    kind: 'polygon',
    points: [[10, 40], [45, 50]],
    closed: false,
    bulges: [0, 0],
  };
  const baseSketch: SketchState = {
    plane: xyPlane,
    tool: 'select',
    done: [lineA],
    shape: lineB,
  };

  assert.equal(computeSketchDofReport(baseSketch)?.dof, 8);

  // Parallel on 2 non-H/V open lines: 4 -> 3 (persisted, never 4 -> 4)
  const parRes = applyAdaptiveConstraintWithConflictCheck(baseSketch, 'parallel', { selectedShapeIndices: [0, 1] });
  assert.equal(parRes.ok, true);
  if (!parRes.ok) return;
  assert.equal(parRes.dofBefore, 8);
  assert.equal(parRes.dofAfter, 7);
  assert.equal(computeSketchDofReport(parRes.next)?.dof, 7);
  assert.equal(getSketchGeometricConstraints(parRes.next).length, 1);
  assert.equal(getSketchGeometricConstraints(parRes.next)[0]?.kind, 'parallel');

  // Applying Equal after Parallel further reduces DOF: 3 -> 2
  const eqAfterPar = applyAdaptiveConstraintWithConflictCheck(parRes.next, 'equal', { selectedShapeIndices: [0, 1] });
  assert.equal(eqAfterPar.ok, true);
  if (!eqAfterPar.ok) return;
  assert.equal(eqAfterPar.dofBefore, 7);
  assert.equal(eqAfterPar.dofAfter, 6);
  assert.equal(getSketchGeometricConstraints(eqAfterPar.next).length, 2);

  // Applying Parallel again on the same pair is deduplicated (no bogus extra DOF drop)
  const parDup = applyAdaptiveConstraintWithConflictCheck(parRes.next, 'parallel', { selectedShapeIndices: [0, 1] });
  assert.equal(parDup.ok, true);
  if (parDup.ok) {
    assert.equal(getSketchGeometricConstraints(parDup.next).length, 1);
    assert.equal(parDup.dofAfter, 7);
  }

  // Equal on 2 circles: 3 -> 2
  const circleSketch: SketchState = {
    plane: xyPlane,
    tool: 'select',
    done: [{ kind: 'circle', c: [0, 0], r: 10 }],
    shape: { kind: 'circle', c: [40, 0], r: 18 },
  };
  const eqCirc = applyAdaptiveConstraintWithConflictCheck(circleSketch, 'equal', { selectedShapeIndices: [0, 1] });
  assert.equal(eqCirc.ok, true);
  if (eqCirc.ok) {
    assert.equal(eqCirc.dofBefore, 6);
    assert.equal(eqCirc.dofAfter, 5);
  }

  // Equal on 2 rectangles: 4 -> 3
  const rectSketch: SketchState = {
    plane: xyPlane,
    tool: 'select',
    done: [{ kind: 'rectangle', a: [0, 0], b: [20, 10] }],
    shape: { kind: 'rectangle', a: [40, 0], b: [70, 25] },
  };
  const eqRect = applyAdaptiveConstraintWithConflictCheck(rectSketch, 'equal', { selectedShapeIndices: [0, 1] });
  assert.equal(eqRect.ok, true);
  if (eqRect.ok) {
    assert.equal(eqRect.dofBefore, 8);
    assert.equal(eqRect.dofAfter, 7);
  }
});

test('#627 non-positive sketch dimensions (0 or negative) are rejected and preserve prior geometry', () => {
  assert.equal(validatePositiveSketchDimension(0).ok, false);
  assert.equal(validatePositiveSketchDimension(-5).ok, false);
  assert.equal(validatePositiveSketchDimension(Number.NaN).ok, false);
  assert.equal(validatePositiveSketchDimension(12.5).ok, true);

  const slot: Extract<SketchShape, { kind: 'slot' }> = { kind: 'slot', a: [0, 0], b: [40, 0], r: 8 };
  assert.deepEqual(applySlotLengthDimension(slot, 0), slot, '0 slot length must preserve prior geometry');
  assert.deepEqual(applySlotLengthDimension(slot, -10), slot, 'negative slot length must preserve prior geometry');
  assert.deepEqual(applySlotRadiusDimension(slot, 0), slot, '0 slot radius must preserve prior geometry');
  assert.deepEqual(applySlotRadiusDimension(slot, -3), slot, 'negative slot radius must preserve prior geometry');

  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [10, 10], r: 12 };
  assert.deepEqual(applyCircleDiameterDimension(circle, 0), circle, '0 circle diameter must preserve prior geometry');
  assert.deepEqual(applyCircleDiameterDimension(circle, -20), circle, 'negative circle diameter must preserve prior geometry');

  const rects: SketchShape[] = [rectShape(0, 0, 40, 20)];
  assert.deepEqual(applyNumericBoxTransform(rects, [0], { width: 0 }), rects, '0 width must preserve prior rect');
  assert.deepEqual(applyNumericBoxTransform(rects, [0], { height: -15 }), rects, 'negative height must preserve prior rect');

  // Precision input rejects <= 0 with clear error and does not clamp slot width to 0.5
  const fieldSpec = createPrecisionDrawState('slot-width').fields[0]!;
  const zeroParse = parsePrecisionExpression('0', {}, fieldSpec);
  assert.equal(zeroParse.ok, false);
  const negParse = parsePrecisionExpression('-12', {}, fieldSpec);
  assert.equal(negParse.ok, false);
  const zeroSlotW = constrainSlotWidthByPrecision([0, 0], [40, 0], [20, 0], null);
  assert.equal(zeroSlotW.r, 0);
  const preservedSlot = applyPrecisionCommitToSlot(slot, 2, [20, 0], null);
  assert.equal(preservedSlot.r, 8, '0-width slot commit must preserve prior slot radius');
});

test('#1476 2D Sketch Mirror supports Origin Y (X=0), Origin X (Y=0), Picked Line, and Bounds axis modes', () => {
  const shapes: SketchShape[] = [rectShape(20, 10, 40, 30)];

  // Origin Y-axis (X = 0): mirrors X=[20, 40] -> X=[-40, -20]
  const axisY = resolveMirrorAxisForMode(shapes, [0], 'origin-y', 'mirror-h');
  assert.ok(axisY);
  const mirY = mirrorCopyShapesAcrossLine(shapes, [0], axisY[0], axisY[1]);
  assert.equal(mirY.ok, true);
  if (mirY.ok) {
    const added = mirY.shapes[mirY.addedIndices[0]!];
    assert.equal(added?.kind, 'rectangle');
    if (added?.kind === 'rectangle') {
      assert.equal(Math.min(added.a[0], added.b[0]), -40);
      assert.equal(Math.max(added.a[0], added.b[0]), -20);
      assert.equal(Math.min(added.a[1], added.b[1]), 10);
      assert.equal(Math.max(added.a[1], added.b[1]), 30);
    }
  }

  // Origin X-axis (Y = 0): mirrors Y=[10, 30] -> Y=[-30, -10]
  const axisX = resolveMirrorAxisForMode(shapes, [0], 'origin-x', 'mirror-v');
  assert.ok(axisX);
  const mirX = mirrorCopyShapesAcrossLine(shapes, [0], axisX[0], axisX[1]);
  assert.equal(mirX.ok, true);
  if (mirX.ok) {
    const added = mirX.shapes[mirX.addedIndices[0]!];
    assert.equal(added?.kind, 'rectangle');
    if (added?.kind === 'rectangle') {
      assert.equal(Math.min(added.a[0], added.b[0]), 20);
      assert.equal(Math.max(added.a[0], added.b[0]), 40);
      assert.equal(Math.min(added.a[1], added.b[1]), -30);
      assert.equal(Math.max(added.a[1], added.b[1]), -10);
    }
  }

  // Picked construction/reference line (X = 10): mirrors X=[20, 40] -> X=[-20, 0]
  const pickedAxis = resolveMirrorAxisForMode(shapes, [0], 'pick-line', 'mirror-h', [[10, -50], [10, 50]]);
  assert.ok(pickedAxis);
  const mirPicked = mirrorCopyShapesAcrossLine(shapes, [0], pickedAxis[0], pickedAxis[1]);
  assert.equal(mirPicked.ok, true);
  if (mirPicked.ok) {
    const added = mirPicked.shapes[mirPicked.addedIndices[0]!];
    assert.equal(added?.kind, 'rectangle');
    if (added?.kind === 'rectangle') {
      assert.equal(Math.min(added.a[0], added.b[0]), -20);
      assert.equal(Math.max(added.a[0], added.b[0]), 0);
    }
  }

  // Pick-line mode without a picked line returns null (prompts user to pick a line)
  assert.equal(resolveMirrorAxisForMode(shapes, [0], 'pick-line', 'mirror-h', null), null);
});

test('#1620: polygon translate, rotate, scale, flip, and oblique mirror update/strip stale fix/distance rules and swap/clear hv', () => {
  const constrainedRect: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
    hv: { h: [0, 2], v: [1, 3] },
    rules: [
      { kind: 'fix', point: 0, at: [0, 0] },
      { kind: 'distance', a: 0, b: 2, value: 44.72136 },
      { kind: 'dx', a: 0, b: 1, value: 40 },
      { kind: 'parallel', a: 0, b: 2 },
    ],
  };

  // 1. translateShape updates fix.at to moved vertex position
  const translated = translateShape(constrainedRect, 10, 5) as Polygon;
  assert.deepEqual(translated.points[0], [10, 5]);
  const translatedFix = translated.rules?.find(r => r.kind === 'fix');
  assert.ok(translatedFix && translatedFix.kind === 'fix');
  assert.deepEqual(translatedFix.at, [10, 5]);
  assert.deepEqual(translated.hv, { h: [0, 2], v: [1, 3] });

  // 2. rotateShapeAround 90° swaps hv.h <-> hv.v, swaps dx -> dy, and updates fix.at
  const rot90 = rotateShapeAround(constrainedRect, [20, 10], 90) as Polygon;
  assert.deepEqual(rot90.hv, { h: [1, 3], v: [0, 2] });
  const rot90Fix = rot90.rules?.find(r => r.kind === 'fix');
  assert.ok(rot90Fix && rot90Fix.kind === 'fix');
  assert.deepEqual(rot90Fix.at, rot90.points[0]);
  assert.ok(rot90.rules?.some(r => r.kind === 'dy'), '90° rotation must convert dx rule to dy');
  assert.equal(rot90.rules?.some(r => r.kind === 'dx'), false);

  // 3. rotateShapeAround 45° clears hv and axis-locked dx, updates fix.at to rotated vertex
  const rot45 = rotateShapeAround(constrainedRect, [20, 10], 45) as Polygon;
  assert.equal(rot45.hv, undefined);
  const rot45Fix = rot45.rules?.find(r => r.kind === 'fix');
  assert.ok(rot45Fix && rot45Fix.kind === 'fix');
  assert.deepEqual(rot45Fix.at, rot45.points[0]);
  assert.equal(rot45.rules?.some(r => r.kind === 'dx'), false);
  assert.ok(rot45.rules?.some(r => r.kind === 'distance'), 'rigid rotation preserves distance rule');

  // 4. scaleShapeFromBox strips stale fix and distance/dx rules while keeping topological parallel
  const baseBox = computeShapeBounds(constrainedRect)!;
  const nextBox = computeScaledBox(baseBox, 'ne', [80, 40]);
  const scaled = scaleShapeFromBox(constrainedRect, baseBox, nextBox) as Polygon;
  assert.equal(scaled.rules?.some(r => r.kind === 'fix'), false);
  assert.equal(scaled.rules?.some(r => r.kind === 'distance'), false);
  assert.equal(scaled.rules?.some(r => r.kind === 'dx'), false);
  assert.ok(scaled.rules?.some(r => r.kind === 'parallel'));

  // 5. flipSelectedShapes updates fix.at to flipped vertex [40, 0]
  const flipped = flipSelectedShapes([constrainedRect], [0], 'horizontal')[0] as Polygon;
  assert.deepEqual(flipped.points[0], [40, 0]);
  const flippedFix = flipped.rules?.find(r => r.kind === 'fix');
  assert.ok(flippedFix && flippedFix.kind === 'fix');
  assert.deepEqual(flippedFix.at, [40, 0]);

  // 6. mirrorCopyShapesAcrossLine across 45° swaps hv and strips fix
  const mir45 = mirrorCopyShapesAcrossLine([constrainedRect], [0], [0, 0], [10, 10]);
  assert.equal(mir45.ok, true);
  if (mir45.ok) {
    const copy45 = mir45.shapes[mir45.addedIndices[0]!] as Polygon;
    assert.deepEqual(copy45.hv, { h: [1, 3], v: [0, 2] });
    assert.equal(copy45.rules?.some(r => r.kind === 'fix'), false);
    assert.ok(copy45.rules?.some(r => r.kind === 'dy'));
  }

  // 7. mirrorCopyShapesAcrossLine across 30° oblique axis clears hv and axis-locked rules
  const mir30 = mirrorCopyShapesAcrossLine([constrainedRect], [0], [0, 0], [Math.cos(Math.PI / 6) * 10, Math.sin(Math.PI / 6) * 10]);
  assert.equal(mir30.ok, true);
  if (mir30.ok) {
    const copy30 = mir30.shapes[mir30.addedIndices[0]!] as Polygon;
    assert.equal(copy30.hv, undefined);
    assert.equal(copy30.rules?.some(r => r.kind === 'fix'), false);
    assert.equal(copy30.rules?.some(r => r.kind === 'dx' || r.kind === 'dy'), false);
  }
});

test('non-finite inputs are rejected cleanly in bounds, degeneracy, translate, and rotate (#1617, #1660)', () => {
  const nanCirc: SketchShape = { kind: 'circle', c: [NaN, 0], r: 10 };
  const infCirc: SketchShape = { kind: 'circle', c: [0, 0], r: Infinity };
  const nanRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [NaN, 10] };
  const nanSlot: SketchShape = { kind: 'slot', a: [0, 0], b: [10, 0], r: NaN };

  assert.equal(isDegenerateSketchShape(nanCirc), true);
  assert.equal(isDegenerateSketchShape(infCirc), true);
  assert.equal(isDegenerateSketchShape(nanRect), true);
  assert.equal(isDegenerateSketchShape(nanSlot), true);
  assert.equal(computeShapeBounds(nanCirc), null);
  assert.equal(computeShapeBounds(infCirc), null);
  assert.equal(computeShapeBounds(nanRect), null);
  assert.equal(computeShapeBounds(nanSlot), null);

  const validCirc: SketchShape = { kind: 'circle', c: [10, 20], r: 5 };
  assert.deepEqual(translateShape(validCirc, NaN, 0), validCirc);
  assert.deepEqual(translateShape(validCirc, 0, Infinity), validCirc);
  assert.deepEqual(rotateShapeAround(validCirc, [0, 0], NaN), validCirc);
  assert.deepEqual(rotateShapeAround(validCirc, [0, 0], Infinity), validCirc);
  assert.deepEqual(rotateShapeAround(validCirc, [NaN, 0], 90), validCirc);
});
