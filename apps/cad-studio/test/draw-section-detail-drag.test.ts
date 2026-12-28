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
