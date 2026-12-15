import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleProjectOpenFit, shouldAutoFitLoadedDocument } from '../src/app/projectOpenFit';
import { OrbitCamera } from '../src/viewport/camera';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { ASSEMBLY_TEMPLATES, PARAMETRIC_TEMPLATES } from '../src/app/templates';

function clock() {
  const pending: (() => void)[] = [], delays: number[] = [];
  return { delays, schedule(run: () => void, delay: number) { delays.push(delay); pending.push(run); },
    flush() { for (const run of pending.splice(0)) run(); } };
}

test('a current completed project Open fits once after the unchanged 300ms delay', () => {
  const timer = clock(), accepted = {}; let fits = 0;
  scheduleProjectOpenFit(accepted, scope => scope === accepted, () => { fits++; }, timer.schedule);
  assert.equal(fits, 0); assert.deepEqual(timer.delays, [300]);
  timer.flush(); assert.equal(fits, 1); timer.flush(); assert.equal(fits, 1);
});

for (const event of ['new Open', 'document edit', 'project Close', 'App unmount'] as const) {
  test(`a completed Open's delayed fit is dropped after ${event}`, () => {
    const timer = clock(), accepted = {}; let current = accepted, mounted = true, fits = 0;
    scheduleProjectOpenFit(accepted, scope => mounted && scope === current, () => { fits++; }, timer.schedule);
    if (event === 'App unmount') mounted = false; else current = {};
    timer.flush(); assert.equal(fits, 0); assert.deepEqual(timer.delays, [300]);
  });
}

test('an older ready Open cannot fit a newer one, whose own fit remains eligible', () => {
  const timer = clock(), first = {}, second = {}; let current = first; const fitted: object[] = [];
  scheduleProjectOpenFit(first, scope => scope === current, () => fitted.push(first), timer.schedule);
  current = second;
  scheduleProjectOpenFit(second, scope => scope === current, () => fitted.push(second), timer.schedule);
  timer.flush(); assert.deepEqual(fitted, [second]);
});

test('shouldAutoFitLoadedDocument (#475): waits until new template/document evaluation settles, never fits stale bounds, and frames large->small template switches', () => {
  const base = {
    pendingGeneration: 2,
    currentGeneration: 2,
    fresh: true,
    busy: false,
    placedBusy: false,
    hasGeometry: true,
    cameraClaimedByInspection: false,
    suppressedByMode: false,
  };
  assert.equal(shouldAutoFitLoadedDocument(base), true, 'ready newly loaded document must auto-fit');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, fresh: false }), false, 'must wait while bodiesFor !== evaluated');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, busy: true }), false, 'must wait while worker is busy');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, placedBusy: true }), false, 'must wait while placed instances are evaluating');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, hasGeometry: false }), false, 'empty part must not auto-fit');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, cameraClaimedByInspection: true }), false, 'explicit inspection camera wins');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, suppressedByMode: true }), false, 'sketch/render/draw/print/cnc modes suppress auto-fit');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, pendingGeneration: 1 }), false, 'stale generation cannot trigger fit');
  assert.equal(shouldAutoFitLoadedDocument({ ...base, pendingGeneration: null }), false, 'already fitted generation must not refit');

  // Verify camera distance adapts cleanly between 6-DOF Industrial Robot Arm and CNC Bearing Flange Hub
  const robotTpl = ASSEMBLY_TEMPLATES.find(t => t.name === '6-DOF Industrial Robot Arm');
  const flangeTpl = PARAMETRIC_TEMPLATES.find(t => t.name === 'CNC Bearing Flange Hub');
  assert.ok(robotTpl && flangeTpl);
  const evRobot = evaluateDoc(robotTpl.doc(), 1);
  const evFlange = evaluateDoc(flangeTpl.doc(), 2);
  assert.equal(evRobot.ok, true);
  assert.equal(evFlange.ok, true);
  if (!evRobot.ok || !evFlange.ok) return;

  const unionBounds = (bodies: typeof evRobot.bodies) => {
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const b of bodies) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], b.mesh.bounds.min[k]);
        max[k] = Math.max(max[k], b.mesh.bounds.max[k]);
      }
    }
    return { min, max };
  };
  const cam = new OrbitCamera();
  cam.aspect = 880 / 900;
  const robotBox = unionBounds(evRobot.bodies);
  cam.fit(robotBox.min, robotBox.max);
  const robotDist = cam.distance;
  const flangeBox = unionBounds(evFlange.bodies);
  cam.fit(flangeBox.min, flangeBox.max);
  const flangeDist = cam.distance;
  assert.ok(robotDist > 500, `Robot Arm fit distance should zoom out (>500), got ${robotDist}`);
  assert.ok(flangeDist > 50 && flangeDist < robotDist / 4, `CNC Flange fit distance (${flangeDist}) must zoom back in from Robot Arm (${robotDist})`);
});
