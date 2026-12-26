import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { dot, evaluateDoc, len, sub, type Vec3 } from '@barocss/cad-model/engine';
import { measureBetween } from '@barocss/cad-model/app';
import { previewMatrix } from '@barocss/cad-model/assembly';
import { enMessages, koMessages } from '../src/i18n/locales/index.js';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { captureMeasureTarget, type MeasureTarget } from '../src/app/measureTargets';
import { buildMeasuredDistanceTranslateDoc } from '../src/app/applyMeasuredDrivingDistance';
import {
  addPinnedMeasureDimension,
  pinnedMeasurePairKey,
  refreshPinnedMeasureDimensions,
} from '../src/app/pinnedMeasureDimensions';
import {
  buildMeasureOverlay,
  buildSingleEntityMeasureOverlay,
  projectMeasureEdgeLengthGeometry,
} from '../src/viewport/measureOverlayModel';
import { MeasurementInspector } from '../src/ui/MeasurementInspector';

const SRC_ROOT = path.resolve(import.meta.dirname, '../src');

function evalBodies(doc: StudioDoc) {
  const res = evaluateDoc(doc, 1);
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error('evaluateDoc failed');
  return res.bodies;
}

function makeCylinderDoc(radius = 10, height = 20): StudioDoc {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height });
  return doc;
}

test('Wave 34 #1: Single cylindrical face & circular edge produce Ø diameter overlay, pin associatively, and track drag + translate lineage', () => {
  const doc = makeCylinderDoc(10, 20);
  const bodies = evalBodies(doc);
  const cylBody = bodies[0];

  const cylFaceIdx = cylBody.mesh.faces.findIndex(
    f => f.exact?.kind === 'cylinder' || (f.radius !== undefined && f.radius > 1e-6),
  );
  assert.ok(cylFaceIdx >= 0, 'expected cylindrical face on extruded circle');

  // 1a. Cylindrical face -> diameter overlay (`Ø 20 mm`), center on upper rim (z = 20)
  const facePick = { body: 0, face: cylFaceIdx };
  const faceTarget = captureMeasureTarget(facePick, doc, cylBody) as MeasureTarget;
  assert.ok(faceTarget);

  const faceOverlay = buildMeasureOverlay({
    targets: [faceTarget],
    items: [{ pick: facePick, mesh: cylBody.mesh }],
    measured: null,
    approximate: false,
  });
  assert.ok(faceOverlay && faceOverlay.kind === 'diameter');
  assert.equal(faceOverlay.label, 'Ø 20 mm');
  assert.ok(Math.abs(faceOverlay.diameterMm - 20) < 1e-3);
  assert.ok(Math.abs(faceOverlay.center[2] - 20) < 1e-3, `expected rim center z=20, got ${faceOverlay.center[2]}`);

  // 1b. Cylinder rim edge with `nativeCircle` stripped still resolves `Ø 20 mm` via adjacent cylindrical face
  const rimEdgeIdx = cylBody.mesh.edges.findIndex(
    e => !e.straight && e.faces.includes(cylFaceIdx),
  );
  assert.ok(rimEdgeIdx >= 0, 'expected curved rim edge on cylinder');
  const meshWithoutNativeCircle = {
    ...cylBody.mesh,
    edges: cylBody.mesh.edges.map((e, i) => (i === rimEdgeIdx ? { ...e, nativeCircle: undefined } : e)),
  };
  const edgeOverlay = buildSingleEntityMeasureOverlay({
    pick: { body: 0, edge: rimEdgeIdx },
    mesh: meshWithoutNativeCircle,
  });
  assert.ok(edgeOverlay && edgeOverlay.kind === 'diameter', 'rim edge without nativeCircle should fall back to adjacent cylindrical face');
  assert.equal(edgeOverlay.label, 'Ø 20 mm');

  // 1c. Pin single-target diameter & verify live dragTransforms + committed translate lineage
  let pinned = addPinnedMeasureDimension([], {
    kind: 'diameter',
    targets: [faceTarget],
    overlay: faceOverlay,
  });
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].kind, 'diameter');
  assert.equal(pinned[0].targets.length, 1);
  assert.equal(pinned[0].label, 'Ø 20 mm');
  assert.ok(pinned[0].center);

  // Deduplication on re-pin
  pinned = addPinnedMeasureDimension(pinned, {
    kind: 'diameter',
    targets: [faceTarget],
    overlay: faceOverlay,
  });
  assert.equal(pinned.length, 1);
  assert.ok(pinnedMeasurePairKey([faceTarget]).startsWith('single:'));

  // Live Move drag (+12mm along +X) shifts points & center
  const dragMap = new Map<number, Float64Array>([
    [0, previewMatrix({ kind: 'move', delta: [12, 0, 0] })],
  ]);
  const dragged = refreshPinnedMeasureDimensions(pinned, bodies, doc, undefined, dragMap);
  assert.equal(dragged.length, 1);
  assert.ok(Math.abs(dragged[0].center![0] - (faceOverlay.center[0] + 12)) < 1e-3);
  assert.ok(Math.abs(dragged[0].points[0][0] - (faceOverlay.a[0] + 12)) < 1e-3);
  assert.ok(Math.abs(dragged[0].valueMm - 20) < 1e-3);

  // Committed translate updates target body key via lineage
  const movedDoc = buildMeasuredDistanceTranslateDoc(doc, cylBody.ref!, [12, 0, 0]);
  const movedBodies = evalBodies(movedDoc);
  const refreshed = refreshPinnedMeasureDimensions(pinned, movedBodies, movedDoc);
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0].kind, 'diameter');
  assert.equal(refreshed[0].targets[0].body, movedBodies[0].key);
  assert.ok(Math.abs(refreshed[0].center![0] - (faceOverlay.center[0] + 12)) < 1e-3);
});

test('Wave 34 #2: Single straight edge produces L edge-length overlay with offsetDir, extension-line projection, and associative pinning', () => {
  const doc = rectanglePart(30, 20, 10);
  const bodies = evalBodies(doc);
  const box = bodies[0];

  const edgeIdx = box.mesh.edges.findIndex(e => {
    const d = len(sub(e.b, e.a));
    return e.straight && Math.abs(d - 30) < 1e-3;
  });
  assert.ok(edgeIdx >= 0, 'expected 30mm straight edge on box');

  const pick = { body: 0, edge: edgeIdx };
  const target = captureMeasureTarget(pick, doc, box) as MeasureTarget;
  assert.ok(target);

  const overlay = buildMeasureOverlay({
    targets: [target],
    items: [{ pick, mesh: box.mesh }],
    measured: null,
    approximate: false,
  });
  assert.ok(overlay && overlay.kind === 'edge-length');
  assert.equal(overlay.label, 'L 30 mm');
  assert.ok(Math.abs(overlay.lengthMm - 30) < 1e-3);

  // offsetDir must be unit-length and perpendicular to the edge direction
  const edgeDir = sub(overlay.b, overlay.a);
  const edgeUnit: Vec3 = [edgeDir[0] / overlay.lengthMm, edgeDir[1] / overlay.lengthMm, edgeDir[2] / overlay.lengthMm];
  assert.ok(Math.abs(len(overlay.offsetDir) - 1) < 1e-6);
  assert.ok(Math.abs(dot(overlay.offsetDir, edgeUnit)) < 1e-6, 'offsetDir must be perpendicular to edge');

  // Pure 2D projection produces parallel extension lines offset by 26px from the edge
  const proj = projectMeasureEdgeLengthGeometry([100, 300], [400, 300], [250, 260], 1280, 720);
  assert.ok(proj);
  assert.equal(proj.lengthPx, 300);
  assert.equal(proj.dimA[0], 100);
  assert.equal(proj.dimA[1], 274);
  assert.equal(proj.dimB[0], 400);
  assert.equal(proj.dimB[1], 274);
  // Extension lines start 4px off edge and overshoot dim line by 6px
  assert.deepEqual(proj.extA, [100, 296, 100, 268]);
  assert.deepEqual(proj.extB, [400, 296, 400, 268]);
  assert.equal(proj.pillX, 250);
  assert.equal(proj.pillY, 258);

  // Associative pinning + live drag + committed translate lineage
  const pinned = addPinnedMeasureDimension([], {
    kind: 'edge-length',
    targets: [target],
    overlay,
  });
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].kind, 'edge-length');
  assert.equal(pinned[0].label, 'L 30 mm');
  assert.ok(pinned[0].offsetDir);

  const dragMap = new Map<number, Float64Array>([
    [0, previewMatrix({ kind: 'move', delta: [0, 8, 0] })],
  ]);
  const dragged = refreshPinnedMeasureDimensions(pinned, bodies, doc, undefined, dragMap);
  assert.equal(dragged.length, 1);
  assert.ok(Math.abs(dragged[0].points[0][1] - (overlay.a[1] + 8)) < 1e-3);
  assert.ok(Math.abs(dragged[0].valueMm - 30) < 1e-3);

  const movedDoc = buildMeasuredDistanceTranslateDoc(doc, box.ref!, [0, 8, 0]);
  const movedBodies = evalBodies(movedDoc);
  const refreshed = refreshPinnedMeasureDimensions(pinned, movedBodies, movedDoc);
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0].kind, 'edge-length');
  assert.equal(refreshed[0].targets[0].body, movedBodies[0].key);
  assert.ok(Math.abs(refreshed[0].points[0][1] - (overlay.a[1] + 8)) < 1e-3);
});

test('Wave 34 #3: Non-parallel planar faces produce ∠ angle arc both when touching (distance=0) and separated (distance>0 secondaryAngle)', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [25, 0], max: [35, 10] });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 10 });
  const bodies = evalBodies(doc);

  // 3a. Touching perpendicular faces on box 0 -> kind: 'angle', label: '∠ 90°'
  const fTop0 = bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  const fRight0 = bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[0] > 0.9);
  const tTop0 = captureMeasureTarget({ body: 0, face: fTop0 }, doc, bodies[0]) as MeasureTarget;
  const tRight0 = captureMeasureTarget({ body: 0, face: fRight0 }, doc, bodies[0]) as MeasureTarget;
  const measuredTouch = measureBetween(bodies[0].mesh, tTop0.pick, bodies[0].mesh, tRight0.pick);
  const touchOverlay = buildMeasureOverlay({
    targets: [tTop0, tRight0],
    items: [
      { pick: tTop0.pick, mesh: bodies[0].mesh },
      { pick: tRight0.pick, mesh: bodies[0].mesh },
    ],
    measured: measuredTouch,
    approximate: false,
  });
  assert.ok(touchOverlay && touchOverlay.kind === 'angle');
  assert.equal(touchOverlay.label, '∠ 90°');

  // 3b. Separated perpendicular faces (top of box 0 vs -X of box 1) -> kind: 'distance' WITH secondaryAngle (`∠ 90°`)
  const fLeft1 = bodies[1].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[0] < -0.9);
  const tLeft1 = captureMeasureTarget({ body: 1, face: fLeft1 }, doc, bodies[1]) as MeasureTarget;
  const measuredSep = measureBetween(bodies[0].mesh, tTop0.pick, bodies[1].mesh, tLeft1.pick);
  assert.ok(measuredSep.distance > 1e-3);
  assert.ok(measuredSep.angle !== undefined && Math.abs(measuredSep.angle - 90) < 1e-2);

  const sepOverlay = buildMeasureOverlay({
    targets: [tTop0, tLeft1],
    items: [
      { pick: tTop0.pick, mesh: bodies[0].mesh },
      { pick: tLeft1.pick, mesh: bodies[1].mesh },
    ],
    measured: measuredSep,
    approximate: false,
  });
  assert.ok(sepOverlay && sepOverlay.kind === 'distance');
  assert.ok(sepOverlay.secondaryAngle, 'separated non-parallel faces must attach secondaryAngle overlay');
  assert.equal(sepOverlay.secondaryAngle.kind, 'angle');
  assert.equal(sepOverlay.secondaryAngle.label, '∠ 90°');
});

test('Wave 34 #4 & Addendum: Viewport visuals, duplicate pill suppression, auto-pin, param chips, ModelBrowser typed rows, and 100% EN/KO i18n parity', () => {
  const viewportSrc = fs.readFileSync(path.join(SRC_ROOT, 'viewport/view/viewportMeasureOverlay.tsx'), 'utf8');
  assert.match(viewportSrc, /data-measure-diameter-center="true"/);
  assert.match(viewportSrc, /data-measure-extension-line="true"/);
  assert.match(viewportSrc, /data-measure-secondary-angle="true"/);
  assert.match(viewportSrc, /activeMeasurePinId/);
  assert.match(viewportSrc, /sameSegment3/);

  const readoutsSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/useStudioMeasurementReadouts.tsx'), 'utf8');
  assert.match(readoutsSrc, /isActiveMeasurePinned/);
  assert.match(readoutsSrc, /activeMeasurePinId/);
  assert.match(readoutsSrc, /buildSingleEntityMeasureOverlay/);
  assert.match(readoutsSrc, /setMeasure\(\[\.\.\.entry\.targets\]\)/);

  const browserSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/ModelBrowser.tsx'), 'utf8');
  assert.match(browserSrc, /measure\.typeDiameter/);
  assert.match(browserSrc, /measure\.typeEdgeLength/);
  assert.match(browserSrc, /measure\.typeDistance/);

  // MeasurementInspector: one-click parameter chips & promote/driven inside <details>
  const doc: StudioDoc = { ...emptyDoc(), parameters: { gap: 14, offset: 5 } };
  const boxDoc = withNode(
    withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] }),
    { kind: 'extrude', sketch: 0, height: 10 },
  );
  const bodies = evalBodies(boxDoc);
  const fA = bodies[0].mesh.faces.findIndex(f => f.normal[0] < -0.9);
  const fB = bodies[0].mesh.faces.findIndex(f => f.normal[0] > 0.9);
  const tA = captureMeasureTarget({ body: 0, face: fA }, boxDoc, bodies[0]) as MeasureTarget;
  const tB = captureMeasureTarget({ body: 0, face: fB }, boxDoc, bodies[0]) as MeasureTarget;
  const measured = measureBetween(bodies[0].mesh, tA.pick, bodies[0].mesh, tB.pick);

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(MeasurementInspector, {
        pickFilter: 'all',
        targets: [tA, tB],
        items: [
          { pick: tA.pick, mesh: bodies[0].mesh },
          { pick: tB.pick, mesh: bodies[0].mesh },
        ],
        measured,
        onClose() {},
        onPromoteVariable: () => ({ ok: true }),
        canSaveDriven: true,
        onSaveDriven: () => ({ ok: true }),
        onApplyDrivingDistance: () => ({ ok: true }),
        parameters: { gap: 14, offset: 5 },
      }),
    ),
  );
  assert.match(html, /data-measure-param-chip="gap"/);
  assert.match(html, /data-measure-param-chip="offset"/);
  assert.match(html, /=gap · 14 mm/);

  // Promote card must live inside <details class="measure-details">
  const detailsIdx = html.indexOf('data-measure-details="true"');
  const promoteIdx = html.indexOf('data-measure-promote-card="true"');
  assert.ok(detailsIdx >= 0 && promoteIdx > detailsIdx, 'promote-to-param card must be inside collapsible <details>');

  // Strict 100% EN/KO i18n key parity + new typed keys
  const en = enMessages as Record<string, string>;
  const ko = koMessages as Record<string, string>;
  assert.equal(en['measure.typeDistance'], 'Distance');
  assert.equal(en['measure.typeDiameter'], 'Diameter');
  assert.equal(en['measure.typeEdgeLength'], 'Length');
  assert.equal(ko['measure.typeDistance'], '거리');
  assert.equal(ko['measure.typeDiameter'], '지름');
  assert.equal(ko['measure.typeEdgeLength'], '길이');
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
});
