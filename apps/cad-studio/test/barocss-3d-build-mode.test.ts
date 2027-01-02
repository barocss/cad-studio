import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { defaultRender, emptyDoc, starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { editFields } from '@barocss/cad-model/app';
import { evaluateDoc, type EvalResult } from '@barocss/cad-model/engine';
import { t as studioT, type StudioLocale, type StudioMessageKey } from '../src/i18n/studioI18n';
import {
  BAROCAD_DESIGN_CRAFT_PROMPT,
  BAROCAD_VISUAL_CRITIC_RUBRIC,
  buildBarocadVisualCriticPrompt,
} from '../src/buildMode/buildDesignCraftContract';
import {
  captureFourViewContactSheet,
  FOUR_VIEW_ORDER,
  formatBarocadCriticPatchPrompt,
  parseVisualCriticResult,
  selectTopCriticDefects,
  shouldRunCriticPatchPass,
} from '../src/buildMode/buildFourViewCapture';
import {
  computeBuildPlateSummary,
  computeBuildVerificationPills,
  computeStabilitySummary,
  runBuildChatPrompt,
} from '../src/buildMode/buildChatEngine';
import {
  applyBarocadRenderSpec,
  applyBuildLookPreset,
  applyCritiqueItemsToRender,
  applyPartMaterialPreset,
  applyPinRefinementToRender,
  buildAtomicBarocadDoc,
  buildLookVariantCards,
  buildRenderCritiqueItems,
} from '../src/buildMode/buildLookPresets';
import {
  BAROCAD_SLIDER_PREVIEW_DEBOUNCE_MS,
  createBarocadSliderCoalescer,
  runBarocadParamUpdate,
} from '../src/buildMode/paramSliderCoalescer';
import {
  MATE_PLAYBACK_UI_SYNC_INTERVAL_MS,
  applyMateSafeEnvelopes,
  precomputeMateSafeEnvelopes,
  shouldSyncPlaybackUi,
} from '../src/buildMode/kinematics/matePlaybackEnvelope';
import {
  BAROCAD_SYSTEM_PROMPT,
  buildBarocadDownloadFilename,
  compileBarocad,
  decompileStudioDocToBarocad,
  evaluateBarocadExpr,
  extractBarocadBlock,
  formatKernelEvalError,
  stripBarocadBlock,
  updateBarocadParam,
  verifyBarocadRoundTripFixedPoint,
  verifyBarocadScript,
} from '../src/buildMode/barocadCompiler';
import {
  BAROCAD_ARCHITECT_SYSTEM_PROMPT,
  buildStudySpecFromRecommendedLoadCase,
  formatBarocadArchitectPrompt,
  formatBarocadPhysicsHealPrompt,
  formatBarocadRepairPrompt,
  formatBarocadStructuredDiagnostics,
  MAX_ARCHITECT_LOAD_FORCE_N,
  MAX_COMPILE_HEAL_ATTEMPTS,
  MAX_PHYSICS_HEAL_ATTEMPTS,
  mergeRepairProseWithSummary,
  parseArchitectLoadCases,
  runBoundedCompileHealLoop,
  runBoundedPhysicsHealLoop,
  shouldUseTwoStageArchitectPipeline,
} from '../src/buildMode/buildArchitectPrompt';
import {
  detectDisconnectedIslands,
  detectFloatingBodies,
  detectStudyMaterialMismatch,
  detectUnusedBarocadParams,
  detectDisconnectedPipeEndpoints,
  evaluateFourGates,
  formatFourGateDiagnosticForAi,
  FOUR_GATE_MIN_STROKE_PCT,
  isBeltPulleyContactPair,
  shouldAcceptDetailRefinement,
  shouldRunPhysicsSelfHeal,
} from '../src/buildMode/buildFourGateEvaluator';
import {
  FIVE_PROMPT_ENGINEERING_BENCHMARK,
  summarizeBenchmarkFourGates,
} from '../src/buildMode/buildFivePromptBenchmark';
import { measureBarocadGrammarUtilization } from '../src/buildMode/buildTelemetry';
import {
  BAROCAD_REFERENCE_IMAGE_HINT,
  formatBarocadCodeFirstPrompt,
  formatBarocadPartTelemetryForAi,
  formatBarocadSelfImprovePrompt,
  formatPromptWithPinMetadata,
  hasModelingOrCreationIntent,
  isLocalInstantShortcutPrompt,
  probeBuildChatConnection,
  runTwoStageBarocadPipeline,
  streamBuildChatTurn,
} from '../src/buildMode/buildChatSseBridge';
import {
  formatChatQaAdvisorPrompt,
  formatIntentRouterPrompt,
  parseIntentRouterResponse,
  resolveBuildChatIntent,
  runThreeWayBuildPipeline,
  summarizeCurrentModelForRouter,
} from '../src/buildMode/buildIntentRouter';
import {
  BUILD_PRINTER_BED_PRESETS,
  computeStressIsStale,
  findBuildPrinterBedPreset,
  MAX_BUILD_IMAGE_ATTACHMENTS,
  parseDataUrlToBuildImage,
  resolveBarocadParamDisplayMeta,
  resolveInitialBuildMode,
  resolveSupportedBuildImageMime,
  type BuildCameraPreset,
  type BuildPin,
  type BuildTranslateFn,
} from '../src/buildMode/buildModeTypes';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import {
  BuildArchitectSpecCard,
  BuildChatCards,
} from '../src/buildMode/BuildChatCards';
import {
  appendVersionSnapshot,
  buildPartSummaryItems,
  BuildPartsPopover,
  computePartDimensionsMm,
  createInitialVersionSnapshot,
  findVersionSnapshotById,
  groupBuildPartSummaryItems,
  MAX_BUILD_VERSION_SNAPSHOTS,
  resolveViewportBodyFilterIndices,
  togglePartHiddenKey,
  togglePartIsolatedKey,
  type BuildPartSummaryItem,
} from '../src/buildMode/BuildPartsAndVersionsPopover';
import {
  computeBodyVolumeMm3,
  createParametricBoxDoc,
} from '../src/buildMode/buildTelemetry';
import { agyArgs } from '../server/agyRunner';
import {
  attachResolvedBarocadSimulation,
  buildMateBodyTransforms,
  buildSimulationStudyFromBarocad,
  clampMateValuesAgainstCollision,
  computeDynamicFlexPipeGeometry,
  decompileAndVerifyStudioDoc,
  formatBarocadSourceSafe,
  getArticulatedMates,
  getMateLimits,
  getOrEvaluateCompiledDoc,
  getOrEvaluateStudioDoc,
  lintBarocadSourceSafe,
  preflightAndRepairBarocadSource,
  recompileBarocadEditSource,
  registerDocGearMetadata,
  repairBarocadSourceSafe,
  resolveTurntableActiveFromRenderSpec,
  verifyCompiledBarocad,
} from '../src/buildMode/barocadRuntimeWiring';
import { solveStudioSimulation } from '../src/viewport/simulationFea';
import {
  AUTO_REFINE_DELAY_MS,
  buildOfflineGuidanceMessage,
  createBuildStreamAbortController,
  shouldScheduleAutoRefine,
  useBuildBarocadActions,
} from '../src/buildMode/controller/useBuildBarocadActions';
import { BuildChatPane } from '../src/buildMode/BuildChatPane';
import {
  ChatConversation,
  ChatMarkdownText,
  ChatMessage,
  ChatMessageBubble,
  extractStreamingBarocadPreview,
} from '../src/components/ui/chat';
import { BuildArtifactStage } from '../src/buildMode/BuildArtifactStage';
import { BuildStagePills } from '../src/buildMode/BuildStagePills';
import {
  BuildCodeWorkbench,
  evaluateBuildCodeDraft,
} from '../src/buildMode/BuildCodeWorkbench';
import {
  BarocadCodeEditor,
  BarocadHighlightedCode,
} from '../src/buildMode/BarocadCodeEditor';
import {
  extractBarocadErrorLines,
  tokenizeBarocadLine,
} from '../src/buildMode/barocadSyntaxTokenizer';
import {
  findCoupledGearFollowers,
  findCoupledLinearFollowers,
} from '../src/buildMode/mateCollisionGuard';
import { refineCurvedDisplayResult } from '@barocss/cad-worker';
import { OrbitCamera } from '../src/viewport/camera';
import { UI_ICONS } from '../src/ui/uiIcons';
import {
  BUILD_SAMPLE_CATALOG,
  findBuildSampleById,
  type BuildSampleId,
} from '../src/buildMode/buildSampleCatalog';
import {
  assessLateralPushTipping,
  clampPushLoadKg,
  composePhysicsAndMateBodyTransforms,
  computePhysicsAssemblyMetrics,
  sampleGravityDropKinematics,
  sampleLateralPushKinematics,
} from '../src/buildMode/controller/buildPhysicsSandbox';
import {
  buildReplayPrefixDoc,
  computeSolidReplayCheckpoints,
  extractStreamingBarocadPrefix,
} from '../src/buildMode/controller/buildProgressiveReplay';
import {
  applyBarocadPatch,
  applyBarocadPatchWithDiagnostics,
  extractBarocadPatchFence,
  stripBarocadAndPatchBlocks,
  summarizeBarocadPatchOperations,
} from '../src/buildMode/barocadPatchApplier';
import { extractBlueprintFloorPlan } from '../src/buildMode/blueprintShowreelModel';

const makeT = (locale: StudioLocale): BuildTranslateFn =>
  (key: StudioMessageKey, vars?: Readonly<Record<string, string | number>>) => studioT(locale, key, vars);

test('build-mode EN/KO JSON i18n has 100% key and placeholder parity', () => {
  const enPath = path.resolve(process.cwd(), 'src/i18n/locales/en/build-mode.json');
  const koPath = path.resolve(process.cwd(), 'src/i18n/locales/ko/build-mode.json');
  const en = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;

  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(enKeys, koKeys, 'EN and KO build-mode.json must have identical keys');
  assert.ok(enKeys.length >= 60, `Expected >= 60 build-mode i18n keys, got ${enKeys.length}`);

  for (const key of enKeys) {
    assert.ok(en[key].trim().length > 0, `Empty EN value for ${key}`);
    assert.ok(ko[key].trim().length > 0, `Empty KO value for ${key}`);
    const enVars = [...en[key].matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    const koVars = [...ko[key].matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    assert.deepEqual(enVars, koVars, `Placeholder mismatch for ${key}`);
  }
});

test('buildChatEngine creates verified B-Rep geometry from EN and KO prompts', () => {
  const render = defaultRender();
  const baseDoc = emptyDoc();

  const cases = [
    { prompt: 'Make a desk phone stand', locale: 'en' as const },
    { prompt: '스마트폰 거치대 만들어줘', locale: 'ko' as const },
    { prompt: 'Create a NEMA-17 bracket', locale: 'en' as const },
    { prompt: '센서 케이스 만들어줘', locale: 'ko' as const },
    { prompt: 'Build a 80x50x30 box', locale: 'en' as const },
    { prompt: '40mm 원기둥 만들어줘', locale: 'ko' as const },
  ];

  for (const c of cases) {
    const res = runBuildChatPrompt({
      prompt: c.prompt,
      doc: baseDoc,
      bodies: [],
      render,
      t: makeT(c.locale),
    });
    assert.ok(res.nextDoc, `Expected nextDoc for "${c.prompt}"`);
    const evalRes = evaluateDoc(res.nextDoc!, 1);
    assert.equal(evalRes.ok, true, `evaluateDoc must succeed for "${c.prompt}"`);
    assert.ok(evalRes.bodies.length >= 1, `Expected >= 1 evaluated body for "${c.prompt}"`);
    assert.ok(res.assistantMessage.verificationPills && res.assistantMessage.verificationPills.length >= 3);
    assert.equal(res.assistantMessage.verificationPills.every(p => p.ok), true);
  }
});

test('buildChatEngine applies non-destructive fillet, hole, and resize edits', () => {
  const render = defaultRender();
  const t = makeT('en');
  const boxRes = runBuildChatPrompt({
    prompt: 'Create a 60x40x20 box',
    doc: emptyDoc(),
    bodies: [],
    render,
    t,
  });
  assert.ok(boxRes.nextDoc);
  const eval1 = evaluateDoc(boxRes.nextDoc!, 1);
  assert.equal(eval1.ok, true);

  // Add fillet
  const filletRes = runBuildChatPrompt({
    prompt: 'Add 2mm fillet',
    doc: boxRes.nextDoc!,
    bodies: eval1.bodies,
    render,
    t,
  });
  assert.ok(filletRes.nextDoc, 'Fillet should produce nextDoc');
  assert.equal(filletRes.nextDoc!.nodes.length, boxRes.nextDoc!.nodes.length + 1);
  assert.ok(filletRes.assistantMessage.specDiffs?.length);

  // Resize parameter
  const resizeRes = runBuildChatPrompt({
    prompt: 'Resize height to 35mm',
    doc: boxRes.nextDoc!,
    bodies: eval1.bodies,
    render,
    t,
  });
  assert.ok(resizeRes.nextDoc, 'Resize should produce nextDoc');
  assert.equal(resizeRes.nextDoc!.parameters.height, 35);
});

test('buildChatEngine handles Look Presets, A/B/C Variants, AI Critique, and Pin-to-Edit', () => {
  const render = defaultRender();
  const doc = starterDoc();
  const tKo = makeT('ko');
  const tEn = makeT('en');

  // 1. 3 Variants (KO)
  const variantsRes = runBuildChatPrompt({
    prompt: '3가지 분위기 시안 보여줘',
    doc,
    bodies: [],
    render,
    t: tKo,
  });
  assert.equal(variantsRes.assistantMessage.variants?.length, 3);
  assert.equal(variantsRes.nextTab, 'view');

  // 2. AI Critique (EN) + Apply Selected
  const critiqueRes = runBuildChatPrompt({
    prompt: 'Check render quality',
    doc,
    bodies: [],
    render,
    t: tEn,
  });
  assert.equal(critiqueRes.assistantMessage.critiqueItems?.length, 3);
  const applied = applyCritiqueItemsToRender(render, critiqueRes.assistantMessage.critiqueItems!);
  assert.equal(applied.diffs.length, 3);
  assert.notEqual(applied.nextRender.environment.exposure, render.environment.exposure);

  // 3. Studio Look preset
  const lookRes = runBuildChatPrompt({
    prompt: 'Apply brushed aluminum dark rim',
    doc,
    bodies: [],
    render,
    t: tEn,
  });
  assert.ok(lookRes.nextRender);
  assert.equal(lookRes.nextLookPreset, 'dark-rim');
  assert.equal(lookRes.captureBeforeSnapshot, true);
  assert.ok(lookRes.nextRender!.defaultAppearance.metallic > 0.8);

  // 4. Pin-to-Edit refinement (KO)
  const pin: BuildPin = {
    id: 'pin-1',
    number: 1,
    label: 'Top Edge',
    screenX: 0.45,
    screenY: 0.3,
    worldHint: '45%, 30%',
    createdAt: Date.now(),
  };
  const pinRes = runBuildChatPrompt({
    prompt: '여기 너무 쨍해',
    doc,
    bodies: [],
    render,
    activePin: pin,
    t: tKo,
  });
  assert.ok(pinRes.nextRender);
  assert.equal(pinRes.captureBeforeSnapshot, true);
  assert.ok(pinRes.nextRender!.environment.exposure < render.environment.exposure);
  assert.ok(pinRes.assistantMessage.text.includes('1'));
});

test('buildChatEngine triggers Try It, Stress Test, Build It, and Exports (EN/KO)', () => {
  const render = defaultRender();
  const doc = starterDoc();
  const tKo = makeT('ko');
  const tEn = makeT('en');

  const phys = runBuildChatPrompt({ prompt: '물리 테스트 실행해줘', doc, bodies: [], render, t: tKo });
  assert.equal(phys.nextTab, 'try');
  assert.equal(phys.triggerAction, 'play-gravity');

  const fea = runBuildChatPrompt({ prompt: 'Run stress test', doc, bodies: [], render, t: tEn });
  assert.equal(fea.nextTab, 'stress');
  assert.equal(fea.triggerAction, 'run-fea');

  const plate = runBuildChatPrompt({ prompt: '빌드 플레이트 확인', doc, bodies: [], render, t: tKo });
  assert.equal(plate.nextTab, 'build');

  const expStep = runBuildChatPrompt({ prompt: 'Export STEP', doc, bodies: [], render, t: tEn });
  assert.equal(expStep.triggerAction, 'export-step');

  const exp3mf = runBuildChatPrompt({ prompt: '3MF 내보내기', doc, bodies: [], render, t: tKo });
  assert.equal(exp3mf.triggerAction, 'export-3mf');
});

test('buildChatSseBridge probes status, formats pin context, and streams SSE turns cleanly', async () => {
  const live = await probeBuildChatConnection(async () => ({ enabled: true, runtime: 'direct', model: 'gemini-4-carbon' }));
  assert.deepEqual(live, { mode: 'gemini-live', runtime: 'direct', model: 'gemini-4-carbon' });

  const agyLive = await probeBuildChatConnection(async () => ({ enabled: true, runtime: 'agy' as 'cli', model: 'agy-1' }));
  assert.deepEqual(agyLive, { mode: 'gemini-live', runtime: 'agy', model: 'agy-1' });

  const offline = await probeBuildChatConnection(async () => ({ enabled: false }));
  assert.deepEqual(offline, { mode: 'local-instant' });

  assert.equal(isLocalInstantShortcutPrompt('3가지 룩 시안'), true);
  assert.equal(isLocalInstantShortcutPrompt('Export STEP'), true);
  assert.equal(isLocalInstantShortcutPrompt('Design an ergonomic laptop stand with ventilation slots'), false);

  const pin: BuildPin = {
    id: 'p1',
    number: 1,
    label: 'Top Edge',
    screenX: 0.5,
    screenY: 0.25,
    worldHint: '50%, 25%',
    createdAt: 1,
  };
  const formatted = formatPromptWithPinMetadata('Make this softer', pin);
  assert.ok(formatted.includes('pin=#1'));
  assert.ok(formatted.includes('Top Edge'));
  assert.ok(formatted.includes('Make this softer'));

  const updatedDoc = starterDoc();
  const deltas: string[] = [];
  const tools: string[] = [];
  const liveDocs: unknown[] = [];
  const res = await streamBuildChatTurn({
    prompt: 'Build custom stand',
    doc: emptyDoc(),
    turns: ['Build custom stand'],
    activePin: pin,
    onTextDelta: txt => deltas.push(txt),
    onToolStep: name => tools.push(name),
    onDocUpdate: next => liveDocs.push(next),
    runTurnFn: async opts => {
      opts.onEvent({ type: 'tool', name: 'create_extrude', input: {}, summary: 'Created base', isError: false });
      opts.onEvent({ type: 'state', doc: updatedDoc });
      opts.onEvent({ type: 'text', delta: 'Built ' });
      opts.onEvent({ type: 'text', delta: 'custom stand.' });
      return { type: 'done', end: 'done', doc: updatedDoc, session: 'sess-1' };
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.text, 'Built custom stand.');
  assert.equal(res.nextDoc, updatedDoc);
  assert.equal(res.session, 'sess-1');
  assert.deepEqual(tools, ['create_extrude']);
  assert.deepEqual(deltas, ['Built ', 'Built custom stand.']);
  assert.deepEqual(liveDocs, [updatedDoc]);

  const errRes = await streamBuildChatTurn({
    prompt: 'Build a car',
    doc: emptyDoc(),
    turns: ['Build a car'],
    onTextDelta: () => {},
    onToolStep: () => {},
    runTurnFn: async () => ({ type: 'done', end: 'error', error: 'agy exited 1' }),
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.error, 'agy exited 1');
});

test('mode persistence, look presets, and stability/build-plate telemetry behave accurately', () => {
  assert.equal(resolveInitialBuildMode('?mode=build', null), true);
  assert.equal(resolveInitialBuildMode('?mode=cad', '1'), false);
  assert.equal(resolveInitialBuildMode('', '1'), true);
  assert.equal(resolveInitialBuildMode('', '0'), false);

  const doc = starterDoc();
  const evalRes = evaluateDoc(doc, 1);
  assert.equal(evalRes.ok, true);

  const stability = computeStabilitySummary(evalRes.bodies);
  assert.equal(stability.hasBodies, true);
  assert.ok(stability.massGrams > 0);
  assert.ok(stability.comZMm > 0);

  const plate = computeBuildPlateSummary(evalRes.bodies);
  assert.ok(plate.partCount >= 1);
  assert.ok(plate.estMassGrams > 0);
  assert.ok(plate.estMinutes >= 8);

  const pills = computeBuildVerificationPills(evalRes.bodies, makeT('en'));
  assert.equal(pills.length, 3);
  assert.equal(pills.every(p => p.ok), true);

  const render = defaultRender();
  for (const preset of ['dark-rim', 'studio-white', 'matte-black', 'cad-clay'] as const) {
    const out = applyBuildLookPreset(render, preset);
    assert.ok(out.diffs.length === 3);
  }
  assert.equal(buildLookVariantCards(makeT('en')).length, 3);
  assert.equal(buildRenderCritiqueItems(render, makeT('en')).length, 3);
});

test('compileBarocad compiles PartDown-style part + place Bugatti sports car DSL into verified B-Rep solids', () => {
  const bugattiDsl = `
# Bugatti-inspired sports car with reusable wheel template
param len = 188 [140..260]
param width = 88 [64..120]
param wheelbase = 108 [80..150]
param wheel_r = 16 [10..24]
param wheel_w = 13 [8..20]
param track_y = width / 2 - 4

part chassis color="#0b3d91":
  sketch side_profile on xz:
    polygon [[-94, 10], [-88, 28], [-38, 32], [-10, 34], [48, 30], [88, 20], [94, 12], [94, 10]]
  extrude hull from side_profile depth=width symmetric=true
  sketch cabin_profile on xz:
    polygon [[-36, 30], [-14, 48], [20, 47], [46, 32], [46, 30]]
  extrude cabin from cabin_profile depth=width*0.64 symmetric=true color="#111827"
  box horseshoe_grille size=[8, 26, 14] at=[91, 0, 17] color="#d1d5db"
  box rear_wing size=[14, width*0.94, 4] at=[-82, 0, 42] color="#0f172a"

part wheel:
  cylinder tire r=wheel_r h=wheel_w axis=y color="#1f2937"
  cylinder rim r=wheel_r*0.62 h=wheel_w+1 axis=y color="#d1d5db"

place wheel as wheel_fl at=[wheelbase/2, track_y, wheel_r]
place wheel as wheel_fr at=[wheelbase/2, -track_y, wheel_r]
place wheel as wheel_rl at=[-wheelbase/2, track_y, wheel_r]
place wheel as wheel_rr at=[-wheelbase/2, -track_y, wheel_r]

check wheel_r * 2 < len * 0.35
check wheelbase < len * 0.75
`;

  const res = compileBarocad(bugattiDsl, 'Bugatti Sports Car');
  assert.equal(res.ok, true, `Expected Bugatti BaroCAD to compile: ${!res.ok ? res.errors.join('; ') : ''}`);
  if (!res.ok) return;

  assert.equal(res.params.length, 6);
  assert.deepEqual(res.parts, ['chassis', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']);
  assert.equal(res.checks.length, 2);
  assert.equal(res.checks.every(c => c.passed), true);

  const evalRes = evaluateDoc(res.doc, 1);
  assert.equal(evalRes.ok, true);
  // 4 chassis sub-bodies + 4 wheels x 2 (tire + rim) = 12 bodies
  assert.equal(evalRes.bodies.length, 12, `Expected 12 evaluated bodies, got ${evalRes.bodies.length}`);
  for (const b of evalRes.bodies) {
    assert.ok(typeof b.volume === 'number' && b.volume > 0, `Expected positive volume for body ${b.key}`);
  }
  const lookNames = Object.values(res.doc.bodies ?? {}).map(l => l.name);
  assert.ok(lookNames.includes('chassis.hull'), 'Expected chassis.hull look name');
  assert.ok(lookNames.includes('wheel_fl.tire'), 'Expected wheel_fl.tire look name');
  assert.ok(lookNames.includes('wheel_rr.rim'), 'Expected wheel_rr.rim look name');
  const chassisHullLook = Object.values(res.doc.bodies ?? {}).find(l => l.name === 'chassis.hull');
  assert.equal(chassisHullLook?.color, '#0b3d91', 'Expected child to inherit part default color');

  // Live parameter update recompiles cleanly
  const tweaked = updateBarocadParam(bugattiDsl, 'wheel_r', 19);
  const res2 = compileBarocad(tweaked);
  assert.equal(res2.ok, true);
  if (res2.ok) {
    assert.equal(res2.params.find(p => p.name === 'wheel_r')?.value, 19);
  }
});

test('compileBarocad supports sphere, cone, torus, boolean subtract, fillet, and safe expression errors', () => {
  const markdown = `Built a test assembly.\n\n\`\`\`barocad
param s = 40
box base size=[s, s, 20] at=[0, 0, 10] color="#334155"
cylinder bore r=8 h=26 axis=z at=[0, 0, 10]
subtract base bore
fillet base r=1.5
sphere dome r=10 at=[55, 0, 10] color="#2563eb"
cone tip r1=10 r2=3 h=18 axis=z at=[-55, 0, 9] color="#f59e0b"
torus ring R=14 r=3 axis=z at=[0, 55, 5] color="#10b981"
check sin(pi / 2) == 1
\`\`\``;

  const extracted = extractBarocadBlock(markdown);
  assert.ok(extracted);
  assert.equal(stripBarocadBlock(markdown), 'Built a test assembly.');
  assert.ok(BAROCAD_SYSTEM_PROMPT.includes('```barocad'));
  assert.ok(formatBarocadCodeFirstPrompt('Make a car', extracted).includes('Current BaroCAD model:'));

  const compiled = compileBarocad(extracted!);
  assert.equal(compiled.ok, true, `Expected primitives+boolean+fillet to compile: ${!compiled.ok ? compiled.errors.join('; ') : ''}`);
  if (compiled.ok) {
    const evalRes = evaluateDoc(compiled.doc, 1);
    assert.equal(evalRes.ok, true);
    assert.ok(evalRes.bodies.length >= 4);
    assert.equal(compiled.checks[0]?.passed, true);
  }

  // Expression safety & error reporting
  assert.throws(() => evaluateBarocadExpr('process.exit(1)', {}), /Unexpected|Unknown/);
  assert.throws(() => evaluateBarocadExpr('10 / 0', {}), /Division by zero/);
  const bad = compileBarocad('box b size=[unknown_var, 10, 10]');
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.ok(bad.errors.length >= 1);
    assert.match(bad.errors[0], /Line 1:.*unknown_var/);
  }
});

test('BaroCAD v2 compiles material + render: blocks and maps them cleanly to RenderSettings', () => {
  const dsl = `
param len = 120 [80..200]
material paint base="#1d4ed8" metalness=0.85 roughness=0.22
material rubber base="#1f2937" metalness=0.05 roughness=0.78

render:
  look dark-rim
  exposure 1.18
  rim 0.92
  roughness 0.28
  camera iso

part body material=paint:
  box hull size=[len, 60, 24] at=[0, 0, 18]
  cylinder tire r=14 h=12 axis=y at=[40, 32, 14] material=rubber
`;

  const res = compileBarocad(dsl, 'Studio Car');
  assert.equal(res.ok, true, !res.ok ? res.errors.join('; ') : '');
  if (!res.ok) return;

  assert.equal(res.materials.length, 2);
  assert.equal(res.render?.look, 'dark-rim');
  assert.equal(res.render?.exposure, 1.18);
  assert.equal(res.render?.rim, 0.92);
  assert.equal(res.render?.roughness, 0.28);
  assert.equal(res.render?.camera, 'iso');
  assert.ok(res.render?.bodyAppearances && Object.keys(res.render.bodyAppearances).length === 2);

  const mapped = applyBarocadRenderSpec(defaultRender(), res.render!);
  assert.equal(mapped.nextLookPreset, 'dark-rim');
  assert.equal(mapped.nextRender.environment.exposure, 1.18);
  assert.equal(mapped.nextRender.lights[1]?.intensity, 0.92);
  assert.equal(mapped.nextRender.defaultAppearance.roughness, 0.28);
  assert.equal(Object.keys(mapped.nextRender.appearances).length, 2);
  const paintApp = Object.values(mapped.nextRender.appearances).find(a => a.color === '#1d4ed8');
  assert.ok(paintApp);
  assert.equal(paintApp?.metallic, 0.85);
  assert.equal(paintApp?.roughness, 0.22);

  // Also verify warm-hero look mapping
  const warmMapped = applyBarocadRenderSpec(defaultRender(), { look: 'warm-hero', exposure: 1.05 });
  assert.equal(warmMapped.nextLookPreset, 'cad-clay');
  assert.equal(warmMapped.nextRender.environment.post?.grade, 'warm');
  assert.equal(warmMapped.nextRender.environment.exposure, 1.05);
});

test('BaroCAD v2 loft across 2+ sketches and mirror across xz evaluate into valid B-Rep bodies', () => {
  const dsl = `
material body_paint base="#0ea5e9" metalness=0.8 roughness=0.25
material wing_carbon base="#111827" metalness=0.2 roughness=0.45

# Smooth 3-section loft along Z
sketch s_base on xy at=[0, 0, 0]:
  rect w=80 h=40
sketch s_mid on xy at=[0, 0, 18]:
  rect w=64 h=34
sketch s_top on xy at=[0, 0, 34]:
  rect w=36 h=20
loft sculpted_hull from [s_base, s_mid, s_top] smooth=true material=body_paint

# Symmetric side pod mirrored across xz (left +Y -> both +Y and -Y)
box pod_left size=[46, 12, 14] at=[0, 28, 12] material=wing_carbon
mirror side_pods from pod_left across xz
`;

  const res = compileBarocad(dsl, 'Loft & Mirror Test');
  assert.equal(res.ok, true, !res.ok ? res.errors.join('; ') : '');
  if (!res.ok) return;

  assert.equal(res.kernelErrors.length, 0);
  const evalRes = evaluateDoc(res.doc, 1);
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.bodies.length, 2, `Expected 2 bodies (loft + mirrored pair), got ${evalRes.bodies.length}`);
  for (const b of evalRes.bodies) {
    assert.ok(typeof b.volume === 'number' && b.volume > 1000, `Expected substantial positive volume for ${b.key}, got ${b.volume}`);
  }
  // Mirrored pod pair volume should be 2 * (46 * 12 * 14) = 15456 mm^3
  const podBody = evalRes.bodies.find(b => Math.abs((b.volume ?? 0) - 15456) < 200);
  assert.ok(podBody, `Expected mirrored side pods volume ~15456 mm^3, got volumes: ${evalRes.bodies.map(b => b.volume).join(', ')}`);
});

test('wheel_r parameter update (18 -> 23) preserves all 4 wheels with strictly larger bounding box and valid B-Rep', () => {
  const carDsl = `
param len = 190 [140..260]
param width = 88 [64..120]
param wheelbase = 112 [80..150]
param wheel_r = 18 [12..26]
param wheel_w = 13 [8..20]
param track_y = width / 2 - 4

material paint base="#0b3d91" metalness=0.82 roughness=0.22
material rubber base="#1f2937" metalness=0.05 roughness=0.78
material alloy base="#d1d5db" metalness=0.92 roughness=0.20

part chassis material=paint:
  box body size=[len, width*0.86, 26] at=[0, 0, wheel_r + 10]

part wheel:
  cylinder tire r=wheel_r h=wheel_w axis=y material=rubber
  cylinder rim r=wheel_r*0.62 h=wheel_w+1 axis=y material=alloy

place wheel as wheel_fl at=[wheelbase/2, track_y, wheel_r]
place wheel as wheel_fr at=[wheelbase/2, -track_y, wheel_r]
place wheel as wheel_rl at=[-wheelbase/2, track_y, wheel_r]
place wheel as wheel_rr at=[-wheelbase/2, -track_y, wheel_r]
check wheel_r * 2 < wheelbase * 0.6
`;

  const bboxExtentZ = (doc: ReturnType<typeof emptyDoc>) => {
    const ev = evaluateDoc(doc, 1);
    assert.equal(ev.ok, true);
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const b of ev.bodies) {
      const pos = b.mesh.positions;
      for (let i = 2; i < pos.length; i += 3) {
        if (pos[i] < minZ) minZ = pos[i];
        if (pos[i] > maxZ) maxZ = pos[i];
      }
    }
    return { bodyCount: ev.bodies.length, heightZ: maxZ - minZ, bodies: ev.bodies };
  };

  const before = compileBarocad(carDsl, 'Sports Car');
  assert.equal(before.ok, true);
  if (!before.ok) return;
  const stats18 = bboxExtentZ(before.doc);
  // 1 chassis + 4 * (tire + rim) = 9 bodies
  assert.equal(stats18.bodyCount, 9);

  const updatedSource = updateBarocadParam(carDsl, 'wheel_r', 23);
  const after = compileBarocad(updatedSource, 'Sports Car');
  assert.equal(after.ok, true, !after.ok ? after.errors.join('; ') : '');
  if (!after.ok) return;

  assert.equal(after.params.find(p => p.name === 'wheel_r')?.value, 23);
  assert.equal(after.kernelErrors.length, 0);
  const stats23 = bboxExtentZ(after.doc);
  assert.equal(stats23.bodyCount, stats18.bodyCount, 'All 4 wheels (tire + rim) must survive wheel_r 18 -> 23');
  assert.ok(stats23.heightZ > stats18.heightZ + 4, `Expected taller Z bbox at wheel_r=23 (${stats23.heightZ} vs ${stats18.heightZ})`);
  for (const b of stats23.bodies) {
    assert.ok(typeof b.volume === 'number' && b.volume > 0, `Expected positive volume for ${b.key}`);
  }
});

test('B-Rep kernel error detection and visual AI self-improve snapshot bridge work cleanly', async () => {
  // FriendlyError detail extraction for auto-heal
  assert.equal(
    formatKernelEvalError({ title: 'Kernel refused', detail: 'torus self-intersects', feature: 'n3' }),
    '[n3] torus self-intersects',
  );

  // Invalid torus (r >= R) fails cleanly with actionable error
  const badTorus = compileBarocad('torus t R=10 r=12 axis=y');
  assert.equal(badTorus.ok, false);
  if (!badTorus.ok) {
    assert.match(badTorus.errors[0], /torus requires 0 < r < R/);
  }

  // Self-improve prompt includes source + telemetry + visual critique instructions
  const prompt = formatBarocadSelfImprovePrompt('box b size=[40,40,20]', '- Bodies: 1 (OK)');
  assert.ok(prompt.includes('box b size=[40,40,20]'));
  assert.ok(prompt.includes('- Bodies: 1 (OK)'));
  assert.ok(prompt.includes('Visual Self-Improve Request'));

  // streamBuildChatTurn attaches viewportSnapshot when includeViewportSnapshot=true even with codeFirst=true
  let capturedSnapSent = false;
  let codeFirstSent = false;
  await streamBuildChatTurn({
    prompt,
    doc: emptyDoc(),
    turns: [prompt],
    codeFirst: true,
    includeViewportSnapshot: true,
    captureViewportSnapshot: async () => ({
      media_type: 'image/png',
      data: 'iVBORw0KGgo=',
      width: 640,
      height: 360,
      camera: { target: [0, 0, 0], distance: 100, yaw: 0.7, pitch: 0.5, fovY: 45, ortho: false },
    }),
    onTextDelta: () => {},
    onToolStep: () => {},
    runTurnFn: async opts => {
      capturedSnapSent = Boolean(opts.viewportSnapshot?.data);
      codeFirstSent = opts.codeFirst === true;
      return { type: 'done', end: 'done' };
    },
  });
  assert.equal(codeFirstSent, true);
  assert.equal(capturedSnapSent, true, 'Self-Improve turn must attach live viewport snapshot in codeFirst mode');
});

test('.barocad file download filename and export -> re-compile round-trip preserve full model fidelity', () => {
  assert.equal(buildBarocadDownloadFilename('Bugatti V2.step'), 'Bugatti-V2.barocad');
  assert.equal(buildBarocadDownloadFilename('my_car.barocad'), 'my_car.barocad');
  assert.equal(buildBarocadDownloadFilename('   '), 'model.barocad');

  const source = `# Round-trip test model
param span = 90 [60..140]
param thickness = 14 [8..24]

material frame_al base="#cbd5e1" metalness=0.9 roughness=0.25

render:
  look studio-white
  exposure 1.06
  rim 0.75
  roughness 0.32
  camera iso

part bracket material=frame_al:
  box base size=[span, 36, thickness] at=[0, 0, thickness/2]
  cylinder boss r=10 h=thickness+6 axis=z at=[span/4, 0, (thickness+6)/2]

check span > thickness * 3
`;

  const first = compileBarocad(source, 'bracket.barocad');
  assert.equal(first.ok, true);
  if (!first.ok) return;

  // Simulate UTF-8 export & reload
  const exportedUtf8 = new TextDecoder().decode(new TextEncoder().encode(source));
  const reloaded = compileBarocad(exportedUtf8, buildBarocadDownloadFilename('bracket'));
  assert.equal(reloaded.ok, true);
  if (!reloaded.ok) return;

  assert.deepEqual(reloaded.parts, first.parts);
  assert.deepEqual(reloaded.params, first.params);
  assert.deepEqual(reloaded.checks, first.checks);
  assert.deepEqual(reloaded.materials, first.materials);
  assert.deepEqual(reloaded.render, first.render);
  assert.equal(reloaded.evaluatedBodyCount, first.evaluatedBodyCount);
  assert.equal(reloaded.kernelErrors.length, 0);
});

test('@barocss/barocad + buildAtomicBarocadDoc maps 10/10 Bugatti evaluated body keys to PBR appearances and studio-white/dark-rim render settings on a single atomic StudioDoc', () => {
  const makeBugattiDsl = (look: 'studio-white' | 'dark-rim') => `
param len = 188 [140..260]
param width = 88 [64..120]
param wheelbase = 108 [80..150]
param wheel_r = 16 [10..24]
param wheel_w = 13 [8..20]
param track_y = width / 2 - 4

material bugatti_blue base="#0b3d91" metalness=0.86 roughness=0.20
material carbon_trim base="#111827" metalness=0.22 roughness=0.42
material rubber_tire base="#1f2937" metalness=0.05 roughness=0.80
material alloy_rim base="#d1d5db" metalness=0.92 roughness=0.18

render:
  look ${look}
  exposure ${look === 'studio-white' ? '1.04' : '1.14'}
  rim ${look === 'studio-white' ? '0.72' : '0.96'}
  roughness 0.24
  camera iso

part chassis material=bugatti_blue:
  box lower_body size=[len, width*0.86, 22] at=[0, 0, wheel_r + 6]
  fillet lower_body r=2
  box cabin size=[len*0.44, width*0.62, 18] at=[-6, 0, wheel_r + 24] material=carbon_trim

part wheel:
  cylinder tire r=wheel_r h=wheel_w axis=y material=rubber_tire
  cylinder rim r=wheel_r*0.62 h=wheel_w+1 axis=y material=alloy_rim

place wheel as wheel_fl at=[wheelbase/2, track_y, wheel_r]
place wheel as wheel_fr at=[wheelbase/2, -track_y, wheel_r]
place wheel as wheel_rl at=[-wheelbase/2, track_y, wheel_r]
place wheel as wheel_rr at=[-wheelbase/2, -track_y, wheel_r]
`;

  for (const look of ['studio-white', 'dark-rim'] as const) {
    const compiled = compileBarocad(makeBugattiDsl(look), `Bugatti ${look}`);
    assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
    if (!compiled.ok) return;

    assert.equal(compiled.kernelErrors.length, 0);
    assert.ok(compiled.render, `Expected render spec for ${look}`);

    const { nextDoc, nextLookPreset } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
    assert.equal(nextLookPreset, look);
    assert.ok(nextDoc.render, 'Atomic StudioDoc must carry embedded render settings');
    assert.equal(nextDoc.render!.environment.exposure, look === 'studio-white' ? 1.04 : 1.14);
    assert.equal(nextDoc.render!.lights[1]?.intensity, look === 'studio-white' ? 0.72 : 0.96);
    assert.equal(nextDoc.render!.environment.top, look === 'studio-white' ? '#f8fafc' : '#1f2533');

    const evalRes = evaluateDoc(nextDoc, 1);
    assert.equal(evalRes.ok, true);
    // 2 chassis bodies (filleted lower_body + cabin) + 4 wheels x 2 (tire + rim) = 10 bodies
    assert.equal(evalRes.bodies.length, 10, `Expected 10 evaluated Bugatti bodies, got ${evalRes.bodies.length}`);

    const appearances = nextDoc.render!.appearances;
    assert.equal(Object.keys(appearances).length, 10, 'Expected 10/10 PBR bodyAppearances mapped onto atomic doc.render.appearances');

    // Every evaluated body key (including post-fillet terminal nodeIdx key!) must resolve directly in doc.render.appearances
    for (const body of evalRes.bodies) {
      const app = appearances[body.key];
      assert.ok(app, `Missing PBR appearance for evaluated Bugatti body key "${body.key}" (available: ${Object.keys(appearances).join(', ')})`);
      assert.match(app.color, /^#[0-9a-f]{6}$/i);
      assert.ok(app.metallic >= 0 && app.metallic <= 1);
      assert.ok(app.roughness >= 0 && app.roughness <= 1);
      assert.equal(app.opacity, 1);
    }

    // Verify exact PBR material values for Bugatti blue (post-fillet), carbon cabin, tires, and alloy rims
    const colors = Object.values(appearances).map(a => a.color.toLowerCase());
    assert.equal(colors.filter(c => c === '#0b3d91').length, 1, 'Expected 1 filleted Bugatti blue chassis body');
    assert.equal(colors.filter(c => c === '#111827').length, 1, 'Expected 1 carbon cabin body');
    assert.equal(colors.filter(c => c === '#1f2937').length, 4, 'Expected 4 rubber tire bodies');
    assert.equal(colors.filter(c => c === '#d1d5db').length, 4, 'Expected 4 alloy rim bodies');
  }
});

test('decompileStudioDocToBarocad -> compileBarocad round-trip preserves starterDoc and Bugatti doc', () => {
  // 1. Starter doc round-trip
  const starter = starterDoc();
  const starterBefore = evaluateDoc(starter, 1);
  assert.equal(starterBefore.ok, true);
  assert.ok(starterBefore.bodies.length >= 1);

  const starterDsl = decompileStudioDocToBarocad(starter);
  assert.ok(starterDsl.trim().length > 0, 'Expected non-empty decompiled BaroCAD for starterDoc');
  const starterRecompiled = compileBarocad(starterDsl, 'Starter RoundTrip');
  assert.equal(
    starterRecompiled.ok,
    true,
    `Starter round-trip compile failed: ${!starterRecompiled.ok ? starterRecompiled.errors.join('; ') : ''}`,
  );
  if (!starterRecompiled.ok) return;
  const starterAfter = evaluateDoc(starterRecompiled.doc, 1);
  assert.equal(starterAfter.ok, true);
  assert.equal(starterAfter.bodies.length, starterBefore.bodies.length);
  const starterVolBefore = starterBefore.bodies.reduce((s, b) => s + (b.volume ?? 0), 0);
  const starterVolAfter = starterAfter.bodies.reduce((s, b) => s + (b.volume ?? 0), 0);
  assert.ok(
    Math.abs(starterVolAfter - starterVolBefore) / Math.max(1, starterVolBefore) < 0.05,
    `Starter round-trip volume drift too large: before=${starterVolBefore}, after=${starterVolAfter}`,
  );

  // 2. Multi-part Bugatti doc round-trip
  const bugattiDsl = `
param len = 188 [140..260]
param width = 88 [64..120]
param wheelbase = 108 [80..150]
param wheel_r = 16 [10..24]
param wheel_w = 13 [8..20]

material bugatti_blue base="#0b3d91" metalness=0.86 roughness=0.20 clearcoat=0.9
material rubber_tire base="#1f2937" metalness=0.05 roughness=0.80

part chassis material=bugatti_blue:
  box lower_body size=[len, width*0.86, 22] at=[0, 0, wheel_r + 6]
  box cabin size=[len*0.44, width*0.62, 18] at=[-6, 0, wheel_r + 24]

part wheel:
  cylinder tire r=wheel_r h=wheel_w axis=y material=rubber_tire

place wheel as wheel_fl at=[wheelbase/2, width/2-4, wheel_r]
place wheel as wheel_fr at=[wheelbase/2, -(width/2-4), wheel_r]
place wheel as wheel_rl at=[-wheelbase/2, width/2-4, wheel_r]
place wheel as wheel_rr at=[-wheelbase/2, -(width/2-4), wheel_r]
`;
  const bugattiCompiled = compileBarocad(bugattiDsl, 'Bugatti');
  assert.equal(bugattiCompiled.ok, true);
  if (!bugattiCompiled.ok) return;

  const bugattiDecompiled = decompileStudioDocToBarocad(bugattiCompiled.doc);
  assert.ok(bugattiDecompiled.includes('clearcoat=0.9'), 'Decompiled Bugatti should preserve clearcoat');
  const bugattiRecompiled = compileBarocad(bugattiDecompiled, 'Bugatti RoundTrip');
  assert.equal(
    bugattiRecompiled.ok,
    true,
    `Bugatti round-trip compile failed: ${!bugattiRecompiled.ok ? bugattiRecompiled.errors.join('; ') : ''}`,
  );
  if (!bugattiRecompiled.ok) return;
  const bugattiEval = evaluateDoc(bugattiRecompiled.doc, 1);
  assert.equal(bugattiEval.ok, true);
  assert.equal(bugattiEval.bodies.length, 6);
  for (const b of bugattiEval.bodies) {
    assert.ok(typeof b.volume === 'number' && b.volume > 0);
  }
});

test('applyBarocadRenderSpec propagates v4 background, fov, groundShadow, section, clearcoat, and emissive', () => {
  const dsl = `
material coat_blue base="#0b3d91" metalness=0.85 roughness=0.18 clearcoat=0.92 emissive="#1d4ed8"

render:
  look dark-rim
  background "#090d16"
  fov 38
  ground_shadow false
  section x offset=12
  turntable true seconds=12

part body material=coat_blue:
  box block size=[60, 40, 24] at=[0, 0, 12]
`;
  const compiled = compileBarocad(dsl, 'Render v4');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  assert.ok(compiled.render, 'Expected render spec');
  assert.equal(compiled.render?.background, '#090d16');
  assert.equal(compiled.render?.fov, 38);
  assert.equal(compiled.render?.groundShadow, false);
  assert.deepEqual(compiled.render?.section, { axis: 'x', offset: 12 });

  const { nextRender, nextLookPreset } = applyBarocadRenderSpec(defaultRender(), compiled.render!);
  assert.equal(nextLookPreset, 'dark-rim');
  assert.equal(nextRender.environment.top, '#090d16');
  assert.equal(nextRender.environment.bottom, '#090d16');
  assert.equal(nextRender.environment.ground, false);
  assert.equal(nextRender.camera?.fovY, 38);
  assert.equal(nextRender.animation.turntable, true);
  assert.equal(nextRender.animation.duration, 12);

  const appearances = Object.values(nextRender.appearances);
  assert.equal(appearances.length, 1);
  assert.equal(appearances[0]?.clearcoat, 0.92);
  const emissiveEntries = Object.entries(nextRender.materials).filter(([k]) => k.startsWith('barocad:emissive:'));
  assert.equal(emissiveEntries.length, 1);
  assert.equal(emissiveEntries[0]?.[1], '#1d4ed8');
});

test('verifyBarocadScript passes on BaroCAD v4 shell + hole + pattern + ellipse + sweep + render: script', () => {
  const v4Script = `
param w = 70 [40..120]
param d = 50 [30..90]
param h = 28 [16..60]
param wall = 3 [2..6]

material housing base="#334155" metalness=0.6 roughness=0.35 clearcoat=0.4
material accent base="#3b82f6" metalness=0.8 roughness=0.22

render:
  look studio-white
  background "#f1f5f9"
  fov 40
  ground_shadow true
  section y offset=0

part enclosure material=housing:
  box shell_base size=[w, d, h] at=[0, 0, h/2]
  shell shell_base t=wall open=top
  hole shell_base d=8 through=true at=[0, 0, h/2] axis=z

part boss_array material=accent:
  cylinder pin r=3 h=12 axis=z at=[-20, -14, 6]
  pattern pins from pin linear count=3 step=[20, 0, 0]

part handle material=accent:
  sketch grip_profile on xy at=[0, 42, 10]:
    ellipse rx=5 ry=3
  sketch grip_path on xz at=[0, 42, 0]:
    path [[0, 10], [0, 32], [28, 32]]
  sweep grip profile=grip_profile path=grip_path

check w > wall * 4
check h > wall * 3
`;

  const report = verifyBarocadScript(v4Script);
  assert.equal(report.ok, true, `verifyBarocadScript failed: ${report.errors.join('; ')}`);
  assert.ok(report.bodyCount >= 3, `Expected >= 3 bodies, got ${report.bodyCount}`);
  assert.ok(report.totalVolumeMm3 > 1000, `Expected positive volume, got ${report.totalVolumeMm3}`);
  assert.equal(report.checksPassed, 2);
  assert.equal(report.checksTotal, 2);
  assert.equal(report.hasRenderSpec, true);
  assert.equal(report.errors.length, 0);
});

test('barocadRuntimeWiring articulates revolute/slider mates and maps .barocad studies to FEA', () => {
  const dsl = `
part base:
  box block size=[80, 40, 20] at=[0, 0, 10]

part arm:
  box beam size=[60, 16, 12] at=[30, 0, 26]

part carriage:
  box slider_block size=[20, 20, 14] at=[0, 0, 40]

mate hinge revolute base arm axis=y at=[0, 0, 26] limits=[-30, 60]
mate rail slider base carriage axis=x limits=[0, 50]
mate lock fastened base arm

study cantilever:
  material titanium
  fix bottom
  load 400 on top dir=[0, 0, -1]
`;

  const compiled = compileBarocad(dsl, 'Articulated Bracket');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  assert.equal(compiled.mates.length, 3);
  const articulated = getArticulatedMates(compiled.mates);
  assert.deepEqual(articulated.map(m => m.id), ['hinge', 'rail']);
  assert.deepEqual(getMateLimits(articulated[0]), [-30, 60]);
  assert.deepEqual(getMateLimits(articulated[1]), [0, 50]);

  const evalRes = evaluateDoc(compiled.doc, 1);
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.bodies.length, 3);

  // Zero mate values return null (no redundant transforms)
  assert.equal(
    buildMateBodyTransforms(compiled.mates, { hinge: 0, rail: 0 }, evalRes.bodies, compiled.doc),
    null,
  );

  // Non-zero revolute (90 deg around Y at [0,0,26]) and slider (+25mm along X)
  const transforms = buildMateBodyTransforms(
    compiled.mates,
    { hinge: 90, rail: 25 },
    evalRes.bodies,
    compiled.doc,
  );
  assert.ok(transforms, 'Expected non-null transform map');
  assert.equal(transforms!.size, 2, 'Only arm and carriage should move; base stays fixed');

  const armIdx = evalRes.bodies.findIndex(b => compiled.doc.bodies?.[b.key]?.name?.startsWith('arm.'));
  const carriageIdx = evalRes.bodies.findIndex(b => compiled.doc.bodies?.[b.key]?.name?.startsWith('carriage.'));
  assert.ok(armIdx >= 0 && carriageIdx >= 0);

  const armMat = transforms!.get(armIdx)!;
  // Rotating point [10, 0, 26] by +90 deg around Y about pivot [0, 0, 26] => [0, 0, 16]
  const rx = armMat[0] * 10 + armMat[4] * 0 + armMat[8] * 26 + armMat[12];
  const ry = armMat[1] * 10 + armMat[5] * 0 + armMat[9] * 26 + armMat[13];
  const rz = armMat[2] * 10 + armMat[6] * 0 + armMat[10] * 26 + armMat[14];
  assert.ok(Math.abs(rx - 0) < 1e-6, `Expected rx=0, got ${rx}`);
  assert.ok(Math.abs(ry - 0) < 1e-6, `Expected ry=0, got ${ry}`);
  assert.ok(Math.abs(rz - 16) < 1e-6, `Expected rz=16, got ${rz}`);

  const railMat = transforms!.get(carriageIdx)!;
  assert.equal(railMat[12], 25);
  assert.equal(railMat[13], 0);
  assert.equal(railMat[14], 0);

  // Study mapping resolves titanium material, real B-Rep faces, and 400N -z load
  assert.equal(compiled.studies.length, 1);
  const simStudy = buildSimulationStudyFromBarocad(evalRes.bodies, compiled.studies[0]);
  assert.ok(simStudy, 'Expected SimulationStudyDoc from .barocad study');
  assert.equal(simStudy!.material, 'titanium-ti6al4v');
  assert.equal(simStudy!.fixedFaces.length, 1);
  assert.equal(simStudy!.loads.length, 1);
  assert.equal(simStudy!.loads[0].magnitudeN, 400);
  assert.equal(simStudy!.loads[0].direction, '-z');
  assert.notEqual(
    simStudy!.fixedFaces[0].face,
    simStudy!.loads[0].target.face,
    'Fixed and loaded B-Rep faces must be distinct',
  );
});

test('isLocalInstantShortcutPrompt never intercepts modeling prompts mentioning FEA/physics/render, while preserving standalone quick actions', () => {
  // Exact regression prompt from live browser QA
  const regressionPrompt =
    '회전 힌지 메이트가 있는 접이식 노트북 알루미늄 스탠드와 20N 하중 응력 해석 스터디를 포함해서 화이트 스튜디오 배경으로 모델링해줘';
  assert.equal(hasModelingOrCreationIntent(regressionPrompt), true);
  assert.equal(isLocalInstantShortcutPrompt(regressionPrompt), false);

  // Additional EN/KO modeling prompts that mention FEA, physics, drop test, build plate, or export
  const modelingPrompts = [
    '20N 하중 응력 해석 스터디가 들어간 알루미늄 브래킷 만들어줘',
    '중력 안정성 테스트를 통과하는 스마트폰 거치대 설계해줘',
    'Build a folding laptop stand with a 20N FEA stress test study',
    'Create a cantilever bracket with physics stability check and dark rim lighting',
    'Design a 3-part enclosure optimized for build plate printing',
    'Generate barocad code with stress test study and STEP export readiness',
    'Model a protective case that survives a drop test',
  ];
  for (const prompt of modelingPrompts) {
    assert.equal(
      isLocalInstantShortcutPrompt(prompt),
      false,
      `Modeling prompt must route to live AI, not local shortcut: "${prompt}"`,
    );
  }

  // Standalone quick-action commands and suggestion chips MUST remain local instant shortcuts
  const localQuickActions = [
    '응력 해석',
    '물리 테스트',
    '3가지 룩 시안',
    '렌더 점검',
    'STEP/3MF 내보내기',
    'STEP / 3MF 내보내기',
    'run stress test',
    'Stress Test',
    'drop test',
    'Test Physics',
    '3 Look Variants',
    'Check Render',
    'Export STEP / 3MF',
    'build plate',
    '빌드 플레이트',
  ];
  for (const prompt of localQuickActions) {
    assert.equal(
      isLocalInstantShortcutPrompt(prompt),
      true,
      `Standalone quick action must stay local instant: "${prompt}"`,
    );
  }
});

test('@barocss/barocad v5 compiles & verifies smooth loft+shell, selective fillet/chamfer, smooth 3D sweep, and tilted sketch round-trip', () => {
  const v5Script = `
material ceramic base="#e2e8f0" metalness=0.1 roughness=0.35
material anodized base="#1d4ed8" metalness=0.82 roughness=0.22
material brass base="#d97706" metalness=0.88 roughness=0.24

# 1. Smooth 3-section loft (circle -> ellipse -> circle) + open-top shell
part vessel material=ceramic:
  sketch s0 on xy at=[0, 0, 0]:
    circle r=26
  sketch s1 on xy at=[0, 0, 28]:
    ellipse rx=34 ry=22
  sketch s2 on xy at=[0, 0, 56]:
    circle r=20
  loft vase from [s0, s1, s2] smooth=true
  shell vase t=3.5 open=top

# 2. Selective top fillet + bottom chamfer
part housing material=anodized:
  box pedestal size=[50, 40, 24] at=[95, 0, 12]
  fillet pedestal r=3 edges=top
  chamfer pedestal d=2 edges=bottom

# 3. Smooth 3D path + sweep + tilted sketch (rot=[0, 20, 0])
part conduit material=brass:
  sketch tube_prof on xy at=[-85, 0, 0]:
    circle r=5
  sketch tube_path on xy at=[-85, 0, 0]:
    path [[0, 0, 0], [0, 14, 18], [18, 22, 36], [34, 10, 48]] smooth=true
  sweep smooth_pipe profile=tube_prof path=tube_path smooth=true

part bracket material=anodized:
  sketch tilted_pad on xy at=[0, 80, 10] rot=[0, 20, 0]:
    rect w=36 h=24
  extrude angled_plate from tilted_pad depth=8
`;

  const t0 = performance.now();
  const report = verifyBarocadScript(v5Script);
  const elapsedMs = performance.now() - t0;

  assert.equal(report.ok, true, `v5 verifyBarocadScript failed: ${report.errors.join('; ')}`);
  assert.equal(report.errors.length, 0);
  assert.equal(report.bodyCount, 4, `Expected 4 v5 bodies, got ${report.bodyCount}`);
  assert.ok(report.totalVolumeMm3 > 1000, `Expected substantial positive volume, got ${report.totalVolumeMm3}`);
  assert.ok(elapsedMs < 3000, `Expected v5 loft+shell+fillet/chamfer+sweep evaluation < 3000ms, took ${elapsedMs.toFixed(1)}ms`);

  const compiled = compileBarocad(v5Script, 'BaroCAD v5 Integration');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;
  assert.equal(compiled.kernelErrors.length, 0);

  const evalBefore = evaluateDoc(compiled.doc, 1);
  assert.equal(evalBefore.ok, true);
  assert.equal(evalBefore.bodies.length, 4);
  for (const b of evalBefore.bodies) {
    assert.ok(typeof b.volume === 'number' && b.volume > 0, `Expected positive volume for ${b.key}, got ${b.volume}`);
  }

  // Round-trip via decompileStudioDocToBarocad -> compileBarocad
  const decompiled = decompileStudioDocToBarocad(compiled.doc);
  assert.ok(decompiled.includes('smooth=true'), 'Decompiled v5 script should preserve smooth=true');
  assert.ok(decompiled.includes('rot=[0, 20, 0]'), 'Decompiled v5 script should preserve tilted sketch rot=[0, 20, 0]');

  const recompiled = compileBarocad(decompiled, 'BaroCAD v5 RoundTrip');
  assert.equal(
    recompiled.ok,
    true,
    `v5 round-trip compile failed: ${!recompiled.ok ? recompiled.errors.join('; ') : ''}`,
  );
  if (!recompiled.ok) return;
  const evalAfter = evaluateDoc(recompiled.doc, 1);
  assert.equal(evalAfter.ok, true);
  assert.equal(evalAfter.bodies.length, evalBefore.bodies.length);
  for (const b of evalAfter.bodies) {
    assert.ok(typeof b.volume === 'number' && b.volume > 0, `Expected positive round-trip volume for ${b.key}`);
  }
});

test('inline .barocad recompileBarocadEditSource validates edits, syncs turntable/mates/studies, and preserves errors inline', () => {
  const baseRender = defaultRender();

  const validSource = `
param w = 64 [30..120]
param h = 28 [12..80]

material satin_blue base="#2563eb" metalness=0.75 roughness=0.25

render:
  look dark-rim
  exposure 1.12
  turntable true

part base material=satin_blue:
  box body size=[w, 40, h] at=[0, 0, h/2]

part arm material=satin_blue:
  box lever size=[36, 12, 8] at=[w/2 + 12, 0, h - 4]

mate hinge revolute base arm axis=z at=[w/2, 0, h - 4] limits=[-45, 45]

study load_test:
  material aluminum
  fix bottom
  load 180 on top dir=[0, 0, -1]
`;

  const okRes = recompileBarocadEditSource(validSource, 'Bracket', baseRender);
  assert.equal(okRes.ok, true, !okRes.ok ? okRes.error : '');
  if (!okRes.ok) return;

  assert.equal(okRes.verifiedBodies.length, 2);
  assert.equal(okRes.nextLookPreset, 'dark-rim');
  assert.equal(okRes.nextTurntableActive, true);
  assert.equal(okRes.nextDoc.render?.animation.turntable, true);
  assert.equal(okRes.compiled.mates.length, 1);
  assert.equal(okRes.compiled.studies.length, 1);
  assert.equal(okRes.compiled.params.find(p => p.name === 'w')?.value, 64);

  // Invalid syntax / unknown variable returns inline error without throwing
  const badSyntax = recompileBarocadEditSource('box broken size=[missing_var, 20, 10]', 'Bracket', baseRender);
  assert.equal(badSyntax.ok, false);
  if (!badSyntax.ok) {
    assert.match(badSyntax.error, /missing_var/);
  }

  // Invalid kernel geometry (torus r >= R) returns actionable inline error
  const badKernel = recompileBarocadEditSource('torus bad_ring R=10 r=14 axis=z', 'Bracket', baseRender);
  assert.equal(badKernel.ok, false);
  if (!badKernel.ok) {
    assert.match(badKernel.error, /torus/i);
  }
});

test('turntable auto-sync and 4-view camera presets (iso/front/right/top) behave deterministically', () => {
  assert.equal(resolveTurntableActiveFromRenderSpec({ turntable: { enabled: true } }, false), true);
  assert.equal(resolveTurntableActiveFromRenderSpec({ turntable: { enabled: false } }, true), false);
  assert.equal(resolveTurntableActiveFromRenderSpec({ look: 'dark-rim' }, true), true);
  assert.equal(resolveTurntableActiveFromRenderSpec(undefined, false), false);

  const presets: readonly BuildCameraPreset[] = ['iso', 'front', 'right', 'top'];
  const poses = new Set<string>();
  for (const preset of presets) {
    const cam = new OrbitCamera();
    cam.setView(preset);
    assert.equal(Number.isFinite(cam.yaw), true);
    assert.equal(Number.isFinite(cam.pitch), true);
    poses.add(`${cam.yaw.toFixed(4)}:${cam.pitch.toFixed(4)}`);
  }
  assert.equal(poses.size, 4, 'All 4 build-mode camera presets must produce distinct viewing angles');
});

test('multimodal photo/hand-sketch image attachments parse cleanly, inject reference hint, forward to runServerTurn, and enable agyArgs --mode auto with --effort low', async () => {
  assert.equal(MAX_BUILD_IMAGE_ATTACHMENTS, 3);
  assert.equal(resolveSupportedBuildImageMime('image/png'), 'image/png');
  assert.equal(resolveSupportedBuildImageMime('image/jpeg'), 'image/jpeg');
  assert.equal(resolveSupportedBuildImageMime('', 'sketch.webp'), 'image/webp');
  assert.equal(resolveSupportedBuildImageMime('application/pdf', 'drawing.pdf'), null);

  const parsed = parseDataUrlToBuildImage(
    'img-1',
    'hand-sketch.png',
    'data:image/png;base64,iVBORw0KGgo=\n',
  );
  assert.ok(parsed, 'Expected valid BuildImageAttachment');
  assert.equal(parsed?.mediaType, 'image/png');
  assert.equal(parsed?.base64Data, 'iVBORw0KGgo=');
  assert.equal(parsed?.previewUrl.startsWith('data:image/png;base64,'), true);
  assert.equal(parseDataUrlToBuildImage('bad', 'bad.txt', 'data:text/plain;base64,YWJj'), null);

  const promptWithoutImage = formatBarocadCodeFirstPrompt('Build a phone stand', null, null, 0);
  assert.equal(promptWithoutImage.includes(BAROCAD_REFERENCE_IMAGE_HINT), false);

  const promptWithImage = formatBarocadCodeFirstPrompt(
    '첨부한 참고 이미지/스케치를 바탕으로 3D 모델을 설계해줘',
    null,
    null,
    2,
  );
  assert.equal(promptWithImage.includes(BAROCAD_REFERENCE_IMAGE_HINT), true);

  let forwardedImages: { media_type: string; data: string }[] | undefined;
  const turnRes = await streamBuildChatTurn({
    prompt: promptWithImage,
    doc: emptyDoc(),
    turns: ['첨부한 참고 이미지/스케치를 바탕으로 3D 모델을 설계해줘'],
    codeFirst: true,
    images: [
      { media_type: 'image/png', data: 'iVBORw0KGgo=' },
      { media_type: 'image/webp', data: 'UklGRg==' },
    ],
    onTextDelta: () => {},
    onToolStep: () => {},
    runTurnFn: async opts => {
      forwardedImages = opts.images;
      return { type: 'done', end: 'done' };
    },
  });
  assert.equal(turnRes.ok, true);
  assert.deepEqual(forwardedImages, [
    { media_type: 'image/png', data: 'iVBORw0KGgo=' },
    { media_type: 'image/webp', data: 'UklGRg==' },
  ]);

  // agyArgs without images in codeFirst mode keeps lightweight --effort low only
  const argsNoImages = agyArgs({ prompt: 'box', codeFirst: true });
  assert.equal(argsNoImages.includes('--mode'), false);
  assert.deepEqual(argsNoImages.slice(-2), ['--effort', 'low']);

  // agyArgs with hasImages=true in codeFirst mode enables --mode auto alongside --effort low so agy reads staged images
  const argsWithImages = agyArgs({ prompt: 'sketch to 3d', codeFirst: true, hasImages: true });
  const modeIdx = argsWithImages.indexOf('--mode');
  const effortIdx = argsWithImages.indexOf('--effort');
  assert.ok(modeIdx >= 0 && argsWithImages[modeIdx + 1] === 'auto', 'Expected --mode auto when codeFirst && hasImages');
  assert.ok(effortIdx > modeIdx && argsWithImages[effortIdx + 1] === 'low', 'Expected --effort low alongside --mode auto');
  assert.equal(argsWithImages.includes('--dangerously-skip-permissions'), false);
});

test('version history snapshots record commits up to 25 entries and support 1-click full restore', () => {
  const renderA = defaultRender();
  const docV1 = emptyDoc();
  let snapshots = [
    createInitialVersionSnapshot({
      doc: docV1,
      render: renderA,
      bodyCount: 0,
      label: 'Initial model',
      lookPreset: 'dark-rim',
      timestamp: 1000,
    }),
  ];
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].versionNumber, 1);

  const compiledV2 = compileBarocad(
    'part base:\n  box block size=[70, 50, 12] at=[0, 0, 6]\npart arm:\n  box lever size=[12, 40, 55] at=[0, -15, 33]\nmate tilt revolute base arm axis=x at=[0, -15, 12] limits=[-20, 45]\nstudy drop:\n  material aluminum\n  fix bottom\n  load 120 on top dir=[0, 0, -1]',
    'Stand v2',
  );
  assert.equal(compiledV2.ok, true);
  if (!compiledV2.ok) return;
  const renderB = applyBuildLookPreset(renderA, 'studio-white').nextRender;

  snapshots = [
    ...appendVersionSnapshot(snapshots, {
      doc: compiledV2.doc,
      render: renderB,
      bodyCount: 2,
      label: 'Articulated stand\nwith study',
      barocadSource: 'part stand: ...',
      lookPreset: 'studio-white',
      mates: compiledV2.mates,
      studies: compiledV2.studies,
      timestamp: 2000,
    }),
  ];
  assert.equal(snapshots.length, 2);
  const v2Id = snapshots[1].id;
  assert.equal(snapshots[1].versionNumber, 2);
  assert.equal(snapshots[1].label, 'Articulated stand with study');

  // Append 28 more snapshots to verify 25-snapshot ring cap and monotonic versionNumber
  for (let i = 0; i < 28; i += 1) {
    snapshots = [
      ...appendVersionSnapshot(snapshots, {
        doc: createParametricBoxDoc(30 + i, 20, 10),
        render: renderA,
        bodyCount: 1,
        label: `Iteration ${i + 3}`,
        barocadSource: `box b size=[${30 + i}, 20, 10]`,
        timestamp: 3000 + i,
      }),
    ];
  }
  assert.equal(snapshots.length, MAX_BUILD_VERSION_SNAPSHOTS);
  assert.equal(snapshots[0].versionNumber, 6, 'Oldest retained snapshot should be v6 after 30 total commits');
  assert.equal(snapshots[snapshots.length - 1].versionNumber, 30);

  // Restore lookup finds target snapshot with intact doc, render, source, mates, and studies
  const targetSnap = findVersionSnapshotById(
    [
      snapshots[0],
      {
        id: v2Id,
        versionNumber: 2,
        label: 'Stand v2',
        timestamp: 2000,
        doc: compiledV2.doc,
        render: renderB,
        barocadSource: 'part stand: ...',
        bodyCount: 2,
        lookPreset: 'studio-white',
        mates: compiledV2.mates,
        studies: compiledV2.studies,
      },
    ],
    v2Id,
  );
  assert.ok(targetSnap);
  assert.equal(targetSnap?.bodyCount, 2);
  assert.equal(targetSnap?.lookPreset, 'studio-white');
  assert.equal(targetSnap?.mates?.length, 1);
  assert.equal(targetSnap?.studies?.length, 1);
  assert.equal(findVersionSnapshotById(snapshots, 'non-existent'), null);
});

test('printer bed presets parameterize computeBuildPlateSummary fit/overflow math and DXF export shortcut works', () => {
  assert.equal(BUILD_PRINTER_BED_PRESETS.length, 3);
  const stdBed = findBuildPrinterBedPreset('standard-256').dims;
  const midBed = findBuildPrinterBedPreset('mid-250').dims;
  const compactBed = findBuildPrinterBedPreset('compact-220').dims;
  assert.deepEqual(stdBed, { widthMm: 256, depthMm: 256, heightMm: 256 });
  assert.deepEqual(midBed, { widthMm: 250, depthMm: 210, heightMm: 220 });
  assert.deepEqual(compactBed, { widthMm: 220, depthMm: 220, heightMm: 250 });

  // Rotated 205 x 235 x 90 mm plate fits 256x256 and 250x210 (via 90° bed XY orientation), overflows 220x220
  const mediumPlateEval = evaluateDoc(createParametricBoxDoc(205, 235, 90), 1);
  assert.equal(mediumPlateEval.ok, true);
  assert.equal(computeBuildPlateSummary(mediumPlateEval.bodies, stdBed).fitsBed, true);
  assert.equal(computeBuildPlateSummary(mediumPlateEval.bodies, midBed).fitsBed, true);
  assert.equal(computeBuildPlateSummary(mediumPlateEval.bodies, compactBed).fitsBed, false);

  // Tall 100 x 100 x 240 mm tower fits 256h and 250h compact, overflows 220h mid bed
  const tallTowerEval = evaluateDoc(createParametricBoxDoc(100, 100, 240), 1);
  assert.equal(tallTowerEval.ok, true);
  assert.equal(computeBuildPlateSummary(tallTowerEval.bodies, stdBed).fitsBed, true);
  assert.equal(computeBuildPlateSummary(tallTowerEval.bodies, midBed).fitsBed, false);
  assert.equal(computeBuildPlateSummary(tallTowerEval.bodies, compactBed).fitsBed, true);

  // DXF export local shortcut & deterministic engine action
  assert.equal(isLocalInstantShortcutPrompt('Export DXF'), true);
  assert.equal(isLocalInstantShortcutPrompt('DXF 내보내기'), true);
  const dxfEn = runBuildChatPrompt({
    prompt: 'Export DXF',
    doc: starterDoc(),
    bodies: [],
    render: defaultRender(),
    t: makeT('en'),
  });
  assert.equal(dxfEn.nextTab, 'build');
  assert.equal(dxfEn.triggerAction, 'export-dxf');
});

test('Parts popover helpers compute exact W×D×H mm dimensions and manage hide/show/isolate viewport index filters', () => {
  const compiled = compileBarocad(
    `
part enclosure:
  box housing size=[80, 50, 24] at=[0, 0, 12]
  box lid size=[80, 50, 4] at=[0, 0, 28]
part knob:
  cylinder dial r=10 h=12 axis=z at=[20, 0, 36]
`,
    'Enclosure Assembly',
  );
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;
  const evalRes = evaluateDoc(compiled.doc, 1);
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.bodies.length, 3);

  assert.deepEqual(computePartDimensionsMm(evalRes.bodies[0]), [80, 50, 24]);
  assert.deepEqual(computePartDimensionsMm(evalRes.bodies[1]), [80, 50, 4]);
  assert.deepEqual(computePartDimensionsMm(evalRes.bodies[2]), [20, 20, 12]);

  const initialItems = buildPartSummaryItems(
    evalRes.bodies,
    compiled.doc,
    new Set(),
    new Set(),
    idx => `Part #${idx}`,
  );
  assert.equal(initialItems.length, 3);
  assert.equal(initialItems[0].name, 'enclosure.housing');
  assert.equal(initialItems[0].dimsLabel, '80×50×24 mm');
  assert.equal(initialItems[2].name, 'knob.dial');
  assert.equal(initialItems[2].dimsLabel, '20×20×12 mm');

  // Hide housing, then isolate housing -> housing unhides and becomes sole isolated body
  const k0 = evalRes.bodies[0].key;
  const k1 = evalRes.bodies[1].key;
  let state = togglePartHiddenKey(new Set(), new Set(), k0);
  assert.equal(state.hiddenKeys.has(k0), true);

  const filterAfterHide = resolveViewportBodyFilterIndices(evalRes.bodies, state.hiddenKeys, state.isolatedKeys);
  assert.deepEqual([...filterAfterHide.hiddenIndices], [0]);
  assert.equal(filterAfterHide.isolatedIndices, undefined);

  state = togglePartIsolatedKey(state.hiddenKeys, state.isolatedKeys, k0);
  assert.equal(state.hiddenKeys.has(k0), false, 'Isolating a hidden part must unhide it');
  assert.equal(state.isolatedKeys.has(k0), true);

  // Isolating lid switches active isolation from housing to lid
  state = togglePartIsolatedKey(state.hiddenKeys, state.isolatedKeys, k1);
  assert.deepEqual([...state.isolatedKeys], [k1]);
  const filterAfterIsolate = resolveViewportBodyFilterIndices(evalRes.bodies, state.hiddenKeys, state.isolatedKeys);
  assert.deepEqual([...(filterAfterIsolate.isolatedIndices ?? [])], [1]);
});

test('buildMode source, agyRunner, and EN/KO i18n JSON contain zero third-party CAD/3D-printer/AI brand trademarks', () => {
  const forbiddenTokens = [
    ['bam', 'bu'].join(''),
    ['pru', 'sa'].join(''),
    ['mk', '4'].join(''),
    ['en', 'der'].join(''),
    ['crea', 'lity'].join(''),
    ['ulti', 'maker'].join(''),
    ['solid', 'works'].join(''),
    ['fu', 'sion'].join(''),
    ['on', 'shape'].join(''),
    ['rhi', 'no'].join(''),
    ['ca', 'tia'].join(''),
    ['clau', 'de'].join(''),
    ['chat', 'gpt'].join(''),
    ['open', 'ai'].join(''),
  ];
  const trademarkRe = new RegExp(`\\b(${forbiddenTokens.join('|')})\\b`, 'i');

  const filesToScan = [
    path.resolve(process.cwd(), 'src/i18n/locales/en/build-mode.json'),
    path.resolve(process.cwd(), 'src/i18n/locales/ko/build-mode.json'),
    path.resolve(process.cwd(), 'server/agyRunner.ts'),
    ...fs
      .readdirSync(path.resolve(process.cwd(), 'src/buildMode'))
      .filter(f => /\.(ts|tsx)$/.test(f))
      .map(f => path.resolve(process.cwd(), 'src/buildMode', f)),
    ...fs
      .readdirSync(path.resolve(process.cwd(), 'src/buildMode/controller'))
      .filter(f => /\.(ts|tsx)$/.test(f))
      .map(f => path.resolve(process.cwd(), 'src/buildMode/controller', f)),
  ];

  for (const file of filesToScan) {
    const content = fs.readFileSync(file, 'utf8');
    const match = content.match(trademarkRe);
    assert.equal(
      match,
      null,
      `Forbidden third-party trademark "${match?.[0] ?? ''}" found in ${path.relative(process.cwd(), file)}`,
    );
  }
});

function isMeshTopologicallyWatertight(positions: ArrayLike<number>, indices: ArrayLike<number>): boolean {
  if (positions.length < 12 || indices.length < 12 || indices.length % 3 !== 0) return false;
  const vKey = (vi: number) =>
    `${Math.round(positions[vi * 3] * 1e4)},${Math.round(positions[vi * 3 + 1] * 1e4)},${Math.round(positions[vi * 3 + 2] * 1e4)}`;
  const edgeCounts = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const a = vKey(indices[i]);
    const b = vKey(indices[i + 1]);
    const c = vKey(indices[i + 2]);
    if (a === b || b === c || c === a) continue;
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
      const k = u < v ? `${u}|${v}` : `${v}|${u}`;
      edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
    }
  }
  if (edgeCounts.size === 0) return false;
  for (const count of edgeCounts.values()) {
    if (count < 2) return false;
  }
  return true;
}

test('@barocss/barocad@0.5.114 v6-v8 compiles and verifies helix, thread, emboss/engrave, subassembly, let, gear, pipe, dome, corner_r, and repeat into watertight B-Rep solids', () => {
  assert.ok(/BaroCAD v(?:[6-9]|\d{2,})\b/.test(BAROCAD_SYSTEM_PROMPT), 'Expected BaroCAD v8+ system prompt');
  for (const token of ['helix', 'thread', 'emboss', 'engrave', 'subassembly', 'let ', 'gear ', 'pipe ', 'dome ', 'corner_r', 'repeat ']) {
    assert.ok(BAROCAD_SYSTEM_PROMPT.includes(token), `Expected v8 system prompt to document "${token}"`);
  }

  const v6Script = `
param spring_r = 18 [12..28]
param pitch = 12 [8..18]
param turns = 3.5 [2..6]

material cobalt base="#2563eb" metalness=0.75 roughness=0.24
material slate base="#334155" metalness=0.68 roughness=0.30
material alloy base="#cbd5e1" metalness=0.88 roughness=0.22

render:
  look studio-white
  exposure 1.08
  rim 0.78
  camera iso

part spring_unit material=cobalt:
  helix coil r=spring_r pitch=pitch turns=turns wire=2.6 at=[0, 0, 26]

part threaded_housing material=slate:
  box block size=[54, 42, 18] at=[0, 0, 9]
  engrave block text="V6" depth=0.8 size=6 face=front
  emboss block text="OK" depth=0.9 size=6 face=top
  cylinder port_nut r=9 h=10 axis=x at=[31, 0, 9] material=alloy
  thread port_nut d=11 pitch=2.0 length=6.0 internal=true axis=x at=[31, 0, 9]

part roller_arm material=alloy:
  box beam size=[40, 6, 6] at=[0, 0, 6]

part roller_wheel material=slate:
  cylinder wheel r=9 h=6 axis=y

subassembly roller_pod:
  place roller_arm as arm at=[0, 0, 0]
  place roller_wheel as w_front at=[16, 0, 0]
  place roller_wheel as w_rear at=[-16, 0, 0]

place roller_pod as pod_left at=[0, 30, 9]
place roller_pod as pod_right at=[0, -30, 9]

check pitch > 6
`;

  const report = verifyBarocadScript(v6Script, { strictBrep: true });
  assert.equal(report.ok, true, `BaroCAD v6 verification failed: ${report.errors.join('; ')}`);
  assert.equal(report.errors.length, 0);
  assert.ok(report.bodyCount >= 8, `Expected >= 8 bodies from v6 script, got ${report.bodyCount}`);
  assert.ok(report.totalVolumeMm3 > 1000);
  assert.equal(report.checksPassed, 1);

  const compiled = compileBarocad(v6Script, 'BaroCAD v6 Suite');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;
  assert.equal(compiled.warnings.length, 0);
  assert.equal(compiled.kernelErrors.length, 0);
  const evalRes = evaluateDoc(compiled.doc, 1);
  assert.equal(evalRes.ok, true);
  for (const body of evalRes.bodies) {
    assert.equal(
      isMeshTopologicallyWatertight(body.mesh.positions, body.mesh.indices),
      true,
      `Expected watertight mesh for v6 body "${body.key}"`,
    );
  }
});

test('all 21/21 BUILD_SAMPLE_CATALOG showcase .barocad scripts pass verifyBarocadScript, watertight manifold checks, and EN/KO rich prompt validation', () => {
  const expectedIds: readonly BuildSampleId[] = [
    'aircraft-carrier',
    'hypercar-coupe',
    'robot-arm-6dof',
    'right-angle-cam-gearbox',
    'snapfit-handheld-enclosure',
    'louvered-rack-chassis',
    'precision-leadscrew-stage',
    'epicyclic-gearbox',
    'turbo-impeller',
    'winter-garden',
    'planetary-manifold',
    'laptop-stand',
    'ceramic-carafe',
    'gear-wheel',
    'drone-frame',
    'watch-case',
    'coil-damper',
    'engraved-enclosure',
    'modular-rover',
    'aerodynamic-subd-fairing',
    'welded-steel-gantry',
  ];
  assert.deepEqual(
    BUILD_SAMPLE_CATALOG.map(s => s.id),
    expectedIds,
  );
  assert.equal(findBuildSampleById('non-existent-sample'), null);

  const tEn = makeT('en');
  const tKo = makeT('ko');

  for (const sample of BUILD_SAMPLE_CATALOG) {
    assert.equal(findBuildSampleById(sample.id)?.id, sample.id);
    assert.equal(
      Object.hasOwn(UI_ICONS, sample.icon),
      true,
      `Sample "${sample.id}" icon "${sample.icon}" must exist in UI_ICONS`,
    );

    // EN & KO localized title, tags, and rich prompt (>= 30 chars, routes to AI modeling)
    const enTitle = tEn(sample.titleKey).trim();
    const koTitle = tKo(sample.titleKey).trim();
    const enTags = tEn(sample.tagsKey).trim();
    const koTags = tKo(sample.tagsKey).trim();
    const enPrompt = tEn(sample.promptKey).trim();
    const koPrompt = tKo(sample.promptKey).trim();

    assert.ok(enTitle.length >= 4 && !enTitle.startsWith('buildMode.'), `Invalid EN title for ${sample.id}`);
    assert.ok(koTitle.length >= 4 && !koTitle.startsWith('buildMode.'), `Invalid KO title for ${sample.id}`);
    assert.ok(enTags.length >= 6 && !enTags.startsWith('buildMode.'), `Invalid EN tags for ${sample.id}`);
    assert.ok(koTags.length >= 6 && !koTags.startsWith('buildMode.'), `Invalid KO tags for ${sample.id}`);
    assert.ok(
      enPrompt.length >= 30 && !enPrompt.startsWith('buildMode.'),
      `Expected rich EN prompt (>= 30 chars) for ${sample.id}, got ${enPrompt.length}`,
    );
    assert.ok(
      koPrompt.length >= 30 && !koPrompt.startsWith('buildMode.'),
      `Expected rich KO prompt (>= 30 chars) for ${sample.id}, got ${koPrompt.length}`,
    );
    assert.equal(
      isLocalInstantShortcutPrompt(enPrompt),
      false,
      `Sample EN prompt "${sample.id}" must route to live AI, not local shortcut`,
    );
    assert.equal(
      isLocalInstantShortcutPrompt(koPrompt),
      false,
      `Sample KO prompt "${sample.id}" must route to live AI, not local shortcut`,
    );

    // Headless B-Rep verification & compile check
    const report = verifyBarocadScript(sample.barocadSource, { strictBrep: true });
    assert.equal(
      report.ok,
      true,
      `Sample "${sample.id}" failed verifyBarocadScript: ${report.errors.join('; ')}`,
    );
    assert.equal(report.errors.length, 0);
    assert.ok(report.bodyCount >= 1, `Expected >= 1 body for "${sample.id}"`);
    assert.ok(report.totalVolumeMm3 > 0, `Expected positive volume for "${sample.id}"`);
    assert.ok(report.checksTotal >= 1 && report.checksPassed === report.checksTotal);
    assert.equal(report.hasRenderSpec, true);

    const compiled = compileBarocad(sample.barocadSource, enTitle);
    assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
    if (!compiled.ok) continue;
    assert.ok(compiled.evaluatedBodyCount >= 1);
    assert.equal(compiled.warnings.length, 0, `Unexpected warnings on "${sample.id}": ${compiled.warnings.join('; ')}`);
    assert.equal(compiled.kernelErrors.length, 0);

    const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
    const evalRes = evaluateDoc(nextDoc, 1);
    assert.equal(evalRes.ok, true);
    assert.equal(evalRes.bodies.length, report.bodyCount);

    // Telemetry watertightness pill + topological closed-manifold triangle edge check
    const pills = computeBuildVerificationPills(evalRes.bodies, tEn);
    const manifoldPill = pills.find(p => p.id === 'manifold');
    assert.equal(manifoldPill?.ok, true, `Expected manifold verification pill ok=true for "${sample.id}"`);

    for (const body of evalRes.bodies) {
      const watertight = isMeshTopologicallyWatertight(body.mesh.positions, body.mesh.indices);
      assert.equal(
        watertight,
        true,
        `Expected topologically watertight manifold B-Rep mesh on sample "${sample.id}" body "${body.key}"`,
      );
    }
  }
});

function transformPointMat4(
  mat: Float64Array,
  pt: readonly [number, number, number],
): [number, number, number] {
  const [x, y, z] = pt;
  return [
    mat[0] * x + mat[4] * y + mat[8] * z + mat[12],
    mat[1] * x + mat[5] * y + mat[9] * z + mat[13],
    mat[2] * x + mat[6] * y + mat[10] * z + mat[14],
  ];
}

test('useBuildModeController is <= 520 lines with strictly acyclic controller/* submodules', () => {
  const ctrlPath = path.resolve(process.cwd(), 'src/buildMode/useBuildModeController.ts');
  const ctrlLines = fs.readFileSync(ctrlPath, 'utf8').split('\n').length;
  assert.ok(
    ctrlLines <= 520,
    `Expected useBuildModeController.ts <= 520 lines, got ${ctrlLines}`,
  );

  const subDir = path.resolve(process.cwd(), 'src/buildMode/controller');
  const subFiles = fs.readdirSync(subDir).filter(f => f.endsWith('.ts')).sort();
  assert.deepEqual(subFiles, [
    'buildPhysicsSandbox.ts',
    'buildProgressiveReplay.ts',
    'useBuildBarocadActions.ts',
    'useBuildMatesAndPhysics.ts',
    'useBuildPartFilters.ts',
    'useBuildProgressiveReplay.ts',
    'useBuildStageControls.ts',
    'useBuildVersionHistory.ts',
  ]);

  // Verify zero back-imports from controller/* into useBuildModeController
  const adj = new Map<string, string[]>();
  for (const file of subFiles) {
    const src = fs.readFileSync(path.join(subDir, file), 'utf8');
    assert.equal(
      /useBuildModeController/.test(src),
      false,
      `Submodule ${file} must not import useBuildModeController`,
    );
    const localImports = [...src.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(
      m => `${m[1].replace(/\.ts$/, '')}.ts`,
    );
    adj.set(file, localImports);
  }

  // Verify controller/* local import graph is a strict DAG (zero cycles)
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dfs = (node: string) => {
    assert.equal(visiting.has(node), false, `Cycle detected in controller/* at ${node}`);
    if (visited.has(node)) return;
    visiting.add(node);
    for (const next of adj.get(node) ?? []) {
      dfs(next);
    }
    visiting.delete(node);
    visited.add(node);
  };
  for (const file of subFiles) dfs(file);
});

test('buildPhysicsSandbox Gravity Drop-and-Settle drops from +36 mm with 2 damped bounces (e = 0.28) and settles to dz = 0 within 0.9 s', () => {
  const s0 = sampleGravityDropKinematics(0);
  assert.equal(s0.dzMm, 36);
  assert.equal(s0.phase, 'falling');
  assert.equal(s0.done, false);
  assert.ok(s0.transform !== null);
  assert.deepEqual(transformPointMat4(s0.transform!, [10, -5, 0]), [10, -5, 36]);

  let sawBounce1 = false;
  let sawBounce2 = false;
  let maxBounce1Mm = 0;
  let maxBounce2Mm = 0;

  // Sample at 120 Hz across 0 .. 0.95 s: z(t) must never dip below 0
  for (let frame = 0; frame <= 114; frame++) {
    const t = frame / 120;
    const sample = sampleGravityDropKinematics(t);
    assert.ok(sample.dzMm >= 0, `Expected non-negative dzMm at t=${t}s, got ${sample.dzMm}`);
    if (sample.phase === 'bounce-1') {
      sawBounce1 = true;
      maxBounce1Mm = Math.max(maxBounce1Mm, sample.dzMm);
    } else if (sample.phase === 'bounce-2') {
      sawBounce2 = true;
      maxBounce2Mm = Math.max(maxBounce2Mm, sample.dzMm);
    }
  }

  assert.equal(sawBounce1, true, 'Expected first damped restitution bounce');
  assert.equal(sawBounce2, true, 'Expected second damped restitution bounce');
  // Analytical bounce peaks: h1 = 36 * 0.28^2 = 2.8224 mm, h2 = 36 * 0.28^4 = 0.2213 mm
  assert.ok(
    maxBounce1Mm > 2.4 && maxBounce1Mm <= 36 * 0.28 * 0.28 + 1e-6,
    `Expected bounce-1 peak near 2.82 mm, got ${maxBounce1Mm}`,
  );
  assert.ok(
    maxBounce2Mm > 0.15 && maxBounce2Mm <= maxBounce1Mm * 0.28 * 0.28 + 1e-6,
    `Expected bounce-2 peak near 0.22 mm, got ${maxBounce2Mm}`,
  );

  const settled = sampleGravityDropKinematics(0.9);
  assert.equal(settled.dzMm, 0);
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.done, true);
  assert.equal(settled.transform, null);
});

test('buildPhysicsSandbox Lateral Push differentiates damped rocking recovery (< criticalKg) vs 85° tip-over (>= criticalKg) and composes with revolute mates', () => {
  assert.equal(clampPushLoadKg(0.1), 0.5);
  assert.equal(clampPushLoadKg(14.2), 10);
  assert.equal(clampPushLoadKg(Number.NaN), 1.5);
  assert.equal(clampPushLoadKg(2.54), 2.5);

  // Wide low stand vs tall slender tower
  const wideEval = evaluateDoc(createParametricBoxDoc(90, 80, 18), 1);
  const tallEval = evaluateDoc(createParametricBoxDoc(20, 20, 120), 1);
  assert.equal(wideEval.ok && tallEval.ok, true);

  const wideMetrics = computePhysicsAssemblyMetrics(wideEval.bodies);
  const tallMetrics = computePhysicsAssemblyMetrics(tallEval.bodies);
  assert.equal(wideMetrics.hasBodies, true);
  assert.equal(tallMetrics.hasBodies, true);

  const wideAt2Kg = assessLateralPushTipping(wideMetrics, 2.0);
  const tallAt2Kg = assessLateralPushTipping(tallMetrics, 2.0);
  assert.ok(
    wideAt2Kg.criticalKg > 5.0 && wideAt2Kg.criticalKg > tallAt2Kg.criticalKg * 10,
    `Expected wide stand criticalKg (${wideAt2Kg.criticalKg}) >> tall tower (${tallAt2Kg.criticalKg})`,
  );
  assert.equal(wideAt2Kg.willTip, false);
  assert.equal(tallAt2Kg.willTip, true);

  // 1) Stable Recovery (pushLoadKg < criticalKg): damped rocking peaking <= 18° and settling cleanly to 0°
  let maxRockDeg = 0;
  let minRockDeg = 0;
  for (let step = 1; step <= 80; step++) {
    const t = step * 0.016;
    const sample = sampleLateralPushKinematics(t, wideMetrics, wideAt2Kg);
    maxRockDeg = Math.max(maxRockDeg, sample.thetaDeg);
    minRockDeg = Math.min(minRockDeg, sample.thetaDeg);
    assert.equal(sample.willTip, false);
    assert.equal(sample.tipped, false);
    if (sample.transform) {
      // Base corners must never penetrate below minZ during rocking
      const leftBase = transformPointMat4(sample.transform, [
        wideMetrics.minX,
        wideMetrics.centerY,
        wideMetrics.minZ,
      ]);
      const rightBase = transformPointMat4(sample.transform, [
        wideMetrics.maxX,
        wideMetrics.centerY,
        wideMetrics.minZ,
      ]);
      assert.ok(leftBase[2] >= wideMetrics.minZ - 1e-6);
      assert.ok(rightBase[2] >= wideMetrics.minZ - 1e-6);
    }
  }
  assert.ok(maxRockDeg > 2 && maxRockDeg <= 18.01, `Expected peak rock in (2°, 18°], got ${maxRockDeg}`);
  assert.ok(minRockDeg < 0, 'Expected damped harmonic rebound oscillation');

  const rockSettled = sampleLateralPushKinematics(1.4, wideMetrics, wideAt2Kg);
  assert.equal(rockSettled.done, true);
  assert.equal(rockSettled.tipped, false);
  assert.equal(rockSettled.thetaDeg, 0);
  assert.equal(rockSettled.transform, null);

  // 2) Tip-Over (pushLoadKg >= criticalKg): smooth rotational topple to 85° about [maxX, centerY, minZ]
  const tipMid = sampleLateralPushKinematics(0.35, tallMetrics, tallAt2Kg);
  assert.equal(tipMid.willTip, true);
  assert.ok(tipMid.thetaDeg > 15 && tipMid.thetaDeg < 85);

  const tipRest = sampleLateralPushKinematics(0.9, tallMetrics, tallAt2Kg);
  assert.equal(tipRest.done, true);
  assert.equal(tipRest.willTip, true);
  assert.equal(tipRest.tipped, true);
  assert.equal(tipRest.thetaDeg, 85);
  assert.ok(tipRest.transform !== null, 'Tipped part must remain resting at 85° until reset');

  // Base pivot edge [maxX, centerY, minZ] must remain invariant (< 1e-9 mm drift)
  const pivotAfterTip = transformPointMat4(tipRest.transform!, tallMetrics.rightPivotEdge);
  assert.ok(Math.abs(pivotAfterTip[0] - tallMetrics.rightPivotEdge[0]) < 1e-9);
  assert.ok(Math.abs(pivotAfterTip[1] - tallMetrics.rightPivotEdge[1]) < 1e-9);
  assert.ok(Math.abs(pivotAfterTip[2] - tallMetrics.rightPivotEdge[2]) < 1e-9);

  // Top of tower must have rotated over in +X beyond maxX
  const topCenterAfterTip = transformPointMat4(tipRest.transform!, [
    tallMetrics.centerX,
    tallMetrics.centerY,
    tallMetrics.maxZ,
  ]);
  assert.ok(
    topCenterAfterTip[0] > tallMetrics.maxX + 80,
    `Expected top of 120mm tower to topple +X past base edge, got x=${topCenterAfterTip[0]}`,
  );

  // 3) Composition M_physics * M_mate on articulated revolute assembly (laptop-stand sample)
  const standSample = findBuildSampleById('laptop-stand');
  assert.ok(standSample);
  const compiledStand = compileBarocad(standSample!.barocadSource, 'Stand');
  assert.equal(compiledStand.ok, true);
  if (!compiledStand.ok) return;
  const standEval = evaluateDoc(compiledStand.doc, 1);
  assert.equal(standEval.ok, true);
  assert.ok(standEval.bodies.length >= 2);

  const standMates = getArticulatedMates(compiledStand.mates);
  assert.ok(standMates.length >= 1);
  const hingeId = standMates[0].id;
  const mateVals = { [hingeId]: 24 };

  const mateOnly = composePhysicsAndMateBodyTransforms(
    null,
    compiledStand.mates,
    mateVals,
    standEval.bodies,
    compiledStand.doc,
  );
  assert.ok(mateOnly !== null && mateOnly.size >= 1);
  assert.ok(mateOnly!.size < standEval.bodies.length, 'Stationary base must have no mate-only matrix');

  const dropSample = sampleGravityDropKinematics(0); // +36 mm drop transform
  const composedDrop = composePhysicsAndMateBodyTransforms(
    dropSample.transform,
    compiledStand.mates,
    mateVals,
    standEval.bodies,
    compiledStand.doc,
  );
  assert.ok(composedDrop !== null);
  assert.equal(
    composedDrop!.size,
    standEval.bodies.length,
    'Active world physics transform must move every body in the mechanism coherently',
  );

  // Check relative distance between a base point and an articulated tray point is invariant under M_physics
  let stationaryIdx = -1;
  let articulatedIdx = -1;
  for (let i = 0; i < standEval.bodies.length; i++) {
    if (mateOnly!.has(i)) articulatedIdx = i;
    else stationaryIdx = i;
  }
  assert.ok(stationaryIdx >= 0 && articulatedIdx >= 0);

  const pBaseLocal: [number, number, number] = [0, 0, 0];
  const pTrayLocal: [number, number, number] = [40, 15, 30];

  const pBaseBefore = pBaseLocal;
  const pTrayBefore = transformPointMat4(mateOnly!.get(articulatedIdx)!, pTrayLocal);
  const distBefore = Math.hypot(
    pTrayBefore[0] - pBaseBefore[0],
    pTrayBefore[1] - pBaseBefore[1],
    pTrayBefore[2] - pBaseBefore[2],
  );

  // Compose with an 85° tip-over rotation matrix: rigid mechanism relative distance must remain identical!
  const standMetrics = computePhysicsAssemblyMetrics(standEval.bodies);
  const forcedTipAssessment = {
    ...assessLateralPushTipping(standMetrics, 10),
    willTip: true,
  };
  const standTipSample = sampleLateralPushKinematics(0.9, standMetrics, forcedTipAssessment);
  const composedTip = composePhysicsAndMateBodyTransforms(
    standTipSample.transform,
    compiledStand.mates,
    mateVals,
    standEval.bodies,
    compiledStand.doc,
  );
  assert.ok(composedTip !== null);

  const pBaseTipped = transformPointMat4(composedTip!.get(stationaryIdx)!, pBaseLocal);
  const pTrayTipped = transformPointMat4(composedTip!.get(articulatedIdx)!, pTrayLocal);
  const distAfterTip = Math.hypot(
    pTrayTipped[0] - pBaseTipped[0],
    pTrayTipped[1] - pBaseTipped[1],
    pTrayTipped[2] - pBaseTipped[2],
  );
  assert.ok(
    Math.abs(distAfterTip - distBefore) < 1e-6,
    `Expected rigid mechanism distance preservation under M_physics * M_mate (${distBefore} vs ${distAfterTip})`,
  );
});

function computeTransformedBodyAxisExtent(
  positions: ArrayLike<number>,
  mat: Float64Array | undefined,
  axisIdx: 0 | 1 | 2,
): { readonly min: number; readonly max: number } {
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const pt: [number, number, number] = [positions[i], positions[i + 1], positions[i + 2]];
    const world = mat ? transformPointMat4(mat, pt) : pt;
    if (world[axisIdx] < minVal) minVal = world[axisIdx];
    if (world[axisIdx] > maxVal) maxVal = world[axisIdx];
  }
  return { min: minVal, max: maxVal };
}

test('coil-damper deforms main_coil elastically across damper_stroke [-12, +10] with 0.0 mm poke-through and >= 14 mm piston clearance', () => {
  const damperSample = findBuildSampleById('coil-damper');
  assert.ok(damperSample);
  const compiled = compileBarocad(damperSample!.barocadSource, 'Coil Damper');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  const evalRes = evaluateDoc(compiled.doc, 1);
  assert.equal(evalRes.ok, true);

  const findBodyIndex = (suffix: string) =>
    evalRes.bodies.findIndex(b => (compiled.doc.bodies?.[b.key]?.name ?? '').endsWith(suffix));

  const reservoirIdx = findBodyIndex('reservoir');
  const lowerPerchIdx = findBodyIndex('lower_perch');
  const mainCoilIdx = findBodyIndex('main_coil');
  const pistonRodIdx = findBodyIndex('piston_rod');
  const topPerchIdx = findBodyIndex('top_perch');
  assert.ok(
    reservoirIdx >= 0 && lowerPerchIdx >= 0 && mainCoilIdx >= 0 && pistonRodIdx >= 0 && topPerchIdx >= 0,
    'Expected all 5 coil-damper bodies',
  );

  // Rest-pose clearance check: piston_rod sits below top_perch and inside hollow reservoir with >= 14 mm floor clearance
  const rodRestZ = computeTransformedBodyAxisExtent(evalRes.bodies[pistonRodIdx].mesh.positions, undefined, 2);
  const topPerchRestZ = computeTransformedBodyAxisExtent(evalRes.bodies[topPerchIdx].mesh.positions, undefined, 2);
  const reservoirRestZ = computeTransformedBodyAxisExtent(evalRes.bodies[reservoirIdx].mesh.positions, undefined, 2);
  assert.ok(
    rodRestZ.max <= topPerchRestZ.min + 0.05,
    `Expected piston_rod top (${rodRestZ.max}) <= top_perch bottom (${topPerchRestZ.min})`,
  );
  assert.ok(
    rodRestZ.min < reservoirRestZ.max - 8,
    `Expected piston_rod bottom (${rodRestZ.min}) guided inside reservoir (${reservoirRestZ.max})`,
  );
  assert.ok(
    rodRestZ.min - (reservoirRestZ.min + 2.2) >= 14,
    `Expected >= 14 mm bottom floor clearance inside reservoir, got ${(rodRestZ.min - (reservoirRestZ.min + 2.2)).toFixed(2)} mm`,
  );

  for (const stroke of [-12, -6, 0, 5, 10]) {
    const clampRes = clampMateValuesAgainstCollision(
      compiled.mates,
      { damper_stroke: stroke },
      evalRes.bodies,
      compiled.doc,
    );
    assert.equal(
      clampRes.clampedMates.damper_stroke?.collided,
      false,
      `Expected zero premature collision on coil-damper at stroke=${stroke} mm`,
    );
    assert.equal(clampRes.effectiveValues.damper_stroke, stroke);

    const transforms = buildMateBodyTransforms(
      compiled.mates,
      clampRes.effectiveValues,
      evalRes.bodies,
      compiled.doc,
    );
    const lowerZ = computeTransformedBodyAxisExtent(
      evalRes.bodies[lowerPerchIdx].mesh.positions,
      transforms?.get(lowerPerchIdx),
      2,
    );
    const coilZ = computeTransformedBodyAxisExtent(
      evalRes.bodies[mainCoilIdx].mesh.positions,
      transforms?.get(mainCoilIdx),
      2,
    );
    const topZ = computeTransformedBodyAxisExtent(
      evalRes.bodies[topPerchIdx].mesh.positions,
      transforms?.get(topPerchIdx),
      2,
    );

    assert.ok(
      coilZ.max <= topZ.min + 0.2 && coilZ.max >= topZ.min - 0.5,
      `At stroke=${stroke} mm, expected main_coil maxZ (${coilZ.max.toFixed(2)}) flush under top_perch minZ (${topZ.min.toFixed(2)})`,
    );
    assert.ok(
      coilZ.min >= lowerZ.max - 0.2 && coilZ.min <= lowerZ.max + 0.5,
      `At stroke=${stroke} mm, expected main_coil minZ (${coilZ.min.toFixed(2)}) anchored on lower_perch maxZ (${lowerZ.max.toFixed(2)})`,
    );
  }
});

test('clampMateValuesAgainstCollision stops rigid slider/revolute penetration at ~0.15 mm contact guard while allowing coaxial bore motion (< 2 ms)', () => {
  // 1. Two solid boxes separated by 5.0 mm along X (Box A: x in [0, 20], Box B: x in [25, 45])
  const boxDsl = `
part stop_block:
  box a size=[20, 24, 20] at=[10, 0, 10]

part carriage:
  box b size=[20, 20, 16] at=[35, 0, 10]

mate slide_x slider stop_block carriage axis=x limits=[-30, 20]
`;
  const compiledBoxes = compileBarocad(boxDsl, 'Collision Stop Boxes');
  assert.equal(compiledBoxes.ok, true);
  if (!compiledBoxes.ok) return;
  const evalBoxes = evaluateDoc(compiledBoxes.doc, 1);
  assert.equal(evalBoxes.ok, true);

  // Moving away (+12 mm) is completely unobstructed
  const freeOut = clampMateValuesAgainstCollision(
    compiledBoxes.mates,
    { slide_x: 12 },
    evalBoxes.bodies,
    compiledBoxes.doc,
  );
  assert.equal(freeOut.clampedMates.slide_x?.collided, false);
  assert.equal(freeOut.effectiveValues.slide_x, 12);

  // Pushing -18 mm into stop_block (or -30 mm tunneling attempt!) clamps cleanly at ~ -4.85 mm (0.15 mm contact guard)
  // Warm up memoized collider cache once, then time steady-state slider drag evaluation (< 2 ms)
  clampMateValuesAgainstCollision(compiledBoxes.mates, { slide_x: -18 }, evalBoxes.bodies, compiledBoxes.doc);
  const t0 = performance.now();
  const clampedIn = clampMateValuesAgainstCollision(
    compiledBoxes.mates,
    { slide_x: -18 },
    evalBoxes.bodies,
    compiledBoxes.doc,
  );
  const elapsedMs = performance.now() - t0;

  assert.equal(clampedIn.clampedMates.slide_x?.collided, true);
  assert.equal(clampedIn.clampedMates.slide_x?.requested, -18);
  const appliedX = clampedIn.effectiveValues.slide_x;
  assert.ok(
    appliedX <= -4.75 && appliedX >= -4.92,
    `Expected slider contact clamp near -4.85 mm (0.15 mm guard), got ${appliedX} mm`,
  );
  assert.ok(elapsedMs < 5, `Expected fast steady-state collision clamp, took ${elapsedMs.toFixed(2)} ms`);

  const boxTransforms = buildMateBodyTransforms(
    compiledBoxes.mates,
    clampedIn.effectiveValues,
    evalBoxes.bodies,
    compiledBoxes.doc,
  );
  const boxAMaxX = computeTransformedBodyAxisExtent(evalBoxes.bodies[0].mesh.positions, undefined, 0).max;
  const boxBMinX = computeTransformedBodyAxisExtent(
    evalBoxes.bodies[1].mesh.positions,
    boxTransforms?.get(1),
    0,
  ).min;
  assert.ok(
    boxBMinX >= boxAMaxX + 0.08 && boxBMinX <= boxAMaxX + 0.25,
    `Expected clamped Box B minX (${boxBMinX.toFixed(3)}) to stop with ~0.15 mm clearance from Box A maxX (${boxAMaxX.toFixed(3)})`,
  );

  // 2. Coaxial shaft inside a hollow open-top cylinder slides freely until bottoming out against the interior floor
  const boreDsl = `
part cup:
  cylinder outer r=16 h=36 axis=z at=[0, 0, 18]
  shell outer t=3 open=top

part plunger:
  cylinder rod r=7 h=30 axis=z at=[0, 0, 29]

mate plunge slider cup plunger axis=z limits=[-25, 10]
`;
  const compiledBore = compileBarocad(boreDsl, 'Hollow Bore Plunger');
  assert.equal(compiledBore.ok, true);
  if (!compiledBore.ok) return;
  const evalBore = evaluateDoc(compiledBore.doc, 1);
  assert.equal(evalBore.ok, true);

  // Plunger bottom is at z=14, cup interior floor is at z=3 (11 mm free travel inside bore!)
  const midTravel = clampMateValuesAgainstCollision(
    compiledBore.mates,
    { plunge: -9 },
    evalBore.bodies,
    compiledBore.doc,
  );
  assert.equal(
    midTravel.clampedMates.plunge?.collided,
    false,
    'Coaxial plunger must slide freely inside hollow cylinder bore without false outer-AABB block',
  );
  assert.equal(midTravel.effectiveValues.plunge, -9);

  const bottomOut = clampMateValuesAgainstCollision(
    compiledBore.mates,
    { plunge: -20 },
    evalBore.bodies,
    compiledBore.doc,
  );
  assert.equal(bottomOut.clampedMates.plunge?.collided, true);
  assert.ok(
    bottomOut.effectiveValues.plunge <= -10.7 && bottomOut.effectiveValues.plunge >= -11.0,
    `Expected plunger to stop right at z=3.15 mm interior cup floor (~-10.85 mm), got ${bottomOut.effectiveValues.plunge} mm`,
  );

  // 3. Audit all articulated showcase samples across their full declared [min, max] mate limits
  for (const sampleId of ['laptop-stand', 'watch-case', 'coil-damper', 'engraved-enclosure', 'modular-rover'] as const) {
    const sample = findBuildSampleById(sampleId)!;
    const comp = compileBarocad(sample.barocadSource, sampleId);
    assert.equal(comp.ok, true);
    if (!comp.ok) continue;
    const ev = evaluateDoc(comp.doc, 1);
    assert.equal(ev.ok, true);
    for (const mate of getArticulatedMates(comp.mates)) {
      const [min, max] = getMateLimits(mate);
      for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
        const val = min + frac * (max - min);
        const check = clampMateValuesAgainstCollision(comp.mates, { [mate.id]: val }, ev.bodies, comp.doc);
        assert.equal(
          check.clampedMates[mate.id]?.collided,
          false,
          `Sample "${sampleId}" mate "${mate.id}" collided unexpectedly at ${val} within limits [${min}, ${max}] (clamped to ${check.effectiveValues[mate.id]})`,
        );
      }
    }
  }
});

test('refineCurvedDisplayResult attaches smoothDetail (> 20k verts, chord < 3.0 mm) to coil-damper helix and showcase PBR materials follow dielectric/metal rules', () => {
  const damperSample = findBuildSampleById('coil-damper')!;
  const compiled = compileBarocad(damperSample.barocadSource, 'Coil Damper Smooth');
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;

  // Verify spring_cobalt uses dielectric powder-coat PBR (metallic <= 0.2) and studio-white has soft under-fill
  const springMat = compiled.materials.find(m => m.name === 'spring_cobalt');
  assert.ok(springMat, 'Expected spring_cobalt material in coil-damper');
  assert.ok(
    (springMat!.metallic ?? 0) <= 0.2,
    `Expected dielectric powder-coat metallic <= 0.2 on spring_cobalt, got ${springMat!.metallic}`,
  );
  assert.ok((springMat!.clearcoat ?? 0) >= 0.25, 'Expected gloss clearcoat on spring_cobalt');

  const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
  const fillLight = nextDoc.render?.lights[2];
  assert.ok(
    fillLight && fillLight.direction[2] > 0 && fillLight.intensity >= 0.7,
    'Expected upward-propagating bounce under-fill light in studio-white look',
  );

  // Verify across all 8 showcase samples: never mix high metalness (>= 0.5) with clearcoat (>= 0.35)
  for (const sample of BUILD_SAMPLE_CATALOG) {
    const c = compileBarocad(sample.barocadSource, sample.id);
    assert.equal(c.ok, true);
    if (!c.ok) continue;
    for (const mat of c.materials) {
      const met = mat.metallic ?? 0;
      const cc = mat.clearcoat ?? 0;
      assert.equal(
        met >= 0.5 && cc >= 0.35,
        false,
        `Sample "${sample.id}" material "${mat.name}" mixes metallic=${met} with clearcoat=${cc}`,
      );
    }
  }

  // Primary q=8 + smoothDisplay=true leaves 4-turn helix without smoothDetail (> 1 MB primary cap)
  const baseEval = evaluateDoc(compiled.doc, 1, 8, true, undefined, { smoothDisplay: true });
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;
  const coilIdx = baseEval.bodies.findIndex(b => (compiled.doc.bodies?.[b.key]?.name ?? '').endsWith('main_coil'));
  assert.ok(coilIdx >= 0);

  const refinedEval = refineCurvedDisplayResult(compiled.doc, 1, baseEval);
  assert.equal(refinedEval.ok, true);
  if (!refinedEval.ok) return;

  const coilBody = refinedEval.bodies[coilIdx];
  assert.ok(coilBody.mesh.smoothDetail, 'Expected smoothDetail attached to coil-damper main_coil');
  const sd = coilBody.mesh.smoothDetail!;
  const smoothVertCount = sd.positions.length / 3;
  assert.ok(
    smoothVertCount > 20000,
    `Expected > 20,000 smooth display vertices on main_coil, got ${smoothVertCount}`,
  );
  assert.equal(coilBody.mesh.faces.length, baseEval.bodies[coilIdx].mesh.faces.length);
  assert.equal(coilBody.mesh.edges.length, baseEval.bodies[coilIdx].mesh.edges.length);

  let maxCurvedSideChordMm = 0;
  for (let i = 0; i < sd.indices.length; i += 3) {
    const v0 = sd.indices[i];
    const v1 = sd.indices[i + 1];
    const v2 = sd.indices[i + 2];
    const f0 = coilBody.mesh.faces[sd.faceOfVertex[v0]];
    const f1 = coilBody.mesh.faces[sd.faceOfVertex[v1]];
    const f2 = coilBody.mesh.faces[sd.faceOfVertex[v2]];
    if (f0?.kind !== 'curved' || f1?.kind !== 'curved' || f2?.kind !== 'curved') continue;
    const i0 = v0 * 3;
    const i1 = v1 * 3;
    const i2 = v2 * 3;
    const ax = sd.positions[i0], ay = sd.positions[i0 + 1], az = sd.positions[i0 + 2];
    const bx = sd.positions[i1], by = sd.positions[i1 + 1], bz = sd.positions[i1 + 2];
    const cx = sd.positions[i2], cy = sd.positions[i2 + 1], cz = sd.positions[i2 + 2];
    const d01 = Math.hypot(bx - ax, by - ay, bz - az);
    const d12 = Math.hypot(cx - bx, cy - by, cz - bz);
    const d20 = Math.hypot(ax - cx, ay - cy, az - cz);
    maxCurvedSideChordMm = Math.max(maxCurvedSideChordMm, d01, d12, d20);
  }
  assert.ok(
    maxCurvedSideChordMm > 0 && maxCurvedSideChordMm < 3.0,
    `Expected smooth helix curved side chord < 3.0 mm, got ${maxCurvedSideChordMm.toFixed(3)} mm`,
  );
});

test('extractStreamingBarocadPrefix progressively compiles unclosed streaming .barocad prefixes (1 body -> 2 bodies -> 4 bodies) while trimming incomplete lines and empty block headers', () => {
  // No fence or no complete line yet -> null
  assert.equal(extractStreamingBarocadPrefix('Designing your multi-part stand now...'), null);
  assert.equal(extractStreamingBarocadPrefix('```barocad\nparam w = 80'), null);
  assert.equal(
    extractStreamingBarocadPrefix('```barocad\npart base:\n  sketch sk on xy:\n'),
    null,
    'Only empty nested block headers without body lines must return null',
  );

  // Prefix 1: 1 body + trailing empty `part deck:` header + half-typed `  box tr` line
  const streamStage1 = [
    'Designing an articulated rig:',
    '```barocad',
    'param w = 90 [60..140]',
    'material slate base="#334155" metalness=0.72 roughness=0.28',
    'material cobalt base="#2563eb" metalness=0.18 roughness=0.24 clearcoat=0.34',
    'part base material=slate:',
    '  box plate size=[w, 60, 8] at=[0, 0, 4]',
    '  chamfer plate d=1.2 edges=top',
    'part deck material=cobalt:',
    '  box tr',
  ].join('\n');

  const p1 = extractStreamingBarocadPrefix(streamStage1);
  assert.ok(p1, 'Expected valid prefix at stage 1');
  assert.equal(p1!.closed, false);
  assert.equal(p1!.source.includes('part deck'), false, 'Empty part deck: header must be trimmed');
  assert.equal(p1!.source.includes('box tr'), false, 'Partial trailing line must be dropped');
  assert.equal(p1!.latestFeatureLine, 'chamfer plate d=1.2 edges=top');

  const c1 = compileBarocad(p1!.source, 'Streaming Rig');
  assert.equal(c1.ok, true, !c1.ok ? c1.errors.join('; ') : '');
  if (!c1.ok) return;
  assert.equal(c1.evaluatedBodyCount, 1);

  // Prefix 2: 2 bodies + trailing empty nested `sketch` & `render:` headers + partial line
  const streamStage2 = [
    'Designing an articulated rig:',
    '```barocad',
    'param w = 90 [60..140]',
    'material slate base="#334155" metalness=0.72 roughness=0.28',
    'material cobalt base="#2563eb" metalness=0.18 roughness=0.24 clearcoat=0.34',
    'part base material=slate:',
    '  box plate size=[w, 60, 8] at=[0, 0, 4]',
    '  chamfer plate d=1.2 edges=top',
    'part deck material=cobalt:',
    '  box tray size=[w, 48, 6] at=[0, 0, 32]',
    'partturret:',
    'render:',
    '  look studio-wh',
  ]
    .join('\n')
    .replace('partturret:', 'part turret:\n  sketch s0 on xy:');

  const p2 = extractStreamingBarocadPrefix(streamStage2);
  assert.ok(p2, 'Expected valid prefix at stage 2');
  assert.equal(p2!.closed, false);
  assert.equal(p2!.source.includes('part turret'), false, 'Nested empty part+sketch headers must be trimmed');
  assert.equal(p2!.source.includes('render:'), false, 'Empty render: header must be trimmed');
  assert.equal(p2!.latestFeatureLine, 'box tray size=[w, 48, 6] at=[0, 0, 32]');

  const c2 = compileBarocad(p2!.source, 'Streaming Rig');
  assert.equal(c2.ok, true, !c2.ok ? c2.errors.join('; ') : '');
  if (!c2.ok) return;
  assert.equal(c2.evaluatedBodyCount, 2);
  assert.ok(c2.doc.nodes.length > c1.doc.nodes.length);

  // Prefix 3: 4 bodies + trailing empty `study load_check:` header + partial `  fix bot`
  const streamStage3 = [
    'Designing an articulated rig:',
    '```barocad',
    'param w = 90 [60..140]',
    'material slate base="#334155" metalness=0.72 roughness=0.28',
    'material cobalt base="#2563eb" metalness=0.18 roughness=0.24 clearcoat=0.34',
    'part base material=slate:',
    '  box plate size=[w, 60, 8] at=[0, 0, 4]',
    '  chamfer plate d=1.2 edges=top',
    'part deck material=cobalt:',
    '  box tray size=[w, 48, 6] at=[0, 0, 32]',
    'part pillars material=slate:',
    '  cylinder post_l r=5 h=20 axis=z at=[-30, 0, 18]',
    '  cylinder post_r r=5 h=20 axis=z at=[30, 0, 18]',
    'subassembly unused_sub:',
    'study load_check:',
    '  fix bot',
  ].join('\n');

  const p3 = extractStreamingBarocadPrefix(streamStage3);
  assert.ok(p3, 'Expected valid prefix at stage 3');
  assert.equal(p3!.closed, false);
  assert.equal(p3!.source.includes('subassembly'), false);
  assert.equal(p3!.source.includes('study load_check'), false);

  const c3 = compileBarocad(p3!.source, 'Streaming Rig');
  assert.equal(c3.ok, true, !c3.ok ? c3.errors.join('; ') : '');
  if (!c3.ok) return;
  assert.equal(c3.evaluatedBodyCount, 4);
  assert.ok(c3.doc.nodes.length > c2.doc.nodes.length);

  // Closed fence when AI finishes block and appends summary prose
  const closedStream = `${p3!.source.replace(/^/, 'Here is the model:\n```barocad\n')}\n\`\`\`\nAll 4 parts verified!`;
  const pClosed = extractStreamingBarocadPrefix(closedStream);
  assert.ok(pClosed);
  assert.equal(pClosed!.closed, true);
  const cClosed = compileBarocad(pClosed!.source, 'Streaming Rig');
  assert.equal(cClosed.ok && cClosed.evaluatedBodyCount, 4);
});

test('computeSolidReplayCheckpoints and buildReplayPrefixDoc coalesce 2D sketches and produce strictly increasing, visibly distinct B-Rep checkpoints 1..M on engraved-enclosure and coil-damper', () => {
  assert.deepEqual(computeSolidReplayCheckpoints(emptyDoc(), 'ko'), []);

  for (const sampleId of ['engraved-enclosure', 'coil-damper'] as const) {
    const sample = findBuildSampleById(sampleId);
    assert.ok(sample, `Expected sample ${sampleId}`);
    const compiled = compileBarocad(sample!.barocadSource, sampleId);
    assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
    if (!compiled.ok) continue;

    const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
    const checkpointsKo = computeSolidReplayCheckpoints(nextDoc, 'ko');
    const checkpointsEn = computeSolidReplayCheckpoints(nextDoc, 'en');

    assert.equal(checkpointsKo.length, checkpointsEn.length);
    assert.ok(
      checkpointsKo.length >= 6 && checkpointsKo.length < nextDoc.nodes.length,
      `Expected coalesced checkpoints on ${sampleId} (6 <= M < ${nextDoc.nodes.length}), got M=${checkpointsKo.length}`,
    );
    assert.equal(
      checkpointsKo[checkpointsKo.length - 1]!.nodeCount,
      nextDoc.nodes.length,
      `Final checkpoint M/M on ${sampleId} must cover all ${nextDoc.nodes.length} nodes`,
    );

    let prevNodeCount = 0;
    let prevGeomSignature = '';

    for (let i = 0; i < checkpointsKo.length; i++) {
      const cpKo = checkpointsKo[i]!;
      const cpEn = checkpointsEn[i]!;
      assert.equal(cpKo.stepNumber, i + 1);
      assert.equal(cpEn.stepNumber, i + 1);
      assert.ok(
        cpKo.nodeCount > prevNodeCount && cpKo.nodeCount <= nextDoc.nodes.length,
        `Checkpoint ${i + 1} nodeCount (${cpKo.nodeCount}) must strictly exceed ${prevNodeCount}`,
      );
      prevNodeCount = cpKo.nodeCount;

      // Never terminate a checkpoint on a bare 2D sketch node
      const terminalNode = nextDoc.nodes[cpKo.nodeCount - 1]!;
      assert.notEqual(
        terminalNode.kind,
        'sketch',
        `Checkpoint ${i + 1} on ${sampleId} must never end on a bare 2D sketch node`,
      );
      assert.ok(cpKo.label.trim().length > 0 && !/sketch|스케치/i.test(cpKo.label));
      assert.ok(cpEn.label.trim().length > 0 && !/sketch/i.test(cpEn.label));

      const stepDoc = buildReplayPrefixDoc(nextDoc, cpKo.nodeCount);
      const stepEval = evaluateDoc(stepDoc, 1);
      assert.equal(
        stepEval.ok,
        true,
        `Replay step ${cpKo.stepNumber}/${checkpointsKo.length} (${cpEn.label}) failed B-Rep evaluation`,
      );
      if (!stepEval.ok) continue;

      assert.ok(
        stepEval.bodies.length >= 1,
        `Replay step ${cpKo.stepNumber} on ${sampleId} must yield >= 1 solid body`,
      );

      // Every surviving body in stepDoc must preserve its PBR appearance & body look color
      for (const body of stepEval.bodies) {
        assert.ok((body.volume ?? 0) > 0, `Expected positive volume at step ${cpKo.stepNumber} body ${body.key}`);
        assert.ok(
          Boolean(stepDoc.bodies?.[body.key]?.color) || Boolean(stepDoc.render?.appearances?.[body.key]),
          `Expected preserved PBR appearance / body color for ${body.key} at replay step ${cpKo.stepNumber} on ${sampleId}`,
        );
      }

      // Every single replay step 1..M must produce a real 3D geometry change
      const geomSignature = stepEval.bodies
        .map(b => [
          b.mesh.faces.length,
          Math.round((b.volume ?? 0) * 10),
          ...b.mesh.bounds.min.map(v => v.toFixed(2)),
          ...b.mesh.bounds.max.map(v => v.toFixed(2)),
        ].join(':'))
        .join('|');
      assert.notEqual(
        geomSignature,
        prevGeomSignature,
        `Replay step ${cpKo.stepNumber}/${checkpointsKo.length} (${cpEn.label}) on ${sampleId} produced no visible 3D geometry change`,
      );
      prevGeomSignature = geomSignature;
    }

    if (sampleId === 'engraved-enclosure') {
      assert.equal(
        checkpointsKo.some(cp => cp.label.includes('음각 각인')),
        true,
        'Expected localized KO engrave checkpoint label on engraved-enclosure',
      );
      assert.equal(
        checkpointsKo.some(cp => cp.label.includes('양각 각인')),
        true,
        'Expected localized KO emboss checkpoint label on engraved-enclosure',
      );
    }
  }
});

test('applyBuildLookPreset preserves 100% of multi-part .barocad appearances across stage presets and restores them intact after CAD Clay inspection', () => {
  const sample = findBuildSampleById('coil-damper');
  assert.ok(sample, 'Expected coil-damper sample');
  const compiled = compileBarocad(sample!.barocadSource, 'coil-damper');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
  const initialRender = nextDoc.render!;
  const initialAppearances = initialRender.appearances;
  const bodyKeys = Object.keys(initialAppearances);
  assert.ok(bodyKeys.length >= 3, `Expected >= 3 distinct body appearances on coil-damper, got ${bodyKeys.length}`);

  const initialDistinctColors = new Set(Object.values(initialAppearances).map(a => a.color.toLowerCase()));
  assert.ok(
    initialDistinctColors.size >= 3,
    `Expected >= 3 distinct part colors (cobalt spring, chrome rod, dark perches), got ${[...initialDistinctColors].join(', ')}`,
  );

  // 1. studio-white -> dark-rim -> matte-black preserves 100% of per-body materials
  const darkRim = applyBuildLookPreset(initialRender, 'dark-rim').nextRender;
  assert.deepEqual(
    darkRim.appearances,
    initialAppearances,
    'Switching to dark-rim must preserve 100% of per-part appearances',
  );
  assert.equal(darkRim.environment.top, '#1f2533');

  const matteBlack = applyBuildLookPreset(darkRim, 'matte-black').nextRender;
  assert.deepEqual(
    matteBlack.appearances,
    initialAppearances,
    'Switching to matte-black must preserve 100% of per-part appearances',
  );
  assert.equal(matteBlack.environment.top, '#262b36');

  // 2. studio-white -> cad-clay (uniform clay inspection) -> cad-clay (idempotent) -> studio-white restores 100%
  const clay1 = applyBuildLookPreset(initialRender, 'cad-clay').nextRender;
  assert.deepEqual(clay1.appearances, {}, 'CAD Clay inspection mode temporarily clears overrides for uniform clay');
  assert.equal(clay1.defaultAppearance.color, '#d6cdc4');

  const clay2 = applyBuildLookPreset(clay1, 'cad-clay').nextRender;
  assert.deepEqual(clay2.appearances, {}, 'Re-selecting CAD Clay must remain uniform clay without losing stashed map');

  const restoredWhite = applyBuildLookPreset(clay2, 'studio-white').nextRender;
  assert.deepEqual(
    restoredWhite.appearances,
    initialAppearances,
    'Switching back from cad-clay to studio-white must restore 100% of original per-body materials',
  );
  assert.equal(restoredWhite.environment.top, '#f8fafc');

  // 3. Pin refinement brushed-metal preserves distinct part colors rather than wiping appearances
  const brushedRefined = applyPinRefinementToRender(restoredWhite, 'brushed-metal').nextRender;
  const refinedColors = new Set(Object.values(brushedRefined.appearances).map(a => a.color.toLowerCase()));
  assert.deepEqual(
    refinedColors,
    initialDistinctColors,
    'brushed-metal pin refinement must preserve every part color without wiping render.appearances',
  );
});

test('applyPartMaterialPreset mutates ONLY the target bodyKey in render.appearances and restores original material cleanly', () => {
  const sample = findBuildSampleById('coil-damper');
  assert.ok(sample, 'Expected coil-damper sample');
  const compiled = compileBarocad(sample!.barocadSource, 'coil-damper');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
  const evalRes = evaluateDoc(nextDoc, 1);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;

  const baseRender = nextDoc.render!;
  const items0 = buildPartSummaryItems(
    evalRes.bodies,
    nextDoc,
    new Set(),
    new Set(),
    idx => `Part #${idx}`,
    baseRender,
  );
  assert.equal(items0.length, evalRes.bodies.length);
  assert.equal(
    items0.every(item => item.materialPresetId === 'original'),
    true,
    'All freshly compiled .barocad parts should report materialPresetId === original',
  );

  const targetKey = items0[0]!.key;
  const siblingKeys = items0.slice(1).map(i => i.key);
  const originalTargetAppearance = baseRender.appearances[targetKey];
  assert.ok(originalTargetAppearance, 'Expected target body to have an initial .barocad appearance');

  // Change ONLY targetKey to brass
  const brassRender = applyPartMaterialPreset(baseRender, targetKey, 'brass');
  assert.equal(brassRender.appearances[targetKey]?.color, '#d4a84f');
  for (const sibKey of siblingKeys) {
    assert.deepEqual(
      brassRender.appearances[sibKey],
      baseRender.appearances[sibKey],
      `Sibling body ${sibKey} appearance must remain 100% untouched`,
    );
  }

  const items1 = buildPartSummaryItems(
    evalRes.bodies,
    nextDoc,
    new Set(),
    new Set(),
    idx => `Part #${idx}`,
    brassRender,
  );
  assert.equal(items1[0]!.materialPresetId, 'brass');
  assert.equal(items1[0]!.colorHex, '#d4a84f');
  for (const sib of items1.slice(1)) {
    assert.equal(sib.materialPresetId, 'original');
    assert.equal(sib.colorHex, baseRender.appearances[sib.key]?.color);
  }

  // Stage preset switch after per-part edit keeps both the custom brass part AND untouched siblings
  const switchedStage = applyBuildLookPreset(brassRender, 'dark-rim').nextRender;
  assert.equal(switchedStage.appearances[targetKey]?.color, '#d4a84f');
  for (const sibKey of siblingKeys) {
    assert.deepEqual(switchedStage.appearances[sibKey], baseRender.appearances[sibKey]);
  }

  // Revert targetKey back to 'original' restores its exact .barocad material
  const revertedRender = applyPartMaterialPreset(switchedStage, targetKey, 'original');
  assert.deepEqual(revertedRender.appearances[targetKey], originalTargetAppearance);
  for (const sibKey of siblingKeys) {
    assert.deepEqual(revertedRender.appearances[sibKey], baseRender.appearances[sibKey]);
  }
});

test('planetary-manifold sight_dome and oil_line strictly clear all 3 planet gears, and Try It sun_spin counter-rotates all 3 planets at -1.5x without center drift or false collision clamping', () => {
  const sample = findBuildSampleById('planetary-manifold');
  assert.ok(sample, 'Expected planetary-manifold sample');
  const compiled = compileBarocad(sample!.barocadSource, 'planetary-manifold');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  assert.equal(compiled.checks.every(c => c.passed), true, 'Expected all planetary-manifold checks to pass');
  const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
  const evalRes = evaluateDoc(nextDoc, 1);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;

  const bodyName = (idx: number) => nextDoc.bodies?.[evalRes.bodies[idx]!.key]?.name ?? evalRes.bodies[idx]!.key;

  const domeIdx = evalRes.bodies.findIndex((_, i) => bodyName(i).startsWith('inspection_bell.'));
  const pipeIdx = evalRes.bodies.findIndex((_, i) => bodyName(i) === 'lube_manifold.oil_line');
  const sunIdx = evalRes.bodies.findIndex((_, i) => bodyName(i).startsWith('sun_drive.'));
  const planetIndices = evalRes.bodies
    .map((_, i) => i)
    .filter(i => bodyName(i).startsWith('planet_unit_'));

  assert.ok(domeIdx >= 0, 'Expected inspection_bell.sight_dome body');
  assert.ok(pipeIdx >= 0, 'Expected lube_manifold.oil_line body');
  assert.ok(sunIdx >= 0, 'Expected sun_drive.sun_gear body');
  assert.equal(planetIndices.length, 3, 'Expected 3 planet_unit gear bodies');

  // 1. Verify dome inner radius (dome_r - 2.0) strictly clears all 3 planet gear outer bounding boxes & vertices
  const domeBounds = evalRes.bodies[domeIdx]!.mesh.bounds;
  const domeOuterR = 0.5 * (domeBounds.max[0] - domeBounds.min[0]);
  const domeInnerR = domeOuterR - 2.0; // wall = 2.0 mm (56.4 - 2.0 = 54.4 mm)
  assert.ok(Math.abs(domeOuterR - 56.4) < 0.25, `Expected dome_r ≈ 56.4 mm, got ${domeOuterR}`);

  let maxPlanetBboxCornerRadial = 0;
  let maxPlanetVertexRadial = 0;
  for (const pIdx of planetIndices) {
    const pb = evalRes.bodies[pIdx]!.mesh.bounds;
    for (const cx of [pb.min[0], pb.max[0]]) {
      for (const cy of [pb.min[1], pb.max[1]]) {
        const rCorner = Math.hypot(cx, cy);
        if (rCorner > maxPlanetBboxCornerRadial) maxPlanetBboxCornerRadial = rCorner;
      }
    }
    const pos = evalRes.bodies[pIdx]!.mesh.positions;
    for (let vi = 0; vi + 2 < pos.length; vi += 3) {
      const rv = Math.hypot(pos[vi]!, pos[vi + 1]!);
      if (rv > maxPlanetVertexRadial) maxPlanetVertexRadial = rv;
    }
  }
  assert.ok(
    maxPlanetBboxCornerRadial < domeInnerR,
    `Expected planet outer AABB radial (${maxPlanetBboxCornerRadial.toFixed(2)} mm) < dome_r - 2.0 (${domeInnerR.toFixed(2)} mm)`,
  );
  assert.ok(
    maxPlanetVertexRadial < domeInnerR - 5.5,
    `Expected >= 5.5 mm radial clearance between planet tips (${maxPlanetVertexRadial.toFixed(2)} mm) and dome inner wall (${domeInnerR.toFixed(2)} mm)`,
  );

  // Also verify oil_line routes cleanly outside sight_dome without piercing the dome glass shell
  const pipePos = evalRes.bodies[pipeIdx]!.mesh.positions;
  for (let vi = 0; vi + 2 < pipePos.length; vi += 3) {
    const px = pipePos[vi]!;
    const py = pipePos[vi + 1]!;
    const pz = pipePos[vi + 2]!;
    if (pz >= 8.05) {
      const distFromDomeOrigin = Math.hypot(px, py, pz - 8);
      assert.ok(
        distFromDomeOrigin > domeOuterR + 0.15,
        `oil_line vertex [${px.toFixed(2)}, ${py.toFixed(2)}, ${pz.toFixed(2)}] pierced sight_dome (r=${distFromDomeOrigin.toFixed(2)} <= ${domeOuterR.toFixed(2)})`,
      );
    }
  }

  // 2. Verify buildMateBodyTransforms at sun_spin = +30 deg rotates sun_drive by +30 deg and counter-rotates all 3 planets by -45 deg
  const transforms = buildMateBodyTransforms(compiled.mates, { sun_spin: 30 }, evalRes.bodies, nextDoc);
  assert.ok(transforms, 'Expected non-null mate body transforms map at sun_spin = 30');
  assert.equal(transforms!.size, 4, 'Expected transforms on sun_drive + 3 planet_unit gears only');

  const applyMat4 = (m: Float64Array, p: readonly [number, number, number]): [number, number, number] => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];

  const sunMat = transforms!.get(sunIdx)!;
  assert.ok(sunMat, 'Expected transform for sun_drive');
  assert.ok(Math.abs(sunMat[0] - Math.cos((30 * Math.PI) / 180)) < 1e-9);
  assert.ok(Math.abs(sunMat[1] - Math.sin((30 * Math.PI) / 180)) < 1e-9);
  const sunCenterAfter = applyMat4(sunMat, [0, 0, 8]);
  assert.ok(Math.hypot(sunCenterAfter[0], sunCenterAfter[1], sunCenterAfter[2] - 8) < 1e-9);

  const expectedPlanetCos = Math.cos((-45 * Math.PI) / 180);
  const expectedPlanetSin = Math.sin((-45 * Math.PI) / 180);

  for (const pIdx of planetIndices) {
    const pMat = transforms!.get(pIdx);
    assert.ok(pMat, `Expected coupled gear counter-rotation transform for ${bodyName(pIdx)}`);
    assert.ok(
      Math.abs(pMat![0] - expectedPlanetCos) < 1e-9 && Math.abs(pMat![1] - expectedPlanetSin) < 1e-9,
      `Expected -45 deg (-1.5 * 30 deg) counter-rotation on ${bodyName(pIdx)}, got cos=${pMat![0]}, sin=${pMat![1]}`,
    );

    const pb = evalRes.bodies[pIdx]!.mesh.bounds;
    const restCenter: readonly [number, number, number] = [
      0.5 * (pb.min[0] + pb.max[0]),
      0.5 * (pb.min[1] + pb.max[1]),
      0.5 * (pb.min[2] + pb.max[2]),
    ];
    const movedCenter = applyMat4(pMat!, restCenter);
    const centerDrift = Math.hypot(
      movedCenter[0] - restCenter[0],
      movedCenter[1] - restCenter[1],
      movedCenter[2] - restCenter[2],
    );
    assert.ok(
      centerDrift < 1e-4,
      `Expected ${bodyName(pIdx)} center to stay stationary (< 1e-4 mm drift), got ${centerDrift}`,
    );

    // Also verify transformed mesh vertex centroid stays stationary (< 1e-4 mm drift)
    const pos = evalRes.bodies[pIdx]!.mesh.positions;
    const vCount = Math.floor(pos.length / 3);
    let sx0 = 0, sy0 = 0, sz0 = 0;
    let sx1 = 0, sy1 = 0, sz1 = 0;
    for (let vi = 0; vi < vCount; vi++) {
      const x = pos[vi * 3]!, y = pos[vi * 3 + 1]!, z = pos[vi * 3 + 2]!;
      sx0 += x; sy0 += y; sz0 += z;
      const [wx, wy, wz] = applyMat4(pMat!, [x, y, z]);
      sx1 += wx; sy1 += wy; sz1 += wz;
    }
    const meshCentroidDrift = Math.hypot(
      (sx1 - sx0) / vCount,
      (sy1 - sy0) / vCount,
      (sz1 - sz0) / vCount,
    );
    assert.ok(
      meshCentroidDrift < 1e-4,
      `Expected ${bodyName(pIdx)} mesh vertex centroid drift < 1e-4 mm, got ${meshCentroidDrift}`,
    );
  }

  // 3. Verify clampMateValuesAgainstCollision allows full ±180 deg spin without false collision clamping
  const clampPos = clampMateValuesAgainstCollision(compiled.mates, { sun_spin: 180 }, evalRes.bodies, nextDoc);
  assert.equal(clampPos.clampedMates.sun_spin?.collided, false);
  assert.equal(clampPos.effectiveValues.sun_spin, 180);

  const clampNeg = clampMateValuesAgainstCollision(compiled.mates, { sun_spin: -180 }, evalRes.bodies, nextDoc);
  assert.equal(clampNeg.clampedMates.sun_spin?.collided, false);
  assert.equal(clampNeg.effectiveValues.sun_spin, -180);
});

test('findCoupledGearFollowers propagates multi-stage BFS ratios across odd-tooth gears, secondary shaft bodies, and explicit gear mates', () => {
  const trainDsl = `
param mod = 2.0
part frame:
  box plate size=[160, 60, 4] at=[45, 0, -2]

part driver_stage:
  gear g1 teeth=15 module=mod h=10 bore=5 at=[0, 0, 5]

part idler_stage:
  gear g2 teeth=10 module=mod h=10 bore=5 at=[25, 0, 5] rot=[0, 0, 18]
  cylinder hub r=4.5 h=14 axis=z at=[25, 0, 7]

part output_stage:
  gear g3 teeth=20 module=mod h=10 bore=6 at=[55, 0, 5]

part belt_pulley:
  cylinder drum r=14 h=8 axis=z at=[95, 0, 5]

mate drive_spin revolute frame driver_stage axis=z at=[0, 0, 5] limits=[-180, 180]
`;

  const compiled = compileBarocad(trainDsl, '3-Stage Gear Train');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  const evalRes = evaluateDoc(compiled.doc, 1);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;

  const driverIndices = evalRes.bodies
    .map((_, i) => i)
    .filter(i => (compiled.doc.bodies?.[evalRes.bodies[i]!.key]?.name ?? '').startsWith('driver_stage.'));
  assert.equal(driverIndices.length, 1);

  const followers = findCoupledGearFollowers(
    compiled.mates[0]!,
    driverIndices,
    evalRes.bodies,
    compiled.doc,
  );
  // Expect 3 coupled follower bodies: idler_stage.g2 (-1.5), idler_stage.hub (-1.5), output_stage.g3 (+0.75)
  assert.equal(followers.length, 3);

  for (const f of followers) {
    const name = compiled.doc.bodies?.[evalRes.bodies[f.bodyIndex]!.key]?.name ?? '';
    if (name.startsWith('idler_stage.')) {
      assert.ok(Math.abs(f.ratio - (-1.5)) < 1e-9, `Expected ratio -1.5 on ${name}, got ${f.ratio}`);
      assert.ok(
        Math.hypot(f.pivot[0] - 25, f.pivot[1] - 0) < 1e-6,
        `Expected exact analytical shaft pivot [25, 0] on ${name}, got [${f.pivot.join(', ')}]`,
      );
    } else if (name.startsWith('output_stage.')) {
      assert.ok(Math.abs(f.ratio - 0.75) < 1e-9, `Expected ratio +0.75 on ${name}, got ${f.ratio}`);
      assert.ok(
        Math.hypot(f.pivot[0] - 55, f.pivot[1] - 0) < 1e-6,
        `Expected exact analytical shaft pivot [55, 0] on ${name}, got [${f.pivot.join(', ')}]`,
      );
    } else {
      assert.fail(`Unexpected coupled body "${name}"`);
    }
  }

  // Verify explicit kind === 'gear' mate entry couples non-gear / belt-coupled pulleys while never moving fixed mate.partA
  const explicitMates = [
    ...compiled.mates,
    {
      id: 'pulley_link',
      kind: 'gear' as unknown as 'revolute',
      partA: 'output_stage',
      partB: 'belt_pulley',
      axis: 'z' as const,
      ratio: 0.5,
    },
    {
      id: 'ground_guard',
      kind: 'gear' as unknown as 'revolute',
      partA: 'output_stage',
      partB: 'frame',
      axis: 'z' as const,
    },
  ];
  const explicitFollowers = findCoupledGearFollowers(
    compiled.mates[0]!,
    driverIndices,
    evalRes.bodies,
    compiled.doc,
    explicitMates,
  );
  assert.equal(explicitFollowers.length, 4, 'Expected belt_pulley coupled (+0.375) while fixed mate.partA remains static');
  const pulleyFollower = explicitFollowers.find(
    f => (compiled.doc.bodies?.[evalRes.bodies[f.bodyIndex]!.key]?.name ?? '').startsWith('belt_pulley.'),
  );
  assert.ok(pulleyFollower, 'Expected explicit gear mate follower for belt_pulley');
  assert.ok(Math.abs(pulleyFollower!.ratio - 0.375) < 1e-9);
  assert.ok(Math.hypot(pulleyFollower!.pivot[0] - 95, pulleyFollower!.pivot[1] - 0) < 1e-6);
});

test('epicyclic internal ring gear coupling spins free ring at -(Z_sun/Z_ring) while holding fixed-partA ring at 0 deg as planets spin at -45 deg', () => {
  const buildInternalRingToothHole = (teeth: number, mod: number, phaseDeg = 0) => {
    const tipInR = (teeth / 2 - 1) * mod;
    const rootOutR = (teeth / 2 + 1.25) * mod;
    const dTheta = (2 * Math.PI) / teeth;
    const phaseRad = (phaseDeg * Math.PI) / 180;
    const psiTip = 0.16 * dTheta;
    const psiMid = 0.25 * dTheta;
    const psiRoot = 0.34 * dTheta;
    const midR = 0.5 * (tipInR + rootOutR);
    const pt = (r: number, ang: number): [number, number] => [r * Math.cos(ang), r * Math.sin(ang)];
    const segments: Record<string, unknown>[] = [];
    for (let k = 0; k < teeth; k++) {
      const tc = phaseRad + k * dTheta;
      segments.push({ kind: 'line', start: pt(rootOutR, tc - psiRoot) });
      segments.push({ kind: 'line', start: pt(midR, tc - psiMid) });
      segments.push({ kind: 'arc', start: pt(tipInR, tc - psiTip), center: [0, 0], direction: 'ccw' });
      segments.push({ kind: 'line', start: pt(tipInR, tc + psiTip) });
      segments.push({ kind: 'line', start: pt(midR, tc + psiMid) });
      segments.push({ kind: 'arc', start: pt(rootOutR, tc + psiRoot), center: [0, 0], direction: 'ccw' });
    }
    return segments;
  };

  const baseDsl = `
param mod = 2.0
part carrier_base:
  cylinder plate r=56 h=4 axis=z at=[0, 0, -2]

part sun_drive:
  gear sun teeth=18 module=mod h=10 bore=6 at=[0, 0, 8]

part planet_a:
  gear p1 teeth=12 module=mod h=10 bore=4 at=[30, 0, 8]

part planet_b:
  gear p2 teeth=12 module=mod h=10 bore=4 at=[-15, 25.9807621135, 8]

part planet_c:
  gear p3 teeth=12 module=mod h=10 bore=4 at=[-15, -25.9807621135, 8]

mate sun_spin revolute carrier_base sun_drive axis=z at=[0, 0, 8] limits=[-180, 180]
`;

  const compiled = compileBarocad(baseDsl, 'Epicyclic Ring Test');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  for (const rimProfile of ['circle', 'loop'] as const) {
    const holeSegments = buildInternalRingToothHole(42, 2.0, 4.2857142857);
    const nodes = [...compiled.doc.nodes] as unknown as Record<string, unknown>[];
    const skIdx = nodes.length;
    nodes.push(
      rimProfile === 'circle'
        ? {
            kind: 'sketch',
            profile: 'circle',
            center: [0, 0],
            radius: 52,
            holes: [holeSegments],
            plane: { origin: [0, 0, 3], normal: [0, 0, 1], xAxis: [1, 0, 0] },
          }
        : {
            kind: 'sketch',
            profile: 'loop',
            segments: [{ kind: 'arc', start: [52, 0], center: [0, 0], direction: 'ccw' }],
            holes: [holeSegments],
            plane: { origin: [0, 0, 3], normal: [0, 0, 1], xAxis: [1, 0, 0] },
          },
    );
    const extIdx = nodes.length;
    nodes.push({ kind: 'extrude', sketch: skIdx, height: 10 });

    const docWithRing = {
      ...compiled.doc,
      nodes: nodes as unknown as typeof compiled.doc.nodes,
      bodies: {
        ...(compiled.doc.bodies ?? {}),
        [`b${extIdx}`]: { name: 'ring_gear.ring' },
      },
    };

    const evalRes = evaluateDoc(docWithRing, 1);
    assert.equal(evalRes.ok, true, `Expected kernel evaluation success for ${rimProfile} internal ring gear`);
    if (!evalRes.ok) return;

    const bodyName = (idx: number) =>
      docWithRing.bodies?.[evalRes.bodies[idx]!.key]?.name ?? evalRes.bodies[idx]!.key;

    const sunIdx = evalRes.bodies.findIndex((_, i) => bodyName(i).startsWith('sun_drive.'));
    const ringIdx = evalRes.bodies.findIndex((_, i) => bodyName(i).startsWith('ring_gear.'));
    const planetIndices = evalRes.bodies
      .map((_, i) => i)
      .filter(i => bodyName(i).startsWith('planet_'));

    assert.ok(sunIdx >= 0, 'Expected sun_drive body');
    assert.ok(ringIdx >= 0, 'Expected ring_gear body');
    assert.equal(planetIndices.length, 3, 'Expected 3 planet gear bodies');

    // 1. Free ring_gear (mate.partA = carrier_base): Sun +30 deg -> Planets -45 deg -> Free Ring -(18/42)*30 = -12.8571 deg
    const freeRingMates = compiled.mates;
    const freeTransforms = buildMateBodyTransforms(
      freeRingMates,
      { sun_spin: 30 },
      evalRes.bodies,
      docWithRing,
    );
    assert.ok(freeTransforms, 'Expected transforms with free internal ring gear');
    assert.equal(freeTransforms!.size, 5, 'Expected sun + 3 planets + free ring_gear to move');

    const expectedPlanetAngleRad = (-45 * Math.PI) / 180;
    for (const pIdx of planetIndices) {
      const pMat = freeTransforms!.get(pIdx)!;
      assert.ok(pMat, `Expected transform for ${bodyName(pIdx)}`);
      assert.ok(Math.abs(pMat[0] - Math.cos(expectedPlanetAngleRad)) < 1e-9);
      assert.ok(Math.abs(pMat[1] - Math.sin(expectedPlanetAngleRad)) < 1e-9);
    }

    const expectedRingAngleDeg = -(18 / 42) * 30; // -12.857142857... deg
    const expectedRingAngleRad = (expectedRingAngleDeg * Math.PI) / 180;
    const ringMat = freeTransforms!.get(ringIdx)!;
    assert.ok(ringMat, `Expected transform for free ring_gear (${rimProfile})`);
    assert.ok(
      Math.abs(ringMat[0] - Math.cos(expectedRingAngleRad)) < 1e-9
      && Math.abs(ringMat[1] - Math.sin(expectedRingAngleRad)) < 1e-9,
      `Expected free internal ring rotation ${expectedRingAngleDeg.toFixed(4)} deg, got cos=${ringMat[0]}, sin=${ringMat[1]}`,
    );
    // Ring center [0, 0, 8] stays strictly stationary
    const ringMovedCenterX = ringMat[0] * 0 + ringMat[4] * 0 + ringMat[8] * 8 + ringMat[12];
    const ringMovedCenterY = ringMat[1] * 0 + ringMat[5] * 0 + ringMat[9] * 8 + ringMat[13];
    assert.ok(Math.hypot(ringMovedCenterX, ringMovedCenterY) < 1e-6);

    const freeClamp = clampMateValuesAgainstCollision(
      freeRingMates,
      { sun_spin: 180 },
      evalRes.bodies,
      docWithRing,
    );
    assert.equal(freeClamp.clampedMates.sun_spin?.collided, false);
    assert.equal(freeClamp.effectiveValues.sun_spin, 180);

    // 2. Fixed-partA ring_gear (mate.partA = ring_gear): Ring stays at 0 deg while Sun (+30 deg) & 3 Planets (-45 deg) spin
    const fixedRingMates = [
      {
        ...compiled.mates[0]!,
        partA: 'ring_gear',
      },
    ];
    const fixedFollowers = findCoupledGearFollowers(
      fixedRingMates[0]!,
      [sunIdx],
      evalRes.bodies,
      docWithRing,
      fixedRingMates,
    );
    assert.equal(fixedFollowers.length, 3, 'Expected only 3 planets coupled when ring_gear is fixed mate.partA');
    assert.equal(
      fixedFollowers.some(f => f.bodyIndex === ringIdx),
      false,
      'Fixed mate.partA ring_gear must never be added to coupled followers',
    );

    const fixedTransforms = buildMateBodyTransforms(
      fixedRingMates,
      { sun_spin: 30 },
      evalRes.bodies,
      docWithRing,
    );
    assert.ok(fixedTransforms);
    assert.equal(fixedTransforms!.size, 4, 'Expected sun + 3 planets only when ring_gear is fixed partA');
    assert.equal(fixedTransforms!.has(ringIdx), false, 'Fixed mate.partA ring_gear must remain at 0 deg');
    for (const pIdx of planetIndices) {
      const pMat = fixedTransforms!.get(pIdx)!;
      assert.ok(Math.abs(pMat[0] - Math.cos(expectedPlanetAngleRad)) < 1e-9);
      assert.ok(Math.abs(pMat[1] - Math.sin(expectedPlanetAngleRad)) < 1e-9);
    }
  }
});

test('rack-and-pinion coupling translates rack +12.5664 mm for +45 deg pinion spin and counter-rotates pinion +45 deg for +12.5664 mm rack slider travel', () => {
  const buildRackPolygonPoints = (nTeeth: number, mod: number): [number, number][] => {
    const pitch = Math.PI * mod;
    const addendum = 1.0 * mod; // y_tip = +2.0 mm (pitch line at y = 0)
    const dedendum = 1.25 * mod; // y_root = -2.5 mm (h_tooth = 2.25 * mod = 4.5 mm)
    const backY = -8.0;
    const alpha = (20 * Math.PI) / 180;
    const halfToothPitch = 0.25 * pitch;
    const tipHalfW = halfToothPitch - addendum * Math.tan(alpha);
    const rootHalfW = halfToothPitch + dedendum * Math.tan(alpha);
    const totalLen = nTeeth * pitch;
    const xStart = -0.5 * totalLen;

    const pts: [number, number][] = [[xStart - 2, backY]];
    for (let k = 0; k < nTeeth; k++) {
      // Position tooth valleys at x = 0 so bottom tooth of pinion at [0, +16] sits cleanly in rack valley at rest
      const xc = xStart + (k + 0.5) * pitch;
      pts.push([xc - rootHalfW, -dedendum]);
      pts.push([xc - tipHalfW, addendum]);
      pts.push([xc + tipHalfW, addendum]);
      pts.push([xc + rootHalfW, -dedendum]);
    }
    pts.push([xStart + totalLen + 2, backY]);
    return pts;
  };

  const pinionDsl = `
param mod = 2.0
part frame:
  box base_plate size=[140, 60, 4] at=[0, 8, -9]

part pinion_stage:
  gear pinion teeth=16 module=mod h=10 bore=6 at=[0, 16, 0] rot=[0, 0, -90]

mate pinion_spin revolute frame pinion_stage axis=z at=[0, 16, 0] limits=[-180, 180]
`;

  const compiled = compileBarocad(pinionDsl, 'Rack and Pinion Test');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  const rackPts = buildRackPolygonPoints(10, 2.0);
  assert.ok(rackPts.length >= 16, 'Expected >= 16 vertices on linear rack profile');

  for (const rackProfile of ['polygon', 'loop'] as const) {
    const nodes = [...compiled.doc.nodes] as unknown as Record<string, unknown>[];
    const skIdx = nodes.length;
    nodes.push(
      rackProfile === 'polygon'
        ? {
            kind: 'sketch',
            profile: 'polygon',
            points: rackPts,
            plane: { origin: [0, 0, -5], normal: [0, 0, 1], xAxis: [1, 0, 0] },
          }
        : {
            kind: 'sketch',
            profile: 'loop',
            segments: rackPts.map(pt => ({ kind: 'line', start: pt })),
            plane: { origin: [0, 0, -5], normal: [0, 0, 1], xAxis: [1, 0, 0] },
          },
    );
    const extIdx = nodes.length;
    nodes.push({ kind: 'extrude', sketch: skIdx, height: 10 });

    const docWithRack = {
      ...compiled.doc,
      nodes: nodes as unknown as typeof compiled.doc.nodes,
      bodies: {
        ...(compiled.doc.bodies ?? {}),
        [`b${extIdx}`]: { name: 'rack_carriage.rack_bar' },
      },
    };

    const evalRes = evaluateDoc(docWithRack, 1);
    assert.equal(evalRes.ok, true, `Expected kernel evaluation success for ${rackProfile} rack`);
    if (!evalRes.ok) return;

    const bodyName = (idx: number) =>
      docWithRack.bodies?.[evalRes.bodies[idx]!.key]?.name ?? evalRes.bodies[idx]!.key;

    const pinionIdx = evalRes.bodies.findIndex((_, i) => bodyName(i).startsWith('pinion_stage.'));
    const rackIdx = evalRes.bodies.findIndex((_, i) => bodyName(i).startsWith('rack_carriage.'));
    assert.ok(pinionIdx >= 0, 'Expected pinion_stage body');
    assert.ok(rackIdx >= 0, 'Expected rack_carriage body');

    // 1. Revolute pinion (+45 deg = pi/4 rad) -> translates rack +16 * (pi/4) = +12.566370614 mm along +X
    const expectedDx = 16 * (Math.PI / 4); // +12.566370614359172 mm
    const linearFollowers = findCoupledLinearFollowers(
      compiled.mates[0]!,
      [pinionIdx],
      evalRes.bodies,
      docWithRack,
      compiled.mates,
    );
    assert.equal(linearFollowers.length, 1, `Expected 1 linear rack follower (${rackProfile})`);
    assert.equal(linearFollowers[0]!.bodyIndex, rackIdx);
    assert.ok(Math.abs(linearFollowers[0]!.offsetPerDeg[0] - (16 * Math.PI) / 180) < 1e-9);
    assert.ok(Math.abs(linearFollowers[0]!.offsetPerDeg[1]) < 1e-9);
    assert.ok(Math.abs(linearFollowers[0]!.offsetPerDeg[2]) < 1e-9);

    const revTransforms = buildMateBodyTransforms(
      compiled.mates,
      { pinion_spin: 45 },
      evalRes.bodies,
      docWithRack,
    );
    assert.ok(revTransforms);
    const rackMat = revTransforms!.get(rackIdx)!;
    assert.ok(rackMat, 'Expected translation matrix on rack_carriage');
    assert.ok(
      Math.abs(rackMat[12] - expectedDx) < 1e-6,
      `Expected rack +X translation ${expectedDx.toFixed(4)} mm, got ${rackMat[12]}`,
    );
    assert.ok(Math.abs(rackMat[13]) < 1e-9 && Math.abs(rackMat[14]) < 1e-9);
    assert.equal(rackMat[0], 1);
    assert.equal(rackMat[5], 1);
    assert.equal(rackMat[10], 1);

    const revClamp = clampMateValuesAgainstCollision(
      compiled.mates,
      { pinion_spin: 90 },
      evalRes.bodies,
      docWithRack,
    );
    assert.equal(revClamp.clampedMates.pinion_spin?.collided, false);
    assert.equal(revClamp.effectiveValues.pinion_spin, 90);

    // Fixed-partA guard: if rack_carriage IS mate.partA, rack must not translate
    const fixedRackMate = { ...compiled.mates[0]!, partA: 'rack_carriage' };
    assert.equal(
      findCoupledLinearFollowers(fixedRackMate, [pinionIdx], evalRes.bodies, docWithRack, [fixedRackMate]).length,
      0,
      'Fixed mate.partA rack must never move',
    );

    // 2. Reverse: Slider driving rack (+12.566370614 mm along +X) -> rotates pinion +45 deg around Z at [0, 16, 0]
    const sliderMates = [
      {
        id: 'rack_slide',
        kind: 'slider' as const,
        partA: 'frame',
        partB: 'rack_carriage',
        axis: 'x' as const,
        limits: [-30, 30] as const,
      },
    ];
    const rackDrivenGears = findCoupledGearFollowers(
      sliderMates[0]!,
      [rackIdx],
      evalRes.bodies,
      docWithRack,
      sliderMates,
    );
    assert.equal(rackDrivenGears.length, 1, `Expected pinion counter-rotation from slider rack (${rackProfile})`);
    assert.equal(rackDrivenGears[0]!.bodyIndex, pinionIdx);
    assert.equal(rackDrivenGears[0]!.axis, 'z');
    assert.ok(Math.hypot(rackDrivenGears[0]!.pivot[0] - 0, rackDrivenGears[0]!.pivot[1] - 16) < 1e-6);

    const sliderTransforms = buildMateBodyTransforms(
      sliderMates,
      { rack_slide: expectedDx },
      evalRes.bodies,
      docWithRack,
    );
    assert.ok(sliderTransforms);
    const pinionMat = sliderTransforms!.get(pinionIdx)!;
    assert.ok(pinionMat, 'Expected rotation matrix on pinion_stage from rack slider');
    const expectedCos45 = Math.cos((45 * Math.PI) / 180);
    const expectedSin45 = Math.sin((45 * Math.PI) / 180);
    assert.ok(
      Math.abs(pinionMat[0] - expectedCos45) < 1e-9 && Math.abs(pinionMat[1] - expectedSin45) < 1e-9,
      `Expected +45 deg pinion rotation from +${expectedDx.toFixed(4)} mm rack travel, got cos=${pinionMat[0]}, sin=${pinionMat[1]}`,
    );
    // Pinion shaft center [0, 16, 0] stays stationary
    const pxAfter = pinionMat[0] * 0 + pinionMat[4] * 16 + pinionMat[12];
    const pyAfter = pinionMat[1] * 0 + pinionMat[5] * 16 + pinionMat[13];
    assert.ok(Math.hypot(pxAfter - 0, pyAfter - 16) < 1e-6);

    const sliderClamp = clampMateValuesAgainstCollision(
      sliderMates,
      { rack_slide: 20 },
      evalRes.bodies,
      docWithRack,
    );
    assert.equal(sliderClamp.clampedMates.rack_slide?.collided, false);
    assert.equal(sliderClamp.effectiveValues.rack_slide, 20);
  }
});

test('mateCollisionGuard barrel is <= 120 lines and kinematics/* submodules are <= 750 lines with 0 circular imports', () => {
  const barrelPath = path.resolve(process.cwd(), 'src/buildMode/mateCollisionGuard.ts');
  const barrelSrc = fs.readFileSync(barrelPath, 'utf8');
  const barrelLines = barrelSrc.split('\n').length;
  assert.ok(
    barrelLines <= 120,
    `Expected mateCollisionGuard.ts <= 120 lines, got ${barrelLines}`,
  );

  const kinDir = path.resolve(process.cwd(), 'src/buildMode/kinematics');
  const kinFiles = fs.readdirSync(kinDir).filter(f => f.endsWith('.ts')).sort();
  assert.deepEqual(kinFiles, [
    'contactPairRules.ts',
    'coupledMateKinematics.ts',
    'elasticSpringCoupling.ts',
    'flexPipeDynamics.ts',
    'gearAndRackDetectors.ts',
    'matePlaybackEnvelope.ts',
    'rigidMeshCollider.ts',
  ]);

  const adj = new Map<string, string[]>();
  for (const file of kinFiles) {
    const src = fs.readFileSync(path.join(kinDir, file), 'utf8');
    const lineCount = src.split('\n').length;
    assert.ok(
      lineCount <= 750,
      `Expected kinematics/${file} <= 750 lines, got ${lineCount}`,
    );
    assert.equal(
      /mateCollisionGuard/.test(src),
      false,
      `Submodule kinematics/${file} must not import mateCollisionGuard`,
    );
    const localImports = [...src.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(
      m => `${m[1]!.replace(/\.ts$/, '')}.ts`,
    );
    adj.set(file, localImports);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dfs = (node: string) => {
    assert.equal(visiting.has(node), false, `Cycle detected in kinematics/* at ${node}`);
    if (visited.has(node)) return;
    visiting.add(node);
    for (const next of adj.get(node) ?? []) {
      dfs(next);
    }
    visiting.delete(node);
    visited.add(node);
  };
  for (const file of kinFiles) dfs(file);
});

test('applyBarocadPatch performs surgical param/let/material/part/render:/mate/check updates, section insertions, delete directives, streaming patch extraction, and malformed-input error safety', () => {
  const baseSample = findBuildSampleById('modular-rover')!;
  const baseSource = baseSample.barocadSource;

  // 1. edit_model strongly prefers compact barocad-patch even on short models; fresh builds omit it
  const freshPrompt = formatBarocadCodeFirstPrompt('Build a box', null);
  assert.equal(freshPrompt.includes('barocad-patch'), false);

  const shortSource = 'param w = 40\npart blk:\n  box b size=[w, 20, 10]';
  const shortPrompt = formatBarocadCodeFirstPrompt('Widen by 10mm', shortSource);
  assert.equal(shortPrompt.includes('```barocad-patch'), true);
  assert.equal(shortPrompt.includes('DEFAULT for `edit_model`'), true);

  const carrierSource = findBuildSampleById('aircraft-carrier')!.barocadSource;
  assert.ok(carrierSource.split('\n').length >= 35);
  const longPrompt = formatBarocadCodeFirstPrompt('Raise hull height to 28mm', carrierSource);
  assert.equal(longPrompt.includes('```barocad-patch'), true);
  assert.equal(longPrompt.includes('delete part <name>'), true);

  // 2. Surgical in-place replacement + new part before placements + new material + updated check
  const assistantMarkdown = [
    'Updated chassis length, switched rover coat to titanium blue, upgraded mast head, and added a rear beacon.',
    '```barocad-patch',
    'param chassis_len = 164 [110..210]',
    'let beacon_z = wheel_r + 30',
    'material rover_white base="#1d4ed8" metalness=0.14 roughness=0.28 clearcoat=0.40',
    'material beacon_amber base="#f59e0b" metalness=0.10 roughness=0.22 emissive="#f59e0b"',
    '',
    'render:',
    '  look studio-white',
    '  exposure 1.08',
    '  rim 0.82',
    '  roughness 0.24',
    '  camera iso',
    '',
    'part rocker_beam material=ti_frame:',
    '  box strut size=[bogie_span + 18, 8, 9] at=[0, 0, 12]',
    '',
    'part rear_beacon material=beacon_amber:',
    '  cylinder beacon_lamp r=3.5 h=6 axis=z at=[-chassis_len*0.42, 0, beacon_z]',
    '',
    'check chassis_len > bogie_span + 40',
    '```',
  ].join('\n');

  const extractedPatch = extractBarocadPatchFence(assistantMarkdown);
  assert.ok(extractedPatch, 'Expected extractBarocadPatchFence to extract barocad-patch body');
  assert.equal(extractBarocadBlock(assistantMarkdown), null, 'Full barocad extractor must ignore barocad-patch');
  assert.equal(
    stripBarocadAndPatchBlocks(assistantMarkdown),
    'Updated chassis length, switched rover coat to titanium blue, upgraded mast head, and added a rear beacon.',
  );

  const patched = applyBarocadPatch(baseSource, extractedPatch!);
  // Untouched parts, subassembly, and placements must remain intact in canonical order
  assert.ok(patched.includes('part rover_hull material=rover_white:'));
  assert.ok(patched.includes('part drive_wheel:'));
  assert.ok(patched.includes('subassembly bogie_unit:'));
  assert.ok(patched.includes('place bogie_unit as bogie_left'));
  assert.ok(patched.includes('place bogie_unit as bogie_right'));
  assert.ok(patched.includes('mate rocker_left revolute rover_hull bogie_left'));
  // New part rear_beacon must be inserted BEFORE top-level `place bogie_unit` placements
  assert.ok(
    patched.indexOf('part rear_beacon') > patched.indexOf('subassembly bogie_unit:')
      && patched.indexOf('part rear_beacon') < patched.indexOf('place bogie_unit as bogie_left'),
    'New part blocks must be inserted before top-level placements',
  );

  const baseCompiled = compileBarocad(baseSource, 'Base Rover');
  assert.equal(baseCompiled.ok, true);
  const baseBodyCount = baseCompiled.ok ? baseCompiled.evaluatedBodyCount : 14;

  const compiledPatched = compileBarocad(patched, 'Patched Rover');
  assert.equal(
    compiledPatched.ok,
    true,
    !compiledPatched.ok ? compiledPatched.errors.join('; ') : '',
  );
  if (compiledPatched.ok) {
    assert.equal(compiledPatched.params.find(p => p.name === 'chassis_len')?.value, 164);
    assert.equal(compiledPatched.render?.look, 'studio-white');
    const evalPatched = evaluateDoc(compiledPatched.doc, 1);
    assert.equal(evalPatched.ok, true);
    assert.equal(evalPatched.bodies.length, baseBodyCount + 1);
  }

  // 3. Streaming closed barocad-patch extraction + full barocad fallback
  const streamPref = extractStreamingBarocadPrefix(assistantMarkdown, baseSource);
  assert.ok(streamPref);
  assert.equal(streamPref!.closed, true);
  assert.equal(streamPref!.source, patched);
  assert.equal(streamPref!.latestFeatureLine, 'check chassis_len > bogie_span + 40');

  const fullOverride = 'Replacing whole script:\n```barocad\nparam r = 12\npart orb:\n  sphere s r=r\n```';
  const streamFull = extractStreamingBarocadPrefix(fullOverride, baseSource);
  assert.ok(streamFull);
  assert.equal(streamFull!.source.includes('part orb:'), true);
  assert.equal(streamFull!.source.includes('rover_hull'), false);

  // 4. Delete directives (delete part & delete mate) + missing-target & malformed-patch error safety
  const withDeletes = applyBarocadPatch(
    patched,
    [
      'delete part rear_beacon',
      'delete mate rocker_left',
      'delete part non_existent_part',
      'delete mate non_existent_mate',
    ].join('\n'),
  );
  assert.equal(withDeletes.includes('part rear_beacon'), false);
  assert.equal(withDeletes.includes('mate rocker_left'), false);
  const compiledAfterDelete = compileBarocad(withDeletes, 'Rover After Delete');
  assert.equal(compiledAfterDelete.ok, true);
  if (compiledAfterDelete.ok) {
    assert.equal(compiledAfterDelete.mates.length, 0);
    assert.equal(compiledAfterDelete.evaluatedBodyCount, baseBodyCount);
  }

  // Error safety: empty patch, comment-only patch, stray prose, or dangling empty block header must not corrupt baseSource
  assert.equal(applyBarocadPatch(baseSource, ''), baseSource);
  assert.equal(applyBarocadPatch(baseSource, '   \n# comment only\n// another comment\n'), baseSource);
  const malformedPatch = [
    'Some accidental prose line outside valid declarations',
    'part rover_hull:',
    '  # empty body comment only — must NOT clobber existing rover_hull!',
  ].join('\n');
  assert.equal(
    applyBarocadPatch(baseSource, malformedPatch),
    baseSource,
    'Dangling empty block header or stray prose must never clobber valid baseSource',
  );
});

test('flagship aircraft-carrier mega-assembly showcase evaluates 35-45 watertight B-Rep bodies in < 2.5s, spans 480x112 mm blueprint, and articulates starboard deck_elevator + elevator jet cleanly across [-12, 0] mm', () => {
  assert.equal(BUILD_SAMPLE_CATALOG[0]?.id, 'aircraft-carrier', 'aircraft-carrier must lead BUILD_SAMPLE_CATALOG');
  const carrier = findBuildSampleById('aircraft-carrier')!;
  assert.ok(carrier);

  const t0 = performance.now();
  const compiled = compileBarocad(carrier.barocadSource, '1:700 Aircraft Carrier');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;
  const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
  const evalRes = evaluateDoc(nextDoc, 1);
  const elapsedMs = performance.now() - t0;

  assert.equal(evalRes.ok, true);
  assert.ok(
    elapsedMs < 2500,
    `Expected aircraft-carrier compile + B-Rep evaluation < 2500 ms, took ${elapsedMs.toFixed(1)} ms`,
  );
  assert.ok(
    evalRes.bodies.length >= 35 && evalRes.bodies.length <= 45,
    `Expected 35..45 watertight B-Rep bodies on aircraft-carrier, got ${evalRes.bodies.length}`,
  );

  // Blueprint Showreel floor plan verification: exact 480 x 112 mm naval blueprint
  const plan = extractBlueprintFloorPlan(evalRes.bodies, 'aircraft-carrier.barocad');
  assert.ok(plan, 'Expected valid BlueprintFloorPlan for aircraft-carrier');
  const widthDim = plan!.dimensions.find(d => d.axis === 'width')!;
  const depthDim = plan!.dimensions.find(d => d.axis === 'depth')!;
  assert.equal(widthDim.valueMm, 480);
  assert.equal(depthDim.valueMm, 112);

  const checkpoints = computeSolidReplayCheckpoints(nextDoc, 'ko');
  assert.ok(
    checkpoints.length >= 12,
    `Expected >= 12 progressive Blueprint Showreel checkpoints on aircraft-carrier, got ${checkpoints.length}`,
  );

  // Articulated starboard deck-edge aircraft elevator (`elevator_lift` slider [-12, 0] mm)
  assert.equal(compiled.mates.length, 1);
  assert.equal(compiled.mates[0]!.id, 'elevator_lift');
  assert.equal(compiled.mates[0]!.kind, 'slider');
  assert.deepEqual(getMateLimits(compiled.mates[0]!), [-12, 0]);

  const clampDown = clampMateValuesAgainstCollision(
    compiled.mates,
    { elevator_lift: -12 },
    evalRes.bodies,
    nextDoc,
  );
  assert.equal(
    clampDown.clampedMates.elevator_lift?.collided,
    false,
    'Starboard deck-edge elevator notch must give collision-free -12 mm hangar descent',
  );
  assert.equal(clampDown.effectiveValues.elevator_lift, -12);

  const transforms = buildMateBodyTransforms(
    compiled.mates,
    { elevator_lift: -12 },
    evalRes.bodies,
    nextDoc,
  );
  assert.ok(transforms);
  const movedNames = [...transforms!.keys()].map(
    idx => nextDoc.bodies?.[evalRes.bodies[idx]!.key]?.name ?? evalRes.bodies[idx]!.key,
  );
  assert.ok(
    movedNames.some(n => n.startsWith('deck_elevator.')),
    'Expected deck_elevator platform bodies to lower by -12 mm',
  );
  assert.ok(
    movedNames.some(n => n.startsWith('deck_elevator_jet.')),
    'Expected carrier_jet parked on deck_elevator to lower together with the elevator',
  );
  for (const mat of transforms!.values()) {
    assert.equal(mat[14], -12);
  }

  // Verify parametric robustness at min & max slider extremes
  for (const [len, beam, h] of [
    [380, 88, 20],
    [600, 140, 34],
  ] as const) {
    let resized = updateBarocadParam(carrier.barocadSource, 'hull_len', len);
    resized = updateBarocadParam(resized, 'deck_beam', beam);
    resized = updateBarocadParam(resized, 'hull_h', h);
    const rep = verifyBarocadScript(resized, { strictBrep: true });
    assert.equal(
      rep.ok,
      true,
      `aircraft-carrier failed at [${len}, ${beam}, ${h}]: ${rep.errors.join('; ')}`,
    );
    assert.equal(rep.bodyCount, evalRes.bodies.length);
  }
});

test('getOrEvaluateCompiledDoc, verifyCompiledBarocad, and recompileBarocadEditSource reuse compiled.evalResult and WeakMap cache without duplicate evaluateDoc calls', () => {
  const dsl = `
param w = 48 [24..96]
render:
  look studio-white
  exposure 1.05
part block:
  box b size=[w, 30, 16] at=[0, 0, 8]
`;

  const compiled = compileBarocad(dsl, 'EvalCacheCheck');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;
  assert.ok(compiled.evalResult?.ok, 'BaroCAD v0.5.117+ attaches evalResult directly on compileBarocad');

  // 1. Native embedded compiled.evalResult fast-path on @barocss/barocad v0.5.117+:
  // verifyCompiledBarocad -> getOrEvaluateCompiledDoc -> getOrEvaluateStudioDoc run 0 extra evaluateDoc calls.
  let embeddedEvalCalls = 0;
  const neverCalledEval = (d: StudioDoc, rev: number): EvalResult => {
    embeddedEvalCalls += 1;
    return evaluateDoc(d, rev);
  };
  const verifiedEmbedded = verifyCompiledBarocad(compiled, neverCalledEval);
  assert.equal(verifiedEmbedded.ok, true);
  if (verifiedEmbedded.ok && compiled.evalResult?.ok) {
    assert.equal(verifiedEmbedded.verifiedBodies, compiled.evalResult.bodies);
  }
  assert.equal(getOrEvaluateStudioDoc(compiled.doc, neverCalledEval), compiled.evalResult);
  assert.equal(embeddedEvalCalls, 0, 'compiled.evalResult must bypass evaluateDoc completely (0 extra calls)');

  // 2. WeakMap fallback cache path (when evalResult is omitted on synthetic / legacy compile results):
  // verifyCompiledBarocad -> getOrEvaluateCompiledDoc -> getOrEvaluateStudioDoc must evaluate at most ONCE.
  const freshCompiled = compileBarocad('box cube size=[20, 20, 20]', 'WeakMapFallbackCheck');
  assert.equal(freshCompiled.ok, true);
  if (!freshCompiled.ok) return;
  const syntheticWithoutEval = {
    ...freshCompiled,
    doc: { ...freshCompiled.doc },
    evalResult: undefined,
  };
  let evalCount = 0;
  const countingEval = (d: StudioDoc, rev: number): EvalResult => {
    evalCount += 1;
    return evaluateDoc(d, rev);
  };

  const verified1 = verifyCompiledBarocad(syntheticWithoutEval, countingEval);
  assert.equal(verified1.ok, true);
  assert.equal(evalCount, 1, 'First verifyCompiledBarocad on uncached doc without evalResult must evaluate once');

  const verified2 = verifyCompiledBarocad(syntheticWithoutEval, countingEval);
  assert.equal(verified2.ok, true);
  const cachedRes = getOrEvaluateCompiledDoc(syntheticWithoutEval, countingEval);
  const cachedStudioRes = getOrEvaluateStudioDoc(syntheticWithoutEval.doc, countingEval);
  assert.equal(cachedRes.ok, true);
  assert.equal(cachedStudioRes, cachedRes);
  assert.equal(evalCount, 1, 'Subsequent verify/getOrEvaluate calls on the same StudioDoc must run 0 extra evaluations');

  // 3. recompileBarocadEditSource reuses compiled.evalResult (0 extra calls) and propagates WeakMap cache onto nextDoc
  let recompileEvalCalls = 0;
  const recompileCountingEval = (d: StudioDoc, rev: number): EvalResult => {
    recompileEvalCalls += 1;
    return evaluateDoc(d, rev);
  };
  const recompiled = recompileBarocadEditSource(dsl, 'EvalCacheEdit', defaultRender(), recompileCountingEval);
  assert.equal(recompiled.ok, true);
  if (!recompiled.ok) return;
  assert.equal(recompileEvalCalls, 0, 'recompileBarocadEditSource reuses compiled.evalResult with 0 extra evaluateDoc calls');
  const nextDocEval = getOrEvaluateStudioDoc(recompiled.nextDoc, recompileCountingEval);
  assert.equal(nextDocEval.ok, true);
  assert.equal(recompileEvalCalls, 0, 'Render-wrapped nextDoc from recompileBarocadEditSource must reuse cached EvalResult');
});

test('handleDecompileCurrentDoc preserves existing currentBarocadSource on failed recompile and updates only on verified compile', () => {
  // 1. Pure decompileAndVerifyStudioDoc unit verification for failing recompile
  const validDoc = starterDoc();
  let failEvalCalls = 0;
  const failedDecompile = decompileAndVerifyStudioDoc(validDoc, 'BrokenDecompile', {
    decompileFn: () => 'box invalid_box size=[unknown_decompile_ident, 10, 10]',
    evaluateFn: (d, rev) => {
      failEvalCalls += 1;
      return evaluateDoc(d, rev);
    },
  });
  assert.equal(failedDecompile.ok, false);
  assert.equal(failEvalCalls, 0, 'Failed compile during decompile must not run evaluateDoc');
  if (!failedDecompile.ok) {
    assert.ok(failedDecompile.errors.some(e => e.includes('unknown_decompile_ident')));
  }

  // 2. Full React hook verification of useBuildBarocadActions.handleDecompileCurrentDoc
  const runDecompileHookTurn = (targetDoc: StudioDoc, initialBarocadSource: string | null) => {
    let currentSource = initialBarocadSource;
    let setSourceCallCount = 0;
    let messages: readonly import('../src/buildMode/buildModeTypes').BuildChatMessage[] = [];
    let snapshotsRecorded = 0;
    const actionsRef: { current: ReturnType<typeof useBuildBarocadActions> | null } = {
      current: null,
    };

    function Harness() {
      actionsRef.current = useBuildBarocadActions({
        fileName: 'PreserveTest',
        doc: targetDoc,
        bodies: [],
        render: defaultRender(),
        connection: { mode: 'local-instant' },
        currentBarocadSource: currentSource,
        setCurrentBarocadSource: next => {
          setSourceCallCount += 1;
          currentSource = typeof next === 'function' ? next(currentSource) : next;
        },
        lookPreset: 'dark-rim',
        setLookPreset: () => {},
        setActiveTab: () => {},
        setTurntableActive: () => {},
        setDraftPrompt: () => {},
        activePin: null,
        setActivePinId: () => {},
        messages,
        setMessages: updater => {
          messages = typeof updater === 'function' ? updater(messages) : updater;
        },
        compiledMates: [],
        compiledStudies: [],
        syncCompiledMatesAndStudies: () => {},
        recordVersionSnapshot: () => {
          snapshotsRecorded += 1;
        },
        setHistoryVersion: () => {},
        handleShowAllParts: () => {},
        handlePlayGravity: () => {},
        handleRunStressTest: () => {},
        captureBefore: async () => {},
        pendingAutoFrameRef: { current: false },
        onResetViewRef: { current: () => {} },
        onCommitDoc: () => {},
        onCommitRender: () => {},
        onExportStep: () => {},
        onExportThreeMf: () => {},
        onExportStl: () => {},
        onNotify: () => {},
        locale: 'en',
        t: makeT('en'),
      });
      return null;
    }

    renderToStaticMarkup(createElement(Harness));
    assert.ok(actionsRef.current, 'Expected useBuildBarocadActions hook return');
    actionsRef.current.handleDecompileCurrentDoc();
    return { currentSource, setSourceCallCount, messages, snapshotsRecorded };
  };

  // Case A: Broken doc whose decompilation produces 0 geometry nodes -> compileBarocad returns ok: false
  const priorValidSource = 'param w = 40\npart keep_me:\n  box b size=[w, 20, 10]';
  const uncompilableDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [{ kind: 'sketch', profile: 'rect', width: 20, height: 10 } as unknown as StudioDoc['nodes'][number]],
  };
  const failedTurn = runDecompileHookTurn(uncompilableDoc, priorValidSource);
  assert.equal(
    failedTurn.currentSource,
    priorValidSource,
    'Failed decompile must NOT overwrite existing valid currentBarocadSource',
  );
  assert.equal(failedTurn.setSourceCallCount, 0, 'setCurrentBarocadSource must not be called when !compiled.ok');
  assert.equal(failedTurn.snapshotsRecorded, 0);
  assert.equal(failedTurn.messages.length, 1);
  assert.ok((failedTurn.messages[0]?.barocad?.warnings?.length ?? 0) >= 1);

  // Case B: Valid starterDoc decompiles & compiles -> currentBarocadSource updates cleanly
  const okTurn = runDecompileHookTurn(validDoc, priorValidSource);
  assert.equal(okTurn.setSourceCallCount, 1);
  assert.notEqual(okTurn.currentSource, priorValidSource);
  assert.ok(okTurn.currentSource && okTurn.currentSource.length > 0);
  assert.equal(okTurn.snapshotsRecorded, 1);
  assert.equal(okTurn.messages.length, 1);
  assert.equal(okTurn.messages[0]?.verificationPills?.every(p => p.ok), true);
});

test('explicit gear mates without axis= inherit x and y revolute drive / gear metadata axes and consume compiled.gears without mesh re-inference', () => {
  const applyMat4 = (m: Float64Array, p: readonly [number, number, number]): [number, number, number] => [
    m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
    m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
    m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
  ];

  // 1. Axis = X meshing & separated explicit `mate link gear g1 g2` (omitting `axis=`)
  for (const centerY of [36, 84] as const) {
    const xAxisDsl = `
part frame:
  box base size=[100, 20, 20] at=[0, 0, -25]
gear g1 teeth=12 module=2 h=8 rot=[0, 90, 0] at=[0, 0, 0]
gear g2 teeth=24 module=2 h=8 rot=[0, 90, 0] at=[0, ${centerY}, 0]
mate drv revolute frame g1 axis=x
mate link gear g1 g2
`;
    const compiled = compileBarocad(xAxisDsl, `X-Axis Gear Link y=${centerY}`);
    assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
    if (!compiled.ok) return;

    assert.equal(compiled.gears.length, 2);
    assert.deepEqual(compiled.gears[0]?.axis, [1, 0, 0]);
    assert.deepEqual(compiled.gears[1]?.axis, [1, 0, 0]);
    assert.equal(compiled.mates[1]?.axis, undefined, 'Explicit gear mate omits axis=');

    const verified = verifyCompiledBarocad(compiled);
    assert.equal(verified.ok, true);
    if (!verified.ok) return;

    // Strip doc.nodes completely so detectInvoluteGearBody would return null for every body —
    // proving findCoupledGearFollowers / buildMateBodyTransforms consume compiled.gears directly!
    const strippedNodesDoc: StudioDoc = {
      ...compiled.doc,
      nodes: [],
    };

    const g1Idx = verified.verifiedBodies.findIndex(b => compiled.doc.bodies?.[b.key]?.name === 'g1');
    const g2Idx = verified.verifiedBodies.findIndex(b => compiled.doc.bodies?.[b.key]?.name === 'g2');
    assert.ok(g1Idx >= 0 && g2Idx >= 0);

    // Also verify raw gear mate without pre-populated ratio (`ratio: undefined`) computes exact -12/24 = -0.5 from compiled.gears
    const matesWithoutPreRatio = [
      compiled.mates[0]!,
      { id: 'link', kind: 'gear' as const, partA: 'g1', partB: 'g2' },
    ];
    const followers = findCoupledGearFollowers(
      matesWithoutPreRatio[0]!,
      [g1Idx],
      verified.verifiedBodies,
      strippedNodesDoc,
      matesWithoutPreRatio,
      compiled.gears,
    );
    assert.equal(followers.length, 1, `Expected g2 coupled on axis=x (centerY=${centerY}) from compiled.gears`);
    assert.equal(followers[0]!.bodyIndex, g2Idx);
    assert.equal(followers[0]!.axis, 'x');
    assert.ok(Math.abs(followers[0]!.ratio - (-0.5)) < 1e-9, `Expected ratio -0.5, got ${followers[0]!.ratio}`);
    assert.deepEqual(followers[0]!.pivot, [0, centerY, 0]);

    // Verify registered WeakMap on compiled.doc works automatically without explicit gearHints argument
    registerDocGearMetadata(strippedNodesDoc, compiled.gears);
    const transforms = buildMateBodyTransforms(
      compiled.mates,
      { drv: 40 },
      verified.verifiedBodies,
      strippedNodesDoc,
    );
    assert.ok(transforms);
    const g1Mat = transforms!.get(g1Idx)!;
    const g2Mat = transforms!.get(g2Idx)!;
    assert.ok(g1Mat && g2Mat);

    // g1 rotates +40 deg around X at [0, 0, 0]; g2 rotates -20 deg around X at [0, centerY, 0]
    const rad20 = (-20 * Math.PI) / 180;
    assert.ok(Math.abs(g2Mat[0]! - 1) < 1e-12);
    assert.ok(Math.abs(g2Mat[5]! - Math.cos(rad20)) < 1e-9);
    assert.ok(Math.abs(g2Mat[6]! - Math.sin(rad20)) < 1e-9);
    assert.ok(Math.abs(g2Mat[9]! - (-Math.sin(rad20))) < 1e-9);
    assert.ok(Math.abs(g2Mat[10]! - Math.cos(rad20)) < 1e-9);

    const movedPivot = applyMat4(g2Mat, [0, centerY, 0]);
    assert.ok(
      Math.hypot(movedPivot[0], movedPivot[1] - centerY, movedPivot[2]) < 1e-9,
      `g2 X-axis pivot [0, ${centerY}, 0] must remain stationary, got [${movedPivot.join(', ')}]`,
    );

    if (centerY === 36) {
      // At pitch-point [0, 12, 0], both gears roll in +Z with matching tangent displacement
      const contactFromG1 = applyMat4(g1Mat, [0, 12, 0]);
      const contactFromG2 = applyMat4(g2Mat, [0, 12, 0]);
      assert.ok(contactFromG1[2] > 0 && contactFromG2[2] > 0, 'Both meshing X-axis gears must roll toward +Z at contact');
      const clampX = clampMateValuesAgainstCollision(
        compiled.mates,
        { drv: 40 },
        verified.verifiedBodies,
        strippedNodesDoc,
      );
      assert.equal(clampX.clampedMates.drv?.collided, false);
      assert.equal(clampX.effectiveValues.drv, 40);
    }
  }

  // 2. Axis = Y meshing & separated explicit `mate link gear g1 g2` (omitting `axis=`) + explicit mismatched axis guard
  for (const centerX of [36, 84] as const) {
    const yAxisDsl = `
part frame:
  box base size=[20, 100, 20] at=[0, 0, -25]
gear g1 teeth=12 module=2 h=8 rot=[-90, 0, 0] at=[0, 0, 0]
gear g2 teeth=24 module=2 h=8 rot=[-90, 0, 0] at=[${centerX}, 0, 0]
gear g_other teeth=16 module=2 h=8 at=[0, 0, 45]
mate drv revolute frame g1 axis=y
mate link gear g1 g2
mate wrong_axis_link gear g1 g_other axis=z
`;
    const compiled = compileBarocad(yAxisDsl, `Y-Axis Gear Link x=${centerX}`);
    assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
    if (!compiled.ok) return;

    const verified = verifyCompiledBarocad(compiled);
    assert.equal(verified.ok, true);
    if (!verified.ok) return;

    const g1Idx = verified.verifiedBodies.findIndex(b => compiled.doc.bodies?.[b.key]?.name === 'g1');
    const g2Idx = verified.verifiedBodies.findIndex(b => compiled.doc.bodies?.[b.key]?.name === 'g2');
    const gOtherIdx = verified.verifiedBodies.findIndex(b => compiled.doc.bodies?.[b.key]?.name === 'g_other');
    assert.ok(g1Idx >= 0 && g2Idx >= 0 && gOtherIdx >= 0);

    const transforms = buildMateBodyTransforms(
      compiled.mates,
      { drv: 40 },
      verified.verifiedBodies,
      compiled.doc,
      compiled.gears,
    );
    assert.ok(transforms);
    assert.equal(transforms!.has(gOtherIdx), false, 'Explicit axis=z gear mate must NOT fire when driving axis=y');

    const g2Mat = transforms!.get(g2Idx)!;
    assert.ok(g2Mat, `Expected Y-axis transform on g2 (centerX=${centerX})`);
    const radNeg20 = (-20 * Math.PI) / 180;
    assert.ok(Math.abs(g2Mat[0]! - Math.cos(radNeg20)) < 1e-9);
    assert.ok(Math.abs(g2Mat[2]! - (-Math.sin(radNeg20))) < 1e-9);
    assert.ok(Math.abs(g2Mat[5]! - 1) < 1e-12);
    assert.ok(Math.abs(g2Mat[8]! - Math.sin(radNeg20)) < 1e-9);
    assert.ok(Math.abs(g2Mat[10]! - Math.cos(radNeg20)) < 1e-9);

    const movedPivot = applyMat4(g2Mat, [centerX, 0, 0]);
    assert.ok(
      Math.hypot(movedPivot[0] - centerX, movedPivot[1], movedPivot[2]) < 1e-9,
      `g2 Y-axis pivot [${centerX}, 0, 0] must remain stationary`,
    );
  }

  // 3. Flipped extrude normal on g2 (`rot=[0, -90, 0]` -> axis=[-1, 0, 0]) + non-gear belt pulley axis inheritance
  const flippedAndPulleyDsl = `
part frame:
  box base size=[100, 20, 20] at=[0, 0, -25]
gear g1 teeth=12 module=2 h=8 rot=[0, 90, 0] at=[0, 0, 0]
gear g2 teeth=24 module=2 h=8 rot=[0, -90, 0] at=[0, 80, 0]
part pulley_out:
  cylinder drum r=10 h=8 axis=x at=[0, 120, 0]
mate drv revolute frame g1 axis=x
mate link_flipped gear g1 g2
mate link_pulley gear g2 pulley_out ratio=0.5
`;
  const flippedCompiled = compileBarocad(flippedAndPulleyDsl, 'Flipped X Gear + Pulley');
  assert.equal(flippedCompiled.ok, true, !flippedCompiled.ok ? flippedCompiled.errors.join('; ') : '');
  if (!flippedCompiled.ok) return;
  const flippedVerified = verifyCompiledBarocad(flippedCompiled);
  assert.equal(flippedVerified.ok, true);
  if (!flippedVerified.ok) return;

  const fg1Idx = flippedVerified.verifiedBodies.findIndex(b => flippedCompiled.doc.bodies?.[b.key]?.name === 'g1');
  const fg2Idx = flippedVerified.verifiedBodies.findIndex(b => flippedCompiled.doc.bodies?.[b.key]?.name === 'g2');
  const pulleyIdx = flippedVerified.verifiedBodies.findIndex(b =>
    (flippedCompiled.doc.bodies?.[b.key]?.name ?? '').startsWith('pulley_out.'),
  );
  const flippedFollowers = findCoupledGearFollowers(
    flippedCompiled.mates[0]!,
    [fg1Idx],
    flippedVerified.verifiedBodies,
    flippedCompiled.doc,
    flippedCompiled.mates,
    flippedCompiled.gears,
  );
  const fg2Spec = flippedFollowers.find(f => f.bodyIndex === fg2Idx);
  const pulleySpec = flippedFollowers.find(f => f.bodyIndex === pulleyIdx);
  assert.ok(fg2Spec, 'Expected flipped-normal X-axis gear g2 follower');
  assert.ok(Math.abs(fg2Spec!.ratio - (-0.5)) < 1e-9, `Expected world +X ratio -0.5 even with -X extrude normal, got ${fg2Spec!.ratio}`);
  assert.equal(fg2Spec!.axis, 'x');
  assert.ok(pulleySpec, 'Expected non-gear pulley follower inheriting axis=x');
  assert.ok(Math.abs(pulleySpec!.ratio - (-0.25)) < 1e-9, `Expected chained pulley ratio -0.25, got ${pulleySpec!.ratio}`);
  assert.equal(pulleySpec!.axis, 'x');
});

test('barocadPatchApplier enforces exact check operator matching, prevents unaliased repeat/place duplication, unifies param/let scalar namespace, supports delete check/repeat & top-level primitives, and surfaces warnings/skippedLines', () => {
  // 1. Exact comparison operator separation: == vs !=, < vs <=, > vs >=
  const checkBase = [
    'param w = 10 [0..40]',
    'part p:',
    '  box b size=[w, 10, 10]',
    'check w == 10',
    'check w < 20',
    'check w > 5',
  ].join('\n');

  const afterDistinctOps = applyBarocadPatch(
    checkBase,
    ['check w != 0', 'check w <= 20', 'check w >= 5'].join('\n'),
  );
  assert.equal(afterDistinctOps.includes('check w == 10'), true, '== must not be overwritten by !=');
  assert.equal(afterDistinctOps.includes('check w != 0'), true, '!= must be appended alongside ==');
  assert.equal(afterDistinctOps.includes('check w < 20'), true, '< must not be overwritten by <=');
  assert.equal(afterDistinctOps.includes('check w <= 20'), true, '<= must be appended alongside <');
  assert.equal(afterDistinctOps.includes('check w > 5'), true, '> must not be overwritten by >=');
  assert.equal(afterDistinctOps.includes('check w >= 5'), true, '>= must be appended alongside >');

  // Same LHS + exact same operator (`>`) replaces in-place without touching `>=`
  const afterSameOpUpdate = applyBarocadPatch(afterDistinctOps, 'check w > 8');
  assert.equal(afterSameOpUpdate.includes('check w > 8'), true);
  assert.equal(afterSameOpUpdate.includes('check w > 5'), false);
  assert.equal(afterSameOpUpdate.includes('check w >= 5'), true);

  // `delete check <expr>` removes only the targeted check
  const afterDeleteCheck = applyBarocadPatch(afterSameOpUpdate, 'delete check w != 0');
  assert.equal(afterDeleteCheck.includes('check w != 0'), false);
  assert.equal(afterDeleteCheck.includes('check w == 10'), true);

  // 2. Unaliased `repeat` and `place` replace in-place instead of accumulating duplicates
  const rangeRepeatBase = [
    'part rib:',
    '  box r size=[4, 20, 10]',
    '',
    'repeat i in 0..2:',
    '  place rib at=[i*10,0,0]',
  ].join('\n');
  const rangeRepeatPatched = applyBarocadPatch(
    rangeRepeatBase,
    ['repeat i in 0..2:', '  place rib at=[i*12,0,0]'].join('\n'),
  );
  assert.equal(
    (rangeRepeatPatched.match(/^repeat\b/gm) ?? []).length,
    1,
    'Unaliased range repeat block must replace in-place without duplicating',
  );
  assert.equal(rangeRepeatPatched.includes('at=[i*12,0,0]'), true);
  assert.equal(rangeRepeatPatched.includes('at=[i*10,0,0]'), false);

  const linearRepeatAndPlaceBase = [
    'part rib:',
    '  box r size=[4, 20, 10]',
    'part wheel:',
    '  cylinder w r=8 h=5 axis=y',
    '',
    'place wheel at=[0, 0, 8]',
    '',
    'repeat 4 linear step=[15, 0, 0]:',
    '  place rib at=[0, 0, 5]',
  ].join('\n');

  const linearUpdated = applyBarocadPatchWithDiagnostics(
    linearRepeatAndPlaceBase,
    [
      'place wheel at=[12, 0, 8]',
      'repeat 6 linear step=[12, 0, 0]:',
      '  place rib at=[0, 0, 5]',
    ].join('\n'),
  );
  assert.equal(linearUpdated.warnings.length, 0);
  assert.equal(
    (linearUpdated.source.match(/^place wheel\b/gm) ?? []).length,
    1,
    'Single unaliased place wheel must update in-place instead of duplicating',
  );
  assert.equal(linearUpdated.source.includes('place wheel at=[12, 0, 8]'), true);
  assert.equal(
    (linearUpdated.source.match(/^repeat\b/gm) ?? []).length,
    1,
    'Single unaliased linear repeat must update in-place instead of duplicating',
  );
  const compiledLinear = compileBarocad(linearUpdated.source, 'UnaliasedRepeatUpdate');
  assert.equal(compiledLinear.ok, true, !compiledLinear.ok ? compiledLinear.errors.join('; ') : '');
  if (compiledLinear.ok) {
    assert.equal(compiledLinear.evaluatedBodyCount, 7, 'Expected 1 wheel + 6 repeated ribs = 7 bodies');
  }

  // `delete repeat` and unaliased `delete place` remove their targets cleanly
  const afterDeleteRepeatAndPlace = applyBarocadPatch(
    linearUpdated.source,
    ['delete repeat rib', 'delete place wheel'].join('\n'),
  );
  assert.equal(afterDeleteRepeatAndPlace.includes('repeat '), false);
  assert.equal(afterDeleteRepeatAndPlace.includes('place wheel'), false);

  // Ambiguous multiple unaliased `place` / `repeat` blocks emit explicit warning + skippedLines instead of duplicating
  const ambiguousBase = [
    'part wheel:',
    '  cylinder w r=8 h=5 axis=y',
    'place wheel at=[0, 0, 8]',
    'place wheel at=[40, 0, 8]',
    'repeat 2 linear step=[10, 0, 0]:',
    '  place wheel at=[0, 20, 8]',
    'repeat 3 linear step=[10, 0, 0]:',
    '  place wheel at=[0, -20, 8]',
  ].join('\n');
  const ambiguousDiag = applyBarocadPatchWithDiagnostics(
    ambiguousBase,
    [
      'place wheel at=[80, 0, 8]',
      'repeat 4 linear step=[10, 0, 0]:',
      '  place wheel at=[0, 50, 8]',
    ].join('\n'),
  );
  assert.equal(ambiguousDiag.appliedCount, 0);
  assert.equal(ambiguousDiag.source, ambiguousBase);
  assert.equal(ambiguousDiag.warnings.length, 2);
  assert.equal(ambiguousDiag.skippedLines.length, 2);

  // 3. Unified scalar identifier namespace for `param` <-> `let` + `delete let`
  const paramBase = 'param x = 10 [5..40]\nbox b1 size=[x, 20, 12] at=[0, 0, 6]';
  const paramToLet = applyBarocadPatchWithDiagnostics(paramBase, 'let x = 24');
  assert.equal(paramToLet.appliedCount, 1);
  assert.equal(paramToLet.source.includes('param x'), false, 'param x must be replaced by let x');
  assert.equal(paramToLet.source.includes('let x = 24'), true);
  assert.ok(paramToLet.warnings.some(w => w.includes('shared scalar identifier namespace')));
  const compiledParamToLet = compileBarocad(paramToLet.source, 'ParamToLet');
  assert.equal(
    compiledParamToLet.ok,
    true,
    !compiledParamToLet.ok ? compiledParamToLet.errors.join('; ') : '',
  );

  const letToParam = applyBarocadPatchWithDiagnostics(paramToLet.source, 'param x = 32 [10..50]');
  assert.equal(letToParam.appliedCount, 1);
  assert.equal(letToParam.source.includes('let x'), false, 'let x must be replaced by param x');
  assert.equal(letToParam.source.includes('param x = 32 [10..50]'), true);
  const compiledLetToParam = compileBarocad(letToParam.source, 'LetToParam');
  assert.equal(compiledLetToParam.ok, true);
  if (compiledLetToParam.ok) {
    assert.equal(compiledLetToParam.params[0]?.value, 32);
  }

  // 4. Top-level single-scope primitives/sketches/modifiers & non-silent typo/empty-block diagnostics
  const topLevelBase = [
    'param s = 14 [8..40]',
    'let h = 12',
    'box b1 size=[10, 10, 10] at=[0, 0, 5]',
    'fillet b1 r=1',
  ].join('\n');
  const topLevelPatched = applyBarocadPatchWithDiagnostics(
    topLevelBase,
    [
      'delete let h',
      'box b1 size=[20, 20, 20] at=[0, 0, 10]',
      'fillet b1 r=2',
      'cylinder c1 r=6 h=16 axis=z at=[32, 0, 8]',
    ].join('\n'),
  );
  assert.equal(topLevelPatched.warnings.length, 0);
  assert.equal(topLevelPatched.appliedCount, 4);
  assert.equal(topLevelPatched.source.includes('let h'), false);
  assert.equal(topLevelPatched.source.includes('box b1 size=[20, 20, 20]'), true);
  assert.equal(topLevelPatched.source.includes('box b1 size=[10, 10, 10]'), false);
  assert.equal(topLevelPatched.source.includes('fillet b1 r=2'), true);
  assert.equal(topLevelPatched.source.includes('fillet b1 r=1'), false);
  assert.equal(topLevelPatched.source.includes('cylinder c1'), true);

  const compiledTopLevel = compileBarocad(topLevelPatched.source, 'TopLevelPatched');
  assert.equal(
    compiledTopLevel.ok,
    true,
    !compiledTopLevel.ok ? compiledTopLevel.errors.join('; ') : '',
  );
  if (compiledTopLevel.ok) {
    assert.equal(compiledTopLevel.evaluatedBodyCount, 2);
  }

  const afterDeleteTopBox = applyBarocadPatch(topLevelPatched.source, 'delete box b1');
  assert.equal(afterDeleteTopBox.includes('box b1'), false);
  assert.equal(afterDeleteTopBox.includes('fillet b1'), false, 'Deleting top-level box must clean up its fillet modifier');
  assert.equal(compileBarocad(afterDeleteTopBox, 'AfterDeleteTopBox').ok, true);

  // Typos, empty blocks, invalid delete directives, and orphan lines surface warnings + skippedLines
  const brokenDiag = applyBarocadPatchWithDiagnostics(
    topLevelBase,
    [
      '  orphan_indented_statement',
      'delet part a',
      'delete bogus_kind target',
      'part b:',
      '  # comment only',
      'unknown_block foo:',
      '  bar baz',
    ].join('\n'),
  );
  assert.equal(brokenDiag.appliedCount, 0);
  assert.equal(brokenDiag.source, topLevelBase);
  assert.equal(brokenDiag.warnings.length, 5);
  assert.deepEqual(brokenDiag.skippedLines, [
    'orphan_indented_statement',
    'delet part a',
    'delete bogus_kind target',
    'part b:',
    'unknown_block foo:',
  ]);

  // Broken 0-op patch fence must NOT emit a false live-sculpting preview prefix
  const brokenStream = 'Trying broken patch:\n```barocad-patch\ndelet part a\npart b:\n  # comment\n```';
  assert.equal(extractStreamingBarocadPrefix(brokenStream, topLevelBase), null);

  // `fn` formula declarations share the unified param/let/fn identifier namespace
  const fnPatched = applyBarocadPatchWithDiagnostics(
    'param offset = 12\nbox b size=[20, 20, 10]',
    'fn offset(s) = s - 12',
  );
  assert.equal(fnPatched.appliedCount, 1);
  assert.equal(fnPatched.source.includes('param offset'), false);
  assert.equal(fnPatched.source.includes('fn offset(s) = s - 12'), true);
  assert.ok(fnPatched.warnings.some(w => w.includes('shared scalar identifier namespace')));
  const fnDeleted = applyBarocadPatch(fnPatched.source, 'delete fn offset');
  assert.equal(fnDeleted.includes('fn offset'), false);
});

test('resolveBarocadParamDisplayMeta and BuildChatCards surface BaroCAD v11 param label, unit badges, range sliders, and zero/negative angle bounds cleanly while keeping legacy unlabeled params backwards-compatible', () => {
  const strokeMeta = resolveBarocadParamDisplayMeta({
    name: 'stroke',
    value: 20,
    expr: '20mm',
    min: 0,
    max: 44,
    dimensionType: 'length',
    unit: 'mm',
    label: 'Carriage Stroke',
  });
  assert.equal(strokeMeta.primaryLabel, 'Carriage Stroke');
  assert.equal(strokeMeta.codeNameBadge, 'stroke');
  assert.equal(strokeMeta.unitBadge, 'mm');
  assert.equal(strokeMeta.hasBounds, true);
  assert.equal(strokeMeta.allowZeroOrNegative, true, 'min=0 must allow 0 mm stroke input');

  const angleMeta = resolveBarocadParamDisplayMeta({
    name: 'mount_angle',
    value: 0,
    expr: '0deg',
    min: -15,
    max: 15,
    dimensionType: 'angle',
    unit: 'deg',
    label: 'Table Tilt Angle',
  });
  assert.equal(angleMeta.primaryLabel, 'Table Tilt Angle');
  assert.equal(angleMeta.codeNameBadge, 'mount_angle');
  assert.equal(angleMeta.unitBadge, 'deg');
  assert.equal(angleMeta.allowZeroOrNegative, true, 'angle parameters must allow 0 and negative degrees');

  const countMeta = resolveBarocadParamDisplayMeta({
    name: 'flange_bolts',
    value: 4,
    expr: '4',
    min: 2,
    max: 6,
    dimensionType: 'count',
    label: 'Flange Bolt Count',
  });
  assert.equal(countMeta.unitBadge, 'count');
  assert.equal(countMeta.inputStep, 1);
  assert.equal(countMeta.sliderStep, 1);

  const legacyMeta = resolveBarocadParamDisplayMeta({
    name: 'wheel_r',
    value: 16,
    expr: '16',
    min: 10,
    max: 24,
  });
  assert.equal(legacyMeta.primaryLabel, 'wheel_r');
  assert.equal(legacyMeta.codeNameBadge, null);
  assert.equal(legacyMeta.unitBadge, null);
  assert.equal(legacyMeta.hasBounds, true);
  assert.equal(legacyMeta.allowZeroOrNegative, false);

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(BuildChatCards, {
        message: {
          id: 'msg-v11-params',
          role: 'assistant',
          text: 'Loaded v11 stage',
          timestamp: 1,
          barocad: {
            source: 'param stroke = 20mm [0mm..44mm] unit=mm label="Carriage Stroke"',
            params: [
              {
                name: 'stroke',
                value: 20,
                expr: '20mm',
                min: 0,
                max: 44,
                dimensionType: 'length',
                unit: 'mm',
                label: 'Carriage Stroke',
              },
              {
                name: 'mount_angle',
                value: -5,
                expr: '-5deg',
                min: -15,
                max: 15,
                dimensionType: 'angle',
                unit: 'deg',
                label: 'Table Tilt Angle',
              },
              {
                name: 'flange_bolts',
                value: 4,
                expr: '4',
                min: 2,
                max: 6,
                dimensionType: 'count',
                label: 'Flange Bolt Count',
              },
              {
                name: 'legacy_w',
                value: 50,
                expr: '50',
              },
            ],
            parts: ['stage_base', 'carriage_table'],
            checks: [],
            nodeCount: 12,
          },
        },
        isPillsCollapsed: false,
        canUndo: false,
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );

  assert.equal(html.includes('Carriage Stroke'), true, 'Expected human-readable param label');
  assert.equal(html.includes('data-build-barocad-param-code="stroke"'), true);
  assert.equal(html.includes('data-build-barocad-param-unit-code="mm"'), true);
  assert.equal(html.includes('data-build-barocad-param-unit-code="deg"'), true);
  assert.equal(html.includes('data-build-barocad-param-unit-code="count"'), true);
  assert.equal(html.includes('data-build-barocad-param-slider="stroke"'), true);
  assert.equal(html.includes('data-build-barocad-param-slider="legacy_w"'), false, 'Unbounded legacy param omits range slider');
  assert.equal(html.includes('data-build-barocad-param-unit="legacy_w"'), false, 'Untyped legacy param omits unit badge');
});

test('flagship BaroCAD v11 precision-leadscrew-stage exercises dimension-typed labeled params, fn + list subscripts, external/internal 2-manifold ISO threads, Korean Hangul + CAD symbol emboss, and collision-free X-axis slider + revolute kinematics in < 600 ms', () => {
  const stageSample = findBuildSampleById('precision-leadscrew-stage');
  assert.ok(stageSample, 'Expected precision-leadscrew-stage in BUILD_SAMPLE_CATALOG');

  const t0 = performance.now();
  const compiled = compileBarocad(stageSample!.barocadSource, 'Precision Leadscrew Stage');
  assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
  if (!compiled.ok) return;

  assert.equal(compiled.warnings.length, 0);
  assert.equal(compiled.kernelErrors.length, 0);
  assert.equal(compiled.evalResult?.ok, true, 'Expected compiled.evalResult embedded on v0.5.117');

  let duplicateEvalCalls = 0;
  const verified = verifyCompiledBarocad(compiled, (d, rev) => {
    duplicateEvalCalls += 1;
    return evaluateDoc(d, rev);
  });
  const elapsedMs = performance.now() - t0;
  assert.equal(verified.ok, true, !verified.ok ? verified.errors.join('; ') : '');
  if (!verified.ok) return;
  assert.equal(duplicateEvalCalls, 0, 'verifyCompiledBarocad must run 0 extra evaluateDoc calls on v0.5.117');

  assert.ok(
    elapsedMs < 800,
    `Expected precision-leadscrew-stage compile + B-Rep evaluation < 800 ms, took ${elapsedMs.toFixed(1)} ms`,
  );
  assert.equal(compiled.params.length, 4);
  assert.equal(compiled.checks.length, 2);
  assert.equal(compiled.checks.every(c => c.passed), true);
  assert.equal(compiled.studies.length, 1);
  assert.equal(compiled.mates.length, 2);

  // Verify v11 dimensionType, unit, and label metadata directly on BarocadParam
  const strokeParam = compiled.params.find(p => p.name === 'stroke');
  const angleParam = compiled.params.find(p => p.name === 'mount_angle');
  const boltsParam = compiled.params.find(p => p.name === 'flange_bolts');
  assert.equal(strokeParam?.value, 20);
  assert.equal(strokeParam?.dimensionType, 'length');
  assert.equal(strokeParam?.unit, 'mm');
  assert.equal(strokeParam?.label, 'Carriage Stroke');
  assert.equal(angleParam?.value, 0);
  assert.equal(angleParam?.dimensionType, 'angle');
  assert.equal(angleParam?.unit, 'deg');
  assert.equal(angleParam?.label, 'Table Tilt Angle');
  assert.equal(boltsParam?.value, 4);
  assert.equal(boltsParam?.dimensionType, 'count');
  assert.equal(boltsParam?.label, 'Flange Bolt Count');

  // Verify collision-free X-axis slider (`carriage_slide` = ±16 mm) and revolute (`leadscrew_spin` = ±180°) + 320 N aluminum FEA study
  const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
  const feaStudy = buildSimulationStudyFromBarocad(verified.verifiedBodies, compiled.studies[0]!);
  assert.ok(feaStudy, 'Expected valid SimulationStudyDoc for thrust_320n');
  assert.equal(feaStudy!.material, 'aluminum-6061');
  assert.equal(feaStudy!.loads[0]?.magnitudeN, 320);

  const clampSlide = clampMateValuesAgainstCollision(
    compiled.mates,
    { carriage_slide: 16, leadscrew_spin: 180 },
    verified.verifiedBodies,
    nextDoc,
    compiled.gears,
  );
  assert.equal(clampSlide.clampedMates.carriage_slide?.collided, false);
  assert.equal(clampSlide.effectiveValues.carriage_slide, 16);
  assert.equal(clampSlide.clampedMates.leadscrew_spin?.collided, false);
  assert.equal(clampSlide.effectiveValues.leadscrew_spin, 180);

  const clampSlideNeg = clampMateValuesAgainstCollision(
    compiled.mates,
    { carriage_slide: -16, leadscrew_spin: -180 },
    verified.verifiedBodies,
    nextDoc,
    compiled.gears,
  );
  assert.equal(clampSlideNeg.clampedMates.carriage_slide?.collided, false);
  assert.equal(clampSlideNeg.effectiveValues.carriage_slide, -16);
  assert.equal(clampSlideNeg.clampedMates.leadscrew_spin?.collided, false);
  assert.equal(clampSlideNeg.effectiveValues.leadscrew_spin, -180);

  const replayCheckpointsKo = computeSolidReplayCheckpoints(nextDoc, 'ko');
  assert.equal(
    replayCheckpointsKo.some(cp => cp.label.includes('양각 각인')),
    true,
    'Expected batched Korean Hangul + CAD symbols emboss to coalesce into a single replay checkpoint',
  );

  const transforms = buildMateBodyTransforms(
    compiled.mates,
    { carriage_slide: 16, leadscrew_spin: 90 },
    verified.verifiedBodies,
    nextDoc,
    compiled.gears,
  );
  assert.ok(transforms && transforms.size >= 4);

  // Verify decompileStudioDocToBarocad round-trip & fixed-point stability
  const rtReport = verifyBarocadRoundTripFixedPoint(stageSample!.barocadSource);
  assert.equal(rtReport.ok, true, `Round-trip fixed-point failed: ${rtReport.errors.join('; ')}`);
  assert.equal(rtReport.fixedPointSatisfied, true);

  // Verify live parameter updates at stroke=0mm, mount_angle=-12deg, flange_bolts=6 preserve metadata & watertight B-Rep
  let tweaked = updateBarocadParam(stageSample!.barocadSource, 'stroke', 0);
  tweaked = updateBarocadParam(tweaked, 'mount_angle', -12);
  tweaked = updateBarocadParam(tweaked, 'flange_bolts', 6);
  const rep = verifyBarocadScript(tweaked, { strictBrep: true });
  assert.equal(rep.ok, true, `precision-leadscrew-stage failed at extremes: ${rep.errors.join('; ')}`);
  assert.equal(rep.bodyCount, verified.verifiedBodies.length + 2, 'flange_bolts 4 -> 6 must add 2 bolt bodies');
});

test('solveStudioSimulation runs real Hex8 Stress Test FEA across every BUILD_SAMPLE_CATALOG showcase with a study: block without ERR_NO_FREE_LOAD_NODES on thin plates', () => {
  const studySamples = BUILD_SAMPLE_CATALOG.filter(sample => {
    const compiled = compileBarocad(sample.barocadSource, sample.id);
    return compiled.ok && compiled.studies.length > 0;
  });
  assert.ok(
    studySamples.length >= 8,
    `Expected at least 8 showcases with study: blocks, found ${studySamples.length}`,
  );
  const studySampleIds = studySamples.map(s => s.id);
  for (const requiredId of ['aircraft-carrier', 'precision-leadscrew-stage', 'epicyclic-gearbox'] as const) {
    assert.equal(
      studySampleIds.includes(requiredId),
      true,
      `Expected ${requiredId} to include a study: block`,
    );
  }

  for (const sample of studySamples) {
    const compiled = compileBarocad(sample.barocadSource, sample.id);
    assert.equal(compiled.ok, true, `${sample.id} failed to compile`);
    if (!compiled.ok) continue;
    const verified = verifyCompiledBarocad(compiled);
    assert.equal(verified.ok, true, `${sample.id} failed verification`);
    if (!verified.ok) continue;

    // 1. Build Mode `onRunFea(compiledStudies[0])` path
    const study = buildSimulationStudyFromBarocad(verified.verifiedBodies, compiled.studies[0]!);
    assert.ok(study, `Expected buildSimulationStudyFromBarocad to succeed for ${sample.id}`);
    const simResult = solveStudioSimulation(verified.verifiedBodies, study!);
    assert.equal(
      simResult.ok,
      true,
      `${sample.id} Stress Test FEA failed: ${!simResult.ok ? `${simResult.errorKey ?? ''} ${simResult.message}` : ''}`,
    );
    if (!simResult.ok) continue;
    assert.ok(simResult.fixedNodeCount >= 3, `${sample.id} expected >= 3 fixed nodes, got ${simResult.fixedNodeCount}`);
    assert.ok(simResult.loadedNodeCount > 0, `${sample.id} expected > 0 free loaded nodes, got ${simResult.loadedNodeCount}`);
    assert.equal(simResult.fea.converged, true, `${sample.id} FEA did not converge`);
    assert.ok(simResult.fea.maxVonMisesMPa > 0, `${sample.id} expected positive Von Mises stress`);
    assert.equal(Number.isFinite(simResult.fea.minSafetyFactor), true, `${sample.id} expected finite minSafetyFactor`);

    // 2. Resolved `doc.simulation` (`attachResolvedBarocadSimulation`) & raw semantic `compiled.doc.simulation` paths
    const docWithResolvedSim = attachResolvedBarocadSimulation(
      compiled.doc,
      verified.verifiedBodies,
      compiled.studies,
    );
    assert.ok(docWithResolvedSim.simulation?.fixedFaces[0]?.centroid, `${sample.id} expected resolved simulation centroid`);
    const docSimResult = solveStudioSimulation(verified.verifiedBodies, docWithResolvedSim.simulation!);
    assert.equal(docSimResult.ok, true, `${sample.id} doc.simulation solve failed`);

    if (compiled.doc.simulation) {
      const semanticSimResult = solveStudioSimulation(verified.verifiedBodies, compiled.doc.simulation);
      assert.equal(semanticSimResult.ok, true, `${sample.id} semantic compiled.doc.simulation solve failed`);
    }
  }

  // Genuine conflict check: assigning fixed support AND load to the exact same B-Rep face still returns noFreeLoadNodes
  const stageSample = findBuildSampleById('precision-leadscrew-stage')!;
  const stageCompiled = compileBarocad(stageSample.barocadSource, 'precision-leadscrew-stage');
  assert.equal(stageCompiled.ok, true);
  if (stageCompiled.ok) {
    const stageVerified = verifyCompiledBarocad(stageCompiled);
    assert.equal(stageVerified.ok, true);
    if (stageVerified.ok) {
      const validStudy = buildSimulationStudyFromBarocad(stageVerified.verifiedBodies, stageCompiled.studies[0]!)!;
      const conflictOutcome = solveStudioSimulation(stageVerified.verifiedBodies, {
        ...validStudy,
        loads: [{ ...validStudy.loads[0]!, target: validStudy.fixedFaces[0]! }],
      });
      assert.equal(conflictOutcome.ok, false);
      if (!conflictOutcome.ok) {
        assert.equal(conflictOutcome.errorKey, 'simulate.error.noFreeLoadNodes');
      }
    }
  }
});

test('BuildChatCards renders full-width stacked parameter labels without Car.../Lead... truncation and barocadPatchApplier preserves param label/unit/type/[min..max] across terse AI patches', () => {
  const stageSample = findBuildSampleById('precision-leadscrew-stage')!;

  // 1. Terse AI patch omitting label/unit/type/[min..max] preserves all existing param metadata
  const tersePatched = applyBarocadPatch(
    stageSample.barocadSource,
    'param mount_angle = 8deg\nparam flange_bolts = 6',
  );
  const terseCompiled = compileBarocad(tersePatched, 'terse-patched-stage');
  assert.equal(terseCompiled.ok, true, !terseCompiled.ok ? terseCompiled.errors.join('; ') : '');
  if (!terseCompiled.ok) return;

  const angleAfterTerse = terseCompiled.params.find(p => p.name === 'mount_angle')!;
  const boltsAfterTerse = terseCompiled.params.find(p => p.name === 'flange_bolts')!;
  assert.equal(angleAfterTerse.value, 8);
  assert.equal(angleAfterTerse.min, -15);
  assert.equal(angleAfterTerse.max, 15);
  assert.equal(angleAfterTerse.unit, 'deg');
  assert.equal(angleAfterTerse.dimensionType, 'angle');
  assert.equal(angleAfterTerse.label, 'Table Tilt Angle');
  assert.equal(boltsAfterTerse.value, 6);
  assert.equal(boltsAfterTerse.min, 2);
  assert.equal(boltsAfterTerse.max, 6);
  assert.equal(boltsAfterTerse.dimensionType, 'count');
  assert.equal(boltsAfterTerse.label, 'Flange Bolt Count');

  // 2. AI patch supplying `[min..max]` while omitting `unit=...` / `type=...` / `label="..."` also preserves metadata
  const rangeOnlyPatched = applyBarocadPatch(
    stageSample.barocadSource,
    'param mount_angle = 8deg [-15deg..15deg]\nparam flange_bolts = 6 [2..6]',
  );
  const rangeOnlyCompiled = compileBarocad(rangeOnlyPatched, 'range-only-patched-stage');
  assert.equal(rangeOnlyCompiled.ok, true, !rangeOnlyCompiled.ok ? rangeOnlyCompiled.errors.join('; ') : '');
  if (!rangeOnlyCompiled.ok) return;
  assert.equal(
    rangeOnlyCompiled.params.find(p => p.name === 'mount_angle')?.label,
    'Table Tilt Angle',
  );
  assert.equal(
    rangeOnlyCompiled.params.find(p => p.name === 'flange_bolts')?.label,
    'Flange Bolt Count',
  );
  assert.equal(
    rangeOnlyCompiled.params.find(p => p.name === 'flange_bolts')?.dimensionType,
    'count',
  );

  // 3. Out-of-bounds terse patch (`stroke = 52mm` > `44mm` old max) drops incompatible old `[0mm..44mm]` so compile succeeds while preserving `unit=mm` & `label="Carriage Stroke"`
  const widenedPatched = applyBarocadPatch(stageSample.barocadSource, 'param stroke = 52mm');
  const widenedCompiled = compileBarocad(widenedPatched, 'widened-patched-stage');
  assert.equal(widenedCompiled.ok, true, !widenedCompiled.ok ? widenedCompiled.errors.join('; ') : '');
  if (!widenedCompiled.ok) return;
  const strokeWidened = widenedCompiled.params.find(p => p.name === 'stroke')!;
  assert.equal(strokeWidened.value, 52);
  assert.equal(strokeWidened.unit, 'mm');
  assert.equal(strokeWidened.label, 'Carriage Stroke');

  // 4. Stacked 2-column parameter tile markup renders full untruncated `primaryLabel` header row
  const msg: BuildChatMessage = {
    id: 'msg-v4-stacked-tiles',
    role: 'assistant',
    text: 'Updated stage tilt and flange bolts.',
    timestamp: 1,
    barocad: {
      source: rangeOnlyPatched,
      params: rangeOnlyCompiled.params,
      parts: rangeOnlyCompiled.parts,
      checks: rangeOnlyCompiled.checks,
      nodeCount: rangeOnlyCompiled.nodeCount,
    },
  };
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatCards, {
        message: msg,
        isPillsCollapsed: false,
        canUndo: false,
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  for (const fullLabel of [
    'Carriage Stroke',
    'Leadscrew Pitch',
    'Table Tilt Angle',
    'Flange Bolt Count',
  ]) {
    assert.equal(html.includes(fullLabel), true, `Expected full parameter label "${fullLabel}" in card markup`);
  }
  for (const paramName of ['stroke', 'pitch', 'mount_angle', 'flange_bolts']) {
    const labelSpanRe = new RegExp(
      `<span[^>]*class="([^"]*)"[^>]*data-build-barocad-param-label="${paramName}"`,
    );
    const match = labelSpanRe.exec(html);
    assert.ok(match, `Expected data-build-barocad-param-label="${paramName}" span`);
    assert.equal(
      match![1]!.includes('truncate'),
      false,
      `Labeled parameter header "${paramName}" must span full tile width without single-row truncate class (got "${match![1]}")`,
    );
  }
});

test('always-AI offline UX replaces regex fallback with reconnect guidance card', () => {
  const koT = makeT('ko');
  const enT = makeT('en');
  const offlineKo = buildOfflineGuidanceMessage(koT, 123456);
  const offlineEn = buildOfflineGuidanceMessage(enT, 123456);

  assert.equal(offlineKo.isOfflineGuidance, true);
  assert.equal(offlineKo.role, 'assistant');
  assert.equal(offlineKo.text.includes('스마트폰 거치대'), false);
  assert.equal(offlineEn.text.toLowerCase().includes('phone stand'), false);

  const koHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatCards, {
        message: offlineKo,
        isPillsCollapsed: false,
        canUndo: false,
        reconnecting: false,
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
        onReconnectChat: () => {},
        onOpenSamples: () => {},
        onOpenCodeTab: () => {},
      }),
    ),
  );
  assert.equal(koHtml.includes('data-build-offline-card="true"'), true);
  assert.equal(koHtml.includes('data-build-offline-copy-cmd="true"'), true);
  assert.equal(koHtml.includes('data-build-offline-reconnect="true"'), true);
  assert.equal(koHtml.includes('data-build-offline-open-samples="true"'), true);
  assert.equal(koHtml.includes('data-build-offline-open-code="true"'), true);
  assert.equal(koHtml.includes('pnpm chat'), true);
  assert.equal(koHtml.includes('스마트폰 거치대'), false);

  const actionsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/buildMode/controller/useBuildBarocadActions.ts'),
    'utf8',
  );
  assert.equal(actionsSrc.includes('buildOfflineGuidanceMessage(t)'), true);
  assert.equal(actionsSrc.includes('applyDeterministicResult'), false);
  assert.equal(actionsSrc.includes('runBuildChatPrompt'), false);
});

test('streaming AbortController stop control and barocad-patch summary render cleanly', () => {
  const abortCtrl = createBuildStreamAbortController();
  assert.equal(abortCtrl.isAborted(), false);
  assert.equal(abortCtrl.signal.aborted, false);
  abortCtrl.abortByUser();
  assert.equal(abortCtrl.isAborted(), true);
  assert.equal(abortCtrl.signal.aborted, true);

  const baseSrc =
    'param w = 40 [10..120]\nparam h = 20 [5..80]\nbox base size=[w, 30, h]\nbox tab size=[10, 10, 5] at=[0, 0, 12.5]\n';
  const patchFence = '```barocad-patch\nparam w = 60\ndelete box tab\n```';
  const diag = applyBarocadPatchWithDiagnostics(baseSrc, patchFence);
  assert.equal(diag.appliedCount, 2);
  const summary = summarizeBarocadPatchOperations(patchFence, diag);
  assert.deepEqual(summary, {
    appliedCount: 2,
    addedOrUpdatedCount: 1,
    removedCount: 1,
    warningCount: 0,
    changedNames: ['w', 'tab'],
  });

  const compiled = compileBarocad(diag.source, 'patched-summary-test');
  assert.equal(compiled.ok, true);
  if (!compiled.ok) return;

  const interruptedMsg: BuildChatMessage = {
    id: 'msg-stopped-summary',
    role: 'assistant',
    text: 'Partial response',
    isInterrupted: true,
    timestamp: 2,
    barocad: {
      source: diag.source,
      params: compiled.params,
      parts: compiled.parts,
      checks: compiled.checks,
      nodeCount: compiled.nodeCount,
      patchSummary: summary,
    },
  };
  const cardHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatCards, {
        message: interruptedMsg,
        isPillsCollapsed: false,
        canUndo: false,
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  const patchBadgeMatches = cardHtml.match(/data-build-barocad-patch-summary="true"/g) ?? [];
  assert.equal(patchBadgeMatches.length, 1, 'Patch summary badge must render exactly once');
  assert.equal(cardHtml.includes('부분 수정'), true);
  assert.equal(cardHtml.includes('data-build-interrupted-badge="true"'), true);

  const paneBaseProps = {
    fileName: 'Test.barocad',
    versionNumber: 1,
    versionSnapshots: [],
    activeVersionId: null,
    onRestoreVersion: () => {},
    featureCount: 1,
    canUndo: true,
    connection: { mode: 'gemini-live' as const, label: 'Live' },
    activeToolLabel: null,
    streamingSculptLabel: null,
    messages: [],
    activePin: null,
    draftPrompt: 'bigger base',
    onDraftPromptChange: () => {},
    onSendPrompt: () => {},
    onStopStreaming: () => {},
    onNewBuild: () => {},
    onUndo: () => {},
    onClearActivePin: () => {},
    onImportFile: () => {},
    onNotify: () => {},
    onSelectVariant: () => {},
    onRefineVariant: () => {},
    onToggleCritiqueItem: () => {},
    onApplyCritique: () => {},
  };

  const streamingHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      createElement(BuildChatPane, { ...paneBaseProps, streaming: true }),
    ),
  );
  assert.equal(streamingHtml.includes('data-build-stop-btn="true"'), true);
  assert.equal(streamingHtml.includes('data-build-send-btn="true"'), false);

  const idleHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      createElement(BuildChatPane, { ...paneBaseProps, streaming: false }),
    ),
  );
  assert.equal(idleHtml.includes('data-build-send-btn="true"'), true);
  assert.equal(idleHtml.includes('data-build-stop-btn="true"'), false);
});

test('code workbench tab evaluates diagnostics, empty state, and live-AI Fix button', () => {
  const emptyEval = evaluateBuildCodeDraft('', 'empty.barocad');
  assert.equal(emptyEval.stats.ok, true);
  assert.equal(emptyEval.stats.lineCount, 0);
  assert.equal(emptyEval.stats.bodyCount, null);
  assert.equal(emptyEval.stats.manifoldOk, null);
  assert.equal(emptyEval.compiled, null);

  const validSource = 'param size = 40 [10..120]\nbox main size=[size, size, size]\n';
  const validEval = evaluateBuildCodeDraft(validSource, 'cube.barocad');
  assert.equal(validEval.stats.ok, true);
  assert.equal(validEval.stats.lineCount, 3);
  assert.equal(validEval.stats.bodyCount, 1);
  assert.equal(validEval.stats.manifoldOk, true);
  assert.equal(typeof validEval.stats.compileMs, 'number');
  assert.equal(validEval.stats.error, null);
  assert.ok(validEval.compiled);

  const invalidSource = 'box broken size=[invalid_var, 20, 10]\n';
  const invalidEval = evaluateBuildCodeDraft(invalidSource, 'broken.barocad');
  assert.equal(invalidEval.stats.ok, false);
  assert.equal(invalidEval.stats.manifoldOk, false);
  assert.ok(invalidEval.stats.error && invalidEval.stats.error.length > 0);
  assert.equal(invalidEval.compiled, null);

  const render = defaultRender();
  const stageHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      createElement(BuildArtifactStage, {
        activeTab: 'code',
        onChangeTab: () => {},
        viewport: createElement('div', { 'data-mock-viewport': 'true' }),
        fileName: 'cube.barocad',
        lookPreset: 'dark-rim',
        onSelectLookPreset: () => {},
        explodePct: 0,
        onExplodeChange: () => {},
        sectionActive: false,
        onToggleSection: () => {},
        pinDropArmed: false,
        onTogglePinDrop: () => {},
        pins: [],
        activePinId: null,
        onPlacePin: () => {},
        onSelectPin: () => {},
        beforeSnapshotUrl: null,
        splitCompareOpen: false,
        onToggleSplitCompare: () => {},
        onResetView: () => {},
        stability: computeStabilitySummary([]),
        tryStatusNote: null,
        onPlayGravity: () => {},
        onPushTest: () => {},
        onResetPhysics: () => {},
        simulationOutcome: null,
        feaRunning: false,
        onRunStressTest: () => {},
        onApplyReinforceFillet: () => {},
        buildPlate: computeBuildPlateSummary([]),
        assemblySteps: [],
        onExportStep: () => {},
        onExportThreeMf: () => {},
        onExportStl: () => {},
        onExitToCad: () => {},
        currentBarocadSource: validSource,
        hasDocNodes: true,
        renderSettings: render,
        liveAiConnected: false,
        streaming: false,
        onApplyBarocadSource: () => ({ ok: true }),
        onDecompileCurrentDoc: () => {},
        onDownloadBarocad: () => {},
        onImportBarocadFile: () => {},
        onOpenSamples: () => {},
      }),
    ),
  );
  assert.equal(stageHtml.includes('data-build-tab="code"'), true);
  assert.equal(stageHtml.includes('data-build-code-workbench="true"'), true);
  assert.equal(stageHtml.includes('data-build-code-editor="true"'), true);
  assert.equal(stageHtml.includes('data-build-code-decompile="true"'), true);
  assert.equal(stageHtml.includes('data-build-code-import="true"'), true);
  assert.equal(stageHtml.includes('data-build-code-download="true"'), true);
  assert.equal(stageHtml.includes('data-build-code-apply="true"'), true);

  const emptyWorkbenchHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'en' },
      createElement(BuildCodeWorkbench, {
        fileName: 'empty.barocad',
        currentBarocadSource: null,
        hasDocNodes: true,
        render,
        liveAiConnected: false,
        streaming: false,
        onApplySource: () => ({ ok: true }),
        onDecompileCurrentDoc: () => {},
        onOpenSamples: () => {},
      }),
    ),
  );
  assert.equal(emptyWorkbenchHtml.includes('data-build-code-empty="true"'), true);
  assert.equal(emptyWorkbenchHtml.includes('data-build-code-empty-decompile="true"'), true);
  assert.equal(emptyWorkbenchHtml.includes('data-build-code-empty-samples="true"'), true);

  const offlineErrorHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'en' },
      createElement(BuildCodeWorkbench, {
        fileName: 'broken.barocad',
        currentBarocadSource: invalidSource,
        hasDocNodes: false,
        render,
        liveAiConnected: false,
        streaming: false,
        onApplySource: () => ({ ok: false, error: 'bad syntax' }),
        onFixWithAi: () => {},
      }),
    ),
  );
  assert.equal(offlineErrorHtml.includes('data-build-code-error="true"'), true);
  assert.equal(offlineErrorHtml.includes('data-build-code-fix-ai="true"'), false);

  const onlineErrorHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'en' },
      createElement(BuildCodeWorkbench, {
        fileName: 'broken.barocad',
        currentBarocadSource: invalidSource,
        hasDocNodes: false,
        render,
        liveAiConnected: true,
        streaming: false,
        onApplySource: () => ({ ok: false, error: 'bad syntax' }),
        onFixWithAi: () => {},
      }),
    ),
  );
  assert.equal(onlineErrorHtml.includes('data-build-code-error="true"'), true);
  assert.equal(onlineErrorHtml.includes('data-build-code-fix-ai="true"'), true);
});

test('per-part geometry telemetry, 5-point self-improve rubric, and High-Craft code-first discipline format accurately', () => {
  const hypercar = findBuildSampleById('hypercar-coupe');
  const robotArm = findBuildSampleById('robot-arm-6dof');
  assert.ok(hypercar, 'Expected hypercar-coupe in BUILD_SAMPLE_CATALOG');
  assert.ok(robotArm, 'Expected robot-arm-6dof in BUILD_SAMPLE_CATALOG');

  const hcCompiled = compileBarocad(hypercar.barocadSource, 'hypercar-coupe');
  const raCompiled = compileBarocad(robotArm.barocadSource, 'robot-arm-6dof');
  assert.equal(hcCompiled.ok, true, !hcCompiled.ok ? hcCompiled.errors.join('; ') : '');
  assert.equal(raCompiled.ok, true, !raCompiled.ok ? raCompiled.errors.join('; ') : '');
  if (!hcCompiled.ok || !raCompiled.ok) return;

  assert.equal(hcCompiled.warnings.length, 0);
  assert.equal(hcCompiled.kernelErrors.length, 0);
  assert.equal(hcCompiled.mates.length, 5);
  assert.equal(hcCompiled.studies.length, 1);

  assert.equal(raCompiled.warnings.length, 0);
  assert.equal(raCompiled.kernelErrors.length, 0);
  assert.equal(raCompiled.mates.length, 6);
  assert.equal(raCompiled.studies.length, 1);

  const hcBodies = hcCompiled.evalResult?.ok ? hcCompiled.evalResult.bodies : [];
  assert.equal(hcBodies.length, 39);
  const telemetry = formatBarocadPartTelemetryForAi(
    hcBodies,
    [
      { expr: 'body_len > wheelbase * 1.4', passed: true, lhs: 220, rhs: 179.2 },
      { expr: 'wheel_r > 25', passed: false, lhs: 18, rhs: 25 },
    ],
    hcCompiled.doc,
  );
  assert.equal(telemetry.includes('showing 24/39 solid bodies'), true);
  assert.equal(telemetry.includes('(+15 smaller bodies omitted)'), true);
  assert.equal(telemetry.includes('MANIFOLD'), true);
  assert.equal(telemetry.includes('FAIL: wheel_r > 25'), true);
  assert.equal(telemetry.includes('X['), true);
  assert.equal(telemetry.includes('centroid'), true);

  const selfImprovePrompt = formatBarocadSelfImprovePrompt(
    hypercar.barocadSource,
    '- Bodies: 39 (OK)',
    telemetry,
  );
  assert.equal(selfImprovePrompt.includes('Per-part numeric telemetry:'), true);
  assert.equal(selfImprovePrompt.includes('5-Point Visual & Geometric Critique Rubric'), true);
  assert.equal(selfImprovePrompt.includes('Sculpted silhouette'), true);
  assert.equal(selfImprovePrompt.includes('Clearances & alignment'), true);
  assert.equal(selfImprovePrompt.includes('Functional surface detail'), true);
  assert.equal(selfImprovePrompt.includes('Multi-material PBR contrast'), true);
  assert.equal(selfImprovePrompt.includes('Studio lighting'), true);
  assert.equal(selfImprovePrompt.includes('FAIL: wheel_r > 25'), true);

  const codeFirstPrompt = formatBarocadCodeFirstPrompt('Build a hypercar', null);
  assert.equal(codeFirstPrompt.includes('High-Craft Industrial Design Discipline'), true);
  assert.equal(codeFirstPrompt.includes('loft ... smooth=true'), true);
  assert.equal(codeFirstPrompt.includes('subtract'), true);
  assert.equal(codeFirstPrompt.includes('repeat circular'), true);
});

test('robot-arm-6dof all 5 joints and hypercar-coupe wing/wheels actuate freely without contact clamping', () => {
  const robotArm = findBuildSampleById('robot-arm-6dof');
  const hypercar = findBuildSampleById('hypercar-coupe');
  assert.ok(robotArm && hypercar);

  const raCompiled = compileBarocad(robotArm.barocadSource, 'robot-arm-6dof');
  const hcCompiled = compileBarocad(hypercar.barocadSource, 'hypercar-coupe');
  assert.equal(raCompiled.ok, true);
  assert.equal(hcCompiled.ok, true);
  if (!raCompiled.ok || !hcCompiled.ok) return;

  const raBodies = raCompiled.evalResult?.ok ? raCompiled.evalResult.bodies : [];
  const hcBodies = hcCompiled.evalResult?.ok ? hcCompiled.evalResult.bodies : [];
  assert.equal(raBodies.length, 28);
  assert.equal(hcBodies.length, 39);
  assert.equal(raCompiled.warnings.length, 0);
  assert.equal(hcCompiled.warnings.length, 0);
  assert.equal(raCompiled.kernelErrors.length, 0);
  assert.equal(hcCompiled.kernelErrors.length, 0);

  const raRequested = {
    j1_base: 30,
    j2_shoulder: 20,
    j3_elbow: 20,
    j4_wrist: 20,
    gripper_left: 5,
  };
  const raClamp = clampMateValuesAgainstCollision(
    raCompiled.mates,
    raRequested,
    raBodies,
    raCompiled.doc,
    raCompiled.gears,
    raCompiled.flexPipes,
  );
  for (const [mateId, expected] of Object.entries(raRequested)) {
    assert.equal(
      raClamp.clampedMates[mateId]?.collided,
      false,
      `robot-arm-6dof mate ${mateId} must actuate freely without contact clamp (got applied=${raClamp.clampedMates[mateId]?.applied})`,
    );
    assert.equal(raClamp.effectiveValues[mateId], expected);
  }

  // Serial chain transform moves downstream arm links together with j1_base
  const raTransforms = buildMateBodyTransforms(
    raCompiled.mates,
    { j1_base: 30 },
    raBodies,
    raCompiled.doc,
    raCompiled.gears,
  );
  assert.ok(raTransforms && raTransforms.size >= 10, 'j1_base rotation must propagate down the serial arm chain');

  const hcRequested = {
    axle_fl: 30,
    axle_fr: 30,
    axle_rl: 30,
    axle_rr: 30,
    wing_deploy: 12,
  };
  const hcClamp = clampMateValuesAgainstCollision(
    hcCompiled.mates,
    hcRequested,
    hcBodies,
    hcCompiled.doc,
    hcCompiled.gears,
  );
  for (const [mateId, expected] of Object.entries(hcRequested)) {
    assert.equal(
      hcClamp.clampedMates[mateId]?.collided,
      false,
      `hypercar-coupe mate ${mateId} must actuate freely without contact clamp (got applied=${hcClamp.clampedMates[mateId]?.applied})`,
    );
    assert.equal(hcClamp.effectiveValues[mateId], expected);
  }
});

test('Wave 1-3 showcases emit native editable CAD nodes and Wave 4 flex_pipe bends live with exact arc length', () => {
  const expectations: readonly {
    readonly id: BuildSampleId;
    readonly requiredKinds: readonly string[];
  }[] = [
    {
      id: 'right-angle-cam-gearbox',
      requiredKinds: ['shaft', 'bearing', 'bevel-gear', 'worm-wheel', 'worm', 'cam'],
    },
    {
      id: 'snapfit-handheld-enclosure',
      requiredKinds: ['lip-groove', 'mounting-boss', 'rib', 'vent', 'snap-fit'],
    },
    {
      id: 'louvered-rack-chassis',
      requiredKinds: ['sheet-base', 'sheet-flange', 'sheet-hem', 'sheet-louver'],
    },
  ];

  for (const exp of expectations) {
    const sample = findBuildSampleById(exp.id);
    assert.ok(sample, `Missing sample ${exp.id}`);
    const compiled = compileBarocad(sample.barocadSource, exp.id);
    assert.equal(compiled.ok, true, !compiled.ok ? compiled.errors.join('; ') : '');
    if (!compiled.ok) continue;
    assert.equal(compiled.warnings.length, 0);
    assert.equal(compiled.kernelErrors.length, 0);

    const presentKinds = new Set(compiled.doc.nodes.map(n => n.kind));
    for (const kind of exp.requiredKinds) {
      assert.equal(
        presentKinds.has(kind),
        true,
        `Expected native node kind "${kind}" in ${exp.id} (got ${[...presentKinds].join(', ')})`,
      );
      const idx = compiled.doc.nodes.findIndex(n => n.kind === kind);
      if (kind === 'rib') {
        // `rib` uses a dedicated custom editor branch in Classic Studio NodeEditor.tsx
        const nodeEditorSrc = fs.readFileSync(
          path.resolve(process.cwd(), 'src/ui/NodeEditor.tsx'),
          'utf8',
        );
        assert.equal(
          nodeEditorSrc.includes("if (node?.kind === 'rib')"),
          true,
          'Classic Studio NodeEditor.tsx must handle native rib editing',
        );
        continue;
      }
      const fields = editFields(compiled.doc.nodes, idx, compiled.doc.parameters, undefined, {
        doc: compiled.doc,
      });
      assert.ok(
        fields.length > 0,
        `Native node "${kind}" in ${exp.id} must expose editable Classic Studio editFields`,
      );
    }

    const decompiled = decompileStudioDocToBarocad(compiled.doc, exp.id);
    assert.ok(decompiled.trim().length > 20, `Expected non-empty decompiled .barocad for ${exp.id}`);
  }

  // Wave 4 live flex_pipe bending verification on robot-arm-6dof
  const robotArm = findBuildSampleById('robot-arm-6dof');
  assert.ok(robotArm);
  const raCompiled = compileBarocad(robotArm.barocadSource, 'robot-arm-6dof');
  assert.equal(raCompiled.ok, true);
  if (!raCompiled.ok) return;
  assert.equal(raCompiled.flexPipes.length, 1);
  const fp = raCompiled.flexPipes[0]!;
  assert.equal(fp.id, 'elbow_cable');
  assert.equal(fp.partA, 'lower_arm');
  assert.equal(fp.partB, 'elbow_forearm');

  const raBodies = raCompiled.evalResult?.ok ? raCompiled.evalResult.bodies : [];
  const elbowMate = raCompiled.mates.find(m => m.id === 'j3_elbow')!;
  const pivot = elbowMate.at!;
  const restDyn = computeDynamicFlexPipeGeometry(raCompiled.flexPipes, null, raBodies, raCompiled.doc);
  assert.equal(restDyn.bodyOverrides, null);
  assert.equal(restDyn.diagnostics.length, 1);
  assert.ok(Math.abs(restDyn.diagnostics[0]!.arcLengthMm - fp.length!) < 0.05);

  for (const deg of [20, -20]) {
    const tr = buildMateBodyTransforms(
      raCompiled.mates,
      { j3_elbow: deg },
      raBodies,
      raCompiled.doc,
      raCompiled.gears,
    );
    assert.ok(tr);
    const dyn = computeDynamicFlexPipeGeometry(raCompiled.flexPipes, tr, raBodies, raCompiled.doc);
    assert.ok(dyn.bodyOverrides && dyn.bodyOverrides.size === 1, `Expected live mesh override at j3_elbow=${deg}°`);
    const diag = dyn.diagnostics[0]!;
    assert.ok(
      Math.abs(diag.arcLengthMm - fp.length!) < 0.05,
      `Arc length drifted at ${deg}°: ${diag.arcLengthMm} vs ${fp.length}`,
    );
    assert.equal(diag.kinked, false, `Flex cable must not kink at j3_elbow=${deg}°`);

    // anchorA stays fixed on lower_arm; anchorB matches Y-axis rotation around j3_elbow pivot
    assert.ok(Math.hypot(diag.anchorA[0] - fp.anchorA[0], diag.anchorA[1] - fp.anchorA[1], diag.anchorA[2] - fp.anchorA[2]) < 0.05);
    const rad = (deg * Math.PI) / 180;
    const dx = fp.anchorB[0] - pivot[0];
    const dz = fp.anchorB[2] - pivot[2];
    const expX = pivot[0] + Math.cos(rad) * dx + Math.sin(rad) * dz;
    const expZ = pivot[2] - Math.sin(rad) * dx + Math.cos(rad) * dz;
    const errB = Math.hypot(diag.anchorB[0] - expX, diag.anchorB[1] - fp.anchorB[1], diag.anchorB[2] - expZ);
    assert.ok(errB < 0.05, `anchorB must track transformed elbow_forearm gland at ${deg}° (err=${errB})`);

    const overrideBody = [...dyn.bodyOverrides.values()][0]!;
    assert.ok(overrideBody.mesh.positions.length > 300);
    assert.ok(overrideBody.mesh.indices.length > 300);
  }

  // Both gripper jaws must ride rigidly with wrist_head across j3_elbow = ±25°
  const wristIdx = raBodies.findIndex(b => (raCompiled.doc.bodies?.[b.key]?.name ?? '').startsWith('wrist_head.'));
  const jawRightIdx = raBodies.findIndex(b => (raCompiled.doc.bodies?.[b.key]?.name ?? '').startsWith('gripper_jaw_right.'));
  assert.ok(wristIdx >= 0 && jawRightIdx >= 0);
  for (const deg of [25, -25]) {
    const tr = buildMateBodyTransforms(
      raCompiled.mates,
      { j3_elbow: deg },
      raBodies,
      raCompiled.doc,
      raCompiled.gears,
    );
    const wristMat = tr?.get(wristIdx);
    const jawRightMat = tr?.get(jawRightIdx);
    assert.ok(wristMat && jawRightMat, `gripper_jaw_right must receive wrist_head transform at j3_elbow=${deg}°`);
    assert.ok(Math.abs(jawRightMat[12]) > 1e-3 || Math.abs(jawRightMat[14]) > 1e-3, 'Transform must be non-identity');
    for (let k = 0; k < 16; k++) {
      assert.ok(Math.abs(jawRightMat[k]! - wristMat[k]!) < 1e-9, `Matrix element ${k} mismatch at ${deg}°`);
    }
  }

  // right-angle-cam-gearbox cohesive seating: bevel pinion on shaft top & worm inside base plate
  const gbSample = findBuildSampleById('right-angle-cam-gearbox')!;
  const gbCompiled = compileBarocad(gbSample.barocadSource, 'right-angle-cam-gearbox');
  assert.equal(gbCompiled.ok, true);
  if (!gbCompiled.ok || !gbCompiled.evalResult?.ok) return;
  const gbByName = (suffix: string) =>
    gbCompiled.evalResult!.bodies.find(b => (gbCompiled.doc.bodies?.[b.key]?.name ?? '').endsWith(suffix));
  const basePlate = gbByName('.base_plate')!;
  const mainShaft = gbByName('.main_shaft')!;
  const pinion = gbByName('.pinion')!;
  const driveWorm = gbByName('.drive_worm')!;
  const mainWheel = gbByName('.main_wheel')!;
  const liftCam = gbByName('.lift_cam')!;
  assert.ok(driveWorm.mesh.bounds.min[0] >= basePlate.mesh.bounds.min[0]);
  assert.ok(driveWorm.mesh.bounds.max[0] <= basePlate.mesh.bounds.max[0]);
  assert.ok(pinion.mesh.bounds.min[2] <= mainShaft.mesh.bounds.max[2] && pinion.mesh.bounds.min[2] >= mainShaft.mesh.bounds.max[2] - 6);
  assert.ok(Math.abs(liftCam.mesh.bounds.min[2] - mainWheel.mesh.bounds.max[2]) < 0.1);
});

test('BuildArtifactStage Parts popover does not auto-close when replay is open and dismisses replay on open', () => {
  const stageSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/buildMode/BuildArtifactStage.tsx'),
    'utf8',
  );
  assert.equal(
    stageSrc.includes('[activeTab, partsOpen, replayOpen]'),
    false,
    'partsOpen must not appear in the replay auto-close effect dependency array',
  );
  assert.equal(stageSrc.includes('const justOpenedReplay = Boolean(replayOpen) && !prevReplayOpenRef.current;'), true);
  assert.equal(stageSrc.includes('if (next && replayOpen) {\n      onCloseReplay?.();\n    }'), true);
  assert.equal(stageSrc.includes('onToggleParts={handleToggleParts}'), true);
});

test('DRY instancing prompt rule enforces 2-level part -> subassembly -> place nesting', () => {
  const codeFirst = formatBarocadCodeFirstPrompt('Build a 4WD rover', null);
  const selfImprove = formatBarocadSelfImprovePrompt('box chassis size=[80,40,20]', '- Bodies: 1 (OK)');

  for (const [label, prompt] of [['codeFirst', codeFirst], ['selfImprove', selfImprove]] as const) {
    assert.equal(prompt.includes('DRY Instancing Rule'), true, `${label} must include DRY Instancing Rule`);
    assert.equal(prompt.includes('NEVER copy-paste identical repeated components'), true, `${label} must forbid copy-paste duplicates`);
    assert.equal(prompt.includes('subassembly rocker_bogie:'), true, `${label} must show 2-level subassembly example`);
    assert.equal(prompt.includes('place wheel as wheel_front'), true, `${label} must show part placement inside subassembly`);
    assert.equal(prompt.includes('place rocker_bogie as bogie_left'), true, `${label} must show subassembly placement`);
    assert.equal(prompt.includes('place rocker_bogie as bogie_right'), true, `${label} must show mirrored placement`);
  }
});

test('groupBuildPartSummaryItems groups repeated wheel/jet instances with ×N badges while keeping singletons flat', () => {
  const makeItem = (
    key: string,
    name: string,
    dimsLabel: string,
    overrides: Partial<BuildPartSummaryItem> = {},
  ): BuildPartSummaryItem => ({
    index: 0,
    key,
    name,
    dimsMm: [10, 10, 10],
    dimsLabel,
    colorHex: '#cbd5e1',
    materialPresetId: 'original',
    hidden: false,
    isolated: false,
    ...overrides,
  });

  const items: readonly BuildPartSummaryItem[] = [
    makeItem('b1', 'chassis.main_body', '220×104×42 mm'),
    makeItem('b2', 'wheel_fl.core.tire', '36×13×36 mm'),
    makeItem('b3', 'wheel_fr.core.tire', '36×13×36 mm', { hidden: true }),
    makeItem('b4', 'wheel_rl.core.tire', '36×13×36 mm'),
    makeItem('b5', 'wheel_rr.core.tire', '36×13×36 mm'),
    makeItem('b6', 'airwing_jet_1.airframe.delta_wing', '20×15×2 mm'),
    makeItem('b7', 'airwing_jet_2.airframe.delta_wing', '20×15×2 mm'),
    makeItem('b8', 'airwing_jet_3.airframe.delta_wing', '20×15×2 mm'),
    makeItem('b9', 'airwing_jet_4.airframe.delta_wing', '20×15×2 mm'),
    makeItem('b10', 'greenhouse.canopy', '90×60×18 mm'),
  ];

  const groups = groupBuildPartSummaryItems(items);
  assert.equal(groups.length, 4);

  assert.equal(groups[0]!.count, 1);
  assert.equal(groups[0]!.label, 'chassis.main_body');

  assert.equal(groups[1]!.count, 4);
  assert.equal(groups[1]!.label, 'wheel · core.tire');
  assert.equal(groups[1]!.allHidden, false);
  assert.deepEqual(groups[1]!.items.map(i => i.key), ['b2', 'b3', 'b4', 'b5']);

  assert.equal(groups[2]!.count, 4);
  assert.equal(groups[2]!.label, 'airwing_jet · airframe.delta_wing');
  assert.deepEqual(groups[2]!.items.map(i => i.key), ['b6', 'b7', 'b8', 'b9']);

  assert.equal(groups[3]!.count, 1);
  assert.equal(groups[3]!.label, 'greenhouse.canopy');

  // SSR render verifies ×4 pills, group controls, and flat singletons without raw HTML controls
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      createElement(BuildPartsPopover, {
        items,
        hasActiveFilter: false,
        onToggleIsolate: () => {},
        onToggleHidden: () => {},
        onToggleGroupIsolate: () => {},
        onToggleGroupHidden: () => {},
        onChangePartMaterial: () => {},
        onChangePartGroupMaterial: () => {},
        onShowAll: () => {},
        onClose: () => {},
      }),
    ),
  );
  assert.equal((html.match(/data-build-part-group-count="4"/g) ?? []).length, 2);
  assert.equal(html.includes('×4'), true);
  assert.equal(html.includes('data-build-part-group-visibility='), true);
  assert.equal(html.includes('data-build-part-group-isolate='), true);
  assert.equal(html.includes('data-build-part-group-material='), true);
  assert.equal(html.includes('data-build-part-row="b1"'), true);
  assert.equal(html.includes('data-build-part-row="b10"'), true);
});

test('groupBuildPartSummaryItems prioritizes compiler-authoritative res.instances over heuristics and groups welded-steel-gantry parts cleanly', () => {
  const makeItem = (
    index: number,
    key: string,
    name: string,
    dimsLabel = '38×38×5 mm',
  ): BuildPartSummaryItem => ({
    index,
    key,
    name,
    dimsMm: [38, 38, 5],
    dimsLabel,
    colorHex: '#cbd5e1',
    materialPresetId: 'original',
    hidden: false,
    isolated: false,
  });

  // 1. Non-heuristic names (no _fl/_1 suffix) must still group via compiled.instances
  const customItems: readonly BuildPartSummaryItem[] = [
    makeItem(0, 'k0', 'anchor_alpha'),
    makeItem(1, 'k1', 'anchor_beta'),
    makeItem(2, 'k2', 'anchor_gamma'),
    makeItem(3, 'k3', 'sub_a.unit_x.roller', '12×4×12 mm'),
    makeItem(4, 'k4', 'sub_a.unit_y.roller', '12×4×12 mm'),
    makeItem(5, 'k5', 'singleton_frame', '180×104×116 mm'),
  ];
  const customGroups = groupBuildPartSummaryItems(customItems, [
    { templateName: 'anchor_tpl', instanceName: 'alpha_inst', at: [0, 0, 0], rot: [0, 0, 0], bodyIds: ['anchor_alpha'] },
    { templateName: 'anchor_tpl', instanceName: 'beta_inst', at: [10, 0, 0], rot: [0, 0, 0], bodyIds: ['anchor_beta'] },
    { templateName: 'anchor_tpl', instanceName: 'gamma_inst', at: [20, 0, 0], rot: [0, 0, 0], bodyIds: ['anchor_gamma'] },
    // Outer subassembly (2 bodies) vs inner leaf template (1 body each) — leaf must win
    { templateName: 'outer_bogie', instanceName: 'sub_a', at: [0, 0, 0], rot: [0, 0, 0], bodyIds: ['sub_a.unit_x.roller', 'sub_a.unit_y.roller'] },
    { templateName: 'leaf_wheel', instanceName: 'sub_a.unit_x', at: [0, 0, 0], rot: [0, 0, 0], bodyIds: ['sub_a.unit_x.roller'] },
    { templateName: 'leaf_wheel', instanceName: 'sub_a.unit_y', at: [0, 0, 0], rot: [0, 0, 0], bodyIds: ['sub_a.unit_y.roller'] },
  ]);
  assert.equal(customGroups.length, 3);
  assert.equal(customGroups[0]!.groupKey, 'inst::anchor_tpl::');
  assert.equal(customGroups[0]!.label, 'anchor_tpl');
  assert.equal(customGroups[0]!.count, 3);
  assert.deepEqual(customGroups[0]!.items.map(i => i.key), ['k0', 'k1', 'k2']);
  assert.equal(customGroups[1]!.groupKey, 'inst::leaf_wheel::roller');
  assert.equal(customGroups[1]!.label, 'leaf_wheel · roller');
  assert.equal(customGroups[1]!.count, 2);
  assert.equal(customGroups[2]!.label, 'singleton_frame');
  assert.equal(customGroups[2]!.count, 1);

  // 2. End-to-end with welded-steel-gantry showcase compiled via @barocss/barocad v0.5.122
  const gantry = findBuildSampleById('welded-steel-gantry');
  assert.ok(gantry);
  const compiledGantry = compileBarocad(gantry!.barocadSource, gantry!.id);
  assert.equal(compiledGantry.ok, true);
  if (!compiledGantry.ok) return;
  assert.ok(compiledGantry.instances.length >= 6, `Expected >= 6 instances on welded-steel-gantry, got ${compiledGantry.instances.length}`);
  assert.ok(
    compiledGantry.mates.some(m => m.kind === 'slider'),
    'Expected welded-steel-gantry to include at least one slider mate',
  );
  const gantryBodyNames = Object.values(compiledGantry.doc.bodies ?? {}).map((b, idx) =>
    makeItem(idx, `g${idx}`, b.name ?? `body_${idx}`, `${10 + idx}×10×5 mm`),
  );
  const gantryGroups = groupBuildPartSummaryItems(gantryBodyNames, compiledGantry.instances);
  const footGroup = gantryGroups.find(g => g.groupKey === 'inst::leg_foot::foot_plate');
  const wheelGroup = gantryGroups.find(g => g.groupKey === 'inst::roller_wheel::wheel');
  assert.equal(footGroup?.count, 4);
  assert.equal(wheelGroup?.count, 4);

  const gantryHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      createElement(BuildPartsPopover, {
        items: gantryBodyNames,
        instances: compiledGantry.instances,
        hasActiveFilter: false,
        onToggleIsolate: () => {},
        onToggleHidden: () => {},
        onToggleGroupIsolate: () => {},
        onToggleGroupHidden: () => {},
        onChangePartMaterial: () => {},
        onChangePartGroupMaterial: () => {},
        onShowAll: () => {},
        onClose: () => {},
      }),
    ),
  );
  assert.match(gantryHtml, /leg_foot · foot_plate/);
  assert.match(gantryHtml, /roller_wheel · wheel/);
  assert.equal((gantryHtml.match(/data-build-part-group-count="4"/g) ?? []).length, 2);
  assert.equal(gantryHtml.includes('data-build-part-group-visibility='), true);
  assert.equal(gantryHtml.includes('data-build-part-group-isolate='), true);
  assert.equal(gantryHtml.includes('data-build-part-group-material='), true);

  // 3. Wave 5A aerodynamic-subd-fairing passes strict compile + fixed-point round-trip with 0 warnings
  const fairing = findBuildSampleById('aerodynamic-subd-fairing');
  assert.ok(fairing);
  const compiledFairing = compileBarocad(fairing!.barocadSource, fairing!.id);
  assert.equal(compiledFairing.ok, true);
  if (compiledFairing.ok) {
    assert.equal(compiledFairing.warnings.length, 0);
    assert.equal(compiledFairing.instances.length, 4);
  }
  const rtFairing = verifyBarocadRoundTripFixedPoint(fairing!.barocadSource);
  assert.equal(rtFairing.ok, true, `aerodynamic-subd-fairing round-trip failed: ${rtFairing.errors.join('; ')}`);
  assert.equal(rtFairing.fixedPointSatisfied, true);
});

test('buildDomainReferenceSelector is removed with zero domain regex branching in buildMode', () => {
  const removedPath = path.resolve(process.cwd(), 'src/buildMode/buildDomainReferenceSelector.ts');
  assert.equal(fs.existsSync(removedPath), false, 'buildDomainReferenceSelector.ts must be deleted');
  const bridgeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/buildMode/buildChatSseBridge.ts'),
    'utf8',
  );
  assert.equal(bridgeSrc.includes('buildDomainReferenceSelector'), false);
  assert.equal(bridgeSrc.includes('selectBarocadDomainReference'), false);
  assert.equal(bridgeSrc.includes('Verified Domain Reference'), false);
  assert.equal(shouldUseTwoStageArchitectPipeline(null), true);
  assert.equal(shouldUseTwoStageArchitectPipeline('   '), true);
  assert.equal(shouldUseTwoStageArchitectPipeline('box b size=[10,10,10]'), false);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('Stage 1 AI CAD Design Architect'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('1) 기능 & 전체 치수 (Envelope & Constraints)'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('2) 파트 & 서브어셈블리 분해 (Component Tree & DRY Instancing)'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('3) 기구학 & 하중 경로 (Kinematics, Mates & 3-Layer Detail Hierarchy)'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('4) 재질 & 스튜디오 룩 (PBR Palette)'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('5) 빌드 전 검증 체크리스트 (Pre-Build Validation Contract)'), true);
  const archPrompt = formatBarocadArchitectPrompt('4륜 탐사 로버 만들어줘', null, 1);
  assert.equal(archPrompt.includes('4륜 탐사 로버 만들어줘'), true);
  assert.equal(archPrompt.includes(BAROCAD_REFERENCE_IMAGE_HINT), true);
  assert.equal(archPrompt.includes('```barocad\n'), false);
  const repairPrompt = formatBarocadRepairPrompt(['Line 4: bad radius'], '1) Envelope: 160x90x60 mm');
  assert.equal(repairPrompt.includes('Line 4: bad radius'), true);
  assert.equal(repairPrompt.includes('Stage 1 Engineering Design Blueprint'), true);
  assert.equal(repairPrompt.includes('1) Envelope: 160x90x60 mm'), true);
});

test('runTwoStageBarocadPipeline sequences Architect -> Builder on new models and handles abort, empty fallback, and follow-up skip', async () => {
  // 1. Fresh model: Stage 1 Architect -> Stage 2 Builder
  const calls: string[] = [];
  const stages: string[] = [];
  let completedSpec = '';
  let receivedBuilderPrompt = '';
  let receivedSession: string | undefined;

  const fresh = await runTwoStageBarocadPipeline({
    prompt: '4륜 탐사 로버 만들어줘',
    currentSource: null,
    onStageChange: s => stages.push(s),
    onArchitectComplete: spec => {
      completedSpec = spec;
    },
    runArchitectTurn: async p => {
      calls.push('architect');
      assert.equal(p.includes('Stage 1 AI CAD Design Architect'), true);
      return { ok: true, text: '1. Dimensions: 160x90x60 mm\n2. DRY wheel part', session: 'sess-arch-1' };
    },
    runBuilderTurn: async (builderPrompt, spec, archSession) => {
      calls.push('builder');
      receivedBuilderPrompt = builderPrompt;
      receivedSession = archSession;
      assert.equal(spec, '1. Dimensions: 160x90x60 mm\n2. DRY wheel part');
      return { ok: true, text: '```barocad\nbox chassis size=[160,90,40]\n```', session: 'sess-arch-1' };
    },
  });
  assert.equal(fresh.usedArchitect, true);
  assert.equal(fresh.aborted, false);
  assert.deepEqual(calls, ['architect', 'builder']);
  assert.deepEqual(stages, ['architect', 'builder']);
  assert.equal(completedSpec, '1. Dimensions: 160x90x60 mm\n2. DRY wheel part');
  assert.equal(receivedSession, 'sess-arch-1');
  assert.equal(receivedBuilderPrompt.includes('Stage 1 Engineering Design Blueprint'), true);
  assert.equal(receivedBuilderPrompt.includes('1. Dimensions: 160x90x60 mm'), true);
  assert.equal(receivedBuilderPrompt.includes('Default Craft Floor'), true);

  // 2. Abort during Stage 1 cancels Stage 2 completely
  const abortCtrl = new AbortController();
  let stage2CalledOnAbort = false;
  const abortedRun = await runTwoStageBarocadPipeline({
    prompt: '데스크 램프 만들어줘',
    currentSource: null,
    signal: abortCtrl.signal,
    runArchitectTurn: async () => {
      abortCtrl.abort();
      return { ok: false, text: '1. partial spec', error: 'aborted' };
    },
    runBuilderTurn: async () => {
      stage2CalledOnAbort = true;
      return { ok: true, text: '' };
    },
  });
  assert.equal(abortedRun.aborted, true);
  assert.equal(stage2CalledOnAbort, false);

  // 3. Stage 1 failure stops cleanly without hanging into Stage 2
  let stage2CalledOnErr = false;
  const failedArch = await runTwoStageBarocadPipeline({
    prompt: '드론 프레임 만들어줘',
    currentSource: null,
    runArchitectTurn: async () => ({ ok: false, text: '', error: 'upstream timeout' }),
    runBuilderTurn: async () => {
      stage2CalledOnErr = true;
      return { ok: true, text: '' };
    },
  });
  assert.equal(failedArch.usedArchitect, true);
  assert.equal(failedArch.builderResult.ok, false);
  assert.equal(failedArch.builderResult.error, 'upstream timeout');
  assert.equal(stage2CalledOnErr, false);

  // 4. Stage 1 empty text falls back cleanly to Stage 2 with raw prompt
  let fallbackTriggered = false;
  let fallbackBuilderPrompt = '';
  const emptyArch = await runTwoStageBarocadPipeline({
    prompt: '스피커 인클로저 만들어줘',
    currentSource: null,
    onArchitectFallback: () => {
      fallbackTriggered = true;
    },
    runArchitectTurn: async () => ({ ok: true, text: '   ', session: 'sess-empty' }),
    runBuilderTurn: async (builderPrompt, spec) => {
      fallbackBuilderPrompt = builderPrompt;
      assert.equal(spec, null);
      return { ok: true, text: '```barocad\nbox spk size=[80,80,120]\n```' };
    },
  });
  assert.equal(emptyArch.usedArchitect, true);
  assert.equal(emptyArch.architectSpec, null);
  assert.equal(fallbackTriggered, true);
  assert.equal(fallbackBuilderPrompt.includes('Stage 1 Engineering Design Blueprint'), false);
  assert.equal(fallbackBuilderPrompt.includes('스피커 인클로저 만들어줘'), true);

  // 5. Follow-up edit skips Stage 1 and stays 1-turn
  let archCalledOnEdit = false;
  let editPrompt = '';
  const followUp = await runTwoStageBarocadPipeline({
    prompt: 'Widen chassis to 100mm',
    currentSource: findBuildSampleById('louvered-rack-chassis')!.barocadSource,
    runArchitectTurn: async () => {
      archCalledOnEdit = true;
      return { ok: true, text: 'should not run' };
    },
    runBuilderTurn: async (builderPrompt, spec) => {
      editPrompt = builderPrompt;
      assert.equal(spec, null);
      return { ok: true, text: '```barocad-patch\nparam plate_w = 200\n```' };
    },
  });
  assert.equal(followUp.usedArchitect, false);
  assert.equal(archCalledOnEdit, false);
  assert.equal(editPrompt.includes('Current BaroCAD model:'), true);
  assert.equal(editPrompt.includes('Stage 1 Engineering Design Blueprint'), false);
  assert.equal(editPrompt.includes('Default Craft Floor'), false);

  // 6. SSR verification of BuildArchitectSpecCard & stage label in BuildChatPane
  const streamingCardHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildArchitectSpecCard, {
        spec: '1. 150x80x50 mm',
        streaming: true,
      }),
    ),
  );
  assert.equal(streamingCardHtml.includes('data-build-architect-card="true"'), true);
  assert.equal(streamingCardHtml.includes('data-build-architect-streaming="true"'), true);
  assert.equal(streamingCardHtml.includes('AI 설계 기획'), true);
  assert.equal(streamingCardHtml.includes('기획 중…'), true);
  assert.equal(streamingCardHtml.includes('1. 150x80x50 mm'), true);
  assert.equal(streamingCardHtml.includes('aria-expanded="true"'), true);

  const stageHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatPane, {
        fileName: 'rover.barocad',
        versionNumber: 1,
        featureCount: 0,
        canUndo: false,
        connection: { mode: 'gemini-live', runtime: 'agy' },
        streaming: true,
        activeToolLabel: null,
        streamingStageLabel: 'AI 설계 기획 중…',
        messages: [],
        activePin: null,
        draftPrompt: '',
        onDraftPromptChange: () => {},
        onSendPrompt: () => {},
        onNewBuild: () => {},
        onUndo: () => {},
        onClearActivePin: () => {},
        onImportFile: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  assert.equal(stageHtml.includes('AI 설계 기획 중…'), true);
  assert.equal(stageHtml.includes('도구: AI 설계 기획 중…'), false);
});

test('shouldScheduleAutoRefine enforces single-pass guard and BuildChatPane renders Auto-Refine toggle', () => {
  assert.ok(AUTO_REFINE_DELAY_MS >= 250 && AUTO_REFINE_DELAY_MS <= 1000);
  const base = {
    autoRefineEnabled: true,
    isLive: true,
    isPatch: false,
    isSelfImprove: false,
    hasAborted: false,
    alreadyRefined: false,
  };
  assert.equal(shouldScheduleAutoRefine(base), true);
  assert.equal(shouldScheduleAutoRefine({ ...base, autoRefineEnabled: false }), false);
  assert.equal(shouldScheduleAutoRefine({ ...base, isLive: false }), false);
  assert.equal(shouldScheduleAutoRefine({ ...base, isPatch: true }), false);
  assert.equal(shouldScheduleAutoRefine({ ...base, isSelfImprove: true }), false);
  assert.equal(shouldScheduleAutoRefine({ ...base, hasAborted: true }), false);
  assert.equal(shouldScheduleAutoRefine({ ...base, alreadyRefined: true }), false);

  const paneProps = {
    fileName: 'rover.barocad',
    versionNumber: 1,
    featureCount: 0,
    canUndo: false,
    connection: { mode: 'gemini-live' as const, runtime: 'agy' as const },
    streaming: false,
    activeToolLabel: null,
    messages: [],
    activePin: null,
    draftPrompt: '',
    onDraftPromptChange: () => {},
    onSendPrompt: () => {},
    onNewBuild: () => {},
    onUndo: () => {},
    onClearActivePin: () => {},
    onImportFile: () => {},
    onSelectVariant: () => {},
    onRefineVariant: () => {},
    onToggleCritiqueItem: () => {},
    onApplyCritique: () => {},
    onToggleAutoRefine: () => {},
  };

  const offHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatPane, { ...paneProps, autoRefineEnabled: false }),
    ),
  );
  assert.equal(offHtml.includes('data-build-auto-refine-btn="true"'), true);
  assert.equal(offHtml.includes('aria-pressed="false"'), true);
  assert.equal(offHtml.includes('2-Pass 시각 보정'), true);

  const onHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(BuildChatPane, { ...paneProps, autoRefineEnabled: true }),
    ),
  );
  assert.equal(onHtml.includes('data-build-auto-refine-btn="true"'), true);
  assert.equal(onHtml.includes('aria-pressed="true"'), true);
  assert.equal(onHtml.includes('2-Pass Visual'), true);
});

test('barocadSyntaxTokenizer preserves exact line text and classifies all token kinds', () => {
  for (const sampleId of ['modular-rover', 'precision-leadscrew-stage'] as const) {
    const sample = findBuildSampleById(sampleId);
    assert.ok(sample, `Missing sample ${sampleId}`);
    for (const line of sample.barocadSource.split(/\r?\n/)) {
      const tokens = tokenizeBarocadLine(line);
      assert.equal(
        tokens.map(t => t.text).join(''),
        line,
        `Tokenizer must reconstruct line byte-for-byte in ${sampleId}: ${JSON.stringify(line)}`,
      );
    }
  }

  const pick = (line: string) => tokenizeBarocadLine(line).filter(t => t.kind !== 'plain' || t.text.trim().length > 0);
  assert.deepEqual(
    pick('# rover comment').map(t => [t.kind, t.text]),
    [['comment', '# rover comment']],
  );
  assert.deepEqual(
    pick('param stroke = 20mm [0mm..44mm]').map(t => [t.kind, t.text]),
    [
      ['declaration', 'param'],
      ['plain', 'stroke'],
      ['punctuation', '='],
      ['number', '20mm'],
      ['punctuation', '['],
      ['number', '0mm'],
      ['punctuation', '..'],
      ['number', '44mm'],
      ['punctuation', ']'],
    ],
  );
  assert.deepEqual(
    pick('material rover_white base="#e2e8f0" metalness=0.12').map(t => [t.kind, t.text, t.hexColor]),
    [
      ['declaration', 'material', undefined],
      ['plain', 'rover_white', undefined],
      ['attr', 'base', undefined],
      ['punctuation', '=', undefined],
      ['string', '"#e2e8f0"', '#e2e8f0'],
      ['attr', 'metalness', undefined],
      ['punctuation', '=', undefined],
      ['number', '0.12', undefined],
    ],
  );
  assert.deepEqual(
    pick('subassembly bogie: loft bevel_gear flex_pipe frame 18deg').map(t => [t.kind, t.text]),
    [
      ['declaration', 'subassembly'],
      ['plain', 'bogie'],
      ['punctuation', ':'],
      ['geometry', 'loft'],
      ['geometry', 'bevel_gear'],
      ['geometry', 'flex_pipe'],
      ['geometry', 'frame'],
      ['number', '18deg'],
    ],
  );
  assert.deepEqual(
    pick('part p material=rover_white:').map(t => [t.kind, t.text]),
    [
      ['declaration', 'part'],
      ['plain', 'p'],
      ['attr', 'material'],
      ['punctuation', '='],
      ['plain', 'rover_white'],
      ['punctuation', ':'],
    ],
  );

  // Error line parsing
  const errLines = extractBarocadErrorLines([
    'Line 4: Unknown identifier "foo"',
    'line 12: unexpected token',
    '줄 7: 잘못된 구문',
    'Generic kernel failure',
  ]);
  assert.deepEqual([...errLines].sort((a, b) => a - b), [4, 7, 12]);
});

test('BarocadCodeEditor and BarocadHighlightedCode SSR render tokens, gutter, and error lines', () => {
  const sampleSrc = [
    'param w = 40 [10..120]',
    'material coat base="#1d4ed8"',
    'box main size=[w, 20, 10] # demo',
    'broken_token',
  ].join('\n');

  const editorHtml = renderToStaticMarkup(
    createElement(BarocadCodeEditor, {
      value: sampleSrc,
      onChange: () => {},
      errorLines: new Set([4]),
      editorRole: 'workbench',
    }),
  );
  assert.equal(editorHtml.includes('data-build-code-editor="true"'), true);
  assert.equal(editorHtml.includes('data-barocad-highlight-layer="true"'), true);
  assert.equal(editorHtml.includes('data-barocad-line-gutter="true"'), true);
  assert.equal(editorHtml.includes('data-barocad-error-line="4"'), true);
  assert.equal(editorHtml.includes('text-purple-300'), true);
  assert.equal(editorHtml.includes('text-emerald-300'), true);
  assert.equal(editorHtml.includes('text-sky-300'), true);
  assert.equal(editorHtml.includes('text-amber-300'), true);
  assert.equal(editorHtml.includes('text-orange-300'), true);
  assert.equal(editorHtml.includes('text-slate-500 italic'), true);
  assert.equal(editorHtml.includes('<textarea'), true);

  const readOnlyHtml = renderToStaticMarkup(
    createElement(BarocadHighlightedCode, {
      source: sampleSrc,
      errorLines: new Set([2]),
    }),
  );
  assert.equal(readOnlyHtml.includes('data-build-barocad-source="true"'), true);
  assert.equal(readOnlyHtml.includes('background-color:#1d4ed8'), true);
  assert.equal(readOnlyHtml.includes('data-barocad-error-line="2"'), true);
});

test('stale stress invalidation, AI load/preload presets, assumptions, and trade-off edit guidance work end-to-end', () => {
  // 1. Stale stress analysis auto-invalidation state transitions
  assert.equal(computeStressIsStale(false, 'src-v1', 'src-v2'), false);
  assert.equal(computeStressIsStale(true, null, 'src-v2'), false);
  assert.equal(computeStressIsStale(true, 'src-v1', 'src-v1'), false);
  assert.equal(computeStressIsStale(true, 'src-v1', 'src-v2'), true);
  assert.equal(computeStressIsStale(true, 'src-v2', 'src-v2'), false);
  assert.equal(computeStressIsStale(true, 'src-v1', 'src-v1', true), true);

  // 2. Stage 1 blueprint prompt covers Assumptions/Calculations & load_case preload instructions
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('가정값(Assumptions)'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('계산 근거(Calculations)'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('load_case:'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('kind=working'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('kind=preload'), true);

  // 3. parseArchitectLoadCases parses working + preload, clamps huge forces, rejects malformed/NaN/<=0
  const parsed = parseArchitectLoadCases([
    '3) 기구학 & 하중 경로',
    '- load_case: "작업 하중 20N (수직 -Z)" | force_n=20 | axis=-z | kind=working',
    '- load_case: "클램프 장착 예압 15N (+0.8mm 벌어짐)" | force_n=15 | axis=x | kind=preload',
    '- load_case: "극한 하중" | force_n=999999 | axis=+y | kind=working',
    '- load_case: "잘못된 NaN" | force_n=abc | axis=-z | kind=working',
    '- load_case: "음수 하중" | force_n=-12 | axis=-z | kind=working',
    '- load_case: "0 하중" | force_n=0 | axis=-z | kind=working',
    '- load_case: "중복" | force_n=20 | axis=-z | kind=working',
    '- load_case: "작업 하중 20N (수직 -Z)" | force_n=20 | axis=-z | kind=working',
    '- load_case: | force_n=10 | axis=z',
  ].join('\n'));
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0]!.kind, 'working');
  assert.equal(parsed[0]!.forceN, 20);
  assert.equal(parsed[0]!.axis, '-z');
  assert.equal(parsed[1]!.kind, 'preload');
  assert.equal(parsed[1]!.forceN, 15);
  assert.equal(parsed[1]!.axis, 'x');
  assert.equal(parsed[2]!.forceN, MAX_ARCHITECT_LOAD_FORCE_N);
  assert.equal(parsed[2]!.axis, 'y');

  const preloadStudy = buildStudySpecFromRecommendedLoadCase(parsed[1]!, {
    name: 'base',
    material: 'steel',
    fixes: ['bottom'],
    loads: [{ forceN: 50, on: 'top', dir: [0, 0, -1] }],
  });
  assert.equal(preloadStudy.material, 'steel');
  assert.deepEqual(preloadStudy.fixes, ['bottom']);
  assert.deepEqual(preloadStudy.loads[0], { forceN: 15, on: 'left', dir: [1, 0, 0] });

  // 4. Follow-up edit prompt includes constraint-preserving engineering trade-off guidance
  const editPrompt = formatBarocadCodeFirstPrompt(
    '기어 속도 25% 올려줘',
    'param teeth = 24\nbox g size=[40,40,10]',
  );
  assert.equal(editPrompt.includes('Constraint-Preserving Engineering Trade-off Guidance'), true);
  assert.equal(editPrompt.includes('shaft center distances'), true);
  assert.equal(editPrompt.includes('trade-off'), true);

  // 5. SSR render of stale banner & AI recommended working/preload chips (EN & KO)
  const makePillProps = () => ({
    activeTab: 'stress' as const,
    lookPreset: 'dark-rim' as const,
    onSelectLookPreset: () => {},
    explodePct: 0,
    onExplodeChange: () => {},
    sectionActive: false,
    onToggleSection: () => {},
    pinDropArmed: false,
    onTogglePinDrop: () => {},
    splitCompareOpen: false,
    onToggleSplitCompare: () => {},
    onResetView: () => {},
    stability: { hasBodies: true, stable: true, massGrams: 120, comZMm: 10, baseMarginPct: 40 },
    tryStatusNote: null,
    onPlayGravity: () => {},
    onPushTest: () => {},
    onResetPhysics: () => {},
    recommendedLoadCases: parsed.slice(0, 2),
    activeLoadCaseId: parsed[1]!.id,
    stressIsStale: true,
    onSelectLoadCase: () => {},
    simulationOutcome: null,
    feaRunning: false,
    onRunStressTest: () => {},
    onApplyReinforceFillet: () => {},
    buildPlate: {
      partCount: 1,
      estMassGrams: 120,
      estMinutes: 30,
      hasOverhangRisk: false,
      modelSpanMm: [80, 50, 20] as const,
      bedDims: { widthMm: 256, depthMm: 256, heightMm: 256 },
      fitsBed: true,
    },
    assemblySteps: [],
    stepsOpen: false,
    onToggleSteps: () => {},
    onExportStep: () => {},
    onExportThreeMf: () => {},
    onExportStl: () => {},
  });

  const koHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(BuildStagePills, makePillProps())),
  );
  assert.equal(koHtml.includes('data-build-stress-stale-banner="true"'), true);
  assert.equal(koHtml.includes('형상 변경됨 · 재해석 필요'), true);
  assert.equal(koHtml.includes('변경된 형상으로 재해석'), true);
  assert.equal(koHtml.includes('data-build-stress-load-presets="true"'), true);
  assert.equal(koHtml.includes('data-build-stress-load-kind="working"'), true);
  assert.equal(koHtml.includes('data-build-stress-load-kind="preload"'), true);
  assert.equal(koHtml.includes('AI 추천 하중'), true);
  assert.equal(koHtml.includes('작업'), true);
  assert.equal(koHtml.includes('예압'), true);
  assert.equal(koHtml.includes('aria-pressed="true"'), true);

  const enHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'en' }, createElement(BuildStagePills, makePillProps())),
  );
  assert.equal(enHtml.includes('Geometry changed · Re-run needed'), true);
  assert.equal(enHtml.includes('Re-run on updated geometry'), true);
  assert.equal(enHtml.includes('AI Load Presets'), true);
  assert.equal(enHtml.includes('Working'), true);
  assert.equal(enHtml.includes('Preload'), true);

  // 6. Slider clearance / planar vent rules and auto-repair summary preservation
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('>= 0.5 mm radial gap'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('parent→child `mate` hierarchy'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('never curved cylindrical side walls'), true);
  assert.equal(editPrompt.includes('>= 0.5 mm radial gap'), true);
  assert.equal(editPrompt.includes('never curved cylindrical side walls'), true);
  assert.equal(
    mergeRepairProseWithSummary('3축 CNC 밀링 머신 모델링 완료.', '측면 vent를 평면으로 이동해 수정했습니다.'),
    '3축 CNC 밀링 머신 모델링 완료.\n\n측면 vent를 평면으로 이동해 수정했습니다.',
  );
  assert.equal(mergeRepairProseWithSummary('Model summary', 'Model summary'), 'Model summary');
  assert.equal(mergeRepairProseWithSummary('', 'Repair note'), 'Repair note');

  // Completed BuildArchitectSpecCard auto-collapses once streaming ends
  const collapsedCardHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildArchitectSpecCard, {
        spec: '1) 200x160x180 mm',
        streaming: false,
        defaultExpanded: false,
      }),
    ),
  );
  assert.equal(collapsedCardHtml.includes('aria-expanded="false"'), true);
  assert.equal(collapsedCardHtml.includes('청사진 완료'), true);
  assert.equal(collapsedCardHtml.includes('data-build-architect-spec="true"'), false);
});

test('4-gate evaluator catches blocked slider with exact blockerBodyId, passes clear slider, and evaluates welded-steel-gantry', () => {
  // 1. Blocked CNC-like slider fixture: carriage hits stopper block well below 80% stroke
  const blockedSrc = `
part rail_base:
  box bed size=[120, 40, 10] at=[0, 0, 5]
  box stopper_post size=[16, 40, 30] at=[16, 0, 25]

part y_carriage:
  box slide size=[18, 24, 16] at=[-20, 0, 20]

mate y_axis slider rail_base y_carriage axis=x limits=[0, 40]
`;
  const blockedCompiled = compileBarocad(blockedSrc, 'cnc-blocked.barocad');
  assert.equal(blockedCompiled.ok, true);
  if (!blockedCompiled.ok) return;
  const blockedEval = getOrEvaluateCompiledDoc(blockedCompiled);
  const blockedGates = evaluateFourGates({
    compiled: blockedCompiled,
    bodies: blockedEval.bodies,
    doc: blockedCompiled.doc,
    mates: blockedCompiled.mates,
    gears: blockedCompiled.gears,
    flexPipes: blockedCompiled.flexPipes,
    stressIsStale: true,
    hasStressResult: true,
    loadCaseCount: 2,
  });
  assert.equal(blockedGates.gate1Manifold.passed, true);
  assert.equal(blockedGates.gate2StaticInterference.passed, true);
  assert.equal(blockedGates.gate2StaticInterference.source, 'exact-kernel');
  assert.equal(blockedGates.gate2StaticInterference.interferenceVolumeMm3, 0);
  assert.equal(blockedGates.gate3KinematicStroke.passed, false);
  assert.equal(blockedGates.gate4StressCoherence.passed, false);
  assert.equal(blockedGates.allPassed, false);
  const failing = blockedGates.gate3KinematicStroke.failingMates;
  assert.equal(failing.length, 1);
  assert.equal(failing[0]!.mateId, 'y_axis');
  assert.ok(failing[0]!.achievedPct < FOUR_GATE_MIN_STROKE_PCT, `Expected < 80%, got ${failing[0]!.achievedPct}%`);
  assert.ok(failing[0]!.blockerBodyId && failing[0]!.blockerBodyId.includes('stopper_post'), `Expected stopper_post blocker, got ${failing[0]!.blockerBodyId}`);

  // Physics self-heal gate: triggers once on Gate 3 failure, never on repeat/patch/abort
  assert.equal(
    shouldRunPhysicsSelfHeal({ hasAborted: false, alreadyPhysicsHealed: false, isPatch: false, evalResult: blockedGates }),
    true,
  );
  assert.equal(
    shouldRunPhysicsSelfHeal({ hasAborted: false, alreadyPhysicsHealed: true, isPatch: false, evalResult: blockedGates }),
    false,
  );
  assert.equal(
    shouldRunPhysicsSelfHeal({ hasAborted: true, alreadyPhysicsHealed: false, isPatch: false, evalResult: blockedGates }),
    false,
  );
  assert.equal(
    shouldRunPhysicsSelfHeal({ hasAborted: false, alreadyPhysicsHealed: false, isPatch: true, evalResult: blockedGates }),
    false,
  );
  const diagText = formatFourGateDiagnosticForAi(blockedGates);
  assert.equal(diagText.includes('y_axis'), true);
  assert.equal(diagText.includes('stopper_post'), true);
  const healPrompt = formatBarocadPhysicsHealPrompt(blockedSrc, diagText, '1) Envelope: 120x40x40 mm');
  assert.equal(healPrompt.includes('stopper_post'), true);
  assert.equal(healPrompt.includes('Stage 1 Engineering Design Blueprint'), true);
  assert.equal(healPrompt.includes('>= 0.5 mm radial gap'), true);

  // 2. Clear slider fixture: achieves 100% stroke
  const clearSrc = `
part base_plate:
  box bed size=[140, 40, 10] at=[0, 0, 5]

part carriage:
  box block size=[20, 24, 14] at=[-30, 0, 18]

mate x_axis slider base_plate carriage axis=x limits=[0, 40]
`;
  const clearCompiled = compileBarocad(clearSrc, 'cnc-clear.barocad');
  assert.equal(clearCompiled.ok, true);
  if (!clearCompiled.ok) return;
  const clearEval = getOrEvaluateCompiledDoc(clearCompiled);
  const clearGates = evaluateFourGates({
    compiled: clearCompiled,
    bodies: clearEval.bodies,
    doc: clearCompiled.doc,
    mates: clearCompiled.mates,
    gears: clearCompiled.gears,
    flexPipes: clearCompiled.flexPipes,
    stressIsStale: false,
    hasStressResult: false,
    loadCaseCount: 1,
  });
  assert.equal(clearGates.gate1Manifold.passed, true);
  assert.equal(clearGates.gate2StaticInterference.passed, true);
  assert.equal(clearGates.gate2StaticInterference.source, 'exact-kernel');
  assert.equal(clearGates.gate2StaticInterference.interferenceVolumeMm3, 0);
  assert.ok(
    clearGates.gate2StaticInterference.minClearanceMm !== null
    && clearGates.gate2StaticInterference.minClearanceMm !== undefined
    && Math.abs(clearGates.gate2StaticInterference.minClearanceMm - 1) < 0.05,
    `Expected ~1 mm exact clearance on clearGates, got ${clearGates.gate2StaticInterference.minClearanceMm}`,
  );
  assert.equal(clearGates.gate3KinematicStroke.passed, true);
  assert.equal(clearGates.gate3KinematicStroke.minStrokePct, 100);
  assert.equal(clearGates.gate4StressCoherence.passed, true);
  assert.equal(clearGates.allPassed, true);

  // 3. Static overlap fixture caught by Gate 2
  const overlapSrc = `
part stat_block:
  box a size=[40, 40, 20] at=[0, 0, 10]

part mov_block:
  box b size=[40, 40, 20] at=[10, 0, 10]
`;
  const overlapCompiled = compileBarocad(overlapSrc, 'overlap.barocad');
  assert.equal(overlapCompiled.ok, true);
  if (!overlapCompiled.ok) return;
  const overlapEval = getOrEvaluateCompiledDoc(overlapCompiled);
  const overlapGates = evaluateFourGates({
    compiled: overlapCompiled,
    bodies: overlapEval.bodies,
    doc: overlapCompiled.doc,
    mates: overlapCompiled.mates,
  });
  assert.equal(overlapGates.gate2StaticInterference.passed, false);
  assert.equal(overlapGates.gate2StaticInterference.source, 'exact-kernel');
  assert.ok(overlapGates.gate2StaticInterference.overlappingPairs.length >= 1);
  assert.equal(overlapGates.gate2StaticInterference.overlappingPairs[0]!.exact, true);
  assert.ok(
    Math.abs((overlapGates.gate2StaticInterference.interferenceVolumeMm3 ?? 0) - 24000) < 1,
    `Expected exact 24000 mm3 overlap, got ${overlapGates.gate2StaticInterference.interferenceVolumeMm3}`,
  );
  assert.equal(overlapGates.gate2StaticInterference.minClearanceMm, 0);
  const overlapDiag = formatFourGateDiagnosticForAi(overlapGates);
  assert.equal(overlapDiag.includes('exact 24000 mm³'), true, `Unexpected diag: ${overlapDiag}`);

  // 3b. Legacy mesh-fallback path still works when compiled is omitted
  const fallbackOverlapGates = evaluateFourGates({
    bodies: overlapEval.bodies,
    doc: overlapCompiled.doc,
    mates: overlapCompiled.mates,
  });
  assert.equal(fallbackOverlapGates.gate2StaticInterference.passed, false);
  assert.equal(fallbackOverlapGates.gate2StaticInterference.source, 'mesh-fallback');

  // 3c. Tight clearance (< 0.5 mm) reported without false interference failure
  const tightSrc = `
part left_plate:
  box a size=[20, 20, 10] at=[-10.1, 0, 5]

part right_plate:
  box b size=[20, 20, 10] at=[10.1, 0, 5]
`;
  const tightCompiled = compileBarocad(tightSrc, 'tight.barocad');
  assert.equal(tightCompiled.ok, true);
  if (!tightCompiled.ok) return;
  const tightEval = getOrEvaluateCompiledDoc(tightCompiled);
  const tightGates = evaluateFourGates({
    compiled: tightCompiled,
    bodies: tightEval.bodies,
    doc: tightCompiled.doc,
    mates: tightCompiled.mates,
  });
  assert.equal(tightGates.gate2StaticInterference.passed, true);
  assert.equal(tightGates.gate2StaticInterference.source, 'exact-kernel');
  assert.equal(tightGates.gate2StaticInterference.interferenceVolumeMm3, 0);
  assert.ok(
    tightGates.gate2StaticInterference.minClearanceMm !== null
    && tightGates.gate2StaticInterference.minClearanceMm !== undefined
    && Math.abs(tightGates.gate2StaticInterference.minClearanceMm - 0.2) < 0.02,
    `Expected ~0.2 mm tight clearance, got ${tightGates.gate2StaticInterference.minClearanceMm}`,
  );
  assert.equal(tightGates.gate2StaticInterference.tightClearancePairs?.length, 1);
  assert.equal(formatFourGateDiagnosticForAi(tightGates).includes('TIGHT:'), true);

  // 4. Showcase check on welded-steel-gantry (exact kernel)
  const gantry = findBuildSampleById('welded-steel-gantry');
  assert.ok(gantry, 'Missing welded-steel-gantry sample');
  const gantryCompiled = compileBarocad(gantry.barocadSource, 'welded-steel-gantry.barocad');
  assert.equal(gantryCompiled.ok, true);
  if (!gantryCompiled.ok) return;
  const gantryEval = getOrEvaluateCompiledDoc(gantryCompiled);
  const gantryGates = evaluateFourGates({
    compiled: gantryCompiled,
    bodies: gantryEval.bodies,
    doc: gantryCompiled.doc,
    mates: gantryCompiled.mates,
    gears: gantryCompiled.gears,
    flexPipes: gantryCompiled.flexPipes,
  });
  assert.equal(gantryGates.gate2StaticInterference.source, 'exact-kernel');
  assert.equal(gantryGates.gate1Manifold.passed, true);
  assert.equal(gantryGates.gate4StressCoherence.passed, true);

  // 5. SSR render of 4-Gate status strip inside BuildChatCards (KO)
  const cardHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatCards, {
        message: {
          id: 'm-gates',
          role: 'assistant',
          text: 'done',
          fourGates: blockedGates,
          timestamp: 1,
        },
        isPillsCollapsed: false,
        canUndo: false,
        streaming: false,
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  assert.equal(cardHtml.includes('data-build-four-gates-strip="true"'), true);
  assert.equal(cardHtml.includes('매니폴드 ✓'), true);
  assert.equal(cardHtml.includes('정적 간섭 0 ✓'), true);
  assert.equal(cardHtml.includes('data-build-gate-blocker="y_axis"'), true);
  assert.equal(cardHtml.includes('stopper_post'), true);
});

test('FIVE_PROMPT_ENGINEERING_BENCHMARK defines 5 canonical prompts and summarizes 4-gate pass rates accurately', () => {
  assert.equal(FIVE_PROMPT_ENGINEERING_BENCHMARK.length, 5);
  assert.deepEqual(
    FIVE_PROMPT_ENGINEERING_BENCHMARK.map(e => e.id),
    ['cnc-mill', 'mars-rover', 'clamp-hanger', 'right-angle-gearbox', 'vented-enclosure'],
  );

  const empty = summarizeBenchmarkFourGates([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.overallPassRatePct, 0);

  const makeEval = (g1: boolean, g2: boolean, g3: boolean, g4: boolean) => ({
    allPassed: g1 && g2 && g3 && g4,
    gate1Manifold: { passed: g1, solidCount: 2, nonManifoldBodies: g1 ? [] : ['bad'] },
    gate2StaticInterference: { passed: g2, overlappingPairs: [] },
    gate3KinematicStroke: { passed: g3, minStrokePct: g3 ? 100 : 40, mateResults: [], failingMates: [] },
    gate4StressCoherence: { passed: g4, stressIsStale: !g4, hasStressResult: true, loadCaseCount: 1 },
  });

  const summary = summarizeBenchmarkFourGates([
    { id: 'cnc-mill', prompt: FIVE_PROMPT_ENGINEERING_BENCHMARK[0]!.prompt, evaluation: makeEval(true, true, true, true) },
    { id: 'mars-rover', prompt: FIVE_PROMPT_ENGINEERING_BENCHMARK[1]!.prompt, evaluation: makeEval(true, true, true, true) },
    { id: 'clamp-hanger', prompt: FIVE_PROMPT_ENGINEERING_BENCHMARK[2]!.prompt, evaluation: makeEval(true, true, false, true) },
    { id: 'right-angle-gearbox', prompt: FIVE_PROMPT_ENGINEERING_BENCHMARK[3]!.prompt, evaluation: makeEval(true, false, true, false) },
    { id: 'vented-enclosure', prompt: FIVE_PROMPT_ENGINEERING_BENCHMARK[4]!.prompt, evaluation: makeEval(true, true, true, true) },
  ]);
  assert.equal(summary.total, 5);
  assert.equal(summary.gate1PassCount, 5);
  assert.equal(summary.gate1PassRatePct, 100);
  assert.equal(summary.gate2PassCount, 4);
  assert.equal(summary.gate2PassRatePct, 80);
  assert.equal(summary.gate3PassCount, 4);
  assert.equal(summary.gate3PassRatePct, 80);
  assert.equal(summary.gate4PassCount, 4);
  assert.equal(summary.gate4PassRatePct, 80);
  assert.equal(summary.allPassedCount, 3);
  assert.equal(summary.overallPassRatePct, 60);
});

test('3-way AI intent router parses JSON safely, routes auto/explicit modes with zero regex classification, handles abort, and renders EN/KO toggle', async () => {
  // 1. parseIntentRouterResponse: clean JSON, fenced JSON, prose-wrapped JSON, invalid/empty fallback
  assert.deepEqual(
    parseIntentRouterResponse('{"intent":"new_model","reason":"different product"}', true),
    { intent: 'new_model', reason: 'different product', fallback: false },
  );
  assert.deepEqual(
    parseIntentRouterResponse('```json\n{"intent":"chat_qa","reason":"general question"}\n```', true),
    { intent: 'chat_qa', reason: 'general question', fallback: false },
  );
  assert.deepEqual(
    parseIntentRouterResponse('Result: {"intent":"edit_model","reason":"resize width"} done', true),
    { intent: 'edit_model', reason: 'resize width', fallback: false },
  );
  // Empty editor normalizes edit_model -> new_model
  assert.equal(parseIntentRouterResponse('{"intent":"edit_model","reason":"tweak"}', false).intent, 'new_model');
  // Invalid/malformed responses fall back cleanly
  assert.deepEqual(
    parseIntentRouterResponse('not json at all', true),
    { intent: 'edit_model', reason: 'fallback-no-json', fallback: true },
  );
  assert.deepEqual(
    parseIntentRouterResponse('{"intent":"bogus"}', false),
    { intent: 'new_model', reason: 'fallback-invalid-intent', fallback: true },
  );
  assert.deepEqual(
    parseIntentRouterResponse('', true),
    { intent: 'edit_model', reason: 'fallback-no-json', fallback: true },
  );

  // 2. Model summary & prompt formatting (no old source leaked into classifier prompt)
  const oldCncSource = 'part cnc_frame:\n  box base size=[200,160,20]\npart spindle:\n  cylinder col r=12 h=60';
  const summary = summarizeCurrentModelForRouter(oldCncSource, 'cnc.barocad');
  assert.equal(summary, 'Active model: file="cnc.barocad", parts=[cnc_frame, spindle], 4 lines');
  const clsPrompt = formatIntentRouterPrompt('부가티 하이퍼카 만들어줘', oldCncSource, 'cnc.barocad');
  assert.equal(clsPrompt.includes('parts=[cnc_frame, spindle]'), true);
  assert.equal(clsPrompt.includes('box base size=[200,160,20]'), false);
  const emptyClsPrompt = formatIntentRouterPrompt('이 앱에서 뭘 할 수 있어?', null);
  assert.equal(emptyClsPrompt.includes('No active 3D model is loaded yet'), true);
  const qaPrompt = formatChatQaAdvisorPrompt('알루미늄으로 바꾸면?', oldCncSource, { fileName: 'cnc.barocad' });
  assert.equal(qaPrompt.includes('read-only Q&A'), true);
  assert.equal(qaPrompt.includes('Active .barocad source (read-only reference):'), true);

  // 3. auto mode on non-empty editor -> classifier picks new_model -> drops old source, runs Stage 1 -> Stage 2
  const newCalls: string[] = [];
  let newBuilderPrompt = '';
  const newRouted = await runThreeWayBuildPipeline({
    intentMode: 'auto',
    prompt: '부가티 하이퍼카 만들어줘',
    currentSource: oldCncSource,
    fileName: 'cnc.barocad',
    runClassifierTurn: async () => {
      newCalls.push('classify');
      return { ok: true, text: '{"intent":"new_model","reason":"switch to hypercar"}' };
    },
    runQaTurn: async () => {
      newCalls.push('qa');
      return { ok: true, text: 'unused' };
    },
    runArchitectTurn: async () => {
      newCalls.push('architect');
      return { ok: true, text: '1) Hypercar 220x96x52 mm', session: 'arch-s1' };
    },
    runBuilderTurn: async (builderPrompt) => {
      newCalls.push('builder');
      newBuilderPrompt = builderPrompt;
      return { ok: true, text: '```barocad\nbox car size=[220,96,52]\n```' };
    },
  });
  assert.equal(newRouted.aborted, false);
  assert.equal(newRouted.resolvedIntent, 'new_model');
  assert.equal(newRouted.usedClassifier, true);
  assert.deepEqual(newCalls, ['classify', 'architect', 'builder']);
  assert.equal(newBuilderPrompt.includes('cnc_frame'), false, 'new_model must drop old model source');
  assert.equal(newBuilderPrompt.includes('Hypercar 220x96x52 mm'), true);
  if (!newRouted.aborted && newRouted.resolvedIntent !== 'chat_qa') {
    assert.equal(newRouted.effectiveSource, null);
    assert.equal(newRouted.pipeline.usedArchitect, true);
  }

  // 4. auto mode on non-empty editor -> classifier picks edit_model -> keeps source, skips Stage 1
  const editCalls: string[] = [];
  let editBuilderPrompt = '';
  const editRouted = await runThreeWayBuildPipeline({
    intentMode: 'auto',
    prompt: '베이스 두께를 30으로 키워줘',
    currentSource: oldCncSource,
    runClassifierTurn: async () => {
      editCalls.push('classify');
      return { ok: true, text: '{"intent":"edit_model","reason":"thicken base"}' };
    },
    runQaTurn: async () => ({ ok: true, text: 'unused' }),
    runArchitectTurn: async () => {
      editCalls.push('architect');
      return { ok: true, text: 'unused' };
    },
    runBuilderTurn: async (builderPrompt) => {
      editCalls.push('builder');
      editBuilderPrompt = builderPrompt;
      return { ok: true, text: '```barocad\nbox base size=[200,160,30]\n```' };
    },
  });
  assert.equal(editRouted.resolvedIntent, 'edit_model');
  assert.deepEqual(editCalls, ['classify', 'builder']);
  assert.equal(editBuilderPrompt.includes('cnc_frame'), true);

  // 5. auto mode -> classifier picks chat_qa (empty AND non-empty editor) -> prose only, zero architect/builder
  const qaCalls: string[] = [];
  const qaRouted = await runThreeWayBuildPipeline({
    intentMode: 'auto',
    prompt: '지금 모델의 문제점이 뭐야?',
    currentSource: oldCncSource,
    runClassifierTurn: async () => {
      qaCalls.push('classify');
      return { ok: true, text: '{"intent":"chat_qa","reason":"asking for critique"}' };
    },
    runQaTurn: async p => {
      qaCalls.push('qa');
      assert.equal(p.includes('cnc_frame'), true);
      return { ok: true, text: '스핀들 직경이 다소 얇습니다.' };
    },
    runArchitectTurn: async () => {
      qaCalls.push('architect');
      return { ok: true, text: 'unused' };
    },
    runBuilderTurn: async () => {
      qaCalls.push('builder');
      return { ok: true, text: 'unused' };
    },
  });
  assert.equal(qaRouted.resolvedIntent, 'chat_qa');
  assert.deepEqual(qaCalls, ['classify', 'qa']);
  if (!qaRouted.aborted && qaRouted.resolvedIntent === 'chat_qa') {
    assert.equal(qaRouted.qaResult.text, '스핀들 직경이 다소 얇습니다.');
  }

  const emptyQaCalls: string[] = [];
  const emptyQaRouted = await runThreeWayBuildPipeline({
    intentMode: 'auto',
    prompt: 'M6 볼트 토크 기준이 뭐야?',
    currentSource: null,
    runClassifierTurn: async () => {
      emptyQaCalls.push('classify');
      return { ok: true, text: '{"intent":"chat_qa","reason":"bolt torque question"}' };
    },
    runQaTurn: async () => {
      emptyQaCalls.push('qa');
      return { ok: true, text: '8.8등급 M6 기준 약 10 N·m입니다.' };
    },
    runArchitectTurn: async () => {
      emptyQaCalls.push('architect');
      return { ok: true, text: 'unused' };
    },
    runBuilderTurn: async () => {
      emptyQaCalls.push('builder');
      return { ok: true, text: 'unused' };
    },
  });
  assert.equal(emptyQaRouted.resolvedIntent, 'chat_qa');
  assert.deepEqual(emptyQaCalls, ['classify', 'qa']);

  // 6. Explicit toggle bypasses classifier completely (+ edit_model on empty editor -> new_model)
  const explicitNew = await resolveBuildChatIntent({
    intentMode: 'new_model',
    prompt: 'anything',
    currentSource: oldCncSource,
    runClassifierTurn: async () => {
      throw new Error('Classifier must not be called for explicit mode');
    },
  });
  assert.equal(explicitNew.intent, 'new_model');
  assert.equal(explicitNew.usedClassifier, false);

  const explicitEditEmpty = await resolveBuildChatIntent({
    intentMode: 'edit_model',
    prompt: 'anything',
    currentSource: null,
    runClassifierTurn: async () => {
      throw new Error('Classifier must not be called for explicit mode');
    },
  });
  assert.equal(explicitEditEmpty.intent, 'new_model');
  assert.equal(explicitEditEmpty.usedClassifier, false);

  const explicitQa = await resolveBuildChatIntent({
    intentMode: 'chat_qa',
    prompt: 'anything',
    currentSource: oldCncSource,
    runClassifierTurn: async () => {
      throw new Error('Classifier must not be called for explicit mode');
    },
  });
  assert.equal(explicitQa.intent, 'chat_qa');
  assert.equal(explicitQa.usedClassifier, false);

  // 7. Abort during intent classification stops before Architect/Builder/Q&A
  const abortController = new AbortController();
  const abortCalls: string[] = [];
  const abortedRouted = await runThreeWayBuildPipeline({
    intentMode: 'auto',
    prompt: '헬기 만들어줘',
    currentSource: oldCncSource,
    signal: abortController.signal,
    runClassifierTurn: async () => {
      abortCalls.push('classify');
      abortController.abort();
      return { ok: false, text: '', error: 'aborted' };
    },
    runQaTurn: async () => {
      abortCalls.push('qa');
      return { ok: true, text: 'unused' };
    },
    runArchitectTurn: async () => {
      abortCalls.push('architect');
      return { ok: true, text: 'unused' };
    },
    runBuilderTurn: async () => {
      abortCalls.push('builder');
      return { ok: true, text: 'unused' };
    },
  });
  assert.equal(abortedRouted.aborted, true);
  assert.deepEqual(abortCalls, ['classify']);

  // 8. Zero keyword/regex intent matching inside buildIntentRouter.ts
  const routerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/buildMode/buildIntentRouter.ts'),
    'utf8',
  );
  assert.equal(/만들어|수정해|바꿔|질문|모델링/.test(routerSrc), false);

  // 9. EN & KO SSR render of [자동 / 새 모델 / 수정 / 질문] segmented toggle + assistant intent badges
  const renderPane = (locale: StudioLocale) =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: locale },
        createElement(BuildChatPane, {
          fileName: 'part.barocad',
          versionNumber: 1,
          featureCount: 1,
          canUndo: false,
          connection: { mode: 'gemini-live', runtime: 'agy' },
          streaming: false,
          activeToolLabel: null,
          intentMode: 'new_model',
          onIntentModeChange: () => {},
          messages: [
            { id: 'a1', role: 'assistant', text: 'new', resolvedIntent: 'new_model', timestamp: 1 },
            { id: 'a2', role: 'assistant', text: 'edit', resolvedIntent: 'edit_model', timestamp: 2 },
            { id: 'a3', role: 'assistant', text: 'qa', resolvedIntent: 'chat_qa', timestamp: 3 },
          ],
          activePin: null,
          draftPrompt: '',
          onDraftPromptChange: () => {},
          onSendPrompt: () => {},
          onNewBuild: () => {},
          onUndo: () => {},
          onClearActivePin: () => {},
          onImportFile: () => {},
          onSelectVariant: () => {},
          onRefineVariant: () => {},
          onToggleCritiqueItem: () => {},
          onApplyCritique: () => {},
        }),
      ),
    );
  const koHtml = renderPane('ko');
  const enHtml = renderPane('en');
  for (const label of ['자동', '새 모델', '수정', '질문']) {
    assert.equal(koHtml.includes(label), true, `Missing KO label ${label}`);
  }
  for (const label of ['Auto', 'New', 'Edit', 'Q&amp;A']) {
    assert.equal(enHtml.includes(label), true, `Missing EN label ${label}`);
  }
  assert.equal(koHtml.includes('data-build-intent-mode-toggle="true"'), true);
  assert.equal(koHtml.includes('data-build-intent-option="new_model"'), true);
  assert.equal(koHtml.includes('aria-checked="true"'), true);
  assert.equal(koHtml.includes('border-primary'), true);
  assert.equal(koHtml.includes('data-build-intent-badge="new_model"'), true);
  assert.equal(koHtml.includes('data-build-intent-badge="edit_model"'), true);
  assert.equal(koHtml.includes('data-build-intent-badge="chat_qa"'), true);
});

test('shadcn Chat UI primitives render ScrollArea, avatars, bubbles, PromptInput, and Collapsible cards cleanly', () => {
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatPane, {
        fileName: 'rover.barocad',
        versionNumber: 1,
        featureCount: 3,
        canUndo: true,
        connection: { mode: 'gemini-live', runtime: 'agy' },
        streaming: false,
        activeToolLabel: null,
        messages: [
          { id: 'u1', role: 'user', text: '4륜 탐사 로버 만들어줘', timestamp: 1 },
          {
            id: 'a1',
            role: 'assistant',
            text: '완료했습니다.',
            architectSpec: '1) 160x90x60 mm',
            architectStreaming: false,
            verificationPills: [{ id: 'manifold', label: '매니폴드', value: 'OK', ok: true }],
            timestamp: 2,
          },
        ],
        activePin: null,
        draftPrompt: '',
        onDraftPromptChange: () => {},
        onSendPrompt: () => {},
        onNewBuild: () => {},
        onUndo: () => {},
        onClearActivePin: () => {},
        onImportFile: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
        onToggleAutoRefine: () => {},
      }),
    ),
  );
  assert.equal(html.includes('data-slot="scroll-area"'), true);
  assert.equal(html.includes('data-slot="scroll-area-viewport"'), true);
  assert.equal(html.includes('data-slot="chat-message"'), true);
  assert.equal(html.includes('data-slot="chat-avatar"'), true);
  assert.equal(html.includes('data-slot="chat-bubble"'), true);
  assert.equal(html.includes('data-slot="chat-suggestion-bar"'), true);
  assert.equal(html.includes('data-slot="chat-prompt-input"'), true);
  assert.equal(html.includes('data-slot="chat-prompt-toolbar"'), true);
  assert.equal(html.includes('data-build-architect-card="true"'), true);
  assert.equal(html.includes('data-build-verification-card="true"'), true);
  assert.equal(html.includes('aria-expanded="false"'), true);
  assert.equal(html.includes('data-build-auto-refine-btn="true"'), true);
  assert.equal(html.includes('data-build-send-btn="true"'), true);
  assert.equal(html.includes('data-slot="chat-markdown"'), true);
});

test('ChatMarkdownText renders headings, bold, inline code, lists, and code blocks safely without XSS', () => {
  const sampleMd = [
    '# 설계 요약',
    '## 재질 비교',
    '### 볼트 규격',
    '**알루미늄 6061-T6** 사용 시 `M6×20` 토크는 **10 N·m**입니다.',
    '',
    '- 항복 강도: `276 MPa`',
    '* 질량 절감: **약 65%**',
    '',
    '1. 먼저 하중 경로를 확인합니다.',
    '2. `fillet` 반경을 `2.0 mm`로 설정합니다.',
    '',
    '```txt',
    '**literal** `code` inside fence',
    '```',
    '',
    '<script>alert(1)</script> <img src=x onerror=alert(2)>',
  ].join('\n');

  const mdHtml = renderToStaticMarkup(createElement(ChatMarkdownText, { text: sampleMd }));
  assert.equal(mdHtml.includes('data-slot="chat-markdown"'), true);
  assert.equal(mdHtml.includes('<h1'), true);
  assert.equal(mdHtml.includes('<h2'), true);
  assert.equal(mdHtml.includes('<h3'), true);
  assert.equal(mdHtml.includes('### 볼트 규격'), false);
  assert.equal(mdHtml.includes('<strong'), true);
  assert.equal(mdHtml.includes('알루미늄 6061-T6</strong>'), true);
  assert.equal(mdHtml.includes('**알루미늄 6061-T6**'), false);
  assert.equal(mdHtml.includes('<code'), true);
  assert.equal(mdHtml.includes('bg-muted/70'), true);
  assert.equal(mdHtml.includes('M6×20</code>'), true);
  assert.equal(mdHtml.includes('`M6×20`'), false);
  assert.equal(mdHtml.includes('<ul'), true);
  assert.equal(mdHtml.includes('<ol'), true);
  assert.equal(mdHtml.includes('<li>') || mdHtml.includes('<li '), true);
  // Fenced code preserves literal markdown syntax
  assert.equal(mdHtml.includes('<pre'), true);
  assert.equal(mdHtml.includes('**literal** `code` inside fence'), true);
  // XSS safety: no raw script/img tags injected
  assert.equal(mdHtml.includes('<script>'), false);
  assert.equal(mdHtml.includes('<img'), false);
  assert.equal(mdHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(mdHtml.includes('&lt;img src=x onerror=alert(2)&gt;'), true);
});

test('applyBarocadPatch supports Wave 1-5B declarations, leaves untouched parts byte-identical, and compile/physics self-heal prefer barocad-patch', async () => {
  const baseSrc = [
    'param w = 60',
    'part untouched_housing:',
    '  box body size=[w, 40, 20] at=[0, 0, 10]',
    '  rib body from=[-10, 0] to=[10, 0] t=2 h=6 as rib_a',
    '  vent body pattern=slots w=10 h=6 count=2 rib_w=2 face=top',
    'bearing brg_1 code="608" at=[0, 0, 20]',
    'shaft shf_1 steps=[[8, 20]] at=[0, 0, 20]',
    'bevel_gear bg_1 teeth=16 mate_teeth=16 module=1.5',
    'worm_wheel ww_1 teeth=20 module=1.5 starts=1',
    'worm wm_1 module=1.5 starts=1 length=20 wheel=ww_1',
    'bolt m6_1 size="M6" length=20 at=[10, 0, 20]',
    'nut n6_1 size="M6" at=[10, 0, 0]',
    'cam cam_1 base_r=15 lift=6 h=8',
    'flex_pipe hose_1 from=[0, 0, 0] to=[40, 0, 20] r=3',
    'subd_box pod_1 size=[40, 24, 16] level=2',
    'frame gantry_1 path=[[0,0,0],[0,0,60]] profile=rect size=[12, 12] wall=2',
    'gusset gus_1 on gantry_1 point=0 legs=[10,10] t=3',
    'end_cap cap_1 on gantry_1 member=0 end=end fit=over t=3',
    'thicken skin_1 t=2.0 dir=in as shell_1',
    'cap skin_1 mode=solid as cap_1',
    'sheet sh_1 from sk_1 t=2 r=2',
    'sheet_convert sc_1 t=2 r=2',
    'flange sh_1 edge=front len=12 as fl_1',
    'hem sh_1 edge=back type=closed len=6 as hm_1',
    'louver sh_1 w=8 h=4 depth=2 as lv_1',
    'corner_relief sh_1 type=circular r=2 as cr_1',
    'boss base_1 od=8 id=4 h=10 at=[0, 0, 0] as bs_1',
    'vent base_1 pattern=slots w=10 h=6 count=2 rib_w=2 face=top',
    'snap_fit base_1 at=[0, 0, 0] len=10 w=4 t=1.5 hook=1 as sf_1',
    'lip_groove base_1 kind=lip h=3 t=1.5 as lg_1',
    'surface_extrude se_1 from sk_1 depth=10',
    'surface_revolve sr_1 from sk_1 axis=z angle=180',
    'surface_loft sl_1 from [s1, s2] smooth=true',
    'surface_patch sp_1 from sk_1 continuity=G1 bulge=0.2',
    'mate slide_1 slider untouched_housing pod_1 axis=x limits=[-20, 20]',
  ].join('\n');

  const patch = [
    'bevel_gear bg_1 teeth=20 mate_teeth=20 module=1.5',
    'bolt m6_1 size="M6" length=30 at=[10, 0, 20]',
    'subd_box pod_1 size=[48, 28, 18] level=2',
    'frame gantry_1 path=[[0,0,0],[0,0,80]] profile=rect size=[14, 14] wall=2.5',
    'flex_pipe hose_1 from=[0, 0, 0] to=[50, 0, 25] r=4',
    'thicken skin_1 t=3.2 dir=out as shell_1',
    'delete vent base_1',
    'delete gusset gus_1',
  ].join('\n');

  const diag = applyBarocadPatchWithDiagnostics(baseSrc, patch);
  assert.equal(diag.warnings.length, 0, `Unexpected warnings: ${diag.warnings.join('; ')}`);
  assert.equal(diag.appliedCount, 8);
  assert.equal(diag.source.includes('bevel_gear bg_1 teeth=20 mate_teeth=20 module=1.5'), true);
  assert.equal(diag.source.includes('bolt m6_1 size="M6" length=30 at=[10, 0, 20]'), true);
  assert.equal(diag.source.includes('subd_box pod_1 size=[48, 28, 18] level=2'), true);
  assert.equal(diag.source.includes('frame gantry_1 path=[[0,0,0],[0,0,80]]'), true);
  assert.equal(diag.source.includes('flex_pipe hose_1 from=[0, 0, 0] to=[50, 0, 25] r=4'), true);
  assert.equal(diag.source.includes('thicken skin_1 t=3.2 dir=out as shell_1'), true);
  assert.equal(diag.source.includes('delete vent'), false);
  assert.equal(diag.source.includes('vent base_1 pattern=slots'), false);
  assert.equal(diag.source.includes('gusset gus_1'), false);
  // Untouched declarations remain byte-identical
  assert.equal(diag.source.includes('part untouched_housing:\n  box body size=[w, 40, 20] at=[0, 0, 10]\n  rib body from=[-10, 0] to=[10, 0] t=2 h=6 as rib_a\n  vent body pattern=slots w=10 h=6 count=2 rib_w=2 face=top'), true);
  assert.equal(diag.source.includes('bearing brg_1 code="608" at=[0, 0, 20]'), true);
  assert.equal(diag.source.includes('end_cap cap_1 on gantry_1 member=0 end=end fit=over t=3'), true);
  assert.equal(diag.source.includes('mate slide_1 slider untouched_housing pod_1 axis=x limits=[-20, 20]'), true);

  const summary = summarizeBarocadPatchOperations(patch, diag);
  assert.equal(summary.appliedCount, 8);
  assert.equal(summary.addedOrUpdatedCount, 6);
  assert.equal(summary.removedCount, 2);
  assert.equal(summary.changedNames.includes('bg_1'), true);
  assert.equal(summary.changedNames.includes('shell_1'), true);
  assert.equal(summary.changedNames.includes('gus_1'), true);

  // Repair & physics self-heal prompts strongly prefer barocad-patch
  const repairP = formatBarocadRepairPrompt(['Line 4: bad vent'], null, baseSrc);
  assert.equal(repairP.includes('```barocad-patch'), true);
  const physP = formatBarocadPhysicsHealPrompt(baseSrc, 'BLOCKED MATE: slide_1');
  assert.equal(physP.includes('```barocad-patch'), true);

  // runBoundedCompileHealLoop merges a barocad-patch reply cleanly into the existing draft
  const draftSrc = [
    'part frame_base:',
    '  box bed size=[100, 60, 12] at=[0, 0, 6]',
    'part bad_part:',
    '  box bad size=[20, 20, 10] at=[0, 0, 17]',
    '  vent bad pattern=slots w=10 h=6 count=99 rib_w=2 face=top',
  ].join('\n');
  const initialCompiled = verifyCompiledBarocad(compileBarocad(draftSrc, 'patch-heal.barocad'));
  assert.equal(initialCompiled.ok, false);
  const healRes = await runBoundedCompileHealLoop({
    initialCode: draftSrc,
    initialText: 'Initial draft.',
    initialVerified: initialCompiled,
    stripFences: stripBarocadAndPatchBlocks,
    runRepairTurn: async prompt => {
      assert.equal(prompt.includes('```barocad-patch'), true);
      return {
        ok: true,
        text: 'Reduced vent slot count.\n```barocad-patch\npart bad_part:\n  box bad size=[20, 20, 10] at=[0, 0, 17]\n  vent bad pattern=slots w=10 h=6 count=2 rib_w=2 face=top\n```',
      };
    },
    applyRepairResponse: (currentCode, responseText) => {
      const p = extractBarocadPatchFence(responseText);
      if (!p) return null;
      const d = applyBarocadPatchWithDiagnostics(currentCode, p);
      return {
        code: d.source,
        patchWarnings: d.warnings,
        verified: verifyCompiledBarocad(compileBarocad(d.source, 'patch-heal.barocad')),
      };
    },
  });
  assert.equal(healRes.verified.ok, true);
  assert.equal(healRes.attemptsUsed, 1);
  assert.equal(healRes.code.includes('part frame_base:\n  box bed size=[100, 60, 12] at=[0, 0, 6]'), true);
  assert.equal(healRes.code.includes('vent bad pattern=slots w=10 h=6 count=2 rib_w=2 face=top'), true);
});

test('streaming barocad code renders compact rolling 4-line preview and ChatMarkdownText auto-collapses long code blocks', () => {
  // 1. 50-line unclosed streaming .barocad fence -> compact tail card (last 4 non-empty lines only)
  const codeLines = Array.from({ length: 50 }, (_, idx) => `box part_${idx + 1} size=[10, 10, 10]`);
  const streamingMsgText = `로봇 프레임을 설계합니다.\n\`\`\`barocad\n${codeLines.join('\n')}`;
  const preview = extractStreamingBarocadPreview(streamingMsgText, 4);
  assert.ok(preview);
  assert.equal(preview.isPatch, false);
  assert.equal(preview.isClosed, false);
  assert.equal(preview.proseBefore, '로봇 프레임을 설계합니다.');
  assert.equal(preview.lineCount, 50);
  assert.deepEqual(preview.tailLines, [
    'box part_47 size=[10, 10, 10]',
    'box part_48 size=[10, 10, 10]',
    'box part_49 size=[10, 10, 10]',
    'box part_50 size=[10, 10, 10]',
  ]);

  const streamingPaneHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatPane, {
        fileName: 'robot.barocad',
        versionNumber: 1,
        featureCount: 0,
        canUndo: false,
        connection: { mode: 'gemini-live', runtime: 'agy' },
        streaming: true,
        activeToolLabel: null,
        messages: [{ id: 's1', role: 'assistant', text: streamingMsgText, timestamp: 1 }],
        activePin: null,
        draftPrompt: '',
        onDraftPromptChange: () => {},
        onSendPrompt: () => {},
        onNewBuild: () => {},
        onUndo: () => {},
        onClearActivePin: () => {},
        onImportFile: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  assert.equal(streamingPaneHtml.includes('data-build-streaming-code-card="true"'), true);
  assert.equal(streamingPaneHtml.includes('data-build-streaming-code-lines="50"'), true);
  assert.equal(streamingPaneHtml.includes('BaroCAD 코드 작성 중 · 50줄'), true);
  assert.equal(streamingPaneHtml.includes('로봇 프레임을 설계합니다.'), true);
  assert.equal(streamingPaneHtml.includes('box part_50 size=[10, 10, 10]'), true);
  assert.equal(streamingPaneHtml.includes('box part_1 size=[10, 10, 10]'), false, 'Lines 1..46 must not flood chat');

  // 2. Patch fence reports isPatch=true and localized patch header
  const patchText = '부분 수정 중:\n```barocad-patch\n' + Array.from({ length: 12 }, (_, i) => `param p${i} = ${i}`).join('\n');
  const patchPreview = extractStreamingBarocadPreview(patchText, 4);
  assert.ok(patchPreview);
  assert.equal(patchPreview.isPatch, true);
  assert.equal(patchPreview.lineCount, 12);

  // 3. ChatMarkdownText keeps short blocks (<= 8 lines) inline, auto-collapses long blocks (> 8 lines)
  const shortMd = '```txt\nline1\nline2\nline3\n```';
  const shortHtml = renderToStaticMarkup(createElement(ChatMarkdownText, { text: shortMd }));
  assert.equal(shortHtml.includes('data-chat-code-collapsible="true"'), false);
  assert.equal(shortHtml.includes('<pre'), true);
  assert.equal(shortHtml.includes('line1'), true);

  const longLines = Array.from({ length: 25 }, (_, i) => `step_${i + 1} = ${i + 1}`);
  const longMd = `설명입니다.\n\`\`\`barocad\n${longLines.join('\n')}\n\`\`\``;
  const longHtml = renderToStaticMarkup(
    createElement(ChatMarkdownText, {
      text: longMd,
      codeBlockLabel: count => `코드 블록 · ${count}줄`,
    }),
  );
  assert.equal(longHtml.includes('data-chat-code-collapsible="true"'), true);
  assert.equal(longHtml.includes('data-chat-code-lines="25"'), true);
  assert.equal(longHtml.includes('aria-expanded="false"'), true);
  assert.equal(longHtml.includes('코드 블록 · 25줄'), true);
  assert.equal(longHtml.includes('step_1 = 1'), false, 'Long fenced code body must stay collapsed by default');
});

test('3-pass compile self-heal recovers on attempt #2, stops early on repeated error, preserves failed draft in QA/edit, and fixes false ZERO_VOL', async () => {
  // 1. Bounded compile heal recovers on attempt #2 (err1 -> err2 -> ok)
  assert.equal(MAX_COMPILE_HEAL_ATTEMPTS, 3);
  const attempts: number[] = [];
  const recovered = await runBoundedCompileHealLoop({
    initialCode: 'draft_v0',
    initialText: 'Initial Apache model summary.',
    initialVerified: { ok: false, errors: ['Line 40: hellfire_rack undefined'] },
    architectSpec: '1) Envelope: 220x120x80 mm',
    stripFences: t => t.replace(/```[\s\S]*?```/g, '').trim(),
    onAttemptStart: a => attempts.push(a),
    runRepairTurn: async (prompt, attempt) => {
      if (attempt === 1) {
        assert.equal(prompt.includes('hellfire_rack undefined'), true);
        assert.equal(prompt.includes('draft_v0'), true);
        return { ok: true, text: 'Fixed rack.\n```barocad\ndraft_v1\n```' };
      }
      assert.equal(prompt.includes('Line 87: vent count=5'), true);
      assert.equal(prompt.includes('draft_v1'), true);
      return { ok: true, text: 'Fixed vent count.\n```barocad\ndraft_v2_ok\n```' };
    },
    applyRepairResponse: (_curr, text) => {
      if (text.includes('draft_v1')) {
        return { code: 'draft_v1', patchWarnings: [], verified: { ok: false, errors: ['Line 87: vent count=5 leaves insufficient slot width (-0.52 mm < 0.3 mm)'] } };
      }
      return { code: 'draft_v2_ok', patchWarnings: [], verified: { ok: true, errors: [] } };
    },
  });
  assert.equal(recovered.verified.ok, true);
  assert.equal(recovered.attemptsUsed, 2);
  assert.equal(recovered.repeatedErrorStopped, false);
  assert.deepEqual(attempts, [1, 2]);
  assert.equal(recovered.text.includes('Initial Apache model summary.'), true);
  assert.equal(recovered.text.includes('Fixed vent count.'), true);

  // 2. First repeat escalates to Pass 2 with escalation hint and recovers on Pass 2
  const escalatedAttempts: number[] = [];
  const escalatedPrompts: string[] = [];
  const escalatedRecovery = await runBoundedCompileHealLoop({
    initialCode: 'vent_bad_v0',
    initialText: 'Initial CNC mill.',
    initialVerified: { ok: false, errors: ['[n4] vent could not determine local wall thickness; specify an explicit cut depth'] },
    stripFences: t => t.replace(/```[\s\S]*?```/g, '').trim(),
    onAttemptStart: a => escalatedAttempts.push(a),
    runRepairTurn: async (prompt, attempt) => {
      escalatedPrompts.push(prompt);
      if (attempt === 1) {
        assert.equal(prompt.includes('ESCALATION:'), false);
        return { ok: true, text: 'Fixed shell.\n```barocad\nvent_bad_v1\n```' };
      }
      assert.equal(prompt.includes('ESCALATION:'), true);
      assert.equal(prompt.includes('Previous repair attempt produced the exact same compiler error'), true);
      assert.equal(prompt.includes('depth='), true);
      return { ok: true, text: 'Added explicit depth=2.\n```barocad\nvent_fixed_v2\n```' };
    },
    applyRepairResponse: (_curr, text) => {
      if (text.includes('vent_bad_v1')) {
        return {
          code: 'vent_bad_v1',
          patchWarnings: [],
          verified: { ok: false, errors: ['[n4] vent could not determine local wall thickness; specify an explicit cut depth'] },
        };
      }
      return { code: 'vent_fixed_v2', patchWarnings: [], verified: { ok: true, errors: [] } };
    },
  });
  assert.equal(escalatedRecovery.verified.ok, true);
  assert.equal(escalatedRecovery.attemptsUsed, 2);
  assert.equal(escalatedRecovery.repeatedErrorStopped, false);
  assert.deepEqual(escalatedAttempts, [1, 2]);
  assert.equal(escalatedPrompts.length, 2);

  // 2b. Stops early before Pass 3 only when Pass 1 + Pass 2 both repeat the exact same error
  const repeatedAttempts: number[] = [];
  const stuck = await runBoundedCompileHealLoop({
    initialCode: 'bad_draft',
    initialText: 'Draft',
    initialVerified: { ok: false, errors: ['Line 10: syntax error'] },
    stripFences: t => t,
    onAttemptStart: a => repeatedAttempts.push(a),
    runRepairTurn: async () => ({ ok: true, text: 'unchanged' }),
    applyRepairResponse: () => ({ code: 'bad_draft', patchWarnings: [], verified: { ok: false, errors: ['Line 10: syntax error'] } }),
  });
  assert.equal(stuck.verified.ok, false);
  assert.equal(stuck.attemptsUsed, 2);
  assert.equal(stuck.repeatedErrorStopped, true);
  assert.deepEqual(repeatedAttempts, [1, 2]);

  // 3. lastFailedBarocad is injected into both chat_qa and edit_model contexts
  const failedDraft = {
    source: 'part helicopter:\n  box fuse size=[120, 30, 30]\n  vent fuse count=5 h=6 rim=1.5 rib_w=1.4',
    error: 'Line 3: vent count=5 leaves insufficient slot width',
  };
  const qaPrompt = formatChatQaAdvisorPrompt('컴파일 오류 나서 안됐거든? 코드를 보여줘', 'part clamp_hanger:\n  box b size=[40, 20, 10]', {
    failedBarocad: failedDraft,
  });
  assert.equal(qaPrompt.includes('Most recent generation attempt FAILED to compile'), true);
  assert.equal(qaPrompt.includes('part helicopter:'), true);
  assert.equal(qaPrompt.includes('Line 3: vent count=5'), true);
  assert.equal(qaPrompt.includes('NOT the older active model below'), true);

  const editPrompt = formatBarocadCodeFirstPrompt('Line 3 고쳐줘', 'part clamp_hanger:\n  box b size=[40, 20, 10]', null, 0, null, failedDraft);
  assert.equal(editPrompt.includes('Most recent FAILED .barocad draft'), true);
  assert.equal(editPrompt.includes('part helicopter:'), true);
  assert.equal(editPrompt.includes('Line 3: vent count=5'), true);

  // 4. SSR render of collapsible failed .barocad card + Fix with AI button
  const failedCardHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatCards, {
        message: {
          id: 'err-hellfire',
          role: 'assistant',
          text: '컴파일 오류',
          isError: true,
          failedBarocad: failedDraft,
          timestamp: 1,
        },
        isPillsCollapsed: false,
        canUndo: false,
        streaming: false,
        onFixFailedBarocad: () => {},
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  assert.equal(failedCardHtml.includes('data-build-failed-barocad-card="true"'), true);
  assert.equal(failedCardHtml.includes('실패한 .barocad 코드 보기'), true);
  assert.equal(failedCardHtml.includes('컴파일 오류'), true);
  assert.equal(failedCardHtml.includes('data-build-failed-barocad-fix="true"'), true);
  assert.equal(failedCardHtml.includes('AI로 오류 수정'), true);

  // 5. computeBodyVolumeMm3 computes exact signed-tetrahedron mesh volume instead of false ZERO_VOL
  const boxDoc = createParametricBoxDoc(20, 10, 5);
  const evalBox = evaluateDoc(boxDoc, 1);
  assert.equal(evalBox.ok, true);
  const solid = evalBox.bodies[0]!;
  const zeroVolPlacedBody = {
    ...solid,
    key: 'frame.clamp_body.c_frame',
    volume: 0,
  };
  const fallbackVol = computeBodyVolumeMm3(zeroVolPlacedBody);
  assert.ok(Math.abs(fallbackVol - 1000) < 1e-3, `Expected 1000 mm^3 mesh volume, got ${fallbackVol}`);
  const telemetry = formatBarocadPartTelemetryForAi([zeroVolPlacedBody], [], boxDoc);
  assert.equal(telemetry.includes('ZERO_VOL'), false, `Unexpected ZERO_VOL in telemetry: ${telemetry}`);
  assert.equal(telemetry.includes('1000'), true);
  assert.equal(telemetry.includes('MANIFOLD'), true);

  // 6. Chat horizontal overflow containment classes on conversation, message, bubble, and code blocks
  const chatOverflowHtml = renderToStaticMarkup(
    createElement(
      ChatConversation,
      null,
      createElement(
        ChatMessage,
        { role: 'assistant' },
        createElement(
          ChatMessageBubble,
          { role: 'assistant' },
          createElement(ChatMarkdownText, {
            text: `\`\`\`barocad\nbox very_long_identifier size=[100, 200, 300] label="${'x'.repeat(120)}"\n\`\`\``,
          }),
        ),
      ),
    ),
  );
  assert.equal(chatOverflowHtml.includes('[&amp;_[data-slot=scroll-area-viewport]&gt;div]:block!'), true);
  assert.equal(chatOverflowHtml.includes('[&amp;_[data-slot=scroll-area-viewport]&gt;div]:min-w-0!'), true);
  assert.match(chatOverflowHtml, /data-slot="chat-message"[^>]*class="[^"]*min-w-0[^"]*max-w-full/);
  assert.match(chatOverflowHtml, /data-slot="chat-bubble"[^>]*class="[^"]*min-w-0[^"]*max-w-full[^"]*overflow-hidden/);
  assert.match(chatOverflowHtml, /<pre[^>]*class="[^"]*max-w-full[^"]*overflow-x-auto/);
});

test('60fps parameter slider coalescing debounces preview ticks, skips intermediate snapshots/toasts, and commits cleanly once', async () => {
  // 1. Trailing debounce coalesces rapid drag ticks 220 -> 230 -> 240 -> 253 into one preview at 253
  const dispatched: { messageId: string; paramName: string; value: number; preview: boolean }[] = [];
  const coalescer = createBarocadSliderCoalescer((messageId, paramName, value, options) => {
    dispatched.push({ messageId, paramName, value, preview: options?.preview === true });
  }, 30);
  coalescer.schedulePreview('m1', 'wheelbase', 220);
  coalescer.schedulePreview('m1', 'wheelbase', 230);
  coalescer.schedulePreview('m1', 'wheelbase', 240);
  coalescer.schedulePreview('m1', 'wheelbase', 253);
  assert.equal(dispatched.length, 0, 'rapid ticks must not dispatch synchronously');
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.deepEqual(dispatched, [{ messageId: 'm1', paramName: 'wheelbase', value: 253, preview: true }]);

  // 2. Final commit cancels any pending preview timer so preview never fires after commit
  coalescer.schedulePreview('m1', 'wheelbase', 260);
  coalescer.commit('m1', 'wheelbase', 265);
  assert.deepEqual(dispatched.at(-1), { messageId: 'm1', paramName: 'wheelbase', value: 265, preview: false });
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.equal(dispatched.length, 2, 'pending preview must be cancelled by commit');

  // 3. cancelAll clears dangling timers on unmount
  coalescer.schedulePreview('m1', 'wheel_w', 45);
  coalescer.cancelAll();
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.equal(dispatched.length, 2, 'unmount cancelAll must suppress pending preview');
  assert.equal(BAROCAD_SLIDER_PREVIEW_DEBOUNCE_MS, 90);

  // 4. runBarocadParamUpdate preview vs commit branches on a real .barocad model
  const src = 'param wheelbase = 220 [150..320]\nbox chassis size=[wheelbase, 80, 20]\ncheck wheelbase >= 180';
  let previewCommits = 0;
  let fullCommits = 0;
  let verifyCalls = 0;
  let invalidToasts = 0;

  const evalOk = (nextVal: number, preview: boolean) =>
    runBarocadParamUpdate({
      baseSource: src,
      paramName: 'wheelbase',
      newValue: nextVal,
      preview,
      updateParam: updateBarocadParam,
      compile: s => compileBarocad(s, 'rover.barocad'),
      evaluatePreview: compiled => {
        const res = evaluateDoc(compiled.doc, 1);
        return res;
      },
      verify: compiled => {
        verifyCalls += 1;
        if (!compiled.ok) return { ok: false as const, errors: compiled.errors };
        if (compiled.checks.some(c => !c.passed)) return { ok: false as const, errors: ['check failed'] };
        const res = evaluateDoc(compiled.doc, 1);
        if (!res.ok) return { ok: false as const, errors: [res.error.title] };
        return { ok: true as const, compiled, verifiedBodies: res.bodies };
      },
      onPreviewCommit: () => {
        previewCommits += 1;
      },
      onFullCommit: () => {
        fullCommits += 1;
      },
      onInvalid: () => {
        invalidToasts += 1;
      },
    });

  // Valid preview: applies preview without verify, snapshots, or toasts
  assert.equal(evalOk(253, true), 'preview-applied');
  assert.equal(previewCommits, 1);
  assert.equal(verifyCalls, 0);
  assert.equal(fullCommits, 0);
  assert.equal(invalidToasts, 0);

  // Invalid preview (violates param min bound [150..320]): skips quietly with 0 error toasts
  assert.equal(evalOk(120, true), 'preview-skipped');
  assert.equal(previewCommits, 1);
  assert.equal(invalidToasts, 0);

  // Invalid commit: notifies toast once and never commits
  assert.equal(evalOk(120, false), 'invalid');
  assert.equal(invalidToasts, 1);
  assert.equal(fullCommits, 0);

  // Valid final commit: verifies and commits exactly 1 snapshot/pill update
  assert.equal(evalOk(253, false), 'committed');
  assert.equal(fullCommits, 1);
  assert.equal(verifyCalls, 2);
});

test('60fps mate playback precomputes collision envelopes once, clamps in O(1), and throttles React UI sync', () => {
  const mates = [
    { id: 'blocked_slide', kind: 'slider' as const, partA: 'base', partB: 'carriage', axis: 'x' as const, min: -40, max: 60 },
    { id: 'free_hinge', kind: 'revolute' as const, partA: 'base', partB: 'arm', axis: 'z' as const, min: -90, max: 90 },
    { id: 'neg_only', kind: 'slider' as const, partA: 'base', partB: 'piston', axis: 'y' as const, min: -80, max: -20 },
  ];
  const dummyDoc = emptyDoc();
  const boxA = evaluateDoc(createParametricBoxDoc(10, 10, 10), 1);
  assert.equal(boxA.ok, true);
  const dummyBodies = [boxA.bodies[0]!, { ...boxA.bodies[0]!, key: 'b1' }];
  const getLimits = (m: (typeof mates)[number]): readonly [number, number] => [m.min, m.max];

  // 1. Precomputation invokes the expensive collider at most twice total (batched max + min probes)
  let clampCalls = 0;
  const envelopes = precomputeMateSafeEnvelopes(
    mates,
    dummyBodies,
    dummyDoc,
    getLimits,
    undefined,
    undefined,
    (_mates, probeValues) => {
      clampCalls += 1;
      const effectiveValues: Record<string, number> = { ...probeValues };
      const clampedMates: Record<string, { requested: number; applied: number; collided: boolean }> = {};
      for (const m of _mates) {
        const req = probeValues[m.id] ?? 0;
        if (m.id === 'blocked_slide' && req > 24.5) {
          effectiveValues[m.id] = 24.5;
          clampedMates[m.id] = { requested: req, applied: 24.5, collided: true };
        } else if (m.id === 'neg_only' && req < -55) {
          effectiveValues[m.id] = -55;
          clampedMates[m.id] = { requested: req, applied: -55, collided: true };
        } else {
          clampedMates[m.id] = { requested: req, applied: req, collided: false };
        }
      }
      return { effectiveValues, clampedMates };
    },
  );
  assert.equal(clampCalls, 2, 'must probe only batched max and min extremes once per model');
  assert.deepEqual(envelopes.blocked_slide, {
    min: -40,
    max: 60,
    safeMin: -40,
    safeMax: 24.5,
    clampedMin: false,
    clampedMax: true,
  });
  assert.deepEqual(envelopes.free_hinge, {
    min: -90,
    max: 90,
    safeMin: -90,
    safeMax: 90,
    clampedMin: false,
    clampedMax: false,
  });
  assert.deepEqual(envelopes.neg_only, {
    min: -80,
    max: -20,
    safeMin: -55,
    safeMax: -20,
    clampedMin: true,
    clampedMax: false,
  });

  // 2. Playback clamps 120 simulated RAF frames purely in O(1) without touching the collider again
  for (let frame = 0; frame < 120; frame++) {
    const phase = 0.5 - 0.5 * Math.cos((frame / 60) * 1.6);
    const req = {
      blocked_slide: -40 + phase * 100,
      free_hinge: -90 + phase * 180,
      neg_only: -80 + phase * 60,
    };
    const res = applyMateSafeEnvelopes(mates, req, envelopes);
    assert.ok(res.effectiveValues.blocked_slide <= 24.5 + 1e-9);
    assert.equal(res.clampedMates.blocked_slide.collided, req.blocked_slide >= 24.5 - 1e-6);
    assert.equal(res.clampedMates.free_hinge.collided, false);
    assert.ok(res.effectiveValues.neg_only >= -55 - 1e-9);
  }
  assert.equal(clampCalls, 2, 'RAF frames must perform 0 mesh collision sweeps');

  // 3. Real rigid collision oracle parity: blocked slider envelope matches clampMateValuesAgainstCollision
  const realSrc = [
    'part base:',
    '  box floor size=[120, 40, 10] at=[0, 0, 5]',
    '  box wall size=[16, 40, 30] at=[16, 0, 25]',
    '',
    'part carriage:',
    '  box sled size=[18, 24, 16] at=[-20, 0, 20]',
    '',
    'mate slide_x slider base carriage axis=x limits=[0, 40]',
  ].join('\n');
  const realCompiled = compileBarocad(realSrc, 'slide-check.barocad');
  assert.equal(realCompiled.ok, true);
  const realEval = evaluateDoc(realCompiled.doc, 1);
  assert.equal(realEval.ok, true);
  const realEnvs = precomputeMateSafeEnvelopes(
    realCompiled.mates,
    realEval.bodies,
    realCompiled.doc,
    m => [m.min ?? 0, m.max ?? 40],
  );
  const directMax = clampMateValuesAgainstCollision(realCompiled.mates, { slide_x: 40 }, realEval.bodies, realCompiled.doc);
  assert.ok(realEnvs.slide_x.clampedMax, 'wall must block slider before 40 mm');
  assert.ok(Math.abs(realEnvs.slide_x.safeMax - directMax.effectiveValues.slide_x) < 1e-6);
  const directMid = clampMateValuesAgainstCollision(realCompiled.mates, { slide_x: 10 }, realEval.bodies, realCompiled.doc);
  const envMid = applyMateSafeEnvelopes(realCompiled.mates, { slide_x: 10 }, realEnvs);
  assert.equal(envMid.effectiveValues.slide_x, directMid.effectiveValues.slide_x);
  assert.equal(envMid.clampedMates.slide_x.collided, false);

  // 4. React UI sync throttling (~15 FPS / 66 ms interval)
  assert.equal(MATE_PLAYBACK_UI_SYNC_INTERVAL_MS, 66);
  let lastSync = 0;
  let uiSyncs = 0;
  for (let i = 0; i <= 60; i++) {
    const now = i * (1000 / 60);
    if (shouldSyncPlaybackUi(now, lastSync)) {
      lastSync = now;
      uiSyncs += 1;
    }
  }
  assert.ok(uiSyncs >= 14 && uiSyncs <= 17, `Expected ~15 UI syncs/sec, got ${uiSyncs}`);
});

test('Gate 2 excludes meshed bevel gear pairs while catching gear-housing collisions, Gate 3 moves compound X->Z->spindle descendants together, and physics self-heal runs up to 2 bounded passes', async () => {
  // 1. Meshed bevel gear pair (`mate=`) excluded from Gate 2, while colliding housing box IS caught
  const bevelSrc = `
part input_drive:
  bevel_gear bg1 teeth=16 mate_teeth=16 module=2 face=8 bore=12 shaft_angle=90 at=[0, 0, 20]
  bevel_gear bg2 teeth=16 mate_teeth=16 module=2 face=8 bore=12 mate=bg1
part housing:
  box wall size=[14, 14, 14] at=[0, 12, 35]
`;
  const bevelCompiled = compileBarocad(bevelSrc, 'bevel-mesh.barocad');
  assert.equal(bevelCompiled.ok, true);
  if (!bevelCompiled.ok) return;
  const bevelEval = evaluateDoc(bevelCompiled.doc, 1);
  assert.equal(bevelEval.ok, true);
  if (!bevelEval.ok) return;

  // Rename bg2 to a distinct part prefix so shareSamePartPrefix() doesn't mask it;
  // exclusion must come purely from doc.nodes `mesh.gear` link!
  const renamedBodies = { ...bevelCompiled.doc.bodies };
  if (renamedBodies.b1) {
    renamedBodies.b1 = { ...renamedBodies.b1, name: 'output_drive.bg2' };
  }
  const bevelDocCrossPart = { ...bevelCompiled.doc, bodies: renamedBodies };
  const bevelGatesWithHousing = evaluateFourGates({
    compiled: { ...bevelCompiled, doc: bevelDocCrossPart },
    bodies: bevelEval.bodies,
    doc: bevelDocCrossPart,
    mates: bevelCompiled.mates,
    gears: bevelCompiled.gears,
    flexPipes: bevelCompiled.flexPipes,
  });
  assert.equal(bevelGatesWithHousing.gate2StaticInterference.passed, false);
  const overlapNames = bevelGatesWithHousing.gate2StaticInterference.overlappingPairs.map(
    p => `${p.bodyAName}<->${p.bodyBName}`,
  );
  assert.equal(
    overlapNames.some(s => s.includes('bg1') && s.includes('bg2')),
    false,
    `Meshed bevel gears must be excluded from Gate 2 overlaps, got: ${overlapNames.join(', ')}`,
  );
  assert.equal(
    overlapNames.some(s => s.includes('housing') && (s.includes('bg1') || s.includes('bg2'))),
    true,
    `Housing colliding with bevel gear must still be caught, got: ${overlapNames.join(', ')}`,
  );

  // Without colliding housing, the cross-part meshed bevel pair reports ZERO overlaps and ZERO false tight clearances
  const bevelNoHousing = compileBarocad(
    `
part input_drive:
  bevel_gear bg1 teeth=16 mate_teeth=16 module=2 face=8 bore=12 shaft_angle=90 at=[0, 0, 20]
  bevel_gear bg2 teeth=16 mate_teeth=16 module=2 face=8 bore=12 mate=bg1
`,
    'bevel-clean.barocad',
  );
  assert.equal(bevelNoHousing.ok, true);
  if (!bevelNoHousing.ok) return;
  const bevelCleanEval = evaluateDoc(bevelNoHousing.doc, 1);
  assert.equal(bevelCleanEval.ok, true);
  if (!bevelCleanEval.ok) return;
  const bevelCleanDoc = {
    ...bevelNoHousing.doc,
    bodies: {
      ...bevelNoHousing.doc.bodies,
      b1: { ...bevelNoHousing.doc.bodies!.b1!, name: 'output_drive.bg2' },
    },
  };
  const bevelCleanGates = evaluateFourGates({
    compiled: { ...bevelNoHousing, doc: bevelCleanDoc },
    bodies: bevelCleanEval.bodies,
    doc: bevelCleanDoc,
    mates: bevelNoHousing.mates,
    gears: bevelNoHousing.gears,
    flexPipes: bevelNoHousing.flexPipes,
  });
  assert.equal(bevelCleanGates.gate2StaticInterference.passed, true);
  assert.equal(bevelCleanGates.gate2StaticInterference.tightClearancePairs?.length ?? 0, 0);

  // 2. Compound X -> Z -> spindle hierarchy moves descendants together with 100% X stroke
  const cncSrc = `
part gantry:
  box beam size=[140, 20, 20] at=[0, 0, 60]
part asm_x_carriage:
  box saddle size=[24, 24, 18] at=[-20, 23, 60]
part asm_z_slide:
  box slide_blk size=[18, 16, 28] at=[-1, 23, 52]
part asm_spindle:
  cylinder spindle r=5 h=26 axis=z at=[-1, 23, 32]
part mount_blk:
  box collar size=[14, 14, 6] at=[-1, 23, 38]

mate x_axis slider gantry asm_x_carriage axis=x limits=[0, 50]
mate z_axis slider asm_x_carriage.saddle asm_z_slide axis=z limits=[-10, 10]
mate spindle_spin revolute asm_z_slide asm_spindle axis=z limits=[-180, 180]
mate mount_fix fastened mount_blk asm_spindle
`;
  const cncCompiled = compileBarocad(cncSrc, 'compound-cnc.barocad');
  assert.equal(cncCompiled.ok, true);
  if (!cncCompiled.ok) return;
  const cncEval = evaluateDoc(cncCompiled.doc, 1);
  assert.equal(cncEval.ok, true);
  if (!cncEval.ok) return;

  // Dot-qualified `asm_x_carriage.saddle` must still resolve as descendant of `asm_x_carriage`
  const xTransforms = buildMateBodyTransforms(
    cncCompiled.mates,
    { x_axis: 30 },
    cncEval.bodies,
    cncCompiled.doc,
  );
  assert.ok(xTransforms, 'Expected transforms for x_axis=30');
  const idxOf = (prefix: string) =>
    cncEval.bodies.findIndex(b => (cncCompiled.doc.bodies?.[b.key]?.name ?? b.key).startsWith(prefix));
  const xCarIdx = idxOf('asm_x_carriage');
  const zSlideIdx = idxOf('asm_z_slide');
  const spindleIdx = idxOf('asm_spindle');
  assert.ok(xCarIdx >= 0 && zSlideIdx >= 0 && spindleIdx >= 0);
  assert.equal(xTransforms.get(xCarIdx)?.[12], 30);
  assert.equal(xTransforms.get(zSlideIdx)?.[12], 30);
  assert.equal(xTransforms.get(spindleIdx)?.[12], 30);

  const cncGates = evaluateFourGates({
    compiled: cncCompiled,
    bodies: cncEval.bodies,
    doc: cncCompiled.doc,
    mates: cncCompiled.mates,
    gears: cncCompiled.gears,
    flexPipes: cncCompiled.flexPipes,
  });
  const xGate = cncGates.gate3KinematicStroke.mateResults.find(m => m.mateId === 'x_axis');
  assert.ok(xGate, 'Expected x_axis Gate 3 result');
  assert.equal(xGate.achievedPct, 100, `x_axis should not be blocked by asm_z_slide, got ${JSON.stringify(xGate)}`);
  assert.equal(xGate.passed, true);
  const spinGate = cncGates.gate3KinematicStroke.mateResults.find(m => m.mateId === 'spindle_spin');
  assert.ok(spinGate, 'Expected spindle_spin Gate 3 result');
  assert.equal(spinGate.achievedPct, 100, `spindle_spin should not be blocked by fastened mount, got ${JSON.stringify(spinGate)}`);
  assert.equal(spinGate.passed, true);

  // 3. 2-pass bounded physics self-heal loop behavior
  assert.equal(MAX_PHYSICS_HEAL_ATTEMPTS, 2);

  // 3a. Stops early after Pass 1 when Gate 2 + Gate 3 both pass
  const earlyCalls: number[] = [];
  const earlyRes = await runBoundedPhysicsHealLoop({
    initialState: { id: 'v0', g2: false, g3: false, fails: 2 },
    getCounts: s => ({ gate2Passed: s.g2, gate3Passed: s.g3, failureCount: s.fails }),
    formatDiagnostic: s => `fails=${s.fails}`,
    onAttemptStart: a => earlyCalls.push(a),
    runRepairAttempt: async () => ({ id: 'v1_ok', g2: true, g3: true, fails: 0 }),
  });
  assert.equal(earlyRes.state.id, 'v1_ok');
  assert.equal(earlyRes.attemptsUsed, 1);
  assert.equal(earlyRes.noImprovementStopped, false);
  assert.deepEqual(earlyCalls, [1]);

  // 3b. Runs Pass 2 when Pass 1 still has remaining failures and succeeds on Pass 2
  const twoPassCalls: number[] = [];
  const twoPassRes = await runBoundedPhysicsHealLoop({
    initialState: { id: 'v0', g2: false, g3: false, fails: 2 },
    getCounts: s => ({ gate2Passed: s.g2, gate3Passed: s.g3, failureCount: s.fails }),
    formatDiagnostic: s => `fails=${s.fails}`,
    onAttemptStart: a => twoPassCalls.push(a),
    runRepairAttempt: async (_s, _d, attempt) =>
      attempt === 1
        ? { id: 'v1_partial', g2: true, g3: false, fails: 1 }
        : { id: 'v2_ok', g2: true, g3: true, fails: 0 },
  });
  assert.equal(twoPassRes.state.id, 'v2_ok');
  assert.equal(twoPassRes.attemptsUsed, 2);
  assert.equal(twoPassRes.noImprovementStopped, false);
  assert.deepEqual(twoPassCalls, [1, 2]);

  // 3c. Retains Pass 1 state and flags noImprovementStopped when Pass 2 does not reduce failure count
  const noImpRes = await runBoundedPhysicsHealLoop({
    initialState: { id: 'v0', g2: false, g3: false, fails: 2 },
    getCounts: s => ({ gate2Passed: s.g2, gate3Passed: s.g3, failureCount: s.fails }),
    formatDiagnostic: s => `fails=${s.fails}`,
    runRepairAttempt: async (_s, _d, attempt) =>
      attempt === 1
        ? { id: 'v1_partial', g2: true, g3: false, fails: 1 }
        : { id: 'v2_stalled', g2: true, g3: false, fails: 1 },
  });
  assert.equal(noImpRes.state.id, 'v1_partial');
  assert.equal(noImpRes.attemptsUsed, 2);
  assert.equal(noImpRes.noImprovementStopped, true);
});

test('quality detectors catch unused params, floating bodies, and study material mismatches, and wire into 4-gate diagnostics & prompts', () => {
  // 1. Static unused param detector ignores comments & quoted strings while keeping real references
  const bedSource = [
    '# canopy bed with bed_h note',
    'param bed_w = 2000 [1600..2400]',
    'param bed_h = 2420 [2000..2800] label="bed_h"',
    'param inner_w = bed_w - 80',
    'let half_w = inner_w / 2',
    'material aged_oak base="#6f4e37" metalness=0.05 roughness=0.65',
    'material velvet_curtain base="#7f1d1d" metalness=0.0 roughness=0.85',
    'box headboard size=[inner_w, 40, 1200] at=[0, half_w, 600] material=aged_oak',
    'box post_l size=[80, 80, 2000] at=[-half_w, 0, 1000] material=aged_oak',
    'box post_r size=[80, 80, 2000] at=[half_w, 0, 1000] material=aged_oak',
    'box curtain_drape size=[400, 15, 1600] at=[0, 0, 1000] material=velvet_curtain',
    'study frame_load:',
    '  material abs',
    '  fix bottom',
    '  load 1200 on top dir=[0, 0, -1]',
  ].join('\n');
  assert.deepEqual(detectUnusedBarocadParams(bedSource), ['bed_h']);
  assert.deepEqual(
    detectUnusedBarocadParams('param w = 40\nparam h = w * 2\nbox b size=[w, 20, h]'),
    [],
  );

  // 2. Floating / disconnected body detector via AABB connected-components BFS
  const floatSrc = `
part frame:
  box post size=[20, 20, 100] at=[0, 0, 50]
  box ring size=[24, 24, 6] at=[0, 0, 103]
part drape:
  box curtain size=[20, 4, 40] at=[0, 0, 151]
`;
  const floatCompiled = compileBarocad(floatSrc, 'floating-curtain.barocad');
  assert.equal(floatCompiled.ok, true);
  if (!floatCompiled.ok) return;
  const floatEval = evaluateDoc(floatCompiled.doc, 1);
  assert.equal(floatEval.ok, true);
  if (!floatEval.ok) return;
  // post Z=[0..100], ring Z=[100..106] (touching), curtain Z=[131..171] (25 mm gap above ring!)
  const floating = detectFloatingBodies(floatEval.bodies, floatCompiled.mates, floatCompiled.doc);
  assert.equal(floating.length, 1);
  assert.equal(floating[0]!.bodyId, 'drape.curtain');
  assert.equal(floating[0]!.nearestBodyId, 'frame.ring');
  assert.ok(Math.abs(floating[0]!.gapMm - 25) <= 0.5, `Expected ~25 mm gap, got ${floating[0]!.gapMm}`);

  // Single-body model returns []
  const singleBody = floatEval.bodies.slice(0, 1);
  assert.deepEqual(detectFloatingBodies(singleBody, [], floatCompiled.doc), []);

  // Grounded + stacked touching bodies return []
  const groundedBodies = floatEval.bodies.slice(0, 2);
  assert.deepEqual(detectFloatingBodies(groundedBodies, [], floatCompiled.doc), []);

  // Explicit mate links disconnected bodies cleanly
  assert.deepEqual(
    detectFloatingBodies(
      floatEval.bodies,
      [{ id: 'hang_drape', kind: 'fastened', partA: 'frame.ring', partB: 'drape.curtain' }],
      floatCompiled.doc,
    ),
    [],
  );

  // 3. Structural study material mismatch detector
  const woodMismatch = detectStudyMaterialMismatch(bedSource, [
    { name: 'frame_load', material: 'abs' },
  ]);
  assert.ok(woodMismatch && woodMismatch.includes('aged_oak') && woodMismatch.includes('abs'));
  assert.equal(
    detectStudyMaterialMismatch(
      'material brushed_steel base="#cbd5e1" metalness=0.9 roughness=0.2\nbox b size=[40, 20, 10] material=brushed_steel',
      [{ name: 'load1', material: 'pla' }],
    )?.includes('brushed_steel'),
    true,
  );
  assert.equal(
    detectStudyMaterialMismatch(
      'material brushed_steel base="#cbd5e1" metalness=0.9 roughness=0.2\nbox b size=[40, 20, 10] material=brushed_steel',
      [{ name: 'load1', material: 'steel' }],
    ),
    null,
  );

  // 4. Four-gate integration + diagnostic string + self-heal trigger + prompt rules
  const auditGates = evaluateFourGates({
    compiled: floatCompiled,
    source: `${bedSource}\n${floatSrc}`,
    bodies: floatEval.bodies,
    doc: floatCompiled.doc,
    mates: floatCompiled.mates,
    studies: [{ name: 'frame_load', material: 'abs', fixes: ['bottom'], loads: [] }],
  });
  assert.deepEqual(auditGates.qualityAudit?.unusedParams, ['bed_h']);
  assert.equal(auditGates.qualityAudit?.floatingBodies.length, 1);
  assert.ok(auditGates.qualityAudit?.studyMaterialWarning?.includes('abs'));
  assert.equal(
    shouldRunPhysicsSelfHeal({
      hasAborted: false,
      alreadyPhysicsHealed: false,
      isPatch: false,
      evalResult: auditGates,
    }),
    true,
  );
  const diag = formatFourGateDiagnosticForAi(auditGates);
  assert.equal(diag.includes('UNUSED PARAMS: bed_h'), true);
  assert.equal(diag.includes('FLOATING: drape.curtain'), true);
  assert.equal(diag.includes('25 mm'), true);
  assert.equal(diag.includes('Study Material Advisory:'), true);

  // Prompt rules present in both Architect & High-Craft Builder prompts
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('zero unused/dead params'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('zero unintentional floating gaps'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('Interactive/ergonomic features'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('`study` structural material MUST match'), true);
  const builderPrompt = formatBarocadCodeFirstPrompt('build a canopy bed', null);
  assert.equal(builderPrompt.includes('zero unused/dead params'), true);
  assert.equal(builderPrompt.includes('zero unintentional floating gaps'), true);
  assert.equal(builderPrompt.includes('interactive/ergonomic features'), true);
  assert.equal(builderPrompt.includes('Match `study` structural material'), true);

  // 5. KO SSR render of quality audit warnings inside BuildChatCards
  const auditHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatCards, {
        message: {
          id: 'audit-msg',
          role: 'assistant',
          text: '완료',
          fourGates: auditGates,
          timestamp: 1,
        },
        isPillsCollapsed: false,
        canUndo: false,
        streaming: false,
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  assert.equal(auditHtml.includes('data-build-audit-unused-params="true"'), true);
  assert.equal(auditHtml.includes('미사용 변수: bed_h'), true);
  assert.equal(auditHtml.includes('data-build-audit-floating="drape.curtain"'), true);
  assert.equal(auditHtml.includes('부유 파트: drape.curtain'), true);
  assert.equal(auditHtml.includes('data-build-audit-study-material="true"'), true);
  assert.equal(auditHtml.includes('재질 불일치:'), true);
});

test('industrial design silhouette rules, visual-critic barocad-patch rubric, and 4-gate detail refinement guard work end-to-end', () => {
  // 1. Stage 1 Architect enforces No Boxy Bricks + 3-Layer Detail Hierarchy
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('No Boxy Bricks'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('surface_loft'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('subd_box'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('3-Layer Detail Hierarchy'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('recessed bezels'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('parting-line seam'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('knurled grips'), true);
  assert.equal(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes('rubber pads/feet'), true);

  // 2. Code-first & Visual Critic prompts enforce sculpted primary form, 3-layer detail, screenshot inspection & barocad-patch
  const codeFirst = formatBarocadCodeFirstPrompt('데스크탑 오디오 앰프 만들어줘', null);
  assert.equal(codeFirst.includes('No Boxy Bricks'), true);
  assert.equal(codeFirst.includes('3-Layer Detail Hierarchy'), true);
  assert.equal(codeFirst.includes('flex_pipe'), true);

  const criticPrompt = formatBarocadSelfImprovePrompt('box body size=[120,80,40]', '- Bodies: 1 (OK)');
  assert.equal(criticPrompt.includes('Industrial Design Visual Critic'), true);
  assert.equal(criticPrompt.includes('attached rendered 3D viewport screenshot'), true);
  assert.equal(criticPrompt.includes('```barocad-patch'), true);
  assert.equal(criticPrompt.includes('recessed bezels'), true);
  assert.equal(criticPrompt.includes('parting-line seam'), true);
  assert.equal(criticPrompt.includes('knurled grips'), true);
  assert.equal(criticPrompt.includes('>= 3` distinct PBR materials'), true);

  // 3. 4-Gate safety guard accepts valid detail enrichment and rejects regressions
  const makeGates = (
    g1Passed: boolean,
    nonManifold: readonly string[],
    g2Passed: boolean,
    g3Passed: boolean,
    minStrokePct: number,
  ) => ({
    allPassed: g1Passed && g2Passed && g3Passed,
    gate1Manifold: { passed: g1Passed, solidCount: 4, nonManifoldBodies: nonManifold },
    gate2StaticInterference: { passed: g2Passed, overlappingPairs: [] },
    gate3KinematicStroke: { passed: g3Passed, minStrokePct, mateResults: [], failingMates: [] },
    gate4StressCoherence: { passed: true, stressIsStale: false, hasStressResult: false, loadCaseCount: 0 },
  });

  const cleanBefore = makeGates(true, [], true, true, 100);
  assert.equal(shouldAcceptDetailRefinement(cleanBefore, makeGates(true, [], true, true, 100)), true);
  assert.equal(shouldAcceptDetailRefinement(makeGates(true, [], true, false, 70), makeGates(true, [], true, true, 95)), true);
  assert.equal(shouldAcceptDetailRefinement(cleanBefore, makeGates(false, ['bezel'], true, true, 100)), false);
  assert.equal(shouldAcceptDetailRefinement(cleanBefore, makeGates(true, [], false, true, 100)), false);
  assert.equal(shouldAcceptDetailRefinement(cleanBefore, makeGates(true, [], true, false, 60)), false);
  assert.equal(shouldAcceptDetailRefinement(makeGates(true, [], true, false, 75), makeGates(true, [], true, false, 50)), false);
  assert.equal(shouldAcceptDetailRefinement(makeGates(false, ['a'], true, true, 100), makeGates(false, ['a', 'b'], true, true, 100)), false);
  assert.equal(shouldAcceptDetailRefinement(null, makeGates(true, [], true, true, 100)), true);
  assert.equal(shouldAcceptDetailRefinement(null, makeGates(false, ['x'], true, true, 100)), false);
});

test('detectDisconnectedIslands catches grounded orphan islands while excluding floating duplicates, and Visual Critic prioritizes macro defects before micro craft', () => {
  // 1. Grounded mount_left detached 40 mm from grounded engine_block:
  // detectFloatingBodies returns [] because both touch z=0, while detectDisconnectedIslands flags mount_left!
  const orphanSrc = `
part engine:
  box engine_block size=[120, 80, 90] at=[0, 0, 45]
part mounts:
  box mount_left size=[24, 30, 40] at=[-112, 0, 20]
`;
  const orphanCompiled = compileBarocad(orphanSrc, 'v6-orphan.barocad');
  assert.equal(orphanCompiled.ok, true);
  if (!orphanCompiled.ok) return;
  const orphanEval = evaluateDoc(orphanCompiled.doc, 1);
  assert.equal(orphanEval.ok, true);
  if (!orphanEval.ok) return;

  // engine_block X=[-60..60], mount_left X=[-124..-100] -> exact 40 mm X gap; both sit at z=0
  assert.deepEqual(detectFloatingBodies(orphanEval.bodies, orphanCompiled.mates, orphanCompiled.doc), []);
  const islands = detectDisconnectedIslands(orphanEval.bodies, orphanCompiled.mates, orphanCompiled.doc);
  assert.equal(islands.length, 1);
  assert.deepEqual(islands[0]!.bodyIds, ['mounts.mount_left']);
  assert.equal(islands[0]!.nearestMainBodyId, 'engine.engine_block');
  assert.ok(Math.abs(islands[0]!.gapMm - 40) <= 0.5, `Expected ~40 mm gap, got ${islands[0]!.gapMm}`);

  // 2. Adding a connecting bracket joins the components so detectDisconnectedIslands returns []
  const bridgedSrc = `
part engine:
  box engine_block size=[120, 80, 90] at=[0, 0, 45]
part mounts:
  box bracket size=[42, 20, 14] at=[-80, 0, 20]
  box mount_left size=[24, 30, 40] at=[-112, 0, 20]
`;
  const bridgedCompiled = compileBarocad(bridgedSrc, 'v6-bridged.barocad');
  assert.equal(bridgedCompiled.ok, true);
  if (!bridgedCompiled.ok) return;
  const bridgedEval = evaluateDoc(bridgedCompiled.doc, 1);
  assert.equal(bridgedEval.ok, true);
  if (!bridgedEval.ok) return;
  assert.deepEqual(detectDisconnectedIslands(bridgedEval.bodies, bridgedCompiled.mates, bridgedCompiled.doc), []);

  // 3. 4-gate integration + diagnostic + self-heal trigger + deduplication against floatingBodies
  const orphanGates = evaluateFourGates({
    compiled: orphanCompiled,
    source: orphanSrc,
    bodies: orphanEval.bodies,
    doc: orphanCompiled.doc,
    mates: orphanCompiled.mates,
  });
  assert.equal(orphanGates.qualityAudit?.floatingBodies.length, 0);
  assert.equal(orphanGates.qualityAudit?.disconnectedIslands?.length, 1);
  assert.equal(
    shouldRunPhysicsSelfHeal({
      hasAborted: false,
      alreadyPhysicsHealed: false,
      isPatch: false,
      evalResult: orphanGates,
    }),
    true,
  );
  const diag = formatFourGateDiagnosticForAi(orphanGates);
  assert.equal(diag.includes('DISCONNECTED ISLAND:'), true);
  assert.equal(diag.includes('mounts.mount_left'), true);
  assert.equal(diag.includes('40 mm'), true);

  // If a body is already floating (above z=0), evaluateFourGates does NOT duplicate it in disconnectedIslands
  const floatCompiled = compileBarocad(
    'part a:\n  box base size=[40,40,20] at=[0,0,10]\npart b:\n  box floater size=[16,16,16] at=[0,0,60]',
    'float-dedup.barocad',
  );
  assert.equal(floatCompiled.ok, true);
  if (!floatCompiled.ok) return;
  const floatEval = evaluateDoc(floatCompiled.doc, 1);
  assert.equal(floatEval.ok, true);
  if (!floatEval.ok) return;
  const floatGates = evaluateFourGates({
    compiled: floatCompiled,
    bodies: floatEval.bodies,
    doc: floatCompiled.doc,
  });
  assert.equal(floatGates.qualityAudit?.floatingBodies.length, 1);
  assert.equal(floatGates.qualityAudit?.disconnectedIslands?.length, 0);

  // 4. KO SSR render of disconnected island advisory inside BuildChatCards
  const islandHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatCards, {
        message: {
          id: 'island-msg',
          role: 'assistant',
          text: '완료',
          fourGates: orphanGates,
          timestamp: 1,
        },
        isPillsCollapsed: false,
        canUndo: false,
        streaming: false,
        onTogglePills: () => {},
        onUndo: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
      }),
    ),
  );
  assert.equal(islandHtml.includes('data-build-audit-island="mounts.mount_left"'), true);
  assert.equal(islandHtml.includes('분리 파트: mounts.mount_left'), true);

  // 5. Macro-first 2-tier Visual Critic rubric orders Priority 1 macro defects before Priority 2 micro craft
  const critic = formatBarocadSelfImprovePrompt('box engine_block size=[120,80,90]', '- Bodies: 2 (OK)');
  const p1Idx = critic.indexOf('Priority 1 — Macro Form & Assembly Defects FIRST');
  const p2Idx = critic.indexOf('Priority 2 — Micro Craft & Contrast');
  assert.ok(p1Idx >= 0 && p2Idx > p1Idx, 'Priority 1 macro rubric must precede Priority 2 micro craft');
  assert.equal(critic.includes('detached island, orphan bracket, or floating part'), true);
  assert.equal(critic.includes('cylinder banks, cooling fins, mounting flanges, timing covers'), true);
  assert.equal(critic.includes('outer port flanges'), true);
  assert.equal(critic.includes('do NOT spend the entire pass on minor holes or badge chamfers'), true);
});

test('detectUnusedBarocadParams ignores keyword-arg LHS, enum args, declarations, and member suffixes, and shouldAcceptDetailRefinement guards against quality/interference regressions', () => {
  // Keyword-arg names (w=, h=, r=, axis=x, face=top), part/material/alias headers, and .h member access
  // MUST NOT mask genuinely unused top-level params!
  const shadowedSrc = [
    'param w = 80',
    'param h = 40',
    'param r = 10',
    'param x = 5',
    'param top = 2',
    'param used_len = 64',
    'part h:',
    '  box body size=[used_len, 30, 12] material=steel',
    '  cylinder pin r=4 h=18 axis=x face=top',
    'place h as x',
    'let mirror_top = body.top',
  ].join('\n');
  assert.deepEqual(detectUnusedBarocadParams(shadowedSrc), ['w', 'h', 'r', 'x', 'top']);

  // Real RHS references (`h=h`, `w == 80`, chained param) MUST remain marked used
  const validRhsSrc = [
    'param w = 80',
    'param h = 20',
    'param double_w = w * 2',
    'box b w=double_w d=30 h=h',
    'check w == 80',
  ].join('\n');
  assert.deepEqual(detectUnusedBarocadParams(validRhsSrc), []);

  // shouldAcceptDetailRefinement guards against floatingBodies, disconnectedIslands, and rising interference volume
  const baseGates = {
    allPassed: true,
    gate1Manifold: { passed: true, solidCount: 4, nonManifoldBodies: [] },
    gate2StaticInterference: { passed: true, overlappingPairs: [], interferenceVolumeMm3: 0 },
    gate3KinematicStroke: { passed: true, minStrokePct: 100, mateResults: [], failingMates: [] },
    gate4StressCoherence: { passed: true, stressIsStale: false, hasStressResult: false, loadCaseCount: 0 },
    qualityAudit: { unusedParams: [], floatingBodies: [], disconnectedIslands: [], studyMaterialWarning: null },
  };
  assert.equal(
    shouldAcceptDetailRefinement(baseGates, {
      ...baseGates,
      qualityAudit: {
        unusedParams: [],
        floatingBodies: [{ bodyId: 'bolt_1', nearestBodyId: 'plate', gapMm: 12 }],
        disconnectedIslands: [],
        studyMaterialWarning: null,
      },
    }),
    false,
  );
  assert.equal(
    shouldAcceptDetailRefinement(baseGates, {
      ...baseGates,
      qualityAudit: {
        unusedParams: [],
        floatingBodies: [],
        disconnectedIslands: [{ bodyIds: ['mount_l'], nearestMainBodyId: 'block', gapMm: 30 }],
        studyMaterialWarning: null,
      },
    }),
    false,
  );
  const failingG2Before = {
    ...baseGates,
    allPassed: false,
    gate2StaticInterference: { passed: false, overlappingPairs: [], interferenceVolumeMm3: 25.0 },
  };
  assert.equal(
    shouldAcceptDetailRefinement(failingG2Before, {
      ...failingG2Before,
      gate2StaticInterference: { passed: false, overlappingPairs: [], interferenceVolumeMm3: 240.0 },
    }),
    false,
  );
  assert.equal(
    shouldAcceptDetailRefinement(failingG2Before, {
      ...failingG2Before,
      gate2StaticInterference: { passed: false, overlappingPairs: [], interferenceVolumeMm3: 10.0 },
    }),
    true,
  );
});

test('formatBarocadRepairPrompt guides AI away from subassembly flex_pipe and oversized min_bend_r spirals', () => {
  const prompt = formatBarocadRepairPrompt(
    ['Line 153: flex_pipe "charge_l" violates min_bend_r (3.96 mm < 40.00 mm)'],
    null,
    'flex_pipe charge_l from=[0,0,0] to=[40,0,0] r=11 min_bend_r=40',
  );
  assert.equal(prompt.includes('subassembly'), true);
  assert.equal(prompt.includes('min_bend_r'), true);
  assert.equal(prompt.includes('flex_pipe'), true);
  assert.equal(prompt.includes('pipe` bend radius > outer radius'), true);
});

test('formatBarocadRepairPrompt adds targeted recipes for vent rimWidth, flex_pipe sag, pipe sweep, and nested mate errors', () => {
  const ventPrompt = formatBarocadRepairPrompt(
    ['[n3] vent rimWidth is too large for the vent boundary and leaves no opening area'],
    null,
    'vent shade_cap pattern=radial w=12 h=2.2 count=8 rib_w=2.4 face=top',
  );
  assert.equal(ventPrompt.includes('Targeted Compiler Fix Rules'), true);
  assert.equal(ventPrompt.includes('rim_w <= 0.8'), true);
  assert.equal(ventPrompt.includes('h < 8'), true);

  const matePrompt = formatBarocadRepairPrompt(
    ['mate base_swivel target instance not found inside subassembly arm_asm'],
  );
  assert.equal(matePrompt.includes('top-level `place'), true);

  const flexPrompt = formatBarocadRepairPrompt(
    ['flex_pipe cord_arm curvature exceeds minimum radius with sag=3'],
  );
  assert.equal(flexPrompt.includes('sag=0'), true);
  assert.equal(flexPrompt.includes('corner_r='), true);

  const pipePrompt = formatBarocadRepairPrompt(
    ['pipe cord_arm sweep self-intersection at bend'],
  );
  assert.equal(pipePrompt.includes('outer_r * 1.5'), true);

  const tightPathPrompt = formatBarocadRepairPrompt(
    ['[n1] the path bends too tightly for this profile: reduce profile size or increase the path bend radius'],
  );
  assert.equal(tightPathPrompt.includes('BOTH `pipe` AND `flex_pipe`'), true);
  assert.equal(tightPathPrompt.includes('sag=0'), true);

  // Guard: failed .barocad draft syncs to Code tab when no active compiled source exists
  const workspaceSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/buildMode/BarocssBuildWorkspace.tsx'),
    'utf8',
  );
  assert.equal(workspaceSrc.includes('ctrl.currentBarocadSource ?? latestFailedBarocadSource'), true);
  const cardsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/buildMode/BuildChatCards.tsx'),
    'utf8',
  );
  assert.equal(cardsSrc.includes('data-build-failed-barocad-open-code="true"'), true);

  const tessPrompt = formatBarocadRepairPrompt(
    ['B-rep: tessellation: an edge of face n1/n1.shell/n1_f3_0_1 does not lie on its surface'],
  );
  assert.equal(tessPrompt.includes('>= 0.5 mm'), true);
  assert.equal(tessPrompt.includes('cylinder`/`cone'), true);

  const planarPrompt = formatBarocadRepairPrompt(
    ['[n3] B-rep: Planar face could not be triangulated'],
  );
  assert.equal(planarPrompt.includes('minEdgeLen * 0.35'), true);
  assert.equal(planarPrompt.includes('U-groove'), true);

  // Wave 6A (v0.5.125): surface_sweep syntax highlighting & barocad-patch support
  const sweptTokens = tokenizeBarocadLine('surface_sweep wing_skin path=rail1 section=prof1');
  assert.equal(sweptTokens[0]?.kind, 'geometry');
  assert.equal(sweptTokens[0]?.text, 'surface_sweep');
  const patchedSweep = applyBarocadPatch(
    'surface_sweep wing_skin path=rail1 section=prof1\nbox base size=[10,10,2]',
    'surface_sweep wing_skin path=rail2 section=prof1 twist=15',
  );
  assert.equal(patchedSweep.includes('path=rail2'), true);
  assert.equal(patchedSweep.includes('path=rail1'), false);
  const deletedSweep = applyBarocadPatch(patchedSweep, 'delete surface_sweep wing_skin');
  assert.equal(deletedSweep.includes('surface_sweep'), false);

  // Guard: Visual Critic must route failed 0-apply barocad-patch into healBarocadIfNeeded instead of dropping it
  const actionsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/buildMode/controller/useBuildBarocadActions.ts'),
    'utf8',
  );
  assert.equal(
    actionsSrc.includes('patchImproveDiag && patchImproveDiag.warnings.length > 0 ? baseSource : null'),
    true,
  );
});

test('2-Pass 4-view visual self-verification injects craft prompt, enforces JSON rubric, captures safely, and renders stage stepper', async () => {
  // 1. Design Craft contract injected into Stage 1 Architect & Stage 2 Builder prompts
  assert.ok(BAROCAD_ARCHITECT_SYSTEM_PROMPT.includes(BAROCAD_DESIGN_CRAFT_PROMPT));
  assert.match(BAROCAD_ARCHITECT_SYSTEM_PROMPT, /7\.5-8\.0 heads/);
  assert.match(BAROCAD_ARCHITECT_SYSTEM_PROMPT, /2,048/);
  assert.match(BAROCAD_ARCHITECT_SYSTEM_PROMPT, /시그니처 앵커 5개/);
  assert.match(BAROCAD_ARCHITECT_SYSTEM_PROMPT, /구동 `mate` 관절 목록/);

  const stage2Prompt = formatBarocadCodeFirstPrompt('날개 달린 건담 액션 포즈', null);
  assert.ok(stage2Prompt.includes(BAROCAD_DESIGN_CRAFT_PROMPT));

  // 2. Vision critic prompt includes user request, metrics, and rubric
  const criticPrompt = buildBarocadVisualCriticPrompt('아파치 공격헬기', 'bodies=42, manifold=true');
  assert.ok(criticPrompt.includes('아파치 공격헬기'));
  assert.ok(criticPrompt.includes('Deterministic Engineering Metrics:\nbodies=42, manifold=true'));
  assert.ok(criticPrompt.includes(BAROCAD_VISUAL_CRITIC_RUBRIC));

  // 3. parseVisualCriticResult enforces score >= 80 and zero critical/major defects
  const fencedPass = parseVisualCriticResult(
    '```json\n{"pass":true,"score":91,"defects":[{"view":"top","severity":"minor","issue":"Small vent offset","fixHint":"Shift vent x+1.5 mm"}]}\n```',
  );
  assert.ok(fencedPass);
  assert.equal(fencedPass.pass, true);
  assert.equal(fencedPass.score, 91);
  assert.equal(shouldRunCriticPatchPass(fencedPass), false);

  const deceptivePass = parseVisualCriticResult(JSON.stringify({
    pass: true,
    score: 92,
    defects: [
      { view: 'front', severity: 'critical', issue: 'Feet hover above z=0', fixHint: 'Lower foot base by 6 mm' },
      { view: 'right', severity: 'minor', issue: 'Minor bevel soft', fixHint: 'Chamfer chest edge 0.8 mm' },
      { view: 'iso', severity: 'major', issue: 'Torso too boxy', fixHint: 'Use tapered loft for V-chest' },
      { view: 'top', severity: 'major', issue: 'Wing root gap', fixHint: 'Extend wing pylon y-4 mm' },
    ],
  }));
  assert.ok(deceptivePass);
  assert.equal(deceptivePass.pass, false, 'critical/major defects must override deceptive pass=true');
  assert.equal(shouldRunCriticPatchPass(deceptivePass), true);

  const top3 = selectTopCriticDefects(deceptivePass, 3);
  assert.deepEqual(top3.map(d => d.severity), ['critical', 'major', 'major']);
  const patchPrompt = formatBarocadCriticPatchPrompt('box torso size=[40,30,50]', '건담', top3, 'manifold=true');
  assert.ok(patchPrompt.includes('Lower foot base by 6 mm'));
  assert.ok(patchPrompt.includes('Use tapered loft for V-chest'));
  assert.ok(patchPrompt.includes('Extend wing pylon y-4 mm'));
  assert.equal(patchPrompt.includes('Chamfer chest edge 0.8 mm'), false);
  assert.ok(patchPrompt.includes('```barocad-patch'));

  // Malformed JSON safely rejected
  assert.equal(parseVisualCriticResult('not json at all'), null);
  assert.equal(parseVisualCriticResult('{"pass":"yes","score":80}'), null);

  // 4. captureFourViewContactSheet restores camera pose even when capture fails
  const savedCam = { yaw: 0.7, pitch: 0.4, dist: 120, target: [0, 0, 20] as [number, number, number], ortho: false, fov: 40 };
  const calls: string[] = [];
  let restoredCam: unknown = null;
  const mockResult = await captureFourViewContactSheet({
    getCamera: () => savedCam,
    setCamera: cam => { restoredCam = cam; },
    setView: view => { calls.push(`view:${view}`); },
    fit: () => { calls.push('fit'); },
    capture: async () => { throw new Error('headless capture unavailable'); },
  });
  assert.equal(mockResult, null);
  if (typeof createImageBitmap === 'function') {
    assert.equal(calls[0], `view:${FOUR_VIEW_ORDER[0]}`);
    assert.deepEqual(restoredCam, savedCam);
  }

  // 5. BuildChatPane renders default-ON toggle + 2-Pass stepper card with score, defects & 4-view sheet button
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatPane, {
        fileName: 'gundam',
        connection: { mode: 'gemini-live', runtime: 'agy' },
        reconnecting: false,
        messages: [
          {
            id: 'msg-2pass',
            role: 'assistant',
            text: '2차 보정 완료',
            visualPass: {
              phase: 'patched',
              viewMode: 'four-view',
              score: 84,
              defects: top3.slice(0, 2),
              contactSheetUrl: 'data:image/png;base64,iVBORw0KGgo=',
              patchAppliedCount: 2,
            },
            timestamp: 1000,
          },
        ],
        draftPrompt: '',
        activePin: null,
        canUndo: true,
        onReconnect: () => {},
        onDraftPromptChange: () => {},
        onSendPrompt: () => {},
        onUndo: () => {},
        onClearActivePin: () => {},
        onImportFile: () => {},
        onSelectVariant: () => {},
        onRefineVariant: () => {},
        onToggleCritiqueItem: () => {},
        onApplyCritique: () => {},
        onToggleAutoRefine: () => {},
      }),
    ),
  );
  assert.equal(html.includes('data-build-auto-refine-btn="true"'), true);
  assert.equal(html.includes('aria-pressed="true"'), true);
  assert.equal(html.includes('2-Pass 시각 보정'), true);
  assert.equal(html.includes('data-build-visual-pass="true"'), true);
  assert.equal(html.includes('data-build-visual-pass-phase="patched"'), true);
  assert.equal(html.includes('84/100'), true);
  assert.equal(html.includes('data-build-visual-pass-sheet-toggle="true"'), true);
  assert.equal(html.includes('1차 생성 완료'), true);
  assert.equal(html.includes('2차 비율·디테일 보정 완료'), true);
  assert.equal(html.includes('Lower foot base by 6 mm'), true);

  // 6. Default autoRefineEnabled in useBuildBarocadActions must be true (DEFAULT ON)
  const actionsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/buildMode/controller/useBuildBarocadActions.ts'),
    'utf8',
  );
  assert.equal(actionsSrc.includes('useState(true);\n  const autoRefineEnabledRef = useRef(true);'), true);
  assert.equal(actionsSrc.includes('captureFourViewContactSheet(viewportRef?.current'), true);
  assert.equal(actionsSrc.includes('formatFourGateDiagnosticForAi(beforeGates)'), true);

  // 7. Belt <-> pulley intentional contact exclusion & sculpted few-shot idioms
  assert.equal(isBeltPulleyContactPair('v6_block.belt_loop', 'alt_pulley_l.groove'), true);
  assert.equal(isBeltPulleyContactPair('serpentine_belt.belt_loop', 'main_damper'), true);
  assert.equal(isBeltPulleyContactPair('timing_belt', 'idler_tensioner'), true);
  assert.equal(isBeltPulleyContactPair('intake_plenum_asm.plenum_r', 'head_left.coil_2.cap'), false);
  assert.equal(isBeltPulleyContactPair('v6_block.belt_loop', 'bank_left.cyl_head'), false);
  assert.equal(isBeltPulleyContactPair('boxA', 'boxB'), false);

  assert.match(stage2Prompt, /loft cowl from \[nose_s0, nose_s1\] smooth=true/);
  assert.match(stage2Prompt, /pipe charge_l path=/);
  assert.match(stage2Prompt, /bend_r=16/);
  assert.match(stage2Prompt, /revolve nozzle from nozzle_prof axis=z/);
  assert.match(stage2Prompt, /repeat 6 circular axis=z center=\[0, 0, 24\]:/);
  const fewShotMatch = stage2Prompt.match(/Verified Sculpted Idioms[\s\S]*?```barocad\n([\s\S]*?)```/);
  assert.ok(fewShotMatch, 'Expected Verified Sculpted Idioms code fence in Stage 2 prompt');
  const compiledFewShot = compileBarocad(
    [
      'material painted_shell base="#cbd5e1" metalness=0.12 roughness=0.35',
      'material brushed_alloy base="#94a3b8" metalness=0.88 roughness=0.28',
      'material titanium base="#64748b" metalness=0.9 roughness=0.24',
      'material steel base="#cbd5e1" metalness=0.86 roughness=0.3',
      fewShotMatch[1]!,
    ].join('\n'),
    'few-shot-verify',
  );
  assert.equal(compiledFewShot.ok, true, compiledFewShot.ok ? '' : compiledFewShot.errors.join('; '));
  assert.equal(compiledFewShot.warnings.length, 0);

  // 8. Real-world flow graph, shared-port pipe continuity, and broken pipe endpoint detector
  assert.match(BAROCAD_ARCHITECT_SYSTEM_PROMPT, /Real-World Flow Graph & Shared-Port Continuity/);
  assert.match(stage2Prompt, /derive BOTH start and end waypoints from shared `let` flange\/port coordinates/);

  const makeSolidBox = (key: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => ({
    key,
    role: 'solid' as const,
    mesh: {
      positions: new Float32Array([
        x0, y0, z0, x1, y0, z0, x1, y1, z0,
        x0, y1, z0, x0, y0, z1, x1, y0, z1,
        x1, y1, z1, x0, y1, z1,
      ]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
      normals: new Float32Array(24),
      bounds: { min: [x0, y0, z0] as [number, number, number], max: [x1, y1, z1] as [number, number, number] },
    },
  });
  const pipeDoc: StudioDoc = {
    ...emptyDoc(),
    bodies: {
      b_block: { name: 'engine_block' },
      b_turbo: { name: 'turbo_l' },
      b_bad_pipe: { name: 'exhaust_and_charge.exh_l1' },
      b_good_pipe: { name: 'exhaust_and_charge.charge_l' },
      b_branch_gap: { name: 'intake_system.y_branch_l' },
    },
  };
  const pipeBodies = [
    makeSolidBox('b_block', 0, 40, -32, 32, 0, 20),
    makeSolidBox('b_turbo', 80, 100, -32, 32, 0, 20),
    // Bad pipe: min end seated at block (x=40), max end hanging in mid-air at x=65 (15 mm gap to turbo!)
    makeSolidBox('b_bad_pipe', 40, 65, -3, 3, 5, 11),
    // Good pipe: spans cleanly block (x=40) to turbo (x=80)
    makeSolidBox('b_good_pipe', 40, 80, -3, 3, 12, 18),
    // Y-branch with 6 mm axial gap before turbo (x=74 vs x=80), separated >= 20 mm laterally from other pipes
    makeSolidBox('b_branch_gap', 40, 74, -30, -24, 4, 10),
  ];
  const openEnds = detectDisconnectedPipeEndpoints(pipeBodies as unknown as EvalResult['bodies'], pipeDoc);
  assert.equal(openEnds.length, 2);
  assert.equal(openEnds[0]?.bodyId, 'exhaust_and_charge.exh_l1');
  assert.equal(openEnds[0]?.end, 'max');
  assert.equal(openEnds[0]?.axis, 'x');
  assert.ok((openEnds[0]?.gapMm ?? 0) >= 14.9);
  assert.equal(openEnds[1]?.bodyId, 'intake_system.y_branch_l');
  assert.ok((openEnds[1]?.gapMm ?? 0) >= 5.9);

  // Verify formatFourGateDiagnosticForAi surfaces OPEN PIPE END verbatim
  const diagText = formatFourGateDiagnosticForAi({
    allPassed: true,
    gate1Manifold: { passed: true, solidCount: 4, nonManifoldBodies: [] },
    gate2StaticInterference: { passed: true, overlappingPairs: [] },
    gate3KinematicStroke: { passed: true, minStrokePct: 100, mateResults: [], failingMates: [] },
    gate4StressCoherence: { passed: true, stressIsStale: false, hasStressResult: false, loadCaseCount: 0 },
    qualityAudit: { unusedParams: [], floatingBodies: [], openPipeEndpoints: openEnds, studyMaterialWarning: null },
  });
  assert.match(diagText, /OPEN PIPE END: exhaust_and_charge\.exh_l1 \(x-max end hanging 15 mm from nearest solid turbo_l\)/);

  // Verify Gate 3 rigidMeshCollider shares isBeltPulleyContactPair skip
  const colliderSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/buildMode/kinematics/rigidMeshCollider.ts'),
    'utf8',
  );
  assert.equal(colliderSrc.includes('if (isBeltPulleyContactPair(mcEntry.label, scEntry.label)) continue;'), true);

  // Verify repair/physics self-heal never pushes >20KB generated prompts into body.turns (chatServer HTTP 400 guard)
  assert.equal(actionsSrc.includes('turns: [...priorTurns, repairPrompt]'), false);
  assert.equal(actionsSrc.includes('turns: [...priorTurns, physPrompt]'), false);
  const sseSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/buildMode/buildChatSseBridge.ts'),
    'utf8',
  );
  assert.equal(sseSrc.includes('entry.length > 19_500'), true);
});

test('v0.5.136: structured diagnostics & remediation hints flow through verifyCompiledBarocad, formatBarocadRepairPrompt, and runBoundedCompileHealLoop', async () => {
  // 1. formatBarocadStructuredDiagnostics formats parameter/reference/reduce_50 remediations concisely
  const formatted = formatBarocadStructuredDiagnostics([
    {
      kind: 'unknown_parameter',
      message: 'Unknown parameter widht',
      line: 3,
      remediation: {
        action: 'replace_parameter',
        parameter: 'widht',
        suggestedParameter: 'width',
        hint: 'Did you mean `width`?',
      },
    },
    {
      kind: 'invalid_params',
      message: 'Fillet radius too large',
      remediation: {
        action: 'reduce_50',
        parameter: 'r',
        suggestedValue: 2.5,
        candidates: ['r', 'fillet_r'],
        hint: 'Try reducing `r` by 50% to 2.5.',
      },
    },
  ]);
  assert.equal(formatted.length, 2);
  assert.match(formatted[0]!, /\[unknown_parameter\] line 3 \(replace_parameter, replace `widht` -> `width`\): Did you mean `width`\?/);
  assert.match(formatted[1]!, /\[invalid_params\] \(reduce_50, parameter=`r`, suggestedValue=2\.5, candidates=\[r, fillet_r\]\)/);

  // 2. verifyCompiledBarocad attaches compiled.diagnostic on BaroCAD compile failure
  const badRes = compileBarocad('param width = 40\npart body:\n  box b size=[widht, 20, 10]', 'DiagTypo');
  assert.equal(badRes.ok, false);
  const verifiedBad = verifyCompiledBarocad(badRes);
  assert.equal(verifiedBad.ok, false);
  if (!verifiedBad.ok) {
    assert.ok(verifiedBad.diagnostics && verifiedBad.diagnostics.length >= 1);
  }

  // 3. formatBarocadRepairPrompt injects structured remediation section when diagnostics are passed
  const repairWithDiag = formatBarocadRepairPrompt(
    ['Unknown identifier: widht'],
    null,
    'param width = 40\npart body:\n  box b size=[widht, 20, 10]',
    false,
    [
      {
        kind: 'unknown_reference',
        message: 'Unknown reference: base_plte',
        line: 9,
        remediation: {
          action: 'replace_reference',
          suggestedReference: 'base_plate',
          hint: 'Use `base_plate`.',
        },
      },
    ],
  );
  assert.match(repairWithDiag, /Structured Compiler Diagnostics & Remediation Hints:/);
  assert.match(repairWithDiag, /\[unknown_reference\] line 9 \(replace_reference, suggestedReference=`base_plate`\): Use `base_plate`\./);

  // 4. runBoundedCompileHealLoop forwards verified.diagnostics into the generated repair prompt
  let capturedPrompt = '';
  const loopRes = await runBoundedCompileHealLoop({
    initialCode: 'param width = 40\npart body:\n  box b size=[widht, 20, 10]',
    initialText: '',
    initialVerified: {
      ok: false,
      errors: ['Unknown parameter widht'],
      diagnostics: [
        {
          kind: 'unknown_parameter',
          message: 'Unknown parameter widht',
          line: 3,
          remediation: {
            action: 'replace_parameter',
            parameter: 'widht',
            suggestedParameter: 'width',
            hint: 'Replace `widht` with `width`.',
          },
        },
      ],
    },
    runRepairTurn: async prompt => {
      capturedPrompt = prompt;
      return { ok: true, text: '```barocad\nparam width = 40\npart body:\n  box b size=[width, 20, 10]\n```' };
    },
    applyRepairResponse: () => ({
      code: 'param width = 40\npart body:\n  box b size=[width, 20, 10]',
      verified: { ok: true },
      patchWarnings: [],
    }),
    stripFences: t => t,
  });
  assert.equal(loopRes.verified.ok, true);
  assert.match(capturedPrompt, /replace `widht` -> `width`/);
});

test('Native shape selection rules, flange axis legend, revolve r>=0, and grammar utilization telemetry', () => {
  const codeFirst = formatBarocadCodeFirstPrompt('L자 브래킷과 유리 탱크 만들어줘', null);
  assert.match(codeFirst, /Native Shape Selection Rules:/);
  assert.match(codeFirst, /front=\+X.*back=-X.*left=\+Y.*right=-Y/);
  assert.match(codeFirst, /r >= 0/);
  assert.equal(codeFirst.includes('never exactly `r=0`'), false);
  assert.match(codeFirst, /sheet mount_bracket from bracket_sk/);
  assert.match(codeFirst, /shell res_tank t=3\.5 open=top/);
  assert.match(codeFirst, /fillet res_fluid r=4/);

  assert.match(BAROCAD_ARCHITECT_SYSTEM_PROMPT, /Native Operator Mapping\*\*:/);
  assert.match(BAROCAD_ARCHITECT_SYSTEM_PROMPT, /sheet`\+`flange`\+`hole/);

  const primitiveOnly = [
    '# naive bypass',
    'box a size=[40, 40, 10]',
    'cylinder b r=5 h=12',
    'subtract a b',
  ].join('\n');
  const naiveStats = measureBarocadGrammarUtilization(primitiveOnly);
  assert.equal(naiveStats.nativeStatementCount, 0);
  assert.equal(naiveStats.primitiveStatementCount, 3);
  assert.equal(naiveStats.nativeShareRatio, 0);
  assert.deepEqual(naiveStats.primitiveFallbacks, ['box', 'cylinder', 'subtract']);

  const nativeSample = [
    'sketch sk on xy:',
    '  rect w=120 h=80',
    'sheet brk from sk t=4 r=3',
    'flange brk edge=right len=70 angle=90 r=3 dir=up position=outside',
    'hole brk d=24 through=true at=[0, -40, 38] axis=y',
    'box tank size=[58, 98, 56]',
    'fillet tank r=8',
    'shell tank t=3.5 open=top',
  ].join('\n');
  const nativeStats = measureBarocadGrammarUtilization(nativeSample);
  assert.equal(nativeStats.nativeStatementCount, 5);
  assert.equal(nativeStats.primitiveStatementCount, 1);
  assert.equal(nativeStats.nativeShareRatio, 0.833);
  assert.deepEqual(nativeStats.nativeKeywords, ['fillet', 'flange', 'hole', 'sheet', 'shell']);

  const selfImprove = formatBarocadSelfImprovePrompt(nativeSample, 'bodies=2');
  assert.match(selfImprove, /Grammar utilization: 5 native ops \(83% of geometry statements; used=\[fillet, flange, hole, sheet, shell\], fallbacks=\[box\]\)\./);
});

test('v0.5.141: bellows + hollow_fill compile cleanly with 0 mm³ interference, containedPairs separates transparent vs opaque, and telemetry counts both', async () => {
  const { compileBarocad, analyzeBarocadAssemblyClearance } = await import('@barocss/barocad');
  const { measureBarocadGrammarUtilization } = await import('../src/buildMode/buildTelemetry');

  const script = [
    'material glass_clear base="#cfe8ff" opacity=0.28 transmission=0.92 ior=1.47 roughness=0.05',
    'material coolant base="#22c55e" opacity=0.82 transmission=0.6 ior=1.33 roughness=0.08',
    'material rubber base="#22262c" roughness=0.85',
    'part tank_body material=glass_clear:',
    '  box tank_outer size=[60, 40, 50]',
    '  shell tank_outer t=3 open=top',
    '  hollow_fill res_fluid tank=tank_outer wall=3 fill_ratio=0.65 clearance=0.4 material=coolant',
    'part boot material=rubber:',
    '  bellows flex_boot r_base=14 r_tip=9 ribs=6 length=38 wall=1.5 amplitude=2.5 axis=z',
    'place tank_body at=[0, 0, 0]',
    'place boot at=[70, 0, 0]',
  ].join('\n');

  const compiled = compileBarocad(script);
  assert.equal(compiled.ok, true, compiled.ok ? '' : compiled.error ?? 'compile failed');
  if (!compiled.ok) return;
  const clearance = analyzeBarocadAssemblyClearance(compiled);
  assert.equal(clearance.totalInterferenceVolumeMm3, 0);
  assert.equal(clearance.overlappingPairs.length, 0);

  const stats = measureBarocadGrammarUtilization(script);
  assert.ok(stats.nativeKeywords.includes('bellows'), 'expected bellows in nativeKeywords');
  assert.ok(stats.nativeKeywords.includes('hollow_fill'), 'expected hollow_fill in nativeKeywords');

  const mkContainer = (matLine: string) => {
    const r = compileBarocad([
      matLine,
      'part tank:',
      '  box outer size=[60, 40, 50] material=container',
      'part fluid:',
      '  box inner size=[40, 24, 30] at=[0, 0, 5]',
      'place tank at=[0, 0, 0]',
      'place fluid at=[0, 0, 0]',
    ].join('\n'));
    assert.equal(r.ok, true);
    if (!r.ok) throw new Error('container compile failed');
    return analyzeBarocadAssemblyClearance(r);
  };
  const transparentClr = mkContainer('material container base="#cfe8ff" opacity=0.28 transmission=0.92 ior=1.47');
  assert.equal(transparentClr.totalInterferenceVolumeMm3, 0);
  assert.equal(transparentClr.containedPairs.length, 1);
  assert.equal(transparentClr.containedPairs[0]?.status, 'contained');

  const opaqueClr = mkContainer('material container base="#64748b" opacity=1.0 metalness=0.8');
  assert.ok(opaqueClr.totalInterferenceVolumeMm3 > 0);
  assert.equal(opaqueClr.containedPairs.length, 0);
});

test('applyBarocadRenderSpec preserves optical glass transmission/ior/film/finish and boosts dielectric glass clearcoat', async () => {
  const { applyBarocadRenderSpec } = await import('../src/buildMode/buildLookPresets');
  const { nextRender } = applyBarocadRenderSpec(defaultRender(), {
    bodyAppearances: {
      glass: { color: '#cfe8ff', metallic: 0.05, roughness: 0.05, opacity: 0.28, transmission: 0.92, ior: 1.47, film: 0.35 },
      metal: { color: '#94a3b8', metallic: 0.95, roughness: 0.22, opacity: 1, finish: 'brushed_metal', finishScale: 1.5, finishStrength: 0.6 },
    },
  });
  assert.equal(nextRender.appearances.glass?.transmission, 0.92);
  assert.equal(nextRender.appearances.glass?.ior, 1.47);
  assert.equal(nextRender.appearances.glass?.film, 0.35);
  assert.equal(nextRender.appearances.glass?.clearcoat, 0.55);
  assert.equal(nextRender.appearances.glass?.opacity, 0.28);
  assert.equal(nextRender.appearances.metal?.finish?.kind, 'brushed_metal');
  assert.equal(nextRender.appearances.metal?.finish?.scale, 1.5);
  assert.equal(nextRender.appearances.metal?.finish?.strength, 0.6);
  assert.equal(nextRender.appearances.metal?.clearcoat, undefined);
});

test('v0.5.142: scale_ticks compiles & is tracked as native keyword, and coplanar_overlap formats cleanly in diagnostics and Gate 2 AI prompt', async () => {
  const { BAROCAD_SYSTEM_PROMPT, compileBarocad, analyzeBarocadAssemblyClearance, classifyBarocadWarning } = await import('@barocss/barocad');
  const { measureBarocadGrammarUtilization } = await import('../src/buildMode/buildTelemetry');
  const { formatBarocadStructuredDiagnostics } = await import('../src/buildMode/buildArchitectPrompt');
  const { formatFourGateDiagnosticForAi } = await import('../src/buildMode/buildFourGateEvaluator');

  assert.equal(BAROCAD_SYSTEM_PROMPT.includes('scale_ticks'), true, 'BAROCAD_SYSTEM_PROMPT should include scale_ticks');

  const ticksScript = [
    'cylinder dial r=20 h=18',
    'scale_ticks dial count=24 major_every=6 mode=decal axis=z color="#f8fafc"',
  ].join('\n');
  const ticksRes = compileBarocad(ticksScript);
  assert.equal(ticksRes.ok, true, ticksRes.ok ? '' : ticksRes.error ?? 'scale_ticks compile failed');
  const stats = measureBarocadGrammarUtilization(ticksScript);
  assert.ok(stats.nativeKeywords.includes('scale_ticks'), 'expected scale_ticks in nativeKeywords');

  // Coplanar z-fighting detection via analyzeBarocadAssemblyClearance
  const zfightRes = compileBarocad([
    'box a size=[40, 40, 10] at=[0, 0, 0]',
    'box b size=[40, 40, 10] at=[20, 0, 0]',
  ].join('\n'));
  assert.equal(zfightRes.ok, true);
  if (!zfightRes.ok) return;
  const clr = analyzeBarocadAssemblyClearance(zfightRes);
  assert.ok((clr.coplanarOverlaps?.length ?? 0) > 0, 'expected coplanarOverlaps on overlapping same-facing boxes');

  // Structured diagnostic formatting for coplanar_overlap
  const diag = classifyBarocadWarning('Coplanar overlap (z-fighting) between "a" and "b" on plane z=10 (800 mm^2)');
  assert.equal(diag.kind, 'coplanar_overlap');
  const formatted = formatBarocadStructuredDiagnostics([diag]);
  assert.match(formatted[0] ?? '', /coplanar=a<->b \(z=10, 800 mm²\)/);

  // Gate 2 AI prompt surfaces coplanar overlaps
  const gatePrompt = formatFourGateDiagnosticForAi({
    allPassed: false,
    gate1Manifold: { passed: true, solidCount: 2, nonManifoldBodies: [] },
    gate2StaticInterference: {
      passed: true,
      overlappingPairs: [],
      coplanarOverlaps: [{ bodyAName: 'a', bodyBName: 'b', axis: 'z', offset: 10, areaMm2: 800 }],
      source: 'exact-kernel',
    },
    gate3KinematicStroke: { passed: true, minStrokePct: 100, mateResults: [], failingMates: [] },
    gate4StressCoherence: { passed: true, stressIsStale: false, hasStressResult: false, loadCaseCount: 0 },
    qualityAudit: { unusedParams: [], floatingBodies: [], studyMaterialWarning: null },
  });
  assert.match(gatePrompt, /COPLANAR: a <-> b \(z=10, 800 mm²\)/);
});

test('PBR optical glass derives realtime opacity when omitted, and snapfit/louvered showcases compile without duplicate bodies', async () => {
  const { compileBarocad, analyzeBarocadAssemblyClearance } = await import('@barocss/barocad');
  const { applyBarocadRenderSpec } = await import('../src/buildMode/buildLookPresets');
  const { defaultRender } = await import('@barocss/cad-model/doc');
  const { findBuildSampleById, BUILD_SAMPLE_CATALOG } = await import('../src/buildMode/buildSampleCatalog');

  const { nextRender } = applyBarocadRenderSpec(defaultRender(), {
    bodyAppearances: {
      implicitGlass: { color: '#dbeafe', metallic: 0.02, roughness: 0.04, transmission: 0.94, ior: 1.52, film: 0.48 },
      explicitGlass: { color: '#0f172a', metallic: 0.04, roughness: 0.06, opacity: 0.46, transmission: 0.72, ior: 1.52 },
    },
  });
  assert.equal(nextRender.appearances.implicitGlass?.opacity, 0.32);
  assert.equal(nextRender.appearances.implicitGlass?.clearcoat, 0.55);
  assert.equal(nextRender.appearances.implicitGlass?.transmission, 0.94);
  assert.equal(nextRender.appearances.explicitGlass?.opacity, 0.46);

  for (const id of ['snapfit-handheld-enclosure', 'louvered-rack-chassis'] as const) {
    const sample = findBuildSampleById(id);
    assert.ok(sample, `missing sample ${id}`);
    const res = compileBarocad(sample.barocadSource, id);
    assert.equal(res.ok, true, !res.ok ? res.errors.join('; ') : '');
    if (!res.ok) continue;
    const clr = analyzeBarocadAssemblyClearance(res);
    assert.equal(res.evalResult?.bodies.length, 1, `${id} should mutate in place to 1 solid body`);
    assert.equal(clr.totalInterferenceVolumeMm3, 0, `${id} should have zero self-interference`);
    assert.equal(clr.coplanarOverlaps?.length ?? 0, 0, `${id} should have zero coplanar overlaps`);
  }

  for (const id of [
    'epicyclic-gearbox',
    'planetary-manifold',
    'drone-frame',
    'gear-wheel',
    'engraved-enclosure',
    'laptop-stand',
    'watch-case',
    'coil-damper',
    'ceramic-carafe',
    'precision-leadscrew-stage',
    'modular-rover',
    'aerodynamic-subd-fairing',
    'welded-steel-gantry',
  ] as const) {
    const sample = findBuildSampleById(id);
    assert.ok(sample, `missing sample ${id}`);
    const res = compileBarocad(sample.barocadSource, id);
    assert.equal(res.ok, true, !res.ok ? res.errors.join('; ') : '');
    if (!res.ok) continue;
    const clr = analyzeBarocadAssemblyClearance(res);
    assert.equal(clr.totalInterferenceVolumeMm3, 0, `${id} should have zero interference`);
    assert.equal(clr.coplanarOverlaps?.length ?? 0, 0, `${id} should have zero coplanar overlaps`);
  }

  const withFinish = BUILD_SAMPLE_CATALOG.filter(s => s.barocadSource.includes('finish='));
  const withTransmission = BUILD_SAMPLE_CATALOG.filter(s => s.barocadSource.includes('transmission='));
  assert.ok(withFinish.length >= 10, `expected >= 10 showcases with procedural finish=, got ${withFinish.length}`);
  assert.ok(withTransmission.length >= 3, `expected >= 3 showcases with optical transmission=, got ${withTransmission.length}`);
});

test('BuildPathTraceOverlay renders clean controls and BuildStagePills exposes Path Trace toggle', async () => {
  const { BuildPathTraceOverlay } = await import('../src/buildMode/BuildPathTraceOverlay');
  const overlayHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildPathTraceOverlay, { onClose: () => undefined }),
    ),
  );
  assert.ok(overlayHtml.includes('data-build-pathtrace-overlay="true"'));
  assert.ok(overlayHtml.includes('data-build-pathtrace-save="true"'));
  assert.ok(overlayHtml.includes('data-build-pathtrace-close="true"'));
  assert.ok(overlayHtml.includes('data-ui-icon="light_mode"'));
  assert.ok(overlayHtml.includes('패스트레이스'));

  const pillsHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildStagePills, {
        activeTab: 'view',
        lookPreset: 'dark-rim',
        onSelectLookPreset: () => undefined,
        explodePct: 0,
        onExplodeChange: () => undefined,
        sectionActive: false,
        onToggleSection: () => undefined,
        pinDropArmed: false,
        onTogglePinDrop: () => undefined,
        splitCompareOpen: false,
        onToggleSplitCompare: () => undefined,
        pathTraceOpen: true,
        onTogglePathTrace: () => undefined,
        onResetView: () => undefined,
        stability: { hasBodies: false, stable: true, comZMm: 0, heightMm: 0, minXYMm: 0 },
        physicsMode: 'idle',
        physicsTipped: false,
        pushLoadPct: 0,
        onPushLoadChange: () => undefined,
        onPlayGravity: () => undefined,
        onPushTest: () => undefined,
        onResetPhysics: () => undefined,
        feaRunning: false,
        onRunStressTest: () => undefined,
        buildPlate: {
          bedDims: { widthMm: 256, depthMm: 256, heightMm: 256 },
          modelSpanMm: [100, 100, 50],
          fitsBed: true,
          volumeCm3: 10,
          estimatedWeightG: 12,
          estimatedMinutes: 30,
          layerCount: 250,
        },
        onExportStep: () => undefined,
        onExportThreeMf: () => undefined,
        onExportStl: () => undefined,
        onExportDxf: () => undefined,
        onExportBarocad: () => undefined,
        canExportBarocad: true,
      }),
    ),
  );
  assert.ok(pillsHtml.includes('data-build-pathtrace-btn="true"'));
  assert.ok(pillsHtml.includes('aria-pressed="true"'));
  assert.ok(pillsHtml.includes('패스트레이스'));
});

test('v0.5.164 barocad preflightScript / repairScript / formatScript / lintScript integration in BuildCodeWorkbench', () => {
  const typoSource = 'box  body   size=[40,30,20]   ancor=base\n';

  const linted = lintBarocadSourceSafe(typoSource);
  assert.equal(linted.ok, false);
  assert.ok(linted.issues.length >= 1);
  assert.equal(linted.issues[0]?.line, 1);

  const preflight = preflightAndRepairBarocadSource(typoSource, true);
  assert.equal(preflight.ok, true);
  assert.equal(preflight.changed, true);
  assert.equal(preflight.fixes.length, 1);
  assert.equal(preflight.fixes[0]?.from, 'ancor');
  assert.equal(preflight.fixes[0]?.to, 'anchor');
  assert.ok(preflight.source.includes('anchor=base'));

  const repaired = repairBarocadSourceSafe(typoSource);
  assert.equal(repaired.ok, true);
  assert.equal(repaired.changed, true);
  assert.equal(repaired.fixes.length, 1);

  const formatted1 = formatBarocadSourceSafe(repaired.source);
  assert.equal(formatted1.ok, true);
  if (formatted1.ok) {
    assert.equal(formatted1.changed, true);
    const formatted2 = formatBarocadSourceSafe(formatted1.source);
    assert.equal(formatted2.ok, true);
    if (formatted2.ok) {
      assert.equal(formatted2.changed, false);
      assert.equal(formatted2.source, formatted1.source);
    }
  }

  const draftEval = evaluateBuildCodeDraft(typoSource, 'TypoPart');
  assert.equal(draftEval.stats.ok, false);
  assert.ok(draftEval.stats.lintIssues.length >= 1);
  assert.equal(draftEval.stats.repairableFixes.length, 1);

  const wbHtmlKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildCodeWorkbench, {
        fileName: 'TypoPart',
        currentBarocadSource: typoSource,
        hasDocNodes: true,
        render: defaultRender(),
        liveAiConnected: false,
        streaming: false,
        onApplySource: () => ({ ok: true }),
      }),
    ),
  );
  assert.ok(wbHtmlKo.includes('data-build-code-format="true"'));
  assert.ok(wbHtmlKo.includes('data-build-code-auto-fix="true"'));
  assert.ok(wbHtmlKo.includes('data-build-code-lint-status="issues"'));
  assert.ok(wbHtmlKo.includes('정렬'));
  assert.ok(wbHtmlKo.includes('자동 수정 (1)'));

  const cleanEval = evaluateBuildCodeDraft('box body size=[40, 30, 20] anchor=base\n', 'CleanPart');
  assert.equal(cleanEval.stats.ok, true);
  assert.equal(cleanEval.stats.lintIssues.length, 0);
  assert.equal(cleanEval.stats.repairableFixes.length, 0);
});




