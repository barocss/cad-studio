import { studioEnvironment } from '@barocss/gpu/viewer';
import type { RenderSettings, StudioKind } from '@barocss/cad-model/doc';

export type StudioEnvironmentVariant = 'automotive-softbox' | 'neutral-clay' | 'cyclorama';

export interface StudioEnvironmentTextureData {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface SoftboxStripSpec {
  readonly id: 'key-warm' | 'rim-cool' | 'overhead-soft';
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly halfWidthDeg: number;
  readonly halfHeightDeg: number;
  readonly edgeDeg: number;
  readonly brightness: number;
  readonly color: readonly [number, number, number];
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * 3 crisp automotive studio softbox strips arranged around the part's front (-Y, azimuth -90°):
 * 1. Warm-white key strip (front-left)
 * 2. Cool-blue rim strip (back-right silhouette separator)
 * 3. Soft overhead car-bay strip (long reflection ribbon across lofts, fillets, and pipes)
 */
export const AUTOMOTIVE_SOFTBOX_STRIPS: readonly SoftboxStripSpec[] = [
  {
    id: 'key-warm',
    azimuthDeg: -126,
    elevationDeg: 38,
    halfWidthDeg: 30,
    halfHeightDeg: 7.5,
    edgeDeg: 3.2,
    brightness: 1.0,
    color: [1.0, 0.94, 0.84],
  },
  {
    id: 'rim-cool',
    azimuthDeg: 62,
    elevationDeg: 26,
    halfWidthDeg: 38,
    halfHeightDeg: 5.5,
    edgeDeg: 2.8,
    brightness: 0.92,
    color: [0.72, 0.86, 1.0],
  },
  {
    id: 'overhead-soft',
    azimuthDeg: -15,
    elevationDeg: 70,
    halfWidthDeg: 56,
    halfHeightDeg: 8.0,
    edgeDeg: 4.0,
    brightness: 0.88,
    color: [0.95, 0.97, 1.0],
  },
];

interface StripFrame {
  readonly spec: SoftboxStripSpec;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly ux: number;
  readonly uy: number;
  readonly uz: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
}

function buildStripFrame(spec: SoftboxStripSpec): StripFrame {
  const az = spec.azimuthDeg * DEG2RAD;
  const el = spec.elevationDeg * DEG2RAD;
  const cosEl = Math.cos(el);
  const cx = cosEl * Math.cos(az);
  const cy = cosEl * Math.sin(az);
  const cz = Math.sin(el);

  // Horizontal tangent axis U = normalize(worldUp × center) or fallback X at poles.
  let ux = -cy;
  let uy = cx;
  let uz = 0;
  const uLen = Math.hypot(ux, uy);
  if (uLen > 1e-6) {
    ux /= uLen;
    uy /= uLen;
  } else {
    ux = 1;
    uy = 0;
    uz = 0;
  }

  // Elevation tangent axis V = center × U.
  const vx = cy * uz - cz * uy;
  const vy = cz * ux - cx * uz;
  const vz = cx * uy - cy * ux;
  return { spec, cx, cy, cz, ux, uy, uz, vx, vy, vz };
}

const AUTOMOTIVE_STRIP_FRAMES: readonly StripFrame[] = AUTOMOTIVE_SOFTBOX_STRIPS.map(buildStripFrame);

function srgbToLinear(c: number): number {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function encodeSrgbByte(linear: number): number {
  const x = Math.min(1, Math.max(0, linear));
  const s = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(255 * Math.min(1, Math.max(0, s)));
}

function smoothFalloff(dist: number, edge: number): number {
  if (dist <= 0) return 1;
  if (edge <= 0) return 0;
  const t = Math.min(1, Math.max(0, dist / edge));
  return 1 - t * t * (3 - 2 * t);
}

/** Computes linear Rec.709 relative luminance for `#rgb` or `#rrggbb[aa]`, or `null` if invalid. */
export function hexLinearLuminance(hex: string | undefined): number | null {
  if (typeof hex !== 'string') return null;
  const raw = hex.trim();
  let rHex: string;
  let gHex: string;
  let bHex: string;
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    rHex = raw[1] + raw[1];
    gHex = raw[2] + raw[2];
    bHex = raw[3] + raw[3];
  } else if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(raw)) {
    rHex = raw.slice(1, 3);
    gHex = raw.slice(3, 5);
    bHex = raw.slice(5, 7);
  } else {
    return null;
  }
  const r = srgbToLinear(parseInt(rHex, 16) / 255);
  const g = srgbToLinear(parseInt(gHex, 16) / 255);
  const b = srgbToLinear(parseInt(bHex, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Resolves which procedural studio PBR environment map matches the live `RenderSettings`:
 * - Explicit bright `cyclorama` preserves the seamless white cyclorama backdrop.
 * - Dark-backdrop `cyclorama` (e.g. legacy saved `dark-rim` / `matte-black` docs) upgrades to `automotive-softbox`.
 * - Matte neutral clay (`cad-clay`) keeps the neutral monochrome softbox so clay stays matte and even.
 * - All other `softbox` PBR looks (`dark-rim`, `matte-black`, `studio-white`, `high-contrast-metallic`, etc.)
 *   use the high-contrast automotive softbox studio environment.
 */
export function resolveStudioEnvironmentVariant(
  kind: StudioKind,
  render: Pick<RenderSettings, 'environment' | 'defaultAppearance' | 'appearances'>,
): StudioEnvironmentVariant {
  const topLum = hexLinearLuminance(render.environment.top);
  const bottomLum = hexLinearLuminance(render.environment.bottom);

  if (kind === 'cyclorama') {
    if (topLum !== null && topLum < 0.22) return 'automotive-softbox';
    return 'cyclorama';
  }

  const hasPerBodyOverrides = Object.keys(render.appearances).length > 0;
  const isMatteClay = !hasPerBodyOverrides
    && render.defaultAppearance.metallic <= 0.05
    && render.defaultAppearance.roughness >= 0.65
    && topLum !== null
    && topLum >= 0.5
    && (bottomLum === null || bottomLum >= 0.35);
  if (isMatteClay) return 'neutral-clay';

  return 'automotive-softbox';
}

/**
 * Generates an equirectangular RGBA sRGB environment map (Z up, top row +90°, middle row 0°,
 * column 0 at -180°, azimuth -90° facing the Studio front -Y) matching `@barocss/gpu` `envUv`.
 */
export function buildAutomotiveSoftboxEnvironment(width = 1024): StudioEnvironmentTextureData {
  const safeWidth = Math.max(8, Math.round(Number.isFinite(width) ? width : 1024));
  const height = Math.max(4, Math.floor(safeWidth / 2));
  const data = new Uint8Array(safeWidth * height * 4);

  for (let y = 0; y < height; y++) {
    const elevationDeg = 90 - ((y + 0.5) / height) * 180;
    const elevRad = elevationDeg * DEG2RAD;
    const cosEl = Math.cos(elevRad);
    const sinEl = Math.sin(elevRad);

    // Dark charcoal/slate dome and subtle concrete floor with a deep black-flag horizon band.
    const isUpper = elevationDeg >= 0;
    const rawBase = isUpper
      ? 0.022 + 0.026 * Math.pow(elevationDeg / 90, 0.78)
      : 0.015 + 0.011 * (1 - Math.exp(elevationDeg / 20));
    const horizonDelta = (elevationDeg - 1.5) / 9.5;
    const horizonFactor = 1 - 0.68 * Math.exp(-horizonDelta * horizonDelta);
    const baseLum = rawBase * horizonFactor;

    const baseR = baseLum * (isUpper ? 0.88 : 0.92);
    const baseG = baseLum * (isUpper ? 0.94 : 0.95);
    const baseB = baseLum * (isUpper ? 1.06 : 1.02);

    for (let x = 0; x < safeWidth; x++) {
      const azimuthDeg = ((x + 0.5) / safeWidth) * 360 - 180;
      const azRad = azimuthDeg * DEG2RAD;
      const dx = cosEl * Math.cos(azRad);
      const dy = cosEl * Math.sin(azRad);
      const dz = sinEl;

      let r = baseR;
      let g = baseG;
      let b = baseB;

      // Evaluate each softbox strip in its own 3D tangent-plane frame (no polar wrap distortion).
      for (const frame of AUTOMOTIVE_STRIP_FRAMES) {
        const ahead = dx * frame.cx + dy * frame.cy + dz * frame.cz;
        if (ahead <= 0.01) continue;
        const uDeg = Math.atan2(dx * frame.ux + dy * frame.uy + dz * frame.uz, ahead) * RAD2DEG;
        const vDeg = Math.atan2(dx * frame.vx + dy * frame.vy + dz * frame.vz, ahead) * RAD2DEG;
        const absU = Math.abs(uDeg);
        const absV = Math.abs(vDeg);
        const overU = absU - frame.spec.halfWidthDeg;
        const overV = absV - frame.spec.halfHeightDeg;
        const edgeDist = Math.max(overU, overV, 0);
        const mask = smoothFalloff(edgeDist, frame.spec.edgeDeg);
        if (mask <= 0) continue;

        // Subtle diffuser hot-core falloff from strip center toward its perimeter frame.
        const normU = Math.min(1, absU / Math.max(frame.spec.halfWidthDeg, 1e-3));
        const normV = Math.min(1, absV / Math.max(frame.spec.halfHeightDeg, 1e-3));
        const core = 0.88 + 0.12 * (1 - 0.5 * (normU * normU + normV * normV));
        const intensity = frame.spec.brightness * core * mask;

        const sr = frame.spec.color[0] * intensity + baseR * (1 - mask);
        const sg = frame.spec.color[1] * intensity + baseG * (1 - mask);
        const sb = frame.spec.color[2] * intensity + baseB * (1 - mask);
        if (sr > r) r = sr;
        if (sg > g) g = sg;
        if (sb > b) b = sb;
      }

      const idx = (y * safeWidth + x) * 4;
      data[idx] = encodeSrgbByte(r);
      data[idx + 1] = encodeSrgbByte(g);
      data[idx + 2] = encodeSrgbByte(b);
      data[idx + 3] = 255;
    }
  }

  return { width: safeWidth, height, data };
}

/** Builds the equirectangular RGBA texture bytes for the resolved studio environment variant. */
export function buildStudioEnvironmentTexture(
  variant: StudioEnvironmentVariant,
  width = 1024,
): StudioEnvironmentTextureData {
  if (variant === 'automotive-softbox') return buildAutomotiveSoftboxEnvironment(width);
  if (variant === 'cyclorama') return studioEnvironment('cyclorama', width);
  return studioEnvironment('softbox', width);
}
