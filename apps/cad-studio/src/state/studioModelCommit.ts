import type { Dispatch, SetStateAction } from 'react';
import type { Selection } from '@barocss/cad-model/app';
import { carryOver, spliceRolledBackSuffix, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { featureId } from '@barocss/cad-model/doc';
import { captureSignatures } from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { emptySel } from '../app/studioConstants';
import type { StudioNotice } from '../app/studioNotice';
import { carrySketchSelection } from './profileSelection';

interface ModelCommit {
  next: StudioDoc;
  mode: { capture: boolean; whole: boolean; authored: boolean; keepLater?: boolean };
  source: { doc: StudioDoc; marker: number | null; bodies: readonly BodyResult[]; evaluated(): StudioDoc };
  changes: {
    canChangeDocument(): boolean;
    pushUndo(): void;
    setDoc(next: StudioDoc, whole: boolean): boolean;
    setMarker(marker: null): void;
    setDirty(dirty: true): void;
    setEditNode(index: null): void;
    retireBodies(): void;
    setSelection: Dispatch<SetStateAction<Selection>>;
    setToast(notice: StudioNotice): void;
  };
}

export function commitStudioModel({ next, mode, source, changes }: ModelCommit): boolean {
  if (!changes.canChangeDocument()) return false;

  const { doc, marker, bodies } = source, { capture, whole, authored, keepLater = true } = mode;
  let replayed = 0;
  if (keepLater && marker !== null && !whole && !authored && next.nodes.length > marker) {
    const spliced = spliceRolledBackSuffix(doc, next, marker);
    if (spliced) {
      replayed = doc.nodes.slice(marker).filter(node => node.kind !== 'sketch' && node.kind !== 'driven-sketch').length;
      next = spliced;
    }
  }
  const retainedFeatures = marker === null || whole ? null : new Set(next.nodes.map((_, i) => featureId(next.nodes, i)));
  const dropped = marker !== null && retainedFeatures ? doc.nodes.slice(marker).filter((node, i) =>
    node.kind !== 'sketch' && node.kind !== 'driven-sketch' && !retainedFeatures.has(featureId(doc.nodes, marker + i))).length : 0;

  // Commands write an evaluated view. Whole files and proposal replay already carry authored state.
  if (!whole && !authored) {
    const evaluated = source.evaluated();
    const bodiesModifiedByCommand = next.bodies !== evaluated.bodies;
    next = carryOver(next, evaluated, doc);
    // When a command (e.g. belt-drive material defaults) creates a new `next.bodies` map from `evaluated.bodies`,
    // `carryOver` skips `doc.bodies` and would silently unhide previously hidden unrelated bodies (#1813).
    // Preserve authored `doc.bodies` entries (especially `hidden: true`) for keys the command did not explicitly touch.
    if (bodiesModifiedByCommand && doc.bodies && doc.bodies !== evaluated.bodies) {
      const mergedBodies: NonNullable<StudioDoc['bodies']> = { ...doc.bodies };
      for (const [key, look] of Object.entries(next.bodies ?? {})) {
        const prevLook = doc.bodies[key];
        const evalLook = evaluated.bodies?.[key];
        if (look !== evalLook) {
          mergedBodies[key] = prevLook
            ? { ...prevLook, ...look, ...(prevLook.hidden !== undefined && look.hidden === undefined ? { hidden: prevLook.hidden } : {}) }
            : look;
        }
      }
      next = { ...next, bodies: mergedBodies };
    }
  }
  if (capture) next = captureSignatures(next, bodies);
  // Guard against pushing a no-op dummy "Change" undo entry when the document is structurally unchanged (#1551).
  if (!whole && marker === null && next !== doc) {
    try {
      if (JSON.stringify(next) === JSON.stringify(doc)) {
        changes.setEditNode(null);
        return true;
      }
    } catch {
      // Fall through to normal commit if serialization fails.
    }
  }
  changes.pushUndo();
  if (!changes.setDoc(next, whole)) return false;

  changes.setMarker(null);
  changes.setDirty(true);
  changes.setEditNode(null);
  const sameRootModel = next.nodes === doc.nodes && next.parameters === doc.parameters;
  const hasBodies = Object.keys(next.outputs).length > 0 || (sameRootModel && bodies.length > 0);
  if (!hasBodies) changes.retireBodies();
  if (whole) {
    if (!hasBodies) changes.setSelection(emptySel);
  } else {
    changes.setSelection(current => {
      const carried = carrySketchSelection(current, doc, next);
      if (hasBodies) return carried;
      const { sketches, sketchEdges } = carried;
      return sketches?.length || sketchEdges
        ? { ...emptySel, ...(sketches?.length ? { sketches } : {}), ...(sketchEdges ? { sketchEdges } : {}) }
        : emptySel;
    });
  }
  if (replayed > 0) {
    const locale = loadStudioLocale();
    changes.setToast({
      title: studioT(locale, 'historyBar.rollbackInsertedTitle', { count: replayed }),
      hint: studioT(locale, 'historyBar.rollbackInsertedHint'),
      detail: '',
    });
  } else if (dropped > 0) {
    const locale = loadStudioLocale();
    changes.setToast({
      title: studioT(locale, 'historyBar.rollbackRemovedTitle', { count: dropped }),
      hint: studioT(locale, 'historyBar.rollbackRemovedHint'),
      detail: '',
    });
  }
  return true;
}
