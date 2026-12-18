import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTorqueChartSeries,
  createDynamicsPlaybackState,
  getDynamicsPlaybackLabels,
  getSyncedDynamicsSnapshot,
  jumpToDynamicsEvent,
  scrubDynamicsTime,
  setDynamicsPlaybackRate,
  stepDynamicsPlayback,
  toggleDynamicsPlayback,
  type DynamicsPlaybackRun,
} from '../src/utils/dynamicsPlaybackModel.ts';
import {
  bindTelemetryChannels,
  detectTelemetryAnomalies,
  getTelemetryStatusLabel,
  parseTelemetryCsv,
  parseTelemetryJson,
  reduceTelemetryStreamState,
  sampleTelemetryAtTime,
} from '../src/utils/telemetryIngestAdapter.ts';
import {
  buildViewportCapturePayload,
  formatCanonicalSelectionRef,
  validateViewportCaptureRequest,
} from '../src/utils/viewportCaptureContract.ts';

describe('dynamicsPlaybackModel', () => {
  const sampleRun: DynamicsPlaybackRun = {
    runId: 'run-1',
    durationMs: 1000,
    frames: [
      {
        timeMs: 0,
        poses: [{ partId: 'arm-1', position: [0, 0, 0], rotationDeg: [0, 0, 0] }],
        torques: [{ jointId: 'j-1', torqueNm: 4, limitNm: 10, exceeded: false }],
      },
      {
        timeMs: 500,
        poses: [{ partId: 'arm-1', position: [10, 0, 0], rotationDeg: [0, 45, 0] }],
        torques: [{ jointId: 'j-1', torqueNm: 12.5, limitNm: 10, exceeded: true }],
      },
      {
        timeMs: 1000,
        poses: [{ partId: 'arm-1', position: [20, 0, 0], rotationDeg: [0, 90, 0] }],
        torques: [{ jointId: 'j-1', torqueNm: 6, limitNm: 10, exceeded: false }],
      },
    ],
    contacts: [
      {
        id: 'c-1',
        partAId: 'arm-1',
        partBId: 'stop-1',
        startMs: 400,
        endMs: 650,
        peakImpulseNs: 18,
      },
    ],
    markers: [
      {
        id: 'm-1',
        kind: 'torque-limit',
        timeMs: 500,
        targetIds: ['j-1', 'arm-1'],
        severity: 'critical',
        value: 12.5,
        threshold: 10,
      },
    ],
  };

  it('steps, scrubs, clamps rate, and pauses at duration end', () => {
    let state = createDynamicsPlaybackState(sampleRun, 20);
    assert.equal(state.playbackRate, 8);
    state = setDynamicsPlaybackRate(state, 2);
    state = toggleDynamicsPlayback(state, true);
    state = stepDynamicsPlayback(state, 250);
    assert.equal(state.currentTimeMs, 500);
    assert.equal(state.isPlaying, true);

    state = stepDynamicsPlayback(state, 400);
    assert.equal(state.currentTimeMs, 1000);
    assert.equal(state.isPlaying, false);

    state = scrubDynamicsTime(state, -50);
    assert.equal(state.currentTimeMs, 0);
  });

  it('synchronizes contacts, torque exceedance, and marker jumps', () => {
    const initial = createDynamicsPlaybackState(sampleRun);
    const jumped = jumpToDynamicsEvent(initial, sampleRun, 'm-1');
    assert.equal(jumped.currentTimeMs, 500);
    assert.deepEqual(jumped.selectedTargetIds, ['j-1', 'arm-1']);

    const snap = getSyncedDynamicsSnapshot(sampleRun, jumped.currentTimeMs);
    assert.equal(snap.frameIndex, 1);
    assert.equal(snap.activeContacts.length, 1);
    assert.deepEqual(snap.exceededJointIds, ['j-1']);
    assert.equal(snap.nearbyMarkers.length, 1);

    const series = buildTorqueChartSeries(sampleRun, 'j-1');
    assert.equal(series.length, 3);
    assert.equal(series[1].exceeded, true);
    assert.equal(getDynamicsPlaybackLabels('ko').play, '동역학 재생');
  });
});

describe('telemetryIngestAdapter', () => {
  it('parses CSV/JSON telemetry, validates channel-face bindings, and detects anomalies', () => {
    const csv = [
      'timestamp,channel,value,unit',
      '1000,temp_a,45.5,C',
      '1500,temp_a,85.0,C',
      'bad-time,temp_a,50,C',
      '2000,pressure_b,2.1,bar',
    ].join('\n');

    const parsedCsv = parseTelemetryCsv(csv);
    assert.equal(parsedCsv.samples.length, 3);
    assert.equal(parsedCsv.durationMs, 1000);
    assert.equal(parsedCsv.issues.length, 1);

    const bindings = [
      { channel: 'temp_a', faceId: 'face-10', expectedUnit: 'C', maxThreshold: 80 },
      { channel: 'pressure_b', faceId: 'face-12', expectedUnit: 'psi' },
    ];
    const validation = bindTelemetryChannels(parsedCsv, bindings);
    assert.equal(validation.valid, false);
    assert.equal(validation.matchedBindings.length, 1);
    assert.equal(validation.unitMismatches.length, 1);

    const anomalies = detectTelemetryAnomalies(parsedCsv.samples, bindings);
    assert.equal(anomalies.length, 1);
    assert.equal(anomalies[0].faceId, 'face-10');
    assert.equal(anomalies[0].bound, 'max');

    const sampled = sampleTelemetryAtTime(parsedCsv.samples, 480);
    assert.equal(sampled.get('temp_a')?.value, 85.0);

    const json = JSON.stringify([
      { timeMs: 10, channel: 'vib_x', value: 1.2, unit: 'g' },
      { timeMs: 60, channel: 'vib_x', value: 1.5, unit: 'g' },
    ]);
    const parsedJson = parseTelemetryJson(json);
    assert.equal(parsedJson.samples.length, 2);
    assert.equal(parsedJson.durationMs, 50);
  });

  it('tracks live stream and file ingest connection states', () => {
    let state = {
      status: 'disconnected' as const,
      source: 'demo' as const,
      lastMessageAtMs: null,
      reconnectAttempts: 0,
      errorMessage: null,
    };
    state = reduceTelemetryStreamState(state, { type: 'connect' });
    assert.equal(state.status, 'connecting');
    assert.equal(state.reconnectAttempts, 1);

    state = reduceTelemetryStreamState(state, { type: 'connected', nowMs: 1200 });
    assert.equal(state.status, 'connected');
    assert.equal(state.reconnectAttempts, 0);

    state = reduceTelemetryStreamState(state, { type: 'stall' });
    assert.equal(state.status, 'stalled');
    assert.equal(getTelemetryStatusLabel('ko', state.status), '스트림 수신 지연');

    state = reduceTelemetryStreamState(state, { type: 'load-file', nowMs: 2500 });
    assert.equal(state.source, 'file');
    assert.equal(state.status, 'connected');
  });
});

describe('viewportCaptureContract', () => {
  it('enforces OAuth scope, format, and dimension bounds', () => {
    const denied = validateViewportCaptureRequest({ oauthScopes: ['studio:export'] }, 'ko');
    assert.equal(denied.ok, false);
    if (!denied.ok) {
      assert.equal(denied.code, 'missing-scope');
    }

    const badSize = validateViewportCaptureRequest({
      oauthScopes: ['studio:capture'],
      width: 64,
      height: 720,
    });
    assert.equal(badSize.ok, false);
    if (!badSize.ok) {
      assert.equal(badSize.code, 'invalid-dimensions');
    }

    const ok = validateViewportCaptureRequest({
      oauthScopes: ['studio:read'],
      format: 'image/webp',
      width: 1280,
      height: 720,
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.request.privacyMode, 'minimal');
    }
  });

  it('builds privacy-scoped capture payloads with canonical selection references', () => {
    assert.equal(formatCanonicalSelectionRef('face', 'F-42').canonicalRef, 'face:F-42');
    assert.equal(formatCanonicalSelectionRef('edge', 'edge:E-7').canonicalRef, 'edge:E-7');

    const baseInput = {
      imageBase64: 'AAA',
      mimeType: 'image/png' as const,
      width: 1280,
      height: 720,
      camera: {
        position: [10, 10, 10] as const,
        target: [0, 0, 0] as const,
        up: [0, 1, 0] as const,
        projection: 'perspective' as const,
        fovDeg: 45,
      },
      workspaceId: 'model',
      documentId: 'doc-99',
      documentRevision: 12,
      documentTitle: 'Secret Housing',
      ownerHandle: 'alice',
      selections: [
        { kind: 'face' as const, rawId: 'F-42' },
        { kind: 'part' as const, rawId: 'body-1' },
      ],
    };

    const minimal = buildViewportCapturePayload({ ...baseInput, privacyMode: 'minimal' });
    assert.equal(minimal.context.documentId, undefined);
    assert.equal(minimal.context.documentTitle, undefined);
    assert.equal(minimal.context.ownerHandle, undefined);
    assert.deepEqual(
      minimal.selectionRefs.map((ref) => ref.canonicalRef),
      ['face:F-42', 'part:body-1'],
    );

    const full = buildViewportCapturePayload({ ...baseInput, privacyMode: 'full' });
    assert.equal(full.context.documentId, 'doc-99');
    assert.equal(full.context.documentTitle, 'Secret Housing');
    assert.equal(full.context.ownerHandle, 'alice');
  });
});
