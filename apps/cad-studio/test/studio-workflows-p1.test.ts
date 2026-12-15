import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { starterCommandForPrereq } from '../src/app/starterCatalogs';
import { humanizeHudStepText } from '../src/app/humanizeEntityIds';
import { formatBcadSaveToast, formatProjectSaveToast } from '../src/files/exportToastFormat';
import { emptyDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane, type SketchShape } from '@barocss/cad-model/sketch';
import { buildPathPreservingSweepDocument } from '../src/sketch/openPathSweepBridge';
import {
  classifyOffsetDirectionForPoint,
  mirrorCopyShapesAcrossLine,
  offsetSelectedShapes,
  pickSketchShapeOrSegmentAtPoint,
  resolveMirrorLineForCanvasClick,
} from '../src/sketch/sketch2dTransform';

test('Pipe (#410): buildPathPreservingSweepDocument saves open path sketch in pathDoc for Undo and linked sweep in nextDoc for Redo', () => {
  const openPolyline: SketchShape = {
    kind: 'polygon',
    closed: false,
    points: [[0, 0], [30, 0], [30, 25]],
  };
  const built = buildPathPreservingSweepDocument(emptyDoc(), xyPlane(), [openPolyline], {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  assert.ok(built.pathDoc, '#410: pathDoc must be produced so Undo #1 preserves the drawn open path sketch');
  assert.equal(built.pathDoc.nodes.length, 1);
  assert.equal(built.pathDoc.nodes[0]?.kind, 'sketch');
  assert.equal(built.nextDoc.nodes.length, 3, 'nextDoc contains [pathSketch, sectionSketch, sweep-curve]');
  assert.equal(built.nextDoc.nodes[2]?.kind, 'sweep-curve');

  const evPipe = evaluateDoc(built.nextDoc, 1);
  assert.equal(evPipe.ok, true);
  if (!evPipe.ok) return;
  assert.equal(evPipe.bodies.length, 1);
  assert.equal(evPipe.bodies[0].topology?.kind, 'solid');
  assert.ok((evPipe.bodies[0].volume ?? 0) > 1000, '3D Pipe volume must be positive');
});

test('2D Sketch Offset & Mirror mouse-flow (#419): 2-click canvas pick -> offset side / mirror axis produces new shapes cleanly', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
  const shapes: SketchShape[] = [rect];

  // Step 1: click on rectangle edge or interior picks shape index 0
  const hitEdge = pickSketchShapeOrSegmentAtPoint(shapes, [40, 10], 4);
  assert.ok(hitEdge);
  assert.equal(hitEdge.shapeIndex, 0);
  assert.ok(hitEdge.segment, 'edge click captures segment endpoints for Mirror axis');

  // Step 2 (Offset): click outside -> outward (+2 mm), click inside -> inward (-2 mm)
  assert.equal(classifyOffsetDirectionForPoint(shapes, [0], [48, 10]), 'outward');
  assert.equal(classifyOffsetDirectionForPoint(shapes, [0], [20, 10]), 'inward');
  const offOut = offsetSelectedShapes(shapes, [0], 2);
  assert.equal(offOut.ok, true);
  if (offOut.ok) {
    assert.equal(offOut.shapes.length, 2, 'Offset adds a 2nd shape');
    const added = offOut.shapes[1];
    assert.equal(added.kind, 'rectangle');
    if (added.kind === 'rectangle') {
      assert.deepEqual(added.a, [-2, -2]);
      assert.deepEqual(added.b, [42, 22]);
    }
  }

  // Step 2 (Mirror): click right edge segment -> mirrors rectangle across X=40 to [40,0]..[80,20]
  const axisFromEdge = resolveMirrorLineForCanvasClick(shapes, [0], [40, 10], 4);
  assert.ok(axisFromEdge);
  const mirEdge = mirrorCopyShapesAcrossLine(shapes, [0], axisFromEdge[0], axisFromEdge[1]);
  assert.equal(mirEdge.ok, true);
  if (mirEdge.ok) {
    assert.equal(mirEdge.shapes.length, 2, 'Mirror adds a 2nd shape');
    const copy = mirEdge.shapes[1];
    assert.equal(copy.kind, 'rectangle');
    if (copy.kind === 'rectangle') {
      assert.deepEqual(copy.a, [40, 0]);
      assert.deepEqual(copy.b, [80, 20]);
    }
  }

  // Step 2 (Mirror): click empty space above rectangle -> mirrors vertically across Y=20 to [0,20]..[40,40]
  const axisAbove = resolveMirrorLineForCanvasClick(shapes, [0], [20, 35], 4);
  assert.ok(axisAbove);
  const mirAbove = mirrorCopyShapesAcrossLine(shapes, [0], axisAbove[0], axisAbove[1]);
  assert.equal(mirAbove.ok, true);
  if (mirAbove.ok) {
    const copy = mirAbove.shapes[1];
    assert.equal(copy.kind, 'rectangle');
    if (copy.kind === 'rectangle') {
      assert.deepEqual(copy.a, [0, 20]);
      assert.deepEqual(copy.b, [40, 40]);
    }
  }
});

test('Prerequisite inputPick popover auto-clears on start/cancel/apply (#427)', () => {
  const controllerSrc = readFileSync(
    resolve(import.meta.dirname, '../src/app/controllers/useStudioSessionController.ts'),
    'utf8',
  );
  const applySrc = readFileSync(
    resolve(import.meta.dirname, '../src/state/useStudioCommandApply.ts'),
    'utf8',
  );
  assert.match(
    controllerSrc,
    /clearInputNotice:\s*\(\)\s*=>\s*setToast\(current => \(current\?\.inputPick \? null : current\)\)/,
    '#427: clearInputNotice must clear any stale inputPick popover when another command starts or cancels',
  );
  assert.match(
    applySrc,
    /setToast\(current => \(current\?\.inputPick(?:\s*\|\|\s*current\?\.autoDismissMs)? \? null : current\)\);/,
    '#427: applying a command must clear any stale inputPick popover',
  );
});

test('P2 Batch 1 (#430): Sheet Metal Flange does not prompt Create Sheet profile when a sheet-metal body already exists', () => {
  const empty = emptyDoc();
  const starterEmpty = starterCommandForPrereq('sheet-flange', 'Pick one straight edge on the skin of a sheet-metal body.', empty);
  assert.ok(starterEmpty && starterEmpty.commandId === 'sheet-profile');

  const withSheet = withNode(empty, {
    kind: 'sheet-base',
    name: 'Sheet Base 1',
    profile: { kind: 'rectangle', min: [0, 0], max: [45, 37] },
    thickness: 1.5,
  } as never);
  const starterWithSheet = starterCommandForPrereq('sheet-flange', 'Pick one straight edge on the skin of a sheet-metal body.', withSheet);
  assert.equal(starterWithSheet, null, 'Existing sheet-metal body must suppress Create Sheet profile CTA');
});

test('P2 Batch 1 (#414): humanizeHudStepText removes raw kernel face & internal node IDs (n1.cap.profile, extrude_1234)', () => {
  const doc = withNode(emptyDoc(), {
    kind: 'extrude',
    name: 'Plate 1',
    sketch: 0,
    height: 8,
  } as never);
  const sewMsg = humanizeHudStepText('Sew refused: unmatched edge on n1.cap.profile and extrude_1234.', doc);
  assert.doesNotMatch(sewMsg, /\bn1\.cap\.profile\b/);
  assert.doesNotMatch(sewMsg, /\bextrude_1234\b/);
  assert.match(sewMsg, /Cap profile/);
  assert.match(sewMsg, /Extrude/);

  const topbarSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/StudioTopBar.tsx'), 'utf8');
  assert.match(topbarSrc, /\(workspace\.sketchElementCount \?\? 0\) === 0[\s\S]*?t\('sketch\.emptyProfileTip'\)/);
});

test('P2 Batch 1 (#415 & #425): Save toasts localize cleanly and browser-fallback save clears dirty indicator', () => {
  const koBcad = formatBcadSaveToast({ fileName: 'Untitled.bcad', bytes: 231424, solidCount: 1, locale: 'ko' });
  assert.match(koBcad.title, /Untitled\.bcad 저장됨/);
  assert.match(koBcad.hint, /솔리드 1개/);
  assert.ok((koBcad.autoDismissMs ?? 0) > 0);

  const koProj = formatProjectSaveToast({ fileName: 'Bracket-01', locale: 'ko' });
  assert.match(koProj.title, /Bracket-01\.bcad 저장됨/);
  assert.ok((koProj.autoDismissMs ?? 0) > 0);

  const filesSrc = readFileSync(resolve(import.meta.dirname, '../src/files/useStudioDocumentFiles.ts'), 'utf8');
  assert.match(filesSrc, /if \(outcome === 'unconfirmed'\)[\s\S]*?setDirty\(false\);\s*clearRecovery\(\);/);
  assert.match(filesSrc, /projectSaveReceipt[\s\S]*?formatProjectSaveToast/);
});

test('P2 Batch 1 (#451, #452, #431): stage-bounded plane picker, 1024px topbar media rule, workspace->tab sync, and 3D lift feedback', () => {
  const pickerSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/SketchPlanePickerOverlay.tsx'), 'utf8');
  assert.match(pickerSrc, /absolute inset-x-0 top-\[calc\(var\(--chrome-top,166px\)\+12px\)\]/);
  const css = readFileSync(resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(css, /@media \(max-width: 1180px\)[\s\S]*?\.topbar \.ai-nav-btn \[data-slot='shortcut-keys'\]/);
  const overlaysSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioStageOverlays.tsx'), 'utf8');
  assert.match(overlaysSrc, /Keep bottom DocumentTabStrip active tab synchronized/);
  const sessionSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/useStudioSessionController.ts'), 'utf8');
  assert.match(sessionSrc, /sketch\.sweepBridge\.liftedTitle/);
});
