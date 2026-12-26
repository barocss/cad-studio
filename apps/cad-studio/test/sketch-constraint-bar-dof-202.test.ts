import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Polygon, SketchState } from '@barocss/cad-model/sketch';
import {
  applyAdaptiveConstraintWithConflictCheck,
  applyConstraintConflictAlternative,
  computeSketchHealthSummary,
  evaluateAdaptiveConstraintsForSelection,
  evaluateUnderConstrainedExtrudeGate,
  removeConstraintGlyphFromSketch,
} from '../src/sketch/constraintContextBar';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

const XY_PLANE = {
  origin: [0, 0, 0] as [number, number, number],
  normal: [0, 0, 1] as [number, number, number],
  xAxis: [1, 0, 0] as [number, number, number],
};

function makeQuadSketch(overrides: Partial<Polygon> = {}, picked: SketchState['picked'] = []): SketchState {
  const poly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [40, 0], [40, 24], [0, 24]],
    closed: true,
    ...overrides,
  };
  return {
    plane: XY_PLANE,
    tool: 'select',
    shape: poly,
    base: null,
    picked,
  };
}

test('#202 AC1: Selecting 2 entities activates ONLY geometrically valid constraints and explains why every remaining constraint is disabled', () => {
  // 2 straight edges selected -> Parallel, Perpendicular, Equal, Distance enabled; Tangent, Coincident, Horizontal, Vertical, Symmetric, Fix disabled with explicit reasons
  const twoStraightEdges = makeQuadSketch({}, [
    { kind: 'edge', i: 0 },
    { kind: 'edge', i: 2 },
  ]);
  const evalEdges = evaluateAdaptiveConstraintsForSelection(twoStraightEdges);
  assert.equal(evalEdges.hasSelection, true);
  assert.equal(evalEdges.pickedCount, 2);

  const enabledIds = new Set(evalEdges.enabledItems.map(i => i.id));
  assert.equal(enabledIds.has('parallel'), true);
  assert.equal(enabledIds.has('perpendicular'), true);
  assert.equal(enabledIds.has('equal'), true);
  assert.equal(enabledIds.has('distance'), true);
  assert.equal(enabledIds.has('tangent'), false);
  assert.equal(enabledIds.has('coincident'), false);

  // Every disabled constraint MUST carry an explicit non-empty i18n reason in both EN and KO
  assert.ok(evalEdges.disabledItems.length >= 4);
  for (const item of evalEdges.disabledItems) {
    assert.ok(item.disabledReasonKey, `disabled constraint ${item.id} must specify disabledReasonKey`);
    assert.ok(translate('en', item.disabledReasonKey!).length > 5);
    assert.ok(translate('ko', item.disabledReasonKey!).length > 5);
  }

  // 1 arc edge + 1 straight edge -> Tangent enabled, Parallel/Horizontal disabled with reason
  const arcAndLine = makeQuadSketch(
    { bulges: [0, 0.35, 0, 0] },
    [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 1 }],
  );
  const evalArcLine = evaluateAdaptiveConstraintsForSelection(arcAndLine);
  const arcEnabled = new Set(evalArcLine.enabledItems.map(i => i.id));
  assert.equal(arcEnabled.has('tangent'), true);
  assert.equal(arcEnabled.has('parallel'), false);
  const parallelDisabled = evalArcLine.disabledItems.find(i => i.id === 'parallel');
  assert.ok(parallelDisabled?.disabledReasonKey);
});

test('#202 Object Mode & Path Edit selection (40mm line, 32x18 rect, multi-select, path edit) activates Adaptive Constraint Context Bar', () => {
  // 1) 40mm open straight line selected via Object Mode (`selectedShapeIndices: [0]`, empty `sketch.picked`)
  const openLineSketch: SketchState = {
    plane: XY_PLANE,
    tool: 'select',
    shape: { kind: 'polygon', points: [[0, 0], [34.64, 20]], closed: false },
    base: null,
    picked: [],
  };
  const lineEval = evaluateAdaptiveConstraintsForSelection(openLineSketch, { selectedShapeIndices: [0] });
  assert.equal(lineEval.hasSelection, true);
  const lineEnabled = new Set(lineEval.enabledItems.map(i => i.id));
  assert.equal(lineEnabled.has('horizontal'), true, '40mm line must enable Horizontal (수평)');
  assert.equal(lineEnabled.has('vertical'), true, '40mm line must enable Vertical (수직)');
  assert.equal(lineEnabled.has('dimension'), true, '40mm line must enable Dimension (치수)');
  assert.equal(lineEnabled.has('fix'), true, '40mm line must enable Fix (고정)');
  assert.equal(lineEnabled.has('parallel'), false);

  // Applying Horizontal on the 40mm line snaps endpoints & records hv.h=[0]
  const appliedH = applyAdaptiveConstraintWithConflictCheck(openLineSketch, 'horizontal', { selectedShapeIndices: [0] });
  assert.equal(appliedH.ok, true);
  if (appliedH.ok) {
    assert.equal((appliedH.next.shape as Polygon).hv?.h?.includes(0), true);
    // Applying Vertical immediately after MUST be rejected with conflict set!
    const conflictV = applyAdaptiveConstraintWithConflictCheck(appliedH.next, 'vertical', { selectedShapeIndices: [0] });
    assert.equal(conflictV.ok, false);
  }

  // Applying Dimension on the 40mm line locks driving length 40mm
  const appliedDim = applyAdaptiveConstraintWithConflictCheck(openLineSketch, 'dimension', { selectedShapeIndices: [0] });
  assert.equal(appliedDim.ok, true);
  if (appliedDim.ok) {
    assert.ok(Math.abs(((appliedDim.next.shape as Polygon).lengths?.[0] ?? 0) - 40) < 0.05);
  }

  // 2) 32x18 rectangle selected in Object Mode
  const rectSketch: SketchState = {
    plane: XY_PLANE,
    tool: 'select',
    shape: { kind: 'rectangle', a: [0, 0], b: [32, 18] },
    base: null,
    picked: [],
  };
  const rectEval = evaluateAdaptiveConstraintsForSelection(rectSketch, { selectedShapeIndices: [0] });
  assert.equal(rectEval.hasSelection, true);
  assert.equal(rectEval.enabledItems.some(i => i.id === 'dimension'), true);

  // 3) Multi-selection of 2 straight lines in Object Mode -> Parallel / Perpendicular / Equal / Distance enabled!
  const twoLinesSketch: SketchState = {
    plane: XY_PLANE,
    tool: 'select',
    done: [{ kind: 'polygon', points: [[0, 0], [40, 0]], closed: false }],
    shape: { kind: 'polygon', points: [[0, 20], [40, 25]], closed: false },
    base: null,
    picked: [],
  };
  const multiEval = evaluateAdaptiveConstraintsForSelection(twoLinesSketch, { selectedShapeIndices: [0, 1] });
  assert.equal(multiEval.hasSelection, true);
  const multiEnabled = new Set(multiEval.enabledItems.map(i => i.id));
  assert.equal(multiEnabled.has('parallel'), true);
  assert.equal(multiEnabled.has('perpendicular'), true);
  assert.equal(multiEnabled.has('equal'), true);
  assert.equal(multiEnabled.has('distance'), true);

  // 4) Path Edit Mode with 1 selected vertex -> Fix enabled!
  const pathEval = evaluateAdaptiveConstraintsForSelection(rectSketch, {
    isPathEditing: true,
    pathEditShapeIndex: 0,
    pathEditVertexCount: 1,
    pathEditSegmentCount: 0,
  });
  assert.equal(pathEval.hasSelection, true);
  assert.equal(pathEval.enabledItems.some(i => i.id === 'fix'), true);
});

test('#202 AC2: Conflicting constraint is rejected without mutating geometry, lists conflict set, and offers 1-click alternative', () => {
  // Edge 0 is already constrained Horizontal -> applying Vertical MUST be rejected with conflict set!
  const horizontalLocked = makeQuadSketch(
    { hv: { h: [0], v: [] } },
    [{ kind: 'edge', i: 0 }],
  );
  const conflictRes = applyAdaptiveConstraintWithConflictCheck(horizontalLocked, 'vertical');
  assert.equal(conflictRes.ok, false);
  if (conflictRes.ok) return;
  assert.equal(conflictRes.rejected, true);
  assert.ok(conflictRes.conflictIds.length >= 1, 'must expose conflicting constraint IDs');
  assert.ok(conflictRes.conflictLabels.length >= 1, 'must expose human-readable conflicting constraint set');
  assert.equal(conflictRes.alternative.kind, 'remove-conflict');

  // Edges 0 and 2 already have different driving lengths (40 vs 25) -> applying Equal MUST be rejected!
  const unequalLengths = makeQuadSketch(
    { lengths: { 0: 40, 2: 25 } },
    [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 2 }],
  );
  const eqConflict = applyAdaptiveConstraintWithConflictCheck(unequalLengths, 'equal');
  assert.equal(eqConflict.ok, false);
  if (eqConflict.ok) return;
  assert.equal(eqConflict.rejected, true);
  assert.ok(eqConflict.conflictIds.length >= 2);
  assert.ok(eqConflict.conflictLabels.some(l => l.includes('40') || l.includes('Length')));

  // Applying the offered 1-click alternative removes the conflicting constraint cleanly
  const altRes = applyConstraintConflictAlternative(horizontalLocked, conflictRes.alternative);
  assert.equal(altRes.ok, true);
  if (!altRes.ok) return;
  assert.equal((altRes.next.shape as Polygon).hv?.h?.includes(0) ?? false, false);

  // Clicking a constraint glyph removes it cleanly
  const withFix = makeQuadSketch(
    { rules: [{ kind: 'fix', point: 0 }] },
    [{ kind: 'point', i: 0 }],
  );
  const removedGlyph = removeConstraintGlyphFromSketch(withFix, 'rule:0');
  assert.equal(removedGlyph.ok, true);
  if (!removedGlyph.ok) return;
  assert.equal((removedGlyph.next.shape as Polygon).rules?.length ?? 0, 0);
});

test('#202 AC3: Live Status Chip metrics update dynamically (DOF, open ends, regions, extrude ready) with clickable zoom targets', () => {
  // 1) Open 2-segment polyline -> 2 open ends, 0 regions, canExtrude = false, clickable open-end jump targets!
  const openSketch: SketchState = {
    plane: XY_PLANE,
    tool: 'polygon',
    shape: { kind: 'polygon', points: [[0, 0], [30, 0], [30, 20]], closed: false },
    base: null,
  };
  const openHealth = computeSketchHealthSummary(openSketch);
  assert.equal(openHealth.openEndCount, 2, 'open chain must report 2 open endpoints');
  assert.equal(openHealth.regionCount, 0);
  assert.equal(openHealth.canExtrude, false);
  assert.equal(openHealth.tone, 'under-defined');
  assert.equal(openHealth.stabilityStrokeColor, '#60a5fa', 'under-defined entities use CAD blue');
  assert.ok(openHealth.jumpItems.some(j => j.category === 'open-end' && j.bounds.length === 2));

  // 2) Close the outline -> 0 open ends, 1 region, canExtrude = true, DOF updates live!
  const closedSketch = makeQuadSketch();
  const closedHealth = computeSketchHealthSummary(closedSketch);
  assert.equal(closedHealth.openEndCount, 0);
  assert.equal(closedHealth.regionCount, 1);
  assert.equal(closedHealth.canExtrude, true);
  assert.ok(closedHealth.dof > 0, 'unconstrained quad still has > 0 DOF');
  assert.ok(closedHealth.jumpItems.some(j => j.category === 'region'));
  assert.ok(closedHealth.primaryJumpTarget !== null, 'chip click must always have a zoom target');
});

test('#202 AC4: Under-constrained extrude is allowed by default with a 1-time session warning; strict gate is opt-in project setting only', () => {
  const closedHealth = computeSketchHealthSummary(makeQuadSketch());
  assert.ok(closedHealth.dof > 0 && closedHealth.canExtrude);

  // First extrude in session -> ALLOWED + showOneTimeWarning = true
  const first = evaluateUnderConstrainedExtrudeGate(closedHealth, {
    requireFullyDefined: false,
    alreadyWarnedThisSession: false,
  });
  assert.equal(first.allow, true);
  assert.equal(first.showOneTimeWarning, true);

  // Second extrude in same session -> ALLOWED + showOneTimeWarning = false (warned strictly ONCE!)
  const second = evaluateUnderConstrainedExtrudeGate(closedHealth, {
    requireFullyDefined: false,
    alreadyWarnedThisSession: true,
  });
  assert.equal(second.allow, true);
  assert.equal(second.showOneTimeWarning, false);

  // Opt-in project setting ON -> blocked cleanly with reason key
  const strict = evaluateUnderConstrainedExtrudeGate(closedHealth, {
    requireFullyDefined: true,
    alreadyWarnedThisSession: false,
  });
  assert.equal(strict.allow, false);
  assert.equal(strict.blockedReasonKey, 'sketch.dof.requireFullyDefinedBlocked');
});

test('#202 EN/KO i18n parity, collapsed expert list, and zero third-party trademarks', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.equal(
    translate('ko', 'sketch.dof.underConstrainedExtrudeWarnHint'),
    '나중에 치수 변경 시 모양이 예상과 다르게 움직일 수 있습니다.',
  );
  assert.ok(translate('en', 'sketch.dof.chipSummary').includes('{dof}'));
  assert.ok(translate('ko', 'sketch.dof.chipSummary').includes('{dof}'));

  const constraintListSrc = readFileSync(path.join(STUDIO_SRC, 'ui/ConstraintList.tsx'), 'utf8');
  assert.match(constraintListSrc, /data-expert-constraint-list-toggle/, 'expert constraint list must be collapsible and collapsed by default');

  for (const rel of [
    'sketch/constraintContextBar.ts',
    'ui/SketchToolDock.tsx',
    'ui/sketchDock/sketchDockHelpers.ts',
    'ui/sketchDock/SketchDockDrawTools.tsx',
    'ui/sketchDock/SketchDockModifyAndConstraintsMenu.tsx',
    'ui/sketchDock/SketchDockContextBars.tsx',
    'ui/sketchDock/SketchDockCornerAndTransformPills.tsx',
    'ui/sketchDock/SketchDockPatternAndAdvancePills.tsx',
    'ui/StudioTopBar.tsx',
  ]) {
    const src = readFileSync(path.join(STUDIO_SRC, rel), 'utf8');
    assert.doesNotMatch(src, /figma|solidworks|fusion360|shapr|plasticity/i, `${rel} must contain zero third-party trademarks`);
  }
});

test('#1384 Midpoint geometric constraint is exposed in catalog/dock and snaps circle center, open line endpoint, and polygon vertex to exact midpoint', () => {
  assert.equal(translate('en', 'sketch.constraint.midpoint'), 'Midpoint');
  assert.equal(translate('ko', 'sketch.constraint.midpoint'), '중간점');
  assert.equal(translate('ko', 'sketch.constraint.short.midpoint'), '중간');

  const dockSrc = readFileSync(path.join(STUDIO_SRC, 'ui/sketchDock/sketchDockHelpers.ts'), 'utf8');
  assert.match(dockSrc, /'midpoint'/, 'SketchToolDock geometric constraint menu must include midpoint');

  // 1. Circle + open line -> circle center snaps to line midpoint
  const line = { kind: 'polygon' as const, points: [[0, 0], [40, 20]] as [number, number][], closed: false };
  const circle = { kind: 'circle' as const, c: [5, 5] as [number, number], r: 6 };
  const sketchCircleLine: SketchState = {
    tool: 'select',
    plane: XY_PLANE,
    shape: circle,
    done: [line],
  };
  const evalCL = evaluateAdaptiveConstraintsForSelection(sketchCircleLine, { selectedShapeIndices: [0, 1] });
  const midCL = evalCL.items.find(i => i.id === 'midpoint');
  assert.equal(midCL?.enabled, true, 'midpoint must be enabled for Circle + straight line');

  const appliedCL = applyAdaptiveConstraintWithConflictCheck(sketchCircleLine, 'midpoint', { selectedShapeIndices: [0, 1] });
  assert.equal(appliedCL.ok, true);
  if (appliedCL.ok) {
    const updatedCircle = getSketchShapes(appliedCL.next).find(s => s.kind === 'circle');
    assert.ok(updatedCircle && updatedCircle.kind === 'circle');
    assert.deepEqual(updatedCircle.c, [20, 10]);
  }

  // 2. Two open lines (anchor + free) -> free line's nearest endpoint snaps to anchor midpoint
  const anchorLine = { kind: 'polygon' as const, points: [[0, 0], [30, 0]] as [number, number][], closed: false, fixed: true } as unknown as SketchState['shape'];
  const freeLine = { kind: 'polygon' as const, points: [[12, 8], [12, 24]] as [number, number][], closed: false };
  const sketchTwoLines: SketchState = {
    tool: 'select',
    plane: XY_PLANE,
    shape: freeLine,
    done: [anchorLine!],
  };
  const appliedLines = applyAdaptiveConstraintWithConflictCheck(sketchTwoLines, 'midpoint', { selectedShapeIndices: [0, 1] });
  assert.equal(appliedLines.ok, true);
  if (appliedLines.ok) {
    const movedLine = getSketchShapes(appliedLines.next)[1];
    assert.ok(movedLine && movedLine.kind === 'polygon');
    assert.deepEqual(movedLine.points[0], [15, 0]);
    assert.deepEqual(movedLine.points[1], [12, 24]);
  }
});
