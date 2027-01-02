import { bezierError, wellFormedBezier } from '@barocss/cad-model/sketch';
import { wellFormedEquationCurve } from '@barocss/cad-model/sketch';
import type { SketchPatternGroup, SketchProjectedRef, StudioDoc } from '@barocss/cad-model/doc';
import { getSketchProjectedRefs, withSketchProjectedRefs } from './associativeProjection';
import { getSketchDerivedOps, withSketchDerivedOps, type SketchDerivedOp } from './vectorNetworkSketch';
import { getSketchGeometricConstraints, getSketchShapes, withSketchGeometricConstraints, type PersistedGeometricConstraint } from './sketch2dTransformCore';
import { reopenedOrder } from '@barocss/cad-model/sketch';
import { rectangleOutline } from '@barocss/cad-model/sketch';
import { canonical } from '@barocss/cad-model/doc';
import { isSettled } from '@barocss/cad-model/sketch';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { detachSketchLink, sketchCutInputs } from '../app/sketchControls';

type OutlineStep = { kind: 'outline'; shape: SketchShape };
type DraftStep = Pick<SketchState, 'shape' | 'done' | 'selectedRegionIds' | 'association' | 'associationDetached' | 'plane' | 'anchor' | 'base' | 'editNode' | 'mainIds' | 'clearedSideIds' | 'positional' | 'activeOutlineIndex' | 'tool' | 'band' | 'bandPicks' | 'offsets' | 'offsetSeq' | 'patterns'> & {
  kind: 'draft';
  doc: StudioDoc;
  projectedRefs?: readonly SketchProjectedRef[];
  derivedOps?: readonly SketchDerivedOp[];
  geometricConstraints?: readonly PersistedGeometricConstraint[];
};
type SketchStep = OutlineStep | DraftStep;
type RestoredStep = DraftStep | (OutlineStep & { parked?: { index: number; owner: SketchShape } });

function sameSelectedRegionIds(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  return la.length === lb.length && la.every((id, idx) => id === lb[idx]);
}

function sameProjectedRefs(a: readonly SketchProjectedRef[] | undefined, b: readonly SketchProjectedRef[] | undefined): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  return la.length === lb.length && la.every((ref, idx) => ref.id === lb[idx]?.id && ref.broken === lb[idx]?.broken);
}

function sameGeometricConstraints(
  a: readonly PersistedGeometricConstraint[] | undefined,
  b: readonly PersistedGeometricConstraint[] | undefined,
): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  if (la.length !== lb.length) return false;
  return la.every((c, idx) => c === lb[idx] || canonical(c) === canonical(lb[idx]));
}

function sameDerivedOps(
  a: readonly SketchDerivedOp[] | undefined,
  b: readonly SketchDerivedOp[] | undefined,
): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  if (la.length !== lb.length) return false;
  return la.every((op, idx) => op === lb[idx] || canonical(op) === canonical(lb[idx]));
}

function samePatterns(
  a: readonly SketchPatternGroup[] | undefined,
  b: readonly SketchPatternGroup[] | undefined,
): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  if (la.length !== lb.length) return false;
  return la.every((p, idx) => p === lb[idx] || canonical(p) === canonical(lb[idx]));
}

/**
 * Returns true when transitioning from `before` to `after` only mutates transient selection /
 * active-shape partitioning / tool state without changing authored geometry, regions, constraints,
 * derived ops, projected refs, or offsets — so pure selection clicks NEVER pollute `draftHistory` (#1577).
 */
export function isSelectionOnlySketchChange(before: SketchState, after: SketchState): boolean {
  if (before === after) return true;
  if (
    (before.plane !== after.plane && canonical(before.plane) !== canonical(after.plane))
    || before.anchor !== after.anchor
    || before.base !== after.base
    || before.editNode !== after.editNode
    || before.band !== after.band
    || before.association !== after.association
    || before.associationDetached !== after.associationDetached
    || before.offsets !== after.offsets
    || before.offsetSeq !== after.offsetSeq
    || !samePatterns(before.patterns, after.patterns)
    || !sameSelectedRegionIds(before.selectedRegionIds, after.selectedRegionIds)
    || !sameProjectedRefs(getSketchProjectedRefs(before), getSketchProjectedRefs(after))
    || !sameGeometricConstraints(getSketchGeometricConstraints(before), getSketchGeometricConstraints(after))
    || !sameDerivedOps(getSketchDerivedOps(before), getSketchDerivedOps(after))
  ) {
    return false;
  }
  const shapesA = getSketchShapes(before);
  const shapesB = getSketchShapes(after);
  if (shapesA.length !== shapesB.length) return false;
  // Exact same sequence or 1-to-1 permutation of identical shape objects (e.g. shape <-> done swap on click)
  if (shapesA.every((sh, idx) => sh === shapesB[idx] || canonical(sh) === canonical(shapesB[idx]))) {
    return true;
  }
  const used = new Set<number>();
  for (const shA of shapesA) {
    const idx = shapesB.findIndex((shB, k) => !used.has(k) && (shA === shB || canonical(shA) === canonical(shB)));
    if (idx < 0) return false;
    used.add(idx);
  }
  return true;
}

export function outlineHistoryState(shape: SketchShape): OutlineStep {
  return { kind: 'outline', shape };
}

export function draftHistoryState(doc: StudioDoc, sketch: SketchState, shape = sketch.shape): DraftStep {
  return { kind: 'draft', doc, shape, done: sketch.done, selectedRegionIds: sketch.selectedRegionIds, plane: sketch.plane, anchor: sketch.anchor, base: sketch.base, editNode: sketch.editNode,
    mainIds: sketch.mainIds, clearedSideIds: sketch.clearedSideIds, positional: sketch.positional, activeOutlineIndex: sketch.activeOutlineIndex, tool: sketch.tool, band: sketch.band, bandPicks: sketch.bandPicks, offsets: sketch.offsets, offsetSeq: sketch.offsetSeq, patterns: sketch.patterns, association: sketch.association, associationDetached: sketch.associationDetached, projectedRefs: getSketchProjectedRefs(sketch), derivedOps: getSketchDerivedOps(sketch), geometricConstraints: getSketchGeometricConstraints(sketch) };
}

function orderedMainDraft(step: Omit<DraftStep, 'kind' | 'doc'>): SketchShape[] | null {
  const ids = step.mainIds;
  if (step.editNode === undefined || !ids?.length
    || (step.tool !== 'trim' && step.tool !== 'select' && step.tool !== 'dimension')) return null;
  const ordered = reopenedOrder(step.shape, step.done ?? [], ids), main = ordered[0];
  if (!isSettled(main) || main.construction || main.spline || main.ellipse || main.circles?.length
    || main.ids?.length !== ids.length || !ids.every((id, i) => main.ids?.[i] === id)) return null;
  return ordered;
}

function sameMainOutline(a: SketchShape, b: SketchShape): boolean {
  if (a === b) return true;
  if (!isSettled(a) || !isSettled(b)) return false;
  // Trim can copy a settled polygon and set pending to false when it moves into done.
  const left = Object.entries(a).filter(([key]) => key !== 'pending');
  const right = Object.entries(b).filter(([key]) => key !== 'pending');
  return left.length === right.length && left.every(([key, value]) =>
    Object.hasOwn(b, key) && Object.is(value, (b as unknown as Record<string, unknown>)[key]));
}

function parkedOutlineIndex(step: Omit<DraftStep, 'kind' | 'doc'>, shape: SketchShape): number {
  // A saved Bézier or Equation Curve has no outline side-ID identity. Only the exact unique parked object owns its edit.
  if (shape.kind === 'bezier') {
    if (step.editNode === undefined || (step.tool !== 'select' && step.tool !== 'dimension') || step.shape === shape
      || !wellFormedBezier(shape) || bezierError(shape.poles)) return -1;
    const done = step.done ?? [], index = done.indexOf(shape);
    return index >= 0 && done.lastIndexOf(shape) === index ? index : -1;
  }
  if (shape.kind === 'equation-curve') {
    if (step.editNode === undefined || (step.tool !== 'select' && step.tool !== 'dimension') || step.shape === shape
      || !wellFormedEquationCurve(shape)) return -1;
    const done = step.done ?? [], index = done.indexOf(shape);
    return index >= 0 && done.lastIndexOf(shape) === index ? index : -1;
  }
  const ids = shape.ids;
  if (step.editNode === undefined || (step.tool !== 'select' && step.tool !== 'dimension')
    || !isSettled(shape) || !ids?.length || ids.length !== shape.points.length || new Set(ids).size !== ids.length) return -1;
  const sameOwner = (other: SketchShape) => isSettled(other) && other.ids?.length === ids.length
    && ids.every((id, i) => !!id && id === other.ids?.[i]);
  if (step.shape && sameOwner(step.shape)) return -1;
  const done = step.done ?? [], index = done.findIndex(sameOwner);
  return index >= 0 && !done.some((shape, i) => i > index && sameOwner(shape)) ? index : -1;
}

function activateNewRectangle(step: DraftStep, tool: SketchState['tool']) {
  if (step.editNode !== undefined || step.tool !== 'trim' || step.shape || !step.done
    || (tool !== 'select' && tool !== 'dimension')) return null;
  const material = step.done.filter(shape => !shape.construction);
  const rectangle = material[0];
  if (material.length !== 1 || rectangle?.kind !== 'rectangle') return null;
  const shape = rectangleOutline(rectangle);
  return shape ? { shape, done: step.done.filter(item => item !== rectangle) } : null;
}

/** Only the authored Ellipse tool owner, not an arbitrary polygon with matching coordinates. */
function completedEllipse(shape: SketchShape): boolean {
  return shape.kind === 'polygon' && shape.closed === true && !shape.pending
    && shape.fromEllipse === true && !!shape.ellipse;
}
/** An unchanged open single-arc owner, not proof of which tool created it. */
function completedSingleArc(shape: SketchShape): boolean {
  if (shape.kind !== 'polygon' || shape.closed !== false || shape.pending || shape.points.length !== 2
    || shape.spline || shape.fromSpline || shape.ellipse || shape.fromEllipse
    || shape.bulges?.length !== 2 || !Number.isFinite(shape.bulges[0]) || shape.bulges[0] === 0 || shape.bulges[1] !== 0) return false;
  const [a, b] = shape.points;
  return a.length === 2 && b.length === 2 && [...a, ...b].every(Number.isFinite)
    && (a[0] !== b[0] || a[1] !== b[1]);
}
function completedOpenPolyline(shape: SketchShape): boolean {
  return shape.kind === 'polygon' && shape.closed === false && !shape.pending && shape.points.length >= 2;
}
function isPlacementTool(tool: SketchState['tool']): boolean {
  return tool === 'ellipse' || tool === 'rectangle' || tool === 'circle' || tool === 'slot'
    || tool === 'carc' || tool === 'arc' || tool === 'spline' || tool === 'polygon'
    || tool === 'equation-curve' || tool === 'bezier' || tool === 'text';
}
function placementPartition(step: DraftStep): boolean {
  // Undo/Redo retains the current tool, so an earlier placement's shape can be active
  // under another placement tool. Identity comes from the ordered owners, not the tool label.
  return isPlacementTool(step.tool)
    && (!step.shape || completedEllipse(step.shape) || completedSingleArc(step.shape) || completedOpenPolyline(step.shape) || step.shape.kind === 'rectangle' || step.shape.kind === 'circle' || step.shape.kind === 'slot' || step.shape.kind === 'equation-curve' || step.shape.kind === 'bezier' || step.shape.kind === 'text' || isSettled(step.shape));
}
function samePlacementOwner(a: SketchShape, b: SketchShape): boolean {
  if (a === b) return true;
  if (sameAuthoredShapeInSelect(a, b)) return true;
  if (!(completedEllipse(a) && completedEllipse(b)) && !(completedSingleArc(a) && completedSingleArc(b))) return false;
  // switchTool only adds pending:false. Every geometry/source member retains exact identity.
  const keys = Object.keys(a).filter(key => key !== 'pending');
  return keys.length === Object.keys(b).filter(key => key !== 'pending').length
    && keys.every(key => Object.hasOwn(b, key) && Object.is(
      (a as unknown as Record<string, unknown>)[key], (b as unknown as Record<string, unknown>)[key]));
}

function withoutFalsePending(shape: SketchShape): SketchShape {
  if (shape.kind === 'polygon' && shape.pending === false) {
    const { pending: _pending, ...rest } = shape;
    return rest;
  }
  return shape;
}

function sameAuthoredShapeInSelect(expectedShape: SketchShape, currentShape: SketchShape): boolean {
  if (expectedShape === currentShape) return true;
  // startPicking's only shape conversion: the exact rectangle outline, including side IDs.
  if (expectedShape.kind === 'rectangle') {
    const outline = rectangleOutline(expectedShape);
    return !!outline && canonical(outline) === canonical(withoutFalsePending(currentShape));
  }
  if (currentShape.kind === 'rectangle') {
    const outline = rectangleOutline(currentShape);
    return !!outline && canonical(outline) === canonical(withoutFalsePending(expectedShape));
  }
  // A tool may park a polygon with an explicit pending:false without changing any nested owner.
  if (expectedShape.kind !== 'polygon' || currentShape.kind !== 'polygon' || expectedShape.pending || currentShape.pending) return false;
  const keys = Object.keys(expectedShape).filter(key => key !== 'pending');
  return keys.length === Object.keys(currentShape).filter(key => key !== 'pending').length
    && keys.every(key => Object.hasOwn(currentShape, key) && Object.is(
      (expectedShape as unknown as Record<string, unknown>)[key], (currentShape as unknown as Record<string, unknown>)[key]));
}

/** Selection may repartition the same authored outlines between shape and done (including startPicking's
 * shape/done swap on multi-shape select, and parking the active shape into done when entering Trim/Extend/Split).
 * Never accept cloned/mutated geometry owners or reordered non-main shapes. */
function sameSelectionPartition(expected: DraftStep, current: DraftStep): boolean {
  if (!sameSelectedRegionIds(expected.selectedRegionIds, current.selectedRegionIds)) return false;
  const currentIsCutTool = current.tool === 'trim' || current.tool === 'extend' || current.tool === 'split';
  // Placement selection parks the same authored owners before the next placement.
  // Switching to Trim/Extend/Split also parks the active shape into `done` without mutating geometry (#1784).
  if (current.tool !== 'select' && current.tool !== 'dimension' && !isPlacementTool(current.tool) && !currentIsCutTool) return false;
  const a = sketchCutInputs(expected).shapes, b = sketchCutInputs(current).shapes;
  if (a.length !== b.length) return false;
  if (currentIsCutTool) {
    // Only match when transitioning FROM a non-cut tool with an active shape INTO Trim/Extend/Split
    // (where `switchTool` parked `expected.shape` into `current.done` with `current.shape === null`),
    // preserving exact authored object references and strict canonical order (#1784).
    if (expected.tool === current.tool || expected.shape === null || current.shape !== null) return false;
    return a.every((shape, index) => shape === b[index]);
  }
  if (isPlacementTool(current.tool)) {
    if (expected.shape === current.shape && expected.activeOutlineIndex === current.activeOutlineIndex
      && sameDoneList(expected.done, current.done)) return false;
    return placementPartition(expected) && placementPartition(current)
      && a.every((shape, index) => samePlacementOwner(shape, b[index]));
  }
  // Fast path: identical index order (e.g. activateSelectedShapeInSketch)
  if (a.every((shape, index) => sameAuthoredShapeInSelect(shape, b[index]))) return true;
  if (current.activeOutlineIndex !== undefined) return false;
  // Exact 1-to-1 authored-instance bijection when startPicking rotated shape <-> done on tool switch to Select (#127)
  const used = new Set<number>();
  for (const shape of a) {
    const matchIdx = b.findIndex((other, idx) => !used.has(idx) && sameAuthoredShapeInSelect(shape, other));
    if (matchIdx < 0) return false;
    used.add(matchIdx);
  }
  return true;
}

function sameDoneList(a: readonly SketchShape[] | undefined, b: readonly SketchShape[] | undefined): boolean {
  if (a === b) return true;
  const la = a ?? [];
  const lb = b ?? [];
  return la.length === lb.length && la.every((shape, i) => shape === lb[i]);
}

function matches(expected: SketchStep, current: SketchStep): boolean {
  if (expected.kind === 'outline') {
    if ((expected.shape.kind === 'bezier' || expected.shape.kind === 'equation-curve') && current.kind === 'draft'
      && [current.shape, ...(current.done ?? [])].filter(shape => shape === expected.shape).length !== 1) return false;
    if (expected.shape === current.shape) return true;
    if (current.kind === 'draft' && current.done?.[parkedOutlineIndex(current, expected.shape)] === expected.shape) return true;
    const main = current.kind === 'draft' ? orderedMainDraft(current)?.[0] : undefined;
    return !!main && sameMainOutline(expected.shape, main);
  }
  if (current.kind !== 'draft' || expected.doc !== current.doc || expected.plane !== current.plane
    || expected.anchor !== current.anchor || expected.base !== current.base
    || expected.editNode !== current.editNode || expected.mainIds !== current.mainIds
    || expected.clearedSideIds !== current.clearedSideIds || expected.positional !== current.positional
    || expected.band !== current.band
    || !samePatterns(expected.patterns, current.patterns)
    || !sameSelectedRegionIds(expected.selectedRegionIds, current.selectedRegionIds)
    || !sameProjectedRefs(expected.projectedRefs, current.projectedRefs)
    || !sameDerivedOps(expected.derivedOps, current.derivedOps)
    || !sameGeometricConstraints(expected.geometricConstraints, current.geometricConstraints)
    || expected.association !== current.association || expected.associationDetached !== current.associationDetached) return false;
  if (sameSelectionPartition(expected, current)) return true;
  if (expected.activeOutlineIndex !== current.activeOutlineIndex) return false;
  if (expected.shape === current.shape && sameDoneList(expected.done, current.done)) return true;
  const active = activateNewRectangle(expected, current.tool);
  if (active && current.shape && canonical(active.shape) === canonical(current.shape)
    && active.done.length === current.done?.length
    && active.done.every((shape, i) => shape === current.done?.[i])) return true;
  const a = orderedMainDraft(expected), b = orderedMainDraft(current);
  return !!a && !!b && a.length === b.length && sameMainOutline(a[0], b[0])
    && a.slice(1).every((shape, i) => shape === b[i + 1]);
}

type Edit = { before: SketchStep; after: SketchStep };

function replayStep(current: DraftStep, from: SketchStep, to: SketchStep): RestoredStep {
  if (from.kind === 'outline' && to.kind === 'outline' && from.shape !== current.shape) {
    const index = parkedOutlineIndex(current, from.shape);
    if (current.done?.[index] === from.shape) return { ...to, parked: { index, owner: from.shape } };
  }
  return to;
}

class DraftHistory {
  private done: Edit[] = [];
  private undone: Edit[] = [];

  push(before: SketchStep, after: SketchStep) {
    if (matches(before, after)) return;
    this.done.push({ before, after });
    this.undone = [];
    if (this.done.length > 100) this.done.shift();
  }

  undo(current: DraftStep): RestoredStep | null {
    const step = this.done.at(-1);
    if (!step) return null;
    if (!matches(step.after, current)) { this.clear(); return null; }
    this.done.pop();
    this.undone.push(step);
    return replayStep(current, step.after, step.before);
  }

  redo(current: DraftStep): RestoredStep | null {
    const step = this.undone.at(-1);
    if (!step || !matches(step.before, current)) { this.undone = []; return null; }
    this.undone.pop();
    this.done.push(step);
    return replayStep(current, step.before, step.after);
  }

  available(current: DraftStep): { undo: boolean; redo: boolean } {
    const undo = this.done.at(-1), redo = this.undone.at(-1);
    return { undo: !!undo && matches(undo.after, current), redo: !!redo && matches(redo.before, current) };
  }

  clear() {
    this.done = [];
    this.undone = [];
  }
}

export function createDraftHistory() {
  return new DraftHistory();
}

export function restoreDraftHistory(sketch: SketchState, step: RestoredStep): SketchState {
  if (step.kind === 'outline') {
    if (step.parked) {
      const { index, owner } = step.parked;
      if (sketch.done?.[index] !== owner) return sketch;
      return { ...detachSketchLink(sketch), done: sketch.done.map((shape, i) => i === index ? step.shape : shape),
        picked: sketch.picked?.filter(pick => !pick.done), editDim: null };
    }
    const before = sketch.shape, after = step.shape;
    const ids = isSettled(before) ? before.ids : undefined;
    const sameEdges = isSettled(before) && isSettled(after) && ids && ids.length === before.points.length
      && ids.length === after.points.length && ids.length === after.ids?.length
      && new Set(ids).size === ids.length && ids.every((id, i) => id && id === after.ids?.[i] && !!before.bulges?.[i] === !!after.bulges?.[i]);
    // Attached circles have their own stable side IDs. Never infer their identity from a
    // centre/radius or reuse indices after attachment/removal/reordering.
    const circleIds = isSettled(before) ? before.circleIds : undefined;
    const sameCircles = sameEdges && isSettled(before) && isSettled(after) && circleIds
      && circleIds.length === before.circles?.length && circleIds.length === after.circles?.length
      && circleIds.length === after.circleIds?.length && new Set(circleIds).size === circleIds.length
      && circleIds.every((id, i) => id && id === after.circleIds?.[i]);
    const picked = sameEdges ? (sketch.picked ?? []).filter(pick => !pick.done && Number.isInteger(pick.i)
      && (pick.kind === 'edge' ? !!ids[pick.i] : pick.kind === 'circle' && sameCircles && !!circleIds[pick.i])) : [];
    const restored = { ...detachSketchLink(sketch), shape: step.shape, picked, editDim: null };
    if (sketch.tool !== 'trim' || sketch.shape) return restored;
    const main = orderedMainDraft(sketch)?.[0];
    return main ? { ...restored, shape: null, done: sketch.done?.map(shape => shape === main ? step.shape : shape) } : restored;
  }
  const restored = withSketchGeometricConstraints(
    withSketchDerivedOps(
      withSketchProjectedRefs({ ...sketch, shape: step.shape, done: step.done, selectedRegionIds: step.selectedRegionIds, mainIds: step.mainIds, clearedSideIds: step.clearedSideIds, positional: step.positional, activeOutlineIndex: step.activeOutlineIndex, plane: step.plane, anchor: step.anchor, base: step.base, band: step.band,
        bandPicks: sketch.tool === 'band' ? step.bandPicks : undefined, offsets: step.offsets, offsetSeq: step.offsetSeq, patterns: step.patterns, association: step.association,
        associationDetached: step.associationDetached, picked: [], editDim: null }, step.projectedRefs ?? []),
      step.derivedOps ?? [],
    ),
    step.geometricConstraints ?? [],
  );
  if (step.tool === sketch.tool || (sketch.tool !== 'select' && sketch.tool !== 'dimension')) return restored;
  const active = activateNewRectangle(step, sketch.tool);
  if (active) return { ...restored, shape: active.shape, done: active.done };
  const ordered = orderedMainDraft(step);
  return ordered ? { ...restored, shape: ordered[0], done: ordered.slice(1) } : restored;
}
