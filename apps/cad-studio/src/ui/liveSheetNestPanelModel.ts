import {
  exportNestedSheetDxf,
  exportNestedSheetSvg,
  nestSheetParts2D,
  recommendedCornerReliefSize,
  type CornerReliefStyle,
  type NestPart2D,
  type NestResult2D,
} from '@barocss/cad-sheet';

export type SheetStockPresetId = 'compact-600x400' | 'medium-1200x600' | 'full-2440x1220';

export interface SheetStockPresetMeta {
  readonly id: SheetStockPresetId;
  readonly label: string;
  readonly widthMM: number;
  readonly heightMM: number;
}

export const SHEET_STOCK_PRESETS: readonly SheetStockPresetMeta[] = [
  { id: 'compact-600x400', label: '600 × 400 mm (Lab Blank)', widthMM: 600, heightMM: 400 },
  { id: 'medium-1200x600', label: '1200 × 600 mm (Half Sheet)', widthMM: 1200, heightMM: 600 },
  { id: 'full-2440x1220', label: '2440 × 1220 mm (4×8 ft)', widthMM: 2440, heightMM: 1220 },
];

export const CORNER_RELIEF_STYLE_OPTIONS: readonly {
  readonly value: CornerReliefStyle;
  readonly label: string;
}[] = [
  { value: 'round', label: 'Round (Drilled)' },
  { value: 'obround', label: 'Obround (Slot)' },
  { value: 'square', label: 'Square (Laser)' },
  { value: 'tear', label: 'Tear Relief' },
];

export interface LiveSheetNestInput {
  readonly stockId: SheetStockPresetId;
  readonly sheetWidthMM?: number;
  readonly sheetHeightMM?: number;
  readonly partWidthMM?: number;
  readonly partHeightMM?: number;
  readonly batchMultiplier: number;
  readonly kerfMM: number;
  readonly partGapMM: number;
  readonly grainLocked: boolean;
  readonly reliefStyle: CornerReliefStyle;
  readonly thicknessMM: number;
  readonly bendRadiusMM: number;
}

export const LIVE_SHEET_NEST_DEFAULTS: LiveSheetNestInput = {
  stockId: 'compact-600x400',
  batchMultiplier: 2,
  kerfMM: 0.2,
  partGapMM: 4.0,
  grainLocked: false,
  reliefStyle: 'round',
  thicknessMM: 2.0,
  bendRadiusMM: 2.5,
};

const BASE_NEST_KIT: readonly Omit<NestPart2D, 'quantity' | 'grainLocked'>[] = [
  {
    id: 'CHASSIS_L',
    outer: [
      [0, 0],
      [180, 0],
      [180, 70],
      [95, 70],
      [95, 130],
      [0, 130],
    ],
    holes: [
      [
        [20, 20],
        [60, 20],
        [60, 48],
        [20, 48],
      ],
    ],
  },
  {
    id: 'FACEPLATE',
    outer: [
      [0, 0],
      [140, 0],
      [140, 82],
      [0, 82],
    ],
    holes: [
      [
        [24, 24],
        [52, 24],
        [52, 58],
        [24, 58],
      ],
      [
        [88, 24],
        [116, 24],
        [116, 58],
        [88, 58],
      ],
    ],
  },
  {
    id: 'GUSSET_RIB',
    outer: [
      [0, 0],
      [92, 0],
      [92, 54],
      [34, 54],
      [0, 24],
    ],
  },
];

export interface LiveSheetNestEvalResult {
  readonly valid: boolean;
  readonly error: string | null;
  readonly stockLabel: string;
  readonly nestResult: NestResult2D | null;
  readonly utilizationPct: number;
  readonly scrapPct: number;
  readonly placedCount: number;
  readonly sheetCount: number;
  readonly totalCutLengthM: number;
  readonly totalPierces: number;
  readonly reliefMinSizeMM: number;
  readonly sheetSvg: string;
  readonly sheetDxf: string;
}

export function getSheetStockPreset(id: SheetStockPresetId): SheetStockPresetMeta {
  return (
    SHEET_STOCK_PRESETS.find((p) => p.id === id) ?? SHEET_STOCK_PRESETS[0]
  );
}

export function evaluateLiveSheetNest(
  input: LiveSheetNestInput,
): LiveSheetNestEvalResult {
  const stock = getSheetStockPreset(input.stockId);
  const sheetWidthMM =
    typeof input.sheetWidthMM === 'number' && Number.isFinite(input.sheetWidthMM) && input.sheetWidthMM >= 50
      ? input.sheetWidthMM
      : stock.widthMM;
  const sheetHeightMM =
    typeof input.sheetHeightMM === 'number' && Number.isFinite(input.sheetHeightMM) && input.sheetHeightMM >= 50
      ? input.sheetHeightMM
      : stock.heightMM;
  const mult = Math.max(1, Math.min(8, Math.round(input.batchMultiplier)));
  const kerf = Math.max(0.05, Math.min(2, input.kerfMM));
  const gap = Math.max(1, Math.min(20, input.partGapMM));
  const t = Math.max(0.5, input.thicknessMM);
  const r = Math.max(0.5, input.bendRadiusMM);

  try {
    const hasCustomPart =
      typeof input.partWidthMM === 'number' &&
      Number.isFinite(input.partWidthMM) &&
      input.partWidthMM > 0 &&
      typeof input.partHeightMM === 'number' &&
      Number.isFinite(input.partHeightMM) &&
      input.partHeightMM > 0;

    const parts: NestPart2D[] = hasCustomPart
      ? [
          {
            id: 'ACTIVE_PART',
            outer: [
              [0, 0],
              [input.partWidthMM!, 0],
              [input.partWidthMM!, input.partHeightMM!],
              [0, input.partHeightMM!],
            ],
            quantity: mult,
            grainLocked: input.grainLocked,
          },
          ...BASE_NEST_KIT.map((p, idx) => ({
            ...p,
            quantity: idx === 2 ? mult : Math.max(1, Math.floor(mult / 2)),
            grainLocked: input.grainLocked,
          })),
        ]
      : BASE_NEST_KIT.map((p, idx) => ({
          ...p,
          quantity: idx === 2 ? mult * 2 : mult,
          grainLocked: input.grainLocked,
        }));

    const nestResult = nestSheetParts2D(parts, {
      widthMM: sheetWidthMM,
      heightMM: sheetHeightMM,
      marginMM: 8,
      partGapMM: gap,
      kerfMM: kerf,
      maxSheets: 8,
    });

    const firstSheet = nestResult.sheets[0];
    const sheetSvg = firstSheet ? exportNestedSheetSvg(firstSheet) : '';
    const sheetDxf = firstSheet ? exportNestedSheetDxf(firstSheet) : '';
    const reliefMinSizeMM = recommendedCornerReliefSize(t, r);
    const utilizationPct = nestResult.overallUtilization * 100;

    return {
      valid: true,
      error: null,
      stockLabel: stock.label,
      nestResult,
      utilizationPct,
      scrapPct: Math.max(0, 100 - utilizationPct),
      placedCount: nestResult.totalPlaced,
      sheetCount: nestResult.sheets.length,
      totalCutLengthM: nestResult.totalCutLengthMM / 1000,
      totalPierces: nestResult.totalPierces,
      reliefMinSizeMM,
      sheetSvg,
      sheetDxf,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
      stockLabel: stock.label,
      nestResult: null,
      utilizationPct: 0,
      scrapPct: 100,
      placedCount: 0,
      sheetCount: 0,
      totalCutLengthM: 0,
      totalPierces: 0,
      reliefMinSizeMM: 0,
      sheetSvg: '',
      sheetDxf: '',
    };
  }
}
