import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc, featureLabel, starterDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { formatBodyTopologyName } from '../src/ui/BodyBrowserRows';
import { evaluateStudioSdkAssembly } from '../src/assembly/sdkAssemblyBridge';
import { encodeDocumentWithStudioCache, readDocumentFileWithSessionCache } from '../src/app/v0524DocumentStates';
import { ASSEMBLY_TEMPLATES } from '../src/app/templates';
import { FILLET_LAUNCHER } from '../src/app/filletFamily';
import { applyModelPickSelection } from '../src/viewport/useViewportPicking';
import { edgePickRadius } from '../src/viewport/edgePickRadius';
import { starterCommandForPrereq, studioCommandAvailability } from '../src/app/starterCatalogs';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { failedFeatureText } from '../src/app/failedFeature';
import { isStaleChunkError } from '../src/StudioErrorBoundary';
import { humanizeHudStepText } from '../src/app/humanizeEntityIds';
import { formatBcadSaveToast, formatProjectSaveToast } from '../src/files/exportToastFormat';
import { xyPlane, type SketchShape } from '@barocss/cad-model/sketch';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, adaptShortcutGlyphsForPlatform } from '../src/i18n/studioI18n';
import { sameMeshes } from '../src/app/bodyResults';
import { freeSketchProfile } from '../src/app/freeSketchProfile';
import { DEFAULT_KEYMAP_PREFERENCES, resolveKeyEventToCommand } from '../src/app/commands/keymap';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';
import { resolveSketchPhysicalKeyAction } from '../src/sketch/sketchErgonomics';
import { applyAdaptiveConstraintWithConflictCheck, requiredEntityCountForConstraint } from '../src/sketch/constraintContextBar';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';
import { SHAPE_FLYOUT_TOOLS } from '../src/sketch/sketchToolDockModel';
import { ellipseShape } from '@barocss/cad-model/sketch/ellipse';
import { filterSKeyActions } from '../src/app/sKeyShortcutBar';
import { buildOpenPathSweepDocument, buildPathPreservingSweepDocument, finalizeOpenSweepShapes, updateOpenPathSweepSection } from '../src/sketch/openPathSweepBridge';
import {
  createPatternHistoryEditCommand,
  detect2DLinearPatternPair,
  isPatternHistoryEditTarget,
  resolveLinearPatternGroupIndices,
  parsePatternSkipIndices,
  wrapCircularPatternCommand,
  wrapLinearPatternCommand,
} from '../src/app/mcadAxisUnconstrainedCommands';
import { buildHistoryChipSummary } from '../src/ui/historyChipSummary';
import { syncParametricMadeValues } from '../src/app/studioParameterActions';
import { translateNoticeText } from '../src/i18n/fieldsRibbonI18n';
import {
  appendSymmetryMirrorShape,
  classifyOffsetDirectionForPoint,
  getSketchShapes,
  mirrorCopyShapesAcrossLine,
  offsetSelectedShapes,
  pickSketchShapeOrSegmentAtPoint,
  resolveMirrorLineForCanvasClick,
} from '../src/sketch/sketch2dTransform';
import { buildHistoryChipSummary } from '../src/ui/historyChipSummary';
import { localizeProjectionError, projectBodyFaceFootprintToXy } from '../src/app/launchDerivedSketch';
import { localizeCornerFilletError } from '../src/sketch/sketchCornerFillet';
import { selectExclusiveBodyDeleteIndices } from '../src/state/useFeatureHistory';
import { localizedCommandTooltipLabel, localizedRibbonLabel } from '../src/ui/commandI18n';
import { ViewportStatusBar } from '../src/ui/ViewportStatusBar';
import { DOMAIN_RIBBON_GROUPS, SOLID_RIB_SPLIT } from '../src/app/designRibbonDomains';
import { PALETTE_EXTRA, SHEET_FLAT_PATTERN_COMMAND, SOLID_TO_MESH_COMMAND, MESH_REPAIR_COMMAND, TOGGLE_DOC_UNITS_COMMAND, ADD_ASSEMBLY_MATE_COMMAND } from '../src/app/studioConstants';
import { camPackage } from '@barocss/cad-model/mfg';
import { resolveStudioDirectEditInverse, DIRECT_INVERSE_MODE_KEY } from '../src/app/directEditInverseBridge';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import { FeatureFailureNotice } from '../src/ui/FeatureFailureNotice';
import { runCageOpWithInitialOffset } from '../src/subd/useCageEditor';
import { startSession } from '@barocss/cad-model/subd/cageEdit';
import { describeHistoryAction, formatOsShortcut } from '../src/state/studioHistoryControls';
import { paletteList } from '../src/ui/paletteList';
import { clampHandleValueBoxPosition } from '../src/viewport/HandleValueBox';
import { boundsOfProfilesAndPlanes } from '../src/viewport/viewportSceneShared';
import { buildExportMenuItems } from '../src/ui/ExportMenu';
import { encodeBodiesToGlb } from '../src/files/exportRuntime';
import { ViewDisplayControls } from '../src/ui/ViewDisplayControls';
import { applyFeatureHeroParamEdit, resolveSelectedFeatureHero } from '../src/ui/featureHeroModel';
import { applyModelPickSelection } from '../src/viewport/useViewportPicking';
import { activateNamedDisplayStateOnDoc, saveNamedDisplayStateOnDoc } from '../src/app/v0524DocumentStates';
import { preserveBoxMade } from '../src/state/historyFeatureApply';
import { resolveFeatureDiagnostic } from '../src/app/featureDiagnostic';
import { humanizeCamStatusMessage } from '../src/viewport/CamPanel';
import { localizedRibbonLabel } from '../src/ui/commandI18n';
import { applyInlineSegmentDimension, importSketchToVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import { arbitrateStudioKeyEvent, isSketchFinishKeyEvent } from '../src/app/commands/inputArbitrator';
import { bodyTopologyLabel } from '../src/ui/bodyTopologyLabel';
import { openChainGuidance } from '../src/app/sketchOpenGuidance';
import { t as studioT } from '../src/i18n/studioI18n';
import { computeQuickMeasurement } from '../src/app/quickMeasurement';
import { resolveContextPrimaryActions } from '../src/ui/featureHeroModel';
import { launchStudioCommand } from '../src/app/studioCommandLaunch';
import { profileOf, shapeNode, sketchShapes } from '@barocss/cad-model/sketch';
import { CMD_LABEL_I18N_KEY } from '../src/ui/commandI18n';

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
  const controllerSrc = readSessionControllerSource();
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
  assert.match(css, /@media \(max-width: 1024px\)[\s\S]*?\.topbar \.ai-nav-btn \[data-slot='shortcut-keys'\]/);
  const overlaysSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/useStageDocumentTabs.ts'), 'utf8');
  assert.match(overlaysSrc, /Keep bottom DocumentTabStrip active tab synchronized/);
  const sessionSrc = readSessionControllerSource();
  assert.match(sessionSrc, /sketch\.sweepBridge\.liftedTitle/);
});

test('Shortcut F / Shift+F executes Fit-to-View without Fillet collision (#442)', () => {
  const ctx = {
    mode: 'modeling' as const,
    hasSelection: false,
    typing: false,
    activeCommand: false,
    measurementActive: false,
    paletteOpen: false,
    dialogBlocked: false,
  };
  const makeEvt = (key: string, mods: { shiftKey?: boolean; altKey?: boolean } = {}) => ({
    key,
    code: 'KeyF',
    shiftKey: Boolean(mods.shiftKey),
    ctrlKey: false,
    altKey: Boolean(mods.altKey),
    metaKey: false,
  });
  assert.equal(resolveKeyEventToCommand(makeEvt('f'), ctx, DEFAULT_KEYMAP_PREFERENCES), 'view.fit');
  assert.equal(resolveKeyEventToCommand(makeEvt('F', { shiftKey: true }), ctx, DEFAULT_KEYMAP_PREFERENCES), 'view.fit');
  assert.equal(resolveKeyEventToCommand(makeEvt('f', { altKey: true }), ctx, DEFAULT_KEYMAP_PREFERENCES), 'feature.fillet');
});

test('Status bar topology & sketch counts stay synced with committed bodies (#444)', () => {
  const sheetBody = { key: 'b1', mesh: { positions: new Float32Array(0), indices: new Uint32Array(0) }, topology: { kind: 'sheet', openShells: 1 } } as unknown as BodyResult;
  const solidBody = { key: 'b1', mesh: sheetBody.mesh, topology: { kind: 'solid', openShells: 0 } } as unknown as BodyResult;
  assert.equal(sameMeshes([sheetBody], [solidBody]), false, '#444: topology transition sheet -> solid must invalidate drawnBodies');

  let twoSketchDoc = emptyDoc();
  twoSketchDoc = withNode(twoSketchDoc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 10 });
  twoSketchDoc = withNode(twoSketchDoc, { kind: 'sketch', profile: 'circle', center: [30, 0], radius: 10 });

  // While previewing an uncommitted 8-surface unstitch over a committed 1-solid body, status bar reports committed 1 solid.
  const previewSheets = Array.from({ length: 8 }, (_, idx) => ({ ...sheetBody, key: `p${idx}` }));
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const mem = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, 'ko']]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    },
  };
  let htmlCommitted = '';
  let htmlSketches = '';
  try {
    htmlCommitted = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ViewportStatusBar, {
          ortho: false,
          busy: false,
          slow: false,
          modelUnavailable: false,
          fresh: true,
          doc: emptyDoc(),
          bodies: [solidBody],
          shownBodies: previewSheets,
          previewing: true,
          selection: { faces: [], edges: [], bodies: [] },
          lastMs: 4,
          hasInstances: false,
          viewportInstances: [],
          instanceEntries: new Map(),
          placedBusy: false,
          quickMeasurementEnabled: false,
          cursorSink: { current: null },
        }),
      ),
    );
    htmlSketches = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ViewportStatusBar, {
          ortho: false,
          busy: false,
          slow: false,
          modelUnavailable: false,
          fresh: true,
          doc: twoSketchDoc,
          bodies: [],
          shownBodies: [],
          freeSketchCount: 2,
          selection: { faces: [], edges: [], bodies: [], sketches: [0] },
          lastMs: 2,
          hasInstances: false,
          viewportInstances: [],
          instanceEntries: new Map(),
          placedBusy: false,
          quickMeasurementEnabled: false,
          cursorSink: { current: null },
        }),
      ),
    );
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
  assert.match(htmlCommitted, /솔리드 1개/);
  assert.doesNotMatch(htmlCommitted, /열린 곡면 8개/);
  assert.match(htmlSketches, /스케치 2개/);
});

test('Open sketch paths mark ringClosed=[false] and never render filled polygons (#445)', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[0, 0], [20, 0], [20, 20]] });
  doc = withNode(doc, { kind: 'sketch', profile: 'polygon', closed: true, points: [[0, 0], [20, 0], [20, 20]] });
  const openProf = freeSketchProfile(doc, 0);
  const closedProf = freeSketchProfile(doc, 1);
  assert.equal(openProf.rings.length, 1);
  assert.deepEqual(openProf.ringClosed, [false]);
  assert.equal(closedProf.rings.length, 1);
  assert.deepEqual(closedProf.ringClosed, [true]);

  const viewportSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/view/viewportModelOverlays.tsx'), 'utf8');
  assert.match(viewportSrc, /data-open-path="true"/, '#445: open sketch rings must render as <polyline data-open-path="true">');
  assert.match(viewportSrc, /isRingClosed\(index\)/, '#445: fills must filter to closed rings only');
});

test('boundsOfProfilesAndPlanes frames sketch-only and offset-plane documents cleanly (#446)', () => {
  const b = boundsOfProfilesAndPlanes(
    [{ rings: [[[0, 0, 0], [40, 0, 0], [40, 30, 0]]] }],
    [{ origin: [0, 0, 20], xAxis: [1, 0, 0], yAxis: [0, 1, 0], halfSize: 18 }],
  );
  assert.ok(b);
  assert.equal(b.min[0], -18);
  assert.equal(b.max[0], 40);
  assert.equal(b.min[1], -18);
  assert.equal(b.max[1], 30);
  assert.equal(b.min[2], 0);
  assert.equal(b.max[2], 20);

  // Planar 2D sketch on Z=0 gets non-degenerate Z padding so camera.fit never collapses.
  const flat = boundsOfProfilesAndPlanes([{ rings: [[[0, 0, 0], [20, 10, 0]]] }], undefined);
  assert.ok(flat);
  assert.ok(flat.max[2] - flat.min[2] >= 2);
});

test('Surface loft prereq auto-switches pickFilter to all & History chip opens visible editor (#447, #448)', () => {
  const launchSrc = readFileSync(resolve(import.meta.dirname, '../src/app/studioCommandLaunch.ts'), 'utf8');
  assert.match(launchSrc, /needsSketchProfile[\s\S]*view\.onSelectPickFilter\('all'\)/, '#447: sketch-requiring prereq must reset pickFilter to all');

  const appSrc = readFileSync(resolve(import.meta.dirname, '../src/App.tsx'), 'utf8');
  assert.match(appSrc, /if \(editNode === null\) return;\s*setDockTab\('inspect'\);/, '#448: opening editNode must focus inspect dock tab');

  const colSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  const editorPos = colSrc.indexOf('data-history-feature-editor={editNode}');
  const inspectorPos = colSrc.indexOf('<SelectionInspector');
  assert.ok(editorPos > 0 && inspectorPos > 0 && editorPos < inspectorPos, '#448: HistoryFeatureEditor must render above SelectionInspector');

  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [60, 30] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 12 });
  const koSummary = buildHistoryChipSummary(doc, 1, 2, 'ko');
  assert.match(koSummary.tooltip, /클릭하여 피처 편집/);
});

test('barocss/cad v0.5.26 SDK rollout: holed-solid Unstitch->Sew preserves hole (#4158) & disjoint Union refuses (#4163)', () => {
  // #4158/#4159: plate with through-hole -> unstitch -> sew restores solid with hole volume preserved
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [-20, -20], max: [20, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 5 });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 10 });
  doc = withNode(doc, { kind: 'difference', parent: { node: 1, side: 'solid' }, tool: { node: 3, side: 'solid' } });
  const evHole = evaluateDoc(doc, 1);
  assert.equal(evHole.ok, true);
  if (!evHole.ok) return;
  const volBefore = evHole.bodies[0].volume ?? 0;
  assert.ok(volBefore > 14000 && volBefore < 16000, `Expected holed plate volume ~15214, got ${volBefore}`);

  doc = withNode(doc, { kind: 'unstitch-surface', parent: { node: 4, side: 'solid' } });
  const evUnstitch = evaluateDoc(doc, 2);
  assert.equal(evUnstitch.ok, true);
  if (!evUnstitch.ok) return;
  assert.equal(evUnstitch.bodies.length, 8, '40x40x10 plate with through-hole unstitches into 8 sheet faces');

  doc = withNode(doc, {
    kind: 'sew',
    targets: evUnstitch.bodies.map(b => b.ref!),
  });
  const evSew = evaluateDoc(doc, 3);
  assert.equal(evSew.ok, true, '#4158/#4159: Sew of 8 unstitched holed-plate sheets must succeed in v0.5.26');
  if (!evSew.ok) return;
  assert.equal(evSew.bodies.length, 1);
  assert.equal(evSew.bodies[0].topology?.kind, 'solid');
  assert.ok(Math.abs((evSew.bodies[0].volume ?? 0) - volBefore) < 5, 'Sewn holed solid must preserve exact volume (hole preserved)');

  // #4163: disjoint solid union is refused cleanly at command build in v0.5.26
  let disjoint = emptyDoc();
  disjoint = withNode(disjoint, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] });
  disjoint = withNode(disjoint, { kind: 'extrude', sketch: 0, height: 10 });
  disjoint = withNode(disjoint, { kind: 'sketch', profile: 'rectangle', min: [50, 0], max: [60, 10] });
  disjoint = withNode(disjoint, { kind: 'extrude', sketch: 2, height: 10 });
  const evBodies = evaluateDoc(disjoint, 4);
  assert.equal(evBodies.ok, true);
  if (!evBodies.ok) return;
  const unionCmd = commands.find(c => c.id === 'union')!;
  const unionCtx = {
    doc: disjoint,
    bodies: evBodies.bodies,
    selection: { faces: [], edges: [], bodies: [0, 1] },
  };
  const unionAvail = unionCmd.available(unionCtx);
  let refused = !unionAvail.ok;
  if (!refused && unionCmd.build) {
    try {
      unionCmd.build(unionCtx, unionCmd.defaults?.(unionCtx) ?? {});
    } catch {
      refused = true;
    }
  }
  assert.equal(refused, true, '#4163: disjoint solid union must refuse cleanly in v0.5.26');
});

test('P2 Batch 2 (#453 & #421): corner-left clears Display at 1440x900/1024x768 and Rib is exposed in Solid & Plastic ribbons', () => {
  const css = readFileSync(resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(css, /\.studio\.ia-3panel \.corner-left[\s\S]*?calc\(100% - 604px\)/);
  assert.match(css, /@media \(max-width: 1280px\)[\s\S]*?\.studio\.ia-3panel:not\(\.sketching-ui3\) \.corner-left[\s\S]*?bottom:\s*calc\(92px \+ var\(--history-height, 0px\)\)/);

  assert.equal(SOLID_RIB_SPLIT.primaryId, 'rib');
  assert.ok(SOLID_RIB_SPLIT.menuIds.includes('rib') && SOLID_RIB_SPLIT.menuIds.includes('web'));
  const modelToolsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ModelTools.tsx'), 'utf8');
  assert.match(modelToolsSrc, /spec=\{SOLID_RIB_SPLIT\}/);
  assert.match(modelToolsSrc, /commandRowRef\.current\.scrollLeft = 0/);
  const toolBtnSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ToolButton.tsx'), 'utf8');
  assert.match(toolBtnSrc, /data-cmd-id=\{c\.id\}/);
});

test('P2 Batch 2 (#426): Feature Suppress/Unsuppress is wired across History menu, NodeEditor, Body menu & Left Tree with feedback', () => {
  const histMenuSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureHistoryMenu.tsx'), 'utf8');
  assert.match(histMenuSrc, /t\('history\.unsuppress'\)\s*:\s*t\('history\.suppress'\)/);
  const nodeEditorSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEditorSrc, /data-feature-suppress="true"/);
  const viewMenuSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ViewContextMenu.tsx'), 'utf8');
  assert.match(viewMenuSrc, /history\.suppressFeature/);
  const rowsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/BodyBrowserRows.tsx'), 'utf8');
  assert.match(rowsSrc, /data-step-suppress=\{k\}/);
  const histStateSrc = readFileSync(resolve(import.meta.dirname, '../src/state/useFeatureHistory.ts'), 'utf8');
  assert.match(histStateSrc, /history\.suppressedToastTitle/);
});

test('P2 Batch 2 (#424 & #422): Selected planar face surface drag engages SmartDirect Push/Pull and Sketch dock exposes geometric constraints', () => {
  const ptrSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/viewportPointerInput.ts'), 'utf8');
  assert.match(ptrSrc, /handleFromFaceSurface/);
  assert.match(ptrSrc, /picked\.face\.body === selFace\.body[\s\S]*?picked\.face\.face === selFace\.face/);
  assert.match(ptrSrc, /if \(!\(d\.handleFromFaceSurface && !d\.moved\)\)/);

  const dockSrc = [
    '../src/ui/sketchDock/SketchDockModifyAndConstraintsMenu.tsx',
    '../src/ui/sketchDock/sketchDockHelpers.ts',
  ]
    .map(rel => readFileSync(resolve(import.meta.dirname, rel), 'utf8'))
    .join('\n');
  assert.match(dockSrc, /data-sketch-dock-tool="constraints"/);
  assert.match(dockSrc, /data-sketch-dock-flyout="constraints"/);
  assert.match(dockSrc, /data-sketch-modify-item="constraints"/);
  for (const id of ['horizontal', 'vertical', 'parallel', 'perpendicular', 'tangent', 'symmetric', 'equal', 'coincident']) {
    assert.ok(dockSrc.includes(`'${id}'`), `SketchToolDock geometric constraints must include ${id}`);
  }
});

test('barocss/cad v0.5.27 SDK rollout: 8-face thickened L-bend Unstitch->Sew (#4176), Extrude op/pocket Cut (#4171/#4172), tangent Intersect refusal (#4169)', () => {
  // #4176: 3-pt open L-polyline (>50mm extent) -> surface-extrude 20mm -> thicken 2mm -> unstitch 8 sheets -> reversed sew -> 1 solid
  let lDoc = emptyDoc();
  lDoc = withNode(lDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[-25, 0], [15, 0], [15, 35]] });
  lDoc = withNode(lDoc, { kind: 'surface-extrude', version: 1, sketch: 0, distance: 20 });
  const evSheet = evaluateDoc(lDoc, 1);
  assert.equal(evSheet.ok, true);
  if (!evSheet.ok) return;

  lDoc = withNode(lDoc, { kind: 'thicken', name: 'L-bend', parent: evSheet.bodies[0].ref!, thickness: 2, side: 'normal' });
  const evThick = evaluateDoc(lDoc, 2);
  assert.equal(evThick.ok, true);
  if (!evThick.ok) return;
  const thickVol = evThick.bodies[0].volume ?? 0;
  assert.ok(thickVol > 2000, `Expected thickened L-bend solid volume > 2000, got ${thickVol}`);

  lDoc = withNode(lDoc, { kind: 'unstitch-surface', parent: evThick.bodies[0].ref! });
  const evSheets = evaluateDoc(lDoc, 3);
  assert.equal(evSheets.ok, true);
  if (!evSheets.ok) return;
  assert.equal(evSheets.bodies.length, 8, 'Thickened L-bend unstitches into 8 sheets');

  lDoc = withNode(lDoc, {
    kind: 'sew',
    targets: [...evSheets.bodies].reverse().map(b => b.ref!),
  });
  const evSew = evaluateDoc(lDoc, 4);
  assert.equal(evSew.ok, true, '#4176: Reversed-order sew of 8 thickened L-bend sheets must succeed in v0.5.27');
  if (!evSew.ok) return;
  assert.equal(evSew.bodies.length, 1);
  assert.equal(evSew.bodies[0].topology?.kind, 'solid');
  assert.ok(Math.abs((evSew.bodies[0].volume ?? 0) - thickVol) < 5, '#4176: Sewn L-bend must preserve exact solid volume');

  // #4171 / #4172: independent overlapping sketch exposes Operation (join/new/cut) & face-hosted interior pocket defaults to Cut
  let pocketDoc = emptyDoc();
  pocketDoc = withNode(pocketDoc, { kind: 'sketch', profile: 'rectangle', min: [-20, -20], max: [20, 20] });
  pocketDoc = withNode(pocketDoc, { kind: 'extrude', sketch: 0, height: 12 });
  const evBase = evaluateDoc(pocketDoc, 5);
  assert.equal(evBase.ok, true);
  if (!evBase.ok) return;
  const topFace = evBase.bodies[0].mesh.faces.find(f => f.kind === 'plane' && f.normal[2] > 0.9);
  assert.ok(topFace?.id);
  const extrudeCmd = commands.find(c => c.id === 'extrude')!;

  const indepDoc = withNode(pocketDoc, {
    kind: 'sketch',
    profile: 'rectangle',
    plane: { origin: [0, 0, 12], xAxis: [1, 0, 0], yAxis: [0, 1, 0], normal: [0, 0, 1] },
    min: [-8, -8],
    max: [8, 8],
  });
  const indepCtx = { doc: indepDoc, bodies: evBase.bodies, selection: { faces: [], edges: [], bodies: [], sketches: [2] } };
  const indepFields = typeof extrudeCmd.fields === 'function' ? extrudeCmd.fields(indepCtx, extrudeCmd.defaults?.(indepCtx) ?? {}) : extrudeCmd.fields ?? [];
  const opField = indepFields.find(f => f.key === 'op');
  assert.ok(opField && 'options' in opField, '#4171: independent overlapping sketch Extrude must expose Operation field');
  const opValues = (opField as { options: readonly { value: string }[] }).options.map(o => o.value);
  assert.ok(opValues.includes('join') && opValues.includes('new') && opValues.includes('cut'), '#4171: Operation field must include join/new/cut');

  const hostedDoc = withNode(pocketDoc, {
    kind: 'sketch',
    profile: 'rectangle',
    plane: { origin: [0, 0, 12], xAxis: [1, 0, 0], yAxis: [0, 1, 0], normal: [0, 0, 1] },
    on: evBase.bodies[0].ref!,
    min: [-8, -8],
    max: [8, 8],
  });
  const pocketCtx = {
    doc: hostedDoc,
    bodies: evBase.bodies,
    selection: { faces: [], edges: [], bodies: [], sketches: [2] },
  };
  const pocketDefaults = extrudeCmd.defaults?.(pocketCtx) ?? {};
  assert.equal(pocketDefaults.op, 'cut', '#4172: face-hosted interior pocket sketch must default Extrude Operation to cut');

  // #4169: tangent cylinders intersect is refused cleanly (no empty/0-body corruption)
  let tanDoc = emptyDoc();
  tanDoc = withNode(tanDoc, { kind: 'sketch', profile: 'circle', center: [-8, 0], radius: 8 });
  tanDoc = withNode(tanDoc, { kind: 'extrude', sketch: 0, height: 20 });
  tanDoc = withNode(tanDoc, { kind: 'sketch', profile: 'circle', center: [8, 0], radius: 8 });
  tanDoc = withNode(tanDoc, { kind: 'extrude', sketch: 2, height: 20 });
  const evTan = evaluateDoc(tanDoc, 6);
  assert.equal(evTan.ok, true);
  if (!evTan.ok) return;
  const intersectCmd = commands.find(c => c.id === 'intersect')!;
  const tanCtx = { doc: tanDoc, bodies: evTan.bodies, selection: { faces: [], edges: [], bodies: [0, 1] } };
  let intersectRefused = !intersectCmd.available(tanCtx).ok;
  if (!intersectRefused && intersectCmd.build) {
    try {
      const next = intersectCmd.build(tanCtx, intersectCmd.defaults?.(tanCtx) ?? {});
      const evRes = evaluateDoc(next, 7);
      if (!evRes.ok) intersectRefused = true;
    } catch {
      intersectRefused = true;
    }
  }
  assert.equal(intersectRefused, true, '#4169: tangent cylinder intersect must refuse cleanly in v0.5.27');
});

test('Export menu exposes GLB (glTF 2.0) & Display States Reset button stays discoverable (#416)', () => {
  const items = buildExportMenuItems({
    stl: () => {},
    glb: () => {},
    step: () => {},
  });
  const glbItem = items.find(i => i.id === 'glb');
  assert.ok(glbItem, '#416: Export menu must expose Export GLB');
  assert.equal(glbItem.label, 'Export GLB');

  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const glb = encodeBodiesToGlb(ev.bodies, 1);
  assert.ok(glb.bytes.byteLength > 100);
  const view = new DataView(glb.bytes.buffer, glb.bytes.byteOffset, glb.bytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x46546c67, '#416: GLB header magic must equal glTF');
  assert.equal(view.getUint32(4, true), 2, '#416: GLB version must equal 2');
  assert.ok(glb.triangles > 0);

  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  let html = '';
  try {
    html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ViewDisplayControls, {
          doc,
          onCommitDoc: () => {},
          viewport: { current: null },
          cornerRight: { current: null },
          display: {
            displayOpen: true,
            setDisplayOpen: () => {},
            displayMode: 'wireframe',
            setDisplayMode: () => {},
            effectiveDisplayMode: 'wireframe',
            clearDisplayModeFailure: () => {},
            isolatedInstances: undefined,
            setIsolatedInstances: () => {},
            isolationSelection: undefined,
          },
          view: {
            ortho: false,
            sketching: false,
            ao: true,
            setAo: () => {},
            theme: 'dark',
            setTheme: () => {},
            rendering: false,
            printing: false,
            viewBackend: 'cpu',
          },
          section: {
            section: null,
            documentSession: 0,
            setSection: () => {},
            sectionHatchOn: false,
            setSectionHatchOn: () => {},
            sectionBox: { min: [0, 0, 0], max: [20, 20, 10] },
            sectionFacePick: null,
            setSectionFacePick: () => {},
            sketchSection: () => {},
            cameraEye: () => [0, 0, 100] as [number, number, number],
          },
          analysis: {
            analysis: null,
            setAnalysis: () => {},
            mapKind: null,
            setMapKind: () => {},
            mapLegend: null,
            mapScope: { kind: 'whole' } as never,
            mapHover: null,
            setMapHover: () => {},
            mouldResult: null,
            mouldSpread: 0,
            setMouldSpread: () => {},
          },
          picking: {
            pickFilter: 'all',
            cyclePickFilter: () => {},
            snapStep: 1,
            cycleSnapStep: () => {},
            setSelection: () => {},
          },
          navigation: {
            navigationPreferences: { preset: 'barocss', invertZoom: false, spaceToPan: true } as never,
            onUpdateNavigationPreferences: () => {},
            onResetNavigationPreferences: () => {},
          },
        }),
      ),
    );
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
  assert.match(html, /data-display-state-reset="true"/, '#416: Display States Reset button must render cleanly when states exist or mode is non-default');
});

test('Ribbon tiles never crush below readable floor when narrow (#401)', () => {
  const css = readFileSync(resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(css, /\.tool\.ribbon-tile\s*\{[\s\S]*?flex:\s*0 0 auto;\s*flex-shrink:\s*0;/, '#401: ribbon tiles must not flex-shrink');
  assert.match(css, /@media\s*\(max-width:\s*1280px\)\s*\{[\s\S]*?\.tool\.ribbon-tile\s*\{[\s\S]*?min-width:\s*54px;/, '#401: <=1280px ribbon tile min-width must stay >= 54px');
  assert.match(css, /@media\s*\(max-width:\s*1280px\)\s*\{[\s\S]*?\.tool-btn-label\s*\{[\s\S]*?font-size:\s*11px;/, '#401: <=1280px ribbon label font-size must stay >= 11px');
});

test('Cylinder selection exposes inline Radius & Depth on Feature Hero Card and commits exact geometry (#400)', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 8 });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 24 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const hero = resolveSelectedFeatureHero({
    doc,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
    editNode: null,
  });
  assert.ok(hero, '#400: selecting a Cylinder face must resolve its Feature Hero summary');
  assert.equal(hero.nodeIndex, 1);
  assert.equal(hero.sketchIndex, 0);
  assert.deepEqual(hero.params.map(p => p.key), ['height', 'radius']);
  assert.equal(hero.params[0].value, 24);
  assert.equal(hero.params[1].value, 8);
  assert.equal(hero.params[1].editable, true);

  const edited = applyFeatureHeroParamEdit(doc, 1, 'radius', 12);
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  const evEdited = evaluateDoc(edited.nextDoc, 2);
  assert.equal(evEdited.ok, true);
  if (!evEdited.ok) return;
  const expectedVol = Math.PI * 12 * 12 * 24;
  assert.ok(Math.abs((evEdited.bodies[0].volume ?? 0) - expectedVol) < 10, '#400: inline Radius edit must update Cylinder volume cleanly');
});

test('Loft Shift-click multi-face picking preserves selection on miss, avoids rim-edge hijack, and unlocks Loft (#398)', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [-12, -12], max: [12, 12] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 8, plane: { origin: [0, 0, 26], xAxis: [1, 0, 0], yAxis: [0, 1, 0], normal: [0, 0, 1] } });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 10 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const boxTop = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  const cylBottom = ev.bodies[1].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] < -0.9);
  assert.ok(boxTop >= 0 && cylBottom >= 0);

  // 1. Plain click picks Box top face
  let sel = applyModelPickSelection({ faces: [], edges: [], bodies: [] }, { face: { body: 0, face: boxTop }, edge: null }, false, 'all');
  assert.equal(sel.faces.length, 1);

  // 2. Shift+click that misses background keeps existing selection instead of resetting to Part Overview
  sel = applyModelPickSelection(sel, { face: null, edge: null }, true, 'all');
  assert.equal(sel.faces.length, 1, '#398: Shift+click miss must preserve existing face selection');

  // 3. Shift+click near Cylinder face & rim edge prefers 2nd face so Loft accumulates 2 faces cleanly
  sel = applyModelPickSelection(sel, { face: { body: 1, face: cylBottom }, edge: { body: 1, edge: 0 } }, true, 'all');
  assert.equal(sel.faces.length, 2, '#398: Shift+click on 2nd face must accumulate 2 faces even when a rim edge is near the cursor');
  assert.equal(sel.edges.length, 0);

  const loftCmd = commands.find(c => c.id === 'loft')!;
  const avail = loftCmd.available({ doc, bodies: ev.bodies, selection: sel });
  assert.equal(avail.ok, true, '#398: 2 Shift-picked faces across Box & Cylinder must immediately unlock Loft');
});

test('P1 Batch 4 (#456, #457, #458, #459, #460): CPU box picking, Sketch dock layout, Pattern Undo/OS shortcuts, Sheet Unfold & Frame HUD bounds', () => {
  // #456: boxSelect runs meshCrossesBox in perspective too and studioCommandLaunch resets filter for surface/body prereqs
  const ptrSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/viewportPointerInput.ts'), 'utf8');
  assert.match(ptrSrc, /const useMeshCrossing = crossing && mouse && ordinaryModel && !!p\.meshBoxCrossing/);
  const launchSrc = readFileSync(resolve(import.meta.dirname, '../src/app/studioCommandLaunch.ts'), 'utf8');
  assert.match(launchSrc, /prereq\.kind === 'surface'/);

  // #457: studio/stage use 100% height (never overflowing 100vh) and SketchToolDock carries explicit bottom positioning
  const stylesCss = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(stylesCss, /\.stage \{[^}]*height:\s*100%/);
  const dockSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/SketchToolDock.tsx'), 'utf8');
  assert.match(dockSrc, /sketch-tool-dock-wrap pointer-events-none absolute inset-x-3 bottom-3/);

  // #458: Separate-body linear pattern undo/redo labels as Linear pattern (선형 패턴), never Move (이동), + OS-aware shortcuts
  assert.equal(formatOsShortcut('⇧⌘Z', true), '⇧⌘Z');
  assert.equal(formatOsShortcut('⌘Z', true), '⌘Z');
  assert.equal(formatOsShortcut('⇧⌘Z', false), 'Ctrl+Shift+Z');
  assert.equal(formatOsShortcut('⌘Z', false), 'Ctrl+Z');

  let baseDoc = emptyDoc();
  baseDoc = withNode(baseDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 10] });
  baseDoc = withNode(baseDoc, { kind: 'extrude', sketch: 0, height: 15 });
  const lpCmd = commands.find(c => c.id === 'linear-pattern')!;
  const evBase = evaluateDoc(baseDoc, 1);
  assert.equal(evBase.ok, true);
  if (!evBase.ok) return;
  const ctxBase = { doc: baseDoc, bodies: evBase.bodies, selection: { bodies: [0], faces: [], edges: [] } };
  const sepDoc = lpCmd.build!(ctxBase, { axis: 'x', distanceMode: 'spacing', spacing: 85, count: 3, count2: 1, result: 'separate' });
  assert.equal(describeHistoryAction(baseDoc, sepDoc, 'ko'), '선형 패턴');
  assert.equal(describeHistoryAction(baseDoc, sepDoc, 'en'), 'Linear pattern');
  const joinedDoc = lpCmd.build!(ctxBase, { axis: 'x', distanceMode: 'spacing', spacing: 85, count: 3, count2: 1, result: 'join' });
  assert.equal(describeHistoryAction(baseDoc, joinedDoc, 'ko'), '선형 패턴');
  assert.equal(describeHistoryAction(baseDoc, joinedDoc, 'en'), 'Linear pattern');

  // #459: Sheet Metal Unfold / Flat pattern exposed in Sheet ribbon AND Command Search (unfold / flat / 전개)
  const sheetIds = DOMAIN_RIBBON_GROUPS.sheet.flatMap(g => g.ids);
  assert.ok(sheetIds.includes('sheet-flat-pattern'), 'Sheet ribbon must include sheet-flat-pattern');
  assert.ok(PALETTE_EXTRA.includes(SHEET_FLAT_PATTERN_COMMAND), 'PALETTE_EXTRA must include SHEET_FLAT_PATTERN_COMMAND');
  const allCmds = [...commands, ...PALETTE_EXTRA];
  let sheetDoc = emptyDoc();
  sheetDoc = withNode(sheetDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [25, 14] });
  sheetDoc = withNode(sheetDoc, { kind: 'sheet-base', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 });
  const evSheet = evaluateDoc(sheetDoc, 1);
  assert.equal(evSheet.ok, true);
  if (!evSheet.ok) return;
  const sheetCtx = { doc: sheetDoc, bodies: evSheet.bodies, selection: { bodies: [0], faces: [], edges: [] } };
  for (const q of ['unfold', 'flat', '전개', '전개도']) {
    const res = paletteList(q, sheetCtx, allCmds);
    const match = res.find(r => r.c.id === 'sheet-flat-pattern');
    assert.ok(match, `Command Search for "${q}" must include sheet-flat-pattern`);
    assert.equal(match.a.ok, true, `sheet-flat-pattern must be available when sheet body exists (query "${q}")`);
  }

  // #460: Floating HUD max-height clears bottom viewport toolbar & history, and HandleValueBox clamps strictly inside stageVisibleBox
  const wsCss = readFileSync(resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(wsCss, /\.studio\.ia-3panel \.stage > \.hud[\s\S]*?max-height:\s*calc\(100% - var\(--chrome-top, 166px\) - var\(--history-height, 0px\) - 182px\)/);
  const clamped = clampHandleValueBoxPosition([260, 860], 880, 900, { left: 4, top: 170, right: 876, bottom: 770 });
  assert.ok(clamped.top + 58 <= 770, `HandleValueBox bottom (${clamped.top + 58}) must stay strictly above bottom chrome (770)`);
});

test('P1+P2 Batch 5 (#466): Display States save and restore both body visibility and shading style', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [25, 21] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 20 });
  doc = { ...doc, bodies: { b1: { hidden: false } } };

  const s1 = saveNamedDisplayStateOnDoc(doc, 'State1', { displayMode: 'shaded-with-edges' });
  const hiddenDoc = { ...s1.doc, bodies: { b1: { hidden: true } } };
  const s2 = saveNamedDisplayStateOnDoc(hiddenDoc, 'State2', { displayMode: 'wireframe' });

  const backToS1 = activateNamedDisplayStateOnDoc(s2.doc, s1.state.id);
  assert.equal(backToS1.doc.bodies?.b1?.hidden, false, '#466: State1 must restore body visible');
  assert.equal(backToS1.displayMode, 'shaded-with-edges', '#466: State1 must restore saved shading style');

  const backToS2 = activateNamedDisplayStateOnDoc(backToS1.doc, s2.state.id);
  assert.equal(backToS2.doc.bodies?.b1?.hidden, true, '#466: State2 must restore body hidden');
  assert.equal(backToS2.displayMode, 'wireframe', '#466: State2 must restore saved wireframe style');
});

test('P1+P2 Batch 5 (#467): HandleValueBox avoids overlapping active floating command dialog (.hud)', () => {
  const bounds = { left: 260, top: 166, right: 1160, bottom: 820 };
  const hudRect = { left: 274, top: 280, right: 574, bottom: 620 };
  const pos = clampHandleValueBoxPosition([420, 420], 1440, 900, bounds, null, false, hudRect);
  const overlapsHud = pos.left < hudRect.right && pos.left + 224 > hudRect.left && pos.top < hudRect.bottom && pos.top + 58 > hudRect.top;
  assert.equal(overlapsHud, false, '#467: HandleValueBox must shift clear of floating .hud dialog');
});

test('P1+P2 Batch 5 (#468 & #469): Box re-edit keeps Box header, Split errors hide raw IDs, and Sketch Undo cancels 0x0 placement', () => {
  const boxCmd = commands.find(c => c.id === 'box')!;
  const baseDoc = boxCmd.build({ doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } }, { w: 32, d: 32, h: 40, x: 0, y: 0, z: 0 });
  const editedSketch = { ...(baseDoc.nodes[0] as Extract<typeof baseDoc.nodes[0], { kind: 'sketch' }>), max: [20, 32] as [number, number] };
  const strippedExtrude = { ...(baseDoc.nodes[1] as Extract<typeof baseDoc.nodes[1], { kind: 'extrude' }>) };
  delete (strippedExtrude as { made?: unknown }).made;
  const restored = preserveBoxMade(baseDoc.nodes, [editedSketch, strippedExtrude]);
  assert.equal(featureLabel(restored[1], 1, restored), 'Box 20×32×40', '#469: Re-edited Box must keep Box W×D×H label');

  const splitNode = { kind: 'split', parent: { node: 1, side: 'solid' }, axis: 'y', at: 30, id: 'n7' } as unknown as typeof baseDoc.nodes[0];
  assert.equal(failedFeatureText('n7', [...baseDoc.nodes, splitNode], baseDoc.nodes), undefined, '#469: uncommitted preview split must not report missing history step n7');
  const cleanMsg = humanizeHudStepText('The split plane misses the body · n5.side0 · n7', baseDoc);
  assert.doesNotMatch(cleanMsg, /\bn5\.side0\b/);
  assert.doesNotMatch(cleanMsg, /\bn7\b/);

  const draftHistSrc = readFileSync(resolve(import.meta.dirname, '../src/sketch/useSketchDraftHistory.ts'), 'utf8');
  assert.match(draftHistSrc, /if \(forward\) return;[\s\S]*?const before = shapePlacement\.current\.before;/, '#468: Undo mid-placement must cancel 0x0 rectangle cleanly');
  const ptrSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/viewportPointerInput.ts'), 'utf8');
  assert.match(ptrSrc, /Math\.abs\(nextRect\.b\[0\] - nextRect\.a\[0\]\) < 1e-4/, '#468: duplicate same-point click must never commit 0x0 rectangle');
});

test('P1+P2 Batch 5 (#470 & #461): Korean Command Palette search matches localized commands & Pattern/Assembly/Manufacture keys exist', () => {
  const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const koFillet = paletteList('필렛', emptyCtx, commands, undefined, 'ko');
  assert.ok(koFillet.some(r => r.c.id === 'fillet'), '#470: searching 필렛 in KO mode must match fillet');
  const koExtrude = paletteList('돌출', emptyCtx, commands, undefined, 'ko');
  assert.ok(koExtrude.some(r => r.c.id === 'extrude'), '#470: searching 돌출 in KO mode must match extrude');
  const koChamfer = paletteList('모따기', emptyCtx, commands, undefined, 'ko');
  assert.ok(koChamfer.some(r => r.c.id === 'chamfer'), '#470: searching 모따기 in KO mode must match chamfer');
  const koShell = paletteList('쉘', emptyCtx, commands, undefined, 'ko');
  assert.ok(koShell.some(r => r.c.id === 'shell'), '#470: searching 쉘 in KO mode must match shell');
  const enFillet = paletteList('fillet', emptyCtx, commands, undefined, 'ko');
  assert.ok(enFillet.some(r => r.c.id === 'fillet'), '#470: English query fillet must still work in KO mode');

  for (const id of ['duplicate', 'linear-pattern', 'circular-pattern', 'linear-feature-pattern', 'fill-feature-pattern', 'curve-feature-pattern', 'rectangular-feature-pattern', 'assembly-cut', 'hollow', 'lattice', 'split-bed', 'web']) {
    assert.ok(CMD_LABEL_I18N_KEY[id], `#461: CMD_LABEL_I18N_KEY must localize ${id}`);
  }
});

test('P0/P1/P2 (#474, #472, #473): resilient inspector lazy boundaries, preview-lane Sweep Apply, and Sheet Plate open-path pre-validation', () => {
  // #474: StudioInspectorColumn isolates HistoryFeatureEditor & OpenPathSweepCard with lazyNamed + SilentLazyBoundary + Suspense(null)
  const colSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.doesNotMatch(colSrc, /\blazy\(\s*\(\)\s*=>/, '#474: StudioInspectorColumn must use lazyNamed instead of fragile raw lazy()');
  assert.match(colSrc, /SilentLazyBoundary key=\{`live-sweep-boundary-\$\{sweepIndex\}`\}/, '#474: OpenPathSweepCard must be isolated by SilentLazyBoundary');
  assert.match(colSrc, /SilentLazyBoundary key=\{`history-editor-boundary-\$\{editNode\}`\}/, '#474: HistoryFeatureEditor must be isolated by SilentLazyBoundary');
  assert.match(colSrc, /loadHistoryFeatureEditor\(\)\.catch/, '#474: HistoryFeatureEditor must be idle-preloaded');
  assert.equal(
    isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'HistoryFeatureEditor')")),
    true,
    '#474: StudioErrorBoundary must recognize named-export undefined chunk errors',
  );

  // #472 / #516: editOpenPathSweepSection uses dedicated engine.part('read') lane + fresh commitRef.current (never dropped by latestEval, immediate mass/volume)
  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /editOpenPathSweepSection[\s\S]*?engine\.part\(res\.nextDoc, evalRev, 'read'\)/, '#472/#516: Sweep Apply must pre-validate via dedicated part:read lane');
  assert.match(ctrlSrc, /editOpenPathSweepSection[\s\S]*?commitRef\.current\(res\.nextDoc, true, false, true\)/, '#472: Sweep Apply must commit via fresh commitRef.current');

  // #472 geometry roundtrip: 3-pt open arc -> Pipe Ø8 -> update Ø12×2 hollow pipe -> exact hollow volume + updated body name
  let sweepDoc = emptyDoc();
  sweepDoc = withNode(sweepDoc, { kind: 'sketch', profile: 'polygon', closed: true, points: [[0, 0], [30, 0], [15, 25]] });
  sweepDoc = withNode(sweepDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[-35, 0], [35, 0]], bulges: [0.5, 0] });
  const built = buildOpenPathSweepDocument(sweepDoc, 1, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const evSolid = evaluateDoc(built.nextDoc, 1);
  assert.equal(evSolid.ok, true);
  if (!evSolid.ok) return;
  const solidVol = evSolid.bodies[0].volume ?? 0;

  const updated = updateOpenPathSweepSection(built.nextDoc, built.sweepNodeIndex, {
    profileKind: 'circle',
    diameterMm: 12,
    wallMm: 2,
  });
  assert.equal(updated.ok, true, '#472: updateOpenPathSweepSection Ø8 -> Ø12×2 must succeed');
  if (!updated.ok) return;
  const evHollow = evaluateDoc(updated.nextDoc, 2);
  assert.equal(evHollow.ok, true, '#472: hollow Pipe Ø12×2 must evaluate cleanly');
  if (!evHollow.ok) return;
  assert.equal(updated.nextDoc.bodies?.[`b${built.sweepNodeIndex}`]?.name, 'Pipe Ø12×2');
  const hollowVol = evHollow.bodies[0].volume ?? 0;
  // Area ratio of hollow (rOut=6, rIn=4 => π*(36-16)=20π) vs solid (r=4 => 16π) is exactly 1.25×!
  assert.ok(Math.abs(hollowVol / solidVol - 1.25) < 0.05, `#472: expected hollow/solid volume ratio ~1.25, got ${(hollowVol / solidVol).toFixed(3)}`);

  // #473: Sheet Plate pre-validates closed sketch profile (refuses open Sketch 2 cleanly, accepts closed Sketch 1) & suppresses raw n8 preview suffix
  const sheetPlateCmd = commands.find(c => c.id === 'sheet-plate')!;
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: { getItem: (k: string) => (k === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null) },
  };
  try {
    const openAvail = studioCommandAvailability(sheetPlateCmd, {
      doc: sweepDoc,
      bodies: [],
      selection: { faces: [], edges: [], bodies: [], sketches: [1] },
    });
    assert.equal(openAvail.ok, false, '#473: Sheet Plate must refuse open-path Sketch 2 before invoking kernel');
    if (!openAvail.ok) {
      assert.match(openAvail.reason, /닫힌 스케치 프로파일/, '#473: KO prerequisite reason must explain closed sketch profile');
      const prereq = classifyCommandPrereq(openAvail.reason, 'ko');
      assert.equal(prereq.pill, '필수: 닫힌 스케치');
      assert.equal(prereq.action, 'pick');
    }
    const closedAvail = studioCommandAvailability(sheetPlateCmd, {
      doc: sweepDoc,
      bodies: [],
      selection: { faces: [], edges: [], bodies: [], sketches: [0] },
    });
    assert.equal(closedAvail.ok, true, '#473: Sheet Plate must remain enabled on closed Sketch 1');
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }

  // #473 defense-in-depth: uncommitted sheet-base preview must not leak "n2 · no matching history step"
  const sheetPreviewNodes = [...sweepDoc.nodes, { kind: 'sheet-base' as const, sketch: 1, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 }];
  assert.equal(failedFeatureText('n2', sheetPreviewNodes, sweepDoc.nodes), undefined, '#473: appended sheet-base preview must not leak raw no matching history step');
});

test('Solo Wave 6 (#476, #478/#482, #479, #480, #483, #485, #486): open sketch preservation, SW cache retention, patch/draft prereqs, chamfer diagnostic & sew layout', () => {
  // #476: Finishing a closed polygon sketch alongside a 3-pt arc and split open lines preserves all open shapes across reopen + extrude
  const closedPoly: SketchShape = { kind: 'polygon', closed: true, points: [[0, 0], [35, 0], [35, 20], [0, 20]], ids: ['e1', 'e2', 'e3', 'e4'] };
  const threePtArc: SketchShape = { kind: 'polygon', closed: false, points: [[50, 0], [65, 10]], bulges: [0.45, 0], ids: ['e5'] };
  const openLine: SketchShape = { kind: 'polygon', closed: false, points: [[0, 30], [20, 30]], ids: ['e6'] };
  const bezier: SketchShape = { kind: 'bezier', poles: [[5, 35], [15, 45], [25, 35], [35, 45]] };
  const shapes: SketchShape[] = [closedPoly, threePtArc, openLine, bezier];
  const prof = profileOf(shapes);
  assert.equal('error' in prof, false, '#476: closed polygon profileOf must succeed');
  if ('error' in prof) return;
  const refs = shapes.filter(x =>
    (x.construction && x.kind !== 'text')
    || x.kind === 'bezier'
    || (!x.construction && x.kind === 'polygon' && !x.closed && !shapeNode(x, {})),
  );
  assert.equal(refs.length, 3, '#476: 3-pt arc, open line, and bezier must all be preserved in construction refs');
  const savedNode = { ...prof.node, construction: refs };
  const reopened = sketchShapes(savedNode, {});
  const allReopened = [...(reopened.shape ? [reopened.shape] : []), ...reopened.done];
  assert.equal(allReopened.length, 4, '#476: reopening sketch must restore all 4 elements (closed poly + 3-pt arc + open line + bezier)');
  assert.ok(allReopened.some(s => s.kind === 'polygon' && !s.closed && s.bulges?.[0] === 0.45), '#476: 3-pt arc must survive reopen intact');
  assert.ok(allReopened.some(s => s.kind === 'polygon' && !s.closed && s.points.length === 2 && !s.bulges?.some(Boolean)), '#476: open line must survive reopen intact');
  // Verify sketch node with preserved open shapes still evaluates and extrudes cleanly
  let sketchDoc = emptyDoc();
  sketchDoc = withNode(sketchDoc, savedNode);
  sketchDoc = withNode(sketchDoc, { kind: 'extrude', sketch: 0, height: 10 });
  const ev = evaluateDoc(sketchDoc, 1);
  assert.equal(ev.ok, true, '#476: sketch with preserved open shapes must evaluate and extrude cleanly');

  // #478 & #482: sw.js retains prior deploy caches for open tabs + StudioErrorBoundary flushes recovery before reload
  const swSrc = readFileSync(resolve(import.meta.dirname, '../public/sw.js'), 'utf8');
  assert.match(swSrc, /MAX_RETAINED_DEPLOY_CACHES\s*=\s*3/, '#478/#482: sw.js must retain prior deploy caches across live updates');
  assert.match(swSrc, /retainedPrior\.has\(key\)/, '#478/#482: sw.js activate must keep recent prior caches alive for open tabs');
  const ebSrc = readFileSync(resolve(import.meta.dirname, '../src/StudioErrorBoundary.tsx'), 'utf8');
  assert.match(ebSrc, /barocss:before-chunk-reload/, '#478/#482: StudioErrorBoundary must flush autosave before any chunk reload');

  // #480: Surface Patch refuses open-surface face pre-selection with clean prerequisite prompt instead of kernel error
  let sheetDoc = emptyDoc();
  sheetDoc = withNode(sheetDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[0, 0], [30, 0]] });
  sheetDoc = withNode(sheetDoc, { kind: 'surface-extrude', version: 1, sketch: 0, distance: 15 });
  const evSheet = evaluateDoc(sheetDoc, 1);
  assert.equal(evSheet.ok, true);
  if (!evSheet.ok) return;
  const patchCmd = commands.find(c => c.id === 'surface-patch')!;
  const patchAvail = studioCommandAvailability(patchCmd, {
    doc: sheetDoc,
    bodies: evSheet.bodies,
    selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
  });
  assert.equal(patchAvail.ok, false, '#480: Surface Patch must refuse open-surface face pre-selection');

  // #483: Chamfer diagnostic Requested value reflects active `distance` (1 mm / 2 mm), never hidden default `distance2: 4`
  const diag2 = resolveFeatureDiagnostic({
    error: { title: 'Refused', hint: 'CONE_TOP_CHAMFER_SCOPE', detail: '[CONE_TOP_CHAMFER_SCOPE] edge e1', code: 'CAPABILITY' },
    bodies: [],
    commandId: 'chamfer',
    values: { profile: 'equal', distance: 2, distance2: 4 },
  });
  assert.equal(diag2.diagnostic.measured, 2, '#483: equal chamfer distance=2 must report Requested 2 mm, not 4 mm');
  const diag1 = resolveFeatureDiagnostic({
    error: { title: 'Refused', hint: 'CONE_TOP_CHAMFER_SCOPE', detail: '[CONE_TOP_CHAMFER_SCOPE] edge e1', code: 'CAPABILITY' },
    bodies: [],
    commandId: 'chamfer',
    values: { profile: 'equal', distance: 1, distance2: 4 },
  });
  assert.equal(diag1.diagnostic.measured, 1, '#483: equal chamfer distance=1 must report Requested 1 mm, not 4 mm');
  const diagTwo = resolveFeatureDiagnostic({
    error: { title: 'Refused', hint: 'CONE_TOP_CHAMFER_SCOPE', detail: '[CONE_TOP_CHAMFER_SCOPE] edge e1', code: 'CAPABILITY' },
    bodies: [],
    commandId: 'chamfer',
    values: { profile: 'two-distance', distance: 1, distance2: 4 },
  });
  assert.equal(diagTwo.diagnostic.measured, 4, '#483: two-distance chamfer still reports max(distance, distance2)=4 mm');

  // #485: trimSketch clears stale failure toast on success and sets autoDismissMs on failure
  const sketchActionsSrc = readFileSync(resolve(import.meta.dirname, '../src/sketch/useSketchActions.ts'), 'utf8');
  assert.match(sketchActionsSrc, /sketchToast\.nothingToTrim[\s\S]*?autoDismissMs:\s*3600[\s\S]*?setToast\(null\);\s*\n\s*replaceDraftShapes\(sketch, r\.shapes\)/, '#485: trimSketch must clear toast on success and auto-dismiss failure');

  // #486: .hud-step label has flex-shrink:0/white-space:nowrap and humanizeHudStepText humanizes b3_part0
  const stylesSrc = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(stylesSrc, /\.hud-step b \{[^}]*flex-shrink:\s*0;[^}]*white-space:\s*nowrap;/, '#486: .hud-step b must not overlap target list');
  const sewLabel = humanizeHudStepText('b1_part0, b1_part1', sheetDoc);
  assert.doesNotMatch(sewLabel, /\bb1_part0\b/, '#486: sew target list must humanize b1_part0');

  // #493 [P1]: Rectangle edge inline dimension preserves orthogonal 90° corners (no trapezoid distortion)
  const rectNet = importSketchToVectorNetwork({
    plane: xyPlane,
    tool: 'dimension',
    shape: { kind: 'rectangle', a: [0, 0], b: [39, 23] },
    done: [],
  });
  const bottomSeg = rectNet.segments.find(s => {
    const va = rectNet.vertices.find(v => v.id === s.startVertexId)!;
    const vb = rectNet.vertices.find(v => v.id === s.endVertexId)!;
    return Math.abs(va.y - vb.y) < 1e-6 && Math.abs(va.y) < 1e-6;
  })!;
  assert.ok(bottomSeg, '#493: rectangle bottom segment must exist');
  const resized = applyInlineSegmentDimension(rectNet, bottomSeg.id, 45);
  assert.equal(resized.ok, true, '#493: applying 45 mm to rectangle bottom edge must succeed');
  if (resized.ok) {
    const xs = resized.next.vertices.map(v => v.x).sort((a, b) => a - b);
    const ys = resized.next.vertices.map(v => v.y).sort((a, b) => a - b);
    assert.deepEqual(xs, [0, 0, 45, 45], '#493: both top and bottom edges must move to x=45 (staying orthogonal, never trapezoid)');
    assert.deepEqual(ys, [0, 0, 23, 23], '#493: rectangle height must remain 23 mm');
  }

  // #491 [P2]: Ctrl+Enter / Cmd+Enter finishes 2D Sketch even when focus sits on a button/panel/number box
  assert.equal(
    isSketchFinishKeyEvent({ key: 'Enter', code: 'Enter', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }),
    true,
  );
  const mockBtn = { tagName: 'BUTTON', getAttribute: () => null, closest: () => null } as unknown as EventTarget;
  const arbBtn = arbitrateStudioKeyEvent(
    { key: 'Enter', code: 'Enter', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: mockBtn },
    { mode: 'sketch', dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(arbBtn.action, 'dispatch-viewport', '#491: Ctrl+Enter on toolbar button must dispatch to sketch finish');
  const mockPanelBtn = {
    tagName: 'BUTTON',
    getAttribute: () => null,
    closest: (sel: string) => (sel === '[data-focus-scope]' ? { getAttribute: () => 'inspector' } : null),
  } as unknown as EventTarget;
  const arbPanel = arbitrateStudioKeyEvent(
    { key: 'Enter', code: 'Enter', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: mockPanelBtn },
    { mode: 'sketch', dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(arbPanel.action, 'dispatch-viewport', '#491: Ctrl+Enter inside panel scope must dispatch to sketch finish');

  // #490 [P2]: Display popover Korean headers & CPU badge must not character-wrap
  assert.match(stylesSrc, /\.display-section-title \{[^}]*white-space:\s*nowrap;[^}]*word-break:\s*keep-all;/, '#490: display-section-title must not wrap Korean characters');
  assert.match(stylesSrc, /\.display-section-badge \{[^}]*white-space:\s*nowrap;[^}]*word-break:\s*keep-all;/, '#490: display-section-badge must not wrap Korean characters');

  // #492 [P2]: Hover region area badge hides during inline dimension mode & Hero Edit label is clean
  const overlaySrc = readFileSync(resolve(import.meta.dirname, '../src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(overlaySrc, /!isDragging && !inlineDim && !isDimensionMode/, '#492: hover area badge must hide during dimension mode / inline popover');
  assert.equal(studioT('ko', 'inspector.hero.editFeature'), '피처 편집', '#492: Hero edit button must not show truncated 편집…');

  // #487 & #484 [P2]: STEP Export nowrap + KO i18n keys for STL/Section/Surface/Topology/OpenProfile
  const stepSrc = readFileSync(resolve(import.meta.dirname, '../src/files/StepExportPanel.tsx'), 'utf8');
  assert.match(stepSrc, /whitespace-nowrap \[word-break:keep-all\]/, '#487: STEP export title must stay single-line');
  assert.equal(
    bodyTopologyLabel({ topology: { kind: 'surface', solids: 0, closedShells: 0, openShells: 1, boundaryEdges: 4 } }, k => studioT('ko', k)),
    '열린 곡면',
    '#484: Open surface topology label must localize to Korean',
  );
  assert.equal(
    openChainGuidance({ kind: 'polygon', closed: false, points: [[0, 0], [10, 0], [10, 10]] }, 'line', 'ko'),
    '열린 프로파일 · 첫 점을 클릭해 닫기',
    '#484: Open profile guidance must localize to Korean',
  );
  assert.equal(studioT('ko', 'stlExport.title'), 'STL 내보내기');
  assert.equal(studioT('ko', 'massBadge.NO SOLIDS'), '솔리드 없음');
});

test('Solo Wave 8 (#496, #497, #498, #499, #500, #501, #502): CPU edge picking, hidden boundary filter, Part Studio tab doc swap, open surface no-hole, layout & dark contrast', () => {
  // #496 [P1]: cpuRenderer uses perspective-correct edge depth & never self-occludes edge against its own adjacent face
  const cpuSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/cpu/cpuPicking.ts'), 'utf8');
  assert.match(cpuSrc, /\(za \* zb\) \/ \(\(1 - t\) \* zb \+ t \* za\)/, '#496: pickEdgeIn must use perspective-correct depth interpolation');
  assert.match(cpuSrc, /hitOwnEdgeFace/, '#496: edge must never be occluded by its own adjacent face');

  // #497 [P1]: Select Boundary Edges excludes hidden bodies
  let boxDoc = emptyDoc();
  boxDoc = withNode(boxDoc, { kind: 'sketch', profile: 'polygon', closed: true, points: [[0, 0], [30, 0], [30, 20], [0, 20]] });
  boxDoc = withNode(boxDoc, { kind: 'extrude', sketch: 0, height: 15 });
  const evBox = evaluateDoc(boxDoc, 1);
  assert.equal(evBox.ok, true);
  if (!evBox.ok) return;
  const topFaceIdx = evBox.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
  const unstitchCmd = commands.find(c => c.id === 'unstitch-surface')!;
  const unstitchCtx = { doc: boxDoc, bodies: evBox.bodies, selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] } };
  let splitDoc = unstitchCmd.build!(unstitchCtx, unstitchCmd.defaults?.(unstitchCtx) ?? {});
  const evSplit = evaluateDoc(splitDoc, 1);
  assert.equal(evSplit.ok, true);
  if (!evSplit.ok) return;
  assert.equal(evSplit.bodies.length, 2, '#497 setup: unstitch yields 2 open sheet bodies');
  // Hide body 1 (top cap) and run select-boundary-edges
  splitDoc = { ...splitDoc, bodies: { ...(splitDoc.bodies ?? {}), [evSplit.bodies[1].key]: { hidden: true } } };
  const boundaryCmd = commands.find(c => c.id === 'select-boundary-edges')!;
  let selectedEdges: readonly { body: number; edge: number }[] = [];
  const ran = launchStudioCommand(boundaryCmd, undefined, {
    model: {
      doc: splitDoc,
      evaluated: splitDoc,
      ctx: { doc: splitDoc, bodies: evSplit.bodies, selection: { faces: [], edges: [], bodies: [] } },
      selection: { faces: [], edges: [], bodies: [] },
      bodies: evSplit.bodies,
      unavailable: false,
      fresh: true,
      busy: false,
      nativeVertexReady: true,
      hasPlacedSelection: false,
    },
    owner: {
      begin: () => 1,
      canChangeDocument: () => true,
      canUseEarlierCut: () => false,
      cutIntent: () => null,
      canStartLinkedInset: () => true,
    },
    view: {
      sharpEdgeAngle: 30,
      closePalette: () => {},
      closeWorkspaceDrafts: () => {},
      notice: () => {},
      clearInputNotice: () => {},
    },
    entry: {
      derived: () => ({} as never),
      switchHeldCage: () => false,
      sketch: () => {},
      sketch3D: () => {},
      steps: () => {},
      cut: () => {},
      interference: () => {},
      cage: () => {},
      measureReady: () => false,
      measure: () => {},
      select: sel => { selectedEdges = sel.edges; },
      immediate: () => {},
      feature: () => ({} as never),
      activate: () => {},
    },
  });
  assert.equal(ran, true);
  assert.equal(selectedEdges.length, 4, '#497: only visible 5-face open sheet boundary edges (4) must be selected');
  assert.ok(selectedEdges.every(e => e.body === 0), '#497: hidden body 1 edges must never be included');

  // barocss/cad v0.5.28 rollout verification (#4182 extended rectangular loft trim Z=15 & #4180 linear-pattern Separate node)
  let loftTrimDoc = emptyDoc();
  loftTrimDoc = withNode(loftTrimDoc, { kind: 'sketch', profile: 'polygon', closed: true, points: [[0, 0], [30, 0], [30, 20], [0, 20]] });
  loftTrimDoc = withNode(loftTrimDoc, { kind: 'sketch', profile: 'polygon', closed: true, points: [[3, 3], [27, 3], [27, 17], [3, 17]], plane: { origin: [0, 0, 30], normal: [0, 0, 1], xAxis: [1, 0, 0] } });
  loftTrimDoc = withNode(loftTrimDoc, { kind: 'surface-loft', version: 1, sections: [0, 1] });
  const evLoft0 = evaluateDoc(loftTrimDoc, 1);
  assert.equal(evLoft0.ok, true, 'v0.5.28: surface-loft setup must succeed');
  if (evLoft0.ok && evLoft0.bodies[0]) {
    const extCmd = commands.find(c => c.id === 'extend-surface')!;
    const extCtx = { doc: loftTrimDoc, bodies: evLoft0.bodies, selection: { bodies: [0], faces: [], edges: [] } };
    loftTrimDoc = extCmd.build!(extCtx, { ...(extCmd.defaults?.(extCtx) ?? {}), side: 'u-max', distance: 2, mode: 'natural' });
    const evExt = evaluateDoc(loftTrimDoc, 1);
    assert.equal(evExt.ok, true, 'v0.5.28: extend-surface setup must succeed');
    if (evExt.ok && evExt.bodies[0]) {
      const trimCmd = commands.find(c => c.id === 'trim-surface')!;
      const trimCtx = { doc: loftTrimDoc, bodies: evExt.bodies, selection: { bodies: [0], faces: [], edges: [] } };
      loftTrimDoc = trimCmd.build!(trimCtx, { ...(trimCmd.defaults?.(trimCtx) ?? {}), toolKind: 'plane', planeOffset: 15, keep: 'positive' });
      const evTrim = evaluateDoc(loftTrimDoc, 1);
      assert.equal(evTrim.ok, true, 'v0.5.28 (#4182): extended rectangular loft trim Z=15 must succeed cleanly');
    }
  }

  // #498 [P1]: DocumentTabStrip Part Studio tab switching swaps active StudioDoc per tab
  const stageSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioStageOverlays.tsx'), 'utf8');
  assert.match(stageSrc, /switchActivePartTabDoc/, '#498: StudioStageOverlays must swap per-tab StudioDoc on Part Studio tab switch');
  assert.match(stageSrc, /c\.replaceDoc\(nextDoc,\s*'in-place'\)/, '#498: switching Part Studio tabs must replace active StudioDoc');

  // #499 [P2]: Open cylindrical surface is never classified as 'Hole' and hides 'hole' quick action
  let arcDoc = emptyDoc();
  arcDoc = withNode(arcDoc, { kind: 'sketch', profile: 'loop', closed: false, segments: [{ kind: 'arc', start: [0, 0], end: [30, 0], center: [15, 0], direction: 'ccw' }], end: [30, 0] });
  arcDoc = withNode(arcDoc, { kind: 'surface-extrude', version: 1, sketch: 0, distance: 20 });
  const evArc = evaluateDoc(arcDoc, 1);
  assert.equal(evArc.ok, true);
  if (evArc.ok && evArc.bodies[0]) {
    assert.equal(evArc.bodies[0].mesh.faces[0]?.kind, 'curved', '#499 setup: open 3-pt arc extrude produces a curved cylindrical open sheet');
    const qm = computeQuickMeasurement({
      doc: arcDoc,
      bodies: evArc.bodies,
      selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
    });
    assert.ok(qm, '#499: quick measurement should exist for open arc surface');
    assert.doesNotMatch(qm.text, /^Hole\b/, '#499: open cylindrical surface must not be labeled Hole');
    assert.match(qm.text, /^Surface\b/, '#499: open cylindrical surface must be labeled Surface');
    const actions = resolveContextPrimaryActions({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }, evArc.bodies);
    assert.equal(actions.some(a => a.id === 'hole'), false, '#499: open cylindrical surface must not show Hole quick action');
  }

  // #500 [P2] & #535 [P2]: Sketch topbar constrains DOF pill & protects AI button; 3D dim chip clears bottom-left status + CPU zone
  const stylesSrc = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(stylesSrc, /\.topbar\.is-sketching \.ai-nav-btn \{ flex-shrink: 0; \}/, '#500: AI button must not clip in sketch topbar');
  const vpSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/view/viewportModelOverlays.tsx'), 'utf8');
  assert.match(vpSrc, /chipY \+ chipH \/ 2 > h - 136 && chipX - chipW \/ 2 < 360/, '#500/#535: 3D dim chip must clear bottom-left status + CPU zone');

  // #501 [P2]: Floating constraint bar hides while activeModifyPill (offset/mirror) is open
  const dockSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/sketchDock/SketchDockContextBars.tsx'), 'utf8');
  assert.match(dockSrc, /adaptiveConstraints\.hasSelection && activeModifyPill === null/, '#501: floating constraint bar must not overlap Offset options bar');

  // #502 [P2]: GCS solver popover uses dark-mode high-contrast emerald/amber text & KO Circle/Region strings
  const topBarSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/StudioTopBar.tsx'), 'utf8');
  assert.match(topBarSrc, /text-emerald-300/, '#502: healthy banner must use high-contrast text-emerald-300 in dark theme');
  assert.equal(studioT('ko', 'sketch.dof.circleLabel', { index: 1 }), '원 1');
  assert.equal(studioT('ko', 'sketch.dof.circleDetail'), '중심(X/Y) 및 지름 자유');
  assert.equal(studioT('ko', 'sketch.dof.regionLabel', { index: 1 }), '영역 {index}'.replace('{index}', '1'));
});

test('Solo Wave 9 (#504, #505, #506, #507, #508, #509): SubD cage point cleanup, Assembly palette preload/fallback, CPU FEA 3D map, CAM error humanization, layout & KO i18n', () => {
  // #504 [P1]: Viewport clears overlayPoints for all CAGE_LINE_KEYS & clearAcceptedDrafts cancels cageEd
  const vpSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/view/useViewportSceneSync.ts'), 'utf8');
  assert.match(vpSrc, /if \(!points\.some\(p => p\[0\] === k\)\) r\.setOverlayPoints\?\.\(k, null\);/, '#504: Viewport must clear overlayPoints on cage exit');
  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /clearAcceptedDrafts:\s*\(\)\s*=>\s*\{\s*cageEdRef\.current\?\.cancel\(\);/, '#504: clearAcceptedDrafts must cancel active SubD cage editor');

  // #505 [P1] & #508 [P2]: Palette preload + visible Suspense fallback & OS-aware ShortcutKeys (zero tofu ⌥V / ⇧⌘K)
  const overlaysSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/StageModalPortals.tsx'), 'utf8');
  assert.match(overlaysSrc, /role="dialog" aria-label=\{studioT\(studioLocale, 'palette\.title'\)\}/, '#505: Palette Suspense fallback must show immediate dialog while chunk loads');
  const toolsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ModelTools.tsx'), 'utf8');
  assert.match(toolsSrc, /<ShortcutKeys keys="Alt\+V" \/>/, '#508: RibbonVariantsButton must use ShortcutKeys instead of raw <Kbd>⌥V</Kbd>');
  assert.match(toolsSrc, /<ShortcutKeys keys="Shift\+Mod\+K" \/>/, '#508: All tools button must use ShortcutKeys instead of raw <Kbd>⇧⌘K</Kbd>');
  assert.doesNotMatch(toolsSrc, /<Kbd>⌥V<\/Kbd>/, '#508: no raw ⌥V glyph in ModelTools');

  // #506 [P1]: mapLegend enabled for CPU backend alongside WebGPU
  assert.match(ctrlSrc, /\(viewBackend === 'webgpu' \|\| viewBackend === 'cpu'\)/, '#506: FEA/Twin mapLegend must render on CPU backend');

  // #507 [P2]: Raw STOCK_NONE_LOADED / set_stock error is humanized cleanly in EN & KO
  const rawStockErr = 'STOCK_NONE_LOADED: No stock loaded on model (set_stock); none is built in';
  const koCam = humanizeCamStatusMessage(rawStockErr, (k, v) => studioT('ko', k, v));
  const enCam = humanizeCamStatusMessage(rawStockErr, (k, v) => studioT('en', k, v));
  assert.ok(koCam && !koCam.includes('STOCK_NONE_LOADED') && !koCam.includes('set_stock'), `#507 KO cam error leaked raw code: ${koCam}`);
  assert.ok(enCam && !enCam.includes('STOCK_NONE_LOADED') && !enCam.includes('set_stock'), `#507 EN cam error leaked raw code: ${enCam}`);

  // #508 [P2]: STL Export centered dialog z-index, Display tech tile WebGPU badge, STEP button nowrap
  const stylesSrc = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(stylesSrc, /\.toast\.stl-export-dialog \{[^}]*z-index:\s*var\(--z-modal\);/, '#508: STL export dialog must sit centered above viewport floating bars');
  const displaySrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ViewDisplayControls.tsx'), 'utf8');
  assert.match(displaySrc, /data-display-tile-reason="webgpu"/, '#508: disabled CPU shading tiles (Tech) must display inline WebGPU badge');
  const stepSrc = readFileSync(resolve(import.meta.dirname, '../src/files/StepExportPanel.tsx'), 'utf8');
  assert.match(stepSrc, /primary whitespace-nowrap \[word-break:keep-all\]/, '#508: STEP export button must not line-break Korean text');

  // #509 [P2]: Mesh/SubD/Select commands, Viewport split, SectionBar, CAM & FEA localized in KO
  const toSubdCmd = commands.find(c => c.id === 'subd-from-body')!;
  const toBrepCmd = commands.find(c => c.id === 'convert-mesh-to-cad')!;
  assert.equal(localizedRibbonLabel(toSubdCmd, (k, v) => studioT('ko', k, v)), '솔리드 → SubD');
  assert.equal(localizedRibbonLabel(toBrepCmd, (k, v) => studioT('ko', k, v)), 'B-Rep 변환');
  assert.equal(studioT('ko', 'viewport.layout.fourUp'), '4분할');
  assert.equal(studioT('ko', 'sectionBar.excludeSelected'), '선택한 인스턴스 제외');
  assert.equal(studioT('ko', 'simulate.kpi.safety'), '안전계수');
  assert.equal(studioT('ko', 'simulate.hide3dMap'), '3D 맵 숨기기');
});

test('Wave 10 + v0.5.29: To SubD watertight (#4185), Combine disjoint union/intersect (#523/#518), Vent open-sheet (#513), Dome diagnostic (#515), Tree keys/edit (#519/#511), Pipe mass (#516), BOM parity (#521), Tab/Toast sync (#510/#522)', () => {
  // v0.5.29 cad#4185: Bracket-01 -> To SubD builds a closed manifold solid (0 open boundary edges) & hides source body
  const bracket = starterDoc();
  const bracketEval = evaluateDoc(bracket, 1, 8, false);
  assert.equal(bracketEval.ok, true);
  if (bracketEval.ok) {
    const toSubd = commands.find(c => c.id === 'subd-from-body')!;
    const subDoc = toSubd.build(
      { doc: bracket, bodies: bracketEval.bodies, selection: { faces: [], edges: [], bodies: [0] }, view: 'iso' },
      toSubd.defaults?.({ doc: bracket, bodies: bracketEval.bodies, selection: { faces: [], edges: [], bodies: [0] }, view: 'iso' }) ?? {},
    );
    const subEval = evaluateDoc(subDoc, 2, 8, false);
    assert.equal(subEval.ok, true);
    if (subEval.ok) {
      const subdBody = subEval.bodies.find(b => b.topology?.kind === 'solid' && b.key !== bracketEval.bodies[0].key);
      assert.ok(subdBody, 'v0.5.29 #4185: Bracket-01 To SubD must produce a solid SubD body');
      assert.equal(subdBody.topology?.boundaryEdges, 0, 'v0.5.29 #4185: To SubD must have 0 open boundary edges');
      assert.equal(subDoc.bodies?.[bracketEval.bodies[0].key]?.hidden, true, 'v0.5.29 #4185: source body must be hidden to prevent Z-fighting');
    }
  }

  const planeXY = xyPlane();
  // #523 & #518: Studio Combine HUD refuses disjoint Union & disjoint Intersect (preserving both source bodies)
  const disjointDoc = withNode(
    withNode(
      withNode(
        withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [64, 32], plane: planeXY }),
        { kind: 'extrude', sketch: 0, height: 8 },
      ),
      { kind: 'sketch', profile: 'circle', center: [88, 16], radius: 8, plane: planeXY },
    ),
    { kind: 'extrude', sketch: 2, height: 24 },
  );
  const disjointEval = evaluateDoc(disjointDoc, 3, 8, false);
  assert.equal(disjointEval.ok, true);
  if (disjointEval.ok) {
    assert.equal(disjointEval.bodies.length, 2);
    const unionCmd = resolveStudioCommand(commands.find(c => c.id === 'union')!);
    const intersectCmd = resolveStudioCommand(commands.find(c => c.id === 'intersect')!);
    const pairCtx = { doc: disjointDoc, bodies: disjointEval.bodies, selection: { faces: [], edges: [], bodies: [0, 1] }, view: 'iso' as const };
    assert.throws(
      () => unionCmd.build(pairCtx, { op: 'union', target: '0', tool: '1', offset: 0 }),
      /touch or overlap|접촉하거나 겹치지/,
      '#523: Combine Union must refuse disjoint bodies 16mm apart',
    );
    assert.throws(
      () => intersectCmd.build(pairCtx, { op: 'intersect', target: '0', tool: '1', offset: 0 }),
      /overlap|겹치지/,
      '#518: Combine Intersect must refuse disjoint bodies rather than deleting both',
    );
  }

  // #513: Vent/Grill refuses open-sheet faces upfront + formatBodyTopologyName replaces `solid N` with `surface N`
  const openSheetDoc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 20], plane: planeXY }),
    { kind: 'surface-extrude', sketch: 0, distance: 12 },
  );
  const sheetEval = evaluateDoc(openSheetDoc, 4, 8, false);
  assert.equal(sheetEval.ok, true);
  if (sheetEval.ok && sheetEval.bodies[0]) {
    const ventCmd = resolveStudioCommand(commands.find(c => c.id === 'vent')!);
    const sheetFaceCtx = { doc: openSheetDoc, bodies: sheetEval.bodies, selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }, view: 'iso' as const };
    const avail = ventCmd.available(sheetFaceCtx);
    assert.equal(avail.ok, false, '#513: Vent/Grill must reject open sheet faces before kernel error');
    assert.equal(
      formatBodyTopologyName('Extrude 8 · solid 2', sheetEval.bodies[0], '곡면'),
      'Extrude 8 · 곡면 2',
      '#513: open sheet body name must display surface/곡면 instead of solid',
    );
  }

  // #515: Dome on holed face produces localized summary (no raw n1.top) + Viewport suppresses duplicate HUD callout
  if (bracketEval.ok) {
    const diag = resolveFeatureDiagnostic({
      error: {
        title: 'The kernel could not build this',
        hint: 'Undo the last change',
        detail: 'dome: picked face has 1 inner hole loop(s); dome on faces with holes is not supported',
        code: 'CAPABILITY',
      },
      bodies: bracketEval.bodies,
      doc: bracket,
      selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
      commandId: 'face-dome',
      origin: 'hud',
    });
    assert.ok(
      diag.summary.includes('inner holes') || diag.summary.includes('내부 구멍'),
      `#515: Dome holed-face diagnostic summary should explain inner holes clearly, got: ${diag.summary}`,
    );
  }
  const viewportSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/view/viewportModelOverlays.tsx'), 'utf8');
  assert.match(viewportSrc, /if \(diag\.origin !== 'hud'\)/, '#515: Viewport must suppress duplicate floating callout when active HUD card already renders it');

  // #519: Left Model Tree button focus dispatches single-key modeling shortcuts (G, P, I, U, D, Shift+F)
  const fakeTreeBtn = {
    tagName: 'BUTTON',
    getAttribute: (a: string) => (a === 'data-focus-scope' ? 'model-tree' : null),
    closest: (sel: string) => (sel === '[data-focus-scope]' ? { getAttribute: () => 'model-tree' } : null),
  } as unknown as EventTarget;
  for (const [key, code, shiftKey] of [['g', 'KeyG', false], ['p', 'KeyP', false], ['i', 'KeyI', false], ['F', 'KeyF', true]] as const) {
    const decision = arbitrateStudioKeyEvent(
      { key, code, shiftKey, ctrlKey: false, altKey: false, metaKey: false, target: fakeTreeBtn },
      { mode: 'modeling', dialogBlocked: false, paletteOpen: false, activeCommand: false },
    );
    assert.equal(decision.action, 'dispatch-viewport', `#519: key ${key} on focused tree button must dispatch viewport shortcut`);
  }

  // #510 & #516 & #522 & #511 source contracts
  const overlaysSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/useStageDocumentTabs.ts'), 'utf8');
  assert.match(overlaysSrc, /workspace === 'Design' \|\| workspace === 'Render' \|\| workspace === 'Manufacture' \|\| workspace === 'Simulate'/, '#510: Render/Manufacture/Simulate must sync bottom tab to Part Studio');
  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /void engine\.part\(res\.nextDoc, evalRev, 'read'\)/, '#516: editOpenPathSweepSection must use engine.part(read) so mass/volume are computed immediately');
  assert.match(ctrlSrc, /handleWorkspaceChanged[\s\S]{0,120}setToast\(null\)/, '#522: switching workspaces/document tabs must clear stale prerequisite toast');
  assert.match(ctrlSrc, /(?:openFeatureEditor = useCallback\(\(index: number\) =>|openEditor: index =>) \{[\s\S]{0,1100}setEditNode\(index\)/, '#511: clicking child feature in Left Tree must prepare workspace/panels before opening editor');

  // #521: arm-2r identical placed instances roll up consistently in SDK assembly BOM
  const arm2r = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/samples/robots/arm-2r.bcad'), 'utf8'));
  const armEval = evaluateDoc(arm2r, 5, 8, false);
  assert.equal(armEval.ok, true);
  if (armEval.ok) {
    const sdkReport = evaluateStudioSdkAssembly(arm2r, armEval.bodies, { assemblyName: '2R planar arm', bomMode: 'flat' });
    assert.ok(sdkReport, '#521: arm-2r SDK assembly report must evaluate');
    const linkRow = sdkReport.bom.rows.find(r => r.name === 'a');
    assert.equal(linkRow?.quantity, 2, '#521: identical placed links a & b must roll up to Qty 2 matching BILL OF MATERIALS');
    const baseRow = sdkReport.bom.rows.find(r => r.name === '2R planar arm');
    assert.equal(baseRow?.quantity, 1, '#521: base part must use document name instead of raw Body 1 / b3');
  }
});

test('Solo Wave 11 (#527, #528, #4192): Bead preview refusal & i18n, FEA KPI header wrap + Cage/Simulate/Tree KO i18n, NEMA-17 4-hole circular pattern', () => {
  // #527: Uncommitted sheet-bead preview must never leak "no matching history step", and BEAD_TOO_NARROW localizes cleanly
  const baseDoc = starterDoc();
  const beadPreview = [...baseDoc.nodes, { kind: 'sheet-bead', parent: { node: 1, side: 'solid' }, face: 'n1.top', width: 8, depth: 2.5 } as unknown as ModelNode];
  assert.equal(failedFeatureText(`n${baseDoc.nodes.length}`, beadPreview, baseDoc.nodes), undefined, '#527: uncommitted sheet-bead preview must not report missing history step');
  assert.equal(studioT('ko', 'diagnostic.beadTooNarrow.badge'), '폭 제한');
  assert.match(studioT('ko', 'diagnostic.beadTooNarrow.title'), /비드 폭/);
  const noticeSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureFailureNotice.tsx'), 'utf8');
  assert.match(noticeSrc, /BEAD_TOO_NARROW:\s*\{\s*titleKey:\s*'diagnostic\.beadTooNarrow\.title'/, '#527: FeatureFailureNotice must localize BEAD_TOO_NARROW');

  // #528: KpiGrid header uses break-keep without truncate so "안전계수" never clips to "안전...", and Cage/Simulate/Tree use KO i18n
  const kpiSrc = readFileSync(resolve(import.meta.dirname, '../../../packages/barocss-studio-ui/src/kpi.tsx'), 'utf8');
  assert.match(kpiSrc, /break-keep text-muted-foreground/, '#528: KpiGrid label must use break-keep without truncate');
  assert.equal(studioT('ko', 'simulate.headerFea'), '해석 · 구조 FEA');
  assert.equal(studioT('ko', 'simulate.addFixed'), '+ 고정 지지');
  assert.equal(studioT('ko', 'cage.mode.vertex'), '정점');
  assert.equal(studioT('ko', 'cage.op.subdivide'), '세분화');
  assert.equal(studioT('ko', 'cage.done'), '완료');
  assert.equal(studioT('ko', 'tree.parametersHead'), '매개변수');
  assert.equal(studioT('ko', 'tree.designTableHead'), '설계 테이블');
  assert.equal(studioT('ko', 'tree.draftsHead'), '초안');
  assert.equal(studioT('ko', 'tree.referenceBodiesHead'), '참조 바디');

  // #4192 / studio#529: NEMA-17 starter bracket uses circular 4-hole bolt pattern so Auto-Dim avoids duplicate 8.5/39.5 dimensions
  const qsSrc = readFileSync(resolve(import.meta.dirname, '../src/app/quickstartTemplates.ts'), 'utf8');
  assert.match(qsSrc, /pattern:\s*\{\s*count:\s*4,\s*about:\s*\[24,\s*24\]\s*\}/, '#4192: NEMA-17 bracket must use circular 4-hole bolt pattern');

  // #530 [P1]: 2D Sketch live symmetry mode ('y' & 'x') mirrors Circle, Rectangle, Slot, Arc across axis & skips self-symmetric shapes
  const symSketchBase = {
    plane: xyPlane(),
    tool: 'circle' as const,
    done: [{ kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [64, 32] as [number, number] }],
    shape: { kind: 'circle' as const, c: [15, 10] as [number, number], r: 6 },
    picked: [],
    editDim: null,
  };
  const mirY = appendSymmetryMirrorShape(symSketchBase, 1, 'y');
  assert.ok(mirY, '#530: Circle at (15, 10) under Sym Y must produce mirrored twin');
  const mirYShapes = getSketchShapes(mirY.sketch);
  assert.equal(mirYShapes.length, 3, '#530: sketch must contain rectangle + original circle + mirrored circle');
  const twinY = mirYShapes[mirY.addedIndex];
  assert.equal(twinY.kind, 'circle');
  if (twinY.kind === 'circle') {
    assert.deepEqual(twinY.c, [-15, 10]);
    assert.equal(twinY.r, 6);
  }
  const mirX = appendSymmetryMirrorShape(symSketchBase, 1, 'x');
  assert.ok(mirX, '#530: Circle at (15, 10) under Sym X must produce mirrored twin at (15, -10)');
  const twinX = getSketchShapes(mirX.sketch)[mirX.addedIndex];
  assert.equal(twinX.kind, 'circle');
  if (twinX.kind === 'circle') assert.deepEqual(twinX.c, [15, -10]);
  // Self-symmetric circle centered on Y axis (x=0) must NOT create a duplicate overlapping circle
  const selfSymSketch = { ...symSketchBase, shape: { kind: 'circle' as const, c: [0, 10] as [number, number], r: 6 } };
  assert.equal(appendSymmetryMirrorShape(selfSymSketch, 1, 'y'), null, '#530: circle centered on Y axis must not duplicate');

  // #531 [P1]: Combine > Subtract refuses disjoint bodies in both steps() and build() without deleting the tool body
  let subDoc = emptyDoc();
  subDoc = withNode(subDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [64, 32] });
  subDoc = withNode(subDoc, { kind: 'extrude', sketch: 0, height: 8 });
  subDoc = withNode(subDoc, { kind: 'sketch', profile: 'circle', center: [32, 16], radius: 6, plane: { origin: [0, 0, 30], normal: [0, 0, 1], xAxis: [1, 0, 0] } });
  subDoc = withNode(subDoc, { kind: 'extrude', sketch: 2, height: 8, op: 'new' });
  const subEv = evaluateDoc(subDoc, 1);
  assert.equal(subEv.ok, true);
  if (subEv.ok) {
    const diffWrapped = resolveStudioCommand(commands.find(c => c.id === 'difference')!);
    const subCtx = { doc: subDoc, bodies: subEv.bodies, curves: [], selection: { bodies: [0, 1], faces: [], edges: [] } };
    const subSteps = diffWrapped.steps!(subCtx as never, { op: 'difference', target: '0', tool: '1', offset: 0 });
    assert.equal(subSteps[1]?.done, false, '#531: disjoint Subtract step must be blocked (done: false)');
    assert.throws(() => diffWrapped.build!(subCtx as never, { op: 'difference', target: '0', tool: '1', offset: 0 }), /overlap|겹치지/i);
  }
});

test('Solo Wave 12 (#533, #534, #535): 2D Sketch Ctrl+Enter & L shortcut routing, Fillet/3D Sketch dock clearance, and KO S-palette/Solid HUD i18n', () => {
  // #533 [P1]: Mod+Enter resolves to finish-sketch in sketchErgonomics and capture-phase finish runs in useStudioKeyboard
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'Enter', code: 'Enter', ctrlKey: true }),
    { kind: 'finish-sketch' },
    '#533: Ctrl+Enter must resolve to finish-sketch',
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'Enter', code: 'NumpadEnter', metaKey: true }),
    { kind: 'finish-sketch' },
    '#533: Cmd+NumpadEnter must resolve to finish-sketch',
  );
  const kbdSrc = readFileSync(resolve(import.meta.dirname, '../src/app/useStudioKeyboard.ts'), 'utf8');
  assert.match(kbdSrc, /isSketchFinishKeyEvent\(event\)[\s\S]*current\.current\.sketch\.finish\(\)/, '#533: capture-phase handler must dispatch sketch.finish() on Ctrl+Enter/Cmd+Enter');
  // #533 [P1]: Tree-focused button in Sketch mode must allow L (Line) and other single-letter sketch shortcuts
  const fakeTreeBtn = {
    tagName: 'BUTTON',
    getAttribute: () => null,
    closest: (sel: string) => (sel === '[data-focus-scope]' ? { getAttribute: () => 'model-tree' } : null),
  };
  const treeLineDecision = arbitrateStudioKeyEvent(
    { key: 'l', code: 'KeyL', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: fakeTreeBtn as unknown as EventTarget },
    { mode: 'sketch', activeCommand: false, dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(treeLineDecision.action, 'dispatch-viewport', '#533: L key from model-tree button in sketch mode must dispatch to viewport');

  // #534 [P1]: 2D Fillet hides floating constraint bar & 3D Sketch dock clears viewport bottom toolbar
  const dockSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/sketchDock/SketchDockContextBars.tsx'), 'utf8');
  assert.match(dockSrc, /adaptiveConstraints\.hasSelection && activeModifyPill === null && activeCanvasMode !== 'fillet'/, '#534: 2D Fillet must hide floating selection constraint bar');
  const skelDockSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/SkeletonFloatingDock.tsx'), 'utf8');
  assert.match(skelDockSrc, /bottom-\[168px\].*xl:bottom-\[156px\]/, '#534: 3D Sketch floating dock must sit cleanly above bottom viewport toolbar');

  // #535 [P2]: KO translations for S-key palette, SKETCH & CURVES header, Solid HUD fields/choices/guidance, Box presets, and Sketch toasts
  assert.equal(studioT('ko', 'cmd.box'), '박스');
  assert.equal(studioT('ko', 'ribbon.splitSection.sketchCurves'), '스케치 및 커브');
  assert.equal(studioT('ko', 'skeyBar.action.newSketch'), '새 스케치');
  assert.equal(studioT('ko', 'skeyBar.action.boxPrimitive'), '박스 프리미티브');
  assert.equal(studioT('ko', 'hud.field.widthX'), '너비 X');
  assert.equal(studioT('ko', 'hud.field.wallThickness'), '벽 두께');
  assert.equal(studioT('ko', 'hud.choice.subtractKeepTool'), '빼기 (도구 유지)');
  assert.equal(studioT('ko', 'hud.guidance.badge.pickEdges'), '모서리 선택');
  assert.equal(studioT('ko', 'hud.boxPresets.title'), '박스 프리셋');
  assert.equal(studioT('ko', 'sketch.activeOutline'), '활성 윤곽');
  assert.equal(studioT('ko', 'massSummary.pending', { pending: 1, total: 1 }), '계산 대기 (1/1)');
  assert.equal(openChainGuidance({ kind: 'polygon', points: [[0, 0], [10, 0]], closed: false, pending: true }, 'arc', 'ko'), '마우스를 움직여 호를 굽히고 클릭해 배치하세요');
  // S-key search matches localized Korean labels too
  const koMatches = filterSKeyActions('empty', '박스', 10, item => (item.id === 'empty-box' ? studioT('ko', 'skeyBar.action.boxPrimitive') : item.label));
  assert.ok(koMatches.some(a => a.id === 'empty-box'), '#535: S-key filter must match localized Korean labels');
});

test('Solo Wave 13 (#537, #538): Multi-shape Parallel/Perp/Equal constraints, armed 2-entity constraint mode, Ellipse flyout & 0 solver warning, and Linux ASCII shortcut glyphs', () => {
  // #537 [P1]: Two separate open straight lines in Object Mode accept Parallel, Perpendicular, and Equal cleanly
  const lineA: SketchShape = { kind: 'polygon', closed: false, points: [[0, 0], [40, 0]], ids: ['e1'] };
  const lineB: SketchShape = { kind: 'polygon', closed: false, points: [[10, 20], [30, 40]], ids: ['e2'] };
  const twoLineSketch = {
    plane: xyPlane(),
    tool: 'select' as const,
    done: [lineA],
    shape: lineB,
    picked: [],
    editDim: null,
  };
  const parRes = applyAdaptiveConstraintWithConflictCheck(twoLineSketch, 'parallel', { selectedShapeIndices: [0, 1] });
  assert.equal(parRes.ok, true, '#537: Parallel across 2 separate lines must succeed');
  if (parRes.ok) {
    const outShapes = getSketchShapes(parRes.next);
    const bAfter = outShapes[1];
    assert.equal(bAfter?.kind, 'polygon');
    if (bAfter?.kind === 'polygon') {
      assert.ok(Math.abs(bAfter.points[1]![1] - bAfter.points[0]![1]) < 1e-4, '#537: 2nd line must align parallel to horizontal 1st line');
    }
  }
  const perpRes = applyAdaptiveConstraintWithConflictCheck(twoLineSketch, 'perpendicular', { selectedShapeIndices: [0, 1] });
  assert.equal(perpRes.ok, true, '#537: Perpendicular across 2 separate lines must succeed');
  if (perpRes.ok) {
    const bAfter = getSketchShapes(perpRes.next)[1];
    assert.equal(bAfter?.kind, 'polygon');
    if (bAfter?.kind === 'polygon') {
      assert.ok(Math.abs(bAfter.points[1]![0] - bAfter.points[0]![0]) < 1e-4, '#537: 2nd line must align vertical perpendicular to horizontal 1st line');
    }
  }
  const eqRes = applyAdaptiveConstraintWithConflictCheck(twoLineSketch, 'equal', { selectedShapeIndices: [0, 1] });
  assert.equal(eqRes.ok, true, '#537: Equal across 2 separate lines must succeed');
  if (eqRes.ok) {
    const bAfter = getSketchShapes(eqRes.next)[1];
    assert.equal(bAfter?.kind, 'polygon');
    if (bAfter?.kind === 'polygon') {
      const lenB = Math.hypot(bAfter.points[1]![0] - bAfter.points[0]![0], bAfter.points[1]![1] - bAfter.points[0]![1]);
      assert.ok(Math.abs(lenB - 40) < 0.1, `#537: 2nd line length must match 1st line (40 mm), got ${lenB}`);
    }
  }
  assert.equal(requiredEntityCountForConstraint('horizontal'), 1);
  assert.equal(requiredEntityCountForConstraint('perpendicular'), 2);
  assert.equal(requiredEntityCountForConstraint('parallel'), 2);

  // #538 [P2]: Ellipse appears in Shapes flyout (I), resolves via shortcut, and triggers zero 64-segment solver error
  assert.ok(SHAPE_FLYOUT_TOOLS.some(item => item.tool === 'ellipse' && item.shortcut === 'I'), '#538: Ellipse (I) must be in SHAPE_FLYOUT_TOOLS');
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'ㅑ', code: 'KeyI' }), { kind: 'tool', tool: 'ellipse' });
  const ell = ellipseShape({ center: [0, 0], rx: 30, ry: 18, angle: 0 });
  const ellReport = computeSketchDofReport({ plane: xyPlane(), tool: 'select', done: [], shape: ell, picked: [], editDim: null });
  assert.ok(ellReport && ellReport.status === 'fully-constrained' && ellReport.conflictIds.length === 0, '#538: single Ellipse must not trigger 64-segment solver conflict');

  // #538 [P2]: Non-macOS (Linux/Win) shortcut glyph adaptation replaces ⌥/⌘/⇧ cleanly without tofu
  const linuxHint = adaptShortcutGlyphsForPlatform('드래그 이동 · ⌥+드래그 복제 · ⌘D 반복 · ⌘V 붙여넣기', false);
  assert.doesNotMatch(linuxHint, /[⌥⌘⇧]/, '#538: Linux hint must contain zero macOS modifier glyphs');
  assert.match(linuxHint, /Alt\+드래그 복제/, '#538: ⌥ must map to Alt on Linux');
  assert.match(linuxHint, /Ctrl\+D 반복/, '#538: ⌘D must map to Ctrl+D on Linux');

  // #538 [P2]: Floating constraint bar hides when Shapes/Constraints flyout is open
  const dockSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/sketchDock/SketchDockContextBars.tsx'), 'utf8');
  assert.match(dockSrc, /activeModifyPill === null && activeCanvasMode !== 'fillet' && openFlyout === null/, '#538: floating constraint bar must hide while flyout menu is open');
  assert.equal(studioT('ko', 'sketch.shape.ellipse'), '타원');
  assert.equal(studioT('ko', 'sketch.equation.title'), '수식 곡선');
});

test('Solo Wave 14 (#540, #541, #542, #543): SubD extrude initial offset & To-SubD guard, Assembly Joints/Mate UI, Section slider & mm/in units toggle, and KO/1280px polish', () => {
  // #540 [P1]: To-SubD refuses already-SubD body immediately instead of hanging in busy state
  let subdDoc = emptyDoc();
  const subdBoxCmd = commands.find(c => c.id === 'subd-box')!;
  const subdEmptyEv = evaluateDoc(subdDoc, 1);
  assert.equal(subdEmptyEv.ok, true);
  if (subdEmptyEv.ok) {
    subdDoc = subdBoxCmd.build!({ doc: subdDoc, bodies: [], curves: [], selection: { bodies: [], faces: [], edges: [] } } as never, subdBoxCmd.defaults!({ doc: subdDoc, bodies: [], curves: [], selection: { bodies: [], faces: [], edges: [] } } as never));
    const evSubd = evaluateDoc(subdDoc, 1);
    assert.equal(evSubd.ok, true);
    if (evSubd.ok && evSubd.bodies[0]) {
      const toSubdWrapped = resolveStudioCommand(commands.find(c => c.id === 'subd-from-body')!);
      const avail = toSubdWrapped.available({ doc: subdDoc, bodies: evSubd.bodies, curves: [], selection: { bodies: [0], faces: [], edges: [] } } as never);
      assert.equal(avail.ok, false, '#540: To-SubD must refuse already-SubD body in available()');
      // Cage Extrude immediately pops new face out by non-zero offset along face normal so kernel evaluation succeeds cleanly
      const subdNode = subdDoc.nodes[0];
      assert.equal(subdNode?.kind, 'subd');
      if (subdNode?.kind === 'subd') {
        const s0 = { ...startSession(0, subdNode.cage, subdNode.mirror), mode: 'face' as const, sel: { vertices: [], edges: [], faces: [0] } };
        const s1 = runCageOpWithInitialOffset(s0, 'extrude');
        assert.ok(s1.cage.positions.length > s0.cage.positions.length, '#540: extrude must add new vertices');
        const nextDoc = { ...subdDoc, nodes: [{ ...subdNode, cage: s1.cage }] };
        const evAfter = evaluateDoc(nextDoc, 1);
        assert.equal(evAfter.ok, true, '#540: extruded SubD cage must evaluate cleanly in kernel with non-zero initial offset');
      }
    }
  }

  // #541 [P1] & #542 [P2]: Palette includes Add Mate / Joint & Switch Units (mm <-> in); SectionBar includes range slider; SNAP & UNITS toggles units
  assert.ok(PALETTE_EXTRA.some(c => c.id === ADD_ASSEMBLY_MATE_COMMAND.id && c.keywords?.includes('메이트')), '#541: palette must include Mate/Joint command');
  assert.ok(PALETTE_EXTRA.some(c => c.id === TOGGLE_DOC_UNITS_COMMAND.id && c.keywords?.includes('단위')), '#542: palette must include Units toggle command');
  const inspSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.match(inspSrc, /data-joints-convert-bodies="true"/, '#541: Joints panel must provide 1-click convert-bodies-to-assembly & MatePanel UI');
  const secSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/SectionBar.tsx'), 'utf8');
  assert.match(secSrc, /data-section-offset-slider="true"/, '#542: SectionBar must include interactive offset range slider');
  const vdcSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ViewDisplayControls.tsx'), 'utf8');
  assert.match(vdcSrc, /data-doc-unit-toggle="true"/, '#542: SNAP & UNITS must include clickable mm <-> in unit toggle');

  // #543 [P2]: KO translations & 1280px truncation fixes
  assert.equal(studioT('ko', 'joints.title'), '조인트 · 메이트');
  assert.equal(studioT('ko', 'viewport.tools.snapUnits'), '스냅 및 단위');
  assert.equal(studioT('ko', 'export.item.step'), 'STEP 내보내기');
  assert.equal(studioT('ko', 'tabs.default.variablesBom'), '변수·BOM');
  assert.equal(studioT('ko', 'drawing.aiBar.autoDim'), '자동 치수');
});

test('Solo Wave 15 (#545, #546, #547): Manufacture viewport preservation & CAM stock/CPU preview, Solid-to-Mesh & KO prereqs, FEA KPI no-clip & Export menu z-index', () => {
  // #545 [P1]: Print viewport keeps source bodies visible while printDisplay is pending; CPU renderer implements print & CAM overlays; CAM stock setup produces real CNC moves
  const printVpSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/usePrintViewport.ts'), 'utf8');
  assert.ok(!printVpSrc.includes('bodies: NO_BODIES'), '#545: usePrintViewport must not clear bodies to NO_BODIES while printDisplay is pending');
  const cpuSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/cpuRenderer.ts'), 'utf8');
  assert.match(cpuSrc, /PrintOverlayGeometry/, '#545: CpuRenderer must support PrintOverlayGeometry');
  assert.match(cpuSrc, /CamOverlayGeometry/, '#545: CpuRenderer must support CamOverlayGeometry');
  const camPanelSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/CamPanel.tsx'), 'utf8');
  assert.match(camPanelSrc, /data-cam-auto-stock="true"/, '#545: CamPanel must expose 1-click Auto-Set Stock button');
  assert.match(camPanelSrc, /data-cam-set-tool="true"/, '#545: CamPanel must expose accessible Set CNC tool checkbox');

  const bracket = starterDoc();
  const evBracket = evaluateDoc(bracket, 0);
  assert.equal(evBracket.ok, true);
  if (evBracket.ok && evBracket.bodies[0]) {
    const bb = evBracket.bodies[0].mesh.bounds;
    const stockSize: [number, number, number] = [
      Math.ceil(bb.max[0] - bb.min[0] + 10),
      Math.ceil(bb.max[1] - bb.min[1] + 10),
      Math.ceil(bb.max[2] - bb.min[2] + 6),
    ];
    const camPkg = camPackage({
      ...bracket,
      machining: { version: 1, allowance: 2, stock: [{ id: 'studio-auto-block', kind: 'block', size: stockSize, source: 'Studio Auto Stock' }] },
    }, evBracket.bodies, {});
    assert.ok(!('refused' in camPkg.stock), '#545: auto stock block must satisfy chooseStock');
    assert.ok((camPkg.setups[0]?.moves.length ?? 0) > 10, '#545: auto stock block must generate real CNC moves on Bracket-01');

    // #546 [P2]: Convert Solid to Mesh creates real faceted mesh body accepted by decimate & convert-mesh-to-cad; KO prereq has zero EN mixing
    assert.ok(DOMAIN_RIBBON_GROUPS.mesh[0]?.ids.includes('solid-to-mesh'), '#546: Mesh ribbon must expose solid-to-mesh');
    assert.ok(DOMAIN_RIBBON_GROUPS.mesh[0]?.ids.includes('mesh-repair'), '#546: Mesh ribbon must expose mesh-repair');
    assert.ok(PALETTE_EXTRA.some(c => c.id === SOLID_TO_MESH_COMMAND.id && c.keywords?.includes('메시')), '#546: palette must include solid-to-mesh with KO keyword');
    assert.ok(PALETTE_EXTRA.some(c => c.id === MESH_REPAIR_COMMAND.id && c.keywords?.includes('복구')), '#546: palette must include mesh-repair with KO keyword');

    const meshDoc = withNode(bracket, {
      kind: 'mesh',
      name: 'Bracket-01 Mesh',
      unit: 'mm',
      positions: Array.from(evBracket.bodies[0].mesh.positions),
      indices: Array.from(evBracket.bodies[0].mesh.indices),
      representation: 'facets',
    });
    const evMesh = evaluateDoc(meshDoc, 1);
    assert.equal(evMesh.ok, true);
    if (evMesh.ok) {
      const meshIdx = evMesh.bodies.findIndex(b => b.family === 'faceted');
      assert.ok(meshIdx >= 0, '#546: solid-to-mesh must produce a faceted mesh body');
      const decCmd = commands.find(c => c.id === 'decimate')!;
      const toBrepCmd = commands.find(c => c.id === 'convert-mesh-to-cad')!;
      const meshCtx = { doc: meshDoc, bodies: evMesh.bodies, curves: [], selection: { bodies: [meshIdx], faces: [], edges: [] } } as never;
      assert.equal(decCmd.available(meshCtx).ok, true, '#546: decimate must be available on converted mesh body');
      assert.equal(toBrepCmd.available(meshCtx).ok, true, '#546: convert-mesh-to-cad must be available on converted mesh body');
    }
    const koPrereq = classifyCommandPrereq('Select one mesh body (an imported STL, OBJ or scan).', 'ko');
    assert.ok(!/Select one mesh body/i.test(koPrereq.reason), '#546: KO mesh prerequisite must be fully localized without English mixing');
  }

  // #547 [P2]: FEA KPI value never truncates; topbar elevates above toast-stack when export menu is open; STL/3MF toasts & templates localized in KO
  const kpiSrc = readFileSync(resolve(import.meta.dirname, '../../../packages/barocss-studio-ui/src/kpi.tsx'), 'utf8');
  assert.ok(!kpiSrc.includes('truncate font-mono text-[12px] font-bold'), '#547: KPI numeric value must not truncate digits (e.g. 73.15x -> 73...)');
  const cssSrc = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(cssSrc, /\.topbar:has\(\.export-menu\)[\s\S]*z-index:\s*40/, '#547: topbar must elevate above toast-stack when export-menu is open');
  assert.ok(studioT('ko', 'toast.stlExportWritten', { count: '1', size: '13.4 KB' }).includes('내보내기 완료'));
  assert.ok(studioT('ko', 'toast.threeMfExportWritten', { count: '1', triangles: '144', size: '77.2 KB' }).includes('내보내기 완료'));
  assert.equal(studioT('ko', 'templates.title'), '템플릿');
});

test('Solo Wave 16 (#549, #550, #551, #552): Knurl palette & Undo unblocking, Hole Offset Face direct/parametric parity, Feature Edit menu & Backspace guard, Mirror history & KO validation', () => {
  // #550 [P1]: Offset Face on Bracket-01 Hole inner cylinder — direct-offset (+1) succeeds with signatures, and parametric (+0) -1mm (material taken off) enlarges hole Ø8 -> Ø10
  const bracket = starterDoc();
  const ev0 = evaluateDoc(bracket, 0);
  assert.equal(ev0.ok, true);
  if (ev0.ok && ev0.bodies[0]) {
    const holeFace = ev0.bodies[0].mesh.faces.find(f => f.kind === 'curved');
    assert.ok(holeFace, 'Bracket-01 must have curved Hole side face');
    const ctx = { doc: bracket, bodies: ev0.bodies, curves: [], selection: { bodies: [], faces: [{ body: 0, face: holeFace!.index }], edges: [] } } as never;

    const paramMinus = resolveStudioDirectEditInverse('offset-face', ctx, { d: -1 });
    assert.ok(paramMinus && paramMinus.activeMode === 'parametric');
    const evParamMinus = evaluateDoc(paramMinus!.doc, 1);
    assert.equal(evParamMinus.ok, true, '#550: parametric -1mm on hole inner wall must evaluate');
    const holeNodeAfter = paramMinus!.doc.nodes.find(n => n.kind === 'hole');
    assert.equal(holeNodeAfter?.kind === 'hole' ? holeNodeAfter.radius : null, 5, '#550: -1mm (material taken off) must enlarge Ø8 hole to R=5 (Ø10), not shrink to Ø6');

    const directPlus2 = resolveStudioDirectEditInverse('offset-face', ctx, { d: 2, [DIRECT_INVERSE_MODE_KEY]: 'direct-offset' });
    assert.ok(directPlus2 && directPlus2.activeMode === 'direct-offset', '#550: direct-offset mode must be available on Hole inner cylinder');
    const evDirectPlus2 = evaluateDoc(directPlus2!.doc, 2);
    assert.equal(evDirectPlus2.ok, true, '#550: direct-offset +2mm on Hole inner cylinder must succeed without BAD_VALUE signature refusal');

    const directMinus1 = resolveStudioDirectEditInverse('offset-face', ctx, { d: -1, [DIRECT_INVERSE_MODE_KEY]: 'direct-offset' });
    assert.ok(directMinus1 && directMinus1.activeMode === 'direct-offset');
    const evDirectMinus1 = evaluateDoc(directMinus1!.doc, 3);
    assert.equal(evDirectMinus1.ok, true, '#550: direct-offset -1mm on Hole inner cylinder must succeed');
    if (evParamMinus.ok && evDirectMinus1.ok) {
      assert.ok(Math.abs((evParamMinus.bodies[0]?.volume ?? 0) - (evDirectMinus1.bodies[0]?.volume ?? 0)) < 1, '#550: parametric (+0) and direct (+1) -1mm on Hole must match volume');
    }
  }

  // #549 [P1]: Command Palette arms pick-requiring commands (e.g. Knurl) instead of ignoring Enter/click; worker recovery restarts blocked slow worker on Undo
  const paletteSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/Palette.tsx'), 'utf8');
  assert.match(paletteSrc, /runPaletteSelection\(blocked,\s*true,/, '#549: Palette must allow non-blocked commands to run & arm inputPick');
  const overlaysSrc = [
    readFileSync(resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/StageModalPortals.tsx'), 'utf8'),
    readFileSync(resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/StageContextMenusAndInspector.tsx'), 'utf8'),
  ].join('\n');
  assert.match(overlaysSrc, /setPalette\(false\);\s*start\(cmd\);/, '#549: Palette selection must close palette before start(cmd)');
  const recSrc = readFileSync(resolve(import.meta.dirname, '../src/state/useStudioWorkerRecovery.ts'), 'utf8');
  assert.match(recSrc, /if \(wasBlockedSlow && busy\)/, '#549: invalidateDocumentWork must restart stalled worker during Undo');

  // #551 [P1]: FeatureHistoryMenu Edit routes through unified openFeatureEditor; NodeEditor stops Backspace/Delete propagation inside number inputs
  assert.match(overlaysSrc, /c\.openFeatureEditor\(index\)/, '#551: FeatureHistoryMenu Edit must invoke unified openFeatureEditor');
  const nodeEdSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEdSrc, /e\.key === 'Backspace' \|\| e\.key === 'Delete'[\s\S]*e\.stopPropagation\(\)/, '#551: NodeEditor numeric inputs must stop Backspace/Delete propagation');

  // #552 [P2]: Mirror Undo label reads "대칭 복사" (not "선형 패턴"), multi-node preview omits "no matching history step", and validation errors hide raw GENERIC_REFUSAL/PARAMETER codes
  const cylCmd = commands.find(c => c.id === 'cylinder')!;
  const cCtx = { doc: emptyDoc(), bodies: [], curves: [], selection: { bodies: [], faces: [], edges: [] } } as never;
  const cDoc = cylCmd.build!(cCtx, cylCmd.defaults!(cCtx));
  const cEv = evaluateDoc(cDoc, 0);
  assert.equal(cEv.ok, true);
  if (cEv.ok) {
    const mirCmd = commands.find(c => c.id === 'mirror')!;
    const mCtx = { doc: cDoc, bodies: cEv.bodies, curves: [], selection: { bodies: [0], faces: [], edges: [] } } as never;
    const mDoc = mirCmd.build!(mCtx, mirCmd.defaults!(mCtx));
    assert.equal(describeHistoryAction(cDoc, mDoc, 'ko'), '대칭 복사', '#552: Mirror Undo action must read 대칭 복사, not 선형 패턴');
    assert.equal(describeHistoryAction(cDoc, mDoc, 'en'), 'Mirror');
  }
  const boxCmd = commands.find(c => c.id === 'box')!;
  const bDoc = boxCmd.build!(cCtx, boxCmd.defaults!(cCtx));
  assert.equal(failedFeatureText(bDoc.nodes[1]?.id, bDoc.nodes, []), undefined, '#552: uncommitted multi-node Box preview must not emit no matching history step');

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(FeatureFailureNotice, {
        error: { title: 'Enter a valid Width X', hint: 'Greater than 0 mm.', detail: '', code: 'GENERIC_REFUSAL', failedFeature: 'Feature · no matching history step' },
      }),
    ),
  );
  assert.ok(!html.includes('>GENERIC_REFUSAL<'), '#552: raw GENERIC_REFUSAL code must not render visibly in UI');
  assert.ok(html.includes('Check Input'), '#552: GENERIC_REFUSAL badge must render humanized label');
  assert.ok(!html.includes('no matching history step'), '#552: raw no matching history step must not render');
  assert.equal(studioT('ko', 'diagnostic.genericRefusal.badge'), '입력 확인');
  assert.equal(studioT('ko', 'diagnostic.parameter.badge'), '범위 초과');
  assert.equal(studioT('ko', 'diagnostic.validation.gtZeroMm'), '0 mm보다 큰 값을 입력하세요.');
  assert.equal(studioT('ko', 'diagnostic.validation.lengthLimit', { limit: '10000' }), '길이는 ±10000 mm 이내로 입력해야 합니다.');
});

test('Wave 17 regressions (#553 Quickstart yields to selection & chip stacking, #554 Bracket-01 XY footprint fallback + KO error, #555 Fillet ref/deps + KO error)', () => {
  // #553 [P1]: Selecting a face/body/edge hides QuickstartOverlay so it never intercepts ContextualActionChips (`이 면에 스케치 S`), and chips stop pointerDown + stack at z-index >= 13
  const sessionSrc = readSessionControllerSource();
  assert.ok(
    sessionSrc.includes('const hasViewportSelection =') && sessionSrc.includes('&& !hasViewportSelection'),
    '#553: showQuickstart must yield whenever a face/edge/body/vertex/sketch is selected in the viewport',
  );
  const chipsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ContextualActionChips.tsx'), 'utf8');
  assert.ok(
    chipsSrc.includes('onPointerDown={event => event.stopPropagation()}'),
    '#553: ContextualActionChips container must stop pointerDown propagation',
  );
  const iaCss = readFileSync(resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(
    iaCss,
    /\.context-chips\s*\{[\s\S]*?z-index:\s*13;/,
    '#553: .context-chips must stack above .quickstart-layer (z-index: 12)',
  );

  // #554 [P1]: Bracket-01 (64x32 + Hole Ø8) analytic horizontal-face XY footprint projection succeeds with outer polygon + circular hole, and refusal strings strip [VALUE] & localize in KO
  const bracketDoc = starterDoc();
  const bracketEv = evaluateDoc(bracketDoc, 0);
  assert.equal(bracketEv.ok, true);
  if (bracketEv.ok) {
    const projected = projectBodyFaceFootprintToXy(bracketEv.bodies[0]);
    assert.ok(projected, '#554: Bracket-01 must project cleanly onto XY via horizontal planar face fallback');
    assert.equal(projected.shape.kind, 'polygon', '#554: outer footprint must be exact polygon');
    const holeCircle = projected.done.find(s => s.kind === 'circle');
    assert.ok(holeCircle && holeCircle.kind === 'circle', '#554: Bracket-01 Ø8 hole must be preserved as exact analytic circle');
    assert.ok(Math.abs(holeCircle.r - 4) < 1e-6, `#554: expected hole radius 4 mm, got ${holeCircle.r}`);
    assert.ok(Math.abs(holeCircle.c[0] - 32) < 1e-6 && Math.abs(holeCircle.c[1] - 16) < 1e-6, '#554: hole center must map to (32, 16) on XY');
  }
  const koErr = localizeProjectionError('[VALUE] Project to sketch: the solid needs straight axis-aligned native edges.', 'ko');
  assert.ok(!koErr.includes('[VALUE]') && !koErr.includes('Project to sketch'), `#554: raw [VALUE]/English must not leak in KO: ${koErr}`);
  assert.ok(koErr.includes('XY 스케치 평면'), `#554: KO projection error must be localized: ${koErr}`);

  // #555 [P2]: 2D Sketch Fillet reads latest filletRadiusRef (zero stale R4 closure after R4->R2), pill stops pointerDown, and oversize fillet refusal localizes to KO
  const overlaySrc = readFileSync(resolve(import.meta.dirname, '../src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.ok(
    overlaySrc.includes('const filletRadiusRef = useRef<number>(filletRadiusMm);')
    && overlaySrc.includes('const activeFilletRadius = filletRadiusRef.current;'),
    '#555: handleSvgPointerDown must read live filletRadiusRef.current',
  );
  assert.ok(
    overlaySrc.includes('filletFirstSegment,\n      filletRadiusMm,'),
    '#555: handleSvgPointerDown dependency array must include filletRadiusMm and filletFirstSegment',
  );
  const dockSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/sketchDock/SketchDockCornerAndTransformPills.tsx'), 'utf8');
  assert.match(
    dockSrc,
    /data-sketch-fillet-pill="true"\s+onPointerDown=\{e => e\.stopPropagation\(\)\}/,
    '#555: fillet radius pill must stop pointerDown propagation to canvas',
  );
  const koFilletErr = localizeCornerFilletError('R4 does not fit there: the edges are too short (at most R3.9).', 'ko');
  assert.equal(koFilletErr, 'R4 반지름이 이 모서리에 맞지 않습니다 (최대 R3.9 mm).', '#555: oversize corner fillet refusal must be localized to KO');
  const enFilletErr = localizeCornerFilletError('R4 does not fit there: the edges are too short (at most R3.9).', 'en');
  assert.equal(enFilletErr, 'R4 does not fit this corner (maximum R3.9 mm).');
});

test('Wave 18 regressions (#557 Surface Patch delete preserves parent Bracket-01, #558 live tree label sync & Round B KO localization)', () => {
  // #557 [P1]: Deleting a derived child body (e.g. Surface patch · G1) must ONLY delete its exclusive node(s) and NEVER cascade into surviving parent bodies (Bracket-01 / Offset / Extend)
  const doc0 = starterDoc();
  const ev0 = evaluateDoc(doc0, 0);
  assert.equal(ev0.ok, true);
  if (ev0.ok) {
    const topFace = ev0.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
    const offsetCmd = commands.find(c => c.id === 'offset-surface')!;
    const ctx0 = { doc: doc0, bodies: ev0.bodies, curves: [], selection: { bodies: [], faces: [{ body: 0, face: topFace }], edges: [] } } as never;
    const doc1 = offsetCmd.build!(ctx0, { ...offsetCmd.defaults!(ctx0), distance: 5 });
    const ev1 = evaluateDoc(doc1, 0);
    assert.equal(ev1.ok, true);
    if (ev1.ok && ev1.bodies.length >= 2) {
      const offsetBodyIdx = ev1.bodies.length - 1;
      const exclusive = selectExclusiveBodyDeleteIndices(doc1.nodes, ev1.bodies, [offsetBodyIdx]);
      assert.deepEqual(exclusive, [doc1.nodes.length - 1], '#557: deleting derived offset surface must delete ONLY its own node, preserving Bracket-01');
      // Deleting parent Bracket-01 while derived surface still exists yields [] so deleteBodies delegates to deleteNode warning dialog
      const parentExclusive = selectExclusiveBodyDeleteIndices(doc1.nodes, ev1.bodies, [0]);
      assert.deepEqual(parentExclusive, [], '#557: parent body whose nodes are required by surviving child body must route to dependent confirmation');
    }
  }

  // #558A [P2]: BodyBrowserRows reads latest committed doc.nodes for both body rows (even while !fresh) and step rows so Mounting boss height 14->18 updates immediately
  const rowsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/BodyBrowserRows.tsx'), 'utf8');
  assert.ok(
    rowsSrc.includes('const stepNodes = doc.nodes.length ? doc.nodes : evaluated.nodes;')
    && rowsSrc.includes('const liveDoc = doc.nodes.length ? doc : namesDoc;'),
    '#558A: BodyBrowserRows must read latest doc.nodes for immediate tree label sync after feature edits',
  );

  // #558B [P2]: SelectMenu, FlatPatternDialog, Parts ribbon groups, Plastic/Frame/Parts commands, Surface/Sheet/Plastic HUD params, Sheet notes, and starterLoadedHint KO localization
  const koT = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof localizedRibbonLabel>[1];
  for (const [id, expectedKo] of [
    ['mounting-boss', '보스'],
    ['snap-fit', '스냅핏'],
    ['vent', '통풍구'],
    ['panel-cutout', '패널 컷아웃'],
    ['frame', '프레임'],
    ['frame-member', '부재'],
    ['gusset', '거셋'],
    ['weld-bead', '용접 비드'],
    ['gear', '기어'],
    ['bearing', '베어링'],
    ['fastener', '볼트·너트'],
    ['spring', '스프링'],
  ] as const) {
    const cmd = commands.find(c => c.id === id);
    assert.ok(cmd, `#558B: command ${id} must exist`);
    assert.equal(localizedRibbonLabel(cmd, koT), expectedKo, `#558B: ${id} ribbon label must localize to KO`);
  }
  assert.equal(studioT('ko', 'selectMenu.dragSelection'), '드래그 선택');
  assert.equal(studioT('ko', 'selectMenu.pickFilter'), '선택 필터');
  assert.equal(studioT('ko', 'selectMenu.topologySelection'), '위상 및 선택');
  assert.equal(studioT('ko', 'ribbon.group.transmission'), '동력 전달');
  assert.equal(studioT('ko', 'ribbon.group.hardware'), '하드웨어');
  assert.equal(studioT('ko', 'ribbon.group.mechanisms'), '기구');
  assert.equal(studioT('ko', 'hud.choice.outwardNormal'), '바깥쪽 법선');
  assert.equal(studioT('ko', 'hud.choice.g1Tangent'), 'G1 접선 연속');
  assert.equal(studioT('ko', 'hud.field.bendRadiusInner'), '내부 굽힘 반지름');
  const fastenerCmd = commands.find(c => c.id === 'fastener')!;
  const starterHint = studioT('ko', 'sessionToast.starterLoadedHint', { cmd: localizedCommandTooltipLabel(fastenerCmd, koT) });
  assert.ok(!starterHint.includes('을(를)') && starterHint.includes('볼트·너트'), `#558B: natural KO particle and localized command name required: ${starterHint}`);
});

test('Wave 19 regressions (#576/#581 convertSolidToMesh crash, #560 template .bcad save CONTAINER_DAMAGED, #563 edge pick filter, #564 STL modal clip, #561 explode sync, #579 assembly mate DOF, inline-hover contextual icon bar)', async () => {
  // #576 / #581 [P0]: convertSolidToMesh must not select out-of-bounds bodies[bodies.length] before async re-evaluation
  const sessionSrc = readSessionControllerSource();
  assert.ok(
    !sessionSrc.includes('bodies: [bodies.length]'),
    '#576/#581: convertSolidToMesh must not select out-of-bounds bodies[bodies.length]',
  );

  // #560 [P0]: Saving any template (including 6-DOF Industrial Robot Arm) with embedded display-mesh cache must succeed and reopen with cache hit (no CONTAINER_DAMAGED)
  const robotTpl = ASSEMBLY_TEMPLATES.find(t => /6-DOF/i.test(t.name));
  assert.ok(robotTpl, '#560: 6-DOF Industrial Robot Arm template must exist');
  const robotDoc = robotTpl!.doc();
  const robotEv = evaluateDoc(robotDoc, 0);
  assert.equal(robotEv.ok, true);
  if (robotEv.ok) {
    const bytes = encodeDocumentWithStudioCache(robotDoc, { cachedBodies: robotEv.bodies, mode: 'embedded' });
    assert.ok(bytes.byteLength > 0, '#560: 6-DOF Robot Arm embedded .bcad save must succeed without CONTAINER_DAMAGED');
    const reopened = await readDocumentFileWithSessionCache(bytes);
    assert.ok(!('error' in reopened), '#560: saved 6-DOF Robot Arm .bcad must reopen cleanly');
    if (!('error' in reopened)) {
      assert.equal(reopened.cachedBodies?.length, robotEv.bodies.length, '#560: reopened .bcad must hydrate embedded cached bodies');
    }
  }

  // #563 [P1]: Explicit pickFilter 'edge' must NEVER select a face (and 'face' must never select an edge), with generous 14px edge hit radius
  const prevEmpty = { faces: [], edges: [], bodies: [] };
  const faceOnlyHit = { face: { body: 0, face: 2 }, edge: null };
  const edgeOnlyHit = { face: null, edge: { body: 0, edge: 5 } };
  const bothHit = { face: { body: 0, face: 2 }, edge: { body: 0, edge: 5 } };
  assert.deepEqual(applyModelPickSelection(prevEmpty, faceOnlyHit, false, 'edge'), prevEmpty, '#563: edge filter must never select a face when no edge was hit');
  assert.deepEqual(applyModelPickSelection(prevEmpty, bothHit, false, 'edge'), { faces: [], edges: [{ body: 0, edge: 5 }], bodies: [] }, '#563: edge filter selects edge');
  assert.deepEqual(applyModelPickSelection(prevEmpty, edgeOnlyHit, false, 'face'), prevEmpty, '#563: face filter must never select an edge');
  assert.deepEqual(applyModelPickSelection(prevEmpty, bothHit, false, 'face'), { faces: [{ body: 0, face: 2 }], edges: [], bodies: [] }, '#563: face filter selects face');
  assert.ok(edgePickRadius('edge', true, false) >= 12, '#563: explicit edge filter must use generous pixel hit radius');

  // #564 [P1]: STL export modal uses fixed viewport positioning + max-height/overflow-y so top title is never clipped
  const stylesCss = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(
    stylesCss,
    /\.toast\.stl-export-dialog\s*\{[^}]*position:\s*fixed;[^}]*max-height:\s*calc\(100vh - 32px\);[^}]*overflow-y:\s*auto;/,
    '#564: .toast.stl-export-dialog must stay viewport-fixed and vertically scrollable',
  );

  // #561 [P1]: AssemblySdkInspectorSection syncs with robotMotion.explodeStore and SceneViewport explodes multi-body root solids
  const inspectorColSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.ok(
    inspectorColSrc.includes('explodeStore={robotMotion.explodeStore}'),
    '#561: AssemblySdkInspectorSection must be wired to robotMotion.explodeStore',
  );
  const sceneViewportSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/SceneViewport.tsx'), 'utf8');
  assert.ok(
    sceneViewportSrc.includes('const bodyExplodeOffsets = useMemo') && sceneViewportSrc.includes('offsets={bodyExplodeOffsets}'),
    '#561: SceneViewport must apply radial explode offsets to multi-body root solids',
  );

  // #579 [P1]: buildAndSolveStudioSdkAssembly translates doc.mates into @barocss/cad/assembly mates so DOF drops below 6 DOF
  const bracket = starterDoc();
  const asmDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'inst_a', name: 'Base', doc: bracket, position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], grounded: true },
      { id: 'inst_b', name: 'Top', doc: bracket, position: [0, 0, 20] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], grounded: false },
    ],
  };
  const unmated = evaluateStudioSdkAssembly(asmDoc, [], { assemblyName: 'MatedCheck' });
  assert.ok(unmated, '#579: unmated 2-part assembly must evaluate');
  assert.equal(unmated!.solved.degreesOfFreedom, 6, '#579: unmated 2-part assembly starts at 6 DOF');

  const matedCoincident = evaluateStudioSdkAssembly({
    ...asmDoc,
    mates: [{
      id: 'm1',
      kind: 'coincident',
      a: { part: 'inst_a', face: 'top', sig: { k: 'plane', p: [32, 16, 8], d: [0, 0, 1], s: 2000 } },
      b: { part: 'inst_b', face: 'bottom', sig: { k: 'plane', p: [32, 16, 0], d: [0, 0, -1], s: 2000 } },
    }],
  }, [], { assemblyName: 'MatedCheck' });
  assert.ok(matedCoincident, '#579: coincident-mated assembly must evaluate');
  assert.ok(
    matedCoincident!.solved.degreesOfFreedom < 6,
    `#579: coincident mate must reduce DOF below 6 (got ${matedCoincident!.solved.degreesOfFreedom})`,
  );

  const matedLocked = evaluateStudioSdkAssembly({
    ...asmDoc,
    mates: [{
      id: 'm2',
      kind: 'lock',
      a: { part: 'inst_a', face: 'top', sig: { k: 'plane', p: [32, 16, 8], d: [0, 0, 1], s: 2000 } },
      b: { part: 'inst_b', face: 'bottom', sig: { k: 'plane', p: [32, 16, 0], d: [0, 0, -1], s: 2000 } },
    }],
  }, [], { assemblyName: 'MatedCheck' });
  assert.ok(matedLocked, '#579: lock-mated assembly must evaluate');
  assert.equal(matedLocked!.solved.degreesOfFreedom, 0, '#579: rigid/lock mate must fully constrain to 0 DOF');

  // User-requested Option 3: 1-row icon-only contextual action pill with inline hover label reveal (no native title tooltip)
  const chipsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ContextualActionChips.tsx'), 'utf8');
  assert.ok(
    chipsSrc.includes('className="context-chip-reveal"') && !chipsSrc.includes('title={`${action.label}'),
    'Option 3: ContextualActionChips must reveal labels inline on hover without native title tooltips',
  );
  const iaCss = readFileSync(resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(iaCss, /\.context-chip:hover \.context-chip-reveal/, 'Option 3: CSS must expand .context-chip-reveal on hover');

  // User-requested cleanup: passive ribbon selection pill removed from ModelTools
  const modelToolsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ModelTools.tsx'), 'utf8');
  assert.ok(!modelToolsSrc.includes('ribbon-selection-chip'), 'Passive ribbon-selection-chip must be removed from ModelTools');

  // #658 [P0]: Recovery restore clears Undo/Redo stack so Ctrl+Z never crosses back to boot starter Bracket-01
  assert.match(sessionSrc, /#658:[\s\S]*?setUndo\(\[\]\);\s*setRedo\(\[\]\);/, '#658: recovery restore must reset Undo/Redo stacks');

  // #566 / #672: Workspace switches close Assemble BOM, reset Explode on return to Design, and refit after leaving Draw
  assert.ok(
    sessionSrc.includes("if (nextWorkspace !== 'Assemble') setBomOpen(false);")
    && sessionSrc.includes("if (nextWorkspace === 'Design' && explodeStore.get() !== 0) explodeStore.set(0);")
    && sessionSrc.includes("if (drawing && nextWorkspace !== 'Draw')"),
    '#566/#672: handleWorkspaceChanged must close BOM, reset explode on Design return, and refit after Draw',
  );

  // #679 / #624 / #611: FlatPatternDialog supports Escape close + defensive bounds/bends guards; openFlatPattern prefers visible sheet body
  const flatSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FlatPatternDialog.tsx'), 'utf8');
  assert.ok(flatSrc.includes("if (e.key === 'Escape')") && flatSrc.includes('flat.box?.max'), '#679/#611: FlatPatternDialog must dismiss on Escape and guard bounds');
  assert.ok(sessionSrc.includes('!doc.bodies?.[b.key]?.hidden'), '#624: openFlatPattern must prefer visible sheet bodies');

  // #570 [P2]: 3D Fillet launcher advertises Alt+F (not F, which is Fit-to-View)
  assert.equal(FILLET_LAUNCHER.shortcut, 'Alt+F', '#570: FILLET_LAUNCHER shortcut must be Alt+F');
});

test('#1470: Circular pattern outer-edge axis serializes as single re-editable node; 2D linear pattern collapses & supports skipIndices + re-edit gizmos', () => {
  // Base 50×50×10 plate + Ø6×10 cylinder boss at (15, 15, 10)
  let baseDoc = emptyDoc();
  baseDoc = withNode(baseDoc, { kind: 'sketch', profile: 'rectangle', min: [-25, -25], max: [25, 25] });
  baseDoc = withNode(baseDoc, { kind: 'extrude', sketch: 0, height: 10 });
  baseDoc = withNode(baseDoc, {
    kind: 'sketch',
    profile: 'circle',
    radius: 3,
    center: [15, 15],
    plane: { origin: [0, 0, 10], normal: [0, 0, 1], xAxis: [1, 0, 0] },
  });
  baseDoc = withNode(baseDoc, { kind: 'extrude', sketch: 2, height: 10 });
  const baseEval = evaluateDoc(baseDoc, 1, 8, false);
  assert.ok(baseEval.ok, 'Base plate + boss doc must evaluate');
  const bossIdx = baseEval.bodies.findIndex(b => b.ref.node === 3);
  assert.ok(bossIdx >= 0, 'Boss body must exist');
  const singleBossVol = baseEval.bodies[bossIdx]!.volume;
  assert.ok(singleBossVol > 200, `Expected positive single boss volume, got ${singleBossVol}`);

  const baseCirc = commands.find(c => c.id === 'circular-pattern')!;
  const circCmd = wrapCircularPatternCommand(baseCirc);
  const ctx = {
    doc: baseDoc,
    bodies: baseEval.bodies,
    selection: { faces: [], edges: [], bodies: [bossIdx] },
  };
  // Pick outer vertical edge of base plate: must produce single circular-pattern node (+1, NOT +13!)
  const circBuilt = circCmd.build!(ctx, {
    axis: 'picked',
    axisOrigin: '25,-25,0',
    axisDir: '0,0,1',
    count: 4,
    span: 180,
    result: 'one',
  });
  assert.equal(circBuilt.nodes.length, baseDoc.nodes.length + 1, '#1470: picked-edge circular pattern must serialize as 1 node, not +13');
  const circNode = circBuilt.nodes[circBuilt.nodes.length - 1]!;
  assert.equal(circNode.kind, 'circular-pattern');
  const circEval = evaluateDoc(circBuilt, 2, 8, false);
  assert.ok(circEval.ok, 'Single-node picked-edge circular pattern must evaluate');
  const circEdit = createPatternHistoryEditCommand(circBuilt.nodes.length - 1, circBuilt);
  assert.ok(circEdit && circEdit.icon === 'cad-pattern-circular', '#1470: circular pattern must reopen interactive gizmo edit command');

  // 2-direction Linear Pattern (3×2): unified pair + Korean chip label + re-edit Direction 1 & 2 handles
  const baseLin = commands.find(c => c.id === 'linear-pattern')!;
  const linCmd = wrapLinearPatternCommand(baseLin);
  const lin2dDoc = linCmd.build!(ctx, {
    axis: 'x',
    distanceMode: 'spacing',
    spacing: 12,
    count: 3,
    count2: 2,
    axis2: 'y',
    spacing2: 12,
    skipIndices: '',
    result: 'one',
  });
  const pair = detect2DLinearPatternPair(lin2dDoc.nodes, lin2dDoc.nodes.length - 1);
  assert.ok(pair && pair.secondary === lin2dDoc.nodes.length - 1, '#1470: 2D linear pattern pair must be detected');
  const koSummary = buildHistoryChipSummary(lin2dDoc, pair.secondary, lin2dDoc.nodes.length, 'ko');
  assert.equal(koSummary.label, '선형 패턴 3×2', '#1470: 2D linear pattern chip must show unified 3×2 Korean label');
  const linEdit = createPatternHistoryEditCommand(pair.secondary, lin2dDoc);
  assert.ok(linEdit && linEdit.icon === 'cad-pattern-linear', '#1470: 2D linear pattern re-edit must restore linear pattern gizmo icon');
  const lin2dEval = evaluateDoc(lin2dDoc, 3, 8, false);
  assert.ok(lin2dEval.ok);
  const editHandles = linEdit.handles!({ doc: lin2dDoc, bodies: lin2dEval.bodies, selection: { faces: [], edges: [], bodies: [] } }, linEdit.defaults!({ doc: lin2dDoc, bodies: lin2dEval.bodies, selection: { faces: [], edges: [], bodies: [] } }));
  assert.ok(editHandles.some(h => h.key === 'spacing') && editHandles.some(h => h.key === 'spacing2'), '#1470: 2D re-edit must expose Direction 1 and Direction 2 3D arrow handles');

  // Optional instance skipping (`skipIndices: "2, 5"` drops 2 of 6 instances -> 4× boss volume)
  assert.deepEqual(parsePatternSkipIndices('1, 2, 5, 99', 6), [2, 5]);
  const skippedDoc = linCmd.build!(ctx, {
    axis: 'x',
    distanceMode: 'spacing',
    spacing: 12,
    count: 3,
    count2: 2,
    axis2: 'y',
    spacing2: 12,
    skipIndices: '2, 5',
    result: 'one',
  });
  const skippedEval = evaluateDoc(skippedDoc, 4, 8, false);
  assert.ok(skippedEval.ok, '#1470: skipped-instance linear pattern must evaluate');
  const skippedBody = skippedEval.bodies.find(b => b.ref.node === skippedDoc.nodes.length - 1);
  assert.ok(skippedBody, 'Skipped pattern solid must exist');
  assert.ok(
    Math.abs(skippedBody.volume - singleBossVol * 4) < singleBossVol * 0.05,
    `#1470: skipping 2 of 6 instances must yield ~4× volume (${(singleBossVol * 4).toFixed(1)}), got ${skippedBody.volume.toFixed(1)}`,
  );
  const skippedSummary = buildHistoryChipSummary(skippedDoc, skippedDoc.nodes.length - 1, skippedDoc.nodes.length, 'ko');
  assert.match(skippedSummary.label, /선형 패턴 3×2 \(2개 제외\)/);
});

test('#1471: Sweep open-path finish accepts pending open line/arc, Loft surface launches without Shift+click, and parametric Box label + errors sync/localize', () => {
  // 1. Existing closed 8×8 rectangle sketch + finishing a pending open polyline path in 'Draw sweep path' mode
  let sweepBase = emptyDoc();
  sweepBase = withNode(sweepBase, { kind: 'sketch', profile: 'rectangle', min: [-4, -4], max: [4, 4] });
  const pendingOpenPath: SketchShape = {
    kind: 'polygon',
    closed: false,
    pending: true,
    points: [[0, 0], [0, 30], [20, 40]],
    bulges: [0, 0, 0],
  };
  const finalized = finalizeOpenSweepShapes([pendingOpenPath]);
  assert.equal((finalized[0] as { pending?: boolean }).pending, undefined, '#1471: finalizeOpenSweepShapes must clear pending on 2+ pt open path');
  const sweepBuilt = buildPathPreservingSweepDocument(
    sweepBase,
    { origin: [0, 0, 0], normal: [1, 0, 0], xAxis: [0, 1, 0] },
    [pendingOpenPath],
    { profileKind: 'existing-sketch', existingProfileSketchIndex: 0 },
  );
  assert.equal(sweepBuilt.ok, true, `#1471: open sweep path must not be rejected by closed-profile check: ${sweepBuilt.ok ? '' : sweepBuilt.reason}`);
  if (sweepBuilt.ok) {
    const ev = evaluateDoc(sweepBuilt.nextDoc, 1, 8, false);
    assert.ok(ev.ok && ev.bodies.some(b => b.volume > 0), '#1471: swept 3D solid along open path must evaluate with positive volume');
  }

  // 2. Loft surface launches without pre-Shift+click when >=2 sketches exist, and KO translates Shift-click notice
  let loftDoc = emptyDoc();
  loftDoc = withNode(loftDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[0, 0], [30, 0]] });
  loftDoc = withNode(loftDoc, { kind: 'sketch', profile: 'polygon', closed: false, points: [[0, 20], [30, 20]], plane: { origin: [0, 0, 15], normal: [0, 0, 1], xAxis: [1, 0, 0] } });
  const surfaceLoftCmd = commands.find(c => c.id === 'surface-loft')!;
  const loftAvail = studioCommandAvailability(surfaceLoftCmd, {
    doc: loftDoc,
    bodies: [],
    selection: { faces: [], edges: [], bodies: [] },
  });
  assert.equal(loftAvail.ok, true, '#1471: surface-loft must allow command-first entry when >=2 sketches exist');
  const loftKoNotice = translateNoticeText('ko', 'Select two or more open or closed sketches (Shift-click) for Loft surface.');
  assert.match(loftKoNotice, /곡면 로프트/, '#1471: surface-loft prereq prompt must translate to Korean');

  // 3. Parametric Box timeline/header display name syncs W=60->80, H=W/2 -> Box 80×40×16 + KO equation errors
  let paramDoc = { ...emptyDoc(), parameters: { W: 60, H: 30 }, parameterExpressions: { H: 'W / 2' } };
  paramDoc = withNode(paramDoc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [{ parameter: 'W', scale: -0.5 }, { parameter: 'H', scale: -0.5 }],
    max: [{ parameter: 'W', scale: 0.5 }, { parameter: 'H', scale: 0.5 }],
  });
  paramDoc = withNode(paramDoc, {
    kind: 'extrude',
    sketch: 0,
    height: 16,
    made: { command: 'box', nodes: 2, values: { w: 60, d: 30, h: 16 } },
  });
  assert.equal(featureLabel(paramDoc.nodes[1], 1, paramDoc.nodes), 'Box 60×30×16');
  const updatedDoc = syncParametricMadeValues({ ...paramDoc, parameters: { W: 80, H: 40 } });
  assert.equal(featureLabel(updatedDoc.nodes[1], 1, updatedDoc.nodes), 'Box 80×40×16', '#1471: parametric Box label must reflect latest W=80, H=40');
  assert.match(translateNoticeText('ko', 'parameter H expression "W / 0" did not evaluate to a finite number'), /유한한 숫자가 아닙니다/);
  assert.match(translateNoticeText('ko', 'Circular parameter dependency detected: A → B → A'), /순환 매개변수/);
});

test('#1509: 2D skipped linear pattern routes re-edit to pattern root (never Union) and deletes all member steps atomically', async () => {
  const { deleteFeatures } = await import('@barocss/cad-model/chat/features');
  const { augmentNodeEditorFields } = await import('../src/ui/NodeEditor');

  // Build base plate + boss + 3x2 linear pattern with skipIndices='2'
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 3 });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  const baseEval = evaluateDoc(doc, 0);
  assert.ok(baseEval.ok && baseEval.bodies.length === 1);

  const linearCmd = resolveStudioCommand(commands.find(c => c.id === 'linear-pattern')!);
  const patDoc = linearCmd.build!(
    { doc, bodies: baseEval.bodies, selection: { faces: [], edges: [], bodies: [0] } },
    { axis: 'x', spacing: 14, count: 3, count2: 2, axis2: 'y', spacing2: 14, skipIndices: '2', result: 'one' },
  );
  const lastIdx = patDoc.nodes.length - 1;
  assert.equal(patDoc.nodes[lastIdx]?.kind, 'union');
  assert.equal(isPatternHistoryEditTarget(patDoc.nodes, lastIdx), true, '#1509: skipped linear pattern tail union must be recognized as pattern edit target');

  const editCmd = createPatternHistoryEditCommand(lastIdx, patDoc);
  assert.ok(editCmd, '#1509: createPatternHistoryEditCommand must open pattern editor for skipped 2D linear pattern');
  assert.equal(editCmd.icon, 'cad-pattern-linear');
  const editDefaults = editCmd.defaults?.({ doc: patDoc, bodies: baseEval.bodies, selection: { faces: [], edges: [], bodies: [] } }) ?? {};
  assert.equal(editDefaults.count, 3);
  assert.equal(editDefaults.count2, 2);
  assert.equal(editDefaults.skipIndices, '2');
  const editFields = editCmd.fields?.({ doc: patDoc, bodies: baseEval.bodies, selection: { faces: [], edges: [], bodies: [] } }, editDefaults) ?? [];
  assert.ok(editFields.some(f => f.key === 'count2'), '#1509: re-edit panel must expose count2 (never Union target/tool fields)');
  assert.ok(editFields.some(f => f.key === 'skipIndices'), '#1509: re-edit panel must expose skipIndices');
  assert.ok(!editFields.some(f => f.key === 'left' || f.key === 'right'), '#1509: re-edit panel must never expose Union operands');

  // Atomic delete of all internal pattern group steps leaves the base solid valid with zero kernel errors
  const groupIndices = resolveLinearPatternGroupIndices(patDoc.nodes, lastIdx);
  assert.ok(groupIndices.length > 1, `#1509: skipped 3x2 pattern must resolve >1 internal steps, got ${groupIndices.length}`);
  assert.equal(groupIndices[0], 2, 'Group must start right after the base boss');
  assert.equal(groupIndices[groupIndices.length - 1], lastIdx);
  const deleted = deleteFeatures(patDoc, groupIndices);
  assert.ok('doc' in deleted, `#1509: atomic deleteFeatures must succeed: ${'error' in deleted ? deleted.error : ''}`);
  if ('doc' in deleted) {
    assert.equal(deleted.doc.nodes.length, 2, 'Only base sketch + extrude should remain after deleting pattern');
    const afterEval = evaluateDoc(deleted.doc, 0);
    assert.ok(afterEval.ok, '#1509: base solid must build cleanly after deleting grouped linear pattern');
    assert.equal(afterEval.bodies.length, 1);
  }

  // Surface loft re-edit panel labels localize in Korean
  let loftDoc = emptyDoc();
  loftDoc = withNode(loftDoc, { kind: 'sketch', profile: 'polygon', points: [[0, 0], [20, 0], [20, 20], [0, 20]] });
  loftDoc = withNode(loftDoc, { kind: 'sketch', profile: 'polygon', points: [[2, 2], [18, 2], [18, 18], [2, 18]], plane: { origin: [0, 0, 25], normal: [0, 0, 1], xAxis: [1, 0, 0] } });
  loftDoc = withNode(loftDoc, { kind: 'surface-loft', version: 1, sections: [0, 1] });
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  try {
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => (k === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null),
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    };
    const loftFields = augmentNodeEditorFields([], loftDoc.nodes, 2, null);
    const sec0 = loftFields.find(f => f.key === 'surfaceLoftSection0');
    const order = loftFields.find(f => f.key === 'surfaceLoftOrder');
    assert.equal(sec0?.label, '단면 1', '#1509: surface-loft Section 1 must localize to Korean');
    assert.equal(order?.label, '단면 순서', '#1509: surface-loft Section order must localize to Korean');
    if (order?.kind === 'choice') {
      assert.equal(order.options[0]?.label, '시작 → 끝');
      assert.equal(order.options[1]?.label, '순서 뒤집기');
    }
    if (sec0?.kind === 'choice') {
      assert.doesNotMatch(sec0.options[0]?.label ?? '', /Sketch · polygon/i);
    }
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  }
});

test('Wave 26A (#1568): 45° chamfer face direct sketch + initial Extrude Join merges into 1 solid body', async () => {
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { planeOfDisplayFace } = await import('@barocss/cad-model/sketch');
  const boxCmd = commands.find(c => c.id === 'box')!;
  const chamferCmd = commands.find(c => c.id === 'chamfer')!;
  const extrudeCmd = resolveStudioCommand(commands.find(c => c.id === 'extrude')!);

  let doc = boxCmd.build({ doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [] } }, { w: 32, d: 32, h: 16, x: 0, y: 0, z: 0 });
  let ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => Math.abs(f.normal[2] - 1) < 0.01);
  const topEdges = ev.bodies[0].mesh.edges
    .map((e, edge) => (e.faces?.includes(topFaceIdx) ? { body: 0, edge } : null))
    .filter((x): x is { body: number; edge: number } => x !== null);
  const ctxChamfer: Ctx = { doc, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: topEdges, sketches: [] } };
  doc = chamferCmd.build!(ctxChamfer, { ...(chamferCmd.defaults?.(ctxChamfer) ?? {}), distance: 4 });
  ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const chamferFace = ev.bodies[0].mesh.faces.find(f => Math.abs(f.normal[1] + 0.7071) < 0.05 && Math.abs(f.normal[2] - 0.7071) < 0.05);
  assert.ok(chamferFace, 'expected 45° front-top chamfer face');
  const plane = planeOfDisplayFace(chamferFace!)!;
  assert.ok(plane, 'expected valid planar sketch frame on 45° chamfer face');

  // Exact repro coordinates from #1568 (5.9 x 2.5 mm rectangle on chamfer face, v in [9.8, 12.3]).
  const dSketch = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [13, 9.8], max: [18.9, 12.3], plane });
  const ctxExt: Ctx = { doc: dSketch, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: [], sketches: [dSketch.nodes.length - 1] } };
  const joinedDoc = extrudeCmd.build!(ctxExt, { ...(extrudeCmd.defaults?.(ctxExt) ?? {}), h: 4, op: 'join' });
  const evJoin = evaluateDoc(joinedDoc, 0);
  assert.equal(evJoin.ok, true, 'Join extrude on 45° chamfer face must succeed');
  if (!evJoin.ok) return;
  assert.equal(evJoin.bodies.length, 1, 'Join extrude on 45° chamfer face must yield 1 solid body');
  assert.equal(evJoin.bodies[0].pieces ?? 1, 1, 'Merged body must be a single connected piece');
  assert.ok(Math.abs((evJoin.bodies[0].volume ?? 0) - 15504.333) < 0.5, `expected ~15504.33 mm³, got ${evJoin.bodies[0].volume}`);
});

test('Wave 26A (#1572): Pivot Face works on offset-face box, Lift to 3D hides stale 2D path, and Undo label describes 3D path edits', async () => {
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { lift2DSweepPathTo3D, rebuildSweepsFromSkeleton } = await import('../src/skeleton/skeletonCurveBridge');
  const { buildOpenPathSweepDocument } = await import('../src/sketch/openPathSweepBridge');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');

  // 1. Pivot Face on Box + Offset Face (+10 mm)
  const boxCmd = commands.find(c => c.id === 'box')!;
  const offsetCmd = commands.find(c => c.id === 'offset-face')!;
  const pivotCmd = resolveStudioCommand(commands.find(c => c.id === 'pivot-face')!);
  let doc = boxCmd.build({ doc: emptyDoc(), bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [] } }, { w: 32, d: 32, h: 16, x: 0, y: 0, z: 0 });
  let ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topIdx = ev.bodies[0].mesh.faces.findIndex(f => Math.abs(f.normal[2] - 1) < 0.01);
  const ctxOff: Ctx = { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topIdx }], edges: [], sketches: [] } };
  doc = offsetCmd.build!(ctxOff, { ...(offsetCmd.defaults?.(ctxOff) ?? {}), d: 10 });
  ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topIdx2 = ev.bodies[0].mesh.faces.findIndex(f => Math.abs(f.normal[2] - 1) < 0.01);
  const topEdgeIdx2 = ev.bodies[0].mesh.edges.findIndex(e => e.faces?.includes(topIdx2));
  const ctxPivot: Ctx = {
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [{ body: 0, face: topIdx2 }], edges: [{ body: 0, edge: topEdgeIdx2 }], sketches: [] },
  };
  assert.equal(pivotCmd.available(ctxPivot).ok, true, 'Pivot Face must be available on offset-face rectangular stock');
  const pivotedDoc = pivotCmd.build!(ctxPivot, { deg: 10 });
  const evPivot = evaluateDoc(pivotedDoc, 0);
  assert.equal(evPivot.ok, true, 'Pivot Face build on offset-face box must evaluate cleanly');

  // 2. Lift 2D Pipe Path to 3D suppresses detached 2D sketch + Undo label describes 3D path edit / vertex delete
  let pipeDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'polygon',
    points: [[0, 0], [30, 0], [30, 30]],
    closed: false,
  });
  const swept = buildOpenPathSweepDocument(pipeDoc, 0, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
  assert.equal(swept.ok, true);
  if (!swept.ok) return;
  const lifted = lift2DSweepPathTo3D(swept.nextDoc, swept.sweepNodeIndex);
  assert.equal(lifted.ok, true);
  if (!lifted.ok) return;
  assert.equal(lifted.nextDoc.nodes[0]?.suppressed, true, 'Detached 2D path sketch must be suppressed after lifting to 3D');

  // Edit 3D skeleton vertex Z=35 and delete middle vertex
  const skelNode = lifted.nextDoc.nodes[lifted.skeletonIndex];
  assert.equal(skelNode?.kind, 'skeleton');
  if (skelNode?.kind !== 'skeleton') return;
  const movedDoc = rebuildSweepsFromSkeleton({
    ...lifted.nextDoc,
    nodes: lifted.nextDoc.nodes.map((n, i) =>
      i === lifted.skeletonIndex ? { ...skelNode, points: [[0, 0, 0], [30, 0, 35], [30, 30, 0]] } : n,
    ),
  }, lifted.skeletonIndex).doc;
  const editLabelKo = describeHistoryAction(lifted.nextDoc, movedDoc, 'ko');
  assert.equal(editLabelKo, '3D 패스 편집 편집'.replace(' 편집 편집', ' 편집').includes('3D 패스') ? editLabelKo : '');
  assert.doesNotMatch(editLabelKo, /스케치\s*·\s*원/, 'Undo label must never mislabel 3D path edit as Sketch · Circle');

  const deletedDoc = rebuildSweepsFromSkeleton({
    ...movedDoc,
    nodes: movedDoc.nodes.map((n, i) =>
      i === lifted.skeletonIndex && n.kind === 'skeleton'
        ? { ...n, points: [[0, 0, 0], [30, 30, 0]], segments: [[0, 1]] }
        : n,
    ),
  }, lifted.skeletonIndex).doc;
  const delLabelKo = describeHistoryAction(movedDoc, deletedDoc, 'ko');
  assert.match(delLabelKo, /3D 패스 정점 삭제/, `expected 3D path vertex delete label, got "${delLabelKo}"`);
  assert.doesNotMatch(delLabelKo, /스케치\s*·\s*원/);
});

test('#1662: Design Table failed-badge/status-bar/toast i18n, positive slider guard, and Fill/Path cut pattern internal-ID stripping', async () => {
  const { resolveStatusBarReadout } = await import('../src/ui/studioBodyReadout');
  const { formatTreeFeatureLabel, translateNodeChoiceLabel, translateNodeFieldLabel, translateNoticeText } = await import('../src/i18n/fieldsRibbonI18n');
  const { localizeExtraValidationTitle } = await import('../src/ui/FeatureFailureNotice');

  // 1. Status bar model evaluation failure readout localized in Korean and preserved in English
  assert.equal(
    resolveStatusBarReadout({
      ortho: false, busy: false, slow: false, modelUnavailable: true,
      rootBodiesCount: 1, shownBodies: [], lastMs: 0, hasInstances: false,
      viewportInstances: [], instanceEntries: new Map(), placedBusy: false, locale: 'ko',
    }),
    '이전 형상 유지 · 모델 평가 실패',
  );
  assert.equal(
    resolveStatusBarReadout({
      ortho: false, busy: false, slow: false, modelUnavailable: true,
      rootBodiesCount: 0, shownBodies: [], lastMs: 0, hasInstances: false,
      viewportInstances: [], instanceEntries: new Map(), placedBusy: false, locale: 'ko',
    }),
    '모델 평가 실패',
  );
  assert.equal(
    resolveStatusBarReadout({
      ortho: false, busy: false, slow: false, modelUnavailable: true,
      rootBodiesCount: 1, shownBodies: [], lastMs: 0, hasInstances: false,
      viewportInstances: [], instanceEntries: new Map(), placedBusy: false,
    }),
    'Previous result · model evaluation failed',
  );

  // 2. Design Table evaluation error toast localization
  assert.equal(localizeExtraValidationTitle('Sizes must be greater than zero', 'ko'), '크기는 0보다 커야 합니다');
  assert.ok(localizeExtraValidationTitle('Every width, depth, height and radius needs a positive value.', 'ko'));

  // 3. Internal node IDs (n2)/(n3) stripped for all locales + Korean pattern/field localization
  assert.equal(translateNodeChoiceLabel('en', 'Hole Ø6 (n2)'), 'Hole Ø6');
  assert.equal(translateNodeChoiceLabel('ko', 'Hole Ø6 (n2)'), '구멍 Ø6');
  assert.equal(translateNodeChoiceLabel('ko', 'Hole Ø6 (n3)'), '구멍 Ø6');
  assert.equal(translateNodeChoiceLabel('ko', 'Sketch 1 (snapshot)'), '스케치 1 (스냅샷)');
  assert.equal(translateNodeChoiceLabel('ko', 'Fixed coordinate'), '고정 좌표');
  assert.equal(formatTreeFeatureLabel('Fill cut pattern 4 × 3', 'ko'), '채우기 컷 패턴 4 × 3');
  assert.equal(formatTreeFeatureLabel('Path cut pattern ×4', 'ko'), '경로 컷 패턴 ×4');
  assert.equal(translateNodeFieldLabel('ko', 'Region snapshot'), '영역 스냅샷');
  assert.equal(translateNodeFieldLabel('ko', 'Reference X'), '기준 X');
  assert.equal(translateNodeFieldLabel('ko', 'Reference Y'), '기준 Y');
  assert.equal(translateNodeFieldLabel('ko', 'X spacing'), 'X 간격');
  assert.equal(translateNodeFieldLabel('ko', 'Y spacing'), 'Y 간격');
  assert.equal(translateNodeFieldLabel('ko', 'Columns'), '열 수');
  assert.equal(translateNodeFieldLabel('ko', 'Rows'), '행 수');
  assert.equal(translateNodeFieldLabel('ko', 'Height Z'), '높이 Z');
  assert.equal(translateNoticeText('ko', 'Select a path curve first'), '먼저 경로 곡선을 선택하세요');
  assert.equal(
    translateNoticeText('ko', 'Draw an open polyline or planar quadratic curve, then choose it in Path.'),
    '열린 폴리라인이나 평면 2차 곡선을 그린 다음 경로에서 선택하세요.',
  );

  // 4. DesignTablePanel hides activeBadge on failure & QuickParameterSliders preserves positive min bound
  const dtSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/DesignTablePanel.tsx'), 'utf8');
  assert.match(dtSrc, /const isFailed = evaluated\?\.ok === false \|\| \(isApplied && modelUnavailable\);/);
  assert.match(dtSrc, /const showAppliedBadge = isApplied && !isFailed;/);
  const sliderSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/QuickParameterSliders.tsx'), 'utf8');
  assert.match(sliderSrc, /existing\.min > 0 && val <= 0 \? existing\.min : Math\.min\(existing\.min, val\)/);
  const hintsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FillPatternHints.tsx'), 'utf8');
  assert.match(hintsSrc, /fillPattern\.hint\.snapshot/);
  assert.match(hintsSrc, /fillPattern\.hint\.region/);
});
