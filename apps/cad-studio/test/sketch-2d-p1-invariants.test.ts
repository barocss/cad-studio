import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { profileOf, sketchShapes, withIds, xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { ellipseShape } from '@barocss/cad-model/sketch/ellipse';
import {
  evaluateSketchBoolean2D,
  flattenSketchBooleanGroup,
  getActiveLiveSketchBooleanOp,
  resolveBooleanTargetIndices,
} from '../src/sketch/vectorNetworkSketch';
import {
  addSketchGeometricConstraint,
  getSketchGeometricConstraints,
  getSketchShapes,
  hitTestSketchShape,
  resolveMirrorAxisForMode,
  withSketchGeometricConstraints,
} from '../src/sketch/sketch2dTransform';
import { reconcileSelectedRegionIds, resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';
import {
  resolvePreselectedParallelDimension,
  resolveTwoSegmentParallelDimension,
} from '../src/viewport/crossShapeDimension';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';
import {
  ADAPTIVE_CONSTRAINT_CATALOG,
  applyAdaptiveConstraintWithConflictCheck,
  evaluateAdaptiveConstraintsForSelection,
} from '../src/sketch/constraintContextBar';
import { findSketchOpenEnds } from '../src/sketch/openEnds';
import { analyzeSketchDiagnostics } from '../src/sketch/sketchDiagnostics';
import { localizeInlineDimensionError } from '../src/app/inlineDimensionHelper';
import { formatTreeFeatureLabel } from '../src/i18n/fieldsRibbonI18n';
import { createPrecisionDrawState, parsePrecisionExpression, resolvePrecisionRectFallbackCursor } from '../src/sketch/precisionDrawInput';
import { applyLinePointAutoConstraints, propagateCoincidentEndpointDrag } from '../src/sketch/autoSnapConstraints';
import { testSingleShapeBoundaryHit } from '../src/sketch/sketch2dBoundsHitTest';
import { collectShapeAlignmentAnchors } from '../src/sketch/sketchAlignmentGuides';
import { finalizeOpenSweepShapes } from '../src/sketch/openPathSweepBridge';
import { shouldAutoRealignOnPlaneChange } from '../src/viewport/sketchCameraFrame';
import { outlineStrokeToClosedProfile } from '../src/sketch/sketchVectorWaveB';
import { sketchProfileSummary } from '../src/ui/sketchSettledStatus';
import { evaluateSeesawFrameAt, solveSeesawBendingCycle, DEFAULT_SEESAW_BENDING_PARAMS } from '../src/ui/seesawBendingModel';
import { saveStudioLocale } from '../src/i18n/studioI18n';
import {
  preserveConstraintsAfterTrim,
  remapGeometricConstraintsAfterTrim,
  trimClickFallback,
} from '../src/sketch/sketchTrimFallback';
import { collectFilletableSketchCorners, evaluateInteractiveCornerChamfer, evaluateInteractiveCornerFillet, findFilletCornerTarget } from '../src/sketch/sketchCornerFillet';
import { classifySketchRegionsForShade, toggleSketchRegionBossHole } from '../src/sketch/sketchRegionShade';
import { restoreNativeSlotsOnReopen } from '../src/sketch/restoreNativeSlots';
import { dragCircleHandle } from '../src/viewport/sketchPointDrag';
import {
  applyLinePointAutoConstraints,
  attachAutoSnapGeometricConstraints,
  propagateCoincidentEndpointDrag,
} from '../src/sketch/autoSnapConstraints';
import { isSelectionOnlySketchChange } from '../src/sketch/draftHistory';
import { resolveUndoRedoDirection } from '../src/app/commands/inputArbitrator';
import { applyInlineSegmentDimensionToShapes } from '../src/sketch/inlineSegmentDimension';
import { importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork';

function makeSketch(shapes: SketchShape[], activeIndex = shapes.length - 1, extra: Partial<SketchState> = {}): SketchState {
  const shape = activeIndex >= 0 && activeIndex < shapes.length ? shapes[activeIndex]! : null;
  const done = shapes.filter((_, i) => i !== activeIndex);
  return {
    plane: xyPlane(),
    tool: 'select',
    shape,
    done,
    ...(shape ? { activeOutlineIndex: activeIndex } : {}),
    ...extra,
  };
}

describe('Wave 43B: 2D Sketch P1 invariants', () => {
  describe('2D-1 & 2D-2: 2D Boolean selection scoping, subtract on overlapping rects, canonical order', () => {
    it('resolveBooleanTargetIndices scopes to selected closed shapes and never grabs unrelated disjoint shapes', () => {
      const circle: SketchShape = { kind: 'circle', c: [-60, 0], r: 10 };
      const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
      const r2: SketchShape = { kind: 'rectangle', a: [10, 10], b: [30, 30] };
      const openLine: SketchShape = { kind: 'polygon', points: [[50, 0], [70, 0]], closed: false, bulges: [0, 0] };
      const shapes = [circle, r1, r2, openLine];

      // Multi-selecting r1 and r2 operates ONLY on [1, 2]
      assert.deepEqual(resolveBooleanTargetIndices(shapes, [1, 2]), [1, 2]);
      // Selecting only r1 pairs with overlapping r2, leaving disjoint circle untouched
      assert.deepEqual(resolveBooleanTargetIndices(shapes, [1]), [1, 2]);
      // Selecting only disjoint circle returns [] (does not touch r1/r2)
      assert.deepEqual(resolveBooleanTargetIndices(shapes, [0]), []);
    });

    it('flattenSketchBooleanGroup subtract (A - B) succeeds on overlapping rectangles while preserving unrelated shapes and canonical activeOutlineIndex order', () => {
      const circle: SketchShape = { kind: 'circle', c: [-60, 0], r: 10 };
      const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
      const r2: SketchShape = { kind: 'rectangle', a: [10, 10], b: [30, 30] };
      const constCircle: SketchShape = { kind: 'circle', c: [80, 0], r: 8, construction: true };
      // Place activeOutlineIndex = 1 (middle of canonical array) to verify canonical getSketchShapes order
      const sketch = makeSketch([circle, r1, r2, constCircle], 1);

      const res = flattenSketchBooleanGroup(sketch, {
        id: 'bool-sub-1-2',
        op: 'subtract',
        sourceIndices: [1, 2],
        active: true,
      });
      assert.equal(res.ok, true, `Expected subtract to succeed, got: ${res.ok ? '' : res.reason}`);
      if (!res.ok) return;

      const outShapes = getSketchShapes(res.next);
      // Circle (untouched) + Construction Circle (untouched) + L-shaped subtracted polygon
      assert.equal(outShapes.length, 3);
      assert.equal(outShapes.filter(s => s.kind === 'circle' && !s.construction).length, 1);
      assert.equal(outShapes.filter(s => s.kind === 'circle' && s.construction).length, 1);
      const poly = outShapes.find(s => s.kind === 'polygon');
      assert.ok(poly && poly.kind === 'polygon' && poly.closed && poly.points.length === 6);
    });
  });

  describe('2D-3: Paint Bucket finish preserves all drawn sketch shapes', () => {
    it('resolveSmartAutoRegionProfile without filterToSelectedRegions preserves all closed shapes', () => {
      const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
      const r2: SketchShape = { kind: 'rectangle', a: [30, 0], b: [50, 20] };
      const c1: SketchShape = { kind: 'circle', c: [70, 10], r: 8 };
      const res = resolveSmartAutoRegionProfile([r1, r2, c1], undefined, { allowNested: true });
      assert.equal(res.ok, true);
      if (!res.ok) return;
      // Primary profile + 2 additional regions = all 3 shapes preserved!
      assert.equal((res.node as { regions?: unknown[] }).regions?.length, 2);
    });
  });

  describe('2D-6: Dimension (D) 2-parallel-edge distance dimension', () => {
    it('resolves cross-shape parallel edge-to-edge distance when clicking edge 1 then edge 2', () => {
      const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
      const r2: SketchShape = { kind: 'rectangle', a: [40, 0], b: [60, 20] };
      const sketch = makeSketch([r1, r2], 1, { tool: 'dimension' });

      // Right edge of r1 (x=20) and Left edge of r2 (x=40) -> 20 mm parallel distance
      const resolved = resolveTwoSegmentParallelDimension(
        sketch,
        { id: 's1', kind: 'line', a: [20, 0], b: [20, 20] },
        { id: 's2', kind: 'line', a: [40, 0], b: [40, 20] },
      );
      assert.ok(resolved && resolved.kind === 'cross-shape');
      assert.ok(Math.abs(resolved.measure.value - 20) < 1e-3);
      assert.ok(resolved.editDim.startsWith('xdim:'));
    });

    it('resolves same-shape opposite parallel edges on a parked rectangle to bare width/height (never wrapped shape:N:)', () => {
      const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [30, 15] };
      const c1: SketchShape = { kind: 'circle', c: [80, 10], r: 6 };
      // r1 is parked in done (activeIndex = 1 -> circle)
      const sketch = makeSketch([r1, c1], 1, { tool: 'dimension' });

      const horiz = resolveTwoSegmentParallelDimension(
        sketch,
        { id: 's0', kind: 'line', a: [0, 0], b: [30, 0] },
        { id: 's2', kind: 'line', a: [30, 15], b: [0, 15] },
      );
      assert.ok(horiz && horiz.kind === 'same-shape');
      assert.equal(horiz.shapeIndex, 0);
      assert.equal(horiz.editDim, 'height');
    });

    it('resolves pre-selected 2 parallel open lines immediately when entering Dimension (D) mode', () => {
      const l1: SketchShape = { kind: 'polygon', points: [[0, 0], [30, 0]], closed: false, bulges: [0, 0] };
      const l2: SketchShape = { kind: 'polygon', points: [[0, 18], [30, 18]], closed: false, bulges: [0, 0] };
      const sketch = makeSketch([l1, l2], 1, { tool: 'dimension' });

      const pre = resolvePreselectedParallelDimension(sketch, [0, 1]);
      assert.ok(pre && pre.kind === 'cross-shape');
      assert.ok(Math.abs(pre.measure.value - 18) < 1e-3);
    });
  });

  describe('2D-4 caveat: Slot straight-edge boundary hit takes priority over overlapping interior fill', () => {
    it('hits a Slot straight perimeter edge even when a larger shape interior overlaps it', () => {
      const slot: SketchShape = { kind: 'slot', a: [10, 10], b: [40, 10], r: 6 };
      const outerRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [60, 30] };
      // Click directly on Slot top straight perimeter edge at (25, 16)
      const hit = hitTestSketchShape([slot, outerRect], [25, 16], 2, [1]);
      assert.equal(hit, 0, 'Clicking Slot straight perimeter edge must select the Slot');
    });
  });

  describe('2D-7: Open line DOF reduction + multi-line Parallel/Perpendicular/Equal with stale single pick', () => {
    it('reduces open 2-point line DOF truthfully on Horizontal, Vertical, and Fix', () => {
      const line: SketchShape = { kind: 'polygon', points: [[0, 0], [20, 10]], closed: false, bulges: [0, 0] };
      const baseSketch = makeSketch([line], 0);
      assert.equal(computeSketchDofReport(baseSketch)?.dof, 4);

      const hRes = applyAdaptiveConstraintWithConflictCheck(baseSketch, 'horizontal', {
        selectedShapeIndices: [0],
      });
      assert.equal(hRes.ok, true);
      if (!hRes.ok) return;
      assert.equal(hRes.dofBefore, 4);
      assert.equal(hRes.dofAfter, 3);
      assert.equal(computeSketchDofReport(hRes.next)?.dof, 3);

      const fixRes = applyAdaptiveConstraintWithConflictCheck(baseSketch, 'fix', {
        selectedShapeIndices: [0],
      });
      assert.equal(fixRes.ok, true);
      if (!fixRes.ok) return;
      assert.equal(fixRes.dofAfter, 0);
      assert.equal(computeSketchDofReport(fixRes.next)?.dof, 0);
    });

    it('enables and applies parallel, perpendicular, and equal across 2 separate 2-point lines even if sketch.picked has a stale edge pick', () => {
      const l1: SketchShape = { kind: 'polygon', points: [[0, 0], [20, 0]], closed: false, bulges: [0, 0] };
      const l2: SketchShape = { kind: 'polygon', points: [[0, 15], [10, 25]], closed: false, bulges: [0, 0] };
      // Simulate single-click on l1 setting picked=[edge 0], then Shift+click adding l2
      const sketch = makeSketch([l1, l2], 0, { picked: [{ kind: 'edge', i: 0 }] });

      const evalRes = evaluateAdaptiveConstraintsForSelection(sketch, { selectedShapeIndices: [0, 1] });
      const byId = new Map(evalRes.items.map(item => [item.id, item]));
      assert.equal(byId.get('parallel')?.enabled, true);
      assert.equal(byId.get('perpendicular')?.enabled, true);
      assert.equal(byId.get('equal')?.enabled, true);

      for (const cid of ['parallel', 'perpendicular', 'equal'] as const) {
        const res = applyAdaptiveConstraintWithConflictCheck(sketch, cid, { selectedShapeIndices: [0, 1] });
        assert.equal(res.ok, true, `Expected ${cid} to succeed on 2 separate open lines`);
      }
    });
  });

  describe('2D-8: Trim only trims clicked tail sub-segment and preserves unrelated construction circles', () => {
    it('trims only the overhanging tail of a line crossing a circle without deleting the entire line or construction circle', () => {
      const crossingLine: SketchShape = { kind: 'polygon', points: [[0, 10], [40, 10]], closed: false, bulges: [0, 0] };
      const circle: SketchShape = { kind: 'circle', c: [20, 10], r: 8 };
      const constCircle: SketchShape = { kind: 'circle', c: [80, 10], r: 10, construction: true };

      // Click the right overhanging tail at (35, 10)
      const res = trimClickFallback([crossingLine, circle, constCircle], [35, 10], 2);
      assert.ok(res !== null);
      // Should keep left portion [0, 10] -> [28, 10], circle, and construction circle!
      assert.equal(res.shapes.length, 3);
      const trimmedLine = res.shapes[0];
      assert.ok(trimmedLine && trimmedLine.kind === 'polygon' && !trimmedLine.closed);
      assert.ok(Math.abs(trimmedLine.points[0]![0] - 0) < 1e-3);
      assert.ok(Math.abs(trimmedLine.points[1]![0] - 28) < 1e-3);
      // Construction circle is 100% untouched
      assert.deepEqual(res.shapes[2], constCircle);
    });

    it('never deletes a construction circle when clicked in trimClickFallback', () => {
      const constCircle: SketchShape = { kind: 'circle', c: [80, 10], r: 10, construction: true };
      const res = trimClickFallback([constCircle], [90, 10], 2);
      assert.equal(res, null);
    });
  });

  describe('2D-10: Fillet corner keys are disambiguated between vertex corners and existing fillet arcs', () => {
    it('produces distinct (kind, shapeIndex, index) keys even when a polygon has both sharp corners and existing fillet arcs', () => {
      const filletedPoly: SketchShape = {
        kind: 'polygon',
        points: [
          [4, 0],
          [20, 0],
          [20, 20],
          [0, 20],
          [0, 4],
        ],
        bulges: [0, 0, 0, 0, Math.tan(Math.PI / 8)],
        closed: true,
        pending: false,
      };
      const sketch = makeSketch([filletedPoly], 0);
      const corners = collectFilletableSketchCorners(sketch);
      const keys = corners.map(c =>
        c.existingArcEdgeIndex !== undefined
          ? `fc-arc-${c.shapeIndex}-${c.existingArcEdgeIndex}`
          : `fc-v-${c.shapeIndex}-${c.vertexIndex}`,
      );
      assert.equal(new Set(keys).size, keys.length, 'Every fillet corner key must be unique');
    });
  });

  describe('2D-11 (#1307): Paint Bucket region reconciliation never leaks stale IDs and preserves exclusions', () => {
    it('returns undefined instead of stale unmapped IDs and reconciles fallback region IDs cleanly', () => {
      const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [30, 20] };
      const slot: SketchShape = { kind: 'slot', a: [6, 10], b: [18, 10], r: 3 };
      const rawShapes = [rect, slot];
      const finShapes = withIds(rawShapes);

      // Stale ID that no longer exists in the sketch must reconcile to undefined (never throw 'None of the selected sketch regions exist')
      const staleRecon = reconcileSelectedRegionIds(rawShapes, finShapes, ['stale-id-xyz']);
      assert.equal(staleRecon, undefined);

      // Excluding a region via Paint Bucket persists cleanly through resolveSmartAutoRegionProfile
      const sketch = makeSketch([rect, slot], 1);
      const shade = classifySketchRegionsForShade(sketch, null);
      assert.equal(shade.regions.length, 2);
      const toggled = toggleSketchRegionBossHole(sketch, shade.regions[1]!.id);
      assert.ok(toggled);
      const reconciled = reconcileSelectedRegionIds(rawShapes, finShapes, toggled.next.selectedRegionIds);
      const profile = resolveSmartAutoRegionProfile(finShapes, undefined, { allowNested: true, selectedRegionIds: reconciled });
      assert.equal(profile.ok, true, `Expected Paint Bucket finish profile to succeed, got: ${profile.ok ? '' : profile.error}`);
    });
  });

  describe('2D-12 (#1310): Oversized sketch corner fillet returns explicit refusal with max fitting radius', () => {
    it('reports maximum fitting radius instead of silent failure on thin 30.5 x 1.7 mm rectangle with R4', () => {
      const thinRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [30.5, 1.7] };
      const sketch = makeSketch([thinRect], 0);
      const corner = findFilletCornerTarget(sketch, [0, 0], 2.5);
      assert.ok(corner !== null);
      const res = evaluateInteractiveCornerFillet(sketch, corner, 4);
      assert.equal(res.ok, false);
      if (res.ok) return;
      assert.match(res.reason, /1\.6/, `Expected max fitting radius ~1.6 mm in refusal, got: ${res.reason}`);
    });
  });

  describe('Wave 24A (#1588): Circle/Ellipse handles, Ellipse DOF, and multi-shape Ellipse reopen preservation', () => {
    it('dragging a Circle rim preserves kind=circle and 3 DOF instead of collapsing into a polygon', () => {
      const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [0, 0], r: 10 };
      const resized = dragCircleHandle(circle, 1, [15, 0]);
      assert.ok(resized);
      assert.equal(resized.kind, 'circle');
      assert.equal(resized.r, 15);
      const report = computeSketchDofReport(makeSketch([resized], 0));
      assert.ok(report);
      assert.equal(report.dof, 3);
      assert.equal(report.status, 'under-constrained');
    });

    it('unconstrained Ellipse reports truthful 5 DOF (not false 0 DOF) and survives multi-shape Finish -> Reopen', () => {
      const ell = ellipseShape({ center: [50, 10], rx: 20, ry: 10, angle: 15 });
      const report = computeSketchDofReport(makeSketch([ell], 0));
      assert.ok(report);
      assert.equal(report.status, 'under-constrained');
      assert.equal(report.dof, 5);

      // Multi-shape Finish -> Reopen restores analytic ellipse metadata
      const rect: SketchShape = { kind: 'rectangle', a: [-20, -10], b: [10, 10] };
      const prof = profileOf([rect, ell], undefined, { allowNested: true });
      assert.ok(!('error' in prof));
      const reopened = sketchShapes(prof.node);
      const restoredDone = restoreNativeSlotsOnReopen(reopened.done ?? []);
      const restoredEll = restoredDone.find(sh => sh.kind === 'polygon' && sh.ellipse) as Polygon | undefined;
      assert.ok(restoredEll?.ellipse, 'Reopened multi-shape ellipse must preserve analytic ellipse metadata');
      assert.ok(Math.abs(restoredEll.ellipse.rx - 20) < 0.05);
      assert.ok(Math.abs(restoredEll.ellipse.ry - 10) < 0.05);
      assert.ok(Math.abs(restoredEll.ellipse.center[0] - 50) < 0.05);
      assert.ok(Math.abs(restoredEll.ellipse.center[1] - 10) < 0.05);
    });
  });

  describe('Wave 24A (#1589): Auto-snap persistent GCS constraints & Trim preserving manual constraints', () => {
    it('applyLinePointAutoConstraints persists Origin Fix, H, and V constraints and preserves them across clicks', () => {
      const p0 = applyLinePointAutoConstraints(null, [0, 0], { snapKind: 'origin' });
      assert.equal(p0.rules?.some(r => r.kind === 'fix' && r.point === 0), true);

      const p1 = applyLinePointAutoConstraints(p0, [30, 0], { snapKind: null });
      assert.equal(p1.rules?.some(r => r.kind === 'fix' && r.point === 0), true);
      assert.deepEqual(p1.hv?.h, [0]);

      const p2 = applyLinePointAutoConstraints(p1, [30, 20], { snapKind: null });
      assert.deepEqual(p2.hv?.h, [0]);
      assert.deepEqual(p2.hv?.v, [1]);

      // Shift suppresses auto-constraints
      const suppressed = applyLinePointAutoConstraints(null, [0, 0], { snapKind: 'origin', suppressAutoConstraints: true });
      assert.equal(suppressed.rules, undefined);
    });

    it('End/Middle auto-snap persists coincident/midpoint constraint and propagates coincident vertex drag', () => {
      const line1: Polygon = { kind: 'polygon', points: [[0, 0], [30, 0]], closed: false, bulges: [0, 0], hv: { h: [0], v: [] } };
      const line2: Polygon = { kind: 'polygon', points: [[30, 0], [45, 20]], closed: false, bulges: [0, 0] };
      const baseSketch = makeSketch([line1, line2], 1);
      const withCoinc = attachAutoSnapGeometricConstraints(baseSketch, line2, [30, 0], 'end', false);
      const constraints = getSketchGeometricConstraints(withCoinc);
      assert.equal(constraints.some(c => c.kind === 'coincident' && c.shapeIndices.includes(0) && c.shapeIndices.includes(1)), true);

      // Dragging line1's right endpoint propagates to line2's coincident start point
      const movedLine1: Polygon = { ...line1, points: [[0, 0], [40, 0]] };
      const propagated = propagateCoincidentEndpointDrag([movedLine1, line2], 0, [30, 0], [40, 0], constraints);
      const nextLine2 = propagated[1] as Polygon;
      assert.deepEqual(nextLine2.points[0], [40, 0]);
    });

    it('preserveConstraintsAfterTrim keeps manual H/V and Fix constraints on split segments', () => {
      const hLine: Polygon = {
        kind: 'polygon',
        points: [[0, 0], [60, 0]],
        closed: false,
        bulges: [0, 0],
        hv: { h: [0], v: [] },
        rules: [{ kind: 'fix', point: 0, at: [0, 0] }],
      };
      const circle: SketchShape = { kind: 'circle', c: [30, 0], r: 10 };
      const leftPiece: Polygon = { kind: 'polygon', points: [[0, 0], [20, 0]], closed: false, bulges: [0, 0] };
      const rightPiece: Polygon = { kind: 'polygon', points: [[40, 0], [60, 0]], closed: false, bulges: [0, 0] };

      const preserved = preserveConstraintsAfterTrim([hLine, circle], [leftPiece, rightPiece, circle]);
      const pLeft = preserved[0] as Polygon;
      const pRight = preserved[1] as Polygon;
      assert.deepEqual(pLeft.hv?.h, [0], 'Left split segment must inherit H constraint');
      assert.deepEqual(pRight.hv?.h, [0], 'Right split segment must inherit H constraint');
      assert.equal(pLeft.rules?.some(r => r.kind === 'fix' && r.point === 0), true, 'Left split segment must keep Origin Fix rule');

      const beforeSk = withSketchGeometricConstraints(makeSketch([hLine, circle], 0), [
        { id: 'c-par', kind: 'parallel', shapeIndices: [0, 1] },
      ]);
      const remappedSk = remapGeometricConstraintsAfterTrim(beforeSk, makeSketch(preserved, 0), [hLine, circle], preserved);
      assert.ok(getSketchGeometricConstraints(remappedSk).length >= 1, 'Surviving cross-shape constraint must be remapped');
    });
  });

  describe('Wave 24A (#1577): Selection-only Undo guard and Ctrl+Y / Korean IME Redo', () => {
    it('isSelectionOnlySketchChange filters out pure shape activation / picked changes', () => {
      const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 10] };
      const c1: SketchShape = { kind: 'circle', c: [40, 0], r: 8 };
      const before = makeSketch([r1, c1], 0);
      const afterSelectClick = makeSketch([r1, c1], 1, { picked: [{ kind: 'circle', i: 0 }] });
      assert.equal(isSelectionOnlySketchChange(before, afterSelectClick), true);

      const afterGeometryEdit = makeSketch([r1, { kind: 'circle', c: [40, 0], r: 12 }], 1);
      assert.equal(isSelectionOnlySketchChange(before, afterGeometryEdit), false);
    });

    it('resolveUndoRedoDirection recognizes Ctrl+Y, Cmd+Y, and Korean IME KeyY/KeyZ', () => {
      assert.equal(resolveUndoRedoDirection({ key: 'y', code: 'KeyY', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), 'redo');
      assert.equal(resolveUndoRedoDirection({ key: 'ㅛ', code: 'KeyY', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), 'redo');
      assert.equal(resolveUndoRedoDirection({ key: 'y', code: 'KeyY', ctrlKey: false, metaKey: true, shiftKey: false, altKey: false }), 'redo');
      assert.equal(resolveUndoRedoDirection({ key: 'ㅋ', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), 'undo');
      assert.equal(resolveUndoRedoDirection({ key: 'ㅋ', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }), 'redo');
    });
  });

  describe('Wave 24A (#1576): Fix constraint preserved on dimension edit & 3-shape subtract preview', () => {
    it('refuses driving dimension edit on a Fix-locked open line instead of stripping Fix (DOF 0 -> 4)', () => {
      const fixedLine: Polygon = {
        kind: 'polygon',
        points: [[0, 0], [27.9, 0]],
        closed: false,
        bulges: [0, 0],
        hv: { h: [0], v: [] },
        rules: [
          { kind: 'fix', point: 0, at: [0, 0] },
          { kind: 'fix', point: 1, at: [27.9, 0] },
        ],
      };
      const sk = makeSketch([fixedLine], 0);
      const net = importSketchToVectorNetwork(sk);
      const seg = net.segments[0]!;
      const res = applyInlineSegmentDimensionToShapes([fixedLine], net, seg.id, 40);
      assert.equal(res.handled, true);
      assert.equal(res.ok, false, 'Driving dimension on fully Fix-locked segment must be refused');
    });

    it('3-shape Live subtract preserves base-first operand order in sourceIds so preview never reports 0 mm²', () => {
      const slot: SketchShape = { kind: 'slot', a: [-10, 0], b: [10, 0], r: 5 };
      const circle: SketchShape = { kind: 'circle', c: [20, 0], r: 10 };
      const rect: SketchShape = { kind: 'rectangle', a: [-30, -20], b: [30, 20] };
      // Base shape `rect` is at index 2 (not index 0!)
      const sk = makeSketch([slot, circle, rect], 2);
      const res = flattenSketchBooleanGroup(
        sk,
        { id: 'bool-sub-3', op: 'subtract', sourceIndices: [2, 0, 1], active: true },
        { preserveSourcesAsConstruction: true },
      );
      assert.equal(res.ok, true);
      if (!res.ok) return;
      const op = getActiveLiveSketchBooleanOp(res.next);
      assert.ok(op);
      const all = getSketchShapes(res.next);
      const sources = op.sourceIds
        .map(sid => all.find(sh => sh.ids?.[0] === sid))
        .filter((sh): sh is SketchShape => Boolean(sh))
        .map(sh => (sh.construction ? (({ construction: _c, ...rest }) => rest as SketchShape)(sh) : sh));
      const preview = evaluateSketchBoolean2D('subtract', sources);
      assert.equal(preview.ok, true, '3-shape subtract preview must succeed with base-first sourceIds');
      if (preview.ok) {
        assert.ok(preview.area > 1000, `Expected positive subtracted area > 1000 mm², got ${preview.area}`);
        assert.ok(preview.loops.length >= 1, `Expected >= 1 loop, got ${preview.loops.length}`);
      }
    });

    it('2D Fillet and Chamfer preserve hv edge constraints and surviving vertex fix rules on rectangles (#1805)', () => {
      const fixedRect = {
        kind: 'rectangle' as const,
        a: [0, 0] as [number, number],
        b: [20, 10] as [number, number],
        fixed: true,
      };
      const sk = makeSketch([fixedRect], 0);
      const corners = collectFilletableSketchCorners(sk);
      assert.equal(corners.length, 4);
      const filletRes = evaluateInteractiveCornerFillet(sk, corners[1]!, 2);
      assert.equal(filletRes.ok, true);
      if (filletRes.ok) {
        assert.ok((filletRes.updatedShape.hv?.h.length ?? 0) >= 2, 'Fillet must preserve horizontal edge constraints');
        assert.ok((filletRes.updatedShape.hv?.v.length ?? 0) >= 2, 'Fillet must preserve vertical edge constraints');
        const survivingFixRules = (filletRes.updatedShape.rules ?? []).filter(r => r.kind === 'fix');
        assert.equal(survivingFixRules.length, 3, 'Fillet must preserve fix rules on the 3 unaffected corners');
      }

      const chamferRes = evaluateInteractiveCornerChamfer(sk, corners[3]!, 2);
      assert.equal(chamferRes.ok, true);
      if (chamferRes.ok) {
        assert.ok((chamferRes.updatedShape.hv?.h.length ?? 0) >= 2, '2D Chamfer must preserve horizontal edge constraints');
        assert.ok((chamferRes.updatedShape.hv?.v.length ?? 0) >= 2, '2D Chamfer must preserve vertical edge constraints');
        const survivingFixRules = (chamferRes.updatedShape.rules ?? []).filter(r => r.kind === 'fix');
        assert.equal(survivingFixRules.length, 3, '2D Chamfer must preserve fix rules on the 3 unaffected corners');
      }
    });

    it('Mirror bounds axis reflects directly across shape bounding edge and persists symmetric constraint (#1805)', () => {
      const rect: SketchShape = { kind: 'rectangle', a: [-20, 0], b: [-4, 10] };
      const axis = resolveMirrorAxisForMode([rect], [0], 'bounds', 'mirror-h');
      assert.ok(axis, 'Bounds mirror axis must resolve');
      assert.equal(axis![0][0], -4, 'Bounds horizontal mirror axis must lie on shape maxX (-4), not origin X=0');
      assert.equal(axis![1][0], -4);

      const sk = makeSketch([rect, { kind: 'rectangle', a: [-4, 0], b: [12, 10] }], 1);
      const withSym = addSketchGeometricConstraint(sk, 'symmetric', [0, 1]);
      const geo = getSketchGeometricConstraints(withSym);
      assert.equal(geo.length, 1);
      assert.equal(geo[0]!.kind, 'symmetric');
      assert.deepEqual(geo[0]!.shapeIndices, [0, 1]);
    });
  });

  describe('P2 QA regressions (#1841, #1836, #1834, #1826, #1831)', () => {
    it('open Bézier curve reports 2 open endpoints consistently in openEnds and diagnostics (#1836)', () => {
      const openBez: SketchShape = {
        kind: 'bezier',
        poles: [[0, 0], [10, 20], [30, 20], [40, 0]],
      };
      const sk = makeSketch([openBez], 0);
      const openEnds = findSketchOpenEnds(sk);
      const diag = analyzeSketchDiagnostics(sk);
      assert.equal(openEnds.ends.length, 2, 'findSketchOpenEnds must report 2 open endpoints for open Bézier');
      assert.equal(diag.openEndCount, 2, 'analyzeSketchDiagnostics must report 2 open endpoints for open Bézier');
    });

    it('Symmetry constraint uses standard BMP glyph ⇔ instead of missing tofu glyph ⟷ (#1826)', () => {
      const sym = ADAPTIVE_CONSTRAINT_CATALOG.find(item => item.id === 'symmetric');
      assert.ok(sym);
      assert.notEqual(sym.glyph, '⟷');
      assert.equal(sym.glyph, '⇔');
    });

    it('localizeInlineDimensionError translates English dimension/parameter errors into Korean (#1834)', () => {
      saveStudioLocale('ko');
      try {
        const gtZero = localizeInlineDimensionError('Value must be greater than zero.');
        const positive = localizeInlineDimensionError('Value must be positive.');
        const unknown = localizeInlineDimensionError('Unknown parameter "w".');
        assert.ok(gtZero && !/Value must be/i.test(gtZero), `Expected Korean error, got: ${gtZero}`);
        assert.ok(positive && !/Value must be/i.test(positive), `Expected Korean error, got: ${positive}`);
        assert.ok(unknown && !/Unknown parameter/i.test(unknown) && unknown.includes('w'), `Expected Korean error with "w", got: ${unknown}`);
      } finally {
        saveStudioLocale('en');
      }
    });

    it('seesaw forming press force tonnage scales dynamically across stroke u instead of staying fixed (#1831)', () => {
      const cycle = solveSeesawBendingCycle(DEFAULT_SEESAW_BENDING_PARAMS, 81);
      const f0 = evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, 0);
      const fMid = evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, 0.72);
      const fEnd = evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, 1);
      const t0 = Number((f0.pressForceKN / 9.80665).toFixed(2));
      const tMid = Number((fMid.pressForceKN / 9.80665).toFixed(2));
      const tEnd = Number((fEnd.pressForceKN / 9.80665).toFixed(2));
      assert.equal(t0, 0);
      assert.ok(tMid > 0.1, `Expected positive mid-stroke tonnage, got ${tMid}`);
      assert.equal(tEnd, 0);
      assert.notEqual(t0, tMid);
    });

    it('localizes Sketch - rectangle header and enforces 10000 mm max sketch precision limit (#1710)', () => {
      assert.equal(formatTreeFeatureLabel('Sketch - rectangle', 'ko'), '스케치 · 사각형');
      assert.equal(formatTreeFeatureLabel('Sketch - circle', 'ko'), '스케치 · 원');
      const rectState = createPrecisionDrawState('rectangle');
      const huge = parsePrecisionExpression('99999', {}, rectState.fields[0]!);
      assert.equal(huge.ok, false);
      if (!huge.ok) {
        assert.ok(huge.error.includes('10000'), `Expected max limit message, got: ${huge.error}`);
      }
      const valid = parsePrecisionExpression('20', {}, rectState.fields[0]!);
      assert.equal(valid.ok, true);
      if (valid.ok) assert.equal(valid.value, 20);

      // #1710: Auto look-at re-aligns camera normal when switching XY -> XZ -> YZ
      assert.equal(shouldAutoRealignOnPlaneChange([0, 0, 1], [0, -1, 0], true), true);
      assert.equal(shouldAutoRealignOnPlaneChange([0, -1, 0], [1, 0, 0], true), true);
      assert.equal(shouldAutoRealignOnPlaneChange([0, 0, 1], [0, 0, 1], true), false);
      assert.equal(shouldAutoRealignOnPlaneChange([0, 0, 1], [0, -1, 0], false), false);

      // #1710: Rectangle Enter preserves live height when fallbackCursor is collinear with anchor
      const liveRect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [40, 25] };
      assert.deepEqual(resolvePrecisionRectFallbackCursor(liveRect, [20, 0]), [20, 25]);
      assert.deepEqual(resolvePrecisionRectFallbackCursor(liveRect, [0, 15]), [40, 15]);

      // #1724: Outlining 1 of 2 open paths reduces open-guide count from 2 -> 1
      const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 10] };
      const p1: SketchShape = { kind: 'polygon', points: [[30, 0], [40, 10]], closed: false, pending: false };
      const p2: SketchShape = { kind: 'polygon', points: [[50, 0], [60, 10]], closed: false, pending: false };
      const beforeOut = sketchProfileSummary({ done: [rect, p1], shape: p2 }, null, {}, 'ko');
      assert.equal(beforeOut.openEnds, 4);
      assert.ok(beforeOut.profileLabel.includes('2'), `Expected 2 open guides before outline, got: ${beforeOut.profileLabel}`);
      const outlined = outlineStrokeToClosedProfile(p2, { thicknessMm: 2, cap: 'round', join: 'round' });
      assert.equal(outlined.ok, true);
      if (outlined.ok) {
        const afterOut = sketchProfileSummary({ done: [rect, p1], shape: outlined.shape }, null, {}, 'ko');
        assert.equal(afterOut.openEnds, 2);
        assert.ok(afterOut.profileLabel.includes('1'), `Expected 1 open guide after outline, got: ${afterOut.profileLabel}`);
      }

      // #1538: Duplicate same-coordinate click on 1-point Line anchor must not create a 0-length segment
      const anchorPoly: Polygon = { kind: 'polygon', points: [[16.2, 23.1]], bulges: [0], closed: false, pending: false };
      assert.equal(applyLinePointAutoConstraints(anchorPoly, [16.2, 23.1], { isArc: false, closing: false }), anchorPoly);
      const validNext = applyLinePointAutoConstraints(anchorPoly, [26.2, 23.1], { isArc: false, closing: false });
      assert.equal(validNext.points.length, 2);
      assert.deepEqual(
        finalizeOpenSweepShapes([
          { kind: 'polygon', points: [[16.2, 23.1], [16.2, 23.1]], bulges: [0, 0], closed: false, pending: true },
          validNext,
        ]).length,
        1,
      );

      // #1616, #1646, #1670: cubic Bézier boundary hit-test, exact t=0.5 midpoint anchor, and coincident handle propagation
      const bezCurve: Polygon = {
        kind: 'polygon',
        closed: false,
        points: [[0, 0], [40, 0]],
        bulges: [0, 0],
        beziers: [{ cp1: [12, 18], cp2: [28, 18] }],
      };
      assert.equal(testSingleShapeBoundaryHit(bezCurve, [20, 13.5], 1.5), true);
      assert.equal(testSingleShapeBoundaryHit(bezCurve, [20, 0], 1.5), false);
      const midAnchors = collectShapeAlignmentAnchors(bezCurve).filter(a => a.kind === 'mid');
      assert.equal(midAnchors.length, 1);
      assert.deepEqual(midAnchors[0]?.at, [20, 13.5]);

      const driverLine: Polygon = { kind: 'polygon', closed: false, points: [[0, 0], [-10, 0]], bulges: [0, 0] };
      const propagated = propagateCoincidentEndpointDrag(
        [driverLine, bezCurve],
        0,
        [0, 0],
        [4, 6],
        [{ id: 'c1', kind: 'coincident', shapeIndices: [0, 1] }],
      );
      const movedBez = propagated[1] as Polygon;
      assert.deepEqual(movedBez.points[0], [4, 6]);
      assert.deepEqual(movedBez.beziers?.[0]?.cp1, [16, 24]);
      assert.deepEqual(movedBez.beziers?.[0]?.cp2, [28, 18]);
    });
  });
});
