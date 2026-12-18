import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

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
  it('blocks auto-reload for active documents/unsaved edits and restores snapshot', () => {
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
    assert.ok(blocked.notice);

    const snapshot = captureSessionRestoreSnapshot(activeSession, 1000);
    const restored = restoreSessionAfterReload(snapshot);
    assert.equal(restored.restored, true);
    assert.equal(restored.documentId, 'doc-42');
    assert.equal(restored.workspaceId, 'assemble');
    assert.deepEqual(restored.selectionIds, ['part-1', 'face-3']);
  });
});

describe('globalChromeCanvasLayout', () => {
  it('secures 50%+ initial canvas ratio on 1280x937 and eliminates bar/tab overlaps', () => {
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
  it('enforces mutually exclusive popovers, partitions utility commands, and separates badges', () => {
    assert.equal(toggleHeaderPopover('pins', 'more-tools'), 'more-tools');
    assert.equal(toggleHeaderPopover('more-tools', 'more-tools'), null);

    const partitioned = partitionSolidRibbonCommands(['extrude', 'revolve', 'move', 'pattern', 'inspect']);
    assert.deepEqual(partitioned.domainCommands, ['extrude', 'revolve']);
    assert.deepEqual(partitioned.utilityCommands, ['move', 'pattern', 'inspect']);
    assert.equal(getRibbonUtilityLabel('move', 'ko'), '이동 / 복사');

    assert.equal(classifyRibbonBadge('라이브').slot, 'pill');
    assert.equal(classifyRibbonBadge('2+B').slot, 'tooltip-or-subline');
  });
});

describe('paletteAndLiveRoomI18n', () => {
  it('returns default Korean palette items, requires live room confirmation, and removes CRDT jargon', () => {
    const items = getDefaultCommandPaletteItems('ko');
    assert.equal(items.length, 4);
    assert.equal(items[0].title, '돌출');

    const idle = createLiveRoomSessionState();
    const confirming = requestLiveRoomJoin(idle);
    assert.equal(confirming.status, 'confirming');
    assert.equal(confirming.showExternalLeaveButton, false);

    const live = confirmLiveRoomJoin('room-7');
    assert.equal(live.status, 'live');
    assert.equal(live.showExternalLeaveButton, true);

    const left = leaveLiveRoom();
    assert.equal(left.status, 'idle');

    assert.equal(
      sanitizeLiveRoomPublicText('Live CRDT Room & 3D Review Pins', 'ko'),
      'Live 실시간 협업 Room & 3D Review Pins',
    );
  });
});
