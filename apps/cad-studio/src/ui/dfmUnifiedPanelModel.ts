import { cachedSnapshotOf } from './cachedDocSnapshot';
/**
 * Direct bridge from Studio's live `StudioDoc` B-Rep solid to `@barocss/cad-cae/dfm`'s
 * 1-call 6-process Manufacturing DFM & Auto-Quote engine (`analyzeDfm`).
 */
import {
  analyzeDfm,
  type DfmAnalysisReport,
  type DfmFinding,
  type DfmMaterialId,
  type DfmProcess,
} from '@barocss/cad-cae/dfm';
import type { Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { type BodyResult } from '@barocss/cad-model/engine';
import type { StudioTranslateFn } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

export interface DfmProcessMeta {
  readonly id: DfmProcess;
  readonly label: string;
  readonly shortLabel: string;
  readonly defaultMaterial: DfmMaterialId;
}

export const DFM_UNIFIED_PROCESSES: readonly DfmProcessMeta[] = Object.freeze([
  Object.freeze({ id: 'cnc-3axis', label: 'CNC 3-Axis', shortLabel: 'CNC 3-Ax', defaultMaterial: 'aluminum-6061' }),
  Object.freeze({ id: 'cnc-5axis', label: 'CNC 5-Axis', shortLabel: 'CNC 5-Ax', defaultMaterial: 'aluminum-6061' }),
  Object.freeze({ id: 'injection-mold', label: 'Injection Mold', shortLabel: 'Inj Mold', defaultMaterial: 'abs' }),
  Object.freeze({ id: 'sheet-metal', label: 'Sheet Metal', shortLabel: 'Sheet', defaultMaterial: 'steel-1018' }),
  Object.freeze({ id: 'fdm-3dp', label: 'FDM 3D Print', shortLabel: 'FDM 3DP', defaultMaterial: 'abs' }),
  Object.freeze({ id: 'sla-3dp', label: 'SLA 3D Print', shortLabel: 'SLA 3DP', defaultMaterial: 'nylon-pa12' }),
]);

export interface StudioUnifiedDfmOptions {
  readonly process: DfmProcess;
  readonly material?: DfmMaterialId;
  readonly quantity?: number;
}

export interface DfmFindingFocusTarget {
  readonly selection: Selection;
  readonly bounds?: {
    readonly min: [number, number, number];
    readonly max: [number, number, number];
  };
  readonly matchedCount: number;
}

const POLYMER_ADDITIVE_PROCESSES = new Set<DfmProcess>(['fdm-3dp', 'sla-3dp']);
const METAL_DFM_MATERIALS = new Set<DfmMaterialId>([
  'aluminum-6061',
  'steel-1018',
  'stainless-304',
  'titanium-ti6al4v',
]);

/** Localizes a `@barocss/cad-cae/dfm` finding's title & suggestion via EN/KO JSON keys (#2017). */
export function localizeDfmFinding(
  finding: Pick<DfmFinding, 'code' | 'title' | 'suggestion' | 'limit'>,
  t: StudioTranslateFn,
): { readonly title: string; readonly suggestion: string } {
  const titleKey = `mfg.dfm.finding.${finding.code}.title` as StudioMessageKey;
  const suggestionKey = `mfg.dfm.finding.${finding.code}.suggestion` as StudioMessageKey;
  const rawTitle = t(titleKey, { limit: finding.limit.toFixed(2) });
  const rawSuggestion = t(suggestionKey, { limit: finding.limit.toFixed(2) });
  return {
    title: rawTitle && rawTitle !== titleKey ? rawTitle : finding.title,
    suggestion: rawSuggestion && rawSuggestion !== suggestionKey ? rawSuggestion : finding.suggestion,
  };
}

/**
 * Runs `@barocss/cad-cae/dfm` `analyzeDfm` on the active solid B-Rep extracted from `StudioDoc`.
 * Returns `null` when the document has no evaluated solid B-Rep.
 */
export function evaluateStudioUnifiedDfm(
  doc: StudioDoc | undefined,
  options: StudioUnifiedDfmOptions,
): DfmAnalysisReport | null {
  if (!doc) return null;
  try {
    const snap = cachedSnapshotOf(doc);
    const brep = snap.outputs.find(out => out.brep)?.brep;
    if (!brep) return null;
    const quantity = Math.max(1, Math.round(options.quantity ?? 10));
    const baseReport = analyzeDfm(brep, {
      process: options.process,
      ...(options.material ? { material: options.material } : {}),
      quantity,
    });
    if (
      options.material
      && POLYMER_ADDITIVE_PROCESSES.has(options.process)
      && METAL_DFM_MATERIALS.has(options.material)
      && !baseReport.findings.some(f => (f.code as string) === 'ADDITIVE_METAL_MATERIAL_MISMATCH')
    ) {
      const mismatchFinding: DfmFinding = {
        id: 'dfm-additive-metal-material-mismatch',
        code: 'ADDITIVE_METAL_MATERIAL_MISMATCH' as unknown as DfmFinding['code'],
        severity: 'error',
        title: 'Metal material selected for polymer additive process',
        detail: 'Polymer additive processes (FDM / SLA) cannot directly print metallic alloys.',
        measured: 1,
        limit: 0,
        unit: 'count' as unknown as DfmFinding['unit'],
        suggestion: 'Switch material to ABS / Nylon PA12, or select CNC Milling / Metal DMLS.',
      };
      return {
        ...baseReport,
        pass: false,
        manufacturabilityScore: Math.min(baseReport.manufacturabilityScore, 45),
        findings: [mismatchFinding, ...baseReport.findings],
      };
    }
    return baseReport;
  } catch {
    return null;
  }
}

/** Classifies a 0..100 manufacturability score into a semantic visual tone. */
export function dfmScoreTone(score: number): 'ok' | 'warn' | 'error' {
  if (score >= 80) return 'ok';
  if (score >= 55) return 'warn';
  return 'error';
}

/**
 * Maps a `DfmFinding`'s violated `faceNames` / `edgeNames` (and optional 3D witness `point`)
 * back onto Studio's live `BodyResult[]` selection & camera framing bounds so clicking a finding
 * highlights and frames the exact geometry in the 3D WebGPU viewport.
 */
export function resolveDfmFindingFocusTarget(
  finding: DfmFinding,
  bodies: readonly BodyResult[],
): DfmFindingFocusTarget | null {
  const faceSet = new Set(finding.faceNames ?? []);
  const edgeSet = new Set(finding.edgeNames ?? []);
  const faces: { body: number; face: number }[] = [];
  const edges: { body: number; edge: number }[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  const includePt = (p: readonly [number, number, number]) => {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[2] < minZ) minZ = p[2];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
    if (p[2] > maxZ) maxZ = p[2];
  };

  for (let bi = 0; bi < bodies.length; bi++) {
    const body = bodies[bi];
    if (faceSet.size > 0) {
      for (let fi = 0; fi < body.mesh.faces.length; fi++) {
        const f = body.mesh.faces[fi];
        if (f.name && (faceSet.has(f.name) || [...faceSet].some(n => f.name.endsWith(`/${n}`) || f.name.endsWith(`.${n}`)))) {
          faces.push({ body: bi, face: fi });
          includePt(f.centroid);
        }
      }
    }
    if (edgeSet.size > 0) {
      for (let ei = 0; ei < body.mesh.edges.length; ei++) {
        const e = body.mesh.edges[ei];
        const names = e.names ?? [];
        if (names.some(en => edgeSet.has(en) || [...edgeSet].some(n => en.endsWith(`/${n}`)))) {
          edges.push({ body: bi, edge: ei });
          includePt(e.a);
          includePt(e.b);
        }
      }
    }
  }

  if (finding.point) {
    includePt(finding.point);
  }

  const matchedCount = faces.length + edges.length;
  const fallbackBodies = matchedCount === 0 && bodies.length > 0 ? [0] : [];
  const hasBounds = Number.isFinite(minX) && Number.isFinite(maxX);
  const pad = 10;
  const bounds = hasBounds
    ? {
        min: [minX - pad, minY - pad, minZ - pad] as [number, number, number],
        max: [maxX + pad, maxY + pad, maxZ + pad] as [number, number, number],
      }
    : undefined;

  if (matchedCount === 0 && !bounds && fallbackBodies.length === 0) return null;
  return {
    selection: { faces, edges, bodies: fallbackBodies },
    ...(bounds ? { bounds } : {}),
    matchedCount,
  };
}
