import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { DesignPluginsPanel } from '../src/ui/DesignPluginsPanel';
import { ModelTools } from '../src/ui/ModelTools';
import {
  appendMeshPayloadToDoc,
  appendMoldToolingToDoc,
  clampConvergentParams,
  clampMoldSplitParams,
  clampVCarveParams,
  excludeMoldToolingNodes,
  isMoldToolingNode,
  runConvergentMeshWorkflow,
  runMoldToolingSplitWorkflow,
  runVCarveTextWorkflow,
} from '../src/ui/designPluginsModel';

const LOCALES_ROOT = path.resolve(process.cwd(), 'src/i18n/locales');

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
}

function makeBoxDoc() {
  const doc = starterDoc();
  const evaluated = evaluateDoc(doc, 0);
  const body = evaluated.bodies[0];
  assert.ok(body, 'expected evaluated box body');
  return { doc, evaluated, body };
}

test('Convergent Mesh workflow executes real meshToBrep and applyConvergentMeshFeature ops', () => {
  const { body } = makeBoxDoc();

  // Disabled-reason when no body selected
  const noBody = runConvergentMeshWorkflow(null);
  assert.equal(noBody.valid, false);
  assert.equal(noBody.disabledReason, 'noBody');

  // 1. meshToBrep
  const toBrep = runConvergentMeshWorkflow(body, {
    op: 'mesh-to-brep',
    distanceToleranceMM: 0.05,
    normalAngleDeg: 18,
  });
  assert.equal(toBrep.valid, true, `meshToBrep failed: ${toBrep.error}`);
  assert.ok(toBrep.meshToBrepResult, 'expected meshToBrepResult');
  assert.ok(toBrep.meshToBrepResult.regions.length >= 6, 'expected >= 6 planar regions for box');
  assert.ok(toBrep.outputMesh && toBrep.outputMesh.triangleCount > 0);

  // 2. cylindrical-hole
  const hole = runConvergentMeshWorkflow(body, {
    op: 'cylindrical-hole',
    featureRadiusMM: 4,
    featureDepthOrHeightMM: 10,
  });
  assert.equal(hole.valid, true, `cylindrical-hole failed: ${hole.error}`);
  assert.ok(hole.featureResult, 'expected featureResult for cylindrical-hole');
  assert.ok(hole.featureResult.analyticFaceGroupCount >= 1);
  assert.ok(hole.outputMesh && hole.outputMesh.triangleCount > 0);

  // 3. mounting-boss
  const boss = runConvergentMeshWorkflow(body, {
    op: 'mounting-boss',
    featureRadiusMM: 5,
    featureDepthOrHeightMM: 6,
  });
  assert.equal(boss.valid, true, `mounting-boss failed: ${boss.error}`);
  assert.ok(boss.featureResult);
  assert.ok(boss.outputMesh && boss.outputMesh.triangleCount > 0);

  // 4. datum-plane-cut
  const cut = runConvergentMeshWorkflow(body, {
    op: 'datum-plane-cut',
    cutOffsetZMM: 2,
  });
  assert.equal(cut.valid, true, `datum-plane-cut failed: ${cut.error}`);
  assert.ok(cut.featureResult);
  assert.ok(cut.outputMesh && cut.outputMesh.triangleCount > 0);
});

test('Mold & Plastics workflow executes real buildMoldToolingSplit and enforces solid prerequisite', () => {
  const { doc, body } = makeBoxDoc();

  // Disabled-reason when no body selected
  const noBody = runMoldToolingSplitWorkflow(doc, null);
  assert.equal(noBody.valid, false);
  assert.equal(noBody.disabledReason, 'noBody');

  // Disabled-reason when selected body has no B-Rep solid (e.g. facet mesh not in partBreps)
  const fakeMeshBody = { ...body, key: 'nonexistent_mesh_body' };
  const noSolid = runMoldToolingSplitWorkflow(doc, fakeMeshBody);
  assert.equal(noSolid.valid, false);
  assert.equal(noSolid.disabledReason, 'noSolid');

  // Real buildMoldToolingSplit
  const splitRes = runMoldToolingSplitWorkflow(doc, body, {
    pullAxis: '+Z',
    partingMode: 'radiated',
    minDraftAngleDeg: 1.5,
    moldBlockPaddingMM: 10,
    partingOffsetMM: 0,
  });
  assert.equal(splitRes.valid, true, `mold split failed: ${splitRes.error}`);
  assert.ok(splitRes.split, 'expected MoldToolingSplitResult');
  assert.ok(splitRes.faceCounts, 'expected faceCounts');
  assert.ok(splitRes.split.volumesMM3.cavitySolid > 0, 'expected positive cavity solid volume');
  assert.ok(splitRes.split.volumesMM3.coreSolid > 0, 'expected positive core solid volume');
  assert.equal(splitRes.split.strictValid.cavity, true);
  assert.equal(splitRes.split.strictValid.core, true);
  assert.ok(splitRes.cavityMesh && splitRes.cavityMesh.triangleCount > 0);
  assert.ok(splitRes.coreMesh && splitRes.coreMesh.triangleCount > 0);

  // Undoable StudioDoc insertion (single transition adds Cavity + Core)
  const prevLen = doc.nodes.length;
  const nextDoc = appendMoldToolingToDoc(doc, splitRes.cavityMesh, splitRes.coreMesh, 'TestHousing');
  assert.equal(doc.nodes.length, prevLen, 'original doc must remain immutable for undo');
  assert.equal(nextDoc.nodes.length, prevLen + 2);
  assert.equal(nextDoc.nodes[prevLen]?.kind, 'mesh');
  assert.equal(nextDoc.nodes[prevLen]?.name, 'TestHousing Cavity');
  assert.equal(nextDoc.nodes[prevLen + 1]?.kind, 'mesh');
  assert.equal(nextDoc.nodes[prevLen + 1]?.name, 'TestHousing Core');
});

test('V-Carve & Text workflow executes real buildMedialAxisVCarve and explodeTextContours/extrudeExplodedText', () => {
  // Disabled-reason when text is empty
  const empty = runVCarveTextWorkflow({ text: '   ' });
  assert.equal(empty.valid, false);
  assert.equal(empty.disabledReason, 'emptyText');

  // 1. Medial-axis V-carve mode
  const vcarve = runVCarveTextWorkflow({
    mode: 'vcarve',
    text: 'CAD',
    heightMM: 14,
    vBitAngleDeg: 90,
    maxDepthMM: 3,
    zOffsetMM: 20,
  });
  assert.equal(vcarve.valid, true, `vcarve failed: ${vcarve.error}`);
  assert.equal(vcarve.contours2D.length, 3);
  assert.ok(vcarve.medialSpine.length > 0, 'expected medial spine nodes');
  assert.ok(vcarve.maxCarveDepthMM > 0, 'expected positive carve depth');
  assert.ok(vcarve.outputMesh && vcarve.outputMesh.triangleCount > 0);
  for (const val of vcarve.outputMesh.positions) {
    assert.equal(Number.isFinite(val), true, 'vcarve mesh position must be finite');
  }

  // 2. Exploded 3D Text extrude mode
  const extruded = runVCarveTextWorkflow({
    mode: 'extrude',
    text: 'HI',
    heightMM: 12,
    maxDepthMM: 4,
    zOffsetMM: 0,
  });
  assert.equal(extruded.valid, true, `extrude text failed: ${extruded.error}`);
  assert.ok(extruded.componentCount >= 2);
  assert.ok(extruded.cubicCurveCount > 0);
  assert.equal(extruded.strictValid, true);
  assert.ok(extruded.outputMesh && extruded.outputMesh.triangleCount > 0);

  // Undoable StudioDoc append
  const baseDoc = emptyDoc();
  const nextDoc = appendMeshPayloadToDoc(baseDoc, vcarve.outputMesh, 'V-Carve "CAD"');
  assert.equal(baseDoc.nodes.length, 0);
  assert.equal(nextDoc.nodes.length, 1);
  assert.equal(nextDoc.nodes[0]?.kind, 'mesh');
  assert.equal(nextDoc.nodes[0]?.name, 'V-Carve "CAD"');
});

test('parameter clampers sanitize non-finite and out-of-range inputs', () => {
  const c = clampConvergentParams({
    distanceToleranceMM: -1,
    normalAngleDeg: Number.NaN,
    featureRadiusMM: 999,
  });
  assert.equal(c.distanceToleranceMM, 0.005);
  assert.equal(c.normalAngleDeg, 18);
  assert.equal(c.featureRadiusMM, 100);

  const m = clampMoldSplitParams({
    minDraftAngleDeg: 0,
    moldBlockPaddingMM: 500,
    partingOffsetMM: Number.POSITIVE_INFINITY,
  });
  assert.equal(m.minDraftAngleDeg, 0.5);
  assert.equal(m.moldBlockPaddingMM, 100);
  assert.equal(m.partingOffsetMM, 0);

  const v = clampVCarveParams({
    heightMM: 1,
    vBitAngleDeg: 200,
    maxDepthMM: Number.NaN,
  });
  assert.equal(v.heightMM, 4);
  assert.equal(v.vBitAngleDeg, 150);
  assert.equal(v.maxDepthMM, 3);
});

test('DesignPluginsPanel and Design Mesh/Plastic ribbons SSR render cleanly in EN & KO without raw HTML selects', () => {
  const { doc, evaluated, body } = makeBoxDoc();

  // Disabled-reason SSR (no body selected on convergent & mold tabs)
  const enDisabledHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(DesignPluginsPanel, {
        doc,
        activeTab: 'mold',
        selectedBody: null,
        onCommitDoc: () => true,
        onClose: () => {},
      }),
    ),
  );
  assert.ok(enDisabledHtml.includes('data-design-plugins-panel="true"'));
  assert.ok(enDisabledHtml.includes('data-design-plugin-disabled="noBody"'));
  assert.ok(enDisabledHtml.includes('Select a mesh or solid body'));

  // Active SSR on all 3 tabs (EN + KO)
  const enVcarveHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(DesignPluginsPanel, {
        doc,
        activeTab: 'vcarve',
        selectedBody: body,
        selectedBodyName: 'TestHousing',
        onCommitDoc: () => true,
        onClose: () => {},
      }),
    ),
  );
  assert.ok(enVcarveHtml.includes('data-vcarve-preview="true"'));
  assert.ok(enVcarveHtml.includes('Kernel Design Plugins'));
  assert.ok(enVcarveHtml.includes('Target: TestHousing'));

  const koConvHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(DesignPluginsPanel, {
        doc,
        activeTab: 'convergent',
        selectedBody: body,
        selectedBodyName: 'TestHousing',
        onCommitDoc: () => true,
        onClose: () => {},
      }),
    ),
  );
  assert.ok(koConvHtml.includes('커널 설계 플러그인'));
  assert.ok(koConvHtml.includes('컨버전트 진단'));

  // Source hygiene: zero raw <select>/<textarea>/<details>
  const panelSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/ui/DesignPluginsPanel.tsx'),
    'utf8',
  );
  assert.equal(/<select[\s>]/.test(panelSource), false, 'must not use raw <select>');
  assert.equal(/<textarea[\s>]/.test(panelSource), false, 'must not use raw <textarea>');
  assert.equal(/<details[\s>]/.test(panelSource), false, 'must not use raw <details>');

  // Ribbon entry points in Mesh and Plastic domains
  const ctx: Ctx = {
    doc,
    bodies: evaluated.bodies,
    selection: { bodies: [0], faces: [], edges: [] },
  };
  const sharedRibbonProps = {
    workspace: 'Design' as const,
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
      active: new Set(['mesh', 'plastic'] as const),
      toggle: () => {},
    },
    designPluginsAction: {
      activeTab: null,
      onOpen: () => {},
    },
  };

  const meshRibbonHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ModelTools, { ...sharedRibbonProps, initialDomain: 'mesh' }),
    ),
  );
  assert.ok(meshRibbonHtml.includes('data-ribbon-convergent-mesh="true"'));
  assert.ok(meshRibbonHtml.includes('컨버전트'));

  const plasticRibbonHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ModelTools, { ...sharedRibbonProps, initialDomain: 'plastic' }),
    ),
  );
  assert.ok(plasticRibbonHtml.includes('data-ribbon-mold-plastics="true"'));
  assert.ok(plasticRibbonHtml.includes('금형 분할'));
  assert.ok(plasticRibbonHtml.includes('data-ribbon-vcarve-text="true"'));
  assert.ok(plasticRibbonHtml.includes('V-카빙'));
});

test('design-plugins.json EN/KO shards have 100% key and placeholder parity and stay under 40 KB', () => {
  const enPath = path.join(LOCALES_ROOT, 'en', 'design-plugins.json');
  const koPath = path.join(LOCALES_ROOT, 'ko', 'design-plugins.json');

  const enStat = fs.statSync(enPath);
  const koStat = fs.statSync(koPath);
  assert.ok(enStat.size < 40_000, `en/design-plugins.json exceeds 40 KB (${enStat.size})`);
  assert.ok(koStat.size < 40_000, `ko/design-plugins.json exceeds 40 KB (${koStat.size})`);

  const en = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;

  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(koKeys, enKeys, 'EN and KO design-plugins.json keys must match 100%');

  for (const key of enKeys) {
    assert.ok(en[key].trim().length > 0, `empty EN string for ${key}`);
    assert.ok(ko[key].trim().length > 0, `empty KO string for ${key}`);
    assert.deepEqual(
      extractPlaceholders(ko[key]),
      extractPlaceholders(en[key]),
      `placeholder mismatch for ${key}`,
    );
  }
});

test('#1404 appendMoldToolingToDoc names Core & Cavity bodies using localized suffixes instead of raw bN IDs', () => {
  const dummyMesh = {
    positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
    indices: new Uint32Array([0, 1, 2]),
    triangleCount: 1,
  };
  const nextDoc = appendMoldToolingToDoc(emptyDoc(), dummyMesh as never, dummyMesh as never, '박스', {
    cavity: '캐비티',
    core: '코어',
  });
  assert.equal(nextDoc.nodes.length, 2);
  assert.equal((nextDoc.nodes[0] as { name?: string }).name, '박스 · 캐비티');
  assert.equal((nextDoc.nodes[1] as { name?: string }).name, '박스 · 코어');

  // Re-inserting replaces existing cavity/core nodes in place instead of stacking duplicates (#1779)
  const replacedDoc = appendMoldToolingToDoc(nextDoc, dummyMesh as never, dummyMesh as never, '박스', {
    cavity: '캐비티',
    core: '코어',
  });
  assert.equal(replacedDoc.nodes.length, 2, 're-inserting core/cavity must replace in place, not duplicate');
  assert.equal(isMoldToolingNode(replacedDoc.nodes[0]!), true);
  assert.equal(isMoldToolingNode(replacedDoc.nodes[1]!), true);

  // excludeMoldToolingNodes suppresses inserted mold halves so Manufacture -> Mould ignores them (#1779)
  const filtered = excludeMoldToolingNodes(replacedDoc);
  assert.equal(filtered.nodes[0]?.suppressed, true);
  assert.equal(filtered.nodes[1]?.suppressed, true);
});

test('#1779: partingOffsetMM is continuous from base parting plane, flags out-of-bounds, and MOLD_SPLIT_COMMAND is in Ctrl+K', async () => {
  const { doc, body } = makeBoxDoc();
  const res0 = runMoldToolingSplitWorkflow(doc, body, { partingOffsetMM: 0 });
  const res2 = runMoldToolingSplitWorkflow(doc, body, { partingOffsetMM: 2 });
  const res50 = runMoldToolingSplitWorkflow(doc, body, { partingOffsetMM: 50 });
  assert.equal(res0.valid, true);
  assert.equal(res2.valid, true);
  assert.equal(res50.valid, true);
  const z0 = res0.split!.partingLine.partingZ;
  const z2 = res2.split!.partingLine.partingZ;
  assert.ok(Math.abs((z2 - z0) - 2) < 1e-3, `expected continuous +2 mm shift from ${z0}, got ${z2}`);
  assert.equal(res0.partingOffsetOutOfBounds, false);
  assert.equal(res50.partingOffsetOutOfBounds, true);

  const { MOLD_SPLIT_COMMAND, PALETTE_EXTRA } = await import('../src/app/studioConstants');
  const entry = PALETTE_EXTRA.find(c => c.id === MOLD_SPLIT_COMMAND.id);
  assert.ok(entry, 'MOLD_SPLIT_COMMAND must be registered in PALETTE_EXTRA');
  assert.ok(entry.keywords?.includes('금형 분할'), 'must match Korean search "금형 분할"');
  assert.ok(entry.keywords?.toLowerCase().includes('mold'), 'must match English search "Mold"');
});

test('#1781 convergent mesh-to-brep appends exact base-feature B-Rep solid without duplicate Mesh prefix and detects out-of-range inputs', async () => {
  const {
    appendBrepSolidToDoc,
    findConvergentOutOfRangeIssues,
    stripDuplicateMeshPrefix,
    CONVERGENT_DEFAULTS,
  } = await import('../src/ui/designPluginsModel.ts');
  const { localizePrereqReason } = await import('../src/app/commandPrereq.ts');

  assert.equal(stripDuplicateMeshPrefix('Mesh Mesh Box Mesh 1'), 'Box Mesh 1');
  assert.equal(stripDuplicateMeshPrefix('Mesh Cylinder 2'), 'Cylinder 2');
  assert.equal(stripDuplicateMeshPrefix('Housing'), 'Housing');

  const { doc: boxDoc, body } = makeBoxDoc();
  const conv = runConvergentMeshWorkflow(body, { op: 'mesh-to-brep' });
  assert.equal(conv.valid, true);
  assert.ok(conv.meshToBrepResult?.brep, 'meshToBrepResult.brep must be present');

  const nextDoc = appendBrepSolidToDoc(boxDoc, conv.meshToBrepResult!.brep, 'Mesh Mesh Box Mesh 1 (메시 → B-Rep 변환)');
  const added = nextDoc.nodes[nextDoc.nodes.length - 1];
  assert.equal(added?.kind, 'base-feature', 'mesh-to-brep must append a base-feature B-Rep solid, not a faceted mesh');
  assert.equal((added as { name?: string }).name, 'Box Mesh 1 (메시 → B-Rep 변환)');

  const holeIssues = findConvergentOutOfRangeIssues({
    ...CONVERGENT_DEFAULTS,
    op: 'cylindrical-hole',
    featureDepthOrHeightMM: -5,
  });
  assert.equal(holeIssues.length, 1);
  assert.equal(holeIssues[0]?.field, 'featureDepthOrHeightMM');
  assert.equal(holeIssues[0]?.clamped, 0.5);

  const angleIssues = findConvergentOutOfRangeIssues({
    ...CONVERGENT_DEFAULTS,
    op: 'mesh-to-brep',
    normalAngleDeg: 90,
  });
  assert.equal(angleIssues.length, 1);
  assert.equal(angleIssues[0]?.field, 'normalAngleDeg');
  assert.equal(angleIssues[0]?.clamped, 45);

  const koNotFlat = localizePrereqReason(
    'The selected face is not flat. Select a flat face facing ±X, ±Y or ±Z instead.',
    'ko',
  );
  assert.ok(koNotFlat.includes('평면이 아닙니다'), `expected Korean translation, got: ${koNotFlat}`);
});
