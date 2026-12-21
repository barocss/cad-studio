import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { profileOf, sketchShapes, xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import type { ModelNode } from '@barocss/cad-model/doc';
import { switchTool, switchToPickingTool } from '../src/app/sketchControls';
import { importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import { applyInlineSegmentDimensionToShapes } from '../src/sketch/inlineSegmentDimension';
import { applyShapesToSketch, getSketchShapes, isShapeFixed, setShapeFixed } from '../src/sketch/sketch2dTransform';
import { detectAnalyticSlotFromPolygon, restoreNativeSlotsOnReopen } from '../src/sketch/restoreNativeSlots';
import {
  applyAdaptiveConstraintWithConflictCheck,
  pickSubEntityForArmedConstraint,
} from '../src/sketch/constraintContextBar';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';
import { formatInlineSketchDimInitialValue, localizeSketchDimensionLabel } from '../src/ui/InlineSketchDimension';
import { awaitingSelectionGuidance, shouldShowSelectionGuidanceOverError } from '../src/app/useFeatureDiagnostic';
import { translateHudFieldLabel, translateNodeChoiceLabel, translateNodeFieldLabel } from '../src/i18n/fieldsRibbonI18n';
import { resolveBodyTreeSteps } from '../src/ui/BodyBrowserRows';

const LOCALES_DIR = path.resolve(process.cwd(), 'src/i18n/locales');

// ============================================================================
// #1175 — Native Shape Preservation Across Dimension Mode & Extrude Re-Edit
// ============================================================================

test('#1175: switchTool to dimension/select preserves native rectangle kind and canonical list order', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [75, 40] };
  const circle: SketchShape = { kind: 'circle', c: [20, 20], r: 8 };
  const slot: SketchShape = { kind: 'slot', a: [40, 20], b: [60, 20], r: 5 };

  const draft: SketchState = {
    plane: xyPlane(),
    tool: 'slot',
    done: [rect, circle],
    shape: slot,
  };

  const inDim = switchTool(draft, 'dimension');
  const orderedDim = getSketchShapes(inDim);
  assert.deepEqual(
    orderedDim.map(s => s.kind),
    ['rectangle', 'circle', 'slot'],
    'Switching to dimension must NOT reorder shapes or convert rectangle to polygon',
  );

  // Apply inline segment dimension (75 -> 80) on the rectangle's horizontal edge
  const net = importSketchToVectorNetwork(inDim);
  const rectHorizSeg = net.segments.find(s => {
    if (s.sourceShapeIndex !== 0 || s.kind !== 'line') return false;
    const va = net.vertices.find(v => v.id === s.startVertexId);
    const vb = net.vertices.find(v => v.id === s.endVertexId);
    return va && vb && Math.abs(va.y - vb.y) < 1e-4;
  });
  assert.ok(rectHorizSeg, 'Expected horizontal segment for native rectangle');

  const applied = applyInlineSegmentDimensionToShapes(orderedDim, net, rectHorizSeg.id, 80);
  assert.equal(applied.handled, true);
  assert.equal(applied.ok, true);
  if (!applied.handled || !applied.ok) return;

  assert.equal(applied.shapeIndex, 0);
  assert.equal(applied.nextShapes[0]?.kind, 'rectangle', 'Rectangle must remain native kind: rectangle');
  const updatedRect = applied.nextShapes[0] as Extract<SketchShape, { kind: 'rectangle' }>;
  assert.equal(Math.abs(updatedRect.b[0] - updatedRect.a[0]), 80);

  const afterSketch = applyShapesToSketch(inDim, applied.nextShapes, applied.shapeIndex);
  assert.deepEqual(
    getSketchShapes(afterSketch).map(s => s.kind),
    ['rectangle', 'circle', 'slot'],
    'Canonical order must stay [rectangle, circle, slot] after inline dim commit',
  );

  // Switching back to select also preserves order & native rectangle
  const backToSelect = switchToPickingTool(afterSketch, 'select');
  assert.deepEqual(
    getSketchShapes(backToSelect).map(s => s.kind),
    ['rectangle', 'circle', 'slot'],
  );
});

test('#1175: restoreNativeSlotsOnReopen restores exact analytic slot and avoids false positives', () => {
  // Exact horizontal slot: a=[10, 20], b=[40, 20], r=6 -> straight edges len 30, semicircles diam 12
  const slotPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [10, 14],
      [40, 14],
      [40, 26],
      [10, 26],
    ],
    bulges: [0, 1, 0, 1],
    ids: ['s0', 's1', 's2', 's3'],
    expressions: { length: '30', width: '12' },
  };
  const restored = detectAnalyticSlotFromPolygon(slotPoly);
  assert.ok(restored, 'Exact 4-vertex semicircular loop must restore to native slot');
  assert.equal(restored.kind, 'slot');
  assert.equal(restored.r, 6);
  assert.deepEqual(restored.a, [10, 20]);
  assert.deepEqual(restored.b, [40, 20]);
  assert.deepEqual(restored.ids, ['s0', 's1', 's2', 's3']);
  assert.deepEqual(restored.expressions, { length: '30', width: '12' });

  // False positive checks:
  // 1. Plain rectangle polygon (bulges all 0)
  const plainRectPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [50, 0], [50, 30], [0, 30]],
    bulges: [0, 0, 0, 0],
  };
  assert.equal(detectAnalyticSlotFromPolygon(plainRectPoly), null);

  // 2. Concave inward arcs (bulge = -1 on CCW loop curves INWARD, not an outward slot)
  const concavePoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[10, 14], [40, 14], [40, 26], [10, 26]],
    bulges: [0, -1, 0, -1],
  };
  assert.equal(detectAnalyticSlotFromPolygon(concavePoly), null);

  // 3. Quarter-circle bulges (not semicircles)
  const quarterArcPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[10, 14], [40, 14], [40, 26], [10, 26]],
    bulges: [0, 0.4142, 0, 0.4142],
  };
  assert.equal(detectAnalyticSlotFromPolygon(quarterArcPoly), null);

  // 4. Full round-trip: Rect + Circle + Slot -> Finish (profileOf) -> Reopen (sketchShapes) -> restoreNativeSlotsOnReopen
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [100, 60] };
  const circle: SketchShape = { kind: 'circle', c: [25, 30], r: 8 };
  const slot: SketchShape = { kind: 'slot', a: [55, 30], b: [80, 30], r: 6 };
  const built = profileOf([rect, circle, slot], {}, { allowNested: true });
  assert.ok(!('error' in built), 'profileOf([rect, circle, slot]) must succeed');
  if ('error' in built) return;

  const reopened = sketchShapes(built.node, {});
  const reopenedAll = restoreNativeSlotsOnReopen([
    ...(reopened.shape ? [reopened.shape] : []),
    ...(reopened.done ?? []),
  ]);
  const kinds = reopenedAll.map(s => s.kind);
  assert.ok(kinds.includes('circle'), 'Reopened sketch must preserve circle');
  assert.ok(kinds.includes('slot'), 'Reopened sketch must restore native slot');
});

// ============================================================================
// #1176 — Armed Constraint Direct Edge Picking & Fix DOF / Honesty
// ============================================================================

test('#1176: armed H/V constraint picks polygon edge directly and applies without V mode', () => {
  const slantedPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [0, 0],
      [40, 6],
      [40, 30],
      [0, 30],
    ],
    bulges: [0, 0, 0, 0],
  };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    done: [],
    shape: slantedPoly,
  };

  // Click near midpoint of edge 0 ([20, 3])
  const subHit = pickSubEntityForArmedConstraint([slantedPoly], [20, 3], 4, 'horizontal');
  assert.ok(subHit, 'Must hit polygon edge directly');
  assert.equal(subHit.shapeIndex, 0);
  assert.deepEqual(subHit.pick, { kind: 'edge', i: 0 });

  const applied = applyAdaptiveConstraintWithConflictCheck(
    { ...sketch, picked: [subHit.pick] },
    'horizontal',
    { selectedShapeIndices: [subHit.shapeIndex], isPathEditing: false },
  );
  assert.equal(applied.ok, true, 'Applying Horizontal on picked polygon edge must succeed');
  if (!applied.ok) return;
  const nextPoly = applied.next.shape as Polygon;
  assert.ok(nextPoly.hv?.h.includes(0), 'Edge 0 must have persistent Horizontal constraint');
});

test('#1176: Fix constraint drops DOF on Circle (3->1->0), Rectangle (4->2->0), and Slot (4->2->0)', () => {
  // Circle
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [20, 20], r: 10 };
  const freeCircleDof = computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: circle });
  assert.equal(freeCircleDof?.dof, 3);

  const fixedCircle = setShapeFixed(circle, true);
  assert.equal(isShapeFixed(fixedCircle), true);
  const fixedCircleDof = computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: fixedCircle });
  assert.equal(fixedCircleDof?.dof, 1, 'Fixed Circle must drop from 3 DOF to 1 DOF');

  const fullyConstrainedCircle: Extract<SketchShape, { kind: 'circle' }> = {
    ...fixedCircle,
    expressions: { diameter: '20' },
  } as Extract<SketchShape, { kind: 'circle' }>;
  const zeroCircleDof = computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: fullyConstrainedCircle });
  assert.equal(zeroCircleDof?.dof, 0);
  assert.equal(zeroCircleDof?.status, 'fully-constrained');

  const unfixedCircle = setShapeFixed(fixedCircle, false);
  assert.equal(isShapeFixed(unfixedCircle), false);
  assert.equal(computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: unfixedCircle })?.dof, 3);

  // Rectangle
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [50, 30] };
  assert.equal(computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: rect })?.dof, 4);
  const fixedRect = setShapeFixed(rect, true);
  assert.equal(computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: fixedRect })?.dof, 2);

  // Slot
  const slot: Extract<SketchShape, { kind: 'slot' }> = { kind: 'slot', a: [10, 10], b: [40, 10], r: 5 };
  assert.equal(computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: slot })?.dof, 4);
  const fixedSlot = setShapeFixed(slot, true);
  assert.equal(computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: fixedSlot })?.dof, 2);
});

test('#1176: multi-shape alignment snap reports honest alignment summary', () => {
  const c1: SketchShape = { kind: 'circle', c: [10, 10], r: 8 };
  const c2: SketchShape = { kind: 'circle', c: [40, 25], r: 5 };
  const sketch: SketchState = { plane: xyPlane(), tool: 'select', done: [c1], shape: c2 };
  const res = applyAdaptiveConstraintWithConflictCheck(sketch, 'coincident', {
    selectedShapeIndices: [0, 1],
    isPathEditing: false,
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.match(res.summary, /aligned|정렬됨/i, 'Multi-shape snap must honestly state alignment');
});

// ============================================================================
// #1177 — 2D Dimension Rounding, Fillet Neutral Prompt, ko i18n, Browser Tree
// ============================================================================

test('#1177: 2-entity distance value rounds to at most 2 decimals and localizes labels', () => {
  assert.equal(formatInlineSketchDimInitialValue(94.33981132056603), '94.34');
  assert.equal(formatInlineSketchDimInitialValue(40.0), '40');
  assert.equal(formatInlineSketchDimInitialValue(94.3398, 'W / 2'), 'W / 2');

  assert.equal(localizeSketchDimensionLabel('Distance point 1 to point 3', 'ko'), '점 1–점 3 거리');
  assert.equal(localizeSketchDimensionLabel('Angle edge 1 to edge 2', 'ko'), '모서리 1–모서리 2 각도');
  assert.equal(localizeSketchDimensionLabel('Length of edge 1', 'ko'), '모서리 1 길이');
});

test('#1177: Fillet with 0 edges shows neutral prompt instead of red error, unless radius <= 0', () => {
  const emptySel = { faces: [], edges: [], bodies: [] };
  const guidance = awaitingSelectionGuidance('fillet', emptySel, 0, false);
  assert.ok(guidance, 'Fillet with 0 edges must produce selection guidance');

  assert.equal(
    shouldShowSelectionGuidanceOverError({
      selectionGuidance: guidance,
      commandId: 'fillet',
      values: { radius: 2 },
    }),
    true,
    'Initial Fillet with 0 edges and valid radius must show neutral info guidance',
  );

  assert.equal(
    shouldShowSelectionGuidanceOverError({
      selectionGuidance: guidance,
      commandId: 'fillet',
      values: { radius: 0 },
    }),
    false,
    'Fillet with radius <= 0 must allow red validation error',
  );
});

test('#1177: Korean locale fixes (zero "(복사됨)" guide artifacts, Loft labels, EN/KO key parity)', () => {
  assert.equal(translateHudFieldLabel('ko', 'Guide (copied)'), '가이드 곡선');
  assert.equal(translateHudFieldLabel('ko', 'Second guide (copied)'), '두 번째 가이드 곡선');
  assert.equal(translateNodeFieldLabel('ko', 'Sections'), '단면');
  assert.equal(translateNodeChoiceLabel('ko', 'Ruled'), '직선 보간');

  // Verify zero "(복사됨)" artifacts in any ko/*.json file
  const koDir = path.join(LOCALES_DIR, 'ko');
  const enDir = path.join(LOCALES_DIR, 'en');
  for (const file of fs.readdirSync(koDir).filter(f => f.endsWith('.json'))) {
    const koRaw = fs.readFileSync(path.join(koDir, file), 'utf8');
    assert.equal(koRaw.includes('(복사됨)'), false, `Unexpected "(복사됨)" artifact in ko/${file}`);
    const enRaw = fs.readFileSync(path.join(enDir, file), 'utf8');
    const koKeys = Object.keys(JSON.parse(koRaw)).sort();
    const enKeys = Object.keys(JSON.parse(enRaw)).sort();
    assert.deepEqual(koKeys, enKeys, `EN/KO key parity mismatch in ${file}`);
  }
});

test('#1177: resolveBodyTreeSteps includes parent sketch for single-extrude body so Show its features is enabled', () => {
  const nodes: ModelNode[] = [
    { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [50, 30] },
    { kind: 'extrude', sketch: 0, depth: 10 },
  ];
  const steps = resolveBodyTreeSteps(nodes, 1);
  assert.deepEqual(steps, [0, 1], 'Single extrude body must expose [sketch, extrude] so Show its features is enabled');
});
