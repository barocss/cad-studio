import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Ctx } from '@barocss/cad-model/app';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import type { SketchState } from '@barocss/cad-model/sketch';
import {
  buildAtomicQuickDrawSolidDoc,
  canQuickDrawOnSelection,
  hasClosedQuickDrawShape,
  launchModelessQuickDraw,
  mapKeyToQuickDrawTool,
} from '../src/sketch/modelessQuickDraw';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('#186 mapKeyToQuickDrawTool handles EN keys and Korean IME physical event.code', () => {
  assert.equal(mapKeyToQuickDrawTool('KeyR', 'r'), 'rectangle');
  assert.equal(mapKeyToQuickDrawTool('KeyR', 'ㄱ'), 'rectangle');
  assert.equal(mapKeyToQuickDrawTool('KeyC', 'c'), 'circle');
  assert.equal(mapKeyToQuickDrawTool('KeyC', 'ㅊ'), 'circle');
  assert.equal(mapKeyToQuickDrawTool('KeyL', 'l'), 'polygon');
  assert.equal(mapKeyToQuickDrawTool('KeyL', 'ㅣ'), 'polygon');
  assert.equal(mapKeyToQuickDrawTool('KeyE', 'e'), null);
});

test('#186 launchModelessQuickDraw arms planar 3D face in perspective and refuses curved faces', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99 && f.centroid[2] > 7);
  const cylFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'curved');
  assert.ok(topFaceIdx >= 0 && cylFaceIdx >= 0);

  const planarCtx: Ctx = { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] } };
  const curvedCtx: Ctx = { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: cylFaceIdx }], edges: [] } };

  assert.equal(canQuickDrawOnSelection(planarCtx), true);
  assert.equal(canQuickDrawOnSelection(curvedCtx), false);

  const launched = launchModelessQuickDraw(doc, planarCtx, 'circle');
  assert.equal(launched.ok, true);
  if (!launched.ok) return;
  assert.equal(launched.sketch.tool, 'circle');
  assert.ok(Math.abs(launched.sketch.plane.origin[2] - 8) < 1e-4, 'sketch plane sits exactly on Z=8 top face');
  assert.ok(launched.sketch.base, 'sketch retains parent body reference for Join/Cut');
});

test('#186 hasClosedQuickDrawShape recognizes closed shapes including 2-vertex curved loops and rejects open lines', () => {
  const base: SketchState = {
    plane: { origin: [0, 0, 8], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    tool: 'rectangle',
    shape: null,
    base: null,
  };
  assert.equal(hasClosedQuickDrawShape(base), false);
  assert.equal(hasClosedQuickDrawShape({
    ...base,
    shape: { kind: 'polygon', points: [[0, 0], [10, 0]], closed: false },
  }), false);
  assert.equal(hasClosedQuickDrawShape({
    ...base,
    shape: { kind: 'rectangle', a: [4, 4], b: [14, 14] },
  }), true);
  assert.equal(hasClosedQuickDrawShape({
    ...base,
    shape: { kind: 'circle', c: [10, 10], r: 5 },
  }), true);
  // 2-vertex curved loop (half-moon) must be accepted per AGENTS.md Rule #2
  assert.equal(hasClosedQuickDrawShape({
    ...base,
    shape: { kind: 'polygon', points: [[0, 0], [10, 0]], closed: true, bulges: [0.5, 0] },
  }), true);
});

test('#186 buildAtomicQuickDrawSolidDoc builds real B-Rep Extrude Join, Extrude Cut, and Revolve 90° atomically on Bracket-01', () => {
  const doc = starterDoc();
  const baseEv = evaluatePart(doc, 0);
  assert.equal(baseEv.ok, true);
  if (!baseEv.ok) return;
  const baseVol = baseEv.bodies[0].volume;

  const topFaceIdx = baseEv.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99 && f.centroid[2] > 7);
  const planarCtx: Ctx = { doc, bodies: baseEv.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] } };
  const launched = launchModelessQuickDraw(doc, planarCtx, 'rectangle');
  assert.equal(launched.ok, true);
  if (!launched.ok) return;

  // Draw a 12x12 rectangle on the left wing of the 64x32 top face (origin=[0,0,8], away from center hole at [32,16])
  const withRect: SketchState = {
    ...launched.sketch,
    shape: { kind: 'rectangle', a: [6, 10], b: [18, 22] },
  };

  // 1. Extrude Join (+10 mm)
  const joined = buildAtomicQuickDrawSolidDoc(doc, baseEv.bodies, withRect, { kind: 'extrude', op: 'join', height: 10 });
  assert.equal(joined.ok, true, joined.ok ? '' : joined.error);
  if (!joined.ok) return;
  const joinEv = evaluatePart(joined.doc, 0);
  assert.equal(joinEv.ok, true, 'atomic Quick Draw Extrude Join must evaluate cleanly');
  if (!joinEv.ok) return;
  assert.ok(joinEv.bodies[0].volume > baseVol + 1000, `expected Join volume > base (${joinEv.bodies[0].volume} vs ${baseVol})`);

  // 2. Extrude Cut (4 mm pocket)
  const cut = buildAtomicQuickDrawSolidDoc(doc, baseEv.bodies, withRect, { kind: 'extrude', op: 'cut', height: 4 });
  assert.equal(cut.ok, true, cut.ok ? '' : cut.error);
  if (!cut.ok) return;
  const cutEv = evaluatePart(cut.doc, 0);
  assert.equal(cutEv.ok, true, 'atomic Quick Draw Extrude Cut must evaluate cleanly');
  if (!cutEv.ok) return;
  assert.ok(cutEv.bodies[0].volume < baseVol - 200, `expected Cut volume < base (${cutEv.bodies[0].volume} vs ${baseVol})`);

  // 3. Revolve 90° Join
  const rev = buildAtomicQuickDrawSolidDoc(doc, baseEv.bodies, withRect, { kind: 'revolve', op: 'join', angleDeg: 90 });
  assert.equal(rev.ok, true, rev.ok ? '' : rev.error);
  if (!rev.ok) return;
  const revEv = evaluatePart(rev.doc, 0);
  assert.equal(revEv.ok, true, 'atomic Quick Draw Revolve 90° must evaluate cleanly');
  if (!revEv.ok) return;
  assert.ok(revEv.bodies[0].volume > baseVol + 100, `expected Revolve volume > base (${revEv.bodies[0].volume} vs ${baseVol})`);
});

test('#186 ModelessQuickDrawBar follows dark-mode token safety, shadcn Button, and 100% EN/KO parity', () => {
  const src = readFileSync(path.join(STUDIO_SRC, 'ui/ModelessQuickDrawBar.tsx'), 'utf8');
  assert.doesNotMatch(src, /<button\b/, 'ModelessQuickDrawBar must use shadcn <Button>');
  assert.doesNotMatch(src, /text-accent\b|border-accent\b|text-\[var\(--accent\)\]/, 'must use dark-mode safe tokens');
  assert.match(src, /--studio-accent-text/, 'must use --studio-accent-text');
  assert.match(src, /useStudioT\(\)/, 'must use i18n hook');

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.equal(translate('en', 'pill.action.quickDraw'), 'Quick Draw on Face');
  assert.equal(translate('ko', 'pill.action.quickDraw'), '빠른 면 드로잉');
});
