import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { emptyDoc, prefixDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, evaluationKey } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { createEvaluationEvidence } from '../src/state/evaluationEvidence';
import {
  buildStandaloneSweepDocument,
  updateOpenPathSweepSection,
} from '../src/sketch/openPathSweepBridge';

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
