import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { rectanglePart } from '@barocss/cad-model/doc';
import { commands, type Ctx } from '@barocss/cad-model/app';
import type { Active } from '../src/app/commandState';
import {
  resolveDraftMaxSafeDeg,
  resolveEdgeBlendMaxSafeMm,
  resolveExtrudeMaxSafeDraftDeg,
  resolveProactiveFieldMax,
  resolveShellMaxSafeThicknessMm,
} from '../src/app/gizmoSafeLimits';

test('resolveExtrudeMaxSafeDraftDeg bounds inward draft proactively before walls cross', () => {
  // 20x20 rectangle (halfSpan = 10 mm) extruded to h = 22 mm -> atan(9.4 / 22) = 23.1 deg -> floor 23 deg
  const doc = { ...rectanglePart(20, 20, 8), nodes: [rectanglePart(20, 20, 8).nodes[0]] };
  const ev = evaluateDoc(doc, 1);
  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const ctx: Ctx = {
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [], edges: [], sketches: [0] },
    direct: [],
  };
  const active = {
    cmd: extrudeCmd,
    ctx,
    values: { direction: 'one-side', h: 22, draft: 10 },
    preview: 'ok',
  } as unknown as Active;

  const maxDeg = resolveExtrudeMaxSafeDraftDeg(active);
  assert.equal(maxDeg, 23);
  assert.equal(resolveProactiveFieldMax(active, 'draft', ev.bodies), 23);

  // Increasing height to 40 mm lowers max safe draft to floor(atan(9.4/40)) = 13 deg
  const taller = { ...active, values: { direction: 'one-side', h: 40, draft: 10 } } as unknown as Active;
  assert.equal(resolveExtrudeMaxSafeDraftDeg(taller), 13);
});

test('resolveShellMaxSafeThicknessMm, resolveDraftMaxSafeDeg, and resolveEdgeBlendMaxSafeMm bound 3D gizmos proactively', () => {
  const doc = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);

  // Shell on 64x32x8 box -> 45% of minDim (8) = 3.6 mm
  const shellCmd = commands.find(c => c.id === 'shell')!;
  const shellActive = {
    cmd: shellCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [0], faces: [], edges: [] }, direct: [] },
    values: { t: 1.5 },
    preview: 'ok',
  } as unknown as Active;
  assert.equal(resolveShellMaxSafeThicknessMm(shellActive, ev.bodies), 3.6);

  // Draft on 64x32x8 box along Z (pullSpan=8, minCrossHalf=16) -> capped at 44 deg
  const draftCmd = commands.find(c => c.id === 'draft')!;
  const draftActive = {
    cmd: draftCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: 0 }], edges: [] }, direct: [] },
    values: { pull: 'z', deg: 5 },
    preview: 'ok',
  } as unknown as Active;
  assert.equal(resolveDraftMaxSafeDeg(draftActive, ev.bodies), 44);

  // Draft single top face (+Z normal, full Z thickness 8 mm) along X:
  // full body X=64 -> atan(7.68 / 64) = 6.84 -> 6 deg; with neutral X=30 (pullSpan=34) -> atan(7.68 / 34) = 12.7 -> 12 deg
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.99);
  const draftXFull = {
    ...draftActive,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] }, direct: [] },
    values: { pull: 'x', deg: 2, sides: 'one', neutralMode: 'body-end' },
  } as unknown as Active;
  assert.equal(resolveDraftMaxSafeDeg(draftXFull, ev.bodies), 6);

  const draftXMid = {
    ...draftXFull,
    values: { pull: 'x', deg: 2, sides: 'one', neutralMode: 'fixed', neutral: 30 },
  } as unknown as Active;
  assert.equal(resolveDraftMaxSafeDeg(draftXMid, ev.bodies), 12);

  // Fillet / Chamfer on edge 0 of 64x32x8 box -> bounded below 8 mm
  const filletCmd = commands.find(c => c.id === 'fillet')!;
  const filletActive = {
    cmd: filletCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: [{ body: 0, edge: 0 }] }, direct: [] },
    values: { radius: 2 },
    preview: 'ok',
  } as unknown as Active;
  const maxR = resolveEdgeBlendMaxSafeMm(filletActive, ev.bodies);
  assert.ok(maxR !== null && maxR > 0 && maxR <= 8, `expected positive safe fillet limit <= 8, got ${maxR}`);
  // Fillet/Chamfer should not proactively clamp slider/gizmo below kernel-valid radii via 48% heuristic.
  assert.equal(resolveProactiveFieldMax(filletActive, 'radius', ev.bodies), null);
});
