import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc } from '@barocss/cad-model/doc';
import type { SketchState } from '@barocss/cad-model/sketch';
import {
  commandSpecificity,
  STUDIO_COMMANDS,
  studioCommandIdForModelCommand,
  type StudioCommandContext,
  type StudioCommandMode,
} from '../src/app/commands/commandRegistry';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  detectKeybindingConflicts,
  formatCanonicalKeyChord,
  formatKeyChordLabel,
  getEffectiveChordsForCommand,
  getShortcutLabel,
  KEYMAP_PRESETS,
  parseKeyChord,
  resolveKeyEventToCommand,
  type KeymapPreferences,
} from '../src/app/commands/keymap';
import {
  arbitrateStudioKeyEvent,
  type StudioFocusScope,
} from '../src/app/commands/inputArbitrator';
import { dispatchKey, type KeyboardBindings } from '../src/app/useStudioKeyboard';
import { buildShortcutHelpEntries } from '../src/ui/ShortcutHelp';

function eventFromChord(chord: string): KeyboardEvent & { _prevented: boolean } {
  const parsed = parseKeyChord(chord);
  assert.ok(parsed, `Chord should parse: ${chord}`);
  const key = parsed.key === 'Space'
    ? ' '
    : parsed.key.length === 1 && !parsed.shift && /^[A-Z]$/.test(parsed.key)
      ? parsed.key.toLowerCase()
      : parsed.key;
  const code = parsed.key === 'Space'
    ? 'Space'
    : /^[A-Z]$/.test(parsed.key)
      ? `Key${parsed.key}`
      : /^[0-9]$/.test(parsed.key)
        ? `Digit${parsed.key}`
        : parsed.key;
  const ev = {
    key,
    code,
    shiftKey: parsed.shift,
    ctrlKey: parsed.ctrl,
    altKey: parsed.alt,
    metaKey: parsed.meta || parsed.mod,
    repeat: false,
    defaultPrevented: false,
    isComposing: false,
    target: null,
    _prevented: false,
    preventDefault() {
      this._prevented = true;
      this.defaultPrevented = true;
    },
  };
  return ev as unknown as KeyboardEvent & { _prevented: boolean };
}

function makeCtxForCommand(
  mode: StudioCommandMode,
  selectionKinds: readonly NonNullable<StudioCommandContext['selectionKinds']>[number][] = [],
): StudioCommandContext {
  return {
    mode,
    hasSelection: selectionKinds.length > 0,
    selectionKinds,
    typing: false,
    numberBox: false,
    activeCommand: false,
    measurementActive: false,
    paletteOpen: false,
    dialogBlocked: false,
  };
}

describe('Exhaustive Shortcut Audit Matrix — All Commands × 4 Presets × 5 Modes', () => {
  it('100% of STUDIO_COMMANDS modelCommandId entries exist in @barocss/cad-model and cover every shortcut-bearing model command', () => {
    const modelIds = new Set(commands.map(c => c.id));
    for (const cmd of STUDIO_COMMANDS) {
      if (cmd.modelCommandId) {
        assert.ok(
          modelIds.has(cmd.modelCommandId),
          `Dead modelCommandId in STUDIO_COMMANDS: ${cmd.id} -> '${cmd.modelCommandId}' does not exist in @barocss/cad-model/app/commands`,
        );
      }
    }
    for (const modelCmd of commands) {
      if (modelCmd.shortcut) {
        const mapped = studioCommandIdForModelCommand(modelCmd.id);
        assert.ok(
          mapped,
          `Shortcut-bearing cad-model command '${modelCmd.id}' (${modelCmd.shortcut}) is missing from STUDIO_COMMANDS`,
        );
      }
    }
  });

  it('every bound chord across all 4 presets parses, roundtrips, and resolves to its own command cleanly', () => {
    for (const preset of KEYMAP_PRESETS) {
      const prefs: KeymapPreferences = { preset: preset.id, overrides: {} };
      for (const cmd of STUDIO_COMMANDS) {
        const chords = getEffectiveChordsForCommand(cmd.id, prefs);
        for (const chord of chords) {
          const parsed = parseKeyChord(chord);
          assert.ok(parsed, `[${preset.id}] ${cmd.id} invalid chord '${chord}'`);
          assert.ok(formatCanonicalKeyChord(chord), `[${preset.id}] ${cmd.id} failed canonical format '${chord}'`);

          const modes: readonly StudioCommandMode[] = cmd.when.modes ?? ['modeling'];
          const selKinds = cmd.when.requireSelectionKinds ?? [];
          for (const mode of modes) {
            const ev = eventFromChord(chord);
            const ctx = makeCtxForCommand(mode, selKinds);
            const resolved = resolveKeyEventToCommand(ev, ctx, prefs);
            assert.equal(
              resolved,
              cmd.id,
              `[${preset.id}] Chord '${chord}' in mode='${mode}' selectionKinds=[${selKinds.join(',')}] resolved to '${resolved}' instead of '${cmd.id}'`,
            );
          }
        }
      }
    }
  });

  it('zero unintended same-mode / overlapping-selectionKinds conflicts across all 4 presets', () => {
    for (const preset of KEYMAP_PRESETS) {
      const prefs: KeymapPreferences = { preset: preset.id, overrides: {} };
      for (const cmd of STUDIO_COMMANDS) {
        const chords = getEffectiveChordsForCommand(cmd.id, prefs);
        for (const chord of chords) {
          const conflicts = detectKeybindingConflicts(cmd.id, chord, prefs);
          for (const conflict of conflicts) {
            const other = STUDIO_COMMANDS.find(c => c.id === conflict.commandId)!;
            const mySpec = commandSpecificity(cmd.when);
            const otherSpec = commandSpecificity(other.when);
            // Only strictly tiered specificity overrides (e.g. mode+selectionKinds > mode-only > global)
            // are intentional in built-in presets; equal-specificity same-mode conflicts are bugs!
            assert.notEqual(
              mySpec,
              otherSpec,
              `[${preset.id}] Unintended equal-specificity (${mySpec}) conflict on '${chord}': ${cmd.id} vs ${conflict.commandId} in [${conflict.sharedModes.join(', ')}]`,
            );
          }
        }
      }
    }
  });

  it('executes every custom rebind & previously dead/hardcoded shortcut cleanly through dispatchKey', () => {
    const doc = emptyDoc();
    const events: string[] = [];

    const makeBindings = (
      keymap: KeymapPreferences,
      opts: {
        draft?: SketchState | null;
        selection?: KeyboardBindings['model']['selection'];
      } = {},
    ): KeyboardBindings => ({
      dialog: {
        blocked: false,
        paletteOpen: false,
        openPalette: () => { events.push('palette'); },
        closePalette: () => {},
        openHelp: () => { events.push('help'); },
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
        selection: opts.selection ?? { faces: [], edges: [], bodies: [], sketches: [] },
        directSelection: [],
        canChange: () => true,
        commit: () => true,
        commitDirect: () => {},
        deleteSelection: () => { events.push('delete-model'); },
        clearSelection: () => {},
        fit: () => { events.push('fit'); },
        notice: () => {},
      },
      drawing: false,
      save: () => { events.push('save'); },
      replayHistory: fwd => { events.push(fwd ? 'redo' : 'undo'); },
      command: {
        active: null,
        start: cmd => { events.push(`cmd:${cmd.id}`); },
        apply: () => {},
        cancel: () => {},
        repeat: () => {},
      },
      repeatCommand: {
        shortcut: 'Shift+R',
        run: () => { events.push('repeat-last'); },
      },
      printFace: () => { events.push('print-face'); },
      sketch: {
        current: opts.draft ?? null,
        update: () => {},
        deleteSelection: () => { events.push('delete-sketch'); return true; },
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

    // 1. Fusion 360 `Q` now dispatches real `offset-face` (previously broken dead key `'offset'`)!
    const fusion: KeymapPreferences = { preset: 'fusion360', overrides: {} };
    dispatchKey(eventFromChord('Q'), makeBindings(fusion));
    assert.deepEqual(events.splice(0), ['cmd:offset-face']);

    // 2. BaroCSS `Shift+P` dispatches `place-on-face`; custom `F9` dispatches real `sweep-curve`!
    dispatchKey(eventFromChord('Shift+P'), makeBindings(DEFAULT_KEYMAP_PREFERENCES));
    assert.deepEqual(events.splice(0), ['cmd:place-on-face']);

    // 3. Rebinding `general.openHelp` -> `F1`, `general.openPalette` -> `F2`, `general.repeatLast` -> `F8`, `feature.sweep` -> `F9`:
    //    Old hardcoded `?` and `Space` must NOT fire once rebound, while new custom keys DO fire!
    const custom: KeymapPreferences = {
      preset: 'barocss',
      overrides: {
        'general.openHelp': ['F1'],
        'general.openPalette': ['F2'],
        'general.repeatLast': ['F8'],
        'feature.sweep': ['F9'],
      },
    };
    dispatchKey(eventFromChord('?'), makeBindings(custom));
    dispatchKey(eventFromChord('Space'), makeBindings(custom));
    dispatchKey(eventFromChord('Shift+R'), makeBindings(custom));
    assert.deepEqual(events.splice(0), []);

    dispatchKey(eventFromChord('F1'), makeBindings(custom));
    dispatchKey(eventFromChord('F2'), makeBindings(custom));
    dispatchKey(eventFromChord('F8'), makeBindings(custom));
    dispatchKey(eventFromChord('F9'), makeBindings(custom));
    assert.deepEqual(events.splice(0), ['help', 'palette', 'repeat-last', 'cmd:sweep-curve']);

    // 4. Selection-kind gated commands (`select.edgeLoop`, `model.duplicate`, `model.printFace`)
    dispatchKey(eventFromChord('L'), makeBindings(DEFAULT_KEYMAP_PREFERENCES, {
      selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [], sketches: [] },
    }));
    dispatchKey(eventFromChord('Mod+D'), makeBindings(DEFAULT_KEYMAP_PREFERENCES, {
      selection: { faces: [], edges: [], bodies: [0], sketches: [] },
    }));
    dispatchKey(eventFromChord('Mod+B'), makeBindings(DEFAULT_KEYMAP_PREFERENCES, {
      selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [], sketches: [] },
    }));
    assert.deepEqual(events.splice(0), ['cmd:select-edge-loop', 'cmd:duplicate', 'print-face']);
  });

  it('ShortcutHelp labels stay 100% in sync with every preset and custom override', () => {
    for (const preset of KEYMAP_PRESETS) {
      const prefs: KeymapPreferences = { preset: preset.id, overrides: {} };
      const { general, workspaces } = buildShortcutHelpEntries('Shift+R', undefined, prefs);
      const findGeneral = (substr: string) => general.find(([, desc]) => desc.includes(substr))?.[0];
      const findWorkspace = (substr: string) => workspaces.find(([, desc]) => desc.includes(substr))?.[0];

      assert.equal(findGeneral('Fit the view'), getShortcutLabel('view.fit', prefs));
      assert.equal(findGeneral('Delete what is picked'), getShortcutLabel('model.deleteSelection', prefs));
      assert.equal(findGeneral('Duplicate a body'), getShortcutLabel('model.duplicate', prefs));
      assert.equal(findGeneral('Set Print Face'), getShortcutLabel('model.printFace', prefs));
      assert.equal(findGeneral('This list'), getShortcutLabel('general.openHelp', prefs));

      const expectedPalette = getEffectiveChordsForCommand('general.openPalette', prefs)
        .map(formatKeyChordLabel)
        .join(' / ');
      assert.equal(findGeneral('Find a command'), expectedPalette);
      assert.equal(findWorkspace('Command Palette'), expectedPalette);
    }

    // Custom override on general.repeatLast & general.openHelp reflects in ShortcutHelp immediately
    const custom: KeymapPreferences = {
      preset: 'blender',
      overrides: { 'general.repeatLast': ['F8'], 'general.openHelp': ['F1'] },
    };
    const { general } = buildShortcutHelpEntries('Shift+R', undefined, custom);
    assert.equal(general.find(([, d]) => d.includes('Repeat the last'))?.[0], 'F8');
    assert.equal(general.find(([, d]) => d === 'This list')?.[0], 'F1');
  });

  it('HandleValueBox (.handle-value) Enter applies and Escape cancels active command while Delete/Backspace remain safe (#109)', () => {
    const handleInput = {
      tagName: 'INPUT',
      type: 'number',
      classList: { contains: () => false },
      getAttribute: (name: string) => (name === 'type' ? 'number' : null),
      closest: (sel: string) => {
        if (sel.includes('.handle-value')) return handleInput;
        if (sel === '[data-focus-scope]') return { getAttribute: () => 'viewport' as StudioFocusScope };
        return null;
      },
    };
    const activeCtx = { mode: 'modeling' as const, activeCommand: true, dialogBlocked: false, paletteOpen: false };
    assert.equal(arbitrateStudioKeyEvent({ ...eventFromChord('Enter'), target: handleInput as unknown as EventTarget }, activeCtx).action, 'dispatch-viewport');
    assert.equal(arbitrateStudioKeyEvent({ ...eventFromChord('Delete'), target: handleInput as unknown as EventTarget }, activeCtx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent({ ...eventFromChord('Escape'), target: handleInput as unknown as EventTarget }, activeCtx).action, 'dispatch-viewport');
  });

  it('ShortcutHelp unifies modifier notation per OS (no mixed Ctrl/⌘, no tofu ⌥ on non-Mac) and localizes current workspaces without stale Simulate (#1459)', () => {
    // Non-Mac (Windows/Linux): zero macOS glyphs (⌘, ⌥, ⇧, ⌃) anywhere in workspace or general rows
    const winKo = buildShortcutHelpEntries('Shift+R', undefined, DEFAULT_KEYMAP_PREFERENCES, 'ko', false);
    for (const [k] of [...winKo.workspaces, ...winKo.general]) {
      assert.doesNotMatch(k, /[⌘⌥⇧⌃]/, `non-Mac help modal must not emit macOS glyphs: ${k}`);
    }
    // macOS: zero mixed Ctrl+ prefixes in general/workspace rows
    const macKo = buildShortcutHelpEntries('Shift+R', undefined, DEFAULT_KEYMAP_PREFERENCES, 'ko', true);
    for (const [k] of [...macKo.workspaces, ...macKo.general]) {
      assert.doesNotMatch(k, /\bCtrl\+/i, `macOS help modal must not mix Ctrl+ with ⌘: ${k}`);
    }
    // Korean workspace rows are localized and do not reference nonexistent Simulate
    assert.ok(winKo.workspaces.some(([k]) => k === '설계 · 조립 · 도면'));
    assert.ok(winKo.workspaces.some(([k]) => k === '제조 · 검사 · 렌더'));
    for (const [k, desc] of winKo.workspaces) {
      assert.doesNotMatch(`${k} ${desc}`, /Simulate/i, 'stale Simulate workspace must not appear');
    }
  });
});
