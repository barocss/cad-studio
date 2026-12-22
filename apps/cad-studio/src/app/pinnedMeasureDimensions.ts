import { measureBetween, type MeasurePick, type MeasureResult } from '@barocss/cad-model/app';
import { bodyKeyFor, type BodyRef, type StudioDoc } from '@barocss/cad-model/doc';
import { dot, len, sub, type BodyResult, type DisplayMesh, type Vec3 } from '@barocss/cad-model/engine';
import { resolveMeasuredBodyDriveTarget } from './applyMeasuredDrivingDistance';
import {
  readMeasureTarget,
  sameMeasureOccurrence,
  type MeasureTarget,
  type PlacedMeasureSource,
} from './measureTargets';
import { measureQuantityText } from '../ui/quantityText';
import {
  buildSingleEntityMeasureOverlay,
  resolveParallelFaceDrivePlan,
  resolvePrimaryMeasuredDistance,
  type MeasureDiameterOverlay,
  type MeasureEdgeLengthOverlay,
} from '../viewport/measureOverlayModel';

export type PinnedMeasureKind = 'distance' | 'diameter' | 'edge-length';

export interface PinnedMeasureDimension {
  readonly id: string;
  readonly kind?: PinnedMeasureKind;
  readonly targets: readonly [MeasureTarget] | readonly [MeasureTarget, MeasureTarget];
  readonly measured?: MeasureResult;
  readonly label: string;
  readonly points: readonly [Vec3, Vec3];
  readonly center?: Vec3;
  readonly offsetDir?: Vec3;
  /** User-pulled 3D world-space offset vector (`a + offsetVec`, `b + offsetVec`) anchored in 3D space. */
  readonly offsetVec?: Vec3;
  readonly valueMm: number;
  readonly approximate?: boolean;
  readonly driveTargetBodyRef?: BodyRef | null;
  readonly driveTargetBodyLabel?: string;
  readonly canDriveDistance: boolean;
  readonly fallbackNormal?: Vec3;
  readonly hidden?: boolean;
  readonly expression?: string;
}

export interface AddPinnedDistanceDimensionInput {
  readonly id?: string;
  readonly kind?: 'distance';
  readonly targets: readonly [MeasureTarget, MeasureTarget];
  readonly measured: MeasureResult;
  readonly approximate?: boolean;
  readonly driveTargetBodyRef?: BodyRef | null;
  readonly driveTargetBodyLabel?: string;
  readonly canDriveDistance?: boolean;
  readonly fallbackNormal?: Vec3;
  readonly hidden?: boolean;
  readonly expression?: string;
  readonly offsetVec?: Vec3;
}

export interface AddPinnedSingleEntityDimensionInput {
  readonly id?: string;
  readonly kind: 'diameter' | 'edge-length';
  readonly targets: readonly [MeasureTarget];
  readonly overlay: MeasureDiameterOverlay | MeasureEdgeLengthOverlay;
  readonly hidden?: boolean;
  readonly offsetVec?: Vec3;
}

export type AddPinnedMeasureDimensionInput =
  | AddPinnedDistanceDimensionInput
  | AddPinnedSingleEntityDimensionInput;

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

/** Canonical order-independent key for deduplicating pinned 3D dimensions (1 or 2 targets). */
export function pinnedMeasurePairKey(
  targets: readonly [MeasureTarget] | readonly [MeasureTarget, MeasureTarget],
): string {
  if (targets.length === 1) {
    return `single:${targetSignature(targets[0])}`;
  }
  const a = targetSignature(targets[0]);
  const b = targetSignature(targets[1]);
  return a <= b ? `${a}::${b}` : `${b}::${a}`;
}

function formatPinnedLabel(valueMm: number, approximate?: boolean, expression?: string): string {
  const numPart = `${approximate ? '≈' : ''}${measureQuantityText(valueMm, 2)} mm`;
  return expression ? `=${expression} (${numPart})` : numPart;
}

/** Add (or update in-place if the same target(s) are already pinned) a 3D canvas dimension. */
export function addPinnedMeasureDimension(
  pinned: readonly PinnedMeasureDimension[],
  input: AddPinnedMeasureDimensionInput,
): readonly PinnedMeasureDimension[] {
  const pairKey = pinnedMeasurePairKey(input.targets);
  const existingIndex = pinned.findIndex(item => pinnedMeasurePairKey(item.targets) === pairKey);
  const existing = existingIndex >= 0 ? pinned[existingIndex] : undefined;
  const hidden = input.hidden !== undefined ? input.hidden : existing?.hidden;
  const id = existing ? existing.id : (input.id ?? `pin-dim:${pairKey}`);

  let nextItem: PinnedMeasureDimension;
  const offsetVec = input.offsetVec !== undefined ? input.offsetVec : existing?.offsetVec;
  if (input.targets.length === 1 && 'overlay' in input) {
    const overlay = input.overlay;
    const valueMm = overlay.kind === 'diameter' ? overlay.diameterMm : overlay.lengthMm;
    nextItem = Object.freeze({
      id,
      kind: overlay.kind,
      targets: Object.freeze([input.targets[0]] as const),
      label: overlay.label,
      points: Object.freeze([overlay.a, overlay.b] as const),
      ...(overlay.kind === 'diameter' ? { center: overlay.center } : { offsetDir: overlay.offsetDir }),
      ...(offsetVec ? { offsetVec: [offsetVec[0], offsetVec[1], offsetVec[2]] as Vec3 } : {}),
      valueMm,
      canDriveDistance: false,
      ...(hidden ? { hidden: true } : {}),
    });
  } else {
    const distInput = input as AddPinnedDistanceDimensionInput;
    const valueMm = resolvePrimaryMeasuredDistance(distInput.measured).value;
    const expression = distInput.expression !== undefined ? (distInput.expression || undefined) : existing?.expression;
    const label = formatPinnedLabel(valueMm, distInput.approximate, expression);
    const sameBody = distInput.targets[0].body === distInput.targets[1].body
      && (distInput.targets[0].occurrence?.id ?? '') === (distInput.targets[1].occurrence?.id ?? '');
    const canDriveDistance = distInput.canDriveDistance ?? Boolean(distInput.driveTargetBodyRef && !sameBody);
    nextItem = Object.freeze({
      id,
      kind: 'distance' as const,
      targets: Object.freeze([distInput.targets[0], distInput.targets[1]] as const),
      measured: distInput.measured,
      label,
      points: Object.freeze([distInput.measured.a, distInput.measured.b] as const),
      ...(offsetVec ? { offsetVec: [offsetVec[0], offsetVec[1], offsetVec[2]] as Vec3 } : {}),
      valueMm,
      approximate: distInput.approximate,
      driveTargetBodyRef: distInput.driveTargetBodyRef ?? null,
      driveTargetBodyLabel: distInput.driveTargetBodyLabel ?? distInput.targets[1].label,
      canDriveDistance,
      fallbackNormal: distInput.fallbackNormal,
      ...(hidden ? { hidden: true } : {}),
      ...(expression ? { expression } : {}),
    });
  }

  if (existingIndex >= 0) {
    const copy = pinned.slice();
    copy[existingIndex] = nextItem;
    return copy;
  }
  return [...pinned, nextItem];
}

/** Toggle visibility (`hidden`) of a single pinned 3D dimension by `id`. */
export function togglePinnedMeasureVisibility(
  pinned: readonly PinnedMeasureDimension[],
  id: string,
): readonly PinnedMeasureDimension[] {
  let changed = false;
  const next = pinned.map(item => {
    if (item.id !== id) return item;
    changed = true;
    const hidden = !item.hidden;
    return Object.freeze({ ...item, hidden });
  });
  return changed ? next : pinned;
}

/** Bind or clear a parameter expression label on a pinned 3D dimension by `id`. */
export function setPinnedMeasureExpression(
  pinned: readonly PinnedMeasureDimension[],
  id: string,
  expression: string | null | undefined,
): readonly PinnedMeasureDimension[] {
  const normalized = expression?.trim() || undefined;
  let changed = false;
  const next = pinned.map(item => {
    if (item.id !== id) return item;
    if (item.expression === normalized) return item;
    changed = true;
    return Object.freeze({
      ...item,
      expression: normalized,
      label: formatPinnedLabel(item.valueMm, item.approximate, normalized),
    });
  });
  return changed ? next : pinned;
}

/** Update the 3D world-space pull-out `offsetVec` of a pinned 3D dimension by `id`. */
export function updatePinnedMeasureOffset(
  pinned: readonly PinnedMeasureDimension[],
  id: string,
  offsetVec: Vec3,
): readonly PinnedMeasureDimension[] {
  if (!offsetVec.every(Number.isFinite)) return pinned;
  let changed = false;
  const next = pinned.map(item => {
    if (item.id !== id) return item;
    changed = true;
    return Object.freeze({
      ...item,
      offsetVec: [offsetVec[0], offsetVec[1], offsetVec[2]] as Vec3,
    });
  });
  return changed ? next : pinned;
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

function parentRefOfNode(node: unknown): BodyRef | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const rec = node as { parent?: BodyRef; base?: BodyRef; target?: BodyRef; body?: BodyRef };
  return rec.parent ?? rec.base ?? rec.target ?? rec.body;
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
    current = parentRefOfNode(doc.nodes[current.node]);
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
    // During transient command previews (`previewBodies`), a preview node may not exist in `doc.nodes` yet.
    if (target.pick.body >= 0 && target.pick.body < bodies.length) {
      const candidate = bodies[target.pick.body];
      if (candidate && (!candidate.ref || !doc.nodes[candidate.ref.node])) {
        return target.pick.body;
      }
    }
    return -1;
  }
  if (target.pick.body >= 0 && target.pick.body < bodies.length) {
    return target.pick.body;
  }
  return -1;
}

function applyColumnMajorMatrixPoint(m: Float64Array, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

function applyColumnMajorMatrixDir(m: Float64Array, v: Vec3): Vec3 {
  const rx = m[0] * v[0] + m[4] * v[1] + m[8] * v[2];
  const ry = m[1] * v[0] + m[5] * v[1] + m[9] * v[2];
  const rz = m[2] * v[0] + m[6] * v[1] + m[10] * v[2];
  const mag = Math.hypot(rx, ry, rz);
  return mag > 1e-9 ? [rx / mag, ry / mag, rz / mag] : v;
}

function applyDragTransformsToMeasured(
  measured: MeasureResult,
  itemA: { pick: MeasurePick; mesh: DisplayMesh; instance?: string },
  itemB: { pick: MeasurePick; mesh: DisplayMesh; instance?: string },
  dragTransforms?: ReadonlyMap<number, Float64Array> | null,
): MeasureResult {
  if (!dragTransforms || dragTransforms.size === 0) return measured;
  const mA = !itemA.instance ? dragTransforms.get(itemA.pick.body) : undefined;
  const mB = !itemB.instance ? dragTransforms.get(itemB.pick.body) : undefined;
  if (!mA && !mB) return measured;

  const nextA: Vec3 = mA ? applyColumnMajorMatrixPoint(mA, measured.a) : measured.a;
  const nextB: Vec3 = mB ? applyColumnMajorMatrixPoint(mB, measured.b) : measured.b;
  const delta = sub(nextB, nextA);
  const nextDistance = len(delta);

  let nextNormalDistance = measured.normalDistance;
  if (measured.normalDistance !== undefined) {
    const faceA = itemA.pick.face !== undefined ? itemA.mesh.faces[itemA.pick.face] : undefined;
    const faceB = itemB.pick.face !== undefined ? itemB.mesh.faces[itemB.pick.face] : undefined;
    const rawN = faceA
      ? (faceA.exact?.kind === 'plane' ? faceA.exact.n : faceA.normal)
      : faceB
      ? (faceB.exact?.kind === 'plane' ? faceB.exact.n : faceB.normal)
      : undefined;
    if (rawN) {
      const mN = faceA ? mA : mB;
      const unitN = mN ? applyColumnMajorMatrixDir(mN, rawN) : rawN;
      const nLen = len(unitN);
      if (nLen > 1e-9) {
        nextNormalDistance = Math.abs(dot(delta, [unitN[0] / nLen, unitN[1] / nLen, unitN[2] / nLen]));
      }
    } else {
      nextNormalDistance = nextDistance;
    }
  }

  return {
    ...measured,
    a: nextA,
    b: nextB,
    distance: nextDistance,
    ...(nextNormalDistance !== undefined ? { normalDistance: nextNormalDistance } : {}),
  };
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
): { pick: MeasurePick; mesh: DisplayMesh; instance?: string; resolvedTarget: MeasureTarget } | null {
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
  const isCommittedNode =
    !target.occurrence &&
    Boolean(resolvedBody.key) &&
    (!doc || (resolvedBody.ref !== undefined && Boolean(doc.nodes[resolvedBody.ref.node])));
  const needsTargetUpdate =
    isCommittedNode &&
    (resolvedBody.key !== target.body ||
      pick.body !== target.pick.body ||
      pick.face !== target.pick.face ||
      pick.edge !== target.pick.edge);
  const resolvedTarget: MeasureTarget = needsTargetUpdate
    ? { ...target, body: resolvedBody.key, pick }
    : target;
  return { pick, mesh: resolvedBody.mesh, instance: target.occurrence?.id, resolvedTarget };
}

/**
 * Dynamically re-evaluate all pinned 3D dimensions against the latest displayed `bodies`
 * (including live `previewBodies` and transient `dragTransforms` during Move/Rotate/Scale
 * gizmo drags, feature edits, parameter slider drags, or ⌘Z Undo / ⌘⇧Z Redo).
 * Stale entries whose bodies/targets no longer exist are filtered out automatically.
 */
export function refreshPinnedMeasureDimensions(
  pinned: readonly PinnedMeasureDimension[],
  bodies: readonly BodyResult[],
  doc?: StudioDoc,
  placedSources?: ReadonlyMap<string, PlacedMeasureSource>,
  dragTransforms?: ReadonlyMap<number, Float64Array> | null,
): readonly PinnedMeasureDimension[] {
  if (pinned.length === 0) return pinned;
  const next: PinnedMeasureDimension[] = [];
  for (const entry of pinned) {
    if (entry.targets.length === 1) {
      const item = resolvePinnedTargetItem(entry.targets[0], bodies, doc, placedSources);
      if (!item) continue;
      const overlay = buildSingleEntityMeasureOverlay(item);
      if (!overlay) continue;
      const m = !item.instance && dragTransforms ? dragTransforms.get(item.pick.body) : undefined;
      const pA: Vec3 = m ? applyColumnMajorMatrixPoint(m, overlay.a) : overlay.a;
      const pB: Vec3 = m ? applyColumnMajorMatrixPoint(m, overlay.b) : overlay.b;
      const resolvedTargets: readonly [MeasureTarget] =
        item.resolvedTarget !== entry.targets[0]
          ? Object.freeze([item.resolvedTarget] as const)
          : entry.targets;
      if (overlay.kind === 'diameter') {
        const center: Vec3 = m ? applyColumnMajorMatrixPoint(m, overlay.center) : overlay.center;
        const diameterMm = m ? len(sub(pB, pA)) : overlay.diameterMm;
        next.push(
          Object.freeze({
            ...entry,
            kind: 'diameter' as const,
            targets: resolvedTargets,
            points: Object.freeze([pA, pB] as const),
            center,
            offsetDir: undefined,
            valueMm: diameterMm,
            label: `Ø ${measureQuantityText(diameterMm, 2)} mm`,
            canDriveDistance: false,
          }),
        );
      } else {
        const offsetDir: Vec3 = m ? applyColumnMajorMatrixDir(m, overlay.offsetDir) : overlay.offsetDir;
        const lengthMm = m ? len(sub(pB, pA)) : overlay.lengthMm;
        next.push(
          Object.freeze({
            ...entry,
            kind: 'edge-length' as const,
            targets: resolvedTargets,
            points: Object.freeze([pA, pB] as const),
            center: undefined,
            offsetDir,
            valueMm: lengthMm,
            label: `L ${measureQuantityText(lengthMm, 2)} mm`,
            canDriveDistance: false,
          }),
        );
      }
      continue;
    }

    const itemA = resolvePinnedTargetItem(entry.targets[0], bodies, doc, placedSources);
    const itemB = resolvePinnedTargetItem(entry.targets[1], bodies, doc, placedSources);
    if (!itemA || !itemB) continue;
    const baseMeasured = measureBetween(itemA.mesh, itemA.pick, itemB.mesh, itemB.pick);
    const measured = applyDragTransformsToMeasured(baseMeasured, itemA, itemB, dragTransforms);
    const valueMm = resolvePrimaryMeasuredDistance(measured).value;
    const label = formatPinnedLabel(valueMm, entry.approximate, entry.expression);
    const targetsChanged =
      itemA.resolvedTarget !== entry.targets[0] || itemB.resolvedTarget !== entry.targets[1];
    const resolvedTargets = targetsChanged
      ? (Object.freeze([itemA.resolvedTarget, itemB.resolvedTarget] as const) as readonly [MeasureTarget, MeasureTarget])
      : entry.targets;
    const driveInfo = resolveMeasuredBodyDriveTarget(resolvedTargets, [itemA, itemB], bodies);
    const parallelPlan = resolveParallelFaceDrivePlan(resolvedTargets, [itemA, itemB], measured);
    next.push(
      Object.freeze({
        ...entry,
        kind: entry.kind ?? 'distance',
        targets: resolvedTargets,
        measured,
        valueMm,
        label,
        points: Object.freeze([measured.a, measured.b] as const),
        driveTargetBodyRef: driveInfo.targetBodyRef,
        driveTargetBodyLabel: driveInfo.targetBodyLabel || resolvedTargets[1].label,
        canDriveDistance: Boolean((driveInfo.targetBodyRef && !driveInfo.sameBody) || parallelPlan),
        fallbackNormal: driveInfo.fallbackNormal,
      }),
    );
  }
  return next;
}
