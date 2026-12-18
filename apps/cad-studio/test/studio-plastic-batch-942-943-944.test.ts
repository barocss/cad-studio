import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeRibMaxAllowedMm,
  validateRibInput,
} from '../src/features/plastic/ribInputValidation.ts';
import {
  evaluateTextReliefFaceEligibility,
  formatTextReliefTargetDisplay,
  getTextReliefLabels,
  resolveRecoveryBadgeAndDepthInputLayout,
  translateTextReliefKernelRefusal,
} from '../src/features/plastic/textReliefDiagnosticsAndI18n.ts';
import {
  formatPlasticUndoToast,
  getPlasticFloatingLabel,
  getPlasticSplitHeader,
  resolveBoreOverlayClearOfViewCube,
  resolveBossAutoStartState,
  sanitizePlasticTargetLabel,
} from '../src/features/plastic/plasticWorkspacePolish.ts';

test('rib validation blocks 0, negative, and oversized 10000 mm values with EN/KO copy', () => {
  const bracket = { sizeX: 64, sizeY: 32, sizeZ: 8 };
  assert.equal(computeRibMaxAllowedMm(bracket), 256);

  const zeroKo = validateRibInput(
    { length: 0, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'ko',
    { hostBounds: bracket },
  );
  assert.equal(zeroKo.valid, false);
  assert.equal(zeroKo.allowPreview, false);
  assert.equal(zeroKo.allowApply, false);
  assert.match(zeroKo.summary ?? '', /0 mm보다 커야 합니다/);

  const negEn = validateRibInput(
    { length: -5, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'en',
    { hostBounds: bracket },
  );
  assert.equal(negEn.valid, false);
  assert.equal(negEn.allowPreview, false);
  assert.match(negEn.summary ?? '', /greater than 0 mm/);

  const oversizeKo = validateRibInput(
    { length: 10000, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'ko',
    { hostBounds: bracket },
  );
  assert.equal(oversizeKo.valid, false);
  assert.equal(oversizeKo.allowPreview, false);
  assert.equal(oversizeKo.issues[0]?.code, 'OVERSIZE_LENGTH');
  assert.match(oversizeKo.summary ?? '', /256 mm/);

  const valid = validateRibInput(
    { length: 20, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'ko',
    { hostBounds: bracket },
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.allowPreview, true);
  assert.equal(valid.allowApply, true);
  assert.equal(valid.summary, null);
});

test('text relief translates raw slab refusal, checks holes, localizes labels, and avoids badge overlap', () => {
  const holeCheck = evaluateTextReliefFaceEligibility(
    { hasInnerLoopsOrHoles: true, isPlanarUprightSlab: true, hasCurvedOuterEdge: false },
    'ko',
  );
  assert.equal(holeCheck.supported, false);
  assert.equal(holeCheck.code, 'UNSUPPORTED_FACE_WITH_HOLES');
  assert.match(holeCheck.message ?? '', /구멍이 없는 평면 슬래브/);

  const refusal = translateTextReliefKernelRefusal(
    'profile relief requires one line-only upright slab',
    'ko',
  );
  assert.equal(refusal.code, 'REQUIRES_PLAIN_UPRIGHT_SLAB');
  assert.equal(refusal.requiresKernelDetails, false);
  assert.match(refusal.message, /직선 외곽/);

  const labelsKo = getTextReliefLabels('ko');
  assert.equal(labelsKo.fontFile, '글꼴 파일');
  assert.equal(labelsKo.chooseFile, '파일 선택');
  assert.equal(labelsKo.emboss, '양각');

  assert.equal(formatTextReliefTargetDisplay('Extrude 1 · Top face', 'ko'), '돌출 1 · 윗면');

  const layout = resolveRecoveryBadgeAndDepthInputLayout(
    { x: 100, y: 20, width: 160, height: 32 },
    { x: 120, y: 40, width: 110, height: 36 },
    12,
  );
  assert.equal(layout.shifted, true);
  assert.ok(layout.depthInput.y >= layout.badge.y + layout.badge.height + 12);
});

test('plastic workspace polish localizes 7 split headers, clears ViewCube, aligns boss auto-start, and strips IDs', () => {
  assert.equal(getPlasticSplitHeader('ribs', 'ko'), '리브 · 웹 · 레스트');
  assert.equal(getPlasticSplitHeader('bosses', 'ko'), '보스 · 립/그루브');
  assert.equal(getPlasticSplitHeader('snapFits', 'ko'), '스냅핏');
  assert.equal(getPlasticSplitHeader('vents', 'ko'), '통풍구 · 리빙 힌지');
  assert.equal(getPlasticSplitHeader('cutouts', 'ko'), '컷아웃 · 키홀 · 너트 트랩');
  assert.equal(getPlasticSplitHeader('connectors', 'ko'), '커넥터 · O-링 글랜드');
  assert.equal(getPlasticSplitHeader('textRelief', 'ko'), '텍스트 · 프로파일 양각/음각');

  assert.equal(getPlasticFloatingLabel('boreDiameter', 'ko'), '보어 지름(Ø)');
  assert.equal(formatPlasticUndoToast('boss', 'ko'), '보스 실행을 취소했습니다');
  assert.equal(sanitizePlasticTargetLabel('돌출 8 (b3)', 'ko'), '돌출 8');
  assert.equal(sanitizePlasticTargetLabel('Extrude 1 · Top face', 'ko'), '돌출 1 · 윗면');

  const waiting = resolveBossAutoStartState(null, 'ko');
  assert.equal(waiting.phase, 'awaitingFace');
  assert.equal(waiting.inputOpen, false);

  const started = resolveBossAutoStartState('face-top-1', 'ko');
  assert.equal(started.phase, 'autoStarted');
  assert.equal(started.inputOpen, true);

  const cleared = resolveBoreOverlayClearOfViewCube(
    { x: 1100, y: 30, width: 120, height: 40 },
    { x: 1140, y: 20, width: 100, height: 100 },
    16,
  );
  assert.equal(cleared.adjusted, true);
  assert.ok(cleared.rect.x + cleared.rect.width + 16 <= 1140);
});
