export type MoldActionId =
  | 'draft-analysis'
  | 'parting-line'
  | 'core-cavity'
  | 'undercut-check';

export interface MoldSelectionContext {
  selectedBodyCount: number;
  selectedFaceCount: number;
  hasPullDirection: boolean;
  isSolidBody: boolean;
}

export interface MoldActionStatus {
  id: MoldActionId;
  enabled: boolean;
  reasonKey: string | null;
}

export function evaluateMoldToolAvailability(
  ctx: MoldSelectionContext,
): MoldActionStatus[] {
  const noBody = ctx.selectedBodyCount <= 0;
  const nonSolid = !noBody && !ctx.isSolidBody;
  const missingPull = !ctx.hasPullDirection;

  const baseReason = noBody
    ? 'mold.reason.selectBody'
    : nonSolid
      ? 'mold.reason.requiresSolid'
      : null;

  return [
    {
      id: 'draft-analysis',
      enabled: baseReason === null && !missingPull,
      reasonKey: baseReason ?? (missingPull ? 'mold.reason.selectPullDirection' : null),
    },
    {
      id: 'parting-line',
      enabled: baseReason === null && ctx.selectedFaceCount > 0,
      reasonKey: baseReason ?? (ctx.selectedFaceCount <= 0 ? 'mold.reason.selectFace' : null),
    },
    {
      id: 'core-cavity',
      enabled: baseReason === null && !missingPull && ctx.selectedFaceCount > 0,
      reasonKey:
        baseReason ??
        (missingPull
          ? 'mold.reason.selectPullDirection'
          : ctx.selectedFaceCount <= 0
            ? 'mold.reason.selectFace'
            : null),
    },
    {
      id: 'undercut-check',
      enabled: baseReason === null && !missingPull,
      reasonKey: baseReason ?? (missingPull ? 'mold.reason.selectPullDirection' : null),
    },
  ];
}
