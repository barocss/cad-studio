import assert from 'node:assert/strict';
import test from 'node:test';
import type { Ctx } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Polygon, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import {
  dragPolygonEdge,
  dragRectangleEdge,
  hitRectangleEdge,
} from '../src/sketch/sketchEdgeDrag';
import {
  advanceSketchPointPress,
  edgeDragOutline,
  type SketchPointPress,
} from '../src/viewport/sketchPointDrag';
import { resolveSmartDirectHandles } from '../src/viewport/smartDirectManipulator';

function makeBoxBody(): BodyResult {
  return {
    key: 'b0',
    ref: { node: 0, side: 'solid' },
    topology: { kind: 'solid' },
    mesh: {
      positions: new Float32Array(),
      normals: new Float32Array(),
      indices: new Uint32Array(),
      bounds: { min: [0, 0, 0], max: [60, 30, 10] },
      faces: [
        {
          index: 0,
          id: 'f0',
          name: 'n0.top',
          kind: 'plane',
          normal: [0, 0, 1],
          centroid: [30, 15, 10],
          area: 1800,
          exact: { kind: 'plane', o: [0, 0, 10], n: [0, 0, 1] },
        },
        {
          index: 1,
          id: 'f1',
          name: 'n0.side[e1]',
          kind: 'plane',
          normal: [1, 0, 0],
          centroid: [60, 15, 5],
          area: 300,
          exact: { kind: 'plane', o: [60, 0, 0], n: [1, 0, 0] },
        },
        {
          index: 2,
          id: 'f2',
          name: 'n1.hole',
          kind: 'curved',
          normal: [-1, 0, 0],
          centroid: [35, 15, 5],
          area: 314,
          radius: 5,
          exact: { kind: 'cylinder', c: [30, 15, 0], a: [0, 0, 1], r: 5, out: -1 },
        },
      ],
      edges: [
        {
          index: 0,
          faces: [0, 1],
          a: [60, 0, 10],
          b: [60, 30, 10],
          straight: true,
          axis: 'y',
          names: ['n0.top|n0.side[e1]'],
        },
        {
          index: 1,
          faces: [0, 0],
          a: [0, 0, 10],
          b: [60, 0, 10],
          straight: true,
          axis: 'x',
          names: ['open.edge'],
          boundary: true,
        },
      ],
    },
  } as unknown as BodyResult;
}

function makeCtx(selection: Ctx['selection']): Ctx {
  return {
    bodies: [makeBoxBody()],
    selection,
  } as unknown as Ctx;
}

test('Stage 1: hitRectangleEdge & dragRectangleEdge resize one axis cleanly while preserving the other', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = {
    kind: 'rectangle',
    a: [0, 0],
    b: [40, 20],
  };
  const project = (u: number, v: number) => [u * 10, v * 10];
  // Bottom edge (y=0) -> 0, Right edge (x=40) -> 1, Top edge (y=20) -> 2, Left edge (x=0) -> 3
  assert.equal(hitRectangleEdge(rect, project, 200, 2), 0);
  assert.equal(hitRectangleEdge(rect, project, 401, 100), 1);
  assert.equal(hitRectangleEdge(rect, project, 200, 199), 2);
  assert.equal(hitRectangleEdge(rect, project, -2, 100), 3);
  assert.equal(hitRectangleEdge(rect, project, 200, 100), null);

  const rightDrag = dragRectangleEdge(rect, 1, [55, 13]);
  assert.equal(rightDrag.ok, true);
  if (rightDrag.ok) {
    assert.deepEqual(rightDrag.shape.a, [0, 0]);
    assert.deepEqual(rightDrag.shape.b, [55, 20]);
    assert.equal(rightDrag.readout, 'Width 55 mm');
  }

  const topDrag = dragRectangleEdge(rect, 2, [12, 32]);
  assert.equal(topDrag.ok, true);
  if (topDrag.ok) {
    assert.deepEqual(topDrag.shape.a, [0, 0]);
    assert.deepEqual(topDrag.shape.b, [40, 32]);
    assert.equal(topDrag.readout, 'Height 32 mm');
  }

  const collapsed = dragRectangleEdge(rect, 1, [0.1, 10]);
  assert.equal(collapsed.ok, false);
});

test('Stage 1: dragPolygonEdge translates unconstrained edges via solver and refuses fully-constrained edges', () => {
  const freePoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
  };
  // Drag right vertical edge (edge 1: [40,0]->[40,20]) outward +10mm along X
  const moved = dragPolygonEdge(freePoly, 1, [40, 10], [50, 12]);
  assert.equal(moved.ok, true);
  if (moved.ok) {
    assert.ok(Math.abs(moved.shape.points[1][0] - 50) < 1e-4);
    assert.ok(Math.abs(moved.shape.points[2][0] - 50) < 1e-4);
    assert.ok(Math.abs(moved.shape.points[1][1] - 0) < 1e-4);
    assert.match(moved.readout, /Offset/);
  }

  // Fully constrained rectangle (lengths locked on both horizontal and vertical sides)
  const lockedPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
    lengths: { 0: 40, 1: 20, 2: 40, 3: 20 },
  };
  const blocked = dragPolygonEdge(lockedPoly, 1, [40, 10], [55, 10]);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.match(blocked.reason, /fully constrained/i);
  }
});

test('Stage 1: dragPolygonEdge resizes unlocked arc rims and refuses locked-radius arcs', () => {
  const openArc: Polygon = {
    kind: 'polygon',
    closed: false,
    points: [[0, 0], [20, 0]],
    bulges: [0.5, 0],
  };
  const resized = dragPolygonEdge(openArc, 0, [10, 5], [10, 10]);
  assert.equal(resized.ok, true);
  if (resized.ok) {
    assert.notEqual(resized.shape.bulges?.[0], 0.5);
    assert.match(resized.readout, /^R \d+/);
  }

  const lockedArc: Polygon = { ...openArc, radii: { 0: 12.5 } };
  const refused = dragPolygonEdge(lockedArc, 0, [10, 5], [10, 10]);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.reason, /locked/i);
});

test('Stage 1: advanceSketchPointPress respects >4px deadzone for sketch edge drag and exposes readout', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
  const owner = { tool: 'select', shape: rect } as unknown as SketchState;
  assert.equal(edgeDragOutline(owner), rect);

  const press: SketchPointPress = {
    owner,
    outline: rect,
    point: 1,
    dragKind: 'edge',
    pointer: 1,
    frame: 'f',
    pixel: [100, 100],
    at: [40, 10],
    active: false,
  };
  // Within 4px deadzone -> does not activate drag
  advanceSketchPointPress(press, [103, 101], [41, 10], 1, false);
  assert.equal(press.active, false);
  assert.equal(press.last, undefined);

  // Past 4px deadzone -> resizes rectangle width cleanly
  advanceSketchPointPress(press, [130, 100], [52, 10], 1, false);
  assert.equal(press.active, true);
  assert.ok(press.last && press.last.kind === 'rectangle');
  assert.equal(press.last.b[0], 52);
  assert.equal(press.readout, 'Width 52 mm');
});

test('Stage 2: resolveSmartDirectHandles surfaces planar Push/Pull (+Shift Extrude), cylindrical Resize, and 3D Edge Fillet/Chamfer + Face Slide', () => {
  // 1. Planar Face -> Push/Pull (offset-face, shift: extrude)
  const planarHandles = resolveSmartDirectHandles(makeCtx({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }));
  assert.equal(planarHandles.length, 1);
  assert.equal(planarHandles[0].id, 'smart:face-push-pull');
  assert.equal(planarHandles[0].commandId, 'offset-face');
  assert.equal(planarHandles[0].shiftCommandId, 'extrude');
  assert.deepEqual(planarHandles[0].dir, [0, 0, 1]);

  // 2. Cylindrical Bore Face -> Resize Radius (transform-face resize-cylinder)
  const cylHandles = resolveSmartDirectHandles(makeCtx({ faces: [{ body: 0, face: 2 }], edges: [], bodies: [] }));
  assert.equal(cylHandles.length, 1);
  assert.equal(cylHandles[0].id, 'smart:cylinder-resize');
  assert.equal(cylHandles[0].commandId, 'transform-face');
  assert.equal(cylHandles[0].initialValue, 5);
  assert.deepEqual(cylHandles[0].dir, [1, 0, 0]);

  // 3. 3D Edge between Top & Right planar faces -> Bisector Fillet + Adjacent Face Slide
  const edgeFilletHandles = resolveSmartDirectHandles(makeCtx({ faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] }), 'fillet');
  assert.equal(edgeFilletHandles.length, 2);
  assert.equal(edgeFilletHandles[0].id, 'smart:edge-fillet');
  assert.equal(edgeFilletHandles[0].commandId, 'fillet');
  assert.equal(edgeFilletHandles[0].shiftCommandId, 'chamfer');
  assert.ok(edgeFilletHandles[0].dir[0] < 0 && edgeFilletHandles[0].dir[2] < 0, 'inward bisector must point into solid (-X, -Z)');

  assert.equal(edgeFilletHandles[1].id, 'smart:edge-slide-face');
  assert.equal(edgeFilletHandles[1].commandId, 'offset-face');
  assert.deepEqual(edgeFilletHandles[1].targetSelection.faces, [{ body: 0, face: 1 }]);
  assert.deepEqual(edgeFilletHandles[1].dir, [1, 0, 0]);

  // 4. Chamfer primary mode switches bisector handle to chamfer
  const edgeChamferHandles = resolveSmartDirectHandles(makeCtx({ faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] }), 'chamfer');
  assert.equal(edgeChamferHandles[0].kind, 'edge-chamfer');
  assert.equal(edgeChamferHandles[0].commandId, 'chamfer');
  assert.equal(edgeChamferHandles[0].valueKey, 'distance');

  // 5. Open boundary edge produces no smart handles
  const boundaryHandles = resolveSmartDirectHandles(makeCtx({ faces: [], edges: [{ body: 0, edge: 1 }], bodies: [] }));
  assert.equal(boundaryHandles.length, 0);
});
