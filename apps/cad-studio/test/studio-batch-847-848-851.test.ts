import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  computeVCarveCutWidthMm,
  formatVCarvePlanJson,
  listVCarveTextSources,
  planVCarveFromText,
} from '../src/cam/vcarveFlow';
import {
  checkMeshDiagnosisEligibility,
  checkMeshToSolidEligibility,
} from '../src/mesh/convergentMeshFlow';
import {
  buildPluginCatalogFromPlugins,
  buildPluginNodeInsertPayload,
  filterPluginNodeCatalog,
  groupPluginCatalogByPack,
  humanizePluginNodeKind,
} from '../src/plugins/pluginNodeCatalog';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');

function loadDomainJson(lang: 'en' | 'ko', file: string): Record<string, string> {
  return JSON.parse(
    readFileSync(resolve(STUDIO_ROOT, 'src/i18n/locales', lang, file), 'utf8'),
  ) as Record<string, string>;
}

describe('Studio P2 batch helpers & UI wiring (#847, #848, #851)', () => {
  it('#847: planVCarveFromText returns i18n error keys and builds export-ready plans', () => {
    assert.equal(computeVCarveCutWidthMm(2, 90), 4);
    const bad = planVCarveFromText({
      sourceTextNodeId: 'txt-1',
      explodedContourCount: 0,
      bitAngleDeg: 60,
      maxDepthMm: 1.5,
      feedRateMmMin: 0,
    });
    assert.equal(bad.ok, false);
    if (bad.ok) return;
    assert.deepEqual(
      bad.errors.map(err => err.key),
      ['cam.vcarve.error.explodeRequired', 'cam.vcarve.error.invalidFeedRate'],
    );

    const ok = planVCarveFromText({
      sourceTextNodeId: 'txt-1',
      explodedContourCount: 4,
      bitAngleDeg: 90,
      maxDepthMm: 2,
    });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.plan.maxCutWidthMm, 4);
    assert.equal(ok.plan.exportReady, true);
    assert.match(formatVCarvePlanJson(ok.plan), /"barocss\.vcarve-plan\.v1"/);

    const sources = listVCarveTextSources({
      version: 1,
      nodes: [
        { id: 't1', kind: 'text', text: 'BAROCSS' },
        { id: 's1', kind: 'sketch', texts: [{ text: 'LOGO' }], shapes: [{}, {}] },
      ],
    } as unknown as StudioDoc);
    assert.equal(sources.length, 2);
    assert.equal(sources[1]?.contourCount, 2);
  });

  it('#848: checkMeshToSolidEligibility and diagnosis bridge return i18n reason keys', () => {
    const valid = checkMeshToSolidEligibility({
      bodyId: 'scan-1',
      triangleCount: 240,
      isWatertight: true,
      nonManifoldEdgeCount: 0,
    });
    assert.equal(valid.ok, true);
    if (!valid.ok) return;
    assert.equal(valid.featureKind, 'convergent-solid');

    const invalid = checkMeshDiagnosisEligibility('scan-2', {
      triangles: 2,
      closed: false,
      nonManifoldEdges: 3,
      degenerate: 1,
      duplicates: 2,
    });
    assert.equal(invalid.ok, false);
    if (invalid.ok) return;
    assert.deepEqual(
      invalid.reasons.map(r => r.key),
      [
        'mesh.convert.error.tooFewTriangles',
        'mesh.convert.error.notWatertight',
        'mesh.convert.error.nonManifoldEdges',
        'mesh.convert.error.degenerateTriangles',
      ],
    );
    assert.equal(invalid.reasons[2]?.params?.count, 3);
    assert.equal(invalid.reasons[3]?.params?.count, 3);
  });

  it('#851: pluginNodeCatalog builds from official packs, filters, groups, and prepares payloads', () => {
    assert.equal(humanizePluginNodeKind('part-hex-bolt'), 'Hex Bolt');
    const entries = buildPluginCatalogFromPlugins([
      { id: 'com.barocss.cad-frames', contributes: { nodes: [{ kind: 'frame-beam' }] } },
      { id: 'com.barocss.cad-sheet', contributes: { nodes: [{ kind: 'sheet-flange' }] } },
      { id: 'com.barocss.cad-parts', contributes: { nodes: [{ kind: 'part-hex-bolt' }] } },
    ]);
    assert.equal(entries.length, 3);
    assert.equal(filterPluginNodeCatalog(entries, { pack: 'parts' }).length, 1);
    assert.equal(filterPluginNodeCatalog(entries, { query: 'flange' })[0]?.id, 'sheet-flange');

    const grouped = groupPluginCatalogByPack(entries);
    assert.equal(grouped.frames.length, 1);
    assert.equal(grouped.sheet.length, 1);
    assert.equal(grouped.parts.length, 1);

    const payload = buildPluginNodeInsertPayload(entries[2]!, { length: 30 });
    assert.equal(payload.nodeKind, 'part-hex-bolt');
    assert.equal(payload.params.length, 30);
    assert.equal(payload.openInspector, true);
  });

  it('maintains EN/KO i18n parity across modified split domain JSON files', () => {
    for (const file of ['mfg-export.json', 'modeling.json', 'assemble.json']) {
      const enKeys = Object.keys(loadDomainJson('en', file)).sort();
      const koKeys = Object.keys(loadDomainJson('ko', file)).sort();
      assert.deepEqual(enKeys, koKeys, `EN/KO mismatch in ${file}`);
    }
  });

  it('wires all 3 helpers into live Studio UI panels', () => {
    const mfg = readFileSync(resolve(STUDIO_ROOT, 'src/ui/ManufactureWorkspacePanel.tsx'), 'utf8');
    const meshRepair = readFileSync(resolve(STUDIO_ROOT, 'src/ui/MeshRepairPanel.tsx'), 'utf8');
    const library = readFileSync(resolve(STUDIO_ROOT, 'src/ui/LibraryPanel.tsx'), 'utf8');
    assert.match(mfg, /VCarvePlannerCard/);
    assert.match(meshRepair, /checkMeshDiagnosisEligibility/);
    assert.match(library, /PluginNodeCatalogSection/);
  });
});
