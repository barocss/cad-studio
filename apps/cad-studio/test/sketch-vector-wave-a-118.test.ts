import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  createEmptyCanvasVectorNetwork,
  dragBezierTangentHandle,
  penPlaceVertex,
  unifySketchVectorNetwork,
  vertexDegree,
  type CanvasVectorNetwork,
} from '../src/sketch/canvasVectorNetwork.ts';
import {
  altClickBucketDissolveWall,
  deleteAndHealNetworkVertices,
  findMidPathInsertTarget,
  findOpenEndpointWeldTarget,
  healDeleteSegmentWithRegionRetention,
  insertMidPathVertexOnSegment,
  joinVectorNetworkSelection,
  scissorSwipeTrimVectorNetwork,
  setVertexTangentSymmetry,
  weldOpenEndpoints,
} from '../src/sketch/sketchVectorWaveA.ts';
import { collectSketchRegions } from '../src/sketch/vectorNetworkSketch.ts';
import { enMessages as enJson } from '../src/i18n/locales/index.js';
import { koMessages as koJson } from '../src/i18n/locales/index.js';
function makeBaseSketch(shapes: SketchShape[], selectedRegionIds?: string[]): SketchState {
  return {
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    tool: 'select',
    shape: shapes[shapes.length - 1] ?? null,
    done: shapes.slice(0, -1),
    picked: [],
    editDim: null,
    selectedRegionIds,
  } as unknown as SketchState;
}

test('#118 mid-path point insertion works on line, arc, AND cubic-bezier segments without trapping activeVertexId', () => {
  const net: CanvasVectorNetwork = {
    vertices: [
      { id: 'v1', x: 0, y: 0, tangentSymmetry: 'independent' },
      { id: 'v2', x: 40, y: 0, tangentSymmetry: 'independent' },
      { id: 'v3', x: 40, y: 30, tangentSymmetry: 'independent' },
      { id: 'v4', x: 0, y: 30, tangentSymmetry: 'independent' },
    ],
    segments: [
      { id: 's1', startVertexId: 'v1', endVertexId: 'v2', kind: 'line' },
      { id: 's2', startVertexId: 'v2', endVertexId: 'v3', kind: 'arc', bulge: 0.4 },
      {
        id: 's3',
        startVertexId: 'v3',
        endVertexId: 'v4',
        kind: 'cubic-bezier',
        tangentStart: [-10, 12],
        tangentEnd: [10, 12],
      },
      { id: 's4', startVertexId: 'v4', endVertexId: 'v1', kind: 'line' },
    ],
    activeVertexId: null,
    selectedVertexIds: [],
    selectedSegmentIds: [],
    activeTool: 'select',
    nextIdCounter: 10,
  };

  // 1. Line mid-path hover & insert
  const lineHit = findMidPathInsertTarget(net, [20, 0.5], 3);
  assert.ok(lineHit && lineHit.segmentId === 's1' && lineHit.segmentKind === 'line');
  const lineSplit = insertMidPathVertexOnSegment(net, lineHit.segmentId, lineHit.t);
  assert.equal(lineSplit.ok, true);
  if (!lineSplit.ok) return;
  assert.equal(lineSplit.next.activeVertexId, null, 'Must keep activeVertexId null (no unwanted trailing chain)');
  assert.equal(lineSplit.next.vertices.length, 5);
  assert.equal(lineSplit.next.segments.length, 5);

  // 2. Arc mid-path hover & insert (exact circular arc point, NOT straight chord!)
  const arcHit = findMidPathInsertTarget(net, [46, 15], 4);
  assert.ok(arcHit && arcHit.segmentId === 's2' && arcHit.segmentKind === 'arc');
  const arcSplit = insertMidPathVertexOnSegment(net, arcHit.segmentId, arcHit.t);
  assert.equal(arcSplit.ok, true);
  if (!arcSplit.ok) return;
  assert.equal(arcSplit.next.activeVertexId, null);
  assert.equal(arcSplit.next.segments.filter(s => s.kind === 'arc').length, 2);

  // 3. Cubic Bézier mid-path hover & insert (exact De Casteljau split!)
  const bezHit = findMidPathInsertTarget(net, [20, 39], 4);
  assert.ok(bezHit && bezHit.segmentId === 's3' && bezHit.segmentKind === 'cubic-bezier');
  const bezSplit = insertMidPathVertexOnSegment(net, bezHit.segmentId, bezHit.t);
  assert.equal(bezSplit.ok, true);
  if (!bezSplit.ok) return;
  assert.equal(bezSplit.next.activeVertexId, null);
  assert.equal(bezSplit.next.segments.filter(s => s.kind === 'cubic-bezier').length, 2);
});

test('#118 open-endpoint drag Auto-Weld + Join Selection (⌘J) + Smooth Join', () => {
  // Build an open 3-vertex L-chain
  let net = createEmptyCanvasVectorNetwork('pen');
  net = penPlaceVertex(net, [0, 0]).next;
  net = penPlaceVertex(net, [30, 0]).next;
  net = penPlaceVertex(net, [30, 20]).next;
  net = penPlaceVertex(net, [2, 1]).next; // near start [0, 0]

  const vStart = net.vertices[0];
  const vEnd = net.vertices[net.vertices.length - 1];
  assert.equal(vertexDegree(net, vStart.id), 1);
  assert.equal(vertexDegree(net, vEnd.id), 1);

  // Auto-Weld snap detection while dragging vEnd toward vStart
  const weldTarget = findOpenEndpointWeldTarget(net, vEnd.id, [0.8, 0.5], 3.5);
  assert.ok(weldTarget && weldTarget.targetVertexId === vStart.id);

  // Execute Auto-Weld -> 0 duplicate vertices, closed triangle!
  const welded = weldOpenEndpoints(net, vEnd.id, vStart.id);
  assert.equal(welded.ok, true);
  if (!welded.ok) return;
  assert.equal(welded.next.vertices.length, 3);
  assert.equal(vertexDegree(welded.next, vStart.id), 2, 'Welded vertex should have degree 2 (closed loop)');

  // Join Selection (⌘J) straight line on two distant open endpoints
  const openTwo: CanvasVectorNetwork = {
    vertices: [
      { id: 'a1', x: 0, y: 0, tangentSymmetry: 'independent' },
      { id: 'a2', x: 20, y: 0, tangentSymmetry: 'independent' },
      { id: 'b1', x: 40, y: 0, tangentSymmetry: 'independent' },
      { id: 'b2', x: 60, y: 0, tangentSymmetry: 'independent' },
    ],
    segments: [
      { id: 'sa', startVertexId: 'a1', endVertexId: 'a2', kind: 'line' },
      { id: 'sb', startVertexId: 'b1', endVertexId: 'b2', kind: 'line' },
    ],
    activeVertexId: null,
    selectedVertexIds: ['a2', 'b1'],
    selectedSegmentIds: [],
    activeTool: 'select',
    nextIdCounter: 10,
  };
  const straightJoin = joinVectorNetworkSelection(openTwo, { smooth: false });
  assert.equal(straightJoin.ok, true);
  if (!straightJoin.ok) return;
  assert.equal(straightJoin.joinedKind, 'line');
  assert.equal(straightJoin.next.segments.length, 3);

  // Smooth Join (⇧⌘J) creates a smooth G1 Cubic Bézier bridge
  const smoothJoin = joinVectorNetworkSelection(openTwo, { smooth: true });
  assert.equal(smoothJoin.ok, true);
  if (!smoothJoin.ok) return;
  assert.equal(smoothJoin.joinedKind, 'cubic-bezier');
  const bridge = smoothJoin.next.segments.find(s => s.kind === 'cubic-bezier');
  assert.ok(bridge && bridge.tangentStart && bridge.tangentEnd);

  // #1724: Join must never fall back to unselected open chains when closed shape(s) are explicitly selected
  const withClosedScope: CanvasVectorNetwork = {
    vertices: [
      ...openTwo.vertices,
      { id: 'c1', x: 0, y: 20, tangentSymmetry: 'independent', sourceShapeIndex: 2 },
      { id: 'c2', x: 10, y: 20, tangentSymmetry: 'independent', sourceShapeIndex: 2 },
      { id: 'c3', x: 10, y: 30, tangentSymmetry: 'independent', sourceShapeIndex: 2 },
    ],
    segments: [
      ...openTwo.segments,
      { id: 'cs1', startVertexId: 'c1', endVertexId: 'c2', kind: 'line', sourceShapeIndex: 2 },
      { id: 'cs2', startVertexId: 'c2', endVertexId: 'c3', kind: 'line', sourceShapeIndex: 2 },
      { id: 'cs3', startVertexId: 'c3', endVertexId: 'c1', kind: 'line', sourceShapeIndex: 2 },
    ],
    activeVertexId: null,
    selectedVertexIds: [],
    selectedSegmentIds: [],
    activeTool: 'select',
    nextIdCounter: 20,
  };
  const blockedJoin = joinVectorNetworkSelection(withClosedScope, { allowedShapeIndices: [2] });
  assert.equal(blockedJoin.ok, false, 'Join with only closed shape selected must refuse instead of closing unselected open path');
});

test('#118 Delete & Heal Vertex (⇧⌫) preserves closed loops and smooth Bézier curvature', () => {
  const loopNet: CanvasVectorNetwork = {
    vertices: [
      { id: 'v1', x: 0, y: 0, tangentSymmetry: 'mirror' },
      { id: 'v2', x: 20, y: 12, tangentSymmetry: 'mirror' },
      { id: 'v3', x: 40, y: 0, tangentSymmetry: 'mirror' },
      { id: 'v4', x: 20, y: -15, tangentSymmetry: 'independent' },
    ],
    segments: [
      { id: 's1', startVertexId: 'v1', endVertexId: 'v2', kind: 'cubic-bezier', tangentStart: [6, 8], tangentEnd: [-6, 0] },
      { id: 's2', startVertexId: 'v2', endVertexId: 'v3', kind: 'cubic-bezier', tangentStart: [6, 0], tangentEnd: [-6, 8] },
      { id: 's3', startVertexId: 'v3', endVertexId: 'v4', kind: 'line' },
      { id: 's4', startVertexId: 'v4', endVertexId: 'v1', kind: 'line' },
    ],
    activeVertexId: null,
    selectedVertexIds: ['v2'],
    selectedSegmentIds: [],
    activeTool: 'select',
    nextIdCounter: 10,
  };

  const healed = deleteAndHealNetworkVertices(loopNet, ['v2']);
  assert.equal(healed.ok, true);
  if (!healed.ok) return;
  assert.equal(healed.healedCount, 1);
  assert.equal(healed.next.vertices.length, 3);
  assert.equal(healed.next.segments.length, 3);
  // Every remaining vertex still has degree 2 -> closed loop intact!
  for (const v of healed.next.vertices) {
    assert.equal(vertexDegree(healed.next, v.id), 2, `Vertex ${v.id} must remain closed (degree 2)`);
  }
  assert.ok(
    healed.next.segments.some(s => s.kind === 'cubic-bezier' && s.startVertexId === 'v1' && s.endVertexId === 'v3'),
    'Healed bridge across curved segments must stay a smooth cubic-bezier',
  );
});

test('#118 Quick Scissor Swipe Trim crosses and trims 2+ tails atomically in one stroke', () => {
  const net: CanvasVectorNetwork = {
    vertices: [
      { id: 'v1', x: 0, y: 0, tangentSymmetry: 'independent' },
      { id: 'v2', x: 40, y: 0, tangentSymmetry: 'independent' },
      { id: 'v3', x: 40, y: 30, tangentSymmetry: 'independent' },
      { id: 'v4', x: 0, y: 30, tangentSymmetry: 'independent' },
      // Two protruding tails sticking out above y=30
      { id: 't1', x: 10, y: 30, tangentSymmetry: 'independent' },
      { id: 't1e', x: 10, y: 50, tangentSymmetry: 'independent' },
      { id: 't2', x: 30, y: 30, tangentSymmetry: 'independent' },
      { id: 't2e', x: 30, y: 50, tangentSymmetry: 'independent' },
    ],
    segments: [
      { id: 's1', startVertexId: 'v1', endVertexId: 'v2', kind: 'line' },
      { id: 's2', startVertexId: 'v2', endVertexId: 'v3', kind: 'line' },
      { id: 's3', startVertexId: 'v3', endVertexId: 'v4', kind: 'line' },
      { id: 's4', startVertexId: 'v4', endVertexId: 'v1', kind: 'line' },
      { id: 'tail1', startVertexId: 't1', endVertexId: 't1e', kind: 'line' },
      { id: 'tail2', startVertexId: 't2', endVertexId: 't2e', kind: 'line' },
    ],
    activeVertexId: null,
    selectedVertexIds: [],
    selectedSegmentIds: [],
    activeTool: 'select',
    nextIdCounter: 20,
  };

  // Single horizontal scissor swipe at y=40 crossing BOTH protruding tails
  const swiped = scissorSwipeTrimVectorNetwork(net, [[0, 40], [20, 40], [40, 40]]);
  assert.equal(swiped.ok, true);
  if (!swiped.ok) return;
  assert.equal(swiped.trimmedSegmentIds.length, 2);
  assert.ok(swiped.trimmedSegmentIds.includes('tail1') && swiped.trimmedSegmentIds.includes('tail2'));
  assert.equal(swiped.next.segments.length, 4, 'Base closed rectangle remains intact after trimming both tails');
});

test('#118 Paint Bucket (B) fill retention on interior wall Heal-Delete + Alt+Click wall dissolve', () => {
  // Two side-by-side rectangles sharing an interior dividing wall at x=20
  const leftRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
  const rightRect: SketchShape = { kind: 'rectangle', a: [20, 0], b: [40, 20] };
  const initialRegions = collectSketchRegions([leftRect, rightRect]);
  assert.ok(initialRegions.length >= 2);
  const sketch = makeBaseSketch([leftRect, rightRect], [initialRegions[0].id]);
  const { network } = unifySketchVectorNetwork(sketch);

  // Locate the shared vertical dividing wall at x=20
  const wallSeg = network.segments.find(seg => {
    const va = network.vertices.find(v => v.id === seg.startVertexId);
    const vb = network.vertices.find(v => v.id === seg.endVertexId);
    return va && vb && Math.abs(va.x - 20) < 0.1 && Math.abs(vb.x - 20) < 0.1;
  });
  assert.ok(wallSeg, 'Expected shared interior dividing wall at x=20');

  // 1. Heal-Delete retains active fill on the merged/widened region!
  const retained = healDeleteSegmentWithRegionRetention(sketch, network, wallSeg.id);
  assert.equal(retained.ok, true);
  if (!retained.ok) return;
  assert.ok(retained.retainedRegionIds.length >= 1, 'Merged region must remain selected after dissolving interior wall');
  assert.ok((retained.nextSketch.selectedRegionIds?.length ?? 0) >= 1);

  // 2. Quick Alt+Click on dividing wall at [20, 10] dissolves & activates merged region in 1 click!
  const altRes = altClickBucketDissolveWall(sketch, network, [20, 10], 3);
  assert.equal(altRes.ok, true);
  if (!altRes.ok) return;
  assert.ok(altRes.retainedRegionIds.length >= 1);
});

test('#118 3-Mode Tangent Handle Mirroring (independent / angle / mirror) honored live during drag', () => {
  const baseNet: CanvasVectorNetwork = {
    vertices: [
      { id: 'v0', x: 0, y: 0, tangentSymmetry: 'independent' },
      { id: 'v1', x: 20, y: 10, tangentSymmetry: 'independent' },
      { id: 'v2', x: 40, y: 0, tangentSymmetry: 'independent' },
    ],
    segments: [
      { id: 's1', startVertexId: 'v0', endVertexId: 'v1', kind: 'cubic-bezier', tangentStart: [5, 8], tangentEnd: [-8, 0] },
      { id: 's2', startVertexId: 'v1', endVertexId: 'v2', kind: 'cubic-bezier', tangentStart: [16, 0], tangentEnd: [-5, 8] },
    ],
    activeVertexId: null,
    selectedVertexIds: ['v1'],
    selectedSegmentIds: [],
    activeTool: 'select',
    nextIdCounter: 10,
  };

  // Mode 1: Independent -> dragging s2.start does NOT move s1.end
  const indNet = setVertexTangentSymmetry(baseNet, 'v1', 'independent');
  const dragInd = dragBezierTangentHandle(indNet, 's2', 'start', [30, 20]);
  const s1Ind = dragInd.segments.find(s => s.id === 's1')!;
  assert.deepEqual(s1Ind.tangentEnd, [-8, 0], 'Independent mode must leave opposite handle untouched');

  // Mode 2: Mirror Angle -> opposite handle mirrors angle while keeping its OWN length (8 mm vs dragged 20 mm)
  const angNet = setVertexTangentSymmetry(baseNet, 'v1', 'angle');
  const dragAng = dragBezierTangentHandle(angNet, 's2', 'start', [20, 30]); // dragged straight up +20 mm
  const s1Ang = dragAng.segments.find(s => s.id === 's1')!;
  const s2Ang = dragAng.segments.find(s => s.id === 's2')!;
  assert.deepEqual(s2Ang.tangentStart, [0, 20]);
  assert.ok(Math.abs(s1Ang.tangentEnd![0]) < 0.05 && Math.abs(s1Ang.tangentEnd![1] - -8) < 0.1, `Mirror Angle should keep opposite length 8 mm, got ${JSON.stringify(s1Ang.tangentEnd)}`);

  // Mode 3: Mirror Angle & Length -> opposite handle mirrors BOTH angle and length (-20 mm)
  const mirNet = setVertexTangentSymmetry(baseNet, 'v1', 'mirror');
  const dragMir = dragBezierTangentHandle(mirNet, 's2', 'start', [20, 30]);
  const s1Mir = dragMir.segments.find(s => s.id === 's1')!;
  assert.deepEqual(s1Mir.tangentEnd, [0, -20], 'Mirror Angle & Length must mirror both angle and length');

  // Alt temporarily breaks symmetry even in Mirror mode
  const dragAlt = dragBezierTangentHandle(mirNet, 's2', 'start', [35, 10], { altKey: true });
  const s1Alt = dragAlt.segments.find(s => s.id === 's1')!;
  assert.deepEqual(s1Alt.tangentEnd, [-8, 0], 'Alt key must temporarily break symmetry');
});

test('#118 Wave A JSON locale parity (en.json / ko.json) & zero inline third-party names', () => {
  const enKeys = Object.keys(enJson).sort();
  const koKeys = Object.keys(koJson).sort();
  assert.deepEqual(koKeys, enKeys, 'en.json and ko.json must have 100% identical keys');

  // Verify Wave A KO labels exist in ko.json
  assert.equal((koJson as Record<string, string>)['sketch.tangent.independent'], '독립');
  assert.equal((koJson as Record<string, string>)['sketch.tangent.angle'], '각도 대칭');
  assert.equal((koJson as Record<string, string>)['sketch.tangent.mirror'], '완전 대칭');
  assert.equal((koJson as Record<string, string>)['sketch.modify.join'], '경로 연결');

  // Ensure zero occurrences of forbidden third-party brand identifier in src/ui/ and src/sketch/
  const rootSrc = path.resolve(process.cwd(), 'src');
  const badFiles: string[] = [];
  const forbidden = new RegExp(['f', 'i', 'g', 'm', 'a'].join(''), 'i');
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.css')) {
        if (forbidden.test(fs.readFileSync(full, 'utf8'))) {
          badFiles.push(path.relative(rootSrc, full));
        }
      }
    }
  };
  walk(rootSrc);
  assert.deepEqual(badFiles, [], `Found forbidden third-party brand identifier in: ${badFiles.join(', ')}`);
});

test('weldOpenEndpoints preserves single-segment cubic Bézier loops and rejects NaN vertices (#1648)', () => {
  const bezLoopNet: CanvasVectorNetwork = {
    ...createEmptyCanvasVectorNetwork('select'),
    vertices: [
      { id: 'v0', x: 0, y: 0, cornerRadius: 0 },
      { id: 'v1', x: 0.01, y: 0, cornerRadius: 0 },
    ],
    segments: [
      { id: 's0', startVertexId: 'v0', endVertexId: 'v1', kind: 'cubic-bezier', tangentStart: [10, 20], tangentEnd: [-10, 20] },
    ],
    nextIdCounter: 5,
  };
  const welded = weldOpenEndpoints(bezLoopNet, 'v1', 'v0');
  assert.equal(welded.ok, true);
  if (welded.ok) {
    assert.equal(welded.next.vertices.length, 1);
    assert.equal(welded.next.segments.length, 1, 'Single-segment cubic Bézier closed loop must not be erased');
    assert.equal(welded.next.segments[0].startVertexId, 'v0');
    assert.equal(welded.next.segments[0].endVertexId, 'v0');
  }

  const nanNet: CanvasVectorNetwork = {
    ...bezLoopNet,
    vertices: [
      { id: 'v0', x: NaN, y: 0, cornerRadius: 0 },
      { id: 'v1', x: 0, y: 0, cornerRadius: 0 },
    ],
  };
  assert.equal(weldOpenEndpoints(nanNet, 'v1', 'v0').ok, false);
});
