import type { CamToolLibraryEntry } from '@barocss/cad-cae/cam';
import type { StockRow, StudioDoc } from '@barocss/cad-model/doc';
import {
  createDefaultCamOperations,
  type CamOperationConfig,
} from '../ui/camOperationsModel';

/**
 * Extended machining payload stored inside `StudioDoc.machining` so every CAM operation edit
 * (tool switch, add/delete/toggle/reorder, depth/stepover/stepdown) and custom tool library edit
 * participates in the document's native Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`) stack (#1422, #1423).
 */
export interface StudioDocMachiningExt {
  readonly version: 1;
  readonly stock?: StockRow[];
  readonly allowance?: number;
  readonly operations?: readonly CamOperationConfig[];
  readonly customTools?: readonly CamToolLibraryEntry[];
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
    const hasSetup = Boolean(prev?.operations?.length || prev?.customTools?.length);
    if (!hasSetup) {
      const next = { ...doc };
      delete next.machining;
      return next;
    }
    const nextMachining: StudioDocMachiningExt = {
      version: 1,
      ...(prev?.operations !== undefined ? { operations: prev.operations } : {}),
      ...(prev?.customTools !== undefined ? { customTools: prev.customTools } : {}),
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
  };
  return {
    ...doc,
    machining: nextMachining as StudioDoc['machining'],
  };
}
