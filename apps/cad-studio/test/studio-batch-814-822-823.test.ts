import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CAM_PLAYBACK_SPEEDS,
  computeMovesPerTick,
  createCamPlaybackSnapshot,
  jumpCamPlayback,
  stepCamPlayback,
  tickCamPlayback,
} from '../src/cam/camPlayback';
import { resolveFeaMaterialSync } from '../src/fea/materialSync';
import { resolveTelemetryDisplayState } from '../src/fea/telemetrySourceState';

const enMfgExport = {
  ...(JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/en/mfg-export.json'), 'utf8')) as Record<string, string>),
  ...(JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/en/simulate-fea.json'), 'utf8')) as Record<string, string>),
};
const koMfgExport = {
  ...(JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/ko/mfg-export.json'), 'utf8')) as Record<string, string>),
  ...(JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/ko/simulate-fea.json'), 'utf8')) as Record<string, string>),
};

describe('Studio CAM playback, FEA material sync, and telemetry disclosure (#814, #822, #823)', () => {
  it('#814: camPlayback handles play/pause, speed scaling for 5k+ moves, loop/stop, step, and jump', () => {
    assert.deepEqual(CAM_PLAYBACK_SPEEDS, [0.5, 1, 2, 4]);
    const slowTick = computeMovesPerTick(100, 1);
    const largeTick = computeMovesPerTick(6000, 2);
    assert.ok(largeTick > slowTick);

    const start = { totalMoves: 100, currentIndex: 0, playing: true, speed: 2 as const, loop: false };
    const advanced = tickCamPlayback(start, 100);
    assert.ok(advanced.currentIndex > 0);

    const endStop = tickCamPlayback({ ...start, currentIndex: 99, loop: false }, 100);
    assert.equal(endStop.currentIndex, 100);
    assert.equal(endStop.playing, false);

    const endLoop = tickCamPlayback({ ...start, currentIndex: 99, loop: true }, 100);
    assert.equal(endLoop.currentIndex, 0);
    assert.equal(endLoop.playing, true);

    assert.equal(stepCamPlayback(start, 3).currentIndex, 3);
    assert.equal(jumpCamPlayback(start, 'end').currentIndex, 100);
    assert.equal(createCamPlaybackSnapshot(jumpCamPlayback(start, 'end')).progressRatio, 1);
  });

  it('#822: resolveFeaMaterialSync mirrors part material and returns i18n warning keys on override or fallback', () => {
    const supported = ['aluminum-6061', 'steel-a36', 'stainless-304'];
    const synced = resolveFeaMaterialSync({
      partMaterialId: 'steel-a36',
      studyMaterialId: null,
      supportedFeaMaterialIds: supported,
    });
    assert.equal(synced.effectiveMaterialId, 'steel-a36');
    assert.equal(synced.matchesPartMaterial, true);
    assert.equal(synced.warningKey, null);
    assert.equal(synced.warningVars, null);

    const overridden = resolveFeaMaterialSync({
      partMaterialId: 'steel-a36',
      studyMaterialId: 'aluminum-6061',
      supportedFeaMaterialIds: supported,
    });
    assert.equal(overridden.effectiveMaterialId, 'aluminum-6061');
    assert.equal(overridden.matchesPartMaterial, false);
    assert.equal(overridden.warningKey, 'simulate.materialSync.overrideWarning');
    assert.deepEqual(overridden.warningVars, {
      partMaterial: 'steel-a36',
      studyMaterial: 'aluminum-6061',
    });

    const fallback = resolveFeaMaterialSync({
      partMaterialId: 'oak-wood',
      studyMaterialId: null,
      supportedFeaMaterialIds: supported,
    });
    assert.equal(fallback.usedFallback, true);
    assert.equal(fallback.warningKey, 'simulate.materialSync.fallbackWarning');
    assert.deepEqual(fallback.warningVars, {
      partMaterial: 'oak-wood',
      fallbackMaterial: 'aluminum-6061',
    });
  });

  it('#823: resolveTelemetryDisplayState returns i18n badge/notice keys and hides live verdicts when disconnected', () => {
    const demo = resolveTelemetryDisplayState({ connected: false, endpointUrl: '' });
    assert.equal(demo.mode, 'demo');
    assert.equal(demo.badgeKey, 'simulate.telemetry.badgeDemo');
    assert.equal(demo.showLiveHealthVerdict, false);
    assert.equal(demo.noticeKey, 'simulate.telemetry.demoNotice');

    const live = resolveTelemetryDisplayState({ connected: true, endpointUrl: 'wss://sensors.example.com/v1' });
    assert.equal(live.mode, 'live');
    assert.equal(live.badgeKey, 'simulate.telemetry.badgeLive');
    assert.equal(live.showLiveHealthVerdict, true);
    assert.equal(live.noticeKey, null);
  });

  it('provides EN/KO i18n parity for all new CAM playback, material sync, and telemetry keys', () => {
    const requiredKeys = [
      'cam.playback.play',
      'cam.playback.pause',
      'cam.playback.start',
      'cam.playback.prevStep',
      'cam.playback.nextStep',
      'cam.playback.end',
      'cam.playback.speed',
      'cam.playback.loop',
      'simulate.materialSync.overrideWarning',
      'simulate.materialSync.fallbackWarning',
      'simulate.materialSync.usePartMaterial',
      'simulate.telemetry.badgeLive',
      'simulate.telemetry.badgeDemo',
      'simulate.telemetry.demoNotice',
    ];
    for (const key of requiredKeys) {
      assert.ok(typeof enMfgExport[key] === 'string' && enMfgExport[key].trim().length > 0, `Missing EN key: ${key}`);
      assert.ok(typeof koMfgExport[key] === 'string' && koMfgExport[key].trim().length > 0, `Missing KO key: ${key}`);
    }
  });
});
