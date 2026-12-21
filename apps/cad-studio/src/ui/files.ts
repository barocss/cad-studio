import { saveBytesViaTauri } from '../desktop/tauriBridge';

export type SaveFileOutcome = 'saved' | 'cancelled' | 'unconfirmed';

export interface SaveFilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

export interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: SaveFilePickerAcceptType[];
  excludeAcceptAllOption?: boolean;
}

export interface SaveFileWritable {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

export interface SaveFileHandle {
  createWritable(): Promise<SaveFileWritable>;
}

type SavePickerWindow = {
  showSaveFilePicker?(options?: SaveFilePickerOptions): Promise<SaveFileHandle>;
};

const DOWNLOAD_STAGGER_MS = 150;
const BLOB_REVOKE_DELAY_MS = 10_000;
let nextDownloadAt = 0;

function triggerAnchorDownload(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  const parent = document.body;
  if (parent) parent.appendChild(a);
  try {
    a.click();
  } finally {
    if (parent && a.parentNode === parent) parent.removeChild(a);
  }
  setTimeout(() => URL.revokeObjectURL(url), BLOB_REVOKE_DELAY_MS);
}

/**
 * Triggers a browser file download.
 * The first download in a burst runs synchronously to preserve user activation,
 * while rapid back-to-back calls (e.g. `.stl` + `.source.json`) are staggered so
 * Chromium's multi-download throttle does not drop the primary file (#781).
 */
export function downloadBytes(bytes: Uint8Array, name: string, type: string): void {
  const now = Date.now();
  const delay = nextDownloadAt > now ? nextDownloadAt - now : 0;
  nextDownloadAt = Math.max(now, nextDownloadAt) + DOWNLOAD_STAGGER_MS;
  if (delay === 0) {
    triggerAnchorDownload(bytes, name, type);
  } else {
    setTimeout(() => triggerAnchorDownload(bytes, name, type), delay);
  }
}

/** Resets burst pacing state between isolated unit tests. */
export function resetDownloadQueueForTest(): void {
  nextDownloadAt = 0;
}

function sanitizeSuggestedName(name: string): string {
  const cleaned = [...name].map(ch => (ch.charCodeAt(0) < 0x20 || '\\/:*?"<>|'.includes(ch) ? '_' : ch)).join('').trim();
  return cleaned && cleaned !== '.bcad' ? cleaned : 'part.bcad';
}

/**
 * Save bytes using the native File System Access save dialog when available, returning:
 * - `'saved'` only after `writable.close()` succeeds
 * - `'cancelled'` when the user dismisses the native save dialog (`AbortError`)
 * - `'unconfirmed'` when falling back to `<a download>` (unsupported browser or missing/blocked user activation)
 */
export async function saveBytes(
  bytes: Uint8Array,
  name: string,
  type: string,
  pickerOptions?: SaveFilePickerOptions,
): Promise<SaveFileOutcome> {
  const suggestedName = pickerOptions?.suggestedName ?? sanitizeSuggestedName(name);
  const tauriOutcome = await saveBytesViaTauri(bytes, suggestedName);
  if (tauriOutcome !== null) return tauriOutcome;

  const hasCustomWindowPicker = typeof window !== 'undefined' && Object.prototype.hasOwnProperty.call(window, 'showSaveFilePicker');
  const isNativeWebDriverPicker = typeof navigator !== 'undefined' && navigator.webdriver === true && !hasCustomWindowPicker;
  const picker = typeof window !== 'undefined' && !isNativeWebDriverPicker
    ? (window as unknown as SavePickerWindow).showSaveFilePicker
    : undefined;
  if (typeof picker !== 'function') {
    downloadBytes(bytes, name, type);
    return 'unconfirmed';
  }

  const options: SaveFilePickerOptions = pickerOptions ?? {
    suggestedName: sanitizeSuggestedName(name),
    ...(name.toLowerCase().endsWith('.bcad')
      ? {
          types: [
            {
              description: 'BaroCSS CAD Model',
              accept: { [type]: ['.bcad'] },
            },
          ],
        }
      : {}),
  };

  let handle: SaveFileHandle;
  try {
    handle = await picker(options);
  } catch (error) {
    const errorName = (error as { name?: string } | null)?.name;
    if (errorName === 'AbortError') return 'cancelled';
    if (errorName === 'SecurityError' || errorName === 'NotAllowedError') {
      downloadBytes(bytes, name, type);
      return 'unconfirmed';
    }
    throw error;
  }

  const writable = await handle.createWritable();
  const payload = bytes.buffer instanceof ArrayBuffer
    ? (bytes as Uint8Array<ArrayBuffer>)
    : new Uint8Array(bytes);
  let closed = false;
  try {
    await writable.write(payload);
    await writable.close();
    closed = true;
    return 'saved';
  } catch (error) {
    if (!closed) await writable.abort?.().catch(() => {});
    throw error;
  }
}

export { meshToStl } from '@barocss/cad-model/engine';
// (O8: a body whose lumps touch, one STL per lump.)
export { lumpStls } from '@barocss/cad-model/engine';
