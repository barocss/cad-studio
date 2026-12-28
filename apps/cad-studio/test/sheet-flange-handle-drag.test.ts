import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server.edge';
import { commands, editCommand, type Ctx } from '@barocss/cad-model/app';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { resolveFlatPatternForDoc } from '@barocss/cad-model/drawing';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { add, scale, unit, type Vec3 } from '@barocss/cad-model/engine';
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

test('#1760: 3D Unfold computes true asymmetric CoM, corner-relief gizmo hides when idle, emboss dir is dimensionless, and lofted-flange r=0 diagnoses', async () => {
  const { resolveIdleEditCommand, withSurfaceEmbossEditHandles } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { evaluateHudDomainGuards } = await import('../src/ui/hudDomainGuards');
  const { NodeEditor } = await import('../src/ui/NodeEditor');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');

  // 1) Asymmetric L-shaped 2-flange sheet metal: 3D Unfold CoM must shift away from base-plate center (30, 20)
  const sheetDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [60, 40] },
      { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 },
      { kind: 'sheet-flange', id: 'n2', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.top'], length: 20, angle: 90 },
      { kind: 'sheet-flange', id: 'n3', parent: { node: 2, side: 'solid' }, edges: ['n1.side1|n1.top'], length: 20, angle: 90 },
    ],
    outputs: { b1: { node: 3, side: 'solid' } },
    nextId: 4,
  };
  const sheetRes = evaluateDoc(sheetDoc, 0);
  assert.ok(sheetRes.ok && sheetRes.bodies.length === 1);
  const unfolded = applyUnfoldedSheet3DOverride(sheetRes.bodies, new Set([sheetRes.bodies[0].key]));
  assert.equal(unfolded.length, 1);
  const com = unfolded[0].centroid!;
  const distFromBaseCenter = Math.hypot(com[0] - 30, com[1] - 20);
  assert.ok(distFromBaseCenter > 1.0, `expected asymmetric L-blank CoM to shift >1 mm from base center (30,20), got (${com[0]}, ${com[1]})`);
  assert.ok(Math.abs(com[2] - 0.75) < 0.05, `expected flat blank CoM Z ~ 0.75 mm, got ${com[2]}`);

  // 2) Corner relief gizmo must NOT linger when editNode === null (idle)
  const reliefDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [60, 40] },
      { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 },
      { kind: 'sheet-corner-relief', id: 'n2', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.side1'], shape: 'square', size: 3 },
    ],
    outputs: { b1: { node: 2, side: 'solid' } },
    nextId: 3,
  };
  const reliefEval = evaluateDoc(reliefDoc, 0);
  assert.ok(reliefEval.ok);
  const idleCmd = resolveIdleEditCommand({
    active: null,
    sketch: null,
    rendering: false,
    drawing: false,
    measure: null,
    assemblyDraft: null,
    instanceCount: 0,
    selection: { faces: [], edges: [], bodies: [0] },
    editNode: null,
    bodies: reliefEval.bodies,
    evaluated: { nodes: reliefDoc.nodes },
    doc: reliefDoc,
    marker: null,
  });
  assert.equal(idleCmd, null, 'sheet-corner-relief must not mount lingering idle gizmo when editNode is null');

  // 3) Corner relief re-edit uses "Size (default R + T)" label matching create
  const reliefEdit = withSheetCornerReliefEditCommand(editCommand(2, reliefDoc.nodes, reliefDoc)!, 2, reliefDoc.nodes);
  const reliefFields = reliefEdit.fields!({ doc: reliefDoc, bodies: reliefEval.bodies, selection: { faces: [], edges: [], bodies: [0] } }, {});
  assert.equal(reliefFields.find(f => f.key === 'size')?.label, 'Size (default R + T)');

  // 4) Sheet-base NodeEditor must NOT render duplicate K-factor field alongside SheetUnfoldControls
  const sheetBaseHtml = renderToString(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      createElement(NodeEditor, { nodes: sheetDoc.nodes, index: 1, parameters: {}, onApply() {}, onClose() {}, onRefuse() {} }),
    ),
  );
  assert.ok(!sheetBaseHtml.includes('K-factor'), 'sheet-base NodeEditor must not render duplicate English K-factor field');

  // 5) Surface emboss re-edit direction fields dx/dy/dz are dimensionless (kind: number, not mm) and expose source
  const embossDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [40, 40] },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 10 },
      { kind: 'surface-emboss', id: 'n2', parent: { node: 1, side: 'solid' }, faces: ['n1.top'], sketch: 0, mode: 'emboss', depth: 2, projection: 'along-direction' },
    ],
    outputs: { b1: { node: 2, side: 'solid' } },
    nextId: 3,
  };
  const embossEdit = withSurfaceEmbossEditHandles(editCommand(2, embossDoc.nodes, embossDoc)!, 2, embossDoc.nodes);
  const embossFields = embossEdit.fields!({ doc: embossDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, { mode: 'emboss', projection: 'along-direction' });
  assert.ok(embossFields.some(f => f.key === 'source'), 'surface-emboss re-edit must expose source dropdown');
  for (const k of ['dx', 'dy', 'dz']) {
    assert.equal(embossFields.find(f => f.key === k)?.kind, 'number', `surface-emboss ${k} must be dimensionless (number, not mm)`);
  }

  // 6) Lofted flange bend radius = 0 in bent mode surfaces Korean diagnostic summary
  const loftedCmd = commands.find(c => c.id === 'sheet-lofted-flange')!;
  const loftedGuards = evaluateHudDomainGuards({
    cmd: loftedCmd,
    ctx: { doc: sheetDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    values: { forming: 'bent', t: 1.5, r: 0, baseW: 50, baseD: 50, topD: 30, height: 40 },
    preview: 'error',
  } as unknown as Active, 'ko');
  assert.equal(loftedGuards.domainBlocked, true);
  assert.ok(loftedGuards.domainErrorSummary?.includes('0 mm보다 큰 양수 굽힘 반지름'), `expected KO bend radius diagnostic, got: ${loftedGuards.domainErrorSummary}`);
});

test('#1833 & #1821: 3D unfold CoM Y updates, bend: KO note, flange/hem idle gizmo cleanup, hem offset KO, louver valid defaults + hint KO, flange slider cap, and sheet plate width slider', async () => {
  const { resolveIdleEditCommand } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { translateNodeFieldLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const { seedSheetFormingUv } = await import('../src/sheet/sheetFormingPlacement');
  const { localizeExtraValidationHint } = await import('../src/ui/FeatureFailureNotice');
  const { resolveHudQuickSliderFallbackMax } = await import('../src/ui/hudDomainGuards');
  const { NodeEditor } = await import('../src/ui/NodeEditor');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');

  // 1) 80x60x2 sheet plate + 25 mm flange unfolded in 3D: CoM Y must reflect unfolded geometry (~40.97 mm), not base center 30 mm
  const flangedDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [80, 60] },
      { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 2, bendRadius: 2, kFactor: 0.44 },
      { kind: 'sheet-flange', id: 'n2', parent: { node: 1, side: 'solid' }, edges: ['n1.side2|n1.top'], length: 25 },
    ],
    outputs: { b1: { node: 2, side: 'solid' } },
    nextId: 3,
  };
  const flangedEval = evaluateDoc(flangedDoc, 0);
  assert.ok(flangedEval.ok);
  const flangedBody = flangedEval.bodies[0]!;
  const unfoldedBodies = applyUnfoldedSheet3DOverride(flangedEval.bodies, new Set([flangedBody.key]));
  const unfolded = unfoldedBodies[0]!;
  const unfoldedSpanY = unfolded.mesh.bounds.max[1] - unfolded.mesh.bounds.min[1];
  assert.ok(unfoldedSpanY > 80 && unfoldedSpanY < 84, `expected unfolded Y span ~81.93 mm, got ${unfoldedSpanY}`);
  assert.ok(Math.abs(unfolded.centroid![0] - 40) < 0.2, `expected unfolded CoM X ~40 mm, got ${unfolded.centroid![0]}`);
  assert.ok(Math.abs(unfolded.centroid![1] - unfoldedSpanY / 2) < 0.2, `expected unfolded CoM Y ~${(unfoldedSpanY / 2).toFixed(2)} mm (not stuck at 30), got ${unfolded.centroid![1]}`);
  assert.ok(Math.abs(unfolded.centroid![2] - 1) < 0.05, `expected unfolded CoM Z ~1 mm, got ${unfolded.centroid![2]}`);
  // Bend label localization in EN/KO JSON
  assert.equal(studioT('en', 'inspector.note.bendLabel'), 'bend');
  assert.equal(studioT('ko', 'inspector.note.bendLabel'), '굽힘');

  // 2) Flange and Hem must NOT leave floating idle gizmos when editNode === null (after Apply),
  //    while re-edit (editNode === index) still mounts handles.
  const idleFlange = resolveIdleEditCommand({
    active: null,
    sketch: null,
    rendering: false,
    drawing: false,
    measure: null,
    assemblyDraft: null,
    instanceCount: 0,
    selection: { faces: [], edges: [], bodies: [0] },
    editNode: null,
    bodies: flangedEval.bodies,
    evaluated: { nodes: flangedDoc.nodes },
    doc: flangedDoc,
    marker: null,
  });
  assert.equal(idleFlange, null, 'sheet-flange must clear active gizmo when editNode is null after Apply');

  const reeditFlange = resolveIdleEditCommand({
    active: null,
    sketch: null,
    rendering: false,
    drawing: false,
    measure: null,
    assemblyDraft: null,
    instanceCount: 0,
    selection: { faces: [], edges: [], bodies: [0] },
    editNode: 2,
    bodies: flangedEval.bodies,
    evaluated: { nodes: flangedDoc.nodes },
    doc: flangedDoc,
    marker: null,
  });
  assert.ok(reeditFlange, 'sheet-flange re-edit (editNode=2) must still mount edit command');

  const hemDoc: StudioDoc = {
    ...flangedDoc,
    nodes: [
      ...flangedDoc.nodes,
      { kind: 'sheet-hem', id: 'n3', parent: { node: 2, side: 'solid' }, edges: ['n2.tip|n2.leg.outer'], hemType: 'open', length: 10, gap: 2 },
    ],
    outputs: { b1: { node: 3, side: 'solid' } },
    nextId: 4,
  };
  const hemEval = evaluateDoc(hemDoc, 0);
  assert.ok(hemEval.ok);
  const idleHem = resolveIdleEditCommand({
    active: null,
    sketch: null,
    rendering: false,
    drawing: false,
    measure: null,
    assemblyDraft: null,
    instanceCount: 0,
    selection: { faces: [], edges: [], bodies: [0] },
    editNode: null,
    bodies: hemEval.bodies,
    evaluated: { nodes: hemDoc.nodes },
    doc: hemDoc,
    marker: null,
  });
  assert.equal(idleHem, null, 'sheet-hem must clear active gizmo when editNode is null after Apply');

  // 3) Hem re-edit i18n: Offset at start / Offset at end localize in KO
  assert.equal(translateNodeFieldLabel('ko', 'Offset at start'), '시작 오프셋');
  assert.equal(translateNodeFieldLabel('ko', 'Offset at end'), '끝 오프셋');
  const hemEditHtml = renderToString(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      createElement(NodeEditor, { nodes: hemDoc.nodes, index: 3, parameters: {}, onApply() {}, onClose() {}, onRefuse() {} }),
    ),
  );
  assert.ok(hemEditHtml.includes('시작 오프셋'), 'Hem NodeEditor must render KO 시작 오프셋');
  assert.ok(hemEditHtml.includes('끝 오프셋'), 'Hem NodeEditor must render KO 끝 오프셋');
  assert.ok(!hemEditHtml.includes('>Offset at start<'), 'Hem NodeEditor visible label must not leak English Offset at start');
  assert.ok(!hemEditHtml.includes('>Offset at end<'), 'Hem NodeEditor visible label must not leak English Offset at end');

  // 4) Louver defaults on 80x60 flanged plate start valid (both base top face with near-edge pick & flange wall face)
  //    AND out-of-bounds Louver hint localizes in KO.
  const louverCmd = commands.find(c => c.id === 'sheet-louver')!;
  const topFaceIdx = flangedBody.mesh.faces.findIndex(f => f.name === 'n1.top');
  const flangeWallIdx = flangedBody.mesh.faces.findIndex(f => f.name === 'n2.leg.outer');
  assert.ok(topFaceIdx >= 0 && flangeWallIdx >= 0);

  const topCtx: Ctx = {
    doc: flangedDoc,
    bodies: flangedEval.bodies,
    selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] },
    pick: [40, 52, 2], // Near the flange bend!
  };
  const seededTop = seedSheetFormingUv('sheet-louver', topCtx, louverCmd.defaults!(topCtx));
  const evTopLouver = evaluateDoc(louverCmd.build!(topCtx, seededTop), 0);
  assert.equal(evTopLouver.ok, true, `Louver defaults on flanged top face must evaluate cleanly, got: ${!evTopLouver.ok ? JSON.stringify(evTopLouver.error) : ''}`);

  const wallCtx: Ctx = {
    doc: flangedDoc,
    bodies: flangedEval.bodies,
    selection: { faces: [{ body: 0, face: flangeWallIdx }], edges: [], bodies: [] },
  };
  const seededWall = seedSheetFormingUv('sheet-louver', wallCtx, louverCmd.defaults!(wallCtx));
  const evWallLouver = evaluateDoc(louverCmd.build!(wallCtx, seededWall), 0);
  assert.equal(evWallLouver.ok, true, `Louver defaults on flange wall face must evaluate cleanly, got: ${!evWallLouver.ok ? JSON.stringify(evWallLouver.error) : ''}`);

  const koLouverHint = localizeExtraValidationHint(
    'Reduce louver length, width, or count, or move Center U/V away from edges, bends, and cutouts.',
    'ko',
  );
  assert.equal(koLouverHint, studioT('ko', 'diagnostic.louverExceedsFace.hint'));

  // 5) Flange bend radius slider max must stay capped at 25 (not blow up to 125) when invalid 50 mm is entered
  const cappedMax = resolveHudQuickSliderFallbackMax({
    cmdId: 'sheet-flange',
    fieldKey: 'r',
    curNum: 50,
    previewError: true,
    values: { length: 20, r: 50 },
    defaultNum: 0,
  });
  assert.equal(cappedMax, 25, `invalid 50 mm flange bend radius must not expand slider max to 125, got ${cappedMax}`);

  // 5b) commandNumberRule upper bounds must cap fallback slider max across Surface, Plastic, and Frame Labs (#1984, #1985, #1991, #1992, #1993, #2000)
  const boundedCases: readonly [string, string, number, boolean, number][] = [
    ['snap-fit', 'width', 99999, false, 100],
    ['snap-fit', 'beamLength', 99999, false, 200],
    ['snap-fit', 'baseThickness', 9999, false, 50],
    ['end-cap', 'thickness', 9999, false, 100],
    ['frame-base-plate', 'width', 9999, false, 1000],
    ['frame-member', 't', 9999, false, 200],
    ['offset-surface', 'distance', 99999, false, 1000],
    ['sheet-base', 'k', 99, false, 1],
    ['thicken', 't', 9999, false, 200],
    ['thicken', 't', 999999, true, 25],
    ['face-knurl', 'count', 999, false, 64],
  ];
  for (const [cmdId, fieldKey, curNum, previewError, expected] of boundedCases) {
    const actual = resolveHudQuickSliderFallbackMax({ cmdId, fieldKey, curNum, previewError, defaultNum: 5 });
    assert.equal(actual, expected, `${cmdId}.${fieldKey} (cur=${curNum}, err=${previewError}) expected cap ${expected}, got ${actual}`);
  }

  // 6) Sheet Plate / rectangle sketch Width (`w`) has a slider matching Depth (`d`) in NodeEditor
  const sketchEditHtml = renderToString(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      createElement(NodeEditor, { nodes: flangedDoc.nodes, index: 0, parameters: {}, onApply() {}, onClose() {}, onRefuse() {} }),
    ),
  );
  const sliderCount = (sketchEditHtml.match(/type="range"/g) ?? []).length;
  assert.ok(sliderCount >= 2, `expected both Width (w) and Depth (d) sliders on rectangle sketch NodeEditor, got ${sliderCount}`);
});
