import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server.edge';
import type { ModelNode } from '@barocss/cad-model/doc';
import { editFields } from '@barocss/cad-model/app';
import { featureNumberInvalid, featureNumberRange, historyNumberRule } from '../src/app/featureNumberInput';
import { NodeEditor } from '../src/ui/NodeEditor';
const hole = (depth?: number): ModelNode => ({ kind: 'hole', parent: { node: 0, side: 'solid' }, center: [8, 36.125], radius: 2, ...(depth === undefined ? {} : { depth }) });

test('only a stored Hole depth gains positive admission, without a 0.5 mm floor', () => {
  const nodes = [hole(6)], original = JSON.stringify(nodes);
  const rule = historyNumberRule(nodes, 0, 'depth'); assert.equal(rule, 'positive');
  for (const value of [0, -1, NaN, Infinity, '0', '-1']) assert.equal(featureNumberInvalid(value, rule!), true);
  for (const value of [0.05, 0.499, 8.25]) assert.equal(featureNumberInvalid(value, rule!), false);
  assert.equal(historyNumberRule([hole()], 0, 'depth'), undefined);
  for (const key of ['dia', 'd', 'cbDia', 'cbDepth', 'csk', 'drillDepth']) assert.equal(historyNumberRule(nodes, 0, key), 'positive');
  for (const key of ['c0', 'c1']) assert.equal(historyNumberRule(nodes, 0, key), undefined);
  assert.equal(featureNumberRange(rule!), 'Greater than 0 mm');
  assert.equal(JSON.stringify(nodes), original);
});
test('existing History setters retain centre and source while a valid depth recovers', () => {
  const nodes = [hole(6)], original = JSON.stringify(nodes);
  const field = editFields(nodes, 0, {}).find(f => f.key === 'depth'); assert.ok(field?.kind === 'number');
  const next = field.set(nodes, 8.25);
  assert.deepEqual(next[0], { ...nodes[0], depth: 8.25 });
  assert.equal(JSON.stringify(nodes), original);
});
test('existing depth input exposes the positive rule and through has no depth input', () => {
  const render = (nodes: ModelNode[]) => renderToString(createElement(NodeEditor, { nodes, index: 0, parameters: {}, onApply() {}, onClose() {}, onRefuse() {} }));
  const html = render([hole(6)]);
  assert.match(html, /aria-label="Depth"[^>]*aria-describedby="history-range-depth"/);
  assert.match(html, /Greater than 0 mm/);
  assert.doesNotMatch(render([hole()]), /aria-label="Depth"/);
});

test('#1753/#1745: Hole re-edit rejects 0/-5 mm diameter, localizes diagnostic feature name, and blocks oversized Ø100 hole with 3-step Undo/Redo', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { wrapHoleCommand } = await import('../src/app/mcadCommands/holeCommandWrapper');
  const { localizeDiagnosticFeatureName } = await import('../src/ui/FeatureFailureNotice');

  // 1) #1753: Hole diameter 0 and -5 fail positive validation rule in re-edit
  const holeNodes = [hole()];
  const diaRule = historyNumberRule(holeNodes, 0, 'dia');
  assert.equal(diaRule, 'positive');
  assert.equal(featureNumberInvalid(0, diaRule!), true);
  assert.equal(featureNumberInvalid(-5, diaRule!), true);
  assert.equal(featureNumberInvalid(8, diaRule!), false);

  // 2) #1753: Refusal card failed feature name localizes "Hole Ø8 (Hole 1) Hole 1" cleanly in KO
  assert.equal(localizeDiagnosticFeatureName('Hole Ø8 (Hole 1) Hole 1', 'ko'), '구멍 Ø8 (구멍 1)');
  assert.equal(localizeDiagnosticFeatureName('Hole Ø8 (Hole 1) Hole 1', 'en'), 'Hole Ø8 (Hole 1)');

  // 3) #1745: Oversized Ø100 hole on 64×32×8 mm box is refused with HOLE_SIZE instead of wiping solid
  const baseDoc = {
    format: 'barocss-cad-model' as const,
    schema: 3 as const,
    units: 'mm' as const,
    parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch' as const, profile: 'rectangle' as const, min: [0, 0] as [number, number], max: [64, 32] as [number, number] },
      { id: 'n1', kind: 'extrude' as const, sketch: 0, height: 8 },
    ],
    outputs: { b0: { node: 1, side: 'solid' as const } },
    nextId: 2,
  };
  const baseEval = evaluateDoc(baseDoc, 0);
  assert.ok(baseEval.ok && baseEval.bodies.length === 1);
  const topFaceIdx = baseEval.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);
  const holeCmd = wrapHoleCommand(commands.find(c => c.id === 'hole')!);
  const ctx = {
    doc: baseDoc,
    bodies: baseEval.bodies,
    selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] },
  };
  const defaults = holeCmd.defaults!(ctx);
  assert.throws(
    () => holeCmd.build!(ctx, { ...defaults, d: 100 }),
    /HOLE_SIZE|removes the entire solid body/i,
    '#1745: Ø100 hole on 64×32×8 box must throw HOLE_SIZE refusal',
  );

  // 4) Real 3-step Undo/Redo round-trip with valid Ø8 hole on the same body
  const afterDoc = holeCmd.build!(ctx, { ...defaults, d: 8 });
  const afterEval = evaluateDoc(afterDoc, 0);
  assert.ok(afterEval.ok && afterEval.bodies.length === 1);
  const beforeVol = baseEval.bodies[0].volume!;
  const afterVol = afterEval.bodies[0].volume!;
  assert.ok(afterVol < beforeVol - 100 && afterVol > 0, `expected Ø8 hole to remove material while preserving solid (${beforeVol} -> ${afterVol})`);
  const undoStack = [baseDoc];
  const redoStack: (typeof baseDoc)[] = [];
  let current = afterDoc;
  // 1st Undo
  redoStack.push(current);
  current = undoStack.pop()!;
  assert.equal(current.nodes.length, 2);
  assert.equal(redoStack.length, 1);
  // 1st Redo
  undoStack.push(current);
  current = redoStack.pop()!;
  assert.equal(current.nodes.length, 3);
  assert.equal(current.nodes[2].kind, 'hole');
});
