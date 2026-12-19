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
import { BASE, type FaceTable } from '@barocss/cad-model/assembly';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { cachedFaceTableOf, cachedSnapshotOf } from '../ui/cachedDocSnapshot';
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

export interface StudioSdkAssemblyFastEvaluation {
  readonly solved: AssemblySolveResult;
  readonly bom: AssemblyBomReport;
  readonly exploded: ExplodedAssemblyResult;
  readonly partMappings: ReadonlyMap<string, SdkAssemblyPartMapping>;
}

export interface StudioSdkAssemblyClashEvaluation {
  readonly interference: AssemblyInterferenceSummary;
  readonly clearance: AssemblyClearanceSummary;
}

export interface StudioSdkAssemblyEvaluation extends StudioSdkAssemblyFastEvaluation, StudioSdkAssemblyClashEvaluation {}

const DEFAULT_DENSITY_KG_M3 = 2700;

const BREP_LIST_CACHE = new WeakMap<StudioDoc, readonly { readonly id: string; readonly brep: Brep }[]>();

function extractBrepsFromDoc(doc: StudioDoc): readonly { readonly id: string; readonly brep: Brep }[] {
  const hit = BREP_LIST_CACHE.get(doc);
  if (hit !== undefined) return hit;
  try {
    const snap = cachedSnapshotOf(doc);
    const out: { id: string; brep: Brep }[] = [];
    for (let i = 0; i < snap.outputs.length; i++) {
      const item = snap.outputs[i];
      if (item.brep) {
        out.push({ id: item.feature || `body_${i + 1}`, brep: item.brep });
      }
    }
    const frozen = Object.freeze(out);
    BREP_LIST_CACHE.set(doc, frozen);
    return frozen;
  } catch {
    return [];
  }
}

function safeFaceTableOf(doc: StudioDoc): FaceTable | undefined {
  return cachedFaceTableOf(doc);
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
  const faceTables = new Map<string, FaceTable>();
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
  if (rootBreps.length > 0 && (doc.mates?.length ?? 0) > 0) {
    const rootTable = safeFaceTableOf(doc);
    if (rootTable) faceTables.set('body_1', rootTable);
  }

  const instancePartId = new Map<string, string>();
  for (const inst of doc.instances ?? []) {
    const safeId = inst.id.replace(/[^A-Za-z0-9_-]/g, '_');
    const added = addInstanceToAssembly(asm, inst, mappings, '', canonicalByShape);
    if (added > 0) {
      instancePartId.set(inst.id, safeId);
      if ((doc.mates?.length ?? 0) > 0) {
        const instTable = safeFaceTableOf(inst.doc);
        if (instTable) faceTables.set(safeId, instTable);
      }
    }
    totalAdded += added;
  }

  if (totalAdded === 0) return null;

  // Translate Studio document mates into `@barocss/cad/assembly` mates so the SDK solver
  // computes accurate reduced degrees of freedom (e.g. coincident 6 → 3 DOF, rigid → 0 DOF, #579).
  const resolveMatePartId = (partRef: string): string | null => {
    if (!partRef || partRef === 'root' || partRef === BASE) {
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
    const face = ref.face ? faceTables.get(partId)?.[ref.face] : undefined;
    if (face) {
      const asVec3 = (v: unknown): readonly [number, number, number] | undefined => (
        Array.isArray(v) && v.length >= 3
        && typeof v[0] === 'number' && typeof v[1] === 'number' && typeof v[2] === 'number'
          ? [v[0], v[1], v[2]]
          : undefined
      );
      const raw = face as unknown as Record<string, unknown>;
      const point = asVec3(raw.centre) ?? asVec3(raw.center) ?? asVec3(raw.point);
      const dir = asVec3(raw.normal) ?? asVec3(raw.axis) ?? asVec3(raw.dir);
      if (point && dir) {
        const len = Math.hypot(dir[0], dir[1], dir[2]);
        if (len > 1e-6) {
          return {
            part: partId,
            origin: [point[0], point[1], point[2]],
            axis: [dir[0] / len, dir[1] / len, dir[2] / len],
          };
        }
      }
      if (point) {
        return { part: partId, origin: [point[0], point[1], point[2]], axis: [0, 0, 1] };
      }
    }
    if (ref.face) {
      return { part: partId, face: ref.face };
    }
    return { part: partId, origin: [0, 0, 0], axis: [0, 0, 1] };
  };

  type GeomTarget = {
    readonly part: string;
    readonly origin: [number, number, number];
    readonly axis: [number, number, number];
  };
  const isGeomTarget = (target: AssemblyMateTarget): target is GeomTarget =>
    'origin' in target && 'axis' in target && Boolean(target.origin) && Boolean(target.axis);

  type ResolvedMate = {
    readonly index: number;
    readonly mate: NonNullable<StudioDoc['mates']>[number];
    readonly partA: string;
    readonly partB: string;
    readonly targetA: AssemblyMateTarget;
    readonly targetB: AssemblyMateTarget;
  };
  const resolvedMates: ResolvedMate[] = [];
  for (let i = 0; i < (doc.mates?.length ?? 0); i++) {
    const mate = doc.mates![i];
    const partA = resolveMatePartId(mate.a.part);
    const partB = resolveMatePartId(mate.b.part);
    if (!partA || !partB || partA === partB) continue;
    resolvedMates.push({
      index: i,
      mate,
      partA,
      partB,
      targetA: buildMateTarget(partA, mate.a),
      targetB: buildMateTarget(partB, mate.b),
    });
  }

  const projectOntoAxis = (
    cyl: GeomTarget,
    plane: GeomTarget,
  ): [number, number, number] => {
    const dx = plane.origin[0] - cyl.origin[0];
    const dy = plane.origin[1] - cyl.origin[1];
    const dz = plane.origin[2] - cyl.origin[2];
    const t = dx * cyl.axis[0] + dy * cyl.axis[1] + dz * cyl.axis[2];
    return [
      cyl.origin[0] + t * cyl.axis[0],
      cyl.origin[1] + t * cyl.axis[1],
      cyl.origin[2] + t * cyl.axis[2],
    ];
  };

  const consumed = new Set<number>();
  for (let idx = 0; idx < resolvedMates.length; idx++) {
    if (consumed.has(idx)) continue;
    const item = resolvedMates[idx];
    const { mate, partA, partB, targetA, targetB } = item;

    // Pair coaxial concentric + coincident mates between the same part pair into a single revolute
    // joint so the SDK solver does not flag redundant tilt equations as over-constrained.
    if (mate.kind === 'concentric' || mate.kind === 'cylindrical') {
      const pairIdx = resolvedMates.findIndex((other, j) =>
        j > idx
        && !consumed.has(j)
        && other.mate.kind === 'coincident'
        && (other.mate.distance === undefined || other.mate.distance === 0)
        && ((other.partA === partA && other.partB === partB) || (other.partA === partB && other.partB === partA)),
      );
      if (pairIdx >= 0) {
        const coin = resolvedMates[pairIdx];
        const planeA = coin.partA === partA ? coin.targetA : coin.targetB;
        const planeB = coin.partA === partA ? coin.targetB : coin.targetA;
        if (isGeomTarget(targetA) && isGeomTarget(targetB) && isGeomTarget(planeA) && isGeomTarget(planeB)) {
          const dotA = targetA.axis[0] * planeA.axis[0] + targetA.axis[1] * planeA.axis[1] + targetA.axis[2] * planeA.axis[2];
          const dotB = targetB.axis[0] * planeB.axis[0] + targetB.axis[1] * planeB.axis[1] + targetB.axis[2] * planeB.axis[2];
          if (Math.abs(dotA) > 0.999 && Math.abs(dotB) > 0.999) {
            const originA = projectOntoAxis(targetA, planeA);
            const originB = projectOntoAxis(targetB, planeB);
            const wantAligned = coin.mate.flip ? (dotA * dotB > 0) : (dotA * dotB < 0);
            try {
              asm.addMate({
                id: `${mate.id || `mate_${item.index + 1}`}+${coin.mate.id || `mate_${coin.index + 1}`}`,
                kind: 'revolute',
                targetA: { part: partA, origin: originA, axis: targetA.axis },
                targetB: { part: partB, origin: originB, axis: targetB.axis },
                orientation: wantAligned ? 'aligned' : 'opposed',
              });
              consumed.add(idx);
              consumed.add(pairIdx);
              continue;
            } catch {
              // Fall through to individual mate translation if revolute fails.
            }
          }
        }
      }
    }

    const planarOrientation = mate.flip ? 'aligned' : 'opposed';
    const axialOrientation = mate.flip ? 'opposed' : 'aligned';
    try {
      if (mate.kind === 'lock' || mate.kind === 'fastened') {
        asm.addMate({ id: mate.id || `mate_${item.index + 1}`, kind: 'rigid', targetA, targetB, orientation: planarOrientation });
      } else if (mate.kind === 'coincident' || mate.kind === 'tangent') {
        asm.addMate({
          id: mate.id || `mate_${item.index + 1}`,
          kind: 'coincident',
          targetA,
          targetB,
          orientation: planarOrientation,
          ...(typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? { offsetMm: mate.distance } : {}),
        });
      } else if (mate.kind === 'concentric' || mate.kind === 'cylindrical') {
        asm.addMate({
          id: mate.id || `mate_${item.index + 1}`,
          kind: 'concentric',
          targetA,
          targetB,
          orientation: axialOrientation,
        });
      } else if (mate.kind === 'distance') {
        asm.addMate({
          id: mate.id || `mate_${item.index + 1}`,
          kind: 'distance',
          targetA,
          targetB,
          distanceMm: typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? mate.distance : 0,
          orientation: planarOrientation,
        });
      } else if (mate.kind === 'ball' || mate.kind === 'universal') {
        asm.addMate({
          id: mate.id || `mate_${item.index + 1}`,
          kind: 'revolute',
          targetA,
          targetB,
          orientation: 'aligned',
        });
      } else if (mate.kind === 'screw') {
        asm.addMate({
          id: mate.id || `mate_${item.index + 1}`,
          kind: 'screw',
          targetA,
          targetB,
          orientation: axialOrientation,
          pitchMm: typeof mate.pitchMmPerRev === 'number' && Number.isFinite(mate.pitchMmPerRev) && mate.pitchMmPerRev > 0 ? mate.pitchMmPerRev : 1,
          ...(mate.hand ? { hand: mate.hand } : {}),
          ...(typeof mate.driveAngle === 'number' && Number.isFinite(mate.driveAngle) ? { angleDeg: mate.driveAngle } : {}),
          ...(typeof mate.driveDistance === 'number' && Number.isFinite(mate.driveDistance) ? { travelMm: mate.driveDistance } : {}),
        });
      } else if (mate.kind === 'slot') {
        asm.addMate({
          id: mate.id || `mate_${item.index + 1}`,
          kind: 'slot',
          slotTarget: targetA,
          followerTarget: targetB,
          slotLengthMm: typeof mate.distance === 'number' && Number.isFinite(mate.distance) && mate.distance > 0 ? mate.distance : 20,
          orientation: axialOrientation,
          ...(typeof mate.pathDistance === 'number' && Number.isFinite(mate.pathDistance) ? { positionMm: mate.pathDistance } : {}),
          ...(typeof mate.pathRatio === 'number' && Number.isFinite(mate.pathRatio) ? { fraction: mate.pathRatio } : {}),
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
export const EMPTY_SDK_INTERFERENCE: AssemblyInterferenceSummary = Object.freeze({
  hasInterference: false,
  interferingPairCount: 0,
  totalInterferenceVolumeMm3: 0,
  minClearanceMm: Infinity,
  pairs: Object.freeze([]),
  hasCollision: false,
  collisionPairCount: 0,
  intentionalPairCount: 0,
  totalCollisionVolumeMm3: 0,
  unchecked: Object.freeze([]),
});

export const EMPTY_SDK_CLEARANCE: AssemblyClearanceSummary = Object.freeze({
  minClearanceMm: Infinity,
  closestPair: null,
  pairs: Object.freeze([]),
});

/** Derives `AssemblyClearanceSummary` in O(P) from `checkAssemblyInterference` output without re-running pairwise interference (#1088). */
export function clearanceFromInterference(interference: AssemblyInterferenceSummary): AssemblyClearanceSummary {
  const pairs = interference.pairs.map(p => ({
    idA: p.idA,
    idB: p.idB,
    minClearanceMm: p.minClearanceMm,
    interfering: p.interfering,
    closestPointA: p.closestPointA,
    closestPointB: p.closestPointB,
  }));
  let closestPair: (typeof pairs)[number] | null = null;
  for (const p of pairs) {
    if (!closestPair || p.minClearanceMm < closestPair.minClearanceMm) {
      closestPair = p;
    }
  }
  return {
    minClearanceMm: closestPair ? closestPair.minClearanceMm : Infinity,
    closestPair,
    pairs,
  };
}

/**
 * Fast main-thread safe assembly solver, BOM rollup, and exploded transform evaluation (<15 ms on 100+ parts).
 * Decoupled from O(N^2) pairwise clash/clearance checks so `Assemble` mount, `Explode` slider ticks,
 * and 2D `Draw` BOM/Balloons never block the UI thread (#1088).
 */
export function evaluateStudioSdkAssemblyFast(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  options: {
    readonly assemblyName?: string;
    readonly bomMode?: AssemblyBomMode;
    readonly explodeScale?: number;
  } = {},
): StudioSdkAssemblyFastEvaluation | null {
  try {
    const built = buildAndSolveStudioSdkAssembly(doc, bodies, options.assemblyName);
    if (!built) return null;
    const { solved, partMappings } = built;
    const bom = generateAssemblyBom(solved, { mode: options.bomMode ?? 'per-parent' });
    const explodeScale = Math.max(0, Math.min(3, options.explodeScale ?? 0));
    const exploded = computeExplodedTransforms(solved, { scale: explodeScale, anchorFixed: true });
    return { solved, bom, exploded, partMappings };
  } catch {
    return null;
  }
}

/** Evaluates pairwise interference and derived surface clearance for an already-solved assembly (#1088). */
export function evaluateStudioSdkAssemblyClash(
  solved: AssemblySolveResult,
  options: {
    readonly computeExactVolume?: boolean;
    readonly intentional?: readonly AssemblyIntentionalInterference[];
    readonly inferPressFitMaxDepthMm?: number;
  } = {},
): StudioSdkAssemblyClashEvaluation {
  const interference = checkAssemblyInterference(solved, {
    computeExactVolume: options.computeExactVolume ?? true,
    ...(options.intentional?.length ? { intentional: options.intentional } : {}),
    ...(options.inferPressFitMaxDepthMm !== undefined && options.inferPressFitMaxDepthMm > 0
      ? { inferPressFitMaxDepthMm: options.inferPressFitMaxDepthMm }
      : {}),
  });
  const clearance = clearanceFromInterference(interference);
  return { interference, clearance };
}

export function evaluateStudioSdkAssembly(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  options: {
    readonly assemblyName?: string;
    readonly bomMode?: AssemblyBomMode;
    readonly explodeScale?: number;
    readonly computeExactVolume?: boolean;
    readonly intentional?: readonly AssemblyIntentionalInterference[];
    readonly inferPressFitMaxDepthMm?: number;
  } = {},
): StudioSdkAssemblyEvaluation | null {
  try {
    const fast = evaluateStudioSdkAssemblyFast(doc, bodies, options);
    if (!fast) return null;
    const clash = evaluateStudioSdkAssemblyClash(fast.solved, {
      computeExactVolume: options.computeExactVolume ?? true,
      intentional: options.intentional,
      inferPressFitMaxDepthMm: options.inferPressFitMaxDepthMm,
    });
    return { ...fast, ...clash };
  } catch {
    return null;
  }
}

/** Exports the active Studio assembly (assembled or exploded) as multi-level STEP AP242. */
export function exportStudioSdkAssemblyStep(
  evaluation: Pick<StudioSdkAssemblyFastEvaluation, 'solved' | 'exploded'>,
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
