import { patchValues } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { SketchTextShape } from '@barocss/cad-model/sketch';
import type { Active } from './commandState';
import type { FontFile, FontUpload } from './fontUpload';
import type { ValueStore } from '../state/valueStore';

export const DEFAULT_SKETCH_FONT_NAME = 'ABeeZee-Regular.ttf';
export const CJK_FALLBACK_FONT_NAME = 'NotoSansKR-Regular.ttf';
export const DEFAULT_HUD_TEXT = 'CAD';
export const SKETCH_TEXT_FALLBACK_FONT_FAMILY =
  "'Pretendard', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";

const CJK_OR_KOREAN_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3\u3040-\u30FF\u4E00-\u9FFF]/;

/** Returns true when `text` contains Korean (Hangul) or CJK characters not covered by Latin-only ABeeZee (#1571). */
export function containsCjkOrKorean(text: string): boolean {
  return CJK_OR_KOREAN_RE.test(text);
}

export type DefaultFontLoadResult =
  | { status: 'loaded'; source: SketchTextShape['font'] }
  | { status: 'superseded' | 'unavailable' };

let cachedFontBytes: Promise<ArrayBuffer | null> | null = null;
let cachedCjkFontBytes: Promise<ArrayBuffer | null> | null = null;

function fontAssetUrl(filename: string): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${base.endsWith('/') ? base : `${base}/`}fonts/${filename}`;
}

function defaultFontUrl(): string {
  return fontAssetUrl(DEFAULT_SKETCH_FONT_NAME);
}

function fetchCjkFallbackFontBytes(): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  if (!cachedCjkFontBytes) {
    cachedCjkFontBytes = fetch(fontAssetUrl(CJK_FALLBACK_FONT_NAME))
      .then(res => {
        const ct = res.headers?.get?.('content-type') ?? '';
        if (!res.ok || ct.includes('text/html')) return null;
        return res.arrayBuffer();
      })
      .catch(() => null);
  }
  return cachedCjkFontBytes;
}

/** Attempt to load an optional bundled CJK TrueType font (`/fonts/NotoSansKR-Regular.ttf`) on demand (#1571). */
export async function loadCjkFallbackSketchFont(
  uploader: FontUpload,
  session: object,
): Promise<SketchTextShape['font'] | null> {
  const buffer = await fetchCjkFallbackFontBytes();
  if (!buffer || buffer.byteLength < 1024) return null;
  const bytes = buffer.slice(0);
  const file: FontFile = {
    name: CJK_FALLBACK_FONT_NAME,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes,
  };
  try {
    return await uploader.load(session, file);
  } catch {
    return null;
  }
}

function fetchDefaultFontBytes(): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  if (!cachedFontBytes) {
    cachedFontBytes = fetch(defaultFontUrl())
      .then(res => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
  }
  return cachedFontBytes;
}

/** Return the first authored font descriptor present in the document, if any. */
export function firstDocumentFont(doc: StudioDoc): SketchTextShape['font'] | null {
  for (const node of doc.nodes) {
    if ((node.kind === 'text' || node.kind === 'text-relief') && node.font && typeof node.font === 'object' && 'blob' in node.font) {
      return node.font;
    }
    if (node.kind === 'sketch' && node.texts?.length) return node.texts[0].font;
  }
  return null;
}

/** Load the bundled default TrueType font and distinguish superseded uploads from unavailable assets. */
export async function loadDefaultFontResult(
  uploader: FontUpload,
  session: object,
): Promise<DefaultFontLoadResult> {
  const buffer = await fetchDefaultFontBytes();
  if (!buffer) return { status: 'unavailable' };
  const bytes = buffer.slice(0);
  const file: FontFile = {
    name: DEFAULT_SKETCH_FONT_NAME,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes,
  };
  try {
    const source = await uploader.load(session, file);
    return source ? { status: 'loaded', source } : { status: 'superseded' };
  } catch {
    return { status: 'unavailable' };
  }
}

/** Load the bundled default TrueType font into a FontUpload session so Sketch Text works out of the box. */
export async function loadDefaultSketchFont(
  uploader: FontUpload,
  session: object,
): Promise<SketchTextShape['font'] | null> {
  const result = await loadDefaultFontResult(uploader, session);
  return result.status === 'loaded' ? result.source : null;
}

/**
 * Sync FontUpload ownership with the active command session and auto-load the built-in default font
 * (or an already-loaded document font) whenever a command HUD opens with an empty `font` file field.
 */
export function attachCommandDefaultFont(
  activeStore: ValueStore<Active | null>,
  fontUpload: FontUpload,
  loadFont: (uploader: FontUpload, session: object) => Promise<DefaultFontLoadResult> = loadDefaultFontResult,
): () => void {
  const attempted = new WeakSet<object>();
  const attemptedCjk = new WeakSet<object>();
  const sync = () => {
    const active = activeStore.get();
    fontUpload.sync(active?.ctx ?? null);
    if (!active || active.upload) return;
    const fields = active.cmd.fields?.(active.ctx, active.values) ?? [];
    const fontField = fields.find(field => field.kind === 'file' && field.key === 'font');
    if (!fontField || fontField.kind !== 'file') return;

    // Auto-upgrade from Latin-only ABeeZee to bundled NotoSansKR when user types Korean/CJK in 3D Text Relief (#1849).
    const currentFont = typeof active.values.font === 'string' ? active.values.font.trim() : '';
    const currentText = typeof active.values.text === 'string' ? active.values.text : '';
    if (
      currentFont
      && !attemptedCjk.has(active.ctx)
      && containsCjkOrKorean(currentText)
      && currentFont.includes(DEFAULT_SKETCH_FONT_NAME)
    ) {
      attemptedCjk.add(active.ctx);
      const { cmd, ctx } = active;
      void loadCjkFallbackSketchFont(fontUpload, ctx).then(source => {
        if (!source) return;
        const serialized = JSON.stringify(source);
        activeStore.set(a => {
          if (!a || a.cmd !== cmd || a.ctx !== ctx || a.upload) return a;
          const values = patchValues(a.cmd, a.ctx, a.values, { font: serialized });
          return { ...a, values, upload: undefined, preview: 'busy', error: undefined };
        });
      });
      return;
    }

    if (attempted.has(active.ctx)) return;
    if (currentFont) return;
    attempted.add(active.ctx);

    const { cmd, ctx } = active;
    const docFont = firstDocumentFont(ctx.doc);
    if (docFont) {
      const serialized = JSON.stringify(docFont);
      if (fontField.filename(serialized) !== null) {
        activeStore.set(a => {
          if (!a || a.cmd !== cmd || a.ctx !== ctx || a.upload || String(a.values.font ?? '').trim()) return a;
          const values = patchValues(a.cmd, a.ctx, a.values, { font: serialized });
          return { ...a, values, upload: undefined, preview: 'busy', error: undefined };
        });
        return;
      }
    }

    activeStore.set(a => (
      a && a.cmd === cmd && a.ctx === ctx && !a.upload && !String(a.values.font ?? '').trim()
        ? { ...a, upload: 'busy', preview: 'busy', error: undefined }
        : a
    ));
    void loadFont(fontUpload, ctx).then(result => {
      if (result.status === 'superseded') return;
      if (result.status === 'loaded') {
        const serialized = JSON.stringify(result.source);
        activeStore.set(a => {
          if (!a || a.cmd !== cmd || a.ctx !== ctx || a.upload !== 'busy' || String(a.values.font ?? '').trim()) return a;
          const values = patchValues(a.cmd, a.ctx, a.values, { font: serialized });
          return { ...a, values, upload: undefined, preview: 'busy', error: undefined };
        });
        return;
      }
      activeStore.set(a => {
        if (!a || a.cmd !== cmd || a.ctx !== ctx || a.upload !== 'busy' || String(a.values.font ?? '').trim()) return a;
        return { ...a, values: { ...a.values }, upload: undefined };
      });
    });
  };

  sync();
  const unsubscribe = activeStore.subscribe(sync);
  return () => {
    unsubscribe();
    fontUpload.sync(null);
  };
}
