import type { CamToolLibraryEntry } from '@barocss/cad-cae/cam';
import type { StockRow, StudioDoc } from '@barocss/cad-model/doc';
import {
  createDefaultCamOperations,
  type CamOperationConfig,
} from '../ui/camOperationsModel';
import type { CamOpPresetId } from '../ui/camToolpath25dPanelModel';
import type { ManufactureCostQuoteState } from '../ui/ManufactureCostDfmPanel';

export interface DocCam25dConfig {
  readonly presetId: CamOpPresetId;
  readonly toolDiaMM: number;
  readonly spindleRpm: number;
  readonly feedMMPerMin: number;
  readonly stepdownMM: number;
  readonly stepoverPct: number;
  readonly dialect: 'grbl' | 'fanuc';
}

/**
 * Extended machining payload stored inside `StudioDoc.machining` so every CAM operation edit
 * (tool switch, add/delete/toggle/reorder, depth/stepover/stepdown), 2.5D CAM parameter edit,
 * manufacturing cost quote edit, and custom tool library edit participates in the document's
 * native Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`) stack (#1422, #1423, #1999).
 */
export interface StudioDocMachiningExt {
  readonly version: 1;
  readonly stock?: StockRow[];
  readonly allowance?: number;
  readonly operations?: readonly CamOperationConfig[];
  readonly customTools?: readonly CamToolLibraryEntry[];
  readonly cam25d?: DocCam25dConfig;
  readonly costQuote?: ManufactureCostQuoteState;
}

function readMachiningExt(doc: StudioDoc): StudioDocMachiningExt | undefined {
  return doc.machining as StudioDocMachiningExt | undefined;
}

export function readDocCamOperations(doc: StudioDoc): CamOperationConfig[] {
  const stored = readMachiningExt(doc)?.operations;
  if (Array.isArray(stored)) {
    return stored.map((op) => ({ ...op }));
  }
  return createDefaultCamOperations();
}

export function readDocCamCustomTools(doc: StudioDoc): readonly CamToolLibraryEntry[] {
  const stored = readMachiningExt(doc)?.customTools;
  if (Array.isArray(stored)) {
    return stored;
  }
  return [];
}

export function readDocCam25d(doc: StudioDoc): DocCam25dConfig | null {
  const stored = readMachiningExt(doc)?.cam25d;
  if (!stored || typeof stored !== 'object') return null;
  return { ...stored };
}

export function readDocCostQuote(doc: StudioDoc): ManufactureCostQuoteState | null {
  const stored = readMachiningExt(doc)?.costQuote;
  if (!stored || typeof stored !== 'object') return null;
  return { ...stored };
}

export function readDocStockHeightMm(doc: StudioDoc): number | null {
  const rows = doc.machining?.stock;
  if (!Array.isArray(rows)) return null;
  const block = rows.find((r): r is Extract<StockRow, { kind: 'block' }> => r.kind === 'block');
  if (!block || !Number.isFinite(block.size[2]) || block.size[2] <= 0) return null;
  return block.size[2];
}

export function withDocCamSetup(
  doc: StudioDoc,
  patch: {
    readonly operations?: readonly CamOperationConfig[];
    readonly customTools?: readonly CamToolLibraryEntry[];
    readonly cam25d?: DocCam25dConfig;
    readonly costQuote?: ManufactureCostQuoteState;
  },
): StudioDoc {
  const prev = readMachiningExt(doc);
  const nextMachining: StudioDocMachiningExt = {
    version: 1,
    ...(prev?.stock !== undefined ? { stock: prev.stock } : {}),
    ...(prev?.allowance !== undefined ? { allowance: prev.allowance } : {}),
    ...(patch.operations !== undefined
      ? { operations: patch.operations.map((op) => ({ ...op })) }
      : prev?.operations !== undefined
        ? { operations: prev.operations }
        : {}),
    ...(patch.customTools !== undefined
      ? { customTools: [...patch.customTools] }
      : prev?.customTools !== undefined
        ? { customTools: prev.customTools }
        : {}),
    ...(patch.cam25d !== undefined
      ? { cam25d: { ...patch.cam25d } }
      : prev?.cam25d !== undefined
        ? { cam25d: prev.cam25d }
        : {}),
    ...(patch.costQuote !== undefined
      ? { costQuote: { ...patch.costQuote } }
      : prev?.costQuote !== undefined
        ? { costQuote: prev.costQuote }
        : {}),
  };
  return {
    ...doc,
    machining: nextMachining as StudioDoc['machining'],
  };
}

export function withDocCamStock(
  doc: StudioDoc,
  patch: { readonly stock: StockRow[]; readonly allowance: number } | null,
): StudioDoc {
  const prev = readMachiningExt(doc);
  if (patch === null) {
    const hasSetup = Boolean(prev?.operations?.length || prev?.customTools?.length || prev?.cam25d || prev?.costQuote);
    if (!hasSetup) {
      const next = { ...doc };
      delete next.machining;
      return next;
    }
    const nextMachining: StudioDocMachiningExt = {
      version: 1,
      ...(prev?.operations !== undefined ? { operations: prev.operations } : {}),
      ...(prev?.customTools !== undefined ? { customTools: prev.customTools } : {}),
      ...(prev?.cam25d !== undefined ? { cam25d: prev.cam25d } : {}),
      ...(prev?.costQuote !== undefined ? { costQuote: prev.costQuote } : {}),
    };
    return {
      ...doc,
      machining: nextMachining as StudioDoc['machining'],
    };
  }
  const nextMachining: StudioDocMachiningExt = {
    version: 1,
    allowance: patch.allowance,
    stock: patch.stock,
    ...(prev?.operations !== undefined ? { operations: prev.operations } : {}),
    ...(prev?.customTools !== undefined ? { customTools: prev.customTools } : {}),
    ...(prev?.cam25d !== undefined ? { cam25d: prev.cam25d } : {}),
    ...(prev?.costQuote !== undefined ? { costQuote: prev.costQuote } : {}),
  };
  return {
    ...doc,
    machining: nextMachining as StudioDoc['machining'],
  };
}
