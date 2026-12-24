import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { PartInstance } from '@barocss/cad-model/doc';
import { emptyDoc } from '@barocss/cad-model/doc';
import type { Mate } from '@barocss/cad-model/assembly';
import { resolveInspectorSurface, shouldShowCompactPreview } from '../src/app/workspaceIa';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, saveStudioLocale, t as translate } from '../src/i18n/studioI18n';
import { DOCK_DEFAULT } from '../src/layout/useLayout';
import { Dock } from '../src/layout/Dock';
import { AssemblyCutHud } from '../src/ui/AssemblyCutHud';
import { FeatureFailureNotice } from '../src/ui/FeatureFailureNotice';
import { MatePanel } from '../src/ui/MatePanel';

const STUDIO_ROOT = existsSync(path.join(import.meta.dirname, '..', 'src'))
  ? path.resolve(import.meta.dirname, '..')
  : process.cwd();

function withLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const store = new Map<string, string>();
  const prevWin = (globalThis as { window?: unknown }).window;
  const prevLs = (globalThis as { localStorage?: Storage }).localStorage;
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: mockStorage });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: mockStorage } });
  saveStudioLocale(locale);
  try {
    return fn();
  } finally {
    saveStudioLocale('en');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevLs });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
  }
}
const srcFile = (rel: string) => readFileSync(path.join(STUDIO_ROOT, 'src', rel), 'utf8');

describe('Hybrid 2+3 Phase 2: 300px Right Fixed Inspector Drawer & Single-Slot Command HUD', () => {
  it('defaults Right Inspector Drawer to 300px with sticky header, scrollable body, and optional sticky footer', () => {
    assert.equal(DOCK_DEFAULT, 300);
    const useLayoutSrc = srcFile('layout/useLayout.ts');
    assert.match(useLayoutSrc, /loadPersistedWidth\(DOCK_WIDTH_STORAGE_KEY,\s*DOCK_DEFAULT,\s*clampDockWidth\)/);

    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          Dock,
          {
            width: 300,
            docked: true,
            collapsed: false,
            sheet: false,
            hideStrip: true,
            surface: 'command-hud',
            onSheet: () => {},
            header: createElement('div', { className: 'dock-head', 'data-inspector-drawer-header': 'true' }, '인스펙터'),
            footer: createElement('div', null, '적용'),
          },
          createElement('div', null, '바디 콘텐츠'),
        ),
      ),
    );
    assert.match(html, /data-inspector-drawer="true"/);
    assert.match(html, /data-inspector-drawer-surface="command-hud"/);
    assert.match(html, /style="width:300px"/);
    assert.match(html, /data-inspector-drawer-header="true"/);
    assert.match(html, /data-inspector-drawer-footer="true"/);
  });

  it('absorbs active command HUD into StudioInspectorColumn single right slot and suppresses duplicate stage HUD', () => {
    assert.equal(
      resolveInspectorSurface({
        workspace: 'Design',
        hasActiveCommand: true,
        stepAsk: false,
        routePanelOpen: false,
        sketching: false,
        bomOpen: true,
        rebuildOpen: false,
        variantsOpen: false,
        libraryOpen: false,
        hasMeasurement: false,
        hasCutDraft: false,
        cageActive: false,
        skeletonActive: false,
        hasBridgeActive: false,
        hasDirectFillActive: false,
        hasDirectSelection: false,
        hasInterference: false,
        stepsShown: false,
        hasNestedPart: false,
        instanceSelectionCount: 0,
        hasAssemblyDraft: false,
        roboticsPackActive: false,
        hasJointTree: false,
        clearanceActive: false,
      }),
      'command-hud',
    );
    assert.equal(
      shouldShowCompactPreview('Design', {
        hasActiveCommand: true,
        stepAsk: false,
        routePanelOpen: false,
      }),
      false,
    );

    const appSrc = srcFile('App.tsx');
    const inspectorColSrc = srcFile('app/controllers/StudioInspectorColumn.tsx');
    const stageOverlaysSrc = srcFile('app/controllers/stageOverlays/StageWorkspaceAndChromeOverlays.tsx');
    const hudSrc = srcFile('ui/Hud.tsx');

    assert.match(appSrc, /const hudInInspector = Boolean\(active\)/);
    assert.match(appSrc, /const dockHiddenByChatSlot = chatColumnShown;/);
    assert.match(appSrc, /open=\{chat && !hudInInspector\}/);
    assert.match(inspectorColSrc, /hasActiveCommand:\s*hasAbsorbedHud/);
    assert.match(inspectorColSrc, /surface === 'command-hud' && c\.hud/);
    assert.match(stageOverlaysSrc, /\{!c\.hudInInspector && hud\}/);

    assert.match(hudSrc, /data-inspector-drawer-header="true"/);
    assert.match(hudSrc, /data-inspector-drawer-body="true"/);
    assert.match(hudSrc, /data-inspector-drawer-footer="true"/);
    assert.match(hudSrc, /aria-label=\{t\('hud\.helpAria'\)\}/);
    assert.match(hudSrc, /aria-label=\{t\('hud\.closeAria'\)\}/);
    assert.doesNotMatch(hudSrc, /Selected source edges/);
  });

  it('unifies AssemblyCutHud on studio-ui primitives with 48px header, pick-target chips, 52px footer, and zero English leaks in KO', () => {
    const cutSrc = srcFile('ui/AssemblyCutHud.tsx');
    assert.doesNotMatch(cutSrc, /<input\b|<select\b|NativeSelect/);
    assert.match(cutSrc, /from '@\/components\/ui\/input'/);
    assert.match(cutSrc, /from '@\/components\/ui\/checkbox'/);
    assert.match(cutSrc, /from '@\/components\/ui\/select'/);

    const instA: PartInstance = { id: 'p1', name: '브래킷 A', doc: emptyDoc(), grounded: true };
    const koHtml = withLocale('ko', () => renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(AssemblyCutHud, {
          draft: {
            profile: 'circle',
            radius: '6',
            w: '12',
            d: '12',
            at: ['0', '0', '0'],
            dir: '-Z',
            through: true,
            depth: '15',
            targets: ['p1'],
            name: '',
          },
          instances: [instA],
          problem: '절단 반경이 부품을 벗어납니다.',
          onChange: () => {},
          onAddSelected: () => {},
          onApply: () => {},
          onCancel: () => {},
          onHelp: () => {},
        }),
      ),
    ));
    assert.doesNotMatch(koHtml, /ui-icon-missing/);
    assert.match(koHtml, /data-inspector-drawer-header="true"/);
    assert.match(koHtml, /data-inspector-drawer-body="true"/);
    assert.match(koHtml, /data-inspector-drawer-footer="true"/);
    assert.match(koHtml, /class="pick-target-chip"/);
    assert.match(koHtml, /data-severity="danger"/);
    assert.doesNotMatch(koHtml, /Through cuts the whole part|Do not cut|Parts to cut|Cut depth|Cut name/);
  });

  it('renders danger warning cards with SVG warning icons for Fillet/Feature failures and Assembly Mate conflicts', () => {
    const errHtml = withLocale('ko', () => renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(FeatureFailureNotice, {
          error: {
            title: 'The kernel could not build this',
            hint: 'Undo the last change, or adjust the values and try again.',
            code: 'RADIUS_EXCEEDS_FACE',
          },
          onApplySafeRepair: () => {},
          onAskAi: () => {},
        }),
      ),
    ));
    assert.match(errHtml, /data-severity="danger"/);
    assert.match(errHtml, /data-ui-icon="warning"/);

    const p1: PartInstance = { id: 'p1', name: '하우징', doc: emptyDoc(), grounded: true };
    const p2: PartInstance = { id: 'p2', name: '샤프트', doc: emptyDoc() };
    const conflictMate: Mate = {
      id: 'm1',
      kind: 'coincident',
      a: { part: 'p1', face: 'n1.top' },
      b: { part: 'p2', face: 'n1.top' },
    };
    const mateHtml = withLocale('ko', () => renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(MatePanel, {
          assembly: {
            mates: [conflictMate],
            problems: [{ mate: 'm1', reason: '두 메이트 조건이 충돌합니다' }],
            freedom: {},
            selected: null,
            draft: null,
            tableFor: () => ({
              'n1.top': { kind: 'plane', point: [0, 0, 10], normal: [0, 0, 1] },
            }),
            start: () => {},
            cancel: () => {},
            setDraft: () => {},
            pickFace: () => {},
            select: () => {},
            edit: () => null,
            remove: () => {},
            lock: () => null,
            ground: () => null,
          } as never,
          instances: [p1, p2],
          onRefused: () => {},
        }),
      ),
    ));
    assert.match(mateHtml, /mate-conflict-card/);
    assert.match(mateHtml, /과다 구속/);
    assert.match(mateHtml, /mate-conflict-refs/);
    assert.match(mateHtml, /data-conflict-action="inspect"/);
  });

  it('cleans up residual hardcoded dark hex/rgba colors and enforces 100% EN/KO parity and Studio guardrails', () => {
    const stylesCss = srcFile('styles.css');
    const workspaceIaCss = srcFile('ui/workspace-ia.css');
    const quickstartCss = srcFile('ui/quickstart.css');
    const vhudCss = srcFile('ui/viewport-hud-layout.css');

    assert.doesNotMatch(stylesCss, /#26282c|#1a1c20|#1d1f24/i);
    assert.doesNotMatch(workspaceIaCss, /var\(--studio-surface,/);
    assert.doesNotMatch(quickstartCss, /\.quick-param-val-btn:hover[^}]*rgba\(255,\s*255,\s*255/);
    assert.doesNotMatch(quickstartCss, /\.quick-param-reset-btn:hover[^}]*rgba\(255,\s*255,\s*255/);
    assert.match(vhudCss, /min-height:\s*48px/);
    assert.match(vhudCss, /min-height:\s*52px/);

    const parityEnKo = findMissingI18nKeys('en', 'ko');
    const parityKoEn = findMissingI18nKeys('ko', 'en');
    assert.equal(parityEnKo.ok, true, JSON.stringify(parityEnKo));
    assert.equal(parityKoEn.ok, true, JSON.stringify(parityKoEn));

    for (const key of [
      'inspector.helpAria',
      'inspector.closeAria',
      'hud.helpAria',
      'hud.closeAria',
      'hud.selectedSourceEdges',
      'mate.conflict.badge',
    ] as const) {
      assert.notEqual(translate('en', key), key);
      assert.notEqual(translate('ko', key), key);
    }

    const touched = [
      'App.tsx',
      'app/controllers/StudioInspectorColumn.tsx',
      'app/controllers/StudioStageOverlays.tsx',
      'layout/Dock.tsx',
      'layout/useLayout.ts',
      'ui/Hud.tsx',
      'ui/AssemblyCutHud.tsx',
      'ui/FeatureFailureNotice.tsx',
      'ui/FilletPickedEdges.tsx',
      'ui/MatePanel.tsx',
      'ui/viewport-hud-layout.css',
    ];
    const bannedWords = new RegExp(['fig' + 'ma', 'solid' + 'works', 'fusion' + '360', 'sha' + 'pr', 'plasti' + 'city', 'Ronald' + 'CAD', 'Mochi' + '3D'].join('|'), 'i');
    const debugMarkers = /\b(?:TODO|FIXME|HACK|XXX)\b|console\.log|@ts-ignore|@ts-nocheck|eslint-disable/;
    for (const rel of touched) {
      const content = srcFile(rel);
      assert.doesNotMatch(content, bannedWords, `Banned word in ${rel}`);
      assert.doesNotMatch(content, debugMarkers, `Debug marker in ${rel}`);
      assert.doesNotMatch(content, /locale\s*===\s*['"]ko['"]/, `Inline locale check in ${rel}`);
    }
  });
});
