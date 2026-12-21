import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyConstraint,
  constraintEntries,
  solveShape,
  xyPlane,
  type Polygon,
} from '@barocss/cad-model/sketch';
import type { Vec3 } from '@barocss/cad-model/engine';
import { importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import { applyInlineSegmentDimensionToShapes } from '../src/sketch/inlineSegmentDimension';
import { dragAbout, dragTurn, layout, type Axis3, type Projector } from '../src/viewport/gizmo';

function edgeLength(poly: Polygon, edgeIdx: number): number {
  const n = poly.points.length;
  const a = poly.points[edgeIdx];
  const b = poly.points[(edgeIdx + 1) % n];
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function makeOrbitProjector(azimDeg: number, elevDeg: number, scale = 10): Projector {
  const az = (azimDeg * Math.PI) / 180;
  const el = (elevDeg * Math.PI) / 180;
  // Camera position direction from origin
  const eyeDir: Vec3 = [
    Math.cos(el) * Math.cos(az),
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
  ];
  // Camera looks from eyeDir toward origin -> forward = -eyeDir
  const forward: Vec3 = [-eyeDir[0], -eyeDir[1], -eyeDir[2]];
  // World up = +Z (fallback +Y when looking straight down Z)
  const upRef: Vec3 = Math.abs(forward[2]) > 0.99 ? [0, 1, 0] : [0, 0, 1];
  // right = normalize(forward × upRef)
  const rx = forward[1] * upRef[2] - forward[2] * upRef[1];
  const ry = forward[2] * upRef[0] - forward[0] * upRef[2];
  const rz = forward[0] * upRef[1] - forward[1] * upRef[0];
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const right: Vec3 = [rx / rLen, ry / rLen, rz / rLen];
  // camUp = right × forward
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  return {
    forward,
    size: 10,
    project: (p: Vec3) => [
      500 + (p[0] * right[0] + p[1] * right[1] + p[2] * right[2]) * scale,
      500 - (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]) * scale,
    ],
  };
}

test('inline segment dimension preserves H, V, and Equal constraints and resizes coupled edges together', () => {
  // 4-sided closed polygon (initially 40 x 40) with explicit H(edge 0), V(edge 1), and Equal(edge 0, edge 1)
  let poly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [0, 0],
      [40, 0],
      [40, 40],
      [0, 40],
    ],
    hv: { h: [0], v: [1] },
  };
  const eqApplied = applyConstraint(
    poly,
    [
      { kind: 'edge', i: 0 },
      { kind: 'edge', i: 1 },
    ],
    'equal',
  );
  assert.equal(eqApplied.ok, true, 'equal constraint should apply cleanly');
  poly = eqApplied.shape;

  const beforeSolve = solveShape(poly);
  const beforeEntries = constraintEntries(poly);
  assert.ok(beforeSolve.ok);
  assert.ok(beforeEntries.some(e => e.id === 'h:0'), 'H constraint on edge 0 present before dim');
  assert.ok(beforeEntries.some(e => e.id === 'v:1'), 'V constraint on edge 1 present before dim');
  assert.ok(beforeEntries.some(e => /equal/i.test(e.label)), 'Equal constraint present before dim');
  assert.ok(poly.rules?.some(r => r.kind === 'equal'), 'Equal rule present on polygon before dim');

  const net = importSketchToVectorNetwork({ plane: xyPlane(), tool: 'dimension', shape: poly, done: [] });
  // Find segment corresponding to edge 0: (0,0) -> (40,0)
  const edge0Seg = net.segments.find(seg => {
    const a = net.vertices.find(v => v.id === seg.startVertexId);
    const b = net.vertices.find(v => v.id === seg.endVertexId);
    if (!a || !b) return false;
    return (
      (Math.hypot(a.x - 0, a.y - 0) < 0.05 && Math.hypot(b.x - 40, b.y - 0) < 0.05) ||
      (Math.hypot(b.x - 0, b.y - 0) < 0.05 && Math.hypot(a.x - 40, a.y - 0) < 0.05)
    );
  });
  assert.ok(edge0Seg, 'should find vector network segment for edge 0');

  const res = applyInlineSegmentDimensionToShapes([poly], net, edge0Seg.id, 30);
  assert.equal(res.handled, true);
  assert.equal(res.ok, true);
  if (!res.handled || !res.ok) return;

  const nextPoly = res.nextShapes[0];
  assert.equal(nextPoly.kind, 'polygon');
  if (nextPoly.kind !== 'polygon') return;

  const afterSolve = solveShape(nextPoly);
  const afterEntries = constraintEntries(nextPoly);
  assert.ok(afterSolve.ok);

  // All 3 prior constraints must survive + driving length added
  assert.ok(afterEntries.some(e => e.id === 'h:0'), 'H constraint on edge 0 preserved');
  assert.ok(afterEntries.some(e => e.id === 'v:1'), 'V constraint on edge 1 preserved');
  assert.ok(afterEntries.some(e => /equal/i.test(e.label)), 'Equal constraint preserved');
  assert.ok(nextPoly.rules?.some(r => r.kind === 'equal'), 'Equal rule preserved on polygon');
  assert.equal(nextPoly.lengths?.[0], 30, 'driving length recorded on edge 0');
  assert.ok(
    afterSolve.dof <= beforeSolve.dof,
    `DOF must not increase (before=${beforeSolve.dof}, after=${afterSolve.dof})`,
  );

  // Both edge 0 and edge 1 must resize to 30 mm while staying horizontal & vertical
  assert.ok(Math.abs(edgeLength(nextPoly, 0) - 30) < 1e-3, `edge 0 should be 30mm, got ${edgeLength(nextPoly, 0)}`);
  assert.ok(Math.abs(edgeLength(nextPoly, 1) - 30) < 1e-3, `edge 1 should be 30mm, got ${edgeLength(nextPoly, 1)}`);
  assert.ok(
    Math.abs(nextPoly.points[1][1] - nextPoly.points[0][1]) < 1e-3,
    'edge 0 must remain horizontal',
  );
  assert.ok(
    Math.abs(nextPoly.points[2][0] - nextPoly.points[1][0]) < 1e-3,
    'edge 1 must remain vertical',
  );
});

test('dragTurn produces positive degrees when dragging along positive right-handed arc across face-on, oblique, and near-edge-on views', () => {
  const centre: Vec3 = [0, 0, 0];
  const cameras: { name: string; P: Projector }[] = [
    { name: 'face-on top', P: makeOrbitProjector(45, 85) },
    { name: 'isometric', P: makeOrbitProjector(45, 35) },
    { name: 'oblique low +12deg', P: makeOrbitProjector(35, 12) },
    { name: 'near-edge-on +3deg', P: makeOrbitProjector(35, 3) },
    { name: 'exact edge-on 0deg', P: makeOrbitProjector(35, 0) },
    { name: 'near-edge-on -3deg (below equator)', P: makeOrbitProjector(35, -3) },
    { name: 'oblique below -25deg', P: makeOrbitProjector(125, -25) },
    { name: 'back-side azimuth 215deg, +5deg', P: makeOrbitProjector(215, 5) },
  ];

  for (const { name, P } of cameras) {
    const L = layout({ origin: centre, turn: [0, 1, 2] }, P);
    for (const axis of [0, 1, 2] as Axis3[]) {
      const u = ((axis + 1) % 3) as Axis3;
      const v = ((axis + 2) % 3) as Axis3;
      const su = P.forward[u] > 0 ? -1 : 1;
      const sv = P.forward[v] > 0 ? -1 : 1;
      const r = 0.82 * P.size;
      const unit = (k: Axis3): Vec3 => (k === 0 ? [1, 0, 0] : k === 1 ? [0, 1, 0] : [0, 0, 1]);
      const eu = unit(u), ev = unit(v);
      const mid3: Vec3 = [
        centre[0] + eu[0] * su * r * Math.SQRT1_2 + ev[0] * sv * r * Math.SQRT1_2,
        centre[1] + eu[1] * su * r * Math.SQRT1_2 + ev[1] * sv * r * Math.SQRT1_2,
        centre[2] + eu[2] * su * r * Math.SQRT1_2 + ev[2] * sv * r * Math.SQRT1_2,
      ];
      // Exact 3D tangent for a +θ right-handed rotation at mid3: axis × mid3
      const t3: Vec3 = [
        -sv * Math.SQRT1_2 * eu[0] + su * Math.SQRT1_2 * ev[0],
        -sv * Math.SQRT1_2 * eu[1] + su * Math.SQRT1_2 * ev[1],
        -sv * Math.SQRT1_2 * eu[2] + su * Math.SQRT1_2 * ev[2],
      ];
      const pFrom = P.project(mid3);
      const pTo = P.project([mid3[0] + t3[0] * 2, mid3[1] + t3[1] * 2, mid3[2] + t3[2] * 2]);
      const screenStep = Math.hypot(pTo[0] - pFrom[0], pTo[1] - pFrom[1]);
      if (screenStep < 1) continue; // tangent completely perpendicular to screen (not draggable)

      const deg = dragTurn(pFrom, pTo, centre, axis, P);
      assert.ok(
        deg > 0,
        `camera="${name}" axis=${axis} forward=${JSON.stringify(P.forward)} expected > 0 deg, got ${deg}`,
      );
      const degRev = dragTurn(pTo, pFrom, centre, axis, P);
      assert.ok(
        degRev < 0,
        `camera="${name}" axis=${axis} reverse drag expected < 0 deg, got ${degRev}`,
      );
      assert.ok(L.arcs.some(a => a.axis === axis));
    }
  }

  // Verify dragAbout also stays positive when dragging along +θ tangent on a near-edge-on arbitrary axis
  const P = makeOrbitProjector(20, 2);
  const arbAxis: Vec3 = [0, 0, 1];
  const r = 0.82 * P.size;
  const from3: Vec3 = [r * Math.cos((20 * Math.PI) / 180), r * Math.sin((20 * Math.PI) / 180), 0];
  const tan3: Vec3 = [-Math.sin((20 * Math.PI) / 180), Math.cos((20 * Math.PI) / 180), 0];
  const p0 = P.project(from3);
  const p1 = P.project([from3[0] + tan3[0] * 2, from3[1] + tan3[1] * 2, from3[2] + tan3[2] * 2]);
  assert.ok(dragAbout(p0, p1, centre, arbAxis, P) > 0, 'dragAbout near edge-on must match +θ tangent');
});

test('hud.json has 100% EN/KO key parity, stays under 40 KB, and includes revolve origin axis keys', () => {
  const enPath = path.resolve(process.cwd(), 'src/i18n/locales/en/hud.json');
  const koPath = path.resolve(process.cwd(), 'src/i18n/locales/ko/hud.json');
  const enStat = fs.statSync(enPath);
  const koStat = fs.statSync(koPath);
  assert.ok(enStat.size < 40 * 1024, `en/hud.json must be < 40 KB (got ${enStat.size})`);
  assert.ok(koStat.size < 40 * 1024, `ko/hud.json must be < 40 KB (got ${koStat.size})`);

  const en = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(enKeys, koKeys, 'en/hud.json and ko/hud.json must have identical keys');

  for (const key of [
    'hud.revolve.originAxesLabel',
    'hud.revolve.worldAxisAria',
    'hud.revolve.worldAxisPerpendicular',
  ]) {
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en/hud.json missing ${key}`);
    assert.ok(typeof ko[key] === 'string' && ko[key].length > 0, `ko/hud.json missing ${key}`);
  }
});
