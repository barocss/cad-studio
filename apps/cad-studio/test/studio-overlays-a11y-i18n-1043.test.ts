import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { checkOverlayI18nParity, overlayT } from '../src/i18n/overlayMenusI18n';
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
