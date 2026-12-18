export interface FrameMemberRecord {
  readonly id: string;
  readonly profile: string;
  readonly lengthMm: number;
}

export interface FrameBomEntry {
  readonly profile: string;
  readonly quantity: number;
  readonly totalLengthMm: number;
  readonly summaryLabel: string;
}

export interface InlineEditorSlotGuard {
  readonly activeEditorId: string | null;
  readonly allowCanvasDuplicate: false;
}

export function buildFrameBomFromMembers(
  members: readonly FrameMemberRecord[],
): readonly FrameBomEntry[] {
  const buckets = new Map<string, { quantity: number; totalLengthMm: number }>();

  for (const member of members) {
    const key = member.profile.trim();
    const existing = buckets.get(key) ?? { quantity: 0, totalLengthMm: 0 };
    buckets.set(key, {
      quantity: existing.quantity + 1,
      totalLengthMm: existing.totalLengthMm + member.lengthMm,
    });
  }

  return Array.from(buckets.entries()).map(([profile, stats]) => ({
    profile,
    quantity: stats.quantity,
    totalLengthMm: Math.round(stats.totalLengthMm * 100) / 100,
    summaryLabel: `${profile} · ${stats.quantity} pcs`,
  }));
}

export function claimFrameInlineEditorSlot(
  requestedEditorId: string,
): InlineEditorSlotGuard {
  return {
    activeEditorId: requestedEditorId,
    allowCanvasDuplicate: false,
  };
}
