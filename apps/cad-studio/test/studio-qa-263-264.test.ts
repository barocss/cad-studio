/**
 * Regression tests for Studio Desktop QA Issues #263 and #264:
 * - #263: DirectInverseHudChip Class 3 fallback badge uses `text-amber-700 dark:text-amber-300`
 *         for WCAG AA contrast in both light and dark modes (zero bare `text-amber-300`)
 * - #264: 2D Sketch shortcut separation — `E` stays Extend, IME-safe `Shift+E` triggers
 *         Finish & Extrude, and `Shift+Mod+E` toggles Quick Extrude Preview, with 100% alignment
 *         across runtime handlers, StudioTopBar `<ShortcutKeys>`, ShortcutHelp, and EN/KO locales
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DirectInverseHudChip } from '../src/ui/DirectInverseHudChip';
import type { StudioDirectInverseState } from '../src/app/directEditInverseBridge';
import {
  CANONICAL_SKETCH_SHORTCUTS,
  resolveSketchPhysicalKeyAction,
} from '../src/sketch/sketchErgonomics';
import { buildShortcutHelpEntries } from '../src/ui/ShortcutHelp';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('#263 DirectInverseHudChip: Class 3 fallback badge uses WCAG AA light/dark contrast classes', () => {
  const class3State: StudioDirectInverseState = {
    activeMode: 'direct-offset',
    classification: 'DIRECT_DELTA_FALLBACK',
    targetLabel: 'Direct Offset',
    canToggle: false,
    resolution: {
      classification: 'DIRECT_DELTA_FALLBACK',
      reasonKey: 'directEdit.inverse.reason.directFallback',
      reason: 'Fallback to direct face offset',
    } as StudioDirectInverseState['resolution'],
  };

  const html = renderToStaticMarkup(
    createElement(DirectInverseHudChip, {
      inverse: class3State,
      onSelectMode() {},
    }),
  );

  assert.match(html, /text-amber-700 dark:text-amber-300/, 'Class 3 fallback must use light- and dark-mode contrast classes');
  assert.doesNotMatch(html, /(?<!dark:)text-amber-300/, 'Must not use bare text-amber-300 without dark: prefix');
  assert.doesNotMatch(html, /text-accent\b|border-accent\b|fill-accent\b|stroke-accent\b/, 'Dark-mode token safety');
});

test('#264 2D Sketch shortcuts: E=Extend, Shift+E=Finish & Extrude, Shift+Mod+E=Quick Extrude Preview (EN + Korean IME)', () => {
  // 1) Plain E -> Extend (EN + Korean IME)
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'e', code: 'KeyE' }), { kind: 'tool', tool: 'extend' });
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'ㄷ', code: 'KeyE' }), { kind: 'tool', tool: 'extend' });

  // 2) Shift+E -> Finish & Extrude (EN + Korean IME)
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'E', code: 'KeyE', shiftKey: true }),
    { kind: 'finish-and-extrude' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㄸ', code: 'KeyE', shiftKey: true }),
    { kind: 'finish-and-extrude' },
  );

  // 3) Shift+Mod+E -> Quick Extrude Preview (macOS Cmd + Win/Linux Ctrl + Korean IME)
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'E', code: 'KeyE', shiftKey: true, metaKey: true }),
    { kind: 'extrude-preview' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'ㄸ', code: 'KeyE', shiftKey: true, ctrlKey: true }),
    { kind: 'extrude-preview' },
  );

  // 4) Text input and IME composition guards must never be hijacked
  assert.equal(
    resolveSketchPhysicalKeyAction({
      key: 'E',
      code: 'KeyE',
      shiftKey: true,
      target: { tagName: 'INPUT' } as unknown as EventTarget,
    }),
    null,
  );
  assert.equal(
    resolveSketchPhysicalKeyAction({ key: 'E', code: 'KeyE', shiftKey: true, isComposing: true }),
    null,
  );

  // 5) Canonical shortcut catalog & ShortcutHelp expose all 3 disjoint shortcuts with zero key collisions
  const helpSketch = buildShortcutHelpEntries().sketch;
  assert.equal(helpSketch.length, CANONICAL_SKETCH_SHORTCUTS.length);
  const byId = new Map(helpSketch.map(entry => [entry.id, entry]));
  assert.equal(byId.get('extend')?.keys, 'E');
  assert.equal(byId.get('finishAndExtrude')?.keys, 'Shift+E');
  assert.equal(byId.get('extrudePreview')?.keys, 'Shift+Mod+E');
  const uniqueKeys = new Set(helpSketch.map(entry => entry.keys));
  assert.equal(uniqueKeys.size, helpSketch.length, 'Every canonical 2D Sketch shortcut must be unique');

  // 6) 100% EN/KO i18n parity & aligned tooltips / StudioTopBar <ShortcutKeys> / CanvasVectorNetworkOverlay wiring
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.match(translate('en', 'sketch.extrudePreview.finishAndExtrudeTip'), /\(⇧E\)/);
  assert.match(translate('ko', 'sketch.extrudePreview.finishAndExtrudeTip'), /\(⇧E\)/);
  assert.match(translate('en', 'sketch.extrudePreview.buttonTip'), /\(⇧⌘E\)/);
  assert.match(translate('ko', 'sketch.extrudePreview.buttonTip'), /\(⇧⌘E\)/);
  assert.notEqual(translate('en', 'help.sketch.finishAndExtrude'), 'help.sketch.finishAndExtrude');
  assert.notEqual(translate('ko', 'help.sketch.finishAndExtrude'), 'help.sketch.finishAndExtrude');
  assert.notEqual(translate('en', 'help.sketch.extrudePreview'), 'help.sketch.extrudePreview');
  assert.notEqual(translate('ko', 'help.sketch.extrudePreview'), 'help.sketch.extrudePreview');

  const topBarSrc = readFileSync(path.join(STUDIO_SRC, 'ui/StudioTopBar.tsx'), 'utf8');
  const overlaySrc = readFileSync(path.join(STUDIO_SRC, 'ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  const viewportSrc = readFileSync(path.join(STUDIO_SRC, 'viewport/view/useViewportOverlays.tsx'), 'utf8');
  const appSrc = readFileSync(path.join(STUDIO_SRC, 'App.tsx'), 'utf8');
  assert.match(topBarSrc, /\{t\('cmd\.extrude'\)\}\s*<ShortcutKeys keys="⇧E" \/>/);
  assert.match(topBarSrc, /\{t\('sketch\.extrudePreview\.button'\)\}\s*<ShortcutKeys keys="⇧⌘E" \/>/);
  assert.match(overlaySrc, /action\.kind === 'finish-and-extrude'/);
  assert.match(overlaySrc, /action\.kind === 'extrude-preview'/);
  assert.match(viewportSrc, /onFinishAndExtrude=\{props\.canvasVectorNetwork\.onFinishAndExtrude\}/);
  assert.match(appSrc, /onFinishAndExtrude:\s*handleFinishAndExtrude/);
  assert.match(appSrc, /finishAndExtrude:\s*handleFinishAndExtrude/);
});
