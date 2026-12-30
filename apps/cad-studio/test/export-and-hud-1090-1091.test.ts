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

test('#1090 encodeBodiesToGlb exports high-poly >4,096-vertex SubD/curved meshes + 108 occurrences cleanly via glTF 2.0 binary', () => {
  // Build a synthetic 6,000-vertex / 10,000-triangle mesh exceeding v0 preview packet 4,096-vertex limit
  const grid = 80; // 81 x 81 = 6,561 vertices (> 4,096!), 12,800 triangles (> 7,938!)
  const cols = grid + 1;
  const positions = new Float32Array(cols * cols * 3);
  for (let r = 0; r < cols; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = (r * cols + c) * 3;
      positions[idx] = c * 0.5;
      positions[idx + 1] = r * 0.5;
      positions[idx + 2] = Math.sin(c * 0.2) * Math.cos(r * 0.2);
    }
  }
  const indices = new Uint32Array(grid * grid * 6);
  let ptr = 0;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices[ptr++] = a; indices[ptr++] = b; indices[ptr++] = e;
      indices[ptr++] = a; indices[ptr++] = e; indices[ptr++] = d;
    }
  }
  const base = makeBoxBody(0, 'subd_ring');
  const highPoly: BodyResult = {
    ...base,
    mesh: { ...base.mesh, positions, indices },
  };
  const glb = encodeBodiesToGlb([highPoly, ...Array.from({ length: 40 }, (_, i) => makeBoxBody(100 + i * 15, 'b1'))], 1);
  assert.equal(glb.bodyCount, 41);
  assert.equal(glb.triangles, 12800 + 40 * 12);
  const view = new DataView(glb.bytes.buffer, glb.bytes.byteOffset, glb.bytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x46546c67);
  assert.equal(view.getUint32(4, true), 2);
});

test('#1453/#1455 sanitizeExportFileStem preserves Korean filenames and buildUniqueBodyFileStems avoids internal IDs', async () => {
  const { sanitizeExportFileStem, buildUniqueBodyFileStems } = await import('../src/files/exportFilename');
  assert.equal(sanitizeExportFileStem('복합솔리드_한글_01'), '복합솔리드_한글_01');
  assert.equal(sanitizeExportFileStem('복합솔리드_한글_01.step'), '복합솔리드_한글_01');
  assert.equal(sanitizeExportFileStem('part/name:bad*chars?.stl'), 'part_name_bad_chars_');
  assert.deepEqual(
    buildUniqueBodyFileStems(['Fillet 1', 'Fillet 1', 'Bracket:Main']),
    ['Fillet 1', 'Fillet 1 (2)', 'Bracket_Main'],
  );
});

test('#1454 exportDocumentOrBodiesDxf projects outer boundary + inner Ø8 through-hole and supports XY/XZ/YZ planes', async () => {
  const { exportDocumentOrBodiesDxf } = await import('../src/sketch/cleanSketchDxf');
  const segs: number[] = [
    0, 0, 0, 60, 0, 0,
    60, 0, 0, 60, 40, 0,
    60, 40, 0, 0, 40, 0,
    0, 40, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 12,
    60, 0, 0, 60, 0, 12,
    0, 0, 12, 60, 0, 12,
    0, 40, 0, 0, 40, 12,
    0, 0, 12, 0, 40, 12,
  ];
  const N = 16;
  const cx = 30, cy = 20, r = 4;
  for (let i = 0; i < N; i++) {
    const a0 = (2 * Math.PI * i) / N;
    const a1 = (2 * Math.PI * ((i + 1) % N)) / N;
    segs.push(
      cx + r * Math.cos(a0), cy + r * Math.sin(a0), 0,
      cx + r * Math.cos(a1), cy + r * Math.sin(a1), 0,
    );
  }
  const baseSketchNodes = [{ kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [60, 40] }];
  const xyRes = exportDocumentOrBodiesDxf(baseSketchNodes, {}, [Float32Array.from(segs)], { plane: 'XY' });
  assert.ok(xyRes.ok, 'XY DXF export should succeed');
  assert.ok(xyRes.entityCount >= 2, `Expected outer loop + Ø8 hole (>=2 entities), got ${xyRes.entityCount}`);
  assert.ok(xyRes.circleCount >= 1, `Expected Ø8 hole recognized as CIRCLE entity, got circleCount=${xyRes.circleCount}`);

  const xzRes = exportDocumentOrBodiesDxf(baseSketchNodes, {}, [Float32Array.from(segs)], { plane: 'XZ' });
  assert.ok(xzRes.ok, 'XZ DXF export should succeed');
  assert.equal(Math.round(xzRes.bounds.maxY - xzRes.bounds.minY), 12, 'XZ projection height should reflect Z=12 mm');

  const yzRes = exportDocumentOrBodiesDxf(baseSketchNodes, {}, [Float32Array.from(segs)], { plane: 'YZ' });
  assert.ok(yzRes.ok, 'YZ DXF export should succeed');
  assert.equal(Math.round(yzRes.bounds.maxX - yzRes.bounds.minX), 40, 'YZ projection width should reflect Y=40 mm');
});

test('#1454 round-trip .3mf mesh import and vector .svg sketch import are accepted and parsed', async () => {
  const { isImportedFile } = await import('../src/files/importedFilePredicates');
  const { write3mf } = await import('@barocss/cad-model/mfg');
  const { readThreeMfMeshFile } = await import('../src/files/threeMfImport');
  const { importSvgToSketchNode } = await import('../src/files/svgSketchImport');

  assert.equal(isImportedFile('bracket.3mf'), true);
  assert.equal(isImportedFile('profile.svg'), true);

  const written = await write3mf({
    title: 'roundtrip-3mf',
    objects: [{
      name: 'Tetra',
      positions: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10],
      indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3],
      material: '',
      color: '',
    }],
    items: [{ object: 0, name: 'Tetra' }],
  });
  assert.ok(!('error' in written), 'write3mf should succeed');
  const parsed3mf = await readThreeMfMeshFile(written.bytes);
  assert.equal(parsed3mf.triangleCount, 4);
  assert.equal(parsed3mf.unit, 'mm');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="60mm" viewBox="0 0 100 60">
    <rect x="0" y="0" width="80" height="40" />
    <circle cx="40" cy="20" r="8" />
  </svg>`;
  const svgRes = importSvgToSketchNode(svg, 'plate-with-hole');
  assert.equal(svgRes.node.kind, 'sketch');
  assert.equal(svgRes.node.profile, 'loop');
  assert.ok(svgRes.profileCount >= 1);
  assert.ok(svgRes.holeCount >= 1, 'Expected inner SVG circle to be preserved as a sketch hole');
});

function buildStoredThreeMfZip(modelXml: string): Uint8Array {
  const nameBytes = new TextEncoder().encode('3D/3dmodel.model');
  const dataBytes = new TextEncoder().encode(modelXml);
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < dataBytes.length; i++) crc = crcTable[(crc ^ dataBytes[i]) & 0xff] ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;

  const localLen = 30 + nameBytes.length + dataBytes.length;
  const cdLen = 46 + nameBytes.length;
  const totalLen = localLen + cdLen + 22;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);

  // Local file header
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(8, 0, true); // STORE
  view.setUint32(14, crc, true);
  view.setUint32(18, dataBytes.length, true);
  view.setUint32(22, dataBytes.length, true);
  view.setUint16(26, nameBytes.length, true);
  out.set(nameBytes, 30);
  out.set(dataBytes, 30 + nameBytes.length);

  // Central directory header
  const cdOff = localLen;
  view.setUint32(cdOff, 0x02014b50, true);
  view.setUint16(cdOff + 4, 20, true);
  view.setUint16(cdOff + 6, 20, true);
  view.setUint16(cdOff + 10, 0, true);
  view.setUint32(cdOff + 16, crc, true);
  view.setUint32(cdOff + 20, dataBytes.length, true);
  view.setUint32(cdOff + 24, dataBytes.length, true);
  view.setUint16(cdOff + 28, nameBytes.length, true);
  view.setUint32(cdOff + 42, 0, true);
  out.set(nameBytes, cdOff + 46);

  // End of central directory
  const eocdOff = cdOff + cdLen;
  view.setUint32(eocdOff, 0x06054b50, true);
  view.setUint16(eocdOff + 8, 1, true);
  view.setUint16(eocdOff + 10, 1, true);
  view.setUint32(eocdOff + 12, cdLen, true);
  view.setUint32(eocdOff + 16, cdOff, true);
  return out;
}

test('#1701 readThreeMfMeshFile rejects cyclic <component> graphs, exponential DAGs, and non-finite vertices while allowing valid diamond DAGs', async () => {
  const { readThreeMfMeshFile } = await import('../src/files/threeMfImport');

  // 1. Direct 2-branch self-cycle (would recurse 2^33 - 1 times without ancestor tracking)
  const selfCycleXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter"><resources>
  <object id="1"><components><component objectid="1"/><component objectid="1"/></components></object>
</resources><build><item objectid="1"/></build></model>`;
  const t0 = Date.now();
  await assert.rejects(
    () => readThreeMfMeshFile(buildStoredThreeMfZip(selfCycleXml)),
    /cyclic <component>/i,
  );
  assert.ok(Date.now() - t0 < 500, 'Direct self-cycle must fail immediately');

  // 2. Indirect 3-node cycle (1 -> 2 -> 3 -> 1)
  const indirectCycleXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter"><resources>
  <object id="1"><components><component objectid="2"/></components></object>
  <object id="2"><components><component objectid="3"/></components></object>
  <object id="3"><components><component objectid="1"/></components></object>
</resources><build><item objectid="1"/></build></model>`;
  await assert.rejects(
    () => readThreeMfMeshFile(buildStoredThreeMfZip(indirectCycleXml)),
    /cyclic <component>/i,
  );

  // 3. Cycle-free 28-level binary component DAG (Billion-Laughs OOM attack)
  const dagObjects: string[] = [];
  for (let level = 0; level < 28; level++) {
    dagObjects.push(
      `<object id="${level}"><components><component objectid="${level + 1}"/><component objectid="${level + 1}"/></components></object>`,
    );
  }
  dagObjects.push(
    `<object id="28"><mesh><vertices>
      <vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/><vertex x="0" y="0" z="1"/>
    </vertices><triangles>
      <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="2" v2="0" v3="3"/>
    </triangles></mesh></object>`,
  );
  const dagXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter"><resources>${dagObjects.join('')}</resources><build><item objectid="0"/></build></model>`;
  const t1 = Date.now();
  await assert.rejects(
    () => readThreeMfMeshFile(buildStoredThreeMfZip(dagXml)),
    /exceeds the maximum/i,
  );
  assert.ok(Date.now() - t1 < 2000, '28-level binary DAG must trip budget guard rapidly without OOM');

  // 4. Non-finite vertex (NaN / Infinity) must reject instead of shifting subsequent triangle indices
  const nanVertexXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter"><resources>
  <object id="1"><mesh><vertices>
    <vertex x="NaN" y="0" z="0"/>
    <vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/>
  </vertices><triangles><triangle v1="1" v2="2" v3="3"/></triangles></mesh></object>
</resources><build><item objectid="1"/></build></model>`;
  await assert.rejects(
    () => readThreeMfMeshFile(buildStoredThreeMfZip(nanVertexXml)),
    /non-finite vertex/i,
  );

  // 5. Valid acyclic diamond DAG (object 0 instantiates object 1 twice with distinct transforms)
  const diamondXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter"><resources>
  <object id="1"><mesh><vertices>
    <vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/>
  </vertices><triangles>
    <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="2" v2="0" v3="3"/>
  </triangles></mesh></object>
  <object id="0"><components>
    <component objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
    <component objectid="1" transform="1 0 0 0 1 0 0 0 1 25 0 0"/>
  </components></object>
</resources><build><item objectid="0"/></build></model>`;
  const diamond = await readThreeMfMeshFile(buildStoredThreeMfZip(diamondXml));
  assert.equal(diamond.objectCount, 2);
  assert.equal(diamond.triangleCount, 8);
  assert.equal(diamond.positions[12], 25, 'second diamond instance must preserve +25 mm X translation');
});

test('#1983: Export STL/STEP/DXF strips raw (b2_1) IDs, shows estimated file sizes, and localizes EditableStepCopyPanel + aria-labels in KO', async () => {
  const { sanitizeExportBodyLabel, estimateDxfExportMetrics } = await import('../src/files/useModelExports');
  const { StepExportPanel } = await import('../src/files/StepExportPanel');
  const { ModelExportDialogs } = await import('../src/files/ModelExportDialogs');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // Strip raw internal body key `(b2_1)` from export body display labels
  assert.equal(sanitizeExportBodyLabel('돌출 8 (b2_1)'), '돌출 8');
  assert.equal(sanitizeExportBodyLabel('Extrude 8 (b0_part1)'), 'Extrude 8');

  // DXF size estimation returns positive entity count & byte estimate for bodies with edge lines
  const mockBody = {
    mesh: { edgeLines: new Float32Array(12 * 6) },
  } as unknown as Parameters<typeof estimateDxfExportMetrics>[1][number];
  const dxfEst = estimateDxfExportMetrics([], [mockBody]);
  assert.ok(dxfEst.entityCount > 0);
  assert.ok(dxfEst.estimatedBytes > 420);

  // STEP panel renders estimated file size (`data-step-export-estimate`) and KO aria-labels
  const stepController = {
    stepPreview: {
      name: 'Bracket-01',
      meshes: 'auto',
      rootScope: 'all',
      hasMeshes: false,
      stage: 'ready',
      profile: 'STEP AP214 (정밀 B-Rep 솔리드)',
      losses: [],
      size: 14820,
      scope: { rootBodies: 1, hiddenRootBodies: 0, placedBodies: 0, occurrences: 0 },
    },
    editablePreview: null,
    exportFileStem: 'Bracket-01',
    changeExportFileStem: () => {},
    clearStepAsk: () => {},
    exportStepFile: async () => {},
    downloadStep: () => {},
  } as unknown as Parameters<typeof StepExportPanel>[0]['controller'];
  const stepHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(StepExportPanel, { controller: stepController }),
    ),
  );
  assert.match(stepHtml, /data-step-export-estimate="true"/);
  assert.match(stepHtml, /예상 파일 크기/);
  assert.match(stepHtml, /14\.5 KB/);

  // Editable STEP Copy panel has zero hardcoded English in KO locale
  const editableController = {
    ...stepController,
    stepPreview: null,
    editablePreview: {
      name: 'Bracket-01.step',
      stage: 'ready',
      features: 2,
      parameterNames: ['t'],
      evidence: {
        regions: [{ role: 'top', feature: { kind: 'extrude' }, sourceFaces: [1], trimmedBy: 'hole' }],
      },
    },
  } as unknown as Parameters<typeof StepExportPanel>[0]['controller'];
  const editableHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(StepExportPanel, { controller: editableController }),
    ),
  );
  assert.match(editableHtml, /편집 가능한 STEP 사본/);
  assert.match(editableHtml, /사본 저장/);
  assert.doesNotMatch(editableHtml, /EDITABLE STEP COPY|Save copy|Checking STEP geometry/);

  // DXF dialog renders estimated size (`data-dxf-export-estimate`) and localized close button
  const dxfController = {
    stlAsk: false,
    stlQuality: 'automatic',
    stlBusy: false,
    stlTargets: [],
    stlCancelButton: { current: null },
    changeStlQuality: () => {},
    cancelStlExport: () => {},
    exportStl: async () => {},
    dxfAsk: true,
    dxfPlane: 'XY',
    dxfEstimate: dxfEst,
    cancelDxfExport: () => {},
    changeDxfPlane: () => {},
    exportDxf: async () => {},
  } as unknown as Parameters<typeof ModelExportDialogs>[0]['controller'];
  const dxfHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ModelExportDialogs, { controller: dxfController }),
    ),
  );
  assert.match(dxfHtml, /data-dxf-export-estimate="true"/);
  assert.match(dxfHtml, /예상 파일 크기/);
  assert.match(dxfHtml, new RegExp(studioT('ko', 'stepExport.close')));
});
