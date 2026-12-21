import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  HUD_BUSY_HOLD_MS,
  HUD_DRAG_BUSY_HOLD_MS,
  holdHudPreview,
  type HudPreviewHold,
} from '../src/app/hudPreviewHold';
import { presentedActive } from '../src/state/heldPreview';
import {
  HANDLE_VALUE_BOX_HYSTERESIS_PX,
  clampHandleValueBoxPosition,
  type HandleValueBoxQuadrant,
} from '../src/viewport/HandleValueBox';

type Active = import('../src/app/commandState').Active;

const cmd = { id: 'extrude' };
const ctx = { doc: {} };

test('HUD_DRAG_BUSY_HOLD_MS is at least 600ms and holds preview ok across heavy boolean drag ticks', () => {
  assert.ok(HUD_DRAG_BUSY_HOLD_MS >= 600, `expected HUD_DRAG_BUSY_HOLD_MS >= 600, got ${HUD_DRAG_BUSY_HOLD_MS}`);
  assert.equal(HUD_BUSY_HOLD_MS, 250, 'default hover hold stays 250ms');

  const okAnswer = {
    cmd,
    ctx,
    values: { distance: 10, op: 'join' },
    preview: 'ok',
    extrudeResult: { target: 'Bracket-01', pieces: 1, solid: true },
  } as unknown as Active;

  let hold: HudPreviewHold | null = holdHudPreview(null, cmd, ctx, 'ok', true, 0, HUD_DRAG_BUSY_HOLD_MS, okAnswer);
  // Simulate 15 continuous drag ticks spanning 600ms while a slow boolean Join worker reply is in flight.
  for (let step = 1; step <= 15; step++) {
    const now = step * 40;
    hold = holdHudPreview(hold, cmd, ctx, 'busy', true, now, HUD_DRAG_BUSY_HOLD_MS);
    assert.equal(hold.shown, 'ok', `step ${step} (${now}ms) must stay 'ok' without flashing 'busy'`);
  }
  // Once held busy exceeds HUD_DRAG_BUSY_HOLD_MS, it falls back to 'busy'.
  hold = holdHudPreview(hold, cmd, ctx, 'busy', true, 40 + HUD_DRAG_BUSY_HOLD_MS + 10, HUD_DRAG_BUSY_HOLD_MS);
  assert.equal(hold.shown, 'busy');
});

test('presentedActive preserves extrudeResult, filletScope, chamferScope, and flangeFlatWarning during held busy ticks', () => {
  const extrudeResult = { target: 'Bracket-01', pieces: 1, solid: true };
  const filletScope = { picked: ['e1', 'e2'], added: ['e3'], radius: 2 };
  const chamferScope = { picked: ['e1'], added: ['e2'] };
  const flangeFlatWarning = { ctx, values: { length: 12 }, reason: 'Overlap in bend relief' };

  const answered = {
    cmd,
    ctx,
    values: { distance: 10, op: 'join' },
    preview: 'ok',
    extrudeResult,
    filletScope,
    chamferScope,
    flangeFlatWarning,
  } as unknown as Active;

  const okHold = holdHudPreview(null, cmd, ctx, 'ok', true, 0, HUD_DRAG_BUSY_HOLD_MS, answered);
  const busyHold = holdHudPreview(okHold, cmd, ctx, 'busy', true, 32, HUD_DRAG_BUSY_HOLD_MS);

  const draggingTick = {
    cmd,
    ctx,
    values: { distance: 14, op: 'join' },
    preview: 'busy',
    extrudeResult: undefined,
    filletScope: undefined,
    chamferScope: undefined,
    flangeFlatWarning: undefined,
  } as unknown as Active;

  const shown = presentedActive(draggingTick, busyHold);
  assert.equal(shown.preview, 'ok');
  assert.equal(shown.values, draggingTick.values, 'live dragged values remain current');
  assert.deepEqual(shown.extrudeResult, extrudeResult, 'Target/Result row stays mounted (no 48px vertical bounce)');
  assert.deepEqual(shown.filletScope, filletScope, 'Fillet scope stays mounted during held drag');
  assert.deepEqual(shown.chamferScope, chamferScope, 'Chamfer scope stays mounted during held drag');
  assert.deepEqual(shown.flangeFlatWarning, flangeFlatWarning, 'Flange flat warning stays mounted during held drag');
});

test('clampHandleValueBoxPosition prevents quadrant ping-pong via 32px hysteresis and locks quadrant during active drag', () => {
  assert.ok(HANDLE_VALUE_BOX_HYSTERESIS_PX >= 32);
  const bounds = { left: 0, top: 0, right: 1000, bottom: 700 };

  // Start right-below near the right threshold (1000 - 12 - 224 - 18 = 746).
  const initial = clampHandleValueBoxPosition([740, 610], 1000, 700, bounds);
  assert.equal(initial.sideX, 'right');
  assert.equal(initial.sideY, 'below');

  // Jitter 20px past the right/bottom threshold (< 32px hysteresis): must NOT flip!
  const jittered = clampHandleValueBoxPosition([766, 636], 1000, 700, bounds, initial, false);
  assert.equal(jittered.sideX, 'right', 'within 32px hysteresis must stay on right');
  assert.equal(jittered.sideY, 'below', 'within 32px hysteresis must stay below');

  // Far past hysteresis (> 32px) when NOT drag-locked: flips cleanly to left-above.
  const far = clampHandleValueBoxPosition([820, 680], 1000, 700, bounds, initial, false);
  assert.equal(far.sideX, 'left');
  assert.equal(far.sideY, 'above');

  // During active drag with lockQuadrant=true: never flips across 15 continuous steps even near edge.
  const locked: HandleValueBoxQuadrant = { sideX: initial.sideX, sideY: initial.sideY };
  for (let step = 0; step < 15; step++) {
    const pos = clampHandleValueBoxPosition([720 + step * 15, 580 + step * 8], 1000, 700, bounds, locked, true);
    assert.equal(pos.sideX, 'right', `step ${step} must stay locked on right`);
    assert.equal(pos.sideY, 'below', `step ${step} must stay locked below`);
    assert.ok(pos.left >= 12 && pos.left + 224 <= 988, `step ${step} stays clamped horizontally`);
    assert.ok(pos.top >= 12 && pos.top + 58 <= 688, `step ${step} stays clamped vertically`);
  }
});

test('Hud.tsx reads presented view metadata and Viewport suppresses SSAO/hover during gizmo drag', () => {
  const hudSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /shownExtrudeResult = \(preview === 'ok' \|\| preview === 'busy'\)/, 'Hud keeps extrudeResult mounted across ok/busy transitions');
  assert.match(hudSrc, /edgeScope = \(preview === 'ok' \|\| preview === 'busy'\)/, 'Hud keeps filletScope / chamferScope mounted across ok/busy transitions');

  const vpSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/viewport/Viewport.tsx'), 'utf8');
  assert.match(vpSrc, /setGizmoInteracting/, 'Viewport wires setGizmoInteracting for gizmo handle drags');
  const pointerSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/viewport/viewportPointerInput.ts'), 'utf8');
  assert.match(pointerSrc, /setGizmoInteracting\?\.\(true\)/, 'gizmo drag enables interacting mode');
  assert.match(pointerSrc, /setGizmoInteracting\?\.\(false\)/, 'gizmo release/cancel restores interacting mode');
});
