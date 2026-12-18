import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = resolve(TEST_DIR, '..');

function readStudioFile(relPath: string): string {
  return readFileSync(resolve(STUDIO_ROOT, relPath), 'utf8');
}

describe('workspace IA simplification', () => {
  it('maintains EN/KO key parity and stays under 40 KB in studio-qa locale files', () => {
    const enPath = resolve(STUDIO_ROOT, 'src/i18n/locales/en/studio-qa.json');
    const koPath = resolve(STUDIO_ROOT, 'src/i18n/locales/ko/studio-qa.json');

    assert.ok(statSync(enPath).size < 40 * 1024);
    assert.ok(statSync(koPath).size < 40 * 1024);

    const en = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
    const ko = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());

    const requiredKeys = [
      'mfg.domains.more',
      'mfg.domains.hide',
      'mfg.sheet.ruleTitle',
      'mfg.cam.advanced.toggle',
      'mfg.cost.panelAria',
      'mfg.cost.subTabCostDfm',
      'simulate.twin.optInShow',
      'render.tab.look',
      'render.lights.shadowLimits',
    ];
    for (const key of requiredKeys) {
      assert.ok(en[key] && en[key].trim().length > 0, `Missing EN key: ${key}`);
      assert.ok(ko[key] && ko[key].trim().length > 0, `Missing KO key: ${key}`);
    }
  });

  it('uses progressive disclosure for Manufacture domain tabs and collapses nested CAM panel', () => {
    const mfg = readStudioFile('src/ui/ManufactureWorkspacePanel.tsx');
    assert.ok(mfg.includes('data-mfg-more-domains'));
    assert.ok(mfg.includes("item.id === 'sheet') return sheet.hasSheetBody"));
    assert.ok(mfg.includes("item.id === 'frame') return frame.hasFrameBody"));
    assert.ok(mfg.includes("item.id === 'mould') return mould.hasPull"));
    assert.ok(mfg.includes('data-mfg-cam-advanced-toggle'));
    assert.ok(mfg.includes('showAdvancedCam && <ManufactureCamAdvancedPanel bodies={bodies} />'));
    assert.ok(mfg.includes("t('mfg.sheet.ruleTitle')"));
  });

  it('wires i18n across ManufactureCostDfmPanel without inline locale checks', () => {
    const cost = readStudioFile('src/ui/ManufactureCostDfmPanel.tsx');
    assert.ok(cost.includes('useStudioT'));
    assert.ok(cost.includes("t('mfg.cost.subTabCostDfm')"));
    assert.ok(cost.includes("t('mfg.cost.subTabLca')"));
    assert.ok(cost.includes("t('mfg.cost.toleranceStandard')"));
    assert.ok(cost.includes("t('mfg.cost.kpiUnitCost')"));
    assert.equal(cost.includes("locale === 'ko'"), false);
  });

  it('keeps modified Manufacture panels free of forbidden hygiene patterns', () => {
    const files = [
      'src/ui/ManufactureWorkspacePanel.tsx',
      'src/ui/ManufactureCostDfmPanel.tsx',
    ];
    const forbidden = /\b(TODO|FIXME|HACK|XXX|console\.log|@ts-ignore|@ts-nocheck|eslint-disable|figma|solidworks|fusion360|shapr|plasticity|RonaldCAD|Mochi3D)\b/i;

    for (const rel of files) {
      const content = readStudioFile(rel);
      assert.equal(content.includes("locale === 'ko'"), false, `Inline locale check in ${rel}`);
      assert.equal(forbidden.test(content), false, `Forbidden pattern found in ${rel}`);
    }
  });
});
