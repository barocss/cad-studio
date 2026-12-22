import { commands, selectedBodies, type Command, type Ctx } from '@barocss/cad-model/app';
import { selectedCutPatternSource } from './cutPatternSource';
import { CHAMFER_ALL_LAUNCHER, FILLET_ALL_LAUNCHER, FILLET_LAUNCHER, filletLaunchAvailability } from './filletFamily';
import { resolveStudioCommand } from './directFaceRevolve';
import { studioCommandAvailability } from './starterCatalogs';
import { isStudioCommandQualified } from './studioCapabilityGate';

const findCmd = (id: string) => resolveStudioCommand(commands.find(command => command.id === id)!);

const sketch = findCmd('sketch');
const extrude = findCmd('extrude');
const revolve = findCmd('revolve');
const loft = findCmd('loft');
const hole = findCmd('hole');
const fillet = findCmd('fillet');
const chamfer = findCmd('chamfer');
const offsetFace = findCmd('offset-face');
const deleteFace = commands.find(command => command.id === 'delete-face');
const splitBody = commands.find(command => command.id === 'split');
const shell = findCmd('shell');
const mirror = findCmd('mirror');
const move = findCmd('move');
const linearPattern = findCmd('linear-pattern');
const linearFeaturePattern = findCmd('linear-feature-pattern');
const circularFeaturePattern = findCmd('circular-feature-pattern');
const duplicate = commands.find(command => command.id === 'duplicate');
const align = findCmd('align');
const distribute = findCmd('distribute');
const centerBetweenFaces = findCmd('center-between-faces');
const snapMove = findCmd('snap-move');
const union = findCmd('union');
const difference = findCmd('difference');
const subtractKeepTool = findCmd('subtract-keep-tool');
const intersect = findCmd('intersect');
const interference = findCmd('interference');
const planeAlongPath = findCmd('plane-along-path');
const convertMeshToCad = findCmd('convert-mesh-to-cad');
const fitMeshSection = findCmd('fit-mesh-section');
const tangentPlane = findCmd('tangent-plane');
const planeAtAngle = findCmd('plane-at-angle');
const threePointPlane = findCmd('three-point-plane');
const midplane = findCmd('midplane');
const offsetPlane = findCmd('offset-plane');
const constructPoint = findCmd('construct-point');
const constructAxis = findCmd('construct-axis');

/** Backward-compatible primary model commands (always Sketch + Extrude). */
export const primaryModelCommands = [sketch, extrude] as const;

/** The boolean commands exposed via the Design rail's Boolean slot and 2-body chips. */
export const BOOLEAN_COMMANDS: readonly Command[] = [union, difference, subtractKeepTool, intersect];

/** The construction plane, point, and axis commands exposed in the Design rail's Construction menu. */
export const CONSTRUCTION_PLANE_COMMANDS: readonly Command[] = [
  offsetPlane,
  planeAlongPath,
  tangentPlane,
  planeAtAngle,
  threePointPlane,
  midplane,
  constructPoint,
  constructAxis,
];

/**
 * Tier-1 Design Quick Rail: 6 essential commands (#934):
 * Sketch, Extrude, Revolve, Hole, Fillet/Chamfer, Boolean.
 */
export const DESIGN_QUICK_COMMANDS: readonly Command[] = [
  sketch,
  extrude,
  revolve,
  hole,
  FILLET_LAUNCHER,
  union,
];

/** Reuse command availability after checking that the current selection owns the picked entities. */
export function contextualModelCommand(ctx: Ctx, current: boolean) {
  const { faces, edges, bodies, vertices, sketches } = ctx.selection;
  if (!current || ctx.direct?.length || bodies.length || vertices?.length || sketches?.length) return;
  if (!edges.length && faces.length === 1) {
    const face = faces[0];
    const body = ctx.bodies[face.body];
    if (body && body.mesh.faces[face.face] && hole.available(ctx).ok) return hole;
  }
  if (!faces.length && edges.length) {
    const body = ctx.bodies[edges[0].body];
    if (body && body.family !== 'faceted' && !body.band && body.role !== 'infill'
      && edges.every(edge => edge.body === edges[0].body && body.mesh.edges[edge.edge])
      && fillet.available(ctx).ok) return fillet;
  }
}

export interface ContextualActionChip {
  readonly command: Command;
  readonly label: string;
}

const EMPTY_CHIPS: ContextualActionChip[] = [];

const GATED_CHIP_IDS = new Set([
  'extrude',
  'hole',
  'shell',
  'offset-face',
  'fillet',
  'chamfer',
  'surface-extrude',
  'ruled-surface',
]);

/**
 * Floating Contextual Action Chips for the center viewport (#934):
 * Expands `contextualModelCommand` for face, edge, 2-body, and 1-body selections.
 */
export function contextualActionChips(ctx: Ctx, current: boolean): ContextualActionChip[] {
  if (!current || ctx.direct?.length) return EMPTY_CHIPS;
  const { faces, edges, bodies, vertices, sketches } = ctx.selection;

  const chips: ContextualActionChip[] = [];
  const pushIfAvailable = (cmd: Command | undefined, label = cmd?.label ?? '') => {
    if (!cmd) return;
    const ok = GATED_CHIP_IDS.has(cmd.id) ? isStudioCommandQualified(ctx, cmd) : cmd.available(ctx).ok;
    if (ok) chips.push({ command: cmd, label });
  };

  if (sketches?.length) {
    if (faces.length >= 1 && !edges.length && !bodies.length && !vertices?.length) {
      pushIfAvailable(loft, 'Loft');
    } else if (!faces.length && !edges.length && !bodies.length && !vertices?.length) {
      if (sketches.length === 1) {
        pushIfAvailable(extrude, 'Extrude');
        pushIfAvailable(revolve, 'Revolve');
      } else {
        pushIfAvailable(loft, 'Loft');
      }
    }
    return chips;
  }

  // Vertices or vertex+edge(s) across bodies -> Snap Move / Copy
  if (vertices?.length) {
    const snapLabel = vertices.length + edges.length >= 3 ? 'Snap Copy' : 'Snap Move';
    if (!faces.length && !bodies.length && (
      (vertices.length >= 2 && vertices.slice(1).every(v => v.body !== vertices[0].body) && edges.every(e => e.body !== vertices[0].body))
      || (vertices.length === 1 && edges.length >= 1 && edges.every(e => e.body !== vertices[0].body))
    )) {
      pushIfAvailable(snapMove, snapLabel);
    }
    return chips;
  }

  // Two faces -> Align (distinct bodies) or Center Between Faces / Midplane (same body); two or more flat faces -> Loft
  if (!edges.length && !bodies.length && faces.length >= 2) {
    if (faces.length === 2) {
      if (faces[0].body !== faces[1].body) {
        pushIfAvailable(align, 'Align');
      } else {
        pushIfAvailable(centerBetweenFaces, 'Center Between Faces');
      }
    }
    if (faces.length === 2 && faces[0].body === faces[1].body) {
      const b0 = ctx.bodies[faces[0].body];
      if (b0?.mesh.faces[faces[0].face]?.kind === 'plane' && b0?.mesh.faces[faces[1].face]?.kind === 'plane') {
        pushIfAvailable(midplane, 'Midplane');
      }
      pushIfAvailable(deleteFace, 'Delete Face');
    }
    pushIfAvailable(loft, 'Loft');
    if (chips.length) return chips;
  }

  // One explicitly selected body + two opposing faces -> Center Between Faces
  if (!edges.length && bodies.length === 1 && faces.length === 2) {
    pushIfAvailable(centerBetweenFaces, 'Center Between Faces');
    return chips;
  }
  const pickedBodies = selectedBodies(ctx.selection);

  // Single face selected -> Extrude, Revolve, Offset Face, Shell, Hole, Sketch on Face, Delete Face (Heal), Split by Face (#175)
  if (!edges.length && !bodies.length && faces.length === 1) {
    const face = faces[0];
    const body = ctx.bodies[face.body];
    const mf = body?.mesh.faces[face.face];
    if (!body || !mf) return EMPTY_CHIPS;
    pushIfAvailable(extrude, 'Extrude');
    if (mf.kind === 'plane') pushIfAvailable(revolve, 'Revolve');
    pushIfAvailable(offsetFace, 'Offset Face');
    pushIfAvailable(shell, 'Shell');
    pushIfAvailable(hole, 'Hole');
    pushIfAvailable(sketch, 'Sketch on Face');
    pushIfAvailable(deleteFace, 'Delete Face');
    if (mf.kind === 'plane') pushIfAvailable(splitBody, 'Split by Face');
    if (mf.kind === 'curved') pushIfAvailable(tangentPlane, 'Tangent plane');
    if (selectedCutPatternSource(ctx) !== null) {
      pushIfAvailable(linearFeaturePattern, 'Linear Pattern');
      pushIfAvailable(circularFeaturePattern, 'Circular Pattern');
    }
    return chips;
  }

  // Two or more edges across bodies -> Snap Move / Copy
  if (!faces.length && !bodies.length && edges.length >= 2 && edges.slice(1).every(e => e.body !== edges[0].body)) {
    pushIfAvailable(snapMove, edges.length >= 3 ? 'Snap Copy' : 'Snap Move');
    return chips;
  }

  // Edge(s) selected -> Fillet, Chamfer (Pipe, Sweep, Edit Source Sketch & Copy Curve are added in Selection Action Pill #174)
  if (!faces.length && !bodies.length && edges.length > 0) {
    const body = ctx.bodies[edges[0].body];
    if (!body || body.family === 'faceted' || body.band || body.role === 'infill') return EMPTY_CHIPS;
    if (!edges.every(edge => edge.body === edges[0].body && body.mesh.edges[edge.edge])) return EMPTY_CHIPS;
    pushIfAvailable(fillet, 'Fillet');
    pushIfAvailable(chamfer, 'Chamfer');
    if (edges.length === 1 && selectedCutPatternSource(ctx) !== null) {
      pushIfAvailable(linearFeaturePattern, 'Linear Pattern');
      pushIfAvailable(circularFeaturePattern, 'Circular Pattern');
    }
    return chips;
  }

  // Two bodies selected -> Union, Subtract, Intersect, Align, Clash
  if (!faces.length && !edges.length && pickedBodies.length === 2) {
    if (!pickedBodies.every(idx => Boolean(ctx.bodies[idx]))) return EMPTY_CHIPS;
    pushIfAvailable(union, 'Union');
    pushIfAvailable(difference, 'Subtract');
    pushIfAvailable(intersect, 'Intersect');
    pushIfAvailable(align, 'Align');
    pushIfAvailable(interference, 'Clash');
    return chips;
  }

  // Three or more bodies selected -> Align, Distribute
  if (!faces.length && !edges.length && pickedBodies.length >= 3) {
    if (!pickedBodies.every(idx => Boolean(ctx.bodies[idx]))) return EMPTY_CHIPS;
    pushIfAvailable(align, 'Align');
    pushIfAvailable(distribute, 'Distribute');
    return chips;
  }

  // Single body selected -> Convert to B-Rep / Fit Section (if faceted mesh), plus Move, Fillet All, Chamfer All, Mirror, Pattern, Duplicate
  if (!faces.length && !edges.length && pickedBodies.length === 1) {
    const pickedBody = ctx.bodies[pickedBodies[0]];
    if (!pickedBody) return EMPTY_CHIPS;
    if (pickedBody.family === 'faceted') {
      pushIfAvailable(convertMeshToCad, 'Convert to B-Rep');
      pushIfAvailable(fitMeshSection, 'Fit Section');
    }
    pushIfAvailable(move, 'Move');
    if (filletLaunchAvailability(ctx, 'edge').ok) chips.push({ command: FILLET_ALL_LAUNCHER, label: 'Fillet All' });
    if (studioCommandAvailability(chamfer, ctx).ok) chips.push({ command: CHAMFER_ALL_LAUNCHER, label: 'Chamfer All' });
    pushIfAvailable(mirror, 'Mirror');
    pushIfAvailable(linearPattern, 'Pattern');
    if (ctx.rectangularCutSource || selectedCutPatternSource(ctx) !== null) {
      pushIfAvailable(linearFeaturePattern, 'Linear Feature Pattern');
      pushIfAvailable(circularFeaturePattern, 'Circular Feature Pattern');
    }
    pushIfAvailable(duplicate, 'Duplicate');
    return chips;
  }

  return chips;
}

const SKETCH_PRIORITY_IDS: readonly string[] = ['extrude', 'revolve', 'loft', 'sweep-curve'];
const FACE_PRIORITY_IDS: readonly string[] = ['sketch', 'extrude', 'revolve', 'hole', 'shell', 'offset-face', 'delete-face', 'split', 'offset-plane', 'draft', 'tangent-plane'];
const EDGE_PRIORITY_IDS: readonly string[] = ['fillet', 'chamfer', 'ruled-surface', 'plane-along-path'];
const TWO_BODY_PRIORITY_IDS: readonly string[] = ['union', 'difference', 'intersect', 'align', 'interference'];
const ONE_BODY_PRIORITY_IDS: readonly string[] = ['move', 'mirror', 'linear-pattern', 'circular-pattern', 'shell', 'rotate', 'scale'];
const EMPTY_PRIORITY_IDS: readonly string[] = [];

/** Priority ordering for right-click ContextMenu commands matching contextualActionChips frequency. */
export function contextualCommandPriority(ctx: Ctx): readonly string[] {
  const { faces, edges, bodies, sketches } = ctx.selection;
  if (sketches?.length) return SKETCH_PRIORITY_IDS;
  if (!edges.length && !bodies.length && faces.length === 1) {
    return FACE_PRIORITY_IDS;
  }
  if (!faces.length && !bodies.length && edges.length > 0) {
    return EDGE_PRIORITY_IDS;
  }
  const pickedBodies = selectedBodies(ctx.selection);
  if (!faces.length && !edges.length && pickedBodies.length === 2) {
    return TWO_BODY_PRIORITY_IDS;
  }
  if (!faces.length && !edges.length && pickedBodies.length === 1) {
    return ONE_BODY_PRIORITY_IDS;
  }
  return EMPTY_PRIORITY_IDS;
}
