export type FeaMeshSourceKind = 'voxel' | 'tet' | 'bounding-box';

export interface ModalMeshMassInput {
  readonly meshSource: FeaMeshSourceKind;
  readonly meshVolumeMm3: number;
  readonly actualVolumeMm3: number;
  readonly densityKgPerM3: number;
  readonly toleranceRatio?: number;
}

export interface ModalMeshMassCheck {
  readonly meshMassG: number;
  readonly actualMassG: number;
  readonly relativeErrorRatio: number;
  readonly matchesActualMass: boolean;
  readonly isBoundingBoxApproximation: boolean;
  readonly warningCode: 'NONE' | 'BOUNDING_BOX_APPROX' | 'MASS_MISMATCH';
}

export interface ModalConstraintBinding {
  readonly selectedFaceIds: readonly string[];
  readonly fallbackPlane: 'min-x' | 'min-y' | 'min-z';
}

export interface ResolvedModalConstraints {
  readonly source: 'selected-faces' | 'fallback-plane';
  readonly faceIds: readonly string[];
  readonly fallbackPlane?: 'min-x' | 'min-y' | 'min-z';
}

/**
 * Converts volume (mm^3) and density (kg/m^3) into mass in grams.
 * 1 mm^3 = 1e-9 m^3, 1 kg = 1e3 g => factor = 1e-6.
 */
export function computeMassGrams(volumeMm3: number, densityKgPerM3: number): number {
  if (!Number.isFinite(volumeMm3) || !Number.isFinite(densityKgPerM3) || volumeMm3 <= 0 || densityKgPerM3 <= 0) {
    return 0;
  }
  return volumeMm3 * densityKgPerM3 * 1e-6;
}

/**
 * Compares the FEA mesh mass used by modal/buckling analysis against the real B-Rep mass
 * so bounding-box volume overestimation (e.g. ignoring holes) is surfaced clearly.
 */
export function evaluateModalMeshMass(input: ModalMeshMassInput): ModalMeshMassCheck {
  const tolerance = input.toleranceRatio ?? 0.05;
  const meshMassG = computeMassGrams(input.meshVolumeMm3, input.densityKgPerM3);
  const actualMassG = computeMassGrams(input.actualVolumeMm3, input.densityKgPerM3);
  const relativeErrorRatio = actualMassG > 0 ? Math.abs(meshMassG - actualMassG) / actualMassG : 0;
  const isBoundingBoxApproximation = input.meshSource === 'bounding-box';
  const matchesActualMass = !isBoundingBoxApproximation && relativeErrorRatio <= tolerance;

  let warningCode: ModalMeshMassCheck['warningCode'] = 'NONE';
  if (isBoundingBoxApproximation) {
    warningCode = 'BOUNDING_BOX_APPROX';
  } else if (relativeErrorRatio > tolerance) {
    warningCode = 'MASS_MISMATCH';
  }

  return {
    meshMassG,
    actualMassG,
    relativeErrorRatio,
    matchesActualMass,
    isBoundingBoxApproximation,
    warningCode,
  };
}

/**
 * Prefers user-selected fixed faces for modal/buckling constraints rather than
 * silently falling back to the min-X bounding plane.
 */
export function resolveModalConstraintBinding(binding: ModalConstraintBinding): ResolvedModalConstraints {
  const faceIds = binding.selectedFaceIds.map(id => id.trim()).filter(id => id.length > 0);
  if (faceIds.length > 0) {
    return { source: 'selected-faces', faceIds };
  }
  return {
    source: 'fallback-plane',
    faceIds: [],
    fallbackPlane: binding.fallbackPlane,
  };
}

export {
  diffAnalysisSnapshots,
  evaluateAnalysisFreshness,
  reconcileAnalysisResultOnInputChange,
  type AnalysisFreshnessEvaluation,
  type AnalysisInputSnapshot,
  type AnalysisKind,
  type AnalysisResultEntry,
  type FreshnessLocale,
  type FreshnessStatus,
  type InvalidationReason,
} from '../utils/analysisResultFreshness';
