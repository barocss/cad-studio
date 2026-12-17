import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CANONICAL_MATE_KINDS,
  adaptMateLosslessly,
  normalizeGroundingPartId,
} from '../src/assembly/canonicalMateAdapter.ts';
import {
  buildSingleSourceBomRows,
  filterValidInterferencePairs,
} from '../src/assembly/bomClearanceEngine.ts';
import {
  getAssemblyLabel,
  shouldClearErrorToastOnContextChange,
} from '../src/i18n/assemblyWorkspaceI18n.ts';
import {
  createAsBuiltMateRecord,
  evaluateDofRelation,
} from '../src/assembly/asBuiltRelationLayer.ts';

describe('Assembly batch (#741, #744, #745, #755)', () => {
  it('normalizes root/base and adapts all 16 MateKind values losslessly (#741)', () => {
    assert.equal(CANONICAL_MATE_KINDS.length, 16);
    assert.equal(normalizeGroundingPartId('root'), 'base');
    assert.equal(normalizeGroundingPartId('base'), 'base');
    const adapted = adaptMateLosslessly({
      id: 'm1',
      kind: 'cylindrical',
      partA: 'root',
      partB: 'arm_1',
    });
    assert.equal(adapted.supported, true);
    assert.equal(adapted.partA, 'base');
    assert.equal(adapted.kind, 'cylindrical');
  });

  it('aggregates BOM rows without truncation and filters self-interference pairs (#744)', () => {
    const rows = buildSingleSourceBomRows(
      [
        { partId: 'bolt-m6', name: 'M6 Bolt', unitMassG: 5 },
        { partId: 'bolt-m6', name: 'M6 Bolt', unitMassG: 5 },
        { partId: 'sub-arm', name: 'Arm Subassembly', unitMassG: 100, isSubAssembly: true },
      ],
      'parts-only',
    );
    assert.deepEqual(rows, [{ partId: 'bolt-m6', name: 'M6 Bolt', quantity: 2, totalMassG: 10 }]);

    const pairs = filterValidInterferencePairs([
      { partA: 'a', partB: 'a' },
      { partA: 'a', partB: 'b' },
      { partA: 'b', partB: 'a' },
    ]);
    assert.equal(pairs.length, 1);
  });

  it('provides ko Assembly workspace labels and clears stale error toasts on switch (#745)', () => {
    assert.equal(getAssemblyLabel('assemble.panel.exportStepAp242', 'ko'), 'STEP AP242 내보내기');
    assert.equal(shouldClearErrorToastOnContextChange('mate', 'bom'), true);
    assert.equal(shouldClearErrorToastOnContextChange('mate', 'mate'), false);
  });

  it('evaluates DOF ratio relations and preserves poses in As-Built records (#755)', () => {
    assert.equal(
      evaluateDofRelation({ id: 'r1', driverJointId: 'j1', drivenJointId: 'j2', ratio: -2, offset: 10 }, 15),
      -20,
    );
    const asBuilt = createAsBuiltMateRecord('ab1', 'base', 'link1', 'revolute', [1, 0, 0, 12]);
    assert.equal(asBuilt.preservesPose, true);
    assert.deepEqual(asBuilt.capturedTransform, [1, 0, 0, 12]);
  });
});
