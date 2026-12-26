import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { extrudeCommand, type Ctx } from '@barocss/cad-model/app';
import { rectanglePart, withNode } from '@barocss/cad-model/doc';
import {
  SPLIT_GIZMO_SOFT_MARGIN_MM,
  rotateSplitPlaneNormal,
  splitPlaneTangentAxes,
  switchSplitPlaneAxis,
} from '../src/viewport/useCommandGizmos';
import { hitTest, layout, type Projector, type TransformGizmo } from '../src/viewport/gizmo';
import { OrbitCamera } from '../src/viewport/camera';
import { isBodySelectedExtrudeGuard, studioCommandAvailability } from '../src/app/starterCatalogs';
import { extrudeRailHelp } from '../src/app/extrudeRailHelp';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { preferredPickFilterForPrereq } from '../src/app/studioCommandLaunch';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

// ---------------------------------------------------------------------------
// 1. rotateSplitPlaneNormal & splitPlaneTangentAxes
// ---------------------------------------------------------------------------
test('Wave 29 #1: rotateSplitPlaneNormal performs exact Rodrigues rotation, normalizes, preserves pivot, and clamps to body bounds', () => {
  const bounds = { min: [0, -10, 0] as const, max: [40, 30, 20] as const };
  const pivot: [number, number, number] = [20, 10, 10];

  // 90° about +Z rotates +X -> +Y
  const rot90 = rotateSplitPlaneNormal([1, 0, 0], [0, 0, 1], 90, pivot, bounds);
  assert.ok(Math.abs(rot90.normal[0]) < 1e-9);
  assert.ok(Math.abs(rot90.normal[1] - 1) < 1e-9);
  assert.ok(Math.abs(rot90.normal[2]) < 1e-9);
  assert.equal(rot90.nx, 0);
  assert.equal(rot90.ny, 1);
  assert.equal(rot90.nz, 0);
  // Pivot (20, 10, 10) dotted with (0, 1, 0) = 10
  assert.equal(rot90.at, 10);
  assert.ok(Math.abs(rot90.minProj - -10) < 1e-9);
  assert.ok(Math.abs(rot90.maxProj - 30) < 1e-9);

  // 45° about +Y rotates +X -> (cos 45°, 0, -sin 45°)
  const rot45 = rotateSplitPlaneNormal([5, 0, 0], [0, 3, 0], 45, pivot, bounds);
  const len = Math.hypot(rot45.normal[0], rot45.normal[1], rot45.normal[2]);
  assert.ok(Math.abs(len - 1) < 1e-12, 'rotated normal must be exact unit length');
  assert.ok(Math.abs(rot45.normal[0] - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(rot45.normal[1]) < 1e-9);
  assert.ok(Math.abs(rot45.normal[2] + Math.SQRT1_2) < 1e-9);
  const expectedDot = pivot[0] * rot45.normal[0] + pivot[1] * rot45.normal[1] + pivot[2] * rot45.normal[2];
  assert.ok(Math.abs(rot45.at - expectedDot) < 0.01, 'at must preserve dot(pivot, nextNormal) inside bounds');

  // Out-of-bounds pivot is safely soft-clamped inside [minProj + 0.25, maxProj - 0.25]
  const farPivot: [number, number, number] = [200, 10, 10];
  const clamped = rotateSplitPlaneNormal([1, 0, 0], [0, 0, 1], 0, farPivot, bounds);
  assert.equal(clamped.at, 40 - SPLIT_GIZMO_SOFT_MARGIN_MM);

  // Tangent axes are orthonormal and perpendicular to normal for cardinal and oblique normals
  for (const n of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 2, 3]] as [number, number, number][]) {
    const nLen = Math.hypot(...n);
    const un: [number, number, number] = [n[0] / nLen, n[1] / nLen, n[2] / nLen];
    const [u, v] = splitPlaneTangentAxes(n);
    assert.ok(Math.abs(Math.hypot(...u) - 1) < 1e-9);
    assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-9);
    assert.ok(Math.abs(u[0] * un[0] + u[1] * un[1] + u[2] * un[2]) < 1e-9);
    assert.ok(Math.abs(v[0] * un[0] + v[1] * un[1] + v[2] * un[2]) < 1e-9);
    assert.ok(Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) < 1e-9);
  }
});

// ---------------------------------------------------------------------------
// 2. switchSplitPlaneAxis (X / Y / Z / Any)
// ---------------------------------------------------------------------------
test('Wave 29 #2: switchSplitPlaneAxis centers at inside bounds and preserves normal when switching to Any (n)', () => {
  const bounds = { min: [10, -20, 4] as const, max: [50, 20, 24] as const };

  // Switch to X, Y, Z resets at to body midpoint along each axis
  assert.deepEqual(switchSplitPlaneAxis(bounds, { axis: 'z', at: 5 }, 'x'), { axis: 'x', at: 30 });
  assert.deepEqual(switchSplitPlaneAxis(bounds, { axis: 'x', at: 12 }, 'y'), { axis: 'y', at: 0 });
  assert.deepEqual(switchSplitPlaneAxis(bounds, { axis: 'y', at: 8 }, 'z'), { axis: 'z', at: 14 });

  // Switch from Y to Any ('n') initializes (nx, ny, nz) = (0, 1, 0) and centers at
  const yToN = switchSplitPlaneAxis(bounds, { axis: 'y', at: 18 }, 'n');
  assert.equal(yToN.axis, 'n');
  assert.equal(yToN.nx, 0);
  assert.equal(yToN.ny, 1);
  assert.equal(yToN.nz, 0);
  assert.equal(yToN.at, 0);

  // Switch from Z to Any ('n') initializes (0, 0, 1) and centers at = 14
  const zToN = switchSplitPlaneAxis(bounds, { axis: 'z', at: 20 }, 'n');
  assert.equal(zToN.axis, 'n');
  assert.equal(zToN.nx, 0);
  assert.equal(zToN.ny, 0);
  assert.equal(zToN.nz, 1);
  assert.equal(zToN.at, 14);

  // Switch from oblique Any normal normalizes (3, 4, 0) -> (0.6, 0.8, 0) and centers at
  const obliqueToN = switchSplitPlaneAxis(bounds, { axis: 'n', nx: 3, ny: 4, nz: 0, at: 0 }, 'n');
  assert.equal(obliqueToN.nx, 0.6);
  assert.equal(obliqueToN.ny, 0.8);
  assert.equal(obliqueToN.nz, 0);
  // Center (30, 0, 14) . (0.6, 0.8, 0) = 18
  assert.equal(obliqueToN.at, 18);

  // Degenerate zero normal falls back cleanly to [1, 0, 0]
  const zeroToN = switchSplitPlaneAxis(bounds, { axis: 'n', nx: 0, ny: 0, nz: 0, at: 0 }, 'n');
  assert.equal(zeroToN.nx, 1);
  assert.equal(zeroToN.ny, 0);
  assert.equal(zeroToN.nz, 0);
  assert.equal(zeroToN.at, 30);
});

// ---------------------------------------------------------------------------
// 3. Gizmo turnRings layout + hitTest for 2 orthogonal tilt arcs
// ---------------------------------------------------------------------------
test('Wave 29 #3: TransformGizmo turnRings lays out and hit-tests 2 orthogonal rotation arcs for Split Any Direction', () => {
  const cam = new OrbitCamera();
  cam.target = [0, 0, 0];
  cam.distance = 120;
  cam.yaw = 0.7;
  cam.pitch = 0.45;
  const w = 800;
  const h = 600;
  const basis = cam.basis();
  const P: Projector = {
    project: p => cam.project(p, w, h),
    forward: basis.forward,
    size: 20,
  };

  const normal: [number, number, number] = [1, 0, 0];
  const [u, v] = splitPlaneTangentAxes(normal);
  const gizmo: TransformGizmo = {
    origin: [0, 0, 0],
    moveAlong: { direction: normal, label: 'N' },
    turnRings: [
      { id: 'u', axis: u, radial: normal, label: 'Tilt U', color: '#38bdf8' },
      { id: 'v', axis: v, radial: normal, label: 'Tilt V', color: '#a78bfa' },
    ],
  };

  const L = layout(gizmo, P);
  assert.equal(L.customArcs.length, 2, 'must project both orthogonal tilt arcs');
  for (const arc of L.customArcs) {
    const mid = arc.points[Math.floor(arc.points.length / 2)];
    const hit = hitTest(mid, gizmo, [], P);
    assert.deepEqual(hit, { kind: 'turn-ring', index: arc.index });
  }
});

// ---------------------------------------------------------------------------
// 4. Body-Selected Extrude Stale-Sketch Guard
// ---------------------------------------------------------------------------
test('Wave 29 #4: Body-selected extrude blocks silent stale-sketch fallback while preserving face, sketch, and no-body sketch extrude', () => {
  // Build a doc with an extruded solid box + an unused earlier sketch (simulating post-Split / existing solid + earlier sketch)
  const baseSolid = rectanglePart(30, 20, 10);
  const { id: _ignoreId, ...unusedSketch } = baseSolid.nodes[0] as Record<string, unknown>;
  const doc = withNode(baseSolid, unusedSketch as typeof baseSolid.nodes[0]);
  const evalRes = evaluateDoc(doc, 0);
  assert.ok(evalRes.ok && evalRes.bodies.length >= 1, 'test doc must evaluate to at least one solid body');

  const makeCtx = (selection: Ctx['selection']): Ctx => ({
    doc,
    bodies: evalRes.bodies,
    selection,
  });

  // Case A: Solid body selected (bodies: [0], faces: [], sketches: []) -> BLOCKED (triggers Command-First pick mode)
  const bodySelCtx = makeCtx({ bodies: [0], faces: [], edges: [] });
  assert.equal(isBodySelectedExtrudeGuard('extrude', bodySelCtx.selection), true);
  const bodyAvail = studioCommandAvailability(extrudeCommand, bodySelCtx);
  assert.equal(bodyAvail.ok, false, 'extrude must not silently fall back to earlier sketch when a solid body is selected');
  if (!bodyAvail.ok) {
    const prereq = classifyCommandPrereq(bodyAvail.reason, 'en');
    assert.equal(prereq.kind, 'sketch-or-face');
    assert.equal(preferredPickFilterForPrereq(prereq, bodyAvail.reason), 'all');
  }
  const railHelp = extrudeRailHelp(bodySelCtx, true, 'en');
  assert.equal(railHelp.ok, false, 'extrudeRailHelp must also reflect the body-selected guard');

  // Case B: Planar face selected (faces: [{ body: 0, face: 0 }], bodies: []) -> ALLOWED
  const planarFaceIdx = evalRes.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');
  assert.ok(planarFaceIdx >= 0);
  const faceSelCtx = makeCtx({ bodies: [], faces: [{ body: 0, face: planarFaceIdx }], edges: [] });
  assert.equal(isBodySelectedExtrudeGuard('extrude', faceSelCtx.selection), false);
  assert.equal(studioCommandAvailability(extrudeCommand, faceSelCtx).ok, true);

  // Case C: Explicit sketch selected (sketches: [0]) -> ALLOWED
  const sketchSelCtx = makeCtx({ bodies: [], faces: [], edges: [], sketches: [0] });
  assert.equal(isBodySelectedExtrudeGuard('extrude', sketchSelCtx.selection), false);
  assert.equal(studioCommandAvailability(extrudeCommand, sketchSelCtx).ok, true);

  // Case D: No body selected + fresh un-extruded sketch ready -> ALLOWED
  const emptySelCtx = makeCtx({ bodies: [], faces: [], edges: [] });
  assert.equal(isBodySelectedExtrudeGuard('extrude', emptySelCtx.selection), false);
  assert.equal(studioCommandAvailability(extrudeCommand, emptySelCtx).ok, true);
});

// ---------------------------------------------------------------------------
// 5. UI Contract, Wiring & EN/KO i18n Parity
// ---------------------------------------------------------------------------
test('Wave 29 #5: Split gizmo axis switcher pill, tilt rings wiring, and EN/KO i18n parity', () => {
  const viewportSrc = readFileSync(path.join(STUDIO_SRC, 'viewport/view/useViewportOverlays.tsx'), 'utf8');
  const gizmoHookSrc = readFileSync(path.join(STUDIO_SRC, 'viewport/useCommandGizmos.ts'), 'utf8');
  const enVp = JSON.parse(readFileSync(path.join(STUDIO_SRC, 'i18n/locales/en/viewport.json'), 'utf8')) as Record<string, string>;
  const koVp = JSON.parse(readFileSync(path.join(STUDIO_SRC, 'i18n/locales/ko/viewport.json'), 'utf8')) as Record<string, string>;
  const enDiag = JSON.parse(readFileSync(path.join(STUDIO_SRC, 'i18n/locales/en/diagnostics.json'), 'utf8')) as Record<string, string>;
  const koDiag = JSON.parse(readFileSync(path.join(STUDIO_SRC, 'i18n/locales/ko/diagnostics.json'), 'utf8')) as Record<string, string>;

  assert.match(viewportSrc, /data-split-gizmo-axis-bar="true"/);
  assert.match(viewportSrc, /data-split-gizmo-axis=\{opt\.axis\}/);
  assert.match(viewportSrc, /aria-pressed=\{isActive\}/);
  assert.match(gizmoHookSrc, /turnRings:/);
  assert.match(gizmoHookSrc, /onTurnRing:/);
  assert.match(gizmoHookSrc, /axisBar:/);
  assert.match(gizmoHookSrc, /cancelOnEscape: true/);

  for (const key of ['viewport.splitGizmo.axisGroup', 'viewport.splitGizmo.any', 'viewport.splitGizmo.tiltU', 'viewport.splitGizmo.tiltV']) {
    assert.ok(enVp[key], `missing EN viewport key: ${key}`);
    assert.ok(koVp[key], `missing KO viewport key: ${key}`);
  }
  assert.ok(enDiag['prereq.extrudePickFaceOrSketch'], 'missing EN diagnostics key');
  assert.ok(koDiag['prereq.extrudePickFaceOrSketch'], 'missing KO diagnostics key');
});

test('Wave 29 #6: Split sibling body step rows only highlight the selected body in Browser tree', async () => {
  const { isBodyStepRowSelected } = await import('../src/ui/BodyBrowserRows.tsx');
  assert.equal(isBodyStepRowSelected(2, 2, 0, [1]), false, 'unselected split sibling body 0 must not highlight');
  assert.equal(isBodyStepRowSelected(2, 2, 1, [1]), true, 'selected split body 1 highlights cleanly');
  assert.equal(isBodyStepRowSelected(2, 2, 0, []), true, 'empty body selection allows node highlight');
  assert.equal(isBodyStepRowSelected(3, 2, 1, [1]), false, 'different step index must not highlight');
});
