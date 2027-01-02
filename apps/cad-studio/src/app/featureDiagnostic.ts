import { formatFilletErrorMessage } from '../modeling/filletEditSync';
// Structured 3D kernel diagnostic resolution, deterministic zero-token safe-limit repair,
// and structured AI chat handoff (#930).
// Consumes #907 `KernelDiagnostic` payloads directly when present on `FriendlyError`,
// and falls back to deterministic extraction for the top kernel refusal families
// (Shell, Fillet/Chamfer, Draft, Sew, Frame butt-joint) so Studio always highlights
// offending 3D entities/locations with actionable 1-click recovery.
import { bodyName, type Selection, type Values } from '@barocss/cad-model/app';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { isShellNode, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { FeatureFailure } from './failedFeature';
import type { ChatOutboxMessage } from '../ui/ChatPanel';
import { humanizeFaceName } from './humanizeEntityIds';
import { computeSheetSafeMaxThicknessMm, computeShellSafeMaxThicknessMm } from './gizmoSafeLimits';
import { diagnoseFilletBottleneck, type FilletEdgeRef } from './filletTangentAndBottleneck';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

/** Unit for numeric bounds carried by a structured `KernelDiagnostic` (compatible with #907). */
export type KernelDiagnosticUnit = 'mm' | 'deg' | 'count' | 'ratio' | 'unitless';

/**
 * Structured diagnostic payload matching #907 (`@barocss/cad` `KernelDiagnostic`).
 */
export interface KernelDiagnostic {
  readonly diagnosticCode: string;
  readonly entityIds?: readonly string[];
  readonly measured?: number;
  readonly limit?: number;
  readonly unit?: KernelDiagnosticUnit;
  readonly location?: readonly [number, number, number];
  readonly recoveryHint?: string;
  readonly context?: Readonly<Record<string, unknown>>;
}

export type DiagnosticFamily = 'shell' | 'thicken' | 'fillet' | 'chamfer' | 'draft' | 'sew' | 'frame' | 'offset' | 'generic';

export interface SafeLimitRepair {
  /** HUD value key or edited node field key (e.g. 't', 'r', 'd', 'deg', 'tolerance'). */
  readonly fieldKey: string;
  /** Human-readable primary action button label (e.g. "Apply safe value (2.8 mm)"). */
  readonly label: string;
  /** Safe numeric value to apply without an LLM round-trip. */
  readonly value: number;
  readonly unit: KernelDiagnosticUnit;
  readonly measured?: number;
  readonly limit: number;
  readonly source: 'kernel-diagnostic' | 'detail-parse' | 'geometry-bound';
}

export interface ResolvedDiagnosticEntity {
  readonly id: string;
  readonly label?: string;
  readonly kind: 'face' | 'edge' | 'body' | 'point';
  readonly centroid?: readonly [number, number, number];
  readonly segments?: readonly (readonly [Vec3, Vec3])[];
  readonly faceRef?: { readonly body: number; readonly face: number };
  readonly edgeRef?: { readonly body: number; readonly edge: number };
  readonly bodyIndex?: number;
}

export interface ResolvedFeatureDiagnostic {
  readonly failure: FeatureFailure;
  readonly diagnostic: KernelDiagnostic;
  readonly family: DiagnosticFamily;
  readonly severity: 'error' | 'warning';
  /** Compact one-line summary shown on the 3D canvas callout (measured vs limit + offending entity). */
  readonly summary: string;
  readonly entities: readonly ResolvedDiagnosticEntity[];
  /** 3D point where the on-canvas diagnostic callout and beacon anchor. */
  readonly anchorPoint: readonly [number, number, number] | null;
  /** Optional zero-token deterministic numeric repair when a safe bound is available. */
  readonly safeRepair: SafeLimitRepair | null;
  /** Optional 1-click Face Overflow (`Strict -> Auto consume`) toggle when a Fillet/Chamfer exceeds an adjacent wall. */
  readonly overflowRepair?: { readonly fieldKey: string; readonly value: string } | null;
  /** Pre-built context chips for offending entities when handing off to AI Chat. */
  readonly aiChips: readonly { readonly kind: 'face' | 'edge' | 'body'; readonly name: string }[];
  /** Origin of the failure (live command HUD vs committed history editor). */
  readonly origin: 'hud' | 'history' | 'model';
  readonly commandId?: string;
  readonly featureIndex?: number;
}

export interface ResolveFeatureDiagnosticInput {
  readonly error: FeatureFailure;
  readonly bodies: readonly BodyResult[];
  readonly doc?: StudioDoc;
  readonly selection?: Selection;
  readonly commandId?: string;
  readonly values?: Values;
  readonly featureIndex?: number;
  readonly node?: ModelNode;
  readonly origin?: 'hud' | 'history' | 'model';
}

/** Runtime guard for #907 `KernelDiagnostic` payloads. */
export function isKernelDiagnostic(value: unknown): value is KernelDiagnostic {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const d = value as Record<string, unknown>;
  if (typeof d.diagnosticCode !== 'string' || !d.diagnosticCode) return false;
  if (d.entityIds !== undefined && (!Array.isArray(d.entityIds) || !d.entityIds.every(x => typeof x === 'string'))) return false;
  if (d.measured !== undefined && (typeof d.measured !== 'number' || !Number.isFinite(d.measured))) return false;
  if (d.limit !== undefined && (typeof d.limit !== 'number' || !Number.isFinite(d.limit))) return false;
  if (d.unit !== undefined && d.unit !== 'mm' && d.unit !== 'deg' && d.unit !== 'count' && d.unit !== 'ratio' && d.unit !== 'unitless') return false;
  if (d.location !== undefined && (!Array.isArray(d.location) || d.location.length !== 3 || !d.location.every(x => typeof x === 'number' && Number.isFinite(x)))) return false;
  if (d.recoveryHint !== undefined && typeof d.recoveryHint !== 'string') return false;
  if (d.context !== undefined && (typeof d.context !== 'object' || d.context === null || Array.isArray(d.context))) return false;
  return true;
}

/** Extracts an attached #907 `KernelDiagnostic` from a `FeatureFailure` if present. */
export function readNativeDiagnostic(error: FeatureFailure): KernelDiagnostic | undefined {
  const maybe = (error as FeatureFailure & { diagnostic?: unknown }).diagnostic;
  return isKernelDiagnostic(maybe) ? maybe : undefined;
}

function roundSafe(value: number, unit: KernelDiagnosticUnit): number {
  if (!Number.isFinite(value)) return value;
  const decimals = unit === 'deg' ? 1 : value >= 10 ? 1 : value >= 1 ? 2 : 3;
  const scale = 10 ** decimals;
  return Math.floor(value * scale) / scale;
}

export function formatDiagnosticValue(value: number, unit: KernelDiagnosticUnit = 'mm'): string {
  const rounded = Math.abs(value) >= 100
    ? value.toFixed(1)
    : Math.abs(value) >= 1
      ? Number(value.toFixed(2)).toString()
      : Number(value.toFixed(3)).toString();
  if (unit === 'deg') return `${rounded}°`;
  if (unit === 'unitless') return `${rounded}`;
  if (unit === 'ratio') return `${rounded}×`;
  if (unit === 'count') return `${Math.round(value)}`;
  return `${rounded} mm`;
}

const isSewUnmatchedCount = (diagnostic: KernelDiagnostic): boolean =>
  diagnostic.diagnosticCode === 'SEW_UNMATCHED_EDGES' && diagnostic.unit === 'count';

export function diagnosticMetricLabels(
  diagnostic: KernelDiagnostic,
  measurementDefault: 'Requested' | 'Measured',
  locale = loadStudioLocale(),
) {
  if (isSewUnmatchedCount(diagnostic)) {
    return {
      measured: studioT(locale, 'diagnostic.metric.unmatchedEdges'),
      limit: studioT(locale, 'diagnostic.metric.requiredUnmatchedEdges'),
    };
  }
  if (isIndeterminateSewCorner(diagnostic)) {
    return {
      measured: studioT(locale, 'diagnostic.metric.estimatedGap'),
      limit: studioT(locale, 'diagnostic.metric.weldTolerance'),
    };
  }
  const isLowerBound =
    diagnostic.measured !== undefined
    && diagnostic.limit !== undefined
    && Number.isFinite(diagnostic.measured)
    && Number.isFinite(diagnostic.limit)
    && diagnostic.measured < diagnostic.limit
    && !(diagnostic.measured < 0 && diagnostic.limit < 0);
  return {
    measured: studioT(locale, measurementDefault === 'Requested' ? 'diagnostic.metric.requested' : 'diagnostic.metric.measured'),
    limit: studioT(locale, isLowerBound ? 'diagnostic.metric.safeMin' : 'diagnostic.metric.safeMax'),
  };
}

export const isIndeterminateSewCorner = (diagnostic: KernelDiagnostic): boolean => diagnostic.diagnosticCode === 'SEW_INDETERMINATE_CORNER';

/** Classifies a feature refusal into one of the top CAD diagnostic families. */
export function classifyDiagnosticFamily(
  error: FeatureFailure,
  native?: KernelDiagnostic,
  commandId?: string,
  node?: ModelNode,
): DiagnosticFamily {
  const code = (native?.diagnosticCode ?? error.code ?? '').toUpperCase();
  const text = `${error.title} ${error.detail} ${error.hint}`.toLowerCase();
  const cmd = (commandId ?? node?.kind ?? '').toLowerCase();

  // 1. Explicit diagnostic codes take highest priority (native #907 or mapped error codes).
  if (code === 'SEW_UNMATCHED_EDGES' || code.startsWith('SEW')) return 'sew';
  if (code.startsWith('SHELL')) return 'shell';
  if (code.startsWith('CHAMFER')) return 'chamfer';
  if (code.startsWith('FILLET') || code.includes('RADIUS_EXCEEDS')) {
    return cmd === 'chamfer' ? 'chamfer' : 'fillet';
  }
  if (code.startsWith('DRAFT')) return 'draft';
  if (code.startsWith('BEAD') || code.startsWith('FRAME')) return 'frame';

  // 2. Explicit active command or edited feature node kind wins over generic prose words
  //    (e.g. a Split/Draft/Boolean error mentioning "closed shell" must not be misclassified as 'shell').
  if (cmd) {
    if (cmd === 'shell') return 'shell';
    if (cmd === 'thicken') return 'thicken';
    if (cmd === 'chamfer') return 'chamfer';
    if (cmd.includes('fillet') || cmd === 'full-round') return 'fillet';
    if (cmd === 'draft' || cmd === 'pivot-face') return 'draft';
    if (cmd === 'sew') return 'sew';
    if (cmd === 'offset-face' || cmd === 'offset-surface' || cmd === 'offset' || cmd === 'offset-face-edit') return 'offset';
    if (cmd.startsWith('frame')) return 'frame';
    return 'generic';
  }

  // 3. Prose fallback only when neither diagnostic code nor command/node kind identifies the family.
  if (/\bshell\b/.test(text)) return 'shell';
  if (/\bchamfer\b/.test(text)) return 'chamfer';
  if (/\bfillet\b/.test(text)) return 'fillet';
  if (/\bdraft\b/.test(text)) return 'draft';
  if (/\bsew(?:ing)?\b/.test(text)) return 'sew';
  if (/\b(?:butt[- ]joint|weld bead|frame member)\b/.test(text)) return 'frame';
  return 'generic';
}

const ENTITY_ID_RE = /\b(?:n\d+\.[a-z0-9_[\]-]+(?:\|n\d+\.[a-z0-9_[\]-]+)?|b\d+)\b/gi;
const COORD_RE = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/;

function parseEntityIdsFromText(text: string): string[] {
  const matches = text.match(ENTITY_ID_RE) ?? [];
  return [...new Set(matches)];
}

function parseLocationFromText(text: string): readonly [number, number, number] | undefined {
  const m = COORD_RE.exec(text);
  if (!m) return undefined;
  const coords: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return coords.every(Number.isFinite) ? coords : undefined;
}

function parseNumericBoundsFromText(
  family: DiagnosticFamily,
  text: string,
  values?: Values,
  node?: ModelNode,
): { measured?: number; limit?: number; unit?: KernelDiagnosticUnit } {
  const unit: KernelDiagnosticUnit = family === 'draft' ? 'deg' : 'mm';

  // Pattern 1: explicit "measured ... > / exceeds / max ... limit"
  const pairMm = /(-?\d+(?:\.\d+)?)\s*mm\b[^.\n]{0,60}?\b(?:exceeds?|over|greater than|larger than|max(?:imum)?|limit|<=|at most|must be (?:under|below|less than))\s*(?:of\s*)?(-?\d+(?:\.\d+)?)\s*mm/i.exec(text);
  if (pairMm) {
    return { measured: Number(pairMm[1]), limit: Number(pairMm[2]), unit: 'mm' };
  }

  // Pattern 2: "safe max: 2.8 mm" / "max 2.8 mm" / "limit 2.8 mm" / "at most 2.8 mm"
  const maxMm = /\b(?:safe\s+max|maximum|max|limit|at\s+most|must\s+be\s+(?:under|below|less\s+than))\s*:?\s*(-?\d+(?:\.\d+)?)\s*mm\b/i.exec(text);
  const maxDeg = /\b(?:below|under|less\s+than|max(?:imum)?|limit)\s*:?\s*(-?\d+(?:\.\d+)?)\s*(?:°|deg)/i.exec(text);

  // Extract currently requested value from HUD values or edited feature node.
  let measured: number | undefined;
  if (family === 'shell' || family === 'thicken') {
    const raw = values?.t ?? (isShellNode(node) ? node.thickness : node?.kind === 'thicken' ? node.thickness : undefined);
    if (typeof raw === 'number' || (typeof raw === 'string' && raw !== '')) {
      const n = Number(raw);
      if (Number.isFinite(n)) measured = n;
    }
  } else if (family === 'fillet') {
    const raw = values?.r ?? values?.radius ?? (node?.kind === 'fillet' ? (node as { radius?: unknown }).radius : undefined);
    if (typeof raw === 'number' || (typeof raw === 'string' && raw !== '')) {
      const n = Number(raw);
      if (Number.isFinite(n)) measured = n;
    }
  } else if (family === 'chamfer') {
    const raw1 = values?.d ?? values?.distance ?? (node?.kind === 'chamfer' ? (node as { distance?: unknown }).distance : undefined);
    const isTwoDist = values?.profile === 'two-distance'
      || (values?.profile === undefined && node?.kind === 'chamfer' && (node as { distance2?: unknown }).distance2 !== undefined);
    const raw2 = isTwoDist
      ? (values?.d2 ?? values?.distance2 ?? (node?.kind === 'chamfer' ? (node as { distance2?: unknown }).distance2 : undefined))
      : undefined;
    const n1 = typeof raw1 === 'number' || (typeof raw1 === 'string' && raw1 !== '') ? Number(raw1) : NaN;
    const n2 = typeof raw2 === 'number' || (typeof raw2 === 'string' && raw2 !== '') ? Number(raw2) : NaN;
    const picked = Number.isFinite(n2) && (!Number.isFinite(n1) || n2 > n1) ? n2 : n1;
    if (Number.isFinite(picked)) measured = picked;
  } else if (family === 'offset') {
    const raw = values?.d ?? values?.distance ?? (node?.kind === 'offset-face' ? (node as { distance?: unknown }).distance : undefined);
    if (typeof raw === 'number' || (typeof raw === 'string' && raw !== '')) {
      const n = Number(raw);
      if (Number.isFinite(n)) measured = n;
    }
  } else if (family === 'draft') {
    const raw = values?.deg ?? values?.angle ?? (node?.kind === 'draft' ? (node as { angle?: unknown }).angle : undefined);
    if (typeof raw === 'number' || (typeof raw === 'string' && raw !== '')) {
      const n = Number(raw);
      if (Number.isFinite(n)) measured = n;
    }
  } else if (family === 'sew') {
    const gap = /\bgap\s*(?:of\s*)?(-?\d+(?:\.\d+)?)\s*mm\b/i.exec(text);
    if (gap) measured = Number(gap[1]);
  }

  if (maxMm) return { measured, limit: Number(maxMm[1]), unit: 'mm' };
  // Pattern 2b: fillet kernel rollover bound ("rolling over the next face arrives with R10.4") (#1703).
  if (family === 'fillet' || family === 'chamfer') {
    const arrivesWithR = /\barrives?\s+with\s+R\s*(\d+(?:\.\d+)?)\b/i.exec(text);
    if (arrivesWithR) {
      const lim = Number(arrivesWithR[1]);
      if (Number.isFinite(lim) && lim > 0) {
        return { measured, limit: lim, unit: 'mm' };
      }
    }
  }
  if (maxDeg) {
    const degLimit = Number(maxDeg[1]);
    // Do not misattribute a trailing angle clause (e.g. "and draft angle under 85°") in a
    // multi-parameter validation message when a non-angle length/depth/width field is the actual
    // violated parameter (<= 0) and the draft/angle field itself is within bounds (#1550).
    if (family !== 'draft') {
      const nodeRecord = node as Record<string, unknown> | undefined;
      const nonAngleKeys = ['depth', 'width', 'length', 'height', 'radius', 'diameter', 'size'] as const;
      let violatedLength: number | undefined;
      for (const k of nonAngleKeys) {
        const raw = values?.[k] ?? nodeRecord?.[k];
        if (typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '')) {
          const n = Number(raw);
          if (Number.isFinite(n) && n <= 0) {
            violatedLength = n;
            break;
          }
        }
      }
      const rawAngle = values?.draftAngle ?? values?.angle ?? values?.deg ?? nodeRecord?.draftAngle ?? nodeRecord?.angle;
      const angleNum = (typeof rawAngle === 'number' || (typeof rawAngle === 'string' && rawAngle.trim() !== '')) ? Number(rawAngle) : NaN;
      const angleWithinLimit = Number.isFinite(angleNum) && Math.abs(angleNum) < degLimit;
      if (violatedLength !== undefined && angleWithinLimit) {
        return { measured: violatedLength, unit: 'mm' };
      }
    }
    return { measured, limit: degLimit, unit: 'deg' };
  }

  // Pattern 3: Draft 45° hard limit
  if (family === 'draft' && measured !== undefined && Math.abs(measured) >= 45) {
    return { measured, limit: 44, unit: 'deg' };
  }

  return { ...(measured !== undefined ? { measured, unit } : {}) };
}

/** Collects entity IDs from the active viewport selection as fallback when kernel text omits explicit names. */
function selectionEntityIds(selection: Selection | undefined, bodies: readonly BodyResult[]): string[] {
  if (!selection) return [];
  const ids: string[] = [];
  for (const ref of selection.edges) {
    const name = bodies[ref.body]?.mesh.edges[ref.edge]?.names[0];
    if (name) ids.push(name);
  }
  for (const ref of selection.faces) {
    const face = bodies[ref.body]?.mesh.faces[ref.face];
    const name = face?.nativePlaneName ?? face?.name.split('+')[0];
    if (name) ids.push(name);
  }
  for (const bodyIndex of selection.bodies) {
    const key = bodies[bodyIndex]?.key;
    if (key) ids.push(key);
  }
  return [...new Set(ids)];
}

/** Resolves persistent face/edge/body IDs against evaluated bodies to obtain 3D centroids and edge segments. */
export function resolveDiagnosticEntities(
  entityIds: readonly string[],
  bodies: readonly BodyResult[],
  doc?: StudioDoc,
  preferredBodyIndices?: readonly number[],
  restrictToPreferredBodies = false,
): ResolvedDiagnosticEntity[] {
  const out: ResolvedDiagnosticEntity[] = [];
  const seen = new Set<string>();
  const preferredOrder = preferredBodyIndices && preferredBodyIndices.length > 0
    ? [...new Set(preferredBodyIndices.filter(idx => Number.isInteger(idx) && idx >= 0 && idx < bodies.length))]
    : [];
  const searchOrder: number[] = preferredOrder.length > 0
    ? restrictToPreferredBodies
      ? preferredOrder
      : [
          ...preferredOrder,
          ...bodies.map((_, idx) => idx).filter(idx => !preferredOrder.includes(idx)),
        ]
    : bodies.map((_, idx) => idx);

  for (const rawId of entityIds) {
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    let matched = false;
    for (const bIdx of searchOrder) {
      const body = bodies[bIdx];
      const mesh = body.mesh;

      // 1. Edge match (e.g. "n1.side0|n1.top")
      const eIdx = mesh.edges.findIndex(e => e.names.includes(id));
      if (eIdx >= 0) {
        const edge = mesh.edges[eIdx];
        const mid: [number, number, number] = [
          (edge.a[0] + edge.b[0]) / 2,
          (edge.a[1] + edge.b[1]) / 2,
          (edge.a[2] + edge.b[2]) / 2,
        ];
        const segments: Array<readonly [Vec3, Vec3]> = [[edge.a, edge.b] as const];
        out.push({
          id,
          kind: 'edge',
          centroid: mid,
          segments,
          edgeRef: { body: bIdx, edge: eIdx },
          bodyIndex: bIdx,
        });
        matched = true;
        break;
      }

      // 2. Face match (e.g. "n2.side3" or "n1.top")
      const fIdx = mesh.faces.findIndex(f =>
        f.name === id || f.nativePlaneName === id || f.name.split('+').includes(id),
      );
      if (fIdx >= 0) {
        const face = mesh.faces[fIdx];
        // Collect boundary edges touching this face for crisp 3D outline highlighting.
        const faceNames = new Set([id, face.name, ...(face.nativePlaneName ? [face.nativePlaneName] : []), ...face.name.split('+')]);
        const segments: Array<readonly [Vec3, Vec3]> = [];
        for (const edge of mesh.edges) {
          const touches = edge.names.some(en => en.split('|').some(part => faceNames.has(part)));
          if (!touches) continue;
          segments.push([edge.a, edge.b] as const);
        }
        const readableFace = doc ? humanizeFaceName(id, doc) : undefined;
        out.push({
          id,
          ...(readableFace && readableFace !== id ? { label: readableFace } : {}),
          kind: 'face',
          centroid: [face.centroid[0], face.centroid[1], face.centroid[2]],
          ...(segments.length > 0 ? { segments } : {}),
          faceRef: { body: bIdx, face: fIdx },
          bodyIndex: bIdx,
        });
        matched = true;
        break;
      }

      // 3. Body key match (e.g. "b1")
      if (body.key === id) {
        const { min, max } = mesh.bounds;
        const rawBodyName = doc ? bodyName(doc, body) : undefined;
        const readableBody = rawBodyName ? formatTreeFeatureLabel(rawBodyName, loadStudioLocale()) : undefined;
        out.push({
          id,
          ...(readableBody && readableBody !== id ? { label: readableBody } : {}),
          kind: 'body',
          centroid: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
          bodyIndex: bIdx,
        });
        matched = true;
        break;
      }
    }

    if (!matched) {
      out.push({ id, kind: id.includes('|') ? 'edge' : id.startsWith('b') && /^b\d+$/.test(id) ? 'body' : 'face' });
    }
  }
  return out;
}

/** Estimates a conservative safe geometric upper bound when the kernel error did not carry an explicit numeric limit. */
function estimateGeometrySafeLimit(
  family: DiagnosticFamily,
  measured: number | undefined,
  entities: readonly ResolvedDiagnosticEntity[],
  bodies: readonly BodyResult[],
  values?: Values,
): { limit: number; unit: KernelDiagnosticUnit } | null {
  const targetBody = bodies[entities[0]?.bodyIndex ?? 0];
  if (family === 'thicken') {
    const sheet = targetBody?.topology?.kind === 'sheet'
      ? targetBody
      : bodies.find(b => b?.topology?.kind === 'sheet');
    const safe = computeSheetSafeMaxThicknessMm(sheet, values?.side);
    if (safe !== null && safe > 0 && (measured === undefined || safe < measured)) {
      return { limit: safe, unit: 'mm' };
    }
    return null;
  }
  if (family === 'offset' && targetBody?.topology?.kind === 'sheet') {
    const safe = computeSheetSafeMaxThicknessMm(targetBody, 'one');
    if (safe !== null && safe > 0 && measured !== undefined && Number.isFinite(measured) && Math.abs(measured) > safe) {
      return { limit: measured < 0 ? -safe : safe, unit: 'mm' };
    }
    return null;
  }
  if (targetBody?.topology?.kind === 'sheet') return null;

  if (family === 'offset') {
    const body = targetBody;
    if (!body || measured === undefined || !Number.isFinite(measured) || measured === 0) return null;
    const { min, max } = body.mesh.bounds;
    const spans = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].filter(d => Number.isFinite(d) && d > 1e-6);
    if (spans.length === 0) return null;
    const minSpan = Math.min(...spans);
    const safeMag = roundSafe(Math.max(0.1, minSpan * 0.9), 'mm');
    if (safeMag > 0 && Math.abs(measured) > safeMag) {
      return { limit: measured < 0 ? -safeMag : safeMag, unit: 'mm' };
    }
    return null;
  }

  if (family === 'shell') {
    const body = targetBody;
    if (!body) return null;
    // Single Source of Truth with slider max (`gizmoSafeLimits.computeShellSafeMaxThicknessMm`),
    // accounting for open face normals when present so open-top boxes are not falsely capped (#1355).
    const openNormals: (readonly [number, number, number])[] = [];
    for (const ent of entities) {
      if (ent.faceRef) {
        const face = bodies[ent.faceRef.body]?.mesh.faces[ent.faceRef.face];
        if (face?.normal) openNormals.push(face.normal);
      }
    }
    const safe = computeShellSafeMaxThicknessMm(body.mesh.bounds, openNormals);
    if (safe !== null && safe > 0 && (measured === undefined || safe < measured)) {
      return { limit: safe, unit: 'mm' };
    }
  }

  if (family === 'fillet' || family === 'chamfer') {
    const body = targetBody;
    if (!body) return null;
    const mesh = body.mesh;
    const { min, max } = mesh.bounds;
    const bodySpans = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].filter(d => Number.isFinite(d) && d > 1e-6);
    const minBodySpan = bodySpans.length > 0 ? Math.min(...bodySpans) : Infinity;

    // Collect adjacent face indices from resolved edge/face entities so closed circular edges (where a === b)
    // and face-scoped kernel refusals still derive an accurate geometric safe radius (#1152).
    const adjFaceIndices = new Set<number>();
    let minPositiveEdgeLen = Infinity;
    for (const ent of entities) {
      if (ent.edgeRef && ent.edgeRef.body === (ent.bodyIndex ?? 0)) {
        const edge = mesh.edges[ent.edgeRef.edge];
        if (edge) {
          for (const fi of edge.faces) {
            if (fi >= 0 && fi < mesh.faces.length) adjFaceIndices.add(fi);
          }
          const chord = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]);
          if (chord > 1e-4 && chord < minPositiveEdgeLen) minPositiveEdgeLen = chord;
        }
      } else if (ent.faceRef && ent.faceRef.body === (ent.bodyIndex ?? 0)) {
        if (ent.faceRef.face >= 0 && ent.faceRef.face < mesh.faces.length) {
          adjFaceIndices.add(ent.faceRef.face);
        }
      }
    }

    let minFaceLimit = Infinity;
    const P = mesh.positions;
    const vertCount = Math.floor(P.length / 3);
    const facesToInspect = adjFaceIndices.size > 0
      ? [...adjFaceIndices]
      : mesh.faces.map((_, idx) => idx);
    for (const fi of facesToInspect) {
      const f = mesh.faces[fi];
      if (!f) continue;
      if (f.kind === 'curved' && typeof f.radius === 'number' && Number.isFinite(f.radius) && f.radius > 0.05) {
        const curvedSafe = f.radius >= 1 ? f.radius - 0.1 : f.radius * 0.9;
        if (curvedSafe > 0 && curvedSafe < minFaceLimit) minFaceLimit = curvedSafe;
      }
      if (adjFaceIndices.has(fi) && mesh.faceOfVertex.length > 0) {
        let fx0 = Infinity, fy0 = Infinity, fz0 = Infinity;
        let fx1 = -Infinity, fy1 = -Infinity, fz1 = -Infinity;
        let count = 0;
        for (let v = 0; v < Math.min(vertCount, mesh.faceOfVertex.length); v++) {
          if (mesh.faceOfVertex[v] !== fi) continue;
          const k = v * 3;
          const x = P[k], y = P[k + 1], z = P[k + 2];
          if (x < fx0) fx0 = x; if (x > fx1) fx1 = x;
          if (y < fy0) fy0 = y; if (y > fy1) fy1 = y;
          if (z < fz0) fz0 = z; if (z > fz1) fz1 = z;
          count++;
        }
        if (count >= 3) {
          const nonZeroSpans = [fx1 - fx0, fy1 - fy0, fz1 - fz0].filter(s => s > 1e-3);
          if (nonZeroSpans.length > 0) {
            const faceWidth = Math.min(...nonZeroSpans);
            if (faceWidth < minFaceLimit) minFaceLimit = faceWidth;
          }
        }
      }
    }

    const candidates = [
      Number.isFinite(minFaceLimit) ? minFaceLimit : Infinity,
      Number.isFinite(minBodySpan) ? minBodySpan : Infinity,
      Number.isFinite(minPositiveEdgeLen) ? minPositiveEdgeLen * 0.45 : Infinity,
    ].filter(c => Number.isFinite(c) && c > 0);
    if (candidates.length > 0) {
      const bound = Math.min(...candidates);
      // Never fabricate an unverified `measured * 0.5` safe limit when the geometric AABB/chord bound
      // does not actually prove a tighter upper limit than `measured` (#1523).
      if (measured !== undefined && bound >= measured) {
        return null;
      }
      const safe = roundSafe(bound, 'mm');
      if (safe > 0 && (measured === undefined || safe < measured)) {
        return { limit: safe, unit: 'mm' };
      }
    }
  }

  if (family === 'draft' && measured !== undefined) {
    const abs = Math.abs(measured);
    if (abs >= 45) {
      return { limit: measured < 0 ? -40 : 40, unit: 'deg' };
    }
    if (abs > 1) {
      const reduced = roundSafe(abs * 0.5, 'deg');
      if (reduced > 0) return { limit: measured < 0 ? -reduced : reduced, unit: 'deg' };
    }
  }

  return null;
}

function fieldKeyForFamily(family: DiagnosticFamily, values?: Values, node?: ModelNode): string | null {
  if (family === 'shell') {
    if (values) return 't' in values ? 't' : null;
    if (node) return isShellNode(node) ? 'thickness' : null;
    return 't';
  }
  if (family === 'thicken') {
    if (values) return 't' in values ? 't' : 'thickness' in values ? 'thickness' : null;
    if (node) return node.kind === 'thicken' ? 'thickness' : null;
    return 't';
  }
  if (family === 'fillet') {
    if (values) return 'r' in values ? 'r' : 'radius' in values ? 'radius' : null;
    if (node) return node.kind === 'fillet' ? 'radius' : null;
    return 'r';
  }
  if (family === 'chamfer') {
    if (values) return 'd' in values ? 'd' : 'distance' in values ? 'distance' : null;
    if (node) return node.kind === 'chamfer' ? 'distance' : null;
    return 'd';
  }
  if (family === 'draft') {
    if (values) return 'deg' in values ? 'deg' : 'angle' in values ? 'angle' : null;
    if (node) return node.kind === 'draft' ? 'angle' : null;
    return 'deg';
  }
  if (family === 'offset') {
    if (values) return 'd' in values ? 'd' : 'distance' in values ? 'distance' : null;
    if (node) return node.kind === 'offset-face' || node.kind === 'offset-surface' ? 'distance' : null;
    return 'd';
  }
  if (family === 'sew') {
    if (values && 'tolerance' in values) return 'tolerance';
    return null;
  }
  return null;
}

function buildDiagnosticSummary(
  family: DiagnosticFamily,
  diagnostic: KernelDiagnostic,
  failure: FeatureFailure,
  safeRepair: SafeLimitRepair | null,
  entities: readonly ResolvedDiagnosticEntity[] = [],
): string {
  const locale = loadStudioLocale();
  const detailText = `${failure.title} ${failure.detail} ${failure.hint}`;
  if (/dome:.*inner hole loop/i.test(detailText) || /dome on faces with holes is not supported/i.test(detailText)) {
    return studioT(locale, 'diagnostic.domeHoledFace');
  }
  if (diagnostic.diagnosticCode === 'CAM_UNDERCUT' || /\[CAM_UNDERCUT\]/i.test(detailText)) {
    const isFlatFace = /flat[\s-]*face/i.test(detailText);
    return studioT(locale, isFlatFace ? 'diagnostic.camUndercutFlat' : 'diagnostic.camUndercutRoller');
  }
  const familyLabel = family === 'generic'
    ? failure.title
    : family[0].toUpperCase() + family.slice(1);
  const firstEntity = entities[0];
  const entityLabel = firstEntity?.label ?? diagnostic.entityIds?.[0];
  const unit = diagnostic.unit ?? (family === 'draft' ? 'deg' : 'mm');

  const entitySuffix = entityLabel ? ` (${entityLabel})` : '';

  if (family === 'shell' && diagnostic.measured !== undefined && safeRepair) {
    return studioT(locale, 'diagnostic.summary.shell', {
      measured: formatDiagnosticValue(diagnostic.measured, unit),
      entity: entitySuffix,
      safe: formatDiagnosticValue(safeRepair.value, safeRepair.unit),
    });
  }
  if ((family === 'fillet' || family === 'chamfer') && diagnostic.measured !== undefined && safeRepair) {
    return studioT(
      locale,
      family === 'fillet' ? 'diagnostic.summary.fillet' : 'diagnostic.summary.chamfer',
      {
        measured: formatDiagnosticValue(diagnostic.measured, unit),
        entity: entitySuffix,
        safe: formatDiagnosticValue(safeRepair.value, safeRepair.unit),
      },
    );
  }
  if (family === 'thicken' && /folds across a tight curve/i.test(detailText)) {
    return studioT(locale, 'diagnostic.thicken.foldsTitle');
  }
  if (family === 'fillet' && diagnostic.diagnosticCode === 'RADIUS_EXCEEDS_FACE') {
    return formatFilletErrorMessage(diagnostic.diagnosticCode, locale);
  }
  if (family === 'fillet' && diagnostic.diagnosticCode === 'RADIUS_EXCEEDS_CIRCLE') {
    return studioT(locale, 'diagnostic.radiusExceedsCircle.title');
  }
  if (family === 'fillet' && diagnostic.diagnosticCode === 'RADIUS_EXCEEDS_CURVATURE') {
    return studioT(locale, 'diagnostic.radiusExceedsCurvature.title');
  }
  if (family === 'fillet' && diagnostic.diagnosticCode === 'CONTACT_LEAVES_FACE') {
    return studioT(locale, 'diagnostic.contactLeavesFace.title');
  }
  if (family === 'draft' && diagnostic.measured !== undefined && safeRepair) {
    return studioT(locale, 'diagnostic.summary.draft', {
      measured: formatDiagnosticValue(diagnostic.measured, unit),
      entity: entitySuffix,
      safe: formatDiagnosticValue(safeRepair.value, safeRepair.unit),
    });
  }
  if (family === 'sew') {
    if (isIndeterminateSewCorner(diagnostic)) return failure.title;
    if (isSewUnmatchedCount(diagnostic)) {
      const n = diagnostic.measured;
      return n === undefined ? 'Sew has unmatched edges' : `Sew: ${formatDiagnosticValue(n, 'count')} unmatched ${n === 1 ? 'edge' : 'edges'}`;
    }
    const gapText = diagnostic.measured !== undefined ? ` ${formatDiagnosticValue(diagnostic.measured, 'mm')} gap` : ' open gap';
    const locText = diagnostic.location
      ? ` at (${diagnostic.location.map(n => Number(n.toFixed(2))).join(', ')}) mm`
      : entityLabel ? ` at ${entityLabel}` : '';
    return `Sew${gapText}${locText}${safeRepair ? ` — ${studioT(locale, 'diagnostic.metric.safeMax')}: ${formatDiagnosticValue(safeRepair.value, safeRepair.unit)}` : ''}`;
  }
  if (family === 'frame') {
    const limitText = safeRepair ? ` — ${studioT(locale, 'diagnostic.metric.safeMax')}: ${formatDiagnosticValue(safeRepair.value, safeRepair.unit)}` : '';
    return `${failure.title}${entitySuffix}${limitText}`;
  }
  if (diagnostic.measured !== undefined && diagnostic.limit !== undefined) {
    const summaryUnit: KernelDiagnosticUnit =
      unit === 'ratio'
      && (diagnostic.context?.unitless === true || diagnostic.context?.fieldKey === 'k' || diagnostic.context?.fieldKey === 'kFactor')
        ? 'unitless'
        : unit;
    return studioT(locale, 'diagnostic.summary.vsLimit', {
      title: family === 'fillet' ? studioT(locale, 'diagnostic.radiusExceedsFace.title') : failure.title,
      measured: formatDiagnosticValue(diagnostic.measured, summaryUnit),
      limit: formatDiagnosticValue(diagnostic.limit, summaryUnit),
      entity: entitySuffix,
    });
  }
  return entityLabel ? `${failure.title} · ${entityLabel}` : failure.title;
}

/**
 * Resolves any `FeatureFailure` (with or without a #907 native `KernelDiagnostic`) into a complete
 * 3D-anchored `ResolvedFeatureDiagnostic` ready for viewport overlay, 1-click safe repair, and AI handoff.
 */
const STANDALONE_PRIMITIVE_COMMANDS = new Set([
  'box', 'cylinder', 'sphere', 'cone', 'torus', 'tube', 'wedge', 'prism', 'coil', 'capsule', 'ellipsoid',
  'subd-box', 'subd-sphere', 'subd-cylinder', 'subd-cone', 'subd-torus', 'subd-tube', 'subd-plane',
  'gear', 'gear-mesh', 'gear-rack', 'rack', 'internal-gear', 'bevel-gear', 'worm-pair', 'worm-wheel', 'spring',
  'cam', 'pulley', 'sprocket', 'belt-drive',
]);

export function resolveFeatureDiagnostic(input: ResolveFeatureDiagnosticInput): ResolvedFeatureDiagnostic {
  const { error, bodies, selection, commandId, values, featureIndex, node, origin = 'hud' } = input;
  const native = readNativeDiagnostic(error);
  const family = classifyDiagnosticFamily(error, native, commandId, node);
  const fullText = `${error.title}. ${error.detail} ${error.hint}`;

  const parsedIds = parseEntityIdsFromText(fullText);
  const isStandalonePrimitive = Boolean(commandId && STANDALONE_PRIMITIVE_COMMANDS.has(commandId)) || error.code === 'PRIMITIVE_SIZE';
  const selIds = isStandalonePrimitive ? [] : selectionEntityIds(selection, bodies);
  const entityIds = native?.entityIds?.length
    ? [...native.entityIds]
    : parsedIds.length > 0
      ? parsedIds
      : selIds;

  const preferredBodyIndices = selection
    ? [
        ...selection.faces.map(f => f.body),
        ...selection.edges.map(e => e.body),
        ...selection.bodies,
      ]
    : [];
  const bodyScopedFamily = family === 'shell' || family === 'fillet' || family === 'chamfer' || family === 'draft';
  const entities = resolveDiagnosticEntities(
    entityIds,
    bodies,
    input.doc,
    preferredBodyIndices,
    bodyScopedFamily && preferredBodyIndices.length > 0,
  );
  const parsedBounds = parseNumericBoundsFromText(family, fullText, values, node);
  const isPositiveOnlyFamily = family === 'shell' || family === 'thicken' || family === 'fillet' || family === 'chamfer';
  // Filter negative internal kernel failure sentinels (e.g. fillet returning measured: -7 alongside limit: 0.1 mm)
  // when the user actually requested a positive value (#1536).
  const isNegativeSentinelFromKernel = isPositiveOnlyFamily
    && native?.measured !== undefined
    && Number.isFinite(native.measured)
    && native.measured < 0
    && !(parsedBounds.measured !== undefined && Number.isFinite(parsedBounds.measured) && parsedBounds.measured <= 0);
  const measured = isNegativeSentinelFromKernel
    ? parsedBounds.measured
    : (native?.measured ?? parsedBounds.measured);
  let limit = native?.limit ?? parsedBounds.limit;
  let unit: KernelDiagnosticUnit | undefined = native?.unit ?? parsedBounds.unit;
  let repairSource: SafeLimitRepair['source'] = native?.limit !== undefined
    ? 'kernel-diagnostic'
    : parsedBounds.limit !== undefined
      ? 'detail-parse'
      : 'geometry-bound';

  const diagCodeUpper = (native?.diagnosticCode ?? error.code ?? '').toUpperCase();
  const isTopologicalFilletRefusal = (family === 'fillet' || family === 'chamfer') && (
    diagCodeUpper === 'FILLET_CHAIN'
    || diagCodeUpper === 'TANGENT_FACES'
    || diagCodeUpper === 'VERTEX_BLEND_UNSUPPORTED'
    || /closed perimeter|닫힌 둘레|open chain|열린 구간|tangent|smooth seam|매끄럽게|접선 경계|vertex blend/i.test(fullText)
  );
  const nonNumericRefusal = error.code === 'CAPABILITY'
    || error.code === 'REFERENCE'
    || error.code === 'BAD_REFERENCE'
    || error.code === 'INPUT'
    || error.code === 'NO_TARGET'
    || error.code === 'SELECTION'
    || isTopologicalFilletRefusal;

  const isLowerBoundViolation = isPositiveOnlyFamily && measured !== undefined && Number.isFinite(measured) && measured <= 0;

  if (isLowerBoundViolation) {
    // Lower-bound violation (e.g. Shell -2 mm <= 0): suggest minimum valid positive value (0.1 mm),
    // never an upper safe max like 8 mm (#1344).
    limit = 0.1;
    unit = 'mm';
    repairSource = 'geometry-bound';
  } else if (limit === undefined && !nonNumericRefusal) {
    const estimated = estimateGeometrySafeLimit(family, measured, entities, bodies, values);
    if (estimated) {
      limit = estimated.limit;
      unit = estimated.unit;
      repairSource = 'geometry-bound';
    }
  } else if (family === 'shell' && limit !== undefined && Number.isFinite(limit) && unit === 'mm') {
    // Kernel shell diagnostics (e.g. SHELL_NO_HOLLOW / SHELL_OPENING_WALL_LIMIT) can report the
    // full body span where the cavity collapses to zero (e.g. 8 mm for an 8 mm tall box).
    // Cap to the single-source safe cavity limit (45% of minDim, matching the HUD slider max)
    // whenever the reported limit exceeds it, while preserving already-safe limits (e.g. 2.8 mm <= 3.6 mm).
    const targetBody = bodies[entities[0]?.bodyIndex ?? 0];
    const openNormals: (readonly [number, number, number])[] = [];
    for (const fSel of selection?.faces ?? []) {
      const face = bodies[fSel.body]?.mesh.faces[fSel.face];
      if (face?.normal) openNormals.push(face.normal);
    }
    const geomSafe = targetBody?.topology?.kind !== 'sheet'
      ? computeShellSafeMaxThicknessMm(targetBody?.mesh.bounds, openNormals)
      : null;
    if (geomSafe !== null && geomSafe > 0 && limit > geomSafe) {
      limit = geomSafe;
      repairSource = 'geometry-bound';
    }
  }
  if ((family === 'chamfer' || family === 'fillet') && !isLowerBoundViolation && limit !== undefined && Number.isFinite(limit) && unit === 'mm' && selection) {
    // Cap oversized kernel chamfer/fillet bounds (e.g. body-wide 45 mm fallback on a 9 mm face, #569)
    // against the tightest geometric bottleneck of the actually selected edges or face boundary edges.
    const selectedRefs: FilletEdgeRef[] = selection.edges.map(e => ({ body: e.body, edge: e.edge }));
    if (selectedRefs.length === 0 && selection.faces.length > 0) {
      const seen = new Set<string>();
      for (const fSel of selection.faces) {
        const mesh = bodies[fSel.body]?.mesh;
        if (!mesh) continue;
        for (let ei = 0; ei < mesh.edges.length; ei++) {
          const edge = mesh.edges[ei];
          if (!edge || edge.boundary) continue;
          if (edge.faces[0] === fSel.face || edge.faces[1] === fSel.face) {
            const key = `${fSel.body}:${ei}`;
            if (!seen.has(key)) {
              seen.add(key);
              selectedRefs.push({ body: fSel.body, edge: ei });
            }
          }
        }
      }
    }
    if (selectedRefs.length > 0) {
      const bottleneck = diagnoseFilletBottleneck(bodies, selectedRefs, measured ?? limit);
      const geomSafe = bottleneck?.maxSafeRadiusMm ?? null;
      if (geomSafe !== null && geomSafe > 0 && limit > geomSafe) {
        limit = geomSafe;
        repairSource = 'geometry-bound';
      }
    }
  }

  const location = native?.location ?? parseLocationFromText(fullText);
  const metricDefault: 'Requested' | 'Measured' = isNegativeSentinelFromKernel && measured !== undefined
    ? 'Requested'
    : 'Measured';
  const diagnostic: KernelDiagnostic = {
    diagnosticCode: native?.diagnosticCode ?? error.code ?? `${family.toUpperCase()}_REFUSAL`,
    ...(entityIds.length > 0 ? { entityIds } : {}),
    ...(measured !== undefined ? { measured } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(unit ? { unit } : {}),
    ...(location ? { location } : {}),
    ...(native?.recoveryHint || error.hint ? { recoveryHint: native?.recoveryHint ?? error.hint } : {}),
    ...(native?.context || metricDefault === 'Requested' ? { context: { ...(native?.context ?? {}), ...(metricDefault === 'Requested' ? { replacedNegativeSentinel: true } : {}) } } : {}),
  };

  // Compute 1-click deterministic safe-limit repair when a finite safe numeric bound exists.
  let safeRepair: SafeLimitRepair | null = null;
  const contextFieldKey = typeof diagnostic.context?.fieldKey === 'string' ? diagnostic.context.fieldKey : null;
  const fieldKey = fieldKeyForFamily(family, values, node) ?? contextFieldKey;
  const unitMatchesFamily = family === 'draft'
    ? unit === 'deg'
    : family === 'shell' || family === 'thicken' || family === 'fillet' || family === 'chamfer' || family === 'sew' || family === 'offset'
      ? unit === 'mm'
      : Boolean(contextFieldKey && (unit === 'mm' || unit === 'count' || unit === 'deg'));
  if (fieldKey && !nonNumericRefusal && limit !== undefined && Number.isFinite(limit) && unit && unitMatchesFamily && !isIndeterminateSewCorner(diagnostic) && !isSewUnmatchedCount(diagnostic)) {
    let candidate = limit;
    if (unit === 'deg' && family === 'draft') {
      const sign = measured !== undefined && measured < 0 && candidate > 0 ? -1 : 1;
      const mag = Math.abs(candidate) >= 45 ? 44 : Math.abs(candidate);
      candidate = (candidate < 0 ? -1 : sign) * mag;
    } else if (
      unit === 'mm'
      && (family === 'fillet' || family === 'chamfer')
      && (
        diagnostic.diagnosticCode === 'RADIUS_EXCEEDS_CIRCLE'
        || diagnostic.diagnosticCode === 'RADIUS_EXCEEDS_CURVATURE'
        || /strictly smaller|smaller than (?:the circle|that face)/i.test(
          `${diagnostic.recoveryHint ?? ''} ${error.hint ?? ''}`,
        )
      )
    ) {
      const step = candidate >= 10 ? 0.1 : candidate >= 1 ? 0.05 : 0.005;
      candidate = Math.max(0.005, candidate - step);
    }
    const safeVal = roundSafe(candidate, unit);
    const valid = unit === 'deg'
      ? safeVal !== 0 && Math.abs(safeVal) < 45
      : family === 'offset'
        ? safeVal !== 0
        : safeVal > 0;
    const distinct = measured === undefined || Math.abs(safeVal - measured) > 1e-6;
    if (valid && distinct) {
      safeRepair = {
        fieldKey,
        label: studioT(loadStudioLocale(), 'diagnostic.applySafeValueUnit', { value: formatDiagnosticValue(safeVal, unit) }),
        value: safeVal,
        unit,
        ...(measured !== undefined ? { measured } : {}),
        limit,
        source: repairSource,
      };
    }
  }
  // Ensure Fillet and Chamfer symmetrically offer a 1-click `0.1 mm` safe-value button when radius/distance <= 0 (#1882).
  if (!safeRepair && fieldKey && (family === 'fillet' || family === 'chamfer')) {
    const rawVal = Number(values?.[fieldKey]);
    if (Number.isFinite(rawVal) && rawVal <= 0) {
      safeRepair = {
        fieldKey,
        label: studioT(loadStudioLocale(), 'diagnostic.applySafeValueUnit', { value: formatDiagnosticValue(0.1, 'mm') }),
        value: 0.1,
        unit: 'mm',
        measured: rawVal,
        limit: 0.1,
        source: 'geometry-bound',
      };
    }
  }

  // Anchor 3D callout at diagnostic.location -> primary entity centroid -> midpoint of first segment -> body center.
  const firstSegment = entities.find(e => e.segments?.length)?.segments?.[0];
  const segmentMid: readonly [number, number, number] | null = firstSegment
    ? [
        (firstSegment[0][0] + firstSegment[1][0]) / 2,
        (firstSegment[0][1] + firstSegment[1][1]) / 2,
        (firstSegment[0][2] + firstSegment[1][2]) / 2,
      ]
    : null;
  const fallbackBodyCenter: readonly [number, number, number] | null = bodies[0]
    ? [
        (bodies[0].mesh.bounds.min[0] + bodies[0].mesh.bounds.max[0]) / 2,
        (bodies[0].mesh.bounds.min[1] + bodies[0].mesh.bounds.max[1]) / 2,
        (bodies[0].mesh.bounds.min[2] + bodies[0].mesh.bounds.max[2]) / 2,
      ]
    : null;
  const anchorPoint = diagnostic.location
    ?? entities.find(e => e.centroid)?.centroid
    ?? segmentMid
    ?? fallbackBodyCenter;

  const summary = buildDiagnosticSummary(family, diagnostic, error, safeRepair, entities);
  const aiChips = entities
    .filter((e): e is ResolvedDiagnosticEntity & { kind: 'face' | 'edge' | 'body' } => e.kind !== 'point')
    .slice(0, 6)
    .map(e => ({ kind: e.kind, name: e.id }));

  return {
    failure: error,
    diagnostic,
    family,
    severity: 'error',
    summary,
    entities,
    anchorPoint,
    safeRepair,
    aiChips,
    origin,
    ...(commandId ? { commandId } : {}),
    ...(featureIndex !== undefined ? { featureIndex } : {}),
  };
}

/**
 * Applies a deterministic safe-limit repair directly to a committed `ModelNode` (zero LLM round-trip).
 * Returns `null` if the node kind does not match the repair field.
 */
export function applyDiagnosticSafeRepairToNode(node: ModelNode, repair: SafeLimitRepair): ModelNode | null {
  if (isShellNode(node) && (repair.fieldKey === 't' || repair.fieldKey === 'thickness')) {
    return { ...node, thickness: repair.value };
  }
  if (node.kind === 'fillet' && (repair.fieldKey === 'r' || repair.fieldKey === 'radius')) {
    return { ...node, radius: repair.value };
  }
  if (node.kind === 'chamfer' && (repair.fieldKey === 'd' || repair.fieldKey === 'distance')) {
    return { ...node, distance: repair.value };
  }
  if (node.kind === 'chamfer' && (repair.fieldKey === 'd2' || repair.fieldKey === 'distance2')) {
    return { ...node, distance2: repair.value };
  }
  if (node.kind === 'draft' && (repair.fieldKey === 'deg' || repair.fieldKey === 'angle')) {
    return { ...node, angle: repair.value };
  }
  return null;
}

function numericFieldValueForRepair(node: ModelNode, repair: SafeLimitRepair): number | undefined {
  let raw: unknown;
  if (isShellNode(node) && (repair.fieldKey === 't' || repair.fieldKey === 'thickness')) {
    raw = node.thickness;
  } else if (node.kind === 'fillet' && (repair.fieldKey === 'r' || repair.fieldKey === 'radius')) {
    raw = (node as { radius?: unknown }).radius;
  } else if (node.kind === 'chamfer' && (repair.fieldKey === 'd' || repair.fieldKey === 'distance')) {
    raw = (node as { distance?: unknown }).distance;
  } else if (node.kind === 'chamfer' && (repair.fieldKey === 'd2' || repair.fieldKey === 'distance2')) {
    raw = (node as { distance2?: unknown }).distance2;
  } else if (node.kind === 'draft' && (repair.fieldKey === 'deg' || repair.fieldKey === 'angle')) {
    raw = (node as { angle?: unknown }).angle;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/**
 * Resolves which feature index in `nodes` should receive a deterministic `SafeLimitRepair` (#735).
 * When editing an upstream feature (e.g. changing base Extrude height 12 -> 4) causes a downstream
 * Fillet/Chamfer/Shell/Draft to fail, locates that downstream node instead of silently returning null.
 */
export function resolveDiagnosticRepairTargetIndex(
  nodes: readonly ModelNode[],
  editedIndex: number,
  error: FeatureFailure,
  repair: SafeLimitRepair,
  resolved?: ResolvedFeatureDiagnostic,
): number {
  const canPatch = (idx: number): boolean =>
    idx >= 0 && idx < nodes.length && !nodes[idx]?.suppressed && applyDiagnosticSafeRepairToNode(nodes[idx], repair) !== null;

  // 1. Direct edit of the failing feature itself.
  if (canPatch(editedIndex)) return editedIndex;

  // 2. Explicit featureIndex on the resolved diagnostic.
  if (resolved?.featureIndex !== undefined && canPatch(resolved.featureIndex)) {
    return resolved.featureIndex;
  }

  // 3. Match `error.failedFeature` by explicit node id/name or `n<step>` token.
  const failedLabel = (error.failedFeature ?? '').trim();
  if (failedLabel) {
    const labelLower = failedLabel.toLowerCase();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i] as { id?: string; name?: string };
      if (!canPatch(i)) continue;
      if ((n.id && n.id.toLowerCase() === labelLower) || (n.name && n.name.toLowerCase() === labelLower)) {
        return i;
      }
    }
    const stepMatch = /\bn(\d+)\b/i.exec(failedLabel);
    if (stepMatch) {
      const stepNum = Number(stepMatch[1]);
      if (canPatch(stepNum - 1)) return stepNum - 1;
      if (canPatch(stepNum)) return stepNum;
    }
    // Match ordinal labels like "Fillet 2" / "Chamfer 1" / "Shell 1".
    const ordMatch = /\b(fillet|chamfer|shell|draft)\s+#?(\d+)\b/i.exec(failedLabel);
    if (ordMatch) {
      const targetKind = ordMatch[1].toLowerCase();
      const ordinal = Number(ordMatch[2]);
      let seen = 0;
      for (let i = 0; i < nodes.length; i++) {
        const nodeKind = isShellNode(nodes[i]) ? 'shell' : nodes[i].kind;
        if (nodeKind === targetKind) {
          seen++;
          if (seen === ordinal && canPatch(i)) return i;
        }
      }
    }
  }

  // 4. Scan downstream nodes (`i > editedIndex`) first, preferring a node whose current value matches `repair.measured`.
  const downstream: number[] = [];
  const other: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (i === editedIndex || !canPatch(i)) continue;
    if (i > editedIndex) downstream.push(i);
    else other.push(i);
  }
  const candidates = downstream.length > 0 ? downstream : other;
  if (candidates.length === 0) return -1;
  if (repair.measured !== undefined) {
    const measuredMatch = candidates.find(idx => {
      const cur = numericFieldValueForRepair(nodes[idx], repair);
      return cur !== undefined && Math.abs(cur - repair.measured!) <= 1e-3;
    });
    if (measuredMatch !== undefined) return measuredMatch;
  }
  return candidates[0];
}

/**
 * Applies a deterministic `SafeLimitRepair` to either the edited feature or the resolved downstream
 * failing feature in `nodes` (#735). Returns `null` if no compatible node exists.
 */
export function applyDiagnosticSafeRepairToNodes(
  nodes: readonly ModelNode[],
  editedIndex: number,
  error: FeatureFailure,
  repair: SafeLimitRepair,
  resolved?: ResolvedFeatureDiagnostic,
): { readonly nodes: ModelNode[]; readonly targetIndex: number } | null {
  const targetIndex = resolveDiagnosticRepairTargetIndex(nodes, editedIndex, error, repair, resolved);
  if (targetIndex < 0) return null;
  const patched = applyDiagnosticSafeRepairToNode(nodes[targetIndex], repair);
  if (!patched) return null;
  return {
    targetIndex,
    nodes: nodes.map((n, i) => (i === targetIndex ? patched : n)),
  };
}

/**
 * Builds a `Selection` targeting the resolved offending faces/edges/bodies so Studio can highlight
 * and attach them to the AI Chat turn context (#908).
 */
export function selectionFromDiagnostic(resolved: ResolvedFeatureDiagnostic): Selection | null {
  const faces = resolved.entities.flatMap(e => (e.faceRef ? [{ body: e.faceRef.body, face: e.faceRef.face }] : []));
  const edges = resolved.entities.flatMap(e => (e.edgeRef ? [{ body: e.edgeRef.body, edge: e.edgeRef.edge }] : []));
  const bodies = resolved.entities
    .filter(e => e.kind === 'body' && e.bodyIndex !== undefined)
    .map(e => e.bodyIndex!);
  if (!faces.length && !edges.length && !bodies.length) return null;
  return { faces, edges, bodies };
}

/**
 * Builds a structured AI Chat outbox payload carrying the exact `KernelDiagnostic` JSON,
 * offending entity chips, and live viewport capture flag (#908) for 1-click AI repair handoff.
 */
export function buildDiagnosticAiHandoff(resolved: ResolvedFeatureDiagnostic): ChatOutboxMessage {
  const target = resolved.failure.failedFeature
    ?? (resolved.commandId ? `${resolved.commandId} command` : 'the failing feature');
  const payload = {
    ...resolved.diagnostic,
    title: resolved.failure.title,
    ...(resolved.failure.failedFeature ? { failedFeature: resolved.failure.failedFeature } : {}),
    ...(resolved.commandId ? { command: resolved.commandId } : {}),
    ...(resolved.featureIndex !== undefined ? { featureIndex: resolved.featureIndex } : {}),
  };
  const text = [
    `Fix the kernel refusal on ${target}: ${resolved.summary}.`,
    'Propose the minimal geometry or parameter adjustment that preserves design intent and clears the refusal.',
    `[KernelDiagnostic]\n${JSON.stringify(payload)}`,
  ].join('\n\n');

  return {
    id: Date.now(),
    text,
    includeViewport: true,
    ...(resolved.aiChips.length > 0 ? { chips: resolved.aiChips } : {}),
  };
}
