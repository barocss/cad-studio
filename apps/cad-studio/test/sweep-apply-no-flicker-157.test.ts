import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { emptyDoc, prefixDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, evaluationKey } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { createEvaluationEvidence } from '../src/state/evaluationEvidence';
import {
  assessSweepLawCompatibility,
  buildStandaloneSweepDocument,
  listClosedProfileSketchOptions,
  measureSquareProfileSketch,
  updateOpenPathSweepSection,
} from '../src/sketch/openPathSweepBridge';
import { translateNoticeText } from '../src/i18n/fieldsRibbonI18n';
import { withNode } from '@barocss/cad-model/doc';

test('#157: evaluationEvidence.peekHandoff & matchesHandoff support zero-flicker atomic pre-evaluated handoff', () => {
  const ev = createEvaluationEvidence();
  const base = emptyDoc();
  const built = buildStandaloneSweepDocument(
    base,
    xyPlane(),
    [{ kind: 'rectangle', a: [-20, -20], b: [20, 20] }],
    { profileKind: 'circle', diameterMm: 8, wallMm: 0, widthMm: 8, heightMm: 6 },
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;

  const updated = updateOpenPathSweepSection(built.nextDoc, built.sweepNodeIndex, {
    profileKind: 'rectangle',
    widthMm: 6,
    heightMm: 6,
    twistDeg: 90,
    scaleFactor: 0.6,
    frameLawMode: 'fixed',
  });
  assert.equal(updated.ok, true);
  if (!updated.ok) return;

  const evaluated = evaluateDoc(updated.nextDoc);
  assert.equal(evaluated.ok, true);
  if (!evaluated.ok) return;

  const key = evaluationKey(prefixDoc(updated.nextDoc, updated.nextDoc.nodes.length));
  assert.equal(ev.matchesHandoff(updated.nextDoc, key), false);
  assert.equal(ev.peekHandoff(), null);

  ev.accept(42, updated.nextDoc, key, evaluated);
  assert.equal(ev.matchesHandoff(updated.nextDoc, key), true, 'matchesHandoff must be true immediately after accept');
  assert.equal(ev.matchesHandoff(built.nextDoc, key), false, 'matchesHandoff must reject mismatched doc identity');
  assert.ok(ev.peekHandoff(), 'peekHandoff must not clear staged handoff');
  assert.equal(ev.matchesHandoff(updated.nextDoc, key), true, 'peekHandoff must preserve handoff for effect consumption');

  const taken = ev.takeHandoff();
  assert.equal(taken?.result, evaluated);
  assert.equal(ev.matchesHandoff(updated.nextDoc, key), false, 'takeHandoff clears staged handoff once consumed');
});

test('#157: StudioInspectorColumn uses stable OpenPathSweepCard key (no unmount/remount on property updates) and editOpenPathSweepSection uses whole = false', () => {
  const inspectorSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/controllers/StudioInspectorColumn.tsx'),
    'utf8',
  );
  assert.ok(
    inspectorSrc.includes('key={`live-sweep-${sweepIndex}`}'),
    'Live OpenPathSweepCard must use stable key `live-sweep-${sweepIndex}`',
  );
  assert.equal(
    inspectorSrc.includes('live-sweep-${sweepIndex}-${meta.profileKind}'),
    false,
    'Live OpenPathSweepCard must NOT embed volatile property values in React key',
  );

  const controllerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/controllers/useStudioSessionController.ts'),
    'utf8',
  );
  const editFnStart = controllerSrc.indexOf('const editOpenPathSweepSection = useCallback(');
  const detachFnStart = controllerSrc.indexOf('const detachOpenPathSweep = useCallback(');
  const afterDetach = controllerSrc.indexOf('useEffect(() => {', detachFnStart);
  assert.ok(editFnStart > 0 && detachFnStart > editFnStart && afterDetach > detachFnStart);

  const editFnBody = controllerSrc.slice(editFnStart, detachFnStart);
  const detachFnBody = controllerSrc.slice(detachFnStart, afterDetach);

  assert.ok(
    editFnBody.includes('commit(res.nextDoc, true, false, true)')
      || editFnBody.includes('commitRef.current(res.nextDoc, true, false, true)'),
    'editOpenPathSweepSection must commit with whole = false',
  );
  assert.equal(
    editFnBody.includes('commit(res.nextDoc, true, true, true)'),
    false,
    'editOpenPathSweepSection must NOT commit with whole = true',
  );
  assert.ok(
    editFnBody.includes('const wasEditingSweep = editNodeNow.current === sweepIndex;')
      && editFnBody.includes('if (wasEditingSweep) setEditNode(sweepIndex);'),
    'editOpenPathSweepSection must preserve selection vs editNode surface instead of force-flipping',
  );
  assert.ok(
    detachFnBody.includes('commit(res.nextDoc, true, false, true)'),
    'detachOpenPathSweep must commit with whole = false',
  );
  assert.ok(
    detachFnBody.includes('if (wasEditingSweep) setEditNode(sweepIndex);'),
    'detachOpenPathSweep must preserve selection vs editNode surface',
  );
});

test('#1494: Sweep Safe Limit pre-commit rejects scale<=0 and |twist|>180, skips no-op Undo commits, recognizes square sketches, and localizes clearance errors', () => {
  // 1. Safe Limit rejection for scale=0, scale=-1, twist=3600
  assert.equal(
    assessSweepLawCompatibility({
      isClosedPath: false, profileKind: 'rectangle', widthMm: 8, heightMm: 8, wallMm: 0,
      twistDeg: 0, scaleFactor: 0, frameLawMode: 'auto',
    }).ok,
    false,
  );
  assert.equal(
    assessSweepLawCompatibility({
      isClosedPath: false, profileKind: 'rectangle', widthMm: 8, heightMm: 8, wallMm: 0,
      twistDeg: 0, scaleFactor: -1, frameLawMode: 'auto',
    }).ok,
    false,
  );
  assert.equal(
    assessSweepLawCompatibility({
      isClosedPath: false, profileKind: 'rectangle', widthMm: 8, heightMm: 8, wallMm: 0,
      twistDeg: 3600, scaleFactor: 1, frameLawMode: 'auto',
    }).ok,
    false,
  );

  // 2. Square existing sketch parity (8x8 Sketch 1 passes without forcing 'match square')
  const docWithSquare = withNode(emptyDoc(), {
    kind: 'sketch',
    plane: xyPlane(),
    profile: 'rectangle',
    min: [-4, -4],
    max: [4, 4],
  });
  assert.equal(measureSquareProfileSketch(docWithSquare.nodes[0]), 8);
  const opts = listClosedProfileSketchOptions(docWithSquare);
  assert.equal(opts.length, 1);
  assert.equal(opts[0]?.squareSideMm, 8);
  const squareCompat = assessSweepLawCompatibility({
    isClosedPath: false,
    profileKind: 'existing-sketch',
    widthMm: 8,
    heightMm: 6,
    wallMm: 0,
    twistDeg: 180,
    scaleFactor: 0.5,
    frameLawMode: 'auto',
    existingSketchSquareSideMm: opts[0]?.squareSideMm,
  });
  assert.equal(squareCompat.ok, true, 'already-square 8x8 existing sketch must allow Twist/Scale');

  // 3. No-op updateOpenPathSweepSection returns unchanged:true so Undo stack is not polluted
  const built = buildStandaloneSweepDocument(
    emptyDoc(),
    xyPlane(),
    [{ kind: 'polygon', closed: false, points: [[0, 0], [0, 33.8]] }],
    { profileKind: 'rectangle', diameterMm: 8, wallMm: 0, widthMm: 8, heightMm: 8, twistDeg: 180, scaleFactor: 0.5 },
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const noop = updateOpenPathSweepSection(built.nextDoc, built.sweepNodeIndex, {
    profileKind: 'rectangle',
    widthMm: 8,
    heightMm: 8,
    twistDeg: 180,
    scaleFactor: 0.5,
  });
  assert.equal(noop.ok, true);
  if (noop.ok) {
    assert.equal(noop.unchanged, true, 'identical Sweep parameters must be flagged unchanged to avoid no-op Undo entries');
    assert.equal(noop.nextDoc, built.nextDoc);
  }

  // 4. OpenPathSweepCard validates Twist/Scale before submitting (no silent clamp/reset)
  const cardSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/OpenPathSweepCard.tsx'), 'utf8');
  assert.match(cardSrc, /Math\.abs\(requestedTwist\)\s*>\s*180/);
  assert.match(cardSrc, /requestedScale\s*<\s*0\.1\s*\|\|\s*requestedScale\s*>\s*5/);

  // 5. KO localization for Sweep clearance error
  const koClearanceTitle = translateNoticeText('ko', 'The Sweep section needs more clearance');
  const koClearanceHint = translateNoticeText('ko', 'Use a smaller section, a gentler bend, or more separation between turns.');
  assert.match(koClearanceTitle, /스윕 단면/);
  assert.match(koClearanceHint, /단면|여유|간섭/);
});
