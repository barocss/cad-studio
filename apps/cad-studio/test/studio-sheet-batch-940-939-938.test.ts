import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  TOOL_PANEL_Z_INDEX,
  computeErrorBoxMaxHeightPx,
  getSheetPopoverZIndex,
  isPopoverAboveToolPanel,
  resolveSheetFloatingRect,
} from '../src/sheet/sheetOverlayLayering.ts';
import {
  SHEET_I18N_KEYS,
  assertValidJogStepOffset,
  formatCylindricalFaceChipLabel,
  validateJogStepOffset,
} from '../src/sheet/jogAndBendFaceLabel.ts';
import {
  FLAT_PATTERN_I18N_KEYS,
  formatBendDetailSummary,
  formatFlatPatternPartLabel,
  getFlatPatternCopy,
  getFlatPatternModalFooterLayout,
} from '../src/sheet/flatPatternModalI18n.ts';

test('sheetOverlayLayering prevents ViewCube/badge overlap, keeps popovers above tool panels, and rejects invalid bounds', () => {
  const rect = resolveSheetFloatingRect(
    { top: 10, left: 120, width: 120, height: 34 },
    {
      viewportWidth: 1280,
      viewportHeight: 900,
      recoveryBadgeRightPx: 220,
      recoveryBadgeBottomPx: 44,
      viewCubeReservePx: 140,
      footerReservePx: 60,
    },
  );
  assert.ok(rect.left >= 232);
  assert.ok(rect.top >= 52);
  assert.equal(isPopoverAboveToolPanel(getSheetPopoverZIndex(), TOOL_PANEL_Z_INDEX), true);
  assert.equal(computeErrorBoxMaxHeightPx(300, 56), 228);

  assert.throws(
    () =>
      resolveSheetFloatingRect(
        { top: 0, left: 0, width: 120, height: 34 },
        {
          viewportWidth: 0,
          viewportHeight: 900,
          recoveryBadgeRightPx: 220,
          recoveryBadgeBottomPx: 44,
          viewCubeReservePx: 140,
          footerReservePx: 60,
        },
      ),
    RangeError,
  );
  assert.throws(
    () => computeErrorBoxMaxHeightPx(40, 56),
    RangeError,
  );
});

test('jogAndBendFaceLabel rejects invalid offsets with explicit RangeError and no silent clamping', () => {
  const zero = validateJogStepOffset(0, 100, 'ko');
  assert.equal(zero.valid, false);
  assert.equal(zero.clampedSilently, false);
  assert.equal(zero.reasonKey, SHEET_I18N_KEYS.jogOffsetNonPositive);

  const neg = validateJogStepOffset(-5, 100, 'ko');
  assert.equal(neg.valid, false);
  assert.equal(neg.clampedSilently, false);

  const huge = validateJogStepOffset(99999, 100, 'ko');
  assert.equal(huge.valid, false);
  assert.equal(huge.reasonKey, SHEET_I18N_KEYS.jogOffsetTooLarge);

  const badMax = validateJogStepOffset(10, 0, 'en');
  assert.equal(badMax.valid, false);
  assert.equal(badMax.reasonKey, SHEET_I18N_KEYS.jogMaxInvalid);

  assert.equal(assertValidJogStepOffset(12.5, 100, 'en'), 12.5);
  assert.throws(() => assertValidJogStepOffset(0, 100, 'en'), RangeError);
  assert.throws(() => assertValidJogStepOffset(-1, 100, 'ko'), RangeError);
  assert.throws(() => assertValidJogStepOffset(101, 100, 'en'), RangeError);
  assert.throws(() => assertValidJogStepOffset(10, -5, 'en'), RangeError);

  assert.equal(
    formatCylindricalFaceChipLabel({ isSheetBendFace: true, radiusMm: 1.5, locale: 'ko' }),
    '굽힘 면 · R1.5 mm',
  );
  assert.equal(
    formatCylindricalFaceChipLabel({ isSheetBendFace: false, radiusMm: 1.5, locale: 'en' }),
    'Hole · Ø 3 mm',
  );
  assert.throws(
    () => formatCylindricalFaceChipLabel({ isSheetBendFace: true, radiusMm: 0, locale: 'en' }),
    RangeError,
  );
});

test('flatPatternModalI18n replaces internal IDs, localizes strings, validates inputs, and pins footer actions', () => {
  assert.equal(formatFlatPatternPartLabel('n3.leg0.a', 0, 'ko'), '면 1');
  assert.equal(formatFlatPatternPartLabel('n3.bend1', 0, 'ko'), '굽힘 1');
  assert.equal(
    formatBendDetailSummary({ direction: 'DOWN', bendAngleDeg: 90, includedAngleDeg: 90, locale: 'ko' }),
    '하향 · 굽힘 90° · 내각 90°',
  );
  assert.equal(
    formatBendDetailSummary({ direction: 'UP', bendAngleDeg: 45, includedAngleDeg: null, locale: 'en' }),
    'UP · Bend 45°',
  );
  assert.equal(getFlatPatternCopy('ko').loading, '전개도를 불러오는 중...');
  const footer = getFlatPatternModalFooterLayout();
  assert.equal(footer.position, 'sticky');
  assert.equal(footer.flexShrink, 0);

  assert.throws(() => formatFlatPatternPartLabel('n3.leg0.a', -1, 'en'), RangeError);
  assert.throws(
    () => formatBendDetailSummary({ direction: 'UP', bendAngleDeg: Number.NaN, includedAngleDeg: 90, locale: 'en' }),
    RangeError,
  );
});

test('EN/KO sheet.json keeps 100% parity under 40 KB with all sheet and flatPattern keys', () => {
  const enPath = path.resolve(import.meta.dirname, '../src/i18n/locales/en/sheet.json');
  const koPath = path.resolve(import.meta.dirname, '../src/i18n/locales/ko/sheet.json');
  const enRaw = fs.readFileSync(enPath, 'utf8');
  const koRaw = fs.readFileSync(koPath, 'utf8');
  assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40000);
  assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40000);

  const en = JSON.parse(enRaw) as Record<string, string>;
  const ko = JSON.parse(koRaw) as Record<string, string>;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());

  const requiredKeys = [
    ...Object.values(SHEET_I18N_KEYS),
    ...Object.values(FLAT_PATTERN_I18N_KEYS).filter(
      (k) => k !== 'common.close' && k !== 'flatPattern.profile.default',
    ),
  ];
  for (const key of requiredKeys) {
    assert.ok(key in en, `Missing EN key: ${key}`);
    assert.ok(key in ko, `Missing KO key: ${key}`);
  }
});
