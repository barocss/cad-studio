import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, editFields, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type Vec3 } from '@barocss/cad-model/engine';
import { isCutPattern, savedCutPatternSource } from '../src/app/cutPatternSource';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { contextualActionChips } from '../src/app/modelRail';
import { isStudioCommandQualified } from '../src/app/studioCapabilityGate';
import type { Active } from '../src/app/commandState';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import { NODE_FIELD_LABEL_EXTRA_KO } from '../src/i18n/fieldsRibbonI18n';
import { localizedCommandTooltipLabel } from '../src/ui/commandI18n';
import { commandIconName } from '../src/ui/commandIcons';
import { iconFor } from '../src/ui/featureIcon';
import { HUD_FIELD_LABEL_I18N } from '../src/ui/hudLabelMaps';
import { paletteList } from '../src/ui/paletteList';
import { retargetActiveCurvedHolePick } from '../src/viewport/useViewportPicking';

function makeCylinderDoc(radius = 20, height = 40): StudioDoc {
  const cylCmd = commands.find(c => c.id === 'cylinder')!;
  const baseCtx: Ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const defaults = cylCmd.defaults ? cylCmd.defaults(baseCtx) : {};
  return cylCmd.build!(baseCtx, { ...defaults, r: radius, h: height, x: 0, y: 0, z: 0 });
}

function makeCtx(doc: StudioDoc, selection: Selection, pick?: Vec3): Ctx {
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true, ev.ok ? '' : ev.error.detail);
  return {
    doc,
    bodies: ev.bodies,
    selection,
    ...(pick ? { pick } : {}),
  };
}

test('#1193: curved cylindrical face selection with 3D pick.point enables Hole, contextual chip, build, eval, and active HUD re-pick', () => {
  const doc = makeCylinderDoc(20, 40);
  const ev0 = evaluateDoc(doc, 0);
  assert.equal(ev0.ok, true);
  const cylBody = ev0.bodies[0];
  const cylFaceIdx = cylBody.mesh.faces.findIndex(f => f.kind === 'curved');
  assert.ok(cylFaceIdx >= 0, 'cylinder should expose a curved side face');

  const pickPoint: Vec3 = [20, 0, 20];
  const selection: Selection = { faces: [{ body: 0, face: cylFaceIdx }], edges: [], bodies: [] };
  const ctx = makeCtx(doc, selection, pickPoint);

  const rawHole = commands.find(c => c.id === 'hole');
  assert.ok(rawHole, 'SDK must provide hole command');
  const holeCmd = resolveStudioCommand(rawHole);

  // 1. Capability gate & availability succeed on curved cylindrical face with 3D pick.point
  assert.equal(holeCmd.available(ctx).ok, true, 'hole should be available on curved face with pick.point');
  assert.equal(isStudioCommandQualified(ctx, holeCmd), true, 'studio capability gate must qualify curved-face hole');

  // 2. Contextual action chips include Hole on curved face
  const chips = contextualActionChips(ctx, true);
  assert.ok(chips.some(chip => chip.command.id === 'hole'), 'contextualActionChips must offer Hole for curved face');

  // 3. Curved-face hole fields include angleDeg, Tangent offset (x), Axial offset (y)
  const defaults = holeCmd.defaults ? holeCmd.defaults(ctx) : {};
  const fields = holeCmd.fields ? holeCmd.fields(ctx, defaults) : [];
  assert.ok(fields.some(f => f.key === 'angleDeg'), 'curved hole fields must include angleDeg');
  assert.ok(fields.some(f => f.key === 'x' && f.label === 'Tangent offset'), 'curved hole fields must include Tangent offset');
  assert.ok(fields.some(f => f.key === 'y' && f.label === 'Axial offset'), 'curved hole fields must include Axial offset');

  // 4. Build & evaluate radial through hole and radial blind hole cleanly on SDK v0.5.74
  const throughDoc = holeCmd.build!(ctx, { ...defaults, type: 'through', d: 6 });
  const throughEv = evaluateDoc(throughDoc, 0);
  assert.equal(throughEv.ok, true, throughEv.ok ? '' : throughEv.error.detail);
  const baseVol = cylBody.volume ?? 0;
  const throughVol = throughEv.bodies[0].volume ?? 0;
  assert.ok(throughVol > 0 && throughVol < baseVol - 100, `through hole should remove volume (base=${baseVol}, after=${throughVol})`);

  const blindDoc = holeCmd.build!(ctx, { ...defaults, type: 'blind', d: 6, depth: 8 });
  const blindEv = evaluateDoc(blindDoc, 0);
  assert.equal(blindEv.ok, true, blindEv.ok ? '' : blindEv.error.detail);
  const blindVol = blindEv.bodies[0].volume ?? 0;
  assert.ok(blindVol > throughVol && blindVol < baseVol - 50, `blind hole should remove less volume than through hole (blind=${blindVol}, through=${throughVol})`);

  // 5. Re-picking a curved face while Hole HUD is active forwards the new 3D surface pick.point
  const activeHole: Active = {
    cmd: holeCmd,
    ctx,
    values: { ...defaults, type: 'blind', d: 8, depth: 10, angleDeg: 30, x: 2, y: 3 },
    preview: 'ok',
  };
  const nextPickPoint: Vec3 = [0, 20, 12];
  const retargeted = retargetActiveCurvedHolePick(activeHole, {
    face: { body: 0, face: cylFaceIdx },
    point: nextPickPoint,
  });
  assert.ok(retargeted && !('error' in retargeted), 're-picking curved face while Hole HUD is active must succeed');
  assert.deepEqual(retargeted.ctx.pick, nextPickPoint, 'ctx.pick must update to the newly clicked 3D point');
  assert.equal(retargeted.values.d, 8, 'user diameter must be preserved across curved-face re-pick');
  assert.equal(retargeted.values.angleDeg, 0, 'angleDeg should reset to 0 at newly clicked point');
  assert.equal(retargeted.values.x, 0, 'tangent offset should reset to 0 at newly clicked point');
  assert.equal(retargeted.values.y, 0, 'axial offset should reset to 0 at newly clicked point');
  const retargetedDoc = holeCmd.build!(retargeted.ctx, retargeted.values);
  const retargetedEv = evaluateDoc(retargetedDoc, 0);
  assert.equal(retargetedEv.ok, true, retargetedEv.ok ? '' : retargetedEv.error.detail);
});

test('#1194: circular-feature-pattern is wired in Ribbon/Palette/i18n/History, evaluates 6-hole flange pattern, and supports History re-edit', () => {
  // 1. i18n parity & HUD/NodeEditor field labels
  const parity = findMissingI18nKeys();
  assert.equal(parity.ok, true, 'EN and KO i18n keys must remain in strict parity');
  assert.deepEqual(parity.missingInTarget, []);
  assert.deepEqual(parity.extraInTarget, []);
  assert.deepEqual(parity.emptyInTarget, []);

  for (const label of ['Tangent offset', 'Axial offset', 'Axis', 'Span', 'Pivot X', 'Pivot Y', 'Pivot Z']) {
    const key = HUD_FIELD_LABEL_I18N[label];
    assert.ok(key, `HUD_FIELD_LABEL_I18N must map "${label}"`);
    assert.ok(translate('en', key).length > 0, `EN translation missing for ${key}`);
    assert.ok(translate('ko', key).length > 0, `KO translation missing for ${key}`);
  }
  assert.equal(NODE_FIELD_LABEL_EXTRA_KO['Tangent offset'], '접선 오프셋');
  assert.equal(NODE_FIELD_LABEL_EXTRA_KO['Axial offset'], '축 방향 오프셋');
  assert.equal(NODE_FIELD_LABEL_EXTRA_KO['Pivot X'], '기준점 X');

  // 2. Command registration, icons, cutPatternSource, and EN/KO Command Palette searchability
  const rawCfp = commands.find(c => c.id === 'circular-feature-pattern');
  assert.ok(rawCfp, 'SDK v0.5.74 must expose circular-feature-pattern');
  const cfpCmd = resolveStudioCommand(rawCfp);

  assert.equal(isCutPattern('circular-feature-pattern'), true);
  assert.equal(commandIconName('circular-feature-pattern', 'category'), 'cad-pattern-circular');
  assert.equal(
    iconFor({
      kind: 'circular-feature-pattern',
      parent: { node: 1, side: 'solid' },
      axis: 'z',
      count: 6,
      span: 360,
      pivot: [0, 0, 0],
    }),
    'cad-pattern-circular',
  );
  assert.equal(
    localizedCommandTooltipLabel(cfpCmd, (k, v) => translate('en', k, v)),
    'Circular feature pattern',
  );
  assert.equal(
    localizedCommandTooltipLabel(cfpCmd, (k, v) => translate('ko', k, v)),
    '원형 피처 패턴',
  );

  // Build cylinder flange (R=30, H=10) + 1 through hole at [18, 0] (d=6) via Hole command
  const flangeDoc = makeCylinderDoc(30, 10);
  const flangeEv = evaluateDoc(flangeDoc, 0);
  assert.equal(flangeEv.ok, true, flangeEv.ok ? '' : flangeEv.error.detail);
  const topFaceIdx = flangeEv.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0, 'flange must expose top planar face');
  const holeCmd = resolveStudioCommand(commands.find(c => c.id === 'hole')!);
  const holeCtx = makeCtx(flangeDoc, { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] });
  const doc = holeCmd.build!(holeCtx, { ...(holeCmd.defaults ? holeCmd.defaults(holeCtx) : {}), type: 'through', d: 6, x: 18, y: 0 });

  const oneHoleEv = evaluateDoc(doc, 0);
  assert.equal(oneHoleEv.ok, true, oneHoleEv.ok ? '' : oneHoleEv.error.detail);
  const oneHoleVol = oneHoleEv.bodies[0].volume ?? 0;

  const ctx = makeCtx(doc, { faces: [], edges: [], bodies: [0] });

  // Searchable in Command Palette in both EN and KO
  const enMatches = paletteList('Circular feature pattern', ctx, commands, undefined, 'en', 'Design');
  assert.ok(enMatches.some(item => item.c.id === 'circular-feature-pattern'), 'Command Palette must find circular-feature-pattern in EN');
  const koMatches = paletteList('원형 피처 패턴', ctx, commands, undefined, 'ko', 'Design');
  assert.ok(koMatches.some(item => item.c.id === 'circular-feature-pattern'), 'Command Palette must find circular-feature-pattern in KO');

  // 3. Build & evaluate 6-hole circular feature pattern on flange
  assert.equal(cfpCmd.available(ctx).ok, true, 'circular-feature-pattern must be available on holed flange');
  const defaults = cfpCmd.defaults ? cfpCmd.defaults(ctx) : {};
  const patDoc = cfpCmd.build!(ctx, { ...defaults, axis: 'z', count: 6, span: 360, px: 0, py: 0, pz: 0 });
  const patNodeIdx = patDoc.nodes.length - 1;
  const patNode = patDoc.nodes[patNodeIdx];
  assert.equal(patNode.kind, 'circular-feature-pattern');
  assert.ok(savedCutPatternSource(patNode, patDoc.nodes), 'savedCutPatternSource should resolve source label');

  const patEv = evaluateDoc(patDoc, 0);
  assert.equal(patEv.ok, true, patEv.ok ? '' : patEv.error.detail);
  const sixHoleVol = patEv.bodies[0].volume ?? 0;
  // 5 additional r=3, h=10 holes remove ~ 5 * pi * 9 * 10 = ~1413.7 mm^3
  const expectedDelta = 5 * Math.PI * 3 * 3 * 10;
  const actualDelta = oneHoleVol - sixHoleVol;
  assert.ok(
    Math.abs(actualDelta - expectedDelta) < 50,
    `6-hole circular feature pattern should remove 5 additional holes (expected ~${expectedDelta.toFixed(1)}, got ${actualDelta.toFixed(1)})`,
  );

  // 4. History re-edit works cleanly (change count from 6 to 8)
  const fields = editFields(patDoc.nodes, patNodeIdx);
  const countField = fields.find(f => f.key === 'count');
  assert.ok(countField && countField.kind === 'number', 'editFields must expose editable count field');
  assert.equal(countField.get(patDoc.nodes), 6);
  const editedNodes = countField.set(patDoc.nodes, 8);
  const editedDoc: StudioDoc = {
    ...patDoc,
    nodes: editedNodes,
  };
  const editedEv = evaluateDoc(editedDoc, 0);
  assert.equal(editedEv.ok, true, editedEv.ok ? '' : editedEv.error.detail);
  const eightHoleVol = editedEv.bodies[0].volume ?? 0;
  assert.ok(eightHoleVol < sixHoleVol - 400, `History re-edit to 8 holes should remove 2 more holes (six=${sixHoleVol}, eight=${eightHoleVol})`);
});
