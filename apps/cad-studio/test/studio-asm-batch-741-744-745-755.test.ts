import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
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
  ASSEMBLY_WORKSPACE_PENDING_KEYS,
  getAssemblyLabel,
  shouldClearErrorToastOnContextChange,
} from '../src/i18n/assemblyWorkspaceI18n.ts';
import {
  createAsBuiltMateRecord,
  evaluateDofRelation,
} from '../src/assembly/asBuiltRelationLayer.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const enAssemblePath = resolve(__dirname, '../src/i18n/locales/en/assemble.json');
const koAssemblePath = resolve(__dirname, '../src/i18n/locales/ko/assemble.json');

describe('Assembly batch (#741, #744, #745, #755)', () => {
  it('normalizes root/base and adapts all 16 MateKind values losslessly (#741)', () => {
    assert.equal(CANONICAL_MATE_KINDS.length, 16);
    assert.equal(normalizeGroundingPartId('root'), 'base');
    assert.equal(normalizeGroundingPartId('base'), 'base');
    assert.equal(normalizeGroundingPartId(' arm_1 '), 'arm_1');

    for (const kind of CANONICAL_MATE_KINDS) {
      const adapted = adaptMateLosslessly({
        id: `m-${kind}`,
        kind,
        partA: 'root',
        partB: 'arm_1',
      });
      assert.equal(adapted.supported, true);
      assert.equal(adapted.partA, 'base');
      assert.equal(adapted.kind, kind);
    }

    const unknown = adaptMateLosslessly({
      id: 'm-unknown',
      kind: 'unsupported-kind',
      partA: 'base',
      partB: 'arm_1',
    });
    assert.equal(unknown.supported, false);
    assert.equal(unknown.kind, null);
  });

  it('aggregates BOM rows without truncation, rejects invalid inputs, and filters self-interference pairs (#744)', () => {
    const rows = buildSingleSourceBomRows(
      [
        { partId: 'bolt-m6', name: 'M6 Bolt', unitMassG: 5 },
        { partId: 'bolt-m6', name: 'M6 Bolt', unitMassG: 5 },
        { partId: 'sub-arm', name: 'Arm Subassembly', unitMassG: 100, isSubAssembly: true },
      ],
      'parts-only',
    );
    assert.deepEqual(rows, [{ partId: 'bolt-m6', name: 'M6 Bolt', quantity: 2, totalMassG: 10 }]);

    assert.throws(
      () => buildSingleSourceBomRows([{ partId: 'bad', name: 'Bad', unitMassG: -1 }], 'flat'),
      RangeError,
    );
    assert.throws(
      () => buildSingleSourceBomRows([{ partId: 'bad', name: 'Bad', unitMassG: Number.NaN }], 'flat'),
      RangeError,
    );
    assert.throws(
      () => buildSingleSourceBomRows([{ partId: '  ', name: 'Empty', unitMassG: 1 }], 'flat'),
      RangeError,
    );

    const pairs = filterValidInterferencePairs([
      { partA: 'a', partB: 'a' },
      { partA: ' ', partB: 'b' },
      { partA: 'a', partB: 'b' },
      { partA: 'b', partB: 'a' },
    ]);
    assert.equal(pairs.length, 1);
    assert.deepEqual(pairs[0], { partA: 'a', partB: 'b' });
  });

  it('delegates EN/KO labels to split domain assemble.json with 100% parity and clears stale error toasts (#745)', () => {
    const enRaw = readFileSync(enAssemblePath, 'utf8');
    const koRaw = readFileSync(koAssemblePath, 'utf8');
    assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40 * 1024);
    assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40 * 1024);

    const enJson = JSON.parse(enRaw) as Record<string, string>;
    const koJson = JSON.parse(koRaw) as Record<string, string>;
    assert.deepEqual(Object.keys(enJson).sort(), Object.keys(koJson).sort());
    assert.deepEqual(
      Object.keys(ASSEMBLY_WORKSPACE_PENDING_KEYS.en).sort(),
      Object.keys(ASSEMBLY_WORKSPACE_PENDING_KEYS.ko).sort(),
    );

    assert.equal(getAssemblyLabel('assemble.panel.exportStepAp242', 'ko'), 'STEP AP242 내보내기');
    assert.equal(getAssemblyLabel('assemble.inContext.finish', 'ko'), '완료');
    assert.equal(getAssemblyLabel('assemble.inContext.cancel', 'en'), 'Cancel');
    assert.equal(shouldClearErrorToastOnContextChange('mate', 'bom'), true);
    assert.equal(shouldClearErrorToastOnContextChange('mate', 'mate'), false);
  });

  it('evaluates DOF ratio relations, rejects non-finite inputs, and preserves poses in As-Built records (#755)', () => {
    assert.equal(
      evaluateDofRelation({ id: 'r1', driverJointId: 'j1', drivenJointId: 'j2', ratio: -2, offset: 10 }, 15),
      -20,
    );
    assert.throws(
      () => evaluateDofRelation({ id: 'r1', driverJointId: 'j1', drivenJointId: 'j2', ratio: -2, offset: Number.NaN }, 15),
      RangeError,
    );
    assert.throws(
      () => evaluateDofRelation({ id: 'r1', driverJointId: 'j1', drivenJointId: 'j2', ratio: Number.POSITIVE_INFINITY }, 15),
      RangeError,
    );
    assert.throws(
      () => evaluateDofRelation({ id: 'r1', driverJointId: 'j1', drivenJointId: 'j2', ratio: 1 }, Number.NaN),
      RangeError,
    );

    const asBuilt = createAsBuiltMateRecord('ab1', 'base', 'link1', 'revolute', [1, 0, 0, 12]);
    assert.equal(asBuilt.preservesPose, true);
    assert.deepEqual(asBuilt.capturedTransform, [1, 0, 0, 12]);
    assert.throws(
      () => createAsBuiltMateRecord('ab2', 'link1', 'link1', 'fastened', [1, 0, 0, 0]),
      RangeError,
    );
    assert.throws(
      () => createAsBuiltMateRecord('ab3', 'base', 'link1', 'fastened', [1, Number.NaN, 0, 0]),
      RangeError,
    );
  });
});
