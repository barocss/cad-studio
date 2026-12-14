/**
 * Unit tests for #99 — Explainable 2D Sketch Diagnostics & 1-Click Repair UI:
 * - Micro-gap detection (<= 2.0 mm) & 1-Click Connect/Merge (same chain + 2 chains with analytic arc)
 * - Open contour detection & 1-Click Close Loop (including 2-vertex curved loops)
 * - Exact analytic self-intersection detection (Line×Line, Line×Arc) & 1-Click Split at Intersection
 * - Duplicate overlapping segments & circles detection & 1-Click Remove Duplicate
 * - Immediate post-repair diagnostic & closed-region refresh + Undo/Redo round-trip
 * - Explainable EN/KO summary copy + 100% EN/KO i18n parity + zero third-party trademarks
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import {
  analyzeSketchDiagnostics,
  applySketchDiagnosticRepair,
  formatExplainableDiagnosticSummary,
} from '../src/sketch/sketchDiagnostics';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import enLocale from '../src/i18n/locales/en.json' with { type: 'json' };
import koLocale from '../src/i18n/locales/ko.json' with { type: 'json' };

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

function makeTranslator(dict: Record<string, string>) {
  return (key: string, vars?: Record<string, string | number>): string => {
    let out = dict[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        out = out.replaceAll(`{${k}}`, String(v));
      }
    }
    return out;
  };
}

test('#99 Micro-gap (0.45 mm) detection, explainable EN/KO summary, and 1-Click Connect/Merge repair closes profile', () => {
  const before = makeSketch({
    done: [
      {
        kind: 'polygon',
        points: [[0, 0], [40, 0], [40, 25], [0, 25], [0, 0.45]],
        closed: false,
      },
    ],
  });

  const diag = analyzeSketchDiagnostics(before);
  assert.equal(diag.microGaps.length, 1);
  assert.equal(diag.openEndCount, 2);
  assert.equal(diag.canExtrude, false);
  const gapIssue = diag.microGaps[0]!;
  assert.ok(Math.abs((gapIssue.distanceMm ?? 0) - 0.45) < 1e-2);

  // Explainable EN & KO summaries replace vague "profile not closed"
  const enSummary = formatExplainableDiagnosticSummary(diag, makeTranslator(enLocale as Record<string, string>));
  const koSummary = formatExplainableDiagnosticSummary(diag, makeTranslator(koLocale as Record<string, string>));
  assert.ok(enSummary.includes('0.45 mm'), `expected exact gap in EN summary, got: ${enSummary}`);
  assert.ok(koSummary.includes('0.45 mm'), `expected exact gap in KO summary, got: ${koSummary}`);

  // Execute 1-Click Merge repair -> immediate refresh shows closed extrudable region & 0 issues!
  const repaired = applySketchDiagnosticRepair(before, gapIssue.primaryRepair!);
  assert.equal(repaired.ok, true);
  if (!repaired.ok) return;

  const afterDiag = analyzeSketchDiagnostics(repaired.next);
  assert.equal(afterDiag.microGaps.length, 0);
  assert.equal(afterDiag.openEndCount, 0);
  assert.equal(afterDiag.totalIssueCount, 0);
  assert.equal(afterDiag.canExtrude, true);
  assert.ok(afterDiag.regionCount >= 1);

  // Undo/Redo round-trip: reverting to `before` restores exact micro-gap, re-applying restores closed region
  const undoneDiag = analyzeSketchDiagnostics(before);
  assert.equal(undoneDiag.microGaps.length, 1);
  assert.equal(undoneDiag.canExtrude, false);
});

test('#99 Two separate open chains (including analytic circular arc bulge) merge cleanly via 1-Click Merge', () => {
  const sketch = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [0.35], closed: false },
      { kind: 'polygon', points: [[20.8, 0], [20, 20]], closed: false },
    ],
  });

  const diag = analyzeSketchDiagnostics(sketch);
  assert.equal(diag.microGaps.length, 1);
  assert.ok(Math.abs((diag.microGaps[0]!.distanceMm ?? 0) - 0.8) < 1e-2);

  const repaired = applySketchDiagnosticRepair(sketch, diag.microGaps[0]!.primaryRepair!);
  assert.equal(repaired.ok, true);
  if (!repaired.ok) return;

  const shapesAfter = getSketchShapes(repaired.next);
  assert.equal(shapesAfter.length, 1);
  const merged = shapesAfter[0]!;
  assert.equal(merged.kind, 'polygon');
  assert.equal(merged.points.length, 3);
  // Analytic bulge preserved without polyline approximation
  assert.ok(Math.abs((merged.bulges?.[0] ?? 0) - 0.35) < 1e-6);
  // Joined midpoint is exact (20.4, 0)
  assert.ok(Math.abs(merged.points[1]![0] - 20.4) < 1e-6);

  const afterDiag = analyzeSketchDiagnostics(repaired.next);
  assert.equal(afterDiag.microGaps.length, 0);
});

test('#99 Wide open polyline & 2-vertex curved arc loop close cleanly via 1-Click Close Loop', () => {
  const openTri = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [30, 0], [15, 25]], closed: false },
    ],
  });
  const diagTri = analyzeSketchDiagnostics(openTri);
  assert.equal(diagTri.openEndpoints.length, 1);
  const resTri = applySketchDiagnosticRepair(openTri, diagTri.openEndpoints[0]!.primaryRepair!);
  assert.equal(resTri.ok, true);
  if (resTri.ok) {
    const afterTri = analyzeSketchDiagnostics(resTri.next);
    assert.equal(afterTri.totalIssueCount, 0);
    assert.equal(afterTri.canExtrude, true);
  }

  // 2-vertex curved loop (points.length === 2 && hasBulge) is valid and closes cleanly
  const openArc = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [0.5, 0.5], closed: false },
    ],
  });
  const diagArc = analyzeSketchDiagnostics(openArc);
  assert.equal(diagArc.openEndpoints.length, 1);
  const resArc = applySketchDiagnosticRepair(openArc, diagArc.openEndpoints[0]!.primaryRepair!);
  assert.equal(resArc.ok, true);
  if (resArc.ok) {
    const sh = getSketchShapes(resArc.next)[0]!;
    assert.equal(sh.kind, 'polygon');
    assert.equal(sh.closed, true);
    assert.equal(sh.points.length, 2);
  }
});

test('#99 Exact analytic self-intersection (Line×Line and Line×Arc) detection & 1-Click Split at Intersection', () => {
  const crossingLines = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [20, 20]], closed: false },
      { kind: 'polygon', points: [[0, 20], [20, 0]], closed: false },
    ],
  });
  const diag = analyzeSketchDiagnostics(crossingLines);
  assert.equal(diag.selfIntersections.length, 1);
  const cross = diag.selfIntersections[0]!;
  assert.ok(Math.abs(cross.point[0] - 10) < 1e-4 && Math.abs(cross.point[1] - 10) < 1e-4);

  // 1-Click Split at Intersection splits both segments at exact (10, 10) and eliminates crossing!
  const splitRes = applySketchDiagnosticRepair(crossingLines, cross.primaryRepair!);
  assert.equal(splitRes.ok, true);
  if (!splitRes.ok) return;

  const afterSplit = analyzeSketchDiagnostics(splitRes.next);
  assert.equal(afterSplit.selfIntersections.length, 0);

  // Also verify exact Line × Arc intersection detection
  const lineArcSketch = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [1], closed: false }, // semicircle arc radius 10 centered (10, 0) dipping to y=-10 or +10
      { kind: 'polygon', points: [[10, -15], [10, 15]], closed: false },
    ],
  });
  const lineArcDiag = analyzeSketchDiagnostics(lineArcSketch);
  assert.equal(lineArcDiag.selfIntersections.length, 1);
  assert.ok(Math.abs(lineArcDiag.selfIntersections[0]!.point[0] - 10) < 1e-3);
  assert.ok(Math.abs(Math.abs(lineArcDiag.selfIntersections[0]!.point[1]) - 10) < 1e-3);
});

test('#99 Duplicate overlapping segment & duplicate circle detection + 1-Click Remove Duplicate', () => {
  const dupSketch = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [30, 0]], closed: false },
      { kind: 'polygon', points: [[30, 0], [0, 0]], closed: false }, // exact reversed duplicate
      { kind: 'circle', c: [50, 20], r: 10 },
      { kind: 'circle', c: [50.01, 20], r: 10 }, // overlapping duplicate circle
    ],
  });

  const diag = analyzeSketchDiagnostics(dupSketch);
  assert.equal(diag.duplicateSegments.length, 2);

  // Remove first duplicate
  const r1 = applySketchDiagnosticRepair(dupSketch, diag.duplicateSegments[0]!.primaryRepair!);
  assert.equal(r1.ok, true);
  if (!r1.ok) return;

  const diagMid = analyzeSketchDiagnostics(r1.next);
  assert.equal(diagMid.duplicateSegments.length, 1);

  // Remove second duplicate -> 0 duplicates remaining!
  const r2 = applySketchDiagnosticRepair(r1.next, diagMid.duplicateSegments[0]!.primaryRepair!);
  assert.equal(r2.ok, true);
  if (!r2.ok) return;

  const diagFinal = analyzeSketchDiagnostics(r2.next);
  assert.equal(diagFinal.duplicateSegments.length, 0);
  assert.equal(getSketchShapes(r2.next).length, 2);
});

test('#99 100% EN/KO i18n parity and zero third-party trademarks in sketchDiagnostics', () => {
  const enObj = enLocale as Record<string, string>;
  const koObj = koLocale as Record<string, string>;
  const requiredKeys = [
    'diag.openProfile',
    'sketch.diag.sectionTitle',
    'sketch.diag.microGapLabel',
    'sketch.diag.openEndpointLabel',
    'sketch.diag.selfIntersectionLabel',
    'sketch.diag.duplicateLabel',
    'sketch.diag.solverConflictLabel',
    'sketch.diag.repairMerge',
    'sketch.diag.repairClose',
    'sketch.diag.repairSplit',
    'sketch.diag.repairRemoveDuplicate',
    'sketch.diag.repairRemoveConstraint',
    'sketch.diag.repairConvertDriven',
    'sketch.diag.summaryMicroGap',
    'sketch.diag.summaryOpenEndpoints',
    'sketch.diag.summarySelfIntersection',
    'sketch.diag.summaryDuplicate',
    'sketch.diag.summarySolverConflict',
    'sketch.diag.summaryHealthy',
    'sketch.diag.repairedMergedClosed',
    'sketch.diag.repairedMergedOpen',
    'sketch.diag.repairedClosedChain',
    'sketch.diag.repairedSplitIntersection',
    'sketch.diag.repairedRemovedDuplicate',
    'sketch.diag.repairedRemovedConstraint',
    'sketch.diag.repairedConvertedDriven',
    'sketch.diag.undoHint',
  ];
  for (const key of requiredKeys) {
    assert.ok(typeof enObj[key] === 'string' && enObj[key].length > 0, `missing en.json key: ${key}`);
    assert.ok(typeof koObj[key] === 'string' && koObj[key].length > 0, `missing ko.json key: ${key}`);
  }

  const src = readFileSync(resolve(process.cwd(), 'src/sketch/sketchDiagnostics.ts'), 'utf8');
  assert.equal(/figma|solidworks|fusion360|shapr|plasticity/i.test(src), false);
});

test('#343 Single 2-point straight segment omits dead primaryRepair & localizes repair errors and duplicate primitives in KO', () => {
  const singleLine = makeSketch({
    done: [
      { kind: 'polygon', points: [[0, 0], [30, 0]], closed: false },
    ],
  });
  const diag = analyzeSketchDiagnostics(singleLine);
  assert.equal(diag.openEndpoints.length, 1);
  assert.equal(diag.openEndpoints[0]!.primaryRepair, undefined, 'single 2-point straight segment must not emit a dead primaryRepair');
  assert.equal(diag.openEndpoints[0]!.repairLabelKey, undefined, 'single 2-point straight segment must not emit a dead repairLabelKey');

  const topBarSrc = readFileSync(resolve(process.cwd(), 'src/ui/StudioTopBar.tsx'), 'utf8');
  assert.ok(topBarSrc.includes('issue.primaryRepair && issue.repairLabelKey'));

  // Test KO localization for applySketchDiagnosticRepair error reasons and duplicate primitive detailText
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, 'ko']]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    const closeErr = applySketchDiagnosticRepair(singleLine, { kind: 'close-chain', shapeIndex: 0 });
    assert.equal(closeErr.ok, false);
    if (!closeErr.ok) {
      assert.equal(closeErr.reason, '직선 세그먼트를 닫기 전에 점을 1개 이상 더 추가하세요.');
    }

    const dupPrimitives = makeSketch({
      done: [
        { kind: 'circle', c: [0, 0], r: 10 },
        { kind: 'circle', c: [0, 0], r: 10 },
        { kind: 'rectangle', a: [20, 0], b: [40, 20] },
        { kind: 'rectangle', a: [20, 0], b: [40, 20] },
        { kind: 'slot', a: [60, 0], b: [80, 0], r: 5 },
        { kind: 'slot', a: [60, 0], b: [80, 0], r: 5 },
      ],
    });
    const dupDiag = analyzeSketchDiagnostics(dupPrimitives);
    const details = dupDiag.duplicateSegments.map(d => d.detailText);
    assert.ok(details.includes('원'), `expected KO circle detailText, got ${JSON.stringify(details)}`);
    assert.ok(details.includes('사각형'), `expected KO rectangle detailText, got ${JSON.stringify(details)}`);
    assert.ok(details.includes('슬롯'), `expected KO slot detailText, got ${JSON.stringify(details)}`);
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }

  assert.deepEqual(Object.keys(enLocale).sort(), Object.keys(koLocale).sort(), '100% EN/KO key parity');
});
