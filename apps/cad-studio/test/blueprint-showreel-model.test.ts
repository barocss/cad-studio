import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { defaultRender } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import { OrbitCamera } from '../src/viewport/camera';
import { compileBarocad } from '../src/buildMode/barocadCompiler';
import { buildAtomicBarocadDoc } from '../src/buildMode/buildLookPresets';
import { findBuildSampleById } from '../src/buildMode/buildSampleCatalog';
import {
  buildReplayPrefixDoc,
  computeSolidReplayCheckpoints,
} from '../src/buildMode/controller/buildProgressiveReplay';
import {
  classifyActiveRisingPart,
  computeShowreelCameraPose,
  computeShowreelStepDurationMs,
  extractBlueprintFloorPlan,
  formatBlueprintCommandTicker,
  projectWorldPointSafe,
  projectWorldSegmentClipped,
} from '../src/buildMode/blueprintShowreelModel';
import { BuildBlueprintShowreelOverlay } from '../src/buildMode/BuildBlueprintShowreelOverlay';
import { BuildStagePills } from '../src/buildMode/BuildStagePills';
import { computeBuildPlateSummary, computeStabilitySummary } from '../src/buildMode/buildChatEngine';

function makeMockBody(key: string, positions: readonly number[]): BodyResult {
  const arr = Float32Array.from(positions);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i + 2 < arr.length; i += 3) {
    const x = arr[i]!;
    const y = arr[i + 1]!;
    const z = arr[i + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    key,
    mesh: {
      positions: arr,
      normals: new Float32Array(arr.length),
      indices: new Uint32Array(0),
      edges: new Float32Array(0),
      faces: [],
      edgeGroups: [],
      bounds: {
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ],
      },
    },
  } as unknown as BodyResult;
}

function makeMockCylinderPositions(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  z0: number,
  z1: number,
  segments = 32,
): number[] {
  const pts: number[] = [];
  if (rInner <= 0) {
    pts.push(cx, cy, z0, cx, cy, z1);
  }
  for (let i = 0; i < segments; i++) {
    const th = (2 * Math.PI * i) / segments;
    const c = Math.cos(th);
    const s = Math.sin(th);
    pts.push(cx + rOuter * c, cy + rOuter * s, z0);
    pts.push(cx + rOuter * c, cy + rOuter * s, z1);
    if (rInner > 0) {
      pts.push(cx + rInner * c, cy + rInner * s, z0);
      pts.push(cx + rInner * c, cy + rInner * s, z1);
    }
  }
  return pts;
}

function makeMockLShapePositions(z0: number, z1: number): number[] {
  // L-shape in XY: [0,0]->[40,0]->[40,12]->[14,12]->[14,36]->[0,36]
  const poly: readonly [number, number][] = [
    [0, 0],
    [40, 0],
    [40, 12],
    [14, 12],
    [14, 36],
    [0, 36],
  ];
  const pts: number[] = [];
  for (const [x, y] of poly) {
    pts.push(x, y, z0, x, y, z1);
  }
  return pts;
}

test('extractBlueprintFloorPlan returns null for empty or non-finite bodies', () => {
  assert.equal(extractBlueprintFloorPlan([], 'empty.barocad'), null);

  const nanBody = makeMockBody('bad', [
    Number.NaN, 0, 0,
    Number.POSITIVE_INFINITY, 10, 5,
    0, Number.NEGATIVE_INFINITY, 2,
  ]);
  assert.equal(extractBlueprintFloorPlan([nanBody], 'corrupt.barocad'), null);
});

test('extractBlueprintFloorPlan extracts circular, annular, and L-shape convex-hull footprints, A.. grid axes, W/D dimensions, and non-overlapping Title Block', () => {
  const lBracket = makeMockBody('l_bracket', makeMockLShapePositions(2, 26));
  const dome = makeMockBody('dome_cap', makeMockCylinderPositions(75, 18, 16, 0, 2, 42));
  const pipe = makeMockBody('hollow_pipe', makeMockCylinderPositions(125, 18, 18, 10, 2, 55));

  const plan = extractBlueprintFloorPlan([lBracket, dome, pipe], 'winter_garden_pavilion.barocad');
  assert.ok(plan, 'Expected valid BlueprintFloorPlan');
  assert.equal(plan!.zFloor, 2);
  assert.equal(plan!.cleanProjectName, 'WINTER GARDEN PAVILION');
  assert.equal(plan!.footprints.length, 3);

  const [fpL, fpDome, fpPipe] = plan!.footprints;
  assert.equal(fpL!.kind, 'polygon');
  // Convex hull of L-shape (0,0)-(40,0)-(40,12)-(14,12)-(14,36)-(0,36) drops inner concave (14,12) -> 5 hull vertices
  assert.equal(fpL!.outerLoop.length, 5);
  assert.equal(fpL!.outerLoop.every(p => p[2] === plan!.zFloor), true);

  assert.equal(fpDome!.kind, 'circular');
  assert.equal(fpDome!.outerLoop.length, 32);
  assert.equal(fpDome!.innerLoop, undefined);

  assert.equal(fpPipe!.kind, 'annular');
  assert.equal(fpPipe!.outerLoop.length, 32);
  assert.ok(fpPipe!.innerLoop && fpPipe!.innerLoop.length === 24);

  // Architectural / engineering grid axes: 4..6 vertical (A..) + 4..5 horizontal (1..)
  const verticalAxes = plan!.gridAxes.filter(a => a.orientation === 'vertical');
  const horizontalAxes = plan!.gridAxes.filter(a => a.orientation === 'horizontal');
  assert.ok(verticalAxes.length >= 4 && verticalAxes.length <= 6);
  assert.ok(horizontalAxes.length >= 4 && horizontalAxes.length <= 5);
  assert.equal(verticalAxes[0]!.id, 'A');
  assert.equal(verticalAxes[1]!.id, 'B');
  assert.equal(horizontalAxes[0]!.id, '1');
  assert.equal(horizontalAxes[1]!.id, '2');

  // Overall W and D dimensions
  assert.equal(plan!.dimensions.length, 2);
  const widthDim = plan!.dimensions.find(d => d.axis === 'width')!;
  const depthDim = plan!.dimensions.find(d => d.axis === 'depth')!;
  assert.equal(widthDim.valueMm, 143); // [0 .. 125+18]
  assert.equal(depthDim.valueMm, 36); // [0 .. 36]
  assert.match(widthDim.label, /143 mm/);
  assert.match(depthDim.label, /36 mm/);

  // Title Block content, 4-row full-width vertical stack, 3 horizontal dividers, & strict non-overlap
  assert.equal(plan!.titleBlock.rows.length, 4);
  assert.equal(plan!.titleBlock.dividers.length, 3);
  const rowTexts = plan!.titleBlock.rows.map(r => r.text).join(' | ');
  assert.match(rowTexts, /BAROCSS 3D BUILD/);
  assert.match(rowTexts, /PROJECT: WINTER GARDEN PAVILION/);
  assert.match(rowTexts, /ARCHITECT: ANTIGRAVITY/);
  assert.match(rowTexts, /SCALE 1:1/);

  const [tbMinX, tbMinY] = plan!.titleBlock.min;
  const [tbMaxX, tbMaxY] = plan!.titleBlock.max;
  assert.ok(tbMaxX > tbMinX && tbMaxY > tbMinY);

  // Every divider must be a full-width horizontal divider (zero vertical split dividers)
  for (const [d0, d1] of plan!.titleBlock.dividers) {
    assert.ok(Math.abs(d0[0] - tbMinX) < 1e-6 && Math.abs(d1[0] - tbMaxX) < 1e-6);
    assert.ok(Math.abs(d0[1] - d1[1]) < 1e-6, 'Title block dividers must be strictly horizontal');
    assert.ok(d0[1] > tbMinY && d0[1] < tbMaxY);
  }

  // All 4 rows share identical full-width left alignment and strictly decreasing Y anchor coordinates
  const expectedAnchorX = plan!.titleBlock.rows[0]!.anchorWorld[0];
  assert.ok(expectedAnchorX > tbMinX && expectedAnchorX < tbMinX + (tbMaxX - tbMinX) * 0.15);
  for (let i = 0; i < plan!.titleBlock.rows.length; i++) {
    const row = plan!.titleBlock.rows[i]!;
    assert.equal(
      row.anchorWorld[0],
      expectedAnchorX,
      `Row ${row.id} must share full-width left X alignment with row 0`,
    );
    if (i > 0) {
      const prevRow = plan!.titleBlock.rows[i - 1]!;
      assert.ok(
        row.anchorWorld[1] < prevRow.anchorWorld[1],
        `Row ${row.id} Y (${row.anchorWorld[1]}) must be strictly below ${prevRow.id} Y (${prevRow.anchorWorld[1]})`,
      );
    }
  }

  // Also verify ~116x116x71.8 mm compact square sheet layout has 4 non-overlapping stacked rows
  const compactSquareBody = makeMockBody('compact_gearbox', [
    -58, -58, 0, 58, -58, 0, 58, 58, 0, -58, 58, 0,
    -58, -58, 71.8, 58, -58, 71.8, 58, 58, 71.8, -58, 58, 71.8,
  ]);
  const compactPlan = extractBlueprintFloorPlan([compactSquareBody], 'planetary-manifold.barocad')!;
  assert.ok(compactPlan);
  assert.equal(compactPlan.titleBlock.dividers.length, 3);
  assert.equal(
    compactPlan.titleBlock.rows.every(
      r => r.anchorWorld[0] === compactPlan.titleBlock.rows[0]!.anchorWorld[0],
    ),
    true,
  );
  for (let i = 1; i < compactPlan.titleBlock.rows.length; i++) {
    assert.ok(
      compactPlan.titleBlock.rows[i]!.anchorWorld[1] < compactPlan.titleBlock.rows[i - 1]!.anchorWorld[1],
    );
  }

  for (const fp of plan!.footprints) {
    const overlapsX = Math.min(tbMaxX, fp.max[0]) > Math.max(tbMinX, fp.min[0]);
    const overlapsY = Math.min(tbMaxY, fp.max[1]) > Math.max(tbMinY, fp.min[1]);
    assert.equal(
      overlapsX && overlapsY,
      false,
      `Title block [${tbMinX}..${tbMaxX}, ${tbMinY}..${tbMaxY}] must never collide with footprint ${fp.key}`,
    );
  }
});

test('classifyActiveRisingPart transitions footprints across pending -> active (with 4 vertical elevationGuides) -> built on multi-step assemblies', () => {
  const part1 = makeMockBody('base_pad', [
    0, 0, 0, 50, 0, 0, 50, 40, 0, 0, 40, 0,
    0, 0, 12, 50, 0, 12, 50, 40, 12, 0, 40, 12,
  ]);
  const part2 = makeMockBody('column_tower', makeMockCylinderPositions(25, 20, 10, 0, 12, 48));
  const part3 = makeMockBody('side_wing', [
    65, 5, 0, 95, 5, 0, 95, 35, 0, 65, 35, 0,
    65, 5, 28, 95, 5, 28, 95, 35, 28, 65, 35, 28,
  ]);

  const plan = extractBlueprintFloorPlan([part1, part2, part3], 'assembly.barocad')!;
  assert.ok(plan);

  // Step 1: intermediate prefix key ('b1') matching part1 by XY footprint overlap
  const part1Prefix = makeMockBody('b1', [
    0, 0, 0, 50, 0, 0, 50, 40, 0, 0, 40, 0,
    0, 0, 12, 50, 0, 12, 50, 40, 12, 0, 40, 12,
  ]);
  const step1 = classifyActiveRisingPart(plan, [part1Prefix]);
  assert.deepEqual(
    step1.items.map(i => i.status),
    ['active', 'pending', 'pending'],
  );
  assert.equal(step1.activeFootprint?.key, 'base_pad');
  assert.deepEqual(step1.focusWorld, [25, 20, 12]);
  assert.equal(step1.elevationGuides.length, 4);
  for (const [bot, top] of step1.elevationGuides) {
    assert.equal(bot[0], top[0], 'Elevation guide must be strictly vertical in X');
    assert.equal(bot[1], top[1], 'Elevation guide must be strictly vertical in Y');
    assert.equal(bot[2], 0);
    assert.equal(top[2], 12);
  }

  // Step 2: part1 is now built, part2 rises to z = 48
  const step2 = classifyActiveRisingPart(plan, [part1, part2], step1.activeKeys);
  assert.deepEqual(
    step2.items.map(i => i.status),
    ['built', 'active', 'pending'],
  );
  assert.equal(step2.activeFootprint?.key, 'column_tower');
  assert.deepEqual(step2.focusWorld, [25, 20, 48]);
  assert.equal(step2.elevationGuides.length, 4);
  assert.equal(step2.elevationGuides.every(([, top]) => top[2] === 48), true);

  // Step 3: part1 & part2 built, part3 active at z = 28
  const step3 = classifyActiveRisingPart(plan, [part1, part2, part3], step2.activeKeys);
  assert.deepEqual(
    step3.items.map(i => i.status),
    ['built', 'built', 'active'],
  );
  assert.equal(step3.activeFootprint?.key, 'side_wing');
  assert.deepEqual(step3.focusWorld, [80, 20, 28]);

  // Real B-Rep progressive replay integration check on coil-damper
  const sample = findBuildSampleById('coil-damper')!;
  const compiled = compileBarocad(sample.barocadSource, 'coil-damper');
  assert.equal(compiled.ok, true);
  if (compiled.ok) {
    const { nextDoc } = buildAtomicBarocadDoc(compiled.doc, defaultRender(), compiled.render);
    const fullEval = evaluateDoc(nextDoc, 1);
    assert.equal(fullEval.ok, true);
    if (fullEval.ok) {
      const realPlan = extractBlueprintFloorPlan(fullEval.bodies, 'coil-damper.barocad')!;
      assert.ok(realPlan);
      assert.equal(realPlan.footprints.length, fullEval.bodies.length);
      const checkpoints = computeSolidReplayCheckpoints(nextDoc, 'ko');
      assert.ok(checkpoints.length >= 4);

      const firstStepDoc = buildReplayPrefixDoc(nextDoc, checkpoints[0]!.nodeCount);
      const firstEval = evaluateDoc(firstStepDoc, 1);
      assert.equal(firstEval.ok, true);
      if (firstEval.ok) {
        const cFirst = classifyActiveRisingPart(realPlan, firstEval.bodies);
        assert.ok(cFirst.activeFootprint, 'First real replay checkpoint must highlight an active rising part');
        assert.equal(cFirst.elevationGuides.length, 4);
        assert.ok(
          cFirst.items.some(i => i.status === 'pending'),
          'Step 1 of multi-part assembly must keep unbuilt parts in pending dashed blueprint state',
        );
      }
    }
  }
});

test('computeShowreelCameraPose smoothly tilts from near-top plan view (progress=0) through tilted perspective (0.5) to hero 3D view (1.0)', () => {
  const body = makeMockBody('pavilion', [
    -60, -40, 0, 60, -40, 0, 60, 40, 0, -60, 40, 0,
    -60, -40, 50, 60, -40, 50, 60, 40, 50, -60, 40, 50,
  ]);
  const plan = extractBlueprintFloorPlan([body], 'pavilion.barocad')!;
  assert.ok(plan);

  const pose0 = computeShowreelCameraPose(plan, 0, 1.6);
  const poseMid = computeShowreelCameraPose(plan, 0.5, 1.6);
  const pose1 = computeShowreelCameraPose(plan, 1, 1.6);

  for (const pose of [pose0, poseMid, pose1]) {
    assert.equal(pose.ortho, false);
    assert.ok(Number.isFinite(pose.distance) && pose.distance > 20);
    assert.ok(Number.isFinite(pose.yaw));
    assert.ok(Number.isFinite(pose.pitch));
    assert.ok(Number.isFinite(pose.fovY));
    assert.equal(pose.target.every(Number.isFinite), true);
  }

  // At progress=0: near-top architectural plan view (~83.7 deg pitch, -90 deg yaw)
  assert.ok(Math.abs(pose0.yaw - (-Math.PI * 0.5)) < 1e-6);
  assert.ok(Math.abs(pose0.pitch - Math.PI * 0.465) < 1e-6);

  // Monotonic tilt down & orbit sweep from 0 -> 0.5 -> 1.0
  assert.ok(pose0.pitch > poseMid.pitch && poseMid.pitch > pose1.pitch);
  assert.ok(pose0.yaw < poseMid.yaw && poseMid.yaw < pose1.yaw);
  assert.ok(Math.abs(pose1.pitch - Math.PI * 0.195) < 1e-6);
  assert.ok(Math.abs(pose1.yaw - (-Math.PI * 0.19)) < 1e-6);

  // Adaptive step duration bounds
  assert.equal(computeShowreelStepDurationMs(8, false, 520), 520);
  assert.equal(computeShowreelStepDurationMs(4, true), 920);
  assert.equal(computeShowreelStepDurationMs(16, true), 480);
});

test('projectWorldSegmentClipped and projectWorldPointSafe guard behind-camera vertices against perspective inversion spikes', () => {
  const cam = new OrbitCamera();
  cam.aspect = 1200 / 800;
  cam.ortho = false;
  cam.fovY = (32 * Math.PI) / 180;
  cam.target = [0, 0, 0];
  cam.distance = 100;
  cam.yaw = -Math.PI * 0.5; // Eye at [0, -100, 0] looking toward +Y
  cam.pitch = 0;

  const { eye, forward } = cam.basis();
  // Eye is around [0, -100, 0], forward is [0, +1, 0]
  const behindA: [number, number, number] = [
    eye[0] - forward[0] * 40,
    eye[1] - forward[1] * 40,
    eye[2] - forward[2] * 40,
  ];
  const behindB: [number, number, number] = [
    eye[0] - forward[0] * 15,
    eye[1] - forward[1] * 15,
    eye[2] - forward[2] * 15,
  ];
  const frontPt: [number, number, number] = [10, 20, 5];

  // Point & segment completely behind camera -> null
  assert.equal(projectWorldPointSafe(cam, behindA, 1200, 800), null);
  assert.equal(projectWorldSegmentClipped(cam, behindA, behindB, 1200, 800), null);

  // Segment straddling near plane (one behind eye, one in front) -> clipped cleanly with finite coordinates
  const clipped = projectWorldSegmentClipped(cam, behindA, frontPt, 1200, 800);
  assert.ok(clipped, 'Straddling segment must be clipped at near plane rather than dropped or inverted');
  const [[x0, y0], [x1, y1]] = clipped!;
  assert.ok([x0, y0, x1, y1].every(Number.isFinite));
  const exactFront = cam.project(frontPt, 1200, 800);
  assert.ok(Math.abs(x1 - exactFront[0]) < 1e-4 && Math.abs(y1 - exactFront[1]) < 1e-4);
});

test('BuildStagePills and BuildBlueprintShowreelOverlay render localized Blueprint toggle pill and command ticker in KO and EN', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const setLocale = (locale: 'ko' | 'en') => {
    const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    };
  };

  try {
    const body = makeMockBody('part_a', [0, 0, 0, 40, 0, 0, 40, 30, 0, 0, 30, 24]);

    setLocale('ko');
    const pillsKo = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(BuildStagePills, {
          activeTab: 'view',
          lookPreset: 'dark-rim',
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
          canReplay: true,
          replayOpen: true,
          replayPlaying: true,
          blueprintShowreel: true,
          replayStepNumber: 2,
          replayTotalSteps: 6,
          replayStepLabel: '베이스 · 돌출 24 mm',
          onToggleReplayPlay: () => {},
          onToggleBlueprintShowreel: () => {},
          onCloseReplay: () => {},
          stability: computeStabilitySummary([body]),
          tryStatusNote: null,
          onPlayGravity: () => {},
          onPushTest: () => {},
          onResetPhysics: () => {},
          simulationOutcome: null,
          feaRunning: false,
          onRunStressTest: () => {},
          onApplyReinforceFillet: () => {},
          buildPlate: computeBuildPlateSummary([body]),
          assemblySteps: [],
          stepsOpen: false,
          onToggleSteps: () => {},
          onExportStep: () => {},
          onExportThreeMf: () => {},
          onExportStl: () => {},
        }),
      ),
    );
    assert.match(pillsKo, /data-build-replay-blueprint-toggle="true"/);
    assert.match(pillsKo, /aria-pressed="true"/);
    assert.match(pillsKo, />도면 연출</);

    setLocale('en');
    const pillsEn = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(BuildStagePills, {
          activeTab: 'view',
          lookPreset: 'dark-rim',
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
          canReplay: true,
          replayOpen: true,
          replayPlaying: false,
          blueprintShowreel: false,
          replayStepNumber: 2,
          replayTotalSteps: 6,
          replayStepLabel: 'Base · Extrude 24 mm',
          onToggleReplayPlay: () => {},
          onToggleBlueprintShowreel: () => {},
          onCloseReplay: () => {},
          stability: computeStabilitySummary([body]),
          tryStatusNote: null,
          onPlayGravity: () => {},
          onPushTest: () => {},
          onResetPhysics: () => {},
          simulationOutcome: null,
          feaRunning: false,
          onRunStressTest: () => {},
          onApplyReinforceFillet: () => {},
          buildPlate: computeBuildPlateSummary([body]),
          assemblySteps: [],
          stepsOpen: false,
          onToggleSteps: () => {},
          onExportStep: () => {},
          onExportThreeMf: () => {},
          onExportStl: () => {},
        }),
      ),
    );
    assert.match(pillsEn, /data-build-replay-blueprint-toggle="true"/);
    assert.match(pillsEn, /aria-pressed="false"/);
    assert.match(pillsEn, />Blueprint</);

    const overlayHtml = renderToStaticMarkup(
      createElement(BuildBlueprintShowreelOverlay, {
        visible: true,
        fileName: 'pavilion.barocad',
        fullBodies: [body],
        activeBodies: [body],
        stepNumber: 2,
        totalSteps: 6,
        stepLabel: 'Base · Extrude 24 mm',
        stageRef: { current: null },
      }),
    );
    assert.match(overlayHtml, /data-build-blueprint-overlay="true"/);
    assert.match(overlayHtml, /data-build-command-ticker="true"/);
    assert.equal(
      formatBlueprintCommandTicker({
        stepNumber: 2,
        totalSteps: 6,
        stepLabel: 'Base · Extrude 24 mm',
        zTopMm: 24,
      }),
      '> [STEP 2/6] Base · Extrude 24 mm · Z_TOP=24mm',
    );
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
});
