import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import {
  buildMateConnectorInsertPayload,
  defaultSupplierCatalogRegistry,
  insertSupplierPartIntoDoc,
} from '../src/catalog/supplierPartCatalogBridge';
import { typecheckDimensionalEquation } from '../src/app/unitDimensionalEquations';
import {
  OpfsBinaryGeometryCache,
  computeGeometryCacheKey,
  encodeMeshesForOpfsCache,
} from '../src/files/opfsBinaryGeometryCache';
import { clampMeasureZero, measureQuantityText, quantityText } from '../src/ui/quantityText';
import { STUDIO_I18N_DICTIONARY, t } from '../src/i18n/studioI18n';
import {
  createDefaultQuadViewportState,
  describeSharedGpuPool,
  getVisiblePanes,
  setQuadLayoutMode,
} from '../src/viewport/quadViewportLayout';

test('#92 SupplierCatalogBrowser inserts real evaluated B-Rep solids across all part categories', () => {
  const ids = [
    'ansi-m6x25',
    'din934-m8-nut',
    'traceparts-608-2rs',
    '8020-2020-300',
    'misumi-lmfu8',
    '8020-gusset-2020',
  ] as const;

  for (const id of ids) {
    const part = defaultSupplierCatalogRegistry.resolvePart(id);
    assert.ok(part, `Expected built-in supplier part ${id}`);
    const payload = buildMateConnectorInsertPayload(part);
    const next = insertSupplierPartIntoDoc(emptyDoc(), payload, part);
    assert.equal(next.nodes.length, 2, `${id} should append sketch + solid feature`);
    assert.equal(next.nodes[1]?.bought, true, `${id} feature should be marked bought: true`);
    const bodyKey = next.nodes[1]?.id ?? 'n1';
    assert.ok(next.bodies?.[bodyKey]?.name?.includes(part.sku), `${id} body should include SKU`);

    const res = evaluatePart(next);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.bodies.length, 1);
      assert.ok(res.bodies[0].mesh.positions.length > 0);
      assert.ok(res.bodies[0].mesh.indices.length > 0);
    }
  }
});

test('#92 inserting multiple supplier parts increments live evaluated body count', () => {
  const first = defaultSupplierCatalogRegistry.resolvePart('ansi-m6x25')!;
  const second = defaultSupplierCatalogRegistry.resolvePart('traceparts-608-2rs')!;
  let doc = insertSupplierPartIntoDoc(emptyDoc(), buildMateConnectorInsertPayload(first), first);
  doc = insertSupplierPartIntoDoc(doc, buildMateConnectorInsertPayload(second), second);
  const res = evaluatePart(doc);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.bodies.length, 2);
  }
});

test('#87 space-separated equation units ("10 mm + 5 deg") match tight syntax and trigger dimensional mismatch', () => {
  const spaced = typecheckDimensionalEquation('10 mm + 5 deg', {});
  const tight = typecheckDimensionalEquation('10mm + 5deg', {});
  assert.equal(spaced.ok, false);
  assert.equal(tight.ok, false);
  if (!spaced.ok && !tight.ok) {
    assert.equal(spaced.error, tight.error);
    assert.match(spaced.error.toLowerCase(), /dimension/);
  }

  const lengthSum = typecheckDimensionalEquation('10 mm + 2.5 in', {});
  assert.equal(lengthSum.ok, true);
  if (lengthSum.ok) assert.equal(lengthSum.dimension, 'length');

  const angleSum = typecheckDimensionalEquation('45 deg + 15 °', {});
  assert.equal(angleSum.ok, true);
  if (angleSum.ok) assert.equal(angleSum.dimension, 'angle');
});

test('#87 OPFS binary geometry cache tracks live entries, bytes, hits, misses, and subscribers', async () => {
  const cache = new OpfsBinaryGeometryCache();
  let ticks = 0;
  const unsub = cache.subscribe(() => {
    ticks += 1;
  });

  const key = computeGeometryCacheKey('test-doc', 'fp-123', 'mesh-bin');
  assert.equal(await cache.get(key), null);
  assert.equal(cache.getStats().misses, 1);
  assert.equal(cache.getStats().hits, 0);

  const payload = encodeMeshesForOpfsCache([
    {
      mesh: {
        positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
      },
    },
  ]);
  await cache.put(key, payload, 'mesh-bin');
  const restored = await cache.get(key);
  assert.ok(restored);
  assert.equal(restored.byteLength, payload.byteLength);

  const stats = cache.getStats();
  assert.equal(stats.entryCount, 1);
  assert.equal(stats.totalBytes, payload.byteLength);
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 1);
  assert.ok(ticks >= 3);

  unsub();
});

test('#88 measurement precision clamps near-zero epsilon noise (1.78e-15) to exact 0', () => {
  assert.equal(clampMeasureZero(1.78e-15), 0);
  assert.equal(clampMeasureZero(-1.78e-15), 0);
  assert.equal(measureQuantityText(1.78e-15, 2), '0');
  assert.equal(measureQuantityText(-1.78e-15, 3), '0');
  assert.equal(quantityText(1.78e-15), '0');
  assert.equal(measureQuantityText(8, 2), '8');
  assert.equal(measureQuantityText(0.25, 2), '0.25');
});

test('#88 EN/KO i18n dictionary maintains 100% key parity across app chrome', () => {
  const enKeys = Object.keys(STUDIO_I18N_DICTIONARY.en).sort();
  const koKeys = Object.keys(STUDIO_I18N_DICTIONARY.ko).sort();
  assert.deepEqual(koKeys, enKeys);

  assert.equal(t('ko', 'workspace.design'), '설계');
  assert.equal(t('ko', 'workspace.assemble'), '어셈블리');
  assert.equal(t('ko', 'nav.tree'), '트리');
  assert.equal(t('ko', 'nav.specs'), '스펙');
  assert.equal(t('ko', 'nav.versions'), '버전');
  assert.equal(t('ko', 'ribbon.solid'), '솔리드');
  assert.equal(t('ko', 'cmd.extrude'), '돌출');
  assert.equal(t('ko', 'inspector.library'), '라이브러리');
  assert.equal(t('ko', 'inspector.measure'), '측정');
});

test('#88 self-hosted .woff2 fonts exist and are referenced locally in public/fonts/fonts.css', () => {
  const fontsDir = resolve(process.cwd(), 'public/fonts');
  assert.equal(existsSync(resolve(fontsDir, 'barocss-sans.woff2')), true);
  assert.equal(existsSync(resolve(fontsDir, 'barocss-mono.woff2')), true);
  const css = readFileSync(resolve(fontsDir, 'fonts.css'), 'utf8');
  assert.ok(css.includes("url('/fonts/barocss-sans.woff2') format('woff2')"));
  assert.ok(css.includes("url('/fonts/barocss-mono.woff2') format('woff2')"));
  assert.equal(/https?:\/\//.test(css), false);
});

test('#91 4-Up Quad layout exposes 4 distinct camera views with 0 duplicated GPU buffers', () => {
  const state = setQuadLayoutMode(createDefaultQuadViewportState(), '4-up');
  const visible = getVisiblePanes(state);
  assert.equal(visible.length, 4);
  assert.deepEqual(
    visible.map((p) => p.projection),
    ['top', 'perspective', 'front', 'right'],
  );
  const pool = describeSharedGpuPool(state, 3, 'webgpu-shared-device-0');
  assert.equal(pool.duplicatedGeometryBuffers, 0);
  assert.equal(pool.drawPassesPerFrame, 4);
});
