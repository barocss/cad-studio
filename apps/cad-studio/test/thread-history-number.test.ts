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
