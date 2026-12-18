export interface SketchToolEntry {
  id: 'ellipse';
  shortcut: 'I';
  shortcutCode: 'KeyI';
  menuGroup: 'shapes';
  labelKey: 'sketch.shape.ellipse';
  searchKeywords: readonly string[];
}

export interface ShortcutKeyboardEventLike {
  code?: string;
  key?: string;
  isComposing?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export const ELLIPSE_TOOL_ENTRY: SketchToolEntry = {
  id: 'ellipse',
  shortcut: 'I',
  shortcutCode: 'KeyI',
  menuGroup: 'shapes',
  labelKey: 'sketch.shape.ellipse',
  searchKeywords: ['ellipse', 'oval', '타원', '타원 도구'],
};

/**
 * Resolves the Ellipse sketch tool shortcut using IME-safe `event.code` (`KeyI`).
 * Ignores active IME composition and modified chords.
 */
export function resolveSketchToolByKeyboardEvent(
  event: ShortcutKeyboardEventLike,
): 'ellipse' | null {
  if (event.isComposing) return null;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  if (event.code) {
    return event.code === ELLIPSE_TOOL_ENTRY.shortcutCode
      ? ELLIPSE_TOOL_ENTRY.id
      : null;
  }
  return event.key ? resolveSketchToolByShortcut(event.key) : null;
}

export function resolveSketchToolByShortcut(
  key: string,
): 'ellipse' | null {
  if (key.trim().toUpperCase() === ELLIPSE_TOOL_ENTRY.shortcut) {
    return ELLIPSE_TOOL_ENTRY.id;
  }
  return null;
}

export function matchesEllipseCommandQuery(query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return false;
  return ELLIPSE_TOOL_ENTRY.searchKeywords.some((kw) =>
    kw.toLowerCase().includes(normalized),
  );
}
