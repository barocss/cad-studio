import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatKeyChordLabel } from '../src/app/commands/keymap';

const appRoot = resolve(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(resolve(appRoot, rel), 'utf8');

test('formatKeyChordLabel emits OS-appropriate modifier labels', () => {
  assert.equal(formatKeyChordLabel('Alt+F', { mac: false }), 'Alt+F');
  assert.equal(formatKeyChordLabel('Alt+V', { mac: false }), 'Alt+V');
  assert.equal(formatKeyChordLabel('Shift+P', { mac: false }), 'Shift+P');
  assert.equal(formatKeyChordLabel('Mod+Enter', { mac: false }), 'Ctrl+Enter');
  assert.equal(formatKeyChordLabel('Ctrl+Z', { mac: false }), 'Ctrl+Z');
  assert.equal(formatKeyChordLabel('Backspace', { mac: false }), 'Backspace');
  assert.equal(formatKeyChordLabel('Meta+K', { mac: false }), 'Meta+K');

  assert.equal(formatKeyChordLabel('Alt+F', { mac: true }), '⌥F');
  assert.equal(formatKeyChordLabel('Alt+V', { mac: true }), '⌥V');
  assert.equal(formatKeyChordLabel('Shift+P', { mac: true }), '⇧P');
  assert.equal(formatKeyChordLabel('Mod+Enter', { mac: true }), '⌘↵');
  assert.equal(formatKeyChordLabel('Ctrl+Z', { mac: true }), '⌃Z');
  assert.equal(formatKeyChordLabel('Backspace', { mac: true }), '⌫');
});

test('UI shortcut pills and tab duplicate control avoid raw macOS/tofu glyphs', () => {
  const variant = read('src/ui/VariantExplorerOverlay.tsx');
  assert.ok(!variant.includes('⌥V'), 'VariantExplorerOverlay must not hardcode ⌥V');
  assert.ok(variant.includes("formatKeyChordLabel('Alt+V')"));

  const proposal = read('src/ui/FloatingProposalBar.tsx');
  assert.ok(!proposal.includes('⌘↵'), 'FloatingProposalBar must not hardcode ⌘↵');
  assert.ok(proposal.includes("formatKeyChordLabel('Mod+Enter')"));

  const dock = read('src/ui/SketchToolDock.tsx');
  assert.ok(!dock.includes('>⇧P<'), 'SketchToolDock must not hardcode ⇧P');
  assert.ok(dock.includes("formatKeyChordLabel('Shift+P')"));

  const tabStrip = read('src/ui/DocumentTabStrip.tsx');
  assert.ok(!tabStrip.includes('⧉'), 'DocumentTabStrip must not render raw ⧉ glyph');
  assert.ok(tabStrip.includes('<Icon name="file_copy"'));
  assert.ok(tabStrip.includes("t(locale, 'tabs.ariaLabel')"));
});

test('LinearSpanSpacing, FilletPickedEdges, and Palette use EN/KO i18n keys', () => {
  const spacing = read('src/ui/LinearSpanSpacing.tsx');
  assert.ok(spacing.includes('useStudioT'));
  assert.ok(spacing.includes("t('hud.field.spacing')"));
  assert.ok(!spacing.includes('>Spacing<'));

  const filletEdges = read('src/ui/FilletPickedEdges.tsx');
  assert.ok(filletEdges.includes("t('hud.fillet.editPickedEdges')"));
  assert.ok(filletEdges.includes("t('hud.fillet.locateEdge', { names })"));
  assert.ok(filletEdges.includes("t('hud.fillet.removeEdge', { names })"));
  assert.ok(filletEdges.includes("t('hud.fillet.remove')"));

  const palette = read('src/ui/Palette.tsx');
  assert.ok(palette.includes("'tierA.fillet.typeEdge'"));
  assert.ok(palette.includes("'tierA.fillet.typeFace'"));
  assert.ok(palette.includes("'tierA.fillet.typeFullRound'"));
});

test('EN/KO locale files preserve key parity for updated UI polish keys', () => {
  const enCore = JSON.parse(read('src/i18n/locales/en/core.json')) as Record<string, string>;
  const koCore = JSON.parse(read('src/i18n/locales/ko/core.json')) as Record<string, string>;
  assert.deepEqual(Object.keys(enCore).sort(), Object.keys(koCore).sort());
  assert.equal(enCore['tabs.ariaLabel'], 'Document tabs');
  assert.equal(koCore['tabs.ariaLabel'], '문서 탭');

  const enHud = JSON.parse(read('src/i18n/locales/en/hud.json')) as Record<string, string>;
  const koHud = JSON.parse(read('src/i18n/locales/ko/hud.json')) as Record<string, string>;
  assert.deepEqual(Object.keys(enHud).sort(), Object.keys(koHud).sort());
  assert.equal(enHud['hud.field.spacing'], 'Spacing');
  assert.equal(koHud['hud.field.spacing'], '간격');
  for (const key of [
    'hud.fillet.editPickedEdges',
    'hud.fillet.locateEdge',
    'hud.fillet.removeEdge',
    'hud.fillet.remove',
  ]) {
    assert.ok(enHud[key]?.length > 0, `missing en/hud.json key ${key}`);
    assert.ok(koHud[key]?.length > 0, `missing ko/hud.json key ${key}`);
  }
});
