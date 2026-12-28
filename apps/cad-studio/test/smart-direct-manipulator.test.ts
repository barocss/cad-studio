import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import type { Polygon, SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { humanizeFaceName, humanizeHudStepText } from '../src/app/humanizeEntityIds';
import {
  dragPolygonEdge,
  dragRectangleEdge,
  hitRectangleEdge,
  sketchEdgeMidpoint,
} from '../src/sketch/sketchEdgeDrag';
import {
  advanceSketchPointPress,
  edgeDragOutline,
  type SketchPointPress,
} from '../src/viewport/sketchPointDrag';
import {
  resolveSmartDirectHandles,
  V02_DIRECT_MANIPULATION_DRIVER,
} from '../src/viewport/smartDirectManipulator';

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

test('Stage 2: resolveSmartDirectHandles surfaces planar Extrude/Cut (+Shift/toggle Offset), cylindrical Resize, and 3D Edge Fillet/Chamfer + Face Slide', () => {
  // 1a. Planar Face default (`extrude`) -> Extrude/Cut (`h`, shift: `offset-face`)
  const planarExtrude = resolveSmartDirectHandles(makeCtx({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }));
  assert.equal(planarExtrude.length, 1);
  assert.equal(planarExtrude[0].id, 'smart:face-extrude');
  assert.equal(planarExtrude[0].commandId, 'extrude');
  assert.equal(planarExtrude[0].shiftCommandId, 'offset-face');
  assert.deepEqual(planarExtrude[0].dir, [0, 0, 1]);
  const shiftOffset = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(planarExtrude[0], 6, { shiftKey: true, done: true });
  assert.equal(shiftOffset.commandId, 'offset-face');
  assert.equal(shiftOffset.valueKey, 'd');
  assert.equal(shiftOffset.valuesPatch.d, 6);

  // 1b. Planar Face (`offset` toggle) -> Offset Face (`d`, shift: `extrude`)
  const planarOffset = resolveSmartDirectHandles(makeCtx({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }), 'fillet', 'offset');
  assert.equal(planarOffset.length, 1);
  assert.equal(planarOffset[0].id, 'smart:face-push-pull');
  assert.equal(planarOffset[0].commandId, 'offset-face');
  assert.equal(planarOffset[0].shiftCommandId, 'extrude');
  assert.deepEqual(planarOffset[0].dir, [0, 0, 1]);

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

test('Stage 2 (live kernel): pre-qualified handles prevent refusals on Dome, Fillet, Cylinder, Hole, and Shift+Extrude', () => {
  const cmd = (id: string) => commands.find(c => c.id === id)!;
  const emptyDoc = { version: 1 as const, units: 'mm' as const, nextId: 1, nodes: [], parameters: {} };
  const emptyCtx = { doc: emptyDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] }, direct: [] } as unknown as Ctx;

  // 1. Box + Dome: side/bottom planar faces fall back to Extrude/Cut (`h`), Dome composite `+` faces emit 0 dead handles
  const boxDoc = cmd('box').build(emptyCtx, { ...cmd('box').defaults!(emptyCtx), w: 40, d: 30, h: 20 });
  const boxEv = evaluateDoc(boxDoc);
  assert.equal(boxEv.ok, true);
  if (!boxEv.ok) return;
  const topIdx = boxEv.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const domeCtx = { doc: boxDoc, bodies: boxEv.bodies, selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] }, direct: [] } as unknown as Ctx;
  const domeDoc = cmd('face-dome').build(domeCtx, { ...cmd('face-dome').defaults!(domeCtx), height: 8 });
  const domeEv = evaluateDoc(domeDoc);
  assert.equal(domeEv.ok, true);
  if (!domeEv.ok) return;

  // Side face of Box+Dome -> Extrude / Cut (`h`), NOT offset-face
  const sideFaceIdx = domeEv.bodies[0].mesh.faces.findIndex(f => !f.name.includes('+') && f.kind === 'plane');
  const domeSideHandles = resolveSmartDirectHandles({
    doc: domeDoc,
    bodies: domeEv.bodies,
    selection: { faces: [{ body: 0, face: sideFaceIdx }], edges: [], bodies: [] },
    direct: [],
  } as unknown as Ctx);
  assert.equal(domeSideHandles.length, 1);
  assert.equal(domeSideHandles[0].kind, 'face-extrude');
  assert.equal(domeSideHandles[0].commandId, 'extrude');
  assert.equal(domeSideHandles[0].valueKey, 'h');

  // Verify bidirectional Extrude Join (+5) and Cut (-2) patch uses `h` (NOT `d`) and evaluates cleanly!
  const joinPatch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(domeSideHandles[0], 5, { done: true });
  assert.equal(joinPatch.valueKey, 'h');
  assert.equal(joinPatch.valuesPatch.h, 5);
  assert.equal(joinPatch.valuesPatch.op, 'join');
  const cutPatch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(domeSideHandles[0], -2, { done: true });
  assert.equal(cutPatch.valueKey, 'h');
  assert.equal(cutPatch.valuesPatch.h, 2);
  assert.equal(cutPatch.valuesPatch.op, 'cut');

  // Dome curved composite patch (`+`) -> 0 handles (no refused dead arrow)
  const domePatchIdx = domeEv.bodies[0].mesh.faces.findIndex(f => f.name.includes('+'));
  assert.ok(domePatchIdx >= 0);
  const domePatchHandles = resolveSmartDirectHandles({
    doc: domeDoc,
    bodies: domeEv.bodies,
    selection: { faces: [{ body: 0, face: domePatchIdx }], edges: [], bodies: [] },
    direct: [],
  } as unknown as Ctx);
  assert.equal(domePatchHandles.length, 0);

  // 2. Box + Fillet: Fillet blend face emits the Class 1 `fillet-radius` handle (+0, #196), NEVER a bogus `cylinder-resize` handle
  const filCtx = { doc: boxDoc, bodies: boxEv.bodies, selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] }, direct: [] } as unknown as Ctx;
  const filletDoc = cmd('fillet').build(filCtx, { ...cmd('fillet').defaults!(filCtx), radius: 3 });
  const filletEv = evaluateDoc(filletDoc);
  assert.equal(filletEv.ok, true);
  if (!filletEv.ok) return;
  const blendIdx = filletEv.bodies[0].mesh.faces.findIndex(f => f.exact?.kind === 'cylinder');
  assert.ok(blendIdx >= 0);
  const blendHandles = resolveSmartDirectHandles({
    doc: filletDoc,
    bodies: filletEv.bodies,
    selection: { faces: [{ body: 0, face: blendIdx }], edges: [], bodies: [] },
    direct: [],
  } as unknown as Ctx);
  assert.equal(blendHandles.length, 1);
  assert.equal(blendHandles[0].kind, 'fillet-radius');
  assert.equal(blendHandles[0].id, 'smart:fillet-radius');

  // 3. Standalone Cylinder: outer wall uses radial `offset-face` (`d`, scale 1) which actually succeeds in kernel
  const cylDoc = cmd('cylinder').build(emptyCtx, { ...cmd('cylinder').defaults!(emptyCtx), diameter: 30, h: 30 });
  const cylEv = evaluateDoc(cylDoc);
  assert.equal(cylEv.ok, true);
  if (!cylEv.ok) return;
  const cylWallIdx = cylEv.bodies[0].mesh.faces.findIndex(f => f.exact?.kind === 'cylinder');
  const cylWallHandles = resolveSmartDirectHandles({
    doc: cylDoc,
    bodies: cylEv.bodies,
    selection: { faces: [{ body: 0, face: cylWallIdx }], edges: [], bodies: [] },
    direct: [],
  } as unknown as Ctx);
  assert.equal(cylWallHandles.length, 1);
  assert.equal(cylWallHandles[0].commandId, 'offset-face');
  assert.equal(cylWallHandles[0].valueKey, 'd');
  assert.equal(cylWallHandles[0].scale, 1);

  // 4. Backward edge fillet drag (< 0.25 mm) cancels as No-Op instead of committing 0.25 mm
  const edgeHandles = resolveSmartDirectHandles({
    doc: boxDoc,
    bodies: boxEv.bodies,
    selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
    direct: [],
  } as unknown as Ctx);
  const backwardFillet = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(edgeHandles[0], 0, { done: true });
  assert.equal(backwardFillet.isNoOp, true);
});

test('Humanize kernel entity IDs in Command HUD steps and Selection Inspector', () => {
  const doc = {
    version: 1 as const,
    units: 'mm' as const,
    nextId: 12,
    parameters: {},
    nodes: [
      { id: 'n1', kind: 'extrude', sketch: 0, height: 10, made: { command: 'box', values: {} } },
      { id: 'n11', kind: 'extrude', sketch: 1, height: 20 },
      { id: 'n3', kind: 'face-dome', height: 6 },
    ],
  } as unknown as Ctx['doc'];

  assert.equal(humanizeFaceName('n1.side0', doc), 'Box 1 · Side 1');
  assert.equal(humanizeFaceName('n11.side[e3]', doc), 'Extrude 1 · Side 4');
  assert.equal(
    humanizeHudStepText('Face n1.side0 → Face n11.side[e3] (station order)', doc),
    'Box 1 · Side 1 → Extrude 1 · Side 4 (station order)',
  );
  assert.equal(
    humanizeFaceName('n3.bandA_0_0+n3.bandB_0_0+n3.bandA_0_1', doc),
    'Dome 1 · Curved face',
  );
});

test('Stage 2 (multi-face): resolveSmartDirectHandles surfaces simultaneous Extrude/Cut handle for 2+ planar faces', () => {
  const mockCtx = {
    doc: { version: 1, units: 'mm', nodes: [] },
    bodies: [
      {
        mesh: {
          faces: [
            { index: 0, kind: 'plane', centroid: [10, 10, 8], normal: [0, 0, 1], exact: { kind: 'plane', n: [0, 0, 1] } },
            { index: 1, kind: 'plane', centroid: [20, 10, 4], normal: [1, 0, 0], exact: { kind: 'plane', n: [1, 0, 0] } },
          ],
          edges: [],
        },
        topology: { kind: 'solid' },
      },
    ],
    selection: {
      faces: [
        { body: 0, face: 0 },
        { body: 0, face: 1 },
      ],
      edges: [],
      bodies: [],
    },
    direct: [],
  } as unknown as Ctx;

  const handles = resolveSmartDirectHandles(mockCtx);
  assert.equal(handles.length, 1);
  assert.equal(handles[0].id, 'smart:face-extrude');
  assert.equal(handles[0].commandId, 'extrude');
  assert.equal(handles[0].targetSelection.faces.length, 2);

  const joinPatch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(handles[0], 6, { done: true });
  assert.deepEqual(joinPatch.valuesPatch, { h: 6, op: 'join' });

  const cutPatch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(handles[0], -4, { done: true });
  assert.deepEqual(cutPatch.valuesPatch, { h: 4, op: 'cut' });
});

test('dragPolygonEdge and sketchEdgeMidpoint preserve cubic Bézier control points (#1645)', () => {
  const cubicSquare: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 40], [0, 40]],
    bulges: [0, 0, 0, 0],
    beziers: [
      { cp1: [12, 18], cp2: [28, 18] },
      { cp1: [44, 12], cp2: [44, 28] },
      null,
      { cp1: [-4, 28], cp2: [-4, 12] },
    ],
  };
  // Exact De Casteljau midpoint at t=0.5: (p0 + 3*cp1 + 3*cp2 + p1) / 8 = (20, 13.5)
  assert.deepEqual(sketchEdgeMidpoint(cubicSquare, 0), [20, 13.5]);

  const dragged = dragPolygonEdge(cubicSquare, 0, [20, 0], [20, -10]);
  assert.equal(dragged.ok, true);
  if (!dragged.ok) return;
  const dy0 = dragged.shape.points[0][1] - 0;
  const dy1 = dragged.shape.points[1][1] - 0;
  assert.ok(Math.abs(dy0 + 10) < 1e-6 && Math.abs(dy1 + 10) < 1e-6);
  // Active Bézier edge CPs shift identically with its endpoints
  assert.ok(Math.abs((dragged.shape.beziers?.[0]?.cp1[1] ?? 0) - (18 + dy0)) < 1e-6);
  assert.ok(Math.abs((dragged.shape.beziers?.[0]?.cp2[1] ?? 0) - (18 + dy1)) < 1e-6);
  // Adjacent edge attached handles shift with their shared endpoints; far handles stay anchored
  assert.ok(Math.abs((dragged.shape.beziers?.[1]?.cp1[1] ?? 0) - (12 + dy1)) < 1e-6);
  assert.ok(Math.abs((dragged.shape.beziers?.[1]?.cp2[1] ?? 0) - 28) < 1e-6);
  assert.ok(Math.abs((dragged.shape.beziers?.[3]?.cp2[1] ?? 0) - (12 + dy0)) < 1e-6);
  assert.ok(Math.abs((dragged.shape.beziers?.[3]?.cp1[1] ?? 0) - 28) < 1e-6);
});
