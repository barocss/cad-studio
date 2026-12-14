/**
 * Regression tests for #239 — Quick Extrude Depth Input Draft State:
 * - Allows clearing via Backspace ("") and typing intermediate sub-1mm decimal prefixes ("0", "0.", ".")
 *   without snapping back to the previous depth.
 * - Live-commits finite values >= 0.1 mm (e.g. "0.5", ".25", "12.5") immediately.
 * - Normalizes cleanly on blur / Enter: clamps positive < 0.1 mm up to 0.1 mm, restores fallback on empty/invalid/<=0.
 * - Confirms CanvasVectorNetworkOverlay uses decoupled `extrudeDepthDraft` with `type="text" inputMode="decimal"`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatExtrudeDepthMm,
  normalizeExtrudeDepthDraft,
  parseLiveExtrudeDepthDraft,
} from '../src/sketch/sketchRegionShade';

test('#239 parseLiveExtrudeDepthDraft allows intermediate Backspace / sub-1mm typing and live-commits >= 0.1 mm', () => {
  // Intermediate typing sequence: "10" -> "1" -> "" -> "0" -> "0." -> "0.5"
  assert.equal(parseLiveExtrudeDepthDraft('10'), 10);
  assert.equal(parseLiveExtrudeDepthDraft('1'), 1);
  assert.equal(parseLiveExtrudeDepthDraft(''), null);
  assert.equal(parseLiveExtrudeDepthDraft('   '), null);
  assert.equal(parseLiveExtrudeDepthDraft('0'), null);
  assert.equal(parseLiveExtrudeDepthDraft('0.'), null);
  assert.equal(parseLiveExtrudeDepthDraft('.'), null);
  assert.equal(parseLiveExtrudeDepthDraft('0.05'), null);
  assert.equal(parseLiveExtrudeDepthDraft('-5'), null);
  assert.equal(parseLiveExtrudeDepthDraft('abc'), null);

  // Valid >= 0.1 mm drafts commit immediately
  assert.equal(parseLiveExtrudeDepthDraft('0.1'), 0.1);
  assert.equal(parseLiveExtrudeDepthDraft('0.5'), 0.5);
  assert.equal(parseLiveExtrudeDepthDraft('.5'), 0.5);
  assert.equal(parseLiveExtrudeDepthDraft('0.25'), 0.25);
  assert.equal(parseLiveExtrudeDepthDraft('25.4'), 25.4);
});

test('#239 normalizeExtrudeDepthDraft clamps positive < 0.1 mm and restores fallback on empty/invalid/zero', () => {
  assert.deepEqual(normalizeExtrudeDepthDraft('0.5', 12), { depthMm: 0.5, formatted: '0.5' });
  assert.deepEqual(normalizeExtrudeDepthDraft('.5', 12), { depthMm: 0.5, formatted: '0.5' });
  assert.deepEqual(normalizeExtrudeDepthDraft('0.50', 12), { depthMm: 0.5, formatted: '0.5' });
  assert.deepEqual(normalizeExtrudeDepthDraft('0.02', 12), { depthMm: 0.1, formatted: '0.1' });
  assert.deepEqual(normalizeExtrudeDepthDraft('', 12), { depthMm: 12, formatted: '12' });
  assert.deepEqual(normalizeExtrudeDepthDraft('0', 12), { depthMm: 12, formatted: '12' });
  assert.deepEqual(normalizeExtrudeDepthDraft('0.', 12), { depthMm: 12, formatted: '12' });
  assert.deepEqual(normalizeExtrudeDepthDraft('-3', 12), { depthMm: 12, formatted: '12' });
  assert.deepEqual(normalizeExtrudeDepthDraft('foo', 8.5), { depthMm: 8.5, formatted: '8.5' });
  assert.equal(formatExtrudeDepthMm(0.5), '0.5');
  assert.equal(formatExtrudeDepthMm(12), '12');
});

test('#239 CanvasVectorNetworkOverlay binds Quick Extrude depth input to decoupled extrudeDepthDraft with decimal text mode', () => {
  const src = readFileSync(resolve('src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(src, /const \[extrudeDepthDraft, setExtrudeDepthDraft\] = useState<string>/);
  assert.match(src, /inputMode="decimal"/);
  assert.match(src, /value=\{extrudeDepthDraft\}/);
  assert.match(src, /parseLiveExtrudeDepthDraft\(raw\)/);
  assert.match(src, /normalizeExtrudeDepthDraft\(extrudeDepthDraft/);
});
