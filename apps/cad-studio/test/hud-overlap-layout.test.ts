import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const appRoot = resolve(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(resolve(appRoot, rel), 'utf8');

test('viewport-hud-layout.css is imported after styles.css and tailwind.css', () => {
  const main = read('src/main.tsx');
  const stylesIdx = main.indexOf("import './styles.css';");
  const twIdx = main.indexOf("import './tailwind.css';");
  const hudIdx = main.indexOf("import './ui/viewport-hud-layout.css';");
  assert.ok(stylesIdx >= 0 && twIdx > stylesIdx && hudIdx > twIdx);
});

test('bottom status strip and Display popover clear the floating history pill and right inspector drawer', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.corner-left\s*\{[\s\S]*?left:\s*16px;[\s\S]*?bottom:\s*3px;/,
  );
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.corner-right\s+\.previews,\s*\.studio\.ia-3panel\s+\.corner-right\s+\.select-menu\s*\{[\s\S]*?right:\s*max\(16px,\s*min\(calc\(var\(--inspector-open-w,\s*16px\)\s*\+\s*10px\),\s*calc\(100vw\s*-\s*344px\)\)\);/,
  );
});

test('XYZ axis triad sits cleanly in the lower-left canvas corner above the bottom metadata strip', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.viewport\s+svg\s+g\.vp-axis-triad\s*\{[\s\S]*?transform:\s*translate\(16px,\s*-34px\);/,
  );
});

test('bottom-right viewport controls clear the open right inspector dock without !important', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  const match = css.match(/\.studio\.ia-3panel:has\(\.dock\)\s+\.corner-right\s*\{([^}]+)\}/);
  assert.ok(match, 'missing .studio.ia-3panel:has(.dock) .corner-right rule');
  assert.match(match[1]!, /right:\s*var\(--inspector-open-w,\s*calc\(var\(--studio-dock-w,\s*300px\)\s*\+\s*16px\)\);/);
  assert.equal(/!important/.test(match[1]!), false);
});

test('standalone topbar palette button sizes to fit its shortcut chip without overlapping AI', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.topbar\s+\[data-topbar-palette-btn='true'\][\s\S]*?width:\s*auto;[\s\S]*?white-space:\s*nowrap;[\s\S]*?flex:\s*none;/,
  );
});

test('recovery prompt banner and reopen pill layer below open ribbon dropdowns', () => {
  const baseCss = read('src/ui/workspace-ia.css');
  const hudCss = read('src/ui/viewport-hud-layout.css');
  const resolveZ = (raw: string) => {
    const map: Record<string, number> = {
      'var(--z-canvas)': 0,
      'var(--z-hud)': 10,
      'var(--z-panel)': 20,
      'var(--z-popover)': 30,
      'var(--z-modal)': 40,
      'var(--z-toast)': 50,
    };
    return map[raw] ?? Number(raw);
  };
  const domainPacksMatch = baseCss.match(/\.domain-packs-list\s*\{[\s\S]*?z-index:\s*(var\(--z-[a-z-]+\)|\d+);/);
  const dropdownMatch = baseCss.match(/\.ribbon-portal-menu\.rail-sublist\.ribbon-dropdown\s*\{[\s\S]*?z-index:\s*(var\(--z-[a-z-]+\)|\d+);/);
  const recoveryMatch = hudCss.match(/\.studio\.ia-3panel\s+\.toast-stack:has\(\.toast\.recovery\)[\s\S]*?z-index:\s*(var\(--z-[a-z-]+\)|\d+);/);
  assert.ok(domainPacksMatch && dropdownMatch && recoveryMatch);
  const domainPacksZ = resolveZ(domainPacksMatch[1]);
  const dropdownZ = resolveZ(dropdownMatch[1]);
  const recoveryZ = resolveZ(recoveryMatch[1]);
  assert.ok(recoveryZ > 10, `recovery z-index (${recoveryZ}) must exceed base viewport HUD overlays (10)`);
  assert.ok(
    recoveryZ < domainPacksZ && recoveryZ < dropdownZ,
    `recovery z-index (${recoveryZ}) must stay below domain packs (${domainPacksZ}) and ribbon dropdown (${dropdownZ})`,
  );
});

test('dismissed recovery reopen pill tucks to bottom-right clear of the 300px right inspector drawer', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.toast-stack:has\(\[data-recovery-reopen='true'\]\):not\(:has\(\.toast\)\)\s*\{[\s\S]*?top:\s*auto;[\s\S]*?left:\s*auto;[\s\S]*?transform:\s*none;[\s\S]*?right:\s*var\(--inspector-open-w,\s*324px\);[\s\S]*?bottom:\s*62px;/,
  );
});

test('inline extrude preview bar wraps cleanly and 2D sketch floating pill stays bounded inside the safe top corridor', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\[data-sketch-extrude-preview-bar='true'\]\s*\{[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?overflow-x:\s*hidden;/,
  );
  assert.match(
    css,
    /\.sketch-tool-dock-wrap\[data-sketch-tool-dock-wrap='true'\]\s*\{[\s\S]*?left:\s*calc\(\(var\(--left-floating-end,\s*324px\)\s*\+\s*\(100vw\s*-\s*124px\)\)\s*\/\s*2\);[\s\S]*?max-width:\s*max\(260px,\s*calc\(100vw\s*-\s*var\(--left-floating-end,\s*324px\)\s*-\s*128px\)\);/,
  );
});

test('#1990: smart-direct-pill clears the top ribbon dynamically and dock scroll clears the sticky hud-actions footer', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.smart-direct-pill\[data-smart-direct-pill\]\[data-has-mode-toggle='true'\]:not\(\[data-inactive='true'\]\)\s*\{[\s\S]*?top:\s*max\(132px,\s*calc\(var\(--topbar-h,\s*42px\)\s*\+\s*var\(--ribbon-h,\s*68px\)\s*\+\s*22px\)\);/,
  );
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.dock\s*>\s*\.dock-scroll\s*\{[\s\S]*?scroll-padding-bottom:\s*96px;/,
  );
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.dock\s+\.hud-body,[\s\S]*?padding-bottom:\s*96px;[\s\S]*?scroll-padding-bottom:\s*96px;/,
  );
});
