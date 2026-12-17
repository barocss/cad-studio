import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyInterferencePair, evaluateSampleHomePose } from '../src/assembly/interferenceTriage';
import { checkDofParity, preflightDraftMotionLimits } from '../src/robotics/motionPreflight';
import { resolveMechanismSolverDisplay } from '../src/robotics/solverStatusDisplay';
import {
  advanceInsertFlow,
  nextRepeatInsertPosition,
  startInsertFlow,
} from '../src/assembly/insertPlacementFlow';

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
