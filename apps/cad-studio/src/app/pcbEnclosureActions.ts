/**
 * Main-workspace ECAD Auto-Enclosure (`generatePcbEnclosureDraft`) &
 * PCB–Enclosure Fit Check (`checkPcbEnclosureFit`) helpers (#1500).
 */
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
import type { KicadPcbDocState, StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';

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

/**
 * Evaluates a `StudioDoc` (root + instances) and runs `@barocss/cad-model`'s
 * `checkPcbEnclosureFit` against the given `PcbEnclosureFitSpec`.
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
  return checkPcbEnclosureFit(doc, { rootBodies, instanceBodies }, fitSpec, null);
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
