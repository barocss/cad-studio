import test from 'node:test';
import assert from 'node:assert/strict';
import { planSubdPrimitiveSpawn } from '../src/subd/subdPlacementFraming';
import {
  countSavableSolids,
  resolveActiveTabTitle,
  selectLatestRecoverySnapshot,
} from '../src/app/documentIdentityCheck';
import {
  resolveAutoDimensionAction,
  resolveDefaultDrawingScope,
} from '../src/drawing/drawingScopeFallback';
import { guardNewPartTransition } from '../src/app/newPartDiscardGuard';

test('#668: keeps SubD spawns clustered inside usable viewport and enables auto-select and camera fit', () => {
  const first = planSubdPrimitiveSpawn({ widthPx: 1920, heightPx: 959, rightInspectorWidthPx: 320 }, 0);
  assert.deepEqual(first.position, [0, 0, 0]);
  assert.equal(first.shouldAutoSelect, true);
  assert.equal(first.shouldFitCamera, true);
  assert.equal(first.usableViewportWidthPx, 1600);

  const second = planSubdPrimitiveSpawn({ widthPx: 1920, heightPx: 959, rightInspectorWidthPx: 320 }, 1, 30);
  const third = planSubdPrimitiveSpawn({ widthPx: 1920, heightPx: 959, rightInspectorWidthPx: 320 }, 2, 30);
  assert.deepEqual(second.position, [30, 0, 0]);
  assert.deepEqual(third.position, [-30, 0, 0]);
});

test('#661: counts total solids accurately, clears stale tab titles, and recovers latest snapshot', () => {
  assert.equal(countSavableSolids(1, 2), 3);
  assert.equal(countSavableSolids(0, 3), 3);

  assert.equal(resolveActiveTabTitle('', true), 'Untitled');
  assert.equal(resolveActiveTabTitle('Bracket-01', false), 'Bracket-01');

  const latest = selectLatestRecoverySnapshot([
    { docId: 'bracket', title: 'Bracket-01', updatedAtMs: 1000 },
    { docId: 'plate', title: 'Plate-02', updatedAtMs: 2500 },
  ]);
  assert.equal(latest?.docId, 'plate');
});

test('#660: falls back to assembly drawing scope when instances exist and avoids opening AI chat on auto-dim', () => {
  const resolved = resolveDefaultDrawingScope('root', 0, 10);
  assert.equal(resolved.scope, 'assembly');
  assert.equal(resolved.hasDrawableGeometry, true);
  assert.equal(resolved.drawableBodyCount, 10);

  const action = resolveAutoDimensionAction();
  assert.equal(action.route, 'drawing-auto-dimension');
  assert.equal(action.opensAiChat, false);
});

test('#653: requires confirmation before replacing a dirty or populated document on New part', () => {
  const dirty = guardNewPartTransition({ isDirty: true, hasUserContent: true, activeDocTitle: 'Bracket-01' });
  assert.equal(dirty.outcome, 'confirm-required');
  assert.match(dirty.promptTitle ?? '', /Bracket-01/);

  const cleanEmpty = guardNewPartTransition({ isDirty: false, hasUserContent: false, activeDocTitle: 'Untitled' });
  assert.equal(cleanEmpty.outcome, 'proceed');
});
