import assert from 'node:assert/strict';
import test from 'node:test';
import { xyPlane } from '@barocss/cad-model/sketch';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { findSketchOpenEnds, openEndLabelOffsets } from '../src/sketch/openEnds';

const sketchWith = (shape: SketchShape | null, done: SketchShape[] = [], extra: Partial<SketchState> = {}): SketchState => ({
  plane: xyPlane(),
  tool: 'polygon',
  shape,
  done,
  ...extra,
});

test('D2015 marks only unclosed material Line/Arc chain ends and ignores closed shapes and open construction lines', () => {
  const closedRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const openConstruction: SketchShape = {
    kind: 'polygon',
    points: [[0, -10], [40, -10]],
    bulges: [0, 0],
    closed: false,
    construction: true,
  };
  const openArcChain: SketchShape = {
    kind: 'polygon',
    points: [[50, 0], [80, 0], [80, 20]],
    bulges: [0, 0.25, 0],
    closed: false,
  };
  const state = sketchWith(openArcChain, [closedRect, openConstruction]);
  const snapshot = JSON.stringify(state);

  const report = findSketchOpenEnds(state);
  assert.equal(JSON.stringify(state), snapshot, 'findSketchOpenEnds must not mutate sketch state');
  assert.equal(report.chains.length, 1);
  assert.equal(report.ends.length, 2);
  assert.deepEqual(report.ends.map(e => ({ label: e.label, role: e.role, point: e.point })), [
    { label: 'Open A', role: 'start', point: [50, 0] },
    { label: 'Open B', role: 'end', point: [80, 20] },
  ]);
});

test('D2015 matches Finish joinOpen semantics: closed joined chains produce 0 markers, partial joins mark only outer ends', () => {
  // Two separate open material chains whose ends meet to form a closed triangle.
  const partA: SketchShape = { kind: 'polygon', points: [[0, 0], [20, 0], [10, 15]], bulges: [0, 0, 0], closed: false };
  const partB: SketchShape = { kind: 'polygon', points: [[10, 15], [0, 0]], bulges: [0, 0], closed: false };
  assert.equal(findSketchOpenEnds(sketchWith(partB, [partA])).ends.length, 0);

  // Two open segments meeting at (20, 0) leave only (0, 0) and (20, 15) open.
  const seg1: SketchShape = { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [0, 0], closed: false };
  const seg2: SketchShape = { kind: 'polygon', points: [[20, 0], [20, 15]], bulges: [0, 0], closed: false };
  const partial = findSketchOpenEnds(sketchWith(seg2, [seg1]));
  assert.equal(partial.chains.length, 1);
  assert.deepEqual(partial.ends.map(e => e.point), [[0, 0], [20, 15]]);
});

test('D2015 never misdiagnoses closed self-intersecting polygons or band sketches as open ends', () => {
  const bowtie: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [20, 20], [20, 0], [0, 20]],
    bulges: [0, 0, 0, 0],
    closed: true,
  };
  assert.equal(findSketchOpenEnds(sketchWith(bowtie)).ends.length, 0);

  const openMaterial: SketchShape = { kind: 'polygon', points: [[0, 0], [10, 0]], bulges: [0, 0], closed: false };
  assert.equal(
    findSketchOpenEnds(sketchWith(openMaterial, [], { band: { version: 1, id: 'b1', sources: [], offset: 0, width: 2 } })).ends.length,
    0,
  );
});

test('D2015 labels multiple open chains distinctly and separates close screen-space label offsets', () => {
  const c1: SketchShape = { kind: 'polygon', points: [[0, 0], [10, 0]], bulges: [0, 0], closed: false };
  const c2: SketchShape = { kind: 'polygon', points: [[20, 0], [30, 0]], bulges: [0, 0], closed: false };
  const report = findSketchOpenEnds(sketchWith(c2, [c1]));
  assert.equal(report.chains.length, 2);
  assert.deepEqual(report.ends.map(e => e.label), ['Open 1A', 'Open 1B', 'Open 2A', 'Open 2B']);

  const offsets = openEndLabelOffsets([[100, 100], [112, 102]]);
  assert.equal(offsets.length, 2);
  assert.notEqual(Math.sign(offsets[0].dx), Math.sign(offsets[1].dx), 'close endpoints should push badges to opposite sides');
});

test('#1817 Extend (E) preserves H/V constraints and immediately updates openEndCount & DOF on boundary contact', async () => {
  const { extendAt } = await import('@barocss/cad-model/sketch');
  const { preserveConstraintsAfterTrim } = await import('../src/sketch/sketchTrimFallback');
  const { computeSketchDofReport } = await import('../src/sketch/sketchDofReport');
  const { computeSketchHealthSummary } = await import('../src/sketch/constraintContextBar');
  const { analyzeSketchDiagnostics } = await import('../src/sketch/sketchDiagnostics');

  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const openHoriz: SketchShape = {
    kind: 'polygon',
    points: [[50, 15], [80, 15]],
    bulges: [0, 0],
    closed: false,
    hv: { h: [0], v: [] },
  };
  const beforeSketch = sketchWith(openHoriz, [rect]);
  const beforeEnds = findSketchOpenEnds(beforeSketch);
  assert.equal(beforeEnds.ends.length, 2, 'before extend both endpoints of the open line are open');
  const beforeDof = computeSketchDofReport(sketchWith(openHoriz));
  assert.equal(beforeDof?.dof, 3, '2-point open line with H constraint has 3 DOF');

  // Extend the left end [50, 15] toward the rectangle's right edge x = 40
  const extended = extendAt([rect, openHoriz], [51, 15], 2);
  assert.ok(!('error' in extended), `expected extendAt to succeed, got ${'error' in extended ? extended.error : ''}`);
  if ('error' in extended) throw new Error(extended.error);

  const preserved = preserveConstraintsAfterTrim([rect, openHoriz], extended.shapes);
  const extendedLine = preserved.find(
    (s): s is Extract<SketchShape, { kind: 'polygon' }> => s.kind === 'polygon' && !s.closed,
  );
  assert.ok(extendedLine, 'expected surviving extended open line');
  assert.deepEqual(extendedLine.hv?.h, [0], 'H constraint MUST survive Extend (E)');

  const afterSketch = sketchWith(null, preserved, { tool: 'extend' });
  const afterEnds = findSketchOpenEnds(afterSketch);
  assert.equal(afterEnds.ends.length, 1, 'extended endpoint touching rectangle edge must drop open ends 2 -> 1');
  assert.deepEqual(afterEnds.ends[0]?.point, [80, 15]);

  const afterHealth = computeSketchHealthSummary(afterSketch);
  assert.equal(afterHealth.openEndCount, 1);
  const afterDiag = analyzeSketchDiagnostics(afterSketch);
  assert.equal(afterDiag.openEndCount, 1);

  // Extended line's own DOF drops from 3 -> 2 because its left endpoint now rests on the rectangle edge
  const lineOnlyAfterDof = computeSketchDofReport({
    ...afterSketch,
    shape: extendedLine,
    done: [{ ...rect, construction: false }],
  });
  const rectAloneDof = computeSketchDofReport(sketchWith(rect))?.dof ?? 0;
  assert.equal((lineOnlyAfterDof?.dof ?? 0) - rectAloneDof, 2, 'extended H line touching boundary edge drops DOF 3 -> 2');
});
