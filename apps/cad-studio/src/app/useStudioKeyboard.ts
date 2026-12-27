import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { bodyName, lookOf } from '@barocss/cad-model/app';
import { commands, refOf, selectedBodies, type Command, type Selection } from '@barocss/cad-model/app';
import { duplicateBody } from '@barocss/cad-model/chat/features';
import type { NameSelection } from '@barocss/cad-model/chat';
import type { DirectGeometry } from '@barocss/cad-model/engine';
import { withNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { bodyKeyFor, featureId } from '@barocss/cad-model/doc';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { SketchState, SketchTool } from '@barocss/cad-model/sketch';
import type { Active } from './commandState';
import { matchesShortcutEvent } from './repeatCommand';
import { TOOLS, switchTool } from './sketchControls';
import { finishActiveOpenSketchChain, hasActiveOpenSketchChain } from '../sketch/sketchUxV2';
import { resolveHistoryEditKeyAction } from './historyEditOverlayLayout';
import {
  createCommandRegistry,
  getStudioCommand,
  STUDIO_COMMANDS,
  studioCommandIdForModelCommand,
  type CommandHandler,
  type StudioCommandContext,
  type StudioCommandId,
  type StudioSelectionKind,
} from './commands/commandRegistry';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  getEffectiveChordsForCommand,
  matchesKeyChord,
  resolveKeyEventToCommand,
  type KeymapPreferences,
} from './commands/keymap';
import {
  arbitrateStudioKeyEvent,
  classifyFocusedWidget,
  focusViewportScope,
  isInlineDimensionEditorTarget,
  isSketchFinishKeyEvent,
  isSketchNumberBoxTarget,
  resolveUndoRedoDirection,
} from './commands/inputArbitrator';
import type { StudioNotice } from './studioNotice';
import type { ViewportHandle } from '../viewport/Viewport';
import { skeletonBoundsOf } from '../skeleton/skeletonBounds';
import { collectSelectableDirectIds } from './directSurfaceSelection';

interface KeyboardModel {
  doc: StudioDoc;
  evaluated: StudioDoc;
  bodiesFor: StudioDoc | null;
  bodies: readonly BodyResult[];
  marker: number | null;
  clipboard: RefObject<{ key: string; featureId: string; pastes: number } | null>;
  chatSelection: RefObject<NameSelection | null>;
  selection: Selection;
  directSelection: string[];
  skeletonSelection?: readonly number[];
  /** True while a feature history editor (`NodeEditor`) is open; prevents Delete/Backspace from deleting the feature being edited (#1860). */
  editingNode?: boolean;
  canChange: () => boolean;
  commit: (next: StudioDoc) => boolean;
  commitDirect: (next: DirectGeometry, selection: string[]) => void;
  deleteSelection: () => void;
  clearSelection: () => void;
  /** Select all free sketches (when sketches are focused or no bodies exist) or all visible bodies via Ctrl/Cmd+A (#1623). */
  selectAll?: () => boolean;
  fit: ViewportHandle['fit'];
  notice: (notice: StudioNotice) => void;
}

export interface KeyboardBindings {
  dialog: {
    blocked: boolean;
    paletteOpen: boolean;
    openPalette: () => void;
    closePalette: () => void;
    openHelp: () => void;
    dismissInspection: () => boolean;
    heldDraftFace?: () => void;
    heldShellFace?: () => void;
    finishEdge?: () => void;
    stepExport?: () => void;
  };
  spatialPin?: {
    open: boolean;
    openPrompt: () => void;
    closePrompt: () => void;
  };
  toggleAiCopilot?: () => void;
  attachSelectionToAi?: () => void;
  keymap?: KeymapPreferences;
  model: KeyboardModel;
  drawing: boolean;
  save: () => void;
  openFilePicker?: () => void;
  replayHistory: (forward: boolean) => void;
  command: { active: Active | null; start: (cmd: Command) => void; apply: () => void; cancel: () => void; repeat: (cmd: Command) => void };
  repeatCommand?: { shortcut: string; run: () => void };
  sketch: {
    current: SketchState | null;
    update: Dispatch<SetStateAction<SketchState | null>>;
    switchTool?: (tool: SketchTool) => void;
    toggleConstruct?: () => void;
    deleteSelection?: () => boolean;
    hasInspectedConstraint?: () => boolean;
    lookAtPlane?: () => void;
    finish: () => void;
    finishAndExtrude?: () => void;
    finishOpenChain?: () => boolean;
    cancelAction: (repeat: boolean) => boolean;
    applyAction: () => boolean;
  };
  cageKey?: (event: KeyboardEvent) => boolean;
  skeletonKey?: (event: KeyboardEvent) => boolean;
  hasSkeletonTypedLength?: () => boolean;
  quickDrawKey?: (event: KeyboardEvent) => boolean;
  quickDraw?: {
    active: boolean;
    hasClosedProfile: boolean;
    cancel: () => void;
    commitDefaultSolid: () => boolean;
  };
  placeOnFaceKey?: (event: KeyboardEvent) => boolean;
  hiddenUnderCursor?: { peek(on: boolean): void; restore(): void };
  assemblySteps?: {
    active: boolean;
    stepBy(delta: number): void;
    go(index: number): void;
    last(): void;
  };
  printFace?: () => void;
  measurement: { active: boolean; canFocus: boolean; focus: () => void; clear: () => void };
  escape: {
    hasDirectCandidate: () => boolean;
    discardDirectCandidate: () => void;
    discardRoute?: () => void;
    invalidateProjection: () => void;
    cancelAssembly?: () => void;
    cancelSectionFacePick: (repeat: boolean) => boolean;
    cancelArmedCommand?: () => boolean;
    dismissNotice?: () => boolean;
    cancelInPlaceEdit?: () => void;
  };
  spacePan?: {
    enabled: boolean;
    heldRef: { current: boolean };
    usedRef: { current: boolean };
    downAtRef: { current: number };
    onHoldChange?: (held: boolean) => void;
  };
}

export function releaseSpacePan(
  bindings: Pick<KeyboardBindings, 'dialog' | 'spacePan'>,
  opts: { openPaletteOnTap?: boolean; now?: number } = {},
): boolean {
  const sp = bindings.spacePan;
  if (!sp?.heldRef.current) return false;
  const used = sp.usedRef.current;
  const elapsed = (opts.now ?? Date.now()) - sp.downAtRef.current;
  sp.heldRef.current = false;
  sp.usedRef.current = false;
  sp.onHoldChange?.(false);
  if (opts.openPaletteOnTap && !used && elapsed < 350 && !bindings.dialog.paletteOpen && !bindings.dialog.blocked) {
    bindings.dialog.openPalette();
    return true;
  }
  return false;
}

/** A run of arrow keys grows the selected body's latest move in the same history step. */
function nudge(model: KeyboardModel, index: number, key: string, step: number): void {
  const { doc, evaluated, bodies, marker, chatSelection, commit } = model;
  const body = bodies[index];
  if (!body) return;
  const ref = refOf(body), top = evaluated.nodes[ref.node];
  const offset: Vec3 = [key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0,
    key === 'ArrowUp' ? step : key === 'ArrowDown' ? -step : 0,
    key === 'PageUp' ? step : key === 'PageDown' ? -step : 0];
  const grow = top?.kind === 'translate' && ref.node === evaluated.nodes.length - 1 && marker === null;
  const next: StudioDoc = grow
    ? { ...doc, nodes: doc.nodes.map((node, i) => i === ref.node && node.kind === 'translate'
      ? { ...node, offset: node.offset.map((v, k) => Math.round((Number(v) + offset[k]) * 1000) / 1000) as Vec3 } : node) }
    : withNode(evaluated, { kind: 'translate', parent: ref, offset });
  chatSelection.current = { faces: [], edges: [], bodies: [grow ? body.key : bodyKeyFor(next.nodes, next.nodes.length - 1)] };
  commit(next);
}

export function deriveSelectionKinds(params: {
  readonly draft: SketchState | null;
  readonly drawing: boolean;
  readonly selection: Selection;
  readonly directSelection?: readonly string[];
  readonly hasInspectedConstraint?: boolean;
}): readonly StudioSelectionKind[] {
  const { draft, drawing, selection, directSelection, hasInspectedConstraint } = params;
  const kinds: StudioSelectionKind[] = [];
  if (draft) {
    if (draft.editDim) kinds.push('sketch-dimension');
    if (hasInspectedConstraint) kinds.push('sketch-constraint');
    if (draft.picked?.length || draft.shape) kinds.push('sketch-entity');
    return kinds;
  }
  if (drawing) {
    return kinds;
  }
  if (selection.faces?.length) kinds.push('face');
  if (selection.edges?.length) kinds.push('edge');
  if (selection.vertices?.length) kinds.push('vertex');
  if (selectedBodies(selection).length || directSelection?.length) kinds.push('body');
  if (selection.sketches?.length) kinds.push('sketch-entity');
  return kinds;
}

export function dispatchKey(event: KeyboardEvent, bindings: KeyboardBindings): void {
  const { dialog, model, drawing, command, sketch, measurement, escape } = bindings;
  if (event.defaultPrevented || event.isComposing || dialog.blocked) return;
  const { active } = command;
  const { current: draft } = sketch;
  const { doc, evaluated, bodies, selection, clipboard, chatSelection } = model;
  const { target, key } = event;
  const lower = key.toLowerCase(), modifier = event.metaKey || event.ctrlKey;
  const codeLetter = /^Key([A-Z])$/.exec(event.code ?? '')?.[1]?.toLowerCase() ?? null;
  const shortcutLetter = /^[a-z]$/.test(lower) ? lower : (codeLetter ?? lower);
  const activeKeymap = bindings.keymap ?? DEFAULT_KEYMAP_PREFERENCES;
  const currentMode = draft ? 'sketch' : drawing ? 'drawing' : 'modeling';
  const widgetKind = classifyFocusedWidget(target);
  const typing = widgetKind === 'text-input';
  const numberBox = isSketchNumberBoxTarget(target);

  // 5-Layer StudioInputArbitrator (Layer 0 Control/Input Gate → Layer 1 Modal Trap →
  // Layer 2 Panel Focus Scopes → Layer 3 Viewport Mode×Selection → Layer 4 Global Whitelist).
  const arbitration = arbitrateStudioKeyEvent(event, {
    mode: currentMode,
    activeCommand: Boolean(active),
    dialogBlocked: dialog.blocked,
    paletteOpen: dialog.paletteOpen,
    keymap: activeKeymap,
  });

  if (arbitration.action === 'allow-global') {
    if (arbitration.commandId === 'general.save') {
      event.preventDefault();
      bindings.save();
      return;
    }
    if (arbitration.commandId === 'general.open') {
      event.preventDefault();
      if (bindings.openFilePicker) {
        bindings.openFilePicker();
      } else if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('barocss:open-file-picker'));
      }
      return;
    }
    if (arbitration.commandId === 'general.toggleAi' && bindings.toggleAiCopilot) {
      event.preventDefault();
      bindings.toggleAiCopilot();
      return;
    }
    if (arbitration.commandId === 'general.openPalette') {
      event.preventDefault();
      bindings.spatialPin?.closePrompt();
      dialog.openPalette();
      return;
    }
    return;
  }

  if (arbitration.action === 'blur-to-viewport') {
    if (bindings.hasSkeletonTypedLength?.() && bindings.skeletonKey?.(event)) {
      if (typeof arbitration.target.blur === 'function') {
        arbitration.target.blur();
      }
      focusViewportScope(arbitration.target.ownerDocument);
      return;
    }
    event.preventDefault();
    if (typeof arbitration.target.blur === 'function') {
      arbitration.target.blur();
    }
    focusViewportScope(arbitration.target.ownerDocument);
    // Issue #586: When Esc is pressed while focus sits on a non-text ribbon/panel control
    // (not a text input) and a prerequisite/guidance popover (e.g. Sew / Patch) is open,
    // dismiss that guidance popover immediately alongside returning focus to the viewport.
    if (key === 'Escape' && widgetKind === 'control') {
      if (!escape.cancelArmedCommand?.()) escape.dismissNotice?.();
    }
    return;
  }

  if (arbitration.action === 'block-native') {
    if (
      arbitration.reason !== 'dialog' &&
      arbitration.reason !== 'text-input' &&
      bindings.hasSkeletonTypedLength?.() &&
      bindings.skeletonKey?.(event)
    ) {
      return;
    }
    return;
  }

  if (modifier && event.altKey && !event.shiftKey && (lower === 'k' || event.code === 'KeyK') && !drawing && bindings.spatialPin) {
    event.preventDefault();
    if (dialog.paletteOpen) dialog.closePalette();
    bindings.spatialPin.openPrompt();
    return;
  }
  const undoRedoDir = resolveUndoRedoDirection(event);
  const sketchNumberBoxUndo = Boolean(draft && (numberBox || isInlineDimensionEditorTarget(target)) && undoRedoDir !== null);
  if (undoRedoDir !== null && typing && !sketchNumberBoxUndo) return;
  if (!typing && event.altKey && !modifier && !event.shiftKey && (event.code === 'KeyM' || lower === 'm') && measurement.canFocus) {
    event.preventDefault(); measurement.focus(); return;
  }
  if (!typing && !modifier && event.altKey && !event.shiftKey && (event.code === 'KeyH' || lower === 'h') && bindings.hiddenUnderCursor) {
    event.preventDefault();
    bindings.hiddenUnderCursor.restore();
    return;
  }
  if (!typing && !modifier && !event.altKey && event.shiftKey && !active && !draft && (event.code === 'KeyH' || lower === 'h') && bindings.hiddenUnderCursor) {
    if (!event.repeat) {
      event.preventDefault();
      bindings.hiddenUnderCursor.peek(true);
    }
    return;
  }
  if (key === 'Tab' && (widgetKind !== 'none' || (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement && target.tabIndex >= 0))) return;
  if (!event.isComposing && (event.code === 'Escape' || key === 'Escape')) {
    const dismiss = dialog.heldDraftFace ?? dialog.heldShellFace ?? dialog.finishEdge ?? dialog.stepExport;
    if (dismiss) { event.preventDefault(); dismiss(); return; }
  }
  if (bindings.cageKey?.(event)) return;
  if (bindings.skeletonKey?.(event)) return;
  // #1164: Never hijack bare modeling shortcuts (R=Rotate, C=Chamfer, A=Align) when a 3D face is selected.
  // Require Shift+R/C/L/A/Q (or the contextual action chip) to enter Modeless Quick Draw from 3D face selection.
  if (!typing && !modifier && !event.altKey && event.shiftKey && !active && !draft && bindings.quickDrawKey?.(event)) return;
  if (undoRedoDir !== null) {
    event.preventDefault();
    if (sketchNumberBoxUndo && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) {
      target.blur();
    }
    bindings.replayHistory(undoRedoDir === 'redo');
    return;
  }
  if (modifier && !event.altKey && !event.shiftKey && (lower === 'a' || event.code === 'KeyA') && !active && !draft && !typing && !drawing) {
    const directIds = collectSelectableDirectIds(doc.direct);
    if (directIds.length > 0 && doc.direct) {
      event.preventDefault();
      model.commitDirect(doc.direct, directIds);
      return;
    }
    if (model.selectAll?.()) {
      event.preventDefault();
      return;
    }
  }
  if (modifier && !event.altKey && !event.shiftKey && (lower === 'c' || event.code === 'KeyC') && !active && !draft && !typing) {
    const picked = selectedBodies(selection);
    const body = picked.length === 1 ? bodies[picked[0]] : undefined;
    if (body) {
      const sourceNodes = model.bodiesFor?.nodes ?? evaluated.nodes;
      clipboard.current = { key: body.key, featureId: featureId(sourceNodes, refOf(body).node), pastes: 0 };
      model.notice({ bodyCopy: true, title: 'Copied', hint: bodyName(doc, body) + ' — ⌘V pastes a copy beside it.', detail: '' });
    }
    return;
  }
  if (modifier && !event.altKey && !event.shiftKey && (lower === 'v' || event.code === 'KeyV') && !active && !draft && !typing && clipboard.current) {
    const copied = clipboard.current;
    const src = bodies.find(body => body.key === copied.key);
    if (!src) return;
    event.preventDefault();
    if (!model.canChange()) return;
    const count = copied.pastes + 1, width = src.mesh.bounds.max[0] - src.mesh.bounds.min[0] + 10;
    const result = duplicateBody(evaluated, refOf(src), [Math.round(width * count), 0, 0]);
    if (!model.commit(result.doc)) return;
    copied.pastes = count;
    chatSelection.current = { faces: [], edges: [], bodies: [bodyKeyFor(result.doc.nodes, result.top)] };
    return;
  }
  if (drawing) return; // Drawing handles its own workspace shortcuts.
  if (!event.isComposing && (event.code === 'Escape' || key === 'Escape')) {
    if (bindings.spatialPin?.open) { event.preventDefault(); bindings.spatialPin.closePrompt(); return; }
    if (sketch.cancelAction(event.repeat)) { event.preventDefault(); return; }
    if (escape.hasDirectCandidate()) { event.preventDefault(); escape.discardDirectCandidate(); return; }
    if (escape.discardRoute) { event.preventDefault(); escape.discardRoute(); return; }
    escape.invalidateProjection();
    if (dialog.paletteOpen) dialog.closePalette();
    else if (draft && !active && (draft.picked?.length || draft.editDim)) sketch.update(s => s && { ...s, picked: [], editDim: null });
    else if (draft && !active && hasActiveOpenSketchChain(draft)) {
      // Two-stage Esc in Line / Arc tool: 1st Esc finishes the active open chain into done
      // while keeping Line/Arc armed so the user can immediately start a new chain; 2nd Esc exits to Select.
      event.preventDefault();
      if (!sketch.finishOpenChain?.()) {
        sketch.update(s => finishActiveOpenSketchChain(s) ?? s);
      }
    }
    else if (draft && !active && bindings.quickDraw?.active) {
      // #1164: In Modeless Quick Draw, once no open line chain is in progress, Esc immediately cancels Quick Draw.
      event.preventDefault();
      bindings.quickDraw.cancel();
      return;
    }
    else if (draft && !active && draft.tool !== 'select' && (draft.shape || draft.done?.length)) {
      if (sketch.switchTool) sketch.switchTool('select');
      else sketch.update(s => s && { ...s, tool: 'select', picked: [], editDim: null });
    }
    else if (draft && !active && draft.tool !== 'select') {
      if (sketch.switchTool) sketch.switchTool('select');
      else sketch.update(s => s && { ...s, tool: 'select', picked: [], editDim: null });
    }
    // Issue #93: Esc in Sketch Mode NEVER exits Sketch — users exit via Finish, ⌘+Enter, E (Extrude), or ×.
    else if (draft && !active) {
      return;
    }
    else if (active) command.cancel();
    else if (escape.cancelInPlaceEdit && resolveHistoryEditKeyAction(key, true) === 'cancel-edit') {
      event.preventDefault();
      escape.cancelInPlaceEdit();
    }
    else if (escape.cancelAssembly) escape.cancelAssembly();
    else if (measurement.active) measurement.clear();
    else if (escape.cancelSectionFacePick(event.repeat)) event.preventDefault();
    else if (escape.cancelArmedCommand?.()) event.preventDefault();
    else if (escape.dismissNotice?.()) event.preventDefault();
    else model.clearSelection();
    return;
  }
  const isEnterKey = (key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter') && ((!event.isComposing && event.keyCode !== 229) || (!modifier && !event.altKey && !event.shiftKey && !typing && hasActiveOpenSketchChain(draft)));
  if (isEnterKey && !modifier && sketch.applyAction()) { event.preventDefault(); return; }
  if (isEnterKey && !modifier && typeof HTMLButtonElement !== 'undefined' && target instanceof HTMLButtonElement && target.closest('[data-workspace-mode]')) return;
  if (isEnterKey && !dialog.paletteOpen && !(typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement && target.type === 'file')) {
    if (draft) {
      if (bindings.quickDraw?.active && bindings.quickDraw.hasClosedProfile && !event.altKey) {
        // #1164: Enter or Mod+Enter with a closed Quick Draw profile commits the 3D solid immediately
        // instead of blurring or discarding the 3D extrusion preview via sketch.finish().
        event.preventDefault();
        if (typing && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) target.blur();
        bindings.quickDraw.commitDefaultSolid();
      } else if (modifier && !event.altKey) {
        // Issue #93 & #491: ⌘+Enter / Ctrl+Enter always finishes 2D Sketch cleanly (even if focus sits on a control or number box).
        event.preventDefault();
        if (typing && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) target.blur();
        sketch.finish();
      } else if (typing) {
        event.preventDefault();
        if (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) target.blur();
      } else if (
        hasActiveOpenSketchChain(draft)
        && draft.shape?.kind === 'polygon'
        && (draft.tool === 'spline'
          ? (draft.shape.spline?.fit.length ?? 0) >= 2
          : draft.shape.points.length >= 2)
      ) {
        // Plain Enter on an active open Line/Arc/Spline chain finishes the chain while keeping the tool armed.
        event.preventDefault();
        if (!sketch.finishOpenChain?.()) {
          sketch.update(s => finishActiveOpenSketchChain(s) ?? s);
        }
      }
    } else if (active) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.shiftKey) command.repeat(active.cmd);
      command.apply();
    }
    return;
  }
  if (dialog.paletteOpen || (typing && !(draft && numberBox && !modifier && !event.altKey && (/^[a-z]$/i.test(key) || /^Key[A-Z]$/.test(event.code ?? ''))))) return;
  if ((key === ' ' || event.code === 'Space') && !modifier && !event.altKey && !event.shiftKey && bindings.spacePan?.enabled) {
    if (dialog.blocked) return;
    event.preventDefault();
    const sp = bindings.spacePan;
    if (!event.repeat) {
      sp.heldRef.current = true;
      sp.downAtRef.current = Date.now();
      sp.usedRef.current = false;
      sp.onHoldChange?.(true);
    }
    return;
  }
  if (/^(Arrow(Left|Right|Up|Down)|PageUp|PageDown)$/.test(key) && !active && !draft && !measurement.active) {
    const picked = selectedBodies(selection);
    if (picked.length === 1 && bodies[picked[0]]) { event.preventDefault(); nudge(model, picked[0], key, event.shiftKey ? 10 : 1); return; }
  }
  if (!active && !draft && !measurement.active && !modifier && !event.altKey && !event.shiftKey && bindings.assemblySteps?.active) {
    if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') { event.preventDefault(); bindings.assemblySteps.stepBy(-1); return; }
    if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'PageDown') { event.preventDefault(); bindings.assemblySteps.stepBy(1); return; }
    if (key === 'Home') { event.preventDefault(); bindings.assemblySteps.go(0); return; }
    if (key === 'End') { event.preventDefault(); bindings.assemblySteps.last(); return; }
  }
  if (!draft && bindings.placeOnFaceKey?.(event)) return;
  const hasCustomRepeatKeymap = Boolean(activeKeymap.overrides['general.repeatLast']?.length);
  if (!hasCustomRepeatKeymap && !typing && !event.repeat && bindings.repeatCommand && matchesShortcutEvent(event, bindings.repeatCommand.shortcut)) {
    if (draft || !active) {
      event.preventDefault();
      bindings.repeatCommand.run();
      return;
    }
  }

  const selectionKinds = deriveSelectionKinds({
    draft,
    drawing,
    selection,
    directSelection: model.directSelection,
    hasInspectedConstraint: sketch.hasInspectedConstraint?.(),
  });
  const commandContext: StudioCommandContext = {
    mode: currentMode,
    hasSelection: selectionKinds.length > 0,
    selectionKinds,
    typing,
    numberBox,
    activeCommand: Boolean(active),
    measurementActive: measurement.active,
    paletteOpen: dialog.paletteOpen,
    dialogBlocked: dialog.blocked,
  };

  const runFitView = () => {
    const picked = selectedBodies(selection).map(i => bodies[i]).filter(body => body && !lookOf(doc, body).hidden);
    const box = picked.length ? {
      min: [0, 1, 2].map(k => Math.min(...picked.map(body => body.mesh.bounds.min[k]))) as Vec3,
      max: [0, 1, 2].map(k => Math.max(...picked.map(body => body.mesh.bounds.max[k]))) as Vec3,
    } : model.skeletonSelection?.length
      ? skeletonBoundsOf(evaluated, { indices: model.skeletonSelection, includeHidden: true }) ?? undefined
      : undefined;
    model.fit(box);
    return true;
  };

  const handlers: Partial<Record<StudioCommandId, CommandHandler>> = {
    'general.openHelp': () => { dialog.openHelp(); return true; },
    'general.openPalette': () => { dialog.openPalette(); return true; },
    ...(bindings.repeatCommand ? {
      'general.repeatLast': () => {
        if (event.repeat || (!draft && active)) return false;
        bindings.repeatCommand?.run();
        return true;
      },
    } : {}),
    'view.fit': runFitView,
    'model.deleteSelection': () => {
      if (model.editingNode) return false;
      if (model.directSelection.length && doc.direct) {
        model.commitDirect({ ...doc.direct, objects: doc.direct.objects.filter(object => !model.directSelection.includes(object.id)) }, []);
      } else {
        model.deleteSelection();
      }
      return true;
    },
    'model.duplicate': () => {
      const dupCmd = commands.find(cmd => cmd.id === 'duplicate');
      if (!dupCmd || active) return false;
      command.start(dupCmd);
      return true;
    },
    ...(bindings.attachSelectionToAi ? {
      'chat.attachSelection': () => {
        bindings.attachSelectionToAi?.();
        return true;
      },
    } : {}),
    ...(bindings.printFace ? {
      'model.printFace': () => {
        bindings.printFace?.();
        return true;
      },
    } : {}),
    'sketch.deleteDimension': () => Boolean(sketch.deleteSelection?.()),
    'sketch.deleteConstraint': () => Boolean(sketch.deleteSelection?.()),
    'sketch.deleteSelection': () => Boolean(sketch.deleteSelection?.()),
    'sketch.toggleConstruction': () => {
      if (typing && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) target.blur();
      if (sketch.toggleConstruct) sketch.toggleConstruct();
      else sketch.update(s => s && { ...s, construct: !s.construct });
      return true;
    },
    ...(sketch.lookAtPlane ? {
      'sketch.lookAt': () => {
        if (typing && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) target.blur();
        sketch.lookAtPlane?.();
        return true;
      },
    } : {}),
    ...(sketch.finishAndExtrude ? {
      'sketch.finishAndExtrude': () => {
        if (typing && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) target.blur();
        sketch.finishAndExtrude?.();
        return true;
      },
    } : {}),
  };

  for (const def of STUDIO_COMMANDS) {
    if (def.sketchTool) {
      const tool = def.sketchTool;
      handlers[def.id] = () => {
        if (typing && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) {
          target.blur();
        } else if (arbitration.scope !== 'viewport' && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) {
          target.blur();
          focusViewportScope(target.ownerDocument);
        }
        if (sketch.switchTool) sketch.switchTool(tool);
        else sketch.update(s => s && switchTool(s, tool));
        return true;
      };
    } else if (def.modelCommandId) {
      const modelId = def.modelCommandId;
      handlers[def.id] = () => {
        const cmd = commands.find(candidate => candidate.id === modelId);
        if (!cmd || active) return false;
        command.start(cmd);
        return true;
      };
    }
  }

  const dispatchableIds = new Set<StudioCommandId>(Object.keys(handlers) as StudioCommandId[]);
  const matchedId = resolveKeyEventToCommand(event, commandContext, activeKeymap, dispatchableIds);
  if (matchedId) {
    const registry = createCommandRegistry(handlers);
    const executed = registry.executeCommand(matchedId, commandContext);
    const matchedDef = getStudioCommand(matchedId);
    if (executed && (matchedId !== 'view.fit' || event.key === 'Home' || /^F\d+$/i.test(event.key))) {
      event.preventDefault();
    } else if (executed && matchedDef?.sketchTool && typing) {
      event.preventDefault();
    }
    return;
  }

  // Issue #638: In 3D Modeling mode, always suppress browser Bookmark dialog on Mod+D
  // and allow Command-First Pick-to-Start for Duplicate when no body is pre-selected.
  if (
    currentMode === 'modeling'
    && !typing
    && getEffectiveChordsForCommand('model.duplicate', activeKeymap).some(chord => matchesKeyChord(event, chord))
  ) {
    event.preventDefault();
    const dupCmd = commands.find(candidate => candidate.id === 'duplicate');
    if (dupCmd && !active) {
      command.start(dupCmd);
    }
    return;
  }

  if (draft) {
    if (!event.shiftKey && !modifier && !event.altKey) {
      const tool = (TOOLS.find(x => x.key.toLowerCase() === shortcutLetter) ?? TOOLS.find(x => x.tool === 'polygon' && shortcutLetter === 'p'))?.tool;
      if (tool && activeKeymap.preset === 'barocss' && !Object.keys(activeKeymap.overrides).length) {
        if (typing) { event.preventDefault(); (target as HTMLElement).blur(); }
        if (sketch.switchTool) sketch.switchTool(tool);
        else sketch.update(s => s && switchTool(s, tool));
      }
    }
    return;
  }
  if (!modifier && !event.altKey) {
    const cmd = commands.find(
      candidate => !studioCommandIdForModelCommand(candidate.id)
        && candidate.shortcut
        && candidate.shortcut.toLowerCase() === (event.shiftKey ? 'shift ' : '') + shortcutLetter,
    );
    if (cmd && !active) { event.preventDefault(); command.start(cmd); }
  }
}

export function useStudioKeyboard(bindings: KeyboardBindings): void {
  // Keep one pair of listeners and use the current render's selection and document at dispatch.
  const current = useRef(bindings);
  current.current = bindings;
  useEffect(() => {
    const isBuildWorkspaceActive = () =>
      typeof document !== 'undefined' && Boolean(document.querySelector('[data-barocss-build-workspace="true"]'));
    const listen = (event: KeyboardEvent) => {
      if (isBuildWorkspaceActive()) return;
      dispatchKey(event, current.current);
    };
    let dismissed = false;
    let sketchAction = false;
    const capture = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isBuildWorkspaceActive()) return;
      const isPlainEnterCode =
        !event.metaKey
        && !event.ctrlKey
        && !event.altKey
        && !event.shiftKey
        && (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter');
      if (event.isComposing && !(event.metaKey || event.ctrlKey) && !(isPlainEnterCode && classifyFocusedWidget(event.target) !== 'text-input')) return;
      // #1301: Intercept Mod+K (Ctrl+K / Cmd+K, including Korean IME KeyK) in capture phase
      // so focused panels/inputs or browser omnibox shortcuts never swallow Command Palette open.
      if (
        (event.metaKey || event.ctrlKey)
        && !event.altKey
        && (event.key.toLowerCase() === 'k' || event.code === 'KeyK')
        && !current.current.dialog.blocked
      ) {
        if (!event.repeat) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (current.current.dialog.paletteOpen) {
            current.current.dialog.closePalette();
          } else {
            current.current.spatialPin?.closePrompt();
            current.current.dialog.openPalette();
          }
        } else {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      // Issue #533: Intercept Ctrl+Enter / Cmd+Enter in capture phase while 2D Sketch is active
      // so focused buttons/panels/inputs calling stopPropagation() cannot swallow Sketch Finish.
      if (
        current.current.sketch.current
        && !current.current.dialog.blocked
        && !current.current.dialog.paletteOpen
        && isSketchFinishKeyEvent(event)
        && !isInlineDimensionEditorTarget(event.target)
        && !(typeof document !== 'undefined' && [...document.querySelectorAll('[role="dialog"]:not(.hud)')].some(el => el.getClientRects().length > 0))
      ) {
        if (!event.repeat) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (typeof HTMLElement !== 'undefined' && event.target instanceof HTMLElement) {
            event.target.blur();
          }
          current.current.sketch.finish();
        } else {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      const captureUndoRedoDir = resolveUndoRedoDirection(event);
      const isNodeEditorNumericTarget = Boolean(
        event.target instanceof HTMLInputElement
        && (event.target.inputMode === 'decimal' || event.target.inputMode === 'numeric' || event.target.type === 'number')
        && (
          event.target.closest('.node-editor')
          || event.target.closest('[data-focus-scope="inspector"]')
          || event.target.closest('[data-testid="kicad-pcb-panel"]')
          || event.target.closest('.dock')
          || event.target.closest('[data-gizmo-inline-input="true"]')
        ),
      );
      if (
        !current.current.dialog.blocked
        && !current.current.dialog.paletteOpen
        && captureUndoRedoDir !== null
        && (
          current.current.sketch.current
            ? (
                classifyFocusedWidget(event.target) !== 'text-input'
                || isSketchNumberBoxTarget(event.target)
                || isInlineDimensionEditorTarget(event.target)
              )
            : (
                !current.current.command.active
                && !current.current.drawing
                && (classifyFocusedWidget(event.target) !== 'text-input' || isNodeEditorNumericTarget)
              )
        )
        && !(typeof document !== 'undefined' && [...document.querySelectorAll('[role="dialog"]:not(.hud)')].some(el => el.getClientRects().length > 0))
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (
          (
            (current.current.sketch.current && (isSketchNumberBoxTarget(event.target) || isInlineDimensionEditorTarget(event.target)))
            || isNodeEditorNumericTarget
          )
          && typeof HTMLElement !== 'undefined'
          && event.target instanceof HTMLElement
        ) {
          event.target.blur();
        }
        current.current.replayHistory(captureUndoRedoDir === 'redo');
        return;
      }
      // Capture-phase Undo/Redo for 3D modeling workspaces (including Sheet Metal / Labs)
      // so focused toolbar/panel buttons calling stopPropagation() cannot swallow Ctrl+Shift+Z Redo (#1397)
      // or Caps Lock uppercase Ctrl+Z Undo (#1520).
      if (
        !current.current.sketch.current
        && !current.current.command.active
        && !current.current.dialog.blocked
        && !current.current.dialog.paletteOpen
        && captureUndoRedoDir !== null
        && classifyFocusedWidget(event.target) !== 'text-input'
        && !(typeof document !== 'undefined' && [...document.querySelectorAll('[role="dialog"]:not(.hud)')].some(el => el.getClientRects().length > 0))
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        current.current.replayHistory(captureUndoRedoDir === 'redo');
        return;
      }
      if (!event.isComposing && (event.code === 'Escape' || event.key === 'Escape')) {
        if (event.target instanceof Element && event.target.closest('.model-dim-editor')) return;
        if (typeof document !== 'undefined' && document.querySelector('[data-sketch-precision-hud="true"][data-sketch-precision-active="true"]')) return;
        if (!event.repeat) dismissed = current.current.dialog.dismissInspection();
        if (!dismissed) {
          // Intercept Esc for active Line / 3-pt Arc open chains even when a toolbar button retains focus (#1577).
          const curSketch = current.current.sketch.current;
          if (
            curSketch
            && !current.current.command.active
            && !current.current.dialog.blocked
            && !current.current.dialog.paletteOpen
            && classifyFocusedWidget(event.target) !== 'text-input'
            && hasActiveOpenSketchChain(curSketch)
          ) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (typeof HTMLElement !== 'undefined' && event.target instanceof HTMLElement) {
              event.target.blur();
            }
            if (!current.current.sketch.finishOpenChain?.()) {
              current.current.sketch.update(s => finishActiveOpenSketchChain(s) ?? s);
            }
          }
          return;
        }
      } else if (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter') {
        if (typeof document !== 'undefined' && document.querySelector('[data-sketch-precision-hud="true"][data-sketch-precision-active="true"]')) return;
        // Intercept plain Enter for active Line / 3-pt Arc open chains (`선 끝내기 Enter`) even if a toolbar button has focus (#1577).
        const curSketch = current.current.sketch.current;
        if (
          !event.repeat
          && !event.metaKey
          && !event.ctrlKey
          && !event.altKey
          && !event.shiftKey
          && curSketch
          && !current.current.command.active
          && !current.current.dialog.blocked
          && !current.current.dialog.paletteOpen
          && classifyFocusedWidget(event.target) !== 'text-input'
          && hasActiveOpenSketchChain(curSketch)
          && curSketch.shape?.kind === 'polygon'
          && curSketch.shape.points.length >= 2
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (typeof HTMLElement !== 'undefined' && event.target instanceof HTMLElement) {
            event.target.blur();
          }
          if (!current.current.sketch.finishOpenChain?.()) {
            current.current.sketch.update(s => finishActiveOpenSketchChain(s) ?? s);
          }
          return;
        }
        if (!event.repeat) {
          sketchAction = event.target instanceof Element && event.target.hasAttribute('data-sketch-action');
          return;
        }
        // An action can disable or unmount its button. Its repeats must not finish the sketch.
        if (!sketchAction) return;
      } else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', capture, true);
    window.addEventListener('keydown', listen);
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.key === ' ') {
        if (releaseSpacePan(current.current, { openPaletteOnTap: true })) event.preventDefault();
      }
      if (event.code === 'KeyH' || event.key === 'Shift' || event.key.toLowerCase() === 'h') {
        current.current.hiddenUnderCursor?.peek(false);
      }
    };
    const blur = () => {
      releaseSpacePan(current.current, { openPaletteOnTap: false });
      current.current.hiddenUnderCursor?.peek(false);
    };
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', capture, true);
      window.removeEventListener('keydown', listen);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);
}
