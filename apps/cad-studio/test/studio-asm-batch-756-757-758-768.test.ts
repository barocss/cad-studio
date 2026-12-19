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
import {
  CAM_MATE_GUIDANCE_KEY,
  getCamMateStatusInfo,
} from '../src/assembly/camMateStatus.ts';

describe('Assembly batch (#756, #757, #758, #768)', () => {
  it('generates joint limit preview samples and rejects invalid inputs (#756)', () => {
    assert.deepEqual(buildJointLimitPreviewSamples({ min: 0, max: 40 }, 5), [0, 10, 20, 30, 40]);
    assert.throws(() => buildJointLimitPreviewSamples({ min: 50, max: 10 }, 5), RangeError);
    assert.throws(() => buildJointLimitPreviewSamples({ min: Number.NaN, max: 10 }, 5), RangeError);
    assert.throws(() => buildJointLimitPreviewSamples({ min: 0, max: 40 }, 1), RangeError);
    assert.throws(() => buildJointLimitPreviewSamples({ min: 0, max: 40 }, 3.5), RangeError);
    assert.throws(() => buildJointLimitPreviewSamples({ min: 0, max: 40 }, Number.NaN), RangeError);
  });

  it('resolves joint rest position strictly within range (#756)', () => {
    assert.equal(resolveJointRestPosition({ min: -10, max: 30 }), 10);
    assert.equal(resolveJointRestPosition({ min: 0, max: 40, restPosition: 25 }), 25);
    assert.throws(
      () => resolveJointRestPosition({ min: 0, max: 40, restPosition: 55 }),
      RangeError,
    );
    assert.throws(
      () => resolveJointRestPosition({ min: 0, max: 40, restPosition: -1 }),
      RangeError,
    );
    assert.throws(
      () => resolveJointRestPosition({ min: 0, max: 40, restPosition: Number.POSITIVE_INFINITY }),
      RangeError,
    );
    assert.throws(() => resolveJointRestPosition({ min: 40, max: 0 }), RangeError);
  });

  it('excludes skeleton parts from mass, rejects invalid mass, and enforces reference policy (#757)', () => {
    const mass = excludeSkeletonFromMass([
      { id: 'skel', massG: 500, isSkeleton: true },
      { id: 'arm', massG: 120 },
    ]);
    assert.equal(mass.totalMassG, 120);
    assert.equal(mass.included.length, 1);
    assert.throws(
      () => excludeSkeletonFromMass([{ id: 'bad', massG: -5 }]),
      RangeError,
    );
    assert.throws(
      () => excludeSkeletonFromMass([{ id: 'nan', massG: Number.NaN }]),
      RangeError,
    );
    assert.deepEqual(checkReferenceChannelAllowed('same-assembly', 'a', 'b', false), {
      allowed: false,
      violationCode: 'REFERENCE_POLICY_VIOLATION',
    });
    assert.deepEqual(checkReferenceChannelAllowed('same-assembly', 'a', 'a', false), {
      allowed: true,
      violationCode: null,
    });
    assert.deepEqual(checkReferenceChannelAllowed('self-only', 'a', 'a', true), {
      allowed: true,
      violationCode: null,
    });
  });

  it('classifies placement completeness, rejects negative DOF, and switches constraint sets (#758)', () => {
    assert.equal(classifyPartPlacementStatus(false, 6), 'unplaced');
    assert.equal(classifyPartPlacementStatus(true, 2), 'partial');
    assert.equal(classifyPartPlacementStatus(true, 0), 'constrained');
    assert.throws(() => classifyPartPlacementStatus(true, -1), RangeError);
    assert.throws(() => classifyPartPlacementStatus(true, Number.NaN), RangeError);
    const selected = switchActiveConstraintSet(
      [
        { id: 'cs1', name: 'Open', activeMateIds: ['m1'] },
        { id: 'cs2', name: 'Closed', activeMateIds: ['m2'] },
      ],
      'cs2',
    );
    assert.equal(selected?.name, 'Closed');
    assert.equal(switchActiveConstraintSet([], 'missing'), null);
  });

  it('reports cam mate solver limit honestly with i18n guidance key (#768)', () => {
    const info = getCamMateStatusInfo();
    assert.equal(info.isConstrainedByPrimarySolver, false);
    assert.equal(info.statusCode, 'CAM_EXPERIMENTAL_LIMIT');
    assert.equal(info.guidanceKey, CAM_MATE_GUIDANCE_KEY);
  });
});
