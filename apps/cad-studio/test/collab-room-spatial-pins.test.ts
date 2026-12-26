import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { CollabRoomBar } from '../src/ui/CollabRoomBar';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { t as studioT } from '../src/i18n/studioI18n';
import {
  addPinReply,
  canCommentInAccessMode,
  computeFollowCameraTarget,
  createCollabRoomShareLink,
  createSpatialReviewPin,
  deleteSpatialReviewPin,
  extractMentions,
  filterSpatialReviewPins,
  getCollaboratorInitials,
  parseCollabRoomFromUrl,
  setPinStatus,
  type RoomCollaborator,
} from '../src/collab/spatialReviewPins';

test('collaboration room share links round-trip edit and view-only access modes', () => {
  const editUrl = createCollabRoomShareLink('http://localhost:5173/', 'room-alpha-42', 'edit');
  assert.deepEqual(parseCollabRoomFromUrl(editUrl), {
    roomId: 'room-alpha-42',
    access: 'edit',
  });

  const viewUrl = createCollabRoomShareLink('http://localhost:5173', 'room-alpha-42', 'view');
  assert.deepEqual(parseCollabRoomFromUrl(viewUrl), {
    roomId: 'room-alpha-42',
    access: 'view',
  });

  assert.equal(parseCollabRoomFromUrl('http://localhost:5173/'), null);
  assert.equal(canCommentInAccessMode('view'), true);
  assert.equal(canCommentInAccessMode('edit'), true);
});

test('Follow User Camera resolves target collaborator camera and initials cleanly', () => {
  const collaborators: RoomCollaborator[] = [
    {
      actorId: 'u-1',
      displayName: 'Design Lead',
      color: '#38bdf8',
      cursor: [10, 20, 30],
      selectedIds: ['body-1'],
      activeWorkspace: 'Design',
      clock: 5,
      updatedAtMs: 1000,
      role: 'owner',
      camera: { eye: [100, 80, 60], target: [0, 0, 0], ortho: false },
    },
    {
      actorId: 'u-2',
      displayName: 'Reviewer',
      color: '#34d399',
      cursor: null,
      selectedIds: [],
      activeWorkspace: 'Assemble',
      clock: 6,
      updatedAtMs: 1001,
      role: 'viewer',
      camera: null,
    },
  ];

  assert.equal(getCollaboratorInitials('Design Lead'), 'DL');
  assert.equal(getCollaboratorInitials('Reviewer'), 'RE');
  assert.deepEqual(computeFollowCameraTarget(collaborators, 'u-1'), {
    eye: [100, 80, 60],
    target: [0, 0, 0],
    ortho: false,
  });
  assert.equal(computeFollowCameraTarget(collaborators, 'u-2'), null);
  assert.equal(computeFollowCameraTarget(collaborators, 'disconnected'), null);
});

test('3D spatial review pins support face anchors, @mentions, threaded replies, and Open/Resolved filters', () => {
  assert.deepEqual(
    extractMentions('Please check wall thickness @design_lead and @mech-qa (cc @design_lead)'),
    ['design_lead', 'mech-qa'],
  );

  const pin1 = createSpatialReviewPin(
    [],
    {
      body: 'Increase fillet radius to 3mm on mounting boss @design_lead',
      anchor: { kind: 'face', bodyKey: 'housing-top', faceIndex: 12, point: [15, 25, 8], normal: [0, 0, 1] },
      cameraView: { eye: [60, 40, 50], target: [15, 25, 8] },
      authorId: 'u-2',
      authorName: 'Reviewer',
    },
    '2026-12-13T01:00:00.000Z',
  );
  assert.equal(pin1.number, 1);
  assert.equal(pin1.status, 'open');
  assert.deepEqual(pin1.mentions, ['design_lead']);
  assert.equal(pin1.anchor.faceIndex, 12);

  const pin2 = createSpatialReviewPin(
    [pin1],
    {
      body: 'Verify M3 countersink clearance @mech-qa',
      anchor: { kind: 'edge', bodyKey: 'housing-top', edgeIndex: 4, point: [4, 5, 6] },
      authorId: 'u-1',
      authorName: 'Design Lead',
    },
    '2026-12-13T01:05:00.000Z',
  );
  assert.equal(pin2.number, 2);

  let pins = [pin1, pin2];
  pins = addPinReply(pins, pin1.id, {
    authorId: 'u-1',
    authorName: 'Design Lead',
    body: 'Updated to R3.0mm, ready for re-check @reviewer',
  });
  assert.equal(pins[0].replies.length, 1);
  assert.deepEqual(pins[0].replies[0].mentions, ['reviewer']);

  pins = setPinStatus(pins, pin1.id, 'resolved', 'Design Lead');
  assert.equal(pins[0].status, 'resolved');
  assert.equal(pins[0].resolvedBy, 'Design Lead');

  assert.equal(filterSpatialReviewPins(pins, 'open').length, 1);
  assert.equal(filterSpatialReviewPins(pins, 'resolved').length, 1);
  assert.equal(filterSpatialReviewPins(pins, 'all', '@mech-qa').length, 1);

  pins = deleteSpatialReviewPin(pins, pin2.id);
  assert.equal(pins.length, 1);
});

test('#982 CollabRoomBar avoids unconfirmed auto-join, exposes external Leave button, and removes CRDT jargon', () => {
  // 1. User-facing EN/KO collab strings must not expose internal "CRDT" jargon
  for (const locale of ['en', 'ko'] as const) {
    for (const key of [
      'collab.liveRoomTitle',
      'collab.drawerTitle',
      'collab.paramNameAria',
      'collab.paramValueAria',
    ] as const) {
      const value = studioT(locale, key);
      assert.doesNotMatch(value, /\bCRDT\b/i, `Unexpected CRDT jargon in ${locale}.${key}: "${value}"`);
    }
  }

  const baseProps = {
    accessMode: 'edit' as const,
    collaborators: [],
    followingActorId: null,
    pins: [],
    canDropAtSelection: false,
    onCreateOrJoinRoom: () => {},
    onLeaveRoom: () => {},
    onToggleFollowUser: () => {},
    onDropPin: () => {},
    onReplyPin: () => {},
    onTogglePinStatus: () => {},
    onDeletePin: () => {},
    onJumpToPinCamera: () => {},
  };

  // 2. Disconnected state opens setup drawer instead of unconfirmed auto-join
  const disconnectedHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(CollabRoomBar, { ...baseProps, roomId: null })),
  );
  assert.match(disconnectedHtml, /data-collab-open-setup="true"/);
  assert.doesNotMatch(disconnectedHtml, /data-collab-leave-trigger="true"/);

  // 3. Connected state exposes external Leave trigger right next to live status pill
  const connectedHtml = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(CollabRoomBar, { ...baseProps, roomId: 'room-42' })),
  );
  assert.match(connectedHtml, /data-collab-leave-trigger="true"/);
  assert.ok(connectedHtml.includes(studioT('ko', 'collab.leave')));
});

test('#1761 & #1776 Live Room drawer portals above dock, modelFitArea ignores ViewCube, SectionBar has Reset, compact dock width <= 268', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  // CollabRoomBar portals drawer directly to document.body above aside.dock (z-[90]).
  const collabSrc = readFileSync(resolve('src/ui/CollabRoomBar.tsx'), 'utf8');
  assert.match(collabSrc, /createPortal\(drawer,\s*document\.body\)/);
  assert.match(collabSrc, /z-\[90\]/);

  // modelFitArea does not shrink vertical framing height to the small corner ViewCube.
  const fitSrc = readFileSync(resolve('src/viewport/modelFitArea.ts'), 'utf8');
  assert.doesNotMatch(fitSrc, /panels\([^)]*\.view-cube/);

  // SectionBar provides Reset control (초기화).
  const secSrc = readFileSync(resolve('src/ui/SectionBar.tsx'), 'utf8');
  assert.match(secSrc, /data-section-reset="true"/);
  assert.equal(studioT('ko', 'sectionBar.reset'), '초기화');

  // StudioNoticeStack hides recovery reopen badge when an active toast notice is displayed.
  const stackSrc = readFileSync(resolve('src/ui/StudioNoticeStack.tsx'), 'utf8');
  assert.match(stackSrc, /recovery && isRecoveryDeferred && !notice/);

  // App.tsx caps non-Labs dock width at 268px on compact <=1280px viewports.
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf8');
  assert.match(appSrc, /windowWidth <= 1280 \? Math\.min\(layout\.dockWidth,\s*268\)/);
});
