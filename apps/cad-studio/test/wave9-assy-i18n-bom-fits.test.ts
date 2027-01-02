import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { addAssemblyStep, addPart } from '@barocss/cad-model/assembly';
import { commands, withLook, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, rectanglePart, starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { assemblyPlacedBodies, bandFor, clearanceMap, CLEARANCE_MAP_VERSION, type ClearanceMap } from '@barocss/cad-model/team/clearanceMap';
import { classifyCommandPrereq } from '../src/app/commandPrereq.ts';
import { localizedStarterCatalogLabel } from '../src/app/starterCatalogs.ts';
import { DOMAIN_RIBBON_GROUPS, PARTS_SPLITS, SOLID_FACE_SPLIT } from '../src/app/designRibbonDomains.ts';
import { launchStudioCommand, preferredPickFilterForPrereq } from '../src/app/studioCommandLaunch.ts';
import {
  buildDisambiguatedInstanceNameMap,
  humanizeRawAssemblyEntityId,
  resolveInsertedInstanceOrdinal,
} from '../src/assembly/instanceDisplayLabels.ts';
import { commitValidatedAssemblyInsert, type InsertFlowState } from '../src/assembly/insertPlacementFlow.ts';
import { evaluateStudioSdkAssemblyFast, resolveSdkPartMaterialAndDensity } from '../src/assembly/sdkAssemblyBridge.ts';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext.tsx';
import { findMissingI18nKeys, t as studioT } from '../src/i18n/studioI18n.ts';
import { createValueStore } from '../src/state/valueStore.ts';
import { AssemblySdkInspectorSection } from '../src/ui/AssemblySdkInspectorSection.tsx';
import { AssemblyStepsPanel } from '../src/ui/AssemblyStepsPanel.tsx';
import { BearingRows } from '../src/ui/BearingRows.tsx';
import { BomPanel, resolveBomMaterialLabel } from '../src/ui/BomPanel.tsx';
import { humanizeBrepFaceLabel } from '../src/ui/brepFaceLabel.ts';
import { ExplodeButton } from '../src/ui/ExplodeButton.tsx';
import { FitTables, SAMPLE_ESTIMATE_FIT_TABLE } from '../src/ui/FitTables.tsx';
import { buildActivePartInstance, formatPublicLibraryLicense } from '../src/ui/LibraryPanel.tsx';
import { OutlinerInstances } from '../src/ui/OutlinerInstances.tsx';
import { formatClearancePairPartName } from '../src/viewport/ClearancePanel.tsx';
import { clearanceDisplay, clearanceOverlays } from '../src/viewport/clearanceAnalysis.ts';

const noop = () => {};

function renderKo(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(StudioLocaleProvider, { initialLocale: 'ko' }, node));
}

test('#916 rail-revolve, direct-move-edge, worm-wheel, fit-class, and fit-pair are wired into Design Ribbon & sample fit table loop', () => {
  const surfaceCreateIds = DOMAIN_RIBBON_GROUPS.surface[0]!.ids;
  assert.ok(surfaceCreateIds.includes('rail-revolve'), 'rail-revolve in Surface -> Create');
  assert.ok(SOLID_FACE_SPLIT.menuIds.includes('direct-move-edge'), 'direct-move-edge in Solid -> Face');
  const gearSplit = PARTS_SPLITS.find(s => s.id === 'parts-gear')!;
  const shaftSplit = PARTS_SPLITS.find(s => s.id === 'parts-shaft')!;
  assert.ok(gearSplit.menuIds.includes('worm-wheel'), 'worm-wheel in Parts -> Gears');
  assert.ok(shaftSplit.menuIds.includes('fit-class'), 'fit-class in Parts -> Shafts & Keys');
  assert.ok(shaftSplit.menuIds.includes('fit-pair'), 'fit-pair in Parts -> Shafts & Keys');

  const fitClassCmd = commands.find(c => c.id === 'fit-class')!;
  const fitPairCmd = commands.find(c => c.id === 'fit-pair')!;
  assert.ok(fitClassCmd && fitPairCmd);

  // Before loading fit tables: KO prerequisite is localized and routes to Library
  const emptyCtx: Ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const preLoadAvail = fitClassCmd.available(emptyCtx);
  assert.equal(preLoadAvail.ok, false);
  const preLoadPrereq = classifyCommandPrereq(preLoadAvail.reason, 'ko');
  assert.equal(preLoadPrereq.action, 'library');
  assert.match(preLoadPrereq.reason, /끼워맞춤 표/);

  // Load sample estimate fit table via FitTables callback
  let committedDoc: StudioDoc | null = null;
  let fitError: string | null = null;
  const fitHtml = renderKo(
    createElement(FitTables, {
      doc: starterDoc(),
      onCommit: next => { committedDoc = next; },
      onError: (_t, msg) => { fitError = msg; },
    }),
  );
  assert.match(fitHtml, /샘플 끼워맞춤 표 불러오기/);
  assert.equal(fitError, null);

  // Build a real two-body document with a through-bore (Ø10 -> R5) and an unjoined shaft cylinder (Ø10 -> R5) via commands!
  const plateDoc = rectanglePart(30, 30, 12);
  const plateEv = evaluateDoc(plateDoc, 1);
  assert.equal(plateEv.ok, true);
  if (!plateEv.ok) return;
  const topFaceIdx = plateEv.bodies[0]!.mesh.faces.findIndex(f => f.exact?.kind === 'plane' && f.exact.n[2] > 0.9);
  const holeCmd = commands.find(c => c.id === 'hole')!;
  const cylCmd = commands.find(c => c.id === 'cylinder')!;
  const holedDoc = holeCmd.build!(
    { doc: plateDoc, bodies: plateEv.bodies, selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] } },
    holeCmd.defaults!({ doc: plateDoc, bodies: plateEv.bodies, selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] } }),
  );
  const holedEv = evaluateDoc(holedDoc, 2);
  assert.equal(holedEv.ok, true);
  if (!holedEv.ok) return;
  const boreFace = holedEv.bodies[0]!.mesh.faces.find(f => f.kind === 'curved' && f.exact?.kind === 'cylinder')!;
  const boreDia = Math.round((boreFace.exact as { r: number }).r * 2 * 1000) / 1000;
  const withShaftDoc = cylCmd.build!(
    { doc: holedDoc, bodies: holedEv.bodies, selection: { faces: [], edges: [], bodies: [] } },
    { ...cylCmd.defaults!({ doc: holedDoc, bodies: holedEv.bodies, selection: { faces: [], edges: [], bodies: [] } }), d: boreDia, r: boreDia / 2, h: 12, x: 60 },
  );
  const docWithFits: StudioDoc = {
    ...withShaftDoc,
    fits: {
      version: 1,
      tables: [{ id: SAMPLE_ESTIMATE_FIT_TABLE.id, rows: SAMPLE_ESTIMATE_FIT_TABLE.rows.map(r => ({ ...r })) }],
    },
  };
  const ev = evaluateDoc(docWithFits, 3);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // No face selected yet -> KO prereq routes to 'face' pick filter
  const noPickAvail = fitClassCmd.available({ doc: docWithFits, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } });
  assert.equal(noPickAvail.ok, false);
  const noPickPrereq = classifyCommandPrereq(noPickAvail.reason, 'ko');
  assert.equal(preferredPickFilterForPrereq(noPickPrereq, noPickAvail.reason), 'face');
  assert.match(noPickPrereq.reason, /원통 면/);

  // Pick inner bore cylindrical face on body 0 and outer shaft cylindrical face on body 1
  const boreFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'curved' && f.exact?.kind === 'cylinder');
  const shaftBodyIdx = ev.bodies.length > 1 ? 1 : 0;
  const shaftFaceIdx = ev.bodies[shaftBodyIdx]!.mesh.faces.findIndex(
    (f, idx) => f.kind === 'curved' && f.exact?.kind === 'cylinder' && !(shaftBodyIdx === 0 && idx === boreFaceIdx),
  );
  const boreRef = { body: 0, face: boreFaceIdx };
  const shaftRef = { body: shaftBodyIdx, face: shaftFaceIdx };
  assert.ok(boreFaceIdx >= 0 && shaftFaceIdx >= 0, 'expected bore and shaft cylinder faces');

  const boreCtx: Ctx = {
    doc: docWithFits,
    bodies: ev.bodies,
    selection: { faces: [boreRef], edges: [], bodies: [] },
  };
  assert.equal(fitClassCmd.available(boreCtx).ok, true);
  const classedBoreDoc = fitClassCmd.build!(boreCtx, { class: 'H7' });
  assert.equal(classedBoreDoc.fits?.faces?.[0]?.class, 'H7');

  const shaftCtx: Ctx = {
    doc: classedBoreDoc,
    bodies: ev.bodies,
    selection: { faces: [shaftRef], edges: [], bodies: [] },
  };
  const bothClassedDoc = fitClassCmd.build!(shaftCtx, { class: 'g6' });
  assert.equal(bothClassedDoc.fits?.faces?.length, 2);

  const pairCtx: Ctx = {
    doc: bothClassedDoc,
    bodies: ev.bodies,
    selection: {
      faces: [boreRef, shaftRef],
      edges: [],
      bodies: [],
    },
  };
  assert.equal(fitPairCmd.available(pairCtx).ok, true);
  const pairedDoc = fitPairCmd.build!(pairCtx, { op: 'declare' });
  assert.equal(pairedDoc.fits?.pairs?.length, 1);
  assert.equal(committedDoc, null);

  // SDK_ABSORPTION_SPEC.md synchronized to current lockstep SDK (>= v0.5.61)
  const specCandidateA = resolve(process.cwd(), 'docs/SDK_ABSORPTION_SPEC.md');
  const specCandidateB = resolve(process.cwd(), '../../docs/SDK_ABSORPTION_SPEC.md');
  const specPath = existsSync(specCandidateA) ? specCandidateA : specCandidateB;
  const specMd = readFileSync(specPath, 'utf8');
  assert.match(specMd, /v0\.5\.(?:6[1-9]|[7-9]\d)/);
});

test('#745 Korean Assemble surfaces contain zero leaked English labels and valid command launch clears stale error toasts', () => {
  const baseAssy: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'p1', name: '베이스 링크', position: [0, 0, 0], rotation: [0, 0, 0], doc: starterDoc(), grounded: true },
      { id: 'p2', name: '암 링크', position: [30, 0, 0], rotation: [0, 0, 0], doc: starterDoc() },
    ],
  } as unknown as StudioDoc;
  const withS1 = addAssemblyStep(baseAssy, ['p1'], '1단계 베이스');
  const stepDoc = addAssemblyStep(withS1.doc, ['p2'], '2단계 암').doc;

  const stepsKoHtml = renderKo(
    createElement(AssemblyStepsPanel, {
      doc: stepDoc,
      index: 0,
      offer: { kind: 'none', part: 'p2' },
      faded: true,
      problems: ['1 placed part is in no step (암 링크 (p2)): the steps show it only at the last step.'],
      connections: [
        {
          mateId: 'm1',
          kind: 'coincident',
          kindLabel: '일치',
          from: { part: 'p1', face: 'n1.top' },
          to: { part: 'p2', face: 'n1.bottom' },
          partnerState: 'installed',
          partnerStepIndex: 1,
          mateStatus: 'solved',
        },
      ],
      cameraOverridden: true,
      reducedMotion: true,
      onSelectConnectionPartner: noop,
      onGo: noop,
      onFaded: noop,
      onNew: noop,
      onRename: noop,
      onNote: noop,
      onExplode: noop,
      onAddSelected: noop,
      onTransfer: noop,
      onTakeOut: noop,
      onCaptureView: noop,
      onResetView: noop,
      onClearView: noop,
      onMove: noop,
      onDelete: noop,
      onClose: noop,
    }),
  );

  // Strip HTML tags/attributes so aria-label="..." stays accessible while visible text is 100% Korean
  const visibleStepsText = stepsKoHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  for (const forbidden of [
    'Select partner',
    'Capture view',
    'Reset view',
    'Clear saved view',
    'Show waiting parts faded',
    'No mates on this step',
    'Manual camera kept',
    'Reduced motion:',
    'is in no step',
    'Explode',
  ]) {
    assert.ok(!visibleStepsText.includes(forbidden), `unexpected English text "${forbidden}" in KO Steps UI: ${visibleStepsText}`);
  }
  assert.match(visibleStepsText, /상대 부품 선택/);
  assert.match(visibleStepsText, /시점 저장/);
  assert.match(visibleStepsText, /시점 초기화/);
  assert.match(visibleStepsText, /저장 시점 삭제/);

  const explodeStore = createValueStore(0);
  const explodeKoIdle = renderKo(createElement(ExplodeButton, { store: explodeStore })).replace(/<[^>]+>/g, ' ');
  assert.match(explodeKoIdle, /분해도/);
  assert.ok(!explodeKoIdle.includes('Explode'));
  explodeStore.set(0.5);
  const explodeKoActive = renderKo(createElement(ExplodeButton, { store: explodeStore })).replace(/<[^>]+>/g, ' ');
  assert.match(explodeKoActive, /분해도 ×0\.5/);

  const koT = (key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars);
  assert.equal(humanizeBrepFaceLabel('n1.top', koT), '상단 면');
  assert.equal(humanizeBrepFaceLabel('n1.side1', koT), '측면 2');
  assert.equal(humanizeBrepFaceLabel('n1.top'), 'Top Face');
  assert.equal(formatPublicLibraryLicense(undefined, koT('library.unlicensed')), '라이선스 미지정 · 개인 전용');

  // Verify valid command launch clears any stale error toast via clearInputNotice
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  let activeToast: { title: string } | null = { title: '메이트를 추가하려면 먼저 부품을 배치하세요' };
  const measureCmd = commands.find(c => c.id === 'measure')!;
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } };
  const launched = launchStudioCommand(measureCmd, undefined, {
    model: { doc, evaluated: doc, ctx, selection: ctx.selection, bodies: ev.bodies, unavailable: false, fresh: true, busy: false, nativeVertexReady: false, hasPlacedSelection: false },
    owner: { begin: () => 1, canChangeDocument: () => true, canUseEarlierCut: () => false, cutIntent: () => null, canStartLinkedInset: () => true },
    view: {
      closePalette: noop,
      closeWorkspaceDrafts: noop,
      notice: n => { activeToast = n; },
      clearInputNotice: () => { activeToast = null; },
    },
    entry: {
      derived: () => { throw new Error('unused'); },
      switchHeldCage: () => false,
      sketch: noop,
      sketch3D: noop,
      steps: noop,
      cut: noop,
      interference: noop,
      cage: noop,
      measureReady: () => true,
      measure: noop,
      openCommand: noop,
    },
  });
  assert.equal(launched, true);
  assert.equal(activeToast, null, 'launching a valid command must dismiss any lingering error toast');
});

test('#744 SDK BOM resolves per-body, occurrence-override, and COTS physicalOverride density/mass within <= 0.1% and Clearance strips self-pairs', () => {
  const cube10Doc = (): StudioDoc => rectanglePart(10, 10, 10);
  // 10 x 10 x 10 mm = 1000 mm^3 = 1 cm^3 -> mass in grams === density in g/cm^3!
  // Base body: steel (7.85 g/cm^3 -> 7.85 g)
  // Instance 1: ti64 via occurrence look override (4.43 g/cm^3 -> 4.43 g)
  // Instance 2: COTS physicalOverride (0.025 kg -> 25.0 g)
  const baseCube = cube10Doc();
  const baseEval = evaluateDoc(baseCube, 1);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;
  const steelBase = withLook(baseCube, baseEval.bodies[0]!, { material: 'steel' });
  const rootDoc: StudioDoc = {
    ...steelBase,
    instances: [
      {
        id: 'ti_block',
        name: 'Titanium Block',
        doc: cube10Doc(),
        position: [25, 0, 0],
        rotation: [0, 0, 0],
        looks: { b1: { material: 'ti64' } },
      },
      {
        id: 'cots_motor',
        name: 'COTS Servo',
        doc: cube10Doc(),
        position: [50, 0, 0],
        rotation: [0, 0, 0],
        physicalOverride: { massKg: 0.025, provenance: 'vendor_datasheet', sourceNote: 'Datasheet Rev A' },
      },
    ],
  } as unknown as StudioDoc;

  const ev = evaluateDoc(rootDoc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const rootMat = resolveSdkPartMaterialAndDensity(rootDoc, ev.bodies[0]!);
  assert.equal(rootMat.densityKgM3, 7850);

  for (const mode of ['flat', 'indented', 'per-parent'] as const) {
    const fast = evaluateStudioSdkAssemblyFast(rootDoc, ev.bodies, { assemblyName: 'MixedMaterialAssy', bomMode: mode });
    assert.ok(fast, `expected assembly report for ${mode}`);
    const expectedTotalG = 7.85 + 4.43 + 25.0; // 37.28 g
    const actualTotalG = fast.bom.totalMassKg * 1000;
    const relErr = Math.abs(actualTotalG - expectedTotalG) / expectedTotalG;
    assert.ok(relErr <= 0.001, `${mode}: expected ${expectedTotalG} g (<= 0.1% err), got ${actualTotalG} g (err=${(relErr * 100).toFixed(4)}%)`);
  }

  // Clearance self-pair exclusion (#662 / #744)
  const fakeMap: ClearanceMap = {
    version: CLEARANCE_MAP_VERSION,
    revision: 'r1',
    near: { value: 2 },
    pairs: [
      { a: 'p1/n1', b: 'p1/n1', state: 'overlap', minGap: 0, pose: '0' },
      { a: 'p1/n1', b: 'p2/n1', state: 'near', minGap: 1.25, pose: '0' },
    ] as unknown as ClearanceMap['pairs'],
  } as unknown as ClearanceMap;
  const disp = clearanceDisplay(fakeMap, [], 1, 'ready');
  assert.equal(disp.pairs.length, 1);
  assert.equal(disp.pairs[0]!.a, 'p1/n1');
  assert.equal(disp.pairs[0]!.b, 'p2/n1');
});

test('multi-instance disambiguation (#1/#2), zero inst1/inst2/b1 exposure, facing-only clearance bands, BOM KO material/title, and Bearings KO i18n (#2061, #2062)', async () => {
  // 1. EN/KO locale parity across all modified dictionaries
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity mismatch: missing=${parity.missingInTarget.join(',')} extra=${parity.extraInTarget.join(',')}`);

  // 2. Duplicate instance disambiguation (#1, #2) in OutlinerInstances, placement flow, and ClearancePanel
  const partDoc = rectanglePart(40, 40, 12);
  let assyDoc: StudioDoc = emptyDoc();
  let latestFlow: InsertFlowState | null = null;

  const inst1 = buildActivePartInstance(partDoc, 'Bracket-01', undefined, assyDoc, 'tab-1')!;
  assert.ok(inst1);
  commitValidatedAssemblyInsert({
    doc: assyDoc,
    instances: [inst1],
    onCommit: next => { assyDoc = next; },
    onError: () => assert.fail('unexpected insert error'),
    onSuccess: flow => { latestFlow = flow; },
  });
  assert.equal(latestFlow!.step, 'ground-prompt');
  assert.equal(latestFlow!.insertedInstanceName, 'Bracket-01');
  assert.equal(latestFlow!.repeatCount, 1);

  const inst2 = buildActivePartInstance(partDoc, 'Bracket-01', undefined, assyDoc, 'tab-1')!;
  assert.ok(inst2);
  commitValidatedAssemblyInsert({
    doc: assyDoc,
    instances: [inst2],
    onCommit: next => { assyDoc = next; },
    onError: () => assert.fail('unexpected insert error'),
    onSuccess: flow => { latestFlow = flow; },
  });
  assert.equal(latestFlow!.step, 'mate-prompt');
  assert.equal(latestFlow!.insertedInstanceName, 'Bracket-01');
  assert.equal(latestFlow!.repeatCount, 2, 'second placement of same part must report #2 ordinal');
  const mateToastKo = studioT('ko', 'library.insertFlow.matePrompt', {
    id: latestFlow!.insertedInstanceName!,
    count: latestFlow!.repeatCount,
  });
  assert.match(mateToastKo, /Bracket-01 배치 완료 \(#2\)/);
  assert.doesNotMatch(mateToastKo, /inst[12]/);

  const nameMap = buildDisambiguatedInstanceNameMap(assyDoc.instances, '부품');
  assert.equal(nameMap.get('inst1'), 'Bracket-01 #1');
  assert.equal(nameMap.get('inst2'), 'Bracket-01 #2');
  assert.equal(humanizeRawAssemblyEntityId('inst2', '부품'), '부품 #2');
  assert.equal(resolveInsertedInstanceOrdinal(assyDoc.instances, inst2, '부품').ordinal, 2);

  const outlinerHtml = renderKo(
    createElement(OutlinerInstances, {
      instances: assyDoc.instances!,
      open: new Set(),
      onToggle: noop,
      selection: [],
      edit: null,
      locked: false,
      onPick: noop,
      onEdit: noop,
      iconFor: () => 'widgets',
    }),
  );
  assert.match(outlinerHtml, /Bracket-01 #1/);
  assert.match(outlinerHtml, /Bracket-01 #2/);

  // Clearance pair labels hide raw `b1` single-body keys and disambiguate `#1` / `#2`
  const clearanceLabels = new Map<string, string>([
    ['inst1/', nameMap.get('inst1')!],
    ['inst2/', nameMap.get('inst2')!],
  ]);
  assert.equal(formatClearancePairPartName('inst1/b1', clearanceLabels, '부품'), 'Bracket-01 #1');
  assert.equal(formatClearancePairPartName('inst2/b1', clearanceLabels, '부품'), 'Bracket-01 #2');
  assert.equal(formatClearancePairPartName('inst2', new Map(), '부품'), '부품 #2');

  // 3. Clearance facing-surface highlight: two 40x40x12 boxes 20 mm apart along +X with near = 50 mm
  let twoBoxDoc: StudioDoc = emptyDoc();
  twoBoxDoc = addPart(twoBoxDoc, { name: 'Part Studio 1', doc: partDoc, position: [0, 0, 0], grounded: true }).doc;
  twoBoxDoc = addPart(twoBoxDoc, { name: 'Part Studio 1', doc: partDoc, position: [60, 0, 0] }).doc;
  const placedBodies = await assemblyPlacedBodies(twoBoxDoc, async d => evaluateDoc(d, 1));
  const cmap = clearanceMap(placedBodies, { near: 50 });
  for (const p of cmap.pairs) bandFor(cmap, placedBodies, p);
  const overlays = clearanceOverlays(cmap, placedBodies);
  const bandA = overlays.find(o => o.id.endsWith('|band-a'))!;
  const bandB = overlays.find(o => o.id.endsWith('|band-b'))!;
  assert.ok(bandA && bandB);
  assert.equal(bandA.indices.length, 6, 'band-a must contain only the 2 triangles of the +X facing face (not 10 triangles across side/back faces)');
  assert.equal(bandB.indices.length, 6, 'band-b must contain only the 2 triangles of the -X facing face');
  for (let i = 0; i < bandA.indices.length; i++) {
    const xA = bandA.positions[bandA.indices[i]! * 3]!;
    assert.ok(Math.abs(xA - 40) < 1e-3, `expected band-a vertex on facing x=40 plane, got x=${xA}`);
  }
  for (let i = 0; i < bandB.indices.length; i++) {
    const xB = bandB.positions[bandB.indices[i]! * 3]!;
    assert.ok(Math.abs(xB - 0) < 1e-3, `expected band-b vertex on facing x=0 plane, got x=${xB}`);
  }

  // 4. BOM KO material localization, active Assembly document context, and table-auto non-truncating `규격` header
  assert.equal(resolveBomMaterialLabel('Aluminum 6061', undefined, 'ko'), '알루미늄 6061');
  assert.equal(resolveBomMaterialLabel('Aluminium 6061', undefined, 'ko'), '알루미늄 6061');
  assert.equal(resolveBomMaterialLabel('Aluminum 6061-T6', undefined, 'ko'), '알루미늄 6061-T6');
  const bomHeaderHtml = renderKo(
    createElement(BomPanel, {
      doc: assyDoc,
      name: 'Assembly 1',
      evaluate: () => Promise.resolve(null),
      onCommit: noop,
      onError: noop,
      onClose: noop,
    }),
  );
  assert.match(bomHeaderHtml, /문서: Assembly 1/);
  assert.doesNotMatch(bomHeaderHtml, /문서: Bracket-01/);
  const bomSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/BomPanel.tsx'), 'utf8');
  assert.match(bomSrc, /bom-table table-auto/);

  // 5. Bearings & Pins KO i18n: BearingRows header, starter loaded toast, and Shaft command prereq
  const bearingRowsKoHtml = renderKo(
    createElement(BearingRows, { doc: emptyDoc(), onCommit: noop, onError: noop }),
  );
  assert.match(bearingRowsKoHtml, /베어링 · 핀/);
  assert.doesNotMatch(bearingRowsKoHtml, /BEARINGS &amp; PINS|BEARINGS & PINS/);

  const loadedBearingsToastKo = studioT('ko', 'sessionToast.starterLoadedTitle', {
    label: localizedStarterCatalogLabel('bearings', 'ko'),
  });
  assert.equal(loadedBearingsToastKo, '샘플 베어링 불러옴');

  const shaftPrereqKo = classifyCommandPrereq('Select a shaft (from the Shaft command).', 'ko');
  assert.equal(shaftPrereqKo.reason, '샤프트 명령으로 생성한 샤프트를 선택하세요.');
  const libBearingsPrereqKo = classifyCommandPrereq(
    'Load your bearing rows first (Library panel, BEARINGS): none is built in.',
    'ko',
  );
  assert.doesNotMatch(libBearingsPrereqKo.reason, /BEARINGS/);
  assert.match(libBearingsPrereqKo.reason, /베어링 · 핀/);
});

test('#1967/#2006 raw inst1/inst2 ordinal, ABS BOM density parity (33.2 g vs 86.3 g), uncomputed clash 미실행 badge, and p2 humanization', async () => {
  // 1. Raw sibling instance names (`inst1`, `inst2`) resolve ordinal 2 on second insert (#1967)
  const ord = resolveInsertedInstanceOrdinal(
    [
      { id: 'inst1', name: 'inst1' },
      { id: 'inst2', name: 'inst2' },
    ],
    { id: 'inst2', name: 'inst2' },
    '부품',
  );
  assert.equal(ord.ordinal, 2);
  assert.equal(humanizeRawAssemblyEntityId('p2', '부품'), '부품 #2');

  // 2. Session default material ABS (1.04 g/cm³) drives SDK BOM mass parity (2 * 16.6 g = 33.2 g, not 86.3 g Aluminum)
  const partDoc = rectanglePart(40, 20, 19.9775); // ~15,982 mm³
  const asmDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'p1', name: 'p1', doc: partDoc, position: [0, 0, 0], rotation: [0, 0, 0] },
      { id: 'p2', name: 'p2', doc: partDoc, position: [20, 0, 0], rotation: [0, 0, 0] },
    ],
  };
  const evaluated = evaluateDoc(partDoc);
  const absMeta = resolveSdkPartMaterialAndDensity(partDoc, { key: 'b0' }, evaluated.bodies[0]?.brep, undefined, 0, 'abs');
  assert.equal(absMeta.material, 'ABS');
  assert.ok(Math.abs(absMeta.densityKgM3 - 1040) < 1e-6, `expected ABS 1040 kg/m³, got ${absMeta.densityKgM3}`);
  const sdkEvalAbs = evaluateStudioSdkAssemblyFast(asmDoc, [], { defaultMaterialId: 'abs', bomMode: 'flat' });
  assert.ok(sdkEvalAbs);
  const absMassG = sdkEvalAbs.bom.totalMassKg * 1000;
  assert.ok(Math.abs(absMassG - 33.24) < 0.25, `expected ~33.2 g for 2× ABS parts, got ${absMassG.toFixed(2)} g`);

  // 3. Large (>12 parts) uncomputed SDK clash renders '미실행' (pending), NEVER '간섭 0건' (#2006)
  const manyInstances = Array.from({ length: 13 }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `p${idx + 1}`,
    doc: partDoc,
    position: [idx * 10, 0, 0] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  }));
  const largeDoc: StudioDoc = { ...emptyDoc(), instances: manyInstances };
  const pendingHtmlKo = renderKo(
    createElement(AssemblySdkInspectorSection, {
      doc: largeDoc,
      bodies: [],
      name: '어셈블리 1',
      defaultMaterialId: 'abs',
    }),
  );
  assert.match(pendingHtmlKo, /data-sdk-clash-state="pending"/);
  assert.match(pendingHtmlKo, /미실행/);
  assert.doesNotMatch(pendingHtmlKo, /간섭 0건/);
  assert.match(pendingHtmlKo, /data-sdk-min-clearance="true">[^<]*—/);
});

test('#1977 assembly repeat pill filter, mate distance bounds, BOM table columns/unit/title, material parity, and explode step', async () => {
  const { validateMateDraftScalar } = await import('../src/assembly/useAssembly.ts');

  // 1. Assembly-only commands must be filtered out of Design domain Repeat Last Command pill.
  const chromeSrc = readFileSync(resolve('src/app/controllers/stageOverlays/StageWorkspaceAndChromeOverlays.tsx'), 'utf8');
  assert.match(chromeSrc, /ASSEMBLY_ONLY_REPEAT_COMMANDS\.has\(target\.commandId\)\)\s*return\s*false/);
  for (const cmdId of ['interference', 'check-interference', 'add-assembly-mate', 'clearance', 'explode']) {
    assert.ok(chromeSrc.includes(`'${cmdId}'`), `expected ${cmdId} in ASSEMBLY_ONLY_REPEAT_COMMANDS`);
  }

  // 2. Mate distance scalar validation enforces [0, 10000] mm range and angle [0, 180] deg.
  assert.equal(validateMateDraftScalar('distance', 0, 0, 'ko'), null);
  assert.equal(validateMateDraftScalar('distance', 500, 0, 'ko'), null);
  assert.match(validateMateDraftScalar('distance', -1, 0, 'ko') ?? '', /0 mm 이상/);
  assert.match(validateMateDraftScalar('distance', 99999, 0, 'ko') ?? '', /0 mm.*10000 mm/);
  assert.match(validateMateDraftScalar('angle', -1, -1, 'ko') ?? '', /0°.*180°/);
  assert.match(validateMateDraftScalar('angle', 0, 181, 'ko') ?? '', /0°.*180°/);

  // 3. BOM material parity: Aluminium 6061 resolves identically in KO across BomPanel & AssemblySdkInspectorSection.
  assert.equal(resolveBomMaterialLabel('Aluminium 6061', undefined, 'ko'), '알루미늄 6061');

  // 4. BomPanel renders active document name, action header, widened spec/item columns, and mass (g) unit.
  const bomHtmlKo = renderKo(
    createElement(BomPanel, {
      doc: starterDoc(),
      name: '어셈블리 1',
      bodies: [],
      material: 'aluminum-6061',
      evaluate: async doc => evaluateDoc(doc, 1),
      onCommit: noop,
      onError: noop,
      onClose: noop,
    }),
  );
  assert.match(bomHtmlKo, /어셈블리 1/);
  assert.equal(studioT('ko', 'bom.col.action'), '구분');
  assert.equal(studioT('ko', 'bom.col.mass'), '질량 (g)');

  // 5. AssemblySdkInspectorSection explode slider uses step=5 matching bottom bar.
  const sdkSrc = readFileSync(resolve('src/ui/AssemblySdkInspectorSection.tsx'), 'utf8');
  assert.match(sdkSrc, /step=\{5\}[\s\S]{0,120}data-sdk-explode-slider/);
  assert.doesNotMatch(sdkSrc, /step=\{10\}[\s\S]{0,120}data-sdk-explode-slider/);

  // 6. MatePanel aligns checkboxes directly adjacent to labels (no split grid check-row) and caps distance at 10000.
  const mateSrc = readFileSync(resolve('src/ui/MatePanel.tsx'), 'utf8');
  assert.match(mateSrc, /ariaName="distance"\s+min=\{0\}\s+max=\{10000\}/);
  assert.doesNotMatch(mateSrc, /className="field check-row"/);

  // 7. BomPanel table layout widens Item/Spec columns, shows mass unit, and labels trailing column.
  const bomSrc = readFileSync(resolve('src/ui/BomPanel.tsx'), 'utf8');
  assert.match(bomSrc, /min-w-\[620px\]/);
  assert.match(bomSrc, /min-w-\[10\.5rem\]/);
  assert.match(bomSrc, /t\('bom\.col\.action'\)/);
  assert.match(bomSrc, /`\$\{fmt\(l\.mass\)\} g`/);
});

test('#1758 InterferenceInspector highlights clashes in CPU viewport, StepExportPanel notes exploded coordinates, rack-pinion KO errors', async () => {
  const { localizeMateConflictReason } = await import('../src/ui/MatePanel.tsx');

  // Rack-and-pinion & pitchRadius errors localize cleanly in KO.
  assert.match(
    localizeMateConflictReason('Part Studio 7 cannot slide along the rack direction required by Rack and Pinion 5.', (k, v) => studioT('ko', k, v)),
    /래크가 래크 앤 피니언/,
  );
  assert.match(
    localizeMateConflictReason('[VALUE] pitchRadius must be a finite positive number in mm.', (k, v) => studioT('ko', k, v)),
    /피치 반지름/,
  );

  // InterferenceInspector accepts and calls onHighlightInterference with overlap boxes; wired in StudioInspectorColumn.
  const measureSrc = readFileSync(resolve('src/ui/MeasurementInspector.tsx'), 'utf8');
  const colSrc = readFileSync(resolve('src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.match(measureSrc, /computeOverlapBoxes/);
  assert.match(measureSrc, /onHighlightInterference\?:/);
  assert.match(colSrc, /<InterferenceInspector[\s\S]{0,300}onHighlightInterference=\{onHighlightInterference\}/);

  // StepExportPanel displays localized assembled-coordinate notice when explodePct > 0.
  const stepSrc = readFileSync(resolve('src/files/StepExportPanel.tsx'), 'utf8');
  assert.match(stepSrc, /data-step-explode-coord-notice="true"/);
  assert.equal(
    studioT('ko', 'stepExport.explodeAssembledNote', { pct: 100 }),
    '분해도(100%)가 활성 상태입니다. STEP 파일은 조립 원위치 좌표 기준으로 내보내집니다.',
  );

  // MatePanel & matePanelEditors constrain pitchRadius >= 0.1 mm.
  const mateSrc = readFileSync(resolve('src/ui/MatePanel.tsx'), 'utf8');
  const editorsSrc = readFileSync(resolve('src/ui/matePanelEditors.tsx'), 'utf8');
  assert.match(mateSrc, /ariaName="pitch radius" unit="mm" min=\{0\.1\}/);
  assert.match(editorsSrc, /ariaName="pitch radius" unit="mm" min=\{0\.1\}/);
});

test('#1758/#1776 follow-up: end-to-end mate Suppress/Unsuppress updates solver/DOF/UI, duplicate instances disambiguate #1/#2 with mm³, and Esc blurs ribbon opener', async () => {
  const { activeMatesOnly, isMateSuppressed } = await import('../src/assembly/mateSuppression.ts');
  const { groundSelection } = await import('../src/assembly/groundSelection.ts');
  const { translateSelection } = await import('../src/assembly/translateSelection.ts');
  const { MatePanel } = await import('../src/ui/MatePanel.tsx');
  const { InterferenceInspector } = await import('../src/ui/MeasurementInspector.tsx');

  // 1. Mate suppression filters mates across solver, groundSelection, translateSelection & SDK DOF.
  const box = rectanglePart(20, 20, 10);
  const mateActive = {
    id: 'm1',
    kind: 'lock' as const,
    a: { part: 'inst3', face: '' },
    b: { part: 'inst4', face: '' },
    rel: { position: [25, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] },
  };
  const mateSuppressed = { ...mateActive, suppressed: true };
  assert.equal(isMateSuppressed(mateActive), false);
  assert.equal(isMateSuppressed(mateSuppressed), true);
  assert.equal(activeMatesOnly([mateActive, mateSuppressed]).length, 1);

  const dupDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'inst3', name: 'Part Studio 7', doc: box, position: [0, 0, 0], rotation: [0, 0, 0], grounded: true },
      { id: 'inst4', name: 'Part Studio 7', doc: box, position: [10, 0, 0], rotation: [0, 0, 0] },
      { id: 'inst5', name: 'Spacer', doc: box, position: [60, 0, 0], rotation: [0, 0, 0] },
    ],
    mates: [mateActive],
  };
  const suppressedDoc: StudioDoc = { ...dupDoc, mates: [mateSuppressed] };
  assert.ok(groundSelection(dupDoc, ['inst4'], true).error, 'active mate blocks grounding moving part');
  assert.ok(!groundSelection(suppressedDoc, ['inst4'], true).error, 'suppressed mate allows grounding');
  assert.match(translateSelection(dupDoc, ['inst4', 'inst5'], [5, 0, 0]).error ?? '', /connected by a mate/, 'active mate blocks group translate');
  assert.ok(!translateSelection(suppressedDoc, ['inst4', 'inst5'], [5, 0, 0]).error, 'suppressed mate allows translate');

  const activeSdk = evaluateStudioSdkAssemblyFast(dupDoc, [], { bomMode: 'flat' });
  const suppressedSdk = evaluateStudioSdkAssemblyFast(suppressedDoc, [], { bomMode: 'flat' });
  assert.ok(activeSdk && suppressedSdk);
  assert.ok(suppressedSdk.solvedState.dof > activeSdk.solvedState.dof, `expected DOF to increase when lock mate is suppressed (${activeSdk.solvedState.dof} -> ${suppressedSdk.solvedState.dof})`);

  // 2. MatePanel renders suppressed row badge & MateEditor exposes Suppress / Unsuppress button.
  const mateHtml = renderKo(
    createElement(MatePanel, {
      assembly: {
        mates: [mateSuppressed],
        problems: [],
        tables: new Map(),
        tableFor: () => undefined,
        freedom: {},
        freedomAxes: {},
        draft: null,
        selected: 'm1',
        currentDraft: () => null,
        resetSession: () => ({ discardedDraft: false }),
        start: noop,
        cancel: noop,
        setDraft: noop,
        select: noop,
        applyDraft: () => false,
        clearSecondPick: noop,
        pick: () => false,
        lock: () => null,
        pickFace: noop,
        stagePick: noop,
        edit: () => null,
        toggleSuppress: noop,
        remove: noop,
        ground: () => null,
        groundMany: () => null,
        without: () => [],
        highlight: { faces: [], instanceFaces: [], instances: [] },
      },
      instances: dupDoc.instances!,
      onRefused: noop,
    }),
  );
  assert.match(mateHtml, /data-mate-suppressed="true"/);
  assert.match(mateHtml, /억제됨/);
  assert.match(mateHtml, /data-mate-suppress-toggle="m1"/);
  assert.match(mateHtml, /억제 해제/);

  // 3. Duplicate Part Studio 7 instances disambiguate to #1 / #2 in BOTH Clearance & InterferenceInspector with mm³ (never mm²).
  const disambig = buildDisambiguatedInstanceNameMap(dupDoc.instances);
  const clrLabels = new Map<string, string>([
    ['inst3/', disambig.get('inst3')!],
    ['inst4/', disambig.get('inst4')!],
  ]);
  const aName = formatClearancePairPartName('inst3/b1', clrLabels, '부품');
  const bName = formatClearancePairPartName('inst4/b1', clrLabels, '부품');
  assert.notEqual(aName, bName);
  assert.match(aName, /#1/);
  assert.match(bName, /#2/);

  const evBox = evaluateDoc(box, 1);
  assert.equal(evBox.ok, true);
  if (evBox.ok) {
    const clashBodies = [
      { ...evBox.bodies[0]!, key: 'inst3/b1', instance: 'inst3' },
      { ...evBox.bodies[0]!, key: 'inst4/b1', instance: 'inst4' },
    ];
    const clashHtml = renderKo(
      createElement(InterferenceInspector, {
        doc: dupDoc,
        bodies: clashBodies,
        clashes: {
          checked: ['inst3/b1', 'inst4/b1'],
          scope: 'all',
          pairs: 1,
          clashes: [{ a: 'inst3/b1', b: 'inst4/b1', volume: 0 }],
          failures: [],
        },
        setClashes: noop,
        setSelection: noop,
      }),
    );
    assert.match(clashHtml, /#1/);
    assert.match(clashHtml, /#2/);
    assert.match(clashHtml, /mm³/);
    assert.doesNotMatch(clashHtml, /mm²/);
  }

  // 4. Esc cancel blurs top ribbon opener button in useStudioCommandEntry (no stuck focus highlight on 구멍).
  const entrySrc = readFileSync(resolve('src/app/useStudioCommandEntry.ts'), 'utf8');
  assert.match(entrySrc, /document\.activeElement\.closest\('nav\[aria-label="Tools"\]'\)\)[\s\S]{0,80}\.blur\(\)/);
});

test('#1798 Assemble tab UX & KO i18n: align toast, step explode unit parity & KO default name, mate connector/ready button, 90° badge clamping, BOM material/spacing, and joint unit/suffix/servo i18n', async () => {
  const { AssemblyStepsPanel } = await import('../src/ui/AssemblyStepsPanel.tsx');
  const { MatePanel } = await import('../src/ui/MatePanel.tsx');
  const { ConnectorEditor } = await import('../src/ui/MateConnector.tsx');
  const { BomBriefNotes } = await import('../src/ui/BomBriefNotes.tsx');
  const { JointsPanel } = await import('../src/ui/JointsPanel.tsx');
  const { RobotWorkspacePanel, formatJointDisplayLabel } = await import('../src/robot/RobotWorkspacePanel.tsx');
  const { stripInternalAssemblyLabelSuffix } = await import('../src/assembly/instanceDisplayLabels.ts');
  const { buildMeasureOverlays, clampMeasureOverlayPillLeft } = await import('../src/viewport/view/viewportMeasureOverlay.tsx');
  const { OrbitCamera } = await import('../src/viewport/camera.ts');
  const { addAssemblyStep } = await import('@barocss/cad-model/assembly');

  // 1. Align prerequisite toast is localized in KO via JSON i18n (zero untranslated English).
  const rawAlignReason = 'Select two or more bodies/parts to align, pick a planar, cylindrical, or conical face to mate, or select one body to drop on the floor.';
  const alignPrereqKo = classifyCommandPrereq(rawAlignReason, 'ko');
  assert.equal(alignPrereqKo.code, 'ALIGN_TARGET');
  assert.match(alignPrereqKo.reason, /정렬할 바디\/부품을 2개 이상 선택/);
  assert.doesNotMatch(alignPrereqKo.reason, /Select two or more|drop on the floor/i);
  const alignPrereqEn = classifyCommandPrereq(rawAlignReason, 'en');
  assert.equal(alignPrereqEn.reason, rawAlignReason);

  // 2. AssemblyStepsPanel unifies slider & numeric input on factor (0–2×) and localizes default step name (`Step 1` -> `1단계`).
  const box = rectanglePart(30, 30, 10);
  const stepBaseDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'inst1', name: 'Bracket', doc: box, position: [0, 0, 0], rotation: [0, 0, 0] },
      { id: 'inst2', name: 'Cover', doc: box, position: [0, 0, 10], rotation: [0, 0, 0] },
    ],
  };
  const steppedDoc = addAssemblyStep(stepBaseDoc, { add: ['inst1'], explode: 1.5 }).doc;
  const stepsHtmlKo = renderKo(
    createElement(AssemblyStepsPanel, {
      doc: steppedDoc,
      index: 0,
      offer: null,
      faded: false,
      problems: [],
      onGo: noop,
      onFaded: noop,
      onNew: noop,
      onRename: noop,
      onNote: noop,
      onExplode: noop,
      onAddSelected: noop,
      onTransfer: noop,
      onTakeOut: noop,
      onCaptureView: noop,
      onResetView: noop,
      onClearView: noop,
      onMove: noop,
      onDelete: noop,
      onClose: noop,
    }),
  );
  assert.match(stepsHtmlKo, /data-step-explode-slider="true"[\s\S]{0,1500}aria-valuemin="0"[\s\S]{0,120}aria-valuemax="2"/);
  assert.match(stepsHtmlKo, /data-step-explode-readout="true"[^>]*>×1\.5</);
  assert.match(stepsHtmlKo, /type="number"[^>]*min="0"[^>]*max="2"[^>]*value="1\.5"/);
  assert.doesNotMatch(stepsHtmlKo, /data-step-explode-readout="true"[^>]*>[^<]*%/);
  assert.match(stepsHtmlKo, /<em>×<\/em>/);
  assert.match(stepsHtmlKo, /aria-label="단계 이름"[^>]*value="1단계"/);
  assert.doesNotMatch(stepsHtmlKo, /value="Step 1"/);
  const reviewSrc = readFileSync(resolve('src/app/useAssemblyStepReview.ts'), 'utf8');
  assert.match(reviewSrc, /const defaultStepName = studioT\(locale, 'steps\.stepNum', \{ num: steps\.length \+ 1 \}\)/);

  // 3. MateConnector aligns checkbox directly next to label (no justify-between / field check-row), and MatePanel clears '기준 선택' once both planes are picked.
  const connectorHtmlKo = renderKo(
    createElement(ConnectorEditor, { label: '선택', value: undefined, onChange: noop }),
  );
  assert.match(connectorHtmlKo, /data-mate-connector-toggle="true"/);
  assert.doesNotMatch(connectorHtmlKo, /justify-between/);
  assert.doesNotMatch(connectorHtmlKo, /field check-row/);
  const editorsSrc = readFileSync(resolve('src/ui/matePanelEditors.tsx'), 'utf8');
  assert.doesNotMatch(editorsSrc, /className="field check-row"/);

  const mateReadyHtmlKo = renderKo(
    createElement(MatePanel, {
      assembly: {
        mates: [],
        problems: [],
        tables: new Map(),
        tableFor: () => ({ 'n1.top': { kind: 'plane', point: [0, 0, 10], normal: [0, 0, 1] } }),
        freedom: {},
        freedomAxes: {},
        draft: {
          kind: 'coincident',
          distance: 10,
          angle: 90,
          flip: false,
          picks: [
            { ref: { part: 'inst1', face: 'origin:xy' } },
            { ref: { part: 'inst2', face: 'origin:xz' } },
          ],
          preview: {
            resolvedKind: 'coincident',
            mate: { id: 'm1', kind: 'coincident', a: { part: 'inst1', face: 'origin:xy' }, b: { part: 'inst2', face: 'origin:xz' } },
            instances: stepBaseDoc.instances!,
          },
        },
        selected: null,
        currentDraft: () => null,
        resetSession: noop,
        start: noop,
        cancel: noop,
        setDraft: noop,
        select: noop,
        applyDraft: () => true,
        clearSecondPick: noop,
        pick: () => false,
        pickFace: noop,
        stagePick: noop,
        edit: () => null,
        lock: () => null,
        toggleSuppress: noop,
        remove: noop,
        ground: () => null,
        groundMany: () => null,
        without: () => [],
        highlight: { faces: [], instanceFaces: [], instances: [] },
      },
      instances: stepBaseDoc.instances!,
      onRefused: noop,
    }),
  );
  assert.match(mateReadyHtmlKo, /data-mate-picker-ready-apply="true"/);
  assert.match(mateReadyHtmlKo, />메이트 적용</);
  assert.doesNotMatch(mateReadyHtmlKo, />기준 선택</);

  // 4. Viewport Measure 90° primary & secondary angle badges clamp clear of --left-floating-end (left browser panel) and --inspector-open-w.
  const cam = new OrbitCamera();
  const stubViewportProps = { bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as Parameters<typeof buildMeasureOverlays>[0]['props'];
  const noopSetState = noop as unknown as Parameters<typeof buildMeasureOverlays>[0]['setMeasureDriveEdit'];
  const noopSetPull = noop as unknown as Parameters<typeof buildMeasureOverlays>[0]['setActiveMeasurePull'];
  const svgAngleItems: React.ReactNode[] = [];
  const angleRes = buildMeasureOverlays({
    props: stubViewportProps,
    cam,
    w: 1200,
    h: 800,
    studioT: (k, vars) => studioT('ko', k, vars),
    activeMeasureOverlay: {
      kind: 'angle',
      vertex: [0, 0, 0],
      dirA: [1, 0, 0],
      dirB: [0, 1, 0],
      armLen: 20,
      angleDeg: 90,
      label: '90°',
    },
    measureOverlayKey: 'angle-90',
    direct3dPullOut: { current: null },
    measureDriveEdit: null,
    setMeasureDriveEdit: noopSetState,
    measureDriveInputRef: { current: null },
    activeMeasurePull: null,
    setActiveMeasurePull: noopSetPull,
    activeMeasurePullRef: { current: null },
    redrawOverlay: noop,
    items: svgAngleItems,
  });
  const angleControlHtml = renderToStaticMarkup(createElement('div', null, angleRes.measureDriveControl));
  assert.match(angleControlHtml, /data-measure-angle-pill="true"/);
  assert.match(angleControlHtml, /--left-floating-end/);
  assert.match(angleControlHtml, /--inspector-open-w/);
  assert.match(angleControlHtml, />90°</);
  const angleSvgHtml = renderToStaticMarkup(createElement('svg', null, svgAngleItems));
  assert.doesNotMatch(angleSvgHtml, /data-measure-pill="true"/, 'angle pill must render via clamped HTML overlay rather than unclamped SVG');

  const svgSecItems: React.ReactNode[] = [];
  const secRes = buildMeasureOverlays({
    props: stubViewportProps,
    cam,
    w: 1200,
    h: 800,
    studioT: (k, vars) => studioT('ko', k, vars),
    activeMeasureOverlay: {
      kind: 'distance',
      a: [0, 0, 0],
      b: [30, 0, 0],
      valueMm: 30,
      label: '30 mm',
      secondaryAngle: {
        kind: 'angle',
        vertex: [0, 0, 0],
        dirA: [1, 0, 0],
        dirB: [0, 0, 1],
        armLen: 15,
        angleDeg: 90,
        label: '90°',
      },
    },
    measureOverlayKey: 'dist-sec-90',
    direct3dPullOut: { current: null },
    measureDriveEdit: null,
    setMeasureDriveEdit: noopSetState,
    measureDriveInputRef: { current: null },
    activeMeasurePull: null,
    setActiveMeasurePull: noopSetPull,
    activeMeasurePullRef: { current: null },
    redrawOverlay: noop,
    items: svgSecItems,
  });
  const secControlHtml = renderToStaticMarkup(createElement('div', null, secRes.measureDriveControl));
  assert.match(secControlHtml, /data-measure-secondary-angle-pill="true"/);
  assert.match(secControlHtml, /--left-floating-end/);
  assert.match(secControlHtml, />90°</);
  assert.match(clampMeasureOverlayPillLeft(12, 56), /calc\(var\(--left-floating-end, 64px\) \+ 56px\)/);

  // 5. BOM material KO consistency across BomPanel & AssemblySdkInspectorSection, plus clean scrollbar spacing above 설계 메모 포함.
  const sdkBomHtmlKo = renderKo(
    createElement(AssemblySdkInspectorSection, {
      doc: stepBaseDoc,
      bodies: [],
      name: '어셈블리 1',
      defaultMaterialId: 'aluminum-6061',
    }),
  );
  assert.match(sdkBomHtmlKo, /알루미늄 6061/);
  assert.doesNotMatch(sdkBomHtmlKo, /Aluminium 6061|Aluminum 6061/);
  assert.match(sdkBomHtmlKo, /min-w-\[6\.75rem\]/);
  const bomPanelSrc = readFileSync(resolve('src/ui/BomPanel.tsx'), 'utf8');
  assert.match(bomPanelSrc, /overflow-x-auto pb-2/);
  const emptyBomData = {
    bom: { lines: [], totalQty: 0, totalMass: 0 },
    made: [],
    view: { parts: [], elements: [] },
  } as unknown as Parameters<typeof BomBriefNotes>[0]['data'];
  const briefHtmlKo = renderKo(
    createElement(BomBriefNotes, {
      doc: stepBaseDoc,
      data: emptyBomData,
      name: '어셈블리 1',
      isCurrent: () => true,
      onError: noop,
    }),
  );
  assert.match(briefHtmlKo, /class="mt-3 pt-1"/);
  assert.match(briefHtmlKo, /설계 메모 포함/);

  // 6. JointsPanel KO pose unit (°), internal suffix stripping, mimic/gear clean labels, and localized servo catalog items.
  assert.equal(stripInternalAssemblyLabelSuffix('Part Studio 1 (dummy 1)', '부품'), 'Part Studio 1');
  assert.equal(stripInternalAssemblyLabelSuffix('Arm (inst2)', '부품'), 'Arm');
  assert.equal(stripInternalAssemblyLabelSuffix('inst3', '부품'), '부품 #3');
  assert.equal(stripInternalAssemblyLabelSuffix('Bracket #2', '부품'), 'Bracket #2');

  const robotTree = {
    version: 1 as const,
    base: 'base',
    links: [
      { id: 'base', part: 'base', name: 'Base' },
      { id: 'inst1~inst2#0', part: null, name: 'Link A (dummy 1)' },
      { id: 'inst1', part: 'inst1', name: 'Link A (dummy 2)' },
      { id: 'inst2', part: 'inst2', name: 'Link B (inst2)' },
    ],
    joints: [
      { key: 'base~inst1#0', type: 'revolute' as const, parent: 'base', child: 'inst1~inst2#0', origin: [0, 0, 0] as [number, number, number], axis: [1, 0, 0] as [number, number, number], mates: ['m1'] },
      { key: 'inst1~inst2#1', type: 'revolute' as const, parent: 'inst1~inst2#0', child: 'inst1', origin: [0, 0, 0] as [number, number, number], axis: [0, 1, 0] as [number, number, number], mates: ['m1'] },
      { key: 'inst1~inst2', type: 'revolute' as const, parent: 'inst1', child: 'inst2', origin: [0, 0, 0] as [number, number, number], axis: [0, 0, 1] as [number, number, number], mates: ['m2'], mimic: { joint: 'base~inst1#0', multiplier: -1, offset: 0 } },
    ],
    loops: [],
    couplings: [],
    problems: [],
    notes: [],
  };
  const jointsHtmlKo = renderKo(
    createElement(JointsPanel, {
      tree: robotTree,
      instances: stepBaseDoc.instances!,
      onBase: noop,
      values: {},
      onValue: noop,
      onHome: noop,
      playing: null,
      onPlay: noop,
      gears: [{ leader: 'inst1', follower: 'inst2', multiplier: -1, held: true, backlash: 0 }],
    }),
  );
  assert.match(jointsHtmlKo, /자세 \(°\)/);
  assert.doesNotMatch(jointsHtmlKo, /자세 \(degree\)/);
  assert.doesNotMatch(jointsHtmlKo, /\(dummy/i);
  assert.doesNotMatch(jointsHtmlKo, /\(inst2\)/);
  assert.doesNotMatch(jointsHtmlKo, /base~inst1#0를/);
  assert.match(jointsHtmlKo, /Link A → Link B ×-1\.0000/);

  assert.equal(
    formatJointDisplayLabel(robotTree.joints[2]!, robotTree, stepBaseDoc.instances!, 'ko'),
    'Link A → Link B (회전 +Z)',
  );

  const servoHtmlKo = renderKo(
    createElement(RobotWorkspacePanel, {
      tree: robotTree,
      instances: stepBaseDoc.instances!,
      readBodies: () => undefined,
      ready: true,
      workspace: null,
      onChange: noop,
      fileName: 'assy',
      onNotice: noop,
    }),
  );
  assert.match(servoHtmlKo, /마이크로 9g 서보/);
  assert.doesNotMatch(servoHtmlKo, /Micro 9g Servo/);
});
