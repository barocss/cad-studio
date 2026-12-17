export type SheetPlatePreflightResult =
  | { ok: true }
  | {
      ok: false;
      code: 'SINGLE_REGION_REQUIRED' | 'NO_CLOSED_REGION';
      messageKey: 'sheetMetal.plate.singleRegionRequired' | 'sheetMetal.plate.noClosedRegion';
    };

export const SHEET_PLATE_I18N: Record<'en' | 'ko', Record<string, string>> = {
  en: {
    'sheetMetal.plate.singleRegionRequired':
      'Select a sketch with a single closed region to create a sheet plate.',
    'sheetMetal.plate.noClosedRegion':
      'Close the sketch profile before creating a sheet plate.',
  },
  ko: {
    'sheetMetal.plate.singleRegionRequired':
      '시트 플레이트를 만들려면 닫힌 영역이 1개인 스케치를 선택하세요.',
    'sheetMetal.plate.noClosedRegion':
      '시트 플레이트를 만들기 전에 스케치 프로파일을 닫아 주세요.',
  },
};

export function validateSheetPlateRegionCount(
  closedRegionCount: number,
): SheetPlatePreflightResult {
  if (!Number.isFinite(closedRegionCount) || closedRegionCount <= 0) {
    return {
      ok: false,
      code: 'NO_CLOSED_REGION',
      messageKey: 'sheetMetal.plate.noClosedRegion',
    };
  }
  if (closedRegionCount > 1) {
    return {
      ok: false,
      code: 'SINGLE_REGION_REQUIRED',
      messageKey: 'sheetMetal.plate.singleRegionRequired',
    };
  }
  return { ok: true };
}
