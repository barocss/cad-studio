import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { measureBetween } from '@barocss/cad-model/app';
import { rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';
import { dot, evaluateDoc, len, sub } from '@barocss/cad-model/engine';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { captureMeasureTarget } from '../src/app/measureTargets';
import { MeasurementInspector } from '../src/ui/MeasurementInspector';
import {
  applyParallelFaceDriveOffset,
  buildMeasureOverlay,
  projectMeasureAngleGeometry,
  projectMeasureDistanceGeometry,
  resolveParallelFaceDrivePlan,
} from '../src/viewport/measureOverlayModel';

function findFaceIndexByNormal(
  faces: readonly { normal: readonly [number, number, number]; kind: string }[],
  nx: number,
  ny: number,
  nz: number,
): number {
  return faces.findIndex(
    f => f.kind === 'plane' && Math.abs(f.normal[0] - nx) < 1e-3 && Math.abs(f.normal[1] - ny) < 1e-3 && Math.abs(f.normal[2] - nz) < 1e-3,
  );
}

test('buildMeasureOverlay produces distance + drivable plan for opposite parallel planar faces', () => {
  const doc = rectanglePart(64, 40, 12);
  const evalRes = evaluateDoc(doc, 1);
  assert.ok(evalRes.ok);
  const body = evalRes.bodies[0];
  const fMinX = findFaceIndexByNormal(body.mesh.faces, -1, 0, 0);
  const fMaxX = findFaceIndexByNormal(body.mesh.faces, 1, 0, 0);
  assert.ok(fMinX >= 0 && fMaxX >= 0);

  const tA = captureMeasureTarget({ body: 0, face: fMinX }, doc, body);
  const tB = captureMeasureTarget({ body: 0, face: fMaxX }, doc, body);
  assert.ok(tA && tB);
  const items = [
    { pick: tA.pick, mesh: body.mesh },
    { pick: tB.pick, mesh: body.mesh },
  ];
  const measured = measureBetween(body.mesh, tA.pick, body.mesh, tB.pick);

  const overlay = buildMeasureOverlay({
    targets: [tA, tB],
    items,
    measured,
    approximate: false,
    canDriveParallel: true,
  });
  assert.ok(overlay && overlay.kind === 'distance');
  assert.ok(Math.abs(overlay.valueMm - 64) < 1e-3);
  assert.equal(overlay.label, '64 mm');
  assert.ok(overlay.drivable && Math.abs(overlay.drivable.currentMm - 64) < 1e-3);

  const geom = projectMeasureDistanceGeometry([100, 300], [420, 300], 1440, 900);
  assert.ok(geom);
  assert.equal(geom.lengthPx, 320);
  assert.equal(geom.pillX, 260);
  assert.equal(geom.pillY, 282);
  assert.ok(geom.arrowA.includes('100.0,300.0'));
  assert.ok(geom.arrowB.includes('420.0,300.0'));
});

test('buildMeasureOverlay produces 90° angle arc overlay for touching perpendicular planar faces', () => {
  const doc = rectanglePart(64, 40, 12);
  const evalRes = evaluateDoc(doc, 1);
  assert.ok(evalRes.ok);
  const body = evalRes.bodies[0];
  const fTop = findFaceIndexByNormal(body.mesh.faces, 0, 0, 1);
  const fRight = findFaceIndexByNormal(body.mesh.faces, 1, 0, 0);
  assert.ok(fTop >= 0 && fRight >= 0);

  const tA = captureMeasureTarget({ body: 0, face: fTop }, doc, body);
  const tB = captureMeasureTarget({ body: 0, face: fRight }, doc, body);
  assert.ok(tA && tB);
  const items = [
    { pick: tA.pick, mesh: body.mesh },
    { pick: tB.pick, mesh: body.mesh },
  ];
  const measured = measureBetween(body.mesh, tA.pick, body.mesh, tB.pick);
  assert.ok(measured.distance <= 1e-3);
  assert.ok(measured.angle !== undefined && Math.abs(measured.angle - 90) < 1e-2);

  const overlay = buildMeasureOverlay({
    targets: [tA, tB],
    items,
    measured,
    approximate: false,
    canDriveParallel: true,
  });
  assert.ok(overlay && overlay.kind === 'angle');
  assert.equal(overlay.label, '90°');
  assert.ok(Math.abs(dot(overlay.dirA, overlay.dirB)) < 1e-3);

  const ag = projectMeasureAngleGeometry([400, 400], [500, 400], [400, 300], 1440, 900);
  assert.ok(ag);
  assert.match(ag.arcPath, /^M /);
  assert.ok(ag.pillX > 400 && ag.pillY < 400);
});

test('buildMeasureOverlay produces diameter arrow overlay (`Ø X mm`) for a single cylindrical face', () => {
  const baseDoc = rectanglePart(40, 40, 12);
  const evalRes = evaluateDoc(baseDoc, 1);
  assert.ok(evalRes.ok);
  const mesh = evalRes.bodies[0].mesh;
  const syntheticMesh = {
    ...mesh,
    faces: [
      {
        ...mesh.faces[0],
        kind: 'curved' as const,
        radius: 5,
        nativeBoreDiameter: 10,
        centroid: [5, 0, 6] as [number, number, number],
        exact: { kind: 'cylinder' as const, c: [0, 0, 0] as [number, number, number], a: [0, 0, 1] as [number, number, number], r: 5, out: -1 as const },
      },
      ...mesh.faces.slice(1),
    ],
  };
  const overlay = buildMeasureOverlay({
    targets: [{ pick: { body: 0, face: 0 }, body: 'b0', label: 'Block', mesh: syntheticMesh }],
    items: [{ pick: { body: 0, face: 0 }, mesh: syntheticMesh }],
    measured: null,
    approximate: false,
  });
  assert.ok(overlay && overlay.kind === 'diameter');
  assert.equal(overlay.diameterMm, 10);
  assert.equal(overlay.label, 'Ø 10 mm');
  assert.ok(Math.abs(len(sub(overlay.b, overlay.a)) - 10) < 1e-6);
});

test('applyParallelFaceDriveOffset resizes opposite faces cleanly (expand, shrink, validation & 1-step undo/redo)', () => {
  const initialDoc: StudioDoc = rectanglePart(64, 40, 12);
  const eval0 = evaluateDoc(initialDoc, 1);
  assert.ok(eval0.ok);
  const body0 = eval0.bodies[0];
  const fMinX = findFaceIndexByNormal(body0.mesh.faces, -1, 0, 0);
  const fMaxX = findFaceIndexByNormal(body0.mesh.faces, 1, 0, 0);
  const tA = captureMeasureTarget({ body: 0, face: fMinX }, initialDoc, body0)!;
  const tB = captureMeasureTarget({ body: 0, face: fMaxX }, initialDoc, body0)!;
  const items0 = [
    { pick: tA.pick, mesh: body0.mesh },
    { pick: tB.pick, mesh: body0.mesh },
  ];
  const measured0 = measureBetween(body0.mesh, tA.pick, body0.mesh, tB.pick);
  const plan = resolveParallelFaceDrivePlan([tA, tB], items0, measured0);
  assert.ok(plan);
  assert.equal(plan.primary.sign, 1);

  // Reject invalid values cleanly
  const bad = applyParallelFaceDriveOffset(initialDoc, eval0.bodies, plan, -5);
  assert.equal(bad.ok, false);

  // Expand 64 mm -> 80 mm
  const expanded = applyParallelFaceDriveOffset(initialDoc, eval0.bodies, plan, 80);
  assert.ok(expanded.ok);
  const eval1 = evaluateDoc(expanded.doc, 1);
  assert.ok(eval1.ok);
  const body1 = eval1.bodies[0];
  const fMinX1 = findFaceIndexByNormal(body1.mesh.faces, -1, 0, 0);
  const fMaxX1 = findFaceIndexByNormal(body1.mesh.faces, 1, 0, 0);
  const dist1 = measureBetween(body1.mesh, { body: 0, face: fMinX1 }, body1.mesh, { body: 0, face: fMaxX1 }).normalDistance;
  assert.ok(dist1 !== undefined && Math.abs(dist1 - 80) < 1e-2, `expected 80 mm, got ${dist1}`);

  // Simulate 1-step Undo (back to initialDoc) & Redo (back to expanded.doc)
  const history: StudioDoc[] = [initialDoc, expanded.doc];
  let cursor = 1;
  cursor -= 1; // Undo
  const evalUndo = evaluateDoc(history[cursor], 1);
  assert.ok(evalUndo.ok);
  const uBody = evalUndo.bodies[0];
  const undoDist = measureBetween(
    uBody.mesh,
    { body: 0, face: findFaceIndexByNormal(uBody.mesh.faces, -1, 0, 0) },
    uBody.mesh,
    { body: 0, face: findFaceIndexByNormal(uBody.mesh.faces, 1, 0, 0) },
  ).normalDistance;
  assert.ok(undoDist !== undefined && Math.abs(undoDist - 64) < 1e-2);

  cursor += 1; // Redo
  const evalRedo = evaluateDoc(history[cursor], 1);
  assert.ok(evalRedo.ok);
  const rBody = evalRedo.bodies[0];
  const redoDist = measureBetween(
    rBody.mesh,
    { body: 0, face: findFaceIndexByNormal(rBody.mesh.faces, -1, 0, 0) },
    rBody.mesh,
    { body: 0, face: findFaceIndexByNormal(rBody.mesh.faces, 1, 0, 0) },
  ).normalDistance;
  assert.ok(redoDist !== undefined && Math.abs(redoDist - 80) < 1e-2);

  // Shrink 64 mm -> 48 mm
  const shrunk = applyParallelFaceDriveOffset(initialDoc, eval0.bodies, plan, 48);
  assert.ok(shrunk.ok);
  const eval2 = evaluateDoc(shrunk.doc, 1);
  assert.ok(eval2.ok);
  const body2 = eval2.bodies[0];
  const dist2 = measureBetween(
    body2.mesh,
    { body: 0, face: findFaceIndexByNormal(body2.mesh.faces, -1, 0, 0) },
    body2.mesh,
    { body: 0, face: findFaceIndexByNormal(body2.mesh.faces, 1, 0, 0) },
  ).normalDistance;
  assert.ok(dist2 !== undefined && Math.abs(dist2 - 48) < 1e-2, `expected 48 mm, got ${dist2}`);
});

test('MeasurementInspector renders top hero readout, collapsed details toggle, and 100% EN/KO i18n parity', () => {
  const doc = rectanglePart(64, 40, 12);
  const evalRes = evaluateDoc(doc, 1);
  assert.ok(evalRes.ok);
  const body = evalRes.bodies[0];
  const fMinX = findFaceIndexByNormal(body.mesh.faces, -1, 0, 0);
  const fMaxX = findFaceIndexByNormal(body.mesh.faces, 1, 0, 0);
  const tA = captureMeasureTarget({ body: 0, face: fMinX }, doc, body)!;
  const tB = captureMeasureTarget({ body: 0, face: fMaxX }, doc, body)!;
  const measured = measureBetween(body.mesh, tA.pick, body.mesh, tB.pick);

  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem(key: string) {
          return key === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null;
        },
        setItem() {},
      },
      addEventListener() {},
      removeEventListener() {},
    },
  });
  let koHtml = '';
  try {
    koHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(MeasurementInspector, {
          pickFilter: 'all',
          targets: [tA, tB],
          items: [
            { pick: tA.pick, mesh: body.mesh },
            { pick: tB.pick, mesh: body.mesh },
          ],
          measured,
          onClose() {},
        }),
      ),
    );
  } finally {
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }

  // Top hero card + collapsed details by default + Korean localized strings
  assert.match(koHtml, /data-measure-hero="true"/);
  assert.match(koHtml, /data-measure-hero-kind="distance"/);
  assert.match(koHtml, /<details class="measure-details" data-measure-details="true">/);
  assert.doesNotMatch(koHtml, /<details[^>]*\bopen\b/);
  assert.match(koHtml, /상세 치수/);
  assert.match(koHtml, /수직 거리/);
  assert.match(koHtml, /최소 간격/);
  assert.match(koHtml, /보조 단위/);
  assert.match(koHtml, /다시 클릭하면 새로 측정합니다\./);

  // Strict EN/KO JSON key parity check
  const enPath = path.resolve(import.meta.dirname, '../src/i18n/locales/en.json');
  const koPath = path.resolve(import.meta.dirname, '../src/i18n/locales/ko.json');
  const en = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(koKeys, enKeys, 'EN and KO locale files must maintain 100% key parity');
});
