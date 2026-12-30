import {
  pointTriangleDistance2,
  rayHit,
  triangleBvh,
  type TriangleBvh,
} from '@barocss/cad';
import {
  FEA_MATERIALS,
  solveStructuralFea3D,
  type FeaFixedConstraint,
  type FeaMaterialSpec,
  type FeaMesh3D,
  type FeaNodalLoad,
  type FeaSolveResult,
} from '@barocss/cad-cae';
import type {
  SimulationDisplayField,
  SimulationFaceTarget,
  SimulationForceLoad,
  SimulationLoadDirection,
  SimulationStudyDoc,
} from '@barocss/cad-model/doc';
import type { BodyResult, DisplayFace, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import type { ScalarMap } from './scalarMaps';
import {
  dominantAxisFromNormal,
  resolveConstraintAxisLocks,
  type AxisName,
  type ExtendedConstraintKind,
} from '../fea/boundaryConditionSpecs';
import type { MeshRefinementTier } from '../fea/meshConvergenceHint';
import type { FeaNodeSample } from '../fea/resultProbe';
import type { AnalysisTriangleMesh } from './thicknessAnalysis';
import type { FreshnessStampedResult } from '../app/resultFreshnessUi';

/** Optional constraint metadata persisted alongside a B-Rep support face target (#1510). */
export type SimulationFaceTargetWithConstraint = SimulationFaceTarget & {
  readonly constraintKind?: ExtendedConstraintKind;
  readonly normalAxis?: AxisName;
};

/** Detects B-Rep faces that have both a rigid (`fixed`/`pin`) support and a force load assigned (#1510). */
export function detectFixedLoadFaceConflicts(study: SimulationStudyDoc): readonly string[] {
  const faceIdentityKey = (t: SimulationFaceTarget): string => {
    if (t.centroid) {
      const cx = Math.round(t.centroid[0] * 100);
      const cy = Math.round(t.centroid[1] * 100);
      const cz = Math.round(t.centroid[2] * 100);
      return `${t.bodyKey}:${t.face}@${cx},${cy},${cz}`;
    }
    return `${t.bodyKey}:${t.face}`;
  };
  const rigidKeys = new Set<string>();
  for (const raw of study.fixedFaces) {
    const target = raw as SimulationFaceTargetWithConstraint;
    const kind = target.constraintKind ?? 'fixed';
    if (kind === 'fixed' || kind === 'pin') {
      rigidKeys.add(faceIdentityKey(target));
    }
  }
  const conflicts: string[] = [];
  const seen = new Set<string>();
  for (const load of study.loads) {
    const key = faceIdentityKey(load.target);
    if (rigidKeys.has(key) && !seen.has(key)) {
      seen.add(key);
      conflicts.push(load.target.face);
    }
  }
  return conflicts;
}

export interface StudioSimulationResult {
  readonly ok: true;
  readonly bodyKey: string;
  readonly stampedResult?: FreshnessStampedResult;
  readonly material: FeaMaterialSpec;
  readonly elementCount: number;
  readonly nodeCount: number;
  readonly solveTimeMs: number;
  readonly fea: FeaSolveResult;
  readonly reactionBalanceErrN: number;
  readonly targetSafetyFactor: number;
  readonly passesTargetSf: boolean;
  readonly fixedNodeCount: number;
  /** Total constrained translational DOFs across all support nodes (e.g. 44 for roller vs 132 for fixed). */
  readonly constrainedDofCount: number;
  readonly loadedNodeCount: number;
  /** Bounding-box diagonal length of the simulated solid in mm. */
  readonly partCharacteristicLengthMm: number;
  /** Ratio `maxDisplacementMM / partCharacteristicLengthMm` for small-strain validity check (#1510). */
  readonly largeDeformationRatio: number;
  /** True when max displacement exceeds 5% of characteristic part length (linear small-strain assumption violated). */
  readonly largeDeformationWarning: boolean;
  readonly meshTier?: MeshRefinementTier;
  readonly minAspectRatio?: number;
  readonly nodeSamples?: readonly FeaNodeSample[];
  /** Per-vertex unscaled displacement vectors `[ux, uy, uz, ...]` (mm) matching `scalarMaps[0].mesh.positions` (#1511). */
  readonly refinedDisplacements?: Float32Array;
  /** Per-body unscaled displacement vectors for bonded multi-body FEA (#1570). */
  readonly refinedDisplacementsByBody?: Readonly<Record<string, Float32Array>>;
  /** Keys of all bodies bonded into this simulation solve (length > 1 for multi-body welded frames, #1570). */
  readonly bondedBodyKeys?: readonly string[];
  readonly scalarMaps: ScalarMap[];
  /** Cached scalar maps for all 3 display fields so overlay switches avoid re-running FEA (#1998). */
  readonly scalarMapsByField?: Readonly<Record<SimulationDisplayField, ScalarMap[]>>;
  readonly resolvedFaces: {
    readonly fixed: readonly { readonly target: SimulationFaceTarget; readonly face: DisplayFace }[];
    readonly loads: readonly { readonly load: SimulationForceLoad; readonly face: DisplayFace; readonly vectorN: Vec3 }[];
  };
}

export type StudioSimulationErrorKey =
  | 'simulate.error.noSolidBody'
  | 'simulate.error.noFixedSupport'
  | 'simulate.error.noLoadOrGravity'
  | 'simulate.error.invalidForce'
  | 'simulate.error.noClosedMesh'
  | 'simulate.error.hex8MeshFailed'
  | 'simulate.error.insufficientFixedNodes'
  | 'simulate.error.noFreeLoadNodes'
  | 'simulate.error.disconnectedBodies'
  | 'simulate.error.staleBoundaryConditions'
  | 'simulate.error.rigidBodyInsufficient'
  | 'simulate.error.configureFirst';

export interface StudioSimulationError {
  readonly ok: false;
  readonly message: string;
  readonly errorKey?: StudioSimulationErrorKey;
}

/** Formats FEA safety factor consistently across KPI cards and nodal probes without artificial 10× clamping (#1448). */
export function formatFeaSafetyFactor(sf: number): string {
  if (!Number.isFinite(sf) || sf > 999.9) return '> 999×';
  return `${Math.max(0, sf).toFixed(2)}×`;
}

export type StudioSimulationOutcome = StudioSimulationResult | StudioSimulationError;

const PROBE_DIR = new Float64Array([0.813733471206735, 0.488240082724041, 0.315493388482694]);
const RAY_ORIGIN = new Float64Array(3);
const AXIS_LOAD_VECTOR: Readonly<Record<Exclude<SimulationLoadDirection, 'normal'>, Vec3>> = {
  '+x': [1, 0, 0],
  '-x': [-1, 0, 0],
  '+y': [0, 1, 0],
  '-y': [0, -1, 0],
  '+z': [0, 0, 1],
  '-z': [0, 0, -1],
};
const VOXEL_SUB_OFFSETS: readonly [number, number, number][] = [
  [0, 0, 0],
  [-0.28, -0.28, -0.28],
  [0.28, 0.28, -0.28],
  [-0.28, 0.28, 0.28],
  [0.28, -0.28, 0.28],
];
const GRAVITY_Z_M_PER_S2: [number, number, number] = [0, 0, -9.80665];

const ERR_NO_SOLID_BODY: StudioSimulationError = { ok: false, message: 'No solid body is available to simulate.', errorKey: 'simulate.error.noSolidBody' };
const ERR_NO_FIXED_SUPPORT: StudioSimulationError = { ok: false, message: 'Select at least one B-Rep face as a Fixed Support.', errorKey: 'simulate.error.noFixedSupport' };
const ERR_NO_LOAD_OR_GRAVITY: StudioSimulationError = { ok: false, message: 'Add at least one Force Load or enable Gravity.', errorKey: 'simulate.error.noLoadOrGravity' };
const ERR_INVALID_LOAD_MAGNITUDE: StudioSimulationError = { ok: false, message: 'Force magnitude must be a positive number (> 0 N).', errorKey: 'simulate.error.invalidForce' };
const ERR_NO_CLOSED_MESH: StudioSimulationError = { ok: false, message: 'Target body has no closed mesh geometry.', errorKey: 'simulate.error.noClosedMesh' };
const ERR_HEX8_MESH_FAILED: StudioSimulationError = { ok: false, message: 'Failed to generate 3D Hex8 FEA mesh from body.', errorKey: 'simulate.error.hex8MeshFailed' };
const ERR_INSUFFICIENT_FIXED_NODES: StudioSimulationError = { ok: false, message: 'Fixed support faces did not match enough FEA boundary nodes.', errorKey: 'simulate.error.insufficientFixedNodes' };
const ERR_NO_FREE_LOAD_NODES: StudioSimulationError = { ok: false, message: 'Load faces overlap fixed supports or did not match any free FEA nodes.', errorKey: 'simulate.error.noFreeLoadNodes' };
const ERR_DISCONNECTED_BODIES: StudioSimulationError = { ok: false, message: 'Multi-body part: Fixed support and Load are on separate non-touching bodies. Move bodies into contact, Union them, or assign both to the same body.', errorKey: 'simulate.error.disconnectedBodies' };
const ERR_STALE_BOUNDARY_CONDITIONS: StudioSimulationError = { ok: false, message: 'Boundary condition reference faces changed after a geometry edit (such as Union). Clear or reassign the highlighted faces.', errorKey: 'simulate.error.staleBoundaryConditions' };

function isPointInsideClosedMesh(bvh: TriangleBvh, x: number, y: number, z: number): boolean {
  let ox = x, oy = y, oz = z;
  let hits = 0;
  for (let step = 0; step < 32; step++) {
    RAY_ORIGIN[0] = ox;
    RAY_ORIGIN[1] = oy;
    RAY_ORIGIN[2] = oz;
    const t = rayHit(bvh, RAY_ORIGIN, PROBE_DIR, 1e-6);
    if (!Number.isFinite(t)) break;
    hits++;
    ox += PROBE_DIR[0] * (t + 1e-4);
    oy += PROBE_DIR[1] * (t + 1e-4);
    oz += PROBE_DIR[2] * (t + 1e-4);
  }
  return (hits & 1) === 1;
}

const SEMANTIC_FACE_DIR_VECTORS: Readonly<Record<string, readonly [number, number, number]>> = {
  top: [0, 0, 1],
  bottom: [0, 0, -1],
  right: [1, 0, 0],
  left: [-1, 0, 0],
  back: [0, 1, 0],
  front: [0, -1, 0],
};

function pickSemanticDirectionFace(
  body: BodyResult,
  dirVec: readonly [number, number, number],
): DisplayFace | null {
  const allFaces = body.mesh.faces;
  if (!allFaces.length) return null;
  const nonHole = allFaces.filter(f => !/\.hole\d*\.|^hole\d*\./i.test(f.name));
  const candidates = nonHole.length >= 2 ? nonHole : allFaces;
  const [vx, vy, vz] = dirVec;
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

  let best = candidates[0];
  let bestScore = -Infinity;
  for (const face of candidates) {
    const meanDot = face.normal[0] * vx + face.normal[1] * vy + face.normal[2] * vz;
    const meanLen = Math.hypot(face.normal[0], face.normal[1], face.normal[2]);
    // Periodic 360° cylindrical faces have ~0 mean normal; use vertex normal alignment so outer rims beat end caps.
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

/**
 * Resolve a saved SimulationFaceTarget onto a live DisplayFace by unique persistent name, then
 * semantic direction token (`top`/`bottom`/`left`/`right`/`front`/`back`), then tight
 * centroid+normal proximity fallback (also disambiguating duplicate boolean face names).
 * When `strictDistanceMm` is provided, rejects stale targets whose saved centroid is far from
 * every face on `body` (e.g. after Union / body deletion, #1570).
 */
export function resolveSimulationFace(
  body: BodyResult,
  target: SimulationFaceTarget,
  strictDistanceMm?: number,
): DisplayFace | null {
  const nameMatches = target.face
    ? body.mesh.faces.filter(f => f.name === target.face)
    : [];
  if (nameMatches.length === 1) {
    return nameMatches[0];
  }
  if (!target.centroid) {
    if (nameMatches.length > 0) return nameMatches[0];
    const semanticVec = SEMANTIC_FACE_DIR_VECTORS[target.face.trim().toLowerCase()];
    if (semanticVec) {
      return pickSemanticDirectionFace(body, semanticVec);
    }
    return null;
  }
  if (!body.mesh.faces.length) return null;
  const maxD2 = strictDistanceMm !== undefined ? strictDistanceMm * strictDistanceMm : Infinity;
  const searchFacePool = (pool: readonly DisplayFace[]): DisplayFace | null => {
    let best: DisplayFace | null = null;
    let bestD2 = Infinity;
    for (const face of pool) {
      if (target.normal) {
        const tLen = Math.hypot(target.normal[0], target.normal[1], target.normal[2]);
        const fLen = Math.hypot(face.normal[0], face.normal[1], face.normal[2]);
        if (tLen > 0.25 && fLen > 0.25) {
          const dot =
            (face.normal[0] * target.normal[0]
              + face.normal[1] * target.normal[1]
              + face.normal[2] * target.normal[2])
            / (tLen * fLen);
          if (dot < 0.85) continue;
        } else if ((tLen > 0.25) !== (fLen > 0.25)) {
          continue;
        }
      }
      const dx = face.centroid[0] - target.centroid![0];
      const dy = face.centroid[1] - target.centroid![1];
      const dz = face.centroid[2] - target.centroid![2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2 && d2 <= maxD2) {
        bestD2 = d2;
        best = face;
      }
    }
    return best;
  };
  if (nameMatches.length > 1) {
    const matchedByNameAndPose = searchFacePool(nameMatches);
    if (matchedByNameAndPose) return matchedByNameAndPose;
  }
  return searchFacePool(body.mesh.faces);
}

export interface StaleBoundaryConditionStatus {
  readonly staleFixedIndices: readonly number[];
  readonly staleLoadIds: readonly string[];
  readonly hasStale: boolean;
}

/**
 * Resolves a `SimulationFaceTarget` across all live bodies: prefers its exact `bodyKey`,
 * and if that body was merged (e.g. via Union), remaps to a coplanar face within `2.0 mm`
 * on a surviving body. Returns `null` if the reference face is genuinely stale (#1570).
 */
export function resolveSimulationTargetAcrossBodies(
  bodies: readonly BodyResult[],
  target: SimulationFaceTarget,
): { readonly body: BodyResult; readonly face: DisplayFace; readonly remapped: boolean } | null {
  const exactBody = bodies.find(b => b.key === target.bodyKey && b.mesh.indices.length > 0);
  if (exactBody) {
    const exactFace = resolveSimulationFace(exactBody, target, 2.0);
    if (exactFace) return { body: exactBody, face: exactFace, remapped: false };
  }
  // Body key disappeared (e.g. Union merged multiple frame bodies into a single solid):
  // attempt tight centroid+normal match across surviving bodies.
  for (const body of bodies) {
    if (!body.mesh.indices.length) continue;
    const face = resolveSimulationFace(body, target, 2.0);
    if (face) return { body, face, remapped: true };
  }
  return null;
}

/** Inspects a study's fixed supports and loads against live bodies to flag stale references after Union/edits (#1570). */
export function detectStaleSimulationBoundaryConditions(
  bodies: readonly BodyResult[],
  study: SimulationStudyDoc,
): StaleBoundaryConditionStatus {
  const staleFixedIndices: number[] = [];
  study.fixedFaces.forEach((target, idx) => {
    if (!resolveSimulationTargetAcrossBodies(bodies, target)) {
      staleFixedIndices.push(idx);
    }
  });
  const staleLoadIds: string[] = [];
  for (const load of study.loads) {
    if (!resolveSimulationTargetAcrossBodies(bodies, load.target)) {
      staleLoadIds.push(load.id);
    }
  }
  return {
    staleFixedIndices,
    staleLoadIds,
    hasStale: staleFixedIndices.length > 0 || staleLoadIds.length > 0,
  };
}

/** Removes stale fixed supports and loads and updates remapped bodyKey/face names after Union (#1570). */
export function pruneStaleSimulationBoundaryConditions(
  bodies: readonly BodyResult[],
  study: SimulationStudyDoc,
): SimulationStudyDoc {
  const nextFixed: SimulationFaceTarget[] = [];
  for (const target of study.fixedFaces) {
    const resolved = resolveSimulationTargetAcrossBodies(bodies, target);
    if (!resolved) continue;
    nextFixed.push(
      resolved.remapped
        ? { ...target, bodyKey: resolved.body.key, face: resolved.face.name, centroid: [...resolved.face.centroid] as [number, number, number], normal: [...resolved.face.normal] as [number, number, number] }
        : target,
    );
  }
  const nextLoads: SimulationForceLoad[] = [];
  for (const load of study.loads) {
    const resolved = resolveSimulationTargetAcrossBodies(bodies, load.target);
    if (!resolved) continue;
    nextLoads.push(
      resolved.remapped
        ? { ...load, target: { ...load.target, bodyKey: resolved.body.key, face: resolved.face.name, centroid: [...resolved.face.centroid] as [number, number, number], normal: [...resolved.face.normal] as [number, number, number] } }
        : load,
    );
  }
  return {
    ...study,
    fixedFaces: nextFixed,
    loads: nextLoads,
  };
}

export function loadDirectionVector(direction: SimulationLoadDirection, faceNormal: Vec3): Vec3 {
  if (direction !== 'normal') return AXIS_LOAD_VECTOR[direction];
  const len = Math.hypot(faceNormal[0], faceNormal[1], faceNormal[2]);
  if (len <= 1e-9) return AXIS_LOAD_VECTOR['-z'];
  // Pressing inward onto the picked face (-normal) matches standard structural pressure/force intuition.
  return [-faceNormal[0] / len, -faceNormal[1] / len, -faceNormal[2] / len];
}

function pickPrimaryStructuralBody(bodies: readonly BodyResult[]): BodyResult | undefined {
  const candidates = bodies.filter(
    b => b.mesh.indices.length > 0 && b.mesh.faces.length >= 2 && b.topology?.kind !== 'sheet',
  );
  const pool = candidates.length > 0
    ? candidates
    : bodies.filter(b => b.mesh.indices.length > 0 && b.mesh.faces.length >= 2);
  if (pool.length <= 1) return pool[0];

  let best = pool[0]!;
  let bestScore = -Infinity;
  for (const b of pool) {
    const sx = Math.max(0, b.mesh.bounds.max[0] - b.mesh.bounds.min[0]);
    const sy = Math.max(0, b.mesh.bounds.max[1] - b.mesh.bounds.min[1]);
    const sz = Math.max(0, b.mesh.bounds.max[2] - b.mesh.bounds.min[2]);
    const aabbVol = sx * sy * sz;
    const vol = typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0
      ? b.volume
      : aabbVol * 0.5;
    const bodyCount = b.topology?.bodyCount ?? 1;
    // Prefer contiguous single-body structural solids with largest physical volume over multi-island pattern seeds.
    const shellFactor = bodyCount > 1 ? 0.25 / bodyCount : 1.0;
    const score = vol * shellFactor;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/** Auto-detects a clean cantilever study (min-X fixed face + max-X/top downward force) on any live B-Rep body. */
export function buildAutoCantileverStudy(
  bodies: readonly BodyResult[],
  existing?: SimulationStudyDoc,
  preferredLoadN?: number,
): SimulationStudyDoc | null {
  const body = pickPrimaryStructuralBody(bodies);
  if (!body) return null;
  const allFaces = body.mesh.faces;
  // Prefer outer/structural faces over small internal bolt-hole walls so thin annular
  // housings never get pinned only on tiny cylindrical hole faces.
  const nonHoleFaces = allFaces.filter(f => !/\.hole\d*\.|^hole\d*\./i.test(f.name));
  const faces = nonHoleFaces.length >= 2 ? nonHoleFaces : allFaces;

  const spanX = Math.max(1e-3, body.mesh.bounds.max[0] - body.mesh.bounds.min[0]);
  let fixedFace = faces[0];
  let loadFace = faces[faces.length - 1];
  let minX = Infinity;
  let maxX = -Infinity;
  for (const f of faces) {
    if (f.centroid[0] < minX) {
      minX = f.centroid[0];
      fixedFace = f;
    }
    if (f.centroid[0] > maxX) {
      maxX = f.centroid[0];
      loadFace = f;
    }
  }
  // Axisymmetric / annular parts (e.g. ring housings, flanges) share X centroid across
  // concentric faces: fall back to opposing Z faces (bottom base fixed, top rim loaded).
  if (loadFace.index === fixedFace.index || maxX - minX < spanX * 0.1) {
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const f of faces) {
      if (f.centroid[2] < minZ) {
        minZ = f.centroid[2];
        fixedFace = f;
      }
      if (f.centroid[2] > maxZ) {
        maxZ = f.centroid[2];
        loadFace = f;
      }
    }
  }
  if (loadFace.index === fixedFace.index) {
    loadFace = faces.find(f => f.index !== fixedFace.index) ?? fixedFace;
  }
  const existingFixed = existing?.fixedFaces ?? [];
  const existingLoads = existing?.loads ?? [];
  // Preserve user-registered manual fixtures/loads instead of silently overwriting them (#1406).
  // Only auto-fill whichever boundary condition list is currently empty, choosing a face distinct
  // from faces already assigned to the opposite list.
  let finalFixedFaces = existingFixed;
  let finalLoads = existingLoads;
  if (existingFixed.length === 0) {
    const usedByLoads = new Set(existingLoads.map(l => `${l.target.bodyKey}:${l.target.face}`));
    const chosenFixed =
      !usedByLoads.has(`${body.key}:${fixedFace.name}`)
        ? fixedFace
        : faces.find(f => !usedByLoads.has(`${body.key}:${f.name}`)) ?? fixedFace;
    finalFixedFaces = [{
      bodyKey: body.key,
      face: chosenFixed.name,
      centroid: [...chosenFixed.centroid] as [number, number, number],
      normal: [...chosenFixed.normal] as [number, number, number],
    }];
  }
  if (existingLoads.length === 0) {
    const usedByFixed = new Set(finalFixedFaces.map(f => `${f.bodyKey}:${f.face}`));
    const chosenLoad =
      !usedByFixed.has(`${body.key}:${loadFace.name}`)
        ? loadFace
        : faces.find(f => !usedByFixed.has(`${body.key}:${f.name}`)) ?? loadFace;
    finalLoads = [{
      id: 'load-1',
      target: {
        bodyKey: body.key,
        face: chosenLoad.name,
        centroid: [...chosenLoad.centroid] as [number, number, number],
        normal: [...chosenLoad.normal] as [number, number, number],
      },
      magnitudeN:
        typeof preferredLoadN === 'number' && Number.isFinite(preferredLoadN) && preferredLoadN > 0
          ? preferredLoadN
          : 250,
      direction: '-z',
    }];
  }
  return {
    version: 1,
    material: existing?.material ?? 'aluminum-6061',
    fixedFaces: finalFixedFaces,
    loads: finalLoads,
    gravity: existing?.gravity ?? false,
    targetSafetyFactor: existing?.targetSafetyFactor ?? 2.0,
    displayField: existing?.displayField ?? 'vonMises',
    meshDivisions: existing?.meshDivisions ?? 10,
    ...(existing?.telemetryBindings ? { telemetryBindings: existing.telemetryBindings } : {}),
  };
}

interface VoxelFeaGrid {
  readonly mesh: FeaMesh3D;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  /** Compact node index per grid vertex `(iz*(ny+1) + iy)*(nx+1) + ix`, or -1 if unused. */
  readonly gridToNode: Int32Array;
}

function boundsOverlapWithTolerance(
  a: { readonly min: Vec3; readonly max: Vec3 },
  b: { readonly min: Vec3; readonly max: Vec3 },
  tol: number,
): boolean {
  return (
    a.min[0] <= b.max[0] + tol && a.max[0] + tol >= b.min[0]
    && a.min[1] <= b.max[1] + tol && a.max[1] + tol >= b.min[1]
    && a.min[2] <= b.max[2] + tol && a.max[2] + tol >= b.min[2]
  );
}

/** Collects the connected welded/touching solid component starting from seed bodies (#1570). */
function collectBondedMultiBodyComponent(
  bodies: readonly BodyResult[],
  seedBodyKeys: ReadonlySet<string>,
  contactTolMm = 1.5,
): BodyResult[] {
  const solidBodies = bodies.filter(b => b.mesh.indices.length > 0 && b.topology?.kind !== 'sheet');
  if (solidBodies.length <= 1) return solidBodies;
  const visited = new Set<string>();
  const queue: BodyResult[] = [];
  for (const b of solidBodies) {
    if (seedBodyKeys.has(b.key)) {
      visited.add(b.key);
      queue.push(b);
    }
  }
  if (!queue.length) {
    visited.add(solidBodies[0].key);
    queue.push(solidBodies[0]);
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const cand of solidBodies) {
      if (visited.has(cand.key)) continue;
      if (boundsOverlapWithTolerance(cur.mesh.bounds, cand.mesh.bounds, contactTolMm)) {
        visited.add(cand.key);
        queue.push(cand);
      }
    }
  }
  return solidBodies.filter(b => visited.has(b.key));
}

function buildVoxelHexMeshFromDisplays(
  meshes: readonly DisplayMesh[],
  maxAxisDivisions: number,
  bcAnchorPoints?: readonly Vec3[],
): VoxelFeaGrid | null {
  if (!meshes.length) return null;
  const bMin: Vec3 = [Infinity, Infinity, Infinity];
  const bMax: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) {
    for (let k = 0; k < 3; k++) {
      if (mesh.bounds.min[k] < bMin[k]) bMin[k] = mesh.bounds.min[k];
      if (mesh.bounds.max[k] > bMax[k]) bMax[k] = mesh.bounds.max[k];
    }
  }
  const sx = Math.max(1e-3, bMax[0] - bMin[0]);
  const sy = Math.max(1e-3, bMax[1] - bMin[1]);
  const sz = Math.max(1e-3, bMax[2] - bMin[2]);
  const maxSpan = Math.max(sx, sy, sz);
  const clampedMax = Math.max(4, Math.min(20, Math.round(maxAxisDivisions)));
  let nx = Math.max(2, Math.min(clampedMax, Math.round((sx / maxSpan) * clampedMax)));
  let ny = Math.max(2, Math.min(clampedMax, Math.round((sy / maxSpan) * clampedMax)));
  let nz = Math.max(2, Math.min(clampedMax, Math.round((sz / maxSpan) * clampedMax)));
  const maxElementsBudget = Math.max(
    128,
    clampedMax * clampedMax * Math.max(3, Math.round(clampedMax * 0.6)),
  );
  if (nx < 3 && (nx + 1) * ny * nz <= maxElementsBudget) nx = 3;
  if (ny < 3 && nx * (ny + 1) * nz <= maxElementsBudget) ny = 3;
  if (nz < 3 && nx * ny * (nz + 1) <= maxElementsBudget) nz = 3;

  const dx = sx / nx;
  const dy = sy / ny;
  const dz = sz / nz;
  const bvhs = meshes.map(mesh => triangleBvh(mesh.positions, mesh.indices));

  const cellCount = nx * ny * nz;
  const active = new Uint8Array(cellCount);
  const cellIdx = (ix: number, iy: number, iz: number) => (iz * ny + iy) * nx + ix;
  let activeCount = 0;

  for (let iz = 0; iz < nz; iz++) {
    const cz = bMin[2] + (iz + 0.5) * dz;
    for (let iy = 0; iy < ny; iy++) {
      const cy = bMin[1] + (iy + 0.5) * dy;
      for (let ix = 0; ix < nx; ix++) {
        const cx = bMin[0] + (ix + 0.5) * dx;
        let inside = false;
        for (let s = 0; s < VOXEL_SUB_OFFSETS.length && !inside; s++) {
          const [ox, oy, oz] = VOXEL_SUB_OFFSETS[s];
          const px = cx + ox * dx, py = cy + oy * dy, pz = cz + oz * dz;
          for (let bi = 0; bi < bvhs.length; bi++) {
            const mb = meshes[bi].bounds;
            if (px < mb.min[0] - 1e-4 || px > mb.max[0] + 1e-4 || py < mb.min[1] - 1e-4 || py > mb.max[1] + 1e-4 || pz < mb.min[2] - 1e-4 || pz > mb.max[2] + 1e-4) {
              continue;
            }
            if (isPointInsideClosedMesh(bvhs[bi], px, py, pz)) {
              inside = true;
              break;
            }
          }
        }
        if (inside) {
          active[cellIdx(ix, iy, iz)] = 1;
          activeCount++;
        }
      }
    }
  }

  // Fallback for open/thin shells where center ray parity missed: fill full bounding grid.
  if (activeCount < 2) {
    active.fill(1);
    activeCount = cellCount;
  } else {
    // Keep only a single 6-connected solid voxel component so the stiffness matrix is non-singular.
    // When multiple disconnected islands exist (e.g. a circular pattern body), prefer the component
    // that actually touches the boundary-condition anchor faces rather than an unloaded island.
    const visited = new Uint8Array(cellCount);
    let bestComp: number[] = [];
    let bestCompScore = -Infinity;
    const queue = new Int32Array(cellCount);
    const anchorRadius2 = Math.pow(Math.hypot(dx, dy, dz) * 1.35, 2);
    for (let start = 0; start < cellCount; start++) {
      if (!active[start] || visited[start]) continue;
      let head = 0, tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      const comp: number[] = [];
      while (head < tail) {
        const cur = queue[head++];
        comp.push(cur);
        const ix = cur % nx;
        const iy = Math.floor(cur / nx) % ny;
        const iz = Math.floor(cur / (nx * ny));
        const neighbors = [
          ix > 0 ? cur - 1 : -1,
          ix + 1 < nx ? cur + 1 : -1,
          iy > 0 ? cur - nx : -1,
          iy + 1 < ny ? cur + nx : -1,
          iz > 0 ? cur - nx * ny : -1,
          iz + 1 < nz ? cur + nx * ny : -1,
        ];
        for (const nb of neighbors) {
          if (nb >= 0 && active[nb] && !visited[nb]) {
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }
      let matchedAnchors = 0;
      if (bcAnchorPoints && bcAnchorPoints.length > 0) {
        for (const [ax, ay, az] of bcAnchorPoints) {
          let hit = false;
          for (let ci = 0; ci < comp.length; ci++) {
            const c = comp[ci];
            const ix = c % nx;
            const iy = Math.floor(c / nx) % ny;
            const iz = Math.floor(c / (nx * ny));
            const cx = bMin[0] + (ix + 0.5) * dx;
            const cy = bMin[1] + (iy + 0.5) * dy;
            const cz = bMin[2] + (iz + 0.5) * dz;
            const d2 = (cx - ax) ** 2 + (cy - ay) ** 2 + (cz - az) ** 2;
            if (d2 <= anchorRadius2) {
              hit = true;
              break;
            }
          }
          if (hit) matchedAnchors++;
        }
      }
      const compScore = matchedAnchors * 1_000_000 + comp.length;
      if (compScore > bestCompScore) {
        bestCompScore = compScore;
        bestComp = comp;
      }
    }
    active.fill(0);
    for (const c of bestComp) active[c] = 1;
    activeCount = bestComp.length;
  }

  const vx = nx + 1, vy = ny + 1, vz = nz + 1;
  const gridToNode = new Int32Array(vx * vy * vz).fill(-1);
  const gIdx = (ix: number, iy: number, iz: number) => (iz * vy + iy) * vx + ix;
  const nodeCoords: number[] = [];
  const elements = new Uint32Array(activeCount * 8);

  const ensureNode = (ix: number, iy: number, iz: number): number => {
    const g = gIdx(ix, iy, iz);
    let ni = gridToNode[g];
    if (ni < 0) {
      ni = nodeCoords.length / 3;
      gridToNode[g] = ni;
      nodeCoords.push(bMin[0] + ix * dx, bMin[1] + iy * dy, bMin[2] + iz * dz);
    }
    return ni;
  };

  let e = 0;
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        if (!active[cellIdx(ix, iy, iz)]) continue;
        const off = e * 8;
        elements[off] = ensureNode(ix, iy, iz);
        elements[off + 1] = ensureNode(ix + 1, iy, iz);
        elements[off + 2] = ensureNode(ix + 1, iy + 1, iz);
        elements[off + 3] = ensureNode(ix, iy + 1, iz);
        elements[off + 4] = ensureNode(ix, iy, iz + 1);
        elements[off + 5] = ensureNode(ix + 1, iy, iz + 1);
        elements[off + 6] = ensureNode(ix + 1, iy + 1, iz + 1);
        elements[off + 7] = ensureNode(ix, iy + 1, iz + 1);
        e++;
      }
    }
  }

  return {
    mesh: {
      elementKind: 'hex8',
      nodes: Float64Array.from(nodeCoords),
      elements,
      nodeCount: nodeCoords.length / 3,
      elementCount: e,
    },
    nx, ny, nz,
    min: [...bMin] as Vec3,
    max: [...bMax] as Vec3,
    dx, dy, dz,
    gridToNode,
  };
}

interface SelectFeaNodesOptions {
  readonly excludeNode?: (ni: number) => boolean;
  readonly maxFallbackDistMm?: number;
}

/** Collects active FEA mesh nodes touching the triangles of a specific DisplayFace. */
function selectFeaNodesForFace(
  grid: VoxelFeaGrid,
  display: DisplayMesh,
  faceIndex: number,
  options?: SelectFeaNodesOptions,
): number[] {
  const faceTris: number[] = [];
  const triCount = display.indices.length / 3;
  for (let t = 0; t < triCount; t++) {
    const v0 = display.indices[t * 3];
    if (Math.round(display.faceOfVertex[v0]) === faceIndex) faceTris.push(t);
  }
  if (!faceTris.length) return [];

  const pos = display.positions;
  const idx = display.indices;
  let maxNormalProjStep = 0;
  for (let k = 0; k < faceTris.length; k++) {
    const t = faceTris[k];
    const ia = idx[t * 3] * 3;
    const ib = idx[t * 3 + 1] * 3;
    const ic = idx[t * 3 + 2] * 3;
    const abx = pos[ib] - pos[ia], aby = pos[ib + 1] - pos[ia + 1], abz = pos[ib + 2] - pos[ia + 2];
    const acx = pos[ic] - pos[ia], acy = pos[ic + 1] - pos[ia + 1], acz = pos[ic + 2] - pos[ia + 2];
    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;
    const len = Math.hypot(cx, cy, cz);
    if (len > 1e-12) {
      const projStep = (Math.abs(cx) * grid.dx + Math.abs(cy) * grid.dy + Math.abs(cz) * grid.dz) / len;
      if (projStep > maxNormalProjStep) maxNormalProjStep = projStep;
    }
  }
  const effectiveStep = maxNormalProjStep > 1e-9
    ? maxNormalProjStep
    : Math.min(grid.dx, grid.dy, grid.dz);
  // Projecting voxel brick size `(dx, dy, dz)` onto the face's triangle normals keeps capture radius
  // `< 0.75 * dz` on horizontal thin plates (never stealing opposite-face nodes across thin Z thickness!)
  // while naturally scaling to `~0.75 * cellDiag` on 45° diagonal or curved staircase boundaries.
  const tol2 = Math.pow(effectiveStep * 0.75, 2);
  const excludeNode = options?.excludeNode;
  const maxFallbackD2 =
    options?.maxFallbackDistMm !== undefined
      ? options.maxFallbackDistMm * options.maxFallbackDistMm
      : Infinity;

  const nodes = grid.mesh.nodes;
  const picked: number[] = [];
  const ranked: { ni: number; d2: number }[] = [];
  let closestNode = -1;
  let closestD2 = Infinity;

  for (let ni = 0; ni < grid.mesh.nodeCount; ni++) {
    if (excludeNode?.(ni)) continue;
    const x = nodes[ni * 3], y = nodes[ni * 3 + 1], z = nodes[ni * 3 + 2];
    let minD2 = Infinity;
    for (let k = 0; k < faceTris.length; k++) {
      const d2 = pointTriangleDistance2(pos, idx, faceTris[k], x, y, z);
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 < closestD2) {
      closestD2 = minD2;
      closestNode = ni;
    }
    if (minD2 <= tol2) picked.push(ni);
    if (minD2 <= maxFallbackD2) {
      ranked.push({ ni, d2: minD2 });
    }
  }

  if (picked.length < 3 && closestNode >= 0 && ranked.length > 0) {
    // Ensure at least 3 non-collinear nodes on thin/small faces (or narrow gear tooth tips)
    // within `maxFallbackDistMm` so rigid-body modes and staircase gaps are handled cleanly.
    ranked.sort((a, b) => a.d2 - b.d2);
    return ranked.slice(0, Math.min(4, ranked.length)).map(r => r.ni);
  }
  return picked;
}

/** Subdivides coarse display triangles so planar CAD faces render smooth FEA stress gradients. */
function buildRefinedDisplayMesh(mesh: DisplayMesh, targetEdgeMM: number): AnalysisTriangleMesh {
  const pos: number[] = [];
  const nrm: number[] = [];
  const faces: number[] = [];
  const indices: number[] = [];
  const maxEdge2 = targetEdgeMM * targetEdgeMM;
  const maxTris = 8_000;

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    nx: number, ny: number, nz: number,
    faceId: number,
    depth: number,
  ) => {
    const ab2 = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2;
    const bc2 = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2;
    const ca2 = (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2;
    if (depth < 4 && Math.max(ab2, bc2, ca2) > maxEdge2 && indices.length / 3 < maxTris) {
      const mabx = 0.5 * (ax + bx), maby = 0.5 * (ay + by), mabz = 0.5 * (az + bz);
      const mbcx = 0.5 * (bx + cx), mbcy = 0.5 * (by + cy), mbcz = 0.5 * (bz + cz);
      const mcax = 0.5 * (cx + ax), mcay = 0.5 * (cy + ay), mcaz = 0.5 * (cz + az);
      pushTri(ax, ay, az, mabx, maby, mabz, mcax, mcay, mcaz, nx, ny, nz, faceId, depth + 1);
      pushTri(mabx, maby, mabz, bx, by, bz, mbcx, mbcy, mbcz, nx, ny, nz, faceId, depth + 1);
      pushTri(mcax, mcay, mcaz, mbcx, mbcy, mbcz, cx, cy, cz, nx, ny, nz, faceId, depth + 1);
      pushTri(mabx, maby, mabz, mbcx, mbcy, mbcz, mcax, mcay, mcaz, nx, ny, nz, faceId, depth + 1);
      return;
    }
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    indices.push(base, base + 1, base + 2);
    faces.push(faceId);
  };

  const triCount = mesh.indices.length / 3;
  for (let t = 0; t < triCount; t++) {
    const ia = mesh.indices[t * 3], ib = mesh.indices[t * 3 + 1], ic = mesh.indices[t * 3 + 2];
    const ax = mesh.positions[ia * 3], ay = mesh.positions[ia * 3 + 1], az = mesh.positions[ia * 3 + 2];
    const bx = mesh.positions[ib * 3], by = mesh.positions[ib * 3 + 1], bz = mesh.positions[ib * 3 + 2];
    const cx = mesh.positions[ic * 3], cy = mesh.positions[ic * 3 + 1], cz = mesh.positions[ic * 3 + 2];
    const nx = mesh.normals[ia * 3], ny = mesh.normals[ia * 3 + 1], nz = mesh.normals[ia * 3 + 2];
    const faceId = Math.round(mesh.faceOfVertex[ia]);
    pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, faceId, 0);
  }

  return {
    positions: Float32Array.from(pos),
    normals: Float32Array.from(nrm),
    indices: Uint32Array.from(indices),
    faces: Uint32Array.from(faces),
  };
}

function sampleNodalFieldTrilinear(
  grid: VoxelFeaGrid,
  nodalField: Float64Array,
  x: number,
  y: number,
  z: number,
): number {
  const ux = Math.max(0, Math.min(grid.nx - 1e-6, (x - grid.min[0]) / grid.dx));
  const uy = Math.max(0, Math.min(grid.ny - 1e-6, (y - grid.min[1]) / grid.dy));
  const uz = Math.max(0, Math.min(grid.nz - 1e-6, (z - grid.min[2]) / grid.dz));
  const ix = Math.floor(ux), iy = Math.floor(uy), iz = Math.floor(uz);
  const tx = ux - ix, ty = uy - iy, tz = uz - iz;
  const vx = grid.nx + 1, vy = grid.ny + 1;
  const gIdx = (gx: number, gy: number, gz: number) => (gz * vy + gy) * vx + gx;

  let sum = 0;
  let wSum = 0;
  for (let dz = 0; dz <= 1; dz++) {
    const wz = dz ? tz : 1 - tz;
    for (let dy = 0; dy <= 1; dy++) {
      const wy = dy ? ty : 1 - ty;
      for (let dx = 0; dx <= 1; dx++) {
        const wx = dx ? tx : 1 - tx;
        const ni = grid.gridToNode[gIdx(ix + dx, iy + dy, iz + dz)];
        if (ni >= 0) {
          const w = wx * wy * wz;
          sum += nodalField[ni] * w;
          wSum += w;
        }
      }
    }
  }
  if (wSum > 1e-9) return sum / wSum;
  // Nearest active FEA node fallback for surface points right outside a voxel corner.
  let bestVal = 0;
  let bestD2 = Infinity;
  const nodes = grid.mesh.nodes;
  for (let ni = 0; ni < grid.mesh.nodeCount; ni++) {
    const dx = nodes[ni * 3] - x;
    const dy = nodes[ni * 3 + 1] - y;
    const dz = nodes[ni * 3 + 2] - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestVal = nodalField[ni];
    }
  }
  return bestVal;
}

export function buildSimulationScalarMap(
  bodyKey: string,
  refined: AnalysisTriangleMesh,
  grid: VoxelFeaGrid,
  fea: FeaSolveResult,
  material: FeaMaterialSpec,
  field: SimulationDisplayField,
  targetSf: number,
): ScalarMap {
  const triCount = refined.indices.length / 3;
  const values = new Float32Array(triCount);
  const nodalSource = field === 'displacement' ? fea.displacementMagnitudesMM : fea.nodalVonMisesMPa;

  let maxVal = 0;
  for (let t = 0; t < triCount; t++) {
    const ia = refined.indices[t * 3], ib = refined.indices[t * 3 + 1], ic = refined.indices[t * 3 + 2];
    const cx = (refined.positions[ia * 3] + refined.positions[ib * 3] + refined.positions[ic * 3]) / 3;
    const cy = (refined.positions[ia * 3 + 1] + refined.positions[ib * 3 + 1] + refined.positions[ic * 3 + 1]) / 3;
    const cz = (refined.positions[ia * 3 + 2] + refined.positions[ib * 3 + 2] + refined.positions[ic * 3 + 2]) / 3;
    const raw = sampleNodalFieldTrilinear(grid, nodalSource, cx, cy, cz);
    if (field === 'safetyFactor') {
      const sf = raw > 1e-6 ? Math.min(10, material.yieldStrengthMPa / raw) : 10;
      values[t] = sf;
    } else {
      values[t] = raw;
      if (raw > maxVal) maxVal = raw;
    }
  }

  if (field === 'safetyFactor') {
    const hi = Math.max(4, Math.min(10, targetSf * 3));
    const eps = 1e-4;
    return {
      body: bodyKey,
      per: 'triangle',
      values,
      mesh: refined,
      unit: 'SF',
      range: [0, hi],
      thresholds: [
        { value: 1.0, label: 'yield (SF 1.0)' },
        { value: targetSf, label: `target (SF ${targetSf.toFixed(1)})` },
      ],
      legend: {
        title: 'Safety Factor (Yield / Von Mises)',
        stops: [
          [0, '#b91c1c'],
          [Math.min(1.0, targetSf), '#ef4444'],
          [Math.min(targetSf, hi - eps), '#f59e0b'],
          [Math.min(targetSf + eps, hi), '#22c55e'],
          [hi, '#0ea5e9'],
        ],
      },
      below: '#b91c1c',
      above: '#0ea5e9',
      missing: '#64748b',
    };
  }

  const solverPeak = field === 'displacement' ? fea.maxDisplacementMM : fea.maxVonMisesMPa;
  const hi = Math.max(field === 'displacement' ? 1e-4 : 1e-2, maxVal, Number.isFinite(solverPeak) ? solverPeak : 0);
  const stops: [number, string][] = [
    [0, '#1d4ed8'],
    [hi * 0.25, '#06b6d4'],
    [hi * 0.5, '#22c55e'],
    [hi * 0.75, '#facc15'],
    [hi, '#dc2626'],
  ];

  if (field === 'displacement') {
    return {
      body: bodyKey,
      per: 'triangle',
      values,
      mesh: refined,
      unit: 'mm',
      range: [0, hi],
      thresholds: [{ value: fea.maxDisplacementMM, label: `max (${fea.maxDisplacementMM.toFixed(4)} mm)` }],
      legend: { title: 'Total Displacement Magnitude', stops },
      above: '#dc2626',
      missing: '#64748b',
    };
  }

  return {
    body: bodyKey,
    per: 'triangle',
    values,
    mesh: refined,
    unit: 'MPa',
    range: [0, hi],
    thresholds: material.yieldStrengthMPa <= hi
      ? [{ value: material.yieldStrengthMPa, label: `yield (${material.yieldStrengthMPa} MPa)` }]
      : [{ value: Math.min(hi, fea.maxVonMisesMPa), label: `peak (${fea.maxVonMisesMPa.toFixed(1)} MPa)` }],
    legend: { title: `Von Mises Stress · ${material.name}`, stops },
    above: '#991b1b',
    missing: '#64748b',
  };
}

/**
 * Solves a persisted `SimulationStudyDoc` directly on the user's live B-Rep `BodyResult[]`
 * and produces a smooth 3D WebGPU `ScalarMap[]` ready for `Viewport` + `MapLegend`.
 */
export function solveStudioSimulation(
  bodies: readonly BodyResult[],
  study: SimulationStudyDoc,
): StudioSimulationOutcome {
  if (!bodies.length) return ERR_NO_SOLID_BODY;
  if (!study.fixedFaces.length) return ERR_NO_FIXED_SUPPORT;
  if (!study.loads.length && !study.gravity) return ERR_NO_LOAD_OR_GRAVITY;
  if (study.loads.some(l => !Number.isFinite(l.magnitudeN) || l.magnitudeN <= 0)) {
    return ERR_INVALID_LOAD_MAGNITUDE;
  }

  const resolvedFixedEntries: { target: SimulationFaceTarget; body: BodyResult; face: DisplayFace }[] = [];
  for (const rawTarget of study.fixedFaces) {
    const resolved = resolveSimulationTargetAcrossBodies(bodies, rawTarget);
    if (resolved) {
      resolvedFixedEntries.push({ target: rawTarget, body: resolved.body, face: resolved.face });
    }
  }
  const resolvedLoadEntries: { load: SimulationForceLoad; body: BodyResult; face: DisplayFace }[] = [];
  for (const load of study.loads) {
    const resolved = resolveSimulationTargetAcrossBodies(bodies, load.target);
    if (resolved) {
      resolvedLoadEntries.push({ load, body: resolved.body, face: resolved.face });
    }
  }
  if (!resolvedFixedEntries.length && !resolvedLoadEntries.length) {
    return ERR_STALE_BOUNDARY_CONDITIONS;
  }
  if (!resolvedFixedEntries.length) {
    return ERR_STALE_BOUNDARY_CONDITIONS;
  }
  if (study.loads.length > 0 && !resolvedLoadEntries.length && !study.gravity) {
    return ERR_STALE_BOUNDARY_CONDITIONS;
  }

  const primaryBody = resolvedFixedEntries[0].body;
  const fixedBodyKeys = new Set(resolvedFixedEntries.map(e => e.body.key));
  const loadBodyKeys = new Set(resolvedLoadEntries.map(e => e.body.key));
  const allReferencedKeys = new Set([...fixedBodyKeys, ...loadBodyKeys]);
  const multiBodyReferenced = allReferencedKeys.size > 1;
  const bondedBodies = multiBodyReferenced
    ? collectBondedMultiBodyComponent(bodies, fixedBodyKeys)
    : [primaryBody];
  const bondedKeySet = new Set(bondedBodies.map(b => b.key));
  if (multiBodyReferenced && [...loadBodyKeys].some(k => !bondedKeySet.has(k))) {
    return ERR_DISCONNECTED_BODIES;
  }
  const body = primaryBody;
  if (!body || !body.mesh.indices.length) return ERR_NO_CLOSED_MESH;

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const material = FEA_MATERIALS[study.material];
  const bcAnchors: Vec3[] = [
    ...resolvedFixedEntries.map(e => e.face.centroid),
    ...resolvedLoadEntries.map(e => e.face.centroid),
  ];
  const grid = buildVoxelHexMeshFromDisplays(
    bondedBodies.map(b => b.mesh),
    study.meshDivisions ?? 10,
    bcAnchors,
  );
  if (!grid || grid.mesh.elementCount < 1) return ERR_HEX8_MESH_FAILED;

  const rigidFixedFaceKeys = new Set<string>();
  const nodeLockMap = new Map<number, { fixX: boolean; fixY: boolean; fixZ: boolean }>();
  const resolvedFixed: { target: SimulationFaceTarget; face: DisplayFace }[] = [];
  for (const { target: rawTarget, body: targetBody, face } of resolvedFixedEntries) {
    if (!bondedKeySet.has(targetBody.key)) continue;
    const target = rawTarget as SimulationFaceTargetWithConstraint;
    resolvedFixed.push({ target, face });
    const kind = target.constraintKind ?? 'fixed';
    if (kind === 'fixed' || kind === 'pin') {
      rigidFixedFaceKeys.add(`${targetBody.key}:${face.index}`);
    }
    const normalAxis = target.normalAxis ?? dominantAxisFromNormal(face.normal ?? target.normal);
    const locks = resolveConstraintAxisLocks({ kind, normalAxis });
    for (const ni of selectFeaNodesForFace(grid, targetBody.mesh, face.index)) {
      const prev = nodeLockMap.get(ni);
      if (prev) {
        prev.fixX = prev.fixX || locks.fixX;
        prev.fixY = prev.fixY || locks.fixY;
        prev.fixZ = prev.fixZ || locks.fixZ;
      } else {
        nodeLockMap.set(ni, { fixX: locks.fixX, fixY: locks.fixY, fixZ: locks.fixZ });
      }
    }
  }
  if (nodeLockMap.size < 3) return ERR_INSUFFICIENT_FIXED_NODES;

  let constrainedDofCount = 0;
  const constraints: FeaFixedConstraint[] = [];
  for (const [nodeIndex, locks] of nodeLockMap.entries()) {
    if (locks.fixX) constrainedDofCount++;
    if (locks.fixY) constrainedDofCount++;
    if (locks.fixZ) constrainedDofCount++;
    constraints.push({
      nodeIndex,
      fixX: locks.fixX,
      fixY: locks.fixY,
      fixZ: locks.fixZ,
    });
  }

  const isRigidlyFixedNode = (ni: number): boolean => {
    const lock = nodeLockMap.get(ni);
    if (!lock) return false;
    // Exclude nodes that are rigidly fixed in all 3 axes; roller nodes remain free tangentially (#1510).
    return lock.fixX && lock.fixY && lock.fixZ;
  };
  const maxLoadFallbackDistMm = Math.hypot(grid.dx, grid.dy, grid.dz) * 1.35;

  const loads: FeaNodalLoad[] = [];
  const resolvedLoads: { load: SimulationForceLoad; face: DisplayFace; vectorN: Vec3 }[] = [];
  let loadedNodeCount = 0;
  for (const { load, body: targetBody, face } of resolvedLoadEntries) {
    if (!bondedKeySet.has(targetBody.key)) continue;
    const dir = loadDirectionVector(load.direction, face.normal);
    const totalVec: Vec3 = [dir[0] * load.magnitudeN, dir[1] * load.magnitudeN, dir[2] * load.magnitudeN];
    resolvedLoads.push({ load, face, vectorN: totalVec });
    if (rigidFixedFaceKeys.has(`${targetBody.key}:${face.index}`)) {
      continue;
    }
    const faceNodes = selectFeaNodesForFace(grid, targetBody.mesh, face.index, {
      excludeNode: isRigidlyFixedNode,
      maxFallbackDistMm: maxLoadFallbackDistMm,
    });
    if (!faceNodes.length) continue;
    loadedNodeCount += faceNodes.length;
    const perNode: Vec3 = [totalVec[0] / faceNodes.length, totalVec[1] / faceNodes.length, totalVec[2] / faceNodes.length];
    for (const nodeIndex of faceNodes) loads.push({ nodeIndex, forceN: perNode });
  }

  if (!loads.length && !study.gravity) {
    return multiBodyReferenced ? ERR_DISCONNECTED_BODIES : ERR_NO_FREE_LOAD_NODES;
  }

  let fea: FeaSolveResult;
  try {
    fea = solveStructuralFea3D({
      mesh: grid.mesh,
      material,
      constraints,
      loads,
      gravityMPerS2: study.gravity ? GRAVITY_Z_M_PER_S2 : undefined,
      formulation: 'sri',
      tolerance: 1e-6,
      maxIterations: 2500,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isRigidBody = /rigid[- ]?body|insufficient|singular|rank|unconstrained/i.test(msg);
    return {
      ok: false,
      message: msg,
      ...(isRigidBody ? { errorKey: 'simulate.error.rigidBodyInsufficient' as const } : {}),
    };
  }

  const diag = Math.hypot(grid.max[0] - grid.min[0], grid.max[1] - grid.min[1], grid.max[2] - grid.min[2]);
  const targetSafetyFactor = study.targetSafetyFactor ?? 2.0;
  const displayField = study.displayField ?? 'vonMises';
  const dispX = new Float64Array(grid.mesh.nodeCount);
  const dispY = new Float64Array(grid.mesh.nodeCount);
  const dispZ = new Float64Array(grid.mesh.nodeCount);
  for (let ni = 0; ni < grid.mesh.nodeCount; ni++) {
    dispX[ni] = fea.displacementsMM[ni * 3];
    dispY[ni] = fea.displacementsMM[ni * 3 + 1];
    dispZ[ni] = fea.displacementsMM[ni * 3 + 2];
  }
  const scalarMaps: ScalarMap[] = [];
  const scalarMapsByField: Record<SimulationDisplayField, ScalarMap[]> = {
    vonMises: [],
    safetyFactor: [],
    displacement: [],
  };
  const refinedDisplacementsByBody: Record<string, Float32Array> = {};
  let primaryRefinedDisplacements: Float32Array | undefined;
  const maxEdgeLen = Math.max(1.5, diag / 14);
  for (const b of bondedBodies) {
    const refined = buildRefinedDisplayMesh(b.mesh, maxEdgeLen);
    const vmMap = buildSimulationScalarMap(b.key, refined, grid, fea, material, 'vonMises', targetSafetyFactor);
    const sfMap = buildSimulationScalarMap(b.key, refined, grid, fea, material, 'safetyFactor', targetSafetyFactor);
    const dispMap = buildSimulationScalarMap(b.key, refined, grid, fea, material, 'displacement', targetSafetyFactor);
    scalarMapsByField.vonMises.push(vmMap);
    scalarMapsByField.safetyFactor.push(sfMap);
    scalarMapsByField.displacement.push(dispMap);
    scalarMaps.push(displayField === 'displacement' ? dispMap : displayField === 'safetyFactor' ? sfMap : vmMap);
    const vertCount = refined.positions.length / 3;
    const bodyDisp = new Float32Array(refined.positions.length);
    for (let vi = 0; vi < vertCount; vi++) {
      const vx = refined.positions[vi * 3];
      const vy = refined.positions[vi * 3 + 1];
      const vz = refined.positions[vi * 3 + 2];
      bodyDisp[vi * 3] = sampleNodalFieldTrilinear(grid, dispX, vx, vy, vz);
      bodyDisp[vi * 3 + 1] = sampleNodalFieldTrilinear(grid, dispY, vx, vy, vz);
      bodyDisp[vi * 3 + 2] = sampleNodalFieldTrilinear(grid, dispZ, vx, vy, vz);
    }
    refinedDisplacementsByBody[b.key] = bodyDisp;
    if (!primaryRefinedDisplacements) primaryRefinedDisplacements = bodyDisp;
  }
  const refinedDisplacements = primaryRefinedDisplacements;

  const largeDeformationRatio = diag > 1e-6 ? fea.maxDisplacementMM / diag : 0;
  const largeDeformationWarning = Number.isFinite(largeDeformationRatio) && largeDeformationRatio > 0.05;

  const rx = fea.totalAppliedForceN[0] + fea.totalReactionForceN[0];
  const ry = fea.totalAppliedForceN[1] + fea.totalReactionForceN[1];
  const rz = fea.totalAppliedForceN[2] + fea.totalReactionForceN[2];
  const reactionBalanceErrN = Number(Math.hypot(rx, ry, rz).toFixed(3));
  const solveTimeMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1));

  const meshDivs = study.meshDivisions ?? 10;
  const meshTier: MeshRefinementTier = meshDivs <= 8 ? 'coarse' : meshDivs <= 10 ? 'medium' : 'fine';
  const minCell = Math.min(grid.dx, grid.dy, grid.dz);
  const maxCell = Math.max(grid.dx, grid.dy, grid.dz, 1e-9);
  const minAspectRatio = minCell / maxCell;
  const nodeSamples: FeaNodeSample[] = [];
  for (let ni = 0; ni < grid.mesh.nodeCount; ni++) {
    const vm = fea.nodalVonMisesMPa[ni];
    const sf = vm > 1e-6 ? material.yieldStrengthMPa / vm : Number.POSITIVE_INFINITY;
    nodeSamples.push({
      nodeId: ni,
      position: [grid.mesh.nodes[ni * 3], grid.mesh.nodes[ni * 3 + 1], grid.mesh.nodes[ni * 3 + 2]],
      displacement: [fea.displacementsMM[ni * 3], fea.displacementsMM[ni * 3 + 1], fea.displacementsMM[ni * 3 + 2]],
      vonMisesMpa: vm,
      safetyFactor: sf,
    });
  }

  return {
    ok: true,
    bodyKey: body.key,
    material,
    elementCount: grid.mesh.elementCount,
    nodeCount: grid.mesh.nodeCount,
    solveTimeMs,
    fea,
    reactionBalanceErrN,
    targetSafetyFactor,
    passesTargetSf: fea.minSafetyFactor >= targetSafetyFactor,
    fixedNodeCount: nodeLockMap.size,
    constrainedDofCount,
    loadedNodeCount,
    partCharacteristicLengthMm: diag,
    largeDeformationRatio,
    largeDeformationWarning,
    meshTier,
    minAspectRatio,
    nodeSamples,
    refinedDisplacements,
    refinedDisplacementsByBody,
    bondedBodyKeys: bondedBodies.map(b => b.key),
    scalarMaps,
    scalarMapsByField,
    resolvedFaces: { fixed: resolvedFixed, loads: resolvedLoads },
  };
}

/**
 * Produces deformed + custom-legend-remapped `ScalarMap[]` for live 3D CPU & WebGPU viewport display (#1511).
 * When `deformScale > 0`, displaces each refined mesh vertex by `u * deformScale` and recomputes triangle normals.
 */
export function applyFeaDeformationAndLegend(
  outcome: StudioSimulationResult,
  deformScale: number,
  customLegendRange?: { readonly min: number; readonly max: number } | null,
): ScalarMap[] {
  const safeScale = Number.isFinite(deformScale) && deformScale >= 0 && deformScale <= 10_000 ? deformScale : 0;
  const hasCustomRange = Boolean(
    customLegendRange
    && Number.isFinite(customLegendRange.min)
    && Number.isFinite(customLegendRange.max)
    && customLegendRange.min < customLegendRange.max,
  );
  if (safeScale === 0 && !hasCustomRange) return outcome.scalarMaps;

  return outcome.scalarMaps.map(map => {
    let nextMesh = map.mesh;
    const bodyDisp = outcome.refinedDisplacementsByBody?.[map.body] ?? outcome.refinedDisplacements;
    if (safeScale > 0 && map.mesh && bodyDisp && bodyDisp.length === map.mesh.positions.length) {
      const basePos = map.mesh.positions;
      const disp = bodyDisp;
      const nextPos = new Float32Array(basePos.length);
      for (let i = 0; i < basePos.length; i++) {
        nextPos[i] = basePos[i] + disp[i] * safeScale;
      }
      const nextNrm = new Float32Array(map.mesh.normals.length);
      const idx = map.mesh.indices;
      for (let t = 0; t + 2 < idx.length; t += 3) {
        const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
        const ax = nextPos[i1] - nextPos[i0], ay = nextPos[i1 + 1] - nextPos[i0 + 1], az = nextPos[i1 + 2] - nextPos[i0 + 2];
        const bx = nextPos[i2] - nextPos[i0], by = nextPos[i2 + 1] - nextPos[i0 + 1], bz = nextPos[i2 + 2] - nextPos[i0 + 2];
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        const len = Math.hypot(nx, ny, nz);
        const ux = len > 1e-12 ? nx / len : map.mesh.normals[i0];
        const uy = len > 1e-12 ? ny / len : map.mesh.normals[i0 + 1];
        const uz = len > 1e-12 ? nz / len : map.mesh.normals[i0 + 2];
        nextNrm[i0] = ux; nextNrm[i0 + 1] = uy; nextNrm[i0 + 2] = uz;
        nextNrm[i1] = ux; nextNrm[i1 + 1] = uy; nextNrm[i1 + 2] = uz;
        nextNrm[i2] = ux; nextNrm[i2 + 1] = uy; nextNrm[i2 + 2] = uz;
      }
      nextMesh = {
        ...map.mesh,
        positions: nextPos,
        normals: nextNrm,
      };
    }

    let nextRange = map.range;
    let nextStops = map.legend.stops;
    if (hasCustomRange && customLegendRange) {
      const lo = customLegendRange.min;
      const hi = customLegendRange.max;
      nextRange = [lo, hi];
      const oldStops = map.legend.stops;
      if (oldStops.length >= 2) {
        const denom = Math.max(1, oldStops.length - 1);
        nextStops = oldStops.map(([, color], i) => [lo + ((hi - lo) * i) / denom, color] as [number, string]);
      }
    }

    return {
      ...map,
      ...(nextMesh ? { mesh: nextMesh } : {}),
      range: nextRange,
      legend: { ...map.legend, stops: nextStops },
    };
  });
}
