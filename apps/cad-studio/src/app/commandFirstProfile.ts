import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Selection, Values } from '@barocss/cad-model/app';
import type { Active } from './commandState';
import type { PrereqKind } from './commandPrereq';
import { resolveSketchNodePlane } from './splitToolPicker';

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
  'split',
  'curve-body-pattern',
  'frame',
]);

export const MULTI_PROFILE_ACTIVE_COMMANDS: ReadonlySet<string> = new Set([
  'loft',
  'surface-loft',
]);

/**
 * Commands whose active HUD supports accumulating multiple closed regions of the same sketch
 * by plain viewport clicking without requiring Shift (#1191).
 */
export const MULTI_REGION_ACTIVE_COMMANDS: ReadonlySet<string> = new Set([
  'extrude',
  'revolve',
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
  'pivot-face',
  'transform-face',
  'tab-and-slot',
  'sheet-path-flange',
  'center-between-faces',
  'place-on-face',
  'snap-move',
]);

/** Returns true when a command requires accumulating 2+ sketch profiles (so plain clicks toggle/add profiles, #1144). */
export function isMultiProfileCommand(commandId: string | null | undefined): boolean {
  return typeof commandId === 'string' && MULTI_PROFILE_ACTIVE_COMMANDS.has(commandId);
}

/** Returns true when a command supports accumulating multiple closed regions of the same sketch without Shift (#1191). */
export function isMultiRegionCommand(commandId: string | null | undefined): boolean {
  return typeof commandId === 'string' && MULTI_REGION_ACTIVE_COMMANDS.has(commandId);
}

/**
 * Pure multi-region toggle/accumulation transition for a closed profile region click (#1191).
 * - Plain click in idle (`accumulate = false`) selects `[region]` on `sketchId`.
 * - Shift+Click in idle or plain click during active `Extrude`/`Revolve` (`accumulate = true`):
 *   - On the same sketch: toggles `region` in `profileRegions.indices`, deduplicated and sorted ascending.
 *   - On a different sketch: switches cleanly to `{ sketch: sketchId, indices: [region] }`.
 *   - If toggling removes the last remaining region, returns an empty selection (idle deselects to 0;
 *     active `Extrude`/`Revolve` HUD rejects empty via `resolveActiveProfilePick`, preserving 1 minimum).
 */
export function toggleProfileRegionSelection(
  prev: Selection,
  sketchId: number,
  region: number,
  accumulate: boolean,
): Selection {
  if (!Number.isSafeInteger(region) || region < 0) {
    return { faces: [], edges: [], bodies: [] };
  }
  const sameSketch = prev.profileRegions?.sketch === sketchId;
  const base = accumulate && sameSketch
    ? [...new Set(prev.profileRegions!.indices.filter(i => Number.isSafeInteger(i) && i >= 0))]
    : [];
  const toggled = base.includes(region)
    ? base.filter(i => i !== region)
    : [...base, region];
  const indices = [...new Set(toggled)].sort((a, b) => a - b);
  if (indices.length === 0) {
    return { faces: [], edges: [], bodies: [] };
  }
  return {
    faces: [],
    edges: [],
    bodies: [],
    sketches: [sketchId],
    profileRegions: { sketch: sketchId, indices },
  };
}

/**
 * Restores `profileRegions` selection when editing a committed multi-region `extrude` or `revolve`
 * node from the History tree (#1191).
 */
export function restoreMultiRegionSelectionForNode(
  node: ModelNode | undefined,
  ownerBodyIdx: number,
): Selection | null {
  if (!node || (node.kind !== 'extrude' && node.kind !== 'revolve')) return null;
  const rawRegions = Array.isArray(node.regions) && node.regions.length > 0
    ? node.regions
    : typeof node.region === 'number' && Number.isSafeInteger(node.region) && node.region >= 0
      ? [node.region]
      : null;
  if (!rawRegions) return null;
  const indices = [...new Set(rawRegions.filter(i => Number.isSafeInteger(i) && i >= 0))].sort((a, b) => a - b);
  if (indices.length === 0) return null;
  return {
    faces: [],
    edges: [],
    bodies: ownerBodyIdx >= 0 ? [ownerBodyIdx] : [],
    sketches: [node.sketch],
    profileRegions: { sketch: node.sketch, indices },
  };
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
const FRAME_SKETCH_CARRIER_KEY = '__frame_sketch_edges__';

/**
 * Extracts straight 3D line segments from a 2D sketch node so `frame` (`skeleton === 'edges'`)
 * can accept an open or closed straight-edge sketch clicked in the Browser Tree or 3D viewport (#1394).
 */
export function extractStraightSketchEdges3D(
  doc: StudioDoc,
  sketchIndex: number,
): Array<{ readonly a: [number, number, number]; readonly b: [number, number, number] }> {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch' || node.suppressed) return [];
  const plane = resolveSketchNodePlane(doc, sketchIndex);
  const ux = plane.xAxis;
  const n = plane.normal;
  const vy: [number, number, number] = [
    n[1] * ux[2] - n[2] * ux[1],
    n[2] * ux[0] - n[0] * ux[2],
    n[0] * ux[1] - n[1] * ux[0],
  ];
  const to3D = (u: number, v: number): [number, number, number] => [
    plane.origin[0] + ux[0] * u + vy[0] * v,
    plane.origin[1] + ux[1] * u + vy[1] * v,
    plane.origin[2] + ux[2] * u + vy[2] * v,
  ];
  const out: Array<{ readonly a: [number, number, number]; readonly b: [number, number, number] }> = [];
  const seen = new Set<string>();
  const pushSeg = (u0: unknown, v0: unknown, u1: unknown, v1: unknown) => {
    const x0 = Number(u0), y0 = Number(v0), x1 = Number(u1), y1 = Number(v1);
    if (![x0, y0, x1, y1].every(Number.isFinite)) return;
    if (Math.hypot(x1 - x0, y1 - y0) <= 1e-6) return;
    const k0 = `${Math.round(x0 * 1e4)},${Math.round(y0 * 1e4)}`;
    const k1 = `${Math.round(x1 * 1e4)},${Math.round(y1 * 1e4)}`;
    const edgeKey = k0 < k1 ? `${k0}|${k1}` : `${k1}|${k0}`;
    if (seen.has(edgeKey)) return;
    seen.add(edgeKey);
    out.push({ a: to3D(x0, y0), b: to3D(x1, y1) });
  };
  if (node.profile === 'loop' && Array.isArray(node.segments)) {
    for (const seg of node.segments) {
      if (seg.kind === 'line' && seg.start && seg.end) {
        pushSeg(seg.start[0], seg.start[1], seg.end[0], seg.end[1]);
      }
    }
  } else if (node.profile === 'polygon' && Array.isArray(node.points) && node.points.length >= 2) {
    const isClosed = (node as { closed?: boolean }).closed !== false && node.points.length >= 3;
    const segCount = isClosed ? node.points.length : node.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = node.points[i];
      const b = node.points[(i + 1) % node.points.length];
      if (a && b) pushSeg(a[0], a[1], b[0], b[1]);
    }
  } else if (node.profile === 'rectangle' && node.min && node.max) {
    const [x0, y0] = node.min;
    const [x1, y1] = node.max;
    pushSeg(x0, y0, x1, y0);
    pushSeg(x1, y0, x1, y1);
    pushSeg(x1, y1, x0, y1);
    pushSeg(x0, y1, x0, y0);
  }
  return out;
}

export function resolveActiveProfilePick(
  active: Active | null,
  computeNext: (prev: Selection) => Selection,
): ActiveProfilePickResolution {
  if (!active) return { kind: 'select' };
  if (active.cmd.id === 'frame' && active.values.skeleton === 'edges') {
    const picked = computeNext({ faces: [], edges: [], bodies: [] });
    const sketchIdx = picked.sketches?.[0];
    if (typeof sketchIdx === 'number' && Number.isInteger(sketchIdx)) {
      const segs = extractStraightSketchEdges3D(active.ctx.doc, sketchIdx);
      if (segs.length > 0) {
        const baseBodies = active.ctx.bodies.filter(b => b.key !== FRAME_SKETCH_CARRIER_KEY);
        const carrierIdx = baseBodies.length;
        const syntheticEdges = segs.map((s, idx) => ({
          name: `sketch_${sketchIdx}_edge_${idx}`,
          a: s.a,
          b: s.b,
          straight: true,
        }));
        const carrierBody = {
          key: FRAME_SKETCH_CARRIER_KEY,
          mesh: {
            positions: new Float32Array(0),
            normals: new Float32Array(0),
            indices: new Uint32Array(0),
            faceOfVertex: new Int32Array(0),
            faces: [],
            edges: syntheticEdges,
            bounds: { min: [0, 0, 0], max: [0, 0, 0] },
          },
        } as unknown as BodyResult;
        const nextEdges = syntheticEdges.map((_, edge) => ({ body: carrierIdx, edge }));
        const frameCtxSelection: Selection = {
          faces: [],
          edges: nextEdges,
          bodies: [],
          sketches: [sketchIdx],
        };
        // Keep synthetic carrier edge indices strictly inside `active.ctx.selection` so global
        // studio `selection.edges` never references an out-of-bounds body index in real `bodies` (#1451).
        const studioSelection: Selection = {
          faces: [],
          edges: [],
          bodies: [],
          sketches: [sketchIdx],
        };
        return {
          kind: 'retarget',
          selection: studioSelection,
          active: {
            ...active,
            ctx: {
              ...active.ctx,
              bodies: [...baseBodies, carrierBody],
              selection: frameCtxSelection,
            },
            preview: 'busy',
            error: undefined,
          },
        };
      }
    }
    return { kind: 'reject' };
  }
  if (active.cmd.id === 'split' && active.values.toolKind === 'sketch') {
    const picked = computeNext({ faces: [], edges: [], bodies: [] });
    const sketchIdx = picked.sketches?.[0];
    if (typeof sketchIdx === 'number' && Number.isInteger(sketchIdx)) {
      return {
        kind: 'retarget',
        selection: active.ctx.selection,
        active: {
          ...active,
          values: { ...active.values, toolSketch: sketchIdx },
          preview: 'busy',
          error: undefined,
        },
      };
    }
    return { kind: 'reject' };
  }
  if (active.cmd.id === 'curve-body-pattern') {
    const picked = computeNext({ faces: [], edges: [], bodies: [] });
    const sketchIdx = picked.sketches?.[0];
    if (typeof sketchIdx === 'number' && Number.isInteger(sketchIdx)) {
      return {
        kind: 'retarget',
        selection: active.ctx.selection,
        active: {
          ...active,
          values: { ...active.values, guide: `sketch:${sketchIdx}` },
          preview: 'busy',
          error: undefined,
        },
      };
    }
    return { kind: 'reject' };
  }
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
  // Preserve user-edited scalar parameters (depth, angle, thickness, op, revolve axis) across profile re-picks.
  const preserved: Values = {};
  const sameSketch = active.ctx.selection.sketches?.length === 1
    && nextSelection.sketches?.length === 1
    && active.ctx.selection.sketches[0] === nextSelection.sketches[0];
  for (const key of ['h', 'h2', 'height', 'distance', 'depth', 'd', 't', 'deg', 'deg2', 'direction', 'op', 'draft', 'thickness', 'wall', 'side', 'symmetric', 'axis', 'axisOffset']) {
    if (active.values[key] !== undefined && key in defaults) {
      preserved[key] = active.values[key];
    }
  }
  if (sameSketch && active.values.axis === 'edge') {
    for (const key of ['axis', 'ox', 'oy', 'dx', 'dy', 'edgeName', 'sourceFeature']) {
      if (active.values[key] !== undefined) {
        preserved[key] = active.values[key];
      }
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
