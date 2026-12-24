import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCadPart, evaluateCadPart } from '@barocss/cad';
import { projectFourViews } from '@barocss/cad-projection';
import type { DrawingSettings, DrawingViews } from '@barocss/cad-model/drawing';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  buildProjectionDocumentFromViews,
  buildProjectionTitleBlock,
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  exportProjectionLayeredDxf,
  exportProjectionVectorPdf,
  formatMassGrams,
  formatProjectionDxfSummary,
  formatProjectionPdfSummary,
  PROJECTION_SHEET_SIZE_OPTIONS,
  totalDrawingMassGrams,
} from '../src/ui/drawing/projectionSheetBridge';
import { INLINE_TITLE_FIELD_KEYS } from '../src/ui/drawing/DrawingMetadata';

function makeTestDrawingViews(): DrawingViews {
  const evaluated = evaluateCadPart({
    ...emptyCadPart(),
    features: [
      { id: 'sk', kind: 'sketch', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] }, profile: 'rectangle', min: [0, 0], max: [64, 32] },
      { id: 'base', kind: 'extrude', sketch: 'sk', height: 8 },
    ],
  } as Parameters<typeof evaluateCadPart>[0]);
  const solid = evaluated.outputs[0]?.brep;
  assert.ok(solid, 'expected evaluated solid for drawing projection test');
  const doc = projectFourViews([solid]);
  const byId = new Map(doc.views.map(v => [v.id, v.projection]));
  return {
    front: byId.get('front')!,
    top: byId.get('top')!,
    right: byId.get('right')!,
    iso: byId.get('iso')!,
  };
}

function makeTestSettings(patch: Partial<DrawingSettings> = {}): DrawingSettings {
  return {
    sheet: 'A3',
    projection: 'third',
    hidden: true,
    revision: 'B',
    titleBlock: {
      template: 'extended',
      number: 'BRK-1042',
      material: 'Al 6061-T6',
      drawnBy: 'M. Kim',
      organization: 'BaroCSS Robotics',
    },
    ...patch,
  };
}

describe('Drawing Workspace <-> @barocss/cad-projection/{pdf,dxf} SDK Absorption', () => {
  it('promotes organization into inline title-block fields and formats body mass cleanly', () => {
    assert.deepEqual(INLINE_TITLE_FIELD_KEYS, ['number', 'material', 'drawnBy', 'organization']);
    assert.equal(PROJECTION_SHEET_SIZE_OPTIONS.length, 8);
    assert.equal(totalDrawingMassGrams([{ mass: 20.14 } as BodyResult, { mass: 23.06 } as BodyResult]), 43.2);
    assert.equal(totalDrawingMassGrams([]), undefined);
    assert.equal(formatMassGrams(43.2), '43.2 g');
    assert.equal(formatMassGrams(1250), '1.25 kg');
  });

  it('builds a zero-copy ProjectionDocument and rich DrawingTitleBlock from Studio DrawingViews', () => {
    const views = makeTestDrawingViews();
    const settings = makeTestSettings();
    const projection = buildProjectionDocumentFromViews(views, settings);
    assert.deepEqual(projection.views.map(v => v.id), ['front', 'top', 'right', 'iso']);

    const titleBlock = buildProjectionTitleBlock(settings, {
      title: 'Bracket-01',
      date: '2026-12-11',
      scaleLabel: '1:1',
      massGrams: 43.2,
      sheetLabel: '1 / 1',
    });
    assert.equal(titleBlock.title, 'Bracket-01');
    assert.equal(titleBlock.partNumber, 'BRK-1042');
    assert.equal(titleBlock.material, 'Al 6061-T6');
    assert.equal(titleBlock.author, 'M. Kim');
    assert.equal(titleBlock.organization, 'BaroCSS Robotics');
    assert.equal(titleBlock.mass, '43.2 g');
    assert.equal(titleBlock.massGrams, 43.2);
    assert.equal(titleBlock.revision, 'B');
    assert.equal(titleBlock.projectionAngle, 'third-angle');
  });

  it('exports deterministic ISO/ANSI Vector PDF 1.4 sheets with title block metadata and path telemetry', () => {
    const views = makeTestDrawingViews();
    const settings = makeTestSettings();
    const result = exportProjectionVectorPdf({
      views,
      settings,
      config: { ...DEFAULT_PROJECTION_EXPORT_CONFIG, sheetSize: 'ANSI-B' },
      title: 'Bracket-01',
      date: '2026-12-11',
      scaleLabel: '1:1',
      massGrams: 43.2,
      sheetLabel: '1 / 1',
    });

    assert.ok(result.bytes.byteLength > 500, 'PDF bytes must be non-trivial');
    assert.ok(result.text.startsWith('%PDF-1.4'), 'PDF must start with %PDF-1.4 header');
    assert.ok(result.text.includes('BRK-1042'), 'PDF must embed partNumber in title block');
    assert.ok(result.text.includes('BaroCSS Robotics'), 'PDF must embed organization in title block');
    assert.ok(result.text.includes('Al 6061-T6'), 'PDF must embed material in title block');
    assert.ok(result.text.includes('43.2 g'), 'PDF must embed mass in title block');
    assert.ok(result.stats.visiblePaths > 0);
    assert.equal(result.viewCount, 4);

    const summary = formatProjectionPdfSummary(result, 'ANSI-B');
    assert.match(summary, /PDF 1\.4 · ANSI-B/);
    assert.match(summary, /vis \/ \d+ hid/);
  });

  it('exports deterministic layered 2D DXF in both ISO/ANSI sheet mode and 1:1 CNC model space mode', () => {
    const views = makeTestDrawingViews();
    const settings = makeTestSettings();

    const sheetDxf = exportProjectionLayeredDxf({
      views,
      settings,
      config: { ...DEFAULT_PROJECTION_EXPORT_CONFIG, sheetSize: 'A3', dxfMode: 'sheet', dxfUnits: 'mm' },
      version: 'AC1015',
      title: 'Bracket-01',
      date: '2026-12-11',
      massGrams: 43.2,
    });
    assert.ok(sheetDxf.bytes.byteLength > 500);
    assert.equal(sheetDxf.version, 'AC1015');
    assert.ok(sheetDxf.layerCounts.VISIBLE > 0);
    assert.ok(sheetDxf.layerCounts.BORDER > 0, 'sheet mode must emit ISO/ANSI border geometry');
    assert.match(formatProjectionDxfSummary(sheetDxf, 'sheet', 'mm'), /DXF AC1015 \(sheet, mm\)/);

    const modelDxf = exportProjectionLayeredDxf({
      views,
      settings,
      config: { ...DEFAULT_PROJECTION_EXPORT_CONFIG, dxfMode: 'model', dxfUnits: 'in' },
      version: 'AC1009',
      title: 'Bracket-01',
      date: '2026-12-11',
      massGrams: 43.2,
    });
    assert.ok(modelDxf.bytes.byteLength > 200);
    assert.equal(modelDxf.version, 'AC1009');
    assert.ok(modelDxf.layerCounts.VISIBLE > 0);
    assert.equal(modelDxf.layerCounts.BORDER, 0, '1:1 CNC model mode must omit border/title block');
    assert.match(formatProjectionDxfSummary(modelDxf, 'model', 'in'), /DXF R12 \(1:1 model, in\)/);
  });

  it('#1455/#1456 sheetsPdfWithUnicodeOutlines renders Korean outline text with zero unresolved characters and localized export notes', async () => {
    const { sheetsPdfWithUnicodeOutlines } = await import('../src/ui/drawing/unicodeOutlinePdf');
    const { collectDrawingExportNotes } = await import('../src/ui/drawing/exportNotes');
    const koreanSheet = {
      size: [297, 210] as [number, number],
      groups: [
        {
          id: 'note-1',
          marks: [
            { kind: 'line' as const, pen: 'visible' as const, a: [20, 20] as [number, number], b: [100, 20] as [number, number] },
            { kind: 'text' as const, text: '한글 공차 주석 ±0.05', at: [40, 50] as [number, number], size: 4, anchor: 'start' as const },
          ],
        },
      ],
      dimensions: [],
    };
    const pdfRes = sheetsPdfWithUnicodeOutlines([koreanSheet as never], '복합솔리드_한글_01');
    const header = new TextDecoder('latin1').decode(pdfRes.bytes.slice(0, 8));
    assert.equal(header, '%PDF-1.4');
    assert.equal(pdfRes.unresolvedChars.length, 0, 'Korean Hangul characters must not remain unresolved');
    assert.ok(pdfRes.rasterizedTextCount + pdfRes.vectorHangulCount >= 1, 'Korean text mark must be rendered');

    const koNotes = collectDrawingExportNotes(koreanSheet as never, 'ko');
    const csvNote = koNotes.allNotes.find(n => n.id === 'dimension-csv');
    assert.ok(csvNote, 'Expected dimension-csv export note');
    assert.equal(csvNote.label, '치수 CSV');
    assert.match(csvNote.detail, /기준 파트 시트/);
  });

  it('#1464: totalDrawingMassGrams & resolveDrawingEffectiveMaterialLabel sync with assigned material and custom density', async () => {
    const { totalDrawingMassGrams, resolveDrawingEffectiveMaterialLabel } = await import('../src/ui/drawing/projectionSheetBridge');
    const { emptyDoc } = await import('@barocss/cad-model/doc');
    const mockBody = {
      key: 'b0',
      volume: 15360,
      mass: 41.5, // stale default Aluminum 2.7 g/cm³
      mesh: { positions: new Float32Array(), normals: new Float32Array(), indices: new Uint32Array(), faces: [], edges: [], bounds: { min: [0, 0, 0], max: [10, 10, 10] } },
    } as unknown as Parameters<typeof totalDrawingMassGrams>[0][number];

    const steelDoc = { ...emptyDoc(), bodies: { b0: { material: 'steel' } } };
    assert.equal(totalDrawingMassGrams([mockBody], steelDoc), 120.6);
    assert.equal(resolveDrawingEffectiveMaterialLabel(steelDoc, [mockBody], 'ko'), '연강 (Steel)');

    const absDoc = { ...emptyDoc(), bodies: { b0: { material: 'abs' } } };
    assert.equal(totalDrawingMassGrams([mockBody], absDoc), 16.0);
    assert.equal(resolveDrawingEffectiveMaterialLabel(absDoc, [mockBody], 'ko'), 'ABS 수지');

    const customDoc = { ...emptyDoc(), bodies: { b0: { material: 'al6061', customDensityGCm3: 4.5 } as Record<string, unknown> } };
    assert.equal(totalDrawingMassGrams([mockBody], customDoc), 69.1);
    assert.match(resolveDrawingEffectiveMaterialLabel(customDoc, [mockBody], 'ko') ?? '', /4\.5 g\/cm³/);
  });
});
