import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  buildMeasureOverlay,
  resolvePrimaryMeasuredDistance,
} from '../src/viewport/measureOverlayModel';
import {
  buildMeasuredDistanceTranslateDoc,
  computeMeasuredBodyTranslation,
} from '../src/app/applyMeasuredDrivingDistance';

const APP_ROOT = path.resolve(import.meta.dirname, '..');

test('Wave 31 — resolvePrimaryMeasuredDistance fixes 0 mm coplanar parallel face bug', () => {
  // Coplanar separated faces (e.g. top faces of two boxes both at Z=20, separated by 28.4 mm in XY)
  const coplanar = resolvePrimaryMeasuredDistance({
    distance: 28.4,
    normalDistance: 0,
  });
  assert.equal(coplanar.value, 28.4);
  assert.equal(coplanar.kind, 'distance');

  // Parallel stacked faces (perpendicular offset is meaningful)
  const stacked = resolvePrimaryMeasuredDistance({
    distance: 15,
    normalDistance: 15,
  });
  assert.equal(stacked.value, 15);
  assert.equal(stacked.kind, 'normal');

  // Non-parallel faces (normalDistance undefined)
  const nonParallel = resolvePrimaryMeasuredDistance({
    distance: 12.5,
  });
  assert.equal(nonParallel.value, 12.5);
  assert.equal(nonParallel.kind, 'distance');

  // 3D viewport overlay pill must match the drawn 28.4 mm arrow (never "0 mm")
  const overlay = buildMeasureOverlay({
    targets: null,
    items: undefined,
    measured: {
      distance: 28.4,
      normalDistance: 0,
      angle: 0,
      a: [0, 0, 20],
      b: [28.4, 0, 20],
    },
    approximate: false,
    canDriveParallel: false,
  });
  assert.ok(overlay && overlay.kind === 'distance');
  assert.equal(overlay.valueMm, 28.4);
  assert.equal(overlay.label, '28.4 mm');
});

test('Wave 31 — computeMeasuredBodyTranslation computes exact offset, 0 mm flush snap, and rejects same-body', () => {
  // Exact offset math: 28.4 -> 10 moves body B by -18.4 along a->b
  const moveCloser = computeMeasuredBodyTranslation(
    {
      distance: 28.4,
      normalDistance: 0,
      a: [0, 0, 20],
      b: [28.4, 0, 20],
    },
    10,
    { bodyAKey: 'b0', bodyBKey: 'b1' },
  );
  assert.equal(moveCloser.ok, true);
  if (moveCloser.ok) {
    assert.deepEqual(moveCloser.offset, [-18.4, 0, 0]);
    assert.equal(moveCloser.currentDistance, 28.4);
    assert.equal(moveCloser.targetDistance, 10);
  }

  // 0 mm snap brings faces flush
  const flushSnap = computeMeasuredBodyTranslation(
    {
      distance: 28.4,
      normalDistance: 0,
      a: [0, 0, 20],
      b: [28.4, 0, 20],
    },
    0,
    { bodyAKey: 'b0', bodyBKey: 'b1' },
  );
  assert.equal(flushSnap.ok, true);
  if (flushSnap.ok) {
    assert.deepEqual(flushSnap.offset, [-28.4, 0, 0]);
    assert.equal(flushSnap.targetDistance, 0);
  }

  // Coincident touching parallel faces use fallbackNormal to separate cleanly
  const separateTouching = computeMeasuredBodyTranslation(
    {
      distance: 0,
      normalDistance: 0,
      a: [10, 10, 20],
      b: [10, 10, 20],
    },
    12,
    { bodyAKey: 'b0', bodyBKey: 'b1', fallbackNormal: [0, 0, 1] },
  );
  assert.equal(separateTouching.ok, true);
  if (separateTouching.ok) {
    assert.deepEqual(separateTouching.offset, [0, 0, 12]);
  }

  // Same-body targets must be rejected
  const sameBody = computeMeasuredBodyTranslation(
    {
      distance: 20,
      normalDistance: 20,
      a: [0, 0, 0],
      b: [0, 0, 20],
    },
    30,
    { bodyAKey: 'b0', bodyBKey: 'b0' },
  );
  assert.equal(sameBody.ok, false);
  if (!sameBody.ok) {
    assert.equal(sameBody.reason, 'same-body');
  }

  // Negative target distance must be rejected
  const negative = computeMeasuredBodyTranslation(
    {
      distance: 10,
      a: [0, 0, 0],
      b: [10, 0, 0],
    },
    -5,
    { bodyAKey: 'b0', bodyBKey: 'b1' },
  );
  assert.equal(negative.ok, false);
});

test('Wave 31 — buildMeasuredDistanceTranslateDoc appends undoable translate node immutably', () => {
  const baseDoc: StudioDoc = {
    version: 1,
    nodes: [
      { id: 'n1', kind: 'box', size: [20, 20, 20], origin: [0, 0, 0] },
      { id: 'n2', kind: 'box', size: [20, 20, 20], origin: [48.4, 0, 0] },
    ],
    nextId: 3,
  };
  const nextDoc = buildMeasuredDistanceTranslateDoc(baseDoc, { node: 1 }, [-18.4, 0, 0]);
  assert.equal(baseDoc.nodes.length, 2, 'original doc must remain immutable');
  assert.equal(nextDoc.nodes.length, 3);
  const added = nextDoc.nodes[2];
  assert.equal(added.kind, 'translate');
  if (added.kind === 'translate') {
    assert.deepEqual(added.parent, { node: 1 });
    assert.deepEqual(added.offset, [-18.4, 0, 0]);
  }
});

test('Wave 31 — MeasurementInspector wires data-dim3d-apply and EN/KO i18n keys have 100% parity', () => {
  const inspectorSrc = fs.readFileSync(
    path.join(APP_ROOT, 'src/ui/MeasurementInspector.tsx'),
    'utf8',
  );
  assert.match(inspectorSrc, /resolvePrimaryMeasuredDistance/);
  assert.match(inspectorSrc, /data-dim3d-apply="true"/);
  assert.match(inspectorSrc, /onApplyDrivingDistance/);
  assert.match(inspectorSrc, /dim3d\.sameBodyDisabled/);

  const enViewport = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, 'src/i18n/locales/en/viewport.json'), 'utf8'),
  ) as Record<string, string>;
  const koViewport = JSON.parse(
    fs.readFileSync(path.join(APP_ROOT, 'src/i18n/locales/ko/viewport.json'), 'utf8'),
  ) as Record<string, string>;

  const requiredKeys = [
    'dim3d.apply',
    'dim3d.sameBodyDisabled',
    'dim3d.appliedToastTitle',
    'dim3d.appliedToastHint',
  ];
  for (const key of requiredKeys) {
    assert.equal(typeof enViewport[key], 'string', `Missing EN key: ${key}`);
    assert.equal(typeof koViewport[key], 'string', `Missing KO key: ${key}`);
    assert.ok(enViewport[key].trim().length > 0, `Empty EN key: ${key}`);
    assert.ok(koViewport[key].trim().length > 0, `Empty KO key: ${key}`);
  }
  assert.deepEqual(Object.keys(enViewport).sort(), Object.keys(koViewport).sort());
});
