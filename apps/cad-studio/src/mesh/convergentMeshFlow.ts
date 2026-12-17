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
      readonly reasons: readonly string[];
    };

/**
 * Checks whether a scan/imported mesh body can be safely converted into a solid B-Rep body.
 * Refuses invalid/non-watertight meshes with explicit, user-readable reasons instead of
 * emitting silent invalid geometry.
 */
export function checkMeshToSolidEligibility(input: MeshConversionInput): MeshConversionEligibility {
  const reasons: string[] = [];
  if (!input.bodyId.trim()) reasons.push('Select a mesh body to convert.');
  if (!Number.isInteger(input.triangleCount) || input.triangleCount < 4) {
    reasons.push('Mesh must contain at least 4 triangles to enclose a solid volume.');
  }
  if (!input.isWatertight) {
    reasons.push('Mesh is open (not watertight). Repair holes before converting to a solid.');
  }
  if (input.nonManifoldEdgeCount > 0) {
    reasons.push(`Mesh has ${input.nonManifoldEdgeCount} non-manifold edge(s).`);
  }
  const degenerate = input.degenerateTriangleCount ?? 0;
  if (degenerate > 0) {
    reasons.push(`Mesh has ${degenerate} degenerate triangle(s).`);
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
