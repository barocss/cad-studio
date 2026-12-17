import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServoBracketDraft,
  buildServoBracketDraftResult,
  filterServoCatalog,
  HOBBY_SERVO_CATALOG,
  SERVO_BRACKET_CLEARANCE_BOUNDS,
  SERVO_BRACKET_WALL_BOUNDS,
} from '../src/robotics/servoCatalog';
import {
  bindCalloutToSetup,
  calloutsForSetup,
  formatSurfaceRoughnessLabel,
  STANDARD_RA_VALUES_UM,
  validateSurfaceRoughnessCallout,
} from '../src/drawing/surfaceRoughnessCallout';
import { planAnchoredInsert } from '../src/assembly/anchoredInsert';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';

describe('Studio catalog, roughness callout, and anchored insert batch (#844, #845, #849)', () => {
  it('#844: servoCatalog filters built-in servos and rejects invalid/zero/negative/oversized dimensions explicitly', () => {
    assert.ok(HOBBY_SERVO_CATALOG.length >= 4);
    assert.equal(filterServoCatalog({ category: 'micro' }).length, 2);
    assert.ok(filterServoCatalog({ minTorqueKgCm: 10 }).every(s => s.stallTorqueKgCm >= 10));
    assert.throws(() => filterServoCatalog({ minTorqueKgCm: -1 }), RangeError);
    assert.throws(() => filterServoCatalog({ minTorqueKgCm: Number.NaN }), RangeError);

    const draft = buildServoBracketDraft('standard-55g', { wallThicknessMm: 3, clearanceMm: 0.5 });
    assert.ok(draft);
    assert.equal(draft.mateReady, true);
    assert.equal(draft.widthMm, 27);
    assert.equal(draft.depthMm, 60);
    assert.equal(draft.heightMm, 42.5);
    assert.equal(buildServoBracketDraft('unknown-servo'), null);

    // Explicit rejection instead of silent Math.max clamping
    assert.equal(buildServoBracketDraftResult('standard-55g', { wallThicknessMm: 0 }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { wallThicknessMm: -2 }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { wallThicknessMm: Number.NaN }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { wallThicknessMm: SERVO_BRACKET_WALL_BOUNDS.min - 0.1 }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { wallThicknessMm: SERVO_BRACKET_WALL_BOUNDS.max + 1 }).ok, false);

    assert.equal(buildServoBracketDraftResult('standard-55g', { clearanceMm: 0 }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { clearanceMm: -0.5 }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { clearanceMm: Number.POSITIVE_INFINITY }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { clearanceMm: SERVO_BRACKET_CLEARANCE_BOUNDS.min - 0.05 }).ok, false);
    assert.equal(buildServoBracketDraftResult('standard-55g', { clearanceMm: SERVO_BRACKET_CLEARANCE_BOUNDS.max + 1 }).ok, false);

    assert.throws(() => buildServoBracketDraft('standard-55g', { wallThicknessMm: 0.5 }), RangeError);
    const koErr = buildServoBracketDraftResult('standard-55g', { wallThicknessMm: 0 }, 'ko');
    assert.equal(koErr.ok, false);
    if (!koErr.ok) {
      assert.equal(koErr.errorKey, 'servoCatalog.error.wallThicknessInvalid');
      assert.match(koErr.error, /벽 두께/);
    }
  });

  it('#845: surfaceRoughnessCallout validates, formats in EN/KO, and binds callouts to manufacturing setups', () => {
    assert.ok(STANDARD_RA_VALUES_UM.includes(1.6));
    const callout = {
      id: 'sr-1',
      targetRef: 'face:top',
      metric: 'Ra' as const,
      valueUm: 1.6,
      process: 'machined' as const,
    };
    assert.deepEqual(validateSurfaceRoughnessCallout(callout, 'en'), { ok: true, errorKeys: [], errors: [] });
    assert.equal(formatSurfaceRoughnessLabel(callout, 'en'), 'Ra 1.6 µm (machined)');
    assert.equal(formatSurfaceRoughnessLabel(callout, 'ko'), 'Ra 1.6 µm (절삭)');

    const invalidEn = validateSurfaceRoughnessCallout({ ...callout, valueUm: 0 }, 'en');
    assert.equal(invalidEn.ok, false);
    assert.deepEqual(invalidEn.errorKeys, ['surfaceRoughness.error.valueInvalid']);
    const invalidKo = validateSurfaceRoughnessCallout({ ...callout, targetRef: '  ' }, 'ko');
    assert.equal(invalidKo.ok, false);
    assert.deepEqual(invalidKo.errorKeys, ['surfaceRoughness.error.targetRequired']);
    assert.match(invalidKo.errors[0], /참조/);

    const bound = bindCalloutToSetup(callout, 'setup-op1');
    assert.equal(bound.setupId, 'setup-op1');
    assert.equal(calloutsForSetup([bound], 'setup-op1').length, 1);
    assert.equal(calloutsForSetup([bound], 'setup-op2').length, 0);
  });

  it('#849: planAnchoredInsert computes anchor-to-target translation, validates inputs, and localizes follow-up mate prompt', () => {
    const req = {
      partId: 'bolt-m4',
      partName: 'M4 Bolt',
      anchor: { id: 'under-head', label: 'Head seat', position: [0, 0, 5] as const, normal: [0, 0, -1] as const },
      targetPartId: 'plate',
      targetFaceId: 'top-face',
      targetPosition: [20, 10, 15] as const,
      targetNormal: [0, 0, 1] as const,
    };
    const plan = planAnchoredInsert(req, 'en');
    assert.deepEqual(plan.placementTranslation, [20, 10, 10]);
    assert.equal(plan.suggestedMateKind, 'fastened');
    assert.equal(plan.followUpPromptKey, 'anchoredInsert.prompt.fastened');
    assert.match(plan.followUpPrompt, /fastened mate/);

    const koPlan = planAnchoredInsert(req, 'ko');
    assert.match(koPlan.followUpPrompt, /고정 메이트/);

    const sidePlan = planAnchoredInsert({
      ...req,
      partId: 'bracket',
      partName: 'Bracket',
      anchor: { id: 'slot', label: 'Slot face', position: [1, 2, 3], normal: [1, 0, 0] },
      targetPartId: 'frame',
      targetFaceId: 'rail-top',
      targetPosition: [10, 20, 30],
      targetNormal: [0, 0, 1],
    }, 'en');
    assert.equal(sidePlan.suggestedMateKind, 'coincident');
    assert.equal(sidePlan.followUpPromptKey, 'anchoredInsert.prompt.coincident');

    assert.throws(() => planAnchoredInsert({ ...req, partId: '' }), RangeError);
    assert.throws(() => planAnchoredInsert({ ...req, targetPosition: [Number.NaN, 0, 0] }), RangeError);
  });

  it('keeps EN/KO i18n dictionary keys in parity', () => {
    const report = findMissingI18nKeys('en', 'ko');
    assert.equal(report.ok, true, `Missing/extra i18n keys: ${JSON.stringify(report)}`);
  });
});
