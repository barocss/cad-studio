import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildConsistentQuoteViews,
  computeMinWallVerification,
  computeUnifiedProcessQuote,
} from '../src/utils/manufactureCostSingleSource.ts';
import {
  canComputeKienzleOutputs,
  replaceCamInputValueSafely,
  validateCamParameter,
} from '../src/utils/camParameterGuards.ts';
import {
  computeSheetPanelWrapPolicy,
  getSyncedToolbarAndPanelLatticeState,
  resolveDocumentLang,
} from '../src/utils/manufactureUiSyncAndLang.ts';

describe('manufactureCostSingleSource', () => {
  it('shares a single CNC unit price across instant quote, comparison table, and LCA', () => {
    const cncQuote = computeUnifiedProcessQuote('cnc-3ax', {
      materialCostPerUnit: 0.75,
      machineCostPerUnit: 3.71,
      setupCostTotal: 75,
      quantity: 50,
    });
    assert.equal(cncQuote.setupPerUnit, 1.5);
    assert.equal(cncQuote.unitPrice, 5.96);
    assert.equal(cncQuote.batchTotal, 298);

    const views = buildConsistentQuoteViews([cncQuote]);
    assert.equal(views.instantQuoteByProcess['cnc-3ax'], 5.96);
    assert.equal(views.comparisonRows[0].unitPrice, 5.96);
    assert.equal(views.lcaUnitPrice('cnc-3ax'), 5.96);
  });

  it('explains MIN WALL analytically for 64x32x8 plate with central Ø8 hole', () => {
    const wall = computeMinWallVerification(64, 32, 8, 8, 'ko');
    assert.equal(wall.holeToEdgeXMm, 28);
    assert.equal(wall.holeToEdgeYMm, 12);
    assert.equal(wall.minWallMm, 8);
    assert.equal(wall.basis, 'plate-thickness');
  });
});

describe('camParameterGuards', () => {
  it('rejects 0, negative, and below-min CAM inputs without silent clamping', () => {
    const depthNeg = validateCamParameter('maxDepthMm', -5, 'ko');
    assert.equal(depthNeg.ok, false);
    if (!depthNeg.ok) assert.equal(depthNeg.code, 'must-be-positive');

    const feedZero = validateCamParameter('feedRateMmMin', 0, 'ko');
    assert.equal(feedZero.ok, false);
    if (!feedZero.ok) assert.equal(feedZero.code, 'must-be-positive');

    const rpmLow = validateCamParameter('rpm', -100, 'ko');
    assert.equal(rpmLow.ok, false);

    const rpmBelowMin = validateCamParameter('rpm', 200, 'ko');
    assert.equal(rpmBelowMin.ok, false);
    if (!rpmBelowMin.ok) assert.equal(rpmBelowMin.code, 'below-min');

    const rpmCorrupted = validateCamParameter('rpm', '1000100', 'ko');
    assert.equal(rpmCorrupted.ok, false);
    if (!rpmCorrupted.ok) assert.equal(rpmCorrupted.code, 'above-max');

    const fzNeg = validateCamParameter('fzMm', -100, 'ko');
    assert.equal(fzNeg.ok, false);

    const apZero = validateCamParameter('apMm', 0, 'ko');
    assert.equal(apZero.ok, false);

    assert.equal(canComputeKienzleOutputs([depthNeg, feedZero]), false);
    assert.equal(
      canComputeKienzleOutputs([
        validateCamParameter('rpm', 12000),
        validateCamParameter('fzMm', 0.05),
        validateCamParameter('apMm', 2),
      ]),
      true,
    );
    assert.deepEqual(replaceCamInputValueSafely(' 12000 '), {
      sanitizedText: '12000',
      replaced: true,
    });
  });
});

describe('manufactureUiSyncAndLang', () => {
  it('keeps toolbar and panel lattice fill state identical with localized tooltip', () => {
    const syncedDisabled = getSyncedToolbarAndPanelLatticeState(false, 'ko');
    assert.equal(syncedDisabled.toolbar.disabled, true);
    assert.equal(syncedDisabled.panel.disabled, true);
    assert.equal(syncedDisabled.toolbar.tooltip, syncedDisabled.panel.tooltip);

    const syncedEnabled = getSyncedToolbarAndPanelLatticeState(true, 'ko');
    assert.equal(syncedEnabled.toolbar.disabled, false);
    assert.equal(syncedEnabled.panel.disabled, false);
    assert.equal(syncedEnabled.toolbar.tooltip, null);
  });

  it('prevents sheet overflow at 1280px and resolves html lang dynamically', () => {
    const policy = computeSheetPanelWrapPolicy(1280);
    assert.equal(policy.allowHorizontalOverflow, false);
    assert.equal(policy.wrapButtonLabels, true);
    assert.ok(policy.headerClassName.includes('overflow-x-hidden'));

    assert.equal(resolveDocumentLang('ko'), 'ko');
    assert.equal(resolveDocumentLang('en'), 'en');
    assert.equal(resolveDocumentLang(undefined), 'en');
  });
});
