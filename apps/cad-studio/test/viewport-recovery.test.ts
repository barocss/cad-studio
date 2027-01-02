import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRender, type Appearance, type RenderSettings } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { createViewportRecovery, viewportRecoveryToast, viewportRecoveryHost, type ViewportRecoveryNotice } from '../src/viewport/viewportRecovery';
import {
  extractBodyErrorInfo,
  normalizeUnifiedMaterial,
  SceneBodyMaterialError,
  validateSceneBodyMaterial,
} from '../src/viewport/unifiedMaterialSchema';
import { finishOf } from '../src/viewport/finish';
import { applyBarocadRenderSpec } from '../src/buildMode/buildLookPresets';
import { CpuRenderer } from '../src/viewport/cpuRenderer';
import { GpuRenderer } from '../src/viewport/gpuRenderer';
import { Renderer } from '../src/viewport/renderer';
import { OrbitCamera } from '../src/viewport/camera';
import type { SectionClip, ViewState } from '../src/viewport/viewportSceneShared';

function deferred() {
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function device() {
  const loss = deferred(), done = deferred(); let waits = 0;
  return { loss, done, lost: loss.promise, queue: { onSubmittedWorkDone() { waits++; return done.promise; } }, get waits() { return waits; } };
}
function rig() {
  const first = device(), frame = deferred(), notices: ViewportRecoveryNotice[] = [];
  const source = { ready: true, computeDevice: first, frame: () => frame.promise,
    recovery: null as Promise<void> | null, stats: { deviceLosses: 0 },
    onRecover: null as (() => void) | null, onRecoverError: null as ((error: { message: string }) => void) | null };
  const observer = createViewportRecovery(source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
  observer.setHost(notice => notices.push(notice));
  return { first, frame, notices, source, observer };
}
async function flush() { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
async function recreate(r: ReturnType<typeof rig>) {
  r.source.ready = false; r.first.loss.resolve(); await flush();
  const next = device(); r.source.computeDevice = next; r.source.ready = true; r.source.onRecover!(); return next;
}

test('D525 recreated resources and frame resolution do not announce restoration before the same device queue completes', async () => {
  const r = rig(), next = await recreate(r); assert.deepEqual(r.notices.map(n => n.state), ['restoring']);
  r.frame.resolve(); await flush(); assert.equal(next.waits, 1); assert.deepEqual(r.notices.map(n => n.state), ['restoring']);
  next.done.resolve(); await flush(); assert.deepEqual(r.notices.map(n => n.state), ['restoring', 'restored']); r.observer.dispose();
});
test('D525 queue rejection is a visible failure even when the Viewer frame promise resolves', async () => {
  const r = rig(), next = await recreate(r); r.frame.resolve(); await flush(); next.done.reject(new Error('submission failed')); await flush();
  assert.equal(r.notices.at(-1)?.state, 'failed'); assert.equal(r.notices.at(-1)?.detail, 'submission failed'); assert.ok(!r.notices.some(n => n.state === 'restored')); r.observer.dispose();
});
test('D525 a second loss invalidates completion of the first replacement device', async () => {
  const r = rig(), next = await recreate(r); r.frame.resolve(); await flush();
  r.source.ready = false; next.loss.resolve(); await flush(); next.done.resolve(); await flush();
  assert.ok(!r.notices.some(n => n.state === 'restored')); assert.equal(r.notices.at(-1)?.state, 'restoring');
  r.source.onRecoverError!(new Error('replacement unavailable')); assert.equal(r.notices.at(-1)?.state, 'failed'); r.observer.dispose();
});
test('D525 disposed observer clears host/source callbacks and ignores later device loss or queued completion', async () => {
  const r = rig(), next = await recreate(r), count = r.notices.length; r.frame.resolve(); await flush(); r.observer.dispose();
  assert.equal(r.source.onRecover, null); assert.equal(r.source.onRecoverError, null);
  next.done.resolve(); next.loss.resolve(); await flush(); assert.equal(r.notices.length, count);
});
test('D525 a recreated device that is replaced before frame completion cannot announce restoration', async () => {
  const r = rig(); await recreate(r); r.source.computeDevice = device(); r.frame.resolve(); await flush();
  assert.ok(!r.notices.some(n => n.state === 'restored')); r.observer.dispose();
});
test('D525 recovery failure retains its actionable message and later old-frame completion cannot replace it', async () => {
  const r = rig(), next = await recreate(r); r.source.onRecoverError!(new Error('no replacement device'));
  r.frame.resolve(); next.done.resolve(); await flush(); assert.equal(r.notices.at(-1)?.state, 'failed');
  assert.match(r.notices.at(-1)?.hint ?? '', /Save your work, then reload/); assert.equal(r.notices.at(-1)?.detail, 'no replacement device'); r.observer.dispose();
});

test('startup observer buffers diagnostics before attach without classifying an otherwise ready viewer as failed', () => {
  const source = rig(); source.observer.dispose();
  const observer = createViewportRecovery(), notices: ViewportRecoveryNotice[] = [];
  observer.report('An unrelated GPU validation message'); observer.setHost(notice => notices.push(notice));
  observer.attach(source.source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
  assert.deepEqual(notices, []); observer.dispose();
});
test('startup recovery pending at attach verifies a frame and the same queue before restored', async () => {
  const r = rig(); r.observer.dispose(); r.source.ready = false;
  const pending = deferred(); r.source.recovery = pending.promise;
  const observer = createViewportRecovery(), notices: ViewportRecoveryNotice[] = [];
  observer.setHost(notice => notices.push(notice)); observer.attach(r.source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
  assert.deepEqual(notices.map(n => n.state), ['restoring']);
  r.source.ready = true; r.source.recovery = null; pending.resolve(); await flush();
  r.frame.resolve(); await flush(); assert.equal(r.first.waits, 1);
  assert.deepEqual(notices.map(n => n.state), ['restoring']);
  r.first.done.resolve(); await flush(); assert.equal(notices.at(-1)?.state, 'restored'); observer.dispose();
});
test('startup completed loss uses existing deviceLosses history and replays latest verified status to a later host', async () => {
  const r = rig(); r.observer.dispose(); r.source.stats.deviceLosses = 1;
  const observer = createViewportRecovery(); observer.attach(r.source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
  const notices: ViewportRecoveryNotice[] = []; observer.setHost(notice => notices.push(notice));
  assert.equal(notices.at(-1)?.state, 'restoring');
  r.frame.resolve(); await flush(); r.first.done.resolve(); await flush();
  assert.equal(notices.at(-1)?.state, 'restored');
  const replay: ViewportRecoveryNotice[] = []; observer.setHost(notice => replay.push(notice));
  assert.equal(replay[0], notices.at(-1)); observer.dispose();
});
test('startup terminal state replays its buffered reason but never attempts to restore a frame', () => {
  const r = rig(); r.observer.dispose(); r.source.ready = false;
  const observer = createViewportRecovery(); observer.report('Startup replacement device refused');
  observer.attach(r.source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
  const notices: ViewportRecoveryNotice[] = []; observer.setHost(notice => notices.push(notice));
  assert.equal(notices.at(-1)?.state, 'failed'); assert.equal(notices.at(-1)?.detail, 'Startup replacement device refused');
  assert.equal(r.first.waits, 0); observer.dispose();
});
test('abandoned GPU initialization cannot replay an old failure after disposal and CPU fallback', async () => {
  const r = rig(); r.observer.dispose(); const observer = createViewportRecovery();
  observer.report('Abandoned GPU attempt'); observer.dispose();
  observer.attach(r.source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
  const notices: ViewportRecoveryNotice[] = []; observer.setHost(notice => notices.push(notice));
  r.first.loss.resolve(); r.frame.resolve(); r.first.done.resolve(); await flush(); assert.deepEqual(notices, []);
});
test('source replacement ignores old typed callbacks and queued completion without erasing the new host state', async () => {
  const r = rig(), next = await recreate(r); const oldRecover = r.source.onRecover!, oldFailure = r.source.onRecoverError!;
  const replacement = rig(); replacement.observer.dispose();
  r.observer.attach(replacement.source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
  const count = r.notices.length;
  oldFailure(new Error('Old renderer failed')); oldRecover(); r.frame.resolve(); next.done.resolve(); await flush();
  assert.equal(r.notices.length, count);
  replacement.source.onRecoverError!(new Error('Current renderer failed'));
  assert.equal(r.notices.at(-1)?.detail, 'Current renderer failed'); r.observer.dispose();
});
test('a rejection from an old replacement queue cannot overwrite a newer recovery cycle', async () => {
  const r = rig(), next = await recreate(r); r.frame.resolve(); await flush();
  r.source.ready = false; next.loss.resolve(); await flush();
  const count = r.notices.length; next.done.reject(new Error('Old queue rejected')); await flush();
  assert.equal(r.notices.length, count); assert.equal(r.notices.at(-1)?.state, 'restoring'); r.observer.dispose();
});
test('a replaced host receives replay while the previous host receives no new recovery state', async () => {
  const r = rig(), next = await recreate(r), previous = r.notices.length;
  const current: ViewportRecoveryNotice[] = []; r.observer.setHost(notice => current.push(notice));
  assert.equal(current[0].state, 'restoring');
  r.frame.resolve(); await flush(); next.done.resolve(); await flush();
  assert.equal(r.notices.length, previous); assert.equal(current.at(-1)?.state, 'restored'); r.observer.dispose();
});
const restoring = (): ViewportRecoveryNotice => ({ state: 'restoring', title: 'Restoring viewport', hint: '', detail: '' });
const restored = (): ViewportRecoveryNotice => ({ state: 'restored', title: 'Viewport restored', hint: '', detail: '' });

test('recovery notice can occupy an empty slot and replace only its own admitted message', () => {
  const first = restoring(); assert.equal(viewportRecoveryToast(null, first), first);
  const next = restored(); assert.equal(viewportRecoveryToast(first, next), next);
});
for (const state of ['existing error', 'new error', 'Undo action'] as const) {
  test(`${state} notice keeps its exact identity and action while recovery finishes`, () => {
    const first = restoring(); viewportRecoveryToast(null, first);
    const run = () => {};
    const current = { title: state, hint: 'Keep this message', detail: '', ...(state === 'Undo action' ? { action: { label: 'Undo', run } } : {}) };
    const next = restored(); assert.equal(viewportRecoveryToast(current, next), current);
    if ('action' in current) assert.equal(current.action?.run, run);
    assert.equal(viewportRecoveryToast(current, next), current, 'React updater replay preserves unrelated ownership');
  });
}
test('recovery updater replay is idempotent for its own previous notice and a dismissed slot', () => {
  const first = restoring(), next = restored(); viewportRecoveryToast(null, first);
  assert.equal(viewportRecoveryToast(first, next), next); assert.equal(viewportRecoveryToast(first, next), next);
  assert.equal(viewportRecoveryToast(null, next), next); assert.equal(viewportRecoveryToast(null, next), next);
});

for (const state of ['disposed renderer', 'new source generation', 'new recovery cycle'] as const) {
  test(`queued React recovery updater cannot apply after ${state}`, async () => {
    const r = rig(); await recreate(r);
    const queued = r.notices.at(-1)!;
    const apply = (current: Parameters<typeof viewportRecoveryToast>[0]) => viewportRecoveryToast(current, queued);
    if (state === 'disposed renderer') r.observer.dispose();
    else if (state === 'new source generation') {
      const replacement = rig(); replacement.observer.dispose();
      r.observer.attach(replacement.source as unknown as NonNullable<Parameters<typeof createViewportRecovery>[0]>);
    } else r.source.onRecoverError!(new Error('A newer recovery failure'));
    assert.equal(apply(null), null, 'a queued update must recheck ownership when React applies it');
    const newer = { title: 'New Undo notice', hint: '', detail: '', action: { label: 'Undo', run() {} } };
    assert.equal(apply(newer), newer); r.observer.dispose();
  });
}

test('queued host notice also rechecks the viewport attachment token', () => {
  let active = true;
  const queued: ViewportRecoveryNotice[] = [];
  const receive = viewportRecoveryHost(() => active, notice => queued.push(notice));
  receive(restoring()); assert.equal(queued.length, 1);
  active = false; assert.equal(viewportRecoveryToast(null, queued[0]), null);
  receive(restored()); assert.equal(queued.length, 1, 'a detached host cannot queue another update');
});

test('real Viewer computeDevice null during recovery still admits the remembered current device loss', async () => {
  const r = rig(); let active = r.first;
  Object.defineProperty(r.source, 'computeDevice', { configurable: true, get() { return r.source.ready ? active : null; }, set(value) { active = value; } });
  r.source.ready = false; r.first.loss.resolve(); await flush();
  assert.equal(r.source.computeDevice, null); assert.equal(r.notices.at(-1)?.state, 'restoring');
  const next = device(); r.source.computeDevice = next; r.source.ready = true; r.source.onRecover!();
  r.frame.resolve(); await flush(); next.done.resolve(); await flush();
  assert.equal(r.notices.at(-1)?.state, 'restored'); r.observer.dispose();
});

// ---- #2382: Unified material schema (Preview / CPU / WebGPU), failing bodyId reporting, and WebGL2 clip + recovery ----

function sampleTriangleBody(key = 'b_glass'): BodyResult {
  return {
    key,
    family: 'planar',
    volume: 1000,
    mass: null,
    mesh: {
      positions: new Float32Array([0, 0, 0, 20, 0, 0, 0, 20, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      faceOfVertex: new Float32Array([0, 0, 0]),
      indices: new Uint32Array([0, 1, 2]),
      faces: [{ index: 0, id: 'f0', name: 'top', kind: 'plane', normal: [0, 0, 1], centroid: [6, 6, 0], area: 200 }],
      edgeLines: new Float32Array([0, 0, 0, 20, 0, 0, 20, 0, 0, 0, 20, 0, 0, 20, 0, 0, 0, 0]),
      edgeOfSegment: new Float32Array([0, 0, 1, 1, 2, 2]),
      edges: [
        { index: 0, faces: [0, 0], boundary: true, names: ['e0'] },
        { index: 1, faces: [0, 0], boundary: true, names: ['e1'] },
        { index: 2, faces: [0, 0], boundary: true, names: ['e2'] },
      ],
      bounds: { min: [0, 0, 0], max: [20, 20, 0] },
    },
  } as unknown as BodyResult;
}

function emptyViewState(): ViewState {
  return {
    hoverFace: null,
    hoverEdge: null,
    selectedFaces: [],
    selectedEdges: [],
    selectedBodies: [],
    offsets: new Map(),
    ghostBodies: new Set(),
  };
}

test('#2382 unified material schema reconciles opacity <-> transmission for dielectrics, clamps scalars, and is idempotent', () => {
  // 1. Transmission -> opacity for dielectric when opacity omitted or >= 0.99
  const glassFromTrans = normalizeUnifiedMaterial({
    color: '#dbeafe',
    metallic: 0.05,
    roughness: 0.05,
    transmission: 0.9,
  });
  const expectedOpacity = Math.max(0.18, Math.min(0.88, 1 - 0.9 * 0.72));
  assert.ok(Math.abs(glassFromTrans.opacity - expectedOpacity) < 1e-9);
  assert.equal(glassFromTrans.transmission, 0.9);
  assert.equal(glassFromTrans.ior, 1.5);

  const glassWithOpaqueDefault = normalizeUnifiedMaterial({
    color: '#dbeafe',
    metallic: 0,
    roughness: 0.08,
    opacity: 1,
    transmission: 0.8,
  });
  assert.ok(Math.abs(glassWithOpaqueDefault.opacity - (1 - 0.8 * 0.72)) < 1e-9);
  assert.equal(glassWithOpaqueDefault.transmission, 0.8);

  // 2. Opacity -> transmission for dielectric when transmission omitted or 0
  const translucentPreview = normalizeUnifiedMaterial({
    color: '#93c5fd',
    metallic: 0.1,
    roughness: 0.2,
    opacity: 0.4,
  });
  assert.equal(translucentPreview.opacity, 0.4);
  assert.ok(Math.abs(translucentPreview.transmission - 0.51) < 1e-9);

  const translucentExplicitZero = normalizeUnifiedMaterial({
    color: '#93c5fd',
    metallic: 0.1,
    roughness: 0.2,
    opacity: 0.5,
    transmission: 0,
  });
  assert.equal(translucentExplicitZero.opacity, 0.5);
  assert.ok(Math.abs(translucentExplicitZero.transmission - 0.425) < 1e-9);

  // 3. Metals (metallic >= 0.25) do NOT cross-derive opacity <-> transmission
  const fadedMetal = normalizeUnifiedMaterial({
    color: '#94a3b8',
    metallic: 0.85,
    roughness: 0.25,
    opacity: 0.5,
  });
  assert.equal(fadedMetal.opacity, 0.5);
  assert.equal(fadedMetal.transmission, 0);

  // 4. Clamping and non-finite sanitization
  const sanitized = normalizeUnifiedMaterial({
    color: 'invalid-color',
    metallic: Number.NaN,
    roughness: 0.001,
    opacity: 0.001,
    transmission: 2.5,
    ior: 9.9,
    clearcoat: -0.5,
    film: Number.POSITIVE_INFINITY,
  });
  assert.equal(sanitized.color, '#ffffff');
  assert.equal(sanitized.metallic, 0);
  assert.equal(sanitized.roughness, 0.02);
  assert.equal(sanitized.opacity, 0.05);
  assert.equal(sanitized.transmission, 1);
  assert.equal(sanitized.ior, 2.5);
  assert.equal(sanitized.clearcoat, 0);
  assert.equal(sanitized.film, 0);

  // 5. Idempotency
  assert.deepEqual(normalizeUnifiedMaterial(glassFromTrans), glassFromTrans);
  assert.deepEqual(normalizeUnifiedMaterial(translucentPreview), translucentPreview);
  assert.deepEqual(normalizeUnifiedMaterial(sanitized), sanitized);
});

test('#2382 Preview (buildLookPresets), CPU (CpuRenderer.bodyAlpha), and WebGPU (finishOf + GpuRenderer) share unified opacity/transmission parity', () => {
  // Preview spec with opacity-only translucent dielectric derives transmission
  const { nextRender: previewRender } = applyBarocadRenderSpec(defaultRender(), {
    bodyAppearances: {
      acrylic: { color: '#93c5fd', metallic: 0.02, roughness: 0.12, opacity: 0.4 },
      glass: { color: '#dbeafe', metallic: 0.02, roughness: 0.05, transmission: 0.9, ior: 1.52 },
    },
  });
  assert.equal(previewRender.appearances.acrylic?.opacity, 0.4);
  assert.equal(previewRender.appearances.acrylic?.transmission, 0.51);
  assert.equal(previewRender.appearances.glass?.opacity, 0.35);
  assert.equal(previewRender.appearances.glass?.transmission, 0.9);

  // WebGPU finishOf derives consistent physical transmission for opacity-only dielectric
  const acrylicLook: Appearance = { color: '#93c5fd', metallic: 0.02, roughness: 0.12, opacity: 0.4 };
  const gpuFinish = finishOf(acrylicLook, new Float32Array([0, 0, 0, 10, 10, 10]));
  assert.ok(Math.abs((gpuFinish.transmission ?? 0) - 0.51) < 1e-9);
  assert.equal(gpuFinish.ior, 1.5);

  // CPU renderer bodyAlpha derives translucent alpha from transmission-only dielectric (matching WebGPU & Preview)
  const stubCanvas = {
    clientWidth: 200,
    clientHeight: 200,
    width: 200,
    height: 200,
    getContext: () => ({}),
  } as unknown as HTMLCanvasElement;
  const cpu = new CpuRenderer(stubCanvas);
  const glassBody = sampleTriangleBody('glass');
  const transOnlyLook: Appearance = { color: '#dbeafe', metallic: 0.02, roughness: 0.05, opacity: 1, transmission: 0.9, ior: 1.52 };
  const renderSettings: RenderSettings = {
    ...defaultRender(),
    appearances: { glass: transOnlyLook, acrylic: acrylicLook },
  };
  cpu.setRender(renderSettings);
  const cpuBodyAlpha = (cpu as unknown as {
    bodyAlpha: (d: { body: BodyResult; index: number; selected: boolean }, v: ViewState) => number;
  }).bodyAlpha({ body: glassBody, index: 0, selected: false }, emptyViewState());
  const unifiedGlass = normalizeUnifiedMaterial(transOnlyLook);
  assert.ok(Math.abs(cpuBodyAlpha - unifiedGlass.opacity) < 1e-9, `CPU alpha ${cpuBodyAlpha} must match unified ${unifiedGlass.opacity}`);
  cpu.dispose();
});

test('#2382 validateSceneBodyMaterial and GpuRenderer.createPathTrace report exact failing bodyId and reason', async () => {
  const goodMesh = sampleTriangleBody('b_ok').mesh;

  // Valid body passes
  const okRes = validateSceneBodyMaterial('b_ok', { color: '#cfe8ff', metallic: 0, roughness: 0.08, opacity: 0.4 }, goodMesh);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.ok(Math.abs(okRes.material.transmission - 0.51) < 1e-9);
  }

  // Non-finite scalar
  const badScalar = validateSceneBodyMaterial('b_nan_opacity', { color: '#ffffff', metallic: 0, roughness: 0.5, opacity: Number.NaN }, goodMesh);
  assert.equal(badScalar.ok, false);
  if (!badScalar.ok) {
    assert.equal(badScalar.bodyId, 'b_nan_opacity');
    assert.equal(badScalar.code, 'INVALID_MATERIAL_SCALAR');
    assert.match(badScalar.reason, /opacity/);
  }

  // Invalid hex color
  const badColor = validateSceneBodyMaterial('b_bad_hex', { color: 'magenta' as `#${string}`, metallic: 0, roughness: 0.5, opacity: 1 }, goodMesh);
  assert.equal(badColor.ok, false);
  if (!badColor.ok) {
    assert.equal(badColor.bodyId, 'b_bad_hex');
    assert.equal(badColor.code, 'INVALID_MATERIAL_COLOR');
  }

  // Empty mesh
  const emptyMesh = validateSceneBodyMaterial('b_empty', null, { positions: new Float32Array(0), indices: new Uint32Array(0) });
  assert.equal(emptyMesh.ok, false);
  if (!emptyMesh.ok) {
    assert.equal(emptyMesh.bodyId, 'b_empty');
    assert.equal(emptyMesh.code, 'EMPTY_MESH');
  }

  // Non-finite positions
  const nanPos = validateSceneBodyMaterial('b_nan_pos', null, {
    positions: new Float32Array([0, Number.POSITIVE_INFINITY, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
  });
  assert.equal(nanPos.ok, false);
  if (!nanPos.ok) {
    assert.equal(nanPos.bodyId, 'b_nan_pos');
    assert.equal(nanPos.code, 'NON_FINITE_POSITIONS');
  }

  // Out-of-range indices
  const badIdx = validateSceneBodyMaterial('b_bad_idx', null, {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 9]),
  });
  assert.equal(badIdx.ok, false);
  if (!badIdx.ok) {
    assert.equal(badIdx.bodyId, 'b_bad_idx');
    assert.equal(badIdx.code, 'OUT_OF_RANGE_INDICES');
  }

  // GpuRenderer.createPathTrace pre-validates and wraps runtime failures with failing bodyId
  let viewerCreateCalls = 0;
  const fakeViewer = {
    camera: {},
    grid: { visible: true },
    meshList: [],
    requestRender() {},
    createPathTrace: async () => {
      viewerCreateCalls++;
      throw new Error('BVH build rejected body b_runtime_fail');
    },
    dispose() {},
  };
  const fakeGpu = Object.create(GpuRenderer.prototype) as GpuRenderer & {
    canvas: HTMLCanvasElement;
    viewer: typeof fakeViewer;
    bodies: { result: BodyResult }[];
    instances: [];
    settings: RenderSettings | null;
    view: ViewState | null;
    meshAssembly: { bounds: null; update(): void };
    desiredGridVisible: boolean;
    tiltedUpActive: boolean;
    tiltedGroundGrid: null;
  };
  fakeGpu.canvas = { clientWidth: 640, clientHeight: 480 } as HTMLCanvasElement;
  fakeGpu.viewer = fakeViewer;
  fakeGpu.instances = [];
  fakeGpu.view = emptyViewState();
  fakeGpu.desiredGridVisible = true;
  fakeGpu.tiltedUpActive = false;
  fakeGpu.tiltedGroundGrid = null;

  // Case A: pre-validation catches invalid material scalar before calling viewer.createPathTrace
  fakeGpu.bodies = [{ result: sampleTriangleBody('b_bad_glass') }];
  fakeGpu.settings = {
    ...defaultRender(),
    appearances: {
      b_bad_glass: { color: '#cfe8ff', metallic: 0, roughness: 0.1, opacity: Number.NaN },
    },
  };
  const cam = new OrbitCamera();
  await assert.rejects(
    () => fakeGpu.createPathTrace(cam),
    (err: unknown) => {
      assert.ok(err instanceof SceneBodyMaterialError);
      assert.equal(err.bodyId, 'b_bad_glass');
      assert.equal(err.code, 'INVALID_MATERIAL_SCALAR');
      const extracted = extractBodyErrorInfo(err);
      assert.equal(extracted.bodyId, 'b_bad_glass');
      assert.equal(extracted.code, 'INVALID_MATERIAL_SCALAR');
      return true;
    },
  );
  assert.equal(viewerCreateCalls, 0, 'pre-validation must fail fast before invoking viewer.createPathTrace');

  // Case B: valid scene passes pre-validation, underlying createPathTrace error wraps exact failing bodyId
  fakeGpu.bodies = [{ result: sampleTriangleBody('b_runtime_fail') }];
  fakeGpu.settings = defaultRender();
  await assert.rejects(
    () => fakeGpu.createPathTrace(cam),
    (err: unknown) => {
      assert.ok(err instanceof SceneBodyMaterialError);
      assert.equal(err.bodyId, 'b_runtime_fail');
      assert.equal(err.code, 'PATH_TRACE_FAILED');
      assert.match(err.reason, /BVH build rejected/);
      return true;
    },
  );
  assert.equal(viewerCreateCalls, 1);

  // extractBodyErrorInfo parses formatted string fallback too
  const fromStr = extractBodyErrorInfo(new Error('[OUT_OF_RANGE_INDICES] bodyId=inst:p1:b3: index 99 out of bounds'));
  assert.equal(fromStr.bodyId, 'inst:p1:b3');
  assert.equal(fromStr.code, 'OUT_OF_RANGE_INDICES');
  assert.equal(fromStr.reason, 'index 99 out of bounds');
});

function createMockWebGL2Harness() {
  const shaderSources: string[] = [];
  const uniformUploads: { program: number; name: string; value: unknown }[] = [];
  const listeners = new Map<string, Set<(event: Event) => void>>();
  let nextId = 1;
  let activeProgram = 0;
  let lost = false;

  const gl = {
    MAX_SAMPLES: 0x8d57,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    STATIC_DRAW: 0x88e4,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    UNSIGNED_INT: 0x1405,
    UNSIGNED_BYTE: 0x1401,
    TRIANGLES: 0x0004,
    TRIANGLE_STRIP: 0x0005,
    LINES: 0x0001,
    POINTS: 0x0000,
    FRAMEBUFFER: 0x8d40,
    READ_FRAMEBUFFER: 0x8ca8,
    DRAW_FRAMEBUFFER: 0x8ca9,
    RENDERBUFFER: 0x8d41,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE2: 0x84c2,
    RGBA: 0x1908,
    RGBA8: 0x8058,
    DEPTH_COMPONENT: 0x1902,
    DEPTH_COMPONENT24: 0x81a6,
    COLOR_ATTACHMENT0: 0x8ce0,
    COLOR_ATTACHMENT1: 0x8ce1,
    DEPTH_ATTACHMENT: 0x8d00,
    COLOR: 0x1800,
    DEPTH: 0x1801,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    NEAREST: 0x2600,
    CLAMP_TO_EDGE: 0x812f,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    DEPTH_TEST: 0x0b71,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    POLYGON_OFFSET_FILL: 0x8037,
    LESS: 0x0201,
    GREATER: 0x0204,
    isContextLost: () => lost,
    getParameter: () => 4,
    createProgram: () => nextId++,
    createShader: () => nextId++,
    shaderSource: (_s: unknown, src: string) => { shaderSources.push(src); },
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    getUniformLocation: (p: number, name: string) => ({ program: p, name }),
    useProgram(p: number) { activeProgram = p; },
    createBuffer: () => nextId++,
    bindBuffer() {},
    bufferData() {},
    bufferSubData() {},
    deleteBuffer() {},
    createVertexArray: () => nextId++,
    bindVertexArray() {},
    deleteVertexArray() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    vertexAttribDivisor() {},
    createFramebuffer: () => nextId++,
    bindFramebuffer() {},
    deleteFramebuffer() {},
    createRenderbuffer: () => nextId++,
    bindRenderbuffer() {},
    renderbufferStorage() {},
    renderbufferStorageMultisample() {},
    deleteRenderbuffer() {},
    framebufferRenderbuffer() {},
    createTexture: () => nextId++,
    bindTexture() {},
    texImage2D() {},
    texStorage2D() {},
    texParameteri() {},
    deleteTexture() {},
    framebufferTexture2D() {},
    drawBuffers() {},
    viewport() {},
    clearColor() {},
    clear() {},
    clearBufferfv() {},
    disable() {},
    enable() {},
    blendFunc() {},
    depthMask() {},
    depthFunc() {},
    colorMask() {},
    polygonOffset() {},
    activeTexture() {},
    blitFramebuffer() {},
    drawArrays() {},
    drawElements() {},
    drawArraysInstanced() {},
    readBuffer() {},
    readPixels(_x: number, _y: number, _w: number, _h: number, _f: number, _t: number, out: Uint8Array) { out.fill(0); },
    uniform1i(loc: { program: number; name: string } | null, v: number) {
      if (loc) uniformUploads.push({ program: activeProgram || loc.program, name: loc.name, value: v });
    },
    uniform1f(loc: { program: number; name: string } | null, v: number) {
      if (loc) uniformUploads.push({ program: activeProgram || loc.program, name: loc.name, value: v });
    },
    uniform1ui() {},
    uniform2f() {},
    uniform2fv() {},
    uniform3fv() {},
    uniform4f() {},
    uniform4fv(loc: { program: number; name: string } | null, v: Float32Array) {
      if (loc) uniformUploads.push({ program: activeProgram || loc.program, name: loc.name, value: Array.from(v) });
    },
    uniformMatrix3fv() {},
    uniformMatrix4fv() {},
  };

  const canvas = {
    clientWidth: 400,
    clientHeight: 300,
    width: 400,
    height: 300,
    getContext: (kind: string) => (kind === 'webgl2' ? gl : null),
    addEventListener(type: string, fn: (event: Event) => void) {
      let bucket = listeners.get(type);
      if (!bucket) { bucket = new Set(); listeners.set(type, bucket); }
      bucket.add(fn);
    },
    removeEventListener(type: string, fn: (event: Event) => void) {
      listeners.get(type)?.delete(fn);
    },
  } as unknown as HTMLCanvasElement;

  const dispatch = (type: string) => {
    let prevented = false;
    const evt = { preventDefault() { prevented = true; } } as unknown as Event;
    for (const fn of listeners.get(type) ?? []) fn(evt);
    return prevented;
  };

  return {
    canvas,
    shaderSources,
    uniformUploads,
    setLost(v: boolean) { lost = v; },
    dispatch,
  };
}

test('#2382 WebGL2 Renderer section clipping fallback enforces up to 4 planes in MESH/PICK/LINE shaders and retains clip across context loss/restoration', () => {
  const h = createMockWebGL2Harness();
  const renderer = new Renderer(h.canvas);
  const notices: ViewportRecoveryNotice[] = [];
  renderer.setRecoveryHost(n => notices.push(n));

  // Verify MESH_VS, MESH_FS, PICK_FS, LINE_VS, LINE_FS include section clipping plumbing
  const allShaders = h.shaderSources.join('\n');
  assert.match(allShaders, /out vec3 vWorldPos;/);
  assert.match(allShaders, /uniform int uClipCount;/);
  assert.match(allShaders, /uniform vec4 uClipPlanes\[4\];/);
  assert.match(allShaders, /uniform float uClipCutout;/);
  const clipDiscardMatches = h.shaderSources.filter(src => src.includes('isClipped(vWorldPos)') && src.includes('discard'));
  assert.equal(clipDiscardMatches.length, 3, 'MESH_FS, PICK_FS, and LINE_FS must all discard clipped fragments');

  const body = sampleTriangleBody('b_clipped');
  const cam = new OrbitCamera();
  cam.fit([0, 0, 0], [20, 20, 20]);
  const v = emptyViewState();
  renderer.setBodies([body]);
  renderer.setState(v);

  // Invalid clip (NaN offset) is ignored
  renderer.setClip({ planes: [{ normal: [1, 0, 0], offset: Number.NaN }], bodies: true });
  h.uniformUploads.length = 0;
  renderer.render(cam, v);
  const invalidClipCount = h.uniformUploads.filter(u => u.name === 'uClipCount').map(u => u.value);
  assert.ok(invalidClipCount.every(c => c === 0), 'invalid section clip must not activate clip uniforms');

  // Valid multi-plane cutout clip (5 planes clamped to 4, non-unit normal normalized)
  const clip: SectionClip = {
    bodies: true,
    cutout: true,
    planes: [
      { normal: [2, 0, 0], offset: 10 }, // normalized: [1, 0, 0], offset 5
      { normal: [0, 1, 0], offset: 8 },
      { normal: [0, 0, 1], offset: 2 },
      { normal: [-1, 0, 0], offset: -18 },
      { normal: [0, -1, 0], offset: -18 }, // 5th plane truncated to 4-plane WebGL2 cap
    ],
  };
  renderer.setClip(clip);
  h.uniformUploads.length = 0;
  renderer.render(cam, v);

  const clipCountUpload = h.uniformUploads.find(u => u.name === 'uClipCount' && u.value === 4);
  const clipCutoutUpload = h.uniformUploads.find(u => u.name === 'uClipCutout' && u.value === 1);
  const clipPlanesUpload = h.uniformUploads.find(u => u.name === 'uClipPlanes');
  assert.ok(clipCountUpload, 'WebGL2 render must upload uClipCount = 4');
  assert.ok(clipCutoutUpload, 'WebGL2 render must upload uClipCutout = 1 for cutout mode');
  assert.ok(clipPlanesUpload && Array.isArray(clipPlanesUpload.value));
  const planesArr = clipPlanesUpload.value as number[];
  assert.equal(planesArr[0], 1);
  assert.equal(planesArr[3], 5, 'non-unit plane normal/offset must be normalized');
  assert.equal(planesArr[5], 1);
  assert.equal(planesArr[7], 8);

  // Pick pass also enforces clip uniforms so clipped geometry cannot be falsely picked
  h.uniformUploads.length = 0;
  renderer.pickFace(200, 150, cam, v);
  assert.ok(h.uniformUploads.some(u => u.name === 'uClipCount' && u.value === 4), 'PICK_FS pass must upload uClipCount');
  assert.ok(h.uniformUploads.some(u => u.name === 'uClipPlanes'), 'PICK_FS pass must upload uClipPlanes');
  assert.ok(h.uniformUploads.some(u => u.name === 'uClipCutout' && u.value === 1), 'PICK_FS pass must upload uClipCutout');

  // Simulate WebGL2 context loss & restoration: retainedClip must survive and re-apply on restored frame
  h.setLost(true);
  const prevented = h.dispatch('webglcontextlost');
  assert.equal(prevented, true, 'webglcontextlost must call preventDefault()');
  assert.equal(notices.at(-1)?.state, 'restoring');

  h.uniformUploads.length = 0;
  h.setLost(false);
  h.dispatch('webglcontextrestored');
  assert.equal(notices.at(-1)?.state, 'restored');
  assert.ok(
    h.uniformUploads.some(u => u.name === 'uClipCount' && u.value === 4),
    'restored WebGL2 frame must re-upload retained uClipCount',
  );
  assert.ok(
    h.uniformUploads.some(u => u.name === 'uClipCutout' && u.value === 1),
    'restored WebGL2 frame must re-upload retained uClipCutout',
  );

  // Clearing clip resets uClipCount back to 0
  renderer.setClip(null);
  h.uniformUploads.length = 0;
  renderer.render(cam, v);
  assert.ok(h.uniformUploads.filter(u => u.name === 'uClipCount').every(u => u.value === 0));
  renderer.dispose();
});
