import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { commandById, commands } from '@barocss/cad-model/app';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { smoothScrewAngleField } from '@barocss/cad-model/app/smoothLoftTurn';
import type { EngineClient } from '../src/engine/client';
import { createHistoryFeatureApply } from '../src/state/historyFeatureApply';
import { augmentNodeEditorFields } from '../src/ui/NodeEditor';
import { wrapCombineCommand } from '../src/app/combineCommand';
import { describeHistoryAction } from '../src/state/studioHistoryControls';

function fixture() {
  const doc = rectanglePart(30, 20, 10);
  const nodes = doc.nodes.map(node => node.kind === 'extrude' ? { ...node, height: 12 } : node);
  let document = doc, scope = {}, worker = 1, open = {}, ownsDraft = true, allowed = true;
  let finish!: (result: Awaited<ReturnType<EngineClient['evaluate']>>) => void;
  const commits: StudioDoc[] = [];
  let calls = 0;
  const apply = createHistoryFeatureApply({
    model: { doc, evaluated: doc, editNode: 1, fresh: true, busy: false },
    owner: { document: () => document, evaluated: () => doc, scope: () => scope,
      worker: () => worker, open: () => open, marker: () => null, variant: () => null },
    worker: { engine: { evaluate: () => { calls++; return new Promise(resolve => { finish = resolve; }); },
      part: async () => { throw new Error('Plain height edit must not read reference geometry'); } }, nextRevision: () => 42 },
    changes: { canChangeDocument: () => allowed, commit: next => commits.push(next),
      applyRoundedInsetEdit: () => assert.fail('Unexpected inset routing'),
      stageFeatureCandidate: () => assert.fail('Unexpected staged candidate') },
  });
  return { doc, nodes, commits, apply: () => apply(nodes, () => ownsDraft),
    finish: () => finish({ ok: true, revision: 42, bodies: [], wallTime: 0 }),
    refuse: () => { allowed = false; }, calls: () => calls,
    invalidate: {
      document: () => { document = { ...doc }; }, scope: () => { scope = {}; },
      worker: () => { worker++; }, open: () => { open = {}; }, draft: () => { ownsDraft = false; },
    } };
}
test('History controller commits one owned accepted edit without mutating source', async () => {
  const f = fixture(), original = structuredClone(f.doc), pending = f.apply();
  assert.equal(f.commits.length, 0); f.finish(); await pending;
  assert.equal(f.commits.length, 1); assert.deepEqual(f.commits[0].nodes, f.nodes);
  assert.deepEqual(f.doc, original);
});
for (const owner of ['document', 'scope', 'worker', 'open', 'draft'] as const) {
  test(`History controller discards a successful late reply after ${owner} changes`, async () => {
    const f = fixture(), pending = f.apply(); f.invalidate[owner](); f.finish(); await pending;
    assert.equal(f.commits.length, 0);
  });
}
test('History controller does not evaluate when document changes are blocked', async () => {
  const f = fixture(); f.refuse(); await f.apply();
  assert.equal(f.calls(), 0); assert.equal(f.commits.length, 0);
});

test('Split output-side History commit rebuilds only the explicit output map', async () => {
  const base = rectanglePart(40, 30, 10);
  const doc: StudioDoc = { ...base, nodes: [...base.nodes, { kind:'split',id:'n2',parent:{node:1,side:'solid'},axis:'x',at:16,outputSide:'negative' }], outputs:{b2_negative:{node:2,side:'negative'}},nextId:3 };
  const nodes = doc.nodes.map(node => node.kind === 'split' ? {...node,outputSide:'positive' as const} : node);
  const commits: StudioDoc[]=[];const scope={},open={};
  const apply=createHistoryFeatureApply({model:{doc,evaluated:doc,editNode:2,fresh:true,busy:false},
    owner:{document:()=>doc,evaluated:()=>doc,scope:()=>scope,worker:()=>1,open:()=>open,marker:()=>null,variant:()=>null},
    worker:{engine:{evaluate:async()=>({ok:true,revision:1,bodies:[],wallTime:0}),part:async()=>{throw new Error('Unexpected part call');}},nextRevision:()=>1},
    changes:{canChangeDocument:()=>true,commit:next=>commits.push(next),applyRoundedInsetEdit:()=>{},stageFeatureCandidate:()=>{}}});
  await apply(nodes,()=>true);assert.equal(commits.length,1);assert.deepEqual(commits[0].outputs,{b2_positive:{node:2,side:'positive'}});assert.deepEqual(doc.outputs,{b2_negative:{node:2,side:'negative'}});
});

test('Screw winding apply requests native validation and commits only an owned successful revision', async () => {
  const source = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [1, 2], max: [13, 10] });
  const doc = commandById('smooth-screw')!.build!({
    doc: source, bodies: [], selection: { faces: [], edges: [], bodies: [], sketches: [0] },
  }, { axisX: -1, axisY: 1, pitch: 56, angle: -450 });
  const index = doc.nodes.length - 1;
  const angle = smoothScrewAngleField(doc.nodes, index);
  assert.ok(angle?.kind === 'number');
  const nodes = angle.set(doc.nodes, 360);
  const commits: StudioDoc[] = [], requests: unknown[][] = [], scope = {}, open = {};
  let reply: Awaited<ReturnType<EngineClient['evaluate']>> = {
    ok: false, revision: 42, wallTime: 0, error: { code: 'GEOMETRY', title: 'Screw refused', hint: '', detail: '' },
  };
  const apply = createHistoryFeatureApply({
    model: { doc, evaluated: doc, editNode: index, fresh: true, busy: false },
    owner: { document: () => doc, evaluated: () => doc, scope: () => scope, worker: () => 1,
      open: () => open, marker: () => null, variant: () => null },
    worker: { engine: { evaluate: async (...args) => { requests.push(args); return reply; },
      part: async () => assert.fail('Unexpected reference evaluation') }, nextRevision: () => 42 },
    changes: { canChangeDocument: () => true, commit: next => commits.push(next),
      applyRoundedInsetEdit: () => assert.fail('Unexpected inset routing'),
      stageFeatureCandidate: () => assert.fail('Unexpected staged candidate') },
  });
  assert.equal((await apply(nodes, () => true))?.title, 'Screw refused');
  assert.deepEqual(requests[0].slice(1), [42, index]);
  assert.equal(commits.length, 0);
  assert.equal(angle.get(doc.nodes), -450);
  reply = { ok: true, revision: 41, bodies: [], wallTime: 0 };
  await apply(nodes, () => true);
  assert.equal(commits.length, 0);
  reply = { ...reply, revision: 42 };
  await apply(nodes, () => true);
  assert.equal(commits.length, 1);
  assert.equal(angle.get(commits[0].nodes), 360);
});

test('#1361 Mirror 3-node recipe edits Plane/Plane at/Result atomically in-place without shifting original body', () => {
  const base = rectanglePart(20, 16, 10);
  const evalBase = evaluateDoc(base, 0);
  assert.ok(evalBase.ok);
  const ctx = { doc: base, bodies: evalBase.bodies, selection: { bodies: [0], edges: [], faces: [] } };
  const mirrorCmd = commands.find(c => c.id === 'mirror')!;
  const mirroredDoc = mirrorCmd.build!(ctx, { plane: 'xz', at: 24 });
  assert.equal(mirroredDoc.nodes.length, 5); // sketch, extrude, translate(-24), mirror(xz), translate(+24)

  const postIdx = 4;
  const fields = augmentNodeEditorFields([], mirroredDoc.nodes, postIdx, null);
  assert.deepEqual(fields.map(field => field.key), ['mirrorPlane', 'mirrorAt', 'mirrorKeep']);

  const atField = fields.find(field => field.key === 'mirrorAt');
  assert.ok(atField && atField.kind === 'number');
  assert.equal(atField.get(mirroredDoc.nodes), 24);
  const nextNodes = atField.set(mirroredDoc.nodes, 30);
  assert.equal(nextNodes.length, mirroredDoc.nodes.length, 'must update in-place without appending Move nodes');
  const preNode = nextNodes[2];
  const postNode = nextNodes[4];
  assert.equal(preNode.kind, 'translate');
  assert.equal(postNode.kind, 'translate');
  if (preNode.kind === 'translate' && postNode.kind === 'translate') {
    assert.deepEqual(preNode.offset, [0, -30, 0]);
    assert.deepEqual(postNode.offset, [0, 30, 0]);
    assert.equal((postNode.made?.values as { at?: number })?.at, 30);
  }

  // Evaluate before and after: original side min Y stays 0.00 mm (0 drift), while mirrored max Y moves 48 -> 60 mm.
  const beforeEval = evaluateDoc(mirroredDoc, 0);
  const afterDoc: StudioDoc = { ...mirroredDoc, nodes: nextNodes };
  const afterEval = evaluateDoc(afterDoc, 0);
  assert.ok(beforeEval.ok && afterEval.ok);
  const minYBefore = Math.min(...beforeEval.bodies.map(b => b.mesh.bounds.min[1]));
  const maxYBefore = Math.max(...beforeEval.bodies.map(b => b.mesh.bounds.max[1]));
  const minYAfter = Math.min(...afterEval.bodies.map(b => b.mesh.bounds.min[1]));
  const maxYAfter = Math.max(...afterEval.bodies.map(b => b.mesh.bounds.max[1]));
  assert.ok(Math.abs(minYBefore - 0) < 1e-4 && Math.abs(minYAfter - 0) < 1e-4, `original side minY must stay at 0 (got ${minYBefore} -> ${minYAfter})`);
  assert.ok(Math.abs(maxYBefore - 48) < 1e-3 && Math.abs(maxYAfter - 60) < 1e-3, `mirrored maxY must move 48 -> 60 (got ${maxYBefore} -> ${maxYAfter})`);

  // Undo label classifies the atomic 3-node Mirror edit as Mirror, not Move.
  const koLabel = describeHistoryAction(mirroredDoc, afterDoc, 'ko');
  assert.match(koLabel, /대칭/);
});

test('#1362 Combine/Boolean features support universal in-place re-editing and Keep Tool on subtract-keep-tool', () => {
  const base = rectanglePart(32, 32, 16);
  const cylCmd = commands.find(c => c.id === 'cylinder')!;
  const eval1 = evaluateDoc(base, 0);
  assert.ok(eval1.ok);
  const ctx1 = { doc: base, bodies: eval1.bodies, selection: { bodies: [], edges: [], faces: [] } };
  const doc2 = cylCmd.build!(ctx1, { ...cylCmd.defaults!(ctx1), x: 10, y: 10, z: 0 });
  const eval2 = evaluateDoc(doc2, 0);
  assert.ok(eval2.ok && eval2.bodies.length === 2);

  // Wrap subtract-keep-tool: defaults keepTool='yes' and builds keepTool: true
  const subKeepBase = commands.find(c => c.id === 'subtract-keep-tool')!;
  const wrappedSubKeep = wrapCombineCommand(subKeepBase);
  const singleBodyAvail = wrappedSubKeep.available({ doc: base, bodies: eval1.bodies, selection: { bodies: [], edges: [], faces: [] } });
  assert.equal(singleBodyAvail.ok, false);
  const ctx2 = { doc: doc2, bodies: eval2.bodies, selection: { bodies: [], edges: [], faces: [] } };
  assert.equal(wrappedSubKeep.available(ctx2).ok, true);
  const defaults = wrappedSubKeep.defaults!(ctx2);
  assert.equal(defaults.op, 'difference');
  assert.equal(defaults.keepTool, 'yes');
  const diffDoc = wrappedSubKeep.build!(ctx2, defaults);
  const diffNode = diffDoc.nodes[diffDoc.nodes.length - 1];
  assert.equal(diffNode.kind, 'difference');
  if (diffNode.kind === 'difference') {
    assert.equal(diffNode.keepTool, true);
  }

  // Re-edit Combine node in-place via augmentNodeEditorFields (works on any doc length & any solid types)
  const editIdx = diffDoc.nodes.length - 1;
  const fields = augmentNodeEditorFields([], diffDoc.nodes, editIdx, null);
  assert.ok(fields.some(f => f.key === 'combineOp'));
  assert.ok(fields.some(f => f.key === 'combineTarget'));
  assert.ok(fields.some(f => f.key === 'combineTool'));
  assert.ok(fields.some(f => f.key === 'combineKeepTool'));

  const opField = fields.find(f => f.key === 'combineOp');
  assert.ok(opField && opField.kind === 'choice');
  const unionNodes = opField.set(diffDoc.nodes, 'union');
  assert.equal(unionNodes[editIdx]?.kind, 'union');
  const unionEval = evaluateDoc({ ...diffDoc, nodes: unionNodes }, 0);
  assert.ok(unionEval.ok);

  const intersectNodes = opField.set(unionNodes, 'intersect');
  assert.equal(intersectNodes[editIdx]?.kind, 'intersect');
  const intersectEval = evaluateDoc({ ...diffDoc, nodes: intersectNodes }, 0);
  assert.ok(intersectEval.ok);

  // Combine keepTool field is exposed for both difference and intersect and propagates keepTool: true (#1380)
  const combineFields = wrappedSubKeep.fields!(ctx2, { ...defaults, op: 'intersect' });
  const keepToolField = combineFields.find(f => f.key === 'keepTool');
  assert.ok(keepToolField, 'expected keepTool field in Combine');
  assert.equal(keepToolField!.when?.({ ...defaults, op: 'difference' }), true);
  assert.equal(keepToolField!.when?.({ ...defaults, op: 'intersect' }), true);
  const intersectKeepDoc = wrappedSubKeep.build!(ctx2, { ...defaults, op: 'intersect', keepTool: 'yes' });
  const intersectKeepNode = intersectKeepDoc.nodes[intersectKeepDoc.nodes.length - 1];
  assert.equal(intersectKeepNode.kind, 'intersect');
  if (intersectKeepNode.kind === 'intersect') {
    assert.equal(intersectKeepNode.keepTool, true);
  }
});
