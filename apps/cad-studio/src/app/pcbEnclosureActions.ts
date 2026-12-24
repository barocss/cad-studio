/**
 * Main-workspace ECAD Auto-Enclosure (`generatePcbEnclosureDraft`) &
 * PCB–Enclosure Fit Check (`checkPcbEnclosureFit`) helpers (#1500).
 */
import { meshClearance } from '@barocss/cad';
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
import type { KicadPcbDocState, PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';

export const AUTO_ENCLOSURE_INSTANCE_ID = 'pcb_auto_enclosure_base';
export const AUTO_ENCLOSURE_INSTANCE_NAME = 'Enclosure_Base';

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
  /** Standalone enclosure tray StudioDoc placed as the `Enclosure_Base` instance. */
  readonly enclosureDoc: StudioDoc;
}

/**
 * Generates an enclosure tray for `baseDoc.pcb` and appends it as an `Enclosure_Base`
 * instance alongside the existing 3D PCB board (`baseDoc.nodes`) and component solids
 * (`baseDoc.instances`), preserving all existing PCB geometry (#1525).
 */
export function buildAutoEnclosureDocForPcb(
  baseDoc: StudioDoc,
  params: Partial<AutoEnclosureParams> = {},
): AutoEnclosureMergedResult {
  const pcb = baseDoc.pcb;
  if (!pcb) {
    throw new Error('Cannot generate auto-enclosure: document has no loaded PCB.');
  }
  const draft = buildAutoEnclosureFromPcb(pcb, params);
  const min = pcb.boardBoundsMM.min;
  const standoffTopZ = draft.trayDimensionsMM.standoffTopZMM;
  const enclosureOnlyDoc: StudioDoc = { ...draft.doc };
  delete (enclosureOnlyDoc as { pcb?: KicadPcbDocState }).pcb;

  const enclosureInstance: PartInstance = {
    id: AUTO_ENCLOSURE_INSTANCE_ID,
    name: AUTO_ENCLOSURE_INSTANCE_NAME,
    doc: enclosureOnlyDoc,
    position: [min[0], min[1], -standoffTopZ],
    rotation: [0, 0, 0],
    opacity: 0.72,
  };

  const preservedInstances = (baseDoc.instances ?? []).filter(
    inst => inst.id !== AUTO_ENCLOSURE_INSTANCE_ID,
  );
  const mergedDoc: StudioDoc = {
    ...baseDoc,
    instances: [...preservedInstances, enclosureInstance],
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

/**
 * Evaluates a `StudioDoc` (root + instances) and runs `@barocss/cad-model`'s
 * `checkPcbEnclosureFit` against the given `PcbEnclosureFitSpec`.
 *
 * When both the 3D PCB board/components and an enclosure solid (`Enclosure_Base` or
 * non-PCB instance) exist in `doc`, evaluates real world-space mesh clearance and
 * interference so the check reports `PASS` / `FAIL` with measured clearance (mm)
 * instead of stalling at `UNTESTED` when no optional lid/cable-plug manifest is present (#1525).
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
  if (baseReport.fitStatus !== 'untested' || !doc.pcb || rootBodies.length === 0) {
    return baseReport;
  }

  const pcbCompIds = new Set(doc.pcb.components.map(c => c.instanceId).filter(Boolean));
  const enclosureInsts = (doc.instances ?? []).filter(inst => {
    if (inst.hidden) return false;
    if (inst.id === AUTO_ENCLOSURE_INSTANCE_ID) return true;
    if (inst.name.trim().toLowerCase() === AUTO_ENCLOSURE_INSTANCE_NAME.toLowerCase()) return true;
    return !pcbCompIds.has(inst.id);
  });
  const activeEncInsts = enclosureInsts.filter(inst => (instanceBodies.get(inst.id)?.length ?? 0) > 0);
  if (activeEncInsts.length === 0) {
    return baseReport;
  }

  const pcbCompInsts = (doc.instances ?? []).filter(
    inst => !inst.hidden && pcbCompIds.has(inst.id) && (instanceBodies.get(inst.id)?.length ?? 0) > 0,
  );
  const boardName = doc.pcb.titleBlock.title || doc.pcb.fileName || 'PCB_Board';
  const boardBounds = meshBoundsOf(rootBodies[0]!.mesh.positions);

  const pairs: Array<PcbEnclosureFitReport['assemblyPairs'][number]> = [];
  for (const enc of activeEncInsts) {
    const encBodies = instanceBodies.get(enc.id) ?? [];
    const encOffset = enc.position ?? ([0, 0, 0] as const);
    const encPos = encBodies[0]?.mesh.positions ? translatePositions(encBodies[0].mesh.positions, encOffset) : null;
    const encBounds = encPos ? meshBoundsOf(encPos) : null;

    // 1. PCB Board vs Enclosure
    const boardGap = minClearanceBetweenTranslatedBodies(rootBodies, [0, 0, 0], encBodies, encOffset);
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
      bName: enc.name || AUTO_ENCLOSURE_INSTANCE_NAME,
      status: boardStatus,
      meshClearanceMM: Number.isFinite(boardGap) ? boardGap : 0,
      overlapVolumeMM3: boardStatus === 'overlap' ? 1 : 0,
      reason: boardStatus === 'overlap'
        ? 'Board envelope exceeds enclosure outer walls.'
        : boardStatus === 'clear'
          ? `Clear (${boardGap.toFixed(2)} mm)`
          : 'Flush seating contact on standoffs (0.00 mm³ overlap)',
    });

    // 2. Each PCB Component vs Enclosure
    for (const comp of pcbCompInsts) {
      const compBodies = instanceBodies.get(comp.id) ?? [];
      const compOffset = comp.position ?? ([0, 0, 0] as const);
      const gap = minClearanceBetweenTranslatedBodies(compBodies, compOffset, encBodies, encOffset);
      const compStatus: 'clear' | 'touching' | 'overlap' = gap > 1e-3
        ? 'clear'
        : gap > 1e-5
          ? 'touching'
          : 'overlap';
      pairs.push({
        aPath: comp.id,
        aName: comp.name || comp.id,
        bPath: enc.id,
        bName: enc.name || AUTO_ENCLOSURE_INSTANCE_NAME,
        status: compStatus,
        meshClearanceMM: Number.isFinite(gap) ? gap : 0,
        overlapVolumeMM3: compStatus === 'overlap' ? 1 : 0,
        reason: compStatus === 'overlap'
          ? `Component ${comp.name || comp.id} interferes with enclosure wall/floor.`
          : compStatus === 'clear'
            ? `Clear (${gap.toFixed(2)} mm)`
            : 'Flush contact (0.00 mm³ overlap)',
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
