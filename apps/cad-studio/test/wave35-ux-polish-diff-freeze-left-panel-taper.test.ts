import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { withParameters } from '@barocss/cad-model/engine';
import { enMessages, koMessages } from '../src/i18n/locales/index.js';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { createEditDiffBaselineState } from '../src/app/useEditChangeDiff';
import { LeftNavigationPanel } from '../src/ui/LeftNavigationPanel';
import { DesignTablePanel } from '../src/ui/DesignTablePanel';
import { DerivedPartPanel } from '../src/ui/DerivedPartPanel';
import { NativeSelect } from '../src/components/ui/native-select';
import { hitTest, layout, type Projector, type TransformGizmo } from '../src/viewport/gizmo';
import { gizmoMarks } from '../src/viewport/GizmoMarks';
import { resolveExtrudeDraftGizmoSpec } from '../src/viewport/useCommandGizmos';

const SRC_ROOT = path.resolve(import.meta.dirname, '../src');

function makeParamDoc(gap = 24.5): StudioDoc {
  let doc = rectanglePart(60, 40, 20);
  doc = { ...doc, parameters: { gap } };
  return doc;
}

function makeTestProjector(): Projector {
  return {
    forward: [0, 0, -1],
    size: 25,
    project: ([x, y]) => [400 + x * 4, 300 - y * 4],
  };
}

test('Wave 35 #1: useEditChangeDiff gesture baseline freeze preserves initial beforeDoc across slider ticks and releases on endGesture', () => {
  const doc0 = makeParamDoc(24.5);
  const doc1 = withParameters(doc0, { gap: 28.0 });
  const doc2 = withParameters(doc1, { gap: 32.5 });
  const doc3 = withParameters(doc2, { gap: 36.2 });
  const doc4 = withParameters(doc3, { gap: 40.0 });

  const state = createEditDiffBaselineState();
  assert.equal(state.isGestureActive(), false);

  // Start slider drag gesture at 24.5 mm
  state.beginGesture(doc0, 'parameter');
  assert.equal(state.isGestureActive(), true);

  // Tick 1: 24.5 -> 28.0
  const r1 = state.resolveRecord(doc0, doc1, 'parameter');
  assert.ok(r1);
  assert.equal(r1.beforeDoc, doc0);
  assert.equal(r1.afterDoc, doc1);

  // Tick 2: intermediate caller passes (doc1, doc2), but baseline MUST stay frozen at doc0!
  const r2 = state.resolveRecord(doc1, doc2, 'parameter');
  assert.ok(r2);
  assert.equal(r2.beforeDoc, doc0, 'intermediate tick must keep frozen gesture baseline doc0');
  assert.equal(r2.afterDoc, doc2);

  // Tick 3: cumulative 24.5 -> 36.2 (+11.7 mm) still diffs against doc0
  const r3 = state.resolveRecord(doc2, doc3, 'parameter');
  assert.ok(r3);
  assert.equal(r3.beforeDoc, doc0, 'final tick must diff cumulatively against doc0');
  assert.equal(r3.afterDoc, doc3);

  // Dragging back to exact initial baseline returns null (zero net diff)
  const rBack = state.resolveRecord(doc3, doc0, 'parameter');
  assert.equal(rBack, null);

  // End gesture releases baseline lock
  state.endGesture();
  assert.equal(state.isGestureActive(), false);

  // Subsequent edit after release uses its own beforeDoc (doc3 -> doc4)
  const r4 = state.resolveRecord(doc3, doc4, 'parameter');
  assert.ok(r4);
  assert.equal(r4.beforeDoc, doc3);
  assert.equal(r4.afterDoc, doc4);

  // Verify hook & slider wiring in source
  const diffHookSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/useEditChangeDiff.ts'), 'utf8');
  assert.match(diffHookSrc, /beginGesture/);
  assert.match(diffHookSrc, /endGesture/);
  assert.match(diffHookSrc, /if \(!computed \|\| pinned \|\| gestureActive\) return;/);

  const leftPanelSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/controllers/StudioLeftPanel.tsx'), 'utf8');
  assert.match(leftPanelSrc, /onSliderDragStart=\{\(\) => editChangeDiff\.beginGesture\(doc, 'parameter'\)\}/);
  assert.match(leftPanelSrc, /onSliderDragEnd=\{editChangeDiff\.endGesture\}/);
});

test('Wave 35 #2: LeftNavigationPanel header specs tab renders non-overlapping corner badge with data-left-tab-badge', () => {
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(LeftNavigationPanel, {
        open: true,
        tab: 'specs',
        badges: { tree: 2, specs: 3 },
        onToggle: () => {},
        onSelectTab: () => {},
        treeContent: createElement('div', null, 'tree'),
        specsContent: createElement('div', null, 'specs'),
        versionsContent: createElement('div', null, 'versions'),
      }),
    ),
  );

  assert.match(html, /data-left-tab-badge="specs"/);
  assert.match(html, /class="left-nav-tab relative on"/);
  assert.match(html, /pointer-events-none absolute -right-1 -top-1/);
  assert.match(html, /bg-primary/);
  assert.match(html, /text-primary-foreground/);

  // Ensure CSS no longer crushes tabs into 22px with 1px gap
  const css = fs.readFileSync(path.join(SRC_ROOT, 'ui/viewport-hud-layout.css'), 'utf8');
  assert.match(css, /\.studio\.ia-3panel \.left-nav-tabs \{[\s\S]*?gap: 6px !important;/);
  assert.match(css, /\.studio\.ia-3panel \.left-nav-tabs \.left-nav-tab \{[\s\S]*?position: relative !important;/);
});

test('Wave 35 #3: DesignTablePanel & DerivedPartPanel default collapsed, zero literal ▼, single NativeSelect chevron, 100% EN/KO i18n parity', () => {
  const doc = makeParamDoc(20);

  // Korean render: collapsed by default, localized headers & badges
  const dtKoHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(DesignTablePanel, { doc, onApplyDoc: () => {} }),
    ),
  );
  assert.match(dtKoHtml, /data-cad-panel="design-table"/);
  assert.match(dtKoHtml, /data-state="closed"/);
  assert.match(dtKoHtml, /aria-expanded="false"/);
  assert.match(dtKoHtml, /설계 테이블/);
  assert.match(dtKoHtml, /1개 행/);
  assert.doesNotMatch(dtKoHtml, /Design Table|Evaluate|\+ Family|\+ Row/);

  const dpKoHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(DerivedPartPanel, { doc, onApplyDoc: () => {} }),
    ),
  );
  assert.match(dpKoHtml, /data-cad-panel="derived-part"/);
  assert.match(dpKoHtml, /data-state="closed"/);
  assert.match(dpKoHtml, /aria-expanded="false"/);
  assert.match(dpKoHtml, /파생 파트/);
  assert.match(dpKoHtml, /마스터/);
  assert.doesNotMatch(dpKoHtml, /Derived Part|Derive Child Part|Mirror Plane|Scale Factor/);

  // Zero literal ▼ in both panels
  const dtSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/DesignTablePanel.tsx'), 'utf8');
  const dpSrc = fs.readFileSync(path.join(SRC_ROOT, 'ui/DerivedPartPanel.tsx'), 'utf8');
  assert.equal(dtSrc.includes('▼'), false, 'DesignTablePanel must not contain literal ▼');
  assert.equal(dpSrc.includes('▼'), false, 'DerivedPartPanel must not contain literal ▼');

  // NativeSelect enforces appearance: none inline to eliminate double-chevron rendering
  const selectHtml = renderToStaticMarkup(
    createElement(NativeSelect, { defaultValue: 'a' }, createElement('option', { value: 'a' }, 'Alpha')),
  );
  assert.match(selectHtml, /appearance:none/);
  assert.match(selectHtml, /-webkit-appearance:none/);

  // 100% EN/KO key parity & shard size < 40KB
  const enKeys = Object.keys(enMessages).sort();
  const koKeys = Object.keys(koMessages).sort();
  assert.deepEqual(enKeys, koKeys, 'EN and KO i18n keys must match 100%');

  for (const locale of ['en', 'ko'] as const) {
    const dir = path.join(SRC_ROOT, 'i18n/locales', locale);
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      const bytes = fs.statSync(path.join(dir, file)).size;
      assert.ok(bytes < 40 * 1024, `${locale}/${file} is ${bytes} bytes (must stay < 40KB)`);
    }
  }
});

test('Wave 35 #4: Extrude draft gizmo renders compact arc, circular drag knob, and localized angle pill on hover/non-zero draft', () => {
  const spec = resolveExtrudeDraftGizmoSpec({ at: [0, 0, 20], dir: [0, 0, 1] }, { draft: 6 });
  assert.ok(spec);
  assert.equal(spec.value, 6);

  const makeDraftGizmo = (valueDeg: number, label: string): TransformGizmo => ({
    origin: spec.origin,
    turnRings: [{
      id: 'extrude-draft',
      axis: spec.axis,
      radial: spec.radial,
      label,
      color: '#f59e0b',
      snapDeg: 1,
      valueDeg,
      radiusScale: 0.56,
      rangeDeg: [spec.min, spec.max],
      style: 'draft-knob',
    }],
  });

  const P = makeTestProjector();

  // 1. At rest with draft = 0°: knob is rendered, label pill stays quiet until hover/drag/non-zero
  const idleGizmo = makeDraftGizmo(0, '구배');
  const idleLayout = layout(idleGizmo, P);
  assert.equal(idleLayout.customArcs.length, 1);
  assert.ok(idleLayout.customArcs[0].knob, 'draft-knob ring must compute knob coordinates');

  const idleHtml = renderToStaticMarkup(
    createElement('svg', null, ...gizmoMarks(idleGizmo, [], P, null, null, null, null)),
  );
  assert.match(idleHtml, /data-gizmo-draft-knob="true"/);
  assert.doesNotMatch(idleHtml, /data-gizmo-draft-label="true"/);

  // 2. Hit testing the circular knob hits turn-ring index 0
  const knobHit = hitTest(idleLayout.customArcs[0].knob!, idleGizmo, [], P);
  assert.deepEqual(knobHit, { kind: 'turn-ring', index: 0 });

  // 3. Hovering at 0° shows compact localized pill (`구배 0°`) without generic `Rotate` prefix
  const hoverHtml = renderToStaticMarkup(
    createElement('svg', null, ...gizmoMarks(idleGizmo, [], P, { kind: 'turn-ring', index: 0 }, null, null, null)),
  );
  assert.match(hoverHtml, /data-gizmo-draft-knob="true"/);
  assert.match(hoverHtml, /data-gizmo-draft-label="true"/);
  assert.match(hoverHtml, /구배 0°/);
  assert.doesNotMatch(hoverHtml, /Rotate 구배/);

  // 4. Non-zero draft (6°) shows angle pill even at rest (`Draft 6°`)
  const activeDraftGizmo = makeDraftGizmo(6, 'Draft');
  const nonZeroHtml = renderToStaticMarkup(
    createElement('svg', null, ...gizmoMarks(activeDraftGizmo, [], P, null, null, null, null)),
  );
  assert.match(nonZeroHtml, /data-gizmo-draft-knob="true"/);
  assert.match(nonZeroHtml, /data-gizmo-draft-label="true"/);
  assert.match(nonZeroHtml, /Draft 6°/);
});
