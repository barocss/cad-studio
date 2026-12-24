/**
 * Lightweight IDF 2.0 / 3.0 (`.emn`, `.idf`) PCB board importer (#1500).
 *
 * Parses `.HEADER`, `.BOARD_OUTLINE`, `.DRILLED_HOLES`, `.PLACEMENT`, and
 * `.PLACE_KEEPOUT` / `.ROUTE_KEEPOUT` sections into an editable parametric `StudioDoc`
 * with `doc.pcb` metadata so the main PCB inspector, Auto-Enclosure generator,
 * and PCB–Enclosure Fit Check work seamlessly on IDF boards.
 */
import { emptyDoc, withIds, type KicadPcbDocState, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';

export interface IdfParsedHole {
  readonly id: string;
  readonly xMM: number;
  readonly yMM: number;
  readonly diameterMM: number;
  readonly plated: boolean;
}

export interface IdfParsedComponent {
  readonly refdes: string;
  readonly packageName: string;
  readonly partNumber: string;
  readonly xMM: number;
  readonly yMM: number;
  readonly rotationDeg: number;
  readonly side: 'TOP' | 'BOTTOM';
  readonly heightMM: number;
}

export interface IdfParsedKeepout {
  readonly id: string;
  readonly kind: 'place' | 'route';
  readonly side: string;
  readonly heightMM: number;
  readonly boundsMM: { readonly min: readonly [number, number]; readonly max: readonly [number, number] };
}

export interface IdfPcbImportResult {
  readonly doc: StudioDoc;
  readonly boardName: string;
  readonly widthMM: number;
  readonly heightMM: number;
  readonly thicknessMM: number;
  readonly holes: readonly IdfParsedHole[];
  readonly components: readonly IdfParsedComponent[];
  readonly keepouts: readonly IdfParsedKeepout[];
}

function tokenizeIdfLine(line: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuote = !inQuote;
      continue;
    }
    if (!inQuote && /\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

export function importIdfPcbDocument(source: string, options: { readonly fileName?: string } = {}): IdfPcbImportResult {
  const lines = source
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith('#'));

  let section = '';
  let unitScale = 1; // MM default; THOU -> 0.0254
  let boardName = (options.fileName ?? 'idf_board').replace(/\.(emn|idf|emp)$/i, '').trim() || 'idf_board';
  let thicknessMM = 1.6;
  const outlinePts: [number, number][] = [];
  const holes: IdfParsedHole[] = [];
  const components: IdfParsedComponent[] = [];
  const keepouts: IdfParsedKeepout[] = [];
  let outlineReadThickness = false;
  let pendingPlacement: { packageName: string; partNumber: string; refdes: string } | null = null;
  let activeKeepout: { kind: 'place' | 'route'; side: string; heightMM: number; pts: [number, number][] } | null = null;

  for (const rawLine of lines) {
    if (rawLine.startsWith('.END_')) {
      if (activeKeepout && activeKeepout.pts.length >= 3) {
        const xs = activeKeepout.pts.map(p => p[0]);
        const ys = activeKeepout.pts.map(p => p[1]);
        keepouts.push({
          id: `ko_${keepouts.length}`,
          kind: activeKeepout.kind,
          side: activeKeepout.side,
          heightMM: activeKeepout.heightMM,
          boundsMM: {
            min: [Math.min(...xs), Math.min(...ys)],
            max: [Math.max(...xs), Math.max(...ys)],
          },
        });
      }
      activeKeepout = null;
      pendingPlacement = null;
      section = '';
      continue;
    }
    if (rawLine.startsWith('.')) {
      section = rawLine.toUpperCase();
      outlineReadThickness = false;
      pendingPlacement = null;
      if (section === '.PLACE_KEEPOUT' || section === '.ROUTE_KEEPOUT') {
        activeKeepout = {
          kind: section === '.PLACE_KEEPOUT' ? 'place' : 'route',
          side: 'TOP',
          heightMM: 5,
          pts: [],
        };
      }
      continue;
    }

    const toks = tokenizeIdfLine(rawLine);
    if (toks.length === 0) continue;

    if (section === '.HEADER') {
      if (toks.some(t => t.toUpperCase() === 'THOU')) unitScale = 0.0254;
      if (toks.some(t => t.toUpperCase() === 'MM')) unitScale = 1;
      if (toks[0] && toks[0].toUpperCase() !== 'BOARD_FILE' && !/^\d/.test(toks[0]) && toks.length >= 2) {
        const candidate = toks[0].trim();
        if (candidate && candidate.toUpperCase() !== 'MM' && candidate.toUpperCase() !== 'THOU') {
          boardName = candidate;
        }
      }
    } else if (section === '.BOARD_OUTLINE') {
      if (!outlineReadThickness && toks.length <= 2) {
        const tVal = Number(toks[toks.length - 1]);
        if (Number.isFinite(tVal) && tVal > 0) {
          thicknessMM = Math.max(0.2, tVal * unitScale);
          outlineReadThickness = true;
          continue;
        }
      }
      if (toks.length >= 3) {
        const x = Number(toks[1]) * unitScale;
        const y = Number(toks[2]) * unitScale;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          outlinePts.push([x, y]);
        }
      }
    } else if (section === '.DRILLED_HOLES') {
      if (toks.length >= 3) {
        const dia = Number(toks[0]) * unitScale;
        const x = Number(toks[1]) * unitScale;
        const y = Number(toks[2]) * unitScale;
        const plated = (toks[3] ?? '').toUpperCase() !== 'NPTH';
        if (Number.isFinite(dia) && dia > 0.1 && Number.isFinite(x) && Number.isFinite(y)) {
          holes.push({ id: `idf_hole_${holes.length}`, xMM: x, yMM: y, diameterMM: dia, plated });
        }
      }
    } else if (section === '.PLACEMENT') {
      if (!pendingPlacement && toks.length >= 3) {
        pendingPlacement = {
          packageName: toks[0],
          partNumber: toks[1],
          refdes: toks[2],
        };
      } else if (pendingPlacement && toks.length >= 4) {
        const x = Number(toks[0]) * unitScale;
        const y = Number(toks[1]) * unitScale;
        const rot = Number(toks[3]) || 0;
        const side = (toks[4] ?? 'TOP').toUpperCase() === 'BOTTOM' ? 'BOTTOM' : 'TOP';
        if (Number.isFinite(x) && Number.isFinite(y)) {
          components.push({
            refdes: pendingPlacement.refdes,
            packageName: pendingPlacement.packageName,
            partNumber: pendingPlacement.partNumber,
            xMM: x,
            yMM: y,
            rotationDeg: rot,
            side,
            heightMM: 3.0,
          });
        }
        pendingPlacement = null;
      }
    } else if ((section === '.PLACE_KEEPOUT' || section === '.ROUTE_KEEPOUT') && activeKeepout) {
      if (toks.length <= 2 && Number.isFinite(Number(toks[toks.length - 1]))) {
        activeKeepout.side = toks[0] || 'TOP';
        const h = Number(toks[toks.length - 1]) * unitScale;
        if (Number.isFinite(h) && h > 0) activeKeepout.heightMM = h;
      } else if (toks.length >= 3) {
        const x = Number(toks[1]) * unitScale;
        const y = Number(toks[2]) * unitScale;
        if (Number.isFinite(x) && Number.isFinite(y)) activeKeepout.pts.push([x, y]);
      }
    }
  }

  let minX = 0;
  let minY = 0;
  let maxX = 60;
  let maxY = 40;
  if (outlinePts.length >= 3) {
    minX = Math.min(...outlinePts.map(p => p[0]));
    maxX = Math.max(...outlinePts.map(p => p[0]));
    minY = Math.min(...outlinePts.map(p => p[1]));
    maxY = Math.max(...outlinePts.map(p => p[1]));
  }
  const widthMM = Math.max(5, maxX - minX);
  const heightMM = Math.max(5, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const nodes: StudioDoc['nodes'] = [
    {
      kind: 'sketch',
      profile: 'rectangle',
      min: [-widthMM / 2, -heightMM / 2],
      max: [widthMM / 2, heightMM / 2],
    },
    {
      kind: 'extrude',
      sketch: 0,
      height: thicknessMM,
    },
  ];

  const instances: PartInstance[] = [];
  const pcbComponents: Array<KicadPcbDocState['components'][number]> = [];
  for (let i = 0; i < components.length; i++) {
    const c = components[i];
    const instId = `pcb_comp_${c.refdes.replace(/[^A-Za-z0-9_-]/g, '_') || i}`;
    const localX = c.xMM - cx;
    const localY = c.yMM - cy;
    const compDoc = withIds({
      ...emptyDoc(),
      nodes: [
        { kind: 'sketch', profile: 'rectangle', min: [-3, -3], max: [3, 3] },
        { kind: 'extrude', sketch: 0, height: c.heightMM },
      ],
      bodies: { b1: { name: c.refdes, color: '#3b4252' } },
    });
    instances.push({
      id: instId,
      name: `${c.refdes} · ${c.partNumber || c.packageName}`,
      doc: compDoc,
      position: [localX, localY, c.side === 'BOTTOM' ? -c.heightMM : thicknessMM],
      rotation: [0, 0, c.rotationDeg],
    });
    pcbComponents.push({
      id: c.refdes,
      refdes: c.refdes,
      value: c.partNumber || c.packageName,
      footprint: c.packageName,
      side: c.side === 'BOTTOM' ? 'B.Cu' : 'F.Cu',
      sourceKind: 'parametric',
      instanceId: instId,
      positionMM: [localX, localY, c.side === 'BOTTOM' ? 0 : thicknessMM],
      angleDeg: c.rotationDeg,
      heightMM: c.heightMM,
    });
  }

  const pcb: KicadPcbDocState = {
    version: 1,
    fileName: options.fileName ?? `${boardName}.emn`,
    sourceDigest: `idf:${boardName}:${widthMM.toFixed(2)}x${heightMM.toFixed(2)}`,
    titleBlock: { title: boardName, revision: 'IDF', comments: [] },
    textVariables: {},
    thicknessMM,
    originOffsetMM: [cx, cy],
    boardBoundsMM: {
      min: [-widthMM / 2, -heightMM / 2, 0],
      max: [widthMM / 2, heightMM / 2, thicknessMM],
    },
    boardSketchNodeIndex: 0,
    boardEndNodeIndex: 1,
    boardBodyKey: 'b1',
    drills: {
      includeCutouts: true,
      includeCastellations: true,
      includeNpThruHoles: true,
      includeThruHoles: true,
      includeVias: false,
    },
    layers: [
      { name: 'F.Cu', kind: 'copper', zMM: thicknessMM, visible: true, opacity: 0.9, color: [0.82, 0.56, 0.22] },
      { name: 'B.Cu', kind: 'copper', zMM: 0, visible: true, opacity: 0.9, color: [0.22, 0.52, 0.82] },
      { name: 'Edge.Cuts', kind: 'edge', zMM: thicknessMM / 2, visible: true, opacity: 1, color: [0.92, 0.82, 0.24] },
    ],
    holes: holes.map(h => ({
      id: h.id,
      kind: h.plated ? 'thru_hole' : 'np_thru_hole',
      shape: 'circle' as const,
      centerMM: [h.xMM - cx, h.yMM - cy] as [number, number],
      diameterMM: h.diameterMM,
      sizeMM: [h.diameterMM, h.diameterMM] as [number, number],
      angleDeg: 0,
      castellated: false,
      selected: true,
      tag: h.id,
    })),
    components: pcbComponents,
    xRaySubstrate: false,
  };

  const doc = withIds({
    ...emptyDoc(),
    nodes,
    bodies: { b1: { name: boardName, color: '#186b42' } },
    instances,
    pcb,
  });

  return {
    doc,
    boardName,
    widthMM,
    heightMM,
    thicknessMM,
    holes,
    components,
    keepouts,
  };
}
