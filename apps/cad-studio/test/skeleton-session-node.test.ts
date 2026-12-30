import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { skeletonSessionNode } from '../src/skeleton/useSkeletonEditor';

test('3D sketch Apply preserves the existing feature identity and metadata while replacing geometry', () => {
  const previous = { kind: 'skeleton' as const, id: 'n7', name: 'datum', suppressed: true as const, bought: false, points: [[0, 0, 0]] as [number, number, number][], segments: [] as [number, number][], constraints: [{ kind: 'fixed' as const, point: 0 }] };
  const session = { node: 2, name: 'datum', draft: { points: [[1, 2, 3]] as [number, number, number][], segments: [] as [number, number][], constraints: [] } };
  const before = structuredClone(previous), draft = structuredClone(session);
  const next = skeletonSessionNode(session, previous);
  assert.equal(next.id, 'n7'); assert.equal(next.name, 'datum'); assert.equal(next.suppressed, true); assert.equal(next.bought, false);
  assert.deepEqual(next.points, [[1, 2, 3]]); assert.deepEqual(next.segments, []);
  assert.equal(Object.hasOwn(next, 'constraints'), false, 'removing all constraints does not keep the old list');
  assert.notEqual(next.points, session.draft.points); assert.notEqual(next.points[0], session.draft.points[0]);
  assert.deepEqual(previous, before); assert.deepEqual(session, draft);
});

test('#2007: 3D Sketch Pipe supports configurable hollow wall thickness & exact 3D circular-arc elbow bend radius, live-edit, and KO localization', async () => {
  const { emptyDoc, withNode } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { build3DSkeletonSweepDocument, rebuildSweepsFromSkeleton } = await import('../src/skeleton/skeletonCurveBridge');
  const { readOpenPathSweepMeta, round3DSkeletonCorners, updateOpenPathSweepSection } = await import('../src/sketch/openPathSweepBridge');
  const { OpenPathSweepCard } = await import('../src/ui/OpenPathSweepCard');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // 1. 5-point 3D path: X -> Y -> Z -> -X (exact #2007 repro)
  const skelDoc = withNode(emptyDoc(), {
    kind: 'skeleton',
    points: [[0, 0, 0], [30, 0, 0], [30, 30, 0], [30, 30, 30], [0, 30, 30]],
    segments: [[0, 1], [1, 2], [2, 3], [3, 4]],
  });

  // Verify non-destructive 3D corner rounding creates 3 exact tangent arcs
  const rounded = round3DSkeletonCorners(
    {
      points: [[0, 0, 0], [30, 0, 0], [30, 30, 0], [30, 30, 30], [0, 30, 30]],
      segments: [[0, 1], [1, 2], [2, 3], [3, 4]],
    },
    6,
  );
  const arcCount = (rounded.curves ?? []).filter(c => c?.kind === 'arc').length;
  assert.equal(arcCount, 3, 'All 3 degree-2 corners must be rounded with exact 3D circular arcs');

  // 2. Create hollow Ø8×1.5 mm 3D Pipe with R=6 mm elbows
  const createdHollow = build3DSkeletonSweepDocument(skelDoc, 0, {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 1.5,
    cornerRadiusMm: 6,
  });
  assert.equal(createdHollow.ok, true);
  const hollowMeta = readOpenPathSweepMeta(createdHollow.nextDoc.nodes[createdHollow.sweepNodeIndex]);
  assert.equal(hollowMeta?.diameterMm, 8);
  assert.equal(hollowMeta?.wallMm, 1.5);
  assert.equal(hollowMeta?.cornerRadiusMm, 6);

  const hollowEv = evaluateDoc(createdHollow.nextDoc, 0);
  assert.equal(hollowEv.ok, true);
  const hollowVol = hollowEv.bodies[0]!.volume!;
  // Exact Pappus-Guldinus length for 4x30mm legs with three 90° R=6mm circular arcs:
  // L = 120 - 6*6 + 3*(pi/2)*6 = 84 + 9*pi ≈ 112.27433 mm
  const expectedLen = 84 + 9 * Math.PI;
  const expectedHollowVol = Math.PI * (4 * 4 - 2.5 * 2.5) * expectedLen;
  assert.ok(
    Math.abs(hollowVol - expectedHollowVol) / expectedHollowVol < 1e-3,
    `Hollow elbow pipe volume ${hollowVol} must match exact analytic ${expectedHollowVol}`,
  );

  // 3. Live-edit to solid miter (wall=0, cornerRadius=0) increases volume and matches exact solid volume
  const updatedSolid = updateOpenPathSweepSection(createdHollow.nextDoc, createdHollow.sweepNodeIndex, {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
    cornerRadiusMm: 0,
  });
  assert.equal(updatedSolid.ok, true);
  assert.equal(updatedSolid.unchanged, undefined);
  const solidEv = evaluateDoc(updatedSolid.nextDoc, 0);
  assert.equal(solidEv.ok, true);
  assert.ok(solidEv.bodies[0]!.volume! > hollowVol * 1.4, 'Solid pipe must have significantly larger volume than hollow pipe');

  // No-op repeat update skips duplicate Undo commit
  const noop = updateOpenPathSweepSection(updatedSolid.nextDoc, createdHollow.sweepNodeIndex, {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
    cornerRadiusMm: 0,
  });
  assert.equal(noop.ok, true);
  assert.equal(noop.unchanged, true);

  // 4. Parametric 3D Sketch rebuild preserves hollow wall thickness & elbow bend radius
  const rebuilt = rebuildSweepsFromSkeleton(createdHollow.nextDoc, 0);
  assert.equal(rebuilt.updatedCount, 1);
  assert.equal(readOpenPathSweepMeta(rebuilt.doc.nodes[createdHollow.sweepNodeIndex])?.cornerRadiusMm, 6);

  // 5. OpenPathSweepCard exposes Solid/Hollow toggle, Wall input, and Elbow R input in KO
  const cardHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(OpenPathSweepCard, { mode: 'live-edit', initialMeta: hollowMeta }),
    ),
  );
  assert.match(cardHtml, /data-open-path-sweep-hollow-toggle="solid"/);
  assert.match(cardHtml, /data-open-path-sweep-hollow-toggle="hollow"/);
  assert.match(cardHtml, /data-open-path-sweep-corner-radius="true"/);
  assert.match(cardHtml, /엘보 R/);

  // 6. KO i18n parity for Pipe Ø8, Degree 3 NURBS, Hide its features, Show body
  assert.equal(formatTreeFeatureLabel('Pipe Ø8', 'ko'), '파이프 Ø8');
  assert.equal(formatTreeFeatureLabel('Pipe Ø8×1.5', 'ko'), '파이프 Ø8×1.5');
  assert.equal(studioT('ko', 'sweepInputs.degreeNurbs', { degree: '3' }), '3차 NURBS');
  assert.equal(studioT('ko', 'tree.hideFeatures'), '하위 피처 접기');
  assert.equal(studioT('ko', 'tree.showBody'), '바디 표시');
});
