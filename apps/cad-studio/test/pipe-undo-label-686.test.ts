import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/engine/doc';
import { describeHistoryAction } from '../src/state/studioHistoryControls';

test('#686: editing both outer diameter and wall thickness on a hollow Pipe labels Undo/Redo as Pipe edit', () => {
  const base = emptyDoc();
  const makePipeDoc = (outerR: number, wall: number): StudioDoc => ({
    ...base,
    nodes: [
      { kind: 'sketch', plane: 'xy', shapes: [{ kind: 'polygon', points: [[0, 0], [40, 0]], bulges: [0, 0], closed: false }] } as never,
      { kind: 'sketch', plane: 'yz', shapes: [{ kind: 'circle', c: [0, 0], r: outerR }] } as never,
      { kind: 'sweep', sketch: 1, path: 0 } as never,
      { kind: 'shell', target: 2, thickness: wall, made: { command: 'pipe', nodes: 3 } } as never,
    ],
  });

  const before = makePipeDoc(6, 1);
  const after = makePipeDoc(8, 2);

  const koLabel = describeHistoryAction(before, after, 'ko');
  assert.ok(koLabel.includes('파이프'), `Expected Korean Pipe edit label, got: ${koLabel}`);
  assert.ok(!koLabel.includes('circle'), `Must not leak raw circle sketch label, got: ${koLabel}`);

  const enLabel = describeHistoryAction(before, after, 'en');
  assert.ok(/pipe/i.test(enLabel), `Expected English Pipe edit label, got: ${enLabel}`);
});
