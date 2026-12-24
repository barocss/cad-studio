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
import { DfmUnifiedSection } from '../src/ui/DfmUnifiedSection';
import { evaluateStudioUnifiedDfm } from '../src/ui/dfmUnifiedPanelModel';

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
