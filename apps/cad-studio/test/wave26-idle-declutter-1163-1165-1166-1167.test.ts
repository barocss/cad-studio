import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { resolveInitialQuickstartHiddenPreference } from '../src/app/useStudioPreferences';
import {
  FILLET_ALL_LAUNCHER,
  FILLET_LAUNCHER,
  newFilletActive,
  pickedFilletSelection,
} from '../src/app/filletFamily';
import { TOOLS } from '../src/app/sketchControls';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  getShortcutLabel,
  resolveKeyEventToCommand,
} from '../src/app/commands/keymap';
import type { StudioCommandContext } from '../src/app/commands/commandRegistry';
import {
  CANONICAL_SKETCH_SHORTCUTS,
  resolveSketchPhysicalKeyAction,
} from '../src/sketch/sketchErgonomics';
import {
  resolveSKeyActionShortcut,
  shouldToggleSKeyShortcutBar,
  SKEY_CONTEXT_PALETTES,
  SKEY_STUDIO_SPECIAL_COMMAND_IDS,
} from '../src/app/sKeyShortcutBar';
import {
  ContextualActionChips,
  isPrimaryContextualChip,
} from '../src/ui/ContextualActionChips';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

function makeBoxDoc(w = 40, d = 30, h = 16) {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'rectangle', min: [0, 0], max: [w, d] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: h });
  return doc;
}

function makeKeyEvent(
  key: string,
  opts: { code?: string; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; isComposing?: boolean; keyCode?: number; target?: EventTarget | null } = {},
) {
  return {
    key,
    code: opts.code ?? (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key),
    shiftKey: Boolean(opts.shiftKey),
    altKey: Boolean(opts.altKey),
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    isComposing: Boolean(opts.isComposing),
    keyCode: opts.keyCode ?? 0,
    target: opts.target ?? null,
  };
}

function makeCmdCtx(overrides: Partial<StudioCommandContext> = {}): StudioCommandContext {
  return {
    mode: 'modeling',
    hasSelection: false,
    selectionKinds: [],
    typing: false,
    numberBox: false,
    activeCommand: false,
    measurementActive: false,
    paletteOpen: false,
    dialogBlocked: false,
    ...overrides,
  };
}

test('Wave 26B [Idle Declutter]: Quickstart defaults hidden on startup and idle inspector/stage omit explanatory prose', () => {
  // Quickstart overlay is silent by default when idle; only shows via ?quickstart=1 or explicit stored 'false'
  assert.equal(resolveInitialQuickstartHiddenPreference(null, ''), true);
  assert.equal(resolveInitialQuickstartHiddenPreference('true', ''), true);
  assert.equal(resolveInitialQuickstartHiddenPreference('false', ''), false);
  assert.equal(resolveInitialQuickstartHiddenPreference(null, '?quickstart=1'), false);
  assert.equal(resolveInitialQuickstartHiddenPreference('true', '?quickstart=true'), false);

  // StudioStageOverlays no longer renders the floating idle Assemble empty-stage prose card
  const overlaysSrc = readFileSync(path.join(STUDIO_SRC, 'app/controllers/StudioStageOverlays.tsx'), 'utf8');
  assert.doesNotMatch(overlaysSrc, /data-empty-assembly-stage-wrap/);
  assert.doesNotMatch(overlaysSrc, /data-empty-assembly-stage-card/);

  // SelectionInspector omits verbose empty-selection and empty-doc prose paragraphs while keeping compact CTAs
  const doc = makeBoxDoc();
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const idleWithBodyHtml = renderToStaticMarkup(
    createElement(SelectionInspector, {
      model: { doc, evaluated: doc, bodies: ev.bodies, fresh: true, busy: false, massReady: true },
      selection: { faces: [], edges: [], bodies: [] },
      materialSettings: { material: 'al6061', setMaterial: () => {} },
      display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
      changes: {
        commit: () => true,
        setSelection: () => {},
        edgesToCurves: () => {},
        loadBendTable: async () => {},
        setFlatView: () => {},
        setCutListView: () => {},
        separate: () => {},
      },
      children: null,
    }),
  );
  assert.equal(
    idleWithBodyHtml.includes(translate('en', 'inspector.emptySelectionDesc')),
    false,
    'Idle SelectionInspector must not render verbose emptySelectionDesc prose',
  );

  const emptyDocHtml = renderToStaticMarkup(
    createElement(SelectionInspector, {
      model: { doc: emptyDoc(), evaluated: emptyDoc(), bodies: [], fresh: true, busy: false, massReady: true },
      selection: { faces: [], edges: [], bodies: [] },
      materialSettings: { material: 'al6061', setMaterial: () => {} },
      display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
      changes: {
        commit: () => true,
        setSelection: () => {},
        edgesToCurves: () => {},
        loadBendTable: async () => {},
        setFlatView: () => {},
        setCutListView: () => {},
        separate: () => {},
        onStartSketch: () => {},
      },
      children: null,
    }),
  );
  assert.match(emptyDocHtml, /data-empty-doc-inspector="true"/);
  assert.equal(
    emptyDocHtml.includes(translate('en', 'inspector.emptyDocDesc')),
    false,
    'Empty doc inspector must omit verbose explanatory prose',
  );
});

test('Wave 26B [#1163]: Default Fillet on newly created solid starts with empty edges; clicking 1 edge selects ONLY that edge', () => {
  const doc = makeBoxDoc(40, 30, 16);
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // Simulate state right after Box/Extrude creation: bodies: [0] is implicitly selected
  const ctx = {
    doc,
    bodies: ev.bodies,
    selection: { faces: [], edges: [], bodies: [0] },
  } as unknown as Ctx;

  // 1. Default Fillet launch starts with EMPTY edge selection (never auto-selects all 12 edges!)
  const activeDefault = newFilletActive('edge', ctx);
  assert.equal(activeDefault.ctx.selection.edges.length, 0, '#1163: Default Fillet must start with 0 edges selected');
  assert.equal(activeDefault.seededFromBodyWide, undefined);

  // Clicking 1 edge selects ONLY that 1 edge
  const afterOneClick = pickedFilletSelection(activeDefault, { face: null, edge: { body: 0, edge: 3 } }, false);
  assert.ok(afterOneClick);
  assert.equal(afterOneClick.edges.length, 1);
  assert.equal(afterOneClick.edges[0]?.edge, 3);

  // 2. Explicit Fillet All (expandBodyWide: true) selects all 12 sharp edges AND sets seededFromBodyWide,
  //    so a first non-Shift click on 1 edge REPLACES with ONLY that 1 edge instead of leaving 11!
  assert.notEqual(FILLET_ALL_LAUNCHER, FILLET_LAUNCHER);
  const activeAll = newFilletActive('edge', ctx, undefined, { expandBodyWide: true });
  assert.equal(activeAll.ctx.selection.edges.length, 12);
  assert.equal(activeAll.seededFromBodyWide, true);

  const replacedSingle = pickedFilletSelection(activeAll, { face: null, edge: { body: 0, edge: 5 } }, false);
  assert.ok(replacedSingle);
  assert.equal(replacedSingle.edges.length, 1, '#1163: First non-Shift click on body-wide seeded Fillet must replace with 1 edge, not leave 11');
  assert.equal(replacedSingle.edges[0]?.edge, 5);
});

test('Wave 26B [#1165]: 2D Sketch E key resolves to Finish & Extrude (not Extend), Shift+E resolves to Extend', () => {
  // Unified command registry + BaroCSS default keymap
  const sketchCtx = makeCmdCtx({ mode: 'sketch' });
  assert.equal(
    resolveKeyEventToCommand(makeKeyEvent('e'), sketchCtx, DEFAULT_KEYMAP_PREFERENCES),
    'sketch.finishAndExtrude',
    '#1165: E in 2D Sketch must resolve to sketch.finishAndExtrude',
  );
  assert.equal(
    resolveKeyEventToCommand(makeKeyEvent('E', { shiftKey: true }), sketchCtx, DEFAULT_KEYMAP_PREFERENCES),
    'sketch.tool.extend',
    '#1165: Shift+E in 2D Sketch must resolve to sketch.tool.extend',
  );

  // Physical key ergonomics (including Korean IME 'ㄷ' with KeyE)
  assert.deepEqual(
    resolveSketchPhysicalKeyAction(makeKeyEvent('e')),
    { kind: 'finish-and-extrude' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction(makeKeyEvent('ㄷ', { code: 'KeyE' })),
    { kind: 'finish-and-extrude' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction(makeKeyEvent('E', { shiftKey: true })),
    { kind: 'tool', tool: 'extend' },
  );

  // Canonical shortcut table, TOOLS metadata, StudioTopBar badge, and EN/KO i18n all agree
  const byId = new Map(CANONICAL_SKETCH_SHORTCUTS.map(item => [item.id, item]));
  assert.equal(byId.get('finishAndExtrude')?.keys, 'E');
  assert.equal(byId.get('extend')?.keys, 'Shift+E');
  assert.equal(TOOLS.find(item => item.tool === 'extend')?.key, 'Shift+E');

  const topBarSrc = readFileSync(path.join(STUDIO_SRC, 'ui/StudioTopBar.tsx'), 'utf8');
  assert.match(topBarSrc, /<ShortcutKeys keys="E" className="sketch-aux-shortcut"/);
  assert.match(translate('en', 'sketch.extrudePreview.finishAndExtrudeTip'), /\(E\)/);
  assert.match(translate('ko', 'sketch.extrudePreview.finishAndExtrudeTip'), /\(E\)/);

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: ${JSON.stringify(parity)}`);
});

test('Wave 26B [#1166]: SKeyShortcutBar opens on S/KeyS without preemption and 100% of action IDs & shortcuts are valid', () => {
  // Capture-phase toggle predicate works for Latin 's' and Korean IME 'ㄴ' (KeyS)
  const openState = { help: false, palette: false, drawing: false, rendering: false };
  assert.equal(shouldToggleSKeyShortcutBar(makeKeyEvent('s'), openState), true);
  assert.equal(shouldToggleSKeyShortcutBar(makeKeyEvent('ㄴ', { code: 'KeyS' }), openState), true);
  assert.equal(shouldToggleSKeyShortcutBar(makeKeyEvent('s', { shiftKey: true }), openState), false);
  assert.equal(shouldToggleSKeyShortcutBar(makeKeyEvent('s', { metaKey: true }), openState), false);
  assert.equal(shouldToggleSKeyShortcutBar(makeKeyEvent('s', { isComposing: true }), openState), false);
  assert.equal(shouldToggleSKeyShortcutBar(makeKeyEvent('s'), { ...openState, palette: true }), false);
  assert.equal(
    shouldToggleSKeyShortcutBar(makeKeyEvent('s', { target: { tagName: 'INPUT' } as unknown as EventTarget }), openState),
    false,
  );

  // StudioStageOverlays registers SKeyShortcutBar listener in capture phase so useStudioKeyboard cannot preempt it
  const overlaysSrc = readFileSync(path.join(STUDIO_SRC, 'app/controllers/stageOverlays/StageModalPortals.tsx'), 'utf8');
  assert.match(overlaysSrc, /shouldToggleSKeyShortcutBar\(event,/);
  assert.match(overlaysSrc, /window\.addEventListener\('keydown', onKeyDown, true\)/);
  assert.match(overlaysSrc, /event\.stopImmediatePropagation\(\)/);

  // Every single action across all 6 SKeyShortcutBar modes maps to a real SketchTool, model command, or wired Studio special command
  const validSketchTools = new Set(TOOLS.map(item => item.tool));
  const validModelCommands = new Set(commands.map(cmd => cmd.id));
  const validSpecialCommands = new Set<string>(SKEY_STUDIO_SPECIAL_COMMAND_IDS);

  for (const [mode, items] of Object.entries(SKEY_CONTEXT_PALETTES)) {
    assert.ok(items.length > 0, `Mode ${mode} must have actions`);
    for (const item of items) {
      if (item.sketchTool) {
        assert.ok(
          validSketchTools.has(item.sketchTool),
          `Invalid sketchTool '${item.sketchTool}' on SKey action '${item.id}'`,
        );
      } else {
        assert.ok(item.commandId, `SKey action '${item.id}' must specify sketchTool or commandId`);
        const isRealModelCmd = validModelCommands.has(item.commandId);
        const isSpecialCmd = validSpecialCommands.has(item.commandId);
        assert.ok(
          isRealModelCmd || isSpecialCmd,
          `SKey action '${item.id}' has unwired commandId '${item.commandId}'`,
        );
      }
      // Verify no stale Alt+F or Alt+M shortcut strings remain
      const resolvedShortcut = resolveSKeyActionShortcut(item, DEFAULT_KEYMAP_PREFERENCES);
      assert.notEqual(resolvedShortcut, 'Alt+F', `SKey action '${item.id}' must not advertise Alt+F`);
      assert.notEqual(resolvedShortcut, 'Alt+M', `SKey action '${item.id}' must not advertise Alt+M`);
    }
  }

  // Spot-check fixed IDs & badges from #1166
  assert.equal(SKEY_CONTEXT_PALETTES.sketch.find(i => i.id === 'sk-line')?.sketchTool, 'polygon');
  assert.equal(SKEY_CONTEXT_PALETTES.sketch.find(i => i.id === 'sk-rect')?.sketchTool, 'rectangle');
  assert.equal(SKEY_CONTEXT_PALETTES.sketch.find(i => i.id === 'sk-finish')?.shortcut, 'Mod+Enter');
  assert.equal(SKEY_CONTEXT_PALETTES.edge.find(i => i.id === 'edge-sweep')?.commandId, 'sweep-curve');
  assert.equal(SKEY_CONTEXT_PALETTES.body.find(i => i.id === 'body-pattern')?.commandId, 'linear-pattern');
  assert.equal(SKEY_CONTEXT_PALETTES.body.find(i => i.id === 'body-boolean')?.commandId, 'union');
  assert.equal(SKEY_CONTEXT_PALETTES.empty.find(i => i.id === 'empty-revolve')?.shortcut, undefined);
});

test('Wave 26B [#1167]: ContextualActionChips have stable fixed-width labels (zero hover jitter) and zero Alt+F conflict', () => {
  // CSS has zero hover width expansion on .context-chip-reveal
  const iaCss = readFileSync(path.join(STUDIO_SRC, 'ui/workspace-ia.css'), 'utf8');
  assert.doesNotMatch(iaCss, /\.context-chip-reveal/, '#1167: .context-chip-reveal width-jitter CSS must be removed');
  assert.match(iaCss, /\.context-chip-label\s*\{/);
  assert.match(iaCss, /\.context-chip\.context-chip-icon\s*\{/);

  // Core primary actions are flagged permanently visible
  assert.equal(isPrimaryContextualChip('face', 'extrude'), true);
  assert.equal(isPrimaryContextualChip('face', 'sketch'), true);
  assert.equal(isPrimaryContextualChip('face', 'hole'), true);
  assert.equal(isPrimaryContextualChip('edge', 'fillet'), true);
  assert.equal(isPrimaryContextualChip('edge', 'chamfer'), true);
  assert.equal(isPrimaryContextualChip('face', 'draft'), false);

  // Rendered face selection chips show stable primary labels and icon-only secondary chips with tooltips
  const doc = makeBoxDoc();
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const faceCtx = {
    doc,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
  } as unknown as Ctx;
  const html = renderToStaticMarkup(
    createElement(ContextualActionChips, {
      ctx: faceCtx,
      current: true,
      onStart: () => {},
    }),
  );
  assert.match(html, /class="context-chip-label"/);
  assert.doesNotMatch(html, /context-chip-reveal/);
  assert.match(html, /data-chip-primary="true"/);

  // Zero Alt+F conflict in default keymap and FILLET_LAUNCHER
  assert.equal(FILLET_LAUNCHER.shortcut, 'Shift+F');
  assert.match(getShortcutLabel('feature.fillet', DEFAULT_KEYMAP_PREFERENCES) ?? '', /^(⇧F|Shift\+F)$/);
  assert.equal(
    resolveKeyEventToCommand(makeKeyEvent('F', { shiftKey: true }), makeCmdCtx({ mode: 'modeling' }), DEFAULT_KEYMAP_PREFERENCES),
    'feature.fillet',
  );
  assert.equal(
    resolveKeyEventToCommand(makeKeyEvent('f', { altKey: true }), makeCmdCtx({ mode: 'modeling' }), DEFAULT_KEYMAP_PREFERENCES),
    null,
    '#1167: Alt+F must not trigger feature.fillet in default keymap',
  );
  const barocssJson = readFileSync(path.join(STUDIO_SRC, 'app/commands/keymaps/barocss.json'), 'utf8');
  assert.doesNotMatch(barocssJson, /Alt\+F/);
});
