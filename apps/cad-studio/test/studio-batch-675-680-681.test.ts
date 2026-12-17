import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Polygon, SketchState } from '@barocss/cad-model/sketch';
import {
  collectFilletableSketchCorners,
  evaluateInteractiveCornerFillet,
  restoreSharpCornerFromFilletArc,
} from '../src/sketch/sketchCornerFillet';
import {
  canDeleteSketchSelection,
  deleteSketchSelection,
} from '../src/sketch/deleteSketchSelection';

function makeSketch(shape: SketchState['shape'], overrides: Partial<SketchState> = {}): SketchState {
  return {
    plane: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] },
    tool: 'select',
    shape,
    done: [],
    picked: [],
    editDim: null,
    ...overrides,
  } as unknown as SketchState;
}

describe('Studio Batch #675, #680, #681 regressions', () => {
  it('#675: existing R4 corner fillet arc is targetable and can be re-edited analytically to R2', () => {
    const tri: Polygon = {
      kind: 'polygon',
      points: [[0, 0], [32, 0], [0, 22]],
      closed: true,
    };
    const sk0 = makeSketch(tri);
    const corners0 = collectFilletableSketchCorners(sk0);
    const originCorner = corners0.find(c => Math.hypot(c.point[0], c.point[1]) < 1e-6);
    assert.ok(originCorner, 'sharp corner at origin should be filletable');

    const r4 = evaluateInteractiveCornerFillet(sk0, originCorner, 4);
    assert.equal(r4.ok, true);
    if (!r4.ok) return;

    const skR4 = makeSketch(r4.updatedShape);
    const cornersAfterR4 = collectFilletableSketchCorners(skR4);
    const existingArcTarget = cornersAfterR4.find(c => c.existingArcEdgeIndex !== undefined);
    assert.ok(existingArcTarget, 'existing R4 fillet arc must remain targetable for re-edit');

    const restored = restoreSharpCornerFromFilletArc(r4.updatedShape, existingArcTarget.existingArcEdgeIndex!);
    assert.ok(restored);
    assert.ok(Math.hypot(restored.sharpPoint[0], restored.sharpPoint[1]) < 1e-3);

    const r2 = evaluateInteractiveCornerFillet(skR4, existingArcTarget, 2);
    assert.equal(r2.ok, true);
    if (!r2.ok) return;
    assert.ok(r2.arc && Math.abs(r2.arc.radius - 2) < 1e-3, 're-edited fillet arc radius should be R2');
  });

  it('#680 / #681: Delete removes active/selected ellipses and done-list shapes', () => {
    const ellipsePoly: Polygon = {
      kind: 'polygon',
      points: [[10, 0], [0, 6], [-10, 0], [0, -6]],
      bulges: [0.4142, 0.4142, 0.4142, 0.4142],
      closed: true,
      ellipse: { center: [0, 0], rx: 10, ry: 6, angle: 0 },
    } as unknown as Polygon;

    const skEllipse = makeSketch(ellipsePoly, { tool: 'select' });
    assert.equal(canDeleteSketchSelection(skEllipse), true);
    const delEllipse = deleteSketchSelection(skEllipse);
    assert.equal(delEllipse.changed, true);
    assert.equal(delEllipse.next.shape, null);

    const linePoly: Polygon = {
      kind: 'polygon',
      points: [[0, 0], [20, 0]],
      closed: false,
    };
    const skSelectedLine = makeSketch(linePoly, { tool: 'select' });
    assert.equal(canDeleteSketchSelection(skSelectedLine, null, [0]), true);
    const delLine = deleteSketchSelection(skSelectedLine, { selectedShapeIndices: [0] });
    assert.equal(delLine.changed, true);
    assert.equal(delLine.next.shape, null);
  });
});
