import type { SketchNode, SketchParametricProfileMeta } from '@barocss/cad-model/doc';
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

/**
 * R7.7b / D281: kernel `admit()` refuses any nested field name carrying a unit suffix
 * (`*Deg`, `*MM`, `*Rad`, etc.) anywhere inside a `CadPartFeature` — including Studio's
 * `SketchNode.authoredSource`. Strip unit suffixes from `parametricProfile.params` on
 * persistence and restore them cleanly on `Edit sketch` re-entry.
 */
const PARAMETRIC_PROFILE_KEY_TO_STORAGE: Readonly<Record<string, string>> = {
  pressureAngleDeg: 'pressureAngle',
  rotationDeg: 'rotation',
  startAngleDeg: 'startAngle',
};

const PARAMETRIC_PROFILE_KEY_FROM_STORAGE: Readonly<Record<string, string>> = {
  pressureAngle: 'pressureAngleDeg',
  rotation: 'rotationDeg',
  startAngle: 'startAngleDeg',
};

function mapParametricProfileParams(
  params: Record<string, unknown>,
  keyMap: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    const mappedKey = keyMap[key] ?? key;
    if (mappedKey !== key || !(mappedKey in out)) {
      out[mappedKey] = value;
    }
  }
  return out;
}

function sanitizeParametricProfileForStorage(meta: SketchParametricProfileMeta): SketchParametricProfileMeta {
  return {
    kind: meta.kind,
    params: mapParametricProfileParams(
      meta.params as unknown as Record<string, unknown>,
      PARAMETRIC_PROFILE_KEY_TO_STORAGE,
    ),
  } as unknown as SketchParametricProfileMeta;
}

function restoreParametricProfileFromStorage(meta: SketchParametricProfileMeta): SketchParametricProfileMeta {
  const rawParams = meta.params as unknown as Record<string, unknown>;
  const restored: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    if (value === undefined) continue;
    const mappedKey = PARAMETRIC_PROFILE_KEY_FROM_STORAGE[key] ?? key;
    // Prefer canonical `*Deg` key if both ever coexist in a legacy document.
    if (key === mappedKey || !(mappedKey in rawParams)) {
      restored[mappedKey] = value;
    }
  }
  return {
    kind: meta.kind,
    params: restored,
  } as unknown as SketchParametricProfileMeta;
}

function cloneShape(shape: SketchShape): SketchShape {
  return JSON.parse(JSON.stringify(shape)) as SketchShape;
}

function sanitizeShapeForAuthoredSource(shape: SketchShape): SketchShape {
  const cloned = cloneShape(shape);
  if (cloned.parametricProfile) {
    return {
      ...cloned,
      parametricProfile: sanitizeParametricProfileForStorage(cloned.parametricProfile),
    };
  }
  return cloned;
}

function restoreShapeFromAuthoredSource(shape: SketchShape): SketchShape {
  const cloned = cloneShape(shape);
  if (cloned.parametricProfile) {
    return {
      ...cloned,
      parametricProfile: restoreParametricProfileFromStorage(cloned.parametricProfile),
    };
  }
  return cloned;
}

function isNonConstructionGeometry(shape: SketchShape): boolean {
  return !shape.construction && shape.kind !== 'text';
}

function hasAssociativeModifier(shapes: readonly SketchShape[]): boolean {
  return shapes.some(shape => 'offsetOf' in shape && Boolean((shape as { offsetOf?: unknown }).offsetOf));
}

function hasParametricProfile(shapes: readonly SketchShape[]): boolean {
  return shapes.some(shape => Boolean(shape.parametricProfile));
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

  const hasNonConstText = shapes.some(s => !s.construction && s.kind === 'text');
  const bakedOutline =
    Boolean(opts.autoResolvedOverlap)
    || Boolean(opts.hasAssociativePatterns)
    || hasNonConstText
    || hasParametricProfile(authoredGeom)
    || ((baseProfileNode.profile === 'polygon' || baseProfileNode.profile === 'loop')
      && (authoredGeom.length > 1 || hasAssociativeModifier(authoredGeom) || authoredGeom.some(s => s.kind !== 'polygon')));

  if (!bakedOutline) return undefined;

  return {
    version: 1,
    shapes: authoredGeom.map(sanitizeShapeForAuthoredSource),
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

  const authored = source.shapes.map(restoreShapeFromAuthoredSource);
  const existingPreserved = [
    ...(reopened.shape && (reopened.shape.construction || reopened.shape.kind === 'text') ? [reopened.shape] : []),
    ...(reopened.done ?? []).filter(s => s.construction || s.kind === 'text'),
  ];
  const primary = authored[authored.length - 1] ?? null;
  const rest = [...authored.slice(0, -1), ...existingPreserved];

  return {
    shape: primary,
    ...(rest.length ? { done: rest } : {}),
    ...(source.selectedRegionIds?.length ? { selectedRegionIds: [...source.selectedRegionIds] } : {}),
    restored: true,
  };
}
