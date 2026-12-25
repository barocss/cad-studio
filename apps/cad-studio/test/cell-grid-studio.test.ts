import test from 'node:test';
import assert from 'node:assert/strict';
import { commandById, editFields } from '@barocss/cad-model/app';
import type { ModelNode } from '@barocss/cad-model/doc';
import { CAD_ICONS } from '../src/ui/cadIcons';
import { commandIconName } from '../src/ui/commandIcons';
import { iconFor } from '../src/ui/featureIcon';
import { commandNumberRule, featureNumberInvalid, historyNumberRule } from '../src/app/featureNumberInput';
import {
  augmentRailRevolveEditFields,
  filterCellGridDuplicateEditFields,
  validateCellGridNodeWallWidth,
  validateCellGridWallWidth,
} from '../src/app/detailToolsGuards';
import { compactHudSteps } from '../src/app/commandZeroNeutral';
import { translateHudFieldLabel } from '../src/i18n/fieldsRibbonI18n';

test('cad-studio registers cell-grid command icon, feature icon, and numeric rules cleanly', () => {
  const cmd = commandById('cell-grid');
  assert.ok(cmd, 'cell-grid command must be registered');
  assert.equal(cmd.group, 'modify');

  const iconName = commandIconName('cell-grid', 'category');
  assert.equal(iconName, 'cad-cell-grid');
  assert.ok(CAD_ICONS[iconName], 'cad-cell-grid SVG icon must exist');

  assert.equal(
    iconFor({
      kind: 'cell-grid',
      parent: { node: 1, side: 'solid' },
      face: 'n1.top',
      mode: 'raised',
      cellShape: 'diamond',
      cellSize: 3.5,
      wallWidth: 1.5,
      depth: 1.2,
    }),
    'cad-cell-grid',
  );

  assert.equal(commandNumberRule('cell-grid', 'cellSize'), 'positive');
  assert.equal(commandNumberRule('cell-grid', 'wallWidth'), 'positive');
  assert.equal(commandNumberRule('cell-grid', 'depth'), 'positive');
  assert.equal(commandNumberRule('cell-grid', 'margin'), 'nonnegative-mm');

  assert.equal(featureNumberInvalid(-1, 'positive'), true);
  assert.equal(featureNumberInvalid(0, 'positive'), true);
  assert.equal(featureNumberInvalid(3.5, 'positive'), false);
  assert.equal(featureNumberInvalid(-0.5, 'nonnegative-mm'), true);
  assert.equal(featureNumberInvalid(0, 'nonnegative-mm'), false);

  const histRule = historyNumberRule(
    [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [50, 50] },
      { kind: 'extrude', sketch: 0, height: 10 },
      { kind: 'cell-grid', parent: { node: 1, side: 'solid' }, face: 'n1.top', mode: 'cut', cellShape: 'hex', cellSize: 4, wallWidth: 2, depth: 1.5, margin: 2 },
    ],
    2,
    'cellSize',
  );
  assert.equal(histRule, 'positive');
});

test('Detail tools guards: cell-grid wall>=cellSize refusal, duplicate panel dedup, rail-revolve re-edit fields & Network KO i18n (#1559)', () => {
  // 1. Cell Grid wallWidth >= cellSize refusal guard
  assert.equal(validateCellGridWallWidth(3.5, 4).valid, false);
  assert.equal(validateCellGridWallWidth(3.5, 3.5).valid, false);
  assert.equal(validateCellGridWallWidth(3.5, 1.5).valid, true);

  const badCellNode: ModelNode = {
    kind: 'cell-grid',
    parent: { node: 1, side: 'solid' },
    face: 'n1.top',
    mode: 'raised',
    cellShape: 'diamond',
    cellSize: 3.5,
    wallWidth: 4,
    depth: 1.2,
  };
  assert.equal(validateCellGridNodeWallWidth(badCellNode, {}).valid, false);
  assert.equal(validateCellGridNodeWallWidth({ ...badCellNode, wallWidth: 1.5 }, {}).valid, true);

  // 2. Cell Grid duplicate panel deduplication (CellGridControls owns cellShape, clip, pitchX/Y, web, stagger, cellAngle, flip)
  const cellNodes: ModelNode[] = [
    { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [30, 30] },
    { kind: 'extrude', sketch: 0, height: 30 },
    { ...badCellNode, wallWidth: 1.5 },
  ];
  const rawCellFields = editFields(cellNodes, 2, {});
  const dedupedCellFields = filterCellGridDuplicateEditFields(cellNodes[2], rawCellFields);
  assert.equal(dedupedCellFields.some(f => f.key === 'cellShape' || f.key === 'clip' || f.key === 'pitchX'), false);
  assert.equal(dedupedCellFields.some(f => f.key === 'mode'), true);
  assert.equal(dedupedCellFields.some(f => f.key === 'cellSize'), true);

  // 3. Rail Revolve re-edit restores Profile along rail, Axis, and Axis offset
  const railNodes: ModelNode[] = [
    { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 20 },
    { kind: 'sketch', profile: 'polygon', points: [[10, 0], [10, 30]], closed: false },
    { kind: 'rail-revolve', version: 1, profile: 0, rail: 1, axis: { origin: [0, 0], direction: 'y' } },
  ];
  const rawRailFields = editFields(railNodes, 2, {});
  const augRailFields = augmentRailRevolveEditFields(railNodes, 2, rawRailFields);
  const orderField = augRailFields.find(f => f.key === 'order');
  const axisField = augRailFields.find(f => f.key === 'axis');
  const offsetField = augRailFields.find(f => f.key === 'axisOffset');
  assert.ok(orderField && orderField.kind === 'choice', 'order choice field must be present');
  assert.ok(axisField && axisField.kind === 'choice', 'axis choice field must be present');
  assert.ok(offsetField && offsetField.kind === 'number', 'axisOffset number field must be present');

  const swapped = orderField.set(railNodes, 'ba');
  assert.equal((swapped[2] as Extract<ModelNode, { kind: 'rail-revolve' }>).profile, 1);
  assert.equal((swapped[2] as Extract<ModelNode, { kind: 'rail-revolve' }>).rail, 0);

  const shifted = offsetField.set(railNodes, 5);
  assert.deepEqual((shifted[2] as Extract<ModelNode, { kind: 'rail-revolve' }>).axis.origin, [5, 0]);

  const xAxisNodes = axisField.set(shifted, 'x');
  assert.equal((xAxisNodes[2] as Extract<ModelNode, { kind: 'rail-revolve' }>).axis.direction, 'x');
  assert.deepEqual((xAxisNodes[2] as Extract<ModelNode, { kind: 'rail-revolve' }>).axis.origin, [0, 5]);

  // 4. Rail Revolve HUD step summary swaps when order === 'ba'
  const swappedSteps = compactHudSteps(
    'rail-revolve',
    [
      { label: 'Profile', text: 'Sketch 1', done: true },
      { label: 'Rail', text: 'Sketch 2', done: true },
    ],
    { order: 'ba' },
  );
  assert.equal(swappedSteps[0].text, 'Sketch 2');
  assert.equal(swappedSteps[1].text, 'Sketch 1');

  // 5. Network Surface 'Center peak' localized to Korean
  assert.equal(translateHudFieldLabel('ko', 'Center peak'), '중심 높이');
});
