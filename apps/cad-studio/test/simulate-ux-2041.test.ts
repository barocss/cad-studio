import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  parsePositiveForceInput,
  resolveSimulateDisabledTooltips,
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
  assert.match(twinHtml, /grid-template-columns:1fr 96px/);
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
