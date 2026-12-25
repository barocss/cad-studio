import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { FeatureFailureNotice } from '../src/ui/FeatureFailureNotice';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { saveStudioLocale } from '../src/i18n/studioI18n';
import type { FeatureFailure } from '../src/app/failedFeature';

function withLocaleStorage<T>(locale: 'en' | 'ko', run: () => T): T {
  const store = new Map<string, string>();
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const prevWindow = (globalThis as { window?: unknown }).window;
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  };
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  (globalThis as { window?: unknown }).window = { localStorage: storage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  try {
    saveStudioLocale(locale);
    return run();
  } finally {
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
}

function renderNotice(error: FeatureFailure, locale: 'en' | 'ko') {
  return withLocaleStorage(locale, () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FeatureFailureNotice, { error }),
      ),
    ),
  );
}

test('#733: SHELL_REGIONS_SHARP raw error renders localized Korean guidance without leaking raw code in title/hint/badge', () => {
  const error: FeatureFailure = {
    code: 'SHELL_REGIONS_SHARP',
    title: 'Shell cannot cross this sharp edge',
    hint: 'SHELL_REGIONS_SHARP: remove sharp regions before applying Shell.',
    detail: '[SHELL_REGIONS_SHARP] shell: faces n2.fillet0 and n3.chamfer0 of two smooth regions meet at a sharp edge (at 10, 0, 20): shelling there is not supported yet',
  };

  const koHtml = renderNotice(error, 'ko');
  assert.match(koHtml, /날카로운 경계 모서리가 있어 쉘을 적용할 수 없습니다/);
  assert.match(koHtml, /필렛·모따기를 적용하기 전에 먼저 쉘을 실행하거나/);
  assert.match(koHtml, /경계 모서리 제한/);
  // Raw code must not appear outside data-diagnostic-code and <details><code>
  const withoutDetails = koHtml.replace(/<details>[\s\S]*?<\/details>/, '').replace(/data-diagnostic-code="[^"]*"/, '');
  assert.ok(!withoutDetails.includes('SHELL_REGIONS_SHARP'), `Raw code leaked in KO notice: ${withoutDetails}`);
  assert.ok(!withoutDetails.includes('remove sharp regions'), `Raw English hint leaked in KO notice: ${withoutDetails}`);

  const enHtml = renderNotice(error, 'en');
  assert.match(enHtml, /Shell cannot cross a sharp transition edge/);
  assert.match(enHtml, /Apply Shell before Fillet or Chamfer/);
  assert.match(enHtml, /Sharp edge limit/);
});

test('#733: openingShellFailure limit message is localized in Korean while preserving exact English hint', () => {
  const error: FeatureFailure = {
    code: 'SHELL_REGIONS_SHARP',
    title: 'This opening reaches a Shell limit',
    hint: 'Cancel Shell, then select another face to open or select the body to try a closed Shell.',
    detail: '[SHELL_REGIONS_SHARP] shell: faces n1.top.ext.side0 and n2.fillet0 of two smooth regions meet at a sharp edge (at 10, 0, 20): shelling there is not supported yet',
  };

  const koHtml = renderNotice(error, 'ko');
  assert.match(koHtml, /선택한 개구면이 쉘 생성 한계에 도달했습니다/);
  assert.match(koHtml, /쉘을 취소한 뒤 다른 면을 개구면으로 선택하거나/);

  const enHtml = renderNotice(error, 'en');
  assert.match(enHtml, /This opening reaches a Shell limit/);
  assert.match(enHtml, /Cancel Shell, then select another face to open or select the body to try a closed Shell\./);
});

test('#733: SHELL_NOT_CLOSED renders localized Korean guidance and badge', () => {
  const error: FeatureFailure = {
    code: 'SHELL_NOT_CLOSED',
    title: 'The kernel could not build this',
    hint: 'Undo the last change, or adjust the values and try again.',
    detail: '[SHELL_NOT_CLOSED] shell offset faces did not form a closed shell',
  };

  const koHtml = renderNotice(error, 'ko');
  assert.match(koHtml, /쉘 내부 오프셋 면을 닫을 수 없습니다/);
  assert.match(koHtml, /벽 두께를 줄이거나 필렛·모따기 전에 쉘을 먼저 적용/);
  assert.match(koHtml, /오프셋 제한/);
});

test('#1623: SHELL_REGIONS_SHARP on a multi-section Ruled Loft without Fillet/Chamfer shows Smooth Loft guidance instead of Fillet/Chamfer advice', () => {
  const error: FeatureFailure = {
    code: 'SHELL_REGIONS_SHARP',
    title: 'Shell cannot cross this sharp edge',
    hint: 'SHELL_REGIONS_SHARP: remove sharp regions before applying Shell.',
    detail: '[SHELL_REGIONS_SHARP] shell: faces n8.side0 and n8.side1 of two smooth regions meet at a sharp edge (at 0, 0, 20): shelling there is not supported yet',
  };
  const ruledLoftDoc = {
    format: 1,
    schema: 1,
    nextId: 10,
    units: 'mm',
    parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [-20, -20], max: [20, 20] },
      { id: 'n1', kind: 'sketch', profile: 'circle', center: [0, 0], radius: 12 },
      { id: 'n2', kind: 'sketch', profile: 'rectangle', min: [-8, -8], max: [8, 8] },
      { id: 'n3', kind: 'loft', sections: [{ sketch: 0, z: 0 }, { sketch: 1, z: 20 }, { sketch: 2, z: 45 }], from: [0, 1, 2] },
    ],
  } as const;

  const koHtml = withLocaleStorage('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FeatureFailureNotice, { error, doc: ruledLoftDoc as never }),
      ),
    ),
  );
  assert.match(koHtml, /다단 직선\(Ruled\) 로프트/);
  assert.match(koHtml, /부드럽게\(Smooth\)/);
  assert.doesNotMatch(koHtml, /필렛·모따기를 적용하기 전에 먼저 쉘/);
});
