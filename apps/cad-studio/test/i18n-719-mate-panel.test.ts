import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { findMissingI18nKeys, STUDIO_I18N_DICTIONARY } from '../src/i18n/studioI18n';

describe('Issue #719: MatePanel i18n migration (EN/KO parity & no hardcoded UI strings)', () => {
  it('maintains 1:1 EN/KO parity across STUDIO_I18N_DICTIONARY', () => {
    const report = findMissingI18nKeys('en', 'ko');
    assert.equal(report.ok, true, JSON.stringify(report));
  });

  it('defines KO translations for MatePanel kinds, drive modes, and help/freedom strings', () => {
    const ko = STUDIO_I18N_DICTIONARY.ko;
    const requiredKeys = [
      'mate.kind.screw',
      'mate.kind.slot',
      'mate.kind.gear',
      'mate.kind.rack-pinion',
      'mate.kind.path',
      'mate.draftHelp.screw',
      'mate.draftHelp.slot',
      'mate.draftHelp.gear',
      'mate.draftHelp.rackPinion',
      'mate.draftHelp.path',
      'mate.drive.ratio',
      'mate.drive.arcLengthRange',
      'mate.drive.freeDrag',
      'mate.drive.positionU',
      'mate.drive.arcLength',
      'mate.drive.rotationUnit',
      'mate.drive.axialTravelUnit',
      'mate.freedom.screw',
      'mate.freedom.slot',
      'mate.freedom.path',
    ] as const;

    for (const key of requiredKeys) {
      assert.ok(ko[key] && ko[key].trim().length > 0, `Missing KO value for ${key}`);
      assert.notEqual(ko[key], STUDIO_I18N_DICTIONARY.en[key], `KO value matches EN for ${key}`);
    }
  });

  it('removes inline locale checks and hardcoded MatePanel drive/help English strings', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/ui/MatePanel.tsx'), 'utf8');
    assert.doesNotMatch(src, /locale === 'ko'/);
    assert.doesNotMatch(src, /Ratio u \(0 – 1\)/);
    assert.doesNotMatch(src, /Free drag \(viewport\)/);
    assert.doesNotMatch(src, /Pick two coaxial cylindrical axes\./);
    assert.doesNotMatch(src, /Pick a straight or arc slot on the fixed part/);
    assert.match(src, /t\('mate\.drive\.ratio'\)/);
    assert.match(src, /t\('mate\.drive\.freeDrag'\)/);
    assert.match(src, /mateKindLabel\(k, t\)/);
  });
});
