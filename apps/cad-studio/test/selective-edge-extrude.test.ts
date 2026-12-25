import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  offsetPlane,
  xyPlane,
  type Polygon,
  type SketchPick,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { contextualActionChips } from '../src/app/modelRail';
import {
  buildExtractedEdgeSketchNode,
  countPickedSketchEdges,
  extractSelectedSketchEdges,
  selectedSketchEdgeIndices,
} from '../src/sketch/sketchEdgeExtrude';

test('extractSelectedSketchEdges extracts single edge, contiguous wrap-around chains, arc bulges, and rejects disconnected picks cleanly', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 20] };

  // 1. Single rectangle edge -> 2-point open polyline
  const single = extractSelectedSketchEdges(rect, [{ kind: 'edge', i: 1 }]);
  assert.equal(single.ok, true);
  if (!single.ok) return;
  assert.equal(single.chains.length, 1);
  assert.equal(single.chains[0].closed, false);
  assert.deepEqual(single.chains[0].points, [[40, 0], [40, 20]]);

  // 2. Wrap-around adjacent edges (edge 3 + edge 0) -> single 3-point open chain!
  const wrap = extractSelectedSketchEdges(rect, [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 3 }]);
  assert.equal(wrap.ok, true);
  if (!wrap.ok) return;
  assert.equal(wrap.chains.length, 1);
  assert.deepEqual(wrap.chains[0].points, [[0, 20], [0, 0], [40, 0]]);

  // 3. Disconnected opposite edges -> 2 separate chains
  const split = extractSelectedSketchEdges(rect, [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 2 }]);
  assert.equal(split.ok, true);
  if (!split.ok) return;
  assert.equal(split.chains.length, 2);

  // 4. Curved polygon arc edge preserves bulge
  const curvedPoly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [30, 0], [30, 20], [0, 20]],
    bulges: [0.35, 0, 0, 0],
    closed: true,
  };
  const arcPick = extractSelectedSketchEdges(curvedPoly, [{ kind: 'edge', i: 0 }]);
  assert.equal(arcPick.ok, true);
  if (!arcPick.ok) return;
  assert.equal(arcPick.chains[0].bulges?.[0], 0.35);

  // 5. countPickedSketchEdges only active on `select` tool
  const fakeSketch = { tool: 'select', shape: curvedPoly, picked: [{ kind: 'edge', i: 0 }, { kind: 'point', i: 1 }] as SketchPick[] } as unknown as SketchState;
  assert.equal(countPickedSketchEdges(fakeSketch), 1);
  assert.equal(countPickedSketchEdges({ ...fakeSketch, tool: 'rectangle' } as unknown as SketchState), 0);
});

test('buildExtractedEdgeSketchNode produces live-extrudable Surface & Thin Wall sketches on custom planes', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [50, 25] };
  const extracted = extractSelectedSketchEdges(rect, [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 1 }]);
  assert.equal(extracted.ok, true);
  if (!extracted.ok) return;

  const elevatedPlane = offsetPlane(xyPlane(), 12);
  const built = buildExtractedEdgeSketchNode(elevatedPlane, null, extracted.chains[0], {});
  assert.equal(built.ok, true);
  if (!built.ok) return;

  const doc = {
    version: 1 as const,
    units: 'mm' as const,
    nextId: 2,
    nodes: [{ ...built.node, id: 'n1' }],
    parameters: {},
  };
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const ctx = {
    doc,
    bodies: ev.bodies,
    selection: { faces: [], edges: [], bodies: [], sketches: [0] },
    direct: [],
  } as unknown as Ctx;

  for (const id of ['surface-extrude', 'thin-extrude'] as const) {
    const cmd = commands.find(c => c.id === id)!;
    assert.equal(cmd.available(ctx).ok, true, `${id} must be available`);
    const nextDoc = cmd.build(ctx, cmd.defaults!(ctx));
    const nextEv = evaluateDoc(nextDoc);
    assert.equal(nextEv.ok, true, `${id} must evaluate cleanly`);
    if (nextEv.ok) assert.equal(nextEv.bodies.length, 1);
  }
});

test('3D Edge Contextual Action Chips expose Extrude Surface (ruled-surface) alongside Fillet, Chamfer & Measure', () => {
  const emptyDoc = { version: 1 as const, units: 'mm' as const, nextId: 1, nodes: [], parameters: {} };
  const emptyCtx = { doc: emptyDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] }, direct: [] } as unknown as Ctx;
  const boxCmd = commands.find(c => c.id === 'box')!;
  const boxDoc = boxCmd.build(emptyCtx, { ...boxCmd.defaults!(emptyCtx), w: 40, d: 30, h: 20 });
  const boxEv = evaluateDoc(boxDoc);
  assert.equal(boxEv.ok, true);
  if (!boxEv.ok) return;

  const edgeCtx = {
    doc: boxDoc,
    bodies: boxEv.bodies,
    selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
    direct: [],
  } as unknown as Ctx;

  const chips = contextualActionChips(edgeCtx, true);
  const labels = chips.map(c => c.label);
  const ids = chips.map(c => c.command.id);
  assert.ok(ids.includes('fillet'));
  assert.ok(ids.includes('chamfer'));
  assert.ok(ids.includes('surface-extrude'), `expected native surface-extrude in ${ids.join(', ')}`);
  assert.ok(labels.includes('Extrude Surface'), `expected Extrude Surface label in ${labels.join(', ')}`);
  const seChip = chips.find(c => c.command.id === 'surface-extrude')!;
  const seDoc = seChip.command.build(edgeCtx, seChip.command.defaults!(edgeCtx));
  assert.equal(evaluateDoc(seDoc).ok, true, '3D Edge surface-extrude evaluates cleanly');
});

test('v0.3.0-beta.1 single-node 2D Sketch edgeIndices extrudes selected edges directly without duplicate helper sketch', () => {
  const rectDoc = {
    version: 1 as const,
    units: 'mm' as const,
    nextId: 2,
    nodes: [{ kind: 'sketch' as const, profile: 'rectangle' as const, min: [0, 0] as [number, number], max: [40, 25] as [number, number], id: 'n1' }],
    parameters: {},
  };
  const ev = evaluateDoc(rectDoc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const ctx = {
    doc: rectDoc,
    bodies: ev.bodies,
    selection: { faces: [], edges: [], bodies: [], sketchEdges: { sketch: 0, indices: [0, 1] } },
    direct: [],
  } as unknown as Ctx;

  for (const id of ['surface-extrude', 'thin-extrude'] as const) {
    const cmd = commands.find(c => c.id === id)!;
    assert.equal(cmd.available(ctx).ok, true, `${id} must accept sketchEdges`);
    const nextDoc = cmd.build(ctx, cmd.defaults!(ctx));
    assert.equal(nextDoc.nodes.length, 2, `${id} must add only 1 feature node (no duplicate helper sketch)`);
    assert.deepEqual((nextDoc.nodes[1] as { edgeIndices?: number[] }).edgeIndices, [0, 1]);
    assert.equal(evaluateDoc(nextDoc).ok, true, `${id} with edgeIndices evaluates cleanly`);
  }
});

test('#1654 extractSelectedSketchEdges preserves Polygon.beziers in all-edges and subset modes and rejects NaN rectangles', () => {
  const bezPoly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [10, 0], [10, 10], [0, 10]],
    closed: true,
    beziers: [{ cp1: [3, 6], cp2: [7, 6] }, null, { cp1: [7, 14], cp2: [3, 14] }, null],
  };

  // All edges selected preserves closed loop + exact beziers
  const allRes = extractSelectedSketchEdges(bezPoly, [0, 1, 2, 3].map(i => ({ kind: 'edge', i })));
  assert.equal(allRes.ok, true);
  if (allRes.ok) {
    assert.equal(allRes.allEdges, true);
    assert.equal(allRes.chains.length, 1);
    assert.deepEqual(allRes.chains[0].beziers, [
      { cp1: [3, 6], cp2: [7, 6] },
      null,
      { cp1: [7, 14], cp2: [3, 14] },
      null,
    ]);
  }

  // Subset edge selected preserves remapped bezier control points
  const subRes = extractSelectedSketchEdges(bezPoly, [{ kind: 'edge', i: 0 }, { kind: 'edge', i: 2 }]);
  assert.equal(subRes.ok, true);
  if (subRes.ok) {
    assert.equal(subRes.allEdges, false);
    assert.equal(subRes.chains.length, 2);
    assert.deepEqual(subRes.chains[0].beziers?.[0], { cp1: [3, 6], cp2: [7, 6] });
    assert.deepEqual(subRes.chains[1].beziers?.[0], { cp1: [7, 14], cp2: [3, 14] });
  }

  // NaN / non-finite rectangles and polygons are rejected
  const nanRect = { kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [NaN, 10] as [number, number] };
  assert.deepEqual(selectedSketchEdgeIndices(nanRect, [{ kind: 'edge', i: 0 }]), []);
  assert.equal(extractSelectedSketchEdges(nanRect, [{ kind: 'edge', i: 0 }]).ok, false);

  const infPoly: Polygon = { kind: 'polygon', points: [[0, 0], [Infinity, 0], [10, 10]], closed: true };
  assert.deepEqual(selectedSketchEdgeIndices(infPoly, [{ kind: 'edge', i: 0 }]), []);
  assert.equal(extractSelectedSketchEdges(infPoly, [{ kind: 'edge', i: 0 }]).ok, false);
});
