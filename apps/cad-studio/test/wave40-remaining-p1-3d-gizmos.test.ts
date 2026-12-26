import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { Selection } from '@barocss/cad-model/app';
import {
  resolveChamferAngleGizmoSpec,
  resolveChamferSecondaryHandleSpec,
  resolveCircularPatternRingSpec,
  resolveCurvePatternHandleSpecs,
  resolveDraftPullArrowSpec,
  resolveFilletEndRadiusHandleSpec,
  resolveHistoryFilletEndRadiusHandleSpec,
  resolveLoftHandleSpecs,
  resolveMirrorOffsetHandleSpec,
  resolveOffsetFaceHandleSpec,
  resolvePatternCountHandleSpec,
  resolvePipeWallHandleSpec,
  resolveRibWidthHandleSpec,
  resolveSelectedEdgeAnchorFrame,
  resolveShellPerFaceHandleSpecs,
  resolveShellThicknessHandleSpec,
  resolveSweepCurveGizmoSpecs,
  resolveThinExtrudeThicknessHandleSpec,
} from '../src/viewport/useCommandGizmos';
import { resolveSweepCurveGizmoSpecsFromNode } from '../src/viewport/gizmos/sweepLoftPatternGizmo';
import {
  buildHistoryEditTransformGizmo,
  resolveIdleEditCommand,
  withCurveBodyPatternEditHandles,
  withSurfaceLoftEditHandles,
  withSweepCurveEditHandles,
} from '../src/viewport/gizmos/historyEditGizmo';
import { createPatternHistoryEditCommand } from '../src/app/mcadAxisUnconstrainedCommands';
import { resolveCurvePatternGuideSpec } from '../src/viewport/curvePatternGuide';
import { syncParametricBoxMadeValues } from '../src/app/directEditInverseBridge';
import { shouldClearIncompatibleSelectionForPrereq } from '../src/app/studioCommandLaunch';
import { formatTreeFeatureLabel, translateNoticeText } from '../src/i18n/fieldsRibbonI18n';
import { formatAutoDimensionToast } from '../src/ui/drawing/useDrawingExports';

const SRC_ROOT = path.resolve(import.meta.dirname, '../src');

function emptySelection(): Selection {
  return { bodies: [], faces: [], edges: [], sketches: [], vertices: [] };
}

function evalBodies(doc: StudioDoc): BodyResult[] {
  const res = evaluateDoc(doc, 1);
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error('evaluateDoc failed');
  return res.bodies;
}

function makeBoxBody(min: [number, number] = [0, 0], max: [number, number] = [20, 10], height = 10): BodyResult[] {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min, max });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height });
  return evalBodies(doc);
}

function makeCylinderBody(radius = 10, height = 20): BodyResult[] {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height });
  return evalBodies(doc);
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function norm(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

test('Wave 40.1: resolveCircularPatternRingSpec supports X/Y/Z and custom axisVector on circular-pattern & circular-feature-pattern', () => {
  const bodies = makeBoxBody([10, 0], [30, 10], 10);
  const sel: Selection = { ...emptySelection(), bodies: [0] };

  for (const cmdId of ['circular-pattern', 'circular-feature-pattern'] as const) {
    for (const [axisKey, expectedAxis] of [
      ['x', [1, 0, 0]],
      ['y', [0, 1, 0]],
      ['z', [0, 0, 1]],
    ] as const) {
      const spec = resolveCircularPatternRingSpec(
        { cmd: { id: cmdId }, ctx: { selection: sel }, values: { axis: axisKey, span: 180, pivotX: 0, pivotY: 0, pivotZ: 5 } },
        bodies,
      );
      assert.ok(spec, `${cmdId} axis=${axisKey} must return a ring spec`);
      assert.deepEqual(spec.axis, expectedAxis);
      assert.deepEqual(spec.origin, [0, 0, 5]);
      assert.equal(spec.value, 180);
      assert.equal(spec.min, 1);
      assert.equal(spec.max, 360);
      assert.ok(Math.abs(norm(spec.axis) - 1) < 1e-6);
      assert.ok(Math.abs(norm(spec.radial) - 1) < 1e-6);
      assert.ok(Math.abs(dot(spec.axis, spec.radial)) < 1e-6, 'axis and radial must be orthonormal');
    }

    // Custom arbitrary axisVector
    const customSpec = resolveCircularPatternRingSpec(
      {
        cmd: { id: cmdId },
        ctx: { selection: sel },
        values: { axis: 'custom', axisVector: [1, 1, 1], span: 270 },
      },
      bodies,
    );
    assert.ok(customSpec, `${cmdId} custom axisVector must return a ring spec`);
    const invSqrt3 = 1 / Math.sqrt(3);
    assert.ok(Math.abs(customSpec.axis[0] - invSqrt3) < 1e-6);
    assert.ok(Math.abs(customSpec.axis[1] - invSqrt3) < 1e-6);
    assert.ok(Math.abs(customSpec.axis[2] - invSqrt3) < 1e-6);
    assert.ok(Math.abs(dot(customSpec.axis, customSpec.radial)) < 1e-6);
    assert.equal(customSpec.value, 270);
    // Defaults to body center when pivot fields are omitted
    assert.ok(Math.abs(customSpec.origin[0] - 20) < 1e-3);
    assert.ok(Math.abs(customSpec.origin[1] - 5) < 1e-3);
    assert.ok(Math.abs(customSpec.origin[2] - 5) < 1e-3);
  }

  // Picked edge/cylinder axisDir + axisOrigin format
  const pickedSpec = resolveCircularPatternRingSpec(
    {
      cmd: { id: 'circular-pattern' },
      ctx: { selection: sel },
      values: { axis: 'picked', axisDir: '0, 3, 4', axisOrigin: '1, 2, 3', span: 90 },
    },
    bodies,
  );
  assert.ok(pickedSpec);
  assert.deepEqual(pickedSpec.origin, [1, 2, 3]);
  assert.ok(Math.abs(pickedSpec.axis[1] - 0.6) < 1e-6);
  assert.ok(Math.abs(pickedSpec.axis[2] - 0.8) < 1e-6);
  assert.ok(Math.abs(dot(pickedSpec.axis, pickedSpec.radial)) < 1e-6);
});

test('Wave 40.2: resolveMirrorOffsetHandleSpec & Viewport on-gizmo YZ/XZ/XY plane bar', () => {
  const bodies = makeBoxBody([0, 0], [20, 10], 10);
  const sel: Selection = { ...emptySelection(), bodies: [0] };

  const yz = resolveMirrorOffsetHandleSpec({ cmd: { id: 'mirror' }, ctx: { selection: sel }, values: { plane: 'yz', at: 20 } }, bodies);
  assert.ok(yz);
  assert.equal(yz.key, 'at');
  assert.deepEqual(yz.dir, [1, 0, 0]);
  assert.equal(yz.at[0], 20);

  const xz = resolveMirrorOffsetHandleSpec({ cmd: { id: 'mirror' }, ctx: { selection: sel }, values: { plane: 'xz', at: 10 } }, bodies);
  assert.ok(xz);
  assert.deepEqual(xz.dir, [0, 1, 0]);
  assert.equal(xz.at[1], 10);

  const xy = resolveMirrorOffsetHandleSpec({ cmd: { id: 'mirror' }, ctx: { selection: sel }, values: { plane: 'xy', offset: 12 } }, bodies);
  assert.ok(xy);
  assert.equal(xy.key, 'offset');
  assert.deepEqual(xy.dir, [0, 0, 1]);
  assert.equal(xy.at[2], 12);

  const custom = resolveMirrorOffsetHandleSpec(
    {
      cmd: { id: 'mirror' },
      ctx: { selection: sel },
      values: { plane: 'custom', planeOrigin: '0,0,0', planeNormal: '0,3,4', offset: 5 },
    },
    bodies,
  );
  assert.ok(custom);
  assert.equal(custom.key, 'offset');
  assert.ok(Math.abs(custom.dir[1] - 0.6) < 1e-6);
  assert.ok(Math.abs(custom.dir[2] - 0.8) < 1e-6);
  assert.ok(Math.abs(custom.at[1] - 3) < 1e-6);
  assert.ok(Math.abs(custom.at[2] - 4) < 1e-6);

  // Verify Viewport overlays render on-gizmo data-mirror-plane-bar with yz/xz/xy buttons
  const viewportSrc = fs.readFileSync(path.join(SRC_ROOT, 'viewport/view/useViewportOverlays.tsx'), 'utf8');
  assert.ok(viewportSrc.includes('data-mirror-plane-bar="true"'), 'Viewport must render data-mirror-plane-bar');
  assert.ok(viewportSrc.includes('data-mirror-plane={opt.plane}'), 'Viewport must render data-mirror-plane buttons');
  assert.ok(viewportSrc.includes("plane: 'yz'") && viewportSrc.includes("plane: 'xz'") && viewportSrc.includes("plane: 'xy'"));
});

test('Wave 40.3: resolveShellThicknessHandleSpec provides thickness arrow on closed box and curved cylinder', () => {
  const boxBodies = makeBoxBody([0, 0], [20, 20], 10);
  const closedSel: Selection = { ...emptySelection(), bodies: [0] };
  const closedSpec = resolveShellThicknessHandleSpec(
    { cmd: { id: 'shell' }, ctx: { selection: closedSel }, values: { t: 2, wallMode: 'uniform' } },
    boxBodies,
  );
  assert.ok(closedSpec, 'closed box shell must provide a thickness handle');
  assert.equal(closedSpec.key, 't');
  assert.deepEqual(closedSpec.dir, [0, 0, -1]);
  assert.equal(closedSpec.min, 0.2);
  assert.equal(closedSpec.max, 50);
  assert.ok(Math.abs(closedSpec.at[0] - 10) < 1e-3);
  assert.ok(Math.abs(closedSpec.at[1] - 10) < 1e-3);
  assert.ok(Math.abs(closedSpec.at[2] - 8) < 1e-3);

  // Curved lateral face of a cylinder
  const cylBodies = makeCylinderBody(10, 20);
  const curvedIdx = cylBodies[0].mesh.faces.findIndex(f => f.kind === 'curved');
  assert.ok(curvedIdx >= 0, 'cylinder must have a curved lateral face');
  const curvedFace = cylBodies[0].mesh.faces[curvedIdx];
  const curvedSpec = resolveShellThicknessHandleSpec(
    { cmd: { id: 'shell' }, ctx: { selection: { ...emptySelection(), faces: [{ body: 0, face: curvedIdx }] } }, values: { t: 1.5, wallMode: 'uniform' } },
    cylBodies,
  );
  assert.ok(curvedSpec, 'curved cylinder face shell must provide a thickness handle');
  assert.equal(curvedSpec.key, 't');
  assert.ok(dot(curvedSpec.dir, curvedFace.normal) < -0.99, 'thickness arrow must point inward along -normal');

  // Per-face mode suppresses single uniform handle
  const perFace = resolveShellThicknessHandleSpec(
    { cmd: { id: 'shell' }, ctx: { selection: closedSel }, values: { t: 2, wallMode: 'per-face' } },
    boxBodies,
  );
  assert.equal(perFace, null);
});

test('Wave 40.4: resolveThinExtrudeThicknessHandleSpec adds perpendicular wall thickness arrow', () => {
  const bodies = makeBoxBody([0, 0], [20, 20], 10);
  const primary = { at: [10, 10, 10] as Vec3, dir: [0, 0, 1] as Vec3 };

  const outward = resolveThinExtrudeThicknessHandleSpec(
    { cmd: { id: 'thin-extrude' }, ctx: { selection: emptySelection() }, values: { wallThickness: 3, wallSide: 'outside' } },
    bodies,
    primary,
  );
  assert.ok(outward);
  assert.equal(outward.key, 'wallThickness');
  assert.ok(Math.abs(dot(outward.dir, primary.dir)) < 1e-6, 'wall thickness arrow must be perpendicular to extrusion dir');
  assert.ok(Math.abs(norm(outward.dir) - 1) < 1e-6);

  const inward = resolveThinExtrudeThicknessHandleSpec(
    { cmd: { id: 'thin-extrude' }, ctx: { selection: emptySelection() }, values: { wallThickness: 3, wallSide: 'inside' } },
    bodies,
    primary,
  );
  assert.ok(inward);
  assert.ok(dot(outward.dir, inward.dir) < -0.99, 'inside wallSide must flip thickness direction');
});

test('Wave 40.5: resolveRibWidthHandleSpec adds perpendicular rib width arrow at midpoint', () => {
  const bodies = makeBoxBody([0, 0], [30, 20], 10);
  const existing = [
    { key: 'x', at: [15, 10, 10] as Vec3, dir: [1, 0, 0] as Vec3 },
    { key: 'height', at: [15, 10, 16] as Vec3, dir: [0, 0, 1] as Vec3 },
    { key: 'length', at: [25, 10, 13] as Vec3, dir: [1, 0, 0] as Vec3 },
  ];
  const spec = resolveRibWidthHandleSpec(
    { cmd: { id: 'rib' }, ctx: { selection: emptySelection() }, values: { width: 4, height: 6, x: 15, y: 10 } },
    bodies,
    existing,
  );
  assert.ok(spec);
  assert.equal(spec.key, 'width');
  assert.deepEqual(spec.dir, [0, 1, 0]);
  assert.deepEqual(spec.at, [15, 12, 13]);
  assert.equal(spec.scale, 2);

  // Fallback without existingHandles
  const fallback = resolveRibWidthHandleSpec(
    { cmd: { id: 'rib' }, ctx: { selection: emptySelection() }, values: { thickness: 2, height: 4, x: 10, y: 5 } },
    bodies,
  );
  assert.ok(fallback);
  assert.equal(fallback.key, 'thickness');
  assert.deepEqual(fallback.dir, [0, 1, 0]);
  assert.deepEqual(fallback.at, [10, 6, 12]);
});

test('Wave 40.6: resolveFilletEndRadiusHandleSpec adds endRadius handle at opposite edge endpoint in variable mode', () => {
  const bodies = makeBoxBody([0, 0], [20, 10], 10);
  const edgeIdx = bodies[0].mesh.edges.findIndex(e => e.a && e.b && Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]) > 5);
  assert.ok(edgeIdx >= 0);
  const edge = bodies[0].mesh.edges[edgeIdx];
  const sel: Selection = { ...emptySelection(), edges: [{ body: 0, edge: edgeIdx }] };

  // Constant radius -> null
  assert.equal(
    resolveFilletEndRadiusHandleSpec(
      { cmd: { id: 'fillet' }, ctx: { selection: sel }, values: { radius: 2, endRadius: 0 } },
      bodies,
      { at: edge.a, dir: [0, 0, 1] },
    ),
    null,
  );

  // Variable mode (endRadius > 0) with primary near edge.a -> endRadius at edge.b
  const nearA = resolveFilletEndRadiusHandleSpec(
    { cmd: { id: 'fillet' }, ctx: { selection: sel }, values: { radius: 2, endRadius: 4 } },
    bodies,
    { at: edge.a, dir: [0, 0, 1] },
  );
  assert.ok(nearA);
  assert.equal(nearA.key, 'endRadius');
  assert.deepEqual(nearA.at, edge.b);
  assert.deepEqual(nearA.dir, [0, 0, 1]);

  // Variable mode (variable: true) with primary near edge.b -> endRadius at edge.a
  const nearB = resolveFilletEndRadiusHandleSpec(
    { cmd: { id: 'fillet' }, ctx: { selection: sel }, values: { radius: 2, variable: true } },
    bodies,
    { at: edge.b, dir: [0, 1, 0] },
  );
  assert.ok(nearB);
  assert.equal(nearB.key, 'endRadius');
  assert.deepEqual(nearB.at, edge.a);
  assert.deepEqual(nearB.dir, [0, 1, 0]);
});

test('Wave 40 i18n: strict EN/KO key parity in viewport.json including new Wave 40 keys', () => {
  const en = JSON.parse(fs.readFileSync(path.join(SRC_ROOT, 'i18n/locales/en/viewport.json'), 'utf8')) as Record<string, string>;
  const ko = JSON.parse(fs.readFileSync(path.join(SRC_ROOT, 'i18n/locales/ko/viewport.json'), 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  for (const key of [
    'viewport.gizmo.circularSpan',
    'viewport.mirrorGizmo.planeGroup',
    'viewport.gizmo.loftStartTangent',
    'viewport.gizmo.loftEndTangent',
    'viewport.gizmo.sweepTwist',
    'viewport.gizmo.sweepScale',
    'viewport.gizmo.pipeWall',
    'viewport.gizmo.curveSpacing',
    'viewport.gizmo.curveCount',
    'viewport.gizmo.curveStartOffset',
  ]) {
    assert.ok(en[key] && en[key].trim().length > 0, `EN missing ${key}`);
    assert.ok(ko[key] && ko[key].trim().length > 0, `KO missing ${key}`);
  }
});

test('QA Wave 2B (#1322): Loft, Sweep-curve, Curve Pattern, per-face Shell, variable Fillet & asymmetric Chamfer 3D gizmos', () => {
  // 1. Loft: parallel sketches at Z=0 and Z=25 produce startMagnitude & endMagnitude handles
  let loftDoc = emptyDoc();
  loftDoc = withNode(loftDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] });
  loftDoc = withNode(loftDoc, {
    kind: 'sketch',
    plane: { origin: [0, 0, 25], normal: [0, 0, 1], xAxis: [1, 0, 0] },
    profile: 'circle',
    center: [10, 10],
    radius: 8,
  });
  const loftHandles = resolveLoftHandleSpecs(
    { cmd: { id: 'loft' }, ctx: { doc: loftDoc, selection: { ...emptySelection(), sketches: [0, 1] } }, values: {} },
    [],
  );
  assert.equal(loftHandles.length, 2, 'loft must expose startMagnitude and endMagnitude handles');
  assert.deepEqual(loftHandles.map(h => h.key), ['startMagnitude', 'endMagnitude']);
  assert.ok(Math.abs(loftHandles[0]!.at[2] - 0) < 1e-6);
  assert.ok(Math.abs(loftHandles[1]!.at[2] - 25) < 1e-6);
  assert.ok(dot(loftHandles[0]!.dir, [0, 0, 1]) > 0.99);
  assert.ok(dot(loftHandles[1]!.dir, [0, 0, -1]) > 0.99);

  // 2. Sweep-curve: end twist arc + radial end scale handle
  const boxBodies = makeBoxBody([0, 0], [20, 10], 10);
  const sweepSpecs = resolveSweepCurveGizmoSpecs(
    {
      cmd: { id: 'sweep-curve' },
      ctx: { doc: emptyDoc(), selection: { ...emptySelection(), edges: [{ body: 0, edge: 0 }] } },
      values: { sweepTwist: 30, sweepScale: 1.5 },
    },
    boxBodies,
  );
  assert.ok(sweepSpecs, 'sweep-curve must resolve end twist ring and scale handle');
  assert.equal(sweepSpecs.twistRing.value, 30);
  assert.equal(sweepSpecs.twistRing.min, -180);
  assert.equal(sweepSpecs.twistRing.max, 180);
  assert.equal(sweepSpecs.scaleHandle.key, 'sweepScale');
  assert.ok(Math.abs(dot(sweepSpecs.twistRing.axis, sweepSpecs.scaleHandle.dir)) < 1e-6);

  // 3. Curve Pattern: draggable spacing / count / startOffset handles along guide curve
  let curveDoc = emptyDoc();
  curveDoc = withNode(curveDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[0, 0], [50, 0], [50, 50]] });
  const guideSpacing = resolveCurvePatternGuideSpec(curveDoc, boxBodies, { guide: 'sketch:0', spacingMode: 'spacing', spacing: 15, startOffset: 0, endOffset: 0 });
  assert.ok(guideSpacing);
  const spacingHandles = resolveCurvePatternHandleSpecs(
    { cmd: { id: 'curve-body-pattern' }, values: { guide: 'sketch:0', spacingMode: 'spacing', spacing: 15, startOffset: 0 } },
    guideSpacing,
  );
  assert.deepEqual(spacingHandles.map(h => h.key), ['spacing', 'startOffset']);
  const countHandles = resolveCurvePatternHandleSpecs(
    { cmd: { id: 'curve-body-pattern' }, values: { guide: 'sketch:0', spacingMode: 'count', count: 5, startOffset: 0 } },
    guideSpacing,
  );
  assert.deepEqual(countHandles.map(h => h.key), ['count', 'startOffset']);

  // 4. Shell per-face mode: individual inward thickness handles for all 6 box walls
  const perFaceHandles = resolveShellPerFaceHandleSpecs(
    {
      cmd: { id: 'shell' },
      ctx: { selection: { ...emptySelection(), bodies: [0] } },
      values: { wallMode: 'per-face', bottomWall: 2, topWall: 2, frontWall: 1.5, backWall: 1.5, leftWall: 3, rightWall: 3 },
    },
    boxBodies,
  );
  assert.equal(perFaceHandles.length, 6, 'per-face box shell must expose 6 wall thickness handles');
  assert.deepEqual(perFaceHandles.find(h => h.key === 'topWall')?.dir, [0, 0, -1]);
  assert.deepEqual(perFaceHandles.find(h => h.key === 'bottomWall')?.dir, [0, 0, 1]);

  // 5. Variable Fillet with fillet.radiusMode === 'varying' & face-only selection
  const varFaceEndR = resolveFilletEndRadiusHandleSpec(
    { cmd: { id: 'fillet' }, ctx: { selection: { ...emptySelection(), faces: [{ body: 0, face: 0 }] } }, values: { radius: 2, endRadius: 0 }, fillet: { radiusMode: 'varying' } },
    boxBodies,
    { at: [0, 0, 10], dir: [0, 0, 1] },
  );
  assert.ok(varFaceEndR && varFaceEndR.key === 'endRadius');

  // 6. Asymmetric Chamfer (two-distance / two-distances & distance-angle)
  const cham2 = resolveChamferSecondaryHandleSpec({ at: [10, 0, 10], dir: [0, 0, 1] }, [1, 0, 0], { profile: 'two-distances', distance: 2, distance2: 4 });
  assert.ok(cham2 && cham2.key === 'distance2');
  const chamAng = resolveChamferAngleGizmoSpec({ at: [10, 0, 10], dir: [0, 0, 1] }, [1, 0, 0], { profile: 'distance-angle', distance: 2, angle: 30 });
  assert.ok(chamAng && chamAng.value === 30);
});

test('QA Wave 2B (#1318, #1317): Pipe wall handle, KO localization, pattern invalid count suppression & box made.values sync', () => {
  const boxBodies = makeBoxBody([0, 0], [64, 32], 8);

  // Pipe wall 3D handle
  const wallHandle = resolvePipeWallHandleSpec(
    { cmd: { id: 'pipe' }, ctx: { selection: emptySelection() }, values: { wall: 1.5 } },
    boxBodies,
    [{ key: 'h', at: [0, 0, 10], dir: [0, 0, 1] }],
  );
  assert.ok(wallHandle && wallHandle.key === 'wall');
  assert.ok(Math.abs(dot(wallHandle.dir, [0, 0, 1])) < 1e-6);

  // KO localization of tight-bend sweep toast & timeline open-path-sweep / Pipe Ø8 labels
  const koToast = translateNoticeText('ko', 'The path bends too tightly for this profile');
  assert.ok(!/The path bends too tightly/i.test(koToast) && koToast.includes('경로'));
  assert.equal(formatTreeFeatureLabel('open-path-sweep', 'ko'), '파이프');
  assert.equal(formatTreeFeatureLabel('Pipe Ø8', 'ko'), '파이프 Ø8');

  // Circular pattern suppresses canvas ring/pill when count is invalid (< 2 or > 64)
  const sel: Selection = { ...emptySelection(), bodies: [0] };
  assert.equal(resolveCircularPatternRingSpec({ cmd: { id: 'circular-pattern' }, ctx: { selection: sel }, values: { axis: 'z', span: 360, count: 1 } }, boxBodies), null);
  assert.equal(resolveCircularPatternRingSpec({ cmd: { id: 'circular-pattern' }, ctx: { selection: sel }, values: { axis: 'z', span: 360, count: 500 } }, boxBodies), null);

  // syncParametricBoxMadeValues updates Box 64×32×8 -> 64×32×18 on direct-edit inverse (+0)
  let boxDoc = emptyDoc();
  boxDoc = withNode(boxDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [64, 32] });
  boxDoc = withNode(boxDoc, { kind: 'extrude', sketch: 0, height: 18, made: { command: 'box', nodes: 2, values: { w: 64, d: 32, h: 8 } } });
  const synced = syncParametricBoxMadeValues(boxDoc, 1);
  const extNode = synced.nodes[1];
  assert.equal(extNode?.kind, 'extrude');
  if (extNode?.kind === 'extrude') {
    assert.equal(extNode.made?.values?.h, 18);
    assert.equal(extNode.made?.values?.w, 64);
    assert.equal(extNode.made?.values?.d, 32);
  }
});

test('QA Wave 3B (#1344, #1343): Fillet/Chamfer edge midpoint anchor, Draft pull flip arrow, stale edge clear & HUD i18n', () => {
  const boxBodies = makeBoxBody([-32, -16], [32, 16], 8);
  const mesh = boxBodies[0].mesh;
  const backEdgeIdx = mesh.edges.findIndex(e => e.names.some(n => n.includes('bottom') && n.includes('side2')));
  assert.ok(backEdgeIdx >= 0, 'back bottom edge must exist on 64x32x8 bracket');
  const backEdge = mesh.edges[backEdgeIdx];
  const expectedMid: Vec3 = [
    (backEdge.a[0] + backEdge.b[0]) * 0.5,
    (backEdge.a[1] + backEdge.b[1]) * 0.5,
    (backEdge.a[2] + backEdge.b[2]) * 0.5,
  ];

  // Even when rawFrame.at is pushed 50 mm out into empty space, resolveSelectedEdgeAnchorFrame anchors on the selected edge midpoint
  const anchoredFillet = resolveSelectedEdgeAnchorFrame(
    {
      cmd: { id: 'fillet' },
      ctx: { selection: { ...emptySelection(), edges: [{ body: 0, edge: backEdgeIdx }] } },
      values: { radius: 50 },
    },
    boxBodies,
    { at: [0, -50, -50], dir: [0, -1, 0] },
  );
  assert.ok(Math.hypot(anchoredFillet.at[0] - expectedMid[0], anchoredFillet.at[1] - expectedMid[1], anchoredFillet.at[2] - expectedMid[2]) < 1e-3);
  assert.ok(anchoredFillet.dir[1] > 0.5 && anchoredFillet.dir[2] < -0.5, 'bisector must point outward along (+Y, -Z) for back bottom edge');

  const anchoredChamfer = resolveSelectedEdgeAnchorFrame(
    {
      cmd: { id: 'chamfer' },
      ctx: { selection: { ...emptySelection(), edges: [{ body: 0, edge: backEdgeIdx }] } },
      values: { distance: 2 },
    },
    boxBodies,
    { at: [0, -20, -20], dir: [0, -1, 0] },
  );
  assert.ok(Math.hypot(anchoredChamfer.at[0] - expectedMid[0], anchoredChamfer.at[1] - expectedMid[1], anchoredChamfer.at[2] - expectedMid[2]) < 1e-3);

  // Draft pull direction arrow flips immediately when pull toggles +Z <-> -Z, +X <-> -X, +Y <-> -Y
  const posZ = resolveDraftPullArrowSpec({ pull: 'z' });
  const negZ = resolveDraftPullArrowSpec({ pull: '-z' });
  assert.deepEqual(posZ.direction, [0, 0, 1]);
  assert.equal(posZ.label, '+Z');
  assert.deepEqual(negZ.direction, [0, 0, -1]);
  assert.equal(negZ.label, '-Z');
  assert.deepEqual(resolveDraftPullArrowSpec({ pull: '-x' }), { direction: [-1, 0, 0], label: '-X' });
  assert.deepEqual(resolveDraftPullArrowSpec({ pull: 'y' }), { direction: [0, 1, 0], label: '+Y' });

  // Stale edge selection is auto-cleared when a face-requiring command (Draft/Shell) arms 'face' pick filter
  assert.equal(
    shouldClearIncompatibleSelectionForPrereq({ faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] }, 'face'),
    true,
  );
  assert.equal(
    shouldClearIncompatibleSelectionForPrereq({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }, 'edge'),
    true,
  );
  assert.equal(
    shouldClearIncompatibleSelectionForPrereq({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }, 'face'),
    false,
  );

  // Verify smartDirectSpecs suppresses itself when notice?.inputPick is active (no Smart Edge Fillet hijack)
  const ctrlSrc = readSessionControllerSource();
  assert.ok(ctrlSrc.includes('|| Boolean(notice?.inputPick)'), 'smartDirectSpecs must suppress when notice.inputPick is active');

  // Verify HUD EN/KO i18n keys for End radius (0: same) and Radius controls
  const enHud = JSON.parse(fs.readFileSync(path.join(SRC_ROOT, 'i18n/locales/en/hud.json'), 'utf8')) as Record<string, string>;
  const koHud = JSON.parse(fs.readFileSync(path.join(SRC_ROOT, 'i18n/locales/ko/hud.json'), 'utf8')) as Record<string, string>;
  assert.equal(enHud['hud.field.endRadiusZeroSame'], 'End radius (0: same)');
  assert.equal(koHud['hud.field.endRadiusZeroSame'], '끝 반지름 (0: 동일)');
  assert.equal(enHud['hud.field.radiusControls'], 'Radius controls');
  assert.equal(koHud['hud.field.radiusControls'], '반지름 제어');
  assert.deepEqual(Object.keys(enHud).sort(), Object.keys(koHud).sort());
});

test('QA Wave 5A (#1358): Offset Face fallback arrow, Pattern count 3D handle, Auto-Dim active scale toast & 46px ribbon split parity', () => {
  const boxBodies = makeBoxBody([0, 0], [60, 40], 20);

  // 1. Offset Face fallback arrow stays anchored on selected face when panel opens
  const offsetSpec = resolveOffsetFaceHandleSpec(
    { cmd: { id: 'offset-face' }, ctx: { selection: { ...emptySelection(), faces: [{ body: 0, face: 0 }] } }, values: { d: 0 } },
    boxBodies,
  );
  assert.ok(offsetSpec, 'offset-face must resolve fallback normal arrow on selected face');
  assert.equal(offsetSpec.key, 'd');
  assert.equal(
    resolveOffsetFaceHandleSpec(
      { cmd: { id: 'offset-face' }, ctx: { selection: { ...emptySelection(), faces: [{ body: 0, face: 0 }] } }, values: { offsetMode: 'to-plane' } },
      boxBodies,
    ),
    null,
    'to-plane offsetMode suppresses scalar distance arrow',
  );

  // 2. Linear & Circular Pattern 3D count handles
  const linCount = resolvePatternCountHandleSpec(
    { cmd: { id: 'linear-pattern' }, ctx: { selection: { ...emptySelection(), bodies: [0] } }, values: { axis: 'x', step: 25, count: 4 } },
    boxBodies,
  );
  assert.ok(linCount && linCount.key === 'count' && linCount.step === 1 && linCount.min === 2);
  const circCount = resolvePatternCountHandleSpec(
    { cmd: { id: 'circular-pattern' }, ctx: { selection: { ...emptySelection(), bodies: [0] } }, values: { axis: 'z', count: 6 } },
    boxBodies,
  );
  assert.ok(circCount && circCount.key === 'count' && circCount.step === 1);

  // 3. Auto-Dimension completion toast uses actual applied scale (1:5, not stale 1:20) and localizes KO/EN
  const koToast = formatAutoDimensionToast({
    locale: 'ko',
    placedCount: 29,
    sheet: 'A4',
    scale: 0.2,
    overall: 3,
    levels: 17,
    holePositions: 6,
    callouts: 3,
    keptCount: 0,
    issuesLeft: 0,
    detail: '',
  });
  assert.ok(koToast.title.includes('A4 1:5'), `expected applied 1:5 scale in KO toast, got: ${koToast.title}`);
  assert.ok(!koToast.title.includes('1:20'), 'must not report stale 1:20 scale');
  assert.ok(koToast.title.includes('치수 29개'), `expected Korean placed count, got: ${koToast.title}`);
  assert.ok(koToast.hint.includes('전체 3') && koToast.hint.includes('구멍 위치 6'), `expected Korean breakdown, got: ${koToast.hint}`);

  const enToast = formatAutoDimensionToast({
    locale: 'en',
    placedCount: 29,
    sheet: 'A4',
    scale: 0.2,
    overall: 3,
    levels: 17,
    holePositions: 6,
    callouts: 3,
    keptCount: 2,
    issuesLeft: 1,
    detail: '',
  });
  assert.ok(enToast.title.includes('A4 1:5'));
  assert.ok(enToast.hint.includes('2 of yours kept') && enToast.hint.includes('1 issues left'));

  // 4. Ribbon split tile inner button & caret match standalone 46px height
  const hudCss = fs.readFileSync(path.join(SRC_ROOT, 'ui/viewport-hud-layout.css'), 'utf8');
  assert.match(
    hudCss,
    /\.ribbon-split-group\.ribbon-split-tile > \.tool\.ribbon-tile[\s\S]{0,160}height:\s*46px;/,
    'split tile inner button must match standalone 46px ribbon tile height',
  );
});

test('QA Wave 19A (#1494, #1495): Sweep Twist/Scale & Curve Pattern timeline re-edit 3D gizmos and badge', () => {
  const boxBodies = makeBoxBody([0, 0], [20, 20], 33.8);

  // 1. #1494: sweep-curve timeline re-edit mounts both sweepTwist ring and sweepScale handle
  let sweepDoc = emptyDoc();
  sweepDoc = withNode(sweepDoc, { kind: 'sketch', profile: 'rectangle', min: [-4, -4], max: [4, 4] });
  sweepDoc = withNode(sweepDoc, {
    kind: 'sweep-curve',
    sketch: 0,
    mode: 'exact',
    path: {
      degree: 3,
      knots: [0, 0, 0, 0, 1, 1, 1, 1],
      controlPoints: [[0, 0, 0], [0.02, 0.02, 11.27], [-0.02, 0.02, 22.53], [0, 0, 33.8]],
      weights: [1, 1, 1, 1],
    },
    sectionLaw: { twist: 180, scale: 0.5 },
  });
  const sweepNode = sweepDoc.nodes[1]!;
  const nodeSpecs = resolveSweepCurveGizmoSpecsFromNode(sweepNode, boxBodies, { sweepTwist: 180, sweepScale: 0.5 });
  assert.ok(nodeSpecs, 'sweep-curve timeline node must resolve twist ring and scale handle');
  assert.equal(nodeSpecs.twistRing.value, 180);
  assert.equal(nodeSpecs.scaleHandle.key, 'sweepScale');
  assert.ok(Math.abs(nodeSpecs.twistRing.origin[2] - 33.8) < 1e-6);

  const patches: Record<string, unknown>[] = [];
  const sweepGizmo = buildHistoryEditTransformGizmo({
    targetNode: sweepNode,
    editBody: boxBodies[0]!,
    idleDefaults: { sweepTwist: 180, sweepScale: 0.5 },
    dragFrom: { current: null },
    startHistoryEdit: p => patches.push(p),
    doc: sweepDoc,
    bodies: boxBodies,
    locale: 'ko',
  });
  assert.ok(sweepGizmo?.turnRings?.some(r => r.id === 'sweep-twist'), 'sweep-curve re-edit must mount sweep-twist 3D ring');

  const wrappedSweepCmd = withSweepCurveEditHandles(
    {
      id: 'edit',
      label: 'Edit Sweep',
      icon: 'cad-sweep',
      group: 'modify',
      available: () => ({ ok: true }),
      fields: () => [],
      build: c => c.doc,
      handles: () => [],
    },
    1,
    sweepDoc,
  );
  const sweepHandles = wrappedSweepCmd?.handles?.({ doc: sweepDoc, bodies: boxBodies, selection: emptySelection() } as never, { sweepTwist: 180, sweepScale: 0.5 }) ?? [];
  assert.ok(sweepHandles.some(h => h.key === 'sweepScale'), 'sweep-curve re-edit must mount sweepScale 3D handle');

  // 2. #1495: curve-body-pattern timeline re-edit restores guide curve badge + offset arrow handles without values.guide
  let patDoc = emptyDoc();
  patDoc = withNode(patDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[0, 0], [40, 0], [40, 27.8]] });
  patDoc = withNode(patDoc, {
    kind: 'curve-body-pattern',
    parent: { node: 0, side: 'solid' },
    path: { sketch: 0 },
    spacingMode: 'count',
    count: 5,
    startOffset: 13.05,
    endOffset: 0,
    alignTangent: true,
  } as never);
  const patNode = patDoc.nodes[1]!;
  const guideSpec = resolveCurvePatternGuideSpec(patDoc, boxBodies, { spacingMode: 'count', count: 5, startOffset: 13.05 }, patNode);
  assert.ok(guideSpec, 'curve-body-pattern timeline re-edit must resolve guide curve from node.path');
  assert.equal(guideSpec.count, 5);
  assert.ok(Math.abs(guideSpec.totalLengthMm - 67.8) < 0.2);

  const patGizmo = buildHistoryEditTransformGizmo({
    targetNode: patNode,
    editBody: boxBodies[0]!,
    idleDefaults: { spacingMode: 'count', count: 5, startOffset: 13.05 },
    dragFrom: { current: null },
    startHistoryEdit: () => {},
    doc: patDoc,
    bodies: boxBodies,
    locale: 'ko',
  });
  assert.ok(patGizmo?.curvePatternGuide, 'curve-body-pattern re-edit must mount curvePatternGuide badge');
  assert.equal(patGizmo.curvePatternGuide.count, 5);

  const wrappedPatCmd = withCurveBodyPatternEditHandles(
    {
      id: 'edit',
      label: 'Edit Curve Pattern',
      icon: 'cad-pattern-curve',
      group: 'modify',
      available: () => ({ ok: true }),
      fields: () => [],
      build: c => c.doc,
      handles: () => [],
    },
    1,
    patDoc,
  );
  const patHandles = wrappedPatCmd.handles?.({ doc: patDoc, bodies: boxBodies, selection: emptySelection() } as never, { spacingMode: 'count', count: 5, startOffset: 13.05 }) ?? [];
  assert.deepEqual(patHandles.map(h => h.key), ['count', 'startOffset']);
});

test('#1498 variable fillet timeline re-edit restores both Start (r) and End (r1) drag handles & smooth loft preview stays enabled', () => {
  const radii = [
    { at: [0, 0, 20] as const, radius: 1.5 },
    { at: [60, 0, 20] as const, radius: 6, atEnd: true },
  ];
  const primaryStart = { at: [0, 0, 20] as Vec3, dir: [0, -1, 1] as Vec3 };
  const endSpec = resolveHistoryFilletEndRadiusHandleSpec(radii, primaryStart);
  assert.ok(endSpec, 'expected second radius handle (r1) on variable fillet timeline re-edit');
  assert.equal(endSpec.key, 'r1');
  assert.deepEqual(endSpec.at, [60, 0, 20]);
  assert.ok(endSpec.min === 0.1);

  // If primary handle happened to be anchored at the End vertex, r1 must anchor at Start vertex
  const primaryEnd = { at: [60, 0, 20] as Vec3, dir: [0, -1, 1] as Vec3 };
  const startSpec = resolveHistoryFilletEndRadiusHandleSpec(radii, primaryEnd);
  assert.ok(startSpec);
  assert.deepEqual(startSpec.at, [0, 0, 20]);

  // Verify Viewport renderer smoothFor renders loftDetail during live preview (ghost bodies)
  const viewportSrc = fs.readFileSync(path.join(SRC_ROOT, 'viewport/view/useViewportRenderer.ts'), 'utf8');
  assert.ok(
    viewportSrc.includes('if (body.mesh.loftDetail && !p.render && !p.sketch && !p.clip) return body.mesh.loftDetail;'),
    'Viewport syncDisplayedBodies smoothFor must keep smooth loftDetail active during live preview',
  );
});

test('#1509: timeline re-edit restores 3D gizmos for 2D Linear Pattern, Circular Pattern (with pivot), and Loft Surface', () => {
  // 1. Circular pattern re-edit preserves pivot [50, 0, 0] and mounts 3D arc ring gizmo
  let circDoc = emptyDoc();
  circDoc = withNode(circDoc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 3 });
  circDoc = withNode(circDoc, { kind: 'extrude', sketch: 0, height: 10 });
  circDoc = withNode(circDoc, {
    kind: 'circular-pattern',
    parent: { node: 1, side: 'solid' },
    axis: 'z',
    pivot: [50, 0, 0],
    angle: 60,
    span: 180,
    count: 4,
  });
  const circBodies = evalBodies(circDoc);
  const circEdit = createPatternHistoryEditCommand(2, circDoc);
  assert.ok(circEdit, 'circular-pattern history edit command must exist');
  assert.equal(circEdit.icon, 'cad-pattern-circular');
  const circDefaults = circEdit.defaults?.({ doc: circDoc, bodies: circBodies, selection: emptySelection() }) ?? {};
  assert.equal(circDefaults.pivotX, 50);
  assert.equal(circDefaults.pivotY, 0);
  const circRing = resolveCircularPatternRingSpec(
    { cmd: circEdit, ctx: { doc: circDoc, selection: emptySelection() }, values: circDefaults },
    circBodies,
  );
  assert.ok(circRing, '#1509: circular-pattern timeline re-edit must mount 3D rotational arc gizmo');
  assert.equal(circRing.origin[0], 50);
  assert.equal(circRing.value, 180);
  assert.equal(circRing.count, 4);

  const circIdleGizmo = buildHistoryEditTransformGizmo({
    targetNode: circDoc.nodes[2]!,
    editBody: circBodies[0]!,
    idleDefaults: circDefaults,
    dragFrom: { current: null },
    startHistoryEdit: () => {},
    doc: circDoc,
    bodies: circBodies,
    locale: 'ko',
  });
  assert.ok(circIdleGizmo?.patternGuide && circIdleGizmo.turnRings?.length === 1, '#1509: idle circular-pattern history edit must mount patternGuide + turnRing');

  // 2. 2D Linear pattern timeline re-edit mounts Direction 1 & Direction 2 handles + linearPatternGuide
  let linDoc = emptyDoc();
  linDoc = withNode(linDoc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 3 });
  linDoc = withNode(linDoc, { kind: 'extrude', sketch: 0, height: 10 });
  linDoc = withNode(linDoc, { kind: 'linear-pattern', parent: { node: 1, side: 'solid' }, axis: 'x', spacing: 14, count: 3 });
  linDoc = withNode(linDoc, { kind: 'linear-pattern', parent: { node: 2, side: 'solid' }, axis: 'y', spacing: 14, count: 2 });
  const linBodies = evalBodies(linDoc);
  const linEdit = createPatternHistoryEditCommand(3, linDoc);
  assert.ok(linEdit && linEdit.icon === 'cad-pattern-linear');
  const linDefaults = linEdit.defaults?.({ doc: linDoc, bodies: linBodies, selection: emptySelection() }) ?? {};
  const linHandles = linEdit.handles?.({ doc: linDoc, bodies: linBodies, selection: emptySelection() }, linDefaults) ?? [];
  assert.deepEqual(linHandles.map(h => h.key), ['spacing', 'spacing2'], '#1509: 2D linear pattern re-edit must expose Direction 1 & Direction 2 3D arrow handles');
  const linIdleGizmo = buildHistoryEditTransformGizmo({
    targetNode: linDoc.nodes[3]!,
    editBody: linBodies[0]!,
    idleDefaults: linDefaults,
    dragFrom: { current: null },
    startHistoryEdit: () => {},
    doc: linDoc,
    bodies: linBodies,
    locale: 'ko',
  });
  assert.ok(linIdleGizmo?.linearPatternGuide?.dir2, '#1509: 2D linear pattern re-edit must mount 2-direction linearPatternGuide');

  // 3. Loft Surface timeline re-edit mounts start/end tangent orange 3D arrow gizmos (`1 ×`)
  let loftDoc = emptyDoc();
  loftDoc = withNode(loftDoc, { kind: 'sketch', profile: 'polygon', points: [[0, 0], [20, 0], [20, 20], [0, 20]] });
  loftDoc = withNode(loftDoc, { kind: 'sketch', profile: 'polygon', points: [[2, 2], [18, 2], [18, 18], [2, 18]], plane: { origin: [0, 0, 25], normal: [0, 0, 1], xAxis: [1, 0, 0] } });
  loftDoc = withNode(loftDoc, { kind: 'surface-loft', version: 1, sections: [0, 1] });
  const loftBodies = evalBodies(loftDoc);

  const loftIdleCmd = resolveIdleEditCommand({
    active: null,
    sketch: null,
    rendering: false,
    drawing: false,
    measure: null,
    assemblyDraft: null,
    instanceCount: 0,
    selection: emptySelection(),
    editNode: 2,
    bodies: loftBodies,
    evaluated: loftDoc,
    doc: loftDoc,
    marker: null,
  });
  assert.ok(loftIdleCmd, '#1509: resolveIdleEditCommand must mount surface-loft edit command when editNode targets surface-loft');
  const loftHandles = loftIdleCmd.handles?.({ doc: loftDoc, bodies: loftBodies, selection: emptySelection() }, loftIdleCmd.defaults?.({ doc: loftDoc, bodies: loftBodies, selection: emptySelection() }) ?? {}) ?? [];
  assert.deepEqual(loftHandles.map(h => h.key), ['startMagnitude', 'endMagnitude'], '#1509: surface-loft re-edit must mount startMagnitude & endMagnitude 3D arrow handles');
  assert.equal(loftHandles[0]?.unit, '×');
  assert.equal(loftHandles[1]?.unit, '×');
  assert.ok(withSurfaceLoftEditHandles(null, 2, loftDoc), 'withSurfaceLoftEditHandles helper must work standalone');
});
