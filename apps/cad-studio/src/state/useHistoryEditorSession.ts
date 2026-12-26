import { useCallback, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { editCommand } from '@barocss/cad-model/app';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { coilHistoryEditCommand, isParametricCoilNode } from '../app/coilHistoryEdit';
import { isParametricRevolvePrimitiveNode, revolvePrimitiveHistoryEditCommand } from '../app/torusHistoryEdit';
import { createPatternHistoryEditCommand, isPatternHistoryEditTarget } from '../app/mcadAxisUnconstrainedCommands';
import { createMirrorHistoryEditCommand, isMirrorHistoryNode } from '../app/mirrorHistoryEditEnhance';
import type { Active } from '../app/commandState';
import {
  withBandSurfaceEditCommand,
  withExtendSurfaceEditHandles,
  withNetworkSurfaceEditHandles,
  withOffsetPlaneEditHandles,
  withOffsetSurfaceEditHandles,
  withRuledSurfaceEditHandles,
  withSurfaceEmbossEditHandles,
  withSurfaceExtrudeEditHandles,
  withSurfacePatchEditHandles,
  withTrimSurfaceEditCommand,
} from '../viewport/gizmos/historyEditGizmo';
import { returnEditorFocus } from '../ui/editorReturnFocus';
import type { useWorkspaceModeExit } from '../ui/useWorkspaceModeExit';
import type { OpenScope } from './openOwnership';

interface HistoryOpener {
  index: number;
  doc: StudioDoc;
  button: HTMLButtonElement;
}

export interface NodeEditorDraftController {
  readonly reset?: () => void;
  readonly redo?: () => void;
  readonly dirty?: boolean;
  readonly canRedo?: boolean;
}

export function useHistoryEditorSession(doc: StudioDoc, openIntent: RefObject<OpenScope>, readActive: () => Active | null) {
  const [editNode, setIndex] = useState<number | null>(null);
  const opener = useRef<HistoryOpener | null>(null);
  const editNodeNow = useRef(editNode);
  editNodeNow.current = editNode;
  const nodeEditorDraft = useRef<NodeEditorDraftController | null>(null);
  const [hasNodeEditorDraft, setHasNodeEditorDraft] = useState(false);
  const [canRedoNodeEditorDraft, setCanRedoNodeEditorDraft] = useState(false);
  const reportNodeEditorDraft = useCallback((draft: NodeEditorDraftController | null) => {
    nodeEditorDraft.current = draft;
    const nextDirty = draft ? (draft.dirty ?? true) : false;
    const nextCanRedo = draft ? Boolean(draft.canRedo) : false;
    setHasNodeEditorDraft(prev => (prev === nextDirty ? prev : nextDirty));
    setCanRedoNodeEditorDraft(prev => (prev === nextCanRedo ? prev : nextCanRedo));
  }, []);

  const setEditNode = useCallback((index: number | null) => {
    opener.current = null;
    if (index === null) {
      nodeEditorDraft.current = null;
      setHasNodeEditorDraft(false);
      setCanRedoNodeEditorDraft(false);
    }
    setIndex(index);
  }, []);
  const openFromHistory = (index: number, button: HTMLButtonElement) => {
    opener.current = { index, doc, button };
    setIndex(index);
  };
  const restoreEditorFocusAfterClose = useCallback((button: HTMLElement | null) => {
    const scope = openIntent.current;
    requestAnimationFrame(() => {
      const page = document;
      const fallback = page.querySelector<HTMLElement>('[data-reference-return]')
        ?? page.querySelector<HTMLElement>('[data-workspace-mode] button:first-child');
      returnEditorFocus(scope, openIntent.current, !readActive() && editNodeNow.current === null, button, fallback, page);
    });
  }, [openIntent, readActive]);
  const closeHistoryEditor = (discardDrafts: () => void) => {
    const target = opener.current;
    if (target?.index === editNode && target.doc === doc) restoreEditorFocusAfterClose(target.button);
    opener.current = null;
    nodeEditorDraft.current = null;
    setHasNodeEditorDraft(false);
    setCanRedoNodeEditorDraft(false);
    discardDrafts();
    setIndex(null);
  };

  return { editNode, editNodeNow, setEditNode, nodeEditorDraft, hasNodeEditorDraft, canRedoNodeEditorDraft, reportNodeEditorDraft, openFromHistory,
    closeHistoryEditor, restoreEditorFocusAfterClose };
}

interface HistoryFeatureNavigationOptions {
  doc: StudioDoc;
  editNode: number | null;
  hasEditorDraft(): boolean;
  readFeatureTransitionDraft(): object | null;
  switchWhenReady: ReturnType<typeof useWorkspaceModeExit>['switchWhenReady'];
  changes: {
    prepare(index: number, node: ModelNode): void;
    openCommand(command: NonNullable<ReturnType<typeof editCommand>>): void;
    openFromHistory(index: number, opener: HTMLButtonElement): void;
    setEditNode(index: number): void;
  };
}

export function createHistoryFeatureNavigation({ doc, editNode, hasEditorDraft, readFeatureTransitionDraft,
  switchWhenReady, changes }: HistoryFeatureNavigationOptions) {
  const openHistoryFeatureAt = (index: number, event?: MouseEvent<HTMLButtonElement>, owns?: () => boolean, onOpened?: () => void) => {
    const node = doc.nodes[index];
    if (!node || (owns && !owns()) || (index === editNode && hasEditorDraft())) return;
    const opener = event?.currentTarget;
    switchWhenReady(() => {
      if (owns && !owns()) return;
      onOpened?.();
      changes.prepare(index, node);
      if (isParametricCoilNode(node)) {
        const coilCmd = coilHistoryEditCommand(index, doc.nodes);
        if (coilCmd) {
          changes.openCommand(coilCmd);
          return;
        }
      }
      if (isParametricRevolvePrimitiveNode(node)) {
        const primitiveCmd = revolvePrimitiveHistoryEditCommand(index, doc.nodes);
        if (primitiveCmd) {
          changes.openCommand(primitiveCmd);
          return;
        }
      }
      if (isPatternHistoryEditTarget(doc.nodes, index)) {
        const patternCmd = createPatternHistoryEditCommand(index, doc);
        if (patternCmd) {
          changes.openCommand(patternCmd);
          return;
        }
      }
      if (isMirrorHistoryNode(doc, index)) {
        const mirrorCmd = createMirrorHistoryEditCommand(doc, index);
        if (mirrorCmd) {
          changes.openCommand(mirrorCmd);
          return;
        }
      }
      if (node.kind === 'text' || node.kind === 'text-relief' || node.kind === 'cylindrical-wrap' || node.kind === 'band-surface' || node.kind === 'blend-surface' || node.kind === 'network-surface' || node.kind === 'ruled-surface' || node.kind === 'surface-patch' || node.kind === 'project-curve' || node.kind === 'surface-emboss' || node.kind === 'offset-plane' || node.kind === 'offset-surface' || node.kind === 'extend-surface' || node.kind === 'surface-extrude' || node.kind === 'trim-surface') {
        const rawCommand = editCommand(index, doc.nodes, doc);
        const command = rawCommand && node.kind === 'surface-emboss'
          ? withSurfaceEmbossEditHandles(rawCommand, index, doc.nodes)
          : rawCommand && node.kind === 'offset-plane'
            ? withOffsetPlaneEditHandles(rawCommand, index, doc.nodes)
            : rawCommand && node.kind === 'offset-surface'
              ? withOffsetSurfaceEditHandles(rawCommand, index, doc.nodes)
              : rawCommand && node.kind === 'extend-surface'
                ? withExtendSurfaceEditHandles(rawCommand, index, doc.nodes)
                : rawCommand && node.kind === 'surface-extrude'
                  ? withSurfaceExtrudeEditHandles(rawCommand, index, doc.nodes)
                  : rawCommand && node.kind === 'trim-surface'
                    ? withTrimSurfaceEditCommand(rawCommand, index, doc.nodes)
                    : rawCommand && node.kind === 'band-surface'
                      ? withBandSurfaceEditCommand(rawCommand, index, doc.nodes)
                      : rawCommand && node.kind === 'network-surface'
                        ? withNetworkSurfaceEditHandles(rawCommand, index, doc.nodes)
                        : rawCommand && node.kind === 'ruled-surface'
                          ? withRuledSurfaceEditHandles(rawCommand, index, doc.nodes)
                          : rawCommand && node.kind === 'surface-patch'
                            ? withSurfacePatchEditHandles(rawCommand, index, doc.nodes)
                            : rawCommand;
        if (command) {
          changes.openCommand(command);
          return;
        }
      }
      if (opener) changes.openFromHistory(index, opener);
      else changes.setEditNode(index);
    }, { event, readFeature: readFeatureTransitionDraft });
  };
  const openHistoryFeature = (event: MouseEvent<HTMLButtonElement>) => {
    const raw = event.currentTarget.dataset.nodeIndex;
    if (raw === undefined) return;
    const index = Number(raw);
    if (Number.isInteger(index) && index >= 0) openHistoryFeatureAt(index, event);
  };
  return { openHistoryFeature, openHistoryFeatureAt };
}
