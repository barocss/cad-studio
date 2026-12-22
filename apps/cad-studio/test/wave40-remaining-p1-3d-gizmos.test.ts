import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { Selection } from '@barocss/cad-model/app';
import {
  resolveCircularPatternRingSpec,
  resolveFilletEndRadiusHandleSpec,
  resolveMirrorOffsetHandleSpec,
  resolveRibWidthHandleSpec,
  resolveShellThicknessHandleSpec,
  resolveThinExtrudeThicknessHandleSpec,
} from '../src/viewport/useCommandGizmos';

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

  // Verify Viewport.tsx renders on-gizmo data-mirror-plane-bar with yz/xz/xy buttons
  const viewportSrc = fs.readFileSync(path.join(SRC_ROOT, 'viewport/Viewport.tsx'), 'utf8');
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
  for (const key of ['viewport.gizmo.circularSpan', 'viewport.mirrorGizmo.planeGroup']) {
    assert.ok(en[key] && en[key].trim().length > 0, `EN missing ${key}`);
    assert.ok(ko[key] && ko[key].trim().length > 0, `KO missing ${key}`);
  }
});
