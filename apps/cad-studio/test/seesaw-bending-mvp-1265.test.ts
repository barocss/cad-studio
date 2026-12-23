import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, type StudioLocale } from '../src/i18n/studioI18n';
import {
  buildSeesawViewportTransforms,
  clampSeesawStroke,
  computeSeesawRockerAngles,
  computeSeesawUnloadedAngle,
  createSeesawBendingDieDoc,
  DEFAULT_SEESAW_BENDING_PARAMS,
  evaluateSeesawBendSequence,
  evaluateSeesawFrameAt,
  evaluateSeesawSpringback,
  SEESAW_MATERIAL_OPTIONS,
  solveSeesawBendingCycle,
} from '../src/ui/seesawBendingModel';
import { SeesawBendingSection } from '../src/ui/SeesawBendingSection';
import { SimulateWorkspacePanel } from '../src/ui/SimulateWorkspacePanel';

const studioRoot = resolve(import.meta.dirname, '..');

function renderWithLocale(locale: StudioLocale, element: ReactElement): string {
  const globalObj = globalThis as { window?: unknown };
  const prevWindow = globalObj.window;
  globalObj.window = {
    localStorage: {
      getItem: (key: string) => (key === STUDIO_LOCALE_STORAGE_KEY ? locale : null),
      setItem: () => {},
    },
  };
  try {
    return renderToStaticMarkup(createElement(StudioLocaleProvider, null, element));
  } finally {
    if (prevWindow === undefined) {
      delete globalObj.window;
    } else {
      globalObj.window = prevWindow;
    }
  }
}

test('#1265 Seesaw Bending Die kinematic cycle: stroke mapping, rocker symmetry, spring monotonicity, and constant neutral arc length', () => {
  const cycle = solveSeesawBendingCycle(DEFAULT_SEESAW_BENDING_PARAMS, 81);
  assert.equal(cycle.frames.length, 81);
  assert.ok(cycle.peakPressForceKN > 0);
  assert.ok(cycle.peakSpringForceN > 0);

  const expectedL = cycle.geometry.totalStripLengthMm;
  let prevSpringForce = -1;
  let prevCurlDeg = -1;
  let prevFlatLeg = Number.POSITIVE_INFINITY;

  for (const u of [0, 0.25, 0.5, 0.75, 0.8, 0.9, 1.0]) {
    const f = evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, u);
    assert.ok(f.u >= 0 && f.u <= 1);
    assert.equal(Math.abs(f.rockerLeftDeg + f.rockerRightDeg), 0, `rockers must stay symmetric at u=${u}`);
    assert.ok(f.rockerAbsDeg >= 0 && f.rockerAbsDeg <= cycle.geometry.maxRockerSwingDeg + 1e-6);

    // Constant neutral-axis arc length preservation: |ΔL| < 1e-3 mm
    assert.ok(
      Math.abs(f.totalStripLengthMm - expectedL) < 1e-3,
      `neutral strip length drift at u=${u}: got ${f.totalStripLengthMm}, expected ${expectedL}`,
    );

    // Spring anchor length matches restLength - compression
    assert.ok(
      Math.abs(f.springLengthMm - (cycle.geometry.springRestLengthMm - f.springCompressionMm)) < 1e-3,
    );

    if (u <= cycle.params.loadingFraction) {
      assert.equal(f.phase, 'loading');
      assert.ok(f.springForceTotalN >= prevSpringForce - 1e-6, 'spring force must be monotonic during loading');
      assert.ok(f.curlAngleDeg >= prevCurlDeg - 1e-6, 'curl angle must be monotonic during loading');
      assert.ok(f.flatLegLengthMm <= prevFlatLeg + 1e-6, 'flat leg length must decrease as strip wraps');
      prevSpringForce = f.springForceTotalN;
      prevCurlDeg = f.curlAngleDeg;
      prevFlatLeg = f.flatLegLengthMm;
    } else {
      assert.equal(f.phase, 'springback');
    }
  }

  // Final unloaded curl angle is strictly <= loaded peak curl angle due to springback
  const peakFrame = evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, cycle.params.loadingFraction);
  const endFrame = evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, 1.0);
  assert.ok(endFrame.curlAngleDeg <= peakFrame.curlAngleDeg);
  assert.ok(endFrame.curlAngleDeg < peakFrame.curlAngleDeg, 'springback must measurably relax curl angle');
  assert.ok(endFrame.punchZMm > peakFrame.punchZMm, 'punch must retract during unload');
});

test('#1265 Analytical springback & press tonnage across SHEET_FORMING_MATERIALS', () => {
  assert.ok(SEESAW_MATERIAL_OPTIONS.length >= 6);

  const mild = evaluateSeesawSpringback({ ...DEFAULT_SEESAW_BENDING_PARAMS, materialId: 'dc04-mild-steel' });
  const ti = evaluateSeesawSpringback({ ...DEFAULT_SEESAW_BENDING_PARAMS, materialId: 'ti6al4v-annealed' });

  assert.equal(mild.provenance, 'analytical_phase1');
  assert.ok(mild.springbackFactorKs > 0 && mild.springbackFactorKs <= 1);
  assert.ok(ti.springbackAngleDeg > mild.springbackAngleDeg, 'Ti-6Al-4V must exhibit greater springback than DC04 mild steel');
  assert.ok(ti.pressForceKN > mild.pressForceKN, 'Ti-6Al-4V must require higher press force than DC04');
  assert.ok(mild.compensatedTargetAngleDeg >= mild.loadedPeakAngleDeg);
  assert.ok(mild.unloadedCurlAngleDeg <= mild.loadedPeakAngleDeg);

  // Tight pin radius on Al 6061-T6 triggers min-bend-radius warning
  const tightAl = evaluateSeesawSpringback({
    ...DEFAULT_SEESAW_BENDING_PARAMS,
    materialId: 'al6061-t6',
    thicknessMm: 4,
    pinRadiusMm: 1,
  });
  assert.equal(tightAl.passesMinBendRadius, false);

  // Clamp & helper edge cases
  assert.equal(clampSeesawStroke(-0.5), 0);
  assert.equal(clampSeesawStroke(1.5), 1);
  assert.equal(clampSeesawStroke(Number.NaN), 0);
  assert.deepEqual(computeSeesawRockerAngles(0.5, 60), { leftDeg: 30, rightDeg: -30, absDeg: 30 });
  assert.equal(computeSeesawUnloadedAngle(360, 12), 348);
  assert.equal(computeSeesawUnloadedAngle(30, 50), 0);
});

test('#1265 3D Seesaw Die Assembly doc generation & live viewport transforms', () => {
  const doc = createSeesawBendingDieDoc(DEFAULT_SEESAW_BENDING_PARAMS);
  const evalRes = evaluateDoc(doc, 1, 8, false);
  assert.equal(evalRes.ok, true, 'Seesaw Bending Die StudioDoc must evaluate cleanly');
  if (!evalRes.ok) return;

  assert.equal(evalRes.bodies.length, 6, 'Seesaw die assembly must contain 6 bodies (base, punch, 2 rockers, spring, strip)');
  for (const body of evalRes.bodies) {
    assert.ok(body.mesh.indices.length > 0, `body ${body.key} must have non-empty mesh`);
  }

  const cycle = solveSeesawBendingCycle(DEFAULT_SEESAW_BENDING_PARAMS);
  const t0 = buildSeesawViewportTransforms(cycle, 0, evalRes.bodies);
  const tMid = buildSeesawViewportTransforms(cycle, 0.8, evalRes.bodies);
  assert.ok(t0 && tMid);
  assert.equal(t0.size, 6);
  assert.equal(tMid.size, 6);

  // Base (0) stays fixed; Punch (1) translates down (-Z); Rockers (2, 3) rotate symmetrically
  assert.equal(tMid.get(0)![14], 0);
  assert.ok(tMid.get(1)![14]! < -10, 'punch body must descend along -Z at peak stroke');
  assert.ok(Math.abs(tMid.get(2)![2]! + tMid.get(3)![2]!) < 1e-6, 'left/right rocker sin(theta) must be equal and opposite');
  assert.ok(tMid.get(4)![10]! < 1, 'return spring proxy must compress along Z');
});

test('#1265 3D bend-sequence playback via @barocss/cad-sheet simulateBendSequence', () => {
  const seq = evaluateSeesawBendSequence(DEFAULT_SEESAW_BENDING_PARAMS);
  assert.equal(seq.simulation.steps.length, 4);
  assert.ok(Array.isArray(seq.simulation.recommendedOrder));
  assert.equal(seq.simulation.recommendedOrder.length, 4);
  for (const step of seq.simulation.steps) {
    assert.ok(Number.isFinite(step.clearanceMM));
    assert.equal(typeof step.collision, 'boolean');
  }
});

test('#1265 SeesawBendingSection & SimulateWorkspacePanel SSR in EN/KO with @barocss/studio-ui compliance', () => {
  const doc = createSeesawBendingDieDoc(DEFAULT_SEESAW_BENDING_PARAMS);
  const evalRes = evaluateDoc(doc, 1, 8, false);
  assert.ok(evalRes.ok);

  const enHtml = renderWithLocale(
    'en',
    createElement(SimulateWorkspacePanel, {
      doc,
      bodies: evalRes.bodies,
      selectedFaces: [],
      mode: 'forming',
      onMode() {},
      outcome: null,
      digitalTwinSession: null,
      twinReplayIndex: 0,
      onTwinReplayIndex() {},
      overlayEnabled: true,
      onOverlayEnabled() {},
      onCommitStudy() {},
      onSolve() {},
      onClearResults() {},
      onCommitDoc() {},
    }),
  );

  assert.match(enHtml, /data-simulate-forming-panel="true"/);
  assert.match(enHtml, /data-simulate-mode="forming"/);
  assert.match(enHtml, /Analytical Estimate \(Phase 1\)/);
  assert.match(enHtml, /Load Seesaw Die Assembly/);
  assert.match(enHtml, /data-forming-chart="true"/);
  assert.match(enHtml, /data-forming-bend-sequence="true"/);
  assert.match(enHtml, /data-slot="select-trigger"/, 'Must render @barocss/studio-ui SelectTrigger');

  const sectionSrc = readFileSync(resolve(studioRoot, 'src/ui/SeesawBendingSection.tsx'), 'utf8');
  assert.doesNotMatch(sectionSrc, /<select[\s>]/, 'SeesawBendingSection.tsx must NOT use raw <select>');
  assert.doesNotMatch(sectionSrc, /\bNativeSelect\b/, 'SeesawBendingSection.tsx must NOT use NativeSelect');

  const koHtml = renderWithLocale(
    'ko',
    createElement(SeesawBendingSection, {
      bodies: evalRes.bodies,
      onLoadAssemblyDoc() {},
    }),
  );
  assert.match(koHtml, /해석적 추정치 \(Phase 1\)/);
  assert.match(koHtml, /시소 금형 어셈블리 불러오기/);
  assert.match(koHtml, /3D 굽힘 순서 재생/);
  assert.match(koHtml, /data-slot="select-trigger"/, 'Must render @barocss/studio-ui SelectTrigger in KO');
});

test('#1265 i18n simulate-forming.json shard EN/KO key & placeholder parity and < 40 KB budget', () => {
  const enPath = resolve(studioRoot, 'src/i18n/locales/en/simulate-forming.json');
  const koPath = resolve(studioRoot, 'src/i18n/locales/ko/simulate-forming.json');
  assert.ok(statSync(enPath).size < 40 * 1024, 'EN simulate-forming.json must be < 40 KB');
  assert.ok(statSync(koPath).size < 40 * 1024, 'KO simulate-forming.json must be < 40 KB');

  const en = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;
  const enKeys = Object.keys(en).sort();
  const koKeys = Object.keys(ko).sort();
  assert.deepEqual(enKeys, koKeys, 'EN and KO simulate-forming.json must have identical keys');

  const placeholders = (s: string) => [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
  for (const key of enKeys) {
    assert.deepEqual(
      placeholders(en[key]!),
      placeholders(ko[key]!),
      `Placeholder mismatch for i18n key "${key}"`,
    );
  }
});
