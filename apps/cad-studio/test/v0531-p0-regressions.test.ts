import assert from 'node:assert/strict';
import test from 'node:test';
import { starterDoc, withNode } from '@barocss/cad-model/engine/doc';
import { evaluateDoc } from '@barocss/cad-model/engine/evaluate';
import { detectSketchRegions, solveShape, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import { isStaleChunkError } from '../src/StudioErrorBoundary.tsx';
import { applyPolygonAllCornerRadius, applyRectCornerRadius, readShapeCornerRadius } from '../src/sketch/sketchUxV2.ts';
import { applyVertexCornerRadius } from '../src/sketch/vectorNetworkSketch.ts';
import { resolveSelectedFeatureHero } from '../src/ui/featureHeroModel.ts';
import { extractModelSketchDimensions } from '../src/viewport/modelSketchDimensions.ts';

test('#715 Solid-to-Mesh via withNode populates outputs & ref cleanly; out-of-bounds body selection never throws reading ref', () => {
  const doc = starterDoc();
  const ev1 = evaluateDoc(doc, 0);
  assert.equal(ev1.ok, true);
  assert.ok(ev1.bodies.length >= 1);
  const target = ev1.bodies[0]!;

  const nextDoc = withNode(doc, {
    kind: 'mesh',
    name: 'Bracket-01 Mesh',
    unit: 'mm',
    positions: Array.from(target.mesh.positions),
    indices: Array.from(target.mesh.indices),
    representation: 'facets',
  });
  assert.ok(Object.keys(nextDoc.outputs).length >= 2, 'withNode must register mesh output key');

  const ev2 = evaluateDoc(nextDoc, 1);
  assert.equal(ev2.ok, true);
  assert.equal(ev2.bodies.length, 2);
  assert.equal(ev2.bodies[1]?.family, 'faceted');
  assert.ok(ev2.bodies[1]?.ref, 'Mesh body must carry a valid BodyRef');

  // Out-of-bounds selection indices during async worker transition must not throw TypeError(reading ref)
  assert.doesNotThrow(() =>
    resolveSelectedFeatureHero({
      doc: nextDoc,
      bodies: ev1.bodies,
      selection: { faces: [{ body: 99, face: 0 }], edges: [], bodies: [] },
      editNode: null,
    }),
  );
  assert.doesNotThrow(() =>
    extractModelSketchDimensions(nextDoc, ev1.bodies, { faces: [], edges: [], bodies: [99] }, null),
  );
  assert.doesNotThrow(() =>
    extractModelSketchDimensions(nextDoc, ev1.bodies, { faces: [{ body: 99, face: 0 }], edges: [], bodies: [] }, null),
  );
});

test('#715 StudioErrorBoundary does not misclassify lowercase runtime TypeError(reading ref) as stale chunk deploy', () => {
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'ref')")), false);
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'length')")), false);
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'default')")), true);
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'HistoryFeatureEditor')")), true);
});

test('#731 Corner R refuses degenerate 0x0 rectangle and zero-length polygon edges without NaN corruption', () => {
  const zeroRect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [10, 10], b: [10, 10] };
  const rectRes = applyRectCornerRadius(zeroRect, 2);
  assert.equal(rectRes.ok, false, '0x0 rectangle must refuse corner rounding cleanly instead of emitting NaN');

  const zeroPoly: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [10, 10],
      [10, 10],
      [10, 10],
      [10, 10],
    ],
  };
  const vertexRes = applyVertexCornerRadius(zeroPoly, [0, 1, 2, 3], 2);
  assert.equal(vertexRes.ok, false, 'Zero-length edges must refuse vertex rounding cleanly instead of emitting NaN');
});

test('#731 & #697 Corner R cleanly re-edits existing R4 fillets to R2 and unrounds back to R0 without NaN', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = { kind: 'rectangle', a: [0, 0], b: [40, 30] };

  // 1-corner fillet R4 -> re-edit Corner R to 2
  const singleR4 = applyRectCornerRadius(rect, 4, 1);
  assert.equal(singleR4.ok, true);
  if (!singleR4.ok || singleR4.shape.kind !== 'polygon') return;
  assert.equal(readShapeCornerRadius(singleR4.shape), 4);

  const reEditedToR2 = applyPolygonAllCornerRadius(singleR4.shape, 2);
  assert.equal(reEditedToR2.ok, true);
  if (!reEditedToR2.ok) return;
  for (const pt of reEditedToR2.shape.points) {
    assert.ok(Number.isFinite(pt[0]) && Number.isFinite(pt[1]), 'All points must be finite');
  }
  for (const b of reEditedToR2.shape.bulges ?? []) {
    assert.ok(Number.isFinite(b), 'All bulges must be finite');
  }
  const rAfter = readShapeCornerRadius(reEditedToR2.shape);
  assert.ok(rAfter !== null && Math.abs(rAfter - 2) < 0.05, `Expected R ~2 mm, got ${rAfter}`);

  const solved = solveShape(reEditedToR2.shape);
  assert.equal(solved?.ok, true, 'Re-edited R2 polygon must solve cleanly');
  const regions = detectSketchRegions([reEditedToR2.shape]);
  assert.ok(regions.length === 1 && Number.isFinite(regions[0]!.area) && regions[0]!.area > 1100);

  // 4-corner R2 -> re-edit to R5 -> unround to R0
  const reEditedToR5 = applyPolygonAllCornerRadius(reEditedToR2.shape, 5);
  assert.equal(reEditedToR5.ok, true);
  if (!reEditedToR5.ok) return;
  assert.ok(Math.abs((readShapeCornerRadius(reEditedToR5.shape) ?? 0) - 5) < 0.05);

  const unrounded = applyPolygonAllCornerRadius(reEditedToR5.shape, 0);
  assert.equal(unrounded.ok, true);
  if (!unrounded.ok) return;
  assert.equal(unrounded.shape.points.length, 4, 'Unrounding to R0 must restore exact 4 sharp corners');
  assert.equal(readShapeCornerRadius(unrounded.shape), 0);
});
