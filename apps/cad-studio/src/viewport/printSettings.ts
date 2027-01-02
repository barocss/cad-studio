import type { PrintPreviewSettings, StudioDoc } from '@barocss/cad-model/doc';
import { checkDocumentPrintPreview, checkPrintPreview } from '@barocss/cad-model/engine/printPreview';
import { refused } from '@barocss/cad-model/engine';
import type { PrintOptions } from './usePrintLayers';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { DisplayMesh } from '@barocss/cad-model/engine';
import { madeBodies } from '@barocss/cad-model/engine/elements';
import { bodyName, lookOf } from '@barocss/cad-model/app';

/** What print layers slice: the bodies the part's own process makes (O160: a bought element — an O-ring, a bearing — is not printed), less those hidden. */
export function printSourceBodies(doc: StudioDoc, bodies: readonly BodyResult[]): BodyResult[] {
  return madeBodies(doc.nodes, bodies).filter(b => !lookOf(doc, b).hidden);
}
export interface PrintSourceBody { readonly key: string; readonly name: string }
export interface PrintSourceScope {
  readonly included: readonly PrintSourceBody[];
  readonly excludedBought: readonly PrintSourceBody[];
}
/** Notice-only root scope, from the same BOM/visibility rules as actual layer inputs. */
export function printSourceScope(doc: StudioDoc, bodies: readonly BodyResult[]): PrintSourceScope {
  const made = new Set(madeBodies(doc.nodes, bodies));
  const included: PrintSourceBody[] = [], excludedBought: PrintSourceBody[] = [];
  for (const body of bodies) {
    if (lookOf(doc, body).hidden) continue;
    (made.has(body) ? included : excludedBought).push({ key: body.key, name: bodyName(doc, body) });
  }
  return { included, excludedBought };
}
export function printSourceScopeHint(doc: StudioDoc, bodies: readonly BodyResult[]): string | undefined {
  const scope = printSourceScope(doc, bodies);
  if (!scope.excludedBought.length) return undefined;
  const names = scope.excludedBought.map(body => `${body.name} (${body.key})`).join(', ');
  return `Layer sources: ${scope.included.length} made bodies${scope.included.length ? `: ${scope.included.map(body => `${body.name} (${body.key})`).join(', ')}` : ''}. Excluded purchased bodies: ${names}. These bodies may remain visible/selectable on the canvas; they are not layer results. Change bought/made in Inspect → BOM.`;
}
/** Used only at the existing no-source refusal, never ahead of edit/evaluation guards. */
export function printEmptySourceReason(doc: StudioDoc, bodies: readonly BodyResult[]): string {
  const scope = printSourceScope(doc, bodies);
  return !scope.included.length && scope.excludedBought.length
    ? 'All visible root bodies are purchased and excluded from print layers. Change bought/made in Inspect → BOM.'
    : 'No visible solid mesh to preview.';
}
export function printSourceMeshes(doc: StudioDoc, bodies: readonly BodyResult[]): DisplayMesh[] {
  return printSourceBodies(doc, bodies).map(b => b.mesh);
}
/** Notice-only metadata for exactly the root bodies sliced; this does not block or change layers. */
export function printOpenSurfaceWarnings(doc: StudioDoc, bodies: readonly BodyResult[]): readonly string[] {
  return printSourceBodies(doc, bodies).flatMap(body => {
    const topology = body.topology;
    if (!topology || topology.kind === 'unknown' || !((topology.openShells ?? 0) > 0 || (topology.boundaryEdges ?? 0) > 0)) return [];
    const boundary = topology.boundaryEdges === null ? 'native boundary edge count unavailable'
      : `${topology.boundaryEdges} native boundary edge${topology.boundaryEdges === 1 ? '' : 's'}`;
    return [`Open surface included: ${bodyName(doc, body)} (${body.key}), ${boundary}. Layer contours may be incomplete; open chains are omitted. Native edge counts are not layer contour counts.`];
  });
}

export type PrintPreviewPatch = Partial<Omit<PrintPreviewSettings, 'version'>>;

/** Display defaults do not author settings, the estimated layer height, or a build direction. */
export function printOptionsOf(doc: StudioDoc, overhangLimit?: number): PrintOptions {
  const [problem] = checkDocumentPrintPreview(doc);
  if (problem) throw refused(problem);
  const saved = doc.printPreview;
  const direction: PrintOptions['direction'] = doc.print ? [...doc.print.direction] : undefined;
  return {
    layer: saved?.layer ?? Number.MAX_SAFE_INTEGER,
    supports: saved?.supports ?? true,
    printed: saved?.printed ?? true,
    ...(saved?.layerHeight !== undefined ? { layerHeight: saved.layerHeight } : {}),
    ...(direction ? { direction } : {}),
    ...(overhangLimit !== undefined ? { overhangLimit } : {}),
  };
}

/** Apply one immutable document edit. Explicit undefined removes a saved optional control. */
export function withPrintPreviewSettings(doc: StudioDoc, patch: PrintPreviewPatch): StudioDoc {
  const [documentProblem] = checkDocumentPrintPreview(doc);
  if (documentProblem) throw refused(documentProblem);
  const saved: PrintPreviewSettings = { version: 1, ...doc.printPreview, ...patch };
  const [problem] = checkPrintPreview(saved);
  if (problem) throw refused(problem);
  if ('layer' in patch && patch.layer === undefined) delete saved.layer;
  if ('layerHeight' in patch && patch.layerHeight === undefined) delete saved.layerHeight;
  if ('supports' in patch && patch.supports === undefined) delete saved.supports;
  if ('printed' in patch && patch.printed === undefined) delete saved.printed;
  return { ...doc, printPreview: saved };
}

/** Beginner-friendly 3D printing purpose / tolerance compensation mode (#2380). */
export type PrintToleranceMode = 'pla-standard' | 'precision-fit' | 'kid-safe-durability';

export interface PrintToleranceProfile {
  readonly id: PrintToleranceMode;
  readonly material: 'PLA';
  readonly nozzleDiameterMm: number;
  readonly layerHeightMm: number;
  readonly perimeters: number;
  readonly infillPct: 20 | 30;
  readonly infillPattern: 'gyroid' | 'grid';
  readonly nozzleTempC: number;
  readonly bedTempC: number;
  readonly filamentDiameterMm: number;
  readonly filamentDensityGPerCm3: number;
  /** Per-side XY clearance compensation (mm) for mating adapters, holes, and snaps. */
  readonly xyClearanceMm: number;
  /** Snap-fit / moving joint clearance recommendation (mm). */
  readonly snapJointClearanceMm: number;
  /** Minimum recommended outer corner fillet radius (mm) for smooth/safe handling. */
  readonly minOuterFilletMm: number;
  /** Minimum recommended structural wall thickness (mm). */
  readonly minWallThicknessMm: number;
}

/** Single PLA Default Preset: immediately printable 0.4 mm nozzle / 0.20 mm layer / 20% gyroid / 210°C-60°C. */
export const SINGLE_PLA_DEFAULT_PRESET: PrintToleranceProfile = Object.freeze({
  id: 'pla-standard',
  material: 'PLA',
  nozzleDiameterMm: 0.4,
  layerHeightMm: 0.2,
  perimeters: 2,
  infillPct: 20,
  infillPattern: 'gyroid',
  nozzleTempC: 210,
  bedTempC: 60,
  filamentDiameterMm: 1.75,
  filamentDensityGPerCm3: 1.24,
  xyClearanceMm: 0.2,
  snapJointClearanceMm: 0.2,
  minOuterFilletMm: 0.4,
  minWallThicknessMm: 0.8,
});

export const PRINT_TOLERANCE_PROFILES: Readonly<Record<PrintToleranceMode, PrintToleranceProfile>> = Object.freeze({
  'pla-standard': SINGLE_PLA_DEFAULT_PRESET,
  'precision-fit': Object.freeze({
    id: 'precision-fit',
    material: 'PLA',
    nozzleDiameterMm: 0.4,
    layerHeightMm: 0.16,
    perimeters: 3,
    infillPct: 20,
    infillPattern: 'gyroid',
    nozzleTempC: 210,
    bedTempC: 60,
    filamentDiameterMm: 1.75,
    filamentDensityGPerCm3: 1.24,
    xyClearanceMm: 0.15,
    snapJointClearanceMm: 0.15,
    minOuterFilletMm: 0.4,
    minWallThicknessMm: 1.2,
  }),
  'kid-safe-durability': Object.freeze({
    id: 'kid-safe-durability',
    material: 'PLA',
    nozzleDiameterMm: 0.4,
    layerHeightMm: 0.2,
    perimeters: 4,
    infillPct: 30,
    infillPattern: 'gyroid',
    nozzleTempC: 210,
    bedTempC: 60,
    filamentDiameterMm: 1.75,
    filamentDensityGPerCm3: 1.24,
    xyClearanceMm: 0.25,
    snapJointClearanceMm: 0.25,
    minOuterFilletMm: 1.5,
    minWallThicknessMm: 1.6,
  }),
});

export const PRINT_TOLERANCE_MODES: readonly PrintToleranceMode[] = Object.freeze([
  'pla-standard',
  'precision-fit',
  'kid-safe-durability',
]);

export function getPrintToleranceProfile(mode: string | undefined): PrintToleranceProfile {
  if (mode === 'precision-fit' || mode === 'kid-safe-durability' || mode === 'pla-standard') {
    return PRINT_TOLERANCE_PROFILES[mode];
  }
  return SINGLE_PLA_DEFAULT_PRESET;
}

export interface ToleranceCompensationResult {
  readonly mode: PrintToleranceMode;
  readonly xyClearanceMm: number;
  readonly diametralClearanceMm: number;
  readonly compensatedHoleDiameterMm: number;
  readonly compensatedShaftDiameterMm: number;
  readonly effectiveWallThicknessMm: number;
  readonly recommendedMinWallMm: number;
  readonly recommendedOuterFilletMm: number;
  readonly snapJointClearanceMm: number;
}

function roundMm(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function sanitizePositiveMm(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Computes FDM PLA clearance compensation and structural wall/corner recommendations
 * for a chosen tolerance mode (`pla-standard`, `precision-fit`, or `kid-safe-durability`).
 */
export function computeToleranceCompensation(
  mode: PrintToleranceMode,
  nominal?: {
    readonly holeDiameterMm?: number;
    readonly shaftDiameterMm?: number;
    readonly wallThicknessMm?: number;
  },
): ToleranceCompensationResult {
  const profile = getPrintToleranceProfile(mode);
  const nominalHole = sanitizePositiveMm(nominal?.holeDiameterMm, 10);
  const nominalShaft = sanitizePositiveMm(nominal?.shaftDiameterMm, 10);
  const nominalWall = sanitizePositiveMm(nominal?.wallThicknessMm, profile.minWallThicknessMm);
  const diametralClearanceMm = roundMm(profile.xyClearanceMm * 2);
  const effectiveWallThicknessMm = roundMm(profile.perimeters * profile.nozzleDiameterMm);
  return {
    mode: profile.id,
    xyClearanceMm: profile.xyClearanceMm,
    diametralClearanceMm,
    compensatedHoleDiameterMm: roundMm(nominalHole + diametralClearanceMm),
    compensatedShaftDiameterMm: roundMm(Math.max(profile.nozzleDiameterMm, nominalShaft - diametralClearanceMm)),
    effectiveWallThicknessMm,
    recommendedMinWallMm: roundMm(Math.max(profile.minWallThicknessMm, effectiveWallThicknessMm, nominalWall)),
    recommendedOuterFilletMm: profile.minOuterFilletMm,
    snapJointClearanceMm: profile.snapJointClearanceMm,
  };
}

export interface PlaPrintMetricsEstimate {
  readonly effectiveVolumeMm3: number;
  readonly filamentMassG: number;
  readonly filamentLengthM: number;
  readonly estimatedMinutes: number;
  readonly estimatedTimeLabel: string;
  readonly layerCount: number;
}

/** Pure deterministic PLA filament mass, filament length (1.75 mm), and print-time estimator. */
export function estimatePlaPrintMetrics(input: {
  readonly boundsMm: readonly [number, number, number];
  readonly solidVolumeMm3?: number;
  readonly profile: PrintToleranceProfile;
  readonly infillPctOverride?: number;
  readonly layerHeightOverrideMm?: number;
  readonly supports?: boolean;
  readonly supportVolumeMm3?: number;
}): PlaPrintMetricsEstimate {
  const bx = sanitizePositiveMm(input.boundsMm[0], 1);
  const by = sanitizePositiveMm(input.boundsMm[1], 1);
  const bz = sanitizePositiveMm(input.boundsMm[2], 1);
  const layerH = Math.max(0.05, sanitizePositiveMm(input.layerHeightOverrideMm, input.profile.layerHeightMm));
  const infillPct = typeof input.infillPctOverride === 'number' && Number.isFinite(input.infillPctOverride)
    ? Math.max(0, Math.min(100, input.infillPctOverride))
    : input.profile.infillPct;
  const bboxVolMm3 = Math.max(1, bx * by * bz);
  const estSolidVolMm3 = typeof input.solidVolumeMm3 === 'number' && Number.isFinite(input.solidVolumeMm3) && input.solidVolumeMm3 > 0
    ? input.solidVolumeMm3
    : bboxVolMm3 * 0.45;
  // More perimeters increase outer shell fraction monotonically (2 -> 0.28, 3 -> 0.36, 4 -> 0.44).
  const shellFrac = Math.min(0.85, 0.12 + input.profile.perimeters * 0.08);
  const supportVol = input.supports && typeof input.supportVolumeMm3 === 'number' && Number.isFinite(input.supportVolumeMm3) && input.supportVolumeMm3 > 0
    ? input.supportVolumeMm3
    : 0;
  const effectiveVolumeMm3 = roundMm(
    estSolidVolMm3 * (shellFrac + (1 - shellFrac) * (infillPct / 100)) + supportVol,
    1,
  );
  const filamentMassG = roundMm((effectiveVolumeMm3 / 1000) * input.profile.filamentDensityGPerCm3, 1);
  const filamentAreaMm2 = Math.PI * (input.profile.filamentDiameterMm / 2) ** 2;
  const filamentLengthM = roundMm(effectiveVolumeMm3 / (filamentAreaMm2 * 1000), 2);
  const layerCount = Math.max(1, Math.ceil(bz / layerH));
  const volumetricRateMm3PerMin = 480 * (layerH / 0.2);
  const estimatedMinutes = Math.max(1, Math.round(effectiveVolumeMm3 / Math.max(60, volumetricRateMm3PerMin) + layerCount * 0.06));
  const estimatedTimeLabel = estimatedMinutes >= 60
    ? `${Math.floor(estimatedMinutes / 60)}h ${estimatedMinutes % 60}m`
    : `${estimatedMinutes}m`;
  return {
    effectiveVolumeMm3,
    filamentMassG,
    filamentLengthM,
    estimatedMinutes,
    estimatedTimeLabel,
    layerCount,
  };
}

const PRINT_TOLERANCE_STORAGE_KEY = 'studio.printToleranceMode';

export function loadPrintToleranceMode(): PrintToleranceMode {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PRINT_TOLERANCE_STORAGE_KEY) : null;
    if (raw === 'pla-standard' || raw === 'precision-fit' || raw === 'kid-safe-durability') return raw;
  } catch {
    /* private mode / SSR */
  }
  return 'pla-standard';
}

export function savePrintToleranceMode(mode: PrintToleranceMode): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PRINT_TOLERANCE_STORAGE_KEY, mode);
  } catch {
    /* private mode / quota */
  }
}
