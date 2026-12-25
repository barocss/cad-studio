import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server.edge';
import type { ModelNode } from '@barocss/cad-model/doc';
import { tappedHoleReadout } from '../src/ui/tappedHoleReadout';
import { HoleHistoryInputs } from '../src/ui/HoleHistoryInputs';
import { NodeEditor, augmentNodeEditorFields, normalizeNodeEditorEditFields } from '../src/ui/NodeEditor';
import { formatPartsError } from '../src/features/parts/partsErrorSanitizer';
import { editFields } from '@barocss/cad-model/app';

test('exact designation and pitch use only the loaded tap value, without modifying inputs', () => {
  const rows = [{ id: 'M6', pitch: 1, tap: 5 }], before = JSON.stringify(rows);
  assert.match(tappedHoleReadout('M6×1', 5, rows).comparison, /matches the actual/);
  assert.match(tappedHoleReadout('M6×1', '4', rows).comparison, /Ø5 mm · differs/);
  assert.match(tappedHoleReadout('M6×1', 5, [{ ...rows[0], tap: 4.9 }]).comparison, /Ø4.9 mm · differs/);
  for (const candidates of [[], [{ id: 'M6', pitch: 0.75, tap: 5 }], [...rows, ...rows]])
    assert.match(tappedHoleReadout('M6×1', 4, candidates).comparison, /unavailable/);
  assert.match(tappedHoleReadout('M6×1', '', rows).drill, /unavailable/);
  assert.equal(JSON.stringify(rows), before);
});
test('placement stays original while the independent actual drill readout changes', () => {
  const hole: Extract<ModelNode, { kind: 'hole' }> = { kind: 'hole', parent: { node: 0, side: 'solid' }, center: [8, 12], radius: 2.5, depth: 8, axis: 'x', side: 'min', thread: 'M6×1' };
  const before = JSON.stringify(hole);
  const html = renderToString(createElement(HoleHistoryInputs, { hole, index: 1, drillDiameter: 4 }));
  assert.match(html, /M6×1(?:<!-- -->)? · Cosmetic/); assert.match(html, /Actual drill Ø4 mm/);
  assert.match(html, /Body end −X/); assert.match(html, /\+X/); assert.match(html, /comparison unavailable/);
  assert.equal(JSON.stringify(hole), before);
});
test('History uses the resolved parameter diameter and does not infer a legacy catalog', () => {
  const nodes: ModelNode[] = [{ kind: 'hole', parent: { node: 0, side: 'solid' }, center: [8, 12], radius: { parameter: 'R' }, thread: 'M6×1' }];
  const html = renderToString(createElement(NodeEditor, { nodes, index: 0, parameters: { R: 2 }, onApply() {}, onClose() {}, onRefuse() {} }));
  assert.match(html, /Actual drill Ø4 mm/); assert.match(html, /comparison unavailable/);
  assert.doesNotMatch(html, /Loaded row tap drill Ø5/);
});

test('tappedHoleReadout localizes cleanly in KO and formatPartsError sanitizes [FASTENER_SIZE_ROW]', () => {
  const rows = [{ id: 'M8', pitch: 1.25, tap: 6.8 }];
  const ko = tappedHoleReadout('M8×1.25', 6.8, rows, 'ko');
  assert.match(ko.drill, /실제 드릴 지름 Ø6\.8 mm/);
  assert.match(ko.comparison, /규격표 탭 드릴 Ø6\.8 mm · 실제 드릴 지름과 일치합니다/);

  const sanitized = formatPartsError('[FASTENER_SIZE_ROW] no row for M6 — load your fastener sizes (samples/rows/fastener-sizes.json is an example)', 'ko');
  assert.equal(sanitized.code, 'SANITIZED');
  assert.doesNotMatch(sanitized.message, /FASTENER_SIZE_ROW|samples\/rows/);
});

test('worm and worm-wheel re-edit fields preserve creation schema parity (Centre X/Y/Z, labels, mated wheel params)', () => {
  const wormWheelNode: ModelNode = {
    kind: 'worm-wheel',
    module: 3,
    starts: 2,
    diameter: 44,
    hand: 'right',
    teeth: 30,
    faceWidth: 20,
    center: [10, 20],
    from: 5,
    generator: 'worm-wheel@0',
  };
  const wwRaw = editFields([wormWheelNode], 0);
  const wwNorm = normalizeNodeEditorEditFields(wormWheelNode, wwRaw);
  const wwAug = augmentNodeEditorFields(wwRaw, [wormWheelNode], 0, null);
  const wwLabels = [...wwNorm, ...wwAug].map(f => f.label);
  assert.ok(wwLabels.includes('Mating worm starts'));
  assert.ok(wwLabels.includes('Mating worm Ø'));
  assert.ok(wwLabels.includes('Backlash (thinner by)'));
  assert.ok(wwLabels.includes('Centre X'));
  assert.ok(wwLabels.includes('Centre Y'));
  assert.ok(wwLabels.includes('At Z'));

  const helicalWheel: ModelNode = {
    kind: 'gear',
    module: 2.97,
    helixAngle: 7.765,
    hand: 'right',
    teeth: 30,
    faceWidth: 20,
    bore: 12,
    center: [0, 0],
    generator: 'spur-gear@0',
  };
  const wormNode: ModelNode = {
    kind: 'worm',
    starts: 2,
    form: 'ZI',
    length: 44,
    mesh: { gear: 0 },
    generator: 'worm@0',
  };
  const wormRaw = editFields([helicalWheel, wormNode], 1);
  const wormAug = augmentNodeEditorFields(wormRaw, [helicalWheel, wormNode], 1, null);
  const wormAugKeys = wormAug.map(f => f.key);
  for (const k of ['m', 'd1', 'hand', 'z2', 'b', 'bore2', 'x', 'y', 'z']) {
    assert.ok(wormAugKeys.includes(k), `worm re-edit must expose ${k}`);
  }
});
