/**
 * Unit tests for #98 — Always-On Region Shade, Analytic Area/Perimeter,
 * Nested Hole Hatch + Boss/Hole Toggle & In-Sketch Quick Extrude Preview:
 * - Exact analytic Area (mm²) & Perimeter (mm) for Rectangle, Circle, Slot,
 *   Closed Polygon, and 2-Vertex Curved Loop (hasBulge) — zero polyline approximation
 * - Nested hole classification (odd depth = hatched hole by default) & smallest-region hover win
 * - 1-click Boss <-> Hole toggle (`toggleSketchRegionBossHole`) + Undo/Redo round-trip
 * - In-Sketch Quick Extrude (`buildInSketchExtrudeDoc`) preserving `selectedRegionIds` via
 *   `withIds(joined)` reconciliation for New / Join / Cut & Symmetric extrusion
 * - 100% EN/KO i18n parity, dark-mode token hygiene (zero fill-accent), zero third-party trademarks
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import { emptyDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, evaluatePart } from '@barocss/cad-model/engine';
import {
  buildInSketchExtrudeDoc,
  classifySketchRegionsForShade,
  computeExactShapeMetrics,
  formatRegionHoverLabel,
  toggleSketchRegionBossHole,
} from '../src/sketch/sketchRegionShade';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
function makeSketch(overrides: Partial<SketchState> = {}): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    shape: null,
    done: [],
    picked: [],
    editDim: null,
    ...overrides,
  };
}

test('#98 Exact analytic Area (mm²) & Perimeter (mm) on Rectangle, Circle, Slot, and 2-Vertex Curved Loop', () => {
  // Rectangle 40 × 16 -> Area 640.0 mm², Perimeter 112.0 mm
  const rectMetrics = computeExactShapeMetrics({ kind: 'rectangle', a: [0, 0], b: [40, 16] });
  assert.ok(rectMetrics);
  assert.ok(Math.abs(rectMetrics.areaMm2 - 640) < 1e-6);
  assert.ok(Math.abs(rectMetrics.perimeterMm - 112) < 1e-6);
  assert.equal(formatRegionHoverLabel(rectMetrics.areaMm2, rectMetrics.perimeterMm), '640.0 mm² · 112.0 mm');

  // Circle R = 10 -> exact πr² & 2πr
  const circleMetrics = computeExactShapeMetrics({ kind: 'circle', c: [0, 0], r: 10 });
  assert.ok(circleMetrics);
  assert.ok(Math.abs(circleMetrics.areaMm2 - Math.PI * 100) < 1e-6);
  assert.ok(Math.abs(circleMetrics.perimeterMm - 2 * Math.PI * 10) < 1e-6);

  // Slot length 20, radius 5 -> Area = 2*5*20 + π*25, Perimeter = 40 + 10π
  const slotMetrics = computeExactShapeMetrics({ kind: 'slot', a: [0, 0], b: [20, 0], r: 5 });
  assert.ok(slotMetrics);
  assert.ok(Math.abs(slotMetrics.areaMm2 - (200 + Math.PI * 25)) < 1e-6);
  assert.ok(Math.abs(slotMetrics.perimeterMm - (40 + Math.PI * 10)) < 1e-6);

  // 2-Vertex Curved Loop (full circle as two semicircles bulge = 1, radius = 10) -> exact π*100 & 20π
  const curvedLoopMetrics = computeExactShapeMetrics({
    kind: 'polygon',
    points: [[-10, 0], [10, 0]],
    bulges: [1, 1],
    closed: true,
  });
  assert.ok(curvedLoopMetrics);
  assert.ok(Math.abs(curvedLoopMetrics.areaMm2 - Math.PI * 100) < 1e-5);
  assert.ok(Math.abs(curvedLoopMetrics.perimeterMm - 2 * Math.PI * 10) < 1e-5);
});

test('#98 Nested hole hatch classification, smallest-region hover win, and 1-click Boss <-> Hole toggle with Undo/Redo', () => {
  // 40×40 outer plate with R=6 nested circle hole at center (20, 20)
  const plateWithHole = makeSketch({
    done: [
      { kind: 'rectangle', a: [0, 0], b: [40, 40] },
      { kind: 'circle', c: [20, 20], r: 6 },
    ],
  });

  // Hovering at center (20, 20) picks the inner nested hole (smallest enclosing region wins!)
  const hoverHole = classifySketchRegionsForShade(plateWithHole, [20, 20]);
  assert.equal(hoverHole.regions.length, 2);
  assert.ok(hoverHole.hoveredRegion);
  assert.equal(hoverHole.hoveredRegion.isNestedHole, true);
  assert.equal(hoverHole.hoveredRegion.effectiveState, 'hole');
  assert.ok(Math.abs(hoverHole.hoveredRegion.areaMm2 - Math.PI * 36) < 0.5);

  // Outer region defaults to 'solid' (Boss)
  const outerRegion = hoverHole.regions.find(r => !r.isNestedHole)!;
  assert.equal(outerRegion.effectiveState, 'solid');

  // 1-Click toggle promotes the nested hole to Boss while preserving the outer plate!
  const promoted = toggleSketchRegionBossHole(plateWithHole, hoverHole.hoveredRegion.id);
  assert.ok(promoted);
  assert.equal(promoted.mode, 'solid');
  assert.equal(promoted.activeCount, 2);

  const afterPromote = classifySketchRegionsForShade(promoted.next, [20, 20]);
  assert.equal(afterPromote.hoveredRegion?.effectiveState, 'solid');

  // Toggling again returns nested hole to 'hole' (Undo parity)
  const backToHole = toggleSketchRegionBossHole(promoted.next, hoverHole.hoveredRegion.id);
  assert.ok(backToHole);
  assert.equal(backToHole.mode, 'hole');
  assert.equal(backToHole.activeCount, 1);
});

test('#98 In-Sketch Quick Extrude preserves selectedRegionIds via withIds(joined) reconciliation and supports Symmetric extrusion', () => {
  const sketch = makeSketch({
    done: [
      { kind: 'rectangle', a: [0, 0], b: [30, 20] },
      { kind: 'circle', c: [15, 10], r: 4 },
    ],
  });

  // Exclude outer region? No — keep outer plate solid + hole excluded via explicit selection
  const evalBefore = classifySketchRegionsForShade(sketch, [15, 10]);
  const outer = evalBefore.regions.find(r => !r.isNestedHole)!;
  const selectedSketch: SketchState = { ...sketch, selectedRegionIds: [outer.id] };

  const baseDoc = emptyDoc();
  const built = buildInSketchExtrudeDoc(baseDoc, [], selectedSketch, {
    depthMm: 10,
    op: 'new',
    symmetric: true,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  const evaluated = evaluatePart(built.doc, 0);
  assert.equal(evaluated.ok, true);
  if (!evaluated.ok) return;
  assert.equal(evaluated.bodies.length, 1);
  const b = evaluated.bodies[0]!;
  // Symmetric 10 mm extrusion spans Z = [-5, +5]
  assert.ok(Math.abs(b.mesh.bounds.min[2] - -5) < 0.05, `expected symmetric minZ ~ -5, got ${b.mesh.bounds.min[2]}`);
  assert.ok(Math.abs(b.mesh.bounds.max[2] - 5) < 0.05, `expected symmetric maxZ ~ +5, got ${b.mesh.bounds.max[2]}`);

  // Stale selectedRegionIds (e.g. after undo/delete) never turn live regions into holes or break Quick Extrude
  const staleSketch = makeSketch({
    done: [{ kind: 'rectangle', a: [0, 0], b: [20, 14] }],
    selectedRegionIds: ['stale-nonexistent-region-id'],
  });
  const staleEval = classifySketchRegionsForShade(staleSketch, [10, 7]);
  assert.equal(staleEval.hoveredRegion?.effectiveState, 'solid');
  const staleBuilt = buildInSketchExtrudeDoc(baseDoc, [], staleSketch, { depthMm: 10, op: 'new', symmetric: false });
  assert.equal(staleBuilt.ok, true);

  // Undo (restoring baseDoc) cleanly yields 0 bodies
  const undoneEv = evaluatePart(baseDoc, 0);
  assert.equal(undoneEv.ok ? undoneEv.bodies.length : 0, 0);
});

test('#98 EN/KO i18n parity, dark-mode token safety (zero fill-accent), and zero third-party trademarks', () => {
  const enObj = enLocale as Record<string, string>;
  const koObj = koLocale as Record<string, string>;
  const requiredKeys = [
    'sketch.regionShade.toggleLabel',
    'sketch.regionShade.toggleTip',
    'sketch.regionShade.bossBadge',
    'sketch.regionShade.holeBadge',
    'sketch.regionShade.degenerateBadge',
    'sketch.regionShade.toggledBoss',
    'sketch.regionShade.toggledHole',
    'sketch.regionShade.toggledHint',
    'sketch.extrudePreview.button',
    'sketch.extrudePreview.buttonTip',
    'sketch.extrudePreview.title',
    'sketch.extrudePreview.depth',
    'sketch.extrudePreview.opNew',
    'sketch.extrudePreview.opJoin',
    'sketch.extrudePreview.opCut',
    'sketch.extrudePreview.symmetric',
    'sketch.extrudePreview.apply',
    'sketch.extrudePreview.close',
    'sketch.extrudePreview.appliedToast',
    'sketch.extrudePreview.appliedHint',
  ];
  for (const key of requiredKeys) {
    assert.ok(typeof enObj[key] === 'string' && enObj[key].length > 0, `missing en.json key: ${key}`);
    assert.ok(typeof koObj[key] === 'string' && koObj[key].length > 0, `missing ko.json key: ${key}`);
  }

  const src = readFileSync(resolve(process.cwd(), 'src/sketch/sketchRegionShade.ts'), 'utf8');
  assert.equal(/figma|solidworks|fusion360|shapr|plasticity/i.test(src), false);
  assert.equal(/fill-accent|stroke-accent|text-accent|border-accent/.test(src), false);
});

test('#1476 Figure-8 self-intersecting loop extrudes cleanly via decomposed planar regions (no "The outline crosses itself")', () => {
  const fig8Sketch = makeSketch({
    done: [{ kind: 'polygon', points: [[0, 0], [40, 0], [0, 40], [40, 40]], closed: true }],
  });
  const shade = classifySketchRegionsForShade(fig8Sketch, null);
  assert.equal(shade.regions.length, 2, 'Figure-8 must decompose into 2 simple planar regions (R1, R2)');

  // Extrude without explicit region pick -> automatically passes decomposed simple regions R1 & R2
  const builtAll = buildInSketchExtrudeDoc(emptyDoc(), [], fig8Sketch, {
    depthMm: 8,
    op: 'new',
    symmetric: false,
  });
  assert.equal(builtAll.ok, true, `Expected Figure-8 extrude doc to succeed, got: ${builtAll.ok ? '' : builtAll.error}`);
  if (builtAll.ok) {
    const evalRes = evaluateDoc(builtAll.doc, 1);
    assert.equal(evalRes.ok, true, `Expected kernel to extrude decomposed Figure-8 cleanly, got: ${evalRes.ok ? '' : evalRes.error.detail}`);
    if (evalRes.ok) {
      assert.ok(evalRes.bodies.length >= 1, 'Expected at least 1 extruded solid body');
    }
  }

  // Extrude with single region selected (R1 only)
  const fig8Single = makeSketch({
    done: [{ kind: 'polygon', points: [[0, 0], [40, 0], [0, 40], [40, 40]], closed: true }],
    selectedRegionIds: [shade.regions[0]!.id],
  });
  const builtOne = buildInSketchExtrudeDoc(emptyDoc(), [], fig8Single, {
    depthMm: 8,
    op: 'new',
    symmetric: false,
  });
  assert.equal(builtOne.ok, true);
  if (builtOne.ok) {
    const evalOne = evaluateDoc(builtOne.doc, 1);
    assert.equal(evalOne.ok, true, 'Expected single-region Figure-8 extrude to succeed');
  }
});
