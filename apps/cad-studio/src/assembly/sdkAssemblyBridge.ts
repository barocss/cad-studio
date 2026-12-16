/**
 * Bridge from Studio's active `StudioDoc` (root solid bodies and/or placed assembly instances)
 * to `@barocss/cad/assembly` (`createAssembly`, `solveAssembly`, `checkAssemblyInterference`,
 * `measureMinClearance`, `generateAssemblyBom` `indented | flat | per-parent`,
 * `computeExplodedTransforms`, and `exportSolvedAssemblyStep`).
 */
import type { Brep } from '@barocss/cad';
import {
  checkAssemblyInterference,
  computeExplodedTransforms,
  createAssembly,
  exportSolvedAssemblyStep,
  generateAssemblyBom,
  measureMinClearance,
  solveAssembly,
  type Assembly,
  type AssemblyBomMode,
  type AssemblyBomReport,
  type AssemblyClearanceSummary,
  type AssemblyIntentionalInterference,
  type AssemblyInterferencePairDetail,
  type AssemblyInterferenceSummary,
  type AssemblyMateTarget,
  type AssemblySolveResult,
  type ExplodedAssemblyResult,
} from '@barocss/cad/assembly';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { snapshotOf, type BodyResult } from '@barocss/cad-model/engine';
import type { DrawingBomRow } from '@barocss/cad-projection/pdf';

type StudioInstance = NonNullable<StudioDoc['instances']>[number];

export const SDK_ASSEMBLY_BOM_MODES: readonly { readonly id: AssemblyBomMode; readonly label: string }[] = Object.freeze([
  Object.freeze({ id: 'per-parent', label: 'Per-Parent' }),
  Object.freeze({ id: 'flat', label: 'Flat Rollup' }),
  Object.freeze({ id: 'indented', label: 'Indented Tree' }),
]);

export interface SdkAssemblyPartMapping {
  readonly partId: string;
  readonly bodyIndex?: number;
  readonly instanceId?: string;
}

export interface StudioSdkAssemblyEvaluation {
  readonly solved: AssemblySolveResult;
  readonly interference: AssemblyInterferenceSummary;
  readonly clearance: AssemblyClearanceSummary;
  readonly bom: AssemblyBomReport;
  readonly exploded: ExplodedAssemblyResult;
  readonly partMappings: ReadonlyMap<string, SdkAssemblyPartMapping>;
}

const DEFAULT_DENSITY_KG_M3 = 2700;

function extractBrepsFromDoc(doc: StudioDoc): readonly { readonly id: string; readonly brep: Brep }[] {
  try {
    const snap = snapshotOf(doc);
    const out: { id: string; brep: Brep }[] = [];
    for (let i = 0; i < snap.outputs.length; i++) {
      const item = snap.outputs[i];
      if (item.brep) {
        out.push({ id: item.feature || `body_${i + 1}`, brep: item.brep });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function canonicalInstanceShapeKey(instDoc: StudioDoc): string {
  const params = Object.keys(instDoc.parameters ?? {})
    .sort()
    .map(k => [k, instDoc.parameters[k]]);
  return JSON.stringify({ nodes: instDoc.nodes, parameters: params });
}

function addInstanceToAssembly(
  target: Assembly,
  inst: StudioInstance,
  mappings: Map<string, SdkAssemblyPartMapping>,
  parentPrefix: string,
  canonicalByShape: Map<string, { readonly name: string; readonly partNumber: string }>,
): number {
  const safeId = inst.id.replace(/[^A-Za-z0-9_-]/g, '_');
  const scopedPath = parentPrefix ? `${parentPrefix}/${safeId}` : safeId;
  const pos: [number, number, number] = [
    inst.position?.[0] ?? 0,
    inst.position?.[1] ?? 0,
    inst.position?.[2] ?? 0,
  ];
  const rotDeg: [number, number, number] = [
    inst.rotation?.[0] ?? 0,
    inst.rotation?.[1] ?? 0,
    inst.rotation?.[2] ?? 0,
  ];
  const childInstances = inst.doc.instances ?? [];
  const childBreps = extractBrepsFromDoc(inst.doc);

  if (childInstances.length > 0 || childBreps.length > 1) {
    const sub = createAssembly(inst.name || safeId);
    let count = 0;
    for (let i = 0; i < childBreps.length; i++) {
      const partId = `${safeId}_b${i + 1}`;
      sub.addPart(partId, childBreps[i].brep, {
        name: childBreps.length > 1 ? `${inst.name || safeId} #${i + 1}` : (inst.name || safeId),
        partNumber: inst.doc.drawing?.titleBlock?.number || partId.toUpperCase(),
        material: inst.doc.drawing?.titleBlock?.material || 'Aluminum 6061',
        density: DEFAULT_DENSITY_KG_M3,
        fixed: Boolean(inst.grounded),
      });
      mappings.set(`${scopedPath}/${partId}`, { partId: `${scopedPath}/${partId}`, instanceId: inst.id });
      count++;
    }
    for (const nested of childInstances) {
      count += addInstanceToAssembly(sub, nested, mappings, scopedPath, canonicalByShape);
    }
    if (count > 0) {
      target.addSubassembly(safeId, sub, {
        name: inst.name || safeId,
        partNumber: `SUB-${safeId.toUpperCase()}`,
        transform: { position: pos, rotationDeg: rotDeg },
        fixed: Boolean(inst.grounded),
      });
    }
    return count;
  }

  if (childBreps.length === 1) {
    const explicitNumber = inst.doc.drawing?.titleBlock?.number;
    const shapeKey = canonicalInstanceShapeKey(inst.doc);
    let canonical = explicitNumber ? undefined : canonicalByShape.get(shapeKey);
    const rawName = inst.name || safeId;
    const partNumber = explicitNumber
      ?? canonical?.partNumber
      ?? rawName.toUpperCase().replace(/\s+/g, '-');
    const displayName = canonical?.name ?? rawName;
    if (!explicitNumber && !canonical) {
      canonical = { name: displayName, partNumber };
      canonicalByShape.set(shapeKey, canonical);
    }
    target.addPart(safeId, childBreps[0].brep, {
      name: displayName,
      partNumber,
      material: inst.doc.drawing?.titleBlock?.material || 'Aluminum 6061',
      density: DEFAULT_DENSITY_KG_M3,
      transform: { position: pos, rotationDeg: rotDeg },
      fixed: Boolean(inst.grounded),
    });
    mappings.set(scopedPath, { partId: scopedPath, instanceId: inst.id });
    return 1;
  }
  return 0;
}

/**
 * Builds and solves a `@barocss/cad/assembly` `Assembly` from Studio's active document
 * (supporting both multi-body solid parts and hierarchical placed `doc.instances`).
 */
export function buildAndSolveStudioSdkAssembly(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  assemblyName = 'Studio Assembly',
): { readonly solved: AssemblySolveResult; readonly partMappings: ReadonlyMap<string, SdkAssemblyPartMapping> } | null {
  const asm = createAssembly(assemblyName);
  const mappings = new Map<string, SdkAssemblyPartMapping>();
  let totalAdded = 0;

  const rootBreps = extractBrepsFromDoc(doc);
  const canonicalByShape = new Map<string, { readonly name: string; readonly partNumber: string }>();
  for (let i = 0; i < rootBreps.length; i++) {
    const partId = `body_${i + 1}`;
    const body = bodies[i];
    const displayName =
      (body?.key && doc.bodies?.[body.key]?.name)
      || (rootBreps.length === 1 ? assemblyName : `${assemblyName} #${i + 1}`);
    asm.addPart(partId, rootBreps[i].brep, {
      name: displayName,
      partNumber: doc.drawing?.titleBlock?.number
        ? (rootBreps.length > 1 ? `${doc.drawing.titleBlock.number}-${i + 1}` : doc.drawing.titleBlock.number)
        : `PART-${String(i + 1).padStart(2, '0')}`,
      material: doc.drawing?.titleBlock?.material || 'Aluminum 6061',
      density: DEFAULT_DENSITY_KG_M3,
      fixed: i === 0,
    });
    mappings.set(partId, { partId, bodyIndex: i });
    totalAdded++;
  }

  const instancePartId = new Map<string, string>();
  for (const inst of doc.instances ?? []) {
    const safeId = inst.id.replace(/[^A-Za-z0-9_-]/g, '_');
    const added = addInstanceToAssembly(asm, inst, mappings, '', canonicalByShape);
    if (added > 0) instancePartId.set(inst.id, safeId);
    totalAdded += added;
  }

  if (totalAdded === 0) return null;

  // Translate Studio document mates into `@barocss/cad/assembly` mates so the SDK solver
  // computes accurate reduced degrees of freedom (e.g. coincident 6 → 3 DOF, rigid → 0 DOF, #579).
  const resolveMatePartId = (partRef: string): string | null => {
    if (!partRef || partRef === 'root') {
      return rootBreps.length > 0 ? 'body_1' : null;
    }
    return instancePartId.get(partRef) ?? null;
  };
  const buildMateTarget = (
    partId: string,
    ref: { readonly face: string; readonly sig?: { readonly p: readonly [number, number, number]; readonly d?: readonly [number, number, number] } },
  ): AssemblyMateTarget => {
    const sig = ref.sig;
    if (sig?.p && sig.d) {
      const len = Math.hypot(sig.d[0], sig.d[1], sig.d[2]);
      if (len > 1e-6) {
        return {
          part: partId,
          origin: [sig.p[0], sig.p[1], sig.p[2]],
          axis: [sig.d[0] / len, sig.d[1] / len, sig.d[2] / len],
        };
      }
    }
    if (ref.face) {
      return { part: partId, face: ref.face };
    }
    return { part: partId, origin: [0, 0, 0], axis: [0, 0, 1] };
  };

  for (let i = 0; i < (doc.mates?.length ?? 0); i++) {
    const mate = doc.mates![i];
    const partA = resolveMatePartId(mate.a.part);
    const partB = resolveMatePartId(mate.b.part);
    if (!partA || !partB || partA === partB) continue;
    const targetA = buildMateTarget(partA, mate.a);
    const targetB = buildMateTarget(partB, mate.b);
    const orientation = mate.flip ? 'aligned' : 'opposed';
    try {
      if (mate.kind === 'lock' || mate.kind === 'fastened') {
        asm.addMate({ id: mate.id || `mate_${i + 1}`, kind: 'rigid', targetA, targetB, orientation });
      } else if (mate.kind === 'coincident' || mate.kind === 'tangent') {
        asm.addMate({
          id: mate.id || `mate_${i + 1}`,
          kind: 'coincident',
          targetA,
          targetB,
          orientation,
          ...(typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? { offsetMm: mate.distance } : {}),
        });
      } else if (mate.kind === 'concentric' || mate.kind === 'cylindrical') {
        asm.addMate({
          id: mate.id || `mate_${i + 1}`,
          kind: 'concentric',
          targetA,
          targetB,
          orientation,
        });
      } else if (mate.kind === 'distance') {
        asm.addMate({
          id: mate.id || `mate_${i + 1}`,
          kind: 'distance',
          targetA,
          targetB,
          distanceMm: typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? mate.distance : 0,
          orientation,
        });
      } else if (mate.kind === 'ball' || mate.kind === 'universal') {
        asm.addMate({
          id: mate.id || `mate_${i + 1}`,
          kind: 'revolute',
          targetA,
          targetB,
          orientation: 'aligned',
        });
      }
    } catch {
      // Skip unsupported or unresolvable mate references without breaking the rest of the assembly report.
    }
  }

  const solved = solveAssembly(asm);
  return { solved, partMappings: mappings };
}

export interface AssemblyPairClassificationUi {
  readonly label: string;
  readonly tone: 'danger' | 'ok' | 'info' | 'muted';
  readonly allowanceWarning: boolean;
}

/** Classifies a `v0.4.0` `#29179` assembly pair for Studio's Interference UI (`Intentional press-fit ✓` vs `Collision` vs `Contact`). */
export function classifyAssemblyPairUi(pair: AssemblyInterferencePairDetail): AssemblyPairClassificationUi {
  if (pair.classification === 'intentional') {
    const kind = pair.intentionalKind ?? 'press-fit';
    return Object.freeze({
      label: pair.inferred ? `Intentional ${kind} ✓ (inferred)` : `Intentional ${kind} ✓`,
      tone: 'ok',
      allowanceWarning: false,
    });
  }
  if (pair.classification === 'collision') {
    return Object.freeze({
      label: pair.allowanceExceeded ? 'Collision · Allowance Exceeded' : 'Collision',
      tone: 'danger',
      allowanceWarning: Boolean(pair.allowanceExceeded),
    });
  }
  if (pair.classification === 'contact') {
    return Object.freeze({
      label: 'Contact',
      tone: 'info',
      allowanceWarning: false,
    });
  }
  return Object.freeze({
    label: 'Clear',
    tone: 'muted',
    allowanceWarning: false,
  });
}

/**
 * Evaluates full `@barocss/cad/assembly` interference (`#29179` intentional press-fit vs collision + overlap depth),
 * minimum clearance, `#30863` BOM rollup, and deterministic exploded transforms for Studio's Assemble / BOM inspector panels.
 */
export function evaluateStudioSdkAssembly(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  options: {
    readonly assemblyName?: string;
    readonly bomMode?: AssemblyBomMode;
    readonly explodeScale?: number;
    readonly intentional?: readonly AssemblyIntentionalInterference[];
    readonly inferPressFitMaxDepthMm?: number;
  } = {},
): StudioSdkAssemblyEvaluation | null {
  try {
    const built = buildAndSolveStudioSdkAssembly(doc, bodies, options.assemblyName);
    if (!built) return null;
    const { solved, partMappings } = built;
    const interference = checkAssemblyInterference(solved, {
      computeExactVolume: true,
      ...(options.intentional?.length ? { intentional: options.intentional } : {}),
      ...(options.inferPressFitMaxDepthMm !== undefined && options.inferPressFitMaxDepthMm > 0
        ? { inferPressFitMaxDepthMm: options.inferPressFitMaxDepthMm }
        : {}),
    });
    const clearance = measureMinClearance(solved);
    const bom = generateAssemblyBom(solved, { mode: options.bomMode ?? 'per-parent' });
    const explodeScale = Math.max(0, Math.min(3, options.explodeScale ?? 0));
    const exploded = computeExplodedTransforms(solved, { scale: explodeScale, anchorFixed: true });
    return { solved, interference, clearance, bom, exploded, partMappings };
  } catch {
    return null;
  }
}

/** Exports the active Studio assembly (assembled or exploded) as multi-level STEP AP242. */
export function exportStudioSdkAssemblyStep(
  evaluation: StudioSdkAssemblyEvaluation,
  options: { readonly exploded?: boolean } = {},
): string {
  return exportSolvedAssemblyStep(evaluation.solved, {
    schema: 'AP242',
    ...(options.exploded ? { exploded: evaluation.exploded } : {}),
  });
}

/** Converts a `@barocss/cad/assembly` `AssemblyBomReport` directly into `@barocss/cad-projection` `DrawingBomRow[]`. */
export function drawingBomRowsFromAssemblyReport(report: AssemblyBomReport): readonly DrawingBomRow[] {
  return report.rows.map((row, idx) => ({
    item: row.itemNumber || String(idx + 1),
    itemNumber: row.itemNumber || String(idx + 1),
    partNumber: row.partNumber,
    description: row.name,
    name: row.name,
    material: row.material,
    quantity: row.quantity,
    perParentQuantity: row.perParentQuantity,
    massGrams: Math.round(row.totalMassKg * 1000 * 10) / 10,
  }));
}
