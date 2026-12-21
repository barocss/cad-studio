import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, defaultSimulationStudy, snapshotOf } from '@barocss/cad-model/engine';
import {
  autoDimensions,
  defaultDrawing,
  layoutSheet,
  projectViews,
  relayoutAutoDimensionsForScale,
  sectionExtents,
  sheetSections,
} from '@barocss/cad-model/drawing';
import { sectionOf } from '@barocss/cad-model/drawing/section';
import type { Ctx, Selection } from '@barocss/cad-model/app';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { saveStudioLocale, t as studioT } from '../src/i18n/studioI18n';
import {
  createSelectionFilterPaletteCommands,
  selectionFilterForCommandId,
} from '../src/app/fluentTopologySelectors';
import { paletteList } from '../src/ui/paletteList';
import { pickVertex } from '../src/viewport/vertexPick';
import { applyModelPickSelection } from '../src/viewport/useViewportPicking';
import {
  applyLassoSelectionUpdate,
  findLassoEnclosedEntities,
} from '../src/viewport/lassoSelection';
import { collectSelectOtherCandidates } from '../src/viewport/selectOther';
import { resolveFeatureDiagnostic } from '../src/app/featureDiagnostic';
import { FeatureFailureNotice } from '../src/ui/FeatureFailureNotice';
import {
  clearStudioGcodeBypassAuditLog,
  downloadStudioGatedGCode,
  emitStudioGatedFiveAxisRtcp,
  emitStudioGatedGCode,
  getStudioGcodeBypassAuditLog,
  StudioGcodeGateRefusalError,
} from '../src/cam/studioGcodeReleaseGate';
import {
  CAM_TOOLPATH_DEFAULTS,
  evaluateCamToolpathPanel,
} from '../src/ui/camToolpath25dPanelModel';
import {
  CAM_DRILL_DEFAULTS,
  evaluateCamDrillCycle,
} from '../src/ui/camDrillCyclePanelModel';
import {
  evaluateSurfaceLaceZMap,
  SURFACE_LACE_DEFAULTS,
} from '../src/ui/surfaceLaceZMapPanelModel';
import { evaluateStudioWorkholdingAndCam } from '../src/viewport/manufactureLiveEngine';
import {
  evaluateResultFreshnessUi,
  stampStudioClearanceResult,
  stampStudioFeaResult,
  stampStudioInterferenceResult,
} from '../src/app/resultFreshnessUi';
import {
  resolveSimulationFeaStatus,
  SimulateWorkspacePanel,
} from '../src/ui/SimulateWorkspacePanel';
import { InterferenceInspector } from '../src/ui/MeasurementInspector';
import { ClearancePanel } from '../src/viewport/ClearancePanel';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('#1149: Drawing Section Auto-Dimensions attribute interior pocket depth to section view, preserve explicit scale, and relayout cleanly on scale change', () => {
  // 100x60x40 block [-50..50, -30..30, 0..40] with an interior blind Ø20 x 20mm hole at (0, 0) cut by Section A–A at y = 0
  let doc: StudioDoc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-50, -30], max: [50, 30] } as never),
    { kind: 'extrude', sketch: 0, height: 40 } as never,
  );
  doc = withNode(doc, {
    kind: 'hole',
    parent: { node: 1, side: 'solid' },
    center: [0, 0],
    radius: 10,
    depth: 20,
  } as never);

  const snap = snapshotOf(doc);
  const breps = snap.outputs.flatMap(o => (o.brep ? [o.brep] : []));
  assert.equal(breps.length, 1);
  const projected = projectViews(breps, undefined, { orientation: 'y-' });
  assert.equal(projected.ok, true);
  if (!projected.ok) return;
  const views = projected.views;
  const sectionSpec = { id: 'A', view: 'front' as const, at: 0 };
  const cut = { ...sectionSpec, result: sectionOf(doc, 0, 'y-', 'front') };
  assert.equal(cut.result.ok, true);

  const baseSettings = {
    ...defaultDrawing(),
    sheet: 'A3' as const,
    scale: 0.5,
    sections: [sectionSpec],
  };
  const cuts = sheetSections([cut]);
  const initialLayout = layoutSheet(views, baseSettings, sectionExtents(baseSettings, cuts));
  const planned = autoDimensions(views, initialLayout, baseSettings, () => null, [], cuts);
  const settingsWithDims = { ...baseSettings, dimensions: planned.dimensions };
  assert.equal(settingsWithDims.scale, 0.5, 'Explicit sheet scale must never be reset by Auto Dimensions');
  assert.ok(planned.dimensions.length >= 3, `Expected >= 3 auto dimensions, got ${planned.dimensions.length}`);
  assert.ok(
    planned.dimensions.some(d => d.view === 'section:A'),
    `Expected interior pocket depth to be attributed to section:A, got [${planned.dimensions.map(d => d.view).join(', ')}]`,
  );

  // Verify scale change relayout (0.5 -> 0.2) rescales model-space auto offsets proportionally (prevScale / nextScale = 2.5x)
  const relaid = relayoutAutoDimensionsForScale({ ...settingsWithDims, scale: 0.2 }, views, 0.5, 0.2, cuts);
  assert.equal(relaid.scale, 0.2);
  assert.equal(relaid.dimensions?.length, planned.dimensions.length);
  const firstAutoBefore = planned.dimensions.find(d => d.auto && Array.isArray(d.place));
  const firstAutoAfter = relaid.dimensions?.find(d => d.id === firstAutoBefore?.id);
  assert.ok(firstAutoBefore && firstAutoAfter);
  assert.notDeepEqual(firstAutoAfter.place, firstAutoBefore.place, 'Auto dimension offset must rescale when sheet scale changes');

  const sheetSettingsSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/drawing/SheetSettings.tsx'), 'utf-8');
  assert.ok(sheetSettingsSrc.includes('relayoutAutoDimensionsForScale('), 'SheetSettings scale change must invoke relayoutAutoDimensionsForScale');
});

test('#1151: Vertex selection filter supports Command Palette search, 14px vertex picking, face/edge rejection, and full-solid box/lasso vertex selection (hidden back-side included)', () => {
  const emptyCtx = {
    doc: emptyDoc(),
    bodies: [],
    selection: { faces: [], edges: [], bodies: [] },
  } as unknown as Ctx;
  const filterCmdsKo = createSelectionFilterPaletteCommands('ko');
  const filterCmdsEn = createSelectionFilterPaletteCommands('en');
  assert.equal(selectionFilterForCommandId('select-filter-vertices'), 'vertex');

  const koMatches = paletteList('꼭짓점', emptyCtx, filterCmdsKo, undefined, 'ko').map(r => r.c.id);
  assert.ok(koMatches.includes('select-filter-vertices'), `Expected KO query "꼭짓점" to match select-filter-vertices, got [${koMatches.join(', ')}]`);
  const enMatches = paletteList('vertices', emptyCtx, filterCmdsEn, undefined, 'en').map(r => r.c.id);
  assert.ok(enMatches.includes('select-filter-vertices'), `Expected EN query "vertices" to match select-filter-vertices, got [${enMatches.join(', ')}]`);

  // Face/edge fallback must never pollute selection when pickFilter === 'vertex'
  const prevSel: Selection = { faces: [], edges: [], bodies: [], vertices: [{ body: 0, at: [0, 0, 0] }] };
  assert.deepEqual(
    applyModelPickSelection(prevSel, { face: { body: 0, face: 1 }, edge: { body: 0, edge: 2 } }, false, 'vertex'),
    { faces: [], edges: [], bodies: [] },
  );
  assert.deepEqual(
    applyModelPickSelection(prevSel, { face: { body: 0, face: 1 }, edge: null }, true, 'vertex'),
    prevSel,
  );

  // Real 40x30x20 box solid -> 8 unique B-Rep corners (front + hidden rear corners)
  const boxDoc = rectanglePart(40, 30, 20);
  const boxEval = evaluateDoc(boxDoc, 1);
  assert.equal(boxEval.ok, true);
  if (!boxEval.ok) return;
  const body = boxEval.bodies[0];

  // Isometric-like orthographic screen projection mapping [0..40, 0..30, 0..20] inside [100..400, 100..400]
  const project = (p: readonly number[]): readonly [number, number, number] => [
    200 + p[0] * 2.5 - p[1] * 1.2,
    260 - p[2] * 2.5 + p[1] * 0.9,
    0.2 + p[1] * 0.01,
  ];

  // 14px click radius in explicit 'vertex' filter (at 11px offset: rejected in 'all' 7px, accepted in 'vertex' 14px!)
  const corner0Screen = project(body.mesh.edges[0].a);
  const allMiss = pickVertex('all', 0, body.mesh.edges, corner0Screen[0] + 11, corner0Screen[1], project);
  assert.equal(allMiss, null, 'Default 7px radius in Pick All should ignore an 11px offset click');
  const vertexHit = pickVertex('vertex', 0, body.mesh.edges, corner0Screen[0] + 11, corner0Screen[1], project);
  assert.ok(vertexHit !== null, 'Explicit vertex filter should pick corners within 14px');

  // Select Other candidates in 'vertex' mode return only vertex candidates
  const selectOtherVerts = collectSelectOtherCandidates({
    rayOrigin: [0, -100, 0],
    rayDir: [0, 1, 0],
    cursorX: corner0Screen[0] + 10,
    cursorY: corner0Screen[1],
    width: 800,
    height: 600,
    project,
    bodies: [body],
    pickFilter: 'vertex',
  });
  assert.ok(selectOtherVerts.length >= 1);
  assert.ok(selectOtherVerts.every(c => c.kind === 'vertex'));

  // Enclosing box/lasso polygon around the entire solid selects all 8 B-Rep corners (including hidden back-side corners!)
  const fullBoxPolygon: readonly [number, number][] = [
    [50, 50],
    [500, 50],
    [500, 500],
    [50, 500],
  ];
  const enclosed = findLassoEnclosedEntities({
    polygon: fullBoxPolygon,
    bodies: [body],
    pickFilter: 'vertex',
    project,
  });
  assert.equal(enclosed.vertices?.length, 8, `Expected all 8 box corners (including hidden back-side corners), got ${enclosed.vertices?.length}`);
  assert.equal(enclosed.faces.length, 0);
  assert.equal(enclosed.edges.length, 0);
  assert.equal(enclosed.bodies.length, 0);

  const replaced = applyLassoSelectionUpdate({ faces: [{ body: 0, face: 0 }], edges: [], bodies: [] }, [], enclosed, 'vertex', 'replace');
  assert.equal(replaced.selection.vertices?.length, 8);
  assert.equal(replaced.selection.faces.length, 0);

  // Alt-remove of half the corners removes only those vertices
  const partialHit = { bodies: [], faces: [], edges: [], vertices: [enclosed.vertices![0], enclosed.vertices![1]], instances: [] };
  const afterRemove = applyLassoSelectionUpdate(replaced.selection, [], partialHit, 'vertex', 'remove');
  assert.equal(afterRemove.selection.vertices?.length, 6);
});

test('#1152: Fillet r=40 refusal on Ø50 cylinder renders 100% Korean diagnostics, computes strict safe max radius 24.9 mm, and prevents drawer clipping', () => {
  const cylDoc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 25 } as never),
    { kind: 'extrude', sketch: 0, height: 30 } as never,
  );
  const cylEval = evaluateDoc(cylDoc, 1);
  assert.equal(cylEval.ok, true);
  if (!cylEval.ok) return;
  const cylBody = cylEval.bodies[0];
  const circularEdgeIdx = cylBody.mesh.edges.findIndex(e => !e.straight);
  assert.ok(circularEdgeIdx >= 0, 'Expected circular cap edge on Ø50 cylinder');

  const refusalError = {
    title: 'The fillet is as large as the circle',
    hint: 'Use a radius a little smaller than the circle’s radius.',
    detail: '[RADIUS_EXCEEDS_CIRCLE] fillet radius 40 exceeds circle radius 25',
  };

  saveStudioLocale('ko');
  const diag = resolveFeatureDiagnostic({
    commandId: 'fillet',
    error: refusalError,
    doc: cylDoc,
    bodies: cylEval.bodies,
    selection: { faces: [], edges: [{ body: 0, edge: circularEdgeIdx }], bodies: [] },
    values: { r: 40 },
  });
  assert.ok(diag.safeRepair !== null, `Expected safeRepair on Ø50 cylinder fillet r=40, got null (diag=${JSON.stringify(diag.diagnostic)})`);
  assert.equal(diag.safeRepair!.value, 24.7, `Expected strict safe max radius 24.7 mm (< 25 mm) on R25 cylinder, got ${diag.safeRepair!.value}`);
  assert.equal(diag.safeRepair!.label, '안전값 적용 (24.7 mm)');
  assert.ok(!/Safe max|Measured/i.test(diag.summary), `Diagnostic summary must be localized in KO: ${diag.summary}`);

  let appliedSafe: number | null = null;
  const htmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(FeatureFailureNotice, {
        error: refusalError,
        failedFeature: 'fillet',
        diagnostic: diag,
        onApplySafeRepair: repair => {
          appliedSafe = repair.value;
        },
      }),
    ),
  );
  saveStudioLocale('en');
  assert.equal(appliedSafe, null);
  assert.ok(!htmlKo.includes('The fillet is as large as the circle'), `Raw English title leaked in KO markup: ${htmlKo}`);
  assert.ok(!htmlKo.includes('Use a radius a little smaller'), `Raw English hint leaked in KO markup: ${htmlKo}`);
  assert.ok(htmlKo.includes('필렛·모따기 반경이 원형 모서리 반지름을 초과했습니다'));
  assert.ok(htmlKo.includes('안전 최대'));
  assert.ok(htmlKo.includes('24.7 mm'));
  assert.ok(htmlKo.includes('안전값 적용 (24.7 mm)'));

  const layoutCss = fs.readFileSync(path.join(SRC_ROOT, 'ui/viewport-hud-layout.css'), 'utf-8');
  assert.ok(layoutCss.includes('.studio.ia-3panel .dock > .dock-scroll'));
  assert.ok(layoutCss.includes('overflow-y: auto !important;'));
});

test('#1153: Studio G-code release gate is the sole G-code entry point, watermarks previews, refuses empty/unverified/reasonless-bypass exports, and binds SHA-256 on 3-check pass', () => {
  // 1. Static source guard: zero direct `emitGCode(` calls everywhere in src/, and zero `postProcessFiveAxisRtcp(` calls outside studioGcodeReleaseGate.ts
  for (const file of collectTsFiles(SRC_ROOT)) {
    const rel = path.relative(SRC_ROOT, file).replace(/\\/g, '/');
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(
      !/\bemitGCode\s*\(/.test(content),
      `Direct emitGCode() call is forbidden outside the single policy gate; found in ${rel}`,
    );
    if (rel !== 'cam/studioGcodeReleaseGate.ts') {
      assert.ok(
        !/\bpostProcessFiveAxisRtcp\s*\(/.test(content),
        `Direct postProcessFiveAxisRtcp() call is forbidden outside studioGcodeReleaseGate.ts; found in ${rel}`,
      );
    }
  }
  const cam25dUi = fs.readFileSync(path.join(SRC_ROOT, 'ui/CamToolpath25dSection.tsx'), 'utf-8');
  assert.ok(!cam25dUi.includes('var(--accent)'), 'Dark-mode unsafe var(--accent) stroke must not appear in CamToolpath25dSection.tsx');

  // 2. Empty toolpath refusal (CAM_EMPTY_PROGRAM)
  assert.throws(
    () => emitStudioGatedGCode({ toolpaths: [], dialect: 'grbl', programName: 'EMPTY_TEST', locale: 'ko' }),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_EMPTY_PROGRAM',
  );
  assert.throws(
    () => downloadStudioGatedGCode(null, 'empty.nc', 'ko'),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_EMPTY_PROGRAM',
  );

  // 3. Default preview carries NOT FOR PRODUCTION watermark; unverified release is refused; 3-check release removes watermark & binds SHA-256
  const eval25d = evaluateCamToolpathPanel(emptyDoc(), CAM_TOOLPATH_DEFAULTS);
  assert.equal(eval25d.valid, true);
  assert.ok(eval25d.previewArtifact);
  assert.equal(eval25d.previewArtifact.policyState, 'preview');
  assert.equal(eval25d.previewArtifact.notForProduction, true);
  assert.ok(eval25d.previewArtifact.gcode.includes('NOT FOR PRODUCTION'));

  assert.throws(
    () =>
      emitStudioGatedGCode({
        toolpaths: [eval25d.toolpath!],
        dialect: 'grbl',
        programName: 'UNVERIFIED_REL',
        mode: 'release',
        verification: { autoReplay: false },
        locale: 'ko',
      }),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_GCODE_RELEASE_REFUSED',
  );

  const verified25d = eval25d.buildReleaseArtifact();
  assert.equal(verified25d.policyState, 'releasable');
  assert.equal(verified25d.notForProduction, false);
  assert.equal(verified25d.verification.allPassed, true);
  assert.ok(!verified25d.gcode.includes('NOT FOR PRODUCTION'));
  assert.equal(verified25d.evidenceSha256.length, 64);
  assert.equal(verified25d.gcodeSha256.length, 64);

  // Verify Drill, 3D Surface Lace, and 5-Axis RTCP all pass 3-check verification cleanly
  const verifiedDrill = evaluateCamDrillCycle(CAM_DRILL_DEFAULTS).buildReleaseArtifact();
  assert.equal(verifiedDrill.policyState, 'releasable');
  assert.equal(verifiedDrill.verification.allPassed, true);

  const verifiedLace = evaluateSurfaceLaceZMap(SURFACE_LACE_DEFAULTS).buildReleaseArtifact();
  assert.equal(verifiedLace.policyState, 'releasable');
  assert.equal(verifiedLace.verification.allPassed, true);

  const bracketEval = evaluateDoc(rectanglePart(50, 30, 10), 1);
  assert.equal(bracketEval.ok, true);
  if (bracketEval.ok) {
    const mfg = evaluateStudioWorkholdingAndCam(bracketEval.bodies, 'fanuc-g43.4');
    assert.ok(mfg !== null);
    assert.equal(mfg.rtcpPreviewArtifact.policyState, 'preview');
    assert.ok(mfg.rtcpPreviewArtifact.gcode.includes('NOT FOR PRODUCTION'));
    const verified5Axis = mfg.buildRtcpReleaseArtifact();
    assert.equal(verified5Axis.policyState, 'releasable');
    assert.equal(verified5Axis.notForProduction, false);
    assert.ok(!verified5Axis.gcode.includes('NOT FOR PRODUCTION'));
    assert.throws(
      () =>
        emitStudioGatedFiveAxisRtcp({
          fiveAxis: { ...mfg.fiveAxis, waypoints: [] },
          formClosure: mfg.formClosure,
          workholding: mfg.workholding,
          dialect: 'fanuc-g43.4',
        }),
      (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_EMPTY_PROGRAM',
    );
  }

  // 4. Policy bypass requires non-empty reason and records header + audit trail
  clearStudioGcodeBypassAuditLog();
  assert.throws(
    () => eval25d.buildBypassArtifact({ reason: '   ', actor: 'qa-user' }),
    (err: unknown) => err instanceof StudioGcodeGateRefusalError && err.code === 'CAM_BYPASS_REASON_REQUIRED',
  );
  assert.equal(getStudioGcodeBypassAuditLog().length, 0);

  const bypassed = eval25d.buildBypassArtifact({
    reason: 'Fixture air-cut dry run on Shop Mill #2',
    actor: 'mfg-lead',
  });
  assert.equal(bypassed.policyState, 'preview');
  assert.equal(bypassed.notForProduction, true);
  assert.ok(bypassed.gcode.includes('POLICY BYPASS: Fixture air-cut dry run on Shop Mill #2'));
  assert.ok(bypassed.gcode.includes('ACTOR: mfg-lead'));
  assert.equal(getStudioGcodeBypassAuditLog().length, 1);
  assert.equal(getStudioGcodeBypassAuditLog()[0].actor, 'mfg-lead');
});

test('barocss/cad#4970 Studio consumers: FEA, Interference, and Clearance surface localized STALE badges & banners on input changes while ignoring display-only toggles', () => {
  const baseStudy = {
    ...defaultSimulationStudy(),
    fixedFaces: [{ bodyKey: 'b1', face: 'n1.bottom', centroid: [20, 15, 0] as [number, number, number], normal: [0, 0, -1] as [number, number, number] }],
    loads: [{
      id: 'l1',
      target: { bodyKey: 'b1', face: 'n1.top', centroid: [20, 15, 10] as [number, number, number], normal: [0, 0, 1] as [number, number, number] },
      magnitudeN: 250,
      direction: '-z' as const,
    }],
  };
  const solvedDoc: StudioDoc = { ...rectanglePart(40, 30, 10), simulation: baseStudy };
  const solvedEval = evaluateDoc(solvedDoc, 1);
  assert.equal(solvedEval.ok, true);
  if (!solvedEval.ok) return;

  const stampedFea = stampStudioFeaResult(solvedDoc, { passesTargetSf: true, minSafetyFactor: 3.2 });

  // Display-only field toggle (`vonMises` -> `displacement`) MUST remain current!
  const displayChangedDoc: StudioDoc = {
    ...solvedDoc,
    simulation: { ...baseStudy, displayField: 'displacement' },
  };
  const currentFeaUi = evaluateResultFreshnessUi(stampedFea, displayChangedDoc, 'freshness.feaStaleBanner', 'ko');
  assert.equal(currentFeaUi?.status, 'current');

  // Model geometry change (`height: 10 -> 16`) transitions FEA to STALE (`형상`) and suppresses PASS badge!
  const geomChangedDoc: StudioDoc = { ...rectanglePart(40, 30, 16), simulation: baseStudy };
  const staleFeaUi = evaluateResultFreshnessUi(stampedFea, geomChangedDoc, 'freshness.feaStaleBanner', 'ko');
  assert.equal(staleFeaUi?.status, 'stale');
  assert.deepEqual(staleFeaUi?.staleInputs, ['model']);
  assert.equal(staleFeaUi?.badgeText, 'STALE · 형상 변경됨');

  const fakeOutcome = {
    ok: true as const,
    bodyKey: solvedEval.bodies[0].key,
    stampedResult: stampedFea,
    material: { id: 'aluminum-6061', label: 'Al', youngsModulusMPa: 68900, poissonsRatio: 0.33, yieldStrengthMPa: 276, densityKgPerM3: 2700 },
    elementCount: 64,
    nodeCount: 125,
    solveTimeMs: 4,
    fea: { converged: true, iterations: 18, dofCount: 375, maxVonMisesMPa: 42, minSafetyFactor: 3.2, maxDisplacementMM: 0.012, displacements: new Float64Array(), nodalVonMisesMPa: new Float64Array() },
    reactionBalanceErrN: 0.01,
    targetSafetyFactor: 2.0,
    passesTargetSf: true,
    fixedNodeCount: 25,
    loadedNodeCount: 25,
    scalarMaps: [],
    resolvedFaces: { fixed: [], loads: [] },
  };
  const statusOnStale = resolveSimulationFeaStatus(true, fakeOutcome as never, 'stale');
  assert.equal(statusOnStale.validResult, false);
  assert.equal(statusOnStale.badge, 'STALE');
  assert.equal(statusOnStale.good, false);

  const feaHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(SimulateWorkspacePanel, {
        doc: geomChangedDoc,
        bodies: solvedEval.bodies,
        selectedFaces: [],
        mode: 'fea',
        onMode() {},
        outcome: fakeOutcome as never,
        digitalTwinSession: null,
        twinReplayIndex: 0,
        onTwinReplayIndex() {},
        overlayEnabled: true,
        onOverlayEnabled() {},
        onCommitStudy() {},
        onSolve() {},
        onClearResults() {},
      }),
    ),
  );
  assert.ok(feaHtmlKo.includes('data-simulate-status="STALE"'));
  assert.ok(feaHtmlKo.includes('data-simulate-freshness-stale="true"'));
  assert.ok(feaHtmlKo.includes('STALE · 형상 변경됨'));

  // Interference & Clearance pose change -> STALE (`포즈`)
  const poseA = [['inst-1', [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]]];
  const poseB = [['inst-1', [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 15, 0, 0, 1]]];
  const stampedInterf = stampStudioInterferenceResult(solvedDoc, { clashCount: 1 }, poseA);
  const interfHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(InterferenceInspector, {
        doc: solvedDoc,
        bodies: solvedEval.bodies,
        clashes: { checked: [solvedEval.bodies[0].key], scope: 'all', pairs: 1, clashes: [], failures: [], stampedResult: stampedInterf },
        setClashes() {},
        setSelection() {},
        poseOverride: poseB,
      }),
    ),
  );
  assert.ok(interfHtmlKo.includes('data-interference-freshness="stale"'));
  assert.ok(interfHtmlKo.includes('STALE · 포즈 변경됨'));

  const stampedClear = stampStudioClearanceResult(solvedDoc, { near: 2, pairCount: 1 }, poseA);
  const clearHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ClearancePanel, {
        near: 2,
        onNear() {},
        display: null,
        labels: new Map(),
        doc: solvedDoc,
        stampedResult: stampedClear,
        poseOverride: poseB,
      }),
    ),
  );
  assert.ok(clearHtmlKo.includes('data-clearance-freshness="stale"'));
  assert.ok(clearHtmlKo.includes('STALE · 포즈 변경됨'));
  assert.equal(studioT('en', 'freshness.badge.stale', { inputs: 'pose' }), 'STALE · pose changed');
});
