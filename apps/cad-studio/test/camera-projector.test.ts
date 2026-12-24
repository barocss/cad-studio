import test from 'node:test';
import assert from 'node:assert/strict';
import { OrbitCamera } from '../src/viewport/camera';
import { SUBD_PRIMITIVE_CREATE_IDS } from '../src/state/useStudioCommandApply';
import type { Vec3 } from '@barocss/cad-model/engine';

// The projector keeps its camera basis and optics until the camera moves. Each value it depends on, changed in place
// after a projection, must give what a camera made fresh with the same values projects — bit for bit.

const points: Vec3[] = [[0, 0, 0], [32, 16, 4], [-40, 25, 60], [100, -3, -20]];
const same = (a: OrbitCamera, b: OrbitCamera) => {
  for (const p of points) assert.deepEqual(a.project(p, 800, 600), b.project(p, 800, 600));
};
const fresh = (c: OrbitCamera): OrbitCamera => {
  const f = new OrbitCamera();
  f.target = [...c.target]; f.distance = c.distance; f.yaw = c.yaw; f.pitch = c.pitch; f.fovY = c.fovY; f.ortho = c.ortho; f.aspect = c.aspect;
  return f;
};
const changes: [string, (c: OrbitCamera) => void][] = [
  ['target[0] in place', c => { c.target[0] += 5; }],
  ['target[1] in place', c => { c.target[1] -= 7; }],
  ['target[2] in place', c => { c.target[2] += 1.5; }],
  ['target replaced', c => { c.target = [1, 2, 3]; }],
  ['distance', c => { c.distance *= 1.3; }],
  ['yaw', c => { c.yaw += 0.2; }],
  ['pitch', c => { c.pitch -= 0.1; }],
  ['fovY', c => { c.fovY *= 0.8; }],
  ['ortho', c => { c.ortho = !c.ortho; }],
  ['aspect', c => { c.aspect = 1.6; }],
  ['orbit', c => { c.orbit(30, -12); }],
  ['pan', c => { c.pan(40, 25, 600); }],
  ['zoom', c => { c.zoom(0.7, 0.3, -0.2); }],
  ['fit', c => { c.fit([-10, -10, 0], [10, 20, 5]); }],
  ['setView', c => { c.setView('front'); }],
];

for (const [name, change] of changes) test(`camera.project after ${name}: the same as a fresh camera's`, () => {
  const c = new OrbitCamera(); c.aspect = 4 / 3;
  same(c, fresh(c));
  change(c);
  same(c, fresh(c));
  // (And again, from the kept basis and optics.)
  same(c, fresh(c));
});

test('camera.project centers its actual target while raster matrices stay unchanged', () => {
  const c = new OrbitCamera(); c.aspect = 1.25; c.orbit(10, 5);
  const m = c.viewProjection(), q = c.project(c.target, 800, 600);
  assert.ok(Math.abs(q[0] - 400) < 1e-10 && Math.abs(q[1] - 300) < 1e-10);
  assert.deepEqual(c.viewProjection(), m);
});

test('ViewCube resolveLookFromAngles snaps pure TOP/BOTTOM to axis-aligned -PI/2 yaw (#630)', () => {
  const top = OrbitCamera.resolveLookFromAngles([0, 0, 1]);
  const bottom = OrbitCamera.resolveLookFromAngles([0, 0, -1]);
  assert.ok(Math.abs(top.yaw - (-Math.PI / 2)) < 1e-12, `TOP yaw should be -PI/2, got ${top.yaw}`);
  assert.ok(top.pitch > Math.PI / 2 - 0.001, `TOP pitch should be near +PI/2, got ${top.pitch}`);
  assert.ok(Math.abs(bottom.yaw - (-Math.PI / 2)) < 1e-12, `BOTTOM yaw should be -PI/2, got ${bottom.yaw}`);
  assert.ok(bottom.pitch < -Math.PI / 2 + 0.001, `BOTTOM pitch should be near -PI/2, got ${bottom.pitch}`);

  // Diagonal / front / right directions preserve exact atan2(y, x).
  const right = OrbitCamera.resolveLookFromAngles([1, 0, 0]);
  assert.ok(Math.abs(right.yaw) < 1e-12);
  assert.ok(Math.abs(right.pitch) < 1e-12);

  // Verify world +X maps to screen right when using TOP target angles.
  const cam = new OrbitCamera();
  cam.yaw = top.yaw; cam.pitch = top.pitch; cam.roll = 0;
  const basis = cam.basis();
  assert.ok(basis.right[0] > 0.999 && Math.abs(basis.right[1]) < 1e-3, `TOP view +X must align right, got ${basis.right}`);
});

test('OrbitCamera.isBoundsInView detects off-screen SubD primitives and SUBD_PRIMITIVE_CREATE_IDS covers box/sphere (#574)', () => {
  assert.equal(SUBD_PRIMITIVE_CREATE_IDS.has('subd-box'), true);
  assert.equal(SUBD_PRIMITIVE_CREATE_IDS.has('subd-sphere'), true);

  const cam = new OrbitCamera();
  cam.aspect = 16 / 9;
  cam.setView('iso');
  cam.target = [0, 0, 0];
  cam.distance = 80;

  assert.equal(cam.isBoundsInView({ min: [-10, -10, -10], max: [10, 10, 10] }, 1280, 720), true);
  assert.equal(cam.isBoundsInView({ min: [5000, 5000, 0], max: [5020, 5020, 20] }, 1280, 720), false);
});
