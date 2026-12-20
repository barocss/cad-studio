import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { Command, Ctx } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { footprintBody, PROJECT_TO_SKETCH } from '../src/app/materialFootprint';
import { launchDerivedSketch } from '../src/app/launchDerivedSketch';
import { launchStudioCommand, preferredPickFilterForPrereq } from '../src/app/studioCommandLaunch';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { DrawingToolRail } from '../src/ui/drawing/DrawingToolRail';
import { TOOLS } from '../src/ui/drawing/workspaceTypes';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, saveStudioLocale, t as studioT } from '../src/i18n/studioI18n';

function withMockWindowLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    saveStudioLocale(locale);
    return fn();
  } finally {
    saveStudioLocale('en');
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
}

function makeSolidCtx(selection: Ctx['selection']): Ctx {
  const doc = {
    nodes: [{ id: 'n1', kind: 'box' }],
    outputs: { b0: { node: 0, side: 'solid' } },
    parameters: {},
  } as unknown as StudioDoc;
  return {
    doc,
    bodies: [
      {
        key: 'b0',
        ref: { node: 0, side: 'solid' },
        topology: { kind: 'solid' },
        mesh: { faces: [], edges: [], bounds: { min: [0, 0, 0], max: [10, 10, 10] } },
      },
    ],
    selection,
  } as unknown as Ctx;
}

describe('Studio Wave 6 P1 fixes (#615, #605, #608, #610, #617, #734)', () => {
  it('#615: launchStudioCommand passes original command into onStartSketch when prerequisite is sketch', () => {
    let capturedResumeCmd: Command | undefined;
    const dummySurfaceExtrude: Command = {
      id: 'surface-extrude',
      label: 'Surface Extrude',
      icon: 'cad-surface-extrude',
      group: 'create',
      hint: 'Extrude a profile into a surface',
      available: () => ({ ok: false, reason: 'Finish a sketch first.' }),
      fields: () => [],
      build: ctx => ctx.doc,
    };
    const ctx = makeSolidCtx({ faces: [], edges: [], bodies: [] });
    let capturedNoticeAction: (() => void) | undefined;
    const launched = launchStudioCommand(dummySurfaceExtrude, undefined, {
      model: {
        doc: ctx.doc,
        evaluated: ctx.doc,
        ctx,
        selection: ctx.selection,
        bodies: ctx.bodies,
        fresh: true,
        busy: false,
        unavailable: false,
        hasPlacedSelection: false,
        nativeVertexReady: true,
        activeConstructionPlane: null,
        variant: null,
      },
      owner: {
        begin: () => 1,
        canChangeDocument: () => true,
        canUseEarlierCut: () => false,
        cutIntent: () => null,
        canStartLinkedInset: () => true,
      },
      view: {
        closePalette: () => {},
        closeWorkspaceDrafts: () => {},
        notice: n => { capturedNoticeAction = n.action?.run; },
        clearInputNotice: () => {},
        onStartSketch: resumeCmd => { capturedResumeCmd = resumeCmd; },
      },
      entry: {
        derived: () => { throw new Error('unused'); },
        switchHeldCage: () => false,
        sketch: () => {},
        sketch3D: () => {},
        steps: () => {},
        cut: () => {},
        interference: () => {},
        cage: () => {},
        measureReady: () => true,
        measure: () => {},
        immediate: () => {},
        feature: () => { throw new Error('unused'); },
        select: () => {},
        activate: () => {},
      },
    });
    assert.equal(launched, false);
    assert.ok(capturedNoticeAction, 'expected Start Sketch prerequisite action');
    capturedNoticeAction!();
    assert.equal(capturedResumeCmd?.id, 'surface-extrude');
  });

  it('#605 & #608: footprintBody accepts face/edge selection on one solid, localizes availability, clears stale notices, and returns false on refusal', async () => {
    // 1. Body selection AND face/edge selection on a single solid resolve cleanly
    assert.equal(footprintBody(makeSolidCtx({ faces: [], edges: [], bodies: [0] })), 'b0');
    assert.equal(footprintBody(makeSolidCtx({ faces: [{ body: 0, face: 2 }], edges: [], bodies: [] })), 'b0');
    assert.equal(footprintBody(makeSolidCtx({ faces: [], edges: [{ body: 0, edge: 1 }], bodies: [] })), 'b0');
    assert.equal(footprintBody(makeSolidCtx({ faces: [], edges: [], bodies: [] })), null);

    // 2. Korean availability reason has zero English leak
    withMockWindowLocale('ko', () => {
      const unavail = PROJECT_TO_SKETCH.available(makeSolidCtx({ faces: [], edges: [], bodies: [] }));
      assert.equal(unavail.ok, false);
      if (!unavail.ok) {
        assert.doesNotMatch(unavail.reason, /Select one solid/i);
        assert.equal(unavail.reason, studioT('ko', 'derivedSketch.selectOneSolid'));
      }
      assert.equal(studioT('ko', 'statusBar.repeatedCommand', { label: '스케치로 투영' }), '반복 실행: 스케치로 투영');
    });

    // 3. Refused launchDerivedSketch returns false (so Repeat Last Command never shows false "Repeated: ...")
    const emptyCtx = makeSolidCtx({ faces: [], edges: [], bodies: [] });
    let clearedCount = 0;
    let noticedCount = 0;
    const refused = launchDerivedSketch(
      'projection',
      { doc: emptyCtx.doc, evaluated: emptyCtx.doc, ctx: emptyCtx },
      {
        readOwner: () => ({
          doc: emptyCtx.doc,
          evaluated: emptyCtx.doc,
          open: 'idle' as never,
          worker: 1,
          scope: {},
          generation: {},
          sketchRevision: 0,
          selection: emptyCtx.selection,
          commandActive: false,
        }),
        projection: { ready: () => true, request: 1, currentRequest: () => 1 },
        midpoint: { ready: () => true, review: () => {} },
        engine: {
          midpointPlane: async () => ({ error: 'unused' } as never),
          projectFootprint: async () => ({ sketch: { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] } } as never),
        },
        canChangeDocument: () => true,
        notice: () => { noticedCount++; },
        clearNotice: () => { clearedCount++; },
        editor: {
          setSketch: () => {},
          discardFeatureDraft: () => {},
          clearPreview: () => {},
          clearHistoryEditor: () => {},
          frame: () => {},
        },
      },
    );
    assert.equal(refused, false);
    assert.equal(noticedCount, 1);
    assert.equal(clearedCount, 0);

    // 4. Accepted launchDerivedSketch returns true AND clears stale failure toast immediately and on adoption
    const validCtx = makeSolidCtx({ faces: [], edges: [], bodies: [0] });
    const ownerObj = {
      doc: validCtx.doc,
      evaluated: validCtx.doc,
      open: 'idle' as never,
      worker: 1,
      scope: {},
      generation: {},
      sketchRevision: 0,
      selection: validCtx.selection,
      commandActive: false,
    };
    let adopted = false;
    const accepted = launchDerivedSketch(
      'projection',
      { doc: validCtx.doc, evaluated: validCtx.doc, ctx: validCtx },
      {
        readOwner: () => ownerObj,
        projection: { ready: () => true, request: 2, currentRequest: () => 2 },
        midpoint: { ready: () => true, review: () => {} },
        engine: {
          midpointPlane: async () => ({ error: 'unused' } as never),
          projectFootprint: async () => ({ sketch: { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] } } as never),
        },
        canChangeDocument: () => true,
        notice: () => { throw new Error('must not emit failure toast on valid projection'); },
        clearNotice: () => { clearedCount++; },
        editor: {
          setSketch: () => { adopted = true; },
          discardFeatureDraft: () => {},
          clearPreview: () => {},
          clearHistoryEditor: () => {},
          frame: () => {},
        },
      },
    );
    assert.equal(accepted, true);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(adopted, true);
    assert.equal(clearedCount, 2);
  });

  it('#610 & #617: Hud explains blocked Apply states and SelectionInspector renders multi-body volume & per-body breakdown', () => {
    assert.deepEqual(findMissingI18nKeys('en', 'ko'), {
      baseLocale: 'en',
      targetLocale: 'ko',
      missingInTarget: [],
      extraInTarget: [],
      emptyInTarget: [],
      ok: true,
    });
    const hudSrc = readFileSync(join(process.cwd(), 'src/ui/Hud.tsx'), 'utf8');
    assert.match(hudSrc, /isAxisStep && \(replacingAxis \|\| pickingRevolveAxis\)/);
    assert.match(hudSrc, /data-hud-apply-blocked-reason=/);
    assert.equal(studioT('ko', 'hud.applyBlockedZeroDelta'), '적용하려면 0이 아닌 거리 또는 각도 값을 입력하세요.');
    assert.equal(studioT('ko', 'hud.applyBlockedCheckInputs'), '미리보기가 생성되도록 치수 또는 회전축 설정을 조정하세요.');

    const inspectorSrc = readFileSync(join(process.cwd(), 'src/ui/SelectionInspector.tsx'), 'utf8');
    assert.match(inspectorSrc, /data-part-overview-breakdown="true"/);
    assert.match(inspectorSrc, /data-selection-total-volume="true"/);
    assert.equal(studioT('ko', 'inspector.partBodyBreakdown', { count: 2 }), '바디별 내역 (2)');
  });

  it('#734: DrawingWorkspace wires shouldShowStaticDrawingPreview and localizes all 24 Drawing TOOLS in Korean', () => {
    const dwSrc = readFileSync(join(process.cwd(), 'src/ui/DrawingWorkspace.tsx'), 'utf8');
    assert.match(dwSrc, /shouldShowStaticDrawingPreview\(tool,\s*hasActiveCanvasToolOrSession\)/);
    assert.match(dwSrc, /canShowStaticPreview && projectionConfig\.breakView\.enabled/);

    for (const item of TOOLS) {
      const koLabel = studioT('ko', `drawing.tool.${item.tool}.label` as Parameters<typeof studioT>[1]);
      const koHint = studioT('ko', `drawing.tool.${item.tool}.hint` as Parameters<typeof studioT>[1]);
      assert.notEqual(koLabel, `drawing.tool.${item.tool}.label`);
      assert.notEqual(koHint, `drawing.tool.${item.tool}.hint`);
    }

    withMockWindowLocale('ko', () => {
      const html = renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(DrawingToolRail, {
            tool: 'linear',
            openGroup: 'dimension',
            onSelectTool() {},
            onOpenShortcutHelp() {},
            onFitSheet() {},
          }),
        ),
      );
      assert.match(html, /선형 치수/);
      assert.match(html, /지름 치수/);
      assert.doesNotMatch(html, /Click two points \(edge ends/);
    });
  });

  it('#619 & #668: body prerequisites arm body pickFilter and modelFitArea accounts for Hybrid 2+3 left/right drawers', () => {
    const bodyPrereqEn = classifyCommandPrereq('Select a hollowed body to fill with lattice.', 'en');
    assert.equal(preferredPickFilterForPrereq(bodyPrereqEn, 'Select a hollowed body to fill with lattice.'), 'body');
    const bodyPrereqKo = classifyCommandPrereq('속을 비운 바디를 선택해 격자 채우기를 시작하세요.', 'ko');
    assert.equal(preferredPickFilterForPrereq(bodyPrereqKo, '속을 비운 바디를 선택해 격자 채우기를 시작하세요.'), 'body');

    const fitSrc = readFileSync(join(process.cwd(), 'src/viewport/modelFitArea.ts'), 'utf8');
    assert.match(fitSrc, /\.workbench-icon-rail,\s*\.left-nav-strip,\s*\.left-nav/);
    assert.match(fitSrc, /\.dock,\s*\.dock-strip/);
    assert.match(fitSrc, /\[data-floating-pill-toolbar\]/);

    const appSrc = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.match(appSrc, /!hasInspectorSelection && !hasDocumentContent/);

    const hudCss = readFileSync(join(process.cwd(), 'src/ui/viewport-hud-layout.css'), 'utf8');
    assert.doesNotMatch(hudCss, /\.inspector-nav-btn\s*\{\s*display:\s*none/i);
    assert.match(hudCss, /\.studio\.ia-3panel\s+\.dw-tools\s*\{\s*left:\s*76px\s*!important;/);
    assert.match(hudCss, /\.studio\.ia-3panel\s+\.dw-canvas\s*\{\s*left:\s*132px\s*!important;\s*right:\s*324px\s*!important;/);

    assert.equal(studioT('ko', 'drawing.msg.clickEndOrCenter'), '모서리 끝점 또는 원 중심을 클릭하세요.');
  });
});
