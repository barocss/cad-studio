import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  activateSelectedShapeInSketch,
  applyShapesToSketch,
  computeScaledBox,
  computeShapeBounds,
  computeSmartAlignmentSnap,
  deleteSelectedShapes,
  duplicateStepRepeatShapes,
  getSketchShapes,
  hitTestSketchShape,
  promoteCircleToFourArcPolygon,
  rotateSelectedShapes,
  scaleSelectedShapes,
  translateSelectedShapes,
} from '../src/sketch/figma2dTransform';
import { collectActiveCanvasCornerHandles } from '../src/sketch/canvasVectorNetwork';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { DEFAULT_KEYMAP_PREFERENCES, resolveKeyEventToCommand } from '../src/app/commands/keymap';
import { arbitrateStudioKeyEvent, type StudioFocusScope } from '../src/app/commands/inputArbitrator';
import { sceneSelection } from '../src/viewport/sceneSelection';
import { isStaleChunkError, tryRecoverStaleChunkReload } from '../src/StudioErrorBoundary';

const XY_PLANE = { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], normal: [0, 0, 1] } as unknown as SketchState['plane'];
const EMPTY_DOC = { nodes: [], parameters: {} } as unknown as StudioDoc;

function makeSketch(shapes: readonly SketchShape[], activeIndex?: number): SketchState {
  const base: SketchState = {
    plane: XY_PLANE,
    tool: 'select',
    shape: null,
    done: [],
  } as unknown as SketchState;
  return applyShapesToSketch(base, shapes, activeIndex);
}

test('O keymap resolves strictly to sketch.tool.circle (not slot) and Shift+O maps to slot (#108)', () => {
  const matchO = resolveKeyEventToCommand(
    { key: 'o', code: 'KeyO', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false },
    { mode: 'sketch', selectionKinds: ['sketch-entity'], activeCommand: false },
    DEFAULT_KEYMAP_PREFERENCES,
  );
  assert.equal(matchO, 'sketch.tool.circle', 'O must activate Circle, not Slot');

  const matchC = resolveKeyEventToCommand(
    { key: 'c', code: 'KeyC', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false },
    { mode: 'sketch', selectionKinds: ['sketch-entity'], activeCommand: false },
    DEFAULT_KEYMAP_PREFERENCES,
  );
  assert.equal(matchC, 'sketch.tool.circle', 'C continues to activate Circle');

  const matchShiftO = resolveKeyEventToCommand(
    { key: 'O', code: 'KeyO', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false },
    { mode: 'sketch', selectionKinds: ['sketch-entity'], activeCommand: false },
    DEFAULT_KEYMAP_PREFERENCES,
  );
  assert.equal(matchShiftO, 'sketch.tool.slot', 'Shift+O activates Slot');
});

test('2D Sketch Undo/Redo replays Move, Resize, Rotate, Duplicate, and Delete cleanly (#108)', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
  const circle: SketchShape = { kind: 'circle', c: [80, 10], r: 12 };
  const history = createDraftHistory();
  let sk = makeSketch([rect, circle]);

  const commit = (next: SketchState) => {
    history.push(draftHistoryState(EMPTY_DOC, sk), draftHistoryState(EMPTY_DOC, next));
    sk = next;
  };

  // 1. Move rect by (+15, +5)
  commit(applyShapesToSketch(sk, translateSelectedShapes(getSketchShapes(sk), [0], 15, 5)));
  assert.deepEqual((getSketchShapes(sk)[0] as Extract<SketchShape, { kind: 'rectangle' }>).a, [15, 5]);

  // 2. Resize rect width 40 -> 60
  const b0 = computeShapeBounds(getSketchShapes(sk)[0])!;
  const b1 = computeScaledBox(b0, 'e', [b0.minX + 60, b0.cy]);
  commit(applyShapesToSketch(sk, scaleSelectedShapes(getSketchShapes(sk), [0], b0, b1)));
  assert.equal(computeShapeBounds(getSketchShapes(sk)[0])!.width, 60);

  // 3. Rotate rect 90°
  const b2 = computeShapeBounds(getSketchShapes(sk)[0])!;
  commit(applyShapesToSketch(sk, rotateSelectedShapes(getSketchShapes(sk), [0], [b2.cx, b2.cy], 90)));
  assert.equal(computeShapeBounds(getSketchShapes(sk)[0])!.height, 60);

  // 4. Duplicate circle
  const dup = duplicateStepRepeatShapes(getSketchShapes(sk), [1], null);
  commit(applyShapesToSketch(sk, dup.shapes));
  assert.equal(getSketchShapes(sk).length, 3);

  // 5. Delete duplicated circle
  commit(applyShapesToSketch(sk, deleteSelectedShapes(getSketchShapes(sk), [2])));
  assert.equal(getSketchShapes(sk).length, 2);

  // Undo all 5 steps one by one and verify availability + restoration
  for (let i = 0; i < 5; i++) {
    const avail = history.available(draftHistoryState(EMPTY_DOC, sk));
    assert.equal(avail.undo, true, `step ${5 - i} undo must be enabled`);
    const prev = history.undo(draftHistoryState(EMPTY_DOC, sk));
    assert.ok(prev, `undo step ${5 - i} returned state`);
    sk = restoreDraftHistory(sk, prev);
  }
  assert.deepEqual((getSketchShapes(sk)[0] as Extract<SketchShape, { kind: 'rectangle' }>).a, [0, 0]);
  assert.equal(getSketchShapes(sk).length, 2);
  assert.equal(history.available(draftHistoryState(EMPTY_DOC, sk)).undo, false);
  assert.equal(history.available(draftHistoryState(EMPTY_DOC, sk)).redo, true);

  // Redo all 5 steps back
  for (let i = 0; i < 5; i++) {
    const next = history.redo(draftHistoryState(EMPTY_DOC, sk));
    assert.ok(next, `redo step ${i + 1} returned state`);
    sk = restoreDraftHistory(sk, next);
  }
  assert.equal(getSketchShapes(sk).length, 2);
  assert.equal(computeShapeBounds(getSketchShapes(sk)[0])!.height, 60);
});

test('activateSelectedShapeInSketch syncs lower SKETCH inspector shape without breaking shape order (#108)', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [30, 20] };
  const circle: SketchShape = { kind: 'circle', c: [60, 10], r: 10 };
  const sk = makeSketch([rect, circle]);
  assert.equal(sk.shape?.kind, 'circle');

  const synced = activateSelectedShapeInSketch(sk, 0);
  assert.equal(synced.shape?.kind, 'rectangle', 'lower SKETCH inspector active shape matches selected TRANSFORM rect');
  assert.equal(synced.activeOutlineIndex, 0);
  assert.deepEqual(getSketchShapes(synced).map(s => s.kind), ['rectangle', 'circle'], 'shape order preserved');
});

test('computeSmartAlignmentSnap snaps Move and Resize to inter-shape edges, centers, and origin, with Cmd suppression (#108)', () => {
  const targetBox = computeShapeBounds({ kind: 'rectangle', a: [100, 50], b: [140, 90] })!;
  // Dragging a 20x20 box near target left edge (100) and center Y (70): center=(111.5, 69) -> minX=101.5 (1.5mm off 100), cy=69 (1mm off 70)
  const movingBox = computeShapeBounds({ kind: 'rectangle', a: [101.5, 59], b: [121.5, 79] })!;
  const res = computeSmartAlignmentSnap(movingBox, [targetBox], 3.0, { mode: 'move' });
  assert.equal(res.dx, -1.5, 'snaps moving left edge to target left edge x=100');
  assert.equal(res.dy, 1, 'snaps moving center Y to target center Y=70');
  assert.equal(res.snappedBox.minX, 100);
  assert.equal(res.snappedBox.cy, 70);
  assert.equal(res.guides.length, 2);

  // Origin snap (X=0, Y=0)
  const nearOrigin = computeShapeBounds({ kind: 'rectangle', a: [1.2, -10], b: [21.2, 10] })!;
  const originSnap = computeSmartAlignmentSnap(nearOrigin, [], 2.5, { mode: 'move' });
  assert.equal(originSnap.dx, -1.2, 'snaps left edge to Origin X=0');
  assert.equal(originSnap.dy, 0, 'snaps center Y to Origin Y=0');

  // Resize right edge snap
  const resizing = computeShapeBounds({ kind: 'rectangle', a: [60, 50], b: [98.5, 90] })!;
  const scaleSnap = computeSmartAlignmentSnap(resizing, [targetBox], 3.0, { mode: 'scale', handle: 'e' });
  assert.equal(scaleSnap.snappedBox.maxX, 100, 'east handle snaps to target left edge x=100');

  // Cmd suppression disables snapping
  const suppressed = computeSmartAlignmentSnap(movingBox, [targetBox], 3.0, { suppress: true, mode: 'move' });
  assert.equal(suppressed.dx, 0);
  assert.equal(suppressed.dy, 0);
  assert.equal(suppressed.guides.length, 0);
});

test('Circle interior hit-test prioritizes selected Circle, Text scales cleanly, Arc 3-Pt curves hit-test & bound tightly (#108)', () => {
  // Overlapping big rect behind/above a selected Circle: preferredIndices ensures Circle interior wins!
  const circle: SketchShape = { kind: 'circle', c: [25, 25], r: 10 };
  const bigRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [100, 100] };
  assert.equal(hitTestSketchShape([circle, bigRect], [25, 25], 2.0, [0]), 0, 'clicking inside selected Circle center keeps Circle selected');

  // Circle promotion to exact 4-arc Vector Network on cardinal vertex deform
  const promoted = promoteCircleToFourArcPolygon(circle, 1, [25, 42]);
  assert.equal(promoted.kind, 'polygon');
  assert.equal(promoted.closed, true);
  assert.equal(promoted.points.length, 4);
  assert.equal(promoted.bulges?.length, 4);
  assert.deepEqual(promoted.points[1], [25, 42]);
  assert.ok(Math.abs((promoted.bulges?.[0] ?? 0) - Math.tan(Math.PI / 8)) < 1e-6);

  // Text corner & edge resize scales size cleanly
  const text: SketchShape = { kind: 'text', text: 'BARO', at: [10, 10], size: 10 };
  const tb0 = computeShapeBounds(text)!;
  const tb1 = computeScaledBox(tb0, 'ne', [tb0.minX + tb0.width * 2, tb0.minY + tb0.height * 2], { lockAspect: true });
  const scaledText = scaleSelectedShapes([text], [0], tb0, tb1)[0] as Extract<SketchShape, { kind: 'text' }>;
  assert.equal(scaledText.size, 20, 'dragging Text corner scales font size 2x');

  // Arc (3-Pt): semicircle from (0,0) to (40,0) with bulge = -1 (curves UP to y=+20)
  const arc: SketchShape = { kind: 'polygon', points: [[0, 0], [40, 0]], bulges: [-1, 0], closed: false };
  const arcBounds = computeShapeBounds(arc)!;
  assert.ok(arcBounds.maxY >= 19.5 && arcBounds.minY >= -0.5, `Arc tight bbox should reach y≈20, got ${arcBounds.maxY}`);
  // Click at top of the curved arc (20, 20) — far from straight chord (y=0)!
  assert.equal(hitTestSketchShape([arc], [20, 20], 2.0), 0, 'clicking curved Arc apex hits the Arc');
  assert.equal(hitTestSketchShape([arc], [20, 0], 2.0), null, 'clicking empty chord center does not hit open Arc');
});

test('Exact analytic tight bounding box for >180deg bulging arcs (pos & neg bulges) and Cubic Bézier curves (#341)', () => {
  // 1. Positive >180° arc (0,0) -> (20,0) with bulge = +2: kernel arcOf gives center [10, -7.5], radius 12.5
  // Cardinal extrema at left (-2.5, -7.5), bottom (10, -20), right (22.5, -7.5)!
  const bigPosArc: SketchShape = { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [2, 0], closed: false };
  const pb = computeShapeBounds(bigPosArc)!;
  assert.ok(Math.abs(pb.minX - (-2.5)) < 0.01, `expected minX=-2.5, got ${pb.minX}`);
  assert.ok(Math.abs(pb.maxX - 22.5) < 0.01, `expected maxX=22.5, got ${pb.maxX}`);
  assert.ok(Math.abs(pb.minY - (-20)) < 0.01, `expected minY=-20, got ${pb.minY}`);
  assert.ok(Math.abs(pb.maxY - 0) < 0.01, `expected maxY=0, got ${pb.maxY}`);

  // 2. Negative >180° arc (0,0) -> (20,0) with bulge = -2: mirror upward (center [10, +7.5], radius 12.5)
  const bigNegArc: SketchShape = { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [-2, 0], closed: false };
  const nb = computeShapeBounds(bigNegArc)!;
  assert.ok(Math.abs(nb.minX - (-2.5)) < 0.01, `expected minX=-2.5, got ${nb.minX}`);
  assert.ok(Math.abs(nb.maxX - 22.5) < 0.01, `expected maxX=22.5, got ${nb.maxX}`);
  assert.ok(Math.abs(nb.minY - 0) < 0.01, `expected minY=0, got ${nb.minY}`);
  assert.ok(Math.abs(nb.maxY - 20) < 0.01, `expected maxY=20, got ${nb.maxY}`);

  // 3. Multi-arc clover/cloud closed polygon:
  // CCW square (0,0)->(20,0)->(20,20)->(0,20) with bulge = +1 bulges OUTWARD by radius 10 on all 4 sides -> [-10..30, -10..30]!
  // With bulge = -1 it bulges INWARD -> stays strictly [0..20, 0..20]!
  const clover: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [20, 0], [20, 20], [0, 20]],
    bulges: [1, 1, 1, 1],
    closed: true,
  };
  const cb = computeShapeBounds(clover)!;
  assert.ok(Math.abs(cb.minX - (-10)) < 0.01, `clover minX must be flush at -10, got ${cb.minX}`);
  assert.ok(Math.abs(cb.maxX - 30) < 0.01, `clover maxX must be flush at 30, got ${cb.maxX}`);
  assert.ok(Math.abs(cb.minY - (-10)) < 0.01, `clover minY must be flush at -10, got ${cb.minY}`);
  assert.ok(Math.abs(cb.maxY - 30) < 0.01, `clover maxY must be flush at 30, got ${cb.maxY}`);

  const inwardFlower: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [20, 0], [20, 20], [0, 20]],
    bulges: [-1, -1, -1, -1],
    closed: true,
  };
  const ib = computeShapeBounds(inwardFlower)!;
  assert.equal(ib.minX, 0);
  assert.equal(ib.maxX, 20);
  assert.equal(ib.minY, 0);
  assert.equal(ib.maxY, 20);

  // 4. Cubic Bézier arch: P0=(0,0), P1=(0,40), P2=(40,40), P3=(40,0) -> max curve Y at t=0.5 is 30 (strictly tighter than pole Y=40!)
  const arch: SketchShape = { kind: 'bezier', poles: [[0, 0], [0, 40], [40, 40], [40, 0]] };
  const bb = computeShapeBounds(arch)!;
  assert.equal(bb.minX, 0);
  assert.equal(bb.maxX, 40);
  assert.equal(bb.minY, 0);
  assert.ok(Math.abs(bb.maxY - 30) < 0.01, `cubic Bézier arch tight maxY must be 30 (not loose pole hull 40), got ${bb.maxY}`);
});

test('collectActiveCanvasCornerHandles skips dense smooth curve tessellation vertices (#108)', () => {
  // 16-point smooth circle-like tessellation (> 165° interior angle at each vertex)
  const smoothPts: [number, number][] = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [Math.cos(a) * 30, Math.sin(a) * 30];
  });
  const smoothPoly: SketchShape = { kind: 'polygon', points: smoothPts, closed: true };
  const res = collectActiveCanvasCornerHandles(makeSketch([smoothPoly]));
  assert.equal(res?.handles.length ?? 0, 0, 'smooth tessellation vertices (> 165°) get 0 cyan corner dots');
});

test('Zero orphan cyan corner-radius dots when unselected or after moving & rotating a rectangle (#340)', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
  const initialSk = makeSketch([rect]);

  // 1. When targetShapeIndex is null (unselected / Object Mode), returns null (0 orphan dots!)
  assert.equal(
    collectActiveCanvasCornerHandles(initialSk, undefined, null),
    null,
    'unselected / Object Mode must never emit orphan cyan corner dots',
  );

  // 2. Move rectangle by (+120, +80) and rotate by 45° (far away from original [0..40, 0..20])
  const movedShapes = translateSelectedShapes(getSketchShapes(initialSk), [0], 120, 80);
  const movedBox = computeShapeBounds(movedShapes[0])!;
  const rotatedShapes = rotateSelectedShapes(movedShapes, [0], [movedBox.cx, movedBox.cy], 45);
  const rotatedSk = applyShapesToSketch({ ...initialSk, picked: [{ kind: 'point', i: 0 }] as SketchState['picked'] }, rotatedShapes, 0);

  // Stale sketch.picked must be cleared so sketchOverlay.tsx never leaves orphan vn-corner-* dots
  assert.deepEqual(rotatedSk.picked, [], 'applyShapesToSketch clears stale picked vertices');

  // 3. When Path Edit Mode targets the moved+rotated shape (index 0), all 4 corner dots strictly track
  // the new transformed coordinates (x > 100, y > 60) with ZERO dots lingering at old [0..40, 0..20]!
  const after = collectActiveCanvasCornerHandles(rotatedSk, undefined, 0);
  assert.ok(after && after.handles.length === 4, 'moved+rotated rectangle exposes 4 live corner dots in Path Edit Mode');
  for (const hd of after.handles) {
    assert.ok(
      hd.handlePosition[0] > 100 && hd.handlePosition[1] > 60,
      `corner dot (${hd.handlePosition[0]}, ${hd.handlePosition[1]}) must track new moved+rotated coords, never old [0..40, 0..20]`,
    );
  }
});

test('Escape inside focused HUD / HandleValueBox cancels active 3D command while inspector input stays blur-to-viewport (#109)', () => {
  const mkInput = (containerSelector: string) => ({
    tagName: 'INPUT',
    type: 'number',
    classList: { contains: () => false },
    getAttribute: (name: string) => (name === 'type' ? 'number' : null),
    closest: (sel: string) => {
      if (sel.includes(containerSelector)) return {};
      if (sel === '[data-focus-scope]') return { getAttribute: () => (containerSelector === '.hud' ? 'viewport' : 'inspector') as StudioFocusScope };
      return null;
    },
  });
  const esc = { key: 'Escape', code: 'Escape', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };
  const activeCtx = { mode: 'modeling' as const, activeCommand: true, dialogBlocked: false, paletteOpen: false };

  assert.equal(
    arbitrateStudioKeyEvent({ ...esc, target: mkInput('.hud') as unknown as EventTarget }, activeCtx).action,
    'dispatch-viewport',
    'Escape inside focused .hud numeric input cancels active 3D command',
  );
  const hudSelect = {
    tagName: 'SELECT',
    classList: { contains: () => false },
    getAttribute: () => null,
    closest: (sel: string) => (sel.includes('.hud') ? {} : sel === '[data-focus-scope]' ? { getAttribute: () => 'inspector' as StudioFocusScope } : null),
  };
  assert.equal(
    arbitrateStudioKeyEvent({ ...esc, target: hudSelect as unknown as EventTarget }, activeCtx).action,
    'dispatch-viewport',
    'Escape inside focused .hud <select> inside inspector dock cancels active 3D command',
  );
  assert.equal(
    arbitrateStudioKeyEvent({ ...esc, target: mkInput('.handle-value') as unknown as EventTarget }, activeCtx).action,
    'dispatch-viewport',
    'Escape inside focused .handle-value input cancels active 3D command',
  );
  assert.equal(
    arbitrateStudioKeyEvent({ ...esc, target: mkInput('.inspector-field') as unknown as EventTarget }, activeCtx).action,
    'blur-to-viewport',
    'Escape inside unrelated inspector input still blurs safely without cancelling command',
  );
});

test('Chamfer enables edge pickFilter and stale-chunk auto-recovery reloads once without looping (#109)', () => {
  const routed = sceneSelection({
    display: { selection: { faces: [], edges: [], bodies: [] } },
    actions: {
      onPick: () => {},
      onDoubleClickInstance: () => {},
      onPickBody: () => {},
      onDoubleClickFace: () => {},
      onPickChain: () => {},
      onBoxSelect: () => {},
      onLassoSelect: () => {},
      onSelectOther: () => {},
      onContextMenu: () => {},
      onPickProfile: () => {},
    },
    historyPreview: false,
    draftFace: null,
    finishEdge: undefined,
    proposedInstances: undefined,
    filter: 'body',
    command: { active: true, edgeFillet: false, chamfer: true },
    bandRailsAvailable: false,
    meshBoxCrossing: false,
  });
  assert.equal(routed.pickFilter, 'edge', 'Chamfer automatically activates edge picking even when filter was body');
  assert.equal(routed.edgePickPriority, true);

  assert.equal(isStaleChunkError(new Error('Failed to fetch dynamically imported module: /assets/main-abc.js')), true);
  assert.equal(isStaleChunkError(new Error('Normal runtime error')), false);

  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
  let reloads = 0;
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 1_000_000), true, 'first stale chunk reloads once');
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 1_005_000), false, 'cooldown prevents reload loop');
  assert.equal(reloads, 1);
});

test('Path Edit Mode banner, Circle path edit, 2D Context Menu, and toast-stack clearance contracts exist (#108, #109)', () => {
  const overlaySrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(overlaySrc, /data-path-edit-banner="true"/);
  assert.match(overlaySrc, /data-path-edit-done="true"/);
  assert.match(overlaySrc, /data-circle-path-edit="true"/);
  assert.match(overlaySrc, /data-sketch-context-menu="true"/);
  assert.match(overlaySrc, /data-figma-smart-guide/);
  assert.match(overlaySrc, /onDoubleClick=\{handleSvgDoubleClick\}/);

  const cssSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(cssSrc, /\.studio\.ia-3panel:has\(\.quad-viewport-toolbar\)\s+\.toast-stack/);
});
