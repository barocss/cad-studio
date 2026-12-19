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

test('bottom status bar stacks cleanly above view bar on narrow / AI-panel viewports', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /@media\s*\(max-width:\s*1480px\)\s*\{[\s\S]*?\.studio\.ia-3panel:not\(\.sketching-ui3\)\s+\.corner-left\s*\{[\s\S]*?bottom:\s*calc\(var\(--corner-h,\s*36px\)\s*\+\s*var\(--history-height,\s*0px\)\s*\+\s*18px\);/,
  );
});

test('XYZ axis triad lifts above stacked cursor coordinate readout, status bar, and history bar', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  for (const stroke of ['#e5534b', '#57b26b', '#4f8ff7']) {
    assert.ok(css.includes(`line[stroke='${stroke}'][stroke-width='2.5']`), `missing triad selector for ${stroke}`);
  }
  assert.match(
    css,
    /\.studio\.ia-3panel:not\(\.sketching-ui3\)[\s\S]*?transform:\s*translateY\(calc\(-68px\s*-\s*var\(--history-height,\s*0px\)\)\);/,
  );
  assert.match(css, /\.studio\.ia-3panel\.sketching-ui3[\s\S]*?transform:\s*translateY\(-62px\);/);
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
  const domainPacksMatch = baseCss.match(/\.domain-packs-list\s*\{[\s\S]*?z-index:\s*(\d+);/);
  const dropdownMatch = baseCss.match(/\.ribbon-portal-menu\.rail-sublist\.ribbon-dropdown\s*\{[\s\S]*?z-index:\s*(\d+);/);
  const recoveryMatch = hudCss.match(/\.studio\.ia-3panel\s+\.toast-stack:has\(\.toast\.recovery\)[\s\S]*?z-index:\s*(\d+);/);
  assert.ok(domainPacksMatch && dropdownMatch && recoveryMatch);
  const domainPacksZ = Number(domainPacksMatch[1]);
  const dropdownZ = Number(dropdownMatch[1]);
  const recoveryZ = Number(recoveryMatch[1]);
  assert.ok(recoveryZ > 15, `recovery z-index (${recoveryZ}) must exceed base viewport HUD overlays (15)`);
  assert.ok(
    recoveryZ < domainPacksZ && recoveryZ < dropdownZ,
    `recovery z-index (${recoveryZ}) must stay below domain packs (${domainPacksZ}) and ribbon dropdown (${dropdownZ})`,
  );
});

test('dismissed recovery reopen pill tucks to bottom-right clear of top inline input bars', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\.studio\.ia-3panel\s+\.toast-stack:has\(\[data-recovery-reopen='true'\]\):not\(:has\(\.toast\)\)\s*\{[\s\S]*?top:\s*auto;[\s\S]*?left:\s*auto;[\s\S]*?right:\s*calc\(14px\s*\+\s*var\(--dock-strip-w,\s*0px\)\);[\s\S]*?bottom:\s*calc\(var\(--corner-h,\s*36px\)\s*\+\s*var\(--history-height,\s*0px\)\s*\+\s*18px\);/,
  );
  assert.match(
    css,
    /@media\s*\(max-width:\s*1480px\)\s*\{[\s\S]*?\.studio\.ia-3panel:not\(\.sketching-ui3\)\s+\.toast-stack:has\(\[data-recovery-reopen='true'\]\):not\(:has\(\.toast\)\)\s*\{[\s\S]*?bottom:\s*calc\(var\(--corner-h,\s*36px\)\s*\+\s*var\(--history-height,\s*0px\)\s*\+\s*54px\);/,
  );
  assert.match(
    css,
    /\.studio\.ia-3panel\.sketching-ui3\s+\.toast-stack:has\(\[data-recovery-reopen='true'\]\):not\(:has\(\.toast\)\)\s*\{[\s\S]*?bottom:\s*calc\(122px\s*\+\s*var\(--history-height,\s*0px\)\);/,
  );
});

test('inline extrude preview bar and narrow-desktop sketch tool dock wrap without horizontal scrolling', () => {
  const css = read('src/ui/viewport-hud-layout.css');
  assert.match(
    css,
    /\[data-sketch-extrude-preview-bar='true'\]\s*\{[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?overflow-x:\s*hidden;/,
  );
  assert.match(
    css,
    /@media\s*\(min-width:\s*769px\)\s*and\s*\(max-width:\s*1440px\)\s*\{[\s\S]*?\[data-sketch-tool-dock='true'\]\s*\{[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?justify-content:\s*center;/,
  );
});
