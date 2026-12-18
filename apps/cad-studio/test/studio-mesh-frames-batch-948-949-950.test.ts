import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  formatMeshSubdFramesError,
  sanitizeInternalBodyIds,
} from '../src/features/mesh/meshSubdFramesErrorSanitizer';
import {
  evaluateHollowWallThicknessInput,
  validateToBrepPlanarAngle,
} from '../src/features/mesh/meshConversionAndHollowGuards';
import {
  getMeshRepairStrings,
  getSplitBedStrings,
  getSubdCageExtraStrings,
  resolveFloatingInputClearOfBadge,
  resolveFloatingInputClearOfViewCube,
} from '../src/features/mesh/meshAndFramesOverlayI18n';

test('sanitizes raw Mesh/SubD/Frames error codes and strips internal IDs b2, b3, b4_part7', () => {
  const notNeeded = formatMeshSubdFramesError('NOT_NEEDED', 'ko');
  assert.equal(notNeeded.code, 'NOT_NEEDED');
  assert.match(notNeeded.message, /분할이 필요하지 않습니다/);

  const primitive = formatMeshSubdFramesError('PRIMITIVE_SIZE', 'ko');
  assert.equal(primitive.code, 'PRIMITIVE_SIZE');
  assert.match(primitive.message, /0 mm보다 큰 양수/);

  const capEnd = formatMeshSubdFramesError('CAP_END', 'ko');
  assert.equal(capEnd.code, 'CAP_END');
  assert.match(capEnd.message, /엔드 캡/);

  const bead = formatMeshSubdFramesError('BEAD_SEAM_NOT_PLANAR', 'ko');
  assert.equal(bead.code, 'BEAD_SEAM_NOT_PLANAR');
  assert.match(bead.message, /평면 접합부/);

  assert.equal(sanitizeInternalBodyIds('Split failed on b2', 'ko'), 'Split failed on 선택된 바디');
  assert.equal(sanitizeInternalBodyIds('Hollow (b3)', 'ko'), 'Hollow');
  assert.equal(sanitizeInternalBodyIds('End cap failed for b4_part7', 'ko'), 'End cap failed for 선택된 바디');
});

test('validates To B-Rep Planar angle bounds and prevents Hollow wall thickness focus jump', () => {
  const zero = validateToBrepPlanarAngle(0, 'ko');
  assert.equal(zero.valid, false);
  assert.equal(zero.code, 'PLANAR_ANGLE_OUT_OF_RANGE');
  assert.equal(zero.clearPending, true);
  assert.match(zero.message ?? '', /0.5°/);

  const neg = validateToBrepPlanarAngle(-5, 'en');
  assert.equal(neg.valid, false);
  assert.equal(neg.clearPending, true);

  const ok = validateToBrepPlanarAngle(5, 'ko');
  assert.equal(ok.valid, true);
  assert.equal(ok.message, null);

  const hollowZero = evaluateHollowWallThicknessInput('0', 'ko');
  assert.equal(hollowZero.valid, false);
  assert.equal(hollowZero.shouldShiftFocus, false);
  assert.equal(hollowZero.focusTarget, 'wallThickness');
  assert.equal(hollowZero.preserveInputValue, true);
  assert.equal(hollowZero.retainedRawValue, '0');
  assert.match(hollowZero.message ?? '', /0 mm보다 커야 합니다/);
});

test('localizes Mesh Repair, Split Bed, and SubD Cage details and resolves ViewCube/badge overlap', () => {
  const repairKo = getMeshRepairStrings('ko');
  assert.equal(repairKo.checkRepair, '복구 결과 확인');
  assert.equal(repairKo.applyRepair, '복구 적용');
  assert.equal(repairKo.cancel, '취소');
  assert.match(repairKo.closedAndCleanSummary(144), /144개/);

  const splitKo = getSplitBedStrings('ko');
  assert.equal(splitKo.printer, '프린터');
  assert.equal(splitKo.pinDiameter, '핀 지름(Ø)');
  assert.equal(splitKo.pinLength, '핀 길이');
  assert.match(splitKo.alreadyFitsBed, /베드 크기 안에/);

  const cageKo = getSubdCageExtraStrings('ko');
  assert.equal(cageKo.cageDetails, '케이지 상세');

  const clearedCube = resolveFloatingInputClearOfViewCube(
    { x: 1110, y: 30, width: 130, height: 36 },
    { x: 1140, y: 20, width: 100, height: 100 },
    16,
  );
  assert.equal(clearedCube.adjusted, true);
  assert.ok(clearedCube.box.x + clearedCube.box.width + 16 <= 1140);

  const clearedBadge = resolveFloatingInputClearOfBadge(
    { x: 24, y: 28, width: 120, height: 34 },
    { x: 16, y: 16, width: 180, height: 32 },
    12,
  );
  assert.equal(clearedBadge.adjusted, true);
  assert.ok(clearedBadge.box.y >= 16 + 32 + 12);
});

test('rejects invalid overlay gap/box/triangleCount values with RangeError instead of silently clamping', () => {
  const validBox = { x: 10, y: 10, width: 100, height: 30 };
  assert.throws(() => resolveFloatingInputClearOfViewCube(validBox, validBox, -1), RangeError);
  assert.throws(() => resolveFloatingInputClearOfViewCube(validBox, validBox, Number.NaN), RangeError);
  assert.throws(() => resolveFloatingInputClearOfViewCube({ ...validBox, width: -5 }, validBox, 16), RangeError);
  assert.throws(() => resolveFloatingInputClearOfBadge(validBox, validBox, -4), RangeError);
  assert.throws(() => resolveFloatingInputClearOfBadge(validBox, { ...validBox, height: Number.POSITIVE_INFINITY }, 12), RangeError);
  assert.throws(() => getMeshRepairStrings('en').closedAndCleanSummary(-1), RangeError);
  assert.throws(() => getMeshRepairStrings('ko').closedAndCleanSummary(1.5), RangeError);
});

test('verifies mesh-overlay.json EN/KO parity (< 40 KB) and host wiring in MeshRepairPanel & commandBuildFailure', () => {
  const localesRoot = path.resolve(process.cwd(), 'src/i18n/locales');
  const enPath = path.join(localesRoot, 'en', 'mesh-overlay.json');
  const koPath = path.join(localesRoot, 'ko', 'mesh-overlay.json');
  assert.ok(fs.statSync(enPath).size < 40 * 1024, 'mesh-overlay.json EN exceeds 40 KB');
  assert.ok(fs.statSync(koPath).size < 40 * 1024, 'mesh-overlay.json KO exceeds 40 KB');
  const enKeys = Object.keys(JSON.parse(fs.readFileSync(enPath, 'utf8'))).sort();
  const koKeys = Object.keys(JSON.parse(fs.readFileSync(koPath, 'utf8'))).sort();
  assert.deepEqual(enKeys, koKeys, 'mesh-overlay.json EN/KO key parity mismatch');

  const repairPanelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/MeshRepairPanel.tsx'), 'utf8');
  assert.match(repairPanelSrc, /getMeshRepairStrings\(locale\)/);
  assert.doesNotMatch(repairPanelSrc, /locale\s*===\s*'ko'/);

  const cmdFailureSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/state/commandBuildFailure.ts'), 'utf8');
  assert.match(cmdFailureSrc, /formatMeshSubdFramesError/);
  assert.match(cmdFailureSrc, /sanitizeInternalBodyIds/);
});
