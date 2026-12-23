import {
  analyzeMillingCuttingPhysics,
  type MachiningMaterialId,
} from '@barocss/cad-cae/manufacturing';
import type { CamPackage, Move, SetupProgram } from '@barocss/cad-model/mfg';

export type CamTelemetryMoveKind = 'rapid' | 'plunge' | 'cut';

export interface CamTelemetryMaterialPreset {
  readonly material: MachiningMaterialId;
  readonly label: string;
  readonly defaultFeedMmPerMin: number;
  readonly defaultPlungeFeedMmPerMin: number;
  readonly defaultSpindleRpm: number;
}

export const CAM_TELEMETRY_MATERIAL_PRESETS: Readonly<Record<MachiningMaterialId, CamTelemetryMaterialPreset>> = Object.freeze({
  'aluminum-6061': Object.freeze({
    material: 'aluminum-6061',
    label: 'Aluminum 6061-T6',
    defaultFeedMmPerMin: 1200,
    defaultPlungeFeedMmPerMin: 480,
    defaultSpindleRpm: 12000,
  }),
  'steel-1045': Object.freeze({
    material: 'steel-1045',
    label: 'Carbon Steel 1045',
    defaultFeedMmPerMin: 450,
    defaultPlungeFeedMmPerMin: 180,
    defaultSpindleRpm: 4500,
  }),
  'alloy-steel-4140': Object.freeze({
    material: 'alloy-steel-4140',
    label: 'Alloy Steel 4140',
    defaultFeedMmPerMin: 360,
    defaultPlungeFeedMmPerMin: 140,
    defaultSpindleRpm: 3600,
  }),
  'stainless-304': Object.freeze({
    material: 'stainless-304',
    label: 'Stainless Steel 304',
    defaultFeedMmPerMin: 300,
    defaultPlungeFeedMmPerMin: 120,
    defaultSpindleRpm: 3200,
  }),
  'titanium-ti6al4v': Object.freeze({
    material: 'titanium-ti6al4v',
    label: 'Titanium Ti-6Al-4V',
    defaultFeedMmPerMin: 220,
    defaultPlungeFeedMmPerMin: 90,
    defaultSpindleRpm: 2400,
  }),
  'gray-cast-iron': Object.freeze({
    material: 'gray-cast-iron',
    label: 'Gray Cast Iron GG25',
    defaultFeedMmPerMin: 520,
    defaultPlungeFeedMmPerMin: 200,
    defaultSpindleRpm: 4800,
  }),
  'brass-c360': Object.freeze({
    material: 'brass-c360',
    label: 'Free-Machining Brass C360',
    defaultFeedMmPerMin: 1400,
    defaultPlungeFeedMmPerMin: 560,
    defaultSpindleRpm: 14000,
  }),
});

export const DEFAULT_CAM_RAPID_MM_PER_MIN = 10000;
export const DEFAULT_CAM_MAX_POWER_KW = 7.5;
export const DEFAULT_CAM_MAX_DEFLECTION_MM = 0.03;

/** Optional per-move machining parameters layered onto a standard CAM Move. */
export interface CamTelemetryMoveInput extends Move {
  readonly feedRate?: number;
  readonly feed?: number;
  readonly F?: number;
  readonly spindleRpm?: number;
  readonly spindle?: number;
  readonly rpm?: number;
  readonly S?: number;
  readonly axialDepthMM?: number;
  readonly radialEngagementMM?: number;
  readonly gcode?: string;
  readonly block?: string;
  readonly line?: string;
}

export interface CamTelemetryConfig {
  readonly material?: MachiningMaterialId;
  readonly toolDiameterMM?: number;
  readonly fluteCount?: number;
  readonly toolOverhangMM?: number;
  readonly axialDepthMM?: number;
  readonly radialEngagementMM?: number;
  readonly defaultFeedMmPerMin?: number;
  readonly defaultPlungeFeedMmPerMin?: number;
  readonly defaultSpindleRpm?: number;
  readonly rapidTraverseMmPerMin?: number;
  readonly maxPowerKw?: number;
  readonly maxDeflectionMm?: number;
}

export interface CamTelemetryAssumptions {
  readonly material: MachiningMaterialId;
  readonly materialLabel: string;
  readonly toolDiameterMM: number;
  readonly fluteCount: number;
  readonly toolOverhangMM: number;
  readonly axialDepthMM: number;
  readonly radialEngagementMM: number;
  readonly defaultFeedMmPerMin: number;
  readonly defaultPlungeFeedMmPerMin: number;
  readonly defaultSpindleRpm: number;
  readonly rapidTraverseMmPerMin: number;
  readonly maxPowerKw: number;
  readonly maxDeflectionMm: number;
  readonly feedFromMoveCount: number;
  readonly feedFromPresetCount: number;
  readonly spindleFromMoveCount: number;
  readonly spindleFromPresetCount: number;
}

export interface CamTelemetryMoveRecord {
  readonly index: number;
  readonly kind: CamTelemetryMoveKind;
  readonly segmentLengthMM: number;
  readonly durationS: number;
  readonly startTimeS: number;
  readonly endTimeS: number;
  readonly feedMmPerMin: number;
  readonly spindleRpm: number;
  readonly feedIsAssumed: boolean;
  readonly spindleIsAssumed: boolean;
  readonly cuttingForceN: number;
  readonly cuttingPowerKw: number;
  readonly toolDeflectionMm: number;
  readonly powerWarning: boolean;
  readonly deflectionWarning: boolean;
}

export interface CamPlaybackTelemetrySchedule {
  readonly moves: readonly CamTelemetryMoveRecord[];
  readonly totalEstimatedTimeS: number;
  readonly totalLengthMM: number;
  readonly maxPowerKw: number;
  readonly maxDeflectionMm: number;
  readonly hasAnyWarning: boolean;
  readonly assumptions: CamTelemetryAssumptions;
  readonly assumptionSummary: string;
}

export interface CamPlaybackTelemetrySample {
  readonly progress01: number;
  readonly moveIndex: number;
  readonly totalMoves: number;
  readonly currentMoveKind: CamTelemetryMoveKind;
  readonly elapsedTimeS: number;
  readonly remainingTimeS: number;
  readonly totalEstimatedTimeS: number;
  readonly feedMmPerMin: number;
  readonly spindleRpm: number;
  readonly feedIsAssumed: boolean;
  readonly spindleIsAssumed: boolean;
  readonly cuttingForceN: number;
  readonly cuttingPowerKw: number;
  readonly toolDeflectionMm: number;
  readonly maxPowerKw: number;
  readonly maxDeflectionMm: number;
  readonly powerWarning: boolean;
  readonly deflectionWarning: boolean;
  readonly warning: boolean;
  readonly assumptions: CamTelemetryAssumptions;
  readonly assumptionSummary: string;
}

const cleanZero = (n: number): number => (Object.is(n, -0) || !Number.isFinite(n) || Math.abs(n) < 1e-12 ? 0 : n);

function positiveOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
}

function parseGcodeWord(text: string | undefined, letter: 'F' | 'S'): number | null {
  if (!text) return null;
  const cleaned = text.replace(/\([^)]*\)/g, ' ').replace(/;.*$/, '').toUpperCase();
  const re = letter === 'F' ? /\bF(\d+(?:\.\d+)?)\b/ : /\bS(\d+(?:\.\d+)?)\b/;
  const m = cleaned.match(re);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function normalizeCamTelemetryMoveKind(rawKind: unknown): CamTelemetryMoveKind {
  const s = typeof rawKind === 'string' ? rawKind.trim().toLowerCase() : '';
  if (s === 'rapid' || s === 'retract' || s === 'g0' || s === 'g00') return 'rapid';
  if (s === 'plunge') return 'plunge';
  return 'cut';
}

/** Pure remaining-time calculation satisfying `elapsed + remaining === total` for `0 <= elapsed <= total`. */
export function computeCamRemainingTime(totalS: number, elapsedS: number): number {
  const safeTotal = Number.isFinite(totalS) && totalS > 0 ? totalS : 0;
  const safeElapsed = Number.isFinite(elapsedS) ? Math.max(0, Math.min(safeTotal, elapsedS)) : 0;
  return cleanZero(Math.max(0, safeTotal - safeElapsed));
}

/** Pure overload classifier matching `StudioPlaybackTimeScale.antt` (`cam_rapid_zero_load`, `cam_overload_triggers_warning`). */
export function evaluateCamLoadStatus(
  kind: CamTelemetryMoveKind,
  cuttingPowerKw: number,
  maxPowerKw: number,
  toolDeflectionMm: number,
  maxDeflectionMm: number,
): { readonly powerWarning: boolean; readonly deflectionWarning: boolean; readonly warning: boolean } {
  if (kind === 'rapid') {
    return { powerWarning: false, deflectionWarning: false, warning: false };
  }
  const powerWarning = Number.isFinite(cuttingPowerKw) && Number.isFinite(maxPowerKw) && cuttingPowerKw > maxPowerKw;
  const deflectionWarning =
    Number.isFinite(toolDeflectionMm) && Number.isFinite(maxDeflectionMm) && toolDeflectionMm > maxDeflectionMm;
  return {
    powerWarning,
    deflectionWarning,
    warning: powerWarning || deflectionWarning,
  };
}

function readMoveFeed(move: CamTelemetryMoveInput): number | null {
  const direct = move.feedRate ?? move.feed ?? move.F;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) return direct;
  return parseGcodeWord(move.gcode ?? move.block ?? move.line, 'F');
}

function readMoveSpindle(move: CamTelemetryMoveInput): number | null {
  const direct = move.spindleRpm ?? move.spindle ?? move.rpm ?? move.S;
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) return direct;
  return parseGcodeWord(move.gcode ?? move.block ?? move.line, 'S');
}

function formatAssumptionSummary(a: CamTelemetryAssumptions): string {
  return `${a.materialLabel} · Ø${+a.toolDiameterMM.toFixed(2)} mm ${a.fluteCount}F · F${Math.round(a.defaultFeedMmPerMin)} mm/min · S${Math.round(a.defaultSpindleRpm)} RPM · Rapid ${Math.round(a.rapidTraverseMmPerMin)} mm/min`;
}

/**
 * Builds a cumulative time & cutting-physics telemetry schedule across all toolpath moves.
 * Rapid moves strictly carry zero cutting force, zero cutting power, zero deflection, and zero warnings.
 */
export function buildCamPlaybackTelemetrySchedule(
  moves: readonly CamTelemetryMoveInput[],
  config: CamTelemetryConfig = {},
): CamPlaybackTelemetrySchedule {
  const material: MachiningMaterialId = config.material && config.material in CAM_TELEMETRY_MATERIAL_PRESETS
    ? config.material
    : 'aluminum-6061';
  const preset = CAM_TELEMETRY_MATERIAL_PRESETS[material];

  const toolDiameterMM = Math.max(1, positiveOr(config.toolDiameterMM, 6));
  const fluteCount = Math.max(1, Math.round(positiveOr(config.fluteCount, 3)));
  const toolOverhangMM = Math.max(5, positiveOr(config.toolOverhangMM, Math.max(20, toolDiameterMM * 3.5)));
  const defaultAxialDepthMM = Math.max(0.2, positiveOr(config.axialDepthMM, 2));
  const defaultRadialEngagementMM = Math.min(
    toolDiameterMM,
    Math.max(0.2, positiveOr(config.radialEngagementMM, toolDiameterMM * 0.4)),
  );
  const defaultFeedMmPerMin = positiveOr(config.defaultFeedMmPerMin, preset.defaultFeedMmPerMin);
  const defaultPlungeFeedMmPerMin = positiveOr(config.defaultPlungeFeedMmPerMin, preset.defaultPlungeFeedMmPerMin);
  const defaultSpindleRpm = Math.max(200, Math.round(positiveOr(config.defaultSpindleRpm, preset.defaultSpindleRpm)));
  const rapidTraverseMmPerMin = positiveOr(config.rapidTraverseMmPerMin, DEFAULT_CAM_RAPID_MM_PER_MIN);
  const maxPowerKw = positiveOr(config.maxPowerKw, DEFAULT_CAM_MAX_POWER_KW);
  const maxDeflectionMm = positiveOr(config.maxDeflectionMm, DEFAULT_CAM_MAX_DEFLECTION_MM);

  let runningTimeS = 0;
  let totalLengthMM = 0;
  let modalCutFeed: number | null = null;
  let modalSpindleRpm: number | null = null;
  let feedFromMoveCount = 0;
  let feedFromPresetCount = 0;
  let spindleFromMoveCount = 0;
  let spindleFromPresetCount = 0;
  let hasAnyWarning = false;

  const records: CamTelemetryMoveRecord[] = [];

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i]!;
    const kind = normalizeCamTelemetryMoveKind(move.kind);
    const segmentLengthMM = cleanZero(
      Math.hypot(
        move.b[0] - move.a[0],
        move.b[1] - move.a[1],
        move.b[2] - move.a[2],
      ),
    );
    totalLengthMM += segmentLengthMM;

    const explicitFeed = readMoveFeed(move);
    const explicitSpindle = readMoveSpindle(move);
    if (explicitFeed !== null && kind !== 'rapid') {
      modalCutFeed = explicitFeed;
    }
    if (explicitSpindle !== null) {
      modalSpindleRpm = explicitSpindle;
    }

    const spindleIsAssumed = modalSpindleRpm === null;
    const spindleRpm = modalSpindleRpm ?? defaultSpindleRpm;
    if (spindleIsAssumed) spindleFromPresetCount++;
    else spindleFromMoveCount++;

    let feedMmPerMin: number;
    let feedIsAssumed: boolean;
    if (kind === 'rapid') {
      feedMmPerMin = rapidTraverseMmPerMin;
      feedIsAssumed = true;
      feedFromPresetCount++;
    } else if (explicitFeed !== null) {
      feedMmPerMin = explicitFeed;
      feedIsAssumed = false;
      feedFromMoveCount++;
    } else if (modalCutFeed !== null && kind === 'cut') {
      feedMmPerMin = modalCutFeed;
      feedIsAssumed = false;
      feedFromMoveCount++;
    } else {
      feedMmPerMin = kind === 'plunge' ? defaultPlungeFeedMmPerMin : defaultFeedMmPerMin;
      feedIsAssumed = true;
      feedFromPresetCount++;
    }

    const durationS = segmentLengthMM > 0 ? cleanZero(segmentLengthMM / (feedMmPerMin / 60)) : 0;
    const startTimeS = cleanZero(runningTimeS);
    runningTimeS += durationS;
    const endTimeS = cleanZero(runningTimeS);

    let cuttingForceN = 0;
    let cuttingPowerKw = 0;
    let toolDeflectionMm = 0;
    let powerWarning = false;
    let deflectionWarning = false;

    if (kind !== 'rapid') {
      const feedPerToothMM = Math.max(0.005, feedMmPerMin / (fluteCount * spindleRpm));
      const axialDepthMM = Math.max(0.2, positiveOr(move.axialDepthMM, defaultAxialDepthMM));
      const radialEngagementMM = Math.min(
        toolDiameterMM,
        Math.max(
          0.2,
          positiveOr(
            move.radialEngagementMM,
            kind === 'plunge' ? toolDiameterMM : defaultRadialEngagementMM,
          ),
        ),
      );
      const physics = analyzeMillingCuttingPhysics({
        material,
        toolDiameterMM,
        fluteCount,
        toolOverhangMM,
        axialDepthMM,
        radialEngagementMM,
        spindleRpm,
        feedPerToothMM,
        maxSpindlePowerKW: maxPowerKw,
        maxAllowedDeflectionMM: maxDeflectionMm,
      });
      cuttingForceN = cleanZero(physics.peakResultantLateralForceN);
      cuttingPowerKw = cleanZero(physics.motorSpindlePowerKW);
      toolDeflectionMm = cleanZero(physics.toolDeflectionMM);
      const status = evaluateCamLoadStatus(kind, cuttingPowerKw, maxPowerKw, toolDeflectionMm, maxDeflectionMm);
      powerWarning = status.powerWarning;
      deflectionWarning = status.deflectionWarning;
      if (status.warning) hasAnyWarning = true;
    }

    records.push({
      index: i,
      kind,
      segmentLengthMM,
      durationS,
      startTimeS,
      endTimeS,
      feedMmPerMin,
      spindleRpm,
      feedIsAssumed,
      spindleIsAssumed,
      cuttingForceN,
      cuttingPowerKw,
      toolDeflectionMm,
      powerWarning,
      deflectionWarning,
    });
  }

  const assumptions: CamTelemetryAssumptions = {
    material,
    materialLabel: preset.label,
    toolDiameterMM,
    fluteCount,
    toolOverhangMM,
    axialDepthMM: defaultAxialDepthMM,
    radialEngagementMM: defaultRadialEngagementMM,
    defaultFeedMmPerMin,
    defaultPlungeFeedMmPerMin,
    defaultSpindleRpm,
    rapidTraverseMmPerMin,
    maxPowerKw,
    maxDeflectionMm,
    feedFromMoveCount,
    feedFromPresetCount,
    spindleFromMoveCount,
    spindleFromPresetCount,
  };

  return {
    moves: records,
    totalEstimatedTimeS: cleanZero(runningTimeS),
    totalLengthMM: cleanZero(totalLengthMM),
    maxPowerKw,
    maxDeflectionMm,
    hasAnyWarning,
    assumptions,
    assumptionSummary: formatAssumptionSummary(assumptions),
  };
}

/** Convenience builder that derives tool diameter, stepdown, and stepover directly from a CamPackage & SetupProgram. */
export function buildCamTelemetryScheduleFromPackage(
  pkg: CamPackage | undefined | null,
  setup?: SetupProgram | null,
  overrides: CamTelemetryConfig = {},
): CamPlaybackTelemetrySchedule | null {
  const activeSetup = setup ?? pkg?.setups[0];
  if (!activeSetup || activeSetup.moves.length === 0) return null;
  const toolDiameterMM = overrides.toolDiameterMM ?? pkg?.tool.diameter;
  const axialDepthMM = overrides.axialDepthMM ?? pkg?.stepdown;
  const radialEngagementMM = overrides.radialEngagementMM ?? pkg?.stepover;
  const toolOverhangMM =
    overrides.toolOverhangMM ??
    (pkg?.tool.fluteLength && pkg.tool.fluteLength > 0 ? Math.max(pkg.tool.fluteLength * 1.4, 20) : undefined);

  return buildCamPlaybackTelemetrySchedule(activeSetup.moves as readonly CamTelemetryMoveInput[], {
    ...overrides,
    toolDiameterMM,
    axialDepthMM,
    radialEngagementMM,
    toolOverhangMM,
  });
}

/**
 * Evaluates live position-linked CAM telemetry at normalized progress `progress01 ∈ [0, 1]`.
 * Strictly satisfies `elapsedTimeS + remainingTimeS === totalEstimatedTimeS` and zero load on rapid moves.
 */
export function evaluateCamTelemetryAtProgress(
  schedule: CamPlaybackTelemetrySchedule,
  progress01: number,
): CamPlaybackTelemetrySample {
  const clamped01 = Number.isFinite(progress01) ? Math.max(0, Math.min(1, progress01)) : 0;
  const totalMoves = schedule.moves.length;

  if (totalMoves === 0) {
    return {
      progress01: clamped01,
      moveIndex: 0,
      totalMoves: 0,
      currentMoveKind: 'rapid',
      elapsedTimeS: 0,
      remainingTimeS: 0,
      totalEstimatedTimeS: 0,
      feedMmPerMin: schedule.assumptions.rapidTraverseMmPerMin,
      spindleRpm: schedule.assumptions.defaultSpindleRpm,
      feedIsAssumed: true,
      spindleIsAssumed: true,
      cuttingForceN: 0,
      cuttingPowerKw: 0,
      toolDeflectionMm: 0,
      maxPowerKw: schedule.maxPowerKw,
      maxDeflectionMm: schedule.maxDeflectionMm,
      powerWarning: false,
      deflectionWarning: false,
      warning: false,
      assumptions: schedule.assumptions,
      assumptionSummary: schedule.assumptionSummary,
    };
  }

  const moveCursor = clamped01 * totalMoves;
  const moveIndex = clamped01 >= 1 ? totalMoves - 1 : Math.min(Math.floor(moveCursor), totalMoves - 1);
  const fraction = clamped01 >= 1 ? 1 : Math.max(0, Math.min(1, moveCursor - moveIndex));
  const seg = schedule.moves[moveIndex]!;

  const rawElapsed = clamped01 >= 1
    ? schedule.totalEstimatedTimeS
    : Math.min(schedule.totalEstimatedTimeS, seg.startTimeS + seg.durationS * fraction);
  const elapsedTimeS = cleanZero(Math.max(0, rawElapsed));
  const remainingTimeS = computeCamRemainingTime(schedule.totalEstimatedTimeS, elapsedTimeS);

  const loadStatus = evaluateCamLoadStatus(
    seg.kind,
    seg.cuttingPowerKw,
    schedule.maxPowerKw,
    seg.toolDeflectionMm,
    schedule.maxDeflectionMm,
  );

  return {
    progress01: clamped01,
    moveIndex,
    totalMoves,
    currentMoveKind: seg.kind,
    elapsedTimeS,
    remainingTimeS,
    totalEstimatedTimeS: schedule.totalEstimatedTimeS,
    feedMmPerMin: seg.feedMmPerMin,
    spindleRpm: seg.spindleRpm,
    feedIsAssumed: seg.feedIsAssumed,
    spindleIsAssumed: seg.spindleIsAssumed,
    cuttingForceN: seg.kind === 'rapid' ? 0 : seg.cuttingForceN,
    cuttingPowerKw: seg.kind === 'rapid' ? 0 : seg.cuttingPowerKw,
    toolDeflectionMm: seg.kind === 'rapid' ? 0 : seg.toolDeflectionMm,
    maxPowerKw: schedule.maxPowerKw,
    maxDeflectionMm: schedule.maxDeflectionMm,
    powerWarning: loadStatus.powerWarning,
    deflectionWarning: loadStatus.deflectionWarning,
    warning: loadStatus.warning,
    assumptions: schedule.assumptions,
    assumptionSummary: schedule.assumptionSummary,
  };
}

/** Formats seconds as `mm:ss` (e.g., `01:05`), clamping negative or non-finite values to `00:00`. */
export function formatCamDurationMmSs(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
