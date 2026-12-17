import type { MeshDiagnosis } from '@barocss/cad';

export type MeshConversionReasonKey =
  | 'mesh.convert.error.selectBody'
  | 'mesh.convert.error.tooFewTriangles'
  | 'mesh.convert.error.notWatertight'
  | 'mesh.convert.error.nonManifoldEdges'
  | 'mesh.convert.error.degenerateTriangles';

export interface MeshConversionReason {
  readonly key: MeshConversionReasonKey;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface MeshConversionInput {
  readonly bodyId: string;
  readonly triangleCount: number;
  readonly isWatertight: boolean;
  readonly nonManifoldEdgeCount: number;
  readonly degenerateTriangleCount?: number;
}

export type MeshConversionEligibility =
  | {
      readonly ok: true;
      readonly bodyId: string;
      readonly triangleCount: number;
      readonly featureKind: 'convergent-solid';
    }
  | {
      readonly ok: false;
      readonly bodyId: string;
      readonly reasons: readonly MeshConversionReason[];
    };

/**
 * Checks whether a scan/imported mesh body can be safely converted into a solid B-Rep body.
 * Refuses invalid/non-watertight meshes with structured i18n reason keys instead of
 * emitting silent invalid geometry.
 */
export function checkMeshToSolidEligibility(input: MeshConversionInput): MeshConversionEligibility {
  const reasons: MeshConversionReason[] = [];
  if (!input.bodyId.trim()) {
    reasons.push({ key: 'mesh.convert.error.selectBody' });
  }
  if (!Number.isInteger(input.triangleCount) || input.triangleCount < 4) {
    reasons.push({ key: 'mesh.convert.error.tooFewTriangles' });
  }
  if (!input.isWatertight) {
    reasons.push({ key: 'mesh.convert.error.notWatertight' });
  }
  if (input.nonManifoldEdgeCount > 0) {
    reasons.push({
      key: 'mesh.convert.error.nonManifoldEdges',
      params: { count: input.nonManifoldEdgeCount },
    });
  }
  const degenerate = input.degenerateTriangleCount ?? 0;
  if (degenerate > 0) {
    reasons.push({
      key: 'mesh.convert.error.degenerateTriangles',
      params: { count: degenerate },
    });
  }

  if (reasons.length > 0) {
    return { ok: false, bodyId: input.bodyId, reasons };
  }

  return {
    ok: true,
    bodyId: input.bodyId,
    triangleCount: input.triangleCount,
    featureKind: 'convergent-solid',
  };
}

/** Evaluates convergent mesh-to-solid eligibility directly from a kernel `MeshDiagnosis`. */
export function checkMeshDiagnosisEligibility(
  bodyId: string,
  diagnosis: Pick<MeshDiagnosis, 'triangles' | 'closed' | 'nonManifoldEdges' | 'degenerate' | 'duplicates'>,
): MeshConversionEligibility {
  return checkMeshToSolidEligibility({
    bodyId,
    triangleCount: diagnosis.triangles,
    isWatertight: diagnosis.closed,
    nonManifoldEdgeCount: diagnosis.nonManifoldEdges,
    degenerateTriangleCount: diagnosis.degenerate + diagnosis.duplicates,
  });
}
