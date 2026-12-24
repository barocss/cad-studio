import test from 'node:test';
import assert from 'node:assert/strict';
import { patternAutoFrameBounds } from '../src/viewport/patternAutoFrame';

test('patternAutoFrameBounds frames linear-pattern when copies and handles extend past source bounds', () => {
  const source = [{ min: [0, 0, 0] as [number, number, number], max: [64, 32, 8] as [number, number, number] }];
  const preview = [{ min: [0, 0, 0] as [number, number, number], max: [208, 32, 8] as [number, number, number] }];
  const handles: [number, number, number][] = [[104, 16, 4], [208, 16, 4]];

  const box = patternAutoFrameBounds('linear-pattern', source, preview, handles);
  assert.ok(box, 'expected framing box for linear-pattern');
  assert.ok(box.min[0] < 0 && box.max[0] > 208, `expected padded X range covering handles, got ${JSON.stringify(box)}`);

  // Non-pattern commands never trigger auto-frame.
  assert.equal(patternAutoFrameBounds('extrude', source, preview, handles), null);

  // If preview stays within source bounds, do not move camera.
  assert.equal(patternAutoFrameBounds('linear-pattern', source, source, [[32, 16, 4]]), null);
});

test('patternAutoFrameBounds frames structural table frame preview including all 4 vertical legs (#1398)', () => {
  const tablePreview = [
    { min: [-20, -20, 0] as [number, number, number], max: [20, 20, 720] as [number, number, number] },
    { min: [580, -20, 0] as [number, number, number], max: [620, 20, 720] as [number, number, number] },
    { min: [580, 380, 0] as [number, number, number], max: [620, 420, 720] as [number, number, number] },
    { min: [-20, 380, 0] as [number, number, number], max: [20, 420, 720] as [number, number, number] },
    { min: [14, -20, 680] as [number, number, number], max: [586, 20, 720] as [number, number, number] },
  ];
  const box = patternAutoFrameBounds('frame', [], tablePreview, [[300, 200, 700]]);
  assert.ok(box, 'expected framing box for table frame preview');
  assert.ok(box.min[2] < 0 && box.max[2] > 720, `expected full leg height Z range (0..720), got ${JSON.stringify(box)}`);
});
