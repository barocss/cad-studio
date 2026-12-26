import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { defaultRender, validateRenderShadowLights } from '@barocss/cad-model/doc';
import {
  ENGINEERING_MATERIAL_SWATCHES,
  STUDIO_LIGHTING_PRESETS,
  RenderPanel,
  applyStudioLightingPreset,
  matchEngineeringSwatch,
  matchStudioLightingPreset,
} from '../src/ui/RenderPanel';
import { RenderShotsStrip } from '../src/ui/RenderShotsStrip';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';

test('ENGINEERING_MATERIAL_SWATCHES exposes 6 distinct engineering materials with valid PBR params', () => {
  assert.equal(ENGINEERING_MATERIAL_SWATCHES.length, 6);
  const ids = new Set(ENGINEERING_MATERIAL_SWATCHES.map(s => s.id));
  assert.equal(ids.size, 6);
  for (const swatch of ENGINEERING_MATERIAL_SWATCHES) {
    assert.ok(swatch.appearance.metallic >= 0 && swatch.appearance.metallic <= 1);
    assert.ok(swatch.appearance.roughness >= 0 && swatch.appearance.roughness <= 1);
    assert.ok(swatch.appearance.opacity > 0 && swatch.appearance.opacity <= 1);
    assert.equal(matchEngineeringSwatch(swatch.appearance), swatch.id);
  }
});

test('STUDIO_LIGHTING_PRESETS apply cleanly, pass shadow validation, and match active preset', () => {
  assert.equal(STUDIO_LIGHTING_PRESETS.length, 3);
  for (const preset of STUDIO_LIGHTING_PRESETS) {
    const next = applyStudioLightingPreset(defaultRender(), preset.id);
    assert.doesNotThrow(() => validateRenderShadowLights(next.lights));
    assert.equal(matchStudioLightingPreset(next), preset.id);
    assert.equal(next.environment.toneMapping, preset.environment.toneMapping);
    assert.equal(next.environment.studio?.kind, preset.environment.studio.kind);
  }
});

test('RenderPanel renders 6 material swatches and 3 studio lighting presets', () => {
  const html = renderToStaticMarkup(
    createElement(RenderPanel, {
      render: defaultRender(),
      selectedKeys: [],
      onChange: () => {},
      onSaveCamera: () => {},
      onUseCamera: () => {},
      onExport: () => {},
      available: true,
      geometryReady: true,
      fov: 40,
      onFov: () => {},
      onPickFocus: () => undefined,
      onCreatePathTrace: async () => { throw new Error('unused'); },
      imageName: 'gearbox-render.png',
    }),
  );
  assert.match(html, /data-render-material-swatches/);
  assert.match(html, /data-render-lighting-presets/);
  for (const swatch of ENGINEERING_MATERIAL_SWATCHES) {
    assert.match(html, new RegExp(`data-material-swatch="${swatch.id}"`));
  }
  for (const preset of STUDIO_LIGHTING_PRESETS) {
    assert.match(html, new RegExp(`data-lighting-preset="${preset.id}"`));
  }
});

test('RenderShotsStrip displays resolution and export filename tooltip for selected shot', () => {
  const shot = {
    id: 'shot-1',
    index: 1,
    label: 'Shot 1',
    timestamp: Date.now(),
    blob: new Blob(['png'], { type: 'image/png' }),
    imageUrl: 'blob:shot1',
    thumbnailUrl: 'data:image/png;base64,AA==',
    metadata: {
      method: 'raster' as const,
      width: 1440,
      height: 900,
      camera: { target: [0, 0, 0] as [number, number, number], distance: 120, yaw: 0.6, pitch: 0.4, fovY: 40, ortho: false },
      materialPreset: 'Brushed Al',
      lightingSummary: '3 lights',
      environmentKind: 'softbox',
      lightCount: 3,
      toneMapping: 'agx' as const,
      exposure: 1.05,
      appearanceOverrideCount: 0,
    },
  };
  const html = renderToStaticMarkup(
    createElement(RenderShotsStrip, {
      available: true,
      geometryReady: true,
      fileName: 'housing.bcad',
      controller: {
        shots: [shot],
        maxShots: 8,
        selectedShotId: shot.id,
        selectedShot: shot,
        compare: { active: false, shotAId: null, targetB: { kind: 'live' }, split: 0.5 },
        capturing: false,
        copiedShotId: null,
        captureLiveShot: async () => {},
        selectShot: () => {},
        deleteShot: () => {},
        exportShot: async () => {},
        copyShot: async () => {},
        applyShotCamera: () => {},
        toggleCompare: () => {},
        compareShotVsLive: () => {},
        setCompareShotA: () => {},
        setCompareTargetB: () => {},
        swapCompareSides: () => {},
        resetCompareSplit: () => {},
      },
    }),
  );
  assert.match(html, /1440×900/);
  assert.match(html, /housing-shot-1\.png/);
});

test('matchEngineeringSwatch matches semantically regardless of key order or hex case after Undo, and CPU RenderPanel enables raster snapshot', () => {
  // Reordered finish keys & uppercase hex color (e.g. after Undo/JSON round-trip) must still match Brushed Al.
  const restored = {
    opacity: 1,
    roughness: 0.28,
    metallic: 0.92,
    color: '#CDD3DA' as const,
    finish: { axis: [1, 0, 0] as [number, number, number], strength: 0.45, scale: 0.5, kind: 'brushed' as const },
  };
  assert.equal(matchEngineeringSwatch(restored), 'brushed-aluminum');

  // When WebGPU is unavailable (`available: false`), raster snapshot export button in RenderPanel must remain enabled.
  const html = renderToStaticMarkup(
    createElement(RenderPanel, {
      render: defaultRender(),
      selectedKeys: [],
      onChange: () => {},
      onSaveCamera: () => {},
      onUseCamera: () => {},
      onExport: () => {},
      available: false,
      geometryReady: true,
      fov: 40,
      onFov: () => {},
      onPickFocus: () => undefined,
      onCreatePathTrace: async () => { throw new Error('unused'); },
      imageName: 'cpu-preview.png',
    }),
  );
  assert.doesNotMatch(html, /aria-label="[^"]*(?:Export|내보내기)[^"]*"[^>]*disabled/);
});

test('#1988: RenderPanel preset dropdown reflects applied Quick Material swatch (e.g. Black Anodized) instead of Custom', () => {
  const blackAnodized = ENGINEERING_MATERIAL_SWATCHES.find(s => s.id === 'black-anodized')!;
  const baseRender = defaultRender();
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(RenderPanel, {
        render: { ...baseRender, appearances: { b0: { ...blackAnodized.appearance } } },
        selectedKeys: ['b0'],
        onChange: () => {},
        onSaveCamera: () => {},
        onUseCamera: () => {},
        onExport: () => {},
        available: false,
        geometryReady: true,
        fov: 40,
        onFov: () => {},
        onPickFocus: () => undefined,
        onCreatePathTrace: async () => { throw new Error('unused'); },
        imageName: 'preview.png',
      }),
    ),
  );
  assert.match(html, /<option[^>]*value="swatch:black-anodized"[^>]*selected=""[^>]*>블랙 아노다이징<\/option>/);
});
