import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, type RenderCamera } from '@barocss/cad-model/doc';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import {
  addCameraPoseKeyframe,
  addTrackKeyframe,
  applyCameraPoseToRenderCamera,
  clampExplodeFactor,
  clampTimelineTime,
  createDefaultAssemblyTimeline,
  deserializeAssemblyTimeline,
  readAssemblyTimelineFromDoc,
  removeTrack,
  removeTrackKeyframe,
  sampleAssemblyTimelineAt,
  serializeAssemblyTimeline,
  setTimelineDuration,
  writeAssemblyTimelineToDoc,
} from '../src/viewport/assemblyTimelineController';
import {
  advanceSimulationTime,
  computeScaledVideoFramePlan,
} from '../src/viewport/playbackTimeScale';
import { AssemblyTimelinePanel } from '../src/ui/AssemblyTimelinePanel';

const LOCALES_ROOT = resolve(import.meta.dirname, '../src/i18n/locales');

function placeholdersOf(text: string): string[] {
  const matches = text.match(/\{[a-zA-Z0-9_]+\}/g) ?? [];
  return [...new Set(matches)].sort();
}

test('#1080: explode, camera, mate, and section tracks interpolate smoothly on scrub', () => {
  let timeline = createDefaultAssemblyTimeline(4, 30, 'gearbox-demo');
  timeline = addTrackKeyframe(timeline, 'explode', 0, 0, 'linear');
  timeline = addTrackKeyframe(timeline, 'explode', 4, 1, 'linear');
  timeline = addCameraPoseKeyframe(
    timeline,
    0,
    { azimuthDeg: 0, elevationDeg: 20, zoom: 1 },
    'linear',
  );
  timeline = addCameraPoseKeyframe(
    timeline,
    4,
    { azimuthDeg: 180, elevationDeg: 40, zoom: 2 },
    'linear',
  );
  timeline = addTrackKeyframe(timeline, 'mate', 0, 0, 'linear', 'shaft-rot');
  timeline = addTrackKeyframe(timeline, 'mate', 4, 90, 'linear', 'shaft-rot');
  timeline = addTrackKeyframe(timeline, 'section', 0, -20, 'linear', 'z-plane');
  timeline = addTrackKeyframe(timeline, 'section', 4, 20, 'linear', 'z-plane');

  assert.equal(timeline.tracks.length, 6);

  const mid = sampleAssemblyTimelineAt(timeline, 2);
  assert.equal(mid.timeS, 2);
  assert.equal(mid.durationS, 4);
  assert.equal(mid.frameIndex, 60);
  assert.equal(mid.hasExplodeTrack, true);
  assert.ok(Math.abs(mid.explodeFactor - 0.5) < 1e-4);
  assert.ok(Math.abs((mid.mateValues['shaft-rot'] ?? Number.NaN) - 45) < 1e-4);
  assert.ok(mid.cameraPose !== null);
  assert.ok(Math.abs(mid.cameraPose.azimuthDeg - 90) < 1e-4);
  assert.ok(Math.abs(mid.cameraPose.elevationDeg - 30) < 1e-4);
  assert.ok(Math.abs(mid.cameraPose.zoom - 1.5) < 1e-4);
  assert.ok(mid.sectionOffset !== null && Math.abs(mid.sectionOffset - 0) < 1e-4);

  // Out-of-bounds scrub clamps to [0, durationS] and explode stays in [0, 1]
  const startClamped = sampleAssemblyTimelineAt(timeline, -10);
  const endClamped = sampleAssemblyTimelineAt(timeline, 99);
  assert.equal(startClamped.timeS, 0);
  assert.equal(startClamped.explodeFactor, 0);
  assert.equal(endClamped.timeS, 4);
  assert.equal(endClamped.explodeFactor, 1);

  // Removing a keyframe and removing a track work cleanly
  const afterRemoveKey = removeTrackKeyframe(timeline, 'section:z-plane', 4);
  const sectionTrack = afterRemoveKey.tracks.find(tr => tr.id === 'section:z-plane');
  assert.equal(sectionTrack?.keyframes.length, 1);
  assert.equal(sampleAssemblyTimelineAt(afterRemoveKey, 4).sectionOffset, -20);

  const afterRemoveTrack = removeTrack(afterRemoveKey, 'section:z-plane');
  assert.equal(sampleAssemblyTimelineAt(afterRemoveTrack, 2).sectionOffset, null);

  // Duration update clamps existing keyframes into new duration
  const shortened = setTimelineDuration(timeline, 2);
  assert.equal(shortened.durationS, 2);
  for (const tr of shortened.tracks) {
    for (const kf of tr.keyframes) {
      assert.ok(kf.timeS >= 0 && kf.timeS <= 2);
    }
  }
});

test('#1080: playback time stepping and WebM export frame plan sample timeline & camera pose', () => {
  let timeline = createDefaultAssemblyTimeline(2, 30, 'export-plan');
  timeline = addTrackKeyframe(timeline, 'explode', 0, 0, 'linear');
  timeline = addTrackKeyframe(timeline, 'explode', 2, 1, 'linear');
  timeline = addCameraPoseKeyframe(
    timeline,
    0,
    { azimuthDeg: 0, elevationDeg: 15, zoom: 1 },
    'linear',
  );
  timeline = addCameraPoseKeyframe(
    timeline,
    2,
    { azimuthDeg: 90, elevationDeg: 45, zoom: 1.5 },
    'linear',
  );

  // Playback stepping at 0.5x slow-mo advances simTime smoothly
  let simTime = 0;
  for (let i = 0; i < 4; i++) {
    simTime = advanceSimulationTime(simTime, 0.5, 0.5);
  }
  assert.ok(Math.abs(simTime - 1.0) < 1e-9);
  const playSample = sampleAssemblyTimelineAt(timeline, simTime);
  assert.ok(Math.abs(playSample.explodeFactor - 0.5) < 1e-4);

  // WebM export frame plan across 0.5x, 1x, 2x samples monotonically from 0 -> 1
  const baseCamera: RenderCamera = {
    target: [0, 0, 0],
    distance: 150,
    yaw: 0,
    pitch: 0.3,
    fovY: 0.56,
    ortho: false,
  };
  for (const scale of [0.5, 1, 2] as const) {
    const plan = computeScaledVideoFramePlan(timeline.durationS, 30, scale);
    assert.ok(plan.frameCount > 0);
    const first = sampleAssemblyTimelineAt(timeline, plan.simTimeAtFrame(0));
    const mid = sampleAssemblyTimelineAt(timeline, plan.simTimeAtFrame(Math.floor(plan.frameCount / 2)));
    const last = sampleAssemblyTimelineAt(timeline, plan.simTimeAtFrame(plan.frameCount - 1));
    assert.equal(first.explodeFactor, 0);
    assert.ok(mid.explodeFactor > 0.3 && mid.explodeFactor < 0.7);
    assert.ok(last.explodeFactor > 0.95 && last.explodeFactor <= 1);
    assert.ok(last.cameraPose !== null);
    const nextCam = applyCameraPoseToRenderCamera(baseCamera, last.cameraPose);
    assert.ok(nextCam.yaw > baseCamera.yaw);
    assert.ok(nextCam.distance < baseCamera.distance);
  }
});

test('#1080: document save/reopen and serialize/deserialize preserve tracks and keyframes identically', () => {
  let timeline = createDefaultAssemblyTimeline(5, 30, 'persist-doc');
  timeline = addTrackKeyframe(timeline, 'explode', 0, 0, 'ease-in');
  timeline = addTrackKeyframe(timeline, 'explode', 5, 1, 'ease-out');
  timeline = addTrackKeyframe(timeline, 'mate', 0, 10, 'linear', 'slider-x');
  timeline = addTrackKeyframe(timeline, 'mate', 2.5, 50, 'ease-in-out', 'slider-x');
  timeline = addTrackKeyframe(timeline, 'camera', 0, 0, 'linear');
  timeline = addTrackKeyframe(timeline, 'camera', 5, 360, 'linear');
  timeline = addTrackKeyframe(timeline, 'section', 0, 0, 'linear');
  timeline = addTrackKeyframe(timeline, 'section', 5, 42.5, 'linear');

  // Direct serialize -> JSON -> deserialize roundtrip
  const serialized = serializeAssemblyTimeline(timeline);
  const restoredDirect = deserializeAssemblyTimeline(JSON.parse(JSON.stringify(serialized)));
  assert.deepEqual(restoredDirect, timeline);

  // StudioDoc persistence roundtrip (save -> JSON -> reopen)
  const doc = emptyDoc();
  const savedDoc = writeAssemblyTimelineToDoc(doc, timeline);
  const reopenedDoc = JSON.parse(JSON.stringify(savedDoc));
  const restoredFromDoc = readAssemblyTimelineFromDoc(reopenedDoc);
  assert.ok(restoredFromDoc !== null);
  assert.deepEqual(restoredFromDoc, timeline);

  // Clearing timeline removes it cleanly
  const clearedDoc = writeAssemblyTimelineToDoc(savedDoc, null);
  assert.equal(readAssemblyTimelineFromDoc(clearedDoc), null);

  // Clamping helpers handle non-finite & out-of-range inputs safely
  assert.equal(clampTimelineTime(-5, 4), 0);
  assert.equal(clampTimelineTime(9, 4), 4);
  assert.equal(clampExplodeFactor(-1), 0);
  assert.equal(clampExplodeFactor(3), 1);
});

test('#1080: AssemblyTimelinePanel SSR renders cleanly in EN & KO and viewport.json maintains parity < 40 KB', () => {
  let timeline = createDefaultAssemblyTimeline(6, 30, 'ssr-test');
  timeline = addTrackKeyframe(timeline, 'explode', 0, 0, 'linear');
  timeline = addTrackKeyframe(timeline, 'explode', 6, 1, 'ease-in-out');
  timeline = addTrackKeyframe(timeline, 'camera', 0, 0, 'linear');
  timeline = addTrackKeyframe(timeline, 'camera', 6, 120, 'linear');

  const renderInLocale = (locale: 'en' | 'ko', inline: boolean) =>
    renderToStaticMarkup(
      React.createElement(
        StudioLocaleProvider,
        { initialLocale: locale },
        React.createElement(AssemblyTimelinePanel, {
          timeline,
          timeS: 3,
          playing: false,
          onChange: () => {},
          onTimeChange: () => {},
          onPlayToggle: () => {},
          onExportVideo: () => {},
          mateTargets: [{ id: 'hinge-1', label: 'Hinge 1' }],
          inline,
        }),
      ),
    );

  const enInline = renderInLocale('en', true);
  assert.match(enInline, /Assembly Timeline/);
  assert.match(enInline, /3\.00s \/ 6\.00s/);
  assert.match(enInline, /Explode 50%/);
  assert.match(enInline, /Stamp key/);
  assert.match(enInline, /Export WebM/);

  const koInline = renderInLocale('ko', true);
  assert.match(koInline, /어셈블리 타임라인/);
  assert.match(koInline, /분해 50%/);
  assert.match(koInline, /키 추가/);
  assert.match(koInline, /WebM 내보내기/);

  const enTrigger = renderInLocale('en', false);
  assert.match(enTrigger, /Tracks \(2\)/);
  const koTrigger = renderInLocale('ko', false);
  assert.match(koTrigger, /트랙 \(2\)/);

  // viewport.json EN/KO key & placeholder parity + < 40 KB budget
  const enPath = resolve(LOCALES_ROOT, 'en/viewport.json');
  const koPath = resolve(LOCALES_ROOT, 'ko/viewport.json');
  const enSize = statSync(enPath).size;
  const koSize = statSync(koPath).size;
  assert.ok(enSize < 40 * 1024, `en/viewport.json size ${enSize} >= 40 KB`);
  assert.ok(koSize < 40 * 1024, `ko/viewport.json size ${koSize} >= 40 KB`);

  const enMap = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
  const koMap = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(enMap).sort();
  const koKeys = Object.keys(koMap).sort();
  assert.deepEqual(enKeys, koKeys);
  for (const key of enKeys) {
    assert.deepEqual(
      placeholdersOf(enMap[key]),
      placeholdersOf(koMap[key]),
      `Placeholder mismatch for ${key}`,
    );
  }
});
