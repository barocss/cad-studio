import assert from 'node:assert/strict';
import test from 'node:test';
import {
  batchAssemblyOccurrences,
  buildAssemblyBvh,
  classifyAabbAgainstFrustum,
  extractFrustumPlanes,
  hashGeometrySignature,
  queryFrustumVisibleIndices,
  summarizeStudioInstancesBatching,
  type AssemblyOccurrenceInput,
} from '../src/viewport/assemblyInstanceBatcher';
import {
  analysisKeyOf,
  DEFAULT_SURFACE_ANALYSIS_SETTINGS,
  surfaceAnalysisOptionsOf,
} from '../src/viewport/analysis';
import { humanizeBrepFaceLabel } from '../src/ui/brepFaceLabel';
import { isCurrentRequirement } from '../src/storage/requirementEvidenceHelper';

function makeOrthoViewProj(
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number,
): Float32Array {
  const rl = right - left;
  const tb = top - bottom;
  const fn = far - near;
  // Column-major OpenGL/WebGPU-compatible clip box [-1, 1] for X/Y/Z
  return new Float32Array([
    2 / rl, 0, 0, 0,
    0, 2 / tb, 0, 0,
    0, 0, -2 / fn, 0,
    -(right + left) / rl, -(top + bottom) / tb, -(far + near) / fn, 1,
  ]);
}

function makeLargeAssemblyFixture(count: number, uniqueParts: number): AssemblyOccurrenceInput[] {
  const hashes = Array.from({ length: uniqueParts }, (_, p) =>
    hashGeometrySignature(128 + p * 16, 384 + p * 48, 64 + p * 8, 0x9e3779b9 ^ (p * 7919), [20 + p, 12 + (p % 7), 8]),
  );
  const occurrences: AssemblyOccurrenceInput[] = new Array(count);
  const grid = Math.ceil(Math.cbrt(count));
  for (let i = 0; i < count; i++) {
    const gx = i % grid;
    const gy = Math.floor(i / grid) % grid;
    const gz = Math.floor(i / (grid * grid));
    const tx = gx * 50;
    const ty = gy * 50;
    const tz = gz * 50;
    const partIdx = i % uniqueParts;
    occurrences[i] = {
      id: `occ_${i}`,
      geometryHash: hashes[partIdx],
      triangleCount: 128 + partIdx * 16,
      transform16: [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        tx, ty, tz, 1,
      ],
      boundsMin: [tx, ty, tz],
      boundsMax: [tx + 20, ty + 20, tz + 20],
      visible: true,
    };
  }
  return occurrences;
}

test('Track C2-A: 10,000-occurrence large assembly batches cleanly in < 50 ms with exact GPU buffers & BVH culling', () => {
  const OCCURRENCE_COUNT = 10_000;
  const UNIQUE_PARTS = 40;
  const occurrences = makeLargeAssemblyFixture(OCCURRENCE_COUNT, UNIQUE_PARTS);

  // Warmup tiny call so JIT steady-state matches real app runtime
  batchAssemblyOccurrences(occurrences.slice(0, 64));

  // 1. Unculled full 10,000-occurrence batching + BVH construction
  const report = batchAssemblyOccurrences(occurrences, { buildBvh: true });
  assert.equal(report.totalOccurrences, OCCURRENCE_COUNT);
  assert.equal(report.visibleOccurrences, OCCURRENCE_COUNT);
  assert.equal(report.hiddenOccurrences, 0);
  assert.equal(report.frustumCulledOccurrences, 0);
  assert.equal(report.batchCount, UNIQUE_PARTS);
  assert.equal(report.drawCallReductionPct, 99.6);
  assert.ok(report.bvh !== null && report.bvhNodeCount > 0, 'BVH must be built for 10,000 occurrences');
  assert.ok(
    report.batchBuildMs < 50,
    `Expected 10,000-occurrence batching + BVH < 50 ms, got ${report.batchBuildMs} ms`,
  );

  // Verify tightly packed Float32Array transforms & exact occurrence count conservation
  let totalBatched = 0;
  for (const batch of report.batches) {
    assert.equal(batch.instanceCount, OCCURRENCE_COUNT / UNIQUE_PARTS);
    assert.equal(batch.transforms.length, batch.instanceCount * 16);
    assert.equal(batch.occurrenceIds.length, batch.instanceCount);
    assert.equal(batch.totalTriangles, batch.instanceCount * batch.triangleCountPerInstance);
    totalBatched += batch.instanceCount;
  }
  assert.equal(totalBatched, OCCURRENCE_COUNT);

  // 2. Hierarchical BVH frustum culling matches brute-force exact plane test 100%
  // World box covers [0, 1100]^3; frustum views only [0, 320] x [0, 320] x [0, 320]
  const viewProj = makeOrthoViewProj(-10, 320, -10, 320, -320, 10);
  const planes = extractFrustumPlanes(viewProj);
  assert.equal(planes.length, 6);

  const culledReport = batchAssemblyOccurrences(occurrences, {
    frustumPlanes: planes,
    cachedBvh: report.bvh ?? undefined,
  });

  // Brute-force ground truth
  let expectedVisible = 0;
  for (let i = 0; i < occurrences.length; i++) {
    const o = occurrences[i];
    if (classifyAabbAgainstFrustum(
      o.boundsMin[0], o.boundsMin[1], o.boundsMin[2],
      o.boundsMax[0], o.boundsMax[1], o.boundsMax[2],
      planes,
    ) >= 0) {
      expectedVisible++;
    }
  }

  assert.ok(culledReport.frustumCulledOccurrences > 8000, 'Frustum should cull > 80% of out-of-view subtrees');
  assert.equal(culledReport.visibleOccurrences, expectedVisible, 'BVH frustum culling must match brute-force 100%');
  assert.equal(culledReport.visibleOccurrences + culledReport.frustumCulledOccurrences, OCCURRENCE_COUNT);
  assert.ok(
    culledReport.batchBuildMs < 50 && culledReport.frustumCullMs < 15,
    `Expected culled batch < 50 ms & cull < 15 ms, got batch=${culledReport.batchBuildMs}ms cull=${culledReport.frustumCullMs}ms`,
  );

  // Direct BVH query check
  const freshBvh = buildAssemblyBvh(occurrences, 16);
  const visIndices = queryFrustumVisibleIndices(freshBvh, occurrences, planes);
  assert.equal(visIndices.length, expectedVisible);
});

test('Track C2-A: Hidden occurrences and Studio doc instancing summary', () => {
  const occurrences = makeLargeAssemblyFixture(20, 4).map((o, idx) => ({
    ...o,
    visible: idx % 2 === 0,
  }));
  const report = batchAssemblyOccurrences(occurrences, { buildBvh: false });
  assert.equal(report.hiddenOccurrences, 10);
  assert.equal(report.visibleOccurrences, 10);
  assert.equal(report.batchCount, 2);

  const mockDoc = {
    instances: [
      { id: 'i1', name: 'M6 Bolt', hidden: false, doc: { nodes: [{}, {}] } },
      { id: 'i2', name: 'M6 Bolt', hidden: false, doc: { nodes: [{}, {}] } },
      { id: 'i3', name: 'M6 Bolt', hidden: false, doc: { nodes: [{}, {}] } },
      { id: 'i4', name: 'Bracket', hidden: false, doc: { nodes: [{}] } },
      { id: 'i5', name: 'Hidden Bolt', hidden: true, doc: { nodes: [{}, {}] } },
    ],
  } as unknown as Parameters<typeof summarizeStudioInstancesBatching>[0];

  const summary = summarizeStudioInstancesBatching(mockDoc);
  assert.deepEqual(summary, {
    occurrences: 4,
    batches: 2,
    drawCallReductionPct: 50,
  });
});

test('Track C2-B: Surface analysis Zebra & Curvature uniform options & cache keys', () => {
  assert.equal(DEFAULT_SURFACE_ANALYSIS_SETTINGS.zebraStripes, 12);
  assert.equal(DEFAULT_SURFACE_ANALYSIS_SETTINGS.curvatureMetric, 'mean');

  const zebraMode = { kind: 'zebra' as const, axis: 'diagonal' as const, stripeCount: 24, contrast: 1 };
  assert.equal(analysisKeyOf(zebraMode), 'zebra:diagonal:24:1');
  assert.deepEqual(surfaceAnalysisOptionsOf(zebraMode), {
    mode: 'zebra',
    axis: 'diagonal',
    stripeCount: 24,
    contrast: 1,
  });

  const curvMode = { kind: 'curvature' as const, curvatureScale: 2.5, curvatureMetric: 'gaussian' as const };
  assert.equal(analysisKeyOf(curvMode), 'curvature:2.5:gaussian');
  assert.deepEqual(surfaceAnalysisOptionsOf(curvMode), {
    mode: 'curvature',
    curvatureScale: 2.5,
    curvatureMetric: 'gaussian',
  });
});

test('PR #40 P1-C & P1-D: humanizeBrepFaceLabel cleans raw n1.top/n1.side3 & zero-dep isCurrentRequirement', () => {
  assert.equal(humanizeBrepFaceLabel('n1.top'), 'Top Face');
  assert.equal(humanizeBrepFaceLabel('n1.bottom#1'), 'Bottom Face');
  assert.equal(humanizeBrepFaceLabel('n1.side3'), 'Side Face 4');
  assert.equal(humanizeBrepFaceLabel('extrude.bore0'), 'Cylindrical Face 1');

  const validRow = {
    result: { kind: 'requirement', part: 'base', run: 'rev-1', subject: 'req-1', late: false, status: 'ok', number: 12.5 },
    requirement: { id: 'req-1' },
    freshness: { state: 'current' },
  } as unknown as Parameters<typeof isCurrentRequirement>[0];
  assert.equal(isCurrentRequirement(validRow, 'base', 'rev-1'), true);
  assert.equal(isCurrentRequirement(validRow, 'base', 'rev-2'), false);
});
