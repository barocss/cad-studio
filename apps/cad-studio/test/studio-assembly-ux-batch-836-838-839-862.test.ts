import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAssemblyContext } from '../src/app/assemblyContext';
import {
  computeInstanceDofBadge,
  groupMateKindsByMotion,
  inferMateCandidates,
  summarizeInstanceDof,
} from '../src/assembly/mateUx';
import {
  attachDiagnosticsToFeatures,
  getEmptyWorkspaceFirstAction,
  NON_BLOCKING_TOAST_POSITION,
  toastBlocksCanvasClick,
} from '../src/ui/workspaceGuidance';

describe('Studio Assembly UX & guidance batch (#836, #838, #839, #862)', () => {
  it('#836: resolveAssemblyContext hides design domains in assembly mode and expands them during edit-in-place', () => {
    const asm = resolveAssemblyContext({
      workspace: 'assemble',
      partCount: 3,
      mateCount: 2,
      inPlaceSession: null,
    });
    assert.equal(asm.mode, 'assembly');
    assert.equal(asm.showDesignDomains, false);
    assert.equal(asm.showAssembleRail, true);
    assert.equal(asm.bannerLabel, null);
    assert.equal(asm.contextSummary, 'Assembly · 3 parts · 2 mates');

    const editing = resolveAssemblyContext({
      workspace: 'assemble',
      partCount: 3,
      mateCount: 2,
      inPlaceSession: { name: 'Bracket', shared: 2 },
    });
    assert.equal(editing.mode, 'edit-in-place');
    assert.equal(editing.showDesignDomains, true);
    assert.equal(editing.showAssembleRail, false);
    assert.equal(editing.ghostSurroundingParts, true);
    assert.equal(editing.canFinishInPlace, true);
    assert.equal(editing.canCancelInPlace, true);
    assert.match(editing.bannerLabel ?? '', /Editing part: Bracket/);
  });

  it('#838: groupMateKindsByMotion groups all 16 MateKind values and inferMateCandidates ranks face pairs', () => {
    const groups = groupMateKindsByMotion();
    const allKinds = [
      ...groups.fixed,
      ...groups.rotary,
      ...groups.linear,
      ...groups.transmission,
    ].map(s => s.kind);
    assert.equal(allKinds.length, 16);
    assert.equal(new Set(allKinds).size, 16);

    const planePlane = inferMateCandidates('plane', 'plane');
    assert.equal(planePlane[0]?.kind, 'coincident');
    assert.equal(planePlane[0]?.recommended, true);

    const cylCyl = inferMateCandidates('cylinder', 'cylinder');
    assert.equal(cylCyl[0]?.kind, 'concentric');
    assert.equal(cylCyl[0]?.recommended, true);

    const slotPin = inferMateCandidates('slot', 'cylinder');
    assert.equal(slotPin[0]?.kind, 'slot');
    assert.equal(slotPin[0]?.recommended, true);
  });

  it('#839: summarizeInstanceDof never exposes negative numbers and lists conflicting mate IDs', () => {
    const under = computeInstanceDofBadge(
      { id: 'arm', grounded: false },
      { arm: { slides: 0, turns: 1 } },
      [],
      [],
    );
    assert.equal(under.code, '(-1)');
    assert.equal(under.displayLabel, '1 DOF');
    assert.deepEqual(summarizeInstanceDof(under), {
      label: '1 DOF',
      remainingDof: 1,
      slides: 0,
      turns: 1,
      isOverConstrained: false,
      conflictMateIds: [],
    });

    const conflict = computeInstanceDofBadge(
      { id: 'link', grounded: false },
      {},
      [{ mate: 'm-dup', message: 'over-constrained' } as never],
      [{ id: 'm-dup', kind: 'coincident', a: { part: 'base', face: 'f1' }, b: { part: 'link', face: 'f2' } } as never],
    );
    assert.equal(conflict.code, '(!)');
    assert.deepEqual(conflict.conflictMateIds, ['m-dup']);
    const summary = summarizeInstanceDof(conflict);
    assert.equal(summary.isOverConstrained, true);
    assert.match(summary.label, /m-dup/);
  });

  it('#862: getEmptyWorkspaceFirstAction, attachDiagnosticsToFeatures, and non-blocking toast checks', () => {
    const emptyDesign = getEmptyWorkspaceFirstAction('design', {
      hasParts: false,
      hasSketches: false,
      hasGroundedPart: false,
      hasMates: false,
      hasDrawingViews: false,
    });
    assert.equal(emptyDesign?.commandId, 'sketch');

    const emptyAsm = getEmptyWorkspaceFirstAction('assemble', {
      hasParts: false,
      hasSketches: false,
      hasGroundedPart: false,
      hasMates: false,
      hasDrawingViews: false,
    });
    assert.equal(emptyAsm?.commandId, 'insert-part');

    const ungroundedAsm = getEmptyWorkspaceFirstAction('assemble', {
      hasParts: true,
      hasSketches: false,
      hasGroundedPart: false,
      hasMates: false,
      hasDrawingViews: false,
    });
    assert.equal(ungroundedAsm?.commandId, 'ground');

    const annotated = attachDiagnosticsToFeatures([
      {
        featureId: 'f-warn',
        severity: 'warning',
        cause: 'Small fillet radius',
        impact: 'Surface may pinch',
        fixAction: 'Increase radius to >= 0.5 mm',
      },
      {
        featureId: 'f-err',
        severity: 'error',
        cause: 'Target face missing',
        impact: 'Extrude failed to rebuild',
        fixAction: 'Re-select the base face',
      },
    ]);
    assert.equal(annotated.totalErrors, 1);
    assert.equal(annotated.totalWarnings, 1);
    assert.equal(annotated.firstFailure?.featureId, 'f-err');
    assert.equal(annotated.byFeatureId.get('f-err')?.length, 1);

    assert.equal(NON_BLOCKING_TOAST_POSITION, 'bottom-right');
    assert.equal(toastBlocksCanvasClick({ position: 'top-left', pointerEvents: 'auto' }), true);
    assert.equal(toastBlocksCanvasClick({ position: NON_BLOCKING_TOAST_POSITION, pointerEvents: 'auto' }), false);
  });
});
