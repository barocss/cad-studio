import {
  analyzeSheetBendSpringback,
  SHEET_FORMING_MATERIALS,
  type SheetBendSpringbackResult,
  type SheetFormingMaterialId,
} from '@barocss/cad-cae';
import {
  bendAllowance,
  simulateBendSequence,
  type BendSequenceSimulationResult,
  type PressBrakeToolingSpec,
} from '@barocss/cad-sheet';

type BendSequenceEnclosureSpec = Parameters<typeof simulateBendSequence>[0];
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';

export type SeesawMaterialId = SheetFormingMaterialId;

export const SEESAW_MATERIAL_OPTIONS: readonly {
  readonly id: SeesawMaterialId;
  readonly name: string;
  readonly yieldStrengthMPa: number;
  readonly elasticModulusMPa: number;
}[] = (Object.keys(SHEET_FORMING_MATERIALS) as SeesawMaterialId[]).map(id => {
  const mat = SHEET_FORMING_MATERIALS[id];
  return {
    id,
    name: mat.name,
    yieldStrengthMPa: mat.yieldStrengthMPa,
    elasticModulusMPa: mat.elasticModulusMPa,
  };
});

export interface SeesawBendingParams {
  readonly materialId: SeesawMaterialId;
  /** Sheet thickness in mm (default: 1.5). */
  readonly thicknessMm: number;
  /** Mandrel / punch pin inside radius in mm (default: 8). */
  readonly pinRadiusMm: number;
  /** Sheet strip width along bend axis in mm (default: 32). */
  readonly stripWidthMm: number;
  /** Return spring stiffness per side in N/mm (default: 18). */
  readonly springStiffnessNPerMm: number;
  /** Target loaded curl angle in degrees (default: 360, range 30..360). */
  readonly targetCurlAngleDeg: number;
  /** Neutral-axis K-factor (default: 0.42). */
  readonly kFactor: number;
  /** Total playback cycle duration in seconds (default: 3.0). */
  readonly cycleDurationS: number;
  /** Fraction of normalized stroke u in [0, 1] spent loading before springback unload (default: 0.8). */
  readonly loadingFraction: number;
}

export const DEFAULT_SEESAW_BENDING_PARAMS: SeesawBendingParams = {
  materialId: 'dc04-mild-steel',
  thicknessMm: 1.5,
  pinRadiusMm: 8,
  stripWidthMm: 32,
  springStiffnessNPerMm: 18,
  targetCurlAngleDeg: 360,
  kFactor: 0.42,
  cycleDurationS: 3.0,
  loadingFraction: 0.8,
};

export interface SeesawDieGeometry {
  readonly pivotXMm: number;
  readonly pivotZMm: number;
  readonly dieBaseWidthMm: number;
  readonly dieBaseHeightMm: number;
  readonly punchStartZMm: number;
  readonly punchStrokeMaxMm: number;
  readonly maxRockerSwingDeg: number;
  readonly springRestLengthMm: number;
  readonly springMaxCompressionMm: number;
  readonly totalStripLengthMm: number;
  readonly flatLeadInMm: number;
}

export interface SeesawSpringbackSummary {
  readonly provenance: 'analytical_phase1';
  readonly materialId: SeesawMaterialId;
  readonly materialName: string;
  readonly springbackFactorKs: number;
  readonly loadedPeakAngleDeg: number;
  readonly springbackAngleDeg: number;
  readonly unloadedCurlAngleDeg: number;
  readonly compensatedTargetAngleDeg: number;
  readonly unloadedInsideRadiusMm: number;
  readonly minBendRadiusMm: number;
  readonly passesMinBendRadius: boolean;
  readonly purelyElasticWarning: boolean;
  readonly pressForceKN: number;
  readonly pressTonnageTonf: number;
  readonly rawResult: SheetBendSpringbackResult;
}

export type SeesawCyclePhase = 'loading' | 'springback';

export interface SeesawKinematicFrame {
  readonly u: number;
  readonly timeS: number;
  readonly phase: SeesawCyclePhase;
  /** Punch center Z position in mm. */
  readonly punchZMm: number;
  /** Punch downward stroke displacement from top dead center in mm. */
  readonly punchDisplacementMm: number;
  /** Left rocker pivot angle in degrees (+CCW inward). */
  readonly rockerLeftDeg: number;
  /** Right rocker pivot angle in degrees (-CW inward, symmetric to left). */
  readonly rockerRightDeg: number;
  /** Symmetric rocker swing magnitude in degrees. */
  readonly rockerAbsDeg: number;
  /** Return spring compression delta in mm (per side). */
  readonly springCompressionMm: number;
  /** Current return spring anchor distance in mm. */
  readonly springLengthMm: number;
  /** Return spring force per side in N (linear proxy F = k * dx). */
  readonly springForcePerSideN: number;
  /** Total return spring force (both sides) in N. */
  readonly springForceTotalN: number;
  /** Instantaneous sheet-metal strip curl angle in degrees. */
  readonly curlAngleDeg: number;
  /** Wrapped neutral-axis arc length around the mandrel pin in mm. */
  readonly wrappedArcLengthMm: number;
  /** Remaining flat leg length on each side of the strip in mm. */
  readonly flatLegLengthMm: number;
  /** Total neutral-axis strip length check (wrapped + 2 * flatLeg) in mm. */
  readonly totalStripLengthMm: number;
  /** Estimated instantaneous press force in kN. */
  readonly pressForceKN: number;
}

export interface SeesawBendingCycleResult {
  readonly params: SeesawBendingParams;
  readonly geometry: SeesawDieGeometry;
  readonly springback: SeesawSpringbackSummary;
  readonly frames: readonly SeesawKinematicFrame[];
  readonly peakPressForceKN: number;
  readonly peakSpringForceN: number;
}

export interface SeesawBendSequencePlaybackState {
  readonly enclosure: BendSequenceEnclosureSpec;
  readonly tooling: PressBrakeToolingSpec;
  readonly order: readonly string[];
  readonly simulation: BendSequenceSimulationResult;
  readonly activeStepIndex: number;
}

/**
 * Clamp normalized stroke parameter `u` into `[0, 1]`.
 * Mirrors `StudioPlaybackTimeScale.antt: seesaw_stroke_clamped`.
 */
export function clampSeesawStroke(u: number): number {
  if (!Number.isFinite(u) || u <= 0) return 0;
  if (u >= 1) return 1;
  return u;
}

/**
 * Compute symmetric twin rocker angles `(leftDeg, rightDeg)` bounded by `[0, maxSwingDeg]`.
 * Mirrors `StudioPlaybackTimeScale.antt: seesaw_rocker_symmetry`.
 */
export function computeSeesawRockerAngles(
  progress01: number,
  maxSwingDeg: number,
): { readonly leftDeg: number; readonly rightDeg: number; readonly absDeg: number } {
  const safeProgress = clampSeesawStroke(progress01);
  const safeMax = Number.isFinite(maxSwingDeg) && maxSwingDeg > 0 ? maxSwingDeg : 0;
  const rawAbs = Math.min(safeMax, Number((safeMax * safeProgress).toFixed(4)) || 0);
  const absDeg = rawAbs > 0 ? rawAbs : 0;
  return {
    leftDeg: absDeg,
    rightDeg: absDeg === 0 ? 0 : -absDeg,
    absDeg,
  };
}

/**
 * Compute unloaded final curl angle after elastic springback relaxation,
 * guaranteed `0 <= unloadedAngle <= loadedPeakDeg`.
 * Mirrors `StudioPlaybackTimeScale.antt: seesaw_springback_reduces_angle`.
 */
export function computeSeesawUnloadedAngle(
  loadedPeakDeg: number,
  springbackDeg: number,
): number {
  const safePeak = Number.isFinite(loadedPeakDeg) && loadedPeakDeg > 0 ? loadedPeakDeg : 0;
  const safeSpringback = Number.isFinite(springbackDeg) && springbackDeg > 0 ? springbackDeg : 0;
  return Math.max(0, safePeak - Math.min(safePeak, safeSpringback));
}

export function sanitizeSeesawBendingParams(
  partial?: Partial<SeesawBendingParams>,
): SeesawBendingParams {
  const materialId: SeesawMaterialId =
    partial?.materialId && partial.materialId in SHEET_FORMING_MATERIALS
      ? partial.materialId
      : DEFAULT_SEESAW_BENDING_PARAMS.materialId;
  const clampNum = (v: number | undefined, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  return {
    materialId,
    thicknessMm: clampNum(partial?.thicknessMm, DEFAULT_SEESAW_BENDING_PARAMS.thicknessMm, 0.2, 12),
    pinRadiusMm: clampNum(partial?.pinRadiusMm, DEFAULT_SEESAW_BENDING_PARAMS.pinRadiusMm, 1, 60),
    stripWidthMm: clampNum(partial?.stripWidthMm, DEFAULT_SEESAW_BENDING_PARAMS.stripWidthMm, 5, 300),
    springStiffnessNPerMm: clampNum(
      partial?.springStiffnessNPerMm,
      DEFAULT_SEESAW_BENDING_PARAMS.springStiffnessNPerMm,
      1,
      500,
    ),
    targetCurlAngleDeg: clampNum(
      partial?.targetCurlAngleDeg,
      DEFAULT_SEESAW_BENDING_PARAMS.targetCurlAngleDeg,
      30,
      360,
    ),
    kFactor: clampNum(partial?.kFactor, DEFAULT_SEESAW_BENDING_PARAMS.kFactor, 0.2, 0.5),
    cycleDurationS: clampNum(partial?.cycleDurationS, DEFAULT_SEESAW_BENDING_PARAMS.cycleDurationS, 0.5, 15),
    loadingFraction: clampNum(partial?.loadingFraction, DEFAULT_SEESAW_BENDING_PARAMS.loadingFraction, 0.5, 0.95),
  };
}

export function deriveSeesawDieGeometry(params: SeesawBendingParams): SeesawDieGeometry {
  const fullArcRad = (params.targetCurlAngleDeg * Math.PI) / 180;
  const fullWrappedArcMm = bendAllowance(
    fullArcRad,
    params.pinRadiusMm,
    params.thicknessMm,
    params.kFactor,
  );
  const flatLeadInMm = Math.max(6, params.pinRadiusMm * 0.75);
  const totalStripLengthMm = fullWrappedArcMm + 2 * flatLeadInMm;

  const pivotXMm = params.pinRadiusMm + params.thicknessMm + 14;
  const dieBaseHeightMm = 14;
  const pivotZMm = dieBaseHeightMm + 10;
  const dieBaseWidthMm = Math.max(76, (pivotXMm + 18) * 2);
  const punchStartZMm = pivotZMm + params.pinRadiusMm + params.thicknessMm + 22;
  const punchStrokeMaxMm = params.pinRadiusMm * 1.8 + params.thicknessMm * 2 + 14;
  const maxRockerSwingDeg = Math.min(72, Math.max(25, (params.targetCurlAngleDeg / 360) * 65));
  const springRestLengthMm = 20;
  const springMaxCompressionMm = Math.min(12, maxRockerSwingDeg * 0.16);

  return {
    pivotXMm,
    pivotZMm,
    dieBaseWidthMm,
    dieBaseHeightMm,
    punchStartZMm,
    punchStrokeMaxMm,
    maxRockerSwingDeg,
    springRestLengthMm,
    springMaxCompressionMm,
    totalStripLengthMm,
    flatLeadInMm,
  };
}

/**
 * Evaluates analytical Gardiner springback & press-brake tonnage using `@barocss/cad-cae`.
 * Handles curl angles above 180° by querying the SDK at `min(180, targetCurlAngleDeg)` for
 * exact material `Ks`, `minBendRadiusMM`, and `bendingForceN`, then projecting elastic recovery
 * over the full curl arc with elastic-regime guard (`x >= 0.5`).
 */
export function evaluateSeesawSpringback(params: SeesawBendingParams): SeesawSpringbackSummary {
  const sanitized = sanitizeSeesawBendingParams(params);
  const clampedQueryAngle = Math.min(180, Math.max(1, sanitized.targetCurlAngleDeg));
  const raw = analyzeSheetBendSpringback({
    material: sanitized.materialId,
    thicknessMM: sanitized.thicknessMm,
    insideRadiusMM: sanitized.pinRadiusMm,
    targetBendAngleDeg: clampedQueryAngle,
    bendLengthMM: sanitized.stripWidthMm,
  });

  const mat = SHEET_FORMING_MATERIALS[sanitized.materialId];
  const gardinerX =
    (3 * (sanitized.pinRadiusMm + sanitized.thicknessMm * 0.5) * mat.yieldStrengthMPa) /
    Math.max(1e-6, mat.elasticModulusMPa * sanitized.thicknessMm);
  const purelyElasticWarning = raw.purelyElasticWarning || gardinerX >= 0.5;
  const ks = Math.min(1, Math.max(0.05, raw.springbackFactorKs));

  const loadedPeakAngleDeg = sanitized.targetCurlAngleDeg;
  const springbackAngleDeg = Number((loadedPeakAngleDeg * (1 - ks)).toFixed(3));
  const unloadedCurlAngleDeg = Number(
    computeSeesawUnloadedAngle(loadedPeakAngleDeg, springbackAngleDeg).toFixed(3),
  );
  const compensatedTargetAngleDeg = Number((loadedPeakAngleDeg / ks).toFixed(3));
  const unloadedInsideRadiusMm = Number(
    Math.max(
      sanitized.pinRadiusMm,
      (sanitized.pinRadiusMm + sanitized.thicknessMm * 0.5) / ks - sanitized.thicknessMm * 0.5,
    ).toFixed(3),
  );

  // Full-ring seesaw curl engages two bend zones symmetrically as wrap exceeds 180°
  const curlForceMultiplier = 1 + Math.max(0, sanitized.targetCurlAngleDeg - 180) / 360;
  const pressForceKN = Number(((raw.bendingForceN * curlForceMultiplier) / 1000).toFixed(3));
  const pressTonnageTonf = Number((raw.bendingTonnageMetricTonnes * curlForceMultiplier).toFixed(3));

  return {
    provenance: 'analytical_phase1',
    materialId: sanitized.materialId,
    materialName: raw.materialName,
    springbackFactorKs: Number(ks.toFixed(5)),
    loadedPeakAngleDeg,
    springbackAngleDeg,
    unloadedCurlAngleDeg,
    compensatedTargetAngleDeg,
    unloadedInsideRadiusMm,
    minBendRadiusMm: Number(raw.minBendRadiusMM.toFixed(3)),
    passesMinBendRadius: raw.passesMinBendRadius,
    purelyElasticWarning,
    pressForceKN,
    pressTonnageTonf,
    rawResult: raw,
  };
}

/**
 * Evaluates a single normalized stroke sample `u ∈ [0, 1]` of the Seesaw Bending Die cycle:
 *   - `u ∈ [0, loadingFraction]`: punch descends, rockers pivot inward symmetrically,
 *     return springs compress monotonically, strip curls around pin conserving neutral arc length.
 *   - `u ∈ (loadingFraction, 1]`: punch retracts, return springs relax rockers,
 *     strip relaxes elastically by `springback.springbackAngleDeg`.
 */
export function evaluateSeesawFrameAt(
  params: SeesawBendingParams,
  geometry: SeesawDieGeometry,
  springback: SeesawSpringbackSummary,
  rawU: number,
): SeesawKinematicFrame {
  const u = clampSeesawStroke(rawU);
  const timeS = Number((u * params.cycleDurationS).toFixed(4));
  const loadFrac = params.loadingFraction;

  if (u <= loadFrac) {
    const p = loadFrac > 1e-9 ? u / loadFrac : 1;
    // Smooth monotonic S-curve (0 -> 1) preserving strict monotonicity for spring force & curl angle
    const s = 0.5 - 0.5 * Math.cos(Math.PI * p);
    const punchDisplacementMm = Number((geometry.punchStrokeMaxMm * s).toFixed(4));
    const punchZMm = Number((geometry.punchStartZMm - punchDisplacementMm).toFixed(4));
    const rockers = computeSeesawRockerAngles(s, geometry.maxRockerSwingDeg);
    const springCompressionMm = Number((geometry.springMaxCompressionMm * s).toFixed(4));
    const springLengthMm = Number((geometry.springRestLengthMm - springCompressionMm).toFixed(4));
    const springForcePerSideN = Number((params.springStiffnessNPerMm * springCompressionMm).toFixed(3));
    const springForceTotalN = Number((springForcePerSideN * 2).toFixed(3));

    const curlAngleDeg = Number((params.targetCurlAngleDeg * s).toFixed(4));
    const wrappedArcLengthMm =
      curlAngleDeg > 1e-6
        ? bendAllowance((curlAngleDeg * Math.PI) / 180, params.pinRadiusMm, params.thicknessMm, params.kFactor)
        : 0;
    const flatLegLengthMm = Math.max(0, (geometry.totalStripLengthMm - wrappedArcLengthMm) * 0.5);
    const totalStripLengthMm = wrappedArcLengthMm + 2 * flatLegLengthMm;

    const formingForceKN = s > 1e-6 ? springback.pressForceKN * (0.2 + 0.8 * Math.sin(s * Math.PI * 0.5)) : 0;
    const pressForceKN = Number((formingForceKN + springForceTotalN / 1000).toFixed(3));

    return {
      u,
      timeS,
      phase: 'loading',
      punchZMm,
      punchDisplacementMm,
      rockerLeftDeg: rockers.leftDeg,
      rockerRightDeg: rockers.rightDeg,
      rockerAbsDeg: rockers.absDeg,
      springCompressionMm,
      springLengthMm,
      springForcePerSideN,
      springForceTotalN,
      curlAngleDeg,
      wrappedArcLengthMm: Number(wrappedArcLengthMm.toFixed(4)),
      flatLegLengthMm: Number(flatLegLengthMm.toFixed(4)),
      totalStripLengthMm: Number(totalStripLengthMm.toFixed(4)),
      pressForceKN,
    };
  }

  // Unloading / springback phase: u in (loadFrac, 1]
  const unloadSpan = Math.max(1e-9, 1 - loadFrac);
  const r = clampSeesawStroke((u - loadFrac) / unloadSpan);
  const smoothR = 0.5 - 0.5 * Math.cos(Math.PI * r);

  const punchDisplacementMm = Number((geometry.punchStrokeMaxMm * (1 - 0.65 * smoothR)).toFixed(4));
  const punchZMm = Number((geometry.punchStartZMm - punchDisplacementMm).toFixed(4));
  const rockerScale = 1 - 0.85 * smoothR;
  const rockers = computeSeesawRockerAngles(rockerScale, geometry.maxRockerSwingDeg);
  const springCompressionMm = Number((geometry.springMaxCompressionMm * rockerScale).toFixed(4));
  const springLengthMm = Number((geometry.springRestLengthMm - springCompressionMm).toFixed(4));
  const springForcePerSideN = Number((params.springStiffnessNPerMm * springCompressionMm).toFixed(3));
  const springForceTotalN = Number((springForcePerSideN * 2).toFixed(3));

  const curlAngleDeg = Number(
    computeSeesawUnloadedAngle(params.targetCurlAngleDeg, springback.springbackAngleDeg * smoothR).toFixed(4),
  );
  const wrappedArcLengthMm =
    curlAngleDeg > 1e-6
      ? bendAllowance((curlAngleDeg * Math.PI) / 180, params.pinRadiusMm, params.thicknessMm, params.kFactor)
      : 0;
  const flatLegLengthMm = Math.max(0, (geometry.totalStripLengthMm - wrappedArcLengthMm) * 0.5);
  const totalStripLengthMm = wrappedArcLengthMm + 2 * flatLegLengthMm;
  const pressForceKN = Number(((springForceTotalN / 1000) * (1 - smoothR)).toFixed(3));

  return {
    u,
    timeS,
    phase: 'springback',
    punchZMm,
    punchDisplacementMm,
    rockerLeftDeg: rockers.leftDeg,
    rockerRightDeg: rockers.rightDeg,
    rockerAbsDeg: rockers.absDeg,
    springCompressionMm,
    springLengthMm,
    springForcePerSideN,
    springForceTotalN,
    curlAngleDeg,
    wrappedArcLengthMm: Number(wrappedArcLengthMm.toFixed(4)),
    flatLegLengthMm: Number(flatLegLengthMm.toFixed(4)),
    totalStripLengthMm: Number(totalStripLengthMm.toFixed(4)),
    pressForceKN,
  };
}

/**
 * Solves the complete Phase 1 Seesaw Bending Die kinematic cycle over `u ∈ [0, 1]`.
 */
export function solveSeesawBendingCycle(
  partialParams?: Partial<SeesawBendingParams>,
  sampleCount = 81,
): SeesawBendingCycleResult {
  const params = sanitizeSeesawBendingParams(partialParams);
  const geometry = deriveSeesawDieGeometry(params);
  const springback = evaluateSeesawSpringback(params);
  const count = Math.max(11, Math.min(401, Math.round(sampleCount)));

  const frames: SeesawKinematicFrame[] = [];
  let peakPressForceKN = 0;
  let peakSpringForceN = 0;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const frame = evaluateSeesawFrameAt(params, geometry, springback, u);
    frames.push(frame);
    if (frame.pressForceKN > peakPressForceKN) peakPressForceKN = frame.pressForceKN;
    if (frame.springForceTotalN > peakSpringForceN) peakSpringForceN = frame.springForceTotalN;
  }

  return {
    params,
    geometry,
    springback,
    frames,
    peakPressForceKN: Number(peakPressForceKN.toFixed(3)),
    peakSpringForceN: Number(peakSpringForceN.toFixed(3)),
  };
}

/**
 * Evaluates press-brake 3D bend-sequence playback using `@barocss/cad-sheet`'s `simulateBendSequence`.
 */
export function evaluateSeesawBendSequence(
  params: SeesawBendingParams,
  customOrder?: readonly string[],
): SeesawBendSequencePlaybackState {
  const sanitized = sanitizeSeesawBendingParams(params);
  const baseWidthMM = Math.max(60, sanitized.stripWidthMm * 2.4);
  const baseDepthMM = Math.max(48, sanitized.pinRadiusMm * 6);
  const flangeH = Math.max(18, sanitized.pinRadiusMm * 2.5);
  const enclosure: BendSequenceEnclosureSpec = {
    baseWidthMM,
    baseDepthMM,
    flanges: [
      { id: 'front-wall', side: 'front', heightMM: flangeH, angleDeg: 90 },
      { id: 'back-wall', side: 'back', heightMM: flangeH, angleDeg: 90 },
      { id: 'left-ear', side: 'left', heightMM: Math.round(flangeH * 0.85), angleDeg: 90 },
      { id: 'right-ear', side: 'right', heightMM: Math.round(flangeH * 0.85), angleDeg: 90 },
    ],
  };
  const tooling: PressBrakeToolingSpec = {
    punchHeightMM: Math.max(45, flangeH * 1.9),
    punchBodyWidthMM: Math.max(18, sanitized.pinRadiusMm * 2),
    gooseneckReliefMM: Math.max(12, sanitized.pinRadiusMm * 1.5),
    dieOpeningMM: Math.max(8, sanitized.thicknessMm * 8),
  };
  const order = customOrder && customOrder.length === 4
    ? [...customOrder]
    : ['front-wall', 'back-wall', 'left-ear', 'right-ear'];
  const simulation = simulateBendSequence(enclosure, order, tooling);
  return {
    enclosure,
    tooling,
    order,
    simulation,
    activeStepIndex: 0,
  };
}

/**
 * Builds a 6-body 3D Seesaw Bending Die assembly `StudioDoc` ready for 1-click loading into the viewport:
 *   - Body 0: Die Base Block (stationary)
 *   - Body 1: Vertical Punch & Mandrel Pin (translates along -Z)
 *   - Body 2: Left Seesaw Rocker Jaw (pivots CCW around left hinge pin)
 *   - Body 3: Right Seesaw Rocker Jaw (pivots CW around right hinge pin)
 *   - Body 4: Return Springs Proxy (left & right coil spring columns)
 *   - Body 5: Flat Sheet-Metal Strip Blank (curls around mandrel pin)
 */
export function createSeesawBendingDieDoc(
  partialParams?: Partial<SeesawBendingParams>,
): StudioDoc {
  const params = sanitizeSeesawBendingParams(partialParams);
  const geom = deriveSeesawDieGeometry(params);
  const halfW = geom.dieBaseWidthMm * 0.5;
  const halfStripW = params.stripWidthMm * 0.5;
  const dieDepthHalf = Math.max(14, halfStripW + 6);

  let doc = emptyDoc();

  // Body 0: Die Base Block (Z: 0 -> dieBaseHeightMm)
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-halfW, -dieDepthHalf],
    max: [halfW, dieDepthHalf],
  });
  doc = withNode(doc, {
    kind: 'extrude',
    sketch: 0,
    height: geom.dieBaseHeightMm,
  });

  // Body 1: Mandrel Punch Pin (cylindrical pin centered at X=0, Z=punchStartZMm)
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'circle',
    center: [0, 0],
    radius: params.pinRadiusMm,
    plane: {
      origin: [0, -dieDepthHalf, geom.punchStartZMm],
      normal: [0, 1, 0],
      xAxis: [1, 0, 0],
    },
  });
  doc = withNode(doc, {
    kind: 'extrude',
    sketch: 2,
    height: dieDepthHalf * 2,
  });

  // Body 2: Left Seesaw Rocker Jaw (hinged near -pivotXMm, pivotZMm)
  const rockerSpanX = Math.max(16, geom.pivotXMm - params.pinRadiusMm * 0.35);
  const rockerThickZ = 10;
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-geom.pivotXMm - 10, -dieDepthHalf * 0.85],
    max: [-geom.pivotXMm + rockerSpanX, dieDepthHalf * 0.85],
    plane: {
      origin: [0, 0, geom.pivotZMm - rockerThickZ * 0.5],
      normal: [0, 0, 1],
      xAxis: [1, 0, 0],
    },
  });
  doc = withNode(doc, {
    kind: 'extrude',
    sketch: 4,
    height: rockerThickZ,
  });

  // Body 3: Right Seesaw Rocker Jaw (symmetric mirror of Left Rocker)
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [geom.pivotXMm - rockerSpanX, -dieDepthHalf * 0.85],
    max: [geom.pivotXMm + 10, dieDepthHalf * 0.85],
    plane: {
      origin: [0, 0, geom.pivotZMm - rockerThickZ * 0.5],
      normal: [0, 0, 1],
      xAxis: [1, 0, 0],
    },
  });
  doc = withNode(doc, {
    kind: 'extrude',
    sketch: 6,
    height: rockerThickZ,
  });

  // Body 4: Return Spring Visual Proxy (positioned under rocker outer wing)
  const springRadius = 4.2;
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'circle',
    center: [-geom.pivotXMm - 4, 0],
    radius: springRadius,
    plane: {
      origin: [0, 0, geom.dieBaseHeightMm],
      normal: [0, 0, 1],
      xAxis: [1, 0, 0],
    },
  });
  doc = withNode(doc, {
    kind: 'extrude',
    sketch: 8,
    height: Math.max(8, geom.pivotZMm - geom.dieBaseHeightMm),
  });

  // Body 5: Sheet-Metal Strip Blank resting atop the twin rockers
  const halfStripL = Math.min(halfW * 1.15, geom.totalStripLengthMm * 0.5);
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-halfStripL, -halfStripW],
    max: [halfStripL, halfStripW],
    plane: {
      origin: [0, 0, geom.pivotZMm + rockerThickZ * 0.5 + 0.5],
      normal: [0, 0, 1],
      xAxis: [1, 0, 0],
    },
  });
  doc = withNode(doc, {
    kind: 'extrude',
    sketch: 10,
    height: params.thicknessMm,
  });

  return {
    ...doc,
    parameters: {
      ...(doc.parameters ?? {}),
      seesawDieVersion: 1,
      seesawPinRadiusMm: params.pinRadiusMm,
      seesawThicknessMm: params.thicknessMm,
      seesawStripWidthMm: params.stripWidthMm,
      seesawTargetCurlDeg: params.targetCurlAngleDeg,
    },
  };
}

function buildTranslationMatrix(dx: number, dy: number, dz: number): Float64Array {
  const m = new Float64Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  m[12] = dx;
  m[13] = dy;
  m[14] = dz;
  return m;
}

function buildPivotYMatrix(
  pivot: readonly [number, number, number],
  angleRad: number,
  dzOffset = 0,
): Float64Array {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const [px, , pz] = pivot;
  // T(pivot + [0, 0, dzOffset]) * Ry(angleRad) * T(-pivot)
  const tx = px - (c * px + s * pz);
  const tz = pz + dzOffset - (-s * px + c * pz);
  const m = new Float64Array(16);
  m[0] = c;
  m[2] = -s;
  m[5] = 1;
  m[8] = s;
  m[10] = c;
  m[12] = tx;
  m[14] = tz;
  m[15] = 1;
  return m;
}

function buildSpringScaleZMatrix(baseZ: number, scaleZ: number): Float64Array {
  const clampedScale = Math.max(0.25, Math.min(1.25, scaleZ));
  const m = new Float64Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = clampedScale;
  m[14] = baseZ * (1 - clampedScale);
  m[15] = 1;
  return m;
}

/**
 * Converts a Seesaw Bending Die kinematic frame into a `<Viewport transforms={...} />` map
 * for live 3D animation of the die base, descending punch, twin pivoting rockers, return spring,
 * and curling sheet-metal strip.
 */
export function buildSeesawViewportTransforms(
  cycle: SeesawBendingCycleResult,
  rawU: number,
  bodies: readonly BodyResult[],
): Map<number, Float64Array> | null {
  if (bodies.length === 0) return null;
  const frame = evaluateSeesawFrameAt(cycle.params, cycle.geometry, cycle.springback, rawU);
  const map = new Map<number, Float64Array>();
  const { pivotXMm, pivotZMm, dieBaseHeightMm, springRestLengthMm } = cycle.geometry;

  if (bodies.length >= 6) {
    // Full 6-body Seesaw Bending Die assembly
    map.set(0, buildTranslationMatrix(0, 0, 0)); // Die Base (fixed)
    map.set(1, buildTranslationMatrix(0, 0, -frame.punchDisplacementMm)); // Punch descends
    map.set(2, buildPivotYMatrix([-pivotXMm, 0, pivotZMm], (frame.rockerLeftDeg * Math.PI) / 180)); // Left Rocker
    map.set(3, buildPivotYMatrix([pivotXMm, 0, pivotZMm], (frame.rockerRightDeg * Math.PI) / 180)); // Right Rocker
    map.set(4, buildSpringScaleZMatrix(dieBaseHeightMm, frame.springLengthMm / Math.max(1, springRestLengthMm))); // Spring proxy
    // Sheet strip descends with the punch throat as it wraps around the mandrel
    map.set(5, buildTranslationMatrix(0, 0, -frame.punchDisplacementMm * 0.55));
    return map;
  }

  // Graceful fallback for arbitrary user documents with 1..5 bodies
  for (let i = 0; i < bodies.length; i++) {
    if (i === 0) {
      map.set(i, buildTranslationMatrix(0, 0, -frame.punchDisplacementMm * 0.5));
    } else if (i % 2 === 1) {
      map.set(i, buildPivotYMatrix([-pivotXMm, 0, pivotZMm], (frame.rockerLeftDeg * Math.PI) / 180));
    } else {
      map.set(i, buildPivotYMatrix([pivotXMm, 0, pivotZMm], (frame.rockerRightDeg * Math.PI) / 180));
    }
  }
  return map;
}
