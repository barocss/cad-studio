import assert from 'node:assert/strict';
import test from 'node:test';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { OrbitCamera } from '../src/viewport/camera';
import {
  computeArcRadialLeader,
  computeLinearSpanGeometry,
  normalizePolygonDimKey,
} from '../src/viewport/sketchDimensionGeometry';
import { drawSketchOverlay } from '../src/viewport/sketchOverlay';
import type { SketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';
import { sketchMarks } from '../src/ui/SketchMarks';
import { studioSketchViewportActions } from '../src/viewport/studioSketchViewportActions';

function walkElements(nodes: ReactNode, out: ReactElement<Record<string, unknown>>[] = []): ReactElement<Record<string, unknown>>[] {
  for (const child of Children.toArray(nodes)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    out.push(child);
    if (child.props.children) walkElements(child.props.children as ReactNode, out);
  }
  return out;
}

/** Closed polygon with a 90° quarter-circle corner arc of exact radius 10.5 mm (chord = 10.5 * sqrt(2) ≈ 14.85 mm). */
function makeFilletedRect(radius = 10.5): Polygon {
  const b90 = Math.tan(Math.PI / 8); // exact 90° CCW arc bulge
  return {
    kind: 'polygon',
    closed: true,
    points: [
      [0, 0],
      [40 - radius, 0],
      [40, radius],
      [40, 30],
      [0, 30],
    ],
    bulges: [0, b90, 0, 0, 0],
  };
}

function makeOrthoCam(): OrbitCamera {
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [20, 15, 0];
  cam.distance = 120;
  cam.azimuth = 0;
  cam.elevation = Math.PI / 2;
  return cam;
}

function makeLengthLayout(): SketchLengthLabelLayout {
  return {
    position: () => undefined,
    reset: () => {},
    cancel: () => false,
    handlers: () => ({
      onPointerDown() {},
      onPointerMove() {},
      onPointerUp() {},
      onPointerCancel() {},
      onLostPointerCapture() {},
      onClick() {},
      onDoubleClick() {},
    }),
  };
}

function makeSketchState(shape: SketchShape, overrides: Partial<SketchState> = {}): SketchState {
  return {
    plane: xyPlane(),
    tool: 'dimension',
    shape,
    done: [],
    picked: [],
    editDim: null,
    ...overrides,
  };
}

test('#299 (1) arc R10.5 always normalizes to rad{i} (10.5 mm, never 14.85 mm chord) and hides static pill while editing', () => {
  const poly = makeFilletedRect(10.5);
  assert.equal(normalizePolygonDimKey(poly, 'len1'), 'rad1');
  assert.equal(normalizePolygonDimKey(poly, 'rad1'), 'rad1');
  assert.equal(normalizePolygonDimKey(poly, 'len0'), 'len0');
  assert.equal(normalizePolygonDimKey(poly, 'rad0'), 'len0');

  const cam = makeOrthoCam();
  const area = { x: 0, y: 0, width: 900, height: 700 };
  const layout = makeLengthLayout();

  // 1a. Not editing: R10.5 static pill + outward radial leader & arrowhead are rendered, and 1-click calls onDimEdit('rad1')
  const idleItems: ReactNode[] = [];
  let editedKey: string | null = null;
  drawSketchOverlay({
    sk: makeSketchState(poly, { tool: 'dimension', editDim: null }),
    shape: poly,
    cam,
    w: 900,
    h: 700,
    dimensionArea: area,
    draft: { cursor: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    dimensions: {
      onDimEdit: key => { editedKey = key; },
    },
    lengthLabelLayout: layout,
    items: idleItems,
  });
  const idleEls = walkElements(idleItems);
  const radPill = idleEls.find(el => el.props['data-dim'] === 'rad1');
  assert.ok(radPill, 'expected R10.5 static pill when not editing');
  assert.ok(idleEls.some(el => el.props['data-dim-arc-leader'] === 'rad1'), 'expected outward arc leader line');
  assert.ok(idleEls.some(el => el.props['data-dim-arc-arrow'] === 'rad1'), 'expected outward arc arrowhead');
  // Simulate 1-click pointerDown on R10.5 pill -> directly invokes onDimEdit('rad1')
  (radPill.props.onPointerDown as (e: { stopPropagation(): void; preventDefault(): void }) => void)({
    stopPropagation() {},
    preventDefault() {},
  });
  assert.equal(editedKey, 'rad1');

  // 1b. Editing rad1 (or even accidentally passing chord key len1!):
  //     - InlineSketchDimension receives value 10.5 (NOT 14.85 chord!), arc=true, R active
  //     - ZERO static data-dim="rad1" pills rendered underneath (zero overlap!)
  for (const editKey of ['rad1', 'len1'] as const) {
    const editItems: ReactNode[] = [];
    const editor = drawSketchOverlay({
      sk: makeSketchState(poly, { tool: 'dimension', editDim: editKey }),
      shape: poly,
      cam,
      w: 900,
      h: 700,
      dimensionArea: area,
      draft: { cursor: null },
      bezierPoles: [],
      ellipse: null,
      centreArc: null,
      bandCache: { current: null },
      picking: true,
      cutting: false,
      banding: false,
      dimensions: {},
      lengthLabelLayout: layout,
      items: editItems,
    });
    const editEls = walkElements(editItems);
    assert.equal(
      editEls.filter(el => el.props['data-dim'] === 'rad1').length,
      0,
      `editDim=${editKey}: static R10.5 pill must be hidden while inline editor is open`,
    );
    assert.ok(
      editEls.some(el => el.props['data-dim-arc-leader'] === 'rad1'),
      `editDim=${editKey}: arc radial leader stays visible while editing`,
    );
    assert.ok(editor, `editDim=${editKey}: expected InlineSketchDimension editor`);
    const markup = renderToStaticMarkup(editor as ReactElement);
    assert.match(markup, /value="10\.5"/, `editDim=${editKey}: inline input must show exact radius 10.5, not chord 14.85`);
    assert.match(markup, /aria-pressed="true"[^>]*aria-label="Radius mode"/, 'R toggle must show active aria-pressed=true');
  }

  // 1c. Driving arc radius also hides its static chip while editing
  const drivingPoly: Polygon = { ...poly, radii: { 1: 10.5 } };
  const project = (x: number, y: number): [number, number] => [200 + x * 5, 400 - y * 5];
  const marks = sketchMarks({
    shape: drivingPoly,
    project,
    outlinePath: i => [project(...drivingPoly.points[i]), project(...drivingPoly.points[(i + 1) % drivingPoly.points.length])],
    view: { width: 900, height: 700 },
    dimensionArea: area,
    outlineLabels: [],
    referenceAnchors: new Map(),
    picked: [],
    hover: null,
    editDim: 'rad1',
  });
  assert.equal(
    walkElements(marks.svg).filter(el => el.props['data-dim'] === 'rad1').length,
    0,
    'driving R10.5 chip must also hide while editDim === rad1',
  );
  assert.ok(walkElements(marks.svg).some(el => el.props['data-dim-arc-leader'] === 'rad1'));
});

test('#299 (2) computeArcRadialLeader places arc labels strictly along outward radial vector across all 4 quadrants', () => {
  const center: [number, number] = [200, 200];
  const cases: ReadonlyArray<readonly [string, [number, number]]> = [
    ['top', [200, 150]],
    ['bottom', [200, 250]],
    ['right', [250, 200]],
    ['left', [150, 200]],
    ['bottom-right', [235, 235]],
  ];
  for (const [name, arcMid] of cases) {
    const g = computeArcRadialLeader(center, arcMid, 30);
    const rx = arcMid[0] - center[0];
    const ry = arcMid[1] - center[1];
    const ox = g.pillAt[0] - arcMid[0];
    const oy = g.pillAt[1] - arcMid[1];
    assert.ok(rx * ox + ry * oy > 0, `${name}: pill offset must point strictly outward from center -> arcMid`);
    assert.ok(Math.abs(Math.hypot(ox, oy) - 30) < 1e-6, `${name}: pill offset distance must equal 30px`);
    assert.ok(g.arrowPath.startsWith(`M${arcMid[0]},${arcMid[1]}L`), `${name}: arrow tip must sit on arc midpoint`);
  }
  // Specifically verify bottom arc moves DOWNWARD (+Y on screen), NOT upward (-18) into the curve!
  const bottom = computeArcRadialLeader([200, 200], [200, 250], 30);
  assert.equal(bottom.pillAt[0], 200);
  assert.equal(bottom.pillAt[1], 280);
});

test('#299 (3) 2D Sketch D mode draws CAD witness lines + double arrows for linear edges, 2-point spans, and span hover preview', () => {
  const poly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [42, 0], [42, 24], [0, 24]],
    bulges: [0, 0, 0, 0],
  };
  const project = (x: number, y: number): [number, number] => [200 + x * 5, 400 - y * 5];
  const area = { x: 0, y: 0, width: 900, height: 700 };

  // 3a. Pure linear span geometry check
  const spanGeom = computeLinearSpanGeometry([200, 400], [410, 400], [305, 340], 26);
  assert.equal(spanGeom.outward[0], 0);
  assert.equal(spanGeom.outward[1], 1, 'bottom edge outward normal must point downward away from centroid');
  assert.equal(spanGeom.pillAt[0], 305);
  assert.equal(spanGeom.pillAt[1], 426);

  // 3b. D mode overlay draws witness lines + 2 arrowheads on linear edge len0
  const cam = makeOrthoCam();
  const dItems: ReactNode[] = [];
  drawSketchOverlay({
    sk: makeSketchState(poly, { tool: 'dimension', editDim: null }),
    shape: poly,
    cam,
    w: 900,
    h: 700,
    dimensionArea: area,
    draft: { cursor: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    dimensions: {},
    lengthLabelLayout: makeLengthLayout(),
    items: dItems,
  });
  const dEls = walkElements(dItems);
  assert.equal(dEls.filter(el => el.props['data-dim-extension'] === 'len0').length, 2, 'len0 must render 2 witness lines');
  assert.equal(dEls.filter(el => el.props['data-dim-span-arrow'] === 'len0').length, 2, 'len0 must render 2 arrowheads');

  // 3c. Editing a 2-point span (dist0_2) renders witness lines + double arrowheads + exact diagonal value
  const spanMarks = sketchMarks({
    shape: poly,
    project,
    outlinePath: i => [project(...poly.points[i]), project(...poly.points[(i + 1) % 4])],
    view: { width: 900, height: 700 },
    dimensionArea: area,
    outlineLabels: [],
    referenceAnchors: new Map(),
    picked: [],
    hover: null,
    editDim: 'dist0_2',
  });
  const spanEls = walkElements(spanMarks.svg);
  assert.equal(spanEls.filter(el => el.props['data-dim-extension'] === 'dist0_2').length, 2);
  assert.equal(spanEls.filter(el => el.props['data-dim-span-arrow'] === 'dist0_2').length, 2);
  assert.ok(spanMarks.html, '2-point span edit must mount InlineSketchDimension');
  const expectedDiag = Math.hypot(42, 24);
  const spanMarkup = renderToStaticMarkup(spanMarks.html as ReactElement);
  assert.ok(spanMarkup.includes(String(expectedDiag)), `expected exact 2-point span ${expectedDiag}`);

  // 3d. Picking Point 0 and hovering Point 2 renders live 2-point span preview
  const previewMarks = sketchMarks({
    shape: poly,
    project,
    outlinePath: i => [project(...poly.points[i]), project(...poly.points[(i + 1) % 4])],
    view: { width: 900, height: 700 },
    dimensionArea: area,
    outlineLabels: [],
    referenceAnchors: new Map(),
    picked: [{ kind: 'point', i: 0 }],
    hover: { kind: 'point', i: 2 },
    editDim: null,
  });
  assert.ok(
    walkElements(previewMarks.svg).some(el => el.props['data-dim-span-preview'] === 'true'),
    'hovering 2nd point after picking 1st point must render live span preview arrows',
  );
});

test('#299 (4) Circle Ø inline edit works outside D mode and Slot slot-length/slot-width inline edit + commit are wired', () => {
  const cam = makeOrthoCam();
  const area = { x: 0, y: 0, width: 900, height: 700 };

  // 4a. Circle in `circle` tool (NOT `dimension`) opens InlineSketchDimension & hides static Ø pill
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [20, 15], r: 8 };
  const circleItems: ReactNode[] = [];
  const circleEditor = drawSketchOverlay({
    sk: makeSketchState(circle, { tool: 'circle', editDim: 'diameter' }),
    shape: circle,
    cam,
    w: 900,
    h: 700,
    dimensionArea: area,
    draft: { cursor: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: false,
    cutting: false,
    banding: false,
    dimensions: {},
    lengthLabelLayout: makeLengthLayout(),
    items: circleItems,
  });
  assert.equal(walkElements(circleItems).filter(el => el.props['data-dim'] === 'diameter').length, 0);
  assert.ok(circleEditor, 'Circle Ø inline editor must open outside D mode');
  assert.match(renderToStaticMarkup(circleEditor as ReactElement), /value="16"/);

  // 4b. Slot inline editor renders for slot-length & slot-width and hides static pill while editing
  const slot: Extract<SketchShape, { kind: 'slot' }> = { kind: 'slot', a: [0, 15], b: [30, 15], r: 5 };
  const slotItems: ReactNode[] = [];
  const slotEditor = drawSketchOverlay({
    sk: makeSketchState(slot, { tool: 'slot', editDim: 'slot-length' }),
    shape: slot,
    cam,
    w: 900,
    h: 700,
    dimensionArea: area,
    draft: { cursor: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: false,
    cutting: false,
    banding: false,
    dimensions: {},
    lengthLabelLayout: makeLengthLayout(),
    items: slotItems,
  });
  assert.equal(walkElements(slotItems).filter(el => el.props['data-dim'] === 'slot-length').length, 0);
  assert.ok(slotEditor, 'Slot inline editor must render for slot-length');
  assert.match(renderToStaticMarkup(slotEditor as ReactElement), /value="30"/);

  // 4c. studioSketchViewportActions().onDimCommit mutates slot length & width cleanly
  let currentSketch: SketchState | null = makeSketchState(slot, { tool: 'slot', editDim: 'slot-length' });
  const liveShape = { current: slot as SketchShape | null };
  let committedSlot: SketchShape | null = null;
  const actions = studioSketchViewportActions({
    liveShape,
    sketch: currentSketch,
    currentSketchSource: () => undefined,
    setSketch: next => { currentSketch = typeof next === 'function' ? next(currentSketch) : next; },
    setSketchError: msg => assert.fail(`Unexpected sketch error: ${msg}`),
    clearOutlinePickIssue: () => {},
    updateCircleDiameter: () => {},
    setConstraintConflict: () => {},
    updateShape: next => { committedSlot = next; liveShape.current = next; },
    trimSketch: () => {},
  });

  actions.onDimCommit?.('slot-length', 50, slot);
  assert.ok(committedSlot && committedSlot.kind === 'slot');
  assert.equal(Math.hypot(committedSlot.b[0] - committedSlot.a[0], committedSlot.b[1] - committedSlot.a[1]), 50);

  // Now commit slot-width = 16 -> r = 8
  const updatedSlot = committedSlot;
  currentSketch = makeSketchState(updatedSlot, { tool: 'slot', editDim: 'slot-width' });
  const actions2 = studioSketchViewportActions({
    liveShape,
    sketch: currentSketch,
    currentSketchSource: () => undefined,
    setSketch: next => { currentSketch = typeof next === 'function' ? next(currentSketch) : next; },
    setSketchError: msg => assert.fail(`Unexpected sketch error: ${msg}`),
    clearOutlinePickIssue: () => {},
    updateCircleDiameter: () => {},
    setConstraintConflict: () => {},
    updateShape: next => { committedSlot = next; liveShape.current = next; },
    trimSketch: () => {},
  });
  actions2.onDimCommit?.('slot-width', 16, updatedSlot);
  assert.ok(committedSlot && committedSlot.kind === 'slot');
  assert.equal(committedSlot.r, 8);
});
