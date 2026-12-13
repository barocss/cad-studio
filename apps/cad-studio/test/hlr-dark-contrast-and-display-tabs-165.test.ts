import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  HIDDEN_LINE_SHARE,
  PALETTE,
  contrastRatio,
  edgeColorForDisplayMode,
  isLineOnlyDisplayMode,
  usesHlrOcclusionFill,
} from '../src/viewport/displayPolicy';
import type { Vec3 } from '@barocss/cad-model/engine';

test('Dark mode HLR, hidden-lines-dashed, and wireframe edges achieve >= 7:1 contrast against fill & backdrop', () => {
  const dark = PALETTE.dark;
  for (const mode of ['hidden-lines-removed', 'hidden-lines-dashed', 'wireframe'] as const) {
    assert.equal(isLineOnlyDisplayMode(mode), true);
    const edge = edgeColorForDisplayMode(dark, mode, false);
    assert.deepEqual(edge, dark.lineModeEdge);
    assert.ok(contrastRatio(edge, dark.lineModeFill) >= 7.0, `Dark ${mode} edge vs HLR fill contrast must be >= 7:1`);
    assert.ok(contrastRatio(edge, dark.bgTop) >= 7.0, `Dark ${mode} edge vs bgTop contrast must be >= 7:1`);
    assert.ok(contrastRatio(edge, dark.bgBottom) >= 7.0, `Dark ${mode} edge vs bgBottom contrast must be >= 7:1`);
  }

  // Hidden dashed lines blended over HLR fill stay clearly readable muted slate
  const blendedHidden: Vec3 = [
    dark.lineModeEdge[0] * HIDDEN_LINE_SHARE + dark.lineModeFill[0] * (1 - HIDDEN_LINE_SHARE),
    dark.lineModeEdge[1] * HIDDEN_LINE_SHARE + dark.lineModeFill[1] * (1 - HIDDEN_LINE_SHARE),
    dark.lineModeEdge[2] * HIDDEN_LINE_SHARE + dark.lineModeFill[2] * (1 - HIDDEN_LINE_SHARE),
  ];
  assert.ok(contrastRatio(blendedHidden, dark.lineModeFill) >= 3.5, 'Dark hidden dashed lines must stay clearly readable');

  // Wireframe isolation context in shaded mode also uses bright lineModeEdge
  assert.deepEqual(edgeColorForDisplayMode(dark, 'shaded-with-edges', true), dark.lineModeEdge);
  // Shaded/MatCap/Technical modes keep crisp dark crease edges over lit surfaces
  assert.deepEqual(edgeColorForDisplayMode(dark, 'shaded-with-edges', false), dark.edge);
  assert.deepEqual(edgeColorForDisplayMode(dark, 'technical', false), dark.edge);
  assert.deepEqual(edgeColorForDisplayMode(dark, 'matcap-clay', false), dark.edge);
});

test('Light mode HLR/wireframe keeps crisp dark ink (>= 7:1) and occlusion fill is only active for HLR/dashed', () => {
  const light = PALETTE.light;
  for (const mode of ['hidden-lines-removed', 'hidden-lines-dashed', 'wireframe'] as const) {
    const edge = edgeColorForDisplayMode(light, mode, false);
    assert.deepEqual(edge, light.lineModeEdge);
    assert.ok(contrastRatio(edge, light.lineModeFill) >= 7.0, `Light ${mode} edge vs HLR fill contrast must be >= 7:1`);
    assert.ok(contrastRatio(edge, light.bgTop) >= 7.0, `Light ${mode} edge vs bgTop contrast must be >= 7:1`);
  }

  assert.equal(usesHlrOcclusionFill('hidden-lines-removed'), true);
  assert.equal(usesHlrOcclusionFill('hidden-lines-dashed'), true);
  assert.equal(usesHlrOcclusionFill('wireframe'), false);
  assert.equal(usesHlrOcclusionFill('shaded-with-edges'), false);
});

test('Display popover tabs use shadcn Button and flat non-wrapping CSS without native bevel borders', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
  const popoverBlock = css.slice(css.indexOf('.views.display.display-popover {'), css.indexOf('.display-section {'));
  assert.match(popoverBlock, /flex-wrap:\s*nowrap;/, 'display-popover must prevent column wrapping');
  assert.match(popoverBlock, /flex-shrink:\s*0;/, 'display-popover-tabs must not shrink or overlap content below');
  assert.match(popoverBlock, /appearance:\s*none;/, 'display-popover-tab must strip native browser appearance');
  assert.match(popoverBlock, /border:\s*0;/, 'display-popover-tab must have zero native beveled border');

  const tsx = readFileSync(resolve(process.cwd(), 'src/ui/ViewDisplayControls.tsx'), 'utf8');
  const tabSlice = tsx.slice(tsx.indexOf('display-popover-tabs'), tsx.indexOf('display-popover-body'));
  assert.equal(/<button\b/.test(tabSlice), false, 'display-popover-tabs should use shadcn <Button> instead of raw <button>');
  assert.match(tabSlice, /<Button[\s\S]*?role="tab"/, 'display-popover-tabs should render Button with role="tab"');
});
