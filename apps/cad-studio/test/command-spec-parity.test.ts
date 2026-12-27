import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commands, editFields, type Command, type Ctx, type Field, type Selection, type Values } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import {
  COMMAND_SPEC_REGISTRY,
  getCommandFieldBounds,
  getCommandFieldUnit,
  getCommandSpec,
  getCommandSpecsByDomain,
  getRequiredReEditHandles,
  type CommandFieldUnit,
  type RegisteredCommandId,
} from '../src/app/commandSpecRegistry';
import {
  commandNumberRule,
  featureNumberBounds,
  featureNumberInvalid,
  historyNumberRule,
} from '../src/app/featureNumberInput';
import * as historyEditGizmo from '../src/viewport/gizmos/historyEditGizmo';
import * as torusHistoryEdit from '../src/app/torusHistoryEdit';
import { enMessages, koMessages } from '../src/i18n/locales/index';
import { t as studioT } from '../src/i18n/studioI18n';

const EXPECTED_PHASE_2_COMMAND_IDS: readonly RegisteredCommandId[] = [
  // Core (12)
  'extrude',
  'hole',
  'fillet',
  'chamfer',
  'shell',
  'draft',
  'revolve',
  'sweep',
  'loft',
  'linear-pattern',
  'circular-pattern',
  'offset-face',
  // Sheet Metal (9)
  'sheet-base',
  'sheet-flange',
  'sheet-hem',
  'sheet-jog',
  'sheet-corner-relief',
  'sheet-louver',
  'sheet-gusset',
  'sheet-bead',
  'sheet-lofted-flange',
  // Surface (4)
  'offset-surface',
  'surface-revolve',
  'surface-sweep',
  'thicken',
  // Plastics (5)
  'lip-groove',
  'panel-cutout',
  'vent',
  'snap-fit',
  'mounting-boss',
  // Structural Frames (5)
  'frame',
  'frame-member',
  'end-cap',
  'gusset',
  'weld-bead',
  // Secondary Modeling (5)
  'scale',
  'move',
  'torus',
  'thin-extrude',
  'split',
];

const EMPTY_SELECTION: Selection = { faces: [], edges: [], vertices: [], bodies: [] };

function mkCtx(doc: StudioDoc, bodies: readonly BodyResult[], selection: Partial<Selection> = {}): Ctx {
  return {
    doc,
    bodies: [...bodies],
    selection: { ...EMPTY_SELECTION, ...selection },
  };
}

function makeBaseBox(w = 40, d = 40, h = 20): { doc: StudioDoc; bodies: BodyResult[]; topFaceIdx: number; sideFaceIdx: number } {
  const boxCmd = commands.find(c => c.id === 'box')!;
  const emptyCtx = mkCtx(emptyDoc(), []);
  const doc = boxCmd.build!(emptyCtx, { ...boxCmd.defaults!(emptyCtx), w, d, h });
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 1, 'canonical base box must evaluate cleanly');
  const faces = ev.bodies[0]!.mesh.faces;
  const topFaceIdx = faces.findIndex(f => f.normal[2] > 0.9);
  const sideFaceIdx = faces.findIndex(f => Math.abs(f.normal[2]) < 0.1);
  assert.ok(topFaceIdx >= 0 && sideFaceIdx >= 0, 'canonical box must have top and side faces');
  return { doc, bodies: ev.bodies, topFaceIdx, sideFaceIdx };
}

function makeSheetPlate(): {
  doc: StudioDoc;
  bodies: BodyResult[];
  topFaceIdx: number;
  topEdgeIdx: number;
  vertEdgeIdx: number;
  topZ: number;
} {
  const skRect = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-40, -30], max: [40, 30], plane: xyPlane() });
  const spCmd = commands.find(c => c.id === 'sheet-plate')!;
  const spCtx = mkCtx(skRect, [], { sketches: [0] });
  const doc = spCmd.build!(spCtx, spCmd.defaults!(spCtx));
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 1, 'canonical sheet plate must evaluate cleanly');
  const mesh = ev.bodies[0]!.mesh;
  const topFaceIdx = mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const topEdgeIdx = mesh.edges.findIndex(e => e.a[2] > 0.5 && e.b[2] > 0.5);
  const vertEdgeIdx = mesh.edges.findIndex(e => Math.abs(e.a[0] - e.b[0]) < 1e-4 && Math.abs(e.a[1] - e.b[1]) < 1e-4);
  assert.ok(topFaceIdx >= 0 && topEdgeIdx >= 0 && vertEdgeIdx >= 0, 'canonical sheet plate must expose top face, top edge, and corner edge');
  return { doc, bodies: ev.bodies, topFaceIdx, topEdgeIdx, vertEdgeIdx, topZ: mesh.bounds.max[2] };
}

function makeSheetFlange(): { doc: StudioDoc; bodies: BodyResult[]; bendFaceIdx: number } {
  const sp = makeSheetPlate();
  const flCmd = commands.find(c => c.id === 'sheet-flange')!;
  const flCtx = mkCtx(sp.doc, sp.bodies, { edges: [{ body: 0, edge: sp.topEdgeIdx }] });
  const doc = flCmd.build!(flCtx, flCmd.defaults!(flCtx));
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 1, 'canonical sheet flange must evaluate cleanly');
  const bendFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'curved' || f.exact?.kind === 'cylinder');
  assert.ok(bendFaceIdx >= 0, 'canonical sheet flange must have a bend face');
  return { doc, bodies: ev.bodies, bendFaceIdx };
}

function makeSurfaceExtrude(): { doc: StudioDoc; bodies: BodyResult[] } {
  const skRect = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-20, -15], max: [20, 15], plane: xyPlane() });
  const seCmd = commands.find(c => c.id === 'surface-extrude')!;
  const seCtx = mkCtx(skRect, [], { sketches: [0] });
  const doc = seCmd.build!(seCtx, seCmd.defaults!(seCtx));
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length >= 1, 'canonical surface-extrude must evaluate cleanly');
  return { doc, bodies: ev.bodies };
}

function makeFrame(): { doc: StudioDoc; bodies: BodyResult[] } {
  const frCmd = commands.find(c => c.id === 'frame')!;
  const frCtx = mkCtx(emptyDoc(), []);
  const doc = frCmd.build!(frCtx, frCmd.defaults!(frCtx));
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length >= 2, 'canonical frame must evaluate cleanly');
  return { doc, bodies: ev.bodies };
}

interface CanonicalFixture {
  readonly commandId: RegisteredCommandId;
  readonly createCmd: Command | undefined;
  readonly createCtx: Ctx;
  readonly doc: StudioDoc;
  readonly bodies: BodyResult[];
  readonly targetNodeIndex: number;
}

function buildCanonicalFixture(commandId: RegisteredCommandId): CanonicalFixture {
  const xy = xyPlane();
  const xz = { origin: [0, 0, 0] as [number, number, number], normal: [0, -1, 0] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };
  const xy20 = { origin: [0, 0, 20] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };

  // ── Core 12 ─────────────────────────────────────────────────────────────────
  if (commandId === 'extrude') {
    const skDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-10, -10], max: [10, 10], plane: xy });
    const createCmd = commands.find(c => c.id === 'extrude')!;
    const createCtx = mkCtx(skDoc, [], { sketches: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'extrude canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'revolve') {
    const skDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [10, 0], max: [20, 10], plane: xz });
    const createCmd = commands.find(c => c.id === 'revolve')!;
    const createCtx = mkCtx(skDoc, [], { sketches: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'revolve canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'sweep') {
    let swDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 3, plane: xy });
    swDoc = withNode(swDoc, {
      kind: 'sweep-curve',
      sketch: 0,
      name: 'Canonical rail',
      mode: 'exact-straight',
      path: {
        degree: 1,
        knots: [0, 0, 1, 1],
        controlPoints: [[0, 0, 0], [0, 0, 25]],
        weights: [1, 1],
      },
      sectionLaw: { twist: 15, scale: 1.2 },
    } as never);
    const ev = evaluateDoc(swDoc, 1, 4, false);
    const swBodies = ev.ok ? ev.bodies : [];
    const createCmd = commands.find(c => c.id === 'sweep-curve');
    const createCtx = mkCtx(swDoc, swBodies, { sketches: [0] });
    return { commandId, createCmd, createCtx, doc: swDoc, bodies: swBodies, targetNodeIndex: 1 };
  }
  if (commandId === 'loft') {
    let lDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-10, -10], max: [10, 10], plane: xy });
    lDoc = withNode(lDoc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 6, plane: xy20 });
    const createCmd = commands.find(c => c.id === 'loft')!;
    const createCtx = mkCtx(lDoc, [], { sketches: [0, 1] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'loft canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  // ── Sheet Metal (9) ─────────────────────────────────────────────────────────
  if (commandId === 'sheet-base') {
    const skRect = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-40, -30], max: [40, 30], plane: xy });
    const createCmd = commands.find(c => c.id === 'sheet-plate')!;
    const createCtx = mkCtx(skRect, [], { sketches: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'sheet-base canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'sheet-flange' || commandId === 'sheet-hem' || commandId === 'sheet-jog') {
    const sp = makeSheetPlate();
    const createCmd = commands.find(c => c.id === commandId)!;
    const createCtx = mkCtx(sp.doc, sp.bodies, { edges: [{ body: 0, edge: sp.topEdgeIdx }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, `${commandId} canonical doc must evaluate`);
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'sheet-corner-relief') {
    const sp = makeSheetPlate();
    const createCmd = commands.find(c => c.id === 'sheet-corner-relief')!;
    const createCtx = mkCtx(sp.doc, sp.bodies, { edges: [{ body: 0, edge: sp.vertEdgeIdx }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'sheet-corner-relief canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'sheet-louver') {
    const sp = makeSheetPlate();
    const createCmd = commands.find(c => c.id === 'sheet-louver')!;
    const createCtx = mkCtx(sp.doc, sp.bodies, { faces: [{ body: 0, face: sp.topFaceIdx }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'sheet-louver canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'sheet-gusset') {
    const fl = makeSheetFlange();
    const createCmd = commands.find(c => c.id === 'sheet-gusset')!;
    const createCtx = mkCtx(fl.doc, fl.bodies, { faces: [{ body: 0, face: fl.bendFaceIdx }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'sheet-gusset canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'sheet-bead') {
    const sp = makeSheetPlate();
    const createCmd = commands.find(c => c.id === 'sheet-bead')!;
    const createCtx = mkCtx(sp.doc, sp.bodies, { faces: [{ body: 0, face: sp.topFaceIdx }] });
    const doc = withNode(sp.doc, {
      kind: 'sheet-bead',
      parent: { node: 1, side: 'solid' },
      face: 'n1.top',
      points: [[-15, 0], [15, 0]],
      width: 6,
      depth: 2.5,
      draftAngle: 15,
      filletRadius: 1,
      endCondition: 'round',
      direction: 'up',
    } as never);
    const ev = evaluateDoc(doc, 1, 4, false);
    return { commandId, createCmd, createCtx, doc, bodies: ev.ok ? ev.bodies : sp.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'sheet-lofted-flange') {
    const createCmd = commands.find(c => c.id === 'sheet-lofted-flange')!;
    const createCtx = mkCtx(emptyDoc(), []);
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'sheet-lofted-flange canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  // ── Surface (4) ─────────────────────────────────────────────────────────────
  if (commandId === 'offset-surface') {
    const se = makeSurfaceExtrude();
    const createCmd = commands.find(c => c.id === 'offset-surface')!;
    const createCtx = mkCtx(se.doc, se.bodies, { faces: [{ body: 0, face: 0 }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'offset-surface canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'surface-revolve') {
    const skDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [10, 0], max: [20, 10], plane: xz });
    const createCmd = commands.find(c => c.id === 'surface-revolve')!;
    const createCtx = mkCtx(skDoc, [], { sketches: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'surface-revolve canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'surface-sweep') {
    let swSk = withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 4, plane: xy });
    swSk = withNode(swSk, { kind: 'sketch', profile: 'polygon', points: [[0, 0], [0, 15], [0, 30]], open: true, plane: xz } as never);
    const createCmd = commands.find(c => c.id === 'surface-sweep')!;
    const createCtx = mkCtx(swSk, [], { sketches: [0, 1] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    return { commandId, createCmd, createCtx, doc, bodies: ev.ok ? ev.bodies : [], targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'thicken') {
    const se = makeSurfaceExtrude();
    const createCmd = commands.find(c => c.id === 'thicken')!;
    const createCtx = mkCtx(se.doc, se.bodies, { bodies: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'thicken canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  // ── Plastics (5) ────────────────────────────────────────────────────────────
  if (commandId === 'lip-groove') {
    const box = makeBaseBox(60, 60, 30);
    const shCmd = commands.find(c => c.id === 'shell')!;
    const shCtx = mkCtx(box.doc, box.bodies, { faces: [{ body: 0, face: box.topFaceIdx }] });
    const shDoc = shCmd.build!(shCtx, { ...shCmd.defaults!(shCtx), t: 3 });
    const shEv = evaluateDoc(shDoc, 1, 4, false);
    assert.ok(shEv.ok, 'shelled box for lip-groove must evaluate');
    const rimZ = shEv.bodies[0]!.mesh.bounds.max[2];
    const rimFace = shEv.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9 && Math.abs(f.centroid[2] - rimZ) < 0.1);
    assert.ok(rimFace >= 0, 'shelled box must expose top rim face');
    const createCmd = commands.find(c => c.id === 'lip-groove')!;
    const createCtx = mkCtx(shDoc, shEv.bodies, { faces: [{ body: 0, face: rimFace }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'lip-groove canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'panel-cutout' || commandId === 'vent' || commandId === 'snap-fit' || commandId === 'mounting-boss') {
    const box = makeBaseBox(60, 60, 20);
    const createCmd = commands.find(c => c.id === commandId)!;
    const createCtx = mkCtx(box.doc, box.bodies, { faces: [{ body: 0, face: box.topFaceIdx }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, `${commandId} canonical doc must evaluate`);
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  // ── Structural Frames (5) ───────────────────────────────────────────────────
  if (commandId === 'frame' || commandId === 'frame-member') {
    const createCmd = commands.find(c => c.id === commandId)!;
    const createCtx = mkCtx(emptyDoc(), []);
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, `${commandId} canonical doc must evaluate`);
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'end-cap') {
    const fr = makeFrame();
    const createCmd = commands.find(c => c.id === 'end-cap')!;
    const createCtx = mkCtx(fr.doc, fr.bodies, { faces: [{ body: 0, face: 0 }] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'end-cap canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'gusset') {
    const fr = makeFrame();
    const createCmd = commands.find(c => c.id === 'gusset')!;
    const createCtx = mkCtx(fr.doc, fr.bodies, { bodies: [0, 4] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'gusset canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'weld-bead') {
    const fr = makeFrame();
    const gCmd = commands.find(c => c.id === 'gusset')!;
    const gCtx = mkCtx(fr.doc, fr.bodies, { bodies: [0, 4] });
    const gDoc = gCmd.build!(gCtx, gCmd.defaults!(gCtx));
    const gEv = evaluateDoc(gDoc, 1, 4, false);
    assert.ok(gEv.ok, 'frame+gusset for weld-bead must evaluate');
    const createCmd = commands.find(c => c.id === 'weld-bead')!;
    const createCtx = mkCtx(gDoc, gEv.bodies, { bodies: [gEv.bodies.length - 1] });
    const doc = withNode(gDoc, { kind: 'weld-bead', frame: 0, on: { gusset: 1 }, leg: 3 } as never);
    const ev = evaluateDoc(doc, 1, 4, false);
    return { commandId, createCmd, createCtx, doc, bodies: ev.ok ? ev.bodies : gEv.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  // ── Secondary Modeling (5) ──────────────────────────────────────────────────
  if (commandId === 'torus') {
    const createCmd = commands.find(c => c.id === 'torus')!;
    const createCtx = mkCtx(emptyDoc(), []);
    const defs = createCmd.defaults!(createCtx);
    const rawDoc = createCmd.build!(createCtx, defs);
    const doc = torusHistoryEdit.stampTorusMade(rawDoc, 0, defs);
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'torus canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }
  if (commandId === 'thin-extrude') {
    const skRect = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-20, -15], max: [20, 15], plane: xy });
    const createCmd = commands.find(c => c.id === 'thin-extrude')!;
    const createCtx = mkCtx(skRect, [], { sketches: [0] });
    const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
    const ev = evaluateDoc(doc, 1, 4, false);
    assert.ok(ev.ok, 'thin-extrude canonical doc must evaluate');
    return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
  }

  // Remaining box-based commands (core + scale/move/split)
  const box = makeBaseBox();
  const selMap: Record<string, Partial<Selection>> = {
    hole: { faces: [{ body: 0, face: box.topFaceIdx }] },
    fillet: { edges: [{ body: 0, edge: 0 }] },
    chamfer: { edges: [{ body: 0, edge: 0 }] },
    shell: { faces: [{ body: 0, face: box.topFaceIdx }] },
    draft: { faces: [{ body: 0, face: box.sideFaceIdx }] },
    'linear-pattern': { bodies: [0] },
    'circular-pattern': { bodies: [0] },
    'offset-face': { faces: [{ body: 0, face: box.topFaceIdx }] },
    scale: { bodies: [0] },
    move: { bodies: [0] },
    split: { bodies: [0] },
  };
  const createCmd = commands.find(c => c.id === commandId)!;
  const createCtx = mkCtx(box.doc, box.bodies, selMap[commandId] ?? {});
  const doc = createCmd.build!(createCtx, createCmd.defaults!(createCtx));
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.ok(ev.ok, `${commandId} canonical doc must evaluate`);
  return { commandId, createCmd, createCtx, doc, bodies: ev.bodies, targetNodeIndex: doc.nodes.length - 1 };
}

function fieldKindToSemanticUnit(kind: Field['kind']): CommandFieldUnit | undefined {
  if (kind === 'mm' || kind === 'deg' || kind === 'count' || kind === 'ratio') return kind;
  if (kind === 'choice') return 'enum';
  if (kind === 'toggle') return 'bool';
  return undefined;
}

describe('Command SSOT Registry Phase 2 — 40 Commands Parity Gate (Core + Sheet Metal + Surface + Plastics + Frames + Secondary)', () => {
  it('registers all 40 Phase 2 commands across 6 domains with unique IDs and collision-free lookup', () => {
    const ids = COMMAND_SPEC_REGISTRY.map(s => s.commandId);
    assert.deepEqual(ids, EXPECTED_PHASE_2_COMMAND_IDS);
    assert.equal(COMMAND_SPEC_REGISTRY.length, 40);

    // Domain breakdown parity
    assert.equal(getCommandSpecsByDomain('core').length, 12);
    assert.equal(getCommandSpecsByDomain('sheet-metal').length, 9);
    assert.equal(getCommandSpecsByDomain('surface').length, 4);
    assert.equal(getCommandSpecsByDomain('plastics').length, 5);
    assert.equal(getCommandSpecsByDomain('frames').length, 5);
    assert.equal(getCommandSpecsByDomain('secondary').length, 5);

    for (const spec of COMMAND_SPEC_REGISTRY) {
      assert.equal(getCommandSpec(spec.commandId), spec);
      for (const alias of spec.commandAliases ?? []) {
        assert.equal(getCommandSpec(alias), spec, `alias ${alias} must resolve to ${spec.commandId}`);
      }
      for (const kind of spec.historyNodeKinds) {
        assert.equal(getCommandSpec(kind), spec, `node kind ${kind} must resolve to ${spec.commandId}`);
      }
    }
    // Critical non-collision check: torus must never overwrite generic revolve
    assert.equal(getCommandSpec('revolve')?.commandId, 'revolve');
    assert.equal(getCommandSpec('torus')?.commandId, 'torus');
  });

  it('enforces create ↔ re-edit field unit & featureNumberInput bounds parity across all 40 commands', () => {
    for (const spec of COMMAND_SPEC_REGISTRY) {
      const fixture = buildCanonicalFixture(spec.commandId);
      const targetNode = fixture.doc.nodes[fixture.targetNodeIndex]!;
      const effectiveSpecKey = spec.commandId === 'torus' ? 'torus' : targetNode.kind;
      if (spec.commandId !== 'torus') {
        assert.ok(
          spec.historyNodeKinds.includes(targetNode.kind),
          `${spec.commandId}: built node kind "${targetNode.kind}" must be in historyNodeKinds`,
        );
      }

      const createFields = fixture.createCmd?.fields?.(fixture.createCtx, fixture.createCmd.defaults!(fixture.createCtx)) ?? [];
      const reEditFields = editFields(fixture.doc.nodes, fixture.targetNodeIndex, fixture.doc.parameters, undefined, { doc: fixture.doc });

      for (const fieldSpec of spec.fields) {
        assert.equal(getCommandFieldUnit(spec.commandId, fieldSpec.key), fieldSpec.unit);
        assert.equal(getCommandFieldUnit(effectiveSpecKey, fieldSpec.key), fieldSpec.unit);
        for (const alias of fieldSpec.reEditKeys ?? []) {
          assert.equal(getCommandFieldUnit(effectiveSpecKey, alias), fieldSpec.unit);
        }

        // Verify create field unit matches SSOT (never count→mm drift)
        const matchedCreate = createFields.find(f => f.key === fieldSpec.key);
        if (matchedCreate) {
          const createUnit = fieldKindToSemanticUnit(matchedCreate.kind);
          if (createUnit) {
            assert.equal(
              createUnit,
              fieldSpec.unit,
              `${spec.commandId}.${fieldSpec.key} create field kind "${matchedCreate.kind}" must match SSOT unit "${fieldSpec.unit}"`,
            );
          }
          if (fieldSpec.unit === 'count') {
            assert.notEqual(matchedCreate.kind, 'mm', `${spec.commandId}.${fieldSpec.key} count field must NEVER use mm`);
          }
        }

        // Verify re-edit field unit matches SSOT (never count→mm drift)
        const candidateKeys = [fieldSpec.key, ...(fieldSpec.reEditKeys ?? [])];
        const matchedReEdit = reEditFields.find(f => candidateKeys.includes(f.key));
        if (matchedReEdit && matchedReEdit.kind === 'number') {
          if (fieldSpec.unit === 'count') {
            assert.notEqual(
              matchedReEdit.unit,
              'mm',
              `${spec.commandId}.${matchedReEdit.key} re-edit count field must NEVER render as mm`,
            );
          } else if (fieldSpec.unit === 'deg') {
            assert.equal(
              matchedReEdit.unit,
              '°',
              `${spec.commandId}.${matchedReEdit.key} re-edit angle field must use °`,
            );
          } else if (fieldSpec.unit === 'mm') {
            assert.equal(
              matchedReEdit.unit,
              'mm',
              `${spec.commandId}.${matchedReEdit.key} re-edit length field must use mm`,
            );
          }
        }

        // Verify featureNumberInput create rule aligns with SSOT count & deg bounds
        const createRule = commandNumberRule(spec.commandId, fieldSpec.key);
        if (fieldSpec.unit === 'count' && fieldSpec.bounds?.integer && fieldSpec.bounds.min !== undefined && fieldSpec.bounds.max !== undefined) {
          assert.deepEqual(
            createRule,
            { intMin: fieldSpec.bounds.min, intMax: fieldSpec.bounds.max },
            `${spec.commandId}.${fieldSpec.key} commandNumberRule must enforce integer count bounds`,
          );
        }
        if (fieldSpec.bounds?.zeroNeutral && createRule) {
          assert.equal(
            featureNumberInvalid(0, createRule),
            false,
            `${spec.commandId}.${fieldSpec.key} is zeroNeutral and must accept 0`,
          );
        }
        if (fieldSpec.bounds?.signedOffset && createRule && !fieldSpec.bounds.nonzero) {
          assert.equal(
            featureNumberInvalid(-1, createRule),
            false,
            `${spec.commandId}.${fieldSpec.key} is signedOffset and must accept negative values`,
          );
        }
      }

      // Guard against polluted angle bounds across non-draft commands
      if (spec.commandId === 'revolve') {
        assert.deepEqual(getCommandFieldBounds('revolve', 'deg'), { min: 1, max: 360 });
        assert.deepEqual(featureNumberBounds(commandNumberRule('revolve', 'deg')), { min: 1, max: 360 });
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'deg')), { min: 1, max: 360 });
      }
      if (spec.commandId === 'surface-revolve') {
        assert.deepEqual(featureNumberBounds(commandNumberRule('surface-revolve', 'angle')), { min: 1, max: 360 });
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'angle')), { min: 1, max: 360 });
      }
      if (spec.commandId === 'surface-sweep') {
        assert.deepEqual(featureNumberBounds(commandNumberRule('surface-sweep', 'twistAngle')), { min: -720, max: 720 });
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'endScale')), { min: 0.05, max: 20 });
      }
      if (spec.commandId === 'circular-pattern') {
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'span')), { min: 1, max: 360 });
      }
      if (spec.commandId === 'sheet-flange') {
        assert.deepEqual(featureNumberBounds(commandNumberRule('sheet-flange', 'angle')), { min: 1, max: 179 });
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'angle')), { min: 1, max: 179 });
      }
      if (spec.commandId === 'sheet-hem') {
        assert.deepEqual(featureNumberBounds(commandNumberRule('sheet-hem', 'angle')), { min: 185, max: 270 });
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'angle')), { min: 185, max: 270 });
      }
      if (spec.commandId === 'sheet-jog') {
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'angle')), { min: 15, max: 90 });
      }
      if (spec.commandId === 'sheet-base') {
        assert.equal(commandNumberRule('sheet-base', 't'), 'positive');
        assert.equal(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 't'), 'positive');
      }
      if (spec.commandId === 'sheet-corner-relief') {
        assert.equal(commandNumberRule('sheet-corner-relief', 'size'), 'positive');
        assert.equal(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'size'), 'positive');
      }
      if (spec.commandId === 'end-cap') {
        assert.deepEqual(commandNumberRule('end-cap', 't'), { rangeMin: 0.5, rangeMax: 100, unit: 'mm' });
        assert.deepEqual(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'thickness'), { rangeMin: 0.5, rangeMax: 100, unit: 'mm' });
      }
      if (spec.commandId === 'gusset') {
        assert.equal(commandNumberRule('gusset', 'l1'), 'positive');
        assert.equal(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'l1'), 'positive');
      }
      if (spec.commandId === 'weld-bead') {
        assert.equal(commandNumberRule('weld-bead', 'leg'), 'positive');
        assert.equal(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'leg'), 'positive');
      }
      if (spec.commandId === 'frame' || spec.commandId === 'frame-member') {
        assert.deepEqual(featureNumberBounds(commandNumberRule(spec.commandId, 'roll')), { min: -360, max: 360 });
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'roll')), { min: -360, max: 360 });
      }
      if (spec.commandId === 'offset-surface') {
        assert.deepEqual(featureNumberBounds(commandNumberRule('offset-surface', 'distance')), { min: -1000, max: 1000 });
        assert.deepEqual(featureNumberBounds(historyNumberRule(fixture.doc.nodes, fixture.targetNodeIndex, 'distance')), { min: -1000, max: 1000 });
      }
      if (spec.commandId === 'draft') {
        assert.equal(getCommandFieldBounds('draft', 'deg')?.min, -44);
        assert.equal(getCommandFieldBounds('draft', 'deg')?.max, 44);
      }
    }
  });

  it('verifies reeditHandleWrapper exports and create ↔ re-edit 3D gizmo/handle parity across all 40 commands', () => {
    const gizmoExports = historyEditGizmo as Record<string, unknown>;
    const torusExports = torusHistoryEdit as Record<string, unknown>;

    for (const spec of COMMAND_SPEC_REGISTRY) {
      if (spec.reeditHandleWrapper) {
        const fn = gizmoExports[spec.reeditHandleWrapper] ?? torusExports[spec.reeditHandleWrapper];
        assert.equal(
          typeof fn,
          'function',
          `${spec.commandId}: declared reeditHandleWrapper "${spec.reeditHandleWrapper}" must be an exported function`,
        );
      }

      const createOnlySet = new Set((spec.createOnlyHandles ?? []).map(h => h.key));
      for (const h of spec.createOnlyHandles ?? []) {
        assert.ok(h.reason.trim().length >= 10, `${spec.commandId}: createOnlyHandle "${h.key}" must provide a clear reason`);
      }

      assert.ok(spec.reeditGizmo, `${spec.commandId}: all Phase 2 commands must mount a 3D re-edit gizmo`);

      const fixture = buildCanonicalFixture(spec.commandId);
      const idleEdit = historyEditGizmo.resolveIdleEditCommand({
        active: null,
        sketch: null,
        rendering: false,
        drawing: false,
        measure: null,
        assemblyDraft: null,
        instanceCount: 0,
        selection: EMPTY_SELECTION,
        editNode: fixture.targetNodeIndex,
        bodies: fixture.bodies,
        evaluated: fixture.doc,
        doc: fixture.doc,
        marker: null,
      });

      assert.ok(idleEdit, `${spec.commandId}: resolveIdleEditCommand must return an edit command on canonical re-edit`);
      const editCtx = mkCtx(fixture.doc, fixture.bodies);
      const editDefaults = idleEdit.defaults?.(editCtx) ?? {};

      // Check HandleSpec-based re-edit gizmos
      const gizmoKind = spec.reeditGizmoKind ?? 'handles';
      if (gizmoKind === 'handles' || gizmoKind === 'both') {
        const actualHandles = idleEdit.handles?.(editCtx, editDefaults) ?? [];
        const actualKeys = new Set(actualHandles.map(h => h.key));
        const requiredKeys = getRequiredReEditHandles(spec.commandId);
        assert.ok(
          requiredKeys.length > 0 || spec.requiredCreateHandles.every(h => createOnlySet.has(h)),
          `${spec.commandId}: must declare requiredReEditHandles for primary driving handles`,
        );
        for (const reqKey of requiredKeys) {
          assert.ok(
            actualKeys.has(reqKey),
            `${spec.commandId}: re-edit handles [${[...actualKeys].join(', ')}] missing required handle "${reqKey}"`,
          );
        }
      }

      // Check TransformGizmo-based re-edit gizmos (move, scale, split, sweep, surface-sweep, circular-pattern, linear-pattern)
      if (gizmoKind === 'transform' || gizmoKind === 'both') {
        const editBody = fixture.bodies[0];
        if (editBody) {
          const dragRef: { current: Values | null } = { current: null };
          const transformGizmo = historyEditGizmo.buildHistoryEditTransformGizmo({
            targetNode: fixture.doc.nodes[fixture.targetNodeIndex]!,
            editBody,
            idleDefaults: editDefaults,
            dragFrom: dragRef,
            startHistoryEdit: () => {},
            doc: fixture.doc,
            bodies: fixture.bodies,
          });
          assert.ok(
            transformGizmo,
            `${spec.commandId}: buildHistoryEditTransformGizmo must return a 3D TransformGizmo on canonical re-edit`,
          );
        }
      }
    }
  });

  it('verifies every registered undoLabelKey exists in BOTH en and ko locale JSON files across all 40 commands', () => {
    const enDict = enMessages as Record<string, string>;
    const koDict = koMessages as Record<string, string>;

    for (const spec of COMMAND_SPEC_REGISTRY) {
      const key = spec.undoLabelKey;
      assert.ok(
        Object.hasOwn(enDict, key) && enDict[key]!.trim().length > 0,
        `${spec.commandId}: undoLabelKey "${key}" missing or empty in EN locale JSON`,
      );
      assert.ok(
        Object.hasOwn(koDict, key) && koDict[key]!.trim().length > 0,
        `${spec.commandId}: undoLabelKey "${key}" missing or empty in KO locale JSON`,
      );
      assert.equal(studioT('en', key), enDict[key]);
      assert.equal(studioT('ko', key), koDict[key]);
    }
  });

  it('enforces Create <-> Re-Edit axis choice label parity (Rotate/Move/Pattern Z -> Z축, never Z 형상) and frame/cut-list KO i18n (#1742)', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { translateFieldChoiceLabel, translateNodeFieldLabel } = await import('../src/i18n/fieldsRibbonI18n');
    const { cutText } = await import('../src/ui/CutListDialog');
    const { overlayT } = await import('../src/i18n/overlayMenusI18n');

    // 1. Axis choice fields in KO must NEVER map 'Z' to sheet-metal 'Z 형상'
    for (const fieldKey of ['axis', 'rotateAxis', 'direction'] as const) {
      assert.equal(translateFieldChoiceLabel('ko', fieldKey, 'X'), 'X축');
      assert.equal(translateFieldChoiceLabel('ko', fieldKey, 'Y'), 'Y축');
      assert.equal(translateFieldChoiceLabel('ko', fieldKey, 'Z'), 'Z축');
      assert.notEqual(translateFieldChoiceLabel('ko', fieldKey, 'Z'), 'Z 형상');
      assert.equal(translateFieldChoiceLabel('en', fieldKey, 'Z'), 'Z');
    }
    // Non-axis profile choice still maps sheet-metal Z-profile cleanly
    assert.equal(translateFieldChoiceLabel('ko', 'profile', 'Z'), 'Z 형상');

    // 2. Both Hud.tsx (Create) and NodeEditor.tsx (Re-Edit) must route choice labels through translateFieldChoiceLabel
    const hudSrc = readFileSync(resolve(process.cwd(), 'src/ui/Hud.tsx'), 'utf8');
    const nodeEditorSrc = readFileSync(resolve(process.cwd(), 'src/ui/NodeEditor.tsx'), 'utf8');
    assert.ok(hudSrc.includes('translateFieldChoiceLabel('), 'Hud.tsx must use shared translateFieldChoiceLabel');
    assert.ok(nodeEditorSrc.includes('translateFieldChoiceLabel('), 'NodeEditor.tsx must use shared translateFieldChoiceLabel');

    // 3. Frame re-edit Point N X/Y/Z and Cut List trim / (by volume) localization
    assert.equal(translateNodeFieldLabel('ko', 'Point 1 X'), '점 1 X');
    assert.equal(translateNodeFieldLabel('ko', 'Point 4 Z'), '점 4 Z');
    assert.equal(translateNodeFieldLabel('en', 'Point 2 Y'), 'Point 2 Y');
    assert.equal(cutText({ end: 'start', kind: 'trim', mitre: null, bevel: 0, gap: 0 } as never, 'ko'), '트림');
    assert.equal(overlayT('ko', 'cutList.byVolume'), '(체적 기준)');
    assert.equal(studioT('ko', 'inspector.note.frameMember', { member: 8, total: 8, from: 8, to: 5 }), '프레임 부재 8/8: 점 8 → 점 5');
  });
});
