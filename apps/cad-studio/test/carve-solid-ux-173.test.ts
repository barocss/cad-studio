import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { bodyName } from '@barocss/cad-model/app';
import { evaluatePart } from '@barocss/cad-model/engine';
import {
  autoMatchCarveSlots,
  buildCarvePresetDoc,
  buildCarveSolidDoc,
  CARVE_PLANE_FRONT_XZ,
  CARVE_PLANE_SIDE_YZ,
  CARVE_PLANE_TOP_XY,
  reconcileCarveSlots,
} from '../src/app/carveSolidModel';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';

function twoViewDoc(): StudioDoc {
  let doc = emptyDoc();
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-20, -10],
    max: [20, 10],
    plane: CARVE_PLANE_FRONT_XZ,
  });
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-15, -10],
    max: [15, 10],
    plane: CARVE_PLANE_SIDE_YZ,
  });
  return doc;
}

test('#173: strict orthogonal plane matching never populates Top (XY) with XZ/YZ sketches', () => {
  const doc = twoViewDoc();
  const auto = autoMatchCarveSlots(doc);
  assert.equal(auto.frontSketchIndex, 0);
  assert.equal(auto.sideSketchIndex, 1);
  assert.equal(auto.topSketchIndex, null);

  // Simulate stale Bracket-01 topSketchIndex=0 carried into a new Front-XZ + Side-YZ doc
  const reconciled = reconcileCarveSlots(doc, {
    frontSketchIndex: 0,
    sideSketchIndex: 1,
    topSketchIndex: 0,
    softFilletRadius: 0,
  });
  assert.equal(reconciled.frontSketchIndex, 0);
  assert.equal(reconciled.sideSketchIndex, 1);
  assert.equal(reconciled.topSketchIndex, null, 'Top (XY) must stay null when no XY sketch exists');
});

test('#173: 2-View → 3-View upgrades in-place (1 body, never duplicate BODIES 2) with clean display name', () => {
  const base = twoViewDoc();
  const r2 = buildCarveSolidDoc(base, {
    frontSketchIndex: 0,
    sideSketchIndex: 1,
    topSketchIndex: null,
    softFilletRadius: 0,
  });
  assert.equal(r2.ok, true);
  if (!r2.ok) return;
  assert.equal(r2.viewCount, 2);
  assert.equal(r2.upgradedInPlace, false);
  assert.equal(bodyName(r2.doc, r2.body), 'Carve 2-View');
  assert.equal(r2.doc.nodes[r2.carvedNodeIndex].id, 'carve_2view');

  // User draws a 3rd Top (XY) sketch AFTER the 2-View carve node (index 3)
  const docWithTop = withNode(r2.doc, {
    kind: 'sketch',
    profile: 'circle',
    center: [0, 0],
    radius: 14,
    plane: CARVE_PLANE_TOP_XY,
  });

  // Upgrade to 3-View in-place
  const r3 = buildCarveSolidDoc(docWithTop, {
    frontSketchIndex: 0,
    sideSketchIndex: 1,
    topSketchIndex: 3,
    softFilletRadius: 0,
  }, { bodyName: '조각 (3뷰)' });
  assert.equal(r3.ok, true);
  if (!r3.ok) return;
  assert.equal(r3.upgradedInPlace, true);
  assert.equal(r3.viewCount, 3);
  assert.equal(bodyName(r3.doc, r3.body), '조각 (3뷰)');
  assert.equal(r3.doc.nodes[r3.carvedNodeIndex].id, 'carve_3view');
  // Compacted slot index shifted cleanly from 3 -> 2 after superseded 2-view node at index 2 was removed
  assert.equal(r3.updatedSlots.topSketchIndex, 2);

  const ev3 = evaluatePart(r3.doc, 0);
  assert.equal(ev3.ok, true);
  if (ev3.ok) {
    assert.equal(ev3.bodies.length, 1, 'Upgrading 2-View -> 3-View must keep exactly 1 body (no duplicate BODIES 2)');
    assert.equal(bodyName(r3.doc, ev3.bodies[0]), '조각 (3뷰)');
  }

  // Explicit createNew: true creates a second independent body when requested
  const rNew = buildCarveSolidDoc(r3.doc, r3.updatedSlots, { createNew: true, bodyName: 'Carve 3-View' });
  assert.equal(rNew.ok, true);
  if (rNew.ok) {
    const evNew = evaluatePart(rNew.doc, 0);
    assert.equal(evNew.ok, true);
    if (evNew.ok) assert.equal(evNew.bodies.length, 2);
  }
});

test('#173: Soft-Fillet feedback is honest (only filletApplied=true when geometry actually rounds)', () => {
  const preset = buildCarvePresetDoc('concept-car', 0);
  const crispVol = preset.result.body.volume ?? 0;
  const crispFaces = preset.result.body.mesh.faces.length;

  const rSoft = buildCarveSolidDoc(preset.doc, {
    ...preset.config,
    softFilletRadius: 1.5,
  });
  assert.equal(rSoft.ok, true);
  if (!rSoft.ok) return;
  if (rSoft.filletApplied) {
    assert.equal(rSoft.filletStatus, 'applied');
    const changed = Math.abs((rSoft.body.volume ?? 0) - crispVol) > 1e-2 || rSoft.body.mesh.faces.length > crispFaces;
    assert.equal(changed, true, 'filletApplied=true must only be reported when geometry actually changed');
  } else {
    assert.equal(rSoft.filletStatus, 'fallback');
    assert.equal(rSoft.appliedFilletRadius, 0);
  }
});

test('#173: EN and KO i18n dictionaries maintain 100% key parity including carve.* and tip.carve.*', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `i18n parity mismatch: ${JSON.stringify(parity)}`);
});
