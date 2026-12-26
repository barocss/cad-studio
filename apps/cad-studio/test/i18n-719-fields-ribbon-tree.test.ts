import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatTreeFeatureLabel,
  NODE_CHOICE_LABEL_EXTRA_KO,
  NODE_FIELD_LABEL_EXTRA_KO,
  PREREQ_BADGE_KO,
  translateHudFieldLabel,
  translateNodeChoiceLabel,
  translateNodeFieldHint,
  translateNodeFieldLabel,
  translateNoticeText,
  translateOpenSheetBadge,
  translatePrereqBadge,
} from '../src/i18n/fieldsRibbonI18n';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { t as studioT } from '../src/i18n/studioI18n';

describe('Issue #719: Boss/Gear/Trim field labels, tree feature names, and ribbon badges i18n', () => {
  it('translates Boss/Gear/Trim/Surface field labels and choice options into Korean', () => {
    assert.equal(translateNodeFieldLabel('ko', 'Module'), '모듈');
    assert.equal(translateNodeFieldLabel('ko', 'Teeth'), '잇수');
    assert.equal(translateNodeFieldLabel('ko', 'Face width'), '치폭');
    assert.equal(translateNodeFieldLabel('ko', 'Bore'), '보어');
    assert.equal(translateNodeFieldLabel('ko', 'Hub'), '허브');
    assert.equal(translateNodeFieldLabel('ko', 'Pressure angle'), '압력각');
    assert.equal(translateNodeFieldLabel('ko', 'Mounting boss'), '마운팅 보스');
    assert.equal(translateNodeFieldLabel('ko', 'Trim away'), '잘라낼 영역');
    assert.equal(translateNodeFieldLabel('ko', 'Cut through'), '관통 절단');
    assert.equal(translateNodeFieldLabel('en', 'Module'), 'Module');
    assert.equal(translateNodeChoiceLabel('ko', 'Custom'), '사용자 지정');
    assert.equal(translateNodeChoiceLabel('ko', 'Top face'), '윗면');
    assert.equal(translateNodeChoiceLabel('ko', 'Keep'), '유지');
    assert.equal(translateNodeFieldHint('ko', 'none'), '없음');

    for (const [k, v] of Object.entries(NODE_FIELD_LABEL_EXTRA_KO)) {
      assert.ok(v.trim().length > 0, `Empty KO field label for ${k}`);
    }
    for (const [k, v] of Object.entries(NODE_CHOICE_LABEL_EXTRA_KO)) {
      assert.ok(v.trim().length > 0, `Empty KO choice label for ${k}`);
    }
  });

  it('localizes tree feature names while preserving numeric and code suffixes', () => {
    assert.equal(formatTreeFeatureLabel('Spur gear M2 Z20', 'ko'), '스퍼 기어 M2 Z20');
    assert.equal(formatTreeFeatureLabel('Extrude surface 20', 'ko'), '곡면 돌출 20');
    assert.equal(formatTreeFeatureLabel('Sheet plate T1.5', 'ko'), '판금 플레이트 T1.5');
    assert.equal(formatTreeFeatureLabel('Mounting boss (Ø10)', 'ko'), '마운팅 보스 (Ø10)');
    assert.equal(formatTreeFeatureLabel('Spur gear M2 Z20', 'en'), 'Spur gear M2 Z20');
    assert.equal(translateOpenSheetBadge('ko'), '열린 시트');
    assert.equal(translateOpenSheetBadge('en'), 'open sheet');
  });

  it('localizes ribbon prerequisite micro-badges in Korean while keeping English intact', () => {
    assert.equal(translatePrereqBadge('ko', 'Face'), '면');
    assert.equal(translatePrereqBadge('ko', 'Sk'), '스케치');
    assert.equal(translatePrereqBadge('ko', 'Body'), '바디');
    assert.equal(translatePrereqBadge('ko', 'Frame'), '프레임');
    assert.equal(translatePrereqBadge('ko', 'Loop'), '루프');
    assert.equal(translatePrereqBadge('ko', 'Surf'), '곡면');
    assert.equal(translatePrereqBadge('ko', 'Flat'), '평면');
    assert.equal(translatePrereqBadge('ko', 'Lib'), '라이브');
    assert.equal(translatePrereqBadge('en', 'Face'), 'Face');
    assert.equal(translatePrereqBadge('ko', '2+'), '2+');

    for (const [k, v] of Object.entries(PREREQ_BADGE_KO)) {
      assert.ok(v.trim().length > 0, `Empty KO prereq badge for ${k}`);
    }
  });

  it('wires fieldsRibbonI18n into BodyBrowserRows and commandPrereq without inline locale checks', () => {
    const i18nMod = readFileSync(resolve(import.meta.dirname, '../src/i18n/fieldsRibbonI18n.ts'), 'utf8');
    const bodyRows = readFileSync(resolve(import.meta.dirname, '../src/ui/BodyBrowserRows.tsx'), 'utf8');
    const prereq = readFileSync(resolve(import.meta.dirname, '../src/app/commandPrereq.ts'), 'utf8');
    const inlineKoCheck = new RegExp("locale\\s*===\\s*'ko'");

    assert.doesNotMatch(i18nMod, inlineKoCheck);
    assert.doesNotMatch(bodyRows, inlineKoCheck);
    assert.doesNotMatch(prereq, inlineKoCheck);
    assert.match(bodyRows, /formatTreeFeatureLabel\(featureLabel\(stepNode, k, stepNodes\), locale\)/);
    assert.match(prereq, /translatePrereqBadge\(locale, rest\.badge\)/);
  });

  it('#1346: localizes Two-sided, Far seat, Revolve/Curve pattern errors, and Hole history notes in Korean', () => {
    assert.equal(translateNodeChoiceLabel('ko', 'Two-sided'), '양방향');
    assert.equal(translateNodeChoiceLabel('ko', 'Far seat'), '반대쪽 자리');
    assert.equal(formatTreeFeatureLabel('Hole Ø8 · Far seat', 'ko'), '구멍 Ø8 · 반대쪽 자리');
    assert.equal(
      translateNoticeText('ko', 'Revolve angle must be between 0° and 360°'),
      '회전 각도는 0° 초과 360° 이하로 입력하세요.',
    );
    assert.equal(
      translateNoticeText('ko', 'Curve pattern: count must be an integer from 1 to 64.'),
      '곡선 패턴: 개수는 1~64 사이의 정수여야 합니다.',
    );
    assert.equal(studioT('en', 'hud.validation.wholeNumberRange', { min: 2, max: 64 }), 'Whole number from 2 to 64');
    assert.ok(studioT('ko', 'hud.validation.wholeNumberRange', { min: 2, max: 64 }).includes('정수'));
    assert.ok(studioT('ko', 'hud.holeHistory.editableEndsNote').includes('구멍'));
  });

  it('#1373: localizes Thread, Dome, Knurl, Surface Extrude, Trim, Stitch, and Emboss labels/choices/errors in Korean', () => {
    const fieldPairs: readonly [string, string][] = [
      ['Clearance on a bolt', '볼트 클리어런스'],
      ['Hand', '나사 방향'],
      ['From', '시작 위치'],
      ['Lead-in offset', '진입 오프셋'],
      ['Flank angle', '나사산 각도'],
      ['ISO class (e.g. 6g, 6H)', 'ISO 공차 등급 (예: 6g, 6H)'],
      ['Rim inset', '테두리 안쪽 여백'],
      ['Style', '스타일'],
      ['Extrude axis', '돌출 축'],
      ['Plane normal (when 1 body)', '평면 법선 (단일 바디 시)'],
      ['Plane offset', '평면 오프셋'],
      ['Font file', '글꼴 파일'],
      ['Text size', '글자 크기'],
      ['Tracking', '자간'],
      ['Origin X', '원점 X'],
      ['Origin Y', '원점 Y'],
      ['Curve tolerance', '곡선 공차'],
      ['Projection', '투영 방식'],
      ['Tangent chain', '접선 체인'],
    ];
    for (const [en, ko] of fieldPairs) {
      assert.equal(translateHudFieldLabel('ko', en), ko, `Expected KO field label for "${en}"`);
    }

    const choicePairs: readonly [string, string][] = [
      ['The + end', '+ 끝단'],
      ['The − end', '− 끝단'],
      ['Elliptical', '타원형'],
      ['Convex (dome)', '볼록 (돔)'],
      ['Diamond (RGE)', '다이아몬드 (RGE)'],
      ['Raised (proud)', '양각 (돌출)'],
      ['Auto (face normal)', '자동 (면 법선)'],
      ['Along normal', '법선 방향'],
      ['Positive (+normal)', '양의 방향 (+법선)'],
      ['Positive (+ normal)', '양의 방향 (+법선)'],
      ['Tangent chain', '접선 체인'],
    ];
    for (const [en, ko] of choicePairs) {
      assert.equal(translateNodeChoiceLabel('ko', en), ko, `Expected KO choice label for "${en}"`);
    }

    assert.equal(
      translateNoticeText('ko', 'Thread length exceeds the selected face'),
      '나사산 길이가 선택한 면의 길이를 초과합니다',
    );
    const sewPrereq = classifyCommandPrereq(
      'Select 2 to 256 open surface bodies (Shift-click to add) to sew into a closed solid.',
      'ko',
    );
    assert.ok(sewPrereq.reason.includes('열린 곡면'), `Expected KO sew prereq, got: ${sewPrereq.reason}`);

    // #1395: Datum plane, Plastic Boss/Snap-Fit, Surface, Split, and SubD KO coverage
    assert.equal(translateNodeChoiceLabel('ko', 'XY (top datum)'), 'XY (상단 기준면)');
    assert.equal(translateNodeChoiceLabel('ko', 'One side'), '한쪽 방향');
    assert.equal(translateNodeChoiceLabel('ko', '1 step (standard)'), '1단계 (표준)');
    assert.equal(translateNodeFieldLabel('ko', 'Reference plane / face'), '기준 평면 / 면');
    assert.equal(translateNodeFieldLabel('ko', 'Pilot hole Ø'), '파일럿 구멍 Ø');
    assert.equal(translateNodeFieldLabel('ko', 'Beam length'), '빔 길이');
    assert.equal(translateNodeFieldLabel('ko', 'Refinement steps'), '세분화 단계');
    assert.equal(formatTreeFeatureLabel('Split by sketch', 'ko'), '분할 (스케치 기준)');
    assert.equal(formatTreeFeatureLabel('Split by surface', 'ko'), '분할 (곡면 기준)');
    assert.equal(formatTreeFeatureLabel('Thicken Surface Extrude 1 5', 'ko'), '두께 주기 곡면 돌출 1 5');

    // #1416 & #1417: Bed Split, Split Face, Defeature, and Delete Face KO labels
    assert.equal(translateNodeFieldLabel('ko', 'Printer'), '프린터');
    assert.equal(translateNodeFieldLabel('ko', 'Connector'), '연결 방식');
    assert.equal(translateNodeFieldLabel('ko', 'Pin Ø'), '핀 지름 (Ø)');
    assert.equal(translateNodeFieldLabel('ko', 'Pin length'), '핀 길이');
    assert.equal(translateNodeFieldLabel('ko', 'Per cut'), '절단면당 개수');
    assert.equal(translateNodeFieldLabel('ko', 'Fit (radial)'), '끼워맞춤 여유 (반경)');
    assert.equal(translateNodeFieldLabel('ko', 'Wall round a bore'), '보어 주변 벽 두께');
    assert.equal(translateNodeChoiceLabel('ko', 'Dowel (a separate pin)'), '다웰 (별도 핀)');
    assert.equal(translateNodeFieldLabel('ko', 'Split by'), '분할 기준');
    assert.equal(translateNodeFieldLabel('ko', 'Pull axis'), '탈형 축');
    assert.equal(translateNodeFieldLabel('ko', 'Max boss Ø (0: keep)'), '최대 보스 Ø (0: 유지)');
    assert.equal(translateNodeChoiceLabel('ko', 'Parting / pull direction'), '파팅 / 탈형 방향');
    assert.equal(translateNodeChoiceLabel('ko', 'Z axis'), 'Z축');
    assert.equal(formatTreeFeatureLabel('Delete face · Heal through hole', 'ko'), '면 삭제 · 관통 구멍 치유');
  });

  it('localizes Sheet Metal Labs and Mesh Labs labels, choices, tooltips, and refusals in KO (#1401)', () => {
    // Sheet Metal Hem 4 types & Profile 4 shapes
    assert.equal(translateNodeChoiceLabel('ko', 'Open (180° + gap)'), '열림 (180° + 간격)');
    assert.equal(translateNodeChoiceLabel('ko', 'Closed (flat 180°)'), '닫힘 (평면 180°)');
    assert.equal(translateNodeChoiceLabel('ko', 'Teardrop'), '물방울형');
    assert.equal(translateNodeChoiceLabel('ko', 'Rolled'), '말림형');
    assert.equal(translateNodeChoiceLabel('ko', 'L bracket'), 'L 브래킷');
    assert.equal(translateNodeChoiceLabel('ko', 'U channel'), 'U 채널');
    assert.equal(translateNodeChoiceLabel('ko', 'Z'), 'Z 형상');
    assert.equal(translateNodeChoiceLabel('ko', 'Hat'), '햇(Hat) 형상');

    // Sheet Metal & Mesh Labs tree/field headers
    assert.equal(formatTreeFeatureLabel('SHEET PLATE T1.5', 'ko'), '판금 플레이트 T1.5');
    assert.equal(formatTreeFeatureLabel('JOG 10 × 15', 'ko'), '조그 10 × 15');
    assert.equal(translateNodeFieldLabel('ko', 'Keep %'), '유지 비율 (%)');
    assert.equal(translateNodeFieldLabel('ko', 'Max error (0: none)'), '최대 오차 (0: 없음)');
    assert.equal(translateNodeFieldLabel('ko', 'Crease angle (0: regions only)'), '주름 각도 (0: 영역만)');
    assert.equal(translateNodeFieldLabel('ko', 'Voxel'), '복셀 크기');
    assert.equal(translateNodeFieldLabel('ko', 'Drain Ø'), '배출구 지름');

    // Sheet Metal & Mesh Labs ribbon tooltips via classifyCommandPrereq
    for (const raw of [
      'Pick one straight edge on the skin of a sheet-metal body.',
      'Select one mesh or solid body to slice.',
      'There is no body to hollow.',
      'There is no body to fill.',
      'There is no body to split.',
      'Select one planar, cylindrical, or smooth curved face on a solid body for Cell Grid.',
    ]) {
      const classified = classifyCommandPrereq(raw, 'ko');
      assert.notEqual(classified.reason, raw, `Expected KO translation for tooltip: ${raw}`);
      assert.match(classified.reason, /[가-힣]/, `Expected Korean text for tooltip: ${raw}`);
    }
  });

  it('#1466: localizes Steel (mild), Stainless 304, Nylon PA12 and BOM raw material IDs in KO', async () => {
    const { resolveBomMaterialLabel } = await import('../src/ui/BomPanel');
    assert.equal(translateNodeChoiceLabel('ko', 'Steel (mild)'), '연강 (Steel)');
    assert.equal(translateNodeChoiceLabel('ko', 'Stainless 304'), '스테인리스 304');
    assert.equal(translateNodeChoiceLabel('ko', 'Nylon PA12'), '나일론 PA12');
    assert.equal(resolveBomMaterialLabel('steel', undefined, 'ko'), '연강 (Steel)');
    assert.equal(resolveBomMaterialLabel('abs', undefined, 'ko'), 'ABS 수지');
    assert.equal(resolveBomMaterialLabel(undefined, undefined, 'ko'), '알루미늄 6061');
    assert.equal(resolveBomMaterialLabel('—', undefined, 'ko'), '알루미늄 6061');
  });

  it('#1481: localizes Emboss prompts/diagnostics, Project curve labels, Delete face Undo toast, Replace face, and Offset face detail chips in KO', async () => {
    const { translateNoticeText } = await import('../src/i18n/fieldsRibbonI18n');
    const { localizedCommandTooltipLabel } = await import('../src/ui/commandI18n');
    const { t } = await import('../src/i18n/studioI18n');
    const trKo = ((key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t('ko', key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1];

    assert.equal(translateNodeFieldLabel('ko', 'Reference plane'), '참조 평면');
    assert.equal(formatTreeFeatureLabel('Project curve · Sketch 1', 'ko'), '곡면 투영 · Sketch 1');
    assert.equal(formatTreeFeatureLabel('Edit Project curve', 'ko'), '곡면 투영 편집');
    assert.equal(
      localizedCommandTooltipLabel({ id: 'edit', label: 'Edit Project curve' } as never, trKo),
      '곡면 투영 편집',
    );
    assert.equal(
      localizedCommandTooltipLabel({ id: 'replace-face-edit', label: 'Edit Replace face' } as never, trKo),
      '면 교체 편집',
    );
    assert.match(
      translateNoticeText('ko', 'Surface emboss profile extends past the target face boundary.'),
      /경계를 벗어납니다/,
    );
    assert.match(
      translateNoticeText('ko', 'Surface emboss geometry folds or self-intersects at high curvature.'),
      /자기교차/,
    );
    assert.match(
      translateNoticeText('ko', 'Undid Heal through hole'),
      /관통 구멍 치유/,
    );
    assert.match(
      translateNoticeText('ko', 'Offset failed on Extrude 1 · Top face'),
      /돌출 1 · 윗면/,
    );
  });

  it('Wave 19B (#1501, #1502): localizes enclosure fields/choices/timeline/kernel errors and resolves Hex Standoff catalog + BOM spec', async () => {
    const { localizeKernelOrEquationError } = await import('../src/ui/parametersPanelHelpers');
    const {
      ENCLOSURE_HARDWARE_MANIFEST,
      ensureEnclosureHardwareCatalogRegistered,
      matchesLibraryPartQuery,
      resolveBomSpecFallback,
    } = await import('../src/catalog/enclosureHardwareCatalog');

    assert.equal(translateNodeChoiceLabel('ko', 'Double-D flats'), '더블-D 플랫');
    assert.equal(translateNodeFieldLabel('ko', 'Across flats / D-span'), '이폭 / D-폭');
    assert.equal(translateNodeFieldLabel('ko', 'Mount holes Ø (0: none)'), '장착 구멍 Ø (0: 없음)');
    assert.equal(translateNodeFieldLabel('ko', 'Mount hole spacing'), '장착 구멍 간격');
    assert.equal(translateNodeFieldLabel('ko', 'Cut depth (0 = through)'), '절단 깊이 (0 = 관통)');
    assert.equal(translateNodeChoiceLabel('ko', 'Raised pad'), '돌출 패드');
    assert.equal(translateNodeFieldLabel('ko', 'Width / Ø'), '너비 / 지름');
    assert.equal(translateNodeFieldLabel('ko', 'Height / depth'), '높이 / 깊이');
    assert.equal(translateNodeFieldLabel('ko', 'Corner radius'), '모서리 반지름');
    assert.equal(translateNodeChoiceLabel('ko', 'USB-C receptacle (estimate)'), 'USB-C 리셉터클 (추정치)');
    assert.equal(translateNodeChoiceLabel('ko', 'RJ45 modular jack (estimate)'), 'RJ45 모듈러 잭 (추정치)');

    assert.equal(formatTreeFeatureLabel('Panel cutout (Double-D) Ø16 mm', 'ko'), '패널 컷아웃 (더블-D) Ø16 mm');
    assert.equal(formatTreeFeatureLabel('Rest (raised) 21 x 14 x 3.5 mm', 'ko'), '받침대 (돌출) 21 x 14 x 3.5 mm');
    assert.equal(formatTreeFeatureLabel('Connector opening for usb-c-stadium', 'ko'), '커넥터 개구부 (usb-c-stadium)');
    assert.equal(formatTreeFeatureLabel('Connector body in n2', 'ko'), '커넥터 본체 (n2)');

    const kernelErr = localizeKernelOrEquationError(
      'the opening runs off the face (it took 39.887971 mm³ of the 123.65271 its full section and depth would): move it onto the face, or the panel is thinner than its depth',
      'ko',
    );
    assert.match(kernelErr, /39\.9 mm³/);
    assert.match(kernelErr, /123\.7 mm³/);
    assert.match(kernelErr, /판 두께/);

    ensureEnclosureHardwareCatalogRegistered();
    const hexPart = ENCLOSURE_HARDWARE_MANIFEST.parts[0];
    for (const q of ['스탠드오프', 'spacer', 'hex standoff', '육각 스탠드오프']) {
      assert.equal(matchesLibraryPartQuery(hexPart, ENCLOSURE_HARDWARE_MANIFEST.name, q), true, `expected match for ${q}`);
    }
    assert.equal(resolveBomSpecFallback({ item: 'PCB standoff M3' }), 'M3 × L6');
    assert.equal(resolveBomSpecFallback({ item: 'Hex Standoff M3 (육각 스탠드오프) M3-L8' }), 'M3 Hex × L8');
  });

  it('#1906, #1912 & #1890: localizes Shell wall label, Boolean negative/positive summary, and Vent prompt/pattern/tree labels with EN/KO parity', async () => {
    const { translateHudStepText } = await import('../src/i18n/fieldsRibbonI18n');

    // Shell wall label unified between create and re-edit
    assert.equal(studioT('ko', 'hud.field.wall'), '벽 두께');
    assert.equal(studioT('ko', 'hud.field.wallThickness'), '벽 두께');
    assert.ok(studioT('ko', 'hud.shell.openFacesClosedHint').includes('개방 면'));
    assert.ok(studioT('en', 'hud.shell.openFacesClosedHint').includes('open faces'));

    // Boolean summary direction segments (e.g. 대상: 박스 · negative -> 박스 · 음의 방향)
    assert.equal(translateHudStepText('ko', 'Box · negative'), '박스 · 음의 방향');
    assert.equal(translateHudStepText('ko', 'Box · positive'), '박스 · 양의 방향');

    // Vent selection prompt, pattern options, and timeline/tree name
    assert.equal(
      translateNoticeText('ko', 'Select one planar face to cut the vent grill into.'),
      '통풍구 그릴을 절삭할 평면 1개를 선택하세요.',
    );
    assert.equal(translateNodeChoiceLabel('ko', 'Linear slots'), '선형');
    assert.equal(translateNodeChoiceLabel('ko', 'Honeycomb'), '벌집형');
    assert.equal(translateNodeChoiceLabel('ko', 'Radial rings'), '방사형');
    assert.equal(formatTreeFeatureLabel('Vent (linear)', 'ko'), '통풍구 (선형)');
    assert.equal(formatTreeFeatureLabel('Vent (honeycomb)', 'ko'), '통풍구 (벌집형)');
    assert.equal(formatTreeFeatureLabel('Vent (radial)', 'ko'), '통풍구 (방사형)');

    // Sphere & Cone re-edit HUD titles
    assert.equal(formatTreeFeatureLabel('Edit Sphere', 'ko'), '구 편집');
    assert.equal(formatTreeFeatureLabel('Edit Cone', 'ko'), '원뿔 편집');
  });

  it('#1910, #1904, #1900, #1898 & #1888: localizes Rib guide, Hole summaries, Boolean join errors, Cylinder/Intersect terminology, and internal IDs', async () => {
    const { translateHudStepText } = await import('../src/i18n/fieldsRibbonI18n');
    const { humanizePlaneAttachmentLabel } = await import('../src/app/humanizeEntityIds');

    // #1910: Rib guide, internal node IDs, Variable fillet endpoints
    assert.equal(
      translateHudStepText('ko', 'Select one horizontal planar face (top, bottom, or shell floor) on a solid body.'),
      studioT('ko', 'hud.rib.selectFaceGuide'),
    );
    assert.equal(humanizePlaneAttachmentLabel('박스 · 리브 · Top n5.bottom|n5.side3', 'ko'), '박스 · 리브 · 윗면');
    assert.equal(studioT('ko', 'entity.filletEndpoint.start'), '시작');
    assert.equal(studioT('ko', 'entity.filletEndpoint.end'), '끝');
    assert.equal(formatTreeFeatureLabel('Hole Ø6 (n2)', 'ko'), '구멍 Ø6');

    // #1904: Unified Cylinder & Intersect terminology + sharp edge wording
    assert.equal(studioT('ko', 'cmd.cylinder'), '원기둥');
    assert.equal(studioT('ko', 'ctxMenu.cmd.intersect'), '교집합');
    assert.ok(!studioT('ko', 'hud.pickedEdgesHint', { picked: 4, total: 24 }).includes('샤프 엣지'));

    // #1900: Disconnected solid pieces note & solid ordinal
    assert.equal(formatTreeFeatureLabel('Box · solid 1 · Pattern x3', 'ko'), '박스 · 솔리드 1 · Pattern x3');
    assert.ok(studioT('ko', 'inspector.note.disconnectedPieces', { count: 3 }).includes('3개'));
    assert.ok(studioT('en', 'inspector.note.disconnectedPieces', { count: 3 }).includes('3 disconnected'));

    // #1898: Boolean join error, Chamfer/Circular Pattern chips, Promote button without raw C_CHF_1
    assert.equal(
      translateNoticeText('ko', 'These bodies could not be joined into one solid'),
      studioT('ko', 'diagnostic.booleanJoinFailed.title'),
    );
    assert.equal(
      translateNoticeText('ko', 'Overlap the bodies clearly or keep them apart; avoid edge/point-only contact.'),
      studioT('ko', 'diagnostic.booleanJoinFailed.hint'),
    );
    assert.equal(formatTreeFeatureLabel('Circular Pattern 1', 'ko'), '원형 패턴 1');
    assert.equal(formatTreeFeatureLabel('Chamfer 1', 'ko'), '모따기 1');
    assert.ok(!studioT('ko', 'directMain.promoteBtn').includes('C_CHF'));

    // #1888: Hole summaries, countersink error, Editing rules, status bar repeat prefix
    assert.equal(
      translateHudStepText('ko', 'Ø14 × 4 deep on a Ø8 through hole'),
      '관통 구멍 Ø8 위에 카운터보어 Ø14 × 깊이 4 mm',
    );
    assert.equal(
      translateHudStepText('ko', 'Ø16 × 90° on a Ø8 hole'),
      '구멍 Ø8 위에 카운터싱크 Ø16 × 90°',
    );
    assert.equal(
      translateNoticeText('ko', 'The countersink must be wider than the hole.'),
      studioT('ko', 'diagnostic.holeCountersinkWider.title'),
    );
    assert.equal(formatTreeFeatureLabel('Countersunk Ø8', 'ko'), '카운터싱크 Ø8');
    assert.equal(studioT('ko', 'nodeEditor.editingRules'), '편집 규칙');
    assert.equal(studioT('ko', 'statusBar.repeatPrefix', { label: '원기둥' }), '반복: 원기둥');

    // #1885, #1879, #1880, #1858: Plastics, Vent, Sew, Surface Loft, Boolean KO i18n consistency
    assert.equal(translateNodeFieldLabel('ko', 'Base thickness'), '밑면 두께');
    assert.equal(translateNodeFieldLabel('ko', 'Retention angle'), '걸림 각도');
    assert.equal(translateNodeFieldLabel('ko', 'Hook direction'), '후크 방향');
    assert.equal(translateNodeFieldLabel('ko', 'Spar width'), '살대 너비');
    assert.equal(translateNodeFieldLabel('ko', 'Lip height'), '립 높이');
    assert.equal(translateNodeFieldLabel('ko', 'Lip thickness'), '립 두께');
    assert.equal(translateNodeChoiceLabel('ko', 'Linear slots'), '선형');
    assert.equal(translateNodeChoiceLabel('ko', 'Linear'), '선형');
    assert.equal(translateNodeChoiceLabel('ko', 'Honeycomb'), '벌집형');
    assert.equal(translateNodeChoiceLabel('ko', 'Radial rings'), '방사형');
    assert.equal(translateNodeChoiceLabel('ko', 'Radial'), '방사형');
    assert.equal(translateNodeChoiceLabel('ko', 'Lip (raised)'), '립 (돌출)');
    assert.equal(translateNodeChoiceLabel('ko', 'Inner wall'), '안쪽 벽');
    assert.equal(translateNodeChoiceLabel('ko', 'Yes (keep open sheet if unclosed)'), '예 (열린 곡면 유지)');
    assert.equal(formatTreeFeatureLabel('Lip 2.5 × 1.5 (inner)', 'ko'), '립 2.5 × 1.5 (안쪽)');
    assert.equal(formatTreeFeatureLabel('Vent (linear) 3 mm', 'ko'), '통풍구 (선형) 3 mm');
    assert.equal(formatTreeFeatureLabel('Surface Loft 1', 'ko'), '로프트 1');
    assert.equal(formatTreeFeatureLabel('Sew 1', 'ko'), '봉합 1');
    assert.equal(translateHudStepText('ko', 'Shift-click 2 or more sketches'), 'Shift+클릭으로 스케치 2개 이상 선택');
    assert.equal(translateHudStepText('ko', '2 sketches selected'), '스케치 2개 선택됨');
    assert.equal(
      translateNoticeText('ko', 'Sew: tolerance must be between 0 and 1 mm.'),
      studioT('ko', 'hud.sew.toleranceRangeError'),
    );
    assert.equal(
      translateNoticeText('ko', 'Select the open rim face of a shelled enclosure body.'),
      studioT('ko', 'hud.lipGroove.pickFace'),
    );
    assert.equal(studioT('ko', 'palette.cat.design'), '설계');
    assert.equal(studioT('ko', 'diagnostic.booleanSubtractFailed.title'), '선택한 바디를 빼기(차집합)할 수 없습니다');

    // #1764, #1762, #1763: Text relief, Dome/Dish, Cylindrical wrap & Construction Planes KO parity
    assert.equal(formatTreeFeatureLabel('Tangent plane · 0°', 'ko'), '접평면 · 0°');
    assert.equal(formatTreeFeatureLabel('Plane at angle · 30° (n1.bottom|n1.side0)', 'ko'), '각도 평면 · 30°');
    assert.equal(formatTreeFeatureLabel('Dish 4', 'ko'), '오목면 4');
    assert.equal(formatTreeFeatureLabel('Edit Dome 6', 'ko'), '돔 6 편집');
    assert.equal(formatTreeFeatureLabel('Edit Text relief', 'ko'), '텍스트 양각/음각 편집');
    assert.equal(formatTreeFeatureLabel('Text emboss · BARO', 'ko'), '텍스트 양각/음각 (양각) · BARO');
    assert.equal(translateHudStepText('ko', 'Dome 5 suppressed'), '돔 5 억제됨');
    assert.equal(translateNodeFieldLabel('ko', 'Em size'), '글자 크기(Em)');
    assert.equal(translateNodeFieldLabel('ko', 'Baseline X'), '기준선 X');
    assert.equal(translateNodeFieldLabel('ko', 'Baseline Y'), '기준선 Y');
    assert.equal(translateNodeFieldLabel('ko', 'Curved face'), '곡면');
    assert.equal(translateNodeFieldLabel('ko', 'Define by'), '정의 방식');
    assert.equal(translateNodeFieldLabel('ko', 'First plane / face'), '1차 평면 / 면');
    assert.equal(translateNodeFieldLabel('ko', 'Second plane / face'), '2차 평면 / 면');
    assert.equal(translateNodeFieldLabel('ko', 'Edge / Axis'), '모서리 / 축');
    assert.equal(translateNodeFieldLabel('ko', 'From plane'), '기준 평면');
    assert.equal(translateNodeFieldLabel('ko', 'Limits'), '제한 범위');
    assert.equal(translateNodeFieldLabel('ko', 'U start (native)'), 'U 시작 (네이티브)');
    assert.equal(translateHudStepText('ko', 'Pick one flat top face facing +Z.'), '+Z 방향을 향하는 평평한 윗면 1개를 선택하세요.');
    assert.equal(translateHudStepText('ko', 'Pick one cylindrical wall face.'), '원통 벽면 1개를 선택하세요.');
    assert.equal(translateHudStepText('ko', 'Three-point plane requires three distinct points.'), '3점 평면은 서로 다른 세 점이 필요합니다.');
    assert.equal(studioT('ko', 'plastic.textRelief.refusal.missingGlyphTitle'), '현재 글꼴이 한글·CJK 글리프를 지원하지 않습니다');
    assert.equal(translateNodeChoiceLabel('ko', 'G1 (tangent)'), 'G1 접선 연속');
    assert.equal(translateNodeChoiceLabel('ko', 'C0 (position)'), 'G0 위치 연속');
    assert.equal(translateNodeChoiceLabel('ko', 'Reverse normal'), '법선 반전');
    assert.equal(translateNodeChoiceLabel('ko', 'Edit Band surface'), '밴드 곡면 편집');
    assert.equal(formatTreeFeatureLabel('Boundary fill solid', 'ko'), '경계 채우기 솔리드');
    assert.equal(formatTreeFeatureLabel('Reverse normal', 'ko'), '법선 반전');
    assert.equal(translateHudStepText('ko', 'Select an open sheet surface body to flip its normal orientation.'), '법선 방향을 반전할 열린 곡면 시트 바디를 선택하세요.');
    assert.equal(studioT('ko', 'coil.editTitle'), '코일 편집');
    assert.equal(studioT('ko', 'surface.cap.nonPlanarHint'), "열린 경계가 평면이 아닙니다 — 비평면 개구부에는 '곡면 → 패치'를 사용하세요.");
    assert.equal(studioT('ko', 'surface.boundaryFill.notEnclosedHint'), '선택한 곡면들이 닫힌 수밀 체적 공간을 형성하지 않습니다.');
    assert.equal(studioT('ko', 'history.action.rotateFace'), '면 회전');
    assert.equal(studioT('ko', 'drawing.sheet.includeOpenSheets'), '열린 곡면 바디 포함');
  });
});
