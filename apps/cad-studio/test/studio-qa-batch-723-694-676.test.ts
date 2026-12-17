import test from 'node:test';
import assert from 'node:assert/strict';
import { getSheetMetalRibbonLabel, SHEET_METAL_RIBBON_LABELS } from '../src/sheetmetal/ribbonLabels';
import { COST_RENDER_I18N_KEYS, costRenderT } from '../src/i18n/costRenderI18n';
import { resolvePatchTarget } from '../src/surface/patchTargetResolver';

test('#723: exposes visible Bend label under icon in EN and KO', () => {
  assert.equal(SHEET_METAL_RIBBON_LABELS.bend.showLabelUnderIcon, true);
  assert.equal(getSheetMetalRibbonLabel('bend', 'ko'), '굽힘');
  assert.equal(getSheetMetalRibbonLabel('bend', 'en'), 'Bend');
});

test('#694: provides full EN/KO translations for Cost/DFM and Render WebGPU notice', () => {
  for (const key of COST_RENDER_I18N_KEYS) {
    const en = costRenderT('en', key);
    const ko = costRenderT('ko', key);
    assert.ok(en.length > 0, `Missing EN text for ${key}`);
    assert.ok(ko.length > 0, `Missing KO text for ${key}`);
    assert.notEqual(en, ko, `KO text should be localized for ${key}`);
  }
  assert.match(costRenderT('ko', 'render.webgpuNotice'), /WebGPU/);
  assert.match(costRenderT('ko', 'cost.tab'), /원가/);
});

test('#676: starts Surface Patch from either a closed edge loop or a selected face', () => {
  const fromFace = resolvePatchTarget({ closedEdgeLoopIds: [], selectedFaceIds: ['offset_face_1'] });
  assert.equal(fromFace.canStart, true);
  assert.equal(fromFace.mode, 'face-boundary');
  assert.deepEqual(fromFace.targetIds, ['offset_face_1']);

  const fromLoop = resolvePatchTarget({ closedEdgeLoopIds: ['e1', 'e2'], selectedFaceIds: [] });
  assert.equal(fromLoop.canStart, true);
  assert.equal(fromLoop.mode, 'edge-loop');

  const empty = resolvePatchTarget({ closedEdgeLoopIds: ['e1'], selectedFaceIds: [] });
  assert.equal(empty.canStart, false);
  assert.equal(empty.mode, 'none');
});
