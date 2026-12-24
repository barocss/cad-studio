import test from 'node:test';
import assert from 'node:assert/strict';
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
