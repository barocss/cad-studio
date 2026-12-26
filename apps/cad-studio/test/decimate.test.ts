import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { organicTorus } from './bench/mesh-fixtures';
import { commands } from '@barocss/cad-model/app';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { emptyDoc, featureLabel, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { readStudioDoc } from '@barocss/cad-model/doc';
import { dispatchTool, type ChatState } from '@barocss/cad-model/chat';
import { evaluatePart } from '@barocss/cad-model/engine';

// R9 (D85): "Simplify mesh" — the kernel's decimate feature on a mesh body, from the palette and from the agent.
const torus = organicTorus(80, 40);
const meshDoc = (): StudioDoc => withNode(emptyDoc(), { kind: 'mesh', name: 'torus', unit: 'mm', positions: [...torus.positions], indices: [...torus.indices], representation: 'facets' });
const bodiesOf = (doc: StudioDoc): BodyResult[] => { const r = evaluateDoc(doc, 1); assert.ok(r.ok, !r.ok ? r.error.detail : ''); return (r as { bodies: BodyResult[] }).bodies; };
const sel = (body: number) => ({ faces: [], edges: [], bodies: [body] });

test('D85 Simplify mesh on a 6 400-triangle organic torus: offered for a mesh body only; to a quarter — its faces\' names kept, the volume near, the report in its notes; its label', () => {
  const doc = meshDoc(), bodies = bodiesOf(doc), cmd = commands.find(c => c.id === 'decimate')!;
  const ctx = { doc, bodies, selection: sel(0) } as never;
  assert.equal(cmd.available!(ctx).ok, true);
  // (Not for a body of exact faces.)
  const box = commands.find(c => c.id === 'box')!, boxDoc = box.build!({ doc: emptyDoc(), bodies: [], selection: sel(0) } as never, { ...box.defaults!({ doc: emptyDoc(), bodies: [], selection: sel(0) } as never), x: 0, y: 0, z: 0 });
  assert.equal(cmd.available!({ doc: boxDoc, bodies: bodiesOf(boxDoc), selection: sel(0) } as never).ok, false);
  const next = cmd.build!(ctx, { ...cmd.defaults!(ctx) }), node = next.nodes[1];
  const noId = (n: object) => { const o = { ...n } as Record<string, unknown>; delete o.id; return o; };
  assert.deepEqual(noId(node), { kind: 'decimate', parent: { node: 0, side: 'solid' }, ratio: 0.25 });
  assert.equal(featureLabel(node, 1, next.nodes), 'Simplify mesh to 25%');
  const [before] = bodies, [after] = bodiesOf(next);
  assert.deepEqual([...new Set(after.mesh.faces.map(f => f.name))].sort(), [...new Set(before.mesh.faces.map(f => f.name))].sort());
  assert.ok(Math.abs(after.volume! / before.volume! - 1) < 0.01, `${after.volume} vs ${before.volume}`);
  const notes = after.notes!.map(n => n.text);
  assert.match(notes[0], /^Simplified: 6,400 → 1,600 triangles \(stopped at the asked count\)$/);
  assert.match(notes[1], /^Measured distance from the original: at most [\d.]+ mm/);
  // A bound and a crease angle when given; a keep outside 1–99 refused.
  const b2 = cmd.build!(ctx, { keep: 10, maxError: 0.05, crease: 45 });
  assert.deepEqual(noId(b2.nodes[1]), { kind: 'decimate', parent: { node: 0, side: 'solid' }, ratio: 0.1, maxError: 0.05, featureAngle: 45 });
  assert.throws(() => cmd.build!(ctx, { keep: 0, maxError: 0, crease: 0 }), /between 1 and 99/);
  // (A saved document with it opens.)
  const read = readStudioDoc(JSON.stringify(next)); assert.ok('doc' in read, JSON.stringify(read)); assert.equal(read.doc.nodes[1].kind, 'decimate');
});

test('D85 the agent: run_command decimate on the mesh body (its keep, bound and crease angle as values) — the body simplified, its notes in the result', async () => {
  const evaluate = async (doc: StudioDoc) => evaluatePart(doc, 1);
  const r0 = await evaluate(meshDoc()); assert.ok(r0.ok);
  const state: ChatState = { doc: meshDoc(), bodies: r0.bodies };
  const r = await dispatchTool(state, 'run_command', { command: 'decimate', bodies: ['b0'], values: { keep: 20 } }, evaluate);
  assert.ok(!r.isError, r.content);
  assert.equal(r.state.doc.nodes[1].kind, 'decimate');
  assert.ok(r.state.bodies[0].notes?.some(n => /Simplified: 6,400 → 1,280 triangles/.test(n.text)), JSON.stringify(r.state.bodies[0].notes));
});

test('D85 a simplified mesh\'s keep is a value: edit_feature changes it (its field Keep %) (at autonomy L2 too, a value edit of the feature)', async () => {
  const evaluate = async (doc: StudioDoc) => evaluatePart(doc, 1);
  const doc = withNode(meshDoc(), { kind: 'decimate', parent: { node: 0, side: 'solid' }, ratio: 0.25 }), r0 = await evaluate(doc); assert.ok(r0.ok);
  const was = process.env.CAD_AUTONOMY;
  try {
    process.env.CAD_AUTONOMY = '2';
    const state: ChatState = { doc, bodies: r0.bodies, turnBase: doc };
    const r = await dispatchTool(state, 'edit_feature', { index: 1, values: { keep: 50 } }, evaluate);
    assert.ok(!r.isError, r.content);
    assert.equal((r.state.doc.nodes[1] as { ratio: number }).ratio, 0.5);
    assert.ok(r.state.bodies[0].notes?.some(n => /→ 3,200 triangles/.test(n.text)));
  } finally { if (was === undefined) delete process.env.CAD_AUTONOMY; else process.env.CAD_AUTONOMY = was; }
});

test('#2023 & #1964 end-to-end Mesh workflow: Box -> Convert to Mesh -> Hollow 2 mm -> Apply Repair evaluates cleanly without OFFSET_FOLDS, Simplify auto-targets Studio mesh bodies, blocks negative maxError, hides raw Hole 1, and clears Repeat pill on Solid return', async () => {
  const { diagnoseMesh, repairMesh } = await import('@barocss/cad');
  const { lookOf, refOf, withLook } = await import('@barocss/cad-model/app');
  const { setBlobStore } = await import('@barocss/cad-model/doc');
  const { createMeshImportController } = await import('../src/files/meshImportController');
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { evaluateHudDomainGuards, resolveHudFieldDomainMeta } = await import('../src/ui/hudDomainGuards');
  const { humanizeFaceName } = await import('../src/app/humanizeEntityIds');
  const { isRepeatableTargetAllowedInDomain } = await import('../src/app/controllers/stageOverlays/StageWorkspaceAndChromeOverlays');
  const { DOMAIN_RIBBON_GROUPS } = await import('../src/app/designRibbonDomains');
  const { SelectionInspector } = await import('../src/ui/SelectionInspector');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');
  const { localizeExtraValidationHint } = await import('../src/ui/FeatureFailureNotice');

  // Install an in-memory blob store so `applyRepair` (`putBlob` / `getBlob`) works in Node tests.
  const memBlobs = new Map<string, Uint8Array>();
  setBlobStore({
    get: id => memBlobs.get(id),
    put: async (id, bytes) => { memBlobs.set(id, bytes); },
  });

  // 1. Create Box 50×40×20 -> Convert to Mesh (`Mesh Box`, 12 triangles) using the exact `withLook(hidden: true)` + `withNode(mesh)` flow from `convertSolidToMesh`!
  const boxCmd = commands.find(c => c.id === 'box')!;
  const emptySel = { faces: [], edges: [], bodies: [] as number[] };
  const boxDoc = boxCmd.build!(
    { doc: emptyDoc(), bodies: [], selection: emptySel } as never,
    { w: 50, d: 40, h: 20, x: 0, y: 0, z: 0 },
  );
  const solidBodies = bodiesOf(boxDoc);
  const solidBody = solidBodies[0]!;
  const hiddenOriginDoc = withLook(boxDoc, solidBody, { hidden: true });
  let doc: StudioDoc = withNode(hiddenOriginDoc, {
    kind: 'mesh',
    name: 'Mesh Box',
    unit: 'mm',
    positions: Array.from(solidBody.mesh.positions),
    indices: Array.from(solidBody.mesh.indices),
    representation: 'facets',
  });
  let curBodies = bodiesOf(doc);
  const visibleFaceted = () => curBodies.filter(b => b.family === 'faceted' && !lookOf(doc, b).hidden);
  assert.equal(visibleFaceted().length, 1);
  assert.equal(visibleFaceted()[0]!.mesh.indices.length / 3, 12);

  // 2. Simplify (`resolveStudioCommand(decimate)`) works on 12-tri Studio `Mesh Box` EVEN when `selection.bodies` is empty (and hidden Box `b0` is still in `bodies`)!
  const studioDecimate = resolveStudioCommand(commands.find(c => c.id === 'decimate')!);
  const unselectedMeshCtx = { doc, bodies: curBodies, curves: [], selection: emptySel } as never;
  assert.equal(studioDecimate.available(unselectedMeshCtx).ok, true);
  const dec12Doc = studioDecimate.build!(unselectedMeshCtx, { ...studioDecimate.defaults!(unselectedMeshCtx) });
  const dec12Bodies = bodiesOf(dec12Doc).filter(b => b.family === 'faceted' && !lookOf(dec12Doc, b).hidden);
  assert.equal(dec12Bodies.length, 1);
  assert.equal(dec12Bodies[0]!.mesh.indices.length / 3, 12);

  // 3. Apply Hollow 2 mm (`hollow`) on `Mesh Box` -> produces closed `shell` + drain `hole`, ~688/670 tris, ~13,479 mm³.
  const meshBodyIdx = curBodies.findIndex(b => b.family === 'faceted' && !lookOf(doc, b).hidden);
  const hollowCmd = commands.find(c => c.id === 'hollow')!;
  doc = hollowCmd.build!(
    { doc, bodies: curBodies, curves: [], selection: sel(meshBodyIdx) } as never,
    { ...hollowCmd.defaults!({ doc, bodies: curBodies, curves: [], selection: sel(meshBodyIdx) } as never), wall: 2 },
  );
  curBodies = bodiesOf(doc);
  const postHollowMesh = visibleFaceted()[0]!;
  assert.ok(postHollowMesh);
  const hollowVolumeBeforeRepair = postHollowMesh.volume!;
  assert.ok(hollowVolumeBeforeRepair > 12_000 && hollowVolumeBeforeRepair < 15_000, `expected ~13479 mm³, got ${hollowVolumeBeforeRepair}`);

  // 4. Body key `b3` / `b4` (drain hole node output) resolves to `Mesh Box`, NEVER raw `Hole 1`!
  const bKey = postHollowMesh.key;
  assert.equal(humanizeFaceName(bKey, doc), 'Mesh Box');
  assert.doesNotMatch(humanizeFaceName(bKey, doc), /\bHole\s+\d+\b/i);

  // 5. Simplify works on post-Hollow 670/688-tri mesh body with empty selection AND reduces triangles cleanly!
  const postHollowUnselectedCtx = { doc, bodies: curBodies, curves: [], selection: emptySel } as never;
  assert.equal(studioDecimate.available(postHollowUnselectedCtx).ok, true);
  const simplifiedHollowDoc = studioDecimate.build!(postHollowUnselectedCtx, { target: 'percent', keep: 50, maxError: 0, crease: 30 });
  const simplifiedHollowBodies = bodiesOf(simplifiedHollowDoc).filter(b => b.family === 'faceted' && !lookOf(simplifiedHollowDoc, b).hidden);
  assert.equal(simplifiedHollowBodies.length, 1);
  assert.ok(
    simplifiedHollowBodies[0]!.mesh.indices.length < postHollowMesh.mesh.indices.length,
    'post-Hollow mesh body must simplify below its initial triangle count',
  );

  // 6. Clicking `복구` -> `복구 확인` -> `복구 적용` (`editRepair` -> `checkRepair` -> `applyRepair`) on post-Hollow mesh body suppresses intermediate `shell` + `hole` chain so re-evaluation NEVER double-hollows with OFFSET_FOLDS!
  let repairToast: { title: string; hint: string } | null = null;
  const meshCtrl = createMeshImportController(() => ({
    doc,
    captureOwner: () => ({ isCurrent: () => true }) as never,
    onStop: () => {},
    engine: {
      diagnose: async (p: ArrayLike<number>, i: ArrayLike<number>) => diagnoseMesh(p, i),
      repair: async (p: ArrayLike<number>, i: ArrayLike<number>, steps: never) => repairMesh(p, i, steps),
    } as never,
    nextRevision: () => 1,
    onNotice: notice => {
      repairToast = { title: notice.title, hint: notice.hint };
    },
    onOpened: () => true,
    onCommit: nextDoc => {
      doc = nextDoc;
      return true;
    },
  }));
  const baseMeshNodeIdx = doc.nodes.findIndex(n => n.kind === 'mesh');
  assert.ok(baseMeshNodeIdx >= 0);
  await meshCtrl.editRepair(baseMeshNodeIdx, {
    positions: postHollowMesh.mesh.positions,
    indices: postHollowMesh.mesh.indices,
    sourceNodeIndex: refOf(postHollowMesh).node,
  });
  assert.ok(meshCtrl.repairAsk && meshCtrl.repairAsk.mode === 'edit');
  await meshCtrl.checkRepair();
  assert.ok(meshCtrl.repairAsk?.result, 'checkRepair must produce repair result');
  await meshCtrl.applyRepair();
  assert.equal(meshCtrl.repairAsk, null);
  assert.ok(repairToast && repairToast.title.length > 0, 'applyRepair must emit localized completion toast');

  const postRepairEval = evaluateDoc(doc, 1);
  assert.equal(
    postRepairEval.ok,
    true,
    postRepairEval.ok ? '' : `post-Hollow applyRepair failed evaluation: ${postRepairEval.error.title} / ${postRepairEval.error.detail}`,
  );
  if (postRepairEval.ok) {
    const repairedVisible = postRepairEval.bodies.filter(b => b.family === 'faceted' && !lookOf(doc, b).hidden);
    assert.equal(repairedVisible.length, 1);
    assert.ok(
      Math.abs((repairedVisible[0]!.volume ?? 0) - hollowVolumeBeforeRepair) < 1,
      `post-repair volume ${repairedVisible[0]!.volume} must preserve hollowed volume ${hollowVolumeBeforeRepair}`,
    );
  }

  // 7. Negative `maxError` (`-1`) is blocked by HUD domain guards + minOverride=0 + command build, while `0` stays valid!
  const makeActiveDecimate = (maxError: number) => ({
    cmd: studioDecimate,
    values: { target: 'percent', keep: 25, maxError, crease: 30 },
    ctx: { doc: simplifiedHollowDoc, bodies: simplifiedHollowBodies, curves: [], selection: sel(0) },
  });
  const negGuard = evaluateHudDomainGuards(makeActiveDecimate(-1) as never, 'ko');
  assert.equal(negGuard.domainBlocked, true);
  assert.match(negGuard.domainErrorSummary ?? '', /0 mm 이상/);
  const zeroGuard = evaluateHudDomainGuards(makeActiveDecimate(0) as never, 'ko');
  assert.equal(zeroGuard.domainBlocked, false);
  assert.equal(resolveHudFieldDomainMeta('decimate', 'maxError', 'ko', null).minOverride, 0);
  assert.throws(
    () => studioDecimate.build!(postHollowUnselectedCtx, { target: 'percent', keep: 25, maxError: -1, crease: 30 }),
    /0 mm/,
  );

  // 8. Inspector decimate notes & FeatureFailureNotice thicken/mesh hints localize cleanly in Korean.
  const inspectorKoHtml = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(SelectionInspector, {
        model: {
          doc: simplifiedHollowDoc,
          evaluated: simplifiedHollowDoc,
          bodies: simplifiedHollowBodies,
          fresh: true,
          busy: false,
          massReady: true,
        } as never,
        selection: sel(0),
        materialSettings: { material: 'al-6061', setMaterial: () => {} } as never,
        display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centroid', setInertiaAt: () => {} } as never,
        changes: { commit: () => true, setSelection: () => {} } as never,
        children: null,
      }),
    ),
  );
  assert.doesNotMatch(inspectorKoHtml, /Simplified:/, 'Korean inspector must translate Simplified: note');
  assert.doesNotMatch(inspectorKoHtml, /Measured distance from the original:/, 'Korean inspector must translate Measured distance note');
  assert.match(inspectorKoHtml, /메시 단순화:/);
  assert.match(
    localizeExtraValidationHint(
      'A curved face bends tighter than this wall thickness. Reduce Wall thickness so the offset surface does not fold.',
      'ko',
    ) ?? '',
    /벽 두께를 줄여/,
  );

  // 9. Ribbon promotes `decimate` to its own direct tile (so `B-Rep 변환` split button never highlights blue when `decimate` is open)
  // and `isRepeatableTargetAllowedInDomain` hides domain-specific Repeat pills (`decimate`, `sheet-flange`, `surface-patch`, `subd-box`) on `solid`.
  const reverseItems = DOMAIN_RIBBON_GROUPS.mesh[0]!.items ?? [];
  assert.ok(reverseItems.includes('decimate'), 'decimate must be a direct tile in MESH_REVERSE_ITEMS');
  assert.equal(
    isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'decimate', label: '단순화' }, 'mesh'),
    true,
  );
  assert.equal(
    isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'decimate', label: '단순화' }, 'solid'),
    false,
  );
  assert.equal(
    isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'sheet-flange', label: '플랜지' }, 'solid'),
    false,
  );
  assert.equal(
    isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'extrude', label: '돌출' }, 'solid'),
    true,
  );
});
