import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import {
  formatTreeFeatureLabel,
  translateHudFieldLabel,
  translateHudStepText,
  translateNodeChoiceLabel,
  translateNodeFieldHint,
  translateNodeFieldLabel,
  translateNoticeText,
  translatePrereqBadge,
} from '../src/i18n/fieldsRibbonI18n';
import { formatStudioBodyName, humanizePlaneAttachmentLabel } from '../src/app/humanizeEntityIds';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  checkMassSewI18nParity,
  translateHudExtraGuidanceHint,
  translateMassReason,
  translateMassSew,
} from '../src/i18n/surfaceMassI18n';

const STUDIO_ROOT = process.cwd();

function readStudioSrc(relPath: string): string {
  return readFileSync(resolve(STUDIO_ROOT, 'src', relPath), 'utf8');
}

describe('Issue #719: Studio dialogs (Boss/Gear/Trim/Sew), tree labels, ribbon tags & inspector mass i18n', () => {
  it('localizes Plastic Boss, Parts Gear, and Surface Trim dialog fields, choices, and step texts in KO', () => {
    assert.equal(translateHudFieldLabel('ko', 'Height'), '높이');
    assert.equal(translateNodeFieldLabel('ko', 'Mounting boss'), '마운팅 보스');
    assert.equal(translateNodeChoiceLabel('ko', 'Custom'), '사용자 지정');
    assert.equal(translateNodeChoiceLabel('ko', 'Top face'), '윗면');
    assert.equal(translateHudStepText('ko', 'Top face'), '윗면');
    assert.equal(translateHudStepText('ko', 'Box 1 · Top face'), '박스 1 · 윗면');
    assert.equal(translateHudStepText('en', 'Box 1 · Top face'), 'Box 1 · Top face');

    assert.equal(translateHudFieldLabel('ko', 'Module'), '모듈');
    assert.equal(translateHudFieldLabel('ko', 'Teeth'), '잇수');
    assert.equal(translateHudFieldLabel('ko', 'Face width'), '치폭');
    assert.equal(translateHudFieldLabel('ko', 'Bore'), '보어');
    assert.equal(translateHudFieldLabel('ko', 'Bore (0: none)'), '보어 (0: 없음)');
    assert.equal(translateHudFieldLabel('ko', 'Hub'), '허브');
    assert.equal(translateHudFieldLabel('ko', 'Hub (0: none)'), '허브 (0: 없음)');
    assert.equal(translateHudFieldLabel('ko', 'Pressure angle'), '압력각');
    assert.equal(translateNodeFieldHint('ko', 'none'), '없음');
    assert.equal(formatTreeFeatureLabel('Spur gear M2 Z20', 'ko'), '스퍼 기어 M2 Z20');

    assert.equal(translateHudFieldLabel('ko', 'Mode'), '모드');
    assert.equal(translateHudFieldLabel('ko', 'Trim away'), '잘라낼 영역');
    assert.equal(translateHudFieldLabel('ko', 'Offset'), '오프셋');
    assert.equal(translateHudFieldLabel('ko', 'Keep'), '유지');
    assert.equal(translateHudFieldLabel('ko', 'Cut through'), '관통 절단');
    assert.equal(translateNodeChoiceLabel('ko', 'Trim away'), '잘라내기');
    assert.equal(translateNodeChoiceLabel('ko', 'Keep'), '유지');
    assert.equal(translateNodeChoiceLabel('ko', 'Cut through'), '관통 절단');

    assert.equal(translateHudFieldLabel('en', 'Pressure angle'), 'Pressure angle');
    assert.equal(translateHudFieldLabel('en', 'Bore (0: none)'), 'Bore (0: none)');
    assert.equal(translateNodeChoiceLabel('en', 'Custom'), 'Custom');
  });

  it('localizes Sew guidance, ribbon prereq tags, tree labels, and inspector mass properties in KO', () => {
    assert.equal(
      translateHudExtraGuidanceHint('ko', 'Shift-click two or more open surface bodies to sew.'),
      '서로 맞닿은 열린 곡면 바디 2개 이상을 Shift+클릭하여 봉합하세요.',
    );

    for (const [badge, expected] of [
      ['Face', '면'], ['Sk', '스케치'], ['Body', '바디'], ['Frame', '프레임'],
      ['Loop', '루프'], ['Surf', '곡면'], ['Flat', '평면'], ['Lib', '라이브'],
    ] as const) {
      assert.equal(translatePrereqBadge('ko', badge), expected);
      assert.equal(translatePrereqBadge('en', badge), badge);
    }

    assert.equal(formatTreeFeatureLabel('Extrude surface 20', 'ko'), '곡면 돌출 20');
    assert.equal(formatTreeFeatureLabel('Sheet plate T1.5', 'ko'), '판금 플레이트 T1.5');
    assert.equal(formatTreeFeatureLabel('Mounting boss', 'ko'), '마운팅 보스');

    assert.equal(translateMassSew('ko', 'mass.partialMass'), '부분 질량');
    assert.equal(translateMassSew('ko', 'mass.centreOfMass'), '질량 중심');
    assert.equal(translateMassSew('ko', 'mass.status.excluded'), '제외됨');
    assert.equal(translateMassReason('ko', 'Open surface'), '열린 곡면');
    assert.equal(translateMassSew('en', 'mass.status.excluded'), 'Excluded');
  });

  it('preserves 100% EN/KO parity in en.json, ko.json, and surfaceMassI18n', () => {
    assert.deepEqual(Object.keys(enLocale).sort(), Object.keys(koLocale).sort());
    assert.equal(checkMassSewI18nParity().ok, true);
  });

  it('wires i18n helpers into Studio UI components without inline locale checks', () => {
    const files = [
      ['Hud.tsx', readStudioSrc('ui/Hud.tsx')],
      ['NodeEditor.tsx', readStudioSrc('ui/NodeEditor.tsx')],
      ['BodyBrowserRows.tsx', readStudioSrc('ui/BodyBrowserRows.tsx')],
      ['SelectionInspector.tsx', readStudioSrc('ui/SelectionInspector.tsx')],
      ['MassSummarySection.tsx', readStudioSrc('ui/MassSummarySection.tsx')],
      ['ToolButton.tsx', readStudioSrc('ui/ToolButton.tsx')],
      ['ModelTools.tsx', readStudioSrc('ui/ModelTools.tsx')],
      ['historyChipSummary.ts', readStudioSrc('ui/historyChipSummary.ts')],
      ['FeatureHistoryBar.tsx', readStudioSrc('ui/FeatureHistoryBar.tsx')],
      ['BrowserGeometryRows.tsx', readStudioSrc('ui/BrowserGeometryRows.tsx')],
    ] as const;

    const inlineKoCheck = /\blocale\s*===\s*['"]ko['"]/;
    for (const [name, src] of files) {
      assert.doesNotMatch(src, inlineKoCheck, `Inline locale === 'ko' check found in ${name}`);
    }

    const byName = Object.fromEntries(files);
    assert.match(byName['Hud.tsx'], /translateHudFieldLabel\(locale, field\.label\)/);
    assert.match(byName['Hud.tsx'], /translateNodeChoiceLabel\(locale, option\.label\)/);
    assert.match(byName['Hud.tsx'], /translateHudStepText\(locale, humanizedStepText\)/);
    assert.match(byName['NodeEditor.tsx'], /translateNodeFieldLabel\(locale, parsedLabel\.displayLabel\)/);
    assert.match(byName['NodeEditor.tsx'], /translateNodeFieldHint\(locale, parsedLabel\.zeroMeaning\)/);
    assert.match(byName['NodeEditor.tsx'], /translateNodeChoiceLabel\(locale, o\.label\)/);
    assert.match(byName['BodyBrowserRows.tsx'], /formatTreeFeatureLabel\(rawName, locale\)/);
    assert.match(byName['SelectionInspector.tsx'], /translateMassSew\(locale, 'mass\.status\.excluded'\)/);
    assert.doesNotMatch(byName['SelectionInspector.tsx'], /\?\s*'Excluded'/);
    assert.match(byName['MassSummarySection.tsx'], /formatTreeFeatureLabel\(formatMassBodyLabel\(item\), locale\)/);
    assert.match(byName['ToolButton.tsx'], /classifyCommandPrereq\(reason, locale\)/);
    assert.match(byName['ModelTools.tsx'], /classifyCommandPrereq\(booleanAvail\.reason, locale\)/);
    assert.match(byName['historyChipSummary.ts'], /formatTreeFeatureLabel\(featureLabel\(node, nodeIndex, doc\.nodes\), locale\)/);
    assert.match(byName['FeatureHistoryBar.tsx'], /formatTreeFeatureLabel\(featureLabel\(doc\.nodes\[idx\], idx, doc\.nodes\), locale\)/);
    assert.match(byName['BrowserGeometryRows.tsx'], /formatTreeFeatureLabel\(featureLabel\(doc\.nodes\[index\], index, doc\.nodes\), locale\)/);
  });

  it('#1443: names Loft bodies after Loft, numbers duplicate Box bodies uniquely, strips Rib topology IDs, and translates remaining EN notices/labels', () => {
    const doc = {
      format: 'barocss-cad-model',
      schema: 3,
      units: 'mm',
      parameters: {},
      outputs: {},
      nodes: [
        { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] },
        { kind: 'extrude', sketch: 0, height: 8, made: { command: 'box', values: {} } },
        { kind: 'sketch', profile: 'rectangle', min: [20, 0], max: [30, 10] },
        { kind: 'extrude', sketch: 2, height: 8, made: { command: 'box', values: {} } },
        { kind: 'loft', sections: [0, 2] },
      ],
    } as unknown as StudioDoc;
    const bodies: BodyResult[] = [
      { key: 'b1', ref: { node: 1, side: 'solid' } } as unknown as BodyResult,
      { key: 'b3', ref: { node: 3, side: 'solid' } } as unknown as BodyResult,
      { key: 'b4', ref: { node: 4, side: 'solid' } } as unknown as BodyResult,
    ];
    assert.equal(formatStudioBodyName(doc, bodies[0]!, bodies, 'en'), 'Box 1');
    assert.equal(formatStudioBodyName(doc, bodies[1]!, bodies, 'en'), 'Box 2');
    assert.equal(formatStudioBodyName(doc, bodies[2]!, bodies, 'en'), 'Loft 1');
    assert.equal(formatStudioBodyName(doc, bodies[2]!, bodies, 'ko'), '로프트 1');

    // Internal topology ID stripped from Rib/Plane attachment label
    const ribAttachKo = humanizePlaneAttachmentLabel('Attachment Top · +Z · n3.top@m', 'ko');
    assert.doesNotMatch(ribAttachKo, /n3\.top@m/);
    assert.match(ribAttachKo, /윗면/);

    // Remaining EN feature labels and parameter/rib/sketch notices localized in KO
    assert.equal(formatTreeFeatureLabel('Simplify mesh to 25%', 'ko'), '메시 단순화 (25%)');
    assert.equal(formatTreeFeatureLabel('Convert mesh to B-Rep', 'ko'), '메시 → B-Rep 변환');
    assert.equal(formatTreeFeatureLabel('CURVE PATTERN ×5', 'ko'), '곡선 패턴 ×5');
    assert.equal(formatTreeFeatureLabel('분할 by sketch', 'ko'), '분할 (스케치 기준)');
    assert.equal(formatTreeFeatureLabel('돌출 8 · pos', 'ko'), '돌출 8 · 양의 방향');

    assert.match(translateNoticeText('ko', 'Circular parameter dependency detected: H → W → H'), /순환 매개변수/);
    assert.match(translateNoticeText('ko', 'parameter W expression "1 / 0" did not evaluate to a finite number'), /유한한 숫자가 아닙니다/);
    assert.match(translateNoticeText('ko', 'Enter a positive length, width and protrusion, and a finite centre.'), /양수의 길이/);
    assert.match(translateNoticeText('ko', 'Dimension must evaluate to a positive number.'), /0보다 큰 양수/);

    // Layout & 2D Boolean confirm button wiring
    const hudCss = readStudioSrc('ui/viewport-hud-layout.css');
    assert.match(hudCss, /padding:\s*14px 14px 64px/);
    const vnBar = readStudioSrc('ui/VectorNetworkSketchBar.tsx');
    assert.match(vnBar, /sketch\.booleans\.confirmSubtract/);
    assert.match(vnBar, /sketch\.booleans\.confirmIntersect/);
    assert.match(vnBar, /sketch\.booleans\.confirmExclude/);
    const modelTools = readStudioSrc('ui/ModelTools.tsx');
    assert.match(modelTools, /inline-flex items-center gap-0\.5 whitespace-nowrap/);
  });

  it('QA Wave 23B (#1527, #1528): sequential Box numbering in tree & inspector, Frame sketch deduplication, Gusset disambiguation, Thread auto-open, and ECAD/Bearing KO i18n', async () => {
    const { wrapFrameCommand } = await import('../src/app/frameStudioCommands');
    const { translateLabText } = await import('../../../packages/studio-plugin-labs-cae-showcase/src/ui/labI18n');
    const { t: studioT } = await import('../src/i18n/studioI18n');

    // 1. Sequential Box numbering wired in both BodyBrowserRows and SelectionSingleBodyCard
    const bodyRowsSrc = readStudioSrc('ui/BodyBrowserRows.tsx');
    assert.match(bodyRowsSrc, /formatStudioBodyName\(doc,\s*b,\s*bodies,\s*locale\)/);
    const singleBodySrc = readStudioSrc('ui/SelectionSingleBodyCard.tsx');
    assert.match(singleBodySrc, /formatStudioBodyName\(doc,\s*b,\s*allBodies,\s*locale\)/);
    assert.match(singleBodySrc, /formatTreeFeatureLabel\(/);
    assert.equal(formatTreeFeatureLabel('Box 1', 'ko'), '박스 1');
    assert.equal(formatTreeFeatureLabel('Box 2', 'ko'), '박스 2');

    // 2. Frame skeleton dropdown deduplicates 'sketch' even if wrapped twice
    const dummyBase = {
      id: 'frame',
      label: 'Frame',
      icon: 'cad-frame',
      group: 'create',
      available: () => ({ ok: true as const }),
      fields: () => [
        {
          key: 'skeleton',
          label: 'Skeleton',
          kind: 'choice' as const,
          options: [{ value: 'table', label: 'Table' }, { value: 'box', label: 'Box' }],
        },
      ],
    } as unknown as import('@barocss/cad-model/app').Command;
    const wrappedOnce = wrapFrameCommand(dummyBase);
    const wrappedTwice = wrapFrameCommand(wrappedOnce);
    const sketchDoc = {
      nodes: [{ kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [100, 100] }],
      parameters: {},
      outputs: {},
    } as unknown as StudioDoc;
    const fields = wrappedTwice.fields!({ doc: sketchDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as import('@barocss/cad-model/app').Ctx, {});
    const skeletonField = fields.find(f => f.key === 'skeleton');
    assert.ok(skeletonField && skeletonField.kind === 'choice');
    const sketchOpts = skeletonField.options.filter(o => o.value === 'sketch');
    assert.equal(sketchOpts.length, 1, 'Frame skeleton dropdown must list Sketch path exactly once');
    assert.equal(fields.filter(f => f.key === 'sketchRef').length, 1);

    // 3. Ctrl+K Gusset disambiguation (Sheet Metal vs Frame)
    assert.equal(studioT('ko', 'cmd.sheetGusset'), '거셋 (판금)');
    assert.equal(studioT('ko', 'cmd.gusset'), '거셋 (프레임)');
    assert.equal(studioT('en', 'cmd.sheetGusset'), 'Gusset (Sheet Metal)');
    assert.equal(studioT('en', 'cmd.gusset'), 'Gusset (Frame)');

    // 4. Thread (face-thread) auto-opens right inspector in App.tsx
    const appSrc = readStudioSrc('App.tsx');
    assert.match(appSrc, /active\?\.cmd\.id === 'surface-emboss' \|\| active\?\.cmd\.id === 'face-thread'/);

    // 5. Bearing sub-tabs & ECAD/KiCad Lab KO localization
    assert.equal(studioT('ko', 'labsWorkbench.calc.bearingSub.journal'), '저널 베어링');
    assert.equal(studioT('ko', 'labsWorkbench.calc.bearingSub.flywheel'), '플라이휠');
    assert.equal(studioT('ko', 'labsWorkbench.calc.bearingSub.taper'), '테이퍼 롤러');
    assert.equal(studioT('ko', 'labsWorkbench.calc.bearingSub.iso281Life'), 'ISO 281 수명');
    assert.equal(studioT('ko', 'labsWorkbench.calc.bearingSub.seat3dAsm'), '3D 시트 조립');
    assert.equal(translateLabText('KiCad .kicad_pcb Importer & 3D Board', 'ko'), 'KiCad .kicad_pcb 임포터 및 3D 보드');
    assert.equal(translateLabText('Load 3D PCB Solid in Viewport', 'ko'), '뷰포트에 3D PCB 솔리드 로드');
    assert.equal(translateLabText('Harness & Enclosure Preset', 'ko'), '하네스 및 인클로저 프리셋');
    assert.equal(translateLabText('Min Clr (mm)', 'ko'), '최소 간극 (mm)');
  });

  it('#2014: Circular/Linear Pattern preserves Bolt M6×20 & Spur gear display names, Combine eliminates duplicate 도구 바디 label, and Ctrl+K commands expand collapsed right inspector', async () => {
    const { resolveAncestralNamedPartLabel } = await import('../src/app/humanizeEntityIds');
    const { normalizeNodeEditorEditFields } = await import('../src/ui/NodeEditor');
    const { disambiguateCombineBodyLabels } = await import('../src/app/combineCommand');
    const { saveStudioLocale } = await import('../src/i18n/studioI18n');

    // 1. Multi-step Bolt M6×20 (sketch + extrude + union with made.command = 'fastener') followed by Circular Pattern
    const boltPatternDoc = {
      format: 'barocss-cad-model',
      version: 1,
      parameters: {},
      outputs: {},
      nodes: [
        { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] },
        { kind: 'extrude', sketch: 0, height: 4 },
        { kind: 'sketch', profile: 'circle', center: [5, 5], radius: 3 },
        { kind: 'extrude', sketch: 2, height: 20 },
        { kind: 'union', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' }, made: { command: 'fastener', values: { kind: 'hex-bolt', size: 'M6', length: '20' } } },
        { kind: 'circular-pattern', parent: { node: 4, side: 'solid' }, axis: 'z', angle: 90, count: 4, span: 360 },
        { kind: 'rotate', parent: { node: 4, side: 'solid' }, axis: 'z', angle: 90 },
        { kind: 'gear', module: 2, teeth: 20, faceWidth: 10 },
        { kind: 'linear-pattern', parent: { node: 7, side: 'solid' }, axis: 'x', spacing: 50, count: 3 },
      ],
    } as unknown as StudioDoc;

    const cpBody = { key: 'b5', ref: { node: 5, side: 'solid' } } as unknown as BodyResult;
    const sepCopyBody = { key: 'b6', ref: { node: 6, side: 'solid' } } as unknown as BodyResult;
    const gearPatBody = { key: 'b8', ref: { node: 8, side: 'solid' } } as unknown as BodyResult;

    const resolvedBoltName = resolveAncestralNamedPartLabel(boltPatternDoc, 5);
    assert.ok(resolvedBoltName && /M6/i.test(resolvedBoltName), `Expected Bolt M6 label, got: ${resolvedBoltName}`);
    assert.doesNotMatch(formatStudioBodyName(boltPatternDoc, cpBody, [cpBody], 'ko'), /Extrude|돌출/);
    assert.match(formatStudioBodyName(boltPatternDoc, cpBody, [cpBody], 'ko'), /M6/);
    assert.match(formatStudioBodyName(boltPatternDoc, sepCopyBody, [sepCopyBody], 'ko'), /M6/);
    assert.match(formatStudioBodyName(boltPatternDoc, gearPatBody, [gearPatBody], 'ko'), /gear/i);
    assert.match(formatTreeFeatureLabel(formatStudioBodyName(boltPatternDoc, gearPatBody, [gearPatBody], 'ko'), 'ko'), /스퍼 기어/);

    // 2. Combine NodeEditor normalizes `keepTool` label away from `Tool body` (preventing duplicate `도구 바디`)
    const prevLocale = (await import('../src/i18n/studioI18n')).loadStudioLocale();
    try {
      saveStudioLocale('ko');
      const normalized = normalizeNodeEditorEditFields(
        { kind: 'difference', parent: { node: 0, side: 'solid' }, tool: { node: 1, side: 'solid' } } as unknown as StudioDoc['nodes'][number],
        [
          {
            kind: 'choice',
            key: 'keepTool',
            label: 'Tool body',
            options: [{ value: 'consume', label: 'Consume tool' }, { value: 'keep', label: 'Keep tool' }],
            get: () => 'consume',
            set: ns => [...ns],
          },
        ],
      );
      assert.equal(normalized[0]?.label, '도구 바디 유지');

      // 3. Combine HUD body labels are cleanly localized without raw #2/#4 IDs
      const combineDoc = {
        format: 'barocss-cad-model',
        version: 1,
        parameters: {},
        outputs: {},
        nodes: [
          { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
          { kind: 'extrude', sketch: 0, height: 10, made: { command: 'box', values: {} } },
          { kind: 'sketch', profile: 'circle', center: [10, 10], radius: 5 },
          { kind: 'extrude', sketch: 2, height: 15, made: { command: 'cylinder', values: {} } },
        ],
      } as unknown as StudioDoc;
      const combineBodies: BodyResult[] = [
        { key: 'b1', ref: { node: 1, side: 'solid' } } as unknown as BodyResult,
        { key: 'b3', ref: { node: 3, side: 'solid' } } as unknown as BodyResult,
      ];
      const labelsKo = disambiguateCombineBodyLabels(combineDoc, combineBodies, 'ko');
      assert.equal(labelsKo[0], '박스');
      assert.equal(labelsKo[1], '원기둥');
      assert.ok(labelsKo.every(l => !/^#\d+/.test(l)));
    } finally {
      saveStudioLocale(prevLocale);
    }

    // 4. App.tsx expands collapsed right inspector whenever any new command (e.g. `gear` via Ctrl+K) activates
    const appSrc = readStudioSrc('App.tsx');
    assert.match(appSrc, /prevActiveCmdKeyRef/);
    assert.match(appSrc, /nextCmdKey === prevCmdKey[\s\S]*?layout\.setDockCollapsed\(false\)/);
  });
});
