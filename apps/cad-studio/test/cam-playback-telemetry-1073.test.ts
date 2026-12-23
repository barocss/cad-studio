import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { CAM_PACKAGE_VERSION, type CamPackage, type Move, type SetupProgram } from '@barocss/cad-model/mfg';
import {
  buildCamPlaybackTelemetrySchedule,
  evaluateCamTelemetryAtProgress,
  formatCamDurationMmSs,
  type CamTelemetryMoveInput,
} from '../src/cam/camPlaybackTelemetry';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { CamPanel } from '../src/viewport/CamPanel';
import { CamPlaybackTelemetryBar } from '../src/viewport/CamPlaybackTelemetryBar';
import type { CamDisplay, CamRemoval } from '../src/viewport/camDisplay';
import { interpolateCamDisplayProgress, type CamState } from '../src/viewport/camPreview';

const EMPTY_REMOVAL: CamRemoval = {
  geometry: { positions: new Float32Array(0) },
  overcut: { positions: new Float32Array(0) },
  overcutVolume: 0,
  overcutCells: 0,
  cellPitch: 1,
  sampleSpacing: 0.5,
  nx: 10,
  ny: 10,
  removedVolume: 120,
  totalStockVolume: 1000,
  lateralUncertainty: 0.5,
};

function makeFixturePackage(moves: Move[]): CamPackage {
  const setup: SetupProgram = {
    setup: 'Top (+Z)',
    frame: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    axis: [0, 0, 1],
    safeZ: { value: 25, basis: 'estimate' },
    entry: { rampAngle: 3, basis: 'estimate', rule: 'helical' },
    moves,
    passes: [{ kind: 'pocket', feature: 'Pocket_1', from: 0, to: moves.length }],
  };
  return {
    banner: 'NOT FOR PRODUCTION',
    notForProduction: true,
    version: CAM_PACKAGE_VERSION,
    tool: {
      kind: 'flat',
      diameter: 6,
      cornerRadius: 0,
      fluteLength: 18,
      shankDiameter: 6,
      basis: { diameter: 'estimate', shape: 'estimate' },
    },
    stepover: 2.4,
    stepdown: 2.0,
    basis: 'test',
    stock: { kind: 'box', min: [0, 0, 0], max: [100, 80, 20] },
    setups: [setup],
    skipped: [],
  };
}

function makeDisplay(pkg: CamPackage, progress: number): CamDisplay {
  const setup = pkg.setups[0]!;
  const base: CamDisplay = {
    request: 1,
    packageKey: 1,
    package: pkg,
    setupIndex: 0,
    setup,
    progress: 0,
    position: [...setup.moves[0]!.a],
    removal: EMPTY_REMOVAL,
  };
  return interpolateCamDisplayProgress(base, progress);
}

test('Wave 73B (#1073): scrubbing rapid -> cut -> heavy-cut updates force, power, feed, elapsed & remaining time accurately', () => {
  const moves: CamTelemetryMoveInput[] = [
    // Move 0: Rapid 100 mm @ 10000 mm/min => 0.6 s
    { kind: 'rapid', a: [0, 0, 25], b: [100, 0, 25] },
    // Move 1: Light cut 60 mm @ 1200 mm/min => 3.0 s
    { kind: 'feed', a: [100, 0, 15], b: [160, 0, 15], feedRate: 1200, spindleRpm: 12000, axialDepthMM: 1.5, radialEngagementMM: 2.0 },
    // Move 2: Heavy cut 60 mm @ 3600 mm/min => 1.0 s (high load)
    { kind: 'feed', a: [160, 0, 15], b: [220, 0, 15], feedRate: 3600, spindleRpm: 6000, axialDepthMM: 8.0, radialEngagementMM: 6.0 },
  ];

  const schedule = buildCamPlaybackTelemetrySchedule(moves, {
    material: 'aluminum-6061',
    toolDiameterMM: 6,
    fluteCount: 3,
    toolOverhangMM: 30,
    maxPowerKw: 2.0,
    maxDeflectionMm: 0.03,
  });

  // Exact total time: 0.6 + 3.0 + 1.0 = 4.6 s
  assert.ok(Math.abs(schedule.totalEstimatedTimeS - 4.6) < 1e-9);

  // 1. Mid-rapid (progress01 = 1/6 -> halfway through move 0)
  const rapid = evaluateCamTelemetryAtProgress(schedule, 1 / 6);
  assert.equal(rapid.currentMoveKind, 'rapid');
  assert.equal(rapid.cuttingForceN, 0);
  assert.equal(rapid.cuttingPowerKw, 0);
  assert.equal(rapid.toolDeflectionMm, 0);
  assert.equal(rapid.powerWarning, false);
  assert.equal(rapid.deflectionWarning, false);
  assert.equal(rapid.feedMmPerMin, 10000);
  assert.ok(Math.abs(rapid.elapsedTimeS - 0.3) < 1e-9);
  assert.ok(Math.abs(rapid.remainingTimeS - 4.3) < 1e-9);
  assert.ok(Math.abs(rapid.elapsedTimeS + rapid.remainingTimeS - schedule.totalEstimatedTimeS) < 1e-12);

  // 2. Mid-cut (progress01 = 0.5 -> halfway through move 1)
  const lightCut = evaluateCamTelemetryAtProgress(schedule, 0.5);
  assert.equal(lightCut.currentMoveKind, 'cut');
  assert.ok(lightCut.cuttingForceN > 0);
  assert.ok(lightCut.cuttingPowerKw > 0);
  assert.ok(lightCut.toolDeflectionMm > 0);
  assert.equal(lightCut.feedMmPerMin, 1200);
  assert.equal(lightCut.spindleRpm, 12000);
  assert.ok(Math.abs(lightCut.elapsedTimeS - 2.1) < 1e-9);
  assert.ok(Math.abs(lightCut.remainingTimeS - 2.5) < 1e-9);
  assert.ok(Math.abs(lightCut.elapsedTimeS + lightCut.remainingTimeS - schedule.totalEstimatedTimeS) < 1e-12);

  // 3. Heavy cut (progress01 = 5/6 -> halfway through move 2)
  const heavyCut = evaluateCamTelemetryAtProgress(schedule, 5 / 6);
  assert.equal(heavyCut.currentMoveKind, 'cut');
  assert.ok(heavyCut.cuttingForceN > lightCut.cuttingForceN, 'heavy cut force must exceed light cut force');
  assert.ok(heavyCut.cuttingPowerKw > lightCut.cuttingPowerKw, 'heavy cut power must exceed light cut power');
  assert.ok(heavyCut.toolDeflectionMm > lightCut.toolDeflectionMm, 'heavy cut deflection must exceed light cut deflection');
  assert.equal(heavyCut.feedMmPerMin, 3600);
  assert.equal(heavyCut.spindleRpm, 6000);
  assert.ok(heavyCut.powerWarning || heavyCut.deflectionWarning, 'heavy cut must trigger overload warning');
  assert.ok(Math.abs(heavyCut.elapsedTimeS - 4.1) < 1e-9);
  assert.ok(Math.abs(heavyCut.remainingTimeS - 0.5) < 1e-9);
  assert.ok(Math.abs(heavyCut.elapsedTimeS + heavyCut.remainingTimeS - schedule.totalEstimatedTimeS) < 1e-12);

  // 4. End (progress01 = 1)
  const end = evaluateCamTelemetryAtProgress(schedule, 1);
  assert.ok(Math.abs(end.elapsedTimeS - 4.6) < 1e-9);
  assert.equal(end.remainingTimeS, 0);
  assert.equal(formatCamDurationMmSs(75), '01:15');
  assert.equal(formatCamDurationMmSs(-5), '00:00');
});

test('Wave 73B (#1073): assumption basis (material, tool diameter, flutes, feed, RPM) is explicitly surfaced', () => {
  const schedule = buildCamPlaybackTelemetrySchedule(
    [
      { kind: 'rapid', a: [0, 0, 20], b: [20, 0, 20] },
      { kind: 'feed', a: [20, 0, 10], b: [80, 0, 10] },
    ],
    {
      material: 'steel-1045',
      toolDiameterMM: 8,
      fluteCount: 4,
    },
  );

  const sample = evaluateCamTelemetryAtProgress(schedule, 0.75);
  assert.equal(sample.assumptions.material, 'steel-1045');
  assert.equal(sample.assumptions.toolDiameterMM, 8);
  assert.equal(sample.assumptions.fluteCount, 4);
  assert.equal(sample.feedIsAssumed, true);
  assert.equal(sample.spindleIsAssumed, true);
  assert.match(sample.assumptionSummary, /Carbon Steel 1045/);
  assert.match(sample.assumptionSummary, /Ø8 mm 4F/);
  assert.match(sample.assumptionSummary, /F450 mm\/min/);
  assert.match(sample.assumptionSummary, /S4500 RPM/);
});

test('Wave 73B (#1073): power & deflection overload triggers data-cam-telemetry-warning="true" in EN and KO SSR', () => {
  const schedule = buildCamPlaybackTelemetrySchedule(
    [
      { kind: 'rapid', a: [0, 0, 25], b: [30, 0, 25] },
      { kind: 'feed', a: [30, 0, 10], b: [130, 0, 10], feedRate: 4500, spindleRpm: 5000, axialDepthMM: 8, radialEngagementMM: 6 },
    ],
    {
      material: 'titanium-ti6al4v',
      toolDiameterMM: 6,
      toolOverhangMM: 40,
      maxPowerKw: 1.0,
      maxDeflectionMm: 0.015,
    },
  );

  const overloaded = evaluateCamTelemetryAtProgress(schedule, 0.75);
  assert.equal(overloaded.powerWarning, true);
  assert.equal(overloaded.deflectionWarning, true);
  assert.equal(overloaded.warning, true);

  const enHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'en' }, createElement(CamPlaybackTelemetryBar, { telemetry: overloaded })),
  );
  assert.match(enHtml, /data-cam-telemetry-bar="true"/);
  assert.match(enHtml, /data-cam-telemetry-warning="true"/);
  assert.match(enHtml, /data-cam-telemetry-warning-badge="true"/);
  assert.match(enHtml, /data-cam-telemetry-warning-banner="true"/);
  assert.match(enHtml, /data-cam-telemetry-assumptions="true"/);
  assert.match(enHtml, /Cutting Telemetry/);
  assert.match(enHtml, /Limit Warning/);
  assert.match(enHtml, /Titanium Ti-6Al-4V/);

  const koHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(CamPlaybackTelemetryBar, { telemetry: overloaded })),
  );
  assert.match(koHtml, /data-cam-telemetry-warning="true"/);
  assert.match(koHtml, /절삭 텔레메트리/);
  assert.match(koHtml, /한계 경고/);
  assert.match(koHtml, /기준:/);

  // Rapid segment renders with data-cam-telemetry-warning="false"
  const rapid = evaluateCamTelemetryAtProgress(schedule, 0.25);
  const rapidHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'en' }, createElement(CamPlaybackTelemetryBar, { telemetry: rapid })),
  );
  assert.match(rapidHtml, /data-cam-telemetry-warning="false"/);
  assert.doesNotMatch(rapidHtml, /data-cam-telemetry-warning-banner="true"/);
});

test('Wave 73B (#1073): CamPanel mounts CamPlaybackTelemetryBar live during SSR playback', () => {
  const pkg = makeFixturePackage([
    { kind: 'rapid', a: [0, 0, 25], b: [20, 0, 25] },
    { kind: 'feed', a: [20, 0, 15], b: [80, 0, 15] },
  ]);
  const display = makeDisplay(pkg, 1.5);
  const state: CamState = { stage: 'ready', display, package: pkg, count: 2 };

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(CamPanel, {
        options: { setup: 0, progress: 1.5, cellPitch: 1 },
        onOptions: () => {},
        state,
      }),
    ),
  );
  assert.match(html, /data-cam-telemetry-bar="true"/);
  assert.match(html, /data-cam-telemetry-kind="cut"/);
  assert.match(html, /data-cam-telemetry-assumptions="true"/);
});

test('Wave 73B (#1073): manufacture-cam.json EN/KO shards maintain 100% key/placeholder parity and stay < 40 KB', () => {
  const enPath = path.resolve(import.meta.dirname, '../src/i18n/locales/en/manufacture-cam.json');
  const koPath = path.resolve(import.meta.dirname, '../src/i18n/locales/ko/manufacture-cam.json');
  const enBytes = fs.statSync(enPath).size;
  const koBytes = fs.statSync(koPath).size;
  assert.ok(enBytes < 40_000, `en/manufacture-cam.json must stay < 40 KB, got ${enBytes}`);
  assert.ok(koBytes < 40_000, `ko/manufacture-cam.json must stay < 40 KB, got ${koBytes}`);

  const enJson = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const koJson = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(enJson).sort();
  const koKeys = Object.keys(koJson).sort();
  assert.deepEqual(enKeys, koKeys, 'EN and KO manufacture-cam.json keys must match 100%');

  const placeholdersOf = (s: string) => [...s.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(m => m[1]).sort();
  for (const key of enKeys) {
    assert.deepEqual(
      placeholdersOf(enJson[key]!),
      placeholdersOf(koJson[key]!),
      `Placeholder mismatch for key "${key}"`,
    );
  }
});
