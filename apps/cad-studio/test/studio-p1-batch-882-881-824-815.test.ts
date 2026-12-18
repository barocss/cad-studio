import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

test('#882: detects buried boss footprint overlap and surfaces mated-pair exclusion reason', () => {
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

  const excluded = detectBuriedFootprintOverlap({
    partA: 'bracket_base',
    partB: 'screw_boss_m2',
    boundsA: plate,
    boundsB: buriedBoss,
    matedPairExcluded: true,
  });
  assert.equal(excluded.status, 'excluded');
  assert.equal(excluded.exclusionReason, 'mated-pair-excluded');

  const clear = detectBuriedFootprintOverlap({
    partA: 'bracket_base',
    partB: 'screw_boss_m2',
    boundsA: plate,
    boundsB: { min: [27, 11, 8], max: [37, 21, 18] },
  });
  assert.equal(clear.status, 'clear');
  assert.equal(clear.overlapVolumeMm3, 0);
});

test('#881: filters phantom self-conflict mate IDs from refusal diagnostics', () => {
  const filtered = filterExistingMateConflicts(
    'Coincident 2',
    ['Concentric 1'],
    [{ mateId: 'Coincident 2', reason: '90 deg normal mismatch' }],
  );
  assert.equal(filtered.hasSelfConflictFiltered, true);
  assert.equal(filtered.conflicts.length, 0);
  assert.doesNotMatch(filtered.message, /Coincident 2/);

  const realConflict = filterExistingMateConflicts(
    'Coincident 2',
    ['Concentric 1'],
    [{ mateId: 'Concentric 1', reason: 'axis locked' }],
  );
  assert.equal(realConflict.hasSelfConflictFiltered, false);
  assert.equal(realConflict.conflicts.length, 1);
  assert.match(realConflict.message, /Concentric 1/);
});

test('#824: library part insert creates placed instance eligible for mate creation', () => {
  assert.equal(canEnterMateCreation([{ kind: 'body' }]).canEnter, false);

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
});

test('#815: manages CAM operation list ordering, toggling, tool assignment, and timeline segments', () => {
  const ops: CamOperationEntry[] = [
    { id: 'op_rough', kind: 'roughing', name: 'Roughing', toolId: 't_end6', stepdownMm: 2, stepoverMm: 3, enabled: true, estimatedSeconds: 60 },
    { id: 'op_drill', kind: 'drill', name: 'Drill', toolId: 't_drill4', stepdownMm: 5, stepoverMm: 0, enabled: true, estimatedSeconds: 20 },
    { id: 'op_finish', kind: 'finishing', name: 'Finishing', toolId: 't_ball3', stepdownMm: 0.5, stepoverMm: 0.5, enabled: true, estimatedSeconds: 20 },
  ];

  const toggled = toggleCamOperation(ops, 'op_drill');
  assert.equal(toggled[1].enabled, false);

  const reordered = reorderCamOperation(ops, 2, 0);
  assert.equal(reordered[0].id, 'op_finish');

  const retooled = assignCamOperationTool(ops, 'op_rough', 't_end8');
  assert.equal(retooled[0].toolId, 't_end8');

  const segments = buildCamTimelineSegments(toggled);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].operationId, 'op_rough');
  assert.equal(segments[0].startRatio, 0);
  assert.equal(segments[0].endRatio, 0.75);
  assert.equal(segments[1].operationId, 'op_finish');
  assert.equal(segments[1].endRatio, 1);
});

test('EN/KO mfg-export & diagnostics parity and live UI wiring (#882, #881, #824, #815)', () => {
  const studioRoot = resolve(import.meta.dirname, '..');
  for (const domain of ['mfg-export.json', 'diagnostics.json']) {
    const en = JSON.parse(readFileSync(resolve(studioRoot, `src/i18n/locales/en/${domain}`), 'utf8')) as Record<string, string>;
    const ko = JSON.parse(readFileSync(resolve(studioRoot, `src/i18n/locales/ko/${domain}`), 'utf8')) as Record<string, string>;
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort(), `Parity mismatch in ${domain}`);
  }

  const camCard = readFileSync(resolve(studioRoot, 'src/ui/CamOperationListCard.tsx'), 'utf8');
  const mfgPanel = readFileSync(resolve(studioRoot, 'src/ui/ManufactureWorkspacePanel.tsx'), 'utf8');
  const matePanel = readFileSync(resolve(studioRoot, 'src/ui/MatePanel.tsx'), 'utf8');
  assert.match(camCard, /buildCamTimelineSegments/);
  assert.match(camCard, /assignCamOperationTool/);
  assert.match(mfgPanel, /CamOperationListCard/);
  assert.match(matePanel, /filterExistingMateConflicts/);
  assert.match(matePanel, /detectBuriedFootprintOverlap/);
  assert.match(matePanel, /canEnterMateCreation/);
});
