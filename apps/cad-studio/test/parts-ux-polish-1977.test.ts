import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyMaterialOf, commandById, commands, editCommand, editFields, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { classifyCommandPrereq } from '../src/app/commandPrereq.ts';
import { PARTS_MECHANISM_SPLITS } from '../src/app/designRibbonDomains.ts';
import {
  augmentCamEditFields,
  bevelMateTeethForPitchConeAngle,
  bevelPitchConeAngleDeg,
  inspectMachineElementSafeLimit,
  withRackEditHandles,
  wrapBearingCommand,
  wrapBeltDriveCommand,
  wrapBevelGearCommand,
  wrapCamCommand,
  wrapGearMeshCommand,
  wrapGearRackCommand,
} from '../src/app/mcadCommands/machineElementsCommands.ts';
import {
  STARTER_DRIVE_ROWS,
  loadStarterCatalogKind,
  starterCommandForPrereq,
  studioCommandAvailability,
  type StarterCatalogKind,
} from '../src/app/starterCatalogs.ts';
import { launchStudioCommand } from '../src/app/studioCommandLaunch.ts';

const cmd = (id: string) => commands.find(c => c.id === id)!;

test('#1977 Mount gates on Library table (Lib) and offers 1-click Load sample mounts before unlocking', () => {
  const base = starterDoc();
  const ev = evaluateDoc(base, 1);
  assert.ok(ev.ok);
  const topFace = ev.bodies[0].mesh.faces.findIndex(f => f.exact?.kind === 'plane' && f.exact.n[2] > 0.9);
  assert.ok(topFace >= 0);
  const faceCtx: Ctx = { doc: base, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topFace }], edges: [], bodies: [] } };

  const blocked = studioCommandAvailability(cmd('mount'), faceCtx);
  assert.equal(blocked.ok, false);
  const prereq = classifyCommandPrereq(blocked.ok ? '' : blocked.reason);
  assert.equal(prereq.kind, 'library');
  assert.equal(prereq.badge, 'Lib');
  assert.equal(prereq.action, 'library');

  const notices: Array<{ title: string; action?: { label: string; run(): void } }> = [];
  const loadedKinds: StarterCatalogKind[] = [];
  const launched = launchStudioCommand(cmd('mount'), undefined, {
    model: { doc: base, evaluated: base, ctx: faceCtx, selection: faceCtx.selection, bodies: ev.bodies, unavailable: false, fresh: true, busy: false, nativeVertexReady: false, hasPlacedSelection: false },
    owner: { begin: () => 1, canChangeDocument: () => true, canUseEarlierCut: () => false, cutIntent: () => null, canStartLinkedInset: () => true },
    view: {
      closePalette: () => {},
      closeWorkspaceDrafts: () => {},
      notice: n => notices.push(n),
      clearInputNotice: () => {},
      onLoadStarterCatalog: kind => loadedKinds.push(kind),
    },
    entry: {
      derived: () => { throw new Error('unused'); },
      switchHeldCage: () => false,
      sketch: () => {},
      sketch3D: () => {},
      steps: () => {},
      cut: () => {},
      interference: () => {},
      cage: () => {},
      measureReady: () => false,
      measure: () => {},
      immediate: () => {},
      feature: () => { throw new Error('unused'); },
      select: () => {},
      activate: () => {},
    },
  });
  assert.equal(launched, false);
  assert.equal(notices.at(-1)?.action?.label, 'Load sample mounts');
  notices.at(-1)?.action?.run();
  assert.deepEqual(loadedKinds, ['mounts']);

  // After loading sample mounts, Mount unlocks on the flat face and reports Flat badge when unselected.
  const loadedRes = loadStarterCatalogKind(base, 'mounts');
  assert.ok('doc' in loadedRes);
  const readyAvail = studioCommandAvailability(cmd('mount'), { ...faceCtx, doc: loadedRes.doc });
  assert.equal(readyAvail.ok, true);
  const emptySelAvail = studioCommandAvailability(cmd('mount'), { ...faceCtx, doc: loadedRes.doc, selection: { faces: [], edges: [], bodies: [] } });
  assert.equal(emptySelAvail.ok, false);
  assert.equal(classifyCommandPrereq(emptySelAvail.ok ? '' : emptySelAvail.reason).badge, 'Flat');
});

test('#1977 Pin/Key/Retaining ring only suggest Create Shaft first when no shaft exists and reason is missing shaft', () => {
  const empty = emptyDoc();
  assert.equal(starterCommandForPrereq('pin', 'Select a shaft (from the Shaft command).', empty)?.commandId, 'shaft');
  assert.equal(starterCommandForPrereq('pin', 'The shaft has no cross hole: give it one (edit the shaft).', empty), null);
  assert.equal(starterCommandForPrereq('key', 'The shaft has no keyseat: give it one (edit the shaft).', empty), null);
  assert.equal(starterCommandForPrereq('retaining-ring', 'The shaft has no ring groove: give it one (edit the shaft).', empty), null);

  // When a shaft already exists in the doc, do not suggest creating another shaft.
  const shaftCmd = cmd('shaft');
  const shaftCtx: Ctx = { doc: empty, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const withShaft = shaftCmd.build!(shaftCtx, shaftCmd.defaults!(shaftCtx));
  assert.equal(starterCommandForPrereq('pin', 'Select a shaft (from the Shaft command).', withShaft), null);
  assert.equal(starterCommandForPrereq('key', 'Select a shaft (from the Shaft command).', withShaft), null);
});

test('#1548 Gear pair & Rack: create fields, meshed 3D gizmos, re-edit handles, and Safe Limit tooth-interference block', () => {
  const empty = emptyDoc();
  const emptyCtx: Ctx = { doc: empty, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const gearCmd = commandById('gear')!;
  const gearDoc = gearCmd.build!(emptyCtx, { ...gearCmd.defaults!(emptyCtx), m: 2, teeth: 20, b: 10 });
  const gearEv = evaluateDoc(gearDoc, 1);
  assert.ok(gearEv.ok && gearEv.bodies.length === 1);
  const gearCtx: Ctx = {
    doc: gearDoc,
    bodies: gearEv.bodies,
    selection: { bodies: [0], faces: [], edges: [] },
  };

  // Gear pair create exposes Centre distance (a) & Phase (ph) + 3D handle
  const gm = wrapGearMeshCommand(commandById('gear-mesh')!);
  const gmDef = gm.defaults!(gearCtx);
  const gmFields = gm.fields!(gearCtx, gmDef);
  assert.ok(gmFields.some(f => f.key === 'a'), 'gear-mesh create must expose Centre distance');
  assert.ok(gmFields.some(f => f.key === 'ph'), 'gear-mesh create must expose Phase');
  assert.equal(gmDef.a, 60, 'default nominal centre distance for m=2, z1=20, z2=40 must be 60 mm');
  const gmHandles = gm.handles!(gearCtx, gmDef);
  assert.ok(gmHandles.some(h => h.key === 'a'), 'gear-mesh must expose centre distance 3D handle');
  assert.ok(gmHandles.some(h => h.key === 'dir'), 'gear-mesh must expose direction 3D handle');

  // Safe Limit blocks tooth collision on create (a=55, a=58) and disengagement (a=64)
  assert.throws(() => gm.build!(gearCtx, { ...gmDef, a: 55 }), /Safe Limit/);
  assert.throws(() => gm.build!(gearCtx, { ...gmDef, a: 58 }), /Safe Limit/);
  assert.throws(() => gm.build!(gearCtx, { ...gmDef, a: 64 }), /Safe Limit/);
  const pairDoc = gm.build!(gearCtx, gmDef);
  assert.equal(inspectMachineElementSafeLimit(pairDoc, pairDoc.nodes, 1), null, 'nominal a=60 must pass Safe Limit');

  // Re-edit Safe Limit blocks Centre distance = 55 mm on gear-pair node
  const pairBadNodes = pairDoc.nodes.map((n, i) =>
    i === 1 && n.kind === 'gear' && n.mesh ? { ...n, mesh: { ...n.mesh, centerDistance: 55 } } : n,
  );
  const pairBlock = inspectMachineElementSafeLimit(pairDoc, pairBadNodes, 1);
  assert.ok(pairBlock && pairBlock.severity === 'block', 're-edit a=55 must trigger Safe Limit block');

  // Meshed rack create exposes Slide (ph) + 3D gizmos (h, dir, ph)
  const gr = wrapGearRackCommand(commandById('gear-rack')!);
  const grDef = gr.defaults!(gearCtx);
  const grFields = gr.fields!(gearCtx, grDef);
  assert.ok(grFields.some(f => f.key === 'ph'), 'meshed gear-rack create must expose Slide');
  const grHandles = gr.handles!(gearCtx, grDef);
  assert.ok(grHandles.some(h => h.key === 'h'), 'meshed rack create must expose h handle');
  assert.ok(grHandles.some(h => h.key === 'dir'), 'meshed rack create must expose dir handle');
  assert.ok(grHandles.some(h => h.key === 'ph'), 'meshed rack create must expose Slide handle');

  // Safe Limit blocks Slide = 3.14 mm on create & re-edit
  assert.throws(() => gr.build!(gearCtx, { ...grDef, ph: 3.14 }), /Safe Limit/);
  const rackDoc = gr.build!(gearCtx, grDef);
  assert.equal(inspectMachineElementSafeLimit(rackDoc, rackDoc.nodes, 1), null, 'nominal rack slide=0 must pass Safe Limit');

  const rackBadNodes = rackDoc.nodes.map((n, i) =>
    i === 1 && n.kind === 'rack' && n.mesh ? { ...n, mesh: { ...n.mesh, phase: 3.14 } } : n,
  );
  const rackBlock = inspectMachineElementSafeLimit(rackDoc, rackBadNodes, 1);
  assert.ok(rackBlock && rackBlock.severity === 'block' && rackBlock.code === 'RACK_INTERFERENCE', 're-edit slide=3.14 must block');

  // Rack history re-edit attaches 3D gizmo handles
  const rackEditRaw = editCommand(1, rackDoc.nodes, rackDoc);
  assert.ok(rackEditRaw, 'rack editCommand must exist');
  const rackEditWrapped = withRackEditHandles(rackEditRaw!, 1, rackDoc.nodes);
  const rackEditHandles = rackEditWrapped.handles!(
    { doc: rackDoc, bodies: gearEv.bodies, selection: { bodies: [], faces: [], edges: [] } },
    rackEditWrapped.defaults!({ doc: rackDoc, bodies: gearEv.bodies, selection: { bodies: [], faces: [], edges: [] } }),
  );
  assert.ok(rackEditHandles.some(h => h.key === 'h') && rackEditHandles.some(h => h.key === 'ph'), 'rack re-edit must expose 3D handles');
});

test('#1548 Cam: Parts Labs ribbon entry, roller>=base Safe Limit, follower body toggle, and full re-edit fields', () => {
  assert.ok(
    PARTS_MECHANISM_SPLITS.some(s => s.primaryId === 'cam'),
    'Cam must be exposed as a top-level Parts Labs ribbon button',
  );

  const empty = emptyDoc();
  const emptyCtx: Ctx = { doc: empty, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const camCmd = wrapCamCommand(commandById('cam')!);
  const camDef = camCmd.defaults!(emptyCtx);

  // Roller R25 >= Base R20 blocked on create
  assert.throws(
    () => camCmd.build!(emptyCtx, { ...camDef, follower: 'roller', rb: 20, rr: 25 }),
    /Safe Limit/,
  );

  // Creating with follower body generates cam + follower sketch + follower extrude
  const withFollowerDoc = camCmd.build!(emptyCtx, { ...camDef, withFollower: 'yes' });
  assert.equal(withFollowerDoc.nodes.length, 3, 'cam + follower body must add follower sketch and extrude');
  const folEv = evaluateDoc(withFollowerDoc, 1);
  assert.ok(folEv.ok && folEv.bodies.length === 2, 'cam + follower body must evaluate to 2 solid bodies');

  // Re-edit exposes Follower, Motion, Offset, Rise/Dwell/Return angles & motion laws
  const rawCamEdit = editFields(withFollowerDoc.nodes, 0, {});
  const fullCamEdit = augmentCamEditFields(withFollowerDoc.nodes, 0, rawCamEdit);
  const keys = new Set(fullCamEdit.map(f => f.key));
  for (const required of ['follower', 'motion', 'rb', 'rr', 'e', 'h', 'br', 'lr', 'd1', 'bf', 'lf', 't', 'bore', 'rot']) {
    assert.ok(keys.has(required), `cam re-edit must expose field '${required}'`);
  }

  // Re-edit Safe Limit blocks Roller R25 >= Base R20
  const badCamNodes = withFollowerDoc.nodes.map((n, i) =>
    i === 0 && n.kind === 'cam' ? { ...n, base: 20, roller: 25 } : n,
  );
  const camBlock = inspectMachineElementSafeLimit(withFollowerDoc, badCamNodes, 0);
  assert.ok(camBlock && camBlock.code === 'CAM_ROLLER_TOO_LARGE', 'cam re-edit roller>=base must block');
});

test('#1548 Drives: starter timing-belt rows (gt2-2m, htd-5m) and non-Aluminum belt/chain default materials', () => {
  const timingRows = STARTER_DRIVE_ROWS.filter(r => r.kind === 'timing-belt');
  assert.ok(timingRows.some(r => r.id === 'gt2-2m'), 'STARTER_DRIVE_ROWS must include gt2-2m timing belt');
  assert.ok(timingRows.some(r => r.id === 'htd-5m'), 'STARTER_DRIVE_ROWS must include htd-5m timing belt');

  // Build two GT2 timing pulleys + timing belt and verify belt gets polymer material (NOT al6061)
  const loaded = loadStarterCatalogKind(emptyDoc(), 'drives');
  assert.ok('doc' in loaded);
  const pulleyCmd = commandById('pulley')!;
  const p1Ctx: Ctx = { doc: loaded.doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const d1 = pulleyCmd.build!(p1Ctx, { ...pulleyCmd.defaults!(p1Ctx), row: 'gt2-2m', teeth: 20, w: 10, bore: 5, x: 0, y: 0, z: 0 });
  const d2 = pulleyCmd.build!({ doc: d1, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, { ...pulleyCmd.defaults!(p1Ctx), row: 'gt2-2m', teeth: 20, w: 10, bore: 5, x: 60, y: 0, z: 0 });
  const ev2 = evaluateDoc(d2, 1);
  assert.ok(ev2.ok && ev2.bodies.length === 2, 'two GT2 timing pulleys must evaluate cleanly');

  const beltCmd = wrapBeltDriveCommand(commandById('belt-drive')!);
  const beltCtx: Ctx = { doc: d2, bodies: ev2.bodies, selection: { bodies: [0, 1], faces: [], edges: [] } };
  const beltDoc = beltCmd.build!(beltCtx, beltCmd.defaults!(beltCtx));
  const beltEv = evaluateDoc(beltDoc, 1);
  assert.ok(beltEv.ok && beltEv.bodies.length === 3, 'timing belt drive must evaluate cleanly');
  const beltBody = beltEv.bodies[2]!;
  const beltMat = bodyMaterialOf(beltDoc, beltBody);
  assert.equal(beltMat.assumed, false, 'belt body material must be explicitly assigned (not assumed al6061)');
  assert.equal(beltMat.material.id, 'pa12', 'belt body must use polymer/elastomer material (pa12), not al6061');

  // Chain drive assigns steel material
  const sprocketCmd = commandById('sprocket')!;
  const spDef = sprocketCmd.defaults!(p1Ctx);
  const sd1 = sprocketCmd.build!(p1Ctx, { ...spDef, x: 0, y: 0, z: 0 });
  const sd2 = sprocketCmd.build!({ doc: sd1, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, { ...spDef, x: 180, y: 0, z: 0 });
  const sev2 = evaluateDoc(sd2, 1);
  assert.ok(sev2.ok && sev2.bodies.length === 2);
  const chainDoc = beltCmd.build!({ doc: sd2, bodies: sev2.bodies, selection: { bodies: [0, 1], faces: [], edges: [] } }, beltCmd.defaults!(p1Ctx));
  const chainEv = evaluateDoc(chainDoc, 1);
  assert.ok(chainEv.ok && chainEv.bodies.length === 3);
  const chainMat = bodyMaterialOf(chainDoc, chainEv.bodies[2]!);
  assert.equal(chainMat.assumed, false);
  assert.equal(chainMat.material.id, 'steel', 'chain body must default to steel (7.85 g/cm³)');
});

test('#1810 & #1814 Bearing defaults to steel (7.85 g/cm³), Bevel gear exposes pressure & pitch cone angles, and Sprocket auto-preloads DRIVES', () => {
  // 1. Bearing 6204 defaults to steel (7.85 g/cm³), matching bolts/chains (#1810)
  const loadedBearings = loadStarterCatalogKind(emptyDoc(), 'bearings');
  assert.ok('doc' in loadedBearings);
  const shaftCmd = commandById('shaft')!;
  const shaftCtx: Ctx = { doc: loadedBearings.doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const withShaft = shaftCmd.build!(shaftCtx, shaftCmd.defaults!(shaftCtx));
  const shaftEv = evaluateDoc(withShaft, 1);
  assert.ok(shaftEv.ok && shaftEv.bodies.length === 1);
  const bearingCmd = wrapBearingCommand(commandById('bearing')!);
  const bearingCtx: Ctx = { doc: withShaft, bodies: shaftEv.bodies, selection: { bodies: [0], faces: [], edges: [] } };
  const bDef = bearingCmd.defaults!(bearingCtx);
  const bearingDoc = bearingCmd.build!(bearingCtx, { ...bDef, row: '6204' });
  const bearingEv = evaluateDoc(bearingDoc, 1);
  assert.ok(bearingEv.ok && bearingEv.bodies.length === 2);
  const bearingMat = bodyMaterialOf(bearingDoc, bearingEv.bodies[1]!);
  assert.equal(bearingMat.assumed, false, 'bearing material must be explicitly assigned');
  assert.equal(bearingMat.material.id, 'steel', 'bearing 6204 must default to steel (7.85 g/cm³)');

  // 2. Bevel gear exposes Pressure angle α and Pitch cone angle δ (#1814)
  const bevelCmd = wrapBevelGearCommand(commandById('bevel-gear')!);
  const emptyCtx: Ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const bevelDef = bevelCmd.defaults!(emptyCtx);
  const bevelFields = bevelCmd.fields!(emptyCtx, bevelDef);
  assert.ok(bevelFields.some(f => f.key === 'pa'), 'bevel-gear must expose real pa (Pressure angle α) field');
  assert.ok(bevelFields.some(f => f.key === 'coneAngle'), 'bevel-gear must expose coneAngle field');
  assert.equal(bevelPitchConeAngleDeg(20, 20, 90), 45);
  assert.equal(bevelMateTeethForPitchConeAngle(20, 45, 90), 20);
  const miterDoc = bevelCmd.build!(emptyCtx, { ...bevelDef, teeth: 20, mate: 40, sigma: 90, coneAngle: 45 });
  const miterNode = miterDoc.nodes[miterDoc.nodes.length - 1];
  assert.equal(miterNode?.kind, 'bevel-gear');
  if (miterNode?.kind === 'bevel-gear') {
    assert.equal(miterNode.mateTeeth, 20, 'setting pitch cone angle 45° must analytically update mateTeeth to 20');
  }

  // 3. Sprocket with empty DRIVES auto-preloads starter drives instead of blocking (#1814)
  const loadedKinds: StarterCatalogKind[] = [];
  const launched = launchStudioCommand(commandById('sprocket')!, undefined, {
    model: { doc: emptyDoc(), evaluated: emptyDoc(), ctx: emptyCtx, selection: emptyCtx.selection, bodies: [], unavailable: false, fresh: true, busy: false, nativeVertexReady: false, hasPlacedSelection: false },
    owner: { begin: () => 1, canChangeDocument: () => true, canUseEarlierCut: () => false, cutIntent: () => null, canStartLinkedInset: () => true },
    view: {
      closePalette: () => {},
      closeWorkspaceDrafts: () => {},
      notice: () => {},
      clearInputNotice: () => {},
      onLoadStarterCatalog: kind => loadedKinds.push(kind),
    },
    entry: {
      derived: () => { throw new Error('unused'); },
      switchHeldCage: () => false,
      sketch: () => {},
      sketch3D: () => {},
      steps: () => {},
      cut: () => {},
      interference: () => {},
      cage: () => {},
      measureReady: () => false,
      measure: () => {},
      immediate: () => {},
      feature: () => { throw new Error('unused'); },
      select: () => {},
      activate: () => {},
    },
  });
  assert.equal(launched, true, 'Sprocket should auto-load starter drives and return true');
  assert.deepEqual(loadedKinds, ['drives']);

  // 4. Belt library prereq reason translates cleanly in KO (#1814)
  const beltPrereq = classifyCommandPrereq('Load your belt rows first (Library panel, DRIVES): none is built in.', 'ko');
  assert.ok(beltPrereq.reason.includes('라이브러리 패널'), `Expected Korean library prereq, got: ${beltPrereq.reason}`);
});

test('#1996 Parts Labs: spring coil upper bound, repeat chip domain clearing, fastener prereq KO, and Shaft i18n', async () => {
  const { SPRING_ACTIVE_COILS_MAX, validateSpringValues } = await import('../src/app/gizmoSafeLimits.ts');
  const { domainForCommandId } = await import('../src/app/designRibbonDomains.ts');
  const { isRepeatableTargetAllowedInDomain } = await import('../src/app/controllers/stageOverlays/StageWorkspaceAndChromeOverlays.tsx');
  const { translateNodeFieldLabel } = await import('../src/i18n/fieldsRibbonI18n.ts');

  // 1. Spring active coils upper bound blocks 999 synchronously
  assert.equal(SPRING_ACTIVE_COILS_MAX, 100);
  const coilErr = validateSpringValues({ d: 2, D: 16, n: 999 });
  assert.ok(coilErr && coilErr.diagnosticCode === 'SPRING_COILS_RANGE' && coilErr.limit === 100);
  assert.equal(validateSpringValues({ d: 2, D: 16, n: 10 }), null);

  // 2. Domain-specific repeat chips (spring, decimate, subd-box) hide on return to Solid
  assert.equal(domainForCommandId('spring'), 'parts');
  assert.equal(domainForCommandId('decimate'), 'mesh');
  assert.equal(domainForCommandId('subd-box'), 'subd');
  assert.equal(isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'spring', label: 'Spring' }, 'solid'), false);
  assert.equal(isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'spring', label: 'Spring' }, 'parts'), true);
  assert.equal(isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'decimate', label: 'Simplify' }, 'solid'), false);
  assert.equal(isRepeatableTargetAllowedInDomain({ kind: 'command', commandId: 'subd-box', label: 'Box' }, 'solid'), false);

  // 3. Fastener missing-sizes tooltip translates cleanly in Korean
  const fastenerPrereq = classifyCommandPrereq('[FASTENER_SIZE_ROW] no fastener sizes loaded — load your fastener sizes (samples/rows/fastener-sizes.json is an example)', 'ko');
  assert.ok(fastenerPrereq.reason.includes('라이브러리 패널'), `Expected Korean fastener prereq, got: ${fastenerPrereq.reason}`);
  assert.equal(/no fastener sizes loaded/i.test(fastenerPrereq.reason), false);

  // 4. Shaft & Convert-to-BRep field labels translate cleanly in Korean
  assert.equal(translateNodeFieldLabel('ko', 'Keyseat width (estimate)'), '키홈 폭 (추정치)');
  assert.equal(translateNodeFieldLabel('ko', 'Keyseat depth t1 (estimate)'), '키홈 깊이 t1 (추정치)');
  assert.equal(translateNodeFieldLabel('ko', 'Disc cutter radius'), '디스크 커터 반지름');
  assert.equal(translateNodeFieldLabel('ko', 'Groove Ø (estimate)'), '홈 지름 Ø (추정치)');
  assert.equal(translateNodeFieldLabel('ko', 'Planar angle'), '평면 판정 각도');
  assert.equal(translateNodeFieldLabel('ko', 'Smooth angle'), '곡면 부드러움 각도');
  assert.equal(translateNodeFieldLabel('ko', 'Unrecognized regions'), '미인식 영역');
  assert.equal(translateNodeFieldLabel('ko', 'Closed and ground'), '폐쇄 및 연삭');
});
