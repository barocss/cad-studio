import { useState } from 'react';

export const REVERSE_WHEEL_ZOOM_KEY = 'studio.reverse-wheel-zoom';
export const parseReverseWheelZoom = (value: string | null): boolean => value === 'on';
export function readWheelZoomPreference(storage: () => Pick<Storage, 'getItem'>) {
  try { return { enabled: parseReverseWheelZoom(storage().getItem(REVERSE_WHEEL_ZOOM_KEY)), persistent: true }; }
  catch { return { enabled: false, persistent: false }; }
}
export function writeWheelZoomPreference(storage: () => Pick<Storage, 'setItem'>, enabled: boolean): boolean {
  try { storage().setItem(REVERSE_WHEEL_ZOOM_KEY, enabled ? 'on' : 'off'); return true; }
  catch { return false; }
}
const browserStorage = () => window.localStorage;
/** Origin-local navigation preference, never part of a document or its history. */
export function useWheelZoomPreference() {
  const [state, setState] = useState(() => readWheelZoomPreference(browserStorage));
  return { ...state, set(enabled: boolean) { setState({ enabled, persistent: writeWheelZoomPreference(browserStorage, enabled) }); } };
}
const WHEEL_DELTA_CLAMP = 240;
const WHEEL_LINE_PX = 24;
const WHEEL_PAGE_PX = 240;
const WHEEL_SPEED_PINCH = 0.011;
const WHEEL_SPEED_SCROLL = 0.0038;
const WHEEL_PRECISION_SCALE = 0.35;

/**
 * Responsive exponential wheel/pinch zoom factor (#128 / #378):
 * - Normalizes `deltaMode` (DOM_DELTA_LINE=1 -> ×24, DOM_DELTA_PAGE=2 -> ×240) and clamps to [-240, 240].
 * - Trackpad pinch (`ctrlKey`) uses `0.011` (~7.3× faster than legacy 0.0015).
 * - Standard mouse wheel / 2-finger scroll uses `0.0038` (~2.5× faster).
 * - `altKey` precision modifier scales speed by `0.35`.
 * - Modified wheel gestures retain non-reversed direction.
 */
export function wheelZoomFactor(
  event: {
    readonly deltaY: number;
    readonly deltaMode?: number;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
    readonly altKey?: boolean;
    readonly shiftKey?: boolean;
  },
  reverse = false,
): number {
  const scaledDelta =
    event.deltaMode === 1
      ? event.deltaY * WHEEL_LINE_PX
      : event.deltaMode === 2
        ? event.deltaY * WHEEL_PAGE_PX
        : event.deltaY;
  const clampedDelta = Math.max(-WHEEL_DELTA_CLAMP, Math.min(WHEEL_DELTA_CLAMP, scaledDelta));
  const baseSpeed = event.ctrlKey ? WHEEL_SPEED_PINCH : WHEEL_SPEED_SCROLL;
  const speed = event.altKey ? baseSpeed * WHEEL_PRECISION_SCALE : baseSpeed;
  const direction = reverse && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey ? -1 : 1;
  return Math.exp(clampedDelta * speed * direction);
}

/** Keep rendering and manufacturing navigation outside this Model/Sketch preference. */
export const modelWheelZoomAvailable = (rendering: boolean, printing: boolean, printPreview: boolean, camPreview: boolean): boolean => !rendering && !printing && !printPreview && !camPreview;
