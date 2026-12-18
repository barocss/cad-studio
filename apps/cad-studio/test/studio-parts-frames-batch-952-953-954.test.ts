import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatPartsError,
  sanitizePartsInternalIds,
} from '../src/features/parts/partsErrorSanitizer.ts';
import {
  reducePartsDropdownState,
  resolvePartsErrorCardLayout,
  resolvePartsFloatingClearOfViewCube,
} from '../src/features/parts/partsOverlayAndDropdownGuards.ts';
import {
  formatPartsBodyTitle,
  formatSampleDrivesLoadedToast,
  getFrameGuidance,
  getPartsFieldLabels,
  getPartsSplitHeader,
} from '../src/features/parts/partsAndFramesI18n.ts';

test('sanitizes Parts raw error codes, camelCase keys, internal IDs, and sample file paths', () => {
  const invalid = formatPartsError('INVALID_INPUT', 'ko');
  assert.equal(invalid.code, 'INVALID_INPUT');
  assert.match(invalid.message, /유효한 양수 치수/);

  const shaft = formatPartsError(
    "[SHAFT_STEPS] step 1's diameter must be a number of mm above 0",
    'ko',
  );
  assert.equal(shaft.code, 'SHAFT_STEPS');
  assert.match(shaft.message, /샤프트 각 단의 지름/);

  const worm = formatPartsError(
    'gear: axialModule must be a number of mm above 0, at most 100',
    'ko',
  );
  assert.doesNotMatch(worm.message, /axialModule/);
  assert.match(worm.message, /축방향 모듈/);

  assert.equal(sanitizePartsInternalIds('n1: Extrude 8', 'ko'), '돌출 8');
  assert.equal(sanitizePartsInternalIds('n2: Hole Ø8', 'ko'), '구멍 Ø8');
  assert.equal(sanitizePartsInternalIds('Failed on b3', 'ko'), 'Failed on 선택된 바디');

  const fastener = formatPartsError('samples/rows/fastener-sizes.json is an example', 'ko');
  assert.doesNotMatch(fastener.message, /fastener-sizes\.json/);
  assert.match(fastener.message, /볼트·너트 규격 라이브러리/);
});

test('closes open Parts dropdown on ribbon click, clears ViewCube, and keeps error card above bottom toolbar', () => {
  assert.equal(
    reducePartsDropdownState('bearingsAndPins', { type: 'RIBBON_BUTTON_CLICK', target: 'shaft' }),
    null,
  );
  assert.equal(reducePartsDropdownState(null, { type: 'TOGGLE', menu: 'gears' }), 'gears');
  assert.equal(reducePartsDropdownState('gears', { type: 'ESCAPE' }), null);

  const cleared = resolvePartsFloatingClearOfViewCube(
    { x: 1120, y: 24, width: 140, height: 40 },
    { x: 1140, y: 20, width: 100, height: 100 },
    16,
  );
  assert.equal(cleared.adjusted, true);
  assert.ok(cleared.box.x + cleared.box.width + 16 <= 1140);

  const errLayout = resolvePartsErrorCardLayout(720, 64, 180);
  assert.equal(errLayout.autoScrollIntoView, true);
  assert.equal(errLayout.clearOfBottomToolbar, true);
  assert.ok(errLayout.top + 180 <= 720 - 64 - 12);
});

test('localizes Parts split headers, labels, body titles, unified fastener terms, and Frames keep-all guidance', () => {
  assert.equal(getPartsSplitHeader('gears', 'ko'), '기어');
  assert.equal(getPartsSplitHeader('drives', 'ko'), '구동계');
  assert.equal(getPartsSplitHeader('bearingsAndPins', 'ko'), '베어링 · 핀');

  const labels = getPartsFieldLabels('ko');
  assert.equal(labels.axialModule, '축방향 모듈');
  assert.equal(labels.fastenerTerm, '볼트·너트');
  assert.match(labels.loadSampleFasteners, /볼트·너트/);

  assert.equal(formatSampleDrivesLoadedToast('ko'), '샘플 구동계 데이터를 불러왔습니다');
  assert.equal(formatPartsBodyTitle('pulley', { profile: 'spz', diameter: 80 }, 'ko'), '풀리 (SPZ Ø80)');
  assert.equal(formatPartsBodyTitle('shaft', { steps: 3 }, 'ko'), '샤프트 (3단)');
  assert.equal(formatPartsBodyTitle('rack', { module: 2, teeth: 15 }, 'ko'), '랙 기어 (모듈 2 × 15치)');

  const lug = getFrameGuidance('lug', 'ko');
  assert.equal(lug.wordBreak, 'keep-all');
  assert.match(lug.text, /마운팅 러그/);
});
