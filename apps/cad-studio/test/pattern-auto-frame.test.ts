import test from 'node:test';
import assert from 'node:assert/strict';
import { patternAutoFrameBounds } from '../src/viewport/patternAutoFrame';

test('patternAutoFrameBounds frames linear-pattern when copies and handles extend past source bounds', () => {
  const source = [{ min: [0, 0, 0] as [number, number, number], max: [64, 32, 8] as [number, number, number] }];
  const preview = [{ min: [0, 0, 0] as [number, number, number], max: [208, 32, 8] as [number, number, number] }];
  const handles: [number, number, number][] = [[104, 16, 4], [208, 16, 4]];

  const box = patternAutoFrameBounds('linear-pattern', source, preview, handles);
  assert.ok(box, 'expected framing box for linear-pattern');
  assert.ok(box.min[0] < 0 && box.max[0] > 208, `expected padded X range covering handles, got ${JSON.stringify(box)}`);

  // Non-pattern commands never trigger auto-frame.
  assert.equal(patternAutoFrameBounds('extrude', source, preview, handles), null);

  // If preview stays within source bounds, do not move camera.
  assert.equal(patternAutoFrameBounds('linear-pattern', source, source, [[32, 16, 4]]), null);
});

test('patternAutoFrameBounds frames structural table frame preview including all 4 vertical legs (#1398)', () => {
  const tablePreview = [
    { min: [-20, -20, 0] as [number, number, number], max: [20, 20, 720] as [number, number, number] },
    { min: [580, -20, 0] as [number, number, number], max: [620, 20, 720] as [number, number, number] },
    { min: [580, 380, 0] as [number, number, number], max: [620, 420, 720] as [number, number, number] },
    { min: [-20, 380, 0] as [number, number, number], max: [20, 420, 720] as [number, number, number] },
    { min: [14, -20, 680] as [number, number, number], max: [586, 20, 720] as [number, number, number] },
  ];
  const box = patternAutoFrameBounds('frame', [], tablePreview, [[300, 200, 700]]);
  assert.ok(box, 'expected framing box for table frame preview');
  assert.ok(box.min[2] < 0 && box.max[2] > 720, `expected full leg height Z range (0..720), got ${JSON.stringify(box)}`);
});

test('#1976 curve pattern guide curve re-edit, fill/path pattern KO labels, cutSource strip (nN), margin mm unit, and zero sliderMin', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const {
    formatTreeFeatureLabel,
    translateNodeChoiceLabel,
    translateNoticeText,
  } = await import('../src/i18n/fieldsRibbonI18n.ts');
  const { translateNodeEditorFieldLabel } = await import('../src/i18n/sketchFeatureUxI18n.ts');

  // KO label coverage for fill/path pattern re-edit & Rule-5 Rectangle/Circle keys.
  assert.equal(formatTreeFeatureLabel('Hole 1', 'ko'), '구멍 1');
  assert.equal(formatTreeFeatureLabel('Hole Ø6', 'ko'), '구멍 Ø6');
  assert.equal(formatTreeFeatureLabel('SKETCH · POLYGON', 'ko'), '스케치 · 다각형');
  assert.equal(translateNodeChoiceLabel('ko', 'Current region snapshot'), '현재 영역 스냅샷');
  assert.equal(translateNodeChoiceLabel('ko', 'Rectangle'), '직사각형');
  assert.equal(translateNodeChoiceLabel('ko', 'Circle'), '원형');
  assert.equal(translateNodeEditorFieldLabel('Border margin', 'ko'), '테두리 여백');
  assert.equal(translateNodeEditorFieldLabel('Path', 'ko'), '경로');
  assert.equal(translateNodeEditorFieldLabel('Region snapshot', 'ko'), '영역 스냅샷');
  assert.equal(
    translateNoticeText('ko', 'Select the current result of an unsuppressed cut, hole, union boss, or detail feature.'),
    '억제되지 않은 컷·구멍·돌출 보스 또는 디테일 피처의 현재 결과를 선택하세요.',
  );

  // NodeEditor & HistoryFeatureEditor wire curve-body-pattern Guide curve section, sanitize (nN), mm unit & min=0.
  const editorSrc = readFileSync(resolve('src/ui/NodeEditor.tsx'), 'utf8');
  const histSrc = readFileSync(resolve('src/ui/HistoryFeatureEditor.tsx'), 'utf8');
  const colSrc = readFileSync(resolve('src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.match(editorSrc, /data-node-editor-curve-guide="true"/);
  assert.match(editorSrc, /cutSource\.replace\(\/\\s\*\\\(n\\d\+\\\)\\s\*\$\/i,\s*''\)/);
  assert.match(editorSrc, /node\?\.kind === 'fill-feature-pattern' && f\.key === 'margin'/);
  assert.match(editorSrc, /node\?\.kind === 'curve-feature-pattern' && f\.key === 'spacing'/);
  assert.match(histSrc, /onEditGuideSketch=\{editGuideSketch\}/);
  assert.match(colSrc, /createGuideSketch:[\s\S]{0,220}start\(sketchCmd\)/);
  assert.match(colSrc, /create3DGuideSketch:[\s\S]{0,220}start\(sketch3dCmd\)/);
});
