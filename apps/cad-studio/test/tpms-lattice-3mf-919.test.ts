import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import {
  isLatticeAddedDrainHole,
  resolveHollowFeatureLabel,
} from '../src/features/mesh/meshConversionAndHollowGuards';
import { formatTreeFeatureLabel } from '../src/i18n/fieldsRibbonI18n';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { TpmsLatticePanel } from '../src/ui/TpmsLatticePanel';
import { ModelTools } from '../src/ui/ModelTools';
import {
  TPMS_KINDS,
  TPMS_LATTICE_BOUNDS,
  TPMS_LATTICE_DEFAULTS,
  appendTpmsLatticeToDoc,
  buildThreeMfZipArchive,
  clampTpmsLatticeParams,
  classifyPrintabilityReport,
  formatByteSizeCompact,
  resolveSingleBodyTpmsLattice,
  resolveTpmsBoundsFromBody,
  runTpmsLatticeWorkflow,
  validateTpmsLatticeParams,
} from '../src/ui/tpmsLatticeModel';

const LOCALES_ROOT = path.resolve(process.cwd(), 'src/i18n/locales');

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
}

test('TPMS lattice workflow generates valid triangle meshes across all TPMS families', () => {
  for (const kind of TPMS_KINDS) {
    const res = runTpmsLatticeWorkflow({
      kind,
      mode: 'sheet',
      cellSizeMM: 10,
      isoThreshold: 0.35,
      resolution: 10,
      fallbackBoxMM: [20, 20, 20],
    });
    assert.equal(res.valid, true, `expected valid lattice for ${kind}`);
    assert.ok(res.lattice, `expected lattice result for ${kind}`);
    assert.ok(res.lattice.triangleCount > 0, `expected >0 triangles for ${kind}`);
    assert.ok(res.lattice.vertexCount > 0, `expected >0 vertices for ${kind}`);
    assert.equal(res.lattice.indices.length, res.lattice.triangleCount * 3);
    assert.equal(res.lattice.positions.length, res.lattice.vertexCount * 3);

    for (let i = 0; i < res.lattice.positions.length; i++) {
      assert.equal(Number.isFinite(res.lattice.positions[i]), true, `non-finite position at ${i}`);
    }
    for (let i = 0; i < res.lattice.indices.length; i++) {
      assert.ok(
        res.lattice.indices[i] < res.lattice.vertexCount,
        `index out of range for ${kind}`,
      );
    }
  }
});

test('analyzeAmPrintability returns structured diagnostics and severity classification', () => {
  const res = runTpmsLatticeWorkflow({
    kind: 'gyroid',
    mode: 'network',
    cellSizeMM: 12,
    isoThreshold: 0.4,
    resolution: 10,
    maxOverhangDeg: 45,
    fallbackBoxMM: [24, 24, 24],
  });
  assert.equal(res.valid, true);
  assert.ok(res.printability, 'expected printability report');
  assert.ok(res.diagnosis, 'expected diagnosis');
  assert.equal(res.printability.triangleCount, res.lattice!.triangleCount);
  assert.ok(res.printability.buildHeightMM > 0);
  assert.ok(res.printability.surfaceAreaMM2 > 0);
  assert.ok(res.printability.overhangFraction >= 0 && res.printability.overhangFraction <= 1);
  assert.ok(res.printability.printabilityScore >= 0 && res.printability.printabilityScore <= 100);
  assert.ok(['pass', 'warn', 'fail'].includes(res.diagnosis.severity));
  assert.ok(res.diagnosis.guidanceKeys.length >= 1);

  const syntheticFail = classifyPrintabilityReport({
    ...res.printability,
    printabilityScore: 30,
    overhangFraction: 0.6,
  });
  assert.equal(syntheticFail.severity, 'fail');
  assert.deepEqual(syntheticFail.guidanceKeys, ['fail']);
});

test('build3mfPackageFiles and buildThreeMfZipArchive produce compliant 3MF OPC archive', async () => {
  const res = runTpmsLatticeWorkflow({
    kind: 'schwarz-p',
    mode: 'sheet',
    cellSizeMM: 10,
    isoThreshold: 0.35,
    resolution: 8,
  }, {
    partTitle: 'TestLatticePart',
  });
  assert.equal(res.valid, true);
  assert.ok(res.threeMfPackage, 'expected 3MF package');
  assert.ok(res.packageSummary, 'expected 3MF package summary');

  const files = res.threeMfPackage.files;
  assert.ok('[Content_Types].xml' in files, 'missing [Content_Types].xml');
  assert.ok('_rels/.rels' in files, 'missing _rels/.rels');
  assert.ok('3D/3dmodel.model' in files, 'missing 3D/3dmodel.model');
  assert.ok(files['3D/3dmodel.model'].includes('<model'), 'invalid 3D/3dmodel.model XML');
  assert.ok(files['3D/3dmodel.model'].includes('<triangles>'), 'missing <triangles> in 3MF model');
  assert.equal(res.packageSummary.entryCount, Object.keys(files).length);
  assert.ok(res.packageSummary.totalXmlBytes > 200);

  const zipBytes = await buildThreeMfZipArchive(res.threeMfPackage);
  assert.ok(zipBytes.byteLength > 100);
  // ZIP local file header magic: PK\x03\x04
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);
});

test('parameter clamping, body bounds resolution, and StudioDoc mesh append', () => {
  const clamped = clampTpmsLatticeParams({
    cellSizeMM: -5,
    isoThreshold: Number.NaN,
    resolution: 999,
    maxOverhangDeg: 2,
    fallbackBoxMM: [Number.POSITIVE_INFINITY, 1, 900],
  });
  assert.equal(clamped.cellSizeMM, TPMS_LATTICE_BOUNDS.cellSizeMM.min);
  assert.equal(clamped.isoThreshold, TPMS_LATTICE_DEFAULTS.isoThreshold);
  assert.equal(clamped.resolution, TPMS_LATTICE_BOUNDS.resolution.max);
  assert.equal(clamped.maxOverhangDeg, TPMS_LATTICE_BOUNDS.maxOverhangDeg.min);
  assert.equal(clamped.fallbackBoxMM[0], 20);
  assert.equal(clamped.fallbackBoxMM[1], TPMS_LATTICE_BOUNDS.boxDimMM.min);
  assert.equal(clamped.fallbackBoxMM[2], TPMS_LATTICE_BOUNDS.boxDimMM.max);

  const fromBody = resolveTpmsBoundsFromBody(
    { min: [-10, -5, 0], max: [10, 15, 30] },
    [20, 20, 20],
  );
  assert.equal(fromBody.usedSelectedBody, true);
  assert.deepEqual(fromBody.bounds, [-10, -5, 0, 10, 15, 30]);

  const fallback = resolveTpmsBoundsFromBody(null, [30, 25, 15]);
  assert.equal(fallback.usedSelectedBody, false);
  assert.deepEqual(fallback.bounds, [0, 0, 0, 30, 25, 15]);

  assert.equal(formatByteSizeCompact(0), '0 B');
  assert.equal(formatByteSizeCompact(512), '512 B');
  assert.equal(formatByteSizeCompact(2048), '2.0 KB');

  const res = runTpmsLatticeWorkflow({ resolution: 8 });
  assert.ok(res.lattice);
  const nextDoc = appendTpmsLatticeToDoc(emptyDoc(), res.lattice, 'Gyroid Infill');
  assert.equal(nextDoc.nodes.length, 1);
  assert.equal(nextDoc.nodes[0]?.kind, 'mesh');
  assert.equal(nextDoc.nodes[0]?.name, 'Gyroid Infill');
});

test('TpmsLatticePanel and Design > Mesh ribbon SSR render cleanly in EN and KO without raw HTML selects', () => {
  const doc = emptyDoc();
  const enHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(TpmsLatticePanel, {
        doc,
        selectedBodyBounds: { min: [0, 0, 0], max: [20, 20, 20] },
        selectedBodyName: 'Bracket',
        onCommitDoc: () => true,
        onClose: () => {},
      }),
    ),
  );
  assert.ok(enHtml.includes('data-tpms-lattice-panel="true"'));
  assert.ok(enHtml.includes('TPMS Lattice &amp; 3MF'));
  assert.ok(enHtml.includes('Bounds from Bracket'));
  assert.ok(enHtml.includes('AM Printability Diagnostics'));
  assert.ok(enHtml.includes('3D/3dmodel.model'));
  assert.equal(/<textarea[\s>]/i.test(enHtml), false, 'must not render raw <textarea>');
  assert.equal(/<details[\s>]/i.test(enHtml), false, 'must not render raw <details>');
  const panelSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/ui/TpmsLatticePanel.tsx'),
    'utf8',
  );
  assert.equal(/<select[\s>]/.test(panelSource), false, 'TpmsLatticePanel.tsx must not use raw <select>');
  assert.equal(/<textarea[\s>]/.test(panelSource), false, 'TpmsLatticePanel.tsx must not use raw <textarea>');
  assert.equal(/<details[\s>]/.test(panelSource), false, 'TpmsLatticePanel.tsx must not use raw <details>');

  const koHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(TpmsLatticePanel, {
        doc,
        onCommitDoc: () => true,
        onClose: () => {},
      }),
    ),
  );
  assert.ok(koHtml.includes('TPMS 래티스 및 3MF'));
  assert.ok(koHtml.includes('적층 프린트성 진단'));
  assert.ok(koHtml.includes('.3mf 내보내기'));

  const evaluated = evaluateDoc(doc);
  const ctx: Ctx = {
    doc,
    bodies: evaluated.bodies,
    selection: { bodies: [], faces: [], edges: [] },
  };

  const ribbonHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ModelTools, {
        workspace: 'Design',
        initialDomain: 'mesh',
        sketch: null,
        setSketch: () => {},
        clearSketchProfile: () => {},
        sketchWorkspace: { request: () => {}, rememberFocus: () => {} },
        command: {
          ctx,
          current: false,
          activeId: null,
          startTool: () => {},
          toolDragStart: () => {},
          toolDragEnd: () => {},
        },
        panels: {
          bomOpen: false,
          setBomOpen: () => {},
          rebuildOpen: false,
          setRebuildOpen: () => {},
          variantsOpen: false,
          setVariantsOpen: () => {},
        },
        domainPacks: {
          active: new Set(['mesh']),
          toggle: () => {},
        },
        tpmsLatticeAction: {
          active: false,
          onOpen: () => {},
        },
      }),
    ),
  );
  assert.ok(ribbonHtml.includes('data-ribbon-tpms-lattice="true"'));
  assert.ok(ribbonHtml.includes('TPMS 래티스'));
});

test('mesh-lattice.json EN/KO shards have 100% key and placeholder parity and stay under 40 KB', () => {
  const enPath = path.join(LOCALES_ROOT, 'en', 'mesh-lattice.json');
  const koPath = path.join(LOCALES_ROOT, 'ko', 'mesh-lattice.json');

  const enStat = fs.statSync(enPath);
  const koStat = fs.statSync(koPath);
  assert.ok(enStat.size < 40 * 1024, `en/mesh-lattice.json exceeds 40 KB (${enStat.size})`);
  assert.ok(koStat.size < 40 * 1024, `ko/mesh-lattice.json exceeds 40 KB (${koStat.size})`);

  const en = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;

  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(enKeys, koKeys, 'EN/KO key mismatch in mesh-lattice.json');

  for (const key of enKeys) {
    assert.ok(en[key].trim().length > 0, `empty EN value for ${key}`);
    assert.ok(ko[key].trim().length > 0, `empty KO value for ${key}`);
    assert.deepEqual(
      extractPlaceholders(en[key]),
      extractPlaceholders(ko[key]),
      `placeholder mismatch for ${key}`,
    );
  }
});

test('#1416: validateTpmsLatticeParams flags out-of-range cellSize=0.1mm and isoThreshold=0 instead of silent degenerate generation', () => {
  assert.equal(validateTpmsLatticeParams(TPMS_LATTICE_DEFAULTS).length, 0);
  const bad = validateTpmsLatticeParams({
    ...TPMS_LATTICE_DEFAULTS,
    cellSizeMM: 0.1,
    isoThreshold: 0,
  });
  assert.equal(bad.length, 2);
  assert.deepEqual(bad.map(i => i.field), ['cellSizeMM', 'isoThreshold']);
  assert.equal(bad[0]!.min, 2);
  assert.equal(bad[1]!.min, 0.05);

  const badRes = validateTpmsLatticeParams({
    ...TPMS_LATTICE_DEFAULTS,
    resolution: 2,
  });
  assert.equal(badRes.length, 1);
  assert.equal(badRes[0]!.field, 'resolution');
});

test('#1811: lattice-added drain hole is labeled separately from Hollow 2 mm and Mesh lattice localizes to Korean', () => {
  const nodes = [
    { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [64, 32] },
    { kind: 'extrude', sketch: 0, height: 8 },
    { kind: 'shell', parent: { node: 1, side: 'solid' }, open: [], thickness: 2 },
    { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [10, 10], radius: 2, axis: 'z', side: 'min', depth: 4 },
    { kind: 'hole', parent: { node: 3, side: 'solid' }, center: [40, 10], radius: 2, axis: 'z', side: 'min', depth: 4 },
    { kind: 'mesh', name: 'lattice', role: 'infill', unit: 'mm', representation: 'facets' },
  ] as unknown as StudioDoc['nodes'];
  assert.equal(isLatticeAddedDrainHole(nodes, 3), false);
  assert.equal(isLatticeAddedDrainHole(nodes, 4), true);
  assert.equal(resolveHollowFeatureLabel(nodes, 3, 'ko'), '속 비우기 2 mm');
  assert.equal(resolveHollowFeatureLabel(nodes, 4, 'ko'), '격자 배수 구멍');
  assert.equal(formatTreeFeatureLabel('Mesh lattice', 'ko'), '격자 채우기 (메시)');
});

test('#2004: default TPMS gyroid sheet and isoThreshold=0.35 resolve to 1 single unified connected mesh body with clean KO particle', async () => {
  const { evaluatePart } = await import('@barocss/cad-model/engine');
  const defRes = runTpmsLatticeWorkflow({}, { bodyBounds: { min: [0, 0, 0], max: [40, 30, 20] } });
  assert.equal(defRes.valid, true);
  assert.equal(defRes.printability?.indexedComponentCount, 1, 'default TPMS gyroid sheet must be 1 connected component');

  // Exact Round 41 repro parameters: gyroid, sheet, cell 10, isoThreshold 0.35, res 12 (raw output = 105 bubbles)
  const rawRes = runTpmsLatticeWorkflow(
    { kind: 'gyroid', mode: 'sheet', cellSizeMM: 10, isoThreshold: 0.35, resolution: 12 },
    { bodyBounds: { min: [0, 0, 0], max: [40, 30, 20] } },
  );
  assert.equal(rawRes.valid, true);
  assert.ok((rawRes.printability?.indexedComponentCount ?? 0) > 1, 'raw 0.35 sheet fixture should have >1 components');
  const unified = resolveSingleBodyTpmsLattice(rawRes.params, rawRes.bounds, rawRes.lattice!, rawRes.printability);
  assert.ok(unified.adjustedThreshold !== null || unified.switchedToNetwork);
  const doc = appendTpmsLatticeToDoc(emptyDoc(), unified.lattice, '박스 TPMS (자이로이드)');
  assert.equal(doc.nodes.length, 1);
  const evalRes = await evaluatePart(doc, 1);
  assert.equal(evalRes.ok, true, `expected single unified mesh body, got: ${evalRes.ok ? 'ok' : evalRes.error.detail}`);
  if (evalRes.ok) {
    assert.equal(evalRes.bodies.length, 1, 'TPMS lattice must produce exactly 1 unified mesh body');
  }

  const koMeshLattice = JSON.parse(fs.readFileSync(path.join(LOCALES_ROOT, 'ko/mesh-lattice.json'), 'utf8')) as Record<string, string>;
  assert.ok(koMeshLattice['tpmsLattice.addedToSceneHint']?.includes('개)가'), 'KO particle after 개 must be 가, not 이');
  assert.ok(!koMeshLattice['tpmsLattice.addedToSceneHint']?.includes('개)이'));
});

test('#2063: TPMS single-visible-body bounds fallback, duplicate Mesh prefix strip, ribbon repair toast, domain auto-close & opaque return-solid group', () => {
  const studioRoot = path.resolve(import.meta.dirname, '..');
  const appSrc = fs.readFileSync(path.join(studioRoot, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /visibleTpmsBodies\s*=\s*bodies\.filter/);
  assert.match(appSrc, /tpmsBody\?\.mesh\?\.bounds\s*\?\?\s*null/);

  const panelSrc = fs.readFileSync(path.join(studioRoot, 'src/ui/TpmsLatticePanel.tsx'), 'utf8');
  assert.match(panelSrc, /stripDuplicateMeshPrefix/);

  const cmdsSrc = fs.readFileSync(path.join(studioRoot, 'src/app/controllers/session/useStudioTnpAndCommands.ts'), 'utf8');
  assert.match(cmdsSrc, /repairMesh:\s*\(\)\s*=>[\s\S]{0,3200}mesh\.repair\.noMeshTargetTitle/);

  const modelToolsSrc = fs.readFileSync(path.join(studioRoot, 'src/ui/ModelTools.tsx'), 'utf8');
  assert.match(modelToolsSrc, /barocss:design-domain-changed/);

  const carveSrc = fs.readFileSync(path.join(studioRoot, 'src/app/useAppCarveWorkflow.ts'), 'utf8');
  assert.match(carveSrc, /barocss:design-domain-changed/);
  assert.match(carveSrc, /domain !== 'mesh'[\s\S]{0,80}setTpmsLatticePanelOpen\(false\)/);

  const cssSrc = fs.readFileSync(path.join(studioRoot, 'src/ui/viewport-hud-layout.css'), 'utf8');
  assert.match(cssSrc, /\.ribbon-return-solid-group[\s\S]{0,160}background:\s*var\(--(?:studio-)?panel-solid/);
});

test('#4948 / #5680: MultiPlate3mfCard wires arrangeBuildPlates and exportMultiPlate3mf with active bed volume and EN/KO parity', async () => {
  const { arrangeBuildPlates, exportMultiPlate3mf } = await import('@barocss/cad-model/mfg');
  const { resolveActiveBedVolume, buildMultiPlateInputs } = await import('../src/ui/MultiPlate3mfCard');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');

  // 1. Active printer bed volume resolves properly & falls back to 220x220x250 mm
  assert.deepEqual(resolveActiveBedVolume(undefined, []).bedVolume, [220, 220, 250]);
  assert.deepEqual(
    resolveActiveBedVolume('mini', [{ id: 'mini', label: 'Mini 180', process: 'fdm', buildVolume: [180, 180, 180], layerHeight: 0.2, source: 'test' }]),
    { bedVolume: [180, 180, 180], printerLabel: 'Mini 180' },
  );

  // 2. Multi-part doc arranges across >1 plate when oversized relative to compact bed, flagging oversized parts explicitly
  const { commands } = await import('@barocss/cad-model/app');
  const boxCmd = commands.find(c => c.id === 'box')!;
  let doc = emptyDoc();
  const emptySel = { faces: [], edges: [], vertices: [], bodies: [] };
  doc = boxCmd.build({ doc, bodies: [], selection: emptySel }, { ...boxCmd.defaults!({ doc, bodies: [], selection: emptySel }), w: 90, d: 90, h: 20 });
  const ev1 = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev1.ok);
  doc = boxCmd.build({ doc, bodies: ev1.bodies, selection: emptySel }, { ...boxCmd.defaults!({ doc, bodies: ev1.bodies, selection: emptySel }), w: 90, d: 90, h: 20 });
  const ev2 = evaluateDoc(doc, 2, 4, false);
  assert.ok(ev2.ok);
  doc = boxCmd.build({ doc, bodies: ev2.bodies, selection: emptySel }, { ...boxCmd.defaults!({ doc, bodies: ev2.bodies, selection: emptySel }), w: 250, d: 50, h: 20 });
  const ev = evaluateDoc(doc, 3, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 3, `expected 3 box bodies, got ${ev.ok ? ev.bodies.length : ev.error.detail}`);

  const inputs = buildMultiPlateInputs(doc, ev.bodies, 'ko');
  const manifest = arrangeBuildPlates(inputs, { bedVolume: [150, 150, 100], marginMm: 5, edgeMarginMm: 5 });
  assert.equal(manifest.plateCount, 2, 'two 90x90 parts must spill onto 2 plates on a 150x150 bed');
  assert.equal(manifest.unplaceable.length, 1, '250 mm wide box must be flagged unplaceable instead of dropped');
  assert.equal(manifest.unplaceable[0]!.splitSuggested, true);

  const exported = await exportMultiPlate3mf(doc, [{ doc, bodies: ev.bodies, name: 'qa-plates' }], 'qa-plates', {
    plateMode: 'auto-layout',
    bedVolume: [150, 150, 100],
    plateMarginMm: 5,
  });
  assert.ok(!('error' in exported), 'exportMultiPlate3mf must succeed for valid multi-plate doc');
  if (!('error' in exported)) {
    assert.equal(exported.plates.length, 2);
    assert.ok(exported.plates[0]!.bytes.length > 0 && exported.plates[1]!.bytes.length > 0);
    assert.ok(exported.manifestJson.includes('unplaceable'));
  }

  // 3. ManufactureWorkspacePanel mounts MultiPlate3mfCard and mesh-lattice.json maintains EN/KO parity < 40 KB
  const mfgSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/ManufactureWorkspacePanel.tsx'), 'utf8');
  assert.match(mfgSrc, /<MultiPlate3mfCard\b/);
  const enRaw = fs.readFileSync(path.join(LOCALES_ROOT, 'en/mesh-lattice.json'), 'utf8');
  const koRaw = fs.readFileSync(path.join(LOCALES_ROOT, 'ko/mesh-lattice.json'), 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(koRaw)).sort(), Object.keys(JSON.parse(enRaw)).sort());
  assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40 * 1024 && Buffer.byteLength(koRaw, 'utf8') < 40 * 1024);
  // #1997: Consistent Korean terminology (`메시`, zero `메쉬`)
  assert.equal(koRaw.includes('메쉬'), false, 'ko/mesh-lattice.json must use 메시, never 메쉬');
});

test('#1997/#1994/#1995 Mesh Labs & SubD Labs: single-body TPMS, voxel-hollow lattice, hollow/split-bed/subd validation, and stable sliders', async () => {
  const { resolveSingleBodyTpmsLattice } = await import('../src/ui/tpmsLatticeModel');
  const { replaceInternalBodyIds } = await import('../src/ui/FeatureFailureNotice');
  const { findVoxelHollowCavityNodeIndex } = await import('../src/features/mesh/meshConversionAndHollowGuards');
  const {
    resolveHollowMaxSafeWallMm,
    validateHollowValues,
    validateSplitBedConnectorValues,
    validateSubdBoxValues,
    validateSubdFromBodyValues,
  } = await import('../src/app/gizmoSafeLimits');
  const { resolveHudQuickSliderFallbackMax } = await import('../src/ui/hudDomainGuards');
  const { DOMAIN_RIBBON_GROUPS } = await import('../src/app/designRibbonDomains');
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { commands } = await import('@barocss/cad-model/app');
  const { starterDoc } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');

  // 1. #1997: Disconnected multi-box TPMS mesh resolves into a single unified body when added to doc
  const twoBoxesPos = new Float32Array([
    0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1,
    10, 0, 0, 11, 0, 0, 11, 1, 0, 10, 1, 0, 10, 0, 1, 11, 0, 1, 11, 1, 1, 10, 1, 1,
  ]);
  const twoBoxesIdx = new Uint32Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
    8, 10, 9, 8, 11, 10, 12, 13, 14, 12, 14, 15, 8, 9, 13, 8, 13, 12, 9, 10, 14, 9, 14, 13, 10, 11, 15, 10, 15, 14, 11, 8, 12, 11, 12, 15,
  ]);
  const resolvedTpms = resolveSingleBodyTpmsLattice(
    { kind: 'gyroid', mode: 'network', cellSizeMM: 10, isoThreshold: 0.95, resolution: 6, maxOverhangDeg: 45, fallbackBoxMM: [20, 20, 20] },
    [0, 0, 0, 20, 20, 20],
    {
      kind: 'gyroid',
      mode: 'network',
      positions: twoBoxesPos,
      indices: twoBoxesIdx,
      vertexCount: 16,
      triangleCount: 24,
      estimatedVolumeFraction: 0.1,
      surfaceAreaMM2: 12,
      bounds: [0, 0, 0, 11, 1, 1],
    },
    null,
  );
  const tpmsDoc = appendTpmsLatticeToDoc(emptyDoc(), resolvedTpms.lattice, 'Unified TPMS');
  const tpmsEval = evaluateDoc(tpmsDoc, 1);
  assert.ok(tpmsEval.ok && tpmsEval.bodies.length === 1, `TPMS must evaluate to 1 single body, got ${tpmsEval.ok ? tpmsEval.bodies.length : tpmsEval.error.detail}`);
  // Metadata (bounds, surfaceAreaMM2, estimatedVolumeFraction) must reflect ONLY the retained 1×1×1 component, not stale multi-component values
  assert.deepEqual(resolvedTpms.lattice.bounds, [0, 0, 0, 1, 1, 1]);
  assert.ok(Math.abs(resolvedTpms.lattice.surfaceAreaMM2 - 6) < 1e-6, `expected retained cube area 6 mm², got ${resolvedTpms.lattice.surfaceAreaMM2}`);
  assert.ok(Math.abs(resolvedTpms.lattice.estimatedVolumeFraction - 1) < 1e-4, `expected retained cube estimatedVolumeFraction 1.0, got ${resolvedTpms.lattice.estimatedVolumeFraction}`);
  assert.equal(replaceInternalBodyIds('b7', 'ko'), '바디 8');

  // 2. #1997: Hollow (`t`, `h`, `drain`) & Split-Bed connector guards
  const start = starterDoc();
  const startEv = evaluateDoc(start, 1);
  assert.ok(startEv.ok);
  const maxWall = resolveHollowMaxSafeWallMm({ bodies: [0] }, startEv.bodies);
  assert.ok(maxWall !== null && maxWall > 0);
  assert.equal(validateHollowValues({ t: 0, h: 0.5, drain: 4 }, maxWall)?.kind, 'wallNonPositive');
  assert.equal(validateHollowValues({ t: -1, h: 0.5, drain: 4 }, maxWall)?.kind, 'wallNonPositive');
  assert.equal(validateHollowValues({ t: 999, h: 0.5, drain: 4 }, maxWall)?.kind, 'wallTooThick');
  assert.equal(validateHollowValues({ t: 2, h: 0.5, drain: 0 }, maxWall)?.kind, 'paramsInvalid');
  assert.equal(resolveHudQuickSliderFallbackMax({ cmdId: 'hollow', fieldKey: 't', curNum: 999, previewError: true }), 25);

  assert.equal(validateSplitBedConnectorValues({ d: 0, length: 20, count: 2, fit: 0.3, wall: 2 })?.fieldKey, 'd');
  assert.equal(validateSplitBedConnectorValues({ d: -1, length: 20, count: 2, fit: 0.3, wall: 2 })?.fieldKey, 'd');
  assert.equal(validateSplitBedConnectorValues({ d: 6, length: 20, count: 9, fit: 0.3, wall: 2 })?.fieldKey, 'count');
  assert.equal(validateSplitBedConnectorValues({ d: 6, length: 20, count: 2, fit: 0, wall: 2 })?.fieldKey, 'fit');
  assert.equal(validateSplitBedConnectorValues({ d: 6, length: 20, count: 2, fit: 0.3, wall: -1 })?.fieldKey, 'wall');
  assert.equal(validateSplitBedConnectorValues({ d: 6, length: 20, count: 2, fit: 0.3, wall: 2 }), null);

  // 3. #1997: Voxel-hollowed doc unlocks `lattice` strictly for the hollowed body's own lineage
  // (never borrowing a hidden/unrelated hollowed body's cavity for a separate un-hollowed solid box)
  const cavityNodeIdx = start.nodes.length;
  const diffNodeIdx = start.nodes.length + 1;
  const voxelHollowDoc = {
    ...start,
    nodes: [
      ...start.nodes,
      {
        kind: 'mesh',
        name: 'cavity',
        unit: 'mm',
        representation: 'facets',
        positions: [
          4, 4, 4, 24, 4, 4, 24, 16, 4, 4, 16, 4,
          4, 4, 14, 24, 4, 14, 24, 16, 14, 4, 16, 14,
        ],
        indices: [
          0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4,
          1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
        ],
      },
      { kind: 'difference', parent: { node: start.nodes.length - 1, side: 'solid' }, tool: { node: cavityNodeIdx, side: 'solid' } },
    ],
  } as unknown as ReturnType<typeof emptyDoc>;
  assert.equal(findVoxelHollowCavityNodeIndex(voxelHollowDoc.nodes, diffNodeIdx), cavityNodeIdx);
  assert.equal(findVoxelHollowCavityNodeIndex(voxelHollowDoc.nodes, 1), -1);
  const latticeCmd = resolveStudioCommand(commands.find(c => c.id === 'lattice')!);
  const hollowedBodyMock = { ...startEv.bodies[0]!, ref: { node: diffNodeIdx, side: 'solid' as const } };
  const latticeCtx: Ctx = { doc: voxelHollowDoc, bodies: [hollowedBodyMock], selection: { bodies: [0], faces: [], edges: [] } };
  assert.equal(latticeCmd.available(latticeCtx).ok, true, 'voxel-hollowed body must unlock lattice along its own lineage');
  const withLatticeDoc = latticeCmd.build!(latticeCtx, { kind: 'gyroid', cell: 8, thickness: 0.6, h: 1.5 });
  const latticeNode = withLatticeDoc.nodes[withLatticeDoc.nodes.length - 1];
  assert.equal(latticeNode?.kind, 'mesh');
  assert.equal(latticeNode?.name, 'lattice');

  // Multi-body isolation: hidden hollowed Body A + unrelated un-hollowed solid Box B -> lattice MUST refuse Box B
  const boxCmd = commands.find(c => c.id === 'box')!;
  const multiBodyDocBase = boxCmd.build!(
    { doc: voxelHollowDoc, bodies: [hollowedBodyMock], selection: { bodies: [], faces: [], edges: [] } },
    { ...boxCmd.defaults!({ doc: voxelHollowDoc, bodies: [hollowedBodyMock], selection: { bodies: [], faces: [], edges: [] } }), w: 20, d: 20, h: 20, x: 80, y: 0, z: 0 },
  );
  const multiBodyDoc = {
    ...multiBodyDocBase,
    bodies: { ...(multiBodyDocBase.bodies ?? {}), [hollowedBodyMock.key]: { hidden: true } },
  };
  const unrelatedBoxNodeIdx = multiBodyDoc.nodes.length - 1;
  assert.equal(findVoxelHollowCavityNodeIndex(multiBodyDoc.nodes, unrelatedBoxNodeIdx), -1, 'unrelated box must not inherit Body A cavity');
  const unrelatedBoxBody = { ...startEv.bodies[0]!, key: 'b_unrelated_box', ref: { node: unrelatedBoxNodeIdx, side: 'solid' as const } };
  const multiCtx: Ctx = {
    doc: multiBodyDoc,
    bodies: [hollowedBodyMock, unrelatedBoxBody],
    selection: { bodies: [1], faces: [], edges: [] },
  };
  assert.equal(latticeCmd.available(multiCtx).ok, false, 'lattice must refuse unrelated un-hollowed Box B when Body A is hidden');
  assert.throws(() => latticeCmd.build!(multiCtx, { kind: 'gyroid', cell: 8, thickness: 0.6, h: 1.5 }));

  // 4. #1994: Mesh Labs Reverse ribbon exposes `decimate` (`단순화`) directly alongside `mesh-repair`
  const reverseGroup = DOMAIN_RIBBON_GROUPS.mesh.find(g => g.label === 'Reverse');
  assert.ok(reverseGroup?.items?.includes('decimate'), 'Mesh Labs Reverse ribbon must expose decimate directly');

  // 5. #1995: SubD `spansPerFace` validation, source solid auto-hide, and stable SubD Box slider caps
  assert.equal(validateSubdFromBodyValues({ spansPerFace: 0, creaseAngleDeg: 30 })?.kind, 'spansPerFace');
  assert.equal(validateSubdFromBodyValues({ spansPerFace: -1, creaseAngleDeg: 30 })?.kind, 'spansPerFace');
  assert.equal(validateSubdFromBodyValues({ spansPerFace: 2, creaseAngleDeg: 30 }), null);
  const subdFromBodyCmd = resolveStudioCommand(commands.find(c => c.id === 'subd-from-body')!);
  const sfbCtx: Ctx = { doc: start, bodies: startEv.bodies, selection: { bodies: [0], faces: [], edges: [] } };
  assert.throws(() => subdFromBodyCmd.build!(sfbCtx, { spansPerFace: 0, creaseAngleDeg: 30 }));
  assert.throws(() => subdFromBodyCmd.build!(sfbCtx, { spansPerFace: -1, creaseAngleDeg: 30 }));
  const subdConverted = subdFromBodyCmd.build!(sfbCtx, { spansPerFace: 2, creaseAngleDeg: 30 });
  assert.equal(subdConverted.bodies?.[startEv.bodies[0]!.key]?.hidden, true, 'Solid → SubD must hide original solid to prevent Z-fighting');

  assert.equal(validateSubdBoxValues({ w: -1, d: 20, h: 16 })?.kind, 'dimensions');
  assert.equal(validateSubdBoxValues({ w: 30, d: 20, h: 99999 })?.kind, 'dimensionsMax');
  assert.equal(resolveHudQuickSliderFallbackMax({ cmdId: 'subd-box', fieldKey: 'w', curNum: -1, previewError: true, defaultNum: 30 }), 75);
  assert.equal(resolveHudQuickSliderFallbackMax({ cmdId: 'subd-box', fieldKey: 'h', curNum: 99999, previewError: true, defaultNum: 16 }), 40);
});
