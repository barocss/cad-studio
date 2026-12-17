import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';
import {
  addParameters,
  setDrivenDimension,
  setParameterExpression,
  withParameters,
} from '@barocss/cad-model/engine';
import { evaluateDoc } from '@barocss/cad-model/engine/evaluate';
import type { ClearancePair } from '@barocss/cad-model/team/clearanceMap';
import {
  promoteMeasuredVariable,
  reconcileMeasuredVariables,
  type PromotedMeasuredVariable,
} from '../src/app/measuredVariablePromotion';
import { ParametersPanel } from '../src/ui/ParametersPanel';
import { ClearancePanel } from '../src/viewport/ClearancePanel';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { saveStudioLocale } from '../src/i18n/studioI18n';

function withLocale<T>(locale: 'en' | 'ko', run: () => T): T {
  const store = new Map<string, string>();
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const prevWindow = (globalThis as { window?: unknown }).window;
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  };
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  (globalThis as { window?: unknown }).window = { localStorage: storage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  try {
    saveStudioLocale(locale);
    return run();
  } finally {
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
}

function makeClearancePair(a: string, b: string, minGap: number, state: ClearancePair['state'] = 'near'): ClearancePair {
  return {
    a,
    b,
    state,
    minGap,
    pointA: [0, 0, 0],
    pointB: [minGap, 0, 0],
  };
}

test('#767: promote clearance gap to named parameter, drive formula/config, mark stale on edit, and refresh on re-analysis', () => {
  // Base part with extra parameters `width`, `shim_t`, and `tight_margin`
  let doc: StudioDoc = addParameters(rectanglePart(40, 30, 20), { width: 40, shim_t: 2, tight_margin: 0 });

  // 1. Promote assembly clearance gap (2.5 mm) to named parameter `gap_mm`
  const promoted = promoteMeasuredVariable(doc, {
    name: 'gap_mm',
    value: 2.5,
    source: { kind: 'clearance-gap', pairA: 'inst-housing', pairB: 'inst-cover' },
  });
  assert.equal(promoted.ok, true);
  if (!promoted.ok) return;
  doc = promoted.doc;
  assert.equal(doc.parameters.gap_mm, 2.5);
  assert.equal(promoted.record.status, 'fresh');

  // 2. Drive a formula & clamped threshold expression (`shim_t = gap_mm * 0.5 + 1`, `tight_margin = max(0, 2 - gap_mm)`)
  doc = setParameterExpression(doc, 'shim_t', 'gap_mm * 0.5 + 1');
  doc = setParameterExpression(doc, 'tight_margin', 'max(0, 2 - gap_mm)');
  assert.equal(doc.parameters.shim_t, 2.25);
  assert.equal(doc.parameters.tight_margin, 0);

  // Use in a saved configuration with tighter gap override (1.0 mm) and verify dependent expressions recalculate
  doc = {
    ...doc,
    configurations: {
      ...(doc.configurations ?? {}),
      'tight-fit': { gap_mm: 1.0 },
    },
  };
  const tightDoc = withParameters(doc, doc.configurations!['tight-fit']);
  assert.equal(tightDoc.parameters.gap_mm, 1.0);
  assert.equal(tightDoc.parameters.shim_t, 1.5);
  assert.equal(tightDoc.parameters.tight_margin, 1);

  // 3. Edit the part geometry (changes document revision) BEFORE clearance re-runs -> must mark `gap_mm` stale!
  const editedDoc = withParameters(doc, { width: 45 });
  const records: Record<string, PromotedMeasuredVariable> = { gap_mm: promoted.record };
  const afterEdit = reconcileMeasuredVariables({
    doc: editedDoc,
    records,
    clearanceStage: 'updating',
  });
  assert.deepEqual(afterEdit.staleNames, ['gap_mm']);
  assert.equal(afterEdit.records.gap_mm.status, 'stale');
  assert.ok(afterEdit.records.gap_mm.staleReason);

  // 4. Clearance re-analysis finishes with updated gap = 1.2 mm -> value refreshes to fresh and dependent expressions update!
  const afterRefresh = reconcileMeasuredVariables({
    doc: editedDoc,
    records: afterEdit.records,
    clearanceStage: 'ready',
    clearancePairs: [makeClearancePair('inst-housing', 'inst-cover', 1.2)],
  });
  assert.deepEqual(afterRefresh.updatedNames, ['gap_mm']);
  assert.deepEqual(afterRefresh.staleNames, []);
  assert.equal(afterRefresh.records.gap_mm.status, 'fresh');
  assert.equal(afterRefresh.doc.parameters.gap_mm, 1.2);
  assert.equal(afterRefresh.doc.parameters.shim_t, 1.6);
  assert.ok(Math.abs(afterRefresh.doc.parameters.tight_margin - 0.8) < 1e-9);

  // 5. If tracked pair disappears from clearance results -> marked stale cleanly
  const afterMissing = reconcileMeasuredVariables({
    doc: afterRefresh.doc,
    records: afterRefresh.records,
    clearanceStage: 'ready',
    clearancePairs: [],
  });
  assert.deepEqual(afterMissing.staleNames, ['gap_mm']);
  assert.equal(afterMissing.records.gap_mm.status, 'stale');
});

test('#767: ParametersPanel renders fresh/stale badges for driven dimensions and promoted clearance variables in KO/EN', () => {
  const baseDoc = setDrivenDimension(rectanglePart(40, 30, 20), 'block_h', {
    kind: 'face-distance',
    a: { body: { node: 1, side: 'solid' }, face: 'n1.bottom' },
    b: { body: { node: 1, side: 'solid' }, face: 'n1.top' },
    mode: 'normal',
  });
  const promoted = promoteMeasuredVariable(baseDoc, {
    name: 'gap_mm',
    value: 1.5,
    source: { kind: 'clearance-gap', pairA: 'a', pairB: 'b' },
  });
  assert.equal(promoted.ok, true);
  if (!promoted.ok) return;

  const ev = evaluateDoc(promoted.doc, 0);
  assert.ok(ev.ok);

  // Fresh state
  const freshHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ParametersPanel, {
          doc: promoted.doc,
          bodies: ev.bodies,
          drivenStale: false,
          promotedVariables: { gap_mm: promoted.record },
          onChange() {},
          onError() {},
          onClose() {},
        }),
      ),
    ),
  );
  assert.match(freshHtml, /data-driven-status="fresh"/);
  assert.match(freshHtml, /data-measured-status="fresh"/);
  assert.match(freshHtml, /측정됨/);

  // Stale state (model evaluating + promoted variable stale)
  const staleHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ParametersPanel, {
          doc: promoted.doc,
          bodies: ev.bodies,
          drivenStale: true,
          promotedVariables: { gap_mm: { ...promoted.record, status: 'stale', staleReason: 'Model changed' } },
          onChange() {},
          onError() {},
          onClose() {},
        }),
      ),
    ),
  );
  assert.match(staleHtml, /data-driven-status="stale"/);
  assert.match(staleHtml, /data-measured-status="stale"/);
  assert.match(staleHtml, /낡음/);
});

test('#767: ClearancePanel renders inline promote control when onPromoteClearance is provided', () => {
  const html = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ClearancePanel, {
          near: 5,
          onNear() {},
          display: {
            stage: 'ready',
            pairs: [makeClearancePair('inst-a', 'inst-b', 1.75)],
          },
          labels: new Map([['inst-a', 'Housing'], ['inst-b', 'Cover']]),
          onPromoteClearance: () => ({ ok: true }),
        }),
      ),
    ),
  );
  assert.match(html, /data-clearance-promote="inst-a\|inst-b"/);
  assert.match(html, /변수화/);
  assert.match(html, /틈새 측정값을 파라미터로 승격/);
});
