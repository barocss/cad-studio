import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import type { ManufacturingCostEstimate } from '@barocss/cad-cae';
import {
  describeMinWallBasis,
  extractCanonicalQuoteBreakdown,
  reconcileProcessEstimatesWithUnifiedQuotes,
} from '../src/manufacturing/manufactureQuoteSync';
import {
  validateKienzleCutDraft,
  validateVCarveInlineInputs,
} from '../src/cam/camCutParamValidation';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';

const STUDIO_SRC = resolve(import.meta.dirname ?? process.cwd(), '../src');

test('#973: single-source quote reconciliation aligns upper DFM quote and lower Process Comparison', () => {
  const canonicalCnc = extractCanonicalQuoteBreakdown(
    {
      materialUsd: 0.75,
      machineUsd: 3.71,
      setupUsd: 1.5,
      toolingUsd: 0,
      tiers: [
        { quantity: 1, unitPriceUsd: 32.1, totalPriceUsd: 32.1, leadTimeDays: 5 },
        { quantity: 10, unitPriceUsd: 9.8, totalPriceUsd: 98, leadTimeDays: 5 },
        { quantity: 100, unitPriceUsd: 4.9, totalPriceUsd: 490, leadTimeDays: 7 },
      ],
    },
    50,
  );
  assert.equal(canonicalCnc.unitCostUSD, 5.96);

  const rawEstimates: ManufacturingCostEstimate[] = [
    {
      process: 'cnc-milling',
      materialId: 'aluminum-6061',
      quantity: 50,
      partMassKg: 0.044,
      unitCostUSD: 12.56,
      totalCostUSD: 628,
      materialCostPerUnitUSD: 1.1,
      setupCostPerUnitUSD: 3.0,
      machiningOrCycleCostPerUnitUSD: 8.46,
      toolingCostTotalUSD: 0,
      amortizedToolingPerUnitUSD: 0,
      cycleTimeMinPerUnit: 4.2,
      estimatedLeadTimeDays: 5,
      drivers: [],
    },
    {
      process: 'additive-fdm',
      materialId: 'aluminum-6061',
      quantity: 50,
      partMassKg: 0.044,
      unitCostUSD: 9.2,
      totalCostUSD: 460,
      materialCostPerUnitUSD: 1.2,
      setupCostPerUnitUSD: 0.5,
      machiningOrCycleCostPerUnitUSD: 7.5,
      toolingCostTotalUSD: 0,
      amortizedToolingPerUnitUSD: 0,
      cycleTimeMinPerUnit: 18.0,
      estimatedLeadTimeDays: 3,
      drivers: [],
    },
  ];

  const reconciled = reconcileProcessEstimatesWithUnifiedQuotes(rawEstimates, {
    'cnc-milling': canonicalCnc,
  });
  assert.equal(reconciled[0].process, 'cnc-milling');
  assert.equal(reconciled[0].unitCostUSD, 5.96);
  assert.equal(reconciled[0].totalCostUSD, 298);
  assert.equal(reconciled[0].materialCostPerUnitUSD, 0.75);
  assert.equal(reconciled[0].machiningOrCycleCostPerUnitUSD, 3.71);
  assert.equal(reconciled[0].setupCostPerUnitUSD, 1.5);
});

test('#973: describeMinWallBasis flags analytic 2*V/A wall estimate against plate bbox thickness', () => {
  const basis = describeMinWallBasis(4.42, [64, 32, 8]);
  assert.equal(basis.minWallMm, 4.42);
  assert.equal(basis.bboxMinMm, 8);
  assert.equal(basis.isAnalyticThinEstimate, true);
});

test('#974: Kienzle cut parameter validation rejects negative/zero/under-min without silent clamping or concatenation', () => {
  const valid = validateKienzleCutDraft(
    {
      spindleRpm: '12000',
      axialDepthMM: '2',
      radialEngagementMM: '4',
      feedPerToothMM: '0.05',
      fluteCount: '3',
      toolOverhangMM: '30',
    },
    8,
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.parsed?.spindleRpm, 12000);

  const invalid = validateKienzleCutDraft(
    {
      spindleRpm: '-100',
      axialDepthMM: '0',
      radialEngagementMM: '4',
      feedPerToothMM: '-100',
      fluteCount: '3',
      toolOverhangMM: '30',
    },
    8,
  );
  assert.equal(invalid.valid, false);
  assert.equal(invalid.parsed, null);
  assert.equal(invalid.errors.spindleRpm?.key, 'cam.adv.error.rpmMin');
  assert.equal(invalid.errors.axialDepthMM?.key, 'cam.adv.error.apMin');
  assert.equal(invalid.errors.feedPerToothMM?.key, 'cam.adv.error.fzMin');
});

test('#974: V-Carve inline validation immediately flags negative depth and zero feed rate', () => {
  const bad = validateVCarveInlineInputs({
    bitAngleText: '90',
    maxDepthText: '-5',
    feedRateText: '0',
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.bitAngleError, null);
  assert.equal(bad.maxDepthError?.key, 'cam.vcarve.error.invalidDepth');
  assert.equal(bad.feedRateError?.key, 'cam.vcarve.error.invalidFeedRate');
});

test('#975: UI wiring & i18n parity for html lang sync, lattice disabled parity, sheet wrap, and speed nowrap', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true);
  assert.deepEqual(parity.missingInTarget, []);
  assert.deepEqual(parity.extraInTarget, []);
  assert.deepEqual(parity.emptyInTarget, []);

  const localeCtx = readFileSync(resolve(STUDIO_SRC, 'i18n/StudioLocaleContext.tsx'), 'utf8');
  assert.match(localeCtx, /document\.documentElement\.lang\s*=\s*locale/);

  const toolButton = readFileSync(resolve(STUDIO_SRC, 'ui/ToolButton.tsx'), 'utf8');
  assert.match(toolButton, /STRICT_DISABLED_RAIL_CMD_IDS/);
  assert.match(toolButton, /'lattice'/);

  const mfgPanel = readFileSync(resolve(STUDIO_SRC, 'ui/ManufactureWorkspacePanel.tsx'), 'utf8');
  assert.match(mfgPanel, /classifyCommandPrereq/);
  assert.match(mfgPanel, /whitespace-normal/);

  const camPanel = readFileSync(resolve(STUDIO_SRC, 'viewport/CamPanel.tsx'), 'utf8');
  assert.match(camPanel, /whitespace-nowrap[^>]*>\{t\('cam\.playback\.speed'\)\}/);
});
