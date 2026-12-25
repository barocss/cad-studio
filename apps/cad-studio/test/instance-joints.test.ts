import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { solveDoc } from '@barocss/cad-model/assembly';
import { jointsOfInstance, setInstanceJoints, type InstanceJoint } from '@barocss/cad-model/assembly';
import type { Mate } from '@barocss/cad-model/assembly';
import { InstancePanel } from '../src/ui/InstancePanel';
import { resolveEffectiveRobotDoc } from '../src/robot/useRobotExports';
import { InstanceJointsControls, jointsEdit, limitsText } from '../src/ui/InstanceJoints';

// Roadmap 10 4 (RS7.4): the Instance panel's JOINTS (this occurrence) section for a sub-assembly occurrence: a row per
// joint with its value in degrees (mm for a slide) and limits, Apply on Enter or blur, Reset back to the saved pose.
const plate = (w: number, d: number, h: number, c: [number, number]) => { const p = rectanglePart(w, d, h); return withNode(p, { kind: 'hole', parent: { node: p.nodes.length - 1, side: 'solid' }, center: c, radius: 5 } as never); };
const mate = (id: string, kind: Mate['kind'], a: [string, string], b: [string, string]): Mate => ({ id, kind, a: { part: a[0], face: a[1] }, b: { part: b[0], face: b[1] } });
const lid: PartInstance = { id: 'lid', name: 'Lid', doc: plate(60, 20, 5, [10, 10]), position: [0, 0, 30], rotation: [0, 0, 0] };
const sub = solveDoc({ ...plate(100, 40, 10, [20, 20]), robot: { version: 1, joints: { 'base~lid': { lower: 0, upper: 120 } } }, instances: [lid], mates: [mate('c', 'concentric', ['base', 'n2.side0'], ['lid', 'n2.side0']), mate('f', 'coincident', ['base', 'n1.top'], ['lid', 'n1.bottom'])] }).doc;
const door: PartInstance = { id: 'door', name: 'Door', doc: sub, position: [0, 0, 0], rotation: [90, 0, 0], grounded: true };
const html = (inst: PartInstance) => renderToStaticMarkup(createElement(InstanceJointsControls, { inst, onSet() {}, onReset() {} }));

test('jointsEdit sends only a box that holds a number that is not the value already (empty and unfinished boxes are left)', () => {
  const joints: InstanceJoint[] = [{ key: 'a~b', type: 'revolute', parent: 'a', child: 'b', value: 10 }, { key: 'b~c', type: 'prismatic', parent: 'b', child: 'c', value: 5, lower: 0, upper: 20 }];
  assert.deepEqual(jointsEdit(joints, {}), {});
  assert.deepEqual(jointsEdit(joints, { 'a~b': '10', 'b~c': '' }), {}, 'unchanged and empty');
  assert.deepEqual(jointsEdit(joints, { 'a~b': '45', 'b~c': '-' }), { 'a~b': 45 }, 'an unfinished box is not a number');
  assert.deepEqual(jointsEdit([joints[1]], { 'b~c': '7.5' }), { 'b~c': 7.5 });
  assert.equal(limitsText(joints[0]), ''); assert.equal(limitsText(joints[1]), '0 to 20 mm');
});

test('a hinge occurrence shows its joint with its limits and value; a plain part and a sub-assembly without joints show nothing', () => {
  const open = setInstanceJoints({ ...emptyDoc(), instances: [door] }, { part: 'door', joints: { 'base~lid': 30 } }).doc.instances![0];
  const shown = html(open);
  assert.match(shown, /JOINTS \(THIS OCCURRENCE\)/); assert.match(shown, /aria-label="Joint base~lid"/); assert.match(shown, /value="30"/); assert.match(shown, /0 to 120 °/);
  assert.match(shown, /Reset/);
  assert.match(html(door), /value="0"/);
  assert.doesNotMatch(html(door), /role="alert"/);
  assert.equal(html({ ...door, doc: plate(10, 10, 10, [5, 5]) }), '');
  assert.equal(jointsOfInstance({ ...door, doc: { ...sub, mates: [] } }).joints.length, 0);
  assert.equal(html({ ...door, doc: { ...sub, mates: [] } }), '');
});

test('a stored value the sub-assembly no longer reads is shown in words and still resettable; Reset clears it', () => {
  const stale: PartInstance = { ...door, joints: { gone: 1 } };
  const shown = html(stale);
  assert.match(shown, /role="alert"/); assert.match(shown, /has no joint &quot;gone&quot;/);
  const cleared = setInstanceJoints({ ...emptyDoc(), instances: [stale] }, { part: 'door', joints: {}, replace: true }).doc.instances![0];
  assert.equal('joints' in cleared, false);
});

test('one undo step: setInstanceJoints returns one new document, the previous one untouched; the saved file keeps the values', () => {
  const before: StudioDoc = { ...emptyDoc(), instances: [door] }, after = setInstanceJoints(before, { part: 'door', joints: { 'base~lid': 60 } }).doc;
  assert.equal(before.instances![0].joints, undefined);
  assert.ok(Math.abs(after.instances![0].joints!['base~lid'] - Math.PI / 3) < 1e-12);
  assert.deepEqual((JSON.parse(JSON.stringify(after)) as StudioDoc).instances![0].joints, after.instances![0].joints);
});

test('M1: a driven pattern occurrence offers no joint controls (its seed has them)', () => {
  const props = { bodies: undefined, onChange() {}, onDuplicate() {}, onRemove() {} };
  const joints = createElement(InstanceJointsControls, { inst: door, onSet() {}, onReset() {} });
  assert.match(renderToStaticMarkup(createElement(InstancePanel, { ...props, inst: door, joints })), /Instance joints/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(InstancePanel, { ...props, inst: { ...door, pattern: { id: 'pat1', k: 1 } }, joints })), /Instance joints/);
});

test('#1342: explicitly Rigid occurrence locks joint inputs while Flexible unlocks them', () => {
  const rigidHtml = html({ ...door, rigidity: 'rigid', flexible: false, joints: { 'base~lid': Math.PI / 4 } });
  assert.match(rigidHtml, /Rigid mode freezes internal joints/);
  assert.match(rigidHtml, /disabled=""/);
  const flexHtml = html({ ...door, rigidity: 'flexible', flexible: true, joints: { 'base~lid': Math.PI / 4 } });
  assert.doesNotMatch(flexHtml, /Rigid mode freezes internal joints/);
  assert.match(flexHtml, /value="45"/);
});

test('resolveEffectiveRobotDoc auto-binds grounded inserted part when base part has no solids (#1333)', () => {
  const baseDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { ...door, id: 'p1', grounded: true },
      { ...door, id: 'p2', grounded: false },
    ],
  };
  const resolved = resolveEffectiveRobotDoc(baseDoc, []);
  assert.equal(resolved.robot?.base, 'p1');
  // Explicit base link is preserved untouched.
  const explicit = resolveEffectiveRobotDoc({ ...baseDoc, robot: { version: 1, base: 'p2' } }, []);
  assert.equal(explicit.robot?.base, 'p2');
});

test('#1489 revolute joint slider keeps (f) grounded base link stationary (0.000 delta) while rotating free child link by exact 122.4 deg and commits undoable pose', async () => {
  const { jointTreeOf, forwardKinematics } = await import('@barocss/cad-model/robot');
  const { instancePoses, applyJointPoseToDoc, motionOf } = await import('../src/viewport/instancePose');

  const doc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'tslot', name: 'T-slot profile 20 20×20', position: [0, 0, 0], rotation: [0, 0, 0], grounded: true, doc: emptyDoc() },
      { id: 'endcap', name: 'End cap 20×20', position: [0, 0, 100], rotation: [0, 0, 0], grounded: false, doc: emptyDoc() },
    ],
    mates: [
      { id: 'm1', kind: 'concentric', a: { part: 'tslot', face: 'c1' }, b: { part: 'endcap', face: 'c2' } },
      { id: 'm2', kind: 'coincident', a: { part: 'tslot', face: 'p1' }, b: { part: 'endcap', face: 'p2' } },
    ],
  };
  const tables = new Map<string, Record<string, unknown>>([
    ['tslot', {
      c1: { kind: 'cylinder', point: [0, 0, 100], normal: [0, 0, 1], axis: [0, 0, 1], radius: 2.1 },
      p1: { kind: 'plane', point: [0, 0, 100], normal: [0, 0, 1] },
    }],
    ['endcap', {
      c2: { kind: 'cylinder', point: [0, 0, 0], normal: [0, 0, 1], axis: [0, 0, 1], radius: 2.75 },
      p2: { kind: 'plane', point: [0, 0, 0], normal: [0, 0, -1] },
    }],
  ]);

  const effectiveDoc = resolveEffectiveRobotDoc(doc, []);
  assert.equal(effectiveDoc.robot?.base, 'tslot');

  const angleDeg = 122.4;
  const angleRad = (angleDeg * Math.PI) / 180;

  // Test BOTH standard tree (base=tslot) AND adversarial inverted base (base=endcap while tslot is grounded).
  for (const testBase of ['tslot', 'endcap'] as const) {
    const testDoc: StudioDoc = { ...doc, robot: { version: 1, base: testBase } };
    const tree = jointTreeOf(
      testDoc,
      { instances: testDoc.instances ?? [], problems: [] },
      p => tables.get(p) as never,
    );
    const rev = tree.joints.find(j => j.type !== 'fixed');
    assert.ok(rev, `Expected 1-DOF revolute joint for base=${testBase}`);
    const fk = forwardKinematics(tree, { [rev.key]: angleRad });
    const placed = [
      { id: 'tslot', bodies: [], grounded: true },
      { id: 'endcap', bodies: [], grounded: false },
    ];
    const poses = instancePoses([], placed, fk, 0, tree.base);

    // Grounded Part A (T-slot) MUST remain strictly stationary (0.000 delta).
    assert.equal(poses.has('tslot'), false, `Grounded T-slot must have 0.000 transform delta (base=${testBase})`);

    // Free Part B (End cap) MUST rotate by exact 122.4°.
    const endcapMat = poses.get('endcap');
    assert.ok(endcapMat, `Free End cap must receive rotation transform (base=${testBase})`);
    const m = motionOf(endcapMat);
    const trace = m.R[0] + m.R[4] + m.R[8];
    const actualAngleDeg = (Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * 180) / Math.PI;
    assert.ok(
      Math.abs(actualAngleDeg - angleDeg) < 1e-6,
      `Expected End cap rotation ${angleDeg}°, got ${actualAngleDeg}° (base=${testBase})`,
    );

    // Applying the joint pose produces a new immutable doc (dedicated Undo step) keeping T-slot at [0,0,0] / [0,0,0].
    const committed = applyJointPoseToDoc(testDoc, tree, { [rev.key]: angleRad }, false);
    assert.ok(committed, `applyJointPoseToDoc must return an updated doc (base=${testBase})`);
    assert.notEqual(committed, testDoc);
    const nextTslot = committed.instances!.find(i => i.id === 'tslot')!;
    const nextEndcap = committed.instances!.find(i => i.id === 'endcap')!;
    assert.deepEqual(nextTslot.position, [0, 0, 0]);
    assert.deepEqual(nextTslot.rotation, [0, 0, 0]);
    assert.ok(
      Math.abs(Math.abs(nextEndcap.rotation[2]) - angleDeg) < 1e-4,
      `Expected committed End cap Z rotation ±${angleDeg}°, got ${nextEndcap.rotation[2]}° (base=${testBase})`,
    );
  }
});

test('#1545 sequential absolute joint pose commits (+45° → -30° → 0°) avoid relative delta accumulation and keep displayed angle synced', async () => {
  const { jointTreeOf } = await import('@barocss/cad-model/robot');
  const { applyJointPoseToDoc, readCommittedJointPose, mergeAbsoluteJointPose } = await import('../src/viewport/instancePose');

  const baseDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'p1', name: 'Angle bracket 20', position: [0, 0, 0], rotation: [0, 0, 0], grounded: true, doc: emptyDoc() },
      { id: 'p2', name: 'Angle bracket 20', position: [0, 0, 100], rotation: [0, 0, 0], grounded: false, doc: emptyDoc() },
    ],
    mates: [
      { id: 'm1', kind: 'concentric', a: { part: 'p1', face: 'c1' }, b: { part: 'p2', face: 'c2' } },
      { id: 'm2', kind: 'coincident', a: { part: 'p1', face: 'f1' }, b: { part: 'p2', face: 'f2' } },
    ],
    robot: { version: 1, base: 'p1' },
  };
  const tables = new Map<string, Record<string, unknown>>([
    ['p1', {
      c1: { kind: 'cylinder', point: [0, 0, 100], normal: [0, 0, 1], axis: [0, 0, 1], radius: 2.75 },
      f1: { kind: 'plane', point: [0, 0, 100], normal: [0, 0, 1] },
    }],
    ['p2', {
      c2: { kind: 'cylinder', point: [0, 0, 0], normal: [0, 0, 1], axis: [0, 0, 1], radius: 2.75 },
      f2: { kind: 'plane', point: [0, 0, 0], normal: [0, 0, -1] },
    }],
  ]);

  const tree0 = jointTreeOf(baseDoc, { instances: baseDoc.instances!, problems: [] }, p => tables.get(p) as never);
  const rev = tree0.joints.find(j => j.type !== 'fixed')!;
  const rad = (deg: number) => (deg * Math.PI) / 180;

  // Step 1: Commit absolute +45°
  const doc45 = applyJointPoseToDoc(baseDoc, tree0, { [rev.key]: rad(45) }, false);
  assert.ok(doc45);
  const committed45 = readCommittedJointPose(doc45);
  assert.ok(Math.abs((committed45[rev.key] ?? 0) - rad(45)) < 1e-9);
  assert.ok(Math.abs((mergeAbsoluteJointPose(committed45, {})[rev.key] ?? 0) - rad(45)) < 1e-9);
  assert.ok(Math.abs(Math.abs(doc45.instances![1].rotation[2]) - 45) < 1e-4);

  // Step 2: Commit absolute -30° (MUST land at -30° from origin, NOT +15°!)
  const tree45 = jointTreeOf(doc45, { instances: doc45.instances!, problems: [] }, p => tables.get(p) as never);
  const docNeg30 = applyJointPoseToDoc(doc45, tree45, { [rev.key]: rad(-30) }, false);
  assert.ok(docNeg30);
  const committedNeg30 = readCommittedJointPose(docNeg30);
  assert.ok(Math.abs((committedNeg30[rev.key] ?? 0) - rad(-30)) < 1e-9);
  assert.ok(Math.abs((mergeAbsoluteJointPose(committedNeg30, {})[rev.key] ?? 0) - rad(-30)) < 1e-9);
  assert.ok(
    Math.abs(Math.abs(docNeg30.instances![1].rotation[2]) - 30) < 1e-4,
    `Expected absolute ±30° rotation after +45°→-30°, got ${docNeg30.instances![1].rotation[2]}°`,
  );
  // Grounded base p1 stays strictly stationary.
  assert.deepEqual(docNeg30.instances![0].position, [0, 0, 0]);
  assert.deepEqual(docNeg30.instances![0].rotation, [0, 0, 0]);

  // Step 3: Commit absolute 0° (Home) restores origin rotation and clears committed pose.
  const treeNeg30 = jointTreeOf(docNeg30, { instances: docNeg30.instances!, problems: [] }, p => tables.get(p) as never);
  const docHome = applyJointPoseToDoc(docNeg30, treeNeg30, {}, false);
  assert.ok(docHome);
  assert.deepEqual(readCommittedJointPose(docHome), {});
  assert.ok(Math.abs(docHome.instances![1].rotation[2]) < 1e-4);
});

test('#1695/#1705 mimic/gear follower angle propagates on Apply & expandMimicJointValues, robot export warnings localize in KO, and workspace bar wraps', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { solveAssembly } = await import('@barocss/cad-model/assembly');
  const { jointTreeOf } = await import('@barocss/cad-model/robot');
  const { applyJointPoseToDoc, expandMimicJointValues, readCommittedJointPose } = await import('../src/viewport/instancePose');
  const { localizeRobotExportMessage } = await import('../src/robot/useRobotExports');

  const gripperDoc = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../src/samples/robots/gripper.bcad'), 'utf8'),
  ) as StudioDoc;
  const baseEv = evaluateDoc(gripperDoc);
  assert.equal(baseEv.ok, true);
  const instEvs = new Map(gripperDoc.instances!.map(i => [i.id, evaluateDoc(i.doc)]));
  const faceTable = (p: string) => (p === 'base' ? (baseEv.ok ? baseEv.faceTable : undefined) : (instEvs.get(p)?.ok ? instEvs.get(p)!.faceTable : undefined));
  const bodiesOf = (p: string) => (p === 'base' ? (baseEv.ok ? baseEv.bodies : []) : (instEvs.get(p)?.ok ? instEvs.get(p)!.bodies : []));
  const solved = solveAssembly(gripperDoc.instances!, gripperDoc.mates ?? [], faceTable as never);
  const tree = jointTreeOf(gripperDoc, solved, faceTable as never, p => bodiesOf(p).flatMap(b => (b.gear ? [b.gear] : [])));

  const rad25 = (25 * Math.PI) / 180;
  const committedDoc = applyJointPoseToDoc(gripperDoc, tree, { 'base~left': rad25 }, true);
  assert.ok(committedDoc);
  const committedPose = readCommittedJointPose(committedDoc);
  const displayed = expandMimicJointValues(tree, committedPose);
  assert.ok(Math.abs((displayed['base~left'] ?? 0) - rad25) < 1e-6, 'Driver joint must display +25°');
  assert.ok(Math.abs((displayed['base~right'] ?? 0) + rad25) < 1e-6, 'Follower mimic joint must display -25°, never stuck at 0°');
  const leftInst = committedDoc.instances!.find(i => i.id === 'left')!;
  const rightInst = committedDoc.instances!.find(i => i.id === 'right')!;
  assert.ok(Math.abs(leftInst.rotation[2] - 25) < 1e-3, `Expected left finger at +25°, got ${leftInst.rotation[2]}`);
  assert.ok(Math.abs(rightInst.rotation[2] + 25) < 1e-3, `Expected right finger at -25°, got ${rightInst.rotation[2]}`);

  // Robotics export notes localize cleanly in Korean (no raw "export needs both" or "aluminium assumed").
  const koEffort = localizeRobotExportMessage('p1~p2: no effort or velocity rating yet (export needs both).', 'ko');
  assert.doesNotMatch(koEffort, /export needs both/i);
  assert.match(koEffort, /기본 정격값/);
  const koAlum = localizeRobotExportMessage('T-slot profile 20 20×20: a body without a material, aluminium assumed for its mass.', 'ko');
  assert.doesNotMatch(koAlum, /aluminium assumed/i);
  assert.match(koAlum, /알루미늄/);

  // Workspace summary bar uses flex-wrap so JSON 내보내기 does not clip, and MeasurementInspector hides raw (bN) IDs.
  const wsPanelSrc = readFileSync(resolve(import.meta.dirname, '../src/robot/RobotWorkspacePanel.tsx'), 'utf8');
  assert.match(wsPanelSrc, /flex-wrap[^>]*aria-label="Workspace summary"/);
  const measureSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/MeasurementInspector.tsx'), 'utf8');
  assert.doesNotMatch(measureSrc, /\$\{name\} \(\$\{key\}\)/);
  assert.match(measureSrc, /\$\{name\} #\$\{rank\}/);
});
