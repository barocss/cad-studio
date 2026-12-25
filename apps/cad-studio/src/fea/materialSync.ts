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

const PART_TO_FEA_MATERIAL_ALIAS: Readonly<Record<string, string>> = Object.freeze({
  al6061: 'aluminum-6061',
  'al6061-t6': 'aluminum-6061',
  'aluminum-6061': 'aluminum-6061',
  ss304: 'stainless-304',
  'stainless-304': 'stainless-304',
  steel: 'steel-a36',
  steel1018: 'steel-a36',
  'steel-1018': 'steel-a36',
  'steel-a36': 'steel-a36',
  ti64: 'titanium-ti6al4v',
  ti6al4v: 'titanium-ti6al4v',
  'titanium-ti6al4v': 'titanium-ti6al4v',
  abs: 'abs',
});

export function normalizePartMaterialToFeaId(
  partMaterialId: string | null | undefined,
  supportedFeaMaterialIds: readonly string[],
): string | null {
  const raw = partMaterialId?.trim();
  if (!raw) return null;
  if (supportedFeaMaterialIds.includes(raw)) return raw;
  const alias = PART_TO_FEA_MATERIAL_ALIAS[raw.toLowerCase()];
  if (alias && supportedFeaMaterialIds.includes(alias)) return alias;
  return null;
}

/**
 * Reconciles a part's assigned inspector material against the FEA study material list so
 * mismatches or missing elastic properties are surfaced explicitly via i18n keys instead of
 * failing silently.
 */
export function resolveFeaMaterialSync(input: FeaMaterialSyncInput): FeaMaterialSyncState {
  const supported = new Set(input.supportedFeaMaterialIds);
  const partMat = input.partMaterialId?.trim() || null;
  const mappedPartMat = normalizePartMaterialToFeaId(partMat, input.supportedFeaMaterialIds);
  const studyMat = input.studyMaterialId?.trim() || null;
  const fallback = input.fallbackMaterialId ?? input.supportedFeaMaterialIds[0] ?? 'aluminum-6061';

  if (mappedPartMat && supported.has(mappedPartMat)) {
    if (!studyMat || studyMat === mappedPartMat) {
      return {
        effectiveMaterialId: mappedPartMat,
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
        warningVars: { partMaterial: mappedPartMat, studyMaterial: studyMat },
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
