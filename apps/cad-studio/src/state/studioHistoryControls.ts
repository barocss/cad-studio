import type { MouseEvent } from 'react';
import { describeChange } from '@barocss/cad-model/app/bodies';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

interface HistoryAvailability { undo: boolean; redo: boolean }
interface EditorHistory {
  availability: HistoryAvailability;
  undo(): void;
  redo(): void;
}
interface HistoryControlsOptions {
  document: {
    current: StudioDoc;
    undo: readonly { doc: StudioDoc }[];
    redo: readonly { doc: StudioDoc }[];
    replay(forward: boolean, event?: MouseEvent<HTMLButtonElement>): void;
  };
  sketch: { editing: boolean; availability: HistoryAvailability | null; replay(forward: boolean): void };
  cage: EditorHistory | null;
  skeleton: EditorHistory | null;
}

function stableJsonChanged(a: unknown, b: unknown): boolean {
  if (a === b) return false;
  try {
    return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  } catch {
    return true;
  }
}

function describeDrawingAction(before: StudioDoc['drawing'], after: StudioDoc['drawing']): string {
  const prev = before as Record<string, unknown> | undefined;
  const next = after as Record<string, unknown> | undefined;
  if (stableJsonChanged(prev?.views, next?.views) || stableJsonChanged(prev?.viewOffsets, next?.viewOffsets)) {
    return 'drawing view move';
  }
  if (
    stableJsonChanged(prev?.dimensions, next?.dimensions)
    || stableJsonChanged(prev?.annotations, next?.annotations)
    || stableJsonChanged(prev?.frames, next?.frames)
    || stableJsonChanged(prev?.datumTargets, next?.datumTargets)
  ) {
    return 'drawing dimension';
  }
  if (
    stableJsonChanged(prev?.sheets, next?.sheets)
    || stableJsonChanged(prev?.sheet, next?.sheet)
    || stableJsonChanged(prev?.scale, next?.scale)
    || stableJsonChanged(prev?.titleBlock, next?.titleBlock)
  ) {
    return 'drawing sheet';
  }
  return 'drawing edit';
}

/**
 * Produces a concise, human-readable label describing the action between `before` and `after`
 * for Undo/Redo tooltips and confirmation toasts (e.g. `Extrude 15 mm`, `parameter wall = 3`,
 * `drawing view move`, `edit mate`, `material assignment`).
 */
export function describeHistoryAction(before: StudioDoc, after: StudioDoc): string {
  const base = describeChange(before, after);
  if (base !== 'change') {
    // Append unit `mm` for bare numeric Extrude / Shell / Chamfer dimensions like `Extrude 15`.
    return base.replace(/\b(Extrude|Shell|Chamfer|Depth)\s+(-?\d+(?:\.\d+)?)$/, '$1 $2 mm');
  }
  const prevParams = before.parameters ?? {};
  const nextParams = after.parameters ?? {};
  const changedParams: string[] = [];
  const allKeys = new Set([...Object.keys(prevParams), ...Object.keys(nextParams)]);
  for (const key of allKeys) {
    if (prevParams[key] !== nextParams[key]) changedParams.push(key);
  }
  if (changedParams.length === 1) {
    const k = changedParams[0];
    const v = nextParams[k];
    return typeof v === 'number' ? `parameter ${k} = ${v}` : `parameter ${k}`;
  }
  if (changedParams.length > 1) {
    return `${changedParams.length} parameters`;
  }
  if (before.drawing !== after.drawing && stableJsonChanged(before.drawing, after.drawing)) {
    return describeDrawingAction(before.drawing, after.drawing);
  }
  if ((before.mates?.length ?? 0) !== (after.mates?.length ?? 0)) {
    return (after.mates?.length ?? 0) > (before.mates?.length ?? 0) ? 'add mate' : 'remove mate';
  }
  if (before.mates !== after.mates && stableJsonChanged(before.mates, after.mates)) {
    return 'edit mate';
  }
  if ((before.instances?.length ?? 0) !== (after.instances?.length ?? 0)) {
    return (after.instances?.length ?? 0) > (before.instances?.length ?? 0)
      ? 'place assembly part'
      : 'remove assembly part';
  }
  if (before.instances !== after.instances && stableJsonChanged(before.instances, after.instances)) {
    return 'edit assembly part';
  }
  if (before.bodies !== after.bodies && stableJsonChanged(before.bodies, after.bodies)) {
    return 'material assignment';
  }
  if (before.render !== after.render) {
    if (stableJsonChanged(before.render?.appearances, after.render?.appearances)) {
      return 'material assignment';
    }
    return 'render settings';
  }
  if (before.process !== after.process) {
    return after.process ? `process ${after.process}` : 'manufacturing process';
  }
  if (before.direct !== after.direct) return 'direct edit';
  return 'change';
}

export function createStudioHistoryControls({ document, sketch, cage, skeleton }: HistoryControlsOptions) {
  const locale = loadStudioLocale();
  const available = sketch.availability ?? cage?.availability ?? skeleton?.availability;
  const draftLabel = cage
    ? studioT(locale, 'history.draft.cage')
    : skeleton
      ? studioT(locale, 'history.draft.sketch3d')
      : sketch.editing
        ? studioT(locale, 'history.draft.sketch')
        : null;
  const undo = document.undo.at(-1), redo = document.redo.at(-1);
  return {
    undo: {
      disabled: available ? !available.undo : !undo,
      text: draftLabel
        ? studioT(locale, 'history.undoAction', { action: draftLabel })
        : undo
          ? studioT(locale, 'history.undoAction', { action: describeHistoryAction(undo.doc, document.current) })
          : studioT(locale, 'history.nothingToUndo'),
    },
    redo: {
      disabled: available ? !available.redo : !redo,
      text: draftLabel
        ? studioT(locale, 'history.redoAction', { action: draftLabel })
        : redo
          ? studioT(locale, 'history.redoAction', { action: describeHistoryAction(document.current, redo.doc) })
          : studioT(locale, 'history.nothingToRedo'),
    },
    replay(forward: boolean, event?: MouseEvent<HTMLButtonElement>) {
      const draft = cage ?? skeleton;
      if (draft) {
        if (forward) draft.redo(); else draft.undo();
      } else if (sketch.editing) {
        sketch.replay(forward);
      } else if (forward ? redo : undo) {
        document.replay(forward, event);
      }
    },
  };
}
