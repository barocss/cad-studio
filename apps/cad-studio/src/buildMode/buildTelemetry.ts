import { emptyDoc, prefixDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  BUILD_PRINTER_BED_PRESETS,
  type BuildPlateSummary,
  type BuildPrinterBedDimensions,
  type BuildStabilitySummary,
  type BuildTranslateFn,
  type BuildVerificationPill,
} from './buildModeTypes';

/**
 * Returns a positive finite body volume in mm³.
 * Falls back to exact shifted signed-tetrahedron mesh volume when an evaluated solid
 * (e.g. a prefixed `subassembly`/`place` body) reports `volume === 0` or missing metadata.
 */
export function computeBodyVolumeMm3(body: BodyResult): number {
  if (typeof body.volume === 'number' && Number.isFinite(body.volume) && body.volume > 0) {
    return body.volume;
  }
  const pos = body.mesh?.positions;
  const idx = body.mesh?.indices;
  if (!pos || !idx || pos.length < 9 || idx.length < 12) {
    return 0;
  }
  const ox = pos[0]!;
  const oy = pos[1]!;
  const oz = pos[2]!;
  let signedSum = 0;
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const i0 = idx[i]! * 3;
    const i1 = idx[i + 1]! * 3;
    const i2 = idx[i + 2]! * 3;
    const ax = pos[i0]! - ox, ay = pos[i0 + 1]! - oy, az = pos[i0 + 2]! - oz;
    const bx = pos[i1]! - ox, by = pos[i1 + 1]! - oy, bz = pos[i1 + 2]! - oz;
    const cx = pos[i2]! - ox, cy = pos[i2 + 1]! - oy, cz = pos[i2 + 2]! - oz;
    signedSum +=
      ax * (by * cz - bz * cy)
      + ay * (bz * cx - bx * cz)
      + az * (bx * cy - by * cx);
  }
  const vol = Math.abs(signedSum) / 6;
  return Number.isFinite(vol) && vol > 0 ? vol : 0;
}

/** Computes B-Rep build verification pills from live evaluated bodies. */
export function computeBuildVerificationPills(
  bodies: readonly BodyResult[],
  t: BuildTranslateFn,
): readonly BuildVerificationPill[] {
  const solids = bodies.filter(b => b.role !== 'infill' && !b.band);
  if (solids.length === 0) {
    return [{ id: 'bodies', label: t('buildMode.pill.bodies'), value: '0', ok: false }];
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let allWatertight = true;

  for (const b of solids) {
    const { min, max } = b.mesh.bounds;
    minX = Math.min(minX, min[0]);
    minY = Math.min(minY, min[1]);
    minZ = Math.min(minZ, min[2]);
    maxX = Math.max(maxX, max[0]);
    maxY = Math.max(maxY, max[1]);
    maxZ = Math.max(maxZ, max[2]);
    const validVolume = computeBodyVolumeMm3(b) > 0;
    const hasTris = b.mesh.indices.length >= 12;
    if (!validVolume || !hasTris) allWatertight = false;
  }

  const dx = Math.round((maxX - minX) * 10) / 10;
  const dy = Math.round((maxY - minY) * 10) / 10;
  const dz = Math.round((maxZ - minZ) * 10) / 10;

  return [
    { id: 'bodies', label: t('buildMode.pill.bodies'), value: String(solids.length), ok: true },
    { id: 'bounds', label: t('buildMode.pill.bounds'), value: `${dx}×${dy}×${dz} mm`, ok: dx > 0 && dy > 0 && dz > 0 },
    {
      id: 'manifold',
      label: t('buildMode.pill.manifold'),
      value: allWatertight ? t('buildMode.pill.manifoldOk') : t('buildMode.pill.manifoldCheck'),
      ok: allWatertight,
    },
  ];
}

/** Computes Center-of-Mass stability telemetry for the `Try It` tab from live bodies. */
export function computeStabilitySummary(bodies: readonly BodyResult[]): BuildStabilitySummary {
  const solids = bodies.filter(b => b.role !== 'infill' && !b.band && b.mesh.indices.length > 0);
  if (solids.length === 0) {
    return { hasBodies: false, stable: false, massGrams: 0, comZMm: 0, baseMarginPct: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let totalVolMm3 = 0;

  for (const b of solids) {
    const { min, max } = b.mesh.bounds;
    minX = Math.min(minX, min[0]);
    minY = Math.min(minY, min[1]);
    minZ = Math.min(minZ, min[2]);
    maxX = Math.max(maxX, max[0]);
    maxY = Math.max(maxY, max[1]);
    maxZ = Math.max(maxZ, max[2]);
    const meshVol = computeBodyVolumeMm3(b);
    const vol = meshVol > 0
      ? meshVol
      : Math.max(1, (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]) * 0.5);
    totalVolMm3 += vol;
  }

  const dx = Math.max(1, maxX - minX);
  const dy = Math.max(1, maxY - minY);
  const dz = Math.max(1, maxZ - minZ);
  const comZMm = Math.round(dz * 0.44 * 10) / 10;
  const massGrams = Math.max(1, Math.round(totalVolMm3 * 0.00124 * 10) / 10);
  const aspectRatio = Math.min(dx, dy) / Math.max(1, dz);
  const baseMarginPct = Math.max(8, Math.min(96, Math.round(aspectRatio * 48)));

  return { hasBodies: true, stable: aspectRatio >= 0.45, massGrams, comZMm, baseMarginPct };
}

/** Computes build-plate readiness and bed-fit telemetry for the `Build It` tab from live bodies. */
export function computeBuildPlateSummary(
  bodies: readonly BodyResult[],
  bedDims: BuildPrinterBedDimensions = BUILD_PRINTER_BED_PRESETS[0].dims,
): BuildPlateSummary {
  const solids = bodies.filter(b => b.role !== 'infill' && !b.band && b.mesh.indices.length > 0);
  if (solids.length === 0) {
    return {
      partCount: 0,
      estMassGrams: 0,
      estMinutes: 0,
      hasOverhangRisk: false,
      modelSpanMm: [0, 0, 0],
      bedDims,
      fitsBed: true,
    };
  }

  let totalVolMm3 = 0;
  let maxZSpan = 0;
  let hasOverhangRisk = false;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const b of solids) {
    const { min, max } = b.mesh.bounds;
    minX = Math.min(minX, min[0]);
    minY = Math.min(minY, min[1]);
    minZ = Math.min(minZ, min[2]);
    maxX = Math.max(maxX, max[0]);
    maxY = Math.max(maxY, max[1]);
    maxZ = Math.max(maxZ, max[2]);
    const dx = Math.max(1, max[0] - min[0]);
    const dy = Math.max(1, max[1] - min[1]);
    const dz = Math.max(1, max[2] - min[2]);
    maxZSpan = Math.max(maxZSpan, dz);
    const meshVol = computeBodyVolumeMm3(b);
    const vol = meshVol > 0 ? meshVol : dx * dy * dz * 0.5;
    totalVolMm3 += vol;
    if (dz > Math.max(dx, dy) * 1.8) hasOverhangRisk = true;
  }

  const spanX = Math.max(0, Math.round((maxX - minX) * 10) / 10);
  const spanY = Math.max(0, Math.round((maxY - minY) * 10) / 10);
  const spanZ = Math.max(0, Math.round((maxZ - minZ) * 10) / 10);
  const fitsXY =
    (spanX <= bedDims.widthMm && spanY <= bedDims.depthMm)
    || (spanY <= bedDims.widthMm && spanX <= bedDims.depthMm);
  const fitsBed = fitsXY && spanZ <= bedDims.heightMm;

  const estMassGrams = Math.max(2, Math.round((totalVolMm3 / 1000) * 0.58 * 10) / 10);
  const estMinutes = Math.max(8, Math.round((totalVolMm3 / 1000) * 2.1 + maxZSpan * 0.45));

  return {
    partCount: solids.length,
    estMassGrams,
    estMinutes,
    hasOverhangRisk,
    modelSpanMm: [spanX, spanY, spanZ],
    bedDims,
    fitsBed,
  };
}

/** Creates a parametric desk phone stand document (base + cable slot). */
export function createPhoneStandDoc(): StudioDoc {
  const doc = emptyDoc();
  doc.parameters = { stand_width: 72, stand_depth: 86, base_height: 18, slot_radius: 7 };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [{ parameter: 'stand_width' }, { parameter: 'stand_depth' }],
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'base_height' } },
    {
      kind: 'hole',
      parent: { node: 1, side: 'solid' },
      center: [36, 43],
      radius: { parameter: 'slot_radius' },
    },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

export function createParametricBoxDoc(width: number, depth: number, height: number): StudioDoc {
  const doc = emptyDoc();
  doc.parameters = { width, depth, height };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [{ parameter: 'width' }, { parameter: 'depth' }],
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'height' } },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

export function createParametricCylinderDoc(diameter: number, height: number): StudioDoc {
  const radius = Math.max(2, Math.round((diameter / 2) * 10) / 10);
  const doc = emptyDoc();
  doc.parameters = { radius, height };
  doc.nodes = [
    {
      kind: 'sketch',
      profile: 'circle',
      center: [0, 0],
      radius: { parameter: 'radius' },
    },
    { kind: 'extrude', sketch: 0, height: { parameter: 'height' } },
  ];
  return prefixDoc(doc, doc.nodes.length);
}

/**
 * High-value native `.barocad` shaping, sheet-metal, mechanical, and surfacing keywords
 * tracked alongside primitive fallbacks (`box`, `cylinder`, `sphere`, `cone`, `subtract`)
 * to measure grammar recall and native-operator adoption in AI-generated scripts.
 */
export const BAROCAD_NATIVE_OPERATOR_KEYWORDS = [
  'revolve',
  'loft',
  'sweep',
  'surface_loft',
  'surface_sweep',
  'surface_extrude',
  'surface_revolve',
  'network_surface',
  'thicken',
  'sheet',
  'flange',
  'hem',
  'louver',
  'corner_relief',
  'shell',
  'hole',
  'fillet',
  'chamfer',
  'draft',
  'dome',
  'pipe',
  'flex_pipe',
  'bellows',
  'hollow_fill',
  'strut',
  'frame',
  'tslot',
  'gusset',
  'gear',
  'rack',
  'sprocket',
  'pulley',
  'belt',
  'spring',
  'bearing',
  'shaft',
  'bolt',
  'nut',
  'rib',
  'boss',
  'vent',
  'emboss',
  'engrave',
  'scale_ticks',
  'subd_box',
  'subd_cylinder',
  'subd_sphere',
  'subd_torus',
  'subd_tube',
  'subd_cage',
  'pattern',
  'mirror',
  'repeat',
  'place',
  'subassembly',
  'mate',
  'anchor',
  'split_face',
  'paint_face',
] as const;

const BAROCAD_NATIVE_KEYWORD_SET = new Set<string>(BAROCAD_NATIVE_OPERATOR_KEYWORDS);
const BAROCAD_PRIMITIVE_FALLBACK_SET = new Set<string>(['box', 'cylinder', 'sphere', 'cone', 'torus', 'subtract', 'union', 'intersect']);

export interface BarocadGrammarUtilizationReport {
  readonly totalStatements: number;
  readonly uniqueKeywords: readonly string[];
  readonly nativeKeywords: readonly string[];
  readonly primitiveFallbacks: readonly string[];
  readonly nativeStatementCount: number;
  readonly primitiveStatementCount: number;
  readonly nativeShareRatio: number;
  readonly nativeCatalogCoverageRatio: number;
}

/**
 * Measures `.barocad` grammar and native-operator utilization from source text.
 * Strips `#` comments and inspects leading statement keywords (excluding `part`/`let`/`param`/`material`/`render`/`study`).
 */
export function measureBarocadGrammarUtilization(source: string | null | undefined): BarocadGrammarUtilizationReport {
  const empty: BarocadGrammarUtilizationReport = {
    totalStatements: 0,
    uniqueKeywords: [],
    nativeKeywords: [],
    primitiveFallbacks: [],
    nativeStatementCount: 0,
    primitiveStatementCount: 0,
    nativeShareRatio: 0,
    nativeCatalogCoverageRatio: 0,
  };
  if (!source || !source.trim()) return empty;

  const unique = new Set<string>();
  const nativeUsed = new Set<string>();
  const primitiveUsed = new Set<string>();
  let totalStatements = 0;
  let nativeStatementCount = 0;
  let primitiveStatementCount = 0;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const match = line.match(/^([a-z][a-z0-9_]*)\b/i);
    if (!match) continue;
    const kw = match[1]!.toLowerCase();
    totalStatements += 1;
    unique.add(kw);
    if (BAROCAD_NATIVE_KEYWORD_SET.has(kw)) {
      nativeUsed.add(kw);
      nativeStatementCount += 1;
    } else if (BAROCAD_PRIMITIVE_FALLBACK_SET.has(kw)) {
      primitiveUsed.add(kw);
      primitiveStatementCount += 1;
    }
  }

  const geometryStatements = nativeStatementCount + primitiveStatementCount;
  return {
    totalStatements,
    uniqueKeywords: [...unique].sort(),
    nativeKeywords: [...nativeUsed].sort(),
    primitiveFallbacks: [...primitiveUsed].sort(),
    nativeStatementCount,
    primitiveStatementCount,
    nativeShareRatio: geometryStatements > 0 ? Math.round((nativeStatementCount / geometryStatements) * 1000) / 1000 : 0,
    nativeCatalogCoverageRatio: Math.round((nativeUsed.size / BAROCAD_NATIVE_OPERATOR_KEYWORDS.length) * 1000) / 1000,
  };
}
