export type ContactClassification = 'penetration' | 'contact' | 'clear';

export interface InterferencePairSample {
  readonly partA: string;
  readonly partB: string;
  readonly volumeMm3: number;
  readonly penetrationDepthMm: number;
}

export interface ClassifiedInterferencePair extends InterferencePairSample {
  readonly kind: ContactClassification;
}

export interface SampleHomePoseCheck {
  readonly sampleId: string;
  readonly penetrationCount: number;
  readonly contactCount: number;
  readonly clearCount: number;
  readonly isHomePoseClean: boolean;
  readonly penetrations: readonly ClassifiedInterferencePair[];
}

export const DEFAULT_PENETRATION_TOLERANCE_MM = 1e-3;
export const DEFAULT_VOLUME_TOLERANCE_MM3 = 1e-3;

/**
 * Distinguishes real solid penetration from zero-volume touching contact
 * so robot/assembly samples are not falsely flagged on flush faces.
 */
export function classifyInterferencePair(
  pair: InterferencePairSample,
  volumeTolMm3: number = DEFAULT_VOLUME_TOLERANCE_MM3,
  depthTolMm: number = DEFAULT_PENETRATION_TOLERANCE_MM,
): ClassifiedInterferencePair {
  if (pair.volumeMm3 > volumeTolMm3 && pair.penetrationDepthMm > depthTolMm) {
    return { ...pair, kind: 'penetration' };
  }
  if (pair.volumeMm3 >= 0 && pair.penetrationDepthMm <= depthTolMm && pair.volumeMm3 <= volumeTolMm3) {
    return { ...pair, kind: 'contact' };
  }
  return { ...pair, kind: 'clear' };
}

/**
 * Summarizes home-pose interference checks for a sample template (e.g. gear, gripper, gantry).
 */
export function evaluateSampleHomePose(
  sampleId: string,
  pairs: readonly InterferencePairSample[],
  volumeTolMm3: number = DEFAULT_VOLUME_TOLERANCE_MM3,
  depthTolMm: number = DEFAULT_PENETRATION_TOLERANCE_MM,
): SampleHomePoseCheck {
  const classified = pairs.map(p => classifyInterferencePair(p, volumeTolMm3, depthTolMm));
  const penetrations = classified.filter(c => c.kind === 'penetration');
  const contactCount = classified.filter(c => c.kind === 'contact').length;
  const clearCount = classified.filter(c => c.kind === 'clear').length;

  return {
    sampleId,
    penetrationCount: penetrations.length,
    contactCount,
    clearCount,
    isHomePoseClean: penetrations.length === 0,
    penetrations,
  };
}
