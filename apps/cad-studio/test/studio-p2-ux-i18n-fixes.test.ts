import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  resolveModifyDockIconId,
  resolveModifyDockLabelKey,
} from '../src/sketch/sketchToolDockModel.ts';
import { formatTreeFeatureLabel } from '../src/i18n/fieldsRibbonI18n.ts';
import { describeHistoryChange } from '../src/state/studioHistoryControls.ts';

const LOCALES_DIR = path.resolve(import.meta.dirname, '../src/i18n/locales');

function readJson(rel: string): Record<string, string> {
  return JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, rel), 'utf8')) as Record<string, string>;
}

test('EN/KO locale parity for P2 UX/i18n keys', () => {
  const files = [
    'sketch-reasons.json',
    'viewport.json',
    'diagnostics.json',
    'inspector-history.json',
    'mfg-export.json',
    'assemble-schema.json',
    'diagnostics-prereq.json',
  ];
  for (const file of files) {
    const en = readJson(`en/${file}`);
    const ko = readJson(`ko/${file}`);
    for (const key of Object.keys(en)) {
      assert.ok(key in ko, `Missing KO key "${key}" in ${file}`);
    }
    for (const key of Object.keys(ko)) {
      assert.ok(key in en, `Missing EN key "${key}" in ${file}`);
    }
  }
});

test('Modify dock resolves 2D Chamfer icon and label key (#1803)', () => {
  assert.equal(resolveModifyDockLabelKey('select', 'fillet', null, 'chamfer'), 'sketch.modify.chamfer');
  assert.equal(resolveModifyDockIconId('select', 'fillet', null, 'chamfer'), 'chamfer');
  assert.equal(resolveModifyDockLabelKey('select', 'fillet', null, 'fillet'), 'sketch.modify.fillet');
  assert.equal(resolveModifyDockIconId('select', 'fillet', null, 'fillet'), 'fillet');
});

test('formatTreeFeatureLabel localizes float Extrude and mechanical labels in KO (#1800, #1803)', () => {
  assert.equal(formatTreeFeatureLabel('Extrude 12.5', 'ko'), '돌출 12.5');
  assert.match(formatTreeFeatureLabel('DIN 580 Eye Bolt', 'ko'), /아이 볼트/);
  assert.match(formatTreeFeatureLabel('Spur Gear', 'ko'), /스퍼 기어/);
  assert.match(formatTreeFeatureLabel('Helical Gear', 'ko'), /헬리컬 기어/);
});

test('describeHistoryChange reports revolute joint angle Undo/Redo toast (#1801)', () => {
  const before = {
    version: 1,
    nodes: [],
    mates: [{ id: 'm1', kind: 'revolute', angle: 15, name: 'Arm Joint' }],
  } as unknown as Parameters<typeof describeHistoryChange>[0];
  const after = {
    version: 1,
    nodes: [],
    mates: [{ id: 'm1', kind: 'revolute', angle: 45, name: 'Arm Joint' }],
  } as unknown as Parameters<typeof describeHistoryChange>[1];
  const koMsg = describeHistoryChange(before, after, 'ko');
  const enMsg = describeHistoryChange(before, after, 'en');
  assert.match(koMsg, /Arm Joint.*각도.*15°.*45°/);
  assert.match(enMsg, /Arm Joint.*angle.*15°.*45°/);
});
