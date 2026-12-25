import { dimNumber, type ModelNode } from '@barocss/cad-model/doc';
import type { editFields } from '@barocss/cad-model/app';

export type NodeEditField = ReturnType<typeof editFields>[number];

const CELL_GRID_MIN_OPENING_MM = 1e-4;

/**
 * Validates that a Cell Grid's wall / rib / web width is strictly smaller than its cell size
 * so the inner cell aperture (`cellSize - wallWidth`) stays positive (#1559).
 */
export function validateCellGridWallWidth(
  cellSizeRaw: unknown,
  wallWidthRaw: unknown,
): { readonly valid: true } | { readonly valid: false; readonly cellSize: number; readonly wallWidth: number } {
  const cellSize = Number(cellSizeRaw);
  const wallWidth = Number(wallWidthRaw);
  if (!Number.isFinite(cellSize) || !Number.isFinite(wallWidth) || cellSize <= 0 || wallWidth <= 0) {
    return { valid: true };
  }
  if (wallWidth >= cellSize - CELL_GRID_MIN_OPENING_MM) {
    return { valid: false, cellSize, wallWidth };
  }
  return { valid: true };
}

/**
 * Validates a `cell-grid` `ModelNode`'s effective `cellSize` vs `wallWidth` / `ribWidth` / `web` (#1559).
 */
export function validateCellGridNodeWallWidth(
  node: ModelNode | undefined,
  parameters: Readonly<Record<string, number>> | undefined,
): { readonly valid: true } | { readonly valid: false; readonly cellSize: number; readonly wallWidth: number } {
  if (!node || node.kind !== 'cell-grid') return { valid: true };
  const record = node as unknown as {
    cellSize?: unknown;
    wallWidth?: unknown;
    ribWidth?: unknown;
    web?: unknown;
  };
  if (record.cellSize === undefined) return { valid: true };
  const cellSize = dimNumber(record.cellSize as Parameters<typeof dimNumber>[0], parameters);
  const rawWall = record.wallWidth ?? record.ribWidth ?? record.web;
  if (rawWall === undefined) return { valid: true };
  const wallWidth = dimNumber(rawWall as Parameters<typeof dimNumber>[0], parameters);
  return validateCellGridWallWidth(cellSize, wallWidth);
}

/**
 * Field keys already rendered by `<CellGridControls>` inside `<TierAKernelControls>`.
 * Filtering these from `NodeEditor`'s `editFields` prevents duplicate KO+EN Cell Grid panels (#1559).
 */
const CELL_GRID_CONTROL_OWNED_KEYS = new Set<string>([
  'cellShape',
  'clip',
  'pitchX',
  'pitchY',
  'web',
  'stagger',
  'cellAngle',
  'flip',
]);

export function filterCellGridDuplicateEditFields(
  node: ModelNode | undefined,
  rawEditable: readonly NodeEditField[],
): NodeEditField[] {
  if (!node || node.kind !== 'cell-grid') return [...rawEditable];
  return rawEditable.filter(field => !CELL_GRID_CONTROL_OWNED_KEYS.has(field.key));
}

type RailRevolveNodeLike = Extract<ModelNode, { kind: 'rail-revolve' }>;

/**
 * Restores the 3 creation parameters missing from `@barocss/cad-model`'s default `rail-revolve`
 * `editFields`: `Profile along rail` (`profile` ↔ `rail` swap), `Axis` (`y` / `x`), and
 * `Axis offset` (`mm`) (#1559).
 */
export function augmentRailRevolveEditFields(
  nodes: readonly ModelNode[],
  index: number,
  rawEditable: readonly NodeEditField[],
): NodeEditField[] {
  const target = nodes[index];
  if (!target || target.kind !== 'rail-revolve') return [...rawEditable];

  const existingKeys = new Set(rawEditable.map(f => f.key));
  const extra: NodeEditField[] = [];
  const pLabel = `Sketch ${target.profile + 1}`;
  const rLabel = `Sketch ${target.rail + 1}`;
  const baseProfile = target.profile;
  const baseRail = target.rail;

  if (!existingKeys.has('order')) {
    extra.push({
      kind: 'choice',
      key: 'order',
      label: 'Profile along rail',
      options: [
        { value: 'ab', label: `${pLabel} around ${rLabel}` },
        { value: 'ba', label: `${rLabel} around ${pLabel}` },
      ],
      get: (ns: ModelNode[]) => {
        const cur = ns[index] as RailRevolveNodeLike | undefined;
        if (!cur || cur.kind !== 'rail-revolve') return 'ab';
        return cur.profile === baseRail && cur.rail === baseProfile ? 'ba' : 'ab';
      },
      set: (ns: ModelNode[], v: string) =>
        ns.map((n, k) => {
          if (k !== index || n.kind !== 'rail-revolve') return n;
          const nextProfile = v === 'ba' ? baseRail : baseProfile;
          const nextRail = v === 'ba' ? baseProfile : baseRail;
          return { ...n, profile: nextProfile, rail: nextRail };
        }),
    });
  }

  if (!existingKeys.has('axis')) {
    extra.push({
      kind: 'choice',
      key: 'axis',
      label: 'Axis',
      options: [
        { value: 'y', label: 'Y' },
        { value: 'x', label: 'X' },
      ],
      get: (ns: ModelNode[]) => {
        const cur = ns[index] as RailRevolveNodeLike | undefined;
        return cur?.kind === 'rail-revolve' && cur.axis?.direction === 'x' ? 'x' : 'y';
      },
      set: (ns: ModelNode[], v: string) =>
        ns.map((n, k) => {
          if (k !== index || n.kind !== 'rail-revolve') return n;
          const dir: 'x' | 'y' = v === 'x' ? 'x' : 'y';
          const rawPrev = n.axis?.direction === 'x' ? n.axis.origin?.[1] : n.axis?.origin?.[0];
          const prevOffset = rawPrev !== undefined ? dimNumber(rawPrev, undefined) : 0;
          const origin: [number, number] = dir === 'y' ? [prevOffset, 0] : [0, prevOffset];
          return { ...n, axis: { origin, direction: dir } };
        }),
    });
  }

  if (!existingKeys.has('axisOffset')) {
    extra.push({
      kind: 'number',
      key: 'axisOffset',
      label: 'Axis offset',
      unit: 'mm',
      get: (ns: ModelNode[]) => {
        const cur = ns[index] as RailRevolveNodeLike | undefined;
        if (!cur || cur.kind !== 'rail-revolve') return 0;
        const raw = cur.axis?.direction === 'x' ? cur.axis.origin?.[1] : cur.axis?.origin?.[0];
        return raw !== undefined ? dimNumber(raw, undefined) : 0;
      },
      set: (ns: ModelNode[], v: number) =>
        ns.map((n, k) => {
          if (k !== index || n.kind !== 'rail-revolve') return n;
          const dir: 'x' | 'y' = n.axis?.direction === 'x' ? 'x' : 'y';
          const origin: [number, number] = dir === 'y' ? [v, 0] : [0, v];
          return { ...n, axis: { origin, direction: dir } };
        }),
    });
  }

  return [...extra, ...rawEditable];
}
