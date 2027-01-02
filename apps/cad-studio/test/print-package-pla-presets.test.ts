import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, sha256Hex } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { threeMfModelOf, write3mf } from '@barocss/cad-model/mfg';
import {
  PRINT_TOLERANCE_MODES,
  PRINT_TOLERANCE_PROFILES,
  SINGLE_PLA_DEFAULT_PRESET,
  computeToleranceCompensation,
  estimatePlaPrintMetrics,
  getPrintToleranceProfile,
} from '../src/viewport/printSettings';
import {
  MAKER_STARTER_TEMPLATES,
  QUICKSTART_CARDS,
  buildMakerStarterDoc,
} from '../src/app/quickstartTemplates';
import {
  PRINT_PACKAGE_FORMAT,
  PRINT_PACKAGE_MANIFEST_PATH,
  buildAssemblyGuidePdf,
  buildPrintPackageArchive,
} from '../src/files/printPackageExport';
import { readZipEntries } from '../src/files/releaseEvidenceBundle';
import { PrintPanel } from '../src/viewport/PrintPanel';
import { ModelExportDialogs } from '../src/files/ModelExportDialogs';
import type { ModelExportController } from '../src/files/useModelExports';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';

const studioRoot = resolve(import.meta.dirname, '..');

test('#2380 Single PLA default preset and tolerance compensation math (standard, precision-fit, kid-safe-durability)', () => {
  // Single PLA Default Preset contract
  assert.equal(SINGLE_PLA_DEFAULT_PRESET.id, 'pla-standard');
  assert.equal(SINGLE_PLA_DEFAULT_PRESET.material, 'PLA');
  assert.equal(SINGLE_PLA_DEFAULT_PRESET.nozzleDiameterMm, 0.4);
  assert.equal(SINGLE_PLA_DEFAULT_PRESET.layerHeightMm, 0.2);
  assert.equal(SINGLE_PLA_DEFAULT_PRESET.infillPct, 20);
  assert.equal(SINGLE_PLA_DEFAULT_PRESET.nozzleTempC, 210);
  assert.equal(SINGLE_PLA_DEFAULT_PRESET.bedTempC, 60);

  // Explicit modes
  assert.deepEqual([...PRINT_TOLERANCE_MODES], ['pla-standard', 'precision-fit', 'kid-safe-durability']);
  assert.equal(PRINT_TOLERANCE_PROFILES['precision-fit'].xyClearanceMm, 0.15);
  assert.equal(PRINT_TOLERANCE_PROFILES['precision-fit'].layerHeightMm, 0.16);
  assert.equal(PRINT_TOLERANCE_PROFILES['precision-fit'].perimeters, 3);
  assert.equal(PRINT_TOLERANCE_PROFILES['kid-safe-durability'].xyClearanceMm, 0.25);
  assert.equal(PRINT_TOLERANCE_PROFILES['kid-safe-durability'].perimeters, 4);
  assert.equal(PRINT_TOLERANCE_PROFILES['kid-safe-durability'].infillPct, 30);
  assert.equal(PRINT_TOLERANCE_PROFILES['kid-safe-durability'].minOuterFilletMm, 1.5);

  // Unknown mode falls back safely to SINGLE_PLA_DEFAULT_PRESET
  assert.equal(getPrintToleranceProfile('unknown-mode').id, 'pla-standard');
  assert.equal(getPrintToleranceProfile(undefined).id, 'pla-standard');

  // Exact compensation math for precision-fit
  const precision = computeToleranceCompensation('precision-fit', {
    holeDiameterMm: 20,
    shaftDiameterMm: 20,
    wallThicknessMm: 1.0,
  });
  assert.equal(precision.xyClearanceMm, 0.15);
  assert.equal(precision.diametralClearanceMm, 0.3);
  assert.equal(precision.compensatedHoleDiameterMm, 20.3);
  assert.equal(precision.compensatedShaftDiameterMm, 19.7);
  assert.equal(precision.effectiveWallThicknessMm, 1.2);
  assert.equal(precision.recommendedMinWallMm, 1.2);

  // Exact compensation math for kid-safe-durability
  const durable = computeToleranceCompensation('kid-safe-durability', {
    holeDiameterMm: 10,
    shaftDiameterMm: 10,
    wallThicknessMm: 1.2,
  });
  assert.equal(durable.xyClearanceMm, 0.25);
  assert.equal(durable.diametralClearanceMm, 0.5);
  assert.equal(durable.compensatedHoleDiameterMm, 10.5);
  assert.equal(durable.compensatedShaftDiameterMm, 9.5);
  assert.equal(durable.effectiveWallThicknessMm, 1.6);
  assert.equal(durable.recommendedMinWallMm, 1.6);
  assert.equal(durable.recommendedOuterFilletMm, 1.5);
  assert.equal(durable.snapJointClearanceMm, 0.25);

  // Adversarial non-finite / negative / sub-nozzle inputs sanitize cleanly
  const adversarial = computeToleranceCompensation('kid-safe-durability', {
    holeDiameterMm: Number.NaN,
    shaftDiameterMm: 0.1,
    wallThicknessMm: -4,
  });
  assert.ok(Number.isFinite(adversarial.compensatedHoleDiameterMm) && adversarial.compensatedHoleDiameterMm > 0);
  assert.equal(adversarial.compensatedShaftDiameterMm, 0.4);
  assert.equal(adversarial.recommendedMinWallMm, 1.6);

  // Filament & time monotonicity across profiles
  const bounds: readonly [number, number, number] = [50, 40, 20];
  const stdEst = estimatePlaPrintMetrics({ boundsMm: bounds, solidVolumeMm3: 18000, profile: PRINT_TOLERANCE_PROFILES['pla-standard'] });
  const precEst = estimatePlaPrintMetrics({ boundsMm: bounds, solidVolumeMm3: 18000, profile: PRINT_TOLERANCE_PROFILES['precision-fit'] });
  const durEst = estimatePlaPrintMetrics({ boundsMm: bounds, solidVolumeMm3: 18000, profile: PRINT_TOLERANCE_PROFILES['kid-safe-durability'] });

  assert.ok(durEst.filamentMassG > stdEst.filamentMassG, 'Durability (4 walls, 30% infill) should use more filament than standard');
  assert.ok(durEst.filamentLengthM > stdEst.filamentLengthM, 'Durability should require more filament length');
  assert.ok(precEst.layerCount > stdEst.layerCount, 'Precision 0.16 mm layers should exceed 0.20 mm layer count');
  assert.ok(precEst.estimatedMinutes > stdEst.estimatedMinutes, 'Finer layers & extra wall should take longer than standard');

  // Adversarial non-finite bounds/volume do not yield NaN
  const nanEst = estimatePlaPrintMetrics({
    boundsMm: [Number.NaN, -10, Number.POSITIVE_INFINITY],
    solidVolumeMm3: Number.NaN,
    profile: SINGLE_PLA_DEFAULT_PRESET,
    infillPctOverride: Number.NaN,
  });
  assert.ok(Number.isFinite(nanEst.filamentMassG) && nanEst.filamentMassG >= 0);
  assert.ok(Number.isFinite(nanEst.estimatedMinutes) && nanEst.estimatedMinutes >= 1);
});

test('#2380 Verified PLA starter templates evaluate cleanly to positive-volume B-Rep solids', async () => {
  // Keep QUICKSTART_CARDS contract invariant
  assert.equal(QUICKSTART_CARDS.length, 4);
  assert.equal(MAKER_STARTER_TEMPLATES.length, 3);

  for (const tpl of MAKER_STARTER_TEMPLATES) {
    const built = buildMakerStarterDoc(tpl.id);
    assert.equal(built.doc.process, 'fdm');
    assert.ok((built.doc.printPreview?.layerHeight ?? 0) > 0);
    assert.equal(built.recommendedMode, tpl.recommendedMode);
    const ev = await evaluateDoc(built.doc, 1, 8, false);
    assert.equal(ev.ok, true, `Starter template ${tpl.id} must evaluate cleanly`);
    if (ev.ok) {
      assert.equal(ev.bodies.length, 1, `Starter template ${tpl.id} should produce 1 solid body`);
      assert.ok((ev.bodies[0].volume ?? 0) > 0, `Starter template ${tpl.id} must have positive volume`);
      assert.ok((ev.bodies[0].mesh.indices?.length ?? 0) >= 36, `Starter template ${tpl.id} must have valid triangle mesh`);
    }
  }
});

test('#2380 Unified Print Package ZIP bundles valid 3MF, binary STL, %PDF-1.4 Assembly Guide, and SHA-256 manifest', async () => {
  const { doc, fileName } = buildMakerStarterDoc('pla-adapter');
  const ev = await evaluateDoc(doc, 1, 8, false);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const model3mf = threeMfModelOf(doc, [{ doc, bodies: ev.bodies }], fileName, { objects: 'body' });
  assert.notEqual(typeof model3mf, 'string', '3MF model should build cleanly');
  if (typeof model3mf === 'string') return;
  const written3mf = await write3mf(model3mf);
  assert.ok(!('error' in written3mf), 'write3mf should succeed');
  if ('error' in written3mf) return;

  const pkg = await buildPrintPackageArchive({
    doc,
    name: fileName,
    bodies: ev.bodies,
    toleranceMode: 'precision-fit',
    threeMfBytes: written3mf.bytes,
    includeStl: true,
    orientedToBed: true,
    supportsEnabled: false,
    printerLabel: 'Bambu A1 Mini (180x180x180)',
    timestamp: '2027-01-02T12:00:00.000Z',
  });

  assert.equal(pkg.fileName, 'PLA-Precision-Adapter-print-package.zip');
  assert.ok(pkg.zip.byteLength > 500);
  // ZIP magic bytes PK\x03\x04
  assert.equal(pkg.zip[0], 0x50);
  assert.equal(pkg.zip[1], 0x4b);

  const unpacked = await readZipEntries(pkg.zip);
  const threeMfEntry = unpacked.get('model/PLA-Precision-Adapter.3mf');
  const stlEntry = unpacked.get('model/PLA-Precision-Adapter.stl');
  const pdfEntry = unpacked.get('guide/PLA-Precision-Adapter-assembly-guide.pdf');
  const manifestEntry = unpacked.get(PRINT_PACKAGE_MANIFEST_PATH);

  assert.ok(threeMfEntry && threeMfEntry.byteLength > 100, '3MF artifact must be inside ZIP');
  assert.equal(threeMfEntry[0], 0x50);
  assert.equal(threeMfEntry[1], 0x4b);

  assert.ok(stlEntry && stlEntry.byteLength > 84, 'Binary STL artifact must be inside ZIP');
  const stlTriCount = new DataView(stlEntry.buffer, stlEntry.byteOffset, stlEntry.byteLength).getUint32(80, true);
  assert.ok(stlTriCount > 0, 'Binary STL must contain triangles');
  assert.equal(stlEntry.byteLength, 84 + stlTriCount * 50, 'Binary STL byte length must match 84 + 50*N');

  // Verify valid %PDF-1.4 structure and content
  assert.ok(pdfEntry && pdfEntry.byteLength > 500, 'Assembly guide PDF must be inside ZIP');
  const pdfText = new TextDecoder('latin1').decode(pdfEntry);
  assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4 header');
  assert.match(pdfText, /\/Type \/Catalog/);
  assert.match(pdfText, /\/BaseFont \/Helvetica/);
  assert.match(pdfText, /xref\n0 \d+\n0000000000 65535 f /);
  assert.match(pdfText, /trailer\n<< \/Size \d+ \/Root 1 0 R /);
  assert.match(pdfText, /startxref\n\d+\n%%EOF\n$/);
  assert.match(pdfText, /Precision Fit/);
  assert.match(pdfText, /\+0\.15 mm per side/);
  assert.match(pdfText, /0\.16 mm/);
  assert.match(pdfText, /210 deg C \/ 60 deg C/);
  assert.match(pdfText, /44\.00 x 44\.00 x 12\.00 mm/);
  assert.match(pdfText, /Step-by-Step Print & Assembly Checklist/);

  // Verify manifest JSON & SHA-256 digests match unpacked bytes
  assert.ok(manifestEntry, 'print-manifest.json must be inside ZIP');
  const manifest = JSON.parse(new TextDecoder().decode(manifestEntry)) as typeof pkg.manifest;
  assert.equal(manifest.format, PRINT_PACKAGE_FORMAT);
  assert.equal(manifest.defaultPresetId, 'pla-standard');
  assert.equal(manifest.toleranceMode, 'precision-fit');
  assert.equal(manifest.compensation.xyClearanceMm, 0.15);
  assert.equal(manifest.summary.partCount, 1);
  assert.equal(manifest.files.length, 3);
  for (const digest of manifest.files) {
    const raw = unpacked.get(digest.path);
    assert.ok(raw, `Manifest entry ${digest.path} must exist in ZIP`);
    assert.equal(raw.byteLength, digest.bytes);
    assert.equal(await sha256Hex(raw), digest.sha256);
  }
});

test('#2380 Print Package handles kid-safe-durability PDF, special-char escaping, and empty-body refusal', async () => {
  const { doc } = buildMakerStarterDoc('pla-desk-clip');
  const ev = await evaluateDoc(doc, 1, 8, false);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // STL-only fallback + kid-safe-durability + special chars in model name
  const pkg = await buildPrintPackageArchive({
    doc,
    name: 'Clip (Kid-Safe) #1',
    bodies: ev.bodies,
    toleranceMode: 'kid-safe-durability',
    supportsEnabled: true,
    timestamp: '2027-01-02T12:00:00.000Z',
  });
  const pdfText = new TextDecoder('latin1').decode(pkg.pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4\n'));
  assert.match(pdfText, /Kid-Safe Durability/);
  assert.match(pdfText, /4 walls/);
  assert.match(pdfText, /30% \\\(gyroid\\\)/);
  assert.match(pdfText, /\+0\.25 mm per side/);
  assert.match(pdfText, />= 1\.5 mm/);

  // Direct PDF escaping guard with parentheses & backslashes
  const escapedPdf = buildAssemblyGuidePdf({
    modelName: 'Part (A\\B)',
    generatedAt: '2027-01-02T12:00:00.000Z',
    profile: PRINT_TOLERANCE_PROFILES['kid-safe-durability'],
    compensation: computeToleranceCompensation('kid-safe-durability'),
    boundsMm: [42, 24, 14],
    totalTriangles: 120,
    watertight: true,
    orientedToBed: false,
    supportsEnabled: false,
    estimate: estimatePlaPrintMetrics({ boundsMm: [42, 24, 14], profile: PRINT_TOLERANCE_PROFILES['kid-safe-durability'] }),
    bom: [{ key: 'b1', name: 'Body (1)', boundsMm: [42, 24, 14], triangles: 120, watertight: true }],
    includedMeshFiles: ['model/part.stl'],
  });
  const escapedText = new TextDecoder('latin1').decode(escapedPdf);
  assert.match(escapedText, /Part \\\(A\\\\B\\\)/);

  // Empty bodies must refuse with [PRINT_PACKAGE_EMPTY]
  await assert.rejects(
    () => buildPrintPackageArchive({ doc: emptyDoc(), name: 'empty', bodies: [] }),
    /\[PRINT_PACKAGE_EMPTY\]/,
  );
});

test('#2380 EN/KO mfg-export.json locale key parity and placeholder parity', () => {
  const en = JSON.parse(readFileSync(resolve(studioRoot, 'src/i18n/locales/en/mfg-export.json'), 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(resolve(studioRoot, 'src/i18n/locales/ko/mfg-export.json'), 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(koKeys, enKeys, 'en/mfg-export.json and ko/mfg-export.json must have 100% identical keys');

  const requiredKeys = [
    'mfg.print.pla.cardTitle',
    'mfg.print.pla.defaultBadge',
    'mfg.print.tolerance.groupAria',
    'mfg.print.tolerance.standardLabel',
    'mfg.print.tolerance.precisionLabel',
    'mfg.print.tolerance.durabilityLabel',
    'mfg.print.package.exportBtn',
    'mfg.print.package.writtenTitle',
    'mfg.print.package.writtenHint',
    'mfg.print.starter.title',
    'mfg.print.starter.adapterTitle',
    'mfg.print.starter.clipTitle',
    'mfg.print.starter.boxTitle',
  ];
  for (const key of requiredKeys) {
    assert.ok(en[key] && en[key].trim().length > 0, `Missing EN key: ${key}`);
    assert.ok(ko[key] && ko[key].trim().length > 0, `Missing KO key: ${key}`);
    const enVars = [...en[key].matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    const koVars = [...ko[key].matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    assert.deepEqual(koVars, enVars, `Placeholder mismatch for key ${key}`);
  }
});

test('#2380 SSR PrintPanel and ModelExportDialogs render tolerance toggle, Print Package export, starter templates, and safe contrast tokens', () => {
  const enHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(PrintPanel, {
        options: { layer: 0, printed: true, supports: true },
        onOptions() {},
        onDirection() {},
        state: { stage: 'pending', display: null },
        toleranceMode: 'precision-fit',
        packageExport: { busy: false, onExport() {} },
        starterTemplates: { onLoadTemplate() {} },
      }),
    ),
  );

  assert.match(enHtml, /data-print-pla-preset="pla-standard"/);
  assert.match(enHtml, /data-print-tolerance-mode="precision-fit"/);
  assert.match(enHtml, /data-print-tolerance-option="precision-fit"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-print-tolerance-option="precision-fit"/);
  assert.match(enHtml, /border-primary bg-primary\/15/);
  assert.match(enHtml, /data-print-export-package="true"/);
  assert.match(enHtml, /Export Print Package \(3MF\/STL \+ Guide PDF\)/);
  assert.match(enHtml, /data-print-starter-templates="true"/);
  assert.match(enHtml, /data-print-starter-template="pla-adapter"/);
  assert.match(enHtml, /data-print-starter-template="pla-desk-clip"/);
  assert.match(enHtml, /data-print-starter-template="pla-utility-box"/);
  assert.match(enHtml, /XY clearance \+0\.15 mm/);

  // Dark-mode token safety: never use stroke-accent/fill-accent/text-accent/border-accent for visible controls
  assert.doesNotMatch(enHtml, /\b(?:stroke|fill|text|border)-accent\b/);

  // Kid-safe durability KO rendering
  const koHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(PrintPanel, {
        options: { layer: 0, printed: true, supports: true },
        onOptions() {},
        onDirection() {},
        state: { stage: 'pending', display: null },
        toleranceMode: 'kid-safe-durability',
        packageExport: { busy: false, onExport() {} },
        starterTemplates: { onLoadTemplate() {} },
      }),
    ),
  );
  assert.match(koHtml, /data-print-tolerance-mode="kid-safe-durability"/);
  assert.match(koHtml, /단일 PLA 기본 프리셋 · 공차 보정/);
  assert.match(koHtml, /출력 패키지 내보내기 \(3MF\/STL \+ 조립 가이드 PDF\)/);
  assert.match(koHtml, /외부 모서리 라운드 ≥ 1\.5 mm/);
  assert.match(koHtml, /검증된 PLA 기본 템플릿/);

  // ModelExportDialogs exposes 1-click Print Package action inside STL export dialog
  const stlDialogHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(ModelExportDialogs, {
        controller: {
          stlAsk: true,
          stlQuality: 'automatic',
          stlFormat: 'binary',
          stlOrientToBed: false,
          stlHasBedOrientation: false,
          stlTarget: 'all',
          stlUnit: 'mm',
          stlBusy: false,
          stlLossHint: '',
          stlApproximation: null,
          stlTargets: [{ key: 'b1', name: 'Adapter', type: 'Solid', boundaries: '0 open', open: false, hidden: false }],
          stlCancelButton: { current: null },
          changeStlQuality() {},
          changeStlFormat() {},
          changeStlOrientToBed() {},
          changeStlTarget() {},
          changeStlUnit() {},
          cancelStlExport() {},
          exportStl: async () => {},
          exportPrintPackage: async () => {},
          printPackageBusy: false,
        } as unknown as ModelExportController,
      }),
    ),
  );
  assert.match(stlDialogHtml, /data-stl-export-print-package="true"/);
  assert.match(stlDialogHtml, /Print Package \(STL\/3MF \+ Guide PDF\)/);
});
