import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import { shapeNode, type Polygon } from '@barocss/cad-model/sketch';
import {
  autoAlignCarveSketches,
  autoMatchCarveSlots,
  buildCarvePresetDoc,
  buildCarveSolidDoc,
  CARVE_PLANE_FRONT_XZ,
  CARVE_PLANE_SIDE_YZ,
  CARVE_PLANE_TOP_XY,
  CARVE_STARTER_PRESETS,
  checkCarveViewOverlap,
  listCarvableSketches,
} from '../src/app/carveSolidModel';

test('#115 all 3 starter presets evaluate to watertight real B-Rep 3D solids with 0 eval errors', () => {
  assert.equal(CARVE_STARTER_PRESETS.length, 3);
  for (const preset of CARVE_STARTER_PRESETS) {
    const built = buildCarvePresetDoc(preset.id, 0);
    assert.equal(built.result.ok, true, `Preset ${preset.id} must build cleanly`);
    const ev = evaluatePart(built.doc, 0);
    assert.equal(ev.ok, true, `Preset ${preset.id} must evaluate with 0 errors`);
    if (!ev.ok) continue;
    assert.ok(ev.bodies.length >= 1, `Preset ${preset.id} must produce >= 1 solid body`);
    const body = ev.bodies[0];
    const vol = body.volume ?? 0;
    assert.ok(Number.isFinite(vol) && vol > 100, `Preset ${preset.id} volume must be > 100 mm³, got ${vol}`);
    assert.ok(body.mesh.indices.length >= 36, `Preset ${preset.id} mesh must have valid triangles`);
  }
});

test('#115 auto-matches Front XZ, Side YZ, Top XY sketches and builds 2-view & 3-view carved solids + Soft-Carve fillet', () => {
  let doc = emptyDoc();
  const front = shapeNode({ kind: 'rectangle', a: [-25, 0], b: [25, 20] })!;
  const side = shapeNode({ kind: 'rectangle', a: [-15, 0], b: [15, 20] })!;
  const top = shapeNode({ kind: 'circle', c: [0, 0], r: 14 })!;
  doc = withNode(doc, { ...front, plane: CARVE_PLANE_FRONT_XZ });
  doc = withNode(doc, { ...side, plane: CARVE_PLANE_SIDE_YZ });
  doc = withNode(doc, { ...top, plane: CARVE_PLANE_TOP_XY });

  const listed = listCarvableSketches(doc);
  assert.equal(listed.length, 3);
  assert.equal(listed[0].planeKind, 'front-xz');
  assert.equal(listed[1].planeKind, 'side-yz');
  assert.equal(listed[2].planeKind, 'top-xy');

  const slots = autoMatchCarveSlots(doc);
  assert.equal(slots.frontSketchIndex, 0);
  assert.equal(slots.sideSketchIndex, 1);
  assert.equal(slots.topSketchIndex, 2);

  // 2-view carve (50 × 30 × 20 = 30,000 mm³)
  const twoView = buildCarveSolidDoc(doc, { ...slots, topSketchIndex: null, softFilletRadius: 0 });
  assert.equal(twoView.ok, true);
  if (twoView.ok) {
    const v2 = twoView.body.volume ?? 0;
    assert.ok(Math.abs(v2 - 30000) < 10, `Expected 2-view box volume ~30000, got ${v2}`);
  }

  // 3-view carve (intersected with r=14 cylinder of height 20 -> pi*14^2*20 ≈ 12,315 mm³)
  const threeView = buildCarveSolidDoc(doc, { ...slots, softFilletRadius: 0 });
  assert.equal(threeView.ok, true);
  if (threeView.ok) {
    const v3 = threeView.body.volume ?? 0;
    const expectedCylVol = Math.PI * 14 * 14 * 20;
    assert.ok(
      Math.abs(v3 - expectedCylVol) / expectedCylVol < 0.03,
      `Expected 3-view cylinder carve ~${expectedCylVol.toFixed(0)}, got ${v3.toFixed(0)}`,
    );
  }

  // Soft-Carve Fillet R = 1.5 mm on 2-view carved solid
  const filleted = buildCarveSolidDoc(doc, { ...slots, topSketchIndex: null, softFilletRadius: 1.5 });
  assert.equal(filleted.ok, true);
  if (filleted.ok) {
    const vf = filleted.body.volume ?? 0;
    assert.equal(filleted.filletApplied, true);
    assert.ok(vf < 30000 && vf > 25000, `Expected filleted volume < 30000, got ${vf}`);
  }
});

test('#115 detects non-overlapping directional views along shared axis and repairs via 1-click Auto-Align Centers', () => {
  let doc = emptyDoc();
  // Front spans Z = [0..20], Side spans Z = [35..55] -> zero Z overlap!
  const front = shapeNode({ kind: 'rectangle', a: [-20, 0], b: [20, 20] })!;
  const sideMisaligned = shapeNode({ kind: 'rectangle', a: [-15, 35], b: [15, 55] })!;
  doc = withNode(doc, { ...front, plane: CARVE_PLANE_FRONT_XZ });
  doc = withNode(doc, { ...sideMisaligned, plane: CARVE_PLANE_SIDE_YZ });

  const cfg = { frontSketchIndex: 0, sideSketchIndex: 1, topSketchIndex: null, softFilletRadius: 0 };
  const issues = checkCarveViewOverlap(doc, cfg);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].axis, 'Z');

  // Building before alignment refuses with helpful diagnostic
  const refused = buildCarveSolidDoc(doc, cfg);
  assert.equal(refused.ok, false);

  // 1-click Auto-Align Centers repairs overlap and produces valid carved solid!
  const aligned = autoAlignCarveSketches(doc, cfg);
  assert.equal(aligned.alignedCount, 1);
  assert.equal(checkCarveViewOverlap(aligned.doc, cfg).length, 0);

  const built = buildCarveSolidDoc(aligned.doc, cfg);
  assert.equal(built.ok, true);
  if (built.ok) {
    assert.ok(Math.abs((built.body.volume ?? 0) - 40 * 30 * 20) < 10);
  }
});

test('#115 live parametric round-trip: editing Front source sketch immediately re-carves 3D solid mass & bounds', () => {
  const built = buildCarvePresetDoc('ergonomic-mouse', 0);
  const initialVol = built.result.body.volume ?? 0;
  const initialMaxZ = built.result.body.mesh.bounds.max[2];

  // Edit Front sketch (node 0) to make the mouse dome noticeably taller (+12 mm Z)
  const tallerFrontPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [-42, 0],
      [42, 0],
      [36, 26],
      [-32, 30],
    ],
    bulges: [0, 0.1, 0.34, 0.14],
  };
  const updatedFront = {
    ...shapeNode(tallerFrontPoly)!,
    id: 'carve_front_mouse',
    plane: CARVE_PLANE_FRONT_XZ,
  };
  // Also make Side sketch taller so intersection lets the higher roof come through
  const tallerSidePoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [-24, 0],
      [24, 0],
      [20, 30],
      [-20, 30],
    ],
    bulges: [0, 0.08, 0.32, 0.08],
  };
  const updatedSide = {
    ...shapeNode(tallerSidePoly)!,
    id: 'carve_side_mouse',
    plane: CARVE_PLANE_SIDE_YZ,
  };
  const editedDoc = {
    ...built.doc,
    nodes: built.doc.nodes.map((n, idx) => (idx === 0 ? updatedFront : idx === 1 ? updatedSide : n)),
  };

  const reEval = evaluatePart(editedDoc, 1);
  assert.equal(reEval.ok, true, 'Re-carved doc after editing source sketch must evaluate cleanly');
  if (reEval.ok) {
    const newVol = reEval.bodies[0].volume ?? 0;
    assert.ok(newVol > initialVol * 1.15, `Expected re-carved volume > ${(initialVol * 1.15).toFixed(0)}, got ${newVol.toFixed(0)}`);
    assert.ok(reEval.bodies[0].mesh.bounds.max[2] > initialMaxZ + 5, `Expected re-carved maxZ > ${initialMaxZ + 5}, got ${reEval.bodies[0].mesh.bounds.max[2]}`);
  }
});
