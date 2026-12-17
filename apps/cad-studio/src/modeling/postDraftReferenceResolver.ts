export interface FeatureTopologyRef {
  bodyId: string;
  faceId?: string | null;
  sourceRevision: number;
}

export interface TopologyLineageEntry {
  previousBodyId: string;
  nextBodyId: string;
  revision: number;
  faceMap?: Record<string, string>;
}

export type RebindRefResult =
  | { ok: true; ref: FeatureTopologyRef; rebound: boolean }
  | { ok: false; code: 'REFERENCE_MOVED'; missingBodyId: string };

export function resolvePostDraftReference(
  ref: FeatureTopologyRef,
  survivingBodyIds: ReadonlySet<string>,
  lineage: readonly TopologyLineageEntry[],
): RebindRefResult {
  if (survivingBodyIds.has(ref.bodyId)) {
    return { ok: true, ref, rebound: false };
  }

  let currentBodyId = ref.bodyId;
  let currentFaceId = ref.faceId ?? null;
  let latestRevision = ref.sourceRevision;
  const sorted = [...lineage].sort((a, b) => a.revision - b.revision);

  for (const step of sorted) {
    if (step.revision < latestRevision) continue;
    if (step.previousBodyId !== currentBodyId) continue;
    currentBodyId = step.nextBodyId;
    latestRevision = step.revision;
    if (currentFaceId && step.faceMap && step.faceMap[currentFaceId]) {
      currentFaceId = step.faceMap[currentFaceId];
    }
    if (survivingBodyIds.has(currentBodyId)) {
      return {
        ok: true,
        rebound: true,
        ref: {
          bodyId: currentBodyId,
          faceId: currentFaceId,
          sourceRevision: latestRevision,
        },
      };
    }
  }

  return {
    ok: false,
    code: 'REFERENCE_MOVED',
    missingBodyId: ref.bodyId,
  };
}
