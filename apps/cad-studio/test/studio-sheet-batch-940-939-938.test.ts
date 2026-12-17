import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TOOL_PANEL_Z_INDEX,
  computeErrorBoxMaxHeightPx,
  getSheetPopoverZIndex,
  isPopoverAboveToolPanel,
  resolveSheetFloatingRect,
} from '../src/sheet/sheetOverlayLayering.ts';
import {
  formatCylindricalFaceChipLabel,
  validateJogStepOffset,
} from '../src/sheet/jogAndBendFaceLabel.ts';
import {
  formatBendDetailSummary,
  formatFlatPatternPartLabel,
  getFlatPatternCopy,
  getFlatPatternModalFooterLayout,
} from '../src/sheet/flatPatternModalI18n.ts';

test('sheetOverlayLayering prevents ViewCube/badge overlap and keeps popovers above tool panels', () => {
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
  assert.ok(computeErrorBoxMaxHeightPx(300, 56) >= 96);
});

test('jogAndBendFaceLabel rejects 0 and negative offsets without silent clamping and labels bend faces correctly', () => {
  const zero = validateJogStepOffset(0, 100, 'ko');
  assert.equal(zero.valid, false);
  assert.equal(zero.clampedSilently, false);

  const neg = validateJogStepOffset(-5, 100, 'ko');
  assert.equal(neg.valid, false);
  assert.equal(neg.clampedSilently, false);

  const huge = validateJogStepOffset(99999, 100, 'ko');
  assert.equal(huge.valid, false);

  assert.equal(
    formatCylindricalFaceChipLabel({ isSheetBendFace: true, radiusMm: 1.5, locale: 'ko' }),
    '굽힘 면 · R1.5 mm',
  );
  assert.equal(
    formatCylindricalFaceChipLabel({ isSheetBendFace: false, radiusMm: 1.5, locale: 'en' }),
    'Hole · Ø 3 mm',
  );
});

test('flatPatternModalI18n replaces internal IDs, localizes strings, and pins footer actions', () => {
  assert.equal(formatFlatPatternPartLabel('n3.leg0.a', 0, 'ko'), '면 1');
  assert.equal(formatFlatPatternPartLabel('n3.bend1', 0, 'ko'), '굽힘 1');
  assert.equal(
    formatBendDetailSummary({ direction: 'DOWN', bendAngleDeg: 90, includedAngleDeg: 90, locale: 'ko' }),
    '하향 · 굽힘 90° · 내각 90°',
  );
  assert.equal(getFlatPatternCopy('ko').loading, '전개도를 불러오는 중...');
  assert.equal(getFlatPatternModalFooterLayout().position, 'sticky');
});
