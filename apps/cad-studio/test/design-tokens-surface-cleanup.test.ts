import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function srgbChannel(hex: string, offset: number): number {
  const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  return 0.2126 * srgbChannel(clean, 0) + 0.7152 * srgbChannel(clean, 2) + 0.0722 * srgbChannel(clean, 4);
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function parseHexVars(block: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const match of block.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    map[match[1]] = match[2].toLowerCase();
  }
  return map;
}

test('Hybrid 2+3 Light/Dark design tokens are complete and meet WCAG AA+ contrast', () => {
  const tokensCss = readFileSync(resolve('../../packages/barocss-studio-ui/src/tokens.css'), 'utf8');
  const darkBlock = tokensCss.match(/:root,\s*:root\[data-theme='dark'\]\s*\{([^}]+)\}/)?.[1];
  const lightBlock = tokensCss.match(/:root\[data-theme='light'\]\s*\{([^}]+)\}/)?.[1];
  assert.ok(darkBlock, 'dark theme token block must exist');
  assert.ok(lightBlock, 'light theme token block must exist');

  const dark = parseHexVars(darkBlock);
  const light = parseHexVars(lightBlock);

  assert.equal(dark['--studio-canvas'], '#1a1d21');
  assert.equal(dark['--studio-panel'], '#22262c');
  assert.equal(dark['--studio-elevated'], '#2c313a');
  assert.equal(dark['--studio-field'], '#2c313a');
  assert.equal(dark['--studio-ink'], '#f8fafc');
  assert.equal(dark['--studio-ink-secondary'], '#e2e8f0');
  assert.equal(dark['--studio-ink-muted'], '#b6c2d4');
  assert.equal(dark['--studio-selection'], '#2dd4bf');

  assert.equal(light['--studio-canvas'], '#f3f5f8');
  assert.equal(light['--studio-panel'], '#ffffff');
  assert.equal(light['--studio-elevated'], '#ffffff');
  assert.equal(light['--studio-field'], '#ffffff');
  assert.equal(light['--studio-ink'], '#111827');
  assert.equal(light['--studio-accent'], '#2563eb');
  assert.equal(light['--studio-selection'], '#0284c7');

  assert.match(darkBlock, /--studio-surface:\s*var\(--studio-panel\);/);
  assert.match(lightBlock, /--studio-surface:\s*var\(--studio-panel\);/);

  assert.ok(contrastRatio(dark['--studio-ink'], dark['--studio-canvas']) >= 4.5);
  assert.ok(contrastRatio(dark['--studio-ink'], dark['--studio-panel']) >= 4.5);
  assert.ok(contrastRatio(dark['--studio-ink'], dark['--studio-elevated']) >= 4.5);
  assert.ok(contrastRatio(dark['--studio-ink-muted'], dark['--studio-elevated']) >= 4.5);
  assert.ok(contrastRatio(dark['--studio-selection'], dark['--studio-panel']) >= 4.5);
  assert.ok(contrastRatio(dark['--studio-selection'], dark['--studio-canvas']) >= 4.5);

  assert.ok(contrastRatio(light['--studio-ink'], light['--studio-canvas']) >= 4.5);
  assert.ok(contrastRatio(light['--studio-ink'], light['--studio-panel']) >= 4.5);
  assert.ok(contrastRatio(light['--studio-accent'], light['--studio-accent-ink']) >= 4.5);
});

test('viewport-hud-layout.css contains no legacy hardcoded dark surface hex values', () => {
  const layoutCss = readFileSync(resolve('src/ui/viewport-hud-layout.css'), 'utf8');
  assert.doesNotMatch(layoutCss, /#1d2129|#26282c|#1a1c20|#1d1f24/i);
});

test('no dark-mode *-accent token names are introduced beyond existing --studio-accent baseline', () => {
  const tokensCss = readFileSync(resolve('../../packages/barocss-studio-ui/src/tokens.css'), 'utf8');
  const darkBlock = tokensCss.match(/:root,\s*:root\[data-theme='dark'\]\s*\{([^}]+)\}/)?.[1] ?? '';
  const accentTokens = [...darkBlock.matchAll(/(--[a-z0-9-]*accent[a-z0-9-]*)\s*:/gi)].map((m) => m[1]);
  const allowed = new Set([
    '--studio-accent',
    '--studio-accent-hover',
    '--studio-accent-ink',
    '--studio-accent-soft',
    '--studio-accent-border',
    '--studio-accent-text',
    '--accent',
    '--accent-ink',
    '--accent-soft',
    '--accent-text',
  ]);
  for (const tok of accentTokens) {
    assert.ok(allowed.has(tok), `Unexpected dark-mode *-accent token name: ${tok}`);
  }
});
