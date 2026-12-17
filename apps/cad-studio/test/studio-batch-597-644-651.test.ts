import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyDoc } from '@barocss/cad-model/engine/doc';
import { parseLiveHandleValueInput } from '../src/viewport/HandleValueBox';
import { splitTrailingFeatureDimension } from '../src/ui/BodyBrowserRows';
import {
  activateNamedDisplayStateOnDoc,
  clearActiveDisplayStateIdOnly,
  isDisplayStateActiveForMode,
  saveNamedDisplayStateOnDoc,
} from '../src/app/v0524DocumentStates';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');

describe('Studio Batch #597, #644, #651 regressions', () => {
  describe('#597 — Model Tree preserves boss height dimension before trailing metadata', () => {
    it('extracts Ø10 × 18 from English and Korean Mounting boss labels with trailing rib suffix', () => {
      assert.deepEqual(
        splitTrailingFeatureDimension('Mounting boss Ø10 × 18 · 4 ribs'),
        { prefix: 'Mounting boss', dimension: 'Ø10 × 18' },
      );
      assert.deepEqual(
        splitTrailingFeatureDimension('마운팅 보스 Ø10 × 18 · 4 ribs'),
        { prefix: '마운팅 보스', dimension: 'Ø10 × 18' },
      );
      assert.deepEqual(
        splitTrailingFeatureDimension('마운팅 보스 Ø10 × 14 · 4 ribs'),
        { prefix: '마운팅 보스', dimension: 'Ø10 × 14' },
      );
    });

    it('still preserves plain trailing dimensions without a middot suffix', () => {
      assert.deepEqual(
        splitTrailingFeatureDimension('Mounting boss Ø10×18'),
        { prefix: 'Mounting boss', dimension: 'Ø10×18' },
      );
      assert.deepEqual(
        splitTrailingFeatureDimension('Extrude 26 mm'),
        { prefix: 'Extrude', dimension: '26 mm' },
      );
      assert.deepEqual(
        splitTrailingFeatureDimension('Plain body'),
        { prefix: 'Plain body', dimension: null },
      );
    });
  });

  describe('#644 — Saved Display State restores shading on 1st click & clears stale Active badge on manual mode change', () => {
    it('marks saved display state active only when currentDisplayMode matches its saved style', () => {
      const saved = saveNamedDisplayStateOnDoc(emptyDoc(), 'QA표시음영', { displayMode: 'shaded-with-edges' });
      assert.equal(
        isDisplayStateActiveForMode(saved.doc.activeDisplayStateId ?? null, saved.state, 'shaded-with-edges'),
        true,
      );
      assert.equal(
        isDisplayStateActiveForMode(saved.doc.activeDisplayStateId ?? null, saved.state, 'x-ray'),
        false,
      );
      assert.equal(
        isDisplayStateActiveForMode(null, saved.state, 'shaded-with-edges'),
        false,
      );
    });

    it('clears activeDisplayStateId without wiping body overrides when user switches shading mode manually', () => {
      const base = {
        ...emptyDoc(),
        bodies: { 'body-1': { hidden: true, color: '#2563eb' } },
      };
      const saved = saveNamedDisplayStateOnDoc(base, 'QA-xray', { displayMode: 'x-ray' });
      const cleared = clearActiveDisplayStateIdOnly(saved.doc);
      assert.equal(cleared.activeDisplayStateId, undefined);
      assert.deepEqual(cleared.bodies, saved.doc.bodies);
      const restored = activateNamedDisplayStateOnDoc(cleared, saved.state.id);
      assert.equal(restored.displayMode, 'x-ray');
      assert.equal(restored.doc.activeDisplayStateId, saved.state.id);
    });

    it('wires ViewDisplayControls to apply saved shading mode unconditionally on 1st click and clear stale active badge', () => {
      const src = readFileSync(resolve(STUDIO_ROOT, 'src/ui/ViewDisplayControls.tsx'), 'utf8');
      assert.match(src, /isDisplayStateActiveForMode\(docDisplayStates\.activeId,\s*state,\s*effectiveDisplayMode\)/);
      assert.match(src, /selectDisplayMode\(targetMode,\s*\{\s*preserveActiveDisplayState:\s*true\s*\}\)/);
      assert.match(src, /clearActiveDisplayStateIdOnly\(doc\)/);
    });
  });

  describe('#651 — Floating HandleValueBox Radius input syncs live with Feature Dialog before Enter', () => {
    it('parses complete finite numeric drafts live while ignoring incomplete intermediate input', () => {
      assert.equal(parseLiveHandleValueInput('1'), 1);
      assert.equal(parseLiveHandleValueInput('1.5'), 1.5);
      assert.equal(parseLiveHandleValueInput(' 0.25 '), 0.25);
      assert.equal(parseLiveHandleValueInput('-3.2'), -3.2);
      assert.equal(parseLiveHandleValueInput(''), null);
      assert.equal(parseLiveHandleValueInput('-'), null);
      assert.equal(parseLiveHandleValueInput('.'), null);
      assert.equal(parseLiveHandleValueInput('1.'), null);
      assert.equal(parseLiveHandleValueInput('1e'), null);
      assert.equal(parseLiveHandleValueInput('1e-'), null);
      assert.equal(parseLiveHandleValueInput('abc'), null);
    });

    it('wires HandleValueBox onChange to sync live via parseLiveHandleValueInput and Escape to restore origin value', () => {
      const src = readFileSync(resolve(STUDIO_ROOT, 'src/viewport/HandleValueBox.tsx'), 'utf8');
      assert.match(src, /parseLiveHandleValueInput\(raw\)/);
      assert.match(src, /onChange=\{e => handleDraftChange\(e\.target\.value\)\}/);
      assert.match(src, /if \(e\.key === 'Escape'\) cancelDraft\(\)/);
    });
  });
});
