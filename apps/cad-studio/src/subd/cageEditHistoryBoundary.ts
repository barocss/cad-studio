export interface SubdHistoryEntry {
  id: string;
  label: string;
  kind: 'primitive' | 'cage-edit';
  volumeMm3: number;
}

export interface SubdHistoryStack {
  past: SubdHistoryEntry[];
  future: SubdHistoryEntry[];
}

export function createSubdHistoryStack(): SubdHistoryStack {
  return { past: [], future: [] };
}

export function commitSubdPrimitive(
  stack: SubdHistoryStack,
  entry: Omit<SubdHistoryEntry, 'kind'>,
): SubdHistoryStack {
  return {
    past: [...stack.past, { ...entry, kind: 'primitive' }],
    future: [],
  };
}

export function commitCageEditDone(
  stack: SubdHistoryStack,
  entry: Omit<SubdHistoryEntry, 'kind'>,
): SubdHistoryStack {
  return {
    past: [...stack.past, { ...entry, kind: 'cage-edit' }],
    future: [],
  };
}

export function undoSubdStep(stack: SubdHistoryStack): {
  stack: SubdHistoryStack;
  undoneEntry: SubdHistoryEntry | null;
  currentEntry: SubdHistoryEntry | null;
} {
  if (stack.past.length === 0) {
    return { stack, undoneEntry: null, currentEntry: null };
  }
  const undoneEntry = stack.past[stack.past.length - 1];
  const past = stack.past.slice(0, -1);
  return {
    stack: {
      past,
      future: [undoneEntry, ...stack.future],
    },
    undoneEntry,
    currentEntry: past.length > 0 ? past[past.length - 1] : null,
  };
}

export function redoSubdStep(stack: SubdHistoryStack): {
  stack: SubdHistoryStack;
  redoneEntry: SubdHistoryEntry | null;
  currentEntry: SubdHistoryEntry | null;
} {
  if (stack.future.length === 0) {
    return {
      stack,
      redoneEntry: null,
      currentEntry: stack.past.length > 0 ? stack.past[stack.past.length - 1] : null,
    };
  }
  const redoneEntry = stack.future[0];
  const past = [...stack.past, redoneEntry];
  return {
    stack: {
      past,
      future: stack.future.slice(1),
    },
    redoneEntry,
    currentEntry: redoneEntry,
  };
}
