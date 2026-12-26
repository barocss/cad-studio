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
  const pts: XY[] = [];
  const safeR = Math.max(2, r);
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * Math.PI * 2;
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
});

const BOM_HEADER_KEYS: Readonly<Record<string, Parameters<StudioTranslateFn>[0]>> = Object.freeze({
  'NO.': 'drawWs.bom.colNo',
  ITEM: 'drawWs.bom.colItem',
  QTY: 'drawWs.bom.colQty',
  MATERIAL: 'drawWs.bom.colMaterial',
  ROW: 'drawWs.bom.colRow',
  SOURCE: 'drawWs.bom.colSource',
  BOUGHT: 'drawWs.bom.colBought',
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
      // Candidate 4: place cleanly above the view's top edge (ideal for TOP / 평면도 sitting above FRONT)
      if (vBox) {
        candidates.push([m.at[0], Math.max(6, vBox[1] - 2.2)]);
      }
      // Candidate 5..6: horizontal nudge away from centered dimension callout
      candidates.push([m.at[0] - 16, m.at[1]], [m.at[0] + 16, m.at[1]]);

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
    // ISO 128 title block label prefixes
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

  return mutated ? { ...sheet, groups } : sheet;
}
