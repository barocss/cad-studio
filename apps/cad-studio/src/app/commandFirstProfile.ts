import type { Ctx, Selection, Values } from '@barocss/cad-model/app';
import type { EdgeRef, FaceRef } from '../viewport/renderer';
import type { Active } from './commandState';

/**
 * Commands whose 3D HUD operates on 2D sketch profiles/regions and therefore must keep
 * finished 2D sketch profiles visible & clickable in the 3D viewport while active (Overhaul #5).
 */
export const PROFILE_VISIBLE_ACTIVE_COMMANDS: ReadonlySet<string> = new Set([
  'extrude',
  'thin-extrude',
  'surface-extrude',
  'revolve',
  'surface-revolve',
  'loft',
  'surface-loft',
  'sweep',
  'sweep-curve',
  'surface-sweep',
  'pipe',
]);

export const MULTI_PROFILE_ACTIVE_COMMANDS: ReadonlySet<string> = new Set([
  'loft',
  'surface-loft',
]);

export const MULTI_ENTITY_INPUT_PICK_COMMANDS: ReadonlySet<string> = new Set([
  'union',
  'difference',
  'subtract-keep-tool',
  'intersect',
  'sew',
  'surface-patch',
  'network-surface',
  'ruled-surface',
  'blend-surface',
  'band-surface',
  'align',
  'distribute',
  'center-between-faces',
  'midplane',
  'three-point-plane',
  'loft',
  'surface-loft',
  'gusset',
]);

/** Returns true when a command requires accumulating 2+ sketch profiles (so plain clicks toggle/add profiles, #1144). */
export function isMultiProfileCommand(commandId: string | null | undefined): boolean {
  return typeof commandId === 'string' && MULTI_PROFILE_ACTIVE_COMMANDS.has(commandId);
}

/** Returns true when an armed Command-First prerequisite (`notice.inputPick`) requires accumulating 2+ 3D entities without holding Shift (#1169). */
export function isMultiEntityInputPickCommand(commandId: string | null | undefined): boolean {
  return typeof commandId === 'string' && MULTI_ENTITY_INPUT_PICK_COMMANDS.has(commandId);
}

/** Returns true when finished 2D sketch profiles should remain visible and pickable in the 3D viewport. */
export function shouldKeepProfilesVisibleForActiveCommand(commandId: string | null | undefined): boolean {
  return typeof commandId === 'string' && PROFILE_VISIBLE_ACTIVE_COMMANDS.has(commandId);
}

export type ActiveProfilePickResolution =
  | { readonly kind: 'select' }
  | { readonly kind: 'retarget'; readonly selection: Selection; readonly active: Active }
  | { readonly kind: 'reject' };

/**
 * Resolves a finished 2D sketch profile click in the 3D viewport when a command may be active (#335, #1144):
 * - If no command is active, perform normal selection.
 * - If an active profile command accepts the new selection, retarget both selection & active HUD atomically.
 * - For multi-profile commands (`loft`, `surface-loft`), allow staging 1 profile in `active.ctx.selection`
 *   while awaiting the 2nd profile instead of rejecting the 1st click!
 */
export function resolveActiveProfilePick(
  active: Active | null,
  computeNext: (prev: Selection) => Selection,
): ActiveProfilePickResolution {
  if (!active) return { kind: 'select' };
  const nextSelection = computeNext(active.ctx.selection);
  const retargeted = retargetActiveProfileSelection(active, nextSelection);
  if (retargeted) {
    return { kind: 'retarget', selection: nextSelection, active: retargeted };
  }
  if (isMultiProfileCommand(active.cmd.id) && ((nextSelection.sketches?.length ?? 0) > 0 || nextSelection.faces.length > 0)) {
    return {
      kind: 'retarget',
      selection: nextSelection,
      active: {
        ...active,
        ctx: { ...active.ctx, selection: nextSelection },
      },
    };
  }
  if (shouldKeepProfilesVisibleForActiveCommand(active.cmd.id)) {
    return { kind: 'reject' };
  }
  return { kind: 'select' };
}

/**
 * Re-targets an active profile-based feature HUD (`extrude`, `revolve`, `thin-extrude`, etc.)
 * when the user clicks a finished 2D sketch profile or region in the 3D viewport (Command-First workflow).
 * Returns a fresh `Active` state ready for re-preview, or `null` if the command does not accept profile retargeting.
 */
export function retargetActiveProfileSelection(active: Active, nextSelection: Selection): Active | null {
  if (!shouldKeepProfilesVisibleForActiveCommand(active.cmd.id)) return null;
  if (!nextSelection.sketches?.length) return null;

  const nextCtx = { ...active.ctx, selection: nextSelection };
  const avail = active.cmd.available(nextCtx);
  if (!avail.ok) return null;

  const defaults: Values = active.cmd.defaults ? active.cmd.defaults(nextCtx) : {};
  // Preserve user-edited scalar parameters (depth, angle, thickness, op) across profile re-picks.
  const preserved: Values = {};
  for (const key of ['h', 'h2', 'height', 'distance', 'depth', 'd', 't', 'deg', 'deg2', 'direction', 'op', 'draft', 'thickness', 'wall', 'side', 'symmetric']) {
    if (active.values[key] !== undefined && key in defaults) {
      preserved[key] = active.values[key];
    }
  }

  return {
    ...active,
    ctx: nextCtx,
    values: { ...defaults, ...preserved },
    preview: 'busy',
    error: undefined,
    extrudeResult: undefined,
  };
}

const HOLE_PLANE_AXES: Readonly<Record<'x' | 'y' | 'z', readonly [number, number]>> = {
  x: [1, 2],
  y: [0, 2],
  z: [0, 1],
};

function cardinalAxisFromVector(v: readonly [number, number, number]): 'x' | 'y' | 'z' | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!(len > 1e-9)) return null;
  const ux = Math.abs(v[0]) / len;
  const uy = Math.abs(v[1]) / len;
  const uz = Math.abs(v[2]) / len;
  const TOL = 1 - 1e-4;
  if (ux >= TOL) return 'x';
  if (uy >= TOL) return 'y';
  if (uz >= TOL) return 'z';
  return null;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/**
 * Resolves 3D viewport reference picks for active Hole (concentric arc/circle/cylinder snap) and
 * Linear / Circular Pattern (straight-edge direction & cylindrical-face / circle-edge axis + pivot) commands (#1173).
 */
export function resolveActiveFeatureViewportPick(
  commandId: string,
  ctx: Ctx,
  values: Values,
  hit: { readonly face: FaceRef | null; readonly edge: EdgeRef | null },
): Values | null {
  if (commandId === 'hole') {
    const entrySel = ctx.selection.faces[0];
    const entryFace = entrySel ? ctx.bodies[entrySel.body]?.mesh.faces[entrySel.face] : undefined;
    const entryAxis = entryFace?.kind === 'plane' ? cardinalAxisFromVector(entryFace.normal) : null;
    if (!entryAxis) return null;
    const [ia, ib] = HOLE_PLANE_AXES[entryAxis];

    let center3D: readonly [number, number, number] | null = null;
    if (hit.edge) {
      const edge = ctx.bodies[hit.edge.body]?.mesh.edges?.[hit.edge.edge];
      if (edge?.nativeCircle?.centre) {
        center3D = edge.nativeCircle.centre;
      } else if (edge?.faces) {
        for (const fIdx of edge.faces) {
          const adj = ctx.bodies[hit.edge.body]?.mesh.faces[fIdx];
          if (adj?.exact?.kind === 'cylinder') {
            center3D = adj.exact.c;
            break;
          }
        }
      }
    }
    if (!center3D && hit.face) {
      const pickedFace = ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face];
      if (pickedFace?.exact?.kind === 'cylinder' && cardinalAxisFromVector(pickedFace.exact.a) === entryAxis) {
        center3D = pickedFace.exact.c;
      }
    }
    if (!center3D) return null;
    const cx = round4(center3D[ia]);
    const cy = round4(center3D[ib]);
    return {
      ...values,
      x: cx,
      y: cy,
      ...(values.pat === 'circle' ? { qa: cx, qb: cy } : {}),
    };
  }

  if (commandId === 'linear-pattern') {
    if (!hit.edge) return null;
    const edge = ctx.bodies[hit.edge.body]?.mesh.edges?.[hit.edge.edge];
    if (!edge?.straight) return null;
    const axis = (edge.axis === 'x' || edge.axis === 'y' || edge.axis === 'z')
      ? edge.axis
      : cardinalAxisFromVector([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
    if (!axis) return null;
    if (values.result === 'join-plate' && axis === 'z') return null;
    const nextAxis2 = String(values.axis2 ?? '') === axis ? (axis === 'x' ? 'y' : 'x') : values.axis2;
    return {
      ...values,
      axis,
      ...(nextAxis2 !== undefined ? { axis2: nextAxis2 } : {}),
    };
  }

  if (commandId === 'circular-pattern') {
    if (hit.face) {
      const pickedFace = ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face];
      if (pickedFace?.exact?.kind === 'cylinder') {
        const axis = cardinalAxisFromVector(pickedFace.exact.a);
        if (!axis) return null;
        const c = pickedFace.exact.c;
        return {
          ...values,
          axis,
          ...(axis === 'z' ? { px: round4(c[0]), py: round4(c[1]) } : {}),
        };
      }
    }
    if (hit.edge) {
      const edge = ctx.bodies[hit.edge.body]?.mesh.edges?.[hit.edge.edge];
      if (edge?.nativeCircle) {
        const axis = cardinalAxisFromVector(edge.nativeCircle.normal);
        if (!axis) return null;
        const c = edge.nativeCircle.centre;
        return {
          ...values,
          axis,
          ...(axis === 'z' ? { px: round4(c[0]), py: round4(c[1]) } : {}),
        };
      }
      if (edge?.straight) {
        const axis = (edge.axis === 'x' || edge.axis === 'y' || edge.axis === 'z')
          ? edge.axis
          : cardinalAxisFromVector([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
        if (!axis) return null;
        return {
          ...values,
          axis,
          ...(axis === 'z' ? { px: round4(edge.a[0]), py: round4(edge.a[1]) } : {}),
        };
      }
    }
  }

  return null;
}
