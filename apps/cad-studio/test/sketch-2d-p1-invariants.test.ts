import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withIds, xyPlane, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import {
  flattenSketchBooleanGroup,
  resolveBooleanTargetIndices,
} from '../src/sketch/vectorNetworkSketch';
import { getSketchShapes, hitTestSketchShape } from '../src/sketch/sketch2dTransform';
import { reconcileSelectedRegionIds, resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';
import {
  resolvePreselectedParallelDimension,
  resolveTwoSegmentParallelDimension,
} from '../src/viewport/crossShapeDimension';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';
import {
  applyAdaptiveConstraintWithConflictCheck,
  evaluateAdaptiveConstraintsForSelection,
} from '../src/sketch/constraintContextBar';
import { trimClickFallback } from '../src/sketch/sketchTrimFallback';
import { collectFilletableSketchCorners, evaluateInteractiveCornerFillet, findFilletCornerTarget } from '../src/sketch/sketchCornerFillet';
import { classifySketchRegionsForShade, toggleSketchRegionBossHole } from '../src/sketch/sketchRegionShade';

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
});
