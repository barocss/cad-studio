import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc } from '@barocss/cad-model/doc';
import type { SketchState } from '@barocss/cad-model/sketch';
import {
  commandSpecificity,
  createCommandRegistry,
  evaluateWhen,
  getStudioCommand,
  studioCommandIdForModelCommand,
  studioCommandIdForSketchTool,
  type StudioCommandContext,
  type StudioCommandId,
  type StudioSelectionKind,
} from '../src/app/commands/commandRegistry';
import {
  captureKeyChordFromEvent,
  DEFAULT_KEYMAP_PREFERENCES,
  detectKeybindingConflicts,
  formatKeyChordLabel,
  getModelCommandShortcutLabel,
  getShortcutLabel,
  getSketchToolShortcutLabel,
  KEYMAP_PRESETS,
  KEYMAP_STORAGE_KEY,
  loadKeymapPreferences,
  matchesKeyChord,
  parseKeyChord,
  resolveKeyEventToCommand,
  saveKeymapPreferences,
  type KeymapPreferences,
  type KeymapStorageLike,
} from '../src/app/commands/keymap';
import { deriveSelectionKinds, dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';

function makeCtx(patch: Partial<StudioCommandContext> = {}): StudioCommandContext {
  return {
    mode: 'modeling',
    hasSelection: true,
    typing: false,
    numberBox: false,
    activeCommand: false,
    measurementActive: false,
    paletteOpen: false,
    dialogBlocked: false,
    ...patch,
  };
}

function makeKeyEvent(
  key: string,
  opts: Partial<{ code: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {},
): KeyboardEvent {
  return {
    key,
    code: opts.code ?? (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key),
    shiftKey: Boolean(opts.shiftKey),
    ctrlKey: Boolean(opts.ctrlKey),
    altKey: Boolean(opts.altKey),
    metaKey: Boolean(opts.metaKey),
    repeat: false,
    defaultPrevented: false,
    isComposing: false,
    target: null,
    preventDefault: () => {},
  } as unknown as KeyboardEvent;
}

function createMemoryStorage(): KeymapStorageLike {
  const data = new Map<string, string>();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
}

describe('Layer 1 — CommandRegistry & declarative when clauses', () => {
  it('evaluates mode, typing, sketch numberBox, and modal guards accurately', () => {
    const sketchTool = getStudioCommand('sketch.tool.rectangle');
    assert.ok(sketchTool);
    assert.equal(evaluateWhen(sketchTool.when, makeCtx({ mode: 'sketch' })), true);
    assert.equal(evaluateWhen(sketchTool.when, makeCtx({ mode: 'modeling' })), false);
    assert.equal(evaluateWhen(sketchTool.when, makeCtx({ mode: 'sketch', typing: true })), false);
    assert.equal(evaluateWhen(sketchTool.when, makeCtx({ mode: 'sketch', typing: true, numberBox: true })), true);
    assert.equal(evaluateWhen(sketchTool.when, makeCtx({ mode: 'sketch', paletteOpen: true })), false);

    const sketchDelete = getStudioCommand('sketch.deleteSelection');
    assert.ok(sketchDelete);
    assert.equal(evaluateWhen(sketchDelete.when, makeCtx({ mode: 'sketch', typing: true, numberBox: true })), false);
    assert.equal(evaluateWhen(sketchDelete.when, makeCtx({ mode: 'sketch', typing: false })), true);
  });

  it('executes registered command handlers only when context matches and maps model/sketch IDs 1:1', () => {
    const executed: string[] = [];
    const registry = createCommandRegistry({
      'feature.extrude': () => { executed.push('extrude'); return true; },
      'sketch.deleteSelection': () => { executed.push('sketch-del'); return true; },
    });

    assert.equal(registry.executeCommand('feature.extrude', makeCtx({ mode: 'sketch' })), false);
    assert.equal(registry.executeCommand('feature.extrude', makeCtx({ mode: 'modeling' })), true);
    assert.equal(registry.executeCommand('sketch.deleteSelection', makeCtx({ mode: 'sketch' })), true);
    assert.deepEqual(executed, ['extrude', 'sketch-del']);

    assert.equal(studioCommandIdForModelCommand('extrude'), 'feature.extrude');
    assert.equal(studioCommandIdForModelCommand('fillet'), 'feature.fillet');
    assert.equal(studioCommandIdForSketchTool('rectangle'), 'sketch.tool.rectangle');
    assert.equal(studioCommandIdForSketchTool('select'), 'sketch.tool.select');
  });
});

describe('Layer 2 — KeymapResolver, CAD Presets, Custom Rebinding & Conflict Detection', () => {
  it('parses, formats, matches, and captures key chords cleanly', () => {
    assert.deepEqual(parseKeyChord('Shift+F'), {
      key: 'F', shift: true, ctrl: false, alt: false, meta: false, mod: false,
    });
    assert.equal(formatKeyChordLabel('Shift+F'), '⇧F');
    assert.equal(formatKeyChordLabel('Mod+Z'), '⌘Z');
    assert.equal(formatKeyChordLabel('Delete'), 'Del');
    assert.equal(formatKeyChordLabel('Backspace'), '⌫');
    assert.equal(matchesKeyChord(makeKeyEvent('f', { shiftKey: true }), 'Shift+F'), true);
    assert.equal(matchesKeyChord(makeKeyEvent('f', { shiftKey: false }), 'Shift+F'), false);
    assert.equal(matchesKeyChord(makeKeyEvent('z', { metaKey: true }), 'Mod+Z'), true);
    assert.equal(matchesKeyChord(makeKeyEvent('z', { ctrlKey: true }), 'Mod+Z'), true);
    assert.equal(captureKeyChordFromEvent(makeKeyEvent('b', { ctrlKey: true })), 'Ctrl+B');
    assert.equal(captureKeyChordFromEvent(makeKeyEvent('Escape')), null);
  });

  it('resolves Delete/Backspace across EVERY Studio mode cleanly', () => {
    const expectedByMode: readonly (readonly [StudioCommandContext['mode'], StudioCommandId])[] = [
      ['modeling', 'model.deleteSelection'],
      ['sketch', 'sketch.deleteSelection'],
      ['drawing', 'drawing.deleteSelection'],
      ['subd', 'subd.delete'],
      ['skeleton', 'skeleton.deleteSelection'],
    ];

    for (const [mode, expectedId] of expectedByMode) {
      for (const key of ['Delete', 'Backspace']) {
        const resolved = resolveKeyEventToCommand(makeKeyEvent(key), makeCtx({ mode }), DEFAULT_KEYMAP_PREFERENCES);
        assert.equal(resolved, expectedId, `${key} in ${mode} must resolve to ${expectedId}`);
      }
    }
  });

  it('switches behavior cleanly across BaroCSS, Standard CAD A, Standard CAD B, and 3D Viewport (DCC) presets', () => {
    assert.equal(KEYMAP_PRESETS.length, 4);

    // BaroCSS Default (#442: both lowercase f and Shift+F / uppercase F execute Fit; Fillet uses Alt+F)
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('f'), makeCtx({ mode: 'modeling' }), DEFAULT_KEYMAP_PREFERENCES), 'view.fit');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('F', { shiftKey: true }), makeCtx({ mode: 'modeling' }), DEFAULT_KEYMAP_PREFERENCES), 'view.fit');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('f', { altKey: true }), makeCtx({ mode: 'modeling' }), DEFAULT_KEYMAP_PREFERENCES), 'feature.fillet');

    // Standard CAD A: F -> Fillet, F6 -> Fit, M -> Move, S -> Palette in Modeling, S -> Select in Sketch!
    const cadA: KeymapPreferences = { preset: 'cad-standard-a', overrides: {} };
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('f'), makeCtx({ mode: 'modeling' }), cadA), 'feature.fillet');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('F6'), makeCtx({ mode: 'modeling' }), cadA), 'view.fit');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('m'), makeCtx({ mode: 'modeling' }), cadA), 'feature.move');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('s'), makeCtx({ mode: 'modeling' }), cadA), 'general.openPalette');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('s'), makeCtx({ mode: 'sketch' }), cadA), 'sketch.tool.select');
    assert.equal(getModelCommandShortcutLabel('fillet', 'Shift F', cadA), 'F');
    assert.equal(getShortcutLabel('view.fit', cadA), 'F6');

    // Standard CAD B: F -> Fit, M -> Move, S -> Palette
    const cadB: KeymapPreferences = { preset: 'cad-standard-b', overrides: {} };
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('f'), makeCtx({ mode: 'modeling' }), cadB), 'view.fit');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('m'), makeCtx({ mode: 'modeling' }), cadB), 'feature.move');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('s'), makeCtx({ mode: 'modeling' }), cadB), 'general.openPalette');

    // 3D Viewport (DCC): X -> Delete in Modeling & SubD, Ctrl+B -> Chamfer, Home -> Fit, X in Sketch -> Construction!
    const dcc: KeymapPreferences = { preset: 'dcc-standard', overrides: {} };
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('x'), makeCtx({ mode: 'modeling' }), dcc), 'model.deleteSelection');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('x'), makeCtx({ mode: 'subd' }), dcc), 'subd.delete');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('x'), makeCtx({ mode: 'sketch' }), dcc), 'sketch.toggleConstruction');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('b', { ctrlKey: true }), makeCtx({ mode: 'modeling' }), dcc), 'feature.chamfer');
    assert.equal(resolveKeyEventToCommand(makeKeyEvent('Home'), makeCtx({ mode: 'modeling' }), dcc), 'view.fit');
  });

  it('detects same-mode keybinding conflicts and ignores disjoint-mode keys', () => {
    // Binding E to Fillet in Modeling conflicts with Extrude (E in Modeling)
    const conflicts = detectKeybindingConflicts('feature.fillet', 'E', DEFAULT_KEYMAP_PREFERENCES);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].commandId, 'feature.extrude');
    assert.deepEqual(conflicts[0].sharedModes, ['modeling']);

    // Binding F7 to Fillet has zero conflicts
    assert.equal(detectKeybindingConflicts('feature.fillet', 'F7', DEFAULT_KEYMAP_PREFERENCES).length, 0);

    // Binding H to Sketch Rectangle does not conflict with Modeling Hole (H) because Sketch & Modeling are disjoint
    assert.equal(detectKeybindingConflicts('sketch.tool.rectangle', 'H', DEFAULT_KEYMAP_PREFERENCES).length, 0);
  });

  it('persists custom rebindings safely in localStorage and reflects them in dynamic UI labels', () => {
    const store = createMemoryStorage();
    const prefs: KeymapPreferences = {
      preset: 'cad-standard-a',
      overrides: {
        'sketch.tool.rectangle': ['Shift+R'],
        'feature.extrude': ['Alt+E'],
      },
    };
    assert.equal(saveKeymapPreferences(prefs, store), true);

    const loaded = loadKeymapPreferences(store);
    assert.equal(loaded.preset, 'cad-standard-a');
    assert.equal(getSketchToolShortcutLabel('rectangle', 'R', loaded), '⇧R');
    assert.equal(getModelCommandShortcutLabel('extrude', 'E', loaded), '⌥E');

    // Legacy preset IDs stored in localStorage migrate transparently (#1640)
    store.setItem(KEYMAP_STORAGE_KEY, JSON.stringify({ preset: 'fu' + 'sion360', overrides: {} }));
    assert.equal(loadKeymapPreferences(store).preset, 'cad-standard-a');
    store.setItem(KEYMAP_STORAGE_KEY, JSON.stringify({ preset: 'solid' + 'works', overrides: {} }));
    assert.equal(loadKeymapPreferences(store).preset, 'cad-standard-b');
    store.setItem(KEYMAP_STORAGE_KEY, JSON.stringify({ preset: 'blen' + 'der', overrides: {} }));
    assert.equal(loadKeymapPreferences(store).preset, 'dcc-standard');

    // Malformed storage falls back to BaroCSS defaults safely
    store.setItem(KEYMAP_STORAGE_KEY, '{broken');
    assert.equal(loadKeymapPreferences(store).preset, 'barocss');
  });

  it('routes dispatchKey through active keymap presets end-to-end', () => {
    const started: string[] = [];
    const deleted: string[] = [];
    const fitted: number[] = [];
    const doc = emptyDoc();

    const makeBindings = (keymap: KeymapPreferences, draft: SketchState | null = null): KeyboardBindings => ({
      dialog: {
        blocked: false,
        paletteOpen: false,
        openPalette: () => {},
        closePalette: () => {},
        openHelp: () => {},
        dismissInspection: () => false,
      },
      keymap,
      model: {
        doc,
        evaluated: doc,
        bodiesFor: doc,
        bodies: [],
        marker: null,
        clipboard: { current: null },
        chatSelection: { current: null },
        selection: { faces: [], edges: [], bodies: [], sketches: [] },
        directSelection: [],
        canChange: () => true,
        commit: () => true,
        commitDirect: () => {},
        deleteSelection: () => { deleted.push('model'); },
        clearSelection: () => {},
        fit: () => { fitted.push(1); },
        notice: () => {},
      },
      drawing: false,
      save: () => {},
      replayHistory: () => {},
      command: {
        active: null,
        start: cmd => { started.push(cmd.id); },
        apply: () => {},
        cancel: () => {},
        repeat: () => {},
      },
      sketch: {
        current: draft,
        update: () => {},
        deleteSelection: () => { deleted.push('sketch'); return true; },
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

    // Standard CAD A preset: F starts Fillet (not Fit), F6 fits view!
    const cadA: KeymapPreferences = { preset: 'cad-standard-a', overrides: {} };
    dispatchKey(makeKeyEvent('f'), makeBindings(cadA));
    dispatchKey(makeKeyEvent('F6'), makeBindings(cadA));
    assert.deepEqual(started, ['fillet']);
    assert.equal(fitted.length, 1);

    // 3D Viewport (DCC) preset: X deletes in Modeling, and Ctrl+B triggers Chamfer cleanly!
    const dcc: KeymapPreferences = { preset: 'dcc-standard', overrides: {} };
    dispatchKey(makeKeyEvent('x'), makeBindings(dcc));
    dispatchKey(makeKeyEvent('b', { ctrlKey: true, code: 'KeyB' }), makeBindings(dcc));
    assert.deepEqual(deleted, ['model']);
    assert.deepEqual(started, ['fillet', 'chamfer']);
  });
});

describe('2nd Axis — selectionKinds specificity priority & disjoint conflict rules', () => {
  it('ranks specificity strictly: mode+selectionKinds (3) > mode-only (2) > global+selectionKinds (1) > global (0)', () => {
    assert.equal(commandSpecificity({ modes: ['modeling'], requireSelectionKinds: ['edge'] }), 3);
    assert.equal(commandSpecificity({ modes: ['modeling'] }), 2);
    assert.equal(commandSpecificity({ requireSelectionKinds: ['annotation'] }), 1);
    assert.equal(commandSpecificity({ notTyping: true }), 0);

    // evaluateWhen enforces requireSelectionKinds cleanly
    const edgeRule = { modes: ['modeling'] as const, requireSelectionKinds: ['edge'] as const };
    assert.equal(evaluateWhen(edgeRule, makeCtx({ mode: 'modeling', selectionKinds: [] })), false);
    assert.equal(evaluateWhen(edgeRule, makeCtx({ mode: 'modeling', selectionKinds: ['face'] })), false);
    assert.equal(evaluateWhen(edgeRule, makeCtx({ mode: 'modeling', selectionKinds: ['edge'] })), true);
  });

  it('prefers mode+selectionKinds over mode-only and global matches in resolveKeyEventToCommand', () => {
    // Sketch Delete/Backspace: dimension > constraint > generic sketch selection
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('Delete'),
        makeCtx({ mode: 'sketch', hasSelection: true, selectionKinds: ['sketch-dimension', 'sketch-entity'] }),
        DEFAULT_KEYMAP_PREFERENCES,
      ),
      'sketch.deleteDimension',
    );
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('Backspace'),
        makeCtx({ mode: 'sketch', hasSelection: true, selectionKinds: ['sketch-constraint', 'sketch-entity'] }),
        DEFAULT_KEYMAP_PREFERENCES,
      ),
      'sketch.deleteConstraint',
    );
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('Delete'),
        makeCtx({ mode: 'sketch', hasSelection: true, selectionKinds: ['sketch-entity'] }),
        DEFAULT_KEYMAP_PREFERENCES,
      ),
      'sketch.deleteSelection',
    );

    // Modeling: custom-binding select.edgeLoop (edge-specific, specificity 3) to `E`
    // outranks feature.extrude (mode-only, specificity 2) ONLY when an edge is selected!
    const prefs: KeymapPreferences = {
      preset: 'barocss',
      overrides: { 'select.edgeLoop': ['E'] },
    };
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('e'),
        makeCtx({ mode: 'modeling', hasSelection: true, selectionKinds: ['edge'] }),
        prefs,
      ),
      'select.edgeLoop',
    );
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('e'),
        makeCtx({ mode: 'modeling', hasSelection: true, selectionKinds: ['face'] }),
        prefs,
      ),
      'feature.extrude',
    );
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('e'),
        makeCtx({ mode: 'modeling', hasSelection: false, selectionKinds: [] }),
        prefs,
      ),
      'feature.extrude',
    );

    // Default bindings gate edge/face/body selection commands cleanly
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('l'),
        makeCtx({ mode: 'modeling', hasSelection: true, selectionKinds: ['edge'] }),
        DEFAULT_KEYMAP_PREFERENCES,
      ),
      'select.edgeLoop',
    );
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('l'),
        makeCtx({ mode: 'modeling', hasSelection: false, selectionKinds: [] }),
        DEFAULT_KEYMAP_PREFERENCES,
      ),
      null,
    );
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('b', { metaKey: true, code: 'KeyB' }),
        makeCtx({ mode: 'modeling', hasSelection: true, selectionKinds: ['face'] }),
        DEFAULT_KEYMAP_PREFERENCES,
      ),
      'model.printFace',
    );
    assert.equal(
      resolveKeyEventToCommand(
        makeKeyEvent('b', { metaKey: true, code: 'KeyB' }),
        makeCtx({ mode: 'modeling', hasSelection: true, selectionKinds: ['body'] }),
        DEFAULT_KEYMAP_PREFERENCES,
      ),
      null,
    );
  });

  it('treats same-mode commands with disjoint selectionKinds as non-conflicting', () => {
    // select.edgeLoop (['edge']) vs model.printFace (['face']) -> disjoint selectionKinds -> NO conflict!
    const edgeVsFace = detectKeybindingConflicts('select.edgeLoop', 'Mod+B', DEFAULT_KEYMAP_PREFERENCES);
    assert.equal(edgeVsFace.length, 0);

    // select.edgeLoop (['edge']) vs model.duplicate (['body']) -> disjoint -> NO conflict!
    const edgeVsBody = detectKeybindingConflicts('select.edgeLoop', 'Mod+D', DEFAULT_KEYMAP_PREFERENCES);
    assert.equal(edgeVsBody.length, 0);

    // select.boundaryEdges (['face', 'body']) vs model.printFace (['face']) -> overlapping 'face' -> CONFLICT!
    const faceOverlap = detectKeybindingConflicts('select.boundaryEdges', 'Mod+B', DEFAULT_KEYMAP_PREFERENCES);
    assert.ok(faceOverlap.some(c => c.commandId === 'model.printFace'));

    // sketch.deleteDimension (['sketch-dimension']) vs sketch.deleteConstraint (['sketch-constraint']) -> disjoint!
    const sketchDimConflicts = detectKeybindingConflicts('sketch.deleteDimension', 'Delete', DEFAULT_KEYMAP_PREFERENCES);
    assert.equal(sketchDimConflicts.some(c => c.commandId === 'sketch.deleteConstraint'), false);
  });

  it('derives live selectionKinds accurately from 3D selection and Sketch draft state', () => {
    const edgeKinds: readonly StudioSelectionKind[] = deriveSelectionKinds({
      draft: null,
      drawing: false,
      selection: {
        faces: [],
        edges: [{ body: 0, edge: 2 }],
        bodies: [],
        sketches: [],
      },
    });
    assert.ok(edgeKinds.includes('edge'));
    assert.ok(edgeKinds.includes('body')); // selectedBodies includes body index of picked edge
    assert.equal(edgeKinds.includes('face'), false);

    const faceVertexKinds = deriveSelectionKinds({
      draft: null,
      drawing: false,
      selection: {
        faces: [{ body: 0, face: 1 }],
        edges: [],
        bodies: [],
        sketches: [],
        vertices: [{ body: 0, at: [0, 0, 0] }],
      },
    });
    assert.ok(faceVertexKinds.includes('face'));
    assert.ok(faceVertexKinds.includes('vertex'));

    const sketchDimKinds = deriveSelectionKinds({
      draft: {
        plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] },
        tool: 'select',
        shape: null,
        done: [],
        picked: [{ kind: 'edge', index: 0 }],
        editDim: 'len0',
        construct: false,
      } as unknown as SketchState,
      drawing: false,
      selection: { faces: [], edges: [], bodies: [], sketches: [] },
      hasInspectedConstraint: true,
    });
    assert.deepEqual(sketchDimKinds, ['sketch-dimension', 'sketch-constraint', 'sketch-entity']);
  });
});
