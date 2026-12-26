import test from 'node:test';
import assert from 'node:assert/strict';
import { commands, editCommand, type Ctx } from '@barocss/cad-model/app';
import { starterDoc, emptyDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  avoidHoleTangentWallOnDrag,
  avoidPlanarCutCylinderTangencyOnDrag,
  resolveNearestSafeHoleDiameter,
  resolveNearestSafePlanarCutDepth,
} from '../src/viewport/holeDragTangentGuard';
import {
  localizeExtraValidationHint,
  localizeExtraValidationTitle,
  sanitizeKernelDetailText,
} from '../src/ui/FeatureFailureNotice';
import { formatTreeFeatureLabel } from '../src/i18n/fieldsRibbonI18n';
import { resolveHudNumericStep } from '../src/ui/Hud';
import { ellipseMatches, ellipseShape } from '@barocss/cad-model/sketch/ellipse';
import { splineMatches, splineShape } from '@barocss/cad-model/sketch/spline';
import { xyPlane, type Polygon, type SketchState } from '@barocss/cad-model/sketch';
import { unifySketchVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import {
  computeScaledBox,
  computeShapeBounds,
  flipSelectedShapes,
  hitTestSketchShape,
  rotateShapeAround,
  scaleShapeFromBox,
  translateShape,
} from '../src/sketch/sketch2dTransform';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { resetEdgeLoopCycleState, resolveCycledEdgeLoopSelection } from '../src/app/studioCommandLaunch';
import { awaitingStudioRevolveAxis } from '../src/app/commandState';

test('Hole 2D puck drag avoids zero-thickness tangent wall on 64x32 plate (Ø26 at X=42, Y=19 -> nudged safely, kernel ok)', () => {
  // Starter doc: 64x32x8 plate with Hole 1 (node 2)
  const base = starterDoc();
  const baseNodes = [...base.nodes];
  const holeIdx = baseNodes.findIndex(n => n.kind === 'hole');
  assert.ok(holeIdx >= 0, 'starterDoc must contain a hole node');
  baseNodes[holeIdx] = { ...(baseNodes[holeIdx] as Record<string, unknown>), radius: 13 } as typeof baseNodes[number];
  const doc26 = { ...base, nodes: baseNodes };
  const ev = evaluateDoc(doc26, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // Verify raw Y = 19 (19 + 13 === 32) indeed fails in the raw B-Rep kernel with zero-thickness tangent wall
  const rawTangentNodes = [...doc26.nodes];
  rawTangentNodes[holeIdx] = { ...(rawTangentNodes[holeIdx] as Record<string, unknown>), center: [42, 19] } as typeof baseNodes[number];
  const rawEv = evaluateDoc({ ...doc26, nodes: rawTangentNodes }, 0);
  assert.equal(rawEv.ok, false, 'Exact Y=19 with r=13 on 32mm plate is a zero-thickness tangent wall in raw B-Rep');

  // Now run editCommand + avoidHoleTangentWallOnDrag across 1mm drag steps Y = 16 -> 17 -> 18 -> 19 -> 20 -> 21
  const editCmd = editCommand(holeIdx, doc26.nodes, doc26)!;
  assert.ok(editCmd);
  const ctx: Ctx = { doc: doc26, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [0] } };
  let values = editCmd.defaults!(ctx);

  for (const targetY of [16, 17, 18, 19, 20, 21]) {
    const safe = avoidHoleTangentWallOnDrag({
      cmd: editCmd,
      ctx,
      values,
      key1: 'c0',
      key2: 'c1',
      dir1: [1, 0, 0],
      dir2: [0, 1, 0],
      prevU: Number(values.c0),
      prevV: Number(values.c1),
      nextU: 42,
      nextV: targetY,
    });
    if (targetY === 19) {
      assert.equal(safe.nudged, true, 'Y=19 tangent coordinate must be nudged away from zero-thickness wall');
      assert.notEqual(safe.v, 19);
    } else {
      assert.equal(safe.nudged, false, `Non-tangent Y=${targetY} must stay untouched`);
    }
    values = { ...values, c0: safe.u, c1: safe.v };
    const nextDoc = editCmd.build!(ctx, values);
    const stepEv = evaluateDoc(nextDoc, 0);
    assert.equal(stepEv.ok, true, `Dragged step targetY=${targetY} (resolved ${safe.u}, ${safe.v}) must build cleanly`);
  }

  // Simultaneous X=51, Y=19 corner tangency (64 - 51 = 13 and 32 - 19 = 13) also resolves cleanly in 2 passes
  const cornerSafe = avoidHoleTangentWallOnDrag({
    cmd: editCmd,
    ctx,
    values: editCmd.defaults!(ctx),
    key1: 'c0',
    key2: 'c1',
    dir1: [1, 0, 0],
    dir2: [0, 1, 0],
    prevU: 32,
    prevV: 16,
    nextU: 51,
    nextV: 19,
  });
  assert.equal(cornerSafe.nudged, true);
  const cornerDoc = editCmd.build!(ctx, { ...editCmd.defaults!(ctx), c0: cornerSafe.u, c1: cornerSafe.v });
  assert.equal(evaluateDoc(cornerDoc, 0).ok, true, 'Simultaneous corner tangency must build cleanly');

  // New 'hole' command ('x', 'y', 'd') also guards exact boundary tangency
  const holeCmd = commands.find(c => c.id === 'hole')!;
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
  const newHoleCtx: Ctx = { doc: doc26, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] } };
  const newHoleSafe = avoidHoleTangentWallOnDrag({
    cmd: holeCmd,
    ctx: newHoleCtx,
    values: { ...holeCmd.defaults!(newHoleCtx), d: 26, x: 20, y: 16 },
    key1: 'x',
    key2: 'y',
    dir1: [1, 0, 0],
    dir2: [0, 1, 0],
    prevU: 20,
    prevV: 16,
    nextU: 13,
    nextV: 19,
  });
  assert.equal(newHoleSafe.nudged, true);
  assert.ok(newHoleSafe.u > 13.1 && newHoleSafe.v < 18.9);
});

test('Zero-thickness tangent wall diagnostic localizes cleanly in Korean and English', () => {
  assert.equal(
    localizeExtraValidationTitle('The cut leaves a zero-thickness tangent wall', 'ko'),
    '절삭 결과가 두께 0인 접선 벽을 만듭니다',
  );
  assert.match(
    localizeExtraValidationHint(
      'A curved face of one body grazes a face of the other at a zero-thickness contact. Offset one body slightly (e.g. ±1–2 mm) so it clears or cuts cleanly through.',
      'ko',
    ) ?? '',
    /두께 0/,
  );
});

test('Reverse Extrude cut on starterDoc ±X and ±Y faces avoids exact cylinder tangency across all 0.5 mm steps and builds 1-piece solids', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const faces = ev.bodies[0].mesh.faces;
  const plusX = faces.findIndex(f => f.kind === 'plane' && f.normal[0] > 0.99);
  const minusX = faces.findIndex(f => f.kind === 'plane' && f.normal[0] < -0.99);
  const plusY = faces.findIndex(f => f.kind === 'plane' && f.normal[1] > 0.99);
  const minusY = faces.findIndex(f => f.kind === 'plane' && f.normal[1] < -0.99);
  assert.ok(plusX >= 0 && minusX >= 0 && plusY >= 0 && minusY >= 0);

  // Confirm raw h = 28 on +X fails with zero-thickness tangent wall, and safe repair resolves 28.25 mm
  const plusXCtx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: plusX }], edges: [], bodies: [] } };
  const rawFail = evaluateDoc(extrudeCmd.build!(plusXCtx, { ...extrudeCmd.defaults!(plusXCtx), op: 'cut', h: 28 }), 0);
  assert.equal(rawFail.ok, false);
  assert.equal(resolveNearestSafePlanarCutDepth(plusXCtx, 28), 28.25);

  // Sweep every 0.5 mm step inward and outward on +X, -X (1..60 mm) and +Y, -Y (1..30 mm)
  for (const [faceIdx, maxDepth, tangentAt] of [
    [plusX, 60, 28],
    [minusX, 60, 28],
    [plusY, 30, 12],
    [minusY, 30, 12],
  ] as const) {
    const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: faceIdx }], edges: [], bodies: [] } };
    const defaults = extrudeCmd.defaults!(ctx);
    let prev = 0;
    for (let raw = 0.5; raw <= maxDepth; raw += 0.5) {
      const safe = avoidPlanarCutCylinderTangencyOnDrag({
        cmd: extrudeCmd,
        ctx,
        prevDepth: prev,
        nextDepth: raw,
      });
      if (raw === tangentAt) {
        assert.equal(safe.nudged, true);
        assert.equal(safe.depth, tangentAt - 0.25);
      }
      const res = evaluateDoc(extrudeCmd.build!(ctx, { ...defaults, op: 'cut', h: safe.depth }), 0);
      assert.equal(res.ok, true, `Face ${faceIdx} inward cut raw=${raw} safe=${safe.depth} must succeed`);
      prev = safe.depth;
    }
    // Dragging backward from tangentAt + 1 -> tangentAt nudges to tangentAt + 0.25 (open notch)
    const back = avoidPlanarCutCylinderTangencyOnDrag({
      cmd: extrudeCmd,
      ctx,
      prevDepth: tangentAt + 1,
      nextDepth: tangentAt,
    });
    assert.equal(back.nudged, true);
    assert.equal(back.depth, tangentAt + 0.25);
    assert.equal(evaluateDoc(extrudeCmd.build!(ctx, { ...defaults, op: 'cut', h: back.depth }), 0).ok, true);
  }
});

test('Hole corner-severing deadzone at (3, 3) Ø8 on 64x32 plate is guarded on drag and offers 1-click safe diameter 9 mm', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const holeCmd = commands.find(c => c.id === 'hole')!;
  const topFace = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topFace }], edges: [], bodies: [] } };
  const defaults = holeCmd.defaults!(ctx);

  // Raw (3, 3) Ø8 splits the corner into 2 pieces (rejected either in build() verifyHole or evaluateDoc)
  let rawCornerRejected = false;
  try {
    rawCornerRejected = !evaluateDoc(holeCmd.build!(ctx, { ...defaults, x: 3, y: 3, d: 8 }), 0).ok;
  } catch {
    rawCornerRejected = true;
  }
  assert.equal(rawCornerRejected, true);

  // 1-click safe diameter repair resolves 9 mm, which swallows the corner into 1 valid solid piece
  const repair = resolveNearestSafeHoleDiameter(holeCmd, ctx, { ...defaults, x: 3, y: 3, d: 8 });
  assert.deepEqual(repair, { fieldKey: 'd', value: 9 });
  assert.equal(evaluateDoc(holeCmd.build!(ctx, { ...defaults, x: 3, y: 3, d: repair!.value }), 0).ok, true);

  // Dragging puck from (10, 3) -> (3, 3) with Ø8 nudges clear of the corner-severing deadzone
  const safeDrag = avoidHoleTangentWallOnDrag({
    cmd: holeCmd,
    ctx,
    values: { ...defaults, x: 10, y: 3, d: 8 },
    key1: 'x',
    key2: 'y',
    dir1: [1, 0, 0],
    dir2: [0, 1, 0],
    prevU: 10,
    prevV: 3,
    nextU: 3,
    nextV: 3,
  });
  assert.equal(safeDrag.nudged, true);
  assert.equal(evaluateDoc(holeCmd.build!(ctx, { ...defaults, x: safeDrag.u, y: safeDrag.v, d: 8 }), 0).ok, true);
});

test('2D Sketch Ellipse, Spline & Curved Crescent preserve exact analytic definitions, 0 network bead vertices, and clean non-self-intersecting scaling', () => {
  // 1. Analytic rotated Ellipse stays preserved (0 VectorNetwork vertices) and preserves ellipseMatches across all 2D transforms
  const ell = ellipseShape({ center: [10, 15], rx: 14, ry: 8, angle: 344.1 });
  assert.equal(ellipseMatches(ell), true);

  const sk: SketchState = { plane: xyPlane(), tool: 'select', shape: ell, done: [] };
  const unified = unifySketchVectorNetwork(sk);
  assert.equal(unified.network.vertices.length, 0, 'Ellipse must not be shredded into 192 VectorNetwork vertices');
  assert.equal(unified.network.preservedShapes?.length, 1);

  const moved = translateShape(ell, 5.25, -3.5) as Polygon;
  assert.equal(ellipseMatches(moved), true, 'Translated ellipse must satisfy ellipseMatches');

  const rotated = rotateShapeAround(moved, [0, 0], 27.5) as Polygon;
  assert.equal(ellipseMatches(rotated), true, 'Rotated ellipse must satisfy ellipseMatches');

  const baseBox = computeShapeBounds(rotated)!;
  const nextBox = computeScaledBox(baseBox, 'se', [baseBox.minX + 16.4, baseBox.maxY - 20.9]);
  const scaled = scaleShapeFromBox(rotated, baseBox, nextBox) as Polygon;
  assert.equal(ellipseMatches(scaled), true, 'Non-uniformly scaled rotated ellipse must satisfy ellipseMatches');

  const flipped = flipSelectedShapes([scaled], [0], 'horizontal')[0] as Polygon;
  assert.equal(ellipseMatches(flipped), true, 'Horizontally flipped ellipse must satisfy ellipseMatches');

  // 2. Analytic Fit-Point Spline stays preserved (0 VectorNetwork vertices) and preserves splineMatches across scaling
  const sp = splineShape({ fit: [[0, 0], [12, 8], [22, -4], [8, -10]], closed: true });
  assert.equal(splineMatches(sp), true);
  const spUnified = unifySketchVectorNetwork({ plane: xyPlane(), tool: 'select', shape: sp, done: [] });
  assert.equal(spUnified.network.vertices.length, 0);
  const spBox = computeShapeBounds(sp)!;
  const spScaled = scaleShapeFromBox(sp, spBox, computeScaledBox(spBox, 'e', [spBox.minX + spBox.width * 1.6, spBox.cy])) as Polygon;
  assert.equal(splineMatches(spScaled), true);

  // 3. 2-vertex closed curved crescent loop: interior hit-test works and non-uniform scaling scales arc bulges without self-crossing
  const crescent: Polygon = {
    kind: 'polygon',
    points: [[0, -10], [0, 10]],
    bulges: [-0.95, 0.45],
    closed: true,
  };
  assert.equal(hitTestSketchShape([crescent], [-7, 0], 0.5), 0, '2-vertex curved crescent interior must be clickable');
  const cresBox = computeShapeBounds(crescent)!;
  const squishedBox = computeScaledBox(cresBox, 'e', [cresBox.minX + cresBox.width * 0.45, cresBox.cy]);
  const scaledCrescent = scaleShapeFromBox(crescent, cresBox, squishedBox) as Polygon;
  assert.notDeepEqual(scaledCrescent.bulges, crescent.bulges, 'Non-uniform scale must update arc bulges analytically');
  assert.equal(hitTestSketchShape([scaledCrescent], [-8.3, 0], 0.5), 0);
});

test('HUD numeric step resolver provides fine decimal steps for thickness, radius, wall inset, draft angle, and ratios', () => {
  assert.equal(
    resolveHudNumericStep({
      cmdId: 'web',
      field: { key: 't', label: 'Rib thickness', kind: 'mm', min: 0.1 },
      cur: 1,
      numberRule: 'positive',
    }),
    0.1,
  );
  assert.equal(
    resolveHudNumericStep({
      cmdId: 'web',
      field: { key: 'inset', label: 'Wall inset', kind: 'mm', min: 0 },
      cur: 0,
      numberRule: 'non-negative',
    }),
    0.1,
  );
  assert.equal(
    resolveHudNumericStep({
      cmdId: 'web',
      field: { key: 'draft', label: 'Draft angle', kind: 'deg' },
      cur: 0,
      numberRule: 'draft-angle',
    }),
    0.5,
  );
  assert.equal(
    resolveHudNumericStep({
      cmdId: 'fillet',
      field: { key: 'rho', label: 'Shape', kind: 'ratio' },
      cur: 0.5,
      numberRule: 'open-unit',
    }),
    0.05,
  );
});

test('Select Edge Loop cycles across both adjacent face loops (vertical wall <-> horizontal top face) and disambiguates 2-edge picks', () => {
  resetEdgeLoopCycleState();
  const base = starterDoc();
  const ev = evaluateDoc(base, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const mesh = ev.bodies[0].mesh;
  const topSideEdgeIdx = mesh.edges.findIndex(
    e => e.names.some(n => n.includes('side0')) && e.names.some(n => n.includes('top')),
  );
  assert.ok(topSideEdgeIdx >= 0);

  // Click 1: selects vertical side0 loop (144 mm perimeter)
  const loop1 = resolveCycledEdgeLoopSelection({
    doc: base,
    bodies: ev.bodies,
    selection: { faces: [], edges: [{ body: 0, edge: topSideEdgeIdx }], bodies: [] },
  });
  assert.ok(loop1 && loop1.edges.length === 4);

  // Click 2 on the resulting selection: cycles to horizontal Top face outer perimeter loop (192 mm perimeter)!
  const loop2 = resolveCycledEdgeLoopSelection({
    doc: base,
    bodies: ev.bodies,
    selection: loop1!,
  });
  assert.ok(loop2 && loop2.edges.length === 4);
  assert.notDeepEqual(
    loop2!.edges.map(e => e.edge),
    loop1!.edges.map(e => e.edge),
    'Second Select Loop trigger must cycle to the alternate adjacent face loop',
  );
  const topFaceIdx = mesh.faces.findIndex(f => f.name === 'n1.top');
  assert.equal(
    loop2!.edges.every(e => mesh.edges[e.edge].faces.includes(topFaceIdx)),
    true,
    'Second loop must be the horizontal Top face outer perimeter loop',
  );

  // Click 3 cycles cleanly back to loop 1
  const loop3 = resolveCycledEdgeLoopSelection({
    doc: base,
    bodies: ev.bodies,
    selection: loop2!,
  });
  assert.deepEqual(loop3, loop1);
});

test('Studio Thin Extrude works directly on planar faces with interior holes AND on selected 3D edge loops / single edges', () => {
  const base = starterDoc();
  const ev = evaluateDoc(base, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const thin = resolveStudioCommand(commands.find(c => c.id === 'thin-extrude')!);
  const mesh = ev.bodies[0].mesh;
  const topFaceIdx = mesh.faces.findIndex(f => f.name === 'n1.top');
  assert.ok(topFaceIdx >= 0);

  // 1. Planar Top face WITH interior Hole 1 -> available & builds watertight joined perimeter lip
  const faceCtx: Ctx = {
    doc: base,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] },
  };
  assert.deepEqual(thin.available(faceCtx), { ok: true });
  const faceDefs = thin.defaults!(faceCtx);
  assert.equal(faceDefs.wallSide, 'other-side');
  const builtFaceLip = thin.build!(faceCtx, { ...faceDefs, h: 5, wallThickness: 1.5 });
  const evFaceLip = evaluateDoc(builtFaceLip, 0);
  assert.equal(evFaceLip.ok, true, evFaceLip.ok ? '' : evFaceLip.error.detail);

  // 2. Selected 4-edge 3D loop -> available & builds watertight joined perimeter wall
  const side0FaceIdx = mesh.faces.findIndex(f => f.name === 'n1.side0');
  const side0Edges = mesh.edges
    .map((e, idx) => (e.faces.includes(side0FaceIdx) ? { body: 0, edge: idx } : null))
    .filter((x): x is { body: number; edge: number } => x !== null);
  const loopCtx: Ctx = {
    doc: base,
    bodies: ev.bodies,
    selection: { faces: [], edges: side0Edges, bodies: [] },
  };
  assert.deepEqual(thin.available(loopCtx), { ok: true });
  const builtLoopWall = thin.build!(loopCtx, { ...thin.defaults!(loopCtx), h: 4, wallThickness: 1.2 });
  const evLoopWall = evaluateDoc(builtLoopWall, 0);
  assert.equal(evLoopWall.ok, true, evLoopWall.ok ? '' : evLoopWall.error.detail);

  // 3. Revolve axis pick mode helper & face boundary edge picking
  assert.equal(awaitingStudioRevolveAxis('revolve', { pickAxis: 'yes' }), true);
  assert.equal(awaitingStudioRevolveAxis('revolve', { pickAxis: '' }), false);
  const rev = resolveStudioCommand(commands.find(c => c.id === 'revolve')!);
  const revFaceCtx: Ctx = {
    doc: base,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: side0FaceIdx }], edges: [], bodies: [] },
  };
  const pickedAxis = rev.onPick!(revFaceCtx, rev.defaults!(revFaceCtx), {
    face: null,
    edge: side0Edges[0],
  });
  assert.ok(pickedAxis && typeof pickedAxis.error !== 'string' && pickedAxis.axis === 'edge');
});

test('#2028: Oversize 50 mm through-hole on 40×40×20 mm box proposes inscribed safe max (< 50 mm, single solid) instead of diagonal 53.9 mm, and localizes kernel/body labels in Korean', () => {
  // 1. Create a 40×40×20 mm box (`32,000 mm³`) via `box` command.
  const boxCmd = commands.find(c => c.id === 'box')!;
  const empty = emptyDoc();
  const boxCtx: Ctx = { doc: empty, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const boxDoc = boxCmd.build!(boxCtx, { ...boxCmd.defaults!(boxCtx), w: 40, d: 40, h: 20 });
  const boxEv = evaluateDoc(boxDoc, 1);
  assert.equal(boxEv.ok, true);
  if (!boxEv.ok) return;
  assert.ok(Math.abs((boxEv.bodies[0]!.volume ?? 0) - 32000) < 1e-2);

  // 2. Pick top planar face (+Z) and attempt a 50 mm through-hole (and off-center (19, 19) 50 mm + 60 mm full-removal hole).
  const holeCmd = commands.find(c => c.id === 'hole')!;
  const topFace = boxEv.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
  assert.ok(topFace >= 0);
  const holeCtx: Ctx = {
    doc: boxDoc,
    bodies: boxEv.bodies,
    selection: { faces: [{ body: 0, face: topFace }], edges: [], bodies: [] },
  };
  const defaults = holeCmd.defaults!(holeCtx);

  for (const [testedD, pos] of [
    [50, {}],
    [45, {}],
    [60, {}],
    [50, { x: Number(defaults.x ?? 0) - 1, y: Number(defaults.y ?? 0) - 1 }],
  ] as const) {
    const candidateValues = { ...defaults, ...pos, d: testedD };
    let rejected = false;
    try {
      rejected = !evaluateDoc(holeCmd.build!(holeCtx, candidateValues), 2).ok;
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true, `Oversize Ø${testedD} mm hole on 40×40×20 box must be rejected`);

    const safeRepair = resolveNearestSafeHoleDiameter(holeCmd, holeCtx, candidateValues);
    assert.ok(safeRepair, `Must compute inscribed safe diameter for rejected Ø${testedD} mm`);
    assert.equal(safeRepair.fieldKey, 'd');
    assert.ok(
      safeRepair.value < testedD && safeRepair.value < 40,
      `Safe maximum (${safeRepair.value} mm) must be strictly < rejected ${testedD} mm and < 40 mm face width (never diagonal 53.9 mm!)`,
    );

    // Verify applying `safeRepair.value` builds a valid single-body, single-piece solid!
    const repairedEv = evaluateDoc(holeCmd.build!(holeCtx, { ...candidateValues, d: safeRepair.value }), 3);
    assert.equal(repairedEv.ok, true, `Applying safe diameter ${safeRepair.value} mm must produce a valid solid`);
    if (repairedEv.ok) {
      assert.equal(repairedEv.bodies.length, 1);
      assert.ok((repairedEv.bodies[0]!.volume ?? 0) > 5000);
    }
  }

  // 3. Korean localization for kernel split-solid refusal detail and body breakdown names.
  assert.equal(
    sanitizeKernelDetailText('[HOLE_SIZE] hole: the hole splits the solid into 3 disconnected pieces', boxDoc, 'ko'),
    '구멍이 솔리드를 3개의 분리된 조각으로 분할합니다.',
  );
  assert.equal(
    sanitizeKernelDetailText('[HOLE_SIZE] the hole removes the entire solid', boxDoc, 'ko'),
    '구멍이 솔리드 전체를 제거합니다.',
  );
  assert.equal(formatTreeFeatureLabel('Extrude 8', 'ko'), '돌출 8');
  assert.equal(formatTreeFeatureLabel('Extrude surface 20', 'ko'), '곡면 돌출 20');
  assert.equal(formatTreeFeatureLabel('Extrude 10', 'ko'), '돌출 10');
  assert.equal(formatTreeFeatureLabel('Box', 'ko'), '박스');
  assert.equal(formatTreeFeatureLabel('Sheet plate T2', 'ko'), '판금 플레이트 T2');
});
