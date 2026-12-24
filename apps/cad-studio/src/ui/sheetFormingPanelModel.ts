import {
  SHEET_FORMING_MATERIALS,
  analyzeDeepDrawingCup,
  analyzeSheetBendSpringback,
  type DeepDrawingCupResult,
  type SheetBendSpringbackResult,
  type SheetFormingMaterialId,
} from '@barocss/cad-cae/manufacturing';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';

export interface SheetFormingMaterialOption {
  readonly id: SheetFormingMaterialId;
  readonly label: string;
}

export const SHEET_FORMING_MATERIAL_OPTIONS: readonly SheetFormingMaterialOption[] = [
  { id: 'dc04-mild-steel', label: 'DC04 Mild Steel (185 MPa Yld)' },
  { id: 'ss304-stainless', label: 'AISI 304 Stainless (260 MPa Yld)' },
  { id: 'al5052-o', label: 'Al 5052-O Forming (90 MPa Yld)' },
  { id: 'al6061-t6', label: 'Al 6061-T6 Structural (276 MPa Yld)' },
  { id: 'c260-brass', label: 'C260 Brass (110 MPa Yld)' },
  { id: 'ti6al4v-annealed', label: 'Ti-6Al-4V Grade 5 (880 MPa Yld)' },
] as const;

export interface SheetSpringbackInput {
  readonly material: SheetFormingMaterialId;
  readonly thicknessMM: number;
  readonly insideRadiusMM: number;
  readonly targetBendAngleDeg: number;
  readonly bendLengthMM: number;
  readonly vDieFactor: number;
}

export interface SheetDeepDrawInput {
  readonly material: SheetFormingMaterialId;
  readonly cupDiameterMM: number;
  readonly cupHeightMM: number;
  readonly thicknessMM: number;
  readonly bottomCornerRadiusMM: number;
  readonly flangeDiameterMM: number;
}

export function runSheetSpringbackCalculation(
  input: SheetSpringbackInput,
): SheetBendSpringbackResult {
  const t = Math.max(0.2, input.thicknessMM);
  const vDieOpeningMM = Math.max(4 * t, Math.max(4, input.vDieFactor) * t);
  return analyzeSheetBendSpringback({
    material: input.material,
    thicknessMM: t,
    insideRadiusMM: Math.max(0.1, input.insideRadiusMM),
    targetBendAngleDeg: Math.min(180, Math.max(5, input.targetBendAngleDeg)),
    bendLengthMM: Math.max(5, input.bendLengthMM),
    vDieOpeningMM,
  });
}

export function runSheetDeepDrawCalculation(input: SheetDeepDrawInput): DeepDrawingCupResult {
  const d = Math.max(8, input.cupDiameterMM);
  const h = Math.max(4, input.cupHeightMM);
  const t = Math.max(0.2, input.thicknessMM);
  const maxRc = Math.min(0.45 * d, h * 0.9);
  const rc = Math.min(maxRc, Math.max(0.5, input.bottomCornerRadiusMM));
  const df = Math.max(d, input.flangeDiameterMM);
  return analyzeDeepDrawingCup({
    material: input.material,
    cupDiameterMM: d,
    cupHeightMM: h,
    thicknessMM: t,
    bottomCornerRadiusMM: rc,
    flangeDiameterMM: df,
  });
}

export interface SheetFormingValidationError {
  readonly key: string;
  readonly vars?: Readonly<Record<string, string | number>>;
}

export interface SheetSpringbackValidatedOutcome {
  readonly ok: boolean;
  readonly errors: readonly SheetFormingValidationError[];
  readonly result: SheetBendSpringbackResult | null;
}

export interface SheetDeepDrawValidatedOutcome {
  readonly ok: boolean;
  readonly errors: readonly SheetFormingValidationError[];
  readonly result: DeepDrawingCupResult | null;
}

export interface ActiveSheetMetalSyncParams {
  readonly widthMM: number;
  readonly heightMM: number;
  readonly thicknessMM: number;
  readonly bendRadiusMM: number;
  readonly kFactor: number;
  readonly sourceName: string;
}

/** Validates physical & geometric feasibility of bend springback inputs (#1449). */
export function validateSpringbackInput(
  input: SheetSpringbackInput,
): readonly SheetFormingValidationError[] {
  const errors: SheetFormingValidationError[] = [];
  if (!Number.isFinite(input.thicknessMM) || input.thicknessMM <= 0) {
    errors.push({ key: 'sheetLab.springback.errInvalidThick' });
  }
  if (!Number.isFinite(input.insideRadiusMM) || input.insideRadiusMM <= 0) {
    errors.push({ key: 'sheetLab.springback.errInvalidRadius' });
  }
  if (!Number.isFinite(input.targetBendAngleDeg) || input.targetBendAngleDeg <= 0 || input.targetBendAngleDeg >= 180) {
    errors.push({ key: 'sheetLab.springback.errAngleRange' });
  }
  if (!Number.isFinite(input.bendLengthMM) || input.bendLengthMM <= 0) {
    errors.push({ key: 'sheetLab.springback.errInvalidLength' });
  }
  if (!Number.isFinite(input.vDieFactor) || input.vDieFactor < 4) {
    errors.push({ key: 'sheetLab.springback.errInvalidVDie' });
  }
  return errors;
}

/** Validates physical & geometric feasibility of deep-drawing cup inputs (#1449). */
export function validateDeepDrawInput(
  input: SheetDeepDrawInput,
): readonly SheetFormingValidationError[] {
  const errors: SheetFormingValidationError[] = [];
  if (!Number.isFinite(input.cupDiameterMM) || input.cupDiameterMM <= 0) {
    errors.push({ key: 'sheetLab.deepDraw.errInvalidDia' });
  }
  if (!Number.isFinite(input.cupHeightMM) || input.cupHeightMM <= 0) {
    errors.push({ key: 'sheetLab.deepDraw.errInvalidHeight' });
  }
  if (!Number.isFinite(input.thicknessMM) || input.thicknessMM <= 0) {
    errors.push({ key: 'sheetLab.deepDraw.errInvalidThick' });
  }
  if (!Number.isFinite(input.bottomCornerRadiusMM) || input.bottomCornerRadiusMM < 0) {
    errors.push({ key: 'sheetLab.deepDraw.errInvalidCornerR' });
  }
  if (
    Number.isFinite(input.cupDiameterMM) &&
    input.cupDiameterMM > 0 &&
    Number.isFinite(input.bottomCornerRadiusMM) &&
    input.bottomCornerRadiusMM >= input.cupDiameterMM / 2
  ) {
    errors.push({
      key: 'sheetLab.deepDraw.errCornerExceedsRadius',
      vars: {
        rc: Number(input.bottomCornerRadiusMM.toFixed(2)),
        halfD: Number((input.cupDiameterMM / 2).toFixed(2)),
      },
    });
  }
  if (
    Number.isFinite(input.cupDiameterMM) &&
    input.cupDiameterMM > 0 &&
    Number.isFinite(input.flangeDiameterMM) &&
    input.flangeDiameterMM < input.cupDiameterMM
  ) {
    errors.push({
      key: 'sheetLab.deepDraw.errFlangeBelowCup',
      vars: {
        df: Number(input.flangeDiameterMM.toFixed(2)),
        d: Number(input.cupDiameterMM.toFixed(2)),
      },
    });
  }
  return errors;
}

/** Evaluates springback with strict geometric bounds & 180° overbend die-interference guard (#1449). */
export function evaluateSpringbackValidated(
  input: SheetSpringbackInput,
): SheetSpringbackValidatedOutcome {
  const inputErrors = validateSpringbackInput(input);
  if (inputErrors.length > 0) {
    return { ok: false, errors: inputErrors, result: null };
  }
  const result = analyzeSheetBendSpringback({
    material: input.material,
    thicknessMM: input.thicknessMM,
    insideRadiusMM: input.insideRadiusMM,
    targetBendAngleDeg: input.targetBendAngleDeg,
    bendLengthMM: input.bendLengthMM,
    vDieOpeningMM: input.vDieFactor * input.thicknessMM,
  });
  if (result.requiredOverbendAngleDeg >= 180) {
    return {
      ok: false,
      errors: [
        {
          key: 'sheetLab.springback.errOverbendInterference',
          vars: { angle: result.requiredOverbendAngleDeg.toFixed(2) },
        },
      ],
      result,
    };
  }
  return { ok: true, errors: [], result };
}

/** Evaluates deep drawing with strict geometric feasibility checks (#1449). */
export function evaluateDeepDrawValidated(
  input: SheetDeepDrawInput,
): SheetDeepDrawValidatedOutcome {
  const inputErrors = validateDeepDrawInput(input);
  if (inputErrors.length > 0) {
    return { ok: false, errors: inputErrors, result: null };
  }
  const result = analyzeDeepDrawingCup({
    material: input.material,
    cupDiameterMM: input.cupDiameterMM,
    cupHeightMM: input.cupHeightMM,
    thicknessMM: input.thicknessMM,
    bottomCornerRadiusMM: input.bottomCornerRadiusMM,
    flangeDiameterMM: input.flangeDiameterMM,
  });
  return { ok: true, errors: [], result };
}

/**
 * Extracts flat-pattern bounding dimensions (W × H), thickness t, bend radius R,
 * and K-factor from the active StudioDoc when a sheet-metal body exists (#1449).
 */
export function extractActiveSheetMetalParams(
  doc: StudioDoc,
): ActiveSheetMetalSyncParams | null {
  try {
    const ev = evaluateDoc(doc, 1, 8, false);
    if (ev.ok && ev.bodies.length > 0) {
      const sheetBody = ev.bodies.find((b) => Boolean(b.sheet));
      if (sheetBody?.sheet) {
        const bMin = sheetBody.mesh.bounds.min;
        const bMax = sheetBody.mesh.bounds.max;
        const spans = [
          Math.abs(bMax[0] - bMin[0]),
          Math.abs(bMax[1] - bMin[1]),
          Math.abs(bMax[2] - bMin[2]),
        ].sort((a, b) => b - a);
        const widthMM = Number(Math.max(10, spans[0] ?? 100).toFixed(1));
        const heightMM = Number(Math.max(10, spans[1] ?? 60).toFixed(1));
        const thicknessMM = Number(
          Math.max(0.2, sheetBody.sheet.thickness ?? 1.5).toFixed(2),
        );
        const bendRadiusMM = Number(
          Math.max(0.2, sheetBody.sheet.bendRadius ?? thicknessMM).toFixed(2),
        );
        const kFactor = Number(
          Math.min(1, Math.max(0.05, sheetBody.sheet.kFactor ?? 0.4)).toFixed(3),
        );
        return {
          widthMM,
          heightMM,
          thicknessMM,
          bendRadiusMM,
          kFactor,
          sourceName: sheetBody.key || 'Sheet Metal',
        };
      }
    }
  } catch {
    // Fall back to direct node inspection if evaluation fails.
  }

  for (const node of doc.nodes) {
    const rec = node as unknown as Record<string, unknown>;
    const kind = typeof rec.kind === 'string' ? rec.kind : '';
    if (
      kind.startsWith('sheet') ||
      kind === 'convert-to-sheet' ||
      typeof rec.kFactor === 'number'
    ) {
      const thicknessMM =
        typeof rec.thickness === 'number' && rec.thickness > 0
          ? rec.thickness
          : typeof rec.sheetThickness === 'number' && rec.sheetThickness > 0
            ? rec.sheetThickness
            : 1.5;
      const bendRadiusMM =
        typeof rec.bendRadius === 'number' && rec.bendRadius > 0
          ? rec.bendRadius
          : thicknessMM;
      const kFactor =
        typeof rec.kFactor === 'number' && rec.kFactor > 0 && rec.kFactor <= 1
          ? rec.kFactor
          : 0.4;
      return {
        widthMM: 120,
        heightMM: 80,
        thicknessMM: Number(thicknessMM.toFixed(2)),
        bendRadiusMM: Number(bendRadiusMM.toFixed(2)),
        kFactor: Number(kFactor.toFixed(3)),
        sourceName: typeof rec.name === 'string' && rec.name ? rec.name : kind,
      };
    }
  }
  return null;
}

export function getSheetFormingMaterialMeta(id: SheetFormingMaterialId) {
  return SHEET_FORMING_MATERIALS[id];
}
