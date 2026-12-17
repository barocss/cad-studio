import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { defaultDrawing, type DrawingSettings } from '@barocss/cad-model/drawing/types';
import { applySheetScaleChange } from '../src/ui/drawing/SheetScaleControl';
import { resolveProjectionSheetScale } from '../src/ui/drawing/projectionSheetBridge';

describe('Issue #779: drawing scale change clears stale room and syncs projection scale', () => {
  it('clears stale auto-layout room margins when manually changing sheet scale', () => {
    const afterAutoDim: DrawingSettings = {
      ...defaultDrawing(),
      sheet: 'A3',
      room: {
        front: { above: 95, below: 95, left: 110, right: 110 },
        top: { above: 95, below: 95, left: 110, right: 110 },
      },
    };

    const updated = applySheetScaleChange(afterAutoDim, 0.5);
    assert.equal(updated.scale, 0.5);
    assert.equal(updated.room, undefined);
    assert.equal(updated.sheet, 'A3');

    const resetAuto = applySheetScaleChange(updated, undefined);
    assert.equal(resetAuto.scale, undefined);
    assert.equal(resetAuto.room, undefined);
  });

  it('resolves projection sheet scale from explicit scale, resolvedScale, or scaleLabel before falling back to auto', () => {
    const base = defaultDrawing();

    assert.equal(
      resolveProjectionSheetScale({ settings: { ...base, scale: 0.5 }, resolvedScale: 0.1, scaleLabel: '1:10' }),
      0.5,
    );
    assert.equal(
      resolveProjectionSheetScale({ settings: base, resolvedScale: 0.1, scaleLabel: '1:2' }),
      0.1,
    );
    assert.equal(
      resolveProjectionSheetScale({ settings: base, scaleLabel: '1:10' }),
      0.1,
    );
    assert.equal(
      resolveProjectionSheetScale({ settings: base, scaleLabel: '2:1' }),
      2,
    );
    assert.equal(
      resolveProjectionSheetScale({ settings: base }),
      'auto',
    );
  });
});
