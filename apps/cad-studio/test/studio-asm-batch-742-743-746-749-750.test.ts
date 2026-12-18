import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  convertBodiesToPartInstances,
  unwrapBaseFeatureName,
} from '../src/assembly/bodyToPartConversion.ts';
import { resolveActiveToolDrawer } from '../src/assembly/activeToolDrawerState.ts';
import {
  formatAssemblyDofBadge,
  shouldShowCaptureRevertBanner,
} from '../src/assembly/mateDofBadge.ts';
import { selectTopThreeRemapCandidates } from '../src/assembly/mateRemapCandidates.ts';
import { ASSEMBLY_SCHEMA_PANELS } from '../src/assembly/assemblySchemaPanelRegistry.ts';

describe('Assembly P0/P1 batch (#742, #743, #746, #749, #750)', () => {
  it('converts bodies into uniquely named part instances and unwraps Base feature names (#742)', () => {
    const converted = convertBodiesToPartInstances([
      { id: 'b1', name: 'Base feature (base_link)' },
      { id: 'b1', name: 'Base feature (base_link)' },
      { id: 'b2', name: 'link_1' },
    ]);
    assert.equal(converted.length, 2);
    assert.equal(converted[0].partName, 'base_link');
    assert.equal(converted[1].partName, 'link_1');
    assert.equal(unwrapBaseFeatureName('Base feature (wrist)'), 'wrist');
    assert.equal(unwrapBaseFeatureName('  base feature (  arm_2  )  '), 'arm_2');
    assert.equal(unwrapBaseFeatureName('plain_part'), 'plain_part');
  });

  it('keeps a single active drawer and returns to properties on Escape, toggle, or Close steps (#743)', () => {
    assert.equal(resolveActiveToolDrawer('library', { type: 'open', drawer: 'mates' }), 'mates');
    assert.equal(resolveActiveToolDrawer('mates', { type: 'open', drawer: 'mates' }), 'properties');
    assert.equal(resolveActiveToolDrawer('measure', { type: 'escape' }), 'properties');
    assert.equal(resolveActiveToolDrawer('steps', { type: 'close-steps' }), 'properties');
  });

  it('formats canonical DOF tree badges and rejects invalid remainingDof without silent clamping (#746)', () => {
    assert.equal(formatAssemblyDofBadge({ isGrounded: true, hasConflict: false, remainingDof: 0 }), '(f)');
    assert.equal(formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: 0 }), '(0)');
    assert.equal(formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: 2 }), '(-2)');
    assert.equal(formatAssemblyDofBadge({ isGrounded: false, hasConflict: true, remainingDof: 0 }), '(!)');
    assert.throws(
      () => formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: -1 }),
      RangeError,
    );
    assert.throws(
      () => formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: 1.5 }),
      RangeError,
    );
    assert.throws(
      () => formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: Number.NaN }),
      RangeError,
    );
    assert.throws(
      () => formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: Number.POSITIVE_INFINITY }),
      RangeError,
    );
    assert.equal(shouldShowCaptureRevertBanner(true), true);
    assert.equal(shouldShowCaptureRevertBanner(false), false);
  });

  it('ranks and caps broken mate remap candidates to Top-3 (#749)', () => {
    const top3 = selectTopThreeRemapCandidates([
      { faceId: 'f4', label: 'Side', score: 0.4 },
      { faceId: 'f2', label: 'Top', score: 0.9 },
      { faceId: 'f1', label: 'Bottom', score: 0.9 },
      { faceId: 'f3', label: 'Front', score: 0.7 },
      { faceId: 'f0', label: 'Invalid', score: 0 },
      { faceId: 'fNaN', label: 'NaN', score: Number.NaN },
    ]);
    assert.deepEqual(
      top3.map((c) => c.faceId),
      ['f1', 'f2', 'f3'],
    );
  });

  it('registers all 6 assembly schema panels with explicit UI slots and EN/KO i18n keys (#750)', () => {
    assert.equal(ASSEMBLY_SCHEMA_PANELS.length, 6);
    assert.equal(
      ASSEMBLY_SCHEMA_PANELS.find((p) => p.id === 'design-table')?.surface,
      'bottom-dock',
    );
    const enPath = resolve(import.meta.dirname, '../src/i18n/locales/en/assemble-schema.json');
    const koPath = resolve(import.meta.dirname, '../src/i18n/locales/ko/assemble-schema.json');
    const en = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
    const ko = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;
    for (const panel of ASSEMBLY_SCHEMA_PANELS) {
      assert.equal(typeof en[panel.titleKey], 'string', `missing EN key: ${panel.titleKey}`);
      assert.equal(typeof ko[panel.titleKey], 'string', `missing KO key: ${panel.titleKey}`);
      assert.ok(en[panel.titleKey].trim().length > 0, `empty EN value: ${panel.titleKey}`);
      assert.ok(ko[panel.titleKey].trim().length > 0, `empty KO value: ${panel.titleKey}`);
    }
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  });
});
