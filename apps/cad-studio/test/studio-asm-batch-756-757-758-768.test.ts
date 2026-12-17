import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJointLimitPreviewSamples,
  resolveJointRestPosition,
} from '../src/assembly/jointLimitPreview.ts';
import {
  checkReferenceChannelAllowed,
  excludeSkeletonFromMass,
} from '../src/assembly/skeletonReferencePolicy.ts';
import {
  classifyPartPlacementStatus,
  switchActiveConstraintSet,
} from '../src/assembly/constraintSetSwitch.ts';
import { getCamMateStatusInfo } from '../src/assembly/camMateStatus.ts';

describe('Assembly batch (#756, #757, #758, #768)', () => {
  it('generates joint limit preview samples and clamps rest position (#756)', () => {
    assert.deepEqual(buildJointLimitPreviewSamples({ min: 0, max: 40 }, 5), [0, 10, 20, 30, 40]);
    assert.equal(resolveJointRestPosition({ min: 0, max: 40, restPosition: 55 }), 40);
    assert.equal(resolveJointRestPosition({ min: -10, max: 30 }), 10);
  });

  it('excludes skeleton parts from mass and rejects policy violations (#757)', () => {
    const mass = excludeSkeletonFromMass([
      { id: 'skel', massG: 500, isSkeleton: true },
      { id: 'arm', massG: 120 },
    ]);
    assert.equal(mass.totalMassG, 120);
    assert.equal(mass.included.length, 1);
    assert.deepEqual(checkReferenceChannelAllowed('same-assembly', 'a', 'b', false), {
      allowed: false,
      violationCode: 'REFERENCE_POLICY_VIOLATION',
    });
  });

  it('classifies placement completeness and switches constraint sets (#758)', () => {
    assert.equal(classifyPartPlacementStatus(false, 6), 'unplaced');
    assert.equal(classifyPartPlacementStatus(true, 2), 'partial');
    assert.equal(classifyPartPlacementStatus(true, 0), 'constrained');
    const selected = switchActiveConstraintSet(
      [
        { id: 'cs1', name: 'Open', activeMateIds: ['m1'] },
        { id: 'cs2', name: 'Closed', activeMateIds: ['m2'] },
      ],
      'cs2',
    );
    assert.equal(selected?.name, 'Closed');
  });

  it('reports cam mate solver limit honestly with localized workaround guidance (#768)', () => {
    const ko = getCamMateStatusInfo('ko');
    assert.equal(ko.isConstrainedByPrimarySolver, false);
    assert.equal(ko.statusCode, 'CAM_EXPERIMENTAL_LIMIT');
    assert.ok(ko.guidance.length > 0);
  });
});
