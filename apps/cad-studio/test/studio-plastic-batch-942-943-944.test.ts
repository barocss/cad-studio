import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  computeRibMaxAllowedMm,
  validateRibInput,
} from '../src/features/plastic/ribInputValidation.ts';
import {
  evaluateTextReliefFaceEligibility,
  formatTextReliefTargetDisplay,
  getTextReliefLabels,
  resolveRecoveryBadgeAndDepthInputLayout,
  translateTextReliefKernelRefusal,
} from '../src/features/plastic/textReliefDiagnosticsAndI18n.ts';
import {
  formatPlasticUndoToast,
  getPlasticFloatingLabel,
  getPlasticSplitHeader,
  resolveBoreOverlayClearOfViewCube,
  resolveBossAutoStartState,
  sanitizePlasticTargetLabel,
} from '../src/features/plastic/plasticWorkspacePolish.ts';
import { formatTreeFeatureLabel, translateNodeChoiceLabel } from '../src/i18n/fieldsRibbonI18n.ts';
import { translateNodeEditorFieldLabel } from '../src/i18n/sketchFeatureUxI18n.ts';

test('rib validation blocks 0, negative, and oversized 10000 mm values with EN/KO copy', () => {
  const bracket = { sizeX: 64, sizeY: 32, sizeZ: 8 };
  assert.equal(computeRibMaxAllowedMm(bracket), 256);

  const zeroKo = validateRibInput(
    { length: 0, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'ko',
    { hostBounds: bracket },
  );
  assert.equal(zeroKo.valid, false);
  assert.equal(zeroKo.allowPreview, false);
  assert.equal(zeroKo.allowApply, false);
  assert.match(zeroKo.summary ?? '', /0 mm보다 커야 합니다/);

  const negEn = validateRibInput(
    { length: -5, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'en',
    { hostBounds: bracket },
  );
  assert.equal(negEn.valid, false);
  assert.equal(negEn.allowPreview, false);
  assert.match(negEn.summary ?? '', /greater than 0 mm/);

  const oversizeKo = validateRibInput(
    { length: 10000, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'ko',
    { hostBounds: bracket },
  );
  assert.equal(oversizeKo.valid, false);
  assert.equal(oversizeKo.allowPreview, false);
  assert.equal(oversizeKo.issues[0]?.code, 'OVERSIZE_LENGTH');
  assert.match(oversizeKo.summary ?? '', /256 mm/);

  const valid = validateRibInput(
    { length: 20, width: 2, protrusion: 4, center: { x: 0, y: 0, z: 0 } },
    'ko',
    { hostBounds: bracket },
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.allowPreview, true);
  assert.equal(valid.allowApply, true);
  assert.equal(valid.summary, null);
});

test('plastic helpers reject invalid numeric options with explicit RangeError instead of silent clamps', () => {
  assert.throws(() => computeRibMaxAllowedMm(null, 0), RangeError);
  assert.throws(() => computeRibMaxAllowedMm(null, -2), RangeError);
  assert.throws(() => computeRibMaxAllowedMm(null, 4, 0), RangeError);
  assert.throws(() => computeRibMaxAllowedMm({ sizeX: 0, sizeY: 0, sizeZ: 0 }), RangeError);
  assert.throws(() => computeRibMaxAllowedMm({ sizeX: Number.NaN, sizeY: 10, sizeZ: 10 }), RangeError);

  assert.throws(
    () =>
      resolveRecoveryBadgeAndDepthInputLayout(
        { x: 0, y: 0, width: 100, height: 30 },
        { x: 0, y: 20, width: 100, height: 30 },
        -4,
      ),
    RangeError,
  );
  assert.throws(
    () =>
      resolveBoreOverlayClearOfViewCube(
        { x: 100, y: 10, width: 80, height: 30 },
        { x: 120, y: 10, width: 80, height: 80 },
        Number.NaN,
      ),
    RangeError,
  );
});

test('text relief translates raw slab refusal, checks holes, localizes labels, and avoids badge overlap', () => {
  const holeCheck = evaluateTextReliefFaceEligibility(
    { hasInnerLoopsOrHoles: true, isPlanarUprightSlab: true, hasCurvedOuterEdge: false },
    'ko',
  );
  assert.equal(holeCheck.supported, false);
  assert.equal(holeCheck.code, 'UNSUPPORTED_FACE_WITH_HOLES');
  assert.match(holeCheck.message ?? '', /구멍이 없는 평면 슬래브/);

  const refusal = translateTextReliefKernelRefusal(
    'profile relief requires one line-only upright slab',
    'ko',
  );
  assert.equal(refusal.code, 'REQUIRES_PLAIN_UPRIGHT_SLAB');
  assert.equal(refusal.requiresKernelDetails, false);
  assert.match(refusal.message, /직선 외곽/);

  const labelsKo = getTextReliefLabels('ko');
  assert.equal(labelsKo.fontFile, '글꼴 파일');
  assert.equal(labelsKo.chooseFile, '파일 선택');
  assert.equal(labelsKo.emboss, '양각');

  assert.equal(formatTextReliefTargetDisplay('Extrude 1 · Top face', 'ko'), '돌출 1 · 윗면');

  const layout = resolveRecoveryBadgeAndDepthInputLayout(
    { x: 100, y: 20, width: 160, height: 32 },
    { x: 120, y: 40, width: 110, height: 36 },
    12,
  );
  assert.equal(layout.shifted, true);
  assert.ok(layout.depthInput.y >= layout.badge.y + layout.badge.height + 12);
});

test('plastic workspace polish localizes 7 split headers, clears ViewCube, aligns boss auto-start, and strips IDs', () => {
  assert.equal(getPlasticSplitHeader('ribs', 'ko'), '리브 · 웹 · 레스트');
  assert.equal(getPlasticSplitHeader('bosses', 'ko'), '보스 · 립/그루브');
  assert.equal(getPlasticSplitHeader('snapFits', 'ko'), '스냅핏');
  assert.equal(getPlasticSplitHeader('vents', 'ko'), '통풍구 · 리빙 힌지');
  assert.equal(getPlasticSplitHeader('cutouts', 'ko'), '컷아웃 · 키홀 · 너트 트랩');
  assert.equal(getPlasticSplitHeader('connectors', 'ko'), '커넥터 · O-링 글랜드');
  assert.equal(getPlasticSplitHeader('textRelief', 'ko'), '텍스트 · 프로파일 양각/음각');

  assert.equal(getPlasticFloatingLabel('boreDiameter', 'ko'), '보어 지름(Ø)');
  assert.equal(formatPlasticUndoToast('boss', 'ko'), '보스 실행을 취소했습니다');
  assert.equal(sanitizePlasticTargetLabel('돌출 8 (b3)', 'ko'), '돌출 8');
  assert.equal(sanitizePlasticTargetLabel('Extrude 1 · Top face', 'ko'), '돌출 1 · 윗면');

  const waiting = resolveBossAutoStartState(null, 'ko');
  assert.equal(waiting.phase, 'awaitingFace');
  assert.equal(waiting.inputOpen, false);

  const started = resolveBossAutoStartState('face-top-1', 'ko');
  assert.equal(started.phase, 'autoStarted');
  assert.equal(started.inputOpen, true);

  const cleared = resolveBoreOverlayClearOfViewCube(
    { x: 1100, y: 30, width: 120, height: 40 },
    { x: 1140, y: 20, width: 100, height: 100 },
    16,
  );
  assert.equal(cleared.adjusted, true);
  assert.ok(cleared.rect.x + cleared.rect.width + 16 <= 1140);
});

test('EN/KO commands and modeling locale files maintain 100% key parity under 40 KB', () => {
  const localesDir = resolve(import.meta.dirname, '../src/i18n/locales');
  for (const domain of ['commands.json', 'modeling.json']) {
    const enRaw = readFileSync(resolve(localesDir, 'en', domain));
    const koRaw = readFileSync(resolve(localesDir, 'ko', domain));
    assert.ok(enRaw.byteLength < 40 * 1024, `en/${domain} exceeds 40 KB`);
    assert.ok(koRaw.byteLength < 40 * 1024, `ko/${domain} exceeds 40 KB`);
    const enKeys = Object.keys(JSON.parse(enRaw.toString('utf8'))).sort();
    const koKeys = Object.keys(JSON.parse(koRaw.toString('utf8'))).sort();
    assert.deepEqual(enKeys, koKeys, `${domain} EN/KO keys must match 100%`);
  }
});

test('#1982 plastics KO tree labels, create<->re-edit label parity, and target face/vent fields', () => {
  assert.equal(formatTreeFeatureLabel('Vent (linear) 3 mm', 'ko'), '통풍구 (선형) 3 mm');
  assert.equal(formatTreeFeatureLabel('Vent (honeycomb) 2 mm', 'ko'), '통풍구 (벌집형) 2 mm');
  assert.equal(formatTreeFeatureLabel('Vent (radial) 1.5 mm', 'ko'), '통풍구 (방사형) 1.5 mm');
  assert.equal(formatTreeFeatureLabel('Lip 2.5 × 1.5 (inner)', 'ko'), '립 2.5 × 1.5 (안쪽)');
  assert.equal(formatTreeFeatureLabel('Groove 2 × 1 (outer)', 'ko'), '그루브 2 × 1 (바깥쪽)');

  assert.equal(translateNodeEditorFieldLabel('Outer Ø', 'ko'), '외경 Ø');
  assert.equal(translateNodeEditorFieldLabel('Radial ribs', 'ko'), '방사형 리브 수');
  assert.equal(translateNodeEditorFieldLabel('Base thickness', 'ko'), '밑면 두께');
  assert.equal(translateNodeEditorFieldLabel('Retention angle', 'ko'), '걸림 각도');
  assert.equal(translateNodeEditorFieldLabel('Rim width', 'ko'), '테두리 너비');
  assert.equal(translateNodeEditorFieldLabel('Spar width', 'ko'), '살대 너비');
  assert.equal(translateNodeEditorFieldLabel('Slot width', 'ko'), '슬롯 너비');
  assert.equal(translateNodeEditorFieldLabel('Cut depth (0: through)', 'ko'), '절삭 깊이 (0: 관통)');
  assert.equal(translateNodeEditorFieldLabel('Boundary shape', 'ko'), '경계 형상');
  assert.equal(translateNodeEditorFieldLabel('Centre U', 'ko'), '중심 U');
  assert.equal(translateNodeEditorFieldLabel('Centre V', 'ko'), '중심 V');
  assert.equal(translateNodeChoiceLabel('ko', 'Rectangle'), '직사각형');
  assert.equal(translateNodeChoiceLabel('ko', 'Circle'), '원형');
  assert.equal(translateNodeChoiceLabel('ko', 'Lip (raised)'), '립 (돌출)');
  assert.equal(translateNodeChoiceLabel('ko', 'Inner wall'), '안쪽 벽');

  const nodeEditorSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEditorSrc, /data-plastic-target-face=\{node\.kind\}/);
  assert.match(nodeEditorSrc, /node\?\.kind === 'vent'[\s\S]*key: 'boundary'/);
});

test('#2064: boss holeDepth > height guard, snap-fit footprint overhang check, and lip-groove KO choices', async () => {
  const { evaluateHudDomainGuards } = await import('../src/ui/hudDomainGuards');
  const { resolvePlasticFaceBoundViolation } = await import('../src/app/gizmoSafeLimits');

  const bossActive = {
    cmd: { id: 'mounting-boss', label: 'Mounting Boss', icon: 'cad-cylinder', group: 'create', available: () => ({ ok: true }), build: () => ({}) },
    ctx: { doc: { nodes: [], parameters: {}, outputs: {} }, bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [] } },
    values: { outerDiameter: 10, height: 10, holeDiameter: 3.5, holeDepth: 11, draft: 1.5 },
    preview: 'idle',
  } as any;
  const bossGuard = evaluateHudDomainGuards(bossActive, 'ko');
  assert.equal(bossGuard.domainBlocked, true);
  assert.ok(bossGuard.domainErrorSummary?.includes('11'));
  assert.ok(bossGuard.domainErrorSummary?.includes('10'));

  // Snap-fit base overhanging the 50 mm face edge at V=47 with baseThickness=2.2, hookUndercut=1.4 -> 47+3.6 > 50
  const bodyMesh = {
    positions: new Float32Array([0, 0, 20, 80, 0, 20, 80, 50, 20, 0, 50, 20]),
    faceOfVertex: new Int32Array([0, 0, 0, 0]),
    bounds: { min: [0, 0, 0], max: [80, 50, 20] },
    faces: [{ name: 'top', kind: 'plane', normal: [0, 0, 1], centroid: [40, 25, 20], area: 4000 }],
  };
  const snapActive = {
    cmd: { id: 'snap-fit', label: 'Snap-fit', icon: 'cad-extrude', group: 'create', available: () => ({ ok: true }), build: () => ({}) },
    ctx: { doc: { nodes: [], parameters: {}, outputs: {} }, bodies: [{ key: 'b0', mesh: bodyMesh }], selection: { bodies: [], faces: [{ body: 0, face: 0 }], edges: [], sketches: [] } },
    values: { beamLength: 10, width: 8, baseThickness: 2.2, hookUndercut: 1.4, direction: 0, x: 40, y: 47 },
    preview: 'idle',
  } as any;
  const snapViolation = resolvePlasticFaceBoundViolation(snapActive, [{ key: 'b0', mesh: bodyMesh }] as any);
  assert.ok(snapViolation, 'Expected snap-fit base footprint overhang violation at y=47 on 50 mm face');
  assert.equal(snapViolation?.fieldKey, 'y');

  // NodeEditor localizes lip-groove choices via i18n keys, preserves boss/rest draft [0,25] per specBounds (#1698), and validates holeDepth > height
  const nodeEditorSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/NodeEditor.tsx'), 'utf8');
  assert.match(nodeEditorSrc, /t\('hud\.lipGroove\.lipRaised'\)/);
  assert.match(nodeEditorSrc, /t\('hud\.lipGroove\.grooveRecessed'\)/);
  assert.match(nodeEditorSrc, /t\('hud\.lipGroove\.innerWall'\)/);
  assert.match(nodeEditorSrc, /t\('hud\.lipGroove\.outerWall'\)/);
  assert.match(nodeEditorSrc, /data-boss-hole-depth-error="true"/);
  assert.match(nodeEditorSrc, /node\?\.kind !== 'mounting-boss'\s*&& node\?\.kind !== 'plastic-rest'/);
  assert.match(nodeEditorSrc, /const sliderMin = specBounds\?\.min !== undefined && displayUnit === '°'/);
  assert.match(nodeEditorSrc, /const sliderMax = specBounds\?\.max !== undefined && displayUnit === '°'/);
  const hudSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /isBossOrRestDraftHudField[\s\S]*\?\s*25/);
  assert.match(hudSrc, /isBossOrRestDraftHudField[\s\S]*\?\s*0/);
});

test('#1992/#1990: snap-fit 99999 slider cap, boss single-callout above fields, vent chip KO, all plastics tooltips, tree labels, and toast/density polish', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { classifyCommandPrereq } = await import('../src/app/commandPrereq');
  const { localizeDiagnosticEntityChip } = await import('../src/ui/FeatureFailureNotice');
  const { renderPreservedBodyLabel, renderPreservedStepLabel } = await import('../src/ui/BodyBrowserRows');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  const appRoot = resolve(process.cwd(), 'src/ui/Hud.tsx').includes('/apps/cad-studio/')
    ? process.cwd()
    : resolve(import.meta.dirname, '..');

  // 1. Snap-fit width=99999: diagSafeMax (e.g. 54.4) must NEVER expand slider above fallbackQuickMax (25)
  const hudSrc = readFileSync(resolve(appRoot, 'src/ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /diagSafeMax !== null\s*\?\s*Math\.min\(fallbackQuickMax,\s*diagSafeMax\)\s*:\s*fallbackQuickMax/);
  const snapMsgKo = studioT('ko', 'hud.plastic.faceBoundsSizeLimit', {
    field: '너비',
    value: '99999',
    span: '64',
    max: '54.4',
  });
  assert.equal(snapMsgKo.includes('이(가)'), false, 'KO plastic face-bounds message must not contain awkward 이(가)');
  assert.match(snapMsgKo, /너비 값\(99999 mm\)이/);

  // 2. Boss oversize warning hoisted above .hud-fields AND excluded from applyShownBlocked duplicate callout
  const warningIdx = hudSrc.indexOf('data-hud-boss-oversize-warning="true"');
  const fieldsIdx = hudSrc.indexOf('<div className="hud-fields">');
  assert.ok(warningIdx > 0 && fieldsIdx > warningIdx, 'bossOversizeWarning must render above .hud-fields for zero-scroll visibility');
  assert.match(hudSrc, /applyShownBlocked[\s\S]*?!domainGuards\.bossOversizeWarning/);

  // 3. Vent error chip localizes Extrude 1 -> 돌출 1 in KO + Thin Extrude + footer-aware scroll clearance
  assert.equal(localizeDiagnosticEntityChip('Extrude 1 · Top face', 'ko'), '돌출 1 · 윗면');
  assert.equal(localizeDiagnosticEntityChip('Extrude 1 · 윗면', 'ko'), '돌출 1 · 윗면');
  assert.equal(localizeDiagnosticEntityChip('Thin Extrude 2 · Side 3', 'ko'), '박판 돌출 2 · 측면 3');
  assert.equal(localizeDiagnosticEntityChip('Mounting boss 2 · Top face', 'ko'), '마운팅 보스 2 · 윗면');
  const noticeSrc = readFileSync(resolve(appRoot, 'src/ui/FeatureFailureNotice.tsx'), 'utf8');
  assert.match(noticeSrc, /safeBottom\s*=\s*scrollerRect\.bottom\s*-\s*footerHeight\s*-\s*12/);

  // 4. All 18 Plastics commands localize their unavailable prerequisite tooltips cleanly in KO
  const plasticIds = new Set([
    'mounting-boss', 'lip-groove', 'snap-fit', 'snap-groove', 'keyhole-slot', 'captive-nut-slot',
    'panel-cutout', 'cable-grommet', 'vent', 'web', 'plastic-rest', 'living-hinge', 'crush-rib',
    'rib', 'text-relief', 'profile-relief', 'cylindrical-wrap', 'connector',
  ]);
  const emptyCtx = {
    doc: { nodes: [], outputs: {}, sketches: {} },
    bodies: [],
    selection: { bodies: [], faces: [], edges: [], sketches: [], vertices: [] },
    sketch: null,
  } as any;
  let checkedCount = 0;
  for (const cmd of commands) {
    if (!plasticIds.has(cmd.id) || !cmd.available) continue;
    const avail = cmd.available(emptyCtx);
    if (avail.ok) continue;
    checkedCount++;
    const prereqKo = classifyCommandPrereq(avail.reason, 'ko');
    assert.ok(
      /[가-힣]/.test(prereqKo.reason),
      `Plastics command "${cmd.id}" KO tooltip must be localized (got "${prereqKo.reason}")`,
    );
    assert.equal(
      /^(?:Select one|Pick one|Load your)\b/i.test(prereqKo.reason),
      false,
      `Plastics command "${cmd.id}" KO tooltip leaked English prefix: "${prereqKo.reason}"`,
    );
  }
  assert.ok(checkedCount >= 16, `Expected >= 16 unavailable Plastics commands checked, got ${checkedCount}`);

  // 5. Browser tree Boss & Vent labels avoid broken mid-parenthesis / squashed-prefix flex splits
  const ventBodyEl = renderPreservedBodyLabel('돌출 8', '통풍구 (직선 슬롯) 3 mm', true);
  assert.equal((ventBodyEl.props as { style?: unknown }).style, undefined, 'Parenthesized Vent body row should use single-ellipsis span');
  const ventStepEl = renderPreservedStepLabel('통풍구 (직선 슬롯) 3 mm');
  assert.equal((ventStepEl.props as { style?: unknown }).style, undefined, 'Parenthesized Vent step row should use single-ellipsis span');
  const bossStepEl = renderPreservedStepLabel('마운팅 보스 Ø10 × 14');
  assert.equal((bossStepEl.props as { style?: unknown }).style, undefined, 'Compact Korean Boss step with wide dual dim should not crush prefix');

  // 6. SmartDirectBanner ARIA labels, SelectionSingleBodyCard density label, & Plastics completion toast
  const bannerSrc = readFileSync(resolve(appRoot, 'src/app/controllers/stageOverlays/SmartDirectBanner.tsx'), 'utf8');
  assert.match(bannerSrc, /aria-label=\{t\('smartDirect\.banner\.toolbarAria'\)\}/);
  assert.match(bannerSrc, /aria-label=\{t\('smartDirect\.banner\.edgeModeAria'\)\}/);
  assert.match(bannerSrc, /aria-label=\{t\('smartDirect\.banner\.faceModeAria'\)\}/);
  const singleBodySrc = readFileSync(resolve(appRoot, 'src/ui/SelectionSingleBodyCard.tsx'), 'utf8');
  assert.match(singleBodySrc, /t\('inspector\.material\.densityLabel'\)/);
  const applySrc = readFileSync(resolve(appRoot, 'src/state/useStudioCommandApply.ts'), 'utf8');
  assert.match(applySrc, /PLASTIC_FEATURE_TOAST_CMD_IDS[\s\S]*'mounting-boss'[\s\S]*'vent'/);
  assert.match(applySrc, /hud\.commandAppliedUndoHint/);

  // 7. EN/KO key parity across hud.json, modeling.json, inspector.json
  const localesDir = resolve(appRoot, 'src/i18n/locales');
  for (const domain of ['hud.json', 'modeling.json', 'inspector.json']) {
    const enKeys = Object.keys(JSON.parse(readFileSync(resolve(localesDir, 'en', domain), 'utf8'))).sort();
    const koKeys = Object.keys(JSON.parse(readFileSync(resolve(localesDir, 'ko', domain), 'utf8'))).sort();
    assert.deepEqual(enKeys, koKeys, `${domain} EN/KO keys must match 100%`);
  }
});
