import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { BarocadGearInstanceSpec, BarocadMateSpec } from '../barocadCompiler';
import { buildMateBodyTransforms } from '../barocadRuntimeWiring';

export type BuildPhysicsMode = 'idle' | 'gravity' | 'push';

/** Standard gravitational acceleration in mm/s² (9.81 m/s²). */
const GRAVITY_MM_S2 = 9810;
/** Initial drop elevation above the model's resting base plane (mm). */
const INITIAL_DROP_HEIGHT_MM = 36;
/** Coefficient of restitution for rigid tabletop impact bounces. */
const DROP_RESTITUTION = 0.28;
/**
 * Presentation time-dilation factor mapping millimeter-scale free-fall (~0.147 s physical)
 * onto ~0.85 s (<= 0.9 s) at 60fps so both damped bounces render smoothly.
 */
const GRAVITY_PRESENTATION_DILATION = 5.8;

/** First impact physical time t1 = sqrt(2 * h0 / g). */
const T_IMPACT_1 = Math.sqrt((2 * INITIAL_DROP_HEIGHT_MM) / GRAVITY_MM_S2);
const V_IMPACT_1 = GRAVITY_MM_S2 * T_IMPACT_1;
const U_BOUNCE_1 = DROP_RESTITUTION * V_IMPACT_1;
const DT_BOUNCE_1 = (2 * U_BOUNCE_1) / GRAVITY_MM_S2;
const U_BOUNCE_2 = DROP_RESTITUTION * U_BOUNCE_1;
const DT_BOUNCE_2 = (2 * U_BOUNCE_2) / GRAVITY_MM_S2;
const T_BOUNCE_1_END = T_IMPACT_1 + DT_BOUNCE_1;
const T_BOUNCE_2_END = T_BOUNCE_1_END + DT_BOUNCE_2;

/** Minimum/maximum/default lateral push load on the Try It payload slider (kg). */
const MIN_PUSH_LOAD_KG = 0.5;
const MAX_PUSH_LOAD_KG = 10.0;
const DEFAULT_PUSH_LOAD_KG = 1.5;

/**
 * Dynamic lateral push impulse-to-overturning resistance factor so desktop CAD parts
 * (tall slender vases vs wide aluminum stands) span the 0.5..10 kg slider realistically.
 */
const DYNAMIC_TIPPING_IMPULSE_SCALE = 12;

/** Damped rocking harmonic parameters: theta(t) = peak * norm * exp(-4.2 t) * sin(11 t). */
const ROCK_DAMPING = 4.2;
const ROCK_OMEGA = 11;
const ROCK_FIRST_PEAK_T = Math.atan(ROCK_OMEGA / ROCK_DAMPING) / ROCK_OMEGA;
const ROCK_PEAK_NORMALIZER =
  1 / (Math.exp(-ROCK_DAMPING * ROCK_FIRST_PEAK_T) * Math.sin(ROCK_OMEGA * ROCK_FIRST_PEAK_T));
const ROCK_SETTLE_DURATION_SEC = 1.35;

/** Tip-over target rest angle (deg) and rotational topple duration (sec). */
const TIP_OVER_REST_ANGLE_DEG = 85;
const TOPPLE_DURATION_SEC = 0.78;

export interface BuildPhysicsAssemblyMetrics {
  readonly hasBodies: boolean;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly spanX: number;
  readonly spanY: number;
  readonly spanZ: number;
  readonly footprintSpanMm: number;
  readonly footprintHalfSpanMm: number;
  readonly comZMm: number;
  readonly massGrams: number;
  readonly massKg: number;
  readonly baseMarginPct: number;
  readonly rightPivotEdge: readonly [number, number, number];
  readonly leftPivotEdge: readonly [number, number, number];
}

export interface BuildPushTippingAssessment {
  readonly pushLoadKg: number;
  readonly forceN: number;
  readonly criticalKg: number;
  readonly willTip: boolean;
  readonly peakTiltDeg: number;
  readonly comZMm: number;
  readonly footprintSpanMm: number;
  readonly massGrams: number;
  readonly baseMarginPct: number;
}

export interface BuildGravityDropSample {
  readonly dzMm: number;
  readonly phase: 'falling' | 'bounce-1' | 'bounce-2' | 'settled';
  readonly done: boolean;
  readonly transform: Float64Array | null;
}

export interface BuildLateralPushSample {
  readonly thetaDeg: number;
  readonly willTip: boolean;
  readonly tipped: boolean;
  readonly done: boolean;
  readonly pivotEdge: readonly [number, number, number];
  readonly transform: Float64Array | null;
}

function makeTranslationMat4(tx: number, ty: number, tz: number): Float64Array {
  return new Float64Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1,
  ]);
}

function makeRotationAroundYMat4(
  angleDeg: number,
  pivot: readonly [number, number, number],
): Float64Array {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const [px, py, pz] = pivot;

  const r00 = c;
  const r02 = s;
  const r20 = -s;
  const r22 = c;

  const tx = px - (r00 * px + r02 * pz);
  const ty = py - py;
  const tz = pz - (r20 * px + r22 * pz);

  return new Float64Array([
    r00, 0, r20, 0,
    0, 1, 0, 0,
    r02, 0, r22, 0,
    tx, ty, tz, 1,
  ]);
}

function multiplyMat4(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0]
        + a[1 * 4 + row] * b[col * 4 + 1]
        + a[2 * 4 + row] * b[col * 4 + 2]
        + a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

/** Clamps user push payload to [0.5, 10.0] kg with 0.1 kg precision. */
export function clampPushLoadKg(rawKg: number): number {
  if (!Number.isFinite(rawKg)) return DEFAULT_PUSH_LOAD_KG;
  const clamped = Math.max(MIN_PUSH_LOAD_KG, Math.min(MAX_PUSH_LOAD_KG, rawKg));
  return Math.round(clamped * 10) / 10;
}

/** Extracts B-Rep world footprint bounds, base pivot edges, CoM elevation, and mass metrics. */
export function computePhysicsAssemblyMetrics(
  bodies: readonly BodyResult[],
): BuildPhysicsAssemblyMetrics {
  const solids = bodies.filter(b => b.role !== 'infill' && !b.band && b.mesh.indices.length > 0);
  if (solids.length === 0) {
    return {
      hasBodies: false,
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      centerX: 0,
      centerY: 0,
      spanX: 0,
      spanY: 0,
      spanZ: 0,
      footprintSpanMm: 0,
      footprintHalfSpanMm: 0,
      comZMm: 0,
      massGrams: 0,
      massKg: 0,
      baseMarginPct: 0,
      rightPivotEdge: [0, 0, 0],
      leftPivotEdge: [0, 0, 0],
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let totalVolMm3 = 0;

  for (const b of solids) {
    const { min, max } = b.mesh.bounds;
    minX = Math.min(minX, min[0]);
    minY = Math.min(minY, min[1]);
    minZ = Math.min(minZ, min[2]);
    maxX = Math.max(maxX, max[0]);
    maxY = Math.max(maxY, max[1]);
    maxZ = Math.max(maxZ, max[2]);
    const vol =
      typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0
        ? b.volume
        : Math.max(1, (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]) * 0.5);
    totalVolMm3 += vol;
  }

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const spanZ = Math.max(1, maxZ - minZ);
  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const footprintSpanMm = Math.round(Math.min(spanX, spanY) * 10) / 10;
  const footprintHalfSpanMm = footprintSpanMm * 0.5;
  const comZMm = Math.round(spanZ * 0.44 * 10) / 10;
  const massGrams = Math.max(1, Math.round(totalVolMm3 * 0.00124 * 10) / 10);
  const massKg = massGrams / 1000;
  const aspectRatio = Math.min(spanX, spanY) / Math.max(1, spanZ);
  const baseMarginPct = Math.max(8, Math.min(96, Math.round(aspectRatio * 48)));

  return {
    hasBodies: true,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    centerX,
    centerY,
    spanX,
    spanY,
    spanZ,
    footprintSpanMm,
    footprintHalfSpanMm,
    comZMm,
    massGrams,
    massKg,
    baseMarginPct,
    rightPivotEdge: [maxX, centerY, minZ],
    leftPivotEdge: [minX, centerY, minZ],
  };
}

/**
 * Evaluates critical tipping load `criticalKg` from B-Rep mass, footprint half-span, and CoM Z,
 * deciding whether `pushLoadKg` recovers with damped rocking or topples over the base edge.
 */
export function assessLateralPushTipping(
  metrics: BuildPhysicsAssemblyMetrics,
  rawPushLoadKg: number,
): BuildPushTippingAssessment {
  const pushLoadKg = clampPushLoadKg(rawPushLoadKg);
  const forceN = Math.round(pushLoadKg * 9.81 * 10) / 10;
  if (!metrics.hasBodies) {
    return {
      pushLoadKg,
      forceN,
      criticalKg: 0.1,
      willTip: false,
      peakTiltDeg: 0,
      comZMm: 0,
      footprintSpanMm: 0,
      massGrams: 0,
      baseMarginPct: 0,
    };
  }

  const rawCriticalKg =
    metrics.massKg
    * (metrics.footprintHalfSpanMm / Math.max(5, metrics.comZMm))
    * DYNAMIC_TIPPING_IMPULSE_SCALE;
  const criticalKg = Math.round(Math.max(0.1, rawCriticalKg) * 100) / 100;
  const willTip = pushLoadKg >= criticalKg;
  const peakTiltDeg = willTip
    ? TIP_OVER_REST_ANGLE_DEG
    : Math.round(Math.min(18, Math.max(2.5, 18 * (pushLoadKg / criticalKg))) * 10) / 10;

  return {
    pushLoadKg,
    forceN,
    criticalKg,
    willTip,
    peakTiltDeg,
    comZMm: metrics.comZMm,
    footprintSpanMm: metrics.footprintSpanMm,
    massGrams: metrics.massGrams,
    baseMarginPct: metrics.baseMarginPct,
  };
}

/**
 * Samples 60fps rigid-body gravity drop from +36 mm onto `minZ` under g = 9810 mm/s²
 * with e = 0.28 restitution across 2 bounces, settling cleanly to dz = 0 mm within ~0.85 s (<= 0.9 s).
 */
export function sampleGravityDropKinematics(elapsedSec: number): BuildGravityDropSample {
  const clampedElapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const tPhys = clampedElapsed / GRAVITY_PRESENTATION_DILATION;

  if (tPhys < T_IMPACT_1) {
    const dzMm = Math.max(0, INITIAL_DROP_HEIGHT_MM - 0.5 * GRAVITY_MM_S2 * tPhys * tPhys);
    return {
      dzMm,
      phase: 'falling',
      done: false,
      transform: dzMm > 1e-5 ? makeTranslationMat4(0, 0, dzMm) : null,
    };
  }

  if (tPhys < T_BOUNCE_1_END) {
    const tau = tPhys - T_IMPACT_1;
    const dzMm = Math.max(0, U_BOUNCE_1 * tau - 0.5 * GRAVITY_MM_S2 * tau * tau);
    return {
      dzMm,
      phase: 'bounce-1',
      done: false,
      transform: dzMm > 1e-5 ? makeTranslationMat4(0, 0, dzMm) : null,
    };
  }

  if (tPhys < T_BOUNCE_2_END) {
    const tau = tPhys - T_BOUNCE_1_END;
    const dzMm = Math.max(0, U_BOUNCE_2 * tau - 0.5 * GRAVITY_MM_S2 * tau * tau);
    return {
      dzMm,
      phase: 'bounce-2',
      done: false,
      transform: dzMm > 1e-5 ? makeTranslationMat4(0, 0, dzMm) : null,
    };
  }

  return {
    dzMm: 0,
    phase: 'settled',
    done: true,
    transform: null,
  };
}

/**
 * Samples 60fps lateral push response about the base pivot edge `[pivotX, centerY, minZ]`:
 * - `pushLoadKg < criticalKg`: damped rocking `theta(t) = peak * norm * exp(-4.2 t) * sin(11 t)` settling to 0°.
 * - `pushLoadKg >= criticalKg`: smooth gravity-accelerated rotational topple resting at 85°.
 */
export function sampleLateralPushKinematics(
  elapsedSec: number,
  metrics: BuildPhysicsAssemblyMetrics,
  assessment: BuildPushTippingAssessment,
): BuildLateralPushSample {
  const t = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  if (!metrics.hasBodies) {
    return {
      thetaDeg: 0,
      willTip: false,
      tipped: false,
      done: true,
      pivotEdge: metrics.rightPivotEdge,
      transform: null,
    };
  }

  if (!assessment.willTip) {
    if (t >= ROCK_SETTLE_DURATION_SEC) {
      return {
        thetaDeg: 0,
        willTip: false,
        tipped: false,
        done: true,
        pivotEdge: metrics.rightPivotEdge,
        transform: null,
      };
    }

    const thetaDeg =
      assessment.peakTiltDeg
      * ROCK_PEAK_NORMALIZER
      * Math.exp(-ROCK_DAMPING * t)
      * Math.sin(ROCK_OMEGA * t);
    const pivotEdge = thetaDeg >= 0 ? metrics.rightPivotEdge : metrics.leftPivotEdge;
    const transform =
      Math.abs(thetaDeg) > 1e-4 ? makeRotationAroundYMat4(thetaDeg, pivotEdge) : null;

    return {
      thetaDeg,
      willTip: false,
      tipped: false,
      done: false,
      pivotEdge,
      transform,
    };
  }

  // Tip-over trajectory (pushLoadKg >= criticalKg): smooth topple to 85 deg about right base edge
  if (t >= TOPPLE_DURATION_SEC) {
    return {
      thetaDeg: TIP_OVER_REST_ANGLE_DEG,
      willTip: true,
      tipped: true,
      done: true,
      pivotEdge: metrics.rightPivotEdge,
      transform: makeRotationAroundYMat4(TIP_OVER_REST_ANGLE_DEG, metrics.rightPivotEdge),
    };
  }

  const u = t / TOPPLE_DURATION_SEC;
  let thetaDeg: number;
  if (u < 0.82) {
    const s = u / 0.82;
    thetaDeg = TIP_OVER_REST_ANGLE_DEG * (0.25 * s + 0.75 * s * s);
  } else {
    const r = (u - 0.82) / 0.18;
    thetaDeg = TIP_OVER_REST_ANGLE_DEG - 2.2 * Math.sin(Math.PI * r) * (1 - r);
  }

  return {
    thetaDeg,
    willTip: true,
    tipped: u >= 0.82,
    done: false,
    pivotEdge: metrics.rightPivotEdge,
    transform:
      Math.abs(thetaDeg) > 1e-4
        ? makeRotationAroundYMat4(thetaDeg, metrics.rightPivotEdge)
        : null,
  };
}

/**
 * Composes world rigid-body physics transform `M_physics` with articulated mate transforms `M_mate`
 * (`M_world(i) = M_physics * M_mate(i)`) across all bodies so multi-body mechanisms drop, rock, or tip
 * coherently while preserving their active joint angles.
 */
export function composePhysicsAndMateBodyTransforms(
  physicsTransform: Float64Array | null,
  mates: readonly BarocadMateSpec[],
  mateValues: Readonly<Record<string, number>>,
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  gearHints?: readonly BarocadGearInstanceSpec[],
): Map<number, Float64Array> | null {
  const mateTransforms = buildMateBodyTransforms(mates, mateValues, bodies, doc, gearHints);
  if (!physicsTransform) {
    return mateTransforms;
  }
  if (bodies.length === 0) {
    return null;
  }

  const combined = new Map<number, Float64Array>();
  for (let i = 0; i < bodies.length; i++) {
    const mateMat = mateTransforms?.get(i);
    combined.set(i, mateMat ? multiplyMat4(physicsTransform, mateMat) : physicsTransform);
  }
  return combined;
}
