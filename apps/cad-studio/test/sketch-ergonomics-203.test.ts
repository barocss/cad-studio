/**
 * Unit tests for #203 — 2D Sketch Keyboard & Touch Ergonomics:
 * - Canonical 2D Sketch shortcuts (EN + Korean IME `event.code` parity, input/IME guards)
 * - Precision Arrow-Key Nudge (1 mm / Shift 10 mm / Alt 0.1 mm) in Object & Path Edit Modes
 *   across Rectangle, Circle, Slot, 2-Vertex Curved Loop, and Cubic Bézier shapes
 * - Fixed constraint refusal feedback
 * - Touch hit tolerance (>= 24px equivalent) & offset magnifier loupe clamping
 * - ShortcutHelp (`?`) 2D Sketch section SSR + EN/KO i18n parity
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import { unifySketchVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import {
  CANONICAL_SKETCH_SHORTCUTS,
  checkConstrainedNudgeLock,
  computeArrowNudgeDelta,
  computeArrowNudgeStep,
  computeTouchHitToleranceMm,
  computeTouchLoupeState,
  formatNudgeReadout,
  nudgeSketchShapes,
  nudgeVectorNetworkVertices,
  resolveSketchPhysicalKeyAction,
  TOUCH_ERGONOMICS_CONSTANTS,
} from '../src/sketch/sketchErgonomics';
import { matchesKeyChord } from '../src/app/commands/keymap';
import { buildShortcutHelpEntries, ShortcutHelp } from '../src/ui/ShortcutHelp';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
function baseSketch(overrides: Partial<SketchState> = {}): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    shape: null,
    done: [],
    picked: [],
    editDim: null,
    ...overrides,
  };
}

test('Canonical 2D Sketch shortcuts resolve identically under EN and Korean IME (event.code) and ignore inputs/composing', () => {
  // Korean IME sends Hangul jamo in event.key while physical event.code stays Key*
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅍ', code: 'KeyV' }),
    { kind: 'mode', mode: 'select' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅔ', code: 'KeyP' }),
    { kind: 'mode', mode: 'pen' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅣ', code: 'KeyL' }),
    { kind: 'tool', tool: 'polygon' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅁ', code: 'KeyA' }),
    { kind: 'tool', tool: 'arc' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅊ', code: 'KeyC' }),
    { kind: 'tool', tool: 'circle' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㄱ', code: 'KeyR' }),
    { kind: 'tool', tool: 'rectangle' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅇ', code: 'KeyD' }),
    { kind: 'tool', tool: 'dimension' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅅ', code: 'KeyT' }),
    { kind: 'tool', tool: 'trim' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㄷ', code: 'KeyE' }),
    { kind: 'tool', tool: 'extend' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅡ', code: 'KeyM' }),
    { kind: 'modify', action: 'mirror' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㄹ', code: 'KeyF' }),
    { kind: 'mode', mode: 'fillet' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅐ', code: 'KeyO' }),
    { kind: 'modify', action: 'offset' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅌ', code: 'KeyX' }),
    { kind: 'construction' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅓ', code: 'KeyJ', metaKey: true }),
    { kind: 'join', smooth: false },
  );

  // `?` (both EN and IME Shift+Slash) passes through to ShortcutHelp without being swallowed
  assert.equal(resolveSketchPhysicalKeyAction({ key: '?', code: 'Slash', shiftKey: true }), null);
  assert.equal(
    matchesKeyChord({ key: '?', code: 'Slash', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false }, '?'),
    true,
  );
  assert.equal(
    matchesKeyChord({ key: '/', code: 'Slash', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false }, '?'),
    true,
  );

  // Strict input / IME composition guards: zero conflicts when typing
  assert.equal(
    resolveSketchPhysicalKeyAction({ key: 'r', code: 'KeyR', target: { tagName: 'INPUT' } as unknown as EventTarget }),
    null,
  );
  assert.equal(
    resolveSketchPhysicalKeyAction({ key: 'r', code: 'KeyR', target: { tagName: 'TEXTAREA' } as unknown as EventTarget }),
    null,
  );
  assert.equal(
    resolveSketchPhysicalKeyAction({ key: 'r', code: 'KeyR', isComposing: true }),
    null,
  );
  assert.equal(
    resolveSketchPhysicalKeyAction({ key: 'Process', code: 'KeyR', keyCode: 229 }),
    null,
  );
});

test('Precision Arrow-Key Nudge computes 1 mm / Shift 10 mm / Alt 0.1 mm and preserves analytic geometry across all shape kinds', () => {
  assert.equal(computeArrowNudgeStep({ snapStep: 1 }), 1);
  assert.equal(computeArrowNudgeStep({ shiftKey: true, snapStep: 1 }), 10);
  assert.equal(computeArrowNudgeStep({ altKey: true, snapStep: 1 }), 0.1);
  assert.deepEqual(computeArrowNudgeDelta('right', 1), [1, 0]);
  assert.deepEqual(computeArrowNudgeDelta('left', 0.1), [-0.1, 0]);
  assert.deepEqual(computeArrowNudgeDelta('up', 10), [0, 10]);
  assert.deepEqual(computeArrowNudgeDelta('down', 1), [0, -1]);
  assert.equal(formatNudgeReadout(1, 0), '+1.0 mm X');
  assert.equal(formatNudgeReadout(0, -0.1), '-0.1 mm Y');

  // Verify Arrow Nudge across Rectangle, Circle, Slot, 2-Vertex Curved Loop (hasBulge), and Cubic Bézier
  const sketch = baseSketch({
    done: [
      { kind: 'rectangle', a: [0, 0], b: [20, 10] },
      { kind: 'circle', c: [30, 15], r: 8 },
      { kind: 'slot', a: [50, 0], b: [70, 0], r: 5 },
      { kind: 'polygon', points: [[0, 30], [20, 30]], bulges: [0.5, 0.5], closed: true },
      { kind: 'bezier', poles: [[0, 50], [10, 60], [20, 40], [30, 50]] },
    ],
  });

  // Fine Alt+ArrowRight (+0.1 mm X) on all 5 shapes
  const res = nudgeSketchShapes(sketch, [0, 1, 2, 3, 4], 0.1, 0);
  assert.equal(res.ok, true);
  assert.equal(res.readout, '+0.1 mm X');
  assert.ok(res.shapes);
  assert.equal(res.shapes.length, 5);

  // Rectangle translated cleanly
  const rect = res.shapes[0];
  assert.equal(rect.kind, 'rectangle');
  assert.ok(Math.abs(rect.a[0] - 0.1) < 1e-9 && Math.abs(rect.b[0] - 20.1) < 1e-9);

  // Circle radius untouched, center shifted
  const circ = res.shapes[1];
  assert.equal(circ.kind, 'circle');
  assert.ok(Math.abs(circ.c[0] - 30.1) < 1e-9 && circ.r === 8);

  // Slot radius untouched, endpoints shifted
  const slot = res.shapes[2];
  assert.equal(slot.kind, 'slot');
  assert.ok(Math.abs(slot.a[0] - 50.1) < 1e-9 && slot.r === 5);

  // 2-vertex curved loop keeps exact analytic bulges (no polyline conversion!)
  const curved = res.shapes[3];
  assert.equal(curved.kind, 'polygon');
  assert.equal(curved.points.length, 2);
  assert.deepEqual(curved.bulges, [0.5, 0.5]);
  assert.ok(Math.abs(curved.points[0][0] - 0.1) < 1e-9);

  // Cubic Bézier keeps all 4 exact control poles shifted
  const bez = res.shapes[4];
  assert.equal(bez.kind, 'bezier');
  assert.equal(bez.poles.length, 4);
  assert.ok(Math.abs(bez.poles[0][0] - 0.1) < 1e-9 && Math.abs(bez.poles[3][0] - 30.1) < 1e-9);

  // Reverse nudge (-0.1 mm X) restores exact original coordinates (Undo parity)
  const backSketch = baseSketch({ done: [...res.shapes] });
  const undone = nudgeSketchShapes(backSketch, [0], -0.1, 0);
  assert.equal(undone.ok, true);
  assert.equal(undone.shapes?.[0].kind, 'rectangle');
  if (undone.shapes?.[0].kind === 'rectangle') {
    assert.ok(Math.abs(undone.shapes[0].a[0] - 0) < 1e-9);
  }
});

test('Path Edit Mode vertex nudge translates selected vertices analytically and fixed constraints block nudging', () => {
  const sketch = baseSketch({
    shape: { kind: 'polygon', points: [[0, 0], [30, 0], [30, 20], [0, 20]], bulges: [0, 0.4, 0, 0], closed: true },
  });
  const { network } = unifySketchVectorNetwork(sketch);
  assert.ok(network.vertices.length >= 4);
  const targetVertex = network.vertices[1];
  const nudged = nudgeVectorNetworkVertices(network, [targetVertex.id], 10, -1);
  assert.equal(nudged.ok, true);
  assert.equal(nudged.movedCount, 1);
  const movedVertex = nudged.next.vertices.find(v => v.id === targetVertex.id)!;
  assert.ok(Math.abs(movedVertex.x - (targetVertex.x + 10)) < 1e-9);
  assert.ok(Math.abs(movedVertex.y - (targetVertex.y - 1)) < 1e-9);
  // Analytic bulge preserved on adjacent arc segment
  assert.ok(nudged.next.segments.some(s => s.kind === 'arc' && Math.abs((s.bulge ?? 0) - 0.4) < 1e-6));

  // Fix rule lock check refuses nudging and returns rule kind
  const fixedSketch = baseSketch({
    shape: {
      kind: 'polygon',
      points: [[0, 0], [20, 0], [20, 20]],
      closed: true,
      rules: [{ kind: 'fix', point: 0, at: [0, 0] }],
    },
  });
  const lock = checkConstrainedNudgeLock(fixedSketch, { isPathEditing: false, selectedShapeIndices: [0] });
  assert.equal(lock.blocked, true);
  assert.equal(lock.constraintKind, 'fix');
  const blockedNudge = nudgeSketchShapes(fixedSketch, [0], 1, 0);
  assert.equal(blockedNudge.ok, false);
  assert.equal(blockedNudge.blockedByConstraint, 'fix');
});

test('Touch ergonomics: hit tolerance expands to >= 24px equivalent on touch and loupe offsets & clamps inside viewport', () => {
  // Mouse keeps crisp base tolerance
  assert.equal(computeTouchHitToleranceMm({ pointerType: 'mouse', baseTolMm: 3, pxPerMm: 4 }), 3);
  // Touch expands to >= 24px / 4pxPerMm = 6 mm
  const touchTol = computeTouchHitToleranceMm({ pointerType: 'touch', baseTolMm: 3, pxPerMm: 4 });
  assert.ok(touchTol >= TOUCH_ERGONOMICS_CONSTANTS.minTouchHitRadiusPx / 4);
  assert.equal(touchTol, 6);

  // Magnifier loupe is null for mouse, visible and offset above finger for touch/pen
  assert.equal(
    computeTouchLoupeState({ pointerType: 'mouse', pointerScreen: [200, 300], worldPt: [10, 20], viewportWidth: 390, viewportHeight: 844 }),
    null,
  );
  const midLoupe = computeTouchLoupeState({
    pointerType: 'touch',
    pointerScreen: [200, 300],
    worldPt: [12.5, -4.2],
    viewportWidth: 390,
    viewportHeight: 844,
    snapped: true,
  });
  assert.ok(midLoupe?.visible);
  assert.ok(midLoupe.cy < 300, 'loupe renders above finger so finger never occludes vertex');
  assert.equal(midLoupe.coordLabel, 'X 12.5 · Y -4.2 mm');
  assert.equal(midLoupe.snapped, true);

  // Near top-left corner: loupe flips below finger and clamps inside viewport margins
  const cornerLoupe = computeTouchLoupeState({
    pointerType: 'pen',
    pointerScreen: [12, 18],
    worldPt: [0, 0],
    viewportWidth: 390,
    viewportHeight: 844,
  });
  assert.ok(cornerLoupe);
  assert.ok(cornerLoupe.cx >= cornerLoupe.radius + TOUCH_ERGONOMICS_CONSTANTS.loupeEdgeMarginPx);
  assert.ok(cornerLoupe.cy > 18, 'flips below when near top viewport edge');
});

test('ShortcutHelp (?) renders 2D Sketch Shortcuts section with all canonical keys & 100% EN/KO i18n parity', () => {
  const entries = buildShortcutHelpEntries();
  assert.equal(entries.sketch.length, CANONICAL_SKETCH_SHORTCUTS.length);
  const keySet = new Set(entries.sketch.map(e => e.keys));
  for (const requiredKey of ['V', 'P', 'L', 'A', 'C', 'R', 'D', 'T', 'E', 'M', 'X', 'Mod+J', 'Mod+Z', 'Shift+Mod+Z', 'Delete', '?']) {
    assert.ok(keySet.has(requiredKey), `expected canonical 2D Sketch shortcut "${requiredKey}"`);
  }

  const html = renderToStaticMarkup(createElement(ShortcutHelp, { onClose: () => {} }));
  assert.equal(typeof html, 'string');

  // EN/KO i18n parity for every new key
  const enObj = enLocale as Record<string, string>;
  const koObj = koLocale as Record<string, string>;
  const requiredKeys = [
    'sketch.ergo.nudgedTitle',
    'sketch.ergo.nudgedShapeDesc',
    'sketch.ergo.nudgedVertexDesc',
    'sketch.ergo.nudgeBlockedTitle',
    'sketch.ergo.nudgeBlockedDesc',
    'sketch.ergo.loupeLabel',
    'help.sketch.sectionTitle',
    ...CANONICAL_SKETCH_SHORTCUTS.map(s => s.labelKey),
  ];
  for (const key of requiredKeys) {
    assert.ok(typeof enObj[key] === 'string' && enObj[key].length > 0, `missing en.json key: ${key}`);
    assert.ok(typeof koObj[key] === 'string' && koObj[key].length > 0, `missing ko.json key: ${key}`);
  }
  assert.equal(enObj['help.sketch.sectionTitle'], '2D Sketch Shortcuts');
  assert.equal(koObj['help.sketch.sectionTitle'], '2D 스케치 단축키');
});

test('#1724: Ctrl+A / Cmd+A resolves to select-all identically under EN and Korean IME (KeyA)', () => {
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅁ', code: 'KeyA', ctrlKey: true }),
    { kind: 'select-all' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'a', code: 'KeyA', metaKey: true }),
    { kind: 'select-all' },
  );
  assert.equal(
    resolveSketchPhysicalKeyAction({ key: 'a', code: 'KeyA', ctrlKey: true, target: { tagName: 'INPUT' } as unknown as EventTarget }),
    null,
  );
});
