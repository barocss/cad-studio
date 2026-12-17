export interface SketchToolEntry {
  id: 'ellipse';
  shortcut: 'I';
  menuGroup: 'shapes';
  labelKey: 'sketch.tool.ellipse';
  searchKeywords: readonly string[];
}

export const ELLIPSE_TOOL_ENTRY: SketchToolEntry = {
  id: 'ellipse',
  shortcut: 'I',
  menuGroup: 'shapes',
  labelKey: 'sketch.tool.ellipse',
  searchKeywords: ['ellipse', 'oval', '타원', '타원 도구'],
};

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
