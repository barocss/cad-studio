import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import enAssemble from '../src/i18n/locales/en/assemble.json';
import koAssemble from '../src/i18n/locales/ko/assemble.json';
import {
  buildAssemblyManualHtml,
  collectUniqueManualParts,
  createAssemblyManualDownload,
  downloadAssemblyManual,
  type AssemblyManualLabels,
} from '../src/assembly/manualExport';
import {
  applyMateRematch,
  AUTO_REMATCH_CONFIDENCE_THRESHOLD,
  buildBrokenMateDiagnostics,
  rankMateRematchCandidates,
} from '../src/assembly/mateRematchFlow';

function makeLabels(lang: 'en' | 'ko'): AssemblyManualLabels {
  const dict = lang === 'ko' ? koAssemble : enAssemble;
  const fmt = (template: string, vars: Record<string, string | number>) =>
    template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
  return {
    lang,
    defaultTitle: dict['steps.manualTitleDefault'],
    partsSummaryHeading: dict['steps.manualPartsSummary'],
    noPartsListed: dict['steps.manualNoParts'],
    partsLabel: dict['steps.manualPartsLabel'],
    stepHeading: (num, title) => fmt(dict['steps.manualStepHeading'], { num, title }),
    stepFallbackTitle: num => fmt(dict['steps.manualStepFallback'], { num }),
  };
}

describe('Studio P1 wired assembly features (#843, #846)', () => {
  it('EN/KO assemble.json define matching keys for manual export and mate rematch', () => {
    const requiredKeys = [
      'steps.exportManual',
      'steps.exportManualEmpty',
      'steps.exportManualDone',
      'steps.exportManualFailed',
      'steps.manualTitleDefault',
      'steps.manualPartsSummary',
      'steps.manualNoParts',
      'steps.manualPartsLabel',
      'steps.manualStepHeading',
      'steps.manualStepFallback',
      'mate.rematch.title',
      'mate.rematch.missingRef',
      'mate.rematch.tier.high',
      'mate.rematch.tier.medium',
      'mate.rematch.tier.low',
      'mate.rematch.apply',
      'mate.rematch.cancel',
      'mate.rematch.none',
      'mate.rematch.applied',
    ] as const;

    for (const key of requiredKeys) {
      assert.equal(typeof enAssemble[key], 'string', `Missing EN key ${key}`);
      assert.equal(typeof koAssemble[key], 'string', `Missing KO key ${key}`);
      assert.ok(enAssemble[key].trim().length > 0, `Empty EN key ${key}`);
      assert.ok(koAssemble[key].trim().length > 0, `Empty KO key ${key}`);
    }
  });

  it('#843: createAssemblyManualDownload outputs localized, HTML-escaped steps and unique parts list', () => {
    const steps = [
      { id: 's1', title: 'Mount <Base>', description: 'Attach plate to fixture.', parts: ['Base', 'Bolt M4'] },
      { id: 's2', title: 'Install Arm', parts: ['Arm', 'Bolt M4'], note: 'Torque to 2 Nm' },
    ];
    assert.deepEqual(collectUniqueManualParts(steps), ['Base', 'Bolt M4', 'Arm']);

    const enPayload = createAssemblyManualDownload({ title: 'Gripper Kit', steps, labels: makeLabels('en') });
    assert.equal(enPayload.filename, 'gripper-kit.html');
    assert.equal(enPayload.mimeType, 'text/html;charset=utf-8');
    assert.equal(enPayload.stepCount, 2);
    assert.equal(enPayload.uniquePartCount, 3);
    assert.match(enPayload.html, /<html lang="en">/);
    assert.match(enPayload.html, /Parts Summary/);
    assert.match(enPayload.html, /Step 1: Mount &lt;Base&gt;/);
    assert.match(enPayload.html, /Step 2: Install Arm/);
    assert.doesNotMatch(enPayload.html, /<Base>/);

    const koEmpty = buildAssemblyManualHtml({ title: '', steps: [], labels: makeLabels('ko') });
    assert.match(koEmpty, /<html lang="ko">/);
    assert.match(koEmpty, /조립 매뉴얼/);
    assert.match(koEmpty, /부품 요약/);
    assert.match(koEmpty, /등록된 부품이 없습니다/);

    // In non-DOM environments download helper must report failure honestly.
    assert.equal(downloadAssemblyManual(enPayload), false);
  });

  it('#846: buildBrokenMateDiagnostics detects missing faces, ranks candidates, and applyMateRematch updates target side', () => {
    const ranked = rankMateRematchCandidates([
      { faceId: 'f_low', label: 'Side face', confidence: 0.3, reason: 'Area changed' },
      { faceId: 'f_high', label: 'Top face', confidence: 0.94, reason: 'Matching normal & centroid' },
      { faceId: 'f_mid', label: 'Inner face', confidence: 0.7, reason: 'Same cylinder radius' },
    ]);
    assert.equal(ranked[0]?.faceId, 'f_high');
    assert.equal(ranked[0]?.tier, 'high');
    assert.equal(ranked[0]?.autoApplyEligible, true);
    assert.equal(ranked[1]?.tier, 'medium');
    assert.equal(ranked[1]?.autoApplyEligible, false);
    assert.equal(ranked[2]?.tier, 'low');
    assert.ok(AUTO_REMATCH_CONFIDENCE_THRESHOLD === 0.85);

    const mate = {
      id: 'm1',
      kind: 'concentric',
      a: { part: 'base', face: 'old.top' },
      b: { part: 'arm', face: 'arm.hole1' },
    };
    const diagnostics = buildBrokenMateDiagnostics(
      [mate],
      partId => partId === 'base'
        ? {
            'new.top': { kind: 'plane' },
            'new.hole': { kind: 'cylinder' },
            'new.side0': { kind: 'plane' },
          }
        : { 'arm.hole1': { kind: 'cylinder' } },
      {
        labelOf: id => id,
        reasons: {
          sameName: 'Matching face name',
          sideMatch: 'Matching side face family',
          compatibleGeometry: 'Compatible face geometry',
          availableFace: 'Available face on part',
        },
      },
    );
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0]?.mateId, 'm1');
    assert.equal(diagnostics[0]?.side, 'a');
    assert.equal(diagnostics[0]?.candidates[0]?.faceId, 'new.top');
    assert.equal(diagnostics[0]?.candidates[0]?.confidence, 0.9);
    assert.equal(diagnostics[0]?.candidates[1]?.faceId, 'new.hole');

    const fixed = applyMateRematch(mate, 'a', diagnostics[0]!.candidates[0]!.faceId);
    assert.equal(fixed.a.face, 'new.top');
    assert.equal(fixed.b.face, 'arm.hole1');
  });
});
