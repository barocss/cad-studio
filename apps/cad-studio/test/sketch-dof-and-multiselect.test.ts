import assert from 'node:assert/strict';
import test from 'node:test';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { GcsSketchDiagnostics, SketchShape, SketchState, SolveResult } from '@barocss/cad-model/sketch';
import { xyPlane } from '@barocss/cad-model/sketch';
import { lookOf } from '@barocss/cad-model/app';
import {
  buildSketchDofReport,
  computeSketchDofReport,
  sketchEntityZoomBounds,
  type SketchMobilitySnapshot,
} from '../src/sketch/sketchDofReport';
import { SKETCH_CONSTRAINT_PRESETS } from '../src/sketch/sketchRibbonDof';
import { buildHistoryChipSummary } from '../src/ui/historyChipSummary';
import fs from 'node:fs';
import path from 'node:path';
import { applyAdaptiveConstraintWithConflictCheck } from '../src/sketch/constraintContextBar';
import { studioSketchViewportActions } from '../src/viewport/studioSketchViewportActions';
import { applyInlineSegmentDimensionToShapes } from '../src/sketch/inlineSegmentDimension';
import { importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import {
  applyBulkBodyColor,
  applyBulkBodyGhost,
  applyBulkBodyLock,
  applyBulkBodyMaterial,
  applyBulkBodyOpacity,
  applyBulkBodyVisibility,
  buildSelectedBodiesStepDoc,
  findLockedSelectedBodies,
  isBodyLocked,
  resolveTreeBodyClickSelection,
  resolveTreeBodyContextSelection,
  summarizeMultiBodySelection,
} from '../src/app/multiBodyActions';

function makeMockBody(key: string, node: number): BodyResult {
  return {
    key,
    ref: { node, side: 'solid' },
    mesh: {
      positions: new Float32Array(),
      normals: new Float32Array(),
      indices: new Uint32Array(),
      faces: [],
      edges: [],
      bounds: { min: [0, 0, 0], max: [10, 10, 10] },
    },
    volume: 1000,
    area: 600,
    centroid: [5, 5, 5],
  } as unknown as BodyResult;
}

function makeMockDoc(): StudioDoc {
  return {
    format: 'barocss-studio',
    schema: 2,
    parameters: {},
    nodes: [
      { kind: 'library', id: 'n0' } as unknown as StudioDoc['nodes'][number],
      { kind: 'library', id: 'n1' } as unknown as StudioDoc['nodes'][number],
      { kind: 'library', id: 'n2' } as unknown as StudioDoc['nodes'][number],
    ],
    outputs: { b0: { node: 0, side: 'solid' }, b1: { node: 1, side: 'solid' }, b2: { node: 2, side: 'solid' } },
    instances: [
      { id: 'inst-1', name: 'Bolt', doc: { format: 'barocss-studio', schema: 2, parameters: {}, nodes: [] } as StudioDoc, pos: [0, 0, 0], rotation: [0, 0, 0] } as unknown as NonNullable<StudioDoc['instances']>[number],
    ],
  };
}

test('sketchEntityZoomBounds pads points, edges, and circles with a safe minimum span', () => {
  const poly: SketchShape = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
    circles: [{ c: [20, 10], r: 3 }],
  };
  const ptBounds = sketchEntityZoomBounds(poly, { kind: 'point', i: 1 }, 24);
  assert.ok(ptBounds);
  assert.equal(ptBounds[1][0] - ptBounds[0][0], 24);
  assert.equal(ptBounds[1][1] - ptBounds[0][1], 24);
  assert.equal((ptBounds[0][0] + ptBounds[1][0]) / 2, 40);
  assert.equal((ptBounds[0][1] + ptBounds[1][1]) / 2, 0);

  const edgeBounds = sketchEntityZoomBounds(poly, { kind: 'edge', i: 0 }, 24);
  assert.ok(edgeBounds);
  assert.ok(edgeBounds[1][0] - edgeBounds[0][0] > 40);
  assert.equal((edgeBounds[0][0] + edgeBounds[1][0]) / 2, 20);

  const circleBounds = sketchEntityZoomBounds(poly, { kind: 'circle', i: 0 }, 24);
  assert.ok(circleBounds);
  assert.equal((circleBounds[0][0] + circleBounds[1][0]) / 2, 20);
  assert.equal((circleBounds[0][1] + circleBounds[1][1]) / 2, 10);
});

test('buildSketchDofReport lists clickable under-constrained points, edges, and circles without duplicates', () => {
  const poly: SketchShape = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [50, 0], [50, 30], [0, 30]],
    circles: [{ c: [25, 15], r: 6 }],
  };
  const solved: SolveResult = {
    ok: true,
    points: [[0, 0], [50, 0], [50, 30], [0, 30]],
    bulges: [0, 0, 0, 0],
    rank: 6,
    dof: 3,
    rows: 6,
  } as unknown as SolveResult;
  const gcsDiagnostics: GcsSketchDiagnostics = {
    vertexFreedoms: [
      { pointIndex: 0, status: 'fully-constrained', freeDof: 0, freeDirections: [] },
      { pointIndex: 1, status: 'under-constrained', freeDof: 1, freeDirections: [[1, 0]] },
      { pointIndex: 2, status: 'under-constrained', freeDof: 2, freeDirections: [[1, 0], [0, 1]] },
    ],
    minimalConflictingIds: [],
    singleRemovalFixes: [],
  } as unknown as GcsSketchDiagnostics;
  const mobility: SketchMobilitySnapshot = {
    points: [1, 3],
    edges: [1],
    directions: [
      { point: 1, motion: { dimension: 1, direction: [1, 0] } },
      { point: 3, motion: { dimension: 1, direction: [0, 1] } },
    ],
    circleDirections: [{ circle: 0, motion: { dimension: 2 } }],
  };

  const report = buildSketchDofReport({ shape: poly, solved, gcsDiagnostics, mobility });
  assert.ok(report);
  assert.equal(report.status, 'under-constrained');
  assert.equal(report.dof, 3);
  const ids = report.items.map(i => i.id);
  assert.deepEqual(ids, ['point:1', 'point:2', 'point:3', 'edge:1', 'circle:0']);
  for (const item of report.items) {
    assert.ok(item.pick, `expected pick on ${item.id}`);
    assert.ok(item.bounds, `expected zoom bounds on ${item.id}`);
  }
  assert.match(report.items[0].detail, /slides along X/);
  assert.match(report.items[1].detail, /2 DOF/);
});

test('buildSketchDofReport detects fully-constrained and over-constrained states', () => {
  const poly: SketchShape = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
  };
  const full = buildSketchDofReport({
    shape: poly,
    solved: { ok: true, points: poly.points, bulges: [0, 0, 0, 0], rank: 8, dof: 0, rows: 8 } as unknown as SolveResult,
  });
  assert.ok(full);
  assert.equal(full.status, 'fully-constrained');
  assert.equal(full.dof, 0);
  assert.equal(full.items.length, 0);

  const conflict = buildSketchDofReport({
    shape: poly,
    solved: { ok: false, reason: 'Over-constrained' } as unknown as SolveResult,
    conflictIds: ['c-len-0', 'c-hv-1'],
  });
  assert.ok(conflict);
  assert.equal(conflict.status, 'over-constrained');
  assert.deepEqual(conflict.conflictIds, ['c-len-0', 'c-hv-1']);
  assert.equal(conflict.items.length, 2);
  assert.equal(conflict.items[0].kind, 'conflict');
});

test('resolveTreeBodyClickSelection supports plain, Cmd/Ctrl toggle, and Shift range selection', () => {
  assert.deepEqual(
    resolveTreeBodyClickSelection([], 1, 4, { shiftKey: false, metaKey: false, ctrlKey: false }, null),
    [1],
  );
  assert.deepEqual(
    resolveTreeBodyClickSelection([1], 3, 4, { shiftKey: false, metaKey: true, ctrlKey: false }, 1),
    [1, 3],
  );
  assert.deepEqual(
    resolveTreeBodyClickSelection([1, 3], 1, 4, { shiftKey: false, metaKey: false, ctrlKey: true }, 1),
    [3],
  );
  assert.deepEqual(
    resolveTreeBodyClickSelection([0], 3, 4, { shiftKey: true, metaKey: false, ctrlKey: false }, 0),
    [0, 1, 2, 3],
  );
  assert.deepEqual(resolveTreeBodyContextSelection([0, 2], 2), [0, 2]);
  assert.deepEqual(resolveTreeBodyContextSelection([0, 2], 1), [1]);
});

test('multi-body bulk actions apply visibility, lock, ghost, material, color, and opacity to ALL selected bodies in one commit', () => {
  const doc0 = makeMockDoc();
  const bodies = [makeMockBody('b0', 0), makeMockBody('b1', 1), makeMockBody('b2', 2)];

  const docHidden = applyBulkBodyVisibility(doc0, bodies, [0, 2], true);
  assert.equal(lookOf(docHidden, bodies[0]).hidden, true);
  assert.equal(lookOf(docHidden, bodies[1]).hidden, undefined);
  assert.equal(lookOf(docHidden, bodies[2]).hidden, true);

  const docLocked = applyBulkBodyLock(doc0, bodies, [0, 1], true);
  assert.equal(isBodyLocked(docLocked, bodies[0]), true);
  assert.equal(isBodyLocked(docLocked, bodies[1]), true);
  assert.equal(isBodyLocked(docLocked, bodies[2]), false);
  assert.equal(findLockedSelectedBodies(docLocked, bodies, [0, 1, 2]).length, 2);

  const docUnlocked = applyBulkBodyLock(docLocked, bodies, [0, 1], false);
  assert.equal(isBodyLocked(docUnlocked, bodies[0]), false);
  assert.equal(isBodyLocked(docUnlocked, bodies[1]), false);

  const docMat = applyBulkBodyMaterial(doc0, bodies, [0, 1], 'steel304');
  assert.equal(lookOf(docMat, bodies[0]).material, 'steel304');
  assert.equal(lookOf(docMat, bodies[1]).material, 'steel304');
  assert.equal(lookOf(docMat, bodies[2]).material, undefined);

  const summaryUniform = summarizeMultiBodySelection(docMat, bodies, [0, 1], 'al6061');
  assert.equal(summaryUniform.mixedMaterial, false);
  assert.equal(summaryUniform.sharedMaterialId, 'steel304');

  const summaryMixed = summarizeMultiBodySelection(docMat, bodies, [0, 2], 'al6061');
  assert.equal(summaryMixed.mixedMaterial, true);
  assert.equal(summaryMixed.sharedMaterialId, null);

  const docStyled = applyBulkBodyOpacity(
    applyBulkBodyColor(applyBulkBodyGhost(doc0, bodies, [0, 2], true), bodies, [0, 2], '#4a90d9'),
    bodies,
    [0, 2],
    50,
  );
  assert.equal(lookOf(docStyled, bodies[0]).ghost, true);
  assert.equal(lookOf(docStyled, bodies[0]).color, '#4a90d9');
  assert.equal(lookOf(docStyled, bodies[0]).opacity, 0.5);
  assert.equal(lookOf(docStyled, bodies[2]).color, '#4a90d9');
  assert.equal(lookOf(docStyled, bodies[1]).color, undefined);
});

test('buildSelectedBodiesStepDoc isolates only selected root bodies as visible without mutating source doc', () => {
  const doc0 = makeMockDoc();
  const bodies = [makeMockBody('b0', 0), makeMockBody('b1', 1), makeMockBody('b2', 2)];
  const docWithHiddenSelected = applyBulkBodyVisibility(doc0, bodies, [2], true);

  const scoped = buildSelectedBodiesStepDoc(docWithHiddenSelected, docWithHiddenSelected, bodies, [0, 2]);
  assert.equal(lookOf(scoped, bodies[0]).hidden, undefined);
  assert.equal(lookOf(scoped, bodies[1]).hidden, true);
  assert.equal(lookOf(scoped, bodies[2]).hidden, undefined);
  assert.equal(scoped.instances?.[0].hidden, true);
  // Original document stays untouched
  assert.equal(lookOf(docWithHiddenSelected, bodies[1]).hidden, undefined);
  assert.equal(lookOf(docWithHiddenSelected, bodies[2]).hidden, true);
  assert.equal(docWithHiddenSelected.instances?.[0].hidden, undefined);
});

test('#1463: rectangle driving numeric dimHints reduce DOF while driven reference (60) keeps DOF intact', () => {
  const baseRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [60, 40] };
  assert.equal(buildSketchDofReport({ shape: baseRect, solved: null })?.dof, 4);

  const widthDriving: SketchShape = { ...baseRect, dimHints: { width: '60' } };
  assert.equal(buildSketchDofReport({ shape: widthDriving, solved: null })?.dof, 3);

  const bothDriving: SketchShape = { ...baseRect, dimHints: { width: '60', height: '40' } };
  assert.equal(buildSketchDofReport({ shape: bothDriving, solved: null })?.dof, 2);

  const drivenRef: SketchShape = { ...baseRect, dimHints: { width: '(60)' } };
  assert.equal(buildSketchDofReport({ shape: drivenRef, solved: null })?.dof, 4);
});

test('#1862: computeSketchDofReport aggregates multi-shape DOF after adding an offset rectangle', () => {
  const rect1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const rect2: SketchShape = { kind: 'rectangle', a: [-2, -2], b: [42, 32] };

  const singleSketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: rect1,
    done: [],
    picked: [],
    editDim: null,
  };
  assert.equal(computeSketchDofReport(singleSketch)?.dof, 4);

  const offsetSketch: SketchState = {
    ...singleSketch,
    done: [rect1],
    shape: rect2,
  };
  assert.equal(computeSketchDofReport(offsetSketch)?.dof, 8, 'Adding a second unconstrained rectangle via Offset must increase total DOF from 4 to 8');
});

test('#1862: applying Fix constraint to a rectangle in object mode preserves kind=rectangle even with an edge pick', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: rect,
    done: [],
    picked: [{ kind: 'edge', i: 0 }],
    editDim: null,
  };
  const res = applyAdaptiveConstraintWithConflictCheck(sketch, 'fix', {
    selectedShapeIndices: [0],
    isPathEditing: false,
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.next.shape?.kind, 'rectangle', 'Fix on a rectangle in object mode must NOT convert it into a polygon');
  assert.equal(computeSketchDofReport(res.next)?.dof, 2, 'Fixed undimensioned rectangle locks X/Y (4 -> 2 DOF)');

  const dimRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30], dimHints: { width: '40', height: '30' } };
  const dimRes = applyAdaptiveConstraintWithConflictCheck({ ...sketch, shape: dimRect }, 'fix', {
    selectedShapeIndices: [0],
    isPathEditing: false,
  });
  assert.equal(dimRes.ok, true);
  if (!dimRes.ok) return;
  assert.equal(dimRes.next.shape?.kind, 'rectangle');
  assert.equal(computeSketchDofReport(dimRes.next)?.dof, 0, 'Fixed 40x30 dimensioned rectangle must report 0 DOF');
});

test('rectangle inline onDimCommit records history (fromPanel=true), reduces 4 DOF to 2 DOF, and flags opposite-edge over-constraint', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [107.2, 48] };
  let live: SketchShape | null = rect;
  const recordedFromPanel: boolean[] = [];
  let currentSketch: SketchState = {
    plane: xyPlane(),
    tool: 'dimension',
    shape: rect,
    done: [],
    picked: [],
    editDim: 'width',
  };
  const actions = studioSketchViewportActions({
    liveShape: { current: live } as { current: SketchShape | null },
    sketch: currentSketch,
    currentSketchSource: () => undefined,
    setSketch: updater => {
      currentSketch = typeof updater === 'function' ? (updater(currentSketch) ?? currentSketch) : (updater ?? currentSketch);
    },
    setSketchError: () => {},
    clearOutlinePickIssue: () => {},
    updateCircleDiameter: () => {},
    setConstraintConflict: () => {},
    updateShape: (nextShape, fromPanel) => {
      recordedFromPanel.push(Boolean(fromPanel));
      live = nextShape;
      currentSketch = { ...currentSketch, shape: nextShape };
    },
    trimSketch: () => {},
  });
  actions.onDimCommit?.('width', 30, rect);
  assert.equal(recordedFromPanel[0], true, 'Rectangle dimension commit must pass fromPanel=true so draftHistory records Undo/Redo');
  assert.equal(currentSketch.shape?.kind, 'rectangle');
  assert.equal(computeSketchDofReport(currentSketch)?.dof, 3, 'Width dimension must reduce rectangle DOF from 4 to 3');

  const rectW = currentSketch.shape!;
  currentSketch = { ...currentSketch, editDim: 'height' };
  const actions2 = studioSketchViewportActions({
    liveShape: { current: rectW } as { current: SketchShape | null },
    sketch: currentSketch,
    currentSketchSource: () => undefined,
    setSketch: updater => {
      currentSketch = typeof updater === 'function' ? (updater(currentSketch) ?? currentSketch) : (updater ?? currentSketch);
    },
    setSketchError: () => {},
    clearOutlinePickIssue: () => {},
    updateCircleDiameter: () => {},
    setConstraintConflict: () => {},
    updateShape: (nextShape, fromPanel) => {
      recordedFromPanel.push(Boolean(fromPanel));
      currentSketch = { ...currentSketch, shape: nextShape };
    },
    trimSketch: () => {},
  });
  actions2.onDimCommit?.('height', 20, rectW);
  assert.equal(recordedFromPanel[1], true);
  assert.equal(computeSketchDofReport(currentSketch)?.dof, 2, 'Width + Height dimensions must reduce rectangle DOF from 4 to 2');

  const net = importSketchToVectorNetwork(currentSketch);
  const topSeg = net.segments.find(s => {
    const va = net.vertices.find(v => v.id === s.startVertexId);
    const vb = net.vertices.find(v => v.id === s.endVertexId);
    return va && vb && Math.abs(va.y - 20) < 1e-3 && Math.abs(vb.y - 20) < 1e-3;
  });
  assert.ok(topSeg, 'Top horizontal segment should exist');
  const conflict = applyInlineSegmentDimensionToShapes([currentSketch.shape!], net, topSeg!.id, 50);
  assert.equal(conflict.handled, true);
  if (conflict.handled) {
    assert.equal(conflict.ok, false, 'Opposite-edge conflicting width dimension must be refused');
  }
});

test('#2013: circle-circle coincident aligns centers and persists, tangent rejects contradictory concentric circles, and multi-shape spline+circle DOF aggregates cleanly', async () => {
  const { splineOutline } = await import('@barocss/cad-model/sketch/spline');
  const { getSketchGeometricConstraints } = await import('../src/sketch/sketch2dTransformCore');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // 1. Two equal-radius circles 15 mm apart: Coincident aligns centers (0 mm gap) & persists constraint
  const c1: SketchShape = { kind: 'circle', c: [0, 0], r: 5 };
  const c2: SketchShape = { kind: 'circle', c: [15, 0], r: 5 };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: c2,
    done: [c1],
    picked: [],
  };
  const coincRes = applyAdaptiveConstraintWithConflictCheck(sketch, 'coincident', {
    selectedShapeIndices: [0, 1],
    isPathEditing: false,
  });
  assert.equal(coincRes.ok, true);
  if (!coincRes.ok) return;
  const shapesAfterCoinc = [...coincRes.next.done, ...(coincRes.next.shape ? [coincRes.next.shape] : [])];
  assert.equal(shapesAfterCoinc.length, 2);
  const movedC1 = shapesAfterCoinc[0] as Extract<SketchShape, { kind: 'circle' }>;
  const movedC2 = shapesAfterCoinc[1] as Extract<SketchShape, { kind: 'circle' }>;
  assert.equal(Math.hypot(movedC2.c[0] - movedC1.c[0], movedC2.c[1] - movedC1.c[1]), 0, 'Coincident must align circle centers to 0 mm distance');
  assert.ok(getSketchGeometricConstraints(coincRes.next).some(g => g.kind === 'coincident'), 'Coincident constraint must be persisted on sketch');

  // 2. Contradictory Tangent after Coincident MUST be refused with conflict message (never false success toast)
  const tangentConflict = applyAdaptiveConstraintWithConflictCheck(coincRes.next, 'tangent', {
    selectedShapeIndices: [0, 1],
    isPathEditing: false,
  });
  assert.equal(tangentConflict.ok, false, 'Tangent on concentric (coincident) circles must be refused as contradictory');
  assert.match(tangentConflict.reason, /conflict|모순/i);

  // 3. Reverse direction: Tangent on disjoint circles succeeds & persists, then Coincident is refused
  const tangentOk = applyAdaptiveConstraintWithConflictCheck(sketch, 'tangent', {
    selectedShapeIndices: [0, 1],
    isPathEditing: false,
  });
  assert.equal(tangentOk.ok, true);
  if (!tangentOk.ok) return;
  const coincConflict = applyAdaptiveConstraintWithConflictCheck(tangentOk.next, 'coincident', {
    selectedShapeIndices: [0, 1],
    isPathEditing: false,
  });
  assert.equal(coincConflict.ok, false, 'Coincident on tangent circles must be refused as contradictory');

  // 4. Multi-shape DOF: 4-pt fit spline + Ø10 circle must aggregate total DOF (never drop to 3)
  const fit: [number, number][] = [[0, 0], [10, 8], [20, -4], [30, 6]];
  const sp = splineOutline(fit, false);
  const splineShape: SketchShape = {
    kind: 'polygon',
    points: sp.points,
    bulges: sp.bulges,
    closed: false,
    fromSpline: true,
    spline: { fit, closed: false },
  };
  const splineOnlyDof = computeSketchDofReport({ plane: xyPlane(), tool: 'select', shape: splineShape, done: [], picked: [] })?.dof ?? 0;
  const combinedDof = computeSketchDofReport({ plane: xyPlane(), tool: 'select', shape: { kind: 'circle', c: [40, 0], r: 5 }, done: [splineShape], picked: [] })?.dof ?? 0;
  assert.ok(combinedDof > splineOnlyDof && combinedDof >= 3, `Expected combined spline+circle DOF (${combinedDof}) > spline-only DOF (${splineOnlyDof})`);

  // 5. KO inferred edge direction labels localized cleanly (no raw 'edge 1 cw' leak)
  assert.equal(studioT('ko', 'sketch.inferred.edgeCw', { index: '1' }), '모서리 1 시계');
  assert.equal(studioT('ko', 'sketch.inferred.edgeCcw', { index: '4' }), '모서리 4 반시계');
});

test('#2013 follow-up: fit-point spline Enter finish, sequential sketch numbering, and KO Sketch · circle header', async () => {
  const { splineOutline } = await import('@barocss/cad-model/sketch/spline');
  const { finishActiveOpenSketchChain, hasActiveOpenSketchChain } = await import('../src/sketch/sketchUxV2');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { SketchRow } = await import('../src/ui/BrowserGeometryRows');

  // 1. Fit-point spline open chain detection & Enter commit
  const fit1: [number, number][] = [[0, 0]];
  const sp1 = splineOutline([[0, 0], [10, 0]], false);
  const onePtSpline: SketchState = {
    plane: xyPlane(),
    tool: 'spline',
    shape: { kind: 'polygon', points: sp1.points, bulges: sp1.bulges, closed: false, fromSpline: true, spline: { fit: fit1, closed: false } },
    done: [],
    picked: [],
  };
  assert.equal(hasActiveOpenSketchChain(onePtSpline), false, 'Single fit-point spline is not yet finishable');

  const fit4: [number, number][] = [[0, 0], [10, 8], [20, -4], [30, 6]];
  const sp4 = splineOutline(fit4, false);
  const fourPtSpline: SketchState = {
    plane: xyPlane(),
    tool: 'spline',
    shape: { kind: 'polygon', points: sp4.points, bulges: sp4.bulges, closed: false, fromSpline: true, spline: { fit: fit4, closed: false } },
    done: [],
    picked: [],
  };
  assert.equal(hasActiveOpenSketchChain(fourPtSpline), true, 'Open >=2 fit-point spline must be finishable with Enter');
  const finishedSpline = finishActiveOpenSketchChain(fourPtSpline);
  assert.ok(finishedSpline, 'finishActiveOpenSketchChain must commit an open fit-point spline');
  assert.equal(finishedSpline!.tool, 'spline', 'Spline tool remains armed after Enter finish');
  assert.equal(finishedSpline!.shape, null, 'Active draft shape clears after Enter finish');
  assert.equal(finishedSpline!.done?.length, 1, 'Committed spline moves into draft.done for Undo/Redo');
  const committed = finishedSpline!.done![0] as Extract<SketchShape, { kind: 'polygon' }>;
  assert.equal(committed.fromSpline, true);
  assert.equal(committed.closed, false);
  assert.equal(committed.pending, false);
  assert.deepEqual(committed.spline?.fit, fit4);

  const closedSpline: SketchState = {
    ...fourPtSpline,
    shape: { kind: 'polygon', points: sp4.points, bulges: sp4.bulges, closed: true, fromSpline: true, spline: { fit: fit4, closed: true } },
  };
  assert.equal(hasActiveOpenSketchChain(closedSpline), false, 'Closed spline must not trigger open-chain Enter finish');

  // 2. Sequential sketch numbering ignores intervening solid/fillet/plane nodes
  const mockDoc = {
    nodes: [
      { kind: 'sketch', profile: 'circle', c: [0, 0], r: 5 },
      { kind: 'extrude', sketch: 0, height: 10 },
      { kind: 'fillet', radius: 1, edges: [] },
      { kind: 'offset-plane', base: 'xy', offset: 20 },
      { kind: 'sketch', profile: 'rectangle', a: [0, 0], b: [10, 10] },
    ],
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;
  const collectText = (node: unknown): string => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(collectText).join('');
    const props = (node as { props?: { children?: unknown } }).props;
    return props ? collectText(props.children) : '';
  };
  const row0 = SketchRow({ doc: mockDoc, index: 0, readers: new Set(), onPick: () => {} });
  const row4 = SketchRow({ doc: mockDoc, index: 4, readers: new Set(), onPick: () => {} });
  assert.match(collectText(row0), /Sketch 1|스케치 1/);
  assert.match(collectText(row4), /Sketch 2|스케치 2/);
  assert.doesNotMatch(collectText(row4), /Sketch 5|스케치 5/);

  // 3. Mixed-case `Sketch · circle` & related headers localize completely in KO
  assert.equal(formatTreeFeatureLabel('Sketch · circle', 'ko'), '스케치 · 원');
  assert.equal(formatTreeFeatureLabel('SKETCH · CIRCLE', 'ko'), '스케치 · 원');
  assert.equal(formatTreeFeatureLabel('Sketch · rectangle', 'ko'), '스케치 · 사각형');
  assert.equal(formatTreeFeatureLabel('Sketch · spline', 'ko'), '스케치 · 스플라인');
  assert.equal(formatTreeFeatureLabel('Sketch · equation curve', 'ko'), '스케치 · 방정식 곡선');
});

test('#1902: symmetric glyph uses supported symbol, armed count is 3, hint pill stacks cleanly, and timeline stepTag is localized', () => {
  const ribbonSym = SKETCH_CONSTRAINT_PRESETS.find(s => s.id === 'symmetric');
  assert.equal(ribbonSym?.glyph, '⇔');
  const dockModelSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/sketch/sketchToolDockModel.ts'), 'utf8');
  assert.match(dockModelSrc, /id:\s*'symmetric'[^}]*glyph:\s*'⇔'/);
  assert.doesNotMatch(dockModelSrc, /⫰/);

  const dockSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/SketchToolDock.tsx'), 'utf8');
  assert.match(dockSrc, /pendingConstraintId === 'symmetric' \? 3 : 2/);
  assert.match(dockSrc, /sketch-bottom-hint-pill[^\n]*z-\[45\]/);

  const cssSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/viewport-hud-layout.css'), 'utf8');
  assert.match(cssSrc, /\.sketch-bottom-hint-pill[\s\S]*?z-index:\s*45/);
  assert.match(cssSrc, /\.history-rollback-banner[\s\S]*?word-break:\s*keep-all/);

  const sampleDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 4,
    parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'rectangle', width: 64, height: 32 },
      { id: 'n1', kind: 'extrude', sketch: 0, height: 8 },
    ],
  } as never;
  const summaryKo = buildHistoryChipSummary(sampleDoc, 1, 1, 'ko', { index: 0, total: 2 });
  assert.equal(summaryKo.stepTag, '단계 1 / 2');
  assert.doesNotMatch(summaryKo.tooltip, /undefined/);
});
