import type {
  RenderSettings,
  SimulationFaceTarget,
  SimulationForceLoad,
  SimulationLoadDirection,
  SimulationMaterialId,
  SimulationStudyDoc,
  StudioDoc,
} from '@barocss/cad-model/doc';
import {
  evaluateDoc,
  type BodyResult,
  type DisplayFace,
  type EvalResult,
} from '@barocss/cad-model/engine';
import { buildAutoCantileverStudy } from '../viewport/simulationFea';
import { buildAtomicBarocadDoc } from './buildLookPresets';
import {
  classifyBarocadError,
  compileBarocad,
  decompileStudioDocToBarocad,
  formatKernelEvalError,
  formatScript,
  lintScript,
  preflightScript,
  repairScript,
  type AppliedRepair,
  type BarocadCompileResult,
  type BarocadDiagnostic,
  type BarocadFaceDirection,
  type BarocadGearInstanceSpec,
  type BarocadMateSpec,
  type BarocadRenderSpec,
  type BarocadStudyMaterial,
  type BarocadStudySpec,
  type LintIssue,
  type PreflightResult,
  type RepairResult,
} from './barocadCompiler';
import type { BuildLookPreset } from './buildModeTypes';
import {
  axisToIndex,
  bodyMatchesPartName,
  clampMateValuesAgainstCollision,
  collectKinematicDescendantPartNames,
  computeDynamicFlexPipeGeometry,
  findBridgedElasticSpringBodies,
  findCoupledGearFollowers,
  findCoupledLinearFollowers,
  makeAxialScaleAroundAnchorMat4,
  registerDocGearMetadata,
  type ClampMateValuesResult,
  type FlexPipeDynamicDiagnostic,
  type FlexPipeDynamicsResult,
  type MateCollisionClampEntry,
} from './mateCollisionGuard';

export {
  clampMateValuesAgainstCollision,
  computeDynamicFlexPipeGeometry,
  registerDocGearMetadata,
  type ClampMateValuesResult,
  type FlexPipeDynamicDiagnostic,
  type FlexPipeDynamicsResult,
  type MateCollisionClampEntry,
};

const STUDIO_DOC_EVAL_CACHE = new WeakMap<StudioDoc, EvalResult>();

export function cacheStudioDocEvaluation(doc: StudioDoc, evalResult: EvalResult): void {
  STUDIO_DOC_EVAL_CACHE.set(doc, evalResult);
}

export function getOrEvaluateStudioDoc(
  doc: StudioDoc,
  evaluateFn: (doc: StudioDoc, rev: number) => EvalResult = evaluateDoc,
): EvalResult {
  const cached = STUDIO_DOC_EVAL_CACHE.get(doc);
  if (cached !== undefined) {
    return cached;
  }
  const computed = evaluateFn(doc, 1);
  STUDIO_DOC_EVAL_CACHE.set(doc, computed);
  return computed;
}

export function getOrEvaluateCompiledDoc(
  compiled: Extract<BarocadCompileResult, { readonly ok: true }>,
  evaluateFn: (doc: StudioDoc, rev: number) => EvalResult = evaluateDoc,
): EvalResult {
  const embedded = compiled.evalResult;
  if (embedded && typeof embedded.ok === 'boolean') {
    STUDIO_DOC_EVAL_CACHE.set(compiled.doc, embedded);
    return embedded;
  }
  return getOrEvaluateStudioDoc(compiled.doc, evaluateFn);
}

export type VerifiedBarocadCompileResult =
  | {
      readonly ok: true;
      readonly compiled: Extract<BarocadCompileResult, { readonly ok: true }>;
      readonly verifiedBodies: readonly BodyResult[];
    }
  | {
      readonly ok: false;
      readonly errors: readonly string[];
      readonly diagnostics?: readonly BarocadDiagnostic[];
    };

export function verifyCompiledBarocad(
  compiled: BarocadCompileResult,
  evaluateFn: (doc: StudioDoc, rev: number) => EvalResult = evaluateDoc,
): VerifiedBarocadCompileResult {
  if (!compiled.ok) {
    const merged = [
      ...compiled.errors,
      ...compiled.kernelErrors.filter(e => !compiled.errors.includes(e)),
    ];
    const diagnostics = compiled.diagnostic
      ? [compiled.diagnostic]
      : merged.map(err => classifyBarocadError(err));
    return { ok: false, errors: merged, diagnostics };
  }
  registerDocGearMetadata(compiled.doc, compiled.gears);
  const evalRes = getOrEvaluateCompiledDoc(compiled, evaluateFn);
  if (!evalRes.ok || evalRes.bodies.length === 0) {
    const kernelErr = !evalRes.ok
      ? formatKernelEvalError(evalRes.error)
      : 'Script evaluated to 0 solid bodies';
    const errors = [...compiled.kernelErrors, kernelErr];
    return { ok: false, errors, diagnostics: errors.map(err => classifyBarocadError(err)) };
  }
  if (compiled.kernelErrors.length > 0) {
    return {
      ok: false,
      errors: compiled.kernelErrors,
      diagnostics: compiled.kernelErrors.map(err => classifyBarocadError(err)),
    };
  }
  return { ok: true, compiled, verifiedBodies: evalRes.bodies };
}

export type DecompileStudioDocResult =
  | {
      readonly ok: true;
      readonly source: string;
      readonly compiled: Extract<BarocadCompileResult, { readonly ok: true }>;
      readonly verifiedBodies: readonly BodyResult[];
    }
  | {
      readonly ok: false;
      readonly source: string;
      readonly errors: readonly string[];
    };

export function decompileAndVerifyStudioDoc(
  doc: StudioDoc,
  fileName: string,
  deps?: {
    readonly decompileFn?: (doc: StudioDoc) => string;
    readonly compileFn?: (source: string, fileName?: string) => BarocadCompileResult;
    readonly evaluateFn?: (doc: StudioDoc, rev: number) => EvalResult;
  },
): DecompileStudioDocResult {
  const decompileFn = deps?.decompileFn ?? decompileStudioDocToBarocad;
  const compileFn = deps?.compileFn ?? compileBarocad;
  const source = decompileFn(doc);
  const compiled = compileFn(source, fileName);
  const verified = verifyCompiledBarocad(compiled, deps?.evaluateFn);
  if (!verified.ok) {
    return {
      ok: false,
      source,
      errors: verified.errors,
    };
  }
  return {
    ok: true,
    source,
    compiled: verified.compiled,
    verifiedBodies: verified.verifiedBodies,
  };
}

export type ArticulatedBarocadMate = BarocadMateSpec & {
  readonly kind: 'revolute' | 'slider' | 'cylindrical';
};

export function getArticulatedMates(mates: readonly BarocadMateSpec[]): readonly ArticulatedBarocadMate[] {
  return mates.filter(
    (m): m is ArticulatedBarocadMate =>
      m.kind === 'revolute' || m.kind === 'slider' || m.kind === 'cylindrical',
  );
}

export function getMateLimits(mate: BarocadMateSpec): readonly [number, number] {
  if (
    mate.limits
    && Number.isFinite(mate.limits[0])
    && Number.isFinite(mate.limits[1])
    && mate.limits[1] > mate.limits[0]
  ) {
    return [mate.limits[0], mate.limits[1]];
  }
  return mate.kind === 'slider' ? [0, 40] : [-45, 45];
}

export function getMateInitialValue(mate: BarocadMateSpec): number {
  const [min, max] = getMateLimits(mate);
  return Math.max(min, Math.min(max, 0));
}

function makeTranslationMat4(tx: number, ty: number, tz: number): Float64Array {
  return new Float64Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1,
  ]);
}

function makeRotationAroundPivotMat4(
  axis: 'x' | 'y' | 'z',
  angleDeg: number,
  pivot: readonly [number, number, number],
): Float64Array {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const [px, py, pz] = pivot;

  let r00 = 1, r01 = 0, r02 = 0;
  let r10 = 0, r11 = 1, r12 = 0;
  let r20 = 0, r21 = 0, r22 = 1;

  if (axis === 'x') {
    r11 = c; r12 = -s;
    r21 = s; r22 = c;
  } else if (axis === 'y') {
    r00 = c; r02 = s;
    r20 = -s; r22 = c;
  } else {
    r00 = c; r01 = -s;
    r10 = s; r11 = c;
  }

  const tx = px - (r00 * px + r01 * py + r02 * pz);
  const ty = py - (r10 * px + r11 * py + r12 * pz);
  const tz = pz - (r20 * px + r21 * py + r22 * pz);

  return new Float64Array([
    r00, r10, r20, 0,
    r01, r11, r21, 0,
    r02, r12, r22, 0,
    tx, ty, tz, 1,
  ]);
}

function multiplyMat4(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0]
        + a[1 * 4 + row] * b[col * 4 + 1]
        + a[2 * 4 + row] * b[col * 4 + 2]
        + a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

/**
 * Computes live 4x4 column-major body transforms (keyed by index in `bodies`)
 * for articulated `.barocad` mates (`revolute`, `cylindrical`, `slider`), including
 * axial deformation coupling for bridged elastic spring / helix bodies.
 */
export function buildMateBodyTransforms(
  mates: readonly BarocadMateSpec[],
  mateValues: Readonly<Record<string, number>>,
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  gearHints?: readonly BarocadGearInstanceSpec[],
): Map<number, Float64Array> | null {
  const articulated = getArticulatedMates(mates);
  if (articulated.length === 0 || bodies.length === 0) return null;

  // Order mates children-first so nested serial chains (including fastened children) compose as M_parent * M_child.
  const orderedMates = [...articulated].sort((a, b) => {
    const aDesc = collectKinematicDescendantPartNames(a.partB, mates).size;
    const bDesc = collectKinematicDescendantPartNames(b.partB, mates).size;
    return aDesc - bDesc;
  });

  const result = new Map<number, Float64Array>();
  for (const mate of orderedMates) {
    const val = mateValues[mate.id] ?? 0;
    if (!Number.isFinite(val) || Math.abs(val) < 1e-6) continue;

    const descendantParts = collectKinematicDescendantPartNames(mate.partB, mates);
    const matchedIndices: number[] = [];
    const partAIndices: number[] = [];
    for (let i = 0; i < bodies.length; i++) {
      if (bodyMatchesPartName(bodies[i], mate.partB, doc)) {
        matchedIndices.push(i);
      } else {
        let isDescendant = false;
        for (const childPart of descendantParts) {
          if (bodyMatchesPartName(bodies[i], childPart, doc)) {
            isDescendant = true;
            break;
          }
        }
        if (isDescendant) {
          matchedIndices.push(i);
        } else if (bodyMatchesPartName(bodies[i], mate.partA, doc)) {
          partAIndices.push(i);
        }
      }
    }
    if (matchedIndices.length === 0) continue;

    const axis = mate.axis ?? 'z';
    const axisIdx = axisToIndex(axis);
    let mat: Float64Array;
    if (mate.kind === 'slider') {
      const tx = axis === 'x' ? val : 0;
      const ty = axis === 'y' ? val : 0;
      const tz = axis === 'z' ? val : 0;
      mat = makeTranslationMat4(tx, ty, tz);
    } else {
      let pivot: readonly [number, number, number];
      if (mate.at) {
        pivot = mate.at;
      } else {
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (const idx of matchedIndices) {
          const b = bodies[idx].mesh.bounds;
          if (b.min[0] < minX) minX = b.min[0];
          if (b.min[1] < minY) minY = b.min[1];
          if (b.min[2] < minZ) minZ = b.min[2];
          if (b.max[0] > maxX) maxX = b.max[0];
          if (b.max[1] > maxY) maxY = b.max[1];
          if (b.max[2] > maxZ) maxZ = b.max[2];
        }
        pivot = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
      }
      mat = makeRotationAroundPivotMat4(axis, val, pivot);
    }

    for (const idx of matchedIndices) {
      const prev = result.get(idx);
      result.set(idx, prev ? multiplyMat4(mat, prev) : mat);
    }

    const coupledFollowers = findCoupledGearFollowers(
      mate,
      matchedIndices,
      bodies,
      doc,
      mates,
      gearHints,
    );
    for (const follower of coupledFollowers) {
      const followerMat = makeRotationAroundPivotMat4(
        follower.axis ?? axis,
        val * follower.ratio,
        follower.pivot,
      );
      const prev = result.get(follower.bodyIndex);
      result.set(follower.bodyIndex, prev ? multiplyMat4(followerMat, prev) : followerMat);
    }

    const coupledLinearFollowers = findCoupledLinearFollowers(
      mate,
      matchedIndices,
      bodies,
      doc,
      mates,
      gearHints,
    );
    for (const linear of coupledLinearFollowers) {
      const linearMat = makeTranslationMat4(
        val * linear.offsetPerDeg[0],
        val * linear.offsetPerDeg[1],
        val * linear.offsetPerDeg[2],
      );
      const prev = result.get(linear.bodyIndex);
      result.set(linear.bodyIndex, prev ? multiplyMat4(linearMat, prev) : linearMat);
    }

    if (mate.kind === 'slider') {
      const elasticSpecs = findBridgedElasticSpringBodies(
        mate,
        axisIdx,
        partAIndices,
        matchedIndices,
        bodies,
        doc,
      );
      for (const spec of elasticSpecs) {
        const signedDelta = spec.dirSign * val;
        const scale = Math.max(0.2, (spec.restLength + signedDelta) / spec.restLength);
        const springMat = makeAxialScaleAroundAnchorMat4(spec.axisIdx, scale, spec.anchorPos);
        const prev = result.get(spec.bodyIndex);
        result.set(spec.bodyIndex, prev ? multiplyMat4(springMat, prev) : springMat);
      }
    }
  }

  return result.size > 0 ? result : null;
}

const BAROCAD_STUDY_MATERIAL_MAP: Readonly<Record<BarocadStudyMaterial, SimulationMaterialId>> = {
  steel: 'steel-a36',
  aluminum: 'aluminum-6061',
  titanium: 'titanium-ti6al4v',
  abs: 'abs',
  pla: 'abs',
  carbon: 'abs',
};

const FACE_DIR_VECTOR: Readonly<Record<BarocadFaceDirection, readonly [number, number, number]>> = {
  top: [0, 0, 1],
  bottom: [0, 0, -1],
  right: [1, 0, 0],
  left: [-1, 0, 0],
  back: [0, 1, 0],
  front: [0, -1, 0],
};

function pickFaceForDirection(
  body: BodyResult,
  dir: BarocadFaceDirection,
  excludeFaceIndices?: ReadonlySet<number>,
): DisplayFace | null {
  const allFaces = body.mesh.faces;
  if (allFaces.length === 0) return null;
  const nonHole = allFaces.filter(f => !/\.hole\d*\.|^hole\d*\./i.test(f.name));
  const pool = nonHole.length >= 2 ? nonHole : allFaces;
  const filtered = excludeFaceIndices
    ? pool.filter(f => !excludeFaceIndices.has(f.index))
    : pool;
  const candidates = filtered.length > 0 ? filtered : pool;

  const [vx, vy, vz] = FACE_DIR_VECTOR[dir];
  const bMinProj =
    (vx >= 0 ? body.mesh.bounds.min[0] * vx : body.mesh.bounds.max[0] * vx)
    + (vy >= 0 ? body.mesh.bounds.min[1] * vy : body.mesh.bounds.max[1] * vy)
    + (vz >= 0 ? body.mesh.bounds.min[2] * vz : body.mesh.bounds.max[2] * vz);
  const bMaxProj =
    (vx >= 0 ? body.mesh.bounds.max[0] * vx : body.mesh.bounds.min[0] * vx)
    + (vy >= 0 ? body.mesh.bounds.max[1] * vy : body.mesh.bounds.min[1] * vy)
    + (vz >= 0 ? body.mesh.bounds.max[2] * vz : body.mesh.bounds.min[2] * vz);
  const span = Math.max(1e-3, bMaxProj - bMinProj);

  const maxProjByFace = new Map<number, number>();
  const maxDotByFace = new Map<number, number>();
  const pos = body.mesh.positions;
  const nrm = body.mesh.normals;
  const fov = body.mesh.faceOfVertex;
  const vertCount = Math.min(fov.length, Math.floor(pos.length / 3));
  for (let vi = 0; vi < vertCount; vi++) {
    const fi = Math.round(fov[vi]);
    const proj = pos[vi * 3] * vx + pos[vi * 3 + 1] * vy + pos[vi * 3 + 2] * vz;
    const prevProj = maxProjByFace.get(fi);
    if (prevProj === undefined || proj > prevProj) {
      maxProjByFace.set(fi, proj);
    }
    if (vi * 3 + 2 < nrm.length) {
      const nd = nrm[vi * 3] * vx + nrm[vi * 3 + 1] * vy + nrm[vi * 3 + 2] * vz;
      const prevDot = maxDotByFace.get(fi);
      if (prevDot === undefined || nd > prevDot) {
        maxDotByFace.set(fi, nd);
      }
    }
  }

  let best: DisplayFace = candidates[0];
  let bestScore = -Infinity;
  for (const face of candidates) {
    const meanDot = face.normal[0] * vx + face.normal[1] * vy + face.normal[2] * vz;
    const meanLen = Math.hypot(face.normal[0], face.normal[1], face.normal[2]);
    const normalDot = meanLen > 0.25 ? meanDot : (maxDotByFace.get(face.index) ?? meanDot);
    const centroidProj = face.centroid[0] * vx + face.centroid[1] * vy + face.centroid[2] * vz;
    const extremeProj = maxProjByFace.get(face.index) ?? centroidProj;
    const effProj = meanLen > 0.25 ? centroidProj : 0.5 * centroidProj + 0.5 * extremeProj;
    const normCoord = (effProj - bMinProj) / span;
    const score = 0.6 * normCoord + 0.4 * normalDot;
    if (score > bestScore) {
      bestScore = score;
      best = face;
    }
  }
  return best;
}

function mapBarocadDirToLoadDirection(
  dir?: readonly [number, number, number],
): SimulationLoadDirection {
  if (!dir) return 'normal';
  const [dx, dy, dz] = dir;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);
  if (ax < 1e-6 && ay < 1e-6 && az < 1e-6) return 'normal';
  if (ax >= ay && ax >= az) return dx >= 0 ? '+x' : '-x';
  if (ay >= az) return dy >= 0 ? '+y' : '-y';
  return dz >= 0 ? '+z' : '-z';
}

/**
 * Builds a real `SimulationStudyDoc` from a `.barocad` `study:` block using
 * `buildAutoCantileverStudy(bodies)` as base and resolving `.barocad` material,
 * fix face direction hints, and force loads onto live B-Rep faces.
 */
export function buildSimulationStudyFromBarocad(
  bodies: readonly BodyResult[],
  barocadStudy: BarocadStudySpec,
): SimulationStudyDoc | null {
  const base = buildAutoCantileverStudy(bodies);
  if (!base) return null;
  const primaryBodyKey = base.fixedFaces[0]?.bodyKey;
  const body =
    (primaryBodyKey ? bodies.find(b => b.key === primaryBodyKey) : undefined)
    ?? bodies.find(b => b.mesh.indices.length > 0 && b.mesh.faces.length >= 2);
  if (!body) return base;

  const material: SimulationMaterialId = barocadStudy.material
    ? BAROCAD_STUDY_MATERIAL_MAP[barocadStudy.material]
    : base.material;

  const fixedFaces: SimulationFaceTarget[] = [];
  const fixedFaceIndices = new Set<number>();
  for (const dir of barocadStudy.fixes) {
    const face = pickFaceForDirection(body, dir);
    if (face && !fixedFaceIndices.has(face.index)) {
      fixedFaceIndices.add(face.index);
      fixedFaces.push({
        bodyKey: body.key,
        face: face.name,
        centroid: [...face.centroid] as [number, number, number],
        normal: [...face.normal] as [number, number, number],
      });
    }
  }
  if (fixedFaces.length === 0) {
    for (const fallbackFix of base.fixedFaces) {
      const match = body.mesh.faces.find(f => f.name === fallbackFix.face);
      if (match) fixedFaceIndices.add(match.index);
    }
  }
  const finalFixedFaces = fixedFaces.length > 0 ? fixedFaces : base.fixedFaces;

  const loads: SimulationForceLoad[] = [];
  barocadStudy.loads.forEach((ld, idx) => {
    const face = pickFaceForDirection(body, ld.on, fixedFaceIndices);
    if (!face) return;
    loads.push({
      id: `${barocadStudy.name}-load-${idx + 1}`,
      target: {
        bodyKey: body.key,
        face: face.name,
        centroid: [...face.centroid] as [number, number, number],
        normal: [...face.normal] as [number, number, number],
      },
      magnitudeN: Math.max(1, Math.abs(ld.forceN)),
      direction: mapBarocadDirToLoadDirection(ld.dir),
    });
  });

  return {
    ...base,
    material,
    fixedFaces: finalFixedFaces,
    loads: loads.length > 0 ? loads : base.loads,
  };
}

/**
 * Replaces raw semantic `doc.simulation` face placeholders (`'bottom'`, `'top'`, etc. without
 * `centroid`/`normal`) with concrete B-Rep `DisplayFace` names, centroids, and normals resolved
 * from `verifiedBodies` so both Build Mode Stress Test and CAD Simulation Mode work seamlessly.
 */
export function attachResolvedBarocadSimulation(
  doc: StudioDoc,
  verifiedBodies: readonly BodyResult[],
  studies: readonly BarocadStudySpec[],
): StudioDoc {
  if (studies.length === 0 || verifiedBodies.length === 0) {
    return doc;
  }
  const resolvedSimulation = buildSimulationStudyFromBarocad(verifiedBodies, studies[0]!);
  if (!resolvedSimulation) {
    return doc;
  }
  return {
    ...doc,
    simulation: resolvedSimulation,
  };
}

export type RecompileBarocadSourceResult =
  | {
      readonly ok: true;
      readonly compiled: Extract<BarocadCompileResult, { readonly ok: true }>;
      readonly verifiedBodies: readonly BodyResult[];
      readonly nextDoc: StudioDoc;
      readonly nextLookPreset?: BuildLookPreset;
      readonly nextTurntableActive?: boolean;
    }
  | {
      readonly ok: false;
      readonly errors: readonly string[];
      readonly error: string;
    };

/**
 * Resolves turntable auto-orbit state from an optional `.barocad` `render:` spec.
 * Returns the explicit `turntable.enabled` flag when declared, otherwise preserves `currentActive`.
 */
export function resolveTurntableActiveFromRenderSpec(
  renderSpec: BarocadRenderSpec | undefined,
  currentActive: boolean,
): boolean {
  if (renderSpec?.turntable) {
    return Boolean(renderSpec.turntable.enabled);
  }
  return currentActive;
}

export type BarocadFormatActionResult =
  | {
      readonly ok: true;
      readonly source: string;
      readonly changed: boolean;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

/**
 * Runs deterministic, zero-LLM BaroCAD preflight (`preflightScript`) with optional safe AST-span typo repair.
 */
export function preflightAndRepairBarocadSource(
  source: string,
  autoRepair = true,
): PreflightResult {
  if (!source.trim()) {
    return { ok: true, source, changed: false, issues: [], fixes: [] };
  }
  try {
    return preflightScript(source, { autoRepair, checkReferences: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      source,
      changed: false,
      issues: [{ kind: 'parse_error', line: 1, col: 1, message }],
      fixes: [],
    };
  }
}

/**
 * Runs deterministic, zero-LLM BaroCAD schema linting (`lintScript`).
 */
export function lintBarocadSourceSafe(source: string): {
  readonly ok: boolean;
  readonly issues: readonly LintIssue[];
} {
  if (!source.trim()) {
    return { ok: true, issues: [] };
  }
  try {
    return lintScript(source, { checkReferences: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      issues: [{ kind: 'parse_error', line: 1, col: 1, message }],
    };
  }
}

/**
 * Applies deterministic, zero-LLM safe AST-span typo repairs (`repairScript`).
 */
export function repairBarocadSourceSafe(source: string): RepairResult {
  if (!source.trim()) {
    return { ok: true, source, changed: false, fixes: [], remainingIssues: [] };
  }
  try {
    return repairScript(source, { checkReferences: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      source,
      changed: false,
      fixes: [],
      remainingIssues: [{ kind: 'parse_error', line: 1, col: 1, message }],
    };
  }
}

/**
 * Formats BaroCAD DSL source canonically via AST formatter (`formatScript`).
 */
export function formatBarocadSourceSafe(source: string): BarocadFormatActionResult {
  if (!source.trim()) {
    return { ok: true, source, changed: false };
  }
  try {
    const formatted = formatScript(source);
    return {
      ok: true,
      source: formatted,
      changed: formatted !== source,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type { AppliedRepair, LintIssue, PreflightResult, RepairResult };

/**
 * Compiles, evaluates, and builds an atomic `StudioDoc + RenderSettings` from edited `.barocad` source.
 * Used by inline `.barocad` editor Apply so compilation errors are surfaced inline without losing draft text.
 */
export function recompileBarocadEditSource(
  source: string,
  fileName: string,
  currentRender: RenderSettings,
  evaluateFn: (doc: StudioDoc, rev: number) => EvalResult = evaluateDoc,
): RecompileBarocadSourceResult {
  const compiled = compileBarocad(source, fileName);
  const verified = verifyCompiledBarocad(compiled, evaluateFn);
  if (!verified.ok) {
    return {
      ok: false,
      errors: verified.errors,
      error: verified.errors.join('\n') || 'Invalid BaroCAD source',
    };
  }
  const { nextDoc: atomicDoc, nextLookPreset } = buildAtomicBarocadDoc(
    verified.compiled.doc,
    currentRender,
    verified.compiled.render,
  );
  const nextDoc = attachResolvedBarocadSimulation(
    atomicDoc,
    verified.verifiedBodies,
    verified.compiled.studies,
  );
  cacheStudioDocEvaluation(nextDoc, getOrEvaluateCompiledDoc(verified.compiled, evaluateFn));
  registerDocGearMetadata(nextDoc, verified.compiled.gears);
  const nextTurntableActive = verified.compiled.render?.turntable
    ? Boolean(verified.compiled.render.turntable.enabled)
    : undefined;
  return {
    ok: true,
    compiled: verified.compiled,
    verifiedBodies: verified.verifiedBodies,
    nextDoc,
    nextLookPreset,
    nextTurntableActive,
  };
}
