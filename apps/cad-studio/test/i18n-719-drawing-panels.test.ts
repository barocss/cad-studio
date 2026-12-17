import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  checkDrawingI18nParity,
  DRAWING_I18N_DICTIONARY,
  translateDrawing,
  translateDrawingTabLabel,
  translateDrawingViewLabel,
} from '../src/i18n/issue719DrawingI18n';

describe('Issue #719 Comment 1: Drawing panel companion files i18n', () => {
  it('maintains 1:1 EN/KO parity in issue719DrawingI18n', () => {
    const report = checkDrawingI18nParity();
    assert.equal(report.ok, true, JSON.stringify(report));
    for (const key of Object.keys(DRAWING_I18N_DICTIONARY.en) as Array<keyof typeof DRAWING_I18N_DICTIONARY.en>) {
      assert.ok(DRAWING_I18N_DICTIONARY.ko[key].trim().length > 0, `Empty KO for ${key}`);
    }
  });

  it('translates Sheet/Inspect/Checks/Export tabs, Trimetric view, Centre lines, Bend table, and Title block', () => {
    assert.equal(translateDrawingTabLabel('ko', 'sheet'), '시트');
    assert.equal(translateDrawingTabLabel('ko', 'inspect'), '검사');
    assert.equal(translateDrawingTabLabel('ko', 'checks'), '점검');
    assert.equal(translateDrawingTabLabel('ko', 'export'), '내보내기');
    assert.equal(translateDrawingViewLabel('ko', 'trimetric'), '부등각 투영도');
    assert.equal(translateDrawing('ko', 'sheet.centreLines'), '중심선');
    assert.equal(translateDrawing('ko', 'sheet.bendTable'), '굽힘 표');
    assert.equal(translateDrawing('ko', 'meta.titleBlock'), '표제란');
    assert.equal(translateDrawing('ko', 'export.exportedNotice', { label: 'PDF' }), 'PDF 내보내기 완료');
    assert.equal(translateDrawingTabLabel('en', 'sheet'), 'Sheet');
  });

  it('wires issue719DrawingI18n into drawing panel files without inline locale checks', () => {
    const inlineKoCheck = new RegExp("locale\\s*===\\s*'ko'");
    const files = [
      '../src/i18n/issue719DrawingI18n.ts',
      '../src/ui/drawing/DrawingInspectorTabs.tsx',
      '../src/ui/drawing/DrawingMetadata.tsx',
      '../src/ui/drawing/SheetSettings.tsx',
      '../src/ui/drawing/ExportActions.tsx',
    ];
    for (const rel of files) {
      const content = readFileSync(resolve(import.meta.dirname, rel), 'utf8');
      assert.doesNotMatch(content, inlineKoCheck, `Unexpected inline locale check in ${rel}`);
    }
    const tabs = readFileSync(resolve(import.meta.dirname, '../src/ui/drawing/DrawingInspectorTabs.tsx'), 'utf8');
    const sheet = readFileSync(resolve(import.meta.dirname, '../src/ui/drawing/SheetSettings.tsx'), 'utf8');
    const meta = readFileSync(resolve(import.meta.dirname, '../src/ui/drawing/DrawingMetadata.tsx'), 'utf8');
    const exp = readFileSync(resolve(import.meta.dirname, '../src/ui/drawing/ExportActions.tsx'), 'utf8');
    assert.match(tabs, /translateDrawingTabLabel\(locale, tab\.id\)/);
    assert.match(sheet, /translateDrawingViewLabel\(locale, v\)/);
    assert.match(sheet, /translateDrawing\(locale, 'sheet\.centreLines'\)/);
    assert.match(sheet, /translateDrawing\(locale, 'sheet\.bendTable'\)/);
    assert.match(meta, /translateDrawing\(locale, 'meta\.titleBlock'\)/);
    assert.match(exp, /translateDrawing\(locale, 'export\.heading'\)/);
  });
});
