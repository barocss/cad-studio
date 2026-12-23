import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { checkOverlayI18nParity, overlayT } from '../src/i18n/overlayMenusI18n';
import { findMissingI18nKeys, t as studioT } from '../src/i18n/studioI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { formatWorkspaceError, formatWorkspaceErrorStructured } from '../src/i18n/workspaceErrorI18n';
import { commands } from '@barocss/cad-model/app';
import { localizedCommandTooltipLabel, localizedRibbonLabel } from '../src/ui/commandI18n';
import { ToolButton } from '../src/ui/ToolButton';
import { ToolIconButton } from '../src/components/ui/tool-button';
import { MeshFileDialogs } from '../src/files/MeshFileDialogs';
import { DrawingToolRailView } from '../src/ui/drawing/DrawingToolRail';
import { ExportActions } from '../src/ui/drawing/ExportActions';
import { ProductionSheetControls } from '../src/ui/drawing/ProductionSheetControls';
import { DEFAULT_PROJECTION_EXPORT_CONFIG } from '../src/ui/drawing/projectionSheetBridge';
import { LEFT_PANEL_WIDTH, shouldAutoCloseChatOnWorkspaceChange } from '../src/layout/useLayout';
import { getLocalizedTemplateCategoryTabs } from '../src/ui/templateGalleryCatalog';
import { getLocalizedQuickstartCards } from '../src/app/quickstartTemplates';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import { shouldDismissOverlayOnKey, shouldDismissOverlayOnPointerTarget } from '../src/ui/overlayDismiss';
import { emptyDoc } from '@barocss/cad-model/doc';
import { StructuralFeaLabPanel } from '../src/ui/StructuralFeaLabPanel';
import { Tet4WgslFeaSection } from '../src/ui/Tet4WgslFeaSection';
import { LiveHexFeaSection } from '../src/ui/LiveHexFeaSection';
import { RainflowFatigueSection } from '../src/ui/RainflowFatigueSection';
import { ManufactureCamAdvancedPanel } from '../src/ui/ManufactureCamAdvancedPanel';
import { SheetMetalNestingLabPanel } from '../src/ui/SheetMetalNestingLabPanel';
import { AgentMcpSetupDialog } from '../src/ui/AgentMcpSetupDialog';
import { CamToolpath25dSection } from '../src/ui/CamToolpath25dSection';
import { FiveAxisCamSection } from '../src/ui/FiveAxisCamSection';
import { LiveSheetNestSection } from '../src/ui/LiveSheetNestSection';
import { CamDrillCycleSection } from '../src/ui/CamDrillCycleSection';
import { NestedRequirementReadout } from '../src/ui/NestedRequirementReadout';
import { NestedPartPanel } from '../src/ui/NestedPartPanel';
import { NoteBaselineStatus } from '../src/ui/NoteBaselineStatus';
import { ToleranceStackUpLabPanel } from '../src/ui/ToleranceStackUpLabPanel';
import { AssociativeDrawingLabPanel } from '../src/ui/AssociativeDrawingLabPanel';
import { LiveDrawingInterchangeSection } from '../src/ui/LiveDrawingInterchangeSection';
import { ToleranceAllocationSection } from '../src/ui/ToleranceAllocationSection';
import { GdtPatternPinSection } from '../src/ui/GdtPatternPinSection';
import { BreakViewControl } from '../src/ui/drawing/BreakViewControl';
import { DEFAULT_PROJECTION_BREAK_VIEW } from '../src/ui/drawing/projectionSheetBridge';
import { IssuesList } from '../src/ui/drawing/IssuesList';
import { ToleranceEditor } from '../src/ui/drawing/ToleranceEditor';
import { TolerancingList } from '../src/ui/drawing/TolerancingList';
import { DatumsEditor } from '../src/ui/drawing/DatumsEditor';
import { StandaloneFramesEditor } from '../src/ui/drawing/StandaloneFramesEditor';
import { SheetTabs, SheetsMenu } from '../src/ui/drawing/SheetSet';
import { defaultDrawing } from '@barocss/cad-model/drawing';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { draftBaseline, moveBaseline } from '@barocss/cad-model/team/baseline';
import { userToken } from '@barocss/cad-model/team/ecr';
import { deriveBom, type BomView } from '@barocss/cad-model/bom/core';

const STUDIO_SRC = resolve(import.meta.dirname ?? process.cwd(), '../src');

test('#1043: overlay i18n dictionary maintains 1:1 EN/KO parity and interpolation', () => {
  const parity = checkOverlayI18nParity();
  assert.equal(parity.ok, true);
  assert.deepEqual(parity.missingInKo, []);
  assert.deepEqual(parity.extraInKo, []);
  assert.deepEqual(parity.emptyValues, []);

  assert.equal(overlayT('en', 'selectOther.underCursor', { count: 4 }), '4 under cursor');
  assert.equal(overlayT('ko', 'selectOther.underCursor', { count: 4 }), '커서 아래 4개');
  assert.equal(overlayT('ko', 'history.menu.removeHistory'), '히스토리 제거');
  assert.equal(overlayT('ko', 'integrations.title'), '연동 설정');
  assert.equal(overlayT('ko', 'aiRuntime.settingsAria'), 'AI 런타임 설정');
});

test('#1043: shared overlay dismiss predicates handle Escape and outside clicks', () => {
  assert.equal(shouldDismissOverlayOnKey('Escape'), true);
  assert.equal(shouldDismissOverlayOnKey('Enter'), false);
  assert.equal(shouldDismissOverlayOnKey('Tab'), false);
  assert.equal(shouldDismissOverlayOnPointerTarget(null, null), false);
});

test('#1043: CutListDialog, TnpReviewPopover, and overlay menus wire Escape/outside dismiss, ARIA roles, and i18n', () => {
  const cutList = readFileSync(resolve(STUDIO_SRC, 'ui/CutListDialog.tsx'), 'utf8');
  assert.match(cutList, /useOverlayDismiss\(/);
  assert.match(cutList, /role="dialog"/);
  assert.match(cutList, /aria-modal="true"/);

  const tnpPopover = readFileSync(resolve(STUDIO_SRC, 'ui/TnpReviewPopover.tsx'), 'utf8');
  assert.match(tnpPopover, /useOverlayDismiss\(/);
  assert.match(tnpPopover, /role="dialog"/);

  const historyMenu = readFileSync(resolve(STUDIO_SRC, 'ui/FeatureHistoryMenu.tsx'), 'utf8');
  assert.match(historyMenu, /overlayT\(locale,\s*'history\.menu\.exportSketchDxf'\)/);
  assert.match(historyMenu, /overlayT\(locale,\s*'history\.menu\.removeHistory'\)/);
  assert.doesNotMatch(historyMenu, /label:\s*'Export sketch DXF'/);
  assert.doesNotMatch(historyMenu, /label:\s*'Remove History'/);

  const selectOther = readFileSync(resolve(STUDIO_SRC, 'ui/SelectOtherMenu.tsx'), 'utf8');
  assert.match(selectOther, /overlayT\(locale,\s*'selectOther\.title'\)/);

  const chatIntegrations = readFileSync(resolve(STUDIO_SRC, 'ui/ChatIntegrationsPopover.tsx'), 'utf8');
  assert.match(chatIntegrations, /useOverlayDismiss\(/);
  assert.match(chatIntegrations, /overlayT\(locale,\s*'integrations\.dialogAria'\)/);

  const aiRuntime = readFileSync(resolve(STUDIO_SRC, 'ui/AiRuntimePopover.tsx'), 'utf8');
  assert.match(aiRuntime, /useOverlayDismiss\(/);
  assert.match(aiRuntime, /overlayT\(locale,\s*'aiRuntime\.settingsAria'\)/);
});

test('#993: DocumentTabStrip prevents vertical overflow and provides an overflow menu, and FeatureHistoryBar localizes labels', () => {
  const tabStrip = readFileSync(resolve(STUDIO_SRC, 'ui/DocumentTabStrip.tsx'), 'utf8');
  assert.match(tabStrip, /overflow-y-hidden/);
  assert.match(tabStrip, /data-testid="document-tab-overflow-btn"/);
  assert.match(tabStrip, /data-testid="document-tab-overflow-menu"/);
  assert.match(tabStrip, /ResizeObserver/);

  const workspaceCss = readFileSync(resolve(STUDIO_SRC, 'ui/workspace-ia.css'), 'utf8');
  assert.match(workspaceCss, /\.studio\.ia-3panel \.document-tab-strip[\s\S]*overflow-y:\s*hidden;/);

  const historyBar = readFileSync(resolve(STUDIO_SRC, 'ui/FeatureHistoryBar.tsx'), 'utf8');
  assert.doesNotMatch(historyBar, /aria-label="Show history step names"/);
  assert.match(historyBar, /t\('historyBar\.showStepNamesAria'\)/);
  assert.match(historyBar, /t\('historyBar\.rolledBackTo'/);
  assert.equal(studioT('ko', 'historyBar.showStepNamesAria'), '히스토리 단계 이름 표시');
  assert.equal(studioT('en', 'historyBar.showStepNamesAria'), 'Show history step names');
});

test('#1009: settings, export, import, and collab dialogs/sections wire ARIA roles, Escape dismiss, and i18n', () => {
  const navPrefs = readFileSync(resolve(STUDIO_SRC, 'ui/NavigationPreferencesDialog.tsx'), 'utf8');
  assert.match(navPrefs, /role="dialog"/);
  assert.match(navPrefs, /aria-modal="true"/);
  assert.match(navPrefs, /event\.key === 'Escape'/);

  const shortcutHelp = readFileSync(resolve(STUDIO_SRC, 'ui/ShortcutHelp.tsx'), 'utf8');
  assert.match(shortcutHelp, /role="dialog"/);
  assert.match(shortcutHelp, /aria-modal="true"/);

  const keymapPanel = readFileSync(resolve(STUDIO_SRC, 'ui/KeymapPreferencesPanel.tsx'), 'utf8');
  assert.match(keymapPanel, /useStudioT\(/);
  assert.match(keymapPanel, /role="tabpanel"/);
  assert.match(keymapPanel, /t\('keymap\.presetTitle'\)/);

  const gesturePanel = readFileSync(resolve(STUDIO_SRC, 'ui/MouseGesturePreferencesPanel.tsx'), 'utf8');
  assert.match(gesturePanel, /role="tabpanel"/);

  const glbExport = readFileSync(resolve(STUDIO_SRC, 'ui/GlbExportSection.tsx'), 'utf8');
  assert.match(glbExport, /useStudioT\(/);
  assert.match(glbExport, /t\('glbExport\.downloadBtn'\)/);

  const dxfImport = readFileSync(resolve(STUDIO_SRC, 'files/DxfImportDialog.tsx'), 'utf8');
  assert.match(dxfImport, /useStudioT\(/);
  assert.match(dxfImport, /role="dialog"/);
  assert.match(dxfImport, /aria-modal="true"/);
  assert.match(dxfImport, /t\('dxfImport\.confirmExtrude'\)/);

  const liveCollab = readFileSync(resolve(STUDIO_SRC, 'ui/LiveCollabRoomSection.tsx'), 'utf8');
  assert.match(liveCollab, /useStudioT\(/);
  assert.match(liveCollab, /t\('collab\.liveRoomTitle'\)/);

  const spatialPin = readFileSync(resolve(STUDIO_SRC, 'ui/SpatialPinPrompt.tsx'), 'utf8');
  assert.match(spatialPin, /useStudioT\(/);
  assert.match(spatialPin, /role="dialog"/);
  assert.match(spatialPin, /t\('spatialPin\.title'\)/);

  const collabBar = readFileSync(resolve(STUDIO_SRC, 'ui/CollabRoomBar.tsx'), 'utf8');
  assert.match(collabBar, /event\.key === 'Escape'/);
  assert.match(collabBar, /role="dialog"/);
  assert.match(collabBar, /t\('collab\.drawerTitle'\)/);
});

test('Wave 51B polish: additive boss linear-feature-pattern uses Feature pattern label instead of Cut pattern', () => {
  assert.equal(studioT('ko', 'cmd.linearCutPattern'), '선형 피처 패턴');
  assert.equal(studioT('ko', 'history.feature.linearFeaturePattern'), '선형 피처 패턴');
  assert.equal(studioT('en', 'history.feature.linearFeaturePattern'), 'Linear feature pattern');

  const baseNodes = [
    { kind: 'box', size: [40, 20, 10] },
    { kind: 'cylinder', radius: 3, height: 5 },
    { kind: 'union', a: { node: 0, side: 'solid' }, b: { node: 1, side: 'solid' } },
  ] as any;
  const before = { version: 1, parameters: {}, nodes: baseNodes } as any;
  const afterBoss = {
    version: 1,
    parameters: {},
    nodes: [
      ...baseNodes,
      { kind: 'linear-feature-pattern', parent: { node: 2, side: 'solid' }, axis: 'x', spacing: 10, count: 3 },
    ],
  } as any;
  assert.equal(describeHistoryAction(before, afterBoss, 'en'), 'Linear feature pattern');
  assert.equal(describeHistoryAction(before, afterBoss, 'ko'), '선형 피처 패턴');

  const cutBase = [
    { kind: 'box', size: [40, 20, 10] },
    { kind: 'cylinder', radius: 3, height: 12 },
    { kind: 'difference', a: { node: 0, side: 'solid' }, b: { node: 1, side: 'solid' } },
  ] as any;
  const afterCut = {
    version: 1,
    parameters: {},
    nodes: [
      ...cutBase,
      { kind: 'linear-feature-pattern', parent: { node: 2, side: 'solid' }, axis: 'x', spacing: 10, count: 3 },
    ],
  } as any;
  assert.equal(describeHistoryAction({ version: 1, parameters: {}, nodes: cutBase } as any, afterCut, 'en'), 'Linear cut pattern');
  assert.equal(describeHistoryAction({ version: 1, parameters: {}, nodes: cutBase } as any, afterCut, 'ko'), '선형 컷 패턴');
});

test('#922: MeshFileDialogs, ProductionSheetControls, and ModelTools wire useStudioT() for KO labels, tooltips, and aria-labels', () => {
  const meshDialogKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(MeshFileDialogs, {
        controller: {
          meshAsk: { name: 'bracket', format: 'STL', unit: 'mm' },
          setMeshAsk: () => {},
          meshInUnit: { size: [40, 20, 10] },
          openMesh: async () => {},
          repairAsk: null,
          setRepairAsk: () => {},
          stage: null,
          checkRepair: async () => {},
          applyRepair: async () => {},
          openMeshNode: async () => {},
          removeRepair: () => {},
          highlightedDefectCategory: null,
          highlightedHoleIndex: null,
          toggleDefectCategory: () => {},
          toggleHoleHighlight: () => {},
        } as any,
      }),
    ),
  );
  assert.match(meshDialogKo, /aria-label="메시 단위"/);
  assert.match(meshDialogKo, /bracket\.stl 열기: 어떤 단위로 가져올까요\?/);
  assert.match(meshDialogKo, />열기</);
  assert.match(meshDialogKo, />취소</);

  const prodKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ProductionSheetControls, {
        views: null,
        config: {
          ...DEFAULT_PROJECTION_EXPORT_CONFIG,
          bom: { ...DEFAULT_PROJECTION_EXPORT_CONFIG.bom, enabled: true },
        },
        onChange: () => {},
        onExportPdf: () => {},
        onExportDxf: () => {},
      }),
    ),
  );
  assert.match(prodKo, /aria-label="제작 도면 시트 제어"/);
  assert.match(prodKo, /aria-label="ISO 128 재질 단면 해칭"/);
  assert.match(prodKo, /aria-label="시트 BOM 표 전환"/);
  assert.match(prodKo, />레이어 DXF</);

  const modelToolsSrc = readFileSync(resolve(STUDIO_SRC, 'ui/ModelTools.tsx'), 'utf8');
  assert.doesNotMatch(modelToolsSrc, /aria-label=\{\`\$\{spec\.label\} options\`\}/);
  assert.doesNotMatch(modelToolsSrc, /ariaLabel=\{\`\$\{spec\.label\} menu\`\}/);
  assert.doesNotMatch(modelToolsSrc, /aria-label=\{\`Constraint: \$\{preset\.label\}\`\}/);
  assert.match(modelToolsSrc, /t\('ribbon\.splitMenuAria'/);
  assert.match(modelToolsSrc, /translate\('ribbon\.constraintAria'/);
  assert.equal(studioT('ko', 'ribbon.constraintAria', { label: '일치' }), '구속: 일치');
  assert.equal(studioT('ko', 'ribbon.splitMenuAria', { label: '돌출' }), '돌출 메뉴');
});

test('#976: compact left tree default width, Simulate/Render AI Chat auto-close at 1280px, and non-overlapping recovery badge', () => {
  assert.equal(LEFT_PANEL_WIDTH, 240);
  assert.equal(shouldAutoCloseChatOnWorkspaceChange('Simulate', 1280, 0), true);
  assert.equal(shouldAutoCloseChatOnWorkspaceChange('Render', 1280, 0), true);
  assert.equal(shouldAutoCloseChatOnWorkspaceChange('Draw', 1280, 0), true);
  assert.equal(shouldAutoCloseChatOnWorkspaceChange('Manufacture', 1280, 0), true);
  assert.equal(shouldAutoCloseChatOnWorkspaceChange('Manufacture', 1600, 0), false);
  assert.equal(shouldAutoCloseChatOnWorkspaceChange('Design', 1280, 0), false);
  assert.equal(shouldAutoCloseChatOnWorkspaceChange('Simulate', 1280, 1), false);

  const hudCss = readFileSync(resolve(STUDIO_SRC, 'ui/viewport-hud-layout.css'), 'utf8');
  assert.match(hudCss, /\.studio\.ia-3panel \[data-recovery-reopen='true'\]\s*\{[\s\S]*?right:\s*calc\(var\(--inspector-open-w,\s*16px\)\s*\+\s*12px\)/);
  assert.match(hudCss, /\.studio\.ia-3panel \.view-cube\s*\{\s*top:\s*10px;\s*right:\s*14px;/);
});

test('#970: Drawing tool rail localizes all 8 button titles/aria-labels, disabled CSV explains why, selects avoid truncation, and Esc clears hover', () => {
  const koT = (key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars);
  const railKo = renderToStaticMarkup(
    createElement(DrawingToolRailView, {
      tool: 'select',
      openGroup: null,
      lastByGroup: {},
      onOpenGroupChange: () => {},
      onSelectTool: () => {},
      onOpenShortcutHelp: () => {},
      onFitSheet: () => {},
      t: koT,
    }),
  );
  assert.match(railKo, /aria-label="도면 주석 도구"/);
  const buttons = railKo.match(/<button\b[^>]*>/g) ?? [];
  assert.equal(buttons.length, 8);
  for (const btn of buttons) {
    assert.match(btn, /\btitle="[^"]+"/);
    assert.match(btn, /\baria-label="[^"]+"/);
    assert.doesNotMatch(btn, /\baria-label="(Select|Dimension|GD&amp;T &amp; Datum|Centerlines &amp; Marks|Views &amp; Tables|Note|Drawing keyboard shortcuts|Fit sheet)"/);
  }

  const exportKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ExportActions, {
        canExportDimensionCsv: false,
        exportDimensionCsv: () => {},
        canExportInspectionCsv: false,
        exportInspectionCsv: () => {},
        sheet: null,
        canExportPdf: false,
        layout: null,
        views: null,
        cuts: [],
        settings: { sheet: 'A4', projection: 'third', hidden: true } as any,
        dxfVersion: 'AC1015',
        setDxfVersion: () => {},
        dxfCut: undefined,
        setDxfSection: () => {},
        confirmation: null,
        exportSvg: () => {},
        exportPdf: () => {},
        exportDxf: () => {},
        exportSectionDxf: () => {},
        projectionExport: {
          config: DEFAULT_PROJECTION_EXPORT_CONFIG,
          onChange: () => {},
          stats: null,
          exportPdf: () => {},
          exportDxf: () => {},
        },
      }),
    ),
  );
  assert.match(exportKo, /title="치수, 공차 또는 검사 항목을 먼저 추가해야 검사 CSV를 내보낼 수 있습니다"/);
  assert.match(exportKo, /min-w-\[148px\]/);

  const prodKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ProductionSheetControls, {
        views: null,
        config: {
          ...DEFAULT_PROJECTION_EXPORT_CONFIG,
          detailView: { ...DEFAULT_PROJECTION_EXPORT_CONFIG.detailView, enabled: true },
        },
        onChange: () => {},
      }),
    ),
  );
  assert.match(prodKo, /min-w-\[72px\]/);
  assert.doesNotMatch(prodKo, /\bw-14\b/);

  const sheetSettingsSrc = readFileSync(resolve(STUDIO_SRC, 'ui/drawing/SheetSettings.tsx'), 'utf8');
  assert.match(sheetSettingsSrc, /data-sheet-section="views-and-tables"/);
  assert.match(sheetSettingsSrc, /data-sheet-section="surface-roughness"/);

  const dwSrc = readFileSync(resolve(STUDIO_SRC, 'ui/DrawingWorkspace.tsx'), 'utf8');
  assert.match(dwSrc, /if \(matchedCmd === 'drawing\.cancel' \|\| e\.key === 'Escape'\)[\s\S]*?setHover\(null\);/);
});

test('#1008: TemplateGalleryModal exposes dialog ARIA semantics and Korean i18n for categories and quickstart cards', () => {
  const modalSrc = readFileSync(resolve(STUDIO_SRC, 'ui/TemplateGalleryModal.tsx'), 'utf8');
  assert.match(modalSrc, /role="dialog"/);
  assert.match(modalSrc, /aria-modal="true"/);
  assert.match(modalSrc, /aria-label=\{t\('templates\.title'\)\}/);
  assert.match(modalSrc, /event\.key === 'Escape'/);
  assert.doesNotMatch(modalSrc, /role="menu"\s+aria-label="Templates"/);

  const koTabs = getLocalizedTemplateCategoryTabs('ko');
  assert.deepEqual(
    koTabs.map(tab => tab.label),
    ['전체', '파라메트릭 파트', '어셈블리', '샘플 · 로봇', '기본 · 저장됨'],
  );

  const koCards = getLocalizedQuickstartCards('ko');
  assert.deepEqual(
    koCards.map(card => card.title),
    ['NEMA-17 모터 브래킷', '센서 보드 인클로저', 'STEP / DXF / IGES 가져오기', '빈 스케치'],
  );
  for (const card of koCards) {
    assert.match(card.subtitle, /[가-힣]/);
    assert.match(card.badge, /[가-힣]/);
  }
});

test('#921: Design ribbon prefers compact short labels and disabled ToolButton exposes native title reason fallback', () => {
  const enT = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('en', key, vars)) as Parameters<typeof localizedRibbonLabel>[1];
  const koT = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof localizedRibbonLabel>[1];

  const hollowCmd = commands.find(c => c.id === 'hollow')!;
  const splitBedCmd = commands.find(c => c.id === 'split-bed')!;
  const latticeCmd = commands.find(c => c.id === 'lattice')!;
  assert.ok(hollowCmd && splitBedCmd && latticeCmd);

  assert.equal(localizedRibbonLabel(hollowCmd, enT), 'Hollow');
  assert.equal(localizedRibbonLabel(splitBedCmd, enT), 'Split Bed');
  assert.equal(localizedRibbonLabel(latticeCmd, enT), 'Lattice');
  assert.equal(localizedRibbonLabel(hollowCmd, koT), '속 비우기');
  assert.equal(localizedRibbonLabel(splitBedCmd, koT), '베드 분할');
  assert.equal(localizedRibbonLabel(latticeCmd, koT), '격자');

  // Full descriptive label remains intact for tooltips and aria-label
  assert.equal(localizedCommandTooltipLabel(hollowCmd, enT), 'Hollow for printing');
  assert.equal(localizedCommandTooltipLabel(splitBedCmd, enT), 'Split to fit the bed');

  const disabledTileHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(ToolButton, {
        c: hollowCmd,
        ok: false,
        reason: 'Select a solid body first.',
        on: false,
        stacked: true,
        strictDisabled: true,
        onStart: () => {},
        onDragStart: () => {},
        onDragEnd: () => {},
      }),
    ),
  );
  assert.match(disabledTileHtml, /\bdisabled=""/);
  assert.match(disabledTileHtml, /aria-label="Hollow for printing"/);
  assert.match(disabledTileHtml, /data-tip-off="[^"]+"/);
  assert.match(disabledTileHtml, /title="[^"]+"/);

  const rawIconBtnHtml = renderToStaticMarkup(
    createElement(ToolIconButton, {
      disabled: true,
      'aria-label': 'Split to fit the bed',
      'data-tip-off': 'Select a solid body first.',
    } as Parameters<typeof ToolIconButton>[0]),
  );
  assert.match(rawIconBtnHtml, /title="Select a solid body first\."/);
  assert.match(rawIconBtnHtml, /aria-label="Split to fit the bed"/);
});

test('#931: workspace error formatter localizes EN/KO errors with hints, strips stack traces/CAM_ERR, and wires CAM/FEA/Render/Draw', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: missing=${parity.missingInTarget.join(',')}`);

  const geomEn = formatWorkspaceErrorStructured(new Error('Empty solid: no faces to mesh\n    at evalSolid (kernel.ts:42:10)'), 'fea', 'en');
  assert.equal(geomEn.category, 'invalid-geometry');
  assert.doesNotMatch(geomEn.message, /kernel\.ts|at evalSolid/);
  assert.match(geomEn.title, /Geometry/i);

  const geomKo = formatWorkspaceErrorStructured(new Error('Could not bind clamped/loaded faces on FEA mesh.'), 'fea', 'ko');
  assert.equal(geomKo.category, 'invalid-geometry');
  assert.match(geomKo.message, /[가-힣]/);

  const gpuEn = formatWorkspaceErrorStructured(new Error('WebGPU adapter unavailable'), 'render', 'en');
  assert.equal(gpuEn.category, 'unsupported-renderer');
  assert.match(gpuEn.hint, /Raster/i);

  const timeoutKo = formatWorkspaceErrorStructured(new Error('Request timed out after 5000ms'), 'drawing', 'ko');
  assert.equal(timeoutKo.category, 'timeout-cancelled');
  assert.match(timeoutKo.message, /[가-힣]/);

  const camFallback = formatWorkspaceError(new Error('CAM_ERR unexpected failure\n    at runCam (cam.ts:10:2)'), 'cam-25d', 'en');
  assert.doesNotMatch(camFallback, /CAM_ERR|cam\.ts/);
  assert.match(camFallback, /2\.5D milling toolpath/i);

  const cam25dSrc = readFileSync(resolve(STUDIO_SRC, 'ui/camToolpath25dPanelModel.ts'), 'utf8');
  assert.doesNotMatch(cam25dSrc, /CAM_ERR/);
  assert.match(cam25dSrc, /formatWorkspaceError\(/);

  for (const rel of [
    'ui/camDrillCyclePanelModel.ts',
    'ui/fiveAxisCamPanelModel.ts',
    'ui/liveHexFeaPanelModel.ts',
    'ui/RenderPanel.tsx',
    'ui/useDrawingSheet.ts',
  ]) {
    const src = readFileSync(resolve(STUDIO_SRC, rel), 'utf8');
    assert.match(src, /formatWorkspaceError\(/, `${rel} must format caught errors via formatWorkspaceError`);
  }
});

test('#928: Simulate/FEA/Fatigue panels (StructuralFeaLabPanel, Tet4WgslFeaSection, LiveHexFeaSection, RainflowFatigueSection) wire useStudioT() with KO i18n and <40KB shard', () => {
  const enShardPath = resolve(STUDIO_SRC, 'i18n/locales/en/simulate-fea.json');
  const koShardPath = resolve(STUDIO_SRC, 'i18n/locales/ko/simulate-fea.json');
  assert.ok(statSync(enShardPath).size < 40 * 1024, 'en/simulate-fea.json must be < 40 KB');
  assert.ok(statSync(koShardPath).size < 40 * 1024, 'ko/simulate-fea.json must be < 40 KB');

  const enShard = JSON.parse(readFileSync(enShardPath, 'utf8')) as Record<string, string>;
  const koShard = JSON.parse(readFileSync(koShardPath, 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(koShard).sort(), Object.keys(enShard).sort());

  for (const rel of [
    'ui/StructuralFeaLabPanel.tsx',
    'ui/Tet4WgslFeaSection.tsx',
    'ui/LiveHexFeaSection.tsx',
    'ui/RainflowFatigueSection.tsx',
  ]) {
    const src = readFileSync(resolve(STUDIO_SRC, rel), 'utf8');
    assert.match(src, /useStudioT\(/, `${rel} must wire useStudioT()`);
  }

  const doc = emptyDoc();
  const labKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(StructuralFeaLabPanel, { doc, onCommit: () => true }),
    ),
  );
  assert.match(labKo, /매트릭스-프리 구조 FEA/);
  assert.match(labKo, />피로</);
  assert.match(labKo, />응력</);
  assert.match(labKo, />판·보</);
  assert.match(labKo, />FEA 검증 스위트 실행</);
  assert.doesNotMatch(labKo, /Matrix-Free Structural FEA|Run FEA Suite/);

  const tet4Ko = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(Tet4WgslFeaSection)),
  );
  assert.match(tet4Ko, /요소 정식화/);
  assert.match(tet4Ko, /aria-label="FEA 요소 정식화"/);
  assert.match(tet4Ko, /워크그룹 크기/);
  assert.match(tet4Ko, /FEA Matvec 다운로드 \(\.wgsl\)/);
  assert.doesNotMatch(tet4Ko, /Element Formulation|Workgroup Size|Download FEA Matvec/);

  const liveHexKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(LiveHexFeaSection, { doc })),
  );
  assert.match(liveHexKo, /실시간 HEX8 구조 FEA 솔버/);
  assert.match(liveHexKo, /합금 \/ 폴리머/);
  assert.match(liveHexKo, /aria-label="실시간 HEX8 FEA 재질"/);
  assert.match(liveHexKo, />등각 뷰</);
  assert.match(liveHexKo, />측면 X-Z 뷰</);
  assert.doesNotMatch(liveHexKo, /Live Hex8 Structural FEA Solver|Alloy \/ Polymer|Isometric View|Side X-Z View/);

  const rainflowKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(RainflowFatigueSection)),
  );
  assert.match(rainflowKo, /ASTM E1049 레인플로우 &amp; 마이너 손상/);
  assert.match(rainflowKo, /하중 이력 스펙트럼/);
  assert.match(rainflowKo, /aria-label="레인플로우 하중 스펙트럼 프리셋"/);
  assert.match(rainflowKo, /완전 사이클/);
  assert.doesNotMatch(rainflowKo, /Load History Spectrum|Full Cycles|Half Cycles/);
});

test('#927: Manufacture CAM / Nesting / MCP Setup / Nested / Baseline 10 TSX files wire useStudioT() with KO i18n and <40KB shard', async () => {
  const enShardPath = resolve(STUDIO_SRC, 'i18n/locales/en/manufacture-cam.json');
  const koShardPath = resolve(STUDIO_SRC, 'i18n/locales/ko/manufacture-cam.json');
  assert.ok(statSync(enShardPath).size < 40 * 1024, 'en/manufacture-cam.json must be < 40 KB');
  assert.ok(statSync(koShardPath).size < 40 * 1024, 'ko/manufacture-cam.json must be < 40 KB');

  const enShard = JSON.parse(readFileSync(enShardPath, 'utf8')) as Record<string, string>;
  const koShard = JSON.parse(readFileSync(koShardPath, 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(koShard).sort(), Object.keys(enShard).sort());

  const extractPlaceholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(enShard)) {
    assert.ok(enShard[key].trim().length > 0, `empty EN value for ${key}`);
    assert.ok(koShard[key].trim().length > 0, `empty KO value for ${key}`);
    assert.deepEqual(
      extractPlaceholders(koShard[key]),
      extractPlaceholders(enShard[key]),
      `placeholder mismatch for ${key}`,
    );
  }

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: missing=${parity.missingInTarget.join(',')}`);

  const targetFiles = [
    'ui/ManufactureCamAdvancedPanel.tsx',
    'ui/SheetMetalNestingLabPanel.tsx',
    'ui/AgentMcpSetupDialog.tsx',
    'ui/CamToolpath25dSection.tsx',
    'ui/FiveAxisCamSection.tsx',
    'ui/LiveSheetNestSection.tsx',
    'ui/CamDrillCycleSection.tsx',
    'ui/NestedRequirementReadout.tsx',
    'ui/NestedPartPanel.tsx',
    'ui/NoteBaselineStatus.tsx',
  ];
  for (const rel of targetFiles) {
    const src = readFileSync(resolve(STUDIO_SRC, rel), 'utf8');
    assert.match(src, /useStudioT\(/, `${rel} must wire useStudioT()`);
    assert.doesNotMatch(src, /locale\s*===\s*'ko'/, `${rel} must not use inline locale === 'ko'`);
    assert.doesNotMatch(src, /<details[\s>]/, `${rel} must not use raw <details>`);
  }

  const doc = emptyDoc();

  // 1. AgentMcpSetupDialog KO SSR spot-check (and key verification for portal-rendered dialog)
  const mcpKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(AgentMcpSetupDialog, { open: true, onClose: () => {} }),
    ),
  );
  if (mcpKo.includes('data-agent-mcp-setup-dialog')) {
    assert.match(mcpKo, /외부 AI 에이전트 연결 \(MCP\)/);
    assert.match(mcpKo, /원클릭 CLI 명령/);
    assert.doesNotMatch(mcpKo, /Connect External AI Agent \(MCP\)|1-Click CLI Command/);
  } else {
    assert.equal(studioT('ko', 'mcpSetup.title'), '외부 AI 에이전트 연결 (MCP)');
    assert.equal(studioT('ko', 'mcpSetup.cliCommandTitle'), '원클릭 CLI 명령');
    assert.equal(studioT('ko', 'mcpSetup.done'), '완료');
  }

  // 2. NestedRequirementReadout KO SSR spot-check
  const reqKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(NestedRequirementReadout, { doc, part: 'sub/p1', evaluate: async () => null }),
    ),
  );
  assert.match(reqKo, /aria-label="로컬 요구사항"/);
  assert.match(reqKo, />로컬 요구사항</);
  assert.match(reqKo, />확인 중…</);
  assert.doesNotMatch(reqKo, /LOCAL REQUIREMENTS|Checking…/);

  // 3. NestedPartPanel KO SSR spot-check
  const nestedKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(NestedPartPanel, {
        doc,
        card: {
          title: 'Bracket',
          path: 'sub/bracket',
          bodies: 1,
          pending: false,
          unavailable: false,
          volume: 1200,
          worldBounds: { min: [0, 0, 0], max: [20, 10, 6] },
          part: { id: 'brk', rev: 'A' },
          hasRequirements: false,
          placement: { in: 'SubA', position: [1, 2, 3], rotation: [0, 0, 0] },
          host: { id: 'sub', name: 'SubA' },
        },
        onEditHostInPlace: () => {},
      }),
    ),
  );
  assert.match(nestedKo, /aria-label="하위 어셈블리 파트"/);
  assert.match(nestedKo, />하위 어셈블리 내 파트</);
  assert.match(nestedKo, /SubA 제자리 편집/);
  assert.match(nestedKo, /위치 \(mm\)/);
  assert.doesNotMatch(nestedKo, /PART IN SUB-ASSEMBLY|Edit SubA in place/);

  // 4. NoteBaselineStatus KO SSR spot-check
  const partDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nextId: 2,
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [10, 5] },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 2 },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
  };
  const assyDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    nodes: [],
    parameters: {},
    outputs: {},
    nextId: 0,
    instances: [{ id: 'p1', name: 'p1', doc: structuredClone(partDoc), position: [0, 0, 0], rotation: [0, 0, 0] }],
  };
  const bomView: BomView = { parts: [{ id: 'p1', name: 'p1', material: null, mass: 1, library: null, shape: 'box' }] };
  const drafted = draftBaseline(assyDoc, deriveBom(bomView), bomView);
  const rev = await moveBaseline(drafted.doc, drafted.baseline.id, 'review', userToken('2026-12-01T00:00:00Z'));
  const approved = (await moveBaseline(rev.doc, drafted.baseline.id, 'approved', userToken('2026-12-01T00:00:00Z'))).doc;
  const baselineKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(NoteBaselineStatus, { doc: approved })),
  );
  assert.match(baselineKo, /aria-label="저장된 승인 기록 상태"/);
  assert.match(baselineKo, /기록 무결성 정상; 고정된 파트 입력 및 인터페이스가 일치합니다\./);
  assert.match(baselineKo, /검증 범위/);
  assert.doesNotMatch(baselineKo, /Saved approval record status|Verification scope/);

  // 5. ManufactureCamAdvancedPanel KO SSR spot-check
  const mockBody = {
    id: 'b1',
    name: 'b1',
    mesh: {
      vertices: new Float32Array([0, 0, 0, 40, 0, 0, 40, 30, 20]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
      bounds: { min: [0, 0, 0], max: [40, 30, 20] },
      faces: [],
    },
  } as unknown as BodyResult;
  const camAdvKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(ManufactureCamAdvancedPanel, { bodies: [mockBody] }),
    ),
  );
  assert.match(camAdvKo, /data-mfg-cam-advanced="true"/);
  assert.match(camAdvKo, /[가-힣]/);
  assert.doesNotMatch(camAdvKo, /Advanced CAM Calculators|Workholding · 5-Axis RTCP/);

  // 6. SheetMetalNestingLabPanel, CamToolpath25dSection, FiveAxisCamSection, LiveSheetNestSection, CamDrillCycleSection KO SSR spot-checks
  const sheetLabKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(SheetMetalNestingLabPanel, { doc, onCommit: () => true })),
  );
  assert.match(sheetLabKo, /판금 릴리프 &amp; 2D 네스팅/);
  assert.match(sheetLabKo, /판금·네스팅 검증 스위트 실행/);
  assert.doesNotMatch(sheetLabKo, /SHEET METAL RELIEF|Run Sheet &amp; Nesting Suite/);

  const cam25dKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(CamToolpath25dSection, { doc })),
  );
  assert.match(cam25dKo, /2\.5D CNC 밀링 &amp; ISO G-code/);
  assert.match(cam25dKo, /XY 툴패스 미리보기/);
  assert.doesNotMatch(cam25dKo, /Machining Operation|XY Toolpath Preview/);

  const fiveAxisKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(FiveAxisCamSection)),
  );
  assert.match(fiveAxisKo, /5축 스와프 &amp; RTCP 포스트/);
  assert.match(fiveAxisKo, /임펠러 \/ 블리스크 형상/);
  assert.doesNotMatch(fiveAxisKo, /Impeller \/ Blisk Geometry|Holder Clear/);

  const liveNestKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(LiveSheetNestSection)),
  );
  assert.match(liveNestKo, /2D 레이저 판재 네스팅 &amp; DXF/);
  assert.match(liveNestKo, /네스팅 레이저 DXF 내보내기 \(\.dxf\)/);
  assert.doesNotMatch(liveNestKo, /Stock Sheet Blank|Export Nested Laser DXF/);

  const drillKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(CamDrillCycleSection)),
  );
  assert.match(drillKo, /CNC 펙 \/ 심공 드릴링/);
  assert.match(drillKo, /홀 패턴 프리셋/);
  assert.doesNotMatch(drillKo, /Hole Pattern Preset|Nearest-Neighbor Path OPT/);
});

test('#930 Part 1: Drawing / Tolerance / GD&T / Interchange 10 TSX files wire useStudioT() with KO i18n and <40KB draw-gdt.json shard', () => {
  const enShardPath = resolve(STUDIO_SRC, 'i18n/locales/en/draw-gdt.json');
  const koShardPath = resolve(STUDIO_SRC, 'i18n/locales/ko/draw-gdt.json');
  assert.ok(statSync(enShardPath).size < 40 * 1024, 'en/draw-gdt.json must be < 40 KB');
  assert.ok(statSync(koShardPath).size < 40 * 1024, 'ko/draw-gdt.json must be < 40 KB');

  const enShard = JSON.parse(readFileSync(enShardPath, 'utf8')) as Record<string, string>;
  const koShard = JSON.parse(readFileSync(koShardPath, 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(koShard).sort(), Object.keys(enShard).sort());

  const extractPlaceholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(enShard)) {
    assert.ok(enShard[key].trim().length > 0, `empty EN value for ${key}`);
    assert.ok(koShard[key].trim().length > 0, `empty KO value for ${key}`);
    assert.deepEqual(
      extractPlaceholders(koShard[key]),
      extractPlaceholders(enShard[key]),
      `placeholder mismatch for ${key}`,
    );
  }

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: missing=${parity.missingInTarget.join(',')}`);

  const targetFiles = [
    'ui/ToleranceStackUpLabPanel.tsx',
    'ui/AssociativeDrawingLabPanel.tsx',
    'ui/LiveDrawingInterchangeSection.tsx',
    'ui/ToleranceAllocationSection.tsx',
    'ui/GdtPatternPinSection.tsx',
    'ui/drawing/AnnotationLists.tsx',
    'ui/drawing/ExportActions.tsx',
    'ui/drawing/DimensionsList.tsx',
    'ui/drawing/BreakViewControl.tsx',
    'ui/drawing/DrawingToolRail.tsx',
  ];
  for (const rel of targetFiles) {
    const src = readFileSync(resolve(STUDIO_SRC, rel), 'utf8');
    assert.match(src, /useStudioT\(/, `${rel} must wire useStudioT()`);
    assert.doesNotMatch(src, /locale\s*===\s*'ko'/, `${rel} must not use inline locale === 'ko'`);
    assert.doesNotMatch(src, /<details[\s>]/, `${rel} must not use raw <details>`);
  }

  const doc = emptyDoc();

  // 1. ToleranceStackUpLabPanel KO SSR spot-check
  const tolLabKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(ToleranceStackUpLabPanel, { doc, onCommit: () => true })),
  );
  assert.match(tolLabKo, /3D 파라메트릭 공차 VSA/);
  assert.match(tolLabKo, />스택업</);
  assert.match(tolLabKo, />접합</);
  assert.match(tolLabKo, /파라메트릭 플랜지 불러오기 및 VSA 실행/);
  assert.doesNotMatch(tolLabKo, /Load Parametric Flange|Cetol|NX VSA/);

  // 2. AssociativeDrawingLabPanel KO SSR spot-check
  const assocDrawKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(AssociativeDrawingLabPanel, { doc, onCommit: () => true })),
  );
  assert.match(assocDrawKo, />라이브</);
  assert.match(assocDrawKo, />플랜지</);
  assert.match(assocDrawKo, />비교</);
  assert.match(assocDrawKo, /활성 모델 4면도 시트 및 DXF/);
  assert.doesNotMatch(assocDrawKo, /Active-Model 4-View Sheet/);

  // 3. LiveDrawingInterchangeSection KO SSR spot-check
  const liveDrawKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(LiveDrawingInterchangeSection, { doc })),
  );
  assert.match(liveDrawKo, />4면도</);
  assert.match(liveDrawKo, /시트 규격/);
  assert.match(liveDrawKo, /투영 규격/);
  assert.match(liveDrawKo, /DXF 내보내기/);
  assert.match(liveDrawKo, /다중 포맷 CAD 교환 감사/);
  assert.doesNotMatch(liveDrawKo, /Sheet Format|Projection Standard|Multi-Format CAD Interchange Audit/);

  // 4. ToleranceAllocationSection KO SSR spot-check
  const tolAllocKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(ToleranceAllocationSection)),
  );
  assert.match(tolAllocKo, /비용 최적 공차 배분 \(라그랑주\)/);
  assert.match(tolAllocKo, /어셈블리 스택업 프리셋/);
  assert.match(tolAllocKo, /목표 Cpk/);
  assert.match(tolAllocKo, />최적화 Cpk</);
  assert.doesNotMatch(tolAllocKo, /Cost-Optimal Tolerance Allocation|Assembly Stack-Up Preset|Baseline Stack/);

  // 5. GdtPatternPinSection KO SSR spot-check
  const gdtPinKo = renderToStaticMarkup(
    createElement(StudioLocaleProvider, { initialLocale: 'ko' }, createElement(GdtPatternPinSection)),
  );
  assert.match(gdtPinKo, /GD&amp;T 패턴 \(MMC\) 및 크로스 핀/);
  assert.match(gdtPinKo, /패턴 및 핀 프리셋/);
  assert.match(gdtPinKo, /위치 공차 Ø \(mm\)/);
  assert.match(gdtPinKo, /핀 전단 안전율/);
  assert.doesNotMatch(gdtPinKo, /Pattern &amp; Pin Preset|Pin Shear SF|Breakaway T/);

  // 6. BreakViewControl KO SSR spot-check (enabled state)
  const breakViewKo = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BreakViewControl, {
        views: null,
        value: { ...DEFAULT_PROJECTION_BREAK_VIEW, enabled: true, start: 10, end: 50, gap: 4 },
        onChange: () => {},
      }),
    ),
  );
  assert.match(breakViewKo, /aria-label="파단 뷰 ISO 128-24"/);
  assert.match(breakViewKo, /aria-label="파단 뷰 활성화"/);
  assert.match(breakViewKo, /aria-label="파단 뷰 방향"/);
  assert.match(breakViewKo, /수직 \(X 축소\)/);
  assert.match(breakViewKo, /지그재그/);
  assert.doesNotMatch(breakViewKo, /aria-label="Break View ISO 128-24"|Vertical \(shorten X\)/);
});

test('#930 Part 2 (Final): DrawingWorkspace & 13 ui/drawing TSX files wire useStudioT() with KO i18n, zero raw <details>, and <40KB draw-workspace.json shard', () => {
  const enShardPath = resolve(STUDIO_SRC, 'i18n/locales/en/draw-workspace.json');
  const koShardPath = resolve(STUDIO_SRC, 'i18n/locales/ko/draw-workspace.json');
  assert.ok(statSync(enShardPath).size < 40 * 1024, 'en/draw-workspace.json must be < 40 KB');
  assert.ok(statSync(koShardPath).size < 40 * 1024, 'ko/draw-workspace.json must be < 40 KB');

  const enShard = JSON.parse(readFileSync(enShardPath, 'utf8')) as Record<string, string>;
  const koShard = JSON.parse(readFileSync(koShardPath, 'utf8')) as Record<string, string>;
  assert.deepEqual(Object.keys(koShard).sort(), Object.keys(enShard).sort());

  const extractPlaceholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(enShard)) {
    assert.ok(enShard[key].trim().length > 0, `empty EN value for ${key}`);
    assert.ok(koShard[key].trim().length > 0, `empty KO value for ${key}`);
    assert.deepEqual(
      extractPlaceholders(koShard[key]),
      extractPlaceholders(enShard[key]),
      `placeholder mismatch for ${key}`,
    );
  }

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: missing=${parity.missingInTarget.join(',')}`);

  const targetFiles = [
    'ui/DrawingWorkspace.tsx',
    'ui/drawing/DrawingInspectorTabsBody.tsx',
    'ui/drawing/SheetSettings.tsx',
    'ui/drawing/DrawingMetadata.tsx',
    'ui/drawing/SheetSet.tsx',
    'ui/drawing/NotesList.tsx',
    'ui/drawing/IssuesList.tsx',
    'ui/drawing/ToleranceEditor.tsx',
    'ui/drawing/TolerancingList.tsx',
    'ui/drawing/ToleranceStack.tsx',
    'ui/drawing/DatumsEditor.tsx',
    'ui/drawing/DatumTargetsEditor.tsx',
    'ui/drawing/FrameEditor.tsx',
    'ui/drawing/StandaloneFramesEditor.tsx',
  ];
  for (const rel of targetFiles) {
    const src = readFileSync(resolve(STUDIO_SRC, rel), 'utf8');
    assert.match(src, /useStudioT\(/, `${rel} must wire useStudioT()`);
    assert.doesNotMatch(src, /locale\s*===\s*'ko'/, `${rel} must not use inline locale === 'ko'`);
    assert.doesNotMatch(src, /<details[\s>]/, `${rel} must not use raw <details>`);
  }

  // Spot-check key DrawingWorkspace & InspectorBody KO translations & aria-labels
  assert.equal(studioT('ko', 'drawWs.ws.fullSheet'), '전체 시트');
  assert.equal(studioT('ko', 'drawWs.ws.ariaWorkspace'), '도면');
  assert.equal(studioT('ko', 'drawWs.ws.ariaSheet'), '도면 시트');
  assert.equal(studioT('ko', 'drawWs.ws.ariaBreakPreview'), '파단 뷰 실시간 SVG 미리보기');
  assert.equal(studioT('ko', 'drawWs.body.ariaNoteEndpointSelect'), '주석 끝점 선택');
  assert.equal(studioT('ko', 'drawWs.body.cancelNoteEndpointSelect'), '주석 끝점 선택 취소');

  const settings = defaultDrawing();
  const wrapKo = (node: ReturnType<typeof createElement>) =>
    renderToStaticMarkup(createElement(StudioLocaleProvider, { initialLocale: 'ko' }, node));

  // IssuesList KO SSR spot-check
  const issuesKo = wrapKo(
    createElement(IssuesList, {
      issues: [],
      scope: { kind: 'part' },
      views: {} as any,
      fixIssue: () => {},
      fixEvery: () => {},
      onSelectDimension: () => {},
      onSelectTarget: () => {},
    }),
  );
  assert.match(issuesKo, /이슈/);
  assert.match(issuesKo, /모든 검사 통과/);
  assert.match(issuesKo, /aria-label="도면 이슈"/);
  assert.doesNotMatch(issuesKo, /All checks passed|aria-label="Drawing issues"/);

  // ToleranceEditor KO SSR spot-check
  const tolKo = wrapKo(
    createElement(ToleranceEditor, {
      selDim: {
        id: 'D1',
        kind: 'linear',
        view: 'front',
        a: { edge: 'e1', at: 'end', near: [0, 0, 0] },
        b: { edge: 'e1', at: 'end', near: [10, 0, 0] },
        orient: 'horizontal',
        place: [5, 5],
        tol: { kind: 'deviation', upper: 0.1, lower: -0.1 },
      },
      settings,
      tolDraft: {},
      setTolDraft: () => {},
      commitDims: () => {},
      setMessage: () => {},
    }),
  );
  assert.match(tolKo, />공차</);
  assert.match(tolKo, /상한 \(mm\)/);
  assert.match(tolKo, /하한 \(mm\)/);
  assert.doesNotMatch(tolKo, /Upper \(mm\)|Lower \(mm\)/);

  // TolerancingList KO SSR spot-check
  const tolListKo = wrapKo(
    createElement(TolerancingList, {
      suggestions: [],
      settings,
      views: {} as any,
      onChange: () => {},
      acceptEvery: () => {},
    }),
  );
  assert.match(tolListKo, /공차 제안/);
  assert.match(tolListKo, /기하 공차 \(데이텀, 위치\)/);
  assert.doesNotMatch(tolListKo, /Nothing to suggest/);

  // DatumsEditor & StandaloneFramesEditor KO SSR spot-check
  const datumsKo = wrapKo(
    createElement(DatumsEditor, {
      settings,
      allDatums: [],
      availableViews: ['front', 'top'],
      views: null,
      scale: 1,
      onChange: () => {},
      onRefused: () => {},
    }),
  );
  assert.match(datumsKo, /aria-label="데이텀 피처"/);
  assert.match(datumsKo, /데이텀 피처 \(0\)/);

  const standaloneKo = wrapKo(
    createElement(StandaloneFramesEditor, {
      settings,
      availableViews: ['front'],
      selected: null,
      ready: true,
      onSelect: () => {},
      onAdd: () => {},
      onMove: () => {},
      onRemove: () => {},
    }),
  );
  assert.match(standaloneKo, /aria-label="독립 기하 공차 제어"/);
  assert.match(standaloneKo, /독립 프레임 추가/);

  // SheetTabs & SheetsMenu KO SSR spot-check
  const sheetTabsKo = wrapKo(
    createElement(SheetTabs, {
      whole: settings,
      current: 0,
      onSelect: () => {},
      onAdd: () => {},
    }),
  );
  assert.match(sheetTabsKo, /aria-label="시트 목록"/);
  assert.match(sheetTabsKo, /aria-label="시트 추가"/);

  const sheetsMenuKo = wrapKo(
    createElement(SheetsMenu, {
      whole: settings,
      current: 0,
      onChange: () => {},
    }),
  );
  assert.match(sheetsMenuKo, /aria-label="시트 목록"/);
  assert.doesNotMatch(sheetsMenuKo, /<details\b/);
});
