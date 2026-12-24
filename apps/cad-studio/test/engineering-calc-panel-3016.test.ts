import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  AGMA_GEAR_MATERIAL_OPTIONS,
  BOLT_CLASS_OPTIONS,
  BOLT_THREAD_OPTIONS,
  CLAMPED_MATERIAL_PRESETS,
  HEATSINK_MATERIAL_OPTIONS,
  buildHeatSinkSweepSvg,
  checkHeatSinkFinOvercrowding,
  formatSafetyFactor,
  runAgmaGearCalculation,
  runBoltedJointCalculation,
  runHeatSinkCalculation,
  runHeatSinkOptimization,
} from '@barocss/studio-plugin-labs-cae-showcase/ui/engineeringCalcPanelModel';
import {
  Input as LabInput,
  clampLabNumericValue,
  evaluateLabNumericDraft,
} from '../../../packages/studio-plugin-labs-cae-showcase/src/ui/LabNumericDraftInput.tsx';
import {
  LabLocaleProvider,
  translateLabText,
} from '../../../packages/studio-plugin-labs-cae-showcase/src/ui/labI18n.ts';
import { EngineeringCalculatorsLabPanel } from '../../../packages/studio-plugin-labs-cae-showcase/src/ui/EngineeringCalculatorsLabPanel.tsx';
import { emptyDoc } from '@barocss/cad-model/doc';
import { t as translate } from '../src/i18n/studioI18n';

test('Engineering Calculators model evaluates VDI 2230 Bolted Joint & optimizes Thermal Heatsink fin count', () => {
  assert.ok(BOLT_THREAD_OPTIONS.includes('M8'));
  assert.ok(BOLT_CLASS_OPTIONS.includes('10.9'));
  assert.ok(CLAMPED_MATERIAL_PRESETS.length >= 4);
  assert.ok(HEATSINK_MATERIAL_OPTIONS.length >= 4);

  const bolt = runBoltedJointCalculation({
    thread: 'M8',
    propertyClass: '10.9',
    materialPresetId: 'steel',
    plateThicknessMM: 16,
    axialLoadN: 4000,
    shearLoadN: 1500,
    jointType: 'reusable',
  });
  assert.equal(bolt.passesAllChecks, true, JSON.stringify(bolt));
  assert.ok(bolt.tighteningTorqueNm > 20 && bolt.tighteningTorqueNm < 50);
  assert.ok(bolt.proofSafetyFactor > 1.0);
  assert.ok(bolt.separationSafetyFactor > 1.0);
  assert.equal(formatSafetyFactor(Infinity), '∞');
  assert.equal(formatSafetyFactor(2.345), '2.35×');

  const hsInput = {
    material: 'aluminum-6063' as const,
    baseWidthMM: 80,
    baseLengthMM: 80,
    baseThicknessMM: 5,
    finHeightMM: 25,
    finThicknessMM: 1.5,
    finCount: 8,
    convectionMode: 'forced' as const,
    airVelocityMPerS: 2.5,
    heatLoadW: 45,
    ambientTempC: 25,
  };
  const baseHs = runHeatSinkCalculation(hsInput);
  assert.ok(baseHs.thermalResistanceSA_CPerW > 0);
  assert.ok(baseHs.baseTempC > 25);

  const opt = runHeatSinkOptimization(hsInput);
  assert.ok(opt.optimalFinCount >= 4);
  assert.ok(opt.optimalResult.thermalResistanceSA_CPerW <= baseHs.thermalResistanceSA_CPerW + 1e-6);
  const svg = buildHeatSinkSweepSvg(opt);
  assert.ok(svg.startsWith('<svg ') && svg.includes('<polyline') && svg.includes('stroke-dasharray="3 2"'));

  // AGMA 2001-D04 Helical Gear Pair Rating
  assert.ok(AGMA_GEAR_MATERIAL_OPTIONS.length >= 6);
  const gear = runAgmaGearCalculation({
    normalModuleMM: 2.5,
    pinionTeeth: 20,
    gearTeeth: 48,
    faceWidthMM: 24,
    helixAngleDeg: 15,
    pinionRpm: 1500,
    transmittedPowerW: 4000,
    material: 'carburized-steel-grade1',
  });
  assert.equal(gear.isHelical, true);
  assert.ok(gear.centerDistanceMM > 85 && gear.centerDistanceMM < 92);
  assert.ok(gear.pinionBendingSafetyFactor > 1.2);
  assert.ok(gear.pinionContactSafetyFactor > 1.0);
  assert.ok(gear.ratedPowerW > 4000);
});

test('LabNumericDraftInput prevents digit concatenation (-10, -50, 550, 900) and enforces [min, max] bounds', () => {
  // Partial / negative / empty drafts must remain invalid without mutating or concatenating
  const emptyRes = evaluateLabNumericDraft('', { min: 15 }, 40);
  assert.equal(emptyRes.valid, false);
  assert.equal(emptyRes.reason, 'empty');
  assert.equal(emptyRes.clamped, 40);

  const minusRes = evaluateLabNumericDraft('-', { min: 15 }, 40);
  assert.equal(minusRes.valid, false);
  assert.equal(minusRes.reason, 'empty');

  const neg10Res = evaluateLabNumericDraft('-10', { min: 15 }, 40);
  assert.equal(neg10Res.valid, false);
  assert.equal(neg10Res.reason, 'below-min');
  assert.equal(neg10Res.clamped, 15);

  const neg50Res = evaluateLabNumericDraft('-50', { min: 10 }, 1000);
  assert.equal(neg50Res.valid, false);
  assert.equal(neg50Res.reason, 'below-min');
  assert.equal(neg50Res.clamped, 10);

  // Upper bounds (Durometer <= 85/100, Cone alpha <= 90)
  const durometerOver = evaluateLabNumericDraft('550', { min: 30, max: 85 }, 55);
  assert.equal(durometerOver.valid, false);
  assert.equal(durometerOver.reason, 'above-max');
  assert.equal(durometerOver.clamped, 85);

  const coneOver = evaluateLabNumericDraft('900', { min: 8, max: 90 }, 90);
  assert.equal(coneOver.valid, false);
  assert.equal(coneOver.reason, 'above-max');
  assert.equal(coneOver.clamped, 90);

  // Non-finite guard
  const nanRes = evaluateLabNumericDraft('NaN', { min: 1, max: 100 }, 20);
  assert.equal(nanRes.valid, false);
  assert.equal(nanRes.reason, 'non-finite');
  assert.equal(nanRes.clamped, 20);
  assert.equal(clampLabNumericValue(120, { min: 0, max: 90 }), 90);

  // SSR render uses buffered text/decimal input rather than raw snapping type="number"
  const html = renderToStaticMarkup(
    createElement(LabInput, { type: 'number', min: '8', max: '90', value: 45, onChange: () => {} }),
  );
  assert.match(html, /type="text"/);
  assert.match(html, /inputMode="decimal"|inputmode="decimal"/);
  assert.match(html, /data-lab-numeric-input="true"/);
  assert.match(html, /data-min="8"/);
  assert.match(html, /data-max="90"/);
});

test('Heatsink fin overcrowding check detects blocked airflow channel (Width 20mm, 20 fins)', () => {
  const blocked = checkHeatSinkFinOvercrowding({
    material: 'aluminum-6063',
    baseWidthMM: 20,
    baseLengthMM: 80,
    baseThicknessMM: 5,
    finHeightMM: 25,
    finThicknessMM: 1.5,
    finCount: 20,
    convectionMode: 'forced',
    airVelocityMPerS: 2.5,
    heatLoadW: 45,
    ambientTempC: 25,
  });
  assert.equal(blocked.overcrowded, true);
  assert.equal(blocked.totalFinThicknessMM, 30);
  assert.ok(blocked.finSpacingMM <= 0);
  assert.ok(blocked.maxFeasibleFins <= 13);

  const ok = checkHeatSinkFinOvercrowding({
    material: 'aluminum-6063',
    baseWidthMM: 80,
    baseLengthMM: 80,
    baseThicknessMM: 5,
    finHeightMM: 25,
    finThicknessMM: 1.5,
    finCount: 12,
    convectionMode: 'forced',
    airVelocityMPerS: 2.5,
    heatLoadW: 45,
    ambientTempC: 25,
  });
  assert.equal(ok.overcrowded, false);
  assert.ok(ok.finSpacingMM > 0);
});

test('Engineering Labs KO localization translates calculators, dropdowns, tabs, and headers', () => {
  const koT = (key: string, vars?: Record<string, string | number>) =>
    translate('ko', key as Parameters<typeof translate>[1], vars);
  const html = renderToStaticMarkup(
    createElement(
      LabLocaleProvider,
      { t: koT },
      createElement(EngineeringCalculatorsLabPanel, {
        doc: emptyDoc(),
        onCommit: () => true,
        t: koT,
      }),
    ),
  );
  assert.ok(html.includes('볼트'), 'Bolt tab should render in Korean');
  assert.ok(html.includes('방열판'), 'Heatsink tab should render in Korean');
  assert.ok(html.includes('기어'), 'Gear tab should render in Korean');
  assert.ok(html.includes('베어링'), 'Bearing tab should render in Korean');
  assert.ok(html.includes('탄소강 (207 GPa)'), 'Clamped material dropdown should render in Korean');
  assert.equal(html.includes('Carbon Steel (207 GPa)'), false);

  assert.equal(translateLabText('Forced Airflow', 'ko'), '강제 대류');
  assert.equal(translateLabText('Natural Convection', 'ko'), '자연 대류');
  assert.equal(translateLabText('Contact Pressure, Torque & Oven Temp', 'ko'), '접촉 압력, 전달 토크 및 가열 온도');
  assert.equal(translateLabText('39:1 · OK', 'ko'), '39:1 · 정상');
});
