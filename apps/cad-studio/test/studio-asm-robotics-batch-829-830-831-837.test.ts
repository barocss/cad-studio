import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { classifyInterferencePair, evaluateSampleHomePose } from '../src/assembly/interferenceTriage';
import { checkDofParity, preflightDraftMotionLimits } from '../src/robotics/motionPreflight';
import { formatJointPoseLive, formatMissingLimitJoints } from '../src/ui/JointsPanel';
import { evaluateStudioSdkAssemblyFast } from '../src/assembly/sdkAssemblyBridge';
import type { Joint } from '@barocss/cad-model/robot';
import { resolveMechanismSolverDisplay } from '../src/robotics/solverStatusDisplay';
import {
  advanceInsertFlow,
  groundInsertedInstanceInDoc,
  nextRepeatInsertPosition,
  startInsertFlow,
} from '../src/assembly/insertPlacementFlow';
import { computeInstanceDofBadge } from '../src/assembly/mateUx';
import { rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';

test('#829: distinguishes real penetration from flush zero-volume contact in home poses', () => {
  const penetration = classifyInterferencePair({
    partA: 'finger_left',
    partB: 'finger_right',
    volumeMm3: 135,
    penetrationDepthMm: 3,
  });
  assert.equal(penetration.kind, 'penetration');

  const contact = classifyInterferencePair({
    partA: 'gear_a',
    partB: 'gear_b',
    volumeMm3: 0,
    penetrationDepthMm: 0,
  });
  assert.equal(contact.kind, 'contact');

  const cleanSample = evaluateSampleHomePose('gear-gripper', [
    { partA: 'base', partB: 'arm', volumeMm3: 0, penetrationDepthMm: 0 },
  ]);
  assert.equal(cleanSample.isHomePoseClean, true);
  assert.equal(cleanSample.penetrationCount, 0);
  assert.equal(cleanSample.contactCount, 1);

  const dirtySample = evaluateSampleHomePose('cartesian-gantry', [
    { partA: 'z_ram', partB: 'base', volumeMm3: 4000, penetrationDepthMm: 5 },
  ]);
  assert.equal(dirtySample.isHomePoseClean, false);
  assert.equal(dirtySample.penetrationCount, 1);
});

test('#830: checks joint/solver DOF parity and catches LIMITS_MISSING before planning', () => {
  const mismatch = checkDofParity(1, 2);
  assert.equal(mismatch.matches, false);
  assert.equal(mismatch.canonicalDof, 2);

  const aligned = checkDofParity(1, 1);
  assert.equal(aligned.matches, true);

  const missing = preflightDraftMotionLimits([
    { jointId: 'finger_left' },
    { jointId: 'finger_right', min: 0, max: 30 },
  ]);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'LIMITS_MISSING');
  assert.deepEqual(missing.missingJointIds, ['finger_left']);
  assert.match(missing.recoveryHint ?? '', /finger_left/);

  const valid = preflightDraftMotionLimits([
    { jointId: 'finger_left', min: 0, max: 30 },
    { jointId: 'finger_right', min: 0, max: 30 },
  ]);
  assert.equal(valid.ok, true);
});

test('#831: marks moving redundant robot mechanisms as redundant-ok instead of error', () => {
  const sixDof = resolveMechanismSolverDisplay({
    rawOverConstrained: true,
    movableJointCount: 6,
    motionPass: true,
    redundantMateIds: ['mate_redundant_1'],
    dof: 6,
  });
  assert.equal(sixDof.state, 'redundant-ok');
  assert.equal(sixDof.isError, false);
  assert.deepEqual(sixDof.redundantMateIds, ['mate_redundant_1']);

  const blocked = resolveMechanismSolverDisplay({
    rawOverConstrained: true,
    movableJointCount: 0,
    motionPass: false,
    redundantMateIds: ['mate_conflict'],
    dof: 0,
  });
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.isError, true);

  const locked = resolveMechanismSolverDisplay({
    rawOverConstrained: false,
    movableJointCount: 0,
    motionPass: true,
    dof: 0,
  });
  assert.equal(locked.state, 'fully-constrained');
});

test('#837: guides first-part grounding, follow-up mate prompt, and repeat insertion offset', () => {
  const first = startInsertFlow('inst_1', 0, [0, 0, 0]);
  assert.equal(first.step, 'ground-prompt');
  assert.equal(first.isFirstPart, true);
  assert.equal(advanceInsertFlow(first, 'confirm-ground').step, 'done');

  const second = startInsertFlow('inst_2', 1, [60, 0, 0]);
  assert.equal(second.step, 'mate-prompt');
  assert.equal(second.isFirstPart, false);
  assert.equal(advanceInsertFlow(second, 'skip-mate').step, 'done');

  const nextPos = nextRepeatInsertPosition([60, 0, 0], 40, 20);
  assert.deepEqual(nextPos, [120, 0, 0]);
  const repeated = advanceInsertFlow(second, 'repeat-insert', 'inst_3', nextPos);
  assert.equal(repeated.repeatCount, 2);
  assert.equal(repeated.insertedInstanceId, 'inst_3');
  assert.deepEqual(repeated.position, [120, 0, 0]);
});

test('EN/KO assemble.json parity and live UI wiring (#829, #830, #831, #837)', () => {
  const studioRoot = resolve(import.meta.dirname, '..');
  const enAsm = JSON.parse(
    readFileSync(resolve(studioRoot, 'src/i18n/locales/en/assemble.json'), 'utf8'),
  ) as Record<string, string>;
  const koAsm = JSON.parse(
    readFileSync(resolve(studioRoot, 'src/i18n/locales/ko/assemble.json'), 'utf8'),
  ) as Record<string, string>;
  assert.deepEqual(Object.keys(enAsm).sort(), Object.keys(koAsm).sort());

  const requiredKeys = [
    'assemble.panel.status.redundantOk',
    'assemble.interference.homeClean',
    'assemble.interference.triageSummary',
    'jointsPanel.dofReadout',
    'jointsPanel.preflight.limitsMissing',
    'jointsPanel.preflight.setLimits',
    'library.insertFlow.groundPrompt',
    'library.insertFlow.confirmGround',
    'library.insertFlow.matePrompt',
    'library.insertFlow.addMate',
    'library.insertFlow.repeatPlace',
    'library.insertFlow.skip',
  ];
  for (const key of requiredKeys) {
    assert.ok(enAsm[key], `Missing EN key: ${key}`);
    assert.ok(koAsm[key], `Missing KO key: ${key}`);
  }

  const asmPanel = readFileSync(resolve(studioRoot, 'src/ui/AssemblySdkInspectorSection.tsx'), 'utf8');
  const jointsPanel = readFileSync(resolve(studioRoot, 'src/ui/JointsPanel.tsx'), 'utf8');
  const libraryPanel = readFileSync(resolve(studioRoot, 'src/ui/LibraryPanel.tsx'), 'utf8');
  assert.match(asmPanel, /evaluateSampleHomePose/);
  assert.match(asmPanel, /resolveMechanismSolverDisplay/);
  assert.match(jointsPanel, /preflightDraftMotionLimits/);
  assert.match(jointsPanel, /checkDofParity/);
  assert.match(libraryPanel, /startInsertFlow/);
  assert.match(libraryPanel, /nextRepeatInsertPosition/);
  assert.match(libraryPanel, /groundInsertedInstanceInDoc/);
});

test('#1338: confirming Keep grounded sets grounded=true on the first part and updates DOF badge to (f) / 0 DOF', () => {
  const doc = {
    version: 1,
    nodes: [],
    parameters: {},
    instances: [
      { id: 'p1', name: 'T-slot profile 20 20x20', part: 'ext1', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    ],
  } as unknown as StudioDoc;

  const beforeBadge = computeInstanceDofBadge(doc.instances![0]!, { slides: 3, turns: 3 });
  assert.equal(beforeBadge.code, '(-6)');
  assert.equal(beforeBadge.dof, 6);

  const groundedDoc = groundInsertedInstanceInDoc(doc, 'p1');
  assert.notEqual(groundedDoc, doc);
  assert.equal(groundedDoc.instances?.[0]?.grounded, true);

  const afterBadge = computeInstanceDofBadge(groundedDoc.instances![0]!, { slides: 0, turns: 0 });
  assert.equal(afterBadge.kind, 'grounded');
  assert.equal(afterBadge.code, '(f)');
  assert.equal(afterBadge.dof, 0);

  // Idempotent when already grounded
  assert.equal(groundInsertedInstanceInDoc(groundedDoc, 'p1'), groundedDoc);
});

test('#1440: Keep grounded syncs solver DOF to 6 x ungrounded parts (6 DOF for 2 parts, 1 grounded, 0 mates)', () => {
  const boxDoc = rectanglePart(20, 20, 12);
  const doc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    nodes: [],
    parameters: {},
    outputs: {},
    instances: [
      { id: 'p1', name: 'T-slot profile 20×20', doc: boxDoc, position: [0, 0, 0], rotation: [0, 0, 0] },
      { id: 'p2', name: 'End cap 20×20', doc: boxDoc, position: [40, 0, 0], rotation: [0, 0, 0] },
    ],
  };

  const beforeEval = evaluateStudioSdkAssemblyFast(doc, []);
  assert.ok(beforeEval, 'assembly should evaluate');
  assert.equal(beforeEval.solvedState.dof, 12, '2 ungrounded parts should have 12 DOF');

  const groundedDoc = groundInsertedInstanceInDoc(doc, 'p1');
  const afterEval = evaluateStudioSdkAssemblyFast(groundedDoc, []);
  assert.ok(afterEval, 'grounded assembly should evaluate');
  assert.equal(afterEval.solvedState.dof, 6, '1 grounded + 1 ungrounded part must immediately report 6 DOF');
});

test('#1440: LIMITS_MISSING formats human-readable part names and DOF axis labels, and live pose rounds to 2 decimals', () => {
  const joints: Joint[] = [
    { key: 'p1~p2#0', parent: 'p1', child: 'p2', type: 'prismatic', axis: [0, 1, 0], origin: [0, 0, 0], mates: ['m1'] } as unknown as Joint,
    { key: 'p1~p2#1', parent: 'p1', child: 'p2', type: 'continuous', axis: [0, 0, 1], origin: [0, 0, 0], mates: ['m1'] } as unknown as Joint,
  ];
  const names: Record<string, string> = { p1: 'T-slot', p2: 'End cap' };
  const koTypes: Record<string, string> = {
    'jointsPanel.type.prismatic': '직선 이동',
    'jointsPanel.type.continuous': '연속 회전',
  };
  const formatted = formatMissingLimitJoints(
    ['p1~p2#0', 'p1~p2#1'],
    joints,
    id => names[id] ?? id,
    key => koTypes[key] ?? key,
  );
  assert.equal(formatted, 'T-slot ↔ End cap (직선 이동 +Y, 연속 회전 +Z)');
  assert.ok(!formatted.includes('p1~p2#'), 'must not leak raw internal joint IDs');

  assert.equal(formatJointPoseLive(17.82299), '17.82');
  assert.equal(formatJointPoseLive(-0.001), '0.00');
  assert.equal(formatJointPoseLive(45), '45.00');
});

test('#1482: sensor/TCP frames, actuator dynamics, SI inertia override, and URDF/MJCF file import predicates', async () => {
  const {
    validateRobotFrameDraft,
    upsertRobotFrameInDoc,
    removeRobotFrameFromDoc,
    extractInertiaTensor6,
    validateLinkInertiaOverrideDraft,
    applyLinkPhysicalOverrideToDoc,
  } = await import('../src/assembly/robotPanelModel');
  const { validateJointLimitDraft, applyJointLimitToDoc, jointLimitDraftFromJoint } = await import('../src/assembly/jointLimitEditor');
  const { isImportedFile, isCadOpenableFile } = await import('../src/files/importedFilePredicates');

  // 1. Sensor / TCP frame validation & immutable doc upsert/remove
  const badFrame = validateRobotFrameDraft({ name: '1bad', link: 'p1', kind: 'sensor', x: '0', y: '0', z: '10', rx: '0', ry: '0', rz: '0' });
  assert.equal(badFrame.ok, false);
  const goodFrame = validateRobotFrameDraft({ name: 'cam_front', link: 'p1', kind: 'sensor', x: '10', y: '0', z: '25', rx: '0', ry: '15', rz: '0' });
  assert.equal(goodFrame.ok, true);
  if (goodFrame.ok) {
    let doc: StudioDoc = { format: 'barocss-cad-model', schema: 3, units: 'mm', nodes: [], parameters: {}, outputs: {}, instances: [] };
    doc = upsertRobotFrameInDoc(doc, goodFrame.name, goodFrame.settings);
    assert.deepEqual(doc.robot?.frames?.cam_front, goodFrame.settings);
    doc = removeRobotFrameFromDoc(doc, 'cam_front');
    assert.equal(doc.robot?.frames, undefined);
  }

  // 2. Actuator dynamics (controlMode, damping, friction, gear ratio, E-Stop)
  const actRes = validateJointLimitDraft('revolute', {
    lower: '-90',
    upper: '90',
    velocity: '180',
    effort: '1078.7',
    controlMode: 'position',
    damping: '0.25',
    friction: '0.05',
    mechanicalReduction: '50',
    estopLimit: '80',
  });
  assert.equal(actRes.ok, true);
  if (actRes.ok && actRes.settings) {
    assert.equal(actRes.settings.controlMode, 'position');
    assert.equal(actRes.settings.damping, 0.25);
    assert.equal(actRes.settings.friction, 0.05);
    assert.equal(actRes.settings.mechanicalReduction, 50);
    assert.equal(actRes.settings.estopLimit, 80);
    let doc: StudioDoc = { format: 'barocss-cad-model', schema: 3, units: 'mm', nodes: [], parameters: {}, outputs: {} };
    doc = applyJointLimitToDoc(doc, 'base~p1', actRes.settings);
    const roundtrip = jointLimitDraftFromJoint({ key: 'base~p1', type: 'revolute' }, doc);
    assert.equal(roundtrip.controlMode, 'position');
    assert.equal(roundtrip.mechanicalReduction, '50');
    assert.equal(roundtrip.estopLimit, '80');
  }

  // 3. 6-component SI inertia tensor extraction & override validation
  const tensor6 = extractInertiaTensor6([1e-3, 1e-5, 2e-5, 1e-5, 2e-3, 3e-5, 2e-5, 3e-5, 2.5e-3]);
  assert.deepEqual(tensor6, [1e-3, 2e-3, 2.5e-3, 1e-5, 2e-5, 3e-5]);
  const overrideRes = validateLinkInertiaOverrideDraft({
    massKg: '0.45',
    comX: '12',
    comY: '0',
    comZ: '5',
    ixx: '0.001',
    iyy: '0.002',
    izz: '0.0025',
    ixy: '0',
    ixz: '0',
    iyz: '0',
    provenance: 'measured',
  });
  assert.equal(overrideRes.ok, true);
  if (overrideRes.ok) {
    const docWithInst: StudioDoc = {
      format: 'barocss-cad-model',
      schema: 3,
      units: 'mm',
      nodes: [],
      parameters: {},
      outputs: {},
      instances: [{ id: 'p1', name: 'Arm Link 1', doc: rectanglePart(20, 20, 40), position: [0, 0, 0], rotation: [0, 0, 0] }],
    };
    const updated = applyLinkPhysicalOverrideToDoc(docWithInst, 'p1', overrideRes.override);
    assert.equal(updated.instances?.[0]?.physicalOverride?.massKg, 0.45);
    const cleared = applyLinkPhysicalOverrideToDoc(updated, 'p1', null);
    assert.equal(cleared.instances?.[0]?.physicalOverride, undefined);
  }

  // 4. URDF / MJCF import predicates
  assert.equal(isImportedFile('arm6r.urdf'), true);
  assert.equal(isImportedFile('robot_mjcf.xml'), true);
  assert.equal(isCadOpenableFile('arm6r.urdf'), true);
  assert.equal(isCadOpenableFile('robot_mjcf.xml'), true);
});

test('#1483: servo datasheet syncs joint effort/velocity, bracket insert creates real 3D PartInstance, and prismatic uses force label', async () => {
  const {
    findServoById,
    servoSpecToJointSettings,
    buildServoBracketDraftResult,
    buildServoBracketInstance,
  } = await import('../src/robotics/servoCatalog');
  const { t } = await import('../src/i18n/studioI18n');

  const servo = findServoById('standard-55g');
  assert.ok(servo, 'Standard 55g Servo must exist');
  const settings = servoSpecToJointSettings(servo);
  assert.equal(settings.lower, -90);
  assert.equal(settings.upper, 90);
  assert.ok(Math.abs((settings.effort ?? 0) - 1078.7) < 0.2, `expected ~1078.7 N·mm, got ${settings.effort}`);
  assert.equal(settings.velocity, 375);

  const draftRes = buildServoBracketDraftResult('standard-55g', { wallThicknessMm: 2.5, clearanceMm: 0.3 }, 'ko');
  assert.equal(draftRes.ok, true);
  if (draftRes.ok) {
    const baseDoc: StudioDoc = { format: 'barocss-cad-model', schema: 3, units: 'mm', nodes: [], parameters: {}, outputs: {}, instances: [] };
    const inst = buildServoBracketInstance(baseDoc, draftRes.draft);
    assert.equal(inst.name, 'Standard 55g Servo Bracket');
    assert.equal(inst.doc.nodes.length, 2, 'bracket doc must contain sketch + extrude solid nodes');
    assert.equal(inst.doc.nodes[0]?.kind, 'sketch');
    assert.equal(inst.doc.nodes[1]?.kind, 'extrude');
  }

  // Prismatic vs Revolute gravity labels in KO & EN
  assert.ok(t('ko', 'jointsPanel.holdingGravityForce', { value: '0.003669', unit: 'N' }).includes('추력'));
  assert.ok(!t('ko', 'jointsPanel.holdingGravityForce', { value: '0.003669', unit: 'N' }).includes('토크'));
  assert.ok(t('ko', 'jointsPanel.holdingGravityTorque', { value: '12.5', unit: 'N·mm' }).includes('토크'));
  assert.ok(t('en', 'jointsPanel.holdingGravityForce', { value: '0.003669', unit: 'N' }).includes('force'));
  assert.ok(t('en', 'jointsPanel.holdingGravityTorque', { value: '12.5', unit: 'N·mm' }).includes('torque'));
});

test('#1484: faceLabel localizes in KO, mateDraftGuide preserves 1-DOF casing, and robot export/gravity messages localize', async () => {
  const { faceLabel } = await import('../src/ui/matePanelEditors');
  const { mateDraftGuide } = await import('../src/ui/MatePanel');
  const { localizeRobotExportMessage } = await import('../src/robot/useRobotExports');
  const { localizeGravityErrorMessage } = await import('../src/ui/GravityExperimentPanel');
  const { t } = await import('../src/i18n/studioI18n');

  const trKo = ((key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t('ko', key, vars)) as Parameters<typeof faceLabel>[2];
  assert.equal(faceLabel('b0.top', { 'b0.top': { kind: 'plane', point: [0, 0, 10], normal: [0, 0, 1] } } as never, trKo), '윗면');
  assert.equal(faceLabel('b0.bottom', { 'b0.bottom': { kind: 'plane', point: [0, 0, 0], normal: [0, 0, -1] } } as never, trKo), '아랫면');
  assert.equal(faceLabel('b0.side0', { 'b0.side0': { kind: 'plane', point: [10, 0, 5], normal: [1, 0, 0] } } as never, trKo), '측면 1');
  assert.equal(faceLabel('b0.cyl0', { 'b0.cyl0': { kind: 'cylinder', outer: false, radius: 2.1, point: [0, 0, 0], axis: [0, 0, 1] } } as never, trKo), '구멍 Ø4.2');
  assert.equal(faceLabel('b0.cyl1', { 'b0.cyl1': { kind: 'cylinder', outer: true, radius: 2.2, point: [0, 0, 0], axis: [0, 0, 1] } } as never, trKo), '원통면 Ø4.4');

  const guide = mateDraftGuide({ kind: 'slider', picks: [{ ref: { part: 'p1', face: 'f1' } } as never, { ref: { part: 'p2', face: 'f2' } } as never], error: null }, trKo);
  assert.ok(guide.headline.includes('1-DOF'), `expected uppercase 1-DOF in "${guide.headline}"`);
  assert.ok(!guide.headline.includes('1-dof'), `must not contain lowercase 1-dof in "${guide.headline}"`);

  assert.ok(localizeRobotExportMessage('Base part: no body with a volume: massless', 'ko').includes('무질량'));
  assert.ok(localizeRobotExportMessage('UsdPhysics has no attribute for a gear coupling or a joint\'s effort and velocity limits: they are kept as barocss: custom attributes.', 'ko').includes('사용자 지정 속성'));
  assert.ok(localizeGravityErrorMessage('[ROBOT] A static gravity experiment requires one connected open revolute or continuous joint without couplings.', 'ko').includes('정적 중력 해석'));
});

test('Wave 23A (#1526): Static gravity accepts 1-DOF revolute assembly, IK defaults to movable link & localizes fixed-base error, and 3D CoM overlay builds markers', async () => {
  const { Robot } = await import('@barocss/cad-model/api');
  const { emptyDoc, withIds } = await import('@barocss/cad-model/doc');
  const { resolveEffectiveRobotDoc } = await import('../src/robot/useRobotExports');
  const { prepareStaticGravityDoc } = await import('../src/ui/GravityExperimentPanel');
  const {
    deepestRobotLink,
    defaultMovableIkTarget,
    isMovableRobotLink,
    localizeIkErrorMessage,
  } = await import('../src/assembly/robotPanelModel');
  const {
    buildRobotComOverlayDrawings,
    buildRobotComOverlayLabels,
  } = await import('../src/viewport/robotComOverlay');
  const { t } = await import('../src/i18n/studioI18n');

  // 1. Build a 2-part 1-DOF Revolute assembly (grounded base part + revolute child with NO explicit material)
  // plus an unconnected startup root solid in doc.nodes (reproducing the Studio Assemble workspace state).
  const makeBoxDoc = (w: number, d: number, h: number) => withIds({
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [w, d] },
      { kind: 'extrude', sketch: 0, height: h },
    ],
  });
  const makeCylinderBarDoc = (r: number, h: number) => withIds({
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: r },
      { kind: 'extrude', sketch: 0, height: h },
    ],
  });
  const makeArmDoc = () => withIds({
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 6 },
      { kind: 'extrude', sketch: 0, height: 8 },
    ],
  });

  const assemblyDoc = {
    ...makeBoxDoc(10, 10, 10), // unconnected root solid
    instances: [
      { id: 'i1', name: 'T-slot profile 20', doc: makeCylinderBarDoc(6, 40), position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], grounded: true },
      { id: 'i2', name: 'Angle bracket 20', doc: makeArmDoc(), position: [0, 0, 40] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] },
    ],
    mates: [
      {
        id: 'm1',
        kind: 'concentric' as const,
        a: { part: 'i1', face: 'n1.side0' },
        b: { part: 'i2', face: 'n1.side0' },
      },
      {
        id: 'm2',
        kind: 'coincident' as const,
        a: { part: 'i1', face: 'n1.top' },
        b: { part: 'i2', face: 'n1.bottom' },
      },
    ],
  };

  // resolveEffectiveRobotDoc must auto-bind robot.base = 'i1' even when root has an unconnected body
  const effective = resolveEffectiveRobotDoc(assemblyDoc as never, [{ key: 'b1' } as never]);
  assert.equal(effective.robot?.base, 'i1');

  // prepareStaticGravityDoc must promote grounded i1 to base and produce a 2-link, 1-revolute/continuous-joint doc
  const prepared = prepareStaticGravityDoc(effective);
  assert.equal(prepared.promotedBaseId, 'i1');
  assert.equal(prepared.mapJointKey('i1~i2'), 'base~i2');
  assert.equal(prepared.assumedDefaultMaterial, true);
  const robot = new Robot(prepared.doc);
  const tree = robot.joints();
  assert.equal(tree.joints.length, 1);
  assert.ok(
    tree.joints[0]?.type === 'revolute' || tree.joints[0]?.type === 'continuous',
    `expected revolute or continuous joint, got ${tree.joints[0]?.type}`,
  );
  const exp = robot.gravityExperiment({
    values: { [tree.joints[0]!.key]: 0 },
    gravity: [0, -9806.65, 0],
  });
  const rec = exp.record();
  assert.ok(Number.isFinite(rec.preview.torque), `expected finite static holding torque, got ${rec.preview.torque}`);

  // 2. IK default target must prefer movable link/frame over a frame attached to the fixed base
  const mockTree = {
    base: 'i1',
    links: [
      { id: 'i1', name: 'T-slot', part: 'i1' },
      { id: 'i2', name: 'Angle bracket 20', part: 'i2' },
    ],
    joints: [
      { key: 'j1', type: 'revolute', parent: 'i1', child: 'i2', origin: [0, 0, 0], axis: [0, 0, 1] },
    ],
    frames: [
      { name: 'tcp_base', link: 'i1', kind: 'tool', o: [0, 0, 0], R: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
    ],
    loops: [],
    couplings: [],
    problems: [],
  } as never;

  assert.equal(isMovableRobotLink(mockTree, 'i1'), false);
  assert.equal(isMovableRobotLink(mockTree, 'i2'), true);
  assert.equal(deepestRobotLink(mockTree), 'i2');
  assert.equal(defaultMovableIkTarget(mockTree), 'link:i2', 'must skip frame on fixed base and pick movable link i2');

  const trKo = (key: string) => t('ko', key as Parameters<typeof t>[1]);
  const trEn = (key: string) => t('en', key as Parameters<typeof t>[1]);
  assert.equal(
    localizeIkErrorMessage('[ROBOT] nothing moves base', trKo),
    '고정된 기준 링크는 IK로 이동할 수 없습니다. 가동 링크를 선택하세요.',
  );
  assert.equal(
    localizeIkErrorMessage('nothing moves base', trEn),
    'Fixed base link cannot be moved by IK. Select a movable link.',
  );

  // 3. 3D CoM Viewport Overlay drawings & labels
  const sampleInertias = [
    { link: 'i1', part: 'i1', massKg: 0.12, comM: [0.01, 0.01, 0.02] as [number, number, number], inertia: [1, 0, 0, 0, 1, 0, 0, 0, 1], issues: [] },
    { link: 'i2', part: 'i2', massKg: 0.045, comM: [0.015, 0.009, 0.043] as [number, number, number], inertia: [1, 0, 0, 0, 1, 0, 0, 0, 1], issues: [] },
  ] as never;
  assert.equal(buildRobotComOverlayDrawings(sampleInertias, false).length, 0);
  assert.equal(buildRobotComOverlayLabels(sampleInertias, false, id => id).length, 0);
  const drawings = buildRobotComOverlayDrawings(sampleInertias, true);
  assert.equal(drawings.length, 2, 'must emit crosshair and ring overlay drawings');
  assert.ok(drawings[0]!.positions.length > 0 && drawings[1]!.positions.length > 0);
  const labels = buildRobotComOverlayLabels(sampleInertias, true, id => (id === 'i1' ? 'T-slot' : 'Angle bracket 20'));
  assert.equal(labels.length, 2);
  assert.ok(labels[0]!.text.includes('CoM · T-slot'));
  assert.ok(labels[1]!.text.includes('CoM · Angle bracket 20'));
});

test('Robot samples & assembly kinematics P1 cluster (#2020, #2021, #2022, #2024, #2025, #2026, #2027): unified clash parity, open-loop DOF status, 4-bar loop closure & dependent lock, gear motion limits, non-truncating joint header & distinct BOM rows', async () => {
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');
  const { t } = await import('../src/i18n/studioI18n');
  const { evaluateDoc, placementOf } = await import('@barocss/cad-model/engine');
  type BodyResultType = import('@barocss/cad-model/engine').BodyResult;
  const { cachedFaceTableOf } = await import('../src/ui/cachedDocSnapshot');
  const { BASE, solveAssembly } = await import('@barocss/cad-model/assembly');
  const { forwardKinematics, gearPairAt, jointTreeOf } = await import('@barocss/cad-model/robot');
  const { draftPath, timedMotion } = await import('../src/state/motion');
  const { resolveClosedLoopJointRoles, solveInteractiveJointPose } = await import('../src/state/useJoints');
  const { JointsPanel, localizeMotionRefusalMessage } = await import('../src/ui/JointsPanel');
  const { canonicalInterferencePairKey, evaluateLiveAssemblyInterference } = await import('../src/assembly/liveJointInterference');
  const { buildStudioInstanceWorldMatrices, evaluateStudioSdkAssembly } = await import('../src/assembly/sdkAssemblyBridge');
  const { computeSdkClashForDoc } = await import('../src/assembly/sdkClash.worker');
  const { ensureSolvedAssemblySnapshot } = await import('../src/assembly/useSolvedAssemblyState');
  const { resolveAnchoredInstanceMotions } = await import('../src/viewport/instancePose');
  const { expandDistinctNamedInstanceBomLines } = await import('../src/ui/BomPanel');
  const { HOBBY_SERVO_CATALOG, localizeServoLabel } = await import('../src/robotics/servoCatalog');

  const studioRoot = resolve(import.meta.dirname, '..');
  const loadRobotSample = (stem: string) => {
    const raw = JSON.parse(readFileSync(resolve(studioRoot, `src/samples/robots/${stem}.bcad`), 'utf8')) as StudioDoc;
    const baseEval = raw.nodes.length > 0 ? evaluateDoc(raw, 1, 8, false) : { ok: true as const, bodies: [] as BodyResultType[] };
    assert.equal(baseEval.ok, true, `${stem} base evaluation must succeed`);
    const baseBodies: BodyResultType[] = baseEval.ok ? baseEval.bodies : [];
    const baseTable = raw.nodes.length > 0 ? cachedFaceTableOf(raw) : undefined;
    const instBodies = new Map<string, BodyResultType[]>();
    const instTables = new Map<string, ReturnType<typeof cachedFaceTableOf>>();
    for (const inst of raw.instances ?? []) {
      const ev = evaluateDoc(inst.doc, 1, 8, false);
      assert.equal(ev.ok, true, `${stem} instance ${inst.id} evaluation must succeed`);
      if (ev.ok) instBodies.set(inst.id, ev.bodies);
      instTables.set(inst.id, cachedFaceTableOf(inst.doc));
    }
    const tableLookup = (p: string) => (p === BASE ? baseTable : instTables.get(p));
    const solved = solveAssembly(raw.instances ?? [], raw.mates ?? [], tableLookup, raw.instances ?? []);
    const tree = jointTreeOf(
      { ...raw, instances: solved.instances },
      solved,
      tableLookup,
      p => (p === BASE ? baseBodies : instBodies.get(p) ?? []).flatMap(b => (b.gear ? [b.gear] : [])),
    );

    const evaluateBothClashesAtPose = (poseValues: Record<string, number>) => {
      const fk = forwardKinematics(tree, poseValues);
      const hasPose = Object.keys(poseValues).length > 0;
      const snap = ensureSolvedAssemblySnapshot(
        { buildStudioInstanceWorldMatrices, evaluateStudioSdkAssemblyFast },
        raw,
        baseBodies,
        stem,
        hasPose ? fk : null,
      );
      const sdkClash = computeSdkClashForDoc({
        id: 1,
        doc: raw,
        assemblyName: stem,
        computeExactVolume: true,
        instanceWorldMatrices: snap.instanceWorldMatrices,
        inferPressFitMaxDepthMm: 0.05,
      });

      // Build live joint interference input matching RobotInspector.tsx
      const anchoredMotions = resolveAnchoredInstanceMotions(
        solved.instances.map(i => i.id),
        fk,
        {
          hasBaseBodies: baseBodies.length > 0,
          baseLinkId: raw.robot?.base,
          groundedIds: solved.instances.filter(i => i.grounded).map(i => i.id),
        },
      );
      const composeMat4 = (
        R: ArrayLike<number>,
        tr: ArrayLike<number>,
        m: ArrayLike<number>,
        pt: ArrayLike<number>,
      ): readonly number[] => [
        R[0]! * m[0]! + R[1]! * m[3]! + R[2]! * m[6]!,
        R[0]! * m[1]! + R[1]! * m[4]! + R[2]! * m[7]!,
        R[0]! * m[2]! + R[1]! * m[5]! + R[2]! * m[8]!,
        R[0]! * pt[0]! + R[1]! * pt[1]! + R[2]! * pt[2]! + tr[0]!,
        R[3]! * m[0]! + R[4]! * m[3]! + R[5]! * m[6]!,
        R[3]! * m[1]! + R[4]! * m[4]! + R[5]! * m[7]!,
        R[3]! * m[2]! + R[4]! * m[5]! + R[5]! * m[8]!,
        R[3]! * pt[0]! + R[4]! * pt[1]! + R[5]! * pt[2]! + tr[1]!,
        R[6]! * m[0]! + R[7]! * m[3]! + R[8]! * m[6]!,
        R[6]! * m[1]! + R[7]! * m[4]! + R[8]! * m[7]!,
        R[6]! * m[2]! + R[7]! * m[5]! + R[8]! * m[8]!,
        R[6]! * pt[0]! + R[7]! * pt[1]! + R[8]! * pt[2]! + tr[2]!,
        0, 0, 0, 1,
      ];
      const parts: Array<{ id: string; name: string; bodies: typeof baseBodies; transform?: readonly number[] }> = [];
      if (baseBodies.length > 0) {
        parts.push({ id: BASE, name: stem, bodies: baseBodies });
      }
      for (const inst of solved.instances) {
        const bs = instBodies.get(inst.id);
        if (!bs?.length) continue;
        const p = placementOf(inst);
        const motion = anchoredMotions.get(inst.id);
        const worldMatrix = motion
          ? composeMat4(motion.R, motion.t, p.m, p.t)
          : [p.m[0], p.m[1], p.m[2], p.t[0], p.m[3], p.m[4], p.m[5], p.t[1], p.m[6], p.m[7], p.m[8], p.t[2], 0, 0, 0, 1];
        parts.push({ id: inst.id, name: inst.name || inst.id, bodies: bs, transform: worldMatrix });
      }
      const ignored = new Set<string>();
      for (const j of tree.joints) {
        ignored.add(canonicalInterferencePairKey(j.parent, j.child));
      }
      for (const lp of tree.loops) {
        if (lp.parts.length >= 2) {
          ignored.add(canonicalInterferencePairKey(lp.parts[0]!, lp.parts[1]!));
        }
      }
      const childByKey = new Map(tree.joints.map(j => [j.key, j.child]));
      for (const c of tree.couplings) {
        const at = gearPairAt(c, fk.values);
        const home = gearPairAt(c, {});
        const d = Math.abs(at.phase - home.phase);
        const held = Math.min(d, 360 / c.g2.spec.teeth - d) < 1e-6;
        if (held) {
          const a = childByKey.get(c.leader);
          const b = childByKey.get(c.follower);
          if (a && b) ignored.add(canonicalInterferencePairKey(a, b));
        }
      }
      for (const m of raw.mates ?? []) {
        if (m.kind === 'gear') {
          ignored.add(canonicalInterferencePairKey(m.a.part, m.b.part));
        }
      }
      const liveClash = evaluateLiveAssemblyInterference(parts, 0.05, ignored);
      return { fk, snap, sdkClash, liveClash };
    };

    return { raw, baseBodies, solved, tree, evaluateBothClashesAtPose };
  };

  const DEG = Math.PI / 180;

  // 1. Unified 0-clash parity at Home & Driven Poses across built-in robot samples (#2021, #2022, #2024, #2025, #2026)
  const gantry = loadRobotSample('gantry-ppp');
  const gantryHome = gantry.evaluateBothClashesAtPose({});
  assert.equal(gantryHome.liveClash.clashCount, 0, 'gantry-ppp home live clash must be 0');
  assert.equal(gantryHome.sdkClash.interference.collisionPairCount, 0, 'gantry-ppp home SDK clash must be 0 (no Z=0 4000 mm³ reset)');
  const gantryMoved = gantry.evaluateBothClashesAtPose({ 'base~x': 100, 'x~y': 60, 'y~z': 25 });
  assert.equal(gantryMoved.liveClash.clashCount, 0);
  assert.equal(gantryMoved.sdkClash.interference.collisionPairCount, 0);

  const gripper = loadRobotSample('gripper');
  for (const pose of [{}, { 'base~left': 30 * DEG }] as Record<string, number>[]) {
    const res = gripper.evaluateBothClashesAtPose(pose);
    assert.equal(res.liveClash.clashCount, 0, 'gripper live clash must be 0 when meshing teeth hold phase');
    assert.equal(res.sdkClash.interference.collisionPairCount, 0, 'gripper SDK clash must match live clash (0 collisions)');
  }

  const panTilt = loadRobotSample('pan-tilt');
  const panTiltRot = panTilt.evaluateBothClashesAtPose({ 'base~pan': 30 * DEG, 'pan~head': 30 * DEG });
  assert.equal(panTiltRot.liveClash.clashCount, 0, 'pan-tilt +30° concentric rotation must have 0 AABB-bloat false clashes');
  assert.equal(panTiltRot.sdkClash.interference.collisionPairCount, 0);

  const scara = loadRobotSample('scara');
  const scaraRot = scara.evaluateBothClashesAtPose({ 'base~arm1': 30 * DEG, 'arm1~arm2': 30 * DEG, 'arm2~quill': -20, 'quill~tool': 45 * DEG });
  assert.equal(scaraRot.liveClash.clashCount, 0, 'scara rotated pose must have 0 false clashes');
  assert.equal(scaraRot.sdkClash.interference.collisionPairCount, 0);

  const arm6r = loadRobotSample('arm-6r');
  const arm6rRot = arm6r.evaluateBothClashesAtPose({ 'base~l1': 45 * DEG, 'l1~l2': 30 * DEG });
  assert.equal(arm6rRot.liveClash.clashCount, 0, 'arm-6r +45°/+30° rotation must have 0 live clashes');
  assert.equal(arm6rRot.sdkClash.interference.collisionPairCount, 0, 'arm-6r +45°/+30° rotation must have 0 double-FK SDK clashes');

  const arm2r = loadRobotSample('arm-2r');
  const arm2rRot = arm2r.evaluateBothClashesAtPose({ 'base~a': 30 * DEG, 'a~b': -45 * DEG });
  assert.equal(arm2rRot.liveClash.clashCount, 0);
  assert.equal(arm2rRot.sdkClash.interference.collisionPairCount, 0);

  // 2. Open-loop serial chains (gantry-ppp DOF 3, scara DOF 4) never report false 중복 구속 (#2024, #2025)
  assert.equal(gantryHome.snap.evaluation?.solvedState.dof, 3);
  assert.equal(gantryHome.snap.evaluation?.solvedState.status, 'under-constrained');
  assert.equal(
    resolveMechanismSolverDisplay({
      rawOverConstrained: gantryHome.snap.evaluation?.solved.status === 'over-constrained',
      movableJointCount: 3,
      motionPass: true,
      dof: 3,
      kinematicLoopCount: 0,
    }).state,
    'movable',
  );
  const scaraHome = scara.evaluateBothClashesAtPose({});
  assert.equal(scaraHome.snap.evaluation?.solvedState.dof, 4);
  assert.equal(scaraHome.snap.evaluation?.solvedState.status, 'under-constrained');
  assert.equal(
    resolveMechanismSolverDisplay({
      rawOverConstrained: true,
      movableJointCount: 4,
      motionPass: true,
      dof: 4,
      kinematicLoopCount: 0,
    }).state,
    'movable',
  );

  // 3. Closed-loop Four-bar linkage pin-closure kinematics & dependent joint locking (#2020)
  const fourBar = loadRobotSample('four-bar');
  const roles = resolveClosedLoopJointRoles(fourBar.tree, fourBar.raw);
  assert.deepEqual([...roles.drivers], ['base~crank']);
  assert.deepEqual([...roles.dependents.keys()].sort(), ['base~rocker', 'crank~coupler']);
  assert.equal(roles.dependents.get('base~rocker'), 'base~crank');
  assert.equal(roles.dependents.get('crank~coupler'), 'base~crank');

  const solved30 = solveInteractiveJointPose(
    fourBar.tree,
    {},
    { 'base~crank': 30 * DEG },
    undefined,
    undefined,
    fourBar.raw,
  );
  assert.equal(solved30.ok, true, 'driving base~crank to +30° must close the 4-bar loop');
  if (solved30.ok) {
    assert.ok(Math.abs((solved30.pose['base~crank'] ?? 0) - 30 * DEG) < 1e-9);
    assert.ok(Math.abs(solved30.pose['crank~coupler'] ?? 0) > 1e-3, 'coupler joint angle must solve non-zero');
    assert.ok(Math.abs(solved30.pose['base~rocker'] ?? 0) > 1e-3, 'rocker joint angle must solve non-zero (rocker must move!)');
    // Verify coupler↔rocker world pin coincidence at +30° (home world pin of coupler & rocker must stay coincident)
    const homeCouplerInst = fourBar.solved.instances.find(i => i.id === 'coupler')!;
    const couplerTable = cachedFaceTableOf(homeCouplerInst.doc);
    const loopMate = (fourBar.raw.mates ?? []).find(m => m.id === fourBar.tree.loops[0]?.mates[0]);
    const couplerFaceName = loopMate?.a.part === 'coupler' ? loopMate.a.face : loopMate?.b.face;
    const couplerFace = couplerFaceName ? couplerTable?.[couplerFaceName] : undefined;
    assert.ok(couplerFace && couplerFace.kind === 'cylinder', 'four-bar closure pin must be a cylindrical face');
    const cp = placementOf(homeCouplerInst);
    const homePinWorld: [number, number, number] = [
      cp.m[0]! * couplerFace.point[0] + cp.m[1]! * couplerFace.point[1] + cp.m[2]! * couplerFace.point[2] + cp.t[0]!,
      cp.m[3]! * couplerFace.point[0] + cp.m[4]! * couplerFace.point[1] + cp.m[5]! * couplerFace.point[2] + cp.t[1]!,
      cp.m[6]! * couplerFace.point[0] + cp.m[7]! * couplerFace.point[1] + cp.m[8]! * couplerFace.point[2] + cp.t[2]!,
    ];
    const fk30 = forwardKinematics(fourBar.tree, solved30.pose);
    const mA = fk30.motions.get('coupler')!;
    const mB = fk30.motions.get('rocker')!;
    const worldPoint = (m: { R: ArrayLike<number>; t: ArrayLike<number> }, p: ArrayLike<number>) => [
      m.R[0]! * p[0]! + m.R[1]! * p[1]! + m.R[2]! * p[2]! + m.t[0]!,
      m.R[3]! * p[0]! + m.R[4]! * p[1]! + m.R[5]! * p[2]! + m.t[1]!,
      m.R[6]! * p[0]! + m.R[7]! * p[1]! + m.R[8]! * p[2]! + m.t[2]!,
    ] as const;
    const pCoupler = worldPoint(mA, homePinWorld);
    const pRocker = worldPoint(mB, homePinWorld);
    const pinGapMm = Math.hypot(pCoupler[0] - pRocker[0], pCoupler[1] - pRocker[1], pCoupler[2] - pRocker[2]);
    assert.ok(pinGapMm < 1e-5, `coupler↔rocker pin must remain closed within 1e-5 mm, got ${pinGapMm}`);
    const fbClash = fourBar.evaluateBothClashesAtPose(solved30.pose);
    assert.equal(fbClash.liveClash.clashCount, 0);
    assert.equal(fbClash.sdkClash.interference.collisionPairCount, 0);
  }

  const fourBarHtml = renderToStaticMarkup(
    React.createElement(StudioLocaleProvider, {
      initialLocale: 'ko',
      children: React.createElement(JointsPanel, {
        tree: fourBar.tree,
        instances: fourBar.solved.instances,
        doc: fourBar.raw,
        onBase: () => {},
        values: {},
        onValue: () => {},
        onHome: () => {},
        playing: null,
        onPlay: () => {},
        gears: [],
        ready: true,
      }),
    }),
  );
  assert.equal((fourBarHtml.match(/data-joint-dependent="true"/g) ?? []).length, 2, 'crank→coupler and base→rocker must be locked as dependent');
  assert.equal((fourBarHtml.match(/aria-label="Joint [^"]+ pose \(degree\)"/g) ?? []).length, 1, 'only driver base~crank may expose an editable pose input');

  // 4. Gear-driven joint default limits, mimic follower exclusion from draftPath, and KO refusal/servo localization (#2027)
  const gearJoint = loadRobotSample('gear-joint');
  const g1 = gearJoint.tree.joints.find(j => j.key === 'base~g1');
  assert.ok(g1?.limit?.lower !== undefined && g1?.limit?.upper !== undefined, 'gear-joint base~g1 must define lower/upper limits');
  assert.ok((g1?.limit?.velocity ?? 0) > 0, 'gear-joint base~g1 must define positive velocity limit');
  const gearAt60 = gearJoint.evaluateBothClashesAtPose({ 'base~g1': 60 * DEG });
  assert.equal(gearAt60.liveClash.clashCount, 0);
  assert.equal(gearAt60.sdkClash.interference.collisionPairCount, 0);
  // fk.values includes mimic follower base~g2 (-40°); draftPath + timedMotion must strip followers and succeed cleanly!
  assert.ok('base~g2' in gearAt60.fk.values, 'fk.values includes mimic follower base~g2');
  const gearDraft = draftPath(gearJoint.tree, [], gearAt60.fk.values);
  assert.deepEqual(Object.keys(gearDraft.waypoints[1] ?? {}), ['base~g1'], 'mimic follower base~g2 must be stripped from draft waypoints');
  const gearTimed = timedMotion(gearDraft, { doc: gearJoint.raw, tree: gearJoint.tree });
  assert.ok(gearTimed.duration > 0, `gear-joint +60° timedMotion must succeed with positive duration, got ${gearTimed.duration}`);

  const trKo = (k: string, vars?: Record<string, string | number>) => t('ko', k as Parameters<typeof t>[1], vars as never);
  const localizedRefusal = localizeMotionRefusalMessage(
    '[LIMITS_MISSING] joint base~g2 has no velocity and acceleration limits',
    gearJoint.tree,
    id => (id === BASE ? '베이스 파트' : gearJoint.raw.instances?.find(i => i.id === id)?.name ?? id),
    trKo,
    true,
  );
  assert.doesNotMatch(localizedRefusal, /LIMITS_MISSING|base~g2|Motion refused/i);
  assert.match(localizedRefusal, /모션 실행 거부/);
  assert.match(localizedRefusal, /베이스 파트 ↔ g2 \(연속 회전 \+Z\)/);

  for (const servo of HOBBY_SERVO_CATALOG) {
    const koLabel = localizeServoLabel(servo, 'ko');
    assert.notEqual(koLabel, servo.label, `servo ${servo.id} must have distinct KO label`);
    assert.match(koLabel, /서보/);
  }
  assert.equal(t('ko', 'jointsPanel.poseError.aboveMax', { max: 360, unit: '°' }), '값은 최대 360 ° 이하여야 합니다.');

  // 5. Joint card header non-truncating Row 1 names on rotated axis vectors & Home pose preserving Add Waypoint / Check Path (#2022, #2025, #2026, #2027)
  const rotatedArm6rTree = {
    ...arm6r.tree,
    joints: arm6r.tree.joints.map((j, idx) => (
      idx >= 1
        ? { ...j, axis: [0.353553, 0.353553, -0.866025] as [number, number, number] }
        : j
    )),
  };
  const arm6rHomeHtml = renderToStaticMarkup(
    React.createElement(StudioLocaleProvider, {
      initialLocale: 'ko',
      children: React.createElement(JointsPanel, {
        tree: rotatedArm6rTree,
        instances: arm6r.solved.instances,
        doc: arm6r.raw,
        onBase: () => {},
        values: {},
        onValue: () => {},
        onHome: () => {},
        onAddWaypoint: () => {},
        onCheckPath: () => {},
        playing: null,
        onPlay: () => {},
        gears: [],
        ready: true,
      }),
    }),
  );
  for (const expectedPair of [
    '베이스 파트 → link 1',
    'link 1 → link 2',
    'link 2 → link 3',
    'link 3 → link 4',
    'link 4 → link 5',
    'link 5 → link 6',
  ]) {
    assert.ok(arm6rHomeHtml.includes(expectedPair), `Joint card header must preserve full readable "${expectedPair}"`);
  }
  assert.match(arm6rHomeHtml, /\[0\.354, 0\.354, -0\.866\]/);
  assert.match(arm6rHomeHtml, /min-w-\[4\.75rem\]/);
  assert.match(arm6rHomeHtml, /경유지 추가/, 'Add Waypoint button must remain visible at Home pose');
  assert.match(arm6rHomeHtml, /경로 간섭 검사/, 'Check Path button must remain visible at Home pose');

  // 6. Distinct instance names in BOM / SDK BOM, arm-2r placeholder rollup preserved, Mass (g) header, and 1st-click open tab sync (#2021, #2022, #2024)
  assert.equal(t('ko', 'bom.col.mass'), '질량 (g)');
  assert.equal(t('en', 'bom.col.mass'), 'Mass (g)');
  assert.equal(t('ko', 'assemble.panel.colMass'), '질량 (g)');
  assert.equal(t('en', 'assemble.panel.colMass'), 'Mass (g)');

  const gripperSdk = evaluateStudioSdkAssembly(gripper.raw, gripper.baseBodies, {
    assemblyName: 'gripper',
    bomMode: 'flat',
    inferPressFitMaxDepthMm: 0.05,
  });
  assert.ok(gripperSdk);
  assert.deepEqual(
    gripperSdk.bom.rows.map(r => `${r.name}:${r.quantity}`).sort(),
    ['gripper:1', 'left finger:1', 'right finger:1'],
  );

  const arm6rSdk = evaluateStudioSdkAssembly(arm6r.raw, arm6r.baseBodies, {
    assemblyName: 'arm-6r',
    bomMode: 'flat',
    inferPressFitMaxDepthMm: 0.05,
  });
  assert.ok(arm6rSdk);
  assert.ok(!arm6rSdk.bom.rows.some(r => r.name === 'Box'), 'root assembly body must use assemblyName arm-6r instead of generic Box');
  for (let i = 1; i <= 6; i++) {
    const linkName = `link ${i}`;
    const matchedRow = arm6rSdk.bom.rows.find(r => r.name === linkName);
    assert.equal(matchedRow?.quantity, 1, `arm-6r SDK BOM must list ${linkName} distinctly with quantity 1`);
  }

  const arm2rSdk = evaluateStudioSdkAssembly(arm2r.raw, arm2r.baseBodies, {
    assemblyName: '2R planar arm',
    bomMode: 'flat',
  });
  assert.ok(arm2rSdk);
  assert.equal(arm2rSdk.bom.rows.find(r => r.name === 'a')?.quantity, 2, 'single-letter placeholder links a & b still roll up to Qty 2 (#521)');

  const expandedGripperBom = expandDistinctNamedInstanceBomLines(
    [{ item: 'left finger', qty: 2, mass: 50.8, parts: ['left', 'right'] }],
    gripper.raw,
  );
  assert.equal(expandedGripperBom.length, 2);
  assert.deepEqual(
    expandedGripperBom.map(l => ({ item: l.item, qty: l.qty, mass: Number((l.mass ?? 0).toFixed(1)) })),
    [
      { item: 'left finger', qty: 1, mass: 25.4 },
      { item: 'right finger', qty: 1, mass: 25.4 },
    ],
  );

  const boltCopiesDoc = {
    ...gripper.raw,
    instances: [
      { id: 'b1', name: 'M4 Bolt #1', doc: rectanglePart(6, 6, 12) },
      { id: 'b2', name: 'M4 Bolt #2', doc: rectanglePart(6, 6, 12) },
    ],
  } as StudioDoc;
  const keptRolledUp = expandDistinctNamedInstanceBomLines(
    [{ item: 'M4 Bolt', qty: 2, mass: 12, parts: ['b1', 'b2'] }],
    boltCopiesDoc,
  );
  assert.equal(keptRolledUp.length, 1);
  assert.equal(keptRolledUp[0]?.qty, 2);

  const stageTabsSrc = readFileSync(resolve(studioRoot, 'src/app/controllers/stageOverlays/useStageDocumentTabs.ts'), 'utf8');
  const docFilesSrc = readFileSync(resolve(studioRoot, 'src/files/useStudioDocumentFiles.ts'), 'utf8');
  assert.match(stageTabsSrc, /onDocumentOpened\(openedDoc: StudioDoc, openedName: string\)/);
  assert.match(stageTabsSrc, /current\?\.kind !== 'assembly'/);
  assert.match(docFilesSrc, /onDocumentOpened\?\.\(acceptedDoc, nextFileName\)/);
});
