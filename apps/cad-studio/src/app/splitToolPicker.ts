import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import { bodyName, oneBody, type Ctx } from '@barocss/cad-model/app';
import { evaluateConstructionPlaneNode } from '@barocss/cad-model/engine';
import { xyPlane, type SketchPlane } from '@barocss/cad-model/sketch';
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
      return evaluateConstructionPlaneNode(doc, node.planeRef).plane;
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
 * Lists all candidate cutting surface/body options distinct from the target split body.
 * Sheet/surface bodies are prioritized first.
 */
export function listSplitSurfaceOptions(ctx: Ctx, locale: StudioLocale): readonly SplitSurfaceOption[] {
  const target = oneBody(ctx);
  const items: Array<SplitSurfaceOption & { readonly isSheet: boolean }> = [];
  for (let i = 0; i < ctx.bodies.length; i++) {
    const b = ctx.bodies[i]!;
    if (target && b.key === target.key) continue;
    const rawName = bodyName(ctx.doc, b);
    const label = translateNodeChoiceLabel(locale, rawName);
    const isSheet = b.topology?.kind === 'sheet';
    items.push({
      key: b.key,
      value: b.key,
      label: isSheet ? `${label} (${studioT(locale, 'inspector.body.surface')})` : label,
      isSheet,
    });
  }
  items.sort((a, b) => (a.isSheet === b.isSheet ? 0 : a.isSheet ? -1 : 1));
  return items.map(({ key, value, label }) => ({ key, value, label }));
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
