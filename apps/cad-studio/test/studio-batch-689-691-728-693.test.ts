import test from 'node:test';
import assert from 'node:assert/strict';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/engine/doc';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import {
  commandNumberRule,
  featureNumberInvalid,
  featureNumberRange,
  historyNumberRule,
} from '../src/app/featureNumberInput';
import {
  localizeExtraValidationHint,
  localizeExtraValidationTitle,
  localizeFailureBadge,
  localizeValidationFieldLabel,
} from '../src/ui/FeatureFailureNotice';
import { equationCurveEdit, localizeEquationCurveError } from '../src/app/sketchControls';

// ── #689: Undo toast labels for Pipe diameter edits and Offset Face edits ──

test('#689 describeHistoryAction labels Pipe sketch diameter edits as Pipe instead of Sketch', () => {
  const sketchBefore = {
    kind: 'sketch',
    plane: 'XY',
    shapes: [{ kind: 'circle', cx: 0, cy: 0, r: 4 }],
  } as unknown as ModelNode;
  const sketchAfter = {
    kind: 'sketch',
    plane: 'XY',
    shapes: [{ kind: 'circle', cx: 0, cy: 0, r: 6 }],
  } as unknown as ModelNode;
  const pipeSweep = {
    kind: 'sweep',
    sketch: 0,
    path: [[0, 0, 0], [0, 0, 40]],
    made: { command: 'pipe', nodes: 2, values: { d: 8 } },
  } as unknown as ModelNode;

  const before = { version: 1, nodes: [sketchBefore, pipeSweep] } as unknown as StudioDoc;
  const after = { version: 1, nodes: [sketchAfter, pipeSweep] } as unknown as StudioDoc;

  assert.equal(describeHistoryAction(before, after, 'ko'), '파이프 편집');
  assert.equal(describeHistoryAction(before, after, 'en'), 'edit Pipe');
});

test('#689 describeHistoryAction labels multi-node Offset Face additions and edits as Offset Face', () => {
  const box = { kind: 'box', w: 20, d: 20, h: 10 } as unknown as ModelNode;
  const sk = { kind: 'sketch', plane: 'XY', shapes: [] } as unknown as ModelNode;
  const ext1 = { kind: 'extrude', sketch: 1, h: 2 } as unknown as ModelNode;
  const ext2 = { kind: 'extrude', sketch: 1, h: 5 } as unknown as ModelNode;
  const union = {
    kind: 'union',
    a: 0,
    b: 2,
    made: { command: 'offset-face', nodes: 3, values: { d: 2 } },
  } as unknown as ModelNode;

  const baseDoc = { version: 1, nodes: [box] } as unknown as StudioDoc;
  const addedDoc = { version: 1, nodes: [box, sk, ext1, union] } as unknown as StudioDoc;
  const editedDoc = { version: 1, nodes: [box, sk, ext2, union] } as unknown as StudioDoc;

  assert.equal(describeHistoryAction(baseDoc, addedDoc, 'ko'), '면 오프셋');
  assert.equal(describeHistoryAction(baseDoc, addedDoc, 'en'), 'Offset Face');
  assert.equal(describeHistoryAction(addedDoc, editedDoc, 'ko'), '면 오프셋 편집');
  assert.equal(describeHistoryAction(addedDoc, editedDoc, 'en'), 'edit Offset Face');
});

// ── #691: Frame member Length rejects 0 and negative values ──

test('#691 historyNumberRule enforces strictly positive Length for frame-member', () => {
  const member = {
    kind: 'frame-member',
    section: { kind: 'rect-tube', width: 40, height: 40, wall: 3, outerRadius: 6 },
    start: [0, 0, 0],
    end: [0, 300, 0],
  } as unknown as ModelNode;

  const lenRule = historyNumberRule([member], 0, 'len');
  assert.equal(lenRule, 'positive');
  assert.equal(featureNumberInvalid(-10, lenRule!), true);
  assert.equal(featureNumberInvalid(0, lenRule!), true);
  assert.equal(featureNumberInvalid(250, lenRule!), false);

  assert.equal(historyNumberRule([member], 0, 's.width'), 'positive');
  assert.equal(historyNumberRule([member], 0, 's.outerRadius'), 'nonnegative-mm');
  assert.equal(commandNumberRule('frame-member', 'w'), 'positive');
  assert.equal(commandNumberRule('frame-member', 'ro'), 'nonnegative-mm');
});

// ── #728: Localized validation range & field labels in Korean UI ──

test('#728 featureNumberRange and FeatureFailureNotice helpers localize validation text in Korean while preserving English', () => {
  assert.equal(featureNumberRange('positive', 'en'), 'Greater than 0 mm');
  assert.equal(featureNumberRange('positive', 'ko'), '0 mm보다 큰 값');
  assert.equal(featureNumberRange('nonzero', 'ko'), '0 mm를 제외한 숫자');

  assert.equal(localizeValidationFieldLabel('Radius', 'ko'), '반지름');
  assert.equal(localizeValidationFieldLabel('Radius', 'en'), 'Radius');
  assert.equal(localizeExtraValidationTitle('Unknown parameter: abc12', 'ko'), '알 수 없는 파라미터: abc12');
  assert.equal(localizeExtraValidationHint('Unknown parameter "abc12"', 'ko'), '알 수 없는 파라미터: abc12');
});

// ── #693: Hole SELECTION badge, hole-misses-body notice, and equation curve Korean errors ──

test('#693 FeatureFailureNotice and equationCurveEdit localize SELECTION, hole-misses-body, and equation errors in Korean', () => {
  assert.equal(localizeFailureBadge('SELECTION', 'ko'), '선택');
  assert.equal(localizeFailureBadge('SELECTION', 'en'), 'Selection');
  assert.equal(localizeExtraValidationTitle('The hole misses the body', 'ko'), '구멍이 바디를 벗어났습니다');
  assert.equal(
    localizeExtraValidationHint('Move the hole onto the face.', 'ko'),
    '구멍 위치를 바디 면 안쪽으로 옮겨 주세요.',
  );

  const malformed = {
    kind: 'equation-curve',
    mode: 'parametric',
    xExpr: '',
    yExpr: 't',
    tMin: 0,
    tMax: 1,
  } as unknown as Parameters<typeof equationCurveEdit>[0];

  const koRes = equationCurveEdit(malformed, {}, 'ko');
  assert.ok('error' in koRes);
  assert.equal(koRes.error, '수식 곡선에 유한한 범위와 비어 있지 않은 수식을 입력하세요.');

  const enRes = equationCurveEdit(malformed, {}, 'en');
  assert.ok('error' in enRes);
  assert.equal(enRes.error, 'Enter finite bounds and non-empty formulas for the equation curve.');

  assert.equal(localizeEquationCurveError('Unknown identifier: foo', 'ko'), '알 수 없는 식별자: foo');
});
