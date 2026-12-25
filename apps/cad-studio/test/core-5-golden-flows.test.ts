import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commands, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, starterDoc, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { defaultDrawing, type SheetLayout } from '@barocss/cad-model/drawing';
import { xyPlane, sketchShapes, type Polygon, type SketchNode, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { getRequiredReEditHandles } from '../src/app/commandSpecRegistry';
import { evaluateInlineFieldInput } from '../src/app/inlineDimensionHelper';
import { drawingBomRowsFromAssemblyReport, evaluateStudioSdkAssembly } from '../src/assembly/sdkAssemblyBridge';
import { syncAssemblyInstancesWithWorkspaceParts } from '../src/assembly/workspacePartSync';
import { isDrawingOnlyHistoryStep, registerDrawingUndoIsolation } from '../src/drawing/drawingUndoIsolation';
import { translateHudFieldLabel, translateHudStepText, translateNodeChoiceLabel } from '../src/i18n/fieldsRibbonI18n';
import {
  createBlankConfigurationRow,
  materializeDesignRow,
  syncRowsToDocDesignTable,
} from '../src/ui/designTablePanelModel';
import { buildActivePartInstance } from '../src/ui/LibraryPanel';
import { resolveLiveMovePreviewTransform } from '../src/viewport/useStudioHistoryHandles';
import {
  applyLinePointAutoConstraints,
  attachAutoSnapGeometricConstraints,
  propagateCoincidentEndpointDrag,
} from '../src/sketch/autoSnapConstraints';
import { importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import {
  createDraftHistory,
  draftHistoryState,
  isSelectionOnlySketchChange,
  restoreDraftHistory,
} from '../src/sketch/draftHistory';
import { applyInlineSegmentDimensionToShapes } from '../src/sketch/inlineSegmentDimension';
import { getSketchGeometricConstraints, getSketchShapes } from '../src/sketch/sketch2dTransform';
import { shouldRefuseOpenChainOnFinish } from '../src/sketch/useSketchActions';
import { rebindFaceHostedSketches } from '../src/state/faceHostedSketchRebind';
import { createStudioHistoryControls } from '../src/state/studioHistoryControls';
import {
  commitStandardViewDrag,
  previewLayoutWithViewDelta,
  resolveOrthographicDragDeltas,
} from '../src/ui/drawing/sheetViewDrag';
import { resolveIdleEditCommand } from '../src/viewport/gizmos/historyEditGizmo';

const EMPTY_SELECTION: Selection = { faces: [], edges: [], vertices: [], bodies: [] };

function mkCtx(doc: StudioDoc, bodies: readonly BodyResult[], selection: Partial<Selection> = {}): Ctx {
  return {
    doc,
    bodies: [...bodies],
    selection: { ...EMPTY_SELECTION, ...selection },
  };
}

function makeSketchState(
  shapes: SketchShape[],
  activeIndex = shapes.length - 1,
  extra: Partial<SketchState> = {},
): SketchState {
  const shape = activeIndex >= 0 && activeIndex < shapes.length ? shapes[activeIndex]! : null;
  const done = shapes.filter((_, i) => i !== activeIndex);
  return {
    plane: xyPlane(),
    tool: 'select',
    shape,
    done,
    ...(shape ? { activeOutlineIndex: activeIndex } : {}),
    ...extra,
  };
}

function planeOfFace(face: {
  centroid: [number, number, number];
  normal: [number, number, number];
  exact?: { kind: 'plane'; o: [number, number, number]; n: [number, number, number] } | { kind: string };
}) {
  const origin: [number, number, number] = face.exact?.kind === 'plane' ? [...face.exact.o] : [...face.centroid];
  const rawN: [number, number, number] = face.exact?.kind === 'plane' ? [...face.exact.n] : [...face.normal];
  const nLen = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
  const normal: [number, number, number] = [rawN[0] / nLen, rawN[1] / nLen, rawN[2] / nLen];
  return { origin, normal, xAxis: [1, 0, 0] as [number, number, number] };
}

function makeBoxPartDoc(width: number, depth: number, height: number, centered = false): StudioDoc {
  const min: [number, number] = centered ? [-width / 2, -depth / 2] : [0, 0];
  const max: [number, number] = centered ? [width / 2, depth / 2] : [width, depth];
  const nodes: ModelNode[] = [
    { id: 'n0', kind: 'sketch', profile: 'rectangle', min, max },
    { id: 'n1', kind: 'extrude', sketch: 0, height },
  ];
  return { format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {}, nodes };
}

describe('5 Core M1/M2 CAD Golden Flows — Permanent Regression Gate', () => {
  it('Flow 1 (2D Sketch Lifecycle): Rectangle + Circle + Open Arc, auto-snap & Fix preservation, selection-only undo guard, 1-click open-path finish, Undo/Redo round-trip', () => {
    const doc = emptyDoc();

    // 1. Create Rectangle + Circle + Open Arc (bulge = 1 => semicircular open arc)
    const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
    const circle: SketchShape = { kind: 'circle', c: [65, 15], r: 10 };
    const openArc: Polygon = {
      kind: 'polygon',
      points: [[0, 45], [30, 45]],
      closed: false,
      bulges: [1, 0],
    };

    // 2. Auto-snap origin Fix + H/V constraints + coincident endpoint propagation
    const p0 = applyLinePointAutoConstraints(null, [0, 0], { snapKind: 'origin' });
    const p1 = applyLinePointAutoConstraints(p0, [30, 0], { snapKind: null });
    assert.equal(p1.rules?.some(r => r.kind === 'fix' && r.point === 0), true, 'Origin snap must attach Fix rule');
    assert.deepEqual(p1.hv?.h, [0], 'Horizontal line must receive H auto-constraint');

    const snappedLine: Polygon = { kind: 'polygon', points: [[30, 0], [50, 20]], closed: false, bulges: [0, 0] };
    const withCoinc = attachAutoSnapGeometricConstraints(
      makeSketchState([p1, snappedLine], 1),
      snappedLine,
      [30, 0],
      'end',
      false,
    );
    const geomConstraints = getSketchGeometricConstraints(withCoinc);
    assert.equal(
      geomConstraints.some(c => c.kind === 'coincident' && c.shapeIndices.includes(0) && c.shapeIndices.includes(1)),
      true,
      'Endpoint auto-snap must persist coincident geometric constraint',
    );
    const movedP1: Polygon = { ...p1, points: [[0, 0], [36, 0]] };
    const propagated = propagateCoincidentEndpointDrag([movedP1, snappedLine], 0, [30, 0], [36, 0], geomConstraints);
    assert.deepEqual((propagated[1] as Polygon).points[0], [36, 0], 'Coincident endpoint drag must propagate');

    // 3. Fix constraint preserved on driving dimension edit (refused instead of stripping Fix)
    const fixedLine: Polygon = {
      kind: 'polygon',
      points: [[0, 0], [25, 0]],
      closed: false,
      bulges: [0, 0],
      hv: { h: [0], v: [] },
      rules: [
        { kind: 'fix', point: 0, at: [0, 0] },
        { kind: 'fix', point: 1, at: [25, 0] },
      ],
    };
    const fixedSketch = makeSketchState([fixedLine], 0);
    const net = importSketchToVectorNetwork(fixedSketch);
    const dimRes = applyInlineSegmentDimensionToShapes([fixedLine], net, net.segments[0]!.id, 40);
    assert.equal(dimRes.handled, true);
    assert.equal(dimRes.ok, false, 'Driving dimension on Fix-locked segment must refuse rather than strip Fix');
    assert.equal(fixedLine.rules?.filter(r => r.kind === 'fix').length, 2, 'Fix rules must remain intact');

    // 4. Selection click does NOT pollute draftHistory
    const skBefore = makeSketchState([rect, circle, openArc], 0);
    const skAfterSelect = makeSketchState([rect, circle, openArc], 1, { picked: [{ kind: 'circle', i: 0 }] });
    assert.equal(
      isSelectionOnlySketchChange(skBefore, skAfterSelect),
      true,
      'Pure selection / active-shape click must be classified as selection-only',
    );

    const skAfterRadiusEdit = makeSketchState(
      [rect, { kind: 'circle', c: [65, 15], r: 14 }, openArc],
      1,
    );
    assert.equal(
      isSelectionOnlySketchChange(skBefore, skAfterRadiusEdit),
      false,
      'Geometry mutation must NOT be classified as selection-only',
    );

    // 5. 1-click open-path finish (allowOpen: true default permits finishing open arc cleanly)
    assert.equal(
      shouldRefuseOpenChainOnFinish([openArc], {}),
      undefined,
      'Default 1-click finish (allowOpen !== false) must allow open-path arc without refusal',
    );
    assert.equal(
      shouldRefuseOpenChainOnFinish([openArc], {}, { allowOpen: true }),
      undefined,
      'Explicit allowOpen: true must allow open-path arc without refusal',
    );
    assert.ok(
      shouldRefuseOpenChainOnFinish([openArc], {}, { allowOpen: false }),
      'Explicit allowOpen: false must still detect open chain when closed profile is strictly required',
    );

    // 6. draftHistory Undo / Redo round-trip (selection click skipped, geometry edit undone & redone cleanly)
    const history = createDraftHistory();
    if (!isSelectionOnlySketchChange(skBefore, skAfterSelect)) {
      history.push(draftHistoryState(doc, skBefore), draftHistoryState(doc, skAfterSelect));
    }
    assert.equal(
      history.available(draftHistoryState(doc, skAfterSelect)).undo,
      false,
      'Selection click must leave draftHistory undo stack empty',
    );

    history.push(draftHistoryState(doc, skAfterSelect), draftHistoryState(doc, skAfterRadiusEdit));
    assert.equal(history.available(draftHistoryState(doc, skAfterRadiusEdit)).undo, true);

    const undoStep = history.undo(draftHistoryState(doc, skAfterRadiusEdit));
    assert.ok(undoStep, 'Undo step must exist after geometry edit');
    const undoneSketch = restoreDraftHistory(skAfterRadiusEdit, undoStep);
    const undoneCircle = getSketchShapes(undoneSketch).find(s => s.kind === 'circle');
    assert.ok(undoneCircle && undoneCircle.kind === 'circle' && undoneCircle.r === 10, 'Undo must restore r=10');

    const redoStep = history.redo(draftHistoryState(doc, undoneSketch));
    assert.ok(redoStep, 'Redo step must exist after Undo');
    const redoneSketch = restoreDraftHistory(undoneSketch, redoStep);
    const redoneCircle = getSketchShapes(redoneSketch).find(s => s.kind === 'circle');
    assert.ok(redoneCircle && redoneCircle.kind === 'circle' && redoneCircle.r === 14, 'Redo must restore r=14');
  });

  it('Flow 2 (3D Solid + Parent Chamfer TNP Re-Bind): 40x30x20 box -> 4 mm chamfer -> 45 deg face-hosted sketch -> extrude join boss -> edit chamfer 4->6 mm -> single unified valid solid', () => {
    const baseDoc = makeBoxPartDoc(40, 30, 20, true);
    const baseEval = evaluateDoc(baseDoc, 0);
    assert.ok(baseEval.ok && baseEval.bodies.length === 1, '40x30x20 box must evaluate cleanly');
    assert.ok(
      Math.abs((baseEval.bodies[0]!.volume ?? 0) - 24000) < 1e-2,
      `Expected base box volume 24000 mm³, got ${baseEval.bodies[0]!.volume}`,
    );

    // Pick top Y=-15 edge along X
    const topYEdge = baseEval.bodies[0]!.mesh.edges.find(
      e => Math.abs(e.a[2] - 20) < 1e-3 && Math.abs(e.b[2] - 20) < 1e-3
        && Math.abs(e.a[1] + 15) < 1e-3 && Math.abs(e.b[1] + 15) < 1e-3,
    );
    assert.ok(topYEdge && topYEdge.names.length > 0, 'Expected top Y=-15 edge on 40x30x20 box');

    // Chamfer 4 mm -> exact volume = 24000 - 0.5 * 4 * 4 * 40 = 23680 mm³
    const chamfer4Doc: StudioDoc = {
      ...baseDoc,
      nodes: [
        ...baseDoc.nodes,
        { id: 'n2', kind: 'chamfer', parent: { node: 1, side: 'solid' }, edges: [topYEdge.names[0]!], distance: 4 },
      ],
    };
    const ch4Eval = evaluateDoc(chamfer4Doc, 0);
    assert.ok(ch4Eval.ok && ch4Eval.bodies.length === 1, '4 mm chamfer must evaluate cleanly');
    assert.ok(
      Math.abs((ch4Eval.bodies[0]!.volume ?? 0) - 23680) < 1e-1,
      `Expected 4 mm chamfer volume 23680 mm³, got ${ch4Eval.bodies[0]!.volume}`,
    );

    const chamferFace4 = ch4Eval.bodies[0]!.mesh.faces.find(f => {
      const n = f.exact?.kind === 'plane' ? f.exact.n : f.normal;
      return Math.abs(n[0]) < 1e-3 && n[1] < -0.5 && n[2] > 0.5;
    });
    assert.ok(chamferFace4, 'Expected 45° chamfer face');
    const ch4Plane = planeOfFace(chamferFace4);

    // Face-hosted sketch on 45° chamfer face + extrude 5 mm + union join boss
    const beforeDoc: StudioDoc = {
      ...chamfer4Doc,
      nodes: [
        ...chamfer4Doc.nodes,
        {
          id: 'n3',
          kind: 'sketch',
          profile: 'rectangle',
          min: [-3, -1],
          max: [3, 1],
          on: { node: 2, side: 'solid' },
          plane: { origin: [...ch4Plane.origin], normal: [...ch4Plane.normal], xAxis: [...ch4Plane.xAxis] },
        },
        { id: 'n4', kind: 'extrude', sketch: 3, height: 5 },
        { id: 'n5', kind: 'union', left: { node: 2, side: 'solid' }, right: { node: 4, side: 'solid' } },
      ],
    };
    const beforeEval = evaluateDoc(beforeDoc, 0);
    assert.ok(beforeEval.ok && beforeEval.bodies.length === 1, 'Initial boss on 4 mm chamfer must be 1 unified solid');

    // Edit parent chamfer 4 -> 6 mm via rebindFaceHostedSketches
    const rawCandidate: StudioDoc = {
      ...beforeDoc,
      nodes: beforeDoc.nodes.map((n, idx) => (idx === 2 && n.kind === 'chamfer' ? { ...n, distance: 6 } : n)),
    };
    const reboundDoc = rebindFaceHostedSketches(beforeDoc, rawCandidate, 2);

    // Verify child sketch plane sits flush on updated 6 mm chamfer face
    const ch6Eval = evaluateDoc({ ...chamfer4Doc, nodes: reboundDoc.nodes.slice(0, 3) }, 0);
    assert.ok(ch6Eval.ok && ch6Eval.bodies.length === 1, '6 mm chamfer prefix must evaluate cleanly');
    const chamferFace6 = ch6Eval.bodies[0]!.mesh.faces.find(f => {
      const n = f.exact?.kind === 'plane' ? f.exact.n : f.normal;
      return Math.abs(n[0]) < 1e-3 && n[1] < -0.5 && n[2] > 0.5;
    });
    assert.ok(chamferFace6, 'Expected updated 6 mm 45° chamfer face');
    const ch6Plane = planeOfFace(chamferFace6);
    const reboundSketch = reboundDoc.nodes[3];
    assert.ok(reboundSketch?.kind === 'sketch' && reboundSketch.plane, 'Rebound sketch must preserve plane');
    const distToFace6 = Math.abs(
      (reboundSketch.plane.origin[0] - ch6Plane.origin[0]) * ch6Plane.normal[0]
      + (reboundSketch.plane.origin[1] - ch6Plane.origin[1]) * ch6Plane.normal[1]
      + (reboundSketch.plane.origin[2] - ch6Plane.origin[2]) * ch6Plane.normal[2],
    );
    assert.ok(distToFace6 < 1e-3, `Rebound sketch plane must sit flush on 6 mm chamfer face (dist=${distToFace6})`);

    // Full rebound document evaluates to a single unified strict-valid solid (zero floating/split pieces)
    const fullEval = evaluateDoc(reboundDoc, 0);
    assert.ok(
      fullEval.ok,
      `Rebound chamfer+sketch+extrude+union must evaluate cleanly: ${fullEval.ok ? '' : fullEval.error.detail}`,
    );
    assert.equal(fullEval.bodies.length, 1, 'Rebound union must produce exactly 1 unified solid (no floating boss)');
    // Expected volume: 24000 - 0.5*6*6*40 + 6*2*5 = 23280 + 60 = 23340 mm³
    assert.ok(
      Math.abs((fullEval.bodies[0]!.volume ?? 0) - 23340) < 5,
      `Expected unified solid volume ~23340 mm³, got ${fullEval.bodies[0]!.volume}`,
    );
  });

  it('Flow 3 (Direct Edit & Re-Edit Lifecycle): split-line -> offset-face (+5 mm -> 27,000 mm³) -> delete-face heal -> COMMAND_SPEC_REGISTRY re-edit handles -> Undo restores exact pre-edit volume', () => {
    const splitCmd = commands.find(c => c.id === 'split-line')!;
    const offsetCmd = commands.find(c => c.id === 'offset-face')!;
    const chamferCmd = commands.find(c => c.id === 'chamfer')!;
    const deleteFaceCmd = commands.find(c => c.id === 'delete-face')!;

    // 1. split-line partitions top face of 40x30x20 box into 2 faces with exact 24,000 mm³ preservation
    const box40 = makeBoxPartDoc(40, 30, 20, false);
    const ev40 = evaluateDoc(box40, 0);
    assert.ok(ev40.ok && ev40.bodies.length === 1);
    const top40Idx = ev40.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
    const splitCtx = mkCtx(box40, ev40.bodies, { faces: [{ body: 0, face: top40Idx }] });
    const splitDoc = splitCmd.build!(splitCtx, splitCmd.defaults!(splitCtx));
    const evSplit = evaluateDoc(splitDoc, 0);
    assert.ok(evSplit.ok && evSplit.bodies.length === 1, 'split-line must evaluate cleanly');
    assert.equal(
      evSplit.bodies[0]!.mesh.faces.filter(f => f.normal[2] > 0.9).length,
      2,
      'split-line must partition top face into 2 distinct half-faces',
    );
    assert.ok(
      Math.abs((evSplit.bodies[0]!.volume ?? 0) - 24000) < 1e-2,
      `split-line must preserve exact volume 24000 mm³, got ${evSplit.bodies[0]!.volume}`,
    );

    // 2. offset-face (+5 mm on 30x30x25 box = 22,500 mm³ -> exact 27,000 mm³)
    const box30 = makeBoxPartDoc(30, 30, 25, false);
    const evBox30 = evaluateDoc(box30, 0);
    assert.ok(evBox30.ok && evBox30.bodies.length === 1);
    assert.ok(Math.abs((evBox30.bodies[0]!.volume ?? 0) - 22500) < 1e-2);

    const top30Idx = evBox30.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
    const offsetCtx = mkCtx(box30, evBox30.bodies, { faces: [{ body: 0, face: top30Idx }] });
    const offsetDoc = offsetCmd.build!(offsetCtx, { ...offsetCmd.defaults!(offsetCtx), d: 5 });
    const evOffset = evaluateDoc(offsetDoc, 0);
    assert.ok(evOffset.ok && evOffset.bodies.length === 1, 'offset-face +5 mm must evaluate cleanly');
    assert.ok(
      Math.abs((evOffset.bodies[0]!.volume ?? 0) - 27000) < 1e-2,
      `Expected exact 27,000 mm³ after +5 mm offset-face, got ${evOffset.bodies[0]!.volume}`,
    );

    // 3. resolveIdleEditCommand exposes all required re-edit handles declared in COMMAND_SPEC_REGISTRY
    const offsetNodeIdx = offsetDoc.nodes.length - 1;
    const idleEdit = resolveIdleEditCommand({
      active: null,
      sketch: null,
      rendering: false,
      drawing: false,
      measure: null,
      assemblyDraft: null,
      instanceCount: 0,
      selection: EMPTY_SELECTION,
      editNode: offsetNodeIdx,
      bodies: evOffset.bodies,
      evaluated: offsetDoc,
      doc: offsetDoc,
      marker: null,
    });
    assert.ok(idleEdit, 'resolveIdleEditCommand must return an edit command for offset-face');
    const editCtx = mkCtx(offsetDoc, evOffset.bodies);
    const actualHandles = idleEdit.handles?.(editCtx, idleEdit.defaults?.(editCtx) ?? {}) ?? [];
    const actualKeys = new Set(actualHandles.map(h => h.key));
    for (const reqKey of getRequiredReEditHandles('offset-face')) {
      assert.ok(
        actualKeys.has(reqKey),
        `offset-face re-edit handles [${[...actualKeys].join(', ')}] missing required handle "${reqKey}"`,
      );
    }

    // 4. delete-face heal restores exact pre-chamfer volume (22,440 -> 22,500 mm³)
    const chCtx = mkCtx(box30, evBox30.bodies, { edges: [{ body: 0, edge: 0 }] });
    const chDoc = chamferCmd.build!(chCtx, { ...chamferCmd.defaults!(chCtx), d: 3 });
    const evCh = evaluateDoc(chDoc, 0);
    assert.ok(evCh.ok && evCh.bodies.length === 1);
    assert.ok((evCh.bodies[0]!.volume ?? 0) < 22500, 'Chamfer must remove material');

    const chFaceIdx = evCh.bodies[0]!.mesh.faces.findIndex(f => f.name?.startsWith('n2'));
    assert.ok(chFaceIdx >= 0, 'Expected chamfer face to heal');
    const delCtx = mkCtx(chDoc, evCh.bodies, { faces: [{ body: 0, face: chFaceIdx }] });
    const delDoc = deleteFaceCmd.build!(delCtx, {});
    const evDel = evaluateDoc(delDoc, 0);
    assert.ok(evDel.ok && evDel.bodies.length === 1, 'delete-face heal must evaluate cleanly');
    assert.ok(
      Math.abs((evDel.bodies[0]!.volume ?? 0) - 22500) < 1e-2,
      `Expected delete-face heal to restore exact 22,500 mm³, got ${evDel.bodies[0]!.volume}`,
    );

    // 5. Undo restores exact pre-edit volume (27,000 -> 22,500 mm³) and Redo restores 27,000 mm³
    let currentDoc = offsetDoc;
    const undoStack = [{ doc: box30 }];
    const redoStack: { doc: StudioDoc }[] = [];
    const makeControls = () => createStudioHistoryControls({
      document: {
        current: currentDoc,
        undo: undoStack,
        redo: redoStack,
        replay: forward => {
          if (!forward) {
            const popped = undoStack.pop();
            if (popped) {
              redoStack.push({ doc: currentDoc });
              currentDoc = popped.doc;
            }
          } else {
            const popped = redoStack.pop();
            if (popped) {
              undoStack.push({ doc: currentDoc });
              currentDoc = popped.doc;
            }
          }
        },
      },
      sketch: { editing: false, availability: null, replay: () => {} },
      cage: null,
      skeleton: null,
    });

    makeControls().replay(false);
    const evUndone = evaluateDoc(currentDoc, 0);
    assert.ok(evUndone.ok && Math.abs((evUndone.bodies[0]!.volume ?? 0) - 22500) < 1e-2, 'Undo must restore exact 22,500 mm³');

    makeControls().replay(true);
    const evRedone = evaluateDoc(currentDoc, 0);
    assert.ok(evRedone.ok && Math.abs((evRedone.bodies[0]!.volume ?? 0) - 27000) < 1e-2, 'Redo must restore exact 27,000 mm³');
  });

  it('Flow 4 (Assembly & BOM): grounded base + mated child -> 0 false interference on flush contact, positive volume on overlap, valid BOM rows with material & mass', () => {
    const basePart = makeBoxPartDoc(40, 40, 10, false);
    const childPart = makeBoxPartDoc(20, 20, 10, false);

    // 1. Flush contact assembly: child sits cleanly on top of base (z=10..20) with lock mate
    const flushAsmDoc: StudioDoc = {
      ...emptyDoc(),
      instances: [
        {
          id: 'inst_base',
          name: 'Base Plate',
          doc: basePart,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          grounded: true,
        },
        {
          id: 'inst_child',
          name: 'Mounted Block',
          doc: childPart,
          position: [10, 10, 10],
          rotation: [0, 0, 0],
          grounded: false,
        },
      ],
      mates: [
        {
          id: 'm_lock_1',
          kind: 'lock',
          a: { part: 'inst_base', face: 'n1.top', sig: { k: 'plane', p: [20, 20, 10], d: [0, 0, 1], s: 1600 } },
          b: { part: 'inst_child', face: 'n1.bottom', sig: { k: 'plane', p: [10, 10, 0], d: [0, 0, -1], s: 400 } },
        },
      ],
    };

    const flushReport = evaluateStudioSdkAssembly(flushAsmDoc, [], {
      assemblyName: 'GoldenFlushAssembly',
      bomMode: 'flat',
      computeExactVolume: true,
    });
    assert.ok(flushReport, 'Flush assembly must evaluate cleanly');
    assert.notEqual(flushReport.solved.status, 'conflicting', 'Flush mated assembly must not be conflicting');
    assert.equal(flushReport.solved.degreesOfFreedom, 0, 'Lock-mated assembly must resolve to 0 DOF');
    assert.equal(
      flushReport.interference.hasInterference,
      false,
      `Flush contact must report 0 false interference (got vol=${flushReport.interference.totalInterferenceVolumeMm3})`,
    );
    assert.equal(flushReport.interference.totalInterferenceVolumeMm3, 0);

    // 2. Overlapping assembly: child penetrates 3 mm into base (z=7..17 -> overlap = 20*20*3 = 1,200 mm³)
    const overlapAsmDoc: StudioDoc = {
      ...emptyDoc(),
      instances: [
        {
          id: 'inst_base',
          name: 'Base Plate',
          doc: basePart,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          grounded: true,
        },
        {
          id: 'inst_child',
          name: 'Mounted Block',
          doc: childPart,
          position: [10, 10, 7],
          rotation: [0, 0, 0],
          grounded: true,
        },
      ],
    };
    const overlapReport = evaluateStudioSdkAssembly(overlapAsmDoc, [], {
      assemblyName: 'GoldenOverlapAssembly',
      bomMode: 'flat',
      computeExactVolume: true,
    });
    assert.ok(overlapReport, 'Overlap assembly must evaluate cleanly');
    assert.equal(overlapReport.interference.hasInterference, true, 'Overlapping assembly must detect clash');
    assert.ok(
      Math.abs(overlapReport.interference.totalInterferenceVolumeMm3 - 1200) < 5,
      `Expected overlap interference volume ~1200 mm³, got ${overlapReport.interference.totalInterferenceVolumeMm3}`,
    );

    // 3. BOM rows non-empty with valid material and positive mass
    assert.ok(flushReport.bom.rows.length >= 2, `Expected >= 2 BOM rows, got ${flushReport.bom.rows.length}`);
    for (const row of flushReport.bom.rows) {
      assert.ok(row.name.trim().length > 0, 'BOM row must have non-empty name');
      assert.ok(row.material.trim().length > 0, `BOM row "${row.name}" must have valid material`);
      assert.ok(row.quantity >= 1, `BOM row "${row.name}" must have quantity >= 1`);
      assert.ok(Number.isFinite(row.totalMassKg) && row.totalMassKg > 0, `BOM row "${row.name}" must have positive mass`);
    }
    const drawingBom = drawingBomRowsFromAssemblyReport(flushReport.bom);
    assert.equal(drawingBom.length, flushReport.bom.rows.length);
    assert.ok(drawingBom.every(r => r.massGrams !== undefined && r.massGrams > 0), 'Drawing BOM rows must carry positive massGrams');
  });

  it('Flow 5 (2D Drawing Isolation & View Alignment): drag FRONT base view keeps TOP X-aligned and RIGHT Y-aligned; Drawing-only Undo preserves upstream 3D fillet', () => {
    const layout: SheetLayout = {
      size: [297, 210],
      scale: 1,
      fits: true,
      frame: [10, 10, 287, 200],
      title: [167, 168, 287, 200],
      views: {
        top: { id: 'top', scale: 1, origin: [50, 60], box: [30, 20, 110, 70] },
        front: { id: 'front', scale: 1, origin: [50, 140], box: [30, 100, 110, 150] },
        right: { id: 'right', scale: 1, origin: [170, 140], box: [150, 100, 220, 150] },
        iso: { id: 'iso', scale: 1, origin: [170, 60], box: [150, 20, 230, 80] },
      },
    };

    // 1. Dragging FRONT by [+12, -8] locks TOP in X (+12, 0) and RIGHT in Y (0, -8)
    const deltas = resolveOrthographicDragDeltas('front', [12, -8]);
    assert.deepEqual(deltas, {
      front: [12, -8],
      top: [12, 0],
      right: [0, -8],
    });

    const previewFront = previewLayoutWithViewDelta(layout, 'front', deltas.front!);
    const previewTop = previewLayoutWithViewDelta(previewFront, 'top', deltas.top!);
    const previewAll = previewLayoutWithViewDelta(previewTop, 'right', deltas.right!);
    assert.equal(previewAll.views.top.origin[0], previewAll.views.front.origin[0], 'TOP must stay X-aligned with FRONT');
    assert.equal(previewAll.views.right.origin[1], previewAll.views.front.origin[1], 'RIGHT must stay Y-aligned with FRONT');

    // 2. Drawing-only Undo never deletes upstream 3D model features (fillet preserved)
    const base3dDoc = starterDoc();
    const docWithFillet: StudioDoc = {
      ...base3dDoc,
      nodes: [...base3dDoc.nodes, { kind: 'fillet', radius: 4, edges: [] } as unknown as StudioDoc['nodes'][number]],
    };
    const docAfterFrontMove: StudioDoc = {
      ...docWithFillet,
      drawing: commitStandardViewDrag(defaultDrawing(), 'front', [12, -8]),
    };

    assert.equal(isDrawingOnlyHistoryStep(docWithFillet, docAfterFrontMove), true);
    assert.equal(isDrawingOnlyHistoryStep(base3dDoc, docWithFillet), false);

    let currentDoc = docAfterFrontMove;
    const undoStack = [{ doc: base3dDoc }, { doc: docWithFillet }];
    const redoStack: { doc: StudioDoc }[] = [];
    const blocked: string[] = [];

    const dispose = registerDrawingUndoIsolation(dir => blocked.push(dir));
    try {
      const makeControls = () => createStudioHistoryControls({
        document: {
          current: currentDoc,
          undo: undoStack,
          redo: redoStack,
          replay: forward => {
            if (!forward) {
              const popped = undoStack.pop();
              if (popped) {
                redoStack.push({ doc: currentDoc });
                currentDoc = popped.doc;
              }
            }
          },
        },
        sketch: { editing: false, availability: null, replay: () => {} },
        cage: null,
        skeleton: null,
      });

      // 1st Undo reverses the Drawing FRONT view drag
      const ctrl1 = makeControls();
      assert.equal(ctrl1.undo.disabled, false);
      ctrl1.replay(false);
      assert.equal(currentDoc, docWithFillet);
      assert.equal(currentDoc.nodes.some(n => n.kind === 'fillet'), true, '3D fillet must remain intact');

      // 2nd Undo hits upstream 3D fillet -> MUST BE BLOCKED in Drawing workspace!
      const ctrl2 = makeControls();
      assert.equal(ctrl2.undo.disabled, true, 'Undo into upstream 3D feature must be disabled in Drawing mode');
      ctrl2.replay(false);
      assert.equal(currentDoc, docWithFillet, 'Upstream 3D fillet must NEVER be undone from Drawing workspace');
      assert.deepEqual(blocked, ['undo']);
    } finally {
      dispose();
    }
  });

  it('Flow 6 (Parametric 2D Sketch Global Variable Binding -> Finish -> Extrude -> Config Switch -> Assembly/BOM Sync + Atomic Undo, #1707)', () => {
    // 1. Global parameters W=100, D=75, H=37.5
    const baseParamDoc: StudioDoc = {
      format: 'barocss-cad-model',
      schema: 3,
      units: 'mm',
      parameters: { W: 100, D: 75, H: 37.5 },
      parameterExpressions: { D: 'W * 0.75', H: 'D / 2' },
      nodes: [
        {
          id: 'n0',
          kind: 'sketch',
          profile: 'rectangle',
          min: [0, 0],
          max: [{ parameter: 'W' }, { expr: 'W / 2' }],
        } as unknown as SketchNode,
        { id: 'n1', kind: 'extrude', sketch: 0, height: { parameter: 'H' } } as unknown as ModelNode,
      ],
    };

    // Re-entering '=W' or 'W/2' on a dimension already bound to W must NOT falsely report self-reference cycle
    const rebindW = evaluateInlineFieldInput({
      raw: '=W',
      doc: baseParamDoc,
      unitKind: 'linear',
      targetParameterName: null,
    });
    assert.equal(rebindW.error, null, 'Re-entering "=W" on a sketch dimension must succeed without circular error');
    assert.equal(rebindW.parsed.kind, 'expr');
    assert.equal(rebindW.parsed.value, 100);

    const halfW = evaluateInlineFieldInput({
      raw: 'W/2',
      doc: baseParamDoc,
      unitKind: 'linear',
      targetParameterName: null,
    });
    assert.equal(halfW.error, null);
    assert.equal(halfW.parsed.kind, 'expr');
    assert.equal(halfW.parsed.value, 50);

    // Explicit self-referential assignment 'W = W + 1' must still be refused
    const realCycle = evaluateInlineFieldInput({
      raw: 'W = W + 1',
      doc: baseParamDoc,
      unitKind: 'linear',
      targetParameterName: null,
    });
    assert.ok(realCycle.error && /Circular dependency/i.test(realCycle.error), 'Real assignment cycle W = W + 1 must still refuse');

    // 2. Finishing parametric sketch & inspecting its shapes with doc.parameters must NOT throw [PARAMETER_UNKNOWN]
    const skNode = baseParamDoc.nodes[0] as SketchNode;
    const reopened = sketchShapes(skNode, baseParamDoc.parameters);
    assert.ok(reopened.shape, 'sketchShapes with doc.parameters must resolve W and W/2 cleanly');

    const baseEval = evaluateDoc(baseParamDoc, 0);
    assert.ok(baseEval.ok && baseEval.bodies.length === 1);
    assert.ok(
      Math.abs((baseEval.bodies[0]!.volume ?? 0) - 100 * 50 * 37.5) < 1e-1,
      `Expected parametric solid volume 187500 mm³, got ${baseEval.bodies[0]!.volume}`,
    );

    // 3. Design Table: Compact (W=60, H=22.5) vs Heavy (W=120, H=45)
    const compactRow = { name: 'Compact', parameters: { W: 60, D: 45, H: 22.5 } };
    const heavyRow = { name: 'Heavy', parameters: { W: 120, D: 90, H: 45 } };
    const baselineRow = { name: 'Baseline', parameters: { W: 100, D: 75, H: 37.5 } };
    const initialRows = [baselineRow, compactRow, heavyRow];

    const partHeavy3Rows = syncRowsToDocDesignTable(
      materializeDesignRow(baseParamDoc, heavyRow),
      initialRows,
      'Heavy',
    );
    const partCompact3Rows = syncRowsToDocDesignTable(
      materializeDesignRow(baseParamDoc, compactRow),
      initialRows,
      'Compact',
    );

    // 4. Insert Compact Part Studio into Assembly 1 -> verify initial BOM mass
    const initialAsm: StudioDoc = { ...emptyDoc(), instances: [] };
    const instCompact = buildActivePartInstance(partCompact3Rows, 'Part Studio 1', undefined, initialAsm, 'tab-part-1');
    assert.ok(instCompact, 'buildActivePartInstance must create a linked workspace instance');
    const asmCompact: StudioDoc = { ...initialAsm, instances: [instCompact] };
    const bomCompact = evaluateStudioSdkAssembly(asmCompact, [], {
      assemblyName: 'ConfigSyncAsm',
      bomMode: 'flat',
      computeExactVolume: false,
    });
    assert.ok(bomCompact && bomCompact.bom.rows.length === 1);
    const compactMassKg = bomCompact.bom.rows[0]!.totalMassKg;
    assert.ok(compactMassKg > 0);

    // Switch Part Studio from Compact -> Heavy and sync Assembly instances
    const synced = syncAssemblyInstancesWithWorkspaceParts(asmCompact, [
      { tabId: 'tab-part-1', title: 'Part Studio 1', doc: partHeavy3Rows },
    ]);
    assert.equal(synced.changed, true, 'Switching Part Studio Compact -> Heavy must invalidate & update Assembly instance');
    assert.deepEqual(synced.updatedInstanceIds, [instCompact.id]);

    const bomHeavy = evaluateStudioSdkAssembly(synced.doc, [], {
      assemblyName: 'ConfigSyncAsm',
      bomMode: 'flat',
      computeExactVolume: false,
    });
    assert.ok(bomHeavy && bomHeavy.bom.rows.length === 1);
    const heavyMassKg = bomHeavy.bom.rows[0]!.totalMassKg;
    // Heavy (120*60*45 = 324,000 mm³) vs Compact (60*30*22.5 = 40,500 mm³) => exact 8x mass ratio
    const massRatio = heavyMassKg / compactMassKg;
    assert.ok(
      Math.abs(massRatio - 8) < 0.05,
      `Expected Heavy/Compact BOM mass ratio ~8x, got ${massRatio.toFixed(3)} (compact=${compactMassKg}, heavy=${heavyMassKg})`,
    );

    // 5. Atomic Undo: + Add Row (4 rows) then Apply Compact (4 rows) -> 1st Undo restores Heavy AND keeps 4th row
    const extraRow = createBlankConfigurationRow(partHeavy3Rows, initialRows);
    const fourRows = [...initialRows, extraRow];
    const docAfterAddRow = syncRowsToDocDesignTable(partHeavy3Rows, fourRows, 'Heavy');
    const docAfterApplyCompact = syncRowsToDocDesignTable(
      materializeDesignRow(docAfterAddRow, compactRow),
      fourRows,
      'Compact',
    );

    let currentDoc = docAfterApplyCompact;
    const undoStack = [{ doc: partHeavy3Rows }, { doc: docAfterAddRow }];
    const redoStack: { doc: StudioDoc }[] = [];
    const controls = createStudioHistoryControls({
      document: {
        current: currentDoc,
        undo: undoStack,
        redo: redoStack,
        replay: forward => {
          if (!forward) {
            const popped = undoStack.pop();
            if (popped) {
              redoStack.push({ doc: currentDoc });
              currentDoc = popped.doc;
            }
          }
        },
      },
      sketch: { editing: false, availability: null, replay: () => {} },
      cage: null,
      skeleton: null,
    });

    controls.replay(false);
    assert.equal(currentDoc.parameters.W, 120, '1st Undo must restore Heavy (W=120)');
    assert.equal(currentDoc.designTable?.rows.length, 4, '1st Undo must preserve the newly added 4th Config row');
  });

  it('Flow 7 (3D Move Live Preview Transform Delta + Localized HUD Labels, #1722)', () => {
    const box = makeBoxPartDoc(64, 32, 8, false);
    const ev = evaluateDoc(box, 0);
    assert.ok(ev.ok && ev.bodies.length === 1);

    const moveCmd = commands.find(c => c.id === 'move')!;
    const ctx = mkCtx(box, ev.bodies, { bodies: [0] });
    const defaults = moveCmd.defaults!(ctx);
    const vals10 = moveCmd.derive!(ctx, { ...defaults, x: 10 }, ['x']);

    // 1. Live preview transform matrix applies exact [+10, 0, 0] immediately before worker preview settles
    const live = resolveLiveMovePreviewTransform({
      active: { cmd: moveCmd, values: vals10, preview: 'busy' },
      cmdBody: 0,
      bodyDrag: null,
      previewBodies: null,
      previewFor: null,
    });
    assert.equal(live.usingLiveMoveTransform, true);
    assert.ok(live.transforms?.has(0), 'Move preview must immediately provide a 4x4 transform matrix for body 0');
    const m = live.transforms!.get(0)!;
    assert.equal(m[12], 10, 'Transform matrix tx must equal +10 mm');
    assert.equal(m[13], 0, 'Transform matrix ty must equal 0 mm');
    assert.equal(m[14], 0, 'Transform matrix tz must equal 0 mm');

    // 2. Once worker preview settles for the exact values, live transform clears (no double translation)
    const settled = resolveLiveMovePreviewTransform({
      active: { cmd: moveCmd, values: vals10, preview: 'ok' },
      cmdBody: 0,
      bodyDrag: null,
      previewBodies: ev.bodies,
      previewFor: JSON.stringify(vals10),
    });
    assert.equal(settled.usingLiveMoveTransform, false);
    assert.equal(settled.transforms, null, 'Settled move preview must clear drag transform to avoid double translation');

    // 3. Built translate node evaluates to exact +10 mm shift
    const movedDoc = moveCmd.build!(ctx, vals10);
    const movedEv = evaluateDoc(movedDoc, 0);
    assert.ok(movedEv.ok && movedEv.bodies.length === 1);
    assert.ok(Math.abs(movedEv.bodies[0]!.mesh.bounds.min[0] - 10) < 1e-3);
    assert.ok(Math.abs(movedEv.bodies[0]!.mesh.bounds.max[0] - 74) < 1e-3);

    // 4. Korean HUD localization guard (#1722)
    assert.equal(translateHudFieldLabel('ko', 'To X'), '목표 X');
    assert.equal(translateHudFieldLabel('ko', 'To Y'), '목표 Y');
    assert.equal(translateHudFieldLabel('ko', 'To Z'), '목표 Z');
    assert.equal(translateHudFieldLabel('ko', 'Region'), '영역');
    assert.equal(translateNodeChoiceLabel('ko', 'All regions'), '모든 영역');
    assert.equal(translateNodeChoiceLabel('ko', 'Z axis'), 'Z축');
    assert.equal(translateHudStepText('ko', 'all 3 regions'), '전체 3개 영역');
    assert.equal(translateHudStepText('ko', 'sketch Y'), '스케치 Y축');
    assert.equal(
      translateHudStepText('ko', 'World Z — or click any straight edge / cylinder to pick a custom axis'),
      '월드 Z축 — 직선 모서리/원통 클릭으로 사용자 축 지정',
    );
  });
});
