import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatConstraintPresetLabel,
  formatDetailViewHeading,
  formatModelToolAriaLabel,
  getMeshFileDialogCopy,
  getProductionSheetCopy,
} from '../src/i18n/dialogsAndSheetI18n.ts';
import {
  resolveDisabledToolButtonTooltip,
  resolveRibbonTileLabel,
} from '../src/ui/ribbonShortLabelAndTooltip.ts';
import {
  getCageControlLabel,
  localizeDiagnosticToast,
} from '../src/i18n/domainDiagnosticsI18n.ts';
import {
  build3mfPackageEntryList,
  evaluatePrintabilitySummary,
  validateTpmsLatticeConfig,
} from '../src/mesh/tpmsLatticePrintPrep.ts';
import {
  ADDITIONAL_MODEL_COMMANDS,
  getAdditionalModelCommandLabel,
  listAdditionalModelCommandsByDomain,
} from '../src/app/missingModelCommandEntries.ts';

test('dialogsAndSheetI18n returns Korean and English copy without hardcoded fallbacks', () => {
  assert.equal(getMeshFileDialogCopy('ko').openAsIs, '그대로 열기');
  assert.equal(getProductionSheetCopy('ko').title, '제작 도면 시트 (ISO 128)');
  assert.equal(formatDetailViewHeading('ko', 'A'), '상세 뷰 (A)');
  assert.equal(formatModelToolAriaLabel('ko', '돌출', 'options'), '돌출 옵션');
  assert.equal(formatConstraintPresetLabel('ko', '수평'), '구속조건: 수평');
});

test('ribbonShortLabelAndTooltip prefers short labels and sets title fallback for disabled buttons', () => {
  assert.equal(
    resolveRibbonTileLabel({ commandId: 'hollow', translatedLabel: 'Hollow for printing' }),
    'Hollow',
  );
  assert.equal(
    resolveRibbonTileLabel({ commandId: 'split-bed', translatedLabel: 'Split to fit the bed' }),
    'Split Bed',
  );

  const disabled = resolveDisabledToolButtonTooltip({
    disabled: true,
    prereqReason: 'Select a closed sketch profile first.',
    fallbackLabel: 'Extrude',
  });
  assert.equal(disabled.dataTipOff, 'Select a closed sketch profile first.');
  assert.equal(disabled.title, 'Select a closed sketch profile first.');
});

test('domainDiagnosticsI18n localizes cage controls and strips internal IDs from toast messages', () => {
  assert.equal(getCageControlLabel('ko', 'bevel'), '베벨');
  assert.equal(getCageControlLabel('en', 'thicken'), 'Thicken');

  assert.equal(localizeDiagnosticToast('Already horizontal', 'ko'), '이미 수평입니다');
  assert.equal(localizeDiagnosticToast('Measured: -2 mm b1 Extrude.height', 'ko'), 'Measured: -2 mm');
});

test('tpmsLatticePrintPrep validates lattice params, checks printability, and builds 3MF entries', () => {
  assert.equal(
    validateTpmsLatticeConfig({ kind: 'gyroid', cellSizeMm: 8, wallThicknessMm: 1.2, relativeDensity: 0.35 }).valid,
    true,
  );
  assert.equal(
    validateTpmsLatticeConfig({ kind: 'gyroid', cellSizeMm: -1, wallThicknessMm: 1.2, relativeDensity: 1.2 }).valid,
    false,
  );

  assert.equal(evaluatePrintabilitySummary(1.0).printable, true);
  assert.equal(evaluatePrintabilitySummary(0.4).printable, false);
  assert.deepEqual(build3mfPackageEntryList('gyroid-core'), [
    '[Content_Types].xml',
    '_rels/.rels',
    '3D/gyroid-core.model',
  ]);
});

test('missingModelCommandEntries exposes all 5 previously unwired @barocss/cad-model commands', () => {
  assert.equal(ADDITIONAL_MODEL_COMMANDS.length, 5);
  assert.equal(listAdditionalModelCommandsByDomain('surface')[0].id, 'rail-revolve');
  assert.equal(getAdditionalModelCommandLabel('worm-wheel', 'ko'), '웜 휠');
  assert.equal(getAdditionalModelCommandLabel('fit-pair', 'en'), 'Fit Pair');
});
