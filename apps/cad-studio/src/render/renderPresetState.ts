export interface RenderAppearanceState {
  materialId: string;
  materialColorHex: string;
  lightingPreset: 'studio' | 'warm' | 'cool' | 'overcast';
}

export function applyLightingPreset(
  current: RenderAppearanceState,
  nextLighting: RenderAppearanceState['lightingPreset'],
): RenderAppearanceState {
  return {
    materialId: current.materialId,
    materialColorHex: current.materialColorHex,
    lightingPreset: nextLighting,
  };
}

export function applyMaterialPreset(
  current: RenderAppearanceState,
  materialId: string,
  materialColorHex: string,
): RenderAppearanceState {
  return {
    materialId: materialId.trim(),
    materialColorHex: materialColorHex.trim(),
    lightingPreset: current.lightingPreset,
  };
}
