import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSheet,
  layoutSheet,
  projectViews,
  toSheet,
  type DrawingDetail,
  type DrawingSection,
  type DrawingSettings,
} from '@barocss/cad-model/drawing';
import { partSnapshot } from '@barocss/cad-model/engine';
import { starterDoc } from '@barocss/cad-model/doc';
import {
  commitSectionCutDrag,
  detailCropCenterFromDrag,
  detailCropRadiusFromDrag,
  hitDetailCrop,
  hitSectionCutLine,
  sectionCutAtFromSheetPoint,
  sectionCutLineGeometry,
} from '../src/ui/drawing/sectionCutDrag';
import { applyDrawingSheetPresentation, buildBrokenOutLoop } from '../src/ui/drawing/sectionPresentation';
import { clampTableAt, commitStandardViewDrag, commitTableDrag, previewLayoutWithViewDelta, resolveOrthographicDragDeltas } from '../src/ui/drawing/sheetViewDrag';
import { detailPaperDragAt } from '../src/ui/drawing/detailPaperDrag';
import { formatSurfaceRoughnessLabel } from '../src/drawing/surfaceRoughnessCallout';
import { computeHvBadgeScreenPosition, isSegmentVertical } from '../src/sketch/hvBadgeGeometry';
import { appendLassoPoint } from '../src/viewport/lassoSelection';
import { suggestDetailViewRegion } from '../src/ui/drawing/projectionSheetBridge';
import { projectMeasure3dPulledGeometry } from '../src/viewport/dimension3dPullOut';
import { resolveSketchPullOutOrientation } from '../src/viewport/sketchDimensionPullOut';
import { checkDrawingViewsFit, computeDimensionPaperAabbs } from '../src/ui/drawing/drawingAutoDimFit';
import { pmiEdgeOn, pmiLength, pmiPick } from '../src/viewport/pmiGeometry';
import { pointIn } from '../src/ui/drawing/workspaceSnap';
import { hitSheetDimension } from '../src/ui/drawing/sheetDimensionHitTest';
import { resolvePickPixel } from '../src/viewport/pickPixelCoords';
import { computeQuadViewportRects, createDefaultQuadViewportState, projectWorldPointToPane, unprojectPanePointToWorld } from '../src/viewport/quadViewportLayout';
import { draftEllipse, ellipseAxis, ellipseSamples } from '../src/viewport/ellipseDraft';
import { draggedSpline, splineHandleGeometry } from '../src/viewport/splineHandles';
import { projectSketchEdge } from '../src/viewport/sketchOutlinePick';

function setupBracketDrawing() {
  const doc = starterDoc();
  const snap = partSnapshot(doc);
  const views = projectViews(snap.outputs.map(o => o.brep)).views;
  const settings: DrawingSettings = {
    sheet: 'A4',
    projection: 'third',
    dimensions: [],
  };
  const layout = layoutSheet(views, settings);
  return { views, settings, layout };
}

test('hitSectionCutLine and sectionCutAtFromSheetPoint drag a straight Section A–A cut line across Top view', () => {
  const { views, settings, layout } = setupBracketDrawing();
  const section: DrawingSection = { id: 'A', view: 'front', at: 16 };
  const top = layout.views.top;
  const lineMid = toSheet(top, [32, 16]);

  const hit = hitSectionCutLine(lineMid, layout, views, [section], settings.orientation);
  assert.ok(hit, 'expected hit on Section A–A cut line');
  assert.equal(hit.section.id, 'A');
  assert.equal(hit.showing, 'top');

  // Dragging away from the cut line (down by 6 mm on model Y -> y = 10 mm) updates `at` cleanly.
  const movedPt = toSheet(top, [32, 10]);
  const nextAt = sectionCutAtFromSheetPoint(movedPt, layout, views, hit);
  assert.equal(nextAt, 10);

  // Dragging past the edge of the solid clamps safely inside the view bounds.
  const farPt = toSheet(top, [32, 200]);
  const clampedAt = sectionCutAtFromSheetPoint(farPt, layout, views, hit);
  assert.ok(clampedAt > 16 && clampedAt < 32, `expected clamped inside (16, 32), got ${clampedAt}`);

  // Clicking far away from the cut line misses (lets sheet pan work).
  assert.equal(hitSectionCutLine([5, 5], layout, views, [section], settings.orientation), null);

  // Committing a dragged legacy `settings.section = { y: 16 }` updates `section.y` despite fresh sectionsOf() objects.
  const legacySettings: DrawingSettings = { ...settings, section: { y: 16 } };
  const committed = commitSectionCutDrag(legacySettings, 'A', 10);
  assert.notEqual(committed, legacySettings);
  assert.deepEqual(committed.section, { y: 10 });
  assert.equal(commitSectionCutDrag(legacySettings, 'A', 16), legacySettings);
});

test('hitDetailCrop and detailCropCenterFromDrag drag a Detail B crop circle on its parent view', () => {
  const { views, settings, layout } = setupBracketDrawing();
  const detail: DrawingDetail = { id: 'B', view: 'top', center: [32, 16], radius: 8 };
  const sheet = buildSheet(views, layout, { ...settings, details: [detail] }, { title: 'Test', date: '2026-12-09' });
  const top = layout.views.top;
  const rimPt = toSheet(top, [40, 16]);

  const hit = hitDetailCrop(rimPt, layout, sheet, [detail]);
  assert.ok(hit, 'expected hit on Detail B crop circle');
  assert.equal(hit.detail.id, 'B');

  const shiftedPt = toSheet(top, [46, 20]);
  const nextCenter = detailCropCenterFromDrag(detail.center, rimPt, shiftedPt, hit.placement);
  assert.deepEqual(nextCenter, [38, 20]);

  // Stationary pointer preserves exact initial center.
  assert.deepEqual(detailCropCenterFromDrag(detail.center, rimPt, rimPt, hit.placement), [32, 16]);
});

test('#1607: Detail crop circumference hit resizes radius, interior hit moves, sectionCutLineGeometry returns handles, and broken-out section stays clamped inside box', () => {
  const { views, settings, layout } = setupBracketDrawing();
  const detail: DrawingDetail = { id: 'B', view: 'top', center: [32, 16], radius: 8 };
  const sheet = buildSheet(views, layout, { ...settings, details: [detail] }, { title: 'Test', date: '2026-12-09' });
  const top = layout.views.top;

  // Rim hit => resize mode; interior center hit => move mode
  const rimPt = toSheet(top, [40, 16]);
  const centerPt = toSheet(top, [32, 16]);
  const rimHit = hitDetailCrop(rimPt, layout, sheet, [detail]);
  const centerHit = hitDetailCrop(centerPt, layout, sheet, [detail]);
  assert.equal(rimHit?.mode, 'resize');
  assert.equal(centerHit?.mode, 'move');

  const resizedRadius = detailCropRadiusFromDrag(detail, toSheet(top, [46, 16]), rimHit!.placement);
  assert.equal(resizedRadius, 14);

  // Straight Section A–A cut line exposes sheet-space endpoints & midpoint for on-canvas drag handles
  const section: DrawingSection = { id: 'A', view: 'front', at: 16 };
  const geom = sectionCutLineGeometry(layout, views, section, settings.orientation);
  assert.ok(geom);
  assert.equal(geom.id, 'A');
  assert.equal(geom.showing, 'top');

  // Broken-out section wavy loop is strictly clamped inside the view box so it never overlaps labels below
  const syntheticBox = [30, 100, 90, 125] as const;
  const fakeLayout = {
    ...layout,
    sections: [{ id: 'section', section: 'A', of: 'front', scale: 1, origin: [60, 112.5], box: syntheticBox }],
  } as unknown as typeof layout;
  const fakeSheet = {
    ...sheet,
    groups: [
      {
        role: 'section',
        id: 'A',
        marks: [
          { kind: 'line', a: [35, 112.5], b: [85, 112.5], pen: 'visible' },
          { kind: 'text', at: [60, 130], text: 'SECTION A–A', size: 3.5, anchor: 'middle' },
        ],
      },
    ],
  } as unknown as typeof sheet;
  const presented = applyDrawingSheetPresentation(fakeSheet, {
    layout: fakeLayout,
    sectionPresentation: { A: { brokenOut: { enabled: true, centerU: 0, centerV: 0, radiusMm: 40 } } },
  });
  const secGroup = presented?.groups.find(g => g.role === 'section' && g.id === 'A');
  assert.ok(secGroup);
  const breakPoly = secGroup.marks.find(m => m.kind === 'polyline');
  assert.ok(breakPoly && breakPoly.kind === 'polyline');
  for (const [, y] of breakPoly.points) {
    assert.ok(y >= syntheticBox[1] && y <= syntheticBox[3], `Broken-out wave point y=${y} escaped box [${syntheticBox[1]}, ${syntheticBox[3]}]`);
  }
});

test('non-finite guards in hvBadgeGeometry, lassoSelection, detailPaperDrag, sectionCutDrag, sheetViewDrag, sectionPresentation, and surfaceRoughnessCallout (#1665, #1679)', () => {
  // #1665
  assert.equal(isSegmentVertical([0, 0], [0, Number.POSITIVE_INFINITY]), false);
  const badgePos = computeHvBadgeScreenPosition([Number.NaN, 0], [10, 0], 'H');
  assert.equal(Number.isFinite(badgePos[0]) && Number.isFinite(badgePos[1]), true);

  const lasso: [number, number][] = [[0, 0]];
  assert.equal(appendLassoPoint(lasso, Number.POSITIVE_INFINITY, 5), false);
  assert.equal(lasso.length, 1);

  assert.deepEqual(detailPaperDragAt([10, 10], [0, 0], [Number.NaN, 5]), [10, 10]);

  // #1679
  const { views, settings, layout } = setupBracketDrawing();
  const section: DrawingSection = { id: 'A', view: 'front', at: 16 };
  const top = layout.views.top;
  const hit = hitSectionCutLine(toSheet(top, [32, 16]), layout, views, [section], settings.orientation)!;
  assert.equal(sectionCutAtFromSheetPoint([100, Number.NaN], layout, views, hit), 16);

  const secSettings: DrawingSettings = { ...settings, sections: [section] };
  assert.equal(commitSectionCutDrag(secSettings, 'A', Number.NaN), secSettings);
  assert.equal(commitSectionCutDrag(secSettings, 'A', Number.POSITIVE_INFINITY), secSettings);

  const detail: DrawingDetail = { id: 'B', view: 'top', center: [32, 16], radius: 8 };
  const sheet = buildSheet(views, layout, { ...settings, details: [detail] }, { title: 'Test', date: '2026-12-09' });
  const detHit = hitDetailCrop(toSheet(top, [40, 16]), layout, sheet, [detail])!;
  assert.equal(detailCropRadiusFromDrag(detail, [Number.NaN, 100], detHit.placement), 8);
  assert.equal(detailCropRadiusFromDrag(detail, [Number.POSITIVE_INFINITY, 100], detHit.placement), 8);
  assert.deepEqual(detailCropCenterFromDrag([32, 16], [100, 100], [Number.NaN, 110], detHit.placement), [32, 16]);
  assert.deepEqual(detailCropCenterFromDrag([32, 16], [100, 100], [Number.POSITIVE_INFINITY, 110], detHit.placement), [32, 16]);

  const clamped = clampTableAt([Number.NaN, 50], [0, 0, 40, 20], [10, 10, 280, 200]);
  assert.ok(clamped[0] >= 12 && clamped[0] <= 238, `expected clamped X inside frame, got ${clamped[0]}`);
  const tableSettings: DrawingSettings = { ...settings, tables: [{ id: 't1', kind: 'bom', at: [20, 20], corner: 'top-left' }] };
  assert.equal(commitTableDrag(tableSettings, 't1', [Number.NaN, 50]), tableSettings);
  assert.equal(commitTableDrag(tableSettings, 't1', [Number.POSITIVE_INFINITY, 50]), tableSettings);

  assert.deepEqual(resolveOrthographicDragDeltas('front', [Number.NaN, 10]), {});
  assert.equal(previewLayoutWithViewDelta(layout, 'front', [Number.POSITIVE_INFINITY, 0]), layout);
  assert.equal(commitStandardViewDrag(settings, 'front', [Number.POSITIVE_INFINITY, 0]), settings);

  assert.deepEqual(buildBrokenOutLoop(10, 20, Number.NaN, 8), []);
  assert.deepEqual(buildBrokenOutLoop(10, 20, Number.POSITIVE_INFINITY, 8), []);

  const roughLabel = formatSurfaceRoughnessLabel({ metric: 'Ra', valueUm: Number.NaN, process: 'machined' });
  assert.equal(roughLabel.includes('NaN'), false);
});

test('non-finite & normalization guards across drawing/viewport helpers (#1686, #1690, #1691, #1692)', () => {
  // #1686
  const detailRegion = suggestDetailViewRegion(
    { front: { min: [Number.NaN, -10], max: [10, 10], edges: [], circles: [], faces: [], right: [1, 0, 0], up: [0, 1, 0] } } as unknown as Parameters<typeof suggestDetailViewRegion>[0],
    'front',
  );
  assert.deepEqual(detailRegion, { cx: 0, cy: 0, radius: 10 });
  assert.equal(projectMeasure3dPulledGeometry([0, 0], [100, 0], [0, 20], [100, 20], Number.NaN, 600), null);
  assert.equal(resolveSketchPullOutOrientation([0, 0], [10, 10], [Number.NaN, 5], true), 'aligned');

  // #1690
  assert.equal(pmiEdgeOn([0, 0, 10], [1, 0, 0.05]), true);
  assert.equal(pmiEdgeOn([Number.NaN, 0, 1], [0, 0, 1]), true);
  assert.equal(pmiLength([Number.NaN, 0, 0], [1, 0, 0]), 0);
  const ann = {
    id: 'ann-1',
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
    lines: [{ a: [0, 0, 0], b: [10, 0, 0] }],
    arcs: [],
    arrows: [],
    texts: [],
    targets: [],
  } as unknown as Parameters<typeof pmiPick>[0][number];
  assert.equal(pmiPick([ann], p => [p[0], p[1]], 5, 0, Number.POSITIVE_INFINITY), null);

  const { views, settings, layout } = setupBracketDrawing();
  const pt = pointIn(views.front, { view: 'front', edge: 'e1', at: 'end', near: [Number.NaN, 0, 0] } as unknown as Parameters<typeof pointIn>[1]);
  assert.deepEqual(pt, [0, 0]);

  const badMarginBoxes = computeDimensionPaperAabbs(
    [{ id: 'd1', kind: 'linear', view: 'front', a: { at: [0, 0] }, b: { at: [10, 0] }, place: [5, 5], orient: 'horizontal' }] as unknown as Parameters<typeof computeDimensionPaperAabbs>[0],
    layout,
    Number.NaN,
  );
  assert.ok(badMarginBoxes.every(b => b.every(Number.isFinite)));

  const badLayout = {
    ...layout,
    views: { ...layout.views, front: { ...layout.views.front, box: [Number.POSITIVE_INFINITY, 20, Number.NEGATIVE_INFINITY, 90] as [number, number, number, number] } },
  };
  const fit = checkDrawingViewsFit(badLayout);
  assert.equal(fit.fits, false);
  assert.equal(fit.overflowsFrame, true);

  // #1691
  const sheetWithText = buildSheet(views, layout, settings, { title: 'Test', date: '2026-12-09' });
  const fakeTextSheet = {
    ...sheetWithText,
    groups: [
      {
        role: 'dimension',
        id: 'd1',
        marks: [{ kind: 'text', at: [10, 10], text: '64', size: 3.5, anchor: 'middle' }],
      },
    ],
  } as unknown as typeof sheetWithText;
  assert.equal(hitSheetDimension([Number.NaN, 0], fakeTextSheet, [{ id: 'd1' } as unknown as Parameters<typeof hitSheetDimension>[2][number]]), null);

  const pxNaN = resolvePickPixel(Number.NaN, 100, 800, 600, 1600, 1200);
  assert.equal(pxNaN.inBounds, false);
  assert.equal(Number.isFinite(pxNaN.px) && Number.isFinite(pxNaN.pointerNdcX) && Number.isFinite(pxNaN.sampleNdcX), true);

  const qState = { ...createDefaultQuadViewportState(), mode: '4-up' as const };
  const rects = computeQuadViewportRects(qState, Number.NaN, 600);
  assert.equal(rects.every(r => Number.isFinite(r.x) && Number.isFinite(r.width)), true);
  const topPane = qState.panes[0]!;
  const hl = projectWorldPointToPane([Number.NaN, 0, 0], topPane, Number.NaN);
  assert.equal(Number.isFinite(hl.u) && Number.isFinite(hl.v), true);
  const wp = unprojectPanePointToWorld(topPane, Number.NaN, 0.5, [0, 0, 0], 100, Number.POSITIVE_INFINITY);
  assert.equal(wp.every(Number.isFinite), true);

  // #1692
  assert.equal(ellipseAxis([0, 0], [Number.POSITIVE_INFINITY, 0]), null);
  assert.equal(draftEllipse({ c: [0, 0], a: [10, 0] }, [0, Number.POSITIVE_INFINITY]), null);
  assert.deepEqual(ellipseSamples({ center: [Number.NaN, 0], rx: 10, ry: 5, angle: 0 }, 4), []);

  const spDef = { closed: true, fit: [[0, 0], [20, 0], [10, 15]] as [number, number][], handles: [0, 90, 180] };
  assert.equal(draggedSpline(spDef, { kind: 'fit', i: 0 }, [Number.NaN, Number.POSITIVE_INFINITY]), spDef);
  assert.equal(draggedSpline(spDef, { kind: 'handle', i: 0, sign: 1 }, [Number.POSITIVE_INFINITY, 0]), spDef);
  const spGeom = splineHandleGeometry(spDef, () => [Number.NaN, Number.NaN]);
  assert.equal(spGeom.every(g => g.c.every(Number.isFinite) && g.fwd.every(Number.isFinite)), true);

  const arcPts = projectSketchEdge({ points: [[0, 0], [10, 0]], bulges: [0.5] }, 0, (x, y) => [x, y], -1);
  assert.ok(arcPts.length > 2, `expected curved arc sampling with negative orthographicScale, got ${arcPts.length}`);
});
