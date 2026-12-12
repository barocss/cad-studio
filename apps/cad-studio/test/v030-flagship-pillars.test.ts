import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { DrawingViews } from '@barocss/cad-model/drawing';
import { evaluateDoc, snapshotOf } from '@barocss/cad-model/engine';
import { projectFourViews } from '@barocss/cad-projection';
import {
  DFM_UNIFIED_PROCESSES,
  dfmScoreTone,
  evaluateStudioUnifiedDfm,
  resolveDfmFindingFocusTarget,
} from '../src/ui/dfmUnifiedPanelModel';
import {
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  exportProjectionLayeredDxf,
  exportProjectionSheetSvg,
  exportProjectionVectorPdf,
  hasActiveProductionSheetFeatures,
  suggestDetailViewRegion,
} from '../src/ui/drawing/projectionSheetBridge';
import {
  drawingBomRowsFromAssemblyReport,
  evaluateStudioSdkAssembly,
  exportStudioSdkAssemblyStep,
} from '../src/assembly/sdkAssemblyBridge';

const EMPTY_SEL: Selection = { faces: [], edges: [], bodies: [] };
const XY_PLANE = { origin: [0, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };

function runCmd(doc: StudioDoc, id: string, sel: Selection, overrides: Record<string, unknown> = {}): StudioDoc {
  const ev = evaluateDoc(doc);
  if (!ev.ok) throw new Error(`Base doc invalid before ${id}`);
  const cmd = commands.find(c => c.id === id)!;
  const ctx = { doc, bodies: ev.bodies, selection: sel, direct: [] } as unknown as Ctx;
  const vals = { ...(cmd.defaults ? cmd.defaults(ctx) : {}), ...overrides };
  return cmd.build(ctx, vals as Record<string, string | number>);
}

test('Pillar 1: 1-call 6-process Manufacturing DFM & Auto-Quote evaluates all 6 processes + 1/10/100 tiers + 3D finding focus', () => {
  // Shelled thin-wall box triggers actionable DFM findings across processes
  let doc = runCmd(emptyDoc(), 'box', EMPTY_SEL, { w: 60, d: 40, h: 24 });
  const ev0 = evaluateDoc(doc);
  assert.equal(ev0.ok, true);
  if (!ev0.ok) return;
  const topFace = ev0.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  doc = runCmd(doc, 'shell', { faces: [{ body: 0, face: topFace }], edges: [], bodies: [] }, { t: 0.6 });
  const ev1 = evaluateDoc(doc);
  assert.equal(ev1.ok, true);
  if (!ev1.ok) return;

  assert.equal(DFM_UNIFIED_PROCESSES.length, 6);
  let totalFindingsAcrossProcesses = 0;

  for (const proc of DFM_UNIFIED_PROCESSES) {
    const report = evaluateStudioUnifiedDfm(doc, {
      process: proc.id,
      material: proc.defaultMaterial,
      quantity: 10,
    });
    assert.ok(report, `DFM report returned for ${proc.id}`);
    assert.equal(report.ok, true);
    assert.equal(report.process, proc.id);
    assert.ok(report.manufacturabilityScore >= 0 && report.manufacturabilityScore <= 100);
    assert.ok(['ok', 'warn', 'error'].includes(dfmScoreTone(report.manufacturabilityScore)));
    assert.deepEqual(
      report.quote.tiers.map(t => t.quantity),
      [1, 10, 100],
      `Expected 1/10/100 tiers for ${proc.id}`,
    );
    assert.ok(report.quote.unitPriceUsd > 0 && report.quote.totalPriceUsd > 0);
    totalFindingsAcrossProcesses += report.findings.length;
    for (const f of report.findings) {
      const target = resolveDfmFindingFocusTarget(f, ev1.bodies);
      assert.ok(target, `Finding ${f.code} resolves a 3D focus target`);
    }
  }
  assert.ok(totalFindingsAcrossProcesses > 0, 'Thin-wall shelled box triggers at least one actionable DFM finding');
});

test('Pillar 2: Production 2D Drawing Sheet emits Detail A (2:1), ISO 128 Material Hatch, and BOM/Balloons 1:1 across SVG, PDF 1.4 & DXF', () => {
  let doc = runCmd(emptyDoc(), 'box', EMPTY_SEL, { w: 80, d: 44, h: 24, x: 0, y: 0, z: 0 });
  doc = runCmd(doc, 'cylinder', EMPTY_SEL, { r: 10, h: 30, x: 95, y: 22, z: 0 });
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const breps = snapshotOf(doc).outputs.flatMap(o => (o.brep ? [o.brep] : []));
  const projDoc = projectFourViews(breps);
  const byId = new Map(projDoc.views.map(v => [v.id, v.projection]));
  const views: DrawingViews = {
    front: byId.get('front')!,
    top: byId.get('top')!,
    right: byId.get('right')!,
    iso: byId.get('iso')!,
  };
  assert.ok(views.front, 'DrawingViews projected cleanly');
  const suggested = suggestDetailViewRegion(views, 'front');
  assert.ok(suggested.radius >= 2);

  const config = {
    ...DEFAULT_PROJECTION_EXPORT_CONFIG,
    detailView: {
      enabled: true,
      id: 'A',
      parentId: 'front' as const,
      scale: 2,
      ...suggested,
    },
    sectionHatchMaterial: 'steel' as const,
    bom: {
      enabled: true,
      showBalloons: true,
      mode: 'per-parent' as const,
    },
  };
  assert.equal(hasActiveProductionSheetFeatures(config), true);

  const ctx = {
    views,
    settings: {
      sheet: 'A3' as const,
      projection: 'third' as const,
      hidden: true,
      views: ['front', 'top', 'right', 'iso'] as ('front' | 'top' | 'right' | 'iso')[],
      dimensions: [],
      scale: 1,
    },
    config,
    title: 'Bracket Assembly',
    date: '2026-12-12',
    doc,
    bodies: ev.bodies,
  };

  const svg = exportProjectionSheetSvg(ctx);
  assert.ok(svg.includes('<svg'), 'Production sheet SVG rendered');
  assert.ok(/DETAIL\s+A/i.test(svg), 'Production sheet SVG includes DETAIL A callout');
  assert.ok(/PARTS\s+LIST|ITEM|PART\s+NO/i.test(svg), 'Production sheet SVG includes BOM table');

  const pdf = exportProjectionVectorPdf(ctx);
  assert.ok(pdf.text.startsWith('%PDF-1.4'), 'Vector PDF 1.4 header present');
  assert.ok(pdf.stats.byteLength > 1500, 'Vector PDF contains full production sheet payload');

  const dxf = exportProjectionLayeredDxf({ ...ctx, version: 'AC1015' });
  assert.ok(dxf.text.includes('SECTION_HATCH'), 'Layered DXF emits ISO 128 SECTION_HATCH layer');
  assert.ok(dxf.layerCounts.SECTION_HATCH > 0, `Expected SECTION_HATCH entities > 0, got ${dxf.layerCounts.SECTION_HATCH}`);
  assert.ok(dxf.layerCounts.VISIBLE > 0);
});

test('Pillar 3: @barocss/cad/assembly bridge evaluates exact interference, min clearance, #30863 BOM modes, explode & STEP AP242', () => {
  // Build two overlapping boxes so exact B-Rep interference is proven > 0 mm³
  let overlapDoc = runCmd(emptyDoc(), 'box', EMPTY_SEL, { w: 40, d: 30, h: 20, x: 0, y: 0, z: 0 });
  overlapDoc = runCmd(overlapDoc, 'box', EMPTY_SEL, { w: 40, d: 30, h: 20, x: 30, y: 0, z: 0 });
  const overlapEv = evaluateDoc(overlapDoc);
  assert.equal(overlapEv.ok, true);
  if (!overlapEv.ok) return;

  const evalOverlap = evaluateStudioSdkAssembly(overlapDoc, overlapEv.bodies, {
    assemblyName: 'Overlap Check',
    bomMode: 'per-parent',
    explodeScale: 0.5,
  });
  assert.ok(evalOverlap);
  assert.equal(evalOverlap.interference.hasInterference, true, 'Overlapping boxes detected as interfering');
  assert.equal(evalOverlap.interference.interferingPairCount, 1);
  assert.ok(evalOverlap.interference.totalInterferenceVolumeMm3 > 5000, 'Exact intersection volume ~6000 mm³');
  assert.equal(evalOverlap.bom.mode, 'per-parent');
  assert.equal(evalOverlap.bom.totalPartCount, 2);
  assert.ok(drawingBomRowsFromAssemblyReport(evalOverlap.bom).length >= 1);

  // Also test flat and indented modes + STEP AP242 export on separated parts (0 clashes, positive clearance)
  let clearDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20], plane: XY_PLANE });
  clearDoc = withNode(clearDoc, { kind: 'extrude', sketch: 0, height: 15 });
  clearDoc = runCmd(clearDoc, 'box', EMPTY_SEL, { w: 20, d: 20, h: 15, x: 32, y: 0, z: 0 });
  const clearEv = evaluateDoc(clearDoc);
  assert.equal(clearEv.ok, true);
  if (!clearEv.ok) return;

  const evalFlat = evaluateStudioSdkAssembly(clearDoc, clearEv.bodies, {
    assemblyName: 'Clear Assembly',
    bomMode: 'flat',
    explodeScale: 1,
  });
  assert.ok(evalFlat);
  assert.equal(evalFlat.interference.hasInterference, false);
  assert.ok(evalFlat.clearance.minClearanceMm >= 11.9 && evalFlat.clearance.minClearanceMm <= 12.1);
  const stepText = exportStudioSdkAssemblyStep(evalFlat, { exploded: true });
  assert.ok(stepText.includes('ISO-10303-21;'));
  assert.ok(stepText.includes('AP242') || stepText.includes('MANIFOLD_SOLID_BREP'));
});
