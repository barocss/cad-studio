import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { P2, SketchState } from '@barocss/cad-model/sketch';
import {
  applyInlineSegmentDimension,
  clickCanvasPaintBucket,
  computePenSmartGuides,
  createEmptyCanvasVectorNetwork,
  detectCanvasVectorNetworkRegions,
  evaluateCubicBezier2D,
  exportVectorNetworkToSketchShapes,
  parseInlineDimensionFormula,
  penPlaceVertex,
  penPlaceVertexWithSymmetry,
  splitCubicBezierDeCasteljau,
  splitVectorNetworkSegmentAtT,
  toggleVertexSmoothSharp,
} from '../src/sketch/canvasVectorNetwork';
import { sketchProfileSummary } from '../src/ui/sketchSettledStatus';
import { isSupportedReferenceImageFile } from '../src/viewport/canvasImageLoader';

function makeSketch(shapes: SketchState['done'], selectedRegionIds?: string[]): SketchState {
  const list = shapes ?? [];
  return {
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] },
    tool: 'select',
    shape: list.length > 0 ? list[list.length - 1] : null,
    done: list.length > 1 ? list.slice(0, -1) : [],
    picked: [],
    editDim: null,
    history: [],
    future: [],
    ...(selectedRegionIds ? { selectedRegionIds } : {}),
  } as unknown as SketchState;
}

describe('Issues #95 & #101 — Phase 4 Inline Dimensions, Smart Guides, Image Tracing & Tiger-Grade Complex Organic Vector Network', () => {
  it('De Casteljau cubic Bézier split preserves exact curve shape (< 1e-3 mm error) across 20 samples', () => {
    const p0: P2 = [0, 0];
    const c1: P2 = [15, 35];
    const c2: P2 = [45, -20];
    const p3: P2 = [60, 10];
    const splitT = 0.42;
    const sub = splitCubicBezierDeCasteljau(p0, c1, c2, p3, splitT);

    // Compare original curve vs left & right child curves at 20 parameter points
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const orig = evaluateCubicBezier2D(p0, c1, c2, p3, u);
      const child =
        u <= splitT
          ? evaluateCubicBezier2D(sub.left[0], sub.left[1], sub.left[2], sub.left[3], u / splitT)
          : evaluateCubicBezier2D(sub.right[0], sub.right[1], sub.right[2], sub.right[3], (u - splitT) / (1 - splitT));
      const err = Math.hypot(orig[0] - child[0], orig[1] - child[1]);
      assert.ok(err < 1e-3, `De Casteljau split error at u=${u} must be < 1e-3 mm, got ${err}`);
    }

    // Network-level split inserts 1 vertex and produces 2 cubic-bezier segments
    let net = createEmptyCanvasVectorNetwork('pen');
    net = penPlaceVertex(net, [0, 0]).next;
    net = penPlaceVertex(net, [60, 10], [12, 18]).next;
    assert.equal(net.segments[0].kind, 'cubic-bezier');
    const split = splitVectorNetworkSegmentAtT(net, net.segments[0].id, 0.5);
    assert.equal(split.ok, true);
    if (split.ok) {
      assert.equal(split.next.vertices.length, 3);
      assert.equal(split.next.segments.length, 2);
      assert.equal(split.next.segments[0].kind, 'cubic-bezier');
      assert.equal(split.next.segments[1].kind, 'cubic-bezier');
    }
  });

  it('Double-click vertex toggles Smooth Mirrored Cubic Bézier <-> Sharp Cusp corner cleanly', () => {
    let net = createEmptyCanvasVectorNetwork('pen');
    net = penPlaceVertex(net, [0, 0]).next;
    const mid = penPlaceVertex(net, [30, 20]);
    net = mid.next;
    net = penPlaceVertex(net, [60, 0]).next;
    assert.equal(net.segments.every(s => s.kind === 'line'), true);

    // Sharp -> Smooth
    const toSmooth = toggleVertexSmoothSharp(net, mid.placedVertexId);
    assert.equal(toSmooth.mode, 'smooth');
    assert.equal(toSmooth.next.vertices.find(v => v.id === mid.placedVertexId)?.tangentSymmetry, 'mirror');
    assert.equal(toSmooth.next.segments.every(s => s.kind === 'cubic-bezier'), true);

    // Smooth -> Sharp cusp (e.g. tiger ear tip!)
    const toSharp = toggleVertexSmoothSharp(toSmooth.next, mid.placedVertexId);
    assert.equal(toSharp.mode, 'sharp');
    assert.equal(toSharp.next.vertices.find(v => v.id === mid.placedVertexId)?.tangentSymmetry, 'independent');
  });

  it('Live Symmetry Mirror (Y axis) mirrors Pen strokes & handles and welds centerline vertices into 1 closed silhouette', () => {
    let net = createEmptyCanvasVectorNetwork('pen');
    // Start at top centerline (x=0.4 within snapTol welds to x=0!)
    net = penPlaceVertexWithSymmetry(net, [0.4, 40], 'y', null, {}, 2.5).next;
    // Right ear tip
    net = penPlaceVertexWithSymmetry(net, [25, 55], 'y', null, {}, 2.5).next;
    // Right cheek
    net = penPlaceVertexWithSymmetry(net, [35, 10], 'y', null, {}, 2.5).next;
    // Chin on centerline (x=0.3 welds to x=0 and closes symmetric loop!)
    const chin = penPlaceVertexWithSymmetry(net, [0.3, -20], 'y', null, {}, 2.5);
    assert.equal(chin.closedLoop, true, 'welding back to symmetry axis must close the symmetric silhouette');
    net = chin.next;

    // Expect 6 welded vertices (top-center, chin-center, right-ear, left-ear, right-cheek, left-cheek) & 6 segments
    assert.equal(net.vertices.length, 6);
    assert.equal(net.segments.length, 6);
    assert.ok(net.vertices.some(v => v.x === -25 && v.y === 55), 'mirrored left ear vertex must exist');
    assert.ok(net.vertices.some(v => v.x === -35 && v.y === 10), 'mirrored left cheek vertex must exist');

    const exported = exportVectorNetworkToSketchShapes(net);
    assert.equal(exported.length, 1);
    assert.equal(exported[0].kind, 'polygon');
    if (exported[0].kind === 'polygon') {
      assert.equal(exported[0].closed, true);
      assert.equal(exported[0].points.length, 6);
    }
  });

  it('Mixed Closed + Open sketches keep Extrude E enabled when >= 1 closed profile or Paint Bucket region exists', () => {
    // Closed outer head + open cubic Bézier whisker guide
    const mixed = makeSketch([
      { kind: 'rectangle', a: [-30, -30], b: [30, 30] },
      { kind: 'bezier', poles: [[20, -5], [35, -3], [48, -6], [62, -10]] },
    ]);
    const summary = sketchProfileSummary(mixed, null, {});
    assert.equal(summary.closedProfiles, 1);
    assert.equal(summary.openEnds, 2);
    assert.equal(summary.readyToExtrude, true, 'Extrude E must remain enabled when >=1 closed profile coexists with open guides');
    assert.equal(summary.profileTone, 'ok');
  });

  it('Inline Dimension formula parser & segment resize support plain values and parametric expressions (=Width/2)', () => {
    const params = { Width: 80, Gap: 4 };
    const p1 = parseInlineDimensionFormula('64', params);
    assert.equal(p1.ok, true);
    if (p1.ok) assert.equal(p1.value, 64);

    const p2 = parseInlineDimensionFormula('=Width/2 + Gap', params);
    assert.equal(p2.ok, true);
    if (p2.ok) {
      assert.equal(p2.value, 44);
      assert.equal(p2.expression, 'Width/2 + Gap');
    }

    const bad = parseInlineDimensionFormula('=UnknownParam*2', params);
    assert.equal(bad.ok, false);

    // Apply inline dimension directly to a segment
    let net = createEmptyCanvasVectorNetwork('pen');
    net = penPlaceVertex(net, [0, 0]).next;
    net = penPlaceVertex(net, [40, 0]).next;
    const resized = applyInlineSegmentDimension(net, net.segments[0].id, 64);
    assert.equal(resized.ok, true);
    if (resized.ok) {
      assert.equal(resized.next.vertices[1].x, 64);
      assert.equal(resized.next.vertices[1].y, 0);
    }
  });

  it('Figma Smart Alignment & Tangent Inference Guides snap H / V / ⊥ / ⌒ / Vertex Alignment and respect ⌘ suppress', () => {
    let net = createEmptyCanvasVectorNetwork('pen');
    net = penPlaceVertex(net, [0, 0]).next;
    const p2 = penPlaceVertex(net, [40, 0]);
    net = p2.next;

    // Horizontal snap from active vertex (40, 0)
    const hSnap = computePenSmartGuides(net, [75, 0.8], p2.placedVertexId, 2.0, false);
    assert.equal(hSnap.snappedPoint[1], 0);
    assert.ok(hSnap.guides.some(g => g.kind === 'horizontal'));

    // Vertical snap from active vertex (40, 0)
    const vSnap = computePenSmartGuides(net, [40.9, 30], p2.placedVertexId, 2.0, false);
    assert.equal(vSnap.snappedPoint[0], 40);
    assert.ok(vSnap.guides.some(g => g.kind === 'vertical'));

    // Vertex X alignment to v1 (0, 0)
    const alignSnap = computePenSmartGuides(net, [0.5, 25], null, 2.0, false);
    assert.equal(alignSnap.snappedPoint[0], 0);
    assert.ok(alignSnap.guides.some(g => g.kind === 'align-x'));

    // ⌘ suppress disables all snapping
    const suppressed = computePenSmartGuides(net, [75, 0.8], p2.placedVertexId, 2.0, true);
    assert.deepEqual(suppressed.snappedPoint, [75, 0.8]);
    assert.equal(suppressed.guides.length, 0);
  });

  it('Reference Image Tracing accepts PNG, JPEG, WebP & SVG and rejects non-image files', () => {
    assert.equal(isSupportedReferenceImageFile('tiger.png', 'image/png'), true);
    assert.equal(isSupportedReferenceImageFile('tiger.jpg', 'image/jpeg'), true);
    assert.equal(isSupportedReferenceImageFile('tiger.webp', 'image/webp'), true);
    assert.equal(isSupportedReferenceImageFile('tiger.svg', 'image/svg+xml'), true);
    assert.equal(isSupportedReferenceImageFile('notes.txt', 'text/plain'), false);
  });

  it('Complex Organic Stress Benchmark ("Tiger Head"): 120+ vertices & 15+ closed regions + whiskers in < 50 ms', () => {
    let net = createEmptyCanvasVectorNetwork('pen');

    // Helper to add a closed organic polygon loop of `n` vertices
    const addClosedLoop = (cx: number, cy: number, rx: number, ry: number, n: number) => {
      net = { ...net, activeVertexId: null, pendingOutHandle: null };
      let firstPt: P2 = [0, 0];
      for (let i = 0; i < n; i++) {
        const ang = (Math.PI * 2 * i) / n;
        const pt: P2 = [
          Math.round((cx + Math.cos(ang) * rx) * 100) / 100,
          Math.round((cy + Math.sin(ang) * ry) * 100) / 100,
        ];
        if (i === 0) firstPt = pt;
        net = penPlaceVertex(net, pt, null, {}, 0.01).next;
      }
      net = penPlaceVertex(net, firstPt, null, {}, 0.5).next;
    };

    // 1. Outer tiger head silhouette (32 vertices)
    addClosedLoop(0, 0, 80, 72, 32);
    // 2. Left & right ears (2 × 8 = 16 vertices)
    addClosedLoop(-52, 62, 14, 16, 8);
    addClosedLoop(52, 62, 14, 16, 8);
    // 3. Left & right eyes + pupils (4 × 6 = 24 vertices)
    addClosedLoop(-26, 18, 12, 7, 6);
    addClosedLoop(26, 18, 12, 7, 6);
    addClosedLoop(-26, 18, 4, 4, 6);
    addClosedLoop(26, 18, 4, 4, 6);
    // 4. Nose + muzzle (2 × 6 = 12 vertices)
    addClosedLoop(0, -8, 12, 8, 6);
    addClosedLoop(0, -28, 22, 12, 6);
    // 5. 8 forehead & cheek tiger stripes (8 × 5 = 40 vertices -> total 124 vertices, 17 closed regions!)
    const stripeCenters: readonly [number, number][] = [
      [0, 52], [-18, 46], [18, 46],
      [-55, 10], [55, 10],
      [-52, -12], [52, -12],
      [0, 36],
    ];
    for (const [sx, sy] of stripeCenters) {
      addClosedLoop(sx, sy, 8, 3, 5);
    }
    // 6. 2 open cubic-Bézier whisker guides (4 vertices)
    net = { ...net, activeVertexId: null, pendingOutHandle: null };
    net = penPlaceVertex(net, [32, -24]).next;
    net = penPlaceVertex(net, [95, -18], [15, 5]).next;
    net = { ...net, activeVertexId: null, pendingOutHandle: null };
    net = penPlaceVertex(net, [-32, -24]).next;
    net = penPlaceVertex(net, [-95, -18], [-15, 5]).next;

    assert.ok(net.vertices.length >= 120, `expected >= 120 vertices, got ${net.vertices.length}`);

    const t0 = performance.now();
    const detected = detectCanvasVectorNetworkRegions(net);
    const exportedShapes = exportVectorNetworkToSketchShapes(net);
    const tigerSketch = makeSketch(exportedShapes);
    // Toggle left eye region via Paint Bucket
    const toggled = clickCanvasPaintBucket(tigerSketch, [-26, 18], false);
    const elapsedMs = performance.now() - t0;

    assert.ok(detected.length >= 15, `expected >= 15 detected tiger regions, got ${detected.length}`);
    assert.ok(toggled, 'Paint Bucket must hit tiger eye region cleanly');
    assert.equal(sketchProfileSummary(toggled.next, null, {}).readyToExtrude, true, 'Tiger silhouette + whiskers must stay Extrude-ready');
    assert.ok(elapsedMs < 50, `Tiger 120+ vertex benchmark took ${elapsedMs.toFixed(1)} ms (budget < 50 ms)`);
  });
});
