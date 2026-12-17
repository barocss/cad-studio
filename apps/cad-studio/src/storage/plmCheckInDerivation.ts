import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { versionsOf, type VersionLog } from '@barocss/cad-model/versions/log';
import type {
  PlmBomChildRef,
  PlmPartRevision,
  PlmProcessCategory,
} from '@barocss/plugin-plm-streaming';

export interface PlmEcoGateInputs {
  readonly brepValid: boolean;
  readonly dfmCriticalCount: number;
  readonly assemblyInterferenceCount: number;
}

export interface DerivedPlmCheckIn {
  readonly partId: string;
  readonly revision: string;
  readonly parentRevision?: string;
  readonly name: string;
  readonly author: string;
  readonly unitMassG: number;
  readonly unitCostUsd: number;
  readonly processCategory: PlmProcessCategory;
  readonly requiredApprovals: number;
  readonly children: readonly PlmBomChildRef[];
  readonly linkedDrawingIds: readonly string[];
  readonly linkedMateIds: readonly string[];
  readonly linkedSimIds: readonly string[];
  readonly gateChecks: PlmEcoGateInputs;
}

export interface DerivePlmCheckInInput {
  readonly doc: StudioDoc;
  readonly activePartName?: string;
  readonly vaultRevisions?: readonly PlmPartRevision[];
  readonly versionLog?: VersionLog | null;
  readonly author?: string;
  readonly evaluatedBodies?: readonly BodyResult[];
  readonly dfmCriticalCount?: number;
  readonly assemblyInterferenceCount?: number;
}

function sanitizePartSlug(raw: string): string {
  return raw
    .replace(/\.(bcad|json|step|stp)$/i, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Derive a deterministic PLM part ID from document/file name and assembly structure. */
export function derivePlmPartId(rawName: string | undefined, isAssembly: boolean): string {
  const slug = sanitizePartSlug(rawName ?? '');
  if (!slug) return isAssembly ? 'ASM-UNTITLED' : 'PRT-UNTITLED';
  if (slug.startsWith('PRT-') || slug.startsWith('ASM-')) return slug;
  return `${isAssembly ? 'ASM' : 'PRT'}-${slug}`;
}

/** Increment an alphabetic or numeric revision label (e.g. A -> B, Z -> AA, R1 -> R2). */
export function incrementRevisionLabel(current: string): string {
  const trimmed = current.trim().toUpperCase();
  if (!trimmed) return 'A';
  const numMatch = /^(.*?)(\d+)$/.exec(trimmed);
  if (numMatch) {
    return `${numMatch[1]}${Number(numMatch[2]) + 1}`;
  }
  if (/^[A-Z]+$/.test(trimmed)) {
    const chars = trimmed.split('');
    for (let i = chars.length - 1; i >= 0; i--) {
      if (chars[i] !== 'Z') {
        chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
        return chars.join('');
      }
      chars[i] = 'A';
    }
    return `A${chars.join('')}`;
  }
  return `${trimmed}.1`;
}

/** Derive the manufacturing process category from real document features and instances. */
export function derivePlmProcessCategory(doc: StudioDoc): PlmProcessCategory {
  if ((doc.instances?.length ?? 0) > 0) return 'assembly';
  const kinds = doc.nodes.map((n) => String(n.kind).toLowerCase());
  if (kinds.some((k) => k.startsWith('sheet') || k === 'flange' || k === 'bend' || k === 'unfold')) {
    return 'sheet-metal';
  }
  if (kinds.some((k) => k.includes('route') || k.includes('harness') || k.includes('cable') || k.includes('wire'))) {
    return 'harness';
  }
  if (kinds.some((k) => k === 'draft' || k === 'rib' || k === 'mold')) {
    return 'injection';
  }
  return 'cnc';
}

function sumBodiesMassG(bodies: readonly BodyResult[]): number {
  let total = 0;
  for (const body of bodies) {
    if (typeof body.mass === 'number' && Number.isFinite(body.mass) && body.mass > 0) {
      total += body.mass;
    } else if (typeof body.volume === 'number' && Number.isFinite(body.volume) && body.volume > 0) {
      // Fallback: volume in mm³ at default aluminum density (2.7 g/cm³ = 0.0027 g/mm³)
      total += body.volume * 0.0027;
    }
  }
  return total;
}

const PROCESS_COST_RATES: Readonly<Record<PlmProcessCategory, { readonly base: number; readonly perGram: number; readonly perFeature: number }>> = {
  cnc: { base: 4.5, perGram: 0.14, perFeature: 0.85 },
  'sheet-metal': { base: 2.8, perGram: 0.07, perFeature: 0.5 },
  injection: { base: 1.5, perGram: 0.03, perFeature: 0.35 },
  harness: { base: 3.2, perGram: 0.09, perFeature: 0.6 },
  assembly: { base: 3.0, perGram: 0.04, perFeature: 0.75 },
  cots: { base: 1.0, perGram: 0.02, perFeature: 0.1 },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Derive BOM child references from actual assembly instances & linked designs.
 */
export function derivePlmBomChildren(
  doc: StudioDoc,
  vaultRevisions: readonly PlmPartRevision[] = [],
): readonly PlmBomChildRef[] {
  const instances = (doc.instances ?? []).filter((inst) => !(inst as { suppressed?: boolean }).suppressed);
  if (instances.length === 0) return [];

  const latestVaultRevByPart = new Map<string, string>();
  for (const rev of vaultRevisions) {
    latestVaultRevByPart.set(rev.partId, rev.revision);
  }

  const grouped = new Map<string, { partId: string; revision: string; qty: number }>();
  for (const inst of instances) {
    const linked = (inst as { readonly linked?: { readonly path?: string; readonly version?: string } }).linked;
    const rawSource = inst.part?.id || linked?.path || inst.part?.source || inst.name || inst.id;
    const childPartId = derivePlmPartId(rawSource, (inst.doc?.instances?.length ?? 0) > 0);
    const childRev =
      (inst.part?.rev && inst.part.rev.trim())
      || (linked?.version && linked.version.trim())
      || latestVaultRevByPart.get(childPartId)
      || 'A';
    const key = `${childPartId}@${childRev}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.qty += 1;
    } else {
      grouped.set(key, { partId: childPartId, revision: childRev, qty: 1 });
    }
  }
  return [...grouped.values()];
}

function deriveLinkedDrawingIds(doc: StudioDoc, partId: string): readonly string[] {
  const out = new Set<string>();
  const rawDoc = doc as unknown as Record<string, unknown>;
  if (rawDoc.drawing && typeof rawDoc.drawing === 'object') {
    const drawingObj = rawDoc.drawing as { readonly id?: string; readonly sheets?: readonly { readonly id?: string; readonly name?: string }[] };
    if (typeof drawingObj.id === 'string' && drawingObj.id.trim()) {
      out.add(drawingObj.id.trim());
    } else if (Array.isArray(drawingObj.sheets) && drawingObj.sheets.length > 0) {
      drawingObj.sheets.forEach((s, idx) => {
        out.add(s.id?.trim() || `DWG-${partId}-S${idx + 1}`);
      });
    } else {
      out.add(`DWG-${partId}`);
    }
  }
  return [...out];
}

function deriveLinkedSimIds(doc: StudioDoc, partId: string): readonly string[] {
  const out = new Set<string>();
  const rawDoc = doc as unknown as Record<string, unknown>;
  const robot = doc.robot as { readonly motions?: Readonly<Record<string, unknown>> } | undefined;
  if (robot?.motions && Object.keys(robot.motions).length > 0) {
    for (const motionName of Object.keys(robot.motions)) {
      const slug = sanitizePartSlug(motionName) || 'MOTION';
      out.add(`SIM-${partId}-${slug}`);
    }
  }
  const studies = rawDoc.studies ?? rawDoc.simulations ?? rawDoc.analyses;
  if (Array.isArray(studies)) {
    studies.forEach((entry, idx) => {
      const id = typeof entry === 'object' && entry && 'id' in entry && typeof (entry as { id?: unknown }).id === 'string'
        ? (entry as { id: string }).id.trim()
        : `SIM-${partId}-${idx + 1}`;
      if (id) out.add(id);
    });
  }
  return [...out];
}

/**
 * Derive a complete, non-hardcoded PLM check-in payload and ECO gate inputs from the live StudioDoc,
 * optional VersionLog, and existing Vault revisions (#762).
 */
export function derivePlmCheckInPayload(input: DerivePlmCheckInInput): DerivedPlmCheckIn {
  const { doc, activePartName, vaultRevisions = [], versionLog, evaluatedBodies } = input;
  const isAssembly = (doc.instances?.length ?? 0) > 0;
  const cleanName = (activePartName ?? '').replace(/\.(bcad|json)$/i, '').trim() || (isAssembly ? 'Untitled Assembly' : 'Untitled Part');
  const partId = derivePlmPartId(cleanName, isAssembly);

  const matchingRevs = vaultRevisions.filter((r) => r.partId === partId);
  const latestVaultRev = matchingRevs.length > 0 ? matchingRevs[matchingRevs.length - 1] : undefined;

  const logEntries = versionLog ? versionsOf(versionLog) : [];
  let revision: string;
  let parentRevision: string | undefined;
  if (latestVaultRev) {
    parentRevision = latestVaultRev.revision;
    revision = incrementRevisionLabel(latestVaultRev.revision);
  } else if (logEntries.length > 1) {
    // Derive alphabetic revision index from saved VersionLog history when no vault revision exists yet
    let rev = 'A';
    for (let i = 1; i < logEntries.length; i++) rev = incrementRevisionLabel(rev);
    revision = rev;
    parentRevision = undefined;
  } else {
    revision = 'A';
    parentRevision = undefined;
  }

  const processCategory = derivePlmProcessCategory(doc);

  let brepValid = true;
  let totalMassG = 0;
  let evaluatedFeatureCount = doc.nodes.filter((n) => !n.suppressed && n.kind !== 'sketch').length;

  if (evaluatedBodies) {
    totalMassG += sumBodiesMassG(evaluatedBodies);
    brepValid = evaluatedBodies.length > 0 || isAssembly;
  } else if (doc.nodes.length > 0) {
    try {
      const res = evaluateDoc(doc, 2);
      if (res.ok) {
        totalMassG += sumBodiesMassG(res.bodies);
        brepValid = res.bodies.length > 0 || isAssembly;
      } else {
        brepValid = false;
      }
    } catch {
      brepValid = false;
    }
  } else if (!isAssembly) {
    brepValid = false;
  }

  // Add mass from active assembly instances when present
  for (const inst of doc.instances ?? []) {
    if ((inst as { suppressed?: boolean }).suppressed) continue;
    if (inst.doc?.nodes?.length) {
      evaluatedFeatureCount += inst.doc.nodes.filter((n) => !n.suppressed && n.kind !== 'sketch').length;
      try {
        const instEval = evaluateDoc(inst.doc, 2);
        if (instEval.ok) {
          totalMassG += sumBodiesMassG(instEval.bodies);
        } else {
          brepValid = false;
        }
      } catch {
        brepValid = false;
      }
    }
  }

  const unitMassG = round1(Math.max(0, totalMassG));
  const rates = PROCESS_COST_RATES[processCategory];
  const unitCostUsd = unitMassG > 0 || evaluatedFeatureCount > 0 || isAssembly
    ? round2(rates.base + unitMassG * rates.perGram + evaluatedFeatureCount * rates.perFeature)
    : 0;

  const children = derivePlmBomChildren(doc, vaultRevisions);
  const linkedDrawingIds = deriveLinkedDrawingIds(doc, partId);
  const linkedMateIds = (doc.mates ?? []).map((m) => m.id).filter(Boolean);
  const linkedSimIds = deriveLinkedSimIds(doc, partId);

  const author = (input.author ?? '').trim() || 'studio-user';
  const dfmCriticalCount = input.dfmCriticalCount ?? (brepValid ? 0 : 1);
  const assemblyInterferenceCount = input.assemblyInterferenceCount ?? 0;

  return {
    partId,
    revision,
    ...(parentRevision ? { parentRevision } : {}),
    name: cleanName,
    author,
    unitMassG,
    unitCostUsd,
    processCategory,
    requiredApprovals: 1,
    children,
    linkedDrawingIds,
    linkedMateIds,
    linkedSimIds,
    gateChecks: {
      brepValid,
      dfmCriticalCount,
      assemblyInterferenceCount,
    },
  };
}
