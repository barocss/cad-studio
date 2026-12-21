import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Move/Rotate/Scale gizmo arrows are never translated by bottom-left axis-triad CSS selectors', () => {
  const cssPath = path.resolve(process.cwd(), 'src/ui/viewport-hud-layout.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.equal(
    /:has\(\s*>\s*line\[stroke=['"]#(?:e5534b|57b26b|4f8ff7)['"]\]/i.test(css),
    false,
    'viewport-hud-layout.css must target g.vp-axis-triad explicitly, never g:has(> line[stroke=...]) which shifts 3D Move gizmo arrows off their origin and breaks hover hit-testing',
  );
  assert.match(css, /\.vp-axis-triad\s*\{/, 'bottom-left axis triad rule should still target .vp-axis-triad');
});
