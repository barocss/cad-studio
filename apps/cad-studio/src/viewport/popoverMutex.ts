export type StatusPopoverId = 'display' | 'section' | 'snap-units' | null;

export function toggleExclusiveStatusPopover(
  currentOpen: StatusPopoverId,
  requested: Exclude<StatusPopoverId, null>,
): StatusPopoverId {
  return currentOpen === requested ? null : requested;
}
