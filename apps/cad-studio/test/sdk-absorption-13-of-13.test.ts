import test from 'node:test';
import assert from 'node:assert/strict';
import { listStandardSectionCodes } from '@barocss/cad-frames';
import { projectFourViews } from '@barocss/cad-projection';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc, snapshotOf } from '@barocss/cad-model/engine';
import type { DrawingViews } from '@barocss/cad-model/drawing';
import {
  buildStandardWeldmentCutListCsv,
  evaluateStandardFrameProfile,
  FRAME_CATALOG_OPTIONS,
} from '../src/ui/FrameStandardCatalogSection';
import {
  buildSemanticPmiAnnotations,
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  exportProjectionSheetSvg,
  exportProjectionVectorPdf,
  hasActiveProductionSheetFeatures,
} from '../src/ui/drawing/projectionSheetBridge';
import {
  buildExternalSolverBundleForBodies,
  runStudioBucklingStudy,
  runStudioModalStudy,
  summarizeImportedVtkAscii,
} from '../src/ui/SimulateAdvancedSolverSection';
import { fitAnalyticCirclesToTracedShapes } from '../src/state/useReferenceCanvases';

test('PR #36 Track 1: 56 EN/AISC Structural Frames Profile Picker & Weldment Cut-List CSV Export', () => {
  const allCodes = listStandardSectionCodes();
  assert.ok(allCodes.length >= 56, `expected >= 56 EN/AISC profiles, got ${allCodes.length}`);
  assert.equal(FRAME_CATALOG_OPTIONS.length, 8);

  const ipe = evaluateStandardFrameProfile('IPE120');
  assert.ok(ipe);
  assert.ok(ipe.areaMm2 > 1000 && ipe.linearMassKgPerM > 8 && ipe.linearMassKgPerM < 14);

  const w8 = evaluateStandardFrameProfile('W8x18');
  assert.ok(w8);
  assert.ok(w8.heightMm > 190 && w8.widthMm > 120);

  const cut = buildStandardWeldmentCutListCsv([
    { id: 'm1', code: 'IPE120', lengthMm: 1200, quantity: 2, endCut: 'mitre-45' },
    { id: 'm2', code: 'SHS 50x50x4', lengthMm: 800, quantity: 4, endCut: 'square' },
  ]);
  assert.equal(cut.itemCount, 6);
  assert.ok(cut.totalLengthMm === 5600);
  assert.ok(cut.totalMassKg > 30);
  assert.ok(cut.csv.includes('IPE120'));
  assert.ok(cut.csv.includes('SHS 50x50x4'));
});

test('PR #36 Track 2: ISO 10303-242 Semantic PMI annotations flow into Draw SVG & Vector PDF 1.4', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [60, 30] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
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
  const pmi = buildSemanticPmiAnnotations(views, doc);
  assert.ok(pmi.length >= 4, 'synthesizes datums + GD&T feature control frames');
  assert.ok(pmi.some(a => a.kind === 'datum'));
  assert.ok(pmi.some(a => a.kind === 'gdt'));

  const cfg = { ...DEFAULT_PROJECTION_EXPORT_CONFIG, includeSemanticPmi: true };
  assert.equal(hasActiveProductionSheetFeatures(cfg), true);

  const settings = { projection: 'third' as const, hidden: true, units: 'mm' as const };
  const svg = exportProjectionSheetSvg({ views, settings, config: cfg, title: 'PMI Bracket', date: '2026-12-12', doc, bodies: ev.bodies });
  const pdf = exportProjectionVectorPdf({ views, settings, config: cfg, title: 'PMI Bracket', date: '2026-12-12', doc, bodies: ev.bodies });
  assert.ok(svg.startsWith('<svg'));
  assert.ok(pdf.text.startsWith('%PDF-1.4'));
  assert.ok(pdf.stats.byteLength > 1000);
});

test('PR #36 Track 3: Modal & Linear Buckling FEA + External Solver Bridge (CalculiX, OpenFOAM, Elmer, VTK)', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [80, 16] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 8 });
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const modal = runStudioModalStudy(ev.bodies, 'aluminum-6061', 4);
  assert.equal(modal.modes.length, 4);
  assert.ok(modal.modes[0].frequencyHz > 10 && Number.isFinite(modal.modes[0].frequencyHz));

  const buckling = runStudioBucklingStudy(ev.bodies, 'aluminum-6061', 1000);
  assert.ok(buckling.modes.length >= 1);
  assert.ok(buckling.criticalLoadFactor > 0 && Number.isFinite(buckling.criticalLoadFactor));

  const ccx = buildExternalSolverBundleForBodies('calculix', ev.bodies, 'aluminum-6061');
  assert.equal(ccx.solver, 'calculix');
  assert.ok(ccx.entryFile.endsWith('.inp'));
  assert.ok(ccx.files[ccx.entryFile].includes('*NODE'));

  const foam = buildExternalSolverBundleForBodies('openfoam', ev.bodies, 'aluminum-6061');
  assert.equal(foam.solver, 'openfoam');
  assert.ok(Object.keys(foam.files).length >= 3);

  const elmer = buildExternalSolverBundleForBodies('elmer', ev.bodies, 'aluminum-6061');
  assert.equal(elmer.solver, 'elmer');
  assert.ok(elmer.entryFile.endsWith('.sif'));

  const sampleVtk = [
    '# vtk DataFile Version 3.0',
    'BaroCSS Test Result',
    'ASCII',
    'DATASET UNSTRUCTURED_GRID',
    'POINTS 4 float',
    '0 0 0',
    '10 0 0',
    '0 10 0',
    '0 0 10',
    'CELLS 1 5',
    '4 0 1 2 3',
    'CELL_TYPES 1',
    '10',
    'POINT_DATA 4',
    'SCALARS vonMises float 1',
    'LOOKUP_TABLE default',
    '12.5',
    '42.8',
    '18.1',
    '25.0',
  ].join('\n');
  const vtk = summarizeImportedVtkAscii('sample.vtk', sampleVtk);
  assert.equal(vtk.nodeCount, 4);
  assert.ok(vtk.fieldCount >= 1);
  assert.ok(vtk.headline.includes('4 nodes'));
});

test('PR #36 Track 4: Photo-to-CAD Arc / Circle Fit converts circular traced loops to exact analytic circles', () => {
  const N = 24;
  const cx = 12;
  const cy = -5;
  const r = 8.5;
  const circlePts: [number, number][] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    circlePts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  const rectPts: [number, number][] = [[0, 0], [40, 0], [40, 20], [0, 20]];
  const res = fitAnalyticCirclesToTracedShapes([
    { kind: 'polygon', points: rectPts, closed: true },
    { kind: 'polygon', points: circlePts, closed: true },
  ]);
  assert.equal(res.fittedCircleCount, 1);
  assert.equal(res.shapes[0].kind, 'polygon');
  assert.equal(res.shapes[1].kind, 'circle');
  const fitted = res.shapes[1] as unknown as { kind: 'circle'; c: [number, number]; r: number };
  assert.ok(Math.abs(fitted.c[0] - cx) < 1e-3);
  assert.ok(Math.abs(fitted.c[1] - cy) < 1e-3);
  assert.ok(Math.abs(fitted.r - r) < 1e-3);
});
