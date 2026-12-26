import {
  BUILTIN_CAM_TOOL_ENTRIES,
  buildCamJobFromFeatures,
  createDefaultToolLibrary,
  createToolLibrary,
  generateDrillToolpath,
  generateFaceToolpath2D,
  generatePocketToolpath2D,
  generateProfileToolpath2D,
  recommendCuttingParameters,
  removeLibraryTool,
  resolveLibraryTool,
  simulateCutZMap,
  toCamToolSpec,
  upsertLibraryTool,
  type CamCutParams,
  type CamLibraryToolKind,
  type CamPipelineFeatureInput,
  type CamPipelineJob,
  type CamToolLibrary,
  type CamToolLibraryEntry,
  type CamToolSpec,
  type CamToolpath,
  type CamXY2D,
  type CamZMapSpec,
} from '@barocss/cad-cae/cam';
import {
  detectStockThroughCutViolations,
  type CamStockThroughCutViolation,
} from '../cam/camCutParamValidation';

export type CamOperationKind = 'roughing' | 'finishing' | 'pocket' | 'contour' | 'drill';

export const CAM_OPERATION_KINDS: readonly CamOperationKind[] = Object.freeze([
  'roughing',
  'pocket',
  'contour',
  'drill',
  'finishing',
]);

export interface CamOperationConfig {
  readonly id: string;
  readonly kind: CamOperationKind;
  readonly name: string;
  readonly enabled: boolean;
  readonly toolId: string;
  readonly depthMm: number;
  readonly stepoverMm: number;
  readonly stepdownMm: number;
}

export interface CamOperationsStockSpec {
  readonly widthMm: number;
  readonly lengthMm: number;
  readonly heightMm: number;
}

export interface CamOperationStockState {
  readonly stockVolumeBeforeMm3: number;
  readonly stockVolumeAfterMm3: number;
  readonly removedVolumeMm3: number;
  /** Cumulative fraction of initial stock removed after this operation in `[0, 1]`. */
  readonly removalRatio: number;
}

export interface CamOperationTimelineSegment {
  readonly opId: string;
  readonly kind: CamOperationKind;
  readonly name: string;
  readonly startFraction: number;
  readonly endFraction: number;
  readonly startMoveIndex: number;
  readonly endMoveIndex: number;
  readonly moveCount: number;
  readonly estimatedTimeS: number;
}

export interface CamOperationEvaluation extends CamOperationStockState {
  readonly op: CamOperationConfig;
  readonly tool: CamToolLibraryEntry;
  readonly toolpath: CamToolpath | null;
  readonly moveCount: number;
  readonly estimatedTimeS: number;
  readonly segment: CamOperationTimelineSegment | null;
  readonly error: string | null;
}

export interface CamOperationPipelineResult {
  readonly stock: CamOperationsStockSpec;
  readonly initialStockVolumeMm3: number;
  readonly finalStockVolumeMm3: number;
  readonly totalRemovedVolumeMm3: number;
  readonly totalRemovalRatio: number;
  readonly totalMoves: number;
  readonly totalEstimatedTimeS: number;
  readonly enabledCount: number;
  readonly operations: readonly CamOperationEvaluation[];
  readonly segments: readonly CamOperationTimelineSegment[];
  readonly pipelineJob: CamPipelineJob | null;
  readonly throughCutViolations: readonly CamStockThroughCutViolation[];
}

export interface CamCustomToolDraft {
  readonly id?: string;
  readonly name: string;
  readonly number: number;
  readonly kind: CamLibraryToolKind;
  readonly diameterMM: number;
  readonly flutes: number;
  readonly fluteLengthMM: number;
  readonly overhangMM: number;
  readonly shankDiameterMM: number;
  readonly holderOuterDiameterMM?: number;
  readonly holderLengthMM?: number;
}

export const CAM_OPERATION_TOOL_LIBRARY: CamToolLibrary = createDefaultToolLibrary('Studio CAM Beta');

export const DEFAULT_CAM_OPERATIONS_STOCK: CamOperationsStockSpec = Object.freeze({
  widthMm: 80,
  lengthMm: 48,
  heightMm: 16,
});

const DEFAULT_OP_NAMES: Readonly<Record<CamOperationKind, string>> = Object.freeze({
  roughing: 'Roughing',
  finishing: 'Finishing',
  pocket: 'Pocket',
  contour: 'Contour',
  drill: 'Drill',
});

const DEFAULT_OP_PARAMS: Readonly<Record<CamOperationKind, { depthMm: number; stepoverMm: number; stepdownMm: number }>> =
  Object.freeze({
    roughing: { depthMm: 6, stepoverMm: 3.0, stepdownMm: 2.0 },
    pocket: { depthMm: 8, stepoverMm: 2.4, stepdownMm: 2.0 },
    contour: { depthMm: 8, stepoverMm: 1.8, stepdownMm: 2.5 },
    drill: { depthMm: 10, stepoverMm: 2.5, stepdownMm: 3.0 },
    finishing: { depthMm: 6, stepoverMm: 1.2, stepdownMm: 1.5 },
  });

export function buildCamToolLibrary(
  customTools?: readonly CamToolLibraryEntry[],
): CamToolLibrary {
  let lib = createToolLibrary(BUILTIN_CAM_TOOL_ENTRIES, {
    name: 'Studio CAM Beta',
    owner: customTools && customTools.length > 0 ? 'user' : 'builtin',
  });
  if (customTools) {
    for (const entry of customTools) {
      try {
        lib = upsertLibraryTool(lib, entry);
      } catch {
        // Ignore malformed persisted tool rows
      }
    }
  }
  return lib;
}

export function getCamOperationTools(
  customTools?: readonly CamToolLibraryEntry[],
): readonly CamToolLibraryEntry[] {
  if (!customTools || customTools.length === 0) {
    return CAM_OPERATION_TOOL_LIBRARY.tools.length > 0
      ? CAM_OPERATION_TOOL_LIBRARY.tools
      : BUILTIN_CAM_TOOL_ENTRIES;
  }
  return buildCamToolLibrary(customTools).tools;
}

export function getDefaultToolIdForOpKind(
  kind: CamOperationKind,
  customTools?: readonly CamToolLibraryEntry[],
): string {
  const tools = getCamOperationTools(customTools);
  if (kind === 'drill') {
    return tools.find((t) => t.kind === 'drill')?.id ?? tools[0].id;
  }
  if (kind === 'finishing') {
    return tools.find((t) => t.kind === 'ball-nose')?.id ?? tools[0].id;
  }
  return tools.find((t) => t.kind === 'flat-endmill')?.id ?? tools[0].id;
}

export function resolveCamOperationTool(
  toolId: string,
  customTools?: readonly CamToolLibraryEntry[],
): CamToolLibraryEntry {
  const lib = customTools && customTools.length > 0 ? buildCamToolLibrary(customTools) : CAM_OPERATION_TOOL_LIBRARY;
  try {
    return resolveLibraryTool(lib, toolId);
  } catch {
    const tools = lib.tools.length > 0 ? lib.tools : BUILTIN_CAM_TOOL_ENTRIES;
    return tools.find((t) => t.id === toolId) ?? tools[0];
  }
}

export type CustomCamToolValidationCode =
  | 'number_range'
  | 'number_duplicate'
  | 'diameter_range'
  | 'flutes_range'
  | 'flute_len_range'
  | 'overhang_range'
  | 'flute_gt_overhang'
  | 'shank_range'
  | 'holder_lt_shank'
  | 'holder_len_range';

export interface CustomCamToolValidationResult {
  readonly ok: boolean;
  readonly code?: CustomCamToolValidationCode;
  readonly suggestedNumber?: number;
}

/** Returns the smallest unused CNC tool number `T1..T99` in `existingTools`. */
export function nextFreeCamToolNumber(existingTools: readonly CamToolLibraryEntry[]): number {
  const used = new Set(existingTools.map((t) => Math.round(t.number)));
  for (let n = 1; n <= 99; n++) {
    if (!used.has(n)) return n;
  }
  return 99;
}

/**
 * Validates physical cutter/holder constraints and T-number uniqueness before saving a custom CAM tool (#1727).
 */
export function validateCustomCamToolDraft(
  draft: CamCustomToolDraft,
  existingTools: readonly CamToolLibraryEntry[],
): CustomCamToolValidationResult {
  const num = Number(draft.number);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 99) {
    return { ok: false, code: 'number_range', suggestedNumber: nextFreeCamToolNumber(existingTools) };
  }
  if (existingTools.some((t) => Math.round(t.number) === num && t.id !== draft.id)) {
    return { ok: false, code: 'number_duplicate', suggestedNumber: nextFreeCamToolNumber(existingTools) };
  }
  const dia = Number(draft.diameterMM);
  if (!Number.isFinite(dia) || dia < 0.5 || dia > 50) {
    return { ok: false, code: 'diameter_range' };
  }
  const flutes = Number(draft.flutes);
  if (!Number.isFinite(flutes) || !Number.isInteger(flutes) || flutes < 1 || flutes > 8) {
    return { ok: false, code: 'flutes_range' };
  }
  const fluteLen = Number(draft.fluteLengthMM);
  if (!Number.isFinite(fluteLen) || fluteLen < 2 || fluteLen > 150) {
    return { ok: false, code: 'flute_len_range' };
  }
  const overhang = Number(draft.overhangMM);
  if (!Number.isFinite(overhang) || overhang < 6 || overhang > 220) {
    return { ok: false, code: 'overhang_range' };
  }
  if (fluteLen > overhang) {
    return { ok: false, code: 'flute_gt_overhang' };
  }
  const shankDia = Number(draft.shankDiameterMM);
  if (!Number.isFinite(shankDia) || shankDia < 1 || shankDia > 50) {
    return { ok: false, code: 'shank_range' };
  }
  if (draft.holderOuterDiameterMM !== undefined) {
    const holderDia = Number(draft.holderOuterDiameterMM);
    if (!Number.isFinite(holderDia) || holderDia < shankDia || holderDia > 120) {
      return { ok: false, code: 'holder_lt_shank' };
    }
  }
  if (draft.holderLengthMM !== undefined) {
    const holderLen = Number(draft.holderLengthMM);
    if (!Number.isFinite(holderLen) || holderLen < 10 || holderLen > 200) {
      return { ok: false, code: 'holder_len_range' };
    }
  }
  return { ok: true };
}

export function createCustomCamToolEntry(
  draft: CamCustomToolDraft,
  existingTools: readonly CamToolLibraryEntry[],
): CamToolLibraryEntry {
  const diameterMM = clampPositive(draft.diameterMM, 0.5, 50, 6);
  const flutes = Math.max(1, Math.min(8, Math.round(Number.isFinite(draft.flutes) ? draft.flutes : 3)));
  const fluteLengthMM = clampPositive(draft.fluteLengthMM, 2, 150, Math.max(12, diameterMM * 3));
  const overhangMM = clampPositive(draft.overhangMM, fluteLengthMM, 220, fluteLengthMM + 12);
  const shankDiameterMM = clampPositive(draft.shankDiameterMM, 1, 50, diameterMM);
  const requestedNum = Number.isFinite(draft.number) && draft.number >= 1 ? Math.round(draft.number) : nextFreeCamToolNumber(existingTools);
  const number = existingTools.some((t) => Math.round(t.number) === requestedNum && t.id !== draft.id)
    ? nextFreeCamToolNumber(existingTools)
    : Math.max(1, Math.min(99, requestedNum));
  const id =
    draft.id && draft.id.trim().length > 0
      ? draft.id.trim()
      : `custom-t${number}-${Date.now().toString(36)}`;
  const name =
    draft.name.trim().length > 0
      ? draft.name.trim()
      : `Ø${diameterMM} ${draft.kind}`;
  const hasHolder =
    draft.holderOuterDiameterMM !== undefined &&
    Number.isFinite(draft.holderOuterDiameterMM) &&
    draft.holderOuterDiameterMM >= shankDiameterMM;
  const holder = hasHolder
    ? {
        diameterMM: clampPositive(draft.holderOuterDiameterMM!, shankDiameterMM, 120, Math.max(24, shankDiameterMM * 3)),
        lengthMM: clampPositive(draft.holderLengthMM ?? 40, 10, 200, 40),
        fluteLengthMM: overhangMM,
      }
    : undefined;

  return {
    id,
    name,
    number,
    kind: draft.kind,
    diameterMM,
    ...(draft.kind === 'bull-nose' ? { cornerRadiusMM: +(diameterMM * 0.2).toFixed(2) } : {}),
    flutes,
    fluteLengthMM,
    shankDiameterMM,
    overhangMM,
    substrate: 'carbide',
    ...(holder ? { holder } : {}),
  };
}

export function upsertCustomCamTool(
  customTools: readonly CamToolLibraryEntry[],
  entry: CamToolLibraryEntry,
): CamToolLibraryEntry[] {
  const lib = upsertLibraryTool(buildCamToolLibrary(customTools), entry);
  const builtinIds = new Set(BUILTIN_CAM_TOOL_ENTRIES.map((t) => t.id));
  return lib.tools.filter((t) => !builtinIds.has(t.id) || t.id === entry.id);
}

export function removeCustomCamTool(
  customTools: readonly CamToolLibraryEntry[],
  toolId: string,
): CamToolLibraryEntry[] {
  const builtinIds = new Set(BUILTIN_CAM_TOOL_ENTRIES.map((t) => t.id));
  if (builtinIds.has(toolId)) return [...customTools];
  try {
    const lib = removeLibraryTool(buildCamToolLibrary(customTools), toolId);
    return lib.tools.filter((t) => !builtinIds.has(t.id));
  } catch {
    return customTools.filter((t) => t.id !== toolId);
  }
}

/**
 * Checks whether an operation's name is an auto-generated default (e.g. "Roughing", "Pocket 2")
 * so the UI can display localized short names ("황삭", "포켓 2") while preserving custom user renames (#1424).
 */
export function parseDefaultCamOperationName(
  op: Pick<CamOperationConfig, 'kind' | 'name'>,
): { readonly isDefault: boolean; readonly suffix: string } {
  const base = DEFAULT_OP_NAMES[op.kind];
  if (op.name === base) return { isDefault: true, suffix: '' };
  const m = new RegExp(`^${base}\\s+(\\d+)$`).exec(op.name);
  if (m) return { isDefault: true, suffix: ` ${m[1]}` };
  return { isDefault: false, suffix: '' };
}

export function createDefaultCamOperations(): CamOperationConfig[] {
  return [
    {
      id: 'op-1',
      kind: 'roughing',
      name: DEFAULT_OP_NAMES.roughing,
      enabled: true,
      toolId: getDefaultToolIdForOpKind('roughing'),
      ...DEFAULT_OP_PARAMS.roughing,
    },
    {
      id: 'op-2',
      kind: 'drill',
      name: DEFAULT_OP_NAMES.drill,
      enabled: true,
      toolId: getDefaultToolIdForOpKind('drill'),
      ...DEFAULT_OP_PARAMS.drill,
    },
    {
      id: 'op-3',
      kind: 'finishing',
      name: DEFAULT_OP_NAMES.finishing,
      enabled: true,
      toolId: getDefaultToolIdForOpKind('finishing'),
      ...DEFAULT_OP_PARAMS.finishing,
    },
  ];
}

function nextOperationId(ops: readonly CamOperationConfig[]): string {
  let maxNum = ops.length;
  for (const op of ops) {
    const m = /^op-(\d+)$/.exec(op.id);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `op-${maxNum + 1}`;
}

function clampPositive(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function addCamOperation(
  ops: readonly CamOperationConfig[],
  kind: CamOperationKind,
  name?: string,
): CamOperationConfig[] {
  const defaults = DEFAULT_OP_PARAMS[kind];
  const sameKindCount = ops.filter((o) => o.kind === kind).length;
  const resolvedName =
    name && name.trim().length > 0
      ? name.trim()
      : sameKindCount === 0
        ? DEFAULT_OP_NAMES[kind]
        : `${DEFAULT_OP_NAMES[kind]} ${sameKindCount + 1}`;
  const created: CamOperationConfig = {
    id: nextOperationId(ops),
    kind,
    name: resolvedName,
    enabled: true,
    toolId: getDefaultToolIdForOpKind(kind),
    depthMm: defaults.depthMm,
    stepoverMm: defaults.stepoverMm,
    stepdownMm: defaults.stepdownMm,
  };
  return [...ops, created];
}

export function removeCamOperation(
  ops: readonly CamOperationConfig[],
  id: string,
): CamOperationConfig[] {
  return ops.filter((op) => op.id !== id);
}

export function toggleCamOperation(
  ops: readonly CamOperationConfig[],
  id: string,
): CamOperationConfig[] {
  return ops.map((op) => (op.id === id ? { ...op, enabled: !op.enabled } : op));
}

export function moveCamOperation(
  ops: readonly CamOperationConfig[],
  id: string,
  direction: 'up' | 'down',
): CamOperationConfig[] {
  const idx = ops.findIndex((op) => op.id === id);
  if (idx < 0) return [...ops];
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= ops.length) return [...ops];
  const next = [...ops];
  const [item] = next.splice(idx, 1);
  next.splice(targetIdx, 0, item);
  return next;
}

export function updateCamOperation(
  ops: readonly CamOperationConfig[],
  id: string,
  patch: Partial<Omit<CamOperationConfig, 'id'>>,
  customTools?: readonly CamToolLibraryEntry[],
): CamOperationConfig[] {
  return ops.map((op) => {
    if (op.id !== id) return op;
    const nextKind = patch.kind ?? op.kind;
    const nextToolId = patch.toolId !== undefined ? resolveCamOperationTool(patch.toolId, customTools).id : op.toolId;
    return {
      ...op,
      kind: nextKind,
      name: patch.name !== undefined && patch.name.trim().length > 0 ? patch.name.trim() : op.name,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : op.enabled,
      toolId: nextToolId,
      depthMm: patch.depthMm !== undefined ? clampPositive(patch.depthMm, 0.5, 200, op.depthMm) : op.depthMm,
      stepoverMm:
        patch.stepoverMm !== undefined ? clampPositive(patch.stepoverMm, 0.2, 50, op.stepoverMm) : op.stepoverMm,
      stepdownMm:
        patch.stepdownMm !== undefined ? clampPositive(patch.stepdownMm, 0.2, 50, op.stepdownMm) : op.stepdownMm,
    };
  });
}

function normalizeStockSpec(stock?: Partial<CamOperationsStockSpec>): CamOperationsStockSpec {
  return {
    widthMm: clampPositive(stock?.widthMm ?? DEFAULT_CAM_OPERATIONS_STOCK.widthMm, 12, 1000, 80),
    lengthMm: clampPositive(stock?.lengthMm ?? DEFAULT_CAM_OPERATIONS_STOCK.lengthMm, 12, 1000, 48),
    heightMm: clampPositive(stock?.heightMm ?? DEFAULT_CAM_OPERATIONS_STOCK.heightMm, 2, 500, 16),
  };
}

function buildCutParamsForOp(
  op: CamOperationConfig,
  toolEntry: CamToolLibraryEntry,
): { toolSpec: CamToolSpec; params: CamCutParams } {
  const baseToolSpec = toCamToolSpec(toolEntry);
  const effectiveToolSpec: CamToolSpec =
    op.kind === 'drill'
      ? { ...baseToolSpec, kind: 'drill' }
      : baseToolSpec.kind === 'drill' || baseToolSpec.kind === 'chamfer-mill' || baseToolSpec.kind === 'v-bit'
        ? { ...baseToolSpec, kind: 'flat-endmill', cornerRadiusMM: 0 }
        : baseToolSpec;

  const stepoverRatio = Math.max(0.15, Math.min(0.85, op.stepoverMm / Math.max(1, effectiveToolSpec.diameterMM)));
  const stepdownMM = Math.max(0.25, Math.min(op.depthMm, op.stepdownMm));

  try {
    const rec = recommendCuttingParameters({
      tool: toolEntry,
      material: 'aluminum-6061',
      axialDepthMM: stepdownMM,
      radialEngagementMM: Math.min(effectiveToolSpec.diameterMM * 0.85, op.stepoverMm),
      safeZMM: 12,
    });
    return {
      toolSpec: effectiveToolSpec,
      params: {
        ...rec.cutParams,
        safeZMM: 12,
        retractZMM: 3,
        stepdownMM,
        stepoverRatio,
        stockToLeaveMM: op.kind === 'roughing' ? 0.5 : 0,
      },
    };
  } catch {
    return {
      toolSpec: effectiveToolSpec,
      params: {
        spindleRpm: op.kind === 'drill' ? 3200 : 12000,
        feedRateMMPerMin: op.kind === 'finishing' ? 1200 : 1800,
        plungeRateMMPerMin: op.kind === 'drill' ? 280 : 450,
        safeZMM: 12,
        retractZMM: 3,
        stepdownMM,
        stepoverRatio,
        stockToLeaveMM: op.kind === 'roughing' ? 0.5 : 0,
      },
    };
  }
}

function generateOperationToolpath(
  op: CamOperationConfig,
  toolSpec: CamToolSpec,
  params: CamCutParams,
  stock: CamOperationsStockSpec,
): { toolpath: CamToolpath; feature: CamPipelineFeatureInput } {
  const w = stock.widthMm;
  const l = stock.lengthMm;
  const maxCutDepth = Math.max(0.5, Math.min(op.depthMm, stock.heightMm - 0.5));
  const dia = toolSpec.diameterMM;

  if (op.kind === 'roughing') {
    const faceDepth = Math.max(0.5, Math.min(maxCutDepth, Math.max(1.5, maxCutDepth * 0.5)));
    const toolpath = generateFaceToolpath2D(toolSpec, params, {
      bounds: [0, 0, w, l],
      topZMM: 0,
      bottomZMM: -faceDepth,
      pattern: 'zigzag',
    });
    return {
      toolpath,
      feature: {
        id: op.id,
        kind: 'pocket',
        setup: 'setup-1',
        topZMM: 0,
        bottomZMM: -faceDepth,
        contour: [
          [2, 2],
          [w - 2, 2],
          [w - 2, l - 2],
          [2, l - 2],
        ],
      },
    };
  }

  if (op.kind === 'pocket') {
    const marginX = Math.min(w * 0.2, Math.max(dia * 0.9, 6));
    const marginY = Math.min(l * 0.2, Math.max(dia * 0.9, 6));
    const boundary: readonly CamXY2D[] = [
      [marginX, marginY],
      [w - marginX, marginY],
      [w - marginX, l - marginY],
      [marginX, l - marginY],
    ];
    const toolpath = generatePocketToolpath2D(toolSpec, params, {
      boundary,
      topZMM: 0,
      bottomZMM: -maxCutDepth,
      finishPerimeter: true,
    });
    return {
      toolpath,
      feature: {
        id: op.id,
        kind: 'pocket',
        setup: 'setup-1',
        topZMM: 0,
        bottomZMM: -maxCutDepth,
        contour: boundary,
      },
    };
  }

  if (op.kind === 'drill') {
    const insetX = Math.min(w * 0.2, Math.max(dia * 1.4, 8));
    const insetY = Math.min(l * 0.2, Math.max(dia * 1.4, 8));
    const holes: readonly CamXY2D[] = [
      [insetX, insetY],
      [w - insetX, insetY],
      [w - insetX, l - insetY],
      [insetX, l - insetY],
    ];
    const toolpath = generateDrillToolpath(toolSpec, params, {
      holes,
      topZMM: 0,
      bottomZMM: -maxCutDepth,
      peckDepthMM: Math.max(0.5, Math.min(maxCutDepth, op.stepdownMm)),
      optimizeOrder: true,
    });
    return {
      toolpath,
      feature: {
        id: op.id,
        kind: 'hole',
        setup: 'setup-1',
        topZMM: 0,
        bottomZMM: -maxCutDepth,
        center: holes[0],
        diameterMM: dia,
      },
    };
  }

  // 'contour' or 'finishing'
  const inset = op.kind === 'finishing' ? Math.max(dia * 0.75, 4) : Math.max(dia * 1.1, 6);
  const clampedInsetX = Math.min(w * 0.22, inset);
  const clampedInsetY = Math.min(l * 0.22, inset);
  const contour: readonly CamXY2D[] = [
    [clampedInsetX, clampedInsetY],
    [w - clampedInsetX, clampedInsetY],
    [w - clampedInsetX, l - clampedInsetY],
    [clampedInsetX, l - clampedInsetY],
  ];
  const toolpath = generateProfileToolpath2D(toolSpec, params, {
    contour,
    topZMM: 0,
    bottomZMM: -maxCutDepth,
    side: 'outside',
    cutDirection: 'climb',
  });
  return {
    toolpath,
    feature: {
      id: op.id,
      kind: 'profile',
      setup: 'setup-1',
      topZMM: 0,
      bottomZMM: -maxCutDepth,
      contour,
    },
  };
}

/**
 * Evaluates an ordered list of CAM operations against the stock using `@barocss/cad-cae/cam`:
 * - Computes cumulative in-process stock progression via Z-map heightfield composition
 *   (`cumulativeZ[i] = min(cumulativeZ[i], opZ[i])`) so stock volume is strictly monotonic
 *   (`0 <= stockAfter <= stockBefore`) and disabled operations remove exactly `0` stock.
 * - Builds contiguous timeline operation segments (`0 <= startMoveIndex <= endMoveIndex <= totalMoves`)
 *   for segmented simulation scrubbing and jump-to-operation controls.
 */
export function runCamOperationPipeline(
  ops: readonly CamOperationConfig[],
  stockInput?: Partial<CamOperationsStockSpec>,
  customTools?: readonly CamToolLibraryEntry[],
): CamOperationPipelineResult {
  const stock = normalizeStockSpec(stockInput);
  const throughCutViolations = detectStockThroughCutViolations(ops, stock.heightMm);
  const nx = 32;
  const ny = 24;
  const stockTopZMM = 0;
  const stockBottomZMM = -stock.heightMm;
  const zMapSpec: CamZMapSpec = {
    minX: 0,
    minY: 0,
    maxX: stock.widthMm,
    maxY: stock.lengthMm,
    stockTopZMM,
    stockBottomZMM,
    nx,
    ny,
  };

  const cellAreaMM2 = (stock.widthMm / nx) * (stock.lengthMm / ny);
  const initialStockVolumeMm3 = stock.widthMm * stock.lengthMm * stock.heightMm;
  const cumulativeZ = new Float64Array(nx * ny).fill(stockTopZMM);

  let currentStockVolumeMm3 = initialStockVolumeMm3;
  let totalMoves = 0;
  let totalEstimatedTimeS = 0;
  let enabledCount = 0;

  const pipelineFeatures: CamPipelineFeatureInput[] = [];
  let firstMillTool: CamToolSpec | null = null;
  let firstDrillTool: CamToolSpec | null = null;
  let firstParams: CamCutParams | null = null;

  const rawEvals: {
    op: CamOperationConfig;
    tool: CamToolLibraryEntry;
    toolpath: CamToolpath | null;
    moveCount: number;
    estimatedTimeS: number;
    stockVolumeBeforeMm3: number;
    stockVolumeAfterMm3: number;
    removedVolumeMm3: number;
    removalRatio: number;
    error: string | null;
  }[] = [];

  for (const op of ops) {
    const tool = resolveCamOperationTool(op.toolId, customTools);
    const stockVolumeBeforeMm3 = currentStockVolumeMm3;

    if (!op.enabled) {
      const cumulativeRemoved = Math.max(0, initialStockVolumeMm3 - stockVolumeBeforeMm3);
      rawEvals.push({
        op,
        tool,
        toolpath: null,
        moveCount: 0,
        estimatedTimeS: 0,
        stockVolumeBeforeMm3,
        stockVolumeAfterMm3: stockVolumeBeforeMm3,
        removedVolumeMm3: 0,
        removalRatio: initialStockVolumeMm3 > 0 ? Math.min(1, cumulativeRemoved / initialStockVolumeMm3) : 0,
        error: null,
      });
      continue;
    }

    enabledCount += 1;
    try {
      const { toolSpec, params } = buildCutParamsForOp(op, tool);
      const { toolpath, feature } = generateOperationToolpath(op, toolSpec, params, stock);
      if (!firstParams) firstParams = params;
      if (op.kind === 'drill') {
        if (!firstDrillTool) firstDrillTool = toolSpec;
      } else if (!firstMillTool) {
        firstMillTool = toolSpec;
      }
      pipelineFeatures.push(feature);

      const sim = simulateCutZMap(toolpath, zMapSpec);
      let remainingVol = 0;
      const len = Math.min(cumulativeZ.length, sim.zGrid.length);
      for (let i = 0; i < len; i++) {
        const nextZ = Math.max(stockBottomZMM, Math.min(cumulativeZ[i], sim.zGrid[i]));
        cumulativeZ[i] = nextZ;
        remainingVol += Math.max(0, nextZ - stockBottomZMM) * cellAreaMM2;
      }

      const stockVolumeAfterMm3 = Math.max(0, Math.min(stockVolumeBeforeMm3, remainingVol));
      const removedVolumeMm3 = Math.max(0, stockVolumeBeforeMm3 - stockVolumeAfterMm3);
      currentStockVolumeMm3 = stockVolumeAfterMm3;

      const cumulativeRemoved = Math.max(0, initialStockVolumeMm3 - stockVolumeAfterMm3);
      const removalRatio =
        initialStockVolumeMm3 > 0 ? Math.min(1, Math.max(0, cumulativeRemoved / initialStockVolumeMm3)) : 0;

      const moveCount = toolpath.moves.length;
      const estimatedTimeS = Math.max(0, toolpath.stats.estimatedTimeSec);
      totalMoves += moveCount;
      totalEstimatedTimeS += estimatedTimeS;

      rawEvals.push({
        op,
        tool,
        toolpath,
        moveCount,
        estimatedTimeS,
        stockVolumeBeforeMm3,
        stockVolumeAfterMm3,
        removedVolumeMm3,
        removalRatio,
        error: null,
      });
    } catch (err) {
      const cumulativeRemoved = Math.max(0, initialStockVolumeMm3 - stockVolumeBeforeMm3);
      rawEvals.push({
        op,
        tool,
        toolpath: null,
        moveCount: 0,
        estimatedTimeS: 0,
        stockVolumeBeforeMm3,
        stockVolumeAfterMm3: stockVolumeBeforeMm3,
        removedVolumeMm3: 0,
        removalRatio: initialStockVolumeMm3 > 0 ? Math.min(1, cumulativeRemoved / initialStockVolumeMm3) : 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  let pipelineJob: CamPipelineJob | null = null;
  if (pipelineFeatures.length > 0 && firstParams) {
    try {
      const defaultMillTool = firstMillTool ?? toCamToolSpec(resolveCamOperationTool(getDefaultToolIdForOpKind('roughing')));
      const defaultDrillTool =
        firstDrillTool ?? toCamToolSpec(resolveCamOperationTool(getDefaultToolIdForOpKind('drill')));
      pipelineJob = buildCamJobFromFeatures({
        jobName: 'studio-cam-beta',
        stock: zMapSpec,
        features: pipelineFeatures,
        millTool: defaultMillTool,
        drillTool: defaultDrillTool,
        params: firstParams,
        simulateZMap: false,
      });
    } catch {
      pipelineJob = null;
    }
  }

  const segments: CamOperationTimelineSegment[] = [];
  let cursor = 0;
  const operations: CamOperationEvaluation[] = rawEvals.map((entry) => {
    if (!entry.op.enabled || entry.moveCount <= 0 || totalMoves <= 0) {
      return {
        ...entry,
        segment: null,
      };
    }
    const startMoveIndex = cursor;
    const endMoveIndex = Math.min(totalMoves, cursor + entry.moveCount);
    cursor = endMoveIndex;
    const segment: CamOperationTimelineSegment = {
      opId: entry.op.id,
      kind: entry.op.kind,
      name: entry.op.name,
      startFraction: totalMoves > 0 ? startMoveIndex / totalMoves : 0,
      endFraction: totalMoves > 0 ? endMoveIndex / totalMoves : 0,
      startMoveIndex,
      endMoveIndex,
      moveCount: endMoveIndex - startMoveIndex,
      estimatedTimeS: entry.estimatedTimeS,
    };
    segments.push(segment);
    return {
      ...entry,
      segment,
    };
  });

  const finalStockVolumeMm3 = Math.max(0, Math.min(initialStockVolumeMm3, currentStockVolumeMm3));
  const totalRemovedVolumeMm3 = Math.max(0, initialStockVolumeMm3 - finalStockVolumeMm3);
  const totalRemovalRatio =
    initialStockVolumeMm3 > 0 ? Math.min(1, Math.max(0, totalRemovedVolumeMm3 / initialStockVolumeMm3)) : 0;

  return {
    stock,
    initialStockVolumeMm3,
    finalStockVolumeMm3,
    totalRemovedVolumeMm3,
    totalRemovalRatio,
    totalMoves,
    totalEstimatedTimeS,
    enabledCount,
    operations,
    segments,
    pipelineJob,
    throughCutViolations,
  };
}

export interface CamPipelineProgressMetrics {
  readonly removedVolumeMm3: number;
  readonly remainingVolumeMm3: number;
  readonly cutPct: number;
  readonly remainingPct: number;
  readonly elapsedTimeS: number;
  readonly remainingTimeS: number;
  readonly totalEstimatedTimeS: number;
}

/**
 * Evaluates cumulative removed stock volume and cycle time at normalized playback progress `p ∈ [0, 1]`
 * across the active operation pipeline so top setup summary, bottom live removal readout, and
 * cutting telemetry bar share a single canonical source of truth (#1422).
 */
export function evaluateCamPipelineAtProgress(
  pipeline: CamOperationPipelineResult,
  progress01: number,
): CamPipelineProgressMetrics {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 0));
  const initialVol = Math.max(0, pipeline.initialStockVolumeMm3);
  const totalTime = Math.max(0, pipeline.totalEstimatedTimeS);

  if (pipeline.segments.length === 0 || initialVol <= 0) {
    return {
      removedVolumeMm3: 0,
      remainingVolumeMm3: initialVol,
      cutPct: 0,
      remainingPct: 100,
      elapsedTimeS: 0,
      remainingTimeS: totalTime,
      totalEstimatedTimeS: totalTime,
    };
  }

  let removedVol = 0;
  let elapsedTimeS = 0;
  for (const entry of pipeline.operations) {
    const seg = entry.segment;
    if (!seg || !entry.op.enabled) continue;
    if (p <= seg.startFraction) continue;
    const span = Math.max(1e-9, seg.endFraction - seg.startFraction);
    const localT = p >= seg.endFraction ? 1 : Math.max(0, Math.min(1, (p - seg.startFraction) / span));
    removedVol += entry.removedVolumeMm3 * localT;
    elapsedTimeS += entry.estimatedTimeS * localT;
  }

  const clampedRemoved = Math.max(0, Math.min(initialVol, removedVol));
  const remainingVol = Math.max(0, initialVol - clampedRemoved);
  const cutPct = Math.min(100, Math.max(0, (clampedRemoved / initialVol) * 100));
  const remainingPct = Math.max(0, 100 - cutPct);
  const clampedElapsed = Math.max(0, Math.min(totalTime, elapsedTimeS));

  return {
    removedVolumeMm3: clampedRemoved,
    remainingVolumeMm3: remainingVol,
    cutPct,
    remainingPct,
    elapsedTimeS: clampedElapsed,
    remainingTimeS: Math.max(0, totalTime - clampedElapsed),
    totalEstimatedTimeS: totalTime,
  };
}

/**
 * Maps an operation timeline segment's start fraction onto the active playback scrubber move count.
 * Guarantees the returned index is clamped into `[0, playbackTotalMoves]`.
 */
export function resolveOperationJumpMoveIndex(
  segment: CamOperationTimelineSegment,
  playbackTotalMoves: number,
): number {
  const total = Math.max(0, Math.floor(playbackTotalMoves));
  if (total === 0) return 0;
  const frac = Math.max(0, Math.min(1, segment.startFraction));
  return Math.max(0, Math.min(total, Math.round(frac * total)));
}

/** Finds the active operation segment for a normalized playback fraction in `[0, 1]`. */
export function findActiveOperationSegment(
  segments: readonly CamOperationTimelineSegment[],
  progressFraction: number,
): CamOperationTimelineSegment | null {
  if (segments.length === 0) return null;
  const p = Math.max(0, Math.min(1, Number.isFinite(progressFraction) ? progressFraction : 0));
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const isLast = i === segments.length - 1;
    if (p >= seg.startFraction && (p < seg.endFraction || (isLast && p <= seg.endFraction))) {
      return seg;
    }
  }
  return segments[segments.length - 1];
}
