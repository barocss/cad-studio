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
  sketchProfileMinHalfSpanMm,
} from '../src/app/gizmoSafeLimits';
import { resolveExtrudeDraftGizmoSpec } from '../src/viewport/useCommandGizmos';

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

test('two-sided Draft with asymmetric neutral plane computes independent safe max for deg vs deg2 (#1321)', () => {
  // 16x16x100 box, +X face, pull = 'z', neutral = 5 -> posSpan = 95 mm, negSpan = 5 mm
  const doc = rectanglePart(16, 16, 100);
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  const plusXFace = ev.bodies[0].mesh.faces.findIndex(f => f.normal[0] > 0.99);
  assert.ok(plusXFace >= 0);

  const draftCmd = commands.find(c => c.id === 'draft')!;
  const active = {
    cmd: draftCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: plusXFace }], edges: [] }, direct: [] },
    values: { pull: 'z', sides: 'two', neutralMode: 'fixed', neutral: 5, deg: 3, deg2: 35 },
    preview: 'ok',
  } as unknown as Active;

  // Long side (posSpan = 95 mm) clamps at 9 deg, while short side (negSpan = 5 mm) allows up to 44 deg (not 9 deg!).
  assert.equal(resolveProactiveFieldMax(active, 'deg', ev.bodies), 9);
  assert.equal(resolveProactiveFieldMax(active, 'deg2', ev.bodies), 44);

  // Reversed pull ('-z') swaps which span belongs to deg vs deg2.
  const revPull = { ...active, values: { ...active.values, pull: '-z' } } as unknown as Active;
  assert.equal(resolveProactiveFieldMax(revPull, 'deg', ev.bodies), 44);
  assert.equal(resolveProactiveFieldMax(revPull, 'deg2', ev.bodies), 9);
});

test('multi-region Extrude keeps 3D draft arc gizmo and tight line-arc loops bound safe draft accurately (#1321, #1308)', () => {
  const gizmoSingleRegion = resolveExtrudeDraftGizmoSpec(
    { at: [0, 0, 12], dir: [0, 0, 1] },
    { depth: 'blind', region: '0', draft: 5 },
  );
  assert.ok(gizmoSingleRegion !== null, 'single-region extrude must expose 3D draft arc gizmo');
  const gizmoMultiRegion = resolveExtrudeDraftGizmoSpec(
    { at: [0, 0, 12], dir: [0, 0, 1] },
    { depth: 'blind', region: '0,1', draft: 5 },
  );
  assert.ok(gizmoMultiRegion !== null, 'multi-region extrude must expose 3D draft arc gizmo');

  // Loop with a 1.2 mm narrow tab on a 38.1 x 20 mm profile:
  // Bbox-only estimation falsely claimed 38 deg, while the kernel collapses at >= 3 deg (height = 12 mm).
  // loopMinInwardOffsetMm computes the exact miter collapse limit (0.6 mm) -> proactiveMax = 2 deg (kernel-valid!).
  const narrowTabSketch = {
    kind: 'sketch' as const,
    plane: { origin: [0, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] },
    profile: 'loop' as const,
    segments: [
      { kind: 'line' as const, start: [0, 0] as [number, number], end: [38.1, 0] as [number, number] },
      { kind: 'line' as const, start: [38.1, 0] as [number, number], end: [38.1, 13.8] as [number, number] },
      { kind: 'line' as const, start: [38.1, 13.8] as [number, number], end: [20, 13.8] as [number, number] },
      { kind: 'line' as const, start: [20, 13.8] as [number, number], end: [20, 20] as [number, number] },
      { kind: 'line' as const, start: [20, 20] as [number, number], end: [18.8, 20] as [number, number] },
      { kind: 'line' as const, start: [18.8, 20] as [number, number], end: [18.8, 13.8] as [number, number] },
      { kind: 'line' as const, start: [18.8, 13.8] as [number, number], end: [0, 13.8] as [number, number] },
      { kind: 'line' as const, start: [0, 13.8] as [number, number], end: [0, 0] as [number, number] },
    ],
  };
  const halfSpan = sketchProfileMinHalfSpanMm(narrowTabSketch);
  assert.ok(halfSpan !== null && Math.abs(halfSpan - 0.6) < 1e-6, `expected exact miter limit 0.6 mm, got ${halfSpan}`);
  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const doc = { version: 1 as const, parameters: {}, nodes: [narrowTabSketch] };
  const active = {
    cmd: extrudeCmd,
    ctx: { doc, bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [0] }, direct: [] },
    values: { direction: 'one-side', h: 12, draft: 5 },
    preview: 'error',
  } as unknown as Active;
  const maxSafe = resolveExtrudeMaxSafeDraftDeg(active);
  assert.equal(maxSafe, 2, `expected proactiveMax = 2 deg (never inflated to 28+/38 deg), got ${maxSafe}`);
  // Verify against the real kernel: maxSafe (2 deg) succeeds while 5 deg fails
  assert.equal(evaluateDoc({ version: 1, parameters: {}, nodes: [narrowTabSketch, { kind: 'extrude', sketch: 0, height: 12, draft: maxSafe! }] }).ok, true);
  assert.equal(evaluateDoc({ version: 1, parameters: {}, nodes: [narrowTabSketch, { kind: 'extrude', sketch: 0, height: 12, draft: 5 }] }).ok, false);
});

test('linear & curve pattern count proactively caps at 64 so count=500 is blocked before evaluation (#1317)', () => {
  for (const cmdId of ['linear-pattern', 'linear-feature-pattern', 'curve-body-pattern'] as const) {
    const active = {
      cmd: { id: cmdId },
      ctx: { doc: { version: 1, parameters: {}, nodes: [] }, bodies: [], selection: { bodies: [0], faces: [], edges: [], sketches: [] } },
      values: { count: 500, count2: 1 },
      preview: 'ok',
    } as unknown as Active;
    assert.equal(resolveProactiveFieldMax(active, 'count', []), 64);
    assert.equal(resolveProactiveFieldMax(active, 'count2', []), 64);
  }
});
