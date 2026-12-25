import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, editCommand, type Ctx } from '@barocss/cad-model/app';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { resolveFlatPatternForDoc } from '@barocss/cad-model/drawing';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { add, scale, sub, unit, type Vec3 } from '@barocss/cad-model/engine';
import { dragAlong, handleLayout, type FeatureHandle, type Projector } from '../src/viewport/gizmo';
import { beginWorldAngleDrag, worldAngleDragValue } from '../src/viewport/localTurnDrag';
import {
  withSheetBaseEditHandles,
  withSheetCornerReliefEditCommand,
  withSheetFlangeEditHandles,
  withSheetHemEditHandles,
} from '../src/viewport/gizmos/historyEditGizmo';
import { retargetActiveSheetEdgePick } from '../src/viewport/useViewportPicking';
import { isMultiTargetPickCommand } from '../src/app/commandFirstProfile';
import { applyUnfoldedSheet3DOverride } from '../src/sheet/sheetUnfold3d';
import type { Active } from '../src/app/commandState';

function makeOrthoProjector(): Projector {
  // Isometric-like orthographic camera looking along (-1, 1, -1)/sqrt(3)
  const forward = unit([-1, 1, -1]);
  const right = unit([1, 1, 0]);
  const up = unit([-1, 1, 2]);
  const pxPerMm = 6;
  return {
    forward,
    size: 14,
    project(p: Vec3): [number, number] {
      const rx = p[0] * right[0] + p[1] * right[1] + p[2] * right[2];
      const ry = p[0] * up[0] + p[1] * up[1] + p[2] * up[2];
      return [720 + rx * pxPerMm, 450 - ry * pxPerMm];
    },
  };
}

function makeXzSheetDoc(): StudioDoc {
  return {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      {
        kind: 'sketch',
        id: 'n0',
        profile: 'rectangle',
        min: [0, 0],
        max: [40, 30],
        plane: { origin: [0, 0, 0], normal: [0, -1, 0], xAxis: [1, 0, 0] },
      },
      { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  };
}

test('#1090: XZ rotated Flange length arrow and world-plane angle arc drag with correct sign and ownership', () => {
  const doc = makeXzSheetDoc();
  const res = evaluateDoc(doc, 0);
  assert.ok(res.ok && res.bodies.length === 1);
  const edgeIndex = res.bodies[0].mesh.edges.findIndex(e => e.names.includes('n1.side0|n1.top'));
  assert.ok(edgeIndex >= 0);

  const flange = commands.find(c => c.id === 'sheet-flange')!;
  const ctx: Ctx = { doc, bodies: res.bodies, selection: { faces: [], edges: [{ body: 0, edge: edgeIndex }], bodies: [] } };
  const defaults = flange.defaults!(ctx);
  const specs = flange.handles!(ctx, defaults);
  assert.equal(specs.length, 2);

  const [lenSpec, angSpec] = specs;
  const P = makeOrthoProjector();

  // 1) Length drag along projected -Y axis increases length by +5 mm; opposite direction decreases by -5 mm.
  const lenHandle: FeatureHandle = {
    id: 'length',
    at: lenSpec.at,
    dir: lenSpec.dir,
    label: 'Length',
    value: 20,
    toValue: (start, mm) => Math.max(0.1, Math.round(start + mm)),
    format: v => `${v} mm`,
    onDrag: () => {},
  };
  const lenLayout = handleLayout(lenHandle, P);
  const movedPlus5 = P.project(add(lenSpec.at, scale(lenSpec.dir, 5)));
  const movedMinus5 = P.project(add(lenSpec.at, scale(lenSpec.dir, -5)));
  assert.ok(Math.abs(dragAlong(lenLayout.from, movedPlus5, lenSpec.at, lenSpec.dir, P) - 5) < 1e-6);
  assert.ok(Math.abs(dragAlong(lenLayout.from, movedMinus5, lenSpec.at, lenSpec.dir, P) - (-5)) < 1e-6);

  // 2) World-plane angle arc drag preserves ownership across live angle changes and signs folds positively.
  assert.ok(angSpec.arc?.worldPlane);
  const session = ctx;
  const makeAngleHandle = (angle: number): FeatureHandle => {
    const s = flange.handles!(ctx, { ...defaults, angle })[1];
    return {
      id: 'angle',
      at: s.at,
      dir: s.dir,
      label: 'Angle',
      value: angle,
      arc: s.arc,
      owner: flange,
      scalarDragSession: session,
      toValue: (start, deg) => Math.min(179, Math.max(1, Math.round((start + deg) / 5) * 5)),
      format: v => `${v}°`,
      onDrag: () => {},
    };
  };

  const h90 = makeAngleHandle(90);
  const r90: Vec3 = [0, -1, 0];
  const drag = beginWorldAngleDrag(h90, 'frame-0', r90);
  assert.ok(drag, 'worldPlane angle handle must initialize WorldAngleDrag');

  // Fold flange from 90° toward 120° (+Z over the upright XZ plate): must produce 120°.
  const r120 = unit([0, -Math.sin(120 * Math.PI / 180), -Math.cos(120 * Math.PI / 180)]);
  const next120 = worldAngleDragValue(drag, makeAngleHandle(90), 'frame-0', r120);
  assert.equal(next120, 120);

  // Ownership must survive updating the active command to 120° (arc centre/axis/from stay fixed).
  const r60 = unit([0, -Math.sin(60 * Math.PI / 180), -Math.cos(60 * Math.PI / 180)]);
  const next60 = worldAngleDragValue(drag, makeAngleHandle(120), 'frame-0', r60);
  assert.equal(next60, 60);

  // Non-90° length handle at 45° tracks the rotated 45° flange leg direction.
  const specs45 = flange.handles!(ctx, { ...defaults, angle: 45 });
  const lenLayout45 = handleLayout({ ...lenHandle, at: specs45[0].at, dir: specs45[0].dir }, P);
  const tip45Screen = P.project(add(specs45[0].at, scale(specs45[0].dir, 0.62 * P.size)));
  assert.ok(Math.hypot(lenLayout45.to[0] - tip45Screen[0], lenLayout45.to[1] - tip45Screen[1]) < 1e-6);

  // Arc end point at 45° aligns with the 45° flange direction.
  const angLayout45 = handleLayout(makeAngleHandle(45), P);
  const expectedArcEnd45 = P.project(add(specs45[1].arc!.centre, scale(specs45[0].dir, 12)));
  assert.ok(Math.hypot(angLayout45.to[0] - expectedArcEnd45[0], angLayout45.to[1] - expectedArcEnd45[1]) < 1e-6);
});

test('#1651: sheet-base re-edit mounts 3D thickness gizmo and preserves field bounds', () => {
  const doc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [100, 60] },
      { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 2, bendRadius: 2, kFactor: 0.44 },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  };
  const res = evaluateDoc(doc, 0);
  assert.ok(res.ok && res.bodies.length === 1);
  const rawEdit = editCommand(1, doc.nodes, doc);
  assert.ok(rawEdit);
  const edit = withSheetBaseEditHandles(rawEdit, 1, doc.nodes);
  assert.equal(edit.icon, 'cad-sheet-plate');
  const ctx: Ctx = { doc, bodies: res.bodies, selection: { faces: [], edges: [], bodies: [0] } };
  const defaults = edit.defaults!(ctx);
  const handles = edit.handles!(ctx, defaults);
  assert.equal(handles.length, 1);
  assert.equal(handles[0].key, 't');
  assert.equal(handles[0].min, 0.1);
  const fields = edit.fields!(ctx, defaults);
  const kField = fields.find(f => f.key === 'k');
  assert.equal(kField?.min, 0);
  assert.equal(kField?.max, 1);
});

test('#1651: sheet-flange & sheet-hem re-edit preserve full schema bounds and fields across gizmo drags', () => {
  const baseFlangeDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [100, 60] },
      { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 2, bendRadius: 2, kFactor: 0.44 },
      { kind: 'sheet-flange', id: 'n2', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.top'], length: 30, angle: 90 },
    ],
    outputs: { b1: { node: 2, side: 'solid' } },
    nextId: 3,
  };
  const flangeRes = evaluateDoc(baseFlangeDoc, 0);
  assert.ok(flangeRes.ok && flangeRes.bodies.length === 1);
  const topEdge = flangeRes.bodies[0].mesh.edges.find(e => e.a[2] > 20 && e.b[2] > 20 && e.names.length > 0);
  assert.ok(topEdge, 'expected a top flange edge for hem');
  const doc: StudioDoc = {
    ...baseFlangeDoc,
    nodes: [
      ...baseFlangeDoc.nodes,
      { kind: 'sheet-hem', id: 'n3', parent: { node: 2, side: 'solid' }, edges: [topEdge.names[0]], hemType: 'rolled', radius: 3, angle: 250 },
    ],
    outputs: { b1: { node: 3, side: 'solid' } },
    nextId: 4,
  };
  const res = evaluateDoc(doc, 0);
  assert.ok(res.ok && res.bodies.length >= 1);
  const ctx: Ctx = { doc, bodies: res.bodies, selection: { faces: [], edges: [], bodies: [0] } };

  // Flange re-edit: keeps icon, angle 1~179°, cornerOverlap, and persists cornerOverlap in build.
  const rawFlange = editCommand(2, doc.nodes, doc)!;
  const flangeEdit = withSheetFlangeEditHandles(rawFlange, 2, doc.nodes);
  assert.equal(flangeEdit.icon, 'cad-sheet-flange');
  const flangeDefaults = flangeEdit.defaults!(ctx);
  assert.equal(flangeDefaults.cornerOverlap, 'none');
  const flangeFields = flangeEdit.fields!(ctx, flangeDefaults);
  const flangeAngle = flangeFields.find(f => f.key === 'angle');
  assert.equal(flangeAngle?.min, 1);
  assert.equal(flangeAngle?.max, 179);
  assert.ok(flangeFields.some(f => f.key === 'cornerOverlap'), 'cornerOverlap must not vanish on gizmo drag');
  const builtFlangeDoc = flangeEdit.build!(ctx, { ...flangeDefaults, angle: 97.7, cornerOverlap: 'butt', cornerGap: 0.25 });
  const updatedFlange = builtFlangeDoc.nodes[2];
  assert.equal(updatedFlange.kind, 'sheet-flange');
  assert.equal(updatedFlange.cornerOverlap, 'butt');
  assert.equal(updatedFlange.cornerGap, 0.25);

  // Hem re-edit: keeps icon, rolled radius min 0.5, angle 185~270°, o0/o1 offsets, and persists offsets.
  const rawHem = editCommand(3, doc.nodes, doc)!;
  const hemEdit = withSheetHemEditHandles(rawHem, 3, doc.nodes);
  assert.equal(hemEdit.icon, 'cad-sheet-hem');
  const hemDefaults = hemEdit.defaults!(ctx);
  const hemFields = hemEdit.fields!(ctx, hemDefaults);
  const hemRadius = hemFields.find(f => f.key === 'radius');
  const hemAngle = hemFields.find(f => f.key === 'angle');
  assert.equal(hemRadius?.min, 0.5);
  assert.equal(hemAngle?.min, 185);
  assert.equal(hemAngle?.max, 270);
  assert.ok(hemFields.some(f => f.key === 'o0'), 'Start offset o0 must be present');
  assert.ok(hemFields.some(f => f.key === 'o1'), 'End offset o1 must be present');
  const builtHemDoc = hemEdit.build!(ctx, { ...hemDefaults, o0: 5, o1: 3 });
  const updatedHem = builtHemDoc.nodes[3];
  assert.equal(updatedHem.kind, 'sheet-hem');
  assert.deepEqual(updatedHem.offsets, [5, 3]);
});

test('#1651: sheet-corner-relief re-pick rebinds cleared slot, gizmo stays at cut corner Z, and path-flange accumulates edges on plain click', () => {
  const doc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [100, 60] },
      { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 2, bendRadius: 2, kFactor: 0.44 },
      { kind: 'sheet-corner-relief', id: 'n2', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.side1'], shape: 'round', size: 4 },
      { kind: 'sheet-flange', id: 'n3', parent: { node: 2, side: 'solid' }, edges: ['n1.side0|n1.top'], length: 30, angle: 90 },
    ],
    outputs: { b1: { node: 3, side: 'solid' } },
    nextId: 4,
  };
  const res = evaluateDoc(doc, 0);
  assert.ok(res.ok && res.bodies.length === 1);
  const body = res.bodies[0];

  // 1) Corner relief re-edit gizmo stays near the cut bottom corner (Z <= 4), never floating at mid-flange height (~17.5mm).
  const rawRelief = editCommand(2, doc.nodes, doc)!;
  const reliefEdit = withSheetCornerReliefEditCommand(rawRelief, 2, doc.nodes);
  const ctx: Ctx = { doc, bodies: res.bodies, selection: { faces: [], edges: [], bodies: [0] } };
  const reliefHandles = reliefEdit.handles!(ctx, reliefEdit.defaults!(ctx));
  assert.equal(reliefHandles.length, 1);
  assert.ok(reliefHandles[0].at[2] <= 4, `expected corner relief gizmo Z near base plate (<=4mm), got ${reliefHandles[0].at[2]}`);

  // 2) Clearing Corner slot and picking an edge rebinds sheet-corner-relief.
  const reliefCmd = commands.find(c => c.id === 'sheet-corner-relief')!;
  const clearedActive = {
    cmd: reliefCmd,
    ctx: { doc, bodies: res.bodies, selection: { faces: [], edges: [], bodies: [] } },
    values: { shape: 'round', size: 4 },
    preview: 'input',
  } as unknown as Active;
  const rebound = retargetActiveSheetEdgePick(clearedActive, { body: 0, edge: 0 });
  assert.ok(rebound && !('error' in rebound));
  assert.deepEqual(rebound.selection.edges, [{ body: 0, edge: 0 }]);
  assert.equal(rebound.preview, 'busy');

  // 3) Path flange is multi-target and accumulates edges on plain click without Shift.
  assert.equal(isMultiTargetPickCommand('sheet-path-flange'), true);
  const pathCmd = commands.find(c => c.id === 'sheet-path-flange')!;
  const edge0 = body.mesh.edges.findIndex(e => e.names.includes('n1.side1|n1.top'));
  const edge1 = body.mesh.edges.findIndex(e => e.names.includes('n1.side2|n1.top'));
  assert.ok(edge0 >= 0 && edge1 >= 0);
  const pfActive1 = {
    cmd: pathCmd,
    ctx: { doc, bodies: res.bodies, selection: { faces: [], edges: [{ body: 0, edge: edge0 }], bodies: [] } },
    values: { height: 18, angle: 90 },
    preview: 'ok',
  } as unknown as Active;
  const pfAcc = retargetActiveSheetEdgePick(pfActive1, { body: 0, edge: edge1 });
  assert.ok(pfAcc && !('error' in pfAcc));
  assert.equal(pfAcc.selection.edges.length, 2);

  // 4) 3D Unfold override updates nativeBounds Z to thickness (2mm) and Drawing resolves flat pattern for sheet-base part.
  const unfolded = applyUnfoldedSheet3DOverride(res.bodies, new Set([body.key]));
  assert.equal(unfolded.length, 1);
  const unfoldedZ = unfolded[0].nativeBounds!.max[2] - unfolded[0].nativeBounds!.min[2];
  assert.ok(Math.abs(unfoldedZ - 2) < 0.05, `expected unfolded blank Z ~ 2mm, got ${unfoldedZ}`);
  const fp = resolveFlatPatternForDoc(doc, { id: 'FP1', showBendLines: true, showBendNotes: true, includeBendTable: true }, res.bodies);
  assert.equal(fp.ok, true);
});
