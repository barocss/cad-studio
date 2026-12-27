import test from 'node:test';
import assert from 'node:assert/strict';
import { commandNumberRule, historyNumberRule, featureNumberInvalid } from '../src/app/featureNumberInput';
test('Keyway width and depth are positive in creation and history; angle allows zero',()=>{
 const nodes=[{kind:'keyway' as const,parent:{node:0,side:'solid' as const},face:'n0.hole0.side0',width:6,depth:2.8}];
 for(const key of ['b','t2']) {
  assert.equal(commandNumberRule('keyway',key),'positive');assert.equal(historyNumberRule(nodes,0,key),'positive');
  for(const value of [0,-1,NaN,Infinity]) assert.equal(featureNumberInvalid(value,'positive'),true);
  assert.equal(featureNumberInvalid(2.8,'positive'),false);
 }
 assert.equal(historyNumberRule(nodes,0,'angle'),undefined);
});

test('keyway precondition, fastener undo label, gear root symmetry, spring label disambiguation, and re-edit gizmos', async () => {
  const { classifyCommandPrereq } = await import('../src/app/commandPrereq');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { translateHudFieldLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const { withKeywayEditHandles, withSpringEditHandles, wrapGearCommand } = await import('../src/app/mcadCommands/machineElementsCommands');
  const { commandById } = await import('@barocss/cad-model/app');
  const { emptyDoc, withNode } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');

  // 1. Keyway precondition clearly names hub bore (inner hole face), not shaft/bore.
  const prereqKo = classifyCommandPrereq("Select one bore (a cylindrical hole's face) of the hub.", 'ko');
  assert.equal(prereqKo.pill, '필수: 허브 보어(구멍 내면)');
  assert.equal(studioT('ko', 'tooltip.keyway'), '허브 보어(구멍 내면)에 키홈 절삭');

  // 2. Fastener Cosmetic -> Modelled (helix) collapsing 5 -> 1 nodes reports Edit Fastener, not Delete Sketch.
  const beforeDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'polygon', sides: 6, radius: 5, center: [0, 0] },
      { kind: 'extrude', sketch: 0, height: 4 },
      { kind: 'sketch', profile: 'circle', radius: 3, center: [0, 0] },
      { kind: 'extrude', sketch: 2, height: 20 },
      { kind: 'union', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' }, made: { command: 'fastener', nodes: 5, values: { thread: 'cosmetic' } } },
    ] as never,
  };
  const afterDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'fastener', size: 'M6', length: 20, made: { command: 'fastener', nodes: 1, values: { thread: 'modelled' } } },
    ] as never,
  };
  const labelKo = describeHistoryAction(beforeDoc, afterDoc, 'ko');
  assert.equal(labelKo, studioT('ko', 'history.action.editFeature', { feature: studioT('ko', 'cmd.fastener') }));
  assert.doesNotMatch(labelKo, /스케치|삭제/);

  // 3. Spring ends label disambiguated from Hole/Extrude Ends ('깊이 조건').
  assert.equal(translateHudFieldLabel('ko', 'Ends'), '깊이 조건');
  assert.equal(translateHudFieldLabel('ko', 'Spring ends'), '끝단 형식');

  // 4. Gear create wrapper exposes root, tool tip radius, and rotation symmetrically with re-edit.
  const rawGear = commandById('gear')!;
  const wrappedGear = wrapGearCommand(rawGear);
  const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [] } };
  const gDefs = wrappedGear.defaults!(emptyCtx);
  assert.equal(gDefs.root, 'spur-gear@1');
  const gFields = wrappedGear.fields!(emptyCtx, gDefs).map(f => f.key);
  assert.ok(gFields.includes('root') && gFields.includes('rho') && gFields.includes('rot'));
  const gDoc = wrappedGear.build!(emptyCtx, { ...gDefs, root: 'spur-gear@1', rho: 0.6, rot: 15 });
  const gNode = gDoc.nodes[0] as { generator?: string; toolTipRadius?: number; rotation?: number };
  assert.equal(gNode.generator, 'spur-gear@1');
  assert.equal(gNode.toolTipRadius, 0.6);
  assert.equal(gNode.rotation, 15);

  // 5. Spring & Keyway re-edit 3D gizmos restore mean coil Ø arrow and bore depth/angle arc handles.
  const spDoc = withNode(emptyDoc(), { kind: 'spring', wire: 2, diameter: 20, activeCoils: 6, pitch: 5, hand: 'right', ends: 'closed-ground', center: [0, 0], generator: 'spring@0' });
  const spEdit = withSpringEditHandles({ id: 'edit', label: 'Edit Spring', group: 'modify', available: () => ({ ok: true }) }, 0, spDoc.nodes);
  const spHandles = spEdit.handles!({ doc: spDoc, bodies: [], selection: { bodies: [], faces: [], edges: [] } }, { D: 24 });
  assert.equal(spHandles.some(h => h.key === 'D' && h.scale === 2), true);

  let hubDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', radius: 16, center: [0, 0] });
  hubDoc = withNode(hubDoc, { kind: 'extrude', sketch: 0, height: 12 });
  hubDoc = withNode(hubDoc, { kind: 'hole', parent: { node: 1, side: 'solid' }, face: 'n1.top', center: [0, 0], radius: 8 });
  const hubEval = evaluateDoc(hubDoc, 0);
  assert.equal(hubEval.ok, true);
  const boreFace = hubEval.ok ? hubEval.bodies[0]!.mesh.faces.find(f => f.exact?.kind === 'cylinder' && f.name.includes('n2.')) : undefined;
  assert.ok(boreFace);
  const kwDoc = withNode(hubDoc, { kind: 'keyway', parent: { node: 2, side: 'solid' }, face: boreFace.name, width: 6, depth: 2.8, angle: 0 });
  const kwEdit = withKeywayEditHandles({ id: 'edit', label: 'Edit Keyway', group: 'modify', available: () => ({ ok: true }) }, 3, kwDoc.nodes);
  const kwHandles = kwEdit.handles!({ doc: kwDoc, bodies: hubEval.ok ? hubEval.bodies : [], selection: { bodies: [], faces: [], edges: [] } }, { depth: 3.0, angle: 30 });
  assert.equal(kwHandles.some(h => h.key === 'depth'), true);
  assert.equal(kwHandles.some(h => h.key === 'angle' && Boolean(h.arc)), true);

  // 6. Real Pressure angle α (pa: 12°..35°) wired symmetrically across creation and re-edit via v0.5.119.
  assert.equal(translateHudFieldLabel('ko', 'Pressure angle α'), '압력각 α');
  assert.ok(gFields.includes('pa'), 'gear creation must expose pa');
  const spurVols = [14.5, 20, 25].map(pa => {
    const doc = wrappedGear.build!(emptyCtx, { ...gDefs, teeth: 24, pa });
    const ev = evaluateDoc(doc, 1);
    assert.equal(ev.ok, true, `gear pa=${pa}° evaluate failed`);
    return ev.ok ? ev.bodies[0]!.volume! : NaN;
  });
  assert.equal(new Set(spurVols.map(v => v.toFixed(3))).size, 3, `gear volumes must differ across 14.5°/20°/25°: ${spurVols}`);
  const { editFields } = await import('@barocss/cad-model/app');
  const g20Doc = wrappedGear.build!(emptyCtx, { ...gDefs, teeth: 24, pa: 20 });
  const paEdit = editFields(g20Doc.nodes, 0).find(f => f.key === 'pa');
  assert.ok(paEdit && paEdit.kind === 'number', 'gear re-edit must expose pa');
  assert.equal(paEdit.get(g20Doc.nodes), 20);
  const g25Nodes = paEdit.set(g20Doc.nodes, 25);
  const g25Eval = evaluateDoc({ ...g20Doc, nodes: g25Nodes }, 1);
  assert.equal(g25Eval.ok, true);
  assert.ok(Math.abs((g25Eval.ok ? g25Eval.bodies[0]!.volume! : NaN) - spurVols[2]!) < 1e-6, 're-edit pa=25° matches creation pa=25°');
});
