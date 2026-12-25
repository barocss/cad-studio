import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { APPEARANCES, defaultRender, rectanglePart } from '@barocss/cad-model/doc';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { t as studioT } from '../src/i18n/studioI18n';
import { applyStudioLightingPreset, RenderPanel } from '../src/ui/RenderPanel';
import { commandNumberRule, featureNumberInvalid, featureNumberRange } from '../src/app/featureNumberInput';
import { assertValidPipeDiameterMm, evaluatePipeDiameterApply } from '../src/modeling/pipeValidationAndTerminology';
import { OpenPathSweepCard } from '../src/ui/OpenPathSweepCard';
import { resolveAddedBodyIndex, hasAddedOutputBody } from '../src/state/useStudioCommandApply';
import { shouldClearSelectionAfterApply } from '../src/state/postApplySelection';
import { DfmUnifiedSection } from '../src/ui/DfmUnifiedSection';
import { ManufactureSustainabilityLcaSection } from '../src/ui/ManufactureSustainabilityLcaSection';
import { SketchTransformPanel } from '../src/ui/SketchTransformPanel';

function makeBoxDoc() {
  return rectanglePart(40, 30, 20);
}

// ---------------------------------------------------------------------------
// #633: Render material Brass must survive Warm lighting preset change
// ---------------------------------------------------------------------------
test('#633: applyStudioLightingPreset preserves Brass defaultAppearance and per-body appearances', () => {
  const brass = APPEARANCES.find(p => p.id === 'look-brass');
  assert.ok(brass, 'Brass preset must exist in APPEARANCES');
  const base = defaultRender();
  const withBrass = {
    ...base,
    defaultAppearance: { ...base.defaultAppearance, ...brass.appearance },
    appearances: {
      ...base.appearances,
      '1:solid': { ...base.defaultAppearance, ...brass.appearance },
    },
  };

  const afterWarm = applyStudioLightingPreset(withBrass, 'warm-product');
  assert.equal(afterWarm.defaultAppearance.color, '#d6b25a');
  assert.equal(afterWarm.defaultAppearance.metallic, 1);
  assert.equal(afterWarm.defaultAppearance.roughness, 0.3);
  assert.equal(afterWarm.appearances['1:solid']?.color, '#d6b25a');
  assert.equal(afterWarm.environment.post?.grade, 'warm');

  // Verify immutability: mutating result does not corrupt original
  assert.notEqual(afterWarm.defaultAppearance, withBrass.defaultAppearance);
  assert.notEqual(afterWarm.appearances, withBrass.appearances);
});

// ---------------------------------------------------------------------------
// #634: Pipe diameter <= 0 shows localized validation notice & syncs field
// ---------------------------------------------------------------------------
test('#634: Pipe diameter 0 and -5 are rejected with localized message and no silent clamp', () => {
  assert.throws(() => assertValidPipeDiameterMm(0), RangeError);
  assert.throws(() => assertValidPipeDiameterMm(-5), RangeError);
  assert.equal(assertValidPipeDiameterMm(12), 12);

  const zeroKo = evaluatePipeDiameterApply(8, 0, 'ko');
  assert.equal(zeroKo.applied, false);
  assert.equal(zeroKo.recordUndo, false);
  assert.equal(zeroKo.diameterMm, 8);
  assert.equal(zeroKo.toast, studioT('ko', 'pipe.validation.invalidDiameter'));

  const negEn = evaluatePipeDiameterApply(10, -5, 'en');
  assert.equal(negEn.applied, false);
  assert.equal(negEn.recordUndo, false);
  assert.equal(negEn.diameterMm, 10);
  assert.equal(negEn.toast, studioT('en', 'pipe.validation.invalidDiameter'));

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(OpenPathSweepCard, {
        mode: 'live-edit',
        initialMeta: {
          profileKind: 'circle',
          diameterMm: 8,
          wallMm: 2,
          widthMm: 8,
          heightMm: 6,
          twistDeg: 0,
          scaleFactor: 1,
          frameLawMode: 'auto',
          pathSketch: null,
          sectionSketch: 0,
        },
      }),
    ),
  );
  assert.match(html, /data-open-path-sweep-diameter="true"/);

  // #1687: Open 3D path forces Auto frame law even if meta carried 'fixed', and disables submit when twist/scale out of bounds
  const openFixedHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(OpenPathSweepCard, {
        mode: 'live-edit',
        isPathClosed: false,
        initialMeta: {
          profileKind: 'rectangle',
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 8,
          twistDeg: 0,
          scaleFactor: 1,
          frameLawMode: 'fixed',
          pathSketch: null,
          pathSkeleton: 0,
          sectionSketch: 1,
          embeddedPath: null,
        },
      }),
    ),
  );
  assert.match(openFixedHtml, /aria-checked="true"[^>]*data-open-path-sweep-frame="auto"/);
  assert.doesNotMatch(openFixedHtml, /disabled=""[^>]*data-open-path-sweep-submit="true"/);

  const invalidTwistHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(OpenPathSweepCard, {
        mode: 'live-edit',
        isPathClosed: false,
        initialMeta: {
          profileKind: 'rectangle',
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 8,
          twistDeg: 1080,
          scaleFactor: 1,
          frameLawMode: 'auto',
          pathSketch: null,
          pathSkeleton: 0,
          sectionSketch: 1,
          embeddedPath: null,
        },
      }),
    ),
  );
  assert.match(invalidTwistHtml, /disabled=""[^>]*data-open-path-sweep-submit="true"/);

  const invalidScaleHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(OpenPathSweepCard, {
        mode: 'live-edit',
        isPathClosed: false,
        initialMeta: {
          profileKind: 'rectangle',
          diameterMm: 8,
          wallMm: 0,
          widthMm: 8,
          heightMm: 8,
          twistDeg: 0,
          scaleFactor: 0,
          frameLawMode: 'auto',
          pathSketch: null,
          pathSkeleton: 0,
          sectionSketch: 1,
          embeddedPath: null,
        },
      }),
    ),
  );
  assert.match(invalidScaleHtml, /disabled=""[^>]*data-open-path-sweep-submit="true"/);
});

// ---------------------------------------------------------------------------
// #640: Sphere radius 0 uses positive number rule and Sphere-specific error copy
// ---------------------------------------------------------------------------
test('#640: Sphere and primitive size fields enforce positive number rules with localized messages', () => {
  assert.equal(commandNumberRule('sphere', 'r'), 'positive');
  assert.equal(commandNumberRule('subd-sphere', 'r'), 'positive');
  assert.equal(commandNumberRule('cylinder', 'r'), 'positive');
  assert.equal(commandNumberRule('cone', 'r'), 'positive');
  assert.equal(commandNumberRule('cone', 'rt'), 'nonnegative-mm');
  assert.equal(commandNumberRule('torus', 'R'), 'positive');
  assert.equal(commandNumberRule('torus', 'r'), 'positive');
  assert.equal(commandNumberRule('ellipsoid', 'rx'), 'positive');

  assert.equal(featureNumberInvalid(0, 'positive'), true);
  assert.equal(featureNumberInvalid(-3, 'positive'), true);
  assert.equal(featureNumberInvalid(10, 'positive'), false);

  const koTitle = studioT('ko', 'sphere.validation.positiveRadiusTitle');
  const koHint = studioT('ko', 'sphere.validation.positiveRadiusHint');
  const enTitle = studioT('en', 'sphere.validation.positiveRadiusTitle');
  assert.match(koTitle, /반지름.*0/);
  assert.match(koHint, /0 mm/);
  assert.match(enTitle, /Sphere radius.*0/i);
  assert.ok(featureNumberRange('positive', 'ko').includes('0'));
});

// ---------------------------------------------------------------------------
// #642: Sketch slot width <= 0 validation copy & transform panel rendering
// ---------------------------------------------------------------------------
test('#642: Sketch slot width validation keys exist in EN/KO and SketchTransformPanel renders slot controls', () => {
  assert.match(studioT('en', 'sketch.validation.slotWidthPositive'), /Slot width.*0/i);
  assert.match(studioT('ko', 'sketch.validation.slotWidthPositive'), /슬롯 너비.*0/);
  assert.match(studioT('en', 'sketch.validation.slotLengthPositive'), /Slot length.*0/i);
  assert.match(studioT('ko', 'sketch.validation.slotLengthPositive'), /슬롯 길이.*0/);

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(SketchTransformPanel, {
        sketch: {
          plane: 'xy',
          offset: 0,
          tool: 'select',
          shape: { kind: 'slot', a: [0, 0], b: [20, 0], r: 7 },
          done: [],
          activeOutlineIndex: 0,
        },
        selectedShapeIndices: [0],
        onUpdateSketch: () => {},
        onChangeSelection: () => {},
      }),
    ),
  );
  assert.match(html, /data-sketch-slot-params="true"/);
});

// ---------------------------------------------------------------------------
// #652 & #654: Standard Part (Spur gear) apply selects added body & triggers fit
// ---------------------------------------------------------------------------
test('#652 & #654: gear apply preserves added-body selection and resolves newly added gear index', () => {
  assert.equal(shouldClearSelectionAfterApply('gear'), false);
  assert.equal(shouldClearSelectionAfterApply('internal-gear'), false);
  assert.equal(shouldClearSelectionAfterApply('bevel-gear'), false);

  assert.equal(hasAddedOutputBody({ '0:solid': 'Gusset' }, { '0:solid': 'Gusset', '1:solid': 'Spur gear m2 z20' }), true);
  assert.equal(hasAddedOutputBody({ '0:solid': 'Gusset' }, { '0:solid': 'Gusset' }), false);

  const prevKeys = new Set(['0:solid']);
  const nextBodies = [{ key: '0:solid' }, { key: '1:solid' }];
  assert.equal(resolveAddedBodyIndex(prevKeys, nextBodies), 1);
  assert.equal(resolveAddedBodyIndex(new Set(['0:solid', '1:solid']), nextBodies), null);
});

// ---------------------------------------------------------------------------
// #694: Manufacture (Cost/DFM/LCA) & Render workspace fully localized in KO
// ---------------------------------------------------------------------------
test('#694: DfmUnifiedSection, ManufactureSustainabilityLcaSection, and RenderPanel render Korean copy in KO mode', () => {
  const doc = makeBoxDoc();

  const dfmHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(DfmUnifiedSection, {
        doc,
        bodies: [],
        material: 'aluminum-6061',
        quantity: 50,
      }),
    ),
  );
  assert.match(dfmHtml, /DFM 및 즉시 견적 \(6공정\)/);
  assert.match(dfmHtml, /CNC 3축/);
  assert.match(dfmHtml, /사출 성형/);
  assert.match(dfmHtml, /최소 살두께/);
  assert.match(dfmHtml, /수량별 즉시 견적/);
  assert.doesNotMatch(dfmHtml, /DFM &amp; INSTANT QUOTE \(6-PROCESS\)/);
  assert.doesNotMatch(dfmHtml, /CNC 3-Ax/);

  const lcaHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ManufactureSustainabilityLcaSection, {
        doc,
        initialMaterial: 'aluminum-6061',
        quantity: 50,
      }),
    ),
  );
  assert.match(lcaHtml, /ISO 14040 LCA 입력/);
  assert.match(lcaHtml, /소재 원료/);
  assert.match(lcaHtml, /탄소 발자국/);
  assert.match(lcaHtml, /단계별 CO₂e 비중/);
  assert.doesNotMatch(lcaHtml, /Material Feedstock/);
  assert.doesNotMatch(lcaHtml, /Cradle-to-Grave Impact/);

  const renderHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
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
        imageName: 'part.png',
      }),
    ),
  );
  assert.match(renderHtml, /렌더/);
  assert.match(renderHtml, /WebGPU가 필요합니다/);
  assert.match(renderHtml, /스튜디오 소프트/);
  assert.match(renderHtml, /따뜻함/);
  assert.match(renderHtml, /브러시드 알루미늄/);
  assert.doesNotMatch(renderHtml, /Rendering, image export and picking focus need WebGPU/);
});
