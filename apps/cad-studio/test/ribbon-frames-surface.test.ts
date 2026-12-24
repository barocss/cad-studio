import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMAIN_RIBBON_GROUPS, resolveCommandsById, ribbonShortLabel } from '../src/app/designRibbonDomains';
import { SKETCH3D_COMMAND } from '../src/skeleton/useSkeletonEditor';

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
