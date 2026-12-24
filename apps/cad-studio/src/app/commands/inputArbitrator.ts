/**
 * 5-Layer Studio Input Arbitrator (`StudioInputArbitrator`).
 *
 * Industry-grade focus-scoped keyboard arbitration modeled after VS Code
 * `ContextKeyService`, area/region scoping, focus scopes, and
 * Fusion 360 Escape-to-Canvas:
 *
 * - Layer 0: Native & ARIA Control Gate (`text-input` / `control`) + Escape-in-input
 *            blurs and returns focus to `[data-focus-scope="viewport"]` without
 *            cancelling active 3D commands or clearing selection.
 * - Layer 1: Modal / Dialog / Popover / Palette / Context Menu trap.
 * - Layer 2: DOM Panel Focus Scopes (`data-focus-scope="inspector|model-tree|chat|timeline|versions"`).
 * - Layer 3: Viewport Mode × Selection-Kind specificity dispatch (`viewport`).
 * - Layer 4: Explicit Global Whitelist (`globalInInput: true` + command modifier).
 */
import {
  getStudioCommand,
  STUDIO_COMMANDS,
  type StudioCommandId,
  type StudioCommandMode,
} from './commandRegistry';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  getEffectiveChordsForCommand,
  matchesKeyChord,
  parseKeyChord,
  type KeymapPreferences,
} from './keymap';

export type StudioFocusScope =
  | 'viewport'
  | 'inspector'
  | 'model-tree'
  | 'chat'
  | 'timeline'
  | 'versions'
  | 'dialog';

export type FocusedWidgetKind = 'none' | 'text-input' | 'control';

export type ArbitrationDecision =
  | { readonly action: 'allow-global'; readonly commandId: StudioCommandId }
  | { readonly action: 'blur-to-viewport'; readonly target: HTMLElement }
  | {
      readonly action: 'block-native';
      readonly reason: 'text-input' | 'control' | 'dialog' | 'panel-scope';
      readonly scope: StudioFocusScope;
    }
  | { readonly action: 'dispatch-viewport'; readonly scope: StudioFocusScope };

export interface InputArbitrationContext {
  readonly mode: StudioCommandMode;
  readonly activeCommand?: boolean;
  readonly dialogBlocked: boolean;
  readonly paletteOpen: boolean;
  readonly keymap?: KeymapPreferences;
}

const VALID_FOCUS_SCOPES: ReadonlySet<StudioFocusScope> = Object.freeze(
  new Set<StudioFocusScope>([
    'viewport',
    'inspector',
    'model-tree',
    'chat',
    'timeline',
    'versions',
    'dialog',
  ]),
);

const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = Object.freeze(
  new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file']),
);

const TEXT_ARIA_ROLES: ReadonlySet<string> = Object.freeze(
  new Set(['textbox', 'searchbox', 'spinbutton', 'combobox']),
);

const CONTROL_ARIA_ROLES: ReadonlySet<string> = Object.freeze(
  new Set([
    'button',
    'slider',
    'switch',
    'checkbox',
    'radio',
    'tab',
    'menuitem',
    'treeitem',
    'listbox',
    'option',
  ]),
);

const MODAL_TRAP_SELECTOR = '[aria-modal="true"], [role="alertdialog"], [role="menu"], [data-focus-scope="dialog"], [role="dialog"]:not(.hud)';

const PANEL_ISOLATED_SCOPES: ReadonlySet<StudioFocusScope> = Object.freeze(
  new Set<StudioFocusScope>(['inspector', 'model-tree', 'chat', 'timeline', 'versions']),
);

const GLOBAL_WHITELIST_COMMANDS: readonly StudioCommandId[] = Object.freeze(
  STUDIO_COMMANDS.filter(cmd => cmd.globalInInput).map(cmd => cmd.id),
);

function isElementLike(target: EventTarget | null | undefined): target is Element {
  return Boolean(
    target
      && typeof target === 'object'
      && 'tagName' in target
      && typeof (target as { tagName?: unknown }).tagName === 'string',
  );
}

function closestAttr(el: Element, selector: string): Element | null {
  if (typeof el.closest === 'function') {
    return el.closest(selector);
  }
  return null;
}

function getRole(el: Element): string {
  return (el.getAttribute?.('role') ?? '').trim().toLowerCase();
}

function getTagName(el: Element): string {
  return (el.tagName ?? '').toUpperCase();
}

function isContentEditableElement(el: Element): boolean {
  if ('isContentEditable' in el && Boolean((el as HTMLElement).isContentEditable)) {
    return true;
  }
  const attr = el.getAttribute?.('contenteditable');
  return attr === '' || attr === 'true' || attr === 'plaintext-only';
}

/** Classifies the focused DOM node into `'text-input'`, `'control'`, or `'none'`. */
export function classifyFocusedWidget(target: EventTarget | null | undefined): FocusedWidgetKind {
  if (!target || typeof target !== 'object') return 'none';
  if (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement) {
    return 'text-input';
  }
  if (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement) {
    const inputType = (target.type || target.getAttribute?.('type') || 'text').toLowerCase();
    return NON_TEXT_INPUT_TYPES.has(inputType) ? 'control' : 'text-input';
  }
  if (typeof HTMLSelectElement !== 'undefined' && target instanceof HTMLSelectElement) {
    return 'control';
  }
  if (typeof HTMLButtonElement !== 'undefined' && target instanceof HTMLButtonElement) {
    return 'control';
  }
  if (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement && target.isContentEditable) {
    return 'text-input';
  }
  if (!isElementLike(target)) return 'none';
  const tag = getTagName(target);
  const role = getRole(target);

  if (tag === 'TEXTAREA' || isContentEditableElement(target) || TEXT_ARIA_ROLES.has(role)) {
    return 'text-input';
  }
  if (tag === 'INPUT') {
    const inputType = ((target as HTMLInputElement).type || target.getAttribute?.('type') || 'text').toLowerCase();
    return NON_TEXT_INPUT_TYPES.has(inputType) ? 'control' : 'text-input';
  }
  if (tag === 'SELECT' || tag === 'BUTTON' || tag === 'SUMMARY' || CONTROL_ARIA_ROLES.has(role)) {
    return 'control';
  }
  // Check ancestor ARIA control wrapper (e.g. icon/span inside a button, treeitem, or slider).
  const ancestorControl = closestAttr(
    target,
    'button, summary, select, [role="button"], [role="slider"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitem"], [role="treeitem"], [role="listbox"]',
  );
  if (ancestorControl) return 'control';
  const ancestorText = closestAttr(
    target,
    '[contenteditable="true"], [contenteditable=""], [role="textbox"], [role="searchbox"], [role="spinbutton"], [role="combobox"]',
  );
  if (ancestorText) return 'text-input';
  return 'none';
}

/** True when `target` is a standard Studio numeric `<input>` (`type="number"` or `inputMode="decimal"`/`"numeric"`, excluding inline `.dim-edit`). */
export function isSketchNumberBoxTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const isInput = (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement)
    || (isElementLike(target) && getTagName(target) === 'INPUT');
  if (!isInput) return false;
  const el = target as HTMLInputElement;
  if (el.classList?.contains?.('dim-edit')) return false;
  const inputType = (el.type || el.getAttribute?.('type') || '').toLowerCase();
  if (inputType === 'number') return true;
  const inputMode = (el.inputMode || el.getAttribute?.('inputmode') || '').toLowerCase();
  return inputType === 'text' && (inputMode === 'decimal' || inputMode === 'numeric');
}

/** True when `target` lives inside an inline viewport dimension editor (which owns its own Escape). */
export function isInlineDimensionEditorTarget(target: EventTarget | null | undefined): boolean {
  if (!isElementLike(target)) return false;
  if (target.classList?.contains?.('dim-edit')) return true;
  if (target.getAttribute?.('data-measure-inline-input') === 'true') return true;
  return Boolean(closestAttr(target, '.model-dim-editor, .dim-edit, .measure-drive-editor'));
}

/** Resolves the enclosing `data-focus-scope` region, defaulting to `'viewport'` for body/canvas. */
export function resolveFocusScope(target: EventTarget | null | undefined): StudioFocusScope {
  if (!isElementLike(target)) return 'viewport';
  if (closestAttr(target, MODAL_TRAP_SELECTOR)) {
    return 'dialog';
  }
  const scoped = closestAttr(target, '[data-focus-scope]');
  if (scoped) {
    const raw = (scoped.getAttribute?.('data-focus-scope') ?? '').trim() as StudioFocusScope;
    if (VALID_FOCUS_SCOPES.has(raw)) return raw;
  }
  // Legacy fallback: virtualized model tree container before/without wrapper attribute.
  if (closestAttr(target, '[data-virtual-list="model-tree"]')) {
    return 'model-tree';
  }
  return 'viewport';
}

/** Moves focus cleanly back to `[data-focus-scope="viewport"]` without scrolling. */
export function focusViewportScope(doc?: Document | null): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!targetDoc || typeof targetDoc.querySelector !== 'function') return false;
  const viewport = targetDoc.querySelector<HTMLElement>('[data-focus-scope="viewport"]');
  if (!viewport || typeof viewport.focus !== 'function') return false;
  viewport.focus({ preventScroll: true });
  return true;
}

/**
 * Layer 4 — Checks whether `event` matches an explicitly whitelisted `globalInInput: true`
 * command with a primary command modifier (`Mod`/`Ctrl`/`Meta`) held.
 */
export function matchGlobalWhitelistCommand(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): StudioCommandId | null {
  if (!(event.metaKey || event.ctrlKey)) return null;
  // Also allow plain Cmd/Ctrl+K (and Korean IME KeyK) as explicit global Command Palette shortcut.
  const lower = event.key.toLowerCase();
  if (!event.altKey && (lower === 'k' || event.code === 'KeyK')) {
    return 'general.openPalette';
  }
  for (const id of GLOBAL_WHITELIST_COMMANDS) {
    const def = getStudioCommand(id);
    if (!def?.globalInInput) continue;
    const chords = getEffectiveChordsForCommand(id, prefs);
    for (const chord of chords) {
      const parsed = parseKeyChord(chord);
      if (!parsed || !(parsed.mod || parsed.ctrl || parsed.meta)) continue;
      if (matchesKeyChord(event, chord)) {
        return id;
      }
    }
  }
  return null;
}

function isControlOwnedKey(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
): boolean {
  const { key } = event;
  const lower = key.toLowerCase();
  const modifier = Boolean(event.metaKey || event.ctrlKey);
  if (
    key === 'Delete'
    || key === 'Backspace'
    || key === 'Enter'
    || key === ' '
    || event.code === 'Space'
    || key === 'Tab'
    || key === 'Home'
    || key === 'End'
    || key === 'PageUp'
    || key === 'PageDown'
    || /^Arrow(Left|Right|Up|Down)$/.test(key)
  ) {
    return true;
  }
  if (modifier && (lower === 'd' || lower === 'a' || lower === 'c' || lower === 'v' || lower === 'x')) {
    return true;
  }
  return false;
}

function isPlainToolbarButton(target: EventTarget | null | undefined): boolean {
  if (!isElementLike(target)) return false;
  const tag = getTagName(target);
  const role = getRole(target);
  if (tag === 'BUTTON' || tag === 'SUMMARY' || role === 'button') return true;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || isContentEditableElement(target)) return false;
  return Boolean(closestAttr(target, 'button, summary, [role="button"]'));
}

function isNonTypingPanelShortcutTarget(target: EventTarget | null | undefined): boolean {
  if (!isElementLike(target)) return false;
  const tag = getTagName(target);
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || isContentEditableElement(target)) return false;
  const role = getRole(target);
  if (
    TEXT_ARIA_ROLES.has(role)
    || role === 'slider'
    || role === 'listbox'
    || role === 'option'
  ) {
    return false;
  }
  if (
    closestAttr(
      target,
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="searchbox"], [role="spinbutton"], [role="combobox"], [role="slider"], [role="listbox"], [role="option"]',
    )
  ) {
    return false;
  }
  if (
    isPlainToolbarButton(target)
    || role === 'tab'
    || role === 'tablist'
    || role === 'treeitem'
    || role === 'tree'
  ) {
    return true;
  }
  return Boolean(closestAttr(target, '[role="tab"], [role="tablist"], [role="treeitem"], [role="tree"]'));
}

/** True when `event` is a 3D Modeling body clipboard / duplicate shortcut (`Mod+D`, `Mod+C`, `Mod+V`), including Korean IME (`KeyD`/`KeyC`/`KeyV`, #638). */
export function isModelingClipboardOrDuplicateKeyEvent(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'> & { readonly code?: string },
): boolean {
  const modifier = Boolean(event.metaKey || event.ctrlKey);
  if (!modifier || event.altKey || event.shiftKey) return false;
  const lower = event.key.toLowerCase();
  return (
    lower === 'd'
    || lower === 'c'
    || lower === 'v'
    || event.code === 'KeyD'
    || event.code === 'KeyC'
    || event.code === 'KeyV'
  );
}

/**
 * Resolves a standard Undo/Redo shortcut (`Mod+Z`, `Shift+Mod+Z`, or `Ctrl+Y`),
 * handling Caps Lock uppercase `event.key === 'Z'` with `shiftKey === false` as `'undo'`
 * and Korean/non-Latin IME via physical `event.code === 'KeyZ' | 'KeyY'` (#127, #1520).
 */
export function resolveUndoRedoDirection(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'> & { readonly code?: string },
): 'undo' | 'redo' | null {
  const lower = event.key.toLowerCase();
  const modifier = Boolean(event.metaKey || event.ctrlKey);
  if (modifier && !event.altKey && (event.code === 'KeyZ' || lower === 'z')) {
    return event.shiftKey ? 'redo' : 'undo';
  }
  if (event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && (event.code === 'KeyY' || lower === 'y')) {
    return 'redo';
  }
  return null;
}

/** True when `event` is a standard Undo/Redo shortcut (`Mod+Z`, `Shift+Mod+Z`, or `Ctrl+Y`), including Korean IME (`code: 'KeyZ'`/`'KeyY'`, #127) and Caps Lock uppercase `'Z'` (#1520). */
export function isUndoRedoKeyEvent(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'> & { readonly code?: string },
): boolean {
  return resolveUndoRedoDirection(event) !== null;
}

/** True when `event` invokes the global Keyboard & Mouse Help shortcut (`?` or `Shift+/`). */
export function isOpenHelpKeyEvent(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
  prefs: KeymapPreferences = DEFAULT_KEYMAP_PREFERENCES,
): boolean {
  const chords = getEffectiveChordsForCommand('general.openHelp', prefs);
  if (chords.some(chord => matchesKeyChord(event, chord))) return true;
  return !event.ctrlKey && !event.altKey && !event.metaKey
    && (event.key === '?' || (event.code === 'Slash' && Boolean(event.shiftKey)));
}

/** True when `event` is the Sketch Finish shortcut (`Ctrl+Enter` / `Cmd+Enter`, #491). */
export function isSketchFinishKeyEvent(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'> & { readonly code?: string },
): boolean {
  const modifier = Boolean(event.metaKey || event.ctrlKey);
  if (!modifier || event.altKey) return false;
  return event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter';
}

/**
 * Runs the 5-Layer Studio Input Arbitrator for a live `KeyboardEvent`.
 */
export function arbitrateStudioKeyEvent(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'target'>,
  ctx: InputArbitrationContext,
): ArbitrationDecision {
  const target = event.target;
  const prefs = ctx.keymap ?? DEFAULT_KEYMAP_PREFERENCES;
  const widget = classifyFocusedWidget(target);
  const scope = resolveFocusScope(target);
  const modifier = Boolean(event.metaKey || event.ctrlKey);
  const lower = event.key.toLowerCase();

  // Layer 4: Explicit Global Whitelist (Cmd/Ctrl+S, Cmd/Ctrl+K / Shift+Cmd+K, Cmd/Ctrl+L).
  // Allowed to bypass Layers 0-2 unless a blocking modal dialog is active.
  if (!ctx.dialogBlocked && scope !== 'dialog') {
    const globalCmd = matchGlobalWhitelistCommand(event, prefs);
    if (globalCmd) {
      return { action: 'allow-global', commandId: globalCmd };
    }
  }

  // Layer 1: Modal / Dialog / Popover / Palette / Context Menu trap.
  if (ctx.dialogBlocked || ctx.paletteOpen || scope === 'dialog') {
    // Let Escape propagate to the topmost dismiss handler; block all viewport shortcuts.
    if (event.key === 'Escape') {
      return { action: 'dispatch-viewport', scope: 'dialog' };
    }
    return { action: 'block-native', reason: 'dialog', scope: 'dialog' };
  }

  // Active 3D command HUD / HandleValueBox (#109): Escape inside ANY command HUD or inline
  // handle control (<input>, <select>, <button>) cancels the active command cleanly instead
  // of being swallowed as blur-to-viewport by Layer 0 or Layer 2 inspector focus scope.
  if (
    ctx.activeCommand
    && event.key === 'Escape'
    && isElementLike(target)
    && Boolean(closestAttr(target, '.hud, .handle-value'))
    && !isInlineDimensionEditorTarget(target)
  ) {
    return { action: 'dispatch-viewport', scope };
  }

  // Layer 0: Native & ARIA Control Gate.
  if (widget === 'text-input') {
    // Escape-to-Canvas: first Escape inside a text/number input blurs
    // and returns focus to viewport WITHOUT cancelling active command or clearing selection.
    if (event.key === 'Escape' && !isInlineDimensionEditorTarget(target)) {
      return { action: 'blur-to-viewport', target: target as HTMLElement };
    }
    // Sketch Undo/Redo (Mod+Z / Shift+Mod+Z / Ctrl+Y) inside a plain sketch number box (#436):
    // route to Sketch Draft Undo/Redo instead of letting native input undo corrupt e.g. `40 -> 4` mm.
    if (ctx.mode === 'sketch' && (isSketchNumberBoxTarget(target) || isInlineDimensionEditorTarget(target)) && isUndoRedoKeyEvent(event)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Preserve Sketch single-letter tool switch out of a plain sketch number box
    // (only for unmodified [a-z] letters or physical KeyA-KeyZ under Korean/non-Latin IME;
    // Delete/Backspace/Arrows/Cmd+* stay 100% native).
    if (
      ctx.mode === 'sketch'
      && isSketchNumberBoxTarget(target)
      && !modifier
      && !event.altKey
      && !event.shiftKey
      && (/^[a-z]$/i.test(event.key) || /^Key[A-Z]$/.test(event.code ?? ''))
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    // Sketch Finish (Ctrl+Enter / Cmd+Enter, #491) inside a non-inline-dim text/number input:
    // route to viewport handler so the user can always finish Sketch via the displayed shortcut.
    if (ctx.mode === 'sketch' && isSketchFinishKeyEvent(event) && !isInlineDimensionEditorTarget(target)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Sketch Enter inside a non-dim-edit number box blurs the box (existing UX).
    if (ctx.mode === 'sketch' && event.key === 'Enter' && isSketchNumberBoxTarget(target)) {
      return { action: 'blur-to-viewport', target: target as HTMLElement };
    }
    // Active 3D command HUD: Enter inside a command HUD <input> submits/applies the active command
    // (buttons/textarea/special HUD fields stopPropagation before window).
    if (
      ctx.activeCommand
      && (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter')
      && isElementLike(target)
      && getTagName(target) === 'INPUT'
      && ((target as HTMLInputElement).type || '').toLowerCase() !== 'file'
      && Boolean(closestAttr(target, '.hud, .handle-value'))
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    return { action: 'block-native', reason: 'text-input', scope };
  }

  // Layer 2: DOM Panel Focus Scopes (`inspector`, `model-tree`, `chat`, `timeline`, `versions`).
  if (PANEL_ISOLATED_SCOPES.has(scope)) {
    // Allow document Undo/Redo (Mod+Z / Shift+Mod+Z / Ctrl+Y) from non-text panel elements
    // (e.g. clicking a tree row or inspector control then pressing Cmd+Z).
    if (isUndoRedoKeyEvent(event)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Allow Keyboard & Mouse Help (`?`, #699) from any non-text panel control.
    if (isOpenHelpKeyEvent(event, prefs)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Allow Sketch Finish (Ctrl+Enter / Cmd+Enter, #491) from dock/panel controls while sketching.
    if (ctx.mode === 'sketch' && isSketchFinishKeyEvent(event)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Issue #638: When focus sits on a non-typing body/feature row or button inside the Left Model Tree
    // (`data-focus-scope="model-tree"` — rename <input> is isolated by Layer 0 above),
    // allow Mod+D / Mod+C / Mod+V to dispatch Duplicate / Copy / Paste Body directly.
    if (
      scope === 'model-tree'
      && ctx.mode === 'modeling'
      && (widget === 'none' || isNonTypingPanelShortcutTarget(target))
      && isModelingClipboardOrDuplicateKeyEvent(event)
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    // Issue #154 / #1408: When focus sits on a non-text row/button inside the Left Model Tree
    // (`data-focus-scope="model-tree"` — rename <input> is already isolated by Layer 0 above!),
    // allow Delete / Backspace to dispatch `model.deleteSelection` or `sketch.deleteSelection` cleanly with Cmd+Z Undo.
    if (
      scope === 'model-tree'
      && (ctx.mode === 'modeling' || ctx.mode === 'sketch')
      && !modifier
      && !event.altKey
      && !event.shiftKey
      && (
        event.key === 'Delete'
        || event.key === 'Backspace'
        || event.code === 'Delete'
        || event.code === 'Backspace'
      )
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    // Issue #709: In Drawing mode, when focus sits on a non-text element/button in the Drawing
    // inspector (e.g. selecting a dimension row in DimensionsList; text/number inputs are already
    // isolated by Layer 0 above), allow Delete / Backspace to delete the selected annotation.
    if (
      scope === 'inspector'
      && ctx.mode === 'drawing'
      && !modifier
      && !event.altKey
      && !event.shiftKey
      && (widget === 'none' || isPlainToolbarButton(target))
      && (
        event.key === 'Delete'
        || event.key === 'Backspace'
        || event.code === 'Delete'
        || event.code === 'Backspace'
      )
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    // Issue #519: When focus sits on a non-text body/feature row button inside the Left Model Tree,
    // allow single-key modeling/context-bar shortcuts (e.g. G, P, M, U, D, I, C, E, Shift+F) to dispatch
    // directly instead of being swallowed by button focus while keeping Arrow/Space/Enter/Tab tree navigation
    // and inline rename <input> strictly isolated.
    const maybeImeTree = event as Partial<KeyboardEvent>;
    if (
      scope === 'model-tree'
      && ctx.mode === 'modeling'
      && !modifier
      && !event.altKey
      && !maybeImeTree.isComposing
      && maybeImeTree.keyCode !== 229
      && !isControlOwnedKey(event)
      && (widget === 'none' || isPlainToolbarButton(target))
      && (/^[a-z]$/i.test(event.key) || /^Key[A-Z]$/.test(event.code ?? ''))
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    // Issue #72 Bug #5, #533 & #678: In Sketch mode, clicking a Dock chip/button, the Left Model Tree
    // tab (`role="tab"`), or a Model Tree row (`role="treeitem"`) must not swallow single-letter or
    // Shift+letter 2D Sketch tool shortcuts (`L` Line, `R` Rect, `C` Circle, `I` Ellipse, `A` Arc,
    // `Shift+O` Slot, `Shift+S` Spline, `D` Dim, `V` Select, `P` Pen, `E`, `B`, `X`, etc.).
    // Text inputs, sliders, selects, listboxes, and IME composition remain strictly isolated.
    const maybeIme = event as Partial<KeyboardEvent>;
    if (
      ctx.mode === 'sketch'
      && !modifier
      && !event.altKey
      && !maybeIme.isComposing
      && maybeIme.keyCode !== 229
      && (/^[a-z]$/i.test(event.key) || /^Key[A-Z]$/.test(event.code ?? ''))
      && (widget === 'none' || isNonTypingPanelShortcutTarget(target))
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    // Escape on a focused non-text control in an isolated panel returns focus to viewport
    // without cancelling active commands or clearing 3D selection.
    if (event.key === 'Escape' && widget === 'control' && isElementLike(target)) {
      return { action: 'blur-to-viewport', target: target as HTMLElement };
    }
    return {
      action: 'block-native',
      reason: widget === 'control' ? 'control' : 'panel-scope',
      scope,
    };
  }

  // Layer 0 (outside panel scopes, e.g. topbar/ribbon controls):
  // Controls own Delete/Backspace/Space/Enter/Arrow*/Home/End/Tab/Mod+A/C/V/X/D.
  if (widget === 'control') {
    // Allow document Undo/Redo (Mod+Z / Shift+Mod+Z / Ctrl+Y) even when focus sits on
    // a slider, color picker, select dropdown, checkbox, or workspace tab.
    if (isUndoRedoKeyEvent(event)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Allow Keyboard & Mouse Help (`?`, #699) even when focus sits on a toolbar/control widget.
    if (isOpenHelpKeyEvent(event, prefs)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Allow Sketch Finish (Ctrl+Enter / Cmd+Enter, #491) even when focus sits on a toolbar/dock button.
    if (ctx.mode === 'sketch' && isSketchFinishKeyEvent(event)) {
      return { action: 'dispatch-viewport', scope };
    }
    // Issue #709: In Drawing mode, a focused toolbar button (e.g. Select/Linear on the tool rail)
    // must not swallow Delete / Backspace when deleting the selected drawing annotation.
    if (
      ctx.mode === 'drawing'
      && !modifier
      && !event.altKey
      && !event.shiftKey
      && isPlainToolbarButton(target)
      && (
        event.key === 'Delete'
        || event.key === 'Backspace'
        || event.code === 'Delete'
        || event.code === 'Backspace'
      )
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    if (event.key === 'Escape') {
      return { action: 'dispatch-viewport', scope };
    }
    // Issue #638: Allow Mod+D / Mod+C / Mod+V in Modeling mode when focus sits on a ribbon, topbar, or floating toolbar button.
    if (
      ctx.mode === 'modeling'
      && isPlainToolbarButton(target)
      && isModelingClipboardOrDuplicateKeyEvent(event)
    ) {
      return { action: 'dispatch-viewport', scope };
    }
    if (isControlOwnedKey(event)) {
      return { action: 'block-native', reason: 'control', scope };
    }
    // Non-button ARIA/form controls (select, slider, listbox, switch, checkbox, radio)
    // own printable characters too (type-ahead, toggle, value step); in Sketch mode, tabs/treeitems pass through (#678).
    if (!isPlainToolbarButton(target) && !(ctx.mode === 'sketch' && isNonTypingPanelShortcutTarget(target))) {
      return { action: 'block-native', reason: 'control', scope };
    }
  }

  // Layer 3: Viewport Mode × Selection-Kind Specificity Dispatch.
  return { action: 'dispatch-viewport', scope };
}
