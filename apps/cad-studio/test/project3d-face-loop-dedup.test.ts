import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { SketchPlane } from '@barocss/cad-model/sketch';
import { executeProject3DToSketch } from '../src/sketch/project3dToSketch';

function makeBoxBody40x30x12(): BodyResult {
  // Bottom face (face 0, Z=0, normal [0,0,-1]) is intentionally listed BEFORE
  // top face (face 1, Z=12, normal [0,0,1]) to verify coplanar preference.
  const positions = new Float32Array([
    // face 0 (bottom, Z=0) — verts 0..3
    0, 0, 0,
    40, 0, 0,
    40, 30, 0,
    0, 30, 0,
    // face 1 (top, Z=12) — verts 4..7
    0, 0, 12,
    40, 0, 12,
    40, 30, 12,
    0, 30, 12,
  ]);
  const faceOfVertex = new Uint32Array([0, 0, 0, 0, 1, 1, 1, 1]);
  const indices = new Uint32Array([
    // bottom face (two triangles)
    0, 2, 1,
    0, 3, 2,
    // top face (two triangles)
    4, 5, 6,
    4, 6, 7,
  ]);
  return {
    key: 'box0',
    ref: { node: 0 },
    mesh: {
      positions,
      normals: new Float32Array(positions.length),
      faceOfVertex,
      indices,
      faces: [
        { index: 0, name: 'bottom_face', normal: [0, 0, -1], area: 1200 },
        { index: 1, name: 'top_face', normal: [0, 0, 1], area: 1200 },
      ],
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Uint32Array(0),
      edges: [
        // Overlapping bottom & top edges along Y=0
        { index: 0, faces: [0], a: [0, 0, 0], b: [40, 0, 0], straight: true, names: ['bottom_edge_0'] },
        { index: 1, faces: [1], a: [0, 0, 12], b: [40, 0, 12], straight: true, names: ['top_edge_0'] },
        // Distinct edge along Y=30
        { index: 2, faces: [1], a: [0, 30, 12], b: [40, 30, 12], straight: true, names: ['top_edge_1'] },
      ],
      bounds: { min: [0, 0, 0], max: [40, 30, 12] },
    },
  } as unknown as BodyResult;
}

const topFacePlane: SketchPlane = {
  origin: [0, 0, 12],
  normal: [0, 0, 1],
  xAxis: [1, 0, 0],
};

describe('3D projection deduplication (#1537)', () => {
  it('projects a box top/bottom parallel face pair as a single loop bound to the coplanar top face', () => {
    const box = makeBoxBody40x30x12();
    const res = executeProject3DToSketch({
      existingShapes: [],
      bodies: [box],
      plane: topFacePlane,
      mode: 'face-loop',
    });
    assert.equal(res.ok, true);
    assert.equal(res.addedIndices.length, 1, `expected 1 projected loop (no duplicate bottom face), got ${res.addedIndices.length}`);
    assert.equal(res.projectedRefs.length, 1, `expected 1 projectedRef, got ${res.projectedRefs.length}`);
    assert.equal(res.projectedRefs[0]?.entityName, 'top_face', 'coplanar top_face must win over distant bottom_face');
  });

  it('deduplicates overlapping 2D projections when projecting edges without explicit selection', () => {
    const box = makeBoxBody40x30x12();
    const res = executeProject3DToSketch({
      existingShapes: [],
      bodies: [box],
      plane: topFacePlane,
      mode: 'edges',
    });
    assert.equal(res.ok, true);
    assert.equal(res.addedIndices.length, 2, `expected 2 unique edge projections (3D overlap deduped), got ${res.addedIndices.length}`);
    assert.equal(res.projectedRefs.length, 2);
  });

  it('deduplicates explicit face-loop, edge, pickedShapes, and intersect projections against existingShapes and within batch', () => {
    const box = makeBoxBody40x30x12();
    // 1. Explicit duplicate face selection (both parallel bottom & top faces)
    const selFacesDup = executeProject3DToSketch({
      existingShapes: [],
      bodies: [box],
      plane: topFacePlane,
      mode: 'face-loop',
      selection3D: { faces: [{ body: 0, face: 0 }, { body: 0, face: 1 }], edges: [], bodies: [] },
    });
    assert.equal(selFacesDup.ok, true);
    assert.equal(selFacesDup.addedIndices.length, 1);
    assert.equal(selFacesDup.projectedRefs.length, 1);

    // 2. Re-running Shift+U when an identical 40×30 rectangle already exists must not emit a duplicate
    const reRun = executeProject3DToSketch({
      existingShapes: selFacesDup.shapes,
      bodies: [box],
      plane: topFacePlane,
      mode: 'face-loop',
    });
    assert.equal(reRun.ok, false);
    assert.equal(reRun.addedIndices.length, 0);

    // 3. Explicit overlapping edge selection (bottom Y=0 and top Y=0)
    const selEdgesDup = executeProject3DToSketch({
      existingShapes: [],
      bodies: [box],
      plane: topFacePlane,
      mode: 'edges',
      selection3D: { faces: [], edges: [{ body: 0, edge: 0 }, { body: 0, edge: 1 }, { body: 0, edge: 2 }], bodies: [] },
    });
    assert.equal(selEdgesDup.ok, true);
    assert.equal(selEdgesDup.addedIndices.length, 2);
    assert.equal(selEdgesDup.projectedRefs.length, 2);

    // 4. Duplicate pickedShapes against existingShapes
    const dupPick = executeProject3DToSketch({
      existingShapes: selFacesDup.shapes,
      bodies: [box],
      plane: topFacePlane,
      mode: 'face-loop',
      pickedShapes: selFacesDup.projectedShapes,
      pickedProjectedRefs: selFacesDup.projectedRefs,
    });
    assert.equal(dupPick.ok, false);
    assert.equal(dupPick.addedIndices.length, 0);
  });
});
