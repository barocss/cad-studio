import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { emptyDoc, starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import {
  createDocumentTabDocStore,
  resolveTabSlotSaveIdentity,
  ROOT_DOC_SLOT_ID,
} from '../src/app/documentTabDocs.ts';
import {
  addDocumentTab,
  createDefaultDocumentTabs,
  duplicateDocumentTab,
  renameDocumentTab,
} from '../src/app/documentTabs.ts';
import { DESIGN_RIBBON_DOMAINS } from '../src/app/designRibbonDomains.ts';
import {
  hasRecoverableContent,
  recoveryText,
} from '../src/app/recovery.ts';
import { findMissingI18nKeys } from '../src/i18n/studioI18n.ts';
import {
  computeScaledBox,
  computeShapeBounds,
  formatSelectionDimensionLabel,
  scaleShapeFromBox,
} from '../src/sketch/sketch2dTransform.ts';
import {
  applyInstantPostDrawSize,
  formatAdaptiveDimensionMm,
  formatLiveDrawSizeLabel,
  resolveZoomAdaptiveSnapStep,
} from '../src/sketch/sketchUxV2.ts';
import {
  clipHiddenEdgeSegment,
  clipSegmentToNearPlane3D,
  MAX_EDGE_SUBDIVISIONS,
} from '../src/viewport/cpuHiddenEdgeSubdivision.ts';
import {
  resolveSmartDirectHandles,
  V02_DIRECT_MANIPULATION_DRIVER,
} from '../src/viewport/smartDirectManipulator.ts';
import { evaluatePart } from '@barocss/cad-model/engine';

test('#1117: Multi-tab document slots maintain distinct save identities, project bindings, and dirty recovery isolation', () => {
  let tabState = createDefaultDocumentTabs('2026-12-20T00:00:00.000Z');
  const part1 = tabState.tabs.find(t => t.id === 'tab-part-1')!;
  const assy1 = tabState.tabs.find(t => t.id === 'tab-assembly-1')!;

  const idPart1 = resolveTabSlotSaveIdentity('Bracket-01', part1);
  const idAssy1 = resolveTabSlotSaveIdentity('Bracket-01.bcad', assy1);
  assert.equal(idPart1.isRootSlot, true);
  assert.equal(idPart1.effectiveSaveName, 'Bracket-01');
  assert.equal(idAssy1.isRootSlot, false);
  assert.equal(idAssy1.effectiveSaveName, 'Bracket-01 - Assembly 1');

  tabState = addDocumentTab(tabState, 'assembly', undefined, '2026-12-20T00:01:00.000Z');
  const assy2 = tabState.tabs.find(t => t.id === tabState.activeTabId)!;
  const idAssy2 = resolveTabSlotSaveIdentity('Bracket-01', assy2);
  assert.equal(idAssy2.isRootSlot, false);
  assert.equal(idAssy2.effectiveSaveName, 'Bracket-01 - Assembly 2');
  assert.notEqual(idAssy2.effectiveSaveName, 'Bracket-01');
  assert.equal(idAssy2.displayLabel, 'Bracket-01 · Assembly 2');

  // Even if user renames extra tab to match root name, effectiveSaveName never collides with root
  const collidedTabs = renameDocumentTab(tabState, assy2.id, 'Bracket-01');
  const collidedAssy2 = collidedTabs.tabs.find(t => t.id === assy2.id)!;
  const idNoCollision = resolveTabSlotSaveIdentity('Bracket-01', collidedAssy2, 'Bracket-01');
  assert.notEqual(idNoCollision.effectiveSaveName.toLowerCase(), 'bracket-01');

  // Per-slot projectBinding & dirty isolation
  const store = createDocumentTabDocStore<{ readonly path: string }>(createDefaultDocumentTabs());
  const rootDoc = starterDoc();
  store.setSlotMeta(ROOT_DOC_SLOT_ID, {
    dirty: true,
    projectBinding: { path: 'Bracket-01.bcad' },
    savedFileName: 'Bracket-01',
  });

  const addTx = store.addTab(assy2, rootDoc, emptyDoc());
  assert.equal(addTx.changed, true);
  assert.equal(addTx.previousSlotId, ROOT_DOC_SLOT_ID);
  assert.equal(addTx.activeSlotId, assy2.id);
  assert.equal(store.getSlotMeta(assy2.id).projectBinding, null);
  assert.equal(store.getSlotMeta(assy2.id).dirty, false);

  // Saving Assembly 2 marks Assembly 2 clean while detecting that Root Part Studio 1 is still dirty!
  const assy2Doc: StudioDoc = { ...emptyDoc(), parameters: { boltPitch: 24 } };
  store.setSlotMeta(assy2.id, {
    dirty: false,
    projectBinding: { path: 'Bracket-01 - Assembly 2.bcad' },
    savedFileName: 'Bracket-01 - Assembly 2',
  });
  const otherDirty = store.findOtherDirtySlot(assy2.id, assy2Doc);
  assert.ok(otherDirty, 'Saving Assembly 2 must preserve unsaved dirty Root Part Studio 1');
  assert.equal(otherDirty.slotId, ROOT_DOC_SLOT_ID);
  assert.equal(otherDirty.doc.nodes.length, rootDoc.nodes.length);

  // Snapshot & hydrate preserves both slots across crash recovery
  const allSlots = store.snapshotAllDocs(assy2Doc);
  assert.equal(allSlots[ROOT_DOC_SLOT_ID]?.nodes.length, rootDoc.nodes.length);
  assert.equal(allSlots[assy2.id]?.parameters.boltPitch, 24);

  const serialized = recoveryText('Bracket-01', 1797775000000, assy2Doc, undefined, {
    slotId: assy2.id,
    tabId: assy2.id,
    tabTitle: assy2.title,
    displayLabel: idAssy2.displayLabel,
    tabState,
    tabSlots: allSlots,
  });
  assert.ok(serialized);
  const parsed = JSON.parse(serialized);
  assert.equal(parsed.displayLabel, 'Bracket-01 · Assembly 2');
  assert.equal(parsed.tabSlots[ROOT_DOC_SLOT_ID].nodes.length, rootDoc.nodes.length);

  // Duplicating a tab detaches projectBinding and marks copy dirty
  const dupTabs = duplicateDocumentTab(tabState, assy2.id);
  const copyTab = dupTabs.tabs.find(t => t.id === dupTabs.activeTabId)!;
  const dupTx = store.duplicateTab(assy2, copyTab, assy2Doc);
  assert.equal(dupTx.changed, true);
  assert.equal(store.getSlotMeta(copyTab.id).projectBinding, null);
  assert.equal(store.getSlotMeta(copyTab.id).dirty, true);
});

test('#1118: CPU near-plane 3D & Liang-Barsky 2D clipping prevent V8 OOM crash, and doc.render qualifies for crash recovery', () => {
  // Segment crossing z -> 0+ (1e-12) and z < 0 (-40) clips cleanly to nearZ = 0.1
  const clippedNear = clipSegmentToNearPlane3D([0, -100, 0], [0, 100, 0], 1e-12, 120, 0.1);
  assert.ok(clippedNear);
  assert.equal(clippedNear.za, 0.1);
  assert.equal(clippedNear.zb, 120);
  assert.ok(clippedNear.a.every(Number.isFinite));

  const behindBoth = clipSegmentToNearPlane3D([0, 0, 0], [10, 0, 0], -5, 0.02, 0.1);
  assert.equal(behindBoth, null);

  // Adversarial gigapixel screen segment completes instantaneously with bounded subsegments
  const startMs = performance.now();
  const visible = clipHiddenEdgeSegment(
    { x: -1e12, y: -1e12, z: 1e-9 },
    { x: 640, y: 360, z: 80 },
    () => Infinity,
    6,
    { minX: -16, minY: -16, maxX: 1296, maxY: 736 },
  );
  const elapsedMs = performance.now() - startMs;
  assert.ok(elapsedMs < 50, `Expected < 50ms clipping, took ${elapsedMs}ms`);
  assert.ok(visible.length >= 1 && visible.length <= MAX_EDGE_SUBDIVISIONS);

  // Render-only edit on an otherwise empty document is recoverable
  const empty = emptyDoc();
  assert.equal(hasRecoverableContent(empty), false);
  const withRender: StudioDoc = {
    ...empty,
    render: {
      environment: 'studio',
      exposure: 1.2,
      background: 'solid',
      materials: { '0': 'anodized-blue' },
      animation: { turntable: true, duration: 8, tracks: {} },
    } as unknown as StudioDoc['render'],
  };
  assert.equal(hasRecoverableContent(withRender), true);
});

test('Live Bug A: 0 mm mid-drag on Offset Face & Extrude resolves as clean neutral no-op without error flash', () => {
  const doc = starterDoc();
  const evaluated = evaluatePart(doc, doc.nodes.length - 1);
  assert.equal(evaluated.error, undefined);
  const topFaceIdx = evaluated.bodies[0]!.mesh.faces.findIndex(
    f => f.kind === 'plane' && f.normal[2] > 0.99,
  );
  assert.ok(topFaceIdx >= 0);

  const handles = resolveSmartDirectHandles({
    bodies: evaluated.bodies,
    selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] },
    sketchActive: false,
    commandActive: false,
  });
  assert.ok(handles.length >= 1);
  const faceSpec = handles[0]!;

  // Mid-drag (done: false) at 0 mm MUST already be isNoOp: true (previously false until mouseup!)
  const midDragZero = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(faceSpec, 0, {
    shiftKey: true,
    done: false,
  });
  assert.equal(midDragZero.commandId, 'offset-face');
  assert.equal(midDragZero.isNoOp, true);

  const midDragExtrudeZero = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(faceSpec, 0, {
    shiftKey: false,
    done: false,
  });
  assert.equal(midDragExtrudeZero.isNoOp, true);
});

test('Live Bug B: Zoom-adaptive sketch grid snap subdivides smoothly down to 0.001 mm with precision readouts', () => {
  assert.equal(resolveZoomAdaptiveSnapStep(0, 500), 0);
  assert.equal(resolveZoomAdaptiveSnapStep(1, 10), 1);
  assert.equal(resolveZoomAdaptiveSnapStep(1, 40), 0.5);
  assert.equal(resolveZoomAdaptiveSnapStep(1, 90), 0.2);
  assert.equal(resolveZoomAdaptiveSnapStep(1, 160), 0.1);
  assert.equal(resolveZoomAdaptiveSnapStep(1, 1600), 0.01);
  assert.equal(resolveZoomAdaptiveSnapStep(1, 30000), 0.001);

  assert.equal(formatAdaptiveDimensionMm(0.125), '0.125');
  assert.equal(formatAdaptiveDimensionMm(4.25), '4.25');
  assert.equal(formatAdaptiveDimensionMm(18), '18');

  const microRect = { kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [0.35, 0.12] as [number, number] };
  assert.equal(formatLiveDrawSizeLabel(microRect), '0.35 × 0.12 mm');
  const resizedMicro = applyInstantPostDrawSize(microRect, 0.24, 0.08);
  assert.ok(resizedMicro && resizedMicro.kind === 'rectangle');
  assert.deepEqual(resizedMicro.b, [0.24, 0.08]);

  const microBox = computeShapeBounds(microRect)!;
  assert.equal(formatSelectionDimensionLabel([microRect], [0], microBox), '0.35 × 0.12 mm');
});

test('Live Bug C: Slot stays parametric on double-click and anchors opposite start (x,y) with 0.0000 mm drift on box resize', () => {
  const slot = { kind: 'slot' as const, a: [10, 20] as [number, number], b: [50, 20] as [number, number], r: 5 };
  const baseBox = computeShapeBounds(slot)!;
  assert.equal(baseBox.minX, 5);
  assert.equal(baseBox.maxX, 55);
  assert.equal(baseBox.minY, 15);
  assert.equal(baseBox.maxY, 25);

  // 1. Dragging right ('e') handle from maxX=55 to maxX=85: start a=[10,20] and width r=5 MUST stay 100% fixed!
  const nextBoxEast = computeScaledBox(baseBox, 'e', [85, 20]);
  const scaledEast = scaleShapeFromBox(slot, baseBox, nextBoxEast);
  assert.equal(scaledEast.kind, 'slot');
  if (scaledEast.kind === 'slot') {
    assert.deepEqual(scaledEast.a, [10, 20], 'Start (x,y) must remain pinned with 0.0000 mm drift');
    assert.deepEqual(scaledEast.b, [80, 20], 'End x must track new outer bound minus r');
    assert.equal(scaledEast.r, 5, 'Slot Y half-width r must NOT change during pure X resize');
  }

  // 2. Dragging left ('w') handle from minX=5 to minX=-15: end b=[50,20] and width r=5 MUST stay 100% fixed!
  const nextBoxWest = computeScaledBox(baseBox, 'w', [-15, 20]);
  const scaledWest = scaleShapeFromBox(slot, baseBox, nextBoxWest);
  assert.equal(scaledWest.kind, 'slot');
  if (scaledWest.kind === 'slot') {
    assert.deepEqual(scaledWest.b, [50, 20]);
    assert.deepEqual(scaledWest.a, [-10, 20]);
    assert.equal(scaledWest.r, 5);
  }

  // 3. Dragging top ('n') handle from maxY=25 to maxY=35: X centers [10, 50] and bottom edge minY=15 MUST stay fixed!
  const nextBoxNorth = computeScaledBox(baseBox, 'n', [30, 35]);
  const scaledNorth = scaleShapeFromBox(slot, baseBox, nextBoxNorth);
  assert.equal(scaledNorth.kind, 'slot');
  if (scaledNorth.kind === 'slot') {
    assert.equal(scaledNorth.a[0], 10);
    assert.equal(scaledNorth.b[0], 50);
    assert.equal(scaledNorth.r, 10);
    assert.equal(scaledNorth.a[1] - scaledNorth.r, 15, 'Bottom edge minY must stay pinned at 15');
  }

  // 4. enterPathEditMode preserves parametric Slot (never calls slotToEditablePolygon)
  const srcRoot = path.resolve(import.meta.dirname, '../src');
  const snapClipSrc = fs.readFileSync(path.join(srcRoot, 'ui/useCanvasVnSnapAndClipboard.ts'), 'utf8');
  assert.equal(snapClipSrc.includes('slotToEditablePolygon'), false);
  const transformPanelSrc = fs.readFileSync(path.join(srcRoot, 'ui/SketchTransformPanel.tsx'), 'utf8');
  assert.equal(transformPanelSrc.includes('data-sketch-slot-params="true"'), true);
});

test('Live Bug D + Phase 5: Orthogonal zero-duplicate 2D Sketch tool groups, Core vs Labs domain tiers, and EN/KO i18n parity', () => {
  const srcRoot = path.resolve(import.meta.dirname, '../src');
  const dockSrc = [
    'ui/SketchToolDock.tsx',
    'ui/sketchDock/SketchDockDrawTools.tsx',
    'ui/sketchDock/SketchDockModifyAndConstraintsMenu.tsx',
  ]
    .map(rel => fs.readFileSync(path.join(srcRoot, rel), 'utf8'))
    .join('\n');

  // Orthogonal flyouts exist and catch-all "shapes" flyout is completely eliminated
  for (const flyout of ['select', 'line', 'rect', 'circle', 'arc', 'modify', 'constraints']) {
    assert.equal(
      dockSrc.includes(`data-sketch-dock-flyout="${flyout}"`),
      true,
      `Expected orthogonal flyout ${flyout}`,
    );
  }
  assert.equal(dockSrc.includes('data-sketch-dock-flyout="shapes"'), false);
  assert.equal(dockSrc.includes('data-sketch-quick-tool="text"'), true);

  // Zero duplicate data-sketch-shape-item entries across all flyouts
  const itemMatches = [...dockSrc.matchAll(/data-sketch-shape-item="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(itemMatches).size, itemMatches.length, `Duplicate shape items: ${itemMatches.join(', ')}`);

  // Tier 1 Core vs Labs domain classification
  const coreIds = DESIGN_RIBBON_DOMAINS.filter(d => d.tier === 'core').map(d => d.id);
  const labsIds = DESIGN_RIBBON_DOMAINS.filter(d => d.tier === 'labs').map(d => d.id);
  assert.deepEqual(coreIds, ['solid', 'surface']);
  assert.deepEqual(labsIds, ['mesh', 'subd', 'sheet', 'plastic', 'frames', 'parts']);

  // 100% EN/KO locale parity
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true);
  assert.deepEqual(parity.missingInTarget, []);
  assert.deepEqual(parity.extraInTarget, []);
  assert.deepEqual(parity.emptyInTarget, []);
});
