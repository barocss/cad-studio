import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveEdgeRepeatedClick } from '../src/viewport/edgeRapidClickGuard.ts';
import { reconcileSectionCutState } from '../src/viewport/sectionCutSync.ts';
import { clampFloatingInputPosition } from '../src/viewport/floatingInputClamp.ts';
import {
  VIEWPORT_LAYER_Z_INDEX,
  isPopoverAboveFloatingBar,
} from '../src/app/viewportLayerZIndex.ts';

describe('QA P2 batch (#646, #645, #641, #637, #636)', () => {
  it('keeps edge selection on rapid repeated clicks instead of opening Offset face (#646)', () => {
    assert.equal(
      resolveEdgeRepeatedClick({
        entityKind: 'edge',
        dragDistancePx: 0,
        offsetDistanceMm: 0,
        clickCount: 5,
      }),
      'keep-selection',
    );
    assert.equal(
      resolveEdgeRepeatedClick({
        entityKind: 'face',
        dragDistancePx: 0,
        offsetDistanceMm: 0,
        clickCount: 2,
      }),
      'keep-selection',
    );
  });

  it('reconciles section view switch to off when restored state lacks an active clip plane (#645)', () => {
    assert.deepEqual(
      reconcileSectionCutState({
        uiSwitchEnabled: true,
        hasActiveClipPlane: false,
        planeOffsetMm: null,
      }),
      {
        uiSwitchEnabled: false,
        shouldApplyClipPlane: false,
        planeOffsetMm: null,
      },
    );
    assert.deepEqual(
      reconcileSectionCutState({
        uiSwitchEnabled: true,
        hasActiveClipPlane: true,
        planeOffsetMm: 16,
      }),
      {
        uiSwitchEnabled: true,
        shouldApplyClipPlane: true,
        planeOffsetMm: 16,
      },
    );
  });

  it('clamps floating Distance input clear of top-left view buttons and right dialog (#641, #636)', () => {
    const awayFromTopLeft = clampFloatingInputPosition({
      preferredX: 20,
      preferredY: 20,
      inputWidth: 160,
      inputHeight: 40,
      viewportWidth: 1280,
      viewportHeight: 720,
      topLeftToolbarRect: { x: 12, y: 12, width: 180, height: 36 },
      marginPx: 12,
    });
    assert.ok(awayFromTopLeft.y >= 60);

    const leftOfDialog = clampFloatingInputPosition({
      preferredX: 1050,
      preferredY: 200,
      inputWidth: 160,
      inputHeight: 40,
      viewportWidth: 1280,
      viewportHeight: 720,
      topLeftToolbarRect: { x: 12, y: 12, width: 180, height: 36 },
      rightDialogRect: { x: 960, y: 80, width: 300, height: 400 },
      marginPx: 12,
    });
    assert.ok(leftOfDialog.x + 160 <= 948);
  });

  it('places status popover above face floating action bar (#637)', () => {
    assert.equal(isPopoverAboveFloatingBar(), true);
    assert.ok(VIEWPORT_LAYER_Z_INDEX.statusPopover > VIEWPORT_LAYER_Z_INDEX.floatingActionBar);
  });
});
