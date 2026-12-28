import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { emptyDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  arcOf,
  detectSketchRegions,
  xyPlane,
  type P2,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { ellipseShape } from '@barocss/cad-model/sketch/ellipse';
import { splineOutline } from '@barocss/cad-model/sketch/spline';
import {
  applySketch2DBlendSelection,
  buildOpenCurveBlend2D,
  buildTwoCircleTangentLoft2D,
  buildTwoPolygonConvexLoft2D,
  extractOpenCurveEndpoints2D,
  reverseClosedPolygon2D,
} from '../src/sketch/sketch2dBlend';
import {
  canCloseActiveOpenSketchChain,
  closeActiveOpenSketchChain,
  computeCenterRectangleFromAnchor,
  finishActiveOpenSketchChain,
} from '../src/sketch/sketchUxV2';
import { buildInSketchExtrudeDoc } from '../src/sketch/sketchRegionShade';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { resolveSketchPhysicalKeyAction } from '../src/sketch/sketchErgonomics';
import {
  MODIFY_FLYOUT_TOOLS,
  resolveActiveSketchDockSlot,
  resolveModifyDockLabelKey,
} from '../src/sketch/sketchToolDockModel';
import { getSketchShapes, offsetSelectedShapes } from '../src/sketch/sketch2dTransform';
import { enMessages as enJson, koMessages as koJson } from '../src/i18n/locales/index.js';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';

function makeSketch(shapes: readonly SketchShape[], tool: SketchState['tool'] = 'select'): SketchState {
  if (shapes.length === 0) {
    return { plane: xyPlane(), tool, shape: null, done: [] };
  }
  return {
    plane: xyPlane(),
    tool,
    done: shapes.slice(0, -1),
    shape: shapes[shapes.length - 1] ?? null,
  };
}

test('2D Sketch UI/IA (1): All 2D shape types (Corner/Center Rect, Circle, Slot, Polygon, 2-Vertex Curved Loop, Major Arc, Spline, Ellipse, Bézier) validate & extrude cleanly', () => {
  // 1. Center Rectangle without & with precision width/height locks
  const freeCenterRect = computeCenterRectangleFromAnchor([10, -5], [25, 7]);
  assert.deepEqual(freeCenterRect.a, [-5, -17]);
  assert.deepEqual(freeCenterRect.b, [25, 7]);

  const lockedCenterRect = computeCenterRectangleFromAnchor([10, 20], [18, 28], {
    width: 50,
    height: 30,
    expressions: { width: 'w_base' },
  });
  assert.deepEqual(lockedCenterRect.a, [-15, 5]);
  assert.deepEqual(lockedCenterRect.b, [35, 35]);
  assert.equal(lockedCenterRect.expressions?.width, 'w_base');

  // 2. Closed extrudable shapes: Corner Rect, Center Rect, Circle, Slot, Closed Polygon, 2-Vertex Half-Moon, Ellipse, Closed Spline
  const halfMoon2Vertex: Polygon = {
    kind: 'polygon',
    points: [[-15, 0], [15, 0]],
    bulges: [1, 0], // semicircle arc + straight chord -> valid 2-vertex closed curved loop (AGENTS.md Rule #2)
    closed: true,
  };
  const ellipsePoly = ellipseShape({ center: [0, 0], rx: 22, ry: 12, angle: 15 });
  const splineClosedInfo = splineOutline([[0, 0], [25, 8], [20, 28], [-5, 20]], true);
  const closedSpline: Polygon = {
    kind: 'polygon',
    points: splineClosedInfo.points,
    bulges: splineClosedInfo.bulges,
    closed: true,
    fromSpline: true,
    spline: { fit: [[0, 0], [25, 8], [20, 28], [-5, 20]], closed: true },
  };

  const closedCases: readonly { readonly name: string; readonly shape: SketchShape }[] = [
    { name: 'Corner Rectangle', shape: { kind: 'rectangle', a: [0, 0], b: [40, 24] } },
    { name: 'Center Rectangle', shape: lockedCenterRect },
    { name: 'Circle', shape: { kind: 'circle', c: [0, 0], r: 16 } },
    { name: 'Slot', shape: { kind: 'slot', a: [-18, 0], b: [18, 0], r: 8 } },
    {
      name: 'Closed Polygon',
      shape: { kind: 'polygon', points: [[0, 0], [36, 0], [28, 22], [4, 18]], closed: true },
    },
    { name: '2-Vertex Curved Loop', shape: halfMoon2Vertex },
    { name: 'Analytic Ellipse', shape: ellipsePoly },
    { name: 'Closed Fit-Point Spline', shape: closedSpline },
  ];

  for (const item of closedCases) {
    const regions = detectSketchRegions([item.shape]);
    assert.ok(regions.length >= 1, `${item.name} must produce at least 1 enclosed 2D region`);
    assert.ok(regions[0]!.area > 10, `${item.name} region area must be positive`);

    const sk = makeSketch([item.shape]);
    const baseDoc = { ...emptyDoc(), parameters: { w_base: 50 } };
    const built = buildInSketchExtrudeDoc(baseDoc, [], sk, {
      depthMm: 12,
      op: 'new',
      symmetric: false,
    });
    assert.equal(built.ok, true, `${item.name} must build 3D Extrude doc cleanly`);
    if (!built.ok) continue;
    const ev = evaluateDoc(built.doc, built.doc.nodes.length - 1);
    assert.equal(ev.ok, true, `${item.name} must evaluate into a valid 3D B-Rep solid`);
    if (ev.ok) {
      assert.equal(ev.bodies.length, 1, `${item.name} extrude must yield 1 solid body`);
      assert.ok(ev.bodies[0]!.mesh.positions.length > 0, `${item.name} solid mesh must be non-empty`);
    }
  }

  // 3. Open curve endpoint & tangent extraction across Open Line, 3-Pt Arc, >180° Major Center Arc, Open Spline, Cubic Bézier
  const majorArcBulge = Math.tan(((240 * Math.PI) / 180) / 4); // 240° > 180° major arc!
  const majorArc: Polygon = {
    kind: 'polygon',
    points: [[20, 0], [-10, 17.320508]],
    bulges: [majorArcBulge, 0],
    closed: false,
  };
  const openLine: Polygon = { kind: 'polygon', points: [[0, 0], [30, 0]], closed: false };
  const threePtArc: Polygon = { kind: 'polygon', points: [[0, 0], [20, 0]], bulges: [0.5, 0], closed: false };
  const openBezier: SketchShape = { kind: 'bezier', poles: [[0, 0], [10, 15], [25, 15], [35, 0]] };
  const openSplineInfo = splineOutline([[0, 0], [15, 12], [32, 4]], false);
  const openSpline: Polygon = {
    kind: 'polygon',
    points: openSplineInfo.points,
    bulges: openSplineInfo.bulges,
    closed: false,
    fromSpline: true,
    spline: { fit: [[0, 0], [15, 12], [32, 4]], closed: false },
  };

  for (const [label, curve] of [
    ['Open Line', openLine],
    ['3-Pt Arc', threePtArc],
    ['>180° Major Arc', majorArc],
    ['Cubic Bézier', openBezier],
    ['Open Spline', openSpline],
  ] as const) {
    const info = extractOpenCurveEndpoints2D(curve);
    assert.ok(info !== null, `${label} must extract analytic endpoints & tangents`);
    const lenStart = Math.hypot(info.outwardStartTangent[0], info.outwardStartTangent[1]);
    const lenEnd = Math.hypot(info.outwardEndTangent[0], info.outwardEndTangent[1]);
    assert.ok(Math.abs(lenStart - 1) < 1e-6, `${label} start tangent must be unit length`);
    assert.ok(Math.abs(lenEnd - 1) < 1e-6, `${label} end tangent must be unit length`);
  }
});

test('2D Sketch UI/IA (2): Analytic 2-Circle Tangent Loft computes exact G1 bitangents, extrudes in 3D, and refuses nested circles', () => {
  const c1: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [-25, 0], r: 18 };
  const c2: Extract<SketchShape, { kind: 'circle' }> = { kind: 'circle', c: [30, 0], r: 8 };

  const loft = buildTwoCircleTangentLoft2D(c1, c2);
  assert.equal(loft.ok, true);
  if (!loft.ok) return;

  const poly = loft.polygon;
  assert.equal(poly.closed, true);
  assert.equal(poly.points.length, 4);
  assert.deepEqual(poly.tangents, [0, 1, 2, 3]);

  // Verify points lie strictly on circle 1 and circle 2 perimeters
  const [p0, p1, p2, p3] = poly.points as [P2, P2, P2, P2];
  assert.ok(Math.abs(Math.hypot(p0[0] - c1.c[0], p0[1] - c1.c[1]) - c1.r) < 1e-4);
  assert.ok(Math.abs(Math.hypot(p1[0] - c1.c[0], p1[1] - c1.c[1]) - c1.r) < 1e-4);
  assert.ok(Math.abs(Math.hypot(p2[0] - c2.c[0], p2[1] - c2.c[1]) - c2.r) < 1e-4);
  assert.ok(Math.abs(Math.hypot(p3[0] - c2.c[0], p3[1] - c2.c[1]) - c2.r) < 1e-4);

  // Verify exact bitangent perpendicularity: radius vector at touchpoint ⊥ straight tangent rail
  const rad1Bot: P2 = [p1[0] - c1.c[0], p1[1] - c1.c[1]];
  const railBot: P2 = [p2[0] - p1[0], p2[1] - p1[1]];
  assert.ok(Math.abs(rad1Bot[0] * railBot[0] + rad1Bot[1] * railBot[1]) < 1e-3, 'Bottom rail must be perpendicular to C1 radius');

  const rad2Top: P2 = [p3[0] - c2.c[0], p3[1] - c2.c[1]];
  const railTop: P2 = [p0[0] - p3[0], p0[1] - p3[1]];
  assert.ok(Math.abs(rad2Top[0] * railTop[0] + rad2Top[1] * railTop[1]) < 1e-3, 'Top rail must be perpendicular to C2 radius');

  // Verify larger circle arc is > 180° major arc (bulge > 1) and smaller circle arc is < 180° minor arc (0 < bulge < 1)
  assert.ok((poly.bulges?.[0] ?? 0) > 1, 'Larger circle outer wrap must be > 180° major arc');
  assert.ok((poly.bulges?.[2] ?? 0) > 0 && (poly.bulges?.[2] ?? 0) < 1, 'Smaller circle outer wrap must be < 180° minor arc');
  const arc1 = arcOf(p0, p1, poly.bulges![0]!);
  assert.ok(Math.abs(arc1.radius - c1.r) < 1e-3, 'Analytic bulge 1 must reconstruct exact circle 1 radius');

  // Apply via applySketch2DBlendSelection (auto-detecting the 2 circles even with empty selection!) + 3D Extrude
  const sk0 = makeSketch([c1, c2]);
  const applied = applySketch2DBlendSelection(sk0, [], { mode: 'closed-loft' });
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  assert.equal(applied.kind, 'circle-loft');
  const afterShapes = getSketchShapes(applied.nextSketch);
  assert.equal(afterShapes.length, 3, '2 source circles kept as construction guides + 1 closed tangent loft loop');
  assert.equal(afterShapes[0]?.construction, true);
  assert.equal(afterShapes[1]?.construction, true);
  assert.equal(afterShapes[2]?.construction, undefined);

  const extrudeRes = buildInSketchExtrudeDoc(emptyDoc(), [], applied.nextSketch, {
    depthMm: 15,
    op: 'new',
    symmetric: true,
  });
  assert.equal(extrudeRes.ok, true);
  if (extrudeRes.ok) {
    const ev = evaluateDoc(extrudeRes.doc, extrudeRes.doc.nodes.length - 1);
    assert.equal(ev.ok, true, '2-Circle Tangent Loft must extrude cleanly into a 3D B-Rep solid');
  }

  // Nested circles refusal
  const nested = buildTwoCircleTangentLoft2D(
    { kind: 'circle', c: [0, 0], r: 20 },
    { kind: 'circle', c: [3, 0], r: 8 },
  );
  assert.equal(nested.ok, false);
  if (!nested.ok) {
    assert.equal(nested.reasonKey, 'sketch.blend.errNestedCircles');
  }

  // Non-finite center/radius refusal (#1804)
  for (const [bad1, bad2] of [
    [
      { kind: 'circle', c: [Number.NaN, 0], r: 5 },
      { kind: 'circle', c: [20, 0], r: 5 },
    ],
    [
      { kind: 'circle', c: [0, Number.POSITIVE_INFINITY], r: 5 },
      { kind: 'circle', c: [20, 0], r: 5 },
    ],
    [
      { kind: 'circle', c: [0, 0], r: Number.NaN },
      { kind: 'circle', c: [20, 0], r: 5 },
    ],
  ] as [Extract<SketchShape, { kind: 'circle' }>, Extract<SketchShape, { kind: 'circle' }>][]) {
    const res = buildTwoCircleTangentLoft2D(bad1, bad2);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reasonKey, 'sketch.blend.errUnsupportedPair');
    }
  }
});

test('2D Sketch UI/IA (3): Analytic 2-Open-Curve G1 Bridge & Closed 2D Loft + 2-Polygon Loft + Multi-Step Lifecycle & Undo/Redo', () => {
  // 1. G1 Bridge between an open Line and a >180° Major Arc
  const lineA: Polygon = { kind: 'polygon', points: [[-40, 0], [-10, 0]], closed: false };
  const arcB: Polygon = {
    kind: 'polygon',
    points: [[15, 12], [45, 0]],
    bulges: [-0.65, 0],
    closed: false,
  };
  const bridge = buildOpenCurveBlend2D(lineA, arcB, { mode: 'bridge', tension: 0.4 });
  assert.equal(bridge.ok, true);
  if (!bridge.ok) return;
  assert.equal(bridge.kind, 'curve-bridge');
  assert.ok(bridge.bridgeBezier !== null);
  const [b0, cp1, cp2, b3] = bridge.bridgeBezier.poles as [P2, P2, P2, P2];
  // Line A ends at (-10, 0) with outward tangent (+1, 0) -> cp1 - b0 must point strictly along (+1, 0)!
  const dStartX = cp1[0] - b0[0];
  const dStartY = cp1[1] - b0[1];
  assert.ok(dStartX > 1 && Math.abs(dStartY) < 1e-5, 'Bridge start must be G1 tangent to Line A');

  // Arc B starts at (15, 12); verify cp2 - b3 aligns with Arc B outward start tangent!
  const arcBInfo = extractOpenCurveEndpoints2D(arcB)!;
  const endVecLen = Math.hypot(cp2[0] - b3[0], cp2[1] - b3[1]);
  const dotEnd =
    ((cp2[0] - b3[0]) / endVecLen) * arcBInfo.outwardStartTangent[0]
    + ((cp2[1] - b3[1]) / endVecLen) * arcBInfo.outwardStartTangent[1];
  assert.ok(dotEnd > 0.99999, `Bridge end must be G1 tangent to Arc B (dot=${dotEnd})`);

  // 2. Closed 2D Loft between two oppositely-oriented curved rails (verifies non-crossing auto-orientation + 3D Extrude!)
  const topRail: Polygon = {
    kind: 'polygon',
    points: [[0, 22], [50, 28]],
    bulges: [-0.25, 0],
    closed: false,
  };
  // Drawn right-to-left on purpose to verify non-crossing pairing!
  const bottomRailReversed: Polygon = {
    kind: 'polygon',
    points: [[50, 2], [0, 0]],
    bulges: [-0.2, 0],
    closed: false,
  };

  for (const capStyle of ['tangent', 'ruled'] as const) {
    const skRails = makeSketch([topRail, bottomRailReversed]);
    const loftRes = applySketch2DBlendSelection(skRails, [0, 1], {
      mode: 'closed-loft',
      capStyle,
      tension: 0.35,
    });
    assert.equal(loftRes.ok, true, `Closed 2D Loft (${capStyle}) must succeed`);
    if (!loftRes.ok) continue;
    assert.equal(loftRes.resultShape.closed, true);
    const detected = detectSketchRegions(getSketchShapes(loftRes.nextSketch));
    assert.ok(detected.length >= 1, `Closed 2D Loft (${capStyle}) must form a valid non-crossing enclosed region`);

    const extrudeDoc = buildInSketchExtrudeDoc(emptyDoc(), [], loftRes.nextSketch, {
      depthMm: 10,
      op: 'new',
      symmetric: false,
    });
    assert.equal(extrudeDoc.ok, true, `Closed 2D Loft (${capStyle}) must build 3D Extrude doc`);
    if (extrudeDoc.ok) {
      const ev = evaluateDoc(extrudeDoc.doc, extrudeDoc.doc.nodes.length - 1);
      assert.equal(ev.ok, true, `Closed 2D Loft (${capStyle}) must extrude into a valid 3D solid`);
    }
  }

  // 3. 2-Rectangle Envelope 2D Loft + Multi-Step Lifecycle (Create -> Edit #1 Offset -> Undo/Redo -> Add Hole -> Extrude)
  const rectLeft: SketchShape = { kind: 'rectangle', a: [-35, -8], b: [-20, 8] };
  const rectRight: SketchShape = { kind: 'rectangle', a: [20, -18], b: [40, 18] };
  const hullRes = buildTwoPolygonConvexLoft2D(rectLeft, rectRight);
  assert.equal(hullRes.ok, true);

  const baseDoc = emptyDoc();
  const skInit = makeSketch([rectLeft, rectRight]);
  const hist = createDraftHistory();
  const blended = applySketch2DBlendSelection(skInit, [0, 1], {
    mode: 'closed-loft',
    keepSourcesAsConstruction: false,
  });
  assert.equal(blended.ok, true);
  if (!blended.ok) return;
  hist.push(draftHistoryState(baseDoc, skInit), draftHistoryState(baseDoc, blended.nextSketch));

  // Edit #1: Outward 3 mm offset of the lofted polygon
  const offsetRes = offsetSelectedShapes(getSketchShapes(blended.nextSketch), [0], 3);
  assert.equal(offsetRes.ok, true);

  // ⌘Z Undo restores the 2 rectangles; ⌘⇧Z Redo restores the 2D Loft polygon!
  const undoStep = hist.undo(draftHistoryState(baseDoc, blended.nextSketch));
  assert.ok(undoStep !== null);
  const undoneSketch = restoreDraftHistory(blended.nextSketch, undoStep);
  assert.equal(getSketchShapes(undoneSketch).length, 2);

  const redoStep = hist.redo(draftHistoryState(baseDoc, undoneSketch));
  assert.ok(redoStep !== null);
  const redoneSketch = restoreDraftHistory(undoneSketch, redoStep);
  assert.equal(getSketchShapes(redoneSketch).length, 1);

  // Edit #2: Add an interior circular bore hole inside the lofted bracket & Extrude into 3D solid with hole!
  const withHole = makeSketch([...getSketchShapes(redoneSketch), { kind: 'circle', c: [5, 0], r: 6 }]);
  const finalExtrude = buildInSketchExtrudeDoc(emptyDoc(), [], withHole, {
    depthMm: 14,
    op: 'new',
    symmetric: false,
  });
  assert.equal(finalExtrude.ok, true);
  if (finalExtrude.ok) {
    const evFinal = evaluateDoc(finalExtrude.doc, finalExtrude.doc.nodes.length - 1);
    assert.equal(evFinal.ok, true, 'Re-edited 2D Loft bracket with circular hole must evaluate cleanly in 3D');
  }
});

test('2D Sketch UI/IA (4): Open-chain close/end helpers, de-trapped Select (V), ⇧B IME shortcut, single Auto 2D View, & 100% EN/KO i18n parity', () => {
  // 1. Active open-chain End Line & Close Loop (including 2-vertex curved arc loop per AGENTS.md Rule #2!)
  const openTriDraft: SketchState = {
    plane: xyPlane(),
    tool: 'polygon',
    done: [],
    shape: { kind: 'polygon', points: [[0, 0], [30, 0], [15, 22]], bulges: [0, 0, 0], closed: false },
  };
  assert.equal(canCloseActiveOpenSketchChain(openTriDraft), true);
  const closedTri = closeActiveOpenSketchChain(openTriDraft);
  assert.ok(closedTri !== null);
  assert.equal(closedTri.shape, null);
  assert.equal(closedTri.done?.length, 1);
  assert.equal(closedTri.done?.[0]?.kind === 'polygon' && closedTri.done[0].closed, true);

  const openCurved2PtDraft: SketchState = {
    plane: xyPlane(),
    tool: 'arc',
    done: [],
    shape: { kind: 'polygon', points: [[0, 0], [24, 0]], bulges: [1, 0], closed: false },
  };
  assert.equal(canCloseActiveOpenSketchChain(openCurved2PtDraft), true, '2-vertex arc chain must allow Close Loop');
  const closedHalfMoon = closeActiveOpenSketchChain(openCurved2PtDraft);
  assert.ok(closedHalfMoon !== null);
  assert.equal(detectSketchRegions(getSketchShapes(closedHalfMoon)).length, 1);

  const endedLine = finishActiveOpenSketchChain(openTriDraft);
  assert.ok(endedLine !== null);
  assert.equal(endedLine.done?.[0]?.kind === 'polygon' && endedLine.done[0].closed, false);

  // 2. ⇧B (Shift+KeyB) IME-safe physical shortcut + dock model slot/label
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'B', code: 'KeyB', shiftKey: true }),
    { kind: 'modify', action: 'blend' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㅠ', code: 'KeyB', shiftKey: true }),
    { kind: 'modify', action: 'blend' },
  );
  assert.equal(MODIFY_FLYOUT_TOOLS.some(item => item.id === 'blend' && item.shortcut === '⇧B'), true);
  assert.equal(resolveActiveSketchDockSlot('select', 'select', 'blend'), 'modify');
  assert.equal(resolveModifyDockLabelKey('select', 'select', 'blend'), 'sketch.modify.blendShort');

  // 3. Structural UI/IA contracts: de-trapped Select (V), split menus, 1-click Extrude, single Auto 2D View
  const srcRoot = path.resolve(import.meta.dirname, '../src');
  const overlaySrc = fs.readFileSync(path.join(srcRoot, 'ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.equal(
    overlaySrc.includes("activeMode === null && sketch.tool === 'select'"),
    false,
    'CAD Entity Select (activeMode === null) must NOT be hijacked by isSelectDirect 8-handle transform box',
  );

  const dockSrc = [
    'ui/SketchToolDock.tsx',
    'ui/sketchDock/SketchDockDrawTools.tsx',
    'ui/sketchDock/SketchDockContextBars.tsx',
    'ui/sketchDock/SketchDockPatternAndAdvancePills.tsx',
  ]
    .map(rel => fs.readFileSync(path.join(srcRoot, rel), 'utf8'))
    .join('\n');
  assert.ok(dockSrc.includes('data-sketch-dock-flyout="select"'));
  assert.ok(dockSrc.includes('data-sketch-dock-flyout="rect"'));
  assert.ok(dockSrc.includes('data-sketch-dock-flyout="arc"'));
  assert.ok(dockSrc.includes('data-sketch-open-chain-pill="true"'));
  assert.ok(dockSrc.includes('data-sketch-pill-extrude="true"'));
  assert.ok(dockSrc.includes('data-sketch-modify-pill="blend"'));

  const panelSrc = fs.readFileSync(path.join(srcRoot, 'ui/SketchPanel.tsx'), 'utf8');
  const autoLookAtMatches = panelSrc.match(/t\('sketch\.panel\.autoLookAt'\)/g) ?? [];
  // Top InspectorToggleRow renders label + aria-label on ONE toggle (2 calls), zero duplicate checkbox row in Sketch Settings
  assert.equal(autoLookAtMatches.length, 2, 'SketchPanel must render Auto 2D View toggle only once');
  assert.ok(panelSrc.includes('data-sketch-auto-look-at="true"'));

  // 4. 100% EN/KO locale parity
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true);
  assert.deepEqual(parity.missingInTarget, []);
  assert.deepEqual(parity.extraInTarget, []);
  assert.deepEqual(parity.emptyInTarget, []);
  assert.equal(Object.keys(enJson).length, Object.keys(koJson).length);
});

test('reverseClosedPolygon2D remaps edge-indexed constraints and blend rejects non-finite inputs (#1655)', () => {
  const poly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
    hv: { h: [0, 2], v: [1, 3] },
    lengths: { 0: 40, 1: 20 },
    rules: [{ kind: 'fix', point: 0, at: [0, 0] }],
    tangents: [0],
  };
  const rev = reverseClosedPolygon2D(poly);
  assert.equal(rev.rules, undefined);
  assert.equal(rev.tangents, undefined);
  // n=4 involution: remapEdgeIdx(i) = (2 - i + 4) % 4 => 0->2, 1->1, 2->0, 3->3
  assert.deepEqual(rev.lengths, { 2: 40, 1: 20 });
  assert.deepEqual(rev.hv, { h: [2, 0], v: [1, 3] });

  const infLoft = buildTwoCircleTangentLoft2D(
    { kind: 'circle', c: [Infinity, 0], r: 10 },
    { kind: 'circle', c: [40, 0], r: 10 },
  );
  assert.equal(infLoft.ok, false);

  const nanBlend = buildOpenCurveBlend2D(
    { kind: 'polygon', closed: false, points: [[NaN, 0], [20, 0]] },
    { kind: 'polygon', closed: false, points: [[0, 20], [20, 20]] },
  );
  assert.equal(nanBlend.ok, false);
});
