import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import { type P2, type SketchShape } from '@barocss/cad-model/sketch';
import {
  createEmptyCanvasVectorNetwork,
  exportVectorNetworkToSketchShapes,
  unifySketchVectorNetwork,
} from '../src/sketch/canvasVectorNetwork.ts';
import {
  deleteAndHealNetworkVertices,
  deleteNetworkVerticesRaw,
  healDeleteSegmentWithRegionRetention,
  insertMidPathVertexOnSegment,
  scissorSwipeTrimSketchShapes,
} from '../src/sketch/sketchVectorWaveA.ts';
import { computeShapeBounds } from '../src/sketch/sketch2dTransform.ts';
import { applyRectCornerRadius, readShapeCornerRadius, resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2.ts';
import {
  applyCornerSmoothingG2,
  applyUniformSmartGap,
  detectSmartGapHandles,
  fitFreehandStrokeToVectorNetwork,
  outlineStrokeToClosedProfile,
  scaleShapesProportionally,
  tidyUpShapes,
} from '../src/sketch/sketchVectorWaveB.ts';
import { enMessages as enJson } from '../src/i18n/locales/index.js';
import { koMessages as koJson } from '../src/i18n/locales/index.js';
import { findMissingI18nKeys } from '../src/i18n/studioI18n.ts';

function extrudeAndVerify(shape: SketchShape, label: string): void {
  const resolved = resolveSmartAutoRegionProfile([shape], {});
  assert.equal(resolved.ok, true, `${label}: profile failed: ${resolved.ok ? '' : resolved.error}`);
  if (!resolved.ok) return;
  let doc = withNode(emptyDoc(), resolved.node);
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  const evaluated = evaluatePart(doc, 0);
  assert.equal(evaluated.ok, true, `${label}: evaluatePart failed: ${evaluated.ok ? '' : evaluated.error}`);
  if (evaluated.ok) {
    assert.ok(evaluated.bodies.length >= 1, `${label}: expected >= 1 solid body`);
    assert.ok((evaluated.bodies[0]?.volume ?? 0) > 100, `${label}: expected positive solid volume`);
  }
}

test('#119 G2 Corner Smoothing (0% -> 60% -> 100%) produces valid smooth closed loops & clean 3D Extrude', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };

  const g1 = applyCornerSmoothingG2(rect, 6, 0);
  assert.equal(g1.ok, true);
  if (!g1.ok) return;
  assert.equal(g1.smoothingPercent, 0);
  assert.equal(g1.shape.closed, true);
  assert.equal(g1.shape.points.length, 8);
  extrudeAndVerify(g1.shape, 'Corner Smoothing 0% (G1)');

  const g2Preset = applyCornerSmoothingG2(g1.shape, 6, 60);
  assert.equal(g2Preset.ok, true);
  if (!g2Preset.ok) return;
  assert.equal(g2Preset.smoothingPercent, 60);
  assert.equal(g2Preset.shape.closed, true);
  assert.ok(g2Preset.shape.points.length >= 16, 'G2 smoothing should emit multi-arc smooth corner transitions');
  assert.ok(
    (g2Preset.shape.bulges ?? []).filter(b => Math.abs(b) > 1e-4).length >= 12,
    'G2 squircle corners should consist of smooth tangent circular arc segments',
  );
  const b60 = computeShapeBounds(g2Preset.shape);
  assert.ok(b60 && Math.abs(b60.width - 40) < 0.2 && Math.abs(b60.height - 30) < 0.2, 'outer bounds preserved');
  extrudeAndVerify(g2Preset.shape, 'Corner Smoothing 60% (G2 preset)');

  const g2Max = applyCornerSmoothingG2(g2Preset.shape, 6, 100);
  assert.equal(g2Max.ok, true);
  if (!g2Max.ok) return;
  assert.equal(g2Max.smoothingPercent, 100);
  extrudeAndVerify(g2Max.shape, 'Corner Smoothing 100% (G2 max)');
});

test('#119 Freehand Pencil (⇧P) RDP + Schneider Cubic Bézier fitting reduces 80 raw points to <= 10 anchors & auto-closes loops', () => {
  // 1. Open smooth S-wave with 80 dense raw samples
  const rawWave: P2[] = [];
  for (let i = 0; i < 80; i++) {
    const t = i / 79;
    const x = t * 60;
    const y = Math.sin(t * Math.PI * 2) * 12;
    rawWave.push([x, y]);
  }
  const emptyNet = createEmptyCanvasVectorNetwork('pencil');
  const openFit = fitFreehandStrokeToVectorNetwork(emptyNet, rawWave);
  assert.equal(openFit.ok, true);
  if (!openFit.ok) return;
  assert.equal(openFit.closedLoop, false);
  assert.ok(openFit.vertexCount >= 2 && openFit.vertexCount <= 10, `expected 2..10 clean anchors, got ${openFit.vertexCount}`);
  assert.ok(openFit.next.segments.every(s => s.kind === 'cubic-bezier'), 'all fitted Pencil segments are cubic-bezier');

  // 2. Closed freehand oval with 72 raw samples where end lands within 2 mm of start
  const rawLoop: P2[] = [];
  for (let i = 0; i < 72; i++) {
    const ang = (i / 72) * Math.PI * 2;
    rawLoop.push([Math.cos(ang) * 20, Math.sin(ang) * 14]);
  }
  rawLoop.push([20.8, -0.5]); // near start [20, 0]
  const loopFit = fitFreehandStrokeToVectorNetwork(createEmptyCanvasVectorNetwork('pencil'), rawLoop);
  assert.equal(loopFit.ok, true);
  if (!loopFit.ok) return;
  assert.equal(loopFit.closedLoop, true);
  assert.ok(loopFit.vertexCount >= 2 && loopFit.vertexCount <= 10, `expected 2..10 loop anchors, got ${loopFit.vertexCount}`);
  // Every vertex in a closed loop has degree 2 (no open ends)
  const deg = new Map<string, number>();
  for (const s of loopFit.next.segments) {
    deg.set(s.startVertexId, (deg.get(s.startVertexId) ?? 0) + 1);
    deg.set(s.endVertexId, (deg.get(s.endVertexId) ?? 0) + 1);
  }
  for (const [vid, d] of deg.entries()) {
    assert.equal(d, 2, `closed loop vertex ${vid} must have degree 2`);
  }
});

test('#119 Outline Stroke (⇧⌘O) generates watertight closed thick wall profiles with Round & Flat caps + 3D Extrude', () => {
  const openLPath: SketchShape = {
    kind: 'polygon',
    points: [[0, 0], [30, 0], [30, 22]],
    closed: false,
    pending: false,
  };

  const roundRes = outlineStrokeToClosedProfile(openLPath, { thicknessMm: 4, cap: 'round', join: 'round' });
  assert.equal(roundRes.ok, true);
  if (!roundRes.ok) return;
  assert.equal(roundRes.shape.closed, true);
  assert.ok(roundRes.areaMm2 > 180, `expected wall area > 180 mm², got ${roundRes.areaMm2}`);
  assert.ok((roundRes.shape.bulges ?? []).some(b => Math.abs(b - 1) < 1e-3), 'Round cap uses exact semicircle bulge');
  extrudeAndVerify(roundRes.shape, 'Outline Stroke Round Cap/Join');

  const flatRes = outlineStrokeToClosedProfile(openLPath, { thicknessMm: 4, cap: 'flat', join: 'miter' });
  assert.equal(flatRes.ok, true);
  if (!flatRes.ok) return;
  assert.equal(flatRes.shape.closed, true);
  assert.ok(flatRes.areaMm2 > 180, `expected flat wall area > 180 mm², got ${flatRes.areaMm2}`);
  assert.ok((flatRes.shape.bulges ?? []).every(b => Math.abs(b) < 1e-4), 'Flat cap + miter join has crisp straight edges');
  extrudeAndVerify(flatRes.shape, 'Outline Stroke Flat Cap / Miter Join');

  // Cubic Bézier open stroke -> watertight closed wall
  const bezierPath: SketchShape = {
    kind: 'bezier',
    poles: [[0, 0], [10, 18], [28, -14], [40, 6]],
  };
  const bezRes = outlineStrokeToClosedProfile(bezierPath, { thicknessMm: 3, cap: 'round', join: 'round' });
  assert.equal(bezRes.ok, true);
  if (!bezRes.ok) return;
  assert.equal(bezRes.shape.closed, true);
  assert.ok(bezRes.areaMm2 > 90);
});

test('#119 Tidy Up (1D Row, 1D Column, 2D Grid) + On-Canvas Smart Gap Handle detection & uniform drag', () => {
  // 1. Messy 3-box horizontal row
  const scatteredRow: SketchShape[] = [
    { kind: 'rectangle', a: [0, 0], b: [10, 10] },
    { kind: 'rectangle', a: [14, 3], b: [24, 13] },
    { kind: 'rectangle', a: [38, -2], b: [48, 8] },
  ];
  const rowRes = tidyUpShapes(scatteredRow, [0, 1, 2]);
  assert.equal(rowRes.ok, true);
  if (!rowRes.ok) return;
  assert.equal(rowRes.layout, 'row');
  const b0 = computeShapeBounds(rowRes.shapes[0])!;
  const b1 = computeShapeBounds(rowRes.shapes[1])!;
  const b2 = computeShapeBounds(rowRes.shapes[2])!;
  assert.ok(Math.abs(b0.cy - b1.cy) < 0.1 && Math.abs(b1.cy - b2.cy) < 0.1, 'Row vertical centers aligned');
  const gap01 = b1.minX - b0.maxX;
  const gap12 = b2.minX - b1.maxX;
  assert.ok(Math.abs(gap01 - gap12) < 0.1, 'Horizontal gaps equalized');

  // Detect Smart Gap Handles & uniformly adjust gap to 12 mm
  const gapGroup = detectSmartGapHandles(rowRes.shapes, [0, 1, 2]);
  assert.ok(gapGroup !== null, 'Smart Gap handles detected on tidied row');
  assert.equal(gapGroup.axis, 'horizontal');
  assert.equal(gapGroup.handles.length, 2);

  const widened = applyUniformSmartGap(rowRes.shapes, gapGroup.orderedShapeIndices, gapGroup.axis, 12);
  const w0 = computeShapeBounds(widened[0])!;
  const w1 = computeShapeBounds(widened[1])!;
  const w2 = computeShapeBounds(widened[2])!;
  assert.ok(Math.abs((w1.minX - w0.maxX) - 12) < 0.1);
  assert.ok(Math.abs((w2.minX - w1.maxX) - 12) < 0.1);

  // 2. Messy 3-box vertical column
  const scatteredCol: SketchShape[] = [
    { kind: 'rectangle', a: [2, 40], b: [12, 50] },
    { kind: 'rectangle', a: [-1, 22], b: [9, 32] },
    { kind: 'rectangle', a: [3, 0], b: [13, 10] },
  ];
  const colRes = tidyUpShapes(scatteredCol, [0, 1, 2]);
  assert.equal(colRes.ok, true);
  if (!colRes.ok) return;
  assert.equal(colRes.layout, 'column');
  const colGapGroup = detectSmartGapHandles(colRes.shapes, [0, 1, 2]);
  assert.ok(colGapGroup !== null && colGapGroup.axis === 'vertical');

  // 3. Messy 4-box 2D grid
  const scatteredGrid: SketchShape[] = [
    { kind: 'rectangle', a: [0, 30], b: [10, 40] },
    { kind: 'rectangle', a: [25, 33], b: [35, 43] },
    { kind: 'rectangle', a: [2, 2], b: [12, 12] },
    { kind: 'rectangle', a: [29, 0], b: [39, 10] },
  ];
  const gridRes = tidyUpShapes(scatteredGrid, [0, 1, 2, 3]);
  assert.equal(gridRes.ok, true);
  if (!gridRes.ok) return;
  assert.equal(gridRes.layout, 'grid');
  const g0 = computeShapeBounds(gridRes.shapes[0])!;
  const g1 = computeShapeBounds(gridRes.shapes[1])!;
  const g2 = computeShapeBounds(gridRes.shapes[2])!;
  const g3 = computeShapeBounds(gridRes.shapes[3])!;
  assert.ok(Math.abs(g0.cy - g1.cy) < 0.1, 'Top row aligned');
  assert.ok(Math.abs(g2.cy - g3.cy) < 0.1, 'Bottom row aligned');
  assert.ok(Math.abs(g0.cx - g2.cx) < 0.1, 'Left column aligned');
  assert.ok(Math.abs(g1.cx - g3.cx) < 0.1, 'Right column aligned');
});

test('#119 Proportional Scale Tool (K) scales Rounded Rect (Corner R) + Text + Circle + Slot uniformly by 1.5x', () => {
  const rectRes = applyRectCornerRadius({ kind: 'rectangle', a: [0, 0], b: [20, 10] }, 2);
  assert.equal(rectRes.ok, true);
  if (!rectRes.ok) return;

  const shapes: SketchShape[] = [
    rectRes.shape,
    { kind: 'circle', c: [30, 5], r: 4 },
    { kind: 'slot', a: [0, 20], b: [12, 20], r: 3 },
    { kind: 'text', at: [20, 20], text: 'CAD', size: 8, font: 'sans' },
  ];

  const scaled = scaleShapesProportionally(shapes, [0, 1, 2, 3], 1.5);
  // 1. Rounded Rect width/height AND Corner R scaled by exact 1.5x
  const scaledRectBounds = computeShapeBounds(scaled[0])!;
  assert.ok(Math.abs(scaledRectBounds.width - 30) < 0.15, `expected rect width 30, got ${scaledRectBounds.width}`);
  assert.ok(Math.abs(scaledRectBounds.height - 15) < 0.15, `expected rect height 15, got ${scaledRectBounds.height}`);
  const scaledCornerR = readShapeCornerRadius(scaled[0]);
  assert.ok(scaledCornerR !== null && Math.abs(scaledCornerR - 3) < 0.15, `expected Corner R 3, got ${scaledCornerR}`);

  // 2. Circle radius 4 -> 6
  const scaledCircle = scaled[1];
  assert.equal(scaledCircle.kind, 'circle');
  if (scaledCircle.kind === 'circle') {
    assert.ok(Math.abs(scaledCircle.r - 6) < 0.05);
  }

  // 3. Slot radius 3 -> 4.5
  const scaledSlot = scaled[2];
  assert.equal(scaledSlot.kind, 'slot');
  if (scaledSlot.kind === 'slot') {
    assert.ok(Math.abs(scaledSlot.r - 4.5) < 0.05);
  }

  // 4. Text font size 8 -> 12
  const scaledText = scaled[3];
  assert.equal(scaledText.kind, 'text');
  if (scaledText.kind === 'text') {
    assert.ok(Math.abs(scaledText.size - 12) < 0.05);
  }
});

test('#119 Wave B JSON locale parity (en.json / ko.json) & zero third-party trademark strings', () => {
  const parityEnKo = findMissingI18nKeys('en', 'ko');
  const parityKoEn = findMissingI18nKeys('ko', 'en');
  assert.equal(parityEnKo.ok, true, `missing in ko: ${parityEnKo.missingInTarget.join(',')}`);
  assert.equal(parityKoEn.ok, true, `missing in en: ${parityKoEn.missingInTarget.join(',')}`);
  assert.equal(Object.keys(enJson).length, Object.keys(koJson).length);
  assert.ok(Object.keys(enJson).length >= 285);

  // Verify Wave B source & locale files contain zero third-party product trademarks
  const forbiddenTerms = ['fig' + 'ma', 'solid' + 'works', 'sha' + 'pr', 'plasti' + 'city', 'app' + 'le', 'i' + 'os'];
  const waveBFiles = [
    path.resolve(process.cwd(), 'src/sketch/sketchVectorWaveB.ts'),
    ...fs.readdirSync(path.resolve(process.cwd(), 'src/i18n/locales/en')).filter((f) => f.endsWith('.json')).map((f) => path.resolve(process.cwd(), 'src/i18n/locales/en', f)),
    ...fs.readdirSync(path.resolve(process.cwd(), 'src/i18n/locales/ko')).filter((f) => f.endsWith('.json')).map((f) => path.resolve(process.cwd(), 'src/i18n/locales/ko', f)),
  ];
  for (const filePath of waveBFiles) {
    const content = fs.readFileSync(filePath, 'utf8').toLowerCase();
    for (const term of forbiddenTerms) {
      const rx = new RegExp(`\\b${term}\\b`, 'i');
      assert.equal(rx.test(content), false, `Forbidden trademark "${term}" found in ${path.basename(filePath)}`);
    }
  }
});

test('#370 Mid-Path split preserves sibling Circle & Scissor Swipe Trim trims 1-boundary protruding tails', () => {
  // 1. Mid-path vertex split on Rect with overlapping Circle preserves the sibling Circle cleanly
  const rect: SketchShape = { kind: 'rectangle', a: [-20, -15], b: [20, 15] };
  const circle: SketchShape = { kind: 'circle', c: [15, 0], r: 12 };
  const unified = unifySketchVectorNetwork({
    plane: 'xy',
    tool: 'select',
    shape: circle,
    done: [rect],
    picked: [],
    editDim: null,
  });
  const seg = unified.network.segments[0];
  assert.ok(seg);
  const split = insertMidPathVertexOnSegment(unified.network, seg.id, 0.5);
  assert.equal(split.ok, true);
  if (split.ok) {
    const exported = exportVectorNetworkToSketchShapes(split.next);
    assert.ok(exported.some(s => s.kind === 'circle'), 'Sibling Circle MUST survive mid-path split');
    assert.ok(exported.some(s => s.kind === 'polygon' && s.closed), 'Split Rect polygon MUST survive');
  }

  // 2. Scissor Swipe Trim trims a 1-boundary protruding tail cleanly
  const box: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
  const tailLine: SketchShape = { kind: 'polygon', points: [[-10, 10], [10, 10]], closed: false, pending: false };
  const swiped = scissorSwipeTrimSketchShapes([box, tailLine], [[-5, 2], [-5, 18]]);
  assert.equal(swiped.ok, true, `1-boundary scissor swipe failed: ${swiped.ok ? '' : swiped.reason}`);
  if (swiped.ok) {
    assert.equal(swiped.trimmedCount, 1);
    const trimmedTail = swiped.shapes.find(s => s.kind === 'polygon' && !s.closed);
    assert.ok(trimmedTail && trimmedTail.kind === 'polygon');
    if (trimmedTail && trimmedTail.kind === 'polygon') {
      const minX = Math.min(...trimmedTail.points.map(p => p[0]));
      assert.ok(minX >= -0.05, `Protruding tail x<0 should be trimmed cleanly, got minX=${minX}`);
    }
  }
});

test('#373 Path Edit vertex & outer-edge Delete removes ONLY target entity (never whole shape)', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [30, 20] };
  const baseSketch = {
    plane: 'xy' as const,
    tool: 'select' as const,
    shape: rect,
    done: [],
    picked: [],
    editDim: null,
  };
  const { network } = unifySketchVectorNetwork(baseSketch);
  assert.equal(network.vertices.length, 4);
  assert.equal(network.segments.length, 4);

  // 1. Plain Delete on 1 vertex -> removes ONLY that vertex + its 2 incident edges (3 verts, 2 open edges remain!)
  const rawVertDel = deleteNetworkVerticesRaw(network, [network.vertices[0].id]);
  assert.equal(rawVertDel.ok, true);
  if (rawVertDel.ok) {
    assert.equal(rawVertDel.next.vertices.length, 3);
    assert.equal(rawVertDel.next.segments.length, 2);
    const exported = exportVectorNetworkToSketchShapes(rawVertDel.next);
    assert.equal(exported.length, 1);
    assert.equal(exported[0].kind, 'polygon');
    if (exported[0].kind === 'polygon') {
      assert.equal(exported[0].closed, false);
      assert.equal(exported[0].points.length, 3);
    }
  }

  // 2. Shift+Delete on 1 vertex -> Delete & Heal (3 verts, 3 closed edges remain!)
  const healVertDel = deleteAndHealNetworkVertices(network, [network.vertices[0].id]);
  assert.equal(healVertDel.ok, true);
  if (healVertDel.ok) {
    assert.equal(healVertDel.next.vertices.length, 3);
    assert.equal(healVertDel.next.segments.length, 3);
    const exported = exportVectorNetworkToSketchShapes(healVertDel.next);
    assert.equal(exported.length, 1);
    assert.equal(exported[0].kind, 'polygon');
    if (exported[0].kind === 'polygon') {
      assert.equal(exported[0].closed, true);
      assert.equal(exported[0].points.length, 3);
    }
  }

  // 3. Plain Delete on 1 outer edge -> removes ONLY that 1 edge (4 verts, 3 open U-shape edges remain!)
  const edgeDel = healDeleteSegmentWithRegionRetention(baseSketch, network, network.segments[0].id, false);
  assert.equal(edgeDel.ok, true);
  if (edgeDel.ok) {
    assert.equal(edgeDel.nextNet.vertices.length, 4);
    assert.equal(edgeDel.nextNet.segments.length, 3);
    assert.ok(edgeDel.nextSketch.shape && edgeDel.nextSketch.shape.kind === 'polygon');
    if (edgeDel.nextSketch.shape && edgeDel.nextSketch.shape.kind === 'polygon') {
      assert.equal(edgeDel.nextSketch.shape.closed, false);
      assert.equal(edgeDel.nextSketch.shape.points.length, 4);
    }
  }
});
