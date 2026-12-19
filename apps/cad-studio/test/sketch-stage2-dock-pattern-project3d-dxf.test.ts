import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BodyResult } from '@barocss/cad-model/engine';
import { standardPlane, xyPlane, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { MODIFY_FLYOUT_TOOLS, SHAPE_FLYOUT_TOOLS } from '../src/sketch/sketchToolDockModel';
import {
  applyAssociativeMirror2D,
  applyCircularSketchPattern2D,
  applyLinearSketchPattern2D,
  syncAssociativeMirrorsOnShapes,
} from '../src/sketch/sketchPattern2d';
import { executeProject3DToSketch, intersectBodiesWithSketchPlane } from '../src/sketch/project3dToSketch';
import { readSharedSketchClipboard, writeSharedSketchClipboard } from '../src/ui/useCanvasVnSnapAndClipboard';
import { beautifyFreehandStroke } from '../src/sketch/inkBeautifier';
import { exportCleanSketchStateDxf } from '../src/sketch/cleanSketchDxf';

describe('PR 2 — 2D Sketch Dock Flyouts, Associative Mirror, 2D Pattern, 3D Projection, Ink Beautifier & Clean DXF', () => {
  it('exposes restored Shape/Modify flyout tools and live-syncs Associative Mirror + Linear/Circular 2D Patterns', () => {
    const shapeIds = SHAPE_FLYOUT_TOOLS.map(t => t.tool);
    assert.ok(shapeIds.includes('spline') && shapeIds.includes('equation-curve') && shapeIds.includes('band'));
    const modIds = MODIFY_FLYOUT_TOOLS.map(t => t.id);
    assert.ok(modIds.includes('pattern') && modIds.includes('project-3d') && modIds.includes('export-clean-dxf'));

    const srcRect: SketchShape = { kind: 'rectangle', a: [10, 0], b: [30, 20] };
    const assoc = applyAssociativeMirror2D([srcRect], [0], { a: [0, -50], b: [0, 50] });
    assert.equal(assoc.ok, true);
    if (!assoc.ok) return;
    const synced = syncAssociativeMirrorsOnShapes([{ kind: 'rectangle', a: [25, 0], b: [45, 20] }, assoc.shapes[1]], assoc.relations);
    assert.equal(synced.shapes.length, 2);

    const lin = applyLinearSketchPattern2D([srcRect], { targetIndices: [0], countX: 3, spacingX: 30, countY: 2, spacingY: 25 });
    assert.equal(lin.ok, true);
    if (lin.ok) assert.equal(lin.shapes.length, 6);

    const circ = applyCircularSketchPattern2D([{ kind: 'circle', c: [30, 0], r: 4 }], { targetIndices: [0], center: [0, 0], count: 6, totalAngleDeg: 360 });
    assert.equal(circ.ok, true);
    if (circ.ok) assert.equal(circ.shapes.length, 6);
  });

  it('projects & intersects 3D bodies onto sketch plane, shares cross-sketch clipboard, beautifies ink, and exports 1:1 Clean DXF', () => {
    const cubeBody = {
      key: 'b0',
      mesh: {
        positions: new Float32Array([-10, -10, 0, 10, -10, 0, 10, 10, 0, -10, 10, 0, -10, -10, 20, 10, -10, 20, 10, 10, 20, -10, 10, 20]),
        normals: new Float32Array(24),
        faceOfVertex: new Uint32Array(8),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 2, 6, 7, 2, 7, 3, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2]),
        faces: [],
        edgeLines: new Float32Array(0),
        edgeOfSegment: new Uint32Array(0),
        edges: [{ index: 0, faces: [0, 1], a: [-10, 0, 20], b: [10, 0, 20], straight: true }],
        bounds: { min: [-10, -10, 0], max: [10, 10, 20] },
      },
    } as unknown as BodyResult;
    assert.equal(intersectBodiesWithSketchPlane([cubeBody], standardPlane('xz')).length, 1);
    assert.equal(executeProject3DToSketch({ existingShapes: [], bodies: [cubeBody], plane: xyPlane(), mode: 'edges' }).ok, true);

    writeSharedSketchClipboard({ version: 1, shapes: [{ kind: 'circle', c: [5, 5], r: 8 }], anchor: [5, 5] });
    assert.equal(readSharedSketchClipboard()?.shapes.length, 1);
    writeSharedSketchClipboard(null);

    const circlePts: [number, number][] = Array.from({ length: 37 }, (_, i) => [20 + Math.cos((i / 36) * Math.PI * 2) * 15, -10 + Math.sin((i / 36) * Math.PI * 2) * 15]);
    const beautified = beautifyFreehandStroke(circlePts);
    assert.equal(beautified.recognized, true);

    const sk: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      done: [
        { kind: 'circle', c: [0, 0], r: 12 },
        { kind: 'polygon', closed: false, construction: true, points: [[-50, 0], [50, 0]], bulges: [0, 0] },
      ],
      shape: { kind: 'polygon', closed: true, points: [[-20, -20], [20, -20], [20, 20], [-20, 20]], bulges: [0, 0.41421356, 0, 0] },
    };
    const dxfRes = exportCleanSketchStateDxf(sk);
    assert.equal(dxfRes.ok, true);
    if (dxfRes.ok) {
      assert.equal(dxfRes.entityCount, 2);
      assert.ok(dxfRes.dxf.includes('\r\nCIRCLE\r\n') && dxfRes.dxf.includes('\r\n42\r\n0.414214'));
    }
  });
});
