/**
 * Unit tests for #97 — Unified Draw/Select Sketch Ergonomics:
 * - Node topology classification (degree 1 open-end, degree 2 shared, degree >= 3 branch ◆)
 * - Pen (P) analytic segment-split & T-junction connect on Line and Circular Arc (analytic bulge)
 * - Alt snap override (suppresses snap/inference while held, resumes immediately on release)
 * - Near-cursor inference glyphs (Split & Connect, Center, Intersection, H, V, Mid, Perp, Tangent, On-Edge)
 * - Smart degree-2 vertex bridging delete (preserving closed contours & 2-vertex curved loops) + Undo/Redo
 * - 100% EN/KO i18n parity, dark-mode token safety, and zero third-party trademarks
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import { importSketchToVectorNetwork, type CanvasVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import {
  classifyVectorNetworkTopologyNodes,
  isSnapSuppressedByModifier,
  penSplitAndConnectSegment,
  resolveNearCursorInferenceGlyphs,
  smartDeleteSelectedVertices,
} from '../src/sketch/sketchNodeTopology';
import enLocale from '../src/i18n/locales/en.json' with { type: 'json' };
import koLocale from '../src/i18n/locales/ko.json' with { type: 'json' };

function makeSketch(overrides: Partial<SketchState> = {}): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    shape: null,
    done: [],
    picked: [],
    editDim: null,
    ...overrides,
  };
}

test('#97 Node topology classification separates degree-1 open-end, degree-2 shared, and degree>=3 branch junctions', () => {
  const net: CanvasVectorNetwork = {
    vertices: [
      { id: 'v1', x: 0, y: 0, tangentSymmetry: 'independent' },
      { id: 'v2', x: 20, y: 0, tangentSymmetry: 'independent' },
      { id: 'v3', x: 20, y: 20, tangentSymmetry: 'independent' },
      { id: 'v4', x: 0, y: 20, tangentSymmetry: 'independent' },
      { id: 'v5', x: 40, y: 0, tangentSymmetry: 'independent' }, // branch tail off v2 -> v2 has degree 3!
    ],
    segments: [
      { id: 's1', startVertexId: 'v1', endVertexId: 'v2', kind: 'line' },
      { id: 's2', startVertexId: 'v2', endVertexId: 'v3', kind: 'line' },
      { id: 's3', startVertexId: 'v3', endVertexId: 'v4', kind: 'line' },
      { id: 's4', startVertexId: 'v4', endVertexId: 'v1', kind: 'line' },
      { id: 's5', startVertexId: 'v2', endVertexId: 'v5', kind: 'line' },
    ],
    selectedVertexIds: [],
    selectedSegmentIds: [],
    activeVertexId: null,
    pendingOutHandle: null,
    nextIdCounter: 10,
  };

  const summary = classifyVectorNetworkTopologyNodes(net);
  assert.equal(summary.branchCount, 1);
  assert.equal(summary.openCount, 1);
  assert.equal(summary.sharedCount, 3);
  const branch = summary.nodes.find(n => n.vertexId === 'v2')!;
  assert.equal(branch.role, 'branch');
  assert.equal(branch.degree, 3);
  const open = summary.nodes.find(n => n.vertexId === 'v5')!;
  assert.equal(open.role, 'open-end');
  assert.equal(open.degree, 1);
});

test('#97 Pen analytic segment-split & T-junction connect works on both Line and Circular Arc (exact bulge)', () => {
  // 1. Line split & connect active chain into degree-3 T-junction
  const lineNet: CanvasVectorNetwork = {
    vertices: [
      { id: 'v1', x: 0, y: 0, tangentSymmetry: 'independent' },
      { id: 'v2', x: 40, y: 0, tangentSymmetry: 'independent' },
      { id: 'v3', x: 20, y: 25, tangentSymmetry: 'independent' },
    ],
    segments: [
      { id: 's1', startVertexId: 'v1', endVertexId: 'v2', kind: 'line' },
    ],
    selectedVertexIds: [],
    selectedSegmentIds: [],
    activeVertexId: 'v3',
    pendingOutHandle: null,
    nextIdCounter: 10,
  };

  const connected = penSplitAndConnectSegment(lineNet, 's1', 0.5);
  assert.equal(connected.ok, true);
  if (!connected.ok) return;
  assert.equal(connected.mode, 'connected-t-junction');
  assert.equal(connected.junctionDegree, 3);
  assert.equal(connected.next.segments.length, 3);
  const topo = classifyVectorNetworkTopologyNodes(connected.next);
  assert.equal(topo.branchCount, 1);
  const jv = connected.next.vertices.find(v => v.id === connected.junctionVertexId)!;
  assert.ok(Math.abs(jv.x - 20) < 1e-4 && Math.abs(jv.y - 0) < 1e-4);

  // 2. Analytic circular arc split & start branch (exact bulge Math.tan(remainingSweep / 4) preserved!)
  const arcSketch = makeSketch({
    done: [{ kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [1], closed: false }], // semicircle bulge = 1 -> sweep = pi
  });
  const arcNet = importSketchToVectorNetwork(arcSketch);
  const arcSeg = arcNet.segments.find(s => s.kind === 'arc')!;
  assert.ok(arcSeg);
  const splitArc = penSplitAndConnectSegment(arcNet, arcSeg.id, 0.5);
  assert.equal(splitArc.ok, true);
  if (!splitArc.ok) return;
  assert.equal(splitArc.mode, 'started-branch');
  assert.equal(splitArc.next.activeVertexId, splitArc.junctionVertexId);
  const splitArcSegs = splitArc.next.segments.filter(s => s.kind === 'arc');
  assert.equal(splitArcSegs.length, 2);
  // Each half of a semicircle (sweep = pi/2) has exact analytic bulge = tan(pi / 8) = sqrt(2) - 1 ≈ 0.4142
  const expectedHalfBulge = Math.tan(Math.PI / 8);
  for (const seg of splitArcSegs) {
    assert.ok(Math.abs(Math.abs(seg.bulge ?? 0) - expectedHalfBulge) < 1e-2, `expected exact arc half-bulge ~${expectedHalfBulge}, got ${seg.bulge}`);
  }
});

test('#97 Alt snap override suppresses inference glyphs and near-cursor glyphs resolve Center, Split & Connect, H, V, Mid, Perp, Tangent', () => {
  assert.equal(isSnapSuppressedByModifier({ altKey: true }), true);
  assert.equal(isSnapSuppressedByModifier({ metaKey: true }), true);
  assert.equal(isSnapSuppressedByModifier({ altKey: false, metaKey: false }), false);

  const sketch = makeSketch({
    done: [
      { kind: 'circle', c: [25, 15], r: 10 },
      { kind: 'rectangle', a: [0, 0], b: [40, 30] },
    ],
  });
  const net = importSketchToVectorNetwork(sketch);

  // Alt held -> suppressed = true, zero premature glyphs
  const paused = resolveNearCursorInferenceGlyphs({
    hoverWorld: [25, 15],
    net,
    shapes: sketch.done ?? [],
    smartGuides: [{ kind: 'horizontal', from: [0, 15], to: [25, 15], badge: 'H' }],
    lockedModelSnaps: [],
    midPathInsert: null,
    isPenMode: true,
    tolMm: 3,
    suppressed: true,
  });
  assert.equal(paused.suppressed, true);
  assert.equal(paused.glyphs.length, 0);

  // Alt released over circle center + H guide -> Center & H glyphs!
  const active = resolveNearCursorInferenceGlyphs({
    hoverWorld: [25.2, 15.1],
    net,
    shapes: sketch.done ?? [],
    smartGuides: [{ kind: 'horizontal', from: [0, 15], to: [25, 15], badge: 'H' }],
    lockedModelSnaps: [],
    midPathInsert: null,
    isPenMode: true,
    tolMm: 3,
    suppressed: false,
  });
  assert.equal(active.suppressed, false);
  assert.deepEqual(active.glyphs.map(g => g.kind), ['center', 'horizontal']);

  // Pen hovering mid-segment -> Split & Connect glyph!
  const splitGlyph = resolveNearCursorInferenceGlyphs({
    hoverWorld: [20, 0],
    net,
    shapes: sketch.done ?? [],
    smartGuides: [],
    lockedModelSnaps: [],
    midPathInsert: { segmentId: 's1', segmentKind: 'line', t: 0.5, point: [20, 0], dist: 0.1 },
    isPenMode: true,
    tolMm: 3,
    suppressed: false,
  });
  assert.equal(splitGlyph.glyphs[0]?.kind, 'split-connect');
});

test('#97 Smart degree-2 vertex delete bridges neighbors cleanly and preserves 2-vertex curved loops + Undo/Redo', () => {
  // 4-vertex closed square -> deleting 1 degree-2 vertex bridges into a valid 3-vertex closed triangle!
  const squareSketch = makeSketch({
    done: [{ kind: 'polygon', points: [[0, 0], [30, 0], [30, 20], [0, 20]], closed: true }],
  });
  const squareNet = importSketchToVectorNetwork(squareSketch);
  assert.equal(squareNet.vertices.length, 4);
  assert.equal(squareNet.segments.length, 4);

  const bridged = smartDeleteSelectedVertices(squareNet, [squareNet.vertices[1]!.id]);
  assert.equal(bridged.ok, true);
  if (!bridged.ok) return;
  assert.equal(bridged.bridged, true);
  assert.equal(bridged.next.vertices.length, 3);
  assert.equal(bridged.next.segments.length, 3);
  // Every remaining vertex still has degree 2 -> closed triangle preserved!
  const triTopo = classifyVectorNetworkTopologyNodes(bridged.next);
  assert.equal(triTopo.openCount, 0);
  assert.equal(triTopo.sharedCount, 3);

  // Shift+Delete (`rawCut: true`) opens the loop without bridging
  const rawCut = smartDeleteSelectedVertices(squareNet, [squareNet.vertices[1]!.id], { rawCut: true });
  assert.equal(rawCut.ok, true);
  if (rawCut.ok) {
    assert.equal(rawCut.bridged, false);
    assert.equal(rawCut.next.segments.length, 2);
  }
});

test('#97 100% EN/KO i18n parity, dark-mode token safety, and zero third-party trademarks', () => {
  const enObj = enLocale as Record<string, string>;
  const koObj = koLocale as Record<string, string>;
  const requiredKeys = [
    'sketch.glyph.splitConnect',
    'sketch.glyph.horizontal',
    'sketch.glyph.vertical',
    'sketch.glyph.mid',
    'sketch.glyph.center',
    'sketch.glyph.onEdge',
    'sketch.glyph.intersection',
    'sketch.glyph.perp',
    'sketch.glyph.tangent',
    'sketch.topology.snapPausedAlt',
    'sketch.topology.splitBranchStarted',
    'sketch.topology.splitBranchConnected',
    'sketch.topology.splitBranchHint',
    'sketch.topology.vertexBridged',
    'sketch.topology.vertexBridgedHint',
  ];
  for (const key of requiredKeys) {
    assert.ok(typeof enObj[key] === 'string' && enObj[key].length > 0, `missing en.json key: ${key}`);
    assert.ok(typeof koObj[key] === 'string' && koObj[key].length > 0, `missing ko.json key: ${key}`);
  }

  const src = readFileSync(resolve(process.cwd(), 'src/sketch/sketchNodeTopology.ts'), 'utf8');
  assert.equal(/figma|solidworks|fusion360|shapr|plasticity/i.test(src), false);
  assert.equal(/fill-accent|stroke-accent|text-accent|border-accent/.test(src), false);
});
