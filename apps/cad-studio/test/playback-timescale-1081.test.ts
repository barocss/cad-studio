import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { offsetsAt, type RenderAnimation } from '@barocss/cad-model/doc';
import type { JointTree } from '@barocss/cad-model/robot';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { Timeline } from '../src/ui/Timeline';
import { JointsPanel } from '../src/ui/JointsPanel';
import {
  advanceSimulationTime,
  computeScaledVideoFramePlan,
  drawTimeScaleWatermark,
  formatTimeScaleBadge,
  formatTimeScaleMultiplier,
  PLAYBACK_TIME_SCALES,
  resolvePlaybackTimeScalePreset,
  sanitizePlaybackTimeScale,
  shouldShowTimeScaleBadge,
  type Canvas2DWatermarkContext,
} from '../src/viewport/playbackTimeScale';

function createMockWatermarkContext() {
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
    stroke() { calls.push({ op: 'stroke', args: [this.strokeStyle] }); },
    measureText(text) { return { width: text.length * 8 }; },
    fillText(text, x, y) { calls.push({ op: 'fillText', args: [text, x, y] }); },
  };
  return { ctx, calls };
}

test('playbackTimeScale: presets, sanitization, and monotonic time progression', () => {
  assert.deepEqual([...PLAYBACK_TIME_SCALES], [0.1, 0.25, 0.5, 1, 2]);

  for (const scale of PLAYBACK_TIME_SCALES) {
    assert.equal(sanitizePlaybackTimeScale(scale), scale);
    assert.equal(sanitizePlaybackTimeScale(String(scale)), scale);
    assert.equal(resolvePlaybackTimeScalePreset(scale), scale);
  }

  for (const invalid of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '', 'abc', null, undefined]) {
    assert.equal(sanitizePlaybackTimeScale(invalid), 1);
    assert.equal(resolvePlaybackTimeScalePreset(invalid), 1);
  }
  assert.equal(sanitizePlaybackTimeScale(0.75), 0.75);
  assert.equal(resolvePlaybackTimeScalePreset(0.75), 1);

  // Monotonic progression across all presets
  assert.ok(Math.abs(advanceSimulationTime(1.0, 0.5, 0.1) - 1.05) < 1e-12);
  assert.ok(Math.abs(advanceSimulationTime(1.0, 0.5, 0.25) - 1.125) < 1e-12);
  assert.ok(Math.abs(advanceSimulationTime(1.0, 0.5, 0.5) - 1.25) < 1e-12);
  assert.ok(Math.abs(advanceSimulationTime(1.0, 0.5, 1) - 1.5) < 1e-12);
  assert.ok(Math.abs(advanceSimulationTime(1.0, 0.5, 2) - 2.0) < 1e-12);

  // Negative or non-finite wallDelta never regresses simTime
  assert.equal(advanceSimulationTime(1.5, -0.2, 2), 1.5);
  assert.equal(advanceSimulationTime(1.5, Number.NaN, 2), 1.5);
  assert.equal(advanceSimulationTime(Number.NaN, 0.5, 0.5), 0.25);
});

test('playbackTimeScale: exact pose invariance at equal simTime across all time scales', () => {
  const animation: RenderAnimation = {
    duration: 4,
    turntable: false,
    tracks: {
      piston: [
        { t: 0, offset: [0, 0, 0] },
        { t: 1, offset: [10, 0, 5] },
        { t: 4, offset: [30, 15, 0] },
      ],
    },
  };

  const targetSimTime = 1.25;
  const baseline = offsetsAt(animation, targetSimTime).get('piston');
  assert.ok(baseline);

  for (const scale of PLAYBACK_TIME_SCALES) {
    // Advance in 10 equal wall-clock steps summing to targetSimTime / scale
    const steps = 10;
    const wallStep = (targetSimTime / scale) / steps;
    let simTime = 0;
    for (let i = 0; i < steps; i++) {
      simTime = advanceSimulationTime(simTime, wallStep, scale);
    }
    assert.ok(Math.abs(simTime - targetSimTime) < 1e-12);
    const pose = offsetsAt(animation, simTime).get('piston');
    assert.ok(pose);
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(pose[k] - baseline[k]) < 1e-12, `axis ${k} drifted at scale ${scale}`);
    }
  }
});

test('playbackTimeScale: badge visibility & localized formatting (EN / KO)', () => {
  assert.equal(shouldShowTimeScaleBadge(1), false);
  assert.equal(shouldShowTimeScaleBadge(0.1), true);
  assert.equal(shouldShowTimeScaleBadge(0.25), true);
  assert.equal(shouldShowTimeScaleBadge(0.5), true);
  assert.equal(shouldShowTimeScaleBadge(2), true);

  assert.equal(formatTimeScaleMultiplier(0.1), '×0.1');
  assert.equal(formatTimeScaleMultiplier(0.25), '×0.25');
  assert.equal(formatTimeScaleMultiplier(1), '×1');
  assert.equal(formatTimeScaleMultiplier(2), '×2');

  assert.equal(formatTimeScaleBadge(0.1, 'en'), 'Slow-Mo ×0.1');
  assert.equal(formatTimeScaleBadge(0.25, 'en'), 'Slow-Mo ×0.25');
  assert.equal(formatTimeScaleBadge(0.5, 'en'), 'Slow-Mo ×0.5');
  assert.equal(formatTimeScaleBadge(1, 'en'), '×1');
  assert.equal(formatTimeScaleBadge(2, 'en'), 'Fast ×2');

  assert.equal(formatTimeScaleBadge(0.1, 'ko'), '슬로모션 ×0.1');
  assert.equal(formatTimeScaleBadge(0.25, 'ko'), '슬로모션 ×0.25');
  assert.equal(formatTimeScaleBadge(0.5, 'ko'), '슬로모션 ×0.5');
  assert.equal(formatTimeScaleBadge(1, 'ko'), '×1');
  assert.equal(formatTimeScaleBadge(2, 'ko'), '배속 ×2');
});

test('playbackTimeScale: video export frame stepping & watermark drawing', () => {
  const plan1x = computeScaledVideoFramePlan(2, 30, 1);
  assert.equal(plan1x.wallDurationS, 2);
  assert.equal(plan1x.frameCount, 61);
  assert.equal(plan1x.simTimeAtFrame(0), 0);
  assert.equal(plan1x.simTimeAtFrame(30), 1);
  assert.equal(plan1x.simTimeAtFrame(60), 2);

  const planSlow = computeScaledVideoFramePlan(2, 30, 0.5);
  assert.equal(planSlow.wallDurationS, 4);
  assert.equal(planSlow.frameCount, 121);
  assert.equal(planSlow.simTimeAtFrame(30), 0.5);
  assert.equal(planSlow.simTimeAtFrame(120), 2);

  const planUltraSlow = computeScaledVideoFramePlan(1, 30, 0.1);
  assert.equal(planUltraSlow.wallDurationS, 10);
  assert.equal(planUltraSlow.frameCount, 301);
  assert.ok(Math.abs(planUltraSlow.simTimeAtFrame(30) - 0.1) < 1e-12);
  assert.equal(planUltraSlow.simTimeAtFrame(300), 1);

  const planFast = computeScaledVideoFramePlan(2, 30, 2);
  assert.equal(planFast.wallDurationS, 1);
  assert.equal(planFast.frameCount, 31);
  assert.equal(planFast.simTimeAtFrame(15), 1);
  assert.equal(planFast.simTimeAtFrame(30), 2);

  // Watermark renders pill + text + saves/restores context
  const { ctx, calls } = createMockWatermarkContext();
  drawTimeScaleWatermark(ctx, 1280, 720, 'Slow-Mo ×0.1');
  assert.equal(calls[0]?.op, 'save');
  assert.equal(calls[calls.length - 1]?.op, 'restore');
  const fillTextCall = calls.find(c => c.op === 'fillText');
  assert.ok(fillTextCall);
  assert.equal(fillTextCall.args[0], 'Slow-Mo ×0.1');

  // Guard against empty label or zero dimensions
  const empty = createMockWatermarkContext();
  drawTimeScaleWatermark(empty.ctx, 1280, 720, '   ');
  drawTimeScaleWatermark(empty.ctx, 0, 720, 'Slow-Mo ×0.1');
  assert.equal(empty.calls.length, 0);
});

test('Timeline renders time-scale selector, localized badge visibility, and export overlay toggle', () => {
  const animation: RenderAnimation = { duration: 4, turntable: true, tracks: {} };
  const baseProps = {
    animation,
    time: 1.25,
    playing: false,
    bodyKey: null,
    bodyLabel: '',
    onTime: () => undefined,
    onPlay: () => undefined,
    onChange: () => undefined,
    onExportVideo: () => undefined,
    onTimeScale: () => undefined,
    onIncludeTimeScaleOverlay: () => undefined,
  };

  // Unit ×1 hides badge
  const html1x = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'en' }, createElement(Timeline, { ...baseProps, timeScale: 1, includeTimeScaleOverlay: true })),
  );
  assert.ok(html1x.includes('data-playback-timescale-select="render"'));
  assert.ok(!html1x.includes('data-playback-timescale-badge'));
  assert.ok(html1x.includes('data-playback-timescale-overlay-toggle="render"'));
  assert.ok(html1x.includes('checked=""'));

  // Slow-mo ×0.1 shows EN badge
  const htmlSlowEn = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'en' }, createElement(Timeline, { ...baseProps, timeScale: 0.1, includeTimeScaleOverlay: false })),
  );
  assert.ok(htmlSlowEn.includes('data-playback-timescale-badge="×0.1"'));
  assert.ok(htmlSlowEn.includes('Slow-Mo ×0.1'));
  assert.ok(!htmlSlowEn.includes('data-playback-timescale-overlay-toggle="render" checked=""'));

  // Slow-mo ×0.1 shows KO badge
  const htmlSlowKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(Timeline, { ...baseProps, timeScale: 0.1 })),
  );
  assert.ok(htmlSlowKo.includes('슬로모션 ×0.1'));

  // Fast ×2 shows KO badge
  const htmlFastKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(Timeline, { ...baseProps, timeScale: 2 })),
  );
  assert.ok(htmlFastKo.includes('data-playback-timescale-badge="×2"'));
  assert.ok(htmlFastKo.includes('배속 ×2'));
});

test('JointsPanel motion bar exposes ×0.1..×2, speed badge visibility, and export overlay toggle', () => {
  const emptyTree: JointTree = {
    base: 'base',
    links: [{ id: 'base', name: 'Base' }],
    joints: [],
    loops: [],
    couplings: [],
    frames: [],
    problems: [],
  };
  const baseMotionControls = {
    onPlay: () => undefined,
    onPause: () => undefined,
    onTime: () => undefined,
    onLoop: () => undefined,
    onSpeed: () => undefined,
    onExportVideo: () => undefined,
    includeTimeScaleOverlay: true,
    onIncludeTimeScaleOverlay: () => undefined,
    saved: [],
    choice: null,
    onChoose: () => undefined,
    onSave: () => undefined,
  };

  const htmlSlow = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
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
        motion: { t: 0.5, duration: 2, playing: false, loop: false, speed: 0.1, contact: null },
        motionControls: baseMotionControls,
      }),
    ),
  );
  assert.ok(htmlSlow.includes('data-playback-timescale-select="motion"'));
  assert.ok(htmlSlow.includes('value="0.1"'));
  assert.ok(htmlSlow.includes('×0.1'));
  assert.ok(htmlSlow.includes('data-playback-timescale-badge="×0.1"'));
  assert.ok(htmlSlow.includes('슬로모션 ×0.1'));
  assert.ok(htmlSlow.includes('data-playback-timescale-overlay-toggle="motion"'));

  const htmlUnit = renderToStaticMarkup(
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
        motionControls: baseMotionControls,
      }),
    ),
  );
  assert.ok(!htmlUnit.includes('data-playback-timescale-badge'));
});

test('viewport locale shard maintains 100% EN/KO key parity and stays under 40 KB', () => {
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
