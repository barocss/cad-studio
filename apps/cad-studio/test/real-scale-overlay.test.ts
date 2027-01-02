import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Vec3 } from '@barocss/cad-model/engine';
import { emptyDoc } from '@barocss/cad-model/doc';
import { OrbitCamera } from '../src/viewport/camera';
import {
  computeRealScaleOverlayMetrics,
  REAL_SCALE_REFERENCE_PRESETS,
  type RealScaleReferenceId,
} from '../src/viewport/realScaleOverlayModel';
import { RealScaleOverlay } from '../src/viewport/RealScaleOverlay';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { ViewDisplayControls } from '../src/ui/ViewDisplayControls';
import { createValueStore } from '../src/state/valueStore';
import { BuildStagePills } from '../src/buildMode/BuildStagePills';
import { BuildChatPane } from '../src/buildMode/BuildChatPane';

const root = resolve(import.meta.dirname, '..');

function projectedHorizontalSpanPx(cam: OrbitCamera, spanMm: number, width: number, height: number): number {
  cam.aspect = width / height;
  const { right } = cam.basis();
  const a: Vec3 = [...cam.target];
  const b: Vec3 = [
    cam.target[0] + right[0] * spanMm,
    cam.target[1] + right[1] * spanMm,
    cam.target[2] + right[2] * spanMm,
  ];
  const pa = cam.project(a, width, height);
  const pb = cam.project(b, width, height);
  return Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
}

test('computeRealScaleOverlayMetrics matches OrbitCamera.project() in both perspective and orthographic modes', () => {
  const width = 1280;
  const height = 800;

  for (const ortho of [false, true]) {
    for (const fovDeg of [24, 32, 45, 60]) {
      for (const distance of [60, 160, 420, 1200]) {
        const cam = new OrbitCamera();
        cam.ortho = ortho;
        cam.fovY = (fovDeg * Math.PI) / 180;
        cam.distance = distance;
        cam.aspect = width / height;

        const metrics = computeRealScaleOverlayMetrics(cam, width, height);
        assert.ok(metrics, `expected valid metrics for ortho=${ortho} fov=${fovDeg} d=${distance}`);
        assert.equal(metrics.projection, ortho ? 'ortho' : 'perspective');

        const expected100Px = projectedHorizontalSpanPx(cam, 100, width, height);
        const tol100 = 1e-3 + 1e-6 * expected100Px;
        assert.ok(
          Math.abs(metrics.scale100MmPx - expected100Px) <= tol100,
          `100 mm span mismatch (ortho=${ortho}, fov=${fovDeg}, d=${distance}): got ${metrics.scale100MmPx}, projected ${expected100Px}`,
        );

        const expectedBarPx = projectedHorizontalSpanPx(cam, metrics.barMm, width, height);
        const tolBar = 1e-3 + 1e-6 * expectedBarPx;
        assert.ok(
          Math.abs(metrics.barPx - expectedBarPx) <= tolBar,
          `barPx mismatch for ${metrics.barMm} mm: got ${metrics.barPx}, projected ${expectedBarPx}`,
        );
      }
    }
  }
});

test('computeRealScaleOverlayMetrics preserves 100 mm within [48px..360px] and steps cleanly to 10/50/200/500 mm', () => {
  const width = 1440;
  const height = 900;
  const fovY = (32 * Math.PI) / 180;
  const tanHalf = Math.tan(fovY / 2);

  const cameraForPxPerMm = (pxPerMm: number) => ({
    ortho: false,
    fovY,
    distance: height / (2 * tanHalf * pxPerMm),
  });

  // 100 mm stays active across the entire [48px..360px] window (0.48..3.60 px/mm)
  for (const pxPerMm of [0.48, 1.0, 2.0, 3.6]) {
    const m = computeRealScaleOverlayMetrics(cameraForPxPerMm(pxPerMm), width, height)!;
    assert.equal(m.barMm, 100, `expected 100 mm at ${pxPerMm} px/mm`);
    assert.equal(m.isDefault100Mm, true);
    assert.ok(Math.abs(m.barPx - 100 * pxPerMm) < 1e-6);
  }

  // Zoomed in: 100 mm = 400 px (> 360 px) -> steps down to 50 mm (200 px)
  const m50 = computeRealScaleOverlayMetrics(cameraForPxPerMm(4.0), width, height)!;
  assert.equal(m50.barMm, 50);
  assert.equal(m50.isDefault100Mm, false);
  assert.ok(Math.abs(m50.barPx - 200) < 1e-6);

  // Zoomed in closer: 50 mm = 500 px (> 360 px) -> steps down to 10 mm (100 px)
  const m10 = computeRealScaleOverlayMetrics(cameraForPxPerMm(10.0), width, height)!;
  assert.equal(m10.barMm, 10);
  assert.ok(Math.abs(m10.barPx - 100) < 1e-6);

  // Zoomed out: 100 mm = 30 px (< 48 px) -> steps up to 200 mm (60 px)
  const m200 = computeRealScaleOverlayMetrics(cameraForPxPerMm(0.3), width, height)!;
  assert.equal(m200.barMm, 200);
  assert.ok(Math.abs(m200.barPx - 60) < 1e-6);

  // Zoomed out further: 200 mm = 30 px (< 48 px) -> steps up to 500 mm (75 px)
  const m500 = computeRealScaleOverlayMetrics(cameraForPxPerMm(0.15), width, height)!;
  assert.equal(m500.barMm, 500);
  assert.ok(Math.abs(m500.barPx - 75) < 1e-6);
});

test('computeRealScaleOverlayMetrics computes exact ISO/IEC physical silhouette pixel dimensions', () => {
  const width = 1280;
  const height = 800;
  const fovY = (45 * Math.PI) / 180;
  const pxPerMm = 2.0;
  const distance = height / (2 * Math.tan(fovY / 2) * pxPerMm);

  const m = computeRealScaleOverlayMetrics({ ortho: true, fovY, distance }, width, height)!;
  assert.equal(REAL_SCALE_REFERENCE_PRESETS.length, 3);

  const card = m.silhouettes['credit-card'];
  assert.equal(card.widthMm, 85.6);
  assert.equal(card.heightMm, 53.98);
  assert.ok(Math.abs(card.widthPx - 85.6 * pxPerMm) < 1e-6);
  assert.ok(Math.abs(card.heightPx - 53.98 * pxPerMm) < 1e-6);
  assert.equal(card.fitsViewport, true);
  assert.equal(card.tooSmall, false);

  const ruler = m.silhouettes.ruler;
  assert.equal(ruler.widthMm, 150);
  assert.equal(ruler.heightMm, 30);
  assert.equal(ruler.tickStepMm, 10);
  assert.ok(Math.abs(ruler.widthPx - 150 * pxPerMm) < 1e-6);
  assert.ok(Math.abs(ruler.heightPx - 30 * pxPerMm) < 1e-6);

  const aa = m.silhouettes['aa-battery'];
  assert.equal(aa.widthMm, 50.5);
  assert.equal(aa.heightMm, 14.5);
  assert.ok(Math.abs(aa.widthPx - 50.5 * pxPerMm) < 1e-6);
  assert.ok(Math.abs(aa.heightPx - 14.5 * pxPerMm) < 1e-6);
});

test('computeRealScaleOverlayMetrics rejects non-finite and degenerate inputs safely', () => {
  const validCam = { distance: 200, fovY: (32 * Math.PI) / 180, ortho: false };
  assert.equal(computeRealScaleOverlayMetrics(validCam, 0, 800), null);
  assert.equal(computeRealScaleOverlayMetrics(validCam, 1200, -1), null);
  assert.equal(computeRealScaleOverlayMetrics(validCam, Number.NaN, 800), null);
  assert.equal(computeRealScaleOverlayMetrics({ distance: 0, fovY: 0.5, ortho: false }, 1200, 800), null);
  assert.equal(computeRealScaleOverlayMetrics({ distance: Number.POSITIVE_INFINITY, fovY: 0.5, ortho: false }, 1200, 800), null);
  assert.equal(computeRealScaleOverlayMetrics({ distance: 200, fovY: 0, ortho: true }, 1200, 800), null);
  assert.equal(computeRealScaleOverlayMetrics({ distance: 200, fovY: Math.PI, ortho: true }, 1200, 800), null);
});

test('RealScaleOverlay enforces pointer-events-none, silhouette switching, dark-mode token safety, and EN/KO SSR markup', () => {
  const cam = new OrbitCamera();
  cam.distance = 700;
  cam.fovY = (32 * Math.PI) / 180;
  cam.ortho = false;

  // Hidden returns empty markup
  const hiddenHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(RealScaleOverlay, {
        camera: cam,
        viewportWidthPx: 1280,
        viewportHeightPx: 800,
        visible: false,
        referenceSilhouette: 'credit-card',
      }),
    ),
  );
  assert.equal(hiddenHtml, '');

  const cases: readonly {
    readonly ref: RealScaleReferenceId;
    readonly enName?: string;
    readonly koName?: string;
    readonly dims?: string;
  }[] = [
    { ref: 'none' },
    { ref: 'credit-card', enName: 'Credit Card', koName: '신용카드', dims: '85.6 × 53.98 mm' },
    { ref: 'ruler', enName: '150mm Ruler', koName: '150mm 자', dims: '150 × 30 mm' },
    { ref: 'aa-battery', enName: 'AA Battery', koName: 'AA 배터리', dims: '50.5 × 14.5 mm' },
  ];

  for (const entry of cases) {
    const enHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'en' },
        createElement(RealScaleOverlay, {
          camera: cam,
          viewportWidthPx: 1280,
          viewportHeightPx: 800,
          visible: true,
          referenceSilhouette: entry.ref,
        }),
      ),
    );
    assert.match(enHtml, /data-real-scale-overlay="true"/);
    assert.match(enHtml, /pointer-events-none/);
    assert.match(enHtml, /select-none/);
    assert.doesNotMatch(enHtml, /pointer-events-auto/);
    assert.doesNotMatch(enHtml, /(?:stroke|fill|text|border)-accent\b/);
    assert.match(enHtml, /data-real-scale-bar-mm="100"/);
    assert.match(enHtml, /100 mm/);
    assert.match(enHtml, /Target 700 mm/);

    if (entry.ref === 'none') {
      assert.doesNotMatch(enHtml, /data-real-scale-silhouette-card=/);
    } else {
      assert.match(enHtml, new RegExp(`data-real-scale-silhouette-card="${entry.ref}"`));
      assert.match(enHtml, new RegExp(`data-real-scale-silhouette-svg="${entry.ref}"`));
      assert.ok(enHtml.includes(entry.enName!));
      assert.ok(enHtml.includes(entry.dims!));
    }

    const koHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(RealScaleOverlay, {
          camera: { ...cam, ortho: true },
          viewportWidthPx: 1280,
          viewportHeightPx: 800,
          visible: true,
          referenceSilhouette: entry.ref,
        }),
      ),
    );
    assert.match(koHtml, /data-real-scale-projection="ortho"/);
    assert.ok(koHtml.includes('1:1 직교'));
    if (entry.koName) {
      assert.ok(koHtml.includes(entry.koName));
    }
  }
});

test('EN and KO viewport.json maintain 100% key parity for viewport.realScale.* keys', () => {
  const en = JSON.parse(readFileSync(resolve(root, 'src/i18n/locales/en/viewport.json'), 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(resolve(root, 'src/i18n/locales/ko/viewport.json'), 'utf8')) as Record<string, string>;

  const enKeys = Object.keys(en).filter(k => k.startsWith('viewport.realScale.')).sort();
  const koKeys = Object.keys(ko).filter(k => k.startsWith('viewport.realScale.')).sort();

  assert.ok(enKeys.length >= 14, `expected at least 14 realScale i18n keys, got ${enKeys.length}`);
  assert.deepEqual(enKeys, koKeys);
  for (const key of enKeys) {
    assert.ok(en[key].trim().length > 0, `empty EN value for ${key}`);
    assert.ok(ko[key].trim().length > 0, `empty KO value for ${key}`);
  }
});

test('ViewDisplayControls renders Real-Scale Reference toggles in Display popover (EN & KO)', () => {
  const doc = emptyDoc();
  const noop = () => undefined;

  for (const locale of ['en', 'ko'] as const) {
    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: locale },
        createElement(ViewDisplayControls, {
          doc,
          viewport: createRef(),
          cornerRight: createRef(),
          explodeStore: createValueStore(0),
          display: {
            displayOpen: true,
            setDisplayOpen: noop,
            displayMode: 'shaded-with-edges',
            setDisplayMode: noop,
            effectiveDisplayMode: 'shaded-with-edges',
            clearDisplayModeFailure: noop,
            isolatedInstances: undefined,
            setIsolatedInstances: noop,
            isolationSelection: undefined,
            showGrid: true,
            setShowGrid: noop,
            showRealScaleOverlay: true,
            setShowRealScaleOverlay: noop,
            realScaleReference: 'credit-card',
            setRealScaleReference: noop,
          },
          view: {
            ortho: false,
            sketching: false,
            ao: true,
            setAo: noop,
            theme: 'dark',
            setTheme: noop,
            rendering: false,
            printing: false,
            viewBackend: 'webgpu',
          },
          section: {
            section: null,
            documentSession: 1,
            setSection: noop,
            sectionHatchOn: false,
            setSectionHatchOn: noop,
            sectionBox: null,
            sectionFacePick: null,
            setSectionFacePick: noop,
            sketchSection: noop,
            cameraEye: [0, 0, 100],
          },
          analysis: {
            analysis: null,
            setAnalysis: noop,
            mapKind: null,
            setMapKind: noop,
            mapLegend: null,
            mapScope: { kind: 'part', label: 'Part' },
            setMapHover: noop,
            mouldResult: null,
            mouldSpread: 0,
            setMouldSpread: noop,
          },
          picking: {
            pickFilter: 'all',
            cyclePickFilter: noop,
            snapStep: 1,
            cycleSnapStep: noop,
            setSelection: noop,
          },
        }),
      ),
    );
    assert.match(html, /data-display-real-scale-section="true"/);
    assert.match(html, /data-display-real-scale-toggle="true"/);
    assert.match(html, /data-display-real-scale-ref="none"/);
    assert.match(html, /data-display-real-scale-ref="credit-card"/);
    assert.match(html, /data-display-real-scale-ref="ruler"/);
    assert.match(html, /data-display-real-scale-ref="aa-battery"/);
    if (locale === 'en') {
      assert.ok(html.includes('100 mm Scale Bar'));
      assert.ok(html.includes('Credit Card'));
      assert.ok(html.includes('150mm Ruler'));
      assert.ok(html.includes('AA Battery'));
    } else {
      assert.ok(html.includes('100mm 스케일 바'));
      assert.ok(html.includes('신용카드'));
      assert.ok(html.includes('150mm 자'));
      assert.ok(html.includes('AA 배터리'));
    }
  }
});

test('BuildStagePills View pill and BuildChatPane composer wrap cleanly for Desktop 1024x768', () => {
  const noop = () => undefined;

  const pillsHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildStagePills, {
        activeTab: 'view',
        lookPreset: 'dark-rim',
        onSelectLookPreset: noop,
        explodePct: 0,
        onExplodeChange: noop,
        sectionActive: false,
        onToggleSection: noop,
        pinDropArmed: false,
        onTogglePinDrop: noop,
        splitCompareOpen: false,
        onToggleSplitCompare: noop,
        turntableActive: false,
        onToggleTurntable: noop,
        pathTraceOpen: false,
        onTogglePathTrace: noop,
        measureActive: false,
        onToggleMeasure: noop,
        onToggleParts: noop,
        onToggleViewReplay: noop,
        onResetView: noop,
        stability: { hasBodies: true, stable: true, comZMm: 10, massGrams: 50 },
        tryStatusNote: null,
        onPlayGravity: noop,
        onPushTest: noop,
        onResetPhysics: noop,
        simulationOutcome: null,
        feaRunning: false,
        onRunStressTest: noop,
        onApplyReinforceFillet: noop,
        buildPlate: {
          partCount: 1,
          fitsBed: true,
          bedDims: { widthMm: 256, depthMm: 256, heightMm: 256 },
          modelSpanMm: [50, 50, 20],
          estMassGrams: 25,
          estMinutes: 18,
          hasOverhangRisk: false,
        },
        assemblySteps: [],
        stepsOpen: false,
        onToggleSteps: noop,
        onExportStep: noop,
        onExportThreeMf: noop,
        onExportStl: noop,
      }),
    ),
  );
  const viewPillMatch = pillsHtml.match(/<div[^>]*data-build-view-pill="true"[^>]*>/);
  assert.ok(viewPillMatch, 'expected data-build-view-pill element');
  assert.match(viewPillMatch[0], /\bflex-wrap\b/);
  assert.match(viewPillMatch[0], /\bmax-w-full\b/);
  assert.doesNotMatch(viewPillMatch[0], /\bflex-nowrap\b/);
  assert.ok(pillsHtml.includes('패스트레이스'));

  const chatHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(BuildChatPane, {
        fileName: 'Bracket',
        versionNumber: 1,
        featureCount: 3,
        canUndo: false,
        connection: { mode: 'local-instant' },
        streaming: false,
        autoRefineEnabled: true,
        onToggleAutoRefine: noop,
        activeToolLabel: null,
        messages: [],
        activePin: null,
        draftPrompt: '100mm 브래킷 만들어줘',
        onDraftPromptChange: noop,
        onSendPrompt: noop,
        onNewBuild: noop,
        onUndo: noop,
        onClearActivePin: noop,
        onImportFile: noop,
        onSelectVariant: noop,
        onRefineVariant: noop,
        onToggleCritiqueItem: noop,
        onApplyCritique: noop,
      }),
    ),
  );
  const toolbarMatch = chatHtml.match(/<div[^>]*data-slot="chat-prompt-toolbar"[^>]*>/);
  assert.ok(toolbarMatch, 'expected chat-prompt-toolbar element');
  assert.match(toolbarMatch[0], /\bflex-wrap\b/);
  const sendBtnMatch = chatHtml.match(/<button[^>]*data-build-send-btn="true"[^>]*>/);
  assert.ok(sendBtnMatch, 'expected data-build-send-btn element');
  assert.match(sendBtnMatch[0], /\bml-auto\b/);
  assert.match(sendBtnMatch[0], /\bshrink-0\b/);
  assert.ok(chatHtml.includes('전송'));
});
