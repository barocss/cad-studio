// Regression test for #710: CPU software renderer renders Zebra reflection stripes
// and restores normal shading when turned off.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { BodyResult } from '@barocss/cad-model/engine';
import { OrbitCamera } from '../src/viewport/camera';
import { CpuRenderer } from '../src/viewport/cpuRenderer';
import type { ViewState } from '../src/viewport/viewportSceneShared';

(globalThis as Record<string, unknown>).ImageData = class {
  data: Uint8ClampedArray;
  constructor(public width: number, public height: number) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
};

function cylinderBody(radius = 12, height = 24, segs = 32): BodyResult {
  const positions: number[] = [];
  const normals: number[] = [];
  const faceOfVertex: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const nx = Math.cos(a), ny = Math.sin(a);
    positions.push(nx * radius, ny * radius, 0, nx * radius, ny * radius, height);
    normals.push(nx, ny, 0, nx, ny, 0);
    faceOfVertex.push(0, 0);
    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 2, b + 3, b, b + 3, b + 1);
    }
  }
  return {
    key: 'cyl0',
    family: 'curved',
    volume: Math.PI * radius * radius * height,
    mass: null,
    mesh: {
      positions: new Float64Array(positions),
      normals: new Float32Array(normals),
      faceOfVertex: new Float32Array(faceOfVertex),
      indices: new Uint32Array(indices),
      faces: [],
      edgeLines: new Float64Array(),
      edgeOfSegment: new Float32Array(),
      edges: [],
      bounds: { min: [-radius, -radius, 0], max: [radius, radius, height] },
    },
  } as unknown as BodyResult;
}

const baseView = (): ViewState => ({
  hoverFace: null,
  hoverEdge: null,
  selectedFaces: [],
  selectedEdges: [],
  selectedBodies: [],
  offsets: new Map(),
  ghostBodies: new Set(),
});

function diffPixels(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) changed++;
  }
  return changed;
}

test('cpu renderer (#710): setAnalysis zebra renders high-contrast stripes, honors axis/stripeCount/contrast, and restores shading on null', () => {
  let captured: Uint8ClampedArray | null = null;
  const ctx = {
    setTransform() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() {}, arc() {}, fill() {}, fillText() {}, setLineDash() {},
    putImageData(img: { data: Uint8ClampedArray }) { captured = new Uint8ClampedArray(img.data); },
    strokeStyle: '', fillStyle: '', lineWidth: 1,
    globalAlpha: 1, font: '', imageSmoothingEnabled: true,
  };
  const canvas = {
    clientWidth: 200, clientHeight: 200, width: 200, height: 200,
    getContext: () => ctx,
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'])),
  } as unknown as HTMLCanvasElement;

  const prevDoc = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).document = { createElement: () => canvas };
  try {
    const renderer = new CpuRenderer(canvas);
    const cam = new OrbitCamera();
    cam.fit([-12, -12, 0], [12, 12, 24]);
    renderer.setBodies([cylinderBody()]);

    // 1. Baseline normal clay shading
    renderer.render(cam, baseView());
    assert.ok(captured);
    const normalPx = captured as Uint8ClampedArray;

    // 2. Enable Zebra stripes (object options)
    renderer.setAnalysis({ kind: 'zebra', axis: 'horizontal', stripeCount: 12, contrast: 1 });
    assert.equal(renderer.unsupportedFeatures.has('surface analysis'), false, '#710: zebra must not be marked unsupported on CPU');
    renderer.render(cam, baseView());
    const zebraHorizPx = captured as Uint8ClampedArray;
    assert.ok(diffPixels(normalPx, zebraHorizPx) > 500, '#710: zebra overlay must visibly alter body pixels');

    // Verify high-contrast dark and bright grayscale stripe bands on the body
    const depth = (renderer as unknown as { depth: Float32Array }).depth;
    let darkStripes = 0;
    let brightStripes = 0;
    for (let i = 0; i < depth.length; i++) {
      if (depth[i] === Infinity) continue;
      const o = i * 4;
      assert.equal(zebraHorizPx[o], zebraHorizPx[o + 1]);
      assert.equal(zebraHorizPx[o + 1], zebraHorizPx[o + 2]);
      if (zebraHorizPx[o] <= 20) darkStripes++;
      if (zebraHorizPx[o] >= 235) brightStripes++;
    }
    assert.ok(darkStripes > 100 && brightStripes > 100, `#710: expected both dark (${darkStripes}) and bright (${brightStripes}) zebra stripes`);

    // 3. Axis & stripeCount changes alter the rendered stripe pattern
    renderer.setAnalysis({ kind: 'zebra', axis: 'vertical', stripeCount: 12, contrast: 1 });
    renderer.render(cam, baseView());
    const zebraVertPx = captured as Uint8ClampedArray;
    assert.ok(diffPixels(zebraHorizPx, zebraVertPx) > 200, '#710: switching zebra axis must update stripe orientation');

    renderer.setAnalysis({ kind: 'zebra', axis: 'vertical', stripeCount: 24, contrast: 1 });
    renderer.render(cam, baseView());
    const zebraFinePx = captured as Uint8ClampedArray;
    assert.ok(diffPixels(zebraVertPx, zebraFinePx) > 200, '#710: changing stripeCount must update stripe density');

    // 4. Turning Zebra off restores exact baseline normal shading
    renderer.setAnalysis(null);
    renderer.render(cam, baseView());
    const restoredPx = captured as Uint8ClampedArray;
    assert.equal(diffPixels(normalPx, restoredPx), 0, '#710: turning zebra off must restore normal shading');
  } finally {
    if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
    else (globalThis as Record<string, unknown>).document = prevDoc;
  }
});
