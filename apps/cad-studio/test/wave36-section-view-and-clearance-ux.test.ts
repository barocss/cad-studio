import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  getActiveLiveSectionAxis,
  resolveQuickCutSection,
  upsertNamedSectionView,
} from '../src/app/namedSectionViews';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import type { NamedSectionViewsController } from '../src/state/useNamedSectionViews';
import { NamedSectionViews } from '../src/ui/NamedSectionViews';
import { SectionBar } from '../src/ui/SectionBar';
import {
  ClearancePanel,
  clearancePairLabel,
  formatClearanceGap,
  formatClearanceVolume,
} from '../src/viewport/ClearancePanel';
import { planeAxis } from '../src/viewport/sectionView';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('Wave 36 Pillar 1: Quick-Cut X/Y/Z switches live section without duplicating saved entries, and save deduplicates by name', () => {
  const box = { min: [0, 0, 0] as [number, number, number], max: [40, 26, 12] as [number, number, number] };

  // 1. Clicking Y, Y, Y activates live Y plane then flips it — never creates saved entries
  const firstY = resolveQuickCutSection(null, 'y', box);
  assert.equal(getActiveLiveSectionAxis(firstY), 'y');
  assert.equal(planeAxis(firstY.planes[0])?.keep, 'positive');

  const secondY = resolveQuickCutSection(firstY, 'y', box);
  assert.equal(getActiveLiveSectionAxis(secondY), 'y');
  assert.equal(planeAxis(secondY.planes[0])?.keep, 'negative');

  const switchToX = resolveQuickCutSection(secondY, 'x', box);
  assert.equal(getActiveLiveSectionAxis(switchToX), 'x');
  assert.equal(planeAxis(switchToX.planes[0])?.keep, 'positive');

  // 2. Explicit save deduplicates cleanly when the exact same name is entered
  const saved1 = upsertNamedSectionView([], 'Housing Mid', { section: firstY, box, showHatch: true, activate: true });
  assert.ok(saved1);
  assert.equal(saved1.views.length, 1);
  const saved2 = upsertNamedSectionView(saved1.views, '  housing mid  ', { section: switchToX, box, showHatch: false, activate: true });
  assert.ok(saved2);
  assert.equal(saved2.views.length, 1, 'Saving with the same name must update in place instead of appending a duplicate');
  assert.equal(saved2.saved.id, saved1.saved.id);
  assert.equal(saved2.saved.planes[0].axis, 'x');

  // 3. NamedSectionViews renders active live axis button with active highlight and wires quickCut (not save)
  const src = readFileSync(path.join(STUDIO_SRC, 'ui/NamedSectionViews.tsx'), 'utf8');
  assert.match(src, /onClick=\{\(\) => handleQuickCut\(axis\)\}/, 'Quick-cut X/Y/Z buttons must invoke handleQuickCut, not handleSave');
  assert.match(src, /variant=\{isActive \? 'default' : 'outline'\}/, 'Active quick-cut axis button must highlight with default variant');

  const controller: NamedSectionViewsController = {
    views: [],
    activeIds: [],
    liveSection: firstY,
    activeLiveAxis: 'y',
    hasLiveSection: true,
    canCreate: true,
    disabledReason: undefined,
    quickCut: () => true,
    save: () => true,
    toggle: () => true,
    activate: () => true,
    deactivateAll: () => true,
    rename: () => true,
    updateFromCurrent: () => true,
    editPlane: () => true,
    remove: () => true,
  };
  const html = renderToStaticMarkup(
    React.createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      React.createElement(NamedSectionViews, { sectionViews: controller }),
    ),
  );
  assert.match(html, /data-section-quick-axis="y"[^>]*data-section-quick-active="true"/);
  assert.match(html, /data-section-quick-axis="x"[^>]*data-section-quick-active="false"/);
  assert.match(html, /data-section-views-hint="true"/, 'Saved list remains empty with clean 1-line hint when only live quick-cut is active');
});

test('Wave 36 Pillar 2: SectionBar displays labeled controls (Pick Face, Flip, Hatch, Advanced, Done), removes duplicate offset number, and collapses advanced modes by default', () => {
  const box = { min: [0, 0, 0] as [number, number, number], max: [20, 12, 8] as [number, number, number] };
  const singlePlaneSection = {
    mode: 'plane' as const,
    planes: [{ normal: [0, 0, 1] as [number, number, number], offset: 4 }],
  };

  const renderBar = (locale: 'en' | 'ko') => renderToStaticMarkup(
    React.createElement(StudioLocaleProvider, { initialLocale: locale },
      React.createElement(SectionBar, {
        section: singlePlaneSection,
        documentSession: 1,
        setSection: () => {},
        hatch: true,
        setHatch: () => {},
        box,
        facePick: null,
        setFacePick: () => {},
        onSketch: () => {},
        eye: () => null,
        onProblem: () => {},
      }),
    ),
  );

  const enHtml = renderBar('en');
  assert.ok(enHtml.includes('data-section-simplified="true"'));
  assert.ok(!enHtml.includes('data-section-advanced-panel="true"'));
  assert.ok(enHtml.includes('data-section-offset-slider="true"'));
  assert.ok(enHtml.includes('data-section-offset-input="true"'));
  assert.ok(enHtml.includes('data-section-pick-face="true"'));
  assert.ok(enHtml.includes('data-section-flip="true"'));
  assert.ok(enHtml.includes('data-section-hatch="true"'));
  assert.ok(enHtml.includes('data-section-close="true"'));
  assert.ok(enHtml.includes('>Pick Face<'));
  assert.ok(enHtml.includes('>Flip<'));
  assert.ok(enHtml.includes('>Hatch<'));
  assert.ok(enHtml.includes('>Advanced<'));
  assert.ok(enHtml.includes('>Done<'));
  // Offset unit suffix must not repeat the numeric value right next to the numeric input
  assert.match(enHtml, /data-section-offset-value="true"[^>]*>mm<\/span>/);
  assert.doesNotMatch(enHtml, /data-section-offset-value="true"[^>]*>4 mm<\/span>/);
  // #2045: numeric offset input widened so decimal values (e.g. 22.9, 102.5) never clip
  assert.ok(enHtml.includes('w-[76px]'), 'Section offset input must be wide enough for decimal values');

  const koHtml = renderBar('ko');
  assert.ok(koHtml.includes('>단면 뷰<'));
  assert.ok(koHtml.includes('>면 선택<'));
  assert.ok(koHtml.includes('>반전<'));
  assert.ok(koHtml.includes('>해칭<'));
  assert.ok(koHtml.includes('>고급<'));
  assert.ok(koHtml.includes('>닫기<'));

  // #2040: terminology unified to '단면 뷰' across ribbon, command palette, display panel, and SectionBar
  assert.equal(translate('ko', 'cmd.section'), '단면 뷰');
  assert.equal(translate('ko', 'viewport.sectionView'), '단면 뷰');
  assert.equal(translate('ko', 'sectionBar.title'), '단면 뷰');
  assert.equal(translate('ko', 'display.sectionViewsTitle'), '단면 뷰');
  assert.equal(translate('ko', 'inspect.sectionView'), '단면 뷰');

  // #2040: Measure panel handles Escape internally & uses canonical keymap shortcut instead of hardcoded Alt+M
  const measureSrc = readFileSync(path.join(STUDIO_SRC, 'ui/MeasurementInspector.tsx'), 'utf8');
  assert.ok(!measureSrc.includes('aria-keyshortcuts="Alt+M"'), 'MeasurementInspector must not hardcode Alt+M');
  assert.ok(measureSrc.includes("e.key === 'Escape'"), 'MeasurementInspector must exit Measure mode on Escape inside panel');

  // #2045: useSectionDisplay filters hidden/isolated bodies when computing initial sectionBox
  const sectionDisplaySrc = readFileSync(path.join(STUDIO_SRC, 'viewport/useSectionDisplay.ts'), 'utf8');
  assert.ok(sectionDisplaySrc.includes('hiddenBodies?.has(idx)'), 'useSectionDisplay must exclude hidden bodies from default sectionBox');
  assert.ok(sectionDisplaySrc.includes('isolatedBodies.has(idx)'), 'useSectionDisplay must respect isolatedBodies for default sectionBox');

  // #2040: Advanced SectionBar must hide the overlapping bottom-right recovery pill
  const hudCss = readFileSync(path.join(STUDIO_SRC, 'ui/viewport-hud-layout.css'), 'utf8');
  assert.ok(hudCss.includes("[data-section-advanced-panel='true']"), 'HUD CSS must guard recovery pill against expanded SectionBar');
});

test('Wave 36 Pillar 3: ClearancePanel formats volumes/gaps cleanly, has 100% EN/KO i18n parity, and PMI toggle is relocated below active analysis panel', () => {
  // 1. Number formatting (never 6-decimal floats)
  assert.equal(formatClearanceVolume(3952.420337), '3,952.4');
  assert.equal(formatClearanceVolume(4.12789), '4.13');
  assert.equal(formatClearanceGap(0.023456), '0.02');
  assert.equal(formatClearanceGap(0.5), '0.5');

  // 2. EN/KO key parity
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO key parity failed: ${JSON.stringify(parity)}`);

  const koPair = {
    a: 'body-a',
    b: 'body-b',
    state: 'overlap' as const,
    minGap: 0.023456,
    pose: 'pose',
    closest: { a: [0, 0, 0] as [number, number, number], b: [0.02, 0, 0] as [number, number, number], faceA: 'f1', faceB: 'f2' },
    overlap: { volume: 3952.420337, sample: [0, 0, 0] as [number, number, number] },
  };
  assert.equal(clearancePairLabel(koPair, (k, v) => translate('ko', k, v)), '간섭(겹침)');

  const koHtml = renderToStaticMarkup(
    React.createElement(StudioLocaleProvider, { initialLocale: 'ko' },
      React.createElement(ClearancePanel, {
        near: 0.5,
        onNear: () => {},
        labels: new Map([['body-a', '브래킷 A'], ['body-b', '브래킷 B']]),
        display: {
          version: 'clearance-map-v1',
          request: 1,
          revision: 'rev-1',
          near: 0.5,
          stage: 'ready',
          pairs: [koPair],
          overlays: [],
        },
      }),
    ),
  );

  // Must show Korean strings and cleanly formatted numbers, with zero leaked English UI labels
  assert.ok(koHtml.includes('부품 간 간섭(겹침)·접촉·근접 여유를 검사합니다.'));
  assert.ok(koHtml.includes('근접 기준'));
  assert.ok(koHtml.includes('1개 쌍 검출'));
  assert.ok(koHtml.includes('간섭(겹침)'));
  assert.ok(koHtml.includes('메시 간극 0.02 mm'));
  assert.ok(koHtml.includes('겹침 3,952.4 mm³'));
  assert.ok(koHtml.includes('근접/대기'));
  assert.ok(koHtml.includes('설계 간극'));
  assert.ok(koHtml.includes('상세 정보'));
  assert.ok(!koHtml.includes('3,952.420337'));
  assert.ok(!koHtml.includes('candidate pair'));
  assert.ok(!koHtml.includes('near or pending'));
  assert.ok(!koHtml.includes('mesh gap'));
  assert.ok(!koHtml.includes('>Details<'));

  // 3. PreviewSection places active analysis panel directly beneath ToggleGroup, with 3D PMI row below the panel
  const previewSrc = readFileSync(path.join(STUDIO_SRC, 'layout/PreviewSection.tsx'), 'utf8');
  const toggleIdx = previewSrc.indexOf('</ToggleGroup>');
  const activePanelIdx = previewSrc.indexOf('data-preview-active-panel={mode}');
  const pmiRowIdx = previewSrc.indexOf('data-preview-pmi-row="true"');
  assert.ok(toggleIdx > 0 && activePanelIdx > toggleIdx && pmiRowIdx > activePanelIdx,
    '3D annotations (PMI) row must appear AFTER the active preview/analysis panel, not sandwiched between ToggleGroup and ClearancePanel');
});
