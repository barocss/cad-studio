import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { checkOverlayI18nParity, overlayT } from '../src/i18n/overlayMenusI18n';
import { t as studioT } from '../src/i18n/studioI18n';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import { shouldDismissOverlayOnKey, shouldDismissOverlayOnPointerTarget } from '../src/ui/overlayDismiss';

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
