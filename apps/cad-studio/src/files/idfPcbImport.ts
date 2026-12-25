/**
 * Lightweight IDF 2.0 / 3.0 (`.emn`, `.idf`) PCB board importer (#1500).
 *
 * Parses `.HEADER`, `.BOARD_OUTLINE`, `.DRILLED_HOLES`, `.PLACEMENT`, and
 * `.PLACE_KEEPOUT` / `.ROUTE_KEEPOUT` sections into an editable parametric `StudioDoc`
 * with `doc.pcb` metadata so the main PCB inspector, Auto-Enclosure generator,
 * and PCB–Enclosure Fit Check work seamlessly on IDF boards.
 */
import { emptyDoc, withIds, type KicadPcbDocState, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';

type IdfLoopSeg =
  | { readonly kind: 'line'; readonly start: [number, number] }
  | { readonly kind: 'arc'; readonly start: [number, number]; readonly center: [number, number]; readonly direction: 'ccw' | 'cw' };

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

interface IdfOutlineVertex {
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
}

interface ParsedIdfLoop {
  readonly segments: IdfLoopSeg[];
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

const IDF_PT_EPS = 1e-5;

function makeCircleLoopSegments(cx: number, cy: number, radius: number, direction: 'ccw' | 'cw' = 'ccw'): IdfLoopSeg[] {
  return [
    { kind: 'arc', start: [cx + radius, cy], center: [cx, cy], direction },
    { kind: 'arc', start: [cx - radius, cy], center: [cx, cy], direction },
  ];
}

function buildIdfLoopSegments(vertices: readonly IdfOutlineVertex[]): ParsedIdfLoop | null {
  if (vertices.length < 2) return null;

  // IDF 2.0 / 3.0 circular loop: 2 records — center (angle 0) + circumference point (angle ±360).
  if (vertices.length === 2 && Math.abs(vertices[1].angleDeg) >= 359.999) {
    const cx = vertices[0].x;
    const cy = vertices[0].y;
    const radius = Math.hypot(vertices[1].x - cx, vertices[1].y - cy);
    if (!Number.isFinite(radius) || radius <= 1e-4) return null;
    const direction: 'ccw' | 'cw' = vertices[1].angleDeg < 0 ? 'cw' : 'ccw';
    return {
      segments: makeCircleLoopSegments(cx, cy, radius, direction),
      minX: cx - radius,
      minY: cy - radius,
      maxX: cx + radius,
      maxY: cy + radius,
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  const segments: IdfLoopSeg[] = [];
  const pushEdge = (p0: IdfOutlineVertex, p1: IdfOutlineVertex, angleDeg: number) => {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const chord = Math.hypot(dx, dy);
    if (chord <= IDF_PT_EPS) return;
    expand(p0.x, p0.y);
    expand(p1.x, p1.y);
    if (Math.abs(angleDeg) > 1e-4 && Math.abs(angleDeg) < 359.999) {
      const theta = (angleDeg * Math.PI) / 180;
      const halfSin = Math.sin(theta / 2);
      const halfCos = Math.cos(theta / 2);
      if (Math.abs(halfSin) > 1e-9) {
        const h = (chord * 0.5 * halfCos) / halfSin;
        const nx = -dy / chord;
        const ny = dx / chord;
        const arcCx = (p0.x + p1.x) * 0.5 + h * nx;
        const arcCy = (p0.y + p1.y) * 0.5 + h * ny;
        const radius = Math.hypot(p0.x - arcCx, p0.y - arcCy);
        const a0 = Math.atan2(p0.y - arcCy, p0.x - arcCx);
        const cardinals = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
        for (const ca of cardinals) {
          let delta = ca - a0;
          if (theta > 0) {
            while (delta < 0) delta += Math.PI * 2;
            while (delta >= Math.PI * 2) delta -= Math.PI * 2;
            if (delta > 0 && delta < theta) {
              expand(arcCx + radius * Math.cos(ca), arcCy + radius * Math.sin(ca));
            }
          } else {
            while (delta > 0) delta -= Math.PI * 2;
            while (delta <= -Math.PI * 2) delta += Math.PI * 2;
            if (delta < 0 && delta > theta) {
              expand(arcCx + radius * Math.cos(ca), arcCy + radius * Math.sin(ca));
            }
          }
        }
        segments.push({
          kind: 'arc',
          start: [p0.x, p0.y],
          center: [arcCx, arcCy],
          direction: angleDeg > 0 ? 'ccw' : 'cw',
        });
        return;
      }
    }
    segments.push({ kind: 'line', start: [p0.x, p0.y] });
  };

  for (let i = 1; i < vertices.length; i++) {
    pushEdge(vertices[i - 1], vertices[i], vertices[i].angleDeg);
  }
  const first = vertices[0];
  const last = vertices[vertices.length - 1];
  if (Math.hypot(last.x - first.x, last.y - first.y) > IDF_PT_EPS) {
    pushEdge(last, first, 0);
  }

  if (segments.length < 2 || !Number.isFinite(minX)) return null;
  if (segments.length === 2 && segments.every(s => s.kind === 'line')) return null;

  return { segments, minX, minY, maxX, maxY };
}

function translateLoopSegments(segments: readonly IdfLoopSeg[], dx: number, dy: number): IdfLoopSeg[] {
  return segments.map(seg =>
    seg.kind === 'arc'
      ? {
          kind: 'arc',
          start: [seg.start[0] + dx, seg.start[1] + dy],
          center: [seg.center[0] + dx, seg.center[1] + dy],
          direction: seg.direction,
        }
      : {
          kind: 'line',
          start: [seg.start[0] + dx, seg.start[1] + dy],
        },
  );
}

function parseIdfPlacementRecord(
  toks: readonly string[],
  unitScale: number,
): { xMM: number; yMM: number; zOffsetMM: number; rotationDeg: number; side: 'TOP' | 'BOTTOM' } | null {
  if (toks.length < 4) return null;
  const xMM = Number(toks[0]) * unitScale;
  const yMM = Number(toks[1]) * unitScale;
  if (!Number.isFinite(xMM) || !Number.isFinite(yMM)) return null;

  const tok3Upper = (toks[3] ?? '').toUpperCase();
  const tok4Upper = (toks[4] ?? '').toUpperCase();

  // IDF 2.0: <X> <Y> <ROT> <SIDE> [STATUS]
  if (tok3Upper === 'TOP' || tok3Upper === 'BOTTOM') {
    const rot = Number(toks[2]);
    return {
      xMM,
      yMM,
      zOffsetMM: 0,
      rotationDeg: Number.isFinite(rot) ? rot : 0,
      side: tok3Upper === 'BOTTOM' ? 'BOTTOM' : 'TOP',
    };
  }

  // IDF 3.0: <X> <Y> <Z_OFFSET> <ROT> <SIDE> [STATUS]
  if (tok4Upper === 'TOP' || tok4Upper === 'BOTTOM') {
    const zRaw = Number(toks[2]);
    const rot = Number(toks[3]);
    return {
      xMM,
      yMM,
      zOffsetMM: Number.isFinite(zRaw) ? zRaw * unitScale : 0,
      rotationDeg: Number.isFinite(rot) ? rot : 0,
      side: tok4Upper === 'BOTTOM' ? 'BOTTOM' : 'TOP',
    };
  }

  // Fallback for partial records without explicit TOP/BOTTOM token
  const rot = Number(toks[3]);
  return {
    xMM,
    yMM,
    zOffsetMM: 0,
    rotationDeg: Number.isFinite(rot) ? rot : (Number.isFinite(Number(toks[2])) ? Number(toks[2]) : 0),
    side: 'TOP',
  };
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
  const outlineLoops = new Map<number, IdfOutlineVertex[]>();
  const holes: IdfParsedHole[] = [];
  const components: Array<IdfParsedComponent & { readonly zOffsetMM: number }> = [];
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
        const loopLabel = Math.trunc(Number(toks[0]));
        const x = Number(toks[1]) * unitScale;
        const y = Number(toks[2]) * unitScale;
        const rawAngle = toks.length >= 4 ? Number(toks[3]) : 0;
        const angleDeg = Number.isFinite(rawAngle) ? rawAngle : 0;
        if (Number.isFinite(loopLabel) && Number.isFinite(x) && Number.isFinite(y)) {
          let loop = outlineLoops.get(loopLabel);
          if (!loop) {
            loop = [];
            outlineLoops.set(loopLabel, loop);
          }
          loop.push({ x, y, angleDeg });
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
        const parsedPlacement = parseIdfPlacementRecord(toks, unitScale);
        if (parsedPlacement) {
          components.push({
            refdes: pendingPlacement.refdes,
            packageName: pendingPlacement.packageName,
            partNumber: pendingPlacement.partNumber,
            xMM: parsedPlacement.xMM,
            yMM: parsedPlacement.yMM,
            zOffsetMM: parsedPlacement.zOffsetMM,
            rotationDeg: parsedPlacement.rotationDeg,
            side: parsedPlacement.side,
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

  let outerLoopLabel: number | null = outlineLoops.has(0) ? 0 : null;
  let parsedOuter: ParsedIdfLoop | null = outerLoopLabel !== null ? buildIdfLoopSegments(outlineLoops.get(outerLoopLabel)!) : null;
  if (!parsedOuter) {
    for (const [label, verts] of outlineLoops) {
      const candidate = buildIdfLoopSegments(verts);
      if (candidate) {
        outerLoopLabel = label;
        parsedOuter = candidate;
        break;
      }
    }
  }

  let minX = 0;
  let minY = 0;
  let maxX = 60;
  let maxY = 40;
  if (parsedOuter) {
    minX = parsedOuter.minX;
    minY = parsedOuter.minY;
    maxX = parsedOuter.maxX;
    maxY = parsedOuter.maxY;
  }
  const widthMM = Math.max(0.5, maxX - minX);
  const heightMM = Math.max(0.5, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const outerSegments: IdfLoopSeg[] = parsedOuter
    ? translateLoopSegments(parsedOuter.segments, -cx, -cy)
    : [
        { kind: 'line', start: [-widthMM / 2, -heightMM / 2] },
        { kind: 'line', start: [widthMM / 2, -heightMM / 2] },
        { kind: 'line', start: [widthMM / 2, heightMM / 2] },
        { kind: 'line', start: [-widthMM / 2, heightMM / 2] },
      ];

  const sketchHoles: IdfLoopSeg[][] = [];
  for (const [label, verts] of outlineLoops) {
    if (label === outerLoopLabel) continue;
    const parsedCutout = buildIdfLoopSegments(verts);
    if (parsedCutout) {
      sketchHoles.push(translateLoopSegments(parsedCutout.segments, -cx, -cy));
    }
  }

  const emittedDrillCenters: Array<{ x: number; y: number; r: number }> = [];
  for (const h of holes) {
    const hx = h.xMM - cx;
    const hy = h.yMM - cy;
    const r = h.diameterMM / 2;
    if (r <= 0.05) continue;
    const duplicate = emittedDrillCenters.some(
      prev => Math.hypot(prev.x - hx, prev.y - hy) < 1e-3 && Math.abs(prev.r - r) < 1e-3,
    );
    if (duplicate) continue;
    emittedDrillCenters.push({ x: hx, y: hy, r });
    sketchHoles.push(makeCircleLoopSegments(hx, hy, r, 'ccw'));
  }

  const nodes: StudioDoc['nodes'] = [
    {
      kind: 'sketch',
      profile: 'loop',
      segments: outerSegments,
      ...(sketchHoles.length > 0 ? { holes: sketchHoles } : {}),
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
    const instZ = c.side === 'BOTTOM' ? -c.zOffsetMM - c.heightMM : thicknessMM + c.zOffsetMM;
    const metaZ = c.side === 'BOTTOM' ? -c.zOffsetMM : thicknessMM + c.zOffsetMM;
    instances.push({
      id: instId,
      name: `${c.refdes} · ${c.partNumber || c.packageName}`,
      doc: compDoc,
      position: [localX, localY, instZ],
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
      positionMM: [localX, localY, metaZ],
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
