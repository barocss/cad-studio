import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { RenderAnimation } from '@barocss/cad-model/doc';
import type { JointTree } from '@barocss/cad-model/robot';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { PlaybackMetricOverlayHud } from '../src/ui/PlaybackMetricOverlayHud';
import { Timeline } from '../src/ui/Timeline';
import { JointsPanel } from '../src/ui/JointsPanel';
import type { Canvas2DWatermarkContext } from '../src/viewport/playbackTimeScale';
import {
  buildUserJointMetricValues,
  clampMetricDecimals,
  classifyMetricRangeStatus,
  drawPlaybackMetricOverlay,
  evaluatePlaybackMetrics,
  formatMetricValue,
  type PlaybackMetricBinding,
  type PlaybackMetricSourceCatalog,
} from '../src/viewport/playbackMetricOverlay';

function createMockCanvasContext() {
  const calls: { op: string; args: unknown[] }[] = [];
  const ctx: Canvas2DWatermarkContext = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    textBaseline: 'alphabetic',
    textAlign: 'start',
    save() { calls.push({ op: 'save', args: [] }); },
    restore() { calls.push({ op: 'restore', args: [] }); },
    beginPath() { calls.push({ op: 'beginPath', args: [] }); },
    closePath() { calls.push({ op: 'closePath', args: [] }); },
    moveTo(x, y) { calls.push({ op: 'moveTo', args: [x, y] }); },
    lineTo(x, y) { calls.push({ op: 'lineTo', args: [x, y] }); },
    quadraticCurveTo(cpx, cpy, x, y) { calls.push({ op: 'quadraticCurveTo', args: [cpx, cpy, x, y] }); },
    arc(x, y, r, sa, ea) { calls.push({ op: 'arc', args: [x, y, r, sa, ea] }); },
    fill() { calls.push({ op: 'fill', args: [this.fillStyle] }); },
    stroke() { calls.push({ op: 'stroke', args: [this.strokeStyle, this.lineWidth] }); },
    measureText(text) { return { width: text.length * 8 }; },
    fillText(text, x, y) { calls.push({ op: 'fillText', args: [text, x, y, this.fillStyle] }); },
  };
  return { ctx, calls };
}

test('playbackMetricOverlay: revolute joint angle binding updates dynamically during playback & converts rad to deg', () => {
  const tree: JointTree = {
    base: 'base',
    links: [{ id: 'base', name: 'Base' }, { id: 'arm', name: 'Arm' }],
    joints: [
      {
        key: 'elbow',
        type: 'revolute',
        parent: 'base',
        child: 'arm',
        axis: [0, 0, 1],
        origin: [0, 0, 0],
        mates: ['m1'],
      },
      {
        key: 'slider',
        type: 'prismatic',
        parent: 'base',
        child: 'arm',
        axis: [1, 0, 0],
        origin: [0, 0, 0],
        mates: ['m2'],
      },
    ],
    loops: [],
    couplings: [],
    frames: [],
    problems: [],
  };

  const bindings: PlaybackMetricBinding[] = [
    {
      id: 'b-elbow',
      label: 'Elbow Angle',
      source: { kind: 'joint', jointId: 'elbow' },
      unit: '°',
      decimals: 1,
      min: -45,
      max: 90,
      enabled: true,
    },
    {
      id: 'b-slider',
      label: 'Stroke',
      source: { kind: 'joint', jointId: 'slider' },
      unit: 'mm',
      decimals: 2,
      min: 0,
      max: 50,
      enabled: true,
    },
    {
      id: 'b-disabled',
      label: 'Hidden',
      source: { kind: 'parameter', name: 'width' },
      unit: 'mm',
      decimals: 1,
      enabled: false,
    },
  ];

  // Frame 0: elbow = 0 rad (0.0°), slider = 12.5 mm -> both ok
  const pose0 = buildUserJointMetricValues(tree, { elbow: 0, slider: 12.5 });
  const eval0 = evaluatePlaybackMetrics(bindings, { jointValues: pose0 });
  assert.equal(eval0.length, 2);
  assert.equal(eval0[0]?.formattedValue, '0.0°');
  assert.equal(eval0[0]?.status, 'ok');
  assert.equal(eval0[1]?.formattedValue, '12.50 mm');
  assert.equal(eval0[1]?.status, 'ok');

  // Frame 1: elbow = π/2 rad (90.0°, right on boundary -> ok)
  const pose1 = buildUserJointMetricValues(tree, { elbow: Math.PI / 2, slider: 50 });
  const eval1 = evaluatePlaybackMetrics(bindings, { jointValues: pose1 });
  assert.equal(eval1[0]?.formattedValue, '90.0°');
  assert.equal(eval1[0]?.status, 'ok');
  assert.equal(eval1[1]?.status, 'ok');

  // Frame 2: elbow = 2π/3 rad (120.0° > 90° -> warning, does NOT throw/halt!)
  const pose2 = buildUserJointMetricValues(tree, { elbow: (2 * Math.PI) / 3, slider: 55.25 });
  const eval2 = evaluatePlaybackMetrics(bindings, { jointValues: pose2 });
  assert.equal(eval2[0]?.formattedValue, '120.0°');
  assert.equal(eval2[0]?.status, 'warning');
  assert.equal(eval2[1]?.formattedValue, '55.25 mm');
  assert.equal(eval2[1]?.status, 'warning');

  // Frame 3: elbow returns to π/4 rad (45.0° -> ok again)
  const pose3 = buildUserJointMetricValues(tree, { elbow: Math.PI / 4, slider: 25 });
  const eval3 = evaluatePlaybackMetrics(bindings, { jointValues: pose3 });
  assert.equal(eval3[0]?.formattedValue, '45.0°');
  assert.equal(eval3[0]?.status, 'ok');
  assert.equal(eval3[1]?.status, 'ok');
});

test('playbackMetricOverlay: parameters, measurements, decimals clamping, and safe-range warnings', () => {
  assert.equal(clampMetricDecimals(-3), 0);
  assert.equal(clampMetricDecimals(12), 6);
  assert.equal(clampMetricDecimals(Number.NaN), 2);
  assert.equal(formatMetricValue(-0.0001, 2, 'mm'), '0.00 mm');
  assert.equal(formatMetricValue(null, 2, 'mm'), '—');
  assert.equal(classifyMetricRangeStatus(Number.NaN, 0, 10), 'missing');

  const bindings: PlaybackMetricBinding[] = [
    {
      id: 'p1',
      label: 'Wall Thickness',
      source: { kind: 'parameter', name: 'wall' },
      unit: 'mm',
      decimals: 2,
      min: 2,
      max: 10,
      enabled: true,
    },
    {
      id: 'm1',
      label: 'Clearance',
      source: { kind: 'measurement', measurementId: 'pin-1' },
      unit: 'mm',
      decimals: 3,
      min: 1.5,
      enabled: true,
    },
    {
      id: 'm-missing',
      label: 'Missing Sensor',
      source: { kind: 'measurement', measurementId: 'unknown' },
      unit: 'mm',
      decimals: 1,
      min: 0,
      max: 100,
      enabled: true,
    },
  ];

  const evaluated = evaluatePlaybackMetrics(bindings, {
    parameters: { wall: 1.2 },
    measurements: { 'pin-1': 3.4567 },
  });

  assert.equal(evaluated.length, 3);
  assert.equal(evaluated[0]?.status, 'warning');
  assert.equal(evaluated[0]?.formattedValue, '1.20 mm');
  assert.equal(evaluated[1]?.status, 'ok');
  assert.equal(evaluated[1]?.formattedValue, '3.457 mm');
  assert.equal(evaluated[2]?.status, 'missing');
  assert.equal(evaluated[2]?.formattedValue, '—');
});

test('playbackMetricOverlay: drawPlaybackMetricOverlay renders normal and amber warning cards on 2D canvas', () => {
  const evaluated = evaluatePlaybackMetrics(
    [
      {
        id: 'ok-1',
        label: 'Base',
        source: { kind: 'joint', jointId: 'j0' },
        unit: '°',
        decimals: 1,
        min: -90,
        max: 90,
        enabled: true,
      },
      {
        id: 'warn-1',
        label: 'Elbow',
        source: { kind: 'joint', jointId: 'j1' },
        unit: '°',
        decimals: 1,
        min: -45,
        max: 90,
        enabled: true,
      },
    ],
    { jointValues: { j0: 30, j1: 112.5 } },
  );

  const { ctx, calls } = createMockCanvasContext();
  drawPlaybackMetricOverlay(ctx, 1280, 720, evaluated);

  assert.equal(calls[0]?.op, 'save');
  assert.equal(calls[calls.length - 1]?.op, 'restore');

  const textCalls = calls.filter(c => c.op === 'fillText');
  assert.equal(textCalls.length, 2);
  assert.equal(textCalls[0]?.args[0], 'Base: 30.0°');
  assert.equal(textCalls[1]?.args[0], '⚠ Elbow: 112.5°');

  const strokeCalls = calls.filter(c => c.op === 'stroke');
  assert.equal(strokeCalls.length, 2);
  assert.equal(strokeCalls[1]?.args[0], '#f59e0b');
  assert.equal(strokeCalls[1]?.args[1], 2);

  // Guard against empty metrics or non-positive dimensions
  const empty = createMockCanvasContext();
  drawPlaybackMetricOverlay(empty.ctx, 1280, 720, []);
  drawPlaybackMetricOverlay(empty.ctx, 0, 720, evaluated);
  assert.equal(empty.calls.length, 0);
});

test('PlaybackMetricOverlayHud renders ok, warning, and missing statuses in EN and KO via SSR', () => {
  const evaluated = evaluatePlaybackMetrics(
    [
      { id: 'ok', label: 'Base', source: { kind: 'joint', jointId: 'j0' }, unit: '°', decimals: 1, min: -90, max: 90, enabled: true },
      { id: 'warn', label: 'Elbow', source: { kind: 'joint', jointId: 'j1' }, unit: '°', decimals: 1, min: -45, max: 90, enabled: true },
      { id: 'miss', label: 'Gap', source: { kind: 'measurement', measurementId: 'g1' }, unit: 'mm', decimals: 2, enabled: true },
    ],
    { jointValues: { j0: 15, j1: 105 } },
  );

  const htmlEn = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(PlaybackMetricOverlayHud, { metrics: evaluated }),
    ),
  );
  assert.ok(htmlEn.includes('data-playback-metric-hud="true"'));
  assert.ok(htmlEn.includes('aria-label="Live playback metric overlays"'));
  assert.ok(htmlEn.includes('data-metric-status="ok"'));
  assert.ok(htmlEn.includes('data-metric-status="warning"'));
  assert.ok(htmlEn.includes('data-metric-status="missing"'));
  assert.ok(htmlEn.includes('15.0°'));
  assert.ok(htmlEn.includes('105.0°'));

  const htmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(PlaybackMetricOverlayHud, { metrics: evaluated }),
    ),
  );
  assert.ok(htmlKo.includes('aria-label="실시간 재생 지표 오버레이"'));
  assert.ok(htmlKo.includes('aria-label="범위 초과"'));

  // Empty list renders nothing
  const htmlEmpty = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(PlaybackMetricOverlayHud, { metrics: [] }),
    ),
  );
  assert.equal(htmlEmpty, '');
});

test('Timeline and JointsPanel expose localized metric overlay trigger buttons', () => {
  const sources: PlaybackMetricSourceCatalog = {
    parameters: [{ name: 'width', label: 'width', unit: 'mm' }],
    joints: [{ jointId: 'j1', label: 'j1', unit: '°', min: -90, max: 90 }],
    measurements: [],
  };
  const bindings: PlaybackMetricBinding[] = [
    { id: 'm1', label: 'Elbow', source: { kind: 'joint', jointId: 'j1' }, unit: '°', decimals: 1, min: -90, max: 90, enabled: true },
  ];

  const animation: RenderAnimation = { duration: 4, turntable: true, tracks: {} };
  const timelineHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(Timeline, {
        animation,
        time: 0.5,
        playing: false,
        bodyKey: null,
        bodyLabel: '',
        onTime: () => undefined,
        onPlay: () => undefined,
        onChange: () => undefined,
        onExportVideo: () => undefined,
        metricBindings: bindings,
        onMetricBindingsChange: () => undefined,
        metricSources: sources,
      }),
    ),
  );
  assert.ok(timelineHtml.includes('data-playback-metrics-trigger="render"'));
  assert.ok(timelineHtml.includes('지표 (1)'));

  const emptyTree: JointTree = {
    base: 'base',
    links: [{ id: 'base', name: 'Base' }],
    joints: [],
    loops: [],
    couplings: [],
    frames: [],
    problems: [],
  };
  const jointsHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(JointsPanel, {
        tree: emptyTree,
        instances: [],
        onBase: () => undefined,
        values: {},
        onValue: () => undefined,
        onHome: () => undefined,
        playing: null,
        onPlay: () => undefined,
        gears: [],
        motion: { t: 0.5, duration: 2, playing: false, loop: false, speed: 1, contact: null },
        motionControls: {
          onPlay: () => undefined,
          onPause: () => undefined,
          onTime: () => undefined,
          onLoop: () => undefined,
          onSpeed: () => undefined,
          onExportVideo: () => undefined,
          saved: [],
          choice: null,
          onChoose: () => undefined,
          onSave: () => undefined,
          metricBindings: bindings,
          onMetricBindingsChange: () => undefined,
          metricSources: sources,
        },
      }),
    ),
  );
  assert.ok(jointsHtml.includes('data-playback-metrics-trigger="motion"'));
  assert.ok(jointsHtml.includes('Metrics (1)'));
});

test('viewport locale shard maintains 100% EN/KO key & placeholder parity and stays under 40 KB', () => {
  const enPath = path.resolve(process.cwd(), 'src/i18n/locales/en/viewport.json');
  const koPath = path.resolve(process.cwd(), 'src/i18n/locales/ko/viewport.json');
  const enBytes = fs.statSync(enPath).size;
  const koBytes = fs.statSync(koPath).size;
  assert.ok(enBytes < 40 * 1024, `en/viewport.json is ${enBytes} bytes (>= 40 KB)`);
  assert.ok(koBytes < 40 * 1024, `ko/viewport.json is ${koBytes} bytes (>= 40 KB)`);

  const en = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  for (const key of Object.keys(en)) {
    const enPlaceholders = [...en[key].matchAll(/\{[A-Za-z0-9_]+\}/g)].map(m => m[0]).sort();
    const koPlaceholders = [...ko[key].matchAll(/\{[A-Za-z0-9_]+\}/g)].map(m => m[0]).sort();
    assert.deepEqual(koPlaceholders, enPlaceholders, `placeholder mismatch on ${key}`);
  }
});
