export interface DuplicateShortcutEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  selectedBodyIds: readonly string[];
}

export type DuplicateShortcutAction =
  | { command: 'duplicate-body'; bodyIds: string[] }
  | { command: 'none' };

export function resolveDuplicateShortcut(
  event: DuplicateShortcutEvent,
): DuplicateShortcutAction {
  const isDuplicateCombo =
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.trim().toLowerCase() === 'd';

  if (!isDuplicateCombo) {
    return { command: 'none' };
  }

  const bodyIds = Array.from(
    new Set(event.selectedBodyIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  );
  if (bodyIds.length === 0) {
    return { command: 'none' };
  }

  return { command: 'duplicate-body', bodyIds };
}
