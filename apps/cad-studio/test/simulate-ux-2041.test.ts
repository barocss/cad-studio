import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  parsePositiveForceInput,
  resolveSimulateDisabledTooltips,
  resolveSimulationInvalidationOnPatch,
  SimulateWorkspacePanel,
} from '../src/ui/SimulateWorkspacePanel.tsx';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext.tsx';
import { t as studioT } from '../src/i18n/studioI18n.ts';

test('#2041 SimulateWorkspacePanel renders non-wrapping Digital Twin protocol and strategy badges and editable Force input', () => {
  const doc = rectanglePart(64, 32, 12);
  const res = evaluateDoc(doc, 1, 8, false);
  assert.ok(res.ok);

  const twinHtml = renderToStaticMarkup(createElement(SimulateWorkspacePanel, {
    doc: {
      ...doc,
      simulation: {
        material: 'aluminum-6061',
        fixedFaces: [],
        loads: [],
        telemetryBindings: [{
          id: 'twin-1',
          label: 'Hub Vibration',
          protocol: 'opcua',
          topic: 'ns=2;s=Spindle.VibRMS',
          unit: '°C',
          target: { bodyKey: 'b1', face: 'n1.top', centroid: [32, 16, 12], normal: [0, 0, 1] },
          minValue: 25,
          maxValue: 95,
          warningThreshold: 70,
          criticalThreshold: 84,
        }],
      },
    },
    bodies: res.bodies,
    selectedFaces: [],
    mode: 'twin',
    onMode: () => {},
    outcome: null,
    digitalTwinSession: {
      frames: [{
        elapsedSec: 1.0,
        maxTempC: 56.6,
        hasAnomaly: false,
        channels: [{ channelId: 'twin-1', value: 56.6, unit: '°C', severity: 'normal', colorHex: '#4ade80' }],
        scalarMap: null,
      }],
      anchorResolutions: [{ id: 'twin-1', strategy: 'exact-id', resolved: true, bodyKey: 'b1', faceName: 'n1.top' }],
      packetsIngested: 42,
      anomalyCount: 0,
      sparklinePoints: '8,40 292,20',
    } as never,
    twinReplayIndex: 0,
    onTwinReplayIndex: () => {},
    overlayEnabled: true,
    onOverlayEnabled: () => {},
    onCommitStudy: () => {},
    onSolve: () => {},
    onClearResults: () => {},
  }));

  assert.match(twinHtml, /whitespace-nowrap shrink-0[^>]*>exact-id/);
  assert.match(twinHtml, /grid-cols-2/);
  assert.match(twinHtml, /aria-label="Telemetry protocol"/);
});

test('#977 Simulate negative/zero load input validation, disabled tooltips, and collapsed advanced solver', () => {
  // 1. Negative, zero, empty, and non-numeric inputs are rejected cleanly without corrupting prior digits
  for (const bad of ['-100', '0', '-0.5', '', '   ', 'abc', 'NaN', 'Infinity']) {
    const parsed = parsePositiveForceInput(bad);
    assert.equal(parsed.valid, false, `Expected "${bad}" to be invalid`);
    if (!parsed.valid) assert.equal(parsed.errorKey, 'simulate.error.invalidForce');
  }
  const ok1 = parsePositiveForceInput('250');
  assert.deepEqual(ok1, { valid: true, value: 250 });
  const ok2 = parsePositiveForceInput('12.5');
  assert.deepEqual(ok2, { valid: true, value: 12.5 });

  // 2. Disabled button reason tooltips cover every missing prerequisite
  assert.deepEqual(
    resolveSimulateDisabledTooltips({
      hasMesh: true,
      hasPickedFace: false,
      validDraftForce: true,
      fixedCount: 0,
      loadCount: 0,
      gravity: false,
    }),
    {
      addFixedKey: 'simulate.tooltip.pickFaceForFixed',
      addLoadKey: 'simulate.tooltip.pickFaceForLoad',
      solveKey: 'simulate.tooltip.solveNeedBoth',
    },
  );
  assert.deepEqual(
    resolveSimulateDisabledTooltips({
      hasMesh: true,
      hasPickedFace: true,
      validDraftForce: false,
      fixedCount: 1,
      loadCount: 0,
      gravity: false,
    }),
    {
      addFixedKey: null,
      addLoadKey: 'simulate.error.invalidForce',
      solveKey: 'simulate.tooltip.solveNeedLoad',
    },
  );
  assert.deepEqual(
    resolveSimulateDisabledTooltips({
      hasMesh: true,
      hasPickedFace: true,
      validDraftForce: true,
      fixedCount: 1,
      loadCount: 1,
      gravity: false,
    }),
    { addFixedKey: null, addLoadKey: null, solveKey: null },
  );

  // 3. Rendered FEA panel in Korean includes localized tooltips, widened load input, and collapsed advanced solver
  const doc = rectanglePart(64, 32, 12);
  const res = evaluateDoc(doc, 1, 8, false);
  assert.ok(res.ok);

  const feaHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(SimulateWorkspacePanel, {
        doc: {
          ...doc,
          simulation: {
            material: 'aluminum-6061',
            fixedFaces: [],
            loads: [{
              id: 'load-1',
              target: { bodyKey: 'b1', face: 'n1.top', centroid: [32, 16, 12], normal: [0, 0, 1] },
              magnitudeN: 250,
              direction: '-z',
            }],
          },
        },
        bodies: res.bodies,
        selectedFaces: [],
        mode: 'fea',
        onMode: () => {},
        outcome: null,
        digitalTwinSession: null,
        twinReplayIndex: 0,
        onTwinReplayIndex: () => {},
        overlayEnabled: false,
        onOverlayEnabled: () => {},
        onCommitStudy: () => {},
        onSolve: () => {},
        onClearResults: () => {},
      }),
    ),
  );

  assert.ok(feaHtmlKo.includes(studioT('ko', 'simulate.tooltip.pickFaceForFixed')));
  assert.ok(feaHtmlKo.includes(studioT('ko', 'simulate.tooltip.pickFaceForLoad')));
  assert.ok(feaHtmlKo.includes(studioT('ko', 'simulate.tooltip.solveNeedFixed')));
  assert.match(feaHtmlKo, /w-24 text-right font-mono/);
  assert.match(feaHtmlKo, /inputMode="decimal"/i);
  assert.match(feaHtmlKo, /data-simulate-advanced-disclosure="true"/);
  assert.doesNotMatch(feaHtmlKo, /data-simulate-advanced-disclosure="true"[^>]*open/);
  assert.ok(feaHtmlKo.includes(studioT('ko', 'simulate.advancedSolverTitle')));
});

test('#1901 FEA panel prevents false reset banner before first solve, surfaces top-of-panel solve error, and localizes Yield/SF/STALE in KO', () => {
  // 1. Adding first load before any valid FEA solve (outcome=null or outcome={ok:false}) must NOT emit an invalidation banner
  const loadPatch = {
    loads: [{
      id: 'load-1',
      target: { bodyKey: 'b1', face: 'n1.top', centroid: [32, 16, 12] as [number, number, number], normal: [0, 0, 1] as [number, number, number] },
      magnitudeN: 100,
      direction: '-z' as const,
    }],
  };
  assert.equal(resolveSimulationInvalidationOnPatch(loadPatch, null), null);
  assert.equal(
    resolveSimulationInvalidationOnPatch(loadPatch, { ok: false, message: 'No load', errorKey: 'simulate.error.noLoadOrGravity' }),
    null,
  );
  assert.equal(
    resolveSimulationInvalidationOnPatch(loadPatch, { ok: true } as never),
    'load',
  );

  // 2. Unconstrained solve error renders at top of FEA panel (above Material section) and KO localizes Yield & SF
  const doc = rectanglePart(100, 20, 10);
  const res = evaluateDoc(doc, 1, 8, false);
  assert.ok(res.ok);

  const errHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(SimulateWorkspacePanel, {
        doc: {
          ...doc,
          simulation: {
            material: 'aluminum-6061',
            fixedFaces: [],
            loads: [],
          },
        },
        bodies: res.bodies,
        selectedFaces: [],
        mode: 'fea',
        onMode: () => {},
        outcome: { ok: false, message: 'Add load', errorKey: 'simulate.error.noFixedSupport' },
        digitalTwinSession: null,
        twinReplayIndex: 0,
        onTwinReplayIndex: () => {},
        overlayEnabled: false,
        onOverlayEnabled: () => {},
        onCommitStudy: () => {},
        onSolve: () => {},
        onClearResults: () => {},
      }),
    ),
  );

  const topErrIdx = errHtmlKo.indexOf('data-simulate-solve-error="true"');
  const materialIdx = errHtmlKo.indexOf(studioT('ko', 'simulate.materialStudyTitle'));
  assert.ok(topErrIdx > 0 && materialIdx > topErrIdx, 'Validation error banner must appear above the Material section (above the fold)');
  assert.ok(errHtmlKo.includes(studioT('ko', 'simulate.error.noFixedSupport')));
  assert.ok(errHtmlKo.includes('항복강도 = 276 MPa'), 'Material summary Yield must be localized in KO');
  assert.ok(!errHtmlKo.includes('Yield ='), 'Raw English Yield label must not appear in KO FEA panel');
  assert.ok(!errHtmlKo.includes('data-simulate-invalidated-notice='), 'No false previous-results-cleared banner before any valid solve');
  assert.equal(studioT('ko', 'simulate.probe.sfUnit'), '안전율');
  assert.equal(studioT('ko', 'freshness.badge.stale', { inputs: '형상' }), '만료됨 · 형상 변경됨');

  // #1998: Target safety factor uses bounded draft input with explicit inline error (no silent 2->20 / 999999)
  assert.ok(errHtmlKo.includes('data-simulate-target-sf-input="true"'));
  assert.equal(studioT('ko', 'simulate.error.invalidTargetSf'), '목표 안전계수는 1 이상 10 이하의 숫자여야 합니다.');
  assert.equal(studioT('en', 'simulate.error.invalidTargetSf'), 'Target safety factor must be between 1 and 10.');
});

test('#1998 / #2032: pressure validation order, BC error reset, static-only FEA overlay, and non-sheet forming warning', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const simSrc = fs.readFileSync(path.join(process.cwd(), 'src/ui/SimulateWorkspacePanel.tsx'), 'utf8');
  const pressureFnIdx = simSrc.indexOf('const applyPressureAsForce = () => {');
  assert.ok(pressureFnIdx > 0);
  const pressureFnBody = simSrc.slice(pressureFnIdx, pressureFnIdx + 450);
  assert.ok(
    pressureFnBody.indexOf("setBcValidationError('simulate.error.invalidPressure')") < pressureFnBody.indexOf("setBcValidationError('simulate.error.selectFaceFirst')"),
    'Negative/invalid pressure must be rejected BEFORE checking whether a face is selected',
  );
  assert.ok(simSrc.includes('[study.fixedFaces, study.loads]'), 'BC error must clear when Undo/Redo or Auto-Setup changes study BCs');

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(
    appSrc.includes("c.simulationMode === 'fea' && c.advancedStudy === 'static'"),
    'Static FEA 3D load/support arrows must hide when viewing Modal/Buckling/Thermal tabs',
  );

  const formingSrc = fs.readFileSync(path.join(process.cwd(), 'src/ui/SeesawBendingSection.tsx'), 'utf8');
  assert.ok(formingSrc.includes('data-forming-non-sheet-warning="true"'), 'SeesawBendingSection must warn on non-sheet documents');
  assert.ok(formingSrc.includes("tone=\"warn\""), 'Non-sheet warning must use StatusBanner warn tone');
  assert.ok(formingSrc.includes("break-keep text-[12px] font-semibold leading-tight"), 'Forming chart header must prevent Korean orphan syllable wrapping');
});

test('#1998: Target SF & Pressure strict validators, face-pick stale-error clearing, cached overlay maps, and displacement z-fighting bias', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { parseTargetSafetyFactorInput, parsePositivePressureInput, resolveActiveFeaFieldBounds } = await import('../src/ui/SimulateWorkspacePanel');

  // 1. Target Safety Factor strictly accepts [1, 10] and rejects 0, -1, 20, 999999, NaN
  assert.equal(parseTargetSafetyFactorInput('2').valid, true);
  assert.equal(parseTargetSafetyFactorInput('1').valid, true);
  assert.equal(parseTargetSafetyFactorInput('10').valid, true);
  for (const bad of ['', '0', '-1', '0.5', '10.1', '20', '999999', 'NaN', 'abc']) {
    const res = parseTargetSafetyFactorInput(bad);
    assert.equal(res.valid, false, `Target SF "${bad}" must be rejected`);
    if (!res.valid) assert.equal(res.errorKey, 'simulate.error.invalidTargetSf');
  }

  // 2. Pressure strictly accepts (0, 1_000_000] and rejects -1, 0, 1e9, NaN
  assert.equal(parsePositivePressureInput('2.5').valid, true);
  for (const bad of ['', '0', '-1', '-0.1', '1000001', 'NaN', 'abc']) {
    const res = parsePositivePressureInput(bad);
    assert.equal(res.valid, false, `Pressure "${bad}" must be rejected`);
    if (!res.valid) assert.equal(res.errorKey, 'simulate.error.invalidPressure');
  }

  // 2b. Instant displayField switch updates activeFieldBounds from scalarMapsByField (not stuck on Von Mises)
  const mockOutcome = {
    ok: true,
    targetSafetyFactor: 2.0,
    fea: { maxDisplacementMM: 0.215, maxVonMisesMPa: 38.83 },
    scalarMaps: [{ range: [0, 38.83] }],
    scalarMapsByField: {
      vonMises: [{ range: [0, 38.83] }],
      displacement: [{ range: [0, 0.215] }],
      safetyFactor: [{ range: [0, 6.0] }],
    },
  } as unknown as import('../src/viewport/simulationFea').StudioSimulationOutcome;
  assert.deepEqual(resolveActiveFeaFieldBounds(mockOutcome, 'vonMises'), [0, 38.83]);
  assert.deepEqual(resolveActiveFeaFieldBounds(mockOutcome, 'displacement'), [0, 0.215]);
  assert.deepEqual(resolveActiveFeaFieldBounds(mockOutcome, 'safetyFactor'), [0, 6.0]);

  // 3. SimulateWorkspacePanel uses type="text" (no browser native English tooltip), clears selectFaceFirst on face pick,
  //    localizes aria-labels, and reuses scalarMapsByField on overlay switch
  const simSrc = fs.readFileSync(path.join(process.cwd(), 'src/ui/SimulateWorkspacePanel.tsx'), 'utf8');
  assert.ok(simSrc.includes("if (picked && bcValidationError === 'simulate.error.selectFaceFirst')"));
  assert.ok(simSrc.includes("data-simulate-pressure-input=\"true\""));
  assert.ok(simSrc.includes("load.direction.toUpperCase()"));
  assert.ok(simSrc.includes("outcome.scalarMapsByField"));
  assert.doesNotMatch(simSrc, /aria-label=\{`Remove fixed support/);
  assert.doesNotMatch(simSrc, /aria-label=\{`Load magnitude for/);

  // 4. CPU & WebGPU renderers apply normal/depth bias and suppress undeformed base edges over deformed FEA overlay
  const cpuRastSrc = fs.readFileSync(path.join(process.cwd(), 'src/viewport/cpu/cpuRasterizer.ts'), 'utf8');
  assert.ok(cpuRastSrc.includes('normalBiasMm') && cpuRastSrc.includes('hasDeformedScalarOverlay'));
  const gpuRendSrc = fs.readFileSync(path.join(process.cwd(), 'src/viewport/gpuRenderer.ts'), 'utf8');
  assert.ok(gpuRendSrc.includes('suppressForDeformedFea'));
});
