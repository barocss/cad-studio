import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import {
  collectSharpBodyEdges,
  computeSafeBodyEdgeRadius,
  resolveBodyWideEdgeSelection,
} from '../src/app/bodySharpEdges';
import { newFilletActive } from '../src/app/filletFamily';
import { studioCommandAvailability } from '../src/app/starterCatalogs';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
function makeBoxDoc(w = 40, d = 30, h = 16) {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'rectangle', min: [0, 0], max: [w, d] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: h });
  return doc;
}

function makeCylinderDoc(r = 15, h = 20) {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'circle', center: [0, 0], radius: r });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: h });
  return doc;
}

test('#163: sharp-edge filtering returns all 12 Box edges and 2 Cylinder rim edges (excluding seam) + safe radius clamp', () => {
  const boxDoc = makeBoxDoc(40, 30, 16);
  const boxEval = evaluateDoc(boxDoc);
  assert.equal(boxEval.ok, true);
  if (!boxEval.ok) return;
  const boxEdges = collectSharpBodyEdges(boxEval.bodies[0], 0);
  assert.equal(boxEdges.length, 12, 'Box must resolve all 12 sharp edges');

  // Small box (8 × 8 × 4 mm): default radius 3 mm must be safely clamped to <= 1.0 mm!
  const smallBoxDoc = makeBoxDoc(8, 8, 4);
  const smallEval = evaluateDoc(smallBoxDoc);
  assert.equal(smallEval.ok, true);
  if (!smallEval.ok) return;
  const smallEdges = collectSharpBodyEdges(smallEval.bodies[0], 0);
  const clamped = computeSafeBodyEdgeRadius(smallEval.bodies[0], smallEdges, 3);
  assert.ok(clamped >= 0.5 && clamped <= 1.0, `Expected safe clamp in [0.5, 1.0], got ${clamped}`);

  // Cylinder: must collect ONLY the 2 sharp circular rim edges (seam edge excluded!)
  const cylDoc = makeCylinderDoc(15, 20);
  const cylEval = evaluateDoc(cylDoc);
  assert.equal(cylEval.ok, true);
  if (!cylEval.ok) return;
  const cylEdges = collectSharpBodyEdges(cylEval.bodies[0], 0);
  assert.equal(cylEdges.length, 2, `Cylinder must yield 2 circular rim edges (excluding seam), got ${cylEdges.length}`);
});

test('#163: real kernel evaluates Box Body -> 1-Click Fillet (all 12 edges) & Chamfer (all 12 edges) to valid closed solids', () => {
  const doc = makeBoxDoc(40, 30, 16);
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const ctx = {
    doc,
    bodies: ev.bodies,
    selection: { faces: [], edges: [], bodies: [0] },
  } as unknown as Ctx;

  // Ribbon availability MUST be enabled for both Fillet & Chamfer on single Body selection!
  const filletCmd = commands.find(c => c.id === 'fillet')!;
  const chamferCmd = commands.find(c => c.id === 'chamfer')!;
  assert.equal(studioCommandAvailability(filletCmd, ctx).ok, true, 'Fillet must be enabled for single body selection');
  assert.equal(studioCommandAvailability(chamferCmd, ctx).ok, true, 'Chamfer must be enabled for single body selection');

  // 1. Fillet all 12 edges via explicit expandBodyWide ("Fillet All" chip)
  const activeFillet = newFilletActive('edge', ctx, undefined, { expandBodyWide: true });
  assert.equal(activeFillet.ctx.selection.edges.length, 12, 'Explicit Fillet All from Box body must select all 12 sharp edges');
  const filletedDoc = activeFillet.cmd.build!(activeFillet.ctx, { ...activeFillet.values, radius: 2 });
  const filletedEval = evaluateDoc(filletedDoc);
  assert.equal(filletedEval.ok, true, 'Real kernel Box 12-edge Fillet R2 must succeed with 0 errors');
  if (filletedEval.ok) {
    assert.equal(filletedEval.bodies.length, 1);
    const vol = filletedEval.bodies[0].volume ?? 0;
    assert.ok(vol > 16000 && vol < 19200, `Expected filleted box volume in (16000, 19200), got ${vol}`);
  }

  // 2. Chamfer all 12 edges via resolveBodyWideEdgeSelection + chamfer command
  const expanded = resolveBodyWideEdgeSelection(ctx);
  assert.ok(expanded && expanded.edges.length === 12);
  const chamferCtx: Ctx = { ...ctx, selection: { faces: [], edges: [...expanded!.edges], bodies: [] } };
  const chamferedDoc = chamferCmd.build!(chamferCtx, { ...chamferCmd.defaults?.(chamferCtx), distance: 1 });
  const chamferedEval = evaluateDoc(chamferedDoc);
  assert.equal(chamferedEval.ok, true, 'Real kernel Box 12-edge Chamfer 1mm must succeed with 0 errors');
  if (chamferedEval.ok) {
    assert.equal(chamferedEval.bodies.length, 1);
    const vol = chamferedEval.bodies[0].volume ?? 0;
    assert.ok(vol > 18000 && vol < 19200, `Expected chamfered box volume in (18000, 19200), got ${vol}`);
  }
});

test('#163 hygiene: en.json and ko.json have 100% key parity including hud.allEdges*', () => {
  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(enKeys, koKeys);
  assert.ok('hud.allEdgesAction' in enLocale);
  assert.ok('hud.allEdgesCount' in enLocale);
  assert.ok('hud.pickedEdgesHint' in enLocale);
  assert.ok('hud.pickedNativeEdgesHint' in enLocale);
  assert.match(enLocale['hud.allEdgesCount'], /sharp edges/i);
  assert.match(koLocale['hud.allEdgesCount'], /샤프 엣지/);
  assert.match(koLocale['hud.pickedEdgesHint'], /샤프 엣지/);
});

test('#1832 Fillet -> Chamfer transition: Chamfer is immediately launchable with empty selection when a solid body exists', () => {
  const doc = makeBoxDoc();
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // After applying Fillet R2 (or Undo/Redo), selection is cleared to empty.
  const emptySelCtx: Ctx = {
    doc,
    bodies: ev.bodies,
    selection: { faces: [], edges: [], bodies: [] },
  };
  const chamferCmd = commands.find(c => c.id === 'chamfer')!;
  assert.equal(
    studioCommandAvailability(chamferCmd, emptySelCtx).ok,
    true,
    '#1832: Chamfer must launch immediately into Active Edit: Chamfer on empty selection when a solid body exists (matching Fillet)',
  );
  // With zero solid bodies, Chamfer remains unavailable.
  const noBodyCtx: Ctx = {
    doc: emptyDoc(),
    bodies: [],
    selection: { faces: [], edges: [], bodies: [] },
  };
  assert.equal(studioCommandAvailability(chamferCmd, noBodyCtx).ok, false);
});
