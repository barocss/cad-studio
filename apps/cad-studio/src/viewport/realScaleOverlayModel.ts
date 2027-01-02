export type RealScaleReferencePreset = 'credit-card' | 'ruler' | 'aa-battery';
export type RealScaleReferenceId = 'none' | RealScaleReferencePreset;

export interface RealScaleCameraLike {
  readonly distance: number;
  readonly fovY: number;
  readonly ortho: boolean;
}

export interface RealScaleSilhouetteSpec {
  readonly id: RealScaleReferencePreset;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly cornerRadiusMm?: number;
  readonly tickStepMm?: number;
}

export interface RealScaleSilhouetteMetrics extends RealScaleSilhouetteSpec {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fitsViewport: boolean;
  readonly tooSmall: boolean;
}

export interface RealScaleOverlayMetrics {
  readonly projection: 'ortho' | 'perspective';
  readonly pixelsPerMm: number;
  readonly mmPerPixel: number;
  readonly targetDepthMm: number;
  readonly scale100MmPx: number;
  readonly barMm: number;
  readonly barPx: number;
  readonly isDefault100Mm: boolean;
  readonly tickCount: number;
  readonly minorTickMm: number;
  readonly silhouettes: Readonly<Record<RealScaleReferencePreset, RealScaleSilhouetteMetrics>>;
}

const MIN_BAR_PX = 48;
const MAX_BAR_PX = 360;
const DEFAULT_BAR_MM = 100;
const ZOOM_IN_STEPS_MM = [50, 10, 5, 2, 1] as const;
const ZOOM_OUT_STEPS_MM = [200, 500, 1000, 2000, 5000] as const;

export const REAL_SCALE_REFERENCE_PRESETS: readonly RealScaleSilhouetteSpec[] = Object.freeze([
  Object.freeze({
    id: 'credit-card',
    widthMm: 85.6,
    heightMm: 53.98,
    cornerRadiusMm: 3.18,
  }),
  Object.freeze({
    id: 'ruler',
    widthMm: 150,
    heightMm: 30,
    tickStepMm: 10,
  }),
  Object.freeze({
    id: 'aa-battery',
    widthMm: 50.5,
    heightMm: 14.5,
  }),
]);

const BOUNDARY_EPS_PX = 1e-6;

function chooseScaleBarMm(pixelsPerMm: number, maxBarPx: number): number {
  const defaultPx = DEFAULT_BAR_MM * pixelsPerMm;
  if (defaultPx >= MIN_BAR_PX - BOUNDARY_EPS_PX && defaultPx <= maxBarPx + BOUNDARY_EPS_PX) {
    return DEFAULT_BAR_MM;
  }
  if (defaultPx > maxBarPx + BOUNDARY_EPS_PX) {
    for (const step of ZOOM_IN_STEPS_MM) {
      if (step * pixelsPerMm <= maxBarPx + BOUNDARY_EPS_PX) return step;
    }
    return ZOOM_IN_STEPS_MM[ZOOM_IN_STEPS_MM.length - 1];
  }
  for (const step of ZOOM_OUT_STEPS_MM) {
    if (step * pixelsPerMm >= MIN_BAR_PX - BOUNDARY_EPS_PX) return step;
  }
  return ZOOM_OUT_STEPS_MM[ZOOM_OUT_STEPS_MM.length - 1];
}

function chooseTickCount(barMm: number, barPx: number): number {
  if (barMm === 100 || barMm === 10 || barMm === 1000 || barMm === 1) {
    return barPx >= 80 ? 10 : 5;
  }
  if (barMm === 50 || barMm === 500 || barMm === 5 || barMm === 5000) {
    return 5;
  }
  return 4;
}

/**
 * Computes exact screen-space pixels-per-mm at the camera target depth for both
 * orthographic and perspective (`fovY`) projections, plus adaptive scale bar metrics
 * and physical reference silhouette pixel sizes.
 */
export function computeRealScaleOverlayMetrics(
  camera: RealScaleCameraLike,
  viewportWidthPx: number,
  viewportHeightPx: number,
): RealScaleOverlayMetrics | null {
  if (
    !camera
    || !Number.isFinite(camera.distance)
    || camera.distance <= 0
    || !Number.isFinite(camera.fovY)
    || camera.fovY <= 0
    || camera.fovY >= Math.PI
    || !Number.isFinite(viewportWidthPx)
    || viewportWidthPx <= 0
    || !Number.isFinite(viewportHeightPx)
    || viewportHeightPx <= 0
  ) {
    return null;
  }

  const tanHalfFov = Math.tan(camera.fovY / 2);
  if (!Number.isFinite(tanHalfFov) || tanHalfFov <= 0) {
    return null;
  }

  // In OrbitCamera, both orthographic half-height and perspective half-height at target depth
  // equal `distance * tan(fovY / 2)` (see OrbitCamera.projection() and OrbitCamera.pan()).
  const halfHeightMm = camera.distance * tanHalfFov;
  const visibleHeightMm = 2 * halfHeightMm;
  const pixelsPerMm = viewportHeightPx / visibleHeightMm;
  if (!Number.isFinite(pixelsPerMm) || pixelsPerMm <= 0) {
    return null;
  }

  const maxBarPx = Math.min(MAX_BAR_PX, Math.max(96, viewportWidthPx * 0.42));
  const barMm = chooseScaleBarMm(pixelsPerMm, maxBarPx);
  const barPx = barMm * pixelsPerMm;
  const tickCount = chooseTickCount(barMm, barPx);
  const maxSilhouetteW = viewportWidthPx * 0.72;
  const maxSilhouetteH = viewportHeightPx * 0.62;

  const silhouettes = {} as Record<RealScaleReferencePreset, RealScaleSilhouetteMetrics>;
  for (const preset of REAL_SCALE_REFERENCE_PRESETS) {
    const widthPx = preset.widthMm * pixelsPerMm;
    const heightPx = preset.heightMm * pixelsPerMm;
    silhouettes[preset.id] = {
      ...preset,
      widthPx,
      heightPx,
      fitsViewport: widthPx <= maxSilhouetteW && heightPx <= maxSilhouetteH,
      tooSmall: widthPx < 16 || heightPx < 6,
    };
  }

  return {
    projection: camera.ortho ? 'ortho' : 'perspective',
    pixelsPerMm,
    mmPerPixel: 1 / pixelsPerMm,
    targetDepthMm: camera.distance,
    scale100MmPx: DEFAULT_BAR_MM * pixelsPerMm,
    barMm,
    barPx,
    isDefault100Mm: barMm === DEFAULT_BAR_MM,
    tickCount,
    minorTickMm: barMm / tickCount,
    silhouettes,
  };
}
