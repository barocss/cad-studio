import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import { xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import {
  applyPrecisionKey,
  createPrecisionDrawState,
  resolvePrecisionClickCommit,
} from '../src/sketch/precisionDrawInput';
import {
  DEFAULT_SKETCH_TOOL_LOCKED,
  finishActiveOpenSketchChain,
  hasActiveOpenSketchChain,
  resolvePostDrawSketchTransition,
} from '../src/sketch/sketchUxV2';
import { dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';
import { drawSketchOverlay } from '../src/viewport/sketchOverlay';
import type { SketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';
import { OrbitCamera } from '../src/viewport/camera';

function typeKeys(mode: Parameters<typeof createPrecisionDrawState>[0], keys: readonly string[], params: Record<string, number> = {}) {
  let state = createPrecisionDrawState(mode);
  for (const k of keys) {
    const code = k === 'Tab' ? 'Tab' : k === 'Enter' ? 'Enter' : k === 'Escape' ? 'Escape' : `Key${k.toUpperCase()}`;
    const step = applyPrecisionKey(state, k, code, params);
    state = step.state;
  }
  return state;
}

function makeCamera(): OrbitCamera {
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [30, 0, 0];
  cam.distance = 140;
  cam.azimuth = 0;
  cam.elevation = Math.PI / 2;
  return cam;
}

function makeLengthLayout(): SketchLengthLabelLayout {
  return {
    position: () => undefined,
    reset: () => {},
    cancel: () => false,
    handlers: () => ({
      onPointerDown() {},
      onPointerMove() {},
      onPointerUp() {},
      onPointerCancel() {},
      onLostPointerCapture() {},
      onClick() {},
      onDoubleClick() {},
    }),
  };
}

function makeKeyEvent(key: string, opts: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; isComposing?: boolean } = {}) {
  let prevented = false;
  const event = {
    key,
    code: key === 'Escape' ? 'Escape' : key === 'Enter' ? 'Enter' : `Key${key.toUpperCase()}`,
    metaKey: Boolean(opts.metaKey),
    ctrlKey: Boolean(opts.ctrlKey),
    altKey: false,
    shiftKey: Boolean(opts.shiftKey),
    repeat: false,
    isComposing: Boolean(opts.isComposing),
    defaultPrevented: false,
    target: null,
    preventDefault() {
      prevented = true;
      event.defaultPrevented = true;
    },
  } as unknown as KeyboardEvent;
  return { event, wasPrevented: () => prevented };
}

function makeBindings(
  initialDraft: SketchState | null,
  hooks: { onFinish?: () => void; onSwitchTool?: (tool: SketchState['tool']) => void } = {},
) {
  let current = initialDraft;
  const doc = emptyDoc();
  const evaluated = evaluatePart(doc);
  const bindings: KeyboardBindings = {
    dialog: { blocked: false, paletteOpen: false, openPalette() {}, closePalette() {} },
    model: {
      doc,
      evaluated,
      bodies: [],
      marker: null,
      clipboard: { current: null },
      chatSelection: { current: null },
      selection: { faces: [], edges: [], bodies: [] },
      canChange: () => true,
      commit: () => true,
      commitDirect: () => true,
      deleteSelection() {},
      clearSelection() {},
      fit() {},
      notice() {},
    },
    drawing: false,
    save() {},
    replayHistory() {},
    command: { active: null, start() {}, apply() {}, cancel() {}, repeat() {} },
    sketch: {
      get current() {
        return current;
      },
      update(updater) {
        current = typeof updater === 'function' ? updater(current) : updater;
      },
      switchTool(tool) {
        hooks.onSwitchTool?.(tool);
        current = current ? { ...current, tool, picked: [], editDim: null } : current;
      },
      finish() {
        hooks.onFinish?.();
      },
      cancelAction: () => false,
      applyAction: () => false,
    },
    measurement: { active: false, canFocus: false, focus() {}, clear() {} },
    escape: {
      hasDirectCandidate: () => false,
      discardDirectCandidate() {},
      invalidateProjection() {},
      cancelSectionFacePick: () => false,
    },
  };
  return { bindings, getDraft: () => current };
}

test('Overhaul #1 (1): left-click respects typed precision draft across Line, Rect, Circle & Center Arc + IME guard', () => {
  // 1a. Line: typing "50" (without pressing Tab/Enter) then left-clicking at aim (20, 20) commits exact 50 mm @ 45 deg
  const lineDraft = typeKeys('line', ['5', '0']);
  const openLine: Polygon = { kind: 'polygon', points: [[0, 0]], bulges: [0], closed: false };
  const lineCommit = resolvePrecisionClickCommit({
    mode: 'line',
    state: lineDraft,
    rawCursor: [20, 20],
    shape: openLine,
  });
  assert.equal(lineCommit?.kind, 'line');
  if (lineCommit?.kind === 'line') {
    const end = lineCommit.shape.points[1];
    assert.ok(Math.abs(Math.hypot(end[0], end[1]) - 50) < 1e-4, `Expected exact 50 mm length, got ${Math.hypot(end[0], end[1])}`);
    assert.equal(lineCommit.shape.lengths?.[0], 50, 'Must persist driving length constraint 50 mm');
  }

  // 1b. Rectangle: typing "80 Tab 40" then left-clicking in (-X, +Y) quadrant commits exact 80 x 40
  const rectDraft = typeKeys('rectangle', ['8', '0', 'Tab', '4', '0']);
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [-12, 9] };
  const rectCommit = resolvePrecisionClickCommit({
    mode: 'rectangle',
    state: rectDraft,
    rawCursor: [-12, 9],
    shape: rect,
  });
  assert.equal(rectCommit?.kind, 'rectangle');
  if (rectCommit?.kind === 'rectangle') {
    assert.deepEqual(rectCommit.shape.b, [-80, 40]);
  }

  // 1c. Rectangle with formula expression ("2*w Tab 30") preserves expression
  const exprRectDraft = typeKeys('rectangle', ['2', '*', 'w', 'Tab', '3', '0'], { w: 25 });
  const exprRectCommit = resolvePrecisionClickCommit({
    mode: 'rectangle',
    state: exprRectDraft,
    rawCursor: [10, 10],
    shape: rect,
    parameters: { w: 25 },
  });
  assert.equal(exprRectCommit?.kind, 'rectangle');
  if (exprRectCommit?.kind === 'rectangle') {
    assert.deepEqual(exprRectCommit.shape.b, [50, 30]);
    assert.equal(exprRectCommit.shape.expressions?.width, '2*w');
  }

  // 1d. Circle: typing "32" then left-clicking commits exact r = 16 (diameter 32)
  const circleDraft = typeKeys('circle', ['3', '2']);
  const circle: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [10, 5], r: 3 };
  const circleCommit = resolvePrecisionClickCommit({
    mode: 'circle',
    state: circleDraft,
    rawCursor: [13, 5],
    shape: circle,
  });
  assert.equal(circleCommit?.kind, 'circle');
  if (circleCommit?.kind === 'circle') {
    assert.equal(circleCommit.shape.r, 16);
  }

  // 1e. Center Arc: radius click lock ("25") + sweep click lock ("120")
  const arcRadDraft = typeKeys('arc-radius', ['2', '5']);
  const arcRadCommit = resolvePrecisionClickCommit({
    mode: 'arc-radius',
    state: arcRadDraft,
    rawCursor: [0, 10],
    shape: null,
    centreArc: { c: [0, 0], sweep: 0 },
  });
  assert.equal(arcRadCommit?.kind, 'arc-radius');
  if (arcRadCommit?.kind === 'arc-radius') {
    assert.equal(arcRadCommit.radius, 25);
    assert.deepEqual(arcRadCommit.startPoint, [0, 25]);
  }

  const arcSweepDraft = typeKeys('arc-sweep', ['1', '2', '0']);
  const arcSweepCommit = resolvePrecisionClickCommit({
    mode: 'arc-sweep',
    state: arcSweepDraft,
    rawCursor: [-10, 10],
    shape: null,
    centreArc: { c: [0, 0], a: [25, 0], sweep: 0.5 },
  });
  assert.equal(arcSweepCommit?.kind, 'arc-sweep');
  if (arcSweepCommit?.kind === 'arc-sweep') {
    assert.ok(Math.abs((arcSweepCommit.sweepRad * 180) / Math.PI - 120) < 1e-4);
    assert.ok(Math.abs(arcSweepCommit.bulge - Math.tan((120 * Math.PI) / 180 / 4)) < 1e-6);
  }

  // 1f. Verify IME isComposing guard & resolvePrecisionClickCommit wiring in viewportPointerInput.ts
  const vpSource = fs.readFileSync(
    path.resolve(import.meta.dirname, '../src/viewport/viewportPointerInput.ts'),
    'utf8',
  );
  assert.ok(
    vpSource.includes('if (event.isComposing || event.keyCode === 229) return;'),
    'onPrecisionKeyDown must guard against IME composition events',
  );
  assert.ok(
    vpSource.includes('resolvePrecisionClickCommit'),
    'viewportPointerInput.ts must honor precisionDraft on left-click / drag release',
  );
});

test('Overhaul #1 (2): active 2D draw tools stay armed by default while explicit toolLocked:false still exits to Select', () => {
  assert.equal(DEFAULT_SKETCH_TOOL_LOCKED, true);
  for (const [origin, tool] of [
    ['rectangle-finish', 'rectangle'],
    ['circle-finish', 'circle'],
    ['slot-finish', 'slot'],
    ['arc-finish', 'arc'],
    ['centre-arc-finish', 'carc'],
  ] as const) {
    const res = resolvePostDrawSketchTransition({
      origin,
      tool,
      canvasVectorMode: null,
    });
    assert.equal(res.shouldReturnToSelect, false, `${origin} should keep ${tool} armed by default`);
    assert.equal(res.nextTool, tool);
    assert.equal(
      res.allowInstantSizing,
      origin === 'rectangle-finish' || origin === 'circle-finish' || origin === 'slot-finish',
    );
  }

  const unlocked = resolvePostDrawSketchTransition({
    origin: 'circle-finish',
    tool: 'circle',
    canvasVectorMode: null,
    toolLocked: false,
  });
  assert.equal(unlocked.shouldReturnToSelect, true);
  assert.equal(unlocked.nextTool, 'select');
});

test('Overhaul #1 (3): two-stage Esc & plain Enter finish open Line chain keeping Line armed, then 2nd Esc exits to Select', () => {
  const openChain: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [40, 0], [40, 25]],
    bulges: [0, 0, 0],
    closed: false,
  };
  const draft: SketchState = {
    shape: openChain,
    done: [],
    tool: 'polygon',
    plane: xyPlane(),
  };

  assert.equal(hasActiveOpenSketchChain(draft), true);

  let finishCalls = 0;
  const switchedTools: SketchState['tool'][] = [];
  const { bindings, getDraft } = makeBindings(draft, {
    onFinish: () => { finishCalls++; },
    onSwitchTool: tool => { switchedTools.push(tool); },
  });

  // 1st Esc: commits open chain into done, resets shape = null, KEEPS tool === 'polygon' armed
  const esc1 = makeKeyEvent('Escape');
  dispatchKey(esc1.event, bindings);
  assert.equal(esc1.wasPrevented(), true);
  const afterEsc1 = getDraft();
  assert.equal(afterEsc1?.tool, 'polygon', '1st Esc must keep Line tool armed for next chain');
  assert.equal(afterEsc1?.shape, null, '1st Esc must clear active shape to start fresh chain');
  assert.equal(afterEsc1?.done?.length, 1, '1st Esc must commit open chain into done');
  assert.deepEqual(switchedTools, []);

  // 2nd Esc (no active chain): switches cleanly to Select
  const esc2 = makeKeyEvent('Escape');
  dispatchKey(esc2.event, bindings);
  assert.equal(getDraft()?.tool, 'select', '2nd Esc must exit Line tool to Select');
  assert.deepEqual(switchedTools, ['select']);

  // 3rd Esc (already in Select): non-destructive no-op (never exits Sketch!)
  const esc3 = makeKeyEvent('Escape');
  dispatchKey(esc3.event, bindings);
  assert.equal(getDraft()?.tool, 'select');
  assert.equal(finishCalls, 0);

  // Plain Enter on >=2-pt open chain finishes chain while keeping Line armed (and never finishes Sketch!)
  const enterSession = makeBindings({
    shape: openChain,
    done: [],
    tool: 'polygon',
    plane: xyPlane(),
  }, { onFinish: () => { finishCalls++; } });
  const enterEv = makeKeyEvent('Enter');
  dispatchKey(enterEv.event, enterSession.bindings);
  assert.equal(enterEv.wasPrevented(), true);
  assert.equal(enterSession.getDraft()?.tool, 'polygon');
  assert.equal(enterSession.getDraft()?.shape, null);
  assert.equal(enterSession.getDraft()?.done?.length, 1);
  assert.equal(finishCalls, 0);

  // Deduplicates trailing zero-length double-click vertex & clears dangling 1-point start cleanly
  const dupEnd = finishActiveOpenSketchChain({
    shape: { kind: 'polygon', points: [[0, 0], [30, 0], [30, 0]], bulges: [0, 0, 0], closed: false },
    done: [],
    tool: 'polygon',
    plane: xyPlane(),
  });
  assert.equal(dupEnd?.done?.length, 1);
  assert.equal(dupEnd?.done?.[0]?.kind === 'polygon' ? dupEnd.done[0].points.length : 0, 2);

  const dangling = finishActiveOpenSketchChain({
    shape: { kind: 'polygon', points: [[10, 10]], bulges: [0], closed: false },
    done: [],
    tool: 'polygon',
    plane: xyPlane(),
  });
  assert.equal(dangling?.shape, null);
  assert.equal(dangling?.done?.length, 0);
  assert.equal(dangling?.tool, 'polygon');
});

test('Overhaul #1 (4): open polylines render segment length & arc radius badges both while active and once settled in done', () => {
  const activeOpen: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [50, 0], [70, 20]],
    bulges: [0, Math.tan(Math.PI / 8), 0],
    closed: false,
  };
  const settledOpen: Polygon = {
    kind: 'polygon',
    points: [[0, -30], [45, -30], [65, -10]],
    bulges: [0, Math.tan(Math.PI / 8), 0],
    closed: false,
  };
  const sketch: SketchState = {
    shape: activeOpen,
    done: [settledOpen],
    tool: 'polygon',
    plane: xyPlane(),
  };

  const items: ReactNode[] = [];
  drawSketchOverlay({
    sk: sketch,
    shape: activeOpen,
    cam: makeCamera(),
    w: 900,
    h: 700,
    dimensionArea: { x: 0, y: 0, width: 900, height: 700 },
    draft: { cursor: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: false,
    cutting: false,
    banding: false,
    lengthLabelLayout: makeLengthLayout(),
    items,
  });
  const html = renderToStaticMarkup(createElement('svg', null, ...items));

  // Active open polyline shows straight segment "50" and outward radial arc leader + "R20"
  assert.ok(html.includes('>50<'), 'Active open polyline must show straight segment length badge 50');
  assert.ok(html.includes('data-dim-arc-leader="rad1"'), 'Active open polyline arc segment must show outward radial leader');
  assert.ok(html.includes('>R20<'), 'Active open polyline arc segment must show radius badge R20');

  // Settled open polyline in sk.done also shows its segment length & arc radius badges on canvas
  assert.ok(html.includes('data-open-done-dim="len0"'), 'Settled open polyline in done must render straight segment badge');
  assert.ok(html.includes('>45<'), 'Settled open polyline in done must show segment length 45');
  assert.ok(html.includes('data-open-done-dim="rad1"'), 'Settled open polyline in done must render arc radius badge');
});
