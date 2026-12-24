import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defaultDrawing, type DrawingDimension, type DrawingSettings, type SheetLayout } from '@barocss/cad-model/drawing';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  clampTableAt,
  commitStandardViewDrag,
  commitTableDrag,
  hitPlacedTable,
  hitStandardView,
  previewLayoutWithViewDelta,
} from '../src/ui/drawing/sheetViewDrag';
import { computeDimensionPaperAabbs } from '../src/ui/drawing/drawingAutoDimFit';
import { applyUnfoldedSheet3DOverride, buildUnfoldedSheet3DBody } from '../src/sheet/sheetUnfold3d';

const LAYOUT: SheetLayout = {
  size: [297, 210],
  scale: 1,
  fits: true,
  frame: [10, 10, 287, 200],
  title: [167, 168, 287, 200],
  views: {
    top: { id: 'top', scale: 1, origin: [40, 60], box: [30, 20, 110, 70] },
    front: { id: 'front', scale: 1, origin: [40, 140], box: [30, 100, 110, 150] },
    right: { id: 'right', scale: 1, origin: [160, 140], box: [150, 100, 220, 150] },
    iso: { id: 'iso', scale: 1, origin: [160, 60], box: [150, 20, 230, 80] },
  },
};

test('hitPlacedTable, clampTableAt, and commitTableDrag move a BOM table cleanly', () => {
  const settings: DrawingSettings = {
    ...defaultDrawing(),
    tables: [{ id: 'bom', from: 'bom' }],
  };
  const placed = [{ id: 'bom', box: [12, 170, 132, 194] as const }];
  const hit = hitPlacedTable([50, 180], placed, settings.tables);
  assert.equal(hit?.id, 'bom');
  assert.equal(hitPlacedTable([200, 50], placed, settings.tables), null);

  const clamped = clampTableAt([-20, 250], placed[0].box, LAYOUT.frame);
  assert.deepEqual(clamped, [12, 174]);

  const next = commitTableDrag(settings, 'bom', [25.44, 165.26]);
  assert.deepEqual(next.tables?.[0].at, [25.4, 165.3]);
  assert.equal(next.tables?.[0].corner, 'top-left');
});

test('hitStandardView, previewLayoutWithViewDelta, and commitStandardViewDrag move standard views cleanly', () => {
  const hit = hitStandardView([180, 50], LAYOUT);
  assert.equal(hit?.id, 'iso');
  assert.equal(hitStandardView([5, 5], LAYOUT), null);

  const preview = previewLayoutWithViewDelta(LAYOUT, 'iso', [15, -10]);
  assert.deepEqual(preview.views.iso.origin, [175, 50]);
  assert.deepEqual(preview.views.iso.box, [165, 10, 245, 70]);
  assert.deepEqual(preview.views.top.origin, LAYOUT.views.top.origin);

  const s1 = commitStandardViewDrag(defaultDrawing(), 'iso', [15, -10]);
  assert.deepEqual(s1.viewOffsets, { iso: [15, -10] });
  const s2 = commitStandardViewDrag(s1, 'iso', [-15, 10]);
  assert.equal(s2.viewOffsets, undefined);
});

test('#1441: 3D Unfold / Refold builds unfolded 3D flat-plate mesh and toggles cleanly without mutating folded body', () => {
  const foldedBody = {
    key: 'b1',
    ref: { node: 2, side: 'solid' },
    thickness: 1.5,
    flat: {
      box: { min: [0, 0], max: [55, 44.834] },
      thickness: 1.5,
      bends: [{ a: [30, 0], b: [30, 44.834] }],
    },
    mesh: {
      positions: new Float32Array([0, 0, 0, 30, 0, 0, 30, 44, 20]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
      bounds: { min: [0, 0, 0], max: [30, 44, 20] },
      faces: [],
      edges: [],
      faceOfVertex: new Float32Array([0, 0, 0]),
    },
  } as unknown as BodyResult;

  const unfolded = buildUnfoldedSheet3DBody(foldedBody);
  assert.ok(unfolded, 'should build 3D unfolded mesh');
  const dx = unfolded.mesh.bounds.max[0] - unfolded.mesh.bounds.min[0];
  const dy = unfolded.mesh.bounds.max[1] - unfolded.mesh.bounds.min[1];
  const dz = unfolded.mesh.bounds.max[2] - unfolded.mesh.bounds.min[2];
  assert.ok(Math.abs(dx - 55) < 1e-4, `unfolded width should be 55 mm, got ${dx}`);
  assert.ok(Math.abs(dy - 44.834) < 1e-4, `unfolded height should be 44.834 mm, got ${dy}`);
  assert.ok(Math.abs(dz - 1.5) < 1e-4, `unfolded thickness should be 1.5 mm, got ${dz}`);

  // Toggle on/off via applyUnfoldedSheet3DOverride
  const bodies = [foldedBody];
  assert.equal(applyUnfoldedSheet3DOverride(bodies, new Set()), bodies, 'empty set returns original array');
  const shownUnfolded = applyUnfoldedSheet3DOverride(bodies, new Set(['b1']));
  assert.notEqual(shownUnfolded[0], foldedBody);
  assert.ok(Math.abs((shownUnfolded[0]!.mesh.bounds.max[2] - shownUnfolded[0]!.mesh.bounds.min[2]) - 1.5) < 1e-4);
});

test('#1441: computeDimensionPaperAabbs includes dimension extension lines & text margin and SheetSettings uses overlap-free placement', () => {
  const dims: DrawingDimension[] = [
    { id: 'd1', kind: 'linear', view: 'top', a: [0, 0], b: [32, 0], place: [16, -15], auto: true } as unknown as DrawingDimension,
  ];
  const boxes = computeDimensionPaperAabbs(dims, LAYOUT, 6);
  assert.equal(boxes.length, 1);
  assert.ok(boxes[0]![2] - boxes[0]![0] >= 32 + 12, 'dimension AABB must include full span + margin');

  const sheetSettingsSrc = readFileSync(resolve(process.cwd(), 'src/ui/drawing/SheetSettings.tsx'), 'utf8');
  assert.match(sheetSettingsSrc, /placeSectionAvoidingDimensionOverlap/);
  const singleBodySrc = readFileSync(resolve(process.cwd(), 'src/ui/SelectionSingleBodyCard.tsx'), 'utf8');
  assert.match(singleBodySrc, /data-sheet-unfold-3d-toggle/);
});
