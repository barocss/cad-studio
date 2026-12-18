import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { t as studioT } from '../src/i18n/studioI18n.ts';
import {
  captureSessionRestoreSnapshot,
  evaluateAutoReloadRequest,
  restoreSessionAfterReload,
} from '../src/utils/sessionReloadGuard.ts';
import {
  computeDocumentTabStripLayout,
  computeInitialStudioCanvasLayout,
  resolveCornerBarLayout,
} from '../src/utils/globalChromeCanvasLayout.ts';
import {
  classifyRibbonBadge,
  getRibbonUtilityLabel,
  partitionSolidRibbonCommands,
  toggleHeaderPopover,
} from '../src/utils/ribbonHeaderPopoverGuards.ts';
import {
  confirmLiveRoomJoin,
  createLiveRoomSessionState,
  getDefaultCommandPaletteItems,
  leaveLiveRoom,
  requestLiveRoomJoin,
  sanitizeLiveRoomPublicText,
} from '../src/utils/paletteAndLiveRoomI18n.ts';

describe('sessionReloadGuard', () => {
  it('blocks auto-reload for active documents/unsaved edits, uses i18n keys, and rejects invalid inputs', () => {
    const idle = evaluateAutoReloadRequest(null, 'ko');
    assert.equal(idle.allowReload, true);

    const activeSession = {
      documentId: 'doc-42',
      documentName: 'Gear Housing',
      workspaceId: 'assemble',
      hasUnsavedChanges: true,
      activeCommandId: 'mate',
      selectionIds: ['part-1', 'face-3'],
    };
    const blocked = evaluateAutoReloadRequest(activeSession, 'ko');
    assert.equal(blocked.allowReload, false);
    assert.equal(blocked.reason, 'unsaved-changes');
    assert.equal(blocked.notice, studioT('ko', 'sessionReload.unsavedChanges'));

    assert.throws(
      () => evaluateAutoReloadRequest({ ...activeSession, documentId: '  ' }, 'en'),
      RangeError,
    );
    assert.throws(() => captureSessionRestoreSnapshot(activeSession, -1), RangeError);
    assert.throws(() => restoreSessionAfterReload(null, '   '), RangeError);

    const snapshot = captureSessionRestoreSnapshot(activeSession, 1000);
    const restored = restoreSessionAfterReload(snapshot);
    assert.equal(restored.restored, true);
    assert.equal(restored.documentId, 'doc-42');
    assert.equal(restored.workspaceId, 'assemble');
    assert.deepEqual(restored.selectionIds, ['part-1', 'face-3']);
  });
});

describe('globalChromeCanvasLayout', () => {
  it('secures 50%+ initial canvas ratio on 1280x937, eliminates overlaps, and rejects invalid dimensions', () => {
    assert.throws(
      () => computeInitialStudioCanvasLayout({ viewportWidthPx: 100, viewportHeightPx: 937 }),
      RangeError,
    );
    assert.throws(
      () => computeInitialStudioCanvasLayout({ viewportWidthPx: 1280, viewportHeightPx: 937, chromeHeightPx: -5 }),
      RangeError,
    );
    assert.throws(
      () => computeInitialStudioCanvasLayout({ viewportWidthPx: 1280, viewportHeightPx: 937, leftTreeDefaultWidthPx: 50 }),
      RangeError,
    );
    assert.throws(() => resolveCornerBarLayout(-10, 140, 340), RangeError);
    assert.throws(() => resolveCornerBarLayout(480, 140, 0), RangeError);
    assert.throws(() => computeDocumentTabStripLayout(800, 150, [140, -10]), RangeError);

    const layout = computeInitialStudioCanvasLayout({
      viewportWidthPx: 1280,
      viewportHeightPx: 937,
      chromeHeightPx: 238,
      leftTreeDefaultWidthPx: 440,
      aiPanelOpenByDefault: true,
      rightDockOpenByDefault: true,
    });
    assert.equal(layout.aiPanelOpen, false);
    assert.equal(layout.rightDockOpen, false);
    assert.equal(layout.leftTreeWidthPx, 260);
    assert.ok(layout.canvasAreaRatio >= 0.5);
    assert.equal(layout.meetsFiftyPercentTarget, true);

    const corner = resolveCornerBarLayout(480, 140, 340);
    assert.equal(corner.compactViewCard, true);
    assert.equal(corner.overlapWidthPx, 0);

    const tabs = computeDocumentTabStripLayout(800, 150, [140, 140, 140, 140, 140]);
    assert.equal(tabs.visibleTabCount, 4);
    assert.equal(tabs.overflowTabCount, 1);
    assert.equal(tabs.clipsUnderRightControls, false);
  });
});

describe('ribbonHeaderPopoverGuards', () => {
  it('enforces mutually exclusive popovers, partitions utility commands, separates badges, and rejects empty badges', () => {
    assert.equal(toggleHeaderPopover('pins', 'more-tools'), 'more-tools');
    assert.equal(toggleHeaderPopover('more-tools', 'more-tools'), null);

    const partitioned = partitionSolidRibbonCommands(['extrude', 'revolve', 'move', 'pattern', 'inspect']);
    assert.deepEqual(partitioned.domainCommands, ['extrude', 'revolve']);
    assert.deepEqual(partitioned.utilityCommands, ['move', 'pattern', 'inspect']);
    assert.equal(getRibbonUtilityLabel('move', 'ko'), studioT('ko', 'ribbon.utility.move'));
    assert.equal(getRibbonUtilityLabel('move', 'en'), studioT('en', 'ribbon.utility.move'));

    assert.equal(classifyRibbonBadge('라이브').slot, 'pill');
    assert.equal(classifyRibbonBadge('2+B').slot, 'tooltip-or-subline');
    assert.throws(() => classifyRibbonBadge('   '), RangeError);
  });
});

describe('paletteAndLiveRoomI18n', () => {
  it('returns localized palette defaults, requires live room confirmation, rejects empty room IDs, and removes CRDT jargon', () => {
    const items = getDefaultCommandPaletteItems('ko');
    assert.equal(items.length, 4);
    assert.equal(items[0].title, studioT('ko', 'palette.default.extrude.title'));

    const idle = createLiveRoomSessionState();
    const confirming = requestLiveRoomJoin(idle);
    assert.equal(confirming.status, 'confirming');
    assert.equal(confirming.showExternalLeaveButton, false);

    assert.throws(() => confirmLiveRoomJoin('   '), RangeError);

    const live = confirmLiveRoomJoin('room-7');
    assert.equal(live.status, 'live');
    assert.equal(live.showExternalLeaveButton, true);

    const left = leaveLiveRoom();
    assert.equal(left.status, 'idle');

    assert.equal(
      sanitizeLiveRoomPublicText('Live CRDT Room & 3D Review Pins', 'ko'),
      'Live 실시간 협업 Room & 3D Review Pins',
    );
    assert.equal(
      sanitizeLiveRoomPublicText('Live CRDT Room & 3D Review Pins', 'en'),
      'Live Live Collaboration Room & 3D Review Pins',
    );
  });
});
