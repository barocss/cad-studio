import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { Ctx } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { LinearBucklingResult, StructuralModalResult } from '@barocss/cad-cae';
import { PALETTE_EXTRA, ADD_ASSEMBLY_MATE_COMMAND } from '../src/app/studioConstants';
import {
  WORKSPACE_PALETTE_COMMANDS,
  resolveWorkspacePaletteTarget,
} from '../src/app/workspacePaletteCommands';
import {
  patchSimulatePanelSession,
  resetSimulateAdvancedResults,
  resetSimulatePanelSession,
} from '../src/app/workspacePanelSession';
import { paletteList } from '../src/ui/paletteList';
import { localizedCommandTooltipLabel } from '../src/ui/commandI18n';
import { t as studioT } from '../src/i18n/studioI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import {
  SimulateAdvancedSolverSection,
  buildAdvancedStudyInputSignature,
  isAdvancedStudyResultStale,
} from '../src/ui/SimulateAdvancedSolverSection';
import {
  classifySimulationInvalidationReason,
  isSimulationPatchSolverAffecting,
} from '../src/ui/SimulateWorkspacePanel';

const APP_ROOT = process.cwd();
const SRC_ROOT = path.join(APP_ROOT, 'src');

const EMPTY_CTX = {
  doc: { version: 2, nodes: [], parameters: {}, units: 'mm' },
  bodies: [],
  selection: { bodies: [], faces: [], edges: [], vertices: [], sketches: [], planes: [], axes: [], points: [], instances: [] },
} as unknown as Ctx;

test('#1016: Command Palette discovers Drawing, Manufacture, Simulate, Render, and Assembly/BOM commands in KO and EN', () => {
  const pool = [...PALETTE_EXTRA];
  const queries: readonly { q: string; expectedIds: readonly string[] }[] = [
    { q: '도면', expectedIds: ['workspace-open-drawing', 'drawing-add-dimension', 'drawing-bom-table'] },
    { q: 'drawing', expectedIds: ['workspace-open-drawing', 'drawing-add-dimension'] },
    { q: 'dimension', expectedIds: ['drawing-add-dimension'] },
    { q: '치수', expectedIds: ['drawing-add-dimension'] },
    { q: '제조', expectedIds: ['workspace-open-manufacture', 'manufacture-toolpath'] },
    { q: '툴패스', expectedIds: ['manufacture-toolpath'] },
    { q: 'toolpath', expectedIds: ['manufacture-toolpath'] },
    { q: '해석', expectedIds: ['workspace-open-simulate', 'simulate-static-stress', 'simulate-modal-analysis', 'simulate-buckling-analysis'] },
    { q: '응력', expectedIds: ['simulate-static-stress'] },
    { q: '좌굴', expectedIds: ['simulate-buckling-analysis'] },
    { q: '모달', expectedIds: ['simulate-modal-analysis'] },
    { q: 'simulation', expectedIds: ['workspace-open-simulate'] },
    { q: 'stress', expectedIds: ['simulate-static-stress'] },
    { q: '렌더', expectedIds: ['workspace-open-render', 'render-material-lighting'] },
    { q: '재질', expectedIds: ['render-material-lighting'] },
    { q: '조명', expectedIds: ['render-material-lighting'] },
    { q: 'render', expectedIds: ['workspace-open-render', 'render-material-lighting'] },
    { q: 'BOM', expectedIds: ['assembly-bom', 'drawing-bom-table'] },
    { q: '메이트', expectedIds: ['add-assembly-mate'] },
  ];

  for (const locale of ['ko', 'en'] as const) {
    for (const { q, expectedIds } of queries) {
      const ids = paletteList(q, EMPTY_CTX, pool, undefined, locale).map(r => r.c.id);
      for (const id of expectedIds) {
        assert.ok(
          ids.includes(id),
          `Expected query "${q}" in locale "${locale}" to include "${id}", got [${ids.join(', ')}]`,
        );
      }
    }
  }

  const trKo = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1];
  assert.equal(localizedCommandTooltipLabel(ADD_ASSEMBLY_MATE_COMMAND, trKo), '메이트 · 조인트 추가');
  for (const cmd of WORKSPACE_PALETTE_COMMANDS) {
    const koLabel = localizedCommandTooltipLabel(cmd, trKo);
    assert.notEqual(koLabel, cmd.label, `Command ${cmd.id} should have a localized Korean label`);
    assert.ok(resolveWorkspacePaletteTarget(cmd.id), `Command ${cmd.id} should resolve to a workspace target`);
  }

  const kbSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/useStudioKeyboard.ts'), 'utf-8');
  assert.ok(!kbSrc.includes("arbitration.commandId === 'general.openPalette' && !drawing"));
  const topBarSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/StudioTopBar.tsx'), 'utf-8');
  assert.ok(topBarSrc.includes('data-topbar-palette-btn="true"'));
  assert.ok(topBarSrc.includes('WORKSPACE_PALETTE_COMMAND_EVENT'));
});

test('#1001: STL export dialog overrides top-left toast offsets and centers inside the viewport', () => {
  const css = fs.readFileSync(path.join(SRC_ROOT, 'files/stl-export-dialog.css'), 'utf-8');
  assert.ok(css.includes('.studio.ia-3panel .toast.card.recovery.stl-export-dialog'));
  assert.ok(css.includes('.studio.ia-3panel:has(.dw-tools) .toast.card.recovery.stl-export-dialog'));
  assert.ok(css.includes('position: fixed;') && css.includes('top: 50%;') && css.includes('left: 50%;'));
  assert.ok(css.includes('transform: translate(-50%, -50%);'));

  const dialogSrc = fs.readFileSync(path.join(SRC_ROOT, 'files/ModelExportDialogs.tsx'), 'utf-8');
  assert.ok(dialogSrc.includes("import './stl-export-dialog.css'"));
  assert.ok(dialogSrc.includes('aria-modal="true"'));
  assert.ok(dialogSrc.includes('data-stl-export-dialog="true"'));
});

test('#1004: Simulation result freshness tracks Buckling/Modal staleness and classifies load/BC invalidation', () => {
  const sigInitial = buildAdvancedStudyInputSignature({
    material: 'aluminum-6061',
    partDims: [100, 40, 20],
    meshDivisions: 8,
    refLoadN: 1000,
  });
  assert.equal(isAdvancedStudyResultStale(null, sigInitial), false);
  assert.equal(isAdvancedStudyResultStale(sigInitial, sigInitial), false);

  assert.equal(
    isAdvancedStudyResultStale(
      sigInitial,
      buildAdvancedStudyInputSignature({ material: 'steel-a36', partDims: [100, 40, 20], meshDivisions: 8, refLoadN: 1000 }),
    ),
    true,
  );
  assert.equal(
    isAdvancedStudyResultStale(
      sigInitial,
      buildAdvancedStudyInputSignature({ material: 'aluminum-6061', partDims: [100, 40, 20], meshDivisions: 12, refLoadN: 1000 }),
    ),
    true,
  );
  assert.equal(
    isAdvancedStudyResultStale(
      sigInitial,
      buildAdvancedStudyInputSignature({ material: 'aluminum-6061', partDims: [100, 40, 20], meshDivisions: 8, refLoadN: 500 }),
    ),
    true,
  );

  assert.equal(classifySimulationInvalidationReason({ loads: [] }), 'load');
  assert.equal(classifySimulationInvalidationReason({ gravity: true }), 'load');
  assert.equal(classifySimulationInvalidationReason({ fixedFaces: [] }), 'boundary');
  assert.equal(classifySimulationInvalidationReason({ meshDivisions: 10 }), 'mesh');
  assert.equal(classifySimulationInvalidationReason({ material: 'steel-a36' }), 'material');
  assert.equal(isSimulationPatchSolverAffecting({ loads: [] }), true);

  const simPanelSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/SimulateWorkspacePanel.tsx'), 'utf-8');
  assert.ok(simPanelSrc.includes('data-simulate-invalidated-notice={invalidatedReason}'));
  const advSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/SimulateAdvancedSolverSection.tsx'), 'utf-8');
  assert.ok(advSrc.includes('data-sim-buckling-stale="true"'));
  assert.ok(advSrc.includes('data-sim-modal-stale="true"'));
  assert.ok(advSrc.includes('data-sim-static-overlay-notice="true"'));
});

test('#1018: featureDiagnostic.ts uses localized EN/KO diagnostic.applySafeValueUnit label', () => {
  const fdSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/featureDiagnostic.ts'), 'utf-8');
  assert.ok(!fdSrc.includes('`Apply safe value (${formatDiagnosticValue('), 'Hardcoded English template must be removed');
  assert.ok(fdSrc.includes("studioT(loadStudioLocale(), 'diagnostic.applySafeValueUnit'"));
  assert.equal(studioT('en', 'diagnostic.applySafeValueUnit', { value: '2.8 mm' }), 'Apply safe value (2.8 mm)');
  assert.equal(studioT('ko', 'diagnostic.applySafeValueUnit', { value: '2.8 mm' }), '안전값 적용 (2.8 mm)');
});

test('EN/KO i18n parity and <40KB budget for studio-qa.json', () => {
  const enPath = path.join(SRC_ROOT, 'i18n/locales/en/studio-qa.json');
  const koPath = path.join(SRC_ROOT, 'i18n/locales/ko/studio-qa.json');
  assert.ok(fs.statSync(enPath).size < 40 * 1024, 'studio-qa.json (en) must stay < 40 KB');
  assert.ok(fs.statSync(koPath).size < 40 * 1024, 'studio-qa.json (ko) must stay < 40 KB');
  const enKeys = Object.keys(JSON.parse(fs.readFileSync(enPath, 'utf-8'))).sort();
  const koKeys = Object.keys(JSON.parse(fs.readFileSync(koPath, 'utf-8'))).sort();
  assert.deepEqual(koKeys, enKeys, 'EN/KO keys must match in studio-qa.json');
});

function makeBoxBodyResult(dx: number, dy: number, dz: number): BodyResult {
  const positions = new Float32Array([
    0, 0, 0, dx, 0, 0, dx, dy, 0, 0, dy, 0,
    0, 0, dz, dx, 0, dz, dx, dy, dz, 0, dy, dz,
  ]);
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4,
    2, 3, 7, 2, 7, 6,
    1, 2, 6, 1, 6, 5,
    3, 0, 4, 3, 4, 7,
  ]);
  return {
    key: 'body-1',
    mesh: { positions, indices, normals: new Float32Array(positions.length) },
  } as unknown as BodyResult;
}

test('#1235: Modal & Buckling FEA results persist across Simulate <-> Design unmount/remount, flag stale on mutation (EN & KO), and clear on doc switch', () => {
  resetSimulatePanelSession();
  const bodyA = [makeBoxBodyResult(100, 40, 20)];
  const bodyModified = [makeBoxBodyResult(120, 40, 20)];
  const fixedFaces = ['face-fixed-0'];
  const loadSignature = 'g0|face-load-1:-z:1000';
  const actualVolA = 100 * 40 * 20;

  const modalSig = buildAdvancedStudyInputSignature({
    material: 'aluminum-6061',
    partDims: [100, 40, 20],
    partVolumeMm3: actualVolA,
    meshDivisions: 8,
    fixedFaceIds: fixedFaces,
    loadSignature,
  });
  const bucklingSig = buildAdvancedStudyInputSignature({
    material: 'aluminum-6061',
    partDims: [100, 40, 20],
    partVolumeMm3: actualVolA,
    meshDivisions: 8,
    refLoadN: 1000,
    fixedFaceIds: fixedFaces,
    loadSignature,
  });

  const modalResult: StructuralModalResult = {
    modes: [
      { modeIndex: 1, frequencyHz: 1660.0, omegaRadPerSec: 10430, generalizedMass: 1, eigenvector: new Float64Array(0) },
    ],
    totalMassGrams: 216.0,
    converged: true,
    dofCount: 240,
    iterations: 18,
  } as unknown as StructuralModalResult;

  const bucklingResult: LinearBucklingResult = {
    criticalLoadFactor: 60.602,
    staticMaxVonMisesMPa: 14.2,
    modes: [],
    converged: true,
  } as unknown as LinearBucklingResult;

  // Simulate solving Modal & Buckling in docGeneration 1
  patchSimulatePanelSession({
    resultsDocGeneration: 1,
    modalResult,
    modalSolvedSig: modalSig,
    bucklingResult,
    bucklingSolvedSig: bucklingSig,
    bucklingRefLoadN: 1000,
  });

  // 1. Remount SimulateAdvancedSolverSection (simulating Simulate -> Design -> Simulate round-trip)
  const renderSection = (
    activeStudy: 'modal' | 'buckling',
    overrides: Partial<{
      bodies: readonly BodyResult[];
      material: 'aluminum-6061' | 'steel-a36';
      selectedFixedFaceIds: readonly string[];
      loadSignature: string;
      docGeneration: number;
      locale: 'en' | 'ko';
    }> = {},
  ) =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: overrides.locale ?? 'en', children: createElement(SimulateAdvancedSolverSection, {
          bodies: overrides.bodies ?? bodyA,
          material: overrides.material ?? 'aluminum-6061',
          activeStudy,
          onActiveStudy: () => {},
          selectedFixedFaceIds: overrides.selectedFixedFaceIds ?? fixedFaces,
          meshDivisions: 8,
          docGeneration: overrides.docGeneration ?? 1,
          loadSignature: overrides.loadSignature ?? loadSignature,
        }) },
      ),
    );

  const modalFreshHtml = renderSection('modal');
  assert.ok(modalFreshHtml.includes('1660.0 Hz'), 'Modal f1=1660.0 Hz must survive Design round-trip');
  assert.ok(modalFreshHtml.includes('data-sim-modal-freshness="fresh"'));
  assert.ok(!modalFreshHtml.includes('data-sim-modal-stale="true"'), 'Unchanged part must not show modal stale banner');

  const bucklingFreshHtml = renderSection('buckling');
  assert.ok(bucklingFreshHtml.includes('60.60×'), 'Buckling λ1=60.60× must survive Design round-trip');
  assert.ok(bucklingFreshHtml.includes('60602 N'), 'Buckling Pcr=60602 N must survive Design round-trip');
  assert.ok(bucklingFreshHtml.includes('data-sim-buckling-freshness="fresh"'));
  assert.ok(!bucklingFreshHtml.includes('data-sim-buckling-stale="true"'), 'Unchanged part must not show buckling stale banner');

  // 2. Geometry mutation while away in Design marks Modal & Buckling stale (NOT wiped!) in both EN & KO
  const modalStaleEn = renderSection('modal', { bodies: bodyModified, locale: 'en' });
  assert.ok(modalStaleEn.includes('1660.0 Hz'), 'Last modal result must remain visible when stale');
  assert.ok(modalStaleEn.includes('data-sim-modal-stale="true"'));
  assert.ok(modalStaleEn.includes('data-sim-modal-freshness="stale"'));
  assert.ok(modalStaleEn.includes(studioT('en', 'simulate.freshness.modalStale')));

  const modalStaleKo = renderSection('modal', { bodies: bodyModified, locale: 'ko' });
  assert.ok(modalStaleKo.includes('data-sim-modal-stale="true"'));
  assert.ok(modalStaleKo.includes(studioT('ko', 'simulate.freshness.modalStale')));

  // 3. Support / Load mutation marks Buckling stale (EN & KO) without wiping results
  const bucklingStaleSupportsEn = renderSection('buckling', {
    selectedFixedFaceIds: ['face-fixed-0', 'face-fixed-2'],
    locale: 'en',
  });
  assert.ok(bucklingStaleSupportsEn.includes('60.60×'), 'Last buckling result must remain visible when supports change');
  assert.ok(bucklingStaleSupportsEn.includes('data-sim-buckling-stale="true"'));
  assert.ok(bucklingStaleSupportsEn.includes(studioT('en', 'simulate.freshness.bucklingStale')));

  const bucklingStaleLoadKo = renderSection('buckling', {
    loadSignature: 'g0|face-load-1:-z:2000',
    locale: 'ko',
  });
  assert.ok(bucklingStaleLoadKo.includes('data-sim-buckling-stale="true"'));
  assert.ok(bucklingStaleLoadKo.includes(studioT('ko', 'simulate.freshness.bucklingStale')));

  // 4. Switching / resetting document (docGeneration 1 -> 2) clears Modal & Buckling cleanly (no cross-doc leak)
  const modalOtherDocHtml = renderSection('modal', { docGeneration: 2 });
  assert.ok(!modalOtherDocHtml.includes('1660.0 Hz'), 'Modal results must not leak into a different document');
  assert.ok(!modalOtherDocHtml.includes('data-sim-modal-stale="true"'));

  const bucklingOtherDocHtml = renderSection('buckling', { docGeneration: 2 });
  assert.ok(!bucklingOtherDocHtml.includes('60.60×'), 'Buckling results must not leak into a different document');

  resetSimulateAdvancedResults(2);
  const modalAfterResetHtml = renderSection('modal', { docGeneration: 1 });
  assert.ok(!modalAfterResetHtml.includes('1660.0 Hz'), 'Reset must clear cached modal result');

  resetSimulatePanelSession();
});
