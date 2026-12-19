import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveCombineOperationTitleKey } from '../src/app/combineCommand';
import { awaitingSelectionGuidance } from '../src/app/useFeatureDiagnostic';
import { HUD_FIELD_LABEL_I18N } from '../src/ui/hudLabelMaps';
import { t } from '../src/i18n/studioI18n';

const srcPath = (rel: string) => new URL(`../src/${rel}`, import.meta.url);

test('DocumentTabStrip uses standard Icon SVGs instead of raw Unicode arrows/close tofu', () => {
  const source = readFileSync(srcPath('ui/DocumentTabStrip.tsx'), 'utf8');
  assert.doesNotMatch(source, /[✕←→]/);
  assert.match(source, /<Icon name="arrow_back" small className="h-3\.5 w-3\.5" \/>/);
  assert.match(source, /<Icon name="arrow_forward" small className="h-3\.5 w-3\.5" \/>/);
  assert.match(source, /<Icon name="close" small className="h-3\.5 w-3\.5" \/>/);
});

test('HandleValueBox localizes Spacing and mapped field labels via HUD_FIELD_LABEL_I18N', () => {
  const source = readFileSync(srcPath('viewport/HandleValueBox.tsx'), 'utf8');
  assert.match(source, /import \{ HUD_FIELD_LABEL_I18N \} from '\.\.\/ui\/hudLabelMaps';/);
  assert.match(source, /const labelKey = HUD_FIELD_LABEL_I18N\[label\];/);
  assert.match(source, /const localizedLabel = labelKey \? t\(labelKey\) : label;/);
  assert.match(source, /aria-label=\{`\$\{localizedLabel\} value`\}/);
  assert.match(source, /<span className="min-w-0 flex-1 truncate font-medium">\{localizedLabel\}<\/span>/);
  assert.match(source, /aria-label=\{localizedLabel\}/);
  assert.equal(HUD_FIELD_LABEL_I18N['Spacing'], 'hud.field.spacing');
  assert.equal(t('en', HUD_FIELD_LABEL_I18N['Spacing']), 'Spacing');
  assert.equal(t('ko', HUD_FIELD_LABEL_I18N['Spacing']), '간격');
});

test('viewport-hud-layout.css hides dismissed recovery reopen pill while command HUD dialog is open', () => {
  const css = readFileSync(srcPath('ui/viewport-hud-layout.css'), 'utf8');
  assert.match(
    css,
    /\.studio\.ia-3panel:has\(\.hud\[role='dialog'\]\)\s+\.toast-stack:has\(\[data-recovery-reopen='true'\]\):not\(:has\(\.toast\)\)\s*\{\s*display:\s*none;\s*\}/,
  );
});

test('resolveCombineOperationTitleKey dynamically maps union, difference, and intersect with EN/KO parity', () => {
  assert.equal(resolveCombineOperationTitleKey('union', 'union'), 'hud.choice.union');
  assert.equal(resolveCombineOperationTitleKey('union', 'difference'), 'hud.choice.subtract');
  assert.equal(resolveCombineOperationTitleKey('union', 'intersect'), 'hud.choice.intersect');
  assert.equal(resolveCombineOperationTitleKey('difference', undefined), 'hud.choice.subtract');
  assert.equal(resolveCombineOperationTitleKey('intersect', undefined), 'hud.choice.intersect');
  assert.equal(resolveCombineOperationTitleKey('extrude', 'difference'), null);

  assert.equal(t('en', 'hud.choice.union'), 'Union');
  assert.equal(t('ko', 'hud.choice.union'), '합치기');
  assert.equal(t('en', 'hud.choice.subtract'), 'Subtract');
  assert.equal(t('ko', 'hud.choice.subtract'), '빼기');
  assert.equal(t('en', 'hud.choice.intersect'), 'Intersect');
  assert.equal(t('ko', 'hud.choice.intersect'), '교차');

  const hud = readFileSync(srcPath('ui/Hud.tsx'), 'utf8');
  assert.match(hud, /resolveCombineOperationTitleKey\(active\.cmd\.id, active\.values\.op\)/);
});

test('Shell blocks Apply when neither face nor body is selected while preserving closed-body Shell', () => {
  assert.deepEqual(awaitingSelectionGuidance('shell', { faces: [], bodies: [], edges: [] }), {
    badge: 'pick face',
    hint: 'Select one or more open faces on the solid to shell.',
  });
  assert.equal(awaitingSelectionGuidance('shell', { faces: [], bodies: [0], edges: [] }), null);
  assert.equal(awaitingSelectionGuidance('shell', { faces: [0], bodies: [], edges: [] }), null);

  const hud = readFileSync(srcPath('ui/Hud.tsx'), 'utf8');
  assert.match(hud, /const shellMissingSelection = active\.cmd\.id === 'shell' && Boolean\(selectionGuidance\);/);
  assert.match(hud, /domainGuards\.domainBlocked \|\| shellMissingSelection;/);
  assert.equal(t('en', 'hud.guidance.hint.shell'), 'Select one or more open faces on the solid to shell.');
  assert.equal(t('ko', 'hud.guidance.hint.shell'), '쉘 처리할 솔리드의 열린 면을 하나 이상 선택하세요.');
});
