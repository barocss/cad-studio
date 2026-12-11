import type { BodyLook, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { bodyMaterialOf, bodyName, lookOf, withLook } from '@barocss/cad-model/app';

/** Studio-extended BodyLook supporting per-body lock state (stripped cleanly when unlocked). */
export type ExtendedBodyLook = BodyLook & { readonly locked?: boolean };

export interface MultiBodySelectionSummary {
  readonly count: number;
  readonly indices: readonly number[];
  readonly allHidden: boolean;
  readonly anyHidden: boolean;
  readonly allLocked: boolean;
  readonly anyLocked: boolean;
  readonly allGhost: boolean;
  readonly anyGhost: boolean;
  readonly sharedMaterialId: string | null;
  readonly mixedMaterial: boolean;
  readonly sharedColor: string | null;
  readonly mixedColor: boolean;
  readonly sharedOpacityPct: number;
  readonly mixedOpacity: boolean;
}

export interface TreeClickModifiers {
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
}

function uniqueValidIndices(bodies: readonly BodyResult[], indices: readonly number[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const idx of indices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= bodies.length || seen.has(idx)) continue;
    seen.add(idx);
    out.push(idx);
  }
  return out;
}

/** Read whether a body is currently locked against accidental deletion or edit. */
export function isBodyLocked(doc: StudioDoc, body: BodyResult): boolean {
  const look = lookOf(doc, body) as ExtendedBodyLook;
  return Boolean(look.locked);
}

/** Return the next document with a single body's locked flag updated. */
export function withBodyLocked(doc: StudioDoc, body: BodyResult, locked: boolean): StudioDoc {
  const patch = { locked: locked ? true : undefined } as unknown as BodyLook;
  return withLook(doc, body, patch);
}

/** Apply visibility (`hidden`) to all specified body indices in a single undoable document commit. */
export function applyBulkBodyVisibility(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
  hidden: boolean,
): StudioDoc {
  const valid = uniqueValidIndices(bodies, indices);
  return valid.reduce((acc, idx) => withLook(acc, bodies[idx], { hidden: hidden ? true : undefined }), doc);
}

/** Apply lock state (`locked`) to all specified body indices in a single undoable document commit. */
export function applyBulkBodyLock(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
  locked: boolean,
): StudioDoc {
  const valid = uniqueValidIndices(bodies, indices);
  return valid.reduce((acc, idx) => withBodyLocked(acc, bodies[idx], locked), doc);
}

/** Apply ghost pass-through state to all specified body indices in a single undoable document commit. */
export function applyBulkBodyGhost(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
  ghost: boolean,
): StudioDoc {
  const valid = uniqueValidIndices(bodies, indices);
  return valid.reduce((acc, idx) => withLook(acc, bodies[idx], { ghost: ghost ? true : undefined }), doc);
}

/** Apply a physical material ID to all specified body indices in a single undoable document commit. */
export function applyBulkBodyMaterial(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
  materialId: string,
): StudioDoc {
  const valid = uniqueValidIndices(bodies, indices);
  return valid.reduce((acc, idx) => withLook(acc, bodies[idx], { material: materialId }), doc);
}

/** Apply a display colour (or undefined to reset) to all specified body indices in a single undoable document commit. */
export function applyBulkBodyColor(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
  color: string | undefined,
): StudioDoc {
  const valid = uniqueValidIndices(bodies, indices);
  return valid.reduce((acc, idx) => withLook(acc, bodies[idx], { color }), doc);
}

/** Apply opacity (0.1..1; >=1 resets to opaque) to all specified body indices in a single undoable document commit. */
export function applyBulkBodyOpacity(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
  opacityPct: number,
): StudioDoc {
  const valid = uniqueValidIndices(bodies, indices);
  const clamped = Math.max(10, Math.min(100, Math.round(opacityPct)));
  const opacity = clamped >= 100 ? undefined : clamped / 100;
  return valid.reduce((acc, idx) => withLook(acc, bodies[idx], { opacity }), doc);
}

/** Find locked bodies within the given selection indices (used to guard bulk delete). */
export function findLockedSelectedBodies(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
): readonly { readonly index: number; readonly name: string }[] {
  const valid = uniqueValidIndices(bodies, indices);
  const locked: { readonly index: number; readonly name: string }[] = [];
  for (const idx of valid) {
    if (isBodyLocked(doc, bodies[idx])) {
      locked.push(Object.freeze({ index: idx, name: bodyName(doc, bodies[idx]) }));
    }
  }
  return Object.freeze(locked);
}

/** Summarize shared vs mixed properties across a multi-selected set of bodies. */
export function summarizeMultiBodySelection(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
  defaultMaterialId: string,
): MultiBodySelectionSummary {
  const valid = uniqueValidIndices(bodies, indices);
  if (valid.length === 0) {
    return Object.freeze({
      count: 0,
      indices: Object.freeze([]),
      allHidden: false,
      anyHidden: false,
      allLocked: false,
      anyLocked: false,
      allGhost: false,
      anyGhost: false,
      sharedMaterialId: null,
      mixedMaterial: false,
      sharedColor: null,
      mixedColor: false,
      sharedOpacityPct: 100,
      mixedOpacity: false,
    });
  }

  let allHidden = true;
  let anyHidden = false;
  let allLocked = true;
  let anyLocked = false;
  let allGhost = true;
  let anyGhost = false;
  const matIds = new Set<string>();
  const colors = new Set<string>();
  const opacities = new Set<number>();

  for (const idx of valid) {
    const body = bodies[idx];
    const look = lookOf(doc, body) as ExtendedBodyLook;
    const hidden = Boolean(look.hidden);
    const locked = Boolean(look.locked);
    const ghost = Boolean(look.ghost);
    allHidden &&= hidden;
    anyHidden ||= hidden;
    allLocked &&= locked;
    anyLocked ||= locked;
    allGhost &&= ghost;
    anyGhost ||= ghost;

    const mat = bodyMaterialOf(doc, body);
    const effectiveMat = mat.unresolved ?? (mat.assumed ? defaultMaterialId : mat.material.id);
    matIds.add(effectiveMat);
    colors.add(look.color ?? '');
    opacities.add(Math.round((look.opacity ?? 1) * 100));
  }

  const sharedMaterialId = matIds.size === 1 ? [...matIds][0] : null;
  const sharedColorRaw = colors.size === 1 ? [...colors][0] : null;
  const sharedOpacityPct = opacities.size === 1 ? [...opacities][0] : Math.round([...opacities].reduce((a, b) => a + b, 0) / opacities.size);

  return Object.freeze({
    count: valid.length,
    indices: Object.freeze(valid),
    allHidden,
    anyHidden,
    allLocked,
    anyLocked,
    allGhost,
    anyGhost,
    sharedMaterialId,
    mixedMaterial: matIds.size > 1,
    sharedColor: sharedColorRaw === '' ? null : sharedColorRaw,
    mixedColor: colors.size > 1,
    sharedOpacityPct,
    mixedOpacity: opacities.size > 1,
  });
}

/**
 * Resolve next selected body indices after clicking a body row in the Model Tree.
 * - Cmd/Ctrl+Click: toggle clicked body in selection
 * - Shift+Click: select contiguous range from anchorIndex (or last selected) to clickedIndex
 * - Plain Click: select only clickedIndex
 */
export function resolveTreeBodyClickSelection(
  prevSelected: readonly number[],
  clickedIndex: number,
  bodyCount: number,
  modifiers: TreeClickModifiers,
  anchorIndex: number | null,
): readonly number[] {
  if (!Number.isInteger(clickedIndex) || clickedIndex < 0 || clickedIndex >= bodyCount) {
    return Object.freeze([...prevSelected]);
  }
  const toggle = modifiers.metaKey || modifiers.ctrlKey;
  if (modifiers.shiftKey) {
    const anchor = anchorIndex !== null && anchorIndex >= 0 && anchorIndex < bodyCount
      ? anchorIndex
      : prevSelected.length > 0
        ? prevSelected[prevSelected.length - 1]
        : null;
    if (anchor === null) {
      return Object.freeze([clickedIndex]);
    }
    const lo = Math.min(anchor, clickedIndex);
    const hi = Math.max(anchor, clickedIndex);
    const next = new Set<number>(prevSelected);
    for (let i = lo; i <= hi; i++) next.add(i);
    return Object.freeze([...next].sort((a, b) => a - b));
  }
  if (toggle) {
    const exists = prevSelected.includes(clickedIndex);
    const next = exists
      ? prevSelected.filter(idx => idx !== clickedIndex)
      : [...prevSelected, clickedIndex].sort((a, b) => a - b);
    return Object.freeze(next);
  }
  return Object.freeze([clickedIndex]);
}

/**
 * Resolve body selection when right-clicking a body row in the Model Tree.
 * Preserves the full multi-selection if the clicked body is already selected.
 */
export function resolveTreeBodyContextSelection(
  prevSelected: readonly number[],
  clickedIndex: number,
): readonly number[] {
  if (prevSelected.length > 1 && prevSelected.includes(clickedIndex)) {
    return Object.freeze([...prevSelected]);
  }
  return Object.freeze([clickedIndex]);
}

/**
 * Build a temporary non-mutating document for STEP export scoped exclusively to the selected root bodies.
 * Pair with `rootScope = 'visible'` so the STEP kernel emits only the selected bodies.
 */
export function buildSelectedBodiesStepDoc(
  shown: StudioDoc,
  evaluated: StudioDoc,
  bodies: readonly BodyResult[],
  indices: readonly number[],
): StudioDoc {
  const selectedSet = new Set(uniqueValidIndices(bodies, indices));
  let scoped: StudioDoc = {
    ...shown,
    nodes: evaluated.nodes,
    outputs: evaluated.outputs,
    ...(shown.instances?.length
      ? { instances: shown.instances.map(inst => ({ ...inst, hidden: true })) }
      : {}),
  };
  for (let i = 0; i < bodies.length; i++) {
    const keep = selectedSet.has(i);
    scoped = withLook(scoped, bodies[i], { hidden: keep ? undefined : true });
  }
  return scoped;
}
