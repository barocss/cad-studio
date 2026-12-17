import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { withParameters } from '@barocss/cad-model/engine';
import type { Mate, Problem } from '@barocss/cad-model/assembly';
import { promoteMeasuredVariable, reconcileMeasuredVariables } from '../src/app/measuredVariablePromotion';
import {
  clearPromotedMeasuredVariables,
  commitPromotedMeasuredVariable,
  getPromotedMeasuredVariables,
  recordPromotedMeasuredVariable,
  registerPromotedVariableCommitter,
} from '../src/state/promotedMeasuredVariablesStore';
import { computeInstanceDofBadge, summarizeAssemblyDof } from '../src/assembly/mateUx';
import { computeNonOverlappingInsertPosition } from '../src/app/studioPartInsertion';
import { assemblyMeasurementUxT } from '../src/i18n/assemblyMeasurementUxI18n';

function makeTestDoc(): StudioDoc {
  return {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: { other_len: 10 },
    nodes: [],
    outputs: {},
  };
}

function readStudioFile(relPath: string): string {
  const fromCwd = resolve(process.cwd(), relPath);
  if (existsSync(fromCwd)) return readFileSync(fromCwd, 'utf8');
  return readFileSync(resolve(process.cwd(), 'apps/cad-studio', relPath), 'utf8');
}

function fakeBodyWithMaxX(maxX: number) {
  return {
    mesh: {
      bounds: { min: [0, 0, 0] as [number, number, number], max: [maxX, 20, 20] as [number, number, number] },
    },
  } as unknown as Parameters<typeof computeNonOverlappingInsertPosition>[0]['bodies'][number];
}

test('#842: promoted measured variable store commits, records, and reconciles fresh -> stale status', () => {
  clearPromotedMeasuredVariables();
  let committedDoc = makeTestDoc();
  const unregister = registerPromotedVariableCommitter(nextDoc => {
    committedDoc = nextDoc;
    return true;
  });

  try {
    const promoted = promoteMeasuredVariable(committedDoc, {
      name: 'measured_gap',
      value: 12.3456,
      source: { kind: 'measurement', label: 'Distance' },
    });
    assert.equal(promoted.ok, true);
    if (!promoted.ok) return;

    assert.equal(commitPromotedMeasuredVariable(promoted.doc), true);
    recordPromotedMeasuredVariable(promoted.record);
    assert.equal(committedDoc.parameters.measured_gap, 12.3456);
    assert.equal(getPromotedMeasuredVariables().measured_gap?.status, 'fresh');

    const freshCheck = reconcileMeasuredVariables({
      doc: committedDoc,
      records: getPromotedMeasuredVariables(),
    });
    assert.equal(freshCheck.records.measured_gap?.status, 'fresh');

    // Editing another parameter changes doc revision -> promoted measurement becomes stale.
    const editedDoc = withParameters(committedDoc, { other_len: 42 });
    const staleCheck = reconcileMeasuredVariables({
      doc: editedDoc,
      records: getPromotedMeasuredVariables(),
    });
    assert.equal(staleCheck.records.measured_gap?.status, 'stale');
    assert.ok(staleCheck.staleNames.includes('measured_gap'));
  } finally {
    unregister();
    clearPromotedMeasuredVariables();
  }
});

test('#842: MeasurementInspector, useStudioMeasurementReadouts, and StudioLeftPanel wire promotion trigger', () => {
  const inspectorSrc = readStudioFile('src/ui/MeasurementInspector.tsx');
  const readoutsSrc = readStudioFile('src/app/useStudioMeasurementReadouts.tsx');
  const leftPanelSrc = readStudioFile('src/app/controllers/StudioLeftPanel.tsx');

  assert.match(inspectorSrc, /data-measure-promote-form="true"/);
  assert.match(inspectorSrc, /data-measure-promote-btn="true"/);
  assert.match(inspectorSrc, /onPromoteParameter/);
  assert.match(readoutsSrc, /promoteMeasuredVariable/);
  assert.match(readoutsSrc, /onPromoteParameter=\{handlePromoteParameter\}/);
  assert.match(leftPanelSrc, /registerPromotedVariableCommitter/);
  assert.match(leftPanelSrc, /promotedVariables=\{promotedVariables\}/);
});

test('#839: computeInstanceDofBadge and summarizeAssemblyDof expose non-negative single-source labels and conflict mates', () => {
  const instances = [
    { id: 'base_inst', grounded: true },
    { id: 'locked_inst', grounded: false },
    { id: 'free_inst', grounded: false },
    { id: 'slider_inst', grounded: false },
    { id: 'clash_inst', grounded: false },
  ];
  const freedom = {
    locked_inst: { slides: 0, turns: 0 },
    slider_inst: { slides: 1, turns: 1 },
  };
  const mates: Mate[] = [
    { id: 'm_conflict_1', kind: 'coincident', a: { part: 'base_inst', face: 'top' }, b: { part: 'clash_inst', face: 'bottom' } } as Mate,
  ];
  const problems: Problem[] = [
    { mate: 'm_conflict_1', reason: 'over-constrained' } as unknown as Problem,
  ];

  const summary = summarizeAssemblyDof(instances, freedom, problems, mates);

  assert.equal(summary.perInstance.base_inst.displayLabel, 'Fix');
  assert.equal(summary.perInstance.locked_inst.displayLabel, '0 DOF');
  assert.equal(summary.perInstance.slider_inst.displayLabel, '2 DOF');
  assert.equal(summary.perInstance.free_inst.displayLabel, '6 DOF');
  assert.equal(summary.perInstance.clash_inst.displayLabel, '!');
  assert.deepEqual(summary.perInstance.clash_inst.conflictMateIds, ['m_conflict_1']);

  // Tree displayLabel must never render negative numbers like (-2) or (-6).
  for (const badge of Object.values(summary.perInstance)) {
    assert.equal(badge.displayLabel.includes('-'), false, `Unexpected negative label: ${badge.displayLabel}`);
    assert.equal(badge.dof >= 0, true);
  }

  // Single-source totals match per-instance sum (2 + 6 = 8 DOF).
  assert.equal(summary.totalDof, 8);
  assert.equal(summary.groundedCount, 1);
  assert.equal(summary.fullCount, 1);
  assert.equal(summary.underCount, 2);
  assert.equal(summary.conflictCount, 1);
  assert.deepEqual(summary.conflictMateIds, ['m_conflict_1']);

  // Backward-compatible `.code` stays intact for legacy consumers.
  const directBadge = computeInstanceDofBadge(instances[3], freedom, problems, mates);
  assert.equal(directBadge.code, '(-2)');
  assert.equal(directBadge.displayLabel, '2 DOF');

  const outlinerSrc = readStudioFile('src/ui/OutlinerInstances.tsx');
  assert.match(outlinerSrc, /dofBadge\.displayLabel/);
  assert.match(outlinerSrc, /data-instance-dof-display=\{badgeText\}/);
  assert.match(outlinerSrc, /dofBadge\?\.conflictMateIds/);
});

test('#825: computeNonOverlappingInsertPosition avoids origin overlap for root bodies, evaluated instances, and rapid inserts', () => {
  const empty = computeNonOverlappingInsertPosition({
    bodies: [],
    instanceBodies: new Map(),
    existingInstances: [],
  });
  assert.deepEqual(empty.position, [0, 0, 0]);
  assert.equal(empty.placedBesideExisting, false);

  const besideRoot = computeNonOverlappingInsertPosition({
    bodies: [fakeBodyWithMaxX(45)],
    instanceBodies: new Map(),
    existingInstances: [],
  });
  assert.deepEqual(besideRoot.position, [65, 0, 0]);
  assert.equal(besideRoot.placedBesideExisting, true);

  const besideInstanceMesh = computeNonOverlappingInsertPosition({
    bodies: [fakeBodyWithMaxX(45)],
    instanceBodies: new Map([['inst1', { bodies: [fakeBodyWithMaxX(130)] }]]),
    existingInstances: [{ position: [65, 0, 0] }],
  });
  assert.deepEqual(besideInstanceMesh.position, [150, 0, 0]);
  assert.equal(besideInstanceMesh.placedBesideExisting, true);

  // Consecutive rapid insertion before mesh evaluation completes still clears the prior instance.
  const besideUnevaluated = computeNonOverlappingInsertPosition({
    bodies: [],
    instanceBodies: new Map(),
    existingInstances: [{ position: [0, 0, 0] }, { position: [80, 0, 0] }],
  });
  assert.equal(besideUnevaluated.position[0], 160);
  assert.equal(besideUnevaluated.placedBesideExisting, true);

  assert.match(assemblyMeasurementUxT('ko', 'partInsertPlacedHint', { name: 'Bolt', x: 160 }), /X=160 mm/);
  assert.match(assemblyMeasurementUxT('en', 'partInsertPlacedHint', { name: 'Bolt', x: 160 }), /X=160 mm/);
});
