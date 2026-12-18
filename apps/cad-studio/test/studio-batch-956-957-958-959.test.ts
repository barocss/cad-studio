import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  assertValidCrushRibLength,
  assertValidDimpleOrHalfShearDepth,
  handleNumericFieldDraftEdit,
  validateCrushRibLength,
  validateDimpleOrHalfShearDepth,
} from '../src/features/plastic/sheetPlasticInputGuards.ts';
import {
  formatOringBodyTitle,
  formatOringKernelError,
  resolvePlasticSheetHudPosition,
} from '../src/features/plastic/oringAndHudPolish.ts';
import {
  evaluateRemoteToolAccess,
  listRemoteExposedTools,
} from '../src/features/mcp/remoteToolPolicyRegistry.ts';
import {
  buildCandidateApplyTransaction,
  computeParetoFrontAndKnee,
} from '../src/features/simulate/designSweepParetoModel.ts';

const readSrc = (rel: string) =>
  readFileSync(resolve(import.meta.dirname, '..', rel), 'utf8');

test('rejects Dimple/Half-Shear 0 without silent clamping, blocks negative Crush Rib length, and keeps focus', () => {
  const dimpleZero = validateDimpleOrHalfShearDepth('dimple', 0, 'ko');
  assert.equal(dimpleZero.valid, false);
  assert.equal(dimpleZero.silentlyClamped, false);
  assert.equal(dimpleZero.minRecommendedMm, 0.5);
  assert.equal(dimpleZero.messageKey, 'plastic.input.depthNonPositive');
  assert.match(dimpleZero.message ?? '', /0.5 mm/);

  const halfShearZero = validateDimpleOrHalfShearDepth('halfShear', 0, 'ko');
  assert.equal(halfShearZero.valid, false);
  assert.equal(halfShearZero.minRecommendedMm, 0.2);

  assert.throws(
    () => assertValidDimpleOrHalfShearDepth('dimple', 0, 'en'),
    RangeError,
  );
  assert.equal(assertValidDimpleOrHalfShearDepth('dimple', 0.5, 'en'), 0.5);

  const crushNeg = validateCrushRibLength(-1, 'ko');
  assert.equal(crushNeg.valid, false);
  assert.equal(crushNeg.allowPreview, false);
  assert.equal(crushNeg.allowApply, false);
  assert.equal(crushNeg.messageKey, 'plastic.input.crushRibNegative');
  assert.throws(() => assertValidCrushRibLength(-1, 'en'), RangeError);

  const crushAuto = validateCrushRibLength(0, 'ko');
  assert.equal(crushAuto.valid, true);
  assert.equal(crushAuto.mode, 'auto');
  assert.equal(assertValidCrushRibLength(0, 'en'), 0);

  const cleared = handleNumericFieldDraftEdit('10', '');
  assert.equal(cleared.draftValue, '');
  assert.equal(cleared.shouldShiftFocus, false);
  assert.equal(cleared.isIncomplete, true);

  const noConcat = handleNumericFieldDraftEdit('0', '0-1');
  assert.equal(noConcat.draftValue, '-1');
  assert.equal(noConcat.shouldShiftFocus, false);
});

test('sanitizes O-ring body ID/error, positions HUD clear of badge and ViewCube, and rejects invalid rects/gap', () => {
  assert.equal(formatOringBodyTitle('O-ring in n3', 'ko'), 'O-링 홈');
  assert.equal(formatOringBodyTitle('O-RING IN N3', 'en', 'Bracket'), 'O-ring groove (Bracket)');
  assert.match(
    formatOringKernelError('groove.width must be positive', 'ko'),
    /0 mm보다 커야 합니다/,
  );

  const badgeCleared = resolvePlasticSheetHudPosition(
    { x: 20, y: 24, width: 140, height: 36 },
    { x: 12, y: 12, width: 180, height: 32 },
    'topLeftBadge',
    12,
  );
  assert.equal(badgeCleared.adjusted, true);
  assert.ok(badgeCleared.rect.y >= 12 + 32 + 12);

  const cubeCleared = resolvePlasticSheetHudPosition(
    { x: 1120, y: 24, width: 140, height: 36 },
    { x: 1140, y: 20, width: 100, height: 100 },
    'topRightViewCube',
    12,
  );
  assert.equal(cubeCleared.adjusted, true);
  assert.ok(cubeCleared.rect.x + cubeCleared.rect.width + 12 <= 1140);

  assert.throws(
    () =>
      resolvePlasticSheetHudPosition(
        { x: 0, y: 0, width: 100, height: 30 },
        { x: 0, y: 0, width: 100, height: 30 },
        'topLeftBadge',
        -4,
      ),
    RangeError,
  );
  assert.throws(
    () =>
      resolvePlasticSheetHudPosition(
        { x: 0, y: 0, width: -10, height: 30 },
        { x: 0, y: 0, width: 100, height: 30 },
        'topLeftBadge',
      ),
    RangeError,
  );
});

test('enforces remote MCP scopes and blocks local-only tools with localized reasons', () => {
  const scopes = new Set(['cad:model', 'cad:read', 'plm:read']);
  const exposed = listRemoteExposedTools(scopes);
  assert.ok(exposed.some((t) => t.name === 'cad_extrude_profile'));
  assert.ok(exposed.some((t) => t.name === 'cad_assembly_check_interference'));
  assert.ok(!exposed.some((t) => t.name === 'local_exec_command'));

  const blocked = evaluateRemoteToolAccess('local_exec_command', new Set(['local:exec']), 'en');
  assert.equal(blocked.allowed, false);

  const missingScope = evaluateRemoteToolAccess('project_share_invite', scopes, 'en');
  assert.equal(missingScope.allowed, false);
  assert.match(missingScope.reason ?? '', /plm:write/);
});

test('computes Pareto front, recommends knee candidate, builds undoable delta, and rejects invalid metrics', () => {
  const summary = computeParetoFrontAndKnee([
    { id: 'c1', label: 'Light', params: { t: 2 }, metrics: { massG: 100, maxStressMpa: 220 }, constraintsSatisfied: true },
    { id: 'c2', label: 'Balanced', params: { t: 3 }, metrics: { massG: 120, maxStressMpa: 130 }, constraintsSatisfied: true },
    { id: 'c3', label: 'Heavy', params: { t: 5 }, metrics: { massG: 200, maxStressMpa: 110 }, constraintsSatisfied: true },
    { id: 'c4', label: 'Dominated', params: { t: 4 }, metrics: { massG: 180, maxStressMpa: 160 }, constraintsSatisfied: true },
    { id: 'c5', label: 'Invalid', params: { t: 1 }, metrics: { massG: 50, maxStressMpa: 400 }, constraintsSatisfied: false },
  ]);

  assert.equal(summary.feasibleCount, 4);
  assert.deepEqual(
    summary.paretoFront.map((c) => c.id),
    ['c1', 'c2', 'c3'],
  );
  assert.equal(summary.recommendedKneeId, 'c2');

  const tx = buildCandidateApplyTransaction(
    { t: 5 },
    { massG: 200, maxStressMpa: 110 },
    summary.paretoFront[1],
  );
  assert.equal(tx.undoable, true);
  assert.equal(tx.massDeltaG, -80);
  assert.equal(tx.stressDeltaMpa, 20);

  assert.throws(
    () =>
      computeParetoFrontAndKnee([
        { id: 'bad', label: 'Bad', params: { t: 1 }, metrics: { massG: -1, maxStressMpa: 10 }, constraintsSatisfied: true },
      ]),
    RangeError,
  );
  assert.throws(
    () =>
      buildCandidateApplyTransaction(
        { t: 5 },
        { massG: Number.NaN, maxStressMpa: 110 },
        summary.paretoFront[1],
      ),
    RangeError,
  );
});

test('defines EN/KO split domain i18n keys within 40KB budget and wires small host files cleanly', () => {
  const domains = [
    {
      file: 'plastic.json',
      keys: [
        'plastic.input.dimpleDepth',
        'plastic.input.halfShearDepth',
        'plastic.input.depthNonPositive',
        'plastic.input.depthBelowMin',
        'plastic.input.crushRibNegative',
        'plastic.oring.grooveTitle',
        'plastic.oring.widthPositive',
        'plastic.oring.invalidParam',
        'plastic.oring.rowRefusedTitle',
        'plastic.oring.readErrorTitle',
      ],
    },
    {
      file: 'mcp.json',
      keys: [
        'mcp.remote.title',
        'mcp.remote.exposedCount',
        'mcp.remote.localOnlyBlocked',
        'mcp.remote.missingScope',
        'mcp.remote.unknownTool',
        'mcp.remote.denyLocalCommand',
        'mcp.remote.denyLocalFs',
        'mcp.remote.denyDefault',
      ],
    },
  ];
  for (const { file, keys } of domains) {
    const enRaw = readSrc(`src/i18n/locales/en/${file}`);
    const koRaw = readSrc(`src/i18n/locales/ko/${file}`);
    assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40_000, `en/${file} exceeds 40KB`);
    assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40_000, `ko/${file} exceeds 40KB`);
    const en = JSON.parse(enRaw) as Record<string, string>;
    const ko = JSON.parse(koRaw) as Record<string, string>;
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort(), `EN/KO parity mismatch in ${file}`);
    for (const k of keys) {
      assert.ok(en[k] && en[k].trim().length > 0, `Missing en/${file}:${k}`);
      assert.ok(ko[k] && ko[k].trim().length > 0, `Missing ko/${file}:${k}`);
    }
  }

  const oringSrc = readSrc('src/ui/ORingRows.tsx');
  assert.match(oringSrc, /formatOringKernelError/);
  assert.match(oringSrc, /plastic\.oring\.rowRefusedTitle/);

  const numericSrc = readSrc('src/ui/NumericDraftInput.tsx');
  assert.match(numericSrc, /handleNumericFieldDraftEdit/);
  assert.match(numericSrc, /isComposing/);
  assert.match(numericSrc, /e\.code/);

  const webmcpSrc = readSrc('src/ui/WebMcpPolicyPanel.tsx');
  assert.match(webmcpSrc, /listRemoteExposedTools/);
  assert.match(webmcpSrc, /mcp\.remote\.title/);
});
