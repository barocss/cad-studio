import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { formatKeyChordLabelForPlatform } from '../src/app/commands/keymap';

const appRoot = resolve(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(resolve(appRoot, rel), 'utf8');

test('formatKeyChordLabelForPlatform emits OS-appropriate modifier labels', () => {
  assert.equal(formatKeyChordLabelForPlatform('Alt+F', false), 'Alt+F');
  assert.equal(formatKeyChordLabelForPlatform('Alt+V', false), 'Alt+V');
  assert.equal(formatKeyChordLabelForPlatform('Shift+P', false), 'Shift+P');
  assert.equal(formatKeyChordLabelForPlatform('Mod+Enter', false), 'Ctrl+Enter');
  assert.equal(formatKeyChordLabelForPlatform('Ctrl+Z', false), 'Ctrl+Z');
  assert.equal(formatKeyChordLabelForPlatform('Backspace', false), 'Backspace');
  assert.equal(formatKeyChordLabelForPlatform('Meta+K', false), 'Meta+K');

  assert.equal(formatKeyChordLabelForPlatform('Alt+F', true), '⌥F');
  assert.equal(formatKeyChordLabelForPlatform('Alt+V', true), '⌥V');
  assert.equal(formatKeyChordLabelForPlatform('Shift+P', true), '⇧P');
  assert.equal(formatKeyChordLabelForPlatform('Mod+Enter', true), '⌘↵');
  assert.equal(formatKeyChordLabelForPlatform('Ctrl+Z', true), '⌃Z');
  assert.equal(formatKeyChordLabelForPlatform('Backspace', true), '⌫');
});

test('UI shortcut pills and tab duplicate control avoid raw macOS/tofu glyphs', () => {
  const variant = read('src/ui/VariantExplorerOverlay.tsx');
  assert.ok(!variant.includes('⌥V'), 'VariantExplorerOverlay must not hardcode ⌥V');
  assert.ok(variant.includes("formatKeyChordLabel('Alt+V')"));

  const proposal = read('src/ui/FloatingProposalBar.tsx');
  assert.ok(!proposal.includes('⌘↵'), 'FloatingProposalBar must not hardcode ⌘↵');
  assert.ok(proposal.includes("formatKeyChordLabel('Mod+Enter')"));

  const tabStrip = read('src/ui/DocumentTabStrip.tsx');
  assert.ok(!tabStrip.includes('⧉'), 'DocumentTabStrip must not render raw ⧉ glyph');
  assert.ok(tabStrip.includes('<Icon name="file_copy"'));
  assert.ok(tabStrip.includes("t(locale, 'tabs.ariaLabel')"));
});

test('LinearSpanSpacing, FilletPickedEdges, and Palette use EN/KO i18n keys', () => {
  const spacing = read('src/ui/LinearSpanSpacing.tsx');
  assert.ok(spacing.includes('useStudioT'));
  assert.ok(spacing.includes("t('hud.field.spacing')"));
  assert.ok(!spacing.includes('>Spacing<'));

  const filletEdges = read('src/ui/FilletPickedEdges.tsx');
  assert.ok(filletEdges.includes("t('hud.fillet.editPickedEdges')"));
  assert.ok(filletEdges.includes("t('hud.fillet.locateEdge', { names })"));
  assert.ok(filletEdges.includes("t('hud.fillet.removeEdge', { names })"));
  assert.ok(filletEdges.includes("t('hud.fillet.remove')"));

  const palette = read('src/ui/Palette.tsx');
  assert.ok(palette.includes("'tierA.fillet.typeEdge'"));
  assert.ok(palette.includes("'tierA.fillet.typeFace'"));
  assert.ok(palette.includes("'tierA.fillet.typeFullRound'"));
});

test('EN/KO locale files preserve key parity for updated UI polish keys', () => {
  const enCore = JSON.parse(read('src/i18n/locales/en/core.json')) as Record<string, string>;
  const koCore = JSON.parse(read('src/i18n/locales/ko/core.json')) as Record<string, string>;
  assert.deepEqual(Object.keys(enCore).sort(), Object.keys(koCore).sort());
  assert.equal(enCore['tabs.ariaLabel'], 'Document tabs');
  assert.equal(koCore['tabs.ariaLabel'], '문서 탭');

  const enHud = JSON.parse(read('src/i18n/locales/en/hud.json')) as Record<string, string>;
  const koHud = JSON.parse(read('src/i18n/locales/ko/hud.json')) as Record<string, string>;
  assert.deepEqual(Object.keys(enHud).sort(), Object.keys(koHud).sort());
  assert.equal(enHud['hud.field.spacing'], 'Spacing');
  assert.equal(koHud['hud.field.spacing'], '간격');
  for (const key of [
    'hud.fillet.editPickedEdges',
    'hud.fillet.locateEdge',
    'hud.fillet.removeEdge',
    'hud.fillet.remove',
  ]) {
    assert.ok(enHud[key]?.length > 0, `missing en/hud.json key ${key}`);
    assert.ok(koHud[key]?.length > 0, `missing ko/hud.json key ${key}`);
  }
});

test('#1876, #1916, #1920, #1921: ShortcutHelp mouse i18n/dedup, history param undo label, Design Table box title sync, and EN/KO parity', async () => {
  const { buildShortcutHelpEntries } = await import('../src/ui/ShortcutHelp');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { materializeDesignRow } = await import('../src/ui/designTablePanelModel');
  const { syncParametricMadeValues } = await import('../src/app/studioParameterActions');

  // ShortcutHelp KO mouse keys localized & no duplicate Workspaces/General entries
  const entries = buildShortcutHelpEntries('Shift+R', undefined, undefined, 'ko', false);
  const mouseKeys = entries.mouse.map(([k]) => k);
  assert.ok(mouseKeys.includes('클릭'), `Expected localized Click in mouse keys: ${mouseKeys.join(', ')}`);
  assert.ok(mouseKeys.includes('휠'), `Expected localized Wheel in mouse keys: ${mouseKeys.join(', ')}`);
  assert.ok(!mouseKeys.includes('Click'), 'Raw English "Click" must not appear in KO mouse shortcuts');
  const generalLabels = entries.general.map(([, label]) => label);
  assert.ok(!generalLabels.some(l => l.includes('명령 팔레트')), 'Command Palette must not be duplicated in General');

  // Parameter edit + syncParametricMadeValues Undo label reports parameter edit, not Box edit (#1916)
  const baseBoxDoc = {
    format: 'barocss-cad-model',
    schema: 4,
    units: 'mm',
    parameters: { L: 60, W: 30, H: 20 },
    outputs: { b0: { node: 1, side: 'solid' } },
    nodes: [
      { id: 'n1', kind: 'sketch', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] }, profile: 'rectangle', min: [{ parameter: 'L', scale: -0.5 }, { parameter: 'W', scale: -0.5 }], max: [{ parameter: 'L', scale: 0.5 }, { parameter: 'W', scale: 0.5 }] },
      { id: 'n2', kind: 'extrude', sketch: 0, height: { parameter: 'H' }, made: { command: 'box', values: { w: 60, d: 30, h: 20 } } },
    ],
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;
  const afterParamEdit = syncParametricMadeValues({ ...baseBoxDoc, parameters: { L: 80, W: 40, H: 20 } });
  const undoAction = describeHistoryAction(baseBoxDoc, afterParamEdit, 'ko');
  assert.doesNotMatch(undoAction, /박스 편집/);

  // Design Table materializeDesignRow refreshes Box made.values immediately (#1916, #1893)
  const smallDoc = materializeDesignRow(afterParamEdit, { name: 'Small', parameters: { L: 50, W: 25, H: 20 } });
  const smallExt = smallDoc.nodes[1];
  assert.equal(smallExt?.kind === 'extrude' && smallExt.made?.values?.w, 50);
  assert.equal(smallExt?.kind === 'extrude' && smallExt.made?.values?.d, 25);

  // EN/KO parity for all updated locale files
  for (const file of ['commands.json', 'core.json', 'help.json', 'studio-qa.json', 'diagnostics.json', 'hud.json', 'mfg-export.json', 'modeling.json', 'sketch-tools.json']) {
    const en = JSON.parse(read(`src/i18n/locales/en/${file}`)) as Record<string, string>;
    const ko = JSON.parse(read(`src/i18n/locales/ko/${file}`)) as Record<string, string>;
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort(), `EN/KO key mismatch in ${file}`);
  }
});

test('#1849 & #1847: 3D text relief glyph refusal, cylindrical wrap/thread/knurl/smooth-turn KO localization, and open-path-sweep label', async () => {
  const { translateTextReliefKernelRefusal } = await import('../src/features/plastic/textReliefDiagnosticsAndI18n');
  const { classifyCommandPrereq } = await import('../src/app/commandPrereq');
  const { formatTreeFeatureLabel, translateHudStepText } = await import('../src/i18n/fieldsRibbonI18n');

  const glyphRefusalKo = translateTextReliefKernelRefusal('No glyph for Unicode scalar U+D14C.', 'ko');
  assert.equal(glyphRefusalKo.code, 'MISSING_GLYPH');
  assert.match(glyphRefusalKo.message, /한글/);

  assert.match(classifyCommandPrereq('Pick one cylindrical wall face.', 'ko').reason, /원통 벽면/);
  assert.match(classifyCommandPrereq('Pick one flat top face facing +Z.', 'ko').reason, /\+Z/);
  assert.match(
    classifyCommandPrereq('Select one standalone rectangle, straight triangle or closed line-and-arc sketch without holes or separate regions.', 'ko').reason,
    /단일 사각형/,
  );

  assert.equal(translateHudStepText('ko', 'a shaft Ø30'), '축 Ø30');
  assert.equal(translateHudStepText('ko', 'External cylinder Ø30 mm'), '외부 원통 Ø30 mm');
  assert.match(translateHudStepText('ko', 'Original +Y half, first native quarter'), /원본 \+Y/);

  assert.equal(formatTreeFeatureLabel('CYLINDRICAL WRAP', 'ko'), '원통 래핑');
  assert.equal(formatTreeFeatureLabel('EMBOSS · A1', 'ko'), '양각 · A1');
  assert.equal(formatTreeFeatureLabel('DIAMOND · 24T', 'ko'), '다이아몬드 · 24T');
  assert.equal(formatTreeFeatureLabel('M30×3.5 THRU', 'ko'), 'M30×3.5 관통');
  assert.equal(formatTreeFeatureLabel('open-path-sweep', 'ko'), '스윕');
  assert.equal(formatTreeFeatureLabel('SKETCH · RECTANGLE', 'ko'), '스케치 · 사각형');
  assert.equal(formatTreeFeatureLabel('SKETCH · POLYGON', 'ko'), '스케치 · 다각형');
  assert.equal(formatTreeFeatureLabel('SKETCH · OUTLINE', 'ko'), '스케치 · 윤곽선');
});

test('QA regressions (#1903, #1864, #1854, #1843, #1842): hole choices, pattern pill clamp, offset-plane loft sync, context menu & i18n', async () => {
  const { translateNodeChoiceLabel, translateHudStepText, formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { clampPatternGuidePill } = await import('../src/viewport/GizmoMarks');
  const { syncConstructionPlaneDependents } = await import('../src/app/studioParameterActions');
  const { localizeContextCommandLabel } = await import('../src/ui/ContextMenu');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // #1903: Hole pattern choices, internal node ID stripping, and pattern guide pill clamping
  assert.equal(translateNodeChoiceLabel('ko', 'In a row'), '일렬 배열');
  assert.equal(translateNodeChoiceLabel('ko', 'On a circle'), '원형 배열');
  assert.equal(translateHudStepText('ko', 'Hole Ø6 (n3)'), '구멍 Ø6');
  const clamped = clampPatternGuidePill([940, 200], 90, { left: 8, top: 8, right: 960, bottom: 700 });
  assert.ok(clamped[0] + 90 <= 960, 'Pattern guide pill must stay clear of right dock panel');
  assert.ok(clamped[0] < 940, 'Pattern guide pill should flip left when near right edge');

  // #1843: Offset-plane height edit propagates to downstream loft section Z
  const loftDoc = {
    version: 1,
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-20, -20], max: [20, 20] },
      { kind: 'offset-plane', source: { kind: 'plane', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } }, offset: 45 },
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 12, planeRef: 1 },
      { kind: 'loft', sections: [{ sketch: 0, z: 0 }, { sketch: 2, z: 30 }], from: [0, 2] },
    ],
  } as any;
  const synced = syncConstructionPlaneDependents(loftDoc);
  const syncedLoft = synced.nodes[3] as any;
  assert.equal(syncedLoft.sections[1].z, 45);
  assert.equal(formatTreeFeatureLabel('Thicken Extrude surface 20 2', 'ko'), '두께 주기 곡면 돌출 20 2');
  assert.equal(studioT('ko', 'pack.short.surface'), '곡면');
  assert.ok(studioT('ko', 'hud.offsetPlane.zeroDistanceWarning').includes('0 mm'));

  // #1842: Context menu More actions localize feature patterns via CMD_LABEL_I18N_KEY
  const tKo = ((key: any, vars?: any) => studioT('ko', key, vars)) as any;
  assert.equal(localizeContextCommandLabel(tKo, { id: 'linear-feature-pattern', label: 'Linear cut pattern' }), '선형 피처 패턴');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'circular-feature-pattern', label: 'Circular feature pattern' }), '원형 피처 패턴');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'fill-feature-pattern', label: 'Fill cut pattern' }), '채우기 컷 패턴');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'curve-feature-pattern', label: 'Path cut pattern' }), '경로 컷 패턴');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'rectangular-feature-pattern', label: 'Rectangular cut pattern' }), '사각 컷 패턴');

  // #1854: 6-DOF OpenAxis URL localized in KO while EN stays intact
  assert.equal(studioT('ko', 'v0524.nav.sixDofOpenAxisUrl'), 'OpenAxis WebSocket 주소');
  assert.equal(studioT('en', 'v0524.nav.sixDofOpenAxisUrl'), 'OpenAxis WebSocket URL');

  // #2065 & #2060: KO localization for Offset face, Box, Dome, disconnected solid pieces, and inverse min.y
  assert.equal(formatTreeFeatureLabel('Offset face +5 mm', 'ko'), '면 오프셋 +5 mm');
  assert.equal(formatTreeFeatureLabel('Offset Face', 'ko'), '면 오프셋');
  assert.equal(formatTreeFeatureLabel('Box', 'ko'), '박스');
  assert.equal(formatTreeFeatureLabel('Dome 1', 'ko'), '돔 1');
  assert.equal(formatTreeFeatureLabel('Thicken Offset surface 5 2', 'ko'), '두께 주기 곡면 오프셋 5 2');
  const { localizeInverseTargetLabel } = await import('../src/ui/DirectInverseHudChip');
  assert.equal(localizeInverseTargetLabel('Sketch.min.y', tKo), '스케치 · 하단 Y');
  assert.equal(studioT('ko', 'inspector.note.disconnectedSolidPiecesGrouped', { count: 4 }), '4개의 분리된 솔리드 조각이 하나의 바디로 묶여 있습니다.');

  // #2065: Thread glyph sanitization replaces both ↧ (\u21a7) and ⌵ (\u2335) and keeps gizmo gated on isEditingThisNode
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const threadSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/sheetAndThreadControls.tsx'), 'utf8');
  assert.equal((threadSrc.match(/\\u21a7\\u2335/g) ?? []).length, 2);
  assert.equal((threadSrc.match(/formatSafeThreadCallout\(/g) ?? []).length, 3);
  assert.match(threadSrc, /whitespace-nowrap/);
  const gizmoSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/gizmos/historyEditGizmo.ts'), 'utf8');
  assert.match(gizmoSrc, /targetNode\.kind === 'face-thread' \|\| targetNode\.kind === 'thicken'\) && !isEditingThisNode/);
  const inspectorSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/SelectionInspector.tsx'), 'utf8');
  assert.match(inspectorSrc, /\(separate\|disconnected\)/);
  const hudSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /label\.toLowerCase\(\)\.includes\('offset face'\)/);
  const nodeEditorSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEditorSrc, /node\.made\?\.command === 'cylinder' \|\| node\.made\?\.command === 'box'/);
  assert.match(nodeEditorSrc, /data-linear-pattern-spacing-error="true"/);
});
