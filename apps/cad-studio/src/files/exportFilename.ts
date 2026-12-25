const KNOWN_CAD_EXTENSIONS = /\.(step|stp|stl|3mf|dxf|obj|glb|gltf|svg|pdf|bcad|iges|igs)$/i;

/** OS reserved filename characters across Windows, macOS, and Linux plus ASCII control chars. */
// eslint-disable-next-line no-control-regex
export const EXPORT_FILENAME_RESERVED_CHAR_RE = /[<>:"/\\|?*\x00-\x1f]/;

export type ExportFileStemValidation =
  | { readonly ok: true; readonly stem: string }
  | { readonly ok: false; readonly reason: 'empty' | 'reserved-chars'; readonly invalidChars: string };

/**
 * Validates a user-entered export filename stem before triggering any file export (#1889).
 * Rejects empty/whitespace-only/dot-only names and OS reserved characters (`<>:"/\|?*` + control chars).
 */
export function validateExportFileStem(raw: string | null | undefined): ExportFileStemValidation {
  const value = raw ?? '';
  if (value.trim().length === 0) {
    return { ok: false, reason: 'empty', invalidChars: '' };
  }
  const invalidChars = [...new Set([...value].filter(ch => EXPORT_FILENAME_RESERVED_CHAR_RE.test(ch)))].join('');
  if (invalidChars.length > 0) {
    return { ok: false, reason: 'reserved-chars', invalidChars };
  }
  if (value.replace(/[.\s]+/g, '').length === 0) {
    return { ok: false, reason: 'empty', invalidChars: '' };
  }
  return { ok: true, stem: value.trim() };
}

/**
 * Sanitizes a user-provided export filename stem while preserving Unicode/Korean characters
 * (e.g. `복합솔리드_한글_01`) and stripping filesystem-illegal characters (`\/:*?"<>|`).
 */
export function sanitizeExportFileStem(raw: string | null | undefined, fallback = 'model'): string {
  const input = (raw ?? '').trim().replace(KNOWN_CAD_EXTENSIONS, '');
  const cleaned = [...input]
    .map(ch => {
      const code = ch.charCodeAt(0);
      if (code < 0x20 || code === 0x7f || '\\/:*?"<>|'.includes(ch)) return '_';
      return ch;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return cleaned || fallback;
}

/**
 * Builds a human-friendly, collision-free per-body filename stem for STL exports
 * (e.g. `Untitled-Fillet 1.stl` instead of leaking internal keys like `Untitled-b3.stl`).
 */
export function buildUniqueBodyFileStems(
  names: readonly string[],
  fallbackPrefix = 'Body',
): string[] {
  const counts = new Map<string, number>();
  return names.map((rawName, idx) => {
    const base = sanitizeExportFileStem(rawName, `${fallbackPrefix} ${idx + 1}`);
    const key = base.toLowerCase();
    const seen = counts.get(key) ?? 0;
    counts.set(key, seen + 1);
    return seen === 0 ? base : `${base} (${seen + 1})`;
  });
}
