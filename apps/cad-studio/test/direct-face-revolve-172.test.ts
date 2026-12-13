import assert from 'node:assert/strict';
import test from 'node:test';
import { starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import { STUDIO_REVOLVE_COMMAND } from '../src/app/directFaceRevolve';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { contextualActionChips } from '../src/app/modelRail';

function ctxFor(doc: StudioDoc, faceIndex: number | null): Ctx {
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

function meshVolume(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  let vol = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];
    const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return Math.abs(vol);
}

test('#172: Ribbon prereq badge for Revolve is Sk/F when nothing is selected', () => {
  const ctx = ctxFor(starterDoc(), null);
  const avail = STUDIO_REVOLVE_COMMAND.available(ctx);
  assert.equal(avail.ok, false);
  const prereq = classifyCommandPrereq(avail.reason);
  assert.equal(prereq.badge, 'Sk/F');
  assert.equal(prereq.kind, 'sketch-or-face');
});

test('#172: Curved face is refused cleanly and excluded from Revolve contextual chip', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  const curvedFace = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'curved');
  assert.ok(curvedFace >= 0, 'starterDoc must have a curved hole face');

  const ctx = ctxFor(doc, curvedFace);
  const avail = STUDIO_REVOLVE_COMMAND.available(ctx);
  assert.equal(avail.ok, false);
  assert.match(avail.reason, /flat face/i);

  const chips = contextualActionChips(ctx, true);
  assert.equal(chips.some(c => c.command.id === 'revolve'), false);
});

test('#172: Bracket-01 flat side face → 90° Join elbow evaluates cleanly on real B-Rep kernel', () => {
  const doc = starterDoc();
  const baseEval = evaluateDoc(doc);
  assert.equal(baseEval.ok, true);
  const baseVol = meshVolume(baseEval.bodies[0].mesh.positions, baseEval.bodies[0].mesh.indices);
  const sideFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.name.includes('side'));
  assert.ok(sideFace >= 0, 'starterDoc must have a planar side face');

  const ctx = ctxFor(doc, sideFace);
  assert.equal(STUDIO_REVOLVE_COMMAND.available(ctx).ok, true);

  const chips = contextualActionChips(ctx, true);
  assert.equal(chips.some(c => c.command.id === 'revolve'), true);

  const defaults = STUDIO_REVOLVE_COMMAND.defaults!(ctx);
  assert.equal(defaults.axis, 'edge');
  assert.equal(defaults.deg, 90);
  assert.equal(defaults.op, 'join');

  const fields = STUDIO_REVOLVE_COMMAND.fields!(ctx, defaults);
  const opField = fields.find(f => f.key === 'op' && f.kind === 'choice');
  assert.ok(opField && opField.kind === 'choice');
  assert.deepEqual(
    opField.options.map(o => o.value),
    ['join', 'new', 'cut', 'intersect'],
  );

  const handles = STUDIO_REVOLVE_COMMAND.handles!(ctx, defaults);
  assert.ok(handles.some(h => h.key === 'deg'), 'Revolve face preview must expose interactive angle handle');

  const built = STUDIO_REVOLVE_COMMAND.build!(ctx, defaults);
  const nextEval = evaluateDoc(built);
  assert.equal(nextEval.ok, true, `unexpected eval error: ${JSON.stringify(nextEval)}`);
  assert.equal(nextEval.bodies.length, 1);
  const nextVol = meshVolume(nextEval.bodies[0].mesh.positions, nextEval.bodies[0].mesh.indices);
  assert.ok(nextVol > baseVol, `90° Join elbow must increase volume (${nextVol} > ${baseVol})`);
});

test('#172: Bracket-01 holed top face → Revolve Join & New Body succeed cleanly', () => {
  const doc = starterDoc();
  const baseEval = evaluateDoc(doc);
  assert.equal(baseEval.ok, true);
  const topFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.name.includes('top'));
  assert.ok(topFace >= 0, 'starterDoc must have planar top face with hole');

  const ctx = ctxFor(doc, topFace);
  const defaults = STUDIO_REVOLVE_COMMAND.defaults!(ctx);
  assert.equal(defaults.axis, 'edge');

  const joined = STUDIO_REVOLVE_COMMAND.build!(ctx, { ...defaults, op: 'join', deg: 90 });
  const joinEval = evaluateDoc(joined);
  assert.equal(joinEval.ok, true, `holed top join failed: ${JSON.stringify(joinEval)}`);
  assert.equal(joinEval.bodies.length, 1);

  const newBody = STUDIO_REVOLVE_COMMAND.build!(ctx, { ...defaults, op: 'new', deg: 180 });
  const newEval = evaluateDoc(newBody);
  assert.equal(newEval.ok, true, `holed top new body failed: ${JSON.stringify(newEval)}`);
  assert.equal(newEval.bodies.length, 2);
});

test('#172: Circular cylinder cap uses strictly exterior default offset axis with zero pinch', () => {
  const cylDoc: StudioDoc = {
    version: 1,
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 10 },
      { kind: 'extrude', sketch: 0, height: 20 },
    ],
  };
  const baseEval = evaluateDoc(cylDoc);
  assert.equal(baseEval.ok, true, `cylDoc eval failed: ${JSON.stringify(baseEval)}`);
  const baseVol = meshVolume(baseEval.bodies[0].mesh.positions, baseEval.bodies[0].mesh.indices);
  const capFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');
  assert.ok(capFace >= 0, 'cylinder must have planar cap face');

  const ctx = ctxFor(cylDoc, capFace);
  const defaults = STUDIO_REVOLVE_COMMAND.defaults!(ctx);
  assert.equal(defaults.axis, 'y');
  assert.ok(Number(defaults.axisOffset) < -10, `expected exterior axisOffset < -10, got ${defaults.axisOffset}`);

  const built = STUDIO_REVOLVE_COMMAND.build!(ctx, defaults);
  const nextEval = evaluateDoc(built);
  assert.equal(nextEval.ok, true, `circular cap revolve failed: ${JSON.stringify(nextEval)}`);
  assert.equal(nextEval.bodies.length, 1);
  const nextVol = meshVolume(nextEval.bodies[0].mesh.positions, nextEval.bodies[0].mesh.indices);
  assert.ok(nextVol > baseVol, `circular cap revolve must increase volume (${nextVol} > ${baseVol})`);
});
