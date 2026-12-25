// CPU software renderer (#388): rasterizes and raycast-picks without any GPU.
// Runs headless with a stub 2D canvas — the renderer must not touch WebGPU/WebGL.
import assert from 'node:assert/strict';
import test from 'node:test';
import { OrbitCamera } from '../src/viewport/camera';
import { CpuRenderer, computeCpuCurvatureNorm, isPointClippedBySection } from '../src/viewport/cpuRenderer';
import { isSharpFilletableEdge } from '../src/app/bodySharpEdges';
import { meshCrossesBox } from '../src/viewport/boxSelectionCrossing';
import { commandById } from '@barocss/cad-model/app';
import { emptyDoc, rectanglePart, starterDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { isCpuDisplayModeSupported, type ViewState } from '../src/viewport/viewportSceneShared';

// Node has no ImageData/document; the renderer only needs the pixel buffer shape.
(globalThis as Record<string, unknown>).ImageData = class {
  data: Uint8ClampedArray;
  constructor(public width: number, public height: number) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
};

function stubCtx() {
  return {
    setTransform() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() {}, arc() {}, fill() {}, fillText() {}, setLineDash() {},
    putImageData() {}, strokeStyle: '', fillStyle: '', lineWidth: 1,
    globalAlpha: 1, font: '', imageSmoothingEnabled: true,
  };
}
function stubCanvas(width = 800, height = 600) {
  return {
    clientWidth: width, clientHeight: height, width, height,
    getContext: () => stubCtx(),
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
  } as unknown as HTMLCanvasElement;
}
(globalThis as Record<string, unknown>).document = { createElement: () => stubCanvas() };

/** A 20×20×20 box at the origin as a BodyResult-shaped display mesh. */
function boxBody(): BodyResult {
  const c = [
    [0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 20, 0],
    [0, 0, 20], [20, 0, 20], [20, 20, 20], [0, 20, 20],
  ];
  // faces: bottom, top, front, back, left, right (two triangles each)
  const quads = [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2]];
  const positions: number[] = [], normals: number[] = [], faceOfVertex: number[] = [], indices: number[] = [];
  quads.forEach((q, face) => {
    const base = positions.length / 3;
    for (const v of q) { positions.push(...c[v]); normals.push(0, 0, 1); faceOfVertex.push(face); }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  const edgeLines: number[] = [], edgeOfSegment: number[] = [];
  edgePairs.forEach(([a, b], edge) => { edgeLines.push(...c[a], ...c[b]); edgeOfSegment.push(edge); });
  return {
    key: 'b0', family: 'planar', volume: 8000, mass: null,
    mesh: {
      positions: new Float64Array(positions), normals: new Float32Array(normals),
      faceOfVertex: new Float32Array(faceOfVertex), indices: new Uint32Array(indices),
      faces: [], edgeLines: new Float64Array(edgeLines),
      edgeOfSegment: new Float32Array(edgeOfSegment), edges: [],
      bounds: { min: [0, 0, 0], max: [20, 20, 20] },
    },
  } as unknown as BodyResult;
}

const view = (): ViewState => ({
  hoverFace: null, hoverEdge: null, selectedFaces: [], selectedEdges: [], selectedBodies: [],
  offsets: new Map(), ghostBodies: new Set(),
});

test('cpu renderer renders a body and raycast-picks its face and edge', () => {
  const renderer = new CpuRenderer(stubCanvas());
  const camera = new OrbitCamera();
  camera.fit([0, 0, 0], [20, 20, 20]);
  renderer.setBodies([boxBody()]);
  renderer.setState(view());
  renderer.render(camera, view());

  const [cx, cy] = camera.project([10, 10, 20], 800, 600);
  const face = renderer.pickFace(cx, cy, camera, view());
  assert.ok(face, 'centre of the top face picks a face');
  assert.equal(face.body, 0);

  const [ex, ey] = camera.project([10, 0, 20], 800, 600);
  const edge = renderer.pickEdge(ex, ey, camera, view(), 8);
  assert.ok(edge, 'a point on the top-front edge picks an edge');
  assert.equal(edge.body, 0);

  assert.equal(renderer.pickFace(2, 2, camera, view()), null, 'empty corner picks nothing');
  const point = renderer.pickSurfacePoint(cx, cy, camera);
  assert.ok(point && Math.abs(point[2] - 20) < 1e-6, 'surface point lies on the top face');

  const bounds = renderer.bounds();
  assert.deepEqual(bounds?.min, [0, 0, 0]);
  assert.deepEqual(bounds?.max, [20, 20, 20]);
});

test('cpu renderer records unsupported optional surfaces instead of pretending', () => {
  const renderer = new CpuRenderer(stubCanvas());
  renderer.setClip(null);
  assert.equal(renderer.unsupportedFeatures.size, 0, 'clearing a surface is not unsupported use');
  renderer.setDirect([{} as never]);
  assert.ok(renderer.unsupportedFeatures.has('direct objects'));
  assert.equal(renderer.backend, 'cpu');
  assert.deepEqual(renderer.frameCosts(), {});
});

test('cpu renderer (#395): frontOnly rejects occluded back edges, shaded hides unselected edges, KO status localized', () => {
  const strokedWidths: number[] = [];
  const ctx = {
    setTransform() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() { strokedWidths.push(this.lineWidth); }, arc() {}, fill() {}, fillText() {}, setLineDash() {},
    putImageData() {}, strokeStyle: '', fillStyle: '', lineWidth: 1,
    globalAlpha: 1, font: '', imageSmoothingEnabled: true,
  };
  const canvas = {
    clientWidth: 800, clientHeight: 600, width: 800, height: 600,
    getContext: () => ctx,
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
  } as unknown as HTMLCanvasElement;

  const renderer = new CpuRenderer(canvas);
  const camera = new OrbitCamera();
  // Look straight down onto the top face (Z=20) so bottom edges (Z=0) are directly occluded behind the box.
  camera.target = [10, 10, 10];
  camera.yaw = Math.PI / 4;
  camera.pitch = Math.PI / 5;
  camera.distance = 80;
  renderer.setBodies([boxBody()]);
  renderer.setState(view());
  renderer.render(camera, view());

  // The far bottom corner (0, 20, 0) / edge (0,20,0)-(0,0,0) or (0,20,0)-(20,20,0) lies behind the solid box.
  // Pick its midpoint directly through the box with frontOnly=true: occluded back edge must be rejected.
  const farBackMid: [number, number, number] = [0, 10, 0];
  const [bx, by] = camera.project(farBackMid, 800, 600);
  const frontOnlyHit = renderer.pickEdge(bx, by, camera, view(), 8, true);
  // If any edge hits under frontOnly=true, it cannot be the occluded back-bottom edge (index 3: [0,20,0]-[0,0,0]).
  if (frontOnlyHit) {
    assert.notEqual(frontOnlyHit.edge, 3, 'frontOnly=true must not pick occluded back-bottom edge through front face');
  }

  // Visible front-top edge (index 4: [0,0,20]-[20,0,20]) must still pick cleanly under frontOnly=true!
  const [fx, fy] = camera.project([10, 0, 20], 800, 600);
  const frontVisible = renderer.pickEdge(fx, fy, camera, view(), 8, true);
  assert.ok(frontVisible, 'visible front-top edge picks cleanly under frontOnly=true');

  // Shaded mode hides unselected edges while keeping selected edges visible.
  strokedWidths.length = 0;
  (renderer as unknown as { displayMode: string }).displayMode = 'shaded';
  renderer.render(camera, { ...view(), selectedEdges: [{ body: 0, edge: 4 }] });
  const selectedStrokes = strokedWidths.filter(w => w === 2.5);
  assert.ok(selectedStrokes.length >= 1, 'shaded mode still strokes selected edges');

  // Unsupported mode (e.g. technical) returns localized KO fallback when KO locale is active.
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: { getItem: (k: string) => (k === 'barocss.studio.locale.v1' ? 'ko' : null) },
  };
  try {
    renderer.setState({ ...view(), displayMode: 'technical' });
    const status = renderer.getDisplayModeStatus();
    assert.equal(status.supported, false);
    assert.match(status.reason ?? '', /CPU 렌더러/);
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
});

test('cpu renderer (#402): wireframe draws edges without triangle fill, hidden-lines-removed & hidden-lines-dashed honor depth occlusion', () => {
  let lastImg: ImageData | null = null;
  let dashedCalls = 0;
  let totalEdgeStrokes = 0;
  const ctx = {
    setTransform() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() { totalEdgeStrokes += 1; }, arc() {}, fill() {}, fillText() {},
    setLineDash(seg: number[]) { if (seg.length > 0) dashedCalls += 1; },
    putImageData(img: ImageData) { lastImg = img; }, strokeStyle: '', fillStyle: '', lineWidth: 1,
    globalAlpha: 1, font: '', imageSmoothingEnabled: true,
  };
  const canvas = {
    clientWidth: 800, clientHeight: 600, width: 800, height: 600,
    getContext: () => ctx,
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
  } as unknown as HTMLCanvasElement;
  const prevCreate = (globalThis.document as { createElement: () => unknown }).createElement;
  (globalThis.document as { createElement: () => unknown }).createElement = () => canvas;
  try {
    const renderer = new CpuRenderer(canvas);
    const camera = new OrbitCamera();
    camera.fit([0, 0, 0], [20, 20, 20]);
    renderer.setBodies([boxBody()]);

    // 1. Wireframe: supported=true, draws edges WITHOUT rasterizing shaded/fill triangles (depth buffer stays all Infinity)
    renderer.setState({ ...view(), displayMode: 'wireframe' });
    assert.equal(renderer.getDisplayModeStatus().supported, true);
    totalEdgeStrokes = 0;
    renderer.render(camera, { ...view(), displayMode: 'wireframe' });
    const wireDepth = (renderer as unknown as { depth: Float32Array }).depth;
    assert.equal(wireDepth.every(z => z === Infinity), true, '#402: wireframe must NOT fill triangles into depth buffer');
    assert.ok(totalEdgeStrokes >= 12, '#402: wireframe draws all box edges');

    // 2. Hidden lines removed: supported=true, fills depth buffer and hides occluded rear edges
    renderer.setState({ ...view(), displayMode: 'hidden-lines-removed' });
    assert.equal(renderer.getDisplayModeStatus().supported, true);
    totalEdgeStrokes = 0;
    renderer.render(camera, { ...view(), displayMode: 'hidden-lines-removed' });
    const hlrDepth = (renderer as unknown as { depth: Float32Array }).depth;
    assert.ok(hlrDepth.some(z => z < Infinity), '#402: hidden-lines-removed populates depth buffer for occlusion');
    assert.ok(lastImg !== null);

    // 3. Hidden lines dashed: supported=true, strokes occluded rear edges with dash pattern
    dashedCalls = 0;
    renderer.setState({ ...view(), displayMode: 'hidden-lines-dashed' });
    assert.equal(renderer.getDisplayModeStatus().supported, true);
    renderer.render(camera, { ...view(), displayMode: 'hidden-lines-dashed' });
    assert.ok(dashedCalls > 0, '#402: hidden-lines-dashed draws occluded rear edges with dashed stroke');
  } finally {
    (globalThis.document as { createElement: () => unknown }).createElement = prevCreate;
  }
});

test('cpu renderer (#403): edgeOfSegment 2-per-segment stride & default frontOnly depth occlusion match real Bracket-01 mesh', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');
  const body = ev.bodies[0];
  assert.equal(body.mesh.edgeOfSegment.length, (body.mesh.edgeLines.length / 6) * 2, 'Bracket-01 uses 2 edgeOfSegment entries per segment');

  const canvas = stubCanvas(800, 600);
  const renderer = new CpuRenderer(canvas);
  const camera = new OrbitCamera();
  camera.fit(body.mesh.bounds.min, body.mesh.bounds.max);
  renderer.setBodies([body]);
  renderer.setState({ ...view(), displayMode: 'shaded-with-edges' });
  renderer.render(camera, { ...view(), displayMode: 'shaded-with-edges' });

  // Pick a front-most visible edge segment from the second half of edgeLines (where s/6 would have been WRONG without 2x stride!)
  const lines = body.mesh.edgeLines;
  const edgeOf = body.mesh.edgeOfSegment;
  let checkedValid = 0;
  for (let seg = Math.floor((lines.length / 6) / 2); seg < lines.length / 6; seg++) {
    const s = seg * 6;
    const expectedEdge = Math.round(edgeOf[seg * 2]);
    const wrongEdge = Math.round(edgeOf[seg]);
    if (expectedEdge === wrongEdge) continue;
    const mid: [number, number, number] = [
      (lines[s] + lines[s + 3]) / 2,
      (lines[s + 1] + lines[s + 4]) / 2,
      (lines[s + 2] + lines[s + 5]) / 2,
    ];
    const [sx, sy] = camera.project(mid, 800, 600);
    if (sx < 10 || sx > 790 || sy < 10 || sy > 590) continue;
    // Default pickEdge in shaded-with-edges occludes rear edges; if this segment is front-facing, it must return expectedEdge!
    const picked = renderer.pickEdge(sx, sy, camera, view(), 6);
    if (picked && picked.edge === expectedEdge) {
      checkedValid += 1;
      assert.ok(body.mesh.edges[picked.edge]?.names.length > 0, 'picked edge must resolve to a named source edge');
      break;
    }
  }
  assert.ok(checkedValid > 0, '#403: CpuRenderer.pickEdge must resolve 2x-strided edgeOfSegment indices accurately');

  // Verify default frontOnly occlusion on a unit box: omitting frontOnly in shaded-with-edges occludes rear edge 3, while wireframe picks it
  const box = boxBody();
  const boxRenderer = new CpuRenderer(stubCanvas(800, 600));
  const boxCam = new OrbitCamera();
  boxCam.target = [10, 10, 10];
  boxCam.yaw = Math.PI / 4;
  boxCam.pitch = Math.PI / 5;
  boxCam.distance = 80;
  boxRenderer.setBodies([box]);
  boxRenderer.setState({ ...view(), displayMode: 'shaded-with-edges' });
  boxRenderer.render(boxCam, { ...view(), displayMode: 'shaded-with-edges' });
  const [ox, oy] = boxCam.project([0, 10, 0], 800, 600);
  const shadedHit = boxRenderer.pickEdge(ox, oy, boxCam, view(), 8);
  assert.notEqual(shadedHit?.edge, 3, '#403: shaded-with-edges default pickEdge must occlude rear edge 3 behind solid face');
  boxRenderer.setState({ ...view(), displayMode: 'wireframe' });
  const wireHit = boxRenderer.pickEdge(ox, oy, boxCam, { ...view(), displayMode: 'wireframe' }, 8);
  assert.equal(wireHit?.edge, 3, '#403: wireframe default pickEdge allows picking rear edge 3');
});

test('cpu renderer (#411, #413, #428): open surface picks from both front & back views, x-ray is translucent, and CPU mode support matrix is exact', () => {
  // 1. CPU display mode support matrix (#413)
  assert.equal(isCpuDisplayModeSupported('shaded-with-edges'), true);
  assert.equal(isCpuDisplayModeSupported('x-ray'), true);
  assert.equal(isCpuDisplayModeSupported('wireframe'), true);
  assert.equal(isCpuDisplayModeSupported('hidden-lines-removed'), true);
  assert.equal(isCpuDisplayModeSupported('hidden-lines-dashed'), true);
  assert.equal(isCpuDisplayModeSupported('technical'), false);
  assert.equal(isCpuDisplayModeSupported('matcap-clay'), false);
  assert.equal(isCpuDisplayModeSupported('matcap-steel'), false);

  // 2. Open surface (2-segment extruded sheet) raycast picking from BOTH front AND back views (#428)
  let sheetDoc = emptyDoc();
  sheetDoc = withNode(sheetDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[-20, 0], [0, 15], [20, 0]] });
  sheetDoc = withNode(sheetDoc, { kind: 'surface-extrude', version: 1, sketch: 0, distance: 20 });
  const ev = evaluateDoc(sheetDoc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('surface-extrude eval failed');
  const sheetBody = ev.bodies[0];
  assert.equal(sheetBody.topology?.kind, 'sheet');
  assert.equal(sheetBody.mesh.faces.length, 2);

  const canvas = stubCanvas(800, 600);
  const renderer = new CpuRenderer(canvas);
  const cam = new OrbitCamera();
  renderer.setBodies([sheetBody]);
  renderer.setState({ ...view(), displayMode: 'shaded-with-edges' });

  // Test front view, back view, and 180-deg right-dragged orbit (both turntable and freeOrbit!)
  const viewpoints: Array<{ label: string; setup: () => void }> = [
    { label: 'front', setup: () => { cam.freeOrbit = false; cam.setView('front'); cam.fit(sheetBody.mesh.bounds.min, sheetBody.mesh.bounds.max); } },
    { label: 'back', setup: () => { cam.freeOrbit = false; cam.setView('back'); cam.fit(sheetBody.mesh.bounds.min, sheetBody.mesh.bounds.max); } },
    { label: 'orbit-180-turntable', setup: () => { cam.freeOrbit = false; cam.setView('front'); cam.fit(sheetBody.mesh.bounds.min, sheetBody.mesh.bounds.max); cam.orbit(Math.PI / 0.008, 0); } },
    { label: 'orbit-180-free', setup: () => { cam.freeOrbit = true; cam.setView('front'); cam.fit(sheetBody.mesh.bounds.min, sheetBody.mesh.bounds.max); cam.orbit(Math.PI / 0.008, 0); } },
  ];

  for (const vp of viewpoints) {
    vp.setup();
    renderer.render(cam, { ...view(), displayMode: 'shaded-with-edges' });
    for (let fi = 0; fi < sheetBody.mesh.faces.length; fi++) {
      const centroid = sheetBody.mesh.faces[fi].centroid;
      const [sx, sy] = cam.project(centroid, 800, 600);
      const hit = renderer.pickFace(sx, sy, cam, { ...view(), displayMode: 'shaded-with-edges' });
      assert.ok(hit, `#428 (${vp.label}): face ${fi} must pick cleanly from centroid`);
      assert.equal(hit.body, 0);
      assert.equal(hit.face, fi, `#428 (${vp.label}): expected face ${fi}, got ${hit.face}`);
      const pt = renderer.pickSurfacePoint(sx, sy, cam);
      assert.ok(pt, `#428 (${vp.label}): pickSurfacePoint must hit open surface face ${fi}`);
    }
  }

  // 3. X-Ray mode (#413): supported=true, renders translucent without populating opaque depth buffer
  renderer.setState({ ...view(), displayMode: 'x-ray' });
  assert.equal(renderer.getDisplayModeStatus().supported, true);
  assert.equal(renderer.getDisplayModeStatus().effective, 'x-ray');
  renderer.render(cam, { ...view(), displayMode: 'x-ray' });
  const xrayDepth = (renderer as unknown as { depth: Float32Array }).depth;
  assert.equal(xrayDepth.every(z => z === Infinity), true, '#413: x-ray translucent pass must not write opaque depth');
});

test('cpu renderer (#416): setSectionHatch renders section hatch segments instead of marking unsupported', () => {
  const moveTos: Array<[number, number]> = [];
  const lineTos: Array<[number, number]> = [];
  let strokeCount = 0;
  const ctx = {
    setTransform() {}, drawImage() {}, beginPath() {},
    moveTo(x: number, y: number) { moveTos.push([x, y]); },
    lineTo(x: number, y: number) { lineTos.push([x, y]); },
    stroke() { strokeCount += 1; }, arc() {}, fill() {}, fillText() {}, setLineDash() {},
    putImageData() {}, strokeStyle: '', fillStyle: '', lineWidth: 1,
    globalAlpha: 1, font: '', imageSmoothingEnabled: true,
  };
  const canvas = {
    clientWidth: 800, clientHeight: 600, width: 800, height: 600,
    getContext: () => ctx,
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
  } as unknown as HTMLCanvasElement;

  const renderer = new CpuRenderer(canvas);
  const cam = new OrbitCamera();
  cam.target = [10, 10, 10];
  cam.distance = 80;
  renderer.setBodies([boxBody()]);
  renderer.setSectionHatch([
    { body: 0, segments: new Float32Array([0, 0, 10, 20, 20, 10, 0, 10, 10, 10, 20, 10]) },
  ]);
  assert.equal(renderer.unsupportedFeatures.has('section hatch'), false, '#416: section hatch is supported on CPU backend');

  renderer.render(cam, view());
  assert.ok(strokeCount >= 1 && moveTos.length >= 2 && lineTos.length >= 2, '#416: CPU renderer must project and stroke section hatch lines');

  renderer.setSectionHatch(null);
  renderer.dispose();
});

test('cpu renderer (#456): 51.2x0x20 open surface picks directly in isometric perspective & crosses drag-box without enclosing corners', () => {
  // Exact #456 repro: open line 51.2 mm -> Surface Extrude 20 mm (planar 4-vertex open surface)
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[0, 0], [51.2, 0]] });
  doc = withNode(doc, { kind: 'surface-extrude', version: 1, sketch: 0, distance: 20 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('surface-extrude eval failed');
  const sheet = ev.bodies[0];
  assert.equal(sheet.topology?.kind, 'sheet');
  assert.equal(sheet.mesh.positions.length, 12);

  const canvas = stubCanvas(880, 900);
  const renderer = new CpuRenderer(canvas);
  const cam = new OrbitCamera();
  cam.ortho = false;
  cam.setView('iso');
  cam.fit(sheet.mesh.bounds.min, sheet.mesh.bounds.max);
  cam.aspect = 880 / 900;
  renderer.setBodies([sheet]);
  renderer.setState({ ...view(), displayMode: 'shaded-with-edges' });
  renderer.render(cam, { ...view(), displayMode: 'shaded-with-edges' });

  // 1. Direct CPU click at face centroid picks face 0 from both front isometric and rear isometric views
  const centroid = sheet.mesh.faces[0].centroid;
  const [sx, sy] = cam.project(centroid, 880, 900);
  const frontHit = renderer.pickFace(sx, sy, cam, { ...view(), displayMode: 'shaded-with-edges' });
  assert.deepEqual(frontHit, { body: 0, face: 0 }, '#456: front iso direct click must pick open surface face');
  const thickenCmd = commandById('thicken');
  assert.ok(thickenCmd);
  const thickenAvail = thickenCmd.available({
    doc,
    bodies: [sheet],
    selection: { bodies: [], faces: [frontHit], edges: [] },
  } as Parameters<typeof thickenCmd.available>[0]);
  assert.equal(thickenAvail.ok, true, '#456: picking open surface face satisfies Thicken prerequisite');

  // Rotate 180 deg to back side of open surface and verify double-sided pick
  cam.orbit(Math.PI / 0.008, 0);
  renderer.render(cam, { ...view(), displayMode: 'shaded-with-edges' });
  const [bx, by] = cam.project(centroid, 880, 900);
  const backHit = renderer.pickFace(bx, by, cam, { ...view(), displayMode: 'shaded-with-edges' });
  assert.deepEqual(backHit, { body: 0, face: 0 }, '#456: rear iso direct click must also pick open surface face');

  // 2. Perspective crossing drag-box across interior of 4-vertex open surface (WITHOUT enclosing any corner!)
  cam.setView('iso');
  cam.fit(sheet.mesh.bounds.min, sheet.mesh.bounds.max);
  cam.aspect = 880 / 900;
  const [mx, my] = cam.project(centroid, 880, 900);
  const smallBox = { left: mx - 12, right: mx + 12, top: my - 12, bottom: my + 12 };
  const anyCornerInside = [0, 3, 6, 9].some(k => {
    const q = cam.project([sheet.mesh.positions[k], sheet.mesh.positions[k + 1], sheet.mesh.positions[k + 2]], 880, 900);
    return q[0] >= smallBox.left && q[0] <= smallBox.right && q[1] >= smallBox.top && q[1] <= smallBox.bottom;
  });
  assert.equal(anyCornerInside, false, 'precondition: small crossing box encloses zero corner vertices');
  assert.equal(
    meshCrossesBox(sheet.mesh, smallBox, pt => cam.project(pt, 880, 900)),
    true,
    '#456: perspective crossing box across open surface interior must hit via meshCrossesBox',
  );
});

test('cpu renderer (#504, #506): clearing overlay points removes SubD dots & setScalarMaps renders 3D FEA stress colors', () => {
  let capturedPixels: Uint8ClampedArray | null = null;
  let arcCalls = 0;
  const ctx = {
    setTransform() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() {}, arc() { arcCalls++; }, fill() {}, fillText() {}, setLineDash() {},
    putImageData(img: { data: Uint8ClampedArray }) { capturedPixels = img.data; },
    strokeStyle: '', fillStyle: '', lineWidth: 1,
    globalAlpha: 1, font: '', imageSmoothingEnabled: true,
  };
  const canvas = {
    clientWidth: 200, clientHeight: 200, width: 200, height: 200,
    getContext: () => ctx,
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
  } as unknown as HTMLCanvasElement;
  const origCreate = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).document = { createElement: () => canvas };
  try {
    const renderer = new CpuRenderer(canvas);
    const cam = new OrbitCamera();
    cam.fit([0, 0, 0], [20, 20, 20]);
    const b = boxBody();
    renderer.setBodies([b]);

    // #504: overlay points draw when set, and disappear completely when cleared with null
    renderer.setOverlayPoints('cage:v:plain', { positions: new Float32Array([10, 10, 20]), color: [0.3, 0.6, 1], size: 5, over: true });
    renderer.render(cam, view());
    assert.ok(arcCalls >= 1, '#504 precondition: SubD control point draws when active');
    arcCalls = 0;
    renderer.setOverlayPoints('cage:v:plain', null);
    renderer.render(cam, view());
    assert.equal(arcCalls, 0, '#504: clearing overlay points must draw 0 residual control points');

    // #506: setScalarMaps renders real 3D stress colors (not unsupported stub!)
    const vertCount = b.mesh.positions.length / 3;
    const values = new Float32Array(vertCount).fill(15.8);
    renderer.setScalarMaps([{
      body: b.key,
      per: 'vertex',
      values,
      unit: 'MPa',
      range: [0, 20],
      thresholds: [],
      legend: { title: 'Von Mises Stress', stops: [[0, '#2563eb'], [10, '#22c55e'], [20, '#ef4444']] },
    }]);
    assert.equal(renderer.unsupportedFeatures.has('scalar maps'), false, '#506: scalarMaps must be supported natively on CPU renderer');
    renderer.render(cam, view());
    assert.ok(capturedPixels, '#506: raster output must exist');
    // Look for warm reddish/yellowish FEA stress pixels (R > B + 40) from value=15.8 between green & red stops
    let warmPixels = 0;
    const data = capturedPixels as unknown as Uint8ClampedArray;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > data[i + 2] + 40 && data[i] > 80) warmPixels++;
    }
    assert.ok(warmPixels > 50, `#506: expected FEA stress map warm pixels on CPU render, got ${warmPixels}`);

    // #520: setInstanceTransforms transforms placed assembly instance bounds & rendering on CPU backend
    renderer.setBodies([]);
    renderer.setInstances([{ id: 'link-a', bodies: [b] }], []);
    const bBefore = renderer.bounds();
    assert.ok(bBefore, '#520: instance bounds must exist before transform');
    const tx = new Float64Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      50, 25, 0, 1,
    ]);
    renderer.setInstanceTransforms(new Map([['link-a', tx]]));
    const bAfter = renderer.bounds();
    assert.ok(bAfter, '#520: instance bounds must exist after transform');
    assert.ok(Math.abs((bAfter.min[0] - bBefore.min[0]) - 50) < 1e-6, `#520: X translation must apply (+50), got ${bAfter.min[0] - bBefore.min[0]}`);
    assert.ok(Math.abs((bAfter.min[1] - bBefore.min[1]) - 25) < 1e-6, `#520: Y translation must apply (+25), got ${bAfter.min[1] - bBefore.min[1]}`);
  } finally {
    (globalThis as Record<string, unknown>).document = origCreate;
  }
});

test('cpu renderer (#1320): hides smooth G1 fillet tangent wires in shaded-with-edges and detects 180° curved torus-plane G1 seams', () => {
  // 1. 180° R=10 mm semicircular torus-plane G1 seam: chord midpoint [20, 16, 16] is 10 mm off the arc,
  //    while the actual arc polyline passes through [30, 16, 16] where both face normals are [0, 0, 1].
  const arcPts: [number, number, number][] = [];
  const segs: number[] = [];
  const edgeOf: number[] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const theta = -Math.PI / 2 + (Math.PI * i) / steps;
    arcPts.push([20 + 10 * Math.cos(theta), 16 + 10 * Math.sin(theta), 16]);
  }
  for (let i = 0; i < steps; i++) {
    segs.push(...arcPts[i], ...arcPts[i + 1]);
    edgeOf.push(0, 0);
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const faceOfVertex: number[] = [];
  for (const pt of arcPts) {
    // Face 0 (plane) and Face 1 (torus) vertices right along the 180° arc, both with G1 normal [0, 0, 1]
    positions.push(...pt, ...pt);
    normals.push(0, 0, 1, 0, 0, 1);
    faceOfVertex.push(0, 1);
  }
  const curvedSeamBody = {
    key: 'b1',
    mesh: {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      indices: new Uint32Array(0),
      faceOfVertex: new Int32Array(faceOfVertex),
      edgeLines: new Float32Array(segs),
      edgeOfSegment: new Int32Array(edgeOf),
      bounds: { min: [10, 6, 0], max: [30, 26, 16] },
      faces: [
        { index: 0, id: 'f0', name: 'n1.top', kind: 'plane', normal: [0, 0, 1], centroid: [15, 16, 16], area: 100 },
        { index: 1, id: 'f1', name: 'n2.fillet', kind: 'curved', normal: [0, 0, 1], centroid: [28, 16, 14], area: 80 },
      ],
      edges: [
        { index: 0, faces: [0, 1], a: [20, 6, 16], b: [20, 26, 16], straight: false, axis: null, names: ['n1.top|n2.fillet'] },
      ],
    },
  } as unknown as BodyResult;

  assert.equal(isSharpFilletableEdge(curvedSeamBody, 0), false, '180° curved G1 torus-plane seam must be classified as smooth (not sharp)');

  // 2. CpuRenderer must skip smooth G1 edges in shaded-with-edges, but draw them in wireframe or when selected/hovered.
  let strokes = 0;
  const ctx2d = {
    setTransform() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() { strokes++; }, arc() {}, fill() {}, fillText() {}, setLineDash() {},
    putImageData() {}, strokeStyle: '', fillStyle: '', lineWidth: 1,
    globalAlpha: 1, font: '', imageSmoothingEnabled: true,
  };
  const canvas = {
    clientWidth: 640, clientHeight: 480, width: 640, height: 480,
    getContext: () => ctx2d,
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
  } as unknown as HTMLCanvasElement;
  const renderer = new CpuRenderer(canvas);
  const cam = new OrbitCamera();
  cam.target = [20, 16, 16];
  cam.distance = 80;
  renderer.setBodies([curvedSeamBody]);

  strokes = 0;
  renderer.render(cam, { ...view(), displayMode: 'shaded-with-edges' });
  const shadedStrokes = strokes;

  strokes = 0;
  renderer.render(cam, { ...view(), displayMode: 'wireframe' });
  const wireframeStrokes = strokes;

  strokes = 0;
  renderer.render(cam, { ...view(), displayMode: 'shaded-with-edges', hoverEdge: { body: 0, edge: 0 } });
  const hoverStrokes = strokes;

  assert.ok(wireframeStrokes >= shadedStrokes + steps, `wireframe must render all ${steps} smooth seam segments (shaded=${shadedStrokes}, wireframe=${wireframeStrokes})`);
  assert.ok(hoverStrokes >= shadedStrokes + steps, `hovering smooth seam must reveal its ${steps} segments (shaded=${shadedStrokes}, hover=${hoverStrokes})`);
  renderer.dispose();
});

test('cpu renderer (#1458): setRender applies material baseColor, opacity translucency, and per-face Render overrides', () => {
  const evalBox = evaluateDoc(starterDoc(), 1);
  assert.equal(evalBox.ok, true);
  if (!evalBox.ok) throw new Error('starterDoc eval failed');
  const box = evalBox.bodies[0];
  let capturedImage: ImageData | null = null;
  const offscreenCtx = {
    putImageData(img: ImageData) { capturedImage = img; },
  };
  const origCreateElement = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => offscreenCtx }),
  };
  try {
    const renderer = new CpuRenderer(stubCanvas(200, 200));
    const cam = new OrbitCamera();
    cam.fit(box.mesh.bounds.min, box.mesh.bounds.max);
    renderer.setBodies([box]);

    // 1. Default clay render
    renderer.render(cam, view());
    assert.ok(capturedImage);
    const defaultPx = new Uint8ClampedArray((capturedImage as ImageData).data);

    // 2. Apply Black Anodized (#1c1f24, opacity 1) via setRender -> pixels must visibly darken
    renderer.setRender({
      defaultAppearance: { color: '#1c1f24', metallic: 0.85, roughness: 0.35, opacity: 1 },
      appearances: {},
      lights: [],
      environment: { kind: 'studio', exposure: 1, rotation: 0, background: 'gradient' },
    } as never);
    assert.equal(renderer.unsupportedFeatures.has('render workspace look'), false);
    renderer.render(cam, view());
    const darkPx = new Uint8ClampedArray((capturedImage as ImageData).data);
    let diffCount = 0;
    for (let i = 0; i < defaultPx.length; i += 4) {
      if (Math.abs(defaultPx[i] - darkPx[i]) + Math.abs(defaultPx[i + 1] - darkPx[i + 1]) + Math.abs(defaultPx[i + 2] - darkPx[i + 2]) > 25) {
        diffCount++;
      }
    }
    assert.ok(diffCount > 50, `Black Anodized material must visibly change CPU viewport pixels (changed=${diffCount})`);

    // 3. Apply Clear Acrylic (opacity 0.35) -> must render translucent (depth buffer stays Infinity for translucent pass)
    renderer.setRender({
      defaultAppearance: { color: '#dbeafe', metallic: 0, roughness: 0.08, opacity: 0.35 },
      appearances: {},
      lights: [],
      environment: { kind: 'studio', exposure: 1, rotation: 0, background: 'gradient' },
    } as never);
    renderer.render(cam, view());
    const acrylicDepth = (renderer as unknown as { depth: Float32Array }).depth;
    assert.equal(acrylicDepth.every(z => z === Infinity), true, 'Clear Acrylic (opacity 0.35) must render as translucent in CPU viewport');

    // 4. Per-face Render override (`face:<bodyKey>:<faceName>`) changes pixels vs body default
    const visibleFace = box.mesh.faces.find(f => f.normal && f.normal[2] > 0.9) ?? box.mesh.faces[0];
    assert.ok(visibleFace?.name);
    renderer.setRender({
      defaultAppearance: { color: '#1c1f24', metallic: 0.85, roughness: 0.35, opacity: 1 },
      appearances: {
        [`face:${box.key}:${visibleFace.name}`]: { color: '#ff2020', metallic: 0, roughness: 0.5, opacity: 1 },
      },
      lights: [],
      environment: { kind: 'studio', exposure: 1, rotation: 0, background: 'gradient' },
    } as never);
    renderer.render(cam, view());
    const faceOverridePx = new Uint8ClampedArray((capturedImage as ImageData).data);
    let redFacePixels = 0;
    for (let i = 0; i < faceOverridePx.length; i += 4) {
      if (faceOverridePx[i] > 80 && faceOverridePx[i] > faceOverridePx[i + 1] * 2 && faceOverridePx[i] > faceOverridePx[i + 2] * 2) {
        redFacePixels++;
      }
    }
    assert.ok(redFacePixels > 20, `per-face Render override must visibly tint target face in CPU viewport (redPixels=${redFacePixels})`);
    renderer.dispose();
  } finally {
    (globalThis as { document?: unknown }).document = origCreateElement;
  }
});

test('CPU Curvature Analysis differentiates Mean H, Gaussian K, Max κ₁, and Min κ₂ for cylinders vs spheres', () => {
  const world: [[number, number, number], [number, number, number], [number, number, number]] = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
  ];
  const cylFace = { kind: 'curved', radius: 4, exact: { kind: 'cylinder', r: 4 } };
  const sphereFace = { kind: 'curved', radius: 10, exact: { kind: 'sphere', r: 10 } };
  const planeFace = { kind: 'plane', exact: { kind: 'plane' } };

  // Cylinder Ø8 (R=4): κ₁ = 0.25, κ₂ = 0 => Gaussian K = 0 and Min κ₂ = 0 (blue), Mean H = 0.125, Max κ₁ = 0.25.
  assert.equal(computeCpuCurvatureNorm(cylFace, undefined, [0, 1, 2], world, [0, 0, 1], 'gaussian', 1), 0);
  assert.equal(computeCpuCurvatureNorm(cylFace, undefined, [0, 1, 2], world, [0, 0, 1], 'min', 1), 0);
  assert.ok(computeCpuCurvatureNorm(cylFace, undefined, [0, 1, 2], world, [0, 0, 1], 'mean', 1) > 0.5);
  assert.equal(computeCpuCurvatureNorm(cylFace, undefined, [0, 1, 2], world, [0, 0, 1], 'max', 1), 1);

  // Sphere Ø20 (R=10): κ₁ = κ₂ = 0.1 => Gaussian K = 0.01 > 0, Min κ₂ = 0.1 > 0.
  assert.ok(computeCpuCurvatureNorm(sphereFace, undefined, [0, 1, 2], world, [0, 0, 1], 'gaussian', 1) > 0.2);
  assert.ok(computeCpuCurvatureNorm(sphereFace, undefined, [0, 1, 2], world, [0, 0, 1], 'min', 1) >= 0.49);

  // Plane: all 4 modes = 0.
  for (const metric of ['mean', 'gaussian', 'max', 'min']) {
    assert.equal(computeCpuCurvatureNorm(planeFace, undefined, [0, 1, 2], world, [0, 0, 1], metric, 1), 0);
  }
});

test('isPointClippedBySection clips points on the cut-away side of section planes and respects cutout/exclusions', () => {
  const yClip = { planes: [{ normal: [0, 1, 0] as [number, number, number], offset: 16 }], bodies: true, hatch: null, cutout: false };
  assert.equal(isPointClippedBySection(yClip, 32, 10, 8, false), true, 'point at Y=10 (<16) must be clipped away');
  assert.equal(isPointClippedBySection(yClip, 32, 18, 4, false), false, 'interior hole wall point at Y=18 (>=16) must remain pickable');

  const excludedInstClip = { ...yClip, excludedInstances: ['inst-1'] };
  assert.equal(isPointClippedBySection(excludedInstClip, 32, 10, 8, true, 'inst-1'), false, 'excluded instance must not be clipped');
  assert.equal(isPointClippedBySection(excludedInstClip, 32, 10, 8, true, 'inst-2'), true, 'non-excluded instance must be clipped');
});

test('cpu renderer (#1754): section hatch lines are Z-buffer depth-tested so occluded cut caps never bleed onto uncut outer walls', () => {
  // 80x60x30 box; camera looks straight at the uncut front wall (Y = 0) from Y = -180.
  // A hatch segment lying on the rear/hidden cut plane Y = 30 (behind the solid Y in [0, 30])
  // MUST be 100% occluded by the Z-buffer, whereas a hatch segment on the visible front plane Y = 0
  // MUST be stroked.
  const ev = evaluateDoc(rectanglePart(80, 60, 30), 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('box eval failed');
  const solid = ev.bodies[0]!;

  const makeSpyCanvas = () => {
    const hatchStrokes: Array<[number, number, number, number]> = [];
    let currentStyle = '';
    let lastMove: [number, number] | null = null;
    const ctx = {
      setTransform() {}, drawImage() {}, beginPath() { lastMove = null; },
      moveTo(x: number, y: number) { lastMove = [x, y]; },
      lineTo(x: number, y: number) {
        if (lastMove && currentStyle.includes('125,180,255')) {
          hatchStrokes.push([lastMove[0], lastMove[1], x, y]);
        }
        lastMove = [x, y];
      },
      stroke() {}, arc() {}, fill() {}, fillText() {}, setLineDash() {},
      putImageData() {},
      get strokeStyle() { return currentStyle; },
      set strokeStyle(v: string) { currentStyle = v; },
      fillStyle: '', lineWidth: 1, globalAlpha: 1, font: '', imageSmoothingEnabled: true,
    };
    const canvas = {
      clientWidth: 640, clientHeight: 480, width: 640, height: 480,
      getContext: () => ctx,
      toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
    } as unknown as HTMLCanvasElement;
    return { canvas, hatchStrokes };
  };

  // Camera looking from -Y toward +Y directly at the uncut Y = 0 front wall.
  const cam = new OrbitCamera();
  cam.target = [40, 30, 15];
  cam.distance = 220;
  cam.yaw = -Math.PI / 2;
  cam.pitch = 0.08;
  cam.aspect = 640 / 480;

  // Case 1: Hatch lines on Y = 30 (occluded behind the uncut front face Y = 0) -> 0 strokes!
  const occluded = makeSpyCanvas();
  const r1 = new CpuRenderer(occluded.canvas);
  r1.setBodies([solid]);
  r1.setSectionHatch([
    { body: 0, segments: new Float32Array([10, 30, 5, 70, 30, 25, 20, 30, 2, 60, 30, 28]) },
  ]);
  r1.render(cam, { ...view(), displayMode: 'shaded' });
  assert.equal(occluded.hatchStrokes.length, 0, '#1754: hatch behind uncut outer wall must be occluded by Z-buffer');
  r1.dispose();

  // Case 2: Hatch lines on the visible front plane Y = 0 -> stroked cleanly!
  const visible = makeSpyCanvas();
  const r2 = new CpuRenderer(visible.canvas);
  r2.setBodies([solid]);
  r2.setSectionHatch([
    { body: 0, segments: new Float32Array([10, 0, 5, 70, 0, 25, 20, 0, 2, 60, 0, 28]) },
  ]);
  r2.render(cam, { ...view(), displayMode: 'shaded' });
  assert.ok(visible.hatchStrokes.length >= 2, '#1754: hatch on visible cut plane must render');
  r2.dispose();
});

test('computeCpuCurvatureNorm (#1755): supports Radius R mode alongside mean/gaussian/max/min', () => {
  const world: readonly [[number, number, number], [number, number, number], [number, number, number]] = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0],
  ];
  const planeFace = { kind: 'plane', exact: { kind: 'plane' } };
  const r6Fillet = { kind: 'curved', radius: 6, exact: { kind: 'cylinder', r: 6 } };
  const r2Fillet = { kind: 'curved', radius: 2, exact: { kind: 'cylinder', r: 2 } };
  assert.equal(computeCpuCurvatureNorm(planeFace, undefined, [0, 1, 2], world, [0, 0, 1], 'radius', 1), 0);
  const n6 = computeCpuCurvatureNorm(r6Fillet, undefined, [0, 1, 2], world, [0, 0, 1], 'radius', 1);
  const n2 = computeCpuCurvatureNorm(r2Fillet, undefined, [0, 1, 2], world, [0, 0, 1], 'radius', 1);
  assert.ok(n6 > 0.7 && n6 < 0.9, `expected R6 fillet radius norm ~0.833, got ${n6}`);
  assert.equal(n2, 1, 'tighter R2 fillet must saturate radius colormap');
});

test('cpu renderer (#1887): ortho Bottom-front-right uses linear depth so front/bottom outer walls never punch through or clip behind eye', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');
  const body = ev.bodies[0];

  const canvas = stubCanvas(400, 300);
  const renderer = new CpuRenderer(canvas);
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [32, 16, 4];
  cam.distance = 80;
  // Bottom front right isometric direction: [1, -1, -1] / sqrt(3)
  const inv = 1 / Math.sqrt(3);
  const { yaw, pitch } = OrbitCamera.resolveLookFromAngles([inv, -inv, -inv]);
  cam.yaw = yaw;
  cam.pitch = pitch;

  renderer.setBodies([body]);
  renderer.setState({ ...view(), displayMode: 'shaded-with-edges' });
  renderer.render(cam, { ...view(), displayMode: 'shaded-with-edges' });

  const depth = (renderer as unknown as { depth: Float32Array }).depth;
  const { eye, forward } = cam.basis();
  // Project a solid point on the visible bottom face (20, 16, 0) away from the center Ø8 hole at (32, 16):
  // In Bottom-front-right view, bottom face (z=0) is in front of top face (z=8).
  const [sx, sy] = cam.project([20, 16, 0], 400, 300);
  const expectedFrontZ = (20 - eye[0]) * forward[0] + (16 - eye[1]) * forward[1] + (0 - eye[2]) * forward[2];
  const rx = Math.round(sx);
  const ry = Math.round(sy);
  const bufZ = depth[ry * 400 + rx];
  assert.ok(Number.isFinite(bufZ), '#1887: bottom face pixel must be rasterized in ortho Bottom-front-right');
  assert.ok(
    Math.abs(bufZ - expectedFrontZ) < 1.0,
    `#1887: ortho Z-buffer must match true linear front-face depth (${expectedFrontZ.toFixed(2)}), got ${bufZ.toFixed(2)}`,
  );

  // Also test close zoom in ortho where front vertices lie behind nominal eye (z <= 0): must NOT drop triangles!
  cam.distance = 12;
  renderer.render(cam, { ...view(), displayMode: 'shaded-with-edges' });
  const closeDepth = (renderer as unknown as { depth: Float32Array }).depth;
  const closeZ = closeDepth[ry * 400 + rx];
  assert.ok(Number.isFinite(closeZ), '#1887: zoomed-in ortho view with z <= 0 vertices must not near-clip solid walls');
});
