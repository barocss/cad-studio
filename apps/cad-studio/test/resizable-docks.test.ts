import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import {
  canDockFit,
  clampDockWidth,
  clampLeftPanelWidth,
  computeEffectiveDockWidth,
  computeEffectiveLeftPanelWidth,
  DOCK_DEFAULT,
  DOCK_LABS_DEFAULT,
  DOCK_MAX,
  DOCK_MIN,
  DOCK_STAGE_MIN,
  DOCK_WIDTH_STORAGE_KEY,
  LABS_DOCK_WIDTH_STORAGE_KEY,
  LEFT_PANEL_MAX,
  LEFT_PANEL_MIN,
  LEFT_PANEL_WIDTH,
  LEFT_PANEL_WIDTH_STORAGE_KEY,
  loadPersistedWidth,
  savePersistedWidth,
} from '../src/layout/useLayout';

const STUDIO_ROOT = path.resolve(import.meta.dirname, '..');

describe('Resizable Right Inspector Dock & Left Navigation Panel', () => {
  it('clamps Right Dock (260-760px) and Left Panel (200-440px) widths accurately', () => {
    assert.equal(DOCK_MIN, 260);
    assert.equal(DOCK_MAX, 760);
    assert.equal(DOCK_DEFAULT, 300);
    assert.equal(DOCK_LABS_DEFAULT, 460);
    assert.equal(LEFT_PANEL_MIN, 200);
    assert.equal(LEFT_PANEL_MAX, 440);
    assert.equal(LEFT_PANEL_WIDTH, 240);

    assert.equal(clampDockWidth(120), 260);
    assert.equal(clampDockWidth(460.4), 460);
    assert.equal(clampDockWidth(980), 760);

    assert.equal(clampLeftPanelWidth(80), 200);
    assert.equal(clampLeftPanelWidth(340.2), 340);
    assert.equal(clampLeftPanelWidth(600), 440);
  });

  it('persists dockWidth, labsDockWidth, and leftPanelWidth safely in storage', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
    };

    assert.equal(loadPersistedWidth(DOCK_WIDTH_STORAGE_KEY, DOCK_DEFAULT, clampDockWidth, storage), 300);
    assert.equal(loadPersistedWidth(LABS_DOCK_WIDTH_STORAGE_KEY, DOCK_LABS_DEFAULT, clampDockWidth, storage), 460);
    assert.equal(loadPersistedWidth(LEFT_PANEL_WIDTH_STORAGE_KEY, LEFT_PANEL_WIDTH, clampLeftPanelWidth, storage), 240);

    assert.equal(savePersistedWidth(DOCK_WIDTH_STORAGE_KEY, 410, clampDockWidth, storage), 410);
    assert.equal(savePersistedWidth(LABS_DOCK_WIDTH_STORAGE_KEY, 540, clampDockWidth, storage), 540);
    assert.equal(savePersistedWidth(LEFT_PANEL_WIDTH_STORAGE_KEY, 340, clampLeftPanelWidth, storage), 340);

    assert.equal(loadPersistedWidth(DOCK_WIDTH_STORAGE_KEY, DOCK_DEFAULT, clampDockWidth, storage), 410);
    assert.equal(loadPersistedWidth(LABS_DOCK_WIDTH_STORAGE_KEY, DOCK_LABS_DEFAULT, clampDockWidth, storage), 540);
    assert.equal(loadPersistedWidth(LEFT_PANEL_WIDTH_STORAGE_KEY, LEFT_PANEL_WIDTH, clampLeftPanelWidth, storage), 340);

    // Invalid / throwing storage falls back gracefully
    map.set(DOCK_WIDTH_STORAGE_KEY, 'not-a-number');
    assert.equal(loadPersistedWidth(DOCK_WIDTH_STORAGE_KEY, DOCK_DEFAULT, clampDockWidth, storage), 300);
    const throwing = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('quota'); },
    };
    assert.equal(loadPersistedWidth(DOCK_WIDTH_STORAGE_KEY, DOCK_DEFAULT, clampDockWidth, throwing), 300);
    assert.equal(savePersistedWidth(DOCK_WIDTH_STORAGE_KEY, 500, clampDockWidth, throwing), 500);
  });

  it('guarantees zero right-edge clipping across 1024px, 1280px, and 1440px with Left Panel and AI Copilot', () => {
    const viewports = [1024, 1280, 1440, 1920];
    const leftWidths = [32, 240, 340, 440];
    const chatWidths = [0, 360, 480];
    const desiredDockWidths = [260, 300, 460, 620, 760];

    for (const windowWidth of viewports) {
      for (const rawLeft of leftWidths) {
        const leftPanelShownWidth = rawLeft === 38
          ? 38
          : computeEffectiveLeftPanelWidth({ desiredWidth: rawLeft, windowWidth });
        for (const chatShownWidth of chatWidths) {
          const docked = canDockFit(windowWidth, chatShownWidth, leftPanelShownWidth);
          for (const desiredWidth of desiredDockWidths) {
            const eff = computeEffectiveDockWidth({
              desiredWidth,
              windowWidth,
              leftPanelShownWidth,
              chatShownWidth,
              docked,
            });
            if (docked) {
              assert.ok(
                leftPanelShownWidth + eff + chatShownWidth + DOCK_STAGE_MIN <= windowWidth,
                `Docked overflow at w=${windowWidth}, left=${leftPanelShownWidth}, chat=${chatShownWidth}, dock=${eff}`,
              );
            } else {
              assert.ok(
                eff + chatShownWidth <= windowWidth,
                `Sheet overflow at w=${windowWidth}, chat=${chatShownWidth}, dock=${eff}`,
              );
            }
          }
        }
      }
    }

    // Specific real-world desktop scenarios
    assert.equal(
      computeEffectiveDockWidth({ desiredWidth: 460, windowWidth: 1440, leftPanelShownWidth: 260, chatShownWidth: 0, docked: true }),
      460,
    );
    assert.equal(
      computeEffectiveDockWidth({ desiredWidth: 760, windowWidth: 1440, leftPanelShownWidth: 260, chatShownWidth: 0, docked: true }),
      760,
    );
    assert.equal(
      computeEffectiveDockWidth({ desiredWidth: 460, windowWidth: 1024, leftPanelShownWidth: 260, chatShownWidth: 0, docked: true }),
      444,
    );
    assert.equal(
      computeEffectiveDockWidth({ desiredWidth: 460, windowWidth: 1280, leftPanelShownWidth: 260, chatShownWidth: 360, docked: true }),
      340,
    );
  });

  it('wires accessible resize separators, EN/KO i18n parity, and dark-mode-safe CSS with zero trademarks', () => {
    const parity = findMissingI18nKeys('en', 'ko');
    assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
    for (const key of [
      'layout.resizeRightDock',
      'layout.resizeRightDockTip',
      'layout.resizeLeftPanel',
      'layout.resizeLeftPanelTip',
    ] as const) {
      assert.notEqual(translate('en', key), key);
      assert.notEqual(translate('ko', key), key);
    }

    const dockSrc = readFileSync(path.join(STUDIO_ROOT, 'src/layout/Dock.tsx'), 'utf8');
    const leftSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/LeftNavigationPanel.tsx'), 'utf8');
    const cssSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/workspace-ia.css'), 'utf8');

    for (const src of [dockSrc, leftSrc]) {
      assert.match(src, /role="separator"/);
      assert.match(src, /aria-orientation="vertical"/);
      assert.match(src, /onPointerDown=/);
      assert.match(src, /onDoubleClick=/);
      assert.match(src, /onKeyDown=/);
      assert.doesNotMatch(src, /text-accent\b|border-accent\b|fill-accent\b|stroke-accent\b/);
    }

    assert.match(dockSrc, /className="dock-resize"/);
    assert.match(leftSrc, /className="left-nav-resize"/);
    assert.match(cssSrc, /\.dock-resize\s*\{/);
    assert.match(cssSrc, /\.left-nav-resize\s*\{/);
    assert.match(cssSrc, /cursor:\s*col-resize;/);
  });
});
