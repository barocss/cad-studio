import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { dot, len, norm, sub, type Vec3 } from '@barocss/cad-model/engine';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { measureBetween } from '@barocss/cad-model/app';
import { OrbitCamera } from '../src/viewport/camera';
import {
  computeSketchPullOutPreview,
  hasCrossedPullOutDeadzone,
  resolveSketchDimensionPressKey,
  resolveSketchPullOutTarget,
  resolveSketchPullOutOrientation,
  SKETCH_PULLOUT_DEADZONE_PX,
} from '../src/viewport/sketchDimensionPullOut';
import { pickCrossShapeAnchor, stepCrossShapeDimensionClick } from '../src/viewport/crossShapeDimension';
import { pickSketchViewport } from '../src/viewport/sketchOutlinePick';
import { createSketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';
import { drawSketchOverlay } from '../src/viewport/sketchOverlay';
import { sketchMarks } from '../src/ui/SketchMarks';
import {
  beginDirect3dPullOut,
  computeMeasure3dPullOutOffset,
  finishDirect3dPullOut,
  MEASURE_3D_PULLOUT_DEADZONE_PX,
  projectMeasure3dPulledGeometry,
  stepDirect3dPullOut,
} from '../src/viewport/dimension3dPullOut';
import { buildSingleEntityMeasureOverlay } from '../src/viewport/measureOverlayModel';
import {
  addPinnedMeasureDimension,
  refreshPinnedMeasureDimensions,
  updatePinnedMeasureOffset,
} from '../src/app/pinnedMeasureDimensions';
import { captureMeasureTarget } from '../src/app/measureTargets';
import { t as studioT } from '../src/i18n/studioI18n';

function makeOrthoCam(): OrbitCamera {
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [20, 15, 0];
  cam.distance = 120;
  cam.azimuth = 0;
  cam.elevation = Math.PI / 2;
  return cam;
}

function makeDiagonalTriangle(): Polygon {
  return {
    kind: 'polygon',
    closed: true,
    points: [
      [0, 0],
      [40, 0],
      [40, 30],
    ],
    bulges: [0, 0, 0],
  };
}

test('Wave 58B Stage 1 (1): diagonal edge & 2-point pull-out auto-switches between aligned, x (ΔX), and y (ΔY)', () => {
  const a: [number, number] = [0, 0];
  const b: [number, number] = [40, 30];

  // Pulling vertically above X-span -> 'x' (horizontal ΔX = 40)
  assert.equal(resolveSketchPullOutOrientation(a, b, [20, 50], true), 'x');
  assert.equal(resolveSketchPullOutOrientation(a, b, [20, -20], true), 'x');

  // Pulling horizontally right/left of Y-span -> 'y' (vertical ΔY = 30)
  assert.equal(resolveSketchPullOutOrientation(a, b, [65, 15], true), 'y');
  assert.equal(resolveSketchPullOutOrientation(a, b, [-25, 15], true), 'y');

  // Pulling diagonally outside both spans -> 'aligned' (true Euclidean 50)
  assert.equal(resolveSketchPullOutOrientation(a, b, [-15, 45], true), 'aligned');
  assert.equal(resolveSketchPullOutOrientation(a, b, [55, -15], true), 'aligned');

  // Axis-aligned horizontal/vertical edges always stay 'aligned'
  assert.equal(resolveSketchPullOutOrientation([0, 0], [40, 0], [20, 30], true), 'aligned');
  assert.equal(resolveSketchPullOutOrientation([0, 0], [0, 30], [25, 15], true), 'aligned');
  assert.equal(resolveSketchPullOutOrientation(a, b, [20, 50], false), 'aligned');

  // Verify live preview resolves dimKey & exact projected values for diagonal edge len2 ([40,30] -> [0,0])
  const poly = makeDiagonalTriangle();
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: poly,
    done: [],
    picked: [],
    editDim: null,
  };
  const target = resolveSketchPullOutTarget(sketch, 'len2');
  assert.ok(target && target.kind === 'linear');
  assert.equal(target.allowAxisSwitch, true);

  const project = (u: number, v: number): [number, number] => [200 + u * 4, 400 - v * 4];

  const prevX = computeSketchPullOutPreview(target, [20, 55], project);
  assert.equal(prevX.orientation, 'x');
  assert.equal(prevX.resolvedDimKey, 'dx2_0');
  assert.equal(prevX.orientationBadge, 'ΔX');
  assert.ok(Math.abs(prevX.valueMm - 40) < 1e-6);

  const prevY = computeSketchPullOutPreview(target, [65, 15], project);
  assert.equal(prevY.orientation, 'y');
  assert.equal(prevY.resolvedDimKey, 'dy2_0');
  assert.equal(prevY.orientationBadge, 'ΔY');
  assert.ok(Math.abs(prevY.valueMm - 30) < 1e-6);

  const prevAligned = computeSketchPullOutPreview(target, [-15, 45], project);
  assert.equal(prevAligned.orientation, 'aligned');
  assert.equal(prevAligned.resolvedDimKey, 'len2');
  assert.equal(prevAligned.orientationBadge, '');
  assert.ok(Math.abs(prevAligned.valueMm - 50) < 1e-6);
});

test('Wave 58B Stage 1 (2): resolves pull-out targets for rect, circle, slot, arc, 2-vertex, and renders live SVG preview without stroke-accent', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [60, 40] };
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [80, 20], r: 12 };
  const slot: Extract<SketchShape, { kind: 'slot' }> = { kind: 'slot', a: [0, 60], b: [30, 60], r: 6 };
  const arcPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [30, 0], [40, 10], [40, 30], [0, 30]],
    bulges: [0, Math.tan(Math.PI / 8), 0, 0, 0],
  };

  const skRect: SketchState = { plane: xyPlane(), tool: 'dimension', shape: rect, done: [circle, slot], picked: [], editDim: null };
  // getSketchShapes(skRect) => [circle (0), slot (1), rect (2)]
  assert.equal(resolveSketchPullOutTarget(skRect, 'width')?.kind, 'linear');
  assert.equal(resolveSketchPullOutTarget(skRect, 'height')?.kind, 'linear');
  assert.equal(resolveSketchPullOutTarget(skRect, 'done:0:diameter')?.kind, 'radial');
  assert.equal(resolveSketchPullOutTarget(skRect, 'done:1:slot-length')?.kind, 'linear');
  assert.equal(resolveSketchPullOutTarget(skRect, 'done:1:slot-width')?.kind, 'linear');

  const skArc: SketchState = { plane: xyPlane(), tool: 'dimension', shape: arcPoly, done: [], picked: [], editDim: null };
  const arcTarget = resolveSketchPullOutTarget(skArc, 'len1'); // bulged edge normalizes to rad1
  assert.ok(arcTarget && arcTarget.kind === 'radial');
  assert.equal(arcTarget.dimKey, 'rad1');
  assert.equal(arcTarget.isDiameter, false);

  const circleTarget = resolveSketchPullOutTarget(skRect, 'done:0:diameter')!;
  const project = (u: number, v: number): [number, number] => [100 + u * 3, 400 - v * 3];
  const circlePrev = computeSketchPullOutPreview(circleTarget, [105, 45], project);
  assert.equal(circlePrev.formattedValue, 'Ø24');
  assert.ok(circlePrev.radialGeometry);
  assert.ok(circlePrev.offsetPx >= 14);

  // Render live pull-out preview through drawSketchOverlay
  const cam = makeOrthoCam();
  const items: ReactNode[] = [];
  const diagPoly = makeDiagonalTriangle();
  const diagSk: SketchState = { plane: xyPlane(), tool: 'dimension', shape: diagPoly, done: [], picked: [], editDim: null };
  const diagTarget = resolveSketchPullOutTarget(diagSk, 'len2')!;
  drawSketchOverlay({
    sk: diagSk,
    shape: diagPoly,
    cam,
    w: 900,
    h: 700,
    dimensionArea: { x: 0, y: 0, width: 900, height: 700 },
    draft: {
      cursor: [20, 50],
      dimPullOut: {
        target: diagTarget,
        startClient: [400, 300],
        cursorWorld: [20, 50],
        cursorScreen: [420, 200],
        dragged: true,
        clickMoveMode: false,
      },
    },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    dimensions: {},
    lengthLabelLayout: createSketchLengthLabelLayout(() => {}),
    items,
  });
  const html = renderToStaticMarkup(createElement('svg', null, ...items));
  assert.ok(html.includes('data-dim-pullout-preview="true"'), 'must render live pull-out preview');
  assert.ok(html.includes('data-dim-pullout-orient="x"'), 'must expose live orientation attribute');
  assert.ok(html.includes('ΔX 40'), 'must show live projected ΔX value');
  assert.ok(!html.includes('stroke-accent'), 'must NEVER use stroke-accent dark-mode token');
});

test('Wave 58B Stage 1 (3): 3.5px deadzone enforces drag-to-reposition vs clean click-to-edit on placed 2D dimension pills', () => {
  assert.equal(hasCrossedPullOutDeadzone([100, 100], [102, 102], SKETCH_PULLOUT_DEADZONE_PX), false);
  assert.equal(hasCrossedPullOutDeadzone([100, 100], [104, 100], SKETCH_PULLOUT_DEADZONE_PX), true);

  let redraws = 0;
  const layout = createSketchLengthLabelLayout(() => { redraws++; });
  let selected = 0;
  let edited = 0;
  const handlers = layout.keyHandlers!('rad1', [0, -1], 30, () => { selected++; }, () => { edited++; }, true);

  const fakeTarget = {
    isConnected: true,
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
  } as unknown as SVGGElement;

  const mkEvt = (clientX: number, clientY: number) => ({
    button: 0,
    isPrimary: true,
    pointerId: 1,
    clientX,
    clientY,
    currentTarget: fakeTarget,
    stopPropagation() {},
    preventDefault() {},
  }) as unknown as React.PointerEvent<SVGGElement>;

  // Clean click within <= 3px -> does NOT store offset, calls edit()
  handlers.onPointerDown(mkEvt(200, 200));
  handlers.onPointerMove(mkEvt(201, 202)); // ~2.24px < 3.5px
  handlers.onPointerUp(mkEvt(201, 202));
  assert.equal(layout.keyOffset!('rad1'), undefined, 'clean click must not mutate offset');
  assert.equal(edited, 1, 'clean click must open inline editor');
  assert.equal(selected, 0);

  // Drag > 3.5px along [0, -1] (upward by 24px -> +24px offset -> 30 + 24 = 54px) -> repositions without opening editor!
  handlers.onPointerDown(mkEvt(200, 200));
  handlers.onPointerMove(mkEvt(200, 176));
  handlers.onPointerUp(mkEvt(200, 176));
  assert.equal(layout.keyOffset!('rad1'), 54, 'drag must persist new pixel offset');
  assert.equal(edited, 1, 'drag must not open inline editor');
  assert.ok(redraws > 0);

  // Pending editDim in SketchMarks uses stored keyOffset so InlineSketchDimension opens at the placed position
  const poly = makeDiagonalTriangle();
  layout.setKeyOffset!('len0', 72);
  const marks = sketchMarks({
    shape: poly,
    project: (u, v) => [100 + u * 4, 400 - v * 4],
    outlinePath: i => {
      const a = poly.points[i];
      const b = poly.points[(i + 1) % poly.points.length];
      return [[100 + a[0] * 4, 400 - a[1] * 4], [100 + b[0] * 4, 400 - b[1] * 4]];
    },
    view: { width: 900, height: 700 },
    dimensionArea: { x: 0, y: 0, width: 900, height: 700 },
    outlineLabels: [],
    referenceAnchors: new Map(),
    picked: [],
    hover: null,
    editDim: 'len0',
    lengthLabelLayout: layout,
    canDragLengthLabels: true,
  });
  const svgHtml = renderToStaticMarkup(createElement('svg', null, ...marks.svg));
  assert.ok(svgHtml.includes('data-dim-line="len0"'), 'pending editDim must draw pulled dimension line');
});

test('Wave 58B Stage 2 (4): 3D viewport pull-out enforces 3.5px deadzone, computes true 3D perpendicular offsetVec, and persists across pinned refresh', () => {
  const a: Vec3 = [0, 0, 0];
  const b: Vec3 = [40, 0, 0];
  // Simple orthographic-like 3D projection: X -> screenX, Y -> -screenY, Z -> -screenY * 0.5 + screenX * 0.5
  const project = (p: Vec3): [number, number] => [300 + p[0] * 4 + p[2] * 2, 300 - p[1] * 4 - p[2] * 2];

  // Within deadzone -> moved: false, zero drift
  const within = computeMeasure3dPullOutOffset({
    a,
    b,
    defaultOffsetDir: [0, 1, 0],
    startClient: [380, 300],
    currentClient: [382, 298], // ~2.83px < 3.5px
    project,
    deadzonePx: MEASURE_3D_PULLOUT_DEADZONE_PX,
  });
  assert.equal(within.moved, false);
  assert.equal(within.liftMm, 0);

  // Drag upward by 40px -> moved: true, perpendicular to X-axis segment a->b
  const pulled = computeMeasure3dPullOutOffset({
    a,
    b,
    defaultOffsetDir: [0, 1, 0],
    startClient: [380, 300],
    currentClient: [380, 260],
    project,
  });
  assert.equal(pulled.moved, true);
  assert.ok(pulled.liftMm > 5, `expected meaningful 3D pull-out lift, got ${pulled.liftMm}`);
  const segUnit = norm(sub(b, a));
  assert.ok(Math.abs(dot(pulled.offsetVec, segUnit)) < 1e-6, '3D pull-out offsetVec must be perpendicular to edge');

  // Project pulled 3D geometry
  const a2 = project(a);
  const b2 = project(b);
  const da2 = project([a[0] + pulled.offsetVec[0], a[1] + pulled.offsetVec[1], a[2] + pulled.offsetVec[2]]);
  const db2 = project([b[0] + pulled.offsetVec[0], b[1] + pulled.offsetVec[1], b[2] + pulled.offsetVec[2]]);
  const geom = projectMeasure3dPulledGeometry(a2, b2, da2, db2, 1200, 800);
  assert.ok(geom, 'expected valid pulled 3D screen geometry');
  assert.ok(geom.pillY < a2[1], 'pulled-up pill must sit above the original edge');

  // Pinned 3D dimension stores & preserves offsetVec across update + refresh
  let doc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] }),
    { kind: 'extrude', sketch: 0, height: 20 },
  );
  doc = withNode(
    withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [40, 0], max: [60, 20] }),
    { kind: 'extrude', sketch: 2, height: 20 },
  );
  const evalRes = evaluateDoc(doc, 1);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;
  assert.equal(evalRes.bodies.length, 2);
  const t0 = captureMeasureTarget({ body: 0, face: 0 }, doc, evalRes.bodies[0])!;
  const t1 = captureMeasureTarget({ body: 1, face: 0 }, doc, evalRes.bodies[1])!;
  const measured = measureBetween(evalRes.bodies[0].mesh, t0.pick, evalRes.bodies[1].mesh, t1.pick);

  let pinned = addPinnedMeasureDimension([], {
    targets: [t0, t1],
    measured,
    offsetVec: pulled.offsetVec,
  });
  assert.equal(pinned.length, 1);
  assert.deepEqual(pinned[0].offsetVec, pulled.offsetVec);

  const movedOffset: Vec3 = [0, 18, 12];
  pinned = updatePinnedMeasureOffset(pinned, pinned[0].id, movedOffset);
  assert.deepEqual(pinned[0].offsetVec, movedOffset);

  // Non-finite offset is safely ignored
  const unchanged = updatePinnedMeasureOffset(pinned, pinned[0].id, [Number.NaN, 5, 0]);
  assert.deepEqual(unchanged[0].offsetVec, movedOffset);

  // Refresh preserves offsetVec
  const refreshed = refreshPinnedMeasureDimensions(pinned, evalRes.bodies, doc);
  assert.equal(refreshed.length, 1);
  assert.deepEqual(refreshed[0].offsetVec, movedOffset);
  assert.ok(len(refreshed[0].offsetVec!) > 20);
});

test('Wave 58B i18n parity: EN and KO keys for 3D pull-out hints exist and are localized', () => {
  for (const key of ['measure.pullOutOrEditHint', 'measure.pullOutPinHint', 'measure.pullOutRepositionHint'] as const) {
    const en = studioT('en', key);
    const ko = studioT('ko', key);
    assert.ok(en.length > 0 && en !== key, `missing EN string for ${key}`);
    assert.ok(ko.length > 0 && ko !== key, `missing KO string for ${key}`);
    assert.notEqual(en, ko, `KO string for ${key} must be localized`);
  }
});

test('Wave 60B (5): direct 3D edge pointerdown -> drag -> pointerup pulls out live 3D dimension without clicking a pill first', () => {
  const doc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [50, 30] }),
    { kind: 'extrude', sketch: 0, height: 20 },
  );
  const evalRes = evaluateDoc(doc, 1);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;
  const body = evalRes.bodies[0]!;
  // Pick a 50 mm straight edge along X
  const edgeIdx = body.mesh.edges.findIndex(e => e.straight && Math.abs(len(sub(e.b, e.a)) - 50) < 1e-3);
  assert.ok(edgeIdx >= 0, 'expected a 50 mm straight edge on extruded box');
  const target = captureMeasureTarget({ body: 0, edge: edgeIdx }, doc, body);
  assert.ok(target, 'expected valid edge MeasureTarget');
  const overlay = buildSingleEntityMeasureOverlay({ pick: target.pick, mesh: body.mesh });
  assert.ok(overlay && overlay.kind === 'edge-length', 'expected edge-length overlay');
  assert.ok(Math.abs(overlay.lengthMm - 50) < 1e-3);

  const project = (p: Vec3): [number, number] => [300 + p[0] * 4 + p[2] * 2, 300 - p[1] * 4 - p[2] * 2];

  // 1) Clean click (<= 3.5px deadzone) -> outcome is 'click' (zero drift, falls through to normal pick)
  const clickDraft0 = beginDirect3dPullOut({
    pointerId: 7,
    overlay,
    startClient: [400, 300],
    session: { target, overlay },
  });
  const clickDraft1 = stepDirect3dPullOut(clickDraft0, [402, 298], project);
  assert.equal(clickDraft1.moved, false, 'movement inside 3.5px deadzone must not start 3D pull-out');
  assert.equal(finishDirect3dPullOut(clickDraft1).kind, 'click');

  // 2) Direct drag (> 3.5px) off the 3D edge -> live offsetVec + commit + auto-pin + 1:1 pill projection
  const dragDraft0 = beginDirect3dPullOut({
    pointerId: 8,
    overlay,
    startClient: [400, 300],
    session: { target, overlay },
  });
  const dragDraft1 = stepDirect3dPullOut(dragDraft0, [400, 240], project);
  assert.equal(dragDraft1.moved, true, 'dragging 60px off 3D edge must activate live pull-out');
  assert.ok(len(dragDraft1.offsetVec) > 5, 'expected non-zero 3D offsetVec');
  const segUnit = norm(sub(overlay.b, overlay.a));
  assert.ok(Math.abs(dot(dragDraft1.offsetVec, segUnit)) < 1e-5, 'offsetVec must stay perpendicular to 3D edge');

  // Verify live pill tracks the pulled 3D dimension midpoint 1:1 (zero pill lag)
  const a2 = project(overlay.a);
  const b2 = project(overlay.b);
  const da2 = project([
    overlay.a[0] + dragDraft1.offsetVec[0],
    overlay.a[1] + dragDraft1.offsetVec[1],
    overlay.a[2] + dragDraft1.offsetVec[2],
  ]);
  const db2 = project([
    overlay.b[0] + dragDraft1.offsetVec[0],
    overlay.b[1] + dragDraft1.offsetVec[1],
    overlay.b[2] + dragDraft1.offsetVec[2],
  ]);
  const liveGeom = projectMeasure3dPulledGeometry(a2, b2, da2, db2, 1200, 800);
  assert.ok(liveGeom);
  assert.ok(Math.abs(liveGeom.pillX - (da2[0] + db2[0]) * 0.5) < 1e-6);
  assert.ok(Math.abs(liveGeom.pillY - (da2[1] + db2[1]) * 0.5) < 1e-6);

  // Commit on pointerup -> auto-pins with dragged offsetVec, and post-pin re-drag updates offsetVec cleanly
  const outcome = finishDirect3dPullOut(dragDraft1);
  assert.equal(outcome.kind, 'commit');
  if (outcome.kind !== 'commit') return;
  let pinned = addPinnedMeasureDimension([], {
    kind: overlay.kind,
    targets: [target],
    overlay,
    offsetVec: outcome.offsetVec,
  });
  assert.equal(pinned.length, 1);
  assert.deepEqual(pinned[0]!.offsetVec, outcome.offsetVec);

  const reDragged = computeMeasure3dPullOutOffset({
    a: pinned[0]!.points[0],
    b: pinned[0]!.points[1],
    defaultOffsetDir: pinned[0]!.offsetDir,
    startClient: [400, 240],
    currentClient: [400, 200],
    initialOffsetVec: pinned[0]!.offsetVec,
    project,
  });
  assert.equal(reDragged.moved, true);
  pinned = updatePinnedMeasureOffset(pinned, pinned[0]!.id, reDragged.offsetVec);
  assert.ok(len(pinned[0]!.offsetVec!) > len(outcome.offsetVec), 'post-pin re-drag must advance 3D offsetVec');
});

test('Wave 60B (6): 2D Sketch D tool resolves direct edge press -> pull-out across Rectangle, Circle, Slot, Polygon, Open Line, and Arc', () => {
  const project = (u: number, v: number): [number, number] => [200 + u * 4, 400 - v * 4];
  const pressAt = (sketch: SketchState, u: number, v: number) => {
    const [x, y] = project(u, v);
    const anchor = pickCrossShapeAnchor(sketch, project, x, y, undefined, undefined, { includeCircleRim: false });
    const action = stepCrossShapeDimensionClick({ sketch, firstAnchor: null, clickedAnchor: anchor, cursorWorld: [u, v] });
    const hit = pickSketchViewport(sketch, sketch.shape, project, x, y, 4);
    const key = resolveSketchDimensionPressKey({
      sketch,
      liveShape: sketch.shape,
      project,
      x,
      y,
      scale: 4,
      anchor,
      action,
      hit,
    });
    return { key, target: key ? resolveSketchPullOutTarget(sketch, key) : null };
  };

  // 1) Single-shape Rectangle (regression for Bug #1: anchor0 non-null + passthrough must still enter pull-out!)
  const rectSk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: { kind: 'rectangle', a: [0, 0], b: [60, 40] },
    done: [],
    picked: [],
    editDim: null,
  };
  const rectTop = pressAt(rectSk, 30, 0);
  assert.equal(rectTop.key, 'width');
  assert.equal(rectTop.target?.kind, 'linear');
  const rectRight = pressAt(rectSk, 60, 20);
  assert.equal(rectRight.key, 'height');
  assert.equal(rectRight.target?.kind, 'linear');

  // 2) Single-shape Circle (rim press -> diameter pull-out)
  const circleSk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: { kind: 'circle', c: [20, 20], r: 15 },
    done: [],
    picked: [],
    editDim: null,
  };
  const circleRim = pressAt(circleSk, 35, 20);
  assert.equal(circleRim.key, 'diameter');
  assert.equal(circleRim.target?.kind, 'radial');

  // 3) Single-shape Slot (straight side -> slot-length, semicircular end cap -> slot-width)
  const slotSk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: { kind: 'slot', a: [0, 0], b: [40, 0], r: 8 },
    done: [],
    picked: [],
    editDim: null,
  };
  const slotSide = pressAt(slotSk, 20, 8);
  assert.equal(slotSide.key, 'slot-length');
  assert.equal(slotSide.target?.kind, 'linear');
  const slotEnd = pressAt(slotSk, 48, 0);
  assert.equal(slotEnd.key, 'slot-width');
  assert.equal(slotEnd.target?.kind, 'linear');

  // 4) Single-shape Closed Polygon (diagonal edge -> len2 pull-out with auto ΔX/ΔY/aligned)
  const polySk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: makeDiagonalTriangle(),
    done: [],
    picked: [],
    editDim: null,
  };
  const polyDiag = pressAt(polySk, 20, 15);
  assert.equal(polyDiag.key, 'len2');
  assert.equal(polyDiag.target?.kind, 'linear');

  // 5) Single-shape Open Arc (bulged open polygon -> rad0 radial pull-out)
  const openArcSk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: { kind: 'polygon', closed: false, points: [[0, 0], [20, 0]], bulges: [1, 0] }, // semicircle passing through (10, -10)
    done: [],
    picked: [],
    editDim: null,
  };
  const arcHit = pressAt(openArcSk, 10, -10);
  assert.equal(arcHit.key, 'len0');
  assert.equal(arcHit.target?.kind, 'radial');
  assert.equal(arcHit.target?.dimKey, 'rad0');

  // 6) Multi-shape sketch (done Rectangle + active Circle): pressing Rectangle edge resolves `done:0:width`
  const multiSk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: { kind: 'circle', c: [90, 20], r: 10 },
    done: [{ kind: 'rectangle', a: [0, 0], b: [50, 30] }],
    picked: [],
    editDim: null,
  };
  const doneRectEdge = pressAt(multiSk, 25, 0);
  assert.equal(doneRectEdge.key, 'done:0:width');
  assert.equal(doneRectEdge.target?.kind, 'linear');
});

test('buildSingleEntityMeasureOverlay formats Ø diameter badge in inches when units=inch', async () => {
  const { buildSingleEntityMeasureOverlay } = await import('../src/viewport/measureOverlayModel');
  const cylItem = {
    pick: { body: 0, face: 0 },
    mesh: {
      positions: new Float32Array([4, 0, 0, -4, 0, 0, 0, 4, 8]),
      indices: new Uint32Array([0, 1, 2]),
      normals: new Float32Array([1, 0, 0, -1, 0, 0, 0, 1, 0]),
      faceOfVertex: new Uint32Array([0, 0, 0]),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Uint32Array(0),
      bounds: { min: [-4, -4, 0] as Vec3, max: [4, 4, 8] as Vec3 },
      faces: [
        {
          index: 0,
          name: 'bore',
          kind: 'curved' as const,
          normal: [1, 0, 0] as Vec3,
          centroid: [4, 0, 4] as Vec3,
          area: 201.06,
          radius: 4,
          exact: { kind: 'cylinder' as const, c: [0, 0, 0] as Vec3, a: [0, 0, 1] as Vec3, r: 4, out: -1 as const },
        },
      ],
      edges: [],
    },
  };
  const mmOverlay = buildSingleEntityMeasureOverlay(cylItem as never, 'mm');
  assert.equal(mmOverlay?.kind, 'diameter');
  assert.equal(mmOverlay?.label, 'Ø 8 mm');

  const inOverlay = buildSingleEntityMeasureOverlay(cylItem as never, 'inch');
  assert.equal(inOverlay?.kind, 'diameter');
  assert.equal(inOverlay?.label, 'Ø 0.315 in');
});
