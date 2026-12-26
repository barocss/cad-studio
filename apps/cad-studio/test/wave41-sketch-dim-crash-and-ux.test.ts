import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { OrbitCamera } from '../src/viewport/camera';
import {
  activateDraftShapeInPlace,
  encodeCrossShapeDimKey,
  resolveCrossShapeAnchor,
  resolveCrossShapeMeasure,
  stepCrossShapeDimensionClick,
} from '../src/viewport/crossShapeDimension';
import { drawSketchOverlay } from '../src/viewport/sketchOverlay';
import type { SketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';
import { sketchMarks } from '../src/ui/SketchMarks';

function walkElements(nodes: ReactNode, out: ReactElement<Record<string, unknown>>[] = []): ReactElement<Record<string, unknown>>[] {
  for (const child of Children.toArray(nodes)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    out.push(child);
    if (child.props.children) walkElements(child.props.children as ReactNode, out);
  }
  return out;
}

function makeOrthoCam(): OrbitCamera {
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [25, 9, 0];
  cam.distance = 140;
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

function makeRectPolygon(x0: number, y0: number, w: number, h: number): Polygon {
  return {
    kind: 'polygon',
    closed: true,
    points: [
      [x0, y0],
      [x0 + w, y0],
      [x0 + w, y0 + h],
      [x0, y0 + h],
    ],
    bulges: [0, 0, 0, 0],
    hv: { h: [0, 2], v: [1, 3] },
  };
}

function makeNativeRect(x0: number, y0: number, w: number, h: number): Extract<SketchShape, { kind: 'rectangle' }> {
  return {
    kind: 'rectangle',
    a: [x0, y0],
    b: [x0 + w, y0 + h],
  };
}

test('Fix 1 (P0 crash): 2-vertex cross-shape dimension across two settled polygon rectangles never throws undefined[0]', () => {
  const r1 = makeRectPolygon(0, 0, 18, 18);
  const r2 = makeRectPolygon(30, 0, 18, 18);
  const sk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: r1,
    done: [r2],
    activeOutlineIndex: 0,
    picked: [],
    editDim: null,
  };

  const anchorA = resolveCrossShapeAnchor(sk, 0, 'vertex', 1);
  const anchorB = resolveCrossShapeAnchor(sk, 1, 'vertex', 0);
  assert.ok(anchorA, 'vertex on R1 should resolve');
  assert.ok(anchorB, 'vertex on R2 should resolve');

  const step1 = stepCrossShapeDimensionClick({ sketch: sk, firstAnchor: null, clickedAnchor: anchorA, cursorWorld: anchorA.point });
  assert.equal(step1.kind, 'arm');

  const step2 = stepCrossShapeDimensionClick({ sketch: sk, firstAnchor: step1.anchor, clickedAnchor: anchorB, cursorWorld: anchorB.point });
  assert.equal(step2.kind, 'open-cross-dim');
  assert.equal(step2.measure.value, 12);

  const editKey = encodeCrossShapeDimKey(step2.measure);
  const skEditing: SketchState = { ...sk, editDim: editKey };
  const cam = makeOrthoCam();

  // Direct sketchMarks call with cross-shape `xdim:...` key must NOT throw `Cannot read properties of undefined (reading '0')`
  assert.doesNotThrow(() => {
    sketchMarks({
      shape: r1,
      view: { width: 960, height: 640 },
      dimensionArea: { x: 0, y: 0, width: 960, height: 640 },
      outlineLabels: [],
      referenceAnchors: new Map(),
      done: [r2],
      project: (x, y) => [x * 5 + 200, y * 5 + 200],
      outlinePath: i => {
        const a = r1.points[i];
        const b = r1.points[(i + 1) % r1.points.length];
        return [[a[0] * 5 + 200, a[1] * 5 + 200], [b[0] * 5 + 200, b[1] * 5 + 200]];
      },
      picked: [],
      hover: null,
      editDim: editKey,
      lengthLabelLayout: makeLengthLayout(),
    });
  });

  // Full drawSketchOverlay render with cross-shape editDim active must succeed and emit active cross-dim span + inline editor
  const items: ReactNode[] = [];
  let editor: ReactNode = null;
  assert.doesNotThrow(() => {
    editor = drawSketchOverlay({
      sk: skEditing,
      shape: skEditing.shape,
      cam,
      w: 960,
      h: 640,
      dimensionArea: { x: 0, y: 0, width: 960, height: 640 },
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
      items,
    });
  });

  const els = walkElements(items);
  assert.ok(els.some(el => el.props['data-cross-dim-active'] === 'true'), 'active cross-dim span should render');
  assert.ok(editor !== null, 'cross-shape InlineSketchDimension editor should render');

  // Also test with two native rectangles
  const nr1 = makeNativeRect(0, 0, 18, 18);
  const nr2 = makeNativeRect(30, 0, 18, 18);
  const nativeSk: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: nr1,
    done: [nr2],
    activeOutlineIndex: 0,
    picked: [],
    editDim: null,
  };
  const na = resolveCrossShapeAnchor(nativeSk, 0, 'vertex', 1);
  const nb = resolveCrossShapeAnchor(nativeSk, 1, 'vertex', 0);
  assert.ok(na && nb);
  const nMeasure = resolveCrossShapeMeasure(na, nb);
  assert.ok(nMeasure);
  const nativeItems: ReactNode[] = [];
  const nativeEditor = drawSketchOverlay({
    sk: { ...nativeSk, editDim: encodeCrossShapeDimKey(nMeasure) },
    shape: nr1,
    cam,
    w: 960,
    h: 640,
    dimensionArea: { x: 0, y: 0, width: 960, height: 640 },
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
    items: nativeItems,
  });
  assert.ok(nativeEditor !== null, 'native rectangle cross-shape inline editor should render');
});

test('Fix 2 (UX): clicking a vertex on R2 targets R2 for inline dimensions and hides stale R1 pills in Select mode', () => {
  const r1 = makeNativeRect(0, 0, 18, 18);
  const r2 = makeNativeRect(40, 0, 24, 12);
  const cam = makeOrthoCam();

  // Case A: Dimension mode — R1 is initially sk.shape, user clicks a vertex on R2 (shapeIndex 1)
  const skDim: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: r1,
    done: [r2],
    activeOutlineIndex: 0,
    picked: [],
    editDim: null,
  };
  const r2VertexAnchor = resolveCrossShapeAnchor(skDim, 1, 'vertex', 0);
  assert.ok(r2VertexAnchor, 'R2 vertex anchor should resolve');

  const dimItems: ReactNode[] = [];
  drawSketchOverlay({
    sk: skDim,
    shape: skDim.shape,
    cam,
    w: 960,
    h: 640,
    dimensionArea: { x: 0, y: 0, width: 960, height: 640 },
    draft: { cursor: null, crossDimAnchor: r2VertexAnchor },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    dimensions: {},
    lengthLabelLayout: makeLengthLayout(),
    items: dimItems,
  });

  const dimEls = walkElements(dimItems);
  const widthDimGroup = dimEls.find(el => el.props['data-dim'] === 'width');
  const heightDimGroup = dimEls.find(el => el.props['data-dim'] === 'height');
  assert.ok(widthDimGroup, 'active width dimension pill should render');
  assert.ok(heightDimGroup, 'active height dimension pill should render');
  const widthText = walkElements(widthDimGroup).find(el => el.type === 'text')?.props.children;
  const heightText = walkElements(heightDimGroup).find(el => el.type === 'text')?.props.children;
  assert.equal(widthText, '24', 'active inline width pill must belong to R2 (24), not stale R1 (18)');
  assert.equal(heightText, '12', 'active inline height pill must belong to R2 (12), not stale R1 (18)');

  // Also verify activateDraftShapeInPlace promotes R2 cleanly while preserving canonical order
  const activated = activateDraftShapeInPlace(skDim, 1, null);
  assert.ok(activated);
  assert.equal(activated.shape, r2);
  assert.equal(activated.activeOutlineIndex, 1);

  // Case B: Select mode — R2 is active (sk.shape), R1 is in sk.done; R1 must NOT leak stale 18/18 done-dim chips
  const skSelect: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: r2,
    done: [r1],
    activeOutlineIndex: 1,
    picked: [],
    editDim: null,
  };
  const selectItems: ReactNode[] = [];
  drawSketchOverlay({
    sk: skSelect,
    shape: skSelect.shape,
    cam,
    w: 960,
    h: 640,
    dimensionArea: { x: 0, y: 0, width: 960, height: 640 },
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
    items: selectItems,
  });
  const selectEls = walkElements(selectItems);
  assert.equal(
    selectEls.some(el => el.props['data-done-dim'] === 'width' || el.props['data-done-dim'] === 'height'),
    false,
    'R1 in sk.done must not leak stale 18/18 inline pills in Select mode',
  );
});

test('Fix 3, 4 & 5: Switch consistency, clarified construction-mode i18n, flat VectorNetworkSketchBar, and Mirror bar clearance', () => {
  const sketchPanelSrc = readFileSync(resolve('src/ui/SketchPanel.tsx'), 'utf8');
  assert.equal(sketchPanelSrc.includes('<Checkbox'), false, 'SketchPanel should use <Switch>, never <Checkbox>, for showConstruction');
  assert.ok(
    sketchPanelSrc.includes('data-sketch-inspector-show-construction="true"'),
    'showConstruction row should render a <Switch> with data-sketch-inspector-show-construction',
  );
  assert.ok(
    sketchPanelSrc.includes("t('sketch.panel.constructionMode')"),
    'construction draw/toggle row should use clarified sketch.panel.constructionMode i18n key',
  );

  const vnBarSrc = readFileSync(resolve('src/ui/VectorNetworkSketchBar.tsx'), 'utf8');
  const barTagMatch = vnBarSrc.match(/<div\s+className="([^"]+)"\s+data-vector-network-bar/);
  assert.ok(barTagMatch, 'VectorNetworkSketchBar root div should exist');
  const barClasses = barTagMatch[1];
  assert.equal(/\brounded-md\b/.test(barClasses), false, 'VectorNetworkSketchBar must not wrap Regions & 2D Booleans in a double-boxed rounded card');
  assert.equal(/\bp-2\b/.test(barClasses), false, 'VectorNetworkSketchBar must not add redundant inner card padding');
  assert.ok(barClasses.includes('border-t'), 'VectorNetworkSketchBar should use a clean flat top divider');

  const viewportSrc = readFileSync(resolve('src/viewport/view/useViewportOverlays.tsx'), 'utf8');
  assert.ok(
    viewportSrc.includes('anchorTopY - pillH - 24'),
    'Mirror on-gizmo plane bar should offset 24px above the Plane at pill / gizmo origin',
  );

  // 100% EN/KO i18n key parity for sketch-core.json
  const enCore = JSON.parse(readFileSync(resolve('src/i18n/locales/en/sketch-core.json'), 'utf8')) as Record<string, string>;
  const koCore = JSON.parse(readFileSync(resolve('src/i18n/locales/ko/sketch-core.json'), 'utf8')) as Record<string, string>;
  assert.equal(enCore['sketch.panel.constructionMode'], 'Construction mode');
  assert.equal(koCore['sketch.panel.constructionMode'], '보조선으로 그리기');
  assert.deepEqual(Object.keys(enCore).sort(), Object.keys(koCore).sort(), 'EN and KO sketch-core.json must have 100% key parity');
});
