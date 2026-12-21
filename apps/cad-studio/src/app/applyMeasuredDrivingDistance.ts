import type { MeasurePick, MeasureResult } from '@barocss/cad-model/app';
import { refOf } from '@barocss/cad-model/app';
import { withNode, type BodyRef, type StudioDoc } from '@barocss/cad-model/doc';
import { len, sub, type BodyResult, type DisplayMesh, type Vec3 } from '@barocss/cad-model/engine';
import type { MeasureTarget } from './measureTargets';

export interface MeasuredBodyTranslationOptions {
  readonly bodyAKey?: string;
  readonly bodyBKey?: string;
  readonly fallbackNormal?: Vec3;
}

export type MeasuredBodyTranslationResult =
  | {
      readonly ok: true;
      readonly offset: Vec3;
      readonly currentDistance: number;
      readonly targetDistance: number;
      readonly delta: number;
    }
  | {
      readonly ok: false;
      readonly reason: 'same-body' | 'invalid-target' | 'zero-direction';
      readonly error: string;
    };

function cleanScalar(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

function unitVec3(v: Vec3): Vec3 | null {
  const mag = len(v);
  if (!Number.isFinite(mag) || mag <= 1e-9) return null;
  return [v[0] / mag, v[1] / mag, v[2] / mag];
}

/**
 * Compute the 3D translation offset needed to move body B relative to body A
 * so the measured separation between `measured.a` and `measured.b` reaches
 * `targetDistanceMm` (supports `0 mm` flush snap).
 */
export function computeMeasuredBodyTranslation(
  measured: Pick<MeasureResult, 'a' | 'b' | 'distance' | 'normalDistance'>,
  targetDistanceMm: number,
  options?: MeasuredBodyTranslationOptions,
): MeasuredBodyTranslationResult {
  if (
    options?.bodyAKey !== undefined &&
    options?.bodyBKey !== undefined &&
    options.bodyAKey === options.bodyBKey
  ) {
    return {
      ok: false,
      reason: 'same-body',
      error: 'Cannot move a body relative to itself; pick targets on two distinct bodies.',
    };
  }

  if (!Number.isFinite(targetDistanceMm) || targetDistanceMm < 0) {
    return {
      ok: false,
      reason: 'invalid-target',
      error: 'Target distance must be a non-negative finite number.',
    };
  }

  const rawVec = sub(measured.b, measured.a);
  const rawLen = len(rawVec);

  let dir: Vec3 | null = null;
  let currentDistance: number;

  if (Number.isFinite(rawLen) && rawLen > 1e-6) {
    dir = [rawVec[0] / rawLen, rawVec[1] / rawLen, rawVec[2] / rawLen];
    currentDistance = rawLen;
  } else if (options?.fallbackNormal) {
    dir = unitVec3(options.fallbackNormal);
    currentDistance = 0;
  } else {
    currentDistance = 0;
  }

  if (!dir) {
    return {
      ok: false,
      reason: 'zero-direction',
      error: 'Cannot determine translation direction for coincident targets.',
    };
  }

  const delta = targetDistanceMm - currentDistance;
  const offset: Vec3 = [
    cleanScalar(dir[0] * delta),
    cleanScalar(dir[1] * delta),
    cleanScalar(dir[2] * delta),
  ];

  return {
    ok: true,
    offset,
    currentDistance,
    targetDistance: targetDistanceMm,
    delta,
  };
}

/**
 * Append a parametric `translate` feature node to `doc` targeting `targetBodyRef`.
 * Because this produces a new immutable `StudioDoc`, committing it integrates
 * cleanly with full `⌘Z` / `⌘⇧Z` undo/redo history.
 */
export function buildMeasuredDistanceTranslateDoc(
  doc: StudioDoc,
  targetBodyRef: BodyRef,
  offset: Vec3,
): StudioDoc {
  return withNode(doc, {
    kind: 'translate',
    parent: targetBodyRef,
    offset,
  });
}

export interface MeasuredBodyDriveTarget {
  readonly sameBody: boolean;
  readonly targetBodyRef: BodyRef | null;
  readonly targetBodyLabel: string;
  readonly bodyAKey?: string;
  readonly bodyBKey?: string;
  readonly fallbackNormal?: Vec3;
}

/** Resolve the movable second body and fallback normal from active measurement targets. */
export function resolveMeasuredBodyDriveTarget(
  targets: readonly MeasureTarget[] | null,
  items: readonly ({ pick: MeasurePick; mesh: DisplayMesh; instance?: string } | null)[] | undefined,
  bodies: readonly BodyResult[],
): MeasuredBodyDriveTarget {
  if (!targets || targets.length !== 2) {
    return { sameBody: false, targetBodyRef: null, targetBodyLabel: '' };
  }
  const [targetA, targetB] = targets;
  if (!targetA || !targetB) {
    return { sameBody: false, targetBodyRef: null, targetBodyLabel: '' };
  }

  const occA = targetA.occurrence?.id ?? '';
  const occB = targetB.occurrence?.id ?? '';
  const sameBody = targetA.body === targetB.body && occA === occB;
  if (sameBody || targetA.occurrence || targetB.occurrence) {
    return {
      sameBody,
      targetBodyRef: null,
      targetBodyLabel: targetB.label,
      bodyAKey: targetA.body,
      bodyBKey: targetB.body,
    };
  }

  const itemB = items?.[1] ?? null;
  const bodyB = itemB && !itemB.instance ? bodies[itemB.pick.body] : bodies.find(b => b.key === targetB.body);
  if (!bodyB) {
    return {
      sameBody: false,
      targetBodyRef: null,
      targetBodyLabel: targetB.label,
      bodyAKey: targetA.body,
      bodyBKey: targetB.body,
    };
  }

  let fallbackNormal: Vec3 | undefined;
  if (itemB?.pick.face !== undefined) {
    const faceB = itemB.mesh.faces[itemB.pick.face];
    if (faceB) {
      fallbackNormal = faceB.exact?.kind === 'plane' ? faceB.exact.n : faceB.normal;
    }
  } else if (items?.[0]?.pick.face !== undefined) {
    const faceA = items[0].mesh.faces[items[0].pick.face];
    if (faceA) {
      fallbackNormal = faceA.exact?.kind === 'plane' ? faceA.exact.n : faceA.normal;
    }
  }

  return {
    sameBody: false,
    targetBodyRef: refOf(bodyB),
    targetBodyLabel: targetB.label,
    bodyAKey: targetA.body,
    bodyBKey: targetB.body,
    fallbackNormal,
  };
}
