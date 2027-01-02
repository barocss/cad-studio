import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import {
  SAMPLE_CSV_LOOKUP,
  bindCsvRowToParameters,
  buildParameterDependencyDag,
  inferParameterDimension,
  normalizeEquationForKernel,
  parseCsvLookupTable,
  typecheckDimensionalEquation,
} from '../src/app/unitDimensionalEquations.ts';
import {
  computeIncrementalTimelineGeneration,
  modelHash,
  shallowOverlayEqual,
} from '../src/app/modelHash.ts';
import {
  DEFAULT_CACHE_CHUNK_BYTES,
  OpfsBinaryGeometryCache,
  computeGeometryCacheKey,
} from '../src/files/opfsBinaryGeometryCache.ts';

test('unit-dimensional equation typechecker catches mm + deg mismatch before rebuild', () => {
  const dims = {
    Width: inferParameterDimension('Width'),
    Height: inferParameterDimension('Height'),
    DraftAngle: inferParameterDimension('DraftAngle'),
    Count: inferParameterDimension('Count'),
  };
  assert.equal(dims.Width, 'length');
  assert.equal(dims.DraftAngle, 'angle');
  assert.equal(dims.Count, 'dimensionless');

  const okSum = typecheckDimensionalEquation('Width + Height * 0.5', dims);
  assert.equal(okSum.ok, true);
  if (okSum.ok) assert.equal(okSum.dimension, 'length');

  const badSum = typecheckDimensionalEquation('Width + DraftAngle', dims);
  assert.equal(badSum.ok, false);
  if (!badSum.ok) assert.ok(badSum.error.includes('Dimensional mismatch'));

  const okTrig = typecheckDimensionalEquation('Width * sin(DraftAngle)', dims);
  assert.equal(okTrig.ok, true);
  if (okTrig.ok) assert.equal(okTrig.dimension, 'length');

  const okAreaSqrt = typecheckDimensionalEquation('sqrt(Width * Height)', dims);
  assert.equal(okAreaSqrt.ok, true);
  if (okAreaSqrt.ok) assert.equal(okAreaSqrt.dimension, 'length');

  // #1463: additive offset expressions with bare numeric constants and inline unit suffixes must both succeed
  for (const expr of ['Width + 5', 'Width - 5', 'Width + 5 mm', 'Width - 5mm', 'DraftAngle + 15', 'DraftAngle - 10 deg']) {
    const check = typecheckDimensionalEquation(expr, dims);
    assert.equal(check.ok, true, `Expected "${expr}" to pass dimensional check`);
  }
  assert.equal(normalizeEquationForKernel('width + 5 mm'), 'width + 5');
  assert.equal(normalizeEquationForKernel('width - 1 in'), 'width - (1 * 25.4)');
  assert.equal(normalizeEquationForKernel('angle + 15 deg'), 'angle + 15');
  // Genuine physical mismatch with a dimensionless parameter (`Count`) or `mm + deg` is still rejected
  assert.equal(typecheckDimensionalEquation('Width + Count', dims).ok, false);
  assert.equal(typecheckDimensionalEquation('10 mm + 5 deg', dims).ok, false);

  // #571: CNC Flange radial/linear parameters (`flange_radius`, `bore_radius`, `hub_radius`,
  // `bolt_radius`, `thread_pitch`) must infer `length` (`mm`), never `angle` (`deg`) via `rad`.
  for (const name of ['flange_radius', 'bore_radius', 'hub_radius', 'bolt_radius', 'fillet_radius', 'thread_pitch']) {
    assert.equal(inferParameterDimension(name), 'length', `Expected ${name} to infer length, not angle`);
  }
  for (const name of ['draft_angle', 'bend_deg', 'twist_rad', 'taper']) {
    assert.equal(inferParameterDimension(name), 'angle', `Expected ${name} to infer angle`);
  }
});

test('parameter dependency DAG pills track upstream/downstream links and detect cycles', () => {
  const params = { W: 80, H: 40, T: 10, CycleA: 5, CycleB: 5 };
  const exprs = {
    H: 'W * 0.5',
    T: 'H * 0.25',
    CycleA: 'CycleB + 1mm',
    CycleB: 'CycleA + 1mm',
  };
  const pills = buildParameterDependencyDag(params, exprs, { W: 4, H: 2, T: 1 });
  const wPill = pills.find((p) => p.parameter === 'W');
  const hPill = pills.find((p) => p.parameter === 'H');
  const cyclePill = pills.find((p) => p.parameter === 'CycleA');

  assert.deepEqual(wPill?.downstreamParams, ['H']);
  assert.equal(wPill?.downstreamFeatureCount, 4);
  assert.deepEqual(hPill?.upstreamParams, ['W']);
  assert.equal(cyclePill?.hasCycle, true);
});

test('CSV lookup table parses rows and binds matching parameter columns', () => {
  const table = parseCsvLookupTable(SAMPLE_CSV_LOOKUP);
  assert.equal(table.rows.length, 3);
  const patch = bindCsvRowToParameters(table, 2, { width: 50, thickness: 10 });
  assert.equal(patch.width, 120);
  assert.equal(patch.thickness, 18);
  assert.equal(patch.DraftAngle, 7.5);
});

test('OPFS binary geometry cache round-trips payloads in <30ms with integrity verification', async () => {
  const cache = new OpfsBinaryGeometryCache();
  const key = computeGeometryCacheKey('bracket-v1', 'sha256-abc123', 'step-bin');
  const payload = new Uint8Array(64 * 1024);
  for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff;

  const meta = await cache.put(key, payload, 'step-bin');
  assert.equal(meta.byteLength, payload.byteLength);
  assert.equal(await cache.has(key), true);

  const restored = await cache.get(key);
  assert.ok(restored);
  assert.equal(restored.byteLength, payload.byteLength);
  assert.equal(restored[1234], payload[1234]);

  const stats = cache.getStats();
  assert.equal(stats.entryCount, 1);
  assert.ok(stats.lastReadMs !== null && stats.lastReadMs < 30);

  await cache.evict(key);
  assert.equal(await cache.has(key), false);
});

function referenceFullModelHash(doc: Pick<StudioDoc, 'nodes' | 'parameters' | 'bodies'>): string {
  const s = JSON.stringify([doc.nodes, doc.parameters, doc.bodies]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function installChunkMockOpfs() {
  const files = new Map<string, Uint8Array>();
  const dirHandle = {
    async getDirectoryHandle() {
      return dirHandle;
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!options?.create && !files.has(name)) {
        throw new Error(`NotFoundError: ${name}`);
      }
      return {
        async createWritable() {
          let buf = new Uint8Array(0);
          return {
            async write(data: Uint8Array) {
              buf = new Uint8Array(data);
            },
            async close() {
              files.set(name, buf);
            },
          };
        },
        async getFile() {
          const data = files.get(name);
          if (!data) throw new Error(`NotFoundError: ${name}`);
          return {
            async arrayBuffer() {
              return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
    async *keys() {
      for (const k of [...files.keys()]) yield k;
    },
  };
  const rootHandle = {
    async getDirectoryHandle() {
      return dirHandle;
    },
    async removeEntry(_name: string, options?: { recursive?: boolean }) {
      if (!options?.recursive) throw new Error('NotSupportedError');
      files.clear();
    },
  };
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      storage: {
        async getDirectory() {
          return rootHandle;
        },
      },
    },
  });
  return {
    files,
    restore() {
      if (prevDescriptor) Object.defineProperty(globalThis, 'navigator', prevDescriptor);
      else Reflect.deleteProperty(globalThis, 'navigator');
    },
  };
}

test('incremental modelHash matches full FNV-1a on a 400-node timeline without re-serializing untouched nodes', () => {
  const base = emptyDoc();
  let untouchedToJsonCalls = 0;

  const nodes = Array.from({ length: 400 }, (_, i) => {
    const payload = {
      id: `n${i + 1}`,
      kind: 'sketch',
      profile: 'rectangle',
      min: [i * 2, 0],
      max: [i * 2 + 10, 20 + (i % 7)],
    };
    return {
      ...payload,
      toJSON() {
        untouchedToJsonCalls += 1;
        return payload;
      },
    };
  });

  const doc400 = {
    ...base,
    nodes: nodes as unknown as StudioDoc['nodes'],
    parameters: { width: 120, height: 45, fillet: 3 },
    bodies: base.bodies,
  };

  // Initial pass warms per-node WeakMap cache and matches full reference hash bit-for-bit.
  const firstHash = modelHash(doc400);
  const expectedFirst = referenceFullModelHash(doc400);
  assert.equal(firstHash, expectedFirst);

  const gen1 = computeIncrementalTimelineGeneration(doc400, null);
  assert.equal(gen1.generation, 1);
  assert.equal(gen1.hash, expectedFirst);
  assert.equal(gen1.nodeCount, 400);

  // Unchanged doc returns the exact same generation object in O(1) with 0 serializations.
  untouchedToJsonCalls = 0;
  const genSame = computeIncrementalTimelineGeneration(doc400, gen1);
  assert.equal(genSame, gen1);
  assert.equal(untouchedToJsonCalls, 0);

  // Single tail-node edit: 0 untouched nodes re-serialized, exact match with full reference hash.
  const tailEditedNodes = [...nodes];
  tailEditedNodes[399] = {
    id: 'n400',
    kind: 'sketch',
    profile: 'rectangle',
    min: [798, 0],
    max: [820, 35],
    toJSON() {
      return { id: 'n400', kind: 'sketch', profile: 'rectangle', min: [798, 0], max: [820, 35] };
    },
  };
  const docTailEdited = { ...doc400, nodes: tailEditedNodes as unknown as StudioDoc['nodes'] };
  untouchedToJsonCalls = 0;
  const genTail = computeIncrementalTimelineGeneration(docTailEdited, gen1);
  assert.equal(untouchedToJsonCalls, 0, 'Editing 1 tail node must not re-serialize the other 399 nodes');
  assert.equal(genTail.dirtyNodeCount, 1);
  assert.equal(genTail.generation, 2);
  assert.equal(genTail.hash, referenceFullModelHash(docTailEdited));

  // Single mid-timeline edit (index 200): still 0 untouched nodes re-serialized, exact match with full reference hash.
  const midEditedNodes = [...tailEditedNodes];
  midEditedNodes[200] = {
    id: 'n201',
    kind: 'sketch',
    profile: 'rectangle',
    min: [400, 5],
    max: [415, 28],
    toJSON() {
      return { id: 'n201', kind: 'sketch', profile: 'rectangle', min: [400, 5], max: [415, 28] };
    },
  };
  const docMidEdited = { ...docTailEdited, nodes: midEditedNodes as unknown as StudioDoc['nodes'] };
  untouchedToJsonCalls = 0;
  const genMid = computeIncrementalTimelineGeneration(docMidEdited, genTail);
  assert.equal(untouchedToJsonCalls, 0, 'Editing 1 mid-timeline node must not re-serialize untouched nodes');
  assert.equal(genMid.dirtyNodeCount, 1);
  assert.equal(genMid.generation, 3);
  assert.equal(genMid.hash, referenceFullModelHash(docMidEdited));
});

test('hot-loop overlay structural equality avoids JSON.stringify and runs 100 pointer-loop comparisons in <2ms', () => {
  const makeOverlay = (delta = 0) => ({
    gizmo: {
      origin: [10 + delta, 20, 30],
      axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
      matrix: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10 + delta, 20, 30, 1]),
      moveAlong: { label: 'Extrude', value: 25 + delta, onClick: () => undefined },
      onDrag: () => undefined,
    },
    handles: Array.from({ length: 8 }, (_, i) => ({
      id: `h-${i}`,
      origin: [i * 5, i * 2, 0],
      dir: [0, 0, 1],
      value: 10 + i,
      onDrag: () => i,
      onCommit: () => undefined,
    })),
  });

  const a = makeOverlay(0);
  const bSame = makeOverlay(0);
  const cMoved = makeOverlay(0.25);

  assert.equal(shallowOverlayEqual(a, bSame), true);
  assert.equal(shallowOverlayEqual(a, cMoved), false);
  assert.equal(shallowOverlayEqual({ x: Number.NaN, fn: () => 1 }, { x: Number.NaN, fn: () => 2 }), true);
  assert.equal(shallowOverlayEqual(new Float32Array([0, 1, 2]), new Float32Array([-0, 1, 2])), true);
  assert.equal(shallowOverlayEqual(new Float32Array([0, 1, 2]), new Float32Array([0, 1, 3])), false);

  // Warm up JIT before timing 100 pointer-loop comparisons.
  for (let i = 0; i < 20; i++) {
    shallowOverlayEqual(a, bSame);
  }
  const t0 = performance.now();
  let equalCount = 0;
  for (let i = 0; i < 100; i++) {
    if (shallowOverlayEqual(a, bSame)) equalCount += 1;
  }
  const elapsedMs = performance.now() - t0;
  assert.equal(equalCount, 100);
  assert.ok(elapsedMs < 2, `Expected 100 pointer-loop overlay comparisons in <2ms, took ${elapsedMs.toFixed(3)}ms`);

  // Verify hot-loop viewport files contain zero JSON.stringify / JSON.parse calls.
  const studioSrc = path.resolve(import.meta.dirname, '../src');
  const sceneSyncSrc = readFileSync(path.join(studioSrc, 'viewport/view/useViewportSceneSync.ts'), 'utf8');
  const pointerInputSrc = readFileSync(path.join(studioSrc, 'viewport/viewportPointerInput.ts'), 'utf8');
  assert.equal(/\bJSON\.(?:stringify|parse)\b/.test(sceneSyncSrc), false, 'useViewportSceneSync.ts must not call JSON.stringify/parse');
  assert.equal(/\bJSON\.(?:stringify|parse)\b/.test(pointerInputSrc), false, 'viewportPointerInput.ts must not call JSON.stringify/parse');
});

test('content-addressed chunked OPFS cache splits oversized payloads, deduplicates chunks, enforces per-doc LRU cap, and recovers from corrupt/missing chunks', async () => {
  assert.equal(DEFAULT_CACHE_CHUNK_BYTES, 2 * 1024 * 1024);
  const mock = installChunkMockOpfs();
  try {
    // 1. Oversized payload splits into bounded chunks & persists cleanly even when payload > maxDocMemoryBytes.
    const cache = new OpfsBinaryGeometryCache({
      maxMemoryBytes: 1536,
      maxDocMemoryBytes: 768,
      chunkBytes: 256,
    });

    const bigPayload = new Uint8Array(1100);
    for (let i = 0; i < bigPayload.length; i++) bigPayload[i] = (i * 31 + 7) & 0xff;

    const manifestBig = await cache.putChunkedDocument('doc-oversized', 'fp-v1', bigPayload, { format: 'mesh-bin' });
    assert.equal(manifestBig.chunks.length, 5); // 256*4 + 76 = 1100
    assert.equal(manifestBig.totalBytes, 1100);
    assert.ok(
      cache.getDocumentMemoryBytes('doc-oversized') <= 768,
      `Per-doc L1 bytes (${cache.getDocumentMemoryBytes('doc-oversized')}) must respect maxDocMemoryBytes (768)`,
    );
    assert.ok(cache.getStats().totalBytes <= 1536);

    // Reloading from OPFS reassembles the full 1,100-byte payload byte-for-byte without violating L1 cap.
    const restoredBig = await cache.getChunkedDocument('doc-oversized', 'fp-v1', 'mesh-bin');
    assert.ok(restoredBig);
    assert.deepEqual(restoredBig, bigPayload);
    assert.ok(cache.getDocumentMemoryBytes('doc-oversized') <= 768);
    assert.ok(cache.getStats().totalBytes <= 1536);

    // 2. Cross-document chunk deduplication + refcount-safe document eviction.
    await cache.clear();
    const sharedPrefix = new Uint8Array(512);
    for (let i = 0; i < 512; i++) sharedPrefix[i] = ((i * 13) + (i >> 8) * 17) & 0xff;

    const docAPayload = new Uint8Array(1024);
    docAPayload.set(sharedPrefix, 0);
    docAPayload.fill(0xaa, 512);

    const docBPayload = new Uint8Array(1024);
    docBPayload.set(sharedPrefix, 0);
    docBPayload.fill(0xbb, 512);

    const mA = await cache.putChunkedDocument('doc-a', 'rev-1', docAPayload, { chunkBytes: 256 });
    const mB = await cache.putChunkedDocument('doc-b', 'rev-1', docBPayload, { chunkBytes: 256 });
    assert.notEqual(mA.chunks[0].hash, mA.chunks[1].hash);
    assert.equal(mA.chunks[0].hash, mB.chunks[0].hash);
    assert.equal(mA.chunks[1].hash, mB.chunks[1].hash);
    assert.notEqual(mA.chunks[2].hash, mB.chunks[2].hash);

    const statsAfterDedup = cache.getStats();
    assert.ok(statsAfterDedup.deduplicatedChunkWrites >= 2, `Expected >=2 deduplicated chunk writes, got ${statsAfterDedup.deduplicatedChunkWrites}`);
    const chunkFiles = [...mock.files.keys()].filter((k) => k.startsWith('chunk__'));
    // Doc A has 2 distinct shared chunks + 2 identical 0xaa chunks (1 unique); Doc B adds 2 identical 0xbb chunks (1 unique) => 4 unique chunk files total!
    assert.equal(chunkFiles.length, 4);

    // Evicting doc-a deletes doc-a's exclusive chunk & manifest while preserving shared chunks needed by doc-b.
    const evictedCount = await cache.evictDocumentCache('doc-a');
    assert.equal(evictedCount, 1);
    assert.equal(await cache.getChunkedDocument('doc-a', 'rev-1'), null);
    const restoredB = await cache.getChunkedDocument('doc-b', 'rev-1');
    assert.ok(restoredB);
    assert.deepEqual(restoredB, docBPayload);

    // 3. Deterministic per-document + global LRU eviction under tight memory caps.
    const lruCache = new OpfsBinaryGeometryCache({
      maxMemoryBytes: 1024,
      maxDocMemoryBytes: 512,
      chunkBytes: 256,
    });
    const makeUnique = (seed: number, len: number) => {
      const u = new Uint8Array(len);
      for (let i = 0; i < len; i++) u[i] = ((seed * 53) + (i * 7) + ((i >> 8) * 19)) & 0xff;
      return u;
    };
    await lruCache.putChunkedDocument('doc-lru-1', 'v1', makeUnique(1, 512));
    await lruCache.putChunkedDocument('doc-lru-1', 'v2', makeUnique(2, 512));
    assert.ok(lruCache.getDocumentMemoryBytes('doc-lru-1') <= 512);
    assert.ok(lruCache.getStats().evictions >= 1);

    await lruCache.putChunkedDocument('doc-lru-2', 'v1', makeUnique(3, 512));
    await lruCache.putChunkedDocument('doc-lru-3', 'v1', makeUnique(4, 512));
    assert.ok(lruCache.getStats().totalBytes <= 1024);

    // 4. Clean recovery on missing chunk AND on corrupt (bit-flipped) chunk.
    const recCache = new OpfsBinaryGeometryCache({ maxMemoryBytes: 4096, maxDocMemoryBytes: 4096, chunkBytes: 256 });
    const goodPayload = makeUnique(9, 768);
    const goodManifest = await recCache.putChunkedDocument('doc-recover', 'v1', goodPayload);
    assert.equal(goodManifest.chunks.length, 3);

    // Simulate missing middle chunk on cold reload (fresh cache instance reading from OPFS)
    const missingChunkFile = `chunk__${goodManifest.chunks[1].hash}.bcadchk`;
    assert.equal(mock.files.has(missingChunkFile), true);
    mock.files.delete(missingChunkFile);
    const coldCacheMissing = new OpfsBinaryGeometryCache({ maxMemoryBytes: 4096, maxDocMemoryBytes: 4096, chunkBytes: 256 });
    assert.equal(await coldCacheMissing.getChunkedDocument('doc-recover', 'v1'), null);

    // Re-write cleanly, then flip 1 bit inside chunk #2 payload (preserving valid envelope length)
    const goodManifest2 = await coldCacheMissing.putChunkedDocument('doc-recover', 'v2', goodPayload);
    const corruptChunkFile = `chunk__${goodManifest2.chunks[2].hash}.bcadchk`;
    const rawChunk = mock.files.get(corruptChunkFile);
    assert.ok(rawChunk && rawChunk.byteLength > 20);
    const tampered = new Uint8Array(rawChunk);
    tampered[tampered.byteLength - 1] ^= 0xff;
    mock.files.set(corruptChunkFile, tampered);

    const coldCacheCorrupt = new OpfsBinaryGeometryCache({ maxMemoryBytes: 4096, maxDocMemoryBytes: 4096, chunkBytes: 256 });
    assert.equal(await coldCacheCorrupt.getChunkedDocument('doc-recover', 'v2'), null);
    assert.equal(mock.files.has(corruptChunkFile), false, 'Corrupt chunk must be evicted from OPFS during recovery');

    // Re-writing after corruption recovery restores full round-trip integrity.
    await coldCacheCorrupt.putChunkedDocument('doc-recover', 'v2', goodPayload);
    const recovered = await coldCacheCorrupt.getChunkedDocument('doc-recover', 'v2');
    assert.ok(recovered);
    assert.deepEqual(recovered, goodPayload);
  } finally {
    mock.restore();
  }

  // 5. Pure in-memory fallback (non-OPFS runtime) splits chunks, enforces per-doc cap, and evicts cleanly.
  const memCache = new OpfsBinaryGeometryCache({ maxMemoryBytes: 1024, maxDocMemoryBytes: 512, chunkBytes: 256 });
  const memPayloadA = new Uint8Array(512);
  for (let i = 0; i < 512; i++) memPayloadA[i] = ((i * 11) + ((i >> 8) * 23)) & 0xff;
  const memPayloadB = new Uint8Array(512);
  for (let i = 0; i < 512; i++) memPayloadB[i] = ((i * 17) + ((i >> 8) * 29)) & 0xff;
  await memCache.putChunkedDocument('mem-doc', 'v1', memPayloadA);
  assert.deepEqual(await memCache.getChunkedDocument('mem-doc', 'v1'), memPayloadA);
  await memCache.putChunkedDocument('mem-doc', 'v2', memPayloadB);
  assert.ok(memCache.getDocumentMemoryBytes('mem-doc') <= 512);
  assert.ok(memCache.getStats().evictions >= 1);
  assert.deepEqual(await memCache.getChunkedDocument('mem-doc', 'v2'), memPayloadB);
  assert.equal(await memCache.evictDocumentCache('mem-doc'), 1);
  assert.equal(memCache.getDocumentMemoryBytes('mem-doc'), 0);
});
