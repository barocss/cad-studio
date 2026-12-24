import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { BASE, faceTableOf, solveAssembly as solveModelAssembly, type Mate, type MateKind } from '@barocss/cad-model/assembly';
import { emptyDoc, rectanglePart, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { jointTreeOf } from '@barocss/cad-model/robot';
import { loopCloserOf, loopResidual } from '@barocss/cad-model/robot/loop';
import { filletEdgeEndpoints, withFilletStations } from '../src/app/filletEndpoints.ts';
import { filletLaunchAvailability } from '../src/app/filletFamily.ts';
import { sharedHoleLayoutCommand, sharedHoleLayoutPair } from '../src/app/sharedHoleLayout.ts';
import {
  isWorkspacePaletteCommandId,
  resolveWorkspacePaletteTarget,
  WORKSPACE_PALETTE_COMMANDS,
} from '../src/app/workspacePaletteCommands.ts';
import {
  buildAndSolveStudioSdkAssembly,
  buildStudioInstanceWorldMatrices,
  computeClosedLoopEffectiveDof,
  deriveStudioSdkAssemblyFastView,
  estimateJointTreeDof,
  evaluateStudioSdkAssemblyFast,
  studioMateKindFromUnifiedEdge,
  UNIFIED_MATE_KINDS,
} from '../src/assembly/sdkAssemblyBridge.ts';
import { buildActivePartInstance, LibraryPanel } from '../src/ui/LibraryPanel.tsx';
import { solveInteractiveJointPose } from '../src/state/useJoints.ts';
import {
  ensureSolvedAssemblySnapshot,
  SOLVED_ASSEMBLY_STATE_STORE,
} from '../src/assembly/useSolvedAssemblyState.ts';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext.tsx';
import { findMissingI18nKeys, loadStudioLocale, saveStudioLocale } from '../src/i18n/studioI18n.ts';
import { pickHeldShellFace } from '../src/state/heldShellFaceReplacement.ts';
import { AssemblySdkInspectorSection } from '../src/ui/AssemblySdkInspectorSection.tsx';
import { FilletEndpointNotice } from '../src/ui/FilletEndpointNotice.tsx';
import { JointsPanel } from '../src/ui/JointsPanel.tsx';
import { InterferenceInspector } from '../src/ui/MeasurementInspector.tsx';
import { ModelTools } from '../src/ui/ModelTools.tsx';
import { withNode } from '@barocss/cad-model/doc';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');
const readSrc = (rel: string) => readFileSync(resolve(STUDIO_ROOT, rel), 'utf8');

function withSavedLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const prev = loadStudioLocale();
  try {
    saveStudioLocale(locale);
    return fn();
  } finally {
    saveStudioLocale(prev);
  }
}

test('#741: all 16 UnifiedMateKinds round-trip losslessly across root/base without dropping or collapsing kinds', () => {
  const baseDoc = rectanglePart(40, 40, 10);
  const baseEv = evaluateDoc(baseDoc, 1);
  assert.equal(baseEv.ok, true);
  if (!baseEv.ok) return;

  const partDoc = rectanglePart(20, 20, 10);
  const instances: PartInstance[] = [];
  const mates: Mate[] = [];

  const allKinds: readonly MateKind[] = [
    'coincident',
    'concentric',
    'distance',
    'angle',
    'tangent',
    'lock',
    'cam',
    'fastened',
    'ball',
    'universal',
    'cylindrical',
    'path',
    'slot',
    'gear',
    'rack-pinion',
    'screw',
  ];
  assert.equal(allKinds.length, 16);
  assert.deepEqual([...allKinds].sort(), [...UNIFIED_MATE_KINDS].sort());

  for (let i = 0; i < allKinds.length; i++) {
    const kind = allKinds[i]!;
    const instId = `inst_${i + 1}`;
    instances.push({
      id: instId,
      name: `Part ${i + 1}`,
      doc: partDoc,
      position: [(i + 1) * 30, 0, 10],
      rotation: [0, 0, 0],
    });
    const baseRefPart = i % 2 === 0 ? BASE : 'root';
    mates.push({
      id: `m_${kind}`,
      kind,
      a: { part: baseRefPart, face: 'n1.top', sig: { k: 'plane', p: [0, 0, 10], d: [0, 0, 1] } },
      b: { part: instId, face: 'n1.bottom', sig: { k: 'plane', p: [0, 0, 0], d: [0, 0, -1] } },
      ...(kind === 'distance' ? { distance: 5 } : {}),
      ...(kind === 'angle' ? { angle: 30 } : {}),
      ...(kind === 'screw' ? { pitchMmPerRev: 2.5, hand: 'right' as const } : {}),
      ...(kind === 'gear' ? { teethA: 20, teethB: 40 } : {}),
      ...(kind === 'rack-pinion' ? { pitchRadius: 15 } : {}),
      ...(kind === 'slot' || kind === 'path' ? { distance: 25, pathRatio: 0.5 } : {}),
    } as Mate);
  }

  const assemblyDoc: StudioDoc = {
    ...baseDoc,
    instances,
    mates,
  };
  const report = evaluateStudioSdkAssemblyFast(assemblyDoc, baseEv.bodies, {
    assemblyName: '16-Kind Lossless Verification',
    bomMode: 'flat',
    preserveRawMateKinds: true,
  });
  assert.ok(report, 'expected fast SDK assembly evaluation');
  assert.equal(report.solvedState.graph.mates.length, 16, 'all 16 mates must survive bridge translation without drop');

  const translatedKinds = report.solvedState.graph.mates.map(edge => edge.kind);
  assert.deepEqual(translatedKinds, [...allKinds], 'every unified mate edge must preserve its exact canonical kind');

  const recoveredKinds = report.solvedState.graph.mates.map(edge => studioMateKindFromUnifiedEdge(edge));
  assert.deepEqual(recoveredKinds, [...allKinds], 'every unified mate edge must round-trip back to its original Studio MateKind');
});

test('#741: all 8 official robot templates report 0 false conflicting and 100% Solve <-> JOINTS DOF parity via single SolvedAssemblyState store', () => {
  const index = JSON.parse(readSrc('src/samples/robots/index.json')) as Array<{
    id: string;
    title: string;
    file: string;
  }>;
  assert.equal(index.length, 8);

  const expectedDofBySample: Readonly<Record<string, number>> = {
    'arm-2r': 2,
    scara: 4,
    'arm-6r': 6,
    'gantry-ppp': 3,
    'pan-tilt': 2,
    gripper: 1,
    'four-bar': 1,
    'gear-joint': 1,
  };

  for (const sample of index) {
    const doc = JSON.parse(readSrc(`src/samples/robots/${sample.file}`)) as StudioDoc;
    const ev = evaluateDoc(doc, 1, 8, false);
    assert.equal(ev.ok, true, `${sample.id} must evaluate`);
    if (!ev.ok) continue;

    const beforeRev = SOLVED_ASSEMBLY_STATE_STORE.get()?.solveRevision ?? 0;
    const snap1 = ensureSolvedAssemblySnapshot(
      { buildStudioInstanceWorldMatrices, evaluateStudioSdkAssemblyFast },
      doc,
      ev.bodies,
      sample.title,
      null,
    );
    const snap2 = ensureSolvedAssemblySnapshot(
      { buildStudioInstanceWorldMatrices, evaluateStudioSdkAssemblyFast },
      doc,
      ev.bodies,
      sample.title,
      null,
    );
    assert.equal(snap1, snap2, `${sample.id}: repeated store reads must reuse identical snapshot without re-solving`);
    assert.equal(snap2.solveRevision, beforeRev + 1, `${sample.id}: solveRevision must increment strictly once`);
    assert.ok(snap1.solvedState && snap1.evaluation);
    assert.notEqual(snap1.solvedState.status, 'conflicting', `${sample.id} must never report false conflicting`);

    const expectedDof = expectedDofBySample[sample.id]!;
    assert.equal(snap1.solvedState.dof, expectedDof, `${sample.id} SolvedAssemblyState DOF must equal ${expectedDof}`);
    assert.equal(snap1.evaluation.solved.degreesOfFreedom, expectedDof);

    // Build JointTree with evaluated instance gear metadata (same as useRobotExports)
    const instTables = new Map<string, ReturnType<typeof faceTableOf>>();
    const instGears = new Map<string, NonNullable<(typeof ev.bodies)[number]['gear']>[]>();
    for (const inst of doc.instances ?? []) {
      instTables.set(inst.id, faceTableOf(inst.doc));
      const instEv = evaluateDoc(inst.doc, 1, 8, false);
      if (instEv.ok) {
        instGears.set(
          inst.id,
          instEv.bodies.flatMap(b => (b.gear ? [b.gear] : [])),
        );
      }
    }
    const baseTable = doc.nodes.length > 0 ? faceTableOf(doc) : undefined;
    const tableLookup = (p: string) => (p === BASE ? baseTable : instTables.get(p));
    const modelSolved = solveModelAssembly(doc.instances ?? [], doc.mates ?? [], tableLookup);
    const tree = jointTreeOf(
      doc,
      modelSolved,
      tableLookup,
      p => (p === BASE ? ev.bodies.flatMap(b => (b.gear ? [b.gear] : [])) : instGears.get(p) ?? []),
    );
    assert.equal(estimateJointTreeDof(tree), expectedDof, `${sample.id} JointTree DOF must equal ${expectedDof}`);

    // Render both AssemblySdkInspectorSection and JointsPanel against the single shared store
    const sdkHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(AssemblySdkInspectorSection, {
          doc,
          bodies: ev.bodies,
          name: sample.title,
        }),
      ),
    );
    assert.equal(
      SOLVED_ASSEMBLY_STATE_STORE.get()?.solveRevision,
      beforeRev + 1,
      `${sample.id}: rendering AssemblySdkInspectorSection must reuse shared store without a second solve`,
    );
    assert.match(sdkHtml, new RegExp(`자유도 ${expectedDof}`));

    const jointsHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(JointsPanel, {
          tree,
          instances: doc.instances ?? [],
          onBase: () => {},
          values: {},
          onValue: () => {},
          onHome: () => {},
          playing: null,
          onPlay: () => {},
          gears: [],
          solverDof: snap1.solvedState.dof,
        }),
      ),
    );
    assert.match(jointsHtml, new RegExp(`data-joints-dof="${expectedDof}"`));
    assert.match(jointsHtml, /data-joints-dof-parity="aligned"/);

    // Deriving indented BOM & exploded views reuses the same solvedState object without re-solving
    const derived = deriveStudioSdkAssemblyFastView(snap1.evaluation, { bomMode: 'indented', explodeScale: 0.5 });
    assert.equal(derived.solvedState, snap1.solvedState);

    // InterferenceInspector also reads the same canonical SolvedAssemblyState from the store
    const clashHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(InterferenceInspector, {
          doc,
          bodies: ev.bodies,
          clashes: { scope: 'all', checked: [], pairs: 0, clashes: [], failures: [] },
          setClashes: () => {},
          setSelection: () => {},
        }),
      ),
    );
    assert.match(clashHtml, new RegExp(`data-interference-solved-dof="${expectedDof}"`));
  }
});

test('#967: Assemble 1280px compact ribbon groups Placement flyout, adds native title tooltips, keep-all CSS, and motion command palette target', () => {
  const doc = emptyDoc();
  const koHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ModelTools, {
        workspace: 'Assemble',
        sketch: null,
        setSketch: () => {},
        clearSketchProfile: () => {},
        sketchWorkspace: { request: () => {}, rememberFocus: () => {} },
        command: {
          ctx: { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
          current: true,
          activeId: null,
          startTool: () => {},
          toolDragStart: () => {},
          toolDragEnd: () => {},
        },
        panels: {
          bomOpen: false,
          setBomOpen: () => {},
          rebuildOpen: false,
          setRebuildOpen: () => {},
          variantsOpen: false,
          setVariantsOpen: () => {},
        },
        domainPacks: {
          active: new Set(),
          toggle: () => {},
        },
        assembleActions: {
          openInsertPart: () => {},
          openMate: () => {},
          openSteps: () => {},
          toggleClearance: () => {},
          clearanceActive: false,
        },
        openPalette: () => {},
      }),
    ),
  );

  assert.match(koHtml, /data-assemble-cta="insert-part"/);
  assert.match(koHtml, /data-assemble-cta="mate"/);
  assert.match(koHtml, /data-assemble-flyout="placement"/);
  assert.match(koHtml, /aria-label="BOM"[^>]*title="/);
  assert.match(koHtml, /aria-label="조인트"[^>]*title="/);

  // Command palette matches both English 'motion' and Korean '모션'
  const motionCmd = WORKSPACE_PALETTE_COMMANDS.find(c => c.id === 'assembly-joints-motion');
  assert.ok(motionCmd, 'expected assembly-joints-motion in WORKSPACE_PALETTE_COMMANDS');
  assert.match(motionCmd.keywords ?? '', /\bmotion\b/);
  assert.match(motionCmd.keywords ?? '', /모션/);
  assert.equal(isWorkspacePaletteCommandId('assembly-joints-motion'), true);
  assert.deepEqual(resolveWorkspacePaletteTarget('assembly-joints-motion'), {
    workspace: 'Assemble',
    subAction: 'assembly-motion',
  });

  const css = readSrc('src/ui/workspace-ia.css');
  assert.match(css, /word-break:\s*keep-all;/);
});

test('#1035: all 5 Solid helper modules localize all 8 reason strings in Korean while preserving exact English contracts and 100% EN/KO key parity', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(
    parity.ok,
    true,
    `i18n parity mismatch: missing=${parity.missingInTarget.join(',')}, extra=${parity.extraInTarget.join(',')}, empty=${parity.emptyInTarget.join(',')}`,
  );

  const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };

  // 1. heldShellFaceReplacement (2 reasons)
  const enShellUnavail = withSavedLocale('en', () => pickHeldShellFace(emptyDoc(), 0, [], [], { face: null }));
  const koShellUnavail = withSavedLocale('ko', () => pickHeldShellFace(emptyDoc(), 0, [], [], { face: null }));
  assert.equal(enShellUnavail.ok, false);
  assert.equal(koShellUnavail.ok, false);
  if (!enShellUnavail.ok && !koShellUnavail.ok) {
    assert.match(enShellUnavail.reason, /Shell opening face replacement is unavailable/);
    assert.match(koShellUnavail.reason, /쉘 개구면 교체를 사용할 수 없습니다/);
  }

  // 2. filletEndpoints + FilletEndpointNotice (unsupported, ambiguous, stationProblems)
  const enFilletUnsupported = withSavedLocale('en', () => filletEdgeEndpoints(undefined));
  const koFilletUnsupported = withSavedLocale('ko', () => filletEdgeEndpoints(undefined));
  assert.ok('reason' in enFilletUnsupported && 'reason' in koFilletUnsupported);
  assert.match(enFilletUnsupported.reason, /Endpoint locations require one original straight or open circular edge/);
  assert.match(koFilletUnsupported.reason, /끝점 위치 표시는 단일 직선 또는 열린 원호 원본 모서리/);

  const koCurvedStation = withSavedLocale('ko', () =>
    withFilletStations({ start: [0, 0, 0], end: [10, 0, 0], curved: true }, [0.5]),
  );
  assert.ok(!('reason' in koCurvedStation) && koCurvedStation.stationProblem?.includes('원본 직선 모서리'));

  const koNoticeHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(FilletEndpointNotice, { locations: { start: [0, 0, 0], end: [10, 0, 0] } }),
    ),
  );
  assert.match(koNoticeHtml, /원본 모서리 끝점 좌표 \(읽기 전용\)/);

  // 3. useFilletEndpointDisplay (2 reasons verified via i18n wiring & source check)
  const displaySrc = readSrc('src/state/useFilletEndpointDisplay.ts');
  assert.match(displaySrc, /solid\.filletEndpoints\.readFailed/);
  assert.match(displaySrc, /solid\.filletEndpoints\.reading/);

  // 4. filletFamily (1 reason)
  const enFilletAvail = withSavedLocale('en', () => filletLaunchAvailability(emptyCtx, 'edge'));
  const koFilletAvail = withSavedLocale('ko', () => filletLaunchAvailability(emptyCtx, 'edge'));
  assert.equal(enFilletAvail.ok, false);
  assert.equal(koFilletAvail.ok, false);
  if (!enFilletAvail.ok && !koFilletAvail.ok) {
    assert.equal(enFilletAvail.reason, 'A current solid body is needed to choose a fillet type.');
    assert.match(koFilletAvail.reason, /필렛 유형을 선택하려면 현재 솔리드 바디가 필요합니다/);
  }

  // 5. sharedHoleLayout (reason + build refusal)
  let holeDoc = withNode(rectanglePart(40, 40, 12), {
    kind: 'hole',
    parent: { node: 1, side: 'solid' },
    center: [10, 10],
    radius: 2,
  });
  holeDoc = withNode(holeDoc, {
    kind: 'hole',
    parent: { node: 2, side: 'solid' },
    center: [10, 10],
    radius: 3,
    depth: 3,
  });
  const pair = sharedHoleLayoutPair(holeDoc.nodes, 3)!;
  assert.ok(pair);
  const staleCmd = sharedHoleLayoutCommand(holeDoc, pair, () => false);
  const enHoleAvail = withSavedLocale('en', () => staleCmd.available({ ...emptyCtx, doc: holeDoc }));
  const koHoleAvail = withSavedLocale('ko', () => staleCmd.available({ ...emptyCtx, doc: holeDoc }));
  assert.equal(enHoleAvail.ok, false);
  assert.equal(koHoleAvail.ok, false);
  if (!enHoleAvail.ok && !koHoleAvail.ok) {
    assert.equal(enHoleAvail.reason, 'The source features changed. Reopen their shared layout.');
    assert.match(koHoleAvail.reason, /원본 피처가 변경되었습니다/);
  }
});

test('#1499 multi-part tab workspace insertion works from an empty Assembly tab and is searchable by tab title', () => {
  const part26 = rectanglePart(60, 40, 20);
  const part27 = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 8 }),
    { kind: 'extrude', sketch: 0, height: 24 },
  );
  const emptyAssembly = emptyDoc();

  // Direct insertion of sibling Part Studio tab into an empty Assembly tab
  const inst1 = buildActivePartInstance(part26, '파트 26', undefined, emptyAssembly);
  assert.ok(inst1, 'expected PartInstance built from sibling tab part26');
  assert.equal(inst1.name, '파트 26');
  assert.equal(inst1.doc.nodes.length, part26.nodes.length);

  const asmWith1 = { ...emptyAssembly, instances: [inst1] };
  const inst2 = buildActivePartInstance(part27, '파트 27', undefined, asmWith1);
  assert.ok(inst2, 'expected PartInstance built from sibling tab part27');
  assert.notEqual(inst2.id, inst1.id, 'second inserted tab must get a distinct instance id');

  // LibraryPanel renders both workspace Part Studio tabs even when the active Assembly tab has 0 root nodes
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(LibraryPanel, {
        doc: emptyAssembly,
        documentSession: 1,
        workspace: 'Assemble',
        activePartName: 'Assembly 1',
        workspacePartTabs: [
          { tabId: 'tab-26', title: '파트 26', doc: part26, isActive: false },
          { tabId: 'tab-27', title: '파트 27', doc: part27, isActive: false },
        ],
        onCommit: () => {},
        onFitTableCommit: () => {},
        onError: () => {},
        onClose: () => {},
      }),
    ),
  );
  assert.match(html, /data-library-workspace-part-tab="tab-26"/);
  assert.match(html, /data-library-workspace-part-tab="tab-27"/);
  assert.match(html, /파트 26/);
  assert.match(html, /파트 27/);
});

test('#1499 4-bar closed kinematic loop converges to 1-DOF and articulates follower joints on crank drag', () => {
  const index = JSON.parse(readSrc('src/samples/robots/index.json')) as Array<{ id: string; file: string }>;
  const fourBarEntry = index.find(item => item.id === 'four-bar');
  assert.ok(fourBarEntry, 'expected four-bar sample in src/samples/robots/index.json');
  const fourBarDoc = JSON.parse(readSrc(`src/samples/robots/${fourBarEntry.file}`)) as StudioDoc;
  const ev = evaluateDoc(fourBarDoc, 0);
  assert.ok(ev.ok, 'four-bar sample doc must evaluate');

  const tables = new Map<string, ReturnType<typeof faceTableOf>>();
  tables.set(BASE, faceTableOf(fourBarDoc));
  for (const inst of fourBarDoc.instances ?? []) {
    tables.set(inst.id, faceTableOf(inst.doc));
  }
  const tableLookup = (part: string) => tables.get(part);
  const solved = solveModelAssembly(fourBarDoc.instances ?? [], fourBarDoc.mates ?? [], tableLookup);
  const solvedDoc: StudioDoc = { ...fourBarDoc, instances: solved.instances };
  const tree = jointTreeOf(solvedDoc, solved, tableLookup);
  assert.equal(tree.loops.length, 1, 'expected 1 closed kinematic loop in 4-bar linkage');

  const closedDof = computeClosedLoopEffectiveDof(solvedDoc, tree);
  assert.equal(closedDof, 1, 'planar 4-bar closed loop must converge to 1-DOF');

  const sdkReport = buildAndSolveStudioSdkAssembly(solvedDoc, ev.bodies, 'Four-Bar Test');
  assert.ok(sdkReport, 'expected SDK assembly report for 4-bar linkage');
  assert.equal(sdkReport.solvedState.dof, 1, 'SDK solvedState.dof must report 1-DOF for 4-bar closed loop');
  assert.equal(sdkReport.solved.degreesOfFreedom, 1, 'SDK solved.degreesOfFreedom must report 1-DOF');

  const closer = loopCloserOf(solvedDoc, tree);
  assert.ok(closer, 'expected LoopCloser for 4-bar linkage');
  assert.equal(closer.freedom, 1);
  const crankKey = closer.drivers[0]!;
  const crankAngle = (30 * Math.PI) / 180;
  const interactive = solveInteractiveJointPose(tree, {}, { [crankKey]: crankAngle }, closer);
  assert.ok(interactive.ok, 'driving 4-bar crank to 30 deg must close cleanly');
  if (interactive.ok) {
    assert.ok(Math.abs((interactive.pose[crankKey] ?? 0) - crankAngle) < 1e-6);
    const followerKeys = closer.free.filter(k => k !== crankKey);
    assert.equal(followerKeys.length, 2, 'expected 2 passive follower joints in 4-bar loop');
    assert.ok(
      followerKeys.some(k => Math.abs(interactive.pose[k] ?? 0) > 0.05),
      `expected follower links to articulate when crank turns 30 deg, got ${JSON.stringify(interactive.pose)}`,
    );
    const res = loopResidual(tree, closer, interactive.pose);
    assert.ok(res < 1e-6, `expected closed-loop residual < 1e-6 mm, got ${res}`);
  }
});
