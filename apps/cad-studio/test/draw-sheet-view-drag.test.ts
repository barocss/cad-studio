import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defaultDrawing, layoutSheet, projectViews, type DrawingDimension, type DrawingSettings, type SheetLayout } from '@barocss/cad-model/drawing';
import { starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { partSnapshot, type BodyResult } from '@barocss/cad-model/engine';
import {
  clampTableAt,
  commitStandardViewDrag,
  commitTableDrag,
  hitPlacedTable,
  hitStandardView,
  previewLayoutWithViewDelta,
  resolveOrthographicDragDeltas,
} from '../src/ui/drawing/sheetViewDrag';
import { computeDimensionPaperAabbs } from '../src/ui/drawing/drawingAutoDimFit';
import { applyUnfoldedSheet3DOverride, buildUnfoldedSheet3DBody } from '../src/sheet/sheetUnfold3d';
import { isDrawingOnlyHistoryStep, registerDrawingUndoIsolation } from '../src/drawing/drawingUndoIsolation';
import { createStudioHistoryControls } from '../src/state/studioHistoryControls';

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

test('#1606: Drawing undo isolation keeps consecutive view moves separate and blocks cross-contaminating 3D model features', () => {
  const base3dDoc = starterDoc();
  const docWithFillet: StudioDoc = {
    ...base3dDoc,
    nodes: [...base3dDoc.nodes, { kind: 'fillet', radius: 4, edges: [] } as unknown as StudioDoc['nodes'][number]],
  };
  const docAfterFrontMove: StudioDoc = {
    ...docWithFillet,
    drawing: commitStandardViewDrag(defaultDrawing(), 'front', [10, 5]),
  };
  const docAfterTopMove: StudioDoc = {
    ...docAfterFrontMove,
    drawing: commitStandardViewDrag(docAfterFrontMove.drawing!, 'top', [0, -8]),
  };

  // Pure drawing edits are isolated; 3D node edits are NOT drawing-only.
  assert.equal(isDrawingOnlyHistoryStep(docWithFillet, docAfterFrontMove), true);
  assert.equal(isDrawingOnlyHistoryStep(docAfterFrontMove, docAfterTopMove), true);
  assert.equal(isDrawingOnlyHistoryStep(base3dDoc, docWithFillet), false);

  let currentDoc = docAfterTopMove;
  let undoStack = [{ doc: base3dDoc }, { doc: docWithFillet }, { doc: docAfterFrontMove }];
  let redoStack: { doc: StudioDoc }[] = [];
  const blockedDirections: string[] = [];
  let replayCount = 0;

  const dispose = registerDrawingUndoIsolation(dir => blockedDirections.push(dir));
  try {
    const makeControls = () => createStudioHistoryControls({
      document: {
        current: currentDoc,
        undo: undoStack,
        redo: redoStack,
        replay: forward => {
          replayCount += 1;
          if (!forward) {
            const popped = undoStack.pop();
            if (popped) {
              redoStack.push({ doc: currentDoc });
              currentDoc = popped.doc;
            }
          }
        },
      },
      sketch: { editing: false, availability: null, replay: () => {} },
      cage: null,
      skeleton: null,
    });

    // 1st Undo: reverses TOP move only
    let ctrl = makeControls();
    assert.equal(ctrl.undo.disabled, false);
    ctrl.replay(false);
    assert.equal(replayCount, 1);
    assert.equal(currentDoc, docAfterFrontMove);

    // 2nd Undo: reverses FRONT move only
    ctrl = makeControls();
    assert.equal(ctrl.undo.disabled, false);
    ctrl.replay(false);
    assert.equal(replayCount, 2);
    assert.equal(currentDoc, docWithFillet);

    // 3rd Undo: reaches 3D model feature (fillet) — MUST BE BLOCKED in Drawing workspace!
    ctrl = makeControls();
    assert.equal(ctrl.undo.disabled, true);
    ctrl.replay(false);
    assert.equal(replayCount, 2, '3D model feature must NEVER be undone from Drawing workspace');
    assert.equal(currentDoc, docWithFillet);
    assert.deepEqual(blockedDirections, ['undo']);
  } finally {
    dispose();
  }
});

test('#1607: Orthographic projection alignment locks TOP in X and RIGHT in Y when moving FRONT, and 1:2 scale shrinks ISO proportionally', () => {
  // Moving base view FRONT by [+12, -8] moves TOP by [+12, 0] and RIGHT by [0, -8]
  assert.deepEqual(resolveOrthographicDragDeltas('front', [12, -8]), {
    front: [12, -8],
    top: [12, 0],
    right: [0, -8],
  });
  const preview = previewLayoutWithViewDelta(LAYOUT, 'front', [12, -8]);
  assert.equal(preview.views.front.origin[0], LAYOUT.views.front.origin[0] + 12);
  assert.equal(preview.views.front.origin[1], LAYOUT.views.front.origin[1] - 8);
  assert.equal(preview.views.top.origin[0], LAYOUT.views.top.origin[0] + 12);
  assert.equal(preview.views.top.origin[1], LAYOUT.views.top.origin[1]);
  assert.equal(preview.views.right.origin[0], LAYOUT.views.right.origin[0]);
  assert.equal(preview.views.right.origin[1], LAYOUT.views.right.origin[1] - 8);

  // Projected views constrain to their projection axis unless freeMove (Shift) is enabled
  assert.deepEqual(resolveOrthographicDragDeltas('top', [15, -10]), { top: [0, -10] });
  assert.deepEqual(resolveOrthographicDragDeltas('right', [15, -10]), { right: [15, 0] });
  assert.deepEqual(resolveOrthographicDragDeltas('top', [15, -10], true), { top: [15, -10] });

  // 1:2 sheet scale scales ISOMETRIC view proportionally (50% of 1:1 width & height)
  const doc = starterDoc();
  const snap = partSnapshot(doc);
  const views = projectViews(snap.outputs.map(o => o.brep)).views;
  const layout1 = layoutSheet(views, { ...defaultDrawing(), scale: 1 });
  const layoutHalf = layoutSheet(views, { ...defaultDrawing(), scale: 0.5 });
  const isoW1 = layout1.views.iso.box[2] - layout1.views.iso.box[0];
  const isoH1 = layout1.views.iso.box[3] - layout1.views.iso.box[1];
  const isoW2 = layoutHalf.views.iso.box[2] - layoutHalf.views.iso.box[0];
  const isoH2 = layoutHalf.views.iso.box[3] - layoutHalf.views.iso.box[1];
  assert.ok(Math.abs(isoW2 - isoW1 * 0.5) < 1e-3, `Expected ISO width ${isoW1 * 0.5}, got ${isoW2}`);
  assert.ok(Math.abs(isoH2 - isoH1 * 0.5) < 1e-3, `Expected ISO height ${isoH1 * 0.5}, got ${isoH2}`);
});

test('#1696 drawing recovery targets count authored annotations and history labels BOM toggles accurately', async () => {
  const { createDocumentTabDocStore } = await import('../src/app/documentTabDocs.ts');
  const { createDefaultDocumentTabs } = await import('../src/app/documentTabs.ts');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls.ts');
  const { emptyDoc } = await import('@barocss/cad-model/doc');
  const { studioT } = await import('../src/i18n/studioI18n.ts').then(m => ({ studioT: m.t }));

  const initialTabs = createDefaultDocumentTabs();
  const asmTab = { id: 'tab-assembly-1', kind: 'assembly' as const, title: 'Assembly 1', workspaceTarget: 'Design' as const };
  const tabs = [...initialTabs.tabs.filter(t => t.id !== 'tab-assembly-1'), asmTab];
  const store = createDocumentTabDocStore(initialTabs);
  const partDoc = { ...emptyDoc(), nodes: [{ kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [30, 35] }, { kind: 'extrude', sketch: 0, height: 30 }] } as never;
  const asmDoc = {
    ...emptyDoc(),
    instances: [{ id: 'i1', source: 'part', doc: partDoc, xform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }],
    drawing: {
      sheet: 'A4',
      orientation: 'y-',
      sections: [{ id: 'A', view: 'front', at: 15 }],
      dimensions: [{ id: 'd1', kind: 'linear', view: 'front', orient: 'horizontal' }, { id: 'd2', kind: 'linear', view: 'front', orient: 'vertical' }],
      frames: [{ id: 'f1', view: 'front', characteristic: 'position', value: 0.1, place: [0, 0], datums: [] }],
      tables: [{ id: 't1', from: 'bom', at: [0, 0] }],
      balloons: true,
    },
  } as never;
  store.hydrateAllDocs({ root: partDoc, 'tab-assembly-1': asmDoc }, 'root');
  const targets = store.findDrawingCapableSlots(tabs, partDoc, null);
  assert.equal(targets.length, 2);
  assert.equal(targets[0]!.tab.id, 'tab-assembly-1', 'authored Assembly drawing with annotations must sort ahead of blank Part drawing');
  assert.equal(targets[0]!.annotationCount, 6);
  assert.equal(targets[1]!.annotationCount, 0);

  // BOM add/remove history action label must say BOM, never Drawing dimension
  const baseWithSheet = { ...emptyDoc(), drawing: { sheet: 'A4', dimensions: [] } } as never;
  const afterBom = { ...emptyDoc(), drawing: { sheet: 'A4', dimensions: [], tables: [{ id: 'bom', from: 'bom', at: [0, 0] }], balloons: true } } as never;
  assert.equal(describeHistoryAction(emptyDoc(), afterBom, 'ko'), studioT('ko', 'history.action.drawingBom'));
  assert.equal(describeHistoryAction(baseWithSheet, afterBom, 'ko'), studioT('ko', 'history.action.drawingBom'));
  assert.equal(describeHistoryAction(afterBom, baseWithSheet, 'ko'), studioT('ko', 'history.action.drawingBom'));
  assert.equal(describeHistoryAction(afterBom, emptyDoc(), 'ko'), studioT('ko', 'history.action.drawingBom'));
});
