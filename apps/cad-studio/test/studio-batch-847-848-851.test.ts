import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeVCarveCutWidthMm, planVCarveFromText } from '../src/cam/vcarveFlow';
import { checkMeshToSolidEligibility } from '../src/mesh/convergentMeshFlow';
import {
  buildPluginNodeInsertPayload,
  filterPluginNodeCatalog,
  groupPluginCatalogByPack,
} from '../src/plugins/pluginNodeCatalog';

describe('Studio P2 batch helpers (#847, #848, #851)', () => {
  it('#847: planVCarveFromText validates text contours and computes analytic V-bit cut width', () => {
    assert.equal(computeVCarveCutWidthMm(2, 90), 4);
    const bad = planVCarveFromText({
      sourceTextNodeId: 'txt-1',
      explodedContourCount: 0,
      bitAngleDeg: 60,
      maxDepthMm: 1.5,
    });
    assert.equal(bad.ok, false);
    if (bad.ok) return;
    assert.match(bad.errors[0] ?? '', /Explode the text/);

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
  });

  it('#848: checkMeshToSolidEligibility accepts watertight manifold meshes and explains failures', () => {
    const valid = checkMeshToSolidEligibility({
      bodyId: 'scan-1',
      triangleCount: 240,
      isWatertight: true,
      nonManifoldEdgeCount: 0,
    });
    assert.equal(valid.ok, true);
    if (!valid.ok) return;
    assert.equal(valid.featureKind, 'convergent-solid');

    const invalid = checkMeshToSolidEligibility({
      bodyId: 'scan-2',
      triangleCount: 2,
      isWatertight: false,
      nonManifoldEdgeCount: 3,
      degenerateTriangleCount: 1,
    });
    assert.equal(invalid.ok, false);
    if (invalid.ok) return;
    assert.equal(invalid.reasons.length, 4);
  });

  it('#851: pluginNodeCatalog filters, groups by pack, and creates inspector-ready insert payloads', () => {
    const entries = [
      { id: 'frame-beam', pack: 'frames' as const, label: 'I-Beam Profile', category: 'Structural', defaultParams: { length: 100 } },
      { id: 'sheet-flange', pack: 'sheet' as const, label: 'Edge Flange', category: 'Bends', defaultParams: { angle: 90 } },
      { id: 'part-hex-bolt', pack: 'parts' as const, label: 'Hex Bolt M6', category: 'Fasteners', defaultParams: { length: 20 } },
    ];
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
});
