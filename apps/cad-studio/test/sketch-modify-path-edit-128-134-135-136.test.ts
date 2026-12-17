import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import { arcOf, shapeNode, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import {
  computeDeadzonedVertexDragTarget,
  translateVectorNetworkSegments,
  unifySketchVectorNetwork,
  type CanvasVectorNetwork,
} from '../src/sketch/canvasVectorNetwork.ts';
import {
  mirrorCopySelectedShapes,
  offsetSelectedShapes,
  toggleConstructionOnShapes,
} from '../src/sketch/sketch2dTransform.ts';
import {
  MODIFY_FLYOUT_SECTIONS,
  MODIFY_FLYOUT_TOOLS,
  resolveActiveSketchDockSlot,
  resolveModifyDockLabelKey,
} from '../src/sketch/sketchToolDockModel.ts';
import { outlineStrokeToClosedProfile } from '../src/sketch/sketchVectorWaveB.ts';
import { enMessages as enJson } from '../src/i18n/locales/index.js';
import { koMessages as koJson } from '../src/i18n/locales/index.js';
test('#128 Modify flyout sections, dynamic dock labels, zero duplicate shortcuts & 100% EN/KO parity', () => {
  assert.deepEqual(
    MODIFY_FLYOUT_SECTIONS.map(s => s.id),
    ['line', 'transform', 'properties'],
  );
  assert.deepEqual(Object.keys(koJson).sort(), Object.keys(enJson).sort());

  // Join label must NOT repeat "(⌘J)" since shortcut badge renders ⌘J on the right
  assert.equal(enJson['sketch.modify.join'].includes('⌘J'), false);
  assert.equal(koJson['sketch.modify.join'].includes('⌘J'), false);

  // Every Modify flyout item has localized EN + KO subtitle
  for (const item of MODIFY_FLYOUT_TOOLS) {
    assert.ok((enJson as Record<string, string>)[item.descKey], `missing EN descKey: ${item.descKey}`);
    assert.ok((koJson as Record<string, string>)[item.descKey], `missing KO descKey: ${item.descKey}`);
  }
  const clearItem = MODIFY_FLYOUT_TOOLS.find(i => i.id === 'clear');
  assert.equal(clearItem?.destructive, true);

  // Dynamic Slot 7 labels & active slot resolution
  assert.equal(resolveActiveSketchDockSlot('trim', null), 'modify');
  assert.equal(resolveActiveSketchDockSlot('select', 'scale'), 'modify');
  assert.equal(resolveActiveSketchDockSlot('select', 'select', 'offset'), 'modify');
  assert.equal(resolveModifyDockLabelKey('trim', null), 'sketch.modify.trim');
  assert.equal(resolveModifyDockLabelKey('extend', null), 'sketch.modify.extend');
  assert.equal(resolveModifyDockLabelKey('split', null), 'sketch.modify.split');
  assert.equal(resolveModifyDockLabelKey('select', 'scale'), 'sketch.dock.scale');
  assert.equal(resolveModifyDockLabelKey('select', 'select', 'offset'), 'sketch.modify.offset');
  assert.equal(resolveModifyDockLabelKey('select', 'select', 'mirror'), 'sketch.modify.mirror');
  assert.equal(resolveModifyDockLabelKey('select', 'select', null), 'sketch.dock.modify');
});

test('#128 Offset, Mirror Copy & Toggle Construction helpers work cleanly across primitives and polygons', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 10] };
  const circle: SketchShape = { kind: 'circle', c: [40, 5], r: 8 };
  const arcPoly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [20, 0], [20, 10]],
    bulges: [0.5, 0, 0],
    closed: false,
    pending: false,
  };

  // Outward offset (+2 mm) on Rect + Circle
  const offOut = offsetSelectedShapes([rect, circle], [0, 1], 2);
  assert.equal(offOut.ok, true);
  if (!offOut.ok) return;
  assert.equal(offOut.shapes.length, 4);
  const newRect = offOut.shapes[2];
  const newCircle = offOut.shapes[3];
  assert.equal(newRect.kind, 'rectangle');
  if (newRect.kind === 'rectangle') {
    assert.deepEqual(newRect.a, [-2, -2]);
    assert.deepEqual(newRect.b, [22, 12]);
  }
  assert.equal(newCircle.kind, 'circle');
  if (newCircle.kind === 'circle') {
    assert.equal(newCircle.r, 10);
  }

  // Collapsed inward offset is refused cleanly
  const offCollapse = offsetSelectedShapes([circle], [0], -9);
  assert.equal(offCollapse.ok, false);

  // Horizontal mirror copy reflects across maxX=20 and negates arc bulges
  const mirrored = mirrorCopySelectedShapes([arcPoly], [0], 'horizontal');
  assert.equal(mirrored.ok, true);
  if (!mirrored.ok) return;
  assert.equal(mirrored.shapes.length, 2);
  const copy = mirrored.shapes[1] as Polygon;
  assert.deepEqual(copy.points[0], [40, 0]);
  assert.deepEqual(copy.points[1], [20, 0]);
  assert.equal(copy.bulges?.[0], -0.5);

  // Toggle construction on selected shapes
  const t1 = toggleConstructionOnShapes([rect, circle], [0]);
  assert.equal(t1.markedConstruction, true);
  assert.equal(t1.shapes[0].construction, true);
  assert.equal(t1.shapes[1].construction, undefined);
  const t2 = toggleConstructionOnShapes(t1.shapes, [0]);
  assert.equal(t2.markedConstruction, false);
  assert.equal(t2.shapes[0].construction, undefined);
});

test('#134 translateVectorNetworkSegments drags single straight, arc, bezier & multi-edges cleanly without double-moving shared vertices', () => {
  const poly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [20, 0], [20, 10], [0, 10]],
    bulges: [0, 0.35, 0, 0],
    closed: true,
    pending: false,
  };
  const baseNet = unifySketchVectorNetwork({
    plane: 'xy',
    tool: 'select',
    shape: poly,
    done: [],
    picked: [],
    editDim: null,
  }).network;

  // 1) Drag top straight segment (v2=[20,10] -> v3=[0,10]) upward by dy=+5
  const topSeg = baseNet.segments[2];
  const movedSingle = translateVectorNetworkSegments(baseNet, [topSeg.id], 0, 5);
  assert.deepEqual(
    movedSingle.vertices.map(v => [v.x, v.y]),
    [[0, 0], [20, 0], [20, 15], [0, 15]],
    'dragging 1 edge moves its 2 endpoints while bottom vertices stay anchored (adjacent edges rubber-band)',
  );

  // 2) Drag right arc segment (seg 1) right by dx=+6 -> preserves exact bulge 0.35
  const arcSeg = baseNet.segments[1];
  const movedArc = translateVectorNetworkSegments(baseNet, [arcSeg.id], 6, 0);
  assert.deepEqual(
    movedArc.vertices.map(v => [v.x, v.y]),
    [[0, 0], [26, 0], [26, 10], [0, 10]],
  );
  assert.equal(movedArc.segments[1].bulge, 0.35);

  // 3) Drag 2 adjacent segments simultaneously (seg 0 + seg 1 share vertex 1): shared vertex moves ONCE (+4, -3)!
  const movedMulti = translateVectorNetworkSegments(baseNet, [baseNet.segments[0].id, baseNet.segments[1].id], 4, -3);
  assert.deepEqual(
    movedMulti.vertices.map(v => [v.x, v.y]),
    [[4, -3], [24, -3], [24, 7], [0, 10]],
  );

  // 4) Cubic Bézier edge keeps relative tangentStart / tangentEnd intact
  const bezNet: CanvasVectorNetwork = {
    ...baseNet,
    vertices: [
      { id: 'v1', x: 0, y: 0, cornerMode: 'smooth' },
      { id: 'v2', x: 30, y: 0, cornerMode: 'smooth' },
    ],
    segments: [
      { id: 's1', startVertexId: 'v1', endVertexId: 'v2', kind: 'cubic-bezier', tangentStart: [10, 8], tangentEnd: [-10, 8] },
    ],
  };
  const movedBez = translateVectorNetworkSegments(bezNet, ['s1'], 5, 10);
  assert.deepEqual(movedBez.vertices.map(v => [v.x, v.y]), [[5, 10], [35, 10]]);
  assert.deepEqual(movedBez.segments[0].tangentStart, [10, 8]);
  assert.deepEqual(movedBez.segments[0].tangentEnd, [-10, 8]);
});

test('#135 outlineStrokeToClosedProfile offsets a single Center Arc into EXACT 4 vertices & 4 concentric arcs (zero facets) and extrudes cleanly', () => {
  // 90° CCW Center Arc of radius R = 20 centered at (0, 0) from (20, 0) to (0, 20): bulge = tan(90°/4) = tan(22.5°)
  const R = 20;
  const bulge90 = Math.tan(Math.PI / 8);
  const centerArc: Polygon = {
    kind: 'polygon',
    points: [[R, 0], [0, R]],
    bulges: [bulge90, 0],
    closed: false,
    pending: false,
  };

  const thickness = 4; // halfW = 2 -> outer R = 22, inner R = 18
  const res = outlineStrokeToClosedProfile(centerArc, { thicknessMm: thickness, cap: 'round', join: 'round' });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const poly = res.shape;
  assert.equal(poly.closed, true);
  assert.equal(poly.points.length, 4, `single Center Arc outline must have EXACTLY 4 vertices, got ${poly.points.length}`);
  assert.equal(poly.bulges?.length, 4, 'must have 4 exact circular arc bulges');

  // Verify bulges are [b, +1, -b, +1]
  assert.ok(Math.abs((poly.bulges![0]) - bulge90) < 1e-3, `outer arc bulge mismatch: ${poly.bulges![0]}`);
  assert.equal(poly.bulges![1], 1, 'end round cap must be exact semicircle bulge = +1');
  assert.ok(Math.abs((poly.bulges![2]) + bulge90) < 1e-3, `inner arc bulge must be -b, got ${poly.bulges![2]}`);
  assert.equal(poly.bulges![3], 1, 'start round cap must be exact semicircle bulge = +1');

  // Verify exact concentric radii R + t/2 = 22 and R - t/2 = 18 centered at (0, 0)
  const outerArc = arcOf(poly.points[0], poly.points[1], poly.bulges![0]);
  const innerArc = arcOf(poly.points[2], poly.points[3], poly.bulges![2]);
  assert.ok(outerArc && innerArc, 'both offset rails must resolve to exact kernel circular arcs');
  assert.ok(Math.abs(outerArc.radius - 22) < 0.05, `expected outer radius 22, got ${outerArc.radius}`);
  assert.ok(Math.abs(innerArc.radius - 18) < 0.05, `expected inner radius 18, got ${innerArc.radius}`);
  assert.ok(Math.hypot(outerArc.center[0], outerArc.center[1]) < 0.05);
  assert.ok(Math.hypot(innerArc.center[0], innerArc.center[1]) < 0.05);

  // Verify 3D B-Rep Extrude succeeds cleanly!
  const skNode = shapeNode(poly, {});
  assert.ok(skNode);
  const doc = withNode(
    withNode(emptyDoc(), { ...skNode, plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } }),
    { kind: 'extrude', sketch: 0, height: 8 },
  );
  const ev = evaluatePart(doc, 1);
  assert.equal(ev.error, undefined, `evaluatePart error: ${ev.error}`);
  assert.ok(ev.bodies.length >= 1, 'analytic arc-slot outline must extrude into a 3D body');

  // Also verify open Cubic Bézier offsets via biarcs (non-zero arc bulges, zero straight faceting!)
  const openBez: SketchShape = {
    kind: 'bezier',
    poles: [[0, 0], [10, 20], [30, 20], [40, 0]],
  };
  const bezRes = outlineStrokeToClosedProfile(openBez, { thicknessMm: 3, cap: 'round' });
  assert.equal(bezRes.ok, true);
  if (!bezRes.ok) return;
  const nonZeroArcs = (bezRes.shape.bulges ?? []).filter(b => Math.abs(b) > 1e-3 && Math.abs(b - 1) > 1e-3);
  assert.ok(nonZeroArcs.length >= 2, 'open Bézier outline must preserve smooth circular biarc bulges instead of straight facets');
});

test('#136 computeDeadzonedVertexDragTarget enforces 4px CSS deadzone (0.00mm click jitter) and relative drag offset', () => {
  const startClient: readonly [number, number] = [500, 300];
  const startWorld: [number, number] = [12.3, 8.7]; // user clicked slightly off vertex center
  const startPos: [number, number] = [12.0, 8.5];

  // Sub-4px pointer jitter (0px, 1.5px, 3.8px) MUST stay locked at exact startPos with moved=false!
  for (const [dxPx, dyPx] of [[0, 0], [1.2, 0.9], [2.5, -2.8]]) {
    const step = computeDeadzonedVertexDragTarget(
      startClient,
      [startClient[0] + dxPx, startClient[1] + dyPx],
      startWorld,
      [startWorld[0] + dxPx * 0.5, startWorld[1] + dyPx * 0.5],
      startPos,
      false,
      4,
    );
    assert.equal(step.moved, false);
    assert.deepEqual(step.target, startPos);
  }

  // >= 4px drag moves smoothly relative to startPos (zero initial click-offset jump!)
  const activeStep = computeDeadzonedVertexDragTarget(
    startClient,
    [startClient[0] + 10, startClient[1] - 6],
    startWorld,
    [startWorld[0] + 5, startWorld[1] + 3],
    startPos,
    false,
    4,
  );
  assert.equal(activeStep.moved, true);
  assert.deepEqual(activeStep.target, [17.0, 11.5]);
});
