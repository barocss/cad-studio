import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateGuidedTutorialProgress,
  formatRemainingMinutes,
  GUIDED_TUTORIAL_STEPS,
  type GuidedTutorialSnapshot,
  type GuidedTutorialStepId,
} from '../src/app/guidedTutorial';
import {
  findToolDiagramCard,
  TOOL_DIAGRAM_CARDS,
} from '../src/ui/toolDiagramCards';

const EMPTY_SNAPSHOT: GuidedTutorialSnapshot = {
  sketchEntityCount: 0,
  sketchConstraintCount: 0,
  sketchActive: false,
  featureKinds: [],
  exportCount: 0,
};

test('guided tutorial tracks all 6 workflow steps live and auto-advances active step', () => {
  assert.equal(GUIDED_TUTORIAL_STEPS.length, 6);
  assert.deepEqual(
    GUIDED_TUTORIAL_STEPS.map((s) => s.id),
    ['sketch', 'constrain', 'extrude', 'fillet', 'shell', 'export'],
  );

  const initial = evaluateGuidedTutorialProgress(EMPTY_SNAPSHOT);
  assert.equal(initial.completedCount, 0);
  assert.equal(initial.totalCount, 6);
  assert.equal(initial.percent, 0);
  assert.equal(initial.allCompleted, false);
  assert.equal(initial.activeStepId, 'sketch');
  assert.equal(formatRemainingMinutes(initial.remainingSeconds), '~3 min left');

  const afterSketchAndConstrain = evaluateGuidedTutorialProgress({
    ...EMPTY_SNAPSHOT,
    sketchEntityCount: 4,
    sketchConstraintCount: 2,
    sketchActive: true,
  });
  assert.equal(afterSketchAndConstrain.completedCount, 2);
  assert.equal(afterSketchAndConstrain.activeStepId, 'extrude');

  const afterModeling = evaluateGuidedTutorialProgress({
    sketchEntityCount: 4,
    sketchConstraintCount: 2,
    sketchActive: false,
    featureKinds: ['sketch', 'extrude', 'fillet', 'shell'],
    exportCount: 0,
  });
  assert.equal(afterModeling.completedCount, 5);
  assert.equal(afterModeling.activeStepId, 'export');
  assert.equal(afterModeling.allCompleted, false);

  const complete = evaluateGuidedTutorialProgress({
    sketchEntityCount: 4,
    sketchConstraintCount: 2,
    sketchActive: false,
    featureKinds: ['sketch', 'extrude', 'fillet', 'shell'],
    exportCount: 1,
  });
  assert.equal(complete.completedCount, 6);
  assert.equal(complete.percent, 100);
  assert.equal(complete.allCompleted, true);
  assert.equal(complete.activeStepId, null);
  assert.equal(formatRemainingMinutes(complete.remainingSeconds), 'Done');
});

test('guided tutorial supports manual step completion and explicit step selection', () => {
  const manual = new Set<GuidedTutorialStepId>(['sketch', 'constrain']);
  const progress = evaluateGuidedTutorialProgress(EMPTY_SNAPSHOT, manual, 'fillet');
  assert.equal(progress.completedCount, 2);
  assert.equal(progress.activeStepId, 'fillet');
  const sketchStatus = progress.steps.find((s) => s.step.id === 'sketch');
  assert.equal(sketchStatus?.completed, true);
  assert.equal(sketchStatus?.autoCompleted, false);
  const filletStatus = progress.steps.find((s) => s.step.id === 'fillet');
  assert.equal(filletStatus?.active, true);
});

test('hover tool diagram catalog covers 16 primary modeling tools with alias lookup', () => {
  assert.equal(TOOL_DIAGRAM_CARDS.length, 16);

  for (const card of TOOL_DIAGRAM_CARDS) {
    assert.ok(card.steps.length >= 2, `${card.id} should list concise input steps`);
    assert.equal(findToolDiagramCard(card.label)?.id, card.id);
    for (const alias of card.aliases) {
      assert.equal(findToolDiagramCard(alias)?.id, card.id);
    }
  }

  assert.equal(findToolDiagramCard('Extrude (Boss)')?.id, 'extrude');
  assert.equal(findToolDiagramCard('Edge Fillet')?.id, 'fillet');
  assert.equal(findToolDiagramCard('Linear Pattern')?.id, 'pattern');
  assert.equal(findToolDiagramCard('Combine Bodies')?.id, 'boolean');
  assert.equal(findToolDiagramCard('Section View')?.id, 'section');
  assert.equal(findToolDiagramCard('Unknown Custom Button'), null);
  assert.equal(findToolDiagramCard(''), null);
});
