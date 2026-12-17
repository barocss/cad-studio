export type ReferenceChannelPolicy = 'self-only' | 'same-assembly' | 'unrestricted';

export interface AssemblyMassItem {
  id: string;
  massG: number;
  isSkeleton?: boolean;
}

export function excludeSkeletonFromMass(
  items: readonly AssemblyMassItem[],
): { included: AssemblyMassItem[]; totalMassG: number } {
  const included = items.filter((item) => !item.isSkeleton);
  const totalMassG =
    Math.round(
      included.reduce((sum, item) => sum + (Number.isFinite(item.massG) ? Math.max(0, item.massG) : 0), 0) * 100,
    ) / 100;
  return { included, totalMassG };
}

export function checkReferenceChannelAllowed(
  policy: ReferenceChannelPolicy,
  sourceAssemblyId: string,
  targetAssemblyId: string,
  isSelfPart: boolean,
): { allowed: boolean; violationCode: 'REFERENCE_POLICY_VIOLATION' | null } {
  if (policy === 'unrestricted') {
    return { allowed: true, violationCode: null };
  }
  if (policy === 'same-assembly' && sourceAssemblyId === targetAssemblyId) {
    return { allowed: true, violationCode: null };
  }
  if (policy === 'self-only' && isSelfPart) {
    return { allowed: true, violationCode: null };
  }
  return { allowed: false, violationCode: 'REFERENCE_POLICY_VIOLATION' };
}
