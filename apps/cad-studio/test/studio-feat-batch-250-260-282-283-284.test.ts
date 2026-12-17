import test from 'node:test';
import assert from 'node:assert/strict';

import {
  appendChainSegment,
  commitChainSegmentLength,
  countChainElbows,
  createChainSession,
  handleChainSessionKey,
  previewChainSegmentLength,
} from '../src/modeling/chainInputSession.ts';
import {
  DEFAULT_GRID_SNAP_CONFIG,
  commitGridConnectorPlacement,
  snapPointToGrid,
  snapRotationToGrid,
} from '../src/assembly/gridConnectorSnapMode.ts';
import {
  createReviewMarkupPin,
  deleteMbdAnnotation,
  filterReviewMarkupPins,
  getReviewMarkupLabels,
  moveMbdAnnotation,
  restorePinSnapshot,
  toggleMbdKindVisibility,
} from '../src/review/reviewMarkupAndMbd.ts';
import {
  formatHoleThreadCallout,
  getThreadModeLabel,
  projectIso6410Axial,
  projectIso6410Side,
  toggleThreadDisplayMode,
} from '../src/drawing/cosmeticThreadProjection.ts';
import {
  DEFAULT_VIEWPORT_GRAPHICS_SETTINGS,
  applyGraphicsPreset,
  computeAdaptiveSsaoParams,
  deserializeGraphicsSettings,
  serializeGraphicsSettings,
  updateGraphicsSetting,
} from '../src/viewport/viewportGraphicsPreset.ts';

test('chainInputSession builds 4-segment pipe chain and keeps preview/commit propagation identical', () => {
  let session = createChainSession({ profileId: 'pipe-circular', nominalSize: '100A' });
  session = appendChainSegment(session, '+X', 200);
  session = appendChainSegment(session, '+Y', 150);
  session = appendChainSegment(session, '+Z', 100);
  session = appendChainSegment(session, '+X', 250);

  assert.equal(session.segments.length, 4);
  assert.equal(countChainElbows(session), 3);

  const preview = previewChainSegmentLength(session, 'seg-2', 300);
  const committed = commitChainSegmentLength(preview.state, 'seg-2', 300);

  assert.deepEqual(committed.segments[3].end, preview.segments[3].end);
  assert.deepEqual(committed.segments[3].end, { x: 450, y: 300, z: 100 });

  const closed = handleChainSessionKey(committed, 'Escape');
  assert.equal(closed.active, false);
});

test('gridConnectorSnapMode snaps coordinates/angles and creates persistent mate on connector proximity', () => {
  const snappedPoint = snapPointToGrid({ x: 14, y: -23, z: 5 }, DEFAULT_GRID_SNAP_CONFIG);
  assert.deepEqual(snappedPoint, { x: 10, y: -20, z: 10 });

  const snappedRot = snapRotationToGrid({ x: 0, y: 46, z: 179 }, DEFAULT_GRID_SNAP_CONFIG);
  assert.deepEqual(snappedRot, { x: 0, y: 90, z: 180 });

  const placed = commitGridConnectorPlacement({
    partId: 'part-b',
    rawPosition: { x: 102, y: 0, z: 0 },
    rawRotationDeg: { x: 0, y: 91, z: 0 },
    config: DEFAULT_GRID_SNAP_CONFIG,
    sourceConnectors: [{ partId: 'part-b', connectorId: 'c1', position: { x: 102, y: 0, z: 0 }, kind: 'stud' }],
    targetConnectors: [{ partId: 'part-a', connectorId: 'c2', position: { x: 100, y: 0, z: 0 }, kind: 'stud' }],
    mateId: 'mate-1',
  });

  assert.equal(placed.keepActive, true);
  assert.ok(placed.mate);
  assert.equal(placed.mate.persistent, true);
  assert.deepEqual(placed.position, { x: 100, y: 0, z: 0 });
});

test('reviewMarkupAndMbd restores pin camera/section without geometry undo and supports MBD editing', () => {
  const created = createReviewMarkupPin({
    id: 'pin-1',
    author: 'Reviewer',
    comment: 'Check fillet clearance',
    anchor: [10, 20, 30],
    camera: { position: [100, 100, 100], target: [0, 0, 0], up: [0, 0, 1], zoom: 1.5 },
    section: { enabled: true, planeNormal: [0, 0, 1], planeOffset: 12 },
    createdAt: '2026-12-17T22:00:00Z',
  });

  assert.equal(created.recordsGeometryUndo, false);
  const restored = restorePinSnapshot(created.pin);
  assert.deepEqual(restored.camera.position, [100, 100, 100]);
  assert.equal(restored.section.planeOffset, 12);

  assert.equal(filterReviewMarkupPins([created.pin], 'open').length, 1);
  assert.equal(filterReviewMarkupPins([created.pin], 'resolved').length, 0);
  assert.equal(getReviewMarkupLabels('ko').filterOpen, '미해결');
  assert.equal(getReviewMarkupLabels('en').filterOpen, 'Open');

  let items = [
    { id: 'mbd-1', kind: 'datum' as const, planeId: 'front', label: 'A', offset2D: [0, 0] as [number, number], visible: true },
    { id: 'mbd-2', kind: 'fcf' as const, planeId: 'front', label: '0.05', offset2D: [10, 10] as [number, number], visible: true },
  ];
  items = moveMbdAnnotation(items, 'mbd-1', [25, 15]);
  assert.deepEqual(items[0].offset2D, [25, 15]);
  items = toggleMbdKindVisibility(items, 'fcf', false);
  assert.equal(items[1].visible, false);
  items = deleteMbdAnnotation(items, 'mbd-2');
  assert.equal(items.length, 1);
});

test('cosmeticThreadProjection produces ISO 6410 M8 tapped hole projection and callout', () => {
  const m8 = {
    id: 'thr-1',
    standard: 'ISO_METRIC' as const,
    nominalDiameterMm: 8,
    pitchMm: 1.25,
    threadClass: '6H',
    effectiveDepthMm: 16,
    hand: 'RH' as const,
    kind: 'internal' as const,
    displayMode: 'cosmetic' as const,
  };

  const axial = projectIso6410Axial(m8);
  assert.equal(axial.solidCircleDiameterMm, 6.8);
  assert.equal(axial.arcDiameterMm, 8);
  assert.equal(axial.arcSweepDeg, 270);

  const side = projectIso6410Side(m8, { hidden: true });
  assert.equal(side.majorDiameterMm, 8);
  assert.equal(side.minorDiameterMm, 6.8);
  assert.equal(side.effectiveLengthMm, 16);
  assert.equal(side.hidden, true);

  assert.equal(formatHoleThreadCallout(m8), 'M8x1.25 - 6H');
  assert.equal(toggleThreadDisplayMode(m8, 'modeled').displayMode, 'modeled');
  assert.equal(getThreadModeLabel('ko', 'cosmetic'), '코스메틱 (경량)');
});

test('viewportGraphicsPreset keeps settings off undo stack, supports persistence and section SSAO', () => {
  assert.equal(DEFAULT_VIEWPORT_GRAPHICS_SETTINGS.ssaoEnabled, false);
  const quality = applyGraphicsPreset('quality');
  assert.equal(quality.recordsUndo, false);
  assert.equal(quality.settings.preset, 'quality');

  const customized = updateGraphicsSetting(quality.settings, 'groundShadowsEnabled', false);
  assert.equal(customized.recordsUndo, false);
  assert.equal(customized.settings.preset, 'custom');

  const restored = deserializeGraphicsSettings(serializeGraphicsSettings(customized.settings));
  assert.deepEqual(restored, customized.settings);

  const ssaoMoving = computeAdaptiveSsaoParams({
    boundingRadiusMm: 100,
    sectionClippingActive: true,
    cameraMoving: true,
  });
  assert.equal(ssaoMoving.pass, 'lightweight-interactive');
  assert.equal(ssaoMoving.applyToClippedInterior, true);
  assert.equal(ssaoMoving.suppressClippedExteriorShadow, true);

  const ssaoCapture = computeAdaptiveSsaoParams({
    boundingRadiusMm: 100,
    sectionClippingActive: true,
    cameraMoving: true,
    capturingFrame: true,
  });
  assert.equal(ssaoCapture.pass, 'full-quality');
});
