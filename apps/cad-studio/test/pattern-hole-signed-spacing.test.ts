import assert from 'node:assert/strict';
import test from 'node:test';
import { checkOutput, evaluateCadPart, faceGeometry, massPropertiesOf } from '@barocss/cad';
import { commands, editFields, type Ctx } from '@barocss/cad-model/app';
import { encodeStudioFile, readStudioFile, withNode } from '@barocss/cad-model/doc';
import { dropStaleMade, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, toPartDocument } from '@barocss/cad-model/engine';
import { prepareLinearPatternHoleEdit } from '../src/app/patternHoleSpacing';
import { wrapLinearFeaturePatternCommand, wrapLinearPatternCommand } from '../src/app/mcadAxisUnconstrainedCommands';

const ref = (node: number) => ({ node, side: 'solid' as const });
const original: StudioDoc = {
  format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {},
  nodes: [
    { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [50, 10], max: [54, 16] },
    { id: 'n1', kind: 'extrude', sketch: 0, height: 8 },
    { id: 'n2', kind: 'linear-pattern', parent: ref(1), axis: 'x', spacing: 16, count: 3 },
    { id: 'n3', kind: 'hole', parent: ref(2), radius: 1, center: [84, 13], face: 'n1.top@2' },
  ], outputs: { b3: ref(3) }, nextId: 4,
};

function prepare(doc: StudioDoc, spacing: number) {
  const field = editFields(doc.nodes, 2, doc.parameters).find(f => f.kind === 'number' && f.key === 'spacing');
  assert.ok(field?.kind === 'number');
  const nodes = field.set(doc.nodes, spacing);
  assert.ok(nodes?.[2].kind === 'linear-pattern');
  assert.equal(nodes[2].spacing, spacing);
  return prepareLinearPatternHoleEdit(doc, nodes, 2);
}
function apply(doc: StudioDoc, spacing: number): StudioDoc {
  const prepared = prepare(doc, spacing);
  if ('error' in prepared) throw Error(prepared.error.hint);
  return { ...doc, nodes: dropStaleMade(doc.nodes, prepared.nodes) };
}
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} versus ${expected}`);

function verify(doc: StudioDoc, centreX: number, expectedStockX: number[]) {
  const hole = doc.nodes[3];
  assert.ok(hole.kind === 'hole');
  assert.deepEqual(hole.center, [centreX, 13]);
  assert.equal(hole.face, 'n1.top@2');
  assert.deepEqual(doc.outputs, original.outputs);
  const { outputs } = evaluateCadPart(toPartDocument(doc));
  assert.equal(outputs.length, 1);
  const [body] = outputs;
  assert.ok(checkOutput(body).valid);
  const stockX = [...new Set(body.brep.vertices
    .filter(v => v.point[1] === 10 || v.point[1] === 16).map(v => v.point[0]))].sort((a,b) => a-b);
  assert.deepEqual(stockX, expectedStockX);
  const tops = body.brep.faces.filter(f => /^n1\.top(?:@\d+)?$/.test(f.name ?? ''))
    .map(f => [f.name, f.loops.length]).sort();
  assert.deepEqual(tops, [['n1.top',1],['n1.top@1',1],['n1.top@2',2]]);
  const walls = body.brep.faces.filter(f => f.name?.startsWith('n3.')).map(faceGeometry);
  assert.equal(walls.length, 2);
  for (const wall of walls) {
    assert.ok(wall.kind === 'cylinder');
    near(wall.c[0],centreX); near(wall.c[1],13); near(wall.r,1);
  }
  near(massPropertiesOf(body).volume, 576-8*Math.PI);
}

test('signed Linear Spacing keeps the active terminal bore on the same numbered copy after roundtrip', async () => {
  verify(original,84,[50,54,66,70,82,86]);
  const originalBytes = JSON.stringify(original);
  const rejected = prepare(original,0);
  assert.ok('error' in rejected);
  assert.match(rejected.error.hint,/Keep a gap between pattern copies/);
  assert.equal(JSON.stringify(original),originalBytes);

  const negative = apply(original,-16);
  verify(negative,20,[18,22,34,38,50,54]);
  const restored = await readStudioFile(encodeStudioFile(negative));
  assert.ok(!('error' in restored));
  assert.deepEqual(restored.doc,negative);
  verify(restored.doc,20,[18,22,34,38,50,54]);

  const reversed = apply(restored.doc,16);
  assert.deepEqual(reversed,original);
  verify(reversed,84,[50,54,66,70,82,86]);
});

test('#1498 linear feature pattern and linear body pattern flip direction via reverseDir while keeping spacing positive', () => {
  // Build stock 80x90x50 with a cut near +Y (y=+30) so -Y linear feature pattern cuts into the stock
  let doc: StudioDoc = {
    format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [-40, -45], max: [40, 45] },
      { id: 'n1', kind: 'extrude', sketch: 0, height: 50 },
      { id: 'n2', kind: 'hole', parent: ref(1), radius: 5, center: [0, 30], depth: 50 },
    ],
    outputs: { b2: ref(2) },
    nextId: 3,
  };
  const ev0 = evaluateDoc(doc, 0);
  assert.ok(ev0.ok);
  const volBefore = massPropertiesOf(evaluateCadPart(toPartDocument(doc)).outputs[0]!).volume;

  const baseFeatPat = commands.find(c => c.id === 'linear-feature-pattern')!;
  const wrappedFeatPat = wrapLinearFeaturePatternCommand(baseFeatPat);
  const ctx: Ctx = { doc, bodies: ev0.bodies, selection: { bodies: [0], faces: [], edges: [], sketches: [] } };

  // Reversed direction with positive spacing = 20 mm must succeed (no "Spacing must be positive" error!)
  const builtNegY = wrappedFeatPat.build!(ctx, { axis: 'y', spacing: 20, count: 3, reverseDir: 'yes' });
  const patNode = builtNegY.nodes[builtNegY.nodes.length - 1]!;
  assert.equal(patNode.kind, 'linear-feature-pattern');
  if (patNode.kind === 'linear-feature-pattern') {
    assert.equal(patNode.axis, 'y');
    assert.equal(patNode.spacing, -20);
    assert.equal(patNode.count, 3);
  }
  const evNegY = evaluateDoc(builtNegY, 0);
  assert.ok(evNegY.ok, 'reversed -Y linear-feature-pattern must evaluate cleanly');
  const volAfter = massPropertiesOf(evaluateCadPart(toPartDocument(builtNegY)).outputs[0]!).volume;
  assert.ok(volAfter < volBefore - 1000, `expected -Y pattern to remove real volume inside stock (${volBefore} -> ${volAfter})`);

  // Handle arrow must point along -Y when reverseDir is 'yes'
  const handles = wrappedFeatPat.handles!(ctx, { axis: 'y', spacing: 20, count: 3, reverseDir: 'yes' });
  assert.equal(handles.length, 1);
  assert.deepEqual(handles[0]!.dir, [0, -1, 0]);

  // Body linear-pattern with reverseDir='yes' and positive spacing=25 sets direction=[0,-1,0]
  const baseBodyPat = commands.find(c => c.id === 'linear-pattern')!;
  const wrappedBodyPat = wrapLinearPatternCommand(baseBodyPat);
  const builtBodyNegY = wrappedBodyPat.build!(ctx, { ...wrappedBodyPat.defaults!(ctx), axis: 'y', spacing: 25, count: 2, reverseDir: 'yes' });
  const bodyPatNode = builtBodyNegY.nodes[builtBodyNegY.nodes.length - 1]!;
  assert.equal(bodyPatNode.kind, 'linear-pattern');
  if (bodyPatNode.kind === 'linear-pattern') {
    assert.deepEqual(bodyPatNode.direction, [0, -1, 0]);
    assert.equal(bodyPatNode.spacing, 25);
  }
});
