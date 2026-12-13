import assert from 'node:assert/strict';
import test from 'node:test';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import {
  buildSweepFromSelectedEdges,
  resolveEdgeSourceSketch,
} from '../src/app/selectionFirstEdgeActions';
import { readOpenPathSweepMeta } from '../src/sketch/openPathSweepBridge';
import { contextualActionChips } from '../src/app/modelRail';
import { resolveSelectionPillEntity } from '../src/ui/ContextualActionChips';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';

test('#174: Bracket-01 straight edge → 1-click Pipe Ø6 builds standalone sweep-curve solid with 0 clutter path sketches', () => {
  const doc = starterDoc();
  const baseEval = evaluatePart(doc, 0);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;

  const straightEdgeIdx = baseEval.bodies[0].mesh.edges.findIndex(e => e.straight);
  assert.ok(straightEdgeIdx >= 0);

  const built = buildSweepFromSelectedEdges(
    doc,
    baseEval.bodies,
    [{ body: 0, edge: straightEdgeIdx }],
    { profileKind: 'circle', diameterMm: 6, wallMm: 0 },
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.is3DPath, false);
  assert.equal(built.skeletonNodeIndex, null);

  const meta = readOpenPathSweepMeta(built.nextDoc.nodes[built.sweepNodeIndex]);
  assert.ok(meta, 'Sweep must preserve OpenPathSweepMeta for Inspector & Path Edit');
  assert.equal(meta.pathSketch, null, 'Must not emit clutter path sketch node');
  assert.ok(meta.embeddedPath, 'Must store embeddedPath for 1-click Path Edit & Lift to 3D');

  const nextEval = evaluatePart(built.nextDoc, 0);
  assert.equal(nextEval.ok, true);
  if (nextEval.ok) {
    assert.equal(nextEval.bodies.length, 2, 'Should add exactly 1 standalone Pipe solid');
    assert.ok((nextEval.bodies[1].volume ?? 0) > 100, 'Pipe Ø6 along 64mm edge must have real solid volume');
  }
});

test('#174: Bracket-01 circular hole rim edge → 1-click Pipe builds closed torus ring with safe clamped diameter', () => {
  const doc = starterDoc();
  const baseEval = evaluatePart(doc, 0);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;

  const circEdgeIdx = baseEval.bodies[0].mesh.edges.findIndex(e => Boolean(e.nativeCircle));
  assert.ok(circEdgeIdx >= 0, 'starterDoc must have a circular hole edge');

  const built = buildSweepFromSelectedEdges(
    doc,
    baseEval.bodies,
    [{ body: 0, edge: circEdgeIdx }],
    { profileKind: 'circle', diameterMm: 8, wallMm: 0 },
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const nextEval = evaluatePart(built.nextDoc, 0);
  assert.equal(nextEval.ok, true);
  if (nextEval.ok) {
    assert.equal(nextEval.bodies.length, 2);
  }
});

test('#174: Non-planar 3D multi-edge chain builds linked 3D Skeleton path + 3D Sweep solid', () => {
  const doc = starterDoc();
  const baseEval = evaluatePart(doc, 0);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;

  const edges = baseEval.bodies[0].mesh.edges;
  const samePt = (a: readonly number[], b: readonly number[]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-3;
  // Find 3 connected straight edges spanning X, Y, and Z on Bracket-01
  const eX = edges.find(e => e.straight && e.axis === 'x');
  assert.ok(eX);
  const eY = edges.find(e => e.straight && e.axis === 'y' && (samePt(e.a, eX.b) || samePt(e.b, eX.b)));
  assert.ok(eY);
  const yEnd = samePt(eY.a, eX.b) ? eY.b : eY.a;
  const eZ = edges.find(e => e.straight && e.axis === 'z' && (samePt(e.a, yEnd) || samePt(e.b, yEnd)));
  assert.ok(eZ);

  const built = buildSweepFromSelectedEdges(
    doc,
    baseEval.bodies,
    [
      { body: 0, edge: eX.index },
      { body: 0, edge: eY.index },
      { body: 0, edge: eZ.index },
    ],
    { profileKind: 'circle', diameterMm: 6, wallMm: 0 },
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.is3DPath, true);
  assert.ok(built.skeletonNodeIndex !== null);

  const nextEval = evaluatePart(built.nextDoc, 0);
  assert.equal(nextEval.ok, true);
  if (nextEval.ok) {
    assert.equal(nextEval.bodies.length, 2);
  }
});

test('#174: resolveEdgeSourceSketch maps Bracket-01 outer edge back to parent 2D SketchNode', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const edgeIdx = ev.bodies[0].mesh.edges.findIndex(e => e.straight);
  const resolved = resolveEdgeSourceSketch(doc, ev.bodies, { body: 0, edge: edgeIdx });
  assert.ok(resolved, 'Must resolve parent 2D SketchNode from Bracket-01 edge');
  assert.equal(resolved.sketchIndex, 0);
  assert.equal(doc.nodes[resolved.sketchIndex].kind, 'sketch');
});

test('#174: Unified 5-state Selection Action Pill entity classification, chips & EN/KO parity', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const bodies = ev.bodies;

  const mkCtx = (sel: Ctx['selection']): Ctx => ({ doc, bodies, selection: sel });
  assert.equal(resolveSelectionPillEntity(mkCtx({ faces: [], edges: [], bodies: [], vertices: [{ body: 0, at: [0, 0, 0] }] })), 'vertex');
  assert.equal(resolveSelectionPillEntity(mkCtx({ faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] })), 'edge');
  assert.equal(resolveSelectionPillEntity(mkCtx({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] })), 'face');
  assert.equal(resolveSelectionPillEntity(mkCtx({ faces: [], edges: [], bodies: [0] })), 'body');
  assert.equal(resolveSelectionPillEntity(mkCtx({ faces: [], edges: [], bodies: [], sketches: [0] })), 'curve');
  assert.equal(resolveSelectionPillEntity(mkCtx({ faces: [], edges: [], bodies: [] }), [2]), 'curve');

  const bodyChips = contextualActionChips(mkCtx({ faces: [], edges: [], bodies: [0] }), true).map(c => c.label);
  assert.ok(bodyChips.includes('Move'));
  assert.ok(bodyChips.includes('Fillet All'));
  assert.ok(bodyChips.includes('Chamfer All'));
  assert.ok(bodyChips.includes('Mirror'));
  assert.ok(bodyChips.includes('Pattern'));

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `i18n parity mismatch: ${JSON.stringify(parity)}`);
});
