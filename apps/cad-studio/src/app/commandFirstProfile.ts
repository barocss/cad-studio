import type { Selection, Values } from '@barocss/cad-model/app';
import type { Active } from './commandState';
import type { PrereqKind } from './commandPrereq';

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

/**
 * Commands that require picking 2+ 3D targets (bodies, faces, edges, vertices, or open surfaces)
 * before launching (#1169). Plain viewport clicks accumulate/toggle targets without requiring Shift.
 */
export const MULTI_TARGET_PICK_COMMANDS: ReadonlySet<string> = new Set([
  'union',
  'difference',
  'subtract',
  'intersect',
  'combine',
  'boolean-union',
  'boolean-subtract',
  'boolean-intersect',
  'sew',
  'surface-patch',
  'patch',
  'align',
  'midplane',
  'plane-midplane',
  'three-point-plane',
  'plane-3-point',
  'plane-3point',
  '3-point-plane',
  'loft',
  'surface-loft',
  'blend',
  'boundary-surface',
  'face-fillet',
  'full-round',
  'fit-pair',
  'frame-miter',
  'frame-cope',
  'gusset',
  'replace-face',
  'center-between-faces',
  'place-on-face',
  'snap-move',
]);

/** Returns true when a command requires accumulating 2+ sketch profiles (so plain clicks toggle/add profiles, #1144). */
export function isMultiProfileCommand(commandId: string | null | undefined): boolean {
  return typeof commandId === 'string' && MULTI_PROFILE_ACTIVE_COMMANDS.has(commandId);
}

/**
 * Returns true when an armed Command-First input-pick command requires multiple 3D targets
 * (`bodies`, `multi`, `loop`, or known multi-target command IDs) so plain clicks toggle/accumulate
 * without requiring Shift (#1169).
 */
export function isMultiTargetPickCommand(
  commandId: string | null | undefined,
  prereqKind?: PrereqKind | null,
): boolean {
  if (prereqKind === 'bodies' || prereqKind === 'multi' || prereqKind === 'loop') return true;
  if (isMultiProfileCommand(commandId)) return true;
  return typeof commandId === 'string' && MULTI_TARGET_PICK_COMMANDS.has(commandId);
}

/**
 * Toggles an open face on `targetBody` for an active `shell` HUD without requiring Shift (#1169),
 * matching Fillet / Chamfer / Loft toggle-accumulation ergonomics.
 * Returns `null` when the clicked face belongs to a different body.
 */
export function toggleShellOpenFaceSelection(
  prevSelection: Selection,
  targetBody: number,
  face: { readonly body: number; readonly face: number },
): Selection | null {
  if (face.body !== targetBody) return null;
  const prevFaces = prevSelection.faces;
  const exists = prevFaces.some(f => f.body === face.body && f.face === face.face);
  const nextFaces = exists
    ? prevFaces.filter(f => !(f.body === face.body && f.face === face.face))
    : [...prevFaces, { body: face.body, face: face.face }];
  return {
    faces: nextFaces,
    edges: [],
    bodies: nextFaces.length > 0 ? [] : [targetBody],
  };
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
