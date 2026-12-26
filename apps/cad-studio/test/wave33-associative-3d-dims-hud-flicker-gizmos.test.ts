import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { measureBetween } from '@barocss/cad-model/app';
import { previewMatrix } from '@barocss/cad-model/assembly';
import { captureMeasureTarget } from '../src/app/measureTargets';
import {
  buildMeasuredDistanceTranslateDoc,
  computeMeasuredBodyTranslation,
  parseMeasureDistanceExpression,
} from '../src/app/applyMeasuredDrivingDistance';
import {
  addPinnedMeasureDimension,
  refreshPinnedMeasureDimensions,
  setPinnedMeasureExpression,
  togglePinnedMeasureVisibility,
} from '../src/app/pinnedMeasureDimensions';
import type { MeasureTarget } from '../src/app/measureTargets';
import { HUD_IN_HUD_BUSY_HOLD_MS, holdHudPreview } from '../src/app/hudPreviewHold';
import {
  clearHudInteraction,
  heldPreviewOf,
  isHudInteractionHolding,
  markHudInteraction,
  presentedPreview,
} from '../src/state/heldPreview';
import { createValueStore } from '../src/state/valueStore';
import {
  clampGizmoAngle,
  resolveChamferAngleGizmoSpec,
  resolveChamferSecondaryHandleSpec,
  resolveDraftTiltGizmoSpec,
  resolveExtrudeDraftGizmoSpec,
} from '../src/viewport/useCommandGizmos';

const SRC_ROOT = path.resolve(import.meta.dirname, '../src');

function makeTwoBoxesDoc(gapMm = 20, parameters: Record<string, number> = {}): StudioDoc {
  let doc: StudioDoc = { ...emptyDoc(), parameters };
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [10 + gapMm, 0], max: [20 + gapMm, 10] });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 10 });
  return doc;
}

function evalBodies(doc: StudioDoc) {
  const res = evaluateDoc(doc, 1);
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error('evaluateDoc failed');
  return res.bodies;
}

function findParallelFacingPair(bodies: ReturnType<typeof evalBodies>) {
  const faceA = bodies[0].mesh.faces.findIndex(f => f.normal[0] > 0.9);
  const faceB = bodies[1].mesh.faces.findIndex(f => f.normal[0] < -0.9);
  assert.ok(faceA >= 0 && faceB >= 0, 'expected facing +X / -X faces on two boxes');
  return { faceA, faceB };
}

test('Wave 33 Pillar 1: refreshPinnedMeasureDimensions tracks live bodyDrag transforms and committed translate lineage', () => {
  const doc = makeTwoBoxesDoc(20);
  const bodies = evalBodies(doc);
  const { faceA, faceB } = findParallelFacingPair(bodies);
  const pickA = { body: 0, face: faceA };
  const pickB = { body: 1, face: faceB };
  const measured = measureBetween(bodies[0].mesh, pickA, bodies[1].mesh, pickB);

  const targetA = captureMeasureTarget(pickA, doc, bodies[0]) as MeasureTarget;
  const targetB = captureMeasureTarget(pickB, doc, bodies[1]) as MeasureTarget;
  assert.ok(targetA && targetB);

  let pinned = addPinnedMeasureDimension([], {
    targets: [targetA, targetB],
    measured,
    driveTargetBodyRef: bodies[1].ref,
    driveTargetBodyLabel: 'Box 2',
  });
  assert.equal(pinned.length, 1);
  assert.ok(Math.abs(pinned[0].valueMm - 20) < 1e-3);

  // 1. Live Move gizmo drag (+15mm along +X on body 1) updates points & distance at 60 FPS without doc commit
  const dragMap = new Map<number, Float64Array>([
    [1, previewMatrix({ kind: 'move', delta: [15, 0, 0] })],
  ]);
  const dragged = refreshPinnedMeasureDimensions(pinned, bodies, doc, undefined, dragMap);
  assert.equal(dragged.length, 1);
  assert.ok(Math.abs(dragged[0].valueMm - 35) < 1e-3, `expected 35mm during drag, got ${dragged[0].valueMm}`);
  assert.ok(Math.abs(dragged[0].points[1][0] - (measured.b[0] + 15)) < 1e-3);

  // 2. Committed translate node preserves lineage, tracks new 35mm separation,
  //    AND updates resolved target body key so re-opening MeasurementInspector works!
  const movedDoc = buildMeasuredDistanceTranslateDoc(doc, bodies[1].ref!, [15, 0, 0]);
  const movedBodies = evalBodies(movedDoc);
  const refreshedAfterCommit = refreshPinnedMeasureDimensions(pinned, movedBodies, movedDoc);
  assert.equal(refreshedAfterCommit.length, 1);
  assert.ok(Math.abs(refreshedAfterCommit[0].valueMm - 35) < 1e-3, `expected 35mm after commit, got ${refreshedAfterCommit[0].valueMm}`);
  assert.equal(
    refreshedAfterCommit[0].targets[1].body,
    movedBodies[1].key,
    'refreshed target body key must advance to the committed translate lineage key so MeasurementInspector re-opens cleanly',
  );

  // 3. Hidden toggle & expression label are preserved across refresh
  pinned = togglePinnedMeasureVisibility(pinned, pinned[0].id);
  pinned = setPinnedMeasureExpression(pinned, pinned[0].id, 'gap');
  const refreshedMeta = refreshPinnedMeasureDimensions(pinned, movedBodies, movedDoc);
  assert.equal(refreshedMeta[0].hidden, true);
  assert.equal(refreshedMeta[0].expression, 'gap');
  assert.ok(refreshedMeta[0].label.includes('=gap'), `expected =gap in label, got ${refreshedMeta[0].label}`);
});

test('Wave 33 Pillar 1: parseMeasureDistanceExpression + buildMeasuredDistanceTranslateDoc live parameter binding', () => {
  const params = { gap: 10 };
  const p1 = parseMeasureDistanceExpression('=gap', params);
  assert.equal(p1.ok, true);
  if (p1.ok) {
    assert.equal(p1.valueMm, 10);
    assert.equal(p1.expression, 'gap');
  }

  const p2 = parseMeasureDistanceExpression('gap * 2 + 5', params);
  assert.equal(p2.ok, true);
  if (p2.ok) {
    assert.equal(p2.valueMm, 25);
    assert.equal(p2.expression, 'gap * 2 + 5');
  }

  const pBad = parseMeasureDistanceExpression('=unknownVar + 5', params);
  assert.equal(pBad.ok, false);

  // Bind `=gap` to a two-box scene initially 20mm apart, then scrub `gap` from 10 -> 42
  const doc = makeTwoBoxesDoc(20, { gap: 10 });
  const bodies = evalBodies(doc);
  const { faceA, faceB } = findParallelFacingPair(bodies);
  const measured = measureBetween(bodies[0].mesh, { body: 0, face: faceA }, bodies[1].mesh, { body: 1, face: faceB });
  const translation = computeMeasuredBodyTranslation(measured, 10, {
    bodyAKey: bodies[0].key,
    bodyBKey: bodies[1].key,
  });
  assert.equal(translation.ok, true);
  if (!translation.ok) return;

  const boundDoc = buildMeasuredDistanceTranslateDoc(doc, bodies[1].ref!, translation.offset, {
    expression: 'gap',
    currentDistance: translation.currentDistance,
    dir: translation.dir,
  });
  const translateNode = boundDoc.nodes[boundDoc.nodes.length - 1];
  assert.equal(translateNode.kind, 'translate');
  if (translateNode.kind === 'translate') {
    assert.equal(typeof translateNode.offset[0], 'object', 'X offset should be bound as parametric Dim expression');
  }

  const bodiesAt10 = evalBodies(boundDoc);
  const m10 = measureBetween(bodiesAt10[0].mesh, { body: 0, face: faceA }, bodiesAt10[1].mesh, { body: 1, face: faceB });
  assert.ok(Math.abs(m10.distance - 10) < 1e-3, `expected 10mm when gap=10, got ${m10.distance}`);

  // Scrub parameter `gap` to 42 -> body live-moves so distance becomes 42mm!
  const scrubbedDoc: StudioDoc = { ...boundDoc, parameters: { ...boundDoc.parameters, gap: 42 } };
  const bodiesAt42 = evalBodies(scrubbedDoc);
  const m42 = measureBetween(bodiesAt42[0].mesh, { body: 0, face: faceA }, bodiesAt42[1].mesh, { body: 1, face: faceB });
  assert.ok(Math.abs(m42.distance - 42) < 1e-3, `expected 42mm when gap=42, got ${m42.distance}`);
});

test('Wave 33 Pillar 1: Browser tree Measurements section & Viewport inspect/hidden wiring', () => {
  const browserSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/ModelBrowser.tsx'), 'utf8');
  assert.match(browserSrc, /data-browser-measurements-section="true"/);
  assert.match(browserSrc, /data-browser-measure-row=\{item\.id\}/);
  assert.match(browserSrc, /data-browser-measure-eye=\{item\.id\}/);
  assert.match(browserSrc, /data-browser-measure-delete=\{item\.id\}/);

  const viewportSrc = fs.readFileSync(path.join(SRC_ROOT, 'viewport/view/viewportMeasureOverlay.tsx'), 'utf8');
  assert.match(viewportSrc, /if \(pinned\.hidden\) continue;/);
  assert.match(viewportSrc, /data-pinned-measure-inspect=\{pinned\.id\}/);
});

test('Wave 33 Pillar 2: Zero-flicker in-HUD 250ms busy hold & stable edgeScope/extrudeResult', () => {
  clearHudInteraction();
  assert.equal(HUD_IN_HUD_BUSY_HOLD_MS, 250);
  const cmd = { id: 'extrude' }, ctx = { doc: {} };
  type ActiveType = import('../src/app/commandState').Active;
  const okActive = { cmd, ctx, values: { h: 10 }, preview: 'ok' } as unknown as ActiveType;
  const store = createValueStore<ActiveType | null>(okActive);
  const held = heldPreviewOf(store);
  assert.equal(presentedPreview(okActive, held.get()), 'ok');

  // Simulate in-HUD stepper/slider/typing interaction
  markHudInteraction();
  assert.equal(isHudInteractionHolding(), true);
  const busyActive = { ...okActive, values: { h: 11 }, preview: 'busy' } as ActiveType;
  store.set(busyActive);
  assert.equal(presentedPreview(busyActive, held.get()), 'ok', 'in-HUD edit must hold ok preview during brief <250ms busy');

  // Pure holdHudPreview check: after 250ms busy transitions to 'busy'
  const h0 = holdHudPreview(null, cmd, ctx, 'ok', true, 0, HUD_IN_HUD_BUSY_HOLD_MS, okActive);
  const hFast = holdHudPreview(h0, cmd, ctx, 'busy', true, 120, HUD_IN_HUD_BUSY_HOLD_MS);
  assert.equal(hFast.shown, 'ok');
  const hSlow = holdHudPreview(hFast, cmd, ctx, 'busy', true, 120 + HUD_IN_HUD_BUSY_HOLD_MS, HUD_IN_HUD_BUSY_HOLD_MS);
  assert.equal(hSlow.shown, 'busy');

  clearHudInteraction();
  store.set(null);

  // Verify Hud.tsx keeps edgeScope & shownExtrudeResult mounted during busy and omits evaluating callout in body
  const hudSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /preview === 'ok' \|\| preview === 'busy'/);
  assert.doesNotMatch(hudSrc, /\?\s*'evaluating'/);
});

test('Wave 33 Pillar 3: Extrude draft arc, Chamfer distance2/angle handles, and Draft true rotational tilt arc', () => {
  // 1. Extrude draft rotational arc
  const extSpec = resolveExtrudeDraftGizmoSpec(
    { at: [0, 0, 20], dir: [0, 0, 1] },
    { h: 20, draft: 5, depth: 'distance' },
  );
  assert.ok(extSpec);
  assert.equal(extSpec.value, 5);
  assert.equal(extSpec.min, -44);
  assert.equal(extSpec.max, 44);
  const extDot = extSpec.axis[0] * extSpec.radial[0] + extSpec.axis[1] * extSpec.radial[1] + extSpec.axis[2] * extSpec.radial[2];
  assert.ok(Math.abs(extDot) < 1e-6, 'extrude draft axis must be orthogonal to extrusion direction');
  assert.equal(
    resolveExtrudeDraftGizmoSpec({ at: [0, 0, 20], dir: [0, 0, 1] }, { h: 20, draft: 5, depth: 'to-face' }),
    null,
  );

  // 2. Chamfer distance2 handle in two-distance mode
  const ch2 = resolveChamferSecondaryHandleSpec(
    { at: [10, 0, 10], dir: [1, 0, 0] },
    [0, 1, 0],
    { profile: 'two-distance', distance: 2, distance2: 4 },
  );
  assert.ok(ch2);
  assert.equal(ch2.key, 'distance2');
  assert.ok(Math.abs(ch2.dir[2]) > 0.99, 'distance2 handle should point along cross(dir, edgeDir) = +Z');
  assert.equal(
    resolveChamferSecondaryHandleSpec({ at: [10, 0, 10], dir: [1, 0, 0] }, [0, 1, 0], { profile: 'equal', distance: 2 }),
    null,
  );

  // 3. Chamfer angle rotational arc in distance-angle mode
  const chAng = resolveChamferAngleGizmoSpec(
    { at: [10, 0, 10], dir: [1, 0, 0] },
    [0, 1, 0],
    { profile: 'distance-angle', distance: 2, angle: 30 },
  );
  assert.ok(chAng);
  assert.equal(chAng.value, 30);
  assert.equal(chAng.min, 5);
  assert.equal(chAng.max, 85);
  assert.ok(Math.abs(chAng.axis[1] - 1) < 1e-6, 'chamfer angle rotation axis should match edge tangent');

  // 4. Draft true rotational tilt arc about hinge = cross(faceNormal, pull)
  const draftSpec = resolveDraftTiltGizmoSpec(
    { at: [10, 0, 5], dir: [1, 0, 0] },
    { deg: 8, pull: 'z' },
  );
  assert.ok(draftSpec);
  assert.equal(draftSpec.value, 8);
  assert.equal(draftSpec.min, -44);
  assert.equal(draftSpec.max, 44);
  // cross([1,0,0], [0,0,1]) = [0,-1,0] so +deg tilts +pull inward toward -faceNormal
  assert.ok(Math.abs(draftSpec.axis[1] - (-1)) < 1e-6, 'draft hinge axis should be cross(faceNormal, pull) = -Y');

  // 5. Angle clamping helper
  assert.equal(clampGizmoAngle(60, -45, 45, 1), 45);
  assert.equal(clampGizmoAngle(-60, -45, 45, 1), -45);
  assert.equal(clampGizmoAngle(2, 5, 85, 1), 5);
  assert.equal(clampGizmoAngle(89, 5, 85, 1), 85);
});
