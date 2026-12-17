import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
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

  it('#822: resolveFeaMaterialSync mirrors part material and warns on override or fallback', () => {
    const supported = ['al-6061-t6', 'steel-a36', 'ss-304'];
    const synced = resolveFeaMaterialSync({
      partMaterialId: 'steel-a36',
      studyMaterialId: null,
      supportedFeaMaterialIds: supported,
    });
    assert.equal(synced.effectiveMaterialId, 'steel-a36');
    assert.equal(synced.matchesPartMaterial, true);
    assert.equal(synced.warning, null);

    const overridden = resolveFeaMaterialSync({
      partMaterialId: 'steel-a36',
      studyMaterialId: 'al-6061-t6',
      supportedFeaMaterialIds: supported,
    });
    assert.equal(overridden.effectiveMaterialId, 'al-6061-t6');
    assert.equal(overridden.matchesPartMaterial, false);
    assert.match(overridden.warning ?? '', /overrides part material/);

    const fallback = resolveFeaMaterialSync({
      partMaterialId: 'oak-wood',
      studyMaterialId: null,
      supportedFeaMaterialIds: supported,
    });
    assert.equal(fallback.usedFallback, true);
    assert.match(fallback.warning ?? '', /lacks FEA properties/);
  });

  it('#823: resolveTelemetryDisplayState marks disconnected telemetry as Demo Data and hides live verdicts', () => {
    const demo = resolveTelemetryDisplayState({ connected: false, endpointUrl: '' });
    assert.equal(demo.mode, 'demo');
    assert.equal(demo.badgeLabel, 'Demo Data');
    assert.equal(demo.showLiveHealthVerdict, false);
    assert.match(demo.notice ?? '', /demo/i);

    const live = resolveTelemetryDisplayState({ connected: true, endpointUrl: 'wss://sensors.example.com/v1' });
    assert.equal(live.mode, 'live');
    assert.equal(live.showLiveHealthVerdict, true);
    assert.equal(live.notice, null);
  });
});
