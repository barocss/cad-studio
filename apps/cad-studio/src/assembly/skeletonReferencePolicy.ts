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
  let sum = 0;
  for (const item of included) {
    if (!Number.isFinite(item.massG) || item.massG < 0) {
      throw new RangeError(
        `Invalid massG (${item.massG}) for item "${item.id}": must be a finite non-negative number`,
      );
    }
    sum += item.massG;
  }
  const totalMassG = Math.round(sum * 100) / 100;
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
