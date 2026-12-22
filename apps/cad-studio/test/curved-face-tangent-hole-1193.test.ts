import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkBrep } from '@barocss/cad';
import { commandById, editCommand, editFields, patchValues, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, partBreps, type BodyResult } from '@barocss/cad-model/engine';
import { encodeStudioFile, readStudioFile } from '@barocss/cad-model/doc';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import {
  augmentCurvedHoleEditFields,
  wrapCurvedHoleEditCommand,
} from '../src/app/curvedFaceHole';
import { t as studioT } from '../src/i18n/studioI18n';
import { HUD_FIELD_LABEL_I18N } from '../src/ui/hudLabelMaps';
import {
  avoidHoleTangentWallOnDrag,
  resolveNearestSafeHoleDiameter,
} from '../src/viewport/holeDragTangentGuard';

const studioHole = resolveStudioCommand(commandById('hole')!);

function evalStrict(doc: StudioDoc): BodyResult[] {
  const res = evaluateDoc(doc, 1);
  assert.equal(res.ok, true, res.ok ? '' : `${res.error.title}: ${res.error.detail}`);
  if (!res.ok) throw new Error(res.error.detail);
  for (const entry of partBreps(doc)) {
    const rep = checkBrep(entry.brep, { strict: true });
    assert.equal(rep.valid, true, `strict checkBrep failed (${entry.key}): ${rep.issues.join('; ')}`);
  }
  return res.bodies;
}

function makeCylinderDoc(radius = 20, height = 40): StudioDoc {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height });
  return doc;
}

describe('Issue #1193 — Studio curved-face auto-tangent Hole placement & History editing', () => {
  it('enables Hole on cylindrical faces, projects 3D pick & active onPick points, and builds all 6 hole variants', () => {
    const doc = makeCylinderDoc(20, 40);
    const bodies = evalStrict(doc);
    const cylFace = bodies[0].mesh.faces.find(f => f.kind === 'curved')!;
    assert.ok(cylFace, 'expected cylindrical face');

    const ctx: Ctx = {
      doc,
      bodies,
      selection: { faces: [{ body: 0, face: cylFace.index }], edges: [], bodies: [] },
      pick: [0, 20, 28],
      holeSnapStep: 0,
    };

    assert.deepEqual(studioHole.available(ctx), { ok: true });

    const fields = studioHole.fields!(ctx, {});
    assert.equal(fields.find(f => f.key === 'angleDeg')?.label, 'Angular position');
    assert.equal(fields.find(f => f.key === 'y')?.label, 'Axial offset');
    assert.equal(fields.find(f => f.key === 'x')?.label, 'Tangential offset');

    const defs = studioHole.defaults!(ctx);
    assert.ok(Math.abs(Number(defs.angleDeg) - 90) < 1e-3);
    assert.ok(Math.abs(Number(defs.y) - 8) < 1e-3);
    assert.ok(Math.abs(Number(defs.x)) < 1e-3);

    // Viewport 3D surface point re-pick (forwarded from useViewportPicking hit.point)
    const repicked = studioHole.onPick!(ctx, defs, {
      face: { body: 0, face: cylFace.index },
      edge: null,
      vertex: null,
      point: [-20, 0, 12],
    } as never);
    assert.ok(repicked && !('error' in repicked));
    if (repicked && !('error' in repicked)) {
      assert.ok(Math.abs(Math.abs(Number(repicked.angleDeg)) - 180) < 1e-3);
      assert.ok(Math.abs(Number(repicked.y) - (-8)) < 1e-3);
    }

    // 3D viewport handles include 2D tangent puck, diameter rim, seat handles, and angular arc handle
    const cbHandles = studioHole.handles!(ctx, { ...defs, type: 'counterbore' });
    assert.ok(cbHandles.some(h => h.key === 'x' && h.pair?.key === 'y'));
    assert.ok(cbHandles.some(h => h.key === 'd'));
    assert.ok(cbHandles.some(h => h.key === 'cd'));
    assert.ok(cbHandles.some(h => h.key === 'ch'));
    assert.ok(cbHandles.some(h => h.key === 'angleDeg' && h.arc !== undefined));

    // Planar AABB corner/wall drag guard stays disabled on curved tangent planes
    const puck = cbHandles.find(h => h.key === 'x' && h.pair?.key === 'y')!;
    const dragCheck = avoidHoleTangentWallOnDrag({
      cmd: studioHole,
      ctx,
      values: defs,
      key1: 'x',
      key2: 'y',
      dir1: puck.dir,
      dir2: puck.pair!.dir,
      prevU: 0,
      prevV: 8,
      nextU: 16,
      nextV: 16,
    });
    assert.equal(dragCheck.nudged, false);
    assert.equal(resolveNearestSafeHoleDiameter(studioHole, ctx, defs), null);

    const baseVol = bodies[0].volume!;

    // 1) Through cross-bore
    const throughDoc = studioHole.build!(ctx, { ...defs, type: 'through', d: 8 });
    assert.equal(throughDoc.nodes.at(-2)?.kind, 'tangent-plane');
    assert.equal(throughDoc.nodes.at(-1)?.kind, 'hole');
    assert.ok(evalStrict(throughDoc)[0].volume! < baseVol - Math.PI * 16 * 38);

    // 2) Blind radial hole
    const blindDoc = studioHole.build!(ctx, { ...defs, type: 'blind', d: 8, depth: 10 });
    const blindCut = baseVol - evalStrict(blindDoc)[0].volume!;
    assert.ok(blindCut > 480 && blindCut < 503);

    // 3) Blind with drill point
    const drillDoc = studioHole.build!(ctx, { ...defs, type: 'blind-drill', d: 8, drillDepth: 8, pointAngle: 118 });
    const drillCut = baseVol - evalStrict(drillDoc)[0].volume!;
    assert.ok(drillCut > 480 && drillCut < 525);

    // 4) Counterbore
    const cbDoc = studioHole.build!(ctx, { ...defs, type: 'counterbore', tend: 'blind', d: 6, depth: 14, cd: 12, ch: 5 });
    assert.ok(baseVol - evalStrict(cbDoc)[0].volume! > 530);

    // 5) Countersink
    const cskDoc = studioHole.build!(ctx, { ...defs, type: 'countersink', tend: 'blind', d: 6, depth: 14, csd: 12, csa: 90 });
    assert.ok(baseVol - evalStrict(cskDoc)[0].volume! > 380);

    // 6) Tapped (M8 -> Ø6.8 tap drill)
    const tapVals = patchValues(studioHole, ctx, defs, { type: 'tapped', thread: 'M8' });
    assert.equal(tapVals.d, 6.8);
    const tapDoc = studioHole.build!(ctx, { ...tapVals, tend: 'blind', depth: 12 });
    const tapNode = tapDoc.nodes.at(-1)!;
    assert.equal(tapNode.kind, 'hole');
    if (tapNode.kind === 'hole') assert.equal(tapNode.thread, 'M8×1.25');
    assert.ok(baseVol - evalStrict(tapDoc)[0].volume! > 400);
  });

  it('supports stepped flanged shafts, concave hollow pipe inner bores, cones, and spheres', () => {
    // Stepped shaft: R=35 flange + R=15 upper shaft
    let stepped = emptyDoc();
    stepped = withNode(stepped, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 35 });
    stepped = withNode(stepped, { kind: 'extrude', sketch: 0, height: 12 });
    stepped = withNode(stepped, {
      kind: 'sketch',
      profile: 'circle',
      center: [0, 0],
      radius: 15,
      plane: { origin: [0, 0, 12], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    });
    stepped = withNode(stepped, {
      kind: 'extrude',
      sketch: 2,
      height: 30,
      boolean: 'union',
      target: { node: 1, side: 'solid' },
    });
    const sb = evalStrict(stepped);
    const smallBarrel = sb[0].mesh.faces.find(f => f.kind === 'curved' && f.radius !== undefined && Math.abs(f.radius - 15) < 0.5)!;
    const stepCtx: Ctx = {
      doc: stepped,
      bodies: sb,
      selection: { faces: [{ body: 0, face: smallBarrel.index }], edges: [], bodies: [] },
      pick: [15, 0, 27],
      holeSnapStep: 0,
    };
    const stepDoc = studioHole.build!(stepCtx, { ...studioHole.defaults!(stepCtx), type: 'blind', d: 6, depth: 8 });
    const stepCut = sb[0].volume! - evalStrict(stepDoc)[0].volume!;
    assert.ok(stepCut > 205 && stepCut < 230, `expected ~220 mm^3 cut on R=15 barrel, got ${stepCut}`);

    // Concave hollow pipe inner bore (R_outer = 24, R_inner = 12, h = 30)
    let pipe = emptyDoc();
    pipe = withNode(pipe, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 24 });
    pipe = withNode(pipe, { kind: 'extrude', sketch: 0, height: 30 });
    pipe = withNode(pipe, { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [0, 0], radius: 12, face: 'n1.top' });
    const pb = evalStrict(pipe);
    const innerBore = pb[0].mesh.faces.find(f => f.kind === 'curved' && f.radius !== undefined && Math.abs(f.radius - 12) < 0.5)!;
    const boreCtx: Ctx = {
      doc: pipe,
      bodies: pb,
      selection: { faces: [{ body: 0, face: innerBore.index }], edges: [], bodies: [] },
      pick: [12, 0, 15],
      holeSnapStep: 0,
    };
    assert.deepEqual(studioHole.available(boreCtx), { ok: true });
    const boreDoc = studioHole.build!(boreCtx, { ...studioHole.defaults!(boreCtx), type: 'through', d: 6 });
    const boreCut = pb[0].volume! - evalStrict(boreDoc)[0].volume!;
    assert.ok(boreCut > 315 && boreCut < 365, `expected outward single-wall perforation, got ${boreCut}`);

    // Conical frustum
    const xzPlane = { origin: [0, 0, 0] as [number, number, number], normal: [0, -1, 0] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };
    let coneDoc = emptyDoc();
    coneDoc = withNode(coneDoc, { kind: 'sketch', profile: 'polygon', points: [[0, 0], [24, 0], [14, 30], [0, 30]], plane: xzPlane });
    coneDoc = withNode(coneDoc, { kind: 'revolve', sketch: 0, axis: 'y' });
    const coneBodies = evalStrict(coneDoc);
    const coneFace = coneBodies[0].mesh.faces.find(f => f.kind === 'curved')!;
    const coneCtx: Ctx = {
      doc: coneDoc,
      bodies: coneBodies,
      selection: { faces: [{ body: 0, face: coneFace.index }], edges: [], bodies: [] },
      pick: [19, 0, 15],
      holeSnapStep: 0,
    };
    assert.equal(studioHole.fields!(coneCtx, {}).find(f => f.key === 'y')?.label, 'Slant offset');
    const coneHoleDoc = studioHole.build!(coneCtx, { ...studioHole.defaults!(coneCtx), type: 'blind', d: 6, depth: 8 });
    assert.ok(coneBodies[0].volume! - evalStrict(coneHoleDoc)[0].volume! > 205);

    // Sphere
    const sphereCmd = commandById('sphere')!;
    const emptyCtx: Ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
    const sphereDoc = sphereCmd.build!(emptyCtx, { r: 20, x: 0, y: 0, z: 0 });
    const sphereBodies = evalStrict(sphereDoc);
    const sphereFace = sphereBodies[0].mesh.faces.find(f => f.kind === 'curved')!;
    const elev30 = Math.PI / 6;
    const az45 = Math.PI / 4;
    const sphereCtx: Ctx = {
      doc: sphereDoc,
      bodies: sphereBodies,
      selection: { faces: [{ body: 0, face: sphereFace.index }], edges: [], bodies: [] },
      pick: [20 * Math.cos(elev30) * Math.cos(az45), 20 * Math.cos(elev30) * Math.sin(az45), 20 + 20 * Math.sin(elev30)],
      holeSnapStep: 0,
    };
    const sFields = studioHole.fields!(sphereCtx, {});
    assert.equal(sFields.find(f => f.key === 'angleDeg')?.label, 'Azimuth');
    assert.equal(sFields.find(f => f.key === 'elevationDeg')?.label, 'Elevation');
    const sDefs = studioHole.defaults!(sphereCtx);
    assert.ok(Math.abs(Number(sDefs.angleDeg) - 45) < 1e-2);
    assert.ok(Math.abs(Number(sDefs.elevationDeg) - 30) < 1e-2);
    const sphereHoleDoc = studioHole.build!(sphereCtx, { ...sDefs, type: 'blind', d: 6, depth: 10 });
    assert.ok(sphereBodies[0].volume! - evalStrict(sphereHoleDoc)[0].volume! > 260);
  });

  it('augments History editFields & editCommand 3D handles, survives upstream shaft resize + .bcad roundtrip, and localizes EN/KO HUD labels', async () => {
    const baseDoc = makeCylinderDoc(20, 40);
    const bodies = evalStrict(baseDoc);
    const cylFace = bodies[0].mesh.faces.find(f => f.kind === 'curved')!;
    const ctx: Ctx = {
      doc: baseDoc,
      bodies,
      selection: { faces: [{ body: 0, face: cylFace.index }], edges: [], bodies: [] },
      pick: [20, 0, 20],
      holeSnapStep: 0,
    };
    let doc = studioHole.build!(ctx, {
      ...studioHole.defaults!(ctx),
      type: 'counterbore',
      tend: 'blind',
      d: 6,
      depth: 12,
      cd: 11,
      ch: 4,
    });
    const holeIdx = doc.nodes.length - 1;
    const tpIdx = doc.nodes.length - 2;

    const eFields = augmentCurvedHoleEditFields(
      doc.nodes,
      holeIdx,
      editFields(doc.nodes, holeIdx, doc.parameters, undefined, { doc }),
      doc.parameters,
    );
    const angleField = eFields.find(f => f.key === 'angleDeg');
    const axialField = eFields.find(f => f.key === 'c1');
    const cbDiaField = eFields.find(f => f.key === 'cbDia');
    assert.ok(angleField && angleField.kind === 'number');
    assert.equal(axialField?.label, 'Axial offset');
    assert.ok(cbDiaField && cbDiaField.kind === 'number');

    let nextNodes: readonly ModelNode[] = angleField.set(doc.nodes, 60);
    nextNodes = (axialField as Extract<typeof axialField, { kind: 'number' }>).set(nextNodes, 5);
    nextNodes = cbDiaField.set(nextNodes, 12);
    doc = { ...doc, nodes: [...nextNodes] };
    assert.equal((doc.nodes[tpIdx] as Extract<ModelNode, { kind: 'tangent-plane' }>).angleDeg, 60);
    const editedBodies = evalStrict(doc);

    const wrappedEdit = wrapCurvedHoleEditCommand(holeIdx, doc.nodes, doc, editCommand(holeIdx, doc.nodes, doc))!;
    assert.ok(wrappedEdit, 'expected wrapped editCommand');
    const editCtx: Ctx = { doc, bodies: editedBodies, selection: { faces: [], edges: [], bodies: [] } };
    const eVals = wrappedEdit.defaults!(editCtx);
    const eHandles = wrappedEdit.handles!(editCtx, eVals);
    const c0Handle = eHandles.find(h => h.key === 'c0');
    assert.ok(c0Handle, 'expected c0 handle on evaluated tangent plane');
    assert.ok(Math.abs(Math.hypot(c0Handle!.at[0], c0Handle!.at[1]) - 20) < 1e-3);
    assert.ok(Math.abs(c0Handle!.at[2] - 25) < 1e-3);

    // Parametric upstream shaft radius resize 20 -> 28
    const cutBefore = bodies[0].volume! - editedBodies[0].volume!;
    const widerNodes = [...doc.nodes];
    const sk0 = widerNodes[0];
    if (sk0.kind === 'sketch' && sk0.profile === 'circle') {
      widerNodes[0] = { ...sk0, radius: 28 };
    }
    const widerDoc: StudioDoc = { ...doc, nodes: widerNodes };
    const widerBodies = evalStrict(widerDoc);
    const cutAfter = Math.PI * 28 * 28 * 40 - widerBodies[0].volume!;
    assert.ok(Math.abs(cutAfter - cutBefore) < 15);

    const bytes = encodeStudioFile(widerDoc);
    const loaded = await readStudioFile(bytes);
    assert.ok('doc' in loaded, 'error' in loaded ? loaded.error : '');
    if ('doc' in loaded) {
      assert.ok(Math.abs(evalStrict(loaded.doc)[0].volume! - widerBodies[0].volume!) < 1e-4);
    }

    // EN/KO HUD localization parity
    for (const label of [
      'Angular position',
      'Azimuth',
      'Elevation',
      'Axial offset',
      'Tangential offset',
      'Slant offset',
      'Offset U',
      'Offset V',
    ]) {
      const i18nKey = HUD_FIELD_LABEL_I18N[label];
      assert.ok(i18nKey, `missing HUD_FIELD_LABEL_I18N mapping for ${label}`);
      const en = studioT('en', i18nKey);
      const ko = studioT('ko', i18nKey);
      assert.ok(en.length > 0 && en !== i18nKey);
      assert.ok(ko.length > 0 && ko !== i18nKey && ko !== en, `expected distinct KO translation for ${label}, got ${ko}`);
    }
  });
});
