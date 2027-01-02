import {
  toSheet,
  type Mark,
  type Sheet,
  type SheetLayout,
  type SheetSection,
  type XY,
} from '@barocss/cad-model/drawing';
import type { StudioTranslateFn } from '../../i18n/StudioLocaleContext';

export interface SectionHatchOverride {
  readonly hidden?: boolean;
  /** Hatch line spacing in sheet mm (default ~2.5 mm). */
  readonly spacingMm?: number;
  /** Hatch line angle in degrees (default 45°). */
  readonly angleDeg?: number;
}

export interface BrokenOutSectionConfig {
  readonly enabled: boolean;
  /** Boundary center in section view model mm. */
  readonly centerU: number;
  readonly centerV: number;
  /** Approximate boundary radius in section view model mm. */
  readonly radiusMm: number;
}

export interface SectionPresentationEntry {
  readonly hatch?: SectionHatchOverride;
  readonly brokenOut?: BrokenOutSectionConfig;
}

export type SectionPresentationMap = Readonly<Record<string, SectionPresentationEntry>>;

type Box = readonly [number, number, number, number];

function boxesOverlap(a: Box, b: Box, pad = 0.8): boolean {
  return a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
}

function textBox(mark: Extract<Mark, { kind: 'text' }>): Box {
  const size = Math.max(2, mark.size);
  const w = Math.max(size * 0.9, mark.text.length * size * 0.65);
  const h = size * 1.15;
  const x0 = mark.anchor === 'start' ? mark.at[0] : mark.anchor === 'end' ? mark.at[0] - w : mark.at[0] - w / 2;
  return [x0, mark.at[1] - h, x0 + w, mark.at[1] + h * 0.25];
}

function markBox(mark: Mark): Box | null {
  if (mark.kind === 'text') return textBox(mark);
  if (mark.kind === 'line') {
    return [
      Math.min(mark.a[0], mark.b[0]),
      Math.min(mark.a[1], mark.b[1]),
      Math.max(mark.a[0], mark.b[0]),
      Math.max(mark.a[1], mark.b[1]),
    ];
  }
  if (mark.kind === 'polyline' && mark.points.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of mark.points) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
    return [x0, y0, x1, y1];
  }
  return null;
}

/** Generate a closed jagged freehand break-line loop around `(cx, cy)` with nominal radius `r` (sheet mm). */
export function buildBrokenOutLoop(cx: number, cy: number, r: number, samples = 24): XY[] {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || !Number.isFinite(samples) || samples < 3) {
    return [];
  }
  const pts: XY[] = [];
  const safeR = Math.max(2, r);
  const safeSamples = Math.floor(samples);
  for (let i = 0; i <= safeSamples; i++) {
    const t = (i / safeSamples) * Math.PI * 2;
    const ripple = 1 + 0.08 * Math.sin(t * 5) + 0.05 * Math.cos(t * 7);
    const rr = safeR * ripple;
    pts.push([cx + rr * Math.cos(t), cy + rr * Math.sin(t)]);
  }
  return pts;
}

/** Sutherland-Hodgman polygon clip against a convex-ish radial approximation (circle polygon) for hatch rings. */
function clipPointInsideRadius(pt: XY, cx: number, cy: number, r: number): boolean {
  return Math.hypot(pt[0] - cx, pt[1] - cy) <= r;
}

function clipRingToCircle(ring: readonly XY[], cx: number, cy: number, r: number): XY[] {
  if (ring.length < 3) return [];
  const clipped: XY[] = [];
  let anyInside = false;
  for (const pt of ring) {
    const dx = pt[0] - cx;
    const dy = pt[1] - cy;
    const d = Math.hypot(dx, dy);
    if (d <= r) {
      anyInside = true;
      clipped.push(pt);
    } else if (d > 1e-9) {
      clipped.push([cx + (dx / d) * r, cy + (dy / d) * r]);
    }
  }
  if (!anyInside) {
    // Check if the circle center lies inside the ring (e.g. broken-out pocket completely inside solid).
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const intersect = ((yi > cy) !== (yj > cy)) && (cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    if (!inside) return [];
    return buildBrokenOutLoop(cx, cy, r, 24).slice(0, -1);
  }
  return clipped;
}

function clipSegmentToRadius(a: XY, b: XY, cx: number, cy: number, r: number): [XY, XY] | null {
  const aIn = clipPointInsideRadius(a, cx, cy, r);
  const bIn = clipPointInsideRadius(b, cx, cy, r);
  if (aIn && bIn) return [a, b];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const fx = a[0] - cx;
  const fy = a[1] - cy;
  const A = dx * dx + dy * dy;
  if (A <= 1e-12) return aIn ? [a, b] : null;
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t0 = Math.max(0, Math.min(1, (-B - sqrtD) / (2 * A)));
  const t1 = Math.max(0, Math.min(1, (-B + sqrtD) / (2 * A)));
  if (t1 <= t0 + 1e-6) return null;
  return [
    [a[0] + t0 * dx, a[1] + t0 * dy],
    [a[0] + t1 * dx, a[1] + t1 * dy],
  ];
}

/**
 * Relocate parent-view detail callout letters (e.g. `B`) when they collide with cutting-plane arrows
 * or labels (e.g. `A–A`) on the same view, choosing the clearest of 8 compass positions around the crop boundary.
 */
function resolveDetailCalloutCollisions(groups: Sheet['groups']): Sheet['groups'] {
  // Collect obstacle boxes per parent view from section cutting-plane groups and dimensions.
  const obstaclesByView = new Map<string, Box[]>();
  for (const g of groups) {
    if (g.role === 'section' || g.role === 'dimension') {
      const viewKey = g.view ?? '';
      const list = obstaclesByView.get(viewKey) ?? [];
      for (const m of g.marks) {
        const b = markBox(m);
        if (b) list.push(b);
      }
      obstaclesByView.set(viewKey, list);
    }
  }
  const allSectionBoxes: Box[] = [];
  for (const g of groups) {
    if (g.role === 'section' && !g.view) {
      for (const m of g.marks) {
        const b = markBox(m);
        if (b) allSectionBoxes.push(b);
      }
    }
  }

  let changed = false;
  const nextGroups = groups.map(g => {
    // Parent-view detail callouts have `role === 'detail'`, an `id`, and a `view` that is NOT `detail:<id>`.
    if (g.role !== 'detail' || !g.id || !g.view || g.view.startsWith('detail:')) return g;
    const textIdx = g.marks.findIndex(m => m.kind === 'text' && m.text === g.id);
    if (textIdx < 0) return g;
    const labelMark = g.marks[textIdx] as Extract<Mark, { kind: 'text' }>;
    const obstacles = [...(obstaclesByView.get(g.view) ?? []), ...allSectionBoxes];
    if (!obstacles.length) return g;

    const currentBox = textBox(labelMark);
    const hasCollision = obstacles.some(ob => boxesOverlap(currentBox, ob, 1.2));
    if (!hasCollision) return g;

    // Derive boundary center and half-extents from the circle/rect mark in the same callout group.
    const boundary = g.marks[0];
    let cx = labelMark.at[0];
    let cy = labelMark.at[1];
    let rx = 5;
    let ry = 5;
    if (boundary?.kind === 'arc') {
      cx = boundary.center[0];
      cy = boundary.center[1];
      rx = Math.hypot(boundary.u[0], boundary.u[1]);
      ry = rx;
    } else if (boundary?.kind === 'polyline' && boundary.points.length >= 4) {
      const b = markBox(boundary);
      if (b) {
        cx = (b[0] + b[2]) * 0.5;
        cy = (b[1] + b[3]) * 0.5;
        rx = (b[2] - b[0]) * 0.5;
        ry = (b[3] - b[1]) * 0.5;
      }
    }

    const diag = Math.SQRT1_2;
    const pad = 1.5;
    const candidates: Array<{ at: XY; anchor: 'start' | 'middle' | 'end' }> = [
      { at: [cx + rx * diag + pad, cy - ry * diag - pad], anchor: 'start' },  // NE
      { at: [cx - rx * diag - pad, cy - ry * diag - pad], anchor: 'end' },    // NW
      { at: [cx + rx * diag + pad, cy + ry * diag + pad + labelMark.size], anchor: 'start' }, // SE
      { at: [cx - rx * diag - pad, cy + ry * diag + pad + labelMark.size], anchor: 'end' },   // SW
      { at: [cx, cy - ry - pad], anchor: 'middle' },                          // N
      { at: [cx, cy + ry + pad + labelMark.size], anchor: 'middle' },         // S
      { at: [cx + rx + pad, cy + labelMark.size * 0.35], anchor: 'start' },   // E
      { at: [cx - rx - pad, cy + labelMark.size * 0.35], anchor: 'end' },     // W
    ];

    let chosen: { at: XY; anchor: 'start' | 'middle' | 'end' } | null = null;
    let fewestHits = Infinity;
    for (const cand of candidates) {
      const probe: Extract<Mark, { kind: 'text' }> = { ...labelMark, at: cand.at, anchor: cand.anchor };
      const pb = textBox(probe);
      const hits = obstacles.reduce((acc, ob) => acc + (boxesOverlap(pb, ob, 1.2) ? 1 : 0), 0);
      if (hits < fewestHits) {
        fewestHits = hits;
        chosen = cand;
        if (hits === 0) break;
      }
    }

    if (!chosen) return g;
    changed = true;
    const nextMarks = g.marks.map((m, i) =>
      i === textIdx ? { ...labelMark, at: chosen!.at, anchor: chosen!.anchor } : m,
    );
    return { ...g, marks: nextMarks };
  });

  return changed ? nextGroups : groups;
}

const TITLE_BLOCK_LABEL_KEYS: Readonly<Record<string, Parameters<StudioTranslateFn>[0]>> = Object.freeze({
  TITLE: 'drawWs.titleBlock.title',
  SCALE: 'drawWs.titleBlock.scale',
  UNITS: 'drawWs.titleBlock.units',
  DATE: 'drawWs.titleBlock.date',
  REV: 'drawWs.titleBlock.rev',
  SHEET: 'drawWs.titleBlock.sheet',
  'THIRD ANGLE': 'drawWs.titleBlock.thirdAngle',
  'FIRST ANGLE': 'drawWs.titleBlock.firstAngle',
  ORGANIZATION: 'drawWs.titleBlock.organization',
  'DRAWING NUMBER': 'drawWs.titleBlock.drawingNumber',
  'DRAWN BY': 'drawWs.titleBlock.drawnBy',
  'CHECKED BY': 'drawWs.titleBlock.checkedBy',
  MATERIAL: 'drawWs.titleBlock.material',
  FINISH: 'drawWs.titleBlock.finish',
});

const VIEW_CAPTION_KEYS: Readonly<Record<string, Parameters<StudioTranslateFn>[0]>> = Object.freeze({
  TOP: 'drawWs.caption.top',
  FRONT: 'drawWs.caption.front',
  RIGHT: 'drawWs.caption.right',
  ISOMETRIC: 'drawWs.caption.iso',
  DIMETRIC: 'drawWs.caption.dimetric',
  TRIMETRIC: 'drawWs.caption.trimetric',
  'FLAT PATTERN': 'drawWs.caption.flatPattern',
});

const BOM_HEADER_KEYS: Readonly<Record<string, Parameters<StudioTranslateFn>[0]>> = Object.freeze({
  'NO.': 'drawWs.bom.colNo',
  ITEM: 'drawWs.bom.colItem',
  QTY: 'drawWs.bom.colQty',
  MATERIAL: 'drawWs.bom.colMaterial',
  ROW: 'drawWs.bom.colRow',
  SOURCE: 'drawWs.bom.colSource',
  BOUGHT: 'drawWs.bom.colBought',
  'BEND TABLE': 'drawWs.bendTable.title',
  BENDS: 'drawWs.bendTable.title',
  'NOT AVAILABLE': 'drawWs.table.notAvailable',
  BEND: 'drawWs.bendTable.colBend',
  DIR: 'drawWs.bendTable.colDir',
  ANGLE: 'drawWs.bendTable.colAngle',
  'BEND ANGLE': 'drawWs.bendTable.colAngle',
  INCLUDED: 'drawWs.bendTable.colIncluded',
  'TABLE ROWS': 'drawWs.bendTable.colTableRows',
  UP: 'flatPattern.direction.up',
  DOWN: 'flatPattern.direction.down',
});

/** Localizes hole/counterbore/countersink/depth callout tokens (`THRU`, `CBORE`, `CSK`, `× d DEEP`) (#2018). */
function localizeDrawingHoleCalloutText(raw: string, t: StudioTranslateFn): string {
  if (!raw || !/\b(?:THRU|CBORE|CSK|DEEP)\b/.test(raw)) return raw;
  return raw
    .replace(/\bTHRU\b/g, t('drawWs.dim.thru'))
    .replace(/\bCBORE\b/g, t('drawWs.dim.cbore'))
    .replace(/\bCSK\b/g, t('drawWs.dim.csk'))
    .replace(/×\s*([0-9]+(?:\.[0-9]+)?)\s*DEEP\b/g, (_m, depth: string) => t('drawWs.dim.deep', { depth }));
}

/**
 * Shifts view caption labels (`role === 'label'`, e.g. `TOP` / `평면도`) clear when their bounding box
 * overlaps a dimension label or dimension line (`role === 'dimension'`, e.g. front view `40` dimension) (#2018).
 */
function resolveViewCaptionDimensionCollisions(groups: Sheet['groups']): Sheet['groups'] {
  const dimBoxes: Box[] = [];
  const viewBoxes = new Map<string, Box>();
  for (const g of groups) {
    if (g.role === 'dimension') {
      for (const m of g.marks) {
        const b = markBox(m);
        if (b) dimBoxes.push(b);
      }
    } else if (g.role === 'view' && g.view) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const m of g.marks) {
        const b = markBox(m);
        if (!b) continue;
        if (b[0] < x0) x0 = b[0];
        if (b[1] < y0) y0 = b[1];
        if (b[2] > x1) x1 = b[2];
        if (b[3] > y1) y1 = b[3];
      }
      if (Number.isFinite(x0)) viewBoxes.set(g.view, [x0, y0, x1, y1]);
    }
  }
  if (dimBoxes.length === 0) return groups;

  let changed = false;
  const next = groups.map(g => {
    if (g.role !== 'label') return g;
    let groupChanged = false;
    const vBox = g.view ? viewBoxes.get(g.view) : undefined;
    const nextMarks = g.marks.map(m => {
      if (m.kind !== 'text') return m;
      const curBox = textBox(m);
      if (!dimBoxes.some(db => boxesOverlap(curBox, db, 1.0))) return m;

      const candidates: XY[] = [];
      // Candidate 1..3: shift downward below the colliding dimension(s)
      for (const dy of [4.5, 7.5, 10.5]) {
        candidates.push([m.at[0], m.at[1] + dy]);
      }
      // Candidate 4: place cleanly above the view's top edge (ideal for TOP / 평면도 sitting above FRONT on A3 1:1)
      if (vBox) {
        candidates.push([m.at[0], Math.max(6, vBox[1] - 2.8)]);
        candidates.push([vBox[0] - 8, vBox[3] + 4.5]);
      }
      // Candidate 5..8: horizontal nudge away from centered dimension callout
      candidates.push(
        [m.at[0] - 16, m.at[1]],
        [m.at[0] + 16, m.at[1]],
        [m.at[0] - 24, m.at[1]],
        [m.at[0] + 24, m.at[1]],
      );

      for (const candAt of candidates) {
        const probe: Extract<Mark, { kind: 'text' }> = { ...m, at: candAt };
        const pb = textBox(probe);
        const hitsDim = dimBoxes.some(db => boxesOverlap(pb, db, 0.9));
        const hitsOwnView = vBox ? boxesOverlap(pb, vBox, 0.4) : false;
        if (!hitsDim && !hitsOwnView) {
          groupChanged = true;
          return probe;
        }
      }
      return m;
    });
    if (groupChanged) {
      changed = true;
      return { ...g, marks: nextMarks };
    }
    return g;
  });
  return changed ? next : groups;
}

/**
 * Moves linear dimension lines/labels that intersect a parent view's detail callout circle (e.g.
 * height dim `12` crossing detail circle `B` on the right edge of `front` view) outward so the
 * detail circle stays unobstructed (#1768).
 */
export function resolveDetailCircleDimensionCollisions(groups: Sheet['groups']): Sheet['groups'] {
  type Circle = { view: string; cx: number; cy: number; r: number };
  const circles: Circle[] = [];
  for (const g of groups) {
    if (g.role !== 'detail' || !g.id || !g.view || g.view.startsWith('detail:')) continue;
    const b = g.marks[0];
    if (b?.kind === 'arc') {
      circles.push({ view: g.view, cx: b.center[0], cy: b.center[1], r: Math.hypot(b.u[0], b.u[1]) });
    } else if (b?.kind === 'polyline' && b.points.length >= 4) {
      const box = markBox(b);
      if (box) {
        circles.push({
          view: g.view,
          cx: (box[0] + box[2]) * 0.5,
          cy: (box[1] + box[3]) * 0.5,
          r: Math.max((box[2] - box[0]) * 0.5, (box[3] - box[1]) * 0.5),
        });
      }
    }
  }
  if (!circles.length) return groups;

  let changed = false;
  const next = groups.map(g => {
    if (g.role !== 'dimension' || !g.view) return g;
    const viewCircles = circles.filter(c => c.view === g.view);
    if (!viewCircles.length) return g;
    // Detect the dimension line segment (vertical or horizontal line between two arrowheads).
    const dimLine = g.marks.find(m => m.kind === 'line' && m.role !== 'extension');
    if (!dimLine || dimLine.kind !== 'line') return g;
    const isVert = Math.abs(dimLine.a[0] - dimLine.b[0]) < 0.05 && Math.abs(dimLine.a[1] - dimLine.b[1]) > 1;
    const isHoriz = Math.abs(dimLine.a[1] - dimLine.b[1]) < 0.05 && Math.abs(dimLine.a[0] - dimLine.b[0]) > 1;
    if (!isVert && !isHoriz) return g;

    let shiftX = 0;
    let shiftY = 0;
    const pad = 2.8;
    for (const c of viewCircles) {
      if (isVert) {
        const lx = dimLine.a[0];
        const y0 = Math.min(dimLine.a[1], dimLine.b[1]);
        const y1 = Math.max(dimLine.a[1], dimLine.b[1]);
        if (Math.abs(lx - c.cx) < c.r + 1.2 && y1 >= c.cy - c.r - 1 && y0 <= c.cy + c.r + 1) {
          const dir = lx >= c.cx ? 1 : -1;
          const targetX = c.cx + dir * (c.r + pad);
          const dx = targetX - lx;
          if (Math.abs(dx) > Math.abs(shiftX)) shiftX = dx;
        }
      } else {
        const ly = dimLine.a[1];
        const x0 = Math.min(dimLine.a[0], dimLine.b[0]);
        const x1 = Math.max(dimLine.a[0], dimLine.b[0]);
        if (Math.abs(ly - c.cy) < c.r + 1.2 && x1 >= c.cx - c.r - 1 && x0 <= c.cx + c.r + 1) {
          const dir = ly >= c.cy ? 1 : -1;
          const targetY = c.cy + dir * (c.r + pad);
          const dy = targetY - ly;
          if (Math.abs(dy) > Math.abs(shiftY)) shiftY = dy;
        }
      }
    }
    if (Math.abs(shiftX) < 0.1 && Math.abs(shiftY) < 0.1) return g;
    changed = true;
    const shiftedMarks = g.marks.map(m => {
      if (m.kind === 'text') return { ...m, at: [m.at[0] + shiftX, m.at[1] + shiftY] as XY };
      if (m.kind === 'line') {
        if (m.role === 'extension') {
          // Extend only the outer endpoint meeting the shifted dimension line.
          const dA = isVert ? Math.abs(m.a[0] - dimLine.a[0]) : Math.abs(m.a[1] - dimLine.a[1]);
          const dB = isVert ? Math.abs(m.b[0] - dimLine.a[0]) : Math.abs(m.b[1] - dimLine.a[1]);
          if (dB <= dA) return { ...m, b: [m.b[0] + shiftX, m.b[1] + shiftY] as XY };
          return { ...m, a: [m.a[0] + shiftX, m.a[1] + shiftY] as XY };
        }
        return { ...m, a: [m.a[0] + shiftX, m.a[1] + shiftY] as XY, b: [m.b[0] + shiftX, m.b[1] + shiftY] as XY };
      }
      if (m.kind === 'polyline') {
        return { ...m, points: m.points.map(p => [p[0] + shiftX, p[1] + shiftY] as XY) };
      }
      return m;
    });
    return { ...g, marks: shiftedMarks };
  });
  return changed ? next : groups;
}

function truncateSvgCellText(text: string, maxWidthPx: number, fontSizePx: number): string {
  if (!text || !(maxWidthPx > 4)) return text;
  const est = (s: string) => drawingTextWidth(s, fontSizePx) * 0.92;
  if (est(text) <= maxWidthPx) return text;
  let out = text;
  while (out.length > 3 && est(`${out}…`) > maxWidthPx) {
    out = out.slice(0, -1);
  }
  return out.length < text.length ? `${out.trimEnd()}…` : text;
}

/**
 * Prevents ISO 128 BOM `PART NO.` text from overlapping `DESCRIPTION` by computing available
 * column widths from the vertical divider lines inside `<g data-role="bom">` and truncating
 * cells cleanly, and clamps any `<g data-view="...">` whose drawn paths extend past the sheet
 * `<rect data-role="border">` inward (#1768).
 */
export function fixProductionSheetBomAndBalloonsSvg(
  svg: string,
  bom?: readonly { readonly item?: string; readonly itemNumber?: string; readonly quantity?: number }[],
  t?: StudioTranslateFn,
): string {
  if (!svg) return svg;
  let out = svg;

  // 1. BOM column text clipping / overlap guard & localized headers
  out = out.replace(/<g data-role="bom"[^>]*>[\s\S]*?<\/g>/, bomGroup => {
    const outerRect = /<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" fill="none"/.exec(bomGroup);
    if (!outerRect) return bomGroup;
    const bx = Number(outerRect[1]);
    const bw = Number(outerRect[3]);
    const colXs = [bx];
    const vLineRe = /<line x1="([\d.-]+)" y1="([\d.-]+)" x2="\1" y2="([\d.-]+)" stroke="#475569"/g;
    let m: RegExpExecArray | null;
    while ((m = vLineRe.exec(bomGroup)) !== null) {
      const cx = Number(m[1]);
      if (Number.isFinite(cx) && cx > bx + 1 && cx < bx + bw - 1) colXs.push(cx);
    }
    colXs.sort((a, b) => a - b);
    colXs.push(bx + bw);
    const colBounds: Array<{ start: number; width: number }> = [];
    for (let i = 0; i < colXs.length - 1; i++) {
      colBounds.push({ start: colXs[i]!, width: colXs[i + 1]! - colXs[i]! });
    }
    return bomGroup.replace(/<text x="([\d.-]+)"([^>]*)font-size="([\d.-]+)"([^>]*)>([^<]*)<\/text>/g, (full, xStr: string, a1: string, fsStr: string, a2: string, rawText: string) => {
      const tx = Number(xStr);
      const fs = Number(fsStr) || 8;
      const col = colBounds.find(cb => tx >= cb.start - 1 && tx < cb.start + cb.width - 1);
      if (!col) return full;
      let label = rawText;
      if (t) {
        const upper = rawText.trim().toUpperCase();
        const hk = BOM_HEADER_KEYS[upper];
        if (hk) label = t(hk);
        else if (/^MASS\s*\(([^)]+)\)$/i.test(rawText.trim())) {
          const u = /^MASS\s*\(([^)]+)\)$/i.exec(rawText.trim())![1]!;
          label = t('drawWs.bom.colMass', { unit: u });
        }
      }
      const avail = Math.max(8, col.width - (tx - col.start) - 4);
      const fitted = truncateSvgCellText(label, avail, fs);
      return `<text x="${xStr}"${a1}font-size="${fsStr}"${a2}>${fitted}</text>`;
    });
  });

  // 2. Balloon quantity badges (`×2`, etc.) and interactive drag affordance
  if (bom?.length) {
    const qtyByItem = new Map<string, number>();
    bom.forEach((row, idx) => {
      const key = String(row.item ?? row.itemNumber ?? idx + 1);
      if (typeof row.quantity === 'number' && row.quantity > 1) qtyByItem.set(key, row.quantity);
    });
    out = out.replace(/<g data-balloon="([^"]+)" data-view="([^"]+)">([\s\S]*?)<\/g>/g, (_full, item: string, view: string, inner: string) => {
      const qty = qtyByItem.get(item);
      const circleMatch = /<circle cx="([\d.-]+)" cy="([\d.-]+)" r="([\d.-]+)" fill="#ffffff"/.exec(inner);
      let badge = '';
      if (qty && qty > 1 && circleMatch) {
        const cx = Number(circleMatch[1]);
        const cy = Number(circleMatch[2]);
        const r = Number(circleMatch[3]);
        const qtyText = t ? t('drawing.balloon.qtyBadge', { qty }) : `×${qty}`;
        const bx = cx + r * 0.92;
        const by = cy + r * 0.35;
        const fs = Math.max(9, r * 0.72);
        badge = `<text data-balloon-qty="${qty}" x="${bx.toFixed(2)}" y="${by.toFixed(2)}" font-family="sans-serif" font-size="${fs.toFixed(1)}" font-weight="700" fill="#0f172a">${qtyText}</text>`;
      }
      return `<g data-balloon="${item}" data-view="${view}" data-balloon-draggable="true" style="cursor:grab">${inner}${badge}</g>`;
    });
  }

  // 3. Border containment guard for projected views (`TOP`/`FRONT` protruding outside frame border)
  const borderMatch = /<rect data-role="border" x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)"/.exec(out);
  if (borderMatch) {
    const minBX = Number(borderMatch[1]) + 4;
    const minBY = Number(borderMatch[2]) + 4;
    const maxBX = Number(borderMatch[1]) + Number(borderMatch[3]) - 4;
    const maxBY = Number(borderMatch[2]) + Number(borderMatch[4]) - 4;
    out = out.replace(
      /(<g data-view="[^"]+"><g transform="translate\(([\d.-]+)\s+([\d.-]+)\)\s+scale\(([\d.-]+)\s+([\d.-]+)\)">)([\s\S]*?)(<\/g>)/g,
      (full, prefix: string, oxS: string, oyS: string, sxS: string, syS: string, body: string, close: string) => {
        const ox = Number(oxS), oy = Number(oyS), sx = Number(sxS), sy = Number(syS);
        if (![ox, oy, sx, sy].every(Number.isFinite) || Math.abs(sx) < 1e-6) return full;
        const coordRe = /[ML]\s*([\d.-]+)[,\s]+([\d.-]+)/g;
        let pMinX = Infinity, pMaxX = -Infinity, pMinY = Infinity, pMaxY = -Infinity;
        let cm: RegExpExecArray | null;
        while ((cm = coordRe.exec(body)) !== null) {
          const px = ox + Number(cm[1]) * sx;
          const py = oy + Number(cm[2]) * sy;
          if (px < pMinX) pMinX = px;
          if (px > pMaxX) pMaxX = px;
          if (py < pMinY) pMinY = py;
          if (py > pMaxY) pMaxY = py;
        }
        if (!Number.isFinite(pMinX) || (pMinX >= minBX && pMaxX <= maxBX && pMinY >= minBY && pMaxY <= maxBY)) {
          return full;
        }
        const dx = pMinX < minBX ? minBX - pMinX : pMaxX > maxBX ? maxBX - pMaxX : 0;
        const dy = pMinY < minBY ? minBY - pMinY : pMaxY > maxBY ? maxBY - pMaxY : 0;
        const newOx = ox + dx;
        const newOy = oy + dy;
        return prefix.replace(`translate(${oxS} ${oyS})`, `translate(${newOx.toFixed(2)} ${newOy.toFixed(2)})`) + body + close;
      },
    );
  }

  return out;
}

/** Localizes ISO 128 production sheet SVG text labels (view titles, hole callouts, and title block labels) via i18n keys (#1922, #2018). */
export function localizeProductionSheetSvg(svg: string, t: StudioTranslateFn): string {
  if (!svg) return svg;
  return svg.replace(/(<text\b[^>]*>)([^<]*)(<\/text>)/g, (full, open: string, rawText: string, close: string) => {
    const text = rawText;
    const trimmed = text.trim();
    if (!trimmed) return full;
    // Collapse empty title-block separator columns (e.g. `BaroCSS CAD   |      |   2026-12-26` -> `BaroCSS CAD   |   2026-12-26`).
    if (/\|\s*\|/.test(text)) {
      const collapsed = text.replace(/\s*\|\s*\|\s*/g, '   |   ');
      if (collapsed !== text) return `${open}${collapsed}${close}`;
    }
    // View captions with optional scale suffix: "TOP (1:1)", "ISOMETRIC (1:1)", "FRONT (1:1)", "RIGHT (1:1)"
    const viewWithScale = /^(TOP|FRONT|RIGHT|ISOMETRIC|DIMETRIC|TRIMETRIC)(\s*\([^)]+\))?$/.exec(trimmed);
    if (viewWithScale) {
      const key = VIEW_CAPTION_KEYS[viewWithScale[1]!];
      if (key) return `${open}${t(key)}${viewWithScale[2] ?? ''}${close}`;
    }
    const detailMatch = /^DETAIL\s+([A-Z0-9]+)(.*)$/.exec(trimmed);
    if (detailMatch) {
      const suffix = (detailMatch[2] ?? '').replace(/\bSCALE\s+/i, '');
      return `${open}${t('drawWs.caption.detail', { id: detailMatch[1]! })}${suffix}${close}`;
    }
    const sectionMatch = /^SECTION\s+([A-Z0-9]+[–-][A-Z0-9]+)(.*)$/.exec(trimmed);
    if (sectionMatch) {
      return `${open}${t('drawWs.caption.section', { id: sectionMatch[1]! })}${sectionMatch[2] ?? ''}${close}`;
    }
    if (/\b(?:THRU|CBORE|CSK|DEEP)\b/.test(trimmed)) {
      const localizedCallout = localizeDrawingHoleCalloutText(text, t);
      if (localizedCallout !== text) return `${open}${localizedCallout}${close}`;
    }
    // ISO 128 title block label prefixes & material names
    if (trimmed.includes('PART NO:') || trimmed.includes('SCALE:')) {
      const replaced = text
        .replace(/\bPART NO:/g, `${t('drawWs.titleBlock.partNo')}:`)
        .replace(/\bREV:/g, `${t('drawWs.titleBlock.rev')}:`)
        .replace(/\bMAT:/g, `${t('drawWs.titleBlock.material')}:`)
        .replace(/\bSCALE:/g, `${t('drawWs.titleBlock.scale')}:`)
        .replace(/\bUNITS:/g, `${t('drawWs.titleBlock.units')}:`)
        .replace(/\bMASS:/g, `${t('drawWs.titleBlock.mass')}:`);
      if (replaced !== text) return `${open}${replaced}${close}`;
    }
    if (/\bAlumin(?:i)?um\s+6061\b/i.test(text)) {
      const replaced = text.replace(/\bAlumin(?:i)?um\s+6061\b/gi, t('drawWs.material.al6061'));
      if (replaced !== text) return `${open}${replaced}${close}`;
    }
    return full;
  });
}

/** Localizes title-block header labels, BOM headers/footnotes, callout suffixes, and view/section/detail captions on a built Sheet via i18n keys (#1608, #1922). */
export function localizeDrawingSheetGroups(
  groups: Sheet['groups'],
  t: StudioTranslateFn,
): Sheet['groups'] {
  let changed = false;
  const next = groups.map(g => {
    let groupChanged = false;
    let bendRowCounter = 0;
    const nextMarks = g.marks.map(m => {
      if (m.kind !== 'text') return m;
      const trimmed = m.text.trim();
      if (g.role === 'title') {
        if (trimmed.toLowerCase() === 'barocss cad-studio') {
          groupChanged = true;
          return { ...m, text: 'BaroCSS CAD' };
        }
        const key = TITLE_BLOCK_LABEL_KEYS[trimmed.toUpperCase()];
        if (key) {
          const localized = t(key);
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        return m;
      }
      if (g.role === 'table') {
        const bomKey = BOM_HEADER_KEYS[trimmed.toUpperCase()];
        if (bomKey) {
          const localized = t(bomKey);
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        if (/^its source was not run for this sheet\.?$/i.test(trimmed)) {
          const localized = t('drawing.table.sourceNotRun');
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        const rawBendMatch = /^(?:b\d+(?:_part\d+)?\s+)?n\d+(?:_p\d+)?\.bend\d*$/i.test(trimmed);
        if (rawBendMatch) {
          bendRowCounter += 1;
          const localized = t('drawWs.bendTable.bendSeq', { n: bendRowCounter });
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        const angleHeader = /^(?:ANGLE|BEND ANGLE)\s*\[([^\]]+)\]$/i.exec(trimmed);
        if (angleHeader) {
          const localized = `${t('drawWs.bendTable.colAngle')} [${angleHeader[1]!}]`;
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        const includedHeader = /^INCLUDED\s*\[([^\]]+)\]$/i.exec(trimmed);
        if (includedHeader) {
          const localized = `${t('drawWs.bendTable.colIncluded')} [${includedHeader[1]!}]`;
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        const massHeader = /^MASS\s*\[([^\]]+)\]$/i.exec(trimmed);
        if (massHeader) {
          const localized = t('drawWs.bom.colMass', { unit: massHeader[1]! });
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        const massFootnote = /^(\d+)\s+parts?;\s*the mass is each line's whole/i.exec(trimmed);
        if (massFootnote) {
          const localized = t('drawWs.bom.footnoteMass', { count: massFootnote[1]! });
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        if (/^Rows and sources are yours\b/i.test(trimmed)) {
          const localized = t('drawWs.bom.footnoteSource');
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
        return m;
      }
      if (g.flatPattern && g.bendNote) {
        const bendDirNote = /^(UP|DOWN)(\s+.+)$/i.exec(trimmed);
        if (bendDirNote) {
          const dirLabel = t(bendDirNote[1]!.toUpperCase() === 'UP' ? 'flatPattern.direction.up' : 'flatPattern.direction.down');
          const localized = `${dirLabel}${bendDirNote[2]!}`;
          if (localized !== m.text) {
            groupChanged = true;
            return { ...m, text: localized };
          }
        }
      }
      const flatCaptionMatch = /^FLAT PATTERN(?:\s*(\([^)]+\)))?$/i.exec(trimmed);
      if (flatCaptionMatch) {
        const base = t('drawWs.caption.flatPattern');
        const localized = flatCaptionMatch[1] ? `${base} ${flatCaptionMatch[1]}` : base;
        if (localized !== m.text) {
          groupChanged = true;
          return { ...m, text: localized };
        }
        return m;
      }
      if (/\b(?:THRU|CBORE|CSK|DEEP)\b/.test(trimmed)) {
        const localized = localizeDrawingHoleCalloutText(m.text, t);
        if (localized !== m.text) {
          groupChanged = true;
          return { ...m, text: localized };
        }
      }
      const viewKey = VIEW_CAPTION_KEYS[trimmed];
      if (viewKey) {
        const localized = t(viewKey);
        if (localized !== m.text) {
          groupChanged = true;
          return { ...m, text: localized };
        }
        return m;
      }
      const secMatch = /^SECTION\s+([A-Z0-9]+[–-][A-Z0-9]+)(.*)$/.exec(trimmed);
      if (secMatch) {
        const localized = `${t('drawWs.caption.section', { id: secMatch[1]! })}${secMatch[2] ?? ''}`;
        if (localized !== m.text) {
          groupChanged = true;
          return { ...m, text: localized };
        }
        return m;
      }
      const detMatch = /^DETAIL\s+([A-Z0-9]+)(.*)$/.exec(trimmed);
      if (detMatch) {
        const localized = `${t('drawWs.caption.detail', { id: detMatch[1]! })}${detMatch[2] ?? ''}`;
        if (localized !== m.text) {
          groupChanged = true;
          return { ...m, text: localized };
        }
        return m;
      }
      return m;
    });
    if (groupChanged) {
      changed = true;
      return { ...g, marks: nextMarks };
    }
    return g;
  });
  return changed ? next : groups;
}

/**
 * CJK-aware sans-serif advance width estimate (mm) so Hangul headers/cells (`부품표`, `재질`, `알루미늄 6061`)
 * and bold uppercase Latin headers (`MATERIAL`, `ROW`) never collide on SVG or PDF sheets (#1968).
 */
export function drawingTextWidth(text: string, size: number, bold = false): number {
  let em = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if ((code >= 0xac00 && code <= 0xd7a3) || (code >= 0x3130 && code <= 0x318f) || (code >= 0x4e00 && code <= 0x9fff)) {
      em += bold ? 1.12 : 1.04;
    } else if (/[0-9]/.test(ch)) {
      em += bold ? 0.64 : 0.6;
    } else if (ch === '.' || ch === ',' || ch === ' ' || ch === ':' || ch === '/' || ch === ';') {
      em += 0.34;
    } else if (ch === '-' || ch === '(' || ch === ')' || ch === '›') {
      em += 0.4;
    } else if (ch === '–' || ch === '—' || ch === '…') {
      em += 1.05;
    } else if (/[iIjl]/.test(ch)) {
      em += 0.3;
    } else if (/[mwMW]/.test(ch)) {
      em += bold ? 0.98 : 0.92;
    } else if (/[A-Z]|Ø/.test(ch)) {
      em += bold ? 0.82 : 0.76;
    } else {
      em += bold ? 0.68 : 0.62;
    }
  }
  return em * size;
}

function wrapNoteLines(text: string, size: number, maxWidthMm: number): string[] {
  if (maxWidthMm <= size * 4 || drawingTextWidth(text, size, false) <= maxWidthMm) return [text];
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (drawingTextWidth(candidate, size, false) <= maxWidthMm) {
      line = candidate;
      continue;
    }
    if (line) {
      lines.push(line);
      line = '';
    }
    if (drawingTextWidth(word, size, false) <= maxWidthMm) {
      line = word;
    } else {
      let chunk = '';
      for (const ch of word) {
        if (chunk && drawingTextWidth(chunk + ch, size, false) > maxWidthMm) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      line = chunk;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [text];
}

function clusterSorted(values: number[], tol = 0.6): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (!out.length || v - out[out.length - 1]! > tol) out.push(v);
  }
  return out;
}

/**
 * Re-lays out `role === 'table'` groups (BOM, bend list, cut list) using CJK-aware text widths,
 * capped font/row heights, generous column padding, frame-edge clamping, and wrapped footnotes
 * so headers (`MATERIAL` / `ROW`), item names (`Bracket-01` / `QTY`), and footnotes never overlap
 * or spill beyond the A4 border or title block (#1968, #1971).
 */
function groupBoundingBox(g: Sheet['groups'][number]): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of g.marks) {
    const b = markBox(m);
    if (!b) continue;
    if (b[0] < x0) x0 = b[0];
    if (b[1] < y0) y0 = b[1];
    if (b[2] > x1) x1 = b[2];
    if (b[3] > y1) y1 = b[3];
  }
  return Number.isFinite(x0) && Number.isFinite(x1) ? [x0, y0, x1, y1] : null;
}

function collectTableObstacles(groups: Sheet['groups'], layout?: SheetLayout | null): Box[] {
  const obstacles: Box[] = [];
  if (layout?.title) obstacles.push(layout.title);
  if (layout?.views) {
    for (const v of Object.values(layout.views)) {
      if (v && !v.hidden && v.box) obstacles.push(v.box);
    }
  }
  if (layout?.sections) {
    for (const sec of layout.sections) {
      if (sec?.box) obstacles.push(sec.box);
    }
  }
  for (const g of groups) {
    if (g.role === 'table' || g.role === 'frame' || g.role === 'title') continue;
    const gb = groupBoundingBox(g);
    if (gb) obstacles.push(gb);
  }
  return obstacles;
}

function findObstacleFreeTablePos(
  preferredX0: number,
  preferredY0: number,
  totalW: number,
  totalH: number,
  bounds: { minLeft: number; maxRight: number; minTop: number; maxBottom: number },
  obstacles: readonly Box[],
  titleBox?: Box,
  pad = 2.5,
): XY | null {
  const { minLeft, maxRight, minTop, maxBottom } = bounds;
  if (totalW > maxRight - minLeft + 0.5 || totalH > maxBottom - minTop + 0.5) return null;
  const fits = (x0: number, y0: number): boolean => {
    if (x0 < minLeft - 0.1 || x0 + totalW > maxRight + 0.1) return false;
    if (y0 < minTop - 0.1 || y0 + totalH > maxBottom + 0.1) return false;
    const cand: Box = [x0, y0, x0 + totalW, y0 + totalH];
    return !obstacles.some(ob => boxesOverlap(cand, ob, pad));
  };

  if (fits(preferredX0, preferredY0)) return [preferredX0, preferredY0];

  // 1. Try shifting just clear of each overlapping obstacle along X or Y first.
  const prefBox: Box = [preferredX0, preferredY0, preferredX0 + totalW, preferredY0 + totalH];
  const immediateCandidates: XY[] = [];
  for (const ob of obstacles) {
    if (!boxesOverlap(prefBox, ob, pad)) continue;
    immediateCandidates.push(
      [ob[0] - pad - totalW, preferredY0],
      [ob[2] + pad, preferredY0],
      [preferredX0, ob[1] - pad - totalH],
      [preferredX0, ob[3] + pad],
    );
  }
  for (const [cx, cy] of immediateCandidates) {
    const clampedX = Math.max(minLeft, Math.min(maxRight - totalW, cx));
    const clampedY = Math.max(minTop, Math.min(maxBottom - totalH, cy));
    if (fits(clampedX, clampedY)) return [clampedX, clampedY];
  }

  // 2. Scan clean grid slots: right-aligned above title block, then lower-left, then full frame.
  const titleRight = titleBox ? Math.min(maxRight, titleBox[2]) : maxRight;
  const titleTop = titleBox ? Math.max(minTop, titleBox[1] - pad) : maxBottom;
  for (let dx = 0; titleRight - dx - totalW >= minLeft; dx += 4) {
    for (let dy = 0; titleTop - dy - totalH >= minTop; dy += 4) {
      const cx = titleRight - dx - totalW;
      const cy = titleTop - dy - totalH;
      if (fits(cx, cy)) return [cx, cy];
    }
  }
  for (let x = minLeft; x + totalW <= maxRight + 0.1; x += 4) {
    for (let y = maxBottom - totalH; y >= minTop - 0.1; y -= 4) {
      if (fits(x, y)) return [x, y];
    }
  }
  return null;
}

export function relayoutDrawingTableGroups(
  groups: Sheet['groups'],
  layout?: SheetLayout | null,
): Sheet['groups'] {
  let changed = false;
  const placedTableObstacles: Box[] = [];
  const staticObstacles = collectTableObstacles(groups, layout);
  const next = groups.map(g => {
    if (g.role !== 'table') return g;
    const hLines = g.marks.filter((m): m is Extract<Mark, { kind: 'line' }> => m.kind === 'line' && Math.abs(m.a[1] - m.b[1]) < 0.05);
    const vLines = g.marks.filter((m): m is Extract<Mark, { kind: 'line' }> => m.kind === 'line' && Math.abs(m.a[0] - m.b[0]) < 0.05);
    const texts = g.marks.filter((m): m is Extract<Mark, { kind: 'text' }> => m.kind === 'text');
    if (hLines.length < 2 || vLines.length < 2 || texts.length < 2) return g;

    const x0 = Math.min(...vLines.map(l => l.a[0]));
    const x1 = Math.max(...vLines.map(l => l.a[0]));
    const y0 = Math.min(...hLines.map(l => l.a[1]));
    const y1 = Math.max(...hLines.map(l => l.a[1]));
    if (!(x1 > x0 + 5) || !(y1 > y0 + 3)) return g;

    const internalCols = clusterSorted(
      vLines.map(l => l.a[0]).filter(x => x > x0 + 0.5 && x < x1 - 0.5),
      0.5,
    );
    const colEdges = [x0, ...internalCols, x1];
    const colCount = colEdges.length - 1;
    if (colCount < 2) return g;

    const gridTexts = texts.filter(m => m.at[1] >= y0 - 0.5 && m.at[1] <= y1 + 0.5);
    const noteTexts = texts.filter(m => m.at[1] > y1 + 0.5);
    if (!gridTexts.length) return g;

    const rowYs = clusterSorted(gridTexts.map(m => m.at[1]), 0.6);
    const rowBuckets: Extract<Mark, { kind: 'text' }>[][] = rowYs.map(() => []);
    for (const m of gridTexts) {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < rowYs.length; i++) {
        const d = Math.abs(m.at[1] - rowYs[i]!);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      rowBuckets[best]!.push(m);
    }

    const firstRow = rowBuckets[0]!;
    const hasTitle = firstRow.length === 1 && rowBuckets.length >= 2 && firstRow[0]!.bold === true && (firstRow[0]!.anchor ?? 'start') === 'start';
    const titleMark = hasTitle ? firstRow[0]! : null;
    const bodyRows = hasTitle ? rowBuckets.slice(1) : rowBuckets;
    if (!bodyRows.length) return g;

    const findCol = (m: Extract<Mark, { kind: 'text' }>): number => {
      const approxW = drawingTextWidth(m.text, m.size, !!m.bold);
      const cx = m.anchor === 'end' ? m.at[0] - Math.min(2, approxW * 0.25) : m.anchor === 'start' ? m.at[0] + Math.min(2, approxW * 0.25) : m.at[0];
      for (let i = 0; i < colCount; i++) {
        if (cx >= colEdges[i]! - 0.5 && cx <= colEdges[i + 1]! + 0.5) return i;
      }
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < colCount; i++) {
        const mid = (colEdges[i]! + colEdges[i + 1]!) * 0.5;
        const d = Math.abs(cx - mid);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    };

    const gridCells: Array<Array<Extract<Mark, { kind: 'text' }> | undefined>> = bodyRows.map(row => {
      const cells: Array<Extract<Mark, { kind: 'text' }> | undefined> = new Array(colCount);
      for (const m of row) cells[findCol(m)] = m;
      return cells;
    });

    const rawSize = gridTexts[0]!.size || 2.5;
    let textHeight = Math.min(3.2, Math.max(1.8, rawSize));
    let pad = 2.0;

    const frame = layout?.frame;
    const minLeft = frame ? frame[0] + 2 : 2;
    const maxRight = frame ? frame[2] - 2 : Math.max(x1, 290);
    const minTop = frame ? frame[1] + 2 : 2;
    const maxBottom = frame ? frame[3] - 2 : Math.max(y1, 200);
    const maxAllowedW = Math.max(40, maxRight - minLeft);

    const computeWidths = (sz: number, p: number): number[] => {
      const widths = new Array(colCount).fill(p * 2 + sz * 1.4);
      for (let c = 0; c < colCount; c++) {
        for (const row of gridCells) {
          const cell = row[c];
          if (!cell) continue;
          widths[c] = Math.max(widths[c], drawingTextWidth(cell.text, sz, !!cell.bold) + p * 2);
        }
      }
      if (titleMark) {
        const titleNeed = drawingTextWidth(titleMark.text, sz, true) + p * 2;
        const total = widths.reduce((a, b) => a + b, 0);
        if (titleNeed > total) widths[widths.length - 1] += titleNeed - total;
      }
      return widths;
    };

    const allObstacles = [...staticObstacles, ...placedTableObstacles];
    const titleBox = layout?.title;
    const nearRight = frame ? x1 >= frame[2] - 12 : false;

    const measureAt = (sz: number, p: number) => {
      const widths = computeWidths(sz, p);
      const totalW = widths.reduce((a, b) => a + b, 0);
      const rowHeight = Math.max(4.4, 5.2 * (sz / 2.5));
      const maxNoteW = Math.max(40, Math.min(maxAllowedW, Math.max(totalW, maxRight - Math.max(minLeft, x0))));
      const wrappedNotes = noteTexts.flatMap(n => wrapNoteLines(n.text, Math.min(2.3, sz * 0.92), maxNoteW));
      const newGridH = (titleMark ? 1 : 0) * rowHeight + gridCells.length * rowHeight;
      const noteLineH = Math.max(3.5, rowHeight * 0.78);
      const newTotalH = newGridH + wrappedNotes.length * noteLineH;
      return { widths, totalW, rowHeight, wrappedNotes, newGridH, noteLineH, newTotalH };
    };

    let metrics = measureAt(textHeight, pad);
    while (metrics.totalW > maxAllowedW && textHeight > 1.5) {
      textHeight = Math.max(1.5, textHeight - 0.15);
      pad = Math.max(1.0, pad - 0.2);
      metrics = measureAt(textHeight, pad);
    }

    const computePreferredOrigin = (m: typeof metrics): XY => {
      let px = nearRight ? maxRight - m.totalW : x0;
      if (px + m.totalW > maxRight) px = maxRight - m.totalW;
      if (px < minLeft) px = minLeft;
      let py = y0;
      if (titleBox && px + m.totalW > titleBox[0] - 1 && px < titleBox[2] + 1 && py + m.newTotalH > titleBox[1] - 1.5 && py < titleBox[1]) {
        py = Math.max(minTop, titleBox[1] - 2.5 - m.newTotalH);
      }
      return [px, py];
    };

    let [prefX0, prefY0] = computePreferredOrigin(metrics);
    let placedOrigin = findObstacleFreeTablePos(
      prefX0,
      prefY0,
      metrics.totalW,
      metrics.newTotalH,
      { minLeft, maxRight, minTop, maxBottom },
      allObstacles,
      titleBox,
      2.5,
    );
    // If CJK-widened table collides with FLAT PATTERN or another view, compact text/padding progressively until an obstacle-free slot opens (#1782).
    while (!placedOrigin && textHeight > 1.5) {
      textHeight = Math.max(1.5, textHeight - 0.2);
      pad = Math.max(0.9, pad - 0.25);
      metrics = measureAt(textHeight, pad);
      [prefX0, prefY0] = computePreferredOrigin(metrics);
      placedOrigin = findObstacleFreeTablePos(
        prefX0,
        prefY0,
        metrics.totalW,
        metrics.newTotalH,
        { minLeft, maxRight, minTop, maxBottom },
        allObstacles,
        titleBox,
        2.0,
      );
    }

    const { widths, totalW, rowHeight, wrappedNotes, newGridH, noteLineH, newTotalH } = metrics;
    const newX0 = placedOrigin ? placedOrigin[0] : prefX0;
    const newY0 = placedOrigin ? placedOrigin[1] : prefY0;
    const newX1 = newX0 + totalW;
    const newY1 = newY0 + newGridH;
    placedTableObstacles.push([newX0, newY0, newX1, newY0 + newTotalH]);

    const marks: Mark[] = [
      { kind: 'line', a: [newX0, newY0], b: [newX1, newY0], pen: 'visible' },
      { kind: 'line', a: [newX1, newY0], b: [newX1, newY1], pen: 'visible' },
      { kind: 'line', a: [newX1, newY1], b: [newX0, newY1], pen: 'visible' },
      { kind: 'line', a: [newX0, newY1], b: [newX0, newY0], pen: 'visible' },
    ];
    const base = rowHeight / 2 + textHeight * 0.35;
    let y = newY0;
    if (titleMark) {
      marks.push({ kind: 'text', at: [newX0 + pad, y + base], text: titleMark.text, size: textHeight, anchor: 'start', bold: true });
      y += rowHeight;
      marks.push({ kind: 'line', a: [newX0, y], b: [newX1, y], pen: 'thin' });
    }
    const lefts: number[] = [];
    let cx = newX0;
    for (const w of widths) { lefts.push(cx); cx += w; }
    const textAt = (col: number, anchor: 'start' | 'middle' | 'end', yy: number): XY => [
      anchor === 'start' ? lefts[col]! + pad : anchor === 'end' ? lefts[col]! + widths[col]! - pad : lefts[col]! + widths[col]! * 0.5,
      yy + base,
    ];
    for (let r = 0; r < gridCells.length; r++) {
      const row = gridCells[r]!;
      for (let c = 0; c < colCount; c++) {
        const cell = row[c];
        if (!cell) continue;
        const anchor = cell.anchor ?? 'start';
        marks.push({
          kind: 'text',
          at: textAt(c, anchor, y),
          text: cell.text,
          size: textHeight,
          anchor,
          ...(cell.bold ? { bold: true } : {}),
        });
      }
      y += rowHeight;
      if (r === 0) marks.push({ kind: 'line', a: [newX0, y], b: [newX1, y], pen: 'visible' });
      else if (r < gridCells.length - 1) marks.push({ kind: 'line', a: [newX0, y], b: [newX1, y], pen: 'thin' });
    }
    const ruleTop = titleMark ? newY0 + rowHeight : newY0;
    for (let i = 1; i < lefts.length; i++) {
      marks.push({ kind: 'line', a: [lefts[i]!, ruleTop], b: [lefts[i]!, newY1], pen: 'thin' });
    }
    const noteSize = Math.min(2.3, textHeight * 0.92);
    const noteBase = noteLineH / 2 + noteSize * 0.35;
    for (let i = 0; i < wrappedNotes.length; i++) {
      marks.push({ kind: 'text', at: [newX0, newY1 + i * noteLineH + noteBase], text: wrappedNotes[i]!, size: noteSize, anchor: 'start' });
    }

    changed = true;
    return { ...g, marks };
  });
  return changed ? next : groups;
}

/**
 * Nudges parent-view cutting-plane section labels (`A`, `B`, ...) slightly clear when they
 * overlap a dimension label/line (`32`) or adjacent view box (`FRONT`), preventing #1968/#1971 overlap.
 */
function resolveSectionArrowDimensionCollisions(groups: Sheet['groups']): Sheet['groups'] {
  const obstacles: Box[] = [];
  for (const g of groups) {
    if (g.role === 'dimension') {
      for (const m of g.marks) {
        const b = markBox(m);
        if (b) obstacles.push(b);
      }
    }
  }
  if (!obstacles.length) return groups;
  let changed = false;
  const next = groups.map(g => {
    if (g.role !== 'section' || !g.view) return g;
    let groupChanged = false;
    const nextMarks = g.marks.map(m => {
      if (m.kind !== 'text') return m;
      const tb = textBox(m);
      if (!obstacles.some(ob => boxesOverlap(tb, ob, 0.8))) return m;
      const shifts: XY[] = [
        [0, -4.5], [0, 4.5], [-4.5, 0], [4.5, 0],
        [-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5],
      ];
      for (const [dx, dy] of shifts) {
        const probe: Extract<Mark, { kind: 'text' }> = { ...m, at: [m.at[0] + dx, m.at[1] + dy] };
        const pb = textBox(probe);
        if (!obstacles.some(ob => boxesOverlap(pb, ob, 0.6))) {
          groupChanged = true;
          return probe;
        }
      }
      return m;
    });
    if (groupChanged) {
      changed = true;
      return { ...g, marks: nextMarks };
    }
    return g;
  });
  return changed ? next : groups;
}

/**
 * Post-processes a built drawing `Sheet` to apply:
 * 1. Per-section hatch visibility, spacing (mm), and angle (deg) overrides (including Offset stepped sections).
 * 2. Broken-out (partial) section wavy break boundary clamped strictly inside the view box (preventing label overlap & ghost empty views, #1607).
 * 3. Automatic detail callout letter (`B`) collision avoidance against cutting-plane arrows (`A–A`).
 * 4. Optional title block & view caption localization (#1608).
 */
export function applyDrawingSheetPresentation(
  sheet: Sheet | null,
  options: {
    readonly sectionPresentation?: SectionPresentationMap;
    readonly layout?: SheetLayout | null;
    readonly sections?: readonly SheetSection[];
    readonly t?: StudioTranslateFn;
  } = {},
): Sheet | null {
  if (!sheet) return null;
  const { sectionPresentation, layout, t } = options;

  let groups = sheet.groups;
  let mutated = false;

  if (sectionPresentation && Object.keys(sectionPresentation).length > 0) {
    const mapped: Sheet['groups'] = [];
    for (const g of groups) {
      if (g.role !== 'section' || !g.id) {
        mapped.push(g);
        continue;
      }
      const entry = sectionPresentation[g.id];
      if (!entry) {
        mapped.push(g);
        continue;
      }
      let marks = g.marks;
      let groupChanged = false;

      if (entry.hatch) {
        const { hidden, spacingMm, angleDeg } = entry.hatch;
        if (hidden) {
          const filtered = marks.filter(m => m.kind !== 'hatch');
          if (filtered.length !== marks.length) {
            marks = filtered;
            groupChanged = true;
          }
        } else if (spacingMm !== undefined || angleDeg !== undefined) {
          const nextSpacing = spacingMm !== undefined && Number.isFinite(spacingMm) && spacingMm >= 0.5 ? spacingMm : undefined;
          const nextAngle = angleDeg !== undefined && Number.isFinite(angleDeg) ? (angleDeg * Math.PI) / 180 : undefined;
          marks = marks.map(m => {
            if (m.kind !== 'hatch') return m;
            groupChanged = true;
            const { svgCircleHatch: _drop, ...rest } = m as Extract<Mark, { kind: 'hatch' }> & { svgCircleHatch?: unknown };
            void _drop;
            return {
              ...rest,
              ...(nextSpacing !== undefined ? { spacing: nextSpacing } : {}),
              ...(nextAngle !== undefined ? { angle: nextAngle } : {}),
            };
          });
        }
      }

      if (entry.brokenOut?.enabled) {
        const placement = layout?.sections?.find(s => s.section === g.id)
          ?? sheet.sections?.find(s => s.id === g.id)?.placement;
        if (placement) {
          const [bx0, by0, bx1, by1] = placement.box;
          const rawCenter = toSheet(placement, [entry.brokenOut.centerU, entry.brokenOut.centerV]);
          const rawR = Math.max(3, entry.brokenOut.radiusMm * placement.scale);
          // Clamp break loop strictly inside the view bounding box so ripple crests never overlap view labels (#1607).
          const rippleMaxFactor = 1.15;
          const maxRx = Math.max(2, ((bx1 - bx0) * 0.5 - 1.5) / rippleMaxFactor);
          const maxRy = Math.max(2, ((by1 - by0) * 0.5 - 1.5) / rippleMaxFactor);
          const rSheet = Math.max(2, Math.min(rawR, maxRx, maxRy));
          const pad = rSheet * rippleMaxFactor + 0.5;
          const cx = bx1 - bx0 > 2 * pad
            ? Math.max(bx0 + pad, Math.min(bx1 - pad, rawCenter[0]))
            : (bx0 + bx1) * 0.5;
          const cy = by1 - by0 > 2 * pad
            ? Math.max(by0 + pad, Math.min(by1 - pad, rawCenter[1]))
            : (by0 + by1) * 0.5;
          const clippedMarks: Mark[] = [];
          let hasGeometry = false;
          for (const m of marks) {
            if (m.kind === 'hatch') {
              const clippedRings = m.rings
                .map(ring => clipRingToCircle(ring, cx, cy, rSheet))
                .filter(ring => ring.length >= 3);
              if (clippedRings.length) {
                clippedMarks.push({ ...m, rings: clippedRings });
                hasGeometry = true;
              }
            } else if (m.kind === 'line') {
              const seg = clipSegmentToRadius(m.a, m.b, cx, cy, rSheet);
              if (seg) {
                clippedMarks.push({ ...m, a: seg[0], b: seg[1] });
                hasGeometry = true;
              }
            } else if (m.kind !== 'text') {
              clippedMarks.push(m);
              hasGeometry = true;
            } else {
              clippedMarks.push(m);
            }
          }
          // Suppress empty text-only ghost SECTION groups when broken-out clipping yields no geometry (#1607).
          if (!hasGeometry) {
            mutated = true;
            continue;
          }
          const breakLoop = buildBrokenOutLoop(cx, cy, rSheet, 28);
          clippedMarks.push({ kind: 'polyline', points: breakLoop, pen: 'thin' });
          marks = clippedMarks;
          groupChanged = true;
        }
      }

      if (groupChanged) {
        mutated = true;
        mapped.push({ ...g, marks });
      } else {
        mapped.push(g);
      }
    }
    groups = mapped;
  }

  const resolvedGroups = resolveDetailCalloutCollisions(groups);
  if (resolvedGroups !== groups) {
    groups = resolvedGroups;
    mutated = true;
  }

  if (t) {
    const localizedGroups = localizeDrawingSheetGroups(groups, t);
    if (localizedGroups !== groups) {
      groups = localizedGroups;
      mutated = true;
    }
  }

  const captionResolvedGroups = resolveViewCaptionDimensionCollisions(groups);
  if (captionResolvedGroups !== groups) {
    groups = captionResolvedGroups;
    mutated = true;
  }

  const arrowResolvedGroups = resolveSectionArrowDimensionCollisions(groups);
  if (arrowResolvedGroups !== groups) {
    groups = arrowResolvedGroups;
    mutated = true;
  }

  const detailDimResolved = resolveDetailCircleDimensionCollisions(groups);
  if (detailDimResolved !== groups) {
    groups = detailDimResolved;
    mutated = true;
  }

  const relaidTables = relayoutDrawingTableGroups(groups, layout);
  if (relaidTables !== groups) {
    groups = relaidTables;
    mutated = true;
  }

  return mutated ? { ...sheet, groups } : sheet;
}
