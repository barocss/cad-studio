export type FeaMaterialSyncWarningKey =
  | 'simulate.materialSync.overrideWarning'
  | 'simulate.materialSync.fallbackWarning';

export interface FeaMaterialSyncInput {
  readonly partMaterialId: string | null | undefined;
  readonly studyMaterialId: string | null | undefined;
  readonly supportedFeaMaterialIds: readonly string[];
  readonly fallbackMaterialId?: string;
}

export interface FeaMaterialSyncState {
  readonly effectiveMaterialId: string;
  readonly matchesPartMaterial: boolean;
  readonly usedFallback: boolean;
  readonly warningKey: FeaMaterialSyncWarningKey | null;
  readonly warningVars: Readonly<Record<string, string>> | null;
}

/**
 * Reconciles a part's assigned inspector material against the FEA study material list so
 * mismatches or missing elastic properties are surfaced explicitly via i18n keys instead of
 * failing silently.
 */
export function resolveFeaMaterialSync(input: FeaMaterialSyncInput): FeaMaterialSyncState {
  const supported = new Set(input.supportedFeaMaterialIds);
  const partMat = input.partMaterialId?.trim() || null;
  const studyMat = input.studyMaterialId?.trim() || null;
  const fallback = input.fallbackMaterialId ?? input.supportedFeaMaterialIds[0] ?? 'aluminum-6061';

  if (partMat && supported.has(partMat)) {
    if (!studyMat || studyMat === partMat) {
      return {
        effectiveMaterialId: partMat,
        matchesPartMaterial: true,
        usedFallback: false,
        warningKey: null,
        warningVars: null,
      };
    }
    if (supported.has(studyMat)) {
      return {
        effectiveMaterialId: studyMat,
        matchesPartMaterial: false,
        usedFallback: false,
        warningKey: 'simulate.materialSync.overrideWarning',
        warningVars: { partMaterial: partMat, studyMaterial: studyMat },
      };
    }
  }

  if (partMat && !supported.has(partMat)) {
    const chosen = studyMat && supported.has(studyMat) ? studyMat : fallback;
    return {
      effectiveMaterialId: chosen,
      matchesPartMaterial: false,
      usedFallback: true,
      warningKey: 'simulate.materialSync.fallbackWarning',
      warningVars: { partMaterial: partMat, fallbackMaterial: chosen },
    };
  }

  const chosen = studyMat && supported.has(studyMat) ? studyMat : fallback;
  return {
    effectiveMaterialId: chosen,
    matchesPartMaterial: true,
    usedFallback: false,
    warningKey: null,
    warningVars: null,
  };
}
