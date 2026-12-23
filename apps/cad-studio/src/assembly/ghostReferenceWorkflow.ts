/**
 * Replacement-part design workflow: pin imported STEP/mesh envelopes as locked ghost references,
 * protect them from accidental move/delete/mate mutations, exclude them from BOM/mass/export,
 * and evaluate live minimum clearance & interference against a configurable target (#1100).
 */
import { emptyDoc, withNode, type ModelNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';

export type GhostReferenceRole = 'ghost-reference';
export type GhostReferenceMutationAction = 'move' | 'delete' | 'mate';
export type ReferenceClearanceStatus = 'interference' | 'below-target' | 'ok';

export interface GhostReferenceMetadata {
  readonly role?: GhostReferenceRole;
  readonly locked?: boolean;
  readonly excludeFromBom?: boolean;
  readonly excludeFromExport?: boolean;
}

export type GhostReferenceInstance = PartInstance & GhostReferenceMetadata;

export interface GhostReferencePinSpec {
  readonly doc: StudioDoc;
  readonly id?: string;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly opacity?: number;
}

export type GhostReferencePinInput =
  | StudioDoc
  | ModelNode
  | readonly ModelNode[]
  | GhostReferencePinSpec;

export interface GhostReferencePinResult {
  readonly doc: StudioDoc;
  readonly instance: GhostReferenceInstance;
}

export type GhostReferenceGuardResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reasonKey: string };

export interface Aabb3 {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface MeshPositionsLike {
  readonly positions: ArrayLike<number>;
}

export interface BodyMeshLike {
  readonly mesh?: MeshPositionsLike | null;
}

export type ClearanceGeometryInput =
  | Aabb3
  | MeshPositionsLike
  | BodyMeshLike
  | readonly (Aabb3 | MeshPositionsLike | BodyMeshLike)[]
  | null
  | undefined;

export interface ReferenceClearanceResult {
  readonly minClearanceMm: number;
  readonly interferenceMm: number;
  readonly targetClearanceMm: number;
  readonly status: ReferenceClearanceStatus;
}

export const DEFAULT_GHOST_REFERENCE_OPACITY = 0.35;
export const DEFAULT_TARGET_CLEARANCE_MM = 0.5;

const GUARD_REASON_KEYS: Readonly<Record<GhostReferenceMutationAction, string>> = Object.freeze({
  move: 'ghostRef.guard.moveBlocked',
  delete: 'ghostRef.guard.deleteBlocked',
  mate: 'ghostRef.guard.mateBlocked',
});

/**
 * Returns `true` iff `inst` is pinned as a locked ghost reference (`ghost === true && locked === true`
 * or `role === 'ghost-reference'` while not explicitly unlocked).
 */
export function isLockedGhostReference(
  inst: Partial<GhostReferenceInstance> | null | undefined,
): boolean {
  if (!inst || typeof inst !== 'object') return false;
  if (inst.ghost === true && inst.locked === true) return true;
  if (inst.role === 'ghost-reference' && inst.locked !== false) return true;
  return false;
}

function isStudioDocLike(value: unknown): value is StudioDoc {
  return Boolean(
    value &&
    typeof value === 'object' &&
    Array.isArray((value as StudioDoc).nodes),
  );
}

function isPinSpec(value: unknown): value is GhostReferencePinSpec {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'doc' in value &&
    isStudioDocLike((value as GhostReferencePinSpec).doc),
  );
}

function normalizeImportedReferenceDoc(importedBodyOrSpec: GhostReferencePinInput): {
  readonly refDoc: StudioDoc;
  readonly id?: string;
  readonly position: [number, number, number];
  readonly rotation: [number, number, number];
  readonly opacity: number;
} {
  let refDoc: StudioDoc;
  let id: string | undefined;
  let position: [number, number, number] = [0, 0, 0];
  let rotation: [number, number, number] = [0, 0, 0];
  let opacity = DEFAULT_GHOST_REFERENCE_OPACITY;

  if (isPinSpec(importedBodyOrSpec)) {
    refDoc = importedBodyOrSpec.doc;
    id = importedBodyOrSpec.id;
    if (importedBodyOrSpec.position && importedBodyOrSpec.position.every(Number.isFinite)) {
      position = [
        importedBodyOrSpec.position[0],
        importedBodyOrSpec.position[1],
        importedBodyOrSpec.position[2],
      ];
    }
    if (importedBodyOrSpec.rotation && importedBodyOrSpec.rotation.every(Number.isFinite)) {
      rotation = [
        importedBodyOrSpec.rotation[0],
        importedBodyOrSpec.rotation[1],
        importedBodyOrSpec.rotation[2],
      ];
    }
    if (
      typeof importedBodyOrSpec.opacity === 'number' &&
      Number.isFinite(importedBodyOrSpec.opacity) &&
      importedBodyOrSpec.opacity > 0 &&
      importedBodyOrSpec.opacity <= 1
    ) {
      opacity = importedBodyOrSpec.opacity;
    }
  } else if (isStudioDocLike(importedBodyOrSpec)) {
    refDoc = importedBodyOrSpec;
  } else if (Array.isArray(importedBodyOrSpec)) {
    let acc = emptyDoc();
    for (const node of importedBodyOrSpec) {
      acc = withNode(acc, node);
    }
    refDoc = acc;
  } else {
    refDoc = withNode(emptyDoc(), importedBodyOrSpec as ModelNode);
  }

  return { refDoc, id, position, rotation, opacity };
}

function nextGhostReferenceId(existing: readonly PartInstance[], preferred?: string): string {
  const used = new Set(existing.map(inst => inst.id));
  const cleaned = preferred?.trim();
  if (cleaned && !used.has(cleaned)) return cleaned;
  let index = 1;
  while (used.has(`ghost-ref-${index}`)) {
    index++;
  }
  return `ghost-ref-${index}`;
}

/**
 * Inserts an imported STEP/mesh envelope into `doc.instances` as a locked ghost reference:
 * `ghost: true`, `locked: true`, `grounded: true`, `role: 'ghost-reference'`,
 * `excludeFromBom: true`, `excludeFromExport: true`.
 */
export function pinImportedAsGhostReference(
  doc: StudioDoc,
  importedBodyOrSpec: GhostReferencePinInput,
  name: string,
): GhostReferencePinResult {
  const existing = doc.instances ?? [];
  const normalized = normalizeImportedReferenceDoc(importedBodyOrSpec);
  const instanceId = nextGhostReferenceId(existing, normalized.id);
  const displayName = name.trim() || 'Ghost Reference';

  const instance: GhostReferenceInstance = {
    id: instanceId,
    name: displayName,
    doc: normalized.refDoc,
    position: normalized.position,
    rotation: normalized.rotation,
    ghost: true,
    grounded: true,
    opacity: normalized.opacity,
    role: 'ghost-reference',
    locked: true,
    excludeFromBom: true,
    excludeFromExport: true,
  };

  const nextDoc: StudioDoc = {
    ...doc,
    instances: [...existing, instance],
  };
  return { doc: nextDoc, instance };
}

/** Explicitly unpins a locked ghost reference so the user can edit, move, or delete it. */
export function unpinGhostReference(doc: StudioDoc, instanceId: string): StudioDoc {
  const instances = doc.instances;
  if (!instances || instances.length === 0) return doc;
  let changed = false;
  const nextInstances = instances.map(raw => {
    if (raw.id !== instanceId) return raw;
    const inst = raw as GhostReferenceInstance;
    if (!isLockedGhostReference(inst)) return raw;
    changed = true;
    const { role: _removedRole, ...rest } = inst;
    const next: GhostReferenceInstance = {
      ...rest,
      locked: false,
      ghost: false,
      grounded: false,
      excludeFromBom: false,
      excludeFromExport: false,
    };
    return next;
  });
  return changed ? { ...doc, instances: nextInstances } : doc;
}

/** Lists all top-level locked ghost reference instances in `doc`. */
export function listLockedGhostReferences(doc: StudioDoc): GhostReferenceInstance[] {
  const instances = doc.instances ?? [];
  return instances.filter(inst => isLockedGhostReference(inst as GhostReferenceInstance)) as GhostReferenceInstance[];
}

/**
 * Guards accidental `move`, `delete`, or `mate` mutations against locked ghost references.
 * Returns `{ allowed: false, reasonKey }` unless the user explicitly unpins the reference.
 */
export function guardGhostReferenceMutation(
  inst: Partial<GhostReferenceInstance> | null | undefined,
  action: GhostReferenceMutationAction,
): GhostReferenceGuardResult {
  if (isLockedGhostReference(inst)) {
    return {
      allowed: false,
      reasonKey: GUARD_REASON_KEYS[action],
    };
  }
  return { allowed: true };
}

/**
 * Strictly excludes all locked ghost reference instances (and any instance flagged
 * `excludeFromBom` or `excludeFromExport`) from BOM rows, total mass, and part-only export.
 */
export function filterDesignBodiesForBomAndExport<T extends Partial<GhostReferenceInstance>>(
  instances: readonly T[] | null | undefined,
): T[] {
  if (!instances || instances.length === 0) return [];
  return instances.filter(
    inst => !isLockedGhostReference(inst) && inst.excludeFromBom !== true && inst.excludeFromExport !== true,
  );
}

/**
 * Returns a `StudioDoc` with all locked ghost reference instances recursively stripped
 * for BOM rollup, mass calculation, and replacement-part-only export.
 * Preserves object identity when no locked ghost references exist.
 */
export function stripGhostReferencesFromDoc(doc: StudioDoc): StudioDoc {
  const instances = doc.instances;
  if (!instances || instances.length === 0) return doc;
  const kept = filterDesignBodiesForBomAndExport(instances);
  let changed = kept.length !== instances.length;
  const nextInstances = kept.map(inst => {
    const cleanedChild = stripGhostReferencesFromDoc(inst.doc);
    if (cleanedChild !== inst.doc) {
      changed = true;
      return { ...inst, doc: cleanedChild };
    }
    return inst;
  });
  if (!changed) return doc;
  return {
    ...doc,
    instances: nextInstances,
  };
}

function isValidAabb3(value: unknown): value is Aabb3 {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Aabb3;
  return (
    Array.isArray(candidate.min) &&
    Array.isArray(candidate.max) &&
    candidate.min.length >= 3 &&
    candidate.max.length >= 3 &&
    Number.isFinite(candidate.min[0]) &&
    Number.isFinite(candidate.min[1]) &&
    Number.isFinite(candidate.min[2]) &&
    Number.isFinite(candidate.max[0]) &&
    Number.isFinite(candidate.max[1]) &&
    Number.isFinite(candidate.max[2])
  );
}

/** Computes a tight axis-aligned bounding box from a flat `[x0, y0, z0, ...]` positions buffer. */
export function boundsFromPositions(positions: ArrayLike<number> | null | undefined): Aabb3 | null {
  if (!positions || positions.length < 3) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let found = false;

  const limit = Math.floor(positions.length / 3) * 3;
  for (let i = 0; i < limit; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
    found = true;
  }

  return found
    ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }
    : null;
}

function unionAabb3(a: Aabb3 | null, b: Aabb3 | null): Aabb3 | null {
  if (!a) return b;
  if (!b) return a;
  return {
    min: [
      Math.min(a.min[0], b.min[0]),
      Math.min(a.min[1], b.min[1]),
      Math.min(a.min[2], b.min[2]),
    ],
    max: [
      Math.max(a.max[0], b.max[0]),
      Math.max(a.max[1], b.max[1]),
      Math.max(a.max[2], b.max[2]),
    ],
  };
}

function normalizeAabb3(box: Aabb3): Aabb3 {
  return {
    min: [
      Math.min(box.min[0], box.max[0]),
      Math.min(box.min[1], box.max[1]),
      Math.min(box.min[2], box.max[2]),
    ],
    max: [
      Math.max(box.min[0], box.max[0]),
      Math.max(box.min[1], box.max[1]),
      Math.max(box.min[2], box.max[2]),
    ],
  };
}

function extractAabb3(input: ClearanceGeometryInput): Aabb3 | null {
  if (!input) return null;
  if (Array.isArray(input)) {
    let acc: Aabb3 | null = null;
    for (const item of input) {
      acc = unionAabb3(acc, extractAabb3(item));
    }
    return acc;
  }
  if (isValidAabb3(input)) {
    return normalizeAabb3(input);
  }
  if ('positions' in input && input.positions) {
    return boundsFromPositions(input.positions);
  }
  if ('mesh' in input && input.mesh?.positions) {
    return boundsFromPositions(input.mesh.positions);
  }
  return null;
}

/**
 * Evaluates live minimum clearance and interference depth (in mm) between a replacement-part
 * design geometry and a locked ghost reference envelope, classifying status against `targetClearanceMm`:
 * - `'interference'` when `minClearanceMm < 0`
 * - `'below-target'` when `0 <= minClearanceMm < targetClearanceMm`
 * - `'ok'` when `minClearanceMm >= targetClearanceMm`
 */
export function evaluateReferenceClearance(
  designBoundsOrMesh: ClearanceGeometryInput,
  referenceBoundsOrMesh: ClearanceGeometryInput,
  targetClearanceMm = DEFAULT_TARGET_CLEARANCE_MM,
): ReferenceClearanceResult {
  const safeTarget =
    Number.isFinite(targetClearanceMm) && targetClearanceMm >= 0
      ? targetClearanceMm
      : DEFAULT_TARGET_CLEARANCE_MM;

  const designBox = extractAabb3(designBoundsOrMesh);
  const referenceBox = extractAabb3(referenceBoundsOrMesh);

  if (!designBox || !referenceBox) {
    return {
      minClearanceMm: 0,
      interferenceMm: 0,
      targetClearanceMm: safeTarget,
      status: safeTarget > 0 ? 'below-target' : 'ok',
    };
  }

  const gapX = Math.max(0, designBox.min[0] - referenceBox.max[0], referenceBox.min[0] - designBox.max[0]);
  const gapY = Math.max(0, designBox.min[1] - referenceBox.max[1], referenceBox.min[1] - designBox.max[1]);
  const gapZ = Math.max(0, designBox.min[2] - referenceBox.max[2], referenceBox.min[2] - designBox.max[2]);

  let minClearanceMm: number;
  let interferenceMm: number;

  if (gapX > 0 || gapY > 0 || gapZ > 0) {
    minClearanceMm = Math.hypot(gapX, gapY, gapZ);
    interferenceMm = 0;
  } else {
    const overlapX = Math.min(designBox.max[0], referenceBox.max[0]) - Math.max(designBox.min[0], referenceBox.min[0]);
    const overlapY = Math.min(designBox.max[1], referenceBox.max[1]) - Math.max(designBox.min[1], referenceBox.min[1]);
    const overlapZ = Math.min(designBox.max[2], referenceBox.max[2]) - Math.max(designBox.min[2], referenceBox.min[2]);
    const penetration = Math.max(0, Math.min(overlapX, overlapY, overlapZ));
    if (penetration > 1e-9) {
      minClearanceMm = -penetration;
      interferenceMm = penetration;
    } else {
      minClearanceMm = 0;
      interferenceMm = 0;
    }
  }

  const status: ReferenceClearanceStatus =
    minClearanceMm < 0
      ? 'interference'
      : minClearanceMm < safeTarget
        ? 'below-target'
        : 'ok';

  return {
    minClearanceMm,
    interferenceMm,
    targetClearanceMm: safeTarget,
    status,
  };
}
