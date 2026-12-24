import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('#180 NamedSectionViews uses flush DockSection, quick X/Y/Z axis cuts, shadcn Button, and dark-mode safe tokens', () => {
  const src = readFileSync(path.join(STUDIO_SRC, 'ui/NamedSectionViews.tsx'), 'utf8');
  assert.match(src, /<DockSection[\s\S]*id="section-views"/, 'NamedSectionViews must render inside flush DockSection');
  assert.doesNotMatch(src, /className="card props"/, 'must not render floating legacy .card.props box');
  assert.doesNotMatch(src, /<aside\b/, 'must not use legacy <aside> card wrapper');
  assert.doesNotMatch(src, /<button\b/, 'must use shadcn <Button> instead of raw <button>');
  assert.doesNotMatch(src, /text-\[var\(--accent\)\]|text-accent\b|border-accent\b/, 'must not use dark hover surface token as visible accent text/border');
  assert.match(src, /text-\[var\(--studio-accent-text\)\]/, 'active section view name must use --studio-accent-text');
  assert.match(src, /data-section-quick-axis=\{axis\}/, 'must expose 1-click X/Y/Z quick cut axis buttons');
  assert.match(src, /<Scissors\b/, 'quick cut label must include Scissors icon');
  assert.match(src, /data-section-views-hint="true"/, 'must show inline empty/guidance hint when no saved sections');
  assert.match(src, /useStudioT\(\)/, 'NamedSectionViews must use i18n hook');
});

test('#180 PinnedMassControls uses flush DockSection, Crosshair icon, contrast border, and inline guidance hint', () => {
  const src = readFileSync(path.join(STUDIO_SRC, 'ui/PinnedMassControls.tsx'), 'utf8');
  assert.match(src, /<DockSection[\s\S]*id="centre-of-mass"/, 'PinnedMassControls must render inside flush DockSection');
  assert.doesNotMatch(src, /className="card props"/, 'must not render floating legacy .card.props box');
  assert.doesNotMatch(src, /<aside\b/, 'must not use legacy <aside> card wrapper');
  assert.doesNotMatch(src, /<button\b/, 'must use shadcn <Button> instead of raw <button>');
  assert.match(src, /<Crosshair\s+className="size-4 shrink-0"/, 'COM button must include crisp Crosshair icon');
  assert.match(src, /border-primary/, 'enabled COM button must show clear primary border contrast');
  assert.match(src, /data-com-hint="true"/, 'must render inline body-selection hint when !canPin && !pinned');
  assert.match(src, /useStudioT\(\)/, 'PinnedMassControls must use i18n hook');
});

test('#180 PreviewSection and App Display tab labels are 100% localized with EN/KO parity', () => {
  const previewSrc = readFileSync(path.join(STUDIO_SRC, 'layout/PreviewSection.tsx'), 'utf8');
  const appSrc = readFileSync(path.join(STUDIO_SRC, 'App.tsx'), 'utf8');
  assert.match(previewSrc, /useStudioT\(\)/, 'PreviewSection must use useStudioT()');
  assert.match(previewSrc, /t\('display\.previewTitle'\)/, 'PreviewSection title must be localized');
  assert.match(previewSrc, /t\('display\.annotations3d'\)/, '3D annotations toggle must be localized');
  assert.match(appSrc, /t\('display\.tabLabel'\)/, 'App Display dock tab must be localized');

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO key parity failed: ${JSON.stringify(parity)}`);

  const requiredKeys = [
    'display.tabLabel',
    'display.labsTab',
    'display.previewTitle',
    'display.mode.none',
    'display.mode.cnc',
    'display.mode.print',
    'display.mode.clearance',
    'display.mode.analysis',
    'display.annotations3d',
    'display.sectionViewsTitle',
    'display.sectionQuickCut',
    'display.sectionEmptyHint',
    'display.comTitle',
    'display.comPinBtn',
    'display.comSelectHint',
    'display.comClearBtn',
  ] as const;

  for (const key of requiredKeys) {
    const enVal = translate('en', key);
    const koVal = translate('ko', key);
    assert.ok(enVal && enVal !== key, `Missing EN translation for ${key}`);
    assert.ok(koVal && koVal !== key, `Missing KO translation for ${key}`);
  }
  assert.equal(translate('ko', 'display.tabLabel'), '해석·주석');
  assert.equal(translate('ko', 'display.sectionViewsTitle'), '단면 보기');
  assert.equal(translate('ko', 'display.comTitle'), '질량 중심 (COM)');
});
