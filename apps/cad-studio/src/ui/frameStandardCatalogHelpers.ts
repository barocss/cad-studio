import { lookupStandardSection, type StandardSectionCatalogId } from '@barocss/cad-frames';
import { frameSection } from '@barocss/cad-frames/sections';
import { cutList, exportCutListCsv, type CutPiece } from '@barocss/cad-frames/cutlist';
import { loopArea, loopPerimeter } from '@barocss/cad-frames/weldment';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';

export const FRAME_CATALOG_OPTIONS = Object.freeze([
  Object.freeze({ id: 'en-ipe' as StandardSectionCatalogId, label: 'EN 10365 IPE I-Beam' }),
  Object.freeze({ id: 'en-hea' as StandardSectionCatalogId, label: 'EN 10365 HEA H-Beam' }),
  Object.freeze({ id: 'en-shs' as StandardSectionCatalogId, label: 'EN 10219 SHS Square Tube' }),
  Object.freeze({ id: 'en-rhs' as StandardSectionCatalogId, label: 'EN 10219 RHS Rect Tube' }),
  Object.freeze({ id: 'en-chs' as StandardSectionCatalogId, label: 'EN 10219 CHS Round Pipe' }),
  Object.freeze({ id: 'aisc-w' as StandardSectionCatalogId, label: 'AISC W Wide-Flange' }),
  Object.freeze({ id: 'aisc-hss-rect' as StandardSectionCatalogId, label: 'AISC HSS Rect/Square' }),
  Object.freeze({ id: 'aisc-hss-round' as StandardSectionCatalogId, label: 'AISC HSS Round' }),
] as const);

const STEEL_DENSITY_KG_PER_M3 = 7850;
export const EMPTY_ROWS: readonly WeldmentCutListDraftRow[] = Object.freeze([]);

export interface WeldmentCutListDraftRow {
  readonly id: string;
  readonly code: string;
  readonly lengthMm: number;
  readonly quantity: number;
  readonly endCut: 'square' | 'mitre-45';
  readonly source?: 'scene' | 'manual';
  /** Exact cross-sectional area (mm²) for inline/custom MemberSection profiles not in EN/AISC catalog (#1030). */
  readonly areaMm2?: number;
}

export interface EvaluatedStandardProfile {
  readonly code: string;
  readonly source: string;
  readonly areaMm2: number;
  readonly perimeterMm: number;
  readonly linearMassKgPerM: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

/** Evaluates exact section area, perimeter, bounding box & steel linear mass for any EN/AISC code. */
export function evaluateStandardFrameProfile(code: string): EvaluatedStandardProfile | null {
  const hit = lookupStandardSection(code);
  if (!hit) return null;
  const sec = frameSection(hit.spec);
  const outerArea = Math.abs(loopArea(sec.outer));
  const holeArea = sec.holes.reduce((sum, hole) => sum + Math.abs(loopArea(hole)), 0);
  const areaMm2 = Math.max(0, outerArea - holeArea);
  const perimeterMm = loopPerimeter(sec.outer) + sec.holes.reduce((sum, h) => sum + loopPerimeter(h), 0);
  const linearMassKgPerM = (areaMm2 * 1e-6) * STEEL_DENSITY_KG_PER_M3;
  const widthMm = sec.box.max[0] - sec.box.min[0];
  const heightMm = sec.box.max[1] - sec.box.min[1];
  return Object.freeze({
    code: String(hit.row.code ?? code),
    source: hit.source,
    areaMm2,
    perimeterMm,
    linearMassKgPerM,
    widthMm,
    heightMm,
  });
}

export function fmtDim(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : String(r);
}

export function numVal(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

interface ResolvedMemberSection {
  readonly code: string;
  readonly areaMm2?: number;
}

/** Resolves a `MemberSection` object, library reference, or string into a human-readable code + exact area (#1030). */
export function resolveMemberSectionSpec(
  rawSection: unknown,
  doc: StudioDoc,
  fallbackCode?: string,
): ResolvedMemberSection {
  if (typeof rawSection === 'string' && rawSection.trim()) {
    const trimmed = rawSection.trim();
    const hit = lookupStandardSection(trimmed);
    return { code: hit ? String(hit.row.code ?? trimmed) : trimmed };
  }
  if (rawSection && typeof rawSection === 'object') {
    const sec = rawSection as Record<string, unknown>;
    const kind = typeof sec.kind === 'string' ? sec.kind : '';
    if (kind === 'library' && typeof sec.id === 'string') {
      const libSections = (doc as unknown as { frames?: { sections?: Record<string, unknown> } }).frames?.sections;
      const entry = libSections?.[sec.id];
      if (entry && typeof entry === 'object') {
        const resolved = resolveMemberSectionSpec(entry, doc, sec.id);
        return { code: sec.id || resolved.code, areaMm2: resolved.areaMm2 };
      }
      const hit = lookupStandardSection(sec.id);
      return { code: hit ? String(hit.row.code ?? sec.id) : sec.id };
    }
    if (kind === 'rect-tube') {
      const w = numVal(sec.width, 40);
      const h = numVal(sec.height, w);
      const t = numVal(sec.wall, 3);
      const prefix = Math.abs(w - h) < 1e-6 ? 'SHS' : 'RHS';
      const code = `${prefix} ${fmtDim(w)}x${fmtDim(h)}x${fmtDim(t)}`;
      const innerW = Math.max(0, w - 2 * t);
      const innerH = Math.max(0, h - 2 * t);
      const areaMm2 = Math.max(1, w * h - innerW * innerH);
      return { code, areaMm2 };
    }
    if (kind === 'round-tube' || kind === 'pipe') {
      const od = numVal(sec.od ?? sec.outerDiameter ?? sec.diameter, 40);
      const t = numVal(sec.wall, 3);
      const code = `CHS ${fmtDim(od)}x${fmtDim(t)}`;
      const rOut = od / 2;
      const rIn = Math.max(0, rOut - t);
      const areaMm2 = Math.max(1, Math.PI * (rOut * rOut - rIn * rIn));
      return { code, areaMm2 };
    }
    if (kind === 'angle' || kind === 'l-section') {
      const a = numVal(sec.width ?? sec.legA ?? sec.a, 40);
      const b = numVal(sec.height ?? sec.legB ?? sec.b, a);
      const t = numVal(sec.wall ?? sec.thickness ?? sec.t, 4);
      const code = `L ${fmtDim(a)}x${fmtDim(b)}x${fmtDim(t)}`;
      const areaMm2 = Math.max(1, (a + b - t) * t);
      return { code, areaMm2 };
    }
    if (kind === 'channel' || kind === 'c-channel') {
      const h = numVal(sec.height ?? sec.depth, 80);
      const b = numVal(sec.width ?? sec.flange, 40);
      const tw = numVal(sec.web ?? sec.wall ?? sec.thickness, 4);
      const tf = numVal(sec.flangeThickness ?? sec.wall ?? tw, tw);
      const code = `C ${fmtDim(h)}x${fmtDim(b)}x${fmtDim(tw)}`;
      const areaMm2 = Math.max(1, h * tw + 2 * Math.max(0, b - tw) * tf);
      return { code, areaMm2 };
    }
    if (kind === 'i-beam' || kind === 'h-beam') {
      const h = numVal(sec.height ?? sec.depth, 100);
      const b = numVal(sec.width ?? sec.flange, 55);
      const tw = numVal(sec.web ?? sec.wall, 4.5);
      const tf = numVal(sec.flangeThickness ?? sec.wall, 6);
      const code = `I ${fmtDim(h)}x${fmtDim(b)}x${fmtDim(tw)}`;
      const areaMm2 = Math.max(1, 2 * b * tf + Math.max(0, h - 2 * tf) * tw);
      return { code, areaMm2 };
    }
    if (kind === 'flat' || kind === 'rect-bar') {
      const w = numVal(sec.width, 40);
      const t = numVal(sec.height ?? sec.thickness, 6);
      return { code: `FLAT ${fmtDim(w)}x${fmtDim(t)}`, areaMm2: Math.max(1, w * t) };
    }
    if (kind === 'round-bar') {
      const d = numVal(sec.diameter ?? sec.od, 20);
      const r = d / 2;
      return { code: `RD ${fmtDim(d)}`, areaMm2: Math.max(1, Math.PI * r * r) };
    }
    if (typeof sec.code === 'string' && sec.code.trim()) {
      return { code: sec.code.trim() };
    }
  }
  if (fallbackCode && fallbackCode.trim()) {
    return { code: fallbackCode.trim() };
  }
  return { code: 'SHS 50x50x4' };
}

export function dist3(a: readonly number[], b: readonly number[]): number {
  return Math.hypot((b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0), (b[2] ?? 0) - (a[2] ?? 0));
}

export function bboxMaxExtent(body: BodyResult | undefined): number {
  const p = body?.mesh?.positions;
  if (!p || p.length < 3) return 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let k = 0; k < p.length; k += 3) {
    if (p[k] < minX) minX = p[k];
    if (p[k + 1] < minY) minY = p[k + 1];
    if (p[k + 2] < minZ) minZ = p[k + 2];
    if (p[k] > maxX) maxX = p[k];
    if (p[k + 1] > maxY) maxY = p[k + 1];
    if (p[k + 2] > maxZ) maxZ = p[k + 2];
  }
  return Math.round(Math.max(maxX - minX, maxY - minY, maxZ - minZ));
}

/**
 * Extracts real structural frame members from the active 3D Studio document & evaluated bodies (#1030).
 * Reads actual `MemberSection` objects (e.g. `RHS 40x40x3`), expands every segment in `FrameNode.segments`,
 * computes 3D segment lengths from `points`/`start`/`end`, and groups identical members into exact BOM rows.
 */
export function extractSceneFrameMembers(
  doc?: StudioDoc | null,
  bodies?: readonly BodyResult[] | null,
): readonly WeldmentCutListDraftRow[] {
  if (!doc) return EMPTY_ROWS;
  const nodes = doc.nodes ?? [];
  const grouped = new Map<string, {
    code: string;
    lengthMm: number;
    quantity: number;
    endCut: 'square' | 'mitre-45';
    areaMm2?: number;
    firstId: string;
  }>();

  const pushMember = (
    id: string,
    section: ResolvedMemberSection,
    lengthMm: number,
    endCut: 'square' | 'mitre-45',
  ) => {
    const cleanLen = Math.max(10, Math.round(lengthMm || 500));
    const key = `${section.code}::${cleanLen}::${endCut}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.quantity += 1;
    } else {
      grouped.set(key, {
        code: section.code,
        lengthMm: cleanLen,
        quantity: 1,
        endCut,
        areaMm2: section.areaMm2,
        firstId: id,
      });
    }
  };

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] as unknown as Record<string, unknown>;
    const kind = typeof node.kind === 'string' ? node.kind : '';
    if (kind !== 'frame' && kind !== 'frame-member') continue;

    const fallbackCode = typeof node.sectionCode === 'string'
      ? node.sectionCode
      : typeof node.profile === 'string'
        ? node.profile
        : undefined;
    const baseSection = resolveMemberSectionSpec(node.section, doc, fallbackCode);
    const corners = node.corners && typeof node.corners === 'object' ? (node.corners as Record<string, unknown>) : undefined;
    const defaultEndCut: 'square' | 'mitre-45' =
      node.corner === 'mitre' || node.endCut === 'mitre-45' || corners?.default === 'mitre'
        ? 'mitre-45'
        : 'square';

    if (kind === 'frame') {
      const rawPoints = (node.points && typeof node.points === 'object' ? node.points : undefined) as Record<string, readonly number[]> | undefined;
      const rawSegments = Array.isArray(node.segments) ? node.segments : [];
      const rawOverrides = (node.overrides && typeof node.overrides === 'object' ? node.overrides : undefined) as Record<string, Record<string, unknown>> | undefined;

      if (rawSegments.length > 0) {
        for (let s = 0; s < rawSegments.length; s++) {
          const seg = rawSegments[s] as Record<string, unknown>;
          const segId = typeof seg.id === 'string' ? seg.id : `m${s + 1}`;
          const override = rawOverrides?.[segId];
          const segSection = override?.section
            ? resolveMemberSectionSpec(override.section, doc, baseSection.code)
            : seg.section
              ? resolveMemberSectionSpec(seg.section, doc, baseSection.code)
              : baseSection;
          let lengthMm = numVal(seg.length, 0);
          if (lengthMm <= 0 && rawPoints && typeof seg.from === 'string' && typeof seg.to === 'string') {
            const pa = rawPoints[seg.from];
            const pb = rawPoints[seg.to];
            if (Array.isArray(pa) && Array.isArray(pb)) lengthMm = dist3(pa, pb);
          }
          if (lengthMm <= 0 && Array.isArray(seg.start) && Array.isArray(seg.end)) {
            lengthMm = dist3(seg.start as readonly number[], seg.end as readonly number[]);
          }
          if (lengthMm <= 0) {
            const body = bodies?.find(b => b.ref?.node === i && (b.key?.endsWith(segId) || b.key?.includes(`:${segId}`)));
            lengthMm = bboxMaxExtent(body);
          }
          pushMember(`scene-frame-${i}-${segId}`, segSection, lengthMm, defaultEndCut);
        }
        continue;
      }

      const matchingBodies = bodies?.filter(b => b.ref?.node === i) ?? [];
      if (matchingBodies.length > 0) {
        for (let bIdx = 0; bIdx < matchingBodies.length; bIdx++) {
          const lengthMm = bboxMaxExtent(matchingBodies[bIdx]);
          pushMember(`scene-frame-${i}-b${bIdx}`, baseSection, lengthMm, defaultEndCut);
        }
        continue;
      }
    }

    let lengthMm = numVal(node.length, 0);
    if (lengthMm <= 0 && Array.isArray(node.start) && Array.isArray(node.end)) {
      lengthMm = dist3(node.start as readonly number[], node.end as readonly number[]);
    }
    if (lengthMm <= 0) {
      const body = bodies?.find(b => b.ref?.node === i);
      lengthMm = bboxMaxExtent(body);
    }
    pushMember(`scene-frame-${i}`, baseSection, lengthMm, defaultEndCut);
  }

  const rows: WeldmentCutListDraftRow[] = [];
  for (const item of grouped.values()) {
    rows.push(Object.freeze({
      id: item.firstId,
      code: item.code,
      lengthMm: item.lengthMm,
      quantity: item.quantity,
      endCut: item.endCut,
      source: 'scene',
      ...(item.areaMm2 !== undefined ? { areaMm2: item.areaMm2 } : {}),
    }));
  }

  return rows.length > 0 ? Object.freeze(rows) : EMPTY_ROWS;
}

/** Resolves area and linear mass for either a catalog EN/AISC code or an inline MemberSection row (#1030). */
export function resolveRowMetrics(row: WeldmentCutListDraftRow): { readonly code: string; readonly areaMm2: number; readonly linearMassKgPerM: number } | null {
  const standard = evaluateStandardFrameProfile(row.code);
  if (standard) {
    return { code: standard.code, areaMm2: standard.areaMm2, linearMassKgPerM: standard.linearMassKgPerM };
  }
  if (typeof row.areaMm2 === 'number' && Number.isFinite(row.areaMm2) && row.areaMm2 > 0) {
    return {
      code: row.code,
      areaMm2: row.areaMm2,
      linearMassKgPerM: (row.areaMm2 * 1e-6) * STEEL_DENSITY_KG_PER_M3,
    };
  }
  const rectMatch = /^(?:SHS|RHS)\s+(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i.exec(row.code.trim());
  if (rectMatch) {
    const w = Number(rectMatch[1]), h = Number(rectMatch[2]), t = Number(rectMatch[3]);
    const areaMm2 = Math.max(1, w * h - Math.max(0, w - 2 * t) * Math.max(0, h - 2 * t));
    return { code: row.code, areaMm2, linearMassKgPerM: (areaMm2 * 1e-6) * STEEL_DENSITY_KG_PER_M3 };
  }
  const roundMatch = /^CHS\s+(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i.exec(row.code.trim());
  if (roundMatch) {
    const od = Number(roundMatch[1]), t = Number(roundMatch[2]);
    const rOut = od / 2, rIn = Math.max(0, rOut - t);
    const areaMm2 = Math.max(1, Math.PI * (rOut * rOut - rIn * rIn));
    return { code: row.code, areaMm2, linearMassKgPerM: (areaMm2 * 1e-6) * STEEL_DENSITY_KG_PER_M3 };
  }
  return null;
}

/** Builds a deterministic weldment cut-list CSV string via `@barocss/cad-frames/cutlist`. */
export function buildStandardWeldmentCutListCsv(
  rows: readonly WeldmentCutListDraftRow[],
  material = 'Structural Steel S355 / A36',
): { readonly csv: string; readonly totalLengthMm: number; readonly totalMassKg: number; readonly itemCount: number } {
  const pieces: CutPiece[] = [];
  let totalLengthMm = 0;
  let totalMassKg = 0;

  for (const row of rows) {
    const metrics = resolveRowMetrics(row);
    if (!metrics) continue;
    const qty = Math.max(1, Math.round(row.quantity));
    const len = Math.max(10, row.lengthMm);
    const unitMassKg = metrics.linearMassKgPerM * (len / 1000);
    totalLengthMm += len * qty;
    totalMassKg += unitMassKg * qty;
    const endKind = row.endCut === 'mitre-45' ? 'mitre' as const : 'square' as const;
    const mitreDeg = row.endCut === 'mitre-45' ? 45 : 0;
    for (let i = 0; i < qty; i++) {
      pieces.push({
        id: `${row.id}-${i + 1}`,
        section: metrics.code,
        area: metrics.areaMm2,
        mirrored: false,
        reversible: true,
        axisLength: len,
        fromVolume: false,
        longPoint: len,
        volume: metrics.areaMm2 * len,
        ends: [
          { end: 'start', kind: endKind, point: 0, mitre: mitreDeg, bevel: 0 },
          { end: 'end', kind: endKind, point: len, mitre: mitreDeg, bevel: 0 },
        ],
        material,
        density: 7.85,
      });
    }
  }

  const list = cutList(pieces, { density: 7.85, material });
  const csv = exportCutListCsv(list);
  return {
    csv,
    totalLengthMm,
    totalMassKg,
    itemCount: pieces.length,
  };
}

