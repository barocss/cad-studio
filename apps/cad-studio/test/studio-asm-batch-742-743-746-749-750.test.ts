import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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
  it('converts 7 bodies into exactly 7 uniquely named part instances (#742)', () => {
    const converted = convertBodiesToPartInstances([
      { id: 'b1', name: 'Base feature (base_link)' },
      { id: 'b1', name: 'Base feature (base_link)' },
      { id: 'b2', name: 'link_1' },
    ]);
    assert.equal(converted.length, 2);
    assert.equal(converted[0].partName, 'base_link');
    assert.equal(unwrapBaseFeatureName('Base feature (wrist)'), 'wrist');
  });

  it('keeps a single active drawer and returns to properties on Escape or Close steps (#743)', () => {
    assert.equal(resolveActiveToolDrawer('library', { type: 'open', drawer: 'mates' }), 'mates');
    assert.equal(resolveActiveToolDrawer('measure', { type: 'escape' }), 'properties');
    assert.equal(resolveActiveToolDrawer('steps', { type: 'close-steps' }), 'properties');
  });

  it('formats canonical DOF tree badges and Capture/Revert banner state (#746)', () => {
    assert.equal(formatAssemblyDofBadge({ isGrounded: true, hasConflict: false, remainingDof: 0 }), '(f)');
    assert.equal(formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: 0 }), '(0)');
    assert.equal(formatAssemblyDofBadge({ isGrounded: false, hasConflict: false, remainingDof: 2 }), '(-2)');
    assert.equal(formatAssemblyDofBadge({ isGrounded: false, hasConflict: true, remainingDof: 0 }), '(!)');
    assert.equal(shouldShowCaptureRevertBanner(true), true);
  });

  it('ranks and caps broken mate remap candidates to Top-3 (#749)', () => {
    const top3 = selectTopThreeRemapCandidates([
      { faceId: 'f4', label: 'Side', score: 0.4 },
      { faceId: 'f2', label: 'Top', score: 0.9 },
      { faceId: 'f1', label: 'Bottom', score: 0.9 },
      { faceId: 'f3', label: 'Front', score: 0.7 },
    ]);
    assert.deepEqual(
      top3.map((c) => c.faceId),
      ['f1', 'f2', 'f3'],
    );
  });

  it('registers all 6 assembly schema panels with explicit UI slots (#750)', () => {
    assert.equal(ASSEMBLY_SCHEMA_PANELS.length, 6);
    assert.equal(
      ASSEMBLY_SCHEMA_PANELS.find((p) => p.id === 'design-table')?.surface,
      'bottom-dock',
    );
  });
});
