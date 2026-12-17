import test from 'node:test';
import assert from 'node:assert/strict';
import { findNearestDrawingSnap } from '../src/drawing/linearDimensionSnap';
import { preflightLouverParams } from '../src/sheetmetal/louverPreflight';
import { resolvePreferredPick } from '../src/viewport/pickPriority';
import {
  resolveSketchToolHotkey,
  validateSketchRectangle,
} from '../src/sketch/degenerateRectGuard';

test('#734: snaps linear dimension clicks to nearest drawing endpoint or center', () => {
  const targets = [
    { id: 'end_1', kind: 'endpoint' as const, x: 100, y: 50 },
    { id: 'center_1', kind: 'center' as const, x: 130, y: 50 },
  ];
  const hit = findNearestDrawingSnap(102, 48, targets, 8);
  assert.equal(hit.snapped, true);
  assert.equal(hit.target?.id, 'end_1');

  const miss = findNearestDrawingSnap(200, 200, targets, 8);
  assert.equal(miss.snapped, false);
});

test('#696: validates sheet-metal louver parameters with concrete numeric guidance', () => {
  const ok = preflightLouverParams({
    lengthMm: 20,
    widthMm: 8,
    heightMm: 3,
    sheetThicknessMm: 1.5,
    hostFaceLengthMm: 60,
    hostFaceWidthMm: 40,
  });
  assert.equal(ok.ok, true);

  const tooBig = preflightLouverParams({
    lengthMm: 58,
    widthMm: 8,
    heightMm: 3,
    sheetThicknessMm: 1.5,
    hostFaceLengthMm: 60,
    hostFaceWidthMm: 40,
    marginMm: 2,
  });
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.code, 'EXCEEDS_HOST_FACE');
  assert.match(tooBig.message ?? '', /56x36mm/);

  const tooThin = preflightLouverParams({
    lengthMm: 20,
    widthMm: 8,
    heightMm: 0.5,
    sheetThicknessMm: 1.5,
    hostFaceLengthMm: 60,
    hostFaceWidthMm: 40,
  });
  assert.equal(tooThin.ok, false);
  assert.equal(tooThin.code, 'HEIGHT_TOO_SMALL');
});

test('#690: prioritizes solid faces over sketch curves when Draft tool is active', () => {
  const candidates = [
    { id: 'sketch_line_1', kind: 'sketch-curve' as const, depth: 5 },
    { id: 'side_face_1', kind: 'face' as const, depth: 8 },
  ];
  assert.equal(resolvePreferredPick('draft', candidates)?.id, 'side_face_1');
  assert.equal(resolvePreferredPick('select', candidates)?.id, 'sketch_line_1');
});

test('#678: rejects degenerate 0x0 and 11x0 rectangles and resolves L/C/I hotkeys', () => {
  assert.equal(validateSketchRectangle(10, 10, 10, 10).valid, false);
  assert.equal(validateSketchRectangle(0, 5, 11, 5).valid, false);
  assert.equal(validateSketchRectangle(0, 0, 20, 15).valid, true);

  assert.equal(resolveSketchToolHotkey('L'), 'line');
  assert.equal(resolveSketchToolHotkey('c'), 'circle');
  assert.equal(resolveSketchToolHotkey('I'), 'inspect');
  assert.equal(resolveSketchToolHotkey('z'), null);
});
