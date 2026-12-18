export interface ConvertedPartInstance {
  sourceBodyId: string;
  partName: string;
}

export function unwrapBaseFeatureName(rawName: string): string {
  const match = /^Base feature\s*\((.+)\)$/i.exec(rawName.trim());
  return match ? match[1].trim() : rawName.trim();
}

export function convertBodiesToPartInstances(
  bodies: readonly { id: string; name: string }[],
): ConvertedPartInstance[] {
  const seen = new Set<string>();
  const instances: ConvertedPartInstance[] = [];
  for (const body of bodies) {
    if (seen.has(body.id)) continue;
    seen.add(body.id);
    instances.push({
      sourceBodyId: body.id,
      partName: unwrapBaseFeatureName(body.name),
    });
  }
  return instances;
}
