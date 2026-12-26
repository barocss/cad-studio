import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { commandNumberRule, historyNumberRule, featureNumberInvalid, featureNumberRange, featureNumberBounds } from '../src/app/featureNumberInput';
import { recommendIsoThreadPreset } from '../src/ui/sheetAndThreadControls';
import { translateNoticeText } from '../src/i18n/fieldsRibbonI18n';
test('thread length and relief use their own zero guidance, not fillet radius guidance',()=>{
 const nodes=[{kind:'face-thread' as const,parent:{node:0,side:'solid' as const},face:'n0.side0',pitch:1}];
 for(const key of ['pitch','len','relief','diameter']){
  const rule=commandNumberRule('face-thread',key)!;assert.equal(historyNumberRule(nodes,0,key),rule);
  assert.equal(featureNumberInvalid(-1,rule),true);assert.equal(featureNumberInvalid(Infinity,rule),true);
  assert.equal(featureNumberInvalid(0,rule),key==='pitch'||key==='diameter');assert.deepEqual(featureNumberBounds(rule),{min:0});
  assert.doesNotMatch(featureNumberRange(rule),/same radius/);
 }
 assert.match(featureNumberRange(commandNumberRule('face-thread','len')!),/whole face/);
});

test('#1442: recommendIsoThreadPreset picks matching ISO metric preset for hole bore and shaft', () => {
  const holePreset = recommendIsoThreadPreset(8, false);
  assert.ok(holePreset, 'should recommend an ISO preset for Ø8 hole');
  assert.ok(holePreset.majorDiameterMM > 8, `internal thread major Ø (${holePreset.majorDiameterMM}) must exceed Ø8 bore`);
  assert.equal(holePreset.designation, 'M10x1.5');

  const shaftPreset = recommendIsoThreadPreset(8, true);
  assert.ok(shaftPreset, 'should recommend an ISO preset for Ø8 shaft');
  assert.equal(shaftPreset.designation, 'M8x1.25');
});

test('#1442: Hud.tsx exposes HudFaceThreadControls on initial creation and localizes diameter mismatch error to Korean', () => {
  const hudSrc = readFileSync(resolve(process.cwd(), 'src/ui/Hud.tsx'), 'utf8');
  assert.match(hudSrc, /HudFaceThreadControls/);

  const koTitle = translateNoticeText('ko', 'Thread nominal diameter does not fit this face');
  assert.match(koTitle, /호칭 지름/);
  assert.doesNotMatch(koTitle, /Thread nominal diameter/);

  const koHint = translateNoticeText('ko', 'Nominal Ø must exceed hole bore Ø or match shaft Ø.');
  assert.match(koHint, /탭 드릴/);
  assert.doesNotMatch(koHint, /Nominal Ø/);
});

test('thread callouts replace U+21A7 depth glyph cleanly with localized depth text (zero tofu)', async () => {
  const { formatSafeThreadCallout } = await import('../src/ui/sheetAndThreadControls');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const ko = formatSafeThreadCallout('M10×1.5 ↧ 50', (k, vars) => studioT('ko', k, vars));
  assert.equal(ko, 'M10×1.5 · 깊이 50 mm');
  assert.equal(ko.includes('\u21a7'), false);
  const en = formatSafeThreadCallout('M10×1.5 ↧ 50', (k, vars) => studioT('en', k, vars));
  assert.equal(en, 'M10×1.5 · depth 50 mm');
  assert.equal(en.includes('\u21a7'), false);
});

test('clamped preview banner distinguishes lower-bound, upper-bound, and step/seat mismatch fallbacks', async () => {
  const { resolveClampedPreviewBannerKey } = await import('../src/ui/Hud');
  assert.equal(
    resolveClampedPreviewBannerKey({ commandId: 'gear', key: 'm', heldValue: 2, requestedValue: 0 }),
    'hud.clampedPreviewHoldingMinValue',
  );
  assert.equal(
    resolveClampedPreviewBannerKey({ commandId: 'gear', key: 'helix', heldValue: 45, requestedValue: 85 }),
    'hud.clampedPreviewHoldingValue',
  );
  assert.equal(
    resolveClampedPreviewBannerKey({ commandId: 'bearing', key: 'step', heldValue: 1, requestedValue: 2 }),
    'hud.clampedPreviewHoldingLastValid',
  );
});

test('mechanical kernel errors for gear and shaft map to specific localized parameter-range copy', async () => {
  const { resolveMechanicalKernelFailureCopy } = await import('../src/ui/FeatureFailureNotice');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const trKo = (k: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', k, vars);

  const bore = resolveMechanicalKernelFailureCopy(
    'BORE_INTERSECTION',
    '[BORE_INTERSECTION] a bore of 50 mm leaves less than the 2 mm rim below the root circle (Ø35.000 mm): at most Ø31.000',
    trKo,
  );
  assert.ok(bore);
  assert.match(bore.title, /이뿌리원/);
  assert.match(bore.hint, /50/);
  assert.match(bore.hint, /31\.000/);

  const helix = resolveMechanicalKernelFailureCopy(
    'UNSUPPORTED_GEAR_KIND',
    '[UNSUPPORTED_GEAR_KIND] helix angle 85°: from above 0 to 45° in this stage',
    trKo,
  );
  assert.ok(helix);
  assert.match(helix.title, /헬리컬/);
  assert.match(helix.hint, /85°/);
  assert.match(helix.hint, /45°/);

  const teeth = resolveMechanicalKernelFailureCopy(
    'INVALID_INPUT',
    '[INVALID_INPUT] a generated root takes at least 6 teeth in this stage',
    trKo,
  );
  assert.ok(teeth);
  assert.match(teeth.title, /6/);

  const shaftD = resolveMechanicalKernelFailureCopy(
    'SHAFT_STEPS',
    "[SHAFT_STEPS] step 1's diameter must be a number of mm above 0",
    trKo,
  );
  assert.ok(shaftD);
  assert.match(shaftD.title, /단 1.*지름/);

  const shaftL = resolveMechanicalKernelFailureCopy(
    'SHAFT_STEPS',
    "[SHAFT_STEPS] step 1's length must be a number of mm above 0",
    trKo,
  );
  assert.ok(shaftL);
  assert.match(shaftL.title, /단 1.*길이/);
});
