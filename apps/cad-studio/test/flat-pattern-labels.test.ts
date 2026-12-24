import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { FlatPattern } from '@barocss/cad-sheet';
import { layoutFlatPatternLabels } from '../src/ui/flatPatternLabels';
import { expandFlatPatternForms } from '../src/sheet/expandFlatPatternForms';
import { FlatPatternDialog } from '../src/ui/FlatPatternDialog';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';

test('#2164 layoutFlatPatternLabels separates overlapping bend and form SVG labels while preserving clear ones', () => {
  const placed = layoutFlatPatternLabels([
    { id: 'bend-0', x: 30, y: 20, text: 'DOWN 90° R1.5', fontSize: 1.6 },
    { id: 'form-0', x: 31, y: 20.4, text: 'FORM UP · ROUNDED 26.5×15.5', fontSize: 1.5 },
    { id: 'bend-1', x: 30, y: 55, text: 'UP 90° R1.5', fontSize: 1.6 },
  ]);

  const b0 = placed.get('bend-0')!;
  const f0 = placed.get('form-0')!;
  const b1 = placed.get('bend-1')!;
  assert.equal(b0.y, 20);
  assert.ok(Math.abs(f0.y - b0.y) >= 2.0, `expected colliding form label to nudge away from bend label, got dy=${Math.abs(f0.y - b0.y)}`);
  assert.equal(b1.y, 55, 'non-colliding label must stay at its exact anchor Y');
});

test('#1336 FlatPatternDialog safely renders sheet bodies with 90° flange, 180° open hem, and >180° rolled hem without throwing', () => {
  const hemFlat: FlatPattern = {
    fixedFace: 'face-0',
    thickness: 1.5,
    kFactor: 0.5,
    box: { min: [0, 0], max: [39.63, 39.5] },
    loops: [
      {
        outer: true,
        segments: [
          { kind: 'line', a: [0, 0], b: [39.63, 0] },
          { kind: 'line', a: [39.63, 0], b: [39.63, 39.5] },
          { kind: 'line', a: [39.63, 39.5], b: [0, 39.5] },
          { kind: 'line', a: [0, 39.5], b: [0, 0] },
        ],
      },
    ],
    bends: [
      {
        name: 'bend-0',
        direction: 'up',
        angle: 90,
        radius: 1.5,
        kFactor: 0.5,
        centre: [[8.6, 0], [8.6, 39.5]],
      },
      {
        name: 'hem-1',
        direction: 'up',
        angle: 180,
        radius: 1.0,
        kFactor: 0.5,
        centre: [[28.6, 0], [28.6, 39.5]],
      },
      {
        name: 'rolled-2',
        direction: 'down',
        angle: 270,
        radius: 1.2,
        kFactor: 0.5,
        centre: [[35.0, 0], [35.0, 39.5]],
      },
    ],
  };

  const html = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      React.createElement(FlatPatternDialog, {
        flat: hemFlat,
        name: 'Part_Studio_19-Sheet',
        onClose: () => {},
      }),
    ),
  );
  assert.match(html, /role="dialog"/);
  assert.match(html, /flat-pattern-backdrop/);
  assert.match(html, /39\.63/);
  assert.match(html, /180°/);
  assert.match(html, /270°/);
  assert.doesNotMatch(html, /NaN|Infinity|-90°/);

  // #1350: FlatPatternDialog must portal above left/right panels with fixed viewport sizing so edges never clip.
  const dialogSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FlatPatternDialog.tsx'), 'utf8');
  assert.match(dialogSrc, /createPortal\(modal,\s*document\.body\)/);
  const stylesCss = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(stylesCss, /\.toast\.flat-pattern\s*\{[^}]*position:\s*fixed[^}]*100vw/);
});

test('#1397 layoutFlatPatternLabels offsets bend notes clear of inner Flat Cut cutout obstacle boxes', () => {
  const placed = layoutFlatPatternLabels(
    [
      { id: 'bend-0', x: 40, y: 25, text: 'UP 90° R1.5', fontSize: 1.6 },
      { id: 'bend-1', x: 40, y: 27, text: 'DOWN 90° R1.5', fontSize: 1.6 },
    ],
    [{ x0: 33, y0: 18, x1: 47, y1: 32 }],
  );
  const b0 = placed.get('bend-0')!;
  const b1 = placed.get('bend-1')!;
  // Label box sits slightly above anchor y (dy="-0.4em"), so y1 = y - fontSize * 1.28 * 0.15
  const topY = (y: number) => y - 1.6 * 1.28 * 1.15;
  const botY = (y: number) => y - 1.6 * 1.28 * 0.15;
  assert.ok(botY(b0.y) <= 18 || topY(b0.y) >= 32, `expected bend-0 label box [${topY(b0.y)}, ${botY(b0.y)}] to clear cutout [18, 32]`);
  assert.ok(botY(b1.y) <= 18 || topY(b1.y) >= 32, `expected bend-1 label box [${topY(b1.y)}, ${botY(b1.y)}] to clear cutout [18, 32]`);
  assert.ok(Math.abs(b0.y - b1.y) >= 2.0, `expected bend-0 and bend-1 not to overlap each other`);
});

test('#1407 expandFlatPatternForms expands multi-instance sheet-louver (count=2, spacing=9) into 2 distinct flat outlines and annotations', () => {
  const baseFlat: FlatPattern = {
    fixedFace: 'n1.top',
    thickness: 1.5,
    kFactor: 0.5,
    box: { min: [0, 0], max: [77.87, 40.73] },
    loops: [
      {
        outer: true,
        segments: [
          { kind: 'line', a: [0, 0], b: [77.87, 0] },
          { kind: 'line', a: [77.87, 0], b: [77.87, 40.73] },
          { kind: 'line', a: [77.87, 40.73], b: [0, 40.73] },
          { kind: 'line', a: [0, 40.73], b: [0, 0] },
        ],
      },
    ],
    bends: [],
    forms: [
      {
        id: 'n3',
        kind: 'louver',
        endCondition: 'lance',
        direction: 'up',
        width: 6,
        depth: 4,
        closed: false,
        centerline: [{ kind: 'line', a: [21, 20], b: [39, 20] }],
        outline: [[
          { kind: 'line', a: [21, 17], b: [39, 17] },
          { kind: 'line', a: [39, 17], b: [39, 23] },
          { kind: 'line', a: [39, 23], b: [21, 23] },
          { kind: 'line', a: [21, 23], b: [21, 17] },
        ]],
        labelAt: [30, 20],
      },
    ],
  };

  const nodes = [
    {
      id: 'n3',
      kind: 'sheet-louver',
      parent: { node: 'n2' },
      face: 'n2.top',
      center: [0, 0],
      length: 18,
      width: 6,
      height: 4,
      count: 2,
      spacing: 9,
      angle: 0,
      direction: 'up',
    },
  ] as unknown as Parameters<typeof expandFlatPatternForms>[1];

  const expanded = expandFlatPatternForms(baseFlat, nodes);
  assert.equal(expanded.forms?.length, 2, 'expected 2 louver form instances in flat pattern');
  assert.equal(expanded.forms?.[0].id, 'n3#1');
  assert.equal(expanded.forms?.[1].id, 'n3#2');
  assert.ok(
    Math.abs((expanded.forms?.[1].labelAt[1] ?? 0) - (expanded.forms?.[0].labelAt[1] ?? 0) - 9) < 1e-6,
    'expected louver instances to be separated by exact 9 mm pitch',
  );

  // Idempotency: running expandFlatPatternForms again must not double-expand.
  const again = expandFlatPatternForms(expanded, nodes);
  assert.equal(again.forms?.length, 2);

  // Rendered FlatPatternDialog displays both louver rows & SVG groups.
  const html = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      React.createElement(FlatPatternDialog, {
        flat: expanded,
        name: 'Part_29-Sheet',
        onClose: () => {},
      }),
    ),
  );
  assert.match(html, /data-form-row="n3#1"/);
  assert.match(html, /data-form-row="n3#2"/);
});
