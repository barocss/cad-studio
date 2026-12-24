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
