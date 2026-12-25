import type { SketchNode } from '@barocss/cad-model/doc';
import type { SketchShape } from '@barocss/cad-model/sketch';

/**
 * Preserved authored 2D sketch primitives & region selection metadata for sketches whose
 * finished kernel profile was auto-merged/baked from overlapping primitives or associative
 * modify chains (Offset / Mirror / Fillet) into `profile: 'outline'` / `regions` (#1557).
 */
export interface AuthoredSketchSource {
  readonly version: 1;
  readonly shapes: readonly SketchShape[];
  readonly selectedRegionIds?: readonly string[];
}

export type SketchNodeWithAuthoredSource = SketchNode & {
  readonly authoredSource?: AuthoredSketchSource;
};

function cloneShape(shape: SketchShape): SketchShape {
  return JSON.parse(JSON.stringify(shape)) as SketchShape;
}

function isNonConstructionGeometry(shape: SketchShape): boolean {
  return !shape.construction && shape.kind !== 'text';
}

function hasAssociativeModifier(shapes: readonly SketchShape[]): boolean {
  return shapes.some(shape => 'offsetOf' in shape && Boolean((shape as { offsetOf?: unknown }).offsetOf));
}

/**
 * Captures the authored non-construction shapes whenever `resolveSmartAutoRegionProfile`
 * had to merge/bake overlapping shapes (or associative offset/mirror/fillet chains) into
 * an `outline` / multi-region profile so Finish → Edit Sketch re-entry restores the original
 * primitives instead of baked polygons (#1557).
 */
export function captureAuthoredSketchSource(
  shapes: readonly SketchShape[],
  baseProfileNode: SketchNode,
  opts: {
    readonly autoResolvedOverlap?: boolean;
    readonly selectedRegionIds?: readonly string[];
    readonly hasAssociativePatterns?: boolean;
  } = {},
): AuthoredSketchSource | undefined {
  const authoredGeom = shapes.filter(isNonConstructionGeometry);
  if (!authoredGeom.length) return undefined;

  const bakedOutline =
    Boolean(opts.autoResolvedOverlap)
    || Boolean(opts.hasAssociativePatterns)
    || ((baseProfileNode.profile === 'polygon' || baseProfileNode.profile === 'loop')
      && (authoredGeom.length > 1 || hasAssociativeModifier(authoredGeom) || authoredGeom.some(s => s.kind !== 'polygon')));

  if (!bakedOutline) return undefined;

  return {
    version: 1,
    shapes: authoredGeom.map(cloneShape),
    ...(opts.selectedRegionIds?.length ? { selectedRegionIds: [...opts.selectedRegionIds] } : {}),
  };
}

/**
 * Restores preserved authored primitives (if present on `node`) when reopening a sketch via
 * `Edit sketch`, preserving any construction shapes already loaded by `sketchShapes(node)` (#1557).
 */
export function restoreAuthoredSketchSource(
  node: SketchNode,
  reopened: { readonly shape: SketchShape | null; readonly done?: readonly SketchShape[] },
): {
  readonly shape: SketchShape | null;
  readonly done?: SketchShape[];
  readonly selectedRegionIds?: string[];
  readonly restored: boolean;
} {
  const source = (node as SketchNodeWithAuthoredSource).authoredSource;
  if (!source || source.version !== 1 || !Array.isArray(source.shapes) || source.shapes.length === 0) {
    return {
      shape: reopened.shape,
      ...(reopened.done ? { done: [...reopened.done] } : {}),
      restored: false,
    };
  }

  const authored = source.shapes.map(cloneShape);
  const existingConstruction = [
    ...(reopened.shape?.construction ? [reopened.shape] : []),
    ...(reopened.done ?? []).filter(s => s.construction),
  ];
  const primary = authored[authored.length - 1] ?? null;
  const rest = [...authored.slice(0, -1), ...existingConstruction];

  return {
    shape: primary,
    ...(rest.length ? { done: rest } : {}),
    ...(source.selectedRegionIds?.length ? { selectedRegionIds: [...source.selectedRegionIds] } : {}),
    restored: true,
  };
}
