import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Polygon, SketchState } from '@barocss/cad-model/sketch';
import { parseShortcutTokens } from '../../../packages/barocss-studio-ui/src/kbd.tsx';
import { importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork.ts';
import { getSketchShapes } from '../src/sketch/sketch2dTransform.ts';
import { enMessages as enJson } from '../src/i18n/locales/index.js';
import { koMessages as koJson } from '../src/i18n/locales/index.js';
test('#139 parseShortcutTokens normalizes macOS & Windows/Linux canonical modifier order and named keys', () => {
  // macOS canonical order: ⌃ → ⌥ → ⇧ → ⌘ → Key
  assert.deepEqual(parseShortcutTokens('⇧⌘O', { isMac: true }), ['⇧', '⌘', 'O']);
  assert.deepEqual(parseShortcutTokens('⌘⇧K', { isMac: true }), ['⇧', '⌘', 'K']);
  assert.deepEqual(parseShortcutTokens('Cmd+Shift+K', { isMac: true }), ['⇧', '⌘', 'K']);
  assert.deepEqual(parseShortcutTokens('Ctrl+Alt+Shift+Cmd+Z', { isMac: true }), ['⌃', '⌥', '⇧', '⌘', 'Z']);
  assert.deepEqual(parseShortcutTokens('⌘J', { isMac: true }), ['⌘', 'J']);
  assert.deepEqual(parseShortcutTokens('⇧⌫', { isMac: true }), ['⇧', '⌫']);
  assert.deepEqual(parseShortcutTokens('⌘⏎', { isMac: true }), ['⌘', '⏎']);
  assert.deepEqual(parseShortcutTokens('T', { isMac: true }), ['T']);
  assert.deepEqual(parseShortcutTokens('Esc', { isMac: true }), ['Esc']);
  assert.deepEqual(parseShortcutTokens('Space', { isMac: true }), ['Space']);

  // Windows/Linux canonical order: Ctrl → Alt → Shift → Key
  assert.deepEqual(parseShortcutTokens('⇧⌘O', { isMac: false }), ['Ctrl', 'Shift', 'O']);
  assert.deepEqual(parseShortcutTokens('⌘⇧K', { isMac: false }), ['Ctrl', 'Shift', 'K']);
  assert.deepEqual(parseShortcutTokens('⌥⌘D', { isMac: false }), ['Ctrl', 'Alt', 'D']);
  assert.deepEqual(parseShortcutTokens('⌘J', { isMac: false }), ['Ctrl', 'J']);
  assert.deepEqual(parseShortcutTokens('⇧⌫', { isMac: false }), ['Shift', 'Del']);
  assert.deepEqual(parseShortcutTokens('⌘⏎', { isMac: false }), ['Ctrl', 'Enter']);
  assert.deepEqual(parseShortcutTokens('Mod+Shift+Z', { isMac: false }), ['Ctrl', 'Shift', 'Z']);
});

test('#139 EN/KO JSON locale parity & zero duplicate inline modifier badges on button labels', () => {
  assert.deepEqual(Object.keys(koJson).sort(), Object.keys(enJson).sort());
  for (const key of ['sketch.modify.join', 'sketch.vn.bendArc', 'sketch.vn.bezier', 'sketch.vn.healDel'] as const) {
    assert.equal(enJson[key].includes('⌘'), false, `EN ${key} must not inline ⌘ when ShortcutKeys renders it`);
    assert.equal(koJson[key].includes('⌘'), false, `KO ${key} must not inline ⌘ when ShortcutKeys renders it`);
  }
});

test('#140 importSketchToVectorNetwork honors activeOutlineIndex === 0 (1:1 match with getSketchShapes)', () => {
  const poly0: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [10, 0], [10, 10], [0, 10]],
    closed: true,
    pending: false,
  };
  const poly1: Polygon = {
    kind: 'polygon',
    points: [[50, 0], [60, 0], [60, 10], [50, 10]],
    closed: true,
    pending: false,
  };
  const arc2: Polygon = {
    kind: 'polygon',
    points: [[100, 0], [120, 0]],
    bulges: [0.5, 0],
    closed: false,
    pending: false,
  };

  // User clicked shape index 0 (`poly0`): activateSelectedShapeInSketch sets shape = poly0, done = [poly1, arc2], activeOutlineIndex = 0
  const sketch: SketchState = {
    plane: 'xy',
    tool: 'select',
    shape: poly0,
    done: [poly1, arc2],
    activeOutlineIndex: 0,
    picked: [],
    editDim: null,
  };

  const canonicalShapes = getSketchShapes(sketch);
  assert.equal(canonicalShapes[0], poly0);
  assert.equal(canonicalShapes[1], poly1);
  assert.equal(canonicalShapes[2], arc2);

  const net = importSketchToVectorNetwork(sketch);
  const vById = new Map(net.vertices.map(v => [v.id, v]));

  // Every segment with sourceShapeIndex === 0 MUST belong to poly0 (x in [0, 10]), NEVER poly1 (x in [50, 60])!
  const segs0 = net.segments.filter(s => s.sourceShapeIndex === 0);
  const segs1 = net.segments.filter(s => s.sourceShapeIndex === 1);
  const segs2 = net.segments.filter(s => s.sourceShapeIndex === 2);

  assert.equal(segs0.length, 4, 'poly0 must have 4 segments at sourceShapeIndex 0');
  assert.equal(segs1.length, 4, 'poly1 must have 4 segments at sourceShapeIndex 1');
  assert.equal(segs2.length, 1, 'arc2 must have 1 segment at sourceShapeIndex 2');

  for (const s of segs0) {
    const va = vById.get(s.startVertexId)!;
    const vb = vById.get(s.endVertexId)!;
    assert.ok(va.x <= 10 && vb.x <= 10, `sourceShapeIndex=0 leaked wrong shape vertex: (${va.x},${va.y}) -> (${vb.x},${vb.y})`);
  }
  for (const s of segs1) {
    const va = vById.get(s.startVertexId)!;
    const vb = vById.get(s.endVertexId)!;
    assert.ok(va.x >= 50 && va.x <= 60 && vb.x >= 50 && vb.x <= 60, `sourceShapeIndex=1 wrong coords`);
  }
  for (const s of segs2) {
    const va = vById.get(s.startVertexId)!;
    assert.ok(va.x >= 100, `sourceShapeIndex=2 wrong coords`);
  }
});
