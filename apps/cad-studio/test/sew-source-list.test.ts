import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { SewSourceList } from '../src/ui/SewSourceList';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { translateNoticeText } from '../src/i18n/fieldsRibbonI18n';
import { computeAdaptiveHollowVoxelMm, resolveStudioCommand } from '../src/app/directFaceRevolve';
import { failedFeatureText } from '../src/app/failedFeature';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc, type ModelNode } from '@barocss/cad-model/doc';
import { computeMeshTriangleAreaMm2 } from '../src/ui/MeshToBrepConversionCard';

test('saved copied surface names retain order, duplicate labels and safe text', () => {
  const names=Object.freeze(['Dome','Side <left>','Dome']);
  const html=renderToStaticMarkup(createElement(StudioLocaleProvider,{initialLocale:'en'},createElement(SewSourceList,{names})));
  assert.match(html,/Copied sources · 3/);
  assert.match(html,/<li>Dome<\/li><li>Side &lt;left&gt;<\/li><li>Dome<\/li>/);
  assert.match(html,/Later source edits do not update this Sew/);
  const koHtml=renderToStaticMarkup(createElement(StudioLocaleProvider,{initialLocale:'ko'},createElement(SewSourceList,{names})));
  assert.match(koHtml,/복사된 원본 곡면 · 3개/);
  assert.deepEqual(names,['Dome','Side <left>','Dome']);
});
test('new Sew preview does not invent an accepted History failure row', () => {
  const sew: ModelNode={kind:'sew',id:'n0',names:['Dome'],surfaces:[]};
  assert.equal(failedFeatureText('n0',[sew],[]),undefined);
  assert.equal(failedFeatureText('n0',[sew],[sew]),'Sew 1 surfaces (n0)');
  assert.equal(failedFeatureText('n1',[sew],[]),'n1 · no matching history step');
});

test('#1777 & #1770: trim-surface wrapper is idempotent (single toolMode), KO notice humanization, hollow voxel & mesh triangle area', () => {
  const baseTrim = commands.find(c => c.id === 'trim-surface')!;
  const once = resolveStudioCommand(baseTrim);
  const twice = resolveStudioCommand(once);
  assert.equal(once, twice, 'resolveStudioCommand must not double-wrap trim-surface');
  const dummySheet = {
    key: 'b0',
    topology: { kind: 'sheet' },
    mesh: { positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]), indices: new Uint32Array([0, 1, 2]), bounds: { min: [0, 0, 0], max: [10, 10, 0] } },
  };
  const other = { ...dummySheet, key: 'b1' };
  const fields = twice.fields?.({ doc: emptyDoc(), bodies: [dummySheet as never, other as never], selection: { faces: [], edges: [], bodies: [0] } }, { toolMode: 'plane' }) ?? [];
  assert.equal(fields.filter(f => f.key === 'toolMode').length, 1, 'trim-surface must emit at most one toolMode dropdown');

  assert.equal(translateNoticeText('ko', 'Heal chamfer'), '모따기 치유');
  assert.equal(translateNoticeText('ko', 'C_CHF_1 · R_FIL_2'), '모따기 1 · 필렛 2');
  assert.match(translateNoticeText('ko', 'a wall t > 0, a voxel 0 < h ≤ t/2 and a drain Ø > 0'), /복셀 크기/);
  assert.match(translateNoticeText('ko', 'The part (64 × 32 × 8 mm) fits Generic FDM 256³ as it is'), /이미 들어갑니다/);
  assert.equal(computeMeshTriangleAreaMm2([0, 0, 0, 10, 0, 0, 0, 10, 0], [0, 1, 2]), 50);

  const adaptiveH = computeAdaptiveHollowVoxelMm({ min: [0, 0, 0], max: [64, 32, 8] }, 2);
  assert.ok(adaptiveH > 0.5 && adaptiveH <= 1, `expected fast adaptive voxel size in (0.5, 1.0], got ${adaptiveH}`);
});
