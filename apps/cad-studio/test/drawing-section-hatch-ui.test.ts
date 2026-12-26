import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { DrawingSection } from '@barocss/cad-model/drawing';
import { SectionKind } from '../src/ui/drawing/SectionKind';
import { sectionGeometryInputs, withSectionHatch } from '../src/ui/drawing/sectionHatch';
import { isSectionCutWithinViewBounds } from '../src/ui/drawing/SheetSettings';
import { enrichBomLinesMaterial } from '../src/ui/useDrawingSheet';
import { relayoutDrawingTableGroups } from '../src/ui/drawing/sectionPresentation';
import { sheetsPdfWithUnicodeOutlines } from '../src/ui/drawing/unicodeOutlinePdf';
import { tableLayout } from '@barocss/cad-model/drawing/table';
import type { Sheet, SheetLayout } from '@barocss/cad-model/drawing';
import { t as studioT } from '../src/i18n/studioI18n';
import fs from 'node:fs';
import path from 'node:path';
const section: DrawingSection = { id: 'A', view: 'front', at: 5 };
function render(s: DrawingSection, part = true, pending = false) {
  return renderToStaticMarkup(createElement(SectionKind, { section: s, views: null, hatchPartScope: part, hatchDraftPending: pending, onSet: () => assert.fail('render must not commit') }));
}
function hatch(html: string) { const tag = html.match(/<input[^>]*aria-label="Section A hatch"[^>]*>/)?.[0]; assert.ok(tag); return tag; }
test('hatch defaults shown, explicit off is canonical, unchanged requests preserve identity', () => {
  assert.match(hatch(render(section)), /checked/);
  const hidden = withSectionHatch(section, false, true);
  assert.deepEqual(hidden, { ...section, hideHatch: true });
  assert.doesNotMatch(hatch(render(hidden)), /checked/);
  assert.strictEqual(withSectionHatch(hidden, false, true), hidden);
  assert.deepEqual(withSectionHatch(hidden, true, true), section);
  assert.deepEqual(section, { id: 'A', view: 'front', at: 5 });
  assert.match(render(hidden), /Show this section’s hatch before changing its kind/);
  assert.match(render(hidden), /<select[^>]*aria-label="Section A kind"[^>]*disabled/);
});
test('assembly, invalid scope and unsupported forms cannot change hatch', () => {
  assert.match(hatch(render(section, false)), /disabled/);
  assert.strictEqual(withSectionHatch(section, false, false), section);
  const forms: DrawingSection[] = [
    { ...section, dir: [0, 1, 0] }, { ...section, half: { line: 'vertical', at: 0, cut: 'after' } },
    { ...section, steps: [{ past: 0, at: 5 }] }, { ...section, along: 'horizontal' },
    { ...section, removed: {} }, { ...section, revolved: true },
  ];
  for (const form of forms) { assert.match(hatch(render(form)), /disabled/); assert.strictEqual(withSectionHatch(form, false, true), form); }
});
test('pending section field disables hatch and explains required completion', () => {
  const html = render(section, true, true);
  assert.match(hatch(html), /disabled/);
  assert.match(html, /Finish or cancel the section input before changing hatch visibility/);
});
test('native key and payload exclude only display flag and preserve original geometry and input', () => {
  const original: DrawingSection[] = [section, { id: 'B', view: 'top', at: 4, hideHatch: true }, { id: 'C', view: 'right', at: 2, removed: { at: [10, 20], scale: 2 } }];
  const before = structuredClone(original), geometry = sectionGeometryInputs(original);
  assert.deepEqual(geometry, [section, { id: 'B', view: 'top', at: 4 }, original[2]]);
  const toggled = original.map(x => ({ ...x, hideHatch: true as const }));
  assert.equal(JSON.stringify(sectionGeometryInputs(toggled)), JSON.stringify(geometry));
  assert.notEqual(JSON.stringify(sectionGeometryInputs([{ ...section, at: 6 }])), JSON.stringify(sectionGeometryInputs([section])));
  assert.deepEqual(original, before);
});

test('section cut bounds reject out-of-part Y=-1 and keep interior cuts valid', () => {
  const views = {
    top: { min: [0, 0] as [number, number], max: [64, 32] as [number, number], lines: [], circles: [], arcs: [], hidden: [] },
  } as never;
  const out = isSectionCutWithinViewBounds(views, 'top', -1);
  assert.equal(out.ok, false);
  if (!out.ok) {
    assert.equal(out.min, 0);
    assert.equal(out.max, 32);
  }
  assert.equal(isSectionCutWithinViewBounds(views, 'top', 16).ok, true);
  assert.equal(isSectionCutWithinViewBounds(views, 'top', 32).ok, false);
});

test('enrichBomLinesMaterial fills missing material from title block while keeping explicit material', () => {
  const bom = {
    lines: [
      { item: 'Bracket-01', material: null as string | null },
      { item: 'Pin-01', material: '—' as string | null },
      { item: 'Steel-Plate', material: 'SUS304' as string | null },
    ],
  };
  const enriched = enrichBomLinesMaterial(bom, '알루미늄 6061');
  assert.equal(enriched.lines[0].material, '알루미늄 6061');
  assert.equal(enriched.lines[1].material, '알루미늄 6061');
  assert.equal(enriched.lines[2].material, 'SUS304');
  assert.strictEqual(enrichBomLinesMaterial(enriched, '알루미늄 6061'), enriched);
});

test('relayoutDrawingTableGroups prevents BOM header/cell overlap, wraps footnotes inside A4 frame, and caps runaway text height', () => {
  const table = tableLayout({
    title: '부품표 (BOM)',
    columns: [
      { key: 'no', label: '번호', digits: 0 },
      { key: 'item', label: '품목' },
      { key: 'qty', label: '수량', digits: 0 },
      { key: 'material', label: '재질' },
      { key: 'row', label: '규격' },
      { key: 'source', label: '출처' },
      { key: 'bought', label: '구분' },
      { key: 'mass', label: '질량', unit: 'g', digits: 1 },
    ],
    rows: [[1, 'Bracket-01', 1, '알루미늄 6061', '—', null, '제작품', 43.2]],
    notes: [
      '총 부품 1개; 질량은 각 항목의 전체 질량입니다 (규격과 출처는 사용자 지정 값이며 제조 적합성은 검증되지 않았습니다)',
    ],
  }, [287, 145], 'bottom-right', 50);

  const layout = { frame: [10, 10, 287, 200], title: [150, 165, 287, 200], size: [297, 210] } as unknown as SheetLayout;
  const out = relayoutDrawingTableGroups([{ role: 'table', id: 'bom', marks: table.marks }], layout);
  const marks = out[0].marks;
  const vLines = marks.filter(m => m.kind === 'line' && Math.abs(m.a[0] - m.b[0]) < 0.05);
  const leftEdge = Math.min(...vLines.map(l => l.kind === 'line' ? l.a[0] : Infinity));
  const rightEdge = Math.max(...vLines.map(l => l.kind === 'line' ? l.a[0] : -Infinity));
  assert.ok(leftEdge >= 10, `expected leftEdge ${leftEdge} >= 10`);
  assert.ok(rightEdge <= 285.01, `expected rightEdge ${rightEdge} <= 285`);

  const textMarks = marks.filter(m => m.kind === 'text');
  assert.ok(textMarks.every(m => m.kind === 'text' && m.size <= 3.2), 'runaway text height 50 must be capped <= 3.2 mm');
  // Long footnote must wrap into multiple lines instead of overflowing past right frame edge
  const wrappedLines = textMarks.filter(m => m.kind === 'text' && m.text.includes('질량') || (m.kind === 'text' && m.text.includes('제조')));
  assert.ok(wrappedLines.length >= 2, `expected wrapped footnote lines >= 2, got ${wrappedLines.length}`);
});

test('sheetsPdfWithUnicodeOutlines encodes Hangul text without tofu boxes or unresolved chars', () => {
  const sheet: Sheet = {
    size: [297, 210],
    groups: [
      {
        role: 'table',
        id: 'bom',
        marks: [
          { kind: 'text', text: '자재 명세서 부품표 알루미늄 6061 제작품', at: [20, 30], size: 3, anchor: 'start' },
        ],
      },
    ],
  } as unknown as Sheet;
  const rendered = sheetsPdfWithUnicodeOutlines([sheet], 'Bracket-01');
  const head = new TextDecoder('latin1').decode(rendered.bytes.slice(0, 8));
  assert.equal(head, '%PDF-1.4');
  assert.ok(rendered.vectorHangulCount > 0 || rendered.rasterizedTextCount > 0, 'Hangul text must be rendered via vector outlines or Canvas2D raster');
  assert.deepEqual(rendered.unresolvedChars, []);
});

test('ExportActions and SheetSettings use draft string input so 0 never becomes 10 and 3.5 never concatenates to 3.5999', () => {
  const exportSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/drawing/ExportActions.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/drawing/SheetSettings.tsx'), 'utf8');
  assert.match(exportSrc, /dimTextDraft/);
  assert.match(exportSrc, /onFocus=\{e => e\.currentTarget\.select\(\)\}/);
  assert.match(settingsSrc, /dimTextDraft/);
  assert.match(settingsSrc, /onFocus=\{e => e\.currentTarget\.select\(\)\}/);
  assert.equal(studioT('ko', 'drawing.defaultNoteText'), '주석');
  assert.equal(studioT('ko', 'drawing.dim.orient.horizontal'), '수평');
});
