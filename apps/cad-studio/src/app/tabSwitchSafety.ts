import type { Selection } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';

/**
 * Safely resolves a body's display mesh by index without throwing when `bodies` is
 * temporarily shorter or empty during document tab transitions (#1187).
 */
export function safeBodyMesh(
  bodies: readonly (BodyResult | undefined)[] | null | undefined,
  bodyIndex: number,
): BodyResult['mesh'] | undefined {
  if (!bodies || !Number.isInteger(bodyIndex) || bodyIndex < 0 || bodyIndex >= bodies.length) {
    return undefined;
  }
  return bodies[bodyIndex]?.mesh;
}

/**
 * Filters out any stale face, edge, or body selection indices whose target body or
 * topology ordinal no longer exists in `bodies` (e.g., immediately after switching
 * from an Assembly/BOM tab to a Part tab, #1187).
 */
export function sanitizeSelectionForBodies(
  selection: Selection | null | undefined,
  bodies: readonly (BodyResult | undefined)[] | null | undefined,
): Selection {
  if (!selection || !bodies?.length) {
    return { faces: [], edges: [], bodies: [] };
  }
  const faces = (selection.faces ?? []).filter(f => {
    const mesh = safeBodyMesh(bodies, f.body);
    return Boolean(mesh && Number.isInteger(f.face) && f.face >= 0 && f.face < mesh.faces.length);
  });
  const edges = (selection.edges ?? []).filter(e => {
    const mesh = safeBodyMesh(bodies, e.body);
    return Boolean(mesh && Number.isInteger(e.edge) && e.edge >= 0 && e.edge < mesh.edges.length);
  });
  const bodyIndices = (selection.bodies ?? []).filter(idx => Boolean(safeBodyMesh(bodies, idx)));
  return {
    ...selection,
    faces,
    edges,
    bodies: bodyIndices,
  };
}
