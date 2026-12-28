import { unwrapTransformNodeIndex, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  analyzeBarocadAssemblyClearance,
  type BarocadCompileSuccess,
  type BarocadFlexPipeSpec,
  type BarocadGearInstanceSpec,
  type BarocadMateSpec,
  type BarocadStudySpec,
} from './barocadCompiler';
import {
  clampMateValuesAgainstCollision,
  getArticulatedMates,
  getMateLimits,
} from './barocadRuntimeWiring';
import {
  bodyMatchesPartName,
  collectFlexPipeBodyIndices,
  collectKinematicDescendantPartNames,
} from './mateCollisionGuard';
import { isBeltPulleyContactPair } from './kinematics/rigidMeshCollider';
import { computeBodyVolumeMm3 } from './buildTelemetry';

export { isBeltPulleyContactPair };

export const FOUR_GATE_MIN_STROKE_PCT = 80;
const OVERLAP_MARGIN_MM = 0.35;
const RAY_EPS_X = 1.7320508e-4;
const RAY_EPS_Y = 2.2360679e-4;

export interface StaticOverlapPair {
  readonly bodyAKey: string;
  readonly bodyAName: string;
  readonly bodyBKey: string;
  readonly bodyBName: string;
  readonly overlapMm: readonly [number, number, number];
  readonly overlapVolumeMm3: number;
  readonly minClearanceMm?: number;
  readonly exact?: boolean;
}

export interface TightClearancePair {
  readonly bodyAName: string;
  readonly bodyBName: string;
  readonly minClearanceMm: number;
}

export interface MateStrokeResult {
  readonly mateId: string;
  readonly partA: string;
  readonly partB: string;
  readonly minLimit: number;
  readonly maxLimit: number;
  readonly achievedMin: number;
  readonly achievedMax: number;
  readonly achievedPct: number;
  readonly passed: boolean;
  readonly blockedAtValue?: number;
  readonly blockerBodyId?: string;
}

export interface FloatingBodyDiagnostic {
  readonly bodyId: string;
  readonly nearestBodyId: string;
  readonly gapMm: number;
}

export interface DisconnectedIslandDiagnostic {
  readonly bodyIds: readonly string[];
  readonly nearestMainBodyId: string;
  readonly gapMm: number;
}

export interface DisconnectedPipeEndpointDiagnostic {
  readonly bodyId: string;
  readonly axis: 'x' | 'y' | 'z';
  readonly end: 'min' | 'max';
  readonly gapMm: number;
  readonly nearestBodyId: string;
}

export interface BarocadQualityAudit {
  readonly unusedParams: readonly string[];
  readonly floatingBodies: readonly FloatingBodyDiagnostic[];
  readonly disconnectedIslands?: readonly DisconnectedIslandDiagnostic[];
  readonly openPipeEndpoints?: readonly DisconnectedPipeEndpointDiagnostic[];
  readonly studyMaterialWarning: string | null;
}

export interface CoplanarOverlapWarning {
  readonly bodyAName: string;
  readonly bodyBName: string;
  readonly axis: 'x' | 'y' | 'z' | 'custom';
  readonly offset: number;
  readonly areaMm2: number;
}

export interface FourGateEvaluation {
  readonly allPassed: boolean;
  readonly gate1Manifold: {
    readonly passed: boolean;
    readonly solidCount: number;
    readonly nonManifoldBodies: readonly string[];
  };
  readonly gate2StaticInterference: {
    readonly passed: boolean;
    readonly overlappingPairs: readonly StaticOverlapPair[];
    readonly interferenceVolumeMm3?: number;
    readonly minClearanceMm?: number | null;
    readonly tightClearancePairs?: readonly TightClearancePair[];
    readonly coplanarOverlaps?: readonly CoplanarOverlapWarning[];
    readonly source?: 'exact-kernel' | 'mesh-fallback';
  };
  readonly gate3KinematicStroke: {
    readonly passed: boolean;
    readonly minStrokePct: number;
    readonly mateResults: readonly MateStrokeResult[];
    readonly failingMates: readonly MateStrokeResult[];
  };
  readonly gate4StressCoherence: {
    readonly passed: boolean;
    readonly stressIsStale: boolean;
    readonly hasStressResult: boolean;
    readonly loadCaseCount: number;
  };
  readonly qualityAudit?: BarocadQualityAudit;
}

export interface EvaluateFourGatesInput {
  readonly bodies: readonly BodyResult[];
  readonly doc: StudioDoc;
  readonly compiled?: BarocadCompileSuccess;
  readonly source?: string;
  readonly mates?: readonly BarocadMateSpec[];
  readonly studies?: readonly BarocadStudySpec[];
  readonly gears?: readonly BarocadGearInstanceSpec[];
  readonly flexPipes?: readonly BarocadFlexPipeSpec[];
  readonly stressIsStale?: boolean;
  readonly hasStressResult?: boolean;
  readonly loadCaseCount?: number;
}

const DEFAULT_TIGHT_CLEARANCE_MM = 0.5;
const FLOATING_GAP_TOL_MM = 2.5;

const POLYMER_MAT_RE = /(?:^|[^a-zA-Z])(abs|pla|petg|nylon|polycarbonate|resin|acrylic|pvc|plastic|polymer)(?:$|[^a-zA-Z])/i;
const WOOD_MAT_RE = /(?:^|[^a-zA-Z])(oak|walnut|wood|plywood|timber|mahogany|maple|pine|cedar|birch|ash|beech|teak|mdf)(?:$|[^a-zA-Z])/i;
const METAL_MAT_RE = /(?:^|[^a-zA-Z])(steel|aluminum|aluminium|titanium|brass|iron|bronze|copper|alloy|chrome|inox|stainless)(?:$|[^a-zA-Z])/i;
const NON_STRUCTURAL_MAT_RE = /(?:^|[^a-zA-Z])(glass|led|emissive|fabric|velvet|curtain|rubber|tire|cushion|cloth|silk|linen)(?:$|[^a-zA-Z])/i;

type MaterialFamily = 'polymer' | 'wood' | 'metal';

function stripBarocadCommentsAndQuotes(line: string, stripQuotes: boolean): string {
  let out = '';
  let inQuote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuote) {
      if (ch === '\\' && i + 1 < line.length) {
        if (!stripQuotes) out += line.slice(i, i + 2);
        i += 1;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
        if (stripQuotes) out += '""';
        else out += ch;
        continue;
      }
      if (!stripQuotes) out += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      if (!stripQuotes) out += ch;
      continue;
    }
    if (ch === '#') break;
    out += ch;
  }
  return out;
}

const DECLARATION_HEADER_RE = /^\s*(?:part|subassembly|material|sketch|study|place)\s+[A-Za-z_][A-Za-z0-9_]*/;
const NON_EXPR_ENUM_ARG_RE =
  /(?<![A-Za-z0-9_])(?:axis|face|align|style|material|color|type|kind|mode|profile)\s*=\s*(?:"[^"]*"|'[^']*'|[A-Za-z_][A-Za-z0-9_]*)(?=$|[\s,)\]])/g;
const KEYWORD_ARG_LHS_RE = /(?<![A-Za-z0-9_!=<>])([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/g;
const PLACE_ALIAS_RE = /\bas\s+[A-Za-z_][A-Za-z0-9_]*/g;
const MEMBER_ACCESS_RE = /\.[A-Za-z_][A-Za-z0-9_]*/g;

function stripNonExpressionIdentifiers(line: string, isDeclarationLine: boolean): string {
  let out = isDeclarationLine ? line.replace(DECLARATION_HEADER_RE, '') : line;
  out = out.replace(PLACE_ALIAS_RE, '');
  out = out.replace(NON_EXPR_ENUM_ARG_RE, '');
  out = out.replace(KEYWORD_ARG_LHS_RE, ' =');
  out = out.replace(MEMBER_ACCESS_RE, '');
  return out;
}

/** Detects top-level `param <name> = ...` declarations never referenced as expression values in the `.barocad` script. */
export function detectUnusedBarocadParams(source: string | null | undefined): readonly string[] {
  if (!source || !source.trim()) return [];
  const rawLines = source.split(/\r?\n/);
  const codeLines = rawLines.map(line => stripBarocadCommentsAndQuotes(line, true));

  const declarations: { readonly name: string; readonly lineIndex: number }[] = [];
  const seen = new Set<string>();
  const scanFragments: { readonly lineIndex: number; readonly text: string }[] = [];

  for (let i = 0; i < codeLines.length; i++) {
    const line = codeLines[i]!;
    const paramMatch = line.match(/^\s*param\s+([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (paramMatch) {
      const name = paramMatch[1]!;
      if (!seen.has(name)) {
        seen.add(name);
        declarations.push({ name, lineIndex: i });
      }
      const rhsText = stripNonExpressionIdentifiers(paramMatch[2] ?? '', false);
      scanFragments.push({ lineIndex: i, text: rhsText });
    } else if (line.trim()) {
      scanFragments.push({ lineIndex: i, text: stripNonExpressionIdentifiers(line, true) });
    }
  }

  const unused: string[] = [];
  for (const decl of declarations) {
    const wordRe = new RegExp(`\\b${decl.name}\\b`);
    let used = false;
    for (const frag of scanFragments) {
      if (frag.lineIndex === decl.lineIndex) continue;
      if (wordRe.test(frag.text)) {
        used = true;
        break;
      }
    }
    if (!used) unused.push(decl.name);
  }
  return unused;
}

function bodyBoundsGapMm(
  a: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] },
  b: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] },
): number {
  const dx = Math.max(b.min[0] - a.max[0], a.min[0] - b.max[0], 0);
  const dy = Math.max(b.min[1] - a.max[1], a.min[1] - b.max[1], 0);
  const dz = Math.max(b.min[2] - a.max[2], a.min[2] - b.max[2], 0);
  return Math.hypot(dx, dy, dz);
}

interface SolidAdjacencyGraph {
  readonly valid: readonly {
    readonly body: BodyResult;
    readonly label: string;
    readonly volume: number;
    readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  }[];
  readonly adj: readonly (readonly number[])[];
}

function buildSolidAdjacencyGraph(
  bodies: readonly BodyResult[],
  mates: readonly BarocadMateSpec[] = [],
  doc?: StudioDoc,
  flexPipes: readonly BarocadFlexPipeSpec[] = [],
): SolidAdjacencyGraph {
  const flexSet = doc
    ? collectFlexPipeBodyIndices(bodies, doc, flexPipes)
    : new Set<number>();

  const valid: {
    readonly body: BodyResult;
    readonly label: string;
    readonly volume: number;
    readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  }[] = [];

  for (let i = 0; i < bodies.length; i++) {
    if (flexSet.has(i)) continue;
    const body = bodies[i]!;
    const volume = computeBodyVolumeMm3(body);
    if (!isSolidBody(body) || volume <= 0) continue;
    const bounds = body.mesh?.bounds;
    if (
      !bounds
      || !Number.isFinite(bounds.min[0]) || !Number.isFinite(bounds.max[0])
      || !Number.isFinite(bounds.min[1]) || !Number.isFinite(bounds.max[1])
      || !Number.isFinite(bounds.min[2]) || !Number.isFinite(bounds.max[2])
    ) {
      continue;
    }
    valid.push({ body, label: bodyLabel(body, doc, i), volume, bounds });
  }

  const matchesRef = (entry: (typeof valid)[number], ref: string): boolean =>
    doc
      ? bodyMatchesPartName(entry.body, ref, doc)
      : entry.label === ref || entry.label.startsWith(`${ref}.`) || entry.label.startsWith(`${ref}_`) || entry.body.key === ref;

  const adj: number[][] = Array.from({ length: valid.length }, () => []);
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      let linked = bodyBoundsGapMm(valid[i]!.bounds, valid[j]!.bounds) <= FLOATING_GAP_TOL_MM;
      if (!linked && mates.length > 0) {
        for (const m of mates) {
          if (
            (matchesRef(valid[i]!, m.partA) && matchesRef(valid[j]!, m.partB))
            || (matchesRef(valid[i]!, m.partB) && matchesRef(valid[j]!, m.partA))
          ) {
            linked = true;
            break;
          }
        }
      }
      if (linked) {
        adj[i]!.push(j);
        adj[j]!.push(i);
      }
    }
  }

  return { valid, adj };
}

function detectFloatingBodiesFromGraph(graph: SolidAdjacencyGraph): readonly FloatingBodyDiagnostic[] {
  const { valid, adj } = graph;
  if (valid.length <= 1) return [];

  let globalMinZ = Infinity;
  for (const entry of valid) {
    if (entry.bounds.min[2] < globalMinZ) globalMinZ = entry.bounds.min[2];
  }

  const visited = new Set<number>();
  const queue: number[] = [];
  for (let i = 0; i < valid.length; i++) {
    if (valid[i]!.bounds.min[2] <= globalMinZ + FLOATING_GAP_TOL_MM) {
      visited.add(i);
      queue.push(i);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adj[curr]!) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  const floating: FloatingBodyDiagnostic[] = [];
  for (let i = 0; i < valid.length; i++) {
    if (visited.has(i)) continue;
    let bestGap = Infinity;
    let nearestBodyId = valid[0]!.label;
    for (const connIdx of visited) {
      const gap = bodyBoundsGapMm(valid[i]!.bounds, valid[connIdx]!.bounds);
      if (gap < bestGap) {
        bestGap = gap;
        nearestBodyId = valid[connIdx]!.label;
      }
    }
    floating.push({
      bodyId: valid[i]!.label,
      nearestBodyId,
      gapMm: Math.round(Math.max(0, bestGap) * 10) / 10,
    });
  }
  return floating;
}

/**
 * Detects disconnected/floating solid bodies using an AABB connected-components BFS (`<= 2.5 mm`
 * proximity or explicit `mate` link) seeded from all grounded bodies (`min.z <= globalMinZ + 2.5 mm`).
 */
export function detectFloatingBodies(
  bodies: readonly BodyResult[],
  mates: readonly BarocadMateSpec[] = [],
  doc?: StudioDoc,
  flexPipes: readonly BarocadFlexPipeSpec[] = [],
): readonly FloatingBodyDiagnostic[] {
  return detectFloatingBodiesFromGraph(buildSolidAdjacencyGraph(bodies, mates, doc, flexPipes));
}

function detectDisconnectedIslandsFromGraph(
  graph: SolidAdjacencyGraph,
  excludeBodyIds?: ReadonlySet<string>,
): readonly DisconnectedIslandDiagnostic[] {
  const { valid, adj } = graph;
  if (valid.length <= 1) return [];

  const seen = new Set<number>();
  const components: { readonly indices: number[]; readonly totalVolume: number }[] = [];

  for (let i = 0; i < valid.length; i++) {
    if (seen.has(i)) continue;
    const indices: number[] = [];
    let totalVolume = 0;
    const queue: number[] = [i];
    seen.add(i);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      indices.push(curr);
      totalVolume += valid[curr]!.volume;
      for (const next of adj[curr]!) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    components.push({ indices, totalVolume });
  }

  if (components.length <= 1) return [];

  let mainIdx = 0;
  for (let ci = 1; ci < components.length; ci++) {
    const cand = components[ci]!;
    const best = components[mainIdx]!;
    if (
      cand.totalVolume > best.totalVolume
      || (Math.abs(cand.totalVolume - best.totalVolume) <= 1e-6 && cand.indices.length > best.indices.length)
    ) {
      mainIdx = ci;
    }
  }

  const mainComp = components[mainIdx]!;
  const islands: DisconnectedIslandDiagnostic[] = [];
  for (let ci = 0; ci < components.length; ci++) {
    if (ci === mainIdx) continue;
    const comp = components[ci]!;
    const bodyIds = comp.indices
      .map(idx => valid[idx]!.label)
      .filter(id => !excludeBodyIds?.has(id));
    if (bodyIds.length === 0) continue;

    let bestGap = Infinity;
    let nearestMainBodyId = valid[mainComp.indices[0]!]!.label;
    for (const aIdx of comp.indices) {
      for (const bIdx of mainComp.indices) {
        const gap = bodyBoundsGapMm(valid[aIdx]!.bounds, valid[bIdx]!.bounds);
        if (gap < bestGap) {
          bestGap = gap;
          nearestMainBodyId = valid[bIdx]!.label;
        }
      }
    }
    islands.push({
      bodyIds,
      nearestMainBodyId,
      gapMm: Math.round(Math.max(0, bestGap) * 10) / 10,
    });
  }

  return islands;
}

/**
 * Detects disconnected orphan assembly islands (including grounded components resting on `z = 0`
 * that are detached from the main assembly by `> 2.5 mm` with no connecting `mate`).
 */
export function detectDisconnectedIslands(
  bodies: readonly BodyResult[],
  mates: readonly BarocadMateSpec[] = [],
  doc?: StudioDoc,
  flexPipes: readonly BarocadFlexPipeSpec[] = [],
  excludeBodyIds?: ReadonlySet<string>,
): readonly DisconnectedIslandDiagnostic[] {
  return detectDisconnectedIslandsFromGraph(
    buildSolidAdjacencyGraph(bodies, mates, doc, flexPipes),
    excludeBodyIds,
  );
}

function classifyMaterialFamily(name: string): MaterialFamily | null {
  if (NON_STRUCTURAL_MAT_RE.test(name)) return null;
  if (WOOD_MAT_RE.test(name)) return 'wood';
  if (METAL_MAT_RE.test(name)) return 'metal';
  if (POLYMER_MAT_RE.test(name)) return 'polymer';
  return null;
}

/**
 * Flags mismatches between a `study` structural material (`abs`/`pla`/`petg`/`nylon`, wood, or metal)
 * and the dominant structural `material` declarations in the `.barocad` script.
 */
export function detectStudyMaterialMismatch(
  source: string | null | undefined,
  studies: readonly Pick<BarocadStudySpec, 'name' | 'material'>[] = [],
): string | null {
  if (!source || !source.trim() || studies.length === 0) return null;
  const codeLines = source.split(/\r?\n/).map(line => stripBarocadCommentsAndQuotes(line, false));
  const declared = new Map<string, MaterialFamily>();
  for (const line of codeLines) {
    const matMatch = line.match(/^\s*material\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (!matMatch) continue;
    const matName = matMatch[1]!;
    const family = classifyMaterialFamily(matName);
    if (family) declared.set(matName, family);
  }
  if (declared.size === 0) return null;

  const usageByFamily: Record<MaterialFamily, number> = { polymer: 0, wood: 0, metal: 0 };
  const sampleNameByFamily: Partial<Record<MaterialFamily, string>> = {};
  const joinedCode = codeLines.join('\n');
  for (const [matName, family] of declared) {
    const refRe = new RegExp(`\\bmaterial\\s*=\\s*${matName}\\b`, 'g');
    const hits = joinedCode.match(refRe)?.length ?? 0;
    const weight = hits > 0 ? hits : 1;
    usageByFamily[family] += weight;
    if (!sampleNameByFamily[family]) sampleNameByFamily[family] = matName;
  }

  const ranked = (['polymer', 'wood', 'metal'] as const)
    .map(family => ({ family, count: usageByFamily[family] }))
    .filter(e => e.count > 0)
    .sort((a, b) => b.count - a.count);
  if (ranked.length === 0) return null;
  if (ranked.length >= 2 && ranked[0]!.count === ranked[1]!.count) return null;

  const dominantFamily = ranked[0]!.family;
  const dominantName = sampleNameByFamily[dominantFamily] ?? dominantFamily;

  for (const study of studies) {
    const studyMat = study.material?.trim();
    if (!studyMat) continue;
    const studyFamily = classifyMaterialFamily(studyMat);
    if (!studyFamily || studyFamily === dominantFamily) continue;
    return `Study "${study.name}" uses ${studyMat} (${studyFamily}), but dominant frame material is ${dominantName} (${dominantFamily}).`;
  }
  return null;
}

function roundVolMm3(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value < 0.05 ? Number(value.toPrecision(3)) : Math.round(value * 10) / 10;
}

function roundMm2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function isSolidBody(body: BodyResult): boolean {
  return (
    body.role !== 'infill'
    && !body.band
    && (body.mesh?.indices?.length ?? 0) >= 12
    && (body.mesh?.positions?.length ?? 0) >= 9
  );
}

function bodyLabel(body: BodyResult, doc: StudioDoc | undefined, idx: number): string {
  const docName = doc?.bodies?.[body.key]?.name?.trim();
  const rawName = (body as { readonly name?: string }).name?.trim();
  return docName || rawName || body.key || `body_${idx + 1}`;
}

function shareSamePartPrefix(labelA: string, labelB: string): boolean {
  const dotA = labelA.indexOf('.');
  const dotB = labelB.indexOf('.');
  if (dotA > 0 && dotB > 0) {
    return labelA.slice(0, dotA) === labelB.slice(0, dotB);
  }
  return false;
}

function areFastenedTogether(
  bodyA: BodyResult,
  bodyB: BodyResult,
  mates: readonly BarocadMateSpec[],
  doc: StudioDoc,
): boolean {
  for (const m of mates) {
    if (m.kind !== 'fastened') continue;
    const ab =
      bodyMatchesPartName(bodyA, m.partA, doc) && bodyMatchesPartName(bodyB, m.partB, doc);
    const ba =
      bodyMatchesPartName(bodyA, m.partB, doc) && bodyMatchesPartName(bodyB, m.partA, doc);
    if (ab || ba) return true;
  }
  return false;
}

function sampleInteriorCandidates(body: BodyResult): Float64Array {
  const pos = body.mesh.positions;
  const idx = body.mesh.indices;
  const triCount = Math.floor(idx.length / 3);
  const stride = Math.max(1, Math.floor(triCount / 40));
  const out: number[] = [];
  for (let ti = 0; ti < triCount; ti += stride) {
    const i0 = idx[ti * 3]! * 3;
    const i1 = idx[ti * 3 + 1]! * 3;
    const i2 = idx[ti * 3 + 2]! * 3;
    const cx = (pos[i0]! + pos[i1]! + pos[i2]!) / 3;
    const cy = (pos[i0 + 1]! + pos[i1 + 1]! + pos[i2 + 1]!) / 3;
    const cz = (pos[i0 + 2]! + pos[i1 + 2]! + pos[i2 + 2]!) / 3;
    out.push(cx, cy, cz);
  }
  return new Float64Array(out);
}

function pointToTriangleMinDist(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return Math.hypot(apx, apy, apz);

  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return Math.hypot(bpx, bpy, bpz);

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return Math.hypot(px - (ax + v * abx), py - (ay + v * aby), pz - (az + v * abz));
  }

  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return Math.hypot(cpx, cpy, cpz);

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return Math.hypot(px - (ax + w * acx), py - (ay + w * acy), pz - (az + w * acz));
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return Math.hypot(
      px - (bx + w * (cx - bx)),
      py - (by + w * (cy - by)),
      pz - (bz + w * (cz - bz)),
    );
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return Math.hypot(
    px - (ax + abx * v + acx * w),
    py - (ay + aby * v + acy * w),
    pz - (az + abz * v + acz * w),
  );
}

/** Strict interior check using perturbed +Z ray-cast parity and minimum surface distance > margin. */
function isPointStrictlyInsideBody(
  px: number,
  py: number,
  pz: number,
  body: BodyResult,
  marginMm: number,
): boolean {
  const b = body.mesh.bounds;
  if (
    px <= b.min[0] + marginMm || px >= b.max[0] - marginMm
    || py <= b.min[1] + marginMm || py >= b.max[1] - marginMm
    || pz <= b.min[2] + marginMm || pz >= b.max[2] - marginMm
  ) {
    return false;
  }

  const pos = body.mesh.positions;
  const idx = body.mesh.indices;
  const triCount = Math.floor(idx.length / 3);
  const qx = px + RAY_EPS_X;
  const qy = py + RAY_EPS_Y;
  let crossings = 0;

  for (let ti = 0; ti < triCount; ti++) {
    const i0 = idx[ti * 3]! * 3;
    const i1 = idx[ti * 3 + 1]! * 3;
    const i2 = idx[ti * 3 + 2]! * 3;
    const ax = pos[i0]!, ay = pos[i0 + 1]!, az = pos[i0 + 2]!;
    const bx = pos[i1]!, by = pos[i1 + 1]!, bz = pos[i1 + 2]!;
    const cx = pos[i2]!, cy = pos[i2 + 1]!, cz = pos[i2 + 2]!;

    const dist = pointToTriangleMinDist(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz);
    if (dist <= marginMm) return false;

    const minX = Math.min(ax, bx, cx);
    const maxX = Math.max(ax, bx, cx);
    if (qx < minX || qx > maxX) continue;
    const minY = Math.min(ay, by, cy);
    const maxY = Math.max(ay, by, cy);
    if (qy < minY || qy > maxY) continue;
    const maxZ = Math.max(az, bz, cz);
    if (maxZ < pz) continue;

    // 2D barycentric test in XY plane for +Z ray
    const e1x = bx - ax, e1y = by - ay;
    const e2x = cx - ax, e2y = cy - ay;
    const det = e1x * e2y - e1y * e2x;
    if (Math.abs(det) < 1e-12) continue;
    const invDet = 1 / det;
    const tx = qx - ax, ty = qy - ay;
    const u = (tx * e2y - ty * e2x) * invDet;
    if (u < 0 || u > 1) continue;
    const v = (e1x * ty - e1y * tx) * invDet;
    if (v < 0 || u + v > 1) continue;
    const zHit = az + u * (bz - az) + v * (cz - az);
    if (zHit > pz) crossings += 1;
  }

  return (crossings & 1) === 1;
}

function bodiesPenetrateStatically(a: BodyResult, b: BodyResult, marginMm: number): boolean {
  const ptsA = sampleInteriorCandidates(a);
  for (let i = 0; i < ptsA.length; i += 3) {
    if (isPointStrictlyInsideBody(ptsA[i]!, ptsA[i + 1]!, ptsA[i + 2]!, b, marginMm)) {
      return true;
    }
  }
  const ptsB = sampleInteriorCandidates(b);
  for (let i = 0; i < ptsB.length; i += 3) {
    if (isPointStrictlyInsideBody(ptsB[i]!, ptsB[i + 1]!, ptsB[i + 2]!, a, marginMm)) {
      return true;
    }
  }
  return false;
}

const GEAR_NODE_KINDS = new Set([
  'bevel-gear',
  'gear',
  'internal-gear',
  'spur-gear',
  'rack',
  'worm',
  'worm-wheel',
]);

function orderedBodyPairKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

const PIPE_BODY_LABEL_RE = /(?:^|[._\s-])(pipe|runner|exhaust|exh|intake|charge|manifold|duct|tube|header|downpipe|branch|y_branch|crossover|plenum_pipe|intercooler_pipe)(?:$|[._\s-0-9])/i;
const PIPE_ENDPOINT_GAP_TOL_MM = 3.0;

function pointToAabbDistMm(
  pt: readonly [number, number, number],
  b: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] },
): number {
  const dx = pt[0] < b.min[0] ? b.min[0] - pt[0] : pt[0] > b.max[0] ? pt[0] - b.max[0] : 0;
  const dy = pt[1] < b.min[1] ? b.min[1] - pt[1] : pt[1] > b.max[1] ? pt[1] - b.max[1] : 0;
  const dz = pt[2] < b.min[2] ? b.min[2] - pt[2] : pt[2] > b.max[2] ? pt[2] - b.max[2] : 0;
  return Math.hypot(dx, dy, dz);
}

/**
 * Detects rigid pipe/runner/exhaust/intake/charge bodies whose extreme end-cap
 * hangs disconnected in mid-air (> 3.0 mm from every other non-self solid).
 */
export function detectDisconnectedPipeEndpoints(
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  flexPipes: readonly BarocadFlexPipeSpec[] = [],
): DisconnectedPipeEndpointDiagnostic[] {
  const flexSet = collectFlexPipeBodyIndices(bodies, doc, flexPipes);
  const solids: Array<{ index: number; body: BodyResult; label: string }> = [];
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i]!;
    if (!isSolidBody(b) || flexSet.has(i)) continue;
    solids.push({ index: i, body: b, label: bodyLabel(b, doc, i) });
  }
  if (solids.length < 2) return [];

  const diagnostics: DisconnectedPipeEndpointDiagnostic[] = [];
  for (const pipe of solids) {
    if (!PIPE_BODY_LABEL_RE.test(pipe.label)) continue;
    const pos = pipe.body.mesh.positions;
    if (!pos || pos.length < 9) continue;
    const bounds = pipe.body.mesh.bounds;
    const spans = [
      bounds.max[0] - bounds.min[0],
      bounds.max[1] - bounds.min[1],
      bounds.max[2] - bounds.min[2],
    ];
    let axisIdx: 0 | 1 | 2 = 0;
    if (spans[1]! >= spans[0]! && spans[1]! >= spans[2]!) axisIdx = 1;
    else if (spans[2]! >= spans[0]! && spans[2]! >= spans[1]!) axisIdx = 2;
    const span = spans[axisIdx]!;
    if (span < 12) continue;
    const endBand = Math.max(2.0, span * 0.08);
    const minCut = bounds.min[axisIdx]! + endBand;
    const maxCut = bounds.max[axisIdx]! - endBand;

    let minSx = 0, minSy = 0, minSz = 0, minN = 0;
    let maxSx = 0, maxSy = 0, maxSz = 0, maxN = 0;
    for (let k = 0; k < pos.length; k += 3) {
      const vx = pos[k]!, vy = pos[k + 1]!, vz = pos[k + 2]!;
      const v = axisIdx === 0 ? vx : axisIdx === 1 ? vy : vz;
      if (v <= minCut) { minSx += vx; minSy += vy; minSz += vz; minN++; }
      if (v >= maxCut) { maxSx += vx; maxSy += vy; maxSz += vz; maxN++; }
    }
    const axisName: 'x' | 'y' | 'z' = axisIdx === 0 ? 'x' : axisIdx === 1 ? 'y' : 'z';
    const ends: Array<{ end: 'min' | 'max'; pt: readonly [number, number, number] }> = [];
    if (minN > 0) ends.push({ end: 'min', pt: [minSx / minN, minSy / minN, minSz / minN] });
    if (maxN > 0) ends.push({ end: 'max', pt: [maxSx / maxN, maxSy / maxN, maxSz / maxN] });

    for (const { end, pt } of ends) {
      let bestGap = Infinity;
      let nearestId = '';
      for (const other of solids) {
        if (other.index === pipe.index) continue;
        if (shareSamePartPrefix(pipe.label, other.label)) continue;
        const g = pointToAabbDistMm(pt, other.body.mesh.bounds);
        if (g < bestGap) {
          bestGap = g;
          nearestId = other.label;
        }
      }
      if (bestGap > PIPE_ENDPOINT_GAP_TOL_MM && Number.isFinite(bestGap)) {
        diagnostics.push({
          bodyId: pipe.label,
          axis: axisName,
          end,
          gapMm: Math.round(bestGap * 10) / 10,
          nearestBodyId: nearestId,
        });
      }
    }
    if (diagnostics.length >= 8) break;
  }
  return diagnostics;
}

function collectMeshedGearPairKeys(
  solidEntries: readonly { readonly body: BodyResult; readonly label: string }[],
  doc: StudioDoc,
  mates: readonly BarocadMateSpec[],
  gears: readonly BarocadGearInstanceSpec[],
): Set<string> {
  const pairKeys = new Set<string>();
  const addKeyPair = (a: string, b: string) => {
    if (!a || !b || a === b) return;
    pairKeys.add(orderedBodyPairKey(a, b));
  };

  // 1. Explicit `mate ... gear` declarations
  for (const m of mates) {
    if (m.kind !== 'gear') continue;
    for (let i = 0; i < solidEntries.length; i++) {
      const a = solidEntries[i]!;
      for (let j = i + 1; j < solidEntries.length; j++) {
        const b = solidEntries[j]!;
        const ab =
          bodyMatchesPartName(a.body, m.partA, doc) && bodyMatchesPartName(b.body, m.partB, doc);
        const ba =
          bodyMatchesPartName(a.body, m.partB, doc) && bodyMatchesPartName(b.body, m.partA, doc);
        if (ab || ba) addKeyPair(a.body.key, b.body.key);
      }
    }
  }

  // 2. Compiled analytic gear meshing metadata (`compiled.gears[].meshingWith`)
  const keySet = new Set(solidEntries.map(e => e.body.key));
  for (const g of gears) {
    if (!keySet.has(g.bodyKey)) continue;
    for (const peer of g.meshingWith ?? []) {
      if (keySet.has(peer.bodyKey)) {
        addKeyPair(g.bodyKey, peer.bodyKey);
      }
    }
  }

  // 3. `doc.nodes` mesh links (`bevel-gear`, `gear`, `rack`, `worm`, `worm-wheel`)
  const nodes = doc.nodes ?? [];
  const bodyKeysByNodeIdx = new Map<number, string[]>();
  const registerNodeBody = (nodeIdx: number, bodyKey: string) => {
    let list = bodyKeysByNodeIdx.get(nodeIdx);
    if (!list) {
      list = [];
      bodyKeysByNodeIdx.set(nodeIdx, list);
    }
    if (!list.includes(bodyKey)) list.push(bodyKey);
  };
  for (const entry of solidEntries) {
    const match = /^b(\d+)$/.exec(entry.body.key);
    if (!match) continue;
    const rawIdx = Number(match[1]);
    if (!Number.isInteger(rawIdx) || rawIdx < 0 || rawIdx >= nodes.length) continue;
    registerNodeBody(rawIdx, entry.body.key);
    const unwrappedIdx = unwrapTransformNodeIndex(nodes, rawIdx);
    if (unwrappedIdx >= 0 && unwrappedIdx < nodes.length) {
      registerNodeBody(unwrappedIdx, entry.body.key);
    }
  }
  const addNodeTargetPairs = (srcKeys: readonly string[], rawTarget: unknown) => {
    if (typeof rawTarget === 'number' && Number.isInteger(rawTarget) && rawTarget >= 0 && rawTarget < nodes.length) {
      const targetIdx = unwrapTransformNodeIndex(nodes, rawTarget);
      const tgtKeys = bodyKeysByNodeIdx.get(targetIdx) ?? bodyKeysByNodeIdx.get(rawTarget) ?? [];
      for (const sk of srcKeys) {
        for (const tk of tgtKeys) addKeyPair(sk, tk);
      }
    } else if (typeof rawTarget === 'string' && rawTarget.trim()) {
      const refName = rawTarget.trim();
      for (const entry of solidEntries) {
        if (bodyMatchesPartName(entry.body, refName, doc)) {
          for (const sk of srcKeys) addKeyPair(sk, entry.body.key);
        }
      }
    }
  };
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] as unknown as Record<string, unknown> | undefined;
    if (!node || typeof node !== 'object') continue;
    const kind = typeof node.kind === 'string' ? node.kind : '';
    if (!GEAR_NODE_KINDS.has(kind)) continue;
    const srcKeys = bodyKeysByNodeIdx.get(i);
    if (!srcKeys || srcKeys.length === 0) continue;
    const mesh = node.mesh as Record<string, unknown> | undefined;
    if (mesh && typeof mesh === 'object') {
      addNodeTargetPairs(srcKeys, mesh.gear);
      addNodeTargetPairs(srcKeys, mesh.target);
    }
    addNodeTargetPairs(srcKeys, node.wheel);
    addNodeTargetPairs(srcKeys, node.mate);
    addNodeTargetPairs(srcKeys, node.target);
  }

  return pairKeys;
}

function findMateBlockerBodyId(
  mate: BarocadMateSpec,
  allMates: readonly BarocadMateSpec[],
  targetValue: number,
  allBodies: readonly BodyResult[],
  doc: StudioDoc,
  gears: readonly BarocadGearInstanceSpec[],
  flexPipes: readonly BarocadFlexPipeSpec[],
): string | undefined {
  const flexSet = collectFlexPipeBodyIndices(allBodies, doc, flexPipes);
  const descendantParts = collectKinematicDescendantPartNames(mate.partB, allMates);
  const movingIndices: number[] = [];
  const staticCandidates: number[] = [];

  for (let i = 0; i < allBodies.length; i++) {
    const b = allBodies[i]!;
    if (!isSolidBody(b) || flexSet.has(i)) continue;
    let isMoving = bodyMatchesPartName(b, mate.partB, doc);
    if (!isMoving && descendantParts.size > 0) {
      for (const childPart of descendantParts) {
        if (bodyMatchesPartName(b, childPart, doc)) {
          isMoving = true;
          break;
        }
      }
    }
    if (isMoving) {
      movingIndices.push(i);
    } else {
      staticCandidates.push(i);
    }
  }
  if (movingIndices.length === 0) return undefined;

  let earliestBlocker: string | undefined;
  let earliestTravel = Infinity;
  for (const candIdx of staticCandidates) {
    const subset = [...movingIndices, candIdx].map(i => allBodies[i]!);
    const res = clampMateValuesAgainstCollision(
      allMates,
      { [mate.id]: targetValue },
      subset,
      doc,
      gears,
      flexPipes,
    );
    const entry = res.clampedMates[mate.id];
    if (entry?.collided) {
      const travel = Math.abs(entry.applied);
      if (travel < earliestTravel) {
        earliestTravel = travel;
        earliestBlocker = bodyLabel(allBodies[candIdx]!, doc, candIdx);
      }
    }
  }
  return earliestBlocker;
}

/**
 * Evaluates a compiled `.barocad` assembly against all 4 automated engineering gates:
 * 1) Manifold watertightness
 * 2) Static pairwise interpenetration (excluding same-part & fastened pairs)
 * 3) Kinematic stroke >= 80% across every articulated mate (with exact blocker pinpointing)
 * 4) Stress & preload coherence (tracks staleness and available AI load cases)
 */
export function evaluateFourGates(input: EvaluateFourGatesInput): FourGateEvaluation {
  const {
    bodies,
    doc,
    compiled,
    source,
    mates = [],
    studies = compiled?.studies ?? [],
    gears = [],
    flexPipes = [],
    stressIsStale = false,
    hasStressResult = false,
    loadCaseCount = 0,
  } = input;

  // Gate 1: Manifold watertightness
  const solidEntries: { readonly index: number; readonly body: BodyResult; readonly label: string }[] = [];
  const nonManifoldBodies: string[] = [];
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i]!;
    if (body.role === 'infill' || body.band) continue;
    const label = bodyLabel(body, doc, i);
    const vol = computeBodyVolumeMm3(body);
    const openShells = body.topology?.openShells ?? 0;
    const ok =
      isSolidBody(body)
      && vol > 0
      && openShells === 0
      && body.topology?.kind !== 'sheet';
    if (!ok) {
      nonManifoldBodies.push(label);
    } else {
      solidEntries.push({ index: i, body, label });
    }
  }
  const gate1Passed = solidEntries.length > 0 && nonManifoldBodies.length === 0;

  // Gate 2: Static interference (skip flex_pipe, same-part solids, and fastened mate pairs).
  // Prefer `@barocss/barocad` v0.5.123 exact Boolean `analyzeBarocadAssemblyClearance` when `compiled` is available;
  // fall back to ray-cast mesh sampling only for legacy synthetic callers without a `BarocadCompileSuccess`.
  const flexSet = collectFlexPipeBodyIndices(bodies, doc, flexPipes);
  const meshedGearPairKeys = collectMeshedGearPairKeys(solidEntries, doc, mates, gears);
  const overlappingPairs: StaticOverlapPair[] = [];
  const tightClearancePairs: TightClearancePair[] = [];
  const coplanarOverlaps: CoplanarOverlapWarning[] = [];
  let interferenceVolumeMm3 = 0;
  let minClearanceMm: number | null = null;
  let gate2Source: 'exact-kernel' | 'mesh-fallback' = 'mesh-fallback';

  if (compiled?.ok) {
    gate2Source = 'exact-kernel';
    const entryById = new Map<string, (typeof solidEntries)[number]>();
    for (const entry of solidEntries) {
      entryById.set(entry.body.key, entry);
      entryById.set(entry.label, entry);
    }
    const ignorePairs: [string, string][] = [];
    for (let i = 0; i < solidEntries.length; i++) {
      const a = solidEntries[i]!;
      for (let j = i + 1; j < solidEntries.length; j++) {
        const b = solidEntries[j]!;
        if (
          flexSet.has(a.index)
          || flexSet.has(b.index)
          || shareSamePartPrefix(a.label, b.label)
          || areFastenedTogether(a.body, b.body, mates, doc)
          || meshedGearPairKeys.has(orderedBodyPairKey(a.body.key, b.body.key))
          || isBeltPulleyContactPair(a.label, b.label)
        ) {
          ignorePairs.push([a.body.key, b.body.key]);
        }
      }
    }
    const report = analyzeBarocadAssemblyClearance(compiled, {
      ignorePairs,
      tightClearanceMm: DEFAULT_TIGHT_CLEARANCE_MM,
      maxDistanceMm: 2.0,
    });
    interferenceVolumeMm3 = roundVolMm3(report.totalInterferenceVolumeMm3);
    minClearanceMm = report.minClearanceMm === null ? null : roundMm2(report.minClearanceMm);

    for (const hit of report.overlappingPairs) {
      if (overlappingPairs.length >= 8) break;
      const a = entryById.get(hit.bodyA);
      const b = entryById.get(hit.bodyB);
      const ox = a && b
        ? Math.max(0, Math.min(a.body.mesh.bounds.max[0], b.body.mesh.bounds.max[0]) - Math.max(a.body.mesh.bounds.min[0], b.body.mesh.bounds.min[0]))
        : 0;
      const oy = a && b
        ? Math.max(0, Math.min(a.body.mesh.bounds.max[1], b.body.mesh.bounds.max[1]) - Math.max(a.body.mesh.bounds.min[1], b.body.mesh.bounds.min[1]))
        : 0;
      const oz = a && b
        ? Math.max(0, Math.min(a.body.mesh.bounds.max[2], b.body.mesh.bounds.max[2]) - Math.max(a.body.mesh.bounds.min[2], b.body.mesh.bounds.min[2]))
        : 0;
      overlappingPairs.push({
        bodyAKey: a?.body.key ?? hit.bodyA,
        bodyAName: a?.label ?? hit.bodyA,
        bodyBKey: b?.body.key ?? hit.bodyB,
        bodyBName: b?.label ?? hit.bodyB,
        overlapMm: [
          Math.round(ox * 10) / 10,
          Math.round(oy * 10) / 10,
          Math.round(oz * 10) / 10,
        ],
        overlapVolumeMm3: roundVolMm3(hit.interferenceVolumeMm3),
        minClearanceMm: roundMm2(hit.minClearanceMm),
        exact: true,
      });
    }
    for (const tight of report.tightClearancePairs) {
      if (tightClearancePairs.length >= 8) break;
      tightClearancePairs.push({
        bodyAName: entryById.get(tight.bodyA)?.label ?? tight.bodyA,
        bodyBName: entryById.get(tight.bodyB)?.label ?? tight.bodyB,
        minClearanceMm: roundMm2(tight.minClearanceMm),
      });
    }
    for (const cp of report.coplanarOverlaps ?? []) {
      if (coplanarOverlaps.length >= 8) break;
      coplanarOverlaps.push({
        bodyAName: entryById.get(cp.bodyA)?.label ?? cp.bodyA,
        bodyBName: entryById.get(cp.bodyB)?.label ?? cp.bodyB,
        axis: cp.plane.axis,
        offset: roundMm2(cp.plane.offset),
        areaMm2: Math.round(cp.areaMm2 * 10) / 10,
      });
    }
  } else {
    for (let i = 0; i < solidEntries.length; i++) {
      const a = solidEntries[i]!;
      if (flexSet.has(a.index)) continue;
      for (let j = i + 1; j < solidEntries.length; j++) {
        const b = solidEntries[j]!;
        if (flexSet.has(b.index)) continue;
        if (shareSamePartPrefix(a.label, b.label)) continue;
        if (areFastenedTogether(a.body, b.body, mates, doc)) continue;
        if (meshedGearPairKeys.has(orderedBodyPairKey(a.body.key, b.body.key))) continue;
        if (isBeltPulleyContactPair(a.label, b.label)) continue;

        const ox = Math.min(a.body.mesh.bounds.max[0], b.body.mesh.bounds.max[0])
          - Math.max(a.body.mesh.bounds.min[0], b.body.mesh.bounds.min[0]);
        if (ox <= OVERLAP_MARGIN_MM) continue;
        const oy = Math.min(a.body.mesh.bounds.max[1], b.body.mesh.bounds.max[1])
          - Math.max(a.body.mesh.bounds.min[1], b.body.mesh.bounds.min[1]);
        if (oy <= OVERLAP_MARGIN_MM) continue;
        const oz = Math.min(a.body.mesh.bounds.max[2], b.body.mesh.bounds.max[2])
          - Math.max(a.body.mesh.bounds.min[2], b.body.mesh.bounds.min[2]);
        if (oz <= OVERLAP_MARGIN_MM) continue;

        if (bodiesPenetrateStatically(a.body, b.body, OVERLAP_MARGIN_MM)) {
          const vol = Math.round(ox * oy * oz);
          interferenceVolumeMm3 += vol;
          overlappingPairs.push({
            bodyAKey: a.body.key,
            bodyAName: a.label,
            bodyBKey: b.body.key,
            bodyBName: b.label,
            overlapMm: [
              Math.round(ox * 10) / 10,
              Math.round(oy * 10) / 10,
              Math.round(oz * 10) / 10,
            ],
            overlapVolumeMm3: vol,
            exact: false,
          });
        }
        if (overlappingPairs.length >= 8) break;
      }
      if (overlappingPairs.length >= 8) break;
    }
  }
  const gate2Passed = overlappingPairs.length === 0;

  // Gate 3: Kinematic stroke sweep >= 80% across every articulated mate
  const articulated = getArticulatedMates(mates);
  const mateResults: MateStrokeResult[] = [];
  for (const mate of articulated) {
    const [minLimit, maxLimit] = getMateLimits(mate);
    const maxRes = clampMateValuesAgainstCollision(
      mates,
      { [mate.id]: maxLimit },
      bodies,
      doc,
      gears,
      flexPipes,
    );
    const minRes = clampMateValuesAgainstCollision(
      mates,
      { [mate.id]: minLimit },
      bodies,
      doc,
      gears,
      flexPipes,
    );
    const maxEntry = maxRes.clampedMates[mate.id];
    const minEntry = minRes.clampedMates[mate.id];
    const achievedMax = maxEntry ? maxEntry.applied : maxLimit;
    const achievedMin = minEntry ? minEntry.applied : minLimit;
    const declaredSpan = Math.max(1e-6, maxLimit - minLimit);
    const achievedSpan = Math.max(0, Math.min(maxLimit, achievedMax) - Math.max(minLimit, achievedMin));
    const achievedPct = Math.round(Math.min(100, (achievedSpan / declaredSpan) * 100));
    const passed = achievedPct >= FOUR_GATE_MIN_STROKE_PCT;

    let blockedAtValue: number | undefined;
    let blockerBodyId: string | undefined;
    if (!passed) {
      const blockedMax = Boolean(maxEntry?.collided);
      const targetExtreme = blockedMax ? maxLimit : minLimit;
      blockedAtValue = blockedMax ? achievedMax : achievedMin;
      blockerBodyId = findMateBlockerBodyId(mate, mates, targetExtreme, bodies, doc, gears, flexPipes);
    }

    mateResults.push({
      mateId: mate.id,
      partA: mate.partA,
      partB: mate.partB,
      minLimit,
      maxLimit,
      achievedMin,
      achievedMax,
      achievedPct,
      passed,
      ...(blockedAtValue !== undefined ? { blockedAtValue } : {}),
      ...(blockerBodyId ? { blockerBodyId } : {}),
    });
  }
  const failingMates = mateResults.filter(r => !r.passed);
  const minStrokePct = mateResults.length === 0 ? 100 : Math.min(...mateResults.map(r => r.achievedPct));
  const gate3Passed = failingMates.length === 0;

  // Gate 4: Stress & preload coherence
  const gate4Passed = !stressIsStale;

  // Supplementary static & geometric quality audit (unused params, floating parts, detached islands, study material mismatch)
  const unusedParams = detectUnusedBarocadParams(source);
  const adjacencyGraph = buildSolidAdjacencyGraph(bodies, mates, doc, flexPipes);
  const floatingBodies = detectFloatingBodiesFromGraph(adjacencyGraph);
  const floatingIds = new Set(floatingBodies.map(f => f.bodyId));
  const disconnectedIslands = detectDisconnectedIslandsFromGraph(adjacencyGraph, floatingIds);
  const openPipeEndpoints = detectDisconnectedPipeEndpoints(bodies, doc, flexPipes);
  const studyMaterialWarning = detectStudyMaterialMismatch(source, studies);

  return {
    allPassed: gate1Passed && gate2Passed && gate3Passed && gate4Passed,
    gate1Manifold: {
      passed: gate1Passed,
      solidCount: solidEntries.length,
      nonManifoldBodies,
    },
    gate2StaticInterference: {
      passed: gate2Passed,
      overlappingPairs,
      interferenceVolumeMm3,
      minClearanceMm,
      tightClearancePairs,
      ...(coplanarOverlaps.length > 0 ? { coplanarOverlaps } : {}),
      source: gate2Source,
    },
    gate3KinematicStroke: {
      passed: gate3Passed,
      minStrokePct,
      mateResults,
      failingMates,
    },
    gate4StressCoherence: {
      passed: gate4Passed,
      stressIsStale,
      hasStressResult,
      loadCaseCount,
    },
    qualityAudit: {
      unusedParams,
      floatingBodies,
      disconnectedIslands,
      openPipeEndpoints,
      studyMaterialWarning,
    },
  };
}

/** Returns true iff Gate 2, Gate 3, or actionable quality audit checks failed and bounded self-heal should run. */
export function shouldRunPhysicsSelfHeal(input: {
  readonly hasAborted: boolean;
  readonly alreadyPhysicsHealed: boolean;
  readonly isPatch: boolean;
  readonly evalResult: FourGateEvaluation;
}): boolean {
  const audit = input.evalResult.qualityAudit;
  const hasActionableAuditIssue = Boolean(
    audit && (
      audit.unusedParams.length > 0
      || audit.floatingBodies.length > 0
      || (audit.disconnectedIslands?.length ?? 0) > 0
      || (audit.openPipeEndpoints?.length ?? 0) > 0
    ),
  );
  return (
    !input.hasAborted
    && !input.alreadyPhysicsHealed
    && !input.isPatch
    && (
      !input.evalResult.gate2StaticInterference.passed
      || !input.evalResult.gate3KinematicStroke.passed
      || hasActionableAuditIssue
    )
  );
}

/**
 * 4-Gate Safety Guard for AI visual-critic detail enrichment (`AI 개선` / `Auto-Refine`).
 * Accepts a detail patch only if it maintains or improves manifold watertightness (Gate 1),
 * does not introduce static interference (Gate 2), and does not regress kinematic stroke (Gate 3).
 */
export function shouldAcceptDetailRefinement(
  beforeGates: FourGateEvaluation | null | undefined,
  afterGates: FourGateEvaluation,
): boolean {
  if (!beforeGates) return afterGates.gate1Manifold.passed;
  if (beforeGates.gate1Manifold.passed && !afterGates.gate1Manifold.passed) {
    return false;
  }
  if (
    afterGates.gate1Manifold.nonManifoldBodies.length
    > beforeGates.gate1Manifold.nonManifoldBodies.length
  ) {
    return false;
  }
  if (beforeGates.gate2StaticInterference.passed && !afterGates.gate2StaticInterference.passed) {
    return false;
  }
  const beforeInterfVol = beforeGates.gate2StaticInterference.interferenceVolumeMm3;
  const afterInterfVol = afterGates.gate2StaticInterference.interferenceVolumeMm3;
  if (
    !beforeGates.gate2StaticInterference.passed
    && !afterGates.gate2StaticInterference.passed
    && beforeInterfVol !== undefined
    && afterInterfVol !== undefined
    && afterInterfVol > beforeInterfVol + 1e-2
  ) {
    return false;
  }
  if (beforeGates.gate3KinematicStroke.passed && !afterGates.gate3KinematicStroke.passed) {
    return false;
  }
  if (afterGates.gate3KinematicStroke.minStrokePct < beforeGates.gate3KinematicStroke.minStrokePct) {
    return false;
  }
  const beforeFloating = beforeGates.qualityAudit?.floatingBodies.length ?? 0;
  const afterFloating = afterGates.qualityAudit?.floatingBodies.length ?? 0;
  if (afterFloating > beforeFloating) {
    return false;
  }
  const beforeIslands = beforeGates.qualityAudit?.disconnectedIslands?.length ?? 0;
  const afterIslands = afterGates.qualityAudit?.disconnectedIslands?.length ?? 0;
  if (afterIslands > beforeIslands) {
    return false;
  }
  return true;
}

/** Formats concise, exact Gate 2, Gate 3, and quality audit diagnostics for the targeted physics/patch self-heal AI turn. */
export function formatFourGateDiagnosticForAi(evalResult: FourGateEvaluation): string {
  const lines: string[] = [];
  const g2 = evalResult.gate2StaticInterference;
  if (!g2.passed) {
    const exactSuffix =
      g2.source === 'exact-kernel' && g2.interferenceVolumeMm3 !== undefined
        ? ` — exact total ${g2.interferenceVolumeMm3} mm³${g2.minClearanceMm !== null && g2.minClearanceMm !== undefined ? `, min clearance ${g2.minClearanceMm} mm` : ''}`
        : '';
    lines.push(`Gate 2 Static Interference (overlapping rigid bodies${exactSuffix}):`);
    for (const pair of g2.overlappingPairs) {
      const volPrefix = pair.exact ? 'exact ' : '~';
      lines.push(
        `- OVERLAP: ${pair.bodyAName} <-> ${pair.bodyBName} (${volPrefix}${pair.overlapVolumeMm3} mm³, overlap AABB ${pair.overlapMm.join('x')} mm)`,
      );
    }
  }
  if (g2.tightClearancePairs && g2.tightClearancePairs.length > 0) {
    lines.push(`Tight Clearances (< ${DEFAULT_TIGHT_CLEARANCE_MM} mm):`);
    for (const tight of g2.tightClearancePairs) {
      lines.push(
        `- TIGHT: ${tight.bodyAName} <-> ${tight.bodyBName} (min clearance ${tight.minClearanceMm} mm)`,
      );
    }
  }
  if (g2.coplanarOverlaps && g2.coplanarOverlaps.length > 0) {
    lines.push(`Coplanar Overlaps (z-fighting — union coplanar bodies or offset one face by >= 0.1 mm):`);
    for (const cp of g2.coplanarOverlaps) {
      lines.push(
        `- COPLANAR: ${cp.bodyAName} <-> ${cp.bodyBName} (${cp.axis}=${cp.offset}, ${cp.areaMm2} mm²)`,
      );
    }
  }
  if (!evalResult.gate3KinematicStroke.passed) {
    lines.push(`Gate 3 Kinematic Stroke (< ${FOUR_GATE_MIN_STROKE_PCT}% achieved):`);
    for (const m of evalResult.gate3KinematicStroke.failingMates) {
      lines.push(
        `- BLOCKED MATE: ${m.mateId} (${m.partA} -> ${m.partB}) range=[${m.minLimit}..${m.maxLimit}] achieved=${m.achievedPct}% blockedAt=${m.blockedAtValue ?? 'n/a'} blocker=${m.blockerBodyId ?? 'unknown'}`,
      );
    }
  }
  const audit = evalResult.qualityAudit;
  if (audit) {
    if (audit.unusedParams.length > 0) {
      lines.push(`Unused Parameters (wire into geometry/let expressions or remove):`);
      lines.push(`- UNUSED PARAMS: ${audit.unusedParams.join(', ')}`);
    }
    if (audit.floatingBodies.length > 0) {
      lines.push(`Floating / Disconnected Bodies (seat flush via let-derived coordinates, gap <= ${FLOATING_GAP_TOL_MM} mm):`);
      for (const fb of audit.floatingBodies) {
        lines.push(`- FLOATING: ${fb.bodyId} (gap=${fb.gapMm} mm from nearest grounded/connected body ${fb.nearestBodyId})`);
      }
    }
    if (audit.disconnectedIslands && audit.disconnectedIslands.length > 0) {
      lines.push(`Disconnected Assembly Islands (bolt/connect flush to the main assembly, gap <= ${FLOATING_GAP_TOL_MM} mm):`);
      for (const island of audit.disconnectedIslands) {
        lines.push(
          `- DISCONNECTED ISLAND: [${island.bodyIds.join(', ')}] (gap=${island.gapMm} mm from nearest main body ${island.nearestMainBodyId})`,
        );
      }
    }
    if (audit.openPipeEndpoints && audit.openPipeEndpoints.length > 0) {
      lines.push(`Disconnected / Broken Pipe Endpoints (anchor BOTH pipe ends to shared \`let\` flange/port coordinates, gap <= ${PIPE_ENDPOINT_GAP_TOL_MM} mm):`);
      for (const ep of audit.openPipeEndpoints) {
        lines.push(
          `- OPEN PIPE END: ${ep.bodyId} (${ep.axis}-${ep.end} end hanging ${ep.gapMm} mm from nearest solid ${ep.nearestBodyId})`,
        );
      }
    }
    if (audit.studyMaterialWarning) {
      lines.push(`Study Material Advisory:\n- ${audit.studyMaterialWarning}`);
    }
  }
  return lines.join('\n');
}
