import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveEdgeRepeatedClick } from '../src/viewport/edgeRapidClickGuard.ts';
import { reconcileSectionCutState } from '../src/viewport/sectionCutSync.ts';
import { clampFloatingInputPosition } from '../src/viewport/floatingInputClamp.ts';
import {
  VIEWPORT_LAYER_Z_INDEX,
  isPopoverAboveFloatingBar,
} from '../src/app/viewportLayerZIndex.ts';

const readText = (rel: string) => readFileSync(resolve(import.meta.dirname, rel), 'utf8');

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
    assert.throws(
      () => resolveEdgeRepeatedClick({ entityKind: 'edge', dragDistancePx: -1, offsetDistanceMm: 0, clickCount: 1 }),
      RangeError,
    );
    assert.throws(
      () => resolveEdgeRepeatedClick({ entityKind: 'face', dragDistancePx: 5, offsetDistanceMm: Number.NaN, clickCount: 2 }),
      RangeError,
    );
    assert.throws(
      () => resolveEdgeRepeatedClick({ entityKind: 'face', dragDistancePx: 5, offsetDistanceMm: 2, clickCount: 0 }),
      RangeError,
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
    assert.throws(
      () => reconcileSectionCutState({ uiSwitchEnabled: true, hasActiveClipPlane: true, planeOffsetMm: Number.POSITIVE_INFINITY }),
      RangeError,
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

    assert.throws(
      () => clampFloatingInputPosition({
        preferredX: Number.NaN,
        preferredY: 20,
        inputWidth: 160,
        inputHeight: 40,
        viewportWidth: 1280,
        viewportHeight: 720,
        topLeftToolbarRect: { x: 12, y: 12, width: 180, height: 36 },
      }),
      RangeError,
    );
    assert.throws(
      () => clampFloatingInputPosition({
        preferredX: 20,
        preferredY: 20,
        inputWidth: 0,
        inputHeight: 40,
        viewportWidth: 1280,
        viewportHeight: 720,
        topLeftToolbarRect: { x: 12, y: 12, width: 180, height: 36 },
      }),
      RangeError,
    );
    assert.throws(
      () => clampFloatingInputPosition({
        preferredX: 20,
        preferredY: 20,
        inputWidth: 160,
        inputHeight: 40,
        viewportWidth: 1280,
        viewportHeight: 720,
        topLeftToolbarRect: { x: 12, y: 12, width: 180, height: 36 },
        marginPx: -4,
      }),
      RangeError,
    );
  });

  it('places status popover above face floating action bar (#637)', () => {
    assert.equal(isPopoverAboveFloatingBar(), true);
    assert.ok(VIEWPORT_LAYER_Z_INDEX.viewportCanvas < VIEWPORT_LAYER_Z_INDEX.floatingActionBar);
    assert.ok(VIEWPORT_LAYER_Z_INDEX.floatingActionBar < VIEWPORT_LAYER_Z_INDEX.commandDialog);
    assert.ok(VIEWPORT_LAYER_Z_INDEX.commandDialog < VIEWPORT_LAYER_Z_INDEX.statusPopover);
    assert.ok(VIEWPORT_LAYER_Z_INDEX.statusPopover < VIEWPORT_LAYER_Z_INDEX.historyEditOverlay);
    assert.ok(VIEWPORT_LAYER_Z_INDEX.historyEditOverlay < VIEWPORT_LAYER_Z_INDEX.toast);
  });

  it('wires helpers into host UI/state/picking modules and keeps HandleValueBox IME-safe', () => {
    const statusBar = readText('../src/ui/ViewportStatusBar.tsx');
    assert.match(statusBar, /VIEWPORT_LAYER_Z_INDEX\.statusPopover/);
    assert.match(statusBar, /layerZIndex\.statusPopoverLabel/);

    const sectionState = readText('../src/viewport/useSectionState.ts');
    assert.match(sectionState, /reconcileSectionCutState/);

    const handleBox = readText('../src/viewport/HandleValueBox.tsx');
    assert.match(handleBox, /clampFloatingInputPosition/);
    assert.match(handleBox, /isComposing/);
    assert.match(handleBox, /e\.code === 'Enter'/);
    assert.match(handleBox, /e\.code === 'Escape'/);

    const picking = readText('../src/viewport/useViewportPicking.ts');
    assert.match(picking, /resolveEdgeRepeatedClick/);
  });

  it('maintains EN/KO viewport.json key parity under 40 KB', () => {
    const enRaw = readText('../src/i18n/locales/en/viewport.json');
    const koRaw = readText('../src/i18n/locales/ko/viewport.json');
    assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40_000);
    assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40_000);
    const en = JSON.parse(enRaw);
    const ko = JSON.parse(koRaw);
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  });
});
