import { describe, expect, it } from 'vitest';
import {
  formatOutlineStrokeAreaMm2,
  outlineStrokeToClosedProfile,
} from '../src/sketch/sketchVectorWaveB';
import {
  computeFinishedSketchFitBox,
  shouldFitFinishedSketchOnExit,
} from '../src/sketch/sketchCameraLifecycle';
import {
  formatParameterDeleteConfirmCopy,
  shouldConfirmParameterDelete,
} from '../src/ui/ParametersPanel';

describe('Studio batch #688, #700, #711 regressions', () => {
  describe('#688 Outline Stroke area rounding', () => {
    it('rounds raw floating-point areaMm2 values to at most 1 decimal place', () => {
      expect(formatOutlineStrokeAreaMm2(184.7123889803847)).toBe(184.7);
      expect(formatOutlineStrokeAreaMm2(120)).toBe(120);
      expect(formatOutlineStrokeAreaMm2(0)).toBe(0);
      expect(formatOutlineStrokeAreaMm2(-5)).toBe(0);
      expect(formatOutlineStrokeAreaMm2(Number.NaN)).toBe(0);
    });

    it('returns rounded areaMm2 from outlineStrokeToClosedProfile', () => {
      const outcome = outlineStrokeToClosedProfile(
        {
          kind: 'polygon',
          points: [
            [0, 0],
            [30, 0],
            [30, 20],
          ],
          closed: false,
        },
        { widthMm: 4, cap: 'round', join: 'round' },
      );
      expect(outcome.ok).toBe(true);
      if (outcome.ok) {
        expect(outcome.areaMm2).toBe(Math.round(outcome.areaMm2 * 10) / 10);
        expect(String(outcome.areaMm2)).toMatch(/^\d+(?:\.\d)?$/);
      }
    });
  });

  describe('#700 / #1357 Finished sketch camera fit on empty part', () => {
    it('triggers camera fit only when autoLookAtSketch is enabled and finishing a non-empty sketch with zero bodies', () => {
      expect(shouldFitFinishedSketchOnExit({ bodyCount: 0, isEmpty: false, autoLookAtSketch: true })).toBe(true);
      expect(shouldFitFinishedSketchOnExit({ bodyCount: 0, isEmpty: false, autoLookAtSketch: false })).toBe(false);
      expect(shouldFitFinishedSketchOnExit({ bodyCount: 0, isEmpty: false })).toBe(false);
      expect(shouldFitFinishedSketchOnExit({ bodyCount: 1, isEmpty: false, autoLookAtSketch: true })).toBe(false);
      expect(shouldFitFinishedSketchOnExit({ bodyCount: 0, isEmpty: true, autoLookAtSketch: true })).toBe(false);
    });

    it('computes a non-degenerate 3D fit box for a 48x24 XY sketch profile', () => {
      const xyPlane = {
        origin: [0, 0, 0] as const,
        normal: [0, 0, 1] as const,
        xAxis: [1, 0, 0] as const,
      };
      const box = computeFinishedSketchFitBox([0, 0], [48, 24], xyPlane);
      expect(box).not.toBeNull();
      expect(box!.min[0]).toBeCloseTo(0, 6);
      expect(box!.max[0]).toBeCloseTo(48, 6);
      expect(box!.min[1]).toBeCloseTo(0, 6);
      expect(box!.max[1]).toBeCloseTo(24, 6);
      expect(box!.max[2] - box!.min[2]).toBeGreaterThan(0);
    });

    it('enforces a minimum span for 1D open polylines and rejects non-finite input', () => {
      const xyPlane = {
        origin: [0, 0, 0] as const,
        normal: [0, 0, 1] as const,
        xAxis: [1, 0, 0] as const,
      };
      const lineBox = computeFinishedSketchFitBox([0, 0], [40, 0], xyPlane, 20);
      expect(lineBox).not.toBeNull();
      expect(lineBox!.max[0] - lineBox!.min[0]).toBeCloseTo(40, 6);
      expect(lineBox!.max[1] - lineBox!.min[1]).toBeGreaterThanOrEqual(20);

      expect(computeFinishedSketchFitBox([Number.NaN, 0], [10, 10], xyPlane)).toBeNull();
    });
  });

  describe('#711 Referenced parameter deletion confirmation', () => {
    it('requires confirmation only when the parameter is referenced', () => {
      expect(shouldConfirmParameterDelete(1)).toBe(true);
      expect(shouldConfirmParameterDelete(3)).toBe(true);
      expect(shouldConfirmParameterDelete(0)).toBe(false);
      expect(shouldConfirmParameterDelete(Number.NaN)).toBe(false);
    });

    it('provides localized EN and KO confirmation copy with parameter name and usage count', () => {
      const en = formatParameterDeleteConfirmCopy('length', 1, 'en');
      expect(en.message).toContain('"length"');
      expect(en.message).toContain('1 place');
      expect(en.confirmLabel).toBe('Delete');
      expect(en.cancelLabel).toBe('Cancel');

      const ko = formatParameterDeleteConfirmCopy('length', 2, 'ko');
      expect(ko.message).toContain('"length"');
      expect(ko.message).toContain('2곳');
      expect(ko.confirmLabel).toBe('삭제');
      expect(ko.cancelLabel).toBe('취소');
    });
  });
});
