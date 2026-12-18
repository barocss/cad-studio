import type { DisplayFace, Vec3 } from '@barocss/cad-model/engine';
import { formatLocalizedMateTriadTooltip } from '../i18n/sketchFeatureUxI18n';
import { loadStudioLocale, type StudioLocale } from '../i18n/studioI18n';

export type MateConnectorKind = 'planar' | 'cylindrical' | 'circular-rim';

export interface MateConnectorTriad {
  readonly origin: Vec3;
  readonly xAxis: Vec3;
  readonly yAxis: Vec3;
  readonly zAxis: Vec3;
  readonly kind: MateConnectorKind;
  readonly faceName: string;
  readonly flipped: boolean;
  readonly quarterTurns: 0 | 1 | 2 | 3;
}

export interface MateTriadOrientation {
  readonly flipped: boolean;
  readonly quarterTurns: 0 | 1 | 2 | 3;
}

export const DEFAULT_MATE_TRIAD_ORIENTATION: MateTriadOrientation = Object.freeze({
  flipped: false,
  quarterTurns: 0,
});

function normalize3(v: readonly [number, number, number]): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len <= 1e-12) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function orthonormalBasisFromZ(zRaw: readonly [number, number, number]): { xAxis: Vec3; yAxis: Vec3; zAxis: Vec3 } {
  const zAxis = normalize3(zRaw);
  // Pick a deterministic reference axis least parallel to zAxis
  const ref: Vec3 = Math.abs(zAxis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const xAxis = normalize3(cross3(ref, zAxis));
  const yAxis = normalize3(cross3(zAxis, xAxis));
  return { xAxis, yAxis, zAxis };
}

/**
 * Extracts a standard Mate Connector Triad (origin + right-handed XYZ axes) from a hovered
 * B-Rep display face (planar centroid + face normal, or cylindrical bore/shaft axis).
 */
export function buildMateConnectorTriadFromFace(
  face: DisplayFace,
  orientation: MateTriadOrientation = DEFAULT_MATE_TRIAD_ORIENTATION,
): MateConnectorTriad | null {
  if (!face.centroid || !face.normal) return null;
  const origin: Vec3 = [face.centroid[0], face.centroid[1], face.centroid[2]];
  const normal: Vec3 = [face.normal[0], face.normal[1], face.normal[2]];
  const kind: MateConnectorKind = face.kind === 'curved' && typeof face.radius === 'number' ? 'cylindrical' : 'planar';

  const base = orthonormalBasisFromZ(normal);
  let triad: MateConnectorTriad = {
    origin,
    xAxis: base.xAxis,
    yAxis: base.yAxis,
    zAxis: base.zAxis,
    kind,
    faceName: face.name ?? 'Face',
    flipped: false,
    quarterTurns: 0,
  };
  if (orientation.flipped) triad = flipMateConnectorTriad(triad);
  for (let i = 0; i < orientation.quarterTurns; i++) {
    triad = rotateMateConnectorTriad90(triad);
  }
  return triad;
}

const cleanZero = (n: number): number => (n === 0 ? 0 : n);

/** Flip Z-axis (`F` hotkey) while preserving a right-handed orthonormal frame (`y -> -y, z -> -z`). */
export function flipMateConnectorTriad(triad: MateConnectorTriad): MateConnectorTriad {
  return {
    ...triad,
    yAxis: [cleanZero(-triad.yAxis[0]), cleanZero(-triad.yAxis[1]), cleanZero(-triad.yAxis[2])],
    zAxis: [cleanZero(-triad.zAxis[0]), cleanZero(-triad.zAxis[1]), cleanZero(-triad.zAxis[2])],
    flipped: !triad.flipped,
  };
}

/** Rotate Mate Connector +90° about its Z-axis (`Q` hotkey: `x' = y, y' = -x`). */
export function rotateMateConnectorTriad90(triad: MateConnectorTriad): MateConnectorTriad {
  const nextTurns = ((triad.quarterTurns + 1) % 4) as 0 | 1 | 2 | 3;
  return {
    ...triad,
    xAxis: triad.yAxis,
    yAxis: [cleanZero(-triad.xAxis[0]), cleanZero(-triad.xAxis[1]), cleanZero(-triad.xAxis[2])],
    quarterTurns: nextTurns,
  };
}

/** Formats the localized mate connector triad tooltip (`Mate · Top Face · F Flip Z · Q 90°`). */
export function formatMateConnectorTriadTooltip(
  triad: Pick<MateConnectorTriad, 'faceName'>,
  locale: StudioLocale = loadStudioLocale(),
): string {
  return formatLocalizedMateTriadTooltip(triad.faceName, locale);
}
