import test from 'node:test';
import assert from 'node:assert/strict';
import { paletteCommandAvailable, runPaletteSelection } from '../src/ui/paletteExecution';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { preferredPickFilterForPrereq } from '../src/app/studioCommandLaunch';
import { splitTrailingFeatureDimension } from '../src/ui/BodyBrowserRows';
import { localizeExtraValidationHint, localizeFailureBadge } from '../src/ui/FeatureFailureNotice';
import { saveStudioLocale, t as studioT } from '../src/i18n/studioI18n';
import { sketchStatus } from '../src/ui/sketchSettledStatus';
import { evaluateNumericExpressionDetailed } from '../src/app/mathExpression';

test('#685: unavailable 3D commands in Palette do not exit active Sketch', () => {
  assert.equal(paletteCommandAvailable(false, true), false);
  assert.equal(paletteCommandAvailable(true, true), true);
  assert.equal(paletteCommandAvailable(false, false), true);
  assert.equal(paletteCommandAvailable(true, false), true);

  let ran = 0;
  let focused = 0;
  runPaletteSelection(false, paletteCommandAvailable(false, true), () => { ran += 1; }, () => { focused += 1; });
  assert.equal(ran, 0);
  assert.equal(focused, 1);

  runPaletteSelection(false, paletteCommandAvailable(true, true), () => { ran += 1; }, () => { focused += 1; });
  assert.equal(ran, 1);
  assert.equal(focused, 1);
});

test('#702: Surface Patch prerequisite switches viewport pick filter to edge in EN and KO', () => {
  const enReason = 'Select a closed loop of 2 or more boundary edges to patch.';
  const enPrereq = classifyCommandPrereq(enReason, 'en');
  assert.equal(enPrereq.kind, 'loop');
  assert.equal(preferredPickFilterForPrereq(enPrereq, enReason), 'edge');

  const koReason = studioT('ko', 'prereq.surfacePatchClosedLoop');
  const koPrereq = classifyCommandPrereq(koReason, 'ko');
  assert.equal(koPrereq.kind, 'loop');
  assert.equal(preferredPickFilterForPrereq(koPrereq, koReason), 'edge');

  const facePrereq = classifyCommandPrereq('Select a planar face to draft.', 'ko');
  assert.equal(preferredPickFilterForPrereq(facePrereq, 'Select a planar face to draft.'), 'face');
});

test('#703: splitTrailingFeatureDimension preserves trailing feature dimensions under truncation', () => {
  assert.deepEqual(splitTrailingFeatureDimension('Mounting boss Ø10×18'), {
    prefix: 'Mounting boss',
    dimension: 'Ø10×18',
  });
  assert.deepEqual(splitTrailingFeatureDimension('마운팅 보스 Ø10×18'), {
    prefix: '마운팅 보스',
    dimension: 'Ø10×18',
  });
  assert.deepEqual(splitTrailingFeatureDimension('Hole Ø10'), {
    prefix: 'Hole',
    dimension: 'Ø10',
  });
  assert.deepEqual(splitTrailingFeatureDimension('Fillet R3'), {
    prefix: 'Fillet',
    dimension: 'R3',
  });
  assert.deepEqual(splitTrailingFeatureDimension('Extrude 15 mm'), {
    prefix: 'Extrude',
    dimension: '15 mm',
  });
  assert.deepEqual(splitTrailingFeatureDimension('Box'), {
    prefix: 'Box',
    dimension: null,
  });
});

test('#693: Hole out-of-body hint, GEOMETRY badge, Equation curve status, and math errors localize in KO', () => {
  assert.equal(localizeFailureBadge('SELECTION', 'ko'), '선택');
  assert.equal(localizeFailureBadge('GEOMETRY', 'ko'), '형상');
  assert.equal(localizeFailureBadge('GEOMETRY', 'en'), 'Geometry');

  const rawHint = 'Hole 1 of 1 at X 100, Y 26 mm (along Z) misses the body. Adjust Centre or pattern spacing.';
  const koHint = localizeExtraValidationHint(rawHint, 'ko');
  assert.ok(koHint);
  assert.match(koHint, /구멍/);
  assert.match(koHint, /Z축 방향/);
  assert.doesNotMatch(koHint, /misses the body/i);

  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return mem.size; },
    clear() { mem.clear(); },
    getItem(k: string) { return mem.get(k) ?? null; },
    key(i: number) { return [...mem.keys()][i] ?? null; },
    removeItem(k: string) { mem.delete(k); },
    setItem(k: string, v: string) { mem.set(k, v); },
  };
  try {
    saveStudioLocale('ko');
    const eqIncomplete = sketchStatus({
      kind: 'equation-curve',
      mode: 'explicit',
      xExpr: '',
      yExpr: '',
      tMin: 0,
      tMax: 0,
      samples: 16,
    } as Parameters<typeof sketchStatus>[0], null);
    assert.match(eqIncomplete.text, /방정식 곡선/);
    assert.doesNotMatch(eqIncomplete.text, /Equation curve/);

    const emptyExpr = evaluateNumericExpressionDetailed('');
    assert.equal(emptyExpr.ok, false);
    if (!emptyExpr.ok) {
      assert.equal(emptyExpr.error, '숫자 또는 수식을 입력하세요.');
    }

    saveStudioLocale('en');
    const enEmpty = evaluateNumericExpressionDetailed('');
    assert.equal(enEmpty.ok, false);
    if (!enEmpty.ok) {
      assert.equal(enEmpty.error, 'Enter a number or formula.');
    }
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  }
});
