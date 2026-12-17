import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  checkMassSewI18nParity,
  MASS_SEW_I18N_DICTIONARY,
  translateHudExtraGuidanceHint,
  translateMassReason,
  translateMassSew,
} from '../src/i18n/issue719SurfaceMassI18n';

describe('Issue #719: MassSummarySection & Sew guidance hint i18n (conflict-free module)', () => {
  it('maintains 1:1 EN/KO parity in issue719SurfaceMassI18n', () => {
    const report = checkMassSewI18nParity();
    assert.equal(report.ok, true, JSON.stringify(report));
    for (const key of Object.keys(MASS_SEW_I18N_DICTIONARY.en) as Array<keyof typeof MASS_SEW_I18N_DICTIONARY.en>) {
      assert.ok(MASS_SEW_I18N_DICTIONARY.ko[key].trim().length > 0, `Empty KO for ${key}`);
      assert.notEqual(MASS_SEW_I18N_DICTIONARY.ko[key], MASS_SEW_I18N_DICTIONARY.en[key], `KO matches EN for ${key}`);
    }
  });

  it('translates mass labels, reasons, and Sew guidance hint into Korean', () => {
    assert.equal(translateMassSew('ko', 'mass.partialMass'), '부분 질량');
    assert.equal(translateMassSew('ko', 'mass.centreOfMass'), '질량 중심');
    assert.equal(translateMassReason('ko', 'Open surface'), '열린 곡면');
    assert.equal(translateMassReason('ko', 'Surface'), '곡면');
    assert.equal(
      translateHudExtraGuidanceHint('ko', 'Shift-click two or more open surface bodies to sew.'),
      '서로 맞닿은 열린 곡면 바디 2개 이상을 Shift+클릭하여 봉합하세요.',
    );
    assert.equal(translateHudExtraGuidanceHint('ko', 'Unknown hint'), null);
  });

  it('uses i18n keys in MassSummarySection.tsx and Hud.tsx with zero inline locale checks', () => {
    const ms = readFileSync(resolve(import.meta.dirname, '../src/ui/MassSummarySection.tsx'), 'utf8');
    const hud = readFileSync(resolve(import.meta.dirname, '../src/ui/Hud.tsx'), 'utf8');
    assert.doesNotMatch(ms, /locale === 'ko'/);
    assert.doesNotMatch(hud, /locale === 'ko'/);
    assert.doesNotMatch(ms, /Partial mass <span/);
    assert.doesNotMatch(ms, /title=\{`Excluded \(/);
    assert.doesNotMatch(ms, /title=\{`Unavailable \(/);
    assert.match(ms, /translateMassSew\(locale, 'mass\.partialMass'\)/);
    assert.match(ms, /translateMassReason\(locale, item\.reasonLabel\)/);
    assert.match(hud, /translateHudExtraGuidanceHint\(locale, selectionGuidance\.hint\)/);
  });
});
