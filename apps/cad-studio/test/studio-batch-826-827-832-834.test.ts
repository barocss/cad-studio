import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.browser';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import { translateStudioCompanion } from '../src/i18n/interferenceI18n';
import { isTransientInfoNotice, StudioNoticeStack } from '../src/ui/StudioNoticeStack';
import { InterferenceInspector } from '../src/ui/MeasurementInspector';
import { resolveBomDisplayItemName } from '../src/ui/BomPanel';

describe('Studio batch #826, #827, #832, #834 regressions', () => {
  describe('#832 Recovery dialog offers Later/Close without discarding and allows reopening', () => {
    it('renders Later and close buttons in recovery dialog and reopen pill when deferred', () => {
      const recovery = { savedAt: Date.UTC(2026, 11, 17, 14, 0, 0), fileName: 'Bracket-01', kind: 'unsaved' as const };
      const openHtml = renderToStaticMarkup(
        React.createElement(
          StudioNoticeStack,
          {
            recovery,
            notice: null,
            restoreRecovery: () => {},
            discardRecovery: () => {},
            children: null,
          },
        ),
      );
      assert.ok(openHtml.includes('data-recovery-later="true"'), 'Recovery dialog should include Later button');
      assert.ok(openHtml.includes('data-recovery-close="true"'), 'Recovery dialog should include Close icon button');
      assert.equal(translateStudioCompanion('ko', 'recovery.later'), '나중에');

      const deferredHtml = renderToStaticMarkup(
        React.createElement(
          StudioNoticeStack,
          {
            recovery,
            initialRecoveryDeferred: true,
            notice: null,
            restoreRecovery: () => {},
            discardRecovery: () => {},
            children: null,
          },
        ),
      );
      assert.ok(deferredHtml.includes('data-recovery-reopen="true"'), 'Deferred recovery should render reopen pill');
      assert.ok(!deferredHtml.includes('role="dialog"'), 'Deferred recovery should hide blocking dialog');
      assert.ok(deferredHtml.includes('Bracket-01'));
      assert.equal(
        translateStudioCompanion('ko', 'recovery.reopenBanner', { fileName: 'Bracket-01' }),
        '복구 가능: Bracket-01',
      );
    });
  });

  describe('#827 Mate guidance toast is transient and clears on outside interaction', () => {
    it('marks plain informational notices as transient while keeping actionable/detail notices sticky', () => {
      const mateHint = { title: 'Place a part first to add a mate', hint: 'Use Insert Part first.', detail: '' };
      assert.equal(isTransientInfoNotice(mateHint, { showConvertMeshCta: false, safeDetail: '' }), true);
      assert.equal(isTransientInfoNotice(mateHint, { showConvertMeshCta: false, safeDetail: 'stack' }), false);
      assert.equal(
        isTransientInfoNotice(
          { ...mateHint, action: { label: 'Open', run: () => {} } },
          { showConvertMeshCta: false, safeDetail: '' },
        ),
        false,
      );

      const html = renderToStaticMarkup(
        React.createElement(
          StudioNoticeStack,
          {
            recovery: null,
            notice: mateHint,
            restoreRecovery: () => {},
            discardRecovery: () => {},
            dismissNotice: () => {},
            children: null,
          },
        ),
      );
      assert.ok(html.includes('data-transient-notice="true"'));
    });
  });

  describe('#834 Interference panel localization & QRD Skyline duplicate BOM disambiguation', () => {
    it('wires InterferenceInspector strings through companion i18n helper for EN and KO', () => {
      const html = renderToStaticMarkup(
        React.createElement(InterferenceInspector, {
          doc: { nodes: [] } as unknown as StudioDoc,
          bodies: [],
          clashes: { scope: 'all', checked: [], pairs: 0, clashes: [], failures: [] },
          setClashes: () => {},
          setSelection: () => {},
        }),
      );
      assert.ok(html.includes('INTERFERENCE'));
      assert.ok(html.includes('No bodies overlap.'));
      assert.equal(translateStudioCompanion('ko', 'interference.title'), '간섭 검사');
      assert.equal(translateStudioCompanion('ko', 'interference.noOverlap'), '겹치는 바디가 없습니다.');
      assert.equal(
        translateStudioCompanion('ko', 'interference.scopeAll', { bodies: 54, pairs: 1431 }),
        '전체 기준 바디 · 바디 54개 · 쌍 1431개',
      );
    });

    it('disambiguates repeated Base feature BOM rows into distinct indexed labels', () => {
      const doc = { nodes: [] } as unknown as StudioDoc;
      const first = resolveBomDisplayItemName(
        { item: '기본 피처', parts: ['b1'] },
        { doc, docName: 'QRD Skyline', basePartLabel: '기준 파트', duplicateIndex: 0, duplicateTotal: 54 },
      );
      const second = resolveBomDisplayItemName(
        { item: '기본 피처', parts: ['b2'] },
        { doc, docName: 'QRD Skyline', basePartLabel: '기준 파트', duplicateIndex: 1, duplicateTotal: 54 },
      );
      assert.equal(first.label, '기본 피처 #1');
      assert.equal(second.label, '기본 피처 #2');
      assert.notEqual(first.label, second.label);
    });
  });

  describe('#826 Assembly BOM resolves real library part names instead of Untitled #n', () => {
    it('resolves library part display names from instance and library metadata', () => {
      const doc = {
        nodes: [],
        instances: [
          { id: 'inst-1', name: 'Angle bracket 20', part: 'angle-bracket-20' },
          { id: 'inst-2', part: 'slot-nut-m5' },
        ],
        libraries: {
          fasteners: {
            parts: {
              'slot-nut-m5': { name: 'Slot nut M5' },
            },
          },
        },
      } as unknown as StudioDoc;

      const bracket = resolveBomDisplayItemName(
        { item: 'Untitled #1', parts: ['inst-1'] },
        { doc, docName: 'Untitled', basePartLabel: 'Base part' },
      );
      const nut = resolveBomDisplayItemName(
        { item: 'Untitled #2', parts: ['inst-2'] },
        { doc, docName: 'Untitled', basePartLabel: 'Base part' },
      );
      const unnamed = resolveBomDisplayItemName(
        { item: 'Untitled #3', parts: ['inst-3'] },
        { doc, docName: 'Untitled', basePartLabel: 'Base part' },
      );

      assert.equal(bracket.label, 'Angle bracket 20');
      assert.equal(bracket.isUnnamedFallback, false);
      assert.equal(nut.label, 'Slot nut M5');
      assert.equal(nut.isUnnamedFallback, false);
      assert.equal(unnamed.label, 'Untitled #3');
      assert.equal(unnamed.isUnnamedFallback, true);
    });
  });
});
