import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, starterDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import { xyPlane } from '@barocss/cad-model/sketch';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import {
  formatSmartDirectDragLabel,
  resolveSmartDirectHandles,
  type SmartDirectHandleSpec,
} from '../src/viewport/smartDirectManipulator';
import { SmartDirectBanner } from '../src/app/controllers/StudioStageOverlays';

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

test('#336 [1]: resolveSmartDirectHandles localizes planar, cylindrical, fillet & edge labels/hints in KO', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const body = ev.bodies[0];
  const topPlanarIdx = body.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  const boreIdx = body.mesh.faces.findIndex(f => f.exact?.kind === 'cylinder');
  assert.ok(topPlanarIdx >= 0 && boreIdx >= 0, 'starterDoc must have top planar face and cylindrical bore');

  withMockLocale('ko', () => {
    const planarExtrude = resolveSmartDirectHandles(
      { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topPlanarIdx }], edges: [], bodies: [] } } as Ctx,
      'fillet',
      'extrude',
    );
    assert.ok(planarExtrude.length > 0);
    assert.equal(planarExtrude[0].label, '면 돌출 / 잘라내기');
    assert.ok(planarExtrude[0].hint.includes('바깥쪽 드래그: 합치기'), `got: ${planarExtrude[0].hint}`);
    assert.ok(!planarExtrude[0].hint.includes('Drag outward'));

    const planarOffset = resolveSmartDirectHandles(
      { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topPlanarIdx }], edges: [], bodies: [] } } as Ctx,
      'fillet',
      'offset',
    );
    assert.ok(planarOffset.length > 0);
    assert.ok(planarOffset[0].hint.includes('(+0 히스토리)'), `got: ${planarOffset[0].hint}`);
    assert.ok(!planarOffset[0].hint.includes('(+0 history)'));

    const cylHandles = resolveSmartDirectHandles(
      { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: boreIdx }], edges: [], bodies: [] } } as Ctx,
      'fillet',
      'extrude',
    );
    assert.ok(cylHandles.length > 0);
    assert.equal(cylHandles[0].label, '구멍 반지름 조절');
    assert.ok(cylHandles[0].hint.includes('바깥쪽 드래그로 구멍 확장'));
    assert.ok(!cylHandles[0].hint.includes('Drag outward'));
  });

  // Also verify edge smart handles in KO on a simple box
  let boxDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [30, 30],
  });
  boxDoc = withNode(boxDoc, { kind: 'extrude', sketch: 0, height: 20 });
  const boxEv = evaluateDoc(boxDoc, 1);
  assert.equal(boxEv.ok, true);
  if (!boxEv.ok) return;

  withMockLocale('ko', () => {
    const edgeHandles = resolveSmartDirectHandles(
      { doc: boxDoc, bodies: boxEv.bodies, selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] } } as Ctx,
      'fillet',
      'extrude',
    );
    assert.ok(edgeHandles.length > 0);
    assert.equal(edgeHandles[0].label, '모서리 필렛');
    assert.ok(edgeHandles[0].hint.includes('필렛'));
    assert.ok(!edgeHandles[0].hint.includes('Drag inward'));
  });
});

test('#336 [2]: formatSmartDirectDragLabel localizes Join/Cut drag readouts in EN and KO', () => {
  const extrudeSpec: Pick<SmartDirectHandleSpec, 'kind' | 'commandId'> = {
    kind: 'face-extrude',
    commandId: 'extrude',
  };
  assert.equal(formatSmartDirectDragLabel(extrudeSpec, 5, 'en'), 'Join +5 mm');
  assert.equal(formatSmartDirectDragLabel(extrudeSpec, -3.5, 'en'), 'Cut 3.5 mm');
  assert.equal(formatSmartDirectDragLabel(extrudeSpec, 0, 'en'), '0 mm');

  assert.equal(formatSmartDirectDragLabel(extrudeSpec, 5, 'ko'), '합치기 +5 mm');
  assert.equal(formatSmartDirectDragLabel(extrudeSpec, -3.5, 'ko'), '잘라내기 3.5 mm');
  assert.equal(formatSmartDirectDragLabel(extrudeSpec, 0, 'ko'), '0 mm');
});

test('#336 [3]: SmartDirectBanner renders 100% localized KO pills for Smart Face, Resize Ø, Smart Edge & +0 Fillet', () => {
  const noop = () => {};
  const baseSpec: SmartDirectHandleSpec = {
    id: 'smart:face-extrude',
    kind: 'face-extrude',
    commandId: 'extrude',
    shiftCommandId: 'offset-face',
    valueKey: 'h',
    at: [0, 0, 0],
    dir: [0, 0, 1],
    label: '면 돌출 / 잘라내기',
    initialValue: 0,
    step: 0.5,
    unit: 'mm',
    accent: 'direct',
    targetSelection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
    hint: '바깥쪽 드래그: 합치기 · 안쪽: 잘라내기',
  };

  const faceHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SmartDirectBanner, {
        specs: [baseSpec],
        smartEdgeMode: 'fillet',
        setSmartEdgeMode: noop,
        smartFaceMode: 'extrude',
        setSmartFaceMode: noop,
      }),
    ),
  ));
  assert.ok(faceHtml.includes('스마트 면'));
  assert.ok(faceHtml.includes('>돌출<'));
  assert.ok(faceHtml.includes('>오프셋<'));
  assert.ok(faceHtml.includes('바깥쪽 드래그: 합치기 · 안쪽: 잘라내기'));
  assert.ok(!faceHtml.includes('Smart Face'));
  assert.ok(!faceHtml.includes('Drag outward'));

  const cylHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SmartDirectBanner, {
        specs: [{ ...baseSpec, id: 'smart:cylinder-resize', kind: 'cylinder-resize', hint: '바깥쪽 드래그로 반지름 확장 · 안쪽 드래그로 축소' }],
        smartEdgeMode: 'fillet',
        setSmartEdgeMode: noop,
        smartFaceMode: 'extrude',
        setSmartFaceMode: noop,
      }),
    ),
  ));
  assert.ok(cylHtml.includes('지름(Ø) 조절'));
  assert.ok(!cylHtml.includes('Resize Ø'));

  const edgeHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SmartDirectBanner, {
        specs: [
          { ...baseSpec, id: 'smart:edge-fillet', kind: 'edge-fillet', commandId: 'fillet' },
          { ...baseSpec, id: 'smart:edge-slide-face', kind: 'edge-slide-face', commandId: 'offset-face' },
        ],
        smartEdgeMode: 'fillet',
        setSmartEdgeMode: noop,
        smartFaceMode: 'extrude',
        setSmartFaceMode: noop,
      }),
    ),
  ));
  assert.ok(edgeHtml.includes('스마트 모서리'));
  assert.ok(edgeHtml.includes('>필렛<'));
  assert.ok(edgeHtml.includes('>모따기<'));
  assert.ok(edgeHtml.includes('초록 화살표 드래그 · 보라: 면 슬라이드'));
  assert.ok(!edgeHtml.includes('Smart Edge'));
});

test('#336 [4]: StudioTopBar Inspector & AI Copilot tooltips localize in KO + 100% EN/KO key parity', () => {
  const topBarSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/StudioTopBar.tsx'), 'utf8');
  assert.ok(topBarSrc.includes("data-tip={t('dock.inspectorTip')}"));
  assert.ok(topBarSrc.includes("data-tip-desc={t('dock.inspectorTipDesc')}"));
  assert.ok(topBarSrc.includes("data-tip={t('topbar.aiCopilotTip')}"));
  assert.ok(topBarSrc.includes("data-tip-desc={t('topbar.aiCopilotTipDesc')}"));
  assert.ok(!topBarSrc.includes('data-tip="Inspector"'));
  assert.ok(!topBarSrc.includes('data-tip="AI Copilot"'));

  assert.equal(studioT('ko', 'dock.inspectorTip'), '인스펙터');
  assert.equal(studioT('ko', 'dock.inspectorTipDesc'), '우측 인스펙터 및 속성 도크 표시 또는 숨기기');
  assert.equal(studioT('ko', 'topbar.aiCopilotTip'), 'AI 코파일럿');
  assert.equal(studioT('ko', 'topbar.aiCopilotTipDesc'), '분할 AI 코파일럿 창 열기 또는 닫기');

  assert.deepEqual(Object.keys(enLocale).sort(), Object.keys(koLocale).sort(), 'en.json and ko.json must have 100% key parity');
});
