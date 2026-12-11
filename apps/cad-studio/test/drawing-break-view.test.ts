import assert from 'node:assert/strict';
import test from 'node:test';
import { brepFromPrismatic, prismaticFromProfile } from '@barocss/cad';
import type { DrawingSettings, DrawingViews } from '@barocss/cad-model/drawing';
import { projectFourViews } from '@barocss/cad-projection';
import { isBreakLineEdge } from '@barocss/cad-projection/break-view';
import {
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  buildProjectionDocumentFromViews,
  exportProjectionLayeredDxf,
  exportProjectionVectorPdf,
  renderProjectionBreakViewSvg,
  suggestBreakViewRange,
  validateBreakViewConfig,
} from '../src/ui/drawing/projectionSheetBridge';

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
