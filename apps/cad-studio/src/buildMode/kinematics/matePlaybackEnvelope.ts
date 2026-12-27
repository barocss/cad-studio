// Precomputed O(1) collision envelopes and throttled UI sync helpers for 60fps mate playback.
// Calls `clampMateValuesAgainstCollision` at most twice per model (batched min/max extremes)
// instead of running 3D triangle-mesh collision detection inside every requestAnimationFrame tick.
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type {
  BarocadFlexPipeSpec,
  BarocadGearInstanceSpec,
  BarocadMateSpec,
} from '../barocadCompiler';
import {
  clampMateValuesAgainstCollision,
  type ClampMateValuesResult,
  type MateCollisionClampEntry,
} from './rigidMeshCollider';

export const MATE_PLAYBACK_UI_SYNC_INTERVAL_MS = 66;

export interface MateSafeEnvelope {
  readonly min: number;
  readonly max: number;
  readonly safeMin: number;
  readonly safeMax: number;
  readonly clampedMin: boolean;
  readonly clampedMax: boolean;
}

export type MateSafeEnvelopeMap = Readonly<Record<string, MateSafeEnvelope>>;

const EMPTY_ENVELOPES: MateSafeEnvelopeMap = Object.freeze({});

/**
 * Computes each articulated mate's collision-free travel interval `[safeMin, safeMax]` once
 * per model by probing the batched `max` and `min` limits against `clampFn`.
 */
export function precomputeMateSafeEnvelopes(
  mates: readonly BarocadMateSpec[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  getLimits: (mate: BarocadMateSpec) => readonly [number, number],
  gearHints?: readonly BarocadGearInstanceSpec[],
  flexPipes?: readonly BarocadFlexPipeSpec[],
  clampFn: typeof clampMateValuesAgainstCollision = clampMateValuesAgainstCollision,
): MateSafeEnvelopeMap {
  const articulated = mates.filter(
    m => m.kind === 'revolute' || m.kind === 'slider' || m.kind === 'cylindrical',
  );
  if (articulated.length === 0) return EMPTY_ENVELOPES;

  const maxProbe: Record<string, number> = {};
  const minProbe: Record<string, number> = {};
  const limitsById = new Map<string, readonly [number, number]>();
  let hasMaxProbe = false;
  let hasMinProbe = false;

  for (const mate of articulated) {
    const raw = getLimits(mate);
    const min = Number.isFinite(raw[0]) ? raw[0] : 0;
    const max = Number.isFinite(raw[1]) ? raw[1] : 0;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    limitsById.set(mate.id, [lo, hi]);
    if (Math.abs(hi) > 1e-6) {
      maxProbe[mate.id] = hi;
      hasMaxProbe = true;
    }
    if (Math.abs(lo) > 1e-6) {
      minProbe[mate.id] = lo;
      hasMinProbe = true;
    }
  }

  if (bodies.length < 2 || (!hasMaxProbe && !hasMinProbe)) {
    const trivial: Record<string, MateSafeEnvelope> = {};
    for (const mate of articulated) {
      const [lo, hi] = limitsById.get(mate.id)!;
      trivial[mate.id] = {
        min: lo,
        max: hi,
        safeMin: lo,
        safeMax: hi,
        clampedMin: false,
        clampedMax: false,
      };
    }
    return trivial;
  }

  const maxRes = hasMaxProbe
    ? clampFn(mates, maxProbe, bodies, doc, gearHints, flexPipes)
    : null;
  const minRes = hasMinProbe
    ? clampFn(mates, minProbe, bodies, doc, gearHints, flexPipes)
    : null;

  const envelopes: Record<string, MateSafeEnvelope> = {};
  for (const mate of articulated) {
    const [lo, hi] = limitsById.get(mate.id)!;
    const maxEntry = Math.abs(hi) > 1e-6 ? maxRes?.clampedMates[mate.id] : undefined;
    const minEntry = Math.abs(lo) > 1e-6 ? minRes?.clampedMates[mate.id] : undefined;

    const clampedMax = maxEntry?.collided === true;
    const clampedMin = minEntry?.collided === true;
    let safeMax = maxEntry ? maxEntry.applied : hi;
    let safeMin = minEntry ? minEntry.applied : lo;

    // For same-sign ranges (e.g. [-100, -20] or [20, 100]), keep safe bounds ordered cleanly
    // without forcing a collision barrier that stopped closer to 0 back into the penetrating zone.
    if (safeMin > safeMax) {
      if (lo >= 0) safeMin = safeMax;
      else if (hi <= 0) safeMax = safeMin;
      else {
        const mid = 0.5 * (safeMin + safeMax);
        safeMin = mid;
        safeMax = mid;
      }
    }

    envelopes[mate.id] = {
      min: lo,
      max: hi,
      safeMin,
      safeMax,
      clampedMin,
      clampedMax,
    };
  }
  return envelopes;
}

/**
 * Clamps arbitrary mate values against precomputed safe envelopes in O(articulatedMates.length)
 * with zero per-frame mesh collision queries.
 */
export function applyMateSafeEnvelopes(
  articulatedMates: readonly BarocadMateSpec[],
  requestedValues: Readonly<Record<string, number>>,
  envelopes: MateSafeEnvelopeMap,
): ClampMateValuesResult {
  const effectiveValues: Record<string, number> = { ...requestedValues };
  const clampedMates: Record<string, MateCollisionClampEntry> = {};

  for (const mate of articulatedMates) {
    const raw = requestedValues[mate.id];
    const req = Number.isFinite(raw) ? raw : 0;
    const env = envelopes[mate.id];
    if (!env) {
      effectiveValues[mate.id] = req;
      clampedMates[mate.id] = { requested: req, applied: req, collided: false };
      continue;
    }
    if (req < env.safeMin - 1e-9 || (env.clampedMin && req <= env.safeMin + 1e-6)) {
      effectiveValues[mate.id] = env.safeMin;
      clampedMates[mate.id] = { requested: req, applied: env.safeMin, collided: env.clampedMin };
    } else if (req > env.safeMax + 1e-9 || (env.clampedMax && req >= env.safeMax - 1e-6)) {
      effectiveValues[mate.id] = env.safeMax;
      clampedMates[mate.id] = { requested: req, applied: env.safeMax, collided: env.clampedMax };
    } else {
      effectiveValues[mate.id] = req;
      clampedMates[mate.id] = { requested: req, applied: req, collided: false };
    }
  }
  return { effectiveValues, clampedMates };
}

/** Returns true when enough elapsed time has passed to sync throttled React UI readouts. */
export function shouldSyncPlaybackUi(
  nowMs: number,
  lastSyncMs: number,
  intervalMs: number = MATE_PLAYBACK_UI_SYNC_INTERVAL_MS,
): boolean {
  return nowMs - lastSyncMs >= intervalMs;
}
