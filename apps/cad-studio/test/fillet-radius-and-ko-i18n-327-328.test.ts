import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { setBodyPrintFace } from '@barocss/cad-model/mfg';
import { xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import {
  MIN_SKETCH_FILLET_RADIUS_MM,
  commitOrRestoreSketchFilletRadius,
  createFilletRadiusKeyBlurHandlers,
  isValidSketchFilletRadiusInput,
} from '../src/ui/SketchToolDock';
import { collectFilletableSketchCorners, evaluateInteractiveCornerFillet } from '../src/sketch/sketchCornerFillet';
import { wrapCombineCommand } from '../src/app/combineCommand';
import { SelectionInspector } from '../src/ui/SelectionInspector';

function withMockLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

function makeCircleOnlySketch(): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    done: [{ kind: 'circle', center: [0, 0], radius: 15 }],
    shape: null,
    construct: false,
    snap: 1,
    constraints: [],
  } as unknown as SketchState;
}

function makeEmptySketch(): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    done: [],
    shape: null,
    construct: false,
    snap: 1,
    constraints: [],
  } as unknown as SketchState;
}

test('#328 Case A: SketchToolDock fillet radius input syncs/restores invalid drafts on blur, Enter & Escape without double commits', () => {
  assert.equal(MIN_SKETCH_FILLET_RADIUS_MM, 0.25);
  assert.equal(isValidSketchFilletRadiusInput(''), false);
  assert.equal(isValidSketchFilletRadiusInput('   '), false);
  assert.equal(isValidSketchFilletRadiusInput('0'), false);
  assert.equal(isValidSketchFilletRadiusInput('0.1'), false);
  assert.equal(isValidSketchFilletRadiusInput('-2'), false);
  assert.equal(isValidSketchFilletRadiusInput('NaN'), false);
  assert.equal(isValidSketchFilletRadiusInput('0.25'), true);
  assert.equal(isValidSketchFilletRadiusInput('4'), true);

  assert.deepEqual(commitOrRestoreSketchFilletRadius('0', 4), { valid: false, valueMm: 4, display: '4' });
  assert.deepEqual(commitOrRestoreSketchFilletRadius('0.1', 4), { valid: false, valueMm: 4, display: '4' });
  assert.deepEqual(commitOrRestoreSketchFilletRadius('', 4), { valid: false, valueMm: 4, display: '4' });
  assert.deepEqual(commitOrRestoreSketchFilletRadius('6.5', 4), { valid: true, valueMm: 6.5, display: '6.5' });

  const skipNextBlurRef = { current: false };
  let displayed = '4';
  const committed: number[] = [];
  const handlers = createFilletRadiusKeyBlurHandlers({
    skipNextBlurRef,
    fallbackMm: 4,
    setInput: next => { displayed = next; },
    onChangeRadius: r => { committed.push(r); },
  });

  // 1) Blur with invalid '0.1' restores '4' and does not call onChangeRadius
  handlers.onBlur({ currentTarget: { value: '0.1' } });
  assert.equal(displayed, '4');
  assert.deepEqual(committed, []);

  // 2) Blur with empty '' restores '4'
  handlers.onBlur({ currentTarget: { value: '' } });
  assert.equal(displayed, '4');
  assert.deepEqual(committed, []);

  // 3) Enter with valid '6' + synchronous blur() commits strictly ONCE
  const enterValidTarget = {
    value: '6',
    blur() { handlers.onBlur({ currentTarget: enterValidTarget }); },
  };
  handlers.onKeyDown({
    key: 'Enter',
    currentTarget: enterValidTarget,
    stopPropagation: () => {},
    preventDefault: () => {},
  });
  assert.equal(displayed, '6');
  assert.deepEqual(committed, [6]);
  assert.equal(skipNextBlurRef.current, false);

  // 4) Enter with invalid '0' + synchronous blur() restores fallback '4' with zero commit
  const enterInvalidTarget = {
    value: '0',
    blur() { handlers.onBlur({ currentTarget: enterInvalidTarget }); },
  };
  handlers.onKeyDown({
    key: 'Enter',
    currentTarget: enterInvalidTarget,
    stopPropagation: () => {},
    preventDefault: () => {},
  });
  assert.equal(displayed, '4');
  assert.deepEqual(committed, [6]);

  // 5) Escape with valid draft '10' + synchronous blur() restores fallback '4' with zero commit
  const escTarget = {
    value: '10',
    blur() { handlers.onBlur({ currentTarget: escTarget }); },
  };
  handlers.onKeyDown({
    key: 'Escape',
    currentTarget: escTarget,
    stopPropagation: () => {},
    preventDefault: () => {},
  });
  assert.equal(displayed, '4');
  assert.deepEqual(committed, [6]);

  // Source wiring check: aria-invalid + destructive border + onBlur/onKeyDown on data-sketch-fillet-radius-input
  const dockSrc = readFileSync(resolve(process.cwd(), 'src/ui/sketchDock/SketchDockCornerAndTransformPills.tsx'), 'utf8');
  assert.ok(dockSrc.includes('aria-invalid={filletRadiusInvalid ? true : undefined}'));
  assert.ok(dockSrc.includes('border-destructive text-destructive'));
  assert.ok(dockSrc.includes('onBlur={e => filletHandlers.onBlur(e)}'));
});

test('#328 Case B: keyboard F shortcut routes through handleRequestFilletPathEdit guard when 0 filletable corners exist', () => {
  assert.equal(collectFilletableSketchCorners(makeEmptySketch()).length, 0);
  assert.equal(collectFilletableSketchCorners(makeCircleOnlySketch()).length, 0);

  const overlaySrc = readFileSync(resolve(process.cwd(), 'src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.ok(overlaySrc.includes("} else if (action.mode === 'fillet') {"));
  assert.ok(overlaySrc.includes('handleRequestFilletPathEdit();'));
  assert.ok(!overlaySrc.includes("action.mode === 'scale' || action.mode === 'fillet'"));
});

test('#327: Combine errors, sketchCornerFillet errors, Hud buttons & active Print Face Bed Z=0 localize in KO with 100% key parity', () => {
  const baseUnion = commands.find(c => c.id === 'union');
  assert.ok(baseUnion);
  const wrapped = wrapCombineCommand(baseUnion);

  let doc1: StudioDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [20, 20],
  });
  doc1 = withNode(doc1, { kind: 'extrude', sketch: 0, height: 10 });
  const eval1 = evaluateDoc(doc1, 1);
  assert.equal(eval1.ok, true);
  if (!eval1.ok) return;

  const ctx1: Ctx = {
    doc: doc1,
    bodies: eval1.bodies,
    selection: { bodies: [0], faces: [], edges: [] },
    sketches: [0],
  } as unknown as Ctx;

  withMockLocale('ko', () => {
    const avail = wrapped.available(ctx1);
    assert.equal(avail.ok, false);
    if (!avail.ok) {
      assert.equal(avail.reason, '결합하려면 솔리드 바디가 2개 이상 필요합니다.');
    }
    assert.throws(
      () => wrapped.build!(ctx1, { op: 'union', target: '0', tool: '9' }),
      /결합할 유효한 바디 2개를 선택하세요\./,
    );
    assert.throws(
      () => wrapped.build!(ctx1, { op: 'union', target: '0', tool: '0' }),
      /대상 바디와 도구 바디는 서로 다른 바디여야 합니다\./,
    );

    const circleSketch = makeCircleOnlySketch();
    const missingRes = evaluateInteractiveCornerFillet(
      circleSketch,
      { shapeIndex: 9, vertexIndex: 0, point: [0, 0], isRectangle: false },
      4,
    );
    assert.equal(missingRes.ok, false);
    if (!missingRes.ok) {
      assert.equal(missingRes.reason, '대상 도형이 스케치에 더 이상 존재하지 않습니다.');
    }

    const circleRes = evaluateInteractiveCornerFillet(
      circleSketch,
      { shapeIndex: 0, vertexIndex: 0, point: [15, 0], isRectangle: false },
      4,
    );
    assert.equal(circleRes.ok, false);
    if (!circleRes.ok) {
      assert.equal(circleRes.reason, '사각형과 다각형 모서리만 필렛할 수 있습니다.');
    }
  });

  // Hud.tsx wiring & KO translations
  const hudSrc = readFileSync(resolve(process.cwd(), 'src/ui/Hud.tsx'), 'utf8');
  assert.ok(hudSrc.includes("t('hud.mirror.cancelPlanePick')"));
  assert.ok(hudSrc.includes("t('hud.mirror.pickPlane')"));
  assert.ok(hudSrc.includes("t('hud.retainingRing.viewPreview')"));
  assert.equal(studioT('ko', 'hud.mirror.pickPlane'), '평면 선택');
  assert.equal(studioT('ko', 'hud.mirror.cancelPlanePick'), '평면 선택 취소');
  assert.equal(studioT('ko', 'hud.retainingRing.viewPreview'), '미리보기 보기');

  // SelectionInspector active Print Face 'Bed Z=0' -> KO '베드 Z=0' & 'Z=0 베드'
  const planarFaceIdx = eval1.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');
  assert.ok(planarFaceIdx >= 0);
  const pfRes = setBodyPrintFace(doc1, eval1.bodies[0], eval1.bodies[0].mesh.faces[planarFaceIdx]);
  assert.ok('doc' in pfRes);
  if (!('doc' in pfRes)) return;
  const docWithPf = pfRes.doc;
  const evalPf = evaluateDoc(docWithPf, 1);
  assert.equal(evalPf.ok, true);
  if (!evalPf.ok) return;

  const pfHtml = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SelectionInspector, {
          model: { doc: docWithPf, evaluated: docWithPf, bodies: evalPf.bodies, fresh: true, busy: false, massReady: true },
          selection: { faces: [{ body: 0, face: planarFaceIdx }], edges: [], bodies: [] },
          materialSettings: { material: 'steel', setMaterial: () => undefined },
          display: { showBox: false, setShowBox: () => undefined, inertiaAt: 'centre', setInertiaAt: () => undefined },
          changes: {
            commit: () => true,
            setSelection: () => undefined,
            edgesToCurves: () => undefined,
            loadBendTable: async () => undefined,
            setFlatView: () => undefined,
            setCutListView: () => undefined,
            separate: () => undefined,
            printFace: { apply: () => undefined, reset: () => undefined },
          },
        }),
      ),
    ),
  );
  assert.ok(pfHtml.includes('베드 Z=0'));
  assert.ok(pfHtml.includes('Z=0 베드'));
  assert.ok(pfHtml.includes('초기화'));
  assert.ok(!pfHtml.includes('>Bed Z=0<'));

  // 100% EN/KO key parity
  assert.deepEqual(Object.keys(koLocale).sort(), Object.keys(enLocale).sort());
});
