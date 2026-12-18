import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { defaultRender } from '@barocss/cad-model/engine/render';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, STUDIO_LOCALE_STORAGE_KEY, type StudioLocale } from '../src/i18n/studioI18n';
import { ManufactureCamAdvancedPanel } from '../src/ui/ManufactureCamAdvancedPanel';
import { RenderPanel } from '../src/ui/RenderPanel';
import {
  resolveSimulateTwinVisibility,
  SimulateWorkspacePanel,
} from '../src/ui/SimulateWorkspacePanel';
import { DrawingInspectorPanel } from '../src/ui/drawing/DrawingInspectorPanel';
import type { DrawingInspectorTabId } from '../src/ui/drawing/inspectorTabState';

const studioRoot = resolve(import.meta.dirname, '..');

function renderWithLocale(locale: StudioLocale, element: ReactElement): string {
  const globalObj = globalThis as { window?: unknown };
  const prevWindow = globalObj.window;
  globalObj.window = {
    localStorage: {
      getItem: (key: string) => (key === STUDIO_LOCALE_STORAGE_KEY ? locale : null),
      setItem: () => {},
    },
  };
  try {
    return renderToStaticMarkup(createElement(StudioLocaleProvider, null, element));
  } finally {
    if (prevWindow === undefined) {
      delete globalObj.window;
    } else {
      globalObj.window = prevWindow;
    }
  }
}

test('#1000 Manufacture CAM: ManufactureCamAdvancedPanel flattens 2-level subtabs into 1-level accordion in EN/KO', () => {
  const doc = rectanglePart(50, 30, 12);
  const res = evaluateDoc(doc, 0);
  assert.ok(res.ok);

  const enHtml = renderWithLocale(
    'en',
    createElement(ManufactureCamAdvancedPanel, { bodies: res.bodies }),
  );
  assert.match(enHtml, /data-mfg-cam-advanced="true"/);
  assert.doesNotMatch(enHtml, /role="tablist"/, 'CAM advanced panel must not nest a second role="tablist"');
  for (const id of ['cutting-physics', 'lathe-laser', 'fixture-5axis', 'edm-ndt']) {
    assert.match(enHtml, new RegExp(`data-cam-adv-toggle="${id}"`));
  }

  const koHtml = renderWithLocale(
    'ko',
    createElement(ManufactureCamAdvancedPanel, { bodies: res.bodies }),
  );
  assert.match(koHtml, /고급 CAM 계산기/);
  assert.match(koHtml, /밀링 · 절삭 물리/);
});

test('#1000 Simulate: Digital Twin is separated from default FEA flow until opted in or bound', () => {
  assert.deepEqual(
    resolveSimulateTwinVisibility({
      mode: 'fea',
      hasBindings: false,
      hasSession: false,
      optIn: false,
    }),
    { showModeTabs: false, showOptInCard: true },
  );
  assert.deepEqual(
    resolveSimulateTwinVisibility({
      mode: 'twin',
      hasBindings: false,
      hasSession: false,
      optIn: false,
    }),
    { showModeTabs: true, showOptInCard: false },
  );
  assert.deepEqual(
    resolveSimulateTwinVisibility({
      mode: 'fea',
      hasBindings: true,
      hasSession: false,
      optIn: false,
    }),
    { showModeTabs: true, showOptInCard: false },
  );

  const doc = rectanglePart(64, 32, 12);
  const res = evaluateDoc(doc, 0);
  assert.ok(res.ok);

  const baseProps = {
    doc,
    bodies: res.bodies,
    selectedFaces: [],
    mode: 'fea' as const,
    onMode() {},
    outcome: null,
    digitalTwinSession: null,
    twinReplayIndex: 0,
    onTwinReplayIndex() {},
    overlayEnabled: true,
    onOverlayEnabled() {},
    onCommitStudy() {},
    onSolve() {},
    onClearResults() {},
  };

  const enFeaHtml = renderWithLocale('en', createElement(SimulateWorkspacePanel, baseProps));
  assert.doesNotMatch(enFeaHtml, /aria-label="Simulate mode"/);
  assert.doesNotMatch(enFeaHtml, /data-simulate-mode="twin"/);
  assert.match(enFeaHtml, /data-simulate-twin-optin="true"/);
  assert.match(enFeaHtml, /data-simulate-open-twin="true"/);

  const koFeaHtml = renderWithLocale('ko', createElement(SimulateWorkspacePanel, baseProps));
  assert.match(koFeaHtml, /디지털 트윈/);
  assert.match(koFeaHtml, /디지털 트윈 열기/);

  const enTwinHtml = renderWithLocale(
    'en',
    createElement(SimulateWorkspacePanel, { ...baseProps, mode: 'twin' as const }),
  );
  assert.match(enTwinHtml, /aria-label="Simulate mode"/);
  assert.match(enTwinHtml, /data-simulate-mode="twin"/);
  assert.doesNotMatch(enTwinHtml, /data-simulate-twin-optin="true"/);
});

test('#1000 Render: simplifies to 2 tabs (look/camera), collapses lighting details, removes *-accent, and localizes in EN/KO', () => {
  const props = {
    render: defaultRender(),
    selectedKeys: [],
    onChange() {},
    onSaveCamera() {},
    onUseCamera() {},
    onExport() {},
    available: true,
    geometryReady: true,
    fov: 40,
    onFov() {},
    onPickFocus: () => undefined,
    onCreatePathTrace: async () => {
      throw new Error('unused');
    },
    imageName: 'bracket.png',
  };

  const enHtml = renderWithLocale('en', createElement(RenderPanel, props));
  assert.match(enHtml, /data-cad-tab="render-look"/);
  assert.match(enHtml, /data-cad-tab="render-camera"/);
  assert.doesNotMatch(enHtml, /data-cad-tab="render-lights"/);
  assert.doesNotMatch(enHtml, /data-cad-tab="render-scene"/);
  assert.match(enHtml, /data-render-lights-toggle="true"/);
  assert.doesNotMatch(enHtml, /<details\b/, 'RenderPanel must not emit raw <details>');

  const renderSrc = readFileSync(resolve(studioRoot, 'src/ui/RenderPanel.tsx'), 'utf8');
  assert.doesNotMatch(
    renderSrc,
    /\b(?:hover:|focus:|dark:)?(?:bg|text|border)-accent\b/,
    'RenderPanel.tsx must not use Tailwind *-accent classes',
  );

  const koHtml = renderWithLocale('ko', createElement(RenderPanel, props));
  assert.match(koHtml, /외형/);
  assert.match(koHtml, /카메라 · 출력/);
  assert.match(koHtml, /개별 조명 세부 설정/);
});

test('#1000 Draw: DrawingInspectorPanel isolates right inspector shell and 4-tab role guidance in EN/KO', () => {
  const tabs: readonly DrawingInspectorTabId[] = ['sheet', 'inspect', 'checks', 'export'];
  for (const tab of tabs) {
    const enHtml = renderWithLocale(
      'en',
      createElement(DrawingInspectorPanel, {
        activeTab: tab,
        onSelectTab() {},
        selection: {},
        issueCount: 2,
        activePanel: createElement('div', { 'data-mock-body': tab }, tab),
      }),
    );
    assert.match(enHtml, /data-drawing-inspector-panel="true"/);
    assert.match(enHtml, new RegExp(`data-drawing-inspector-role="${tab}"`));
    assert.match(enHtml, /aria-label="Drawing settings"/);

    const koHtml = renderWithLocale(
      'ko',
      createElement(DrawingInspectorPanel, {
        activeTab: tab,
        onSelectTab() {},
        selection: {},
        issueCount: 2,
        activePanel: createElement('div', { 'data-mock-body': tab }, tab),
      }),
    );
    assert.match(koHtml, /aria-label="도면 설정"/);
  }

  const workspaceSrc = readFileSync(
    resolve(studioRoot, 'src/ui/DrawingWorkspace.tsx'),
    'utf8',
  );
  assert.match(workspaceSrc, /import\s+\{\s*DrawingInspectorPanel\s*\}\s+from\s+'\.\/drawing\/DrawingInspectorPanel'/);
  assert.doesNotMatch(workspaceSrc, /<aside className="card dw-panel"/);
});

test('#1000 i18n: EN/KO mfg-export bundles stay symmetric and under 40KB', () => {
  const enPath = resolve(studioRoot, 'src/i18n/locales/en/mfg-export.json');
  const koPath = resolve(studioRoot, 'src/i18n/locales/ko/mfg-export.json');
  assert.ok(statSync(enPath).size < 40 * 1024, 'en/mfg-export.json must stay under 40KB');
  assert.ok(statSync(koPath).size < 40 * 1024, 'ko/mfg-export.json must stay under 40KB');

  const enJson = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
  const koJson = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(enJson).sort(), Object.keys(koJson).sort());

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `i18n parity mismatch: ${JSON.stringify(parity)}`);
});
