import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { emptyDoc } from '@barocss/cad-model/doc';
import { t as studioT } from '../src/i18n/studioI18n.ts';
import {
  evaluateMoldCoreCavitySplit,
  MOLD_CORE_CAVITY_DEFAULTS,
  MOLD_SPLIT_AXIS_OPTIONS,
} from '../src/ui/moldCoreCavityPanelModel.ts';

test('Mold core/cavity mesh splitter computes shrinkage-compensated blocks (#3257)', () => {
  assert.equal(MOLD_SPLIT_AXIS_OPTIONS.length, 3);
  const res = evaluateMoldCoreCavitySplit(emptyDoc(), MOLD_CORE_CAVITY_DEFAULTS);
  assert.equal(res.valid, true);
  assert.ok(res.split);
  assert.ok(res.split.cavityMesh.triangleCount > 0);
  assert.ok(res.split.coreMesh.triangleCount > 0);
  assert.ok(res.blockSizeMM[0] > 100);
  assert.match(res.splitSvg, /CORE \/ CAVITY TOOLING SPLIT/);
  assert.equal(/>[^<]*#\d+/.test(res.splitSvg), false);
});

test('MoldDesignLabPanel defaults to live active-part core/cavity split and localizes KO labels (#1676)', () => {
  const panelSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, '../src/ui/MoldDesignLabPanel.tsx'),
    'utf8',
  );
  assert.match(
    panelSrc,
    /doc\.nodes\.length > 0 \? 'core-cavity' : 'tooling-split'/,
    'MoldDesignLabPanel must default to live core-cavity view when active doc has solids',
  );
  assert.match(panelSrc, /data-mold-demo-notice="true"/, 'Demo tooling view must warn that it opens Labs Demo');
  assert.match(studioT('ko', 'labs.mold.tab.split'), /[가-힣]/);
  assert.match(studioT('ko', 'labs.mold.view.coreCavity'), /[가-힣]/);
  assert.match(studioT('ko', 'labs.mold.demo.runSuiteBtn'), /[가-힣]/);
  assert.match(studioT('ko', 'labs.mold.demo.notice'), /Labs Demo/);
});
