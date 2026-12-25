import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, type SketchNode } from '@barocss/cad-model/doc';
import { sketchShapes, withIds, xyPlane, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { captureAuthoredSketchSource, restoreAuthoredSketchSource } from '../src/sketch/authoredSketchSource';
import { deleteSketchSelection } from '../src/sketch/deleteSketchSelection';
import {
  createDraftHistory,
  draftHistoryState,
  isSelectionOnlySketchChange,
  restoreDraftHistory,
} from '../src/sketch/draftHistory';
import { applyShapesToSketch, getSketchShapes } from '../src/sketch/sketch2dTransformCore';
import {
  createAssociativeCircularPatternOnSketch,
  createAssociativeLinearPatternOnSketch,
  deleteSketchAssociativePattern,
  explodeSketchAssociativePattern,
  syncSketchAssociativePatterns,
  updateSketchAssociativePattern,
} from '../src/sketch/sketchPattern2d';
import { clearProfileIdentity, prepareClearedProfile } from '../src/sketch/clearedProfileIdentity';
import {
  createSketchModePaletteCommands,
  parametricProfileKindForCommandId,
  SKETCH_PATTERN_2D_COMMAND_ID,
} from '../src/app/sketchPaletteCommands';
import {
  createDefaultParametricProfileDraft,
  evaluateParametricProfileDraft,
  insertParametricProfileIntoSketch,
  sanitizeParametricProfileError,
} from '../src/sketch/sketchParametricProfiles';
import { resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';

function makeBaseSketch(shapes: readonly SketchShape[]): SketchState {
  const base: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: null,
    done: [],
  };
  return applyShapesToSketch(base, shapes, shapes.length - 1);
}

test('associative linear pattern creates SketchPatternGroup and auto-syncs when source bolt hole resizes Ø6 -> Ø10', () => {
  const hole: SketchShape = { kind: 'circle', c: [10, 10], r: 3 };
  const initial = makeBaseSketch([hole]);

  const created = createAssociativeLinearPatternOnSketch(initial, {
    targetIndices: [0],
    countX: 3,
    spacingX: 20,
    countY: 2,
    spacingY: 15,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  assert.equal(created.sketch.patterns?.length, 1);
  const group = created.sketch.patterns![0]!;
  assert.equal(group.kind, 'linear');
  if (group.kind !== 'linear') return;
  assert.equal(group.count1, 3);
  assert.equal(group.count2, 2);
  assert.equal(group.spacing1, 20);
  assert.equal(group.spacing2, 15);
  assert.equal(created.addedIndices.length, 5);

  const allShapes = getSketchShapes(created.sketch);
  assert.equal(allShapes.length, 6);
  for (const sh of allShapes) {
    assert.equal(sh.kind, 'circle');
    if (sh.kind === 'circle') assert.equal(sh.r, 3);
  }

  // Edit source circle radius 3 -> 5 (Ø6 -> Ø10) and sync
  const editedShapes = allShapes.map((sh, i) =>
    i === 0 && sh.kind === 'circle' ? { ...sh, r: 5 } : sh,
  );
  const editedDraft = {
    ...applyShapesToSketch(created.sketch, editedShapes, 0),
    patterns: created.sketch.patterns,
  };
  const synced = syncSketchAssociativePatterns(editedDraft);
  const syncedShapes = getSketchShapes(synced);
  assert.equal(syncedShapes.length, 6);
  for (const sh of syncedShapes) {
    assert.equal(sh.kind, 'circle');
    if (sh.kind === 'circle') assert.equal(sh.r, 5);
  }
  // Last grid instance at (10 + 2*20, 10 + 1*15) = (50, 25)
  const last = syncedShapes[syncedShapes.length - 1]!;
  assert.equal(last.kind, 'circle');
  if (last.kind === 'circle') {
    assert.ok(Math.abs(last.c[0] - 50) < 1e-6);
    assert.ok(Math.abs(last.c[1] - 25) < 1e-6);
  }
});

test('associative circular pattern supports count, angle, center, and rotateInstances updates', () => {
  const slot: SketchShape = { kind: 'slot', a: [20, 0], b: [30, 0], r: 2.5 };
  const initial = makeBaseSketch([slot]);

  const created = createAssociativeCircularPatternOnSketch(initial, {
    targetIndices: [0],
    center: [0, 0],
    count: 6,
    totalAngleDeg: 360,
    rotateInstances: true,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  assert.equal(getSketchShapes(created.sketch).length, 6);
  assert.equal(created.sketch.patterns?.length, 1);

  const updated = updateSketchAssociativePattern(created.sketch, created.patternId, {
    count: 8,
    totalAngleDeg: 360,
    center: [5, 5],
    rotateInstances: false,
  });
  assert.equal(updated.ok, true);
  if (!updated.ok) return;

  assert.equal(getSketchShapes(updated.sketch).length, 8);
  const pat = updated.sketch.patterns![0]!;
  assert.equal(pat.kind, 'circular');
  if (pat.kind !== 'circular') return;
  assert.equal(pat.count, 8);
  assert.deepEqual(pat.center, [5, 5]);
  assert.equal(pat.rotateInstances, false);
});

test('explode keeps generated shapes independent; delete removes generated instances and keeps source', () => {
  const hole: SketchShape = { kind: 'circle', c: [0, 0], r: 4 };
  const initial = makeBaseSketch([hole]);
  const created = createAssociativeLinearPatternOnSketch(initial, {
    targetIndices: [0],
    countX: 4,
    spacingX: 12,
    countY: 1,
    spacingY: 0,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  // Explode
  const exploded = explodeSketchAssociativePattern(created.sketch, created.patternId);
  assert.equal(exploded.ok, true);
  assert.equal(exploded.sketch.patterns, undefined);
  assert.equal(getSketchShapes(exploded.sketch).length, 4);

  // Editing source after explode no longer changes other circles
  const explodedShapes = getSketchShapes(exploded.sketch).map((sh, i) =>
    i === 0 && sh.kind === 'circle' ? { ...sh, r: 9 } : sh,
  );
  const afterEdit = syncSketchAssociativePatterns(applyShapesToSketch(exploded.sketch, explodedShapes, 0));
  const radii = getSketchShapes(afterEdit).map(sh => (sh.kind === 'circle' ? sh.r : -1));
  assert.deepEqual(radii, [9, 4, 4, 4]);

  // Delete pattern (deleteInstances = true) removes generated shapes, keeps source
  const deleted = deleteSketchAssociativePattern(created.sketch, created.patternId, true);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.sketch.patterns, undefined);
  const remaining = getSketchShapes(deleted.sketch);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]!.kind, 'circle');
  if (remaining[0]!.kind === 'circle') assert.equal(remaining[0]!.r, 4);

  // Deleting source shape via deleteSketchSelection prunes pattern & orphaned instances
  const delSrc = deleteSketchSelection(created.sketch, { selectedShapeIndices: [0] });
  assert.equal(delSrc.changed, true);
  assert.equal(delSrc.next.patterns, undefined);
  assert.equal(getSketchShapes(delSrc.next).length, 0);
});

test('3-step Undo/Redo round-trip on draftHistory restores patterns and synced shapes cleanly', () => {
  const doc = emptyDoc();
  const history = createDraftHistory();
  const s0 = makeBaseSketch([{ kind: 'circle', c: [0, 0], r: 3 }]);

  // Step 1: Create 3x2 linear pattern
  const created = createAssociativeLinearPatternOnSketch(s0, {
    targetIndices: [0],
    countX: 3,
    spacingX: 15,
    countY: 2,
    spacingY: 15,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const s1 = created.sketch;
  assert.equal(isSelectionOnlySketchChange(s0, s1), false);
  history.push(draftHistoryState(doc, s0), draftHistoryState(doc, s1));

  // Step 2: Resize source hole r=3 -> r=5 and auto-sync
  const s2Raw = {
    ...applyShapesToSketch(
      s1,
      getSketchShapes(s1).map((sh, i) => (i === 0 && sh.kind === 'circle' ? { ...sh, r: 5 } : sh)),
      0,
    ),
    patterns: s1.patterns,
  };
  const s2 = syncSketchAssociativePatterns(s2Raw);
  assert.equal(isSelectionOnlySketchChange(s1, s2), false);
  history.push(draftHistoryState(doc, s1), draftHistoryState(doc, s2));

  // Step 3: Update pattern 3x2 -> 4x2
  const updated = updateSketchAssociativePattern(s2, created.patternId, { count1: 4, spacing1: 20 });
  assert.equal(updated.ok, true);
  if (!updated.ok) return;
  const s3 = updated.sketch;
  assert.equal(isSelectionOnlySketchChange(s2, s3), false);
  history.push(draftHistoryState(doc, s2), draftHistoryState(doc, s3));

  assert.equal(getSketchShapes(s3).length, 8);

  // Undo 3 -> 2
  const u2 = history.undo(draftHistoryState(doc, s3));
  assert.ok(u2);
  const r2 = restoreDraftHistory(s3, u2);
  assert.equal(getSketchShapes(r2).length, 6);
  assert.equal(r2.patterns?.[0]?.kind, 'linear');
  if (r2.patterns?.[0]?.kind === 'linear') assert.equal(r2.patterns[0].count1, 3);
  assert.ok(getSketchShapes(r2).every(sh => sh.kind === 'circle' && sh.r === 5));

  // Undo 2 -> 1
  const u1 = history.undo(draftHistoryState(doc, r2));
  assert.ok(u1);
  const r1 = restoreDraftHistory(r2, u1);
  assert.equal(getSketchShapes(r1).length, 6);
  assert.ok(getSketchShapes(r1).every(sh => sh.kind === 'circle' && sh.r === 3));

  // Undo 1 -> 0
  const u0 = history.undo(draftHistoryState(doc, r1));
  assert.ok(u0);
  const r0 = restoreDraftHistory(r1, u0);
  assert.equal(getSketchShapes(r0).length, 1);
  assert.equal(r0.patterns, undefined);

  // Redo 0 -> 1 -> 2 -> 3
  const f1 = history.redo(draftHistoryState(doc, r0));
  assert.ok(f1);
  const rf1 = restoreDraftHistory(r0, f1);
  assert.equal(getSketchShapes(rf1).length, 6);
  assert.equal(rf1.patterns?.length, 1);

  const f2 = history.redo(draftHistoryState(doc, rf1));
  assert.ok(f2);
  const rf2 = restoreDraftHistory(rf1, f2);
  assert.ok(getSketchShapes(rf2).every(sh => sh.kind === 'circle' && sh.r === 5));

  const f3 = history.redo(draftHistoryState(doc, rf2));
  assert.ok(f3);
  const rf3 = restoreDraftHistory(rf2, f3);
  assert.equal(getSketchShapes(rf3).length, 8);
  if (rf3.patterns?.[0]?.kind === 'linear') {
    assert.equal(rf3.patterns[0].count1, 4);
    assert.equal(rf3.patterns[0].spacing1, 20);
  }
});

test('Finish & Re-Enter Sketch Edit persists SketchNode.patterns and preserves live source sync', () => {
  const hole: SketchShape = { kind: 'circle', c: [25, 0], r: 3 };
  const initial = makeBaseSketch([hole]);
  const created = createAssociativeCircularPatternOnSketch(initial, {
    targetIndices: [0],
    center: [0, 0],
    count: 6,
    totalAngleDeg: 360,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  // Simulate Finish serialization (mirrors useSketchActions.finishSketch)
  const shapes = withIds(getSketchShapes(created.sketch));
  const smart = resolveSmartAutoRegionProfile(shapes, {}, { allowNested: true });
  assert.equal(smart.ok, true);
  if (!smart.ok) return;

  const authoredSource = captureAuthoredSketchSource(shapes, smart.node, {
    autoResolvedOverlap: smart.autoResolvedOverlap,
    hasAssociativePatterns: Boolean(created.sketch.patterns?.length),
  });
  assert.ok(authoredSource, 'authoredSource must be captured for associative patterned sketch');

  const persistedNode = {
    ...smart.node,
    patterns: [...created.sketch.patterns!],
    authoredSource,
  } as SketchNode;
  assert.equal(persistedNode.patterns?.length, 1);

  // Simulate Re-Enter Sketch Edit (mirrors useSketchActions.editSketch)
  const reopened = sketchShapes(persistedNode, {});
  const authoredRestored = restoreAuthoredSketchSource(persistedNode, {
    shape: reopened.shape,
    done: reopened.done,
  });
  assert.equal(authoredRestored.restored, true);

  const reopenedDraft: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: authoredRestored.shape,
    done: authoredRestored.done,
    editNode: 0,
    patterns: persistedNode.patterns ? [...persistedNode.patterns] : undefined,
  };
  assert.equal(reopenedDraft.patterns?.length, 1);
  assert.equal(getSketchShapes(reopenedDraft).length, 6);

  // Edit source circle radius 3 -> 6 after re-entry and verify auto-sync still works!
  const sourceId = reopenedDraft.patterns![0]!.sourceShapeIds[0]!;
  const afterReentryShapes = getSketchShapes(reopenedDraft).map(sh =>
    sh.ids?.[0] === sourceId && sh.kind === 'circle' ? { ...sh, r: 6 } : sh,
  );
  const editedAfterReentry = {
    ...applyShapesToSketch(reopenedDraft, afterReentryShapes, 0),
    patterns: reopenedDraft.patterns,
  };
  const syncedAfterReentry = syncSketchAssociativePatterns(editedAfterReentry);
  const finalShapes = getSketchShapes(syncedAfterReentry);
  assert.equal(finalShapes.length, 6);
  assert.ok(finalShapes.every(sh => sh.kind === 'circle' && sh.r === 6));
});

test('#1892: Clear All removes orphan patterns and pattern side IDs so Involute Gear finishes cleanly', () => {
  const hole: SketchShape = { kind: 'circle', c: [10, 10], r: 3 };
  const initial = makeBaseSketch([hole]);
  const created = createAssociativeLinearPatternOnSketch(initial, {
    targetIndices: [0],
    countX: 2,
    spacingX: 20,
    countY: 1,
    spacingY: 15,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.sketch.patterns?.length, 1);

  // Clear All must wipe orphan patterns and exclude pat_* generated IDs from clearedSideIds
  const cleared = clearProfileIdentity(created.sketch);
  assert.equal(cleared.patterns, undefined);
  assert.equal(cleared.shape, null);
  assert.deepEqual(cleared.done, []);
  assert.ok(!(cleared.clearedSideIds ?? []).some(id => id.startsWith('pat_')));

  // Inserting a 2D Involute Gear after Clear All must pass prepareClearedProfile without throwing
  const gearDraft = createDefaultParametricProfileDraft('involute-gear');
  const gearEval = evaluateParametricProfileDraft(gearDraft);
  assert.equal(gearEval.ok, true);
  if (!gearEval.ok) return;
  const inserted = insertParametricProfileIntoSketch(cleared, gearEval.result.spec);
  assert.equal(inserted.ok, true);
  if (!inserted.ok) return;

  const prepared = prepareClearedProfile(inserted.nextSketch);
  assert.ok(getSketchShapes(prepared).length >= 1);

  // Creating a new associative pattern after Clear All must also pass prepareClearedProfile
  const postClearCircle = makeBaseSketch([{ kind: 'circle', c: [0, 0], r: 4 }]);
  const postClearWithCleared: SketchState = { ...postClearCircle, clearedSideIds: cleared.clearedSideIds };
  const repatterned = createAssociativeLinearPatternOnSketch(postClearWithCleared, {
    targetIndices: [0],
    countX: 2,
    spacingX: 15,
    countY: 1,
    spacingY: 15,
  });
  assert.equal(repatterned.ok, true);
  if (!repatterned.ok) return;
  assert.doesNotThrow(() => prepareClearedProfile(repatterned.sketch));
});

test('#1892: Sketch Mode Command Palette registers 2D Pattern and all 4 standard 2D profiles + sanitizes [VALUE] errors', () => {
  assert.equal(createSketchModePaletteCommands('ko', false).length, 0);
  const koCmds = createSketchModePaletteCommands('ko', true);
  assert.equal(koCmds.length, 5);
  assert.ok(koCmds.some(c => c.id === SKETCH_PATTERN_2D_COMMAND_ID && c.label === '2D 패턴'));
  assert.ok(koCmds.some(c => parametricProfileKindForCommandId(c.id) === 'involute-gear' && c.label === '2D 인벌류트 기어'));
  assert.ok(koCmds.some(c => parametricProfileKindForCommandId(c.id) === 'bolt-circle'));
  assert.ok(koCmds.some(c => parametricProfileKindForCommandId(c.id) === 'keyway-shaft'));
  assert.ok(koCmds.some(c => parametricProfileKindForCommandId(c.id) === 'hex-nut'));

  assert.equal(sanitizeParametricProfileError('[VALUE] Involute gear: bore too large'), 'Involute gear: bore too large');
  const badGear = evaluateParametricProfileDraft({
    ...createDefaultParametricProfileDraft('involute-gear'),
    module: '2',
    teeth: '12',
    boreDiameter: '40',
  });
  assert.equal(badGear.ok, false);
  if (!badGear.ok) {
    assert.ok(!badGear.error.includes('[VALUE]'), `raw [VALUE] leaked: ${badGear.error}`);
  }
});
