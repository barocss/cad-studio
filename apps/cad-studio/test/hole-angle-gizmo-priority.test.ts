import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { selectEffectiveCommandGizmo, type EffectiveCommandGizmoParts } from '../src/viewport/useCommandGizmos';
import type { TransformGizmo } from '../src/viewport/gizmo';

function makeGizmo(label: string): TransformGizmo {
  return {
    origin: [0, 0, 0],
    turnRings: [{
      id: label,
      axis: [0, 0, 1],
      radial: [1, 0, 0],
      label,
      color: '#38bdf8',
      snapDeg: 5,
      radiusScale: 1,
      valueDeg: 0,
      rangeDeg: [-180, 180],
    }],
  };
}

function emptyParts(): EffectiveCommandGizmoParts {
  return {
    gizmo: null,
    holeAngleGizmo: null,
    historyEditGizmo: null,
    extrudeDraftGizmo: null,
    chamferAngleGizmo: null,
    draftTiltGizmo: null,
    circularPatternGizmo: null,
    linearPatternGizmo: null,
    curvePatternGizmo: null,
    sweepTwistGizmo: null,
    mirrorGizmo: null,
  };
}

describe('selectEffectiveCommandGizmo', () => {
  it('prioritizes holeAngleGizmo over historyEditGizmo and draft/chamfer gizmos', () => {
    const hole = makeGizmo('hole-angle');
    const history = makeGizmo('history-edit');
    const extrudeDraft = makeGizmo('extrude-draft');
    const chamfer = makeGizmo('chamfer-angle');
    const draftTilt = makeGizmo('draft-tilt');

    const chosen = selectEffectiveCommandGizmo({
      ...emptyParts(),
      holeAngleGizmo: hole,
      historyEditGizmo: history,
      extrudeDraftGizmo: extrudeDraft,
      chamferAngleGizmo: chamfer,
      draftTiltGizmo: draftTilt,
    });

    assert.equal(chosen, hole);
  });

  it('still defers to active body/split gizmo when present', () => {
    const bodyGizmo = makeGizmo('body-gizmo');
    const hole = makeGizmo('hole-angle');

    const chosen = selectEffectiveCommandGizmo({
      ...emptyParts(),
      gizmo: bodyGizmo,
      holeAngleGizmo: hole,
    });

    assert.equal(chosen, bodyGizmo);
  });

  it('falls back to historyEditGizmo and feature gizmos when holeAngleGizmo is null', () => {
    const history = makeGizmo('history-edit');
    const mirror = makeGizmo('mirror');

    assert.equal(selectEffectiveCommandGizmo({
      ...emptyParts(),
      historyEditGizmo: history,
      mirrorGizmo: mirror,
    }), history);

    assert.equal(selectEffectiveCommandGizmo({
      ...emptyParts(),
      mirrorGizmo: mirror,
    }), mirror);

    assert.equal(selectEffectiveCommandGizmo(emptyParts()), null);
  });
});

describe('Wave 24B (#1585): cylindrical hole re-edit angle/gizmo, planar tilt, construction plane & prereq', () => {
  it('extracts & rotates cylindrical side hole angle and mounts blue hole-angle 3D gizmo on timeline re-edit', async () => {
    const { commands } = await import('@barocss/cad-model/app');
    const { emptyDoc } = await import('@barocss/cad-model/doc');
    const { evaluateDoc } = await import('@barocss/cad-model/engine');
    const { extractCylindricalHoleAngle, applyCylindricalHoleAngle } = await import('../src/app/holePlaneAngleEdit');
    const { buildHistoryEditTransformGizmo, resolveIdleEditCommand } = await import('../src/viewport/gizmos/historyEditGizmo');

    const cylCmd = commands.find(c => c.id === 'cylinder')!;
    const holeCmd = commands.find(c => c.id === 'hole')!;
    let doc = emptyDoc();
    const emptyCtx = { doc, bodies: [], selection: { faces: [], edges: [], vertices: [], bodies: [] } };
    doc = cylCmd.build(emptyCtx, cylCmd.defaults!(emptyCtx));
    const evCyl = evaluateDoc(doc, 1, 4, false);
    assert.ok(evCyl.ok && evCyl.bodies.length === 1);
    const sideFaceIdx = evCyl.bodies[0]!.mesh.faces.findIndex(f => Math.abs(f.normal[2]) < 0.5);
    assert.ok(sideFaceIdx >= 0);

    const hCtx = { doc, bodies: evCyl.bodies, selection: { faces: [{ body: 0, face: sideFaceIdx }], edges: [], vertices: [], bodies: [] } };
    const docWithHole = holeCmd.build(hCtx, { ...holeCmd.defaults!(hCtx), angleDeg: 30 });
    const holeIdx = docWithHole.nodes.length - 1;
    const holeNode = docWithHole.nodes[holeIdx]!;
    const evHole = evaluateDoc(docWithHole, 1, 4, false);
    assert.ok(evHole.ok && evHole.bodies.length === 1);

    const info = extractCylindricalHoleAngle(holeNode, docWithHole, evHole.bodies);
    assert.ok(info, 'must extract cylindrical hole angle info');
    assert.ok(Math.abs(info.angleDeg - 30) < 0.5, `expected ~30°, got ${info.angleDeg}`);

    assert.equal(holeNode.kind, 'hole');
    const rotated = applyCylindricalHoleAngle(holeNode, 90, info);
    const info2 = extractCylindricalHoleAngle(rotated, { ...docWithHole, nodes: [...docWithHole.nodes.slice(0, -1), rotated] }, evHole.bodies);
    assert.ok(info2 && Math.abs(info2.angleDeg - 90) < 0.5, `expected ~90° after rotation, got ${info2?.angleDeg}`);

    // Idle edit command must include angleDeg in defaults
    const idleEdit = resolveIdleEditCommand({
      active: null,
      sketch: null,
      rendering: false,
      drawing: false,
      measure: null,
      assemblyDraft: null,
      instanceCount: 0,
      selection: { faces: [], edges: [], vertices: [], bodies: [] },
      editNode: holeIdx,
      bodies: evHole.bodies,
      evaluated: docWithHole,
      doc: docWithHole,
      marker: null,
    });
    assert.ok(idleEdit, 'resolveIdleEditCommand must return edit command for cylindrical side hole');
    const editDefaults = idleEdit.defaults?.({ doc: docWithHole, bodies: evHole.bodies, selection: { faces: [], edges: [], vertices: [], bodies: [] } });
    assert.ok(editDefaults && Math.abs(Number(editDefaults.angleDeg) - 30) < 0.5);

    // History edit transform gizmo must mount blue 3D rotation arc ring
    const gizmo = buildHistoryEditTransformGizmo({
      targetNode: holeNode,
      editBody: evHole.bodies[0]!,
      idleDefaults: editDefaults ?? {},
      dragFrom: { current: null },
      startHistoryEdit: () => {},
      doc: docWithHole,
      bodies: evHole.bodies,
      locale: 'ko',
    });
    assert.ok(gizmo && gizmo.turnRings?.length === 1, 'must mount 3D hole-angle turnRing on timeline re-edit');
    assert.equal(gizmo.turnRings[0]!.id, 'hole-angle');
  });

  it('supports planar hole tilt (tiltX/tiltY), counterbore/pattern 3D handles, and accurate hole prereq copy', async () => {
    const { commands } = await import('@barocss/cad-model/app');
    const { emptyDoc } = await import('@barocss/cad-model/doc');
    const { evaluateDoc } = await import('@barocss/cad-model/engine');
    const { wrapHoleCommand } = await import('../src/app/mcadCommands/holeCommandWrapper');
    const { classifyCommandPrereq } = await import('../src/app/commandPrereq');

    const boxCmd = commands.find(c => c.id === 'box')!;
    const holeCmd = wrapHoleCommand(commands.find(c => c.id === 'hole')!);

    // Prereq banner without selection must mention planar/cylindrical/construction plane (EN & KO)
    const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], vertices: [], bodies: [] } };
    const unavail = holeCmd.available(emptyCtx);
    assert.equal(unavail.ok, false);
    if (!unavail.ok) {
      const prereqKo = classifyCommandPrereq(unavail.reason, 'ko');
      assert.match(prereqKo.pill, /원통|기준 평면/);
      assert.match(prereqKo.reason, /원통 측면 또는 기준 평면/);
      const prereqEn = classifyCommandPrereq(unavail.reason, 'en');
      assert.match(prereqEn.pill, /Cylindrical|Plane/);
    }

    // Box top face: counterbore + row pattern handles + planar tiltX/tiltY
    let bdoc = emptyDoc();
    bdoc = boxCmd.build(emptyCtx, boxCmd.defaults!(emptyCtx));
    const evBox = evaluateDoc(bdoc, 1, 4, false);
    assert.ok(evBox.ok && evBox.bodies.length === 1);
    const topFaceIdx = evBox.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
    const pCtx = { doc: bdoc, bodies: evBox.bodies, selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], vertices: [], bodies: [] } };
    const defs = holeCmd.defaults!(pCtx);

    const cbHandles = holeCmd.handles!(pCtx, { ...defs, type: 'counterbore', cd: 14, ch: 3, pat: 'row', pa: 12, pb: 0 });
    assert.ok(cbHandles.some(h => h.key === 'cd'), 'counterbore must expose cd 3D handle');
    assert.ok(cbHandles.some(h => h.key === 'ch'), 'counterbore must expose ch 3D handle');
    assert.ok(cbHandles.some(h => h.key === 'pa'), 'row pattern must expose pa/pb 3D handle');

    const tiltedDoc = holeCmd.build(pCtx, { ...defs, d: 6, tiltX: 20, tiltY: 0 });
    const tiltedHole = tiltedDoc.nodes[tiltedDoc.nodes.length - 1]!;
    assert.equal(tiltedHole.kind, 'hole');
    assert.ok(tiltedHole.plane && Math.abs(tiltedHole.plane.normal[1]) > 0.3, 'tiltX=20° must tilt hole plane normal');
  });
});
