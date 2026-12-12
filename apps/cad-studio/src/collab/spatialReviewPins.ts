import type { CollaboratorPresence } from './crdtClient';

export type CollabAccessMode = 'edit' | 'view';
export type SpatialPinStatus = 'open' | 'resolved';
export type SpatialPinFilter = 'all' | 'open' | 'resolved';

export interface CollaboratorCameraState {
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly up?: readonly [number, number, number];
  readonly ortho?: boolean;
}

export interface RoomCollaborator extends CollaboratorPresence {
  readonly role: 'owner' | 'editor' | 'viewer';
  readonly camera?: CollaboratorCameraState | null;
}

export interface SpatialPinAnchor {
  readonly kind: 'face' | 'edge' | 'point';
  readonly bodyKey?: string;
  readonly faceIndex?: number;
  readonly edgeIndex?: number;
  readonly point: readonly [number, number, number];
  readonly normal?: readonly [number, number, number];
}

export interface SpatialPinReply {
  readonly id: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly body: string;
  readonly mentions: readonly string[];
  readonly createdAt: string;
}

export interface SpatialReviewPin {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly status: SpatialPinStatus;
  readonly anchor: SpatialPinAnchor;
  readonly cameraView: CollaboratorCameraState | null;
  readonly authorId: string;
  readonly authorName: string;
  readonly body: string;
  readonly mentions: readonly string[];
  readonly replies: readonly SpatialPinReply[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly resolvedBy?: string;
  readonly resolvedAt?: string;
}

export interface ParsedCollabShareLink {
  readonly roomId: string;
  readonly access: CollabAccessMode;
}

const PINS_STORAGE_PREFIX = 'barocss.studio.spatialReviewPins.v1:';
const MENTION_REGEX = /(?:^|[\s(])@([a-zA-Z0-9._-]{2,32})/g;

function normalizeKey(key: string): string {
  const cleaned = key.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_');
  return cleaned || 'default-room';
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function extractMentions(text: string): string[] {
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  MENTION_REGEX.lastIndex = 0;
  while ((match = MENTION_REGEX.exec(text)) !== null) {
    found.add(match[1]);
  }
  return [...found];
}

export function getCollaboratorInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function createCollabRoomShareLink(
  origin: string,
  roomId: string,
  access: CollabAccessMode = 'edit',
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const params = new URLSearchParams({
    collabRoom: roomId.trim(),
    access,
  });
  return `${cleanOrigin}/?${params.toString()}`;
}

export function parseCollabRoomFromUrl(urlOrSearch: string): ParsedCollabShareLink | null {
  try {
    const query = urlOrSearch.includes('?')
      ? urlOrSearch.slice(urlOrSearch.indexOf('?') + 1)
      : urlOrSearch.replace(/^\?/, '');
    const params = new URLSearchParams(query);
    const roomId = params.get('collabRoom')?.trim();
    if (!roomId) return null;
    const rawAccess = params.get('access')?.trim().toLowerCase();
    const access: CollabAccessMode = rawAccess === 'view' ? 'view' : 'edit';
    return { roomId, access };
  } catch {
    return null;
  }
}

export function computeFollowCameraTarget(
  collaborators: readonly RoomCollaborator[],
  followActorId: string | null,
): CollaboratorCameraState | null {
  if (!followActorId) return null;
  const target = collaborators.find((c) => c.actorId === followActorId);
  return target?.camera ?? null;
}

export interface CreateSpatialPinInput {
  readonly title?: string;
  readonly body: string;
  readonly anchor: SpatialPinAnchor;
  readonly cameraView?: CollaboratorCameraState | null;
  readonly authorId: string;
  readonly authorName: string;
}

export function createSpatialReviewPin(
  existing: readonly SpatialReviewPin[],
  input: CreateSpatialPinInput,
  nowIso = new Date().toISOString(),
): SpatialReviewPin {
  const maxNum = existing.reduce((max, pin) => Math.max(max, pin.number), 0);
  const nextNumber = maxNum + 1;
  const body = input.body.trim();
  const title =
    input.title?.trim() ||
    (body.length > 42 ? `${body.slice(0, 42)}…` : body) ||
    `Review Pin #${nextNumber}`;
  return {
    id: makeId('pin'),
    number: nextNumber,
    title,
    status: 'open',
    anchor: {
      ...input.anchor,
      point: [...input.anchor.point] as [number, number, number],
      ...(input.anchor.normal ? { normal: [...input.anchor.normal] as [number, number, number] } : {}),
    },
    cameraView: input.cameraView ?? null,
    authorId: input.authorId,
    authorName: input.authorName,
    body,
    mentions: extractMentions(body),
    replies: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function addPinReply(
  pins: readonly SpatialReviewPin[],
  pinId: string,
  input: { readonly authorId: string; readonly authorName: string; readonly body: string },
  nowIso = new Date().toISOString(),
): SpatialReviewPin[] {
  const trimmed = input.body.trim();
  if (!trimmed) return [...pins];
  const reply: SpatialPinReply = {
    id: makeId('reply'),
    authorId: input.authorId,
    authorName: input.authorName,
    body: trimmed,
    mentions: extractMentions(trimmed),
    createdAt: nowIso,
  };
  return pins.map((pin) =>
    pin.id === pinId
      ? {
          ...pin,
          replies: [...pin.replies, reply],
          updatedAt: nowIso,
        }
      : pin,
  );
}

export function setPinStatus(
  pins: readonly SpatialReviewPin[],
  pinId: string,
  status: SpatialPinStatus,
  actorName: string,
  nowIso = new Date().toISOString(),
): SpatialReviewPin[] {
  return pins.map((pin) =>
    pin.id === pinId
      ? {
          ...pin,
          status,
          updatedAt: nowIso,
          resolvedBy: status === 'resolved' ? actorName : undefined,
          resolvedAt: status === 'resolved' ? nowIso : undefined,
        }
      : pin,
  );
}

export function deleteSpatialReviewPin(
  pins: readonly SpatialReviewPin[],
  pinId: string,
): SpatialReviewPin[] {
  return pins.filter((pin) => pin.id !== pinId);
}

export function filterSpatialReviewPins(
  pins: readonly SpatialReviewPin[],
  filter: SpatialPinFilter,
  query = '',
): SpatialReviewPin[] {
  const q = query.trim().toLowerCase();
  return pins.filter((pin) => {
    if (filter !== 'all' && pin.status !== filter) return false;
    if (!q) return true;
    if (pin.title.toLowerCase().includes(q)) return true;
    if (pin.body.toLowerCase().includes(q)) return true;
    if (pin.authorName.toLowerCase().includes(q)) return true;
    if (pin.mentions.some((m) => m.toLowerCase().includes(q.replace(/^@/, '')))) return true;
    return pin.replies.some(
      (r) => r.body.toLowerCase().includes(q) || r.authorName.toLowerCase().includes(q),
    );
  });
}

export function canCommentInAccessMode(_access: CollabAccessMode): boolean {
  // Both 'edit' and 'view' share links support dropping and replying to 3D spatial review pins.
  return true;
}

export function loadSpatialReviewPins(roomOrDocKey: string): SpatialReviewPin[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PINS_STORAGE_PREFIX + normalizeKey(roomOrDocKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SpatialReviewPin[]) : [];
  } catch {
    return [];
  }
}

export function saveSpatialReviewPins(
  roomOrDocKey: string,
  pins: readonly SpatialReviewPin[],
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      PINS_STORAGE_PREFIX + normalizeKey(roomOrDocKey),
      JSON.stringify(pins),
    );
  } catch {
    // ignore storage errors
  }
}
