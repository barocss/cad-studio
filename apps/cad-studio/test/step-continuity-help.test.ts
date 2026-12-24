import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { continuityRecovery } from '../src/ui/continuityRecovery';
import { StepExportPanel } from '../src/files/StepExportPanel';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { PrintPanel } from '../src/viewport/PrintPanel';
import type { ModelExportController } from '../src/files/useModelExports';
test('STEP ready panel explains inspection without duplicating native history loss', () => {
 const controller = { stepPreview: { name: 'part', meshes: 'auto', hasMeshes: false, stage: 'ready', profile: 'STEP AP214', losses: ['Native feature history is not included; STEP contains the resulting geometry.'] } } as unknown as ModelExportController;
 const html = renderToStaticMarkup(createElement(StepExportPanel, { controller }));
 assert.equal((html.match(/history/g) ?? []).length, 1); assert.match(html, /original .bcad/); assert.match(html, /does not by itself mean the geometry changed/);
 controller.stepPreview!.stage = 'preparing'; assert.doesNotMatch(renderToStaticMarkup(createElement(StepExportPanel, { controller })), /STEP continuity inspection/);
});
test('only missing-pcurve refusals suggest conditional STEP recovery', () => {
 assert.match(continuityRecovery('missing-pcurve'), /If this model came from STEP/);
 for (const reason of ['edge-not-found', 'invalid-incidence', 'same-face-seam', 'faceted-geometry', 'binding-mismatch', 'derivative-unavailable'] as const) assert.equal(continuityRecovery(reason), 'This edge cannot be measured. Select another native edge.');
});

test('#1417: StepExportPanel renders non-truncated profile subtitle + KO loss note, and PrintPanel renders full KO DFM report', () => {
 const controller = {
  stepPreview: {
   name: 'housing',
   meshes: 'auto',
   rootScope: 'all',
   hasMeshes: false,
   stage: 'ready',
   profile: 'STEP AP242 · B-Rep/메시 혼합 형상 · mm',
   losses: ['Native feature history is not included; STEP contains the resulting geometry.'],
  },
 } as unknown as ModelExportController;
 const stepKoHtml = renderToStaticMarkup(
  createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(StepExportPanel, { controller })),
 );
 assert.match(stepKoHtml, /data-step-profile-subtitle="true"/);
 assert.match(stepKoHtml, /STEP AP242 · B-Rep\/메시 혼합 형상 · mm/);
 assert.doesNotMatch(stepKoHtml, /Native feature history is not included/);
 assert.match(stepKoHtml, /네이티브 피처 히스토리는 포함되지 않으며/);

 const printKoHtml = renderToStaticMarkup(
  createElement(
   StudioLocaleProvider,
   { initialLocale: 'ko' },
   createElement(PrintPanel, {
    options: { layer: 99, printed: true, supports: true },
    onOptions() {},
    onDirection() {},
    state: {
     stage: 'ready',
     count: 100,
     display: {
      top: 20,
      layer: { k: 99, z: 19.9, contours: [] },
      summary: {
       count: 100,
       layerHeight: { value: 0.2 },
       supportColumns: new Array(96),
       supportVolume: 120.138,
       modelToBed: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      },
     },
    } as unknown as Parameters<typeof PrintPanel>[0]['state'],
    placement: {
     validity: 'valid',
     bedFitStatus: 'fits',
     bedFitMessage: 'All 4 bodies fit',
     scopeSummary: '4 of 4 bodies checked',
     scopeBodies: [],
    } as unknown as Parameters<typeof PrintPanel>[0]['placement'],
   }),
  ),
 );
 assert.match(printKoHtml, /베드 Z 19\.900 mm · 닫힌 윤곽 0개/);
 assert.match(printKoHtml, /전체 4개 바디가 프린터 베드에 적합합니다/);
 assert.match(printKoHtml, /서포트 기둥 96개/);
 assert.match(printKoHtml, /생산 가공 금지/);
 assert.match(printKoHtml, /시각화 메시 추정치/);
 assert.match(printKoHtml, /윤곽/);
 assert.match(printKoHtml, /오버행/);
 assert.match(printKoHtml, /서포트/);
 assert.doesNotMatch(printKoHtml, /NOT FOR PRODUCTION/);
 assert.doesNotMatch(printKoHtml, /All 4 bodies fit/);
});
