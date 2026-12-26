import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCadPart, evaluateCadPart } from '@barocss/cad';
import { projectFourViews } from '@barocss/cad-projection';
import type { DrawingSettings, DrawingViews, SheetSection } from '@barocss/cad-model/drawing';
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

  it('ISO 128 Detail A preserves Section A–A & localized default material/revision/separators, localizes CBORE callouts, avoids caption-dimension overlap, and isolates Undo steps', async () => {
    const { rectanglePart } = await import('@barocss/cad-model/doc');
    const { evaluateDoc } = await import('@barocss/cad-model/engine');
    const {
      buildSheet,
      defaultDrawing,
      layoutSheet,
      sectionExtents,
    } = await import('@barocss/cad-model/drawing');
    const {
      DEFAULT_PROJECTION_DETAIL_VIEW,
      exportProjectionSheetSvg,
      resolveDrawingEffectiveMaterialLabel,
    } = await import('../src/ui/drawing/projectionSheetBridge');
    const {
      applyDrawingSheetPresentation,
      localizeProductionSheetSvg,
    } = await import('../src/ui/drawing/sectionPresentation');
    const { isDrawingOnlyHistoryStep } = await import('../src/drawing/drawingUndoIsolation');
    const { t: studioT } = await import('../src/i18n/studioI18n');

    const boxDoc = rectanglePart(40, 30, 20);
    const boxEval = evaluateDoc(boxDoc, 1);
    assert.equal(boxEval.ok, true);
    if (!boxEval.ok) return;

    // 1. Default session material resolves to Korean '알루미늄 6061' even without per-body override
    const koMat = resolveDrawingEffectiveMaterialLabel(boxDoc, boxEval.bodies, 'ko', 'al6061');
    assert.equal(koMat, '알루미늄 6061');

    // 2. ISO 128 Detail A + Section A–A preserves section view, active title, MAT: 알루미늄 6061, REV: -, no ||, and KO CBORE callouts
    const views = makeTestDrawingViews();
    const secSpec = { id: 'A', view: 'front' as const, at: 15 };
    const cuts: SheetSection[] = [
      {
        ...secSpec,
        projection: views.front,
        rings: [[[0, 0], [40, 0], [40, 20], [0, 20]]],
      },
    ];
    assert.equal(cuts.length, 1);

    const settingsWithSec = {
      ...defaultDrawing(),
      sections: [secSpec],
    };
    const layout = layoutSheet(views, settingsWithSec, sectionExtents(settingsWithSec, cuts));
    const builtSheet = buildSheet(
      views,
      layout,
      settingsWithSec,
      { title: 'Part Studio 56', date: '2026-12-26', doc: boxDoc },
      cuts,
    );
    const rawIsoSvg = exportProjectionSheetSvg({
      views,
      settings: settingsWithSec,
      config: {
        ...DEFAULT_PROJECTION_EXPORT_CONFIG,
        sheetSize: 'A4',
        detailView: { ...DEFAULT_PROJECTION_DETAIL_VIEW, enabled: true, id: 'A', scale: 2 },
      },
      title: 'Part Studio 56',
      date: '2026-12-26',
      resolvedScale: layout.scale,
      scaleLabel: '1:1',
      massGrams: 62.4,
      material: koMat,
      sheetLabel: '1 of 1',
      doc: boxDoc,
      bodies: boxEval.bodies,
      resolvedDimensions: builtSheet.dimensions,
      cuts,
    });
    const tKo = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) =>
      studioT('ko', key, vars)) as never;
    const localizedIsoSvg = localizeProductionSheetSvg(
      rawIsoSvg.replace('</svg>', '<text x="10" y="10">Ø6 THRU  CBORE Ø11 × 6 DEEP</text></svg>'),
      tKo,
    );
    assert.ok(localizedIsoSvg.includes('Part Studio 56'), 'Active document title must appear instead of hardcoded Bracket-01');
    assert.ok(!localizedIsoSvg.includes('Bracket-01'));
    assert.ok(localizedIsoSvg.includes('단면도 A-A') || localizedIsoSvg.includes('단면도 A–A'), 'Section A–A caption must remain on ISO 128 sheet with Detail A enabled');
    assert.ok(localizedIsoSvg.includes('상세도 A'), 'Detail A caption must be localized in KO');
    assert.ok(localizedIsoSvg.includes('재질: 알루미늄 6061'), `Expected localized material in title block, got: ${localizedIsoSvg}`);
    assert.ok(localizedIsoSvg.includes('개정: -'), 'Unset revision must stay "-" rather than jumping to "A"');
    assert.ok(!/\|\s*\|/.test(localizedIsoSvg), 'Empty author field must not render double pipe "||" separators');
    assert.ok(localizedIsoSvg.includes('Ø6 관통  카운터보어 Ø11 × 깊이 6'), 'Counterbore callout must localize in KO');

    // 3. View caption vs dimension text collision avoidance shifts '평면도' clear of '40'
    const syntheticSheet = {
      size: [297, 210] as [number, number],
      dimensions: [],
      groups: [
        {
          role: 'view' as const,
          view: 'top' as const,
          marks: [{ kind: 'polyline' as const, pen: 'visible' as const, points: [[40, 30], [80, 30], [80, 60], [40, 60], [40, 30]] as [number, number][] }],
        },
        {
          role: 'dimension' as const,
          view: 'front' as const,
          id: 'd1',
          marks: [{ kind: 'text' as const, at: [60, 66] as [number, number], text: '40', size: 3.5, anchor: 'middle' as const }],
        },
        {
          role: 'label' as const,
          view: 'top' as const,
          marks: [{ kind: 'text' as const, at: [60, 66] as [number, number], text: 'TOP', size: 3.5, anchor: 'middle' as const }],
        },
      ],
    };
    const presented = applyDrawingSheetPresentation(syntheticSheet, { t: tKo })!;
    const topLabelMark = presented.groups.find(g => g.role === 'label')?.marks[0];
    assert.ok(topLabelMark && topLabelMark.kind === 'text');
    assert.equal(topLabelMark.text, '평면도');
    assert.notDeepEqual(topLabelMark.at, [60, 66], 'Colliding 평면도 caption must shift clear of 40 dimension');

    // 4. Separate single-step Undo entries for Section A–A and Auto-Dimension
    const docInitial = { ...boxDoc };
    const docAfterSec = { ...boxDoc, drawing: settingsWithSec };
    const docAfterAutoDim = {
      ...boxDoc,
      drawing: {
        ...settingsWithSec,
        dimensions: [{ id: 'ad1', kind: 'linear' as const, view: 'front' as const, orient: 'horizontal' as const, a: { edge: 'e0', at: 'start' as const, near: [0, 0, 0] as [number, number, number] }, b: { edge: 'e0', at: 'end' as const, near: [40, 0, 0] as [number, number, number] }, place: [20, -8] as [number, number] }],
      },
    };
    assert.equal(isDrawingOnlyHistoryStep(docInitial, docAfterSec), true);
    assert.equal(isDrawingOnlyHistoryStep(docAfterSec, docAfterAutoDim), true);
  });
});
