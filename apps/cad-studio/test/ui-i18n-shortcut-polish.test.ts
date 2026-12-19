import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatKeyChordLabelForPlatform } from '../src/app/commands/keymap';

const appRoot = resolve(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(resolve(appRoot, rel), 'utf8');

test('formatKeyChordLabelForPlatform emits OS-appropriate modifier labels', () => {
  assert.equal(formatKeyChordLabelForPlatform('Alt+F', false), 'Alt+F');
  assert.equal(formatKeyChordLabelForPlatform('Alt+V', false), 'Alt+V');
  assert.equal(formatKeyChordLabelForPlatform('Shift+P', false), 'Shift+P');
  assert.equal(formatKeyChordLabelForPlatform('Mod+Enter', false), 'Ctrl+Enter');
  assert.equal(formatKeyChordLabelForPlatform('Ctrl+Z', false), 'Ctrl+Z');
  assert.equal(formatKeyChordLabelForPlatform('Backspace', false), 'Backspace');
  assert.equal(formatKeyChordLabelForPlatform('Meta+K', false), 'Meta+K');

  assert.equal(formatKeyChordLabelForPlatform('Alt+F', true), '⌥F');
  assert.equal(formatKeyChordLabelForPlatform('Alt+V', true), '⌥V');
  assert.equal(formatKeyChordLabelForPlatform('Shift+P', true), '⇧P');
  assert.equal(formatKeyChordLabelForPlatform('Mod+Enter', true), '⌘↵');
  assert.equal(formatKeyChordLabelForPlatform('Ctrl+Z', true), '⌃Z');
  assert.equal(formatKeyChordLabelForPlatform('Backspace', true), '⌫');
});

test('UI shortcut pills and tab duplicate control avoid raw macOS/tofu glyphs', () => {
  const variant = read('src/ui/VariantExplorerOverlay.tsx');
  assert.ok(!variant.includes('⌥V'), 'VariantExplorerOverlay must not hardcode ⌥V');
  assert.ok(variant.includes("formatKeyChordLabel('Alt+V')"));

  const proposal = read('src/ui/FloatingProposalBar.tsx');
  assert.ok(!proposal.includes('⌘↵'), 'FloatingProposalBar must not hardcode ⌘↵');
  assert.ok(proposal.includes("formatKeyChordLabel('Mod+Enter')"));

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
