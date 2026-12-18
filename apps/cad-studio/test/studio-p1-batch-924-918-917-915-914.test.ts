import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createQuickFitPanelState,
  isolateQuickFitPanelError,
  openQuickFitPanel,
  retryQuickFitPanel,
} from '../src/app/quickFitErrorIsolation.ts';
import {
  commitCageEditDone,
  commitSubdPrimitive,
  createSubdHistoryStack,
  redoSubdStep,
  undoSubdStep,
} from '../src/subd/cageEditHistoryBoundary.ts';
import {
  resolveSolidToMeshOutcome,
  validateRenderMeshBuffer,
} from '../src/mesh/solidToMeshCommitGuard.ts';
import {
  settleShellPreviewResponse,
  startShellPreviewRequest,
} from '../src/modeling/shellPreviewRecovery.ts';
import {
  applySafeFilletRadius,
  formatFilletErrorMessage,
  formatFilletTreeLabel,
} from '../src/modeling/filletEditSync.ts';
import { t as studioT } from '../src/i18n/studioI18n.ts';

test('quickFitErrorIsolation rejects invalid edit counts explicitly and preserves session edits', () => {
  assert.throws(() => createQuickFitPanelState(-1), RangeError);
  assert.throws(() => createQuickFitPanelState(1.5), RangeError);

  const initial = createQuickFitPanelState(4);
  const opened = openQuickFitPanel(initial);
  const errored = isolateQuickFitPanelError(opened, 'ko');
  assert.equal(errored.sessionPreserved, true);
  assert.equal(errored.sessionEditCount, 4);
  assert.equal(errored.panelError, studioT('ko', 'quickFit.panelError'));

  const retried = retryQuickFitPanel(errored);
  assert.equal(retried.panelError, null);
  assert.equal(retried.sessionEditCount, 4);
});

test('cageEditHistoryBoundary keeps primitive creation and cage edit as separate Undo/Redo steps', () => {
  let stack = createSubdHistoryStack();
  stack = commitSubdPrimitive(stack, { id: 'p-1', label: 'SubD box (54 quads)', volumeMm3: 8000 });
  stack = commitCageEditDone(stack, { id: 'c-1', label: 'Edit Cage Extrude', volumeMm3: 14243 });

  const undo1 = undoSubdStep(stack);
  assert.equal(undo1.undoneEntry?.label, 'Edit Cage Extrude');
  assert.equal(undo1.currentEntry?.label, 'SubD box (54 quads)');

  const undo2 = undoSubdStep(undo1.stack);
  assert.equal(undo2.undoneEntry?.label, 'SubD box (54 quads)');
  assert.equal(undo2.currentEntry, null);

  const redo1 = redoSubdStep(undo2.stack);
  assert.equal(redo1.redoneEntry?.label, 'SubD box (54 quads)');
  const redo2 = redoSubdStep(redo1.stack);
  assert.equal(redo2.redoneEntry?.label, 'Edit Cage Extrude');
});

test('solidToMeshCommitGuard validates mesh buffers and delays localized success toast until kernel completion', () => {
  const validMesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
  assert.equal(validateRenderMeshBuffer(validMesh), true);
  assert.equal(validateRenderMeshBuffer({ positions: [0, 0, 0], indices: [0, 1, 2] }), false);

  const pending = resolveSolidToMeshOutcome({ mesh: validMesh, kernelBuildStatus: 'pending', locale: 'ko' });
  assert.equal(pending.toast, null);
  assert.equal(pending.committed, false);

  const failed = resolveSolidToMeshOutcome({ mesh: validMesh, kernelBuildStatus: 'error', locale: 'ko' });
  assert.equal(failed.committed, false);
  assert.equal(failed.rolledBack, true);
  assert.equal(failed.bodiesStale, false);
  assert.equal(failed.toast, studioT('ko', 'toast.solidToMeshKernelFailed'));

  const ok = resolveSolidToMeshOutcome({ mesh: validMesh, kernelBuildStatus: 'success', locale: 'en' });
  assert.equal(ok.committed, true);
  assert.equal(ok.bodiesStale, false);
  assert.equal(ok.toast, studioT('en', 'toast.solidToMeshSuccess'));
});

test('shellPreviewRecovery rejects 0 and oversize inputs immediately and ignores stale failures', () => {
  const init = { status: 'idle' as const, latestRequestId: 0, thicknessMm: null, message: null };
  const zero = startShellPreviewRequest(init, 0, 8, 'ko');
  assert.equal(zero.status, 'rejected');
  assert.equal(zero.message, studioT('ko', 'shell.rejectNonPositive'));

  const huge = startShellPreviewRequest(zero, 100, 8, 'ko');
  assert.equal(huge.status, 'rejected');
  assert.equal(huge.message, studioT('ko', 'shell.rejectExceedsWall'));

  const valid = startShellPreviewRequest(huge, 2, 8, 'ko');
  assert.equal(valid.status, 'calculating');

  const staleIgnored = settleShellPreviewResponse(valid, {
    requestId: huge.latestRequestId,
    ok: false,
    errorMessage: 'stale error',
  });
  assert.equal(staleIgnored.status, 'calculating');

  const ready = settleShellPreviewResponse(staleIgnored, {
    requestId: valid.latestRequestId,
    ok: true,
  });
  assert.equal(ready.status, 'ready');
});

test('filletEditSync localizes RADIUS_EXCEEDS_FACE, rejects invalid radii, and syncs tree label', () => {
  const koMsg = formatFilletErrorMessage('RADIUS_EXCEEDS_FACE', 'ko');
  assert.equal(koMsg, studioT('ko', 'diag.filletRadiusExceedsFace'));
  assert.ok(!koMsg.includes('RADIUS_EXCEEDS_FACE'));
  const enMsg = formatFilletErrorMessage('RADIUS_EXCEEDS_FACE', 'en');
  assert.equal(enMsg, studioT('en', 'diag.filletRadiusExceedsFace'));
  assert.ok(!enMsg.includes('RADIUS_EXCEEDS_FACE'));

  assert.throws(() => formatFilletTreeLabel(0), RangeError);
  assert.throws(() => applySafeFilletRadius({ id: 'f-1', radiusMm: 3, label: 'Fillet R3' }, -2), RangeError);

  const updated = applySafeFilletRadius({ id: 'f-1', radiusMm: 3, label: formatFilletTreeLabel(3) }, 4);
  assert.equal(updated.radiusMm, 4);
  assert.equal(updated.label, 'Fillet R4');
});
