import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyDoc } from '@barocss/cad-model/doc';
import type { Ctx } from '@barocss/cad-model/app';
import { xyPlane, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import {
  build3DLineFromTwoVertices,
  build3DPipeFromTwoVertices,
  buildThreePointPlaneFromVertices,
} from '../src/app/selectionFirstVertexActions';
import {
  buildAtomicQuickDrawSolidDoc,
  launchModelessQuickDraw,
} from '../src/sketch/modelessQuickDraw';
import { sketchProfileSummary } from '../src/ui/sketchSettledStatus';

function withMockLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

test('#339 [1]: selectionFirstVertexActions localizes line, pipe & 3-point plane error reasons in KO and EN', () => {
  const doc = emptyDoc();
  withMockLocale('ko', () => {
    const lineErr = build3DLineFromTwoVertices(doc, [0, 0, 0], [0, 0, 0]);
    assert.equal(lineErr.ok, false);
    if (!lineErr.ok) {
      assert.equal(lineErr.reason, '3D 선을 생성하려면 서로 다른 3D 정점 2개를 선택하세요.');
    }

    const pipeErr = build3DPipeFromTwoVertices(doc, [5, 5, 5], [5, 5, 5]);
    assert.equal(pipeErr.ok, false);
    if (!pipeErr.ok) {
      assert.equal(pipeErr.reason, '3D 파이프를 생성하려면 서로 다른 3D 정점 2개를 선택하세요.');
    }

    const planeErr = buildThreePointPlaneFromVertices(doc, [0, 0, 0], [10, 0, 0], [20, 0, 0]);
    assert.equal(planeErr.ok, false);
    if (!planeErr.ok) {
      assert.equal(planeErr.reason, '3점 평면을 정의하려면 일직선상에 있지 않은 정점 3개를 선택하세요.');
    }
  });

  withMockLocale('en', () => {
    const planeErr = buildThreePointPlaneFromVertices(doc, [0, 0, 0], [10, 0, 0], [20, 0, 0]);
    assert.equal(planeErr.ok, false);
    if (!planeErr.ok) {
      assert.equal(planeErr.reason, 'Pick 3 non-collinear vertices to define a 3-point plane.');
    }
  });
});

test('#339 [2]: modelessQuickDraw & useStudioSessionController localize Quick Draw refusal titles and bodies in KO', () => {
  const doc = emptyDoc();
  const emptyCtx: Ctx = { doc, bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const openSketch: SketchState = {
    plane: xyPlane(),
    anchor: { kind: 'plane', plane: 'xy', offset: 0 },
    tool: 'polygon',
    shape: { kind: 'polygon', closed: false, points: [[0, 0], [20, 0]] },
    done: [],
    picked: [],
    editDim: null,
    base: null,
  };
  const rectSketch: SketchState = {
    ...openSketch,
    tool: 'rectangle',
    shape: { kind: 'rectangle', a: [0, 0], b: [20, 20] },
  };

  withMockLocale('ko', () => {
    const launchErr = launchModelessQuickDraw(doc, emptyCtx, 'rectangle');
    assert.equal(launchErr.ok, false);
    if (!launchErr.ok) {
      assert.equal(launchErr.reason, '빠른 드로잉을 시작하려면 단일 평면 3D 면을 선택하세요.');
    }

    const noProfileErr = buildAtomicQuickDrawSolidDoc(doc, [], openSketch, { kind: 'extrude', op: 'new', height: 10 });
    assert.equal(noProfileErr.ok, false);
    if (!noProfileErr.ok) {
      assert.equal(noProfileErr.error, '먼저 닫힌 도형이나 닫힌 폴리라인/호 루프를 그리세요.');
    }

    const badDistErr = buildAtomicQuickDrawSolidDoc(doc, [], rectSketch, { kind: 'extrude', op: 'new', height: 0 });
    assert.equal(badDistErr.ok, false);
    if (!badDistErr.ok) {
      assert.equal(badDistErr.error, '양수 거리(>= 0.1 mm)를 입력하세요.');
    }
  });

  const controllerSrc = readFileSync(
    resolve(import.meta.dirname, '../src/app/controllers/useStudioSessionController.ts'),
    'utf8',
  );
  assert.ok(controllerSrc.includes("studioT(loadStudioLocale(), 'quickDraw.unavailableTitle')"));
  assert.ok(controllerSrc.includes("studioT(loadStudioLocale(), 'quickDraw.solidFailedTitle')"));
  assert.equal(studioT('ko', 'quickDraw.unavailableTitle'), '빠른 드로잉 사용 불가');
  assert.equal(studioT('ko', 'quickDraw.solidFailedTitle'), '3D 솔리드를 생성할 수 없습니다');
});

test('#339 [3]: sketchProfileSummary localizes profile readiness, open guide & constraint labels in KO and EN', () => {
  const closedRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
  const openLine: SketchShape = { kind: 'polygon', closed: false, points: [[30, 0], [50, 0]] };
  // 4 open segments enclosing a square + 1 dangling open spur -> auto-detected region with open guides
  const enclosedSegments: SketchShape[] = [
    { kind: 'polygon', closed: false, points: [[0, 0], [20, 0]] },
    { kind: 'polygon', closed: false, points: [[20, 0], [20, 20]] },
    { kind: 'polygon', closed: false, points: [[20, 20], [0, 20]] },
    { kind: 'polygon', closed: false, points: [[0, 20], [0, 0]] },
  ];

  const emptyKo = sketchProfileSummary({ shape: null, done: [] }, null, {}, 'ko');
  assert.equal(emptyKo.profileLabel, '프로파일을 그리세요');

  const closedKo = sketchProfileSummary({ shape: closedRect, done: [] }, null, {}, 'ko');
  assert.equal(closedKo.profileLabel, '닫힌 프로파일 준비됨 (1)');
  assert.equal(closedKo.constraintLabel, '완전 구속');

  const openOnlyKo = sketchProfileSummary({ shape: openLine, done: [] }, null, {}, 'ko');
  assert.equal(openOnlyKo.profileLabel, '열린 윤곽선 (열린 끝점 2)');

  const closedWithGuideKo = sketchProfileSummary({ shape: closedRect, done: [openLine] }, null, {}, 'ko');
  assert.equal(closedWithGuideKo.profileLabel, '닫힌 프로파일 준비됨 (1) · 열린 가이드 2개');
  assert.equal(closedWithGuideKo.constraintLabel, '활성 도형 구속됨');

  const regionWithGuideKo = sketchProfileSummary(
    { shape: closedRect, done: [openLine], selectedRegionIds: ['r1'] },
    null,
    {},
    'ko',
  );
  assert.equal(regionWithGuideKo.profileLabel, '영역 준비됨 (1) · 열린 가이드 2개');

  const enclosedKo = sketchProfileSummary({ shape: openLine, done: enclosedSegments }, null, {}, 'ko');
  assert.equal(enclosedKo.readyToExtrude, true);
  assert.ok(enclosedKo.profileLabel.startsWith('닫힌 영역 준비됨 · 열린 가이드 '), `got: ${enclosedKo.profileLabel}`);

  // Verify English defaults remain unchanged
  const closedWithGuideEn = sketchProfileSummary({ shape: closedRect, done: [openLine] }, null, {}, 'en');
  assert.equal(closedWithGuideEn.profileLabel, 'Closed profile ready (1) · 2 open guides');
  assert.equal(closedWithGuideEn.constraintLabel, 'Active shape constrained');
});

test('#339 [4]: CanvasVectorNetworkOverlay outline/delete/heal toasts use i18n keys + 100% EN/KO key parity', () => {
  const overlaySrc = readFileSync(
    resolve(import.meta.dirname, '../src/ui/CanvasVectorNetworkOverlay.tsx'),
    'utf8',
  );
  assert.ok(overlaySrc.includes("t('sketch.outline.selectOpenPath')"));
  assert.ok(overlaySrc.includes("t('sketch.outline.doneDesc', { count: converted, area: lastArea })"));
  assert.ok(overlaySrc.includes("t('sketch.deleteShapes.doneOne')"));
  assert.ok(overlaySrc.includes("t('sketch.deleteShapes.doneMany', { count: validSelectedIndices.length })"));
  assert.ok(!overlaySrc.includes('closed wall ·'));
  assert.ok(!overlaySrc.includes('Deleted ${validSelectedIndices.length}'));

  assert.equal(studioT('ko', 'sketch.outline.doneDesc', { count: 2, area: 145 }), '닫힌 벽 2개 · 145 mm²');
  assert.equal(studioT('ko', 'sketch.deleteShapes.doneOne'), '도형 1개를 삭제했습니다');
  assert.equal(studioT('ko', 'sketch.deleteShapes.doneMany', { count: 3 }), '도형 3개를 삭제했습니다');
  assert.equal(studioT('en', 'sketch.outline.doneDesc', { count: 2, area: 145 }), '2 closed wall · 145 mm²');
  assert.equal(studioT('en', 'sketch.deleteShapes.doneOne'), 'Deleted 1 shape');
  assert.equal(studioT('en', 'sketch.deleteShapes.doneMany', { count: 3 }), 'Deleted 3 shapes');

  assert.deepEqual(Object.keys(enLocale).sort(), Object.keys(koLocale).sort(), 'en.json and ko.json must have 100% key parity');
});
