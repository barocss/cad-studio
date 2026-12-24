import { enMessages, koMessages } from '../src/i18n/locales/index.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  applyPrecisionCommitToCircle,
  applyPrecisionCommitToLinePolygon,
  applyPrecisionCommitToRectangle,
  applyPrecisionKey,
  constrainCentreArcByPrecision,
  constrainCircleByPrecision,
  constrainPointByPrecisionLine,
  constrainRectByPrecision,
  createPrecisionDrawState,
  parsePrecisionExpression,
  type PrecisionDrawState,
} from '../src/sketch/precisionDrawInput';

const APP_ROOT = process.cwd();

function typeSequence(
  initial: PrecisionDrawState,
  keys: readonly string[],
  parameters: Readonly<Record<string, number>> = {},
): { state: PrecisionDrawState; lastAction: string } {
  let state = initial;
  let lastAction = 'none';
  for (const key of keys) {
    const res = applyPrecisionKey(state, key, key, parameters, false);
    state = res.state;
    lastAction = res.action;
  }
  return { state, lastAction };
}

test('#201 Line segment: Tab switches length <-> angle, Enter commits exact geometry + solver driving dimensions', () => {
  // 1. Oblique segment: 50 mm @ 30 deg
  const { state, lastAction } = typeSequence(createPrecisionDrawState('line'), ['5', '0', 'Tab', '3', '0', 'Enter']);
  assert.equal(lastAction, 'commit');
  assert.equal(state.locks.length?.value, 50);
  assert.equal(state.locks.angle?.value, 30);

  const constrained = constrainPointByPrecisionLine([0, 0], [10, 80], state);
  assert.ok(Math.abs(constrained.point[0] - 50 * Math.cos(Math.PI / 6)) < 1e-4);
  assert.ok(Math.abs(constrained.point[1] - 25) < 1e-4);

  const committed = applyPrecisionCommitToLinePolygon(null, [0, 0], constrained.point, state);
  assert.equal(committed.lengths?.[0], 50, 'Locked length must emit driving length constraint');
  assert.ok((committed.rules?.length ?? 0) >= 2, 'Locked length + oblique angle must emit solver dx/dy rules');

  // 2. Horizontal segment: 40 mm @ 0 deg -> emits hv.h lock
  const horiz = typeSequence(createPrecisionDrawState('line'), ['4', '0', 'Tab', '0', 'Enter']);
  const horizPt = constrainPointByPrecisionLine([0, 0], [5, 12], horiz.state);
  const horizPoly = applyPrecisionCommitToLinePolygon(null, [0, 0], horizPt.point, horiz.state);
  assert.equal(horizPoly.lengths?.[0], 40);
  assert.ok(horizPoly.hv?.h.includes(0), '0° angle lock must add horizontal hv constraint');
});

test('#201 Segment drawn without typing remains unconstrained (free to dimension later)', () => {
  const free = applyPrecisionCommitToLinePolygon(null, [0, 0], [37.5, 14.2], null);
  assert.equal(free.lengths, undefined);
  assert.equal(free.hv, undefined);
  assert.equal(free.rules, undefined);
  assert.deepEqual(free.points, [[0, 0], [37.5, 14.2]]);
});

test('#201 Formula & variable expressions (`2*width+5mm`), live Backspace edit, and Escape unlock', () => {
  const parsed = parsePrecisionExpression('2*width+5mm', { width: 20 }, { key: 'length', unit: 'mm', positiveOnly: true });
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value, 45);
    assert.equal(parsed.expression, '2*width+5');
  }

  // Live editing with Backspace updates locked preview immediately; Esc clears lock cleanly
  let st = createPrecisionDrawState('line');
  st = applyPrecisionKey(st, '5', 'Digit5').state;
  st = applyPrecisionKey(st, '0', 'Digit0').state;
  assert.equal(st.locks.length?.value, 50);
  st = applyPrecisionKey(st, 'Backspace', 'Backspace').state;
  assert.equal(st.locks.length?.value, 5);
  st = applyPrecisionKey(st, '8', 'Digit8').state;
  assert.equal(st.locks.length?.value, 58);

  const esc = applyPrecisionKey(st, 'Escape', 'Escape');
  assert.equal(esc.action, 'cancel');
  assert.equal(esc.state.locks.length, undefined);
});

test('#201 Arc (radius + sweep) and Circle (diameter) precision typing', () => {
  // Center Arc radius = 25 mm
  const arcR = typeSequence(createPrecisionDrawState('arc-radius'), ['2', '5', 'Enter']);
  assert.equal(arcR.lastAction, 'commit');
  const rConstrained = constrainCentreArcByPrecision([0, 0], undefined, 0, [10, 0], arcR.state);
  assert.equal(rConstrained.radius, 25);
  assert.deepEqual(rConstrained.startPoint, [25, 0]);

  // Center Arc sweep = 90 deg
  const arcS = typeSequence(createPrecisionDrawState('arc-sweep'), ['9', '0', 'Enter']);
  assert.equal(arcS.lastAction, 'commit');
  const sConstrained = constrainCentreArcByPrecision([0, 0], [25, 0], 0.5, [0, 25], arcS.state);
  assert.ok(Math.abs(sConstrained.sweepRad - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(sConstrained.endPoint[0]) < 1e-4 && Math.abs(sConstrained.endPoint[1] - 25) < 1e-4);

  // Circle diameter = 12 mm -> r = 6 mm
  const circ = typeSequence(createPrecisionDrawState('circle'), ['1', '2', 'Enter']);
  assert.equal(circ.lastAction, 'commit');
  const cConstrained = constrainCircleByPrecision([10, 10], [12, 10], circ.state);
  assert.equal(cConstrained.diameter, 12);
  assert.equal(cConstrained.r, 6);
});

test('#201 Regression E2E flow: Rectangle (80×50) + 4 Corner Holes (Ø6) completed purely via precision typing', () => {
  // 1. Rectangle 80 × 50 via Tab + Enter
  const rectSeq = typeSequence(createPrecisionDrawState('rectangle'), ['8', '0', 'Tab', '5', '0', 'Enter']);
  assert.equal(rectSeq.lastAction, 'commit');
  const baseRect = { kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [10, 10] as [number, number] };
  const previewRect = constrainRectByPrecision(baseRect.a, [12, 7], rectSeq.state);
  assert.equal(previewRect.width, 80);
  assert.equal(previewRect.height, 50);
  const finalRect = applyPrecisionCommitToRectangle(baseRect, [12, 7], rectSeq.state);
  assert.deepEqual(finalRect.a, [0, 0]);
  assert.deepEqual(finalRect.b, [80, 50]);

  // 2. Four corner holes (Ø6 mm each) via precision typing
  const holeCenters: readonly [number, number][] = [
    [10, 10],
    [70, 10],
    [70, 40],
    [10, 40],
  ];
  const holes = holeCenters.map(center => {
    const seq = typeSequence(createPrecisionDrawState('circle'), ['6', 'Enter']);
    assert.equal(seq.lastAction, 'commit');
    return applyPrecisionCommitToCircle({ kind: 'circle', c: center, r: 1 }, [center[0] + 1, center[1]], seq.state);
  });
  assert.equal(holes.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(holes[i].c, holeCenters[i]);
    assert.equal(holes[i].r, 3, 'Ø6 mm typed diameter must produce r = 3 mm');
  }
});

test('#201 EN/KO i18n parity and zero third-party trademarks in precision drawing code', () => {
  const en = enMessages as Record<string, string>;
  const ko = koMessages as Record<string, string>;
  for (const key of [
    'sketchPrecision.length',
    'sketchPrecision.angle',
    'sketchPrecision.width',
    'sketchPrecision.height',
    'sketchPrecision.diameter',
    'sketchPrecision.radius',
    'sketchPrecision.sweep',
    'sketchPrecision.hintTabEnterEsc',
  ]) {
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en.json missing ${key}`);
    assert.ok(typeof ko[key] === 'string' && ko[key].length > 0, `ko.json missing ${key}`);
  }
  const src = readFileSync(resolve(APP_ROOT, 'src/sketch/precisionDrawInput.ts'), 'utf8');
  assert.equal(/figma|solidworks|fusion360|shapr|plasticity|onshape/i.test(src), false, 'Zero third-party trademarks allowed');
});

test('#1520 Center Arc (carc) 270° angle lock + Enter commits major arc immediately without extra canvas click', async () => {
  const { buildCentreArcCommitFromPrecision } = await import('../src/sketch/precisionDrawInput');

  // 1. Typing '270' then pressing Enter commits on the very first Enter.
  const typed = typeSequence(createPrecisionDrawState('arc-sweep'), ['2', '7', '0', 'Enter']);
  assert.equal(typed.lastAction, 'commit');
  assert.equal(typed.state.locks.sweep?.value, 270);

  const arc = buildCentreArcCommitFromPrecision([0, 0], [10, 0], 0, [10, 0], typed.state);
  assert.ok(arc, '270° Center Arc Enter commit must produce a valid open arc polygon');
  assert.equal(arc.kind, 'polygon');
  assert.equal(arc.closed, false);
  assert.equal(arc.points.length, 2);
  assert.deepEqual(arc.points[0], [10, 0]);
  assert.ok(Math.abs(arc.points[1][0] - 0) < 1e-4 && Math.abs(arc.points[1][1] - (-10)) < 1e-4, `Expected endpoint [0, -10], got ${JSON.stringify(arc.points[1])}`);
  assert.ok(Math.abs((arc.bulges?.[0] ?? 0) - Math.tan((3 * Math.PI) / 8)) < 1e-6, '270° major arc bulge must equal tan(67.5°)');
  assert.equal(arc.radii?.[0], 10);
  assert.equal(arc.dimHints?.arcTool, 'carc');

  // 2. Locking '270' via Tab (badge shown: 🔒 호 각도: 270°) then pressing Enter also commits immediately.
  const locked = typeSequence(createPrecisionDrawState('arc-sweep'), ['2', '7', '0', 'Tab']);
  assert.equal(locked.lastAction, 'update');
  assert.equal(locked.state.locks.sweep?.value, 270);
  const enterAfterLock = applyPrecisionKey(locked.state, 'Enter', 'Enter');
  assert.equal(enterAfterLock.handled, true);
  assert.equal(enterAfterLock.action, 'commit');
  const arcAfterLock = buildCentreArcCommitFromPrecision([0, 0], [10, 0], 0, [10, 0], enterAfterLock.state);
  assert.ok(arcAfterLock);
  assert.equal(arcAfterLock.dimHints?.arcTool, 'carc');
});
