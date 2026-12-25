import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext.tsx';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT, type StudioLocale } from '../src/i18n/studioI18n.ts';
import {
  buildDynamicsViewportTransforms,
  clampDynamicsCursor,
  isContactActiveAtTime,
  jumpToDynamicsEvent,
  resolveDynamicsTargetBodies,
  runAssemblyDynamicsSimulation,
  sampleDynamicsFrameAt,
  stepDynamicsPlaybackState,
  toggleDynamicsPlaybackState,
} from '../src/ui/dynamicsPlaybackModel.ts';
import { SimulateWorkspacePanel } from '../src/ui/SimulateWorkspacePanel.tsx';
import { computeJointPlaybackDeltaValue } from '../src/state/useJoints.ts';
import { localizeMateConflictReason } from '../src/ui/MatePanel.tsx';

test('#961 runAssemblyDynamicsSimulation runs real SDK forward dynamics and produces frames, contacts, torques, and events', () => {
  const doc = rectanglePart(64, 32, 16);
  const res = evaluateDoc(doc, 1, 8, false);
  assert.ok(res.ok);

  const sim = runAssemblyDynamicsSimulation(doc, res.bodies, {
    durationS: 1.5,
    gravityMPerS2: 9.81,
    torqueLimitNm: 2.5,
  });
  assert.equal(sim.ok, true);
  if (!sim.ok) return;

  assert.ok(sim.frames.length >= 10, 'Expected dense time-series frames');
  assert.equal(sim.bodies.length, res.bodies.length);
  assert.equal(sim.joints.length, res.bodies.length);
  assert.ok(sim.peakContactForceN > 0, 'Expected positive peak contact force');
  assert.ok(sim.peakTorqueNm > 0, 'Expected positive peak joint torque');
  assert.ok(sim.contacts.length >= 1, 'Expected at least one contact interval');

  // Low torque limit (2.5 Nm) should trigger torque exceedance events.
  const torqueEvents = sim.events.filter(e => e.kind === 'torque_exceedance');
  assert.ok(torqueEvents.length >= 1, 'Expected torque exceedance events when limit is exceeded');

  // High torque limit (500 Nm) should remain within limit with zero torque exceedance events.
  const simSafe = runAssemblyDynamicsSimulation(doc, res.bodies, {
    durationS: 1.5,
    gravityMPerS2: 9.81,
    torqueLimitNm: 500,
  });
  assert.equal(simSafe.ok, true);
  if (simSafe.ok) {
    assert.equal(simSafe.joints.some(j => j.exceeded), false);
    assert.equal(simSafe.events.filter(e => e.kind === 'torque_exceedance').length, 0);
  }
});

test('#961 runAssemblyDynamicsSimulation returns clean refusal when document has no solid bodies', () => {
  const doc = emptyDoc();
  const sim = runAssemblyDynamicsSimulation(doc, []);
  assert.equal(sim.ok, false);
  if (!sim.ok) {
    assert.equal(sim.reason, 'no_bodies');
    assert.equal(sim.messageKey, 'simulate.dynamics.emptyBodies');
  }
});

test('#961 cursor clamping, contact interval highlighting, frame sampling, and event jump', () => {
  assert.equal(clampDynamicsCursor(-1.2, 2.0), 0);
  assert.equal(clampDynamicsCursor(Number.NaN, 2.0), 0);
  assert.equal(clampDynamicsCursor(Number.POSITIVE_INFINITY, 2.0), 0);
  assert.equal(clampDynamicsCursor(0.75, 2.0), 0.75);
  assert.equal(clampDynamicsCursor(5.5, 2.0), 2.0);

  const doc = rectanglePart(50, 24, 12);
  const res = evaluateDoc(doc, 1, 8, false);
  assert.ok(res.ok);

  const sim = runAssemblyDynamicsSimulation(doc, res.bodies, {
    durationS: 1.2,
    gravityMPerS2: 9.81,
    torqueLimitNm: 2.0,
  });
  assert.equal(sim.ok, true);
  if (!sim.ok) return;

  // Contact interval highlighting at contact peak
  const firstContact = sim.contacts[0]!;
  assert.equal(isContactActiveAtTime(firstContact, firstContact.peakTimeS), true);
  assert.equal(isContactActiveAtTime(firstContact, firstContact.startTimeS - 0.05), false);
  assert.equal(isContactActiveAtTime(firstContact, firstContact.endTimeS + 0.05), false);

  const sampledAtContact = sampleDynamicsFrameAt(sim, firstContact.peakTimeS);
  assert.ok(
    sampledAtContact.activeContacts.some(c => c.id === firstContact.id),
    'Sampled frame at contact peak must report that contact interval as active',
  );

  // Viewport transforms map has valid 16-element finite 4x4 matrices
  const transforms = buildDynamicsViewportTransforms(sampledAtContact);
  assert.ok(transforms && transforms.size === res.bodies.length);
  for (const matrix of transforms.values()) {
    assert.equal(matrix.length, 16);
    assert.ok(Array.from(matrix).every(Number.isFinite));
  }

  // Event jump returns exact timestamp, body focus targets, and joint highlight for torque events
  const torqueEvt = sim.events.find(e => e.kind === 'torque_exceedance');
  assert.ok(torqueEvt, 'Expected at least one torque exceedance event');
  const jump = jumpToDynamicsEvent(sim, torqueEvt.id);
  assert.ok(jump !== null);
  assert.equal(jump.time, torqueEvt.timeS);
  assert.ok(jump.time >= 0 && jump.time <= sim.durationS);
  assert.ok(jump.focusBodyIds.length >= 1);
  assert.equal(jump.highlightJointId, torqueEvt.highlightJointId);
  assert.equal(jumpToDynamicsEvent(sim, 'missing-event-id'), null);
});

test('#961 SimulateWorkspacePanel renders Dynamics tab & localized controls in EN and KO', () => {
  const doc = rectanglePart(64, 32, 12);
  const res = evaluateDoc(doc, 1, 8, false);
  assert.ok(res.ok);

  const baseProps = {
    doc,
    bodies: res.bodies,
    selectedFaces: [],
    mode: 'dynamics' as const,
    onMode: () => {},
    outcome: null,
    digitalTwinSession: null,
    twinReplayIndex: 0,
    onTwinReplayIndex: () => {},
    overlayEnabled: true,
    onOverlayEnabled: () => {},
    onCommitStudy: () => {},
    onSolve: () => {},
    onClearResults: () => {},
  };

  const renderWithLocale = (locale: StudioLocale, element: ReactElement): string => {
    const globalObj = globalThis as { window?: unknown };
    const prevWindow = globalObj.window;
    globalObj.window = {
      localStorage: {
        getItem: (key: string) => (key === STUDIO_LOCALE_STORAGE_KEY ? locale : null),
        setItem: () => {},
      },
    };
    try {
      return renderToStaticMarkup(createElement(StudioLocaleProvider, null, element));
    } finally {
      if (prevWindow === undefined) delete globalObj.window;
      else globalObj.window = prevWindow;
    }
  };

  const enHtml = renderWithLocale('en', createElement(SimulateWorkspacePanel, baseProps));
  assert.match(enHtml, /data-simulate-mode="fea"/);
  assert.match(enHtml, /data-simulate-mode="dynamics"/);
  assert.match(enHtml, /data-simulate-dynamics-panel="true"/);
  assert.match(enHtml, /data-dynamics-run="true"/);
  assert.match(enHtml, /Run Dynamics/);

  const koHtml = renderWithLocale('ko', createElement(SimulateWorkspacePanel, baseProps));
  assert.match(koHtml, /동역학 실행/);
  assert.match(koHtml, /정방향 동역학/);
});

test('#961 simulate-dynamics.json EN/KO shard size < 40KB and 100% key + placeholder parity', () => {
  const enPath = resolve(import.meta.dirname, '../src/i18n/locales/en/simulate-dynamics.json');
  const koPath = resolve(import.meta.dirname, '../src/i18n/locales/ko/simulate-dynamics.json');
  assert.ok(statSync(enPath).size < 40 * 1024, 'en/simulate-dynamics.json must be < 40 KB');
  assert.ok(statSync(koPath).size < 40 * 1024, 'ko/simulate-dynamics.json must be < 40 KB');

  const en = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(koKeys, enKeys, 'EN and KO simulate-dynamics.json keys must match 100%');

  const placeholders = (str: string) => [...str.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
  for (const key of enKeys) {
    assert.deepEqual(
      placeholders(ko[key]!),
      placeholders(en[key]!),
      `Placeholder mismatch for key "${key}"`,
    );
  }
});

test('#1909 Assembly Dynamics recognizes placed assembly solid instances when Part Studio bodies are empty', () => {
  const partDoc = rectanglePart(64, 32, 16);
  const evalRes = evaluateDoc(partDoc, 1, 8, false);
  assert.ok(evalRes.ok);

  const asmDoc = emptyDoc();
  const resolved = resolveDynamicsTargetBodies([], evalRes.bodies);
  assert.equal(resolved.length, evalRes.bodies.length);

  const sim = runAssemblyDynamicsSimulation(asmDoc, resolved, {
    durationS: 1.5,
    gravityMPerS2: 9.81,
    torqueLimitNm: 12,
  });
  assert.equal(sim.ok, true, 'Assembly Dynamics must run on placed assembly instance bodies');

  const globalObj = globalThis as { window?: unknown };
  const prevWindow = globalObj.window;
  globalObj.window = {
    localStorage: {
      getItem: (key: string) => (key === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null),
      setItem: () => {},
    },
  };
  try {
    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SimulateWorkspacePanel, {
          doc: asmDoc,
          bodies: [],
          assemblyBodies: evalRes.bodies,
          selectedFaces: [],
          mode: 'dynamics',
          onMode: () => {},
          outcome: null,
          digitalTwinSession: null,
          twinReplayIndex: 0,
          onTwinReplayIndex: () => {},
          overlayEnabled: true,
          onOverlayEnabled: () => {},
          onCommitStudy: () => {},
          onSolve: () => {},
          onClearResults: () => {},
        }),
      ),
    );
    assert.doesNotMatch(html, /data-dynamics-empty="true"/, 'Assembly tab with solid instances must NOT show empty-body block');
    assert.doesNotMatch(html, /data-dynamics-run="true"[^>]*disabled/, '동역학 실행 button must be enabled for assembly instances');
    assert.match(html, /동역학 실행/);
  } finally {
    if (prevWindow === undefined) delete globalObj.window;
    else globalObj.window = prevWindow;
  }
});

test('#1909 Revolute joint playback strictly clamps within [-45°, 45°] even with non-zero committed pose', () => {
  const deg = Math.PI / 180;
  const minRad = -45 * deg;
  const maxRad = 45 * deg;
  const revoluteJoint = {
    type: 'revolute' as const,
    limit: { lower: minRad, upper: maxRad },
  };
  // Simulate a prior committed pose of +10° (which previously caused playback to overshoot to +55° / 49.9°)
  const committedRad = 10 * deg;
  for (let elapsedMs = 0; elapsedMs <= 4000; elapsedMs += 25) {
    const delta = computeJointPlaybackDeltaValue(revoluteJoint, elapsedMs, committedRad, 4000);
    const displayedAbsRad = committedRad + delta;
    const displayedAbsDeg = displayedAbsRad * (180 / Math.PI);
    assert.ok(
      displayedAbsDeg >= -45 - 1e-9 && displayedAbsDeg <= 45 + 1e-9,
      `Revolute playback angle ${displayedAbsDeg.toFixed(3)}° at t=${elapsedMs}ms must stay strictly within [-45°, 45°]`,
    );
  }
});

test('#1909 Dynamics pause stops at exact current timestamp without jumping backward or staying stuck', () => {
  const durationS = 1.5;
  // Start playback from 0
  let state = toggleDynamicsPlaybackState({ playing: false, cursorTimeS: 0 }, durationS);
  assert.deepEqual(state, { playing: true, cursorTimeS: 0 });

  // Advance a few frames
  for (let i = 0; i < 8; i++) {
    const stepped = stepDynamicsPlaybackState(state, 0.05, 1, durationS);
    assert.equal(stepped.playing, true);
    state = { playing: stepped.playing, cursorTimeS: stepped.cursorTimeS };
  }
  const timeBeforePause = state.cursorTimeS;
  assert.ok(timeBeforePause > 0.35 && timeBeforePause < 0.45);

  // Click Pause -> must freeze at exact timestamp and flip playing to false
  const paused = toggleDynamicsPlaybackState(state, durationS);
  assert.equal(paused.playing, false, 'Pause must flip playing to false so button returns to 재생/Play');
  assert.equal(paused.cursorTimeS, timeBeforePause, 'Pause must preserve exact timestamp without jumping backward');

  // Stale RAF tick after pause must not advance or jump
  const staleStep = stepDynamicsPlaybackState(paused, 0.05, 1, durationS);
  assert.equal(staleStep.playing, false);
  assert.equal(staleStep.cursorTimeS, timeBeforePause);

  // Resume from paused timestamp -> continues from timeBeforePause (not 0)
  const resumed = toggleDynamicsPlaybackState(paused, durationS);
  assert.equal(resumed.playing, true);
  assert.equal(resumed.cursorTimeS, timeBeforePause);

  // Reaching end stops cleanly and clicking Play from end restarts at 0
  const atEnd = stepDynamicsPlaybackState({ playing: true, cursorTimeS: 1.48 }, 0.05, 1, durationS);
  assert.equal(atEnd.playing, false);
  assert.equal(atEnd.finished, true);
  assert.equal(atEnd.cursorTimeS, durationS);

  const restarted = toggleDynamicsPlaybackState({ playing: false, cursorTimeS: atEnd.cursorTimeS }, durationS);
  assert.deepEqual(restarted, { playing: true, cursorTimeS: 0 });
});

test('#1909 Concentric mate error message is localized in EN and KO JSON', () => {
  const raw = 'Concentric needs two round faces, cones or edges with an axis; or two spheres.';
  const en = localizeMateConflictReason(raw, (k, vars) => studioT('en', k, vars));
  const ko = localizeMateConflictReason(raw, (k, vars) => studioT('ko', k, vars));
  assert.equal(en, raw);
  assert.notEqual(ko, raw, 'KO localization must not fall back to raw English string');
  assert.match(ko, /동심 메이트/);
});
