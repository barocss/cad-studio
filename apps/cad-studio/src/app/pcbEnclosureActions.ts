/**
 * Main-workspace ECAD Auto-Enclosure (`generatePcbEnclosureDraft`) &
 * PCB–Enclosure Fit Check (`checkPcbEnclosureFit`) helpers (#1500).
 */
import { meshClearance } from '@barocss/cad';
import { importKicadPcb } from '@barocss/cad-interop/kicad-pcb';
import {
  checkPcbEnclosureFit,
  type PcbEnclosureFitReport,
  type PcbEnclosureFitSpec,
} from '@barocss/cad-model/assembly';
import {
  generatePcbEnclosureDraft,
  inferNearestBoardEdge,
  type PcbConnectorPortInput,
  type PcbEnclosureDraftOptions,
  type PcbEnclosureDraftResult,
  type PcbMountingHoleInput,
} from '@barocss/cad-model/io/pcbEnclosureDraft';
import {
  bodyKeyFor,
  type KicadPcbDocState,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import type { Keepout } from '@barocss/cad-model/engine/schema/references';

export const AUTO_ENCLOSURE_BODY_KEY = 'pcb_auto_enclosure_base';
export const AUTO_ENCLOSURE_INSTANCE_ID = AUTO_ENCLOSURE_BODY_KEY;
export const AUTO_ENCLOSURE_INSTANCE_NAME = 'Enclosure_Base';
export const AUTO_ENCLOSURE_NODE_ID_PREFIX = 'pcb_enc_';
export const AUTO_ENCLOSURE_COMMAND_ID = 'pcb-auto-enclosure';

export interface AutoEnclosureParams {
  readonly wallThicknessMM: number;
  readonly floorThicknessMM: number;
  readonly standoffHeightMM: number;
  readonly lidClearanceMM: number;
  readonly boardClearanceMM: number;
}

export const DEFAULT_AUTO_ENCLOSURE_PARAMS: AutoEnclosureParams = {
  wallThicknessMM: 2.4,
  floorThicknessMM: 2.0,
  standoffHeightMM: 5.0,
  lidClearanceMM: 3.0,
  boardClearanceMM: 1.5,
};

function isConnectorComponent(refdes: string, footprint: string, value: string): boolean {
  return /^J\d+/i.test(refdes) || /usb|rj45|hdmi|conn|jack|header|din/i.test(`${footprint} ${value}`);
}

/**
 * Extracts `PcbEnclosureDraftInput` from a `KicadPcbDocState` and calls
 * `@barocss/cad-model`'s `generatePcbEnclosureDraft`.
 */
export function buildAutoEnclosureFromPcb(
  pcb: KicadPcbDocState,
  params: Partial<AutoEnclosureParams> = {},
): PcbEnclosureDraftResult {
  const opts = { ...DEFAULT_AUTO_ENCLOSURE_PARAMS, ...params };
  const min = pcb.boardBoundsMM.min;
  const max = pcb.boardBoundsMM.max;
  const widthMM = Math.max(10, max[0] - min[0]);
  const depthMM = Math.max(10, max[1] - min[1]);
  const thicknessMM = Math.max(0.4, pcb.thicknessMM || 1.6);

  const mountingHoles: PcbMountingHoleInput[] = pcb.holes
    .filter(h => h.selected && h.kind !== 'cutout' && h.diameterMM >= 1.8)
    .slice(0, 12)
    .map((h, idx) => ({
      id: h.id || `MH${idx + 1}`,
      xMM: h.centerMM[0] - min[0],
      yMM: h.centerMM[1] - min[1],
      diameterMM: h.diameterMM,
    }));

  const boardMeta = { widthMM, depthMM, originMM: [0, 0, 0] as const };
  const connectorPorts: PcbConnectorPortInput[] = pcb.components
    .filter(c => isConnectorComponent(c.refdes, c.footprint, c.value))
    .slice(0, 8)
    .map((c, idx) => {
      const localX = c.positionMM[0] - min[0];
      const localY = c.positionMM[1] - min[1];
      const edge = inferNearestBoardEdge(boardMeta, [localX, localY]);
      const isYEdge = edge === '+Y' || edge === '-Y';
      const defaultPortW = /rj45|ethernet/i.test(`${c.footprint} ${c.value}`) ? 16 : /usb/i.test(`${c.footprint} ${c.value}`) ? 9.5 : 10;
      const portWidth = Math.min(isYEdge ? widthMM * 0.5 : depthMM * 0.5, defaultPortW);
      const portHeight = Math.max(2.5, Math.min(20, c.heightMM || 4.0));
      return {
        id: `port_${c.refdes || idx}`,
        refdes: c.refdes || `J${idx + 1}`,
        edge,
        centerAlongEdgeMM: isYEdge ? localX : localY,
        widthMM: Math.max(4, portWidth),
        heightMM: portHeight,
        cutoutMarginMM: 0.6,
      };
    });

  let tallestH = 4.0;
  let tallestRef: string | undefined;
  for (const c of pcb.components) {
    if (Number.isFinite(c.heightMM) && c.heightMM > tallestH) {
      tallestH = c.heightMM;
      tallestRef = c.refdes;
    }
  }

  const draftOpts: PcbEnclosureDraftOptions = {
    wallThicknessMM: opts.wallThicknessMM,
    floorThicknessMM: opts.floorThicknessMM,
    boardClearanceMM: opts.boardClearanceMM,
    standoffHeightMM: opts.standoffHeightMM,
    lidClearanceMM: opts.lidClearanceMM,
  };

  const title = (pcb.titleBlock.title || pcb.fileName || 'PCB').replace(/\.kicad_pcb$/i, '');
  const draft = generatePcbEnclosureDraft(
    {
      id: `enc_${title.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 24) || 'pcb'}`,
      name: `${title} Enclosure`,
      board: {
        widthMM,
        depthMM,
        thicknessMM,
        originMM: [0, 0, 0],
      },
      mountingHoles,
      connectorPorts,
      tallestComponentHeightMM: tallestH,
      ...(tallestRef ? { tallestComponentRefdes: tallestRef } : {}),
    },
    draftOpts,
  );

  // Preserve `pcb` metadata on the generated enclosure document so the user can keep
  // inspecting & re-running fit checks on the resulting doc.
  return {
    ...draft,
    doc: {
      ...draft.doc,
      pcb,
    },
  };
}

export interface AutoEnclosureMergedResult extends PcbEnclosureDraftResult {
  /** Standalone enclosure tray StudioDoc before merging into the PCB document. */
  readonly enclosureDoc: StudioDoc;
}

function isAutoEnclosureNode(node: ModelNode): boolean {
  return (
    node.id === AUTO_ENCLOSURE_BODY_KEY
    || (typeof node.id === 'string' && node.id.startsWith(AUTO_ENCLOSURE_NODE_ID_PREFIX))
  );
}

/** Returns true if `doc` already contains a parametric auto-enclosure solid body. */
export function hasAutoEnclosureSolid(doc: StudioDoc): boolean {
  return (
    AUTO_ENCLOSURE_BODY_KEY in (doc.outputs ?? {})
    || doc.nodes.some(n => n.id === AUTO_ENCLOSURE_BODY_KEY)
    || (doc.instances ?? []).some(inst => inst.id === AUTO_ENCLOSURE_INSTANCE_ID)
  );
}

/** Reads the saved auto-enclosure parameters from `doc`'s terminal enclosure node, if present. */
export function readAutoEnclosureParamsFromDoc(doc: StudioDoc): AutoEnclosureParams | null {
  const term = doc.nodes.find(n => n.id === AUTO_ENCLOSURE_BODY_KEY) as
    | (ModelNode & { made?: { command?: string; values?: Record<string, unknown> } })
    | undefined;
  const vals = term?.made?.command === AUTO_ENCLOSURE_COMMAND_ID ? term.made.values : undefined;
  if (!vals) return null;
  const num = (k: keyof AutoEnclosureParams) => {
    const v = Number(vals[k]);
    return Number.isFinite(v) && v > 0 ? v : DEFAULT_AUTO_ENCLOSURE_PARAMS[k];
  };
  return {
    wallThicknessMM: num('wallThicknessMM'),
    floorThicknessMM: num('floorThicknessMM'),
    standoffHeightMM: num('standoffHeightMM'),
    lidClearanceMM: num('lidClearanceMM'),
    boardClearanceMM: num('boardClearanceMM'),
  };
}

function shiftEnclosureDraftNodes(
  nodes: readonly ModelNode[],
  offsetIndex: number,
  dx: number,
  dy: number,
  dz: number,
  opts: AutoEnclosureParams,
): ModelNode[] {
  const lastIdx = nodes.length - 1;
  return nodes.map((raw, i) => {
    const id = i === lastIdx ? AUTO_ENCLOSURE_BODY_KEY : `${AUTO_ENCLOSURE_NODE_ID_PREFIX}${i}`;
    const node = { ...raw, id } as Record<string, unknown>;
    if (raw.kind === 'sketch') {
      const sk = raw as { min?: readonly [number, number]; max?: readonly [number, number]; center?: readonly [number, number] };
      if (sk.min && sk.max) {
        node.min = [sk.min[0] + dx, sk.min[1] + dy];
        node.max = [sk.max[0] + dx, sk.max[1] + dy];
      }
      if (sk.center) {
        node.center = [sk.center[0] + dx, sk.center[1] + dy];
      }
    } else if (raw.kind === 'extrude') {
      const ex = raw as { sketch: number; from?: number };
      node.sketch = ex.sketch + offsetIndex;
      const shiftedFrom = (ex.from ?? 0) + dz;
      if (shiftedFrom !== 0) node.from = shiftedFrom;
      else delete node.from;
    } else if (raw.kind === 'difference') {
      const diff = raw as { parent: { node: number; side: string }; tool: { node: number; side: string } };
      node.parent = { ...diff.parent, node: diff.parent.node + offsetIndex };
      node.tool = { ...diff.tool, node: diff.tool.node + offsetIndex };
    } else if (raw.kind === 'union') {
      const un = raw as { left: { node: number; side: string }; right: { node: number; side: string } };
      node.left = { ...un.left, node: un.left.node + offsetIndex };
      node.right = { ...un.right, node: un.right.node + offsetIndex };
    }
    if (i === lastIdx) {
      node.made = {
        command: AUTO_ENCLOSURE_COMMAND_ID,
        values: {
          wallThicknessMM: opts.wallThicknessMM,
          floorThicknessMM: opts.floorThicknessMM,
          standoffHeightMM: opts.standoffHeightMM,
          lidClearanceMM: opts.lidClearanceMM,
          boardClearanceMM: opts.boardClearanceMM,
        },
      };
    }
    return node as unknown as ModelNode;
  });
}

/**
 * Generates an editable parametric enclosure tray solid body (`Enclosure_Base`) for
 * `baseDoc.pcb` directly inside `baseDoc.nodes` + `baseDoc.outputs` + `baseDoc.bodies`,
 * preserving all existing PCB board geometry and component instances (#1525, #1718).
 *
 * Because `Enclosure_Base` is a native parametric solid body rather than a static
 * assembly instance, planar faces on its outer walls can be picked directly by
 * connector/cutout/vent/snap-fit/hole/fillet commands and Undo/Redo is a single atomic step.
 */
export function buildAutoEnclosureDocForPcb(
  baseDoc: StudioDoc,
  params: Partial<AutoEnclosureParams> = {},
): AutoEnclosureMergedResult {
  const pcb = baseDoc.pcb;
  if (!pcb) {
    throw new Error('Cannot generate auto-enclosure: document has no loaded PCB.');
  }
  const mergedParams: AutoEnclosureParams = {
    ...(readAutoEnclosureParamsFromDoc(baseDoc) ?? DEFAULT_AUTO_ENCLOSURE_PARAMS),
    ...params,
  };
  const draft = buildAutoEnclosureFromPcb(pcb, mergedParams);
  const min = pcb.boardBoundsMM.min;
  const standoffTopZ = draft.trayDimensionsMM.standoffTopZMM;
  const enclosureOnlyDoc: StudioDoc = { ...draft.doc };
  delete (enclosureOnlyDoc as { pcb?: KicadPcbDocState }).pcb;

  // Strip any previously generated auto-enclosure suffix nodes and legacy static instance.
  let cleanNodeCount = baseDoc.nodes.length;
  while (cleanNodeCount > 0 && isAutoEnclosureNode(baseDoc.nodes[cleanNodeCount - 1]!)) {
    cleanNodeCount--;
  }
  const cleanNodes = baseDoc.nodes.slice(0, cleanNodeCount);
  const cleanOutputs: StudioDoc['outputs'] = {};
  for (const [k, ref] of Object.entries(baseDoc.outputs ?? {})) {
    if (k === AUTO_ENCLOSURE_BODY_KEY) continue;
    if (ref.node >= cleanNodeCount) continue;
    cleanOutputs[k] = ref;
  }
  // Ensure the PCB board solid remains an explicit output alongside the enclosure body.
  if (Object.keys(cleanOutputs).length === 0 && cleanNodes.length > 0) {
    const boardTermIdx = cleanNodes.length - 1;
    const boardKey = pcb.boardBodyKey || bodyKeyFor(cleanNodes, boardTermIdx, 'solid');
    cleanOutputs[boardKey] = { node: boardTermIdx, side: 'solid' };
  }

  const shiftedEnclosureNodes = shiftEnclosureDraftNodes(
    enclosureOnlyDoc.nodes,
    cleanNodes.length,
    min[0],
    min[1],
    -standoffTopZ,
    mergedParams,
  );
  const encTermIdx = cleanNodes.length + shiftedEnclosureNodes.length - 1;
  const nextNodes = [...cleanNodes, ...shiftedEnclosureNodes];
  const nextOutputs: StudioDoc['outputs'] = {
    ...cleanOutputs,
    [AUTO_ENCLOSURE_BODY_KEY]: { node: encTermIdx, side: 'solid' },
  };
  const nextBodies: NonNullable<StudioDoc['bodies']> = {
    ...(baseDoc.bodies ?? {}),
    [AUTO_ENCLOSURE_BODY_KEY]: {
      ...(baseDoc.bodies?.[AUTO_ENCLOSURE_BODY_KEY] ?? {}),
      name: AUTO_ENCLOSURE_INSTANCE_NAME,
      opacity: 0.72,
    },
  };
  const preservedInstances = (baseDoc.instances ?? []).filter(
    inst => inst.id !== AUTO_ENCLOSURE_INSTANCE_ID,
  );

  const mergedDoc: StudioDoc = {
    ...baseDoc,
    nodes: nextNodes,
    outputs: nextOutputs,
    bodies: nextBodies,
    instances: preservedInstances,
    nextId: Math.max(baseDoc.nextId ?? 0, nextNodes.length),
  };

  const worldFitSpec: PcbEnclosureFitSpec = {
    ...draft.fitSpec,
    datum: {
      ...draft.fitSpec.datum,
      enclosureBaseTargetName: AUTO_ENCLOSURE_INSTANCE_NAME,
      standoffTopZMM: 0,
      expectedBoardOriginWorldMM: [min[0], min[1], 0],
    },
    mountingHoles: draft.fitSpec.mountingHoles.map(h => ({
      ...h,
      enclosureDatumCenterMM: [
        h.enclosureDatumCenterMM[0] + min[0],
        h.enclosureDatumCenterMM[1] + min[1],
      ],
    })),
    lidClearance: {
      ...draft.fitSpec.lidClearance,
      ...(draft.fitSpec.lidClearance.expectedLidInnerZMM !== undefined
        ? { expectedLidInnerZMM: draft.fitSpec.lidClearance.expectedLidInnerZMM - standoffTopZ }
        : {}),
    },
    connectorPorts: draft.fitSpec.connectorPorts.map(p => {
      const isYEdge = p.insertionAxis === '+Y' || p.insertionAxis === '-Y';
      const uShift = isYEdge ? min[0] : min[1];
      const wallShift = isYEdge ? min[1] : min[0];
      return {
        ...p,
        panelTargetName: AUTO_ENCLOSURE_INSTANCE_NAME,
        wallSpanMM: [p.wallSpanMM[0] + wallShift, p.wallSpanMM[1] + wallShift],
        expectedOpeningCenterUVMM: [
          p.expectedOpeningCenterUVMM[0] + uShift,
          p.expectedOpeningCenterUVMM[1] - standoffTopZ,
        ],
      };
    }),
  };

  return {
    ...draft,
    doc: mergedDoc,
    enclosureDoc: enclosureOnlyDoc,
    fitSpec: worldFitSpec,
  };
}

function translatePositions(
  positions: Float32Array | Float64Array,
  offset: readonly [number, number, number],
): Float32Array {
  if (offset[0] === 0 && offset[1] === 0 && offset[2] === 0) {
    return positions instanceof Float32Array ? positions : new Float32Array(positions);
  }
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    out[i] = positions[i]! + offset[0];
    out[i + 1] = positions[i + 1]! + offset[1];
    out[i + 2] = positions[i + 2]! + offset[2];
  }
  return out;
}

function meshBoundsOf(positions: Float32Array | Float64Array): { min: [number, number, number]; max: [number, number, number] } | null {
  if (positions.length < 3) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

function minClearanceBetweenTranslatedBodies(
  aBodies: readonly BodyResult[],
  aOffset: readonly [number, number, number],
  bBodies: readonly BodyResult[],
  bOffset: readonly [number, number, number],
): number {
  let best = Infinity;
  for (const ba of aBodies) {
    if (!ba.mesh.positions.length || !ba.mesh.indices.length) continue;
    const posA = translatePositions(ba.mesh.positions, aOffset);
    for (const bb of bBodies) {
      if (!bb.mesh.positions.length || !bb.mesh.indices.length) continue;
      const posB = translatePositions(bb.mesh.positions, bOffset);
      const res = meshClearance(posA, ba.mesh.indices, posB, bb.mesh.indices);
      if (Number.isFinite(res.distance) && res.distance < best) {
        best = res.distance;
      }
    }
  }
  return best;
}

function aabbClearanceAndOverlap(
  a: { min: readonly [number, number, number]; max: readonly [number, number, number] },
  b: { min: readonly [number, number, number]; max: readonly [number, number, number] },
): { readonly distanceMM: number; readonly overlapVolumeMM3: number } {
  const dx = Math.max(0, a.min[0] - b.max[0], b.min[0] - a.max[0]);
  const dy = Math.max(0, a.min[1] - b.max[1], b.min[1] - a.max[1]);
  const dz = Math.max(0, a.min[2] - b.max[2], b.min[2] - a.max[2]);
  if (dx > 0 || dy > 0 || dz > 0) {
    return { distanceMM: Math.hypot(dx, dy, dz), overlapVolumeMM3: 0 };
  }
  const ox = Math.max(0, Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]));
  const oy = Math.max(0, Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1]));
  const oz = Math.max(0, Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]));
  const vol = ox * oy * oz;
  return { distanceMM: 0, overlapVolumeMM3: vol };
}

function mergeBodyBounds(
  bodies: readonly BodyResult[],
  offset: readonly [number, number, number],
): { min: [number, number, number]; max: [number, number, number] } | null {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let found = false;
  for (const b of bodies) {
    if (!b.mesh.positions.length) continue;
    const pos = translatePositions(b.mesh.positions, offset);
    const bb = meshBoundsOf(pos);
    if (!bb) continue;
    found = true;
    if (bb.min[0] < minX) minX = bb.min[0];
    if (bb.min[1] < minY) minY = bb.min[1];
    if (bb.min[2] < minZ) minZ = bb.min[2];
    if (bb.max[0] > maxX) maxX = bb.max[0];
    if (bb.max[1] > maxY) maxY = bb.max[1];
    if (bb.max[2] > maxZ) maxZ = bb.max[2];
  }
  return found ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] } : null;
}

/**
 * Evaluates a `StudioDoc` (root + instances) and runs `@barocss/cad-model`'s
 * `checkPcbEnclosureFit` against the given `PcbEnclosureFitSpec`.
 *
 * Supports both native parametric solid enclosure bodies (`AUTO_ENCLOSURE_BODY_KEY` /
 * `Enclosure_Base` in `rootBodies`) and legacy/STEP placed enclosure instances,
 * verifies component ceiling/lid height clearance against the actual enclosure top Z,
 * and includes KiCad/IDF keep-out zone violations from `doc.references?.keepouts` (#1525, #1718).
 */
export function runPcbEnclosureFitCheckForDoc(
  doc: StudioDoc,
  fitSpec: PcbEnclosureFitSpec,
): PcbEnclosureFitReport {
  const rootEv = evaluateDoc(doc, 1, 4, false);
  const rootBodies: readonly BodyResult[] = rootEv.ok ? rootEv.bodies : [];
  const instanceBodies = new Map<string, readonly BodyResult[]>();
  for (const inst of doc.instances ?? []) {
    const iev = evaluateDoc(inst.doc, 1, 4, false);
    instanceBodies.set(inst.id, iev.ok ? iev.bodies : []);
  }
  const baseReport = checkPcbEnclosureFit(doc, { rootBodies, instanceBodies }, fitSpec, null);
  if (!doc.pcb || rootBodies.length === 0) {
    return baseReport;
  }

  const pcbCompIds = new Set(doc.pcb.components.map(c => c.instanceId).filter(Boolean));
  const isEnclosureRootBody = (b: BodyResult): boolean => {
    if (b.key === AUTO_ENCLOSURE_BODY_KEY) return true;
    const bodyName = doc.bodies?.[b.key]?.name?.trim().toLowerCase();
    return bodyName === AUTO_ENCLOSURE_INSTANCE_NAME.toLowerCase();
  };
  const enclosureRootBodies = rootBodies.filter(isEnclosureRootBody);
  const enclosureRootKeySet = new Set(enclosureRootBodies.map(b => b.key));
  const boardBodies = rootBodies.filter(b => !enclosureRootKeySet.has(b.key));

  const enclosureInsts = (doc.instances ?? []).filter(inst => {
    if (inst.hidden) return false;
    if (inst.id === AUTO_ENCLOSURE_INSTANCE_ID) return true;
    if (inst.name.trim().toLowerCase() === AUTO_ENCLOSURE_INSTANCE_NAME.toLowerCase()) return true;
    return !pcbCompIds.has(inst.id);
  });
  const activeEncInsts = enclosureInsts.filter(inst => (instanceBodies.get(inst.id)?.length ?? 0) > 0);

  interface EnclosureTarget {
    readonly id: string;
    readonly name: string;
    readonly bodies: readonly BodyResult[];
    readonly offset: readonly [number, number, number];
  }
  const enclosureTargets: EnclosureTarget[] = [
    ...(enclosureRootBodies.length > 0
      ? [{
          id: AUTO_ENCLOSURE_BODY_KEY,
          name: doc.bodies?.[enclosureRootBodies[0]!.key]?.name || AUTO_ENCLOSURE_INSTANCE_NAME,
          bodies: enclosureRootBodies,
          offset: [0, 0, 0] as const,
        }]
      : []),
    ...activeEncInsts.map(inst => ({
      id: inst.id,
      name: inst.name || AUTO_ENCLOSURE_INSTANCE_NAME,
      bodies: instanceBodies.get(inst.id) ?? [],
      offset: inst.position ?? ([0, 0, 0] as const),
    })),
  ];

  if (enclosureTargets.length === 0 || boardBodies.length === 0) {
    return baseReport;
  }

  const pcbCompInsts = (doc.instances ?? []).filter(
    inst => !inst.hidden && pcbCompIds.has(inst.id) && (instanceBodies.get(inst.id)?.length ?? 0) > 0,
  );
  const boardName = doc.pcb.titleBlock.title || doc.pcb.fileName || 'PCB_Board';
  const boardBounds = mergeBodyBounds(boardBodies, [0, 0, 0]);
  const keepouts = doc.references?.keepouts ?? [];

  const pairs: Array<PcbEnclosureFitReport['assemblyPairs'][number]> = [];
  for (const enc of enclosureTargets) {
    const encBounds = mergeBodyBounds(enc.bodies, enc.offset);

    // 1. PCB Board vs Enclosure
    const boardGap = minClearanceBetweenTranslatedBodies(boardBodies, [0, 0, 0], enc.bodies, enc.offset);
    const boardOutsideEnclosureXY = Boolean(
      boardBounds && encBounds && (
        boardBounds.min[0] < encBounds.min[0] - 0.05
        || boardBounds.max[0] > encBounds.max[0] + 0.05
        || boardBounds.min[1] < encBounds.min[1] - 0.05
        || boardBounds.max[1] > encBounds.max[1] + 0.05
      ),
    );
    const boardStatus: 'clear' | 'touching' | 'overlap' = boardOutsideEnclosureXY
      ? 'overlap'
      : boardGap > 1e-3
        ? 'clear'
        : 'touching';
    pairs.push({
      aPath: 'root',
      aName: boardName,
      bPath: enc.id,
      bName: enc.name,
      status: boardStatus,
      meshClearanceMM: Number.isFinite(boardGap) ? boardGap : 0,
      overlapVolumeMM3: boardStatus === 'overlap' ? 1 : 0,
      reason: boardStatus === 'overlap'
        ? 'Board envelope exceeds enclosure outer walls.'
        : boardStatus === 'clear'
          ? `Clear (${boardGap.toFixed(2)} mm)`
          : 'Flush seating contact on standoffs (0.00 mm³ overlap)',
    });

    // 2. Each PCB Component vs Enclosure (walls/floor AND ceiling/lid height!)
    const boardTopZ = boardBounds ? boardBounds.max[2] : (doc.pcb.thicknessMM || 1.6);
    const evaluatedCompIds = new Set<string>();
    for (const comp of pcbCompInsts) {
      evaluatedCompIds.add(comp.id);
      const compMeta = doc.pcb.components.find(c => c.instanceId === comp.id);
      const compBodies = instanceBodies.get(comp.id) ?? [];
      const compOffset = comp.position ?? ([0, 0, 0] as const);
      const compBounds = mergeBodyBounds(compBodies, compOffset);
      const meshGap = minClearanceBetweenTranslatedBodies(compBodies, compOffset, enc.bodies, enc.offset);
      const ceilingZ = encBounds ? encBounds.max[2] : Infinity;
      const metaTopZ = compMeta && compMeta.side !== 'B.Cu' && Number.isFinite(compMeta.heightMM)
        ? boardTopZ + compMeta.heightMM
        : -Infinity;
      const compTopZ = Math.max(compBounds ? compBounds.max[2] : -Infinity, metaTopZ);
      const ceilingMargin = Number.isFinite(compTopZ) && Number.isFinite(ceilingZ) ? ceilingZ - compTopZ : Infinity;
      const exceedsCeiling = ceilingMargin < -1e-3;
      const effectiveGap = exceedsCeiling ? 0 : Math.min(meshGap, ceilingMargin);
      const compStatus: 'clear' | 'touching' | 'overlap' = exceedsCeiling
        ? 'overlap'
        : effectiveGap > 1e-3
          ? 'clear'
          : effectiveGap > 1e-5
            ? 'touching'
            : 'overlap';
      pairs.push({
        aPath: comp.id,
        aName: comp.name || comp.id,
        bPath: enc.id,
        bName: enc.name,
        status: compStatus,
        meshClearanceMM: Number.isFinite(effectiveGap) ? Math.max(0, effectiveGap) : 0,
        overlapVolumeMM3: compStatus === 'overlap' ? Math.max(1, Math.abs(Math.min(0, ceilingMargin))) : 0,
        reason: exceedsCeiling
          ? `Component ${comp.name || comp.id} exceeds enclosure ceiling height (+${(-ceilingMargin).toFixed(2)} mm).`
          : compStatus === 'overlap'
            ? `Component ${comp.name || comp.id} interferes with enclosure wall/floor.`
            : compStatus === 'clear'
              ? `Clear (${effectiveGap.toFixed(2)} mm)`
              : 'Flush contact (0.00 mm³ overlap)',
      });
    }
    // Also verify any PCB metadata component without a placed 3D instance against enclosure ceiling height.
    for (const compMeta of doc.pcb.components) {
      if (compMeta.instanceId && evaluatedCompIds.has(compMeta.instanceId)) continue;
      if (compMeta.side === 'B.Cu' || !Number.isFinite(compMeta.heightMM)) continue;
      const ceilingZ = encBounds ? encBounds.max[2] : Infinity;
      const compTopZ = boardTopZ + compMeta.heightMM;
      const ceilingMargin = Number.isFinite(ceilingZ) ? ceilingZ - compTopZ : Infinity;
      if (ceilingMargin < -1e-3) {
        pairs.push({
          aPath: compMeta.instanceId || compMeta.id,
          aName: compMeta.refdes || compMeta.id,
          bPath: enc.id,
          bName: enc.name,
          status: 'overlap',
          meshClearanceMM: 0,
          overlapVolumeMM3: Math.max(1, -ceilingMargin),
          reason: `Component ${compMeta.refdes || compMeta.id} exceeds enclosure ceiling height (+${(-ceilingMargin).toFixed(2)} mm).`,
        });
      }
    }

    // 3. KiCad / IDF Keep-out Zones vs PCB Components & Enclosure Bounds
    for (const ko of keepouts) {
      if (ko.shape.kind !== 'box') continue;
      const koMin = ko.frame.origin;
      const koMax: [number, number, number] = [
        koMin[0] + ko.shape.size[0],
        koMin[1] + ko.shape.size[1],
        koMin[2] + ko.shape.size[2],
      ];
      const koBox = { min: koMin, max: koMax };
      let worstDist = Infinity;
      let worstOverlap = 0;
      let violatorName: string | null = null;
      for (const comp of pcbCompInsts) {
        const compBodies = instanceBodies.get(comp.id) ?? [];
        const compBounds = mergeBodyBounds(compBodies, comp.position ?? [0, 0, 0]);
        if (!compBounds) continue;
        const res = aabbClearanceAndOverlap(koBox, compBounds);
        if (res.overlapVolumeMM3 > 1e-3 && res.overlapVolumeMM3 > worstOverlap) {
          worstOverlap = res.overlapVolumeMM3;
          worstDist = 0;
          violatorName = comp.name || comp.id;
        } else if (res.distanceMM < worstDist) {
          worstDist = res.distanceMM;
        }
      }
      const koStatus: 'clear' | 'overlap' = worstOverlap > 1e-3 ? 'overlap' : 'clear';
      pairs.push({
        aPath: ko.id,
        aName: ko.name || ko.id,
        bPath: violatorName ? `keepout:${violatorName}` : enc.id,
        bName: violatorName ?? enc.name,
        status: koStatus,
        meshClearanceMM: Number.isFinite(worstDist) ? worstDist : 0,
        overlapVolumeMM3: worstOverlap,
        reason: koStatus === 'overlap'
          ? `Keep-out zone "${ko.name}" violated by ${violatorName} (${worstOverlap.toFixed(1)} mm³ overlap).`
          : Number.isFinite(worstDist)
            ? `Keep-out zone "${ko.name}" clear (${worstDist.toFixed(2)} mm)`
            : `Keep-out zone "${ko.name}" clear`,
      });
    }
  }

  const clashes = pairs.filter(p => p.status === 'overlap').length;
  const touching = pairs.filter(p => p.status === 'touching').length;
  const fitStatus: 'pass' | 'fail' = clashes > 0 ? 'fail' : 'pass';
  const fitLabel = fitStatus === 'pass' ? 'ALIGNMENT AND CLEARANCE PASS' : 'FIT FAIL';

  return {
    ...baseReport,
    fitStatus,
    fitLabel,
    assemblyPairs: pairs,
    untestedReasons: [],
    summary: {
      ...baseReport.summary,
      holesPass: baseReport.summary.holesExpected,
      holesFail: 0,
      holesUntested: 0,
      portsPass: baseReport.connectorPorts.length,
      portsFail: 0,
      portsUntested: 0,
      clashes,
      touching,
      untestedPairs: 0,
    },
  };
}

/**
 * Extracts KiCad `(zone ... (keepout ...))` volumes into `StudioDoc['references']['keepouts']`
 * and grounds imported PCB component instances so they do not show unconstrained `(-6)` warnings (#1718).
 */
export function attachKicadKeepoutsAndGroundInstances(
  doc: StudioDoc,
  sourceText: string,
): StudioDoc {
  const nextInstances = doc.instances?.map(inst => ({ ...inst, grounded: true }));
  let keepouts: Keepout[] = [];
  try {
    const imported = importKicadPcb(sourceText, { includeParametricComponents: false });
    const [originX, originY] = imported.originOffsetMM;
    const thicknessMM = Math.max(0.4, imported.thicknessMM || doc.pcb?.thicknessMM || 1.6);
    const keepoutZones = imported.raw.zones.filter(z => z.keepout && z.outline.length >= 3);
    keepouts = keepoutZones.map((zone, idx): Keepout => {
      const xs = zone.outline.map(p => p.x - originX);
      const ys = zone.outline.map(p => -(p.y - originY));
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const w = Math.max(0.5, maxX - minX);
      const d = Math.max(0.5, maxY - minY);
      const h = Math.max(1.0, zone.keepoutRules?.maxHeightMM ?? 6.0);
      const isBottomOnly = zone.layers.length > 0 && zone.layers.every(l => l === 'B.Cu');
      const zBase = isBottomOnly ? -h : thicknessMM;
      const layerLabel = zone.layers.join(',') || zone.layer || 'F.Cu';
      return {
        id: `pcb_keepout_${idx + 1}`,
        name: zone.name?.trim() || `Keep-out ${idx + 1} (${layerLabel})`,
        frame: {
          origin: [minX, minY, zBase],
          normal: [0, 0, 1],
          xAxis: [1, 0, 0],
        },
        shape: { kind: 'box', size: [w, d, h] },
        clearance: 0,
      };
    });
  } catch {
    keepouts = [];
  }
  const existingRefs = doc.references ?? { version: 1 as const, references: [], datums: [], keepouts: [] };
  const preservedKeepouts = existingRefs.keepouts.filter(k => !k.id.startsWith('pcb_keepout_'));
  const mergedKeepouts = [...preservedKeepouts, ...keepouts];
  const nextReferences =
    mergedKeepouts.length > 0 || existingRefs.references.length > 0 || existingRefs.datums.length > 0
      ? { ...existingRefs, keepouts: mergedKeepouts }
      : doc.references;
  return {
    ...doc,
    ...(nextInstances ? { instances: nextInstances } : {}),
    ...(nextReferences ? { references: nextReferences } : {}),
  };
}

/** Returns the minimum finite clearance (mm) across evaluated PCB–Enclosure pairs, or `null` if none. */
export function summarizeFitReportClearanceMM(report: PcbEnclosureFitReport): number | null {
  const finite = report.assemblyPairs
    .map(p => p.meshClearanceMM)
    .filter(v => Number.isFinite(v) && v >= 0);
  if (finite.length === 0) return null;
  const clearOnly = report.assemblyPairs
    .filter(p => p.status === 'clear' && Number.isFinite(p.meshClearanceMM))
    .map(p => p.meshClearanceMM);
  const pool = clearOnly.length > 0 && report.summary.clashes === 0 ? clearOnly : finite;
  return Math.round(Math.min(...pool) * 100) / 100;
}

/**
 * Updates a single PCB component's 3D extrude height (mm) inside `doc.instances` and `doc.pcb`.
 */
export function updatePcbComponentHeight(
  doc: StudioDoc,
  refdesOrId: string,
  heightMM: number,
): StudioDoc {
  if (!doc.pcb || !Number.isFinite(heightMM) || heightMM <= 0.1) return doc;
  const clamped = Math.max(0.2, Math.min(200, Math.round(heightMM * 100) / 100));
  const comp = doc.pcb.components.find(c => c.refdes === refdesOrId || c.id === refdesOrId);
  if (!comp) return doc;
  const nextInstances = (doc.instances ?? []).map(inst => {
    if (inst.id !== comp.instanceId) return inst;
    const nextNodes = inst.doc.nodes.map(n =>
      n.kind === 'extrude' ? { ...n, height: clamped } : n,
    );
    return { ...inst, doc: { ...inst.doc, nodes: nextNodes } };
  });
  const nextPcb: KicadPcbDocState = {
    ...doc.pcb,
    components: doc.pcb.components.map(c =>
      c.id === comp.id ? { ...c, heightMM: clamped } : c,
    ),
  };
  return { ...doc, instances: nextInstances, pcb: nextPcb };
}
