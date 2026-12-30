import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  checkDesignDomainI18nParity,
  designDomainT,
  formatDesignDomainError,
} from '../src/i18n/designDomainErrorsI18n';
import { cageDoneReadiness } from '../src/subd/cageCommitReadiness';
import { findMissingI18nKeys, t as studioT } from '../src/i18n/studioI18n';
import { HUD_CHOICE_LABEL_I18N, HUD_FIELD_LABEL_I18N } from '../src/ui/hudLabelMaps';
import { localizeFailureBadge, sanitizeKernelDetailText } from '../src/ui/FeatureFailureNotice';
import { localizeInverseTargetLabel } from '../src/ui/DirectInverseHudChip';
import { formatMassBodyLabel } from '../src/ui/massSummary';
import { formatTreeFeatureLabel, translateNoticeText } from '../src/i18n/fieldsRibbonI18n';

const STUDIO_SRC = resolve(import.meta.dirname ?? process.cwd(), '../src');

test('#1046: design domain i18n dictionary maintains 1:1 EN/KO parity', () => {
  const parity = checkDesignDomainI18nParity();
  assert.equal(parity.ok, true);
  assert.deepEqual(parity.missingInKo, []);
  assert.deepEqual(parity.extraInKo, []);
  assert.deepEqual(parity.emptyValues, []);

  assert.equal(designDomainT('ko', 'cage.readiness.notEditing'), '적용하기 전에 케이지 편집을 시작하세요.');
  assert.equal(designDomainT('ko', 'meshCircle.sameBaseBody'), '현재 기준 바디와 동일한 바디에서 정점 3개를 선택하세요.');
});

test('#1046: formatDesignDomainError hides raw exceptions, stack traces, and internal IDs', () => {
  const koMsg = formatDesignDomainError(
    'ko',
    'mesh.error.repairFailed',
    new Error('BarocssError: [MESH_BAD] n3.leg0.a failed'),
  );
  assert.equal(koMsg, '메쉬 복구 또는 단순화를 완료할 수 없습니다.');
  assert.doesNotMatch(koMsg, /BarocssError|MESH_BAD|n3\.leg0\.a/);

  const enRawLeak = formatDesignDomainError(
    'en',
    'subd.error.insetFailed',
    new TypeError('Cannot read properties of undefined (reading b4.face)'),
  );
  assert.equal(enRawLeak, 'Could not preview cage inset with the entered distance.');

  const enClean = formatDesignDomainError(
    'en',
    'subd.error.insetFailed',
    new Error('SubD: Distance must be positive.'),
  );
  assert.equal(enClean, 'Distance must be positive.');
});

test('#1046: cageDoneReadiness supports EN default and KO localized reasons', () => {
  const doc = { revision: 1 };
  assert.equal(
    cageDoneReadiness(null, doc, false, null).reason,
    'Start editing a cage before applying.',
  );
  assert.equal(
    cageDoneReadiness(null, doc, false, null, 'ko').reason,
    '적용하기 전에 케이지 편집을 시작하세요.',
  );
  assert.equal(
    cageDoneReadiness({ id: 1 }, doc, true, null, 'ko').reason,
    '적용하기 전에 기즈모 이동을 완료하세요.',
  );
});

test('#1046: SubD draft helpers and mesh circle measurement wire localized errors without raw leaks', () => {
  const insetSrc = readFileSync(resolve(STUDIO_SRC, 'subd/cageInsetDraft.ts'), 'utf8');
  assert.match(insetSrc, /formatDesignDomainError\(/);
  assert.doesNotMatch(insetSrc, /String\(error\)/);

  const loopSrc = readFileSync(resolve(STUDIO_SRC, 'subd/cageLoopDraft.ts'), 'utf8');
  assert.match(loopSrc, /formatDesignDomainError\(/);
  assert.match(loopSrc, /designDomainT\(locale,\s*'cage\.loop\.invalidRatio'\)/);

  const circleSrc = readFileSync(resolve(STUDIO_SRC, 'app/useMeshCircleMeasurement.ts'), 'utf8');
  assert.match(circleSrc, /useStudioLocale\(/);
  assert.match(circleSrc, /designDomainT\(locale,\s*'meshCircle\.sameBaseBody'\)/);
});

test('#920: all 6 SubD Cage Controls and FrameSections wire useStudioT with EN/KO parity', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `Missing KO keys: ${parity.missingInTarget.join(', ')}`);

  const cageFiles = [
    'ui/CageBevelControls.tsx',
    'ui/CageFlattenControls.tsx',
    'ui/CageInsetControls.tsx',
    'ui/CageProportionalControls.tsx',
    'ui/CageThickenControls.tsx',
    'ui/CageTransformControls.tsx',
    'ui/FrameSections.tsx',
  ];
  for (const rel of cageFiles) {
    const src = readFileSync(resolve(STUDIO_SRC, rel), 'utf8');
    assert.match(src, /useStudioT\(/, `${rel} must use useStudioT()`);
  }

  for (const field of [
    'Skeleton',
    'Wire Ø',
    'Mean coil Ø',
    'Active coils',
    'Shear modulus G (MPa)',
    'Base (outside)',
    'Leg (outside)',
    'Louvers',
    'Size (default R + T)',
    'Center peak',
    'Beam length',
  ]) {
    const key = HUD_FIELD_LABEL_I18N[field];
    assert.ok(key, `HUD_FIELD_LABEL_I18N must map "${field}"`);
    assert.notEqual(studioT('ko', key), field, `KO translation for "${field}" must not stay English`);
  }

  for (const choice of [
    'Table (top and legs)',
    'Rectangular tube',
    'Up (outward)',
    'Down (inward)',
  ]) {
    const key = HUD_CHOICE_LABEL_I18N[choice];
    assert.ok(key, `HUD_CHOICE_LABEL_I18N must map "${choice}"`);
    assert.notEqual(studioT('ko', key), choice, `KO translation for "${choice}" must not stay English`);
  }

  assert.equal(localizeInverseTargetLabel('Extrude.height', k => studioT('ko', k)), '돌출 · 높이');
  assert.equal(formatTreeFeatureLabel('LOUVER 12×8×4', 'ko'), '루버 12×8×4');
  assert.equal(formatTreeFeatureLabel('Surface Extrude 20 (1 edge)', 'ko'), '곡면 돌출 20 (모서리 1개)');
  assert.equal(translateNoticeText('ko', 'Already horizontal'), '이미 수평 상태입니다.');
  assert.equal(translateNoticeText('ko', 'Measured: -2 mm b1'), '측정값: -2 mm');
  assert.doesNotMatch(translateNoticeText('ko', 'open-path-sweep requires a curve'), /open-path-sweep/);
  assert.doesNotMatch(translateNoticeText('ko', 'Use Thin extrude instead'), /Thin extrude/);
});

test('#964: EDGE_NOT_SHEET and internal IDs (n3.leg0.a|n3.start, b4) are sanitized in diagnostics and Part Overview', () => {
  assert.equal(localizeFailureBadge('EDGE_NOT_SHEET', 'ko'), '판금 모서리');
  assert.equal(localizeFailureBadge('EDGE_NOT_SHEET', 'en'), 'Sheet edge');
  assert.equal(localizeFailureBadge('UNKNOWN_RAW_CODE', 'ko'), '형상');
  assert.doesNotMatch(localizeFailureBadge('EDGE_NOT_SHEET', 'ko') ?? '', /EDGE_NOT_SHEET/);

  const rawDetail = '[EDGE_NOT_SHEET] n3.leg0.a|n3.start is not a corner of the sheet: the straight edge, 1.5 mm long, between two thickness faces';
  const koDetail = sanitizeKernelDetailText(rawDetail, undefined, 'ko');
  assert.doesNotMatch(koDetail, /EDGE_NOT_SHEET|n3\.leg0\.a|n3\.start/);
  assert.match(koDetail, /1\.5 mm/);

  const enDetail = sanitizeKernelDetailText(rawDetail, undefined, 'en');
  assert.doesNotMatch(enDetail, /\[EDGE_NOT_SHEET\]|n3\.leg0\.a|n3\.start/);

  const capDetail = sanitizeKernelDetailText('Surface Extrude 20 (1 edge) (b4) has open boundary', undefined, 'ko');
  assert.doesNotMatch(capDetail, /\(b4\)|\bb4\b/);

  assert.equal(formatMassBodyLabel({ key: 'b4', name: 'Surface Extrude 20 (1 edge)' }), 'Surface Extrude 20 (1 edge)');
  assert.doesNotMatch(formatMassBodyLabel({ key: 'b4', name: 'Surface Extrude 20 (1 edge)' }), /\bb4\b/);
});

test('#1869, #1857, #1856: Korean i18n parity for hollow refusal, body hide history, SubD caps/steps/aliases, and Corner Relief labels', async () => {
  const { formatTreeFeatureLabel, translateNodeChoiceLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { localizePrereqReason } = await import('../src/app/commandPrereq');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { emptyDoc } = await import('@barocss/cad-model/doc');
  const { STUDIO_I18N_DICTIONARY } = await import('../src/i18n/studioI18n');

  // Exact EN/KO key parity across all studio locale JSON files
  const enKeys = Object.keys(STUDIO_I18N_DICTIONARY.en).sort();
  const koKeys = Object.keys(STUDIO_I18N_DICTIONARY.ko).sort();
  assert.deepEqual(koKeys, enKeys);

  // #1869: Hollow refusal localized & body hide/show does not report '바디 외관'
  assert.equal(
    localizePrereqReason('Select one solid body to hollow for printing.', 'ko'),
    '프린트용 속 비우기를 적용할 솔리드 바디를 1개 선택하세요.',
  );
  const docBefore = { ...emptyDoc(), bodies: { b0: { name: 'Box' } } };
  const docHidden = { ...emptyDoc(), bodies: { b0: { name: 'Box', hidden: true } } };
  assert.equal(describeHistoryAction(docBefore, docHidden, 'ko'), '바디 숨기기');
  assert.equal(describeHistoryAction(docHidden, docBefore, 'ko'), '바디 표시');

  // #1856: Corner relief round/ROUND/square localized & Round choice unified to 원형
  assert.equal(formatTreeFeatureLabel('Corner relief round 3.5', 'ko'), '코너 릴리프 원형 3.5');
  assert.equal(formatTreeFeatureLabel('Corner relief ROUND 3.5', 'ko'), '코너 릴리프 원형 3.5');
  assert.equal(formatTreeFeatureLabel('Corner relief square 3.5', 'ko'), '코너 릴리프 사각형 3.5');
  assert.equal(translateNodeChoiceLabel('ko', 'Round'), '원형');

  // #1857: SubD steps option localized
  assert.equal(translateNodeChoiceLabel('ko', '2 steps (finer G1 caps)'), '2단계 (정밀 G1 캡)');
});

test('#1981 & #1978: Sheet Metal default metal material, bend radius cap (no 125 slider blow-up), gizmo guard, distinct bend tooltip, and KO/EN error consistency', async () => {
  const { ensureSheetMetalDefaultMaterial } = await import('../src/app/controllers/session/useStudioEvaluationAndCommits');
  const { evaluateHudDomainGuards, resolveHudQuickSliderFallbackMax, resolveSheetBendRadiusMaxSafeMm } = await import('../src/ui/hudDomainGuards');
  const { resolveSmartDirectHandles } = await import('../src/viewport/smartDirectManipulator');
  const { studioCommandAvailability } = await import('../src/app/starterCatalogs');
  const { translateHudStepText, translateNodeFieldLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { humanizeFaceName } = await import('../src/app/humanizeEntityIds');
  const { commands } = await import('@barocss/cad-model/app');
  const { emptyDoc } = await import('@barocss/cad-model/doc');

  // 1. Default metal material on new/converted sheet metal (never ABS polymer)
  const sheetDoc = {
    ...emptyDoc(),
    nodes: [
      { id: 'n1', kind: 'sketch' as const, plane: 'xy' as const, profile: 'rectangle' as const, w: 60, h: 40 },
      { id: 'n2', kind: 'sheet-base' as const, sketch: 0, thickness: 2, bendRadius: 2, kFactor: 0.5 },
    ],
  };
  const withDefaultSteel = ensureSheetMetalDefaultMaterial(sheetDoc, 'sheet-plate', 'abs');
  assert.equal(withDefaultSteel.bodies?.b1?.material, 'steel');
  const withAl = ensureSheetMetalDefaultMaterial(sheetDoc, 'sheet-plate', 'al6061');
  assert.equal(withAl.bodies?.b1?.material, 'al6061');

  // 2. Bend radius upper bound blocks 50 mm on 2 mm sheet & slider max never expands to 125
  const maxSafe = resolveSheetBendRadiusMaxSafeMm({
    thicknessMm: 2,
    hostBounds: { sizeX: 60, sizeY: 40, sizeZ: 2 },
  });
  assert.equal(maxSafe, 20);
  const sliderMax = resolveHudQuickSliderFallbackMax({
    cmdId: 'sheet-plate',
    fieldKey: 'r',
    curNum: 50,
    previewError: false,
    values: { t: 2, r: 50, k: 0.5 },
    defaultNum: 2,
  });
  assert.ok(sliderMax <= 20, `Expected bounded bend radius slider max <= 20, got ${sliderMax}`);

  const sheetPlateCmd = commands.find(c => c.id === 'sheet-plate')!;
  const mockActive = {
    cmd: sheetPlateCmd,
    ctx: { doc: sheetDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    values: { t: 2, r: 50, k: 0.5 },
    preview: 'ok',
  } as unknown as Parameters<typeof evaluateHudDomainGuards>[0];
  const guard50 = evaluateHudDomainGuards(mockActive, 'ko');
  assert.equal(guard50.domainBlocked, true);
  assert.match(guard50.domainErrorSummary ?? '', /내부 굽힘 반지름\(50 mm\)/);

  const guardBadK = evaluateHudDomainGuards({ ...mockActive, values: { t: 2, r: 2, k: 1.5 } }, 'ko');
  assert.equal(guardBadK.domainBlocked, true);
  assert.match(guardBadK.domainErrorSummary ?? '', /K-팩터/);

  // 3. SmartDirect manipulator suppresses idle orange arrows on sheet-metal bodies (Flange Apply & Refold)
  const sheetBody = {
    key: 'b1',
    ref: { node: 1, side: 'solid' as const },
    flat: { outline: [], bends: [], width: 60, height: 40 },
    topology: { kind: 'solid' as const },
    mesh: {
      positions: new Float32Array(),
      indices: new Uint32Array(),
      faces: [{ name: 'n2.top', kind: 'plane' as const, normal: [0, 0, 1], centroid: [30, 20, 2], area: 2400 }],
      edges: [{ a: [0, 0, 2], b: [60, 0, 2], straight: true, boundary: false, faces: [0, 1], names: ['n2.top', 'n2.side0'] }],
      bounds: { min: [0, 0, 0], max: [60, 40, 2] },
    },
  } as unknown as Parameters<typeof resolveSmartDirectHandles>[0]['bodies'][number];
  const faceHandles = resolveSmartDirectHandles({
    doc: sheetDoc,
    bodies: [sheetBody],
    selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
  });
  assert.equal(faceHandles.length, 0);
  const edgeHandles = resolveSmartDirectHandles({
    doc: sheetDoc,
    bodies: [sheetBody],
    selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
  });
  assert.equal(edgeHandles.length, 0);

  // 4. Distinct sheet-bend vs sheet-flange prerequisite copy & localized KO error strings
  const bendCmd = commands.find(c => c.id === 'sheet-bend')!;
  const flangeCmd = commands.find(c => c.id === 'sheet-flange')!;
  const emptySheetCtx = { doc: sheetDoc, bodies: [sheetBody], selection: { faces: [], edges: [], bodies: [] } };
  const bendAvail = studioCommandAvailability(bendCmd, emptySheetCtx);
  const flangeAvail = studioCommandAvailability(flangeCmd, emptySheetCtx);
  assert.equal(bendAvail.ok, false);
  assert.equal(flangeAvail.ok, false);
  if (!bendAvail.ok && !flangeAvail.ok) {
    assert.notEqual(bendAvail.reason, flangeAvail.reason);
  }
  assert.equal(translateNodeFieldLabel('ko', 'Bend radius (inner)'), '내부 굽힘 반지름');
  assert.match(translateHudStepText('ko', 'The K-factor lies from 0 to 1; 0.3–0.5 is usual.'), /K-팩터/);
  assert.match(translateHudStepText('ko', 'sheet thickness 50 mm exceeds body height'), /판금 두께\(50 mm\)/);

  // 5. Consistent face+feature localization in humanizeFaceName (no '돌출 1 · Front face')
  const { saveStudioLocale, loadStudioLocale } = await import('../src/i18n/studioI18n');
  const prevLocale = loadStudioLocale();
  try {
    saveStudioLocale('ko');
    const docExtrude = {
      ...emptyDoc(),
      nodes: [
        { id: 'n1', kind: 'sketch' as const, plane: 'xy' as const, profile: 'rectangle' as const, w: 60, h: 40 },
        { id: 'n2', kind: 'extrude' as const, sketch: 0, depth: 8 },
      ],
    };
    assert.equal(humanizeFaceName('n2.top', docExtrude), '돌출 1 · 윗면');
    assert.equal(humanizeFaceName('n2.front', docExtrude), '돌출 1 · 앞면');
  } finally {
    saveStudioLocale(prevLocale);
  }
});
