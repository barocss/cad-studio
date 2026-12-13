import assert from 'node:assert/strict';
import test from 'node:test';
import { starterDoc } from '@barocss/cad-model/doc';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { evaluatePart } from '@barocss/cad-model/engine';
import { contextualActionChips } from '../src/app/modelRail';
import {
  build3DLineFromTwoVertices,
  build3DPipeFromTwoVertices,
  buildThreePointPlaneFromVertices,
  measureTwoVertices,
  resolveVertexPlanarFace,
} from '../src/app/selectionFirstVertexActions';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';

test('#175: Face Selection Action Pill exposes Delete Face (Heal) on hole cylinder & heals cleanly on real B-Rep kernel', () => {
  const doc = starterDoc();
  const baseEval = evaluatePart(doc, 0);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;
  const holeFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'curved');
  assert.ok(holeFace >= 0);

  const ctx: Ctx = { doc, bodies: baseEval.bodies, selection: { faces: [{ body: 0, face: holeFace }], edges: [], bodies: [] } };
  const chips = contextualActionChips(ctx, true);
  const delChip = chips.find(c => c.command.id === 'delete-face');
  assert.ok(delChip, 'Hole cylinder face must surface Delete Face (Heal) chip');

  const healedDoc = delChip.command.build!(ctx, delChip.command.defaults ? delChip.command.defaults(ctx) : {});
  const healedEval = evaluatePart(healedDoc, 0);
  assert.equal(healedEval.ok, true);
  if (healedEval.ok) {
    assert.equal(healedEval.bodies[0].mesh.faces.length, 6, 'Healing through-hole must restore 6-face rectangular solid');
    assert.ok((healedEval.bodies[0].volume ?? 0) > (baseEval.bodies[0].volume ?? 0), 'Healing hole must increase solid volume');
  }
});

test('#175: Planar face surfaces Split by Face in Face Selection Action Pill', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFace = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.name.includes('top'));
  assert.ok(topFace >= 0);

  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topFace }], edges: [], bodies: [] } };
  const chips = contextualActionChips(ctx, true);
  assert.ok(chips.some(c => c.command.id === 'split'), 'Planar face must surface Split by Face chip');
  assert.equal(chips.some(c => c.command.id === 'delete-face'), false, 'Non-healable top face must not offer Delete Face');
  assert.ok(commands.find(c => c.id === 'delete-face')?.available(ctx).ok === false);
});

test('#175: 1-Vertex planar face resolver + 2-Vertex Distance, 3D Line & standalone 3D Pipe Ø8 solid', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const resolvedFace = resolveVertexPlanarFace(ev.bodies, { body: 0, at: [0, 0, 8] });
  assert.ok(resolvedFace, 'Corner vertex (0,0,8) must resolve a planar face for Hole');
  assert.equal(ev.bodies[0].mesh.faces[resolvedFace.face].kind, 'plane');

  const dist = measureTwoVertices([0, 0, 8], [64, 32, 8]);
  assert.equal(dist.dx, 64);
  assert.equal(dist.dy, 32);
  assert.equal(dist.dz, 0);
  assert.ok(Math.abs(dist.distanceMm - Math.hypot(64, 32)) < 0.01);

  const lineRes = build3DLineFromTwoVertices(doc, [0, 0, 8], [64, 32, 24]);
  assert.equal(lineRes.ok, true);
  if (lineRes.ok) {
    assert.equal(lineRes.nextDoc.nodes[lineRes.skeletonNodeIndex].kind, 'skeleton');
  }

  const pipeRes = build3DPipeFromTwoVertices(doc, [0, 0, 8], [64, 32, 24], {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
  });
  assert.equal(pipeRes.ok, true);
  if (!pipeRes.ok) return;
  const pipeEval = evaluatePart(pipeRes.nextDoc, 0);
  assert.equal(pipeEval.ok, true);
  if (pipeEval.ok) {
    assert.equal(pipeEval.bodies.length, 2, '2-vertex 3D Pipe Ø8 must add standalone solid body');
    assert.ok((pipeEval.bodies[1].volume ?? 0) > 1000, '3D Pipe Ø8 solid must have positive volume');
  }
});

test('#175: 3-Vertex three-point-plane creation & collinear refusal + EN/KO i18n parity', () => {
  const doc = starterDoc();
  const bad = buildThreePointPlaneFromVertices(doc, [0, 0, 0], [10, 0, 0], [20, 0, 0]);
  assert.equal(bad.ok, false);

  const okPlane = buildThreePointPlaneFromVertices(doc, [0, 0, 8], [64, 0, 8], [0, 32, 24]);
  assert.equal(okPlane.ok, true);
  if (!okPlane.ok) return;
  assert.equal(okPlane.nextDoc.nodes[okPlane.planeNodeIndex].kind, 'three-point-plane');
  const ev = evaluatePart(okPlane.nextDoc, 0);
  assert.equal(ev.ok, true);

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `i18n parity mismatch: ${JSON.stringify(parity)}`);
});
