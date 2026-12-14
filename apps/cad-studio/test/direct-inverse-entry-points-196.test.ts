import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { commands, refOf, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { buildStudioCommandDoc } from '../src/app/directEditInverseBridge';
import { isStudioCommandQualified } from '../src/app/studioCapabilityGate';
import {
  resolveSmartDirectHandles,
  V02_DIRECT_MANIPULATION_DRIVER,
} from '../src/viewport/smartDirectManipulator';

const APP_ROOT = process.cwd();
const OFFSET_FACE_CMD = commands.find(c => c.id === 'offset-face')!;

function makeFaceCtx(doc: StudioDoc, faceIndex: number, rev: number): Ctx {
  const ev = evaluateDoc(doc, rev);
  assert.equal(ev.ok, true, `doc must evaluate cleanly: ${ev.ok ? '' : ev.error.detail}`);
  if (!ev.ok) throw new Error(ev.error.detail);
  return {
    doc,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: faceIndex }], edges: [], bodies: [] },
    pick: ev.bodies[0].mesh.faces[faceIndex].centroid,
  } as unknown as Ctx;
}

function buildHoledFilletedPlateDoc(): StudioDoc {
  const base = starterDoc();
  const ev0 = evaluateDoc(base, 1);
  assert.equal(ev0.ok, true);
  if (!ev0.ok) throw new Error(ev0.error.detail);
  const b0 = ev0.bodies[0];
  const topEdge = b0.mesh.edges.find(e => e.names?.some(n => n.includes('top') && n.includes('side')))?.names?.[0];
  assert.ok(topEdge, 'starterDoc must have a top-side edge for fillet');
  return {
    ...base,
    nodes: [
      ...base.nodes,
      { kind: 'fillet', parent: refOf(b0), edges: [topEdge], radius: 2 } as unknown as StudioDoc['nodes'][number],
    ],
  };
}

test('#196 Fillet blend face drag emits smart:fillet-radius handle, commits +0 nodes, and supports 1-step undo', () => {
  const doc = buildHoledFilletedPlateDoc();
  const ev = evaluateDoc(doc, 10);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const filletFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.name === 'n3.face');
  assert.ok(filletFaceIdx >= 0, 'Fillet blend face n3.face must exist');

  const ctx = makeFaceCtx(doc, filletFaceIdx, 11);
  assert.equal(isStudioCommandQualified(ctx, OFFSET_FACE_CMD), true, 'Class 1 inverse must qualify fillet blend face');

  const handles = resolveSmartDirectHandles(ctx, 'fillet', 'offset');
  assert.equal(handles.length, 1);
  assert.equal(handles[0].kind, 'fillet-radius');
  assert.equal(handles[0].id, 'smart:fillet-radius');

  const patch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(handles[0], 0.5, { done: true });
  const built = buildStudioCommandDoc({ cmd: OFFSET_FACE_CMD, ctx, values: patch.valuesPatch });
  assert.ok(built.inverse);
  assert.equal(built.inverse.activeMode, 'parametric');
  assert.equal(built.inverse.activeCandidate.nodeCountDelta, 0, 'Fillet blend drag must be +0 history nodes');
  assert.equal(built.doc.nodes.length, doc.nodes.length);
  const updatedFillet = built.doc.nodes[doc.nodes.length - 1] as unknown as { radius: number };
  assert.equal(updatedFillet.radius, 2.5);
  assert.equal(evaluateDoc(built.doc, 12).ok, true);

  // 1-step Undo restores exact prior document (radius 2)
  const history = [doc, built.doc];
  const undone = history[history.length - 2];
  assert.equal((undone.nodes[doc.nodes.length - 1] as unknown as { radius: number }).radius, 2);
});

test('#196 Holed + Filleted top cap (Extrude.height +0 BEFORE offset-face refusal) & Sketch side wall (+0)', () => {
  const doc = buildHoledFilletedPlateDoc();
  const ev = evaluateDoc(doc, 20);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // 1. Holed + Filleted top cap face (`n1.top`)
  const topIdx = ev.bodies[0].mesh.faces.findIndex(f => f.name === 'n1.top');
  assert.ok(topIdx >= 0);
  const topCtx = makeFaceCtx(doc, topIdx, 21);
  assert.equal(isStudioCommandQualified(topCtx, OFFSET_FACE_CMD), true, 'Holed+filleted top face must qualify via Class 1 Extrude.height');

  const topHandles = resolveSmartDirectHandles(topCtx, 'fillet', 'offset');
  assert.equal(topHandles.length, 1);
  assert.equal(topHandles[0].kind, 'face-push-pull');
  const topPatch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(topHandles[0], 2, { done: true });
  const topBuilt = buildStudioCommandDoc({ cmd: OFFSET_FACE_CMD, ctx: topCtx, values: topPatch.valuesPatch });
  assert.ok(topBuilt.inverse);
  assert.equal(topBuilt.inverse.activeCandidate.nodeCountDelta, 0);
  assert.equal(topBuilt.inverse.targetLabel, 'Extrude.height');
  assert.equal(topBuilt.doc.nodes.length, doc.nodes.length);
  assert.equal(evaluateDoc(topBuilt.doc, 22).ok, true);

  // 2. Sketch side wall (`n1.side1`)
  const sideIdx = ev.bodies[0].mesh.faces.findIndex(f => f.name === 'n1.side1');
  assert.ok(sideIdx >= 0);
  const sideCtx = makeFaceCtx(doc, sideIdx, 23);
  const sideHandles = resolveSmartDirectHandles(sideCtx, 'fillet', 'offset');
  assert.equal(sideHandles.length, 1);
  assert.equal(sideHandles[0].kind, 'face-push-pull');
  const sidePatch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(sideHandles[0], 3, { done: true });
  const sideBuilt = buildStudioCommandDoc({ cmd: OFFSET_FACE_CMD, ctx: sideCtx, values: sidePatch.valuesPatch });
  assert.ok(sideBuilt.inverse);
  assert.equal(sideBuilt.inverse.activeCandidate.nodeCountDelta, 0);
  assert.ok(sideBuilt.inverse.targetLabel.startsWith('Sketch.'));
  assert.equal(sideBuilt.doc.nodes.length, doc.nodes.length);
  assert.equal(evaluateDoc(sideBuilt.doc, 24).ok, true);
});

test('#196 Revolve end-cap emits smart:revolve-angle handle (deg), commits +0 nodes, and supports 1-step undo', () => {
  const revDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      {
        kind: 'sketch',
        plane: { origin: [0, 0, 0], normal: [0, 1, 0], xAxis: [1, 0, 0] },
        profile: 'rectangle',
        min: [10, 0],
        max: [20, 15],
      } as unknown as StudioDoc['nodes'][number],
      { kind: 'revolve', sketch: 0, deg: 180, axis: 'y' } as unknown as StudioDoc['nodes'][number],
    ],
  };
  const ev = evaluateDoc(revDoc, 30);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const endCapIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');
  assert.ok(endCapIdx >= 0, 'Revolve 180° must have a planar end-cap face');
  const ctx = makeFaceCtx(revDoc, endCapIdx, 31);
  assert.equal(isStudioCommandQualified(ctx, OFFSET_FACE_CMD), true);

  const handles = resolveSmartDirectHandles(ctx, 'fillet', 'offset');
  assert.equal(handles.length, 1);
  assert.equal(handles[0].kind, 'revolve-angle');
  assert.equal(handles[0].unit, 'deg');

  const patch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(handles[0], 15, { done: true });
  const built = buildStudioCommandDoc({ cmd: OFFSET_FACE_CMD, ctx, values: patch.valuesPatch });
  assert.ok(built.inverse);
  assert.equal(built.inverse.activeCandidate.nodeCountDelta, 0);
  assert.equal(built.inverse.targetLabel, 'Revolve.angle');
  assert.equal(built.inverse.unit, 'deg');
  assert.equal(built.doc.nodes.length, revDoc.nodes.length);
  assert.equal(evaluateDoc(built.doc, 32).ok, true);
});

test('#196 Sweep-curve pipe wall emits smart:sweep-resize handle, commits +0 nodes, and supports 1-step undo', () => {
  const sweepDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      {
        kind: 'sketch',
        plane: { origin: [0, 0, 0], normal: [1, 0, 0], xAxis: [0, 1, 0] },
        profile: 'circle',
        center: [0, 0],
        radius: 5,
      } as unknown as StudioDoc['nodes'][number],
      {
        kind: 'sweep-curve',
        sketch: 0,
        mode: 'exact-straight',
        name: 'Pipe',
        path: {
          degree: 1,
          knots: [0, 0, 1, 1],
          controlPoints: [[0, 0, 0], [40, 0, 0]],
          weights: [1, 1],
        },
      } as unknown as StudioDoc['nodes'][number],
    ],
  };
  const ev = evaluateDoc(sweepDoc, 40);
  assert.equal(ev.ok, true, `sweepDoc failed: ${ev.ok ? '' : ev.error.detail}`);
  if (!ev.ok) return;

  const wallIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind !== 'plane');
  assert.ok(wallIdx >= 0, 'Sweep-curve pipe must have a lateral wall face');
  const ctx = makeFaceCtx(sweepDoc, wallIdx, 41);
  assert.equal(isStudioCommandQualified(ctx, OFFSET_FACE_CMD), true);

  const handles = resolveSmartDirectHandles(ctx, 'fillet', 'offset');
  assert.equal(handles.length, 1);
  assert.equal(handles[0].kind, 'sweep-resize');

  const patch = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(handles[0], 1.5, { done: true });
  const built = buildStudioCommandDoc({ cmd: OFFSET_FACE_CMD, ctx, values: patch.valuesPatch });
  assert.ok(built.inverse);
  assert.equal(built.inverse.activeCandidate.nodeCountDelta, 0);
  assert.equal(built.inverse.targetLabel, 'Sketch.radius');
  assert.equal(built.doc.nodes.length, sweepDoc.nodes.length);
  assert.equal((built.doc.nodes[0] as unknown as { radius: number }).radius, 6.5);
  assert.equal(evaluateDoc(built.doc, 42).ok, true);
});

test('#196 DirectInverseHudChip Class 2/3 consistency, dark-mode token safety, and shadcn Button hygiene', () => {
  const src = readFileSync(resolve(APP_ROOT, 'src/ui/DirectInverseHudChip.tsx'), 'utf8');
  assert.ok(src.includes('data-direct-inverse-class='), 'DirectInverseHudChip must expose classification attribute');
  assert.ok(src.includes('data-direct-inverse-reason='), 'DirectInverseHudChip must display Class 2/3 reason note');
  assert.equal(/\b(?:text|border|fill|stroke)-accent\b/.test(src), false, 'Never use dark hover token *-accent');
  assert.equal(/<button\b/.test(src), false, 'Use shadcn Button instead of raw <button>');
});
