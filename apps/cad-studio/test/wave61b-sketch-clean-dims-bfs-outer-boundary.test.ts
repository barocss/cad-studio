import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { OrbitCamera } from '../src/viewport/camera';
import { drawSketchOverlay, shouldShowSketchDimensionChip } from '../src/viewport/sketchOverlay';
import { createSketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';
import {
  extractSketchOuterBoundary,
  flattenSketchBooleanGroup,
  resolveBooleanTargetIndices,
} from '../src/sketch/vectorNetworkSketch';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';
import {
  createDraftHistory,
  draftHistoryState,
  restoreDraftHistory,
} from '../src/sketch/draftHistory';
import { SketchTransformPanel } from '../src/ui/SketchTransformPanel';
import { VectorNetworkSketchBar } from '../src/ui/VectorNetworkSketchBar';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { t as studioT } from '../src/i18n/studioI18n';

function makeOrthoCam(): OrbitCamera {
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [25, 15, 0];
  cam.distance = 120;
  cam.azimuth = 0;
  cam.elevation = Math.PI / 2;
  return cam;
}

function renderOverlaySvg(
  sk: SketchState,
  draft: Parameters<typeof drawSketchOverlay>[0]['draft'] = { cursor: null },
  layout = createSketchLengthLabelLayout(() => {}),
): { html: string; editor: ReactNode } {
  const items: ReactNode[] = [];
  const editor = drawSketchOverlay({
    sk,
    shape: sk.shape,
    cam: makeOrthoCam(),
    w: 960,
    h: 640,
    dimensionArea: { x: 0, y: 0, width: 960, height: 640 },
    draft,
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: sk.tool === 'select' || sk.tool === 'dimension',
    cutting: false,
    banding: false,
    dimensions: {},
    lengthLabelLayout: layout,
    items,
  });
  return { html: renderToStaticMarkup(createElement('svg', null, ...items)), editor };
}

test('Wave 61B Feature 1: uncommitted auto-dimension chips stay hidden after drawing, while driving dims, live draw readout, D tool & inline edit stay visible', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [30, 18] };
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [60, 10], r: 8 };
  const slot: Extract<SketchShape, { kind: 'slot' }> = { kind: 'slot', a: [0, 35], b: [25, 35], r: 5 };
  const poly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
    bulges: [0, 0, 0, 0],
  };

  // 1a. Newly drawn shapes in draw tools ('rectangle', 'circle', 'slot', 'polygon') hide uncommitted auto-chips
  const rectDraw = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'rectangle',
    shape: rect,
    done: [circle, slot],
    picked: [],
    editDim: null,
  });
  assert.equal(rectDraw.html.includes('data-dim="width"'), false, 'uncommitted rect width chip must be hidden after drawing');
  assert.equal(rectDraw.html.includes('data-dim="height"'), false, 'uncommitted rect height chip must be hidden after drawing');
  assert.equal(rectDraw.html.includes('data-done-dim="diameter"'), false, 'uncommitted done circle chip must be hidden');
  assert.equal(rectDraw.html.includes('data-done-dim="slot-length"'), false, 'uncommitted done slot chip must be hidden');

  const circleDraw = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'circle',
    shape: circle,
    done: [],
    picked: [],
    editDim: null,
  });
  assert.equal(circleDraw.html.includes('data-dim="diameter"'), false, 'uncommitted circle diameter chip must be hidden');

  const slotDraw = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'slot',
    shape: slot,
    done: [],
    picked: [],
    editDim: null,
  });
  assert.equal(slotDraw.html.includes('data-dim="slot-length"'), false, 'uncommitted slot-length chip must be hidden');
  assert.equal(slotDraw.html.includes('data-dim="slot-width"'), false, 'uncommitted slot-width chip must be hidden');

  const polyDraw = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'polygon',
    shape: poly,
    done: [],
    picked: [],
    editDim: null,
  });
  assert.equal(polyDraw.html.includes('data-dim="len0"'), false, 'uncommitted polygon len0 chip must be hidden');
  assert.equal(polyDraw.html.includes('data-dim="len1"'), false, 'uncommitted polygon len1 chip must be hidden');

  // 1b. Live draw readout pill STILL renders while actively drawing with cursor
  const rectLiveDraw = renderOverlaySvg(
    {
      plane: xyPlane(),
      tool: 'rectangle',
      shape: rect,
      done: [],
      picked: [],
      editDim: null,
    },
    { cursor: [30, 18] },
  );
  assert.ok(rectLiveDraw.html.includes('data-sketch-live-size-pill="true"'), 'live draw size readout must stay visible while drawing');

  // 1c. Committed driving dimensions ALWAYS render cleanly (even in draw tools or select mode)
  const drivenPoly: Polygon = {
    ...poly,
    lengths: { 0: 40 },
  };
  const drivenPolyOverlay = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'select',
    shape: drivenPoly,
    done: [],
    picked: [],
    editDim: null,
  });
  assert.ok(drivenPolyOverlay.html.includes('data-dim="len0"'), 'committed driving len0 must ALWAYS render');
  assert.equal(drivenPolyOverlay.html.includes('data-dim="len1"'), false, 'undriven sibling len1 must stay hidden');

  const drivenRect: Extract<SketchShape, { kind: 'rectangle' }> = {
    ...rect,
    expressions: { width: 'W' },
  };
  const drivenRectOverlay = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'rectangle',
    shape: drivenRect,
    done: [],
    picked: [],
    editDim: null,
  });
  assert.ok(drivenRectOverlay.html.includes('data-dim="width"'), 'committed rect expression width must ALWAYS render');
  assert.equal(drivenRectOverlay.html.includes('data-dim="height"'), false, 'uncommitted rect height must stay hidden');

  // 1d. Dimension tool (D) reveals clickable/pull-out dimension chips for placement
  const dimToolOverlay = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'dimension',
    shape: rect,
    done: [circle],
    picked: [],
    editDim: null,
  });
  assert.ok(dimToolOverlay.html.includes('data-dim="width"'), 'Dimension tool must reveal rect width chip');
  assert.ok(dimToolOverlay.html.includes('data-dim="height"'), 'Dimension tool must reveal rect height chip');
  assert.ok(dimToolOverlay.html.includes('data-done-dim="diameter"'), 'Dimension tool must reveal done circle chip');

  // 1e. Active inline dimension edit still mounts editor cleanly outside D mode
  const inlineEdit = renderOverlaySvg({
    plane: xyPlane(),
    tool: 'rectangle',
    shape: rect,
    done: [],
    picked: [],
    editDim: 'width',
  });
  assert.ok(inlineEdit.editor !== null, 'active inline edit must mount InlineSketchDimension');
  assert.ok(inlineEdit.html.includes('data-dim-line="width"'), 'active inline edit must render dimension witness/line');
  assert.equal(shouldShowSketchDimensionChip(false, false, false), false);
});

test('Wave 61B Feature 2: resolveBooleanTargetIndices uses connected-component BFS so 3 chained overlapping rectangles merge in 1 click while disjoint D stays untouched', () => {
  const rectA: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 10] };
  const rectB: SketchShape = { kind: 'rectangle', a: [15, 0], b: [35, 10] };
  const rectC: SketchShape = { kind: 'rectangle', a: [30, 0], b: [50, 10] }; // overlaps B, NOT A!
  const rectD: SketchShape = { kind: 'rectangle', a: [100, 0], b: [120, 10] }; // completely disjoint

  const allShapes: SketchShape[] = [rectA, rectB, rectC, rectD];
  // With only rectA active/selected, 1-hop used to miss rectC; BFS discovers [0, 1, 2] in 1 pass!
  const targets = resolveBooleanTargetIndices(allShapes, [0], 0);
  assert.deepEqual(targets, [0, 1, 2], 'BFS must transitively discover A -> B -> C while excluding disjoint D');

  // Flattening that 1-click union merges A+B+C into 1 contour (total width 50, height 10) and leaves D untouched!
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: rectA,
    done: [rectB, rectC, rectD],
    activeOutlineIndex: 0,
    picked: [],
    editDim: null,
  };
  const flat = flattenSketchBooleanGroup(sketch, {
    id: 'bfs-union-chain',
    op: 'union',
    sourceIndices: targets,
    active: true,
  });
  assert.equal(flat.ok, true, '1-click union of 3 chained rectangles must succeed');
  if (!flat.ok) return;
  const afterShapes = getSketchShapes(flat.next);
  assert.equal(afterShapes.length, 2, '3 chained rectangles merge into 1 + 1 untouched disjoint D = 2 shapes');
  assert.deepEqual(afterShapes[0], rectD, 'disjoint rectangle D must remain 100% untouched');
});

test('Wave 61B Feature 3: extractSketchOuterBoundary extracts outermost solid silhouette from normal & construction shapes, discards holes, preserves construction guides, and supports Undo/Redo', () => {
  // 3a. Construction-only overlapping rectangle + circle -> preserves BOTH construction guides, appends solid with exact analytic arc!
  const constRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [30, 20], construction: true };
  const constCircle: SketchShape = { kind: 'circle', c: [30, 10], r: 10, construction: true };
  const sketchConst: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: constCircle,
    done: [constRect],
    picked: [],
    editDim: null,
  };

  const doc = emptyDoc();
  const history = createDraftHistory();
  const resConst = extractSketchOuterBoundary(sketchConst);
  assert.equal(resConst.ok, true, 'extracting outer boundary from construction guides must succeed');
  if (!resConst.ok) return;
  assert.equal(resConst.extractedCount, 1, 'should extract 1 merged outer silhouette');
  assert.equal(resConst.preservedConstructionCount, 2, 'must preserve both construction guides');

  const afterConst = getSketchShapes(resConst.next);
  assert.equal(afterConst.length, 3, '2 preserved construction guides + 1 new solid silhouette');
  assert.equal(afterConst[0]!.construction, true, 'construction rect preserved');
  assert.equal(afterConst[1]!.construction, true, 'construction circle preserved');
  const extracted = afterConst[2]!;
  assert.equal(Boolean(extracted.construction), false, 'extracted silhouette must be a solid (non-construction) shape');
  assert.equal(extracted.kind, 'polygon');
  if (extracted.kind === 'polygon') {
    assert.equal(extracted.closed, true);
    assert.ok(
      Boolean(extracted.bulges?.some(b => Math.abs(b) > 1e-4)),
      'extracted rect+circle silhouette must preserve exact analytic circular arc bulge',
    );
  }

  // Full ⌘Z Undo & ⌘⇧Z Redo round-trip
  history.push(draftHistoryState(doc, sketchConst), draftHistoryState(doc, resConst.next));
  const undoneStep = history.undo(draftHistoryState(doc, resConst.next));
  assert.ok(undoneStep, 'Undo after outer boundary extraction must succeed');
  const undoneSketch = restoreDraftHistory(resConst.next, undoneStep);
  assert.equal(getSketchShapes(undoneSketch).length, 2, 'Undo must restore original 2 construction guides');
  assert.equal(getSketchShapes(undoneSketch).every(s => Boolean(s.construction)), true);

  const redoneStep = history.redo(draftHistoryState(doc, undoneSketch));
  assert.ok(redoneStep, 'Redo after Undo must succeed');
  const redoneSketch = restoreDraftHistory(undoneSketch, redoneStep);
  assert.equal(getSketchShapes(redoneSketch).length, 3, 'Redo must restore extracted solid silhouette');

  // 3b. Frame with interior hole (4 overlapping solid rectangles forming a donut) -> keeps ONLY outermost silhouette (discards hole!)
  const topBar: SketchShape = { kind: 'rectangle', a: [0, 30], b: [40, 40] };
  const botBar: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 10] };
  const leftBar: SketchShape = { kind: 'rectangle', a: [0, 0], b: [10, 40] };
  const rightBar: SketchShape = { kind: 'rectangle', a: [30, 0], b: [40, 40] };
  const frameSketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: rightBar,
    done: [topBar, botBar, leftBar],
    picked: [],
    editDim: null,
  };
  const resFrame = extractSketchOuterBoundary(frameSketch, { selectedShapeIndices: [0, 1, 2, 3] });
  assert.equal(resFrame.ok, true, 'frame outer boundary extraction must succeed');
  if (!resFrame.ok) return;
  assert.equal(resFrame.extractedCount, 1, 'must keep ONLY outermost perimeter loop and discard interior hole');
  assert.equal(resFrame.preservedConstructionCount, 4, 'all 4 original source rectangles must be preserved as construction guides');
  const frameAfter = getSketchShapes(resFrame.next);
  assert.equal(frameAfter.length, 5, '4 preserved source guides + 1 extracted solid outer boundary');
  assert.equal(frameAfter.slice(0, 4).every(s => Boolean(s.construction)), true, 'original source shapes converted to construction guides');
  assert.equal(Boolean(frameAfter[4]!.construction), false, 'extracted outer boundary is a solid profile');
  assert.ok(Math.abs(resFrame.area - 1600) < 10, `expected outer 40×40 = 1600 mm², got ${resFrame.area}`);

  // 3b-ii. Iterative workflow: move one preserved source guide (rightBar shifted +10mm in X) & re-extract with that guide selected
  const movedRight: SketchShape = { kind: 'rectangle', a: [40, 0], b: [50, 40], construction: true };
  const shiftedTop: SketchShape = { kind: 'rectangle', a: [0, 30], b: [50, 40], construction: true };
  const movedSketch: SketchState = {
    ...resFrame.next,
    done: [shiftedTop, frameAfter[1]!, frameAfter[2]!, movedRight],
    shape: frameAfter[4]!,
  };
  const reExtract = extractSketchOuterBoundary(movedSketch, { selectedShapeIndices: [3] });
  assert.equal(reExtract.ok, true, 're-extracting from a moved preserved construction guide must succeed');
  if (reExtract.ok) {
    assert.ok(Math.abs(reExtract.area - 2000) < 20, `expected updated outer 50×40 = 2000 mm², got ${reExtract.area}`);
  }

  // 3c. UI wiring in SketchTransformPanel & VectorNetworkSketchBar + EN/KO i18n
  assert.equal(studioT('en', 'sketch.booleans.extractOuter'), 'Extract Outer');
  assert.equal(studioT('ko', 'sketch.booleans.extractOuter'), '외곽선 추출');

  const panelHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(SketchTransformPanel, {
        sketch: sketchConst,
        selectedShapeIndices: [0, 1],
        onUpdateSketch: () => {},
        onChangeSelection: () => {},
      }),
    ),
  );
  assert.equal(panelHtml.includes('data-transform-boolean="extract-outer"'), false, 'SketchTransformPanel must NOT duplicate Extract Outer button (Wave 75B)');

  const barHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(VectorNetworkSketchBar, {
        sketch: sketchConst,
        selectedShapeIndices: [0, 1],
        onShape: () => {},
        onReplaceSketch: () => {},
      }),
    ),
  );
  assert.ok(barHtml.includes('data-sketch-boolean="extract-outer"'), 'VectorNetworkSketchBar must render Extract Outer button even for construction-only sketches');
  assert.ok(barHtml.includes('Extract Outer'), 'VectorNetworkSketchBar must render localized EN label');

  const barKoHiddenHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(VectorNetworkSketchBar, {
        sketch: sketchConst,
        selectedShapeIndices: [0, 1],
        hideBooleans: true,
        onShape: () => {},
        onReplaceSketch: () => {},
      }),
    ),
  );
  assert.ok(barKoHiddenHtml.includes('data-sketch-boolean="extract-outer"'), 'VectorNetworkSketchBar keeps single Extract Outer button when hideBooleans is true');
  assert.ok(barKoHiddenHtml.includes('외곽선 추출'), 'VectorNetworkSketchBar renders localized KO Extract Outer label');
});
