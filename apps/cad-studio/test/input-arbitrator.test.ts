import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc } from '@barocss/cad-model/doc';
import {
  arbitrateStudioKeyEvent,
  classifyFocusedWidget,
  resolveFocusScope,
  type StudioFocusScope,
} from '../src/app/commands/inputArbitrator';
import { dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';

interface StubElement {
  tagName: string;
  type?: string;
  role?: string;
  scope?: StudioFocusScope;
  inDialog?: boolean;
  inHud?: boolean;
  inModelTree?: boolean;
  isContentEditable?: boolean;
  blurred?: boolean;
  viewportFocused?: boolean;
  classList: { contains(cls: string): boolean };
  getAttribute(name: string): string | null;
  closest(selector: string): StubElement | null;
  blur(): void;
  ownerDocument: {
    querySelector(selector: string): { focus(opts?: FocusOptions): void } | null;
  };
}

function makeStubElement(opts: {
  tagName: string;
  type?: string;
  role?: string;
  scope?: StudioFocusScope;
  inDialog?: boolean;
  inHud?: boolean;
  inModelTree?: boolean;
  isContentEditable?: boolean;
  dimEdit?: boolean;
}): StubElement {
  const el: StubElement = {
    tagName: opts.tagName.toUpperCase(),
    type: opts.type,
    role: opts.role,
    scope: opts.scope,
    inDialog: opts.inDialog,
    inHud: opts.inHud,
    inModelTree: opts.inModelTree,
    isContentEditable: opts.isContentEditable,
    blurred: false,
    viewportFocused: false,
    classList: {
      contains(cls: string) {
        return cls === 'dim-edit' && Boolean(opts.dimEdit);
      },
    },
    getAttribute(name: string) {
      if (name === 'role') return opts.role ?? null;
      if (name === 'type') return opts.type ?? null;
      if (name === 'data-focus-scope') return opts.scope ?? null;
      if (name === 'contenteditable') return opts.isContentEditable ? 'true' : null;
      return null;
    },
    closest(selector: string) {
      if (selector.includes('[role="dialog"]') && (opts.inDialog || opts.scope === 'dialog' || opts.role === 'dialog' || opts.role === 'menu') && !opts.inHud) {
        return el;
      }
      if (selector === '[data-focus-scope]' && opts.scope) {
        return el;
      }
      if (selector === '[data-virtual-list="model-tree"]' && opts.inModelTree) {
        return el;
      }
      if (selector === '.hud' && opts.inHud) {
        return el;
      }
      if (selector.includes('.dim-edit') && opts.dimEdit) {
        return el;
      }
      return null;
    },
    blur() {
      el.blurred = true;
    },
    ownerDocument: {
      querySelector(selector: string) {
        if (selector === '[data-focus-scope="viewport"]') {
          return {
            focus() {
              el.viewportFocused = true;
            },
          };
        }
        return null;
      },
    },
  };
  return el;
}

function makeKeyEvent(
  key: string,
  target: unknown = null,
  mods: Partial<{ code: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {},
): KeyboardEvent & { _prevented: boolean } {
  const ev = {
    key,
    code: mods.code ?? (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key),
    shiftKey: Boolean(mods.shiftKey),
    ctrlKey: Boolean(mods.ctrlKey),
    altKey: Boolean(mods.altKey),
    metaKey: Boolean(mods.metaKey),
    repeat: false,
    defaultPrevented: false,
    isComposing: false,
    target,
    _prevented: false,
    preventDefault() {
      this._prevented = true;
      this.defaultPrevented = true;
    },
  };
  return ev as unknown as KeyboardEvent & { _prevented: boolean };
}

describe('5-Layer StudioInputArbitrator & data-focus-scope isolation', () => {
  it('Layer 0: classifies all native & ARIA text inputs and interactive controls accurately', () => {
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'input', type: 'number' })), 'text-input');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'textarea' })), 'text-input');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'div', isContentEditable: true })), 'text-input');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'div', role: 'textbox' })), 'text-input');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'div', role: 'searchbox' })), 'text-input');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'div', role: 'spinbutton' })), 'text-input');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'div', role: 'combobox' })), 'text-input');

    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'input', type: 'range' })), 'control');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'input', type: 'checkbox' })), 'control');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'select' })), 'control');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'button' })), 'control');
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'summary' })), 'control');
    for (const role of ['slider', 'switch', 'checkbox', 'radio', 'tab', 'menuitem', 'treeitem', 'listbox']) {
      assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'div', role })), 'control');
    }
    assert.equal(classifyFocusedWidget(makeStubElement({ tagName: 'canvas', scope: 'viewport' })), 'none');
  });

  it('Layer 0 & Layer 2: blocks Delete, Backspace, Arrows, and Cmd+D in Inspector/Chat/Versions/Timeline & tree rename inputs, while allowing Delete/Backspace on model-tree rows (#154)', () => {
    const inspectorInput = makeStubElement({ tagName: 'input', type: 'number', scope: 'inspector' });
    const inspectorSlider = makeStubElement({ tagName: 'div', role: 'slider', scope: 'inspector' });
    const inspectorButton = makeStubElement({ tagName: 'button', scope: 'inspector' });
    const treeRow = makeStubElement({ tagName: 'div', role: 'treeitem', scope: 'model-tree' });
    const treeRowButton = makeStubElement({ tagName: 'button', scope: 'model-tree' });
    const treeRenameInput = makeStubElement({ tagName: 'input', type: 'text', scope: 'model-tree' });
    const chatInput = makeStubElement({ tagName: 'textarea', scope: 'chat' });
    const versionsInput = makeStubElement({ tagName: 'input', type: 'text', scope: 'versions' });
    const timelineSlider = makeStubElement({ tagName: 'input', type: 'range', scope: 'timeline' });

    const ctx = { mode: 'modeling' as const, dialogBlocked: false, paletteOpen: false };

    for (const target of [inspectorInput, inspectorSlider, inspectorButton, treeRenameInput, chatInput, versionsInput, timelineSlider]) {
      assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Delete', target), ctx).action, 'block-native');
      assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Backspace', target), ctx).action, 'block-native');
      assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('ArrowDown', target), ctx).action, 'block-native');
      assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('d', target, { metaKey: true }), ctx).action, 'block-native');
    }

    // Issue #154 & #638: Non-text model-tree row items/buttons allow Delete/Backspace (`model.deleteSelection`)
    // and Mod+D / Mod+C / Mod+V (`model.duplicate` / clipboard), while Arrow navigation stays isolated inside the tree.
    for (const target of [treeRow, treeRowButton]) {
      assert.deepEqual(arbitrateStudioKeyEvent(makeKeyEvent('Delete', target), ctx), { action: 'dispatch-viewport', scope: 'model-tree' });
      assert.deepEqual(arbitrateStudioKeyEvent(makeKeyEvent('Backspace', target), ctx), { action: 'dispatch-viewport', scope: 'model-tree' });
      assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('ArrowDown', target), ctx).action, 'block-native');
      assert.deepEqual(arbitrateStudioKeyEvent(makeKeyEvent('d', target, { metaKey: true }), ctx), { action: 'dispatch-viewport', scope: 'model-tree' });
    }

    // Native text undo (Cmd+Z) stays blocked in text inputs, while non-text tree/inspector controls allow document Cmd+Z
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('z', inspectorInput, { metaKey: true }), ctx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('z', treeRenameInput, { metaKey: true }), ctx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('z', treeRow, { metaKey: true }), ctx).action, 'dispatch-viewport');
    assert.equal(resolveFocusScope(treeRow), 'model-tree');
    assert.equal(resolveFocusScope(makeStubElement({ tagName: 'div', inModelTree: true })), 'model-tree');
  });

  it('Layer 0 Escape-to-Canvas: first Escape inside Inspector or docked HUD input blurs back to viewport without cancelling command or selection', () => {
    const inspectorInput = makeStubElement({ tagName: 'input', type: 'number', scope: 'inspector' });
    const hudInput = makeStubElement({ tagName: 'input', type: 'number', scope: 'inspector', inHud: true, role: 'dialog' });
    assert.equal(resolveFocusScope(hudInput), 'inspector');
    for (const target of [inspectorInput, hudInput]) {
      const decision = arbitrateStudioKeyEvent(makeKeyEvent('Escape', target), {
        mode: 'modeling',
        activeCommand: true,
        dialogBlocked: false,
        paletteOpen: false,
      });
      assert.equal(decision.action, 'blur-to-viewport');
    }
  });

  it('Layer 1: modal dialog / menu / palette traps viewport shortcuts while allowing Escape', () => {
    const dialogEl = makeStubElement({ tagName: 'div', scope: 'dialog', inDialog: true });
    const ctx = { mode: 'modeling' as const, dialogBlocked: false, paletteOpen: false };
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Delete', dialogEl), ctx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('e', dialogEl), ctx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Escape', dialogEl), ctx).action, 'dispatch-viewport');
  });

  it('Layer 4: explicit global whitelist (Cmd+S, Cmd+K, Shift+Cmd+K, Cmd+L) bypasses inputs, while Space/S/Cmd+D do not', () => {
    const inspectorInput = makeStubElement({ tagName: 'input', type: 'text', scope: 'inspector' });
    const fusionCtx = {
      mode: 'modeling' as const,
      dialogBlocked: false,
      paletteOpen: false,
      keymap: { preset: 'fusion360' as const, overrides: {} },
    };

    assert.deepEqual(
      arbitrateStudioKeyEvent(makeKeyEvent('s', inspectorInput, { metaKey: true }), fusionCtx),
      { action: 'allow-global', commandId: 'general.save' },
    );
    assert.deepEqual(
      arbitrateStudioKeyEvent(makeKeyEvent('k', inspectorInput, { metaKey: true }), fusionCtx),
      { action: 'allow-global', commandId: 'general.openPalette' },
    );
    assert.deepEqual(
      arbitrateStudioKeyEvent(makeKeyEvent('k', inspectorInput, { metaKey: true, shiftKey: true }), fusionCtx),
      { action: 'allow-global', commandId: 'general.openPalette' },
    );
    assert.deepEqual(
      arbitrateStudioKeyEvent(makeKeyEvent('l', inspectorInput, { metaKey: true }), fusionCtx),
      { action: 'allow-global', commandId: 'general.toggleAi' },
    );

    // Non-whitelisted or non-modifier chords (even Fusion360's `S` for palette!) MUST NOT bypass text input
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('s', inspectorInput), fusionCtx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent(' ', inspectorInput, { code: 'Space' }), fusionCtx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('d', inspectorInput, { metaKey: true }), fusionCtx).action, 'block-native');
  });

  it('Korean IME single-key shortcuts inside sketch number box dispatch to viewport identically to English (#1324)', () => {
    const sketchNumBox = makeStubElement({ tagName: 'input', type: 'number', scope: 'viewport' });
    (sketchNumBox as unknown as { dataset: Record<string, string> }).dataset = { sketchNumberBox: 'true' };
    const origGetAttr = sketchNumBox.getAttribute;
    (sketchNumBox as unknown as { getAttribute: (name: string) => string | null }).getAttribute = (name: string) =>
      name === 'data-sketch-number-box' ? 'true' : origGetAttr?.call(sketchNumBox, name) ?? null;
    const origClosest = sketchNumBox.closest;
    (sketchNumBox as unknown as { closest: (sel: string) => unknown }).closest = (sel: string) =>
      sel.includes('data-sketch-number-box') ? sketchNumBox : origClosest?.call(sketchNumBox, sel) ?? null;

    const sketchCtx = { mode: 'sketch' as const, dialogBlocked: false, paletteOpen: false };
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('e', sketchNumBox, { code: 'KeyE' }), sketchCtx).action, 'dispatch-viewport');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('ㄷ', sketchNumBox, { code: 'KeyE' }), sketchCtx).action, 'dispatch-viewport');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('ㅊ', sketchNumBox, { code: 'KeyC' }), sketchCtx).action, 'dispatch-viewport');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('ㅣ', sketchNumBox, { code: 'KeyL' }), sketchCtx).action, 'dispatch-viewport');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('ㄱ', sketchNumBox, { code: 'KeyR' }), sketchCtx).action, 'dispatch-viewport');
    // Digits and Backspace remain native inside the number box
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('5', sketchNumBox, { code: 'Digit5' }), sketchCtx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Backspace', sketchNumBox, { code: 'Backspace' }), sketchCtx).action, 'block-native');
  });

  it('End-to-end dispatchKey: protects selected 3D body while Inspector is focused, Escape blurs without cancelling, and viewport Delete deletes', () => {
    const doc = emptyDoc();
    let deletedCount = 0;
    let clearedCount = 0;
    let cancelledCount = 0;
    let duplicatedCount = 0;
    let savedCount = 0;
    let aiToggledCount = 0;
    let paletteOpenedCount = 0;

    const makeBindings = (activeCommand = false): KeyboardBindings => ({
      dialog: {
        blocked: false,
        paletteOpen: false,
        openPalette: () => { paletteOpenedCount++; },
        closePalette: () => {},
        openHelp: () => {},
        dismissInspection: () => false,
      },
      toggleAiCopilot: () => { aiToggledCount++; },
      model: {
        doc,
        evaluated: doc,
        bodiesFor: doc,
        bodies: [],
        marker: null,
        clipboard: { current: null },
        chatSelection: { current: null },
        selection: { faces: [], edges: [], bodies: [0], sketches: [] },
        directSelection: [],
        canChange: () => true,
        commit: () => true,
        commitDirect: () => {},
        deleteSelection: () => { deletedCount++; },
        clearSelection: () => { clearedCount++; },
        fit: () => {},
        notice: () => {},
      },
      drawing: false,
      save: () => { savedCount++; },
      replayHistory: () => {},
      command: {
        active: activeCommand ? ({ cmd: { id: 'extrude', label: 'Extrude' } } as unknown as KeyboardBindings['command']['active']) : null,
        start: cmd => { if (cmd.id === 'duplicate') duplicatedCount++; },
        apply: () => {},
        cancel: () => { cancelledCount++; },
        repeat: () => {},
      },
      sketch: {
        current: null,
        update: () => {},
        finish: () => {},
        cancelAction: () => false,
        applyAction: () => false,
      },
      measurement: { active: false, canFocus: false, focus: () => {}, clear: () => {} },
      escape: {
        hasDirectCandidate: () => false,
        discardDirectCandidate: () => {},
        invalidateProjection: () => {},
        cancelSectionFacePick: () => false,
      },
    });

    const inspectorInput = makeStubElement({ tagName: 'input', type: 'number', scope: 'inspector' });
    const inspectorSlider = makeStubElement({ tagName: 'input', type: 'range', scope: 'inspector' });
    const inspectorButton = makeStubElement({ tagName: 'button', scope: 'inspector' });
    const viewportCanvas = makeStubElement({ tagName: 'canvas', scope: 'viewport' });

    // 1. Delete / Backspace in Inspector input, slider, or button NEVER deletes the selected 3D body
    dispatchKey(makeKeyEvent('Delete', inspectorInput), makeBindings(false));
    dispatchKey(makeKeyEvent('Backspace', inspectorInput), makeBindings(false));
    dispatchKey(makeKeyEvent('Delete', inspectorSlider), makeBindings(false));
    dispatchKey(makeKeyEvent('Delete', inspectorButton), makeBindings(false));
    assert.equal(deletedCount, 0);

    // 2. Cmd+D inside Inspector input does NOT trigger Duplicate
    dispatchKey(makeKeyEvent('d', inspectorInput, { metaKey: true }), makeBindings(false));
    assert.equal(duplicatedCount, 0);

    // 3. Global whitelist Cmd+S, Cmd+L, Shift+Cmd+K work even inside Inspector input
    dispatchKey(makeKeyEvent('s', inspectorInput, { metaKey: true }), makeBindings(false));
    dispatchKey(makeKeyEvent('l', inspectorInput, { metaKey: true }), makeBindings(false));
    dispatchKey(makeKeyEvent('k', inspectorInput, { metaKey: true, shiftKey: true }), makeBindings(false));
    assert.equal(savedCount, 1);
    assert.equal(aiToggledCount, 1);
    assert.equal(paletteOpenedCount, 1);

    // 4. First Escape inside Inspector input blurs back to viewport WITHOUT cancelling active command or clearing selection
    const esc1 = makeKeyEvent('Escape', inspectorInput);
    dispatchKey(esc1, makeBindings(true));
    assert.equal(esc1._prevented, true);
    assert.equal(inspectorInput.blurred, true);
    assert.equal(inspectorInput.viewportFocused, true);
    assert.equal(cancelledCount, 0);
    assert.equal(clearedCount, 0);

    // 5. Second Escape once focused in viewport cancels the active command cleanly
    dispatchKey(makeKeyEvent('Escape', viewportCanvas), makeBindings(true));
    assert.equal(cancelledCount, 1);

    // 6. Clicking back to viewport and pressing Delete cleanly deletes the selected 3D body
    dispatchKey(makeKeyEvent('Delete', viewportCanvas), makeBindings(false));
    assert.equal(deletedCount, 1);
  });
});
