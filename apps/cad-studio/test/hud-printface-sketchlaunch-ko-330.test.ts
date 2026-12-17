import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import type { Ctx } from '@barocss/cad-model/app';
import type { PrintFaceGroupAssessment } from '@barocss/cad-model/mfg';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import { describePrintFaceStatus } from '../src/ui/SelectionInspector';
import { prepareSketchLaunch, resolveSketchLaunchVertices } from '../src/sketch/sketchLaunch';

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

test('#330 [1]: Hud.tsx wires common.cancel, common.apply & hud.align.flip to EN/KO i18n', () => {
  const hudSrc = readFileSync(resolve(process.cwd(), 'src/ui/Hud.tsx'), 'utf8');
  assert.ok(hudSrc.includes("onClick={onCancel}>{t('common.cancel')}</Button>"));
  assert.ok(hudSrc.includes("onApply(active); }}>{t('common.apply')}</Button>"));
  assert.ok(hudSrc.includes("{t('hud.align.flip')}</Button>"));
  assert.ok(!hudSrc.includes('onClick={onCancel}>Cancel</Button>'));
  assert.ok(!hudSrc.includes('onApply(active); }}>Apply</Button>'));

  assert.equal(studioT('en', 'common.cancel'), 'Cancel');
  assert.equal(studioT('en', 'common.apply'), 'Apply');
  assert.equal(studioT('ko', 'common.cancel'), '취소');
  assert.equal(studioT('ko', 'common.apply'), '적용');
  assert.equal(studioT('ko', 'hud.align.flip'), '반전');
});

test('#330 [2]: describePrintFaceStatus localizes all bodySummary & warningDetail states in EN and KO', () => {
  const tKo = (key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars);
  const tEn = (key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('en', key, vars);

  const pendingKo = describePrintFaceStatus(null, 'b0', 'Top', true, tKo);
  assert.equal(pendingKo.bodySummary, 'Top (재계산 대기 중)');
  assert.equal(describePrintFaceStatus(null, 'b0', 'Top', true, tEn).bodySummary, 'Top (pending recalculation)');

  const conflictPlacement = { status: 'conflict', message: 'Conflicting directions', faces: [] } as unknown as PrintFaceGroupAssessment;
  assert.equal(describePrintFaceStatus(conflictPlacement, 'b0', 'Top', false, tKo).bodySummary, 'Top (충돌 — 안착되지 않음)');
  assert.equal(describePrintFaceStatus(conflictPlacement, 'b0', 'Top', false, tEn).bodySummary, 'Top (conflict — not seated)');

  const invalidPlacement = { status: 'invalid', message: 'Invalid face', faces: [] } as unknown as PrintFaceGroupAssessment;
  assert.equal(describePrintFaceStatus(invalidPlacement, 'b0', 'Top', false, tKo).bodySummary, 'Top (유효하지 않음 — 안착되지 않음)');
  assert.equal(describePrintFaceStatus(invalidPlacement, 'b0', 'Top', false, tEn).bodySummary, 'Top (invalid — not seated)');

  const obstructedPlacement = {
    status: 'obstructed',
    faces: [{
      bodyKey: 'b0',
      seated: false,
      faceBedZ: 3.5,
      obstructions: [{ bodyName: 'Boss 1', selfObstruction: true, protrusionMm: 3.5 }],
    }],
  } as unknown as PrintFaceGroupAssessment;

  const obsKo = describePrintFaceStatus(obstructedPlacement, 'b0', 'Bottom', false, tKo);
  assert.equal(obsKo.bodySummary, 'Bottom (그룹 방향만 정렬 · Z=0 위 +3.5 mm)');
  assert.equal(obsKo.warningDetail, '그룹 방향은 정렬되었으나 Bottom 면이 Z=0 베드에 닿을 수 없습니다(간섭: Boss 1 (자체) (3.5 mm)).');

  const obsEn = describePrintFaceStatus(obstructedPlacement, 'b0', 'Bottom', false, tEn);
  assert.equal(obsEn.bodySummary, 'Bottom (group dir only; +3.5 mm above Z=0)');
  assert.equal(obsEn.warningDetail, 'Group oriented, but Bottom cannot contact Z=0 bed: obstructed by Boss 1 (self) (3.5 mm).');
});

test('#330 [3]: sketchLaunch.ts localizes placed-face, non-planar-face & vertex-plane refusal notices in KO + 100% EN/KO key parity', () => {
  // Build a cylinder body so its side face is non-planar (triggers planeOfDisplayFace === null)
  let cylDoc: StudioDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'circle',
    plane: xyPlane(),
    center: [0, 0],
    radius: 12,
  });
  cylDoc = withNode(cylDoc, { kind: 'extrude', sketch: 0, height: 20 });
  const ev = evaluateDoc(cylDoc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const curvedFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind !== 'plane');
  assert.ok(curvedFaceIdx >= 0, 'expected curved cylindrical face');

  withMockLocale('ko', () => {
    const placedRes = prepareSketchLaunch({
      command: 'sketch',
      doc: cylDoc,
      ctx: { doc: cylDoc, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: [] } } as unknown as Ctx,
      hasPlacedSelection: true,
    });
    assert.equal(placedRes.ok, false);
    if (!placedRes.ok) {
      assert.equal(placedRes.notice.title, '배치된 파트의 면에는 스케치할 수 없음');
      assert.ok(placedRes.notice.hint.includes('파트 편집'));
    }

    const curvedRes = prepareSketchLaunch({
      command: 'sketch',
      doc: cylDoc,
      ctx: {
        doc: cylDoc,
        bodies: ev.bodies,
        selection: { bodies: [], faces: [{ body: 0, face: curvedFaceIdx }], edges: [] },
      } as unknown as Ctx,
      hasPlacedSelection: false,
    });
    assert.equal(curvedRes.ok, false);
    if (!curvedRes.ok) {
      assert.equal(curvedRes.notice.title, '이 면에는 스케치할 수 없음');
      assert.ok(curvedRes.notice.hint.includes('평면 면'));
    }

    const vertRes = resolveSketchLaunchVertices(
      cylDoc,
      {
        doc: cylDoc,
        bodies: ev.bodies,
        selection: { bodies: [], faces: [], edges: [], vertices: [{ body: 0, vertex: 0 }] },
      } as unknown as Ctx,
      false,
    );
    assert.equal(vertRes.ok, false);
    if (!vertRes.ok) {
      assert.equal(vertRes.notice.title, '스케치 평면이 설정되지 않음');
      assert.ok(vertRes.notice.hint.includes('정점 3개'));
    }
  });

  // Verify EN preserves exact original strings
  withMockLocale('en', () => {
    const curvedEn = prepareSketchLaunch({
      command: 'sketch',
      doc: cylDoc,
      ctx: {
        doc: cylDoc,
        bodies: ev.bodies,
        selection: { bodies: [], faces: [{ body: 0, face: curvedFaceIdx }], edges: [] },
      } as unknown as Ctx,
      hasPlacedSelection: false,
    });
    assert.equal(curvedEn.ok, false);
    if (!curvedEn.ok) {
      assert.equal(curvedEn.notice.title, 'Can’t sketch on this face');
      assert.equal(curvedEn.notice.hint, 'Pick a flat face, or clear the selection to sketch on XY.');
    }
  });

  assert.deepEqual(Object.keys(koLocale).sort(), Object.keys(enLocale).sort());
});
