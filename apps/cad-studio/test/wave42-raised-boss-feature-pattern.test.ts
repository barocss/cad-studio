import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, featureId, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { prepareCutPatternLaunch } from '../src/app/commandLaunchContext';
import {
  cutPatternSourceLabel,
  earlierRectangularCutSource,
  selectedCutPatternSource,
} from '../src/app/cutPatternSource';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';

function makeCtx(doc: StudioDoc, selection: Selection): Ctx {
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true, ev.ok ? '' : ev.error.detail);
  return { doc, bodies: ev.bodies, selection };
}

test('raised-boss 3D face picking & History selection resolve earlier Union boss across downstream Hole in Linear, Rectangular, and Circular Feature Patterns', () => {
  // n0: base sketch, n1: base plate (90x60x10), n2: boss sketch, n3: boss extrude (8x8x6), n4: union, n5: hole
  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [90, 60] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [10, 10], max: [18, 18] });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 6, from: 10 });
  doc = withNode(doc, { kind: 'union', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' } });
  doc = withNode(doc, { kind: 'hole', parent: { node: 4, side: 'solid' }, center: [76, 48], radius: 4 });

  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  const bossToolId = featureId(doc.nodes, 3);
  const bossFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.name.startsWith(`${bossToolId}.`));
  assert.ok(bossFaceIdx >= 0, 'expected raised-boss face on post-hole body');

  // 1. 3D face selection on Boss 1 (`n3.*`) resolves to `Union (n4)` even though leaf `n5` is a Hole!
  const faceSel: Selection = { faces: [{ body: 0, face: bossFaceIdx }], edges: [], bodies: [] };
  const faceCtx = makeCtx(doc, faceSel);
  assert.equal(selectedCutPatternSource(faceCtx), 4);
  assert.equal(cutPatternSourceLabel(doc.nodes, selectedCutPatternSource(faceCtx)), `Union (${featureId(doc.nodes, 4)})`);

  // 2. History selection of either the Union node (4) or the Boss tool Extrude node (3) resolves source = { node: 4, side: 'solid' }
  const bodySel: Selection = { faces: [], edges: [], bodies: [0] };
  const bodyCtx = makeCtx(doc, bodySel);
  assert.deepEqual(earlierRectangularCutSource(bodyCtx, 'linear-feature-pattern', 4), { node: 4, side: 'solid' });
  assert.deepEqual(earlierRectangularCutSource(bodyCtx, 'rectangular-feature-pattern', 3), { node: 4, side: 'solid' });
  assert.deepEqual(earlierRectangularCutSource(bodyCtx, 'circular-feature-pattern', 3), { node: 4, side: 'solid' });

  const linCmd = resolveStudioCommand(commands.find(c => c.id === 'linear-feature-pattern')!);
  const rectCmd = resolveStudioCommand(commands.find(c => c.id === 'rectangular-feature-pattern')!);
  const circCmd = resolveStudioCommand(commands.find(c => c.id === 'circular-feature-pattern')!);

  const launch = prepareCutPatternLaunch({
    command: linCmd,
    ctx: bodyCtx,
    doc,
    selection: bodySel,
    intent: { doc, selection: bodySel, index: 3 },
    canUseEarlier: true,
  });
  assert.ok(!('notice' in launch) && launch.source?.node === 4);

  // 3. Build & evaluate Linear and Rectangular feature patterns directly from 3D raised-boss face pick
  assert.equal(linCmd.available(faceCtx).ok, true);
  assert.equal(rectCmd.available(faceCtx).ok, true);

  const plateMinusHole = 90 * 60 * 10 - Math.PI * 16 * 10;
  const bossVol = 8 * 8 * 6;

  const linBuilt = linCmd.build!(faceCtx, { axis: 'x', spacing: 18, count: 3 });
  const linEv = evaluateDoc(linBuilt, 0);
  assert.equal(linEv.ok, true, linEv.ok ? '' : linEv.error.detail);
  assert.ok(Math.abs((linEv.bodies[0].volume ?? 0) - (plateMinusHole + 3 * bossVol)) < 1e-1);

  const rectBuilt = rectCmd.build!(faceCtx, { axis: 'x', spacing: 18, count: 3, axis2: 'y', spacing2: 18, count2: 2 });
  const rectEv = evaluateDoc(rectBuilt, 0);
  assert.equal(rectEv.ok, true, rectEv.ok ? '' : rectEv.error.detail);
  assert.ok(Math.abs((rectEv.bodies[0].volume ?? 0) - (plateMinusHole + 6 * bossVol)) < 1e-1);

  // 4. Circular feature pattern on flange with earlier cylindrical raised boss + downstream center hole
  let flange = withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 40 });
  flange = withNode(flange, { kind: 'extrude', sketch: 0, height: 10 });
  flange = withNode(flange, { kind: 'sketch', profile: 'circle', center: [26, 0], radius: 4 });
  flange = withNode(flange, { kind: 'extrude', sketch: 2, height: 7, from: 10 });
  flange = withNode(flange, { kind: 'union', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' } });
  flange = withNode(flange, { kind: 'hole', parent: { node: 4, side: 'solid' }, center: [0, 0], radius: 8 });
  const flangeEv = evaluateDoc(flange, 0);
  assert.equal(flangeEv.ok, true);
  const cylBossId = featureId(flange.nodes, 3);
  const cylBossFaceIdx = flangeEv.bodies[0].mesh.faces.findIndex(f => f.name.startsWith(`${cylBossId}.`));
  assert.ok(cylBossFaceIdx >= 0);

  const flangeFaceCtx = makeCtx(flange, { faces: [{ body: 0, face: cylBossFaceIdx }], edges: [], bodies: [] });
  assert.equal(circCmd.available(flangeFaceCtx).ok, true);
  const circBuilt = circCmd.build!(flangeFaceCtx, { axis: 'z', count: 5, span: 360, px: 0, py: 0, pz: 0 });
  const circEv = evaluateDoc(circBuilt, 0);
  assert.equal(circEv.ok, true, circEv.ok ? '' : circEv.error.detail);
  const expectedFlangeVol = Math.PI * 1600 * 10 - Math.PI * 64 * 10 + 5 * (Math.PI * 16 * 7);
  assert.ok(Math.abs((circEv.bodies[0].volume ?? 0) - expectedFlangeVol) < 1e-1);
});
