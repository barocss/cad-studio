const STUDIO_TITLE_SUFFIX = 'BaroCSS CAD';

/**
 * Formats the browser / native desktop window title with a leading `●` indicator
 * whenever the active document has unsaved edits.
 */
export function formatDocumentWindowTitle(fileName: string, dirty: boolean): string {
  const trimmed = fileName.trim() || 'Untitled';
  return dirty ? `● ${trimmed} — ${STUDIO_TITLE_SUFFIX}` : `${trimmed} — ${STUDIO_TITLE_SUFFIX}`;
}

/**
 * Engages the browser `beforeunload` close guard when `dirty` is true.
 * Sets both `preventDefault()` and `returnValue = ''` for Chromium, WebKit, and WebView compatibility.
 */
export function applyBeforeUnloadDirtyGuard(
  event: Pick<BeforeUnloadEvent, 'preventDefault' | 'returnValue'>,
  dirty: boolean,
): boolean {
  if (!dirty) return false;
  event.preventDefault();
  event.returnValue = '';
  return true;
}
