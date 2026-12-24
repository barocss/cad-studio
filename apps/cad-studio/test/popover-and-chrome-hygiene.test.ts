import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sliderBoundsForParameter } from '../src/app/quickstartTemplates.ts';
import { shouldDismissPopover } from '../src/app/popoverBus.ts';
import { formatGridStepInUnit } from '../src/app/lengthUnitFormat.ts';

test('sliderBoundsForParameter aligns step and min cleanly for decimal values like bolt_radius=3.3 and HOLE_DIA=6.2', () => {
  for (const [name, value] of [['bolt_radius', 3.3], ['HOLE_DIA', 6.2], ['wall_thick', 2.4]] as const) {
    const b = sliderBoundsForParameter(name, value);
    assert.equal(b.step, 0.1, `${name}=${value} should use 0.1 step so range input never drifts`);
    assert.ok(value >= b.min && value <= b.max, `${name}=${value} must stay inside [${b.min}, ${b.max}]`);
    const stepsFromMin = (value - b.min) / b.step;
    assert.ok(
      Math.abs(stepsFromMin - Math.round(stepsFromMin)) < 1e-6,
      `${name}=${value} must land on exact step grid from min=${b.min} (got ${stepsFromMin})`,
    );
  }
});

test('Single-popover exclusivity dismisses every sibling popover except the active owner', () => {
  assert.equal(shouldDismissPopover('display', 'display'), false);
  assert.equal(shouldDismissPopover('variants', 'display'), true);
  assert.equal(shouldDismissPopover('checks', 'variants'), true);
  assert.equal(shouldDismissPopover('templates', 'export'), true);
  assert.equal(shouldDismissPopover('export', null), true);
});

test('Activating section view closes display/select/tools popovers and CSS lifts popovers above section-bar (#590)', () => {
  const vdcSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ViewDisplayControls.tsx'), 'utf8');
  const toggleIdx = vdcSrc.indexOf('const toggleSection =');
  assert.ok(toggleIdx >= 0);
  const toggleSlice = vdcSrc.slice(toggleIdx, toggleIdx + 500);
  assert.match(toggleSlice, /setDisplayOpen\(false\)/);
  assert.match(toggleSlice, /setSelectOpen\(false\)/);
  assert.match(toggleSlice, /setToolsOpen\(false\)/);

  const hudCss = readFileSync(resolve(import.meta.dirname, '../src/ui/viewport-hud-layout.css'), 'utf8');
  assert.match(hudCss, /\.corner-right:has\(\.section-bar\) \.previews/);
});

test('Unit toggle (mm->in) updates grid scale readout, measurement units, and Export menu clears top toolbar (#580)', () => {
  assert.equal(formatGridStepInUnit(10, 'mm'), '10 mm');
  assert.equal(formatGridStepInUnit(12.7, 'inch'), '0.5 in');

  const statusSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ViewportStatusBar.tsx'), 'utf8');
  assert.match(statusSrc, /data-viewport-grid-scale="true"/);
  assert.match(statusSrc, /CursorReadout sink=\{cursorSink\} units=\{doc\.drawing\?\.units\}/);

  const measureSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/MeasurementInspector.tsx'), 'utf8');
  assert.match(measureSrc, /units\?: 'mm' \| 'inch'/);
  assert.match(measureSrc, /const areaUnit = isInch \? 'in²' : 'mm²'/);

  const hudCss = readFileSync(resolve(import.meta.dirname, '../src/ui/viewport-hud-layout.css'), 'utf8');
  assert.match(hudCss, /\.topbar:has\(\.export-menu\)[\s\S]*?z-index: calc\(var\(--z-popover\) \+ 10\)/);
  assert.match(hudCss, /\.topbar \.export-menu[\s\S]*?top: calc\(100% \+ 6px\)/);
});
