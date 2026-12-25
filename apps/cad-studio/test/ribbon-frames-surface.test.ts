import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMAIN_RIBBON_GROUPS, resolveCommandsById, ribbonShortLabel } from '../src/app/designRibbonDomains';
import { SKETCH3D_COMMAND } from '../src/skeleton/useSkeletonEditor';
import { CONVERGENT_MESH_COMMAND, PALETTE_EXTRA, SUBD_TO_NURBS_COMMAND } from '../src/app/studioConstants';
import { nextUniqueMeshBodyName } from '../src/ui/meshToBrepFlowModel';
import { evaluateHudDomainGuards } from '../src/ui/hudDomainGuards';
import { replaceInternalBodyIds } from '../src/ui/FeatureFailureNotice';
import { formatTreeBodyDisplayName } from '../src/ui/BodyBrowserRows';
import { isTrackableModelCommandId } from '../src/app/repeatCommand';

test('Frames ribbon exposes 3D Sketch and Surface ribbon exposes Boundary Fill', () => {
  const framesIds = DOMAIN_RIBBON_GROUPS.frames.flatMap(g => g.ids);
  assert.ok(framesIds.includes('sketch3d'), 'Frames ribbon should include sketch3d');
  const resolvedFrames = resolveCommandsById(framesIds, [SKETCH3D_COMMAND]);
  assert.ok(resolvedFrames.some(c => c.id === 'sketch3d'));
  assert.equal(ribbonShortLabel(SKETCH3D_COMMAND), '3D Sketch');

  const surfaceIds = DOMAIN_RIBBON_GROUPS.surface.flatMap(g => g.ids);
  assert.ok(surfaceIds.includes('boundary-fill'), 'Surface ribbon should include boundary-fill');
  const resolvedSurface = resolveCommandsById(surfaceIds);
  const boundaryFill = resolvedSurface.find(c => c.id === 'boundary-fill');
  assert.ok(boundaryFill);
  assert.equal(ribbonShortLabel(boundaryFill), 'Boundary Fill');
});

test('#1391: Frames ribbon exposes Cut List, Mesh ribbon compacts into split items, and Frame/Modal/Timeline KO i18n is complete', async () => {
  const { FRAME_CUT_LIST_COMMAND } = await import('../src/app/studioConstants');
  const { t } = await import('../src/i18n/studioI18n');
  const {
    translateHudFieldLabel,
    translateNodeChoiceLabel,
    translateNoticeText,
    formatTreeFeatureLabel,
  } = await import('../src/i18n/fieldsRibbonI18n');

  // 1. Frame Cut List entry point in Frames ribbon
  const framesIds = DOMAIN_RIBBON_GROUPS.frames.flatMap(g => g.ids);
  assert.ok(framesIds.includes('frame-cut-list'), 'Frames ribbon should include frame-cut-list');
  const resolvedCutList = resolveCommandsById(['frame-cut-list']);
  assert.equal(resolvedCutList.length, 1);
  assert.equal(ribbonShortLabel(FRAME_CUT_LIST_COMMAND), 'Cut List');
  const emptyAvail = FRAME_CUT_LIST_COMMAND.available!({
    doc: { version: 1, parameters: {}, nodes: [], outputs: {} },
    bodies: [],
    selection: { faces: [], edges: [], bodies: [] },
  });
  assert.equal(emptyAvail.ok, false);
  const readyAvail = FRAME_CUT_LIST_COMMAND.available!({
    doc: { version: 1, parameters: {}, nodes: [{ kind: 'frame' } as never], outputs: {} },
    bodies: [],
    selection: { faces: [], edges: [], bodies: [] },
  });
  assert.equal(readyAvail.ok, true);

  // 2. Mesh ribbon retains all 9 commands while compacting into split tiles to prevent right-edge clipping
  const meshIds = DOMAIN_RIBBON_GROUPS.mesh.flatMap(g => g.ids);
  for (const id of ['solid-to-mesh', 'mesh-repair', 'convert-mesh-to-cad', 'fit-mesh-section', 'decimate', 'hollow', 'lattice', 'split-bed', 'cell-grid']) {
    assert.ok(meshIds.includes(id), `Mesh ribbon must keep ${id}`);
  }
  const meshTileCount = DOMAIN_RIBBON_GROUPS.mesh.reduce((n, g) => n + (g.items?.length ?? g.ids.length), 0);
  assert.ok(meshTileCount <= 6, `Mesh ribbon top-level tiles should be <= 6 (got ${meshTileCount})`);

  // 3. KO translations for Frame, End Cap, Discard modal, Timeline Set key, and Surface Patch G0 label
  assert.equal(t('ko', 'modeExit.discardFeature'), '피처 변경 사항을 취소하시겠습니까?');
  assert.equal(t('ko', 'modeExit.keepEditing'), '계속 편집');
  assert.equal(t('ko', 'modeExit.discardChanges'), '변경 사항 취소');
  assert.equal(t('ko', 'render.timeline.setKey'), '키 설정');
  assert.equal(t('ko', 'hud.choice.c0Position'), 'G0 위치 연속');
  assert.equal(translateHudFieldLabel('ko', 'Lines through (centroid)'), '기준선 통과 위치 (도심)');
  assert.equal(translateHudFieldLabel('ko', 'Outer corner radius (estimate)'), '외부 모서리 반지름 (추정)');
  assert.equal(translateHudFieldLabel('ko', 'Corner at point 1'), '점 1 코너 접합');
  assert.equal(translateHudFieldLabel('ko', 'Point 1 weld gap'), '점 1 용접 간격');
  assert.equal(translateHudFieldLabel('ko', 'Point 1 notch'), '점 1 노치');
  assert.equal(translateNodeChoiceLabel('ko', 'Mitre'), '연귀 이음 (마이터)');
  assert.equal(translateNodeChoiceLabel('ko', 'Ordered trim'), '순서별 절단');
  assert.equal(translateNodeChoiceLabel('ko', 'Over the end'), '끝단 덮개형');
  assert.match(translateNoticeText('ko', 'Pick one frame member for the cap.'), /프레임 부재/);
  assert.match(translateNoticeText('ko', 'Pick one finished sketch (or one curve) to project onto faces.'), /투영할/);
  assert.equal(formatTreeFeatureLabel('Surface patch · G1', 'ko'), '곡면 패치 · G1');
  assert.equal(formatTreeFeatureLabel('Surface deboss · BAROCSS', 'ko'), '곡면 디보스 · BAROCSS');
  assert.equal(formatTreeFeatureLabel('Sweep along coil', 'ko'), '코일 스윕');
});

test('Mesh Labs & Frame Labs Wave 10B guards: unique mesh naming, decimate keep bounds, palette commands, internal ID cleanup & repeat filter (#1398, #1399, #1400)', () => {
  // 1. Convergent Mesh & SubD->NURBS commands registered in Ctrl+K palette
  assert.ok(PALETTE_EXTRA.some(c => c.id === CONVERGENT_MESH_COMMAND.id && /컨버전트/.test(c.keywords ?? '')));
  assert.ok(PALETTE_EXTRA.some(c => c.id === SUBD_TO_NURBS_COMMAND.id && /nurbs/i.test(c.keywords ?? '')));

  // 2. Unique numbered mesh body names avoid duplicate `Mesh Box Mesh`
  const emptyDoc = { version: 1 as const, parameters: {}, nodes: [] };
  const first = nextUniqueMeshBodyName(emptyDoc, 'Box');
  assert.equal(first, 'Box Mesh 1');
  const second = nextUniqueMeshBodyName(
    { ...emptyDoc, nodes: [{ kind: 'mesh', name: first, unit: 'mm', positions: [], indices: [] } as never] },
    'Mesh Box Mesh',
  );
  assert.equal(second, 'Box Mesh 2');

  // 3. Decimate Keep % client-side validation blocks 0, -10, and 100 immediately
  const makeDecimateActive = (keep: number) => ({
    cmd: { id: 'decimate', label: 'Simplify mesh', icon: 'cad-decimate', group: 'modify' as const, available: () => ({ ok: true as const }) },
    ctx: { doc: emptyDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    values: { target: 'ratio', keep },
    preview: 'ok' as const,
  });
  for (const badKeep of [0, -10, 100]) {
    const guard = evaluateHudDomainGuards(makeDecimateActive(badKeep), 'ko');
    assert.equal(guard.domainBlocked, true, `Keep % = ${badKeep} must be immediately blocked`);
    assert.match(guard.domainErrorSummary ?? '', /1%.*99%/);
  }
  assert.equal(evaluateHudDomainGuards(makeDecimateActive(50), 'ko').domainBlocked, false);

  // 4. Internal body ID `b0_part7` replaced with readable member label
  const cleanedKo = replaceInternalBodyIds('Cannot cap b0_part7 (butted end)', 'ko');
  assert.ok(!cleanedKo.includes('b0_part7'), `expected no raw b0_part7, got: ${cleanedKo}`);
  assert.ok(cleanedKo.includes('부재 #8'), `expected readable member label, got: ${cleanedKo}`);

  // 5. Browser tree compacts frame member names while preserving member index `#3`
  assert.equal(formatTreeBodyDisplayName('Frame RHS 40×40×3 · 8 members · member 3'), 'Frame RHS 40×40×3 #3');

  // 6. Flat pattern modal command does not linger as Repeat Last Command (`전개도 ⇧R`) across domain switches
  assert.equal(isTrackableModelCommandId('sheet-flat-pattern'), false);
});

test('#1891: Frame Labs defaults to single sketch path without placing lock, exposes selection guidance, and localizes End Cap CAP_END refusal', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { emptyDoc, withNode } = await import('@barocss/cad-model/doc');
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { awaitingSelectionGuidance } = await import('../src/app/useFeatureDiagnostic');
  const { localizeExtraValidationHint, localizeExtraValidationTitle } = await import('../src/ui/FeatureFailureNotice');

  // 1. Single rectangle sketch doc -> launching Frame auto-selects skeleton='sketch' with sketchRef='0'
  const sketchDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [80, 60] });
  const wrappedFrame = resolveStudioCommand(commands.find(c => c.id === 'frame')!);
  const defaults = wrappedFrame.defaults!({ doc: sketchDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } });
  assert.equal(defaults.skeleton, 'sketch', 'Frame on single-sketch doc must auto-select sketch skeleton');
  assert.equal(defaults.sketchRef, '0');

  // 2. Frame edges mode with 0 selected edges returns neutral selection guidance instead of silent empty state
  const guide = awaitingSelectionGuidance('frame', { faces: [], edges: [], bodies: [] }, 0, false, { skeleton: 'edges' });
  assert.ok(guide, 'Frame edges mode with 0 selection must show selection guidance');
  assert.equal(guide.badge, 'pick path');

  // 3. End Cap refusal title & secondary hint localize cleanly to Korean
  const koTitle = localizeExtraValidationTitle('The end cap does not fit that end', 'ko');
  const koHint = localizeExtraValidationHint(
    'A cap sits on a square end (not a mitre, butt, cope or trim); a plug (inset) needs a section with one bore.',
    'ko',
  );
  assert.ok(koTitle && /엔드 캡/.test(koTitle), `Expected localized End Cap title, got: ${koTitle}`);
  assert.ok(koHint && /직각\(90°\)/.test(koHint) && !/square end/i.test(koHint), `Expected localized End Cap hint, got: ${koHint}`);
});
