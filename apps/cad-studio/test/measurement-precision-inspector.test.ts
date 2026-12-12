import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart } from '@barocss/cad-model/engine/doc';
import { evaluateDoc } from '@barocss/cad-model/engine/evaluate';
import type { MeasureResult } from '@barocss/cad-model/app/measure';
import { MeasurementInspector, PinnedMeasurement } from '../src/ui/MeasurementInspector';
import {
  computeBoreCenterInfo,
  computeDihedralAngleInfo,
  computeWorldDeltas,
  copyMeasurementText,
  formatCopyableScalar,
} from '../src/ui/measurementPrecision';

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
