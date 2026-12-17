import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isSimulationPatchSolverAffecting,
  resolveSimulationFeaStatus,
} from '../src/ui/SimulateWorkspacePanel';
import { humanizeCamStatusMessage } from '../src/viewport/CamPanel';
import { recoveryOfferKey } from '../src/ui/StudioNoticeStack';
import { CamHeightfield } from '../src/viewport/camHeightfield';
import type { SetupProgram, StockSolid, ToolShape } from '@barocss/cad-model/machining/camPackage';
import type { StudioSimulationOutcome } from '../src/viewport/simulationFea';

const stubT = (key: string) => key;

function makeBoxStock(maxZ = 10): StockSolid {
  return { kind: 'box', min: [0, 0, 0], max: [40, 40, maxZ] };
}

function makeFlatTool(diameter = 6, fluteLength = 2): ToolShape {
  return {
    kind: 'flat',
    diameter,
    cornerRadius: 0,
    fluteLength,
    shankDiameter: diameter,
    basis: { shape: 'given', length: 'given', shank: 'given' },
  };
}

function makeSetup(moves: SetupProgram['moves']): SetupProgram {
  return {
    setup: '+Z',
    frame: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    axis: [0, 0, 1],
    safeZ: { value: 40, basis: 'estimated' },
    moves,
  };
}

describe('Studio batch #813, #821, #832 regressions', () => {
  it('#813: CamHeightfield separates buried flute warning from display instead of hiding stock/tool', () => {
    const field = new CamHeightfield(
      makeBoxStock(10),
      makeSetup([{ kind: 'feed', a: [10, 20, 4], b: [30, 20, 4] }]),
      makeFlatTool(6, 2),
      0.5,
    );
    const removal = field.evaluate(1);
    assert.ok((removal.buriedCells ?? 0) > 0, 'buried cells are counted');
    assert.ok(removal.geometry.positions.length > 0, 'stock geometry stays visible');
    assert.match(removal.limitWarning ?? '', /Height-field display limit/);
    assert.doesNotMatch(removal.limitWarning ?? '', /CAM_BURIED/);

    const humanized = humanizeCamStatusMessage(
      '[CAM_BURIED] A cut below the surface beyond the flute would leave a sealed void; a height field cannot show it.',
      stubT,
    );
    assert.ok(humanized);
    assert.doesNotMatch(humanized, /CAM_BURIED/);
    assert.match(humanized, /Height-field display limit/);
  });

  it('#821: FEA invalidates stale PASS verdict when solver inputs change or boundary conditions are removed', () => {
    assert.equal(isSimulationPatchSolverAffecting({ fixedFaces: [] }), true);
    assert.equal(isSimulationPatchSolverAffecting({ loads: [] }), true);
    assert.equal(isSimulationPatchSolverAffecting({ gravity: false }), true);
    assert.equal(isSimulationPatchSolverAffecting({ material: 'steel-a36' }), true);
    assert.equal(isSimulationPatchSolverAffecting({ meshDivisions: 14 }), true);
    assert.equal(isSimulationPatchSolverAffecting({ displayField: 'displacement' }), false);

    const passingOutcome = {
      ok: true,
      passesTargetSf: true,
      fea: { converged: true },
    } as unknown as StudioSimulationOutcome;

    const valid = resolveSimulationFeaStatus(true, passingOutcome);
    assert.equal(valid.validResult, true);
    assert.equal(valid.badge, 'PASS');
    assert.equal(valid.good, true);

    const invalidated = resolveSimulationFeaStatus(false, passingOutcome);
    assert.equal(invalidated.validResult, false);
    assert.equal(invalidated.badge, 'SETUP');
    assert.equal(invalidated.good, false);
    assert.equal(invalidated.warn, false);

    const simSource = readFileSync(new URL('../src/ui/SimulateWorkspacePanel.tsx', import.meta.url), 'utf8');
    assert.match(simSource, /isSimulationPatchSolverAffecting\(patch\)\s*&&\s*outcome[\s\S]*?onClearResults\(\)/);
    assert.match(simSource, /data-simulate-stale-warning="true"/);
  });

  it('#832: StudioNoticeStack provides a non-destructive close action for the recovery dialog', () => {
    const keyA = recoveryOfferKey({ kind: 'unsaved', fileName: 'Bracket-01.bcad', savedAt: 1000 });
    const keyB = recoveryOfferKey({ kind: 'unsaved', fileName: 'Bracket-02.bcad', savedAt: 1000 });
    assert.ok(keyA && keyB && keyA !== keyB);
    assert.equal(recoveryOfferKey(null), null);

    const stackSource = readFileSync(new URL('../src/ui/StudioNoticeStack.tsx', import.meta.url), 'utf8');
    assert.match(stackSource, /data-recovery-dismiss="true"/);
    assert.match(stackSource, /dismissRecovery\?\.\(\)/);
    assert.match(stackSource, /aria-label=\{t\('common\.close'\)\}/);
  });
});
