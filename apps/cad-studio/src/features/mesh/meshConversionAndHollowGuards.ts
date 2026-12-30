import { fmt, type ModelNode } from '@barocss/cad-model/doc';
import { t as studioT, type StudioLocale } from '../../i18n/studioI18n';

export type MeshGuardLocale = StudioLocale;

export const TO_BREP_PLANAR_ANGLE_MIN_DEG = 0.5;
export const TO_BREP_PLANAR_ANGLE_MAX_DEG = 15;

export interface PlanarAngleValidationResult {
  valid: boolean;
  code: 'PLANAR_ANGLE_INVALID' | 'PLANAR_ANGLE_OUT_OF_RANGE' | null;
  clearPending: boolean;
  message: string | null;
}

function resolveLocale(locale?: string): MeshGuardLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function validateToBrepPlanarAngle(
  rawValue: number | string,
  localeInput?: string,
): PlanarAngleValidationResult {
  const locale = resolveLocale(localeInput);
  const parsed = typeof rawValue === 'number' ? rawValue : Number(rawValue);

  if (!Number.isFinite(parsed)) {
    return {
      valid: false,
      code: 'PLANAR_ANGLE_INVALID',
      clearPending: true,
      message: studioT(locale, 'mesh.guard.planarAngleInvalid'),
    };
  }

  if (parsed < TO_BREP_PLANAR_ANGLE_MIN_DEG || parsed > TO_BREP_PLANAR_ANGLE_MAX_DEG) {
    return {
      valid: false,
      code: 'PLANAR_ANGLE_OUT_OF_RANGE',
      clearPending: true,
      message: studioT(locale, 'mesh.guard.planarAngleOutOfRange'),
    };
  }

  return {
    valid: true,
    code: null,
    clearPending: true,
    message: null,
  };
}

export interface HollowWallThicknessCheckResult {
  valid: boolean;
  code: 'WALL_THICKNESS_NON_POSITIVE' | null;
  shouldShiftFocus: false;
  focusTarget: 'wallThickness';
  preserveInputValue: true;
  retainedRawValue: string;
  message: string | null;
}

export function evaluateHollowWallThicknessInput(
  rawInput: string,
  localeInput?: string,
): HollowWallThicknessCheckResult {
  const locale = resolveLocale(localeInput);
  const parsed = Number(rawInput);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      valid: false,
      code: 'WALL_THICKNESS_NON_POSITIVE',
      shouldShiftFocus: false,
      focusTarget: 'wallThickness',
      preserveInputValue: true,
      retainedRawValue: rawInput,
      message: studioT(locale, 'mesh.guard.hollowWallNonPositive'),
    };
  }

  return {
    valid: true,
    code: null,
    shouldShiftFocus: false,
    focusTarget: 'wallThickness',
    preserveInputValue: true,
    retainedRawValue: rawInput,
    message: null,
  };
}

export interface HollowDrainHoleMatch {
  readonly wallThicknessMm: number | null;
  readonly shellNodeIndex: number | null;
  readonly drainDiameterMm: number | null;
}

/**
 * Detects a drain `hole` node appended by `planHollow` (immediately following either a closed
 * `shell` with `open: []` or a voxel `cavity` mesh `difference`), walking back through chained
 * multi-cavity drain holes (#602, #1553).
 */
export function detectHollowDrainHole(
  nodes: readonly ModelNode[],
  nodeIndex: number,
): HollowDrainHoleMatch | null {
  const node = nodes[nodeIndex];
  if (!node || node.kind !== 'hole') return null;
  const rawR = typeof node.radius === 'number' && Number.isFinite(node.radius) && node.radius > 0 ? node.radius : null;
  const drainDiameterMm = rawR !== null ? Math.round(rawR * 2 * 1000) / 1000 : null;
  let cursor: number | undefined = node.parent?.node;
  const seen = new Set<number>([nodeIndex]);
  while (typeof cursor === 'number' && cursor >= 0 && cursor < nodes.length && !seen.has(cursor)) {
    seen.add(cursor);
    const parent: ModelNode | undefined = nodes[cursor];
    if (!parent) return null;
    if (parent.kind === 'hole') {
      cursor = parent.parent?.node;
      continue;
    }
    if (parent.kind === 'shell' && Array.isArray(parent.open) && parent.open.length === 0) {
      const rawT = parent.thickness;
      const wallThicknessMm = typeof rawT === 'number' && Number.isFinite(rawT) && rawT > 0 ? rawT : null;
      return { wallThicknessMm, shellNodeIndex: cursor, drainDiameterMm };
    }
    if (parent.kind === 'difference' && parent.tool && typeof parent.tool.node === 'number') {
      const toolNode = nodes[parent.tool.node];
      const cavityNode =
        toolNode?.kind === 'decimate' && toolNode.parent && typeof toolNode.parent.node === 'number'
          ? nodes[toolNode.parent.node]
          : toolNode;
      if (cavityNode?.kind === 'mesh' && cavityNode.name === 'cavity') {
        return { wallThicknessMm: null, shellNodeIndex: null, drainDiameterMm };
      }
    }
    return null;
  }
  return null;
}

/**
 * Returns `true` when `nodeIndex` is a closed internal `shell` (`open: []`) created by `planHollow`
 * and owned by a subsequent Hollow drain `hole` node, so the timeline renders a single composite
 * Hollow feature chip instead of two split nodes (`쉘` + `속 비우기`, #1553).
 */
export function isHollowOwnedShellNode(
  nodes: readonly ModelNode[],
  nodeIndex: number,
): boolean {
  const node = nodes[nodeIndex];
  if (!node || node.kind !== 'shell' || !Array.isArray(node.open) || node.open.length !== 0) {
    return false;
  }
  for (let i = nodeIndex + 1; i < nodes.length; i++) {
    const match = detectHollowDrainHole(nodes, i);
    if (match?.shellNodeIndex === nodeIndex) return true;
  }
  return false;
}

/**
 * Returns `true` when `nodeIndex` is a secondary drain `hole` appended by `planLattice`
 * (chained on top of an existing Hollow drain hole and followed by a `mesh` infill node),
 * so the timeline does not display a duplicate `Hollow 2 mm` / `속 비우기 2 mm` chip (#1811).
 */
export function isLatticeAddedDrainHole(
  nodes: readonly ModelNode[],
  nodeIndex: number,
): boolean {
  const node = nodes[nodeIndex];
  if (!node || node.kind !== 'hole') return false;
  const parentIdx = node.parent?.node;
  if (typeof parentIdx !== 'number' || nodes[parentIdx]?.kind !== 'hole') return false;
  if (!detectHollowDrainHole(nodes, parentIdx)) return false;
  for (let i = nodeIndex + 1; i < nodes.length; i++) {
    const after = nodes[i];
    if (!after) break;
    if (after.kind === 'hole') continue;
    return after.kind === 'mesh' && (after.role === 'infill' || after.name === 'lattice');
  }
  return false;
}

/**
 * Returns a localized Hollow feature label (`Hollow 2 mm` / `속 비우기 2 mm`) when `nodeIndex` is a
 * Hollow drain-hole node, or `Lattice drain hole` / `격자 배수 구멍` when it is an extra drain hole
 * added by `planLattice` (#602, #1811).
 */
export function resolveHollowFeatureLabel(
  nodes: readonly ModelNode[],
  nodeIndex: number,
  locale: StudioLocale,
): string | null {
  const match = detectHollowDrainHole(nodes, nodeIndex);
  if (!match) return null;
  if (isLatticeAddedDrainHole(nodes, nodeIndex)) {
    return studioT(locale, 'mesh.overlay.action.latticeDrain');
  }
  const base = studioT(locale, 'mesh.overlay.action.hollow');
  return match.wallThicknessMm !== null ? `${base} ${fmt(match.wallThicknessMm)} mm` : base;
}

/**
 * Finds the voxel-hollow `cavity` mesh node index strictly along `targetNodeIndex`'s own parent
 * lineage when `planHollow` fell back from exact `shell` to voxel-SDF cavity subtraction
 * (`mesh[name='cavity']` -> optional `decimate` -> `difference` -> optional drain `hole`s).
 * Never borrows a cavity from an unrelated or hidden body (#1997).
 */
export function findVoxelHollowCavityNodeIndex(
  nodes: readonly ModelNode[],
  targetNodeIndex: number | undefined,
): number {
  if (typeof targetNodeIndex !== 'number' || targetNodeIndex < 0 || targetNodeIndex >= nodes.length) {
    return -1;
  }
  let cursor: number | undefined = targetNodeIndex;
  const seen = new Set<number>();
  while (typeof cursor === 'number' && cursor >= 0 && cursor < nodes.length && !seen.has(cursor)) {
    seen.add(cursor);
    const node: ModelNode | undefined = nodes[cursor];
    if (!node || node.suppressed) return -1;
    if (node.kind === 'difference' && node.tool && typeof node.tool.node === 'number') {
      const toolNode = nodes[node.tool.node];
      if (toolNode && !toolNode.suppressed) {
        if (toolNode.kind === 'mesh' && toolNode.name === 'cavity') {
          return node.tool.node;
        }
        if (
          toolNode.kind === 'decimate'
          && toolNode.parent
          && typeof toolNode.parent.node === 'number'
        ) {
          const cavityNode = nodes[toolNode.parent.node];
          if (cavityNode && !cavityNode.suppressed && cavityNode.kind === 'mesh' && cavityNode.name === 'cavity') {
            return toolNode.parent.node;
          }
        }
      }
      cursor = node.parent?.node;
      continue;
    }
    if (node.kind === 'hole' && node.parent && typeof node.parent.node === 'number') {
      cursor = node.parent.node;
      continue;
    }
    return -1;
  }
  return -1;
}
