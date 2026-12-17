import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasAddedOutputBody } from '../src/state/useStudioCommandApply';
import {
  checkDrawingI18nParity,
  translateDrawingSectionError,
} from '../src/i18n/drawingPanelsI18n';
import {
  localizeFailureBadge,
  localizeFeatureSpecificGenericHint,
} from '../src/ui/FeatureFailureNotice';

describe('Studio Batch #673, #674, #687 regressions', () => {
  it('#687: hasAddedOutputBody detects newly added output body keys for sweep/extrude/revolve auto-fit', () => {
    assert.equal(hasAddedOutputBody({}, { b0: { name: 'Sweep 1' } }), true);
    assert.equal(hasAddedOutputBody({ b0: {} }, { b0: {}, b1: {} }), true);
    assert.equal(hasAddedOutputBody({ b0: {} }, { b0: {} }), false);
    assert.equal(hasAddedOutputBody(undefined, { b0: {} }), true);
    assert.equal(hasAddedOutputBody({ b0: {} }, {}), false);
    assert.equal(hasAddedOutputBody({ b0: {} }, undefined), false);
  });

  it('#674: drawing section error renders outside the horizontal FIELD row with wrapping and Korean localization', () => {
    assert.equal(checkDrawingI18nParity().ok, true);

    const koMsg = translateDrawingSectionError('ko', 'None of the part lies behind Z = -9.84 mm.');
    assert.match(koMsg, /Z = -9\.84 mm/);
    assert.match(koMsg, /뒤쪽에 파트 형상이 없습니다/);
    assert.equal(
      translateDrawingSectionError('en', 'None of the part lies behind Z = -9.84 mm.'),
      'None of the part lies behind Z = -9.84 mm.',
    );

    const sheetSettingsUrl = new URL('../src/ui/drawing/SheetSettings.tsx', import.meta.url);
    const source = readFileSync(sheetSettingsUrl, 'utf8');
    // Added section warning must appear after closing the FIELD row div so it is not squeezed/clipped.
    assert.match(
      source,
      /Remove section \$\{x\.id\}[\s\S]*?<\/Button>\s*<\/div>\s*\{made && !made\.result\.ok && <div className="empty whitespace-normal break-words leading-snug"/,
    );
  });

  it('#673: CAPABILITY badge is localized and text-relief/louver generic failures surface actionable guidance', () => {
    assert.equal(localizeFailureBadge('CAPABILITY', 'ko'), '지원 제한');
    assert.equal(localizeFailureBadge('CAPABILITY', 'en'), 'Capability');
    assert.equal(localizeFailureBadge('UNSUPPORTED', 'ko'), '지원 제한');

    const textHintKo = localizeFeatureSpecificGenericHint('text-relief', 'CAPABILITY', 'ko');
    assert.ok(textHintKo && textHintKo.includes('기준선 위치'));
    const textHintEn = localizeFeatureSpecificGenericHint('Text Relief 1', 'CAPABILITY', 'en');
    assert.ok(textHintEn && textHintEn.includes('baseline position'));

    const louverHintKo = localizeFeatureSpecificGenericHint('sheet-louver', 'GEOMETRY', 'ko');
    assert.ok(louverHintKo && louverHintKo.includes('루버'));

    const genericCapKo = localizeFeatureSpecificGenericHint(undefined, 'CAPABILITY', 'ko');
    assert.ok(genericCapKo && genericCapKo.includes('면 경계'));
  });
});
