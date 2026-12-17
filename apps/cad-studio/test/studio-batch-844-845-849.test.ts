import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServoBracketDraft,
  filterServoCatalog,
  HOBBY_SERVO_CATALOG,
} from '../src/robotics/servoCatalog';
import {
  bindCalloutToSetup,
  calloutsForSetup,
  formatSurfaceRoughnessLabel,
  STANDARD_RA_VALUES_UM,
  validateSurfaceRoughnessCallout,
} from '../src/drawing/surfaceRoughnessCallout';
import { planAnchoredInsert } from '../src/assembly/anchoredInsert';

describe('Studio catalog, roughness callout, and anchored insert batch (#844, #845, #849)', () => {
  it('#844: filterServoCatalog filters built-in servos and buildServoBracketDraft returns mate-ready bracket dimensions', () => {
    assert.ok(HOBBY_SERVO_CATALOG.length >= 4);
    assert.equal(filterServoCatalog({ category: 'micro' }).length, 2);
    assert.ok(filterServoCatalog({ minTorqueKgCm: 10 }).every(s => s.stallTorqueKgCm >= 10));

    const draft = buildServoBracketDraft('standard-55g', { wallThicknessMm: 3, clearanceMm: 0.5 });
    assert.ok(draft);
    assert.equal(draft.mateReady, true);
    assert.equal(draft.widthMm, 27);
    assert.equal(draft.depthMm, 60);
    assert.equal(draft.heightMm, 42.5);
    assert.equal(buildServoBracketDraft('unknown-servo'), null);
  });

  it('#845: surfaceRoughnessCallout validates, formats, and binds callouts to manufacturing setups', () => {
    assert.ok(STANDARD_RA_VALUES_UM.includes(1.6));
    const callout = {
      id: 'sr-1',
      targetRef: 'face:top',
      metric: 'Ra' as const,
      valueUm: 1.6,
      process: 'machined' as const,
    };
    assert.deepEqual(validateSurfaceRoughnessCallout(callout), { ok: true, errors: [] });
    assert.equal(formatSurfaceRoughnessLabel(callout), 'Ra 1.6 µm (machined)');
    assert.equal(validateSurfaceRoughnessCallout({ ...callout, valueUm: 0 }).ok, false);

    const bound = bindCalloutToSetup(callout, 'setup-op1');
    assert.equal(bound.setupId, 'setup-op1');
    assert.equal(calloutsForSetup([bound], 'setup-op1').length, 1);
    assert.equal(calloutsForSetup([bound], 'setup-op2').length, 0);
  });

  it('#849: planAnchoredInsert computes anchor-to-target translation and recommends follow-up mate kind', () => {
    const plan = planAnchoredInsert({
      partId: 'bolt-m4',
      partName: 'M4 Bolt',
      anchor: { id: 'under-head', label: 'Head seat', position: [0, 0, 5], normal: [0, 0, -1] },
      targetPartId: 'plate',
      targetFaceId: 'top-face',
      targetPosition: [20, 10, 15],
      targetNormal: [0, 0, 1],
    });
    assert.deepEqual(plan.placementTranslation, [20, 10, 10]);
    assert.equal(plan.suggestedMateKind, 'fastened');
    assert.match(plan.followUpPrompt, /fastened mate/);

    const sidePlan = planAnchoredInsert({
      partId: 'bracket',
      partName: 'Bracket',
      anchor: { id: 'slot', label: 'Slot face', position: [1, 2, 3], normal: [1, 0, 0] },
      targetPartId: 'frame',
      targetFaceId: 'rail-top',
      targetPosition: [10, 20, 30],
      targetNormal: [0, 0, 1],
    });
    assert.equal(sidePlan.suggestedMateKind, 'coincident');
  });
});
