/**
 * Regression tests for Display Popover Shading Style & MatCap Studio UX (#798):
 * - Auto-clear Analysis/Mould overlay when user picks a Shading Style or MatCap preset
 *   (tiles & select stay enabled + 1-click Exit Analysis / Mould banner shown above Shading Style)
 * - Genuine hard locks (editorActive / draggingInstance / outsideModel / directOverlay) keep
 *   tiles disabled with unmistakable :disabled visual styling in styles.css
 * - 100% EN/KO i18n parity and dark-mode token safety
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { createValueStore } from '../src/state/valueStore';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import { ViewDisplayControls, type ViewDisplayControlsProps } from '../src/ui/ViewDisplayControls';
import {
  isOnlyAnalysisOverlayBlocked,
  scopeReason,
  type SceneDisplayScope,
} from '../src/viewport/useSceneDisplayMode';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

function baseScope(overrides: Partial<SceneDisplayScope> = {}): SceneDisplayScope {
  return {
    draggingInstance: false,
    assemblyEdit: false,
    outsideModel: false,
    analysisOverlay: false,
    directOverlay: false,
    editorActive: false,
    sectionClipped: false,
    hasInstances: false,
    ...overrides,
  };
}

function makeDisplayProps(displayOverrides: Partial<ViewDisplayControlsProps['display']>): ViewDisplayControlsProps {
  return {
    doc: emptyDoc(),
    viewport: { current: null },
    cornerRight: { current: null },
    display: {
      displayOpen: true,
      setDisplayOpen: () => {},
      displayMode: 'shaded-with-edges',
      setDisplayMode: () => {},
      effectiveDisplayMode: 'shaded-with-edges',
      clearDisplayModeFailure: () => {},
      isolatedInstances: undefined,
      setIsolatedInstances: () => {},
      isolationSelection: undefined,
      ...displayOverrides,
    },
    view: {
      ortho: false,
      sketching: false,
      ao: true,
      setAo: () => {},
      theme: 'dark',
      setTheme: () => {},
      rendering: false,
      printing: false,
      viewBackend: 'webgpu',
    },
    section: {
      section: null,
      documentSession: 0,
      setSection: () => {},
      sectionHatchOn: false,
      setSectionHatchOn: () => {},
      sectionBox: { min: [0, 0, 0], max: [10, 10, 10] },
      sectionFacePick: null,
      setSectionFacePick: () => {},
      sketchSection: () => {},
      cameraEye: () => [0, 0, 100] as [number, number, number],
    },
    analysis: {
      analysis: null,
      setAnalysis: () => {},
      mapKind: null,
      setMapKind: () => {},
      mapLegend: null,
      mapScope: { kind: 'whole' } as unknown as ViewDisplayControlsProps['analysis']['mapScope'],
      mapHover: null,
      setMapHover: () => {},
      mouldResult: null,
      mouldSpread: 0,
      setMouldSpread: () => {},
    },
    picking: {
      pickFilter: 'all',
      cyclePickFilter: () => {},
      snapStep: 1,
      cycleSnapStep: () => {},
      setSelection: () => {},
    },
    explodeStore: createValueStore(0),
  };
}

test('isOnlyAnalysisOverlayBlocked distinguishes clearable Analysis/Mould overlays from hard locks', () => {
  const analysisOnly = baseScope({ analysisOverlay: true });
  assert.equal(isOnlyAnalysisOverlayBlocked(analysisOnly), true);
  assert.match(scopeReason(analysisOnly) ?? '', /analysis or mould/i);

  assert.equal(isOnlyAnalysisOverlayBlocked(baseScope()), false);
  assert.equal(isOnlyAnalysisOverlayBlocked(baseScope({ analysisOverlay: true, editorActive: true })), false);
  assert.equal(isOnlyAnalysisOverlayBlocked(baseScope({ analysisOverlay: true, draggingInstance: true })), false);
  assert.equal(isOnlyAnalysisOverlayBlocked(baseScope({ analysisOverlay: true, assemblyEdit: true })), false);
  assert.equal(isOnlyAnalysisOverlayBlocked(baseScope({ analysisOverlay: true, outsideModel: true })), false);
  assert.equal(isOnlyAnalysisOverlayBlocked(baseScope({ analysisOverlay: true, directOverlay: true })), false);
});

test('ViewDisplayControls keeps Shading Style & MatCap tiles clickable when only Analysis/Mould overlay is active, and disables them on hard locks', () => {
  // 1. Analysis/Mould overlay active with onClearAnalysisOverlay -> tiles & select ENABLED + top exit banner shown
  const overlayHtml = renderToStaticMarkup(
    createElement(
      ViewDisplayControls,
      makeDisplayProps({
        displayScopeReason: 'CAD display modes are not available with analysis or mould displays.',
        displayModeReason: 'CAD display modes are not available with analysis or mould displays.',
        displayModeNotice: 'CAD display modes are not available with analysis or mould displays.',
        onlyAnalysisOverlayBlocked: true,
        onClearAnalysisOverlay: () => {},
      }),
    ),
  );
  assert.match(overlayHtml, /data-analysis-overlay-banner="true"/);
  assert.match(overlayHtml, /data-clear-analysis-overlay="true"/);
  // Banner appears BEFORE Shading Style section
  assert.ok(
    overlayHtml.indexOf('data-analysis-overlay-banner="true"') < overlayHtml.indexOf('Shading Style'),
    'Overlay notice banner must appear above Shading Style controls',
  );
  // Shading tiles & MatCap tiles must NOT carry disabled attribute
  const shadingTilesOverlay = overlayHtml.match(/<button[^>]*display-shading-tile[^>]*>/g) ?? [];
  const matcapTilesOverlay = overlayHtml.match(/<button[^>]*display-matcap-tile[^>]*>/g) ?? [];
  assert.equal(shadingTilesOverlay.length, 6);
  assert.equal(matcapTilesOverlay.length, 4);
  for (const tag of [...shadingTilesOverlay, ...matcapTilesOverlay]) {
    assert.doesNotMatch(tag, /\bdisabled\b/, `Tile must remain clickable while only analysisOverlay is active: ${tag}`);
  }

  // 2. Genuine hard lock (editorActive) -> tiles & select remain DISABLED + bottom status shown, no overlay banner
  const lockedHtml = renderToStaticMarkup(
    createElement(
      ViewDisplayControls,
      makeDisplayProps({
        displayScopeReason: 'CAD display modes are not available while a sketch, cage or tool is being edited.',
        displayModeReason: 'CAD display modes are not available while a sketch, cage or tool is being edited.',
        displayModeNotice: 'CAD display modes are not available while a sketch, cage or tool is being edited.',
        onlyAnalysisOverlayBlocked: false,
        onClearAnalysisOverlay: undefined,
      }),
    ),
  );
  assert.doesNotMatch(lockedHtml, /data-analysis-overlay-banner="true"/);
  assert.match(lockedHtml, /id="cad-display-mode-status"/);
  const shadingTilesLocked = lockedHtml.match(/<button[^>]*display-shading-tile[^>]*>/g) ?? [];
  const matcapTilesLocked = lockedHtml.match(/<button[^>]*display-matcap-tile[^>]*>/g) ?? [];
  assert.equal(shadingTilesLocked.length, 6);
  assert.equal(matcapTilesLocked.length, 4);
  for (const tag of [...shadingTilesLocked, ...matcapTilesLocked]) {
    assert.match(tag, /\bdisabled\b/, `Tile must stay disabled during hard lock: ${tag}`);
  }
});

test('styles.css provides unmistakable :disabled styling for shading & matcap tiles, and EN/KO i18n has 100% parity', () => {
  const css = readFileSync(path.join(STUDIO_SRC, 'styles.css'), 'utf8');
  assert.match(
    css,
    /\.views\s+\.display-shading-tile:disabled,\s*\.views\s+\.display-matcap-tile:disabled\s*\{[\s\S]*?opacity:\s*0\.4;[\s\S]*?cursor:\s*not-allowed;[\s\S]*?pointer-events:\s*none;[\s\S]*?filter:\s*saturate\(0\.4\);/,
  );

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: ${JSON.stringify(parity)}`);
  assert.equal(translate('en', 'viewport.exitAnalysisOverlayBtn'), 'Exit Analysis / Mould');
  assert.equal(translate('ko', 'viewport.exitAnalysisOverlayBtn'), '해석·금형 끄기');
  assert.notEqual(translate('ko', 'viewport.analysisOverlayActiveNotice'), 'viewport.analysisOverlayActiveNotice');

  const viewSrc = readFileSync(path.join(STUDIO_SRC, 'ui/ViewDisplayControls.tsx'), 'utf8');
  assert.match(viewSrc, /selectDisplayMode\(/);
  assert.match(viewSrc, /onClearAnalysisOverlay\?\.\(\)/);
  assert.equal(/\b(figma|solidworks|fusion360|shapr|plasticity)\b/i.test(viewSrc), false);
});

test('ViewDisplayControls (#413): CPU backend enables shaded/x-ray/wireframe/HLR tiles while disabling WebGPU-only Technical & MatCap controls', () => {
  const props = makeDisplayProps({});
  props.view.viewBackend = 'cpu';
  const html = renderToStaticMarkup(createElement(ViewDisplayControls, props));

  // MatCap tiles (4) and Technical tile (1) must be disabled & marked data-display-mode-unsupported="cpu"
  const matcapTiles = [...html.matchAll(/<button[^>]*class="[^"]*display-matcap-tile[^"]*"[^>]*>/g)].map(m => m[0]);
  assert.equal(matcapTiles.length, 4);
  for (const tag of matcapTiles) {
    assert.match(tag, /\bdisabled\b/, `MatCap tile must be disabled on CPU backend: ${tag}`);
    assert.match(tag, /data-display-mode-unsupported="cpu"/, `MatCap tile must carry unsupported attr: ${tag}`);
  }

  // Shading tiles: 5 supported on CPU (shaded-with-edges, x-ray, wireframe, hidden-lines-removed, hidden-lines-dashed), 1 disabled (technical)
  const shadingTiles = [...html.matchAll(/<button[^>]*class="[^"]*display-shading-tile[^"]*"[^>]*>/g)].map(m => m[0]);
  assert.equal(shadingTiles.length, 6);
  const disabledShading = shadingTiles.filter(t => /\bdisabled\b/.test(t));
  const enabledShading = shadingTiles.filter(t => !/\bdisabled\b/.test(t));
  assert.equal(enabledShading.length, 5, '5 shading/line/x-ray tiles must stay enabled on CPU backend');
  assert.equal(disabledShading.length, 1, 'only WebGPU-only technical tile must be disabled on CPU backend');
  assert.match(html, /WebGPU only/, 'MatCap section badge clearly indicates WebGPU only on CPU backend');
});
