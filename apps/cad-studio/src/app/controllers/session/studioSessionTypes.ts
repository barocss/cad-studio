import type { MutableRefObject } from 'react';
import type { Command, Selection, Values } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { LeftPanelTab } from '../../workspaceIa';

export interface StudioSessionOptions {
  readonly onActivateSketchShapeIndex?: (shapeIndex: number) => void;
  readonly selectedSketchShapeIndices?: readonly number[];
  readonly onClearSelectedSketchShapes?: () => void;
}

export interface StudioViewActionsBridge {
  restoreHiddenUnderCursor(): void;
  peekFromKeyboard(on: boolean): void;
  togglePeekHidden(): void;
  toggleIsolateSelection(): void;
}

/**
 * Late-bound callback bridge for closures that reference handlers constructed
 * in downstream session slices, preserving strict DAG ordering and zero circular imports.
 */
export interface StudioLateBridgeRefs {
  replaceDoc: (next: StudioDoc, mode?: 'detached' | 'project-open' | 'project' | 'in-place' | 'new-part') => boolean;
  clearReferenceChoices: () => void;
  setCompareBase: (base: null) => void;
  commitParts: (next: Pick<StudioDoc, 'instances' | 'pendingParts'>) => boolean;
  explodeSketchText: () => boolean;
  getEvaluatedSkeletonSel: () => readonly number[];
  start: (cmd: Command, initial?: Values, selectionOverride?: Selection) => boolean;
  viewActions: StudioViewActionsBridge;
  setFlatView: (key: string | null) => void;
  toggleSheetUnfold3D: (key: string) => void;
  setQuickstartDismissed: (dismissed: boolean) => void;
  showLeftTab: (nextTab: LeftPanelTab) => void;
}

export type StudioLateBridgeRef = MutableRefObject<StudioLateBridgeRefs>;
