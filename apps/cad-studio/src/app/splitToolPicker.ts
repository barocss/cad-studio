import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import { bodyName, oneBody, type Ctx } from '@barocss/cad-model/app';
import { evaluateConstructionPlaneNode } from '@barocss/cad-model/engine';
import { xyPlane, type SketchPlane } from '@barocss/cad-model/sketch';
import { brepsForDoc } from '../viewport/constructionPlaneGeometry';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { translateNodeChoiceLabel } from '../i18n/fieldsRibbonI18n';

export interface SplitSketchOption {
  readonly index: number;
  readonly value: string;
  readonly label: string;
  readonly standalone: boolean;
}

export interface SplitSurfaceOption {
  readonly key: string;
  readonly value: string;
  readonly label: string;
}

export type SketchPlanePreset = 'xy' | 'xz' | 'yz';

export interface RepositionSketchPlanePatch {
  readonly preset?: SketchPlanePreset;
  readonly origin?: readonly [number, number, number];
  readonly normalOffset?: number;
}

function fmtCoord(v: number): string {
  const rounded = Math.round(v * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/** Resolves a sketch node's effective 3D plane (inline plane, referenced construction plane, or default XY). */
export function resolveSketchNodePlane(doc: StudioDoc, sketchIndex: number): SketchPlane {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch') return xyPlane();
  if (node.plane) return node.plane;
  if (node.planeRef !== undefined) {
    try {
      return evaluateConstructionPlaneNode(doc, node.planeRef, undefined, brepsForDoc(doc)).plane;
    } catch {
      return xyPlane();
    }
  }
  return xyPlane();
}

/** Classifies a sketch plane's dominant orientation preset (`xy` | `xz` | `yz` | `'3d'`). */
export function classifySketchPlanePreset(plane: SketchPlane): SketchPlanePreset | '3d' {
  if (Math.abs(plane.normal[2]) > 0.99) return 'xy';
  if (Math.abs(plane.normal[1]) > 0.99) return 'xz';
  if (Math.abs(plane.normal[0]) > 0.99) return 'yz';
  return '3d';
}

/** Formats a compact plane badge (`XY`, `XY Z=8`, `XZ Y=16`, `YZ X=32`, `3D`). */
export function formatSketchPlaneShort(plane: SketchPlane): string {
  const preset = classifySketchPlanePreset(plane);
  if (preset === 'xy') {
    return Math.abs(plane.origin[2]) > 1e-4 ? `XY Z=${fmtCoord(plane.origin[2])}` : 'XY';
  }
  if (preset === 'xz') {
    return Math.abs(plane.origin[1]) > 1e-4 ? `XZ Y=${fmtCoord(plane.origin[1])}` : 'XZ';
  }
  if (preset === 'yz') {
    return Math.abs(plane.origin[0]) > 1e-4 ? `YZ X=${fmtCoord(plane.origin[0])}` : 'YZ';
  }
  return `3D (${fmtCoord(plane.origin[0])}, ${fmtCoord(plane.origin[1])}, ${fmtCoord(plane.origin[2])})`;
}

/** Returns indices of sketches that are not directly consumed as the profile of an extrude/revolve/sweep/loft. */
function collectConsumedSketchIndices(doc: StudioDoc): Set<number> {
  const consumed = new Set<number>();
  for (const node of doc.nodes) {
    if (!node || node.suppressed) continue;
    if ('sketch' in node && typeof node.sketch === 'number') consumed.add(node.sketch);
    if ('sketches' in node && Array.isArray(node.sketches)) {
      for (const s of node.sketches) if (typeof s === 'number') consumed.add(s);
    }
    if ('path' in node && typeof node.path === 'number') consumed.add(node.path);
  }
  return consumed;
}

/**
 * Lists all non-suppressed 2D sketches in `doc` as human-readable dropdown options for Split (`toolKind === 'sketch'`).
 * Standalone (unconsumed) sketches appear first so cutting curves drawn for Split are immediately at the top.
 */
export function listSplitSketchOptions(doc: StudioDoc, locale: StudioLocale): readonly SplitSketchOption[] {
  const consumed = collectConsumedSketchIndices(doc);
  const items: SplitSketchOption[] = [];
  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!node || node.kind !== 'sketch' || node.suppressed) continue;
    const rawLabel = featureLabel(node, i, doc.nodes);
    const localized = translateNodeChoiceLabel(locale, rawLabel);
    const plane = resolveSketchNodePlane(doc, i);
    const planeTag = formatSketchPlaneShort(plane);
    items.push({
      index: i,
      value: String(i),
      label: `${localized} (${planeTag})`,
      standalone: !consumed.has(i),
    });
  }
  items.sort((a, b) => {
    if (a.standalone !== b.standalone) return a.standalone ? -1 : 1;
    return b.index - a.index;
  });
  return items;
}

/**
 * Picks the most sensible default sketch index when switching Split to `toolKind: 'sketch'`.
 * Only auto-selects standalone (unconsumed) cutting sketches so switching to `Sketch curve`
 * never auto-picks the target body's own extrusion footprint and triggers a premature error.
 */
export function pickDefaultSplitSketchIndex(doc: StudioDoc): number | null {
  const options = listSplitSketchOptions(doc, 'en');
  return options.find(o => o.standalone)?.index ?? null;
}

/**
 * Lists candidate cutting surface sheet bodies distinct from the target split body (#1396).
 * Only open surface sheets (`topology.kind === 'sheet'`) are valid cutting surfaces for Split.
 */
export function listSplitSurfaceOptions(ctx: Ctx, locale: StudioLocale): readonly SplitSurfaceOption[] {
  const target = oneBody(ctx);
  const items: SplitSurfaceOption[] = [];
  for (let i = 0; i < ctx.bodies.length; i++) {
    const b = ctx.bodies[i]!;
    if (target && b.key === target.key) continue;
    if (b.topology?.kind !== 'sheet') continue;
    const rawName = bodyName(ctx.doc, b);
    const label = translateNodeChoiceLabel(locale, rawName);
    items.push({
      key: b.key,
      value: b.key,
      label: `${label} (${studioT(locale, 'inspector.body.surface')})`,
    });
  }
  return items;
}

/**
 * Returns `true` when the cutting sketch is an open curve (e.g. a short straight line)
 * whose 3D extent does not reach across the target body's outer boundary, so the Split HUD
 * can inform the user that the open line is infinitely extended for splitting (#1396).
 */
export function isSplitSketchInfinitelyExtended(
  doc: StudioDoc,
  sketchIndex: number,
  targetBounds?: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] } | null,
): boolean {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch' || node.suppressed) return false;
  if (node.profile !== 'loop' || !Array.isArray(node.segments) || node.segments.length === 0) return false;
  // Open loop: last segment end does not close back to first segment start.
  const first = node.segments[0];
  const last = node.segments[node.segments.length - 1];
  const firstStart = first?.start;
  const lastEnd = last?.kind === 'nurbs' ? last.controlPoints[last.controlPoints.length - 1] : last?.end;
  if (!firstStart || !lastEnd) return false;
  const x0 = Number(firstStart[0]), y0 = Number(firstStart[1]);
  const x1 = Number(lastEnd[0]), y1 = Number(lastEnd[1]);
  if (![x0, y0, x1, y1].every(Number.isFinite)) return false;
  const isOpen = Math.hypot(x1 - x0, y1 - y0) > 1e-4;
  if (!isOpen) return false;
  if (!targetBounds) return true;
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
  const p0 = to3D(x0, y0);
  const p1 = to3D(x1, y1);
  const eps = 0.05;
  const inside = (p: [number, number, number]) =>
    p[0] > targetBounds.min[0] + eps && p[0] < targetBounds.max[0] - eps
    && p[1] > targetBounds.min[1] + eps && p[1] < targetBounds.max[1] - eps;
  return inside(p0) || inside(p1);
}

function presetAxes(preset: SketchPlanePreset): { readonly xAxis: [number, number, number]; readonly normal: [number, number, number] } {
  if (preset === 'xz') return { xAxis: [1, 0, 0], normal: [0, -1, 0] };
  if (preset === 'yz') return { xAxis: [0, 1, 0], normal: [1, 0, 0] };
  return { xAxis: [1, 0, 0], normal: [0, 0, 1] };
}

/**
 * Purely repositions a 2D sketch node in 3D space by updating its `plane` origin and/or orientation preset.
 * Detaches `planeRef` when moving freely so downstream evaluation honors the new 3D plane position cleanly.
 */
export function repositionSketchPlaneInDoc(
  doc: StudioDoc,
  sketchIndex: number,
  patch: RepositionSketchPlanePatch,
): StudioDoc {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch') return doc;
  const current = resolveSketchNodePlane(doc, sketchIndex);
  const axes = patch.preset
    ? presetAxes(patch.preset)
    : { xAxis: [...current.xAxis] as [number, number, number], normal: [...current.normal] as [number, number, number] };
  let origin: [number, number, number] = patch.origin
    ? [
        Number.isFinite(patch.origin[0]) ? patch.origin[0] : current.origin[0],
        Number.isFinite(patch.origin[1]) ? patch.origin[1] : current.origin[1],
        Number.isFinite(patch.origin[2]) ? patch.origin[2] : current.origin[2],
      ]
    : [...current.origin] as [number, number, number];
  if (patch.normalOffset !== undefined && Number.isFinite(patch.normalOffset)) {
    const nLen = Math.hypot(axes.normal[0], axes.normal[1], axes.normal[2]) || 1;
    const nx = axes.normal[0] / nLen;
    const ny = axes.normal[1] / nLen;
    const nz = axes.normal[2] / nLen;
    // Set signed distance along normal while preserving in-plane origin components
    const curDist = origin[0] * nx + origin[1] * ny + origin[2] * nz;
    const delta = patch.normalOffset - curDist;
    origin = [
      Math.round((origin[0] + nx * delta) * 1e4) / 1e4,
      Math.round((origin[1] + ny * delta) * 1e4) / 1e4,
      Math.round((origin[2] + nz * delta) * 1e4) / 1e4,
    ];
  }
  const nextPlane: SketchPlane = { origin, xAxis: axes.xAxis, normal: axes.normal };
  const nextNodes = doc.nodes.slice();
  const nextNode = { ...node, plane: nextPlane };
  delete (nextNode as { planeRef?: unknown }).planeRef;
  nextNodes[sketchIndex] = nextNode;
  return { ...doc, nodes: nextNodes };
}
