import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { starterDoc } from '@barocss/cad-model/doc';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext.tsx';
import { ManufactureSustainabilityLcaSection } from '../src/ui/ManufactureSustainabilityLcaSection.tsx';
import {
  LCA_MATERIAL_OPTIONS,
  LCA_PROCESS_OPTIONS,
  LCA_REGION_OPTIONS,
  evaluateStudioSustainabilityLca,
  formatLcaPctDelta,
} from '../src/ui/manufactureLcaPanelModel';

test('Manufacture Sustainability LCA computes ISO 14040 Carbon/Energy/Acidification & Eco-Design Pareto frontier on starter Bracket-01', () => {
  assert.ok(LCA_MATERIAL_OPTIONS.some((m) => m.value === 'aluminum-6061-recycled'));
  assert.ok(LCA_REGION_OPTIONS.some((r) => r.value === 'nordic-hydro'));
  assert.ok(LCA_PROCESS_OPTIONS.some((p) => p.value === 'cnc-milling'));

  const doc = starterDoc();
  const primary = evaluateStudioSustainabilityLca(doc, {
    material: 'aluminum-6061',
    process: 'cnc-milling',
    region: 'north-america',
    quantity: 50,
  });
  assert.ok(primary !== null, 'starter Bracket-01 should evaluate live ISO 14040 LCA');
  assert.ok(primary.lca.partMassKg > 0.04 && primary.lca.partMassKg < 0.05);
  assert.ok(primary.lca.perUnit.carbonFootprintKgCO2e > 0);
  assert.ok(primary.lca.perUnit.totalEnergyMJ > 0);
  assert.equal(primary.phases.length, 4);
  assert.ok(primary.ecoComparison.alternatives.length >= 3);
  assert.ok(primary.ecoComparison.paretoFrontierIds.length >= 1);

  // Recycled Al 6061 on Nordic Hydro grid must have strictly lower carbon footprint than primary Al on North America grid
  const recycled = evaluateStudioSustainabilityLca(doc, {
    material: 'aluminum-6061-recycled',
    process: 'cnc-milling',
    region: 'nordic-hydro',
    quantity: 50,
  });
  assert.ok(recycled !== null);
  assert.ok(
    recycled.lca.perUnit.carbonFootprintKgCO2e < primary.lca.perUnit.carbonFootprintKgCO2e,
    'recycled Al + Nordic hydro should reduce per-part CO2e',
  );

  assert.equal(formatLcaPctDelta(-42.34), '-42.3%');
  assert.equal(formatLcaPctDelta(8.5), '+8.5%');
});

test('#1974 LCA recomputes baseline unit cost when material differs from Cost tab, styles recycling credits, and localizes KO labels', () => {
  const doc = starterDoc();
  const renderSection = (props: Parameters<typeof ManufactureSustainabilityLcaSection>[0]) =>
    renderToStaticMarkup(
      createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(ManufactureSustainabilityLcaSection, props)),
    );

  // When material matches costMaterial, canonical unit cost ($7.69) is preserved.
  const matchedHtml = renderSection({
    doc,
    material: 'aluminum-6061',
    costMaterial: 'aluminum-6061',
    quantity: 50,
    canonicalUnitCostByProcess: { 'cnc-milling': 7.69 },
  });
  assert.match(matchedHtml, /data-lca-canonical-cost="true"[^>]*>\$7\.69/);
  assert.match(matchedHtml, /알루미늄 6061-T6 \(신재\)/);
  assert.match(matchedHtml, /data-lca-credit="true"/);
  assert.match(matchedHtml, /ml-auto bg-emerald-500/);
  assert.match(matchedHtml, /상쇄/);

  // When user switches LCA feedstock to Mild Steel 1018 (different from Cost tab's aluminum-6061),
  // baseline card MUST recompute instead of staying stuck at $7.69!
  const steelReport = evaluateStudioSustainabilityLca(doc, {
    material: 'steel-1018',
    process: 'cnc-milling',
    region: 'north-america',
    quantity: 50,
  });
  assert.ok(steelReport);
  const steelAlt = steelReport.ecoComparison.alternatives.find(a => a.id === 'baseline');
  assert.ok(steelAlt);
  const steelHtml = renderSection({
    doc,
    material: 'steel-1018',
    costMaterial: 'aluminum-6061',
    quantity: 50,
    canonicalUnitCostByProcess: { 'cnc-milling': 7.69 },
  });
  assert.doesNotMatch(steelHtml, /data-lca-canonical-cost="true"/);
  assert.doesNotMatch(steelHtml, /data-lca-baseline-cost="true"[^>]*>\$7\.69/);
  assert.ok(
    steelHtml.includes(`$${steelAlt.result.cost.unitCostUSD.toFixed(2)}`),
    `expected recomputed steel cost $${steelAlt.result.cost.unitCostUSD.toFixed(2)} in HTML`,
  );
  assert.match(steelHtml, /연강 1018/);
  assert.match(steelHtml, /현재 선택/);
  assert.match(steelHtml, /재활용 Al 6061 · 수력 제련/);
  assert.match(steelHtml, /바이오 PA11 · SLS 적층/);
  assert.match(steelHtml, /CO₂e/);

  // Parent ManufactureCostDfmPanel lifts lcaMaterial/lcaProcess/lcaRegion so switching Cost <-> LCA preserves selection.
  const panelSrc = readFileSync(resolve('src/ui/ManufactureCostDfmPanel.tsx'), 'utf8');
  assert.match(panelSrc, /const \[lcaMaterial, setLcaMaterial\] = useState<LcaMaterialId>\(material\)/);
  assert.match(panelSrc, /costMaterial=\{material\}/);
});
