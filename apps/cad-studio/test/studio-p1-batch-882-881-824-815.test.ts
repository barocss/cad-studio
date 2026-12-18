import test from 'node:test';
import assert from 'node:assert/strict';
import { detectBuriedFootprintOverlap } from '../src/assembly/buriedOverlapCheck';
import { filterExistingMateConflicts } from '../src/assembly/mateConflictFilter';
import {
  canEnterMateCreation,
  createLibraryPartInstance,
} from '../src/assembly/libraryInsertInstance';
import {
  assignCamOperationTool,
  buildCamTimelineSegments,
  reorderCamOperation,
  toggleCamOperation,
  type CamOperationEntry,
} from '../src/cam/camOperationList';

test('#882: detects buried boss footprint overlap, surfaces exclusion reason, and rejects invalid bounds', () => {
  const plate = { min: [0, 0, 0] as const, max: [64, 32, 8] as const };
  const buriedBoss = { min: [27, 11, 4] as const, max: [37, 21, 14] as const };
  const finding = detectBuriedFootprintOverlap({
    partA: 'bracket_base',
    partB: 'screw_boss_m2',
    boundsA: plate,
    boundsB: buriedBoss,
    holeClearanceMm: 1.8,
  });
  assert.equal(finding.status, 'buried-overlap');
  assert.equal(finding.overlapVolumeMm3, 400);
  assert.equal(finding.messageKey, 'assembly.buriedOverlap.detected');

  const excluded = detectBuriedFootprintOverlap({
    partA: 'bracket_base',
    partB: 'screw_boss_m2',
    boundsA: plate,
    boundsB: buriedBoss,
    matedPairExcluded: true,
  });
  assert.equal(excluded.status, 'excluded');
  assert.equal(excluded.exclusionReason, 'mated-pair-excluded');
  assert.equal(excluded.messageKey, 'assembly.buriedOverlap.excluded');

  const clear = detectBuriedFootprintOverlap({
    partA: 'bracket_base',
    partB: 'screw_boss_m2',
    boundsA: plate,
    boundsB: { min: [27, 11, 8], max: [37, 21, 18] },
  });
  assert.equal(clear.status, 'clear');
  assert.equal(clear.overlapVolumeMm3, 0);
  assert.equal(clear.messageKey, 'assembly.buriedOverlap.clear');

  assert.throws(
    () =>
      detectBuriedFootprintOverlap({
        partA: 'bracket_base',
        partB: 'screw_boss_m2',
        boundsA: { min: [10, 0, 0], max: [0, 10, 10] },
        boundsB: plate,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      detectBuriedFootprintOverlap({
        partA: 'bracket_base',
        partB: 'screw_boss_m2',
        boundsA: plate,
        boundsB: plate,
        holeClearanceMm: -0.5,
      }),
    RangeError,
  );
});

test('#881: filters phantom self-conflict mate IDs and returns structured i18n keys', () => {
  const filtered = filterExistingMateConflicts(
    'Coincident 2',
    ['Concentric 1'],
    [{ mateId: 'Coincident 2', reason: '90 deg normal mismatch' }],
  );
  assert.equal(filtered.hasSelfConflictFiltered, true);
  assert.equal(filtered.conflicts.length, 0);
  assert.equal(filtered.messageKey, 'mate.conflict.noExistingConflict');
  assert.doesNotMatch(filtered.message, /Coincident 2/);

  const realConflict = filterExistingMateConflicts(
    'Coincident 2',
    ['Concentric 1'],
    [{ mateId: 'Concentric 1', reason: 'axis locked' }],
  );
  assert.equal(realConflict.hasSelfConflictFiltered, false);
  assert.equal(realConflict.conflicts.length, 1);
  assert.equal(realConflict.messageKey, 'mate.conflict.existingConflicts');
  assert.match(realConflict.message, /Concentric 1/);
});

test('#824: library part insert creates mate-ready instance and rejects invalid inputs', () => {
  const blocked = canEnterMateCreation([{ kind: 'body' }]);
  assert.equal(blocked.canEnter, false);
  assert.equal(blocked.messageKey, 'library.insert.noPlacedInstances');

  const inst = createLibraryPartInstance(
    { id: 'angle-bracket-20', name: 'Angle bracket 20', position: [40, 0, 0] },
    'inst_1',
  );
  assert.equal(inst.kind, 'instance');
  assert.equal(inst.instanceId, 'inst_1');
  assert.deepEqual(inst.position, [40, 0, 0]);

  const check = canEnterMateCreation([inst]);
  assert.equal(check.canEnter, true);
  assert.equal(check.placedCount, 1);
  assert.equal(check.messageKey, 'library.insert.placedReady');

  assert.throws(
    () => createLibraryPartInstance({ id: '   ', name: 'Part' }, 'inst_2'),
    RangeError,
  );
  assert.throws(
    () => createLibraryPartInstance({ id: 'p1', name: 'Part', position: [Number.NaN, 0, 0] }, 'inst_2'),
    RangeError,
  );
});

test('#815: manages CAM operation list and throws RangeError on invalid indices, tools, or durations', () => {
  const ops: CamOperationEntry[] = [
    { id: 'op_rough', kind: 'roughing', name: 'Roughing', toolId: 't_end6', stepdownMm: 2, stepoverMm: 3, enabled: true, estimatedSeconds: 60 },
    { id: 'op_drill', kind: 'drill', name: 'Drill', toolId: 't_drill4', stepdownMm: 5, stepoverMm: 0, enabled: true, estimatedSeconds: 20 },
    { id: 'op_finish', kind: 'finishing', name: 'Finishing', toolId: 't_ball3', stepdownMm: 0.5, stepoverMm: 0.5, enabled: true, estimatedSeconds: 20 },
  ];

  const toggled = toggleCamOperation(ops, 'op_drill');
  assert.equal(toggled[1].enabled, false);

  const reordered = reorderCamOperation(ops, 2, 0);
  assert.equal(reordered[0].id, 'op_finish');
  assert.deepEqual(reorderCamOperation(ops, 1, 1).map(o => o.id), ['op_rough', 'op_drill', 'op_finish']);
  assert.throws(() => reorderCamOperation(ops, -1, 0), RangeError);
  assert.throws(() => reorderCamOperation(ops, 0, 9), RangeError);
  assert.throws(() => reorderCamOperation(ops, 0.5, 1), RangeError);

  const retooled = assignCamOperationTool(ops, 'op_rough', 't_end8');
  assert.equal(retooled[0].toolId, 't_end8');
  assert.throws(() => assignCamOperationTool(ops, 'op_rough', '   '), RangeError);

  const segments = buildCamTimelineSegments(toggled);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].operationId, 'op_rough');
  assert.equal(segments[0].startRatio, 0);
  assert.equal(segments[0].endRatio, 0.75);
  assert.equal(segments[1].operationId, 'op_finish');
  assert.equal(segments[1].endRatio, 1);

  assert.throws(
    () =>
      buildCamTimelineSegments([
        { ...ops[0], estimatedSeconds: -10 },
      ]),
    RangeError,
  );
  assert.throws(
    () =>
      buildCamTimelineSegments([
        { ...ops[0], estimatedSeconds: Number.POSITIVE_INFINITY },
      ]),
    RangeError,
  );
});
