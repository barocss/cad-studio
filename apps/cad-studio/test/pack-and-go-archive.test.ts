import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDocCanvas,
  emptyDoc,
  putBlob,
  withCanvas,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { defaultDrawing } from '@barocss/cad-model/drawing';
import { readRender } from '@barocss/cad-model/engine/render';
import { standardPlane } from '@barocss/cad-model/sketch';
import {
  buildPackAndGoArchive,
  isPackAndGoArchive,
  PACK_AND_GO_MANIFEST_PATH,
  PLUGINS_LOCK_PATH,
  readPackAndGoArchive,
  stripPackAndGoExtension,
} from '../src/files/packAndGoArchive';
import { readZipEntries } from '../src/files/releaseEvidenceBundle';
import type { PersistedInstalledPlugin } from '../src/plugins/studioPluginHost';

// Minimal 1x1 transparent PNG bytes
const TINY_PNG_BYTES = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
  ),
);

test('isPackAndGoArchive and stripPackAndGoExtension match .bcad-pkg.zip case-insensitively', () => {
  assert.equal(isPackAndGoArchive('rover-chassis.bcad-pkg.zip'), true);
  assert.equal(isPackAndGoArchive('ROVER.BCAD-PKG.ZIP'), true);
  assert.equal(isPackAndGoArchive('rover.bcad'), false);
  assert.equal(isPackAndGoArchive('archive.zip'), false);
  assert.equal(stripPackAndGoExtension('rover-chassis.bcad-pkg.zip'), 'rover-chassis');
});

test('buildPackAndGoArchive bundles .bcad, sub-parts, drawing, canvases, custom materials & plugins.lock.json and restores offline', async () => {
  const blobHash = await putBlob(TINY_PNG_BYTES);
  const canvas = createDocCanvas(
    {
      name: 'Front Blueprint',
      blob: blobHash,
      mimeType: 'image/png',
      widthPx: 1,
      heightPx: 1,
      plane: standardPlane('xy'),
      planeKind: 'xy',
      targetMaxExtentMm: 100,
      opacity: 0.75,
    },
    [],
  );

  const rectSketch: StudioDoc['nodes'][number] = {
    kind: 'sketch',
    plane: standardPlane('xy'),
    shapes: [{ kind: 'rect', c: [0, 0], w: 40, h: 30 }],
  };
  const extrudeNode: StudioDoc['nodes'][number] = {
    kind: 'extrude',
    sketch: 0,
    depth: 10,
  };
  const pinSketch: StudioDoc['nodes'][number] = {
    kind: 'sketch',
    plane: standardPlane('xy'),
    shapes: [{ kind: 'circle', c: [0, 0], r: 5 }],
  };
  const pinExtrude: StudioDoc['nodes'][number] = {
    kind: 'extrude',
    sketch: 0,
    depth: 12,
  };

  const baseDoc: StudioDoc = withCanvas(
    {
      ...emptyDoc(),
      nodes: [rectSketch, extrudeNode],
    },
    canvas,
  );
  const subPartDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [pinSketch, pinExtrude],
  };
  const doc: StudioDoc = {
    ...baseDoc,
    drawing: defaultDrawing(),
    instances: [
      {
        id: 'pin-01',
        name: 'Dowel Pin',
        doc: subPartDoc,
        at: [10, 0, 0],
      } as unknown as NonNullable<StudioDoc['instances']>[number],
    ],
    render: readRender({
      materials: {
        anodizedBlue: '/* preserved legacy material fixture */',
      },
    }),
  };

  const lockedPlugins: PersistedInstalledPlugin[] = [
    {
      id: 'barocss-gears-pro',
      name: 'BaroCSS Gears Pro',
      version: '1.0.0',
      bundleUrl: 'https://cad-plugins.barocss.com/bundles/barocss-gears-pro.mjs',
      sha384: 'sha384-testHashValueForGearsPro==',
      installedAt: '2026-12-12T00:00:00.000Z',
    },
  ];

  const built = await buildPackAndGoArchive({
    doc,
    name: 'Bracket Assembly',
    installedPlugins: lockedPlugins,
    timestamp: '2026-12-12T12:00:00.000Z',
  });

  assert.equal(built.fileName, 'Bracket-Assembly.bcad-pkg.zip');
  assert.equal(built.manifest.summary.subPartCount, 1);
  assert.equal(built.manifest.summary.hasDrawing, true);
  assert.equal(built.manifest.summary.canvasImageCount, 1);
  assert.equal(built.manifest.summary.customMaterialCount, 1);
  assert.equal(built.manifest.summary.lockedPluginCount, 1);

  const zipMap = await readZipEntries(built.zip);
  assert.ok(zipMap.has(PACK_AND_GO_MANIFEST_PATH));
  assert.ok(zipMap.has(PLUGINS_LOCK_PATH));
  assert.ok(zipMap.has('project/Bracket-Assembly.bcad'));
  assert.ok(zipMap.has('parts/01-Dowel-Pin.bcad'));
  assert.ok(zipMap.has('drawing/sheets.json'));
  assert.ok(zipMap.has(`assets/canvases/${canvas.id}.png`));
  assert.ok(zipMap.has('materials/custom-materials.json'));

  // Restore with matching installed plugin
  const restored = await readPackAndGoArchive(built.zip, lockedPlugins);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.name, 'Bracket-Assembly');
    assert.equal(restored.doc.nodes.length, 2);
    assert.equal(restored.doc.instances?.length, 1);
    assert.ok(restored.doc.drawing);
    assert.equal(restored.restoredCanvases, 1);
    assert.equal(restored.restoredMaterials, 1);
    assert.equal(restored.missingPlugins.length, 0);
    assert.equal(restored.pluginsLock?.plugins[0]?.integrity, 'sha384-testHashValueForGearsPro==');
  }

  // Restore when recipient does not have the locked plugin installed yet
  const restoredMissing = await readPackAndGoArchive(built.zip, []);
  assert.equal(restoredMissing.ok, true);
  if (restoredMissing.ok) {
    assert.equal(restoredMissing.missingPlugins.length, 1);
    assert.equal(restoredMissing.missingPlugins[0]?.id, 'barocss-gears-pro');
  }
});

test('readPackAndGoArchive rejects corrupted or non-archive bytes cleanly', async () => {
  const bad = await readPackAndGoArchive(new Uint8Array([1, 2, 3, 4]));
  assert.equal(bad.ok, false);
});
