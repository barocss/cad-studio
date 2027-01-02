import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import type { Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { clearRecovery } from '../app/recovery';
import type { StudioNotice } from '../app/studioNotice';
import type { ProjectDocumentBinding } from '../storage/useProject';
import { carrySketchSelection } from './profileSelection';
import {
  assertHistoryEntryBelongsToDocument,
  canonicalDocumentUri,
} from './documentHistoryIsolation';
import { describeHistoryAction, formatOsShortcut } from './studioHistoryControls';
import type { WorkHistory } from './workOwnership';

type Entry = WorkHistory<StudioDoc>;
type Identity = NonNullable<Entry['documentIdentity']>;
type Setter<T> = Dispatch<SetStateAction<T>>;

interface DocumentHistoryOptions {
  history: {
    undo: Entry[];
    redo: Entry[];
    currentUndo?: RefObject<Entry[]>;
    currentRedo?: RefObject<Entry[]>;
    setUndo: Setter<Entry[]>;
    setRedo: Setter<Entry[]>;
  };
  document: {
    doc: StudioDoc; current: RefObject<StudioDoc>; marker: number | null; currentMarker: RefObject<number | null>;
    setDoc: Setter<StudioDoc>; setMarker: Setter<number | null>; setSelection: Setter<Selection>;
  };
  boundary: {
    clearDraft(): void;
    resetView(): void;
    identity(): Pick<Identity, 'fileName' | 'dirty'>;
    captureBinding(): ProjectDocumentBinding | null;
    restoreBinding(binding: ProjectDocumentBinding | null): void;
    restoreIdentity(identity: Identity): void;
  };
  stop: {
    evaluated: RefObject<StudioDoc>;
    take(doc: StudioDoc, evaluated: StudioDoc, entry: Entry | undefined): Entry | null | undefined;
    markDirty(): void;
    notice(message: StudioNotice): void;
  };
  invalidateWork(): void;
  cancelReview(): void;
  cancel(): void;
  onReplayNotice?(message: StudioNotice): void;
}

export function useDocumentHistoryActions({history, document, boundary, stop, invalidateWork, cancelReview, cancel, onReplayNotice}: DocumentHistoryOptions) {
  const {undo, redo, currentUndo, currentRedo, setUndo, setRedo} = history;
  const {current, currentMarker, setDoc, setMarker, setSelection} = document;
  const {clearDraft, resetView, identity, captureBinding, restoreBinding, restoreIdentity} = boundary;

  const activeDocumentUri = useCallback(
    () => canonicalDocumentUri(captureBinding(), identity().fileName),
    [captureBinding, identity],
  );

  const reverseHistoryEntry = useCallback((target: Entry, doc: StudioDoc, marker: number | null): Entry => {
    const uri = activeDocumentUri();
    if (!target.documentBoundary) return {doc, marker, documentUri: uri};
    clearDraft();
    const documentIdentity = target.documentIdentity && {
      ...identity(),
      documentUri: uri,
      ...(target.documentIdentity.binding !== undefined ? {binding: captureBinding()} : {}),
    };
    return {doc, marker, documentUri: uri, documentBoundary: true, ...(documentIdentity ? {documentIdentity} : {})};
  }, [activeDocumentUri, clearDraft, identity, captureBinding]);

  const restoreHistoryEntry = useCallback((entry: Entry) => {
    const previous = current.current;
    if (entry.documentBoundary) resetView();
    else setSelection(selection => carrySketchSelection(selection, previous, entry.doc));
    (current as { current: StudioDoc }).current = entry.doc;
    (currentMarker as { current: number | null }).current = entry.marker;
    setDoc(entry.doc);
    setMarker(entry.marker);
    if (entry.documentIdentity) {
      restoreBinding(entry.documentIdentity.binding ?? null);
      restoreIdentity(entry.documentIdentity);
      if (!entry.documentIdentity.dirty) clearRecovery();
    }
    cancel();
  }, [current, currentMarker, resetView, setSelection, setDoc, setMarker, restoreBinding, restoreIdentity, cancel]);

  const undoEntry = useCallback((entry: Entry, source: StudioDoc, marker: number | null) => {
    const redoEntry = reverseHistoryEntry(entry, source, marker);
    // Compute next stacks once so synchronous slice-store `fieldRef`s and `setUndo`/`setRedo`
    // never double-pop `undo` or double-push `redo` (#1604, #1603).
    const nextRedo = [...(currentRedo?.current ?? redo), redoEntry];
    const nextUndo = (currentUndo?.current ?? undo).slice(0, -1);
    if (currentRedo) {
      (currentRedo as { current: Entry[] }).current = nextRedo;
    }
    if (currentUndo) {
      (currentUndo as { current: Entry[] }).current = nextUndo;
    }
    setRedo(nextRedo);
    setUndo(nextUndo);
    restoreHistoryEntry(entry);
  }, [undo, redo, currentUndo, currentRedo, reverseHistoryEntry, restoreHistoryEntry, setRedo, setUndo]);

  const doUndo = useCallback(() => {
    cancelReview();
    const entry = (currentUndo?.current ?? undo).at(-1);
    if (!entry || !assertHistoryEntryBelongsToDocument(entry, activeDocumentUri())) return;
    const sourceDoc = current.current;
    const sourceMarker = currentMarker.current;
    const changed = entry.doc !== sourceDoc || entry.marker !== sourceMarker;
    const locale = loadStudioLocale();
    const action = describeHistoryAction(entry.doc, sourceDoc, locale);
    invalidateWork();
    undoEntry(entry, sourceDoc, sourceMarker);
    if (!entry.documentBoundary && changed) {
      onReplayNotice?.({
        title: studioT(locale, 'history.undoneTitle', { action }),
        hint: studioT(locale, 'history.pressRedoHint', { shortcut: formatOsShortcut('⇧⌘Z') }),
        detail: '',
        autoDismissMs: 3600,
        documentSource: { doc: entry.doc },
      });
    }
  }, [undo, currentUndo, current, currentMarker, activeDocumentUri, undoEntry, cancelReview, invalidateWork, onReplayNotice]);

  const doRedo = useCallback(() => {
    cancelReview();
    const entry = (currentRedo?.current ?? redo).at(-1);
    if (!entry || !assertHistoryEntryBelongsToDocument(entry, activeDocumentUri())) return;
    const sourceDoc = current.current;
    const sourceMarker = currentMarker.current;
    const changed = entry.doc !== sourceDoc || entry.marker !== sourceMarker;
    const locale = loadStudioLocale();
    const action = describeHistoryAction(sourceDoc, entry.doc, locale);
    invalidateWork();
    const nextUndoEntry = reverseHistoryEntry(entry, sourceDoc, sourceMarker);
    const restoredEntry: Entry =
      !entry.documentBoundary &&
      entry.doc.nodes.length > sourceDoc.nodes.length &&
      entry.marker !== null &&
      entry.marker <= sourceDoc.nodes.length
        ? { ...entry, marker: null }
        : entry;
    // Compute next stacks once so synchronous slice-store `fieldRef`s and `setUndo`/`setRedo`
    // never double-push `undo` or double-pop `redo` (#1604, #1603).
    const nextUndo = [...(currentUndo?.current ?? undo), nextUndoEntry];
    const nextRedo = (currentRedo?.current ?? redo).slice(0, -1);
    if (currentUndo) {
      (currentUndo as { current: Entry[] }).current = nextUndo;
    }
    if (currentRedo) {
      (currentRedo as { current: Entry[] }).current = nextRedo;
    }
    setUndo(nextUndo);
    setRedo(nextRedo);
    restoreHistoryEntry(restoredEntry);
    if (!entry.documentBoundary && changed) {
      onReplayNotice?.({
        title: studioT(locale, 'history.redoneTitle', { action }),
        hint: studioT(locale, 'history.pressUndoHint', { shortcut: formatOsShortcut('⌘Z') }),
        detail: '',
        autoDismissMs: 3600,
        documentSource: { doc: entry.doc },
      });
    }
  }, [redo, currentRedo, current, currentMarker, activeDocumentUri, restoreHistoryEntry, reverseHistoryEntry, cancelReview, invalidateWork, setUndo, setRedo, onReplayNotice]);

  const cancelWork = () => {
    const entry = stop.take(current.current, stop.evaluated.current, (currentUndo?.current ?? undo).at(-1));
    if (entry === undefined) return;
    const locale = loadStudioLocale();
    if (entry) {
      undoEntry(entry, current.current, currentMarker.current);
      if (!entry.documentIdentity) stop.markDirty();
      stop.notice({ title: studioT(locale, 'history.stoppedTitle'), hint: studioT(locale, 'history.stoppedRevertedHint'), detail: '' });
    } else stop.notice({ title: studioT(locale, 'history.stoppedTitle'), hint: studioT(locale, 'history.stoppedKeptHint'), detail: studioT(locale, 'history.stoppedKeptDetail') });
  };

  return {doUndo, doRedo, cancelWork};
}
