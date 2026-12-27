import {
  refOf,
  resolveFaceSourceFeature,
  selectedBodies,
  type Selection,
} from '@barocss/cad-model/app';
import {
  featureLabel,
  resolveDim,
  type Dim,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioMessageKey } from '../i18n/studioI18n';

export type FeatureHeroParamKey =
  | 'height'
  | 'angle'
  | 'radius'
  | 'distance'
  | 'thickness'
  | 'diameter'
  | 'depth'
  | 'factor'
  | 'scaleX'
  | 'scaleY'
  | 'scaleZ';

export interface FeatureHeroParam {
  readonly key: FeatureHeroParamKey;
  readonly labelKey: StudioMessageKey;
  readonly value: number;
  readonly unit: 'mm' | '°' | '×';
  readonly min: number;
  readonly max?: number;
  readonly step: number;
  /** False when the underlying Dim is a symbolic expression/parameter so inline numeric edit does not clobber it. */
  readonly editable: boolean;
}

export interface FeatureHeroSummary {
  readonly nodeIndex: number;
  readonly nodeKind: ModelNode['kind'];
  readonly label: string;
  readonly sketchIndex?: number;
  readonly params: readonly FeatureHeroParam[];
}

export type ContextPrimaryActionId =
  | 'sketch'
  | 'extrude'
  | 'revolve'
  | 'hole'
  | 'shell'
  | 'offset-face'
  | 'fillet'
  | 'chamfer'
  | 'edge-pipe'
  | 'select-edge-loop'
  | 'move'
  | 'rotate'
  | 'scale'
  | 'mirror'
  | 'union'
  | 'subtract'
  | 'intersect'
  | 'interference';

export interface ContextPrimaryAction {
  readonly id: ContextPrimaryActionId;
  readonly labelKey: StudioMessageKey;
  readonly primary?: boolean;
}

const PLANAR_FACE_ACTIONS: readonly ContextPrimaryAction[] = Object.freeze([
  Object.freeze({ id: 'sketch', labelKey: 'inspector.action.sketch', primary: true }),
  Object.freeze({ id: 'extrude', labelKey: 'inspector.action.extrude' }),
  Object.freeze({ id: 'hole', labelKey: 'inspector.action.hole' }),
  Object.freeze({ id: 'shell', labelKey: 'inspector.action.shell' }),
]);

const OPEN_PLANAR_FACE_ACTIONS: readonly ContextPrimaryAction[] = Object.freeze([
  Object.freeze({ id: 'sketch', labelKey: 'inspector.action.sketch', primary: true }),
  Object.freeze({ id: 'extrude', labelKey: 'inspector.action.extrude' }),
]);

const CURVED_FACE_ACTIONS: readonly ContextPrimaryAction[] = Object.freeze([
  Object.freeze({ id: 'hole', labelKey: 'inspector.action.hole', primary: true }),
  Object.freeze({ id: 'shell', labelKey: 'inspector.action.shell' }),
  Object.freeze({ id: 'offset-face', labelKey: 'inspector.action.offsetFace' }),
]);

const EDGE_ACTIONS: readonly ContextPrimaryAction[] = Object.freeze([
  Object.freeze({ id: 'fillet', labelKey: 'inspector.action.fillet', primary: true }),
  Object.freeze({ id: 'chamfer', labelKey: 'inspector.action.chamfer' }),
  Object.freeze({ id: 'edge-pipe', labelKey: 'inspector.action.pipe' }),
  Object.freeze({ id: 'select-edge-loop', labelKey: 'inspector.action.selectLoop' }),
]);

const SINGLE_BODY_ACTIONS: readonly ContextPrimaryAction[] = Object.freeze([
  Object.freeze({ id: 'move', labelKey: 'inspector.action.move', primary: true }),
  Object.freeze({ id: 'rotate', labelKey: 'inspector.action.rotate' }),
  Object.freeze({ id: 'scale', labelKey: 'inspector.action.scale' }),
  Object.freeze({ id: 'mirror', labelKey: 'inspector.action.mirror' }),
]);

const MULTI_BODY_ACTIONS: readonly ContextPrimaryAction[] = Object.freeze([
  Object.freeze({ id: 'union', labelKey: 'inspector.action.union', primary: true }),
  Object.freeze({ id: 'subtract', labelKey: 'inspector.action.subtract' }),
  Object.freeze({ id: 'intersect', labelKey: 'inspector.action.intersect' }),
  Object.freeze({ id: 'interference', labelKey: 'inspector.action.interference' }),
]);

const EMPTY_ACTIONS: readonly ContextPrimaryAction[] = Object.freeze([]);

function numericDimValue(dim: Dim | undefined, params: Readonly<Record<string, number>>): { value: number; editable: boolean } | null {
  if (dim === undefined) return null;
  if (typeof dim === 'number') {
    return Number.isFinite(dim) ? { value: dim, editable: true } : null;
  }
  const resolved = resolveDim(dim, params);
  return resolved !== null && Number.isFinite(resolved) ? { value: resolved, editable: false } : null;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Resolves the owning parametric feature and its 1–2 primary driving parameters on 1-click Face or Body selection
 * (UX Overhaul #4: Direct ↔ Parametric Hero Card).
 */
export function resolveSelectedFeatureHero({
  doc,
  bodies,
  selection,
  editNode,
  hasOpenPathSweepCard = false,
}: {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly selection: Selection;
  readonly editNode: number | null;
  readonly hasOpenPathSweepCard?: boolean;
}): FeatureHeroSummary | null {
  if (editNode !== null || hasOpenPathSweepCard) return null;

  let nodeIndex: number | null = null;
  if (selection.faces.length === 1 && !selection.edges.length && !selection.bodies.length && !selection.vertices?.length) {
    const faceSel = selection.faces[0];
    const resolved = resolveFaceSourceFeature(faceSel, bodies, doc);
    const faceBody = bodies[faceSel.body];
    nodeIndex = resolved?.nodeIndex ?? (faceBody ? refOf(faceBody).node : null);
  } else if (selection.bodies.length === 1 && !selection.faces.length && !selection.edges.length && !selection.vertices?.length) {
    const body = bodies[selection.bodies[0]];
    nodeIndex = body ? refOf(body).node : null;
  }

  if (nodeIndex === null || nodeIndex < 0 || nodeIndex >= doc.nodes.length) return null;
  const node = doc.nodes[nodeIndex];
  if (!node || (node as { suppressed?: boolean }).suppressed) return null;
  if (node.kind === 'sweep-curve') return null;

  const parameters = doc.parameters ?? {};
  const params: FeatureHeroParam[] = [];
  let sketchIndex: number | undefined;

  switch (node.kind) {
    case 'extrude': {
      sketchIndex = typeof node.sketch === 'number' ? node.sketch : undefined;
      const h = numericDimValue(node.height, parameters);
      if (h) {
        params.push({
          key: 'height',
          labelKey: node.op === 'cut' ? 'inspector.hero.depth' : 'inspector.hero.height',
          value: round3(h.value),
          unit: 'mm',
          min: 0.1,
          step: 0.5,
          editable: h.editable,
        });
      }
      if (sketchIndex !== undefined) {
        const skNode = doc.nodes[sketchIndex];
        if (skNode?.kind === 'sketch' && skNode.profile === 'circle') {
          const r = numericDimValue(skNode.radius, parameters);
          if (r) {
            params.push({
              key: 'radius',
              labelKey: 'inspector.hero.radius',
              value: round3(r.value),
              unit: 'mm',
              min: 0.1,
              step: 1,
              editable: r.editable,
            });
          }
        }
      }
      break;
    }
    case 'surface-extrude': {
      sketchIndex = typeof node.sketch === 'number' ? node.sketch : undefined;
      const d = numericDimValue(node.distance, parameters);
      if (d) {
        params.push({
          key: 'distance',
          labelKey: 'inspector.hero.depth',
          value: round3(d.value),
          unit: 'mm',
          min: 0.1,
          step: 1,
          editable: d.editable,
        });
      }
      break;
    }
    case 'thicken': {
      const t = numericDimValue(node.thickness, parameters);
      if (t) {
        params.push({
          key: 'thickness',
          labelKey: 'inspector.hero.thickness',
          value: round3(t.value),
          unit: 'mm',
          min: 0.05,
          step: 0.1,
          editable: t.editable,
        });
      }
      break;
    }
    case 'revolve':
    case 'surface-revolve': {
      sketchIndex = typeof node.sketch === 'number' ? node.sketch : undefined;
      if (typeof node.angle === 'number' && Number.isFinite(node.angle)) {
        params.push({
          key: 'angle',
          labelKey: 'inspector.hero.angle',
          value: round3(node.angle),
          unit: '°',
          min: 1,
          max: 360,
          step: 5,
          editable: true,
        });
      }
      break;
    }
    case 'fillet': {
      if ('radius' in node) {
        const r = numericDimValue(node.radius, parameters);
        if (r) {
          params.push({
            key: 'radius',
            labelKey: 'inspector.hero.radius',
            value: round3(r.value),
            unit: 'mm',
            min: 0.05,
            step: 0.1,
            editable: r.editable,
          });
        }
      }
      break;
    }
    case 'chamfer': {
      const d = numericDimValue(node.distance, parameters);
      if (d) {
        params.push({
          key: 'distance',
          labelKey: 'inspector.hero.distance',
          value: round3(d.value),
          unit: 'mm',
          min: 0.05,
          step: 0.1,
          editable: d.editable,
        });
      }
      break;
    }
    case 'shell': {
      const t = numericDimValue(node.thickness, parameters);
      if (t) {
        params.push({
          key: 'thickness',
          labelKey: 'inspector.hero.wall',
          value: round3(t.value),
          unit: 'mm',
          min: 0.05,
          step: 0.1,
          editable: t.editable,
        });
      }
      break;
    }
    case 'hole':
    case 'blind-drill-hole': {
      const r = numericDimValue(node.radius, parameters);
      if (r) {
        params.push({
          key: 'diameter',
          labelKey: 'inspector.hero.diameter',
          value: round3(r.value * 2),
          unit: 'mm',
          min: 0.1,
          step: 0.5,
          editable: r.editable,
        });
      }
      if (node.depth !== undefined) {
        const d = numericDimValue(node.depth, parameters);
        if (d) {
          params.push({
            key: 'depth',
            labelKey: 'inspector.hero.depth',
            value: round3(d.value),
            unit: 'mm',
            min: 0.1,
            step: 1,
            editable: d.editable,
          });
        }
      }
      break;
    }
    case 'draft': {
      if (typeof node.angle === 'number' && Number.isFinite(node.angle)) {
        params.push({
          key: 'angle',
          labelKey: 'inspector.hero.angle',
          value: round3(node.angle),
          unit: '°',
          min: -44,
          max: 44,
          step: 0.5,
          editable: true,
        });
      }
      break;
    }
    case 'rotate': {
      if (typeof node.angle === 'number' && Number.isFinite(node.angle)) {
        params.push({
          key: 'angle',
          labelKey: 'inspector.hero.angle',
          value: round3(node.angle),
          unit: '°',
          min: -360,
          max: 360,
          step: 5,
          editable: true,
        });
      }
      break;
    }
    case 'scale': {
      const isNonUniform = node.scaleX !== undefined || node.scaleY !== undefined || node.scaleZ !== undefined;
      if (isNonUniform) {
        const axes: readonly { key: 'scaleX' | 'scaleY' | 'scaleZ'; labelKey: StudioMessageKey; raw: number | undefined }[] = [
          { key: 'scaleX', labelKey: 'inspector.hero.scaleX', raw: node.scaleX },
          { key: 'scaleY', labelKey: 'inspector.hero.scaleY', raw: node.scaleY },
          { key: 'scaleZ', labelKey: 'inspector.hero.scaleZ', raw: node.scaleZ },
        ];
        for (const axis of axes) {
          const val = axis.raw ?? node.factor;
          if (typeof val === 'number' && Number.isFinite(val)) {
            params.push({
              key: axis.key,
              labelKey: axis.labelKey,
              value: Math.round(val * 1e6) / 1e6,
              unit: '×',
              min: 0.0001,
              max: 1000,
              step: 0.01,
              editable: true,
            });
          }
        }
      } else if (Number.isFinite(node.factor)) {
        params.push({
          key: 'factor',
          labelKey: 'inspector.hero.scale',
          value: Math.round(node.factor * 1e6) / 1e6,
          unit: '×',
          min: 0.0001,
          max: 1000,
          step: 0.01,
          editable: true,
        });
      }
      break;
    }
    default: {
      if ('sketch' in node && typeof node.sketch === 'number') {
        sketchIndex = node.sketch;
      }
      break;
    }
  }

  return Object.freeze({
    nodeIndex,
    nodeKind: node.kind,
    label: featureLabel(node, nodeIndex, doc.nodes),
    ...(sketchIndex !== undefined ? { sketchIndex } : {}),
    params: Object.freeze(params),
  });
}

/**
 * Immutably applies a 1-click inline primary parameter edit from the Feature Hero Card,
 * ready to pass to Studio's `commit(nextDoc)` for 1-step `⌘Z` Undo / `⌘⇧Z` Redo.
 */

function hostHoleDestroysBody(
  doc: StudioDoc,
  nodeIndex: number,
  node: Extract<ModelNode, { kind: 'hole' | 'blind-drill-hole' }>,
  nextDiameter: number,
): boolean {
  const nextRadius = nextDiameter / 2;
  if (!(nextRadius > 0) || !Number.isFinite(nextRadius)) return true;
  const rawCenter = node.center;
  if (!Array.isArray(rawCenter) || rawCenter.length < 2) return false;
  const cx = typeof rawCenter[0] === 'number' ? rawCenter[0] : Number.NaN;
  const cy = typeof rawCenter[1] === 'number' ? rawCenter[1] : Number.NaN;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return false;

  const axis = 'axis' in node && (node.axis === 'x' || node.axis === 'y' || node.axis === 'z') ? node.axis : 'z';
  let curIndex: number | null = node.parent && typeof node.parent === 'object' && 'node' in node.parent && typeof node.parent.node === 'number' ? node.parent.node : null;
  let extrudeNode: Extract<ModelNode, { kind: 'extrude' }> | null = null;
  const seen = new Set<number>();
  while (curIndex !== null && !seen.has(curIndex) && seen.size < 32) {
    seen.add(curIndex);
    const cur = doc.nodes[curIndex];
    if (!cur) break;
    if (cur.kind === 'extrude') {
      extrudeNode = cur;
      break;
    }
    if ('parent' in cur && cur.parent && typeof (cur.parent as { node?: unknown }).node === 'number') {
      curIndex = (cur.parent as { node: number }).node;
    } else if ('source' in cur && cur.source && typeof (cur.source as { node?: unknown }).node === 'number') {
      curIndex = (cur.source as { node: number }).node;
    } else {
      break;
    }
  }
  if (!extrudeNode || typeof extrudeNode.sketch !== 'number') return false;
  const extrudeHeight = typeof extrudeNode.height === 'number' ? extrudeNode.height : null;
  if (node.depth !== undefined && extrudeHeight !== null && axis === 'z' && typeof node.depth === 'number' && node.depth < extrudeHeight - 1e-6) {
    // Blind hole that does not pierce through the full extrude thickness leaves a bottom floor.
    return false;
  }

  const sk = doc.nodes[extrudeNode.sketch];
  if (!sk || sk.kind !== 'sketch') return false;

  if (sk.profile === 'rectangle') {
    const min = sk.min;
    const max = sk.max;
    if (!Array.isArray(min) || !Array.isArray(max)) return false;
    const x0 = typeof min[0] === 'number' ? min[0] : Number.NaN;
    const y0 = typeof min[1] === 'number' ? min[1] : Number.NaN;
    const x1 = typeof max[0] === 'number' ? max[0] : Number.NaN;
    const y1 = typeof max[1] === 'number' ? max[1] : Number.NaN;
    if (![x0, y0, x1, y1].every(Number.isFinite)) return false;
    if (axis === 'z') {
      const corners: readonly [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const maxCornerDist = Math.max(...corners.map(([x, y]) => Math.hypot(x - cx, y - cy)));
      return nextRadius >= maxCornerDist - 1e-6;
    }
    if (extrudeHeight !== null && (axis === 'x' || axis === 'y')) {
      const spanA0 = axis === 'x' ? y0 : x0;
      const spanA1 = axis === 'x' ? y1 : x1;
      const corners: readonly [number, number][] = [[spanA0, 0], [spanA1, 0], [spanA1, extrudeHeight], [spanA0, extrudeHeight]];
      const maxCornerDist = Math.max(...corners.map(([a, z]) => Math.hypot(a - cx, z - cy)));
      return nextRadius >= maxCornerDist - 1e-6;
    }
    return false;
  }

  if (sk.profile === 'circle' && axis === 'z') {
    const r = typeof sk.radius === 'number' ? sk.radius : Number.NaN;
    const ox = Array.isArray(sk.center) && typeof sk.center[0] === 'number' ? sk.center[0] : 0;
    const oy = Array.isArray(sk.center) && typeof sk.center[1] === 'number' ? sk.center[1] : 0;
    if (!Number.isFinite(r) || r <= 0) return false;
    return nextRadius >= r + Math.hypot(cx - ox, cy - oy) - 1e-6;
  }

  if (sk.profile === 'polygon' && axis === 'z' && 'points' in sk && Array.isArray(sk.points) && sk.points.length >= 3) {
    let maxDist = 0;
    for (const pt of sk.points) {
      if (!Array.isArray(pt) || typeof pt[0] !== 'number' || typeof pt[1] !== 'number') return false;
      const d = Math.hypot(pt[0] - cx, pt[1] - cy);
      if (d > maxDist) maxDist = d;
    }
    return nextRadius >= maxDist - 1e-6;
  }

  // Fallback check: nodeIndex unused otherwise, keep signature clean.
  return nodeIndex < 0;
}

export function applyFeatureHeroParamEdit(
  doc: StudioDoc,
  nodeIndex: number,
  paramKey: FeatureHeroParamKey,
  nextValue: number,
): { readonly ok: true; readonly nextDoc: StudioDoc } | { readonly ok: false; readonly errorKey: StudioMessageKey } {
  if (!Number.isFinite(nextValue)) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
  const node = doc.nodes[nodeIndex];
  if (!node) return { ok: false, errorKey: 'inspector.hero.invalidValue' };

  let updated: ModelNode | null = null;
  if (node.kind === 'extrude' && paramKey === 'radius') {
    if (nextValue <= 0 || typeof node.sketch !== 'number') return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    const skNode = doc.nodes[node.sketch];
    if (!skNode || skNode.kind !== 'sketch' || skNode.profile !== 'circle') {
      return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    }
    const nextNodes = doc.nodes.slice();
    nextNodes[node.sketch] = { ...skNode, radius: nextValue };
    return { ok: true, nextDoc: { ...doc, nodes: nextNodes } };
  }
  if (node.kind === 'extrude' && paramKey === 'height') {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, height: nextValue };
  } else if (node.kind === 'surface-extrude' && paramKey === 'distance') {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, distance: nextValue };
  } else if (node.kind === 'thicken' && paramKey === 'thickness') {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, thickness: nextValue };
  } else if ((node.kind === 'revolve' || node.kind === 'surface-revolve') && paramKey === 'angle') {
    if (nextValue <= 0 || nextValue > 360) return { ok: false, errorKey: 'inspector.hero.revolveAngleRange' };
    updated = { ...node, angle: nextValue };
  } else if (node.kind === 'fillet' && paramKey === 'radius' && 'radius' in node) {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, radius: nextValue };
  } else if (node.kind === 'chamfer' && paramKey === 'distance') {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, distance: nextValue };
  } else if (node.kind === 'shell' && paramKey === 'thickness') {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, thickness: nextValue };
  } else if ((node.kind === 'hole' || node.kind === 'blind-drill-hole') && paramKey === 'diameter') {
    if (nextValue <= 0 || hostHoleDestroysBody(doc, nodeIndex, node, nextValue)) {
      return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    }
    updated = { ...node, radius: nextValue / 2 };
  } else if ((node.kind === 'hole' || node.kind === 'blind-drill-hole') && paramKey === 'depth') {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, depth: nextValue };
  } else if (node.kind === 'draft' && paramKey === 'angle') {
    if (nextValue <= 0 || nextValue > 60) return { ok: false, errorKey: 'inspector.hero.draftAngleRange' };
    updated = { ...node, angle: nextValue };
  } else if (node.kind === 'rotate' && paramKey === 'angle') {
    if (nextValue < -360 || nextValue > 360) return { ok: false, errorKey: 'inspector.hero.rotateAngleRange' };
    updated = { ...node, angle: nextValue };
  } else if (node.kind === 'scale' && (paramKey === 'factor' || paramKey === 'scaleX' || paramKey === 'scaleY' || paramKey === 'scaleZ')) {
    if (nextValue <= 0) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
    updated = { ...node, [paramKey]: nextValue };
  }

  if (!updated) return { ok: false, errorKey: 'inspector.hero.invalidValue' };
  const nextNodes = doc.nodes.slice();
  nextNodes[nodeIndex] = updated;
  return { ok: true, nextDoc: { ...doc, nodes: nextNodes } };
}

/**
 * Returns <= 4 context-exact primary modeling actions for the current viewport selection (UX Overhaul #4).
 */
export function resolveContextPrimaryActions(
  selection: Selection,
  bodies: readonly BodyResult[],
): readonly ContextPrimaryAction[] {
  const bodyIndices = selectedBodies(selection).filter(i => Boolean(bodies[i]));
  if (bodyIndices.length >= 2) return MULTI_BODY_ACTIONS;
  if (selection.faces.length >= 1 && !selection.edges.length && !selection.bodies.length && !selection.vertices?.length) {
    const body = bodies[selection.faces[0].body];
    const face = body?.mesh.faces[selection.faces[0].face];
    if (!body || !face) return EMPTY_ACTIONS;
    const isOpenSurface = body.topology?.kind === 'sheet' || (body.topology?.openShells ?? 0) > 0;
    if (isOpenSurface) return face.kind === 'plane' ? OPEN_PLANAR_FACE_ACTIONS : EMPTY_ACTIONS;
    return face.kind === 'plane' ? PLANAR_FACE_ACTIONS : CURVED_FACE_ACTIONS;
  }
  if (selection.edges.length >= 1 && !selection.faces.length && !selection.bodies.length && !selection.vertices?.length) {
    return EDGE_ACTIONS;
  }
  if (bodyIndices.length === 1 && !selection.faces.length && !selection.edges.length && !selection.vertices?.length) {
    return SINGLE_BODY_ACTIONS;
  }
  return EMPTY_ACTIONS;
}

export interface HeroContextActionCommandLike {
  readonly id: string;
}

/**
 * Resolves and dispatches a right-inspector FeatureHero context action (e.g. `offset-face`,
 * `hole`, `shell`, `edge-pipe`) inside an error guard so an unexpected command failure never
 * escapes to reset the active document or workspace (#1368).
 */
export function dispatchHeroContextAction<TCmd extends HeroContextActionCommandLike>(
  actionId: ContextPrimaryActionId,
  deps: {
    readonly commands: readonly TCmd[];
    readonly start: (cmd: TCmd) => boolean | void;
    readonly createSweepFromSelectedEdges?: (opts: {
      readonly profileKind: 'circle';
      readonly diameterMm: number;
      readonly wallMm: number;
    }) => boolean | void;
    readonly onError?: (error: unknown, actionId: ContextPrimaryActionId) => void;
  },
): boolean {
  try {
    if (actionId === 'edge-pipe') {
      if (!deps.createSweepFromSelectedEdges) return false;
      return deps.createSweepFromSelectedEdges({ profileKind: 'circle', diameterMm: 8, wallMm: 0 }) !== false;
    }
    const commandId = actionId === 'subtract' ? 'difference' : actionId;
    const cmd = deps.commands.find(item => item.id === commandId);
    if (!cmd) return false;
    return deps.start(cmd) !== false;
  } catch (error) {
    deps.onError?.(error, actionId);
    return false;
  }
}
