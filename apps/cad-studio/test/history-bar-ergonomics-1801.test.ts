import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.browser';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { FeatureHistoryBar } from '../src/ui/FeatureHistoryBar.tsx';
import { buildHistoryChipSummary } from '../src/ui/historyChipSummary.ts';
import { describeHistoryAction } from '../src/state/studioHistoryControls.ts';
import { resolveHollowFeatureLabel } from '../src/features/mesh/meshConversionAndHollowGuards.ts';

function sampleDoc(): StudioDoc {
  const doc = emptyDoc();
  doc.parameters = { hub_height: 26, bolt_r: 3.3 };
  doc.nodes = [
    { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 42 },
    { kind: 'extrude', sketch: 0, height: { parameter: 'hub_height' } },
    { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [24, 0], radius: { parameter: 'bolt_r' }, suppressed: true },
    { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [-24, 0], radius: { parameter: 'bolt_r' } },
  ];
  return doc;
}

test('#1801 buildHistoryChipSummary includes step index, parameter binding, and status tags', () => {
  const doc = sampleDoc();
  const extrude = buildHistoryChipSummary(doc, 1, 3);
  assert.equal(extrude.stepTag, 'Step 2 / 4');
  assert.match(extrude.dims ?? '', /hub_height \(26 mm\)/);
  assert.equal(extrude.status, null);

  const suppressed = buildHistoryChipSummary(doc, 2, 3);
  assert.equal(suppressed.status, 'suppressed');
  assert.match(suppressed.tooltip, /\[suppressed\]/);

  const rolled = buildHistoryChipSummary(doc, 3, 3);
  assert.equal(rolled.status, 'rolled back');
  assert.match(rolled.tooltip, /\[rolled back\]/);
});

test('#1801 FeatureHistoryBar renders rollback banner with Restore End CTA and suppressed badge', () => {
  const doc = sampleDoc();
  const noop = () => {};
  const html = renderToStaticMarkup(
    createElement(FeatureHistoryBar, {
      doc,
      selection: { faces: [], edges: [], bodies: [] },
      editNode: null,
      marker: 3,
      source: { innerSteps: new Set(), freeSketches: [] },
      layout: {
        historyBar: { current: null },
        historyRows: false,
        setHistoryRows: noop,
        historyLabels: false,
        setHistoryLabels: noop,
        historyHidden: 0,
      },
      actions: {
        pickProfile: noop,
        openHistorySketch: noop,
        setMarker: noop,
        setHistoryMenu: noop,
        openHistoryFeature: noop,
        rememberFocus: noop,
        takeFocus: () => null,
        onHoverNode: noop,
      },
    }),
  );

  assert.match(html, /Rolled back to step 3 \/ 4/);
  assert.match(html, />Restore End</);
  assert.match(html, /hs-suppressed-mark/);
  assert.match(html, /hub_height \(26 mm\)/);
});

test('QA Wave 15D (#635): FeatureHistoryBar displays contiguous visible step numbering without gaps when consumed sketches are hidden', () => {
  const doc = emptyDoc();
  doc.nodes = [
    { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 20 }, // free sketch -> visible (Step 1 / 4)
    { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] }, // consumed by extrude -> hidden
    { kind: 'extrude', sketch: 1, height: 15 }, // visible (Step 2 / 4, NOT Step 3 / 5!)
    { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [5, 5], radius: 2 }, // visible (Step 3 / 4)
    { kind: 'hole', parent: { node: 3, side: 'solid' }, center: [2, 2], radius: 1 }, // visible (Step 4 / 4)
  ];
  const noop = () => {};
  const html = renderToStaticMarkup(
    createElement(FeatureHistoryBar, {
      doc,
      selection: { faces: [], edges: [], bodies: [] },
      editNode: null,
      marker: null,
      source: { innerSteps: new Set(), freeSketches: [0] },
      layout: {
        historyBar: { current: null },
        historyRows: false,
        setHistoryRows: noop,
        historyLabels: true,
        setHistoryLabels: noop,
        historyHidden: 0,
      },
      actions: {
        pickProfile: noop,
        openHistorySketch: noop,
        setMarker: noop,
        setHistoryMenu: noop,
        openHistoryFeature: noop,
        rememberFocus: noop,
        takeFocus: () => null,
        onHoverNode: noop,
      },
    }),
  );

  assert.match(html, /Step 1 \/ 4/);
  assert.match(html, /Step 2 \/ 4/);
  assert.match(html, /Step 3 \/ 4/);
  assert.match(html, /Step 4 \/ 4/);
  assert.doesNotMatch(html, /Step 3 \/ 5/);
  assert.doesNotMatch(html, /Step 5 \/ 5/);
});

test('#602 Hollow drain-hole nodes label as Hollow / 속 비우기 in history chips and Undo/Redo toasts', () => {
  const before = emptyDoc();
  before.nodes = [
    { kind: 'sketch', profile: 'rect', width: 60, height: 40 },
    { kind: 'extrude', sketch: 0, height: 8 },
  ];
  const after = emptyDoc();
  after.nodes = [
    ...before.nodes,
    { kind: 'shell', parent: { node: 1, side: 'solid' }, thickness: 2, open: [] },
    { kind: 'hole', parent: { node: 2, side: 'solid' }, center: [0, 0], radius: 2, axis: 'z', side: 'min', depth: 2 },
  ];

  assert.equal(resolveHollowFeatureLabel(after.nodes, 3, 'ko'), '속 비우기 2 mm');
  assert.equal(resolveHollowFeatureLabel(after.nodes, 3, 'en'), 'Hollow 2 mm');
  assert.equal(describeHistoryAction(before, after, 'ko'), '속 비우기 2 mm');
  assert.equal(describeHistoryAction(before, after, 'en'), 'Hollow 2 mm');
  assert.equal(buildHistoryChipSummary(after, 3, after.nodes.length, 'ko').label, '속 비우기 2 mm');
  assert.equal(buildHistoryChipSummary(after, 3, after.nodes.length, 'en').label, 'Hollow 2 mm');
});

test('#2058: fastener cosmetic<->modelled undo/redo labels edit fastener, idle gizmos stay hidden after apply, and new doc clears previous toast', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const cosmetic = emptyDoc();
  cosmetic.nodes = [
    { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
    { kind: 'extrude', sketch: 0, height: 10 },
    { kind: 'sketch', profile: 'circle', center: [10, 10], radius: 3, made: { command: 'fastener', nodes: 2 } },
    { kind: 'extrude', sketch: 2, height: 20, made: { command: 'fastener', nodes: 2 } },
  ] as unknown as StudioDoc['nodes'];
  const modelled = emptyDoc();
  modelled.nodes = [
    { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
    { kind: 'extrude', sketch: 0, height: 10 },
    { kind: 'cylinder', center: [10, 10, 0], radius: 3, height: 20, made: { command: 'fastener', nodes: 1 } },
  ] as unknown as StudioDoc['nodes'];
  assert.equal(describeHistoryAction(cosmetic, modelled, 'ko'), '볼트·너트 편집');
  assert.equal(describeHistoryAction(modelled, cosmetic, 'ko'), '볼트·너트 편집');

  const studioRoot = path.resolve(import.meta.dirname, '..');
  const gizmoSrc = readFileSync(path.join(studioRoot, 'src/viewport/gizmos/historyEditGizmo.ts'), 'utf8');
  assert.match(gizmoSrc, /isEditingThisNode \? withRackEditHandles/);
  assert.match(gizmoSrc, /isEditingThisNode \? withWormEditHandles/);
  assert.match(gizmoSrc, /isEditingThisNode \? withSpringEditHandles/);
  assert.match(gizmoSrc, /isEditingThisNode \? withKeywayEditHandles/);

  const versionHudSrc = readFileSync(path.join(studioRoot, 'src/app/controllers/session/useStudioVersionAndHud.ts'), 'utf8');
  assert.match(versionHudSrc, /const preserveNotice = null;/);

  const heroSrc = readFileSync(path.join(studioRoot, 'src/ui/FeatureHeroCard.tsx'), 'utf8');
  assert.match(heroSrc, /whitespace-nowrap[\s\S]{0,120}data-feature-hero-edit="true"/);
});
