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
  compileBarocad,
  decompileStudioDocToBarocad,
  formatKernelEvalError,
  type BarocadCompileResult,
  type BarocadFaceDirection,
  type BarocadGearInstanceSpec,
  type BarocadMateSpec,
  type BarocadRenderSpec,
  type BarocadStudyMaterial,
  type BarocadStudySpec,
} from './barocadCompiler';
import type { BuildLookPreset } from './buildModeTypes';
import {
  axisToIndex,
  bodyMatchesPartName,
  clampMateValuesAgainstCollision,
  findBridgedElasticSpringBodies,
  findCoupledGearFollowers,
  findCoupledLinearFollowers,
  makeAxialScaleAroundAnchorMat4,
  registerDocGearMetadata,
  type ClampMateValuesResult,
  type MateCollisionClampEntry,
} from './mateCollisionGuard';

export {
  clampMateValuesAgainstCollision,
  registerDocGearMetadata,
  type ClampMateValuesResult,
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
  const embedded = (compiled as { readonly evalResult?: EvalResult }).evalResult;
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
    return { ok: false, errors: merged };
  }
  registerDocGearMetadata(compiled.doc, compiled.gears);
  const evalRes = getOrEvaluateCompiledDoc(compiled, evaluateFn);
  if (!evalRes.ok || evalRes.bodies.length === 0) {
    const kernelErr = !evalRes.ok
      ? formatKernelEvalError(evalRes.error)
      : 'Script evaluated to 0 solid bodies';
    return { ok: false, errors: [...compiled.kernelErrors, kernelErr] };
  }
  if (compiled.kernelErrors.length > 0) {
    return { ok: false, errors: compiled.kernelErrors };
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

  const result = new Map<number, Float64Array>();
  for (const mate of articulated) {
    const val = mateValues[mate.id] ?? 0;
    if (!Number.isFinite(val) || Math.abs(val) < 1e-6) continue;

    const matchedIndices: number[] = [];
    const partAIndices: number[] = [];
    for (let i = 0; i < bodies.length; i++) {
      if (bodyMatchesPartName(bodies[i], mate.partB, doc)) {
        matchedIndices.push(i);
      } else if (bodyMatchesPartName(bodies[i], mate.partA, doc)) {
        partAIndices.push(i);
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
  excludeFaceNames?: ReadonlySet<string>,
): DisplayFace | null {
  const allFaces = body.mesh.faces;
  if (allFaces.length === 0) return null;
  const nonHole = allFaces.filter(f => !/\.hole\d*\.|^hole\d*\./i.test(f.name));
  const pool = nonHole.length >= 2 ? nonHole : allFaces;
  const filtered = excludeFaceNames
    ? pool.filter(f => !excludeFaceNames.has(f.name))
    : pool;
  const candidates = filtered.length > 0 ? filtered : pool;

  const [vx, vy, vz] = FACE_DIR_VECTOR[dir];
  const axisIdx = vx !== 0 ? 0 : vy !== 0 ? 1 : 2;
  const sign = vx !== 0 ? vx : vy !== 0 ? vy : vz;
  const bMin = body.mesh.bounds.min[axisIdx];
  const bMax = body.mesh.bounds.max[axisIdx];
  const span = Math.max(1e-3, bMax - bMin);

  let best: DisplayFace = candidates[0];
  let bestScore = -Infinity;
  for (const face of candidates) {
    const normalDot = face.normal[0] * vx + face.normal[1] * vy + face.normal[2] * vz;
    const normCoord = sign > 0
      ? (face.centroid[axisIdx] - bMin) / span
      : (bMax - face.centroid[axisIdx]) / span;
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
  const body = bodies.find(b => b.mesh.indices.length > 0 && b.mesh.faces.length >= 2);
  if (!body) return base;

  const material: SimulationMaterialId = barocadStudy.material
    ? BAROCAD_STUDY_MATERIAL_MAP[barocadStudy.material]
    : base.material;

  const fixedFaces: SimulationFaceTarget[] = [];
  const fixedFaceNames = new Set<string>();
  for (const dir of barocadStudy.fixes) {
    const face = pickFaceForDirection(body, dir);
    if (face && !fixedFaceNames.has(face.name)) {
      fixedFaceNames.add(face.name);
      fixedFaces.push({
        bodyKey: body.key,
        face: face.name,
        centroid: [...face.centroid] as [number, number, number],
        normal: [...face.normal] as [number, number, number],
      });
    }
  }
  const finalFixedFaces = fixedFaces.length > 0 ? fixedFaces : base.fixedFaces;
  const usedFixedNames = new Set(finalFixedFaces.map(f => f.face));

  const loads: SimulationForceLoad[] = [];
  barocadStudy.loads.forEach((ld, idx) => {
    const face = pickFaceForDirection(body, ld.on, usedFixedNames);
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
  const { nextDoc, nextLookPreset } = buildAtomicBarocadDoc(
    verified.compiled.doc,
    currentRender,
    verified.compiled.render,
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
