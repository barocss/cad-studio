import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TS_SDK_DTS_SHIM,
  TS_SDK_TEMPLATES,
  evaluateTsSdkScript,
  getSdkCompletionsAtCursor,
  mutateAstNumericLiteral,
  parseTsSdkSourceMap,
  resolveAstCallForSelection,
} from '../src/code/tsSdkSplitIde.ts';

test('AST source-map maps TypeScript SDK calls to 3D face/edge ranges', () => {
  const source = TS_SDK_TEMPLATES[0].source;
  const calls = parseTsSdkSourceMap(source);
  assert.equal(calls.length, 5);
  assert.equal(calls[2].method, 'extrude');
  assert.deepEqual(calls[2].faceRange, [0, 5]);
  assert.equal(calls[3].method, 'fillet');
  assert.deepEqual(calls[3].faceRange, [6, 9]);

  const fromExtrudeFace = resolveAstCallForSelection(calls, { faceIndex: 2 });
  assert.equal(fromExtrudeFace?.method, 'extrude');

  const fromFilletFace = resolveAstCallForSelection(calls, { faceIndex: 7 });
  assert.equal(fromFilletFace?.method, 'fillet');

  const fromFilletEdge = resolveAstCallForSelection(calls, { edgeIndex: 14 });
  assert.equal(fromFilletEdge?.method, 'fillet');
});

test('3D gizmo drag mutates exact numeric literal in TypeScript AST without disturbing formatting', () => {
  const source = TS_SDK_TEMPLATES[0].source;
  const calls = parseTsSdkSourceMap(source);
  const extrudeCall = calls.find((c) => c.method === 'extrude');
  assert.ok(extrudeCall);

  const mutated = mutateAstNumericLiteral(source, extrudeCall.id, 0, 24.5);
  assert.equal(mutated.mutated, true);
  assert.ok(mutated.source.includes('.extrude(24.5)'));
  assert.ok(mutated.source.includes('.rect(80, 48)'));
  assert.ok(mutated.source.includes('.fillet(2.5)'));
});

test('typed .d.ts IntelliSense completions and <50ms evaluation diagnostics work accurately', () => {
  assert.ok(TS_SDK_DTS_SHIM.includes("declare module '@barocss/cad'"));

  const draft = "cad.sketch('XY').rect(50, 30).ex";
  const completions = getSdkCompletionsAtCursor(draft, draft.length);
  assert.equal(completions.length, 2);
  assert.deepEqual(completions.map((c) => c.label), ['extrude', 'exportStep']);

  const okEval = evaluateTsSdkScript(TS_SDK_TEMPLATES[0].source);
  assert.equal(okEval.ok, true);
  assert.ok(okEval.elapsedMs < 50);
  assert.deepEqual(okEval.summary.boundingBoxMm, [80, 48, 12]);

  const badEval = evaluateTsSdkScript("cad.sketch('XY').rect(80, 48).extrude(-5)");
  assert.equal(badEval.ok, false);
  assert.ok(badEval.diagnostics.some((d) => d.message.includes('must be > 0')));
});
