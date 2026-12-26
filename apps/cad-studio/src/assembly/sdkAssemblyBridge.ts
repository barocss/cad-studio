/**
 * Bridge from Studio's active `StudioDoc` (root solid bodies and/or placed assembly instances)
 * to `@barocss/cad/assembly` (`createAssembly`, `solveAssembly`, `checkAssemblyInterference`,
 * `measureMinClearance`, `generateAssemblyBom` `indented | flat | per-parent`,
 * `computeExplodedTransforms`, and `exportSolvedAssemblyStep`).
 */
import { activeMatesOnly, isMateSuppressed } from './mateSuppression';
import { brepMassProperties, type Brep } from '@barocss/cad';
import {
  checkAssemblyInterference,
  computeExplodedTransforms,
  createAssembly,
  exportSolvedAssemblyStep,
  fromUnifiedMateKind,
  generateAssemblyBom,
  solveUnifiedAssembly,
  toUnifiedMateKind,
  UNIFIED_MATE_KINDS,
  type Assembly,
  type AssemblyBomMode,
  type AssemblyBomReport,
  type AssemblyClearanceSummary,
  type AssemblyIntentionalInterference,
  type AssemblyInterferencePairDetail,
  type AssemblyInterferenceSummary,
  type AssemblyMate,
  type AssemblyMateTarget,
  type AssemblySolveResult,
  type ExplodedAssemblyResult,
  type Matrix4,
  type SolvedAssemblyState,
  type UnifiedMateKind,
} from '@barocss/cad/assembly';
import { bodyMaterialOf, bodyName, lookOf } from '@barocss/cad-model/app';
import { isBodyLocked, type ExtendedBodyLook } from '../app/multiBodyActions';
import { BASE, looksDocOf, pathLengthOf, solveAssembly as solveModelAssembly, type FaceTable, type MateKind } from '@barocss/cad-model/assembly';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { placementOf, type BodyResult } from '@barocss/cad-model/engine';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { gearPairAt, jointTreeOf, type FkResult, type JointTree } from '@barocss/cad-model/robot';
import { loopCloserOf } from '@barocss/cad-model/robot/loop';
import { resolveAnchoredInstanceMotions } from '../viewport/instancePose';
import { cachedEvaluateDoc, cachedFaceTableOf, cachedSnapshotOf } from '../ui/cachedDocSnapshot';
import type { DrawingBomRow } from '@barocss/cad-projection/pdf';
import { filterDesignBodiesForBomAndExport } from './ghostReferenceWorkflow';

export { UNIFIED_MATE_KINDS, toUnifiedMateKind, fromUnifiedMateKind, type SolvedAssemblyState, type UnifiedMateKind };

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

export interface StudioSdkAssemblyBuildOptions {
  readonly instanceWorldMatrices?: Readonly<Record<string, Matrix4>>;
  readonly lockToWorldMatrices?: boolean;
  /** When true, skips coaxial `concentric + coincident -> revolute` pairing so every authored mate edge stays 1:1. */
  readonly preserveRawMateKinds?: boolean;
  /** Active Studio session material ID fallback (matches SelectionInspector mass density when body material is assumed, #1967). */
  readonly defaultMaterialId?: string;
}

export interface StudioSdkAssemblyFastEvaluation {
  readonly solved: AssemblySolveResult;
  readonly solvedState: SolvedAssemblyState;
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

const IDENTITY_MATRIX4: Matrix4 = Object.freeze([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]) as Matrix4;

function mat3AndPosToMatrix4(m: ArrayLike<number>, t: ArrayLike<number>): Matrix4 {
  return [
    m[0] ?? 1, m[1] ?? 0, m[2] ?? 0, t[0] ?? 0,
    m[3] ?? 0, m[4] ?? 1, m[5] ?? 0, t[1] ?? 0,
    m[6] ?? 0, m[7] ?? 0, m[8] ?? 1, t[2] ?? 0,
    0, 0, 0, 1,
  ];
}

function multiplyMatrix4(a: Matrix4, b: Matrix4): Matrix4 {
  return [
    a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
    a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
    a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
    a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],

    a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
    a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
    a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
    a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],

    a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
    a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
    a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
    a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11],

    0, 0, 0, 1,
  ];
}

function invertRigidMatrix4(m: Matrix4): Matrix4 {
  const r00 = m[0], r01 = m[1], r02 = m[2], tx = m[3];
  const r10 = m[4], r11 = m[5], r12 = m[6], ty = m[7];
  const r20 = m[8], r21 = m[9], r22 = m[10], tz = m[11];
  return [
    r00, r10, r20, -(r00 * tx + r10 * ty + r20 * tz),
    r01, r11, r21, -(r01 * tx + r11 * ty + r21 * tz),
    r02, r12, r22, -(r02 * tx + r12 * ty + r22 * tz),
    0, 0, 0, 1,
  ];
}

function placementMatrix4Of(inst: Pick<StudioInstance, 'position' | 'rotation'>): Matrix4 {
  const pos: [number, number, number] = [
    inst.position?.[0] ?? 0,
    inst.position?.[1] ?? 0,
    inst.position?.[2] ?? 0,
  ];
  const rot: [number, number, number] = [
    inst.rotation?.[0] ?? 0,
    inst.rotation?.[1] ?? 0,
    inst.rotation?.[2] ?? 0,
  ];
  const p = placementOf({ position: pos, rotation: rot } as StudioInstance);
  return mat3AndPosToMatrix4(p.m, p.t);
}

/**
 * Computes exact row-major 4×4 world SE(3) transformation matrices for every placed instance
 * in `doc.instances` (and nested subassembly instances), composing `placementOf(inst)` with any
 * active forward-kinematics link motion (`jointFk`) while purposefully excluding visual `explode` offsets (#1107).
 */
export function buildStudioInstanceWorldMatrices(
  doc: StudioDoc,
  jointFk?: FkResult | null,
  solvedTransforms?: Readonly<Record<string, Matrix4>>,
): Readonly<Record<string, Matrix4>> {
  let topInstances = doc.instances ?? [];
  if (topInstances.length === 0) return Object.freeze({});
  const activeDocMates = activeMatesOnly(doc.mates);
  if (!solvedTransforms && activeDocMates.length > 0) {
    try {
      const rootTable = doc.nodes.length > 0 || doc.direct?.objects?.length ? safeFaceTableOf(doc) : undefined;
      const instTables = new Map<string, FaceTable>();
      for (const inst of topInstances) {
        const tbl = safeFaceTableOf(inst.doc);
        if (tbl) instTables.set(inst.id, tbl);
      }
      const modelSolved = solveModelAssembly(
        topInstances,
        activeDocMates,
        part => (part === BASE || part === 'root' || part === 'base' ? rootTable : instTables.get(part)),
        topInstances,
      );
      if (!modelSolved.pending && modelSolved.instances.length === topInstances.length) {
        topInstances = modelSolved.instances;
      }
    } catch {
      // Keep authored instance placements if model-level mate settling fails.
    }
  }
  const fkMap = jointFk
    ? resolveAnchoredInstanceMotions(
        topInstances.map(i => i.id),
        jointFk,
        {
          hasBaseBodies: (doc.nodes?.length ?? 0) > 0,
          baseLinkId: doc.robot?.base,
          groundedIds: topInstances.filter(i => i.grounded).map(i => i.id),
        },
      )
    : null;
  const out: Record<string, Matrix4> = {};

  const visit = (
    list: readonly StudioInstance[],
    parentRawPath: string,
    parentSafePath: string,
    parentWorld: Matrix4 | null,
  ): void => {
    for (const inst of list) {
      const rawPath = parentRawPath ? `${parentRawPath}/${inst.id}` : inst.id;
      const safeId = inst.id.replace(/[^A-Za-z0-9_-]/g, '_');
      const safePath = parentSafePath ? `${parentSafePath}/${safeId}` : safeId;
      const localMat = placementMatrix4Of(inst);
      const placedWorld = parentWorld ? multiplyMatrix4(parentWorld, localMat) : localMat;

      const baseWorld: Matrix4 = !parentRawPath && solvedTransforms?.[safeId]
        ? solvedTransforms[safeId]
        : placedWorld;
      let worldMat: Matrix4 = baseWorld;
      if (!parentRawPath && fkMap?.has(inst.id)) {
        const fkMotion = fkMap.get(inst.id)!;
        worldMat = multiplyMatrix4(mat3AndPosToMatrix4(fkMotion.R, fkMotion.t), baseWorld);
      }

      out[rawPath] = worldMat;
      if (safePath !== rawPath) {
        out[safePath] = worldMat;
      }

      const children = inst.doc.instances ?? [];
      if (children.length > 0) {
        visit(children, rawPath, safePath, worldMat);
      }
    }
  };

  visit(topInstances, '', '', null);
  return Object.freeze(out);
}

const BREP_LIST_CACHE = new WeakMap<StudioDoc, readonly { readonly id: string; readonly brep: Brep }[]>();

function extractBrepsFromDoc(doc: StudioDoc): readonly { readonly id: string; readonly brep: Brep }[] {
  const hit = BREP_LIST_CACHE.get(doc);
  if (hit !== undefined) return hit;
  try {
    const snap = cachedSnapshotOf(doc);
    const out: { id: string; brep: Brep }[] = [];
    for (let i = 0; i < snap.outputs.length; i++) {
      const item = snap.outputs[i] as { readonly id?: string; readonly feature?: string; readonly brep?: Brep };
      if (item.brep) {
        out.push({ id: item.id || item.feature || `body_${i + 1}`, brep: item.brep });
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

function normalizeCanonicalPartBaseName(rawName: string | undefined): string {
  const trimmed = (rawName ?? '').trim();
  if (!trimmed) return '';
  if (/^[a-z]$/i.test(trimmed) || /^(?:inst|p)[_-]?\d+$/i.test(trimmed)) return '';
  return trimmed
    .replace(/\s+#\d+$/, '')
    .replace(/\s+\(\d+\)$/, '')
    .trim()
    .toLowerCase();
}

function canonicalInstanceShapeKey(
  instDoc: StudioDoc,
  effectiveMaterial?: string,
  effectiveDensityKgM3?: number,
  instanceName?: string,
): string {
  const params = Object.keys(instDoc.parameters ?? {})
    .sort()
    .map(k => [k, instDoc.parameters[k]]);
  const normalizedName = normalizeCanonicalPartBaseName(instanceName);
  return JSON.stringify({
    nodes: instDoc.nodes,
    parameters: params,
    ...(normalizedName ? { baseName: normalizedName } : {}),
    ...(effectiveMaterial ? { material: effectiveMaterial } : {}),
    ...(effectiveDensityKgM3 !== undefined ? { density: Math.round(effectiveDensityKgM3 * 1000) / 1000 } : {}),
  });
}

function matchCatalogMaterialByLabelOrId(raw: string | undefined): { readonly label: string; readonly densityKgM3: number } | null {
  const cleaned = raw?.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase().replace(/aluminium/g, 'aluminum');
  const exact = MATERIALS.find(
    m =>
      m.id.toLowerCase() === lower ||
      m.label.toLowerCase().replace(/aluminium/g, 'aluminum') === lower,
  );
  if (exact) {
    return { label: exact.label, densityKgM3: exact.density * 1000 };
  }
  const fuzzy = MATERIALS.find(m => lower.includes(m.id.toLowerCase()) || m.label.toLowerCase().replace(/aluminium/g, 'aluminum').includes(lower));
  return fuzzy ? { label: fuzzy.label, densityKgM3: fuzzy.density * 1000 } : null;
}

/**
 * Resolves the authoritative material label and SI density (`kg/m³`) for a root or instance body (#744):
 * - Reads per-body / occurrence / brief material via `bodyMaterialOf(doc, body)` (`g/cm³` * 1000 -> `kg/m³`).
 * - Falls back to `doc.drawing?.titleBlock?.material` catalog match when no explicit body/brief material is authored.
 * - Honors body-level or instance-level `physicalOverride.massKg` COTS datasheet overrides so `generateAssemblyBom`
 *   computes exact datasheet mass (`<= 0.1%` error).
 */
export function resolveSdkPartMaterialAndDensity(
  doc: StudioDoc,
  body: BodyResult | { readonly key: string },
  brep?: Brep,
  physicalOverrideMassKg?: number,
  fallbackBodyIndex?: number,
  defaultMaterialId?: string,
): { readonly material: string; readonly densityKgM3: number } {
  const nodeIdx = doc.nodes.findIndex(n => (n as { readonly id?: string }).id === body.key);
  const nodeKey = nodeIdx >= 0 ? `b${nodeIdx}` : undefined;
  const altKey = fallbackBodyIndex !== undefined ? `b${fallbackBodyIndex}` : undefined;
  const probeBody =
    doc.bodies?.[body.key]
      ? body
      : nodeKey && doc.bodies?.[nodeKey]
        ? { key: nodeKey }
        : altKey && doc.bodies?.[altKey]
          ? { key: altKey }
          : nodeKey
            ? { key: nodeKey }
            : body;
  const resolvedMat = bodyMaterialOf(doc, probeBody);
  const titleBlockRaw = doc.drawing?.titleBlock?.material?.trim();
  const titleBlockMatched = resolvedMat.assumed ? matchCatalogMaterialByLabelOrId(titleBlockRaw) : null;
  const sessionMatched = resolvedMat.assumed && !titleBlockMatched
    ? matchCatalogMaterialByLabelOrId(defaultMaterialId)
    : null;

  const materialLabel = !resolvedMat.assumed
    ? resolvedMat.material.label
    : titleBlockMatched
      ? titleBlockMatched.label
      : titleBlockRaw
        ? titleBlockRaw
        : sessionMatched
          ? sessionMatched.label
          : resolvedMat.material.label || 'Aluminum 6061';

  let densityKgM3 = !resolvedMat.assumed
    ? resolvedMat.material.density * 1000
    : titleBlockMatched
      ? titleBlockMatched.densityKgM3
      : sessionMatched
        ? sessionMatched.densityKgM3
        : Number.isFinite(resolvedMat.material.density) && resolvedMat.material.density > 0
          ? resolvedMat.material.density * 1000
          : DEFAULT_DENSITY_KG_M3;

  const bodyLookOverrideKg = (lookOf(doc, probeBody) as { readonly physicalOverride?: { readonly massKg?: number } }).physicalOverride?.massKg;
  const overrideMassKg =
    typeof physicalOverrideMassKg === 'number' && Number.isFinite(physicalOverrideMassKg) && physicalOverrideMassKg > 0
      ? physicalOverrideMassKg
      : typeof bodyLookOverrideKg === 'number' && Number.isFinite(bodyLookOverrideKg) && bodyLookOverrideKg > 0
        ? bodyLookOverrideKg
        : undefined;

  if (overrideMassKg !== undefined) {
    try {
      const precomputedVol = 'volume' in body && typeof body.volume === 'number' ? body.volume : null;
      const volMm3 =
        precomputedVol !== null && Number.isFinite(precomputedVol) && precomputedVol > 1e-6
          ? precomputedVol
          : brep
            ? brepMassProperties(brep, 1).volume
            : null;
      if (volMm3 !== null && Number.isFinite(volMm3) && volMm3 > 1e-6) {
        densityKgM3 = overrideMassKg / (volMm3 * 1e-9);
      }
    } catch {
      // Keep catalog material density when B-Rep volume cannot be evaluated.
    }
  }

  return { material: materialLabel, densityKgM3 };
}

function addInstanceToAssembly(
  target: Assembly,
  inst: StudioInstance,
  mappings: Map<string, SdkAssemblyPartMapping>,
  parentRawPrefix: string,
  parentPrefix: string,
  parentWorldMatrix: Matrix4 | null,
  canonicalByShape: Map<string, { readonly name: string; readonly partNumber: string }>,
  partWorldMatrices: Map<string, Matrix4>,
  options: StudioSdkAssemblyBuildOptions,
  hostInstance: StudioInstance = inst,
  nestedPath: readonly string[] = [],
): number {
  const rawPath = parentRawPrefix ? `${parentRawPrefix}/${inst.id}` : inst.id;
  const safeId = inst.id.replace(/[^A-Za-z0-9_-]/g, '_');
  const scopedPath = parentPrefix ? `${parentPrefix}/${safeId}` : safeId;
  const overrideWorld = options.instanceWorldMatrices?.[rawPath] ?? options.instanceWorldMatrices?.[scopedPath];
  const localTransform: Matrix4 = overrideWorld
    ? (parentWorldMatrix ? multiplyMatrix4(invertRigidMatrix4(parentWorldMatrix), overrideWorld) : overrideWorld)
    : placementMatrix4Of(inst);
  const effectiveWorld: Matrix4 = overrideWorld
    ?? (parentWorldMatrix ? multiplyMatrix4(parentWorldMatrix, localTransform) : localTransform);
  partWorldMatrices.set(scopedPath, effectiveWorld);

  const isFixed = Boolean(options.lockToWorldMatrices || inst.grounded);
  const effectiveInstDoc = looksDocOf(hostInstance, nestedPath);
  const childInstances = filterDesignBodiesForBomAndExport(inst.doc.instances);
  const childBreps = extractBrepsFromDoc(inst.doc);

  if (childInstances.length > 0 || childBreps.length > 1) {
    const sub = createAssembly(inst.name || safeId);
    let count = 0;
    for (let i = 0; i < childBreps.length; i++) {
      const partId = `${safeId}_b${i + 1}`;
      const matInfo = resolveSdkPartMaterialAndDensity(
        effectiveInstDoc,
        { key: childBreps[i].id },
        childBreps[i].brep,
        undefined,
        i,
        options.defaultMaterialId,
      );
      sub.addPart(partId, childBreps[i].brep, {
        name: childBreps.length > 1 ? `${inst.name || safeId} #${i + 1}` : (inst.name || safeId),
        partNumber: inst.partNumber || inst.doc.drawing?.titleBlock?.number || partId.toUpperCase(),
        material: matInfo.material,
        density: matInfo.densityKgM3,
        fixed: isFixed,
      });
      mappings.set(`${scopedPath}/${partId}`, { partId: `${scopedPath}/${partId}`, instanceId: inst.id });
      partWorldMatrices.set(`${scopedPath}/${partId}`, effectiveWorld);
      count++;
    }
    for (const nested of childInstances) {
      count += addInstanceToAssembly(
        sub,
        nested,
        mappings,
        rawPath,
        scopedPath,
        effectiveWorld,
        canonicalByShape,
        partWorldMatrices,
        options,
        hostInstance,
        [...nestedPath, nested.id],
      );
    }
    if (count > 0) {
      target.addSubassembly(safeId, sub, {
        name: inst.name || safeId,
        partNumber: `SUB-${safeId.toUpperCase()}`,
        transform: localTransform,
        fixed: isFixed,
      });
    }
    return count;
  }

  if (childBreps.length === 1) {
    const matInfo = resolveSdkPartMaterialAndDensity(
      effectiveInstDoc,
      { key: childBreps[0].id },
      childBreps[0].brep,
      inst.physicalOverride?.massKg,
      0,
      options.defaultMaterialId,
    );
    const explicitNumber = inst.partNumber || inst.doc.drawing?.titleBlock?.number;
    const rawName = inst.name || safeId;
    const shapeKey = canonicalInstanceShapeKey(inst.doc, matInfo.material, matInfo.densityKgM3, rawName);
    let canonical = explicitNumber ? undefined : canonicalByShape.get(shapeKey);
    const partNumber = explicitNumber
      ?? canonical?.partNumber
      ?? rawName.toUpperCase().replace(/\s+/g, '-');
    const displayName = rawName;
    if (!explicitNumber && !canonical) {
      canonical = { name: displayName, partNumber };
      canonicalByShape.set(shapeKey, canonical);
    }
    target.addPart(safeId, childBreps[0].brep, {
      name: displayName,
      partNumber,
      material: matInfo.material,
      density: matInfo.densityKgM3,
      transform: localTransform,
      fixed: isFixed,
    });
    mappings.set(scopedPath, { partId: scopedPath, instanceId: inst.id });
    return 1;
  }
  return 0;
}

function isFrameFaceRef(faceName: string): boolean {
  return faceName.startsWith('origin:') || faceName.startsWith('datum:');
}

function isPlanarMateAligned(mate: {
  readonly flip?: boolean;
  readonly a: { readonly face: string };
  readonly b: { readonly face: string };
}): boolean {
  return Boolean(mate.flip) !== (isFrameFaceRef(mate.a.face) || isFrameFaceRef(mate.b.face));
}

function resolveRootBodyMeta(
  doc: StudioDoc,
  body: BodyResult | undefined,
  rawFeatureKey: string,
  fallbackLabel: string,
): { readonly name: string; readonly locked: boolean } {
  const hasNamedAssemblyFallback =
    (doc.instances?.length ?? 0) > 0
    && Boolean(fallbackLabel.trim())
    && fallbackLabel.trim() !== 'Studio Assembly';
  const isGenericAssemblyPrimitive = (label: string | undefined): boolean =>
    hasNamedAssemblyFallback && Boolean(label && /^(?:box|cylinder|sphere|cone|torus)\b/i.test(label));
  if (body) {
    const look = lookOf(doc, body);
    const resolved = bodyName(doc, body)?.trim();
    const isGenericFeature =
      !look.name
      && (Boolean(resolved && /^(?:extrude|revolve|loft|sweep|boolean|union|difference|fillet|chamfer|shell|move|rotate)\b/i.test(resolved))
        || isGenericAssemblyPrimitive(resolved));
    return {
      name: !isGenericFeature && resolved ? resolved : (look.name?.trim() || fallbackLabel),
      locked: isBodyLocked(doc, body),
    };
  }
  const directLook = doc.bodies?.[rawFeatureKey] as ExtendedBodyLook | undefined;
  if (directLook?.name?.trim()) {
    return { name: directLook.name.trim(), locked: Boolean(directLook.locked) };
  }
  const match = /^b(\d+)/.exec(rawFeatureKey);
  if (match) {
    const nodeIdx = Number(match[1]);
    const node = doc.nodes[nodeIdx] as { readonly name?: string; readonly made?: { readonly command?: string } } | undefined;
    const nodeLook = doc.bodies?.[`b${nodeIdx}`] as ExtendedBodyLook | undefined;
    if (nodeLook?.name?.trim()) {
      return { name: nodeLook.name.trim(), locked: Boolean(nodeLook.locked) };
    }
    if (node?.name?.trim() && !isGenericAssemblyPrimitive(node.name.trim())) {
      return { name: node.name.trim(), locked: Boolean(directLook?.locked ?? nodeLook?.locked) };
    }
  }
  return { name: fallbackLabel, locked: Boolean(directLook?.locked) };
}

/**
 * Estimates the kinematic degrees of freedom of a `JointTree`, accounting for mimic/gear couplings
 * and planar vs spatial closed kinematic loops (`tree.loops`, e.g. 1-DOF planar four-bar linkage).
 */
export function estimateJointTreeDof(tree: JointTree): number {
  const movableJoints = tree.joints.filter(j => j.type !== 'fixed' && !j.mimic);
  if (tree.loops.length === 0) return movableJoints.length;
  const allRevolute = movableJoints.length > 0 && movableJoints.every(j => j.type !== 'prismatic');
  let planarParallel = allRevolute;
  if (planarParallel && movableJoints.length > 1) {
    const a0 = movableJoints[0]!.axis;
    const len0 = Math.hypot(a0[0] ?? 0, a0[1] ?? 0, a0[2] ?? 0) || 1;
    for (let i = 1; i < movableJoints.length; i++) {
      const ai = movableJoints[i]!.axis;
      const leni = Math.hypot(ai[0] ?? 0, ai[1] ?? 0, ai[2] ?? 0) || 1;
      const dot = ((a0[0] ?? 0) * (ai[0] ?? 0) + (a0[1] ?? 0) * (ai[1] ?? 0) + (a0[2] ?? 0) * (ai[2] ?? 0)) / (len0 * leni);
      if (Math.abs(dot) < 0.999) {
        planarParallel = false;
        break;
      }
    }
  }
  const constraintsPerLoop = planarParallel ? 2 : 3;
  return Math.max(0, movableJoints.length - constraintsPerLoop * tree.loops.length);
}

/**
 * Computes closed-loop effective DOF using `@barocss/cad-model/robot`'s Jacobian-rank `loopCloserOf`
 * (nullity = `closer.freedom` + movable joints outside loops), falling back to `estimateJointTreeDof` (#1499).
 */
export function computeClosedLoopEffectiveDof(doc: StudioDoc, tree: JointTree): number {
  if (tree.loops.length === 0) return estimateJointTreeDof(tree);
  try {
    const closer = loopCloserOf(doc, tree);
    if (closer) {
      const loopJointSet = new Set(closer.all);
      const nonLoopMovable = tree.joints.filter(
        j => j.type !== 'fixed' && !j.mimic && !loopJointSet.has(j.key),
      ).length;
      return Math.max(0, closer.freedom + nonLoopMovable);
    }
  } catch {
    // Fall back to planar/spatial Grübler-Kutzbach loop estimate when loop mates cannot be linearized.
  }
  return estimateJointTreeDof(tree);
}

function countIndependentCoupledDrivenJoints(mates: readonly AssemblyMate[]): number {
  const drivenIds = new Set<string>();
  for (const mate of mates) {
    if (mate.kind === 'belt-pulley' && mate.driverMateId && mate.drivenMateId) {
      drivenIds.add(mate.drivenMateId);
    } else if ((mate.kind === 'gear' || mate.kind === 'screw') && mate.driverMateId && mate.drivenMateId) {
      drivenIds.add(mate.drivenMateId);
    } else if (mate.kind === 'rack-pinion' && mate.pinionMateId && mate.rackMateId) {
      drivenIds.add(mate.rackMateId);
    } else if ((mate.kind === 'cam' || mate.kind === 'cam-follower') && mate.camMateId && mate.followerMateId) {
      drivenIds.add(mate.followerMateId);
    }
  }
  return drivenIds.size;
}

/**
 * Counts independent coupler root joints whose driver mate was NOT explicitly locked by a user
 * drive angle/distance, yet had its DOF locked by `@barocss/cad/assembly`'s `propagateKinematicCouplers`
 * seeding `effectiveDrives` for both driver and driven mates (#1695, #1705).
 */
function countUndrivenPropagatedCouplerRoots(
  mates: readonly AssemblyMate[],
  couplerRecords?: readonly { readonly driverMateId: string; readonly drivenMateId: string }[],
): number {
  if (!couplerRecords || couplerRecords.length === 0) return 0;
  const mateById = new Map<string, AssemblyMate>();
  for (const mate of mates) mateById.set(mate.id, mate);
  const drivenSet = new Set<string>();
  const driverSet = new Set<string>();
  for (const rec of couplerRecords) {
    driverSet.add(rec.driverMateId);
    drivenSet.add(rec.drivenMateId);
  }
  let undrivenRoots = 0;
  for (const driverId of driverSet) {
    if (drivenSet.has(driverId)) continue;
    const driverMate = mateById.get(driverId) as
      | { readonly angleDeg?: number; readonly distanceMm?: number }
      | undefined;
    const explicitlyDriven =
      (typeof driverMate?.angleDeg === 'number' && Number.isFinite(driverMate.angleDeg))
      || (typeof driverMate?.distanceMm === 'number' && Number.isFinite(driverMate.distanceMm));
    if (!explicitlyDriven) undrivenRoots += 1;
  }
  return undrivenRoots;
}

/**
 * Builds and solves a `@barocss/cad/assembly` `Assembly` from Studio's active document
 * (supporting multi-body solid parts, hierarchical placed `doc.instances`, lossless 16-kind
 * `UnifiedMateKind` translation, and meshing-gear coupler inference).
 */
export function buildAndSolveStudioSdkAssembly(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  assemblyName = 'Studio Assembly',
  options: StudioSdkAssemblyBuildOptions = {},
): {
  readonly solved: AssemblySolveResult;
  readonly solvedState: SolvedAssemblyState;
  readonly partMappings: ReadonlyMap<string, SdkAssemblyPartMapping>;
} | null {
  const asm = createAssembly(assemblyName);
  const mappings = new Map<string, SdkAssemblyPartMapping>();
  const faceTables = new Map<string, FaceTable>();
  const partWorldMatrices = new Map<string, Matrix4>();
  let totalAdded = 0;
  let modelJointTree: JointTree | null = null;

  const rootBreps = extractBrepsFromDoc(doc);
  const canonicalByShape = new Map<string, { readonly name: string; readonly partNumber: string }>();
  for (let i = 0; i < rootBreps.length; i++) {
    const partId = `body_${i + 1}`;
    const body = bodies[i];
    const fallbackLabel = rootBreps.length === 1 ? assemblyName : `${assemblyName} #${i + 1}`;
    const rootMeta = resolveRootBodyMeta(doc, body, rootBreps[i].id, fallbackLabel);
    const matInfo = resolveSdkPartMaterialAndDensity(
      doc,
      body ?? { key: rootBreps[i].id },
      rootBreps[i].brep,
      undefined,
      i,
      options.defaultMaterialId,
    );
    asm.addPart(partId, rootBreps[i].brep, {
      name: rootMeta.name,
      partNumber: doc.drawing?.titleBlock?.number
        ? (rootBreps.length > 1 ? `${doc.drawing.titleBlock.number}-${i + 1}` : doc.drawing.titleBlock.number)
        : `PART-${String(i + 1).padStart(2, '0')}`,
      material: matInfo.material,
      density: matInfo.densityKgM3,
      fixed: Boolean(options.lockToWorldMatrices || i === 0 || rootMeta.locked),
    });
    mappings.set(partId, { partId, bodyIndex: i });
    partWorldMatrices.set(partId, IDENTITY_MATRIX4);
    totalAdded++;
  }
  const translateMates = !options.lockToWorldMatrices && (doc.mates?.length ?? 0) > 0;
  const rootTable = rootBreps.length > 0 && translateMates ? safeFaceTableOf(doc) : undefined;
  if (rootTable) {
    for (let i = 0; i < rootBreps.length; i++) {
      faceTables.set(`body_${i + 1}`, rootTable);
    }
  }

  const instancePartId = new Map<string, string>();
  const instanceDocById = new Map<string, StudioDoc>();
  for (const inst of filterDesignBodiesForBomAndExport(doc.instances)) {
    const safeId = inst.id.replace(/[^A-Za-z0-9_-]/g, '_');
    const added = addInstanceToAssembly(
      asm,
      inst,
      mappings,
      '',
      '',
      null,
      canonicalByShape,
      partWorldMatrices,
      options,
    );
    if (added > 0) {
      instancePartId.set(inst.id, safeId);
      instanceDocById.set(inst.id, inst.doc);
      if (translateMates) {
        const instTable = safeFaceTableOf(inst.doc);
        if (instTable) faceTables.set(safeId, instTable);
      }
    }
    totalAdded += added;
  }

  if (totalAdded === 0) return null;

  if (translateMates) {
    // Losslessly translate all 16 Studio `MateKind`s into `@barocss/cad/assembly` `UnifiedMateKind` specs (#741).
    const resolveMatePartId = (partRef: string): string | null => {
      if (!partRef || partRef === 'root' || partRef === BASE || partRef === 'base') {
        return rootBreps.length > 0 ? 'body_1' : null;
      }
      const bodyMatch = /^body_(\d+)$/.exec(partRef);
      if (bodyMatch) {
        const idx = Number(bodyMatch[1]);
        return idx >= 1 && idx <= rootBreps.length ? partRef : null;
      }
      const bKeyMatch = /^b(\d+)$/.exec(partRef);
      if (bKeyMatch && rootBreps.length > 0) {
        const foundIdx = rootBreps.findIndex((rb, k) => rb.id === partRef || bodies[k]?.key === partRef);
        if (foundIdx >= 0) return `body_${foundIdx + 1}`;
      }
      return instancePartId.get(partRef) ?? instancePartId.get(partRef.replace(/[^A-Za-z0-9_-]/g, '_')) ?? null;
    };
    const hasExplicitFaceOrSig = (
      ref: { readonly face: string; readonly sig?: { readonly p: readonly [number, number, number]; readonly d?: readonly [number, number, number] } },
    ): boolean => Boolean(ref.face || ref.sig?.p);

    const readFaceRadiusMm = (partId: string, faceName: string): number | undefined => {
      if (!faceName) return undefined;
      const face = faceTables.get(partId)?.[faceName] as unknown as Record<string, unknown> | undefined;
      const r = face?.radius;
      return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : undefined;
    };

    const resolvePathOrSlotLengthMm = (partId: string, faceName: string, explicitDistance?: number): number => {
      if (typeof explicitDistance === 'number' && Number.isFinite(explicitDistance) && explicitDistance > 0) {
        return explicitDistance;
      }
      const face = faceName ? faceTables.get(partId)?.[faceName] : undefined;
      const inferredLen = pathLengthOf(face);
      return typeof inferredLen === 'number' && Number.isFinite(inferredLen) && inferredLen > 0 ? inferredLen : 20;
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
      if (sig?.p) {
        return {
          part: partId,
          origin: [sig.p[0], sig.p[1], sig.p[2]],
          axis: [0, 0, 1],
        };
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
      if (isMateSuppressed(mate)) continue;
      const partA = resolveMatePartId(mate.a.part);
      const partB = resolveMatePartId(mate.b.part);
      if (!partA || !partB || partA === partB) continue;
      if (mate.kind !== 'lock' && mate.kind !== 'fastened' && (!hasExplicitFaceOrSig(mate.a) || !hasExplicitFaceOrSig(mate.b))) {
        continue;
      }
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

    const computeRelativeTargets = (
      partA: string,
      partB: string,
      rel?: { readonly position: readonly [number, number, number]; readonly rotation: readonly [number, number, number] },
    ): { readonly targetA: AssemblyMateTarget; readonly targetB: AssemblyMateTarget } => {
      let relMat: Matrix4;
      if (options.instanceWorldMatrices && partWorldMatrices.has(partA) && partWorldMatrices.has(partB)) {
        relMat = multiplyMatrix4(invertRigidMatrix4(partWorldMatrices.get(partA)!), partWorldMatrices.get(partB)!);
      } else if (rel) {
        relMat = placementMatrix4Of({
          position: [rel.position[0], rel.position[1], rel.position[2]],
          rotation: [rel.rotation[0], rel.rotation[1], rel.rotation[2]],
        });
      } else {
        const wA = partWorldMatrices.get(partA) ?? IDENTITY_MATRIX4;
        const wB = partWorldMatrices.get(partB) ?? IDENTITY_MATRIX4;
        relMat = multiplyMatrix4(invertRigidMatrix4(wA), wB);
      }
      return {
        targetA: {
          part: partA,
          origin: [relMat[3], relMat[7], relMat[11]],
          axis: [relMat[2], relMat[6], relMat[10]],
          xAxis: [relMat[0], relMat[4], relMat[8]],
        },
        targetB: {
          part: partB,
          origin: [0, 0, 0],
          axis: [0, 0, 1],
          xAxis: [1, 0, 0],
        },
      };
    };

    const consumed = new Set<number>();
    const revoluteByPart = new Map<string, string>();
    const rotaryByPart = new Map<string, string>();
    const sliderByPart = new Map<string, string>();
    const explicitGearPairs = new Set<string>();

    for (let idx = 0; idx < resolvedMates.length; idx++) {
      if (consumed.has(idx)) continue;
      const item = resolvedMates[idx];
      const { mate, partA, partB, targetA, targetB } = item;

      // Pair coaxial concentric + coincident mates between the same part pair into a single revolute
      // joint so the SDK solver does not flag redundant tilt equations as over-constrained on robot chains.
      if (!options.preserveRawMateKinds && mate.kind === 'concentric') {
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
              const wantAligned = isPlanarMateAligned(coin.mate) ? (dotA * dotB > 0) : (dotA * dotB < 0);
              const jointId = `${mate.id || `mate_${item.index + 1}`}+${coin.mate.id || `mate_${coin.index + 1}`}`;
              try {
                asm.addMate({
                  id: jointId,
                  kind: 'revolute',
                  targetA: { part: partA, origin: originA, axis: targetA.axis },
                  targetB: { part: partB, origin: originB, axis: targetB.axis },
                  orientation: wantAligned ? 'aligned' : 'opposed',
                });
                revoluteByPart.set(partB, jointId);
                rotaryByPart.set(partB, jointId);
                if (!revoluteByPart.has(partA)) revoluteByPart.set(partA, jointId);
                if (!rotaryByPart.has(partA)) rotaryByPart.set(partA, jointId);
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

      const mateId = mate.id || `mate_${item.index + 1}`;
      const planarOrientation = isPlanarMateAligned(mate) ? 'aligned' : 'opposed';
      // In Studio's viewport solver (`flexible.js`), `fastened` aligns face normals parallel (`aligned`)
      // when `mate.flip` is false and anti-parallel (`opposed`) when `mate.flip` is true (#2038).
      const fastenedOrientation = mate.flip ? 'opposed' : 'aligned';
      const axialOrientation = mate.flip ? 'opposed' : 'aligned';
      try {
        if (mate.kind === 'lock') {
          const useRelativePose = Boolean(mate.rel) || (!hasExplicitFaceOrSig(mate.a) && !hasExplicitFaceOrSig(mate.b));
          if (useRelativePose) {
            const relTargets = computeRelativeTargets(partA, partB, mate.rel);
            asm.addMate({
              id: mateId,
              kind: 'lock',
              targetA: relTargets.targetA,
              targetB: relTargets.targetB,
              orientation: 'aligned',
            });
          } else {
            asm.addMate({ id: mateId, kind: 'lock', targetA, targetB, orientation: planarOrientation });
          }
        } else if (mate.kind === 'fastened') {
          const useRelativePose = Boolean(mate.rel) || (!hasExplicitFaceOrSig(mate.a) && !hasExplicitFaceOrSig(mate.b));
          if (useRelativePose) {
            const relTargets = computeRelativeTargets(partA, partB, mate.rel);
            asm.addMate({
              id: mateId,
              kind: 'fastened',
              targetA: relTargets.targetA,
              targetB: relTargets.targetB,
              orientation: 'aligned',
            });
          } else {
            asm.addMate({ id: mateId, kind: 'fastened', targetA, targetB, orientation: fastenedOrientation });
          }
        } else if (mate.kind === 'coincident') {
          asm.addMate({
            id: mateId,
            kind: 'coincident',
            targetA,
            targetB,
            orientation: planarOrientation,
            ...(typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? { offsetMm: mate.distance } : {}),
          });
        } else if (mate.kind === 'tangent') {
          const radiusAMm = readFaceRadiusMm(partA, mate.a.face);
          const radiusBMm = readFaceRadiusMm(partB, mate.b.face);
          const inside = Boolean((mate as { readonly inside?: boolean }).inside);
          asm.addMate({
            id: mateId,
            kind: 'tangent',
            targetA,
            targetB,
            orientation: planarOrientation,
            ...(typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? { offsetMm: mate.distance } : {}),
            ...(radiusAMm !== undefined ? { radiusAMm } : {}),
            ...(radiusBMm !== undefined ? { radiusBMm } : {}),
            ...(inside ? { inside: true } : {}),
          });
        } else if (mate.kind === 'concentric') {
          asm.addMate({
            id: mateId,
            kind: 'concentric',
            targetA,
            targetB,
            orientation: axialOrientation,
          });
          rotaryByPart.set(partB, mateId);
          if (!rotaryByPart.has(partA)) rotaryByPart.set(partA, mateId);
        } else if (mate.kind === 'cylindrical') {
          asm.addMate({
            id: mateId,
            kind: 'cylindrical',
            targetA,
            targetB,
            orientation: axialOrientation,
            ...(typeof mate.driveDistance === 'number' && Number.isFinite(mate.driveDistance) ? { axialOffsetMm: mate.driveDistance } : {}),
            ...(typeof mate.driveAngle === 'number' && Number.isFinite(mate.driveAngle) ? { angleDeg: mate.driveAngle } : {}),
          });
          sliderByPart.set(partB, mateId);
          if (!sliderByPart.has(partA)) sliderByPart.set(partA, mateId);
          if (!rotaryByPart.has(partB)) rotaryByPart.set(partB, mateId);
        } else if (mate.kind === 'distance') {
          asm.addMate({
            id: mateId,
            kind: 'distance',
            targetA,
            targetB,
            distanceMm: typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? mate.distance : 0,
            orientation: planarOrientation,
          });
        } else if (mate.kind === 'angle') {
          asm.addMate({
            id: mateId,
            kind: 'angle',
            targetA,
            targetB,
            angleDeg: typeof mate.angle === 'number' && Number.isFinite(mate.angle) ? mate.angle : 0,
          });
        } else if (mate.kind === 'ball') {
          asm.addMate({
            id: mateId,
            kind: 'ball',
            targetA,
            targetB,
          });
        } else if (mate.kind === 'universal') {
          asm.addMate({
            id: mateId,
            kind: 'universal',
            targetA,
            targetB,
            ...(typeof mate.driveAngle === 'number' && Number.isFinite(mate.driveAngle) ? { angleDeg: mate.driveAngle } : {}),
          });
        } else if (mate.kind === 'screw') {
          asm.addMate({
            id: mateId,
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
          const slotLengthMm = resolvePathOrSlotLengthMm(partA, mate.a.face, mate.distance);
          asm.addMate({
            id: mateId,
            kind: 'slot',
            slotTarget: targetA,
            followerTarget: targetB,
            slotLengthMm,
            orientation: axialOrientation,
            ...(typeof mate.pathDistance === 'number' && Number.isFinite(mate.pathDistance) ? { positionMm: mate.pathDistance } : {}),
            ...(typeof mate.pathRatio === 'number' && Number.isFinite(mate.pathRatio) ? { fraction: mate.pathRatio } : {}),
          });
        } else if (mate.kind === 'path') {
          const pathLengthMm = resolvePathOrSlotLengthMm(partA, mate.a.face, mate.distance);
          asm.addMate({
            id: mateId,
            kind: 'path',
            pathTarget: targetA,
            followerTarget: targetB,
            pathLengthMm,
            orientation: axialOrientation,
            followTangent: mate.orientation !== 'free',
            ...(typeof mate.pathDistance === 'number' && Number.isFinite(mate.pathDistance) ? { positionMm: mate.pathDistance } : {}),
            ...(typeof mate.pathRatio === 'number' && Number.isFinite(mate.pathRatio) ? { parametricT: mate.pathRatio } : {}),
          });
        } else if (mate.kind === 'gear') {
          const driverMateId = revoluteByPart.get(partA) ?? rotaryByPart.get(partA);
          const drivenMateId = revoluteByPart.get(partB) ?? rotaryByPart.get(partB);
          const gearPhase = (mate as { readonly phaseOffset?: number }).phaseOffset;
          const ratioSpec = mate.teethA && mate.teethB
            ? { driverTeeth: mate.teethA, drivenTeeth: mate.teethB }
            : { ratio: typeof mate.ratio === 'number' && Number.isFinite(mate.ratio) && mate.ratio > 0 ? mate.ratio : 1 };
          if (driverMateId && drivenMateId && driverMateId !== drivenMateId) {
            asm.addMate({
              id: mateId,
              kind: 'gear',
              driverMateId,
              drivenMateId,
              ...ratioSpec,
              direction: mate.reverse ? 'same' : 'opposite',
              ...(typeof gearPhase === 'number' && Number.isFinite(gearPhase) ? { phaseOffsetDeg: gearPhase } : {}),
            });
            explicitGearPairs.add(`${driverMateId}::${drivenMateId}`);
            explicitGearPairs.add(`${drivenMateId}::${driverMateId}`);
          } else {
            asm.addMate({
              id: mateId,
              kind: 'gear',
              targetA,
              targetB,
              orientation: axialOrientation,
              ...ratioSpec,
              direction: mate.reverse ? 'same' : 'opposite',
              ...(typeof gearPhase === 'number' && Number.isFinite(gearPhase) ? { phaseOffsetDeg: gearPhase } : {}),
            });
          }
        } else if (mate.kind === 'rack-pinion') {
          const pinionMateId = revoluteByPart.get(partA) ?? rotaryByPart.get(partA) ?? revoluteByPart.get(partB) ?? rotaryByPart.get(partB);
          const rackMateId = sliderByPart.get(partB) ?? sliderByPart.get(partA);
          const pitchRadiusMm = typeof mate.pitchRadius === 'number' && Number.isFinite(mate.pitchRadius) && mate.pitchRadius > 0 ? mate.pitchRadius : 20;
          if (pinionMateId && rackMateId && pinionMateId !== rackMateId) {
            asm.addMate({
              id: mateId,
              kind: 'rack-pinion',
              pinionMateId,
              rackMateId,
              pitchRadiusMm,
              ...(mate.reverse ? { reverse: true } : {}),
            });
          } else {
            asm.addMate({
              id: mateId,
              kind: 'rack-pinion',
              targetA,
              targetB,
              orientation: axialOrientation,
              pitchRadiusMm,
              ...(mate.reverse ? { reverse: true } : {}),
            });
          }
        } else if (mate.kind === 'cam') {
          const camMateId = revoluteByPart.get(partA) ?? rotaryByPart.get(partA);
          const followerMateId = sliderByPart.get(partB) ?? revoluteByPart.get(partB) ?? rotaryByPart.get(partB);
          const baseOffsetMm = typeof mate.distance === 'number' && Number.isFinite(mate.distance) ? mate.distance : 0;
          if (camMateId && followerMateId && camMateId !== followerMateId) {
            asm.addMate({
              id: mateId,
              kind: 'cam',
              camMateId,
              followerMateId,
              profile: { kind: 'harmonic', liftMm: Math.max(0.1, Math.abs(baseOffsetMm) || 5), riseDeg: 180, returnDeg: 180 },
              baseOffsetMm,
            });
          } else {
            asm.addMate({
              id: mateId,
              kind: 'cam',
              targetA,
              targetB,
              orientation: planarOrientation,
              baseOffsetMm,
              ...(typeof mate.driveAngle === 'number' && Number.isFinite(mate.driveAngle) ? { angleDeg: mate.driveAngle } : {}),
            });
          }
        } else {
          const exhaustiveCheck: never = mate.kind;
          void exhaustiveCheck;
        }
      } catch {
        // Skip unresolvable mate references without breaking the rest of the assembly report.
      }
    }

    // Also translate implicit meshing gear-body couplings discovered by `jointTreeOf` (e.g. `gripper`, `gear-joint`)
    // into native SDK `gear` coupler mates so `Solve` DOF matches `JOINTS` DOF 100% (#741).
    if (!options.preserveRawMateKinds && (doc.instances?.length ?? 0) > 0) {
      try {
        const tableLookup = (part: string) => (
          part === BASE || part === 'root' || part === 'base'
            ? faceTables.get('body_1')
            : faceTables.get(instancePartId.get(part) ?? part)
        );
        const activeMates = activeMatesOnly(doc.mates);
        const modelSolved = solveModelAssembly(doc.instances!, activeMates, tableLookup);
        const tree = jointTreeOf(
          activeMates.length === doc.mates?.length ? doc : { ...doc, mates: activeMates },
          modelSolved,
          tableLookup,
          part => {
            if (part === BASE || part === 'root' || part === 'base') {
              return bodies.flatMap(b => (b.gear ? [b.gear] : []));
            }
            const instDoc = instanceDocById.get(part);
            if (!instDoc) return [];
            const ev = cachedEvaluateDoc(instDoc);
            return ev.ok ? ev.bodies.flatMap(b => (b.gear ? [b.gear] : [])) : [];
          },
        );
        modelJointTree = tree;
        for (const joint of tree.joints) {
          if (!joint.mimic || joint.cam) continue;
          const leader = tree.joints.find(j => j.key === joint.mimic!.joint);
          if (!leader) continue;
          const leaderPart = instancePartId.get(leader.child) ?? leader.child;
          const followerPart = instancePartId.get(joint.child) ?? joint.child;
          const driverMateId = revoluteByPart.get(leaderPart) ?? rotaryByPart.get(leaderPart);
          const drivenMateId = revoluteByPart.get(followerPart) ?? rotaryByPart.get(followerPart);
          if (!driverMateId || !drivenMateId || driverMateId === drivenMateId) continue;
          const pairKey = `${driverMateId}::${drivenMateId}`;
          if (explicitGearPairs.has(pairKey)) continue;
          const ratio = Math.abs(joint.mimic.multiplier);
          if (!(Number.isFinite(ratio) && ratio > 0)) continue;
          asm.addMate({
            id: `gear_mesh_${joint.key}`,
            kind: 'gear',
            driverMateId,
            drivenMateId,
            ratio,
            direction: joint.mimic.multiplier >= 0 ? 'same' : 'opposite',
          });
          explicitGearPairs.add(pairKey);
          explicitGearPairs.add(`${drivenMateId}::${driverMateId}`);
        }
      } catch {
        // Ignore implicit gear discovery failures on incomplete intermediate drafts.
      }
    }
  }

  const rawSolvedState = solveUnifiedAssembly(asm);
  const couplerRecords = rawSolvedState.detail.couplerRecords ?? [];
  const undrivenCouplerRoots = countUndrivenPropagatedCouplerRoots(asm.mates, couplerRecords);
  let effectiveDof: number;
  if (couplerRecords.length > 0) {
    // `@barocss/cad/assembly` seeds `effectiveDrives` on both driver and driven mates of a coupler,
    // locking 2 DOFs instead of 1 for an undriven coupler chain; restore +1 DOF per undriven root (#1695, #1705).
    effectiveDof = Math.max(0, rawSolvedState.dof + undrivenCouplerRoots);
  } else {
    const coupledReduction = countIndependentCoupledDrivenJoints(asm.mates);
    effectiveDof = Math.max(0, rawSolvedState.dof - coupledReduction);
  }
  if (modelJointTree && modelJointTree.loops.length > 0) {
    const loopDof = computeClosedLoopEffectiveDof(doc, modelJointTree);
    effectiveDof = Math.min(effectiveDof, loopDof);
  }
  const isAcyclicOpenLoopJointTree =
    !options.preserveRawMateKinds
    && modelJointTree !== null
    && modelJointTree.loops.length === 0
    && modelJointTree.problems.length === 0
    && effectiveDof > 0;
  const effectiveStatus = effectiveDof > 0 && rawSolvedState.status === 'fully-constrained'
    ? 'under-constrained'
    : isAcyclicOpenLoopJointTree && rawSolvedState.status === 'over-constrained'
      ? 'under-constrained'
      : rawSolvedState.status;
  const adjustedDetail: AssemblySolveResult =
    rawSolvedState.detail.degreesOfFreedom !== effectiveDof || rawSolvedState.detail.status !== effectiveStatus
      ? { ...rawSolvedState.detail, degreesOfFreedom: effectiveDof, status: effectiveStatus }
      : rawSolvedState.detail;
  const solvedState: SolvedAssemblyState =
    rawSolvedState.dof !== effectiveDof || rawSolvedState.status !== effectiveStatus
      ? { ...rawSolvedState, dof: effectiveDof, status: effectiveStatus, detail: adjustedDetail }
      : rawSolvedState;
  return { solved: adjustedDetail, solvedState, partMappings: mappings };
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
 * Derives a BOM mode or explosion scale view from an already-solved `StudioSdkAssemblyFastEvaluation`
 * without rebuilding B-Reps or re-running `solveUnifiedAssembly` (#741).
 */
export function deriveStudioSdkAssemblyFastView(
  base: StudioSdkAssemblyFastEvaluation,
  options: {
    readonly bomMode?: AssemblyBomMode;
    readonly explodeScale?: number;
  } = {},
): StudioSdkAssemblyFastEvaluation {
  const targetBomMode = options.bomMode ?? base.bom.mode;
  const targetExplodeScale = Math.max(0, Math.min(3, options.explodeScale ?? base.exploded.scale));
  if (targetBomMode === base.bom.mode && Math.abs(targetExplodeScale - base.exploded.scale) < 1e-9) {
    return base;
  }
  const bom = targetBomMode === base.bom.mode
    ? base.bom
    : generateAssemblyBom(base.solved, { mode: targetBomMode });
  const exploded = Math.abs(targetExplodeScale - base.exploded.scale) < 1e-9
    ? base.exploded
    : computeExplodedTransforms(base.solved, { scale: targetExplodeScale, anchorFixed: true });
  return {
    solved: base.solved,
    solvedState: base.solvedState,
    bom,
    exploded,
    partMappings: base.partMappings,
  };
}

/**
 * Recover the Studio `MateKind` for a unified mate edge (`fromUnifiedMateKind` adapter for 16-kind round-trip verification, #741).
 */
export function studioMateKindFromUnifiedEdge(edge: {
  readonly kind: UnifiedMateKind;
  readonly sourceKind: string;
}): MateKind {
  const recovered = fromUnifiedMateKind(edge as Parameters<typeof fromUnifiedMateKind>[0]);
  if ((UNIFIED_MATE_KINDS as readonly string[]).includes(recovered)) {
    return recovered as MateKind;
  }
  return edge.kind as MateKind;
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
    readonly instanceWorldMatrices?: Readonly<Record<string, Matrix4>>;
    readonly preserveRawMateKinds?: boolean;
    readonly defaultMaterialId?: string;
  } = {},
): StudioSdkAssemblyFastEvaluation | null {
  try {
    const built = buildAndSolveStudioSdkAssembly(doc, bodies, options.assemblyName, {
      ...(options.instanceWorldMatrices ? { instanceWorldMatrices: options.instanceWorldMatrices } : {}),
      ...(options.preserveRawMateKinds ? { preserveRawMateKinds: true } : {}),
      ...(options.defaultMaterialId ? { defaultMaterialId: options.defaultMaterialId } : {}),
    });
    if (!built) return null;
    const { solved, solvedState, partMappings } = built;
    const bom = generateAssemblyBom(solved, { mode: options.bomMode ?? 'per-parent' });
    const explodeScale = Math.max(0, Math.min(3, options.explodeScale ?? 0));
    const exploded = computeExplodedTransforms(solved, { scale: explodeScale, anchorFixed: true });
    return { solved, solvedState, bom, exploded, partMappings };
  } catch {
    return null;
  }
}

/**
 * Infers intentional gear-tooth engagement pairs (`AssemblyIntentionalInterference[]`) for meshing
 * gear couplings in `doc` (both explicit `kind === 'gear'` mates and implicit `jointTreeOf` gear meshes
 * whose tooth phase holds). Used when `inferPressFitMaxDepthMm` is enabled so `간섭 검사` and
 * `실시간 간섭 감지` report identical clash counts on meshing gear trains (#2021, #2027).
 */
export function inferMeshingGearIntentionalPairs(
  doc: StudioDoc,
  jointValues: Readonly<Record<string, number>> = {},
): readonly AssemblyIntentionalInterference[] {
  const instances = doc.instances ?? [];
  if (instances.length === 0) return [];
  const out = new Map<string, AssemblyIntentionalInterference>();
  const toSafePartId = (partRef: string): string | null => {
    if (!partRef || partRef === BASE || partRef === 'root' || partRef === 'base') {
      return doc.nodes.length > 0 ? 'body_1' : null;
    }
    const found = instances.find(i => i.id === partRef);
    return found ? found.id.replace(/[^A-Za-z0-9_-]/g, '_') : partRef.replace(/[^A-Za-z0-9_-]/g, '_');
  };
  const addPair = (partA: string | null, partB: string | null) => {
    if (!partA || !partB || partA === partB) return;
    const key = partA < partB ? `${partA}\0${partB}` : `${partB}\0${partA}`;
    if (!out.has(key)) {
      out.set(key, {
        idA: partA,
        idB: partB,
        kind: 'press-fit',
        maxDepthMm: 12,
      });
    }
  };
  const activeMates = activeMatesOnly(doc.mates);
  for (const mate of activeMates) {
    if (mate.kind === 'gear') {
      addPair(toSafePartId(mate.a.part), toSafePartId(mate.b.part));
    }
  }
  if (activeMates.length > 0) {
    try {
      const rootTable = doc.nodes.length > 0 ? safeFaceTableOf(doc) : undefined;
      const instTables = new Map<string, FaceTable>();
      for (const inst of instances) {
        const tbl = safeFaceTableOf(inst.doc);
        if (tbl) instTables.set(inst.id, tbl);
      }
      const tableLookup = (part: string) =>
        part === BASE || part === 'root' || part === 'base' ? rootTable : instTables.get(part);
      const modelSolved = solveModelAssembly(instances, activeMates, tableLookup, instances);
      const tree = jointTreeOf(
        { ...doc, instances: modelSolved.instances, mates: activeMates },
        modelSolved,
        tableLookup,
        part => {
          const targetDoc =
            part === BASE || part === 'root' || part === 'base'
              ? doc
              : instances.find(i => i.id === part)?.doc;
          if (!targetDoc) return [];
          const ev = cachedEvaluateDoc(targetDoc);
          return ev.ok ? ev.bodies.flatMap(b => (b.gear ? [b.gear] : [])) : [];
        },
      );
      if (tree.couplings.length > 0) {
        const childByKey = new Map(tree.joints.map(j => [j.key, j.child]));
        for (const c of tree.couplings) {
          const at = gearPairAt(c, jointValues);
          const home = gearPairAt(c, {});
          const d = Math.abs(at.phase - home.phase);
          const held = Math.min(d, 360 / c.g2.spec.teeth - d) < 1e-6;
          if (!held) continue;
          const childA = childByKey.get(c.leader);
          const childB = childByKey.get(c.follower);
          if (childA && childB) {
            addPair(toSafePartId(childA), toSafePartId(childB));
          }
        }
      }
    } catch {
      // Skip implicit gear discovery on partial drafts.
    }
  }
  return [...out.values()];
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
    readonly instanceWorldMatrices?: Readonly<Record<string, Matrix4>>;
  } = {},
): StudioSdkAssemblyEvaluation | null {
  try {
    const fast = evaluateStudioSdkAssemblyFast(doc, bodies, options);
    if (!fast) return null;
    const inferredGears =
      options.inferPressFitMaxDepthMm !== undefined && options.inferPressFitMaxDepthMm > 0
        ? inferMeshingGearIntentionalPairs(doc)
        : [];
    const combinedIntentional =
      options.intentional?.length || inferredGears.length
        ? [...(options.intentional ?? []), ...inferredGears]
        : undefined;
    const clash = evaluateStudioSdkAssemblyClash(fast.solved, {
      computeExactVolume: options.computeExactVolume ?? true,
      intentional: combinedIntentional,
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
