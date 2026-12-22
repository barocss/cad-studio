import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { BrepProjection } from '@barocss/cad';
import { layoutSheet, toSheet, type DrawingDimension, type DrawingSettings, type DrawingViews } from '@barocss/cad-model/drawing';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';

import {
  capAndClampAutoDimensions,
  checkDrawingViewsFit,
  fitDrawingScaleChange,
} from '../src/ui/drawing/drawingAutoDimFit';
import { shouldAutoFocusHandleValueBox } from '../src/viewport/HandleValueBox';
import { sketchProfileSummary, sketchStatus } from '../src/ui/sketchSettledStatus';
import { translateDrawingSectionError } from '../src/i18n/drawingPanelsI18n';
import { translateNodeFieldLabel } from '../src/i18n/fieldsRibbonI18n';
import { t as studioT } from '../src/i18n/studioI18n';

const SRC_DIR = fs.existsSync(path.resolve(process.cwd(), 'src/ui/Hud.tsx'))
  ? path.resolve(process.cwd(), 'src')
  : path.resolve(process.cwd(), 'apps/cad-studio/src');

function makeProjection(w: number, h: number): BrepProjection {
  return {
    view: 'front',
    min: [0, 0],
    max: [w, h],
    edges: [],
    curves: [],
    faces: [],
  } as unknown as BrepProjection;
}

function makeViews(lengthX: number, heightY: number, depthZ: number): DrawingViews {
  return {
    front: makeProjection(lengthX, heightY),
    top: makeProjection(lengthX, depthZ),
    right: makeProjection(depthZ, heightY),
    iso: makeProjection(Math.max(lengthX, depthZ), Math.max(heightY, depthZ)),
  } as unknown as DrawingViews;
}

function makeBaseSettings(overrides: Partial<DrawingSettings> = {}): DrawingSettings {
  return {
    sheet: 'A4',
    projection: 'third',
    dimensions: [],
    ...overrides,
  } as DrawingSettings;
}

function makeAutoLinearDim(
  id: string,
  view: 'front' | 'top' | 'right',
  orient: 'horizontal' | 'vertical',
  a: [number, number],
  b: [number, number],
  place: [number, number],
): DrawingDimension {
  return {
    id,
    kind: 'linear',
    view,
    orient,
    a: { kind: 'point', at: a },
    b: { kind: 'point', at: b },
    place,
    auto: true,
  } as unknown as DrawingDimension;
}

test('P1: Hud numeric field keeps mount-stable wrapper across empty <-> number transitions', () => {
  const hudSrc = fs.readFileSync(path.join(SRC_DIR, 'ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /const isQuickSliderField =/);
  assert.match(hudSrc, /data-hud-num-stack=\{field\.key\}/);
  // Ensure control is wrapped inside if (isQuickSliderField) rather than if (showQuickSlider)
  assert.doesNotMatch(hudSrc, /if \(showQuickSlider\) \{\s*const curNum[\s\S]{0,600}control = \(/);
});

test('P1: HandleValueBox never steals focus while user is typing in a HUD or Dock input', () => {
  const ownInput = { tagName: 'INPUT' };
  const hudInput = {
    tagName: 'INPUT',
    isContentEditable: false,
    getAttribute: () => null,
    closest: (sel: string) => (sel.includes('.hud') ? {} : null),
  };
  const bodyEl = {
    tagName: 'BODY',
    isContentEditable: false,
    getAttribute: () => null,
    closest: () => null,
  };

  assert.equal(shouldAutoFocusHandleValueBox(true, false, hudInput, ownInput), false);
  assert.equal(shouldAutoFocusHandleValueBox(true, false, { tagName: 'TEXTAREA' }, ownInput), false);
  assert.equal(
    shouldAutoFocusHandleValueBox(true, false, { tagName: 'DIV', getAttribute: () => 'spinbutton' }, ownInput),
    false,
  );
  assert.equal(shouldAutoFocusHandleValueBox(true, true, bodyEl, ownInput), false);
  assert.equal(shouldAutoFocusHandleValueBox(false, false, bodyEl, ownInput), false);
  assert.equal(shouldAutoFocusHandleValueBox(true, false, bodyEl, ownInput), true);
  assert.equal(shouldAutoFocusHandleValueBox(true, false, ownInput, ownInput), true);
});

test('P1: capAndClampAutoDimensions caps excessive T-slot linear chains & clamps inside A4 border', () => {
  const views = makeViews(200, 20, 20);
  // Simulate a dense 17-step overflowing auto-dimension chain above the front view
  const dims: DrawingDimension[] = [];
  for (let i = 0; i < 17; i++) {
    dims.push(
      makeAutoLinearDim(
        `d-${i}`,
        'front',
        'horizontal',
        [i * 5, 20],
        [200 - i * 3, 20],
        [100, 20 + (10 + i * 12) * 2],
      ),
    );
  }
  // Plus a user-authored dimension that must never be dropped
  const manualDim = {
    ...makeAutoLinearDim('manual-1', 'front', 'horizontal', [0, 0], [200, 0], [100, -10]),
    auto: undefined,
  } as unknown as DrawingDimension;
  dims.push(manualDim);

  const settings = makeBaseSettings({ scale: 0.5, dimensions: dims });
  const result = capAndClampAutoDimensions(settings, views, []);

  assert.ok(result.droppedCount >= 13, `expected dense 17-row stack to be capped, dropped=${result.droppedCount}`);
  const survivingAuto = result.settings.dimensions.filter(d => d.auto);
  assert.ok(survivingAuto.length <= 4, `expected <= 4 auto rows on side, got ${survivingAuto.length}`);
  assert.ok(result.settings.dimensions.some(d => d.id === 'manual-1'), 'manual dimension must be preserved');

  // Every surviving auto dimension must project strictly inside the A4 printable frame
  const layout = layoutSheet(views, result.settings);
  const [fx0, fy0, fx1, fy1] = layout.frame;
  for (const dim of survivingAuto) {
    if ('place' in dim && Array.isArray(dim.place)) {
      const [sx, sy] = toSheet(layout.views.front, dim.place);
      assert.ok(sx >= fx0 && sx <= fx1, `sx=${sx} must stay inside frame [${fx0}, ${fx1}]`);
      assert.ok(sy >= fy0 && sy <= fy1, `sy=${sy} must stay inside frame [${fy0}, ${fy1}]`);
    }
  }
});

test('P1: fitDrawingScaleChange prevents 1:20 -> 1:5 overflow on large part by auto-fitting safely', () => {
  // Large 1200 x 300 x 300 mm part: fits at 1:10 or 1:20 on A4, overflows badly at 1:5 (0.2)
  const views = makeViews(1200, 300, 300);
  const initialSettings = makeBaseSettings({
    scale: 0.05, // 1:20
    dimensions: [
      makeAutoLinearDim('d-overall', 'front', 'horizontal', [0, 300], [1200, 300], [600, 500]),
    ],
  });

  // Verify 1:5 directly would indeed overflow A4
  const unsafeLayout = layoutSheet(views, { ...initialSettings, scale: 0.2 });
  assert.equal(checkDrawingViewsFit(unsafeLayout).fits, false);

  const fitted = fitDrawingScaleChange(views, initialSettings, 0.05, 0.2, []);
  assert.equal(fitted.autoFittedFrom, 0.2);
  assert.ok(fitted.appliedScale < 0.2, `expected auto-fitted scale < 0.2, got ${fitted.appliedScale}`);

  const safeLayout = layoutSheet(views, fitted.settings);
  assert.equal(checkDrawingViewsFit(safeLayout).fits, true, 'auto-fitted layout must fit cleanly inside A4');
});

test('P2: MatePanel has only ONE 메이트 적용 primary button & SketchToolDock uses cad-extrude icon', () => {
  const matePanelSrc = fs.readFileSync(path.join(SRC_DIR, 'ui/MatePanel.tsx'), 'utf8');
  const applyMatches = matePanelSrc.match(/t\('mate\.action\.apply'\)/g) ?? [];
  assert.equal(applyMatches.length, 1, `expected single mate.action.apply button, found ${applyMatches.length}`);
  assert.doesNotMatch(matePanelSrc, /data-mate-footer-apply/);

  const dockSrc = fs.readFileSync(path.join(SRC_DIR, 'ui/SketchToolDock.tsx'), 'utf8');
  assert.match(dockSrc, /icon=\{<Icon name="cad-extrude" \/>\}/);
  assert.doesNotMatch(dockSrc, /icon=\{<Icon name="extrude" \/>\}/);

  const planePickerSrc = fs.readFileSync(path.join(SRC_DIR, 'ui/SketchPlanePickerOverlay.tsx'), 'utf8');
  assert.match(planePickerSrc, /data-sketch-plane-actions="true"/);
  assert.match(planePickerSrc, /whitespace-nowrap/);

  const asmInspectorSrc = fs.readFileSync(path.join(SRC_DIR, 'ui/AssemblySdkInspectorSection.tsx'), 'utf8');
  assert.match(asmInspectorSrc, /className="font-mono normal-case" data-sdk-clash-volume-total="true"/);
});

test('P2: Unconstrained 4-DOF rectangle does NOT claim 완전 구속됨 on status/profile summary', () => {
  const rect: SketchShape = {
    kind: 'rectangle',
    a: [0, 0],
    b: [40, 20],
  };
  const sketch = {
    shape: rect,
    done: [],
    tool: 'select',
  } as unknown as SketchState;

  const summaryKo = sketchProfileSummary(sketch, null, {}, 'ko');
  assert.equal(summaryKo.constraintTone, 'warn');
  assert.match(summaryKo.constraintLabel ?? '', /4\s*(DOF|자유도)/);
  assert.doesNotMatch(summaryKo.constraintLabel ?? '', /완전 구속/);

  const status = sketchStatus(rect, null, 'select', {});
  assert.equal(status.warn, true);
  assert.match(status.text, /4\s*(DOF|자유도)/);

  // Fully constrained rectangle (fixed + width & height expressions) reports fully constrained
  const fixedRect = {
    kind: 'rectangle',
    a: [0, 0],
    b: [40, 20],
    fixed: true,
    expressions: { width: '40', height: '20' },
  } as unknown as SketchShape;
  const fixedSummaryKo = sketchProfileSummary(
    { ...sketch, shape: fixedRect } as unknown as SketchState,
    null,
    {},
    'ko',
  );
  assert.equal(fixedSummaryKo.constraintTone, 'ok');
  assert.equal(fixedSummaryKo.constraintLabel, studioT('ko', 'sketch.summary.fullyConstrained'));
});

test('P2: Korean i18n sweep translates Drawing, Assembly, and Design strings cleanly', () => {
  const secErr = translateDrawingSectionError('ko', 'Nothing of the part lies behind y = 50 mm.');
  assert.ok(!secErr.includes('Nothing of the part'), `expected Korean section error, got: ${secErr}`);
  assert.ok(secErr.includes('y = 50 mm'), `expected coordinate preserved in: ${secErr}`);

  assert.equal(translateNodeFieldLabel('ko', 'Wall'), '벽 두께');
  assert.equal(studioT('ko', 'hud.guidance.holeFaceHint'), '구멍이 진입할 평면을 선택하세요.');
  assert.equal(studioT('ko', 'drawing.section.sheetsHeading'), '시트');
  assert.equal(studioT('ko', 'drawing.section.detailsHeading'), '상세 뷰');
  assert.equal(studioT('ko', 'drawing.section.breaksHeading'), '파단 뷰');
  assert.equal(studioT('ko', 'drawing.fitLists.summary'), '끼워맞춤 치수 목록');
  assert.equal(studioT('ko', 'drawing.bom.boughtLibraryPart'), '구매품 (라이브러리 부품)');
  assert.equal(studioT('ko', 'mate.connector.label'), '커넥터');
  assert.equal(studioT('ko', 'gravity.title'), '정적 중력 해석');
  assert.equal(studioT('ko', 'gravity.status.notCalculated'), '미계산');
});
