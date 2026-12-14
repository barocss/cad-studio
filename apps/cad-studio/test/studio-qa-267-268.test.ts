/**
 * Regression tests for Desktop Studio QA issues #267 & #268:
 * - #267: SKeyShortcutBar 100% EN/KO i18n parity, localized context/display-mode labels,
 *         zero hardcoded English UI copy, and dark-mode token safety (no border-accent).
 * - #268: ModelessQuickDrawBar heightDraft prop sync, onBlur recovery for empty/0/negative/NaN,
 *         HTML min={0.1} + step={0.1} matching >= 0.1 parser bound, and Join/Cut disabled guard
 *         while draft is invalid.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { findMissingI18nKeys, t as translate, type StudioI18nKey } from '../src/i18n/studioI18n';
import {
  DEFAULT_ENABLED_LAB_PACK_IDS,
  LABS_PLUGIN_PACK_ORDER,
} from '../src/plugins/labsPluginManifest';
import {
  parseQuickDrawHeightDraft,
  QUICK_DRAW_MIN_HEIGHT_MM,
  resolveQuickDrawHeightOnBlur,
  syncQuickDrawHeightDraft,
} from '../src/sketch/modelessQuickDraw';
import {
  countVerificationLabsByCategory,
  filterVerificationLabs,
  resolveCategorySelection,
} from '../src/ui/verificationLabsSearchModel';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('#267 SKeyShortcutBar: 100% EN/KO i18n wiring, zero hardcoded English chrome, and dark-mode token safety', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: ${JSON.stringify(parity)}`);

  const requiredKeys: readonly StudioI18nKey[] = [
    'skeyBar.dialogAria',
    'skeyBar.tabTools',
    'skeyBar.tabSets',
    'skeyBar.tabDisplay',
    'skeyBar.searchPlaceholder',
    'skeyBar.searchAria',
    'skeyBar.noMatchingCommands',
    'skeyBar.setPlaceholderActive',
    'skeyBar.setPlaceholderEmpty',
    'skeyBar.newSetNameAria',
    'skeyBar.save',
    'skeyBar.noSelectionSets',
    'skeyBar.deleteSetAria',
    'skeyBar.displayPlaceholder',
    'skeyBar.newDisplayNameAria',
    'skeyBar.noDisplayStates',
    'skeyBar.deleteDisplayAria',
    'skeyBar.context.sketch',
    'skeyBar.context.face',
    'skeyBar.context.edge',
    'skeyBar.context.body',
    'skeyBar.context.assembly',
    'skeyBar.context.empty',
    'skeyBar.displayMode.shaded',
    'skeyBar.displayMode.shaded-edges',
    'skeyBar.displayMode.wireframe',
    'skeyBar.displayMode.hidden-removed',
    'skeyBar.displayMode.xray',
    'skeyBar.summary.edge',
    'skeyBar.summary.edges',
    'skeyBar.summary.face',
    'skeyBar.summary.faces',
    'skeyBar.summary.body',
    'skeyBar.summary.bodies',
    'skeyBar.summary.instance',
    'skeyBar.summary.instances',
    'skeyBar.summary.empty',
    'skeyBar.summary.isolated',
    'skeyBar.summary.hidden',
    'skeyBar.summary.ghost',
    'skeyBar.summary.colored',
  ];

  for (const key of requiredKeys) {
    const enVal = translate('en', key, { count: 3, name: 'Demo' });
    const koVal = translate('ko', key, { count: 3, name: 'Demo' });
    assert.notEqual(enVal, key, `Missing EN translation for ${key}`);
    assert.notEqual(koVal, key, `Missing KO translation for ${key}`);
    assert.ok(enVal.trim().length > 0);
    assert.ok(koVal.trim().length > 0);
  }

  // Verify KO translations are actually localized Korean (not copied English)
  assert.equal(translate('ko', 'skeyBar.tabTools'), '도구');
  assert.equal(translate('ko', 'skeyBar.tabSets', { count: 2 }), '세트 (2)');
  assert.equal(translate('ko', 'skeyBar.tabDisplay', { count: 4 }), '표시 (4)');
  assert.equal(translate('ko', 'skeyBar.save'), '저장');
  assert.equal(translate('ko', 'skeyBar.context.body'), '솔리드 바디');
  assert.equal(translate('ko', 'skeyBar.displayMode.shaded-edges'), '음영 + 모서리');

  const src = readFileSync(path.join(STUDIO_SRC, 'ui/SKeyShortcutBar.tsx'), 'utf8');
  assert.match(src, /useStudioT\(/, 'SKeyShortcutBar must wire useStudioT()');
  assert.doesNotMatch(src, /aria-label="Context Shortcut Bar"/);
  assert.doesNotMatch(src, /placeholder="Type to search commands…"/);
  assert.doesNotMatch(src, /No matching commands/);
  assert.doesNotMatch(src, /No saved selection sets yet/);
  assert.doesNotMatch(src, /Save independent visibility, wireframe/);
  assert.doesNotMatch(src, /SKEY_CONTEXT_LABELS\[/);
  assert.doesNotMatch(src, /DISPLAY_STATE_MODE_LABELS\[/);
  assert.doesNotMatch(src, /border-accent\b|text-accent\b|fill-accent\b|stroke-accent\b/, 'Dark-mode token safety');
  assert.equal(/\b(figma|solidworks|fusion360|shapr|plasticity)\b/i.test(src), false, 'Zero third-party trademarks');
});

test('#268 ModelessQuickDrawBar: heightDraft parser, onBlur recovery, prop sync, min={0.1}, and Join/Cut invalid guard', () => {
  assert.equal(QUICK_DRAW_MIN_HEIGHT_MM, 0.1);

  // Valid heights including 0.1 - 0.4 mm sub-half-millimeter inputs
  assert.equal(parseQuickDrawHeightDraft('0.1'), 0.1);
  assert.equal(parseQuickDrawHeightDraft('0.2'), 0.2);
  assert.equal(parseQuickDrawHeightDraft('0.4'), 0.4);
  assert.equal(parseQuickDrawHeightDraft('10'), 10);
  assert.equal(parseQuickDrawHeightDraft('12.5'), 12.5);
  assert.equal(parseQuickDrawHeightDraft('10.'), 10);

  // Invalid drafts (empty, whitespace, 0, negative, sub-min, non-numeric)
  assert.equal(parseQuickDrawHeightDraft(''), null);
  assert.equal(parseQuickDrawHeightDraft('   '), null);
  assert.equal(parseQuickDrawHeightDraft('0'), null);
  assert.equal(parseQuickDrawHeightDraft('0.05'), null);
  assert.equal(parseQuickDrawHeightDraft('-5'), null);
  assert.equal(parseQuickDrawHeightDraft('abc'), null);
  assert.equal(parseQuickDrawHeightDraft('NaN'), null);
  assert.equal(parseQuickDrawHeightDraft('Infinity'), null);

  // onBlur recovery restores empty / 0 / -5 back to authoritative heightMm
  assert.equal(resolveQuickDrawHeightOnBlur('', 10), '10');
  assert.equal(resolveQuickDrawHeightOnBlur('0', 10), '10');
  assert.equal(resolveQuickDrawHeightOnBlur('-5', 10), '10');
  assert.equal(resolveQuickDrawHeightOnBlur('0.05', 8), '8');
  assert.equal(resolveQuickDrawHeightOnBlur('0.2', 10), '0.2');
  assert.equal(resolveQuickDrawHeightOnBlur(' 15 ', 10), '15');
  assert.equal(resolveQuickDrawHeightOnBlur('', Number.NaN), '0.1');

  // Prop sync updates draft when heightMm changes externally, while preserving active decimal typing
  assert.equal(syncQuickDrawHeightDraft('10', 25, false), '25');
  assert.equal(syncQuickDrawHeightDraft('', 10, false), '10');
  assert.equal(syncQuickDrawHeightDraft('10.', 10, true), '10.');
  assert.equal(syncQuickDrawHeightDraft('0.50', 0.5, true), '0.50');
  assert.equal(syncQuickDrawHeightDraft('10', 25, true), '25');

  // Component wiring assertions
  const barSrc = readFileSync(path.join(STUDIO_SRC, 'ui/ModelessQuickDrawBar.tsx'), 'utf8');
  assert.match(barSrc, /useEffect\(/, 'ModelessQuickDrawBar must sync heightDraft with heightMm via useEffect');
  assert.match(barSrc, /syncQuickDrawHeightDraft\(/);
  assert.match(barSrc, /resolveQuickDrawHeightOnBlur\(/);
  assert.match(barSrc, /onBlur=\{handleHeightBlur\}/);
  assert.match(barSrc, /min=\{QUICK_DRAW_MIN_HEIGHT_MM\}/, 'HTML min must match QUICK_DRAW_MIN_HEIGHT_MM (0.1)');
  assert.doesNotMatch(barSrc, /min=\{0\.5\}/, 'Legacy min={0.5} mismatch must be removed');
  assert.match(barSrc, /step=\{0\.1\}/, 'HTML step={0.1} allows 0.1..0.4 mm inputs to pass HTML5 validity');
  assert.match(barSrc, /aria-invalid=\{isHeightDraftInvalid \|\| undefined\}/);
  assert.match(
    barSrc,
    /disabled=\{isHeightDraftInvalid\}[\s\S]*data-quick-draw-join="true"/,
    'Extrude Join button must be disabled while heightDraft is invalid',
  );
  assert.match(
    barSrc,
    /disabled=\{isHeightDraftInvalid\}[\s\S]*data-quick-draw-cut="true"/,
    'Extrude Cut button must be disabled while heightDraft is invalid',
  );
  assert.equal(/\b(figma|solidworks|fusion360|shapr|plasticity)\b/i.test(barSrc), false, 'Zero third-party trademarks');
});

test('#755 follow-up: Workbench Kernel chip stays enabled when kernel-qa is already on under live-model scope & dock aria-label is i18n', () => {
  // With all 4 packs enabled (59 labs), live-model scope has 0 kernel labs,
  // while full enabled catalog has 16 kernel labs.
  assert.equal(countVerificationLabsByCategory('live-model', LABS_PLUGIN_PACK_ORDER).kernel, 0);
  assert.equal(countVerificationLabsByCategory('all', LABS_PLUGIN_PACK_ORDER).kernel, 16);
  assert.equal(countVerificationLabsByCategory('all', DEFAULT_ENABLED_LAB_PACK_IDS).kernel, 0);

  // Clicking Kernel while already enabled under live-model resets scopeFilter to 'all' and shows all 16 labs
  const res = resolveCategorySelection('kernel', LABS_PLUGIN_PACK_ORDER, 'live-model');
  assert.equal(res.packsChanged, false);
  assert.equal(res.nextScopeFilter, 'all');
  assert.equal(res.preferredLab?.id, 'native-point-tangent');
  assert.equal(
    filterVerificationLabs('', 'kernel', res.nextScopeFilter, undefined, res.nextPacks).entries.length,
    16,
  );

  // VerificationLabsDrawer disables chips based on categoryCountsAll (not scope-filtered count)
  const drawerSrc = readFileSync(path.join(STUDIO_SRC, 'ui/VerificationLabsDrawer.tsx'), 'utf8');
  assert.match(drawerSrc, /disabled=\{categoryCountsAll\[cat\.id\] === 0 && !canAutoEnableKernel\}/);
  assert.doesNotMatch(drawerSrc, /disabled=\{count === 0 && !canAutoEnableKernel\}/);

  // Dock toggle aria-label localized in EN & KO
  assert.equal(translate('en', 'dock.closeAria'), 'Close the dock');
  assert.equal(translate('en', 'dock.openAria'), 'Open the dock');
  assert.equal(translate('ko', 'dock.closeAria'), '독 닫기');
  assert.equal(translate('ko', 'dock.openAria'), '독 열기');

  const topbarSrc = readFileSync(path.join(STUDIO_SRC, 'ui/StudioTopBar.tsx'), 'utf8');
  const dockSrc = readFileSync(path.join(STUDIO_SRC, 'layout/Dock.tsx'), 'utf8');
  assert.doesNotMatch(topbarSrc, /'Close the dock'|'Open the dock'/);
  assert.doesNotMatch(dockSrc, /'Close the dock'|'Open the dock'/);
});
