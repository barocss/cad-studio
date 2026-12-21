import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Values } from '@barocss/cad-model/app';
import type { ProposalOverlay } from '../engine/client';

/** Commands whose trailing boolean node can be stripped during active handle drags for 60 FPS diff overlay previews. */
export const DRAG_TOOL_PREVIEW_COMMANDS: ReadonlySet<string> = new Set([
  'extrude',
  'revolve',
  'sweep',
  'pipe',
  'sweep-curve',
]);

/** Delay (ms) after the last drag update before running the exact B-Rep boolean settle pass. */
export const DRAG_OVERLAY_SETTLE_MS = 180;

const NON_TOOL_NODE_KINDS: ReadonlySet<string> = new Set([
  'sketch',
  'plane',
  'axis',
  'point',
]);

export interface DragToolPreviewSpec {
  readonly kind: 'added' | 'removed';
  readonly toolDoc: StudioDoc;
  readonly toolNodeIndex: number;
  readonly baseNodeCount: number;
}

/**
 * Extracts a lightweight standalone tool-body preview spec when an additive/subtractive boolean
 * modeling command appends a new feature node followed by a trailing boolean node (`union`,
 * `difference`, or `intersect`) against an existing base body.
 *
 * Stripping the trailing boolean lets the worker reuse its prefix cache for `baseDoc.nodes` and
 * evaluate only the standalone tool feature (~1-2 ms) instead of running a full B-Rep boolean
 * against a complex filleted base solid on every drag frame.
 */
export function extractDragToolPreviewSpec(
  cmdId: string,
  values: Values,
  baseDoc: StudioDoc,
  candidateDoc: StudioDoc,
): DragToolPreviewSpec | null {
  if (!DRAG_TOOL_PREVIEW_COMMANDS.has(cmdId)) return null;
  if (values.op === 'new') return null;

  const baseLen = baseDoc.nodes.length;
  const candLen = candidateDoc.nodes.length;
  if (candLen < baseLen + 2) return null;

  const terminal = candidateDoc.nodes[candLen - 1];
  if (!terminal) return null;

  let kind: 'added' | 'removed';
  let parentNodeIndex: number | undefined;
  let toolNodeIndex: number | undefined;

  if (terminal.kind === 'union') {
    kind = 'added';
    parentNodeIndex = terminal.left?.node;
    toolNodeIndex = terminal.right?.node;
  } else if (terminal.kind === 'difference') {
    kind = 'removed';
    parentNodeIndex = terminal.parent?.node;
    toolNodeIndex = terminal.tool?.node;
  } else if (terminal.kind === 'intersect') {
    kind = 'added';
    parentNodeIndex = terminal.left?.node;
    toolNodeIndex = terminal.right?.node;
  } else {
    return null;
  }

  if (
    typeof parentNodeIndex !== 'number' ||
    parentNodeIndex < 0 ||
    parentNodeIndex >= baseLen
  ) {
    return null;
  }

  if (
    typeof toolNodeIndex !== 'number' ||
    toolNodeIndex < baseLen ||
    toolNodeIndex >= candLen - 1
  ) {
    return null;
  }

  const toolNode = candidateDoc.nodes[toolNodeIndex];
  if (!toolNode || NON_TOOL_NODE_KINDS.has(toolNode.kind)) return null;

  const toolDoc: StudioDoc = {
    ...candidateDoc,
    nodes: candidateDoc.nodes.slice(0, candLen - 1),
  };

  return {
    kind,
    toolDoc,
    toolNodeIndex,
    baseNodeCount: baseLen,
  };
}

/**
 * Converts the evaluated standalone tool body into a `ProposalOverlay` decal (`method: 'boolean'`)
 * so WebGPU and WebGL2 render it in translucent green (`added`) or red (`removed`) over the base solid.
 */
export function buildDragToolProposalOverlay(
  spec: DragToolPreviewSpec,
  bodies: readonly BodyResult[],
): ProposalOverlay | null {
  const toolBody =
    bodies.find(b => b.ref?.node === spec.toolNodeIndex) ??
    bodies.find(b => b.ref !== undefined && b.ref.node >= spec.baseNodeCount);
  if (!toolBody || !toolBody.mesh.indices.length) return null;

  const entry = { mesh: toolBody.mesh, volume: 0 };
  return {
    method: 'boolean',
    added: spec.kind === 'added' ? entry : null,
    removed: spec.kind === 'removed' ? entry : null,
    changedFaces: [],
    why: null,
  };
}
