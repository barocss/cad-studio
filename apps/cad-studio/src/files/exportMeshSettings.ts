import type { ThreeMfLengthUnit } from '@barocss/cad-model/mfg';
import type { StlExportUnit } from './stlApproximation';

export type ExportMeshUnit = 'mm' | 'cm' | 'in';
export type ExportMeshResolution = 'draft' | 'standard' | 'fine';
export type StlQualitySetting = 'automatic' | '8' | '16' | '32';

export interface ExportMeshResolutionPreset {
  readonly id: ExportMeshResolution;
  readonly chordToleranceMm: number;
  readonly angleToleranceDeg: number;
  readonly stlQuality: StlQualitySetting;
}

export const EXPORT_MESH_UNITS: readonly ExportMeshUnit[] = Object.freeze(['mm', 'cm', 'in']);

export const EXPORT_MESH_RESOLUTIONS: readonly ExportMeshResolutionPreset[] = Object.freeze([
  Object.freeze({ id: 'draft', chordToleranceMm: 0.25, angleToleranceDeg: 15, stlQuality: '8' }),
  Object.freeze({ id: 'standard', chordToleranceMm: 0.05, angleToleranceDeg: 5, stlQuality: '16' }),
  Object.freeze({ id: 'fine', chordToleranceMm: 0.01, angleToleranceDeg: 1.5, stlQuality: '32' }),
]);

export interface ExportMeshSettings {
  readonly unit: ExportMeshUnit;
  readonly resolution: ExportMeshResolution;
}

const UNIT_STORAGE_KEY = 'barocss.exportMeshUnit';
const RESOLUTION_STORAGE_KEY = 'barocss.exportMeshResolution';

export function exportMeshUnitScaleFromMm(unit: ExportMeshUnit): number {
  if (unit === 'cm') return 0.1;
  if (unit === 'in') return 1 / 25.4;
  return 1;
}

export function exportMeshResolutionPreset(resolution: ExportMeshResolution): ExportMeshResolutionPreset {
  return EXPORT_MESH_RESOLUTIONS.find(p => p.id === resolution) ?? EXPORT_MESH_RESOLUTIONS[1];
}

export function exportMeshUnitToStlUnit(unit: ExportMeshUnit): StlExportUnit {
  return unit === 'in' ? 'in' : 'mm';
}

export function exportMeshUnitToThreeMfUnit(unit: ExportMeshUnit): ThreeMfLengthUnit {
  return unit === 'in' ? 'in' : 'mm';
}

export function readExportMeshSettings(): ExportMeshSettings {
  let unit: ExportMeshUnit = 'mm';
  let resolution: ExportMeshResolution = 'standard';
  try {
    const rawUnit = localStorage.getItem(UNIT_STORAGE_KEY);
    if (rawUnit === 'mm' || rawUnit === 'cm' || rawUnit === 'in') unit = rawUnit;
    const rawRes = localStorage.getItem(RESOLUTION_STORAGE_KEY);
    if (rawRes === 'draft' || rawRes === 'standard' || rawRes === 'fine') resolution = rawRes;
  } catch {
    // Private browsing or SSR without localStorage
  }
  return { unit, resolution };
}

export function writeExportMeshUnit(unit: ExportMeshUnit): void {
  try {
    localStorage.setItem(UNIT_STORAGE_KEY, unit);
  } catch {
    // ignore storage errors
  }
}

export function writeExportMeshResolution(resolution: ExportMeshResolution): void {
  try {
    localStorage.setItem(RESOLUTION_STORAGE_KEY, resolution);
  } catch {
    // ignore storage errors
  }
}
