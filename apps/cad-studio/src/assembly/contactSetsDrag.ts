import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { getDocumentContactSetsSummary } from '../app/v0524DocumentStates';
import {
  applyContactStopToMove,
  type ContactStopSettings,
  type ResolveContactStopMoveResult,
} from '../viewport/gizmoContactStop';

export interface InstanceDragContactScope {
  readonly active: boolean;
  readonly source: 'contact-sets' | 'toolbar' | 'none';
  readonly mode: 'all' | 'selected-pairs' | 'none';
  readonly clearanceMm: number;
  readonly obstacles: readonly BodyResult[];
  readonly allowedInstanceIds: ReadonlySet<string>;
  readonly movingInstanceName: string;
  readonly bodyKeyToInstanceName: ReadonlyMap<string, string>;
}

const BASE_KEY = 'base';

function instanceLabel(doc: StudioDoc, id: string, baseLabel: string): string {
  if (id === BASE_KEY) return baseLabel;
  const inst = doc.instances?.find(item => item.id === id);
  return inst?.name?.trim() ? inst.name : id;
}

/**
 * Resolves which obstacle bodies participate in swept contact stop when dragging an assembly instance.
 *
 * Precedence:
 * 1. Document `doc.contactSets` when enabled:
 *    - `allComponents: true` -> stop against base bodies + all other instances.
 *    - `allComponents: false` -> stop ONLY against instances paired with `movingInstanceId`
 *      in `resolvedPairs` (non-designated pairs pass through cleanly).
 * 2. Fallback to the viewport Contact Stop toolbar toggle (`toolbarSettings.enabled`) when
 *    document Contact Sets are disabled.
 */
export function resolveInstanceDragContactScope({
  doc,
  movingInstanceId,
  baseBodies,
  instanceBodies,
  toolbarSettings,
  baseLabel = 'Base',
}: {
  doc: StudioDoc;
  movingInstanceId: string;
  baseBodies: readonly BodyResult[];
  instanceBodies: ReadonlyMap<string, { key: string; bodies: readonly BodyResult[] }>;
  toolbarSettings?: ContactStopSettings;
  baseLabel?: string;
}): InstanceDragContactScope {
  const movingInstanceName = instanceLabel(doc, movingInstanceId, baseLabel);
  const bodyKeyToInstanceName = new Map<string, string>();
  for (const body of baseBodies) {
    bodyKeyToInstanceName.set(body.key, baseLabel);
  }
  for (const [id, part] of instanceBodies) {
    const label = instanceLabel(doc, id, baseLabel);
    for (const body of part.bodies) {
      bodyKeyToInstanceName.set(body.key, label);
    }
  }

  const summary = getDocumentContactSetsSummary(doc);
  if (summary.enabled) {
    const clearanceMm = summary.clearanceMm;
    if (summary.allComponents) {
      const allowedInstanceIds = new Set<string>();
      const obstacles: BodyResult[] = [...baseBodies];
      for (const [id, part] of instanceBodies) {
        if (id === movingInstanceId) continue;
        allowedInstanceIds.add(id);
        obstacles.push(...part.bodies);
      }
      return {
        active: obstacles.length > 0,
        source: 'contact-sets',
        mode: 'all',
        clearanceMm,
        obstacles,
        allowedInstanceIds,
        movingInstanceName,
        bodyKeyToInstanceName,
      };
    }

    const allowedInstanceIds = new Set<string>();
    for (const [a, b] of summary.resolvedPairs) {
      if (a === movingInstanceId && b !== movingInstanceId) {
        allowedInstanceIds.add(b);
      } else if (b === movingInstanceId && a !== movingInstanceId) {
        allowedInstanceIds.add(a);
      }
    }

    const obstacles: BodyResult[] = [];
    if (allowedInstanceIds.has(BASE_KEY)) {
      obstacles.push(...baseBodies);
    }
    for (const partnerId of allowedInstanceIds) {
      if (partnerId === BASE_KEY) continue;
      const part = instanceBodies.get(partnerId);
      if (part) obstacles.push(...part.bodies);
    }

    return {
      active: obstacles.length > 0,
      source: 'contact-sets',
      mode: 'selected-pairs',
      clearanceMm,
      obstacles,
      allowedInstanceIds,
      movingInstanceName,
      bodyKeyToInstanceName,
    };
  }

  if (toolbarSettings?.enabled) {
    const allowedInstanceIds = new Set<string>();
    const obstacles: BodyResult[] = [...baseBodies];
    for (const [id, part] of instanceBodies) {
      if (id === movingInstanceId) continue;
      allowedInstanceIds.add(id);
      obstacles.push(...part.bodies);
    }
    return {
      active: obstacles.length > 0,
      source: 'toolbar',
      mode: 'all',
      clearanceMm: toolbarSettings.clearanceMm,
      obstacles,
      allowedInstanceIds,
      movingInstanceName,
      bodyKeyToInstanceName,
    };
  }

  return {
    active: false,
    source: 'none',
    mode: 'none',
    clearanceMm: 0,
    obstacles: [],
    allowedInstanceIds: new Set<string>(),
    movingInstanceName,
    bodyKeyToInstanceName,
  };
}

/** Pure helper combining document Contact Sets scoping and swept-contact resolution for tests & gizmos. */
export function resolveInstanceMoveWithContactSets({
  doc,
  movingInstanceId,
  movingBodies,
  baseBodies,
  instanceBodies,
  startOffset,
  targetOffset,
  toolbarSettings,
  baseLabel = 'Base',
}: {
  doc: StudioDoc;
  movingInstanceId: string;
  movingBodies: readonly BodyResult[];
  baseBodies: readonly BodyResult[];
  instanceBodies: ReadonlyMap<string, { key: string; bodies: readonly BodyResult[] }>;
  startOffset: Vec3;
  targetOffset: Vec3;
  toolbarSettings?: ContactStopSettings;
  baseLabel?: string;
}): {
  readonly scope: InstanceDragContactScope;
  readonly result: ResolveContactStopMoveResult;
} {
  const scope = resolveInstanceDragContactScope({
    doc,
    movingInstanceId,
    baseBodies,
    instanceBodies,
    toolbarSettings,
    baseLabel,
  });

  if (!scope.active) {
    return {
      scope,
      result: { move: targetOffset, feedback: null, hit: null },
    };
  }

  const result = applyContactStopToMove({
    moving: movingBodies,
    obstacles: scope.obstacles,
    startOffset,
    targetOffset,
    settings: { enabled: true, clearanceMm: scope.clearanceMm },
    movingInstanceName: scope.movingInstanceName,
    hitInstanceNames: scope.bodyKeyToInstanceName,
    contactSetMode: scope.source === 'contact-sets' && scope.mode !== 'none' ? scope.mode : undefined,
  });

  return { scope, result };
}
