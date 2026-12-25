// G17: the 3D sketch tool's own logic — placing on a plane and along an axis, the drag solved live with the dragged
// point as its target, the constraints a selection offers, removing with the constraints renumbered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { constraintMarks, dragSolve, diagnoseDraft, nearestSnap, offers, onAxisLine, onGrid, onPlane, projectOntoActive3DPlane, removeFromDraft, type SkeletonDraft } from '../src/skeleton/skeletonTool';
import {
  append3DCenterArcToDraft,
  append3DPolygonToDraft,
  append3DSlotToDraft,
  createSkeletonSurfacePatchCommand,
  extractClosed3DSkeletonLoopCurves,
  extractClosedPlanarLoopFromSkeleton,
  orthonormalBasisFromNormal,
} from '../src/skeleton/skeletonPlanarLoop';
import { filletDraftCorner3D } from '../src/skeleton/skeletonCurveBridge';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc, type ModelNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { V3 } from '@barocss/cad-model/frames/sketch3d';

const close = (a: readonly number[], b: readonly number[], tol = 1e-6) => a.every((v, k) => Math.abs(v - b[k]) < tol);

test('G17 a ray on the work plane through a point, and on an axis line through one', () => {
  const down: V3 = [0, 0, -1];
  assert.deepEqual(onPlane([3, 4, 10], down, 'xy', [0, 0, 2]), [3, 4, 2]);
  assert.equal(onPlane([3, 4, 10], [1, 0, 0], 'xy', [0, 0, 0]), null, 'along the plane');
  // A ray down at x = 5 against the X axis through (0, 2, 0): (5, 2, 0).
  assert.ok(close(onAxisLine([5, 7, 10], down, [0, 2, 0], 'x')!, [5, 2, 0]));
  // A ray towards −Y through (1, 50, 3) against the Z axis through (1, 0, 0): (1, 0, 3).
  assert.ok(close(onAxisLine([1, 50, 3], [0, -1, 0], [1, 0, 0], 'z')!, [1, 0, 3]));
  assert.deepEqual(onGrid([1.26, 3.74, 2.2], 0.5, 'xy'), [1.5, 3.5, 2.2], 'its plane coordinate kept');
});

test('G17 snaps: the sketch\'s own point first, a body corner else, none past the reach', () => {
  const project = (p: V3) => [p[0], p[1]];
  assert.deepEqual(nearestSnap(10, 10, project, [[12, 11, 0]], [[10, 10, 0]]), { kind: 'point', index: 0, at: [12, 11, 0] });
  assert.deepEqual(nearestSnap(10, 10, project, [[40, 40, 0]], [[11, 10, 5]]), { kind: 'vertex', at: [11, 10, 5] });
  assert.equal(nearestSnap(10, 10, project, [[40, 40, 0]], [[30, 10, 0]]), null);
});

// A 2-segment chain: point 0 fixed at the origin, segment 0 of length 10 along X.
const chain: SkeletonDraft = {
  points: [[0, 0, 0], [10, 0, 0], [10, 5, 0]], segments: [[0, 1], [1, 2]],
  constraints: [{ kind: 'fixed', point: 0, at: [0, 0, 0] }, { kind: 'length', segment: 0, value: 10 }, { kind: 'along', segment: 0, axis: 'x' }],
};

test('G17 a drag solved live: a free end reaches the pointer, the rest as little moved as the constraints let it', () => {
  const r = dragSolve(chain, 2, [13, 8, 2], {});
  assert.ok(!('error' in r));
  assert.equal(r.reached, true);
  assert.ok(close(r.points[2], [13, 8, 2]), `under the pointer ${JSON.stringify(r.points[2])}`);
  assert.ok(close(r.points[1], [10, 0, 0]) && close(r.points[0], [0, 0, 0]), 'the constrained segment kept');
  assert.equal(r.solve.status, 'under');
  // The constrained end dragged off its line: held by the constraints (along X from a fixed point at length 10), not reached.
  const held = dragSolve(chain, 1, [8, 6, 0], {});
  assert.ok(!('error' in held));
  assert.equal(held.reached, false);
  assert.ok(close(held.points[1], [10, 0, 0], 1e-5), `kept where the constraints hold it ${JSON.stringify(held.points[1])}`);
  // A fixed point does not move.
  const fixed = dragSolve(chain, 0, [5, 5, 5], {});
  assert.ok(!('error' in fixed) && close(fixed.points[0], [0, 0, 0]) && !fixed.reached);
});

test('G17 a free segment dragged by its end: the end at the pointer, its length kept by the other end moving', () => {
  const d: SkeletonDraft = { points: [[0, 0, 0], [10, 0, 0]], segments: [[0, 1]], constraints: [{ kind: 'length', segment: 0, value: 10 }] };
  const r = dragSolve(d, 1, [0, 20, 0], {});
  assert.ok(!('error' in r) && r.reached);
  assert.ok(close(r.points[1], [0, 20, 0]));
  assert.ok(Math.abs(Math.hypot(...r.points[0].map((v, k) => v - r.points[1][k])) - 10) < 1e-6, 'the length kept');
});

test('G17 the diagnosis on the draft: well with the six rigid motions taken, a conflict named', () => {
  const tri: SkeletonDraft = {
    points: [[0, 0, 0], [10, 0, 0], [0, 10, 0]], segments: [[0, 1], [0, 2]],
    constraints: [{ kind: 'fixed', point: 0, at: [0, 0, 0] }, { kind: 'length', segment: 0, value: 10 }, { kind: 'along', segment: 0, axis: 'x' }, { kind: 'length', segment: 1, value: 10 }, { kind: 'along', segment: 1, axis: 'y' }],
  };
  const r = diagnoseDraft(tri, {});
  assert.ok(!('error' in r)); assert.equal(r.solve.status, 'well'); assert.equal(r.solve.dof, 0);
  const bad = diagnoseDraft({ ...tri, constraints: [...tri.constraints, { kind: 'parallel', a: 0, b: 1 }] }, {});
  assert.ok(!('error' in bad)); assert.equal(bad.solve.status, 'conflict');
  const unbound = diagnoseDraft({ ...tri, constraints: [{ kind: 'length', segment: 0, value: { parameter: 'W' } }] }, {});
  assert.ok('error' in unbound && /W/.test(unbound.error));
  assert.equal(constraintMarks(tri, p => [p[0], p[1]]).length, 5, 'a mark each');
});

test('G17 offers by selection, and removing renumbers the constraints left', () => {
  assert.deepEqual(offers(chain, { points: [], segments: [1], constraints: [] }, 'xy').map(o => o.label), ['Length', 'Along X', 'Along Y', 'Along Z']);
  assert.deepEqual(offers(chain, { points: [], segments: [0, 1], constraints: [] }, 'xy').map(o => o.label), ['Parallel', 'Perpendicular', 'Angle']);
  assert.deepEqual(offers(chain, { points: [0, 2], segments: [], constraints: [] }, 'xy').map(o => o.label), ['Coincident', 'Distance']);
  assert.equal((offers(chain, { points: [], segments: [1], constraints: [] }, 'xy')[0].constraint as { value: number }).value, 5);
  // Point 0 gone: its segment 0 with it, and the constraints on either (fixed, length, along); segment 1 renumbered 0.
  const left = removeFromDraft({ ...chain, constraints: [...chain.constraints, { kind: 'length', segment: 1, value: 5 }] }, { points: [0], segments: [], constraints: [] });
  assert.deepEqual(left.points, [[10, 0, 0], [10, 5, 0]]);
  assert.deepEqual(left.segments, [[0, 1]]);
  assert.deepEqual(left.constraints, [{ kind: 'length', segment: 0, value: 5 }]);
});

test('projectOntoActive3DPlane respects autoPlane at 45-deg camera angles and 3D slot/polygon/centerArc work on oblique planes (#1323)', () => {
  // 45-degree camera normal
  const viewNormal: V3 = [0.57735027, -0.57735027, 0.57735027];
  const anchor: V3 = [10, 10, 10];
  const rayOrigin: V3 = [60, -40, 65];
  const rayDir: V3 = [-0.57735027, 0.57735027, -0.57735027];

  const autoHit = projectOntoActive3DPlane(rayOrigin, rayDir, anchor, true, 'xy', viewNormal);
  assert.ok(autoHit !== null);
  // Point must lie on the camera plane through anchor (dot(p - anchor, viewNormal) === 0), NOT forced to z = 10 (XY)
  const planeResidual =
    (autoHit.point[0] - anchor[0]) * viewNormal[0] +
    (autoHit.point[1] - anchor[1]) * viewNormal[1] +
    (autoHit.point[2] - anchor[2]) * viewNormal[2];
  assert.ok(Math.abs(planeResidual) < 0.05, `expected point on 45-deg camera plane, residual=${planeResidual}`);
  assert.ok(Math.abs(autoHit.point[2] - anchor[2]) > 0.5, 'autoPlane must not force XY z=anchor.z');

  // With autoPlane=false, it projects onto fixed XY plane (z = anchor[2])
  const fixedHit = projectOntoActive3DPlane(rayOrigin, rayDir, anchor, false, 'xy', viewNormal);
  assert.ok(fixedHit !== null);
  assert.ok(Math.abs(fixedHit.point[2] - anchor[2]) < 1e-6);

  // 3D Slot, Polygon, and Center Arc (>180 deg major arc) on an oblique 45-deg 3D plane
  const basis = orthonormalBasisFromNormal(viewNormal);
  const empty: SkeletonDraft = { points: [], segments: [], constraints: [] };
  const cB: V3 = [anchor[0] + basis.uAxis[0] * 20, anchor[1] + basis.uAxis[1] * 20, anchor[2] + basis.uAxis[2] * 20];

  const slotDraft = append3DSlotToDraft(empty, anchor, cB, basis.uAxis, basis.vAxis, 4, 8);
  assert.ok(slotDraft !== null && slotDraft.points.length >= 16);
  const slotLoop = extractClosedPlanarLoopFromSkeleton(slotDraft);
  assert.ok(slotLoop !== null && slotLoop.areaMm2 > 100, `expected extrudable 3D slot loop, got ${slotLoop?.areaMm2}`);

  const polyDraft = append3DPolygonToDraft(empty, anchor, cB, basis.uAxis, basis.vAxis, 6);
  assert.ok(polyDraft !== null && polyDraft.points.length === 6 && polyDraft.segments.length === 6);
  const polyLoop = extractClosedPlanarLoopFromSkeleton(polyDraft);
  assert.ok(polyLoop !== null && polyLoop.areaMm2 > 500, `expected extrudable 3D hexagon loop, got ${polyLoop?.areaMm2}`);

  // 270-degree major center arc (start at +uAxis, end at -vAxis CCW => 270 deg sweep, mid at (-u+v)/sqrt(2))
  const startArc: V3 = [anchor[0] + basis.uAxis[0] * 10, anchor[1] + basis.uAxis[1] * 10, anchor[2] + basis.uAxis[2] * 10];
  const endArcDir: V3 = [anchor[0] - basis.vAxis[0] * 10, anchor[1] - basis.vAxis[1] * 10, anchor[2] - basis.vAxis[2] * 10];
  const arcDraft = append3DCenterArcToDraft(empty, anchor, startArc, endArcDir, basis.uAxis, basis.vAxis, true);
  assert.ok(arcDraft !== null && arcDraft.segments.length === 1 && arcDraft.curves?.[0]?.kind === 'arc');
  const mid = arcDraft.curves![0]!.kind === 'arc' ? arcDraft.curves![0]!.mid : null;
  assert.ok(mid !== null);
  // For 270-deg CCW arc from 0 to 3pi/2, midpoint is at 3pi/4: (-cos45*10, +sin45*10) in (uAxis, vAxis)
  const mu = (mid[0] - anchor[0]) * basis.uAxis[0] + (mid[1] - anchor[1]) * basis.uAxis[1] + (mid[2] - anchor[2]) * basis.uAxis[2];
  const mv = (mid[0] - anchor[0]) * basis.vAxis[0] + (mid[1] - anchor[1]) * basis.vAxis[1] + (mid[2] - anchor[2]) * basis.vAxis[2];
  assert.ok(mu < -6 && mv > 6, `expected >180-deg major arc midpoint in (-u, +v) quadrant, got (${mu}, ${mv})`);
});

test('#1477 3D sketch snaps to solid B-Rep vertices (Z=8) and edge midpoints with exact 3D coordinates', () => {
  const project = (p: V3) => [p[0] * 4, p[1] * 4];
  const solidVertices: V3[] = [[0, 0, 8], [40, 0, 8], [40, 30, 8], [0, 30, 8]];
  const solidMidpoints: V3[] = [[20, 0, 8], [40, 15, 8], [20, 30, 8], [0, 15, 8]];

  // Hovering near top-face corner (40, 0, 8) snaps to exact Z=8 vertex
  const cornerSnap = nearestSnap(162, 2, project, [], solidVertices, 14, solidMidpoints);
  assert.deepEqual(cornerSnap, { kind: 'vertex', at: [40, 0, 8] });

  // Hovering near top-face edge midpoint (20, 0, 8) snaps to exact Z=8 midpoint
  const midSnap = nearestSnap(81, 3, project, [], solidVertices, 14, solidMidpoints);
  assert.deepEqual(midSnap, { kind: 'midpoint', at: [20, 0, 8] });
});

test('#1477 closed non-planar 3D skeleton saddle loop converts to Surface Patch curves and builds a valid surface sheet', () => {
  const saddleNode: ModelNode = {
    kind: 'skeleton',
    points: [[0, 0, 0], [40, 0, 10], [40, 40, 0], [0, 40, 10]],
    segments: [[0, 1], [1, 2], [2, 3], [3, 0]],
  };
  const curves = extractClosed3DSkeletonLoopCurves(saddleNode);
  assert.ok(curves, 'Closed non-planar 4-vertex saddle loop must extract boundary curves');
  assert.equal(curves.length, 4);

  const basePatch = commands.find(c => c.id === 'surface-patch');
  assert.ok(basePatch);
  const wrapped = createSkeletonSurfacePatchCommand(basePatch, curves);
  assert.equal(wrapped.available({ doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } }).ok, true);

  const nextDoc = wrapped.build!(
    { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } },
    { continuity: 'C0', bulge: 0 },
  );
  const evalRes = evaluateDoc(nextDoc, 1);
  assert.equal(evalRes.ok, true, `Expected non-planar saddle Surface Patch to evaluate cleanly: ${evalRes.ok ? '' : evalRes.error.detail}`);
  if (evalRes.ok) {
    assert.equal(evalRes.bodies.length, 1);
    assert.ok((evalRes.bodies[0]?.mesh.indices.length ?? 0) > 0, 'Patched saddle sheet must have triangles');
    assert.ok(Math.abs((evalRes.bodies[0]?.mesh.bounds.max[2] ?? 0) - 10) < 0.5, 'Patched saddle sheet must preserve Z=10 non-planar height');
  }
});

test('#1477 oversized 3D corner fillet radius clamps safely and reports appliedRadiusMm < requested', () => {
  const cornerDraft: SkeletonDraft = {
    points: [[0, 0, 0], [20, 0, 0], [20, 20, 0]],
    segments: [[0, 1], [1, 2]],
    constraints: [],
  };
  const res = filletDraftCorner3D(cornerDraft, 1, 100);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.ok(res.appliedRadiusMm > 0 && res.appliedRadiusMm < 100 - 1e-3, `Expected clamped radius < 100 mm, got ${res.appliedRadiusMm}`);
  }
});

test('#1705 3D spline ΔXYZ commit routes through Catmull-Rom cubic-bezier builder and Sew Allow open surface localizes in KO', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { NODE_FIELD_LABEL_EXTRA_KO } = await import('../src/i18n/fieldsRibbonI18n');

  const editorSrc = readFileSync(resolve(import.meta.dirname, '../src/skeleton/useSkeletonEditor.tsx'), 'utf8');
  const deltaStart = editorSrc.indexOf('const commitDeltaPoint = useCallback');
  const deltaEnd = editorSrc.indexOf('const insertMidpoint = useCallback', deltaStart);
  assert.ok(deltaStart > 0 && deltaEnd > deltaStart);
  const deltaBlock = editorSrc.slice(deltaStart, deltaEnd);
  assert.match(deltaBlock, /ref\.current\.mode === 'spline3d'/);
  assert.match(deltaBlock, /computeCatmullRomBezierChain3D/);
  assert.match(deltaBlock, /kind:\s*'cubic-bezier'/);

  assert.equal(NODE_FIELD_LABEL_EXTRA_KO['Allow open surface'], '열린 곡면 봉합 허용');
  assert.equal(NODE_FIELD_LABEL_EXTRA_KO['Yes (keep open sheet if unclosed)'], '예 (닫히지 않으면 열린 곡면 유지)');
  assert.equal(NODE_FIELD_LABEL_EXTRA_KO['No (require closed solid)'], '아니오 (닫힌 솔리드 필수)');
});
