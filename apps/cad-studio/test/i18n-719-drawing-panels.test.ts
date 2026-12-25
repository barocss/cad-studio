import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  checkDrawingI18nParity,
  DRAWING_I18N_DICTIONARY,
  translateDrawing,
  translateDrawingTabLabel,
  translateDrawingViewLabel,
} from '../src/i18n/drawingPanelsI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { t as studioT } from '../src/i18n/studioI18n';
import { localizeSheetTabName } from '../src/ui/drawing/SheetSet';
import { localizeDrawingIssueMessage } from '../src/ui/drawing/IssuesList';
import { formatTreeFeatureLabel, translateNodeChoiceLabel, translateNodeFieldLabel } from '../src/i18n/fieldsRibbonI18n';
import { localizeDrawingSheetGroups } from '../src/ui/drawing/sectionPresentation';
import { DrawingAiCopilotBarView } from '../src/ui/drawing/DrawingAiCopilotBar';
import { ProductionSheetControls } from '../src/ui/drawing/ProductionSheetControls';
import { DEFAULT_PROJECTION_EXPORT_CONFIG } from '../src/ui/drawing/projectionSheetBridge';
import type { Sheet } from '@barocss/cad-model/drawing';

describe('Issue #719 Comment 1: Drawing panel companion files i18n', () => {
  it('maintains 1:1 EN/KO parity in drawingPanelsI18n', () => {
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

  it('wires drawingPanelsI18n into drawing panel files without inline locale checks', () => {
    const inlineKoCheck = new RegExp("locale\\s*===\\s*'ko'");
    const files = [
      '../src/i18n/drawingPanelsI18n.ts',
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

  it('#1608: localizes Sheet 1 tab, steps diagnostic, title block & view captions, ISO 128 hatch options, and AI bar aria-labels in KO', () => {
    const koT = (key: Parameters<typeof studioT>[1], params?: Record<string, string | number>) => studioT('ko', key, params);
    const enT = (key: Parameters<typeof studioT>[1], params?: Record<string, string | number>) => studioT('en', key, params);

    assert.equal(localizeSheetTabName('Sheet 1', koT), '시트 1');
    assert.equal(localizeSheetTabName('Sheet 2', koT), '시트 2');
    assert.equal(localizeSheetTabName('Sheet 1', enT), 'Sheet 1');

    const stepMsg = localizeDrawingIssueMessage("2 steps are not located (an inner edge's position is missing).", koT);
    assert.match(stepMsg, /단차 2곳/);

    const sampleGroups = [
      {
        role: 'title',
        marks: [
          { kind: 'text', at: [0, 0], text: 'TITLE', size: 1.8, anchor: 'start' },
          { kind: 'text', at: [0, 0], text: 'SCALE', size: 1.8, anchor: 'start' },
          { kind: 'text', at: [0, 0], text: 'UNITS', size: 1.8, anchor: 'start' },
          { kind: 'text', at: [0, 0], text: 'DATE', size: 1.8, anchor: 'start' },
          { kind: 'text', at: [0, 0], text: 'REV', size: 1.8, anchor: 'start' },
          { kind: 'text', at: [0, 0], text: 'SHEET', size: 1.8, anchor: 'start' },
          { kind: 'text', at: [0, 0], text: 'THIRD ANGLE', size: 1.8, anchor: 'start' },
        ],
      },
      {
        role: 'view',
        marks: [
          { kind: 'text', at: [0, 0], text: 'TOP', size: 3.5, anchor: 'middle' },
          { kind: 'text', at: [0, 0], text: 'FRONT', size: 3.5, anchor: 'middle' },
          { kind: 'text', at: [0, 0], text: 'RIGHT', size: 3.5, anchor: 'middle' },
          { kind: 'text', at: [0, 0], text: 'ISOMETRIC', size: 3.5, anchor: 'middle' },
          { kind: 'text', at: [0, 0], text: 'SECTION A–A', size: 3.5, anchor: 'middle' },
          { kind: 'text', at: [0, 0], text: 'DETAIL B (2:1)', size: 3.5, anchor: 'middle' },
        ],
      },
    ] as unknown as Sheet['groups'];

    const koGroups = localizeDrawingSheetGroups(sampleGroups, koT);
    const titleTexts = koGroups[0]!.marks.map(m => (m.kind === 'text' ? m.text : ''));
    assert.deepEqual(titleTexts, ['제목', '축척', '단위', '작성일', '개정', '시트', '제3각법']);
    const captionTexts = koGroups[1]!.marks.map(m => (m.kind === 'text' ? m.text : ''));
    assert.deepEqual(captionTexts, ['평면도', '정면도', '우측면도', '등각투상도', '단면도 A–A', '상세도 B (2:1)']);

    const aiBarHtml = renderToStaticMarkup(
      createElement(DrawingAiCopilotBarView, {
        context: { sheetName: 'Sheet 1', dimensionCount: 4, issueCodes: ['OVERLAP'] },
        canAutoDimension: true,
        canFixIssues: true,
        issueCount: 4,
        onAutoDimension: () => {},
        onFixIssues: () => {},
        onAskDrawingAi: () => {},
        t: koT,
      }),
    );
    assert.doesNotMatch(aiBarHtml, /aria-label="Auto-Dim"/);
    assert.doesNotMatch(aiBarHtml, /aria-label="Fix 4/);
    assert.doesNotMatch(aiBarHtml, /aria-label="AI GD&amp;T &amp; Review"/);

    const prodHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ProductionSheetControls, {
          views: null,
          config: DEFAULT_PROJECTION_EXPORT_CONFIG,
          onChange: () => {},
        }),
      ),
    );
    assert.match(prodHtml, /강철 \(ISO 128 · 45°\)/);
    assert.match(prodHtml, /알루미늄 \(이중 45°\)/);
    assert.match(prodHtml, /플라스틱 \(교차 45°\/-45°\)/);
    assert.match(prodHtml, /황동 \(실선\/파선 교대\)/);
  });

  it('#1546: localizes pushed view-name drawing issue and all 5 sheet forming panels + timeline headers in KO', () => {
    const koT = (key: Parameters<typeof studioT>[1], params?: Record<string, string | number>) => studioT('ko', key, params);

    const pushedMsg = localizeDrawingIssueMessage(
      "The top view's name lies over lines of the drawing: the dimensions under its view push it there (a larger sheet or a smaller scale gives room).",
      koT,
    );
    assert.match(pushedMsg, /평면도 이름/);
    assert.match(pushedMsg, /도면 선 위에 겹쳐 있습니다/);
    assert.doesNotMatch(pushedMsg, /The top view/);

    const overallMsg = localizeDrawingIssueMessage("The part's overall height, depth are not given.", koT);
    assert.match(overallMsg, /높이/);
    assert.match(overallMsg, /깊이/);

    const stepsMsg = localizeDrawingIssueMessage("4 steps are not located (an inner edge's position is missing).", koT);
    assert.match(stepsMsg, /단차 4곳/);

    // Forming 5 panels field & choice KO localization
    assert.equal(translateNodeFieldLabel('ko', 'Hem type'), '헴 유형');
    assert.equal(translateNodeFieldLabel('ko', 'Step offset'), '단차 오프셋');
    assert.equal(translateNodeFieldLabel('ko', 'Return length'), '복귀 길이');
    assert.equal(translateNodeFieldLabel('ko', 'Leg 1 length'), '다리 1 길이');
    assert.equal(translateNodeFieldLabel('ko', 'Leg 2 length'), '다리 2 길이');
    assert.equal(translateNodeFieldLabel('ko', 'Offset along bend'), '굽힘선 방향 오프셋');
    assert.equal(translateNodeFieldLabel('ko', 'Fillet radius'), '필렛 반지름');
    assert.equal(translateNodeFieldLabel('ko', 'End condition'), '끝단 형태');
    assert.equal(translateNodeFieldLabel('ko', 'Inner diameter'), '내경');
    assert.equal(translateNodeFieldLabel('ko', 'Collar height'), '칼라 높이');
    assert.equal(translateNodeFieldLabel('ko', 'Root flare'), '루트 플레어');
    assert.equal(translateNodeChoiceLabel('ko', 'Stamped (hollow back)'), '스탬핑 (중공 후면)');
    assert.equal(translateNodeChoiceLabel('ko', 'Rounded'), '둥글게');

    // Timeline / tree headers KO localization
    assert.equal(formatTreeFeatureLabel('Convert to Sheet · R2', 'ko'), '판금 변환 · R2');
    assert.equal(formatTreeFeatureLabel('BEND GUSSET', 'ko'), '거셋');
    assert.equal(formatTreeFeatureLabel('EXTRUDED HOLE', 'ko'), '버링');
    assert.equal(formatTreeFeatureLabel('Lofted Flange T2 · Bent', 'ko'), '로프트 플랜지 T2 · 절곡');
  });
});
