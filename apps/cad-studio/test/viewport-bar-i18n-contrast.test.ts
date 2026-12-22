import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_ROOT = path.resolve(import.meta.dirname, '..');
const WORKSPACE_ROOT = path.resolve(STUDIO_ROOT, '../..');

test('Bottom viewport bar Display / Views & camera controls have 100% EN/KO i18n parity', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);

  assert.equal(translate('en', 'viewport.viewsGroup'), 'Views');
  assert.equal(translate('ko', 'viewport.viewsGroup'), '뷰');
  assert.equal(translate('en', 'viewport.display'), 'Display');
  assert.equal(translate('ko', 'viewport.display'), '표시');
  assert.equal(translate('en', 'viewport.displayAndPreviews'), 'Display and previews');
  assert.equal(translate('ko', 'viewport.displayAndPreviews'), '표시 및 미리보기');
  assert.equal(translate('ko', 'viewport.viewIso'), '등각');
  assert.equal(translate('ko', 'viewport.viewTop'), '윗면');
  assert.equal(translate('ko', 'viewport.viewFront'), '정면');
  assert.equal(translate('ko', 'viewport.viewRight'), '우측');
  assert.equal(translate('ko', 'viewport.ortho'), '직교');

  const viewSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/ViewDisplayControls.tsx'), 'utf8');
  assert.match(viewSrc, /t\('viewport\.viewsGroup'\)/);
  assert.match(viewSrc, /t\('viewport\.display'\)/);
  assert.match(viewSrc, /t\('viewport\.displayAndPreviews'\)/);
});

test('ToolIconButton dark-mode off vs disabled states maintain unmistakable visual contrast', () => {
  const toolBtnSrc = readFileSync(
    path.join(WORKSPACE_ROOT, 'packages/barocss-studio-ui/src/tool-button.tsx'),
    'utf8',
  );
  const stylesSrc = readFileSync(path.join(STUDIO_ROOT, 'src/styles.css'), 'utf8');

  assert.match(toolBtnSrc, /off:\s*'off opacity-75'/);
  assert.match(toolBtnSrc, /disabled:cursor-not-allowed disabled:opacity-35/);
  assert.match(stylesSrc, /\.tool:disabled\s*\{\s*opacity:\s*0\.35;\s*cursor:\s*not-allowed;\s*\}/);
  assert.match(stylesSrc, /\.tool\.off\s*\{\s*opacity:\s*0\.75;\s*\}/);
});

test('#988 Sketch plane bar clearance, Cancel+Esc label, dark-mode shaded region contrast, and viewport status backdrop pill', () => {
  const planeSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/SketchPlanePickerOverlay.tsx'), 'utf8');
  assert.match(planeSrc, /right-\[132px\]/, 'Plane picker must reserve top-right clearance for ViewCube/HUD');
  assert.match(planeSrc, /<ShortcutKeys keys="Esc"/, 'Plane picker cancel button must show Esc shortcut');

  const topbarSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/StudioTopBar.tsx'), 'utf8');
  assert.match(topbarSrc, /data-sketch-exit-btn="true"/);
  assert.match(topbarSrc, /t\('common\.cancel'\)/, 'Sketch bar exit button must show explicit Cancel label');
  assert.match(topbarSrc, /<ShortcutKeys keys="Esc"/, 'Sketch bar exit button must show Esc shortcut');

  const dockSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/SketchToolDock.tsx'), 'utf8');
  assert.match(
    dockSrc,
    /regionShadeEnabled[\s\S]*border-primary\/70 bg-primary\/15[\s\S]*data-sketch-region-shade-toggle="true"/,
    'Active shaded regions toggle must use border-primary + tinted primary highlight',
  );

  const statusSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/ViewportStatusBar.tsx'), 'utf8');
  assert.match(statusSrc, /data-viewport-status-pill="true"/);
  assert.match(statusSrc, /bg-background\/80[^\n]*backdrop-blur-sm/);
});
