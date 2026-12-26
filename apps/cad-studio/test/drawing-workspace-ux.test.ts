import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { TOOLS, type Tool } from '../src/ui/drawing/workspaceTypes';
import {
  DRAWING_TOOL_GROUPS,
  activeToolForGroup,
  defaultLastToolByGroup,
  drawingToolById,
  drawingToolGroupFor,
  isFlyoutGroup,
  nextOpenFlyout,
  rememberGroupTool,
  type DrawingToolGroupId,
} from '../src/ui/drawing/drawingToolGroups';
import { DrawingToolRail, DrawingToolRailView } from '../src/ui/drawing/DrawingToolRail';
import {
  DRAWING_INSPECTOR_TABS,
  createInspectorTabState,
  nextInspectorTabByKey,
  selectInspectorTab,
  selectionSignature,
  syncInspectorTabForSelection,
  type DrawingInspectorTabId,
} from '../src/ui/drawing/inspectorTabState';
import { DrawingInspectorTabs, DrawingInspectorTabsView } from '../src/ui/drawing/DrawingInspectorTabs';
import { hitSheetDimension } from '../src/ui/drawing/sheetDimensionHitTest';
import { applyDrawingSheetPresentation } from '../src/ui/drawing/sectionPresentation';
import { SHEET_SCALE_PRESETS } from '../src/ui/drawing/SheetScaleControl';
import { SectionKind } from '../src/ui/drawing/SectionKind';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { assemblySectionsCut } from '../../../packages/barocss-cad-worker/src/assemblySectionsCut';
import { evaluateCadPart, outputOf } from '@barocss/cad';
import type { DrawingDimension, Sheet } from '@barocss/cad-model/drawing';
import {
  DrawingAiCopilotBar,
  DrawingAiCopilotBarView,
  buildDrawingAutoDimPrompt,
  buildDrawingFixIssuesPrompt,
  buildDrawingGdtReviewPrompt,
  type DrawingAiContext,
} from '../src/ui/drawing/DrawingAiCopilotBar';

type AnyEl = ReactElement<Record<string, unknown>>;

function findElements(node: ReactNode, predicate: (el: AnyEl) => boolean, out: AnyEl[] = []): AnyEl[] {
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, predicate, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const el = node as AnyEl;
  if (predicate(el)) out.push(el);
  if (el.props && 'children' in el.props) {
    findElements(el.props.children as ReactNode, predicate, out);
  }
  return out;
}

test('all 24 drawing tools from TOOLS are mapped into 6 groups with zero duplicates and zero omissions', () => {
  assert.equal(TOOLS.length, 24);
  assert.equal(DRAWING_TOOL_GROUPS.length, 6);
  assert.deepEqual(
    DRAWING_TOOL_GROUPS.map(g => g.id),
    ['select', 'dimension', 'gdt', 'marks', 'views', 'note'],
  );

  const mapped: Tool[] = [];
  const seen = new Set<Tool>();
  for (const group of DRAWING_TOOL_GROUPS) {
    assert.ok(group.tools.length >= 1, `group ${group.id} must not be empty`);
    for (const tool of group.tools) {
      assert.equal(seen.has(tool), false, `duplicate tool mapping: ${tool}`);
      seen.add(tool);
      mapped.push(tool);
      assert.equal(drawingToolGroupFor(tool).id, group.id);
      assert.equal(drawingToolById(tool).tool, tool);
    }
  }

  assert.equal(mapped.length, TOOLS.length);
  for (const def of TOOLS) {
    assert.ok(seen.has(def.tool), `omitted tool: ${def.tool}`);
  }

  // Verify all 24 single-key shortcuts remain unique and preserved.
  const expectedKeys = 'VDORLCWYKMHBXQUJIPAGNETZ'.split('').sort();
  const actualKeys = TOOLS.map(t => t.key.toUpperCase()).sort();
  assert.deepEqual(actualKeys, expectedKeys);
  assert.equal(isFlyoutGroup(DRAWING_TOOL_GROUPS[0]), false); // select
  assert.equal(isFlyoutGroup(DRAWING_TOOL_GROUPS[1]), true);  // dimension
  assert.equal(isFlyoutGroup(DRAWING_TOOL_GROUPS[2]), true);  // gdt
  assert.equal(isFlyoutGroup(DRAWING_TOOL_GROUPS[3]), true);  // marks
  assert.equal(isFlyoutGroup(DRAWING_TOOL_GROUPS[4]), true);  // views
  assert.equal(isFlyoutGroup(DRAWING_TOOL_GROUPS[5]), false); // note
});

test('DrawingToolRail remembers last active tool icon per group and tracks active group across shortcuts', () => {
  const dimensionGroup = DRAWING_TOOL_GROUPS.find(g => g.id === 'dimension')!;
  let remembered = defaultLastToolByGroup();
  assert.equal(activeToolForGroup(dimensionGroup, 'select', remembered).tool, 'linear');

  // Selecting Diameter via shortcut or menu remembers Diameter on the Dimension trigger even after returning to Select.
  remembered = rememberGroupTool(remembered, 'diameter');
  assert.equal(activeToolForGroup(dimensionGroup, 'diameter', remembered).tool, 'diameter');
  assert.equal(activeToolForGroup(dimensionGroup, 'select', remembered).tool, 'diameter');
  assert.strictEqual(rememberGroupTool(remembered, 'diameter'), remembered);

  // Toggling flyout open/closed.
  assert.equal(nextOpenFlyout(null, 'dimension'), 'dimension');
  assert.equal(nextOpenFlyout('dimension', 'dimension'), null);
  assert.equal(nextOpenFlyout('dimension', 'marks'), 'marks');

  // Rendered rail shows 6 top-level groups + ? + Fit sheet and highlights active owning group.
  const html = renderToStaticMarkup(
    createElement(DrawingToolRail, {
      tool: 'virtual-sharp',
      openGroup: 'marks',
      lastByGroup: remembered,
      onSelectTool() {},
      onOpenShortcutHelp() {},
      onFitSheet() {},
    }),
  );
  assert.match(html, /aria-label="Drawing tools"/);
  assert.match(html, /data-tool-group="dimension"[^>]*data-active-tool="diameter"/);
  assert.match(html, /class="tool dw-flyout-trigger on open"[^>]*data-tool-group="marks"[^>]*data-active-tool="virtual-sharp"/);
  assert.match(html, /role="menu" aria-label="Centerlines &amp; Marks"/);
  assert.match(html, /data-tool="virtual-sharp"/);
  assert.match(html, /aria-label="Drawing keyboard shortcuts"/);
  assert.match(html, /aria-label="Fit sheet"/);
});

test('DrawingToolRail flyout opening, tool selection, and Escape dismissal handlers work end-to-end', () => {
  const selectedTools: Tool[] = [];
  const openChanges: (DrawingToolGroupId | null)[] = [];
  let helpOpened = 0;
  let fitClicked = 0;
  let focusedGroup: DrawingToolGroupId | null = null;

  // 1. Closed state: clicking Dimension trigger opens the Dimension flyout.
  const closedTree = DrawingToolRailView({
    tool: 'select',
    openGroup: null,
    lastByGroup: defaultLastToolByGroup(),
    onOpenGroupChange: g => openChanges.push(g),
    onSelectTool: t => selectedTools.push(t),
    onOpenShortcutHelp: () => { helpOpened++; },
    onFitSheet: () => { fitClicked++; },
  });
  const dimTrigger = findElements(closedTree, el => el.type === 'button' && el.props['aria-label'] === 'Dimension')[0];
  assert.ok(dimTrigger);
  (dimTrigger.props.onClick as () => void)();
  assert.deepEqual(openChanges, ['dimension']);

  // Direct click on Note selects 'note' immediately without opening a flyout.
  const noteBtn = findElements(closedTree, el => el.type === 'button' && el.props['aria-label'] === 'Note')[0];
  assert.ok(noteBtn);
  (noteBtn.props.onClick as () => void)();
  assert.deepEqual(selectedTools, ['note']);

  // ? and Fit sheet buttons work.
  const helpBtn = findElements(closedTree, el => el.type === 'button' && el.props['aria-label'] === 'Drawing keyboard shortcuts')[0];
  const fitBtn = findElements(closedTree, el => el.type === 'button' && el.props['aria-label'] === 'Fit sheet')[0];
  (helpBtn.props.onClick as () => void)();
  (fitBtn.props.onClick as () => void)();
  assert.equal(helpOpened, 1);
  assert.equal(fitClicked, 1);

  // 2. Open state: selecting Chamfer inside Dimension flyout picks 'chamfer' and closes flyout.
  openChanges.length = 0;
  selectedTools.length = 0;
  const openTree = DrawingToolRailView({
    tool: 'linear',
    openGroup: 'dimension',
    lastByGroup: defaultLastToolByGroup(),
    onOpenGroupChange: g => openChanges.push(g),
    onSelectTool: t => selectedTools.push(t),
    onOpenShortcutHelp() {},
    onFitSheet() {},
    focusTrigger: g => { focusedGroup = g; },
  });
  const menuItems = findElements(openTree, el => el.type === 'button' && el.props.role === 'menuitemradio');
  assert.equal(menuItems.length, 12);
  const chamferItem = menuItems.find(el => el.props['data-tool'] === 'chamfer');
  assert.ok(chamferItem);
  (chamferItem.props.onClick as () => void)();
  assert.deepEqual(selectedTools, ['chamfer']);
  assert.deepEqual(openChanges, [null]);

  // 3. Pressing Escape on open flyout menu closes it, stops propagation, and restores trigger focus.
  openChanges.length = 0;
  const menu = findElements(openTree, el => el.props.role === 'menu')[0];
  assert.ok(menu);
  let prevented = false;
  let stopped = false;
  (menu.props.onKeyDown as (e: unknown) => void)({
    key: 'Escape',
    preventDefault() { prevented = true; },
    stopPropagation() { stopped = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.deepEqual(openChanges, [null]);
  assert.equal(focusedGroup, 'dimension');
});

test('DrawingInspectorTabs switches across 4 tabs, shows issue badge, and auto-switches to Inspect on selection', () => {
  assert.deepEqual(DRAWING_INSPECTOR_TABS.map(t => t.id), ['sheet', 'inspect', 'checks', 'export']);

  // Selection auto-switch state machine.
  let state = createInspectorTabState('sheet');
  assert.equal(state.tab, 'sheet');

  // Selecting a dimension auto-switches to Inspect.
  state = syncInspectorTabForSelection(state, { selectedKind: 'dimension', selectedId: 'D1' });
  assert.equal(state.tab, 'inspect');
  assert.equal(state.lastSelection, 'dimension:D1');

  // Explicitly clicking Checks while D1 remains selected keeps Checks active.
  state = selectInspectorTab(state, 'checks');
  assert.equal(state.tab, 'checks');
  state = syncInspectorTabForSelection(state, { selectedKind: 'dimension', selectedId: 'D1' });
  assert.equal(state.tab, 'checks');

  // Selecting a different annotation (note, datum target, standalone frame) auto-switches back to Inspect.
  state = syncInspectorTabForSelection(state, { selectedKind: 'note', selectedId: 'N1' });
  assert.equal(state.tab, 'inspect');
  state = selectInspectorTab(state, 'export');
  state = syncInspectorTabForSelection(state, { selectedTarget: 'T1' });
  assert.equal(state.tab, 'inspect');
  state = selectInspectorTab(state, 'sheet');
  state = syncInspectorTabForSelection(state, { selectedFrame: 'F1' });
  assert.equal(state.tab, 'inspect');

  // Clearing selection keeps current tab.
  state = syncInspectorTabForSelection(state, {});
  assert.equal(state.tab, 'inspect');
  assert.equal(state.lastSelection, null);
  assert.equal(selectionSignature({}), null);

  // Keyboard navigation wraps around all 4 tabs.
  assert.equal(nextInspectorTabByKey('sheet', 'ArrowRight'), 'inspect');
  assert.equal(nextInspectorTabByKey('export', 'ArrowRight'), 'sheet');
  assert.equal(nextInspectorTabByKey('sheet', 'ArrowLeft'), 'export');
  assert.equal(nextInspectorTabByKey('checks', 'Home'), 'sheet');
  assert.equal(nextInspectorTabByKey('sheet', 'End'), 'export');

  const panels: Record<DrawingInspectorTabId, ReactNode> = {
    sheet: createElement('div', null, 'SHEET_BODY'),
    inspect: createElement('div', null, 'INSPECT_BODY'),
    checks: createElement('div', null, 'CHECKS_BODY'),
    export: createElement('div', null, 'EXPORT_BODY'),
  };

  // Issue count badge appears when issueCount > 0 and is hidden when 0.
  const withIssuesHtml = renderToStaticMarkup(
    createElement(DrawingInspectorTabs, {
      activeTab: 'sheet',
      issueCount: 3,
      selection: { selectedKind: 'dimension', selectedId: 'D1' },
      panels,
    }),
  );
  assert.match(withIssuesHtml, /role="tablist"/);
  assert.match(withIssuesHtml, /class="dw-tab-badge"[^>]*>3<\/span>/);
  assert.match(withIssuesHtml, /class="dw-tab-dot"/);
  assert.match(withIssuesHtml, /SHEET_BODY/);
  assert.doesNotMatch(withIssuesHtml, /CHECKS_BODY/);

  const cleanHtml = renderToStaticMarkup(
    createElement(DrawingInspectorTabs, {
      activeTab: 'checks',
      issueCount: 0,
      panels,
    }),
  );
  assert.doesNotMatch(cleanHtml, /dw-tab-badge/);
  assert.match(cleanHtml, /CHECKS_BODY/);

  // Interactive tab click & ArrowRight handler verification.
  const clickedTabs: DrawingInspectorTabId[] = [];
  const focusedTabs: DrawingInspectorTabId[] = [];
  const tabTree = DrawingInspectorTabsView({
    activeTab: 'sheet',
    onSelectTab: t => clickedTabs.push(t),
    hasSelection: false,
    issueCount: 2,
    panels,
    focusTab: t => focusedTabs.push(t),
  });
  const exportTab = findElements(tabTree, el => el.type === 'button' && el.props['data-inspector-tab'] === 'export')[0];
  assert.ok(exportTab);
  (exportTab.props.onClick as () => void)();
  assert.deepEqual(clickedTabs, ['export']);

  const sheetTab = findElements(tabTree, el => el.type === 'button' && el.props['data-inspector-tab'] === 'sheet')[0];
  (sheetTab.props.onKeyDown as (e: unknown) => void)({ key: 'ArrowRight', preventDefault() {} });
  assert.deepEqual(clickedTabs, ['export', 'inspect']);
  assert.deepEqual(focusedTabs, ['inspect']);
});

test('DrawingAiCopilotBar builds structured prompts and wires Auto-Dim, Fix Issues, and AI GD&T callbacks', () => {
  const ctx: DrawingAiContext = {
    sheetName: 'Sheet 1',
    dimensionCount: 4,
    issueCodes: ['DIMENSION_OVERLAP', 'MISSING_HOLE_CALLOUT', 'DIMENSION_OVERLAP'],
    issueMessages: ['D1 overlaps D2', 'Hole H1 lacks callout'],
    scopeKind: 'part',
  };

  // Prompt builders include sheet name, dimension count, and deduplicated open issue codes.
  const gdtPrompt = buildDrawingGdtReviewPrompt(ctx);
  assert.match(gdtPrompt, /Sheet: Sheet 1/);
  assert.match(gdtPrompt, /4 dimensions/);
  assert.match(gdtPrompt, /DIMENSION_OVERLAP, MISSING_HOLE_CALLOUT/);
  assert.doesNotMatch(gdtPrompt, /DIMENSION_OVERLAP, MISSING_HOLE_CALLOUT, DIMENSION_OVERLAP/);

  const fixPrompt = buildDrawingFixIssuesPrompt(ctx);
  assert.match(fixPrompt, /D1 overlaps D2/);
  assert.match(fixPrompt, /Hole H1 lacks callout/);

  const autoDimPrompt = buildDrawingAutoDimPrompt(ctx);
  assert.match(autoDimPrompt, /Sheet: Sheet 1/);
  assert.match(autoDimPrompt, /auto-dimension/i);

  // Clean state renders disabled green "✓ 0 Issues".
  const cleanHtml = renderToStaticMarkup(
    createElement(DrawingAiCopilotBar, {
      context: { ...ctx, issueCodes: [] },
      canAutoDimension: true,
      canFixIssues: false,
      issueCount: 0,
      onAutoDimension() {},
      onFixIssues() {},
      onAskDrawingAi() {},
    }),
  );
  assert.match(cleanHtml, /✓ 0 Issues/);
  assert.match(cleanHtml, /class="dw-ai-btn clean"[^>]*disabled/);

  // Fixable issues state: direct Auto-Dim, direct Fix N Issues, Ask AI sub-buttons, and AI GD&T & Review.
  let autoDimCalls = 0;
  let fixCalls = 0;
  const aiPrompts: string[] = [];
  const tree = DrawingAiCopilotBarView({
    context: ctx,
    canAutoDimension: true,
    canFixIssues: true,
    issueCount: 2,
    onAutoDimension: () => { autoDimCalls++; },
    onFixIssues: () => { fixCalls++; },
    onAskDrawingAi: prompt => { aiPrompts.push(prompt); },
  });

  const byAction = (action: string) =>
    findElements(tree, el => el.type === 'button' && el.props['data-ai-action'] === action)[0];

  (byAction('auto-dim').props.onClick as () => void)();
  (byAction('fix-issues').props.onClick as () => void)();
  (byAction('auto-dim-ai').props.onClick as () => void)();
  (byAction('ask-ai-fix').props.onClick as () => void)();
  (byAction('gdt-review').props.onClick as () => void)();

  assert.equal(autoDimCalls, 1);
  assert.equal(fixCalls, 1);
  assert.equal(aiPrompts.length, 3);
  assert.match(aiPrompts[0], /Lay out and auto-dimension/);
  assert.match(aiPrompts[1], /Fix the open drawing issues/);
  assert.match(aiPrompts[2], /Review this engineering drawing for GD&T/);

  // Manual/unfixable issues state: primary button becomes "Ask AI to fix" with badge, primary auto-dim is disabled, and secondary auto-dim-ai invokes onAskDrawingAi (#665).
  const manualPrompts: string[] = [];
  const manualTree = DrawingAiCopilotBarView({
    context: ctx,
    canAutoDimension: false,
    canFixIssues: false,
    issueCount: 2,
    onAutoDimension() { assert.fail('built-in auto-dim should not run when unavailable'); },
    onFixIssues() { assert.fail('built-in fix should not run when no automated fix exists'); },
    onAskDrawingAi: prompt => { manualPrompts.push(prompt); },
  });
  const manualHtml = renderToStaticMarkup(manualTree);
  assert.match(manualHtml, /Ask AI to fix/);
  assert.match(manualHtml, /class="dw-ai-badge">2<\/span>/);

  const manualFixBtn = findElements(manualTree, el => el.type === 'button' && el.props['data-ai-action'] === 'ask-ai-fix')[0];
  const disabledAutoDimBtn = findElements(manualTree, el => el.type === 'button' && el.props['data-ai-action'] === 'auto-dim')[0];
  const askAiAutoDimBtn = findElements(manualTree, el => el.type === 'button' && el.props['data-ai-action'] === 'auto-dim-ai')[0];
  assert.equal(disabledAutoDimBtn.props.disabled, true);
  (manualFixBtn.props.onClick as () => void)();
  (disabledAutoDimBtn.props.onClick as () => void)();
  (askAiAutoDimBtn.props.onClick as () => void)();
  assert.equal(manualPrompts.length, 2);
  assert.match(manualPrompts[0], /Fix the open drawing issues/);
  assert.match(manualPrompts[1], /Lay out and auto-dimension/);
});

test('#1409 assemblySectionsCut cuts world-transformed assembly B-Reps and reports exact coordinate when empty', () => {
  const part = evaluateCadPart({
    format: 'barocss-cad-part',
    version: 1,
    units: 'mm',
    parameters: {},
    features: [
      {
        id: 'sk1',
        kind: 'sketch',
        plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
        profile: 'rectangle',
        min: [0, 0],
        max: [40, 20],
      },
      { id: 'ext1', kind: 'extrude', sketch: 'sk1', height: 15 },
    ],
  });
  const brep = outputOf(part, 'ext1').brep;

  // Interior cut at Y = 10 succeeds with hatched section rings.
  const okCuts = assemblySectionsCut([brep], [{ id: 'A', view: 'front', at: 10 }], 'y-');
  assert.equal(okCuts.length, 1);
  assert.equal(okCuts[0].result.ok, true);
  if (okCuts[0].result.ok) {
    assert.ok(okCuts[0].result.rings.length >= 1, 'expected at least 1 section hatch ring');
    assert.ok(okCuts[0].result.projection.edges.length >= 4, 'expected projected section edges');
  }

  // Cut behind the assembly at Y = 50 reports exact Y = 50 coordinate.
  const emptyCuts = assemblySectionsCut([brep], [{ id: 'A', view: 'front', at: 50 }], 'y-');
  assert.equal(emptyCuts[0].result.ok, false);
  if (!emptyCuts[0].result.ok) {
    assert.match(emptyCuts[0].result.error, /Y = 50/);
  }
});

test('#1409 DrawingAiCopilotBar disables Auto-Dim with assembly scope reason tooltip when scopeKind is assembly', () => {
  const asmTree = DrawingAiCopilotBarView({
    context: { sheetName: 'Sheet 1', dimensionCount: 0, issueCodes: [], scopeKind: 'assembly' },
    canAutoDimension: false,
    canFixIssues: false,
    issueCount: 0,
    onAutoDimension() { assert.fail('auto-dim must not execute in assembly scope'); },
    onFixIssues() {},
  });
  const autoDimBtn = findElements(asmTree, el => el.type === 'button' && el.props['data-ai-action'] === 'auto-dim')[0];
  assert.equal(autoDimBtn.props.disabled, true);
  assert.match(String(autoDimBtn.props['data-tip-desc']), /part scope|파트 범위/i);
});

test('#1413 hitSheetDimension selects manual dimensions (linear 64 and diameter Ø8 THRU) near text or lines', () => {
  const dims: DrawingDimension[] = [
    { id: 'd1', kind: 'linear', view: 'top', orient: 'horizontal', a: { at: [0, 0] }, b: { at: [64, 0] }, place: [32, 20] },
    { id: 'd2', kind: 'diameter', view: 'top', of: { at: [32, 16] }, place: [44, 24] },
  ];
  const mockSheet = {
    groups: [
      {
        role: 'dimension',
        id: 'd1',
        view: 'top',
        marks: [
          { kind: 'line', a: [40, 50], b: [104, 50], pen: 'thin' },
          { kind: 'text', at: [72, 48], text: '64', size: 3.5, anchor: 'middle' },
        ],
      },
      {
        role: 'dimension',
        id: 'd2',
        view: 'top',
        marks: [
          { kind: 'line', a: [72, 66], b: [90, 54], pen: 'thin' },
          { kind: 'text', at: [92, 54], text: 'Ø8 THRU', size: 3.5, anchor: 'start' },
        ],
      },
    ],
  } as unknown as Sheet;

  // Click slightly offset from thin line / text glyph still resolves exact dimension.
  assert.equal(hitSheetDimension([72, 47], mockSheet, dims, 3.2)?.id, 'd1');
  assert.equal(hitSheetDimension([98, 53], mockSheet, dims, 3.2)?.id, 'd2');
  assert.equal(hitSheetDimension([10, 10], mockSheet, dims, 3.2), null);
});

test('#1413 SectionKind enables hatch on Offset (stepped), offers Broken-out (partial), Detail scale includes 4:1, and callout B avoids A-A overlap', () => {
  assert.ok(SHEET_SCALE_PRESETS.includes(4), 'expected 4:1 in SHEET_SCALE_PRESETS');

  // Offset (stepped) section keeps hatch enabled + exposes spacing/angle & Broken-out option.
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { locale: 'ko' },
      createElement(SectionKind, {
        section: { id: 'A', view: 'front', at: 10, steps: [{ past: 20, at: 5 }] },
        hatchPartScope: true,
        views: null,
        onSet() {},
        presentation: { hatch: { spacingMm: 3, angleDeg: 60 } },
        onPresentationChange() {},
      }),
    ),
  );
  assert.match(html, /aria-label="Section A hatch"[^>]*checked=""/);
  assert.doesNotMatch(html, /aria-label="Section A hatch"[^>]*disabled=""/);
  assert.match(html, /value="broken-out"/);
  assert.match(html, /aria-label="Section A hatch spacing"/);
  assert.match(html, /aria-label="Section A hatch angle"/);

  // applyDrawingSheetPresentation applies stepped hatch spacing/angle + relocates colliding Detail B label.
  const sheet = {
    groups: [
      {
        role: 'section',
        id: 'A',
        marks: [
          { kind: 'hatch', rings: [[[0, 0], [20, 0], [20, 20], [0, 20]]], spacing: 2.5, angle: Math.PI / 4, pen: 'thin' },
        ],
      },
      {
        role: 'section',
        view: 'top',
        marks: [
          { kind: 'text', at: [58, 42], text: 'A', size: 4, anchor: 'middle' },
        ],
      },
      {
        role: 'detail',
        id: 'B',
        view: 'top',
        marks: [
          { kind: 'arc', center: [50, 50], u: [8, 0], v: [0, -8], t0: 0, t1: Math.PI * 2, pen: 'thin' },
          { kind: 'text', at: [57, 43], text: 'B', size: 3.5, anchor: 'start', bold: true },
        ],
      },
    ],
  } as unknown as Sheet;

  const presented = applyDrawingSheetPresentation(sheet, {
    sectionPresentation: { A: { hatch: { spacingMm: 4, angleDeg: 30 } } },
  });
  assert.ok(presented);
  const secHatch = presented.groups[0].marks[0];
  assert.equal(secHatch.kind, 'hatch');
  if (secHatch.kind === 'hatch') {
    assert.equal(secHatch.spacing, 4);
    assert.ok(Math.abs(secHatch.angle - (30 * Math.PI) / 180) < 1e-9);
  }
  const detailLabel = presented.groups[2].marks[1];
  assert.equal(detailLabel.kind, 'text');
  if (detailLabel.kind === 'text') {
    assert.ok(
      detailLabel.at[0] !== 57 || detailLabel.at[1] !== 43,
      'expected colliding Detail B callout label to relocate clear of section A-A label',
    );
  }
});

test('#1922: ISO 128 production sheet localizes labels/MAT/REV and standard sheet localizes BOM headers, footnotes, and THRU', async () => {
  const { localizeDrawingSheetGroups, localizeProductionSheetSvg } = await import('../src/ui/drawing/sectionPresentation');
  const { buildProjectionTitleBlock } = await import('../src/ui/drawing/projectionSheetBridge');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const trKo = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof localizeDrawingSheetGroups>[1];

  // ISO 128 title block uses effective material & '-' (never 'A') when revision is empty
  const tb = buildProjectionTitleBlock(
    { sheet: 'A4', projection: 'third', hidden: true, units: 'mm', titleBlock: { template: 'extended', organization: '바로씨에스 연구소', number: 'DRW-한글-001', drawnBy: '홍길동' } } as never,
    { title: 'Bracket-01', date: '2026-12-26', material: '알루미늄 6061', massGrams: 43.2 },
  );
  assert.equal(tb.material, '알루미늄 6061');
  assert.equal(tb.revision, '-');
  assert.equal(tb.partNumber, 'DRW-한글-001');
  assert.equal(tb.author, '홍길동');

  // ISO 128 SVG captions & title block labels localize cleanly
  const rawIsoSvg = '<svg><text>TOP (1:1)</text><text>ISOMETRIC (1:1)</text><text>DETAIL A · 2:1</text><text>PART NO: DRW-1   |   REV: -   |   MAT: 알루미늄 6061</text><text>SCALE: 1:1   |   UNITS: MM   |   MASS: 43.2 g</text></svg>';
  const localizedIsoSvg = localizeProductionSheetSvg(rawIsoSvg, trKo);
  assert.match(localizedIsoSvg, /평면도 \(1:1\)/);
  assert.match(localizedIsoSvg, /등각투상도 \(1:1\)/);
  assert.match(localizedIsoSvg, /상세도 A · 2:1/);
  assert.match(localizedIsoSvg, /품번: DRW-1/);
  assert.match(localizedIsoSvg, /개정: -/);
  assert.match(localizedIsoSvg, /재질: 알루미늄 6061/);
  assert.match(localizedIsoSvg, /축척: 1:1/);
  assert.match(localizedIsoSvg, /질량: 43.2 g/);

  // Standard sheet BOM headers, footnotes, and THRU callout localize cleanly
  const groups = [
    {
      role: 'table',
      marks: [
        { kind: 'text', at: [0, 0], text: 'NO.', size: 2, anchor: 'start' },
        { kind: 'text', at: [10, 0], text: 'MATERIAL', size: 2, anchor: 'start' },
        { kind: 'text', at: [20, 0], text: 'MASS [g]', size: 2, anchor: 'start' },
        { kind: 'text', at: [0, 20], text: "1 part; the mass is each line's whole (an element's is in its part's)", size: 2, anchor: 'start' },
        { kind: 'text', at: [0, 25], text: 'Rows and sources are yours (none built in); not validated for manufacturing', size: 2, anchor: 'start' },
      ],
    },
    {
      role: 'dim',
      marks: [
        { kind: 'text', at: [15, 15], text: 'Ø8 THRU', size: 2.5, anchor: 'middle' },
      ],
    },
  ] as unknown as Sheet['groups'];
  const localizedGroups = localizeDrawingSheetGroups(groups, trKo);
  const tableTexts = localizedGroups[0].marks.map(m => (m.kind === 'text' ? m.text : ''));
  assert.deepEqual(tableTexts.slice(0, 3), ['번호', '재질', '질량 [g]']);
  assert.match(tableTexts[3], /부품 1개/);
  assert.match(tableTexts[4], /사용자 입력 기준/);
  const dimText = localizedGroups[1].marks[0];
  assert.equal(dimText.kind === 'text' ? dimText.text : '', 'Ø8 관통');
});

test('#2052: extended title-block properties strip avoids overlap, Add section reuses A-A, and ShortcutHelp/autoDim localize KO cleanly', async () => {
  const { layoutSheet } = await import('@barocss/cad-model/drawing');
  const { nextAvailableSectionId, resolveTitleBlockPropertiesStripRect } = await import('../src/ui/drawing/sectionDefaults');
  const { formatAutoDimensionToast } = await import('../src/ui/drawing/useDrawingExports');
  const { ShortcutHelp } = await import('../src/ui/ShortcutHelp');
  const { TOOLS } = await import('../src/ui/drawing/workspaceTypes');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');
  const { translateDrawingViewLabel } = await import('../src/i18n/drawingPanelsI18n');

  // 1. MAT/MASS summary strip stays strictly above extended title block across A4 & A3
  const mockViews = {
    front: { edges: [], min: [0, 0], max: [40, 20] },
    top: { edges: [], min: [0, 0], max: [40, 30] },
    right: { edges: [], min: [0, 0], max: [30, 20] },
  } as unknown as Parameters<typeof layoutSheet>[0];
  for (const sheet of ['A4', 'A3'] as const) {
    for (const template of ['basic', 'extended'] as const) {
      const layout = layoutSheet(mockViews, {
        sheet,
        scale: 1,
        projection: 'third',
        hidden: true,
        titleBlock: { template, drawnBy: '홍길동', organization: 'BaroCSS', number: 'DRW-01' },
      });
      const strip = resolveTitleBlockPropertiesStripRect(layout.title);
      assert.ok(
        strip.y + strip.height <= layout.title[1] + 1e-6,
        `properties strip (${strip.y}..${strip.y + strip.height}) overlaps ${sheet} ${template} title block starting at ${layout.title[1]}`,
      );
      assert.ok(strip.y >= 10, `strip must remain inside sheet frame: ${strip.y}`);
    }
  }

  // 2. Section label allocation reuses A when section A-A is unchecked & unreserved
  assert.equal(nextAvailableSectionId([], { details: [] }, new Set()), 'A');
  assert.equal(nextAvailableSectionId([{ id: 'A', view: 'front', at: 10 }], { details: [] }, new Set()), 'B');
  assert.equal(nextAvailableSectionId([{ id: 'A', view: 'top', at: 10 }], { details: [] }, new Set()), 'B');
  assert.equal(nextAvailableSectionId([], { details: [{ id: 'A' } as never] }, new Set()), 'B');
  assert.equal(nextAvailableSectionId([], { details: [] }, new Set(['A'])), 'B');

  // 3. Localized section view dropdown options in KO
  assert.equal(translateDrawingViewLabel('ko', 'top'), '평면도');
  assert.equal(translateDrawingViewLabel('ko', 'front'), '정면도');
  assert.equal(translateDrawingViewLabel('ko', 'right'), '우측면도');

  // 4. Drawing ShortcutHelp tools localize all 24 entries cleanly in KO (zero English leaks)
  const localizedTools = TOOLS.map(item => {
    const labelKey = `drawing.tool.${item.tool}.label` as Parameters<typeof studioT>[1];
    const hintKey = `drawing.tool.${item.tool}.hint` as Parameters<typeof studioT>[1];
    return {
      tool: item.tool,
      label: studioT('ko', labelKey),
      key: item.key,
      hint: studioT('ko', hintKey),
    };
  });
  const leakedLabels = ['Select', 'Linear dimension', 'Diameter', 'Radius', 'Arc length', '45° Chamfer', 'Wall thickness', 'Side diameter', 'Circle gap', 'Curved centerline', 'Hole row', 'Centerline', 'Virtual sharp', 'Center of mass', 'Ordinate'];
  for (const entry of localizedTools) {
    assert.ok(entry.label && !entry.label.startsWith('drawing.tool.'), `missing KO label for ${entry.tool}`);
    assert.ok(entry.hint && !entry.hint.startsWith('drawing.tool.'), `missing KO hint for ${entry.tool}`);
    assert.ok(!leakedLabels.includes(entry.label), `Drawing ShortcutHelp leaked English label "${entry.label}" in KO locale`);
  }
  assert.equal(localizedTools.find(e => e.tool === 'linear')?.label, '선형 치수');
  assert.equal(localizedTools.find(e => e.tool === 'center-of-mass')?.label, '무게중심 기호');
  // Sanity-check ShortcutHelp renders without throwing in KO locale
  renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ShortcutHelp, { drawingTools: localizedTools, onClose: () => {} }),
    ),
  );

  // 5. Auto-dimension kept-views toast localizes cleanly in KO
  const toast = formatAutoDimensionToast({
    locale: 'ko',
    placedCount: 6,
    sheet: 'A4',
    scale: 1,
    overall: 4,
    levels: 0,
    holePositions: 2,
    callouts: 0,
    keptCount: 0,
    issuesLeft: 0,
    viewNote: studioT('ko', 'drawWs.autoDim.keptViews', { views: studioT('ko', 'drawWs.caption.right') }),
    detail: '',
  });
  assert.ok(!toast.title.includes('kept right'), `auto-dim toast leaked "kept right": ${toast.title}`);
  assert.match(toast.title, /우측면도 유지/);
});
