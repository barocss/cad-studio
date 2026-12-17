import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.browser';
import { isTemplateCardLoading, translateUxPolish } from '../src/i18n/uxPolishI18n';
import { isSectionAdvancedMode, SectionBar } from '../src/ui/SectionBar';
import { DEFAULT_KEYMAP_PREFERENCES, getModelCommandShortcutLabel } from '../src/app/commands/keymap';
import { resolvePaletteRowAvailability } from '../src/ui/Palette';

describe('Studio batch #833, #835, #861 regressions', () => {
  describe('#833 Template gallery shows immediate loading state and guards duplicate clicks', () => {
    it('tracks busy card state and renders loading banner and card spinner while opening', () => {
      assert.equal(isTemplateCardLoading(null, 'robot:scara'), false);
      assert.equal(isTemplateCardLoading('robot:scara', 'robot:scara'), true);
      assert.equal(isTemplateCardLoading('robot:scara', 'robot:gripper'), false);

      const modalPath = existsSync(resolve(process.cwd(), 'src/ui/TemplateGalleryModal.tsx'))
        ? resolve(process.cwd(), 'src/ui/TemplateGalleryModal.tsx')
        : resolve(process.cwd(), 'apps/cad-studio/src/ui/TemplateGalleryModal.tsx');
      const modalSrc = readFileSync(modalPath, 'utf8');
      assert.match(modalSrc, /data-template-loading-banner="true"/, 'Loading banner should render while opening sample');
      assert.match(modalSrc, /data-template-card-spinner="true"/, 'Card spinner should render on clicked card');
      assert.match(modalSrc, /if \(loadingItemId !== null\) return;/, 'Duplicate clicks must be guarded while loading');
      assert.match(modalSrc, /aria-busy=/, 'Loading status should expose aria-busy');
      assert.equal(translateUxPolish('ko', 'templates.loadingCard'), '여는 중…');
      assert.equal(translateUxPolish('ko', 'templates.loadingBanner', { name: 'SCARA' }), 'SCARA 여는 중…');
    });
  });

  describe('#835 SectionBar simplifies default single-plane view and collapses advanced modes', () => {
    it('defaults to single-plane slider + numeric input with advanced modes collapsed, and expands on demand or multi-plane mode', () => {
      const box = { min: [0, 0, 0] as [number, number, number], max: [20, 12, 8] as [number, number, number] };
      const singlePlaneSection = {
        mode: 'plane' as const,
        planes: [{ normal: [0, 0, 1] as [number, number, number], offset: 4 }],
      };
      assert.equal(isSectionAdvancedMode(singlePlaneSection), false);
      assert.equal(isSectionAdvancedMode({ mode: 'box' }), true);
      assert.equal(isSectionAdvancedMode(singlePlaneSection, { facePick: 0 }), true);

      const collapsedHtml = renderToStaticMarkup(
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
      );
      assert.ok(collapsedHtml.includes('data-section-simplified="true"'));
      assert.ok(collapsedHtml.includes('data-section-offset-slider="true"'));
      assert.ok(collapsedHtml.includes('data-section-offset-input="true"'));
      assert.ok(collapsedHtml.includes('data-section-advanced-toggle="true"'));
      assert.ok(!collapsedHtml.includes('data-section-advanced-panel="true"'));
      assert.equal(translateUxPolish('ko', 'sectionBar.advanced'), '고급');

      const expandedHtml = renderToStaticMarkup(
        React.createElement(SectionBar, {
          section: singlePlaneSection,
          documentSession: 1,
          initialAdvancedOpen: true,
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
      );
      assert.ok(expandedHtml.includes('data-section-simplified="false"'));
      assert.ok(expandedHtml.includes('data-section-advanced-panel="true"'));
      assert.ok(expandedHtml.includes('aria-label="Section mode"'));
    });
  });

  describe('#861 Single-source shortcut resolution and Palette availability context', () => {
    it('resolves canonical shortcuts consistently and suppresses stale colliding fallback chords', () => {
      assert.equal(getModelCommandShortcutLabel('fillet', 'F', DEFAULT_KEYMAP_PREFERENCES), '⌥F');
      assert.equal(getModelCommandShortcutLabel('extrude', 'Shift+E', DEFAULT_KEYMAP_PREFERENCES), 'E');
      // Unregistered command whose raw fallback collides with global `view.fit` (`F`) must be suppressed instead of drifting.
      assert.equal(getModelCommandShortcutLabel('face-fillet', 'F', DEFAULT_KEYMAP_PREFERENCES), undefined);
      // Non-colliding unregistered fallback is formatted consistently.
      assert.equal(getModelCommandShortcutLabel('custom-unregistered', 'Shift+K', DEFAULT_KEYMAP_PREFERENCES), '⇧K');
    });

    it('classifies Palette row availability and localizes unavailable/workspace labels', () => {
      assert.equal(resolvePaletteRowAvailability(true, false), 'ready');
      assert.equal(resolvePaletteRowAvailability(false, false), 'unavailable');
      assert.equal(resolvePaletteRowAvailability(true, true), 'blocked');
      assert.equal(translateUxPolish('ko', 'palette.unavailable'), '사용 불가');
      assert.equal(translateUxPolish('ko', 'palette.blocked'), '차단됨');
      assert.equal(translateUxPolish('ko', 'palette.workspaceContext', { workspace: 'Design' }), '작업공간: Design');
    });
  });
});
