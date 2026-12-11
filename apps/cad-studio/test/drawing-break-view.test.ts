import assert from 'node:assert/strict';
import test from 'node:test';
import { brepFromPrismatic, prismaticFromProfile } from '@barocss/cad';
import type { DrawingSettings, DrawingViews } from '@barocss/cad-model/drawing';
import { projectFourViews } from '@barocss/cad-projection';
import { isBreakLineEdge } from '@barocss/cad-projection/break-view';
import {
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  applyDimensionTextHeightToSheetMarkup,
  buildProjectionDocumentFromViews,
  clampDimensionTextHeightMm,
  exportProjectionLayeredDxf,
  exportProjectionSheetSvg,
  exportProjectionVectorPdf,
  renderProjectionBreakViewSvg,
  suggestBreakViewRange,
  validateBreakViewConfig,
} from '../src/ui/drawing/projectionSheetBridge';
import { parseFlexibleDrawingScale } from '../src/ui/drawing/SheetScaleControl';

function makeLongShaftViews(): DrawingViews {
  // 200mm long cylindrical shaft along X-like horizontal span (built as 200x24x24 bar + cylindrical ends)
  const beam = brepFromPrismatic(
    prismaticFromProfile({
      outer: [
        { kind: 'line', start: [0, -12] },
        { kind: 'line', start: [200, -12] },
        { kind: 'line', start: [200, 12] },
        { kind: 'line', start: [0, 12] },
      ],
      height: 24,
      from: 0,
      tag: 'shaft',
    }),
    { id: 'shaft' },
  );
  const projDoc = projectFourViews([beam]);
  const byId = new Map(projDoc.views.map(v => [v.id, v.projection]));
  return {
    front: byId.get('front')!,
    top: byId.get('top')!,
    right: byId.get('right')!,
    iso: byId.get('iso')!,
  } as unknown as DrawingViews;
}

const BASE_SETTINGS: DrawingSettings = {
  sheet: 'A3',
  projection: 'third',
  hidden: true,
  units: 'mm',
} as DrawingSettings;

test('suggestBreakViewRange & validateBreakViewConfig produce valid vertical and horizontal break intervals', () => {
  const views = makeLongShaftViews();
  const vert = suggestBreakViewRange(views, 'front', 'vertical');
  assert.ok(vert.end > vert.start, 'vertical end > start');
  assert.ok(vert.gap > 0 && vert.gap < vert.end - vert.start, 'vertical gap strictly smaller than span');
  assert.equal(validateBreakViewConfig({ enabled: true, viewId: 'front', orientation: 'vertical', style: 'curved', ...vert }), null);

  const horiz = suggestBreakViewRange(views, 'front', 'horizontal');
  assert.ok(horiz.end > horiz.start, 'horizontal end > start');
  assert.equal(validateBreakViewConfig({ enabled: true, viewId: 'front', orientation: 'horizontal', style: 'zigzag', ...horiz }), null);

  assert.ok(validateBreakViewConfig({ enabled: true, viewId: 'front', orientation: 'vertical', style: 'zigzag', start: 50, end: 50, gap: 4 }));
  assert.ok(validateBreakViewConfig({ enabled: true, viewId: 'front', orientation: 'vertical', style: 'zigzag', start: 50, end: 60, gap: 12 }));
});

test('Break View bridge emits ISO break-line edges across live SVG, Vector PDF 1.4, and Layered AC1015 DXF', () => {
  const views = makeLongShaftViews();
  const suggested = suggestBreakViewRange(views, 'front', 'vertical');

  for (const style of ['zigzag', 'curved', 'straight'] as const) {
    const config = {
      ...DEFAULT_PROJECTION_EXPORT_CONFIG,
      breakView: {
        enabled: true,
        viewId: 'front' as const,
        orientation: 'vertical' as const,
        style,
        ...suggested,
      },
    };

    const brokenDoc = buildProjectionDocumentFromViews(views, BASE_SETTINGS, config.breakView);
    const frontView = brokenDoc.views.find(v => v.id === 'front')!;
    assert.ok(frontView.projection.edges.some(e => isBreakLineEdge(e)), `Expected break-line edges for style=${style}`);

    const svgRes = renderProjectionBreakViewSvg(views, BASE_SETTINGS, config);
    assert.ok(svgRes && svgRes.error === null, `SVG preview failed for style=${style}: ${svgRes?.error}`);
    assert.ok(svgRes!.svg.includes('data-edge-kind="break-line"'), `Expected break-line strokes in SVG for style=${style}`);
    assert.ok(svgRes!.collapsedMm > 0, 'Expected positive collapsed length');

    const pdf = exportProjectionVectorPdf({
      views,
      settings: BASE_SETTINGS,
      config,
      title: 'Long Shaft',
      date: '2026-12-12',
    });
    assert.ok(pdf.bytes.byteLength > 1000, `Expected non-empty PDF for style=${style}`);
    const header = new TextDecoder().decode(pdf.bytes.slice(0, 8));
    assert.ok(header.startsWith('%PDF-1.4'), `Expected PDF 1.4 header, got ${header}`);

    const dxf = exportProjectionLayeredDxf({
      views,
      settings: BASE_SETTINGS,
      config,
      version: 'AC1015',
      title: 'Long Shaft',
      date: '2026-12-12',
    });
    assert.ok(dxf.bytes.byteLength > 500, `Expected non-empty DXF for style=${style}`);
    assert.ok(dxf.layerCounts.VISIBLE > 0, `Expected visible DXF entities for style=${style}`);
  }
});

test('v0.3.0-beta.2 parseFlexibleDrawingScale & dimensionTextHeightMm work across SVG, PDF 1.4, and DXF', () => {
  assert.equal(parseFlexibleDrawingScale('1:4'), 0.25);
  assert.equal(parseFlexibleDrawingScale('1/4'), 0.25);
  assert.equal(parseFlexibleDrawingScale('2:1'), 2);
  assert.equal(parseFlexibleDrawingScale('0.5'), 0.5);
  assert.equal(parseFlexibleDrawingScale(''), null);
  assert.equal(parseFlexibleDrawingScale('0:1'), null);
  assert.equal(parseFlexibleDrawingScale('1001:1'), null);

  assert.equal(clampDimensionTextHeightMm(3.5), 3.5);
  assert.equal(clampDimensionTextHeightMm(0.2), 1);
  assert.equal(clampDimensionTextHeightMm(99), 50);

  const sampleMarkup = '<g data-dim="d1"><text fill="#000" x="10" y="20" font-size="3.5">180</text></g><g><text x="0" y="0" font-size="3.5">TITLE</text></g>';
  const scaledMarkup = applyDimensionTextHeightToSheetMarkup(sampleMarkup, 7);
  assert.ok(scaledMarkup.includes('<g data-dim="d1"><text fill="#000" x="10" y="20" font-size="7">180</text></g>'));
  assert.ok(scaledMarkup.includes('<g><text x="0" y="0" font-size="3.5">TITLE</text></g>'), 'Non-dimension title text remains unchanged');

  const views = makeLongShaftViews();
  const config = { ...DEFAULT_PROJECTION_EXPORT_CONFIG, dimensionTextHeightMm: 7 };
  const sheetSvg = exportProjectionSheetSvg({ views, settings: BASE_SETTINGS, config, title: 'Shaft', date: '2026-12-12' });
  assert.ok(sheetSvg.includes('<svg') && sheetSvg.includes('Shaft'), 'renderDrawingSheetSvg renders sheet cleanly');

  const pdf = exportProjectionVectorPdf({ views, settings: BASE_SETTINGS, config, title: 'Shaft', date: '2026-12-12' });
  assert.ok(new TextDecoder().decode(pdf.bytes.slice(0, 8)).startsWith('%PDF-1.4'));

  const dxf = exportProjectionLayeredDxf({ views, settings: BASE_SETTINGS, config, version: 'AC1015', title: 'Shaft', date: '2026-12-12' });
  assert.ok(dxf.bytes.byteLength > 500 && dxf.layerCounts.VISIBLE > 0);
});
