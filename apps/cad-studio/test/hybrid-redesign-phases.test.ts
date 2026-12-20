import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, saveStudioLocale } from '../src/i18n/studioI18n';
import {
  DOCK_DEFAULT,
  LEFT_PANEL_WIDTH,
  LEFT_RAIL_WIDTH,
  LEFT_STRIP,
  NARROW_VIEWPORT_BREAKPOINT,
} from '../src/layout/useLayout';
import {
  SOLID_EXTRUDE_SPLIT,
  SOLID_FACE_SPLIT,
  SOLID_FILLET_SPLIT,
  SOLID_LOFT_SPLIT,
  SOLID_RIB_SPLIT,
  SOLID_SKETCH_SPLIT,
  SOLID_SWEEP_SPLIT,
  SOLID_TRANSFORM_SPLIT,
} from '../src/app/designRibbonDomains';
import { LeftNavigationPanel } from '../src/ui/LeftNavigationPanel';
import { ModelTools } from '../src/ui/ModelTools';
import { PORTAL_DEFAULT_WIDTH_PX } from '../src/ui/modelToolsRibbonPortal';
import { resolveContextPrimaryActions } from '../src/ui/featureHeroModel';
import { gizmoMarks } from '../src/viewport/GizmoMarks';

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

describe('Hybrid 2+3 Phase 2~4 UI/IA Redesign & Guardrails', () => {
  it('enforces Hybrid 2+3 canonical layout dimensions (52px rail, 240px tree, 32px mini-pill, <1280px breakpoint, 300px inspector, 240px popover)', () => {
    assert.equal(LEFT_RAIL_WIDTH, 52);
    assert.equal(LEFT_PANEL_WIDTH, 240);
    assert.equal(LEFT_STRIP, 32);
    assert.equal(NARROW_VIEWPORT_BREAKPOINT, 1280);
    assert.equal(DOCK_DEFAULT, 300);
    assert.equal(PORTAL_DEFAULT_WIDTH_PX, 240);
  });

  it('renders 52px Workbench Icon Rail + 240px Browser Card + 32px Mini-Pill cleanly in EN and KO with 100% SVG icons', () => {
    const railProps = {
      activeWorkspace: 'Design' as const,
      sketching: false,
      hasActiveCommand: false,
      inspecting: false,
      onSelectPointerMode() {},
      onRequestWorkspace() {},
      onRequestSketch() {},
      onFinishSketch() {},
      onRequestInspect() {},
      onOpenPreferences() {},
      onOpenHelp() {},
    };

    const expandedKo = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          { initialLocale: 'ko' },
          createElement(LeftNavigationPanel, {
            open: true,
            tab: 'tree',
            badges: { tree: 12 },
            workbenchRail: railProps,
            onToggle() {},
            onSelectTab() {},
            treeContent: createElement('div', null, '트리 본문'),
            specsContent: null,
            versionsContent: null,
          }),
        ),
      ),
    );
    assert.match(expandedKo, /data-workbench-rail="true"/);
    assert.match(expandedKo, /data-left-panel="open"/);
    assert.match(expandedKo, /브라우저 \(12\)/);
    assert.doesNotMatch(expandedKo, /data-ui-icon-missing=/);
    assert.equal((expandedKo.match(/data-rail-active="true"/g) ?? []).length, 1);

    const activeDesignKo = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          { initialLocale: 'ko' },
          createElement(LeftNavigationPanel, {
            open: true,
            tab: 'tree',
            workbenchRail: { ...railProps, hasActiveCommand: true },
            onToggle() {},
            onSelectTab() {},
            treeContent: null,
            specsContent: null,
            versionsContent: null,
          }),
        ),
      ),
    );
    assert.equal((activeDesignKo.match(/data-rail-active="true"/g) ?? []).length, 1);
    assert.match(activeDesignKo, /data-rail-mode="Design" data-rail-active="true"/);

    const miniPillKo = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          { initialLocale: 'ko' },
          createElement(LeftNavigationPanel, {
            open: false,
            tab: 'tree',
            badges: { tree: 12 },
            workbenchRail: railProps,
            onToggle() {},
            onSelectTab() {},
            treeContent: createElement('div', null, '트리 본문'),
            specsContent: null,
            versionsContent: null,
          }),
        ),
      ),
    );
    assert.match(miniPillKo, /data-left-panel="collapsed"/);
    assert.match(miniPillKo, /data-browser-mini-pill="true"/);
    assert.match(miniPillKo, /브라우저 \(12\)/);
    assert.doesNotMatch(miniPillKo, /data-ui-icon-missing=/);
  });

  it('eliminates NativeSelect from FeatureHistoryBar, wires playback controls, topbar document tab slot, 40px floating pill, and 560px palette', () => {
    const historySrc = srcFile('ui/FeatureHistoryBar.tsx');
    assert.doesNotMatch(historySrc, /NativeSelect/);
    assert.match(historySrc, /data-history-playback="true"/);

    const topbarSrc = srcFile('ui/StudioTopBar.tsx');
    assert.match(topbarSrc, /id="studio-topbar-doctabs-slot"/);
    assert.match(topbarSrc, /data-topbar-palette-btn="true"/);

    const docTabsSrc = srcFile('ui/DocumentTabStrip.tsx');
    assert.match(docTabsSrc, /className="document-tab-strip overflow-hidden min-w-0"/);
    assert.match(docTabsSrc, /studio-topbar-doctabs-slot/);

    const appSrc = srcFile('App.tsx');
    assert.match(appSrc, /data-floating-pill-toolbar="true"/);
    assert.match(appSrc, /const dockHiddenByChatSlot = chatColumnShown;/);

    const paletteSrc = srcFile('ui/Palette.tsx');
    assert.match(paletteSrc, /max-w-\[560px\]/);
    assert.match(paletteSrc, /data-palette-footer="true"/);

    assert.ok(emptyDoc());
  });

  it('keeps every 3D Solid toolbar dropdown 100% semantically pure with zero unrelated category merges', () => {
    assert.deepEqual(SOLID_SKETCH_SPLIT.menuIds, ['sketch', 'sketch3d', 'project-to-sketch', 'sketch-at-midpoint']);
    assert.deepEqual(SOLID_EXTRUDE_SPLIT.menuIds, ['extrude', 'thin-extrude']);
    assert.deepEqual(SOLID_LOFT_SPLIT.menuIds, ['loft', 'smooth-turn', 'ruled-turn']);
    assert.deepEqual(SOLID_SWEEP_SPLIT.menuIds, ['sweep-curve', 'pipe']);
    assert.deepEqual(SOLID_RIB_SPLIT.menuIds, ['rib', 'web']);
    assert.deepEqual(SOLID_FILLET_SPLIT.menuIds, ['fillet', 'face-fillet', 'full-round']);
    assert.ok(!SOLID_FACE_SPLIT.menuIds.includes('shell'), 'Shell must never be mixed into Direct Face Edit');
    assert.ok(!SOLID_FILLET_SPLIT.menuIds.includes('draft'), 'Draft must never be mixed into Fillet & Round');
    assert.deepEqual(SOLID_TRANSFORM_SPLIT.menuIds, [
      'move',
      'rotate',
      'scale',
      'align',
      'distribute',
      'snap-move',
      'center-between-faces',
      'place-on-face',
    ]);

    const doc = emptyDoc();
    const html = withLocale('en', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          { initialLocale: 'en' },
          createElement(ModelTools, {
            workspace: 'Design',
            sketch: null,
            setSketch: () => {},
            clearSketchProfile: () => {},
            sketchWorkspace: { request: () => {}, rememberFocus: () => {} },
            command: {
              ctx: { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
              current: true,
              activeId: null,
              startTool: () => {},
              toolDragStart: () => {},
              toolDragEnd: () => {},
            },
            panels: {
              bomOpen: false,
              setBomOpen: () => {},
              rebuildOpen: false,
              setRebuildOpen: () => {},
              variantsOpen: false,
              setVariantsOpen: () => {},
            },
          }),
        ),
      ),
    );
    // Split menus exist ONLY on genuine multi-variant families
    for (const splitLabel of ['Sketch', 'Extrude', 'Loft', 'Sweep', 'Rib', 'Fillet', 'Face tools', 'Transform']) {
      assert.match(html, new RegExp(`aria-label="${splitLabel} options"`), `expected split caret for ${splitLabel}`);
    }
    // Standalone tools never carry fake unrelated split carets
    for (const standaloneLabel of ['Revolve', 'Hole', 'Chamfer', 'Shell', 'Draft', 'Split']) {
      assert.doesNotMatch(html, new RegExp(`aria-label="${standaloneLabel} options"`), `${standaloneLabel} must not have an unrelated split menu`);
    }
    // Dedicated flyout buttons exist for Primitives (Shapes), Pattern, Boolean (Combine), Planes, and Inspect
    for (const flyoutLabel of ['Primitives', 'Pattern tools', 'Boolean', 'Construction plane', 'Inspect tools']) {
      assert.match(html, new RegExp(`aria-label="${flyoutLabel}"`), `expected dedicated flyout button for ${flyoutLabel}`);
    }
    // Zero hidden secondary-slot wrappers on Solid toolbar buttons
    const modelToolsSrc = srcFile('ui/ModelTools.tsx');
    assert.doesNotMatch(modelToolsSrc, /PILL_EXTRUDE_SPLIT|PILL_REVOLVE_SPLIT|PILL_FILLET_SPLIT|PILL_SHELL_SPLIT|SECONDARY_SOLID_MORE_IDS/);

    // Transform, Pattern & Combine sit in the front primary section before Advanced solid commands
    const transformGroupIdx = html.indexOf('aria-label="Transform, Pattern, and Boolean"');
    const advancedGroupIdx = html.indexOf('aria-label="Advanced solid commands"');
    assert.ok(transformGroupIdx > 0 && advancedGroupIdx > transformGroupIdx, 'Move/Pattern/Combine must appear in the primary viewport ahead of secondary detail tools');

    // Single-body selection surfaces Move, Rotate, Scale, Mirror quick actions
    const fakeBody = { mesh: { faces: [] } } as unknown as import('@barocss/cad-model/engine').BodyResult;
    const singleBodyActions = resolveContextPrimaryActions({ faces: [], edges: [], bodies: [0] }, [fakeBody]);
    assert.deepEqual(singleBodyActions.map(a => a.id), ['move', 'rotate', 'scale', 'mirror']);

    // Hud wires 1-click [ Move | Rotate | Scale ] segmented mode switcher
    const hudSrc = srcFile('ui/Hud.tsx');
    assert.match(hudSrc, /data-hud-transform-switcher="true"/);

    // GizmoMarks renders precision hollow datum ring + 3D cone specular facet without opaque #202833 cartoon rails
    const gizmoSvg = renderToStaticMarkup(
      createElement(
        'svg',
        null,
        ...gizmoMarks(
          { origin: [0, 0, 0], move: [0, 1, 2], turn: [0, 1, 2] },
          [{ id: 'h', at: [0, 0, 10], dir: [0, 0, 1], label: 'Distance', value: 12, toValue: (s, m) => s + m, format: v => `${v} mm`, onDrag() {} }],
          { project: ([x, y, z]) => [300 + x * 5, 300 - z * 5 + y * 2], forward: [0, 1, -0.4], size: 20 },
          null,
          null,
        ),
      ),
    );
    assert.match(gizmoSvg, /gizmo-anchor-ring/);
    assert.match(gizmoSvg, /fill="#ffffff" fill-opacity="0\.28"/);
    assert.doesNotMatch(gizmoSvg, /#202833/);
  });

  it('maintains 100% EN/KO i18n key parity and 0 banned words / debug markers across modified source files', () => {
    const parity = findMissingI18nKeys('ko');
    assert.equal(parity.ok, true);
    assert.deepEqual(parity.missingInTarget, []);
    assert.deepEqual(parity.extraInTarget, []);

    const checkedFiles = [
      'App.tsx',
      'app/controllers/StudioLeftPanel.tsx',
      'app/controllers/StudioInspectorColumn.tsx',
      'layout/useLayout.ts',
      'layout/Dock.tsx',
      'ui/LeftNavigationPanel.tsx',
      'ui/ModelBrowser.tsx',
      'ui/BodyBrowserRows.tsx',
      'ui/OutlinerInstances.tsx',
      'ui/StudioTopBar.tsx',
      'ui/DocumentTabStrip.tsx',
      'ui/ModelTools.tsx',
      'ui/modelToolsRibbonPortal.tsx',
      'ui/FeatureHistoryBar.tsx',
      'ui/Palette.tsx',
      'ui/Hud.tsx',
      'ui/FeatureFailureNotice.tsx',
      'ui/viewport-hud-layout.css',
      'viewport/holeDragTangentGuard.ts',
      'viewport/useCommandGizmos.ts',
    ];
    const banned = new RegExp(`\\b(${['fig' + 'ma', 'solid' + 'works', 'fusion' + '360', 'sha' + 'pr', 'plasti' + 'city', 'Ronald' + 'CAD', 'Mochi' + '3D'].join('|')})\\b`, 'i');
    const debugMarkers = /\b(TODO|FIXME|HACK|XXX)\b|console\.log\(|@ts-ignore|@ts-nocheck|eslint-disable/;
    for (const rel of checkedFiles) {
      const content = srcFile(rel);
      assert.doesNotMatch(content, banned, `Banned word in ${rel}`);
      assert.doesNotMatch(content, debugMarkers, `Debug marker in ${rel}`);
    }
  });
});
