import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.browser';
import {
  buildProjectionTitleBlock,
  DEFAULT_PROJECTION_EXPORT_CONFIG,
  formatLocalIsoDate,
  resolveProductionSheetDate,
} from '../src/ui/drawing/projectionSheetBridge';
import { ProductionSheetControls } from '../src/ui/drawing/ProductionSheetControls';
import { detailMissingMessage } from '../src/ui/drawing/DetailsList';
import {
  datumTargetTagSet,
  holeTableDatumTagCollisions,
  nextNonCollidingHoleTableTag,
} from '../src/ui/drawing/datumTargetIdentity';

describe('Drawing batch regressions (#854, #855, #856)', () => {
  it('#854: detailMissingMessage explains room exhaustion with concrete recovery steps', () => {
    const withManualAt = detailMissingMessage({ view: 'front', at: [120, 80] }, { why: 'room' });
    assert.match(withManualAt, /No free room on the sheet/i);
    assert.match(withManualAt, /1:1/);
    assert.match(withManualAt, /larger sheet/i);
    assert.match(withManualAt, /Auto-place/);

    const withoutManualAt = detailMissingMessage({ view: 'front' }, { why: 'room' });
    assert.match(withoutManualAt, /No free room on the sheet/i);
    assert.match(withoutManualAt, /larger sheet/i);
    assert.doesNotMatch(withoutManualAt, /Auto-place/);

    assert.match(
      detailMissingMessage({ view: 'section:A' }, { why: 'parent' }),
      /section A–A is not on the sheet/,
    );
    assert.equal(
      detailMissingMessage({ view: 'front' }, { why: 'empty' }),
      'Its circle holds no line of the part.',
    );
  });

  it('#855: title block falls back to BOM partNumber/material and normalizes UTC today to local date', () => {
    const baseSettings = {
      views: ['front', 'top', 'right'] as const,
      hidden: true,
      projection: 'third' as const,
      units: 'mm' as const,
      dimensions: [],
      titleBlock: { number: '', material: '', drawnBy: '', organization: '' },
    };
    const tb = buildProjectionTitleBlock(baseSettings as never, {
      title: 'Bracket-01',
      date: '2026-12-18',
      bom: [{
        item: '1',
        itemNumber: '1',
        partNumber: 'PART-01',
        description: 'Bracket-01',
        name: 'Bracket-01',
        material: 'Aluminum 6061',
        quantity: 1,
      }],
    });
    assert.equal(tb.partNumber, 'PART-01');
    assert.equal(tb.material, 'Aluminum 6061');
    assert.equal(tb.date, '2026-12-18');

    const explicitTb = buildProjectionTitleBlock({
      ...baseSettings,
      titleBlock: { number: 'CUSTOM-9', material: 'Steel 304', drawnBy: '', organization: '' },
    } as never, {
      title: 'Bracket-01',
      date: '2026-12-18',
      bom: [{
        item: '1',
        itemNumber: '1',
        partNumber: 'PART-01',
        description: 'Bracket-01',
        name: 'Bracket-01',
        material: 'Aluminum 6061',
        quantity: 1,
      }],
    });
    assert.equal(explicitTb.partNumber, 'CUSTOM-9');
    assert.equal(explicitTb.material, 'Steel 304');

    const sampleLocal = new Date(2026, 11, 18, 0, 15, 0);
    const localStr = formatLocalIsoDate(sampleLocal);
    assert.equal(localStr, '2026-12-18');
    assert.equal(resolveProductionSheetDate('', sampleLocal), localStr);
    assert.equal(resolveProductionSheetDate('2026-01-05', sampleLocal), '2026-01-05');
    assert.equal(resolveProductionSheetDate(sampleLocal.toISOString().slice(0, 10), sampleLocal), localStr);
  });

  it('#855: ProductionSheetControls surfaces mode notice and Standard Sheet return action when active', () => {
    const html = renderToStaticMarkup(
      createElement(ProductionSheetControls, {
        views: null,
        config: {
          ...DEFAULT_PROJECTION_EXPORT_CONFIG,
          bom: { ...DEFAULT_PROJECTION_EXPORT_CONFIG.bom, enabled: true },
        },
        onChange: () => {},
      }),
    );
    assert.match(html, /data-prod-mode-notice="true"/);
    assert.match(html, /data-prod-return-standard="true"/);
    assert.match(html, /Standard Sheet/);
  });

  it('#856: hole table tags detect and avoid collisions with datum target identities', () => {
    const targets = [{ letter: 'A', number: 1 }, { letter: 'A', number: 2 }];
    assert.deepEqual([...datumTargetTagSet(targets)], ['A1', 'A2']);
    assert.deepEqual(holeTableDatumTagCollisions(['A1', 'B1', 'a2'], targets), ['A1', 'a2']);
    assert.deepEqual(holeTableDatumTagCollisions(['H1', 'H2'], targets), []);
    assert.equal(nextNonCollidingHoleTableTag(['A1'], targets), 'H1');
    assert.equal(nextNonCollidingHoleTableTag(['H1'], targets), 'H2');
    assert.equal(nextNonCollidingHoleTableTag(['A1'], []), 'A2');
  });
});
