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
import { applyBuildLookPreset } from '../src/buildMode/buildLookPresets';
import {
  AUTOMOTIVE_SOFTBOX_STRIPS,
  buildAutomotiveSoftboxEnvironment,
  buildStudioEnvironmentTexture,
  hexLinearLuminance,
  resolveStudioEnvironmentVariant,
} from '../src/viewport/studioEnvironmentMap';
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

function pixelLuminance(data: Uint8Array, width: number, x: number, y: number): {
  r: number; g: number; b: number; lum: number;
} {
  const srgbToLin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const i = (y * width + x) * 4;
  const r = srgbToLin(data[i]);
  const g = srgbToLin(data[i + 1]);
  const b = srgbToLin(data[i + 2]);
  return { r, g, b, lum: 0.2126 * r + 0.7152 * g + 0.0722 * b };
}

test('buildAutomotiveSoftboxEnvironment produces dark slate horizon contrast and 3 tinted softbox strips', () => {
  const env = buildAutomotiveSoftboxEnvironment(256);
  assert.equal(env.width, 256);
  assert.equal(env.height, 128);
  assert.equal(env.data.length, 256 * 128 * 4);
  assert.equal(AUTOMOTIVE_SOFTBOX_STRIPS.length, 3);

  let minLum = Infinity;
  let maxLum = -Infinity;
  let horizonSum = 0;
  let horizonCount = 0;
  let upperSum = 0;
  let upperWeight = 0;
  for (let y = 0; y < env.height; y++) {
    const elev = 90 - ((y + 0.5) / env.height) * 180;
    const weight = Math.cos((elev * Math.PI) / 180);
    for (let x = 0; x < env.width; x++) {
      const p = pixelLuminance(env.data, env.width, x, y);
      if (p.lum < minLum) minLum = p.lum;
      if (p.lum > maxLum) maxLum = p.lum;
      if (elev >= -6 && elev <= 6) {
        horizonSum += p.lum;
        horizonCount++;
      }
      if (elev >= 0) {
        upperSum += p.lum * weight;
        upperWeight += weight;
      }
      assert.equal(env.data[(y * env.width + x) * 4 + 3], 255);
    }
  }

  const horizonMean = horizonSum / horizonCount;
  const upperMean = upperSum / upperWeight;
  // Dark horizon band prevents high-metalness aluminum from washing out to chalky white.
  assert.ok(horizonMean < 0.02, `expected dark horizon band (<0.02 lin), got ${horizonMean.toFixed(4)}`);
  assert.ok(upperMean < 0.18, `expected controlled upper hemisphere mean (<0.18 lin), got ${upperMean.toFixed(4)}`);
  assert.ok(maxLum > 0.85, `expected crisp bright softbox highlights (>0.85 lin), got ${maxLum.toFixed(4)}`);
  assert.ok(maxLum / Math.max(minLum, 1e-6) > 80, `expected >80x dynamic contrast ratio, got ${(maxLum / Math.max(minLum, 1e-6)).toFixed(1)}`);

  // Sample centers of the warm key strip (-126°, 38°) and cool rim strip (62°, 26°).
  const sampleDir = (azDeg: number, elDeg: number) => {
    const x = Math.min(env.width - 1, Math.max(0, Math.floor(((azDeg + 180) / 360) * env.width)));
    const y = Math.min(env.height - 1, Math.max(0, Math.floor(((90 - elDeg) / 180) * env.height)));
    return pixelLuminance(env.data, env.width, x, y);
  };
  const key = sampleDir(-126, 38);
  const rim = sampleDir(62, 26);
  const overhead = sampleDir(-15, 70);
  assert.ok(key.lum > 0.85 && key.r > key.b, `expected warm-white key strip, got ${JSON.stringify(key)}`);
  assert.ok(rim.lum > 0.65 && rim.b > rim.r, `expected cool-blue rim strip, got ${JSON.stringify(rim)}`);
  assert.ok(overhead.lum > 0.75, `expected bright overhead strip, got ${JSON.stringify(overhead)}`);

  // Seam continuity between -180° (x=0) and +180° (x=width-1).
  for (let y = 0; y < env.height; y += 8) {
    const left = pixelLuminance(env.data, env.width, 0, y);
    const right = pixelLuminance(env.data, env.width, env.width - 1, y);
    assert.ok(Math.abs(left.lum - right.lum) < 0.02, `azimuth seam discontinuity at row ${y}`);
  }

  // Headless guard against non-finite width values.
  const guarded = buildStudioEnvironmentTexture('automotive-softbox', Number.NaN);
  assert.equal(guarded.width, 1024);
  assert.equal(guarded.height, 512);
});

test('resolveStudioEnvironmentVariant routes PBR looks to automotive-softbox while keeping cad-clay neutral', () => {
  const base = defaultRender();
  const darkRim = applyBuildLookPreset(base, 'dark-rim').nextRender;
  const matteBlack = applyBuildLookPreset(base, 'matte-black').nextRender;
  const studioWhite = applyBuildLookPreset(base, 'studio-white').nextRender;
  const cadClay = applyBuildLookPreset(base, 'cad-clay').nextRender;

  assert.equal(resolveStudioEnvironmentVariant(darkRim.environment.studio!.kind, darkRim), 'automotive-softbox');
  assert.equal(resolveStudioEnvironmentVariant(matteBlack.environment.studio!.kind, matteBlack), 'automotive-softbox');
  assert.equal(resolveStudioEnvironmentVariant(studioWhite.environment.studio!.kind, studioWhite), 'automotive-softbox');
  assert.equal(resolveStudioEnvironmentVariant(cadClay.environment.studio!.kind, cadClay), 'neutral-clay');

  // Legacy saved dark-rim doc that still carries `studio.kind = 'cyclorama'` also upgrades cleanly.
  assert.equal(resolveStudioEnvironmentVariant('cyclorama', darkRim), 'automotive-softbox');
  // Explicit bright cyclorama in Render workspace keeps the seamless white cyclorama.
  assert.equal(resolveStudioEnvironmentVariant('cyclorama', studioWhite), 'cyclorama');

  // Verify invalid hex inputs never yield NaN.
  assert.equal(hexLinearLuminance('not-a-color'), null);
  assert.ok((hexLinearLuminance('#1f2533') ?? 1) < 0.05);
  assert.ok((hexLinearLuminance('#f8fafc') ?? 0) > 0.9);
});
