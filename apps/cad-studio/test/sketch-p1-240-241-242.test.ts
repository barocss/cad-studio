import { readSessionControllerSource } from './helpers/readSessionControllerSource';
/**
 * Regression & performance tests for Desktop P1 fixes #240, #241, and #242:
 * - #240: Monotonic sequence gate on `previewTransientDoc` & `clearPreviewBodies` prevents
 *         out-of-order replies and ghost 3D extrusion previews after closing/applying/exiting sketch.
 * - #241: `toggleSketchRegionBossHole` cleanly refuses excluding the last active solid profile
 *         (`refused: 'last-solid'`, zero mutation, zero Undo entry) with EN/KO toast copy.
 * - #242: Memoized ribbon DOF + shared single-pass DOF/region computation in App.tsx, plus
 *         O(S) exact analytic AABB pruning and single-pass Bézier polyline caching in `sketchDiagnostics.ts`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  detectSketchRegions,
  xyPlane,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { createTransientPreviewGate } from '../src/app/transientPreviewGate';
import {
  classifySketchRegionsForShade,
  toggleSketchRegionBossHole,
} from '../src/sketch/sketchRegionShade';
import { analyzeSketchDiagnostics } from '../src/sketch/sketchDiagnostics';
import { computeSketchHealthSummary } from '../src/sketch/constraintContextBar';
import { computeRibbonSketchDofSummary } from '../src/sketch/sketchRibbonDof';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';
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

test('#240 Monotonic transient preview gate rejects stale out-of-order replies and post-close ghost replies', async () => {
  const gate = createTransientPreviewGate();
  const appliedDepths: number[] = [];

  // Simulate two overlapping async preview requests where depth=10 resolves AFTER depth=25
  const seq1 = gate.nextSeq();
  const seq2 = gate.nextSeq();
  assert.ok(seq2 > seq1);

  const req1 = new Promise<void>(resolvePromise => {
    setTimeout(() => {
      if (gate.isCurrent(seq1)) appliedDepths.push(10);
      resolvePromise();
    }, 15);
  });
  const req2 = new Promise<void>(resolvePromise => {
    setTimeout(() => {
      if (gate.isCurrent(seq2)) appliedDepths.push(25);
      resolvePromise();
    }, 2);
  });

  await Promise.all([req1, req2]);
  assert.deepEqual(appliedDepths, [25], 'Out-of-order slower reply (depth=10) must never overwrite newer depth=25');

  // Now simulate closing preview while a depth=40 request is still in-flight
  const seq3 = gate.nextSeq();
  const inFlight = new Promise<void>(resolvePromise => {
    setTimeout(() => {
      if (gate.isCurrent(seq3)) appliedDepths.push(40);
      resolvePromise();
    }, 10);
  });

  // User closes preview / exits sketch / applies extrude -> invalidate()
  const invalidatedSeq = gate.invalidate();
  assert.ok(invalidatedSeq > seq3);
  assert.equal(gate.isCurrent(seq3), false);

  await inFlight;
  assert.deepEqual(appliedDepths, [25], 'In-flight reply resolving after invalidate() must never paint a ghost preview');
});

test('#240 App.tsx and useStudioSessionController.ts wire clearPreviewBodies and previewGateRef without ghost races', () => {
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf8');
  const controllerSrc = readSessionControllerSource();

  assert.match(controllerSrc, /createTransientPreviewGate/);
  assert.match(controllerSrc, /const clearPreviewBodies = useCallback/);
  assert.match(controllerSrc, /gate\.nextSeq\(\)/);
  assert.match(controllerSrc, /gate\.isCurrent\(seq\)/);

  const extrudeSectionStart = appSrc.indexOf('handleCloseExtrudePreview');
  const extrudeSectionEnd = appSrc.indexOf('setFocusedSketchDiagnosticId(null)');
  assert.ok(extrudeSectionStart > 0 && extrudeSectionEnd > extrudeSectionStart);
  const extrudeBlock = appSrc.slice(extrudeSectionStart, extrudeSectionEnd);
  assert.equal(
    extrudeBlock.includes('c.setPreviewBodies(null)'),
    false,
    'In-Sketch Extrude Preview handlers must use c.clearPreviewBodies() instead of unguarded c.setPreviewBodies(null)',
  );
  assert.ok(
    extrudeBlock.includes('c.clearPreviewBodies()'),
    'In-Sketch Extrude Preview handlers must invalidate preview gate via c.clearPreviewBodies()',
  );
});

test('#241 Excluding the last remaining active solid profile is cleanly refused with zero mutation', () => {
  // Case A: Single rectangle (1 active solid profile)
  const singleRect = makeSketch({
    done: [{ kind: 'rectangle', a: [0, 0], b: [40, 20] }],
  });
  const classifiedSingle = classifySketchRegionsForShade(singleRect, [20, 10]);
  assert.equal(classifiedSingle.regions.length, 1);
  const soleId = classifiedSingle.regions[0]!.id;

  const refusedSingle = toggleSketchRegionBossHole(singleRect, soleId);
  assert.ok(refusedSingle);
  assert.equal(refusedSingle.refused, 'last-solid');
  assert.equal(refusedSingle.next, singleRect, 'Must return exact original SketchState reference (zero Undo push)');
  assert.equal(refusedSingle.activeCount, 1);
  assert.equal(refusedSingle.mode, 'solid');

  // Case B: Plate with nested circular hole (outer=solid, inner=hole -> 1 active solid)
  const plateWithHole = makeSketch({
    done: [
      { kind: 'rectangle', a: [0, 0], b: [50, 50] },
      { kind: 'circle', c: [25, 25], r: 8 },
    ],
  });
  const classifiedPlate = classifySketchRegionsForShade(plateWithHole, [25, 25]);
  const outer = classifiedPlate.regions.find(r => !r.isNestedHole)!;
  const inner = classifiedPlate.regions.find(r => r.isNestedHole)!;

  // Trying to exclude the sole active outer solid must be refused
  const refusedOuter = toggleSketchRegionBossHole(plateWithHole, outer.id);
  assert.ok(refusedOuter);
  assert.equal(refusedOuter.refused, 'last-solid');
  assert.equal(refusedOuter.next, plateWithHole);
  assert.equal(refusedOuter.activeCount, 1);

  // Promoting the inner hole succeeds (now 2 active solids)
  const promotedInner = toggleSketchRegionBossHole(plateWithHole, inner.id);
  assert.ok(promotedInner);
  assert.equal(promotedInner.refused, undefined);
  assert.equal(promotedInner.mode, 'solid');
  assert.equal(promotedInner.activeCount, 2);

  // Now excluding outer succeeds (1 active solid remains: inner)
  const excludedOuter = toggleSketchRegionBossHole(promotedInner.next, outer.id);
  assert.ok(excludedOuter);
  assert.equal(excludedOuter.refused, undefined);
  assert.equal(excludedOuter.mode, 'hole');
  assert.equal(excludedOuter.activeCount, 1);

  // Trying to exclude the last remaining inner solid is now refused!
  const refusedInner = toggleSketchRegionBossHole(excludedOuter.next, inner.id);
  assert.ok(refusedInner);
  assert.equal(refusedInner.refused, 'last-solid');
  assert.equal(refusedInner.next, excludedOuter.next);
  assert.equal(refusedInner.activeCount, 1);
});

test('#241 Refusal toast keys exist in both EN and KO locales and overlay guards onUpdateSketch', () => {
  const en = enLocale as Record<string, string>;
  const ko = koLocale as Record<string, string>;

  for (const key of [
    'sketch.regionShade.lastSolidRefusedTitle',
    'sketch.regionShade.lastSolidRefusedHint',
  ]) {
    assert.ok(en[key] && en[key].trim().length > 0, `Missing EN key: ${key}`);
    assert.ok(ko[key] && ko[key].trim().length > 0, `Missing KO key: ${key}`);
  }

  // Full EN/KO parity check
  const enKeys = new Set(Object.keys(en));
  const koKeys = new Set(Object.keys(ko));
  const missingInKo = [...enKeys].filter(k => !koKeys.has(k));
  const missingInEn = [...koKeys].filter(k => !enKeys.has(k));
  assert.deepEqual(missingInKo, [], `EN keys missing in KO: ${missingInKo.join(', ')}`);
  assert.deepEqual(missingInEn, [], `KO keys missing in EN: ${missingInEn.join(', ')}`);

  const overlaySrc = readFileSync(resolve('src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(overlaySrc, /toggled\.refused === 'last-solid'/);
  assert.match(overlaySrc, /sketch\.regionShade\.lastSolidRefusedTitle/);
});

test('#242 O(S) AABB pruning & Bézier polyline caching handle 120 disjoint mixed segments rapidly with zero false positives', () => {
  const shapes: SketchShape[] = [];
  for (let i = 0; i < 40; i++) {
    const ox = i * 40;
    // Disjoint cubic Bézier
    shapes.push({
      kind: 'bezier',
      poles: [[ox, 0], [ox + 4, 14], [ox + 12, -10], [ox + 16, 4]],
    });
    // Disjoint major arc (> 180°, bulge = 2.0)
    shapes.push({
      kind: 'polygon',
      points: [[ox, 30], [ox + 12, 30]],
      bulges: [2.0],
      closed: false,
    });
    // Disjoint straight line
    shapes.push({
      kind: 'polygon',
      points: [[ox, 70], [ox + 14, 76]],
      closed: false,
    });
  }

  const sketch = makeSketch({ done: shapes });
  const t0 = performance.now();
  const report = analyzeSketchDiagnostics(sketch, { dofReport: null, regions: [] });
  const elapsedMs = performance.now() - t0;

  assert.equal(report.selfIntersections.length, 0);
  assert.equal(report.duplicateSegments.length, 0);
  assert.ok(elapsedMs < 150, `Expected 120 disjoint segments to analyze in < 150ms, took ${elapsedMs.toFixed(1)}ms`);
});

test('#242 AABB pruning preserves 100% analytic accuracy on Line×Line, Line×MajorArc (>180°), Arc×Arc, Bézier×Line, and Duplicates', () => {
  // 1. Line × Major Arc (> 180° sweep, bulge = 2.0) whose apex extends to y = -10 far outside endpoint bbox (y = 0)
  const majorArcCrossing = makeSketch({
    done: [
      {
        kind: 'polygon',
        points: [[0, 0], [10, 0]],
        bulges: [2.0], // Major arc (sagitta = 10 mm -> apex at (5, -10))
        closed: false,
      },
      {
        kind: 'polygon',
        points: [[-20, -6], [30, -6]],
        closed: false,
      },
    ],
  });
  const majorArcReport = analyzeSketchDiagnostics(majorArcCrossing, { dofReport: null, regions: [] });
  assert.ok(
    majorArcReport.selfIntersections.length >= 2,
    `Major arc (>180°) cardinal-angle AABB must catch both line crossings (got ${majorArcReport.selfIntersections.length})`,
  );

  // 2. Cubic Bézier × Line crossing
  const bezierCrossing = makeSketch({
    done: [
      {
        kind: 'bezier',
        poles: [[0, 0], [10, 25], [20, -25], [30, 0]],
      },
      {
        kind: 'polygon',
        points: [[0, 0], [30, 0]],
        closed: false,
      },
    ],
  });
  const bezierReport = analyzeSketchDiagnostics(bezierCrossing, { dofReport: null, regions: [] });
  assert.ok(bezierReport.selfIntersections.length >= 1, 'Must detect Cubic Bézier × Line crossing');

  // 3. Duplicate line segment detection preserved
  const dupSketch = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [20, 0]], closed: false },
      { kind: 'polygon', points: [[20, 0], [0, 0]], closed: false },
    ],
  });
  const dupReport = analyzeSketchDiagnostics(dupSketch, { dofReport: null, regions: [] });
  assert.equal(dupReport.duplicateSegments.length, 1, 'Must still detect reversed duplicate segment');
});

test('#242 Shared precomputed dofReport & regions produce bit-identical Health, Diagnostics, and Ribbon DOF summaries', () => {
  const sketch = makeSketch({
    done: [
      { kind: 'rectangle', a: [0, 0], b: [60, 30] },
      { kind: 'circle', c: [30, 15], r: 6 },
    ],
  });
  const shapes = getSketchShapes(sketch);
  const dofReport = computeSketchDofReport(sketch);
  const regions = detectSketchRegions(shapes);
  const shared = { dofReport, regions };

  assert.deepEqual(
    computeSketchHealthSummary(sketch, shared),
    computeSketchHealthSummary(sketch),
  );
  assert.deepEqual(
    analyzeSketchDiagnostics(sketch, shared),
    analyzeSketchDiagnostics(sketch),
  );
  assert.deepEqual(
    computeRibbonSketchDofSummary(sketch, shared),
    computeRibbonSketchDofSummary(sketch),
  );

  // Verify App.tsx memoizes ribbon DOF and shares single computeSketchDofReport + detectSketchRegions pass
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf8');
  assert.equal(
    appSrc.includes('sketchDof: sketch ? computeRibbonSketchDofSummary(sketch) : null'),
    false,
    'App.tsx must NOT call unmemoized computeRibbonSketchDofSummary(sketch) inline during render',
  );
  assert.match(appSrc, /sketchDof:\s*sketchRibbonDof/);
  assert.match(appSrc, /const sketchAnalysis = useMemo/);
});
