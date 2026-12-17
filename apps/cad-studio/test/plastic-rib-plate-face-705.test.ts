import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { rectanglePart, starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { studioCommandAvailability } from '../src/app/starterCatalogs';

function ctxWithFace(doc: StudioDoc, faceIndex: number | null): Ctx {
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true, `base doc failed evaluation: ${JSON.stringify(ev)}`);
  return {
    doc,
    bodies: ev.bodies,
    selection: {
      faces: faceIndex === null ? [] : [{ body: 0, face: faceIndex }],
      edges: [],
      bodies: [],
    },
  };
}

function getRibCommand() {
  const raw = commands.find(c => c.id === 'rib');
  assert.ok(raw, 'rib command must exist');
  return resolveStudioCommand(raw);
}

test('#705: Plastic Rib advances and builds cleanly on Plate template (starterDoc) top face', () => {
  const rib = getRibCommand();
  const doc = starterDoc();
  const baseEval = evaluateDoc(doc);
  assert.equal(baseEval.ok, true);

  const noSelAvail = studioCommandAvailability(rib, ctxWithFace(doc, null));
  assert.equal(noSelAvail.ok, false);

  const topFace = baseEval.bodies[0].mesh.faces.findIndex(
    f => f.kind === 'plane' && f.normal[2] > 0.999,
  );
  assert.ok(topFace >= 0, 'Plate template must have a +Z top planar face');

  const ctx = ctxWithFace(doc, topFace);
  assert.deepEqual(studioCommandAvailability(rib, ctx), { ok: true });

  const defaults = rib.defaults!(ctx);
  assert.equal(defaults.length, 20);
  assert.equal(defaults.width, 2);
  assert.equal(defaults.height, 5);

  const steps = rib.steps!(ctx);
  assert.equal(steps.length, 1);
  assert.match(steps[0].text, /Top · \+Z/);

  const handles = rib.handles!(ctx, defaults);
  assert.equal(handles.length, 3);

  const builtDoc = rib.build!(ctx, defaults);
  const builtNode = builtDoc.nodes[builtDoc.nodes.length - 1];
  assert.equal(builtNode.kind, 'rib');
  assert.equal('sigs' in builtNode, false, 'non-stock Plate rib must omit attached sigs');

  const builtEval = evaluateDoc(builtDoc);
  assert.equal(builtEval.ok, true, `Plate rib build failed evaluation: ${JSON.stringify(builtEval)}`);
  assert.equal(builtEval.bodies.length, 1);
});

test('#705: Vertical side face is still refused and pure rectangular extrusion keeps attached sigs', () => {
  const rib = getRibCommand();
  const stockDoc = rectanglePart(40, 30, 10);
  const stockEval = evaluateDoc(stockDoc);
  assert.equal(stockEval.ok, true);

  const sideFace = stockEval.bodies[0].mesh.faces.findIndex(
    f => f.kind === 'plane' && Math.abs(f.normal[2]) < 1e-3,
  );
  assert.ok(sideFace >= 0);
  const sideAvail = studioCommandAvailability(rib, ctxWithFace(stockDoc, sideFace));
  assert.equal(sideAvail.ok, false);
  assert.match(sideAvail.reason, /original top or bottom face/);

  const topFace = stockEval.bodies[0].mesh.faces.findIndex(
    f => f.kind === 'plane' && f.normal[2] > 0.999,
  );
  const topCtx = ctxWithFace(stockDoc, topFace);
  assert.deepEqual(studioCommandAvailability(rib, topCtx), { ok: true });
  const builtDoc = rib.build!(topCtx, rib.defaults!(topCtx));
  const builtNode = builtDoc.nodes[builtDoc.nodes.length - 1];
  assert.equal(builtNode.kind, 'rib');
  assert.ok('sigs' in builtNode && builtNode.sigs, 'pure rectangular stock rib must retain attached sigs');
});
