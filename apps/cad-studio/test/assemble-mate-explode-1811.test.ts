import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { validateMateDraftScalar } from '../src/assembly/useAssembly';
import { t as studioT } from '../src/i18n/studioI18n';
import { createValueStore } from '../src/state/valueStore';
import { ExplodeButton, explodeFactorFromPercent, explodePercentOf } from '../src/ui/ExplodeButton';
import { localizeMateConflictReason, mateDraftGuide, MatePanel, QUICK_MATE_TYPES } from '../src/ui/MatePanel';

test('mateDraftGuide tracks Step 1 -> Step 2 -> Ready live preview -> Error states', () => {
  const s1 = mateDraftGuide({ kind: 'auto', picks: [], error: undefined });
  assert.equal(s1.step, 1);
  assert.equal(s1.step1Done, false);
  assert.match(s1.headline, /Step 1 of 2/);

  const s2 = mateDraftGuide({
    kind: 'concentric',
    picks: [{ ref: { part: 'base', face: 'hole1' } } as any],
    error: undefined,
  });
  assert.equal(s2.step, 2);
  assert.equal(s2.step1Done, true);
  assert.equal(s2.step2Done, false);
  assert.match(s2.headline, /Step 2 of 2/);

  const s3 = mateDraftGuide({
    kind: 'coincident',
    picks: [{ ref: { part: 'base', face: 'top' } } as any, { ref: { part: 'p1', face: 'bottom' } } as any],
    error: undefined,
  });
  assert.equal(s3.step, 3);
  assert.equal(s3.tone, 'ready');
  assert.match(s3.headline, /Live coincident preview active/i);

  const err = mateDraftGuide({ kind: 'coincident', picks: [{ ref: { part: 'base', face: 'top' } } as any], error: 'Incompatible faces' });
  assert.equal(err.tone, 'error');
});

test('ExplodeButton renders preset button plus continuous 0-100% explode slider', () => {
  assert.equal(explodePercentOf(0), 0);
  assert.equal(explodePercentOf(0.5), 50);
  assert.equal(explodePercentOf(1), 100);
  assert.equal(explodeFactorFromPercent(65), 0.65);

  const store = createValueStore(0.5);
  const html = renderToStaticMarkup(createElement(ExplodeButton, { store }));
  assert.match(html, /Explode ×0\.5/);
  assert.match(html, /data-explode-slider/);
  assert.match(html, /50%/);
});

test('MatePanel renders 2-step guide and quick mate types when drafting', () => {
  assert.equal(QUICK_MATE_TYPES.length, 4);
  const html = renderToStaticMarkup(
    createElement(MatePanel, {
      assembly: {
        mates: [],
        problems: [],
        freedom: {},
        selected: null,
        draft: { kind: 'coincident', picks: [], flip: false, distance: 0, angle: 90 },
        tableFor: () => undefined,
        start: () => {},
        cancel: () => {},
        setDraft: () => {},
        pickFace: () => {},
        select: () => {},
        edit: () => null,
        remove: () => {},
        lock: () => null,
      } as any,
      instances: [],
      onRefused: () => {},
    }),
  );
  assert.match(html, /data-mate-step-guide/);
  assert.match(html, /data-mate-quick-types/);
  assert.match(html, /1\. Reference/);
  assert.match(html, /2\. Mating/);
});

test('#1967 validateMateDraftScalar rejects out-of-range angle (999°) and negative distance (-999 mm), localizes errors, and bounds Explode ×1 to <= 100%', () => {
  assert.ok(validateMateDraftScalar('angle', 0, 999, 'en')?.includes('0° to 180°'));
  assert.ok(validateMateDraftScalar('angle', 0, -1, 'ko')?.includes('0°에서 180°'));
  assert.ok(validateMateDraftScalar('angle', 0, Number.NaN, 'en'));
  assert.equal(validateMateDraftScalar('angle', 0, 0, 'en'), null);
  assert.equal(validateMateDraftScalar('angle', 0, 180, 'ko'), null);

  assert.ok(validateMateDraftScalar('distance', -999, 0, 'en')?.includes('0 mm'));
  assert.ok(validateMateDraftScalar('distance', -999, 0, 'ko')?.includes('0 mm 이상'));
  assert.ok(validateMateDraftScalar('distance', Number.POSITIVE_INFINITY, 0, 'ko')?.includes('거리'));
  assert.equal(validateMateDraftScalar('distance', 0, 0, 'en'), null);
  assert.equal(validateMateDraftScalar('distance', 12.5, 0, 'ko'), null);

  const koT = (k: string, vars?: Record<string, string | number>) => studioT('ko', k as any, vars);
  assert.equal(localizeMateConflictReason('Enter an angle from 0° to 180°.', koT), '0°에서 180° 사이의 각도를 입력하세요.');
  assert.equal(localizeMateConflictReason('Enter a distance.', koT), '거리를 입력하세요.');

  const valueErrGuide = mateDraftGuide({ kind: 'angle', picks: [], error: 'Enter an angle from 0° to 180°.' }, koT);
  assert.equal(valueErrGuide.tone, 'error');
  assert.equal(valueErrGuide.headline, '메이트 입력값 범위를 확인하세요');

  const faceErrGuide = mateDraftGuide({ kind: 'coincident', picks: [], error: 'Incompatible faces' }, koT);
  assert.equal(faceErrGuide.tone, 'error');
  assert.notEqual(faceErrGuide.headline, valueErrGuide.headline);

  // Explode ×1 stays capped at 100% matching `<input max={100} />`
  assert.equal(explodePercentOf(2), 100);
  assert.equal(explodeFactorFromPercent(200), 1);
  const html = renderToStaticMarkup(createElement(ExplodeButton, { store: createValueStore(1) }));
  assert.match(html, /max="100"/);
  assert.match(html, />100%</);
});
