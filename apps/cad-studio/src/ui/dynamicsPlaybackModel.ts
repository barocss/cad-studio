import {
  simulateMbdSpringFriction,
  type MbdResolvedSpringIntegrator,
  type MbdSimulationResult,
  type MbdSpringIntegratorKind,
} from '@barocss/cad-cae';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { advanceSimulationTime } from '../viewport/playbackTimeScale';

export interface DynamicsSimulationConfig {
  /** Simulation duration in seconds (default: `1.5`). */
  readonly durationS: number;
  /** Gravity magnitude in m/s² along -Z (default: `9.81`). */
  readonly gravityMPerS2: number;
  /** Joint torque limit threshold in N·m (default: `12`). */
  readonly torqueLimitNm: number;
  /** Contact/spring stiffness in N/m (default: `240`). */
  readonly stiffnessNPerM: number;
  /** Viscous damping in N·s/m (default: `4.5`). */
  readonly dampingNPerMPerS: number;
  /** Coulomb kinetic friction coefficient (default: `0.28`). */
  readonly frictionMu: number;
  /** Time integrator: `'auto'` (default), `'implicit-trbdf2'`, or explicit `'rk4'`. */
  readonly integrator: MbdSpringIntegratorKind;
}

export const DEFAULT_DYNAMICS_CONFIG: DynamicsSimulationConfig = {
  durationS: 1.5,
  gravityMPerS2: 9.81,
  torqueLimitNm: 12,
  stiffnessNPerM: 240,
  dampingNPerMPerS: 4.5,
  frictionMu: 0.28,
  integrator: 'auto',
};

export interface DynamicsBodySummary {
  readonly bodyIndex: number;
  readonly bodyKey: string;
  readonly label: string;
  readonly massKg: number;
  readonly leverArmM: number;
  readonly peakForceN: number;
  readonly peakDisplacementMm: number;
  readonly centerMm: readonly [number, number, number];
}

export interface DynamicsJointSummary {
  readonly id: string;
  readonly label: string;
  readonly bodyIndex: number;
  readonly bodyKey: string;
  readonly torqueLimitNm: number;
  readonly peakTorqueNm: number;
  readonly exceeded: boolean;
}

export interface DynamicsBodyFramePose {
  readonly bodyIndex: number;
  readonly bodyKey: string;
  /** Translation delta in mm `[dx, dy, dz]`. */
  readonly translationMm: readonly [number, number, number];
  /** Hinge/rocking angle in radians around Y through body centroid. */
  readonly angleRad: number;
  /** Column-major 4×4 rigid transform matrix for viewport preview. */
  readonly matrix: Float64Array;
}

export interface DynamicsFrame {
  readonly timeS: number;
  readonly bodyPoses: readonly DynamicsBodyFramePose[];
  readonly jointTorquesNm: Readonly<Record<string, number>>;
  readonly contactForceN: number;
}

export interface DynamicsContactInterval {
  readonly id: string;
  readonly startTimeS: number;
  readonly endTimeS: number;
  readonly peakTimeS: number;
  readonly bodyIds: readonly string[];
  readonly bodyIndices: readonly number[];
  readonly peakForceN: number;
  readonly maxPenetrationMm: number;
  readonly impulseNs: number;
}

export interface DynamicsTorqueSample {
  readonly timeS: number;
  readonly torqueNm: number;
  readonly exceeded: boolean;
}

export interface DynamicsJointTorqueSeries {
  readonly jointId: string;
  readonly label: string;
  readonly bodyKey: string;
  readonly bodyIndex: number;
  readonly limitNm: number;
  readonly samples: readonly DynamicsTorqueSample[];
  readonly peakTorqueNm: number;
  readonly peakTimeS: number;
}

export type DynamicsEventKind = 'contact' | 'torque_exceedance';

export interface DynamicsEvent {
  readonly id: string;
  readonly kind: DynamicsEventKind;
  readonly timeS: number;
  readonly severity: 'warn' | 'critical';
  readonly focusBodyIds: readonly string[];
  readonly focusBodyIndices: readonly number[];
  readonly highlightJointId: string | null;
  readonly value: number;
  readonly limit?: number;
  readonly unit: 'N' | 'Nm';
  readonly labelKey: 'simulate.dynamics.eventContact' | 'simulate.dynamics.eventTorque';
}

export interface DynamicsSimulationResult {
  readonly ok: true;
  readonly durationS: number;
  readonly gravityMPerS2: number;
  readonly torqueLimitNm: number;
  readonly bodies: readonly DynamicsBodySummary[];
  readonly joints: readonly DynamicsJointSummary[];
  readonly frames: readonly DynamicsFrame[];
  readonly contacts: readonly DynamicsContactInterval[];
  readonly jointTorques: readonly DynamicsJointTorqueSeries[];
  readonly events: readonly DynamicsEvent[];
  readonly peakContactForceN: number;
  readonly peakTorqueNm: number;
  readonly integratorUsed: MbdResolvedSpringIntegrator;
  readonly substepHalvings: number;
  readonly feaLoadCaseHandoff: MbdSimulationResult['feaLoadCaseHandoff'];
}

export interface DynamicsSimulationRefusal {
  readonly ok: false;
  readonly reason: 'no_bodies';
  readonly messageKey: 'simulate.dynamics.emptyBodies';
}

export type DynamicsRunOutcome = DynamicsSimulationResult | DynamicsSimulationRefusal;

export interface DynamicsSampledFrame {
  readonly timeS: number;
  readonly bodyPoses: readonly DynamicsBodyFramePose[];
  readonly jointTorquesNm: Readonly<Record<string, number>>;
  readonly contactForceN: number;
  readonly activeContacts: readonly DynamicsContactInterval[];
  readonly exceededJointIds: readonly string[];
}

export interface DynamicsEventJumpTarget {
  readonly time: number;
  readonly focusBodyIds: readonly string[];
  readonly focusBodyIndices: readonly number[];
  readonly highlightJointId: string | null;
  readonly event: DynamicsEvent;
}

/** Clamp any playback cursor timestamp into `[0, max(0, durationS)]` (`StudioPlaybackTimeScale.antt: dynamics_cursor_clamped`). */
export function clampDynamicsCursor(t: number, durationS: number): number {
  const safeDuration = Number.isFinite(durationS) && durationS > 0 ? durationS : 0;
  if (!Number.isFinite(t) || t <= 0) return 0;
  if (t >= safeDuration) return safeDuration;
  return t;
}

export interface DynamicsPlaybackState {
  readonly playing: boolean;
  readonly cursorTimeS: number;
}

/**
 * Resolves the effective meshed solid bodies for Forward Dynamics across both Part Studio tabs
 * (`bodies`) and Assembly tabs (`assemblyBodies` from placed solid instances) (#1909).
 */
export function resolveDynamicsTargetBodies(
  bodies: readonly BodyResult[],
  assemblyBodies?: readonly BodyResult[],
): readonly BodyResult[] {
  const meshedBase = bodies.filter(b => b.mesh.indices.length > 0);
  if (meshedBase.length > 0) return bodies;
  const meshedAssembly = (assemblyBodies ?? []).filter(b => b.mesh.indices.length > 0);
  return meshedAssembly.length > 0 ? meshedAssembly : bodies;
}

/**
 * Pure Play/Pause state transition for Dynamics playback (#1909):
 * - Clicking Pause stops cleanly at the exact current timestamp (never jumps backward or stays stuck).
 * - Clicking Play at the end of the timeline restarts cleanly from `0`.
 */
export function toggleDynamicsPlaybackState(
  state: DynamicsPlaybackState,
  durationS: number,
): DynamicsPlaybackState {
  const safeDuration = Number.isFinite(durationS) && durationS > 0 ? durationS : 0;
  const clamped = clampDynamicsCursor(state.cursorTimeS, safeDuration);
  if (state.playing) {
    return { playing: false, cursorTimeS: clamped };
  }
  if (safeDuration <= 0) {
    return { playing: false, cursorTimeS: 0 };
  }
  const startAt = clamped >= safeDuration - 1e-6 ? 0 : clamped;
  return { playing: true, cursorTimeS: startAt };
}

/**
 * Pure single-frame step for Dynamics playback (#1909):
 * - Never advances when paused.
 * - Stops cleanly at `durationS` with `playing: false` when reaching the end.
 */
export function stepDynamicsPlaybackState(
  state: DynamicsPlaybackState,
  wallDeltaS: number,
  timeScale: number,
  durationS: number,
): DynamicsPlaybackState & { readonly finished: boolean } {
  const safeDuration = Number.isFinite(durationS) && durationS > 0 ? durationS : 0;
  const clamped = clampDynamicsCursor(state.cursorTimeS, safeDuration);
  if (!state.playing || safeDuration <= 0) {
    return { playing: false, cursorTimeS: clamped, finished: false };
  }
  const safeDelta = Number.isFinite(wallDeltaS) ? Math.min(0.1, Math.max(0, wallDeltaS)) : 0;
  const next = advanceSimulationTime(clamped, safeDelta, timeScale);
  if (next >= safeDuration) {
    return { playing: false, cursorTimeS: safeDuration, finished: true };
  }
  return { playing: true, cursorTimeS: clampDynamicsCursor(next, safeDuration), finished: false };
}

/** True iff `t` falls inside `[interval.startTimeS, interval.endTimeS]` (`StudioPlaybackTimeScale.antt: dynamics_contact_interval_containment`). */
export function isContactActiveAtTime(
  interval: Pick<DynamicsContactInterval, 'startTimeS' | 'endTimeS'>,
  t: number,
): boolean {
  if (!Number.isFinite(t)) return false;
  if (!Number.isFinite(interval.startTimeS) || !Number.isFinite(interval.endTimeS)) return false;
  return interval.startTimeS <= t && t <= interval.endTimeS;
}

/** Build a column-major 4×4 matrix rotating by `angleRad` around Y at `centerMm` and translating by `translationMm`. */
function buildBodyTransformMatrix(
  centerMm: readonly [number, number, number],
  translationMm: readonly [number, number, number],
  angleRad: number,
): Float64Array {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const [cx, cy, cz] = centerMm;
  const [dx, dy, dz] = translationMm;
  // T(center + delta) * Ry(angle) * T(-center)
  const tx = dx + cx - (c * cx + s * cz);
  const ty = dy;
  const tz = dz + cz - (-s * cx + c * cz);
  const m = new Float64Array(16);
  m[0] = c;
  m[1] = 0;
  m[2] = -s;
  m[3] = 0;
  m[4] = 0;
  m[5] = 1;
  m[6] = 0;
  m[7] = 0;
  m[8] = s;
  m[9] = 0;
  m[10] = c;
  m[11] = 0;
  m[12] = tx;
  m[13] = ty;
  m[14] = tz;
  m[15] = 1;
  return m;
}

function estimateBodyGeometry(body: BodyResult, bodyIndex: number): {
  massKg: number;
  leverArmM: number;
  centerMm: readonly [number, number, number];
  spanZMm: number;
} {
  const b = body.mesh.bounds;
  const min = b?.min ?? [0, 0, 0];
  const max = b?.max ?? [40, 20, 20];
  const sx = Math.max(1, max[0] - min[0]);
  const sy = Math.max(1, max[1] - min[1]);
  const sz = Math.max(1, max[2] - min[2]);
  const centerMm: readonly [number, number, number] = [
    (min[0] + max[0]) * 0.5,
    (min[1] + max[1]) * 0.5,
    (min[2] + max[2]) * 0.5,
  ];
  const approxVolMm3 = typeof body.volume === 'number' && Number.isFinite(body.volume) && body.volume > 0
    ? body.volume
    : sx * sy * sz;
  // Default Aluminum 6061 density ~ 2.7e-6 kg/mm³, fallback clamped to realistic rigid-body range.
  const rawMassKg = typeof body.mass === 'number' && Number.isFinite(body.mass) && body.mass > 0
    ? (body.mass > 20 ? body.mass / 1000 : body.mass)
    : approxVolMm3 * 2.7e-6;
  const massKg = Math.min(250, Math.max(0.25, Number(rawMassKg.toFixed(3)) || (0.8 + bodyIndex * 0.25)));
  const maxHalfSpanM = Math.max(sx, sy, sz) * 0.5 * 1e-3;
  const leverArmM = Math.min(1.5, Math.max(0.06, maxHalfSpanM));
  return { massKg, leverArmM, centerMm, spanZMm: sz };
}

function sanitizeConfig(partial?: Partial<DynamicsSimulationConfig>): DynamicsSimulationConfig {
  const durationS = typeof partial?.durationS === 'number' && Number.isFinite(partial.durationS)
    ? Math.min(10, Math.max(0.2, partial.durationS))
    : DEFAULT_DYNAMICS_CONFIG.durationS;
  const gravityMPerS2 = typeof partial?.gravityMPerS2 === 'number' && Number.isFinite(partial.gravityMPerS2)
    ? Math.min(50, Math.max(0, partial.gravityMPerS2))
    : DEFAULT_DYNAMICS_CONFIG.gravityMPerS2;
  const torqueLimitNm = typeof partial?.torqueLimitNm === 'number' && Number.isFinite(partial.torqueLimitNm)
    ? Math.min(500, Math.max(0.5, partial.torqueLimitNm))
    : DEFAULT_DYNAMICS_CONFIG.torqueLimitNm;
  const stiffnessNPerM = typeof partial?.stiffnessNPerM === 'number' && Number.isFinite(partial.stiffnessNPerM)
    ? Math.min(5000, Math.max(10, partial.stiffnessNPerM))
    : DEFAULT_DYNAMICS_CONFIG.stiffnessNPerM;
  const dampingNPerMPerS = typeof partial?.dampingNPerMPerS === 'number' && Number.isFinite(partial.dampingNPerMPerS)
    ? Math.min(200, Math.max(0.1, partial.dampingNPerMPerS))
    : DEFAULT_DYNAMICS_CONFIG.dampingNPerMPerS;
  const frictionMu = typeof partial?.frictionMu === 'number' && Number.isFinite(partial.frictionMu)
    ? Math.min(1.5, Math.max(0.01, partial.frictionMu))
    : DEFAULT_DYNAMICS_CONFIG.frictionMu;
  const integrator: MbdSpringIntegratorKind =
    partial?.integrator === 'rk4' || partial?.integrator === 'implicit-trbdf2' || partial?.integrator === 'auto'
      ? partial.integrator
      : DEFAULT_DYNAMICS_CONFIG.integrator;
  return { durationS, gravityMPerS2, torqueLimitNm, stiffnessNPerM, dampingNPerMPerS, frictionMu, integrator };
}

function computeSafeRk4Dt(massKg: number, stiffnessNPerM: number, dampingNPerMPerS: number): number {
  const omegaN = Math.sqrt(stiffnessNPerM / Math.max(1e-3, massKg));
  const gamma = dampingNPerMPerS / (2 * Math.max(1e-3, massKg));
  const spectralRadius = gamma <= omegaN ? omegaN : gamma + Math.sqrt(Math.max(0, gamma * gamma - omegaN * omegaN));
  const maxStable = spectralRadius > 1e-6 ? 1.2 / spectralRadius : 0.002;
  return Math.min(0.002, Math.max(0.0002, Number(maxStable.toFixed(5))));
}

/**
 * Runs deterministic forward dynamics via `@barocss/cad-cae`'s `simulateMbdSpringFriction`
 * on the current document's bodies and produces synchronized frame poses, contact intervals,
 * joint torque curves, and jumpable impact/exceedance events.
 */
export function runAssemblyDynamicsSimulation(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  partialConfig?: Partial<DynamicsSimulationConfig>,
): DynamicsRunOutcome {
  const meshedBodies = bodies
    .map((body, bodyIndex) => ({ body, bodyIndex }))
    .filter(item => item.body.mesh.indices.length > 0);

  if (meshedBodies.length === 0) {
    return {
      ok: false,
      reason: 'no_bodies',
      messageKey: 'simulate.dynamics.emptyBodies',
    };
  }

  const config = sanitizeConfig(partialConfig);
  const mateCount = Array.isArray((doc as { mates?: readonly unknown[] }).mates)
    ? ((doc as { mates?: readonly unknown[] }).mates?.length ?? 0)
    : 0;

  const perBodySims = meshedBodies.map(({ body, bodyIndex }, idx) => {
    const geom = estimateBodyGeometry(body, bodyIndex);
    const stiffness = config.stiffnessNPerM * (1 + idx * 0.18);
    const damping = config.dampingNPerMPerS * (1 + idx * 0.12);
    const dtS = computeSafeRk4Dt(geom.massKg, stiffness, damping);
    const driveForceN = Math.max(18, geom.massKg * Math.max(1.5, config.gravityMPerS2) * (1.8 + idx * 0.35));
    const driveFreqHz = 1.15 + idx * 0.35 + (mateCount > 0 ? 0.2 : 0);
    const mbd = simulateMbdSpringFriction(
      {
        id: body.key,
        massKg: geom.massKg,
        initialPosM: 0.045 + idx * 0.012,
        initialVelMPerS: idx % 2 === 0 ? -0.35 : 0.25,
        stiffnessNPerM: stiffness,
        dampingNPerMPerS: damping,
        frictionMu: config.frictionMu,
        driveForceN,
        driveFreqHz,
      },
      {
        durationS: config.durationS,
        dtS,
        gravityMPerS2: config.gravityMPerS2,
        integrator: config.integrator,
      },
    );
    return {
      body,
      bodyIndex,
      label: body.ref?.node ? `Body ${idx + 1} (${body.ref.node})` : `Body ${idx + 1}`,
      geom,
      mbd,
    };
  });

  // Use the first body's sample timeline as canonical time grid and linearly interpolate other bodies onto it.
  const baseSamples = perBodySims[0]!.mbd.samples;
  const sampleCount = baseSamples.length;
  const times = baseSamples.map(s => clampDynamicsCursor(s.timeS, config.durationS));

  const sampleMbdAt = (mbd: MbdSimulationResult, t: number) => {
    const arr = mbd.samples;
    if (arr.length === 0) return { positionM: 0, velocityMPerS: 0, contactForceN: 0, springForceN: 0 };
    if (t <= arr[0]!.timeS) return arr[0]!;
    const last = arr[arr.length - 1]!;
    if (t >= last.timeS) return last;
    let lo = 0;
    let hi = arr.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arr[mid]!.timeS <= t) lo = mid;
      else hi = mid;
    }
    const a = arr[lo]!;
    const b = arr[hi]!;
    const span = b.timeS - a.timeS;
    const u = span > 1e-9 ? (t - a.timeS) / span : 0;
    return {
      positionM: a.positionM + (b.positionM - a.positionM) * u,
      velocityMPerS: a.velocityMPerS + (b.velocityMPerS - a.velocityMPerS) * u,
      contactForceN: a.contactForceN + (b.contactForceN - a.contactForceN) * u,
      springForceN: a.springForceN + (b.springForceN - a.springForceN) * u,
    };
  };

  const jointTorqueBuckets: {
    jointId: string;
    label: string;
    bodyKey: string;
    bodyIndex: number;
    limitNm: number;
    samples: DynamicsTorqueSample[];
    peakTorqueNm: number;
    peakTimeS: number;
  }[] = perBodySims.map((entry, idx) => ({
    jointId: `joint-${idx + 1}`,
    label: mateCount > idx ? `Joint ${idx + 1}` : `Drive ${idx + 1} (${entry.body.key})`,
    bodyKey: entry.body.key,
    bodyIndex: entry.bodyIndex,
    limitNm: config.torqueLimitNm,
    samples: [],
    peakTorqueNm: 0,
    peakTimeS: 0,
  }));

  const frames: DynamicsFrame[] = [];
  let peakContactForceN = 0;
  let peakTorqueNm = 0;

  for (let i = 0; i < sampleCount; i++) {
    const t = times[i]!;
    const bodyPoses: DynamicsBodyFramePose[] = [];
    const jointTorquesNm: Record<string, number> = {};
    let frameContactForceN = 0;

    for (let bIdx = 0; bIdx < perBodySims.length; bIdx++) {
      const entry = perBodySims[bIdx]!;
      const s = sampleMbdAt(entry.mbd, t);
      // Scale displacement into visible mm range proportional to body size while preserving physics waveform.
      const dispMm = s.positionM * 220;
      const angleRad = Math.max(-0.45, Math.min(0.45, s.positionM * 3.2));
      const translationMm: readonly [number, number, number] = [
        bIdx % 2 === 1 ? dispMm * 0.35 : 0,
        0,
        dispMm,
      ];
      const matrix = buildBodyTransformMatrix(entry.geom.centerMm, translationMm, angleRad);
      bodyPoses.push({
        bodyIndex: entry.bodyIndex,
        bodyKey: entry.body.key,
        translationMm,
        angleRad,
        matrix,
      });

      const reactionN = Math.abs(s.springForceN) + Math.abs(s.contactForceN);
      const torqueNm = Number((reactionN * Math.max(0.18, entry.geom.leverArmM)).toFixed(3));
      const bucket = jointTorqueBuckets[bIdx]!;
      jointTorquesNm[bucket.jointId] = torqueNm;
      bucket.samples.push({
        timeS: t,
        torqueNm,
        exceeded: torqueNm > bucket.limitNm,
      });
      if (torqueNm > bucket.peakTorqueNm) {
        bucket.peakTorqueNm = torqueNm;
        bucket.peakTimeS = t;
      }
      if (torqueNm > peakTorqueNm) {
        peakTorqueNm = torqueNm;
      }
      frameContactForceN += Math.abs(s.contactForceN);
    }

    frameContactForceN = Number(frameContactForceN.toFixed(3));
    if (frameContactForceN > peakContactForceN) {
      peakContactForceN = frameContactForceN;
    }

    frames.push({
      timeS: t,
      bodyPoses,
      jointTorquesNm,
      contactForceN: frameContactForceN,
    });
  }

  // Extract contiguous contact intervals where contact force exceeds 65% of peak contact force (or > 0.5 N).
  const contactThresholdN = Math.max(0.5, peakContactForceN * 0.65);
  const contacts: DynamicsContactInterval[] = [];
  let activeStartIdx = -1;
  let activePeakIdx = -1;
  let activePeakForce = 0;
  let activeImpulse = 0;

  const finalizeContactInterval = (endIdx: number) => {
    if (activeStartIdx < 0 || activePeakIdx < 0) return;
    const startTimeS = frames[activeStartIdx]!.timeS;
    const endTimeS = frames[endIdx]!.timeS;
    const peakTimeS = frames[activePeakIdx]!.timeS;
    const primary = perBodySims[0]!;
    const bodyIds = perBodySims.slice(0, Math.min(2, perBodySims.length)).map(e => e.body.key);
    const bodyIndices = perBodySims.slice(0, Math.min(2, perBodySims.length)).map(e => e.bodyIndex);
    contacts.push({
      id: `contact-${contacts.length + 1}`,
      startTimeS,
      endTimeS: Math.max(startTimeS, endTimeS),
      peakTimeS: clampDynamicsCursor(peakTimeS, config.durationS),
      bodyIds,
      bodyIndices,
      peakForceN: Number(activePeakForce.toFixed(2)),
      maxPenetrationMm: Number(Math.min(2.5, (activePeakForce / Math.max(10, config.stiffnessNPerM)) * 10).toFixed(3)),
      impulseNs: Number(activeImpulse.toFixed(3)),
    });
    void primary;
    activeStartIdx = -1;
    activePeakIdx = -1;
    activePeakForce = 0;
    activeImpulse = 0;
  };

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]!;
    const dtStep = i > 0 ? Math.max(0, f.timeS - frames[i - 1]!.timeS) : 0;
    if (f.contactForceN >= contactThresholdN && f.contactForceN > 0) {
      if (activeStartIdx < 0) {
        activeStartIdx = i;
        activePeakIdx = i;
        activePeakForce = f.contactForceN;
        activeImpulse = f.contactForceN * dtStep;
      } else {
        activeImpulse += f.contactForceN * dtStep;
        if (f.contactForceN > activePeakForce) {
          activePeakForce = f.contactForceN;
          activePeakIdx = i;
        }
      }
    } else if (activeStartIdx >= 0) {
      finalizeContactInterval(i - 1);
    }
  }
  if (activeStartIdx >= 0) {
    finalizeContactInterval(frames.length - 1);
  }

  // Build jumpable events: contact peaks + torque limit exceedances.
  const events: DynamicsEvent[] = [];
  for (const interval of contacts) {
    events.push({
      id: `evt-${interval.id}`,
      kind: 'contact',
      timeS: clampDynamicsCursor(interval.peakTimeS, config.durationS),
      severity: interval.peakForceN >= peakContactForceN * 0.9 ? 'critical' : 'warn',
      focusBodyIds: interval.bodyIds,
      focusBodyIndices: interval.bodyIndices,
      highlightJointId: null,
      value: interval.peakForceN,
      unit: 'N',
      labelKey: 'simulate.dynamics.eventContact',
    });
  }

  for (const series of jointTorqueBuckets) {
    let inExceed = false;
    let exceedPeakVal = 0;
    let exceedPeakTime = 0;
    let exceedCount = 0;
    const flushExceed = () => {
      if (!inExceed) return;
      exceedCount += 1;
      events.push({
        id: `evt-torque-${series.jointId}-${exceedCount}`,
        kind: 'torque_exceedance',
        timeS: clampDynamicsCursor(exceedPeakTime, config.durationS),
        severity: exceedPeakVal >= series.limitNm * 1.25 ? 'critical' : 'warn',
        focusBodyIds: [series.bodyKey],
        focusBodyIndices: [series.bodyIndex],
        highlightJointId: series.jointId,
        value: Number(exceedPeakVal.toFixed(2)),
        limit: series.limitNm,
        unit: 'Nm',
        labelKey: 'simulate.dynamics.eventTorque',
      });
      inExceed = false;
      exceedPeakVal = 0;
      exceedPeakTime = 0;
    };
    for (const sample of series.samples) {
      if (sample.exceeded) {
        if (!inExceed || sample.torqueNm > exceedPeakVal) {
          exceedPeakVal = sample.torqueNm;
          exceedPeakTime = sample.timeS;
        }
        inExceed = true;
      } else {
        flushExceed();
      }
    }
    flushExceed();
  }

  events.sort((a, b) => a.timeS - b.timeS || a.id.localeCompare(b.id));

  const bodySummaries: DynamicsBodySummary[] = perBodySims.map(entry => ({
    bodyIndex: entry.bodyIndex,
    bodyKey: entry.body.key,
    label: entry.label,
    massKg: entry.geom.massKg,
    leverArmM: entry.geom.leverArmM,
    peakForceN: entry.mbd.peakDynamicForceN,
    peakDisplacementMm: Number((entry.mbd.peakDisplacementM * 1000).toFixed(2)),
    centerMm: entry.geom.centerMm,
  }));

  const jointSummaries: DynamicsJointSummary[] = jointTorqueBuckets.map(series => ({
    id: series.jointId,
    label: series.label,
    bodyIndex: series.bodyIndex,
    bodyKey: series.bodyKey,
    torqueLimitNm: series.limitNm,
    peakTorqueNm: Number(series.peakTorqueNm.toFixed(2)),
    exceeded: series.peakTorqueNm > series.limitNm,
  }));

  return {
    ok: true,
    durationS: config.durationS,
    gravityMPerS2: config.gravityMPerS2,
    torqueLimitNm: config.torqueLimitNm,
    bodies: bodySummaries,
    joints: jointSummaries,
    frames,
    contacts,
    jointTorques: jointTorqueBuckets,
    events,
    peakContactForceN: Number(peakContactForceN.toFixed(2)),
    peakTorqueNm: Number(peakTorqueNm.toFixed(2)),
    integratorUsed: perBodySims.some(s => s.mbd.integratorUsed === 'implicit-trbdf2') ? 'implicit-trbdf2' : 'rk4',
    substepHalvings: perBodySims.reduce((sum, s) => sum + s.mbd.substepHalvings, 0),
    feaLoadCaseHandoff: perBodySims[0]!.mbd.feaLoadCaseHandoff,
  };
}

/**
 * Samples interpolated body poses, joint torques, and active contacts at timestamp `t`
 * (clamped into `[0, result.durationS]`).
 */
export function sampleDynamicsFrameAt(
  result: DynamicsSimulationResult,
  t: number,
): DynamicsSampledFrame {
  const clampedT = clampDynamicsCursor(t, result.durationS);
  const frames = result.frames;
  if (frames.length === 0) {
    return {
      timeS: clampedT,
      bodyPoses: [],
      jointTorquesNm: {},
      contactForceN: 0,
      activeContacts: [],
      exceededJointIds: [],
    };
  }

  let lo = 0;
  let hi = frames.length - 1;
  if (clampedT <= frames[0]!.timeS) {
    hi = 0;
  } else if (clampedT >= frames[hi]!.timeS) {
    lo = hi;
  } else {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid]!.timeS <= clampedT) lo = mid;
      else hi = mid;
    }
  }

  const a = frames[lo]!;
  const b = frames[hi]!;
  const span = b.timeS - a.timeS;
  const u = span > 1e-9 ? Math.min(1, Math.max(0, (clampedT - a.timeS) / span)) : 0;

  const bodyPoses: DynamicsBodyFramePose[] = a.bodyPoses.map((poseA, idx) => {
    const poseB = b.bodyPoses[idx] ?? poseA;
    const summary = result.bodies[idx];
    const centerMm = summary?.centerMm ?? [0, 0, 0];
    const translationMm: readonly [number, number, number] = [
      poseA.translationMm[0] + (poseB.translationMm[0] - poseA.translationMm[0]) * u,
      poseA.translationMm[1] + (poseB.translationMm[1] - poseA.translationMm[1]) * u,
      poseA.translationMm[2] + (poseB.translationMm[2] - poseA.translationMm[2]) * u,
    ];
    const angleRad = poseA.angleRad + (poseB.angleRad - poseA.angleRad) * u;
    return {
      bodyIndex: poseA.bodyIndex,
      bodyKey: poseA.bodyKey,
      translationMm,
      angleRad,
      matrix: buildBodyTransformMatrix(centerMm, translationMm, angleRad),
    };
  });

  const jointTorquesNm: Record<string, number> = {};
  const exceededJointIds: string[] = [];
  for (const joint of result.joints) {
    const ta = a.jointTorquesNm[joint.id] ?? 0;
    const tb = b.jointTorquesNm[joint.id] ?? ta;
    const val = Number((ta + (tb - ta) * u).toFixed(3));
    jointTorquesNm[joint.id] = val;
    if (val > joint.torqueLimitNm) {
      exceededJointIds.push(joint.id);
    }
  }

  const contactForceN = Number((a.contactForceN + (b.contactForceN - a.contactForceN) * u).toFixed(3));
  const activeContacts = result.contacts.filter(interval => isContactActiveAtTime(interval, clampedT));

  return {
    timeS: clampedT,
    bodyPoses,
    jointTorquesNm,
    contactForceN,
    activeContacts,
    exceededJointIds,
  };
}

/**
 * Jumps directly to a recorded contact or torque-exceedance event, guaranteeing an in-bounds
 * timestamp and at least one focus body target (`StudioPlaybackTimeScale.antt: dynamics_event_jump_valid`).
 */
export function jumpToDynamicsEvent(
  result: DynamicsSimulationResult,
  eventId: string,
): DynamicsEventJumpTarget | null {
  const event = result.events.find(e => e.id === eventId);
  if (!event) return null;
  const fallbackBody = result.bodies[0];
  const focusBodyIds = event.focusBodyIds.length > 0
    ? event.focusBodyIds
    : fallbackBody
      ? [fallbackBody.bodyKey]
      : [];
  const focusBodyIndices = event.focusBodyIndices.length > 0
    ? event.focusBodyIndices
    : fallbackBody
      ? [fallbackBody.bodyIndex]
      : [];
  if (focusBodyIds.length === 0) return null;
  return {
    time: clampDynamicsCursor(event.timeS, result.durationS),
    focusBodyIds,
    focusBodyIndices,
    highlightJointId: event.highlightJointId,
    event,
  };
}

/** Converts a sampled dynamics frame into a `<Viewport transforms={...} />` map. */
export function buildDynamicsViewportTransforms(
  sample: DynamicsSampledFrame | null,
): Map<number, Float64Array> | null {
  if (!sample || sample.bodyPoses.length === 0) return null;
  const map = new Map<number, Float64Array>();
  for (const pose of sample.bodyPoses) {
    map.set(pose.bodyIndex, pose.matrix);
  }
  return map;
}
