import assert from 'node:assert/strict';
import test from 'node:test';
import {
  openProfileOf,
  withIds,
  xyPlane,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { freeSketchProfile } from '../src/app/freeSketchProfile';
import { dispatchHeroContextAction } from '../src/ui/featureHeroModel';
import { disambiguateCombineBodyLabels } from '../src/app/combineCommand';
import { awaitingSelectionGuidance } from '../src/app/useFeatureDiagnostic';
import { sketchFinishInputs } from '../src/app/sketchControls';
import { collectSketchRegions } from '../src/sketch/vectorNetworkSketch';
import { reconcileSelectedRegionIds, resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';
import {
  applyCanvasDirectBend,
  exportVectorNetworkToSketchShapes,
  importSketchToVectorNetwork,
} from '../src/sketch/canvasVectorNetwork';
import {
  buildOpenPathSweepDocument,
  isOpenPathSketchNode,
  readOpenPathSweepMeta,
  resolveSelectedOpenPathSweepTarget,
  shouldAllowOpenSketchForCommand,
  syncDependentOpenPathSweeps,
  updateOpenPathSweepSection,
} from '../src/sketch/openPathSweepBridge';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
test('#397 P0: reconcileSelectedRegionIds maps raw Paint Bucket R1 across re-ordered/re-IDed finishSketch shapes', () => {
  const slot: SketchShape = { kind: 'slot', a: [-10, 0], b: [10, 0], r: 8 };
  const crossingArc: Polygon = {
    kind: 'polygon',
    points: [[-24, -4], [24, -4]],
    bulges: [-0.35, 0],
    closed: false,
    pending: false,
  };
  // Simulate the exact live mismatch: Paint Bucket collected regions on [crossingArc, slot]
  // while finishSketch (draftShapeOrder + sketchFinishInputs + withIds) places [slot, crossingArc]
  const rawShapes: SketchShape[] = [crossingArc, slot];
  const rawRegions = collectSketchRegions(rawShapes);
  assert.equal(rawRegions.length, 2);
  const pickedRegion = rawRegions[0];

  const draftSketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: slot,
    done: [crossingArc],
    activeOutlineIndex: 0,
  };
  const { joined, protectedShapes } = sketchFinishInputs(draftSketch);
  const finishingShapes = withIds(joined, undefined, protectedShapes);

  // Confirm raw picked ID fails WITHOUT reconciliation (exact #397 error!)
  const unreconciled = resolveSmartAutoRegionProfile(finishingShapes, {}, { selectedRegionIds: [pickedRegion.id] });
  assert.equal(unreconciled.ok, false, 'precondition: re-IDed shapes break raw region ID');

  // Reconcile by centroid/interiorPoint + area -> profile resolution succeeds cleanly!
  const reconciledIds = reconcileSelectedRegionIds(rawShapes, finishingShapes, [pickedRegion.id]);
  assert.ok(reconciledIds && reconciledIds.length === 1);
  const smart = resolveSmartAutoRegionProfile(finishingShapes, {}, { selectedRegionIds: reconciledIds });
  assert.equal(smart.ok, true);
  if (!smart.ok) return;
  assert.equal(smart.node.profile, 'loop');

  // Verify the resolved arch-cut half-pill extrudes cleanly in 3D kernel
  const doc: StudioDoc = {
    version: 1,
    parameters: {},
    nodes: [smart.node, { kind: 'extrude', sketch: 0, height: 8 }],
  };
  const evaluated = evaluateDoc(doc);
  assert.equal(evaluated.bodies.length, 1);
  assert.ok((evaluated.bodies[0]?.mesh.faces.length ?? 0) >= 5);
});

test('#143 Scope 1: shouldAllowOpenSketchForCommand allows sweep, pipe, surface-sweep, loft, and thin/surface-extrude', () => {
  for (const id of ['thin-extrude', 'surface-extrude', 'sweep', 'sweep-curve', 'surface-sweep', 'pipe', 'loft']) {
    assert.equal(shouldAllowOpenSketchForCommand(id), true, `expected allowOpen=true for ${id}`);
  }
  for (const id of ['extrude', 'revolve', 'fillet', 'chamfer']) {
    assert.equal(shouldAllowOpenSketchForCommand(id), false, `expected allowOpen=false for ${id}`);
  }
});

test('#143 Scope 2: Open Cubic Bézier -> 1-Click Solid Pipe, Hollow Tube & Rect Sweep evaluate to valid 3D solids', () => {
  const openBez: SketchShape = {
    kind: 'bezier',
    poles: [[0, 0], [18, 26], [40, -14], [60, 12]],
  };
  const prof = openProfileOf([openBez], xyPlane(), {});
  assert.equal('error' in prof, false);
  if ('error' in prof) return;

  assert.equal(isOpenPathSketchNode(prof.node), true);
  const baseDoc: StudioDoc = { version: 1, parameters: {}, nodes: [prof.node] };

  // Solid Pipe Ø 8 mm
  const solid = buildOpenPathSweepDocument(baseDoc, 0, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
  assert.equal(solid.ok, true);
  if (!solid.ok) return;
  const solidEval = evaluateDoc(solid.nextDoc);
  assert.equal(solidEval.bodies.length, 1);
  assert.ok((solidEval.bodies[0]?.mesh.faces.length ?? 0) >= 6);

  // Hollow Tube Ø 10 mm, Wall 1.5 mm
  const hollow = buildOpenPathSweepDocument(baseDoc, 0, { profileKind: 'circle', diameterMm: 10, wallMm: 1.5 });
  assert.equal(hollow.ok, true);
  if (!hollow.ok) return;
  const hollowEval = evaluateDoc(hollow.nextDoc);
  assert.equal(hollowEval.bodies.length, 1);
  assert.ok((hollowEval.bodies[0]?.mesh.faces.length ?? 0) >= 6);

  // Rectangular Sweep 6 × 4 mm
  const rect = buildOpenPathSweepDocument(baseDoc, 0, { profileKind: 'rectangle', widthMm: 6, heightMm: 4 });
  assert.equal(rect.ok, true);
  if (!rect.ok) return;
  const rectEval = evaluateDoc(rect.nextDoc);
  assert.equal(rectEval.bodies.length, 1);
  assert.ok((rectEval.bodies[0]?.mesh.faces.length ?? 0) >= 6);
});

test('#143 Scope 2: Open 3-Point Arc & multi-segment Line+Arc chain sweep cleanly into 3D solids', () => {
  const openArc: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [45, 0]],
    bulges: [0.35],
    closed: false,
    pending: false,
  };
  const arcProf = openProfileOf([openArc], xyPlane(), {});
  assert.equal('error' in arcProf, false);
  if ('error' in arcProf) return;

  const arcDoc: StudioDoc = { version: 1, parameters: {}, nodes: [arcProf.node] };
  const arcBuilt = buildOpenPathSweepDocument(arcDoc, 0, { profileKind: 'circle', diameterMm: 6, wallMm: 0 });
  assert.equal(arcBuilt.ok, true);
  if (!arcBuilt.ok) return;
  const arcEval = evaluateDoc(arcBuilt.nextDoc);
  assert.equal(arcEval.bodies.length, 1);

  // Multi-segment open Line -> Arc -> Line
  const chain: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [20, 0], [36, 16], [56, 16]],
    bulges: [0, -0.35, 0],
    closed: false,
    pending: false,
  };
  const chainProf = openProfileOf([chain], xyPlane(), {});
  assert.equal('error' in chainProf, false);
  if ('error' in chainProf) return;

  const chainDoc: StudioDoc = { version: 1, parameters: {}, nodes: [chainProf.node] };
  const chainBuilt = buildOpenPathSweepDocument(chainDoc, 0, { profileKind: 'circle', diameterMm: 5, wallMm: 0 });
  assert.equal(chainBuilt.ok, true);
  if (!chainBuilt.ok) return;
  const chainEval = evaluateDoc(chainBuilt.nextDoc);
  assert.equal(chainEval.bodies.length, 1);
});

test('#143 Scope 3: Editing underlying 2D open path parametrically rebuilds 3D Sweep + live section resize', () => {
  const bez1: SketchShape = { kind: 'bezier', poles: [[0, 0], [15, 20], [30, -10], [45, 5]] };
  const bez2: SketchShape = { kind: 'bezier', poles: [[0, 0], [20, 20], [45, -10], [75, 5]] };
  const p1 = openProfileOf([bez1], xyPlane(), {});
  const p2 = openProfileOf([bez2], xyPlane(), {});
  assert.equal('error' in p1, false);
  assert.equal('error' in p2, false);
  if ('error' in p1 || 'error' in p2) return;

  const baseDoc: StudioDoc = { version: 1, parameters: {}, nodes: [p1.node] };
  const built = buildOpenPathSweepDocument(baseDoc, 0, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  const maxXOf = (positions: ArrayLike<number>): number => {
    let best = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i] > best) best = positions[i];
    }
    return best;
  };

  const beforeEval = evaluateDoc(built.nextDoc);
  const beforeMaxX = maxXOf(beforeEval.bodies[0].mesh.positions);

  // User edits Sketch 0 (drags Bézier endpoint from x=45 to x=75)
  const editedDoc: StudioDoc = {
    ...built.nextDoc,
    nodes: built.nextDoc.nodes.map((n, i) => (i === 0 ? p2.node : n)),
  };
  const synced = syncDependentOpenPathSweeps(editedDoc, 0);
  assert.equal(synced.updatedCount, 1);

  const afterEval = evaluateDoc(synced.doc);
  const afterMaxX = maxXOf(afterEval.bodies[0].mesh.positions);
  assert.ok(afterMaxX > beforeMaxX + 20, `expected parametric X extent to grow by >20mm (${beforeMaxX.toFixed(1)} -> ${afterMaxX.toFixed(1)})`);

  // Live section resize: switch from Pipe Ø8 -> Rect 12 × 6 mm
  const resized = updateOpenPathSweepSection(synced.doc, built.sweepNodeIndex, {
    profileKind: 'rectangle',
    widthMm: 12,
    heightMm: 6,
  });
  assert.equal(resized.ok, true);
  if (!resized.ok) return;
  const meta = readOpenPathSweepMeta(resized.nextDoc.nodes[built.sweepNodeIndex]);
  assert.equal(meta?.profileKind, 'rectangle');
  assert.equal(meta?.widthMm, 12);
  assert.equal(evaluateDoc(resized.nextDoc).bodies.length, 1);
});

test('#143 Scope 4: en.json and ko.json have 100% key parity including sweepBridge keys', () => {
  assert.deepEqual(Object.keys(enLocale).sort(), Object.keys(koLocale).sort());
  assert.equal((enLocale as Record<string, string>)['sketch.sweepBridge.modePipe'], 'Pipe Ø');
  assert.equal((koLocale as Record<string, string>)['sketch.sweepBridge.modePipe'], '파이프 Ø');
});

test('#147 P0: Bend (굽히기) never drops 2-vertex closed curved shapes or split/open segments', () => {
  const cases: { readonly label: string; readonly shape: Polygon; readonly expectClosed: boolean }[] = [
    {
      label: 'standalone open line',
      shape: { kind: 'polygon', points: [[0, 0], [30, 0]], closed: false, pending: false },
      expectClosed: false,
    },
    {
      label: '2-segment split open line',
      shape: { kind: 'polygon', points: [[0, 0], [15, 0], [30, 0]], closed: false, pending: false },
      expectClosed: false,
    },
    {
      label: '2-vertex half-moon (line + arc from Slice)',
      shape: { kind: 'polygon', points: [[0, 0], [24, 0]], bulges: [0, 0.42], closed: true, pending: false },
      expectClosed: true,
    },
    {
      label: '2-arc split circle (lens / circle)',
      shape: { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [1, 1], closed: true, pending: false },
      expectClosed: true,
    },
    {
      label: '5-vertex split rectangle',
      shape: {
        kind: 'polygon',
        points: [[0, 0], [12, 0], [24, 0], [24, 16], [0, 16]],
        closed: true,
        pending: false,
      },
      expectClosed: true,
    },
  ];

  for (const tc of cases) {
    const sketch: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      shape: tc.shape,
      done: [],
      activeOutlineIndex: 0,
    };
    const net = importSketchToVectorNetwork(sketch);
    assert.ok(net.segments.length >= 1, `${tc.label}: must import >= 1 segment`);
    const targetSeg = net.segments[0];
    const vA = net.vertices.find(v => v.id === targetSeg.startVertexId)!;
    const vB = net.vertices.find(v => v.id === targetSeg.endVertexId)!;
    const dragPt: [number, number] = [(vA.x + vB.x) * 0.5, (vA.y + vB.y) * 0.5 + 5];

    const bentArc = applyCanvasDirectBend(net, targetSeg.id, dragPt, { altKey: false });
    assert.equal(bentArc.ok, true, `${tc.label}: arc bend must succeed`);
    if (!bentArc.ok) continue;
    const exportedArc = exportVectorNetworkToSketchShapes(bentArc.next);
    assert.equal(exportedArc.length, 1, `${tc.label}: arc bend must not vanish (got ${exportedArc.length})`);
    assert.equal(exportedArc[0].kind, 'polygon');
    if (exportedArc[0].kind === 'polygon') {
      assert.equal(exportedArc[0].closed, tc.expectClosed, `${tc.label}: closed flag preserved`);
      assert.ok(
        exportedArc[0].bulges?.some(b => Math.abs(b) > 1e-3),
        `${tc.label}: arc bend must produce non-zero bulge`,
      );
    }

    const bentBez = applyCanvasDirectBend(net, targetSeg.id, dragPt, { altKey: true });
    assert.equal(bentBez.ok, true, `${tc.label}: bezier bend must succeed`);
    if (!bentBez.ok) continue;
    const exportedBez = exportVectorNetworkToSketchShapes(bentBez.next);
    assert.ok(exportedBez.length >= 1, `${tc.label}: bezier bend must not vanish`);
  }
});

test('#1373: resolveSelectedOpenPathSweepTarget suppresses stale open-sketch sweep card while editing a different solid feature', () => {
  const doc: Pick<StudioDoc, 'nodes'> = {
    nodes: [
      { kind: 'sketch', plane: xyPlane(), profile: 'rectangle', width: 20, height: 20 } as never,
      { kind: 'extrude', sketch: 0, height: 10 } as never,
      { kind: 'sketch', plane: xyPlane(), profile: 'polygon', points: [[0, 0], [20, 0]], closed: false } as never,
    ],
  };
  const selWithOpenSketch = { bodies: [], faces: [], edges: [], sketches: [2] };
  assert.deepEqual(
    resolveSelectedOpenPathSweepTarget({ doc, bodies: [], editNode: null, selection: selWithOpenSketch }),
    { kind: 'sketch-node', sketchIndex: 2 },
  );
  assert.equal(
    resolveSelectedOpenPathSweepTarget({ doc, bodies: [], editNode: 1, selection: selWithOpenSketch }),
    null,
    'editing Extrude (node 1) must not keep 3D Sweep/Pipe card above HistoryFeatureEditor',
  );
});

test('#1368: dispatchHeroContextAction launches offset-face safely and isolates command launch errors', () => {
  const started: string[] = [];
  const ok = dispatchHeroContextAction('offset-face', {
    commands,
    start: cmd => { started.push(cmd.id); return true; },
  });
  assert.equal(ok, true);
  assert.deepEqual(started, ['offset-face']);

  let caught: unknown = null;
  const guarded = dispatchHeroContextAction('offset-face', {
    commands,
    start: () => { throw new Error('simulated offset launch error'); },
    onError: err => { caught = err; },
  });
  assert.equal(guarded, false);
  assert.ok(caught instanceof Error && caught.message.includes('simulated offset launch error'));
});

test('#1373: disambiguateCombineBodyLabels distinguishes same-named bodies and clears combine Shift-click hint when available', () => {
  const doc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'box', width: 20, depth: 20, height: 20, name: 'Extrude 8' } as never,
      { kind: 'move', parent: { node: 0, side: 'solid' }, dx: 20, dy: 0, dz: 0 } as never,
    ],
  };
  const bodies = [
    { key: 'b0', ref: { node: 0, side: 'solid' }, name: 'Extrude 8' },
    { key: 'b1', ref: { node: 1, side: 'solid' }, name: 'Extrude 8' },
  ] as unknown as BodyResult[];
  const koLabels = disambiguateCombineBodyLabels(doc, bodies, 'ko');
  assert.equal(new Set(koLabels).size, 2);
  assert.ok(koLabels[0].includes('#1'));
  assert.ok(koLabels[1].includes('#2') && koLabels[1].includes('이동'));

  const enLabels = disambiguateCombineBodyLabels(doc, bodies, 'en');
  assert.equal(new Set(enLabels).size, 2);
  assert.ok(enLabels[1].includes('Move') && enLabels[1].includes('#2'));

  const emptySel = { faces: [], edges: [], bodies: [] };
  assert.ok(awaitingSelectionGuidance('union', emptySel, 0, false), 'shows combine hint when unavailable');
  assert.equal(awaitingSelectionGuidance('union', emptySel, 0, true), null, 'clears combine hint once target/tool available');
  assert.equal(awaitingSelectionGuidance('difference', emptySel, 0, true), null, 'clears subtract hint once target/tool available');
});

test('Wave 25A (#1591): switching Sweep to existing-sketch suppresses orphan internal rect sketch and open 3-pt arc loop has ringClosed=false', () => {
  const openArc: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [40, 0]],
    bulges: [0.45],
    open: true,
  };
  const arcProf = openProfileOf([openArc], xyPlane(), {});
  assert.equal('error' in arcProf, false);
  if ('error' in arcProf) return;
  let doc = emptyDoc();
  doc = withNode(doc, arcProf.node);
  doc = withNode(doc, {
    kind: 'sketch',
    plane: xyPlane(),
    profile: 'circle',
    center: [0, 0],
    radius: 6,
  } as never);

  const openProf = freeSketchProfile(doc, 0);
  assert.equal(openProf.ringClosed[0], false, 'open loop arc must not close with a chord');

  const built = buildOpenPathSweepDocument(doc, 0, { profileKind: 'rectangle', widthMm: 8, heightMm: 6, diameterMm: 8, wallMm: 0 });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const internalIdx = built.sectionSketchIndex;
  const updated = updateOpenPathSweepSection(built.nextDoc, built.sweepNodeIndex, {
    profileKind: 'existing-sketch',
    existingProfileSketchIndex: 1,
  });
  assert.equal(updated.ok, true);
  if (!updated.ok) return;
  assert.equal(updated.nextDoc.nodes[internalIdx]?.suppressed, true, 'orphan internal auto rect sketch must be suppressed');
  const meta = readOpenPathSweepMeta(updated.nextDoc.nodes[built.sweepNodeIndex]);
  assert.equal(meta?.sectionSketch, 1);
  assert.equal(meta?.internalSectionSketch, internalIdx);
  assert.equal(meta?.profileKind, 'existing-sketch');

  const reverted = updateOpenPathSweepSection(updated.nextDoc, built.sweepNodeIndex, {
    profileKind: 'circle',
    diameterMm: 10,
  });
  assert.equal(reverted.ok, true);
  if (!reverted.ok) return;
  assert.equal(reverted.nextDoc.nodes[internalIdx]?.suppressed, undefined, 'reusing internal section sketch unsuppresses it');
});
