import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssemblyVideoPlan,
  cameraPoseToRenderCamera,
  computeAssemblyVideoFrameCount,
  exportAssemblyVideo,
  poseListToTranslationMap,
  sampleAssemblyVideoFrame,
  type AssemblyVideoBodySource,
} from '../src/viewport/assemblyVideo';

const SAMPLE_BODIES: readonly AssemblyVideoBodySource[] = [
  { key: 'base', name: 'base_plate', bounds: { min: [-40, -30, 0], max: [40, 30, 10] } },
  { key: 'housing', name: 'housing_body', bounds: { min: [-25, -20, 10], max: [25, 20, 45] } },
  { key: 'bolt_1', name: 'M4_bolt_1', bounds: { min: [28, 18, 8], max: [32, 22, 24] } },
];

test('buildAssemblyVideoPlan returns null for empty assemblies and builds sequence for valid bodies', () => {
  assert.equal(buildAssemblyVideoPlan([]), null);
  const plan = buildAssemblyVideoPlan(SAMPLE_BODIES, { sequence: { motionMode: 'linear-insert' } });
  assert.ok(plan);
  assert.equal(plan.bodyCount, 3);
  assert.equal(plan.layout.placements.length, 3);
  assert.equal(plan.sequence.steps.length, 3);
});

test('sampleAssemblyVideoFrame produces exact assembled zero delta at t=1 and finite poses across [0,1]', () => {
  const plan = buildAssemblyVideoPlan(SAMPLE_BODIES);
  assert.ok(plan);
  const start = sampleAssemblyVideoFrame(plan.sequence, 0);
  const mid = sampleAssemblyVideoFrame(plan.sequence, 0.5);
  const end = sampleAssemblyVideoFrame(plan.sequence, 1);

  assert.equal(start.poses.length, 3);
  assert.equal(mid.poses.length, 3);
  assert.equal(end.poses.length, 3);

  const endMap = poseListToTranslationMap(end.poses);
  for (const body of SAMPLE_BODIES) {
    const [dx, dy, dz] = endMap[body.key]!;
    assert.ok(Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6 && Math.abs(dz) < 1e-6);
  }

  const cam = cameraPoseToRenderCamera(mid.camera, Math.PI / 4);
  assert.ok(Number.isFinite(cam.distance) && cam.distance >= 1);
  assert.ok(Number.isFinite(cam.yaw) && Number.isFinite(cam.pitch));
  assert.equal(cam.ortho, false);
});

test('computeAssemblyVideoFrameCount clamps duration safely', () => {
  assert.equal(computeAssemblyVideoFrameCount(0, 30), 60);
  assert.equal(computeAssemblyVideoFrameCount(6, 30), 180);
  assert.equal(computeAssemblyVideoFrameCount(999, 30), 600);
});

test('exportAssemblyVideo reports progress and supports AbortSignal cancellation', async () => {
  const plan = buildAssemblyVideoPlan(SAMPLE_BODIES);
  assert.ok(plan);
  const progressValues: number[] = [];
  const appliedCount = { n: 0 };

  const blob = await exportAssemblyVideo({
    durationSec: 2,
    fps: 10,
    sequence: plan.sequence,
    fovYRad: Math.PI / 4,
    recordFrameLoop: async (count, _fps, drawFrame) => {
      for (let i = 0; i < count; i++) drawFrame(i);
      return new Blob(['webm'], { type: 'video/webm' });
    },
    onApplyFrame: () => { appliedCount.n++; },
    onProgress: p => progressValues.push(p),
  });

  assert.equal(blob.type, 'video/webm');
  assert.equal(appliedCount.n, 20);
  assert.equal(progressValues[progressValues.length - 1], 1);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    exportAssemblyVideo({
      durationSec: 2,
      fps: 10,
      sequence: plan.sequence,
      fovYRad: Math.PI / 4,
      recordFrameLoop: async () => new Blob([]),
      onApplyFrame: () => {},
      signal: controller.signal,
    }),
    err => err instanceof DOMException && err.name === 'AbortError',
  );
});
