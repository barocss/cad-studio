import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  computeHistoryEditOverlayLayout,
  resolveHistoryEditKeyAction,
} from '../src/app/historyEditOverlayLayout.ts';
import {
  getAutoDimToastVerdict,
  resolveDrawingSheetLayers,
} from '../src/drawing/drawingSheetLayersState.ts';
import { resolveSketchInspectorApply } from '../src/sketch/sketchInspectorApplyIntent.ts';
import { checkBodyMutationAllowed } from '../src/modeling/lockedBodyEditGuard.ts';

const readSrc = (rel: string) => readFileSync(resolve(import.meta.dirname, '..', rel), 'utf8');

describe('QA P1 batch (#595, #594, #593, #592, #591)', () => {
  it('positions history edit Finish/Cancel above the tab bar and handles Escape (#595)', () => {
    const layout = computeHistoryEditOverlayLayout({
      viewportHeightPx: 900,
      bottomTabBarHeightPx: 44,
    });
    assert.equal(layout.bottomOffsetPx, 56);
    assert.equal(layout.zIndex, 60);
    assert.equal(layout.isEscSupported, true);
    assert.equal(resolveHistoryEditKeyAction('Escape', true), 'cancel-edit');
    assert.equal(resolveHistoryEditKeyAction('Escape', false), 'none');

    const statusSrc = readSrc('src/ui/InPlaceEditStatus.tsx');
    assert.match(statusSrc, /computeHistoryEditOverlayLayout/);
    assert.match(statusSrc, /zIndex:\s*overlayLayout\.zIndex/);

    const kbSrc = readSrc('src/app/useStudioKeyboard.ts');
    assert.match(kbSrc, /resolveHistoryEditKeyAction/);
    assert.match(kbSrc, /cancelInPlaceEdit/);
  });

  it('preserves section A-A and auto-dimensions when BOM table is toggled (#594, #592)', () => {
    const next = resolveDrawingSheetLayers(
      {
        showSectionAA: true,
        bomEnabled: false,
        dimensionIds: ['dim-1', 'dim-2'],
        sectionViewIds: ['sec-a-a'],
      },
      true,
    );
    assert.equal(next.showBomTable, true);
    assert.deepEqual(next.visibleSectionIds, ['sec-a-a']);
    assert.deepEqual(next.visibleDimensionIds, ['dim-1', 'dim-2']);
    assert.equal(next.shouldToastAutoDimSuccess, true);

    assert.equal(getAutoDimToastVerdict(6, 0), 'warning-not-rendered');
    assert.equal(getAutoDimToastVerdict(6, 6), 'success');
    assert.equal(getAutoDimToastVerdict(0, 0), 'none');

    const sheetSettingsSrc = readSrc('src/ui/drawing/SheetSettings.tsx');
    assert.match(sheetSettingsSrc, /resolveDrawingSheetLayers/);

    const exportsSrc = readSrc('src/ui/drawing/useDrawingExports.ts');
    assert.match(exportsSrc, /getAutoDimToastVerdict/);
    assert.match(exportsSrc, /drawing\.autoDim\.notRenderedTitle/);
  });

  it('applies corner radius instead of default 1.5x scale when corner R is entered (#593)', () => {
    assert.deepEqual(
      resolveSketchInspectorApply({
        activeField: 'unknown',
        cornerRadiusMm: 4,
        scaleFactor: 1.5,
      }),
      { kind: 'apply-corner-radius', radiusMm: 4 },
    );
    assert.deepEqual(
      resolveSketchInspectorApply({
        activeField: 'corner-radius',
        cornerRadiusMm: 0,
        scaleFactor: 1.5,
      }),
      { kind: 'noop', reason: 'invalid-radius' },
    );
    assert.deepEqual(
      resolveSketchInspectorApply({
        activeField: 'scale',
        cornerRadiusMm: 0,
        scaleFactor: 2,
      }),
      { kind: 'apply-scale', factor: 2 },
    );
    assert.deepEqual(
      resolveSketchInspectorApply({
        activeField: 'scale',
        cornerRadiusMm: 0,
        scaleFactor: 1,
      }),
      { kind: 'noop', reason: 'identity-scale' },
    );

    const panelSrc = readSrc('src/ui/SketchTransformPanel.tsx');
    assert.match(panelSrc, /resolveSketchInspectorApply/);
    assert.match(panelSrc, /sketch\.transform\.invalidRadius/);
    assert.match(panelSrc, /sketch\.transform\.identityScale/);
  });

  it('blocks hole, move, and delete mutations on locked bodies (#591)', () => {
    const locked = new Set(['bracket-01']);
    assert.deepEqual(checkBodyMutationAllowed('hole', ['bracket-01'], locked), {
      allowed: false,
      code: 'BODY_LOCKED',
      blockedBodyIds: ['bracket-01'],
      hintKey: 'tree.unlockBeforeEdit',
    });
    assert.deepEqual(checkBodyMutationAllowed('move', ['bracket-01'], locked), {
      allowed: false,
      code: 'BODY_LOCKED',
      blockedBodyIds: ['bracket-01'],
      hintKey: 'tree.unlockBeforeEdit',
    });
    assert.deepEqual(checkBodyMutationAllowed('hole', ['other-body'], locked), {
      allowed: true,
    });

    const applySrc = readSrc('src/state/useStudioCommandApply.ts');
    assert.match(applySrc, /checkBodyMutationAllowed/);
    assert.match(applySrc, /isBodyLocked/);
  });

  it('defines all new EN/KO i18n keys within domain size budget', () => {
    const domains = [
      { file: 'inspector.json', keys: ['tree.unlockBeforeEdit'] },
      { file: 'mfg-export.json', keys: ['drawing.autoDim.notRenderedTitle', 'drawing.autoDim.notRenderedHint'] },
      { file: 'sketch-tools.json', keys: ['sketch.transform.invalidRadius', 'sketch.transform.identityScale'] },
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
  });
});
