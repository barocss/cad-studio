import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { analyzeFeatureDependencies } from '../src/app/featureDependencyGraph';

function sampleParametricDoc(): StudioDoc {
  return {
    format: 'barocss-cad-model',
    schema: 4,
    parameters: { h: 20 },
    nodes: [
      {
        kind: 'sketch',
        plane: { origin: [0, 0, 0], normal: [0, 0, 1], x: [1, 0, 0] },
        profile: 'rect',
        w: 40,
        h: 30,
      },
      {
        kind: 'extrude',
        sketch: 0,
        d: 'h',
      },
      {
        kind: 'fillet',
        parent: { node: 1 },
        edges: [{ ref: { node: 1 }, edge: 0 }],
        r: 3,
      },
      {
        kind: 'shell',
        parent: { node: 2 },
        faces: [{ ref: { node: 2 }, face: 0 }],
        t: 2,
      },
    ] as unknown as StudioDoc['nodes'],
    mates: [
      { id: 'mate-1', kind: 'coincident', a: { node: 2 }, b: { instance: 'inst-1' } },
    ] as unknown as StudioDoc['mates'],
    drawing: {
      dimensions: [
        { id: 'dim-1', target: { node: 3 }, value: 40 },
        { id: 'dim-2', target: { node: 99 }, value: 10 },
      ],
    } as unknown as StudioDoc['drawing'],
  };
}

test('analyzeFeatureDependencies computes direct/indirect parents and direct/cascade children', () => {
  const doc = sampleParametricDoc();

  // Root sketch (node 0)
  const sketchReport = analyzeFeatureDependencies(doc, 0);
  assert.ok(sketchReport);
  assert.equal(sketchReport.parents.length, 0);
  assert.deepEqual(sketchReport.children.map(c => c.index), [1, 2, 3]);
  assert.equal(sketchReport.children[0].direct, true);
  assert.equal(sketchReport.children[1].direct, false);
  assert.equal(sketchReport.children[2].direct, false);
  assert.deepEqual(sketchReport.affectedNodeIndices, [0, 1, 2, 3]);
  assert.equal(sketchReport.impactedMates.length, 1);
  assert.equal(sketchReport.impactedDrawingCount, 1);

  // Mid-tree extrude (node 1)
  const extrudeReport = analyzeFeatureDependencies(doc, 1);
  assert.ok(extrudeReport);
  assert.equal(extrudeReport.parents.length, 1);
  assert.equal(extrudeReport.parents[0].index, 0);
  assert.equal(extrudeReport.parents[0].direct, true);
  assert.equal(extrudeReport.parents[0].relation, 'sketch');
  assert.deepEqual(extrudeReport.children.map(c => c.index), [2, 3]);
  assert.equal(extrudeReport.children[0].direct, true);
  assert.equal(extrudeReport.children[0].relation, 'face/edge');
  assert.equal(extrudeReport.children[1].direct, false);

  // Leaf shell (node 3)
  const shellReport = analyzeFeatureDependencies(doc, 3);
  assert.ok(shellReport);
  assert.deepEqual(shellReport.parents.map(p => p.index), [0, 1, 2]);
  assert.equal(shellReport.parents.find(p => p.index === 2)?.direct, true);
  assert.equal(shellReport.parents.find(p => p.index === 1)?.direct, false);
  assert.equal(shellReport.parents.find(p => p.index === 0)?.direct, false);
  assert.equal(shellReport.children.length, 0);
  assert.equal(shellReport.impactedMates.length, 0);
  assert.equal(shellReport.impactedDrawingCount, 1);
});

test('analyzeFeatureDependencies returns null for out-of-bounds node index', () => {
  const doc = sampleParametricDoc();
  assert.equal(analyzeFeatureDependencies(doc, -1), null);
  assert.equal(analyzeFeatureDependencies(doc, 99), null);
});

test('#1361 analyzeFeatureDependencies collapses internal 3-node Mirror helper translates in children while preserving full cascade', () => {
  const doc: StudioDoc = {
    ...emptyDoc(),
    nextId: 5,
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
      { id: 'n1', kind: 'extrude', sketch: 0, height: 10 },
      { id: 'n2', kind: 'translate', parent: { node: 1, side: 'solid' }, offset: [0, -24, 0] },
      { id: 'n3', kind: 'mirror', parent: { node: 2, side: 'solid' }, plane: 'xz' },
      { id: 'n4', kind: 'translate', parent: { node: 3, side: 'solid' }, offset: [0, 24, 0], made: { command: 'mirror', values: { plane: 'xz', at: 24 }, nodes: 3 } },
    ],
    outputs: { b0: { node: 4, side: 'solid' } },
  };
  const report = analyzeFeatureDependencies(doc, 1);
  assert.ok(report);
  assert.equal(report.children.length, 1, '3-node Mirror recipe should appear as a single Mirror dependent');
  assert.equal(report.children[0]?.index, 4);
  assert.equal(report.children[0]?.kind, 'mirror');
  assert.equal(report.children[0]?.direct, true);
  assert.deepEqual(report.affectedNodeIndices, [1, 2, 3, 4], 'cascade deletion still includes all 3 mirror recipe nodes');
});
