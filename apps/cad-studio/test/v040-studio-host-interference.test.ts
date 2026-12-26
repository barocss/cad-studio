import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  handleStudioExtensionBridgeMessage,
  isSafeStudioExtensionIframeUrl,
  resolvePluginTargetBadge,
  resolveStudioUiDescriptor,
  STUDIO_EXTENSION_BRIDGE_CHANNEL,
} from '../src/plugins/studioPluginHost';
import {
  buildStudioInstanceWorldMatrices,
  classifyAssemblyPairUi,
  evaluateStudioSdkAssembly,
  evaluateStudioSdkAssemblyClash,
  evaluateStudioSdkAssemblyFast,
  SDK_ASSEMBLY_BOM_MODES,
} from '../src/assembly/sdkAssemblyBridge';
import { ensureSolvedAssemblySnapshot } from '../src/assembly/useSolvedAssemblyState';
import { computeSdkClashForDoc } from '../src/assembly/sdkClash.worker';
import { evaluateSampleHomePose } from '../src/assembly/interferenceTriage';
import { evaluateLiveAssemblyInterference } from '../src/assembly/liveJointInterference';
import { buildDistanceMateHandle } from '../src/assembly/distanceMateHandle';
import { solveAssembly, type FaceTable, type Mate } from '@barocss/cad-model/assembly';
import { printOptionsOf } from '../src/viewport/printSettings';
import { humanizeBrepFaceLabel } from '../src/ui/SimulateWorkspacePanel';
import { isStaticHostWithoutLocalApi } from '../src/chat/client';

test('v0.4.0 Track 3: target: studio UI extension badges, iframe URL hygiene & capability-gated postMessage bridge', () => {
  assert.deepEqual(resolvePluginTargetBadge({ target: 'universal' }), { target: 'universal', label: 'Universal' });
  assert.deepEqual(resolvePluginTargetBadge({ target: 'studio' }), { target: 'studio', label: 'Studio App' });

  assert.equal(isSafeStudioExtensionIframeUrl('https://cad-plugins.barocss.com/ext/panel.html'), true);
  assert.equal(isSafeStudioExtensionIframeUrl('http://127.0.0.1:4173/panel.html'), true);
  assert.equal(isSafeStudioExtensionIframeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeStudioExtensionIframeUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeStudioExtensionIframeUrl('http://evil.example/panel.html'), false);

  const sanitized = resolveStudioUiDescriptor({
    studioUi: {
      panelId: 'gear-wizard',
      title: 'Gear Wizard',
      slot: 'right-drawer',
      capabilities: ['selection:read', 'feature:insert'],
      iframeEntry: 'javascript:alert(1)',
    },
  });
  assert.ok(sanitized);
  assert.equal(sanitized.iframeEntry, undefined);

  const handlers = {
    readSelection: () => ({ nodeCount: 2 }),
    exportDocument: () => ({ format: 'barocss-cad-model' }),
  };

  // Granted capability succeeds
  const okRes = handleStudioExtensionBridgeMessage(
    { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: 'r1', capability: 'selection:read' },
    ['selection:read'],
    handlers,
  );
  assert.ok(okRes && okRes.ok);
  if (okRes?.ok) assert.deepEqual(okRes.data, { nodeCount: 2 });

  // Undeclared capability is strictly denied
  const denied = handleStudioExtensionBridgeMessage(
    { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: 'r2', capability: 'document:export' },
    ['selection:read'],
    handlers,
  );
  assert.ok(denied && !denied.ok && denied.error.includes('CAPABILITY_DENIED'));
});

test('v0.4.0 #29179: Assembly interference classifies intentional press-fit vs collision with depth & allowanceExceeded', () => {
  // Build two overlapping solids (10mm box overlapping 0.04mm with adjacent box -> thin press-fit depth ~0.02mm)
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [19.96, 0], max: [40, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 10 });
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // With inferPressFitMaxDepthMm = 0.05 -> classified intentional press-fit!
  const inferred = evaluateStudioSdkAssembly(doc, ev.bodies, { inferPressFitMaxDepthMm: 0.05 });
  assert.ok(inferred);
  assert.equal(inferred.interference.intentionalPairCount, 1);
  assert.equal(inferred.interference.hasCollision, false);
  const pair = inferred.interference.pairs[0];
  assert.equal(pair.classification, 'intentional');
  assert.ok(pair.interferenceDepthMm > 0 && pair.interferenceDepthMm <= 0.05);
  assert.ok(classifyAssemblyPairUi(pair).label.includes('Intentional press-fit ✓'));

  // With tight declared maxDepthMm = 0.005 -> allowanceExceeded collision!
  const exceeded = evaluateStudioSdkAssembly(doc, ev.bodies, {
    intentional: [{ idA: 'body_1', idB: 'body_2', kind: 'press-fit', maxDepthMm: 0.005 }],
  });
  assert.ok(exceeded);
  assert.equal(exceeded.interference.hasCollision, true);
  const exPair = exceeded.interference.pairs[0];
  assert.equal(exPair.allowanceExceeded, true);
  assert.equal(classifyAssemblyPairUi(exPair).allowanceWarning, true);
});

test('PR #38 Adversarial QA P1 fixes: Print defaults to top layer, humanized faces, zero ticket leaks & static host probe skip', () => {
  // P1-2: Manufacture Print preview defaults to full model (clamped to top layer)
  const po = printOptionsOf(emptyDoc());
  assert.equal(po.layer, Number.MAX_SAFE_INTEGER);

  // P1-5: Humanized B-Rep faces & zero internal ticket IDs in Assemble labels
  assert.equal(humanizeBrepFaceLabel('n1.side3'), 'Side Face 4');
  assert.equal(humanizeBrepFaceLabel('n1.top#1'), 'Top Face');
  assert.equal(humanizeBrepFaceLabel('n1.bottom'), 'Bottom Face');
  for (const mode of SDK_ASSEMBLY_BOM_MODES) {
    assert.ok(!/#\d+/.test(mode.label), `Unexpected internal ticket ID in BOM mode label: ${mode.label}`);
  }

  // P1-6: Static public hosts skip local /api/*/status probes (0 HTTP 404s)
  assert.equal(isStaticHostWithoutLocalApi({ hostname: 'cad.barocss.com', protocol: 'https:' }), true);
  assert.equal(isStaticHostWithoutLocalApi({ hostname: 'barocss.github.io', protocol: 'https:' }), true);
  assert.equal(isStaticHostWithoutLocalApi({ hostname: '127.0.0.1', protocol: 'http:' }), false);
  assert.equal(isStaticHostWithoutLocalApi({ hostname: 'localhost', protocol: 'http:' }), false);
});

test('#2038: Fastened through-penetration (40×40×12 box + Ø16×30 cylinder) reports 1 penetration with positive depth & volume matching Joint live check', async () => {
  // Build 40×40×12 mm box part (`boxDoc`) and Ø16×30 mm cylinder part (`cylDoc`).
  let boxDoc = emptyDoc();
  boxDoc = withNode(boxDoc, { kind: 'sketch', profile: 'rectangle', min: [-20, -20], max: [20, 20] });
  boxDoc = withNode(boxDoc, { kind: 'extrude', sketch: 0, height: 12 });
  const boxEv = evaluateDoc(boxDoc, 1);
  assert.equal(boxEv.ok, true);
  if (!boxEv.ok) return;

  let cylDoc = emptyDoc();
  cylDoc = withNode(cylDoc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 8 });
  cylDoc = withNode(cylDoc, { kind: 'extrude', sketch: 0, height: 30 });
  const cylEv = evaluateDoc(cylDoc, 2);
  assert.equal(cylEv.ok, true);
  if (!cylEv.ok) return;

  const boxFaces: FaceTable = {
    'n1.top': { kind: 'plane', point: [0, 0, 12], normal: [0, 0, 1], x: [1, 0, 0] },
    'n1.bottom': { kind: 'plane', point: [0, 0, 0], normal: [0, 0, -1], x: [1, 0, 0] },
  };
  const cylFaces: FaceTable = {
    'n1.top': { kind: 'plane', point: [0, 0, 30], normal: [0, 0, 1], x: [1, 0, 0] },
    'n1.bottom': { kind: 'plane', point: [0, 0, 0], normal: [0, 0, -1], x: [1, 0, 0] },
  };
  const tableFor = (partId: string) => (partId === 'box' ? boxFaces : partId === 'cyl' ? cylFaces : undefined);

  // Fasten cylinder bottom (`n1.bottom`, z=0, normal -Z) to box top (`n1.top`, z=12, normal +Z) with `flip: false`:
  // In Studio's native solver (`flexible.js`), `fastened` with `flip: false` aligns normals parallel (-Z -> +Z),
  // flipping the cylinder upside-down so z_world ∈ [-18, 12] penetrates straight through the 12 mm box (`z ∈ [0, 12]`)!
  const rawInstances = [
    { id: 'box', name: 'Box 40×40×12', doc: boxDoc, position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], grounded: true },
    { id: 'cyl', name: 'Cylinder Ø16×30', doc: cylDoc, position: [0, 0, 25] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] },
  ];
  const penetratingMate: Mate = {
    id: 'm_fastened_through',
    kind: 'fastened',
    a: { part: 'box', face: 'n1.top' },
    b: { part: 'cyl', face: 'n1.bottom' },
    flip: false,
  };
  const solved = solveAssembly(rawInstances, [penetratingMate], tableFor);
  assert.equal(solved.pending, false);

  const asmDoc = {
    ...emptyDoc(),
    instances: solved.instances,
    mates: [penetratingMate],
  };
  const rawWorld = buildStudioInstanceWorldMatrices(asmDoc, null);
  // 1. Live Joint Interference detector detects 1 volumetric collision.
  const live = evaluateLiveAssemblyInterference([
    { id: 'box', name: 'Box 40×40×12', bodies: boxEv.bodies, transform: rawWorld['box'] ?? null },
    { id: 'cyl', name: 'Cylinder Ø16×30', bodies: cylEv.bodies, transform: rawWorld['cyl'] ?? null },
  ]);
  assert.equal(live.clashCount, 1, 'Joint live check must detect 1 penetration');

  // 2. Interference Check (`ensureSolvedAssemblySnapshot` + `evaluateStudioSdkAssemblyClash` + `evaluateSampleHomePose`)
  // must ALSO detect 1 real penetration (never 0 penetrations / flush contact!) with positive depth and ~2,413 mm³ overlap volume.
  const snap = ensureSolvedAssemblySnapshot(
    { buildStudioInstanceWorldMatrices, evaluateStudioSdkAssemblyFast },
    asmDoc,
    [],
    'Through Penetration Repro',
    null,
  );
  assert.ok(snap.evaluation);
  const directClash = evaluateStudioSdkAssemblyClash(snap.evaluation.solved, { computeExactVolume: true });
  const clash = computeSdkClashForDoc({
    id: 1,
    doc: asmDoc,
    assemblyName: 'Through Penetration Repro',
    instanceWorldMatrices: snap.instanceWorldMatrices,
    computeExactVolume: true,
  });
  assert.equal(directClash.interference.pairs.length, 1);
  assert.ok(clash);
  const homePose = evaluateSampleHomePose(
    'through-penetration',
    clash.interference.pairs.map(p => ({
      partA: p.idA,
      partB: p.idB,
      volumeMm3: p.interferenceVolumeMm3,
      penetrationDepthMm: p.interferenceDepthMm,
    })),
  );
  assert.equal(homePose.penetrationCount, 1, 'Interference Check panel must report 1 real penetration (not 0 / contact)');
  assert.equal(homePose.contactCount, 0);
  const hit = clash.interference.pairs[0]!;
  assert.ok(hit.interferenceDepthMm > 5, `Expected positive penetration depth > 5 mm, got ${hit.interferenceDepthMm}`);
  assert.ok(
    hit.interferenceVolumeMm3 > 1500,
    `Expected positive overlap volume (~2412.7 mm³), got ${hit.interferenceVolumeMm3}`,
  );

  // 3. Conversely, `flip: true` places the cylinder upright outside the box (`z ∈ [12, 42]`, flush contact only -> 0 penetrations).
  const flushMate: Mate = { ...penetratingMate, flip: true };
  const solvedFlush = solveAssembly(rawInstances, [flushMate], tableFor);
  const flushDoc = { ...emptyDoc(), instances: solvedFlush.instances, mates: [flushMate] };
  const flushSnap = ensureSolvedAssemblySnapshot(
    { buildStudioInstanceWorldMatrices, evaluateStudioSdkAssemblyFast },
    flushDoc,
    [],
    'Flush Fastened Repro',
    null,
  );
  assert.ok(flushSnap.evaluation);
  const flushClash = computeSdkClashForDoc({
    id: 2,
    doc: flushDoc,
    assemblyName: 'Flush Fastened Repro',
    instanceWorldMatrices: flushSnap.instanceWorldMatrices,
    computeExactVolume: true,
  });
  assert.ok(flushClash);
  const flushHomePose = evaluateSampleHomePose(
    'flush-fastened',
    flushClash.interference.pairs.map(p => ({
      partA: p.idA,
      partB: p.idB,
      volumeMm3: p.interferenceVolumeMm3,
      penetrationDepthMm: p.interferenceDepthMm,
    })),
  );
  assert.equal(flushHomePose.penetrationCount, 0, 'Flush non-penetrating fastened mate must report 0 penetrations');

  // 4. Clearing `assembly.selected` (null mateId) removes any leftover yellow mate/joint arrow handle.
  assert.equal(
    buildDistanceMateHandle({
      doc: asmDoc,
      mateId: null as unknown as string,
      tableFor,
      previewDistance: null,
      onDrag: () => {},
      onType: () => {},
    }),
    null,
  );
});
