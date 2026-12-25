import test from 'node:test';
import assert from 'node:assert/strict';
import { cageDoneReadiness, detectCageSelfIntersections, type CageBuildReceipt } from '../src/subd/cageCommitReadiness';
import { commands } from '@barocss/cad-model/app';

const checking = 'Checking this cage before applying. Wait for evaluation to finish.';
const session = Object.freeze({ node: 0, undo: 0 });
const doc = Object.freeze({ revision: 1 });
const receipt = (status: 'pending' | 'success' | 'error', reason?: string): CageBuildReceipt<typeof session, typeof doc> =>
  Object.freeze({ session, doc, status, ...(reason === undefined ? {} : { reason }) });

test('only a matching successful session/document receipt permits Done, including a zero-step session', () => {
  assert.equal(cageDoneReadiness(session, doc, false, receipt('success')).ok, true);
  for (const evidence of [null, receipt('pending')]) {
    assert.deepEqual(cageDoneReadiness(session, doc, false, evidence), { ok: false, reason: checking });
  }
});

test('equal fields, revision and undo length do not authorize a different immutable session or document', () => {
  const success = receipt('success');
  assert.deepEqual(cageDoneReadiness({ ...session }, doc, false, success), { ok: false, reason: checking });
  assert.deepEqual(cageDoneReadiness(session, { ...doc }, false, success), { ok: false, reason: checking });
  assert.deepEqual(cageDoneReadiness(session, { revision: 2 }, false, success), { ok: false, reason: checking });
  // A rejected reply from an older pair must not misreport an error for the current pair either.
  assert.deepEqual(cageDoneReadiness({ ...session }, doc, false, receipt('error', 'Old error')), { ok: false, reason: checking });
});

test('current evaluation refusal is retained, with a usable fallback for rejected requests without a reason', () => {
  const reason = 'The surface has no normal at a point.';
  assert.deepEqual(cageDoneReadiness(session, doc, false, receipt('error', reason)), { ok: false, reason });
  for (const failure of [receipt('error'), receipt('error', '')]) {
    const result = cageDoneReadiness(session, doc, false, failure);
    assert.equal(result.ok, false);
    assert.match(result.reason, /could not be evaluated/);
  }
});

test('dragging and a cancelled session cannot use even a successful receipt', () => {
  const success = receipt('success');
  assert.deepEqual(cageDoneReadiness(session, doc, true, success), { ok: false, reason: 'Finish moving the gizmo before applying.' });
  assert.deepEqual(cageDoneReadiness(null, doc, false, success), { ok: false, reason: 'Start editing a cage before applying.' });
  assert.equal(cageDoneReadiness(null, doc, true, success).ok, false);
  assert.equal(cageDoneReadiness(session, doc, false, success).ok, true);
  assert.deepEqual(success, { session, doc, status: 'success' });
  assert.deepEqual(session, { node: 0, undo: 0 });
  assert.deepEqual(doc, { revision: 1 });
});

test('cageDoneReadiness localizes pending evaluation notice in Korean (#1399)', () => {
  const res = cageDoneReadiness(session, doc, false, receipt('pending'), 'ko');
  assert.equal(res.ok, false);
  assert.match(res.reason, /케이지를 검사 중입니다/);
});

test('detectCageSelfIntersections flags Z=-30mm face penetration while accepting clean SubD box (#1399)', () => {
  const subdBoxCmd = commands.find(c => c.id === 'subd-box');
  assert.ok(subdBoxCmd, 'subd-box command should exist');
  const ctx = {
    doc: { version: 1 as const, parameters: {}, nodes: [] },
    bodies: [],
    selection: { faces: [], edges: [], bodies: [] },
  };
  const built = subdBoxCmd.build!(ctx, { ...subdBoxCmd.defaults!(ctx), w: 30, d: 20, h: 16 });
  const node = built.nodes[0];
  assert.equal(node.kind, 'subd');
  if (node.kind !== 'subd') return;

  assert.equal(detectCageSelfIntersections(node.cage), 0, 'clean SubD box cage must have 0 self-intersections');

  // Drag an interior top-face vertex deep through the bottom Z=0 face to Z=-30 mm.
  const pos = [...node.cage.positions];
  let topInterior = -1;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 2] > 15 && pos[i] > 1 && pos[i] < 29 && pos[i + 1] > 1 && pos[i + 1] < 19) {
      topInterior = i;
      break;
    }
  }
  assert.ok(topInterior >= 0, 'expected an interior top vertex on SubD box');
  pos[topInterior + 2] = -30;
  const crossings = detectCageSelfIntersections({ ...node.cage, positions: pos });
  assert.ok(crossings > 0, `expected self-intersection crossings > 0 for Z=-30mm penetration, got ${crossings}`);
});

import { selectSolidToMeshTarget } from '../src/mesh/solidToMeshCommitGuard';

test('#1850: selectSolidToMeshTarget excludes hidden bodies and prefers visible or explicitly selected visible bodies', () => {
  const bodies = [
    { key: 'frame-1', family: 'solid', mesh: { indices: [0, 1, 2] } },
    { key: 'subd-2', family: 'subd', mesh: { indices: [0, 1, 2, 3, 4, 5] } },
    { key: 'mesh-3', family: 'faceted', mesh: { indices: [0, 1, 2] } },
  ];
  const docBodies = {
    'frame-1': { hidden: true },
    'subd-2': { hidden: false },
  };

  // No selection: must skip hidden frame-1 and pick visible subd-2
  const autoPicked = selectSolidToMeshTarget(docBodies, bodies, []);
  assert.equal(autoPicked?.key, 'subd-2');

  // Selection contains hidden + visible: must prefer visible
  const multiSelected = selectSolidToMeshTarget(docBodies, bodies, [0, 1]);
  assert.equal(multiSelected?.key, 'subd-2');

  // Only hidden body explicitly selected: honors explicit selection
  const explicitHidden = selectSolidToMeshTarget(docBodies, bodies, [0]);
  assert.equal(explicitHidden?.key, 'frame-1');

  // All convertible bodies hidden: falls back to first convertible instead of returning undefined
  const allHidden = selectSolidToMeshTarget({ 'frame-1': { hidden: true }, 'subd-2': { hidden: true } }, bodies, []);
  assert.equal(allHidden?.key, 'frame-1');
});
