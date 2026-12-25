import type { StudioDoc } from '@barocss/cad-model/doc';

function valueChanged(a: unknown, b: unknown): boolean {
  if (a === b) return false;
  try {
    return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  } catch {
    return true;
  }
}

/**
 * Returns true iff the transition between `before` and `after` modifies ONLY `doc.drawing`
 * and leaves all 3D model features, instances, mates, parameters, direct edits, and other
 * workspace slices completely untouched (#1606).
 */
export function isDrawingOnlyHistoryStep(before: StudioDoc, after: StudioDoc): boolean {
  if (!valueChanged(before.drawing, after.drawing)) return false;
  if (valueChanged(before.nodes, after.nodes)) return false;
  if (valueChanged(before.outputs, after.outputs)) return false;
  if (valueChanged(before.instances, after.instances)) return false;
  if (valueChanged(before.mates, after.mates)) return false;
  if (valueChanged(before.bodies, after.bodies)) return false;
  if (valueChanged(before.parameters, after.parameters)) return false;
  if (valueChanged(before.direct, after.direct)) return false;
  if (valueChanged(before.assemblyCuts, after.assemblyCuts)) return false;
  if (valueChanged(before.render, after.render)) return false;
  if (valueChanged(before.machining, after.machining)) return false;
  if (valueChanged(before.process, after.process)) return false;
  if (valueChanged(before.simulation, after.simulation)) return false;
  return true;
}

type BlockedListener = (direction: 'undo' | 'redo') => void;

let activeGuardCount = 0;
const blockedListeners = new Set<BlockedListener>();

/**
 * Registers an active 2D Drawing workspace undo/redo boundary.
 * Ref-counted so React StrictMode double-mount/unmount cycles remain balanced.
 */
export function registerDrawingUndoIsolation(onBlocked?: BlockedListener): () => void {
  activeGuardCount += 1;
  if (onBlocked) blockedListeners.add(onBlocked);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    activeGuardCount = Math.max(0, activeGuardCount - 1);
    if (onBlocked) blockedListeners.delete(onBlocked);
  };
}

export function isDrawingUndoIsolationActive(): boolean {
  return activeGuardCount > 0;
}

export function notifyDrawingUndoBlocked(direction: 'undo' | 'redo'): void {
  for (const listener of blockedListeners) {
    listener(direction);
  }
}
