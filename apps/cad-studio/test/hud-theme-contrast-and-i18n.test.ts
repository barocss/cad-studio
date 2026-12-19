import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CMD_LABEL_I18N_KEY, CMD_HINT_I18N_KEY } from '../src/ui/commandI18n';
import { HUD_CHOICE_LABEL_I18N, HUD_GUIDANCE_HINT_I18N, HUD_STEP_TEXT_I18N } from '../src/ui/hudLabelMaps';
import { t } from '../src/i18n/studioI18n';

const srcPath = (rel: string) => new URL(`../src/${rel}`, import.meta.url);

test('command HUD dialogs use defined theme surface/ink tokens overriding the undefined --studio-surface dark fallback', () => {
  const layoutCss = readFileSync(srcPath('ui/viewport-hud-layout.css'), 'utf8');
  assert.match(layoutCss, /\.studio\.ia-3panel \.stage > \.hud[\s\S]*?--studio-elevated/);
  assert.match(layoutCss, /\.studio\.ia-3panel \.stage > \.hud[\s\S]*?color:\s*var\(--studio-ink/);
  assert.match(layoutCss, /\.studio\.ia-3panel \.stage > \.hud \.hud-actions[\s\S]*?--studio-elevated/);
  assert.match(layoutCss, /\.hs-group-rename-input[\s\S]*?--studio-field/);
  assert.match(layoutCss, /\.history-groups-btn[\s\S]*?--ui-secondary/);
  assert.doesNotMatch(layoutCss, /#1d2129|#26282c|#1a1c20/);
});

test('Shell empty-selection banner and Per face dropdown option have EN/KO parity', () => {
  const shellHint = 'Select the faces to open (Shift-click for more), or a body to hollow closed.';
  assert.equal(HUD_CHOICE_LABEL_I18N['Per face'], 'hud.choice.perFace');
  assert.equal(HUD_STEP_TEXT_I18N[shellHint], 'hud.stepText.shellOpenFaces');
  assert.equal(HUD_GUIDANCE_HINT_I18N[shellHint], 'hud.stepText.shellOpenFaces');

  assert.equal(t('en', 'hud.choice.perFace'), 'Per face');
  assert.equal(t('ko', 'hud.choice.perFace'), '면별');
  assert.equal(t('en', 'hud.stepText.shellOpenFaces'), shellHint);
  assert.equal(t('ko', 'hud.stepText.shellOpenFaces'), '열어 둘 면을 선택하세요(추가 선택은 Shift-클릭). 또는 닫힌 채로 비우려면 바디를 선택하세요.');
});

test('Combine ribbon dropdown command IDs map to localized EN/KO labels with hint parity', () => {
  const pairs: ReadonlyArray<[string, string, string]> = [
    ['union', 'Union', '합치기'],
    ['difference', 'Subtract', '빼기'],
    ['subtract-keep-tool', 'Subtract (keep tool)', '빼기 (도구 유지)'],
    ['intersect', 'Intersect', '교차'],
  ];
  for (const [id, en, ko] of pairs) {
    const key = CMD_LABEL_I18N_KEY[id];
    assert.ok(key, `Missing CMD_LABEL_I18N_KEY for ${id}`);
    assert.ok(CMD_HINT_I18N_KEY[id], `Missing CMD_HINT_I18N_KEY for ${id}`);
    assert.equal(t('en', key), en);
    assert.equal(t('ko', key), ko);
  }
});

test('Hud modal aria-label uses localized hudTitle instead of hardcoded English Fillet/cmd.label', () => {
  const hud = readFileSync(srcPath('ui/Hud.tsx'), 'utf8');
  assert.match(hud, /role="dialog"\s+aria-label=\{hudTitle\}/);
  assert.doesNotMatch(hud, /const hudAriaLabel = active\.fillet \? 'Fillet'/);
  assert.match(hud, /background:\s*'var\(--studio-surface-muted\)'/);
  assert.equal(t('ko', 'cmd.fillet'), '필렛');
  assert.equal(t('ko', 'cmd.shell'), '쉘');
});
