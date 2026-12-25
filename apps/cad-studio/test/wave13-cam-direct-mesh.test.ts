import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart, starterDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { dispatchTool, type ChatState } from '@barocss/cad-model/chat';
import { camPackage, type StockSolid } from '@barocss/cad-model/mfg';
import { refOf, commands, withLook } from '@barocss/cad-model/app';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { detectHollowDrainHole, isHollowOwnedShellNode } from '../src/features/mesh/meshConversionAndHollowGuards';
import { createHollowHistoryEditCommand, withFitMeshSectionEditHandles } from '../src/viewport/gizmos/historyEditGizmo';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { enMessages, koMessages } from '../src/i18n/locales/index';
import { CamPanel, isCamPlaybackBlocked } from '../src/viewport/CamPanel';
import { CamHeightfield } from '../src/viewport/camHeightfield';
import { CamOverlayGeometry } from '../src/viewport/camOverlayGeometry';
import { interpolateCamDisplayProgress, type CamState } from '../src/viewport/camPreview';
import type { CamDisplay } from '../src/viewport/camDisplay';
import {
  canPromoteDirectNode,
  findAllPromotableDirectNodes,
  listDocumentOutputKeys,
  listOutputFaceOptions,
  runDirectPushPull,
  runFreezeHistory,
  runPromoteDirectNode,
} from '../src/ui/directHistoryBridgePanelModel';
import {
  assessMeshBodyBrepConversion,
  convertMeshBodyToEditableBrepDoc,
  isMeshFacetedBody,
} from '../src/ui/meshToBrepFlowModel';
import { MeshToBrepConversionCard } from '../src/ui/MeshToBrepConversionCard';

const evaluate = async (doc: StudioDoc) => evaluateDoc(doc, 1);

async function buildPocketPart(): Promise<ChatState> {
  let s = { doc: emptyDoc(), bodies: [], turnBase: emptyDoc() } as unknown as ChatState;
  const calls: [string, Record<string, unknown>][] = [
    ['run_command', { command: 'box', values: { w: 120, d: 80, h: 20, x: 0, y: 0, z: 0 } }],
    ['run_command', { command: 'box', values: { w: 50, d: 30, h: 20, x: 35, y: 25, z: 12 } }],
    ['run_command', { command: 'difference', values: {}, bodies: ['b1', 'b3'] }],
  ];
  for (const [tool, args] of calls) {
    const r = await dispatchTool(s, tool, args, evaluate);
    assert.equal(r.isError, false, r.content);
    s = r.state;
  }
  return s;
}

function makeClosedBoxMeshDoc(w = 40, d = 30, h = 16): StudioDoc {
  const positions = [
    0, 0, 0,
    w, 0, 0,
    w, d, 0,
    0, d, 0,
    0, 0, h,
    w, 0, h,
    w, d, h,
    0, d, h,
  ];
  const indices = [
    0, 2, 1, 0, 3, 2, // bottom (-Z)
    4, 5, 6, 4, 6, 7, // top (+Z)
    0, 1, 5, 0, 5, 4, // front (-Y)
    1, 2, 6, 1, 6, 5, // right (+X)
    2, 3, 7, 2, 7, 6, // back (+Y)
    3, 0, 4, 3, 4, 7, // left (-X)
  ];
  return withNode(emptyDoc(), {
    kind: 'mesh',
    name: 'ImportedBracketMesh',
    unit: 'mm',
    representation: 'facets',
    positions,
    indices,
  });
}

function makeOpenBoxMeshDoc(): StudioDoc {
  // Missing the top (+Z) 2 triangles -> open boundary hole loop
  const positions = [
    0, 0, 0, 40, 0, 0, 40, 30, 0, 0, 30, 0,
    0, 0, 16, 40, 0, 16, 40, 30, 16, 0, 30, 16,
  ];
  const indices = [
    0, 2, 1, 0, 3, 2,
    0, 1, 5, 0, 5, 4,
    1, 2, 6, 1, 6, 5,
    2, 3, 7, 2, 7, 6,
    3, 0, 4, 3, 4, 7,
  ];
  return withNode(emptyDoc(), {
    kind: 'mesh',
    name: 'OpenScanSheet',
    unit: 'mm',
    representation: 'facets',
    positions,
    indices,
  });
}

test('Wave 13 (#1072): CAM heightfield & overlay distinguish machined cut floors/rims, retain overlay across 60-FPS progress ticks, and block playback when stock is unset', async () => {
  const built = await buildPocketPart();

  // 1. Unset stock (STOCK_NONE_LOADED): playback must be blocked despite moves being computed!
  const noStockPkg = camPackage(built.doc, built.bodies);
  assert.ok('refused' in noStockPkg.stock);
  const noStockCount = noStockPkg.setups[0]?.moves.length ?? 0;
  assert.ok(noStockCount > 0, 'setup moves exist even before stock is configured');
  const noStockState: CamState = {
    stage: 'error',
    display: null,
    package: noStockPkg,
    count: noStockCount,
    error: 'STOCK_NONE_LOADED: no stock loaded',
  };
  assert.equal(isCamPlaybackBlocked(noStockState), true);

  const noStockHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(CamPanel, {
        options: { setup: 0, progress: 0, cellPitch: 1 },
        onOptions() {},
        state: noStockState,
      }),
    ),
  );
  assert.match(noStockHtmlKo, /data-cam-playback-blocked="no-stock"/);
  assert.doesNotMatch(noStockHtmlKo, /대기 중 · 가공 프로그램이 아직 준비되지 않았습니다/);
  assert.match(noStockHtmlKo, /data-cam-play-toggle="true"[^>]*disabled/);

  // 2. Configured stock: start -> mid -> end progressive cutting produces growing machined mesh, cutRim, and live volume/ratio readout!
  const withStockDoc: StudioDoc = {
    ...built.doc,
    machining: {
      version: 1,
      stock: [{ id: 'B1', kind: 'block', size: [125, 85, 25], source: 'shop list' }],
    },
  } as StudioDoc;
  const pkg = camPackage(withStockDoc, built.bodies);
  assert.ok(!('refused' in pkg.stock));
  const setup = pkg.setups[0];
  const field = new CamHeightfield(pkg.stock as StockSolid, setup, pkg.tool, 1, built.bodies.map(b => b.mesh));

  const midIdx = Math.max(1, setup.moves.findIndex(m => m.kind === 'feed'));
  const rStart = field.evaluate(0);
  const rMid = field.evaluate(Math.min(setup.moves.length - 1, midIdx + Math.max(1, Math.floor((setup.moves.length - midIdx) * 0.4))));
  const rEnd = field.evaluate(setup.moves.length);

  assert.equal(rStart.removedVolume, 0);
  assert.equal(rStart.machined?.positions.length ?? 0, 0);
  assert.equal(rStart.cutRim?.length ?? 0, 0);
  assert.ok((rStart.totalStockVolume ?? 0) > 200000);

  assert.ok(rMid.removedVolume > 0 && rMid.removedVolume < rEnd.removedVolume, `rMid=${rMid.removedVolume}, rEnd=${rEnd.removedVolume}`);
  assert.ok((rMid.machined?.positions.length ?? 0) > 0, 'mid-playback must emit distinct machined surface triangles');
  assert.ok((rMid.cutRim?.length ?? 0) > 0, 'mid-playback must emit cut boundary rim segments');
  assert.ok((rEnd.machined?.positions.length ?? 0) > 0, 'end-playback must retain distinct machined pocket triangles');
  assert.ok((rEnd.cutRim?.length ?? 0) > 0, 'end-playback must retain machined pocket rim segments');

  const baseDisplay: CamDisplay = {
    request: 1,
    packageKey: 1,
    package: pkg,
    setupIndex: 0,
    setup,
    progress: Math.floor(setup.moves.length * 0.5),
    position: setup.moves[Math.floor(setup.moves.length * 0.5)].a,
    removal: rMid,
  };

  // 3. 60-FPS progress projection retains non-null display & removal while interpolating tool pose!
  const projected = interpolateCamDisplayProgress(baseDisplay, baseDisplay.progress + 0.5);
  assert.equal(projected.removal, rMid);
  assert.equal(projected.progress, baseDisplay.progress + 0.5);

  const overlay = new CamOverlayGeometry();
  const drawings = overlay.update(projected);
  const drawingNames = drawings.map(d => d.name);
  assert.ok(drawingNames.includes('stock'));
  assert.ok(drawingNames.includes('remaining'));
  assert.ok(drawingNames.includes('machined'));
  assert.ok(drawingNames.includes('cut:rim'));
  assert.ok(drawingNames.includes('tool:flute'));

  // 4. Ready Korean CamPanel shows localized move progress, live removed volume & remaining %, machined legend chip, and zero pending banner!
  const readyState: CamState = {
    stage: 'ready',
    display: projected,
    package: pkg,
    count: setup.moves.length,
  };
  assert.equal(isCamPlaybackBlocked(readyState), false);
  const readyHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(CamPanel, {
        options: { setup: 0, progress: projected.progress, cellPitch: 1 },
        onOptions() {},
        state: readyState,
      }),
    ),
  );
  assert.match(readyHtmlKo, /data-cam-removal-metrics="true"/);
  assert.match(readyHtmlKo, /제거 부피/);
  assert.match(readyHtmlKo, /잔여 소재/);
  assert.match(readyHtmlKo, /절삭된 면/);
  assert.doesNotMatch(readyHtmlKo, /대기 중 · 가공 프로그램이 아직 준비되지 않았습니다/);
});

test('Wave 13 (#1061): Main-workspace Direct Modeling completes Face Push/Pull -> Freeze History -> Push/Pull -> Promote to Parameter with Undo-safe StudioDoc nodes', () => {
  const doc0 = starterDoc();
  const outKey = listDocumentOutputKeys(doc0)[0];
  const topFace = listOutputFaceOptions(doc0, outKey).find(f => f.label === 'Top face') ?? listOutputFaceOptions(doc0, outKey)[0];
  assert.ok(topFace);

  // Step 1: Planar face Push/Pull (+3 mm) in main workspace -> appends offset-face node, eligible in findAllPromotableDirectNodes!
  const pulled1 = runDirectPushPull(doc0, {
    outputKey: outKey,
    faceName: topFace.nativeName,
    distance: 3,
  });
  assert.equal(pulled1.outcome, 'appended');
  const mainPromotable1 = findAllPromotableDirectNodes(pulled1.doc);
  assert.equal(mainPromotable1.length, 1);
  assert.equal(mainPromotable1[0].defaultParamName, 'PULL_1');
  assert.ok(canPromoteDirectNode(pulled1.doc, mainPromotable1[0].index));

  // Step 2: Freeze History into a single lossless base-feature solid
  const frozen = runFreezeHistory(pulled1.doc, outKey);
  assert.equal(frozen.doc.nodes.length, 1);
  assert.equal(frozen.doc.nodes[0].kind, 'base-feature');

  // Step 3: Select a planar face on the frozen base-feature solid, Push/Pull (+2.5 mm), and Promote to live parameter PULL_1!
  const frozenFaces = listOutputFaceOptions(frozen.doc, outKey);
  assert.ok(frozenFaces.length >= 2);
  const pulledAfterFreeze = runDirectPushPull(frozen.doc, {
    outputKey: outKey,
    faceName: frozenFaces[0].nativeName,
    distance: 2.5,
  });
  const promotableAfterFreeze = findAllPromotableDirectNodes(pulledAfterFreeze.doc);
  assert.equal(promotableAfterFreeze.length, 1);
  assert.equal(promotableAfterFreeze[0].defaultParamName, 'PULL_1');

  const promotedDoc = runPromoteDirectNode(
    pulledAfterFreeze.doc,
    promotableAfterFreeze[0].index,
    promotableAfterFreeze[0].defaultParamName,
  );
  assert.equal(promotedDoc.parameters.PULL_1, 2.5);
  assert.equal(findAllPromotableDirectNodes(promotedDoc).length, 0);
  const evFinal = evaluateDoc(promotedDoc, 1);
  assert.equal(evFinal.ok, true, evFinal.ok ? '' : JSON.stringify(evFinal.error));
});

test('Wave 13 (#1062): Imported mesh -> quality assessment -> Convert to Editable B-Rep -> downstream Hole feature works end-to-end without Labs, and open mesh reports Korean diagnostics', () => {
  // 1. Closed 40×30×16 mm mesh import -> watertight, 6 analytic planar faces, ~0 mm fitting error
  const meshDoc = makeClosedBoxMeshDoc(40, 30, 16);
  const evMesh = evaluateDoc(meshDoc, 1);
  assert.equal(evMesh.ok, true);
  if (!evMesh.ok) return;
  const meshBody = evMesh.bodies[0];
  assert.equal(isMeshFacetedBody(meshDoc, meshBody), true);

  const assessment = assessMeshBodyBrepConversion(meshDoc, meshBody);
  assert.equal(assessment.feasible, true);
  assert.equal(assessment.watertight, true);
  assert.equal(assessment.analyticFaces, 6);
  assert.ok(assessment.maxFittingErrorMm <= 0.01);

  const cardHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(MeshToBrepConversionCard, {
        doc: meshDoc,
        body: meshBody,
        commit: () => true,
        setSelection() {},
      }),
    ),
  );
  assert.match(cardHtmlKo, /편집 가능한 B-Rep 솔리드로 변환/);
  assert.match(cardHtmlKo, /수밀성 \(Watertight\)/);
  assert.match(cardHtmlKo, /해석면 6개/);
  assert.match(cardHtmlKo, /최대 피팅 오차/);

  // 2. Convert to Editable B-Rep -> body becomes editable 'brep' solid and accepts a Ø8 through-Hole!
  const converted = convertMeshBodyToEditableBrepDoc(meshDoc, meshBody);
  assert.equal(converted.ok, true);
  if (!converted.ok) return;
  const evBrep = evaluateDoc(converted.doc, 2);
  assert.equal(evBrep.ok, true);
  if (!evBrep.ok) return;
  const brepBody = evBrep.bodies[converted.convertedBodyIndex];
  assert.equal(isMeshFacetedBody(converted.doc, brepBody), false);
  const topPlanarFace = brepBody.mesh.faces.find(f => f.kind === 'plane' && (f.normal?.[2] ?? 0) > 0.9);
  assert.ok(topPlanarFace, 'converted B-Rep solid must expose top planar analytic face');

  const withHoleDoc = withNode(converted.doc, {
    kind: 'hole',
    parent: refOf(brepBody),
    face: topPlanarFace.nativePlaneName ?? topPlanarFace.name.split('+')[0],
    radius: 4,
    center: [20, 15],
  } as never);
  const evHole = evaluateDoc(withHoleDoc, 3);
  assert.equal(evHole.ok, true, evHole.ok ? '' : JSON.stringify(evHole.error));
  if (evHole.ok) {
    const expectedVol = 40 * 30 * 16 - Math.PI * 16 * 16;
    assert.ok(Math.abs((evHole.bodies[0].volume ?? 0) - expectedVol) < 5, `volume after hole: ${evHole.bodies[0].volume} vs ${expectedVol}`);
  }

  // 3. Open non-watertight mesh reports clear Korean diagnostic without crashing
  const openDoc = makeOpenBoxMeshDoc();
  const openBodyStub = { ...meshBody, ref: { node: 0, side: 'solid' as const } };
  const openAssess = assessMeshBodyBrepConversion(openDoc, openBodyStub);
  assert.equal(openAssess.feasible, false);
  assert.equal(openAssess.watertight, false);
  assert.equal(openAssess.failureReasonKey, 'meshFlow.error.openSheet');
  const openHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(MeshToBrepConversionCard, {
        doc: openDoc,
        body: openBodyStub,
        commit: () => true,
        setSelection() {},
      }),
    ),
  );
  assert.match(openHtmlKo, /수밀\(Watertight\) 솔리드가 아닙니다/);

  // 4. Verify 100% EN/KO i18n key parity across all shards
  const enKeys = Object.keys(enMessages).sort();
  const koKeys = Object.keys(koMessages).sort();
  assert.deepEqual(enKeys, koKeys);
});

test('Mesh workbench hidden-source lattice guard, single-node Hollow re-edit, and Section Fit 3D gizmo (#1553)', () => {
  // 1. Lattice Fill ignores hidden source solid after Convert to Mesh instead of deadlocking with multi-body refusal.
  const boxDoc = rectanglePart(30, 30, 30);
  const evBox = evaluateDoc(boxDoc, 1);
  assert.equal(evBox.ok, true);
  if (!evBox.ok) return;
  const origBody = evBox.bodies[0];
  const hiddenBoxDoc = withLook(boxDoc, origBody, { hidden: true });
  const convertedDoc = withNode(hiddenBoxDoc, {
    kind: 'mesh',
    name: 'Box Mesh',
    unit: 'mm',
    positions: Array.from(origBody.mesh.positions),
    indices: Array.from(origBody.mesh.indices),
    representation: 'facets',
  } as never);
  const evConv = evaluateDoc(convertedDoc, 2);
  assert.equal(evConv.ok, true);
  if (!evConv.ok) return;
  assert.equal(evConv.bodies.length, 2);
  const rawLattice = commands.find(c => c.id === 'lattice');
  assert.ok(rawLattice);
  const studioLattice = resolveStudioCommand(rawLattice!);
  const latticeAvail = studioLattice.available({
    doc: convertedDoc,
    bodies: evConv.bodies,
    selection: { bodies: [], faces: [], edges: [] },
  } as never);
  // Must NOT fail with multi-body error; should proceed to the hollowed-body check on the single visible mesh!
  assert.equal(latticeAvail.ok, false);
  if (!latticeAvail.ok) {
    assert.doesNotMatch(latticeAvail.reason, /several bodies/i);
  }

  // 2. Hollow composite timeline collapse & full re-edit command (wall thickness, voxel size, drain diameter + 3D handles).
  const hollowNodes = [
    { kind: 'box', min: [0, 0, 0], max: [30, 30, 30] },
    { kind: 'shell', parent: { node: 0, side: 'solid' }, thickness: 2, open: [] },
    { kind: 'hole', parent: { node: 1, side: 'solid' }, face: 'n0.bottom', radius: 2, depth: 2.2, center: [15, 15] },
  ] as unknown as StudioDoc['nodes'];
  const hollowDoc = { ...emptyDoc(), nodes: hollowNodes } as StudioDoc;
  const match = detectHollowDrainHole(hollowNodes, 2);
  assert.ok(match);
  assert.equal(match?.shellNodeIndex, 1);
  assert.equal(match?.wallThicknessMm, 2);
  assert.equal(match?.drainDiameterMm, 4);
  assert.equal(isHollowOwnedShellNode(hollowNodes, 1), true);
  assert.equal(isHollowOwnedShellNode(hollowNodes, 2), false);

  const hollowEdit = createHollowHistoryEditCommand(2, hollowDoc);
  assert.ok(hollowEdit);
  const hollowFields = hollowEdit!.fields?.({ doc: hollowDoc, bodies: evBox.bodies, selection: { bodies: [], faces: [], edges: [] } } as never, {}) ?? [];
  assert.deepEqual(hollowFields.map(f => f.key), ['t', 'h', 'drain']);
  const hollowDefaults = hollowEdit!.defaults?.({ doc: hollowDoc, bodies: evBox.bodies, selection: { bodies: [], faces: [], edges: [] } } as never) ?? {};
  assert.equal(hollowDefaults.t, 2);
  assert.equal(hollowDefaults.drain, 4);
  const hollowHandles = hollowEdit!.handles?.({ doc: hollowDoc, bodies: evBox.bodies, selection: { bodies: [], faces: [], edges: [] } } as never, hollowDefaults) ?? [];
  assert.deepEqual(hollowHandles.map(h => h.key), ['t', 'drain']);
  const updatedHollowDoc = hollowEdit!.build!({ doc: hollowDoc, bodies: evBox.bodies, selection: { bodies: [], faces: [], edges: [] } } as never, { t: 3.5, h: 0.5, drain: 6 });
  assert.equal((updatedHollowDoc.nodes[1] as { thickness?: number }).thickness, 3.5);
  assert.equal((updatedHollowDoc.nodes[2] as { radius?: number }).radius, 3);

  // 3. Section Fit attaches symmetric signed 3D plane-offset arrow handle in both Create and Re-Edit.
  const rawSectionFit = commands.find(c => c.id === 'fit-mesh-section');
  assert.ok(rawSectionFit);
  const studioSectionFit = resolveStudioCommand(rawSectionFit!);
  const createHandles = studioSectionFit.handles?.({
    doc: convertedDoc,
    bodies: evConv.bodies,
    selection: { bodies: [1], faces: [], edges: [] },
  } as never, { plane: 'xy', offset: 0 }) ?? [];
  assert.equal(createHandles.length, 1);
  assert.equal(createHandles[0]!.key, 'offset');
  assert.ok((createHandles[0]!.min ?? 0) < 0 && (createHandles[0]!.max ?? 0) > 0);

  const secNodes = [
    ...convertedDoc.nodes,
    { kind: 'fit-mesh-section', parent: { node: 1, side: 'solid' }, plane: 'xy', offset: 15 },
  ] as unknown as StudioDoc['nodes'];
  const editSec = withFitMeshSectionEditHandles(
    { id: 'edit', label: 'Edit Section Fit', icon: 'cad-sketch', group: 'modify', available: () => ({ ok: true }) },
    secNodes.length - 1,
    secNodes,
  );
  const editHandles = editSec.handles?.({
    doc: { ...convertedDoc, nodes: secNodes },
    bodies: evConv.bodies,
    selection: { bodies: [], faces: [], edges: [] },
  } as never, { plane: 'xy', offset: 0 }) ?? [];
  assert.equal(editHandles.length, 1);
  assert.equal(editHandles[0]!.key, 'offset');
  assert.ok((editHandles[0]!.min ?? 0) < 0 && (editHandles[0]!.max ?? 0) > 0);
});
