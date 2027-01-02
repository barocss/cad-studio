import type { Appearance, AppearanceFinish, Hex } from '@barocss/cad-model/doc';

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const DEFAULT_COLOR: Hex = '#ffffff';
const DEFAULT_METALLIC = 0;
const DEFAULT_ROUGHNESS = 0.62;
const DEFAULT_OPACITY = 1;
const DEFAULT_TRANSMISSION = 0;
const DEFAULT_IOR = 1.5;
const DEFAULT_CLEARCOAT = 0;
const DEFAULT_FILM = 0;
const DEFAULT_CUTOUT = 0;
const DIELECTRIC_METALLIC_THRESHOLD = 0.25;

export interface UnifiedMaterialInput {
  readonly color?: string | null;
  readonly metallic?: number | null;
  readonly roughness?: number | null;
  readonly opacity?: number | null;
  readonly transmission?: number | null;
  readonly ior?: number | null;
  readonly clearcoat?: number | null;
  readonly film?: number | null;
  readonly cutout?: number | null;
  readonly twoSided?: boolean;
  readonly finish?: AppearanceFinish | null;
  readonly shader?: string;
  readonly texture?: Appearance['texture'];
}

export interface UnifiedMaterial {
  readonly color: Hex;
  readonly metallic: number;
  readonly roughness: number;
  readonly opacity: number;
  readonly transmission: number;
  readonly ior: number;
  readonly clearcoat: number;
  readonly film: number;
  readonly cutout: number;
  readonly twoSided: boolean;
  readonly finish: AppearanceFinish | null;
  readonly shader?: string;
  readonly texture?: Appearance['texture'];
}

export interface SceneBodyMeshLike {
  readonly positions?: ArrayLike<number> | null;
  readonly normals?: ArrayLike<number> | null;
  readonly indices?: ArrayLike<number> | null;
}

export type SceneBodyMaterialErrorCode =
  | 'INVALID_MATERIAL_SCALAR'
  | 'INVALID_MATERIAL_COLOR'
  | 'EMPTY_MESH'
  | 'NON_FINITE_POSITIONS'
  | 'OUT_OF_RANGE_INDICES';

export type SceneBodyMaterialValidationResult =
  | { readonly ok: true; readonly material: UnifiedMaterial }
  | {
      readonly ok: false;
      readonly bodyId: string;
      readonly code: SceneBodyMaterialErrorCode;
      readonly reason: string;
    };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sanitizeFinite(value: number | null | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return clamp(value, min, max);
}

function sanitizeColor(color: string | null | undefined): Hex {
  if (typeof color !== 'string') return DEFAULT_COLOR;
  const trimmed = color.trim();
  return HEX_COLOR_RE.test(trimmed) ? (trimmed as Hex) : DEFAULT_COLOR;
}

function sanitizeFinish(finish: AppearanceFinish | null | undefined): AppearanceFinish | null {
  if (!finish) return null;
  const scale = typeof finish.scale === 'number' && Number.isFinite(finish.scale) && finish.scale > 0
    ? finish.scale
    : 0.5;
  const strength = sanitizeFinite(finish.strength, 0.5, 0, 1);
  const axis = finish.axis
    && finish.axis.length === 3
    && Number.isFinite(finish.axis[0])
    && Number.isFinite(finish.axis[1])
    && Number.isFinite(finish.axis[2])
    ? ([finish.axis[0], finish.axis[1], finish.axis[2]] as [number, number, number])
    : undefined;
  return {
    kind: finish.kind,
    scale,
    strength,
    ...(axis ? { axis } : {}),
    ...(finish.brushDir ? { brushDir: finish.brushDir } : {}),
    ...(finish.mapping ? { mapping: finish.mapping } : {}),
  };
}

/**
 * Single source of truth normalizing PBR material appearance across Preview, CPU, and WebGPU
 * raster/path-trace renderers.
 *
 * - Clamps all scalar channels and sanitizes non-finite values.
 * - Bidirectionally reconciles `opacity` <-> `transmission` for dielectrics (`metallic < 0.25`):
 *   - If `transmission > 0.05` and `opacity` is omitted or `>= 0.99`, derives translucent realtime
 *     `opacity = clamp(1 - transmission * 0.72, 0.18, 0.88)`.
 *   - If `opacity < 0.95` and `transmission` is omitted or `<= 0`, derives consistent physical
 *     `transmission = clamp((1 - opacity) * 0.85, 0, 0.95)`.
 */
export function normalizeUnifiedMaterial(
  look: Appearance | UnifiedMaterialInput | null | undefined,
): UnifiedMaterial {
  const color = sanitizeColor(look?.color);
  const metallic = sanitizeFinite(look?.metallic, DEFAULT_METALLIC, 0, 1);
  const roughness = sanitizeFinite(look?.roughness, DEFAULT_ROUGHNESS, 0.02, 1);
  const ior = sanitizeFinite(look?.ior, DEFAULT_IOR, 1, 2.5);
  const clearcoat = sanitizeFinite(look?.clearcoat, DEFAULT_CLEARCOAT, 0, 1);
  const film = sanitizeFinite(look?.film, DEFAULT_FILM, 0, 1);
  const cutout = sanitizeFinite(look?.cutout, DEFAULT_CUTOUT, 0, 1);

  const hasOpacity = typeof look?.opacity === 'number' && Number.isFinite(look.opacity);
  const rawOpacity = hasOpacity ? clamp(look!.opacity!, 0.05, 1) : undefined;
  const hasTransmission = typeof look?.transmission === 'number' && Number.isFinite(look.transmission);
  const rawTransmission = hasTransmission ? clamp(look!.transmission!, 0, 1) : undefined;

  const isDielectric = metallic < DIELECTRIC_METALLIC_THRESHOLD;
  let opacity: number;
  let transmission: number;

  if (
    isDielectric
    && rawTransmission !== undefined
    && rawTransmission > 0.05
    && (rawOpacity === undefined || rawOpacity >= 0.99)
  ) {
    opacity = clamp(1 - rawTransmission * 0.72, 0.18, 0.88);
    transmission = rawTransmission;
  } else if (
    isDielectric
    && rawOpacity !== undefined
    && rawOpacity < 0.95
    && (rawTransmission === undefined || rawTransmission <= 0)
  ) {
    opacity = rawOpacity;
    transmission = clamp((1 - rawOpacity) * 0.85, 0, 0.95);
  } else {
    opacity = rawOpacity ?? DEFAULT_OPACITY;
    transmission = rawTransmission ?? DEFAULT_TRANSMISSION;
  }

  return {
    color,
    metallic,
    roughness,
    opacity,
    transmission,
    ior,
    clearcoat,
    film,
    cutout,
    twoSided: Boolean(look?.twoSided),
    finish: sanitizeFinish(look?.finish),
    ...(look?.shader !== undefined ? { shader: look.shader } : {}),
    ...(look?.texture !== undefined ? { texture: look.texture } : {}),
  };
}

const SCALAR_FIELDS = [
  'metallic',
  'roughness',
  'opacity',
  'transmission',
  'ior',
  'clearcoat',
  'film',
  'cutout',
] as const;

/**
 * Validates a scene body's material appearance and mesh buffers before path tracing or GPU upload,
 * returning either `{ ok: true, material }` or a structured failure identifying the exact `bodyId`,
 * `code`, and human-readable `reason`.
 */
export function validateSceneBodyMaterial(
  bodyId: string,
  look: Appearance | UnifiedMaterialInput | null | undefined,
  mesh: SceneBodyMeshLike | null | undefined,
): SceneBodyMaterialValidationResult {
  const id = typeof bodyId === 'string' && bodyId.trim().length > 0 ? bodyId.trim() : '<unknown>';

  if (look !== null && look !== undefined) {
    if (look.color !== undefined && look.color !== null) {
      if (typeof look.color !== 'string' || !HEX_COLOR_RE.test(look.color.trim())) {
        return {
          ok: false,
          bodyId: id,
          code: 'INVALID_MATERIAL_COLOR',
          reason: `Invalid hex color "${String(look.color)}" on body "${id}".`,
        };
      }
    }

    for (const field of SCALAR_FIELDS) {
      const value = look[field];
      if (value !== undefined && value !== null && (typeof value !== 'number' || !Number.isFinite(value))) {
        return {
          ok: false,
          bodyId: id,
          code: 'INVALID_MATERIAL_SCALAR',
          reason: `Non-finite material scalar "${field}" (${String(value)}) on body "${id}".`,
        };
      }
    }

    if (look.finish) {
      if (typeof look.finish.scale !== 'number' || !Number.isFinite(look.finish.scale)) {
        return {
          ok: false,
          bodyId: id,
          code: 'INVALID_MATERIAL_SCALAR',
          reason: `Non-finite material scalar "finish.scale" (${String(look.finish.scale)}) on body "${id}".`,
        };
      }
      if (typeof look.finish.strength !== 'number' || !Number.isFinite(look.finish.strength)) {
        return {
          ok: false,
          bodyId: id,
          code: 'INVALID_MATERIAL_SCALAR',
          reason: `Non-finite material scalar "finish.strength" (${String(look.finish.strength)}) on body "${id}".`,
        };
      }
      if (look.finish.axis) {
        for (let k = 0; k < 3; k++) {
          if (typeof look.finish.axis[k] !== 'number' || !Number.isFinite(look.finish.axis[k])) {
            return {
              ok: false,
              bodyId: id,
              code: 'INVALID_MATERIAL_SCALAR',
              reason: `Non-finite material scalar "finish.axis[${k}]" (${String(look.finish.axis[k])}) on body "${id}".`,
            };
          }
        }
      }
    }
  }

  const positions = mesh?.positions;
  if (!positions || positions.length < 3 || positions.length % 3 !== 0) {
    return {
      ok: false,
      bodyId: id,
      code: 'EMPTY_MESH',
      reason: `Body "${id}" has empty or malformed mesh positions.`,
    };
  }

  for (let i = 0; i < positions.length; i++) {
    const v = positions[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      return {
        ok: false,
        bodyId: id,
        code: 'NON_FINITE_POSITIONS',
        reason: `Body "${id}" contains non-finite vertex coordinate at positions[${i}].`,
      };
    }
  }

  const indices = mesh?.indices;
  if (indices !== undefined && indices !== null) {
    if (indices.length < 3) {
      return {
        ok: false,
        bodyId: id,
        code: 'EMPTY_MESH',
        reason: `Body "${id}" has empty triangle indices.`,
      };
    }
    const vertexCount = positions.length / 3;
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= vertexCount) {
        return {
          ok: false,
          bodyId: id,
          code: 'OUT_OF_RANGE_INDICES',
          reason: `Body "${id}" has out-of-range index ${String(idx)} at indices[${i}] (vertexCount=${vertexCount}).`,
        };
      }
    }
  }

  return {
    ok: true,
    material: normalizeUnifiedMaterial(look),
  };
}

/**
 * Structured scene/material error thrown by path-tracing setup when a specific body fails validation
 * or triggers a path-trace initialization failure.
 */
export class SceneBodyMaterialError extends Error {
  readonly bodyId: string;
  readonly code: SceneBodyMaterialErrorCode | 'PATH_TRACE_FAILED';
  readonly reason: string;

  constructor(bodyId: string, code: SceneBodyMaterialErrorCode | 'PATH_TRACE_FAILED', reason: string) {
    super(`[${code}] bodyId=${bodyId}: ${reason}`);
    this.name = 'SceneBodyMaterialError';
    this.bodyId = bodyId;
    this.code = code;
    this.reason = reason;
  }
}

/**
 * Extracts structured `bodyId`, `code`, and `reason` from a `SceneBodyMaterialError` or generic error.
 */
export function extractBodyErrorInfo(
  error: unknown,
): { readonly bodyId: string | null; readonly code: string | null; readonly reason: string } {
  if (error instanceof SceneBodyMaterialError) {
    return { bodyId: error.bodyId, code: error.code, reason: error.reason };
  }
  if (error && typeof error === 'object') {
    const rec = error as { bodyId?: unknown; code?: unknown; reason?: unknown; message?: unknown };
    if (typeof rec.bodyId === 'string' && rec.bodyId.trim().length > 0) {
      const reason =
        typeof rec.reason === 'string' && rec.reason.trim().length > 0
          ? rec.reason.trim()
          : typeof rec.message === 'string' && rec.message.trim().length > 0
            ? rec.message.trim()
            : '';
      return {
        bodyId: rec.bodyId.trim(),
        code: typeof rec.code === 'string' && rec.code.trim().length > 0 ? rec.code.trim() : null,
        reason,
      };
    }
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = /^(?:\[([A-Z0-9_]+)\]\s*)?bodyId=(\S+?):\s+(.+)$/.exec(message.trim());
  if (match) {
    return {
      code: match[1] ?? null,
      bodyId: match[2] ?? null,
      reason: match[3] ?? message,
    };
  }
  return { bodyId: null, code: null, reason: message };
}
