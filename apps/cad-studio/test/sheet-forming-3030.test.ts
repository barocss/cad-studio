import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHEET_ENCLOSURE_PRESETS,
  buildSheetEnclosureStudioDoc,
} from '@barocss/cad-model/app';
import { emptyDoc } from '@barocss/cad-model/doc';
import { validateNumericDraft } from '../src/ui/NumericDraftInput';
import {
  SHEET_FORMING_MATERIAL_OPTIONS,
  evaluateDeepDrawValidated,
  evaluateSpringbackValidated,
  extractActiveSheetMetalParams,
  runSheetDeepDrawCalculation,
  runSheetSpringbackCalculation,
} from '../src/ui/sheetFormingPanelModel';

test('Sheet-Metal Bend Springback & V-Die Tonnage evaluates all forming alloys (#3030)', () => {
  for (const mat of SHEET_FORMING_MATERIAL_OPTIONS) {
    const res = runSheetSpringbackCalculation({
      material: mat.id,
      thicknessMM: 2.0,
      insideRadiusMM: 4.0,
      targetBendAngleDeg: 90,
      bendLengthMM: 250,
      vDieFactor: 8,
    });
    assert.ok(res.requiredOverbendAngleDeg >= 90, `${mat.id} overbend must be >= target angle`);
    assert.ok(res.bendingTonnageMetricTonnes > 0, `${mat.id} press tonnage must be positive`);
    assert.ok(res.springbackFactorKs > 0 && res.springbackFactorKs <= 1);
  }
});

test('Deep-Drawing Cup computes exact blank diameter D0 and schedules multi-stage redraws when DR > LDR (#3030)', () => {
  const shallow = runSheetDeepDrawCalculation({
    material: 'dc04-mild-steel',
    cupDiameterMM: 80,
    cupHeightMM: 30,
    thicknessMM: 1.2,
    bottomCornerRadiusMM: 5,
    flangeDiameterMM: 80,
  });
  assert.equal(shallow.feasibleInSingleDraw, true);
  assert.equal(shallow.stages.length, 1);
  assert.ok(shallow.blankDiameterMM > 80);

  const deep = runSheetDeepDrawCalculation({
    material: 'dc04-mild-steel',
    cupDiameterMM: 50,
    cupHeightMM: 90,
    thicknessMM: 1.2,
    bottomCornerRadiusMM: 5,
    flangeDiameterMM: 64,
  });
  assert.equal(deep.feasibleInSingleDraw, false);
  assert.ok(deep.stages.length >= 2, 'deep cup must schedule redraw stages');
  assert.ok(deep.totalPressTonnageMetricTonnes > 0);
});

test('#1449 Numeric draft parser handles empty, minus, and negative drafts without digit concatenation', () => {
  assert.equal(validateNumericDraft(''), null);
  assert.equal(validateNumericDraft('-'), null);
  assert.equal(validateNumericDraft('.'), null);
  assert.equal(validateNumericDraft('-100'), -100);
  assert.equal(validateNumericDraft('10'), 10);
  assert.equal(validateNumericDraft('12.5'), 12.5);
});

test('#1449 Deep Drawing & Springback block geometrically impossible dimensions', () => {
  // Deep Drawing: rc >= d/2 must be blocked
  const badRc = evaluateDeepDrawValidated({
    material: 'dc04-mild-steel',
    cupDiameterMM: 60,
    cupHeightMM: 55,
    thicknessMM: 1.2,
    bottomCornerRadiusMM: 35,
    flangeDiameterMM: 72,
  });
  assert.equal(badRc.ok, false);
  assert.equal(badRc.result, null);
  assert.ok(badRc.errors.some(e => e.key === 'sheetLab.deepDraw.errCornerExceedsRadius'));

  // Deep Drawing: df < d must be blocked
  const badFlange = evaluateDeepDrawValidated({
    material: 'dc04-mild-steel',
    cupDiameterMM: 60,
    cupHeightMM: 55,
    thicknessMM: 1.2,
    bottomCornerRadiusMM: 5,
    flangeDiameterMM: 50,
  });
  assert.equal(badFlange.ok, false);
  assert.ok(badFlange.errors.some(e => e.key === 'sheetLab.deepDraw.errFlangeBelowCup'));

  // Springback: targetAngle >= 180 or <= 0 must be blocked
  const badAngle = evaluateSpringbackValidated({
    material: 'ss304-stainless',
    thicknessMM: 2,
    insideRadiusMM: 3,
    targetBendAngleDeg: 180,
    bendLengthMM: 250,
    vDieFactor: 8,
  });
  assert.equal(badAngle.ok, false);
  assert.ok(badAngle.errors.some(e => e.key === 'sheetLab.springback.errAngleRange'));

  // Springback: overbendAngle >= 180° (die interference) must be blocked
  const overbendClash = evaluateSpringbackValidated({
    material: 'ti6al4v-annealed',
    thicknessMM: 2,
    insideRadiusMM: 6,
    targetBendAngleDeg: 178,
    bendLengthMM: 250,
    vDieFactor: 8,
  });
  assert.equal(overbendClash.ok, false);
  assert.ok(overbendClash.errors.some(e => e.key === 'sheetLab.springback.errOverbendInterference'));
});

test('#1449 extractActiveSheetMetalParams reads active sheet metal body dimensions and returns null on empty doc', () => {
  assert.equal(extractActiveSheetMetalParams(emptyDoc()), null);

  const sheetDoc = buildSheetEnclosureStudioDoc(SHEET_ENCLOSURE_PRESETS[0]);
  const extracted = extractActiveSheetMetalParams(sheetDoc);
  assert.ok(extracted, 'expected extracted sheet metal params from enclosure doc');
  assert.ok(extracted.widthMM >= 10 && extracted.heightMM >= 10);
  assert.ok(extracted.thicknessMM > 0 && extracted.bendRadiusMM > 0);
  assert.ok(extracted.kFactor > 0 && extracted.kFactor <= 1);
});
