import { describe, expect, it } from 'vitest';
import type { SketchShape } from '@barocss/cad-model/sketch/types';
import {
  resolveConstraintItemClickAction,
  shouldCancelPendingConstraintOnKeyDown,
} from '../src/ui/SketchToolDock';
import { classifyCommandPrereq, localizePrereqReason } from '../src/app/commandPrereq';
import {
  localizedStarterCatalogLabel,
  starterCommandForPrereq,
} from '../src/app/starterCatalogs';
import { shouldHideActiveHudForNotice } from '../src/app/studioCommandLaunch';
import {
  planDragTrimFallback,
  trimClickFallback,
} from '../src/sketch/sketchTrimFallback';

const openSeg = (
  a: [number, number],
  b: [number, number],
  hv?: { h: number[]; v: number[] },
): Extract<SketchShape, { kind: 'polygon' }> => ({
  kind: 'polygon',
  points: [a, b],
  closed: false,
  bulges: [0, 0],
  ...(hv ? { hv } : {}),
});

describe('Studio batch #682, #695, #732 regressions', () => {
  describe('#682 Sketch armed constraint mode cancellation', () => {
    it('cancels armed constraint mode on Escape only when a constraint is pending', () => {
      expect(shouldCancelPendingConstraintOnKeyDown('Escape', 'horizontal')).toBe(true);
      expect(shouldCancelPendingConstraintOnKeyDown('Escape', null)).toBe(false);
      expect(shouldCancelPendingConstraintOnKeyDown('Escape', undefined)).toBe(false);
      expect(shouldCancelPendingConstraintOnKeyDown('Enter', 'horizontal')).toBe(false);
    });

    it('toggles off an already-armed constraint item when clicked again', () => {
      expect(resolveConstraintItemClickAction('horizontal', 'horizontal', false)).toBe('cancel');
      expect(resolveConstraintItemClickAction('vertical', 'horizontal', false)).toBe('arm');
      expect(resolveConstraintItemClickAction('horizontal', null, false)).toBe('arm');
      expect(resolveConstraintItemClickAction('horizontal', 'horizontal', true)).toBe('apply');
    });
  });

  describe('#695 KO prerequisite popover & starter localization + HUD suppression', () => {
    it('localizes common English kernel prerequisite reasons into Korean without English sentences', () => {
      const thickenKo = localizePrereqReason(
        'Select an open surface or sheet body to thicken into a solid.',
        'ko',
      );
      expect(thickenKo).toContain('열린 곡면');
      expect(thickenKo).not.toMatch(/Select an open surface/i);

      const convertKo = localizePrereqReason(
        'Pick one planar skin face of a solid plate to convert to sheet metal.',
        'ko',
      );
      expect(convertKo).toContain('판금으로 변환');

      const beadKo = localizePrereqReason(
        'Pick one planar skin face of a sheet-metal body (and optionally one sketch path).',
        'ko',
      );
      expect(beadKo).toContain('판금 바디');

      const basePlateKo = localizePrereqReason(
        'Select one planar member end or column face to place the base plate on.',
        'ko',
      );
      expect(basePlateKo).toContain('베이스 플레이트');

      const bearingKo = localizePrereqReason(
        'Load your bearing rows first (Library panel, BEARINGS): none is built in.',
        'ko',
      );
      expect(bearingKo).toContain('라이브러리 패널(BEARINGS)');
      expect(bearingKo).toContain('베어링');

      const classified = classifyCommandPrereq(
        '[VALUE] Thicken: Select an open surface or sheet body to thicken into a solid.',
        'ko',
      );
      expect(classified.reason).toBe(thickenKo);
      expect(classified.kind).toBe('surface');
    });

    it('keeps English prerequisite reasons unchanged in EN locale', () => {
      const en = localizePrereqReason(
        'Select an open surface or sheet body to thicken into a solid.',
        'en',
      );
      expect(en).toBe('Select an open surface or sheet body to thicken into a solid.');
    });

    it('localizes starter catalog and starter command button labels in KO', () => {
      expect(localizedStarterCatalogLabel('bearings', 'ko')).toBe('샘플 베어링');
      expect(localizedStarterCatalogLabel('bearings', 'en')).toBe('sample bearings');
      expect(localizedStarterCatalogLabel('fastener-sizes', 'ko')).toBe('샘플 파스너 규격');

      const sheetKo = starterCommandForPrereq(
        'sheet-bead',
        'Pick one planar skin face of a sheet-metal body (and optionally one sketch path).',
        undefined,
        'ko',
      );
      expect(sheetKo).toEqual({ commandId: 'sheet-profile', label: '시트 프로파일 생성' });

      const sheetEn = starterCommandForPrereq(
        'sheet-bead',
        'Pick one planar skin face of a sheet-metal body (and optionally one sketch path).',
        undefined,
        'en',
      );
      expect(sheetEn).toEqual({ commandId: 'sheet-profile', label: 'Create Sheet profile' });
    });

    it('hides stale active command HUD when a prerequisite notice targets another command', () => {
      expect(shouldHideActiveHudForNotice('offset-face', 'thicken')).toBe(true);
      expect(shouldHideActiveHudForNotice('thicken', 'thicken')).toBe(false);
      expect(shouldHideActiveHudForNotice(null, 'thicken')).toBe(false);
      expect(shouldHideActiveHudForNotice('offset-face', null)).toBe(false);
    });
  });

  describe('#732 Sketch trim click and drag fallback after split or H/V constraints', () => {
    it('removes a split open segment on click trim when no interior crossings remain', () => {
      const leftHalf = openSeg([0, 0], [20, 0], { h: [0], v: [] });
      const rightHalf = openSeg([20, 0], [40, 0], { h: [0], v: [] });
      const vertical = openSeg([20, -15], [20, 15], { h: [], v: [0] });

      const result = trimClickFallback([leftHalf, rightHalf, vertical], [30, 0], 2);
      expect(result).not.toBeNull();
      expect(result!.shapes).toHaveLength(2);
      expect(result!.shapes).toContain(leftHalf);
      expect(result!.shapes).toContain(vertical);
      expect(result!.shapes).not.toContain(rightHalf);
    });

    it('trims an overhanging tail of an H/V-constrained line at a single intersection on click', () => {
      const horiz = openSeg([0, 0], [40, 0], { h: [0], v: [] });
      const vert = openSeg([20, -15], [20, 15], { h: [], v: [0] });

      const result = trimClickFallback([horiz, vert], [32, 0], 2);
      expect(result).not.toBeNull();
      expect(result!.shapes).toHaveLength(2);
      const remaining = result!.shapes[0];
      expect(remaining.kind).toBe('polygon');
      if (remaining.kind === 'polygon') {
        expect(remaining.points).toEqual([[0, 0], [20, 0]]);
        expect(remaining.hv).toEqual({ h: [0], v: [] });
      }
    });

    it('removes a split H/V-constrained segment via drag trim fallback', () => {
      const leftHalf = openSeg([0, 0], [20, 0], { h: [0], v: [] });
      const rightHalf = openSeg([20, 0], [40, 0], { h: [0], v: [] });
      const vertical = openSeg([20, -15], [20, 15], { h: [], v: [0] });

      const plan = planDragTrimFallback(
        [leftHalf, rightHalf, vertical],
        [[30, -5], [30, 5]],
      );
      expect(plan).not.toBeNull();
      expect(plan!.intervals).toEqual([[[20, 0], [40, 0]]]);
      expect(plan!.shapes).toHaveLength(2);
      expect(plan!.shapes).toContain(leftHalf);
      expect(plan!.shapes).toContain(vertical);
    });

    it('trims a single-intersection overhang of an H/V line via drag trim fallback', () => {
      const horiz = openSeg([0, 0], [40, 0], { h: [0], v: [] });
      const vert = openSeg([20, -15], [20, 15], { h: [], v: [0] });

      const plan = planDragTrimFallback([horiz, vert], [[30, -5], [30, 5]]);
      expect(plan).not.toBeNull();
      expect(plan!.intervals).toEqual([[[20, 0], [40, 0]]]);
      expect(plan!.shapes).toHaveLength(2);
      const kept = plan!.shapes[0];
      expect(kept.kind).toBe('polygon');
      if (kept.kind === 'polygon') {
        expect(kept.points).toEqual([[0, 0], [20, 0]]);
        expect(kept.hv).toEqual({ h: [0], v: [] });
      }
    });

    it('still refuses hard-constrained (length/rule) lines in drag trim fallback', () => {
      const locked = {
        ...openSeg([0, 0], [40, 0], { h: [0], v: [] }),
        lengths: { 0: 40 },
      };
      const vert = openSeg([20, -15], [20, 15]);
      const plan = planDragTrimFallback([locked, vert], [[30, -5], [30, 5]]);
      expect(plan).toBeNull();
    });
  });
});
