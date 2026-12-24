import test from 'node:test';
import assert from 'node:assert/strict';
import { autoRepairGraphDfm, synthesizeParametricGraph } from '@barocss/cad';
import { compileCopilotGraphToStudioDoc } from '@barocss/cad-model/app';
import { emptyDoc, starterDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  detectDestructiveNodeDeletions,
  parseIncrementalModificationIntent,
  tryApplyIncrementalDocModification,
} from '../src/chat/localParametricTransport';

test('Instant Local Parametric Copilot emits native parametric feature trees that dynamically rebuild on QuickParameterSliders edits & auto-repair DFM', () => {
  // 1. Korean flange + 608 bearing seat prompt -> native parametric StudioDoc (sketch + extrude + holes, NOT baked base-feature)
  const koGraph = synthesizeParametricGraph('M6 볼트 4개 플랜지, 608 베어링 시트 Ø22 mm CNC 알루미늄');
  const compiled = compileCopilotGraphToStudioDoc(koGraph, { highlightedParam: 'W' });
  assert.equal(compiled.compilation.check.valid, true);
  assert.ok(compiled.doc.nodes.some(n => n.kind === 'sketch'), 'must emit native sketch node');
  assert.ok(compiled.doc.nodes.some(n => n.kind === 'extrude'), 'must emit native extrude node');
  assert.ok(compiled.doc.nodes.some(n => n.kind === 'hole'), 'must emit native hole nodes');
  assert.equal(compiled.doc.nodes.some(n => n.kind === 'base-feature'), false, 'must NOT emit static base-feature');

  const evalBase = evaluateDoc(compiled.doc, 1);
  assert.equal(evalBase.ok, true);
  if (!evalBase.ok) return;
  const baseVol = evalBase.bodies.reduce((s, b) => s + (b.volume ?? 0), 0);

  // 2. Simulate QuickParameterSliders direct doc.parameters mutation (no graph recompile needed!)
  const mutatedDoc = {
    ...compiled.doc,
    parameters: { ...compiled.doc.parameters, W: compiled.doc.parameters.W + 20, H: compiled.doc.parameters.H + 5 },
  };
  const evalMutated = evaluateDoc(mutatedDoc, 2);
  assert.equal(evalMutated.ok, true, 'mutating doc.parameters directly must evaluate cleanly');
  if (!evalMutated.ok) return;
  const mutatedVol = evalMutated.bodies.reduce((s, b) => s + (b.volume ?? 0), 0);
  assert.ok(mutatedVol > baseVol + 20_000, `expected direct parameter edit volume ${mutatedVol} > ${baseVol}`);

  // 3. Injection enclosure DFM violation detection + 1-click Auto-Repair -> native shelled StudioDoc
  const rawEnc = synthesizeParametricGraph('80x50x25 mm ABS injection enclosure with 0.6 mm wall and 4 M1 holes');
  const rawOut = compileCopilotGraphToStudioDoc(rawEnc);
  assert.ok(rawOut.violations.length >= 2, 'must detect thin-wall and micro-hole violations');
  const repaired = autoRepairGraphDfm(rawEnc);
  const fixedOut = compileCopilotGraphToStudioDoc(repaired.repairedGraph);
  assert.equal(fixedOut.violations.length, 0);
  assert.ok(fixedOut.doc.nodes.some(n => n.kind === 'shell'), 'enclosure must emit native shell feature');
  const evalFixed = evaluateDoc(fixedOut.doc, 3);
  assert.equal(evalFixed.ok, true);
});

test('AI Copilot incremental modification ("박스에 필렛 추가") preserves existing sketch + hole and appends fillet without destructive deletion (#1457)', () => {
  // Intent parsing checks
  assert.equal(parseIncrementalModificationIntent('박스에 필렛 추가')?.kind, 'fillet');
  assert.equal(parseIncrementalModificationIntent('필렛 R2 추가')?.valueMm, 2);
  assert.equal(parseIncrementalModificationIntent('모따기 1.5mm 추가')?.kind, 'chamfer');
  assert.equal(parseIncrementalModificationIntent('구멍 Ø6 추가')?.kind, 'hole');
  assert.equal(parseIncrementalModificationIntent('쉘 2mm')?.kind, 'shell');
  assert.equal(parseIncrementalModificationIntent('새 파트 만들어줘'), null);
  assert.equal(parseIncrementalModificationIntent('80x50x25 mm ABS enclosure with 4 M1 holes'), null);

  // Real starter Bracket-01 solid (Sketch + Extrude 8mm + Hole Ø8)
  const bracketDoc = starterDoc();
  const initialCount = bracketDoc.nodes.length;
  assert.ok(initialCount >= 3, 'starter Bracket-01 must have sketch + extrude + hole');
  assert.ok(bracketDoc.nodes.some(n => n.kind === 'sketch'), 'starter Bracket-01 must have sketch');
  assert.ok(bracketDoc.nodes.some(n => n.kind === 'hole'), 'starter Bracket-01 must have hole');
  const baseEval = evaluateDoc(bracketDoc, 1);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;

  // Apply "박스에 필렛 추가" non-destructively
  const mod = tryApplyIncrementalDocModification(bracketDoc, baseEval.bodies, '박스에 필렛 추가');
  assert.ok(mod, '"박스에 필렛 추가" must route to non-destructive fillet modification');
  assert.equal(mod.kind, 'fillet');
  assert.equal(mod.doc.nodes.length, initialCount + 1, 'must append fillet node without deleting existing nodes');
  for (let i = 0; i < initialCount; i++) {
    assert.equal(mod.doc.nodes[i].kind, bracketDoc.nodes[i].kind, `existing node #${i} must be preserved`);
  }
  assert.equal(mod.doc.nodes[initialCount].kind, 'fillet');
  assert.ok(mod.holeCount >= 1, 'existing Hole Ø8 must be preserved');
  assert.equal(detectDestructiveNodeDeletions(bracketDoc, mod.doc).length, 0, 'non-destructive append has 0 deletions');

  // Verify Auto-Build Safe destructive guard detects full-document replacement
  const freshDoc = withNode(emptyDoc(), {
    id: 'fresh-box-1',
    kind: 'box',
    size: [50, 50, 20],
  });
  const deletions = detectDestructiveNodeDeletions(bracketDoc, freshDoc);
  assert.equal(deletions.length, initialCount, 'replacing existing solid must be flagged as destructive deletions');
});
