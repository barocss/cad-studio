import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  DFM_COST_SOURCES,
  evaluateDfmCostPanel,
} from '@barocss/studio-plugin-labs-cae-showcase/ui/dfmCostPanelModel';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { t as studioT } from '../src/i18n/studioI18n';
import { DfmUnifiedSection } from '../src/ui/DfmUnifiedSection';
import { ManufactureCostDfmPanel } from '../src/ui/ManufactureCostDfmPanel';
import { CamToolpath25dSection } from '../src/ui/CamToolpath25dSection';
import { evaluateStudioUnifiedDfm } from '../src/ui/dfmUnifiedPanelModel';
import { humanizeCamStatusMessage } from '../src/viewport/CamPanel';
import { localizePrintBedFitMessage, localizePrintScopeSummary } from '../src/viewport/PrintPanel';

test('Multi-Process DFM Should-Cost Estimator (#3192): compares CNC/Sheet/IM/AM & plots batch crossover curves', () => {
  const doc = emptyDoc();

  // 1. Aluminum CNC bracket at qty 50
  const al = evaluateDfmCostPanel(doc, {
    sourceId: 'cnc-bracket-preset',
    material: 'aluminum-6061',
    quantity: 50,
    setupCount: 2,
  });
  assert.equal(al.valid, true);
  assert.ok((al.comparison?.estimates.length ?? 0) >= 3);
  assert.ok(al.curveSeries.length >= 3);
  assert.ok((al.comparison?.estimates[0].unitCostUSD ?? 0) > 0);

  // 2. ABS handheld housing at qty 10,000 favors injection molding
  const absHigh = evaluateDfmCostPanel(doc, {
    sourceId: 'enclosure-housing-preset',
    material: 'abs',
    quantity: 10_000,
    setupCount: 1,
  });
  assert.equal(absHigh.valid, true);
  assert.equal(absHigh.comparison?.recommendedProcess, 'injection-molding');
  assert.ok((absHigh.comparison?.crossovers.length ?? 0) >= 1);
  assert.equal(DFM_COST_SOURCES.length, 4);
});

test('#1426 DfmUnifiedSection summary unit price matches requested quantity (50) instead of qty 100 tier', () => {
  const part = rectanglePart(60, 40, 20);
  const ev = evaluateDoc(part, 0);
  assert.ok(ev.ok);

  const report = evaluateStudioUnifiedDfm(part, { process: 'cnc-3axis', material: 'aluminum-6061', quantity: 50 });
  assert.ok(report, 'DFM report must evaluate');
  const tier100 = report.quote.tiers.find(t => t.quantity === 100);
  assert.ok(tier100);
  assert.notEqual(
    report.quote.unitPriceUsd.toFixed(2),
    tier100.unitPriceUsd.toFixed(2),
    'qty 50 unit price must differ from qty 100 tier unit price',
  );

  const html = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(DfmUnifiedSection, {
        doc: part,
        bodies: ev.bodies,
        material: 'aluminum-6061',
        quantity: 50,
      }),
    ),
  );
  assert.match(
    html,
    new RegExp(`\\$${report.quote.unitPriceUsd.toFixed(2).replace('.', '\\.')}/개 · 수량 50`),
    'Summary banner must show the exact qty 50 unit price, not the qty 100 tier price',
  );
});

test('Manufacturing Cost/DFM excludes failed Sheet Metal on 40×30×20 block, flags FDM+Aluminum mismatch, gates CAM Beta G-code when 0 machinable features exist, and localizes 3D Print messages', () => {
  const block = rectanglePart(40, 30, 20);
  const ev = evaluateDoc(block, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // 1. Sheet Metal fails on 20 mm solid block; FDM + Aluminum 6061 flags material-process mismatch
  const sheetReport = evaluateStudioUnifiedDfm(block, {
    process: 'sheet-metal',
    material: 'aluminum-6061',
    quantity: 50,
  });
  assert.ok(sheetReport);
  assert.equal(sheetReport.pass, false);
  assert.ok(sheetReport.findings.some(f => f.code === 'SHEET_EXCEEDS_MAX_GAUGE'));

  const fdmMetalReport = evaluateStudioUnifiedDfm(block, {
    process: 'fdm-3dp',
    material: 'aluminum-6061',
    quantity: 50,
  });
  assert.ok(fdmMetalReport);
  assert.equal(fdmMetalReport.pass, false);
  assert.ok(
    fdmMetalReport.findings.some(f => (f.code as string) === 'ADDITIVE_METAL_MATERIAL_MISMATCH'),
    'Polymer FDM with Aluminum 6061 must emit ADDITIVE_METAL_MATERIAL_MISMATCH',
  );

  const costHtmlKo = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(ManufactureCostDfmPanel, {
        doc: block,
        bodies: ev.bodies,
        quote: { material: 'aluminum-6061', quantity: 50, toleranceTier: 'precision' },
      }),
    ),
  );
  // Best process KPI must NOT crown Sheet Metal ('판금 가공') on a 20 mm thick block
  const bestIdx = costHtmlKo.indexOf('data-mfg-cost-best="true"');
  const compIdx = costHtmlKo.indexOf('data-canonical-cnc-cost="true"');
  const bestSection = costHtmlKo.slice(bestIdx, compIdx > bestIdx ? compIdx : bestIdx + 2600);
  assert.doesNotMatch(bestSection, /판금 가공/, 'Failed Sheet Metal must not be recommended as Optimal on a 40×30×20 solid block');
  assert.match(bestSection, /CNC 밀링/);

  // Korean DFM finding localization on Sheet Metal
  const sheetDfmHtmlKo = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(DfmUnifiedSection, {
        doc: block,
        bodies: ev.bodies,
        material: 'aluminum-6061',
        quantity: 50,
        process: 'sheet-metal',
      }),
    ),
  );
  assert.ok(sheetDfmHtmlKo.includes('부품 두께가 표준 판금 게이지 범위를 초과합니다'));
  assert.ok(!sheetDfmHtmlKo.includes('Part thickness exceeds standard sheet-metal limit'));

  // 2. CAM Beta hides hardcoded 60×40×8 / 80×48×10 demo operations on real user solids & blocks G-code export when 0 machinable features exist
  const tKo = ((k: Parameters<typeof studioT>[1], v?: Record<string, string | number>) => studioT('ko', k, v)) as never;
  assert.equal(
    humanizeCamStatusMessage('No machinable CNC features found for this part.', tKo),
    studioT('ko', 'cam.error.noMachinableFeatures'),
  );
  const camHtmlKo = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(CamToolpath25dSection, {
        doc: block,
        externalBlockReasons: [studioT('ko', 'cam.error.noMachinableFeaturesGate')],
      }),
    ),
  );
  assert.ok(!camHtmlKo.includes('60×40×8'), 'Hardcoded 60×40×8 mold cavity demo preset must not appear on real solid part');
  assert.ok(!camHtmlKo.includes('80×48×10'), 'Hardcoded 80×48×10 outer plate demo preset must not appear on real solid part');
  assert.ok(camHtmlKo.includes('data-gcode-gate-external-block="true"'));
  assert.ok(!camHtmlKo.includes('data-gcode-inline-viewer="true"'), 'Inline G-code viewer must hide when external block is active');

  // 3. 3D Print scope & bed-fit localization
  assert.equal(
    localizePrintScopeSummary('Checked: 1 visible made body (Box) · Mode: Per body', tKo),
    '검사 대상: 표시된 제작 바디 1개 (Box) · 모드: 바디별',
  );
  assert.equal(
    localizePrintBedFitMessage('Box (40 × 30 × 20 mm) fits Generic FDM (220 × 220 × 250 mm)', tKo),
    'Box (40 × 30 × 20 mm) 형상이 Generic FDM (220 × 220 × 250 mm) 출력 베드에 적합합니다',
  );
});
