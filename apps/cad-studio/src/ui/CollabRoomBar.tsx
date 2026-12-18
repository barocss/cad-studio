import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useExclusivePopover } from '../app/popoverBus';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import {
  confirmLiveRoomJoin,
  createLiveRoomSessionState,
  leaveLiveRoom,
  requestLiveRoomJoin,
  sanitizeLiveRoomPublicText,
} from '../utils/paletteAndLiveRoomI18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  createCollabRoomShareLink,
  filterSpatialReviewPins,
  getCollaboratorInitials,
  type CollabAccessMode,
  type CollaboratorCameraState,
  type RoomCollaborator,
  type SpatialPinFilter,
  type SpatialReviewPin,
} from '../collab/spatialReviewPins';

export interface CollabRoomBarProps {
  roomId: string | null;
  accessMode: CollabAccessMode;
  collaborators: readonly RoomCollaborator[];
  followingActorId: string | null;
  pins: readonly SpatialReviewPin[];
  canDropAtSelection: boolean;
  onCreateOrJoinRoom: (roomId?: string, access?: CollabAccessMode) => void;
  onLeaveRoom: () => void;
  onToggleFollowUser: (actorId: string) => void;
  onDropPin: (body: string) => void;
  onReplyPin: (pinId: string, body: string) => void;
  onTogglePinStatus: (pinId: string, nextStatus: 'open' | 'resolved') => void;
  onDeletePin: (pinId: string) => void;
  onJumpToPinCamera: (camera: CollaboratorCameraState) => void;
}

export function CollabRoomBar({
  roomId,
  accessMode,
  collaborators,
  followingActorId,
  pins,
  canDropAtSelection,
  onCreateOrJoinRoom,
  onLeaveRoom,
  onToggleFollowUser,
  onDropPin,
  onReplyPin,
  onTogglePinStatus,
  onDeletePin,
  onJumpToPinCamera,
}: CollabRoomBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [pinFilter, setPinFilter] = useState<SpatialPinFilter>('open');
  const [pinQuery, setPinQuery] = useState('');
  const [newPinBody, setNewPinBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const t = useStudioT();
  const locale = useStudioLocale();
  const [liveSession, setLiveSession] = useState(() => createLiveRoomSessionState());
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  useExclusivePopover('collab', drawerOpen, () => setDrawerOpen(false));
  const [topbarSlot, setTopbarSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setTopbarSlot(document.getElementById('studio-topbar-collab-slot'));
  }, []);

  const openCount = useMemo(
    () => pins.filter((pin) => pin.status === 'open').length,
    [pins],
  );
  const filteredPins = useMemo(
    () => filterSpatialReviewPins(pins, pinFilter, pinQuery),
    [pinFilter, pinQuery, pins],
  );

  const handleCopyShareLink = (mode: CollabAccessMode) => {
    if (!roomId || typeof window === 'undefined') return;
    const url = createCollabRoomShareLink(window.location.origin, roomId, mode);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    setCopiedNotice(mode === 'view' ? 'View link copied' : 'Edit link copied');
    window.setTimeout(() => setCopiedNotice(null), 1800);
  };

  const handleSubmitNewPin = () => {
    const trimmed = newPinBody.trim();
    if (!trimmed) return;
    onDropPin(trimmed);
    setNewPinBody('');
  };

  const handleSubmitReply = (pinId: string) => {
    const draft = (replyDrafts[pinId] ?? '').trim();
    if (!draft) return;
    onReplyPin(pinId, draft);
    setReplyDrafts((prev) => ({ ...prev, [pinId]: '' }));
  };

  const triggerBar = (
    <div
      data-testid="collab-room-bar"
      className={
        topbarSlot
          ? 'flex items-center gap-1'
          : 'collab-room-fallback flex items-center gap-1'
      }
    >
      {/* Compact Live Collaboration Trigger (docked in StudioTopBar right utility strip — #89) */}
      <div className="flex items-center gap-1 rounded-full border border-border/70 bg-background/80 px-1.5 py-0.5">
        {roomId ? (
          <>
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <span className="text-[10.5px] font-medium text-foreground">
              {accessMode === 'view' ? t('collab.statusReview') : t('collab.statusLive')}
            </span>
            <div className="flex items-center -space-x-1 pl-0.5">
              {collaborators.slice(0, 3).map((collab) => {
                const isFollowing = followingActorId === collab.actorId;
                return (
                  <Button
                    key={collab.actorId}
                    type="button"
                    variant={isFollowing ? 'default' : 'secondary'}
                    size="xs"
                    className="h-4 w-4 rounded-full p-0 text-[8.5px] font-bold"
                    title={
                      isFollowing
                        ? `Following ${collab.displayName} (click to stop)`
                        : `Follow ${collab.displayName}'s 3D camera`
                    }
                    aria-pressed={isFollowing}
                    onClick={() => onToggleFollowUser(collab.actorId)}
                  >
                    {getCollaboratorInitials(collab.displayName)}
                  </Button>
                );
              })}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-5 px-1.5 text-[10.5px]"
              data-collab-external-leave="true"
              onClick={() => {
                setLiveSession(leaveLiveRoom());
                onLeaveRoom();
              }}
            >
              {t('collab.leave')}
            </Button>
          </>
        ) : liveSession.status === 'confirming' ? (
          <span className="flex items-center gap-1" role="group" aria-label={t('collab.confirmHint')}>
            <Button
              type="button"
              variant="default"
              size="xs"
              className="h-5 px-1.5 text-[10.5px]"
              data-collab-confirm-join="true"
              onClick={() => {
                setLiveSession(confirmLiveRoomJoin(joinInput.trim() || 'live-room'));
                onCreateOrJoinRoom(joinInput.trim() || undefined);
              }}
            >
              {t('collab.confirmJoin')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-5 px-1.5 text-[10.5px]"
              onClick={() => setLiveSession(leaveLiveRoom())}
            >
              {t('collab.cancel')}
            </Button>
          </span>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-5 px-1.5 text-[10.5px]"
            onClick={() => setLiveSession(prev => requestLiveRoomJoin(prev))}
          >
            {t('topbar.liveRoom')}
          </Button>
        )}

        <Button
          type="button"
          variant={drawerOpen ? 'secondary' : 'ghost'}
          size="xs"
          className="h-5 px-1.5 text-[10.5px]"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((v) => !v)}
        >
          {t('topbar.pinsCount', { count: openCount })}
        </Button>
      </div>
    </div>
  );

  const drawer = drawerOpen ? (
        <aside
          aria-label="Live Collaboration and 3D Review Pins"
          className="fixed top-11 right-3 z-50 w-[348px] max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur-md p-3 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
            <div>
              <div className="text-xs font-semibold text-foreground">
                {sanitizeLiveRoomPublicText(t('collab.roomTitle'), locale)}
              </div>
              <div className="text-[10px] text-muted-foreground">
                {roomId ? t('collab.roomLabel', { roomId }) : t('collab.roomEmptyHint')}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t('collab.closePanelAria')}
              onClick={() => setDrawerOpen(false)}
            >
              ✕
            </Button>
          </div>

          {/* Room Controls */}
          <div className="space-y-1.5">
            {roomId ? (
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => handleCopyShareLink('edit')}
                >
                  Copy Edit Link
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => handleCopyShareLink('view')}
                >
                  Copy View-Only Link
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => { setLiveSession(leaveLiveRoom()); onLeaveRoom(); }}
                >
                  {t('collab.leave')}
                </Button>
                {copiedNotice && (
                  <span className="text-[10px] text-[var(--studio-accent-text)] font-medium">{copiedNotice}</span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Input
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.code === 'Enter') {
                      setLiveSession(confirmLiveRoomJoin(joinInput.trim() || 'live-room'));
                      onCreateOrJoinRoom(joinInput.trim() || undefined);
                      setJoinInput('');
                    }
                  }}
                  placeholder="Room ID or share link (optional)"
                  aria-label="Join collaboration room"
                  className="h-7 text-xs"
                />
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  onClick={() => {
                    onCreateOrJoinRoom(joinInput.trim() || undefined);
                    setJoinInput('');
                  }}
                >
                  Join
                </Button>
              </div>
            )}

            {collaborators.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {collaborators.map((collab) => {
                  const isFollowing = followingActorId === collab.actorId;
                  return (
                    <Button
                      key={collab.actorId}
                      type="button"
                      variant={isFollowing ? 'secondary' : 'outline'}
                      size="xs"
                      className="h-6 text-[10px]"
                      onClick={() => onToggleFollowUser(collab.actorId)}
                    >
                      {isFollowing ? `Following ${collab.displayName}` : `Follow ${collab.displayName}`}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Drop 3D Spatial Pin Composer */}
          <div className="space-y-1.5 border-t border-border/70 pt-2">
            <div className="flex items-center gap-1.5">
              <Input
                value={newPinBody}
                onChange={(e) => setNewPinBody(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.code === 'Enter') handleSubmitNewPin();
                }}
                placeholder="Drop 3D pin comment (use @name to mention)…"
                aria-label="New 3D spatial pin comment"
                className="h-7 text-xs"
              />
              <Button
                type="button"
                variant="default"
                size="xs"
                disabled={!newPinBody.trim()}
                onClick={handleSubmitNewPin}
              >
                {canDropAtSelection ? 'Pin Face' : 'Drop Pin'}
              </Button>
            </div>
          </div>

          {/* Filter & Search */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              {(['open', 'resolved', 'all'] as const).map((status) => (
                <Button
                  key={status}
                  type="button"
                  variant={pinFilter === status ? 'secondary' : 'ghost'}
                  size="xs"
                  className="h-6 px-2 text-[10px] capitalize"
                  onClick={() => setPinFilter(status)}
                >
                  {status}
                </Button>
              ))}
            </div>
            <Input
              value={pinQuery}
              onChange={(e) => setPinQuery(e.target.value)}
              placeholder="Filter @mention…"
              aria-label="Filter review pins"
              className="h-6 w-32 text-[11px]"
            />
          </div>

          {/* Pin Threads List */}
          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {filteredPins.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-muted-foreground">
                No {pinFilter === 'all' ? '' : `${pinFilter} `}3D review pins yet.
              </div>
            ) : (
              filteredPins.map((pin) => (
                <div
                  key={pin.id}
                  className="rounded-md border border-border/70 bg-muted/25 p-2 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                          {pin.number}
                        </span>
                        <span className="truncate text-xs font-medium text-foreground">
                          {pin.authorName}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          ({pin.anchor.kind})
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-snug text-foreground/90">{pin.body}</p>
                      {pin.mentions.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {pin.mentions.map((mention) => (
                            <span
                              key={mention}
                              className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--studio-accent-text)]"
                            >
                              @{mention}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {pin.cameraView && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="h-5 px-1.5 text-[10px]"
                          onClick={() => onJumpToPinCamera(pin.cameraView!)}
                        >
                          View
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-5 px-1.5 text-[10px]"
                        onClick={() =>
                          onTogglePinStatus(pin.id, pin.status === 'open' ? 'resolved' : 'open')
                        }
                      >
                        {pin.status === 'open' ? 'Resolve' : 'Reopen'}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-5 px-1 text-[10px]"
                        aria-label={`Delete pin #${pin.number}`}
                        onClick={() => onDeletePin(pin.id)}
                      >
                        ✕
                      </Button>
                    </div>
                  </div>

                  {pin.replies.length > 0 && (
                    <div className="space-y-1 border-l-2 border-border/70 pl-2">
                      {pin.replies.map((reply) => (
                        <div key={reply.id} className="text-[11px]">
                          <span className="font-medium text-foreground">{reply.authorName}: </span>
                          <span className="text-muted-foreground">{reply.body}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1 pt-0.5">
                    <Input
                      value={replyDrafts[pin.id] ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [pin.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.code === 'Enter') handleSubmitReply(pin.id);
                      }}
                      placeholder="Reply…"
                      aria-label={`Reply to pin #${pin.number}`}
                      className="h-6 text-[11px]"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-6 px-2 text-[10px]"
                      disabled={!(replyDrafts[pin.id] ?? '').trim()}
                      onClick={() => handleSubmitReply(pin.id)}
                    >
                      Reply
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
  ) : null;

  return (
    <>
      {topbarSlot ? createPortal(triggerBar, topbarSlot) : triggerBar}
      {drawer}
    </>
  );
}
