import test from 'node:test';
import assert from 'node:assert/strict';
import type { SketchShape } from '@barocss/cad-model/sketch';
import {
  alignSelectedShapes,
  applyNumericBoxTransform,
  cloneSelectedShapes,
  computeAltRedlineGuides,
  computeScaledBox,
  computeSelectionBounds,
  computeShapeBounds,
  deleteSelectedShapes,
  distributeSelectedShapes,
  duplicateStepRepeatShapes,
  flipSelectedShapes,
  formatSelectionDimensionLabel,
  hitTestSketchShape,
  rotateSelectedShapes,
  scaleSelectedShapes,
  selectShapesInMarquee,
  snapRotationAngleDeg,
  translateSelectedShapes,
} from '../src/sketch/sketch2dTransform';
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
