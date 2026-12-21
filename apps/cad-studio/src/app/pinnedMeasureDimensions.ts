import { measureBetween, type MeasurePick, type MeasureResult } from '@barocss/cad-model/app';
import { bodyKeyFor, type BodyRef, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import { resolveMeasuredBodyDriveTarget } from './applyMeasuredDrivingDistance';
import {
  readMeasureTarget,
  sameMeasureOccurrence,
  type MeasureTarget,
  type PlacedMeasureSource,
} from './measureTargets';
import { measureQuantityText } from '../ui/quantityText';
import { resolvePrimaryMeasuredDistance } from '../viewport/measureOverlayModel';

export interface PinnedMeasureDimension {
  readonly id: string;
  readonly targets: readonly [MeasureTarget, MeasureTarget];
  readonly measured: MeasureResult;
  readonly label: string;
  readonly points: readonly [Vec3, Vec3];
  readonly valueMm: number;
  readonly approximate?: boolean;
  readonly driveTargetBodyRef?: BodyRef | null;
  readonly driveTargetBodyLabel?: string;
  readonly canDriveDistance: boolean;
  readonly fallbackNormal?: Vec3;
}

export interface AddPinnedMeasureDimensionInput {
  readonly id?: string;
  readonly targets: readonly [MeasureTarget, MeasureTarget];
  readonly measured: MeasureResult;
  readonly approximate?: boolean;
  readonly driveTargetBodyRef?: BodyRef | null;
  readonly driveTargetBodyLabel?: string;
  readonly canDriveDistance?: boolean;
  readonly fallbackNormal?: Vec3;
}

function targetSignature(target: MeasureTarget): string {
  const occ = target.occurrence?.id ?? '';
  if (target.face !== undefined) {
    return `${occ}:${target.body}:face:${target.face}`;
  }
  if (target.edge?.length) {
    return `${occ}:${target.body}:edge:${target.edge.join('|')}`;
  }
  if (target.pick.face !== undefined) {
    return `${occ}:${target.body}:faceIdx:${target.pick.face}`;
  }
  if (target.pick.edge !== undefined) {
    return `${occ}:${target.body}:edgeIdx:${target.pick.edge}`;
  }
  if (target.pick.vertex) {
    return `${occ}:${target.body}:vtx:${target.pick.vertex.map(n => n.toFixed(4)).join(',')}`;
  }
  return `${occ}:${target.body}:body`;
}

/** Canonical order-independent pair key for deduplicating pinned 3D dimensions. */
export function pinnedMeasurePairKey(targets: readonly [MeasureTarget, MeasureTarget]): string {
  const a = targetSignature(targets[0]);
  const b = targetSignature(targets[1]);
  return a <= b ? `${a}::${b}` : `${b}::${a}`;
}

function formatPinnedLabel(valueMm: number, approximate?: boolean): string {
  return `${approximate ? '≈' : ''}${measureQuantityText(valueMm, 2)} mm`;
}

/** Add (or update in-place if the same target pair is already pinned) a 3D canvas dimension. */
export function addPinnedMeasureDimension(
  pinned: readonly PinnedMeasureDimension[],
  input: AddPinnedMeasureDimensionInput,
): readonly PinnedMeasureDimension[] {
  const pairKey = pinnedMeasurePairKey(input.targets);
  const valueMm = resolvePrimaryMeasuredDistance(input.measured).value;
  const label = formatPinnedLabel(valueMm, input.approximate);
  const sameBody = input.targets[0].body === input.targets[1].body
    && (input.targets[0].occurrence?.id ?? '') === (input.targets[1].occurrence?.id ?? '');
  const canDriveDistance = input.canDriveDistance ?? Boolean(input.driveTargetBodyRef && !sameBody);

  const existingIndex = pinned.findIndex(item => pinnedMeasurePairKey(item.targets) === pairKey);
  const id = existingIndex >= 0
    ? pinned[existingIndex].id
    : (input.id ?? `pin-dim:${pairKey}`);

  const nextItem: PinnedMeasureDimension = Object.freeze({
    id,
    targets: Object.freeze([input.targets[0], input.targets[1]] as const),
    measured: input.measured,
    label,
    points: Object.freeze([input.measured.a, input.measured.b] as const),
    valueMm,
    approximate: input.approximate,
    driveTargetBodyRef: input.driveTargetBodyRef ?? null,
    driveTargetBodyLabel: input.driveTargetBodyLabel ?? input.targets[1].label,
    canDriveDistance,
    fallbackNormal: input.fallbackNormal,
  });

  if (existingIndex >= 0) {
    const copy = pinned.slice();
    copy[existingIndex] = nextItem;
    return copy;
  }
  return [...pinned, nextItem];
}

/** Remove a single pinned 3D dimension by `id`. */
export function removePinnedMeasureDimension(
  pinned: readonly PinnedMeasureDimension[],
  id: string,
): readonly PinnedMeasureDimension[] {
  const next = pinned.filter(item => item.id !== id);
  return next.length === pinned.length ? pinned : next;
}

/** Clear all pinned 3D dimensions. */
export function clearPinnedMeasureDimensions(): readonly PinnedMeasureDimension[] {
  return [];
}

function bodyHasAncestorKey(doc: StudioDoc, body: BodyResult, targetKey: string): boolean {
  if (body.key === targetKey) return true;
  if (!body.ref) return false;
  const visited = new Set<number>();
  let current: BodyRef | undefined = body.ref;
  while (current && !visited.has(current.node)) {
    visited.add(current.node);
    const key = bodyKeyFor(doc.nodes, current.node, current.side);
    if (key === targetKey) return true;
    const node = doc.nodes[current.node] as { parent?: BodyRef } | undefined;
    current = node?.parent;
  }
  return false;
}

function findResolvedBodyIndex(
  target: MeasureTarget,
  bodies: readonly BodyResult[],
  doc?: StudioDoc,
): number {
  const exact = bodies.findIndex(body => body.key === target.body);
  if (exact >= 0) {
    return bodies.some((body, i) => i !== exact && body.key === target.body) ? -1 : exact;
  }
  if (doc) {
    const lineageMatches = bodies.reduce<number[]>((acc, body, i) => {
      if (bodyHasAncestorKey(doc, body, target.body)) acc.push(i);
      return acc;
    }, []);
    if (lineageMatches.length === 1) return lineageMatches[0];
    return -1;
  }
  if (target.pick.body >= 0 && target.pick.body < bodies.length) {
    return target.pick.body;
  }
  return -1;
}

function resolveTargetPickFallback(
  target: MeasureTarget,
  bodies: readonly BodyResult[],
  doc?: StudioDoc,
): MeasurePick | null {
  const index = findResolvedBodyIndex(target, bodies, doc);
  if (index < 0) return null;
  const body = bodies[index];
  if (target.face !== undefined) {
    const matches = body.mesh.faces.filter(face => (face.nativePlaneName ?? face.name) === target.face);
    if (matches.length === 1) return { body: index, face: matches[0].index };
  }
  if (target.edge?.length) {
    const matches = body.mesh.edges.filter(
      edge => edge.names.length === target.edge!.length && edge.names.every(name => target.edge!.includes(name)),
    );
    if (matches.length === 1) return { body: index, edge: matches[0].index };
  }
  if (target.pick.face !== undefined && body.mesh.faces[target.pick.face]) {
    return { body: index, face: target.pick.face };
  }
  if (target.pick.edge !== undefined && body.mesh.edges[target.pick.edge]) {
    return { body: index, edge: target.pick.edge };
  }
  if (target.pick.vertex) {
    return { body: index, vertex: target.pick.vertex };
  }
  return null;
}

function resolvePinnedTargetItem(
  target: MeasureTarget,
  bodies: readonly BodyResult[],
  doc?: StudioDoc,
  placedSources?: ReadonlyMap<string, PlacedMeasureSource>,
): { pick: MeasurePick; mesh: DisplayMesh; instance?: string } | null {
  const occurrence = target.occurrence ? placedSources?.get(target.occurrence.id) : undefined;
  if (target.occurrence) {
    if (!occurrence || !sameMeasureOccurrence(target.occurrence, occurrence.inst) || occurrence.hidden.has(target.body)) {
      return null;
    }
  }
  const sourceBodies = occurrence ? occurrence.bodies : bodies;
  const pick = doc
    ? (readMeasureTarget(target, doc, sourceBodies) ?? resolveTargetPickFallback(target, sourceBodies, doc))
    : resolveTargetPickFallback(target, sourceBodies);
  if (!pick) return null;
  const resolvedBody = sourceBodies[pick.body];
  if (!resolvedBody) return null;
  return { pick, mesh: resolvedBody.mesh, instance: target.occurrence?.id };
}

/**
 * Dynamically re-evaluate all pinned 3D dimensions against the latest evaluated `bodies`
 * (e.g. after moving a body, editing a feature, or pressing ⌘Z Undo / ⌘⇧Z Redo).
 * Stale entries whose bodies/targets no longer exist are filtered out automatically.
 */
export function refreshPinnedMeasureDimensions(
  pinned: readonly PinnedMeasureDimension[],
  bodies: readonly BodyResult[],
  doc?: StudioDoc,
  placedSources?: ReadonlyMap<string, PlacedMeasureSource>,
): readonly PinnedMeasureDimension[] {
  if (pinned.length === 0) return pinned;
  const next: PinnedMeasureDimension[] = [];
  for (const entry of pinned) {
    const itemA = resolvePinnedTargetItem(entry.targets[0], bodies, doc, placedSources);
    const itemB = resolvePinnedTargetItem(entry.targets[1], bodies, doc, placedSources);
    if (!itemA || !itemB) continue;
    const measured = measureBetween(itemA.mesh, itemA.pick, itemB.mesh, itemB.pick);
    const valueMm = resolvePrimaryMeasuredDistance(measured).value;
    const label = formatPinnedLabel(valueMm, entry.approximate);
    const driveInfo = resolveMeasuredBodyDriveTarget(entry.targets, [itemA, itemB], bodies);
    next.push(
      Object.freeze({
        ...entry,
        measured,
        valueMm,
        label,
        points: Object.freeze([measured.a, measured.b] as const),
        driveTargetBodyRef: driveInfo.targetBodyRef,
        driveTargetBodyLabel: driveInfo.targetBodyLabel || entry.targets[1].label,
        canDriveDistance: Boolean(driveInfo.targetBodyRef && !driveInfo.sameBody),
        fallbackNormal: driveInfo.fallbackNormal,
      }),
    );
  }
  return next;
}
