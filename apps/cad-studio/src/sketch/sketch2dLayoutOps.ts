import { type P2, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import {
  EPS,
  MIN_DIM_MM,
  applyShapesToSketch,
  getSketchShapes,
  makeBounds,
  round2,
  validatePositiveSketchDimension,
  type AlignMode,
  type Bounds2D,
  type DistributeAxis,
  type RedlineDistanceGuide,
  type StepRepeatDelta,
} from './sketch2dTransformCore';
import { computeSelectionBounds, computeShapeBounds } from './sketch2dBoundsHitTest';
import { rotateSelectedShapes, scaleSelectedShapes, scaleShapeFromBox, translateSelectedShapes, translateShape } from './sketch2dTransformOps';
import { isShapeFixed } from './sketch2dOffsetMirror';

export function isConstructionActiveForSelection(
  sketch: SketchState | null | undefined,
  selectedIndices: readonly number[],
): boolean {
  if (!sketch) return false;
  const isDrawTool = sketch.tool !== 'select' && sketch.tool !== 'dimension';
  if (isDrawTool) return Boolean(sketch.construct);
  const shapes = getSketchShapes(sketch);
  const valid = selectedIndices.filter(i => i >= 0 && i < shapes.length);
  if (valid.length === 0) return Boolean(sketch.construct);
  return valid.every(i => Boolean(shapes[i]?.construction));
}

/**
 * Unified Construction toggle mutation across Toolbar `보조` pill, Right Inspector switch,
 * Transform header toggle, and `X` shortcut (Wave 24 P0.3).
 */
export function applyUnifiedConstructionToggle(
  sketch: SketchState,
  selectedIndices: readonly number[],
): { readonly next: SketchState; readonly markedConstruction: boolean; readonly scope: 'selection' | 'draw-mode' } {
  const isDrawTool = sketch.tool !== 'select' && sketch.tool !== 'dimension';
  const shapes = getSketchShapes(sketch);
  const valid = selectedIndices.filter(i => i >= 0 && i < shapes.length);
  if (isDrawTool || valid.length === 0) {
    const nextConstruct = !sketch.construct;
    return {
      next: { ...sketch, construct: nextConstruct },
      markedConstruction: nextConstruct,
      scope: 'draw-mode',
    };
  }
  const { shapes: toggled, markedConstruction } = toggleConstructionOnShapes(shapes, valid);
  const next = applyShapesToSketch(sketch, toggled, valid[valid.length - 1], { preserveRegions: true });
  return { next, markedConstruction, scope: 'selection' };
}

/** Toggle `construction` guide state on selected shape indices (#128). */
export function toggleConstructionOnShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
): { readonly shapes: SketchShape[]; readonly markedConstruction: boolean } {
  const valid = selectedIndices.filter(i => i >= 0 && i < shapes.length);
  if (valid.length === 0) return { shapes: [...shapes], markedConstruction: false };
  const allCurrentlyConstruction = valid.every(i => Boolean(shapes[i].construction));
  const nextFlag = !allCurrentlyConstruction;
  const selSet = new Set(valid);
  const nextShapes = shapes.map((sh, i) => {
    if (!selSet.has(i)) return sh;
    if (nextFlag) return { ...sh, construction: true as const };
    const copy = { ...sh } as SketchShape & { construction?: boolean };
    delete copy.construction;
    return copy;
  });
  return { shapes: nextShapes, markedConstruction: nextFlag };
}

function isFiniteBox(box: Bounds2D | null | undefined): box is Bounds2D {
  return Boolean(
    box &&
    Number.isFinite(box.minX) &&
    Number.isFinite(box.maxX) &&
    Number.isFinite(box.minY) &&
    Number.isFinite(box.maxY) &&
    Number.isFinite(box.cx) &&
    Number.isFinite(box.cy) &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height),
  );
}

/** Deep-clone selected shapes translated by `(dx, dy)` and return appended indices. */
export function cloneSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  dx = 0,
  dy = 0,
): { readonly shapes: SketchShape[]; readonly newIndices: number[] } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    return { shapes: [...shapes], newIndices: [] };
  }
  const next = [...shapes];
  const newIndices: number[] = [];
  for (const idx of selectedIndices) {
    const sh = shapes[idx];
    if (!sh) continue;
    const cloned = translateShape(structuredClone(sh), dx, dy);
    newIndices.push(next.length);
    next.push(cloned);
  }
  return { shapes: next, newIndices };
}

/** Clone selected shapes and apply a saved Step-and-Repeat delta (`⌘D`). */
export function duplicateStepRepeatShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  lastDelta: StepRepeatDelta | null,
): { readonly shapes: SketchShape[]; readonly newIndices: number[] } {
  if (!lastDelta || lastDelta.kind === 'move') {
    const dx = lastDelta?.dx ?? 10;
    const dy = lastDelta?.dy ?? -10;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      return { shapes: [...shapes], newIndices: [] };
    }
    return cloneSelectedShapes(shapes, selectedIndices, dx, dy);
  }
  if (lastDelta.kind === 'rotate' && lastDelta.angleDeg !== undefined && !Number.isFinite(lastDelta.angleDeg)) {
    return { shapes: [...shapes], newIndices: [] };
  }
  if (
    lastDelta.kind === 'scale' &&
    ((lastDelta.scaleX !== undefined && !Number.isFinite(lastDelta.scaleX)) ||
      (lastDelta.scaleY !== undefined && !Number.isFinite(lastDelta.scaleY)))
  ) {
    return { shapes: [...shapes], newIndices: [] };
  }
  const cloned = cloneSelectedShapes(shapes, selectedIndices, 0, 0);
  const box = computeSelectionBounds(cloned.shapes, cloned.newIndices);
  if (!isFiniteBox(box)) return cloned;
  if (lastDelta.kind === 'rotate' && lastDelta.angleDeg) {
    return {
      shapes: rotateSelectedShapes(cloned.shapes, cloned.newIndices, [box.cx, box.cy], lastDelta.angleDeg),
      newIndices: cloned.newIndices,
    };
  }
  if (lastDelta.kind === 'scale') {
    const sx = lastDelta.scaleX ?? 1;
    const sy = lastDelta.scaleY ?? 1;
    const nextW = Math.max(MIN_DIM_MM, box.width * sx);
    const nextH = Math.max(MIN_DIM_MM, box.height * sy);
    const nextBox = makeBounds(
      box.cx - nextW * 0.5,
      box.cy - nextH * 0.5,
      box.cx + nextW * 0.5,
      box.cy + nextH * 0.5,
    );
    return {
      shapes: scaleSelectedShapes(cloned.shapes, cloned.newIndices, box, nextBox),
      newIndices: cloned.newIndices,
    };
  }
  return cloned;
}

/** Remove all selected shapes cleanly from the shape list. */
export function deleteSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
): SketchShape[] {
  const selSet = new Set(selectedIndices);
  return shapes.filter((_, i) => !selSet.has(i));
}

/** Align `>= 2` selected shapes along 6 2D alignment axes. */
export function alignSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  mode: AlignMode,
): SketchShape[] {
  if (selectedIndices.length < 2) return [...shapes];
  const groupBox = computeSelectionBounds(shapes, selectedIndices);
  if (!groupBox) return [...shapes];
  const selSet = new Set(selectedIndices);

  return shapes.map((sh, i) => {
    if (!selSet.has(i)) return sh;
    const b = computeShapeBounds(sh);
    if (!b) return sh;
    let dx = 0;
    let dy = 0;
    switch (mode) {
      case 'left':
        dx = groupBox.minX - b.minX;
        break;
      case 'center-h':
        dx = groupBox.cx - b.cx;
        break;
      case 'right':
        dx = groupBox.maxX - b.maxX;
        break;
      case 'top':
        dy = groupBox.maxY - b.maxY;
        break;
      case 'center-v':
        dy = groupBox.cy - b.cy;
        break;
      case 'bottom':
        dy = groupBox.minY - b.minY;
        break;
    }
    return translateShape(sh, dx, dy);
  });
}

/** Distribute `>= 3` selected shapes with equal edge-to-edge gaps along X or Y. */
export function distributeSelectedShapes(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  axis: DistributeAxis,
): SketchShape[] {
  if (selectedIndices.length < 3) return [...shapes];
  const items = selectedIndices
    .map(index => {
      const sh = shapes[index];
      const box = sh ? computeShapeBounds(sh) : null;
      return sh && isFiniteBox(box) ? { index, box } : null;
    })
    .filter((v): v is { index: number; box: Bounds2D } => v !== null);
  if (items.length < 3) return [...shapes];

  items.sort((a, b) => (axis === 'horizontal' ? a.box.minX - b.box.minX : a.box.minY - b.box.minY));

  const first = items[0].box;
  const last = items[items.length - 1].box;
  const totalSpan = axis === 'horizontal' ? last.maxX - first.minX : last.maxY - first.minY;
  const sumSizes = items.reduce((acc, it) => acc + (axis === 'horizontal' ? it.box.width : it.box.height), 0);
  const gap = (totalSpan - sumSizes) / (items.length - 1);

  const deltaByIndex = new Map<number, P2>();
  let cursor = axis === 'horizontal' ? first.minX : first.minY;
  for (const item of items) {
    if (axis === 'horizontal') {
      deltaByIndex.set(item.index, [cursor - item.box.minX, 0]);
      cursor += item.box.width + gap;
    } else {
      deltaByIndex.set(item.index, [0, cursor - item.box.minY]);
      cursor += item.box.height + gap;
    }
  }

  return shapes.map((sh, i) => {
    const d = deltaByIndex.get(i);
    return d ? translateShape(sh, d[0], d[1]) : sh;
  });
}

/** Apply numeric Transform Inspector edits (`x`, `y`, `width`, `height`, `rotationDeg`) directly. */
export function applyNumericBoxTransform(
  shapes: readonly SketchShape[],
  selectedIndices: readonly number[],
  patch: {
    readonly cx?: number;
    readonly cy?: number;
    readonly width?: number;
    readonly height?: number;
    readonly rotationDeg?: number;
  },
): SketchShape[] {
  const movableIndices = selectedIndices.filter(i => i >= 0 && i < shapes.length && !isShapeFixed(shapes[i]));
  if (movableIndices.length === 0) return [...shapes];
  const baseBox = computeSelectionBounds(shapes, movableIndices);
  if (!baseBox) return [...shapes];
  let next = [...shapes];

  if (patch.cx !== undefined || patch.cy !== undefined) {
    const dx = patch.cx !== undefined ? patch.cx - baseBox.cx : 0;
    const dy = patch.cy !== undefined ? patch.cy - baseBox.cy : 0;
    next = translateSelectedShapes(next, movableIndices, dx, dy);
  }

  if (patch.width !== undefined || patch.height !== undefined) {
    if (
      (patch.width !== undefined && !validatePositiveSketchDimension(patch.width).ok) ||
      (patch.height !== undefined && !validatePositiveSketchDimension(patch.height).ok)
    ) {
      return next;
    }
    const curBox = computeSelectionBounds(next, movableIndices) ?? baseBox;
    const w = patch.width !== undefined ? Math.max(MIN_DIM_MM, patch.width) : curBox.width;
    const h = patch.height !== undefined ? Math.max(MIN_DIM_MM, patch.height) : curBox.height;
    const nextBox = makeBounds(
      curBox.cx - w * 0.5,
      curBox.cy - h * 0.5,
      curBox.cx + w * 0.5,
      curBox.cy + h * 0.5,
    );
    next = scaleSelectedShapes(next, movableIndices, curBox, nextBox);
  }

  if (patch.rotationDeg !== undefined && Math.abs(patch.rotationDeg) > 1e-4) {
    const curBox = computeSelectionBounds(next, movableIndices) ?? baseBox;
    next = rotateSelectedShapes(next, movableIndices, [curBox.cx, curBox.cy], patch.rotationDeg);
  }

  return next;
}

/**
 * Compute Option-hover Red-Line Distance Guides between a selected bounding box
 * and a hovered target bounding box (or sketch origin `[0, 0]`).
 */
export function computeAltRedlineGuides(
  selectedBox: Bounds2D,
  targetBox: Bounds2D,
): readonly RedlineDistanceGuide[] {
  const guides: RedlineDistanceGuide[] = [];

  // Horizontal edge-to-edge gap (if separated in X)
  if (selectedBox.maxX < targetBox.minX - 0.05) {
    const dist = round2(targetBox.minX - selectedBox.maxX);
    const yMid = round2(
      Math.max(Math.min(selectedBox.cy, targetBox.maxY), targetBox.minY),
    );
    guides.push({
      kind: 'gap-x',
      from: [selectedBox.maxX, yMid],
      to: [targetBox.minX, yMid],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else if (targetBox.maxX < selectedBox.minX - 0.05) {
    const dist = round2(selectedBox.minX - targetBox.maxX);
    const yMid = round2(
      Math.max(Math.min(selectedBox.cy, targetBox.maxY), targetBox.minY),
    );
    guides.push({
      kind: 'gap-x',
      from: [targetBox.maxX, yMid],
      to: [selectedBox.minX, yMid],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else {
    // Overlapping in X -> show center-to-center ΔX if nonzero
    const dx = round2(Math.abs(targetBox.cx - selectedBox.cx));
    if (dx > 0.05) {
      guides.push({
        kind: 'align-x',
        from: [selectedBox.cx, selectedBox.cy],
        to: [targetBox.cx, selectedBox.cy],
        distanceMm: dx,
        label: `ΔX ${dx} mm`,
      });
    }
  }

  // Vertical edge-to-edge gap (if separated in Y)
  if (selectedBox.maxY < targetBox.minY - 0.05) {
    const dist = round2(targetBox.minY - selectedBox.maxY);
    const xMid = round2(
      Math.max(Math.min(selectedBox.cx, targetBox.maxX), targetBox.minX),
    );
    guides.push({
      kind: 'gap-y',
      from: [xMid, selectedBox.maxY],
      to: [xMid, targetBox.minY],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else if (targetBox.maxY < selectedBox.minY - 0.05) {
    const dist = round2(selectedBox.minY - targetBox.maxY);
    const xMid = round2(
      Math.max(Math.min(selectedBox.cx, targetBox.maxX), targetBox.minX),
    );
    guides.push({
      kind: 'gap-y',
      from: [xMid, targetBox.maxY],
      to: [xMid, selectedBox.minY],
      distanceMm: dist,
      label: `${dist} mm`,
    });
  } else {
    const dy = round2(Math.abs(targetBox.cy - selectedBox.cy));
    if (dy > 0.05) {
      guides.push({
        kind: 'align-y',
        from: [selectedBox.cx, selectedBox.cy],
        to: [selectedBox.cx, targetBox.cy],
        distanceMm: dy,
        label: `ΔY ${dy} mm`,
      });
    }
  }

  return guides;
}
