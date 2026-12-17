import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatTreeBodyDisplayName } from '../src/ui/BodyBrowserRows';
import { t as studioT } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
test('#874 [1]: formatTreeBodyDisplayName unwraps Base feature (<Inner>) cleanly while preserving regular names', () => {
  assert.equal(formatTreeBodyDisplayName('Base feature (Cavity Block (A-Side))'), 'Cavity Block (A-Side)');
  assert.equal(formatTreeBodyDisplayName('Base feature (Core Block (B-Side))'), 'Core Block (B-Side)');
  assert.equal(formatTreeBodyDisplayName('Base feature (Side-Core Slider)'), 'Side-Core Slider');
  assert.equal(formatTreeBodyDisplayName('Extrude 8'), 'Extrude 8');
  assert.equal(formatTreeBodyDisplayName('Base feature ()'), 'Base feature ()');
});

test('#874 [2]: VerificationLabsDrawer & MoldDesignLabPanel use narrow-dock-safe 2-col grids & full-width combobox', () => {
  const labsSrc = readFileSync(resolve(process.cwd(), 'src/ui/VerificationLabsDrawer.tsx'), 'utf8');
  const moldSrc = readFileSync(resolve(process.cwd(), 'src/ui/MoldDesignLabPanel.tsx'), 'utf8');

  assert.ok(labsSrc.includes('data-labs-category-grid="true"'));
  assert.ok(labsSrc.includes('grid grid-cols-2 gap-1'));
  assert.ok(labsSrc.includes('data-lab-stepper-row="true"'));
  assert.ok(labsSrc.includes('h-9 w-full min-w-0'));

  assert.ok(moldSrc.includes('data-mold-submode-grid="true"'));
  assert.ok(moldSrc.includes('data-mold-view-grid="true"'));
  assert.ok(!moldSrc.includes('grid grid-cols-4 gap-1'));
});

test('#874 [3]: Display popover max-height & bottom padding prevent clipping + full KO display/inspection i18n', () => {
  const cssSrc = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
  assert.ok(cssSrc.includes('max-height: min(560px, calc(100vh - 340px));'));
  assert.ok(cssSrc.includes('padding-bottom: 10px;'));

  assert.equal(studioT('ko', 'viewport.display.mode.shaded-with-edges'), '모서리 음영');
  assert.equal(studioT('ko', 'viewport.display.mode.technical'), '테크니컬 (구치)');
  assert.equal(studioT('ko', 'viewport.display.mode.wireframe'), '와이어프레임');
  assert.equal(studioT('ko', 'viewport.inspection.title'), '검사 뷰');
  assert.equal(studioT('ko', 'viewport.inspection.captureAll'), '전체 캡처');
  assert.equal(studioT('ko', 'viewport.inspection.restore'), '복원');
});

test('#874 [4]: Left tree, topbar, and ribbon KO i18n keys resolve cleanly with 100% EN/KO parity', () => {
  assert.equal(studioT('ko', 'tree.bodies'), '바디');
  assert.equal(studioT('ko', 'tree.sectionViews'), '단면 뷰');
  assert.equal(studioT('ko', 'tree.canvases'), '참조 캔버스');
  assert.equal(studioT('ko', 'tree.selectByProperties'), '속성으로 바디 선택');
  assert.equal(studioT('ko', 'tree.savedSelections', { count: 0 }), '저장된 바디 선택 (0)');
  assert.equal(studioT('ko', 'topbar.checks'), '점검');
  assert.equal(studioT('ko', 'topbar.templates'), '템플릿');
  assert.equal(studioT('ko', 'topbar.liveRoom'), '라이브 룸');
  assert.equal(studioT('ko', 'topbar.pinsCount', { count: 2 }), '핀 (2)');
  assert.equal(studioT('ko', 'ribbon.plastic'), '플라스틱');
  assert.equal(studioT('ko', 'ribbon.frames'), '프레임');
  assert.equal(studioT('ko', 'ribbon.group.create'), '생성');
  assert.equal(studioT('ko', 'ribbon.group.modify'), '수정');
  assert.equal(studioT('ko', 'ribbon.group.transformBool'), '변환 및 결합');

  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(koKeys, enKeys);
});
