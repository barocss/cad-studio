import { diffLine } from '@barocss/cad-model/chat/proposals';
import { treeDiff } from '@barocss/cad-model/chat/transactions';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { StudioMessage } from '../chat/transport';
import type { ChatContextAttachment } from '../chat/viewportHandoff';
import { META } from './project';
import type { ProjectStore } from './store';

export type VersionChatRestoreMode = 'restore' | 'branch';
export type VersionChatSavedStatus = 'saved' | 'empty' | 'legacy-missing' | 'save-failed';
export type VersionChatAppliedMode = 'restored-context' | 'branched-fresh' | 'legacy-empty-context';

export interface VersionChatIndexEntry {
  readonly status: 'saved' | 'empty' | 'save-failed';
  readonly turnCount: number;
  readonly messageCount: number;
  readonly attachmentCount: number;
  readonly savedAt: string;
  readonly error?: string;
}

export interface VersionChatContextSnapshot {
  readonly format: 'barocss-version-chat-context-v1';
  readonly versionId: string;
  readonly versionName?: string;
  readonly savedAt: string;
  readonly messages: readonly StudioMessage[];
  readonly turns: readonly string[];
  readonly attachments: readonly ChatContextAttachment[];
  readonly originSessionId?: string;
}

export interface VersionChatCaptureInput {
  readonly messages: readonly StudioMessage[];
  readonly turns: readonly string[];
  readonly attachments: readonly ChatContextAttachment[];
  readonly sessionId?: string;
}

export interface VersionChatRestoreReceipt {
  readonly versionId: string;
  readonly versionLabel: string;
  readonly requestedMode: VersionChatRestoreMode;
  readonly savedStatus: VersionChatSavedStatus;
  readonly snapshot: VersionChatContextSnapshot | null;
}

export interface VersionChatRestoreProvenance {
  readonly versionId: string;
  readonly versionLabel: string;
  readonly chatMode: VersionChatAppliedMode;
  readonly savedStatus: VersionChatSavedStatus;
  readonly discardedTurns: number;
  readonly discardedSummary: string;
  readonly savedSnapshot: VersionChatContextSnapshot | null;
  readonly firstTurnPending: boolean;
}

const MAX_INLINE_FILE_URL_CHARS = 262_144;

export const versionChatIndexPath = (part: string) => `${META}/chat-contexts/${part}.index.json`;
export const versionChatSnapshotPath = (part: string, versionId: string) =>
  `${META}/chat-contexts/${part}/${encodeURIComponent(versionId)}.json`;

export function sanitizeMessagesForVersionSnapshot(
  messages: readonly StudioMessage[],
): readonly StudioMessage[] {
  return messages.map(msg => ({
    ...msg,
    parts: msg.parts.map(part => {
      if (
        part.type === 'file' &&
        'url' in part &&
        typeof part.url === 'string' &&
        part.url.length > MAX_INLINE_FILE_URL_CHARS
      ) {
        return {
          type: 'text' as const,
          text: `[Attachment ${part.filename ?? 'image'} omitted from version sidecar due to size]`,
        };
      }
      return part;
    }),
  }));
}

export function resolveVersionChatStatus(
  versionId: string,
  index?: Readonly<Record<string, VersionChatIndexEntry>> | null,
): VersionChatSavedStatus {
  const entry = index?.[versionId];
  return entry ? entry.status : 'legacy-missing';
}

export async function readVersionChatIndex(
  store: ProjectStore,
  part: string,
): Promise<Record<string, VersionChatIndexEntry>> {
  try {
    const file = await store.read(versionChatIndexPath(part));
    if (!file?.bytes.length) return {};
    const parsed = JSON.parse(new TextDecoder().decode(file.bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, VersionChatIndexEntry> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const rec = v as Record<string, unknown>;
      if (rec.status !== 'saved' && rec.status !== 'empty' && rec.status !== 'save-failed') continue;
      out[k] = {
        status: rec.status,
        turnCount: typeof rec.turnCount === 'number' && Number.isFinite(rec.turnCount) ? rec.turnCount : 0,
        messageCount: typeof rec.messageCount === 'number' && Number.isFinite(rec.messageCount) ? rec.messageCount : 0,
        attachmentCount: typeof rec.attachmentCount === 'number' && Number.isFinite(rec.attachmentCount) ? rec.attachmentCount : 0,
        savedAt: typeof rec.savedAt === 'string' ? rec.savedAt : '',
        ...(typeof rec.error === 'string' && rec.error ? { error: rec.error } : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export async function readVersionChatSnapshot(
  store: ProjectStore,
  part: string,
  versionId: string,
): Promise<VersionChatContextSnapshot | null> {
  try {
    const file = await store.read(versionChatSnapshotPath(part, versionId));
    if (!file?.bytes.length) return null;
    const parsed = JSON.parse(new TextDecoder().decode(file.bytes));
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.format !== 'barocss-version-chat-context-v1' ||
      typeof parsed.versionId !== 'string' ||
      !Array.isArray(parsed.messages) ||
      !Array.isArray(parsed.turns)
    ) {
      return null;
    }
    return {
      format: 'barocss-version-chat-context-v1',
      versionId: parsed.versionId,
      ...(typeof parsed.versionName === 'string' ? { versionName: parsed.versionName } : {}),
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      messages: parsed.messages as readonly StudioMessage[],
      turns: (parsed.turns as unknown[]).filter((t): t is string => typeof t === 'string'),
      attachments: Array.isArray(parsed.attachments)
        ? (parsed.attachments as readonly ChatContextAttachment[])
        : [],
      ...(typeof parsed.originSessionId === 'string' && parsed.originSessionId
        ? { originSessionId: parsed.originSessionId }
        : {}),
    };
  } catch {
    return null;
  }
}

export async function writeVersionChatSnapshot(
  store: ProjectStore,
  part: string,
  versionId: string,
  versionName: string | undefined,
  capture: VersionChatCaptureInput,
  savedAt: string,
  existingIndex?: Readonly<Record<string, VersionChatIndexEntry>>,
): Promise<
  | {
      readonly ok: true;
      readonly snapshot: VersionChatContextSnapshot;
      readonly entry: VersionChatIndexEntry;
      readonly index: Record<string, VersionChatIndexEntry>;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly entry: VersionChatIndexEntry;
      readonly index: Record<string, VersionChatIndexEntry>;
    }
> {
  const baseIndex: Record<string, VersionChatIndexEntry> = {
    ...(existingIndex ?? (await readVersionChatIndex(store, part))),
  };
  try {
    const sanitizedMessages = sanitizeMessagesForVersionSnapshot(capture.messages);
    const snapshot: VersionChatContextSnapshot = {
      format: 'barocss-version-chat-context-v1',
      versionId,
      ...(versionName ? { versionName } : {}),
      savedAt,
      messages: sanitizedMessages,
      turns: [...capture.turns],
      attachments: [...capture.attachments],
      ...(capture.sessionId ? { originSessionId: capture.sessionId } : {}),
    };
    const hasContent =
      snapshot.turns.length > 0 ||
      snapshot.messages.length > 0 ||
      snapshot.attachments.length > 0;
    const entry: VersionChatIndexEntry = {
      status: hasContent ? 'saved' : 'empty',
      turnCount: snapshot.turns.length,
      messageCount: snapshot.messages.length,
      attachmentCount: snapshot.attachments.length,
      savedAt,
    };
    await store.write(
      versionChatSnapshotPath(part, versionId),
      new TextEncoder().encode(JSON.stringify(snapshot, null, 1)),
    );
    const nextIndex = { ...baseIndex, [versionId]: entry };
    await store.write(
      versionChatIndexPath(part),
      new TextEncoder().encode(JSON.stringify(nextIndex, null, 1)),
    );
    return { ok: true, snapshot, entry, index: nextIndex };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const entry: VersionChatIndexEntry = {
      status: 'save-failed',
      turnCount: 0,
      messageCount: 0,
      attachmentCount: 0,
      savedAt,
      error,
    };
    const nextIndex = { ...baseIndex, [versionId]: entry };
    try {
      await store.write(
        versionChatIndexPath(part),
        new TextEncoder().encode(JSON.stringify(nextIndex, null, 1)),
      );
    } catch {
      // Even if index persistence also fails (e.g. quota exceeded), caller retains `nextIndex` in live view + surfaces warning.
    }
    return { ok: false, error, entry, index: nextIndex };
  }
}

export function computeVersionRestoreProvenance(params: {
  readonly receipt: VersionChatRestoreReceipt;
  readonly beforeDoc: StudioDoc;
  readonly restoredDoc: StudioDoc;
  readonly beforeTurnsCount: number;
}): {
  readonly provenance: VersionChatRestoreProvenance;
  readonly nextMessages: readonly StudioMessage[];
  readonly nextTurns: readonly string[];
  readonly nextAttachments: readonly ChatContextAttachment[];
} {
  const { receipt, beforeDoc, restoredDoc, beforeTurnsCount } = params;
  const hasUsableSnapshot =
    (receipt.savedStatus === 'saved' || receipt.savedStatus === 'empty') &&
    receipt.snapshot !== null;

  let chatMode: VersionChatAppliedMode;
  let nextMessages: readonly StudioMessage[];
  let nextTurns: readonly string[];
  let nextAttachments: readonly ChatContextAttachment[];

  if (!hasUsableSnapshot) {
    chatMode = 'legacy-empty-context';
    nextMessages = [];
    nextTurns = [];
    nextAttachments = [];
  } else if (receipt.requestedMode === 'branch') {
    chatMode = 'branched-fresh';
    nextMessages = [];
    nextTurns = [];
    nextAttachments = [];
  } else {
    chatMode = 'restored-context';
    nextMessages = receipt.snapshot!.messages;
    nextTurns = receipt.snapshot!.turns;
    nextAttachments = receipt.snapshot!.attachments;
  }

  let docDiffText = '';
  try {
    docDiffText = diffLine(treeDiff(beforeDoc, restoredDoc)).trim();
  } catch {
    docDiffText = '';
  }
  const discardedSummary = (docDiffText || 'reverted working document state to snapshot').slice(0, 180);
  const targetTurnCount =
    hasUsableSnapshot && receipt.snapshot ? receipt.snapshot.turns.length : 0;
  const discardedTurns = Math.max(0, beforeTurnsCount - targetTurnCount);

  return {
    provenance: {
      versionId: receipt.versionId,
      versionLabel: receipt.versionLabel,
      chatMode,
      savedStatus: receipt.savedStatus,
      discardedTurns,
      discardedSummary,
      savedSnapshot: hasUsableSnapshot ? receipt.snapshot : null,
      firstTurnPending: true,
    },
    nextMessages,
    nextTurns,
    nextAttachments,
  };
}
