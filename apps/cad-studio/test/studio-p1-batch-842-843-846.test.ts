import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { starterDoc } from '@barocss/cad-model/doc';
import {
  sanitizeMeasuredParamName,
  summarizePromotedVariables,
  triggerMeasurementPromotion,
} from '../src/app/measuredVariablePromotion';
import {
  buildAssemblyManualHtml,
  collectUniqueManualParts,
  createAssemblyManualDownload,
} from '../src/assembly/manualExport';
import {
  applyMateRematch,
  AUTO_REMATCH_CONFIDENCE_THRESHOLD,
  rankMateRematchCandidates,
} from '../src/assembly/mateRematchFlow';

describe('Studio P1 unwired feature helpers (#842, #843, #846)', () => {
  it('#842: triggerMeasurementPromotion sanitizes names, updates doc.parameters, and summarizes freshness', () => {
    assert.equal(sanitizeMeasuredParamName('1st Gap (mm)'), 'm_1st_Gap_mm');
    assert.equal(sanitizeMeasuredParamName('  bracket width  '), 'bracket_width');

    const base = starterDoc();
    const res = triggerMeasurementPromotion(base, {}, {
      label: 'Slot Clearance',
      value: 12.3456789,
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.record.name, 'Slot_Clearance');
    assert.equal(res.record.value, 12.345679);
    assert.equal(res.doc.parameters.Slot_Clearance, 12.345679);

    const summary = summarizePromotedVariables({
      ...res.records,
      stale_one: {
        name: 'stale_one',
        value: 5,
        source: { kind: 'measurement', label: 'Old gap' },
        docRevision: 'old',
        status: 'stale',
        staleReason: 'Model changed',
      },
    });
    assert.equal(summary.total, 2);
    assert.equal(summary.freshCount, 1);
    assert.equal(summary.staleCount, 1);
    assert.equal(summary.hasStale, true);
  });

  it('#843: createAssemblyManualDownload outputs ordered, HTML-escaped steps and unique parts list', () => {
    const steps = [
      { id: 's1', title: 'Mount <Base>', description: 'Attach plate to fixture.', parts: ['Base', 'Bolt M4'] },
      { id: 's2', title: 'Install Arm', parts: ['Arm', 'Bolt M4'], note: 'Torque to 2 Nm' },
    ];
    assert.deepEqual(collectUniqueManualParts(steps), ['Base', 'Bolt M4', 'Arm']);

    const payload = createAssemblyManualDownload({ title: 'Gripper Kit', steps });
    assert.equal(payload.filename, 'gripper-kit.html');
    assert.equal(payload.mimeType, 'text/html;charset=utf-8');
    assert.equal(payload.stepCount, 2);
    assert.equal(payload.uniquePartCount, 3);
    assert.match(payload.html, /Step 1: Mount &lt;Base&gt;/);
    assert.match(payload.html, /Step 2: Install Arm/);
    assert.doesNotMatch(payload.html, /<Base>/);
    assert.match(buildAssemblyManualHtml({ title: 'Empty', steps: [] }), /No parts listed/);
  });

  it('#846: rankMateRematchCandidates orders by confidence with threshold and applyMateRematch updates target side', () => {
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
      a: { part: 'base', face: 'old_face' },
      b: { part: 'arm', face: 'arm_face' },
    };
    const fixed = applyMateRematch(mate, 'a', 'f_high');
    assert.equal(fixed.a.face, 'f_high');
    assert.equal(fixed.b.face, 'arm_face');
  });
});
