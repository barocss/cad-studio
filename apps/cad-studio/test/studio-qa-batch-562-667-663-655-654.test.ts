import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAssemblyStepPartIds } from '../src/assembly/assemblyStepSelection.ts';
import { evaluateMoldToolAvailability } from '../src/manufacturing/moldToolAvailability.ts';
import { resolveInterferenceVerdict } from '../src/assembly/interferenceVerdictFallback.ts';
import { buildModelTreeContextMenu } from '../src/app/modelTreeContextMenu.ts';
import { planStandardPartSpawn } from '../src/parts/standardPartSpawnFraming.ts';

describe('QA P1/P2 batch (#562, #667, #663, #655, #654)', () => {
  it('recognizes left-tree selected parts when adding a new assembly step (#562)', () => {
    assert.deepEqual(
      resolveAssemblyStepPartIds({
        treeSelectedPartIds: ['base_link'],
        viewportSelectedPartIds: [],
      }),
      { ok: true, partIds: ['base_link'] },
    );
    assert.deepEqual(
      resolveAssemblyStepPartIds({
        treeSelectedPartIds: [],
        viewportSelectedPartIds: [],
      }),
      { ok: false, reason: 'no-parts-selected', hintKey: 'assembly.step.selectPartsFirst' },
    );
  });

  it('returns explicit disabled reason keys for mold analysis actions (#667)', () => {
    const items = evaluateMoldToolAvailability({
      selectedBodyCount: 1,
      selectedFaceCount: 0,
      hasPullDirection: false,
      isSolidBody: true,
    });
    const draft = items.find((i) => i.id === 'draft-analysis');
    const parting = items.find((i) => i.id === 'parting-line');
    assert.equal(draft?.enabled, false);
    assert.equal(draft?.reasonKey, 'mold.reason.selectPullDirection');
    assert.equal(parting?.enabled, false);
    assert.equal(parting?.reasonKey, 'mold.reason.selectFace');
  });

  it('resolves Pending interference checks using AABB overlap fallback (#663)', () => {
    const verdict = resolveInterferenceVerdict({
      pairId: 'inst1-inst2',
      exactState: 'pending',
      boxA: { min: [0, 0, 0], max: [10, 10, 10] },
      boxB: { min: [5, 0, 0], max: [15, 10, 10] },
    });
    assert.deepEqual(verdict, {
      pairId: 'inst1-inst2',
      status: 'interference',
      source: 'aabb-fallback',
      volumeMm3: 500,
    });
  });

  it('builds right-click context menu items for model tree nodes (#655)', () => {
    const unlockedMenu = buildModelTreeContextMenu('feature', false);
    assert.equal(unlockedMenu.find((m) => m.id === 'edit')?.disabled, false);
    assert.equal(unlockedMenu.find((m) => m.id === 'delete')?.disabled, false);

    const lockedMenu = buildModelTreeContextMenu('body', true);
    assert.equal(lockedMenu.find((m) => m.id === 'edit')?.disabled, true);
    assert.equal(lockedMenu.find((m) => m.id === 'delete')?.disabled, true);
  });

  it('places inserted standard gears next to active bounds with auto-fit (#654)', () => {
    const plan = planStandardPartSpawn({
      existingMaxXMm: 40,
      existingCenterYMm: 10,
      partRadiusMm: 15,
      gapMm: 10,
    });
    assert.deepEqual(plan.position, [65, 10, 0]);
    assert.equal(plan.shouldFitCamera, true);
    assert.equal(plan.shouldSelectInsertedPart, true);
  });
});
