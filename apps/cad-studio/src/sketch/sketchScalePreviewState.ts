import { useSyncExternalStore } from 'react';
import type { SketchShape } from '@barocss/cad-model/sketch';
import { computeSelectionBounds } from './sketch2dBoundsHitTest';
import type { Bounds2D } from './sketch2dTransformCore';
import { scaleShapesProportionally } from './sketchVectorWaveB';

/**
 * Lightweight reactive bridge between right-panel `SketchTransformPanel` Scale input
 * and the 2D canvas `CanvasVectorNetworkOverlay` so typing a scale factor shows an
 * immediate live dashed preview BEFORE pressing Enter, and selecting Scale (K)
 * auto-scrolls & focuses the Scale input (#1817).
 */
let liveScalePreviewFactor: number | null = null;
let scaleFocusToken = 0;

const previewListeners = new Set<() => void>();
const focusListeners = new Set<() => void>();

function notifyPreviewListeners(): void {
  for (const listener of previewListeners) listener();
}

function notifyFocusListeners(): void {
  for (const listener of focusListeners) listener();
}

/** Publish a live draft scale factor (`> 0` and `!== 1`) or `null` to clear preview. */
export function setLiveSketchScalePreviewFactor(factor: number | null): void {
  const normalized =
    factor !== null && Number.isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 1e-6
      ? Math.max(0.05, Math.min(50, factor))
      : null;
  if (normalized === liveScalePreviewFactor) return;
  liveScalePreviewFactor = normalized;
  notifyPreviewListeners();
}

export function getLiveSketchScalePreviewFactor(): number | null {
  return liveScalePreviewFactor;
}

export function useLiveSketchScalePreviewFactor(): number | null {
  return useSyncExternalStore(
    listener => {
      previewListeners.add(listener);
      return () => previewListeners.delete(listener);
    },
    getLiveSketchScalePreviewFactor,
    () => null,
  );
}

/** Signal `SketchTransformPanel` to scroll the Scale input into view and focus it (#1817). */
export function requestSketchScaleInputFocus(): void {
  scaleFocusToken += 1;
  notifyFocusListeners();
}

export function useSketchScaleFocusToken(): number {
  return useSyncExternalStore(
    listener => {
      focusListeners.add(listener);
      return () => focusListeners.delete(listener);
    },
    () => scaleFocusToken,
    () => 0,
  );
}

export interface SketchScalePreviewResult {
  readonly factor: number;
  readonly shapes: readonly SketchShape[];
  readonly bounds: Bounds2D | null;
}

/** Compute live scaled preview shapes & bounds for the given targets and scale factor without mutating `shapes`. */
export function computeScalePreviewShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  factor: number | null,
): SketchScalePreviewResult | null {
  if (factor === null || !Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) <= 1e-6) {
    return null;
  }
  const targets = selectedIndices.filter(i => i >= 0 && i < shapes.length);
  const resolvedTargets = targets.length > 0 ? targets : shapes.length > 0 ? [shapes.length - 1] : [];
  if (resolvedTargets.length === 0) return null;
  const scaledAll = scaleShapesProportionally(shapes, resolvedTargets, factor);
  const previewShapes = resolvedTargets
    .map(i => scaledAll[i])
    .filter((sh): sh is SketchShape => Boolean(sh));
  if (previewShapes.length === 0) return null;
  const bounds = computeSelectionBounds(scaledAll, resolvedTargets);
  return { factor, shapes: previewShapes, bounds };
}
