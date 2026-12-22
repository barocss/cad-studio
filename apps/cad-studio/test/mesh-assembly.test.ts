import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode, type PartInstance } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { AssemblySceneRenderer } from '@barocss/gpu/viewer';
import {
  GPU_MEMORY_BUDGET_MB,
  MeshAssemblyScene,
  buildLargeMeshAssemblyDoc,
  meshAssemblyBatches,
  meshAssemblyPlan,
  planMeshAssemblyGpuDriven,
  type MeshAssemblyBody,
} from '../src/viewport/meshAssembly';

const part = withNode(emptyDoc(), { kind: 'mesh', name: 'Tetrahedron', unit: 'mm', representation: 'facets',
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3] });
const rack: PartInstance = { id: 'rack', name: 'Rack', position: [5, 10, 0], rotation: [0, 0, 90],
  doc: { ...emptyDoc(), instances: Array.from({ length: 300 }, (_, i) => ({
    id: 'p' + i, name: 'Repeated mesh', doc: part, position: [i + 1, 0, 0], rotation: [0, 0, 0],
  })) } };

test('oversized native rack draws a definition under each original occurrence path and composed pose', () => {
  const doc = { ...emptyDoc(), instances: [rack] };
  const result = evaluateDoc(part, 1);
  assert.ok(result.ok);
  const leaf = rack.doc.instances![0], key = result.bodies[0].key;
  const edited = { ...rack, doc: { ...rack.doc, instances: [{ ...leaf, looks: { [key]: { color: '#ff0000' } } }, ...rack.doc.instances!.slice(1)] } };
  const plan = meshAssemblyPlan({ ...doc, instances: [edited] });
  assert.ok(plan);
  assert.equal(plan.parts.size, 1);
  const batches = meshAssemblyBatches(result.bodies, plan.parts.get(part)!);
  assert.equal(batches.length, 1);
  const [batch] = batches;
  assert.ok(batch.transforms instanceof Float32Array, 'expected packed Float32Array transforms');
  assert.ok(batch.colors instanceof Float32Array, 'expected packed Float32Array colors');
  assert.equal(batch.paths.length, 300);
  assert.deepEqual(batch.paths.slice(0, 2), ['rack/p0', 'rack/p1']);
  assert.deepEqual(Array.from(batch.transforms.slice(12, 15)), [5, 11, 0]);
  assert.deepEqual(Array.from(batch.transforms.slice(28, 31)), [5, 12, 0]);
  assert.deepEqual(Array.from(batch.colors.slice(0, 3)), [1, 0, 0]);
  assert.notDeepEqual(Array.from(batch.colors.slice(3, 6)), [1, 0, 0]);
  assert.equal(meshAssemblyPlan({ ...doc, instances: [{ ...rack, doc: { ...rack.doc, instances: [leaf] } }] }), null);
  assert.equal(meshAssemblyPlan({ ...doc, instances: [{ ...rack, rigidity: 'flexible' }] }), null);
});

test('meshAssemblyBatches groups multi-body styles & opacities identically without JSON.stringify and feeds GPU-driven planner', () => {
  const makeBody = (key: string, xOffset: number): MeshAssemblyBody => ({
    key,
    mesh: {
      positions: new Float32Array([xOffset, 0, 0, xOffset + 1, 0, 0, xOffset, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
    },
  });
  const bodies = [makeBody('b0', 0), makeBody('b1', 10), makeBody('b2', 20)];
  const count = 300;
  const instances: PartInstance[] = Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `P${i}`,
    doc: part,
    position: [i * 2, 0, 0],
    rotation: [0, 0, 0],
    looks: i === 0
      ? { b0: { color: '#ff0000', opacity: 0.5 }, b1: { color: '#00ff00', opacity: 1 }, b2: { color: '#ff0000', opacity: 0.5 } }
      : i === 1
        ? { b0: { color: '#0000ff', opacity: 1 }, b1: { color: '#0000ff', opacity: 1 }, b2: { color: '#0000ff', opacity: 1 } }
        : undefined,
  }));
  const multiRack: PartInstance = {
    id: 'multi',
    name: 'Multi',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    doc: { ...emptyDoc(), instances },
  };
  const plan = meshAssemblyPlan({ ...emptyDoc(), instances: [multiRack] });
  assert.ok(plan);
  const placements = plan.parts.get(part)!;

  let stringifyCalls = 0;
  let parseCalls = 0;
  const origStringify = JSON.stringify;
  const origParse = JSON.parse;
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    stringifyCalls++;
    return origStringify(...args);
  }) as typeof JSON.stringify;
  JSON.parse = ((...args: Parameters<typeof JSON.parse>) => {
    parseCalls++;
    return origParse(...args);
  }) as typeof JSON.parse;

  try {
    const batches = meshAssemblyBatches(bodies, placements);
    // b0 & b2 share identical styles across all placements -> joined (6 vertices) and split into 2 opacity batches (0.5 and 1).
    // b1 differs at placement 0 -> separate group (3 vertices), 1 opacity batch (1).
    assert.equal(batches.length, 3);
    assert.equal(batches[0].opacity, 0.5);
    assert.equal(batches[0].paths.length, 1);
    assert.equal(batches[0].paths[0], 'multi/p0');
    assert.equal(batches[0].geometry.positions!.length, 18); // 2 bodies * 9 floats
    assert.deepEqual(Array.from(batches[0].colors), [1, 0, 0]);
    assert.equal(batches[0].transforms instanceof Float32Array, true);
    assert.equal(batches[0].colors instanceof Float32Array, true);

    assert.equal(batches[1].opacity, 1);
    assert.equal(batches[1].paths.length, count - 1);
    assert.equal(batches[1].paths[0], 'multi/p1');
    assert.equal(batches[1].geometry.positions!.length, 18);
    assert.deepEqual(Array.from(batches[1].colors.slice(0, 3)), [0, 0, 1]);

    assert.equal(batches[2].opacity, 1);
    assert.equal(batches[2].paths.length, count);
    assert.equal(batches[2].geometry.positions!.length, 9);
    assert.deepEqual(Array.from(batches[2].colors.slice(0, 3)), [0, 1, 0]);

    const renderer = new AssemblySceneRenderer({ enableHiZ: true });
    const { stats } = planMeshAssemblyGpuDriven(batches, { renderer });
    assert.equal(stats.active, true);
    assert.equal(stats.instanceCount, count * 2);
    assert.equal(stats.batchCount, 3);
    assert.equal(stats.packedMatrixBytes, count * 2 * 64);

    const batchPlan = renderer.getBatchPlan();
    assert.equal(batchPlan.batches.length, 3);
    assert.equal(batchPlan.batches[0].instanceIds[0], 'multi/p0');
    assert.equal(batchPlan.batches[1].instanceIds[0], 'multi/p1');
    assert.equal(batchPlan.batches[1].worldMatrices[12], 2);
  } finally {
    JSON.stringify = origStringify;
    JSON.parse = origParse;
  }
  assert.equal(stringifyCalls, 0, 'meshAssemblyBatches & planMeshAssemblyGpuDriven must not call JSON.stringify');
  assert.equal(parseCalls, 0, 'meshAssemblyBatches & planMeshAssemblyGpuDriven must not call JSON.parse');
});

test('meshAssemblyBatches & planMeshAssemblyGpuDriven scale cleanly to 50,000 parts with zero JSON serialization', () => {
  const N = 50_000;
  const doc = buildLargeMeshAssemblyDoc(N);
  const plan = meshAssemblyPlan(doc);
  assert.ok(plan);
  const [[partDoc, placements]] = [...plan.parts.entries()];
  assert.equal(placements.length, N);
  const evaluated = evaluateDoc(partDoc, 1);
  assert.ok(evaluated.ok);

  let stringifyCalls = 0;
  const origStringify = JSON.stringify;
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    stringifyCalls++;
    return origStringify(...args);
  }) as typeof JSON.stringify;

  const t0 = performance.now();
  try {
    const batches = meshAssemblyBatches(evaluated.bodies, placements);
    const { stats } = planMeshAssemblyGpuDriven(batches);
    const elapsedMs = performance.now() - t0;

    assert.equal(batches.length, 1);
    assert.equal(batches[0].transforms instanceof Float32Array, true);
    assert.equal(batches[0].colors instanceof Float32Array, true);
    assert.equal(stats.active, true);
    assert.equal(stats.instanceCount, N);
    assert.equal(stats.indirectDrawCalls, 1);
    assert.equal(stats.packedMatrixBytes, N * 64);
    assert.ok(elapsedMs < 2000, `expected 50k assembly batching+planning < 2000 ms, took ${elapsedMs.toFixed(1)} ms`);
  } finally {
    JSON.stringify = origStringify;
  }
  assert.equal(stringifyCalls, 0);
});

test('multi-body parts partition by occurrence style and opacity without JSON.stringify drift', () => {
  let twoBodyPart = withNode(emptyDoc(), {
    kind: 'mesh',
    name: 'BodyA',
    unit: 'mm',
    representation: 'facets',
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
    indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3],
  });
  twoBodyPart = withNode(twoBodyPart, {
    kind: 'mesh',
    name: 'BodyB',
    unit: 'mm',
    representation: 'facets',
    positions: [2, 0, 0, 3, 0, 0, 2, 1, 0, 2, 0, 1],
    indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3],
  });
  const threeBodyPart = withNode(twoBodyPart, {
    kind: 'mesh',
    name: 'BodyC',
    unit: 'mm',
    representation: 'facets',
    positions: [4, 0, 0, 5, 0, 0, 4, 1, 0, 4, 0, 1],
    indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3],
  });
  const evalRes = evaluateDoc(threeBodyPart, 1);
  assert.ok(evalRes.ok);
  assert.equal(evalRes.bodies.length, 3);
  const [kA, kB, kC] = evalRes.bodies.map(b => b.key);

  // BodyA and BodyC share identical color & opacity on every occurrence; BodyB diverges on p2 and splits opacity on p1.
  const instances: PartInstance[] = Array.from({ length: 260 }, (_, i) => {
    if (i === 1) {
      return {
        id: `p${i}`,
        name: `M${i}`,
        doc: threeBodyPart,
        position: [i, 0, 0],
        rotation: [0, 90, 0],
        looks: {
          [kA]: { color: '#336699', opacity: 0.5 },
          [kB]: { color: '#336699', opacity: 0.5 },
          [kC]: { color: '#336699', opacity: 0.5 },
        },
      };
    }
    if (i === 2) {
      return {
        id: `p${i}`,
        name: `M${i}`,
        doc: threeBodyPart,
        position: [i, 0, 0],
        rotation: [0, 0, 0],
        looks: {
          [kA]: { color: '#112233', opacity: 1 },
          [kB]: { color: '#ff8800', opacity: 0.75 },
          [kC]: { color: '#112233', opacity: 1 },
        },
      };
    }
    return {
      id: `p${i}`,
      name: `M${i}`,
      doc: threeBodyPart,
      position: [i, 0, 0],
      rotation: [0, 0, 0],
    };
  });

  const multiRack: PartInstance = {
    id: 'multi_rack',
    name: 'MultiRack',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    doc: { ...emptyDoc(), instances },
  };
  const plan = meshAssemblyPlan({ ...emptyDoc(), instances: [multiRack] });
  assert.ok(plan);
  const placements = plan.parts.get(threeBodyPart)!;
  assert.equal(placements.length, 260);
  // Also verify Iterable<Placement> backward compatibility
  assert.equal([...placements].length, 260);

  const batches = meshAssemblyBatches(evalRes.bodies, placements);
  const expectedJoinedLen = evalRes.bodies[0].mesh.positions.length + evalRes.bodies[2].mesh.positions.length;
  const expectedSingleLen = evalRes.bodies[1].mesh.positions.length;
  assert.equal(batches.length, 5);
  assert.equal(batches[0].geometry.positions!.length, expectedJoinedLen);
  assert.equal(batches[0].opacity, 1);
  assert.equal(batches[0].paths.length, 259);
  assert.equal(batches[1].opacity, 0.5);
  assert.equal(batches[1].paths.length, 1);
  assert.equal(batches[1].paths[0], 'multi_rack/p1');

  assert.equal(batches[2].geometry.positions!.length, expectedSingleLen);
  assert.equal(batches[2].opacity, 1);
  assert.equal(batches[2].paths.length, 258);
  assert.equal(batches[3].opacity, 0.5);
  assert.equal(batches[3].paths[0], 'multi_rack/p1');
  assert.equal(batches[4].opacity, 0.75);
  assert.equal(batches[4].paths[0], 'multi_rack/p2');

  // Verify selection highlight clones Float32Array cleanly without mutating batch.colors
  let lastColors: ArrayLike<number> | undefined;
  const stubViewer = {
    add(_g: unknown, opts: { instances: { transforms: ArrayLike<number>; colors: ArrayLike<number> } }) {
      lastColors = opts.instances.colors;
      return {
        visible: true,
        instanceCount: opts.instances.transforms.length / 16,
        bounds: null,
        geometry: { dispose() {} },
        remove() {},
        setInstances(next: { colors?: ArrayLike<number> }) {
          lastColors = next.colors;
        },
      };
    },
  };
  const scene = new MeshAssemblyScene();
  scene.update(stubViewer as never, [batches[0]]);
  const origR = batches[0].colors[0];
  scene.setSelection(['multi_rack/p0']);
  assert.ok(lastColors instanceof Float32Array);
  assert.ok(Math.abs(lastColors[0] - 0.15) < 1e-6);
  assert.equal(batches[0].colors[0], origR, 'batch.colors must remain immutable on selection');
});

test('210,000-part GPU-driven assembly stays within 512 MiB memory budget', () => {
  const doc = buildLargeMeshAssemblyDoc(210_000);
  const plan = meshAssemblyPlan(doc);
  assert.ok(plan);
  const [[partDoc, placements]] = [...plan.parts.entries()];
  assert.equal(placements.length, 210_000);
  const evaluated = evaluateDoc(partDoc, 1);
  assert.ok(evaluated.ok);
  const batches = meshAssemblyBatches(evaluated.bodies, placements);
  assert.equal(batches.length, 1);
  const { stats } = planMeshAssemblyGpuDriven(batches);
  assert.equal(stats.active, true);
  assert.equal(stats.instanceCount, 210_000);
  assert.equal(stats.indirectDrawCalls, 1);
  const heapMiB = process.memoryUsage().heapUsed / (1024 * 1024);
  const gpuMiB = stats.gpuBufferBytes / (1024 * 1024);
  assert.ok(
    heapMiB + gpuMiB < GPU_MEMORY_BUDGET_MB,
    `expected 210k effective memory < ${GPU_MEMORY_BUDGET_MB} MiB, got ${(heapMiB + gpuMiB).toFixed(2)} MiB`,
  );
});

test('planMeshAssemblyGpuDriven dispatches zero-copy Float32Array batches to setPackedBatches when supported', () => {
  const doc = buildLargeMeshAssemblyDoc(1200);
  const plan = meshAssemblyPlan(doc)!;
  const [[partDoc, placements]] = [...plan.parts.entries()];
  const evaluated = evaluateDoc(partDoc, 1);
  assert.ok(evaluated.ok);
  const batches = meshAssemblyBatches(evaluated.bodies, placements);
  assert.equal(batches.length, 1);

  // 1) Deterministically verify setPackedBatches zero-copy contract even against older @barocss/gpu builds
  let capturedMatrices: Float32Array | null = null;
  let capturedLocalBounds: readonly number[] | null = null;
  let setPartsCalled = false;
  const spyRenderer = Object.assign(new AssemblySceneRenderer({ enableHiZ: true }), {
    setParts(): ReturnType<AssemblySceneRenderer['setParts']> {
      setPartsCalled = true;
      throw new Error('setParts must not be called when setPackedBatches is available');
    },
    setPackedBatches(inputs: readonly { worldMatrices: Float32Array; localBounds: readonly number[]; instanceCount: number }[]) {
      capturedMatrices = inputs[0].worldMatrices;
      capturedLocalBounds = inputs[0].localBounds;
      const count = inputs[0].instanceCount;
      return {
        batches: [{ batchIndex: 0, key: 'k', geometryId: 'g', materialId: 'm', template: { batchId: 'k', indexCount: 36, firstIndex: 0, baseVertex: 0, maxInstances: count }, instanceIds: batches[0].paths, worldMatrices: inputs[0].worldMatrices }],
        templates: [{ batchId: 'k', indexCount: 36, firstIndex: 0, baseVertex: 0, maxInstances: count }],
        instances: [],
        totalInputParts: count,
        visibleInputParts: count,
        hiddenInputParts: 0,
        naiveDrawCalls: count,
        batchedDrawCalls: 1,
        drawCallReductionPct: 99.92,
        packedMatrixBytes: count * 64,
      };
    },
  });

  const { stats } = planMeshAssemblyGpuDriven(batches, { renderer: spyRenderer as unknown as AssemblySceneRenderer });
  assert.equal(setPartsCalled, false);
  assert.equal(capturedMatrices, batches[0].transforms, 'worldMatrices must share batch.transforms without copying');
  assert.deepEqual(capturedLocalBounds, [0, 0, 0, 18, 14, 10]);
  assert.equal(stats.active, true);
  assert.equal(stats.instanceCount, 1200);
  assert.equal(stats.indirectDrawCalls, 1);

  // 2) When native AssemblySceneRenderer.prototype.setPackedBatches is present, verify native zero-copy sharing too
  const nativeRenderer = new AssemblySceneRenderer({ enableHiZ: true });
  if (typeof (nativeRenderer as { setPackedBatches?: unknown }).setPackedBatches === 'function') {
    const nativeRes = planMeshAssemblyGpuDriven(batches, { renderer: nativeRenderer });
    assert.equal(nativeRes.stats.instanceCount, 1200);
    assert.equal(nativeRenderer.getBatchPlan().batches[0].worldMatrices, batches[0].transforms);
  }
});
