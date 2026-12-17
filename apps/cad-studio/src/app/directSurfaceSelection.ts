import type { DirectGeometry, DirectObject } from '@barocss/cad-model/engine/direct';
import { directNow } from '@barocss/cad-model/engine/directModule';

/** Maximum surfaces Sew supports in a single selection (#783). */
export const MAX_SEW_SURFACE_SELECTION = 64;

function isDirectSurfaceObject(direct: DirectGeometry, object: DirectObject): boolean {
  const runtime = directNow();
  if (runtime) {
    try {
      return runtime.geometryOf(direct, object).kind === 'surface';
    } catch {
      return false;
    }
  }
  const candidate = object as unknown as {
    kind?: string;
    geometry?: { kind?: string };
    surface?: unknown;
  };
  return candidate.kind === 'surface' || candidate.geometry?.kind === 'surface' || Boolean(candidate.surface);
}

/**
 * Returns visible direct surface IDs (capped at `limit`, default 64 for Sew).
 */
export function collectVisibleDirectSurfaceIds(
  direct: DirectGeometry | undefined,
  limit: number = MAX_SEW_SURFACE_SELECTION,
): string[] {
  if (!direct?.objects.length || limit <= 0) return [];
  const ids: string[] = [];
  for (const object of direct.objects) {
    if (object.hidden) continue;
    if (isDirectSurfaceObject(direct, object)) {
      ids.push(object.id);
      if (ids.length >= limit) break;
    }
  }
  return ids;
}

/**
 * Returns visible direct object IDs for `Ctrl+A` / `Cmd+A` in modeling mode:
 * prefers visible direct surfaces (up to 64 for Sew), falling back to all visible direct objects.
 */
export function collectSelectableDirectIds(
  direct: DirectGeometry | undefined,
  limit: number = MAX_SEW_SURFACE_SELECTION,
): string[] {
  if (!direct?.objects.length || limit <= 0) return [];
  const surfaceIds = collectVisibleDirectSurfaceIds(direct, limit);
  if (surfaceIds.length > 0) return surfaceIds;
  const visibleIds: string[] = [];
  for (const object of direct.objects) {
    if (object.hidden) continue;
    visibleIds.push(object.id);
    if (visibleIds.length >= limit) break;
  }
  return visibleIds;
}
