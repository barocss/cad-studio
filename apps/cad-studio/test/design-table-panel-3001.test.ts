import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, starterDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import {
  captureCurrentSuppressedFeatures,
  createBlankConfigurationRow,
  DESIGN_TABLE_MATERIAL_PRESETS,
  exportRowsToCsv,
  extractSuppressibleFeatures,
  formatBboxMM,
  formatSignedDelta,
  generateQuickFamilyRows,
  importRowsFromCsv,
  materializeDesignRow,
  readUnifiedConfigurationRows,
  resolveDesignRowEffectiveParameters,
  runDesignTableEvaluation,
  safeDiffConfigurations,
  seedDesignTableRows,
  setRowParameterValue,
  syncRowsToDocDesignTable,
  toggleRowFeatureSuppression,
} from '../src/ui/designTablePanelModel';

test('DesignTablePanel model seeds Baseline + generates feature-suppression family on starter Bracket-01', () => {
  const doc = starterDoc();
  const suppressible = extractSuppressibleFeatures(doc);
  assert.ok(suppressible.length >= 1, 'starter Bracket-01 should expose at least one suppressible feature');
  assert.ok(
    suppressible.every((f) => !/#\d+/.test(f.label)),
    'feature labels must never expose raw #<digits> references',
  );

  const initialRows = seedDesignTableRows(doc);
  assert.equal(initialRows.length, 1);
  assert.equal(initialRows[0].name, 'Baseline');

  const extra = generateQuickFamilyRows(doc, initialRows);
  assert.ok(extra.length >= 1, 'should generate at least one suppression variant');
  const allRows = [...initialRows, ...extra];

  const { report, audit } = runDesignTableEvaluation(doc, allRows);
  assert.equal(report.totalCount, allRows.length);
  assert.equal(report.passedCount, allRows.length);
  assert.equal(report.allValid, true);
  assert.equal(audit.passed, true);
  assert.ok(report.minMassG !== null && report.maxMassG !== null);
  assert.ok(report.maxMassG > report.minMassG, 'suppressing hole/fillet should change part mass');

  // Envelope cap tighter than maxMassG triggers a violation
  const tightAudit = runDesignTableEvaluation(doc, allRows, report.minMassG + 0.01).audit;
  assert.equal(tightAudit.passed, false);
  assert.ok(tightAudit.violations.some((v) => v.ruleId === 'MAX_MASS'));

  // 2-variant comparison produces exact delta mass & volume
  const diff = safeDiffConfigurations(report, allRows[0].name, allRows[1].name);
  assert.ok(diff !== null);
  assert.ok(diff.deltaMassG !== null && Math.abs(diff.deltaMassG) > 0.05);
  assert.ok(diff.suppressionDiffs.length >= 1);

  // Applying the second variant produces a valid modified StudioDoc with suppressed feature
  const applied = materializeDesignRow(doc, allRows[1]);
  assert.ok(applied.nodes.some((n) => n.suppressed === true));

  // Re-applying Baseline explicitly unsuppresses features back to active state (#3013)
  const restored = materializeDesignRow(applied, allRows[0]);
  assert.equal(restored.nodes.some((n) => n.suppressed === true), false);
});

test('DesignTablePanel model supports parametric family scaling, manual edits, and lossless CSV round-trip', () => {
  const base = starterDoc();
  const paramDoc: StudioDoc = {
    ...base,
    parameters: { W: 60, H: 12 },
    configurations: {
      Standard: { W: 60, H: 12 },
    },
  };

  const seeded = seedDesignTableRows(paramDoc);
  assert.equal(seeded.length, 1);
  assert.equal(seeded[0].name, 'Standard');

  const family = generateQuickFamilyRows(paramDoc, seeded);
  assert.equal(family.length, 2);
  assert.equal(family[0].name, 'Compact');
  assert.equal(family[0].parameters.W, 51);
  assert.equal(family[1].name, 'Heavy');
  assert.equal(family[1].parameters.W, 69);

  const blank = createBlankConfigurationRow(paramDoc, [...seeded, ...family], 'Custom');
  const edited = setRowParameterValue(blank, 'W', 80);
  const feat = extractSuppressibleFeatures(paramDoc)[0];
  const toggled = feat ? toggleRowFeatureSuppression(edited, feat.key, feat.defaultSuppressed) : edited;

  const rows = [...seeded, ...family, toggled];
  const { report } = runDesignTableEvaluation(paramDoc, rows);
  const csv = exportRowsToCsv(rows, report);
  assert.ok(csv.includes('Configuration,PartNumber,Material,Density_g_cm3,H,W'));
  if (feat) {
    assert.ok(csv.includes(`$STATE@${feat.key}`), 'CSV export should include SolidWorks $STATE column');
  }

  const reimported = importRowsFromCsv(csv);
  assert.equal(reimported.length, rows.length);
  assert.equal(reimported[3].name, 'Custom');
  assert.equal(reimported[3].parameters.W, 80);
  if (feat) {
    assert.equal(reimported[3].suppressed?.[feat.key], true);
  }

  assert.equal(formatSignedDelta(1.25, 'g', 4.5), '+1.25 g (+4.5%)');
  assert.equal(formatBboxMM([60, 40, 12]), '60.0 × 40.0 × 12.0 mm');
});

test('#1465 & #1464: Configurations and Design Table share a single source of truth and buildActivePartInstance inserts active part', async () => {
  const { readUnifiedConfigurationRows, syncRowsToDocDesignTable } = await import('../src/ui/designTablePanelModel');
  const { buildActivePartInstance } = await import('../src/ui/LibraryPanel');
  const doc = { ...starterDoc(), parameters: { width: 80 } };
  const rows = [
    { name: 'Small', parameters: { width: 50 } },
    { name: 'Large', parameters: { width: 120 } },
  ];
  const synced = syncRowsToDocDesignTable(doc, rows, 'Large');
  assert.equal(synced.designTable?.rows.length, 2);
  assert.deepEqual(Object.keys(synced.configurations ?? {}), ['Small', 'Large']);
  const unified = readUnifiedConfigurationRows(synced);
  assert.deepEqual(unified.map(r => r.name), ['Small', 'Large']);

  const koFeatures = extractSuppressibleFeatures(synced, 'ko');
  if (koFeatures.length > 0) {
    assert.match(koFeatures[0].label, /[가-힣]/);
  }

  const inst = buildActivePartInstance(synced, '파트 1', 'Small');
  assert.ok(inst);
  assert.equal(inst.name, '파트 1 (Small)');
  assert.equal(inst.doc.parameters.width, 50);
  assert.equal(inst.doc.instances, undefined);
});

test('captureCurrentSuppressedFeatures preserves tree feature suppression when saving/updating a configuration (#1675)', async () => {
  const { readUnifiedConfigurationRows, syncRowsToDocDesignTable } = await import('../src/ui/designTablePanelModel');
  let doc: StudioDoc = { ...emptyDoc(), parameters: { arm_len: 80, bore_d: 12 } };
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [{ name: 'arm_len' }, 36] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [40, 18], radius: 3, suppressed: true });

  const captured = captureCurrentSuppressedFeatures(doc);
  assert.ok(captured, 'Expected suppressed hole to be captured');
  assert.equal(Object.keys(captured!).length, 1);

  const synced = syncRowsToDocDesignTable(
    doc,
    [
      { name: 'Config A', parameters: { arm_len: 80, bore_d: 12 }, suppressed: captured },
      { name: 'Config B', parameters: { arm_len: 130, bore_d: 18 } },
    ],
    'Config A',
  );
  const rows = readUnifiedConfigurationRows(synced);
  const cfgA = rows.find((r) => r.name === 'Config A')!;
  const cfgB = rows.find((r) => r.name === 'Config B')!;
  assert.deepEqual(cfgA.suppressed, captured);
  assert.equal(cfgB.suppressed, undefined);

  // Switching Config A -> Config B -> Config A preserves suppression on the hole node
  const docB = materializeDesignRow(synced, cfgB);
  assert.equal(Boolean(docB.nodes[2].suppressed), false, 'Config B should unsuppress hole');
  const docA = materializeDesignRow(docB, cfgA);
  assert.equal(Boolean(docA.nodes[2].suppressed), true, 'Config A must restore hole suppression');
});

test('#1708: DesignTable evaluates dependent formulas (D = W * 0.75, H = D / 2), supports override & material persistence', () => {
  let doc: StudioDoc = {
    ...emptyDoc(),
    parameters: { W: 80, D: 60, H: 30 },
    parameterExpressions: { D: 'W * 0.75', H: 'D / 2' },
  };
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [{ name: 'W' }, { name: 'D' }] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: { name: 'H' } });

  const steel = DESIGN_TABLE_MATERIAL_PRESETS.find((m) => m.id === 'steel-1018')!;
  const heavyRow = {
    name: 'Heavy',
    material: steel.label,
    densityGPerCm3: steel.densityGPerCm3,
    parameters: { W: 120, D: 69, H: 30 },
  };

  // Without override: formula evaluates W=120 -> D=90, H=45 (never stale 69 / 30)
  const { effectiveParams, formulaKeys } = resolveDesignRowEffectiveParameters(doc, heavyRow);
  assert.ok(formulaKeys.has('D') && formulaKeys.has('H'));
  assert.equal(effectiveParams.W, 120);
  assert.equal(effectiveParams.D, 90);
  assert.equal(effectiveParams.H, 45);

  const materializedFormula = materializeDesignRow(doc, heavyRow);
  assert.equal(materializedFormula.parameters.D, 90);
  assert.equal(materializedFormula.parameters.H, 45);

  // With explicit override on D: D stays 100 while H follows D / 2 = 50 -> overridden D kept on apply
  const overridden = materializeDesignRow(doc, { ...heavyRow, parameters: { W: 120, D: 100, H: 30 } }, new Set(['D']));
  assert.equal(overridden.parameters.D, 100);

  // Material & activeConfigurationId persist cleanly across doc round-trip
  const synced = syncRowsToDocDesignTable(doc, [heavyRow], 'Heavy');
  assert.ok(synced.designTable?.activeConfigurationId);
  const roundTripped = readUnifiedConfigurationRows(synced);
  assert.equal(roundTripped[0]?.material, steel.label);
  assert.equal(roundTripped[0]?.densityGPerCm3, steel.densityGPerCm3);
});

test('#1708: LibraryPanel renders configuration selector for non-active Part Studio tabs in Assembly', async () => {
  const { LibraryPanel } = await import('../src/ui/LibraryPanel');
  let partDoc: StudioDoc = { ...emptyDoc(), parameters: { W: 80 } };
  partDoc = withNode(partDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [{ name: 'W' }, 30] });
  partDoc = withNode(partDoc, { kind: 'extrude', sketch: 0, height: 10 });
  const configuredPart = syncRowsToDocDesignTable(
    partDoc,
    [
      { name: 'Compact', parameters: { W: 60 } },
      { name: 'Heavy', parameters: { W: 120 } },
    ],
    'Compact',
  );
  const html = renderToStaticMarkup(createElement(LibraryPanel, {
    doc: emptyDoc(),
    documentSession: 1,
    workspace: 'Assemble',
    workspacePartTabs: [{ tabId: 'tab-part-1', title: 'Part Studio 1', doc: configuredPart, isActive: false }],
    onCommit: () => {},
    onFitTableCommit: () => {},
    onError: () => {},
    onClose: () => {},
  }));
  assert.ok(html.includes('data-library-part-config-select="tab-part-1"'), 'Expected config selector for non-active Part Studio tab');
  assert.ok(html.includes('Compact') && html.includes('Heavy'));
});

test('#2066: unitless N parameter, syncParametricMadeValues formula Box dims, and Design Table i18n/empty-name guards', async () => {
  const { parameterUnit } = await import('../src/app/quickstartTemplates');
  const { syncParametricMadeValues } = await import('../src/app/studioParameterActions');
  const { unitLabelForDimension, inferParameterDimension } = await import('../src/app/unitDimensionalEquations');

  // Unit parity for single-letter count parameter N
  assert.equal(parameterUnit('N'), '');
  assert.equal(parameterUnit('n'), '');
  assert.equal(inferParameterDimension('N'), 'dimensionless');
  assert.equal(unitLabelForDimension(inferParameterDimension('N')), '#');
  assert.equal(parameterUnit('W'), 'mm');

  // Formula-driven Box height H = W * 0.5 refreshes made.values even when doc.parameters.H is stale
  const formulaBoxDoc: StudioDoc = {
    ...emptyDoc(),
    parameters: { W: 100, D: 40, H: 40 },
    parameterExpressions: { H: 'W * 0.5' },
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [{ parameter: 'W' }, { parameter: 'D' }] },
      {
        kind: 'extrude',
        sketch: 0,
        height: { parameter: 'H' },
        made: { command: 'box', values: { w: 80, d: 40, h: 40 } },
      },
    ],
  } as unknown as StudioDoc;
  const synced = syncParametricMadeValues(formulaBoxDoc);
  const made = (synced.nodes[1] as { made?: { values?: Record<string, unknown> } }).made;
  assert.equal(made?.values?.w, 100);
  assert.equal(made?.values?.d, 40);
  assert.equal(made?.values?.h, 50);

  // Source guards for empty/duplicate rename validation, localized Config default, and disabled applied button
  const dtSrc = (await import('node:fs')).readFileSync(
    (await import('node:path')).resolve(import.meta.dirname, '../src/ui/DesignTablePanel.tsx'),
    'utf8',
  );
  assert.match(dtSrc, /designTable\.defaultConfigName/);
  assert.match(dtSrc, /designTable\.errorEmptyName/);
  assert.match(dtSrc, /designTable\.errorDuplicateName/);
  assert.match(dtSrc, /disabled=\{busy \|\| showAppliedBadge\}/);
  assert.match(dtSrc, /nameDrafts\[idx\]/);
});
