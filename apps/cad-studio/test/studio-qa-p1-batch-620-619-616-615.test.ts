import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveInsertComponentTrigger } from '../src/assembly/insertComponentTrigger.ts';
import { routeViewportBodyPick } from '../src/mesh/meshLatticePickGuard.ts';
import { resolveLinearPatternAutoStart } from '../src/modeling/linearPatternAutoStart.ts';
import {
  createPendingPreselectCommand,
  resolveSketchCompletionReturn,
} from '../src/app/preselectSketchReturnFlow.ts';

describe('QA P1 batch (#620, #619, #616, #615)', () => {
  it('opens component picker or guidance when clicking Insert Component in assembly (#620)', () => {
    assert.deepEqual(
      resolveInsertComponentTrigger({
        workspace: 'assembly',
        hasActiveDocument: true,
        catalogCount: 12,
        isModalOpen: false,
      }),
      { type: 'open-picker', tab: 'library' },
    );
    assert.deepEqual(
      resolveInsertComponentTrigger({
        workspace: 'assembly',
        hasActiveDocument: true,
        catalogCount: 0,
        isModalOpen: false,
      }),
      { type: 'open-picker', tab: 'file' },
    );
    assert.deepEqual(
      resolveInsertComponentTrigger({
        workspace: 'assembly',
        hasActiveDocument: false,
        catalogCount: 5,
        isModalOpen: false,
      }),
      { type: 'show-guidance', reason: 'no-document' },
    );
  });

  it('routes body click to mesh lattice-fill instead of Edit Fillet when active (#619)', () => {
    assert.deepEqual(
      routeViewportBodyPick('mesh-lattice-fill', {
        bodyId: 'body-box-1',
        hasAssociatedFilletFeature: true,
        isHollowBody: true,
      }),
      {
        target: 'mesh-lattice-fill',
        bodyId: 'body-box-1',
        requiresHollowWarning: false,
      },
    );
    assert.deepEqual(
      routeViewportBodyPick('default', {
        bodyId: 'body-box-1',
        hasAssociatedFilletFeature: true,
      }),
      {
        target: 'edit-fillet',
        bodyId: 'body-box-1',
      },
    );
  });

  it('auto-starts linear cut pattern dialog for both preselected and picked faces (#616)', () => {
    const preselected = resolveLinearPatternAutoStart({
      isToolActive: true,
      patternKind: 'linear-cut',
      preselectedFaces: [{ faceId: 'face-hole-6', featureId: 'feat-hole-6', featureKind: 'hole' }],
    });
    assert.deepEqual(preselected, {
      status: 'open-dialog',
      patternKind: 'linear-cut',
      targetFaceIds: ['face-hole-6'],
      targetFeatureId: 'feat-hole-6',
    });

    const picked = resolveLinearPatternAutoStart({
      isToolActive: true,
      patternKind: 'linear-cut',
      preselectedFaces: [],
      newlyPickedFace: { faceId: 'face-hole-6', featureId: 'feat-hole-6' },
    });
    assert.deepEqual(picked, {
      status: 'open-dialog',
      patternKind: 'linear-cut',
      targetFaceIds: ['face-hole-6'],
      targetFeatureId: 'feat-hole-6',
    });

    const waiting = resolveLinearPatternAutoStart({
      isToolActive: true,
      patternKind: 'linear-cut',
      preselectedFaces: [],
    });
    assert.deepEqual(waiting, { status: 'waiting-for-face', hintKey: 'pattern.pickFeatureFace' });
  });

  it('returns to origin command popup when preselect Start Sketch finishes (#615)', () => {
    const pending = createPendingPreselectCommand(
      'surface-extrude',
      'design',
      'surface',
      'sketch-12',
    );
    assert.deepEqual(resolveSketchCompletionReturn(pending, 'sketch-12', false), {
      shouldReturnToCommand: true,
      targetWorkspace: 'design',
      targetTab: 'surface',
      commandId: 'surface-extrude',
      attachedSketchId: 'sketch-12',
    });
    assert.equal(resolveSketchCompletionReturn(pending, 'sketch-12', true).shouldReturnToCommand, false);
  });
});
