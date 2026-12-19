import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { encodeBodiesToGlb, mergeBodiesToBinaryStl } from '../src/files/exportRuntime';
import { ViewportStatusBar } from '../src/ui/ViewportStatusBar';
import { buildExportMenuItems } from '../src/ui/ExportMenu';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';

function makeBoxBody(offsetX: number, key = 'b1'): BodyResult {
  const doc = rectanglePart(12, 10, 8);
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 1);
  const base = ev.bodies[0];
  const shifted = new Float32Array(base.mesh.positions.length);
  for (let i = 0; i < base.mesh.positions.length; i += 3) {
    shifted[i] = base.mesh.positions[i] + offsetX;
    shifted[i + 1] = base.mesh.positions[i + 1];
    shifted[i + 2] = base.mesh.positions[i + 2];
  }
  return {
    ...base,
    key,
    mesh: { ...base.mesh, positions: shifted },
  };
}

test('#1090 encodeBodiesToGlb handles duplicate b1 keys and >32-part assemblies (108 bodies) without packet limit failure', () => {
  const bodies = Array.from({ length: 108 }, (_, idx) => makeBoxBody(idx * 20, 'b1'));
  const glb = encodeBodiesToGlb(bodies, 1);
  assert.equal(glb.bodyCount, 108);
  assert.equal(glb.triangles, 108 * 12);
  const view = new DataView(glb.bytes.buffer, glb.bytes.byteOffset, glb.bytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x46546c67);
  assert.equal(view.getUint32(4, true), 2);
});

test('#1090 mergeBodiesToBinaryStl combines root and placed assembly meshes in world coordinates', () => {
  const bodies = [makeBoxBody(0, 'root'), makeBoxBody(50, 'inst_1'), makeBoxBody(100, 'inst_2')];
  const stl = mergeBodiesToBinaryStl(bodies, 1, 'assembly test');
  const triCount = new DataView(stl.buffer, stl.byteOffset, stl.byteLength).getUint32(80, true);
  assert.equal(triCount, 36);
  assert.equal(stl.byteLength, 84 + 50 * 36);
});

test('#1091 ViewportStatusBar displays placed occurrence count on mixed root+instance documents while ExportMenu clarifies AP214', () => {
  const doc = rectanglePart(20, 20, 10);
  const rootBody = makeBoxBody(0, 'root');
  const instBody = makeBoxBody(40, 'b1');

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(ViewportStatusBar, {
        ortho: false,
        busy: false,
        slow: false,
        modelUnavailable: false,
        fresh: true,
        doc,
        bodies: [rootBody],
        shownBodies: [rootBody],
        selection: { faces: [], edges: [], bodies: [] },
        lastMs: 3,
        hasInstances: true,
        viewportInstances: [
          { id: 'i1', bodies: [instBody] },
          { id: 'i2', bodies: [instBody] },
          { id: 'i3', bodies: [instBody] },
        ],
        instanceEntries: new Map(),
        placedBusy: false,
        quickMeasurementEnabled: false,
        cursorSink: createRef(),
      }),
    ),
  );
  assert.match(html, /\+3 placed|\+배치 3개/);

  const items = buildExportMenuItems({
    stl: () => {},
    threeMf: () => {},
    step: () => {},
  });
  const stepItem = items.find(i => i.id === 'step');
  assert.ok(stepItem && /AP214/.test(stepItem.description));
});
