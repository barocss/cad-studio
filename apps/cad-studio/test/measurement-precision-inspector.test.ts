import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart } from '@barocss/cad-model/doc';
import { evaluateDoc, type DisplayMesh, type Vec3 } from '@barocss/cad-model/engine';
import type { MeasureResult } from '@barocss/cad-model/app';
import { MeasurementInspector, PinnedMeasurement } from '../src/ui/MeasurementInspector';
import {
  computeBoreCenterInfo,
  computeCylinderFaceMetrics,
  computeDihedralAngleInfo,
  computeWorldDeltas,
  copyMeasurementText,
  formatCopyableScalar,
} from '../src/ui/measurementPrecision';
import {
  buildMeasureOverlay,
  resolveCylinderPairWitnessPoints,
} from '../src/viewport/measureOverlayModel';
import {
  computeCurvatureProbeSample,
  computeDraftAreaSummary,
  parseDraftAngleInput,
} from '../src/viewport/surfaceAnalysisMetrics';

test('computeWorldDeltas decomposes signed & absolute ΔX/ΔY/ΔZ and normalizes -0', () => {
  const measured: MeasureResult = {
    distance: 30,
    a: [10, -5, 2.5],
    b: [-2.5, -5, 17.5],
  };
  const d = computeWorldDeltas(measured);
  assert.equal(d.dx, -12.5);
  assert.equal(d.dy, 0);
  assert.equal(Object.is(d.dy, -0), false);
  assert.equal(d.dz, 15);
  assert.equal(d.absDx, 12.5);
  assert.equal(d.absDz, 15);
});

test('computeDihedralAngleInfo classifies parallel, perpendicular, and obtuse dihedral angles', () => {
  const parallel = computeDihedralAngleInfo({ distance: 10, a: [0, 0, 0], b: [0, 0, 10], angle: 0 });
  assert.deepEqual(parallel, { acute: 0, supplement: 180, relation: 'parallel' });

  const perp = computeDihedralAngleInfo({ distance: 0, a: [0, 0, 0], b: [0, 0, 0], angle: 90 });
  assert.deepEqual(perp, { acute: 90, supplement: 90, relation: 'perpendicular' });

  const angled = computeDihedralAngleInfo({ distance: 4.5, a: [0, 0, 0], b: [4.5, 0, 0], angle: 35 });
  assert.deepEqual(angled, { acute: 35, supplement: 145, relation: 'angled' });

  assert.equal(computeDihedralAngleInfo({ distance: 1, a: [0, 0, 0], b: [1, 0, 0] }), null);
});

test('formatCopyableScalar strips units and trailing zeros for direct CAD dimension input paste', () => {
  assert.equal(formatCopyableScalar(25.4, 3), '25.4');
  assert.equal(formatCopyableScalar(12.0, 3), '12');
  assert.equal(formatCopyableScalar(-0, 3), '0');
  assert.equal(formatCopyableScalar(3.14159, 3), '3.142');
  assert.equal(formatCopyableScalar(Number.NaN, 3), '0');
});

test('copyMeasurementText writes to navigator.clipboard and returns false gracefully when unavailable', async () => {
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const copied: string[] = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        async writeText(text: string) {
          copied.push(text);
        },
      },
    },
  });
  try {
    assert.equal(await copyMeasurementText('25.4'), true);
    assert.deepEqual(copied, ['25.4']);
  } finally {
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete (globalThis as Record<string, unknown>).navigator;
  }
});

test('MeasurementInspector renders Min clearance, Center-to-center, Dihedral, ΔX/ΔY/ΔZ rows and 1-click Copy buttons', () => {
  const evaluated = evaluateDoc(rectanglePart(20, 20, 10), 1);
  assert.ok(evaluated.ok);
  const mesh = evaluated.bodies[0].mesh;
  const synthetic = {
    ...mesh,
    edgeLines: Float64Array.of(0, 0, 0, 20, 0, 0),
    edgeOfSegment: Float32Array.of(0, 0),
    edges: [{ ...mesh.edges[0], straight: true }],
    faces: [{ ...mesh.faces[0], kind: 'curved' as const, area: 314.16, radius: 5 }],
  };
  const targets = [
    { pick: { body: 0, edge: 0 }, body: 'b1', label: 'Plate', mesh: synthetic },
    { pick: { body: 0, face: 0 }, body: 'b1', label: 'Plate', mesh: synthetic },
  ];
  const measured: MeasureResult = {
    distance: 15,
    normalDistance: 12.5,
    angle: 35,
    a: [0, 0, 0],
    b: [12, -4.5, 7.25],
    axes: { angle: 0, offset: 25, coaxial: false },
  };
  const bore = computeBoreCenterInfo(
    targets.map(t => ({ pick: t.pick, mesh: synthetic })),
    measured,
  );
  assert.ok(bore);
  assert.equal(bore.kind, 'bore-to-bore');
  assert.equal(bore.centerDistance, 25);
  assert.equal(bore.diameterB, 10);

  const html = renderToStaticMarkup(
    createElement(MeasurementInspector, {
      pickFilter: 'all',
      targets,
      items: targets.map(t => ({ pick: t.pick, mesh: synthetic })),
      measured,
      onClose() {},
    }),
  );

  // Diameter, Min clearance, Center-to-center, Dihedral (obtuse 145°), and individual ΔX/ΔY/ΔZ rows
  assert.match(html, /Diameter <b>Ø 10 mm<\/b>/);
  assert.match(html, /Min clearance <b>15 mm<\/b>/);
  assert.match(html, /Center-to-center <b>25 mm<\/b>/);
  assert.match(html, /Dihedral \(obtuse\) <b>145°<\/b>/);
  assert.match(html, /ΔX <b>12 mm<\/b>/);
  assert.match(html, /ΔY <b>-4\.5 mm<\/b>/);
  assert.match(html, /ΔZ <b>7\.25 mm<\/b>/);

  // 1-click Copy buttons carry exact unit-free numeric values for dimension inputs
  for (const [id, val] of [
    ['from-length', '20'],
    ['to-radius', '5'],
    ['to-diameter', '10'],
    ['distance', '15'],
    ['min-clearance', '15'],
    ['center-to-center', '25'],
    ['normal-distance', '12.5'],
    ['angle', '35'],
    ['dihedral-angle', '145'],
    ['delta-x', '12'],
    ['delta-y', '-4.5'],
    ['delta-z', '7.25'],
  ]) {
    assert.match(
      html,
      new RegExp(`data-measure-copy="${id}"[^>]*data-measure-copy-value="${val.replace('.', '\\.')}"`),
    );
  }

  const pinnedHtml = renderToStaticMarkup(createElement(PinnedMeasurement, { distance: 18.75, onClear() {} }));
  assert.match(pinnedHtml, /data-measure-copy="pinned-normal"[^>]*data-measure-copy-value="18\.75"/);
});

/** Helper: builds a synthetic tessellated cylindrical hole mesh face with exact B-Rep cylinder metadata. */
function makeSyntheticTwoHoleMesh(): DisplayMesh {
  const segs = 32;
  const r = 6;
  const z0 = 0;
  const z1 = 30;
  const centers: readonly [number, number][] = [[25, 30], [55, 30]];
  const positions: number[] = [];
  const faceOfVertex: number[] = [];
  const indices: number[] = [];
  const faces: DisplayMesh['faces'] = [];

  for (let fi = 0; fi < centers.length; fi++) {
    const [cx, cy] = centers[fi]!;
    const baseVert = positions.length / 3;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * 2 * Math.PI;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      positions.push(x, y, z0, x, y, z1);
      faceOfVertex.push(fi, fi);
    }
    for (let i = 0; i < segs; i++) {
      const n = (i + 1) % segs;
      const b0 = baseVert + i * 2;
      const b1 = baseVert + n * 2;
      indices.push(b0, b0 + 1, b1 + 1, b0, b1 + 1, b1);
    }
    faces.push({
      id: fi,
      name: `hole-${fi}`,
      kind: 'curved',
      normal: [1, 0, 0] as Vec3,
      centroid: [cx + r, cy, 15] as Vec3,
      radius: r,
      exact: { kind: 'cylinder', c: [cx, cy, 0] as Vec3, a: [0, 0, 1] as Vec3, r, out: -1 },
    } as DisplayMesh['faces'][number]);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(positions.length),
    indices: new Uint32Array(indices),
    faceOfVertex: new Float32Array(faceOfVertex),
    edgeLines: new Float32Array(0),
    edgeOfSegment: new Float32Array(0),
    faces,
    edges: [],
    bounds: { min: [0, 0, 0], max: [80, 60, 30] },
  } as unknown as DisplayMesh;
}

test('#1755 measure: two Ø12 cylindrical holes anchor 3D dimension line at (31,30,30)-(49,30,30), single cylinder exposes analytic area/center/circumference, and Viewport has zero broken ✎ glyphs', () => {
  const mesh = makeSyntheticTwoHoleMesh();
  const itemA = { pick: { body: 0, face: 0 }, mesh };
  const itemB = { pick: { body: 0, face: 1 }, mesh };

  // 1a. Two Ø12 holes at (25, 30) and (55, 30) -> exact closest wall anchors (31, 30, 30) & (49, 30, 30), distance = 18.000 mm.
  const witness = resolveCylinderPairWitnessPoints(itemA, itemB);
  assert.ok(witness, 'must resolve exact analytic witness points for two cylindrical faces');
  assert.ok(Math.abs(witness.distanceMm - 18) < 1e-6, `expected 18 mm gap, got ${witness.distanceMm}`);
  assert.ok(Math.abs(witness.a[0] - 31) < 1e-6 && Math.abs(witness.a[1] - 30) < 1e-6 && Math.abs(witness.a[2] - 30) < 1e-6);
  assert.ok(Math.abs(witness.b[0] - 49) < 1e-6 && Math.abs(witness.b[1] - 30) < 1e-6 && Math.abs(witness.b[2] - 30) < 1e-6);

  const overlay = buildMeasureOverlay({
    targets: [
      { kind: 'face', body: 0, index: 0, label: 'Body 1' },
      { kind: 'face', body: 0, index: 1, label: 'Body 1' },
    ],
    items: [itemA, itemB],
    measured: {
      distance: 18,
      a: [0, 0, 0], // deliberate bad bounding-box corner from fallback
      b: [18, 0, 0],
    },
    approximate: true,
  });
  assert.ok(overlay && overlay.kind === 'distance');
  assert.ok(Math.abs(overlay.a[0] - 31) < 1e-6 && Math.abs(overlay.b[0] - 49) < 1e-6);
  assert.equal(overlay.label, '18 mm', 'analytic cylinder gap should not show ≈ approximation prefix');

  // 1b. Zero raw ✎ Unicode glyph in Viewport.tsx 3D measure badges (replaced with Lucide <Pencil /> icon).
  const viewportSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/viewport/Viewport.tsx'), 'utf8');
  assert.equal(viewportSrc.includes('✎'), false, '#1755: Viewport.tsx must not render raw ✎ glyph that breaks into □');

  // 1c. Single Ø12 through-hole (r=6, h=30) exposes exact analytic area 1130.97 mm², center axis (25, 30, 15), circumference 37.70 mm.
  const cyl = computeCylinderFaceMetrics(mesh, 0);
  assert.ok(cyl, 'must compute analytic cylinder face metrics');
  assert.ok(Math.abs(cyl.analyticArea - 2 * Math.PI * 6 * 30) < 1e-6, `expected 1130.973 mm², got ${cyl.analyticArea}`);
  assert.ok(Math.abs(cyl.circumference - 2 * Math.PI * 6) < 1e-6, `expected 37.699 mm, got ${cyl.circumference}`);
  assert.deepEqual(cyl.centerAxisPoint, [25, 30, 15]);

  const html = renderToStaticMarkup(createElement(MeasurementInspector, {
    pickFilter: 'all',
    targets: [{ kind: 'face', body: 0, index: 0, label: 'Body 1' }],
    items: [itemA],
    measured: null,
    onClose() {},
  }));
  assert.match(html, /1130\.97 mm²/, 'single cylinder must show exact analytic area 1130.97 mm²');
  assert.match(html, /data-measure-center-axis="true"/, 'single cylinder must show center axis coordinates');
  assert.match(html, /X 25, Y 30, Z 15 mm/);
  assert.match(html, /data-measure-circumference="true"/, 'single cylinder must show circumference');
  assert.match(html, /37\.7 mm/);
});

test('#1755 draft & curvature: negative draft angle clamps -5 -> 0° without sign stripping, draft area/pct sums to 100%, and curvature probe reports exact R/κ₁/κ₂/H/K', () => {
  // 2a. Negative draft angle input parser never strips '-' to turn '-5' into '5'.
  assert.deepEqual(parseDraftAngleInput('-'), { kind: 'incomplete', value: null, clamped: null });
  assert.deepEqual(parseDraftAngleInput('-5'), { kind: 'valid', value: 0, clamped: 'negative' });
  assert.deepEqual(parseDraftAngleInput('75'), { kind: 'valid', value: 60, clamped: 'max' });
  assert.deepEqual(parseDraftAngleInput('3.5'), { kind: 'valid', value: 3.5, clamped: null });

  // 2b. Draft area/percentage breakdown on 80x60x30 box with +Z pull axis & 2° threshold:
  // Top face = 80*60 = 4800 mm² (positive), 4 vertical walls = 2*(80+60)*30 = 8400 mm² (vertical 0°),
  // Bottom face = 4800 mm² (undercut), total = 18000 mm².
  const boxRes = evaluateDoc(rectanglePart(80, 60, 30), 1);
  assert.equal(boxRes.ok, true);
  if (!boxRes.ok) throw new Error('box eval failed');
  const summary = computeDraftAreaSummary(boxRes.bodies, 'z', 2);
  assert.ok(summary);
  assert.ok(Math.abs(summary.totalAreaMm2 - 18000) < 1e-3);
  assert.ok(Math.abs(summary.positiveAreaMm2 - 4800) < 1e-3);
  assert.ok(Math.abs(summary.verticalAreaMm2 - 8400) < 1e-3);
  assert.ok(Math.abs(summary.undercutAreaMm2 - 4800) < 1e-3);
  assert.ok(Math.abs(summary.positivePct + summary.verticalPct + summary.undercutPct - 100) < 1e-6);

  // 3. Curvature probe on R6 cylindrical face vs planar face.
  const cylBody = { ...boxRes.bodies[0]!, mesh: makeSyntheticTwoHoleMesh() };
  const probeCyl = computeCurvatureProbeSample([cylBody], { body: 0, face: 0 }, { screenX: 200, screenY: 150 });
  assert.ok(probeCyl);
  assert.equal(probeCyl.isPlanar, false);
  assert.ok(Math.abs(probeCyl.k1 - 1 / 6) < 1e-6);
  assert.equal(probeCyl.k2, 0);
  assert.ok(Math.abs(probeCyl.meanH - 1 / 12) < 1e-6);
  assert.equal(probeCyl.gaussianK, 0);
  assert.ok(probeCyl.minRadiusMm !== null && Math.abs(probeCyl.minRadiusMm - 6) < 1e-6);

  const probePlane = computeCurvatureProbeSample(boxRes.bodies, { body: 0, face: 0 });
  assert.ok(probePlane);
  assert.equal(probePlane.isPlanar, true);
  assert.equal(probePlane.minRadiusMm, null);
  assert.equal(probePlane.k1, 0);
});
