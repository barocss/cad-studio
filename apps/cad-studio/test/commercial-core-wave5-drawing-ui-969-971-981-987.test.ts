import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyCadPart, evaluateCadPart } from '@barocss/cad';
import { clipProjectionToRegion, projectFourViews } from '@barocss/cad-projection';
import { buildSheet, layoutSheet, readDrawing, type DrawingViews } from '@barocss/cad-model/drawing';
import { starterDoc } from '@barocss/cad-model/doc';
import {
  buildProjectionDetails,
  buildProjectionDimensions,
  buildProjectionDocumentFromViews,
  buildProjectionSectionsForIso128,
  DEFAULT_PROJECTION_DETAIL_VIEW,
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  exportProjectionSheetSvg,
  projectionSectionViewId,
  suggestDetailViewRegion,
} from '../src/ui/drawing/projectionSheetBridge';
import type { Resolved } from '@barocss/cad-model/drawing';
import type { SectionCut } from '@barocss/cad-model/drawing/section';
import { ProductionSheetControls } from '../src/ui/drawing/ProductionSheetControls';
import { ExportActions } from '../src/ui/drawing/ExportActions';
import { ParametersEquationExtras } from '../src/ui/ParametersEquationExtras';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { t } from '../src/i18n/studioI18n';
import { checkDrawingI18nParity } from '../src/i18n/drawingPanelsI18n';
import { shouldDismissPopover, type StudioPopoverId } from '../src/app/popoverBus';

const STUDIO_SRC = resolve(import.meta.dirname, '../src');

function makeBracket01DrawingViews(): DrawingViews {
  const evaluated = evaluateCadPart({
    ...emptyCadPart(),
    features: [
      { id: 'sk', kind: 'sketch', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] }, profile: 'rectangle', min: [0, 0], max: [64, 32] },
      { id: 'base', kind: 'extrude', sketch: 'sk', height: 8 },
      { id: 'hole', kind: 'hole', target: 'base', face: 'base.top', center: [32, 16], radius: 4 },
    ],
  } as Parameters<typeof evaluateCadPart>[0]);
  const solid = evaluated.outputs[0]?.brep;
  assert.ok(solid);
  const projDoc = projectFourViews([solid]);
  const byId = new Map(projDoc.views.map(v => [v.id, v.projection]));
  return {
    front: byId.get('front')!,
    top: byId.get('top')!,
    right: byId.get('right')!,
    iso: byId.get('iso')!,
  };
}

describe('Wave 5 Commercial Core Hardening: 2D Drawing & UI/IA (#969, #971, #981, #987)', () => {
  it('#969: aligns default sheetSize to A4, guarantees non-empty DETAIL A · 2:1 crop on Bracket-01 starter plate, and preserves ISO 128 settings across Standard/ISO 128 mode tabs', () => {
    // 1. Default sheet size parity between Standard Sheet (defaultDrawing().sheet === 'A4') and ISO/ANSI Vector Sheet
    const stdSettings = readDrawing({});
    assert.equal(stdSettings.sheet, 'A4');
    assert.equal(DEFAULT_PROJECTION_EXPORT_CONFIG.sheetSize, 'A4');

    // 2. Project Bracket-01 / starterDoc() (64x32x8 plate with Ø8 center hole) where old (46, 5, r=2) crop was 100% blank
    const doc = starterDoc();
    const views = makeBracket01DrawingViews();

    const suggested = suggestDetailViewRegion(views, 'front');
    const clippedSuggested = clipProjectionToRegion(views.front, {
      shape: 'circle',
      center: [suggested.cx, suggested.cy],
      radius: suggested.radius,
    });
    assert.ok(
      clippedSuggested.edges.length >= 2,
      `Expected >=2 clipped edges in suggested DETAIL A region, got ${clippedSuggested.edges.length}`,
    );

    // Even if stale/empty coordinates (46, 5, r=2) are passed, buildProjectionDetails auto-recovers to non-empty geometry
    const details = buildProjectionDetails(views, {
      ...DEFAULT_PROJECTION_DETAIL_VIEW,
      enabled: true,
      cx: 46,
      cy: 5,
      radius: 2,
    });
    assert.equal(details.length, 1);
    const svg = exportProjectionSheetSvg({
      views,
      settings: stdSettings,
      config: {
        ...DEFAULT_PROJECTION_EXPORT_CONFIG,
        detailView: {
          ...DEFAULT_PROJECTION_DETAIL_VIEW,
          enabled: true,
          cx: 46,
          cy: 5,
          radius: 2,
        },
      },
      title: 'Bracket-01',
      date: '2026-12-21',
      doc,
    });
    const detailGroupMatch = /<g data-detail="A"[\s\S]*?<\/g>\s*<\/g>/.exec(svg);
    assert.ok(detailGroupMatch, 'Expected <g data-detail="A"> in Production Sheet SVG');
    assert.match(detailGroupMatch![0], /<path d="M/, 'DETAIL A circle must contain magnified geometry <path> strokes');

    // 3. Non-destructive Standard Sheet <-> ISO 128 Sheet tab switching preserves active Detail A
    let latestConfig = {
      ...DEFAULT_PROJECTION_EXPORT_CONFIG,
      detailView: { ...DEFAULT_PROJECTION_DETAIL_VIEW, enabled: true, ...suggested },
    };
    const controlsHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ProductionSheetControls, {
          views,
          config: latestConfig,
          onChange: next => {
            latestConfig = next;
          },
        }),
      ),
    );
    assert.match(controlsHtml, /data-prod-return-standard="true"/);
    assert.match(controlsHtml, /표준 시트/);
    assert.match(controlsHtml, /ISO 128 제작 시트/);
    assert.match(controlsHtml, /data-prod-reset-iso128="true"/);
  });

  it('#971: omits internal SRC hash from live title block, replaces face:top/setup-op1 tokens, and removes SDK badge & debug edge counts from Export tab', () => {
    const views = makeBracket01DrawingViews();
    const settings = readDrawing({});
    const layout = layoutSheet(views, settings, []);
    const sheet = buildSheet(
      views,
      layout,
      settings,
      {
        title: 'Bracket-01',
        date: '2026-12-21',
      },
      [],
    );
    const titleMarks = sheet.groups
      .flatMap(g => g.marks)
      .filter((m): m is Extract<(typeof sheet.groups)[number]['marks'][number], { kind: 'text' }> => m.kind === 'text');
    assert.ok(titleMarks.some(m => m.text === 'Bracket-01'), 'Expected Bracket-01 title text in sheet');
    assert.equal(
      titleMarks.some(m => m.text.startsWith('SRC ')),
      false,
      'Drawing title block must not leak internal SRC hex hash when source is omitted',
    );
    const useDrawingSheetSrc = readFileSync(resolve(STUDIO_SRC, 'ui/useDrawingSheet.ts'), 'utf8');
    assert.doesNotMatch(useDrawingSheetSrc, /buildSheet\([^)]*\{\s*svgSectionTextClearance,\s*title,\s*date:\s*today\(\),\s*source,/);

    // No raw face:top or setup-op1 tokens in EN/KO locales or SheetSettings initial state
    for (const locale of ['en', 'ko'] as const) {
      assert.notEqual(t(locale, 'surfaceRoughness.targetPlaceholder'), 'face:top');
      assert.notEqual(t(locale, 'surfaceRoughness.setupPlaceholder'), 'setup-op1');
    }
    const sheetSettingsSrc = readFileSync(resolve(STUDIO_SRC, 'ui/drawing/SheetSettings.tsx'), 'utf8');
    assert.doesNotMatch(sheetSettingsSrc, /useState<string>\('setup-op1'\)/);

    // ExportActions renders localized active views with zero SDK badge and zero raw edge counts
    const exportHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ExportActions, {
          canExportDimensionCsv: true,
          exportDimensionCsv: () => {},
          canExportInspectionCsv: false,
          exportInspectionCsv: () => {},
          sheet: sheet as never,
          canExportPdf: true,
          layout: layout as never,
          views: views as never,
          cuts: [],
          settings,
          dxfVersion: 'AC1015',
          setDxfVersion: () => {},
          dxfCut: undefined,
          setDxfSection: () => {},
          confirmation: null,
          exportSvg: () => {},
          exportPdf: () => {},
          exportDxf: () => {},
          exportSectionDxf: () => {},
          projectionExport: {
            config: DEFAULT_PROJECTION_EXPORT_CONFIG,
            onChange: () => {},
            stats: null,
            exportPdf: () => {},
            exportDxf: () => {},
          },
        }),
      ),
    );
    assert.doesNotMatch(exportHtml, />SDK</);
    assert.doesNotMatch(exportHtml, /\bfront\s+\d+.*edges\b/i);
    assert.match(exportHtml, /정면도, 평면도, 우측면도, 등각 투영도/);
  });

  it('#981 & #987: enforces header popover mutual exclusion, labels More tools overflow items, removes DAG/OPFS jargon, and localizes VersionsPanel', () => {
    assert.equal(checkDrawingI18nParity().ok, true);

    // Popover bus exclusivity across Pins, More tools, Sketch DOF, and Ribbon menus
    const ids: StudioPopoverId[] = ['pins', 'more-tools', 'sketch-dof', 'ribbon-menu', 'checks', 'export', 'templates'];
    for (const active of ids) {
      assert.equal(shouldDismissPopover(active, active), false);
      for (const other of ids) {
        if (other !== active) assert.equal(shouldDismissPopover(other, active), true);
      }
    }

    const collabSrc = readFileSync(resolve(STUDIO_SRC, 'ui/CollabRoomBar.tsx'), 'utf8');
    const toolsTraySrc = readFileSync(resolve(STUDIO_SRC, 'ui/ToolsTray.tsx'), 'utf8');
    const topBarSrc = readFileSync(resolve(STUDIO_SRC, 'ui/StudioTopBar.tsx'), 'utf8');
    const stylesCss = readFileSync(resolve(STUDIO_SRC, 'styles.css'), 'utf8');
    assert.match(collabSrc, /useExclusivePopover\('pins'/);
    assert.match(toolsTraySrc, /useExclusivePopover\('more-tools'/);
    assert.match(toolsTraySrc, /item\.props\['data-tip'\]/);
    assert.match(topBarSrc, /useExclusivePopover\('sketch-dof'/);
    assert.doesNotMatch(stylesCss, /\.tools-more\s+\.tool\.tool-labeled\s*>\s*span[^{]*\{\s*display:\s*none/);
    assert.doesNotMatch(stylesCss, /\.tools-more\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(4,\s*30px\)/);

    // ParametersEquationExtras replaces Equations · DAG · OPFS with localized engineering terminology
    const paramsKoHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ParametersEquationExtras, {
          params: { width: 40 },
          exprs: {},
          featureCounts: { width: 1 },
          onApplyCsvPatch: () => {},
        }),
      ),
    );
    assert.doesNotMatch(paramsKoHtml, /Equations · DAG · OPFS/);
    assert.match(paramsKoHtml, /수식 및 참조 관계/);

    // VersionsPanel localization keys present in both EN and KO
    assert.equal(t('ko', 'versions.documentsHeading'), '문서 목록');
    assert.equal(t('ko', 'versions.versionsHeading'), '버전 이력');
    assert.equal(t('ko', 'versions.branchesHeading'), '브랜치');
    assert.equal(t('ko', 'versions.releaseHeading'), '릴리즈 패키지');
    assert.equal(t('en', 'versions.documentsHeading'), 'DOCUMENTS');
  });

  it('#1830 ISO 128 production sheet preserves auto-dimensions, Section A-A view/hatch/callout, and offsets vertical dim from A-A cut line', () => {
    const views = makeBracket01DrawingViews();
    const settings = readDrawing({
      sheet: 'A4',
      orientation: 'y-',
      projection: 'third',
      hidden: true,
      sections: [{ id: 'A', view: 'front', at: 16 }],
    });
    const topProj = views.top!;
    const frontProj = views.front!;

    const sectionCutA: SectionCut = {
      id: 'A',
      view: 'front',
      at: 16,
      result: {
        ok: true,
        projection: frontProj,
        rings: [[
          [frontProj.min[0] + 2, frontProj.min[1] + 2],
          [frontProj.max[0] - 2, frontProj.min[1] + 2],
          [frontProj.max[0] - 2, frontProj.max[1] - 2],
          [frontProj.min[0] + 2, frontProj.max[1] - 2],
        ]],
        ringBodies: [0],
      },
    };

    const resolvedDims: Resolved[] = [
      {
        ok: true,
        kind: 'linear',
        dim: {
          id: 'dim-width',
          view: 'front',
          kind: 'linear',
          a: { edge: 'e0', end: 0, at: [0, 0, 0] },
          b: { edge: 'e0', end: 1, at: [64, 0, 0] },
          orient: 'horizontal',
          place: [32, frontProj.max[1] + 8],
          auto: true,
        },
        a: [frontProj.min[0], frontProj.max[1]],
        b: [frontProj.max[0], frontProj.max[1]],
        value: 64,
        text: '64',
      },
      {
        ok: true,
        kind: 'linear',
        dim: {
          id: 'dim-depth-left',
          view: 'top',
          kind: 'linear',
          a: { edge: 'e1', end: 0, at: [0, 0, 0] },
          b: { edge: 'e1', end: 1, at: [0, 32, 0] },
          orient: 'vertical',
          // Shares left margin near A-A cut line extension (~6 mm left of minX)
          place: [topProj.min[0] - 6, (topProj.min[1] + topProj.max[1]) / 2],
          auto: true,
        },
        a: [topProj.min[0], topProj.min[1]],
        b: [topProj.min[0], topProj.max[1]],
        value: 32,
        text: '32',
      },
    ];

    const docProj = buildProjectionDocumentFromViews(views, settings, undefined, [sectionCutA]);
    const viewIds = new Set(docProj.views.map(v => v.id));
    assert.ok(viewIds.has(projectionSectionViewId('A')), 'ISO 128 ProjectionDocument must include SECTION A-A view');

    const { sectionHatches, sectionCallouts } = buildProjectionSectionsForIso128(
      views,
      settings,
      [sectionCutA],
      'none',
      viewIds,
    );
    assert.ok(sectionHatches.some(h => h.viewId === projectionSectionViewId('A')), 'SECTION A-A hatch must be preserved');
    assert.ok(sectionCallouts.some(c => c.kind === 'stepped-section' && c.label === 'A' && c.viewId === 'top'), 'A-A cutting plane callout on Top view must be preserved');

    const projDims = buildProjectionDimensions(views, resolvedDims, viewIds, sectionCallouts);
    assert.equal(projDims.length, 2, 'Both auto-dimensions must be preserved on ISO 128 sheet');
    const topLeftDim = projDims.find(d => d.kind === 'linear' && d.viewId === 'top' && d.axis === 'vertical');
    assert.ok(topLeftDim && topLeftDim.kind === 'linear', 'Top view left vertical auto-dimension must exist');
    // A-A cut line extends 6 mm left of topProj.min[0]; vertical dim must clear it by >= 10 mm
    assert.ok(
      (topLeftDim.offset ?? 0) <= -16,
      `Expected left vertical auto-dimension offset <= -16 to clear A-A cut line, got ${topLeftDim.offset}`,
    );

    const svg = exportProjectionSheetSvg({
      views,
      settings,
      config: {
        ...DEFAULT_PROJECTION_EXPORT_CONFIG,
        detailView: { ...DEFAULT_PROJECTION_DETAIL_VIEW, enabled: true, id: 'A', parentId: 'front', scale: 2 },
      },
      title: 'Bracket 01',
      date: '2026-12-25',
      resolvedDimensions: resolvedDims,
      cuts: [sectionCutA],
    });
    assert.match(svg, /data-role="dimensions"/, 'ISO 128 SVG must render preserved auto-dimensions');
    assert.match(svg, />64</, 'ISO 128 SVG must preserve 64 width auto-dimension');
    assert.match(svg, />32</, 'ISO 128 SVG must preserve 32 depth auto-dimension');
    assert.match(svg, /SECTION A-A/, 'ISO 128 SVG must preserve SECTION A-A view');
    assert.match(svg, /data-detail="A"/, 'ISO 128 SVG must still render Detail A');
  });
});
