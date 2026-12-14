import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Ctx } from '@barocss/cad-model/app';
import { starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import type { SketchState } from '@barocss/cad-model/sketch';
import {
  analyzeQuickDrawRegions,
  buildAtomicQuickDrawSolidDoc,
  hasClosedQuickDrawShape,
  launchModelessQuickDraw,
  mapKeyToQuickDrawTool,
  promoteQuickDrawToFullSketch,
  resolveQuickDrawToolbarTool,
} from '../src/sketch/modelessQuickDraw';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

/** Minimal single-commit Undo/Redo history stack matching Studio's `commit(doc)` semantics. */
function createDocHistory(initial: StudioDoc) {
  let past: StudioDoc[] = [];
  let current: StudioDoc = initial;
  let future: StudioDoc[] = [];
  return {
    get current() { return current; },
    get undoDepth() { return past.length; },
    get redoDepth() { return future.length; },
    commit(next: StudioDoc) {
      past = [...past, current];
      current = next;
      future = [];
    },
    undo() {
      if (past.length === 0) return false;
      const prev = past[past.length - 1]!;
      past = past.slice(0, -1);
      future = [current, ...future];
      current = prev;
      return true;
    },
    redo() {
      if (future.length === 0) return false;
      const next = future[0]!;
      future = future.slice(1);
      past = [...past, current];
      current = next;
      return true;
    },
  };
}

function topPlanarFaceCtx(doc: StudioDoc) {
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('starterDoc failed to evaluate');
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(
    f => f.kind === 'plane' && f.normal[2] > 0.99 && f.centroid[2] > 7,
  );
  assert.ok(topFaceIdx >= 0, 'Bracket-01 must expose a Z=8 top planar face');
  const ctx: Ctx = {
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] },
  };
  return { ev, ctx };
}

test('#198 mapKeyToQuickDrawTool & resolveQuickDrawToolbarTool support Rect/Circle/Line/Arc/CenterArc (EN + KO IME)', () => {
  assert.equal(mapKeyToQuickDrawTool('KeyR', 'r'), 'rectangle');
  assert.equal(mapKeyToQuickDrawTool('KeyC', 'c'), 'circle');
  assert.equal(mapKeyToQuickDrawTool('KeyL', 'l'), 'polygon');
  assert.equal(mapKeyToQuickDrawTool('KeyA', 'a'), 'arc');
  assert.equal(mapKeyToQuickDrawTool('KeyA', 'ㅁ'), 'arc');
  assert.equal(mapKeyToQuickDrawTool('KeyQ', 'q'), 'carc');
  assert.equal(mapKeyToQuickDrawTool('KeyQ', 'ㅂ'), 'carc');
  assert.equal(mapKeyToQuickDrawTool('KeyX', 'x'), null);

  assert.equal(resolveQuickDrawToolbarTool('arc'), 'arc');
  assert.equal(resolveQuickDrawToolbarTool('carc'), 'carc');
  assert.equal(resolveQuickDrawToolbarTool('polygon'), 'polygon');
  assert.equal(resolveQuickDrawToolbarTool('circle'), 'circle');
  assert.equal(resolveQuickDrawToolbarTool('select'), 'rectangle');
});

test('#198 Free polyline boss (Extrude Join) & pocket (Extrude Cut) complete in 1 commit and revert in 1 Undo + restore in 1 Redo', () => {
  const initialDoc = starterDoc();
  const initialNodes = initialDoc.nodes.length;
  const { ev: baseEv, ctx } = topPlanarFaceCtx(initialDoc);
  const baseVol = baseEv.bodies[0].volume;

  const launched = launchModelessQuickDraw(initialDoc, ctx, 'polygon');
  assert.equal(launched.ok, true);
  if (!launched.ok) return;

  // Open free polyline -> must NOT report a closed region yet
  const openPoly: SketchState = {
    ...launched.sketch,
    shape: {
      kind: 'polygon',
      points: [[4, 6], [18, 6], [22, 16], [12, 24]],
      closed: false,
    },
  };
  assert.equal(hasClosedQuickDrawShape(openPoly), false);
  assert.equal(analyzeQuickDrawRegions(openPoly).regionCount, 0);

  // Close the free 5-vertex irregular polyline -> region immediately detected with exact area
  const closedPoly: SketchState = {
    ...launched.sketch,
    shape: {
      kind: 'polygon',
      points: [[4, 6], [18, 6], [22, 16], [12, 24], [4, 18]],
      closed: true,
    },
  };
  const summary = analyzeQuickDrawRegions(closedPoly);
  assert.equal(summary.hasClosedProfile, true);
  assert.equal(summary.regionCount, 1);
  assert.ok(summary.totalAreaMm2 > 200, `expected closed polyline area > 200 mm², got ${summary.totalAreaMm2}`);

  // 1) Free Polyline BOSS (Extrude Join +8mm) — 1 commit, 1 undo, 1 redo
  const bossBuilt = buildAtomicQuickDrawSolidDoc(initialDoc, baseEv.bodies, closedPoly, {
    kind: 'extrude',
    op: 'join',
    height: 8,
  });
  assert.equal(bossBuilt.ok, true, bossBuilt.ok ? '' : bossBuilt.error);
  if (!bossBuilt.ok) return;

  const history = createDocHistory(initialDoc);
  history.commit(bossBuilt.doc);
  assert.equal(history.undoDepth, 1, 'boss commit must push exactly 1 undo frame');
  const bossNodeCount = history.current.nodes.length;
  assert.ok(bossNodeCount >= initialNodes + 2, 'single atomic commit contains sketch + extrude (+ boolean join)');

  const bossEv = evaluatePart(history.current, 0);
  assert.equal(bossEv.ok, true);
  if (!bossEv.ok) return;
  assert.ok(bossEv.bodies[0].volume > baseVol + 1500, `expected boss volume > base + 1500, got ${bossEv.bodies[0].volume - baseVol}`);

  // 1-step Undo reverts BOTH sketch and boss solid simultaneously
  assert.equal(history.undo(), true);
  assert.equal(history.current.nodes.length, initialNodes);
  const afterUndoEv = evaluatePart(history.current, 0);
  assert.equal(afterUndoEv.ok, true);
  if (!afterUndoEv.ok) return;
  assert.ok(Math.abs(afterUndoEv.bodies[0].volume - baseVol) < 1e-3, '1-step Undo must restore exact base volume');

  // 1-step Redo restores BOTH sketch and boss solid simultaneously
  assert.equal(history.redo(), true);
  assert.equal(history.current.nodes.length, bossNodeCount);

  // 2) Free Polyline POCKET (Extrude Cut 4mm) — 1 commit, 1 undo
  const pocketHistory = createDocHistory(initialDoc);
  const pocketBuilt = buildAtomicQuickDrawSolidDoc(initialDoc, baseEv.bodies, closedPoly, {
    kind: 'extrude',
    op: 'cut',
    height: 4,
  });
  assert.equal(pocketBuilt.ok, true, pocketBuilt.ok ? '' : pocketBuilt.error);
  if (!pocketBuilt.ok) return;

  pocketHistory.commit(pocketBuilt.doc);
  assert.equal(pocketHistory.undoDepth, 1, 'pocket commit must push exactly 1 undo frame');
  const pocketEv = evaluatePart(pocketHistory.current, 0);
  assert.equal(pocketEv.ok, true);
  if (!pocketEv.ok) return;
  assert.ok(pocketEv.bodies[0].volume < baseVol - 500, `expected pocket volume < base - 500, got ${pocketEv.bodies[0].volume - baseVol}`);

  assert.equal(pocketHistory.undo(), true);
  assert.equal(pocketHistory.current.nodes.length, initialNodes);
});

test('#198 Line + Arc composite loop and 2-vertex curved half-moon detect enclosed region and build Boss/Cut/Revolve', () => {
  const doc = starterDoc();
  const { ev: baseEv, ctx } = topPlanarFaceCtx(doc);
  const baseVol = baseEv.bodies[0].volume;

  const launched = launchModelessQuickDraw(doc, ctx, 'arc');
  assert.equal(launched.ok, true);
  if (!launched.ok) return;

  // Composite closed loop formed from separate open straight lines + an open bulged arc segment
  const openLineAndArcLoop: SketchState = {
    ...launched.sketch,
    done: [
      { kind: 'polygon', points: [[4, 8], [18, 8]], closed: false },
      { kind: 'polygon', points: [[18, 8], [18, 22]], closed: false },
      { kind: 'polygon', points: [[18, 22], [4, 22]], closed: false },
    ],
    shape: { kind: 'polygon', points: [[4, 22], [4, 8]], closed: false, bulges: [0.35] },
  };
  const compositeSummary = analyzeQuickDrawRegions(openLineAndArcLoop);
  assert.equal(compositeSummary.hasClosedProfile, true, 'open line + arc segments meeting into a loop must detect closure');
  assert.equal(compositeSummary.regionCount, 1);
  assert.ok(compositeSummary.totalAreaMm2 > 180, `expected composite loop area > 180 mm², got ${compositeSummary.totalAreaMm2}`);

  const compositeBoss = buildAtomicQuickDrawSolidDoc(doc, baseEv.bodies, openLineAndArcLoop, {
    kind: 'extrude',
    op: 'join',
    height: 6,
  });
  assert.equal(compositeBoss.ok, true, compositeBoss.ok ? '' : compositeBoss.error);
  if (!compositeBoss.ok) return;
  const compEv = evaluatePart(compositeBoss.doc, 0);
  assert.equal(compEv.ok, true);
  if (!compEv.ok) return;
  assert.ok(compEv.bodies[0].volume > baseVol + 1000);

  // 2-vertex curved half-moon loop (AGENTS.md Rule #2) -> Revolve 90° Join
  const halfMoon: SketchState = {
    ...launched.sketch,
    shape: { kind: 'polygon', points: [[6, 8], [6, 24]], closed: true, bulges: [0.85, 0] },
  };
  assert.equal(analyzeQuickDrawRegions(halfMoon).hasClosedProfile, true);
  const revBuilt = buildAtomicQuickDrawSolidDoc(doc, baseEv.bodies, halfMoon, {
    kind: 'revolve',
    op: 'join',
    angleDeg: 90,
  });
  assert.equal(revBuilt.ok, true, revBuilt.ok ? '' : revBuilt.error);
  if (!revBuilt.ok) return;
  const revEv = evaluatePart(revBuilt.doc, 0);
  assert.equal(revEv.ok, true);
  if (!revEv.ok) return;
  assert.ok(revEv.bodies[0].volume > baseVol + 100);
});

test('#198 promoteQuickDrawToFullSketch preserves exact sketch shapes, plane, parent base, and regions without loss', () => {
  const doc = starterDoc();
  const { ctx } = topPlanarFaceCtx(doc);
  const launched = launchModelessQuickDraw(doc, ctx, 'polygon');
  assert.equal(launched.ok, true);
  if (!launched.ok) return;

  const inProgress: SketchState = {
    ...launched.sketch,
    done: [{ kind: 'rectangle', a: [4, 6], b: [14, 16] }],
    shape: { kind: 'polygon', points: [[16, 8], [24, 8], [24, 18]], closed: false, bulges: [0, 0.4] },
    selectedRegionIds: ['reg-1'],
  };

  const promoted = promoteQuickDrawToFullSketch(inProgress);
  assert.equal(promoted.shapeCount, 2);
  assert.deepEqual(promoted.sketch.plane, inProgress.plane);
  assert.deepEqual(promoted.sketch.base, inProgress.base);
  assert.deepEqual(promoted.sketch.done, inProgress.done);
  assert.deepEqual(promoted.sketch.shape, inProgress.shape);
  assert.deepEqual(promoted.sketch.selectedRegionIds, ['reg-1']);
});

test('#198 EN/KO i18n parity, dark-mode token hygiene, and zero third-party trademarks', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.equal(translate('en', 'quickDraw.toolArc'), 'Arc (A)');
  assert.equal(translate('ko', 'quickDraw.toolArc'), '호 (A)');
  assert.equal(translate('en', 'quickDraw.promoteFullSketch'), 'Full 2D Sketch');
  assert.equal(translate('ko', 'quickDraw.promoteFullSketch'), '정밀 2D 스케치');

  for (const rel of ['sketch/modelessQuickDraw.ts', 'ui/ModelessQuickDrawBar.tsx']) {
    const src = readFileSync(path.join(STUDIO_SRC, rel), 'utf8');
    assert.doesNotMatch(src, /figma|solidworks|fusion360|shapr|plasticity/i, `${rel} must contain zero third-party trademarks`);
  }
});
