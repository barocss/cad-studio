import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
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
