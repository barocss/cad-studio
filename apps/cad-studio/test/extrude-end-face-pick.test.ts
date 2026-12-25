import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceExtrudeEndFace, shownExtrudeEndFace } from '../src/app/extrudeEndFace';
import type { Active } from '../src/app/commandState';
import { extrudeCommand } from '@barocss/cad-model/app';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';

test('an Extrude end face maps through reordered previews and refuses generated or ambiguous ownership', () => {
  const doc: StudioDoc = {
    format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [-5, -5], max: [15, 15] },
      { id: 'n1', kind: 'extrude', sketch: 0, from: 20, height: 5 },
      { id: 'n2', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] },
    ],
    outputs: { b1: { node: 1, side: 'solid' } }, nextId: 3,
  };
  const base = evaluateDoc(doc, 0);
  assert.ok(base.ok);
  const active: Active = {
    cmd: extrudeCommand, values: { depth: 'to-face', endBody: 0, endFace: 'n1.bottom' }, preview: 'ok',
    ctx: { doc, viewportEndFace: true, bodies: base.bodies, selection: { sketches: [2], faces: [], edges: [], bodies: [] } },
  };
  const preview = evaluateDoc(active.cmd.build!(active.ctx, active.values), 1);
  assert.ok(preview.ok);
  const [retained, generated] = preview.bodies;
  const shown = [generated, retained];
  const face = retained.mesh.faces.find(face => face.name === 'n1.bottom')!.index;
  const hit = { face: { body: 1, face }, edge: null };
  assert.deepEqual(sourceExtrudeEndFace(active, shown, hit), { body: 0, face });
  assert.deepEqual(shownExtrudeEndFace(active, shown), { body: 1, face });
  assert.equal(sourceExtrudeEndFace(active, shown, { ...hit, face: { body: 0, face } }), null);
  assert.equal(sourceExtrudeEndFace(active, shown, { ...hit, instance: 'i1' }), null);
  assert.equal(sourceExtrudeEndFace(active, shown, { ...hit, instanceCap: { body: 1 } }), null);
  assert.equal(sourceExtrudeEndFace(active, shown, { ...hit, direct: 'surface' }), null);
  assert.equal(sourceExtrudeEndFace(active, [...shown, retained], hit), null);
  const wrongRef = { ...retained, ref: { node: 3, side: 'solid' as const } };
  assert.equal(sourceExtrudeEndFace(active, [generated, wrongRef], hit), null);
  const mergedFace = { ...retained.mesh.faces[face], name: 'n1.bottom+n1.side0' };
  const merged = { ...retained, mesh: { ...retained.mesh, faces: retained.mesh.faces.map((value, index) => index === face ? mergedFace : value) } };
  assert.equal(sourceExtrudeEndFace(active, [generated, merged], hit), null);
});

test('#1478: Replace face accepts tilted planar face on another solid and enforces facePick + localized reference-plane hints', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { commands } = await import('@barocss/cad-model/app');
  const replaceFaceCommand = commands.find(c => c.id === 'replace-face')!;
  const { emptyDoc } = await import('@barocss/cad-model/doc');
  const { HUD_STEP_LABEL_I18N, HUD_STEP_TEXT_I18N } = await import('../src/ui/hudLabelMaps');
  const { t } = await import('../src/i18n/studioI18n');

  const boxCmd = commands.find(c => c.id === 'box')!;
  const rotCmd = commands.find(c => c.id === 'rotate')!;
  let doc = emptyDoc();
  const c0 = { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  doc = boxCmd.build!(c0, { ...boxCmd.defaults!(c0), w: 40, d: 30, h: 20 });
  let ev = evaluateDoc(doc);
  assert.ok(ev.ok);
  const c1 = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } };
  doc = boxCmd.build!(c1, { ...boxCmd.defaults!(c1), w: 40, d: 30, h: 20, x: 60 });
  ev = evaluateDoc(doc);
  assert.ok(ev.ok);
  const c2 = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [1], vertices: [] } };
  doc = rotCmd.build!(c2, { ...rotCmd.defaults!(c2), axis: 'y', angle: 25 });
  ev = evaluateDoc(doc);
  assert.ok(ev.ok);

  const topFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.name.endsWith('top'));
  const tiltedFaceIdx = ev.bodies[1]!.mesh.faces.findIndex(f => f.name.endsWith('top'));
  const ctx = { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] } };
  assert.deepEqual(replaceFaceCommand.available(ctx), { ok: true });

  const active: Active = { cmd: replaceFaceCommand, values: {}, preview: 'input', ctx };
  const mappedFace = sourceExtrudeEndFace(active, ev.bodies, { face: { body: 1, face: tiltedFaceIdx }, edge: null });
  assert.deepEqual(mappedFace, { body: 1, face: tiltedFaceIdx });
  const picked = replaceFaceCommand.onPick!(ctx, {}, { face: mappedFace, edge: null });
  assert.ok(picked && !('error' in picked), 'tilted face on another solid must be accepted');
  const built = replaceFaceCommand.build!(ctx, picked);
  const result = evaluateDoc(built);
  assert.equal(result.ok, true, 'replace-face with tilted face on Box 2 must evaluate cleanly');

  // Verify session controller forces facePick during reference plane edits so edges/vertices cannot hijack clicks.
  const sessionSrc = readSessionControllerSource();
  assert.match(sessionSrc, /facePick:[\s\S]*isReferencePlaneEdit\(/);

  // Verify Reference plane label & guidance are localized in KO.
  assert.equal(HUD_STEP_LABEL_I18N['Reference plane'], 'hud.step.referencePlane');
  assert.equal(HUD_STEP_TEXT_I18N['Pick a tilted face on another solid.'], 'hud.stepText.pickTiltedFaceOtherSolid');
  assert.equal(t('ko', 'hud.step.referencePlane'), '참조 평면');
  assert.equal(t('ko', 'hud.stepText.pickTiltedFaceOtherSolid'), '다른 솔리드의 기울어진 면을 선택하세요.');
  assert.equal(t('ko', 'refPick.replaceFaceHint'), '다른 솔리드의 기울어진 평면 면 또는 독립된 열린 곡면 시트를 선택하세요.');

  // #1600: Replace face must also accept an independent open surface sheet body hit in sourceExtrudeEndFace.
  const fakeSheetBody = {
    ...ev.bodies[1]!,
    key: 'sheet1',
    ref: { node: 4, side: 'solid' as const },
    topology: { kind: 'sheet' as const, openEdges: 4, shells: 1 },
  };
  const sheetCtx = { ...ctx, bodies: [ev.bodies[0]!, fakeSheetBody] };
  const sheetActive: Active = { cmd: replaceFaceCommand, values: {}, preview: 'input', ctx: sheetCtx };
  const sheetHit = sourceExtrudeEndFace(sheetActive, sheetCtx.bodies, { face: { body: 1, face: 0 }, edge: null });
  assert.deepEqual(sheetHit, { body: 1, face: 0 });
});
