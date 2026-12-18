import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Ctx } from '@barocss/cad-model/app/commands';
import { PALETTE_EXTRA, ADD_ASSEMBLY_MATE_COMMAND } from '../src/app/studioConstants';
import {
  WORKSPACE_PALETTE_COMMANDS,
  resolveWorkspacePaletteTarget,
} from '../src/app/workspacePaletteCommands';
import { paletteList } from '../src/ui/paletteList';
import { localizedCommandTooltipLabel } from '../src/ui/commandI18n';
import { t as studioT } from '../src/i18n/studioI18n';
import {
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
