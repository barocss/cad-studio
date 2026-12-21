import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { CAM_PACKAGE_VERSION, type CamPackage, type Move, type SetupProgram } from '@barocss/cad-model/mfg';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { CamPanel } from '../src/viewport/CamPanel';
import type { CamDisplay, CamRemoval } from '../src/viewport/camDisplay';
import { interpolateCamDisplayProgress, type CamState } from '../src/viewport/camPreview';
import { computeCamPlaybackReadout } from '../src/viewport/camReadout';
import { stepCamPlayback } from '../src/cam/camPlayback';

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

function makeFixturePackage(moves: Move[], extraSetup?: Record<string, unknown>, extraPkg?: Record<string, unknown>): CamPackage {
  const setup: SetupProgram = {
    setup: 'Top (+Z)',
    frame: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    axis: [0, 0, 1],
    safeZ: { value: 25, basis: 'estimate' },
    entry: { rampAngle: 3, basis: 'estimate', rule: 'helical' },
    moves,
    passes: [{ kind: 'pocket', feature: 'Pocket_1', from: 0, to: moves.length }],
    ...(extraSetup ?? {}),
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
    stepdown: 3,
    basis: 'test',
    stock: { kind: 'box', min: [0, 0, 0], max: [100, 80, 20] },
    setups: [setup],
    skipped: [],
    ...(extraPkg ?? {}),
  };
}

function makeDisplay(pkg: CamPackage, progress: number, extraDisplay?: Record<string, unknown>): CamDisplay {
  const setup = pkg.setups[0];
  const base: CamDisplay = {
    request: 1,
    packageKey: 1,
    package: pkg,
    setupIndex: 0,
    setup,
    progress: 0,
    position: [...setup.moves[0].a],
    removal: EMPTY_REMOVAL,
    ...(extraDisplay ?? {}),
  };
  return interpolateCamDisplayProgress(base, progress);
}

test('Wave 15 (#1124): exact XYZ position, DTG, and 5-axis rotary pose track start, scrub, pause, and single-step advance in lockstep', () => {
  const moves: Move[] = [
    { kind: 'rapid', a: [0, 0, 25], b: [10, 20, 25] },
    {
      kind: 'plunge',
      a: [10, 20, 25],
      b: [10, 20, 15],
    },
    Object.assign(
      { kind: 'feed' as const, a: [10, 20, 15] as [number, number, number], b: [40, 60, 15] as [number, number, number] },
      {
        rotaryStart: { a: 0, c: 0 },
        rotaryEnd: { a: 30, c: 90 },
        axis: [0, 0.5, 0.866] as [number, number, number],
      },
    ),
    { kind: 'retract', a: [40, 60, 15], b: [40, 60, 25] },
  ];
  const pkg = makeFixturePackage(moves);

  // 1. Start (progress = 0): rapid move 1/4, 3-axis (rotaryPose === null)
  const dStart = makeDisplay(pkg, 0);
  const rStart = computeCamPlaybackReadout(pkg, dStart);
  assert.ok(rStart);
  assert.equal(rStart.moveIndex, 0);
  assert.equal(rStart.moveNumber, 1);
  assert.equal(rStart.totalMoves, 4);
  assert.equal(rStart.moveKind, 'rapid');
  assert.equal(rStart.modal.motionMode, 'G0');
  assert.deepEqual(rStart.position, { x: 0, y: 0, z: 25 });
  assert.deepEqual(rStart.dtg, { dx: 10, dy: 20, dz: 0, total: Math.hypot(10, 20, 0) });
  assert.equal(rStart.rotaryPose, null);

  // 2. Single-step advance (+1) from start -> move 2/4 (plunge)
  const stepped1 = stepCamPlayback(
    { totalMoves: moves.length, currentIndex: 0, playing: true, speed: 1, loop: false },
    1,
  );
  assert.equal(stepped1.playing, false, 'stepping pauses playback');
  const dStep1 = interpolateCamDisplayProgress(dStart, stepped1.currentIndex);
  const rStep1 = computeCamPlaybackReadout(pkg, dStep1);
  assert.ok(rStep1);
  assert.equal(rStep1.moveIndex, 1);
  assert.equal(rStep1.moveNumber, 2);
  assert.equal(rStep1.moveKind, 'plunge');
  assert.equal(rStep1.modal.motionMode, 'G1');
  assert.deepEqual(rStep1.position, { x: 10, y: 20, z: 25 });
  assert.deepEqual(rStep1.dtg, { dx: 0, dy: 0, dz: -10, total: 10 });

  // 3. Mid-move scrub (progress = 2.5) on 5-axis cut move 3/4 -> exact halfway XYZ, DTG, and interpolated A/C rotary pose!
  const dMidCut = interpolateCamDisplayProgress(dStep1, 2.5);
  const rMidCut = computeCamPlaybackReadout(pkg, dMidCut);
  assert.ok(rMidCut);
  assert.equal(rMidCut.moveIndex, 2);
  assert.equal(rMidCut.moveNumber, 3);
  assert.equal(rMidCut.moveKind, 'cut');
  assert.deepEqual(rMidCut.position, { x: 25, y: 40, z: 15 });
  assert.deepEqual(rMidCut.dtg, { dx: 15, dy: 20, dz: 0, total: 25 });
  assert.deepEqual(rMidCut.rotaryPose, { a: 15, b: null, c: 45, i: 0, j: 0.5, k: 0.866 });

  // 4. End (progress = 4): retract move 4/4 finished -> DTG is strictly 0
  const dEnd = interpolateCamDisplayProgress(dMidCut, 4);
  const rEnd = computeCamPlaybackReadout(pkg, dEnd);
  assert.ok(rEnd);
  assert.equal(rEnd.moveIndex, 3);
  assert.equal(rEnd.moveNumber, 4);
  assert.equal(rEnd.moveKind, 'retract');
  assert.deepEqual(rEnd.position, { x: 40, y: 60, z: 25 });
  assert.deepEqual(rEnd.dtg, { dx: 0, dy: 0, dz: 0, total: 0 });
});

test('Wave 15 (#1124): undeclared modal & machine fields stay strictly null (never fabricated) and render localized Undeclared/None', () => {
  const pkg = makeFixturePackage([
    { kind: 'rapid', a: [0, 0, 10], b: [5, 5, 10] },
    { kind: 'feed', a: [5, 5, 10], b: [25, 5, 10] },
  ]);
  const display = makeDisplay(pkg, 1.25);
  const readout = computeCamPlaybackReadout(pkg, display);
  assert.ok(readout);

  // Never fabricate undeclared modal fields!
  assert.equal(readout.modal.motionMode, 'G1');
  assert.equal(readout.modal.plane, null);
  assert.equal(readout.modal.distanceMode, null);
  assert.equal(readout.modal.wcs, null);
  assert.equal(readout.modal.lengthComp, null);
  assert.equal(readout.modal.diameterComp, null);

  // Never fabricate undeclared feed/spindle/tool/offsets!
  assert.equal(readout.machine.feedRate, null);
  assert.equal(readout.machine.spindleRpm, null);
  assert.equal(readout.machine.toolNumber, null);
  assert.equal(readout.machine.lengthOffsetNumber, null);
  assert.equal(readout.machine.diameterOffsetNumber, null);

  const state: CamState = { stage: 'ready', display, package: pkg, count: 2 };
  const htmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(CamPanel, {
        options: { setup: 0, progress: 1.25, cellPitch: 1 },
        onOptions() {},
        state,
      }),
    ),
  );
  assert.match(htmlKo, /data-cam-readout="true"/);
  assert.match(htmlKo, /블록 2 \/ 2/);
  assert.match(htmlKo, /절삭/);
  assert.match(htmlKo, /미선언/);
  assert.match(htmlKo, /없음/);
  assert.doesNotMatch(htmlKo, /G54/);
  assert.doesNotMatch(htmlKo, /G17/);
  assert.doesNotMatch(htmlKo, /G90/);
  assert.doesNotMatch(htmlKo, /G43/);

  const htmlEn = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(CamPanel, {
        options: { setup: 0, progress: 1.25, cellPitch: 1 },
        onOptions() {},
        state,
      }),
    ),
  );
  assert.match(htmlEn, /data-cam-readout="true"/);
  assert.match(htmlEn, /Block 2 \/ 2/);
  assert.match(htmlEn, /Undeclared/);
  assert.match(htmlEn, /None/);
  assert.doesNotMatch(htmlEn, /G54/);
});

test('Wave 15 (#1124): declared modal, tool, and G-code fields compute and render accurately without leaking backward', () => {
  const moves: Move[] = [
    Object.assign(
      { kind: 'rapid' as const, a: [0, 0, 25] as [number, number, number], b: [10, 10, 25] as [number, number, number] },
      { gcode: 'N10 G90 G17 G54 T2 M6' },
    ),
    Object.assign(
      { kind: 'feed' as const, a: [10, 10, 25] as [number, number, number], b: [50, 10, 15] as [number, number, number] },
      { gcode: 'N20 G1 G43 H2 G41 D2 F600 S12000' },
    ),
    { kind: 'feed', a: [50, 10, 15], b: [50, 40, 15] },
  ];
  const pkg = makeFixturePackage(moves);

  // Move 0: G43/H2/F600 from move 1 must NOT leak backward!
  const r0 = computeCamPlaybackReadout(pkg, makeDisplay(pkg, 0));
  assert.ok(r0);
  assert.equal(r0.blockLabel, 'N10 G90 G17 G54 T2 M6');
  assert.equal(r0.modal.wcs, 'G54');
  assert.equal(r0.modal.plane, 'G17');
  assert.equal(r0.modal.distanceMode, 'G90');
  assert.equal(r0.modal.lengthComp, null);
  assert.equal(r0.machine.toolNumber, 'T2');
  assert.equal(r0.machine.feedRate, null);

  // Move 2: modal state from moves 0 & 1 persists forward accurately
  const d2 = makeDisplay(pkg, 2.5);
  const r2 = computeCamPlaybackReadout(pkg, d2);
  assert.ok(r2);
  assert.equal(r2.modal.motionMode, 'G1');
  assert.equal(r2.modal.plane, 'G17');
  assert.equal(r2.modal.distanceMode, 'G90');
  assert.equal(r2.modal.wcs, 'G54');
  assert.equal(r2.modal.lengthComp, 'G43');
  assert.equal(r2.modal.diameterComp, 'G41');
  assert.equal(r2.machine.feedRate, 600);
  assert.equal(r2.machine.spindleRpm, 12000);
  assert.equal(r2.machine.toolNumber, 'T2');
  assert.equal(r2.machine.lengthOffsetNumber, 'H2');
  assert.equal(r2.machine.diameterOffsetNumber, 'D2');

  const state: CamState = { stage: 'ready', display: d2, package: pkg, count: 3 };
  const htmlEn = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(CamPanel, {
        options: { setup: 0, progress: 2.5, cellPitch: 1 },
        onOptions() {},
        state,
      }),
    ),
  );
  assert.match(htmlEn, /G54/);
  assert.match(htmlEn, /G17/);
  assert.match(htmlEn, /G90/);
  assert.match(htmlEn, /G43/);
  assert.match(htmlEn, /G41/);
  assert.match(htmlEn, /600 mm\/min/);
  assert.match(htmlEn, /12000 RPM/);
  assert.match(htmlEn, /T2/);
  assert.match(htmlEn, /H2 \/ D2/);
});

test('Wave 15 (#1124): mfg-export.json keeps 100% EN/KO key parity and stays under 40 KB', () => {
  const enPath = path.resolve(process.cwd(), 'src/i18n/locales/en/mfg-export.json');
  const koPath = path.resolve(process.cwd(), 'src/i18n/locales/ko/mfg-export.json');
  const enRaw = fs.readFileSync(enPath, 'utf8');
  const koRaw = fs.readFileSync(koPath, 'utf8');
  assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40 * 1024, `en/mfg-export.json must be < 40 KB (got ${Buffer.byteLength(enRaw, 'utf8')})`);
  assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40 * 1024, `ko/mfg-export.json must be < 40 KB (got ${Buffer.byteLength(koRaw, 'utf8')})`);
  const enObj = JSON.parse(enRaw) as Record<string, string>;
  const koObj = JSON.parse(koRaw) as Record<string, string>;
  assert.deepEqual(Object.keys(enObj).sort(), Object.keys(koObj).sort());
});
