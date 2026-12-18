export interface StaticFeaMaterialSpec {
  readonly youngsModulusMPa: number;
  readonly poissonsRatio: number;
  readonly yieldStrengthMPa: number;
  readonly densityKgPerM3: number;
}

export const STATIC_FEA_MATERIALS: Record<
  'aluminum-6061' | 'steel-a36' | 'stainless-304' | 'titanium-ti6al4v' | 'abs',
  StaticFeaMaterialSpec
> = {
  'aluminum-6061': { youngsModulusMPa: 68900, poissonsRatio: 0.33, yieldStrengthMPa: 276, densityKgPerM3: 2700 },
  'steel-a36': { youngsModulusMPa: 200000, poissonsRatio: 0.26, yieldStrengthMPa: 250, densityKgPerM3: 7850 },
  'stainless-304': { youngsModulusMPa: 193000, poissonsRatio: 0.29, yieldStrengthMPa: 215, densityKgPerM3: 8000 },
  'titanium-ti6al4v': { youngsModulusMPa: 113800, poissonsRatio: 0.342, yieldStrengthMPa: 880, densityKgPerM3: 4430 },
  'abs': { youngsModulusMPa: 2300, poissonsRatio: 0.35, yieldStrengthMPa: 40, densityKgPerM3: 1040 },
};
